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

async function mountedRecords(t, definition = workflow, options = {}) {
  const f = await mountedFixture(t, { futureNativeActivityKnown: true, ...options })
  await f.saveEnabledFixturePolicy(policy())
  await f.runtime.applyInstrument(caller('root'), 'root', { action: 'put-workflow', operationId: 'define-flow',
    expectedRevision: 0, workflowId: 'flow', value: definition }, signal())
  return f
}

async function flushEffects(f) {
  await nextImmediate()
  await f.runtime.serializePolicyPermission(async () => undefined)
}

test('cancelling an ordinary reference while its opened record read is held does not commit or notify', async t => {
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
  const stop = new AbortController(), reason = new Error('cancel before record dispatch')
  let disposition = 'pending'
  const write = f.runtime.applyInstrument(operator, 'root', reference, stop.signal).then(
    () => { disposition = 'fulfilled' }, error => { disposition = error })
  let whileHeld, laterEffectPassed = false
  try {
    await Promise.race([reading.promise, write.then(() => { throw disposition instanceof Error ? disposition : new Error('write bypassed record read') })])
    assert.equal(calls, 0)
    stop.abort(reason)
    const next = f.runtime.serializePolicyPermission(async () => { laterEffectPassed = true })
    await nextImmediate()
    whileHeld = [disposition, laterEffectPassed]
    permit.resolve()
    await next
  } finally { permit.resolve(); await write }
  await flushEffects(f)
  const cancelledView = await f.runtime.readSession(operator, 'root', signal())
  assert.deepEqual({ outcome: disposition instanceof Error ? disposition.message : disposition, casCalls: calls,
    taskReferences: cancelledView.records.taskReferences.length, notices: notices.length, intents: (await f.runtimeStorage.read())?.notifications.length ?? 0 },
  { outcome: reason.message, casCalls: 0, taskReferences: 0, notices: 0, intents: 0 })
  assert.equal(whileHeld[0], reason, 'preserve the exact caller reason before the original read settles')
  assert.equal(whileHeld[1], true, 'the already-open pure read no longer holds the policy FIFO')

  const committed = await f.runtime.applyInstrument(operator, 'root', reference, signal())
  const replay = await f.runtime.applyInstrument(operator, 'root', reference, signal())
  await flushEffects(f)
  assert.equal(committed.replayed, false, 'same operationId can now really submit')
  assert.equal(replay.replayed, true)
  assert.equal(replay.appliedRevision, committed.appliedRevision)
  assert.equal(replay.snapshot.taskReferences.length, 1)
  assert.equal(calls, 1)
  assert.equal(notices.length, 1)
})

async function cancelDuringPolicyPreparation(f, command, entering, permit) {
  const store = f.mounted.ports.instrumentStorage, cas = store.compareAndSwap
  let calls = 0
  store.compareAndSwap = (...args) => { calls++; return cas.call(store, ...args) }
  const stop = new AbortController(), reason = new Error('cancel while preparing owner policy')
  let result, laterEffectPassed = false, whileHeld
  const operation = f.runtime.applyInstrument(operator, 'root', command, stop.signal).then(
    value => { result = value }, error => { result = error })
  try {
    await Promise.race([entering.promise, operation.then(() => { throw result instanceof Error ? result : new Error('write bypassed policy preparation') })])
    stop.abort(reason)
    const next = f.runtime.serializePolicyPermission(async () => { laterEffectPassed = true })
    await nextImmediate()
    whileHeld = [result, laterEffectPassed, calls]
    permit.resolve()
    await next
  } finally {
    permit.resolve(); await operation
    store.compareAndSwap = cas
  }
  assert.equal(result, reason)
  assert.equal(calls, 0)
  return { whileHeld, reason }
}

for (const mode of ['new write', 'event replay', 'checkpoint replay']) {
  test(`ordinary record preparation releases an opened owner-policy read on cancellation: ${mode}`, async t => {
    let policyStore
    const f = await mountedRecords(t, workflow, { runtimeCreated(_runtime, ports) {
      const open = ports.openUnitStorage.bind(ports)
      t.mock.method(ports, 'openUnitStorage', async (suffix, parse) => {
        const store = await open(suffix, parse)
        if (suffix.startsWith('owner_decision_policy_')) policyStore = store
        return store
      })
    } })
    if (mode !== 'new write') {
      await f.runtime.applyInstrument(operator, 'root', reference, signal())
      await flushEffects(f)
    }
    if (mode === 'checkpoint replay') {
      await f.runtime.historyAction(caller('root'), 'root', { action: 'compact-source', domain: 'records',
        request: { operationId: 'checkpoint-references', expectedRevision: 2 } }, signal())
      const records = (await f.runtime.readSession(operator, 'root', signal())).records
      assert.equal(records.revision, 3)
      assert.deepEqual(records.changes, [], 'the original operation now replays through its checkpoint receipt')
    }
    assert.ok(policyStore, 'the successful workflow has already opened the policy domain')
    const read = policyStore.read.bind(policyStore), entering = deferred(), permit = deferred()
    let held = false
    t.mock.method(policyStore, 'read', async () => {
      if (!held) { held = true; entering.resolve(); await permit.promise }
      return read()
    })
    const notices = []
    f.root.steer = message => { notices.push(message) }
    const { whileHeld, reason } = await cancelDuringPolicyPreparation(f, reference, entering, permit)
    assert.deepEqual(whileHeld, [reason, true, 0], 'cancel before the leaf read completes, preserving the policy FIFO')
    await flushEffects(f)
    assert.equal(notices.length, 0)
    const retry = await f.runtime.applyInstrument(operator, 'root', reference, signal())
    assert.equal(retry.replayed, mode !== 'new write')
    assert.equal(retry.appliedRevision, 2)
  })
}

test('ordinary record preparation waits on a cold policy open without starting a read or CAS after cancellation', async t => {
  const opening = deferred(), permit = deferred()
  let held = false, reads = 0
  const f = await mountedFixture(t, { futureNativeActivityKnown: true, runtimeCreated(_runtime, ports) {
    const open = ports.openUnitStorage.bind(ports)
    t.mock.method(ports, 'openUnitStorage', async (suffix, parse) => {
      if (held || !suffix.startsWith('owner_decision_policy_')) return open(suffix, parse)
      held = true; opening.resolve(); await permit.promise
      const store = await open(suffix, parse), read = store.read.bind(store)
      t.mock.method(store, 'read', () => { reads++; return read() })
      return store
    })
  } })
  await f.saveEnabledFixturePolicy(policy())
  const command = { action: 'put-workflow', operationId: 'define-flow', expectedRevision: 0, workflowId: 'flow', value: workflow }
  const { whileHeld } = await cancelDuringPolicyPreparation(f, command, opening, permit)
  assert.deepEqual(whileHeld, [undefined, false, 0], 'the unfinished open still owns the FIFO')
  assert.equal(reads, 0, 'no leaf read starts after the open acknowledges a cancelled request')
  const retry = await f.runtime.applyInstrument(operator, 'root', command, signal())
  assert.equal(retry.replayed, false)
  assert.equal(retry.appliedRevision, 1)
  assert.equal(reads, 1)
})

for (const outcome of ['committed', 'receipt lost', 'conflict']) {
  test(`cancelling with a reference CAS in flight waits for its actual ${outcome} outcome`, async t => {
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
    const operation = f.runtime.applyInstrument(operator, 'root', reference, stop.signal).then(
      value => { settled = true; return { value } }, error => { settled = true; return { error } })
    try {
      await Promise.race([entered.promise, operation.then(result => { throw result.error ?? new Error('write bypassed storage CAS') })])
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
    assert.equal(view.records.taskReferences.length, outcome === 'conflict' ? 0 : 1)
    assert.equal(notices.length, outcome === 'committed' ? 1 : 0)
    if (outcome === 'committed') {
      assert.equal(result.value.replayed, false)
      assert.equal(result.value.appliedRevision, 2)
    } else {
      assert.equal(result.error, outcome === 'conflict' ? reason : receiptError)
    }

    const recovery = await f.runtime.applyInstrument(operator, 'root', reference, signal())
    assert.equal(recovery.replayed, outcome !== 'conflict')
    assert.equal(recovery.appliedRevision, 2)
    await flushEffects(f)
    assert.equal(calls, outcome === 'conflict' ? 2 : 1)
    assert.equal(notices.length, 1, 'replay repairs a missing intent but never duplicates an existing one')
  })
}

test('settled record replay and revision rejection keep a proven model cut warm without issuing a CAS', async t => {
  const timings = []
  const f = await mountedRecords(t, workflow, {
    configureBeforeMount({ root }) { root.session = createTestSession(root.id, [], root.session.header) },
    runtimeCreated(_runtime, ports) { ports.reportConsumptionTiming = sample => { timings.push(sample) } },
  })
  const apply = command => f.runtime.applyInstrument(caller('root'), 'root', command, signal())
  assert.equal((await apply(reference)).replayed, false)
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
  const replay = await apply(reference)
  assert.equal(replay.replayed, true)
  assert.equal(replay.appliedRevision, 2)
  assert.equal(await step(3), 0)
  await assert.rejects(apply({ ...reference, operationId: 'stale-reference-update', expectedRevision: 0 }), { code: 'revision-conflict' })
  assert.equal(await step(4), 0)
  assert.equal(write.mock.callCount(), 0)
  assert.deepEqual(timings.slice(start).map(({ mode, outcome }) => [mode, outcome]), [
    ['prepared-cache', 'current'], ['prepared-cache', 'current'],
  ])
})

test('task references retain workflow identity without exposing a ticket, a T lease or a release query', async t => {
  const f = await mountedRecords(t)
  const apply = command => f.runtime.applyInstrument(caller('root'), 'root', command, signal())
  await apply(reference)
  await apply({ action: 'put-workflow', operationId: 'other-flow', expectedRevision: 2, workflowId: 'other', value: workflow })
  await apply({ ...reference, operationId: 'other-A', expectedRevision: 3, workflowId: 'other',
    value: { ...reference.value, locator: 'other:A', label: 'Independent identity' } })
  const read = () => f.runtime.readSession(operator, 'root', signal())
  const before = await read()
  assert.deepEqual(before.records.taskReferences.map(row => [row.workflowId, row.localTicketId, row.value.locator]).sort(),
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
    await assert.rejects(apply(command), { code: 'invalid-input' })
  }
  const after = await read()
  assert.equal(after.records.businessRevision, 4)
  assert.deepEqual(after.records.taskReferences, before.records.taskReferences)
})
