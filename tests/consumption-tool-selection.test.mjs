import assert from 'node:assert/strict'
import { test } from 'node:test'
import './fixtures/instrument-source.mjs'

const { InstrumentConsumption } = await import('../src/controls/consumption.ts')
const { resolvePolicy } = await import('../src/controls/policy.ts')
const identity = { principalId: 'agent:root', sessionId: 'root', ownerSessionId: 'root', instrumentInstanceId: 'I' }
const instance = { instrumentInstanceId: 'I', ownerSessionId: 'root', controlWorkspaceId: 'W' }
const policy = tools => resolvePolicy({ revision: 9, extensionEnabled: true, defaults: {}, workspaceOverrides: {
  W: { workspace: { enabled: true }, tools, windows: { enabled: true, ticketWindowSize: 2, runningSubagentLimit: 3, injectT: true } },
} }, 'W', true)
const marker = 'Current runtime facts (null means unavailable/unknown, not zero):\n'
const facts = text => JSON.parse(text.split(marker)[1])
const retired = ['assign', 'delegate', 'history', 'controls', 'audit', 'team']
function fixture() {
  const scope = { kind: 'coordinator' }
  const current = { sessionId: 'root', instance, policy: policy({}), delegateRegistered: true,
    records: { instance, scope, workflows: [], tickets: [], taskReferences: [], decisions: [],
      capabilities: { taskReferences: true }, summary: { decisionSource: 'current', statusCounts: [] } },
    windows: { instance, scope, status: 'ready', runtimeKnowledge: { known: true },
      tickets: [{ workflowId: 'flow', localTicketId: 'A', generation: 4, held: true }], executions: [],
      T: { used: 1 }, S: { used: 1, countKnown: true, byState: { running: 1 } } },
    pendingRelease: [{ workflowId: 'flow', localTicketId: 'A', generation: 4, label: 'Ready' }],
    nativeExecutions: [{ sessionId: 'worker', parentSessionId: 'root', lane: null, state: 'running', activity: 'running', outcome: null }],
    worktreeObservations: [{ observationId: 'tree', revision: 7, value: { path: '/retained', business: { state: 'open' }, check: { state: 'unknown', facts: null } } }],
    resources: [], capabilities: [], health: [],
  }
  const feed = new InstrumentConsumption({ readSnapshot: async () => current })
  return { current, read: tools => { current.policy = policy(tools); return feed.readForConsumption(identity) } }
}

test('saved switches for retired tools cannot add hints, permissions or action changes', async () => {
  const { read, current } = fixture()
  const initial = await read({})
  assert.equal(facts(initial.text).windows.S.used, 1)
  assert.doesNotMatch(initial.text, /workflows_|pendingRelease|worktreeObservations|query|locator|policy|delegateRegistered|worker/)
  for (const key of retired) {
    for (const enabled of [false, true]) {
      const next = await read({ [key]: enabled })
      assert.equal(next.text, null)
      assert.equal(next.actionKey, initial.actionKey)
    }
  }
  current.nativeStops = [{ itemId: 'worker:2', sessionId: 'worker', turn: 2, outcome: 'interrupted', diagnostic: null }]
  const changed = await read(Object.fromEntries(retired.map(key => [key, false])))
  assert.notEqual(changed.actionKey, initial.actionKey)
  assert.equal(facts(changed.text).nativeStops.rows[0].outcome, 'interrupted')
})

test('a retained Team report cannot grant access or survive an ordinary mode switch', async () => {
  const { read, current } = fixture()
  for (const role of ['lead', 'direct', 'other']) {
    current.team = { role, used: 2, delivery: { rows: [{ report: { value: { state: 'progress', summary: 'Private' } } }] } }
    for (const team of [false, true]) assert.equal((await read({ team })).text, null)
  }
  delete current.team
  const ordinary = await read({ team: true })
  assert.equal(ordinary.freshness, 'current')
  assert.doesNotMatch(ordinary.text, /Team|Private|dispatch|workflows_|runningDiagnostic/)
})

test('observation denial cannot be bypassed by a retained decisions-only switch', async () => {
  const { read } = fixture()
  const first = await read({})
  for (const record of [false, 'decisions']) {
    assert.deepEqual(await read({ record }), { text: null, freshness: 'unavailable' })
    assert.equal((await read({ record: true })).text, first.text)
  }
})
