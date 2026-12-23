import assert from 'node:assert/strict'
import test from 'node:test'
import { actualAgent, loadSDK, sdk, signal } from './fixtures/runtime-host.mjs'
import { createTestSessionStore, mountTestSession } from './fixtures/session-sdk.mjs'

const { createScope } = await loadSDK('@deepseek-ai/dsh-scope')
const { apply } = await import('../src/loader.ts')
const { mountSkillUses } = await import('../src/workflows/skill-use.ts')
const { UseStore } = await import('../src/workflows/use-storage.ts')
const installed = { skip: !process.env.DSH_CONTROLS_HOST_ROOT && 'requires installed DSH meter' }

// Exercise actual tool dispatch, use storage, reconciliation and witness. Supply
// a synthetic filesystem winner, policy and metered route, never a live profile.
async function fixture(t) {
  const ctx = new sdk.Context()
  t.after(() => ctx.fiber.dispose())
  const sessions = createTestSessionStore(ctx)
  await ctx.plugin(sdk.SessionProjectionRegistry)
  await ctx.plugin((await loadSDK('@deepseek-ai/dsh-token-meter')).TokenMeter)
  await ctx.fiber.await()
  new sdk.SystemPrompt(ctx, sdk.SystemPrompt.Config({}))
  new sdk.ToolsService(ctx)
  ctx.tools.setRoot(new sdk.NativeToolRegistry())
  const agent = actualAgent('reader')
  const scope = createScope(ctx, agent)
  t.after(() => scope.dispose())
  agent.ctx = scope.ctx
  const session = agent.session = await mountTestSession(ctx, sessions, agent.id, { cwd: '/fixture' })
  const route = { provider: 'local', model: 'wide' }
  agent.model = { current: () => route }
  agent.options = {}
  session.append('request/header', { header: { config: { ...route, maxTokens: 8000 } }, reason: 'initial' })
  session.append('request/context', { ...route, contextWindow: 128000 })
  const skill = { name: 'editor', description: 'Edit.', invocation: { modelInvocable: true }, provider: 'filesystem',
    path: '/fixture/editor/SKILL.md', resourceBase: { kind: 'directory', path: '/fixture/editor' }, content: 'Unique instructions.' }
  ctx.provide('workingDirectory', { host: () => undefined, ensure: async () => '/fixture' })
  ctx.provide('skills', { snapshot: async () => ({ complete: true, skills: [skill] }), get: async () => structuredClone(skill) })
  session.append('user/message', sdk.createUserMessage({ source: { kind: 'skill-catalog', entries: [{ name: skill.name }] },
    content: [{ type: 'text', text: 'editor' }] }), { surfaceOp: 'append' })
  const rows = new Map()
  const store = new UseStore({ get: key => rows.get(key), put: async (key, row) => rows.set(key, row),
    update: async (key, fn) => rows.set(key, fn(rows.get(key))).get(key) })
  const disposers = []
  t.after(() => { for (const dispose of disposers.reverse()) dispose() })
  const uses = mountSkillUses(ctx, { workspace: () => 'W', persistent: () => true, useStore: async () => store,
    lifetime: signal(), track: fn => fn(), manager: { originOf: () => undefined },
    authorize: async () => ({ workspace: 'W', persistent: true, current: () => true }) }, disposers, () => true, () => 0)
  apply(ctx)
  let step = 0, serial = 0
  async function assemble(filter = () => true) {
    const control = signal()
    await uses.prepare(agent, control, [])
    uses.reconcile(agent, control, 1, ++step)
    uses.witness(agent, control, 1, step, session.deriveMessages().filter(filter))
  }
  async function call(request) {
    const name = request ? 'workflows_skill_use' : 'skill'
    const args = request ? { request } : { name: skill.name, mode: 'persistent' }
    const batch = await ctx.tools.execute({ agent, signal: signal(), toolStep: sdk.ToolStep.capture(ctx.tools, agent),
      log: { turn: 1, step }, calls: [{ type: 'tool-call', name, id: 'call-' + ++serial, arguments: JSON.stringify(args) }] })
    const result = batch.results[0].result
    assert.equal(result.isError, false, result.error?.message)
    assert.deepEqual(JSON.parse(result.content[0].text), result.value)
    return result.value
  }
  await assemble()
  return { assemble, call, skill, session, rows }
}

test('a new use cannot count its own admission as delivery', installed, async t => {
  const { call } = await fixture(t)
  const selected = await call()
  assert.equal(selected.status, 'selected')
  assert.equal(selected.body?.state, 'incomplete')
  assert.equal(selected.body.reason, 'not-provided')
  assert.equal(selected.body.scope, 'this_request')
})

test('reuse verifies the exact delivered reference, not another use of its method', installed, async t => {
  const { call, assemble } = await fixture(t)
  const { use: { useId } } = await call()
  await assemble()
  assert.equal((await call({ action: 'check', required: ['editor'] })).status, 'complete')
  assert.equal((await call()).body?.state, 'verified')
  const second = await call({ action: 'add', useId, reason: 'other', operationId: 'add', expectedRevision: 1 })
  const reread = id => call({ action: 'reread', useId: id })
  assert.equal((await reread(second.use.useId)).body.reason, 'not-provided')
  assert.equal((await reread(useId)).body.state, 'verified')
  await assemble()
  assert.equal((await reread(second.use.useId)).body.state, 'verified')
  await call({ action: 'end', useId, operationId: 'end', expectedRevision: 2 })
  assert.equal((await reread(useId)).status, 'ended')
  assert.equal((await call()).body.state, 'verified')
})

test('operation replay preserves business fields but rechecks delivery and original version', installed, async t => {
  const { call, assemble, rows, skill } = await fixture(t)
  const select = { action: 'select', operationId: 'first', skill: 'editor', reason: 'read', expectedRevision: 0 }
  const { body, ...receipt } = await call(select)
  assert.equal(body.reason, 'not-provided')
  await assemble()
  const { body: again, ...replayed } = await call(select)
  assert.deepEqual(replayed, receipt)
  assert.equal(again?.state, 'verified')
  assert.equal(JSON.stringify([...rows.values()]).includes('this_request'), false)
  skill.content += ' Updated.'
  assert.equal((await call(select)).body.reason, 'unavailable')
  await assemble()
  const invalid = await call(select)
  assert.equal(invalid.current, 'invalidated')
  assert.equal(invalid.body, undefined)
})

test('a filtered method differs from an untrusted witness or a later surface withdrawal', installed, async t => {
  const { call, assemble, session } = await fixture(t)
  const { use: { useId } } = await call()
  const read = () => call({ action: 'reread', useId })
  await assemble(message => message.source?.form !== 'method')
  assert.equal((await read()).body.reason, 'not-visible')
  await assemble(message => message.source?.form !== 'uses')
  assert.equal((await read()).body.state, 'unknown')
  await assemble()
  assert.equal((await read()).body.state, 'verified')
  const seq = session.surface.nodes.find(seq => session.eventAt(seq).data.source?.form === 'method')
  assert.ok(Number.isInteger(seq))
  session.append('system/message', { turn: 1, step: 4, message: sdk.createMessage({
    role: 'system', source: { kind: 'system-prompt', sections: [] }, content: [],
  }) }, { surfaceOp: { op: 'replace', startSeq: seq, endSeq: seq }, sourceEventSeqs: [seq] })
  assert.equal((await read()).body.state, 'unknown')
})

test('uncertain measurement does not assert delivery or erase a complete set check', installed, async t => {
  const { call, assemble, session } = await fixture(t)
  await call()
  await assemble()
  session.append('request/context', { provider: 'local', model: 'wide' })
  await assemble()
  assert.equal((await call()).body.state, 'unknown')
  assert.equal((await call({ action: 'check', required: ['editor'] })).status, 'complete')
})

test('last exit and same-version reselection cannot reuse an old request or old operation proof', installed, async t => {
  const { call, assemble } = await fixture(t)
  const first = await call()
  await assemble()
  const { useId } = first.use
  await call({ action: 'end', operationId: 'end', useId, expectedRevision: 1 })
  const next = await call()
  assert.notEqual(next.use.useId, useId)
  assert.equal(next.body.reason, 'not-provided')
  assert.equal((await call()).body.reason, 'not-provided')
  const prior = await call({ action: 'select', skill: 'editor', operationId: first.operationId,
    reason: 'Persistent Skill load', expectedRevision: 0 })
  assert.equal(prior.current, 'ended')
  assert.equal(prior.body, undefined)
  await assemble()
  assert.equal((await call()).body.state, 'verified')
})

test('a measured shortfall explains an omitted active method without changing its use', installed, async t => {
  const { call, assemble, session, skill } = await fixture(t)
  skill.content = 'capacity '.repeat(8000)
  const { use: { useId } } = await call()
  session.append('request/context', { provider: 'local', model: 'wide', contextWindow: 14000 })
  await assemble()
  const reused = await call({ action: 'reread', useId })
  assert.equal(reused.status, 'reused')
  assert.equal(reused.body.reason, 'capacity')
})
