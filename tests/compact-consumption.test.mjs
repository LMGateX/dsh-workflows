import assert from 'node:assert/strict'
import { test } from 'node:test'
import './fixtures/instrument-source.mjs'

// Accepted public seam: complete owned InstrumentConsumption text, not private caches.
// The source-only loader emits no artifacts or shared dependency changes.
const { InstrumentConsumption } = await import('../src/controls/consumption.ts')
const identity = { principalId: 'agent:root', sessionId: 'root', instrumentInstanceId: 'I', ownerSessionId: 'root' }
const instance = { instrumentInstanceId: 'I', ownerSessionId: 'root', controlWorkspaceId: 'W' }
const marker = 'Current runtime facts (null means unavailable/unknown, not zero):\n'
const parse = text => JSON.parse(text.split(marker)[1])
function fixture(on = false, injectT = false) {
  return { sessionId: 'root', instance, policy: {
    controlWorkspaceId: 'W', configurationRevision: 1, extensionEnabled: on, workspaceEnabled: on, workspaceVerified: true,
    collaborationEnabled: on,
    features: Object.fromEntries(['binding', 'lifecycle', 'windows', 'ticketProgress', 'pendingDecisions'].map(key => [key,
      { status: on ? 'configured' : 'disabled', requested: on, reason: on ? null : 'workspace-disabled' }])),
    windows: { ticketWindowSize: 2, runningSubagentLimit: 3, injectT }, pendingDecisions: { interactionMode: 'native-question' },
    display: { header: true }, sources: { 'display.header': 'global', 'workspace.enabled': 'workspace' },
  }, records: { instance, revision: 1, businessRevision: 1, viewerRevision: 0, scope: { kind: 'coordinator' },
    capabilities: { taskReferences: true, decisionRecommendationAdoption: true },
    workflows: [], tickets: [], taskReferences: [], decisions: [], summary: {
      decisionSource: 'current', countingScope: 'instance', totalTickets: 0, totalTaskReferences: 0, statusCounts: [], pendingDecisionCount: 0,
      pendingUserDecisionCount: 0, pendingForPrincipalCount: 0, awaitingImplementationCount: 0,
    } }, windows: { instance, configurationRevision: 1, status: 'ready', reason: null, scope: { kind: 'coordinator' },
      runtimeKnowledge: { known: true, runtimeId: 'R', reason: null }, tickets: [], executions: [],
      T: { capacity: 2, used: 0, available: 2 }, S: { capacity: 3, used: 0, available: 3, countKnown: true,
        byState: { running: 0, released: 0 }, depth: { direct: 0, deeper: 0, unknown: 0, levels: {} } } },
    pendingRelease: [], resources: [], contextConclusions: [], worktreeBindings: [], worktreeObservations: [], nativeStops: [], nativeExecutions: [],
    capabilities: [{ key: 'nativeLifecycleObservation', status: 'supported', reason: null }],
    health: [{ scope: 'native-executions', status: 'current', reason: null }],
  }
}
const feedFor = (snapshot, Class = InstrumentConsumption) => new Class({ readSnapshot: async () => snapshot })

function execution(id, over = {}) {
  return { executionId: id, sessionId: id, parentSessionId: 'root', instrumentInstanceId: 'I', provider: 'spawn',
    runId: 'run-' + id, headerCwd: '/tree/' + id, state: 'ended', outcome: 'completed',
    observed: 'subagent/end: completed', startedAt: 1, endedAt: 2, recordedAt: 2, activity: 'idle', lane: null, ...over }
}
test('ordinary ended rows become counts while live, abnormal, unknown and linked obligations take priority', async () => {
  const snapshot = fixture(true, true)
  snapshot.nativeExecutions = Array.from({ length: 8 }, (_, i) => execution('normal-' + i))
  const feed = feedFor(snapshot)
  let text = (await feed.readForConsumption(identity)).text
  let facts = parse(text)
  assert.equal(facts.nativeExecutions.ordinaryEnded, 8)
  assert.equal(facts.nativeExecutions.total, 8)
  assert.deepEqual(facts.nativeExecutions.rows, [])
  assert.equal(facts.nativeExecutions.more, true)
  assert.equal(facts.nativeExecutions.query.tool, 'workflows_record')
  assert.doesNotMatch(text.split('Current runtime notices:')[1].split(marker)[0], /normal-0|Native-observed executions/)
  snapshot.nativeExecutions[7].runId = 'same-count-new-run'
  const changed = await feed.readForConsumption(identity)
  assert.notEqual(changed.text, null, 'omitted ordinary rows still invalidate deduplication')
  snapshot.nativeExecutions.push(execution('live', { activity: 'running', state: 'running', outcome: null }),
    execution('failed', { outcome: 'error' }), execution('unknown', { state: 'disposed', outcome: null }))
  text = (await feed.readForConsumption(identity)).text
  facts = parse(text)
  assert.equal(facts.nativeExecutions.ordinaryEnded, 8)
  assert.equal(facts.nativeExecutions.rows[0].sessionId, 'live')
  assert.ok(facts.nativeExecutions.rows.some(row => row.sessionId === 'failed'))
  // Even an honest budget omission retains the exact current query and whole-source signature.
  assert.equal(facts.nativeExecutions.total, 11)
  snapshot.nativeExecutions = [execution('linked', { lane: { workflowId: 'F', ticketIds: ['T'], task: null, source: 'inferred' } })]
  snapshot.records.decisions = [decision('pending-linked')]
  facts = parse((await feed.readForConsumption(identity)).text)
  assert.equal(facts.nativeExecutions.ordinaryEnded, 0, 'same workflow unresolved decision retains execution visibility')
  snapshot.records.decisions = []
  snapshot.nativeExecutions = [execution('unknown-only', { outcome: null, state: 'disposed' })]
  facts = parse((await feed.readForConsumption(identity)).text)
  assert.equal(facts.nativeExecutions.rows[0].outcome, null)
  assert.equal(facts.nativeExecutions.ordinaryEnded, 0)
})

function tree(over = {}) {
  return { observationId: 'tree-1', revision: 1, creatorActivity: 'idle', lane: null, source: 'program', recordedAt: 1,
    value: { creatorSessionId: 'normal-0', path: '/trees/one', branch: 'one', repositoryRoot: '/repo',
      check: { state: 'verified', checkedAt: 5, diagnostic: 'diagnostic-detail', facts: {
        gitCommonDir: '/repo/.git', gitDir: '/repo/.git/worktrees/one', branchRef: 'refs/heads/one', branchOid: 'a', headOid: 'a' } },
      business: { state: 'open' } }, ...over }
}
test('retired Git changes are ignored but configuration provenance still invalidates', async () => {
  const snapshot = fixture()
  snapshot.worktreeObservations = [tree()]
  const feed = feedFor(snapshot)
  const first = await feed.readForConsumption(identity)
  const facts = parse(first.text)
  assert.equal(facts.worktreeObservations, undefined)
  snapshot.worktreeObservations[0].value.check.facts.branchOid = 'b'
  assert.equal((await feed.readForConsumption(identity)).text, null)
  snapshot.policy.sources['workspace.enabled'] = 'global'
  assert.notEqual((await feed.readForConsumption(identity)).text, null)
  assert.equal((await feed.readForConsumption(identity)).text, null)
})

test('truncated window reasons point to an authorized overview, not a window row kind', async () => {
  const snapshot = fixture(true)
  const reason = 'synthetic runtime reason '.repeat(32)
  Object.assign(snapshot.windows, { status: 'reconciling', reason,
    runtimeKnowledge: { known: false, runtimeId: 'R', reason } })
  const feed = feedFor(snapshot)
  const { windows } = parse((await feed.readForConsumption(identity)).text)
  for (const truncated of [windows.reason, windows.runtimeKnowledge.reason]) {
    assert.equal(truncated.truncated, true)
    assert.equal(truncated.originalChars, reason.length)
    assert.deepEqual(truncated.query, { tool: 'workflows_record', action: 'read' })
  }
  assert.equal((await feed.readForConsumption(identity)).text, null)
  snapshot.windows.reason = reason.slice(0, -1) + '!'
  assert.notEqual((await feed.readForConsumption(identity)).text, null, 'otherwise identical previews must still detect changed reason tails')
})

test('clipped record and window scopes point to the overview scope and optional assignment detail', async () => {
  const snapshot = fixture(true)
  const scope = { kind: 'assigned', workflowId: 'synthetic-scope', ticketIds: Array.from({ length: 16 }, (_, i) => 'ticket-' + i) }
  snapshot.records.scope = snapshot.windows.scope = scope
  const { text } = await feedFor(snapshot).readForConsumption(identity)
  const { records, windows } = parse(text)
  for (const clipped of [records.scope, windows.scope]) {
    assert.equal(clipped.ticketIds.total, 16)
    assert.equal(clipped.ticketIds.more, true)
    assert.deepEqual(clipped.ticketIds.query, { tool: 'workflows_record', action: 'read' })
  }
  assert.match(text, /top-level scope applies to records and windows/i)
  assert.match(text, /assigned scope.*scopeDetail\.locator/i)
})

const decision = (id, over = {}) => ({ workflowId: 'F', decisionId: id, revision: 3,
  value: { question: 'Qualified input?', status: 'partial', pending: true, addressee: { kind: 'user' },
    result: { answer: '只授权fixture', source: { kind: 'native', messageId: 'user-message' }, included: ['isolated'], excluded: ['install', 'restart'] }, ...over },
  provenance: { author: { kind: 'agent', principalId: 'agent:root', sessionId: 'root' }, references: ['spec#scope'], recordedAt: 4 } })

test('window OFF retains only native stops and source-backed decision signals', async () => {
  const snapshot = fixture(true, true)
  snapshot.policy.features.windows = { requested: false, status: 'disabled', reason: 'feature-disabled' }
  snapshot.windows.status = 'disabled'
  snapshot.windows.tickets.push({ workflowId: 'F', localTicketId: 'T', generation: 2, held: true })
  Object.assign(snapshot.windows.T, { used: 1, available: null })
  snapshot.records.decisions = [decision('old')]
  snapshot.records.summary.pendingDecisionCount = 1
  snapshot.records.summary.awaitingImplementationCount = 1
  snapshot.pendingRelease = [{ workflowId: 'F', localTicketId: 'T', generation: 2, label: '交付报告' }]
  snapshot.worktreeObservations = [tree()]
  snapshot.nativeStops = [{ sessionId: 'stopped', turn: 2, outcome: 'unobservable', lane: null, evidence: null }]
  const text = (await feedFor(snapshot).readForConsumption(identity)).text
  const facts = parse(text)
  assert.equal(facts.records.summary.pendingUserDecisionCount, 1)
  assert.doesNotMatch(text, /Qualified input|交付报告|worktreeObservations|pendingRelease/)
  const off = parse((await feedFor({ ...snapshot, policy: fixture().policy }).readForConsumption(identity)).text)
  assert.equal(off.pendingRelease, undefined)
  const notices = text.split('Current runtime notices:')[1].split(marker)[0]
  assert.doesNotMatch(notices, /stopped|交付报告/)
  assert.match(notices, /nativeStops.*unknown[/]unobservable is not a cause/)
  assert.doesNotMatch(notices, /outcomes to handle|review nativeStops/)
  delete snapshot.nativeExecutions
  delete snapshot.worktreeObservations
  const missing = parse((await feedFor(snapshot).readForConsumption(identity)).text)
  assert.equal(missing.nativeExecutions.coverage, 'not-recorded')
})

test('frozen same fixtures measure baseline 8ff0d7e and candidate protocol/notices/JSON bytes and characters', async t => {
  // Independently measured on the same legal fixtures against 8ff0d7e, not recomputed from candidate output.
  // Literal measurements keep ordinary/shallow-checkout tests independent of historical Git objects.
  const baselineMeasurements = {
    "OFF-empty": {"total":{"bytes":8869,"chars":8865},"protocol":{"bytes":4215,"chars":4211},"notices":{"bytes":64,"chars":64},"facts":{"bytes":4590,"chars":4590}},
    "OFF-old-obligations": {"total":{"bytes":9993,"chars":9983},"protocol":{"bytes":4215,"chars":4211},"notices":{"bytes":64,"chars":64},"facts":{"bytes":5714,"chars":5708}},
    "ON-full": {"total":{"bytes":14100,"chars":14086},"protocol":{"bytes":6242,"chars":6238},"notices":{"bytes":927,"chars":923},"facts":{"bytes":6931,"chars":6925}},
    "eight-normal-ended": {"total":{"bytes":11623,"chars":11619},"protocol":{"bytes":4215,"chars":4211},"notices":{"bytes":1497,"chars":1497},"facts":{"bytes":5911,"chars":5911}},
    "live-abnormal": {"total":{"bytes":12278,"chars":12274},"protocol":{"bytes":6242,"chars":6238},"notices":{"bytes":662,"chars":662},"facts":{"bytes":5374,"chars":5374}},
    "long-ID-body": {"total":{"bytes":12480,"chars":12278},"protocol":{"bytes":6242,"chars":6238},"notices":{"bytes":64,"chars":64},"facts":{"bytes":6174,"chars":5976}},
    "assigned-child": {"total":{"bytes":11162,"chars":11158},"protocol":{"bytes":6357,"chars":6353},"notices":{"bytes":64,"chars":64},"facts":{"bytes":4741,"chars":4741}},
  }
  const cases = new Map([['OFF-empty', fixture()], ['OFF-old-obligations', fixture()], ['ON-full', fixture(true)],
    ['eight-normal-ended', fixture()], ['live-abnormal', fixture(true)], ['long-ID-body', fixture(true)], ['assigned-child', fixture(true)]])
  cases.get('OFF-old-obligations').records.decisions = [decision('old')]
  cases.get('OFF-old-obligations').worktreeObservations = [tree()]
  const full = cases.get('ON-full')
  full.records.workflows = [{ workflowId: 'F', revision: 2, value: { title: 'Task', axes: [] }, provenance: { author: { kind: 'agent', principalId: 'agent:root', sessionId: 'root' }, references: [], recordedAt: 1 } }]
  full.records.tickets = [{ workflowId: 'F', localTicketId: 'T', revision: 2, value: { title: 'Task', statuses: {} }, provenance: { author: { kind: 'agent', principalId: 'agent:root', sessionId: 'root' }, references: [], recordedAt: 1 } }]
  full.records.decisions = [decision('pending')]
  full.pendingRelease = [{ workflowId: 'F', localTicketId: 'T', generation: 2, label: 'Partial' }]
  full.nativeExecutions = [execution('live', { state: 'running', outcome: null, activity: 'running' })]
  full.nativeStops = [{ sessionId: 'failed', turn: 2, outcome: 'error', cancelCause: null, diagnostic: 'Synthetic error', lane: null, evidence: null }]
  full.worktreeObservations = [tree()]
  cases.get('eight-normal-ended').nativeExecutions = Array.from({ length: 8 }, (_, i) => execution('normal-' + i))
  cases.get('live-abnormal').nativeExecutions = [execution('live', { state: 'running', outcome: null, activity: 'running' }), execution('abnormal', { outcome: 'error' })]
  cases.get('long-ID-body').records.decisions = [decision('long-'.repeat(50), { question: '长正文'.repeat(1000) })]
  const child = cases.get('assigned-child')
  child.records.summary.countingScope = 'assignment'
  child.sessionId = 'child'
  child.records.scope = { kind: 'assigned', workflowId: null, ticketIds: [] }
  child.windows.scope = child.records.scope
  delete child.nativeExecutions
  delete child.worktreeObservations
  child.health.push({ scope: 'native-executions', status: 'restricted', reason: 'coordinator-only' },
    { scope: 'worktree-observations', status: 'restricted', reason: 'coordinator-only' })
  const size = value => ({ bytes: Buffer.byteLength(value), chars: value.length })
  const parts = text => {
    const notices = text.indexOf('Current runtime notices:')
    const facts = text.indexOf(marker)
    return { total: size(text), protocol: size(text.slice(0, notices)), notices: size(text.slice(notices, facts)), facts: size(text.slice(facts)) }
  }
  for (const [name, snapshot] of cases) {
    Object.assign(snapshot.records.summary, { totalTickets: snapshot.records.tickets.length,
      pendingDecisionCount: snapshot.records.decisions.filter(row => row.value.pending).length,
      awaitingImplementationCount: snapshot.records.decisions.filter(row => row.value.awaitingImplementation).length })
    const live = (snapshot.nativeExecutions ?? []).filter(row => row.activity === 'running').length
    Object.assign(snapshot.windows.S, { used: live, available: 3 - live, byState: { running: live, released: 0 },
      depth: { direct: live, deeper: 0, unknown: 0, levels: live ? { 1: live } : {} } })
    const who = snapshot.sessionId === 'root' ? identity : { ...identity, sessionId: 'child' }
    assert.ok(snapshot.records.decisions.every(row => typeof row.value.question === 'string'))
    const frozen = structuredClone(snapshot)
    const newText = (await feedFor(frozen).readForConsumption(who)).text
    const baseline = baselineMeasurements[name], candidate = parts(newText)
    assert.deepEqual(frozen, snapshot, 'formatter must never mutate a source')
    assert.ok(candidate.total.bytes < baseline.total.bytes, name + ' should reduce this same fixture')
    if (name === 'assigned-child') assert.doesNotMatch(newText, /"tool":"workflows_history"/)
    t.diagnostic(JSON.stringify({ fixture: name, baselineCommit: '8ff0d7e8f4bc1fe72ff3a7327e907677c0fba8c9', baseline, candidate }))
  }
})

test('derived empty categories require readable dependencies and preserve missing/restricted coverage', async () => {
  for (const dependency of ['records', 'windows']) {
    const snapshot = fixture(true, true)
    snapshot.pendingRelease = []
    snapshot[dependency] = null
    snapshot.health.push({ scope: dependency, status: 'unknown', reason: 'source-read-failed' })
    const feed = feedFor(snapshot)
    const result = await feed.readForConsumption(identity)
    const facts = parse(result.text)
    assert.equal(result.freshness, 'stale')
    assert.equal(feed.cachedText(identity), null)
    if (dependency === 'windows') {
      assert.equal(facts.nativeStops.coverage, 'unknown')
    } else assert.equal(facts.records, null)
  }
  const degraded = fixture(true, true)
  degraded.health.push({ scope: 'windows', status: 'stale', reason: 'old-source' })
  const staleFacts = parse((await feedFor(degraded).readForConsumption(identity)).text)
  assert.equal(staleFacts.pendingRelease, undefined)
  assert.equal(staleFacts.nativeStops.coverage, 'stale')
  const snapshot = fixture(true, true)
  snapshot.pendingRelease = []
  snapshot.records.scope = { kind: 'assigned', workflowId: null, ticketIds: [] }
  snapshot.windows.scope = snapshot.records.scope
  let facts = parse((await feedFor(snapshot).readForConsumption(identity)).text)
  assert.equal(facts.pendingRelease, undefined, 'assigned scope cannot acquire owner T context')
  assert.equal(facts.nativeStops.coverage, 'restricted', 'assigned callers never get coordinator native-stop coverage')
  snapshot.records.scope = snapshot.windows.scope = { kind: 'coordinator' }
  delete snapshot.pendingRelease
  facts = parse((await feedFor(snapshot).readForConsumption(identity)).text)
  assert.equal(facts.pendingRelease, undefined)
})

test('OFF known-empty categories share [] without confusing restricted or unknown coverage', async () => {
  const snapshot = fixture()
  const text = (await feedFor(snapshot).readForConsumption(identity)).text
  const facts = parse(text)
  assert.deepEqual(facts.nativeExecutions, [])
  assert.equal(facts.worktreeObservations, undefined)
  assert.match(text, /\[\] means known empty/)
  assert.match(text, /OFF.*no new|OFF.*do not initiate/)
  assert.equal(facts.policy.sources, undefined)
  assert.deepEqual(facts.policy.query, { tool: 'workflows_record', action: 'read' })
  snapshot.health.push({ scope: 'native-stops', status: 'restricted', reason: 'coordinator-only' })
  const restricted = parse((await feedFor(snapshot).readForConsumption(identity)).text)
  assert.equal(restricted.nativeStops.coverage, 'restricted')
  snapshot.health[1] = { scope: 'native-stops', status: 'unknown', reason: 'read failed' }
  assert.equal(parse((await feedFor(snapshot).readForConsumption(identity)).text).nativeStops.coverage, 'unknown')
})

test('task references provide scoped identity without resurrecting progress markers', async () => {
  const snapshot = fixture(true)
  const author = { kind: 'agent', principalId: 'agent:child', sessionId: 'child' }
  const blocker = { reason: 'Await upstream schema', owner: 'maintainer', resumeWhen: 'Schema is published' }
  const reference = (workflowId, localTicketId, progress) => ({ workflowId, localTicketId, revision: 1,
    value: { label: localTicketId, source: { kind: 'working-set' }, locator: { kind: 'manual', value: localTicketId }, ...(progress === undefined ? {} : { progress }) },
    provenance: { author, references: [], recordedAt: 1 } })
  snapshot.records.capabilities.taskReferenceProgress = true
  snapshot.records.taskReferences = [reference('F', 'A', { status: 'blocked', blocker, author, recordedAt: 42 }),
    reference('F', 'B'), reference('G', 'not-assigned', { status: 'delivered', author, recordedAt: 43 })]
  snapshot.records.summary.totalTaskReferences = 3
  const feed = feedFor(snapshot)
  const first = await feed.readForConsumption(identity)
  assert.doesNotMatch(first.text, /set-task-progress|Await upstream schema|taskReferenceProgress|delivered/)
  assert.equal(parse(first.text).records.taskReferences.total, 3)
  assert.doesNotMatch(first.text, /only at key transitions|whole-ticket block[/]unblock/)
  snapshot.records.taskReferences[0].value.progress.recordedAt = 44
  assert.equal((await feed.readForConsumption(identity)).actionKey, first.actionKey, 'no action changed when only the report time did')

  const assigned = { kind: 'assigned', workflowId: 'F', ticketIds: ['A'] }
  snapshot.sessionId = 'child'
  snapshot.records.scope = snapshot.windows.scope = snapshot.authorizationScope = assigned
  const worker = (await feed.readForConsumption({ ...identity, sessionId: 'child', principalId: 'agent:child' })).text
  assert.doesNotMatch(worker, /set-task-progress|Await upstream schema|taskReferenceProgress|delivered|not-assigned/)
  assert.ok(Buffer.byteLength(worker) <= 4096)
})
