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

test('model contracts distinguish progress markers, window effects and worktree capabilities from authority', async () => {
  const { modelToolDescription } = await import('../src/model-tool-contract.ts')
  const record = modelToolDescription('workflows_record', 'Records')
  assert.match(record, /blocked.*entire referenced task.*delivered.*acceptance/)
  assert.match(record, /blocker.*1[.][.]256/)
  assert.match(record, /not proof of acceptance, source status or T release/)
  assert.doesNotMatch(record, /Mark real transitions only/)
  const window = modelToolDescription('workflows_window', 'Window')
  assert.match(window, /stale generation is ignored/)
  assert.match(window, /window effect.*not.*authorization/)
  assert.doesNotMatch(window, /park a partially completed ticket/)
  const delegate = modelToolDescription('workflows_delegate', 'Delegate')
  assert.match(delegate, /worktree.*nativeInitialChildCwd.*supported/)
  assert.match(delegate, /binding verification and assignment are independent outcomes/)
  assert.doesNotMatch(delegate, /DSH [0-9]/)
})

test('linked reports stay separate from program outcomes; summary-only changes do not hide a new interruption', async () => {
  const { current, read } = fixture()
  const row = { workflowId: 'flow', localTicketId: 'A', generation: 4, taskId: 'index', ownerId: 'worker',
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
  const row = { workflowId: 'flow', localTicketId: 'A', generation: 4, taskId: 'task-a', ownerId: 'worker',
    activity: 'owner-running', report: null }
  const other = { workflowId: 'flow', localTicketId: 'B', generation: 1, taskId: null, ownerId: null, activity: 'unlinked', report: null }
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
  assert.match(lead.text, /Team Lead:.*Board edits do not wake agents/)
  assert.match(lead.text, /M.*distinct non-Lead owners.*not S/)
  assert.match(lead.text, /reports are authored.*run evidence/)
  assert.doesNotMatch(lead.text, /Root closeout:|workflows_delegate|workflows_assign|delegate the whole ticket|first message|dispatch one direct owner|Budget helper slots|Then dispatch|verify integration and acceptance|send_message to resume/i)
  const noLink = await read({ team: false })
  assert.notEqual(noLink.actionKey, lead.actionKey)
  assert.doesNotMatch(noLink.text, /workflows_team/)
  assert.match(noLink.text, /Team Lead:/)
  assert.match(noLink.text, /workflows_window release/)
  const off = { team: false, window: false, history: false, worktree: false, assign: false, delegate: false }
  const records = await read(off)
  assert.doesNotMatch(records.text, /workflows_(?!record)|explicitly release T/)
  assert.match(records.text, /workflows_record set-task-progress/)
  assert.doesNotMatch(records.text, /verify integration|acceptance first|ready successors|dispatch one direct owner|require commit/i)
  const view = facts(records.text)
  assert.deepEqual(view.team.delivery.rows.map(item => item.taskId), [null, 'task-a'])
  assert.match(records.text, /Team review:.*unlinked/)
  assert.equal(view.ticketCloseout.rows.find(item => item.localTicketId === 'A').generation, 4)
  assert.equal(view.windows.runningDiagnostic.count, 1)
  row.activity = 'helper-running'
  current.team.used++
  current.ticketCloseout[0].runningCoverage = 'unknown'
  assert.equal((await read(off)).actionKey, records.actionKey, 'routine linked helper changes need no new Lead message')
  current.ticketCloseout[1].runningCoverage = 'running'
  const otherChanged = await read(off)
  assert.notEqual(otherChanged.actionKey, records.actionKey, 'an unlinked task still needs its own coverage updates')
  assert.equal(facts(otherChanged.text).ticketCloseout.rows.find(item => item.localTicketId === 'B').runningCoverage, 'running')
  row.activity = 'no-visible-run'
  current.team.delivery.review = 2
  const review = await read(off)
  assert.notEqual(review.actionKey, records.actionKey)
  assert.match(review.text, /Team review:.*no visible run/)
  assert.doesNotMatch(review.text, /no current wait|no .*report is recorded|before resuming/i)
  assert.equal(facts(review.text).team.delivery.rows.find(item => item.taskId === 'task-a').activity, 'no-visible-run')
  delete current.team
  const ordinary = await read({})
  assert.match(ordinary.text, /pendingDispatches.*native inbox coverage is unknown/)
  assert.equal(facts(ordinary.text).ticketCloseout.rows[0].runningCoverage, 'unknown')
  assert.doesNotMatch(ordinary.text, /workflows_team|Team Lead:|Root closeout:|dispatch one direct owner|delegate the whole ticket|take it yourself/)
  assert.equal((await read({ team: false })).actionKey, ordinary.actionKey)
})

test('record remains a valid current lookup when all other guidance tools are off; preserve facts and obligations', async () => {
  const { read } = fixture()
  const off = Object.fromEntries(optional.map(key => [key, false]))
  const { text, freshness } = await read(off)
  assert.equal(freshness, 'current')
  assert.doesNotMatch(text, /workflows_(?!record)|update-observation|T reserve\/reacquire/)
  assert.match(text, /T pending release: pendingRelease reflects authored terminal markers/)
  const data = facts(text)
  assert.equal(data.pendingRelease.rows[0].generation, 4)
  assert.equal(data.windows.tickets.rows[0].held, true)
  assert.equal(data.worktreeObservations.rows[0].path, '/retained')
  assert.equal(data.nativeExecutions.rows[0].activity, 'running')
  assert.equal(data.nativeExecutions.historyQuery, undefined)
  for (const page of [data.windows.tickets, data.worktreeObservations, data.nativeExecutions, data.pendingRelease]) {
    assert.equal(page.query.tool, 'workflows_record')
  }
})

test('each change to an actionable guidance tool updates the owner action key and only the applicable instructions', async () => {
  const { read } = fixture()
  const full = await read({})
  assert.equal(facts(full.text).nativeExecutions.historyQuery.tool, 'workflows_history')
  for (const name of optional) {
    const selected = { [name]: false }
    const changed = await read(selected)
    assert.notEqual(changed.actionKey, full.actionKey, name)
    for (const key of optional) assert.equal(changed.text.includes('workflows_' + key), name !== key, name + ' vs ' + key)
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
  assert.doesNotMatch(initial.text, /workflows_delegate/)
  const unused = await read({ delegate: false, resource: false, controls: false, audit: false })
  assert.equal(unused.actionKey, initial.actionKey)
  const title = 'Compare workflows_window to workflows_history'
  current.records.tickets.push({ workflowId: 'flow', localTicketId: 'A', revision: 1, value: { title }, history: [] })
  const { text } = await read({ window: false, history: false })
  assert.doesNotMatch(text.split(marker)[0], /workflows_window|workflows_history/)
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
  assert.match(initial.text, /workflows_record/)
  current.policy = policy(Object.fromEntries(optional.map(key => [key, false])))
  const unchanged = await feed.readForConsumption(worker)
  assert.equal(unchanged.text, null)
  assert.equal(unchanged.actionKey, initial.actionKey)
})
