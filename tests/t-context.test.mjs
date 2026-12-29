import assert from 'node:assert/strict'
import { test } from 'node:test'
import './fixtures/instrument-source.mjs'

const { InstrumentConsumption } = await import('../src/controls/consumption.ts')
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
  assert.equal(facts.policy, undefined)
  assert.equal(facts.team?.delivery, undefined)
  assert.doesNotMatch(text, /9472|private-held|private-terminal|pendingRelease|ticketCloseout|T pending release:|a held task is unlinked/i)
}

test('a workspace without T consent sees S but no T numbers, holds, derived notices or generations', async () => {
  const current = snapshot('B')
  const stream = feed(current)
  const first = await stream.readForConsumption(identity)
  assertNoT(first.text)
  assert.deepEqual(parse(first.text).references, { S: 3 })
  assert.equal(parse(first.text).windows.S.used, 2)
  assert.equal(first.snapshot.windows.T.used, 1, 'the program read is untouched')
  current.windows.tickets[0].generation++
  current.pendingRelease[0].generation++
  const changed = await stream.readForConsumption(identity)
  assert.equal(changed.actionKey, first.actionKey)
  assert.equal(changed.text, null)
  current.team = { role: 'lead', used: 3 }
  const team = await stream.readForConsumption(identity)
  assert.equal(team.text, null)
  assert.equal(stream.prepared(identity), null)
})

test('only the opted-in configuration reaches the owner; delivery changes never refresh the model', async () => {
  const current = snapshot()
  const stream = feed(current)
  const first = await stream.readForConsumption(identity)
  for (const text of [first.text, first.text.slice(first.guidance.length)]) {
    assertNoT(text)
    assert.deepEqual(parse(text).references, { T: 17, S: 3 })
    assert.equal(parse(text).windows.S.used, 2)
  }
  assert.match(first.guidance, /reference.*not.*permission/i)
  assert.equal(stream.prepared(identity).text, first.text)
  current.deliveryMap = { used: 8, capacity: 17, sources: [{ source: 'sensitive/delivery.md', revision: 1 }] }
  current.windows.T.used++
  current.windows.revision++
  current.windowReadAt++
  for (const status of ['current', 'unknown', 'stale']) {
    Object.assign(current.deliveryMap.sources[0], { status, revision: 3 })
    const next = await stream.readForConsumption(identity)
    assert.equal(next.text, null)
    assert.equal(next.actionKey, first.actionKey)
    assert.doesNotMatch(next.actionKey, /sensitive|private-held|9472/)
  }
})

test('only numeric references change when tuning or clearing configuration, not the guidance or action key', async () => {
  const current = snapshot()
  const stream = feed(current)
  const first = await stream.readForConsumption(identity)
  for (const [T, S] of [[27, 9], [null, null]]) {
    current.policy = { ...current.policy, windows: { ticketWindowSize: T, runningSubagentLimit: S, injectT: true } }
    Object.assign(current.windows.S, { capacity: S, available: S === null ? null : S - 2 })
    const next = await stream.readForConsumption(identity)
    assert.deepEqual(parse(next.text).references, { T, S })
    assert.equal(next.actionKey, first.actionKey)
    assert.equal(next.guidance, first.guidance)
    assert.equal((await stream.readForConsumption(identity)).text, null)
  }
  current.windows.S.used++
  assert.notEqual((await stream.readForConsumption(identity)).actionKey, first.actionKey)
})

test('re-authorization, session switches and recovery replace old T; a child never receives the owner total', async () => {
  const current = snapshot()
  const stream = feed(current)
  assert.equal(parse((await stream.readForConsumption(identity)).text).references.T, 17)
  assert.equal(stream.prepared({ ...identity, principalId: 'agent:other', sessionId: 'other' }), null)
  Object.assign(current, snapshot('B'))
  assertNoT((await stream.readForConsumption(identity)).text)
  assertNoT(stream.cachedText(identity))
  assert.equal(parse(stream.cachedText(identity)).references.T, undefined)
  Object.assign(current, snapshot())
  current.policy = policy('A', false)
  assert.equal((await stream.readForConsumption(identity)).text, null)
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
  assert.equal(parse(restored.text).references.T, 17)
  assert.doesNotMatch(restored.text, /9472/)
  const assigned = { kind: 'assigned', workflowId: 'f', ticketIds: ['own'] }
  current.records.scope = current.windows.scope = current.authorizationScope = assigned
  assert.equal((await stream.readForConsumption(identity)).text, null)
  current.sessionId = 'child'
  const child = await stream.readForConsumption({ ...identity, principalId: 'agent:child', sessionId: 'child' })
  assert.equal(child.text, null)
  assert.equal(stream.prepared(identity), null)
})
