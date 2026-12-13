import assert from 'node:assert/strict'
import { test } from 'node:test'
import './fixtures/instrument-source.mjs'

const { InstrumentConsumption } = await import('../src/controls/consumption.ts')
const { resolvePolicy } = await import('../src/controls/policy.ts')
const identity = { principalId: 'agent:root', sessionId: 'root', ownerSessionId: 'root', instrumentInstanceId: 'I' }
const instance = { instrumentInstanceId: 'I', ownerSessionId: 'root', controlWorkspaceId: 'W' }
const policy = tools => resolvePolicy({ revision: 9, extensionEnabled: true, defaults: {}, workspaceOverrides: {
  W: { workspace: { enabled: true }, tools, windows: { enabled: true, ticketWindowSize: 2, runningSubagentLimit: 3 } },
} }, 'W', true)
const marker = 'Current runtime facts (null means unavailable/unknown, not zero):\n'
const facts = text => JSON.parse(text.split(marker)[1])
const optional = ['window', 'assign', 'worktree', 'delegate', 'history']
function fixture() {
  const scope = { kind: 'coordinator' }
  const current = { sessionId: 'root', instance, policy: policy({}), delegateRegistered: true,
    records: { instance, scope, workflows: [], tickets: [], taskReferences: [], decisions: [],
      capabilities: { taskReferences: true }, summary: { statusCounts: [] } },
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

test('Team tool selection changes link guidance, not native leadership, closeout or linked-action semantics', async () => {
  const { current, read } = fixture()
  const row = { workflowId: 'flow', localTicketId: 'A', generation: 4, taskId: 'task-a', ownerId: 'worker',
    activity: 'owner-running', report: null }
  current.team = { role: 'lead', used: 1, delivery: { owners: 1, review: 0, waiting: 0, candidates: 0, rows: [row], omitted: 0 } }
  current.ticketCloseout = [{ workflowId: 'flow', localTicketId: 'A', generation: 4, runningCoverage: 'running', pendingDispatches: 0 }]
  current.records.capabilities.taskReferenceProgress = true
  const lead = await read({})
  assert.match(lead.text, /mattpocock_team link/)
  assert.match(lead.text, /both the shared task and the first message.*whole ticket/i)
  assert.doesNotMatch(lead.text, /Root closeout:|mattpocock_delegate|mattpocock_assign/)
  const noLink = await read({ team: false })
  assert.notEqual(noLink.actionKey, lead.actionKey)
  assert.doesNotMatch(noLink.text, /mattpocock_team/)
  assert.match(noLink.text, /Team Lead:/)
  assert.match(noLink.text, /mattpocock_window release/)
  const off = { team: false, window: false, history: false, worktree: false, assign: false, delegate: false }
  const records = await read(off)
  assert.doesNotMatch(records.text, /mattpocock_(?!record)|explicitly release T/)
  assert.match(records.text, /mattpocock_record set-task-progress/)
  assert.match(records.text, /verify integration and acceptance first/)
  const view = facts(records.text)
  assert.equal(view.team.delivery.rows[0].taskId, 'task-a')
  assert.equal(view.ticketCloseout.rows[0].generation, 4)
  assert.equal(view.windows.runningDiagnostic.count, 1)
  row.activity = 'helper-running'
  current.team.used++
  current.ticketCloseout[0].runningCoverage = 'unknown'
  assert.equal((await read(off)).actionKey, records.actionKey, 'routine linked helper changes need no new Lead message')
  row.activity = 'no-visible-run'
  const review = await read(off)
  assert.notEqual(review.actionKey, records.actionKey)
  assert.match(review.text, /Team review:/)
  delete current.team
  const ordinary = await read({})
  assert.match(ordinary.text, /Root closeout:/)
  assert.doesNotMatch(ordinary.text, /mattpocock_team/)
  assert.equal((await read({ team: false })).actionKey, ordinary.actionKey)
})

test('record remains a valid current lookup when all other guidance tools are off; preserve facts and obligations', async () => {
  const { read } = fixture()
  const off = Object.fromEntries(optional.map(key => [key, false]))
  const { text, freshness } = await read(off)
  assert.equal(freshness, 'current')
  assert.doesNotMatch(text, /mattpocock_(?!record)|update-observation|T reserve\/reacquire/)
  assert.match(text, /T pending release: review pendingRelease/)
  const data = facts(text)
  assert.equal(data.pendingRelease.rows[0].generation, 4)
  assert.equal(data.windows.tickets.rows[0].held, true)
  assert.equal(data.worktreeObservations.rows[0].path, '/retained')
  assert.equal(data.nativeExecutions.rows[0].activity, 'running')
  assert.equal(data.nativeExecutions.historyQuery, undefined)
  for (const page of [data.windows.tickets, data.worktreeObservations, data.nativeExecutions, data.pendingRelease]) {
    assert.equal(page.query.tool, 'mattpocock_record')
  }
})

test('each change to an actionable guidance tool updates the owner action key and only the applicable instructions', async () => {
  const { read } = fixture()
  const full = await read({})
  assert.equal(facts(full.text).nativeExecutions.historyQuery.tool, 'mattpocock_history')
  for (const name of optional) {
    const selected = { [name]: false }
    const changed = await read(selected)
    assert.notEqual(changed.actionKey, full.actionKey, name)
    for (const key of optional) assert.equal(changed.text.includes('mattpocock_' + key), name !== key, name + ' vs ' + key)
    if (name === 'worktree') assert.doesNotMatch(changed.text, /reconcile|update-observation/)
    const repeated = await read(selected)
    assert.equal(repeated.text, null)
    assert.equal(repeated.actionKey, changed.actionKey)
    const restored = await read({})
    assert.equal(restored.actionKey, full.actionKey)
    assert.equal(restored.text, full.text)
  }
})

test('unmounted or unrelated tools do not create owner actions, and authored tool names are not censored', async () => {
  const { read, current } = fixture()
  current.delegateRegistered = false
  const initial = await read({})
  assert.doesNotMatch(initial.text, /mattpocock_delegate/)
  const unused = await read({ delegate: false, resource: false, controls: false, audit: false })
  assert.equal(unused.actionKey, initial.actionKey)
  const title = 'Compare mattpocock_window to mattpocock_history'
  current.records.tickets.push({ workflowId: 'flow', localTicketId: 'A', revision: 1, value: { title }, history: [] })
  const { text } = await read({ window: false, history: false })
  assert.doesNotMatch(text.split(marker)[0], /mattpocock_window|mattpocock_history/)
  assert.equal(facts(text).records.tickets.rows[0].value.title, title)
})

test('an existing worker assignment and its record recovery survive switching off coordination tools', async () => {
  const { current } = fixture()
  current.sessionId = 'worker'
  current.records.scope = current.windows.scope = { kind: 'assigned', workflowId: 'flow', ticketIds: ['A'] }
  current.records.tickets.push({ workflowId: 'flow', localTicketId: 'A', revision: 1, value: { title: 'Assigned work' }, history: [] })
  const worker = { ...identity, sessionId: 'worker', principalId: 'agent:worker' }
  const feed = new InstrumentConsumption({ readSnapshot: async () => current })
  const initial = await feed.readForConsumption(worker)
  assert.match(initial.text, /Assigned work/)
  assert.match(initial.text, /mattpocock_record/)
  current.policy = policy(Object.fromEntries(optional.map(key => [key, false])))
  const unchanged = await feed.readForConsumption(worker)
  assert.equal(unchanged.text, null)
  assert.equal(unchanged.actionKey, initial.actionKey)
})
