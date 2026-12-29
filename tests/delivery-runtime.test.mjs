import assert from 'node:assert/strict'
import { test } from 'node:test'
import { caller, fixture, operator, policy, signal } from './fixtures/runtime-host.mjs'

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
  await assert.rejects(context(f, caller('old-child'), 'old-child', read))
  await assert.rejects(context(f, caller('other'), 'root', read))
  for (const role of ['lead', 'unknown']) {
    f.ports.teamState = () => ({ summary: { role }, token: role })
    await assert.rejects(context(f, caller('root'), 'root', read))
  }
  assert.deepEqual({ effects, tables }, { effects: 2, tables: 0 })
})

test('a delayed publication is valid after returning from the queue but not after identity or authority changes', async t => {
  const f = await fixture(t, { initialPolicy: policy() })
  await f.read()
  const publish = () => context(f, caller('root'), 'root', async cut => { assert.equal(cut.facts, undefined); return cut.current })
  const first = await publish()
  assert.equal(first(), true)
  await f.save(policy(undefined, { tools: { record: false } }))
  assert.equal(first(), false)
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
