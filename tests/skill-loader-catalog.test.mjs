import assert from 'node:assert/strict'
import test from 'node:test'
import { loadSDK, mountedFixture, sdk, signal, operator, teamFixture } from './fixtures/runtime-host.mjs'
import { createTestSession } from './fixtures/session-sdk.mjs'

const installed = { skip: !process.env.DSH_CONTROLS_HOST_ROOT && 'requires original DSH skill registry and loader' }

async function mount(t, config = {}, { managed = false, remote } = {}) {
  const loader = await import('../src/loader.ts')
  const { WorkflowManager } = await import('../src/workflows/manager.ts')
  const workflowManager = managed ? new WorkflowManager('stable', () => {}, assert.fail) : undefined
  if (workflowManager) t.after(() => workflowManager.close())
  let fiber
  const f = await mountedFixture(t, { workflowManager, async configureBeforeMount(input) {
    const { ctx, root } = input
    teamFixture(input, { enabled: false })
    root.status = 'running'
    root.session = createTestSession(root.id, [], root.session.header)
    ctx.provide('workingDirectory', { ensure: async () => '/fixture', host: () => remote?.location })
    if (remote) ctx.provide('execHostPolicy', { localAlias: remote.localAlias, canSwitchHosts(session) {
      assert.equal(session, root.session)
      return remote.allowHostSwitch
    } })
    await ctx.plugin((await loadSDK('@deepseek-ai/dsh-skill')).default)
    fiber = ctx.plugin(loader, config)
    await fiber
  } })
  const register = (name, description, options) => f.ctx.skills.register({
    name, description, source: 'runtime', content: `BODY ${name}`, ...options,
  })
  let step = 0
  const prepare = async (messages = []) => {
    const decision = await f.ctx.waterfall('agent/pre-step', { agent: f.root, signal: signal(), turn: 1, step: ++step, messages },
      async () => ({ kind: 'enter', messages, startsRequestSeries: true }))
    assert.equal(decision.startsRequestSeries, true)
    for (const message of decision.messages) f.root.session.append('user/message', message, { surfaceOp: 'append' })
    return decision.messages.filter(message => ['skill-catalog', 'skill-invocation'].includes(message.source.kind))
  }
  const switchLoader = async native => {
    await fiber.dispose()
    fiber = f.ctx.plugin(native ? await loadSDK('@deepseek-ai/dsh-tool-skill') : loader, config)
    await fiber
  }
  return { ...f, register, prepare, switchLoader, call: args => f.execute('skill', args) }
}

test('an unverified workspace keeps ordinary reads, native resources and model exclusions without offering writes', installed, async t => {
  const f = await mount(t, { excludedSkills: ['hidden'] })
  const base = { kind: 'directory', path: '/fixture/reader' }
  f.register('reader', '[mode=persistent] Read this', { resourceBase: base, provider: 'fixture' })
  f.register('hidden', 'Excluded')
  f.register('manual', 'Only the user', { invocation: { modelInvocable: false, userInvocable: true } })
  const tool = f.ctx.tools.get('skill', f.root)
  assert.deepEqual(Object.keys(tool?.parameters.properties ?? {}), ['name'])
  const result = await f.call({ name: 'reader' })
  assert.deepEqual(result.value, { name: 'reader', provider: 'fixture', resourceBase: base, content: 'BODY reader' })
  assert.match(result.content[0].text, /<skill_content name="reader">.*fixture.reader.*BODY reader/s)
  for (const args of [{ name: 'reader', mode: 'persistent' }, { name: 'reader', required: [] }, { name: 'reader', intent: 'test' },
    { name: 'unknown' }, { name: 'hidden' }, { name: 'manual' }, { name: 'BAD' }]) {
    const denied = await f.call(args)
    assert.equal(denied.isError, true, JSON.stringify(args))
    assert.doesNotMatch(JSON.stringify(denied), /BODY/)
  }
})

test('the catalog tracks exclusions, discovery and removals; only direct user gestures inject once, after the catalog', installed, async t => {
  const f = await mount(t, { excludedSkills: ['hidden'], catalogDescriptionMaxLength: 15 })
  const remove = f.register('guide', '  Read   <A> & B in full  ')
  f.register('hidden', 'Excluded')
  f.register('manual', 'Only the user', { invocation: { modelInvocable: false, userInvocable: true } })
  const modelOnly = f.register('model', 'Only the model', { invocation: { modelInvocable: true, userInvocable: false } })
  const message = (text, kind = 'user') => sdk.createUserMessage({ content: [{ type: 'text', text }], source: { kind } })
  const initial = await f.prepare([message('/manual', 'agent-message'), message('try /hidden /model /guide /guide /manual/path')])
  assert.deepEqual(initial.map(m => m.source.kind), ['skill-catalog', 'skill-invocation'])
  assert.deepEqual(initial[0].source.entries.map(entry => entry.name), ['guide', 'model'])
  assert.match(initial[0].content[0].text, /Read &lt;A&gt; &amp; B[.]{3}/)
  assert.doesNotMatch(initial[0].content[0].text, /persistent/)
  assert.equal(initial[1].source.name, 'guide')
  assert.match(initial[1].content[0].text, /BODY guide/)
  const direct = await f.prepare([message('see /manual now /manual')])
  assert.deepEqual(direct.map(m => m.source.name), ['manual'])
  const retry = f.ctx.skills.registerProvider(() => ({ name: 'partial', list: async () => ({ candidates: [], complete: false }), get: async () => undefined }))
  const [partial] = await f.prepare()
  assert.equal(partial.source.update, true)
  assert.equal(partial.source.incomplete, true)
  assert.match(partial.content[0].text, /retried/)
  retry()
  const [recovered] = await f.prepare()
  assert.equal(recovered.source.incomplete, undefined)
  assert.equal(recovered.source.update, true)
  remove(); modelOnly()
  const [empty] = await f.prepare()
  assert.deepEqual(empty.source.entries, [])
  assert.match(empty.content[0].text, /Do not use names from earlier/)
  assert.deepEqual(await f.prepare(), [])
})

const lateDetails = {
  resourceBase: {},
  whenToUse: { whenToUse: 'Read once' },
  path: { path: '/fixture/reader/SKILL.md' },
}
for (const [field, metadata] of Object.entries(lateDetails)) {
  test(`ordinary reads preserve late ${field} and match the native reader`, installed, async t => {
    const f = await mount(t, {}, { managed: true })
    const resourceBase = { kind: 'url', url: 'https://example.invalid/reader/' }
    let late = { resourceBase, ...metadata }
    f.ctx.skills.registerProvider(() => ({
      name: 'lazy',
      list: async () => [{ name: 'reader', provider: 'lazy', source: 'custom', description: 'Read once',
        rank: 1, locator: 'first', invocation: { modelInvocable: true, userInvocable: true } }],
      get: async candidate => ({ ...candidate, ...late, content: 'LAZY BODY' }),
    }))
    await f.switchLoader(true)
    const native = await f.call({ name: 'reader' })
    assert.deepEqual(native.value, { name: 'reader', provider: 'lazy', resourceBase, content: 'LAZY BODY' })
    await f.switchLoader(false)
    for (const persistentUse of [true, false]) {
      if (!persistentUse) await f.runtime.savePolicy(operator, { policyVersion: 2, extensionEnabled: false,
        defaults: { skills: { persistentUse } }, workspaceOverrides: {} }, 0, signal())
      await f.prepare()
      assert.equal(Object.hasOwn(f.ctx.tools.get('skill', f.root).parameters.properties, 'mode'), persistentUse)
      const loaded = await f.call({ name: 'reader' })
      assert.equal(loaded.isError, false, loaded.error?.message)
      assert.deepEqual(loaded.value, native.value)
      assert.deepEqual(loaded.content, native.content)
      assert.equal(f.snapshotUnits().get('workflows_skill_uses')?.size ?? 0, 0)
    }
    late = { resourceBase, invocation: { modelInvocable: false, userInvocable: true } }
    const denied = await f.call({ name: 'reader' })
    assert.equal(denied.isError, true)
    assert.doesNotMatch(JSON.stringify(denied), /LAZY BODY/)
  })
}

test('late resource locations still obey the fixed execution host and previously declared base', installed, async t => {
  const remote = { location: { id: 'work', cwd: '/work' }, allowHostSwitch: false, localAlias: 'here' }
  const f = await mount(t, {}, { remote })
  const base = { kind: 'directory', path: '/work/reader', host: 'work' }
  f.ctx.skills.registerProvider(() => ({
    name: 'late',
    list: async () => ['wrong-host', 'changed-base'].map(name => ({
      name, provider: 'late', source: 'custom', description: 'Read once', rank: 1, locator: name,
      invocation: { modelInvocable: true, userInvocable: true }, ...(name === 'changed-base' && { resourceBase: base }),
    })),
    get: async candidate => ({ ...candidate, content: 'HIDDEN BODY', resourceBase: candidate.name === 'wrong-host'
      ? { kind: 'directory', path: '/private' } : { ...base, path: '/work/other' } }),
  }))
  for (const name of ['wrong-host', 'changed-base']) {
    const denied = await f.call({ name })
    assert.equal(denied.isError, true)
    assert.doesNotMatch(JSON.stringify(denied), /HIDDEN BODY|private|work\/other/)
  }
})

test('ordinary reads never deliver a changed winner under the earlier catalog summary', installed, async t => {
  const f = await mount(t)
  const changed = {
    marker: { description: '[mode=persistent] Changed' },
    guidance: { whenToUse: 'Other task' },
    location: { path: '/other/SKILL.md' },
    identity: { source: 'other' },
    owner: { provider: 'other' },
  }
  f.ctx.skills.registerProvider(() => ({
    name: 'drifting',
    list: async () => Object.keys(changed).map(name => ({
      name, provider: 'drifting', source: 'custom', description: 'Original', whenToUse: 'Read once',
      path: '/fixture/SKILL.md', rank: 1, locator: name, invocation: { modelInvocable: true, userInvocable: true },
    })),
    get: async candidate => ({ ...candidate, ...changed[candidate.name], content: 'CHANGED BODY' }),
  }))
  for (const name of Object.keys(changed)) {
    const denied = await f.call({ name })
    assert.equal(denied.isError, true, name)
    assert.doesNotMatch(JSON.stringify(denied), /CHANGED BODY/)
  }
})

test('enabled declarations enforce the exact winning marker without a preliminary read or implicit use', installed, async t => {
  const f = await mount(t, { catalogDescriptionMaxLength: 3, excludedSkills: ['hidden'] }, { managed: true })
  f.register('guide', 'Contains [mode=persistent] only as an example')
  f.register('near', '[Mode=persistent] Not a marker')
  f.register('hidden', '[mode=persistent] Unavailable')
  let reads = 0
  f.ctx.skills.registerProvider(() => ({
    name: 'preferred',
    list: async () => [{ name: 'editor', provider: 'preferred', source: 'custom', description: ' [mode=persistent] Edit',
      rank: 1, locator: 'first', invocation: { modelInvocable: true, userInvocable: true } }],
    get: async candidate => { reads++; return { ...candidate, content: 'WINNER BODY' } },
  }))
  f.register('editor', 'Shadowed')
  const [catalog] = await f.prepare()
  const definition = f.ctx.tools.get('skill', f.root)
  assert.deepEqual(Object.keys(definition.parameters.properties), ['name', 'mode', 'required'])
  assert.equal(f.ctx.tools.get('skill', f.root), definition)
  assert.ok(catalog.content[0].text.includes('`editor`: [mode=persistent]'))
  assert.match(catalog.content[0].text, /MUST load with/)
  for (const args of [{ name: 'editor' }, { name: 'editor', mode: 'normal' }]) {
    const denied = await f.call(args)
    assert.match(denied.error?.message, /Requires mode="persistent"/)
    assert.doesNotMatch(JSON.stringify(denied), /BODY/)
  }
  for (const args of [{ name: 'editor', mode: 'bad' }, { name: 'guide', required: ['guide'] },
    { name: 'guide', mode: 'normal', intent: 'edit' }, { name: 'hidden', mode: 'persistent' },
    ...[[], ['a', 'a'], ['BAD'], [2], 'one'].map(required => ({ name: 'editor', mode: 'persistent', required }))]) {
    const denied = await f.call(args)
    assert.equal(denied.isError, true, JSON.stringify(args))
    assert.doesNotMatch(JSON.stringify(denied), /BODY/)
  }
  // A legitimate request outside a logged step must reach the persistent gate
  // directly, not perform an ordinary provider read first.
  const unlogged = await f.call({ name: 'editor', mode: 'persistent', required: ['editor', 'guide'] })
  assert.equal(unlogged.isError, true)
  assert.doesNotMatch(JSON.stringify(unlogged), /WINNER BODY/)
  assert.equal(reads, 0)
  assert.equal((await f.call({ name: 'guide' })).value.content, 'BODY guide')
  assert.equal((await f.call({ name: 'near', mode: 'normal' })).value.content, 'BODY near')
  const [direct] = await f.prepare([sdk.createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: '/editor' }] })])
  assert.match(direct.content[0].text, /WINNER BODY/)
  assert.equal(reads, 1)
  assert.equal(f.snapshotUnits().get('workflows_skill_uses')?.size ?? 0, 0)
})

test('unchanged entries publish one effective protocol per capability or stock loader transition', installed, async t => {
  const f = await mount(t, {}, { managed: true })
  f.register('guide', 'Read this')
  const tool = () => f.ctx.tools.get('skill', f.root)
  const flip = (persistentUse, revision) => f.runtime.savePolicy(operator, { policyVersion: 2, extensionEnabled: false,
    defaults: { skills: { persistentUse } }, workspaceOverrides: {} }, revision, signal())
  const [first] = await f.prepare()
  assert.match(first.content[0].text, /MUST load with/)
  const enhanced = tool()
  const { PtcToolRegistry } = await loadSDK('@deepseek-ai/dsh-tool-registry-ptc')
  const { estimateToolsTokens, estimateSystemMessage } = await loadSDK('@deepseek-ai/dsh-token-meter/estimate')
  const schema = () => {
    const registry = new PtcToolRegistry(f.ctx, { name: 'run_code', runtime: { language: 'typescript', programFormat: 'function-body' } })
    registry.register(tool())
    return { native: [sdk.projectToolSchema(tool(), false)], ptc: registry.renderSdk(sdk.ToolStep.capture(registry, f.root)) }
  }
  const rich = schema()
  assert.match(rich.ptc, /mode[?]:/)
  assert.match(rich.ptc, /required[?]: string\[\]/)
  assert.match(rich.ptc, /operationId: string/)
  assert.deepEqual(await f.prepare(), [])
  const replacement = async enabled => {
    const messages = await f.prepare()
    assert.equal(messages.length, 1)
    assert.equal(messages[0].source.update, true)
    assert.deepEqual(messages[0].source.entries.map(item => item.name), ['guide'])
    assert.equal(messages[0].content[0].text.includes('MUST load with'), enabled)
    if (!enabled) assert.doesNotMatch(messages[0].content[0].text, /persistent/)
    assert.deepEqual(await f.prepare(), [])
  }
  await flip(false, 0)
  await replacement(false)
  assert.notEqual(tool(), enhanced)
  assert.deepEqual(Object.keys(tool().parameters.properties), ['name'])
  assert.equal((await f.call({ name: 'guide', mode: 'persistent' })).isError, true)
  assert.equal((await f.call({ name: 'guide' })).value.content, 'BODY guide')
  await flip(true, 1)
  await replacement(true)
  assert.equal(tool(), enhanced)
  await f.switchLoader(true)
  await replacement(false)
  const stock = schema()
  assert.doesNotMatch(stock.ptc, /persistent/)
  const ptc = schemas => estimateSystemMessage({ content: [{ type: 'text', text: schemas.ptc }] })
  t.diagnostic(`DSH first-step tool estimate: native ${estimateToolsTokens({ tools: stock.native })} → ${estimateToolsTokens({ tools: rich.native })}, PTC ${ptc(stock)} → ${ptc(rich)}`)
  await f.switchLoader(false)
  await replacement(true)
})

test('a provider superseded during get cannot return a stale ordinary body', installed, async t => {
  const f = await mount(t)
  f.ctx.skills.registerProvider(() => ({
    name: 'slow',
    list: async () => [{ name: 'guide', provider: 'slow', source: 'custom', description: 'Original',
      rank: 1000, locator: 'old', invocation: { modelInvocable: true, userInvocable: true } }],
    get: async candidate => {
      f.register('guide', 'Replacement')
      return { ...candidate, content: 'STALE BODY' }
    },
  }))
  const denied = await f.call({ name: 'guide' })
  assert.equal(denied.isError, true)
  assert.doesNotMatch(JSON.stringify(denied), /STALE BODY/)
  assert.equal((await f.call({ name: 'guide' })).value.content, 'BODY guide')
})

test('a fixed remote host filters the catalog, gestures and ordinary loads before exposing resource paths', installed, async t => {
  const remote = { location: { id: 'work', cwd: '/work' }, allowHostSwitch: false, localAlias: 'here' }
  const f = await mount(t, {}, { remote })
  f.register('local', 'Local only', { resourceBase: { kind: 'directory', path: '/private' } })
  f.register('remote', 'On work', { resourceBase: { kind: 'directory', path: '/work/remote', host: 'work' } })
  f.register('url', 'By URL', { resourceBase: { kind: 'url', url: 'https://example.invalid/' } })
  const request = sdk.createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: '/local /remote' }] })
  const [catalog, direct] = await f.prepare([request])
  assert.deepEqual(catalog.source.entries.map(item => item.name), ['remote', 'url'])
  assert.equal(direct.source.name, 'remote')
  assert.doesNotMatch(direct.content[0].text, /on host/)
  assert.equal((await f.call({ name: 'local' })).isError, true)
  assert.deepEqual((await f.call({ name: 'remote' })).value.resourceBase, { kind: 'directory', path: '/work/remote' })
  remote.allowHostSwitch = true
  assert.equal((await f.call({ name: 'local' })).value.resourceBase.host, 'here')
  assert.equal((await f.call({ name: 'remote' })).value.resourceBase.host, 'work')
})
