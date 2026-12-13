import assert from 'node:assert/strict'
import { test } from 'node:test'
import { actualAgent, core, fixture, operator, signal } from './fixtures/runtime-host.mjs'

async function coldChildren(t, count) {
  const f = await fixture(t)
  const controls = new core.WorkspaceControls(f.controlsStorage, f.ports.authority)
  const ids = Array.from({ length: count }, (_, i) => `cold-${i}`)
  const revisions = new Map(), denied = new Set()
  for (const id of ids) {
    const child = actualAgent(id, { parent: 'root', managed: true })
    f.agents.set(id, child)
    await controls.ensureSession(operator.principalId, id)
    f.cold.set(id, child); f.agents.delete(id)
  }
  let stats = 0
  const persistence = { identity: Symbol('prepared session source'), async stat(id, options) {
    options?.signal?.throwIfAborted()
    stats++
    if (denied.has(id)) throw new Error('cold source is unavailable')
    const child = f.cold.get(id)
    return child && { header: child.session.header, revision: revisions.get(id) ?? `revision:${id}` }
  } }
  f.ctx.get = name => name === 'sessionPersistence' ? persistence : undefined
  const observe = f.ctx.sessionQuery.observeSession
  f.ctx.sessionQuery.observeSession = async (id, options) => {
    options.signal?.throwIfAborted()
    return { ...await observe(id, options), source: 'prepared', revision: revisions.get(id) ?? `revision:${id}` }
  }
  async function poll(versions = new Map()) {
    const rows = []
    // Multiple real batches form a lap; the public wire is bounded to 32 members.
    for (let i = 0; i < ids.length; i += 16) {
      const sessions = ids.slice(i, i + 16).map(sessionId => ({ sessionId,
        ...(versions.has(sessionId) ? { version: versions.get(sessionId) } : {}) }))
      rows.push(...(await f.runtime.readSummaries(operator, { sessions }, signal())).rows)
    }
    assert.deepEqual(rows.map(row => row.sessionId), ids)
    return rows
  }
  const counts = () => ({ observed: f.observations.filter(id => !id.startsWith('released:')),
    released: f.observations.filter(id => id.startsWith('released:')).map(id => id.slice('released:'.length)) })
  return { ...f, ids, revisions, denied, poll, counts, get stats() { return stats } }
}

for (const count of [64, 65, 96]) test(`stable same-order Runtime polling of ${count} cold children does not reread prepared logs`, async t => {
  const f = await coldChildren(t, count)
  const first = await f.poll()
  assert(first.every(row => row.status === 'current'))
  assert.deepEqual(f.counts(), { observed: f.ids, released: f.ids })
  const versions = new Map(first.map(row => [row.sessionId, row.version]))
  f.observations.length = 0
  const stats = f.stats
  for (let lap = 0; lap < 2; lap++) {
    assert((await f.poll(versions)).every(row => row.status === 'unchanged'))
  }
  t.diagnostic(JSON.stringify({ coldChildren: count, steadyLaps: 2, steadyStats: f.stats - stats, steadyObservations: f.counts().observed.length }))
  assert.ok(f.stats - stats >= 6 * count, 'each member still checks current source health')
  assert.equal(f.counts().observed.length, 0, 'stable iterations do not thrash the cache')
  assert.equal(f.counts().released.length, 0)
  if (count === 96) {
    const [changed, unavailable] = [f.ids[31], f.ids[63]]
    f.revisions.set(changed, 'prepared-replacement')
    f.denied.add(unavailable)
    const revised = (await f.poll(versions)).filter(row => row.status !== 'unchanged')
    assert.deepEqual(revised.map(row => [row.sessionId, row.status]), [[unavailable, 'unavailable']])
    assert.deepEqual(f.counts(), { observed: [changed], released: [changed] })

    f.revisions.set(changed, 'before-observation')
    const observe = f.ctx.sessionQuery.observeSession
    let replace = true
    f.ctx.sessionQuery.observeSession = async (id, options) => {
      const cut = await observe(id, options)
      if (id === changed && replace) { replace = false; f.revisions.set(changed, 'after-observation') }
      return cut
    }
    const readChanged = async () => (await f.runtime.readSummaries(operator, {
      sessions: [{ sessionId: changed, version: versions.get(changed) }],
    }, signal())).rows[0]
    assert.deepEqual(await readChanged(), { sessionId: changed, status: 'unavailable', reason: 'access-denied' })
    assert.equal((await readChanged()).status, 'unchanged', 'the next current revision must be observed again')
    assert.deepEqual(f.counts(), { observed: [changed, changed, changed], released: [changed, changed, changed] })
  }
})

test('one-use cold identity scan does not evict the recurring Runtime cohort or retain the scan', async t => {
  const f = await coldChildren(t, 96)
  const versions = new Map((await f.poll()).map(row => [row.sessionId, row.version]))
  assert((await f.poll(versions)).every(row => row.status === 'unchanged'))
  const scan = Array.from({ length: 384 }, (_, i) => `scan-${i}`)
  const control = signal()
  f.cold.set('scan-parent', actualAgent('scan-parent', { parent: 'root', managed: true }))
  for (const id of scan) {
    f.cold.set(id, actualAgent(id, { parent: 'scan-parent', managed: true }))
    // A one-use scan can revisit a leaf and its shared cold ancestor within the same item.
    for (let check = 0; check < 3; check++) {
      assert.deepEqual(await f.ports.authority.resolveSession(id, control), { kind: 'managed-child', parentSessionId: 'scan-parent' })
      assert.equal((await f.ports.authority.resolveSession('scan-parent', control)).kind, 'managed-child')
    }
  }
  const before = f.counts().observed.length
  assert((await f.poll(versions)).every(row => row.status === 'unchanged'))
  assert.equal(f.counts().observed.length, before, 'a one-pass scan cannot displace the repeatedly used cohort')
  await f.ports.authority.resolveSession(scan[0], control)
  assert.equal(f.counts().observed.at(-1), scan[0], 'the scan is not retained without bound')
  assert.equal(f.counts().observed.length, before + 1)
  // Another genuinely recurring working set may replace protected entries, but cannot grow it without bound.
  for (let i = 0; i < 192; i += 32) {
    for (let lap = 0; lap < 2; lap++) {
      for (const id of scan.slice(i, i + 32)) await f.ports.authority.resolveSession(id, control)
    }
  }
  const beforeEvicted = f.counts().observed.length
  await f.ports.authority.resolveSession(f.ids[0], control)
  assert.equal(f.counts().observed.length, beforeEvicted + 1, 'the protected tier has a finite budget')
  assert.deepEqual(f.counts().released, f.counts().observed)
})
