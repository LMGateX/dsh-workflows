import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { setImmediate as tick } from 'node:timers/promises'
import { caller, deferred, fixture, mountedFixture, policy, signal } from './fixtures/runtime-host.mjs'

const workflow = { title: 'History identities', axes: [] }

const root = caller('root'), other = caller('other')
const text = messages => messages.map(message => message.content[0].text).join('')
const historyName = instance => 'history_' + createHash('sha256').update(instance.instrumentInstanceId).digest('hex').slice(0, 56)

async function prepareOwners(t, options) {
  const f = await fixture(t, { known: true, initialPolicy: policy(), ...options })
  for (const id of ['root', 'other']) await f.apply('put-workflow', { value: workflow }, id)
  const first = await f.read(), independent = await f.read('other')
  const history = f.units.get(historyName(first.instance))
 assert.ok(history, 'the owner’s existing history storage is open')
  return { f, first, independent, history }
}

function interceptCaptureRead(storage, lateFailure) {
  const entered = deferred(), release = deferred(), settled = deferred()
  const read = storage.read.bind(storage)
  let reads = 0
  storage.read = async (...args) => {
    // The first read belongs to current projection; only the second is catch-up.
    if (++reads !== 2) return read(...args)
    entered.resolve()
    try {
      await release.promise
      if (lateFailure) throw lateFailure
      return await read(...args)
    } finally { settled.resolve() }
  }
  return { entered, release, settled, get reads() { return reads } }
}

async function assertOtherProgress(f, independent) {
  const writing = f.runtime.seedLegacyIdentity(other, 'other', {
    operationId: 'independent-mutation', workflowId: 'flow', localTicketId: 'OTHER',
    action: 'put-task-reference', expectedRevision: independent.records.businessRevision, value: { source: { kind: 'unverified' }, locator: 'OTHER' },
  }, signal())
  const consuming = f.runtime.preStep(other, signal(), [], 'other:1')
  try {
    assert.match(text(await consuming), /Current runtime facts/, 'the independently registered owner is current before release')
    assert.equal((await writing).snapshot.taskReferences[0].localTicketId, 'OTHER')
  } catch (error) {
    void writing.catch(() => {})
    throw error
  }
}

test('window capture timeout releases the effects queue and leaves the source operation retryable', { timeout: 8000 }, async t => {
  const { f, independent, history } = await prepareOwners(t, { consumptionTimeoutMs: 350 })
  const swap = history.compareAndSwap.bind(history)
  const baseline = (await history.read()).revision
  history.compareAndSwap = async () => { throw new Error('derived window history missing before the test') }
  f.ports.nativeActivity = async () => ({ known: false, reason: 'new-knowledge', liveAgents: [...f.agents.values()] })
  await f.reopen()
  const current = await f.read()
  assert.ok(current.health.some(row => row.scope === 'history' && row.status === 'unknown'))
  assert.equal((await history.read()).revision, baseline)

  let writes = 0
  history.compareAndSwap = (...args) => { writes++; return swap(...args) }
  const gated = interceptCaptureRead(f.windowStorage)
  // The stable MemoryWindowStorage is already in use and has no backend opening step.
  f.ports.captureWindowStorage = () => ({ opened: f.windowStorage })
  const timings = []
  f.ports.reportConsumptionTiming = sample => timings.push(sample)
  const preparing = f.runtime.preStep(root, signal(), [], 'root:1')
  try {
    await Promise.race([gated.entered.promise, preparing.then(() => assert.fail('no preparation read entered'))])
    assert.deepEqual(await preparing, [])
    assert.equal(timings.at(-1)?.outcome, 'timeout')
    assert.equal(timings.at(-1)?.stage, 'projection')
    await assertOtherProgress(f, independent)
    assert.equal(writes, 0)
  } finally {
    gated.release.resolve()
    if (gated.reads >= 2) await gated.settled.promise
    await Promise.allSettled([preparing])
    await f.runtime.serializePolicyPermission(async () => {})
  }
  await tick()
  assert.equal(writes, 0, 'the abandoned capture must not start a late history write')
  assert.match(text(await f.runtime.preStep(root, signal(), [], 'root:2')), /Current runtime facts/)
  assert.equal(writes, 1)
  const captured = await f.runtime.historyAction(root, 'root', { action: 'query', query: { kind: 'runtime-knowledge' } }, signal())
  const detail = await f.runtime.historyAction(root, 'root', { action: 'detail', historyIds: captured.rows.map(row => row.historyId) }, signal())
  assert.equal(detail.rows.filter(row => JSON.stringify(row.snapshot).includes('new-knowledge')).length, 1)
  assert.equal(writes, 1)
})

test('legacy resource storage is not opened for projection, history or consumption', async t => {
  const { f, first, independent, history } = await prepareOwners(t, { consumptionTimeoutMs: 500 })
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
  await f.runtime.historyAction(root, 'root', { action: 'query', query: {} }, signal())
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
    const preparing = f.runtime.historyAction(root, 'root', query, control.signal)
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
      const current = await f.runtime.historyAction(root, 'root', query, signal())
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
