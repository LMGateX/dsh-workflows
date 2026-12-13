import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setImmediate as nextImmediate } from 'node:timers/promises'
import { caller, deferred, mountedFixture, operator, policy, signal, workflow } from './fixtures/runtime-host.mjs'
import { createTestSession } from './fixtures/session-sdk.mjs'

const decision = {
  action: 'put-decision', operationId: 'decision-write', expectedRevision: 1, workflowId: 'flow', decisionId: 'D',
  value: { question: 'Which documented option should we use?', status: 'open', pending: true },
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

test('cancelling an ordinary decision while its opened record read is held does not commit or notify', async t => {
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
  const write = f.runtime.applyInstrument(operator, 'root', decision, stop.signal).then(
    () => { disposition = 'fulfilled' }, error => { disposition = error })
  let whileHeld, laterEffectPassed = false
  try {
    await reading.promise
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
    decisions: cancelledView.records.decisions.length, notices: notices.length, intents: (await f.runtimeStorage.read())?.notifications.length ?? 0 },
  { outcome: reason.message, casCalls: 0, decisions: 0, notices: 0, intents: 0 })
  assert.equal(whileHeld[0], reason, 'preserve the exact caller reason before the original read settles')
  assert.equal(whileHeld[1], true, 'the already-open pure read no longer holds the policy FIFO')

  const committed = await f.runtime.applyInstrument(operator, 'root', decision, signal())
  const replay = await f.runtime.applyInstrument(operator, 'root', decision, signal())
  await flushEffects(f)
  assert.equal(committed.replayed, false, 'same operationId can now really submit')
  assert.equal(replay.replayed, true)
  assert.equal(replay.appliedRevision, committed.appliedRevision)
  assert.equal(replay.snapshot.decisions.length, 1)
  assert.equal(calls, 1)
  assert.equal(notices.length, 1)
})

async function cancelDuringPolicyPreparation(f, command, entering, permit) {
  const store = f.mounted.ports.instrumentStorage, cas = store.compareAndSwap
  let calls = 0
  store.compareAndSwap = (...args) => { calls++; return cas.call(store, ...args) }
  const stop = new AbortController(), reason = new Error('cancel while preparing decision policy')
  let result, laterEffectPassed = false, whileHeld
  const operation = f.runtime.applyInstrument(operator, 'root', command, stop.signal).then(
    value => { result = value }, error => { result = error })
  try {
    await entering.promise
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
      await f.runtime.applyInstrument(operator, 'root', decision, signal())
      await flushEffects(f)
    }
    if (mode === 'checkpoint replay') {
      await f.runtime.historyAction(caller('root'), 'root', { action: 'compact-source', domain: 'records',
        request: { operationId: 'checkpoint-decisions', expectedRevision: 2 } }, signal())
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
    const { whileHeld, reason } = await cancelDuringPolicyPreparation(f, decision, entering, permit)
    assert.deepEqual(whileHeld, [reason, true, 0], 'cancel before the leaf read completes, preserving the policy FIFO')
    await flushEffects(f)
    assert.equal(notices.length, 0)
    const retry = await f.runtime.applyInstrument(operator, 'root', decision, signal())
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
  test(`cancelling with a decision CAS in flight waits for its actual ${outcome} outcome`, async t => {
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
    const operation = f.runtime.applyInstrument(operator, 'root', decision, stop.signal).then(
      value => { settled = true; return { value } }, error => { settled = true; return { error } })
    try {
      await entered.promise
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
    assert.equal(view.records.decisions.length, outcome === 'conflict' ? 0 : 1)
    assert.equal(notices.length, outcome === 'committed' ? 1 : 0)
    if (outcome === 'committed') {
      assert.equal(result.value.replayed, false)
      assert.equal(result.value.appliedRevision, 2)
    } else {
      assert.equal(result.error, outcome === 'conflict' ? reason : receiptError)
    }

    const recovery = await f.runtime.applyInstrument(operator, 'root', decision, signal())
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
  assert.equal((await apply(decision)).replayed, false)
  await flushEffects(f)
  const store = f.mounted.ports.instrumentStorage, cas = store.compareAndSwap.bind(store)
  const write = t.mock.method(store, 'compareAndSwap', (...args) => cas(...args))
  async function step(n) {
    const admitted = await f.ctx.waterfall('agent/pre-step', { agent: f.root, messages: [], turn: 1, step: n, signal: signal() },
      async () => ({ kind: 'enter', messages: [] }))
    const contents = admitted.messages.filter(message => message.source.kind === 'mattpocock-controls')
    for (const message of contents) f.root.session.append('user/message', message, { surfaceOp: 'append' })
    return contents.length
  }
  assert.equal(await step(1), 1)
  assert.equal(await step(2), 0)
  assert.equal(timings.at(-1)?.mode, 'prepared-cache', 'positive control: the mounted cut is reusable')
  const start = timings.length
  const replay = await apply(decision)
  assert.equal(replay.replayed, true)
  assert.equal(replay.appliedRevision, 2)
  assert.equal(await step(3), 0)
  await assert.rejects(apply({ ...decision, operationId: 'stale-decision-update', expectedRevision: 0 }), { code: 'revision-conflict' })
  assert.equal(await step(4), 0)
  assert.equal(write.mock.callCount(), 0)
  assert.deepEqual(timings.slice(start).map(({ mode, outcome }) => [mode, outcome]), [
    ['prepared-cache', 'current'], ['prepared-cache', 'current'],
  ])
})

test('held T reports terminal status and label only from the selected workflow axis', async t => {
  const definition = { title: 'Readiness', axes: [
    { axisKey: 'delivery', label: 'Delivery', counting: 'exclusive', statuses: [
      { statusKey: 'ready', label: 'Delivered', terminal: true },
    ] },
    { axisKey: 'review', label: 'Review', counting: 'overlapping', statuses: [
      { statusKey: 'ready', label: 'Ready for review' }, { statusKey: 'queued', label: 'Queued for review' },
    ] },
  ] }
  const f = await mountedRecords(t, definition)
  const apply = (command, flow = 'flow') => f.runtime.applyInstrument(caller('root'), 'root', { workflowId: flow, ...command }, signal())
  const window = (action, localTicketId, operationId, generation, workflowId = 'flow') => f.runtime.applyTicketWindow(caller('root'), 'root',
    { action, operationId, workflowId, localTicketId, ...(generation === undefined ? {} : { generation }) }, signal())
  async function current() {
    const result = await f.execute('mattpocock_record', { request: { action: 'read', query: { kind: 'pending-release' } } })
    assert.equal(result.isError, false, result.error?.message)
    assert.equal(result.value.coverage, 'current')
    return result.value.rows.map(({ workflowId, localTicketId, generation, label }) => ({ workflowId, localTicketId, generation, label }))
  }
  await apply({ action: 'put-ticket', operationId: 'report-A', expectedRevision: 1, localTicketId: 'A',
    value: { title: 'A', statuses: { review: ['ready', 'queued'] } } })
  await apply({ action: 'put-ticket', operationId: 'report-B', expectedRevision: 2, localTicketId: 'B',
    value: { title: 'B', statuses: { delivery: ['ready'], review: ['ready'] } } })
  await window('reserve', 'A', 'hold-A')
  await window('reserve', 'B', 'hold-B')

  const open = await f.runtime.readSession(operator, 'root', signal())
  assert.equal(open.windows.T.used, 2, 'release advice does not release T')
  const expected = [{ workflowId: 'flow', localTicketId: 'B', generation: 1, label: 'Delivered' }]
  assert.deepEqual({ full: open.pendingRelease, current: await current() }, { full: expected, current: expected })

  await window('release', 'B', 'release-B', 1)
  assert.equal((await f.runtime.readSession(operator, 'root', signal())).windows.T.used, 1)
  assert.deepEqual(await current(), [])
  await window('reacquire', 'B', 'hold-B-again', 1)
  await window('release', 'B', 'late-release-B', 1)
  assert.equal((await f.runtime.readSession(operator, 'root', signal())).windows.T.used, 2)
  assert.deepEqual(await current(), [{ ...expected[0], generation: 2 }], 'a stale release generation does not free the current hold')

  await window('release', 'B', 'release-B-again', 2)
  await apply({ action: 'put-workflow', operationId: 'define-nonterminal', expectedRevision: 3,
    value: { title: 'No terminal states', axes: [{ ...definition.axes[0], statuses: [{ statusKey: 'ready', label: 'Ready only' }] }] } }, 'other')
  await apply({ action: 'put-ticket', operationId: 'report-C', expectedRevision: 4, localTicketId: 'C',
    value: { title: 'C', statuses: { delivery: ['ready'] } } }, 'other')
  await window('reserve', 'C', 'hold-C', undefined, 'other')
  assert.equal((await f.runtime.readSession(operator, 'root', signal())).windows.T.used, 2)
  assert.deepEqual(await current(), [], 'another workflow cannot borrow a terminal definition')
})
