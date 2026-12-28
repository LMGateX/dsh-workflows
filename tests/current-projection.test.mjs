import assert from 'node:assert/strict'
import { test } from 'node:test'
import './fixtures/instrument-source.mjs'

// Public consumption seam, source-only mechanical tests; no live model/host claims.
const { InstrumentConsumption } = await import('../src/controls/consumption.ts')
const identity = { principalId: 'parent', sessionId: 'parent', instrumentInstanceId: 'instrument', ownerSessionId: 'parent' }
const instance = { instrumentInstanceId: 'instrument', ownerSessionId: 'parent', controlWorkspaceId: 'workspace' }
function snapshot() {
  return { sessionId: 'parent', instance, policy: { controlWorkspaceId: 'workspace', configurationRevision: 1,
    extensionEnabled: true, workspaceEnabled: true, workspaceVerified: true, collaborationEnabled: true,
    tools: { record: true, window: true }, windows: { ticketWindowSize: 17, runningSubagentLimit: 2 },
    pendingDecisions: { interactionMode: 'native-question' }, sources: Object.fromEntries([
      'workspace.enabled', 'skills.enabled', 'binding.enabled', 'lifecycle.enabled', 'windows.enabled',
      'ticketProgress.enabled', 'pendingDecisions.enabled', 'pendingDecisions.interactionMode',
      'windows.ticketWindowSize', 'windows.runningSubagentLimit', 'display.header', 'display.inputSummary',
      'display.rightPanel', 'display.sessionList', 'display.timeline',
    ].map(field => [field, 'safe-initial'])),
    features: Object.fromEntries(['windows', 'pendingDecisions'].map(key => [key, { status: 'configured', requested: true }])) },
    records: { instance, revision: 1, businessRevision: 1, scope: { kind: 'coordinator' },
      capabilities: { taskReferences: true }, workflows: [], taskReferences: [], tickets: [], decisions: [],
      summary: { countingScope: 'instance', totalTaskReferences: 0, decisionSource: 'unbound', pendingUserDecisionCount: 0 } },
    windows: { instance, revision: 1, configurationRevision: 1, status: 'ready', capability: 'cooperative',
      reason: null, scope: { kind: 'coordinator' }, runtimeKnowledge: { known: true, runtimeId: 'boot', reason: null },
      T: { used: 0, capacity: 2, available: 2, overcommitted: false },
      S: { used: 0, capacity: 2, available: 2, overcommitted: false, byState: { unknown: 0, released: 0 } }, tickets: [], executions: [] },
    resources: [], capabilities: [], health: [] }
}
function fixture(current = snapshot(), options = {}) {
  return { current, feed: new InstrumentConsumption({ readSnapshot: async () => current, ...options }) }
}
function decision(id, pending, awaitingImplementation = false) {
  return { workflowId: 'previous-workflow', decisionId: id, revision: 1,
    value: { question: id, addressee: { kind: 'user' }, status: pending ? 'proposed' : 'resolved', pending, awaitingImplementation }, history: [] }
}
function reference(id, locator = 'Source ' + id) {
  return { workflowId: 'flow', localTicketId: id, revision: 1, history: [], value: { source: { kind: 'unverified' }, locator } }
}
function facts(text) { return JSON.parse(text.split('Current runtime facts (null means unavailable/unknown, not zero):\n')[1]) }

test('large authored identities retain readable prefixes and exact locators without injecting private question bodies', async () => {
  const f = fixture()
  const title = 'Delivery criteria '.repeat(3000)
  const locator = 'Authoritative register '.repeat(2000)
  f.current.records.workflows = [{ workflowId: 'flow', revision: 1, history: [], value: { title, axes: [] } }]
  f.current.records.taskReferences = [reference('needs-answer', locator)]
  f.current.records.summary.totalTaskReferences = 1
  const pending = decision('needs-answer', true)
  pending.value.question = 'Which follow-up should we choose? '.repeat(1500)
  pending.value.context = 'context '.repeat(7000)
  pending.value.options = Array.from({ length: 20 }, (_, n) => ({ key: String(n), label: 'Long option '.repeat(4000) }))
  f.current.records.decisions = [pending]
  f.current.records.summary.decisionSource = 'current'
  const { text } = await f.feed.readForConsumption(identity)
  const { records } = facts(text)
  assert.equal(records.summary.pendingUserDecisionCount, 1)
  assert.doesNotMatch(text, /Which follow-up|Long option|previous-workflow/)
  const [flow] = records.workflows.rows, [ref] = records.taskReferences.rows
  assert.match(flow.value.title.text, /^Delivery criteria/)
  assert.match(ref.value.locator.text, /^Authoritative register/)
  assert.equal(flow.value.title.truncated, true)
  assert.equal(ref.value.locator.truncated, true)
  assert.equal(flow.query.query.recordId, 'flow')
  assert.equal(ref.query.query.recordId, '["flow","needs-answer"]')
})

test('neither retired owned nor detached borrowed worktrees enter consumption or alter the retained rows', async () => {
  const f = fixture()
  const resource = (resourceId, ownership) => ({ resourceId, ownerInstanceId: 'instrument',
    identity: { path: '/trees/' + resourceId, ownership }, status: 'retired', business: { status: 'retained' },
    businessAuthorId: 'parent', references: [], diagnostic: null, actualCanRetire: { facts: null } })
  f.current.resources = [resource('owned-cleaned-ghost', 'owned'), resource('borrowed-still-on-disk', 'borrowed')]
  const retained = structuredClone(f.current.resources)
  const result = await f.feed.readForConsumption(identity)
  assert.doesNotMatch(result.text, /owned-cleaned-ghost|borrowed-still-on-disk|workflows_resource|workflows_worktree/)
  assert.deepEqual(f.current.resources, retained)
  assert.equal(facts(result.text).resources, undefined)
})

test('legacy task axes, report bodies and progress cannot enter the reference identity view', async () => {
  const f = fixture()
  f.current.records.tickets = [{ workflowId: 'flow', localTicketId: 'ticket', revision: 1,
    value: { title: 'Task', statuses: { history: ['needs-followup'], operations: ['partial'], actualCanRetire: ['not-integrated'] } },
    history: [{ author: { kind: 'agent', principalId: 'child' }, references: [], value: { summary: 'old-private-history' } }] }]
  const ref = reference('reference')
  ref.value.progress = { status: 'blocked', blocker: { reason: 'private-blocker' } }
  f.current.records.taskReferences = [ref]
  f.current.records.summary.totalTaskReferences = 1
  const { text } = await f.feed.readForConsumption(identity)
  const { records } = facts(text)
  assert.deepEqual(records.taskReferences.rows[0].value, { source: { kind: 'unverified' }, locator: 'Source reference' })
  assert.equal(records.tickets, undefined)
  assert.doesNotMatch(text, /old-private-history|needs-followup|not-integrated|private-blocker/)
})

test('all current categories together stay within 24000 characters without hiding omitted unknown health', async () => {
  const f = fixture()
  f.current.policy.windows.injectT = true
  Object.assign(f.current.windows.T, { used: 40, available: 0, overcommitted: true })
  const large = 'Long task-defined summary '.repeat(2000)
  f.current.nativeStops = []
  f.current.nativeExecutions = []
  for (let n = 0; n < 40; n++) {
    const id = String(n).padStart(3, '0')
    f.current.records.workflows.push({ workflowId: id, revision: 1, history: [], value: { title: large, axes: [] } })
    f.current.records.taskReferences.push({ ...reference(id, large), workflowId: id })
    const pending = decision(id, true); pending.value.context = large
    f.current.records.decisions.push(pending)
    f.current.windows.tickets.push({ workflowId: id, localTicketId: id, held: true, generation: 1 })
    f.current.windows.executions.push({ executionId: id, generation: 1, state: 'unknown', workflowId: id, localTicketId: id })
    f.current.resources.push({ resourceId: id, ownerInstanceId: 'instrument', identity: { path: '/tree/' + id, ownership: 'borrowed' }, status: 'retained',
      business: { status: large }, businessAuthorId: 'parent', references: [], diagnostic: null, actualCanRetire: { facts: null } })
    f.current.capabilities.push({ key: id, status: 'unsupported', reason: large })
    f.current.health.push({ scope: id, status: 'ready', reason: large })
    f.current.nativeStops.push({ sessionId: id, itemId: id, outcome: 'unknown' })
    f.current.nativeExecutions.push({ sessionId: id, activity: 'running', state: 'running', outcome: null, lane: null })
  }
  f.current.worktreeBindings = f.current.records.workflows.map(({ workflowId: id }) => ({ bindingId: id, revision: 1,
    value: { requestedCwd: '/tree/' + id, actualCwd: '/tree/' + id, actualChildSessionId: 'child-' + id, acceptance: 'accepted', outcome: 'confirmed', business: { state: 'discarded', notes: large } },
    source: 'agent', author: { principalId: 'parent', kind: 'agent' }, recordedAt: 1 }))
  f.current.worktreeBindings[0] = { ...f.current.worktreeBindings[0], cleanupDue: true }
  f.current.contextConclusions = f.current.records.workflows.map(({ workflowId: id }) => ({ workflowId: id, decisionId: id, result: large, sourceRevision: 1, source: { author: 'owner' } }))
  f.current.health.push({ scope: 'zzz-not-shown', status: 'unknown', reason: 'physical facts unavailable' })
  Object.assign(f.current.records.summary, { decisionSource: 'current', totalTaskReferences: 40 })
  f.current.windows.S.byState.unknown = 40
  const result = await f.feed.readForConsumption(identity)
  assert.ok(result.text.length <= 24000, 'total text chars=' + result.text.length)
  const view = facts(result.text)
  assert.equal(view.worktreeRelations, undefined)
  assert.equal(view.windows.T, undefined)
  assert.equal(view.windows.tickets, undefined)
  assert.equal(view.contextConclusions, undefined)
  assert.equal(view.references.T, 17)
  const categories = [view.records.workflows, view.records.taskReferences, view.windows.executions,
    view.nativeStops, view.nativeExecutions, view.capabilities, view.health]
  // Capability/health recovery uses existing current reads, never uncaptured history.
  const recorded = categories.filter(category => category !== view.capabilities && category !== view.health)
  for (const category of categories) {
    assert.ok(JSON.stringify(category).length <= 2000)
    assert.ok(category.shown > 0 && category.more)
  }
  for (const category of recorded) assert.equal(typeof category.query.query.kind, 'string')
  assert.equal(view.capabilities.query.tool, 'workflows_record')
  assert.equal(view.capabilities.query.query.kind, 'capability')
  assert.equal(view.health.query.tool, 'workflows_record')
  assert.equal(view.health.query.query.kind, 'health')
  assert.equal(view.health.counts.unknown, 1)
  assert.equal(view.health.total, 41)
  assert.equal(view.records.summary.pendingUserDecisionCount, 40)
  assert.equal(view.records.summary.totalTaskReferences, 40)
  assert.equal(view.windows.S.byState.unknown, 40)
  assert.equal(result.freshness, 'stale')
})

test('resolved decision text and legacy conclusions cannot supply or refresh a document question', async () => {
  const f = fixture()
  const resolved = decision('resolved-effective', false)
  resolved.value.question = 'obsolete-full-question-payload'
  resolved.value.options = [{ key: 'one', label: 'obsolete-option-payload' }]
  resolved.value.result = 'Use the agreed delivery criteria'
  f.current.records.decisions = [resolved]
  f.current.contextConclusions = [{ decisionId: 'resolved-effective', workflowId: 'previous-workflow',
    result: 'Use the agreed delivery criteria', sourceRevision: 7,
    source: { author: { kind: 'user', principalId: 'owner' }, references: ['user-answer'] } }]
  f.current.records.summary.decisionSource = 'current'
  const result = await f.feed.readForConsumption(identity)
  const view = facts(result.text)
  assert.equal(view.records.summary.pendingUserDecisionCount, 0)
  assert.equal(view.records.decisions, undefined)
  assert.equal(view.contextConclusions, undefined)
  assert.doesNotMatch(result.text, /Use the agreed delivery criteria|user-answer|obsolete-full-question-payload|obsolete-option-payload/)
  f.current.contextConclusions = []
  assert.equal((await f.feed.readForConsumption(identity)).text, null)
})

test('degraded snapshots retain current counts and unknown details but cannot be replayed as a fresh cache', async () => {
  const f = fixture()
  await f.feed.readForConsumption(identity)
  f.current.health = [{ scope: 'execution', status: 'unknown', reason: 'coverage unknown' }]
  const result = await f.feed.readForConsumption(identity)
  assert.equal(result.freshness, 'stale')
  assert.match(result.text, /coverage unknown/)
  assert.equal(f.feed.cachedText(identity), null)
  const next = await f.feed.readForConsumption(identity)
  assert.match(next.text, /coverage unknown/)
})

test('a changed current row outside shown details updates the bounded view; historical-only rows do not', async () => {
  const f = fixture()
  f.current.records.decisions = Array.from({ length: 30 }, (_, n) => decision(String(n).padStart(3, '0'), true))
  f.current.records.summary.decisionSource = 'current'
  const first = await f.feed.readForConsumption(identity)
  const summary = facts(first.text).records.summary
  assert.equal(summary.pendingUserDecisionCount, 30)
  assert.ok(summary.pendingSignature)
  const last = f.current.records.decisions[29]
  last.value.status = 'partial'
  last.value.result = { answer: 'first part', excluded: 'remaining scope' }
  const changed = await f.feed.readForConsumption(identity)
  assert.notEqual(changed.text, null)
  assert.equal(facts(changed.text).records.summary.pendingUserDecisionCount, 30)
  assert.notEqual(facts(changed.text).records.summary.pendingSignature, summary.pendingSignature)
  assert.doesNotMatch(changed.text, /first part|remaining scope/)
  f.current.records.businessRevision++
  f.current.records.decisions.push(decision('old-resolved-hidden', false))
  f.current.windows.revision++
  f.current.windows.S.byState.released++
  f.current.windows.executions.push({ executionId: 'ended-old-run', state: 'released', generation: 1 })
  assert.equal((await f.feed.readForConsumption(identity)).text, null)
})

test('historic binding changes do not create cleanup notices, record pointers or cache refreshes', async () => {
  const f = fixture()
  const value = { operationId: 'create-one', parentSessionId: 'parent', plannedChildSessionId: 'child', requestedCwd: '/trees/one',
    actualChildSessionId: 'child', actualCwd: '/trees/one', acceptance: 'accepted', outcome: 'confirmed',
    diagnostic: null, business: { state: 'discarded', notes: 'Still awaiting cleanup' } }
  f.current.worktreeBindings = [{ bindingId: 'one', revision: 3, value,
    author: { kind: 'agent', principalId: 'cleanup-author' }, source: 'agent', recordedAt: 10 }]
  f.current.worktreeObservations = [{ observationId: 'old-tree', created: true }]
  const result = await f.feed.readForConsumption(identity)
  const view = facts(result.text)
  assert.equal(view.worktreeRelations, undefined)
  assert.doesNotMatch(result.text, /Still awaiting cleanup|cleanup-author|requestedCwd|actualCwd|worktree-binding|old-tree/)
  f.current.worktreeBindings = []
  f.current.worktreeObservations = []
  assert.equal((await f.feed.readForConsumption(identity)).text, null)
  assert.equal(f.feed.cachedText(identity), result.text)
})

test('borrowed resource retirement is not physical cleanup and omits old closure/eligibility payload', async () => {
  const f = fixture()
  f.current.resources = [{ resourceId: 'borrowed-detached', ownerInstanceId: 'instrument', identity: { path: '/trees/borrowed', ownership: 'borrowed' },
    status: 'retired', business: { status: 'retained on disk' }, businessAuthorId: 'parent', references: [], diagnostic: null,
    entrancesClosed: true, nativeColdResumeClosed: true, retireRequest: { explanation: 'obsolete-disposal-gate' },
    actualCanRetire: { allowed: true, reasons: ['obsolete-eligibility'], facts: { exists: true, digest: 'physical', tracked: [], untracked: [], ignored: [] } } }]
  const result = await f.feed.readForConsumption(identity)
  assert.doesNotMatch(result.text, /borrowed-detached|retained on disk|"exists":true|physical/)
  assert.doesNotMatch(result.text, /obsolete-disposal-gate|obsolete-eligibility|actualCanRetire|nativeColdResumeClosed/)
})

test('oversized current categories keep pending totals, unknown health, locators and bounded readable details', async () => {
  const f = fixture()
  f.current.records.workflows = Array.from({ length: 100 }, (_, n) => ({ workflowId: 'flow-' + n,
    revision: 1, value: { title: 'Workflow ' + n + 'x'.repeat(60000), axes: [] }, history: [] }))
  f.current.records.taskReferences = f.current.records.workflows.map(({ workflowId }, n) =>
    ({ ...reference('ref-' + n, 'Locator ' + n + 'y'.repeat(60000)), workflowId }))
  f.current.records.decisions = Array.from({ length: 100 }, (_, n) => {
    const row = decision('pending-' + String(n).padStart(3, '0'), true)
    row.value.context = 'y'.repeat(60000)
    return row
  })
  Object.assign(f.current.records.summary, { decisionSource: 'current', totalTaskReferences: 100,
    pendingUserDecisionCount: 47, awaitingImplementationCount: 13 })
  f.current.health = [{ scope: 'execution', status: 'unknown', reason: 'restored state not yet observed' }]
  const result = await f.feed.readForConsumption(identity)
  assert.equal(result.reason, 'snapshot-health-degraded')
  assert.ok(result.text.length < 262144)
  const view = facts(result.text)
  assert.equal(view.records.summary.pendingUserDecisionCount, 100, 'derive the count from current questions, not session counters')
  assert.equal(view.records.summary.totalTaskReferences, 100)
  assert.equal(view.records.summary.awaitingImplementationCount, undefined)
  for (const key of ['workflows', 'taskReferences']) {
    const category = view.records[key]
    assert.ok(JSON.stringify(category).length <= 24000)
    assert.equal(category.total, 100)
    assert.ok(category.shown > 0 && category.shown < 100)
    assert.equal(category.more, true)
    assert.ok(category.query)
  }
  assert.match(result.text, /Locator 0/)
  assert.match(result.text, /"truncated":true/)
  assert.match(result.text, /restored state not yet observed/)
  assert.equal(f.feed.cachedText(identity), null)
})

test('only configured references are injected; T requires consent and never exposes occupancy', async () => {
  const { feed, current } = fixture()
  const { text } = await feed.readForConsumption(identity)
  assert.deepEqual(facts(text).references, { S: 2 })
  assert.match(text, /not permission or native limits/)
  assert.doesNotMatch(text, /workflows_window|workflows_worktree|workflows_decision|workflows_resource/)
  current.policy.windows.injectT = true
  const next = await feed.readForConsumption(identity)
  assert.deepEqual(facts(next.text).references, { T: 17, S: 2 })
  assert.equal(facts(next.text).windows.T, undefined)
  Object.assign(current.windows.T, { used: 17, available: 0 })
  assert.equal((await feed.readForConsumption(identity)).text, null)
})

test('unbound legacy pending, awaiting, held and released rows stay private while active execution facts remain', async () => {
  const f = fixture()
  f.current.policy.windows.injectT = true
  Object.assign(f.current.windows.T, { used: 1, available: 1 })
  f.current.records.decisions = [decision('old-pending', true), decision('old-awaiting', false, true), decision('old-resolved', false)]
  f.current.records.summary.pendingDecisionCount = 1
  f.current.records.summary.awaitingImplementationCount = 1
  f.current.windows.tickets = [{ workflowId: 'flow', localTicketId: 'released-ticket', generation: 1, held: false },
    { workflowId: 'flow', localTicketId: 'held-ticket', generation: 2, held: true }]
  f.current.windows.executions = [{ executionId: 'released-execution', state: 'released', generation: 1 },
    { executionId: 'unknown-execution', state: 'unknown', generation: 1 }]
  const result = await f.feed.readForConsumption(identity)
  const view = facts(result.text)
  assert.equal(view.records.summary.decisionSource, 'unbound')
  assert.equal(view.records.summary.pendingUserDecisionCount, null)
  assert.match(result.text, /unknown-execution/)
  assert.doesNotMatch(result.text, /old-pending|old-awaiting|old-resolved|held-ticket|released-ticket|released-execution/)
  assert.equal(result.freshness, 'current')
})
