import assert from 'node:assert/strict'
import { test } from 'node:test'
import { deferred, mountedFixture, policy } from './fixtures/runtime-host.mjs'

const readers = {
  instruments: ports => ports.instrumentStorage.read('fixture-empty'),
  windows: ports => ports.windowStorage.read('fixture-empty'),
  resources: ports => ports.resourceStorage.read(),
}

for (const [name, readStorage] of Object.entries(readers)) test(`a mounted ${name} domain retries one ordinary failure and coalesces the new open`, async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const backend = f.ctx.storage.backend.get().kv
  const open = backend.open.bind(backend)
  const entered = deferred(), release = deferred()
  const failure = new Error('temporary fixture open failure')
  let attempts = 0
  backend.open = async descriptor => {
    if (descriptor.name === 'mattpocock_' + name) {
      if (++attempts === 1) throw failure
      entered.resolve()
      await release.promise
    }
    return open(descriptor)
  }
  const read = () => readStorage(f.mounted.ports)
  assert.deepEqual(await Promise.allSettled([read(), read()]), [
    { status: 'rejected', reason: failure },
    { status: 'rejected', reason: failure },
  ])
  assert.equal(attempts, 1)
  const first = read(), second = read()
  try {
    const result = await Promise.race([entered.promise.then(() => 'entered'), first.then(() => 'resolved', () => 'rejected')])
    assert.equal(result, 'entered')
    assert.equal(attempts, 2)
  } finally {
    release.resolve()
    await Promise.allSettled([first, second])
  }
  assert.deepEqual(await Promise.all([first, second, read()]), [undefined, undefined, undefined])
  assert.equal(attempts, 2)
})

test('a mounted domain with an invalid stored record does not reopen on demand', async t => {
  const f = await mountedFixture(t, { seedUnits: new Map([['mattpocock_resources', new Map([['resources', { revision: -1 }]])]]) })
  const backend = f.ctx.storage.backend.get().kv, open = backend.open.bind(backend)
  let attempts = 0
  backend.open = descriptor => {
    if (descriptor.name === 'mattpocock_resources') attempts++
    return open(descriptor)
  }
  for (let n = 0; n < 3; n++) await assert.rejects(readers.resources(f.mounted.ports), { code: 'invalid-record' })
  assert.equal(attempts, 1)
})

test('a late successful lazy open is released without reviving the disposed mount', async t => {
  const f = await mountedFixture(t)
  const backend = f.ctx.storage.backend.get().kv, open = backend.open.bind(backend)
  const entered = deferred(), release = deferred()
  let attempts = 0, closes = 0
  backend.open = async descriptor => {
    if (descriptor.name !== 'mattpocock_resources') return open(descriptor)
    attempts++
    entered.resolve()
    await release.promise
    const unit = await open(descriptor), close = unit.close.bind(unit)
    unit.close = async () => { closes++; await close() }
    return unit
  }
  const pending = readers.resources(f.mounted.ports)
  const rejected = assert.rejects(pending, { code: 'access-denied' })
  await entered.promise
  const shutdown = f.mounted.dispose()
  release.resolve()
  await Promise.all([rejected, shutdown])
  assert.equal(closes, 1)
  assert.equal(f.ctx.storageDomain.get('mattpocock_resources'), undefined)
  await assert.rejects(readers.resources(f.mounted.ports), { code: 'access-denied' })
  assert.equal(attempts, 1)
})
