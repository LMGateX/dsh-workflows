import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mountedFixture, operator, caller, policy, signal } from './fixtures/runtime-host.mjs'
import { createTestSession } from './fixtures/session-sdk.mjs'

const { InstrumentConsumption } = await import('../src/controls/consumption.ts')
const identity = { principalId: 'agent:root', sessionId: 'root', instrumentInstanceId: 'I', ownerSessionId: 'root' }
const instance = { instrumentInstanceId: 'I', ownerSessionId: 'root', controlWorkspaceId: 'W' }
const factsMarker = 'Current runtime facts (null means unavailable/unknown, not zero):\n'
function snapshot() {
  return { sessionId: 'root', instance, policy: { configurationRevision: 1, controlWorkspaceId: 'W', extensionEnabled: true,
    workspaceEnabled: true, workspaceVerified: true, pendingDecisions: { interactionMode: 'native-question' }, sources: {},
    features: Object.fromEntries(['binding', 'lifecycle', 'windows', 'ticketProgress', 'pendingDecisions'].map(key => [key, { requested: true, status: 'configured', reason: null }])),
    collaborationEnabled: true, tools: { record: true, window: true }, windows: { ticketWindowSize: 2, runningSubagentLimit: 2, injectT: true } }, records: null,
    windows: { instance, scope: { kind: 'coordinator' }, runtimeKnowledge: { known: true },
      S: { used: 0, byState: {}, countKnown: true }, executions: [] },
    capabilities: [], health: [] }
}
function consumption() {
  let current = snapshot()
  const feed = new InstrumentConsumption({ readSnapshot: async () => current })
  return { feed, get current() { return current }, set current(value) { current = value }, read: () => feed.readForConsumption(identity) }
}

test('retired release notices and leases neither surface nor trigger a duplicate snapshot', async () => {
  const f = consumption()
  const empty = await f.read()
  assert.equal(empty.freshness, 'current')
  const facts = JSON.parse(empty.text.split(factsMarker)[1])
  assert.deepEqual(facts.references, { T: 2, S: 2 })
  assert.equal('T' in facts.windows, false)
  assert.equal('tickets' in facts.windows, false)
  assert.equal('pendingRelease' in facts, false)
  const retired = { workflowId: 'flow', localTicketId: 'archived-only', generation: 1, held: true }
  f.current = { ...f.current, pendingRelease: [retired], windows: { ...f.current.windows, tickets: [retired], T: { used: 1 } } }
  const stale = await f.read()
  assert.equal(stale.text, null)
  assert.equal(stale.actionKey, empty.actionKey)
  assert.doesNotMatch(f.feed.cachedText(identity), /pendingRelease|workflows_window|archived-only/)
  f.current = snapshot()
  assert.equal((await f.read()).text, null)
})

const noticesMarker = 'Current runtime notices:\n'
const nativeExecution = (sessionId, outcome) => ({ executionId: sessionId, sessionId, parentSessionId: 'root', instrumentInstanceId: 'I',
  provider: 'spawn', runId: 'run-1', headerCwd: '/fixture', state: 'ended', outcome, observed: 'subagent/end',
  startedAt: 1, endedAt: 2, recordedAt: 2, activity: 'idle', lane: null })

test('ordinary native changes retain the complete policy guidance prefix before notices and final facts JSON', async () => {
  const f = consumption()
  const first = await f.read()
  assert.ok(first.text.includes(noticesMarker), 'the policy guidance and current notices have a discoverable partition')
  const prefix = first.text.split(noticesMarker)[0]
  assert.match(prefix, /S is the host live run status/)
  assert.doesNotMatch(prefix, /T counts|workflows_window/)
  for (const row of [nativeExecution('child-A', 'aborted'), nativeExecution('child-B', 'error')]) {
    f.current = { ...f.current, nativeExecutions: [row] }
    const result = await f.read()
    assert.equal(result.text.split(noticesMarker)[0], prefix)
    const tail = result.text.split(noticesMarker)[1]
    assert.doesNotMatch(tail, /Native-observed executions:/) // facts are not repeated as notices
    assert.doesNotMatch(tail, /T pending release:|pendingRelease/)
    assert.equal(JSON.parse(result.text.split(factsMarker)[1]).nativeExecutions.rows[0].sessionId, row.sessionId)
    assert.ok(tail.startsWith(factsMarker))
    assert.ok(result.text.length <= 24000)
  }
  f.current = { ...f.current, nativeExecutions: [] }
  const cleared = await f.read()
  assert.equal(cleared.text.split(noticesMarker)[0], prefix)
  assert.doesNotMatch(cleared.text, /Native-observed executions:|T pending release:/)
})

const { RefreshGate } = await import('../src/controls/refresh-gate.ts')

test('default TTL observes monotonic elapsed independently of epoch wall jumps', t => {
  let elapsed = 1000, wall = 1_000_000
  t.mock.method(performance, 'now', () => elapsed)
  t.mock.method(Date, 'now', () => wall)
  const gate = new RefreshGate(2000)
  gate.record('root', undefined, 'I')
  wall += 1_000_000
  assert.equal(gate.shouldRefresh('root', 'I'), false, 'a wall jump is not elapsed time')
  wall -= 2_000_000
  elapsed += 1999
  assert.equal(gate.shouldRefresh('root', 'I'), false)
  elapsed++
  assert.equal(gate.shouldRefresh('root', 'I'), true, 'wall rollback cannot extend TTL')
  gate.record('root', undefined, 'I')
  const cut = gate.epoch('I')
  gate.touch('I')
  gate.record('root', cut, 'I')
  assert.equal(gate.shouldRefresh('root', 'I'), true, 'elapsed clocks do not certify a concurrent mutation')
})

function orderedRecords(workflows) {
  return { instance, revision: 1, businessRevision: 1, viewerRevision: 0, scope: { kind: 'coordinator' },
    workflows, tickets: [], decisions: [], summary: { countingScope: 'instance', totalTickets: 0, statusCounts: [],
      pendingDecisionCount: 0, pendingUserDecisionCount: 0, pendingForPrincipalCount: 0, awaitingImplementationCount: 0 } }
}

test('retired workflow ordering requires no key reads and does not invalidate current facts', async t => {
  const counts = []
  for (const n of [32, 128, 512]) {
    let keyReads = 0
    // Reversible permutation keeps all IDs distinct but prevents a pre-sorted TimSort fast path.
    const rows = Array.from({ length: n }, (_, index) => {
      const number = (index * 13) % n
      const row = { workflowId: String(number).padStart(4, '0'), revision: 1,
        value: { title: 'Group', axes: [] }, provenance: { author: caller('root'), references: [], recordedAt: 1 } }
      return new Proxy(row, { get(target, property, receiver) {
        if (property === 'workflowId') keyReads++
        return Reflect.get(target, property, receiver)
      } })
    })
    const f = consumption()
    f.current = { ...f.current, records: orderedRecords(rows) }
    const first = await f.read()
    assert.equal(JSON.parse(first.text.split(factsMarker)[1]).records.workflows, undefined)
    counts.push({ n, keyReads, textChars: first.text.length, textBytes: Buffer.byteLength(first.text) })
    t.diagnostic(JSON.stringify(counts.at(-1)))
    rows.at(-1).value.title = 'Updated beyond shown rows'
    const changed = await f.read()
    assert.equal(changed.text, null)
    assert.equal(changed.actionKey, first.actionKey)
  }
  for (const { keyReads } of counts) assert.equal(keyReads, 0)
})

test('mounted preStep keeps native input, single-step delivery and compaction recovery with the partitioned snapshot', async t => {
  const { loadSDK } = await import('./fixtures/runtime-host.mjs')
  const { createUserMessage } = await loadSDK('@deepseek-ai/dsh-llm')
  const f = await mountedFixture(t, { futureNativeActivityKnown: true })
  f.root.session = createTestSession(f.root.id, [], f.root.session.header)
  await f.runtime.savePolicy(operator, policy(), 0, signal())
  const native = createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'Keep native business input.' }] })
  const propose = step => f.ctx.waterfall('agent/pre-step', { agent: f.root, messages: [native], turn: 1, step, signal: signal() },
    async () => ({ kind: 'enter', messages: [native] }))
  const snapshots = request => request.messages.filter(message => message.source.kind === 'workflows-controls')
  const first = await propose(1)
  assert.equal(first.messages[0], native)
  const owned = snapshots(first)
  assert.equal(owned.length, 1)
  const text = owned[0].content[0].text
  assert.match(text.split(noticesMarker)[0], /S is the host live run status/)
  assert.ok(text.indexOf(noticesMarker) > 0)
  assert.equal(JSON.parse(text.split(factsMarker)[1]).windows.S.used, 0)
  assert.equal(snapshots(await propose(1)).length, 0, 'an uncommitted candidate is still capped within its admitted step')
  const appended = f.root.session.append('user/message', owned[0], { surfaceOp: 'append' })
  assert.equal(snapshots(await propose(2)).length, 0, 'actual visibility proves an unchanged full baseline')
  f.root.session.append('user/message', createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'Compacted unrelated conversation.' }] }),
    { surfaceOp: { op: 'replace', startSeq: appended.seq, endSeq: appended.seq }, sourceEventSeqs: [appended.seq] })
  const recovered = await propose(3)
  assert.equal(recovered.messages[0], native)
  assert.equal(snapshots(recovered).length, 1)
  assert.equal(snapshots(recovered)[0].content[0].text, text, 'recover the complete guidance and facts, not a tail-only delta')
})

test('a new effective scope cannot replay a former scope cache after a failed read', async () => {
  const wide = { ...identity, scopeFingerprint: 'assigned:A,B' }
  const narrow = { ...identity, scopeFingerprint: 'assigned:A' }
  let fail = false, observedIdentity
  const current = snapshot()
  current.nativeStops = [{ itemId: 'SCOPE_B_PRIVATE_BODY', sessionId: 'child', outcome: 'error', turn: 1 }]
  const feed = new InstrumentConsumption({ readSnapshot: async who => { observedIdentity = who; if (fail) throw new Error('scope read denied'); return current } })
  const first = await feed.readForConsumption(wide)
  assert.match(first.text, /SCOPE_B_PRIVATE_BODY/)
  fail = true
  assert.equal(feed.prepared(narrow), null)
  assert.equal(feed.cachedText(narrow), null)
  assert.equal(feed.degraded(narrow, 'read-denied'), null)
  const failed = await feed.readForConsumption(narrow)
  assert.equal(failed.freshness, 'unavailable')
  assert.equal(failed.reason, 'snapshot-read-failed')
  assert.doesNotMatch(failed.text, /SCOPE_B_PRIVATE_BODY/)
  assert.equal(observedIdentity.scopeFingerprint, narrow.scopeFingerprint)
  assert.match(feed.cachedText(wide), /SCOPE_B_PRIVATE_BODY/)
  const sameScopeFailure = await feed.readForConsumption(wide)
  assert.equal(sameScopeFailure.freshness, 'stale')
  assert.match(sameScopeFailure.text, /^Instrument state stale: snapshot-read-failed/)
  assert.doesNotMatch(sameScopeFailure.text, /SCOPE_B_PRIVATE_BODY/)
  assert.equal(feed.cachedText(wide), null)
})

test('scope cache tokens are bounded opaque values and invalid tokens fail before reading', async () => {
  let reads = 0, received
  const feed = new InstrumentConsumption({ readSnapshot: async who => { reads++; received = who; return snapshot() } })
  for (const scopeFingerprint of [null, 0, false, {}, [], '', ' ', 'a\0b', 'x'.repeat(1025)]) {
    await assert.rejects(feed.readForConsumption({ ...identity, scopeFingerprint }), TypeError)
    assert.throws(() => feed.prepared({ ...identity, scopeFingerprint }), TypeError)
  }
  assert.equal(reads, 0)
  const opaque = { ...identity, scopeFingerprint: ' scope ' }
  await feed.readForConsumption(opaque)
  assert.equal(received.scopeFingerprint, ' scope ', 'do not normalize an authenticated opaque token')
  assert.equal(feed.prepared({ ...identity, scopeFingerprint: 'scope' }), null)
  assert.equal((await feed.readForConsumption({ ...identity, scopeFingerprint: 'x'.repeat(1024) })).freshness, 'current')
})

test('scope-partitioned reads still wait for the same instance durability frontier', async () => {
  const commit = Promise.withResolvers()
  let port, reads = 0
  const feed = new InstrumentConsumption({ bindProgram(value) { port = value }, readSnapshot: async () => { reads++; return snapshot() } })
  port.trackCommit('I', commit.promise)
  const wide = feed.readForConsumption({ ...identity, scopeFingerprint: 'wide' })
  const narrow = feed.readForConsumption({ ...identity, scopeFingerprint: 'narrow' })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(reads, 0, 'partitioning cached text must not partition durable commit tracking')
  commit.resolve()
  const results = await Promise.all([wide, narrow])
  assert.equal(reads, 2)
  assert.deepEqual(results.map(result => result.freshness), ['current', 'current'])
})

function referenceRecords(rows) {
  const records = orderedRecords([])
  return { ...records, capabilities: { taskReferences: true, storageVersions: [1, 2, 3] }, taskReferences: rows,
    summary: { ...records.summary, totalTaskReferences: rows.length } }
}
function referenceRow(index) {
  return { workflowId: 'flow', localTicketId: 'R' + String(index).padStart(3, '0'), revision: index + 1,
    value: { source: { kind: 'external', instance: 'tracker', project: 'project-A', taskId: String(index) },
      label: 'Authored long label '.repeat(200), locator: 'https://tracker.example/' + 'segment/'.repeat(200) + index },
    provenance: { author: caller('root'), recordedAt: 1234, references: ['message:source'] } }
}

test('long historical references never generate locators or delivery changes', async () => {
  const f = consumption()
  const rows = Array.from({ length: 40 }, (_, n) => referenceRow(n))
  f.current.records = referenceRecords(rows)
  const initial = await f.read()
  assert.doesNotMatch(initial.text, /Authored long|tracker|locator|taskReferences|workflows_/)
  rows.at(-1).value.label += 'edited'
  assert.equal((await f.read()).text, null)
  for (const refs of [[], undefined]) {
    f.current.records.taskReferences = refs
    assert.equal((await f.read()).actionKey, initial.actionKey)
  }
})

test('reference and legacy categories share the existing snapshot budget without hiding unknown counts', async () => {
  const f = consumption(), large = 'Long authored report '.repeat(2000)
  const records = referenceRecords(Array.from({ length: 40 }, (_, n) => referenceRow(n)))
  const windows = { instance, configurationRevision: 1, status: 'reconciling', reason: null, scope: { kind: 'coordinator' },
    runtimeKnowledge: { known: false, reason: 'unavailable', runtimeId: null }, T: { used: 40, capacity: null },
    S: { used: null, capacity: null, byState: { unknown: 40 } }, tickets: [], executions: [] }
  const resources = [], capabilities = [], health = [], worktreeBindings = [], contextConclusions = []
  for (let n = 0; n < 40; n++) {
    const id = String(n).padStart(3, '0')
    records.workflows.push({ workflowId: id, revision: 1, history: [], value: { title: id, axes: [{ axisKey: 'custom', label: large, counting: 'exclusive', statuses: [] }] } })
    records.tickets.push({ workflowId: id, localTicketId: id, revision: 1, history: [], value: { title: id, statuses: { custom: ['partial'] }, summary: large } })
    records.decisions.push({ workflowId: id, decisionId: id, revision: 1, history: [], value: { question: id, status: 'open', context: large, pending: true, awaitingImplementation: true } })
    records.summary.statusCounts.push({ workflowId: id, axisKey: 'custom', label: large, counting: 'exclusive', statuses: [], unreported: 0 })
    windows.tickets.push({ workflowId: id, localTicketId: id, held: true, generation: 1 })
    windows.executions.push({ executionId: id, generation: 1, state: 'unknown', workflowId: id, localTicketId: id })
    resources.push({ resourceId: id, ownerInstanceId: 'I', identity: { path: '/tree/' + id, ownership: 'borrowed' }, status: 'retained', business: { status: large }, references: [], diagnostic: null, actualCanRetire: { facts: null } })
    capabilities.push({ key: id, status: 'unsupported', reason: large })
    health.push({ scope: id, status: 'ready', reason: large })
    worktreeBindings.push({ bindingId: id, revision: 1, value: { requestedCwd: '/tree/' + id, actualChildSessionId: 'child-' + id, business: { state: 'discarded', notes: large } }, source: 'agent', author: caller('root'), recordedAt: 1, cleanupDue: n === 0 })
    contextConclusions.push({ workflowId: id, decisionId: id, result: large, sourceRevision: 1, source: { author: 'owner' } })
  }
  health.push({ scope: 'windows', status: 'unknown', reason: 'source unavailable' })
  records.summary.totalTickets = 40
  records.summary.pendingDecisionCount = 40
  records.summary.awaitingImplementationCount = 40
  f.current = { ...f.current, records, windows, resources, capabilities, health, worktreeBindings, contextConclusions }
  const result = await f.read()
  assert.ok(result.text.length <= 24000, 'all categories including references: ' + result.text.length)
  const facts = JSON.parse(result.text.split(factsMarker)[1])
  assert.equal(facts.records.taskReferences, undefined)
  assert.equal('tickets' in facts.records, false)
  assert.equal(facts.records.summary.totalTaskReferences, undefined)
  assert.equal('totalTickets' in facts.records.summary, false)
  assert.equal('awaitingImplementationCount' in facts.records.summary, false)
  assert.equal(facts.records.summary.pendingUserDecisionCount, null)
  assert.equal(facts.windows.executions, undefined)
  assert.equal(facts.references.T, 2)
  assert.equal('T' in facts.windows, false)
  assert.equal('tickets' in facts.windows, false)
  assert.equal(facts.windows.S.used, null)
  assert.deepEqual(facts.health, [{ scope: 'windows', status: 'unknown' }])
  for (const key of ['worktreeRelations', 'resources', 'contextConclusions']) assert.equal(key in facts, false)
  assert.doesNotMatch(result.text, /Long authored|Authored long|workflows_|source unavailable/)
})
