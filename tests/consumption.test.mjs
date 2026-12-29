import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import './fixtures/instrument-source.mjs'

// Mechanical source-only probe, NOT a real-model behavior or live host integration test.
// Node 24 + repository TypeScript; in-memory transpilation emits no lib artifacts.
const sourceURL = new URL('../src/controls/consumption.ts', import.meta.url)
const source = readFileSync(sourceURL, 'utf8')
const output = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, verbatimModuleSyntax: true },
  fileName: fileURLToPath(sourceURL),
}).outputText
const { InstrumentConsumption } = await import(sourceURL.href)
const identity = Object.freeze({ principalId: 'parent-agent', sessionId: 'parent', instrumentInstanceId: 'instance-A', ownerSessionId: 'parent' })
const instance = { instrumentInstanceId: identity.instrumentInstanceId, ownerSessionId: identity.ownerSessionId, controlWorkspaceId: 'workspace' }
function deferred() { return Promise.withResolvers() }

test('a stopped refresh reports only mechanical timing at the stage actually reached', async () => {
  const samples = [], causal = deferred()
  const { feed } = fixture({ timeoutMs: 15, onTiming: value => samples.push(value), readSnapshot: (_who, _signal, timing) => {
    timing.enterQueue(); timing.finishProjection()
    return causal.promise
  } })
  const result = await feed.readForConsumption(identity)
  assert.equal(result.reason, 'consumption-timeout')
  assert.doesNotMatch(result.text, /queueWaitMs|budgetTimerLatenessMs/)
  assert.equal(samples.length, 1)
  const [sample] = samples
  assert.equal(sample.mode, 'refresh')
  assert.equal(sample.stage, 'reader')
  assert.equal(sample.outcome, 'timeout')
  assert.ok(sample.readMs >= 0 && sample.queueWaitMs >= 0 && sample.budgetTimerLatenessMs >= 0)
  assert.ok(sample.elapsedMs >= sample.frontierWaitMs)
  assert.doesNotMatch(JSON.stringify(sample), /parent-agent|instance-A|workspace/)
  causal.reject(new Error('late synthetic source error'))
  await new Promise(resolve => queueMicrotask(resolve))
  assert.equal(samples.length, 1, 'late settlement cannot rewrite the sample')
})

test('one FIFO re-entry counts both queue waits separately from projection work', async t => {
  let now = 0
  const samples = []
  t.mock.method(performance, 'now', () => now)
  const { feed } = fixture({ onTiming: value => samples.push(value), readSnapshot: async (_who, _signal, timing) => {
    now = 3; timing.enterQueue()
    now = 7; timing.requeue()
    now = 12; timing.enterQueue()
    now = 16; timing.finishProjection()
    now = 18; return snapshot()
  } })
  assert.equal((await feed.readForConsumption(identity)).freshness, 'current')
  assert.equal(samples.length, 1)
  const [{ frontierWaitMs, queueWaitMs, projectionMs, readMs }] = samples
  assert.deepEqual([frontierWaitMs, queueWaitMs, projectionMs, readMs], [0, 8, 8, 2])
})

test('blocking synchronous reader time is reported without pretending the budget timer fired', async () => {
  const samples = []
  const { feed } = fixture({ timeoutMs: 5, onTiming: value => samples.push(value), readSnapshot: async (_who, _signal, timing) => {
    timing.enterQueue()
    const start = performance.now()
    while (performance.now() - start < 20) { /* a controlled synchronous reader */ }
    timing.finishProjection()
    return snapshot()
  } })
  assert.equal((await feed.readForConsumption(identity)).freshness, 'current')
  assert.equal(samples[0].outcome, 'current')
  assert.equal(samples[0].budgetTimerLatenessMs, null)
  assert.ok(samples[0].projectionMs >= 20)
  assert.ok(samples[0].overBudgetMs >= 15)
})
function snapshot() {
  const value = { title: 'Ticket A', statuses: { progress: ['partial'] }, disposition: 'partial delivery' }
  const author = { kind: 'agent', principalId: 'child-author', sessionId: 'child' }
  const history = [{ revision: 1, recordedAt: 1, author, references: ['native-message-A'], value }]
  return {
    sessionId: identity.sessionId, instance: { ...instance },
    policy: { configurationRevision: 1, controlWorkspaceId: 'workspace', workspaceVerified: true, extensionEnabled: true,
      collaborationEnabled: true, tools: { window: true, record: true },
      features: Object.fromEntries(['binding', 'lifecycle', 'windows', 'ticketProgress', 'pendingDecisions'].map(key => [key, { requested: true, status: 'configured', reason: null }])),
      windows: { ticketWindowSize: 2, runningSubagentLimit: 2 }, pendingDecisions: { interactionMode: 'native-question' },
      display: { header: true, inputSummary: true, rightPanel: true, sessionList: true, timeline: true }, sources: {} },
    records: { instance: { ...instance }, revision: 1, businessRevision: 1, viewerRevision: 0,
      scope: { kind: 'coordinator' }, focusedWorkflowId: null,
      workflows: [{ workflowId: 'flow', revision: 1, value: { title: 'Task', axes: [{ axisKey: 'progress', label: 'Progress', counting: 'exclusive', statuses: [{ statusKey: 'partial', label: 'Partially complete', meaning: 'Task-defined partial delivery' }] }] }, history: [] }],
      tickets: [{ workflowId: 'flow', localTicketId: 'A', revision: 1, value, history }],
      decisions: [{ workflowId: 'old-flow', decisionId: 'old-obligation', revision: 1, value: { question: 'Choose follow-up', status: 'awaiting response', pending: true }, history: [], view: { read: false, hidden: false } }],
      changes: [], summary: { decisionSource: 'current', countingScope: 'instance', totalTickets: 1, statusCounts: [], pendingDecisionCount: 1, pendingUserDecisionCount: 0, pendingForPrincipalCount: 0, awaitingImplementationCount: 0 } },
    windows: { instance: { ...instance }, revision: 1, configurationRevision: 1, capability: 'cooperative', status: 'ready', reason: null,
      scope: { kind: 'coordinator' }, runtimeKnowledge: { runtimeId: 'boot-A', known: true, reason: null },
      tickets: [], executions: [{ ...instance, executionId: 'research', generation: 1, leaseId: 'lease-A', workflowId: 'flow', localTicketId: null,
        runtimeId: 'boot-A', state: 'running', ticketApplicable: false, ticketReason: 'no-ticket-assignment' }],
      T: { used: 0, capacity: 2, available: 2, overcommitted: false },
      S: { used: 1, capacity: 2, available: 1, overcommitted: false, byState: { reserved: 0, accepted: 0, scheduled: 0, running: 1, stopping: 0, unknown: 0, released: 0 } } },
    resources: [], capabilities: [{ key: 'native-admission', status: 'unsupported', reason: 'native seam absent' }], health: [],
  }
}
function nativeExecution(over = {}) {
  return { executionId: 'child', sessionId: 'child', parentSessionId: 'parent', instrumentInstanceId: identity.instrumentInstanceId,
    provider: 'spawn', runId: 'run-1', headerCwd: '/trees/A', state: 'ended', outcome: 'completed',
    observed: 'subagent/end: completed', startedAt: 1, endedAt: 2, recordedAt: 2, activity: 'idle',
    lane: { workflowId: 'flow', ticketIds: ['A'], task: 'Build A', source: 'inferred' }, ...over }
}
function resource() {
  return { resourceId: 'tree-A', controlWorkspaceId: 'workspace', ownerInstanceId: identity.instrumentInstanceId,
    identity: { path: '/controlled/tree-A', ownership: 'owned' }, status: 'retained', business: { status: 'awaiting follow-up' }, businessAuthorId: 'parent-agent',
    references: [], retireRequest: null, entrancesClosed: false, nativeColdResumeClosed: false, diagnostic: null,
    actualCanRetire: { allowed: true, checkedAt: 1, ledgerRevision: 1, reasons: [], facts: { identityVerified: true, exists: true,
      tracked: [], untracked: [], ignored: [], headOid: 'head-A', branchOid: 'head-A', digest: 'physical-A' } } }
}
function fixture(options = {}) {
  let current = snapshot()
  let port
  let reads = 0
  const feed = new InstrumentConsumption({ readSnapshot: async (who, signal) => {
    assert.deepEqual(who, identity); assert.equal(signal.aborted, false); reads++; return current
  }, bindProgram(value) { port = value }, ...options })
  return { feed, get port() { return port }, get current() { return current }, set current(value) { current = value }, get reads() { return reads } }
}

// This demonstrates the module's intended host composition; the real SDK UserMessage is host-owned.
async function consume(feed, nativeMessages, signal) {
  const result = await feed.readForConsumption(identity, signal)
  const messages = result.text === null ? [...nativeMessages] : [...nativeMessages, { role: 'user', source: { kind: 'host-plugin', plugin: 'mattpocock' }, content: result.text }]
  return { result, messages }
}

function consumptionFacts(result) {
  assert.equal(result.freshness, 'current')
  return JSON.parse(result.text.split('Current runtime facts (null means unavailable/unknown, not zero):\n')[1])
}
test('children cannot consume or probe owner observations even with an old assignment', async () => {
  const f = fixture()
  const child = { ...identity, sessionId: 'child', principalId: 'child-author' }
  assert.deepEqual(await f.feed.readForConsumption(child), { text: null, freshness: 'unavailable' })
  assert.equal(f.reads, 0)
  assert.equal(f.feed.prepared(child), null)
  for (const scope of [f.current.records, f.current.windows]) {
    scope.scope = { kind: 'assigned', workflowId: 'flow', ticketIds: ['A'] }
    assert.equal((await f.feed.readForConsumption(identity)).text, null)
    scope.scope = { kind: 'coordinator' }
  }
})

test('formatter does not import runtime modules', () => {
  const imports = output.split('\n').filter(line => /^import .+ from /.test(line))
  assert.deepEqual(imports, [])
  assert.match(output, /export class InstrumentConsumption/)
  assert.doesNotMatch(output, /job_output|lastAssistantMessage|step-reject|monkeypatch/)
})
test('current records and minimal protocol append independently without touching native input', async () => {
  const f = fixture()
  const native = Object.freeze({ role: 'user', content: 'I am still running; please answer this question', source: { kind: 'agent-message', sessionId: 'child' } })
  const input = Object.freeze([native])
  const { result, messages } = await consume(f.feed, input)
  assert.equal(result.freshness, 'current'); assert.equal(messages[0], native); assert.equal(input.length, 1)
  assert.equal(messages[1].source.kind, 'host-plugin')
  assert.doesNotMatch(result.text, /workflows_|locator|ticket|Ticket|workflowId|instance-A|child-author/)
  assert.doesNotMatch(result.text, /workflows_window|workflows_worktree|workflows_resource|put-ticket|put-decision|old-obligation/)
  assert.match(result.text, /S.depth.*direct=1/)
  assert.equal(result.snapshot.windows.S.used, 1)
  assert.equal(f.feed.cachedText(identity), result.text)
})

test('only abnormal native outcomes are shown, without inferred assignments or cwd', async () => {
  const f = fixture()
  f.current.nativeExecutions = []
  const initial = await f.feed.readForConsumption(identity)
  for (const row of [nativeExecution(), nativeExecution({ state: 'running', outcome: null, activity: 'running' })]) {
    f.current.nativeExecutions = [row]
    const next = await f.feed.readForConsumption(identity)
    assert.equal(next.text, null)
    assert.equal(next.actionKey, initial.actionKey)
  }
  f.current.nativeExecutions = [nativeExecution({ outcome: 'error' })]
  const stopped = await f.feed.readForConsumption(identity)
  assert.deepEqual(consumptionFacts(stopped).nativeExecutions.rows, [{ sessionId: 'child', runId: 'run-1', outcome: 'error' }])
  assert.doesNotMatch(stopped.text, /trees|headerCwd|inferred|Build A|workflows_|worktree|task completed/i)
  f.current.nativeExecutions[0].runId = 'run-2'
  assert.notEqual((await f.feed.readForConsumption(identity)).actionKey, stopped.actionKey)
  f.current.nativeExecutions = []
  assert.deepEqual(consumptionFacts(await f.feed.readForConsumption(identity)).nativeExecutions, [])
})

test('synchronous producer commit fence reads latest durable state without waiting for running child', async () => {
  const f = fixture()
  const persistence = deferred()
  const childEnd = deferred() // deliberately never settled or registered
  void childEnd
  const commit = persistence.promise.then(() => { f.current.windows.revision = 2; f.current.windows.S.used = 0; f.current.windows.S.available = 2 })
  f.port.trackCommit(identity.instrumentInstanceId, commit)
  const read = f.feed.readForConsumption(identity)
  await Promise.resolve()
  assert.equal(f.reads, 0)
  persistence.resolve()
  const result = await read
  assert.equal(result.snapshot.windows.revision, 2); assert.equal(result.snapshot.windows.S.used, 0)
  assert.equal(result.freshness, 'current')
  assert.deepEqual(Object.keys(f.port), ['trackCommit']); assert.equal(Object.isFrozen(f.port), true)
})
test('fixed frontier ignores other instances and commits registered after capture', async () => {
  const f = fixture({ timeoutMs: 30 })
  const relevant = deferred(), later = deferred(), unrelated = deferred()
  f.port.trackCommit('instance-B', unrelated.promise)
  f.port.trackCommit(identity.instrumentInstanceId, relevant.promise)
  const read = f.feed.readForConsumption(identity)
  f.port.trackCommit(identity.instrumentInstanceId, later.promise)
  relevant.resolve()
  const result = await read
  assert.equal(result.freshness, 'current'); assert.equal(f.reads, 1)
  later.resolve(); unrelated.resolve()
})
test('durability timeout preserves input and never cancels original commit', async () => {
  const f = fixture({ timeoutMs: 10 })
  const pending = deferred()
  f.port.trackCommit(identity.instrumentInstanceId, pending.promise)
  const native = { role: 'user', content: 'ordinary progress' }
  const { result, messages } = await consume(f.feed, [native])
  assert.equal(result.reason, 'consumption-timeout'); assert.equal(result.freshness, 'unavailable')
  assert.equal(messages[0], native); assert.match(messages[1].content, /state unknown/); assert.equal(f.reads, 0)
  pending.resolve()
  assert.equal((await f.feed.readForConsumption(identity)).freshness, 'current')
})
test('already failed and newly failing commits return unknown then permit latest-read recovery', async () => {
  const f = fixture()
  f.port.trackCommit(identity.instrumentInstanceId, Promise.reject(new Error('private implementation metadata')))
  await Promise.resolve(); await Promise.resolve()
  const result = await f.feed.readForConsumption(identity)
  assert.equal(result.reason, 'durability-commit-failed'); assert.equal(f.reads, 0)
  assert.doesNotMatch(result.text, /private implementation metadata/)
  assert.equal((await f.feed.readForConsumption(identity)).freshness, 'current')
  const failing = deferred()
  f.port.trackCommit(identity.instrumentInstanceId, failing.promise)
  const reading = f.feed.readForConsumption(identity); failing.reject('failure')
  assert.equal((await reading).reason, 'durability-commit-failed')
})
test('reader failure reports one short stale notice without replaying the body, then recovery carries new obligations', async () => {
  let fail = false, current = snapshot()
  const f = fixture({ readSnapshot: async () => { if (fail) throw Error('backend down'); return current } })
  const first = await f.feed.readForConsumption(identity)
  assert.equal(first.freshness, 'current'); assert.equal(f.feed.prepared(identity).fresh, true)
  fail = true
  const result = await f.feed.readForConsumption(identity)
  assert.equal(result.freshness, 'stale'); assert.equal(result.reason, 'snapshot-read-failed')
  assert.equal(result.snapshot, undefined); assert.equal(f.feed.cachedText(identity), null)
  assert.equal(f.feed.prepared(identity).fresh, false, 'degraded text is never fresh')
  assert.match(result.text, /^Instrument state stale: .*snapshot-read-failed/)
  assert.ok(Buffer.byteLength(result.text, 'utf8') < 512)
  assert.doesNotMatch(result.text, /Windows explicitly enabled|old-obligation|backend down/)
  assert.equal(f.feed.cachedText(identity), null, 'stale text is not replayed as verified cache')
  const repeated = await f.feed.readForConsumption(identity)
  assert.equal(repeated.text, result.text, 'repeated failures do not stack stale headers')
  // A new obligation created while refresh fails is not smuggled into the notice.
  current.records.decisions.push({ workflowId: 'flow', decisionId: 'new-obligation', revision: 1,
    value: { question: 'New obligation', addressee: { kind: 'user' }, status: 'awaiting response', pending: true }, history: [], view: { read: false, hidden: false } })
  const stillStale = await f.feed.readForConsumption(identity)
  assert.equal(stillStale.text, result.text, 'new facts wait for a successful current read')
  assert.doesNotMatch(stillStale.text, /new-obligation/)
  fail = false
  const recovered = await f.feed.readForConsumption(identity)
  assert.equal(recovered.freshness, 'current'); assert.notEqual(recovered.text, null)
  assert.equal(consumptionFacts(recovered).records.summary.pendingUserDecisionCount, 1)
  assert.doesNotMatch(recovered.text, /state stale/)
  assert.equal((await f.feed.readForConsumption(identity)).text, null)
  // A later stale period repeats the short notice, never the newly verified body.
  fail = true
  const staleAgain = await f.feed.readForConsumption(identity)
  assert.equal(staleAgain.text, result.text)
  assert.equal(f.feed.degraded(identity, 'snapshot-read-failed'), result.text)
  fail = false; current.policy.extensionEnabled = false; current.policy.configurationRevision++
  const off = await f.feed.readForConsumption(identity)
  assert.equal(off.text, null)
  assert.equal(f.feed.prepared(identity), null)
})
test('an omitted native stop still invalidates an otherwise identical summary', async () => {
  const f = fixture()
  f.current.nativeStops = Array.from({ length: 40 }, (_, i) => ({ itemId: 'item-' + i, sessionId: 'child-' + i, outcome: 'error', turn: i }))
  const first = await f.feed.readForConsumption(identity)
  const before = consumptionFacts(first).nativeStops
  assert.equal(before.more, true)
  f.current.nativeStops.find(row => !before.rows.some(item => item.itemId === row.itemId)).turn++
  const second = await f.feed.readForConsumption(identity)
  assert.deepEqual(consumptionFacts(second).nativeStops.rows, before.rows)
  assert.notEqual(first.actionKey, second.actionKey)
})

test('stuck reader is bounded and receives timeout abort without late cache publication', async () => {
  const blocked = deferred()
  let readerSignal
  const f = fixture({ timeoutMs: 10, readSnapshot: async (_identity, signal) => { readerSignal = signal; return blocked.promise } })
  const result = await f.feed.readForConsumption(identity)
  assert.equal(result.reason, 'consumption-timeout'); assert.equal(readerSignal.aborted, true)
  blocked.resolve(snapshot()); await Promise.resolve(); await Promise.resolve()
  assert.equal(f.feed.cachedText(identity), null)
})
test('caller abort propagates the exact reason before/during durability and snapshot reads', async () => {
  const reason = { reason: 'user cancelled original native input' }
  const pre = new AbortController(); pre.abort(reason)
  const f = fixture()
  await assert.rejects(f.feed.readForConsumption(identity, pre.signal), error => error === reason)
  assert.equal(f.reads, 0)
  const pending = deferred(); f.port.trackCommit(identity.instrumentInstanceId, pending.promise)
  const controller = new AbortController()
  const result = f.feed.readForConsumption(identity, controller.signal); controller.abort(reason)
  await assert.rejects(result, error => error === reason); pending.resolve()
  let readerSignal
  const reading = deferred(), entered = deferred()
  const other = fixture({ readSnapshot: async (_identity, signal) => { readerSignal = signal; entered.resolve(); return reading.promise } })
  const caller = new AbortController(), read = other.feed.readForConsumption(identity, caller.signal)
  await entered.promise; caller.abort(reason)
  await assert.rejects(read, error => error === reason); assert.equal(readerSignal.reason, reason)
  reading.resolve(snapshot()); assert.equal(other.feed.cachedText(identity), null)
})
test('identity checks reject cross-session, cross-instance, cross-owner and nested ledger leakage', async () => {
  const mutations = [s => { s.sessionId = 'other' }, s => { s.instance.instrumentInstanceId = 'instance-B' },
    s => { s.instance.ownerSessionId = 'other' }, s => { s.records.instance.ownerSessionId = 'other' },
    s => { s.windows.instance.instrumentInstanceId = 'instance-B' }, s => { s.policy.controlWorkspaceId = 'other-workspace' }]
  for (const mutate of mutations) {
    const f = fixture(); mutate(f.current)
    const result = await f.feed.readForConsumption(identity)
    assert.equal(result.reason, 'identity-mismatch'); assert.equal(result.snapshot, undefined); assert.equal(f.feed.cachedText(identity), null)
    assert.doesNotMatch(result.text, /instance-B|other-workspace/)
  }
})
test('cache is principal/session/instance/owner keyed and cannot cross owners', async () => {
  const f = fixture(); await f.feed.readForConsumption(identity)
  for (const key of ['principalId', 'sessionId', 'instrumentInstanceId', 'ownerSessionId']) assert.equal(f.feed.cachedText({ ...identity, [key]: 'other' }), null)
})
test('dedup ignores viewer-only revisions, view metadata and read timestamps', async () => {
  const f = fixture(); f.current.resources = [resource()]
  await f.feed.readForConsumption(identity)
  f.current.records.revision++; f.current.records.viewerRevision++
  f.current.records.decisions[0].view = { read: true, hidden: true }
  f.current.records.changes.push({ command: { action: 'set-decision-view' } })
  f.current.resources[0].actualCanRetire.checkedAt++
  f.current.resources[0].actualCanRetire.ledgerRevision++
  const result = await f.feed.readForConsumption(identity)
  assert.equal(result.text, null); assert.equal(result.freshness, 'current'); assert.equal(f.reads, 2)
})
test('history, retired identity and config revisions alone do not refresh', async () => {
  const f = fixture(); await f.feed.readForConsumption(identity)
  f.current.records.businessRevision++; f.current.windows.revision++
  assert.equal((await f.feed.readForConsumption(identity)).text, null)
  f.current.records.workflows[0].revision++
  assert.equal((await f.feed.readForConsumption(identity)).text, null)
  f.current.policy.configurationRevision++
  assert.equal((await f.feed.readForConsumption(identity)).text, null)
})
test('legacy physical observations are neither rendered nor used for invalidation', async () => {
  const f = fixture(); f.current.resources = [resource()]
  await f.feed.readForConsumption(identity)
  f.current.resources[0].actualCanRetire.facts.digest = 'physical-B'
  const after = await f.feed.readForConsumption(identity)
  assert.equal(after.text, null)
  assert.doesNotMatch(f.feed.cachedText(identity), /physical-|tree-A|actualCanRetire/)
})
test('display-off preserves consumption and obligations; feature-off replaces old protocol', async () => {
  const f = fixture(); await f.feed.readForConsumption(identity)
  for (const key of Object.keys(f.current.policy.display)) f.current.policy.display[key] = false
  const unchanged = await f.feed.readForConsumption(identity)
  assert.equal(unchanged.text, null); assert.match(f.feed.cachedText(identity), /pendingUserDecisionCount/)
  f.current.records.businessRevision++
  assert.equal((await f.feed.readForConsumption(identity)).text, null)
  assert.match(f.feed.cachedText(identity), /pendingUserDecisionCount/)
  f.current.policy.configurationRevision++; f.current.policy.extensionEnabled = false
  const disabled = await f.feed.readForConsumption(identity)
  assert.equal(disabled.text, null)
  assert.equal(f.feed.cachedText(identity), disabled.text)
  f.current.policy.extensionEnabled = true; f.current.policy.configurationRevision++
  f.current.policy.features.windows = { requested: false, status: 'disabled', reason: 'feature-disabled' }
  assert.deepEqual(consumptionFacts(await f.feed.readForConsumption(identity)).references, {})
})
test('null scopes/capacity/physical facts stay unknown, degraded health is not fresh', async () => {
  const f = fixture(); f.current.records = null; f.current.windows = null
  const r = resource(); r.actualCanRetire.facts = null; r.actualCanRetire.allowed = false; r.actualCanRetire.reasons = ['physical-observation-unavailable']
  f.current.resources = [r]; f.current.health = [{ scope: 'records', status: 'unknown', reason: 'cannot inspect' }]
  const result = await f.feed.readForConsumption(identity)
  assert.equal(result.freshness, 'stale'); assert.equal(result.reason, 'snapshot-health-degraded')
  assert.match(result.text, /"records":null/); assert.match(result.text, /"windows":null/)
  assert.doesNotMatch(result.text, /"totalTickets":0/)
})
test('bounded options reject unbounded values and overflow stays unknown until untracked durability settles', async () => {
  for (const timeoutMs of [0, -1, 1.1, Infinity, 10001]) assert.throws(() => fixture({ timeoutMs }), RangeError)
  for (const maxPendingCommits of [0, -1, 65537]) assert.throws(() => fixture({ maxPendingCommits }), RangeError)
  const f = fixture({ maxPendingCommits: 1 }), first = deferred(), excess = deferred()
  f.port.trackCommit(identity.instrumentInstanceId, first.promise); f.port.trackCommit(identity.instrumentInstanceId, excess.promise)
  first.resolve()
  assert.equal((await f.feed.readForConsumption(identity)).reason, 'commit-frontier-overflow')
  assert.equal((await f.feed.readForConsumption(identity)).reason, 'commit-frontier-overflow')
  excess.reject('observed but unknown persistence'); await Promise.resolve()
  assert.equal((await f.feed.readForConsumption(identity)).reason, 'commit-frontier-overflow')
  assert.equal((await f.feed.readForConsumption(identity)).freshness, 'current')
})
test('late older reads do not replace a newer feature-off projection', async () => {
  const old = deferred(); let calls = 0
  const f = fixture({ readSnapshot: async () => { if (++calls === 1) return old.promise; const s = snapshot(); s.policy.extensionEnabled = false; s.policy.configurationRevision = 2; return s } })
  const early = f.feed.readForConsumption(identity)
  await Promise.resolve(); await Promise.resolve()
  const latest = await f.feed.readForConsumption(identity)
  old.resolve(snapshot())
  assert.equal((await early).reason, 'superseded-read')
  assert.equal(f.feed.prepared(identity), null); assert.equal(latest.text, null)
})
test('a newer cold failure supersedes an older successful read while keeping a short diagnostic', async () => {
  const old = deferred(), entered = deferred(); let calls = 0
  const f = fixture({ readSnapshot: async () => {
    if (++calls === 1) { entered.resolve(); return old.promise }
    throw new Error('synthetic reader failure')
  } })
  const first = f.feed.readForConsumption(identity)
  await entered.promise
  assert.equal((await f.feed.readForConsumption(identity)).reason, 'snapshot-read-failed')
  old.resolve(snapshot())
  assert.equal((await first).reason, 'superseded-read')
  assert.equal(f.feed.cachedText(identity), null)
})
test('source semantic check uses repository strict compiler options without emitting', () => {
  const root = fileURLToPath(new URL('../', import.meta.url))
  const config = ts.readConfigFile(root + 'tsconfig.json', ts.sys.readFile)
  assert.equal(config.error, undefined)
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, root, { noEmit: true })
  const program = ts.createProgram([fileURLToPath(sourceURL)], parsed.options)
  const diagnostics = ts.getPreEmitDiagnostics(program).filter(d => !d.file || d.file.fileName === fileURLToPath(sourceURL))
  assert.deepEqual(diagnostics.map(d => ts.flattenDiagnosticMessageText(d.messageText, '\n')), [])
})

test('each gate withdraws the current snapshot and requires a fresh baseline on recovery', async () => {
  for (const gate of ['extensionEnabled', 'workspaceEnabled', 'workspaceVerified', 'collaborationEnabled']) {
    const f = fixture()
    const first = await f.feed.readForConsumption(identity)
    assert.equal(first.freshness, 'current')
    f.current.policy[gate] = false
    assert.equal((await f.feed.readForConsumption(identity)).text, null)
    assert.equal(f.feed.prepared(identity), null)
    f.current.policy[gate] = true
    assert.equal((await f.feed.readForConsumption(identity)).text, first.text)
  }
})
