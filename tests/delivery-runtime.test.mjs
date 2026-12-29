import assert from 'node:assert/strict'
import { test } from 'node:test'
import { actualAgent, bindTasks, caller, fixture, operator, policy, signal } from './fixtures/runtime-host.mjs'

const context = (f, who, session, read, write = false, control = signal()) =>
  f.runtime.withDeliveryContext(who, session, control, write, read)

test('only a verified ordinary reader reaches delivery; checking eligibility never opens the task or window tables', async t => {
  const f = await fixture(t, { initialPolicy: policy() })
  await f.read()
  await f.read('old-child')
  let effects = 0, tables = 0
  for (const storage of [f.instrumentStorage, f.windowStorage]) {
    const read = storage.read.bind(storage)
    storage.read = (...args) => { tables++; return read(...args) }
  }
  const read = async cut => { effects++; return cut.leadRef }
  const lead = await context(f, operator, 'root', read)
  assert.ok(lead)
  assert.equal(await context(f, caller('root'), 'root', read), lead)
  await assert.rejects(context(f, operator, 'old-child', read))
  await assert.rejects(context(f, caller('other'), 'root', read))
  for (const role of ['lead', 'unknown']) {
    f.ports.teamState = () => ({ summary: { role }, token: role })
    await assert.rejects(context(f, caller('root'), 'root', read))
  }
  assert.deepEqual({ effects, tables }, { effects: 2, tables: 0 })
})

test('authorized handles stay scoped to the reader without lease or progress fields', async t => {
  const f = await fixture(t, { initialPolicy: policy({ enabled: true, ticketWindowSize: 8 }) })
  await bindTasks(f, 'flow', ['7', '2', '5', '1'])
  await bindTasks(f, 'other', ['7', '2', '8'])
  const read = id => context(f, caller(id), id, async cut => (await cut.facts()).context)
  const all = await read('root')
  assert.deepEqual(all.handles, [
    ...['7', '2', '5', '1'].map(localTicketId => ({ workflowId: 'flow', localTicketId })),
    ...['7', '2', '8'].map(localTicketId => ({ workflowId: 'other', localTicketId })),
  ])
  await f.assign('old-child', 'flow', ['7'])
  const child = await read('old-child')
  assert.deepEqual(child.handles, [{ workflowId: 'flow', localTicketId: '7' }])
  assert.ok(child.taskSource(child.handles[0]))
  assert.equal(child.taskSource({ workflowId: 'flow', localTicketId: '2' }), undefined)
  assert.equal(child.taskSource({ workflowId: 'other', localTicketId: '7' }), undefined)
  await f.assign('old-child', null)
  await assert.rejects(read('old-child'))
})

test('direct creation identity binds run edges; S counts all running descendants without exposing siblings to a member', async t => {
  const f = await fixture(t, { initialPolicy: policy(), known: true })
  await bindTasks(f, 'flow', ['1'])
  await f.assign('old-child', 'flow', ['1'])
  const a = f.agents.get('old-child')
  const b = actualAgent('new-child', { parent: 'root', managed: true })
  const nested = actualAgent('nested', { parent: b.id, managed: true })
  await f.created(b); await f.created(nested)
  a.status = 'idle'; b.status = nested.status = 'running'
  const direct = () => [a, b].map(agent => ({ id: agent.id, name: 'same', createdAt: agent.session.header.createdAt }))
  f.ports.deliveryDirectory = async () => direct()
  const facts = (id = 'root') => context(f, caller(id), id, cut => cut.facts())
  await f.event(b, 'subagent-start', { local: true, provider: 'spawn', runId: 'early' })
  const all = await facts()
  assert.equal(all.context.running, 2)
  assert.equal(all.context.known, true)
  assert.deepEqual([...all.members.keys()], [a.id, b.id])
  const original = all.members.get(b.id)
  assert.ok(original && original !== all.members.get(a.id))
  const run = all.context.members.find(m => m.memberRef === original)
  assert.equal(run.runId, 'early')
  assert.equal(run.running, true)
  assert.ok(run.startedAt > 0)
  const scoped = await facts(a.id)
  assert.deepEqual(scoped.context.members.map(m => m.memberRef), [all.members.get(a.id)])
  assert.equal(scoped.context.running, 0)
  await f.event(b, 'subagent-end', { local: true, provider: 'spawn', runId: 'early', stopReason: 'completed' })
  b.status = 'idle'
  const end = (await facts()).context.members.find(m => m.memberRef === original)
  assert.equal(end.stopReason, 'completed')
  assert.equal(end.startedAt, run.startedAt)
  assert.ok(end.endedAt >= run.startedAt)
  b.session.header.createdAt++
  const replacement = await facts()
  assert.notEqual(replacement.members.get(b.id), original)
  assert.ok(!replacement.context.members.some(m => m.runId))
})

test('a document change after the handle read fences a write and never falls back to historical references', async t => {
  const f = await fixture(t, { initialPolicy: policy() })
  await f.apply('put-workflow', { value: { title: 'Prior', axes: [] } })
  await f.apply('put-task-reference', { localTicketId: 'A', value: { locator: 'old', source: { kind: 'unverified' } } })
  await f.reopen()
  await bindTasks(f, 'flow', ['A'])
  let writes = 0
  const read = () => context(f, operator, 'root', cut => cut.facts())
  await assert.rejects(context(f, operator, 'root', async cut => {
    assert.deepEqual((await cut.facts()).context.handles, [{ workflowId: 'flow', localTicketId: 'A' }])
    const source = f.ports.readDeliverySource
    f.ports.readDeliverySource = async (...args) => ({ ...await source(...args), root: '/another' })
    return cut.commit(async () => { writes++ })
  }, true), { code: 'revision-conflict' })
  assert.equal(writes, 0)
  assert.deepEqual((await read()).context.handles, [])
  f.ports.readDeliverySource = async () => { throw Error('missing') }
  assert.deepEqual((await read()).context.handles, [])
})

test('losing source permission cannot turn known responsibilities into complete empty coverage', async t => {
  const f = await fixture(t, { initialPolicy: policy(), known: true })
  f.ports.deliveryDirectory = async () => []
  await bindTasks(f, 'flow', ['A'])
  const facts = () => context(f, operator, 'root', async cut => (await cut.facts()).context)
  assert.equal((await facts()).known, true)
  await f.save(policy(undefined, { tools: { window: false } }))
  const unavailable = await facts()
  assert.deepEqual(unavailable.handles, [])
  assert.equal(unavailable.known, false)
  await f.save(policy())
  assert.equal((await facts()).known, true)
})

test('an unavailable source cannot make the remaining mapped rows appear complete', async t => {
  const f = await fixture(t, { initialPolicy: policy(), known: true })
  f.ports.deliveryDirectory = async () => []
  await bindTasks(f, 'flow', ['A'])
  await bindTasks(f, 'flow', ['B'])
  const facts = () => context(f, operator, 'root', async cut => (await cut.facts()).context)
  assert.equal((await facts()).known, true)
  const read = f.ports.readDeliverySource
  f.ports.readDeliverySource = async (instance, source, ...args) => {
    if (source === 'plans/Fixture0/delivery.md') throw Error('unavailable')
    return read(instance, source, ...args)
  }
  const partial = await facts()
  assert.deepEqual(partial.handles, [{ workflowId: 'flow', localTicketId: 'B' }])
  assert.equal(partial.known, false)
})

test('membership replacement or lost directory proof invalidates the prepared candidate before a write', async t => {
  const f = await fixture(t, { initialPolicy: policy(), known: true })
  await f.read()
  const child = f.agents.get('old-child')
  let known = true, writes = 0
  f.ports.deliveryDirectory = async () => Object.assign([{ id: child.id, name: 'same', createdAt: child.session.header.createdAt }], { known })
  const stale = change => context(f, operator, 'root', async cut => {
    await cut.facts()
    change()
    return cut.commit(async () => { writes++ })
  }, true)
  await assert.rejects(stale(() => child.session.header.createdAt++), { code: 'revision-conflict' })
  await assert.rejects(stale(() => { known = false }), { code: 'revision-conflict' })
  assert.equal(writes, 0)
})

test('an unavailable native count keeps positive direct evidence but never proves a negative', async t => {
  const f = await fixture(t, { initialPolicy: policy() })
  await f.read()
  const a = f.agents.get('old-child')
  a.status = 'running'
  f.ports.deliveryDirectory = async () => [{ id: a.id, name: 'in scope', createdAt: a.session.header.createdAt }]
  f.ports.nativeSubagentActivity = async () => { throw new Error('source unavailable') }
  const { context: view } = await context(f, operator, 'root', cut => cut.facts())
  assert.equal(view.known, false)
  assert.equal(view.running, 1)
  assert.ok(view.members.some(m => m.running))
})

test('a delayed publication is valid after returning from the queue but not after identity or authority changes', async t => {
  const f = await fixture(t, { initialPolicy: policy() })
  await bindTasks(f, 'flow', ['A'])
  const publish = () => context(f, caller('root'), 'root', async cut => { await cut.facts(); return cut.current })
  const first = await publish()
  assert.equal(first(), true)
  await bindTasks(f, 'flow', ['B'])
  assert.equal(first(), false)
  const next = await publish()
  assert.equal(next(), true)
  await f.save(policy(undefined, { tools: { record: false } }))
  assert.equal(next(), false)
  await assert.rejects(publish(), { code: 'access-denied' })
  assert.ok(await context(f, operator, 'root', async cut => cut.current()))
})

test('a Team round trip invalidates an ordinary proof, even with the same Agent and no T window', async t => {
  const f = await fixture(t, { initialPolicy: policy({ enabled: false }) })
  await f.read()
  let mode = false, epoch = 0, writes = 0
  f.ports.teamState = () => mode ? { summary: { role: 'lead' }, token: 'lead' } : undefined
  f.ports.deliveryModeEpoch = () => epoch
  const read = () => context(f, operator, 'root', async cut => cut.proof)
  const initial = await read()
  await assert.rejects(context(f, operator, 'root', async cut => {
    mode = true; epoch++
    assert.equal(cut.current(), false)
    mode = false; epoch++
    await cut.commit(async () => { writes++ })
  }, true), { code: 'revision-conflict' })
  assert.equal(writes, 0)
  assert.notEqual(await read(), initial)
})
