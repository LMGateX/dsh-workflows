import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { capacity, ComputePool, indexBatch, roomy } from './fixtures/compiled-compute.mjs'

test('headroom respects quota, competing CPU load and memory pressure', () => {
  const system = { parallelism: 16, quota: 6.5, idle: 1, bytes: 4 * 1024 ** 3 }
  const limit = capacity(system)
  assert.ok(limit > 1 && limit <= 6)
  assert.ok(capacity({ ...system, idle: 0.1 }) < limit)
  assert.equal(capacity({ ...system, bytes: 20 * 1024 ** 2 }), 0)
  assert.equal(capacity({ ...system, quota: 0.5 }), 1)
})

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

const mapping = { workflowId: 'demo', batch: 'spring', source: 'work.yaml', section: 'root',
  rows: 'items', key: ['plan', 'node'], revision: 'version', handles: {}, display: { stage: 'events[].kind' },
  occupancy: { acquire: ['start'], release: ['done'], retain: [], idle: [], overlay: ['hold', 'lifted'] } }
const options = lane => ({ lane, signal: new AbortController().signal })

test('a legacy release term may leave a hold active when work starts again', async t => {
  const pool = new ComputePool({ probe: roomy })
  t.after(() => pool.dispose())
  const prior = { ...mapping, occupancy: { acquire: ['start'], release: ['blocked'], retain: [], idle: [], overlay: [] } }
  const events = ['start', 'blocked', 'start'].map(kind => ({ kind }))
  const text = JSON.stringify({ plan: 'spring', version: 1, items: [{ node: 'A', events }] })
  const result = await pool.project(text, prior, true, options('legacy'))
  assert.equal(result.rows[0].stage, 'start')
  assert.equal(result.rows[0].status, 'blocked')
  assert.deepEqual(result.progress, { completed: 0, inProgress: 0, blocked: 1 })
  assert.equal((await pool.project(text, prior, false, options('current'))).rows[0].status, 'inProgress')
})

test('delivery workers honor the legacy pause flag and return the full projection', async t => {
  const pool = new ComputePool({ probe: roomy })
  t.after(() => pool.dispose())
  const text = 'plan: spring\nversion: 4\nitems: [{node: A, events: [{kind: start}, {kind: hold}]}]'
  const result = await pool.project(text, mapping, true, options('book'))
  const hash = createHash('sha256').update(text).digest('hex')
  assert.deepEqual(result, { hash, revision: 4, progress: { inProgress: 0, completed: 0, blocked: 1 },
    rows: [{ workflowId: 'demo', batch: 'spring', localTicketId: 'spring/A', node: 'A', title: null,
      owner: null, stage: 'hold', status: 'blocked', reason: null }] })
  assert.equal(pool.stats().completed, 1)
})

test('invalid documents reject only their own job without disclosing data or draining inbox work', async t => {
  const pool = new ComputePool({ probe: () => ({ ...roomy(), quota: 1 }) })
  t.after(() => pool.dispose())
  const text = 'plan: spring\nversion: 4\nitems: [{node: A, events: [{kind: privateText}]}]'
  await Promise.all([
    assert.rejects(pool.project(text, mapping, false, options('book')),
      { name: 'ControlsError', code: 'invalid-input', message: 'unknown or inconsistent occupancy at row 1 event 1' }),
    pool.run(batch(), { lane: 'mail' }).then(result => assert.equal(result.end, 5)),
  ])
  await assert.rejects(pool.project('plan: [privateText', mapping, false, options('book')),
    { code: 'invalid-input', message: 'invalid delivery data' })
  assert.equal(pool.stats().failed, 0)
})

const control = { workflowId: 'demo', batch: 'spring', source: 'work.yaml', section: 'root', mode: 'control' }
const grouped = { workflowId: 'demo', batch: 'spring', source: 'work.yaml', section: 'root', projection: {
  batch: 'plan', groups: 'events', publication: 'published_in', items: 'items', sequence: 'seq',
  node: 'node', stage: 'kind', id: 'id', title: 'label',
  states: { label: ['display'], hold: ['hold'] },
} }
function journal(label, count) {
  const holds = [15, 36, 61, 61]
  const items = Array.from({ length: count }, (_, i) => {
    const held = holds[i - 112]
    return { seq: i + 1, id: 'P:' + (i + 1), node: 'A' + (held ?? i % 112 + 1), label, kind: held ? 'hold' : 'display' }
  })
  return JSON.stringify({ schema: 'delivery-reference/1', source: 'P', role: 'P', plan: 'spring',
    events: [{ published_in: 1, items }] })
}

test('a full publication fits the worker budget and retains the meaning of a control binding', async t => {
  const pool = new ComputePool({ probe: roomy })
  t.after(() => pool.dispose())
  const text = journal('publication'.repeat(12), 4096)
  assert.ok(Buffer.byteLength(text) < 1024 ** 2)
  const { rows, progress, revision } = await pool.project(text, control, false, options('control'))
  assert.deepEqual([rows.length, progress, revision], [112, null, 1])
  assert.ok(rows.every(row => row.status === 'reference'))
})

test('independent delivery sources use multiple workers while the host ticks, then retire', async t => {
  const bench = process.env.WORKFLOWS_COMPUTE_BENCH === '1'
  const pool = new ComputePool({ ...(bench ? {} : { probe: roomy }), idleMs: 250 })
  t.after(() => pool.dispose())
  const texts = Array.from({ length: 6 }, (_, i) => journal(`title-${i}`, bench ? 2048 : 512))
  let beats = 0, lateMs = 0
  const start = performance.now(), main = process.threadCpuUsage()
  let last = start
  const tick = () => {
    const now = performance.now()
    lateMs = Math.max(lateMs, now - last - 4)
    last = now
  }
  const timer = setInterval(() => { tick(); beats++ }, 4)
  try {
    await Promise.all(texts.map(async (text, i) => {
      const result = await pool.project(text, { ...grouped, source: `book-${i}.yaml` }, false, options(`book-${i}`))
      assert.equal(result.progress, null)
      assert.equal(result.rows.length, 112)
      assert.deepEqual(result.rows.filter(row => row.status === 'blocked').map(row => row.node), ['A15', 'A36', 'A61'])
      assert.equal(result.rows.filter(row => row.status === 'reference').length, 109)
      assert.equal(result.rows[1].title, `title-${i}`)
    }))
  } finally { clearInterval(timer) }
  tick()
  const wallMs = last - start, cpu = process.threadCpuUsage(main)
  const { contributors, completed, workerCpuUs, peak } = pool.stats()
  t.diagnostic(JSON.stringify({ contributors, peak, completed, wallMs, mainMs: (cpu.user + cpu.system) / 1000,
    workerMs: workerCpuUs / 1000, beats, lateMs }))
  assert.equal(completed, texts.length)
  assert.ok(contributors >= 2 && beats > 1 && workerCpuUs > 0)
  if (bench) assert.ok(workerCpuUs / 1000 > wallMs)
  await until(() => pool.stats().workers === 0)
})

test('a crashed projection worker neither retries on the host nor closes inbox admission', async t => {
  const pool = new ComputePool({ probe: () => ({ ...roomy(), quota: 1 }),
    workerURL: new URL('data:text/javascript,process.exit(1)') })
  t.after(() => pool.dispose())
  const project = () => pool.project(journal('A', 3), grouped, false, options('books'))
  // The inbox must reach its own worker even when the projection worker dies.
  await Promise.all([
    assert.rejects(project(), /compute-failed/),
    assert.rejects(project(), /compute-unavailable/),
    assert.rejects(pool.run(batch(), { lane: 'mail' }), /compute-failed/),
  ])
  assert.equal(pool.stats().failed, 2)
})

test('a low-memory host still admits inbox slices but not parser heaps', async t => {
  const pool = new ComputePool({ probe: () => ({ ...roomy(), bytes: 256 * 1024 ** 2 }) })
  t.after(() => pool.dispose())
  await assert.rejects(pool.project(journal('A', 3), grouped, false, options('books')), /compute-unavailable/)
  assert.equal(pool.stats().peak, 0)
  assert.equal((await pool.run(batch(), { lane: 'mail' })).end, 5)
})

test('a burst of projections leaves room for inbox admission and aborts discard queued and active results', async t => {
  const pool = new ComputePool({ probe: () => ({ ...roomy(), quota: 1 }) })
  t.after(() => pool.dispose())
  const text = journal('A', 3)
  const controllers = Array.from({ length: 65 }, () => new AbortController())
  const pending = Promise.allSettled(controllers.map(({ signal }, i) =>
    pool.project(text, grouped, false, { lane: `book-${i}`, signal })))
  const mail = pool.run(batch(), { lane: 'mail' })
  for (const c of controllers) c.abort()
  assert.equal((await mail).end, 5)
  const results = await pending
  assert.ok(results.every(r => r.status === 'rejected'))
  assert.ok(results.filter(r => r.reason.name === 'AbortError').length > 1)
  assert.ok(results.some(r => r.reason.message === 'compute-unavailable'))
  assert.equal(pool.stats().completed, 1)
})

const row = { workflowId: 'demo', batch: 'spring', node: 'A', localTicketId: 'spring/A',
  status: 'inProgress', stage: 'start', title: null, owner: null, reason: null }
const value = { rows: [row], revision: 1, hash: 'a'.repeat(64), progress: { completed: 0, inProgress: 1, blocked: 0 } }

function reply(t, map, result) {
  const source = [
    "import { parentPort } from 'node:worker_threads'",
    "parentPort.on('message', ({ id }) => {",
    `  parentPort.postMessage({ id, start: 0, end: 0, cpuUs: 0, result: ${JSON.stringify(result)} })`,
    "})",
  ].join('\n')
  const pool = new ComputePool({ probe: roomy, workerURL: new URL(`data:text/javascript,${encodeURIComponent(source)}`) })
  t.after(() => pool.dispose())
  return pool.project(journal('A', 1), map, false, options('books'))
}

const unknown = { ...row, status: 'reference', stage: 'display', title: 'A' }
const reference = { ...value, rows: [unknown], progress: null }
const empty = { ...value, rows: [], progress: { completed: 0, inProgress: 0, blocked: 0 } }
for (const [fault, map, projection] of [
  ['a complete count for an unknown row', grouped, { ...value, rows: [unknown] }],
  ['a reference row for a table', mapping, { ...value, rows: [{ ...row, status: 'reference' }], progress: null }],
  ['a non-segment node', mapping, { ...value, rows: [{ ...row, node: 'A/B', localTicketId: 'spring/A/B' }] }],
  ['an unresolved handle', { ...mapping, handles: { B: 'spring/B' } }, value],
  ['an undeclared table stage', mapping, { ...value, rows: [{ ...row, stage: 'display' }] }],
  ['an undeclared grouped stage', grouped, { ...reference, rows: [{ ...unknown, stage: 'claimed' }] }],
  ['an undeclared control stage', control, { ...reference, rows: [{ ...unknown, stage: 'start' }] }],
  ['extra raw projection fields', mapping, { ...value, raw: 'private' }],
  ['extra raw row fields', mapping, { ...value, rows: [{ ...row, raw: 'private' }] }],
  ['extra raw counts', mapping, { ...value, progress: { ...value.progress, raw: 'private' } }],
  ['an empty table', mapping, empty],
  ['a zero table revision', mapping, { ...value, revision: 0 }],
  ['an empty control journal', control, { ...empty, progress: null }],
  ['a control journal without publications', control, { ...reference, revision: 0 }],
  ['grouped rows without publications', grouped, { ...reference, revision: 0 }],
  ['a publication without rows', grouped, empty],
  ['an impossible publication count', grouped, { ...reference, revision: 4097 }],
  ['a control owner', control, { ...reference, rows: [{ ...unknown, owner: 'someone' }] }],
  ['a title without a selector', mapping, { ...value, rows: [{ ...row, title: 'private' }] }],
  ['a reason without a selector or pause', mapping, { ...value, rows: [{ ...row, reason: 'private' }] }],
  ['progress when only labels and holds are mapped', grouped, { ...value, rows: [{ ...row, stage: 'display' }] }],
  ['idle without any idle rule', mapping, { ...empty, rows: [{ ...row, status: 'idle' }] }],
]) test(`a worker cannot return ${fault}`, async t => {
  await assert.rejects(reply(t, map, { kind: 'delivery', value: projection }), /compute-failed/)
})

for (const result of [{ kind: 'delivery', value }, { kind: 'invalid-input', message: 'invalid delivery data' }]) {
  test(`a worker cannot attach extra fields to ${result.kind} replies`, async t => {
    await assert.rejects(reply(t, mapping, { ...result, raw: 'private' }), /compute-failed/)
  })
}

test('an empty grouped source is a complete observation at revision zero', async t => {
  const pool = new ComputePool({ probe: roomy })
  t.after(() => pool.dispose())
  const { rows, progress, revision } = await pool.project('plan: spring\nevents: []', grouped, false, options('empty'))
  assert.deepEqual({ rows, progress, revision }, { rows: [], progress: empty.progress, revision: 0 })
})

// Both terms exist in the rule and each fabricated count agrees with its row.
const paired = { ...grouped, projection: { ...grouped.projection, target: 'target', states: {
  ...grouped.projection.states, completed: ['return_verified'], inProgress: ['start'], idle: ['waiting'],
  lift: ['lift'], transfer: ['transfer'], ignore: ['info'],
} } }
const tablePairs = { ...mapping, occupancy: { ...mapping.occupancy, idle: ['waiting'] } }
for (const [map, stage, status] of [
  [paired, 'display', 'completed'], [paired, 'display', 'idle'], [paired, 'info', 'inProgress'],
  [paired, 'transfer', 'completed'], [paired, 'lift', 'completed'], [paired, 'start', 'completed'],
  [paired, 'waiting', 'inProgress'], [paired, 'return_verified', 'blocked'], [paired, 'start', 'reference'],
  [paired, 'hold', 'completed'], [paired, 'hold', 'reference'], [paired, 'return_verified', 'inProgress'],
  [tablePairs, 'done', 'inProgress'], [tablePairs, 'start', 'completed'], [tablePairs, 'waiting', 'completed'],
  [tablePairs, 'done', 'blocked'], [tablePairs, 'hold', 'inProgress'],
]) test(`worker rejects a contradictory ${map === paired ? 'grouped' : 'table'} ${stage} / ${status} pair`, async t => {
  const progress = status === 'reference' ? null : { completed: 0, inProgress: 0, blocked: 0 }
  if (progress && status !== 'idle') progress[status]++
  const hash = createHash('sha256').update(journal('A', 1)).digest('hex')
  const rows = [{ ...row, node: 'A1', localTicketId: 'spring/A1', stage, status, reason: status === 'blocked' ? '[P:1] —' : null }]
  await assert.rejects(reply(t, map, { kind: 'delivery', value: { hash, revision: 1, rows, progress } }), /compute-failed/)
})

test('a pause can mask the stage preserved across a transfer', async t => {
  const pool = new ComputePool({ probe: roomy })
  t.after(() => pool.dispose())
  const projection = { ...grouped.projection, owner: 'person',
    states: { inProgress: ['start'], hold: ['hold'], transfer: ['move'] } }
  const items = ['start', 'hold', 'move'].map((kind, i) => ({ kind, seq: i + 1, id: `P:${i + 1}`,
    node: 'A', person: i === 2 ? 'next' : 'first' }))
  const text = JSON.stringify({ plan: 'spring', events: [{ published_in: 1, items }] })
  const { rows } = await pool.project(text, { ...grouped, projection }, false, options('transfer'))
  assert.deepEqual(rows, [{ ...row, status: 'blocked', owner: 'next', reason: '[P:2] —' }])
})

test('a worker cannot forward a multiline diagnostic as an input error', async t => {
  const result = { kind: 'invalid-input', message: 'invalid data\nprivate' }
  await assert.rejects(reply(t, mapping, result), /compute-failed/)
})

test('oversized UTF-8 and extra private mapping fields never reach a worker', async t => {
  const pool = new ComputePool({ probe: roomy })
  t.after(() => pool.dispose())
  const invalid = { code: 'invalid-input' }
  await assert.rejects(pool.project('文'.repeat(350000), grouped, false, options('books')), invalid)
  const projection = { ...grouped.projection, extra: 'private' }
  await assert.rejects(pool.project(journal('A', 1), { ...grouped, projection }, false, options('books')), invalid)
  assert.equal(pool.stats().peak, 0)
})

test('on one core a late inbox slice gets a turn before the next independent publication', async t => {
  const pool = new ComputePool({ probe: () => ({ ...roomy(), quota: 1 }) })
  t.after(() => pool.dispose())
  const order = []
  const project = lane => pool.project(journal('A', 3), grouped, false, options(lane)).then(() => order.push(lane))
  await Promise.all([
    project('first'), project('second'), project('third'),
    pool.run(batch(), { lane: 'mail-1' }).then(() => order.push('mail-1')),
    pool.run(batch(), { lane: 'mail-2' }).then(() => order.push('mail-2')),
  ])
  assert.deepEqual(order, ['first', 'mail-1', 'second', 'mail-2', 'third'])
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
  await assert.rejects(pool.project(journal('A', 3), grouped, false, options('book')), /compute-timeout/)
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
