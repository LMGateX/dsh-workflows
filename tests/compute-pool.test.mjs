import assert from 'node:assert/strict'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { ComputePool } from '../lib/compute/pool.js'
import { capacity } from '../lib/compute/resources.js'

test('headroom respects quota, competing CPU load and memory pressure', () => {
  const system = { parallelism: 16, quota: 6.5, idle: 1, bytes: 4 * 1024 ** 3 }
  const limit = capacity(system)
  assert.ok(limit > 1 && limit <= 6)
  assert.ok(capacity({ ...system, idle: 0.1 }) < limit)
  assert.equal(capacity({ ...system, bytes: 20 * 1024 ** 2 }), 0)
  assert.equal(capacity({ ...system, quota: 0.5 }), 1)
})

const roomy = () => ({ parallelism: 4, quota: 4, idle: 1, bytes: 2 ** 30 })
const batch = (from = 0) => ({ kind: 'inbox-index', codes: Uint8Array.of(0, 1, 1, 3, 2), from,
  startSeq: 0, closed: false, intervals: [] })

test('worker takes exclusive input and returns only ordered replay coordinates', async t => {
  const pool = new ComputePool({ probe: roomy })
  t.after(() => pool.dispose())
  const input = batch(80)
  const pending = pool.run(input, { lane: 'one' })
  assert.equal(input.codes.byteLength, 0)
  assert.deepEqual(await pending, { kind: 'inbox-index', from: 80, end: 85, offsets: Uint32Array.of(1, 3, 4) })
  assert.equal(pool.stats().completed, 1)
})

test('new lanes get a turn before a busy producer takes another slice', async t => {
  const pool = new ComputePool({ probe: () => ({ ...roomy(), quota: 1 }) })
  t.after(() => pool.dispose())
  const order = []
  await Promise.all(['a', 'a', 'a', 'b', 'c'].map((lane, i) =>
    pool.run(batch(i), { lane }).then(plan => order.push(plan.from))))
  assert.deepEqual(order, [0, 3, 4, 1, 2])
  assert.equal(pool.stats().peak, 1)
})

async function until(condition) {
  const deadline = performance.now() + 4000
  while (!condition()) {
    assert.ok(performance.now() < deadline, 'pool failed to converge')
    await delay(10)
  }
}

test('concurrent inbox batches execute on multiple workers, pressure retires them, idle reaches zero', async t => {
  let system = roomy()
  const pool = new ComputePool({ probe: () => system, idleMs: 1000 })
  t.after(() => pool.dispose())
  assert.equal(pool.stats().workers, 0)
  await Promise.all(Array.from({ length: 8 }, async (_, i) => {
    for (let j = 0; j < 8; j++) {
      const codes = new Uint8Array(65536)
      codes.fill(3, 65000)
      const plan = await pool.run({ ...batch(), codes }, { lane: `reader-${i}` })
      assert.equal(plan.offsets.length, 536)
    }
  }))
  const stats = pool.stats()
  assert.equal(stats.completed, 64)
  assert.ok(stats.contributors >= 2 && stats.peak <= 3)
  assert.ok(stats.workerCpuUs > 0)
  system = { ...system, quota: 1 }
  await until(() => pool.stats().workers === 1)
  await until(() => pool.stats().workers === 0)
})

test('aborts cancel queued and active slices; disposal closes admission and drains workers', async () => {
  const pool = new ComputePool({ probe: roomy })
  const a = new AbortController(), b = new AbortController()
  const canceled = promise => assert.rejects(promise, { name: 'AbortError' })
  const active = canceled(pool.run(batch(), { lane: 'a', signal: a.signal }))
  const queued = canceled(pool.run(batch(), { lane: 'a', signal: b.signal }))
  b.abort()
  a.abort()
  await Promise.all([active, queued])
  const pending = canceled(pool.run(batch(), { lane: 'b' }))
  await Promise.all([pool.dispose(), pool.dispose(), pending])
  await canceled(pool.run(batch(), { lane: 'b' }))
  const { workers, active: running, queued: waiting, completed } = pool.stats()
  assert.deepEqual([workers, running, waiting, completed], [0, 0, 0, 0])
})

test('bounded admission rejects excess work and partial views before transfer', async t => {
  const pool = new ComputePool({ probe: roomy })
  t.after(() => pool.dispose())
  const options = { lane: 'x' }
  const codes = new Uint8Array(65537)
  await assert.rejects(pool.run({ ...batch(), codes }, options), /invalid-compute-input/)
  await assert.rejects(pool.run({ ...batch(), codes: codes.subarray(1) }, options), /invalid-compute-input/)
  const accepted = Array.from({ length: 9 }, () => pool.run(batch(), options))
  const refused = batch()
  await assert.rejects(pool.run(refused, options), /compute-unavailable/)
  assert.equal(refused.codes.byteLength, 5)
  await Promise.all(accepted)
})

test('worker failure rejects work and cooldown prevents a restart storm', async t => {
  const pool = new ComputePool({ probe: roomy, workerURL: new URL('data:text/javascript,process.exit(1)') })
  t.after(() => pool.dispose())
  const options = { lane: 'x' }
  await Promise.all([
    assert.rejects(pool.run(batch(), options), /compute-failed/),
    assert.rejects(pool.run(batch(), options), /compute-unavailable/),
  ])
  await assert.rejects(pool.run(batch(), options), /compute-unavailable/)
  assert.equal(pool.stats().failed, 1)
})

test('a silent worker cannot hold a lane indefinitely', async t => {
  const pool = new ComputePool({ probe: roomy, timeoutMs: 100, workerURL: new URL('data:text/javascript,setInterval(()=>{},1000)') })
  t.after(() => pool.dispose())
  await assert.rejects(pool.run(batch(), { lane: 'x' }), /compute-timeout/)
  await until(() => pool.stats().workers === 0)
})

test('insufficient headroom leaves the host free to use its sliced fallback', async t => {
  const pool = new ComputePool({ probe: () => ({ ...roomy(), bytes: 0 }) })
  t.after(() => pool.dispose())
  await assert.rejects(pool.run(batch(), { lane: 'x' }), /compute-unavailable/)
  assert.equal(pool.stats().peak, 0)
})

test('workers receive neither the parent environment, lane identity nor caller extras', async t => {
  const source = [
    "import { parentPort } from 'node:worker_threads'",
    "parentPort.on('message', ({ id, input, ...metadata }) => {",
    "  if (Object.keys(process.env).length || Object.keys(metadata).length || input.extra || input.intervals[0].extra) process.exit(1)",
    "  parentPort.postMessage({ id, start: 0, end: 0, cpuUs: 0, result: { kind: input.kind, from: 0, end: 5, offsets: new Uint32Array() } })",
    "})",
  ].join('\n')
  const pool = new ComputePool({ probe: roomy, workerURL: new URL(`data:text/javascript,${encodeURIComponent(source)}`) })
  t.after(() => pool.dispose())
  const input = { ...batch(), extra: 'private', intervals: [{ from: 0, end: 1, extra: 'private' }] }
  assert.equal((await pool.run(input, { lane: 'private' })).end, 5)
})

// WORKFLOWS_COMPUTE_BENCH=1 node --test tests/compute-pool.test.mjs
// Explicit capacity check: requires real multicore headroom, not a portable latency gate.
if (process.env.WORKFLOWS_COMPUTE_BENCH === '1') test('eight readers use more than one CPU with the production probe', async t => {
  const { indexBatch } = await import('../lib/controls/delivery-index-batch.js')
  const pool = new ComputePool()
  t.after(() => pool.dispose())
  const events = new Uint8Array(65536)
  let seed = 29
  for (let i = 0; i < events.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    events[i] = seed >>> 30
  }
  const task = () => ({ ...batch(), codes: events.slice() })
  const expected = indexBatch(task())
  async function run(count) {
    for (let j = 0; j < count; j++) {
      const plans = await Promise.all(Array.from({ length: 8 }, (_, i) => pool.run(task(), { lane: String(i) })))
      for (const plan of plans) assert.deepEqual(plan, expected)
    }
  }
  await run(20)
  const before = pool.stats(), start = performance.now(), main = process.threadCpuUsage(), total = process.cpuUsage()
  await run(60)
  const wallMs = performance.now() - start, host = process.threadCpuUsage(main), all = process.cpuUsage(total)
  const after = pool.stats(), workerMs = (after.workerCpuUs - before.workerCpuUs) / 1000
  t.diagnostic(JSON.stringify({ wallMs, workerMs, mainMs: (host.user + host.system) / 1000,
    processMs: (all.user + all.system) / 1000, workers: after.workers, jobs: after.completed - before.completed,
    bytesIn: after.bytesIn - before.bytesIn, bytesOut: after.bytesOut - before.bytesOut,
    queueMsPerJob: (after.queueMs - before.queueMs) / 480 }))
  assert.equal(after.completed - before.completed, 480)
  assert.ok(workerMs > wallMs)
})
