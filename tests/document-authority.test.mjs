import assert from 'node:assert/strict'
import test from 'node:test'
import { actualAgent, caller, fixture, operator, policy, signal } from './fixtures/runtime-host.mjs'

const mapping = { workflowId: 'flow', batch: 'B07', source: 'plans/B07/delivery.md', section: 'delivery',
  rows: 'nodes', key: ['batch', 'node'], handles: { D01: 'legacy' },
  display: { stage: 'stage' }, occupancy: { acquire: ['claimed'], idle: ['ready'] } }

async function setup(t) {
  const f = await fixture(t, { initialPolicy: policy(), known: true })
  f.doc = { batch: 'B07', revision: 1, nodes: ['D01', 'D02'].map(node => ({ node, stage: 'ready' })) }
  f.reads = 0
  f.ports.readDeliverySource = async () => {
    f.reads++
    return { root: '/fixture', text: ['## delivery', '```json', JSON.stringify(f.doc), '```'].join('\n') }
  }
  f.bind = (source = mapping, expectedRevision = 0) => f.runtime.deliveryMap(caller('root'), 'root',
    { action: 'map', mapping: source, operationId: 'bind-' + expectedRevision, expectedRevision }, signal())
  return f
}

test('a direct child receives a batch of document handles without a registry or a read per ticket', async t => {
  const f = await setup(t)
  await f.bind()
  f.reads = 0
  await f.assign('old-child', 'flow', ['legacy', 'B07/D02'])
  assert.equal(f.reads, 1)
  f.doc.revision++
  f.doc.nodes[0].stage = 'claimed'
  await f.reopen()
  assert.deepEqual((await f.read('old-child')).assignment, { workflowId: 'flow', ticketIds: ['legacy', 'B07/D02'] })
})

const detached = { workflowId: null, ticketIds: [] }
const unbind = f => f.runtime.deliveryMap(caller('root'), 'root',
  { action: 'unmap', batch: mapping.batch, operationId: 'detach', expectedRevision: 1 }, signal())

test('a same-name replacement cannot carry a grant through any edge of the parent chain', async t => {
  const f = await setup(t)
  await f.bind()
  const grant = () => f.assign('old-child', 'flow', ['legacy'])
  await grant()
  await f.created(actualAgent('helper', { parent: 'old-child', managed: true }))
  const forward = () => f.assign('helper', 'flow', ['legacy'], 'old-child')
  await forward()
  assert.deepEqual((await f.read('helper')).assignment.ticketIds, ['legacy'])
  await unbind(f)
  assert.deepEqual((await f.read('helper')).assignment, detached)
  await f.bind({ ...mapping, source: 'replacement/delivery.md' }, 2)
  await f.reopen()
  assert.deepEqual((await f.read('old-child')).assignment, detached)
  await assert.rejects(forward(), { code: 'access-denied' })
  await grant()
  assert.deepEqual((await f.read('helper')).assignment, detached)
  await forward()
  await f.assign('old-child', null)
  assert.deepEqual((await f.read('helper')).assignment, detached)
})

test('an obsolete or unreadable document removes native attribution without losing the execution', async t => {
  const f = await setup(t)
  await f.bind()
  await f.created(f.agents.get('old-child'))
  await f.assign('old-child', 'flow', ['legacy'])
  const execution = async () => (await f.read()).nativeExecutions.find(row => row.sessionId === 'old-child')
  assert.deepEqual((await execution()).lane.ticketIds, ['legacy'])
  f.doc.nodes[0].stage = 'claimed' // different bytes, same revision
  assert.equal((await execution()).lane, null)
  await assert.rejects(f.assign('old-child', 'flow', ['legacy']), { code: 'invalid-input' })
  f.doc.revision++
  assert.deepEqual((await execution()).lane.ticketIds, ['legacy'])
  f.ports.readDeliverySource = async () => { throw new Error('document missing') }
  assert.equal((await execution()).lane, null)
  assert.deepEqual((await f.read('old-child')).assignment, detached)
})

async function legacyRegistry(f) {
  const { WorkspaceControls, SessionInstruments } = await import('../src/controls/index.ts')
  const controls = new WorkspaceControls(f.controlsStorage, f.ports.authority)
  const root = caller('root')
  const legacy = new SessionInstruments(controls, f.instrumentStorage, {
    async resolveAccess() { return { author: root, scope: { kind: 'coordinator' } } },
  })
  const { instance } = await controls.ensureSession(root.principalId, 'root')
  const write = (expectedRevision, fields) => legacy.apply(root.principalId, 'root', {
    operationId: 'legacy-' + expectedRevision, expectedRevision, workflowId: 'flow', ...fields,
  })
  await write(0, { action: 'put-workflow', value: { title: 'Historical title', axes: [] } })
  await write(1, { action: 'put-task-reference', localTicketId: 'legacy',
    value: { locator: 'Historical locator', source: { kind: 'unverified' } } })
  return instance
}

test('a document grant cannot read a historical workflow or reference of the same name', async t => {
  const f = await setup(t)
  await legacyRegistry(f)
  await f.reopen()
  await assert.rejects(f.assign('old-child', 'flow', ['legacy']), { code: 'invalid-input' })
  await f.bind()
  await f.assign('old-child', 'flow', ['legacy'])
  const { records } = await f.read('old-child')
  assert.deepEqual(records.scope.ticketIds, ['legacy'])
  assert.deepEqual([records.workflows, records.taskReferences, records.changes], [[], [], []])
})

function delegation(f, onCreate = async () => {}) {
  const input = { description: 'Prepare delivery', prompt: 'Work', operationId: 'delegate', workflowId: 'flow', ticketIds: ['legacy'] }
  f.ports.flushSession = async () => true
  f.ports.createContinuable = async (exec, { childId }) => {
    await onCreate()
    f.agents.set(childId, actualAgent(childId, { parent: exec.agent.id, managed: true }))
    return { childId, messageId: 'accepted' }
  }
  return () => f.runtime.delegate(caller('root'), input, f.exec())
}

test('switching sources during accepted native creation never grants the replacement task', async t => {
  const f = await setup(t)
  await f.bind()
  let calls = 0
  const delegate = delegation(f, async () => {
    calls++
    await unbind(f)
    await f.bind({ ...mapping, source: 'replacement/delivery.md' }, 2)
  })
  const result = await delegate()
  assert.equal(result.creation, 'accepted')
  assert.equal(result.assignment, 'failed')
  assert.deepEqual((await f.read(result.childId)).records.scope.ticketIds, [])
  assert.equal((await delegate()).replayed, true)
  assert.equal(calls, 1)
})

test('a verified delegation grants the child but not historical matching execution leases', async t => {
  const f = await setup(t)
  await f.bind()
  const delegate = delegation(f)
  const result = await delegate()
  assert.equal(result.assignment, 'granted')
  assert.equal((await delegate()).recovery.assignment, 'granted')
  assert.ok((await f.read()).windows.executions.some(row => row.executionId === 'delegate'))
  await unbind(f)
  await f.bind({ ...mapping, source: 'replacement/delivery.md' }, 2)
  await f.assign(result.childId, 'flow', ['legacy'])
  const child = await f.read(result.childId)
  assert.deepEqual(child.assignment.ticketIds, ['legacy'])
  assert.deepEqual(child.windows.executions, [])
  assert.equal((await delegate()).recovery, null)
})

test('a retained grant without provenance stays preserved but never enables a same-name assignment', async t => {
  const f = await setup(t)
  const { instrumentInstanceId } = await legacyRegistry(f)
  await f.read('old-child')
  const store = f.units.get('runtime_bindings')
  const { INITIAL_RUNTIME_DOCUMENT } = await import('../src/controls/runtime-state.ts')
  const old = await store.read() ?? INITIAL_RUNTIME_DOCUMENT
  const grant = { sessionId: 'old-child', parentSessionId: 'root', instrumentInstanceId, workflowId: 'flow', ticketIds: ['legacy'] }
  assert.ok(await store.compareAndSwap(old.revision, { ...old, revision: old.revision + 1, assignments: [grant] }))
  await f.reopen()
  await f.bind()
  assert.deepEqual((await f.read('old-child')).assignment, detached)
  assert.equal(await f.runtime.deliveryAssigned('old-child', 'root', signal()), false)
  assert.deepEqual((await store.read()).assignments, [grant])
})

test('a grant receipt contains just its authorized child and keeps the history outcome', async t => {
  const f = await setup(t)
  await f.bind()
  await f.assign('old-child', 'flow', ['legacy'])
  await f.created(actualAgent('helper', { parent: 'old-child', managed: true }))
  const result = await f.assign('helper', 'flow', ['legacy'], 'old-child')
  assert.deepEqual(result.assignments.map(row => row.sessionId), ['helper'])
  assert.equal('taskSources' in result.assignments[0], false)
  assert.equal(f.runtime.modelMutationOutcome(result)?.historyCapture.status, 'recorded')
})

test('wrong workflow, mixed batch, duplicate, empty and unrelated grants cannot overwrite the actual child', async t => {
  const f = await setup(t)
  await f.bind()
  await f.assign('old-child', 'flow', ['legacy'])
  for (const [workflow, tickets] of [['other', ['legacy']], ['flow', ['legacy', 'B08/D02']],
    ['flow', ['legacy', 'legacy']], ['flow', []], [null, ['legacy']]]) {
    await assert.rejects(f.assign('old-child', workflow, tickets), { code: 'invalid-input' })
  }
  await assert.rejects(f.assign('old-child', 'flow', ['legacy'], 'other'), { code: 'access-denied' })
  await assert.rejects(f.assign('fork', 'flow', ['legacy']), { code: 'access-denied' })
  f.doc.revision++
  f.doc.nodes.push({ ...f.doc.nodes[0] })
  await assert.rejects(f.assign('old-child', 'flow', ['B07/D02']), { code: 'invalid-input' })
  f.doc.nodes.pop()
  assert.deepEqual((await f.read('old-child')).assignment.ticketIds, ['legacy'])
})

test('disabling the mapping permission hides the scope and still permits ticketless revocation', async t => {
  const f = await setup(t)
  await f.bind()
  await f.assign('old-child', 'flow', ['legacy'])
  assert.equal(await f.runtime.deliveryAssigned('old-child', 'root', signal()), true)
  await f.save(policy(undefined, { tools: { window: false } }))
  assert.deepEqual((await f.read('old-child')).assignment, detached)
  await assert.rejects(f.assign('old-child', 'flow', ['legacy']))
  await f.assign('old-child', null)
  await f.save(policy())
  assert.deepEqual((await f.read('old-child')).assignment, detached)
})

test('a live owner policy revocation overrides the saved mapping policy before assignment', async t => {
  const f = await setup(t)
  await f.bind()
  const saved = (await f.read()).policy
  f.ports.readSessionPolicy = async () => ({ ...saved, tools: { ...saved.tools, record: false } })
  await assert.rejects(f.assign('old-child', 'flow', ['legacy']))
  assert.equal(await f.runtime.deliveryAssigned('old-child', 'root', signal()), false)
})

test('ticketless assignment and delegation need no source; invalid mapped requests never dispatch', async t => {
  const f = await setup(t)
  delete f.ports.readDeliverySource
  let calls = 0
  const delegate = delegation(f, async () => { calls++ })
  await assert.rejects(delegate(), { code: 'invalid-input' })
  assert.equal(calls, 0)
  await f.assign('old-child', null)
  const ticketless = await f.runtime.delegate(caller('old-child'), { description: 'Research', prompt: 'Read' }, f.exec('old-child'))
  assert.equal(ticketless.assignment, 'granted')
  assert.equal(calls, 1)
  assert.deepEqual((await f.read(ticketless.childId)).assignment, detached)
})

test('an operator re-reading a child never gets an assignment cached before its source disappeared', async t => {
  const f = await setup(t)
  await f.bind()
  await f.assign('old-child', 'flow', ['legacy'])
  const read = async () => (await f.read('old-child', operator)).assignment
  assert.deepEqual((await read()).ticketIds, ['legacy'])
  f.ports.readDeliverySource = async () => { throw new Error('deleted') }
  assert.deepEqual(await read(), detached)
})
