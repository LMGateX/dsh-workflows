import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mountedFixture, fixture, caller, operator, policy, signal, workflow, ticket, actualAgent, deferred } from './fixtures/runtime-host.mjs'

// Recovery uses the authorized Runtime source-read seams or the SDK tool pipeline's typed value
// and rendered content. No preStep/model-step assembly is invoked and no automatic
// additionalContexts are consumed. Production postExecute hooks remain enabled.
// Native Agents/catalog entries below are controlled public fixtures, not live models.

function observeRecordSources(f, failures = new Set()) {
  const calls = [], watched = new WeakSet()
  const watch = (storage, name) => {
    if (watched.has(storage)) return storage
    watched.add(storage)
    const read = storage.read.bind(storage)
    storage.read = async (...args) => {
      calls.push(name)
      if (failures.has(name)) throw new Error('synthetic backend diagnostic')
      return read(...args)
    }
    return storage
  }
  watch(f.instrumentStorage, 'records')
  watch(f.windowStorage, 'windows')
  watch(f.resourceStorage, 'resources')
  for (const [name, store] of f.units) watch(store, name.split(/_[a-f0-9]{32,}$/)[0])
  const open = f.ports.openUnitStorage.bind(f.ports)
  f.ports.openUnitStorage = async (name, parse) => watch(await open(name, parse), name.split(/_[a-f0-9]{32,}$/)[0])
  const native = f.ports.nativeSubagentActivity.bind(f.ports)
  f.ports.nativeSubagentActivity = async (...args) => { calls.push('native-count'); return native(...args) }
  return calls
}

test('record workflow page reads only its source, not unrelated window and coordinator ledgers', async t => {
  const f = await fixture(t, { initialPolicy: policy() })
  await f.apply('put-workflow', { value: workflow })
  const { createModelTools } = await import('../src/model-tools.ts')
  const model = createModelTools(f.runtime), calls = observeRecordSources(f)
  const page = await model.current(caller('root'), { kind: 'workflow' }, signal())
  assert.equal(page.coverage, 'current')
  assert.deepEqual(page.rows.map(row => row.workflowId), ['flow'])
  assert.equal(page.revisions.business, 1)
  assert.equal(calls.filter(name => name === 'records').length, 1)
  assert.deepEqual(calls.filter(name => ['windows', 'native-count', 'worktrees', 'worktree_observations', 'resources'].includes(name)), [], 'a workflow page must not consult any of these unrelated domains')
})

test('fixed invalid record query shapes do not trigger business reads', async t => {
  const f = await fixture(t, { initialPolicy: policy() })
  await f.runtime.readModelIdentity(caller('root'), 'root', signal())
  const { createModelTools } = await import('../src/model-tools.ts')
  const model = createModelTools(f.runtime), calls = observeRecordSources(f)
  for (const query of [null, {}, { kind: 'policy.detail' }, { kind: 'window-summary' }, { kind: 'workflow', limit: 0 }, { kind: 'workflow', cursor: [] }, { kind: 'ticket', target: { workflowId: 'flow' } }]) {
    await assert.rejects(model.current(caller('root'), query, signal()), error => error.code === 'invalid-input')
  }
  assert.deepEqual(calls, [], 'fixed protocol errors must not construct a business projection')
})

test('a queued selected read sees assignment revocation, and cancelled reads publish nothing', { timeout: 10000 }, async t => {
  const f = await fixture(t, { initialPolicy: policy() })
  await f.apply('put-workflow', { value: workflow })
  await f.apply('put-ticket', { localTicketId: 'T1', value: ticket() })
  await f.assign('old-child', 'flow', ['T1'])
  const child = caller('old-child')
  const { createModelTools } = await import('../src/model-tools.ts')
  const model = createModelTools(f.runtime), query = { kind: 'ticket' }
  assert.equal((await model.current(child, query, signal())).rows[0].localTicketId, 'T1')

  const store = f.units.get('runtime_bindings'), compareAndSwap = store.compareAndSwap.bind(store)
  const writing = deferred(), release = deferred()
  store.compareAndSwap = async (...args) => { writing.resolve(); await release.promise; return compareAndSwap(...args) }
  const revoke = f.assign('old-child', null)
  await Promise.race([writing.promise, revoke])
  const reads = observeRecordSources(f)
  const control = new AbortController(), reason = new Error('synthetic caller cancellation')
  const cancelled = model.current(child, query, control.signal)
  const visible = model.current(child, query, signal())
  try {
    control.abort(reason)
    await assert.rejects(cancelled, error => error === reason)
    assert.equal(reads.includes('records'), false, 'neither selected read consults business sources before revocation settles')
  } finally { release.resolve() }
  await revoke
  const after = await visible
  assert.equal(after.scope.kind, 'assigned')
  assert.equal(after.scope.ticketCount, 0)
  assert.deepEqual(after.rows, [])
  assert.equal(after.total, 0)
})

test('a native-stop page keeps witnessed outcomes when worktree enrichment is unavailable', async t => {
  const f = await fixture(t, { initialPolicy: policy() })
  await f.runtime.readModelIdentity(caller('root'), 'root', signal())
  const { createModelTools } = await import('../src/model-tools.ts')
  const model = createModelTools(f.runtime)
  const calls = observeRecordSources(f, new Set(['worktree_observations']))
  f.stop({ itemId: 'stop-1', sessionId: 'worker', turn: 1, outcome: 'error', observed: 'subagent/end: error', cancelCause: null, diagnostic: null, evidence: null })
  const page = await model.current(caller('root'), { kind: 'native-stop' }, signal())
  assert.equal(page.coverage, 'current')
  assert.equal(page.reason, 'worktree-observation-source-unavailable')
  assert.equal(page.total, 1)
  assert.equal(page.nextCursor, null)
  assert.equal(page.rows[0].outcome, 'error')
  assert.equal(page.rows[0].createdWorktrees, undefined, 'unreadable tree enrichment must not claim none')
  assert.doesNotMatch(JSON.stringify(page), /synthetic backend diagnostic/)
  assert.deepEqual(calls.filter(name => !name.startsWith('runtime_')), ['windows', 'worktree_observations'])
})

async function modelRead(f, query, agent = f.root) {
  const result = await f.execute('mattpocock_record', { request: { action: 'read', ...(query ? { query } : {}) } }, agent)
  assert.equal(result.error, undefined)
  assert.equal(result.value.schemaVersion, 2, 'recovery must use the actual bounded typed model result, not an automatic snapshot')
  const rendered = result.content.filter(row => row.type === 'text').map(row => row.text).join('')
  assert.equal(rendered, JSON.stringify(result.value), 'typed value and actual model render carry identical recovery facts')
  assert(Buffer.byteLength(rendered) <= 65536)
  return result.value
}

test('mounted selected pages keep their CAS revisions and separate FIFO, projection, and dispatch', { timeout: 10000 }, async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  for (let index = 0; index < 6; ++index) {
    await f.runtime.applyInstrument(caller('root'), 'root', { action: 'put-workflow', operationId: 'seed-' + index, expectedRevision: index, workflowId: 'flow-' + index, value: workflow }, signal())
  }
  const unrelated = await modelRead(f, { kind: 'capability' })
  assert.equal(unrelated.revisions.business, null, 'do not claim an unread revision is current')

  const measure = async query => {
    const queued = deferred(), release = deferred()
    const original = f.runtime.readModelCurrent.bind(f.runtime)
    const ports = f.mounted.ports
    const recordsRead = ports.instrumentStorage.read.bind(ports.instrumentStorage)
    const windowsRead = ports.windowStorage.read.bind(ports.windowStorage)
    let enqueuedAt, releasedAt, projectedAt, settledAt, records = 0, windows = 0
    ports.instrumentStorage.read = (...args) => { records++; return recordsRead(...args) }
    ports.windowStorage.read = (...args) => { windows++; return windowsRead(...args) }
    f.runtime.readModelCurrent = async (...args) => {
      const held = deferred()
      const holder = f.runtime.serializePolicyPermission(async () => {
        held.resolve()
        await release.promise
        releasedAt = performance.now()
      })
      await held.promise
      enqueuedAt = performance.now()
      const pending = original(...args)
      queued.resolve()
      const view = await pending
      projectedAt = performance.now()
      await holder
      return view
    }
    try {
      const pending = modelRead(f, query).finally(() => { settledAt = performance.now() })
      try {
        await Promise.race([queued.promise, pending])
        assert.equal(settledAt, undefined)
        assert.equal(records + windows, 0, 'business sources are not consulted before their FIFO turn')
      } finally { release.resolve() }
      const result = await pending
      assert(enqueuedAt <= releasedAt && releasedAt <= projectedAt && projectedAt <= settledAt)
      return { result, counts: { records, windows }, times: { queueMs: releasedAt - enqueuedAt, projectionMs: projectedAt - releasedAt, dispatchTailMs: settledAt - projectedAt } }
    } finally {
      f.runtime.readModelCurrent = original
      ports.instrumentStorage.read = recordsRead
      ports.windowStorage.read = windowsRead
    }
  }
  const overview = await measure(undefined)
  assert.equal(overview.result.revisions.business, 6, 'overview still carries the actual business revision')
  assert.deepEqual(overview.counts, { records: 1, windows: 1 })
  const selected = await measure({ kind: 'workflow', limit: 2 })
  assert.deepEqual(selected.counts, { records: 1, windows: 0 })
  const page = selected.result
  assert.equal(page.shown, 2)
  assert.equal(page.total, 6)
  assert.equal(page.revisions.business, 6)
  assert.equal(page.revisions.viewer, 0)
  assert.equal(page.revisions.windows, null)
  t.diagnostic(JSON.stringify({ overview: { ...overview.times, reads: overview.counts }, selected: { ...selected.times, reads: selected.counts } }))
  const continuation = await f.execute(page.next.tool, { request: page.next.request })
  assert.equal(continuation.error, undefined)
  assert(continuation.value.rows.every(row => !page.rows.some(prior => prior.recordId === row.recordId)))
  const write = await f.execute('mattpocock_record', { request: { action: 'apply', command: { action: 'put-workflow', operationId: 'from-page-cas', expectedRevision: page.revisions.business, workflowId: 'next-flow', value: workflow } } })
  assert.equal(write.error, undefined)
  assert.equal(write.value.businessRevision, 7)
})

test('mounted record pages skip unrelated owner decision policy and live occupancy sources', async t => {
  let decisionPolicyReads = 0, nativeActivityReads = 0
  const f = await mountedFixture(t, { runtimeCreated(_runtime, ports) {
    const open = ports.openUnitStorage.bind(ports)
    ports.openUnitStorage = async (name, parse) => {
      const store = await open(name, parse)
      if (name.startsWith('owner_decision_policy_')) {
        const read = store.read.bind(store)
        store.read = (...args) => { decisionPolicyReads++; return read(...args) }
      }
      return store
    }
    const native = ports.nativeSubagentActivity.bind(ports)
    ports.nativeSubagentActivity = (...args) => { nativeActivityReads++; return native(...args) }
  } })
  await f.saveEnabledFixturePolicy(policy())
  await f.runtime.applyInstrument(caller('root'), 'root', { action: 'put-workflow', operationId: 'no-broadcast', expectedRevision: 0, workflowId: 'flow', value: workflow }, signal())
  await t.test('record rows', async () => {
    for (const kind of ['workflow', 'ticket', 'task-reference', 'status-count']) {
      decisionPolicyReads = 0; nativeActivityReads = 0
      const page = await modelRead(f, { kind })
      assert.equal(page.coverage, 'current')
      assert.equal(decisionPolicyReads, 0, kind + ' must not load owner decision policy')
      assert.equal(nativeActivityReads, 0, kind + ' must not sample native S occupancy')
    }
  })
  await t.test('window rows and release obligations', async () => {
    for (const kind of ['window-ticket', 'window-execution', 'pending-release']) {
      decisionPolicyReads = 0; nativeActivityReads = 0
      const page = await modelRead(f, { kind })
      assert.equal(page.coverage, 'current')
      assert.equal(nativeActivityReads, 0, kind + ' must not sample native S occupancy')
      assert.equal(decisionPolicyReads, 0, kind + ' must not load owner decision policy')
      if (kind === 'pending-release') {
        assert.equal(page.revisions.business, 1)
        assert.equal(typeof page.revisions.windows, 'number')
      }
    }
  })
  await modelRead(f, { kind: 'decision' })
  assert(decisionPolicyReads > 0, 'decision reads must retain their actual policy source')
  await modelRead(f)
  assert(nativeActivityReads > 0, 'the full overview still observes live S occupancy')
})

test('mounted health checks source faults and exact revisions without consulting owner decision policy', async t => {
  let policyReads = 0
  const watched = new WeakSet()
  const f = await mountedFixture(t, { runtimeCreated(_runtime, ports) {
    const open = ports.openUnitStorage.bind(ports)
    ports.openUnitStorage = async (name, parse) => {
      const store = await open(name, parse)
      if (name.startsWith('owner_decision_policy_') && !watched.has(store)) {
        watched.add(store)
        const read = store.read.bind(store)
        store.read = (...args) => { policyReads++; return read(...args) }
      }
      return store
    }
  } })
  await f.saveEnabledFixturePolicy(policy())
  await f.runtime.applyInstrument(caller('root'), 'root', { action: 'put-workflow', operationId: 'health-source', expectedRevision: 0, workflowId: 'flow', value: workflow }, signal())
  const overview = await modelRead(f)
  assert(policyReads > 0, 'the normal overview retains real recommendation policy facts')
  const { resourceStorage, instrumentStorage } = f.mounted.ports
  resourceStorage.read = async () => { throw new Error('private resource backend fault') }
  policyReads = 0
  const query = { kind: 'health', limit: 100 }
  const degraded = await modelRead(f, query)
  assert(degraded.rows.some(row => row.scope === 'resource' && row.status === 'unknown' && row.reason === 'source-unavailable'))
  assert(!degraded.rows.some(row => row.scope === 'pending-release' && row.status === 'unknown'), 'a working records source must not look unavailable because health omits business bodies')
  assert.deepEqual(degraded.revisions, overview.revisions)
  assert.equal(policyReads, 0, 'a health page must not authorize or project an unrelated recommendation source')

  instrumentStorage.read = async () => { throw new Error('private records backend fault') }
  const unavailable = await modelRead(f, query)
  for (const scope of ['records', 'workflow', 'ticket', 'task-reference', 'decision', 'status-count', 'pending-release']) {
    assert(unavailable.rows.some(row => row.scope === scope && row.status === 'unknown'), scope)
  }
  assert.equal(unavailable.revisions.business, null)
  assert.equal(unavailable.revisions.windows, overview.revisions.windows)
  assert.equal(policyReads, 0)
  assert.doesNotMatch(JSON.stringify({ degraded, unavailable }), /private .* backend fault/)
})

test('record model read alone recovers current window knowledge without preStep or consumed injection', async t => {
  const f = await mountedFixture(t, { futureNativeActivityKnown: true })
  await f.saveEnabledFixturePolicy(policy())
  const current = await modelRead(f)
  assert.equal(current.kind, 'current')
  assert.equal(current.windows.T.used, 0)
  assert.equal(current.windows.T.capacity, 2)
  assert.equal(current.windows.S.used, 0)
  assert.equal(current.windows.S.countKnown, true)
  assert.equal(current.windows.S.countReason, null)
  const health = await modelRead(f, { kind: 'health', limit: 100 })
  assert(health.rows.some(row => row.scope === 'native-count' && row.status === 'current'))
})

test('record recovery reports an unknown positive running lower bound rather than a known or empty count', async t => {
  const f = await mountedFixture(t, { configureBeforeMount({ ctx, child }) {
    child.status = 'running'
    ctx.provide('subagents', { async listChildren() { throw new Error('discovery unavailable') } })
  } })
  await f.saveEnabledFixturePolicy(policy())
  // One public read admits the live membership; the second observes the rejected discovery.
  await modelRead(f)
  const current = await modelRead(f)
  assert.equal(current.windows.S.used, 1)
  assert.equal(current.windows.S.countKnown, false)
  assert.equal(current.windows.S.countReason, 'native-subagent-listing-rejected')
  assert.equal(current.windows.S.depth.direct, 1)
  assert.equal(current.windows.S.depth.direct + current.windows.S.depth.deeper + current.windows.S.depth.unknown, 1)
  const health = await modelRead(f, { kind: 'health', limit: 100 })
  assert(health.rows.some(row => row.scope === 'native-count' && row.status === 'unknown' && row.reason === 'native-subagent-listing-rejected'))
  assert.equal(current.collections['native-stop'].total, 0)
})

let operation = 0
async function apply(f, action, fields, agent = f.root) {
  const current = await modelRead(f, undefined, agent)
  const result = await f.execute('mattpocock_record', { request: { action: 'apply', command: {
    operationId: 'recovery-op-' + ++operation, expectedRevision: action === 'set-decision-view' ? current.revisions.viewer : current.revisions.business,
    workflowId: 'flow', action, ...fields,
  } } }, agent)
  assert.equal(result.error, undefined)
  assert.equal(result.value.kind, 'receipt')
  assert(Buffer.byteLength(JSON.stringify(result.value)) <= 8192)
  return result.value
}
async function pages(f, kind, filter = {}, agent = f.root) {
  const rows = [], cursors = new Set()
  let cursor
  do {
    const page = await modelRead(f, { kind, limit: 1, ...filter, ...(cursor ? { cursor } : {}) }, agent)
    assert.equal(page.kind, 'page')
    assert.equal(page.coverage, 'current')
    assert.equal(page.shown, page.rows.length)
    assert(page.rows.length > 0 || page.total === 0, 'a nonempty stable query makes progress')
    rows.push(...page.rows)
    assert(rows.length <= page.total, 'bounded pagination cannot run beyond the advertised collection')
    if (!page.more) { assert.equal(page.nextCursor, null); assert.equal(rows.length, page.total); break }
    assert.equal(typeof page.nextCursor, 'string')
    assert(!cursors.has(page.nextCursor), 'continuation must advance instead of returning the same cursor')
    cursors.add(page.nextCursor)
    cursor = page.nextCursor
  } while (true)
  assert.equal(new Set(rows.map(row => row.recordId)).size, rows.length, 'stable pagination neither duplicates nor omits rows')
  return rows
}

test('model read and query recover every terminal held slot as pending release without releasing it', async t => {
  const f = await mountedFixture(t, { futureNativeActivityKnown: true })
  await f.saveEnabledFixturePolicy(policy())
  const terminal = { title: 'Delivery', axes: [{ axisKey: 'delivery', label: 'Delivery', counting: 'exclusive',
    statuses: [{ statusKey: 'partial', label: 'Partial' }, { statusKey: 'delivered', label: 'Delivered', terminal: true }] }] }
  await apply(f, 'put-workflow', { value: terminal })
  for (const localTicketId of ['T1', 'T2', 'T3']) {
    await apply(f, 'put-ticket', { localTicketId, value: ticket() })
    const held = await f.execute('mattpocock_window', { request: { action: 'reserve', operationId: 'hold-' + localTicketId, workflowId: 'flow', localTicketId } })
    assert.equal(held.error, undefined)
    await apply(f, 'put-ticket', { localTicketId, value: ticket('delivered') })
  }
  const overview = await modelRead(f)
  assert.equal(overview.windows.T.used, 3)
  assert.equal(overview.windows.T.overcommitted, true)
  const obligations = overview.collections['pending-release']
  assert.equal(obligations.total, 3)
  assert.equal(obligations.more, true)
  assert.equal(obligations.shown, 2)
  assert.deepEqual(obligations.query, { tool: 'mattpocock_record', action: 'read', query: { kind: 'pending-release', limit: 20 } })
  const rows = await pages(f, 'pending-release')
  assert.deepEqual(rows.map(row => row.localTicketId).sort(), ['T1', 'T2', 'T3'])
  for (const row of rows) {
    assert.equal(row.generation, 1)
    assert.equal(row.label, 'Delivered')
    assert.equal(row.workflowId, 'flow')
  }
  assert.equal((await modelRead(f)).windows.T.used, 3, 'recovery reads never author a release')
  assert.deepEqual((await pages(f, 'window-ticket')).map(row => row.recordId).sort(), rows.map(row => row.recordId).sort())
})

test('hidden matters survive management OFF, and a later focused query does not clear them', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  await apply(f, 'put-workflow', { value: workflow })
  for (const decisionId of ['D1', 'D2', 'D3']) {
    await apply(f, 'put-decision', { decisionId, value: { question: 'Old workflow obligation ' + decisionId, status: 'pending-user', pending: true,
      awaitingImplementation: true, addressee: { kind: 'user', principalId: 'user:operator' } } })
    await apply(f, 'set-decision-view', { decisionId, value: { read: true, hidden: true } })
  }
  await apply(f, 'put-workflow', { workflowId: 'new-focus', value: workflow })
  const before = await modelRead(f)
  const instruments = f.mounted.ports.instrumentStorage
  const persisted = await instruments.read(before.instance.instrumentInstanceId)
  assert(persisted)
  const policyState = await f.runtime.readPolicy(operator, signal())
  const off = await f.runtime.savePolicy(operator, { extensionEnabled: false, defaults: {}, workspaceOverrides: {} }, policyState.revision, signal())
  const denied = await f.execute('mattpocock_record', { request: { action: 'read' } })
  assert.equal(denied.isError, true)
  assert.equal(denied.error.info.code, 'UNKNOWN_TOOL')
  assert.equal((await f.runtime.readPolicy(operator, signal())).extensionEnabled, false)
  assert.deepEqual(await instruments.read(before.instance.instrumentInstanceId), persisted, 'silence preserves the existing durable record exactly')

  await f.runtime.savePolicy(operator, policy(), off.revision, signal())
  const focused = await pages(f, 'decision', { workflowId: 'new-focus' })
  assert.deepEqual(focused, [], 'a new workflow query narrows rows but does not resolve old matters')
  const rows = await pages(f, 'decision')
  assert.deepEqual(rows.map(row => row.decisionId).sort(), ['D1', 'D2', 'D3'])
  assert(rows.every(row => row.pending === true && row.awaitingImplementation === true))
  for (const row of rows) assert.deepEqual(row.view, { hidden: true, read: true })
  const latest = await modelRead(f)
  assert.equal(latest.records.summary.pendingDecisionCount, 3)
  assert.equal(latest.records.summary.pendingUserDecisionCount, 3)
  assert.equal(latest.records.summary.awaitingImplementationCount, 3)
  assert.equal(latest.revisions.viewer, 3)
})

const catalog = id => ({ kind: 'child', id, mode: 'continuable', activity: 'running', hasChildren: false })
for (const outcome of ['error', 'unobservable']) {
  test('record recovery discovers native-stop ' + outcome + ' and its health without an injected snapshot', { timeout: 10000 }, async t => {
    let acceptNotice
    const noticed = new Promise(resolve => { acceptNotice = resolve })
    const deniedIdentityReads = []
    const f = await mountedFixture(t, { configureBeforeMount({ ctx, agents }) {
      const worker = actualAgent('worker', { parent: 'root', managed: true })
      worker.status = 'running'
      agents.set(worker.id, worker)
      ctx.provide('subagents', { async listDescendants() { return [catalog('worker')] } })
      if (outcome === 'unobservable') ctx.provide('sessionPersistence', { async stat(id) {
        if (id !== worker.id) return undefined
        // Disposal rechecks the cold identity independently of the former-run log lookup.
        deniedIdentityReads.push(id)
        throw new Error('cold worker identity unavailable')
      } })
    } })
    f.mounted.ports.notifyOwner = async input => { acceptNotice(input); return { status: 'accepted', messageId: 'recovery-wake' } }
    await f.saveEnabledFixturePolicy(policy())
    const before = await modelRead(f)
    assert.equal(before.windows.S.used, 1)
    assert.equal(before.windows.S.countKnown, true)
    if (outcome === 'error') {
      f.ctx.emit('subagent/end', { id: 'worker', runId: 'recovery-failed-run', provider: 'spawn', local: true, stopReason: 'error' })
    } else {
      const worker = f.agents.get('worker')
      f.agents.delete('worker')
      f.ctx.emit('agent/disposed', { agent: worker })
    }
    await noticed
    const current = await modelRead(f)
    assert.equal(current.collections['native-stop'].total, 1)
    assert.equal(current.collections['native-stop'].coverage, 'current')
    const rows = await pages(f, 'native-stop')
    assert.equal(rows[0].sessionId, 'worker')
    assert.equal(rows[0].outcome, outcome)
    assert.equal(rows[0].diagnostic, null, 'no unavailable cause is invented')
    if (outcome === 'unobservable') {
      assert.equal(rows[0].turn, null)
      assert.equal(rows[0].cancelCause, null)
      assert.match(JSON.stringify(rows[0].evidence), /worker/)
      assert.equal(rows[0].observed, 'child log could not be read')
      assert.deepEqual(deniedIdentityReads, ['worker'], 'disposal still checks current cold identity and fails closed')
      assert.deepEqual(f.sessionReads, ['worker'], 'outcome recovery only reads the witnessed worker log, once')
    }
    const health = await modelRead(f, { kind: 'health', limit: 100 })
    assert(health.rows.some(row => row.scope === 'native-subagent-outcome' && row.status === 'unsupported'))
  })
}

test('mounted native stops preserve witnessed facts across enrichment failures but not authority loss', { timeout: 15000 }, async t => {
  let observationFailed = false, bindingFailed = false
  const f = await mountedFixture(t, { configureBeforeMount({ ctx, agents, child }) {
    child.status = 'running'
    const second = actualAgent('second-worker', { parent: 'root', managed: true })
    second.status = 'running'
    agents.set(second.id, second)
    ctx.provide('subagents', { async listDescendants() { return [catalog(child.id), catalog(second.id)] } })
  }, runtimeCreated(_runtime, ports) {
    const open = ports.openUnitStorage.bind(ports)
    ports.openUnitStorage = async (name, parse) => {
      const store = await open(name, parse)
      const observations = name.startsWith('worktree_observations_'), bindings = name.startsWith('worktrees_')
      if (observations || bindings) {
        const read = store.read.bind(store)
        store.read = async (...args) => {
          if (observations && observationFailed || bindings && bindingFailed) throw new Error('private fixture worktree fault')
          return read(...args)
        }
      }
      return store
    }
  } })
  const noticed = deferred()
  f.mounted.ports.notifyOwner = async input => { noticed.resolve(); return { status: 'accepted', messageId: 'stop-fault-wake' } }
  await f.saveEnabledFixturePolicy(policy())
  await modelRead(f)
  await f.runtime.postExecute(caller(f.child.id), { name: 'create_worktree', arguments: { name: 'stop-tree' }, callId: 'stop-tree-call', rootCallId: 'stop-tree-call', token: {}, agent: f.child, signal: signal(), deferContext() {}, concludeTurn() {} }, { isError: false, value: { path: '/trees/stop-tree', branch: 'stop-tree', baseCommit: 'b'.repeat(40), repositoryRoot: '/repo' } }, '1:1')
  f.ctx.emit('subagent/end', { id: f.child.id, runId: 'stop-fault-run', provider: 'spawn', local: true, stopReason: 'error' })
  await noticed.promise
  const query = { kind: 'native-stop' }
  const healthy = await modelRead(f, query)
  assert.equal(healthy.total, 1)
  assert.equal(healthy.rows[0].createdWorktrees[0].branch, 'stop-tree')

  const assigned = await modelRead(f, undefined, f.child)
  assert.equal(assigned.collections['native-stop'].coverage, 'restricted')
  assert.equal(assigned.collections['native-stop'].query, null)
  assert.equal((await modelRead(f, query, f.child)).total, null)
  const assignedHealth = await modelRead(f, { kind: 'health', limit: 100 }, f.child)
  assert(assignedHealth.rows.some(row => row.scope === 'native-stop' && row.status === 'restricted'))
  assert(!assignedHealth.rows.some(row => row.scope === 'native-subagent-outcome'))

  bindingFailed = true
  try {
    const partial = await modelRead(f)
    for (const kind of ['worktree-observation', 'native-execution']) {
      assert.equal(partial.collections[kind].coverage, 'current', 'the primary source remains readable')
      assert.equal(partial.collections[kind].total, 1)
      assert.equal(partial.collections[kind].reason, 'worktree-binding-source-unavailable')
      const detail = await modelRead(f, { kind })
      assert.equal(detail.rows[0].lane, undefined, 'the unrelated binding outage prevents complete lane inference')
    }
    assert.equal(partial.collections['native-stop'].reason, null, 'the separate binding ledger is not a native stop source')
  } finally { bindingFailed = false }

  const windows = f.mounted.ports.windowStorage, readWindows = windows.read.bind(windows)
  const runtime = f.runtimeStorage, readRuntime = runtime.read.bind(runtime)
  let fault, runtimeFailures = 0
  windows.read = async (...args) => {
    if (fault === 'windows') throw new Error('private fixture windows fault')
    if (fault === 'runtime-once') runtimeFailures = 1
    if (fault === 'runtime-unverified') runtimeFailures = Infinity
    return readWindows(...args)
  }
  runtime.read = async (...args) => {
    if (runtimeFailures > 0) { runtimeFailures--; throw new Error('private fixture runtime fault') }
    return readRuntime(...args)
  }
  for (const [failure, reason] of [['windows', 'windows-source-unavailable'], ['runtime-once', 'runtime-source-unavailable'], ['observations', 'worktree-observation-source-unavailable']]) {
    await t.test(failure, async () => {
      fault = failure
      observationFailed = failure === 'observations'
      try {
        const page = await modelRead(f, query)
        assert.equal(page.rows[0]?.outcome, 'error', 'still emit the actual observed outcome')
        assert.equal(page.coverage, 'current', 'the primary set of witnessed stops is still known')
        assert.equal(page.reason, reason)
        assert.equal(page.total, 1)
        assert.equal(page.more, false)
        assert.equal(page.nextCursor, null)
        if (observationFailed) assert.equal(page.rows[0].createdWorktrees, undefined)
        else {
          assert.equal(page.rows[0].lane, undefined)
          assert.equal(page.rows[0].createdWorktrees[0].branch, 'stop-tree')
        }
        const overview = await modelRead(f)
        assert.equal(overview.collections['native-stop'].rows[0]?.outcome, 'error')
        assert.equal(overview.collections['native-stop'].coverage, 'current')
        assert.equal(overview.collections['native-stop'].total, 1)
        assert.equal(overview.collections['native-stop'].reason, reason)
        const health = await modelRead(f, { kind: 'health', limit: 100 })
        assert(health.rows.some(row => row.scope === 'native-stop' && row.reason === reason))
        assert(health.rows.some(row => row.scope === 'native-subagent-outcome'))
        assert.doesNotMatch(JSON.stringify({ overview, health, page }), /private fixture/)
      } finally { fault = undefined; observationFailed = false; runtimeFailures = 0 }
    })
  }
  const appeared = deferred()
  f.mounted.ports.notifyOwner = async () => { appeared.resolve(); return { status: 'accepted', messageId: 'second-stop-wake' } }
  f.ctx.emit('subagent/end', { id: 'second-worker', runId: 'stop-second-run', provider: 'spawn', local: true, stopReason: 'error' })
  await appeared.promise
  observationFailed = true
  try {
    const first = await modelRead(f, { ...query, limit: 1 })
    assert.equal(first.total, 2)
    assert.equal(first.shown, 1)
    assert.equal(first.more, true)
    assert.equal(first.reason, 'worktree-observation-source-unavailable')
    const second = await modelRead(f, first.next.request.query)
    assert.equal(second.rows.length, 1)
    assert.notEqual(second.rows[0].sessionId, first.rows[0].sessionId)
    assert.equal(second.nextCursor, null)
    observationFailed = false
    const stale = await f.execute(first.next.tool, { request: first.next.request })
    assert.equal(stale.isError, true, 'restored enrichment invalidates the pagination cut')
    assert.match(stale.error.message, /changed/i)
    const recovered = await modelRead(f, { ...query, limit: 1 })
    assert.equal(recovered.reason, null)
    assert.equal(recovered.total, 2)
  } finally { observationFailed = false }

  fault = 'runtime-unverified'
  try {
    const denied = await f.execute('mattpocock_record', { request: { action: 'read', query } })
    assert.equal(denied.isError, true)
    assert.doesNotMatch(JSON.stringify(denied.content), /stop-tree|private fixture|subagent[/]end/)
  } finally { fault = undefined; runtimeFailures = 0 }
})

test('record recovery exposes a native worktree creation observation for disposition without claiming physical verification', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  await modelRead(f, undefined, f.child)
  // This is a controlled native tool-result event, not an authored business record or
  // proof that this test created a real tree. The unavailable Git seam must stay unknown.
  await f.runtime.postExecute(caller('child'), { name: 'create_worktree', arguments: { name: 'recovery-tree' },
    callId: 'native-recovery-tree', rootCallId: 'native-recovery-tree', token: {}, agent: f.child, signal: signal(),
    deferContext() {}, concludeTurn() {} }, { isError: false, value: { path: '/trees/recovery', branch: 'recovery-tree',
      baseCommit: 'a'.repeat(40), repositoryRoot: '/repo' } }, '1:1')
  f.agents.delete('child')
  f.ctx.emit('agent/disposed', { agent: f.child })
  const current = await modelRead(f)
  assert.equal(current.collections['worktree-observation'].total, 1)
  const rows = await pages(f, 'worktree-observation')
  assert.equal(rows[0].path, '/trees/recovery')
  assert.equal(rows[0].branch, 'recovery-tree')
  assert.equal(rows[0].creatorSessionId, 'child')
  assert.equal(rows[0].businessState, 'open')
  assert.equal(rows[0].businessSource, 'authored')
  assert.equal(rows[0].source, 'program')
  assert.notEqual(rows[0].checkState, 'verified')
  assert.equal(rows[0].lane, null)
  assert.equal(rows[0].creatorActivity, 'gone', 'the observed tree remains open for disposition after its creator is gone')
  assert.equal(rows[0].detail.action, 'detail')
})

test('assigned model recovery preserves all-ticket and creator scope without opening coordinator history or registries', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  await apply(f, 'put-workflow', { value: workflow })
  for (const localTicketId of ['T1', 'T2']) await apply(f, 'put-ticket', { localTicketId, value: ticket() })
  const assign = await f.execute('mattpocock_assign', { request: { sessionId: 'child', workflowId: 'flow', ticketIds: ['T1'] } })
  assert.equal(assign.error, undefined)
  const matter = (question, ticketIds) => ({ question, status: 'pending', pending: true, awaitingImplementation: true, ...(ticketIds ? { ticketIds } : {}) })
  await apply(f, 'put-decision', { decisionId: 'assigned', value: matter('Assigned visible matter', ['T1']) })
  await apply(f, 'put-decision', { decisionId: 'mixed', value: matter('coordinator-private-mixed-marker', ['T1', 'T2']) })
  await apply(f, 'put-decision', { decisionId: 'owner-ticketless', value: matter('coordinator-private-ticketless-marker') })
  await apply(f, 'put-decision', { decisionId: 'own-ticketless', value: matter('Creator visible matter') }, f.child)
  const current = await modelRead(f, undefined, f.child)
  assert.equal(current.scope.kind, 'assigned')
  assert.equal(current.scope.workflowId, 'flow')
  assert.equal(current.scope.ticketCount, 1)
  assert.equal(current.records.summary.totalTickets, 1)
  assert.equal(current.records.summary.pendingDecisionCount, 2)
  assert.equal(current.records.summary.awaitingImplementationCount, 2)
  const visible = await pages(f, 'decision', {}, f.child)
  assert.deepEqual(visible.map(row => row.decisionId).sort(), ['assigned', 'own-ticketless'])
  assert(!JSON.stringify(visible).includes('coordinator-private'))
  assert.deepEqual((await pages(f, 'ticket', {}, f.child)).map(row => row.localTicketId), ['T1'])
  for (const kind of ['resource', 'worktree-binding', 'worktree-observation', 'native-execution']) {
    const restricted = current.collections[kind]
    assert.equal(restricted.coverage, 'restricted')
    assert.equal(restricted.total, null, 'unavailable registry size is not a zero claim')
    assert.equal(restricted.query, null, 'overview cannot offer a coordinator registry locator')
    const query = await modelRead(f, { kind, limit: 1 }, f.child)
    assert.equal(query.coverage, 'restricted')
    assert.deepEqual(query.rows, [])
  }
  const history = await f.execute('mattpocock_history', { request: { action: 'query', query: { kind: 'decision', limit: 20 } } }, f.child)
  assert(history.error || history.isError)
  assert.match(JSON.stringify(history.error ?? history.value), /coordinator|access-denied/)
  assert(Buffer.byteLength(JSON.stringify(history.error ?? history.value)) <= 8192)
  const revoked = await f.execute('mattpocock_assign', { request: { sessionId: 'child', workflowId: null } })
  assert.equal(revoked.error, undefined)
  const empty = await modelRead(f, undefined, f.child)
  assert.equal(empty.scope.kind, 'assigned')
  assert.equal(empty.scope.workflowId, null)
  assert.equal(empty.scope.ticketCount, 0)
  assert.equal(empty.records.summary.pendingDecisionCount, 0)
  assert.deepEqual(await pages(f, 'decision', {}, f.child), [])
})
