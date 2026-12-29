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

async function ready(t) {
  let board, reads = 0
  const f = await mountedFixture(t, {
    runtimeCreated(_, ports) { ports.readDeliverySource = async () => { reads++; return { root: '/fixture', text: document() } } },
    configureBeforeMount(host) {
      host.child.status = 'running'
      host.agents.set('helper', actualAgent('helper', { parent: host.child.id, managed: true }))
      board = teamFixture(host, { enabled: false, tasks: [task] })
    },
  })
  await f.saveEnabledFixturePolicy(policy(undefined, { display: { inputSummary: true } }))
  await f.documentMapping({ ...bind, kind: 'delivery' })
  board.setMode(true)
  return { f, board, reads: () => reads }
}

test('Team mode neither samples the native board nor publishes delivery links and reports', async t => {
  const { f, board, reads } = await ready(t)
  const prior = reads()
  assert.equal(f.runtime.teamAction, undefined)
  assert.equal(f.runtime.admitTeamMember, undefined)
  const report = { action: 'report', taskId: task.id, report: { state: 'candidate', evidence: 'local check' } }
  for (const agent of [f.root, f.child, f.agents.get('helper')]) {
    for (const request of [link, status, report, { action: 'unlink', taskId: task.id }]) {
      const result = await f.execute('workflows_team', { request }, agent)
      assert.equal(result.error.info.code, 'UNKNOWN_TOOL')
    }
    assert.deepEqual(await f.runtime.preStep(caller(agent.id), signal()), [])
  }
  assert.deepEqual(board.tasks, [task])
  board.setTasks([{ ...task, revision: 2, status: 'completed' }])
  board.unavailable = true
  for (const agent of [f.root, f.child]) {
    const view = await f.runtime.readSession(operator, agent.id, signal())
    assert.equal(view.team.delivery, undefined)
    assert.equal(view.deliveryMap, undefined)
    const compact = await f.runtime.readInputProgress(operator, agent.id, signal())
    assert.equal(compact.records, null)
    assert.equal(compact.windows, null)
  }
  assert.equal(reads(), prior)
  assert.equal(board.reads, 0)
  assert.equal(board.tasks[0].revision, 2)
})

test('Team lead, member and unknown mode cannot read or replace an ordinary binding', async t => {
  const { f, board, reads } = await ready(t)
  const prior = reads()
  for (const unavailable of [false, true]) {
    board.rootUnavailable = unavailable
    for (const id of ['root', 'child']) {
      for (const request of [bind, { action: 'mapped' }, { action: 'unmap', batch: 'B', operationId: 'detach', expectedRevision: 1 }]) {
        await assert.rejects(f.documentMapping({ kind: 'delivery', ...request }, id), { code: 'access-denied' })
      }
      await assert.rejects(f.documentMapping({ kind: 'decisions', action: 'mapped' }, id), { code: 'access-denied' })
    }
  }
  assert.equal(reads(), prior)
  board.rootUnavailable = false
  board.setMode(false)
  const { deliveryMap } = await f.runtime.readObservedSession(operator, 'root', signal())
  assert.equal(deliveryMap.configuration, 1)
  assert.deepEqual(deliveryMap.rows.map(row => row.localTicketId), ['B/A'])
  assert.equal(board.reads, 0)
})
