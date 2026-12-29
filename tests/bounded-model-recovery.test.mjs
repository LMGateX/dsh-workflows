import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bindTasks, mountedFixture, fixture, caller, operator, policy, signal, actualAgent, deferred } from './fixtures/runtime-host.mjs'

const workflow = { title: 'Flow', axes: [] }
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
  for (const query of [null, {}, { kind: 'policy.detail' }, { kind: 'window-summary' }, { kind: 'workflow', limit: 0 }, { kind: 'workflow', cursor: [] }, { kind: 'task-reference', target: { workflowId: 'flow' } }]) {
    await assert.rejects(model.current(caller('root'), query, signal()), error => error.code === 'invalid-input')
  }
  assert.deepEqual(calls, [], 'fixed protocol errors must not construct a business projection')
})

test('a queued selected read sees assignment revocation, and cancelled reads publish nothing', { timeout: 10000 }, async t => {
  const f = await fixture(t, { initialPolicy: policy() })
  await bindTasks(f, 'flow', ['T1'])
  await f.assign('old-child', 'flow', ['T1'])
  const child = caller('old-child')
  const { createModelTools } = await import('../src/model-tools.ts')
  const model = createModelTools(f.runtime), query = { kind: 'task-reference' }
  const before = await model.current(child, query, signal())
  assert.equal(before.scope.workflowId, 'flow')
  assert.equal(before.scope.ticketCount, 1)
  assert.deepEqual(before.rows, [], 'a document grant does not manufacture historical references')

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
  assert.equal(page.reason, null)
  assert.equal(page.total, 1)
  assert.equal(page.nextCursor, null)
  assert.equal(page.rows[0].outcome, 'error')
  assert.equal(page.rows[0].createdWorktrees, undefined, 'unreadable tree enrichment must not claim none')
  assert.doesNotMatch(JSON.stringify(page), /synthetic backend diagnostic/)
  assert(!calls.includes('worktree_observations'))
})

async function modelRead(f, query, agent = f.root) {
  const result = await f.execute('workflows_record', { request: { action: 'read', ...(query ? { query } : {}) } }, agent)
  assert.equal(result.error, undefined)
  assert.equal(result.value.schemaVersion, 2, 'recovery must use the actual bounded typed model result, not an automatic snapshot')
  const rendered = result.content.filter(row => row.type === 'text').map(row => row.text).join('')
  assert.equal(rendered, JSON.stringify(result.value), 'typed value and actual model render carry identical recovery facts')
  assert(Buffer.byteLength(rendered) <= 65536)
  return result.value
}

test('mounted selected pages keep their historical revisions and separate FIFO, projection, and dispatch', { timeout: 10000 }, async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  for (let index = 0; index < 6; ++index) {
    await f.runtime.seedLegacyIdentity(caller('root'), 'root', { action: 'put-workflow', operationId: 'seed-' + index, expectedRevision: index, workflowId: 'flow-' + index, value: workflow }, signal())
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
  assert.equal(continuation.value.revisions.business, 6)
  assert.equal(continuation.value.total, 6)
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
  await f.runtime.seedLegacyIdentity(caller('root'), 'root', { action: 'put-workflow', operationId: 'no-broadcast', expectedRevision: 0, workflowId: 'flow', value: workflow }, signal())
  await t.test('record rows', async () => {
    for (const kind of ['workflow', 'task-reference']) {
      decisionPolicyReads = 0; nativeActivityReads = 0
      const page = await modelRead(f, { kind })
      assert.equal(page.coverage, 'current')
      assert.equal(decisionPolicyReads, 0, kind + ' must not load owner decision policy')
      assert.equal(nativeActivityReads, 0, kind + ' must not sample native S occupancy')
    }
  })
  await t.test('execution rows', async () => {
    for (const kind of ['window-execution']) {
      decisionPolicyReads = 0; nativeActivityReads = 0
      const page = await modelRead(f, { kind })
      assert.equal(page.coverage, 'current')
      assert.equal(nativeActivityReads, 0, kind + ' must not sample native S occupancy')
      assert.equal(decisionPolicyReads, 0, kind + ' must not load owner decision policy')
    }
  })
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
  await f.runtime.seedLegacyIdentity(caller('root'), 'root', { action: 'put-workflow', operationId: 'health-source', expectedRevision: 0, workflowId: 'flow', value: workflow }, signal())
  const overview = await modelRead(f)
  const { instrumentStorage } = f.mounted.ports
  policyReads = 0
  const query = { kind: 'health', limit: 100 }
  const degraded = await modelRead(f, query)
  assert.deepEqual(degraded.revisions, overview.revisions)
  assert.equal(policyReads, 0, 'a health page must not authorize or project an unrelated recommendation source')

  instrumentStorage.read = async () => { throw new Error('private records backend fault') }
  const unavailable = await modelRead(f, query)
  for (const scope of ['records', 'workflow', 'task-reference']) {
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
  assert.equal(current.windows.T, undefined)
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
  const f = await mountedFixture(t, { configureBeforeMount({ ctx, agents, child }) {
    child.status = 'running'
    const second = actualAgent('second-worker', { parent: 'root', managed: true })
    second.status = 'running'
    agents.set(second.id, second)
    ctx.provide('subagents', { async listDescendants() { return [catalog(child.id), catalog(second.id)] } })
  } })
  const noticed = deferred()
  f.mounted.ports.notifyOwner = async input => { noticed.resolve(); return { status: 'accepted', messageId: 'stop-fault-wake' } }
  await f.saveEnabledFixturePolicy(policy())
  await modelRead(f)
  await f.ctx.waterfall('tools/post-execute', { name: 'create_worktree', arguments: { name: 'stop-tree' }, callId: 'stop-tree-call', rootCallId: 'stop-tree-call', token: {}, agent: f.child, signal: signal(), deferContext() {}, concludeTurn() {} }, { isError: false, value: { path: '/trees/stop-tree', branch: 'stop-tree', baseCommit: 'b'.repeat(40), repositoryRoot: '/repo' } }, async () => ({ kind: 'accept' }))
  f.ctx.emit('subagent/end', { id: f.child.id, runId: 'stop-fault-run', provider: 'spawn', local: true, stopReason: 'error' })
  await noticed.promise
  const query = { kind: 'native-stop' }
  const healthy = await modelRead(f, query)
  assert.equal(healthy.total, 1)
  assert.equal(healthy.rows[0].createdWorktrees, undefined)

  const assigned = await modelRead(f, undefined, f.child)
  assert.equal(assigned.collections['native-stop'].coverage, 'restricted')
  assert.equal(assigned.collections['native-stop'].query, null)
  assert.equal((await modelRead(f, query, f.child)).total, null)
  const assignedHealth = await modelRead(f, { kind: 'health', limit: 100 }, f.child)
  assert(assignedHealth.rows.some(row => row.scope === 'native-stop' && row.status === 'restricted'))
  assert(!assignedHealth.rows.some(row => row.scope === 'native-subagent-outcome'))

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
  for (const [failure, reason] of [['windows', 'windows-source-unavailable'], ['runtime-once', 'runtime-source-unavailable']]) {
    await t.test(failure, async () => {
      fault = failure
      try {
        const page = await modelRead(f, query)
        assert.equal(page.rows[0]?.outcome, 'error', 'still emit the actual observed outcome')
        assert.equal(page.coverage, 'current', 'the primary set of witnessed stops is still known')
        assert.equal(page.reason, reason)
        assert.equal(page.total, 1)
        assert.equal(page.more, false)
        assert.equal(page.nextCursor, null)
        assert.equal(page.rows[0].createdWorktrees, undefined)
        const overview = await modelRead(f)
        assert.equal(overview.collections['native-stop'].rows[0]?.outcome, 'error')
        assert.equal(overview.collections['native-stop'].coverage, 'current')
        assert.equal(overview.collections['native-stop'].total, 1)
        assert.equal(overview.collections['native-stop'].reason, reason)
        const health = await modelRead(f, { kind: 'health', limit: 100 })
        assert(health.rows.some(row => row.scope === 'native-stop' && row.reason === reason))
        assert(health.rows.some(row => row.scope === 'native-subagent-outcome'))
        assert.doesNotMatch(JSON.stringify({ overview, health, page }), /private fixture/)
      } finally { fault = undefined; runtimeFailures = 0 }
    })
  }
  const appeared = deferred()
  f.mounted.ports.notifyOwner = async () => { appeared.resolve(); return { status: 'accepted', messageId: 'second-stop-wake' } }
  f.ctx.emit('subagent/end', { id: 'second-worker', runId: 'stop-second-run', provider: 'spawn', local: true, stopReason: 'error' })
  await appeared.promise
  const first = await modelRead(f, { ...query, limit: 1 })
  assert.equal(first.total, 2)
  assert.equal(first.shown, 1)
  assert.equal(first.more, true)
  const second = await modelRead(f, first.next.request.query)
  assert.equal(second.rows.length, 1)
  assert.notEqual(second.rows[0].sessionId, first.rows[0].sessionId)
  assert.equal(second.nextCursor, null)

  fault = 'runtime-unverified'
  try {
    const denied = await f.execute('workflows_record', { request: { action: 'read', query } })
    assert.equal(denied.isError, true)
    assert.doesNotMatch(JSON.stringify(denied.content), /stop-tree|private fixture|subagent[/]end/)
  } finally { fault = undefined; runtimeFailures = 0 }
})

test('record recovery does not create tree navigation after native tool events', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  await modelRead(f, undefined, f.child)
  // This is a controlled native tool-result event, not an authored business record or
  // proof that this test created a real tree. The unavailable Git seam must stay unknown.
  await f.ctx.waterfall('tools/post-execute', { name: 'create_worktree', arguments: { name: 'recovery-tree' },
    callId: 'native-recovery-tree', rootCallId: 'native-recovery-tree', token: {}, agent: f.child, signal: signal(),
    deferContext() {}, concludeTurn() {} }, { isError: false, value: { path: '/trees/recovery', branch: 'recovery-tree',
      baseCommit: 'a'.repeat(40), repositoryRoot: '/repo' } }, async () => ({ kind: 'accept' }))
  f.agents.delete('child')
  f.ctx.emit('agent/disposed', { agent: f.child })
  const current = await modelRead(f)
  assert.doesNotMatch(JSON.stringify(current), /recovery-tree|worktree-observation|worktree-binding/)
})

test('document scope does not grant access to matching historical references, workflows or coordinator registries', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  await f.runtime.seedLegacyIdentity(caller('root'), 'root', { action: 'put-workflow', operationId: 'historical-flow', expectedRevision: 0, workflowId: 'flow', value: workflow }, signal())
  for (const [index, localTicketId] of ['T1', 'T2'].entries()) {
    await f.runtime.seedLegacyIdentity(caller('root'), 'root', { action: 'put-task-reference', workflowId: 'flow', localTicketId,
      operationId: 'historical-' + localTicketId, expectedRevision: index + 1, value: { source: { kind: 'unverified' }, locator: 'private-' + localTicketId } }, signal())
  }
  await bindTasks(f, 'flow', ['T1', 'T2'])
  const prior = await pages(f, 'task-reference')
  assert.deepEqual(prior.map(row => row.localTicketId), ['T1', 'T2'])
  const locator = prior[0].detail.locator
  const request = { action: 'detail', locator }
  assert.match((await f.execute('workflows_record', { request })).value.data, /private-T1/)
  const assign = await f.execute('workflows_assign', { request: { sessionId: 'child', workflowId: 'flow', ticketIds: ['T1'] } })
  assert.equal(assign.error, undefined)
  const current = await modelRead(f, undefined, f.child)
  assert.equal(current.scope.kind, 'assigned')
  assert.equal(current.scope.workflowId, 'flow')
  assert.equal(current.scope.ticketCount, 1)
  const scopeRequest = { action: 'detail', locator: current.scopeDetail.locator }
  const scope = await f.execute('workflows_record', { request: scopeRequest }, f.child)
  assert.equal(scope.value.done, true)
  assert.deepEqual(JSON.parse(scope.value.data).ticketIds, ['T1'])
  assert.deepEqual(await pages(f, 'workflow', {}, f.child), [])
  assert.deepEqual(await pages(f, 'task-reference', {}, f.child), [])
  const denied = await f.execute('workflows_record', { request }, f.child)
  assert.equal(denied.isError, true)
  assert.doesNotMatch(JSON.stringify([current, denied]), /private-T[12]/)
  for (const kind of ['native-execution']) {
    const restricted = current.collections[kind]
    assert.equal(restricted.coverage, 'restricted')
    assert.equal(restricted.total, null, 'unavailable registry size is not a zero claim')
    assert.equal(restricted.query, null, 'overview cannot offer a coordinator registry locator')
    const query = await modelRead(f, { kind, limit: 1 }, f.child)
    assert.equal(query.coverage, 'restricted')
    assert.deepEqual(query.rows, [])
  }
  const history = await f.execute('workflows_history', { request: { action: 'query', query: { kind: 'task-reference', limit: 20 } } }, f.child)
  assert(history.error || history.isError)
  assert.match(JSON.stringify(history.error ?? history.value), /coordinator|access-denied/)
  assert(Buffer.byteLength(JSON.stringify(history.error ?? history.value)) <= 8192)
  const revoked = await f.execute('workflows_assign', { request: { sessionId: 'child', workflowId: null } })
  assert.equal(revoked.error, undefined)
  const empty = await modelRead(f, undefined, f.child)
  assert.equal(empty.scope.kind, 'assigned')
  assert.equal(empty.scope.workflowId, null)
  assert.equal(empty.scope.ticketCount, 0)
  assert.equal((await f.execute('workflows_record', { request: scopeRequest }, f.child)).isError, true)
  assert.deepEqual(await pages(f, 'task-reference', {}, f.child), [])
  assert.deepEqual((await pages(f, 'task-reference')).map(row => row.localTicketId), ['T1', 'T2'])
})
