import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fixture, mountedFixture, loadSDK, sdk, core, caller, operator, signal, deferred, policy, workflow, ticket } from './fixtures/runtime-host.mjs'

test('independent Runtime input progress reads work and T/S without returning record bodies', async t => {
  const f = await fixture(t, { initialPolicy: policy(undefined, { display: { inputSummary: true } }) })
  await f.apply('put-workflow', { value: workflow })
  await f.apply('put-ticket', { localTicketId: 'A', value: ticket('partial', 'ticket-body-only') })
  await f.window('reserve', 'A')
  const progress = await f.runtime.readInputProgress(operator, 'root', signal())
  assert.deepEqual(progress.caller, operator)
  assert.deepEqual(progress.scope, { kind: 'coordinator' })
  assert.deepEqual(progress.records.summary, { countingScope: 'instance', totalTickets: 1, totalTaskReferences: 0, pendingUserDecisionCount: 0, awaitingImplementationCount: 0 })
  assert.equal(progress.records.workflows[0].ticketCount, 1)
  assert.deepEqual(progress.records.workflows[0].axes[0].statuses, [{ statusKey: 'partial', label: '部分', count: 1 }, { statusKey: 'repair', label: '回访', count: 0 }])
  assert.equal(progress.windows.T.used, 1)
  assert.equal(progress.windows.S.used, 0)
  assert.equal(progress.windows.S.countKnown, false, 'zero observed is not a known zero total')
  assert.deepEqual(progress.health, [])
  assert(!JSON.stringify(progress).includes('ticket-body-only'))
})

const enabling = policy(undefined, { display: { inputSummary: true } })
const progressRead = (f, who = operator, sessionId = 'root', control = signal()) => f.runtime.readInputProgress(who, sessionId, control)

test('document summary rejects partial totals, impossible window counts and unexpected detail', async t => {
  const f = await fixture(t, { initialPolicy: enabling })
  const { parseInputProgress } = await import('../src/controls/remote-contract.ts')
  const base = await progressRead(f)
  const sources = [{ batch: 'Trial', source: 'plans/trial/delivery.md' }]
  const progress = { completed: 2, inProgress: 8, blocked: 1 }
  const map = { total: 11, used: 9, capacity: 8, sources, progress }
  const read = changes => parseInputProgress({ ...base, deliveryMap: { ...map, ...changes } })
  assert.deepEqual(read({}).deliveryMap, map)
  for (const invalid of [{ total: 10 }, { used: 7 }, { used: 10 }, { sources: [] }, { progress: null },
    { used: null, total: null }, { sources: [{ ...sources[0], owner: 'extra' }] },
    { sources: [{ ...sources[0], status: 'stale' }] },
    { total: null, used: null, progress: null, sources: [{ ...sources[0], status: 'other' }] }]) assert.throws(() => read(invalid))
})

test('the narrow Remote projection accepts only complete counts for authorized references', async t => {
  const f = await fixture(t, { initialPolicy: enabling })
  await f.apply('put-workflow', { value: workflow })
  await f.apply('put-task-reference', { localTicketId: 'A', value: { source: { kind: 'unverified' }, locator: 'task:A' } })
  const { parseInputProgress } = await import('../src/controls/remote-contract.ts')
  const withCounts = structuredClone(await progressRead(f))
  const counts = { unmarked: 1, 'not-started': 0, 'in-progress': 0, blocked: 0, delivered: 0 }
  withCounts.records.workflows[0].progressCounts = counts
  assert.deepEqual(parseInputProgress(withCounts).records.workflows[0].progressCounts, counts)
  withCounts.records.workflows[0].progressCounts = { ...counts, blocked: 1 }
  assert.throws(() => parseInputProgress(withCounts), /inconsistent task reference progress counts/)
  delete withCounts.records.workflows[0].progressCounts
  assert.equal(parseInputProgress(withCounts).records.workflows[0].progressCounts, undefined, 'older hosts may omit the field')
})

test('lightweight progress groups only authorized marked and unmarked references', async t => {
  const f = await fixture(t, { initialPolicy: enabling })
  await f.apply('put-workflow', { value: workflow })
  for (const localTicketId of ['A', 'B', 'C']) await f.apply('put-task-reference', { localTicketId, value: { source: { kind: 'unverified' }, locator: `task:${localTicketId}` } })
  await f.apply('set-task-progress', { localTicketId: 'A', value: { status: 'in-progress' } })
  await f.apply('set-task-progress', { localTicketId: 'B', value: { status: 'blocked', blocker: { reason: 'withheld test flag', owner: 'deploy operator', resumeWhen: 'new fixture approved' } } })
  await f.assign('old-child', 'flow', ['A', 'C'])
  const scoped = await progressRead(f, caller('old-child'), 'old-child')
  assert.equal(scoped.records.workflows[0].referenceCount, 2)
  assert.deepEqual(scoped.records.workflows[0].progressCounts, { unmarked: 1, 'not-started': 0, 'in-progress': 1, blocked: 0, delivered: 0 })
  const global = await progressRead(f)
  assert.deepEqual(global.records.workflows[0].progressCounts, { unmarked: 1, 'not-started': 0, 'in-progress': 1, blocked: 1, delivered: 0 })
  assert.doesNotMatch(JSON.stringify(global), /withheld test flag|task:[ABC]/, 'input projection returns counts, not marker or source bodies')
  assert.equal(global.records.summary.totalTickets, 0)
})

test('progress scopes counts to the actual caller, retains the reference grouping, and refuses display OFF', async t => {
  const f = await fixture(t, { initialPolicy: enabling })
  await f.apply('put-workflow', { value: workflow })
  await f.apply('put-ticket', { localTicketId: 'A', value: ticket() })
  await f.apply('put-ticket', { localTicketId: 'B', value: ticket('repair') })
  await f.apply('put-workflow', { workflowId: 'references', value: { title: 'private workflow title', axes: [] } })
  await f.apply('put-task-reference', { workflowId: 'references', localTicketId: 'R', value: { source: { kind: 'unverified' }, locator: 'private reference locator' } })
  await f.assign('old-child', 'flow', ['A'])
  const child = await progressRead(f, caller('old-child'), 'old-child')
  assert.deepEqual(child.scope, { kind: 'assigned', workflowId: 'flow', ticketIds: ['A'] })
  assert.equal(child.records.summary.totalTickets, 1)
  assert.equal(child.records.summary.countingScope, 'assignment')
  assert.deepEqual(child.records.workflows.map(row => row.workflowId), ['flow'])
  assert.deepEqual(child.records.workflows[0].axes[0].statuses.map(row => row.count), [1, 0])
  await assert.rejects(progressRead(f, caller('old-child'), 'root'), { code: 'access-denied' })
  const root = await progressRead(f)
  assert.deepEqual(root.records.workflows.map(({ workflowId, ticketCount, referenceCount }) => [workflowId, ticketCount, referenceCount]), [['references', 0, 1], ['flow', 2, 0]])
  assert(!JSON.stringify(root).includes('private reference locator'))
  await f.save({ ...enabling, defaults: { ...enabling.defaults, display: { inputSummary: false } } })
  await assert.rejects(progressRead(f), { code: 'feature-disabled' })
  await f.save({ ...enabling, extensionEnabled: false })
  await assert.rejects(progressRead(f), { code: 'feature-disabled' })
})

test('unreadable aggregates stay unknown; a changed grant or missing proof fences completed progress', async t => {
  const f = await fixture(t, { initialPolicy: enabling })
  await f.apply('put-workflow', { value: workflow })
  const originalRead = f.instrumentStorage.read.bind(f.instrumentStorage)
  f.instrumentStorage.read = async () => { throw new Error('private storage diagnostic') }
  const partial = await progressRead(f)
  assert.equal(partial.records, null)
  assert.deepEqual(partial.health, [{ scope: 'records', status: 'unknown', reason: 'records-unavailable' }])
  assert.equal(partial.windows.T.used, 0)
  f.instrumentStorage.read = originalRead
  const originalWindow = f.windowStorage.read.bind(f.windowStorage)
  f.windowStorage.read = async () => { throw new Error('private window diagnostic') }
  const otherPartial = await progressRead(f)
  assert.equal(otherPartial.windows, null)
  assert.deepEqual(otherPartial.health, [{ scope: 'windows', status: 'unknown', reason: 'windows-unavailable' }])
  f.windowStorage.read = originalWindow

  const started = deferred(), release = deferred()
  f.instrumentStorage.read = async (key) => { started.resolve(); await release.promise; return originalRead(key) }
  const pending = progressRead(f)
  await started.promise
  try {
    assert.equal(await f.grants.compareAndSwap(0, { schemaVersion: 1, revision: 1, grants: [{ sessionId: 'root', enabled: true }] }), true)
  } finally { release.resolve() }
  await assert.rejects(pending, { code: 'revision-conflict' })
  assert.equal((await progressRead(f)).policyGrants.revision, 1)
  f.ports.readSessionPolicy = async () => undefined
  await assert.rejects(progressRead(f), { code: 'unknown-workspace', message: 'input-progress-policy-unavailable' })
})


test('reusing the same live Agent and Session id does not publish progress for a replaced Session object', async t => {
  const f = await fixture(t, { initialPolicy: enabling })
  await f.apply('put-workflow', { value: workflow })
  const before = f.agents.get('root')
  const started = deferred(), release = deferred()
  const originalRead = f.instrumentStorage.read.bind(f.instrumentStorage)
  f.instrumentStorage.read = async key => { started.resolve(); await release.promise; return originalRead(key) }
  const pending = progressRead(f, caller('root'))
  await started.promise
  try { before.session = { ...before.session } } finally { release.resolve() }
  await assert.rejects(pending, { code: 'revision-conflict' })
  assert.equal((await progressRead(f, caller('root'))).sessionId, 'root')
})

const exactHost = { skip: !process.env.DSH_CONTROLS_HOST_ROOT && 'set DSH_CONTROLS_HOST_ROOT for mounted exact-host tests' }

async function openClientRemote(t, f) {
  const { TypertGatewayService } = await loadSDK('@deepseek-ai/dsh-api-gateway')
  const clientGateway = await loadSDK('@deepseek-ai/dsh-api-gateway/client')
  const gateway = new TypertGatewayService(f.ctx, {})
  const client = new sdk.Context(); new sdk.TypertRegistry(client)
  const wire = []
  const invoke = (method, args, peer = f.peer, control = signal()) => gateway.invoke({ namespace: 'workflowsControls', method, args, peer, signal: control })
  client.provide('connection', { isLoopback: true, generation: { getSnapshot: () => undefined, subscribe: () => () => {} }, registerGenerationSource: () => () => {}, start: () => ({ stop() {} }),
    rpc: { open() { throw new Error('no streams in unary fixture') }, async call(channel, endpoint, payload, control) {
      assert.equal(channel, '/api')
      wire.push(payload)
      return { ok: true, value: await invoke(endpoint.split('/')[1], payload.args, f.peer, control) }
    } } })
  clientGateway.apply(client)
  const remove = await client.remote.$mount(core.REMOTE_CONTRIBUTION)
  t.after(async () => { await remove(); await client.fiber.dispose() })
  return { remote: client.remote.workflowsControls, invoke, wire }
}

async function historyFixture(t, versions) {
  const instance = { instrumentInstanceId: 'I', ownerSessionId: 'root', controlWorkspaceId: 'W' }
  const controls = { schemaVersion: 1, revision: 1, policy: { ...enabling, revision: 1 }, instances: [instance],
    associations: [{ sessionId: 'root', parentSessionId: null, instrumentInstanceId: 'I' }, { sessionId: 'child', parentSessionId: 'root', instrumentInstanceId: 'I' }] }
  const events = []
  const add = (action, fields) => events.push({ revision: events.length + 1, recordedAt: 12345, author: operator,
    command: { operationId: 'history-' + (events.length + 1), expectedRevision: events.length, workflowId: 'flow', action, ...fields } })
  add('put-workflow', { value: workflow })
  add('put-ticket', { localTicketId: 'A', value: ticket('partial', 'current-ticket-private') })
  for (let i = 0; i < versions; i++) add('put-decision', { decisionId: 'D', value: { question: 'historical-question-only ' + '年'.repeat(150), status: 'historical' } })
  add('put-decision', { decisionId: 'D', value: { question: 'current-decision-private', status: 'pending', pending: true, addressee: { kind: 'user' } } })
  const instruments = { ...instance, schemaVersion: 1, revision: events.length, events }
  const seedUnits = new Map([['workflows_controls', new Map([['state', controls]])], ['workflows_instruments', new Map([['I', instruments]])]])
  const opened = [], writes = []
  const f = await mountedFixture(t, { seedUnits, configureBeforeMount({ ctx }) {
    const kv = ctx.storage.backend.get().kv
    const open = kv.open.bind(kv)
    kv.open = async descriptor => {
      opened.push(descriptor.name)
      const handle = await open(descriptor)
      return { ...handle, async putRecord(...args) { writes.push(descriptor.name); return handle.putRecord(...args) },
        async deleteRecord(...args) { writes.push(descriptor.name); return handle.deleteRecord(...args) } }
    }
  } })
  return { f, opened, writes }
}

test('mounted readInputProgress sends identical current DTO across 1 and 3000 retained versions without read-triggered writes', exactHost, async t => {
  const values = []
  for (const versions of [1, 3000]) {
    const { f, opened, writes } = await historyFixture(t, versions)
    const { remote, invoke, wire } = await openClientRemote(t, f)
    const baseline = writes.length, openBaseline = opened.length
    const outcome = await remote.readInputProgress('root', signal())
    assert.equal(outcome.ok, true, JSON.stringify(outcome))
    assert.deepEqual(Object.keys(wire[0].args), ['sessionId'])
    assert.deepEqual(outcome.value.caller, operator)
    assert.equal(outcome.value.records.summary.pendingUserDecisionCount, 1)
    assert.equal(outcome.value.records.summary.totalTickets, 1)
    assert.equal(writes.length, baseline, 'progress must not persist history, knowledge, notifications or associations')
    assert(opened.slice(openBaseline).every(name => /^workflows_(?:instruments|windows|owner_decision_policy|delivery_map_[0-9a-f]{40}$)/.test(name)), opened.slice(openBaseline).join(','))
    assert.deepEqual(f.sessionReads, [], 'reading resident progress must not open logs or replay history')
    const json = JSON.stringify(outcome.value)
    assert(Buffer.byteLength(json) < 2048)
    assert(!/private|historical-question-only|historyCoverage|changes|resources|worktree|executions|decisions/.test(json))
    values.push(json)
    await assert.rejects(invoke('readInputProgress', { sessionId: 'root', principalId: 'forged' }))
    await assert.rejects(invoke('readInputProgress', { sessionId: 'root' }, { id: 'foreign' }))
  }
  assert.equal(values[1], values[0], 'only the history length changed')
})

test('mounted final cancellation remains outside JSON and stops progress publication', exactHost, async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(enabling)
  const { remote, wire } = await openClientRemote(t, f)
  const { instrumentStorage } = f.mounted.ports
  const read = instrumentStorage.read.bind(instrumentStorage)
  const entered = deferred(), release = deferred()
  instrumentStorage.read = async key => { entered.resolve(); await release.promise; return read(key) }
  const controller = new AbortController()
  const pending = remote.readInputProgress('root', controller.signal)
  await entered.promise
  controller.abort()
  let result
  try { result = await pending } finally { release.resolve() }
  assert.equal(result.ok, false)
  assert.equal(result.error.code, 'gateway/cancelled')
  assert.deepEqual(Object.keys(wire[0].args), ['sessionId'])
  instrumentStorage.read = read
  assert.equal((await remote.readInputProgress('root', signal())).ok, true, 'a fresh call remains readable')
})

test('progress never starts native membership walks to reconcile stopped or unknown children', exactHost, async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(enabling)
  let catalogWalks = 0
  f.ctx.provide('subagents', { async listDescendants() { catalogWalks++; return [] } })
  f.child.status = 'running'
  const { remote } = await openClientRemote(t, f)
  const result = await remote.readInputProgress('root', signal())
  assert.equal(result.ok, true, JSON.stringify(result))
  assert.equal(result.value.windows.S.used, 1, 'the live child with a proven parent contributes to the lower bound')
  assert.deepEqual(result.value.windows.S.depth, { direct: 1, deeper: 0, unknown: 0 })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(catalogWalks, 0, 'a current UI read cannot schedule a background catalog or history walk')
  assert.equal(result.value.windows.S.countKnown, false, 'a passive read makes no missing catalog proof')
})

test('oversized legal current labels exceed the progress UTF-8 payload budget without any full-read fallback', async t => {
  const f = await fixture(t, { initialPolicy: enabling })
  const oversized = { ...workflow, axes: [{ ...workflow.axes[0], label: '年'.repeat(23000) }] }
  await f.apply('put-workflow', { value: oversized })
  await assert.rejects(progressRead(f), { code: 'invalid-input', message: 'input-progress-response-budget-exceeded' })
  const summary = await f.runtime.readSummaries(operator, { sessions: [{ sessionId: 'root' }] }, signal())
  assert.equal(summary.rows[0].status, 'current')
  assert.equal(summary.rows[0].summary.records.summary.pendingUserDecisionCount, 0)
  const full = await f.runtime.readSession(operator, 'root', signal())
  assert.equal(full.records.workflows[0].value.axes[0].label.length, 23000, 'lossless full read remains available')
})
