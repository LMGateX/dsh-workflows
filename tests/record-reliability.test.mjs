import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setImmediate as nextImmediate } from 'node:timers/promises'
import { caller, deferred, mountedFixture, operator, policy, signal } from './fixtures/runtime-host.mjs'
import { createTestSession } from './fixtures/session-sdk.mjs'

const workflow = { title: 'Task identities', axes: [] }

const reference = {
  action: 'put-task-reference', operationId: 'reference-write', expectedRevision: 1, workflowId: 'flow', localTicketId: 'A',
  value: { source: { kind: 'unverified' }, locator: 'tasks:A', label: 'Identity only' },
}

test('even a current owner cannot create an identity through a stale record action', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const store = f.mounted.ports.instrumentStorage, write = t.mock.method(store, 'compareAndSwap')
  const command = { action: 'put-workflow', operationId: 'stale-create', expectedRevision: 0, workflowId: 'flow', value: workflow }
  const result = await f.execute('workflows_record', { request: { action: 'apply', command } })
  assert.equal(result.isError, true)
  assert.equal(write.mock.callCount(), 0)
  const view = await f.runtime.readSession(operator, 'root', signal())
  assert.equal(view.records.businessRevision, 0)
  assert.deepEqual(view.records.workflows, [])
})

async function mountedRecords(t, options = {}) {
  const f = await mountedFixture(t, { futureNativeActivityKnown: true, ...options })
  await f.saveEnabledFixturePolicy(policy())
  await f.runtime.seedLegacyIdentity(caller('root'), 'root', { action: 'put-workflow', operationId: 'define-flow',
    expectedRevision: 0, workflowId: 'flow', value: workflow }, signal())
  await f.runtime.seedLegacyIdentity(caller('root'), 'root', reference, signal())
  return f
}

async function flushEffects(f) {
  await nextImmediate()
  await f.runtime.serializePolicyPermission(async () => undefined)
}

test('cancelling an operator history query frees the FIFO before storage returns and never writes or notifies', async t => {
  const f = await mountedRecords(t)
  const notices = []
  f.root.steer = message => { notices.push(message) }
  const store = f.mounted.ports.instrumentStorage, read = store.read.bind(store), cas = store.compareAndSwap.bind(store)
  const reading = deferred(), permit = deferred()
  let firstRead = true, calls = 0
  t.mock.method(store, 'read', async (...args) => {
    if (firstRead) { firstRead = false; reading.resolve(); await permit.promise }
    return read(...args)
  })
  t.mock.method(store, 'compareAndSwap', (...args) => { calls++; return cas(...args) })
  const stop = new AbortController(), reason = new Error('cancel selected read')
  let disposition = 'pending'
  const selected = control => f.runtime.historyAction(operator, 'root', { action: 'query', query: { kind: 'task-reference' } }, control)
  const pending = selected(stop.signal).then(
    () => { disposition = 'fulfilled' }, error => { disposition = error })
  let whileHeld, laterEffectPassed = false
  try {
    await Promise.race([reading.promise, pending.then(() => { throw disposition instanceof Error ? disposition : new Error('bypassed record read') })])
    assert.equal(calls, 0)
    stop.abort(reason)
    const next = f.runtime.serializePolicyPermission(async () => { laterEffectPassed = true })
    await nextImmediate()
    whileHeld = [disposition, laterEffectPassed]
    permit.resolve()
    await next
  } finally { permit.resolve(); await pending }
  await flushEffects(f)
  const cancelledView = await f.runtime.legacySnapshot(operator, 'root')
  assert.deepEqual({ outcome: disposition instanceof Error ? disposition.message : disposition, casCalls: calls,
    taskReferences: cancelledView.taskReferences.length, notices: notices.length, intents: (await f.runtimeStorage.read())?.notifications.length ?? 0 },
  { outcome: reason.message, casCalls: 0, taskReferences: 1, notices: 0, intents: 0 })
  assert.equal(whileHeld[0], reason, 'preserve the exact caller reason before the original read settles')
  assert.equal(whileHeld[1], true, 'the already-open pure read no longer holds the policy FIFO')

  const recovered = await selected(signal())
  assert.equal(recovered.sourceRevisions.records, 2)
  assert.deepEqual(recovered.rows, [], 'source reads never backfill historical copies')
  assert.equal(calls, 0)
  assert.equal(notices.length, 0)
})

for (const outcome of ['committed', 'receipt lost', 'conflict']) {
  test(`cancelling with a source compaction CAS in flight waits for its actual ${outcome} outcome`, async t => {
    const f = await mountedRecords(t)
    const notices = []
    f.root.steer = message => { notices.push(message) }
    const store = f.mounted.ports.instrumentStorage, cas = store.compareAndSwap.bind(store)
    const entered = deferred(), permit = deferred()
    const receiptError = new Error('fixture lost the storage acknowledgement')
    let calls = 0
    t.mock.method(store, 'compareAndSwap', async (...args) => {
      if (++calls !== 1) return cas(...args)
      entered.resolve()
      await permit.promise
      if (outcome === 'conflict') return false
      const saved = await cas(...args)
      if (outcome === 'receipt lost') throw receiptError
      return saved
    })
    const stop = new AbortController(), reason = new Error('cancel after record dispatch')
    let settled = false, laterEffectPassed = false
    const compact = control => f.runtime.historyAction(operator, 'root', {
      action: 'compact-source', domain: 'records', request: { operationId: 'compact-history', expectedRevision: 2 },
    }, control)
    const operation = compact(stop.signal).finally(() => { settled = true })
    try {
      await Promise.race([entered.promise, operation.then(() => { throw new Error('compaction bypassed storage CAS') })])
      stop.abort(reason)
      const next = f.runtime.serializePolicyPermission(async () => { laterEffectPassed = true })
      await nextImmediate()
      assert.equal(settled, false, 'cancellation is not a storage acknowledgement')
      assert.equal(laterEffectPassed, false, 'a later policy effect must not overtake an issued CAS')
      permit.resolve()
      await next
    } finally { permit.resolve(); await operation }
    const result = await operation
    await flushEffects(f)
    const view = await f.runtime.readSession(operator, 'root', signal())
    assert.equal(calls, 1, 'an aborted CAS conflict must not retry')
    assert.equal(view.records.revision, outcome === 'conflict' ? 2 : 3)
    assert.deepEqual(view.records.taskReferences, [])
    const retained = await f.runtime.legacySnapshot(operator, 'root')
    assert.equal(retained.taskReferences[0].value.locator, 'tasks:A')
    if (outcome === 'committed') {
      assert.equal(result.sourceOutcome, 'completed')
      assert.equal(result.appliedRevision, 3)
      assert.equal(result.receiptRecording, 'failed-or-uncertain')
    } else {
      assert.equal(result.phase, 'partial')
      assert.equal(result.sourceOutcome, outcome === 'conflict' ? 'not-started' : 'failed-or-uncertain')
      assert.equal(result.error, String(outcome === 'conflict' ? reason : receiptError))
    }

    const recovery = await compact(signal())
    assert.equal(recovery.replayed, outcome !== 'conflict')
    assert.equal(recovery.sourceOutcome, 'completed')
    assert.equal(recovery.appliedRevision, 3)
    await flushEffects(f)
    assert.equal(calls, outcome === 'conflict' ? 2 : 1)
    assert.equal(notices.length, 0, 'maintaining retained data is not a new task report')
  })
}

test('retired replay and update actions leave a proven model cut warm without issuing a CAS', async t => {
  const timings = []
  const f = await mountedRecords(t, {
    configureBeforeMount({ root }) { root.session = createTestSession(root.id, [], root.session.header) },
    runtimeCreated(_runtime, ports) { ports.reportConsumptionTiming = sample => { timings.push(sample) } },
  })
  await flushEffects(f)
  const store = f.mounted.ports.instrumentStorage, cas = store.compareAndSwap.bind(store)
  const write = t.mock.method(store, 'compareAndSwap', (...args) => cas(...args))
  async function step(n) {
    const admitted = await f.ctx.waterfall('agent/pre-step', { agent: f.root, messages: [], turn: 1, step: n, signal: signal() },
      async () => ({ kind: 'enter', messages: [] }))
    const contents = admitted.messages.filter(message => message.source.kind === 'workflows-controls')
    for (const message of contents) f.root.session.append('user/message', message, { surfaceOp: 'append' })
    return contents.length
  }
  assert.equal(await step(1), 1)
  assert.equal(await step(2), 0)
  assert.equal(timings.at(-1)?.mode, 'prepared-cache', 'positive control: the mounted cut is reusable')
  const start = timings.length
  const submit = command => f.execute('workflows_record', { request: { action: 'apply', command } })
  assert.equal((await submit(reference)).isError, true)
  assert.equal(await step(3), 0)
  const update = { ...reference, operationId: 'update-reference', expectedRevision: 2, value: { ...reference.value, locator: 'changed' } }
  assert.equal((await submit(update)).isError, true)
  assert.equal(await step(4), 0)
  assert.equal(write.mock.callCount(), 0)
  assert.deepEqual(timings.slice(start).map(({ mode, outcome }) => [mode, outcome]), [
    ['prepared-cache', 'current'], ['prepared-cache', 'current'],
  ])
})

test('historical references retain workflow identity without exposing a ticket, a T lease or a release query', async t => {
  const f = await mountedRecords(t)
  const seed = command => f.runtime.seedLegacyIdentity(caller('root'), 'root', command, signal())
  await seed({ action: 'put-workflow', operationId: 'other-flow', expectedRevision: 2, workflowId: 'other', value: workflow })
  await seed({ ...reference, operationId: 'other-A', expectedRevision: 3, workflowId: 'other',
    value: { ...reference.value, locator: 'other:A', label: 'Independent identity' } })
  const read = () => f.runtime.readSession(operator, 'root', signal())
  const before = await read()
  assert.deepEqual(before.records.taskReferences, [])
  const retained = await f.runtime.legacySnapshot(operator, 'root')
  assert.deepEqual(retained.taskReferences.map(row => [row.workflowId, row.localTicketId, row.value.locator]).sort(),
    [['flow', 'A', 'tasks:A'], ['other', 'A', 'other:A']])
  assert.equal(before.windows.T, undefined)
  assert.equal(before.pendingRelease, undefined)
  assert.equal(f.runtime.applyTicketWindow, undefined)
  for (const kind of ['pending-release', 'window-ticket', 'ticket']) {
    const reply = await f.execute('workflows_record', { request: { action: 'read', query: { kind } } })
    assert.equal(reply.isError, true, kind)
    assert.doesNotMatch(JSON.stringify(reply), /Independent identity|tasks:A/)
  }
  for (const [action, value] of [['put-ticket', { title: 'Legacy', statuses: { delivery: ['repair'] } }],
    ['set-task-progress', { status: 'in-progress' }]]) {
    const command = { action, operationId: 'invalid-' + action, workflowId: 'flow', localTicketId: 'A', expectedRevision: 4, value }
    const reply = await f.execute('workflows_record', { request: { action: 'apply', command } })
    assert.equal(reply.isError, true, action)
  }
  const after = await read()
  assert.equal(after.records.businessRevision, 4)
  assert.deepEqual(after.records.taskReferences, before.records.taskReferences)
  assert.deepEqual((await f.runtime.legacySnapshot(operator, 'root')).taskReferences, retained.taskReferences)
})
