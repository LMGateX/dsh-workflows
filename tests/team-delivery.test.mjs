import assert from 'node:assert/strict'
import { test } from 'node:test'
import { actualAgent, caller, mountedFixture, operator, policy, signal, teamFixture, workflow } from './fixtures/runtime-host.mjs'

const handle = { workflowId: 'flow', localTicketId: 'A' }
const task = { id: 'native', ownerId: 'child', status: 'in_progress', revision: 1 }
const link = { action: 'link', ...handle, taskId: task.id, taskRevision: task.revision }
const status = { action: 'status', taskId: task.id }

async function ready(t) {
  let board
  const f = await mountedFixture(t, { configureBeforeMount(host) {
    host.child.status = 'running'
    const helper = actualAgent('helper', { parent: host.child.id, managed: true })
    const peer = actualAgent('peer', { parent: host.root.id, managed: true })
    host.agents.set(helper.id, helper); host.agents.set(peer.id, peer)
    board = teamFixture(host, { tasks: [task] })
  } })
  await f.saveEnabledFixturePolicy(policy({ enabled: false }, { display: { inputSummary: true } }))
  const write = command => f.runtime.applyInstrument(caller(f.root.id), f.root.id, { workflowId: handle.workflowId, ...command }, signal())
  await write({ action: 'put-workflow', operationId: 'flow', expectedRevision: 0, value: { title:workflow.title, axes:[] } })
  await write({ action: 'put-task-reference', operationId: 'ref', expectedRevision: 1, localTicketId: 'A',
    value: { source: { kind: 'unverified' }, locator: 'task#A' } })
  const act = (agent, request) => f.runtime.teamAction(caller(agent.id), request, signal())
  const delivery = async () => (await f.runtime.readSession(operator, f.root.id, signal())).team.delivery
  return { f, board, act, delivery }
}

test('a Lead can link a registered task without T or a grant to the direct owner', async t => {
  const { f, act } = await ready(t)
  const result = await act(f.root, link)
  assert.deepEqual(result, { status: 'linked', linkId: result.linkId, taskId: task.id })
  assert.equal(typeof result.linkId, 'string')
  assert.deepEqual(await act(f.root, link), result)
  const receipt = await act(f.child, status)
  assert.equal(receipt.linkId, result.linkId)
  assert.deepEqual(Object.keys(receipt).sort(), ['linkId', 'modeToken', 'report', 'reportRevision', 'taskId', 'taskRevision'])
  assert.deepEqual((await f.runtimeStorage.read()).assignments, [])
})

test('the Lead sees only linked native activity and authored reports without T', async t => {
  const { f, act, delivery } = await ready(t)
  assert.deepEqual((await delivery()).rows, [])
  const { linkId } = await act(f.root, link)
  const { modeToken, taskRevision } = await act(f.child, status)
  const report = { state: 'candidate', evidence: 'local check' }
  await act(f.child, { action: 'report', taskId: task.id, linkId, taskRevision, modeToken, expectedReportRevision: 0, report })
  assert.deepEqual((await delivery()).rows, [
    { ...handle, taskId: task.id, ownerId: task.ownerId, activity: 'owner-running', report: { authorSessionId: task.ownerId, value: report } },
  ])
  const progress = await f.runtime.readInputProgress(operator, f.root.id, signal())
  assert.equal(progress.records.summary.decisionSource, 'unknown', 'Team cannot infer an unbound ordinary decision source')
  assert.equal((await f.runtime.readObservedSession(operator, f.root.id, signal())).records.summary.decisionSource, 'unknown')
  assert.deepEqual(progress.team.delivery, { owners: 1, waiting: 0, candidates: 1, review: 0 })
})

test('an upgraded lease-bound report stays archived across explicit relinking and a cold reopen', async t => {
  const { f, act } = await ready(t)
  const { linkId } = await act(f.root, link)
  const { modeToken, taskRevision } = await act(f.child, status)
  await act(f.child, { action: 'report', taskId: task.id, linkId, taskRevision, modeToken, expectedReportRevision: 0,
    report: { state: 'progress', summary: 'old private report' } })
  const seedUnits = f.snapshotUnits()
  const [state] = seedUnits.get('workflows_runtime_bindings').values()
  const legacy = { ...state.teamLinks[0], generation: 3 }
  state.teamLinks = [legacy]
  const reopen = seedUnits => mountedFixture(t, { seedUnits, configureBeforeMount(host) { teamFixture(host, { tasks: [task] }) } })
  const cold = await reopen(seedUnits)
  await assert.rejects(cold.runtime.teamAction(caller(cold.child.id), status, signal()), { code: 'access-denied' })
  assert.deepEqual((await cold.runtime.readSession(operator, cold.root.id, signal())).team.delivery.rows, [])
  const fresh = await cold.runtime.teamAction(caller(cold.root.id), link, signal())
  assert.notEqual(fresh.linkId, linkId)
  const reopened = await reopen(cold.snapshotUnits())
  const current = await reopened.runtime.teamAction(caller(reopened.child.id), status, signal())
  assert.equal(current.linkId, fresh.linkId)
  assert.equal(current.report, null)
  for (const host of [cold, reopened]) {
    const [stored] = host.snapshotUnits().get('workflows_runtime_bindings').values()
    assert.deepEqual(stored.teamLinks[0], legacy, 'never migrate the historical report on unrelated runtime writes')
    assert.equal(stored.teamLinks[1].linkId, fresh.linkId)
  }
})

test('only a current direct owner can post a new report revision', async t => {
  const { f, act, board } = await ready(t)
  await act(f.root, link)
  const { linkId, modeToken, taskRevision } = await act(f.child, status)
  const request = { action: 'report', taskId: task.id, linkId, taskRevision, modeToken, expectedReportRevision: 0,
    report: { state: 'progress', summary: 'first' } }
  await assert.rejects(act(f.agents.get('peer'), status), { code: 'access-denied' })
  const saved = await act(f.child, request)
  assert.equal(saved.reportRevision, 1)
  await assert.rejects(act(f.child, { ...request, report: { state: 'candidate', evidence: 'stale' } }), { code: 'revision-conflict' })
  assert.deepEqual(await act(f.child, status), saved)
  const context = await f.runtime.teamMemberContext(caller(f.child.id), signal())
  assert.match(context.text, /native.*progress/)
  assert.doesNotMatch(context.text, /generation|first/)
  board.setTasks([{ ...task, ownerId: 'helper', revision: 2 }])
  assert.equal(context.current(), false)
  await assert.rejects(act(f.agents.get('helper'), status), { code: 'access-denied' })
  assert.deepEqual((await f.runtimeStorage.read()).assignments, [])
})
