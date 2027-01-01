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
  f.bind = (source = mapping, expectedRevision = 0) => f.runtime.deliveryMap(operator, 'root',
    { action: 'map', mapping: source, operationId: 'bind-' + expectedRevision, expectedRevision }, signal())
  return f
}

test('only live ordinary owners can inspect or modify bindings and each view reads the batch once', async t => {
  const f = await setup(t)
  await f.bind()
  f.reads = 0
  assert.deepEqual((await f.read()).deliveryMap.rows.map(row => row.localTicketId), ['legacy', 'B07/D02'])
  assert.equal(f.reads, 1)
  await f.created(actualAgent('helper', { parent: 'old-child', managed: true }))
  for (const id of ['old-child', 'helper']) {
    for (const request of [{ action: 'mapped' }, { action: 'map', mapping, operationId: 'b2', expectedRevision: 1 },
      { action: 'unmap', batch: mapping.batch, operationId: 'remove', expectedRevision: 1 }]) {
      await assert.rejects(f.runtime.deliveryMap(caller(id), id, request, signal()), { code: 'access-denied' })
      await assert.rejects(f.runtime.deliveryMap(operator, id, request, signal()), { code: 'access-denied' })
    }
  }
  assert.equal(f.reads, 1)
  await f.reopen()
  assert.equal((await f.read()).deliveryMap.configuration, 1)
  const owner = caller('root')
  assert.equal((await f.runtime.deliveryMap(owner, 'root', { action: 'mapped' }, signal())).configuration, 1)
  await assert.rejects(f.runtime.deliveryMap(caller('helper'), 'root', { action: 'mapped' }, signal()), { code: 'access-denied' })
  const root = f.agents.get('root')
  f.agents.delete('root'); f.cold.set('root', root)
  await assert.rejects(unbind(f), { code: 'access-denied' })
  assert.equal(f.agents.has('root'), false)
})

const unbind = f => f.runtime.deliveryMap(operator, 'root',
  { action: 'unmap', batch: mapping.batch, operationId: 'detach', expectedRevision: 1 }, signal())

test('native execution survives unreadable or obsolete documents without task attribution', async t => {
  const f = await setup(t)
  await f.bind()
  await f.created(f.agents.get('old-child'))
  const execution = async () => (await f.read()).nativeExecutions.find(row => row.sessionId === 'old-child')
  assert.equal((await execution()).lane, null)
  f.doc.nodes[0].stage = 'claimed' // different bytes, same revision
  assert.equal((await execution()).lane, null)
  assert.equal((await f.read()).deliveryMap.used, null)
  f.doc.revision++
  assert.equal((await f.read()).deliveryMap.used, 1)
  f.ports.readDeliverySource = async () => { throw new Error('document missing') }
  assert.equal((await execution()).lane, null)
  assert.equal((await f.read()).deliveryMap.used, null)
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
  for (const source of [mapping.source, 'replacement/delivery.md']) {
    if (source !== mapping.source) {
      await unbind(f)
      await f.bind({ ...mapping, source }, 2)
      await f.reopen()
    }
    const child = await f.read('old-child')
    assert.equal(child.assignment, undefined)
    assert.equal(child.deliveryMap, undefined)
    assert.deepEqual(child.records.taskReferences, [])
    assert.deepEqual(await f.runtime.preStep(caller('old-child'), signal()), [])
    assert.equal(f.runtime.assign, undefined)
    assert.equal(f.runtime.deliveryAssigned, undefined)
    assert.equal((await f.read()).deliveryMap.sources[0].source, source)
    assert.deepEqual((await store.read()).assignments, [grant])
  }
})
