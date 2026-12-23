import assert from 'node:assert/strict'
import { join } from 'node:path'
import { body, calls, configure, driver, persist, section, skill, sources, text, use } from './consumption-agent.mjs'
import { capabilities } from './consumption-policy.mjs'
import { installArchive, verifyInstalledArchive, operatorGateway, ready } from './switch.mjs'

const other = join(process.cwd(), 'other')
const role = { name: 'workflows_role', args: { request: { action: 'select', skill: 'review' } } }
const enabled = persistentUse => ({ skills: { persistentUse } })

async function inheritance(run, rpc, { a, b }) {
  const read = () => rpc('readPolicy', {})
  const impact = () => rpc('readLoaderImpact', {})
  const save = (expectedRevision, defaults, workspaceOverrides) => rpc('savePolicy', { expectedRevision,
    intent: { policyVersion: 2, defaults, workspaceOverrides, extensionEnabled: false } })
  const override = { [b]: enabled(true) }
  const on = await save(0, {}, override)
  assert.equal(on.revision, 1)
  await assert.rejects(save(1, {}, { ...override, missing: enabled(true) }), { code: 'unknown-workspace' })
  await assert.rejects(rpc('savePolicy', { expectedRevision: 1, intent: { extensionEnabled: false, defaults: {}, workspaceOverrides: {} } }), { code: 'invalid-input' })
  assert.deepEqual(await read(), on)
  await run('standard', undefined, async (aTurn, first) => {
    await run('ptc', undefined, async (bTurn, second) => {
      const left = calls(aTurn, first), right = calls(bTurn, second)
      const references = new Map()
      for (const call of [left, right]) {
        assert.equal(JSON.parse((await call(role)).output).status, 'selected')
        const initial = await call(persist('local-note'))
        assert.match(section(initial.after), /BEGIN-local-note/)
        references.set(call, JSON.parse(initial.output).use.useId)
      }
      assert.notEqual(references.get(left), references.get(right))
      const reread = call => use({ action: 'reread', useId: references.get(call) })
      for (const [caller, foreign] of [[left, right], [right, left]]) {
        const rejected = await caller(reread(foreign), undefined, true)
        assert.doesNotMatch(rejected.output, /verified|BEGIN-/)
        assert.ok(!section(rejected.before).includes(references.get(foreign)))
      }
      const active = workspaceId => ({ workspaceId, skill: 'local-note', count: 1 })
      const live = await impact()
      assert.equal(live.incomplete, false)
      assert.deepEqual(new Set(live.uses), new Set([active(a), active(b)]))
      const off = await save(1, enabled(false), override)
      await assert.rejects(save(1, enabled(true), {}), { code: 'revision-conflict' })
      assert.deepEqual(await read(), off)
      assert.deepEqual(await impact(), { revision: 2, cleanup: 'confirmed', incomplete: false, uses: [active(b)] })
      async function verify(call, enabled) {
        const step = await call(skill('example'))
        assert.match(step.output, /BEGIN-example/)
        assert.match(sources(step.before, 'runtime-context').map(text).join(' '), /REVIEW_REMINDER/)
        assert.equal(section(step.before).includes('BEGIN-local-note'), enabled)
        const list = JSON.parse((await call(use({ action: 'list' }))).output)
        assert.equal(list.uses.length, enabled ? 1 : 0)
        assert.equal(list.revision, enabled ? 1 : 2)
        if (enabled) {
          const own = await call(reread(call))
          assert.ok(section(own.before).includes(references.get(call)))
          assert.ok(section(own.before).includes(body('local-note')))
          const receipt = JSON.parse(own.output)
          assert.equal(receipt.use.useId, references.get(call))
          assert.equal(receipt.body?.state, 'verified')
        }
      }
      await verify(left, false)
      await verify(right, true)
      await save(2, enabled(true), override)
      await verify(left, false)
      await verify(right, true)
      assert.deepEqual((await save(3, enabled(true), {})).workspaceOverrides, {})
      await verify(right, true)
      await save(4, enabled(false), {})
      await verify(right, false)
      assert.deepEqual(await impact(), { revision: 5, cleanup: 'confirmed', incomplete: false, uses: [] })
      await save(5, enabled(true), {})
    }, { cwd: other })
  })
}

async function revisions(ctx, run, rpc) {
  const read = async () => (await rpc('readLoader', {})).presets.standard
  const bridge = (await ctx.pluginManager.listPlugins()).find(row => row.moduleName === '@lmgatex/dsh-workflows/bridge')
  await run('standard', undefined, async (turn, agent) => {
    const call = calls(turn, agent)
    const first = await call(persist('local-note'))
    assert.match(section(first.after), /BEGIN-local-note/)
    assert.deepEqual(await read(), { current: 'workflows' })
    assert.equal((await ctx.pluginManager.setPluginEnabled(bridge.entryId, false)).application, 'applied')
    try {
      await ctx.loader.resolve('include:preset-standard').fiber.restart()
      const old = ctx.agentPresets.inspectCompositions(agent.ctx)[0].modules
      assert.ok(old.some(row => row.moduleName === '@lmgatex/dsh-workflows/skill'))
      const state = await read()
      assert.equal(state.current, 'native')
      assert.deepEqual(state.retained, ['workflows'])
      await assert.rejects(rpc('saveLoader', { next: false }))
      assert.deepEqual(JSON.parse((await call(use({ action: 'check', required: ['local-note'] }))).output), { status: 'complete' })
    } finally { assert.equal((await ctx.pluginManager.setPluginEnabled(bridge.entryId, true)).application, 'applied') }
  })
}

// Preserve the same sessions, method files, uses and versions across cold boots.
async function compacted(ctx, run, rpc, saved, managed) {
  const result = {}
  for (const preset of ['standard', 'ptc']) {
    const prior = saved?.[preset]
    await run(preset, prior?.id, async (turn, agent) => {
      const call = calls(turn, agent)
      const name = preset === 'ptc' ? 'local-note' : 'review'
      const first = prior ? await call(use({ action: 'check', required: [name] })) : await call(persist(name))
      if (prior) assert.deepEqual(JSON.parse(first.output), { status: 'complete' })
      const list = await call(use({ action: 'list' }))
      const { revision, uses } = JSON.parse(list.output)
      assert.equal(revision, 1)
      assert.equal(uses.length, 1)
      const { useId, version } = uses[0]
      result[preset] = { id: agent.id, useId, version }
      if (prior) assert.deepEqual(result[preset], prior)
      for (const request of [first.after, list.before, list.after]) {
        capabilities(request, preset, managed)
        const latest = sources(request, 'skill-catalog').at(-1)
        assert.equal(text(latest).includes('MUST load with'), managed)
        assert.equal(section(request).split(body(name)).length, 2)
        assert.ok(section(request).includes(useId))
      }
      const count = step => sources(step, 'skill-catalog').length
      assert.equal(count(first.before), count(list.after), 'unchanged catalog must not be resent')
      const compaction = ctx.agentPresets.serviceFor(agent, 'compaction')
      assert.ok(await compaction.compactNow(agent, new AbortController().signal))
      assert.ok(agent.session.ownEvents().some(e => e.type === 'compaction/summary'))
    })
  }
  if (!saved || !managed) await rpc('saveLoader', { next: !managed })
  return result
}

// Rollback must keep an authorized use, never hand it to a nearer skill
// definition. Reuse the full native shape; the SDK text is identical.
async function nativeShadow(ctx, run, saved) {
  let copy
  for (const preset of ['standard', 'ptc']) {
    const prior = saved[preset]
    await run(preset, prior.id, async (turn, agent) => {
      const call = calls(turn, agent), name = preset === 'ptc' ? 'local-note' : 'review'
      const check = use({ action: 'check', required: [name] })
      const current = await call(check)
      assert.deepEqual(JSON.parse(current.output), { status: 'complete' })
      assert.equal(section(current.before).split(body(name)).length, 2)
      if (!copy) copy = { ...ctx.tools.get('skill', agent) }
      const restore = agent.ctx.tools.register(copy)
      try {
        const denied = await call(check, undefined, true)
        assert.doesNotMatch(denied.output, /complete|BEGIN-/)
        assert.ok(!section(denied.before).includes(body(name)))
        await call(use({ action: 'select', skill: name, operationId: 'blocked', expectedRevision: 2, reason: 'test' }), undefined, true)
      } finally { restore() }
      const closed = JSON.parse((await call(use({ action: 'list', state: 'closed' }))).output)
      assert.deepEqual(closed.uses.map(row => [row.useId, row.cause]), [[prior.useId, 'access-revoked']])
      assert.equal(closed.revision, 2)
      const renewed = await call(use({ action: 'select', skill: name, operationId: 'new', expectedRevision: 2, reason: 'Resume' }))
      assert.notEqual(JSON.parse(renewed.output).use.useId, prior.useId)
      assert.equal(section(renewed.after).split(body(name)).length, 2)
      assert.deepEqual(JSON.parse((await call(check)).output), { status: 'complete' })
    })
  }
}

export async function exercise(ctx, { phase, install, scopes, saved, managed }, load) {
  if (install) await installArchive(ctx, install)
  await ready(ctx)
  await verifyInstalledArchive(ctx)
  const rpc = operatorGateway(ctx)
  if (install) {
    const a = await configure(ctx, rpc, { reminder: true })
    const b = await configure(ctx, rpc, { reminder: true, cwd: other })
    const saved = await rpc('saveLoader', { next: true })
    await assert.rejects(rpc('saveLoader', { next: true }))
    assert.deepEqual(await rpc('readLoader', {}), saved)
    return { a, b }
  }
  const run = await driver(ctx, load)
  if (phase === 'resume') return compacted(ctx, run, rpc, saved, managed)
  if (phase === 'shadow') await nativeShadow(ctx, run, saved)
  else if (phase === 'inherit') await inheritance(run, rpc, scopes)
  else if (phase === 'revisions') await revisions(ctx, run, rpc)
  else assert.fail('unexpected phase')
  return phase
}
