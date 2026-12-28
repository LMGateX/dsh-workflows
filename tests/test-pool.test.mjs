import assert from 'node:assert/strict'
import test from 'node:test'
import { admission, runPool } from '../scripts/lib/test-pool.mjs'

const quiet = { parallelism: 64, quota: Infinity, idle: 0.9, bytes: 32 * 1024 ** 3, io: 0, memory: 0 }

test('sustained spare capacity expands the test pool; pressure stops new starts, not running work', () => {
  const decide = admission({ maximum: 18, memoryMiB: 1024 })
  let size = decide(quiet, 0)
  assert.ok(size > 0 && size < 18)
  for (let i = 0; i < 20; i++) size = decide(quiet, size)
  assert.equal(size, 18)
  for (const pressure of [{ idle: 0.2 }, { io: 15 }, { memory: 4 }, { bytes: 80 * 1024 ** 2 }]) {
    assert.equal(decide({ ...quiet, ...pressure }, size), 0)
    assert.ok(decide(quiet, 0) < size, 'resume gradually after pressure')
  }
  for (let i = 0; i < 10; i++) assert.ok(decide({ ...quiet, quota: 2.5 }, 1) <= 2)
  assert.equal(decide({ ...quiet, parallelism: 1 }, 0), 1)
})

test('backpressure drains active work, resumes exactly once, and reports a failing case without hiding the rest', async () => {
  const started = [], finished = [], limits = []
  const { promise: gate, resolve: release } = Promise.withResolvers()
  let tick = 0, held = true
  const jobs = ['a', 'b', 'c', 'd']
  await assert.rejects(runPool(jobs, async name => {
    started.push(name)
    if (name === 'a' || name === 'b') await gate
    else assert.ok(!held)
    finished.push(name)
    if (name === 'c') throw new Error('case failed')
  }, { maximum: 2, interval: 5, log: line => limits.push(line), sample() {
    if (++tick === 2) { release(); return { ...quiet, idle: 0.1 } }
    if (tick === 3) held = false
    return quiet
  } }), /1 test jobs failed/)
  assert.deepEqual(started, jobs)
  assert.deepEqual(finished.sort(), jobs)
  assert.ok(limits.some(line => line.includes('limit=0')))
})

test('bad limits, empty selections and sustained memory pressure cannot produce a successful run', async () => {
  assert.throws(() => admission({ maximum: 'no' }), /positive integer/)
  await assert.rejects(runPool([], assert.fail), /Empty/)
  await assert.rejects(runPool(['a'], assert.fail, { waitLimit: 0, log() {}, sample: () => ({ ...quiet, bytes: 0 }) }), /did not run/)
})

test('the release plan dispatches every upgrade as an independent case, retaining ordinary files', async () => {
  const { plan } = await import('../scripts/test.mjs')
  const jobs = await plan(['tests/engine-gate.test.mjs', 'tests/skill-loader-upgrade.test.mjs'])
  assert.equal(jobs.filter(job => !job.title).length, 1)
  const upgrades = jobs.filter(job => job.title)
  assert.equal(upgrades.length, 27)
  assert.equal(new Set(upgrades.map(job => job.title)).size, 27)
  assert.ok(upgrades.some(job => job.title.startsWith('Web upgrades 0.27.1 directly')))
  assert.ok(upgrades.some(job => job.title.startsWith('Web upgrades 0.28.0 directly')))
  assert.ok(upgrades.some(job => job.title.startsWith('a disabled 0.28.0 installation stays disabled')))
  assert.ok(upgrades.some(job => job.title.startsWith('Web upgrades 0.29.0 directly to 0.30.0')))
  assert.ok(upgrades.some(job => job.title.startsWith('a disabled 0.29.0 installation stays disabled')))
  assert.ok(upgrades.some(job => job.title.startsWith('Web upgrades 0.29.1 directly to 0.30.0')))
  assert.ok(upgrades.some(job => job.title.startsWith('a disabled 0.29.1 installation stays disabled')))
  assert.ok(upgrades.some(job => job.title.startsWith('Web upgrades 0.29.2 directly to 0.30.0')))
  assert.ok(upgrades.some(job => job.title.startsWith('a disabled 0.29.2 installation stays disabled')))
  await assert.rejects(plan(['tests/engine-gate.test.mjs', 'tests/engine-gate.test.mjs']), /Duplicate/)
})

test('a Web release needs exactly one passing result for every discovered journey', async () => {
  const { checkCoverage } = await import('./fixtures/skill-loader-web/delivery-browser-report.mjs')
  const cases = ['one', 'two']
  checkCoverage(cases, ['two', 'one'])
  for (const ids of [['one'], ['one', 'one'], ['one', 'extra'], ['two', 'one', 'two']]) {
    assert.throws(() => checkCoverage(cases, ids), /coverage/)
  }
  assert.throws(() => checkCoverage([], []), /coverage/)
})

test('the Node summary rejects file-only passes, unrelated cases and hidden skips in strict runs', async () => {
  const { validate } = await import('../scripts/test.mjs')
  const job = { file: 'tests/sample.test.mjs', title: 'upgrade A', name: 'upgrade A' }
  const report = { success: true, names: ['upgrade A'], counts: { tests: 1, passed: 1 } }
  assert.equal(validate(report, job).passed, 1)
  assert.throws(() => validate({ ...report, names: [job.file] }, job), /No cases/)
  assert.throws(() => validate({ ...report, names: ['upgrade B'] }, job), /Wrong selection/)
  const optional = { ...report, counts: { tests: 1, passed: 0, skipped: 1 } }
  assert.equal(validate(optional, job, false).skipped, 1)
  assert.throws(() => validate(optional, job, true), /Incomplete/)
})

test('wall-clock checks run before the general pool without competing with cold Web installs', async () => {
  const { plan, dispatch } = await import('../scripts/test.mjs')
  const files = ['tests/engine-gate.test.mjs', 'tests/runtime-write-coalescing.test.mjs', 'tests/native-catalog-bound.test.mjs']
  const observed = []
  await dispatch(await plan(files), async job => {
    observed.push(job.file)
    if (job.file === files[0]) assert.equal(observed.length, 3)
  }, { sample: () => quiet, log() {} })
  assert.deepEqual(observed, [files[1], files[2], files[0]])
})

test('the reserve plus less than one job cannot admit work, even when the queue is idle', () => {
  const decide = admission({ maximum: 4, memoryMiB: 960 })
  for (const available of [256, 257, 1215]) {
    const sample = { ...quiet, parallelism: 4, bytes: available * 1024 ** 2 }
    assert.equal(decide(sample, 0), 0)
    assert.equal(decide(sample, 2), 0)
  }
  assert.equal(decide({ ...quiet, parallelism: 4, bytes: 1216 * 1024 ** 2 }, 0), 1)
})

test('a high fan-out Web step settles before bulk cold starts; other delivery journeys stay parallel', async () => {
  const { plan, dispatch } = await import('../scripts/test.mjs')
  const jobs = await plan(['tests/delivery-web.test.mjs'])
  const log = []
  await dispatch(jobs, async job => { log.push(job.title) }, { log() {}, sample: () => quiet })
  assert.match(log[0], /^eleven child settlements/)
  assert.equal(new Set(log).size, jobs.length)
  assert.equal(log.length, jobs.length)
  assert.equal(jobs.filter(job => job.isolated).length, 1)
})
