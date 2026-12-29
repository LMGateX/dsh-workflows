import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { setImmediate as tick } from 'node:timers/promises'
import { seedLegacyHistory, operator, caller, deferred, fixture, mountedFixture, policy, signal } from './fixtures/runtime-host.mjs'

const workflow = { title: 'History identities', axes: [] }

const root = caller('root')
const historyName = instance => 'history_' + createHash('sha256').update(instance.instrumentInstanceId).digest('hex').slice(0, 56)

async function prepareOwners(t, options) {
  const f = await fixture(t, { known: true, initialPolicy: policy(), ...options })
  for (const id of ['root', 'other']) await f.apply('put-workflow', { value: workflow }, id)
  const first = await f.read(), independent = await f.read('other')
  await seedLegacyHistory(f)
  const history = f.units.get(historyName(first.instance))
 assert.ok(history, 'the owner’s existing history storage is open')
  return { f, first, independent, history }
}

test('legacy resource storage is not opened for projection, history or consumption', async t => {
  const { f, first, history } = await prepareOwners(t, { consumptionTimeoutMs: 500 })
  const resource = {
    resourceId: 'uncaptured-resource', controlWorkspaceId: first.instance.controlWorkspaceId, ownerInstanceId: first.instance.instrumentInstanceId,
    identity: {
      repositoryPath: '/fixture/repo', root: '/fixture', path: '/fixture/tree',
      gitCommonDir: '/fixture/repo/.git', gitCommonDirIdentity: 'common', gitDir: '/fixture/repo/.git/worktrees/tree',
      gitDirIdentity: 'private-tree', pathIdentity: 'tree', rootIdentity: 'root', branchRef: 'refs/heads/tree',
      branchOwned: true, ownership: 'owned', baseOid: 'a'.repeat(40),
    },
    status: 'retained', business: { status: 'retryable resource state' }, businessAuthorId: 'agent:root',
    references: [], retireRequest: null, entrancesClosed: false, nativeColdResumeClosed: false, diagnostic: null,
  }
  assert.equal(await f.resourceStorage.compareAndSwap(0, { schemaVersion: 1, revision: 1, resources: [resource], leases: [] }), true)
  const read = f.resourceStorage.read.bind(f.resourceStorage)
  let reads = 0
  f.resourceStorage.read = async () => { reads++; return read() }
  await f.reopen()
  await f.read()
  await f.runtime.preStep(root, signal(), [], 'root:1')
  await f.runtime.historyAction(operator, 'root', { action: 'query', query: {} }, signal())
  assert.equal(reads, 0)
  assert.deepEqual((await read()).resources, [resource])
  assert.doesNotMatch(JSON.stringify(await history.read()), /uncaptured-resource/)
})

{
  const name = 'windows', port = 'captureWindowStorage'
  test(`mounted cold ${name} open retains the effects queue and aborts before the first journal read`, { timeout: 8000 }, async t => {
    const entered = deferred(), release = deferred()
    let opens = 0, journalReads = 0
    const f = await mountedFixture(t, { configureBeforeMount({ ctx }) {
      const facility = ctx.storageDomain, open = facility.open.bind(facility)
      facility.open = async (spec, ...args) => {
        if (spec.name !== 'workflows_' + name) return open(spec, ...args)
        opens++
        entered.resolve()
        await release.promise
        const domain = await open(spec, ...args)
        const table = domain.table('records'), get = table.get.bind(table)
        table.get = (...keys) => { journalReads++; return get(...keys) }
        return domain
      }
    } })
    await f.saveEnabledFixturePolicy(policy({ enabled: false }))
    assert.equal(opens, 0, 'mount and policy setup have not opened this source')
    const control = new AbortController(), reason = new Error(`cancel caller during ${name} initialization`)
    const query = { action: 'query', query: {} }
    const preparing = f.runtime.historyAction(operator, 'root', query, control.signal)
    let finished = false, next = false, barrier
    const pending = preparing.finally(() => { finished = true })
    void pending.catch(() => {})
    try {
      await Promise.race([entered.promise, pending.then(() => assert.fail('no lazy initialization entered'))])
      const access = f.mounted.ports[port]()
      assert.ok(access.opening, 'a pending opener is not proof of a pure read')
      assert.equal(f.mounted.ports[port]().opening, access.opening)
      const rejected = assert.rejects(pending, error => error === reason)
      control.abort(reason)
      barrier = f.runtime.serializePolicyPermission(async () => { next = true })
      await tick()
      assert.equal(finished, false, 'an in-flight open is not raced against abort')
      assert.equal(next, false, 'a requested effect waits for cold initialization')
      release.resolve()
      await rejected
      await barrier
      assert.equal(journalReads, 0, 'abort must be checked before the newly opened source is read')
      const storage = await access.opening
      assert.equal(f.mounted.ports[port]().opened, storage)
      const current = await f.runtime.historyAction(operator, 'root', query, signal())
      assert.deepEqual(current.sourceRefresh, { status: 'current', failures: [] })
      assert.ok(journalReads > 0)
      assert.equal(opens, 1)
      assert.equal(f.mounted.ports[port]().opened, storage)
    } finally {
      release.resolve()
      await Promise.allSettled([pending, barrier])
    }
  })
}
