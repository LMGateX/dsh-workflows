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
const optional = ['window', 'assign', 'delegate', 'history']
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

test('mapping hints respect the active tool and feature permissions', async () => {
  const { current } = fixture()
  const stream = new InstrumentConsumption({ readSnapshot: async () => current })
  const read = async defaults => {
    current.policy = resolvePolicy({ revision: 9, extensionEnabled: true, defaults: { workspace: { enabled: true }, ...defaults },
      workspaceOverrides: {} }, 'W', true)
    return (await stream.readForConsumption(identity)).text
  }
  const windows = { enabled: true, ticketWindowSize: 2, runningSubagentLimit: 2 }
  assert.doesNotMatch(await read({}), /workflows_mapping/)
  const delivery = await read({ windows })
  assert.match(delivery, /workflows_mapping.*mapped/)
  assert.doesNotMatch(delivery, /kind:"decisions"/)
  assert.match(await read({ windows, pendingDecisions: { enabled: true } }), /workflows_mapping.*kind:"decisions"/)
})

test('linked reports stay separate from program outcomes; summary-only changes do not hide a new interruption', async () => {
  const { current, read } = fixture()
  const row = { workflowId: 'flow', localTicketId: 'A', taskId: 'index', ownerId: 'worker',
    activity: 'no-visible-run', report: { authorSessionId: 'worker', value: { state: 'progress', summary: 'Indexing' } } }
  const delivery = { owners: 1, review: 1, waiting: 0, candidates: 0, rows: [row], omitted: 0 }
  current.team = { role: 'lead', used: 1, delivery }
  current.nativeExecutions = []
  current.windows.S = { used: 0, countKnown: true, byState: {} }
  const progress = await read({})
  assert.match(progress.text, /Team review:.*no visible run.*No current waiting or candidate report/)
  row.report.value.summary = 'Checking citations'
  assert.equal((await read({})).actionKey, progress.actionKey)
  current.nativeStops = [{ itemId: 'worker:2', sessionId: 'worker', turn: 2, outcome: 'interrupted', diagnostic: null }]
  const interrupted = await read({})
  assert.notEqual(interrupted.actionKey, progress.actionKey)
  assert.equal(facts(interrupted.text).nativeStops.rows[0].outcome, 'interrupted')
  delivery.review = 0
  for (const value of [{ state: 'waiting', condition: 'source', notifier: 'peer', resume: 'check index' }, { state: 'candidate', evidence: 'index:2' }]) {
    row.report.value = value
    delivery.waiting = Number(value.state === 'waiting')
    delivery.candidates = Number(value.state === 'candidate')
    const state = await read({})
    assert.doesNotMatch(state.text, /Team review:|verify integration|resume the same owner/)
    assert.deepEqual(facts(state.text).team.delivery.rows[0].report, row.report)
    assert.equal(facts(state.text).nativeStops.rows[0].itemId, 'worker:2')
  }
})

test('Team tool selection changes link guidance, not native leadership, closeout or linked-action semantics', async () => {
  const { current, read } = fixture()
  const row = { workflowId: 'flow', localTicketId: 'A', taskId: 'task-a', ownerId: 'worker',
    activity: 'owner-running', report: null }
  const other = { workflowId: 'flow', localTicketId: 'B', taskId: 'task-b', ownerId: null, activity: 'assigned-unconfirmed', report: null }
  current.team = { role: 'lead', used: 1, delivery: { owners: 1, review: 1, waiting: 0, candidates: 0, rows: [other, row], omitted: 0 } }
  current.windows.tickets.push({ workflowId: 'flow', localTicketId: 'B', generation: 1, held: true })
  current.windows.T.used = 2
  current.ticketCloseout = [
    { workflowId: 'flow', localTicketId: 'A', generation: 4, runningCoverage: 'running', pendingDispatches: 0 },
    { workflowId: 'flow', localTicketId: 'B', generation: 1, runningCoverage: 'unknown', pendingDispatches: 0 },
  ]
  current.records.capabilities.taskReferenceProgress = true
  const lead = await read({})
  assert.match(lead.text, /workflows_team link/)
  assert.doesNotMatch(lead.text, /workflows_mapping/, 'document binding requires an ordinary owner')
  assert.match(lead.text, /Team Lead:.*Board edits do not wake agents/)
  assert.match(lead.text, /M.*distinct non-Lead owners.*not S/)
  assert.match(lead.text, /reports are authored.*run evidence/)
  assert.doesNotMatch(lead.text, /Root closeout:|workflows_delegate|workflows_assign|delegate the whole ticket|first message|dispatch one direct owner|Budget helper slots|Then dispatch|verify integration and acceptance|send_message to resume/i)
  const noLink = await read({ team: false })
  assert.notEqual(noLink.actionKey, lead.actionKey)
  assert.doesNotMatch(noLink.text, /workflows_team/)
  assert.match(noLink.text, /Team Lead:/)
  assert.doesNotMatch(noLink.text, /workflows_window|ticketCloseout/)
  const off = { team: false, window: false, history: false, assign: false, delegate: false }
  const records = await read(off)
  assert.doesNotMatch(records.text, /workflows_(?!record)|explicitly release T/)
  assert.doesNotMatch(records.text, /verify integration|acceptance first|ready successors|dispatch one direct owner|require commit/i)
  const view = facts(records.text)
  assert.deepEqual(view.team.delivery.rows.map(item => item.taskId), ['task-b', 'task-a'])
  assert.match(records.text, /Team review:.*assignment is unconfirmed/)
  assert.equal(view.windows.runningDiagnostic.count, 1)
  row.activity = 'helper-running'
  current.team.used++
  current.ticketCloseout[0].runningCoverage = 'unknown'
  assert.equal((await read(off)).actionKey, records.actionKey, 'routine linked helper changes need no new Lead message')
  row.activity = 'no-visible-run'
  current.team.delivery.review = 2
  const review = await read(off)
  assert.notEqual(review.actionKey, records.actionKey)
  assert.match(review.text, /Team review:.*no visible run/)
  assert.doesNotMatch(review.text, /no current wait|no .*report is recorded|before resuming/i)
  delete current.team
  const ordinary = await read({})
  assert.doesNotMatch(ordinary.text, /workflows_team|Team Lead:|Root closeout:|dispatch one direct owner|delegate the whole ticket|take it yourself/)
  assert.equal((await read({ team: false })).actionKey, ordinary.actionKey)
})

test('record remains a valid current lookup when all other guidance tools are off; preserve facts and obligations', async () => {
  const { read } = fixture()
  const off = Object.fromEntries(optional.map(key => [key, false]))
  const { text, freshness } = await read(off)
  assert.equal(freshness, 'current')
  assert.doesNotMatch(text, /workflows_(?!record)|update-observation|T reserve\/reacquire/)
  assert.doesNotMatch(text, /pendingRelease|worktreeObservations|private-held/)
  const data = facts(text)
  assert.equal(data.nativeExecutions.rows[0].activity, 'running')
  assert.equal(data.nativeExecutions.historyQuery, undefined)
  assert.equal(data.nativeExecutions.query.tool, 'workflows_record')
})

test('each change to an actionable guidance tool updates the owner action key and only the applicable instructions', async () => {
  const { read } = fixture()
  const full = await read({})
  assert.equal(facts(full.text).nativeExecutions.historyQuery.tool, 'workflows_history')
  for (const name of optional) {
    const selected = { [name]: false }
    const changed = await read(selected)
    assert.notEqual(changed.actionKey, full.actionKey)
    for (const key of optional) assert.equal(changed.text.includes('workflows_' + (key === 'window' ? 'mapping' : key)), name !== key)
    assert.doesNotMatch(changed.text, /reconcile|update-observation/)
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
  assert.doesNotMatch(initial.text, /workflows_delegate/)
  const unused = await read({ delegate: false, controls: false, audit: false })
  assert.equal(unused.actionKey, initial.actionKey)
  const title = 'Compare workflows_window to workflows_history'
  current.records.taskReferences.push({ workflowId: 'flow', localTicketId: 'A', revision: 1, value: { label: title, locator: 'A', source: { kind: 'unverified' } }, history: [] })
  const { text } = await read({ window: false, history: false })
  assert.doesNotMatch(text.split(marker)[0], /workflows_window|workflows_history/)
  assert.equal(facts(text).records.taskReferences.rows[0].value.label, title)
})

test('an existing worker assignment and its record recovery survive switching off coordination tools', async () => {
  const { current } = fixture()
  current.sessionId = 'worker'
  current.records.scope = current.windows.scope = { kind: 'assigned', workflowId: 'flow', ticketIds: ['A'] }
  current.records.taskReferences.push({ workflowId: 'flow', localTicketId: 'A', revision: 1, value: { label: 'Assigned work', locator: 'A', source: { kind: 'unverified' } }, history: [] })
  const worker = { ...identity, sessionId: 'worker', principalId: 'agent:worker' }
  const feed = new InstrumentConsumption({ readSnapshot: async () => current })
  const initial = await feed.readForConsumption(worker)
  assert.match(initial.text, /Assigned work/)
  assert.match(initial.text, /workflows_record/)
  current.policy = policy(Object.fromEntries(optional.map(key => [key, false])))
  const unchanged = await feed.readForConsumption(worker)
  assert.equal(unchanged.text, null)
  assert.equal(unchanged.actionKey, initial.actionKey)
})
