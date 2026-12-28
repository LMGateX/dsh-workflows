import assert from 'node:assert/strict'
import { test } from 'node:test'
import { performance } from 'node:perf_hooks'
import { caller, core, deferred, fixture, operator, policy, signal } from './fixtures/runtime-host.mjs'

const HISTORY_MARKER = 'SUMMARY_PERFORMANCE_OLD_BODY'
const CURRENT_MARKER = 'SUMMARY_PERFORMANCE_CURRENT_BODY'
const LEGACY_MARKER = 'SUMMARY_PERFORMANCE_SESSION_ONLY'
const QUESTION_MARKER = 'SUMMARY_PERFORMANCE_DOCUMENT_QUESTION'
const SAMPLES = 50
const settle = () => new Promise(resolve => setImmediate(resolve))
const bytes = value => Buffer.byteLength(JSON.stringify(value))
const round = value => Number(value.toFixed(4))
function distribution(samples) {
  const ordered = [...samples].sort((a, b) => a - b)
  return { samples: samples.length, p50: round(ordered[Math.ceil(samples.length * .5) - 1]),
    p95: round(ordered[Math.ceil(samples.length * .95) - 1]) }
}

// Supply original bytes at the workspace boundary; the real mapping parser,
// binding, version checks and count projection all run in the measured facade.
async function bindQuestions(f, count) {
  const sources = new Map()
  let reads = 0
  f.ports.readDeliverySource = async (instance, path) => {
    assert.equal(instance.controlWorkspaceId, 'W')
    assert.ok(sources.has(path))
    reads++
    return { root: '/fixture', text: sources.get(path) }
  }
  // Each document accepts at most 256 questions. Keep all 1,000 in the large sample.
  for (let start = 0; start < count; start += 250) {
    const source = `questions-${start}.yaml`
    const decisions = Array.from({ length: Math.min(count - start, 250) }, (_, i) => ({
      id: `question-${start + i}`, questionRevision: 1, addressee: 'user', question: QUESTION_MARKER,
      events: [{ kind: 'proposed', ref: 'p1' }],
    }))
    const expectedRevision = sources.size
    sources.set(source, JSON.stringify({ revision: 1, decisions }))
    await f.runtime.deliveryMap(caller('root'), 'root', { kind: 'decisions', action: 'map', expectedRevision,
      operationId: `bind-${start}`, mapping: { workflowId: `questions-${start}`, source } }, signal())
  }
  return { get reads() { return reads }, count: sources.size, bytes: [...sources.values()].reduce((sum, text) => sum + Buffer.byteLength(text), 0) }
}

function assertSummary(records, count) {
  assert.equal(records.summary.decisionSource, count ? 'current' : 'unbound')
  assert.equal(records.summary.pendingUserDecisionCount, count)
}

function sourceDocument(instance, oldVersions) {
  const author = { kind: 'agent', principalId: 'agent:root', sessionId: 'root' }
  const events = [{ revision: 1, recordedAt: 1, author, command: {
    action: 'put-workflow', workflowId: 'flow', operationId: 'perf-flow', expectedRevision: 0,
    value: { title: 'Fixed current workflow', axes: [] },
  } }]
  for (let version = 0; version <= oldVersions; version++) {
    const revision = version + 2
    events.push({ revision, recordedAt: revision, author, command: {
      action: 'put-decision', workflowId: 'flow', decisionId: 'fixed-current-decision',
      operationId: 'perf-decision-' + version, expectedRevision: revision - 1,
      value: { question: LEGACY_MARKER + '-' + version,
        context: 'Retained authored context: ' + 'x'.repeat(192), status: 'task-defined', pending: true,
        addressee: { kind: 'user', principalId: 'user:operator' } },
    } })
  }
  // Session questions survive only in storage. Retain an equally deep, authorized
  // workflow history for the independent full-read payload and capture comparison.
  for (let version = 0; version <= oldVersions; version++) {
    const revision = events.length + 1
    const title = version === oldVersions ? CURRENT_MARKER : HISTORY_MARKER + '-' + version
    events.push({ revision, recordedAt: revision, author, command: {
      action: 'put-workflow', workflowId: 'visible', operationId: 'perf-visible-' + version,
      expectedRevision: revision - 1, value: { title, axes: [] },
    } })
  }
  return { schemaVersion: 1, ...instance, revision: events.length, events }
}

async function sourceFixture(t, oldVersions, buildSource = sourceDocument, options = {}, questions = 1) {
  const f = await fixture(t, { known: true, initialPolicy: policy(), ...options })
  await settle()
  const controls = new core.WorkspaceControls(f.controlsStorage, f.ports.authority)
  const { instance } = await controls.readSession(operator.principalId, 'root')
  const document = buildSource(instance, oldVersions)
  const state = { document, gets: 0, portReads: 0, writes: 0, readError: null }
  // Real Domain InstrumentStorage/VersionedStorage adapters over a stable in-memory
  // table. This measures the hot production adapter, NOT MemoryInstrumentStorage's
  // intentional full-document read cloning or an actual durable backend's I/O.
  const table = { get(key) {
    if (key !== instance.instrumentInstanceId) return undefined
    state.gets++
    if (state.readError) throw state.readError
    return state.document
  }, async put() { state.writes++; assert.fail('performance reads must not write instrument sources') },
    async update() { state.writes++; assert.fail('performance reads must not write instrument sources') } }
  const domain = core.createDomainInstrumentStorage(table)
  const hydrateStart = performance.now(), hydrated = await domain.read(instance.instrumentInstanceId)
  const sourceHydrateValidateMs = performance.now() - hydrateStart
  assert(Object.isFrozen(hydrated))
  assert.equal(await domain.read(instance.instrumentInstanceId), hydrated, 'unchanged Domain reads reuse the frozen source')
  // Redirect only the public InstrumentStorage port already captured by Runtime.
  f.instrumentStorage.read = async id => { state.portReads++; return domain.read(id) }
  f.instrumentStorage.compareAndSwap = (...args) => domain.compareAndSwap(...args)
  const mapped = await bindQuestions(f, questions)
  return { f, state, mapped, sourceHydrateValidateMs, sourceBytes: bytes(document) }
}

test('summary scale matrix keeps current payloads history-free and checks hot Domain source health', async t => {
  const matrix = []
  for (const oldVersions of [0, 30, 3000]) {
    // Separate runtimes: full read's history capture/replay cannot contaminate
    // summary hot samples. Cold source validation is measured, not wished away.
    const summaryCase = await sourceFixture(t, oldVersions)
    const { f, state } = summaryCase
    const coldStart = performance.now()
    const initial = await f.runtime.readSummaries(operator, { sessions: [{ sessionId: 'root' }] }, signal())
    const firstRuntimeSummaryMs = performance.now() - coldStart
    assert.equal(initial.rows[0].status, 'current')
    assertSummary(initial.rows[0].summary.records, 1)
    const version = initial.rows[0].version
    const currentBytes = bytes(initial), currentTimes = [], unchangedTimes = []
    const beforeGets = state.gets, beforePortReads = state.portReads
    let unchangedBytes
    for (let sample = 0; sample < SAMPLES; sample++) {
      const start = performance.now()
      const current = await f.runtime.readSummaries(operator, { sessions: [{ sessionId: 'root' }] }, signal())
      currentTimes.push(performance.now() - start)
      assert.equal(current.rows[0].status, 'current')
      assertSummary(current.rows[0].summary.records, 1)
      assert.equal(bytes(current), currentBytes)
      assert.equal(JSON.stringify(current).includes('SUMMARY_PERFORMANCE_'), false)
    }
    for (let sample = 0; sample < SAMPLES; sample++) {
      const start = performance.now()
      const unchanged = await f.runtime.readSummaries(operator, { sessions: [{ sessionId: 'root', version }] }, signal())
      unchangedTimes.push(performance.now() - start)
      assert.deepEqual(unchanged.rows, [{ sessionId: 'root', status: 'unchanged', version }])
      unchangedBytes ??= bytes(unchanged)
      assert.equal(bytes(unchanged), unchangedBytes)
    }
    const hotSourceChecks = state.gets - beforeGets
    assert.equal(hotSourceChecks, SAMPLES * 2, 'current AND unchanged reads consult source health every time')
    assert.equal(state.portReads - beforePortReads, SAMPLES * 2)
    assert.equal(state.writes, 0)
    assert(currentBytes < 2_048)
    assert(unchangedBytes < currentBytes)
    state.readError = new Error('public source-health probe unavailable')
    const degraded = await f.runtime.readSummaries(operator, { sessions: [{ sessionId: 'root', version }] }, signal())
    assert.equal(degraded.rows[0].status, 'current', 'knownVersion must not conceal current source failure')
    assert.equal(degraded.rows[0].summary.records, null)
    assert.deepEqual(degraded.rows[0].summary.health, [{ scope: 'records', status: 'unknown', reason: 'records-unavailable' }])
    state.readError = null
    const recovered = await f.runtime.readSummaries(operator, { sessions: [{ sessionId: 'root', version: degraded.rows[0].version }] }, signal())
    assert.equal(recovered.rows[0].status, 'current')
    assertSummary(recovered.rows[0].summary.records, 1)

    const fullCase = await sourceFixture(t, oldVersions)
    const fullStart = performance.now()
    const full = await fullCase.f.runtime.readSession(operator, 'root', signal())
    const firstFullRuntimeMs = performance.now() - fullStart, fullBytes = bytes(full)
    assertSummary(full.records, 1)
    assert.equal(full.records.decisions.length, 1)
    assert.equal(full.records.decisions[0].value.question, QUESTION_MARKER)
    assert.deepEqual(full.records.decisions[0].history, [])
    assert.equal(full.records.workflows.find(row => row.workflowId === 'visible').history.length, oldVersions + 1)
    assert.equal(JSON.stringify(full).includes(LEGACY_MARKER), false)
    assert.equal(fullCase.state.document.events.filter(row => row.command.action === 'put-decision').length, oldVersions + 1)
    assert.equal(JSON.stringify(full).includes(CURRENT_MARKER), true)
    assert.equal(JSON.stringify(full).includes(HISTORY_MARKER), oldVersions > 0)
    assert(fullBytes > currentBytes)
    assert.equal(fullCase.state.writes, 0)
    matrix.push({ oldDecisionVersions: oldVersions, oldWorkflowVersions: oldVersions, currentDecisionCount: 1,
      sourceEvents: state.document.events.length,
      sourceBytes: summaryCase.sourceBytes,
      payloadBytes: { fullRuntime: fullBytes, currentSummary: currentBytes, unchangedSummary: unchangedBytes },
      coldMs: { summarySourceHydrateValidate: round(summaryCase.sourceHydrateValidateMs),
        firstRuntimeSummaryAfterHydrate: round(firstRuntimeSummaryMs),
        fullSourceHydrateValidate: round(fullCase.sourceHydrateValidateMs),
        firstFullRuntimeIncludingCapture: round(firstFullRuntimeMs) },
      hotUncontendedFacadeMs: { current: distribution(currentTimes), unchanged: distribution(unchangedTimes) },
      hotSourceChecks: { currentAndUnchanged: hotSourceChecks, expected: SAMPLES * 2 },
    })
  }
  assert(matrix[1].payloadBytes.fullRuntime > matrix[0].payloadBytes.fullRuntime)
  assert(matrix[2].payloadBytes.fullRuntime > matrix[1].payloadBytes.fullRuntime)
  assert.equal(new Set(matrix.map(row => row.payloadBytes.unchangedSummary)).size, 1)
  console.log(JSON.stringify({ metric: 'summary-history-scale', backend: 'real Domain InstrumentStorage adapter; stable in-memory table',
    boundary: 'JSON facade payloads, no RPC envelope/compression/browser decoding; uncontended facade latency includes authorization and microtask scheduling',
    cold: 'Source hydrate/validation and first Runtime summary are separate; cold parse can scale with history. Full reads use separate runtimes and include history capture.',
    defaultHistoryLimit: 3000, matrix }))
})

test('summary waits behind an earlier full read in the permission FIFO instead of hiding head-of-line blocking', async t => {
  const fullEntered = deferred(), releaseFull = deferred(), outerAuthorized = deferred()
  t.after(() => releaseFull.resolve())
  const { f, state } = await sourceFixture(t, 0)
  await f.runtime.readSummaries(operator, { sessions: [{ sessionId: 'root' }] }, signal())
  const readWindows = f.windowStorage.read.bind(f.windowStorage)
  let held = false, fullGateEnteredAt
  f.windowStorage.read = async (...args) => {
    if (!held) {
      held = true; fullGateEnteredAt = performance.now(); fullEntered.resolve()
      await releaseFull.promise
    }
    return readWindows(...args)
  }
  const authorize = f.ports.authorizeCaller.bind(f.ports)
  let measuring = false, outerAuthorizedAt, fifoEnteredAt, summaryResolvedAt
  f.ports.authorizeCaller = async (who, sessionId) => {
    // The blocked full read uses the agent; only the later operator summary can
    // reach this marker. It is a PUBLIC port, not a spy on Runtime's private FIFO.
    if (measuring && who.principalId === operator.principalId && sessionId === 'root' && fifoEnteredAt === undefined) fifoEnteredAt = performance.now()
    await authorize(who, sessionId)
    if (measuring && who.principalId === operator.principalId && sessionId === undefined && outerAuthorizedAt === undefined) {
      outerAuthorizedAt = performance.now(); outerAuthorized.resolve()
    }
  }
  const fullStart = performance.now()
  let fullResolvedAt
  const fullRead = f.runtime.readSession(caller('root'), 'root', signal()).then(value => {
    fullResolvedAt = performance.now(); return value
  })
  let summaryRead
  try {
    await fullEntered.promise
    const sourceChecksAtGate = state.gets
    measuring = true
    const submittedAt = performance.now()
    summaryRead = f.runtime.readSummaries(operator, { sessions: [{ sessionId: 'root' }] }, signal()).then(value => {
      summaryResolvedAt = performance.now(); return value
    })
    await outerAuthorized.promise
    await settle()
    assert.equal(fifoEnteredAt, undefined, 'summary body cannot enter while the earlier full read owns FIFO')
    assert.equal(summaryResolvedAt, undefined)
    assert.equal(state.gets, sourceChecksAtGate, 'blocked summary cannot touch its current instrument source yet')
    const gateReleasedAt = performance.now()
    releaseFull.resolve()
    const [full, summary] = await Promise.all([fullRead, summaryRead])
    assertSummary(full.records, 1)
    assert.equal(summary.rows[0].status, 'current')
    assertSummary(summary.rows[0].summary.records, 1)
    assert(fifoEnteredAt >= gateReleasedAt)
    assert(summaryResolvedAt >= fifoEnteredAt)
    assert.equal(state.gets - sourceChecksAtGate, 1)
    console.log(JSON.stringify({ metric: 'summary-public-fifo-gate',
      boundary: 'Pre-execution wait is outer public authorization completion to first in-FIFO authorizeCaller(sessionId) entry; includes continuation/microtask scheduling. After-entry duration includes facade completion, not a private-body CPU counter.',
      cause: 'Earlier readSession blocked at public WindowStorage.read; gate released by test, no wall-time threshold',
      observedMs: { fullRequestTotal: round(fullResolvedAt - fullStart), fullStorageGateHeld: round(gateReleasedAt - fullGateEnteredAt),
        summaryOuterAuthorization: round(outerAuthorizedAt - submittedAt),
        summaryPreExecutionWait: round(fifoEnteredAt - outerAuthorizedAt),
        summaryProvablyGateBlocked: round(gateReleasedAt - outerAuthorizedAt),
        summaryAfterFifoEntryToReturn: round(summaryResolvedAt - fifoEnteredAt),
        summaryRequestTotal: round(summaryResolvedAt - submittedAt) },
      blockedSummarySourceChecks: 0, completedSummarySourceChecks: 1, headOfLineBlockingEliminated: false }))
  } finally {
    releaseFull.resolve()
    await Promise.allSettled([fullRead, ...(summaryRead ? [summaryRead] : [])])
  }
})

function currentRowsDocument(instance, currentRows) {
  const base = sourceDocument(instance, 0), template = base.events[1]
  const events = [base.events[0]]
  // One extra unresolved old question makes fallback to the session count observable.
  for (let row = 0; row <= currentRows; row++) {
    const revision = row + 2
    events.push({ ...template, revision, recordedAt: revision, command: { ...template.command,
      decisionId: 'current-decision-' + row, operationId: 'current-row-' + row, expectedRevision: revision - 1 } })
  }
  return { ...base, revision: events.length, events }
}

test('summary current-row matrix keeps bounded payloads while allowing CPU to scale with current decisions', async t => {
  const matrix = []
  for (const currentRows of [1, 100, 1000]) {
    // A fresh adapter per size has no same-revision mutable-table cache loophole.
    const sample = await sourceFixture(t, 0, instance => currentRowsDocument(instance, currentRows), {}, currentRows)
    const { f, state } = sample
    const firstStart = performance.now()
    const first = await f.runtime.readSummaries(operator, { sessions: [{ sessionId: 'root' }] }, signal())
    const firstRuntimeSummaryMs = performance.now() - firstStart
    assert.equal(first.rows[0].status, 'current')
    assertSummary(first.rows[0].summary.records, currentRows)
    const version = first.rows[0].version, currentBytes = bytes(first)
    const currentTimes = [], unchangedTimes = [], beforeChecks = state.gets
    const beforeMapped = sample.mapped.reads
    let unchangedBytes
    for (let index = 0; index < SAMPLES; index++) {
      const start = performance.now()
      const response = await f.runtime.readSummaries(operator, { sessions: [{ sessionId: 'root' }] }, signal())
      currentTimes.push(performance.now() - start)
      assertSummary(response.rows[0].summary.records, currentRows)
      assert.equal(bytes(response), currentBytes)
      assert.equal(JSON.stringify(response).includes('SUMMARY_PERFORMANCE_'), false)
    }
    for (let index = 0; index < SAMPLES; index++) {
      const start = performance.now()
      const response = await f.runtime.readSummaries(operator, { sessions: [{ sessionId: 'root', version }] }, signal())
      unchangedTimes.push(performance.now() - start)
      assert.deepEqual(response.rows, [{ sessionId: 'root', status: 'unchanged', version }])
      unchangedBytes ??= bytes(response)
      assert.equal(bytes(response), unchangedBytes)
    }
    const checks = state.gets - beforeChecks
    assert.equal(checks, SAMPLES * 2, 'even a large current index must consult current Domain source health')
    const passes = sample.mapped.count > 1 ? 2 : 1 // overlapping snapshots require a second read, not a second parse
    assert.equal(sample.mapped.reads - beforeMapped, sample.mapped.count * SAMPLES * 2 * passes, 'unchanged reads must revalidate every source')
    assert.equal(state.writes, 0)
    assert(currentBytes < 2048 && unchangedBytes < currentBytes)
    matrix.push({ retainedSessionRows: currentRows + 1, currentDecisionRows: currentRows, sourceEvents: state.document.events.length,
      mappedSourceBytes: sample.mapped.bytes, mappedSourceChecks: sample.mapped.reads - beforeMapped,
      sourceBytes: sample.sourceBytes, payloadBytes: { currentSummary: currentBytes, unchangedSummary: unchangedBytes },
      coldMs: { sourceHydrateValidate: round(sample.sourceHydrateValidateMs), firstRuntimeSummaryAfterHydrate: round(firstRuntimeSummaryMs) },
      hotUncontendedFacadeMs: { current: distribution(currentTimes), unchanged: distribution(unchangedTimes) },
      hotSourceChecks: checks })
  }
  console.log(JSON.stringify({ metric: 'summary-current-row-scale',
    boundary: 'Fresh real Domain adapter per size; both retained session rows and independently mapped questions. Only mapped questions count. CPU may scale with current rows; no wall-time comparison threshold.', matrix }))
})

function assertConsumedObligation(messages, questions) {
  assert.equal(messages.length, 1)
  assert.equal(messages[0].source.kind, 'workflows-controls')
  const text = messages[0].content.map(part => part.text ?? '').join('')
  const facts = JSON.parse(text.split(String.fromCharCode(10)).at(-1))
  assert.equal(facts.records.summary.decisionSource, questions ? 'current' : 'unbound')
  assert.equal(facts.records.summary.pendingUserDecisionCount, questions || null)
  assert.equal(Boolean(facts.records.summary.pendingSignature), questions > 0)
  assert.equal(facts.records.decisions, undefined)
  assert.equal(text.includes(QUESTION_MARKER), false)
  assert.equal(text.includes(LEGACY_MARKER), false)
  const workflow = facts.records.workflows.rows.find(row => row.workflowId === 'visible')
  assert.equal(workflow.value.title, CURRENT_MARKER)
  assert.deepEqual(workflow.source.author, { kind: 'agent', principalId: 'agent:root', sessionId: 'root' })
  return Buffer.byteLength(text)
}

test('hot preStep latency is characterized with two independent summary clients and an earlier summary FIFO gate', async t => {
  // Freeze the elapsed freshness seam independently of wall event timestamps.
  // Capture a real profiling clock before mocking; metrics must not use the frozen gate clock.
  const sampleNow = performance.now.bind(performance)
  let elapsed = 0
  t.mock.method(performance, 'now', () => elapsed)
  t.mock.timers.enable({ apis: ['Date'], now: 2_000_000 })
  const releaseSummary = deferred(), summaryEntered = deferred()
  t.after(() => releaseSummary.resolve())
  const modes = []
  let gateCase
  // A live decision source forces revalidation. Keep the original prepared-view
  // hot path as a separate measurement instead of silently timing only refreshes.
  for (const questions of [0, 1]) for (const summaryClients of [0, 2]) {
    const sample = await sourceFixture(t, 0, sourceDocument, { consumptionTimeoutMs: 1000 }, questions)
    const { f, state } = sample
    f.ports.snapshotVisible = () => false
    await f.runtime.readSession(caller('root'), 'root', signal())
    await settle()
    await f.runtime.readSession(caller('root'), 'root', signal())
    const turnKey = 200 + 2 * questions + summaryClients / 2
    const warm = await f.runtime.preStep(caller('root'), signal(), [], turnKey + ':0')
    assertConsumedObligation(warm, questions)
    await settle()
    const beforeChecks = state.gets, stepTimes = [], allRequestTimes = [], messageBytes = []
    for (let index = 0; index < SAMPLES; index++) {
      const iterationStart = sampleNow()
      // Separate calls/signals represent two clients polling the same session;
      // they are not duplicate IDs in one batch and no model is invoked.
      const summaries = Array.from({ length: summaryClients }, () => f.runtime.readSummaries(operator,
        { sessions: [{ sessionId: 'root' }] }, signal()))
      const stepStart = sampleNow()
      const step = f.runtime.preStep(caller('root'), signal(), [], turnKey + ':' + (index + 1)).then(messages => {
        stepTimes.push(sampleNow() - stepStart); return messages
      })
      const [messages, ...responses] = await Promise.all([step, ...summaries])
      allRequestTimes.push(sampleNow() - iterationStart)
      messageBytes.push(assertConsumedObligation(messages, questions))
      for (const response of responses) {
        assert.equal(response.rows[0].status, 'current')
        assertSummary(response.rows[0].summary.records, questions)
      }
    }
    const checks = state.gets - beforeChecks
    assert(checks >= summaryClients * SAMPLES)
    assert.equal(new Set(messageBytes).size, 1, 'summary traffic must not replace or truncate full consumed obligations')
    assert.equal(state.writes, 0)
    modes.push({ mappedQuestions: questions, simultaneousSummaryClients: summaryClients, samples: SAMPLES,
      stepKeyTurn: turnKey, preStepMs: distribution(stepTimes), allConcurrentRequestsMs: distribution(allRequestTimes),
      consumedMessageBytes: messageBytes[0], sourceHealthChecks: checks })
    if (summaryClients === 2) gateCase = sample
  }
  console.log(JSON.stringify({ metric: 'prestep-two-summary-clients',
    boundary: 'Public preStep/RuntimeFacade over fixture native ports and a real Domain adapter with stable in-memory table; no live model. Full snapshot and first consumption warmed before samples; Injected elapsed clock freezes the existing refresh window; sampleNow retains real profiling time. Synthetic step keys are not execution receipts.',
    summaryMode: 'Two independent current-summary RPCs to the same session per step, no shared request hint or batch', modes }))

  // A hot reused prepared view need not enter FIFO. Advance the public freshness
  // window to exercise a fresh read of already-warmed sources, not cold hydrate.
  elapsed += 2001
  t.mock.timers.tick(2001)
  const { f, state } = gateCase, readSource = f.instrumentStorage.read.bind(f.instrumentStorage)
  let held = false, stepSubmittedAt, stepSourceEnteredAt, stepReturnedAt
  f.instrumentStorage.read = async (...args) => {
    if (!held) {
      held = true; summaryEntered.resolve()
      await releaseSummary.promise
    } else if (stepSubmittedAt !== undefined && stepSourceEnteredAt === undefined) stepSourceEnteredAt = sampleNow()
    return readSource(...args)
  }
  const blockedSummary = f.runtime.readSummaries(operator, { sessions: [{ sessionId: 'root' }] }, signal())
  let pendingStep
  try {
    await summaryEntered.promise
    const beforeChecks = state.gets
    stepSubmittedAt = sampleNow()
    pendingStep = f.runtime.preStep(caller('root'), signal(), [], '204:1').then(messages => {
      stepReturnedAt = sampleNow(); return messages
    })
    await settle()
    assert.equal(stepReturnedAt, undefined, 'fresh preStep cannot pass an earlier summary holding the permission FIFO')
    assert.equal(stepSourceEnteredAt, undefined)
    assert.equal(state.gets, beforeChecks, 'neither the gated summary nor queued step has reached Domain get')
    const releasedAt = sampleNow()
    releaseSummary.resolve()
    const [summary, messages] = await Promise.all([blockedSummary, pendingStep])
    assertSummary(summary.rows[0].summary.records, 1)
    const consumedBytes = assertConsumedObligation(messages, 1)
    assert(stepSourceEnteredAt >= releasedAt && stepReturnedAt >= stepSourceEnteredAt)
    assert(state.gets - beforeChecks >= 2)
    console.log(JSON.stringify({ metric: 'prestep-behind-summary-source-gate',
      boundary: 'Public InstrumentStorage.read gates an earlier summary. PreStep first source-entry timing includes its authorization, FIFO wait and work before that public source port; it is not a private enqueue/CPU counter. Elapsed freshness advanced after full-source warmup.',
      syntheticStepKey: '204:1', noLiveModel: true, headOfLineBlockingEliminated: false,
      observedMs: { preStepProvablyGateBlocked: round(releasedAt - stepSubmittedAt),
        preStepToFirstSourceEntry: round(stepSourceEnteredAt - stepSubmittedAt),
        firstSourceEntryToPreStepReturn: round(stepReturnedAt - stepSourceEnteredAt),
        preStepRequestTotal: round(stepReturnedAt - stepSubmittedAt) },
      sourceChecksWhileGated: 0, sourceChecksAfterRelease: state.gets - beforeChecks, consumedMessageBytes: consumedBytes,
      pendingUserDecisions: 1, retainedSourceAuthor: 'agent:root' }))
  } finally {
    releaseSummary.resolve()
    await Promise.allSettled([blockedSummary, ...(pendingStep ? [pendingStep] : [])])
  }
})
