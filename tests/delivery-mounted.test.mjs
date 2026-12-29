import assert from 'node:assert/strict'
import { test } from 'node:test'
import { actualAgent, bindTasks, caller, loadSDK, mountedFixture, operator, policy, sdk, signal } from './fixtures/runtime-host.mjs'
import { createTestSessionStore, mountTestSession } from './fixtures/session-sdk.mjs'
import { setup } from './fixtures/delivery-mounted.mjs'

async function settingsGateway(f) {
  const { TypertGatewayService } = await loadSDK('@deepseek-ai/dsh-api-gateway')
  const gateway = f.ctx.get('typertGateway') ?? new TypertGatewayService(f.ctx, {})
  const call = (method, input) => gateway.invoke({ namespace: 'workflowsControls', method, args: { input }, peer: f.peer, signal: signal() })
  return { saveDelivery: (workspaceId, policy, expectedRevision) => call('saveDeliveryPolicy', { workspaceId, policy, expectedRevision, confirmed: true }),
    read: workspaceId => call('readInboxSettings', { workspaceId }),
    save: (workspaceId, enabled, expectedRevision) => call('saveInboxSettings', { workspaceId, enabled, expectedRevision }) }
}

const confirmed = { confirmed: true, workspaceId: 'W', expectedPolicyRevision: 0 }
const inboxPolicy = { enabled: true, level: 'L1', grants: { lead: ['inboxBody'], member: [], operator: [] } }

test('global inbox read rights do not allow updates and workspace refusal invalidates tool capture', async t => {
  const f = await setup(t)
  const { saveDelivery } = await settingsGateway(f)
  await saveDelivery(null, inboxPolicy, 0)
  assert.deepEqual(f.names(), ['workflows_inbox'])
  const malformed = await f.execute('workflows_inbox', {})
  assert.equal(malformed.isError, true)
  assert.match(malformed.error.message, /inbox action contract/i)
  assert.doesNotMatch(malformed.error.message, /action=help/)
  assert.equal((await f.execute('workflows_inbox', { request: { action: 'list' } })).value.total, 0)
  assert.equal((await f.execute('workflows_inbox', { request: { action: 'unfocus', operationId: 'x' } })).isError, true)
  assert.equal((await f.invoke('deliverySettings')).source, 'global')
  const toolStep = sdk.ToolStep.capture(f.ctx.tools, f.root)
  await saveDelivery('W', { ...inboxPolicy, enabled: false }, 1)
  assert.deepEqual(f.names(), [])
  assert.equal((await f.invoke('deliverySettings')).source, 'workspace')
  const stale = await f.ctx.tools.execute({ agent: f.root, signal: signal(), toolStep, calls: [{ type: 'tool-call',
    id: 'stale-inbox', name: 'workflows_inbox', arguments: JSON.stringify({ request: { action: 'list' } }) }] })
  assert.equal(stale.results[0].result.isError, true)
  await assert.rejects(f.invoke('responsibility', { action: 'list' }))
})

test('session overrides require the verified workspace, current policy revision and explicit confirmation', async t => {
  const f = await setup(t)
  const { leadRef } = await f.invoke('deliverySettings')
  const command = { ...confirmed, ...inboxPolicy, operationId: 'session', leadRef, expectedGrantRevision: 0 }
  const before = f.snapshotUnits().get('workflows_delivery')
  await assert.rejects(f.invoke('configureDelivery', { ...inboxPolicy, operationId: 'session', leadRef, expectedGrantRevision: 0 }))
  for (const key of Object.keys(confirmed)) {
    const draft = { ...command }
    delete draft[key]
    await assert.rejects(f.invoke('configureDelivery', draft), key)
  }
  for (const change of [{ workspaceId: 'other' }, { expectedPolicyRevision: 1 }, { confirmed: false }]) {
    await assert.rejects(f.invoke('configureDelivery', { ...command, ...change }))
  }
  assert.deepEqual(f.snapshotUnits().get('workflows_delivery'), before)
  assert.equal((await f.invoke('configureDelivery', command)).source, 'session')
  assert.equal((await f.invoke('configureDelivery', command)).replayed, true)
})

function mailSender(f) {
  const session = f.root.session
  session.append('subagent/catalog', { version: 3, childId: 'child', childCreatedAt: f.child.session.header.createdAt,
    mode: 'continuable', name: 'assistant', label: 'Work' })
  return (text, turn) => {
    const message = sdk.createUserMessage({ source: { kind: 'agent-message', form: 'relay', senderSessionId: 'child' },
      content: [{ type: 'text', text }] })
    session.append('agent/inbox/spliced', { target: 'next-step', start: 0, inserted: [message] })
    session.append('agent/inbox/spliced', { target: 'next-step', start: 0, inserted: [], removedCount: 1 })
    session.append('step/start', { turn, step: 1 })
    session.append('user/message', message, { surfaceOp: 'append' })
    return message.id
  }
}

test('ticketless mail stays readable without a binding and never opens unrelated originals', async t => {
  const f = await setup(t)
  const { leadRef } = await f.invoke('deliverySettings')
  await f.invoke('configureDelivery', { ...confirmed, enabled: true, operationId: 'start', leadRef, expectedGrantRevision: 0,
    level: 'L0', grants: { lead: [], member: [], operator: ['inboxBody'] } })
  const id = mailSender(f)('reply', 1)
  const read = () => f.invoke('inbox', { action: 'list' })
  assert.equal((await read()).items[0].messageId, id)
  await bindTasks(f, 'unrelated', ['ticket'])
  let opened = false
  f.runtimePorts.readDeliverySource = async () => { opened = true; throw Error('not available') }
  const item = (await read()).items[0]
  assert.equal(item.messageId, id)
  assert.equal(item.responsibilities, undefined)
  assert.equal(opened, false)
})

test('a seen outstanding request remains grouped beside its handled withdrawal', async t => {
  const f = await setup(t)
  // A disposition must witness the persisted log frontier, not just in-memory delivery.
  f.ctx.provide('sessionPersistence', { identity: {}, async stat() {
    return { header: f.root.session.header, revision: 'fixture', eventCount: f.root.session.seq }
  } })
  f.ctx.on('session/flush', () => {})
  const { save } = await settingsGateway(f)
  await save('W', true, 0)
  const mail = mailSender(f)
  const old = mail('request', 1), withdrawal = mail('withdraw', 2)
  const call = async request => {
    const result = await f.execute('workflows_inbox', { request })
    assert.ok(result.value, JSON.stringify(result))
    return result.value
  }
  const page = await call({ action: 'list' })
  const keys = page.items.map(({ itemId, version }) => ({ itemId, version }))
  const done = await call({ action: 'update', operationId: 'handle-withdrawal',
    changes: [{ ...keys[1], expectedStateRevision: 0, to: 'done' }] })
  assert.equal(done.results[0].status, 'applied')
  assert.equal((await call({ action: 'list', excludeVersions: keys })).total, 0)
  const overview = await call({ action: 'groups' })
  assert.equal(overview.open, 1)
  const { groupId } = overview.groups[0]
  const read = includeHistory => call({ action: 'group', groupId, includeHistory })
  assert.deepEqual((await read(false)).items.map(x => x.messageId), [old])
  assert.deepEqual((await read(true)).items.map(x => x.messageId), [old, withdrawal])
  const focus = { action: 'focus', operationId: 'focus-one', groupId }
  assert.equal((await call(focus)).changed, true)
  assert.equal((await call(focus)).replayed, true)
  assert.equal((await call({ action: 'groups' })).groups[0].focused, true)
  assert.equal((await read(false)).items[0].state, 'pending')
  assert.equal((await call({ action: 'unfocus', operationId: 'leave-one' })).changed, true)
  assert.equal((await call({ action: 'groups' })).groups[0].focused, false)
})

test('operator archive is reversible, scoped and distinct from a model disposition', async t => {
  const f = await setup(t)
  // A disposition must witness the persisted log frontier, not just in-memory delivery.
  f.ctx.provide('sessionPersistence', { identity: {}, async stat() {
    return { header: f.root.session.header, revision: 'fixture', eventCount: f.root.session.seq }
  } })
  f.ctx.on('session/flush', () => {})
  const { saveDelivery, save } = await settingsGateway(f)
  const rights = ['inboxBody', 'inboxUpdate']
  const grants = { lead: rights, operator: rights, member: [] }
  await saveDelivery(null, { ...inboxPolicy, grants }, 0)
  await save('W', true, 0)
  const mail = mailSender(f)
  const first = mail('original', 1)
  const rpc = request => f.invoke('inbox', request)
  const model = request => f.execute('workflows_inbox', { request })
  const list = async () => (await rpc({ action: 'list' })).items
  const [{ itemId, version }] = await list()
  const preview = { action: 'archivePreview', filter: {}, mode: 'archive', reason: 'resolved elsewhere', operationId: 'freeze' }
  assert.equal((await model(preview)).isError, true)
  assert.equal((await model({ action: 'archiveHistory' })).isError, true)
  const planned = await rpc(preview)
  assert.equal(planned.remaining, 1)
  const later = mail('later', 2)
  const commit = { action: 'archiveCommit', operationId: 'confirm', batchId: planned.batchId }
  assert.equal((await rpc(commit)).applied, 1)
  assert.equal((await rpc(commit)).replayed, true)
  assert.deepEqual((await list()).map(i => i.messageId), [later])
  const history = await rpc({ action: 'archiveHistory', batchId: planned.batchId })
  assert.equal(history.items[0].status, 'applied')
  const exact = await rpc({ action: 'list', versions: [{ itemId, version }] })
  assert.equal(exact.items[0].archived, true)
  assert.equal(exact.items[0].state, 'pending')
  const undo = await rpc({ ...preview, operationId: 'undo', mode: 'restore', filter: { batchId: planned.batchId } })
  assert.equal((await rpc({ ...commit, operationId: 'restore', batchId: undo.batchId })).applied, 1)
  assert.deepEqual((await list()).map(i => i.messageId), [first, later])
  const update = async rev => (await model({ action: 'update', operationId: `done-${rev}`,
    changes: [{ itemId, version, expectedStateRevision: rev, to: 'done' }] })).value.results[0].status
  assert.equal(await update(0), 'conflict')
  assert.equal(await update(2), 'applied')
  assert.deepEqual((await list()).map(i => i.messageId), [later])
  await saveDelivery('W', { ...inboxPolicy, grants: { ...grants, operator: ['inboxBody'] } }, 1)
  await assert.rejects(rpc(commit), { code: 'access-denied' })
  await assert.rejects(rpc(preview), { code: 'access-denied' })
})

test('operator consent takes effect only on subsequent same-sender rounds and remains reversible', async t => {
  const f = await setup(t)
  // A disposition must witness the persisted log frontier, not just in-memory delivery.
  f.ctx.provide('sessionPersistence', { identity: {}, async stat() {
    return { header: f.root.session.header, revision: 'fixture', eventCount: f.root.session.seq }
  } })
  f.ctx.on('session/flush', () => {})
  const { saveDelivery, save } = await settingsGateway(f)
  const rights = ['inboxBody', 'inboxUpdate']
  const grants = { lead: rights, operator: rights, member: [] }
  await saveDelivery(null, { ...inboxPolicy, grants }, 0)
  await save('W', true, 0)
  const mail = mailSender(f)
  const first = mail('routine', 1)
  const rpc = request => f.invoke('inbox', request)
  const history = () => rpc({ action: 'archiveHistory' })
  assert.equal((await history()).enabled, false)
  assert.equal((await history()).canEnable, true)
  const consent = { action: 'archiveAuto', operationId: 'enable-auto', enabled: true }
  await assert.rejects(rpc(consent))
  const preview = { action: 'archivePreview', filter: {}, mode: 'allow', reason: 'routine', operationId: 'allow' }
  const { batchId } = await rpc(preview)
  await rpc({ action: 'archiveCommit', operationId: 'confirm', batchId })
  await rpc(consent)
  assert.equal((await history()).enabled, true)
  f.ctx.workspaceRegistry.add({ id: 'other', path: '/other', sessionIds: ['outside'] })
  await save('other', true, 1)
  const after = await history()
  assert.equal(after.enabled, true, 'another workspace must not reset consent')
  assert.equal(after.batches[0].batchId, batchId)
  const list = async () => (await rpc({ action: 'list' })).items
  let turn = 1
  for (const count of [3, 1, 1]) {
    for (let i = 0; i < count; i++) mail('new', ++turn)
    const [original, ...pending] = await list()
    assert.equal(original.messageId, first)
    const request = { action: 'update', operationId: `turn-${turn}`, changes: pending.map(({ itemId, version }) => ({
      itemId, version, expectedStateRevision: 0, to: 'done' })) }
    const result = await f.execute('workflows_inbox', { request })
    assert.equal(result.value?.results.length, count, JSON.stringify(result.error))
  }
  assert.deepEqual(await list(), [])
  const auto = (await history()).batches.find(b => b.mode === 'auto')
  assert.equal(auto.applied, 1)
  const restore = await rpc({ ...preview, mode: 'restore', operationId: 'undo', filter: { batchId: auto.batchId } })
  await rpc({ action: 'archiveCommit', operationId: 'recover', batchId: restore.batchId })
  assert.equal((await list())[0].messageId, first)
})

test('changing a different workspace cannot strand a partially committed archive', async t => {
  const f = await setup(t)
  // A disposition must witness the persisted log frontier, not just in-memory delivery.
  f.ctx.provide('sessionPersistence', { identity: {}, async stat() {
    return { header: f.root.session.header, revision: 'fixture', eventCount: f.root.session.seq }
  } })
  f.ctx.on('session/flush', () => {})
  const { saveDelivery, save } = await settingsGateway(f)
  const rights = ['inboxBody', 'inboxUpdate']
  const grants = { lead: rights, operator: rights, member: [] }
  await saveDelivery(null, { ...inboxPolicy, grants }, 0)
  await save('W', true, 0)
  const mail = mailSender(f)
  for (let i = 1; i <= 65; i++) mail('queued', i)
  const rpc = request => f.invoke('inbox', request)
  const { batchId } = await rpc({ action: 'archivePreview', mode: 'archive', operationId: 'freeze', reason: 'reviewed', filter: {} })
  const commit = operationId => rpc({ action: 'archiveCommit', operationId, batchId })
  let progress = await commit('first')
  assert.ok(progress.applied && progress.remaining)
  f.ctx.workspaceRegistry.add({ id: 'other', path: '/other', sessionIds: ['outside'] })
  await save('other', true, 1)
  const later = mail('not selected', 66)
  const history = await rpc({ action: 'archiveHistory', batchId })
  assert.equal(history.batches[0].remaining, progress.remaining)
  while (progress.remaining) {
    const next = await commit(`continue-${progress.remaining}`)
    assert.ok(next.remaining < progress.remaining)
    progress = next
  }
  assert.equal(progress.applied, 65)
  assert.deepEqual((await rpc({ action: 'list' })).items.map(i => i.messageId), [later])
})

test('new operator inbox rights cannot read earlier lead mail, even when takeover covered it', async t => {
  const f = await setup(t)
  const { saveDelivery, save } = await settingsGateway(f)
  const mail = mailSender(f)
  const grants = { lead: ['inboxBody', 'inboxUpdate'], operator: [], member: [] }
  await saveDelivery(null, { ...inboxPolicy, grants }, 0)
  await save('W', true, 0)
  const earlier = mail('lead only', 1)
  await saveDelivery('W', { ...inboxPolicy, grants: { ...grants, operator: ['inboxBody'] } }, 1)
  const later = mail('shared', 2)
  const request = { action: 'list' }
  const operatorList = await f.invoke('inbox', request)
  assert.equal((await f.invoke('deliverySettings')).startSeq, operatorList.coverage.startSeq)
  assert.deepEqual(operatorList.items.map(item => item.messageId), [later])
  const lead = await f.execute('workflows_inbox', { request })
  assert.deepEqual(lead.value?.items.map(item => item.messageId), [earlier, later])
})

test('a session refusal survives reopening until the operator confirms the current parent policy', async t => {
  const f = await setup(t)
  const { saveDelivery } = await settingsGateway(f)
  await saveDelivery(null, inboxPolicy, 0)
  const initial = await f.invoke('deliverySettings')
  const { leadRef, workspaceId } = initial
  assert.equal(workspaceId, 'W')
  const refused = await f.invoke('configureDelivery', { ...inboxPolicy, enabled: false, leadRef, workspaceId, confirmed: true,
    expectedGrantRevision: initial.grantRevision, expectedPolicyRevision: initial.policyRevision, operationId: 'refuse' })
  const draft = { inherit: true, leadRef, workspaceId, expectedGrantRevision: refused.grantRevision, confirmed: true,
    expectedPolicyRevision: refused.policyRevision, operationId: 'restore' }
  await saveDelivery('W', { ...inboxPolicy, level: 'L0' }, 1)
  const cold = await setup(t, f.snapshotUnits())
  assert.equal((await cold.invoke('deliverySettings')).source, 'session')
  await assert.rejects(cold.invoke('configureDelivery', draft), { code: 'revision-conflict' })
  assert.deepEqual(cold.names(), [])
  const restore = { ...draft, expectedPolicyRevision: 2 }
  await assert.rejects(cold.invoke('configureDelivery', { ...restore, leadRef: 'other' }))
  const inherited = await cold.invoke('configureDelivery', restore)
  assert.equal(inherited.source, 'workspace')
  assert.equal(inherited.grantRevision, refused.grantRevision + 1)
  assert.deepEqual(cold.names(), ['workflows_inbox'])
  await (await settingsGateway(cold)).saveDelivery('W', null, 2)
  const current = await cold.invoke('deliverySettings')
  assert.equal(current.source, 'global')
  assert.equal(current.level, 'L1')
})

test('restoring inheritance at the same log offset cannot share operator-only carry references', {
  skip: !process.env.DSH_CONTROLS_HOST_ROOT && 'requires the installed rc.4 Session services',
}, async t => {
  const { mkdtemp, realpath, rm } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'delivery-carry-')))
  const f = await mountedFixture(t, { async configureBeforeMount({ ctx, root, child }) {
    await ctx.plugin((await loadSDK('@deepseek-ai/dsh-session-data-persisted')).default)
    await ctx.plugin((await loadSDK('@deepseek-ai/dsh-session-store')).SessionStore)
    await (await loadSDK('@deepseek-ai/dsh-session-persistence-jsonl')).apply(ctx, { root: dir, compression: 'none' })
    await ctx.fiber.await()
    root.session = await mountTestSession(ctx, ctx.sessions, root.id, { cwd: '/fixture', createdAt: 123 })
    ctx.sessionQuery.observeSession = async () => ({ source: 'live', header: root.session.header,
      cursor: root.session.seq - 1, inheritedEventCount: root.session.inheritedEventCount,
      projections: { values: { agentTeam: { enabled: false }, subagentCatalog: [{ mode: 'continuable',
        id: child.id, name: 'assistant', createdAt: child.session.header.createdAt }] } }, [Symbol.dispose]() {} })
  } })
  t.after(async () => {
    assert.equal(await realpath(dir), dir)
    assert.ok(dir.startsWith(join(await realpath(tmpdir()), 'delivery-carry-')))
    await rm(dir, { recursive: true })
  })
  await f.saveEnabledFixturePolicy(policy())
  const { TypertGatewayService } = await loadSDK('@deepseek-ai/dsh-api-gateway')
  const gateway = new TypertGatewayService(f.ctx, {})
  f.invoke = (method, request = {}) => gateway.invoke({ namespace: 'workflowsControls', method,
    args: { input: { sessionId: 'root', request } }, peer: f.peer, signal: signal() })
  f.root.session.append('subagent/catalog', { version: 3, childId: 'child', childCreatedAt: f.child.session.header.createdAt,
    mode: 'continuable', name: 'assistant', label: 'Work' })
  const earlier = sdk.createUserMessage({ source: { kind: 'agent-message', form: 'relay', senderSessionId: 'child' },
    content: [{ type: 'text', text: 'operator only' }] })
  f.root.session.append('user/message', earlier, { surfaceOp: 'append' })
  const grants = { lead: [], operator: ['inboxBody'], member: [] }
  const { leadRef } = await f.invoke('deliverySettings')
  const configure = (operationId, expectedGrantRevision, carryRefs) => f.invoke('configureDelivery', { ...confirmed,
    ...inboxPolicy, grants, operationId, expectedGrantRevision, leadRef, carryRefs })
  await configure('open', 0, [])
  await configure('carry', 1, [earlier.id])
  await (await settingsGateway(f)).saveDelivery(null, { ...inboxPolicy, grants: { ...grants, lead: ['inboxBody'] } }, 0)
  await f.invoke('configureDelivery', { ...confirmed, expectedPolicyRevision: 1, expectedGrantRevision: 2, leadRef,
    inherit: true, operationId: 'inherit' })
  const request = { action: 'list' }
  assert.deepEqual((await f.invoke('inbox', request)).items.map(item => item.messageId), [earlier.id])
  assert.equal((await f.execute('workflows_inbox', { request })).value?.total, 0)
})

test('revocation and restoration invalidate old inbox cursors and exclude mail during the gap', async t => {
  const f = await setup(t)
  const mail = mailSender(f)
  const { saveDelivery } = await settingsGateway(f)
  const policy = { ...inboxPolicy, grants: { lead: [], operator: ['inboxBody'], member: [] } }
  await saveDelivery('W', policy, 0)
  mail('a'.repeat(70000), 1)
  const request = { action: 'list' }
  const cursor = (await f.invoke('inbox', request)).next
  assert.ok(cursor)
  await saveDelivery('W', { ...policy, enabled: false }, 1)
  await assert.rejects(f.invoke('inbox', { ...request, cursor }), { code: 'access-denied' })
  mail('not authorized', 2)
  await saveDelivery('W', policy, 2)
  const later = mail('visible', 3)
  await assert.rejects(f.invoke('inbox', { ...request, cursor }), { code: 'revision-conflict' })
  assert.deepEqual((await f.invoke('inbox', request)).items.map(item => item.messageId), [later])
})

test('returning to takeover alone restores only routed originals, not session history', async t => {
  const f = await setup(t)
  const mail = mailSender(f)
  const { save, saveDelivery } = await settingsGateway(f)
  const grants = { lead: ['inboxBody', 'inboxUpdate'], operator: [], member: [] }
  await saveDelivery(null, { ...inboxPolicy, grants }, 0)
  mail('legacy', 1)
  await save('W', true, 0)
  const routed = mail('routed', 2)
  await saveDelivery(null, null, 1)
  const current = await f.invoke('deliverySettings')
  assert.equal(current.source, 'none')
  assert.equal(current.takeover, true)
  const result = await f.execute('workflows_inbox', { request: { action: 'list' } })
  assert.deepEqual(result.value?.items.map(item => item.messageId), [routed])
})

test('workspace inbox defaults to native and inherits an operator setting without selecting a session', async t => {
  const f = await mountedFixture(t, { configureBeforeMount({ agents }) { agents.clear() } })
  await f.runtime.savePolicy(operator, policy(), 0, signal())
  const { read, save } = await settingsGateway(f)
  assert.deepEqual(await read('W'), { workspaceId: 'W', revision: 0, enabled: null, source: 'global', configured: false, effective: false, reason: 'off' })
  await save(null, true, 0)
  const cold = await settingsGateway(await mountedFixture(t, { seedUnits: f.snapshotUnits() }))
  assert.deepEqual(await cold.read('W'), { workspaceId: 'W', revision: 1, enabled: null, source: 'global', configured: true, effective: true, reason: null })
  const edits = await Promise.allSettled([cold.save('W', false, 1), cold.save('W', false, 1)])
  assert.equal(edits.filter(row => row.status === 'fulfilled').length, 1)
  assert.deepEqual(await cold.read('W'), { workspaceId: 'W', revision: 2, enabled: false, source: 'workspace', configured: false, effective: false, reason: 'off' })
  assert.equal((await cold.save('W', null, 2)).effective, true)
  await assert.rejects(cold.save('unknown', true, 3))
  await assert.rejects(cold.save(null, null, 3))
  assert.equal((await cold.read(null)).revision, 3)
})

test('workspace takeover gives only the lead its own inbox and honors an explicit session refusal', async t => {
  const f = await setup(t)
  const { save } = await settingsGateway(f)
  await save('W', true, 0)
  assert.deepEqual(f.names(), ['workflows_inbox'])
  const setting = await f.invoke('deliverySettings')
  assert.equal(setting.takeover, true)
  assert.deepEqual(setting.grants, { lead: ['inboxBody', 'inboxUpdate'], member: [], operator: [] })
  assert.equal(f.ctx.tools.get('workflows_inbox', f.child), undefined)
  await assert.rejects(f.invoke('inbox', { action: 'list' }))
  const list = await f.execute('workflows_inbox', { request: { action: 'list' } })
  assert.equal(list.value?.total, 0, list.error?.message)
  await f.invoke('configureDelivery', { ...confirmed, enabled: false, operationId: 'deny', leadRef: setting.leadRef, expectedGrantRevision: 0, level: 'L0',
    grants: { lead: [], member: [], operator: [] } })
  await save('W', false, 1)
  await save('W', true, 2)
  assert.deepEqual(f.names(), [])
  assert.equal((await f.invoke('deliverySettings')).takeover, false)
})

test('two new leads inherit only their control workspace, without an operator opening either session', async t => {
  let store
  const f = await mountedFixture(t, { configureBeforeMount({ ctx, agents }) {
    agents.clear()
    store = createTestSessionStore(ctx)
    ctx.workspaceRegistry.add({ id: 'other', path: '/other', sessionIds: ['outside'] })
    ctx.sessionQuery.observeSession = async id => {
      const session = agents.get(id).session
      return { source: 'live', header: session.header, cursor: session.seq - 1, inheritedEventCount: session.inheritedEventCount,
        projections: { values: { agentTeam: { enabled: false }, subagentCatalog: [] } }, [Symbol.dispose]() {} }
    }
  } })
  await f.runtime.savePolicy(operator, policy(), 0, signal())
  const settings = await settingsGateway(f)
  await settings.save('W', true, 0)
  for (const [id, cwd] of [['first', '/fixture'], ['second', '/fixture'], ['outside', '/other']]) {
    const agent = actualAgent(id, { cwd })
    agent.session = await mountTestSession(f.ctx, store, id, { cwd })
    f.agents.set(id, agent)
    await f.ctx.serial('agent/created', { agent, source: 'create', signal: signal() })
    assert.equal(!!f.ctx.tools.get('workflows_inbox', agent), cwd === '/fixture', id)
    assert.equal(f.ctx.tools.get('workflows_responsibility', agent), undefined)
    if (cwd === '/fixture') assert.equal((await f.execute('workflows_inbox', { request: { action: 'list' } }, agent)).value?.total, 0)
  }
  assert.equal(f.snapshotUnits().get('workflows_delivery').size, 2)
  await settings.saveDelivery('W', inboxPolicy, 0)
  await settings.saveDelivery(null, { ...inboxPolicy, enabled: false }, 1)
  for (const agent of f.agents.values()) {
    const inside = agent.id !== 'outside'
    assert.equal(!!f.ctx.tools.get('workflows_inbox', agent), inside, agent.id)
    if (inside) assert.equal((await f.execute('workflows_inbox', { request: { action: 'list' } }, agent)).value?.total, 0)
  }
})

test('operator settings distinguish a saved switch from blocked model inbox access', async t => {
  const f = await setup(t)
  const settings = await settingsGateway(f)
  await settings.save('W', true, 0)
  await f.runtime.savePolicy(operator, policy(undefined, { tools: { record: 'decisions' } }), 1, signal())
  const read = await settings.read('W')
  assert.equal(read.configured, true)
  assert.equal(read.effective, false)
  assert.equal(read.reason, 'record-disabled')
  assert.deepEqual(f.names(), [])
  assert.equal((await f.invoke('deliverySettings')).takeover, false)
  await f.runtime.savePolicy(operator, policy(), 2, signal())
  assert.equal((await settings.read('W')).effective, true)
  assert.equal((await settings.read('W')).revision, 1)
})

test('a live lead predating collaboration can activate at the user save, never by reading', async t => {
  const f = await mountedFixture(t, { async configureBeforeMount({ ctx, root }) {
    root.session = await mountTestSession(ctx, createTestSessionStore(ctx), root.id, { cwd: '/fixture' })
  } })
  await f.runtime.savePolicy(operator, policy(), 0, signal())
  const gateway = await settingsGateway(f)
  const before = f.snapshotUnits()
  assert.equal((await gateway.read('W')).effective, false)
  assert.deepEqual(f.snapshotUnits().get('workflows_controls'), before.get('workflows_controls'))
  await gateway.save('W', true, 0)
  assert.ok(f.ctx.tools.get('workflows_inbox', f.root))
})

test('a missing operator setting cannot reopen or expose a default receiver on a cold host', async t => {
  const f = await setup(t)
  await (await settingsGateway(f)).save('W', true, 0)
  assert.deepEqual(f.names(), ['workflows_inbox'])
  const seed = f.snapshotUnits()
  seed.delete('workflows_inbox_config')
  const cold = await setup(t, seed)
  assert.deepEqual(cold.names(), [])
  await assert.rejects(cold.invoke('deliverySettings'))
  assert.deepEqual(cold.snapshotUnits().get('workflows_delivery'), seed.get('workflows_delivery'))
})

test('an arrival queued before activation stays native unless a previous session grant already covered it', async t => {
  for (const legacy of [false, true]) {
    const f = await setup(t)
    if (legacy) {
      const { leadRef } = await f.invoke('deliverySettings')
      await f.invoke('configureDelivery', { ...confirmed, enabled: true, leadRef, operationId: 'explicit', expectedGrantRevision: 0, level: 'L0',
        grants: { lead: ['inboxBody', 'inboxUpdate'], member: [], operator: [] } })
    }
    const session = f.root.session
    session.append('subagent/catalog', { version: 3, childId: 'child', childCreatedAt: f.child.session.header.createdAt,
      mode: 'continuable', name: 'assistant', label: 'Work' })
    const message = sdk.createUserMessage({ source: { kind: 'agent-message', form: 'relay', senderSessionId: 'child' },
      content: [{ type: 'text', text: 'prior mail' }] })
    session.append('agent/inbox/spliced', { target: 'next-step', start: 0, inserted: [message] })
    const gateway = await settingsGateway(f)
    await gateway.save('W', true, 0)
    session.append('agent/inbox/spliced', { target: 'next-step', start: 0, inserted: [], removedCount: 1 })
    session.append('step/start', { turn: 1, step: 1 })
    session.append('user/message', message, { surfaceOp: 'append' })
    const list = () => f.execute('workflows_inbox', { request: { action: 'list' } })
    assert.deepEqual((await list()).value?.items.map(i => i.messageId), legacy ? [message.id] : [])
    await gateway.save('W', false, 1)
    assert.deepEqual((await list()).value?.items.map(i => i.messageId), legacy ? [message.id] : [])
  }
})

test('restoring an explicit lead grant publishes the same takeover status as a fresh reader', async t => {
  const f = await setup(t)
  const { leadRef } = await f.invoke('deliverySettings')
  const set = (lead, expectedGrantRevision) => f.invoke('configureDelivery', { ...confirmed, enabled: true, leadRef, level: 'L0',
    grants: { lead, member: [], operator: [] }, expectedGrantRevision, operationId: 'choose-' + expectedGrantRevision })
  await set([], 0)
  await (await settingsGateway(f)).save('W', true, 0)
  assert.equal((await f.invoke('deliverySettings')).takeover, false)
  const allowed = await set(['inboxBody', 'inboxUpdate'], 1)
  assert.equal(allowed.takeover, true)
  assert.equal((await f.invoke('deliverySettings')).takeover, true)
  const refused = await set(['inboxBody'], 2)
  assert.equal(refused.takeover, false)
  assert.equal((await f.invoke('deliverySettings')).takeover, false)
})

test('retired delegation and model settings cannot grant or replace the independent inbox setting', async t => {
  const f = await setup(t)
  const { read, save } = await settingsGateway(f)
  await assert.rejects(f.ctx.get('typertGateway').invoke({ namespace: 'workflowsControls', method: 'grantPolicy',
    args: { sessionId: 'root', enabled: true, expectedRevision: 0 }, peer: f.peer, signal: signal() }))
  assert.equal(f.ctx.tools.get('workflows_controls', f.root), undefined)
  const edit = intent => f.execute('workflows_controls', { request: { action: 'save', expectedRevision: 1, intent } })
  assert.equal((await edit({ ...policy(), inbox: true })).isError, true)
  assert.equal((await edit({ ...policy(), delivery: inboxPolicy })).isError, true)
  assert.equal((await f.invoke('deliverySettings')).source, 'none')
  assert.equal((await read('W')).configured, false)
  const prior = await save('W', true, 0)
  await f.runtime.savePolicy(operator, policy(undefined, { display: { header: false } }), 1, signal())
  assert.deepEqual(await read('W'), prior)
  assert.deepEqual(f.names(), ['workflows_inbox'])
})

test('a stale configuration cannot grant facts, enable the inbox or reopen old actions', async t => {
  const f = await setup(t)
  assert.deepEqual(f.names(), [])
  const before = await f.invoke('deliverySettings')
  assert.equal(before.enabled, false)
  assert.equal(before.grantRevision, 0)
  assert.equal(f.snapshotUnits().get('workflows_delivery')?.size ?? 0, 0)
  const command = { ...confirmed, enabled: true, operationId: 'open-facts', leadRef: before.leadRef, expectedGrantRevision: 0, level: 'L0',
    grants: { lead: ['facts'], member: [], operator: [] } }
  await assert.rejects(f.invoke('configureDelivery', command, 'child'))
  await assert.rejects(f.invoke('configureDelivery', command))
  await assert.rejects(f.invoke('deliverySettings', { action: 'evidence', handle: { workflowId: 'a', localTicketId: 'b' } }))
  assert.deepEqual(f.names(), [])
  await assert.rejects(f.invoke('responsibility', { action: 'list' }))
  assert.equal((await f.invoke('deliverySettings')).grantRevision, 0)
  assert.equal(f.snapshotUnits().get('workflows_delivery')?.size ?? 0, 0)
})

test('native child activity does not advance delivery storage or withdraw the inbox', async t => {
  const f = await setup(t)
  await f.runtime.created(caller('root'), signal(), f.root)
  await f.runtime.created(caller('child'), signal(), f.child)
  await (await settingsGateway(f)).saveDelivery('W', inboxPolicy, 0)
  const before = f.snapshotUnits().get('workflows_delivery')
  f.ctx.emit('subagent/start', { id: 'child', parentSessionId: 'root', provider: 'spawn', local: true, runId: 'run' })
  await new Promise(resolve => setImmediate(resolve))
  await f.invoke('deliverySettings')
  assert.deepEqual(f.snapshotUnits().get('workflows_delivery'), before)
  assert.deepEqual(f.names(), ['workflows_inbox'])
})

test('a pending inbox authorization cannot publish a stale declaration or delay cancellation', async t => {
  const started = Promise.withResolvers(), release = Promise.withResolvers()
  let hold = false
  const f = await setup(t, undefined, async () => {
    if (hold) { started.resolve(); await release.promise }
  })
  const { leadRef } = await f.invoke('deliverySettings')
  hold = true
  const open = f.invoke('configureDelivery', { ...confirmed, ...inboxPolicy, leadRef, operationId: 'open', expectedGrantRevision: 0 })
  await Promise.race([started.promise, open.then(() => assert.fail('missing delivery write'))])
  try {
    assert.deepEqual(f.names(), [])
    const control = new AbortController()
    const pending = f.ctx.waterfall('agent/pre-step', { agent: f.root, signal: control.signal, turn: 1, step: 1, messages: [] },
      async () => ({ kind: 'enter', messages: [] }))
    control.abort(new Error('cancel admission'))
    await assert.rejects(pending, /cancel admission/)
  } finally { release.resolve(); await open }
  assert.deepEqual(f.names(), ['workflows_inbox'])
})

test('request diagnostics expose prices and coverage but never author text or identities', async () => {
  const { deliveryMetrics } = await import('../src/controls/delivery-step.ts')
  const use = { skill: 'private-name', useId: 'private-use', reason: 'private-reason' }
  const actual = { mode: 'metered', measuredTokens: 8500, replacedTokens: 300, candidateTokens: 160, pendingTokens: 40,
    totalTokens: 8400, limitTokens: 8400, compressionTokens: 8000, answerTokens: 1000, windowTokens: 10000,
    errorTokens: 100, toolTokens: 500, text: 'private-body' }
  const sample = deliveryMetrics({ actual, uses: [use], provided: [], omitted: [use.skill] })
  assert.equal(sample.price.totalTokens, 8400)
  assert.equal(sample.price.limitTokens, 8400)
  assert.equal(sample.unwitnessed, 1)
  assert.doesNotMatch(JSON.stringify(sample), /private/)
  assert.equal(deliveryMetrics(undefined).price, null)
})

test('aggregate only first committed inbox actions; count unavailable clocks and separate untouched mail', async () => {
  const { firstDisposition } = await import('../src/controls/delivery-service.ts')
  const rows = [100, 200, null, 301, 150, 20].map((receivedAt, i) => ({ receivedAt, itemId: 'secret-' + i, version: 'private' }))
  const results = rows.slice(0, 5).map((row, i) => ({ ...row, stateRevision: i === 4 ? 2 : 1, status: i === 1 ? 'conflict' : 'applied' }))
  assert.deepEqual(firstDisposition(rows, results, 300), { applied: 3, known: 1, unknown: 2, totalMs: 200, maxMs: 200 })
  assert.deepEqual(firstDisposition(rows, [], 300), { applied: 0, known: 0, unknown: 0, totalMs: 0, maxMs: null })
})

test('work request measurements distinguish changed prefixes, retries, restored bytes and unreported usage', async () => {
  const { requestMeter } = await import('../src/controls/delivery-step.ts')
  const meter = requestMeter()
  const peer = { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'private' }] }
  const recovered = { role: 'user', id: 'recover', source: { kind: 'workflows-delivery', form: 'current' }, content: [{ type: 'text', text: 'secret' }] }
  const first = meter([peer], [], false)
  assert.equal(first.firstChanged, null)
  const next = meter([peer, recovered], [recovered], false)
  assert.equal(next.firstChanged, 1)
  assert.equal(next.recoveredBytes, Buffer.byteLength(JSON.stringify(recovered)))
  const retry = meter([recovered], [], true)
  assert.equal(retry.firstChanged, 0)
  assert.equal(retry.recoveredBytes, 0)
  assert.equal(retry.attempts, 3)
  assert.equal(retry.retries, 1)
  assert.equal(retry.uncachedInput, null)
  assert.equal(retry.usageUnknown, 3)
  assert.doesNotMatch(JSON.stringify([first, next, retry]), /private|secret/)
})


test('the settings and list agree on coverage after an independent later operator grant', async t => {
  const f = await setup(t)
  await (await settingsGateway(f)).save('W', true, 0)
  const initial = await f.invoke('deliverySettings')
  f.root.session.append('user/message', sdk.createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'Before grant' }] }), { surfaceOp: 'append' })
  const saved = await f.invoke('configureDelivery', { ...confirmed, enabled: true, level: 'L0', leadRef: initial.leadRef,
    operationId: 'operator', expectedGrantRevision: 0, grants: { lead: ['inboxBody', 'inboxUpdate'], operator: ['inboxBody'], member: [] } })
  const page = await f.invoke('inbox', { action: 'list' })
  assert.equal(page.coverage.startSeq, initial.startSeq)
  assert.equal(saved.startSeq, initial.startSeq)
  assert.equal((await f.invoke('deliverySettings')).startSeq, initial.startSeq)
})

test('revoking legacy delivery retains the prior cut for inspection but grants no read access', async t => {
  const f = await setup(t)
  const { leadRef } = await f.invoke('deliverySettings')
  const set = (enabled, revision) => f.invoke('configureDelivery', { ...confirmed, enabled, level: 'L0', leadRef,
    operationId: 'grant-' + revision, expectedGrantRevision: revision, grants: { lead: [], operator: ['inboxBody'], member: [] } })
  const initial = await set(true, 0)
  assert.equal(initial.startSeq, f.root.session.seq)
  f.root.session.append('user/message', sdk.createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'After grant' }] }), { surfaceOp: 'append' })
  const revoked = await set(false, 1)
  assert.equal(revoked.enabled, false)
  assert.equal(revoked.startSeq, initial.startSeq)
  assert.equal((await f.invoke('deliverySettings')).startSeq, initial.startSeq)
  await assert.rejects(f.invoke('inbox', { action: 'list' }))
})

test('closing a takeover keeps its start rather than presenting the exclusive end as the start', async t => {
  const f = await setup(t)
  const gateway = await settingsGateway(f)
  await gateway.save('W', true, 0)
  const { startSeq, leadRef } = await f.invoke('deliverySettings')
  f.root.session.append('user/message', sdk.createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'While enabled' }] }), { surfaceOp: 'append' })
  await gateway.save('W', false, 1)
  const list = await f.execute('workflows_inbox', { request: { action: 'list' } })
  assert.equal(list.value.coverage.startSeq, startSeq)
  const closed = await f.invoke('configureDelivery', { ...confirmed, enabled: false, level: 'L0', leadRef, expectedGrantRevision: 0,
    grants: { lead: [], operator: [], member: [] }, operationId: 'close' })
  assert.equal(closed.startSeq, startSeq)
  assert.equal((await f.invoke('deliverySettings')).startSeq, startSeq)
})
