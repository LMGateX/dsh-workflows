import assert from 'node:assert/strict'
import test from 'node:test'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmod, copyFile, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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
  const full = process.env.DSH_UPGRADE_MATRIX === 'all'
  assert.equal(upgrades.length, full ? 47 : 32)
  assert.equal(new Set(upgrades.map(job => job.title)).size, upgrades.length)
  for (const version of ['0.16.0', '0.17.0', '0.18.1', '0.19.0', '0.20.0', '0.22.0', '0.25.1', '0.27.1', '0.29.2', '0.30.0', '0.31.0', '0.32.0', '0.33.0', '0.34.0', '0.35.0', '0.36.0', '0.36.1', '0.37.0', '0.38.0']) {
    assert.ok(upgrades.some(job => job.title.startsWith(`Web upgrades ${version} directly to 0.38.1 `)))
  }
  for (const version of ['0.27.1', '0.29.2', '0.31.0', '0.32.0', '0.33.0', '0.34.0', '0.35.0', '0.36.0', '0.36.1', '0.37.0', '0.38.0']) {
    assert.ok(upgrades.some(job => job.title.startsWith(`a disabled ${version} installation stays disabled`)))
  }
  assert.ok(upgrades.some(job => job.title.includes('disabled 0.18.1')))
  assert.ok(upgrades.some(job => job.title.startsWith('Web refreshes 0.23.0')))
  assert.equal(upgrades.some(job => job.title.startsWith('Web upgrades 0.29.1 ')), full)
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

async function testProject(t) {
  const cwd = await mkdtemp(join(tmpdir(), 'test-selection-'))
  t.after(() => rm(cwd, { recursive: true, force: true }))
  await mkdir(join(cwd, 'tests'))
  await mkdir(join(cwd, 'scripts/lib'), { recursive: true })
  await copyFile('scripts/lib/case-reporter.mjs', join(cwd, 'scripts/lib/case-reporter.mjs'))
  const env = { PATH: process.env.PATH, TMPDIR: cwd, TMP: cwd, TEMP: cwd, DSH_TEST_MAX_JOBS: '1', DSH_TEST_REQUIRE_ALL: '0' }
  const run = (...args) => spawnSync(process.execPath, [join(process.cwd(), 'scripts/test.mjs'), ...args],
    { cwd, env, encoding: 'utf8' })
  return { cwd, env, run }
}

test('daily selection runs only exact suites; empty, unknown and duplicate requests fail', async t => {
  const { cwd, run } = await testProject(t)
  const suite = 'tests/one.test.mjs'
  await writeFile(join(cwd, suite), `import test from 'node:test'; test('selected once', () => {})`)
  await writeFile(join(cwd, 'tests/one-more.test.mjs'), `throw new Error('unexpected suite')`)
  for (const args of [[suite], ['--files', suite]]) {
    const result = run(...args)
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.stdout.match(/selected once/g)?.length, 1)
  }
  for (const args of [[], ['tests/one'], [suite, suite], [suite, 'tests/missing.test.mjs']]) {
    const result = run('--files', ...args)
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /Empty|Unknown|Duplicate/)
    assert.doesNotMatch(result.stdout, /selected once/)
  }
  const all = run()
  assert.notEqual(all.status, 0)
  assert.match(all.stdout, /selected once/)
  assert.match(all.stdout, /unexpected suite/)
})

test('release rechecks only package-sensitive suites, including indirect Host, client, compute and guide consumers', async () => {
  const { plan } = await import('../scripts/test.mjs')
  const both = ['client-settings-dom', 'client-input-progress', 'client-navigation-native', 'client-delivery',
    'compute-pool', 'delivery-map', 'inbox-perf', 'delivery-store', 'workflow-authoring-provider', 'bilingual-bundles']
  const files = [...both, 'engine-gate', 'upgrade-host', 'plugin-manager-compatibility', 'delivery-web', 'skill-loader-upgrade']
    .map(name => `tests/${name}.test.mjs`)
  const ordinary = await plan(files)
  const release = await plan(files, { release: true })
  assert.deepEqual(release.filter(job => job.mode !== 'package').map(job => job.name), ordinary.map(job => job.name))
  assert.deepEqual(release.filter(job => job.mode === 'package').map(job => job.file).sort(),
    both.map(name => `tests/${name}.test.mjs`).sort())
  assert.deepEqual([...new Set(release.filter(job => job.mode === 'archive').map(job => job.file))].sort(),
    ['tests/delivery-web.test.mjs', 'tests/plugin-manager-compatibility.test.mjs', 'tests/skill-loader-upgrade.test.mjs'])
  await assert.rejects(plan([], { release: true }), /Empty/)
})

test('release requires one exact receipt per planned mode and the same cases on both paths', async () => {
  const { checkCoverage } = await import('../scripts/test.mjs')
  const source = { mode: 'source', file: 'tests/fixture.test.mjs' }
  const packed = { ...source, mode: 'package' }
  const jobs = [source, packed]
  const pass = { names: ['first', 'second'], counts: { tests: 2, passed: 2 }, success: true }
  const a = { ...source, ...pass }, b = { ...packed, ...pass }
  checkCoverage(jobs, [b, a])
  for (const wrong of [[a], [a, a], [a, b, b], [a, { ...b, mode: 'other' }], [a, { ...b, title: 'extra' }],
    [a, { ...b, names: ['first', 'other'] }], [a, { ...b, names: ['first', 'first'] }],
    [a, { ...b, counts: { tests: 2, passed: 2, skipped: 1 } }]]) {
    assert.throws(() => checkCoverage(jobs, wrong))
  }
  assert.throws(() => checkCoverage([], []))
  assert.throws(() => checkCoverage([source, source], [a, a]))
  assert.throws(() => checkCoverage([{ ...source, mode: 'other' }], [{ ...a, mode: 'other' }]))
})

test('one release command isolates source and package reads, runs archive consumers once and reports actual results', async t => {
  const { cwd, env, run } = await testProject(t)
  await mkdir(join(cwd, 'node_modules'))
  await symlink(await realpath('node_modules/yaml'), join(cwd, 'node_modules/yaml'), 'dir')
  await mkdir(join(cwd, 'package/lib'), { recursive: true })
  await copyFile('package.json', join(cwd, 'package/package.json'))
  await writeFile(join(cwd, 'package/lib/client.js'), 'packed client')
  await writeFile(join(cwd, 'package/lib/host.js'), 'packed host')
  const tgz = join(cwd, 'release.tgz')
  execFileSync('tar', ['-czf', tgz, 'package'], { cwd })
  await chmod(tgz, 0o444)
  const sha256 = createHash('sha256').update(await readFile(tgz)).digest('hex')
  Object.assign(env, { DSH_CONTROLS_TARBALL: tgz })
  const suite = async (name, body) => writeFile(join(cwd, `tests/${name}.test.mjs`), [
    `import test from 'node:test'`, `import { appendFileSync, readFileSync } from 'node:fs'`,
    `test('${name}', async () => { ${body} })`,
  ].join('\n'))
  await suite('plain', `appendFileSync('trace', 'plain;')`)
  await suite('install', `appendFileSync('trace', process.env.DSH_CONTROLS_TARBALL_SHA256 + ';')`)
  await writeFile(join(cwd, 'tests/input.mjs'), `
    const { DSH_MATTPOCOCK_BUNDLE_ROOT: host, DSH_CONTROLS_CLIENT_BUNDLE: client } = process.env
    export { host, client }
  `)
  await writeFile(join(cwd, 'tests/shared.mjs'), `export * from './input.mjs'`)
  await suite('mixed', `
    const { host, client } = await import('./shared.mjs')
    const text = path => readFileSync(path, 'utf8')
    appendFileSync('trace', host || client ? text(host + '/lib/host.js') + '+' + text(client) + ';' : 'source;')
  `)
  const report = join(cwd, 'receipt.json')
  Object.assign(env, { DSH_CONTROLS_TARBALL_SHA256: '0'.repeat(64) })
  assert.match(run('--release', 'mismatch.json').stderr, /checksum mismatch/)
  Object.assign(env, { DSH_CONTROLS_TARBALL_SHA256: sha256 })
  const result = run('--release', report)
  assert.equal(result.status, 0, result.stderr)
  assert.match(run('--release', report).stderr, /EEXIST/)
  const observed = JSON.parse(await readFile(report, 'utf8'))
  assert.equal(observed.sha256, sha256)
  assert.equal(observed.success, true)
  assert.equal(observed.totals.passed, 4)
  assert.equal(observed.jobs.length, 4)
  assert.equal(observed.results.length, 4)
  assert.deepEqual((await readFile(join(cwd, 'trace'), 'utf8')).split(';').sort(),
    ['', 'plain', 'source', 'packed host+packed client', sha256].sort())

  await writeFile(join(cwd, 'tests/incomplete.test.mjs'), [
    `import test from 'node:test'`, `test.skip('not exercised', () => {})`,
    `test('known failure', () => { throw new Error('bad suite') })`,
  ].join('\n'))
  await writeFile(join(cwd, 'tests/skip.test.mjs'), `import test from 'node:test'; test.skip('no run', () => {})`)
  const bad = run('--release', 'bad.json')
  assert.match(bad.stderr, /Incomplete tests: tests\/skip.test.mjs/)
  assert.notEqual(bad.status, 0)
  const failed = JSON.parse(await readFile(join(cwd, 'bad.json'), 'utf8'))
  assert.equal(failed.success, false)
  assert.equal(failed.totals.failed, 1)
  assert.equal(failed.totals.skipped, 2)
  assert.equal(failed.results.length, 6)
})

test('release cannot be narrowed, confused with a suite path, or run without an archive identity', async t => {
  const { cwd, run } = await testProject(t)
  function rejected(args, reason) {
    const result = run('--release', ...args)
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, reason)
  }
  rejected([], /Usage/)
  rejected(['tests/unknown.test.mjs'], /Usage/)
  rejected(['report.json', 'tests/one.test.mjs'], /Usage/)
  rejected(['report.json'], /Empty/)
  await writeFile(join(cwd, 'tests/one.test.mjs'), `throw new Error('must not start')`)
  rejected(['report.json'], /DSH_CONTROLS_TARBALL/)
})
