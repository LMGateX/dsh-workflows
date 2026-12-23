import assert from 'node:assert/strict'
import { body, calls, persist, section, skill, sources, text, use } from './consumption-agent.mjs'

// System-prompt history includes deltas. Read the active SDK, not retired text.
export function sdk(request) {
  let current
  for (const message of sources(request, 'system-prompt')) {
    if (message.source.reset || message.source.complete) current = undefined
    for (const part of message.source.sections ?? []) {
      if (part.name !== 'tools:sdk') continue
      current = part.state === 'active' ? message.content[part.contentIndex].text : undefined
    }
  }
  assert.ok(current, 'missing active PTC SDK')
  return current
}

export function capabilities(request, preset, enabled, management = true) {
  if (preset === 'ptc') {
    const prompt = sdk(request)
    assert.match(prompt, /^tools\.skill: \(args: [{]/m)
    assert.equal(/^tools\.workflows_skill_use: \(args: [{]/m.test(prompt), management)
    assert.equal(prompt.includes('Load a Skill by its exact catalog name.'), enabled)
    assert.equal(prompt.includes('Load the full instructions for a skill.'), !enabled)
    const parameters = prompt.match(/^tools\.skill: \(args: [{]([\s\S]*?)\n[}]\) => Promise</m)?.[1]
    assert.ok(parameters?.includes('name: string'))
    assert.equal(parameters.includes('mode?'), enabled)
    assert.equal(parameters.includes('required?'), enabled)
  } else {
    const tools = request.tools.filter(tool => tool.name === 'skill')
    assert.equal(tools.length, 1)
    const fields = Object.keys(tools[0].parameters.properties).sort()
    assert.deepEqual(fields, enabled ? ['mode', 'name', 'required'] : ['name'])
  }
}

export async function policy(run, rpc) {
  const save = async persistentUse => {
    const { revision, ...current } = await rpc('readPolicy', {})
    const intent = { ...current, policyVersion: 2, defaults: { skills: { persistentUse } } }
    const saved = await rpc('savePolicy', { expectedRevision: revision, intent })
    assert.equal(saved.revision, revision + 1)
    assert.equal(saved.defaults.skills.persistentUse, persistentUse)
  }
  for (const preset of ['standard', 'ptc']) {
    await run(preset, undefined, async (turn, agent) => {
      const call = calls(turn, agent)
      const first = await call(persist('local-note'))
      capabilities(first.before, preset, true)
      assert.ok(section(first.after).includes(body('local-note')))
      await save(false)
      try {
        const read = await call(skill('editor'))
        capabilities(read.before, preset, false)
        assert.doesNotMatch(text(sources(read.before, 'skill-catalog').at(-1)), /mode=persistent|MUST load/)
        assert.doesNotMatch(section(read.before), /BEGIN-/)
        assert.ok(read.output.includes(body('editor')))
        const refused = await call(persist('review'), undefined, true)
        assert.doesNotMatch(refused.output, /BEGIN-/)
        await call(use({ action: 'select', skill: 'review', reason: 'Check', operationId: 'attempt', expectedRevision: 2 }), undefined, true)
      } finally { await save(true) }
      const restored = await call(use({ action: 'list', state: 'closed' }))
      capabilities(restored.before, preset, true)
      assert.match(text(sources(restored.before, 'skill-catalog').at(-1)), /MUST load/)
      const { uses, revision } = JSON.parse(restored.output)
      assert.equal(revision, 2)
      assert.deepEqual(uses.map(row => [row.useId, row.cause]), [[JSON.parse(first.output).use.useId, 'persistent-use-disabled']])
      assert.doesNotMatch(section(restored.after), /BEGIN-/)
      const next = await call(persist('local-note'))
      assert.notEqual(JSON.parse(next.output).use.useId, uses[0].useId)
      assert.ok(section(next.after).includes(body('local-note')))
    })
  }
}
