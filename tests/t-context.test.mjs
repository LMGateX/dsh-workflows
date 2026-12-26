import assert from 'node:assert/strict'
import { test } from 'node:test'
import './fixtures/instrument-source.mjs'

const { InstrumentConsumption, projectDecisionSnapshotForCompaction } = await import('../src/controls/consumption.ts')
const { resolvePolicy } = await import('../src/controls/policy.ts')
const marker = 'Current runtime facts (null means unavailable/unknown, not zero):\n'
const parse = text => JSON.parse(text.split(marker)[1])
const identity = { principalId: 'agent:owner', sessionId: 'owner', ownerSessionId: 'owner', instrumentInstanceId: 'I' }
const lease = { workflowId: 'flow', localTicketId: 'private-held', held: true, generation: 9472 }
const policy = (workspace = 'A', verified = true, injectT = true) => resolvePolicy({
  revision: 2, extensionEnabled: true, defaults: { workspace: { enabled: true },
    windows: { enabled: true, ticketWindowSize: 17, runningSubagentLimit: 3 } },
  workspaceOverrides: { A: { windows: { injectT } } },
}, workspace, verified)

function snapshot(workspace = 'A') {
  const instance = { instrumentInstanceId: 'I', ownerSessionId: 'owner', controlWorkspaceId: workspace }
  const scope = { kind: 'coordinator' }
  return { sessionId: 'owner', instance, policy: policy(workspace), authorizationScope: scope,
    windows: { instance, scope, revision: 52, configurationRevision: 2, status: 'ready', reason: null,
      runtimeKnowledge: { known: true }, tickets: [{ ...lease }], executions: [],
      T: { used: 1, capacity: 17, available: 16, overcommitted: false, gap: 16, overage: 0 },
      S: { used: 2, capacity: 3, countKnown: true, byState: { running: 2 } } },
    windowReadAt: 1786611111000, records: { instance, scope, tickets: [], decisions: [], workflows: [], summary: { statusCounts: [] } },
    pendingRelease: [{ ...lease, label: 'private-terminal' }], ticketCloseout: [{ ...lease, runningCoverage: 'none', pendingDispatches: 0 }],
    resources: [], capabilities: [], health: [] }
}
const feed = current => new InstrumentConsumption({ readSnapshot: async () => current })
const assertNoT = text => {
  const facts = parse(text)
  assert.equal(facts.windows.T, undefined)
  assert.equal(facts.windows.tickets, undefined)
  assert.equal(facts.policy.windows?.ticketWindowSize, undefined)
  assert.equal(facts.team?.delivery, undefined)
  assert.doesNotMatch(text, /9472|private-held|private-terminal|pendingRelease|ticketCloseout|T pending release:|a held task is unlinked/i)
}

test('a workspace without T consent sees S but no T numbers, holds, derived notices or generations', async () => {
  const current = snapshot('B')
  const stream = feed(current)
  const first = await stream.readForConsumption(identity)
  assertNoT(first.text)
  assert.equal(parse(first.text).windows.S.used, 2)
  assert.equal(first.snapshot.windows.T.used, 1, 'the program read is untouched')
  current.windows.tickets[0].generation++
  current.pendingRelease[0].generation++
  const changed = await stream.readForConsumption(identity)
  assert.equal(changed.actionKey, first.actionKey)
  assert.equal(changed.text, null)
  current.team = { role: 'lead', used: 3, delivery: { review: 1, rows: [{ ...lease, activity: 'unlinked' }] } }
  const team = await stream.readForConsumption(identity)
  assertNoT(team.text)
  assert.equal(parse(team.text).team.used, 3)
  assert.equal(parse(team.text).windows.runningDiagnostic.count, 2)
})

test('the host T count, details and generation travel with provenance even in a facts-only append', async () => {
  const current = snapshot()
  const stream = feed(current)
  const result = await stream.readForConsumption(identity)
  const short = result.text.slice(result.guidance.length)
  const facts = parse(short)
  assert.equal(facts.windows.T.used, 1)
  assert.equal(facts.windows.T.capacity, 17)
  assert.equal(facts.windows.tickets.rows[0].generation, 9472)
  assert.equal(facts.ticketCloseout.rows[0].generation, 9472)
  assert.equal(facts.pendingRelease.rows[0].generation, 9472)
  assert.equal(facts.tSource.used, 'host window snapshot')
  assert.equal(facts.tSource.capacity, 'host window configuration')
  assert.equal(facts.tSource.revision, 52)
  assert.equal(facts.tSource.readAtMs, 1786611111000)
  assert.match(facts.tSource.warning, /non-authoritative.*not real-time.*may lag/i)
  assert.match(facts.tSource.warning, /lead.*latest delivery document.*matching checks.*host denials/i)
  assert.equal(stream.prepared(identity).text, result.text)
  current.windowReadAt++
  const observedAgain = await stream.readForConsumption(identity)
  assert.equal(observedAgain.actionKey, result.actionKey, 'read time alone is not an action')
  delete current.windowReadAt
  const noTime = await stream.readForConsumption(identity)
  assert.equal(parse(noTime.text ?? stream.cachedText(identity)).tSource.readAtMs, null)
})

test('delivery mapping supersedes host holds and carries all batch revisions, not read times, in action equality', async () => {
  const current = snapshot()
  current.deliveryMap = { used: 8, capacity: 17, sources: [
    { source: 'plans/A/delivery.md', batch: 'A', revision: 15, readAt: 1700011111000, status: 'current' },
    { source: 'plans/B/delivery.md', batch: 'B', revision: 21, readAt: 1700022222000, status: 'current' },
  ] }
  const stream = feed(current)
  const first = await stream.readForConsumption(identity)
  const facts = parse(first.text.slice(first.guidance.length))
  assert.deepEqual(facts.windows.T, { used: 8, capacity: 17 })
  assert.equal(facts.windows.S.used, 2)
  assert.equal(facts.tSource.used, 'delivery document mapping')
  assert.equal(facts.tSource.capacity, 'host window configuration')
  assert.match(first.guidance, /mapped T.*not host holds/i)
  assert.deepEqual(facts.tSource.sources, current.deliveryMap.sources)
  assert.match(facts.tSource.warning, /non-authoritative.*not real-time.*may lag/i)
  assert.doesNotMatch(first.text, /9472|private-held|private-terminal|pendingRelease|ticketCloseout|1786611111000/)
  current.deliveryMap.sources[1].readAt++
  assert.equal((await stream.readForConsumption(identity)).actionKey, first.actionKey)
  current.deliveryMap.sources[1].revision++
  assert.notEqual((await stream.readForConsumption(identity)).actionKey, first.actionKey)
})

test('unknown or incomplete coverage never borrows old host usage, empty totals or a bare capacity', async () => {
  const good = { source: 'batch/delivery.md', batch: 'A', status: 'current', revision: 5, readAt: 1200 }
  for (const map of [
    { sources: [good], used: null },
    { sources: [good, { ...good, status: 'stale', batch: 'B' }], used: 0 },
    { sources: [], used: 0 },
    { sources: [{ ...good, source: 'x'.repeat(8192) }], used: 2 },
  ]) {
    const current = snapshot()
    current.deliveryMap = { ...map, capacity: 17 }
    const result = await feed(current).readForConsumption(identity)
    assertNoT(result.text)
    assert.equal(parse(result.text).tSource.status, 'unknown')
    assert.doesNotMatch(result.text, /x{500}/)
  }
  const current = snapshot()
  current.health.push({ scope: 'windows', status: 'stale', reason: 'refresh-failed' })
  const result = await feed(current).readForConsumption(identity)
  assertNoT(result.text)
  assert.equal(parse(result.text).tSource.status, 'unknown')
  current.health = []
  current.windows.T.used = 0
  const inconsistent = await feed(current).readForConsumption(identity)
  assertNoT(inconsistent.text)
  assert.equal(parse(inconsistent.text).tSource.status, 'unknown')
})

test('compaction drops host and mapped T from full or short owned snapshots, including legacy messages', async () => {
  const current = snapshot()
  current.team = { role: 'lead', used: 4, delivery: { review: 1, rows: [{ ...lease, activity: 'unlinked' }] } }
  const first = await feed(current).readForConsumption(identity)
  const legacy = parse(first.text)
  delete legacy.tSource
  current.deliveryMap = { used: 8, capacity: 17, sources: [
    { source: 'sensitive/delivery.md', batch: 'A', revision: 8, readAt: 1000, status: 'current' },
  ] }
  const mapped = await feed(current).readForConsumption(identity)
  for (const text of [first.text, first.text.slice(first.guidance.length), marker + JSON.stringify(legacy), mapped.text]) {
    const projected = projectDecisionSnapshotForCompaction(text)
    assert.equal(typeof projected, 'string')
    assertNoT(projected)
    assert.equal(parse(projected).team.used, 4)
    assert.equal(parse(projected).windows.runningDiagnostic.count, 2)
    assert.doesNotMatch(projected, /sensitive|tSource|host window snapshot/)
    assert.equal(projectDecisionSnapshotForCompaction(projected), undefined)
  }
  assert.match(first.text, /private-held/, 'never rewrite the original record')
})

test('re-authorization, session switches and recovery replace old T; a child never receives the owner total', async () => {
  const current = snapshot()
  const stream = feed(current)
  assert.equal(parse((await stream.readForConsumption(identity)).text).windows.T.used, 1)
  assert.equal(stream.prepared({ ...identity, principalId: 'agent:other', sessionId: 'other' }), null)
  Object.assign(current, snapshot('B'))
  assertNoT((await stream.readForConsumption(identity)).text)
  assertNoT(stream.cachedText(identity))
  Object.assign(current, snapshot())
  current.policy = policy('A', false)
  assertNoT((await stream.readForConsumption(identity)).text)
  current.policy = policy('A', true, false)
  await stream.readForConsumption(identity)
  assertNoT(stream.cachedText(identity))
  current.policy = policy()
  current.windows.tickets[0].generation = 9480
  current.windows.revision++
  current.windowReadAt += 50000
  current.ticketCloseout = []
  current.pendingRelease = []
  const restored = await stream.readForConsumption(identity)
  assert.equal(parse(restored.text).windows.tickets.rows[0].generation, 9480)
  assert.doesNotMatch(restored.text, /9472/)
  const assigned = { kind: 'assigned', workflowId: 'f', ticketIds: ['own'] }
  current.records.scope = current.windows.scope = current.authorizationScope = assigned
  assertNoT((await stream.readForConsumption(identity)).text)
  current.sessionId = 'child'
  const child = await stream.readForConsumption({ ...identity, principalId: 'agent:child', sessionId: 'child' })
  assert.doesNotMatch(child.text, /9480|private-held|ticketWindowSize|tSource/)
  assert.equal(stream.cachedText(identity).includes('private-held'), false)
})
