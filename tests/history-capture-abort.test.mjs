import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { setImmediate as tick } from 'node:timers/promises'
import { actualAgent, caller, deferred, fixture, loadSDK, mountedFixture, policy, signal, ticket, workflow } from './fixtures/runtime-host.mjs'
import { createTestSession } from './fixtures/session-sdk.mjs'

const { createUserMessage } = await loadSDK('@deepseek-ai/dsh-llm')
const propose = (f, agent, control, messages, step) => f.ctx.waterfall('agent/pre-step', {
  agent, messages, turn: 1, step, signal: control,
}, async () => ({ kind: 'enter', messages }))

const text = messages => messages.map(message => message.content[0].text).join('')
const unitName = (kind, instance, length) => kind + '_' + createHash('sha256').update(instance).digest('hex').slice(0, length)
const ticketWrite = (sessionId, revision, localTicketId) => ({
  operationId: `${sessionId}-${localTicketId}`, expectedRevision: revision, workflowId: 'flow', localTicketId, action: 'put-ticket', value: ticket(),
})
const assertSilentTimeout = (messages, samples) => {
  assert.deepEqual(messages, [], 'no unverified facts or timeout diagnostic enters the model')
  assert.equal(samples.at(-1)?.mode, 'refresh')
  assert.equal(samples.at(-1)?.outcome, 'timeout')
  assert.equal(samples.at(-1)?.stage, 'projection')
}

test('timed-out history catch-up releases other scopes without a late CAS; the next step retries once', { timeout: 8000 }, async t => {
  const f = await fixture(t, { known: true, initialPolicy: policy(), consumptionTimeoutMs: 200 })
  const root = caller('root'), other = caller('other')
  for (const id of ['root', 'other']) await f.apply('put-workflow', { value: workflow }, id)
  const first = await f.read('root'), independent = await f.read('other')
  const history = f.units.get(unitName('history', first.instance.instrumentInstanceId, 56))
  assert.ok(history, 'the Runtime has already opened this history handle')
  const read = history.read.bind(history), cas = history.compareAndSwap.bind(history)
  const originalRevision = (await read()).revision
  // A successful business write whose derived history did not make it to storage.
  history.compareAndSwap = async () => { throw new Error('fixture private initial fault before CAS') }
  const seeded = await f.runtime.applyInstrument(root, 'root', ticketWrite('root', first.records.businessRevision, 'NEEDS-HISTORY'), signal())
  assert.equal(f.runtime.modelMutationOutcome(seeded).historyCapture.status, 'failed')
  assert.equal((await read()).revision, originalRevision)
  assert.match(text(await f.runtime.preStep(root, signal(), [], '0:1')), /durability-commit-failed/,
    'an issued history CAS failure is reported once before retrying capture')

  const entered = deferred(), release = deferred(), physicalRead = deferred()
  let reads = 0, writes = 0
  history.read = async () => {
    if (++reads !== 1) return read()
    entered.resolve()
    await release.promise
    try { return await read() } finally { physicalRead.resolve() }
  }
  history.compareAndSwap = (...args) => { writes++; return cas(...args) }
  const samples = []
  f.ports.reportConsumptionTiming = sample => samples.push(sample)
  const preparing = f.runtime.preStep(root, signal(), [], '1:1')
  let writing, consuming
  try {
    await entered.promise
    writing = f.runtime.applyInstrument(other, 'other', ticketWrite('other', independent.records.businessRevision, 'OTHER'), signal())
    assertSilentTimeout(await preparing, samples)
    consuming = f.runtime.preStep(other, signal(), [], '2:1')
    assert.match(text(await consuming), /Current runtime facts/, 'other scope is current while the abandoned read is still gated')
    assert.equal((await writing).snapshot.tickets[0].localTicketId, 'OTHER')
    assert.deepEqual({ reads, writes }, { reads: 1, writes: 0 })
  } finally {
    release.resolve()
    await physicalRead.promise
    await Promise.allSettled([preparing, writing, consuming])
  }
  await tick()
  assert.equal(writes, 0, 'a late successful physical read did not start capture')
  assert.equal((await read()).revision, originalRevision)
  assert.match(text(await f.runtime.preStep(root, signal(), [], '1:2')), /Current runtime facts/)
  assert.equal(writes, 1, 'the first current-scoped retry did exactly one CAS')
  const page = await f.runtime.historyAction(root, 'root', { action: 'query', query: { kind: 'ticket' } }, signal())
  assert.equal(page.rows.filter(row => row.recordId.includes('NEEDS-HISTORY')).length, 1)
  assert.equal(writes, 1)
})

test('mounted pre-step abort frees the FIFO while an open worktree registry query is still running', { timeout: 8000 }, async t => {
  let ports
  const f = await mountedFixture(t, { futureNativeActivityKnown: true, runtimeCreated(_, runtimePorts) { ports = runtimePorts }, configureBeforeMount({ root, agents }) {
    const other = actualAgent('other')
    agents.set(other.id, other)
    for (const agent of [root, other]) agent.session = createTestSession(agent.id, [], agent.session.header)
  } })
  const otherAgent = f.agents.get('other'), other = caller('other')
  const open = ports.openUnitStorage.bind(ports)
  let registry
  ports.openUnitStorage = async (...args) => {
    const store = await open(...args)
    if (args[0].startsWith('worktrees_') && !registry) registry = store
    return store
  }
  await f.saveEnabledFixturePolicy(policy())
  const first = await f.runtime.readSession(caller('root'), 'root', signal())
  assert.equal(first.instance.ownerSessionId, 'root')
  assert.ok(registry, 'root worktree storage already opened during the full Runtime read')
  await propose(f, otherAgent, signal(), [], 1) // admit the independent owner and its storage
  const otherView = await f.runtime.readSession(other, 'other', signal())
  const otherWorkflow = await f.runtime.applyInstrument(other, 'other', {
    operationId: 'other-workflow', expectedRevision: otherView.records.businessRevision, workflowId: 'flow', action: 'put-workflow', value: workflow,
  }, signal())

  const entered = deferred(), release = deferred(), physicalRead = deferred()
  const rawRead = registry.read.bind(registry)
  const reason = new Error('fixture private exact caller abort'), lateError = new Error('fixture private late read failure')
  let reads = 0, physicalSettled = false
  registry.read = async () => {
    // The compact current projection reads first; only the subsequent capture query waits.
    if (++reads !== 2) return rawRead()
    entered.resolve()
    await release.promise
    physicalSettled = true
    physicalRead.resolve()
    throw lateError
  }
  const control = new AbortController()
  const native = createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'untouched admitted input' }] })
  const preparing = propose(f, f.root, control.signal, [native], 1)
  let writing, consuming
  try {
    await entered.promise
    const rejected = assert.rejects(preparing, error => error === reason)
    control.abort(reason)
    writing = f.runtime.applyInstrument(other, 'other', ticketWrite('other', otherWorkflow.snapshot.businessRevision, 'MOUNTED-OTHER'), signal())
    await rejected
    // Prove FIFO progress before starting admission. A step racing this writer may
    // render a body but legitimately drop it if its source changes before publication.
    assert.equal((await writing).snapshot.tickets[0].localTicketId, 'MOUNTED-OTHER', 'the independent write settles before releasing the abandoned read')
    consuming = propose(f, otherAgent, signal(), [native], 2)
    const current = await consuming
    assert.equal(current.kind, 'enter')
    assert.equal(current.messages[0], native)
    assert.match(text(current.messages.slice(1)), /Current runtime facts/, 'another admitted session is current before the late read settles')
    assert.match(text(current.messages.slice(1)), /MOUNTED-OTHER/, 'the verified step sees the settled independent write')
    assert.equal(physicalSettled, false, 'the abandoned physical read remains in flight through publication')
    assert.equal(reads, 2)
  } finally {
    release.resolve()
    await physicalRead.promise
    await Promise.allSettled([preparing, writing, consuming])
  }
  await tick()
  const retry = await propose(f, f.root, signal(), [native], 2)
  assert.equal(retry.messages[0], native)
  assert.match(text(retry.messages.slice(1)), /Current runtime facts/)
  assert.doesNotMatch(text(retry.messages), /fixture private|consumption-timeout|history-capture-unavailable/)
})

test('mounted capture does not start an unsubmitted history CAS after the owner policy is no longer current', { timeout: 8000 }, async t => {
  const f = await mountedFixture(t, { enabledNativeCounter: true, configureBeforeMount({ root, agents }) {
    const parent = actualAgent('other')
    for (const agent of [root, parent]) agent.session = createTestSession(agent.id, [], agent.session.header)
    agents.set(parent.id, parent)
  } })
  const ports = f.mounted.ports, open = ports.openUnitStorage.bind(ports)
  let history
  ports.openUnitStorage = async (...args) => {
    const store = await open(...args)
    if (args[0].startsWith('history_')) history ??= store
    return store
  }
  ports.flushSession = async () => true
  ports.createContinuable = async (exec, request) => {
    const agent = actualAgent(request.childId, { parent: exec.agent.id, managed: true })
    f.agents.set(agent.id, agent)
    return { childId: agent.id, messageId: 'fixture native creation' }
  }
  const root = caller('root')
  await f.runtime.delegate(root, { operationId: 'seed-binding', description: 'Worker', prompt: 'Fixture' },
    { agent: f.root, callId: 'seed-binding', signal: signal() })
  await f.runtime.readSession(root, 'root', signal())
  const { rows: [row] } = await f.runtime.worktreeAction(root, 'root', { action: 'read' }, signal())
  await f.runtime.worktreeAction(root, 'root', { action: 'update', command: {
    operationId: 'fixture unrecorded update', bindingId: row.bindingId, expectedRevision: row.revision, state: 'discarded',
  } }, signal())
  assert.ok(history)
  const read = history.read.bind(history), cas = history.compareAndSwap.bind(history)
  const revision = (await read()).revision
  const entered = deferred(), release = deferred()
  let reads = 0, writes = 0
  history.read = async () => {
    if (++reads === 1) { entered.resolve(); await release.promise }
    return read()
  }
  history.compareAndSwap = (...args) => { writes++; return cas(...args) }
  const pending = propose(f, f.root, signal(), [], 1)
  try {
    await entered.promise
    const replacement = actualAgent(f.root.id, { parent: 'other', managed: true })
    replacement.session = createTestSession(replacement.id, [], replacement.session.header)
    replacement.session.append('subagent/descriptor', { version: 3, mode: 'continuable', provider: 'spawn', label: 'fixture' })
    f.agents.set(replacement.id, replacement)
    assert.equal(await ports.readSessionPolicy(f.root.id, signal()), undefined)
  } finally { release.resolve(); await pending }
  assert.equal(writes, 0)
  assert.equal((await read()).revision, revision)
  assert.doesNotMatch(text((await pending).messages), /Current runtime facts|fixture private/)
})

test('configuration catch-up abandons only its opened history read and leaves the revision retryable', { timeout: 8000 }, async t => {
  const f = await fixture(t, { known: true, initialPolicy: policy(), consumptionTimeoutMs: 350 })
  const root = caller('root'), other = caller('other')
  const first = await f.read(), otherView = await f.read('other')
  const history = f.units.get(unitName('history', first.instance.instrumentInstanceId, 56))
  assert.ok(history)
  const read = history.read.bind(history), cas = history.compareAndSwap.bind(history)
  const version = (await read()).revision
  const error = new Error('fixture private configuration capture failure')
  history.compareAndSwap = async () => { throw error }
  const saved = await f.save(policy({ enabled: true, ticketWindowSize: 2, runningSubagentLimit: 3 }))
  assert.equal(f.runtime.modelMutationOutcome(saved).historyCapture.status, 'failed')
  assert.equal((await read()).revision, version)

  const entered = deferred(), release = deferred(), physicalRead = deferred()
  let reads = 0, writes = 0
  history.read = async () => {
    if (++reads !== 1) return read()
    entered.resolve()
    await release.promise
    try { return await read() } finally { physicalRead.resolve() }
  }
  history.compareAndSwap = (...args) => { writes++; return cas(...args) }
  const samples = []
  f.ports.reportConsumptionTiming = sample => samples.push(sample)
  const preparing = f.runtime.preStep(root, signal(), [], '3:1')
  let writing, consuming
  try {
    await entered.promise
    writing = f.runtime.applyInstrument(other, 'other', {
      operationId: 'other-policy-stage', expectedRevision: otherView.records.businessRevision, workflowId: 'flow', action: 'put-workflow', value: workflow,
    }, signal())
    assertSilentTimeout(await preparing, samples)
    consuming = f.runtime.preStep(other, signal(), [], '4:1')
    assert.match(text(await consuming), /Current runtime facts/, 'the permission FIFO is free before the stale read answers')
    await writing
    assert.deepEqual({ reads, writes }, { reads: 1, writes: 0 })
  } finally {
    release.resolve()
    await physicalRead.promise
    await Promise.allSettled([preparing, writing, consuming])
  }
  await tick()
  assert.equal((await read()).revision, version)
  const recovered = await f.runtime.preStep(root, signal(), [], '3:2')
  assert.match(text(recovered), /Current runtime facts/)
  assert.doesNotMatch(text(recovered), /fixture private/)
  const page = await f.runtime.historyAction(root, 'root', { action: 'query', query: { kind: 'configuration' } }, signal())
  assert.equal(page.rows.filter(row => row.version === saved.revision).length, 1)
  assert.equal(writes, 1)
})

for (const stage of ['scope', 'observation']) test(`an already-open runtime bindings read for capture ${stage} cannot hold the next owner after timeout`, { timeout: 8000 }, async t => {
  const f = await fixture(t, { known: true, initialPolicy: policy(), consumptionTimeoutMs: 250 })
  const root = caller('root'), other = caller('other')
  for (const id of ['root', 'other']) await f.apply('put-workflow', { value: workflow }, id)
  const first = await f.read('root'), independent = await f.read('other')
  await f.runtime.serializePolicyPermission(async () => {})
  const worktrees = f.units.get(unitName('worktrees', first.instance.instrumentInstanceId, 48))
  const runtime = f.units.get('runtime_bindings')
  assert.ok(worktrees && runtime)
  const registryRead = worktrees.read.bind(worktrees), runtimeRead = runtime.read.bind(runtime)
  const entered = deferred(), release = deferred(), finished = deferred()
  let registryReads = 0, parkCaptureRead = false
  const gateAfterQuery = stage === 'scope' ? 1 : 2
  worktrees.read = async () => {
    const value = await registryRead()
    // Gate the current capture scope after projection, or the observation load after capture query.
    if (++registryReads === gateAfterQuery) parkCaptureRead = true
    return value
  }
  runtime.read = async () => {
    if (!parkCaptureRead) return runtimeRead()
    parkCaptureRead = false
    entered.resolve()
    try {
      await release.promise
      throw new Error('fixture private late runtime read fault')
    } finally { finished.resolve() }
  }
  const samples = []
  f.ports.reportConsumptionTiming = sample => samples.push(sample)
  const preparing = f.runtime.preStep(root, signal(), [], '1:1')
  let nextRead, write
  try {
    await entered.promise
    assertSilentTimeout(await preparing, samples)
    write = f.runtime.applyInstrument(other, 'other', ticketWrite('other', independent.records.businessRevision, 'AFTER-PREP'), signal())
    nextRead = f.runtime.preStep(other, signal(), [], '2:1')
    assert.match(text(await nextRead), /Current runtime facts/, 'an independent scope must render while the abandoned read is still gated')
    assert.equal((await write).snapshot.tickets[0].localTicketId, 'AFTER-PREP')
  } finally {
    release.resolve()
    await finished.promise
    await Promise.allSettled([preparing, nextRead, write])
  }
  // Force a fresh attempt rather than counting the prepared diagnostic cache as a retry.
  await f.runtime.serializePolicyPermission(async () => {})
  const retry = text(await f.runtime.preStep(root, signal(), [], '1:2'))
  assert.match(retry, /Current runtime facts/)
  assert.doesNotMatch(retry, /fixture private|history-capture-unavailable/)
})

for (const outcome of ['acknowledged', 'revision conflict', 'unknown acknowledgement']) {
  test(`a started history CAS stays serialized through timeout: ${outcome}`, { timeout: 8000 }, async t => {
    const f = await fixture(t, { known: true, initialPolicy: policy(), consumptionTimeoutMs: 350 })
    const root = caller('root'), other = caller('other')
    for (const id of ['root', 'other']) await f.apply('put-workflow', { value: workflow }, id)
    const first = await f.read(), otherView = await f.read('other')
    const history = f.units.get(unitName('history', first.instance.instrumentInstanceId, 56))
    assert.ok(history)
    const read = history.read.bind(history), cas = history.compareAndSwap.bind(history)
    const version = (await read()).revision
    history.compareAndSwap = async () => { throw new Error('fixture private seed failure') }
    await f.runtime.applyInstrument(root, 'root', ticketWrite('root', first.records.businessRevision, 'ACTIVE-CAS'), signal())
    assert.equal((await read()).revision, version)
    assert.match(text(await f.runtime.preStep(root, signal(), [], '0:1')), /durability-commit-failed/,
      'the failed seed receipt is consumed before testing retry at a held CAS')

    const entered = deferred(), release = deferred(), order = []
    let attempts = 0
    history.compareAndSwap = async (...args) => {
      if (++attempts !== 1) return cas(...args)
      entered.resolve()
      await release.promise
      try {
        if (outcome === 'revision conflict') return false
        const committed = await cas(...args)
        if (outcome === 'unknown acknowledgement') throw new Error('fixture private CAS acknowledgement lost after persistence')
        return committed
      } finally { order.push('CAS finished') }
    }
    const samples = []
    f.ports.reportConsumptionTiming = sample => samples.push(sample)
    const preparing = f.runtime.preStep(root, signal(), [], '5:1')
    let writing
    try {
      await entered.promise
      writing = f.runtime.applyInstrument(other, 'other', ticketWrite('other', otherView.records.businessRevision, 'QUEUED'), signal()).then(result => {
        order.push('unrelated write finished')
        return result
      })
      assertSilentTimeout(await preparing, samples)
      await tick()
      assert.deepEqual(order, [], 'a submitted CAS must keep the shared effect permit')
      assert.equal(attempts, 1)
    } finally {
      release.resolve()
      await Promise.allSettled([preparing, writing])
    }
    assert.deepEqual(order, ['CAS finished', 'unrelated write finished'])
    assert.equal((await writing).snapshot.tickets[0].localTicketId, 'QUEUED')
    assert.equal(attempts, 1, 'even a false CAS cannot retry under the aborted scope')
    assert.equal((await read()).revision, outcome === 'revision conflict' ? version : version + 1)
    const cut = await f.runtime.readModelCurrent(root, 'root', signal())
    const historyHealth = cut.collections.health.rows.find(row => row.preview.scope === 'history')
    if (outcome === 'unknown acknowledgement') {
      assert.deepEqual(historyHealth?.preview, { scope: 'history', status: 'unknown', reason: 'history-capture-unavailable' })
      assert.doesNotMatch(JSON.stringify(cut), /fixture private/)
    }
    const recovered = await f.runtime.preStep(root, signal(), [], '5:2')
    assert.match(text(recovered), /Current runtime facts/)
    const page = await f.runtime.historyAction(root, 'root', { action: 'query', query: { kind: 'ticket' } }, signal())
    assert.equal(page.rows.filter(row => row.recordId.includes('ACTIVE-CAS')).length, 1)
    assert.equal(attempts, outcome === 'revision conflict' ? 2 : 1,
      'a fresh retry writes only if the previous attempt is known not to have persisted')
  })
}
