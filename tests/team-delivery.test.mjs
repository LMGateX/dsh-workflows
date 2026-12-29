import assert from 'node:assert/strict'
import { test } from 'node:test'
import { actualAgent, caller, mountedFixture, operator, policy, signal, teamFixture } from './fixtures/runtime-host.mjs'

const handle = { workflowId: 'flow', localTicketId: 'B/A' }
const task = { id: 'native', ownerId: 'child', status: 'in_progress', revision: 1 }
const link = { action: 'link', ...handle, taskId: task.id, taskRevision: task.revision }
const status = { action: 'status', taskId: task.id }
const mapping = { workflowId: handle.workflowId, batch: 'B', source: 'plans/delivery.md', section: 'delivery',
  rows: 'nodes', key: ['batch', 'node'], display: { stage: 'state' }, occupancy: { idle: ['open'] } }
const bind = { action: 'map', operationId: 'map', expectedRevision: 0, mapping }
const document = (revision = 1, nodes = ['A']) => ['## delivery', '```json', JSON.stringify({
  batch: mapping.batch, revision, nodes: nodes.map(node => ({ node, state: 'open' })),
}), '```'].join('\n')
const map = (f, request = bind, agent = f.root) => f.runtime.deliveryMap(caller(agent.id), agent.id, request, signal())
const withSource = (_, ports) => { ports.readDeliverySource = async () => ({ root: '/fixture', text: document() }) }

async function ready(t) {
  let board
  const source = { root: '/fixture', text: document() }
  const f = await mountedFixture(t, { runtimeCreated(_, ports) { ports.readDeliverySource = async () => source }, configureBeforeMount(host) {
    host.child.status = 'running'
    const helper = actualAgent('helper', { parent: host.child.id, managed: true })
    const peer = actualAgent('peer', { parent: host.root.id, managed: true })
    host.agents.set(helper.id, helper); host.agents.set(peer.id, peer)
    board = teamFixture(host, { tasks: [task] })
  } })
  await f.saveEnabledFixturePolicy(policy(undefined, { display: { inputSummary: true } }))
  await map(f)
  const act = (agent, request) => f.runtime.teamAction(caller(agent.id), request, signal())
  const delivery = async () => (await f.runtime.readSession(operator, f.root.id, signal())).team.delivery
  return { f, board, act, delivery, source }
}

test('a Lead can link a mapped node without registration, a T lease or a grant to the direct owner', async t => {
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

for (const format of ['lease-bound', 'registered']) test(`an upgraded ${format} report stays archived across explicit relinking and a cold reopen`, async t => {
  const { f, act } = await ready(t)
  const { linkId } = await act(f.root, link)
  const { modeToken, taskRevision } = await act(f.child, status)
  await act(f.child, { action: 'report', taskId: task.id, linkId, taskRevision, modeToken, expectedReportRevision: 0,
    report: { state: 'progress', summary: 'old private report' } })
  const seedUnits = f.snapshotUnits()
  const [state] = seedUnits.get('workflows_runtime_bindings').values()
  const { taskSource, ...registered } = state.teamLinks[0]
  const legacy = format === 'lease-bound' ? { ...registered, generation: 3 } : registered
  state.teamLinks = [legacy]
  const reopen = seedUnits => mountedFixture(t, { seedUnits, runtimeCreated: withSource, configureBeforeMount(host) { teamFixture(host, { tasks: [task] }) } })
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

test('only a Team Lead can bind delivery documents and this does not enable decision mapping', async t => {
  const f = await mountedFixture(t, { runtimeCreated: withSource, configureBeforeMount(host) { teamFixture(host) } })
  await f.saveEnabledFixturePolicy(policy())
  await assert.rejects(map(f, bind, f.child), { code: 'access-denied' })
  await assert.rejects(f.runtime.deliveryMap(operator, f.root.id, bind, signal()), { code: 'access-denied' })
  await assert.rejects(map(f, { action: 'mapped', kind: 'decisions' }), { code: 'access-denied' })
  assert.equal((await map(f)).configuration, 1)
  assert.equal((await map(f, { action: 'mapped' })).sources[0].status, 'current')
})

async function reported(t) {
  const setup = await ready(t)
  const { f, act } = setup
  const { linkId } = await act(f.root, link)
  const { modeToken, taskRevision } = await act(f.child, status)
  const report = { action: 'report', taskId: task.id, linkId, taskRevision, modeToken, expectedReportRevision: 0,
    report: { state: 'candidate', evidence: 'private evidence' } }
  await act(f.child, report)
  const unlink = { action: 'unlink', taskId: task.id, taskRevision, linkId }
  return { ...setup, report, unlink }
}

async function replaceSource(f) {
  await map(f, { action: 'unmap', batch: 'B', operationId: 'unmap', expectedRevision: 1 })
  await map(f, { ...bind, mapping: { ...mapping, source: 'replacement/delivery.md' }, operationId: 'replace', expectedRevision: 2 })
}

test('a replacement source cannot inherit member status or reports and only the Lead can unlink the exact stale link', async t => {
  const { f, act, report, unlink } = await reported(t)
  await replaceSource(f)
  const before = await f.runtimeStorage.read()
  await assert.rejects(act(f.child, status), { code: 'access-denied' })
  await assert.rejects(act(f.child, report), { code: 'access-denied' })
  await assert.rejects(act(f.root, link), { code: 'operation-conflict' })
  await assert.rejects(act(f.child, unlink), { code: 'access-denied' })
  await assert.rejects(act(f.root, { ...unlink, linkId: 'different' }), { code: 'revision-conflict' })
  assert.deepEqual(await f.runtimeStorage.read(), before)
  assert.equal((await act(f.root, unlink)).status, 'unlinked')
  const fresh = await act(f.root, link)
  assert.notEqual(fresh.linkId, report.linkId)
  await assert.rejects(act(f.root, unlink), { code: 'revision-conflict' })
  assert.equal((await act(f.child, status)).report, null)
})

test('unverifiable nodes invalidate warm Lead views, member reminders and report retries without blocking unlink', async t => {
  const { f, act, report, delivery, source, unlink } = await reported(t)
  const member = () => f.runtime.teamMemberContext(caller(f.child.id), signal())
  const compact = async () => (await f.runtime.readInputProgress(operator, f.root.id, signal())).team.delivery
  assert.equal((await delivery()).candidates, 1)
  assert.equal((await compact()).candidates, 1)
  assert.match((await member()).text, /candidate/)
  source.text = document(2, ['A', 'A'])
  assert.deepEqual((await delivery()).rows, [])
  assert.equal((await compact()).candidates, null)
  assert.equal(await member(), undefined)
  await assert.rejects(act(f.child, status), { code: 'access-denied' })
  await assert.rejects(act(f.child, report), { code: 'access-denied' })
  await assert.rejects(act(f.root, link))
  assert.equal((await act(f.root, unlink)).status, 'unlinked')
  assert.deepEqual((await f.runtimeStorage.read()).teamLinks, [])
})

test('a prepared member reminder cannot survive a source change without a native board edit', async t => {
  const { f } = await reported(t)
  const reminder = await f.runtime.teamMemberContext(caller(f.child.id), signal())
  assert.equal(reminder.current(), true)
  await replaceSource(f)
  assert.equal(reminder.current(), false)
  assert.equal(await f.runtime.teamMemberContext(caller(f.child.id), signal()), undefined)
})

for (const stale of ['legacy', 'child', 'helper']) test(`a ${stale} grant without a matching source cannot prove helper activity`, async t => {
  const { f, act } = await ready(t)
  await act(f.root, link)
  const seedUnits = f.snapshotUnits()
  const [state] = seedUnits.get('workflows_runtime_bindings').values()
  state.assignments = [['child', 'root'], ['helper', 'child']].map(([sessionId, parentSessionId]) => ({
    sessionId, parentSessionId, instrumentInstanceId: state.teamLinks[0].instrumentInstanceId,
    workflowId: handle.workflowId, ticketIds: [handle.localTicketId],
    ...(stale !== 'legacy' && { taskSources: [stale === sessionId ? '0'.repeat(64) : state.teamLinks[0].taskSource] }),
  }))
  const cold = await mountedFixture(t, { seedUnits, runtimeCreated: withSource, configureBeforeMount(host) {
    host.child.status = 'idle'
    const helper = actualAgent('helper', { parent: host.child.id, managed: true })
    helper.status = 'running'
    host.agents.set(helper.id, helper)
    teamFixture(host, { tasks: [task] })
    host.ctx.get('subagents').listChildren = async () => []
  } })
  const snapshot = await cold.runtime.readSession(operator, cold.root.id, signal())
  assert.equal(snapshot.team.delivery.rows[0].activity, 'unknown')
})

test('disabling delivery access hides linked reports but still permits exact Lead cleanup', async t => {
  const { f, act, delivery, unlink } = await reported(t)
  await f.saveEnabledFixturePolicy(policy(undefined, { tools: { window: false } }), 1)
  await assert.rejects(map(f, { action: 'mapped' }), { code: 'access-denied' })
  await assert.rejects(act(f.root, link), { code: 'access-denied' })
  await assert.rejects(act(f.child, status), { code: 'access-denied' })
  assert.deepEqual((await delivery()).rows, [])
  assert.equal((await act(f.root, unlink)).status, 'unlinked')
})

test('Lead context refreshes file-only changes and never repeats an invalid report from a prepared snapshot', async t => {
  const { f, source } = await reported(t)
  const messages = step => f.runtime.preStep(caller(f.root.id), signal(), [], `lead:${step}`)
  const [initial] = await messages(1)
  assert.match(initial.content[0].text, /private evidence/)
  source.text = document(2, ['A', 'B'])
  assert.equal((await f.runtime.teamAction(caller(f.child.id), status, signal())).report.state, 'candidate')
  source.text = document(1)
  const [changed] = await messages(2)
  assert.match(changed.content[0].text, /Team review: task or run coverage is unknown/)
  assert.doesNotMatch(changed.content[0].text, /private evidence/)
})
