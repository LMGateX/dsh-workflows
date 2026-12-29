import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bindTasks, fixture, mountedFixture, loadSDK, sdk, core, caller, operator, signal, deferred, policy, workflow as legacyWorkflow, ticket } from './fixtures/runtime-host.mjs'

const workflow = { title: 'Task identities', axes: [] }

test('only the GUI document summary reports T; references grant identity, not work or occupancy', async t => {
  const f = await fixture(t, { initialPolicy: policy(undefined, { display: { inputSummary: true } }) })
  await f.apply('put-workflow', { value: workflow })
  await f.apply('put-task-reference', { localTicketId: 'A', value: { source: { kind: 'unverified' }, locator: 'private:reference' } })
  const before = await progressRead(f)
  assert.equal(before.deliveryMap, undefined)
  assert.equal(before.windows.T, undefined)
  const document = { batch: 'B', revision: 1, nodes: [{ id: 'new', phase: 'work' }] }
  f.ports.readDeliverySource = async () => ({ root: '/fixture', text: ['## delivery', '```json', JSON.stringify(document), '```'].join('\n') })
  await f.runtime.deliveryMap(caller('root'), 'root', { action: 'map', operationId: 'bind', expectedRevision: 0,
    mapping: { workflowId: 'flow', batch: 'B', source: 'delivery.md', section: 'delivery', rows: 'nodes', key: ['batch', 'id'],
      display: { stage: 'phase' }, occupancy: { acquire: ['work'] } } }, signal())
  const progress = await f.runtime.readInputProgress(operator, 'root', signal())
  assert.deepEqual(progress.caller, operator)
  assert.deepEqual(progress.scope, { kind: 'coordinator' })
  assert.equal(progress.records.summary.totalTaskReferences, 1)
  assert.equal(progress.records.summary.totalTickets, 0)
  assert.equal(progress.records.summary.decisionSource, 'unbound')
  assert.equal(progress.windows.T, undefined)
  assert.deepEqual(progress.deliveryMap, { total: 1, used: 1, capacity: 2, sources: [{ batch: 'B', source: 'delivery.md' }],
    progress: { completed: 0, inProgress: 1, blocked: 0 } })
  assert.equal(progress.windows.S.used, 0)
  assert.equal(progress.windows.S.countKnown, false, 'zero observed is not a known zero total')
  assert.deepEqual(progress.health, [])
  assert.doesNotMatch(JSON.stringify(progress), /private:reference|"phase"|"new"/)
  const agent = await progressRead(f, caller('root'))
  assert.equal(agent.deliveryMap, undefined)
  assert.equal(agent.windows.T, undefined)
})

const enabling = policy(undefined, { display: { inputSummary: true } })
const progressRead = (f, who = operator, sessionId = 'root', control = signal()) => f.runtime.readInputProgress(who, sessionId, control)

test('document summary rejects partial totals, impossible window counts and unexpected detail', async t => {
  const f = await fixture(t, { initialPolicy: enabling })
  const { parseInputProgress } = await import('../src/controls/remote-contract.ts')
  const base = await progressRead(f)
  const sources = [{ batch: 'Trial', source: 'plans/trial/delivery.md' }]
  const progress = { completed: 2, inProgress: 8, blocked: 1 }
  const map = { total: 11, used: 8, capacity: 7, sources, progress }
  const read = changes => parseInputProgress({ ...base, deliveryMap: { ...map, ...changes } })
  assert.deepEqual(read({}).deliveryMap, map)
  for (const invalid of [{ total: 10 }, { used: 7 }, { used: 9 }, { used: 10 }, { sources: [] }, { progress: null },
    { used: null, total: null }, { sources: [{ ...sources[0], owner: 'extra' }] },
    { sources: [{ ...sources[0], status: 'stale' }] },
    { total: null, used: null, progress: null, sources: [{ ...sources[0], status: 'other' }] }]) assert.throws(() => read(invalid))
})

test('the narrow Remote projection returns identity counts only and rejects invalid counts or scope', async t => {
  const f = await fixture(t, { initialPolicy: enabling })
  await f.apply('put-workflow', { value: workflow })
  await f.apply('put-task-reference', { localTicketId: 'A', value: { source: { kind: 'unverified' }, locator: 'task:A' } })
  const { parseInputProgress } = await import('../src/controls/remote-contract.ts')
  const progress = await progressRead(f)
  const [group] = parseInputProgress(progress).records.workflows
  assert.deepEqual(group, { workflowId: 'flow', lastActivity: 2, ticketCount: 0, referenceCount: 1, axes: [] })
  const read = changes => parseInputProgress({ ...progress, records: { ...progress.records, workflows: [{ ...group, ...changes }] } })
  for (const referenceCount of [-1, 1.5, null, '1', Number.MAX_SAFE_INTEGER + 1]) assert.throws(() => read({ referenceCount }), { code: 'invalid-input' })
  await bindTasks(f, 'flow', ['A'])
  await f.assign('old-child', 'flow', ['A'])
  const child = await progressRead(f, caller('old-child'), 'old-child')
  assert.deepEqual(parseInputProgress(child).records.workflows, [])
  const forged = { ...child.records, workflows: [{ ...group, workflowId: 'different' }] }
  assert.throws(() => parseInputProgress({ ...child, records: forged }), /exceeds the authorized scope/)
  assert.throws(() => read({ locator: 'not part of progress' }), { code: 'invalid-input' })
  // Internally consistent old DTOs cannot restore a second source of progress.
  const progressCounts = { unmarked: 1, 'not-started': 0, 'in-progress': 0, blocked: 0, delivered: 0 }
  assert.throws(() => read({ progressCounts }), { code: 'invalid-input' })
  const axes = [{ axisKey: 'status', label: 'Stage', counting: 'exclusive', unreported: 0, statuses: [{ statusKey: 'done', label: 'Complete', count: 0 }] }]
  assert.throws(() => read({ axes }), { code: 'invalid-input' })
  assert.throws(() => read({ ticketCount: 1 }), { code: 'invalid-input' })
  for (const key of ['totalTickets', 'awaitingImplementationCount']) {
    const records = { ...progress.records, summary: { ...progress.records.summary, [key]: 1 } }
    assert.throws(() => parseInputProgress({ ...progress, records }), { code: 'invalid-input' })
  }
})

test('a document grant exposes its handles, not same-name historical reference counts or occupancy', async t => {
  const f = await fixture(t, { initialPolicy: enabling })
  await f.apply('put-workflow', { value: workflow })
  for (const localTicketId of ['A', 'B', 'C']) await f.apply('put-task-reference', { localTicketId, value: { source: { kind: 'unverified' }, locator: `task:${localTicketId}` } })
  const global = await progressRead(f)
  assert.equal(global.records.workflows[0].referenceCount, 3)
  assert.equal(global.records.summary.totalTaskReferences, 3)
  assert.equal(global.deliveryMap, undefined)
  assert.doesNotMatch(JSON.stringify(global), /withheld test flag|task:[ABC]/, 'input projection returns counts, not marker or source bodies')
  assert.equal(global.records.summary.totalTickets, 0)
  await bindTasks(f, 'flow', ['A', 'C'])
  await f.assign('old-child', 'flow', ['A', 'C'])
  const scoped = await progressRead(f, caller('old-child'), 'old-child')
  assert.deepEqual(scoped.scope, { kind: 'assigned', workflowId: 'flow', ticketIds: ['A', 'C'] })
  assert.deepEqual(scoped.records.workflows, [])
  assert.equal(scoped.records.summary.totalTaskReferences, 0)
  assert.equal(scoped.deliveryMap, undefined)
  assert.doesNotMatch(JSON.stringify(scoped), /task:[ABC]/)
  const mapped = await progressRead(f)
  assert.equal(mapped.deliveryMap.total, 2)
  assert.equal(mapped.deliveryMap.used, 0)
  assert.equal(mapped.records.summary.totalTaskReferences, 1, 'only the unmapped historical reference remains')
})

test('progress scopes counts to the actual caller, retains the reference grouping, and refuses display OFF', async t => {
  const f = await fixture(t, { initialPolicy: enabling })
  await f.apply('put-workflow', { value: workflow })
  for (const localTicketId of ['A', 'B']) await f.apply('put-task-reference', { localTicketId, value: { source: { kind: 'unverified' }, locator: 'task:' + localTicketId } })
  await f.apply('put-workflow', { workflowId: 'references', value: { title: 'private workflow title', axes: [] } })
  await f.apply('put-task-reference', { workflowId: 'references', localTicketId: 'R', value: { source: { kind: 'unverified' }, locator: 'private reference locator' } })
  const root = await progressRead(f)
  assert.deepEqual(root.records.workflows.map(({ workflowId, ticketCount, referenceCount }) => [workflowId, ticketCount, referenceCount]), [['references', 0, 1], ['flow', 0, 2]])
  assert(!JSON.stringify(root).includes('private reference locator'))
  for (const group of root.records.workflows) {
    assert.deepEqual(group.axes, [])
    assert.equal(group.progressCounts, undefined)
  }
  await bindTasks(f, 'flow', ['A'])
  await f.assign('old-child', 'flow', ['A'])
  const child = await progressRead(f, caller('old-child'), 'old-child')
  assert.deepEqual(child.scope, { kind: 'assigned', workflowId: 'flow', ticketIds: ['A'] })
  assert.equal(child.records.summary.totalTaskReferences, 0)
  assert.equal(child.records.summary.countingScope, 'assignment')
  assert.deepEqual(child.records.workflows, [])
  assert.doesNotMatch(JSON.stringify(child), /private workflow title|private reference locator|task:[AB]/)
  await assert.rejects(progressRead(f, caller('old-child'), 'root'), { code: 'access-denied' })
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
  assert.equal(partial.windows.T, undefined)
  assert.equal(partial.windows.S.countKnown, false)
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

function historyEvents(versions) {
  const events = []
  const add = (action, fields) => events.push({ revision: events.length + 1, recordedAt: 12345, author: operator,
    command: { operationId: 'history-' + (events.length + 1), expectedRevision: events.length, workflowId: 'flow', action, ...fields } })
  add('put-workflow', { value: legacyWorkflow })
  add('put-ticket', { localTicketId: 'A', value: ticket('partial', 'current-ticket-private') })
  for (let i = 0; i < versions; i++) add('put-decision', { decisionId: 'D', value: { question: 'historical-question-only ' + '年'.repeat(150), status: 'historical' } })
  add('put-decision', { decisionId: 'D', value: { question: 'current-decision-private', status: 'pending', pending: true, addressee: { kind: 'user' } } })
  return events
}

function referenceDocument(events) {
  return { schemaVersion: 3, revision: events.length, events, dedup: [], coverage: [],
    checkpoint: { throughRevision: 0, state: { businessRevision: 0, viewerRevisions: {}, workflows: [], tickets: [], taskReferences: [], decisions: [], decisionViews: [] } } }
}

async function historyFixture(t, versions) {
  const events = historyEvents(versions)
  return mountedRecords(t, { schemaVersion: 1, revision: events.length, events })
}

async function mountedRecords(t, records) {
  const instance = { instrumentInstanceId: 'I', ownerSessionId: 'root', controlWorkspaceId: 'W' }
  const controls = { schemaVersion: 1, revision: 1, policy: { ...enabling, revision: 1 }, instances: [instance],
    associations: [{ sessionId: 'root', parentSessionId: null, instrumentInstanceId: 'I' }, { sessionId: 'child', parentSessionId: 'root', instrumentInstanceId: 'I' }] }
  const instruments = { ...instance, ...records }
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
    assert.equal(outcome.value.records.summary.decisionSource, 'unbound')
    assert.equal(outcome.value.records.summary.pendingUserDecisionCount, 0)
    assert.equal(outcome.value.records.summary.totalTickets, 0)
    assert.equal(outcome.value.windows.T, undefined)
    assert.equal(outcome.value.deliveryMap, undefined)
    assert.deepEqual(outcome.value.records.workflows, [])
    assert.equal(writes.length, baseline, 'progress must not persist history, knowledge, notifications or associations')
    assert(opened.slice(openBaseline).every(name => /^workflows_(?:instruments|windows|owner_decision_policy|(?:delivery_workspace|delivery_map|decision_map)_[0-9a-f]{40}$)/.test(name)), opened.slice(openBaseline).join(','))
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

test('mounted tools reject identity writes and replays; cold reads preserve evidence without exposing the legacy ledger', exactHost, async t => {
  const events = historyEvents(1)
  const command = { action: 'put-task-reference', operationId: 'add-ref', expectedRevision: events.length, workflowId: 'flow',
    localTicketId: 'R', value: { source: { kind: 'unverified' }, locator: 'task:R' } }
  events.push({ revision: events.length + 1, recordedAt: 12345, author: caller('root'), command })
  const { f, writes } = await mountedRecords(t, referenceDocument(events))
  const storage = f.mounted.ports.instrumentStorage
  const prior = await storage.read('I')
  assert.equal(prior.events.at(-2).command.value.question, 'current-decision-private')
  const fresh = { ...command, operationId: 'replace-ref', expectedRevision: prior.revision,
    value: { ...command.value, locator: 'attempted-replacement' } }
  for (const attempt of [fresh, fresh, command]) {
    const rejected = await f.execute('workflows_record', { request: { action: 'apply', command: attempt } })
    assert.equal(rejected.isError, true)
    assert.match(rejected.error.message, /read, detail, or help/)
    assert.deepEqual(await storage.read('I'), prior)
  }
  assert(!writes.includes('workflows_instruments'), 'neither a fresh write nor a replay can reach storage')
  const cold = await mountedFixture(t, { seedUnits: f.snapshotUnits() })
  for (const mount of [f, cold]) {
    const { records } = await mount.runtime.readObservedSession(operator, 'root', signal())
    assert.equal(records.businessRevision, prior.revision)
    assert.equal(records.taskReferences[0].value.locator, 'task:R')
    assert.doesNotMatch(JSON.stringify(records), /current-ticket-private|historical-question-only|current-decision-private/)
    assert.deepEqual(records.tickets, [])
    assert.deepEqual(records.decisions, [])
    assert.deepEqual(records.workflows[0].history[0].value.axes, [])
    assert.equal(records.workflows[0].history[0].revision, 1)
    assert.equal(records.capabilities.taskReferenceProgress, false)
    assert.deepEqual(await mount.mounted.ports.instrumentStorage.read('I'), prior)
  }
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

test('legal multibyte group identities exceed the progress UTF-8 budget without a full-read fallback', async t => {
  // Identity groups have no business axes. Each of these IDs is under 256 characters;
  // their combined DTO fits the character limit, but not the 64 KiB wire limit.
  const events = []
  const ids = Array.from({ length: 90 }, (_, index) => '年'.repeat(250) + index)
  for (const workflowId of ids) {
    const add = command => events.push({ revision: events.length + 1, recordedAt: 12345, author: operator,
      command: { operationId: 'group-' + events.length, expectedRevision: events.length, workflowId, ...command } })
    add({ action: 'put-workflow', value: workflow })
    add({ action: 'put-task-reference', localTicketId: 'A', value: { source: { kind: 'unverified' }, locator: 'task:A' } })
  }
  const { f } = await mountedRecords(t, referenceDocument(events))
  await assert.rejects(progressRead(f), { code: 'invalid-input', message: 'input-progress-response-budget-exceeded' })
  const summary = await f.runtime.readSummaries(operator, { sessions: [{ sessionId: 'root' }] }, signal())
  assert.equal(summary.rows[0].status, 'current')
  assert.equal(summary.rows[0].summary.records.summary.decisionSource, 'unbound')
  const full = await f.runtime.readSession(operator, 'root', signal())
  assert.deepEqual(full.records.taskReferences.map(row => row.workflowId).sort(), [...ids].sort())
})
