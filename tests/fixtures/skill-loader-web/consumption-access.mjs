import assert from 'node:assert/strict'
import { capabilities, sdk } from './consumption-policy.mjs'
import { body, calls, persist, section, skill, sources, text, use } from './consumption-agent.mjs'

const legacy = use({ action: 'select', skill: 'local-note', reason: 'Take notes', operationId: 'load', expectedRevision: 0 })
const list = use({ action: 'list' })

async function empty(call) {
  const step = await call(list)
  assert.equal(section(step.after), '')
  const state = JSON.parse(step.output)
  assert.equal(state.revision, 0)
  assert.deepEqual(state.uses, [])
}

export async function direct(ctx, run) {
  const register = (name, modelInvocable = true, userInvocable = true) => ctx.skills.register({
    name, source: 'runtime', description: 'Read ' + name, content: body(name), invocation: { modelInvocable, userInvocable },
  })
  register('private-note', false)
  register('model-note', true, false)
  register('official-plugins')
  // Ordinary use may discover optional metadata at load time. It is not a
  // verified local source for a persistent reference.
  const url = 'https://example.invalid/guide/'
  ctx.skills.registerProvider(() => ({
    name: 'on-demand',
    list: async () => [{ name: 'lazy-guide', provider: 'on-demand', source: 'custom', description: 'Read once',
      rank: 1, locator: 'guide', invocation: { modelInvocable: true, userInvocable: true } }],
    get: async candidate => ({ ...candidate, whenToUse: 'Read once', path: '/fixture/lazy-guide/SKILL.md',
      resourceBase: { kind: 'url', url }, content: body('lazy-guide') }),
  }))
  const command = '/private-note /editor /private-note /model-note /official-plugins'
  for (const preset of ['standard', 'cordis']) {
    await run(preset, undefined, async (turn, agent) => {
      const call = calls(turn, agent)
      const external = (await turn(undefined, command, 'external')).before
      assert.deepEqual(sources(external, 'skill-invocation'), [])
      assert.ok(sources(external, 'external').some(m => text(m) === command))
      const { before } = await turn(undefined, command)
      const entries = sources(before, 'skill-catalog').at(-1).source.entries.map(row => row.name)
      assert.equal(entries.includes('private-note'), false)
      assert.equal(entries.includes('model-note'), true)
      assert.equal(entries.includes('official-plugins'), preset === 'standard')
      const invocations = sources(before, 'skill-invocation')
      const names = ['private-note', 'editor']
      if (preset === 'standard') names.push('official-plugins')
      assert.deepEqual(invocations.map(m => m.source.name), names)
      for (const m of invocations) assert.ok(text(m).includes(body(m.source.name)))
      const ordinary = await call(skill('lazy-guide'))
      assert.ok(ordinary.output.includes(body('lazy-guide')) && ordinary.output.includes(url))
      const refused = await call(persist('lazy-guide'), undefined, true)
      assert.doesNotMatch(refused.output, /BEGIN-lazy-guide|example\.invalid/)
      for (const name of ['private-note', ...(preset === 'cordis' ? ['official-plugins'] : [])]) {
        for (const attempt of [skill(name), persist(name)]) {
          const failed = await call(attempt, undefined, true)
          assert.doesNotMatch(failed.output, /BEGIN-/)
        }
      }
      await empty(call)
      const role = await call({ name: 'workflows_role', args: { request: { action: 'current' } } })
      assert.equal(JSON.parse(role.output).status, 'none')
    })
  }
}

export async function restricted(ctx, run) {
  let sameShape, otherManager, called = false
  for (const preset of ['standard', 'ptc']) {
    await run(preset, undefined, async (turn, agent) => {
      const call = calls(turn, agent)
      if (preset === 'standard') {
        sameShape = { ...ctx.tools.get('skill', agent) }
        otherManager = { ...ctx.tools.get('workflows_skill_use', agent), execute() { called = true; assert.fail('not our manager') } }
      }
      const blocked = []
      const remove = ctx.tools.guard(exec => {
        if (exec.name !== 'workflows_skill_use') return
        blocked.push(exec.arguments.request.skill)
        return 'Persistence denied here'
      })
      try {
        assert.ok((await call(skill('local-note'))).output.includes(body('local-note')))
        for (const action of [persist('local-note'), legacy]) {
          const refused = await call(action, undefined, true)
          assert.deepEqual(blocked.splice(0), ['local-note'])
          if (action === legacy) assert.match(refused.output, /Persistence denied here/)
          else assert.doesNotMatch(refused.output, /Persistence denied here/)
          assert.doesNotMatch(refused.output, /BEGIN-/)
        }
      } finally { remove() }
      await empty(call)
      // Remove the binding itself. A guard denial does not exercise SDK filtering.
      const unmask = agent.ctx.tools.restrict({ deny: ['workflows_skill_use'] })
      try {
        const refused = await call(persist('local-note'), undefined, true)
        assert.doesNotMatch(refused.output, /BEGIN-/)
        const ordinary = await call(skill('editor'))
        assert.ok(ordinary.output.includes(body('editor')))
        capabilities(refused.before, preset, false, false)
        assert.doesNotMatch(text(sources(ordinary.before, 'skill-catalog').at(-1)), /MUST load|mode=persistent/)
        if (preset === 'ptc') {
          assert.doesNotMatch(sdk(refused.before), /^tools\.workflows_skill_use: /m)
        } else {
          const changes = sources(refused.before, 'tool-registry').flatMap(m => m.content)
          // Changing skill's own schema can reset the entire native registry.
          const latest = changes.findLast(change => change.toolName === 'workflows_skill_use')
          if (latest) assert.equal(latest.type, 'tool-removal')
          else assert.ok(!refused.before.tools.some(tool => tool.name === 'workflows_skill_use'))
          assert.equal(ctx.tools.get('workflows_skill_use', agent), undefined)
        }
      } finally { unmask() }
      await empty(call)
      const opened = await call(persist('local-note'))
      assert.ok(section(opened.after).includes(body('local-note')))
      await run(preset, undefined, async (next, child) => {
        const own = calls(next, child)
        const failed = await own(persist('local-note'), undefined, true)
        assert.equal(section(failed.after), '')
        assert.ok((await own(skill('local-note'))).output.includes(body('local-note')))
        assert.ok((await own(skill('editor'))).output.includes(body('editor')))
        capabilities(failed.before, preset, false, false)
      }, { parentSession: agent.id, deny: ['workflows_skill_use'] })
      assert.equal(JSON.parse((await call(list)).output).revision, 1)
      // Keep both names and the full published shape. A different management
      // winner cannot renew our use, and must not strand an ordinary reader.
      assert.equal(otherManager.name, 'workflows_skill_use')
      const restoreManager = agent.ctx.tools.register(otherManager)
      try {
        const denied = await call(persist('local-note'), undefined, true)
        assert.doesNotMatch(section(denied.before), /BEGIN-local-note/)
        assert.doesNotMatch(section(denied.after), /BEGIN-local-note/)
        const ordinary = await call(skill('editor'))
        assert.ok(ordinary.output.includes(body('editor')))
        capabilities(ordinary.before, preset, false)
        assert.doesNotMatch(text(sources(ordinary.before, 'skill-catalog').at(-1)), /MUST load|mode=persistent/)
      } finally { restoreManager() }
      assert.equal(called, false)
      const closed = await call(use({ action: 'list', state: 'closed' }))
      assert.equal(JSON.parse(closed.output).revision, 2)
      assert.equal(JSON.parse(closed.output).uses[0].cause, 'access-revoked')
      assert.doesNotMatch(section(closed.after), /BEGIN-local-note/)
      if (preset === 'ptc') {
        // Even a byte-identical nearer declaration is not ours to rewrite.
        assert.equal(sameShape.name, 'skill')
        const again = await call(persist('local-note'))
        assert.ok(section(again.after).includes(body('local-note')))
        const restore = agent.ctx.tools.register(sameShape)
        const hidden = (await turn()).before
        capabilities(hidden, preset, true, true)
        assert.doesNotMatch(section(hidden), /BEGIN-local-note/)
        const allow = agent.ctx.tools.restrict({ deny: ['workflows_skill_use'] })
        try { capabilities((await turn()).before, preset, true, false) }
        finally { allow(); restore() }
        assert.equal(JSON.parse((await call(list)).output).revision, 4)
      }
    })
  }
}

export async function shadow(run) {
  await run('standard', undefined, async (turn, agent) => {
    const call = calls(turn, agent)
    const first = await call(persist('local-note'))
    assert.ok(section(first.after).includes(body('local-note')))
    const hide = agent.ctx.get('skills').register({ name: 'local-note', source: 'runtime', provider: 'filesystem',
      description: 'Virtual note', content: body('virtual'), invocation: { modelInvocable: true, userInvocable: true },
      resourceBase: { kind: 'directory', path: process.cwd() }, path: process.cwd() + '/SKILL.md' })
    try {
      const read = await call(skill('local-note'))
      assert.ok(read.output.includes(body('virtual')))
      assert.doesNotMatch(section(read.after), /BEGIN-/)
      for (const action of [persist('local-note'), use({ ...legacy.args.request, expectedRevision: 2 })]) {
        assert.doesNotMatch((await call(action, undefined, true)).output, /BEGIN-/)
      }
    } finally { hide() }
    const restored = await call(list)
    assert.deepEqual(JSON.parse(restored.output).uses, [])
    assert.equal(JSON.parse(restored.output).revision, 2)
    assert.doesNotMatch(section(restored.after), /BEGIN-/)
  })
}
