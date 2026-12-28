import assert from 'node:assert/strict'
import { mkdtemp, open, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { runNode, runPool } from './lib/test-pool.mjs'

// One cold install/upgrade chain is indivisible. Different profiles are not.
const separate = new Set([
  'skill-loader-upgrade', 'skill-loader-recovery', 'skill-loader-switch', 'delivery-web',
  'skill-loader-web', 'skill-loader-check',
].map(name => `tests/${name}.test.mjs`))

export async function plan(files, { release = false } = {}) {
  assert.ok(files.length, 'Empty test selection')
  assert.equal(new Set(files).size, files.length, 'Duplicate suite')
  const jobs = []
  for (const file of files) {
    if (!separate.has(file)) { jobs.push({ name: file, file }); continue }
    const { titles, isolatedTitles } = await import(pathToFileURL(file).href + '?plan')
    assert.ok(titles.length && titles.every(title => typeof title === 'string' && title.trim())
      && new Set(titles).size === titles.length, `Empty or duplicate Web case: ${file}`)
    for (const [index, title] of titles.entries()) jobs.push({
      name: `${file}: ${title}`, file, title, index, isolated: isolatedTitles?.has(title) ?? false,
    })
  }
  // Start long chains early, interleaving different types of setup.
  jobs.sort((a, b) => (a.index ?? Infinity) - (b.index ?? Infinity))
  return release ? (await import('./lib/release-tests.mjs')).releaseJobs(jobs) : jobs
}

export function validate(report, job, requireAll = process.env.DSH_TEST_REQUIRE_ALL === '1') {
  assert.ok(report.success && report.counts.tests > 0, `No successful test run: ${job.name}`)
  // Node can report the file itself as a pass when a pattern selects zero cases.
  assert.ok(report.names.length && !report.names.includes(job.file), `No cases selected: ${job.name}`)
  if (job.title) assert.deepEqual(report.names, [job.title], `Wrong selection: ${job.name}`)
  if (requireAll) {
    const { tests, passed, failed = 0, cancelled = 0, skipped = 0, todo = 0 } = report.counts
    assert.ok(passed === tests && !failed && !cancelled && !skipped && !todo, `Incomplete tests: ${job.name}`)
    assert.equal(new Set(report.names).size, report.names.length, `Duplicate test: ${job.name}`)
  }
  return report.counts
}

export function checkCoverage(jobs, results) {
  const id = ({ mode, file, title }) => JSON.stringify([mode, file, title])
  const expected = new Map(jobs.map(job => [id(job), job]))
  assert.ok(expected.size && expected.size === jobs.length, 'Empty or duplicate release plan')
  const observed = new Map()
  for (const result of results) {
    const key = id(result)
    assert.ok(expected.has(key) && !observed.has(key), `Unexpected or duplicate result: ${key}`)
    validate(result, expected.get(key), true)
    observed.set(key, result)
  }
  for (const [key, job] of expected) {
    assert.ok(['source', 'archive', 'package'].includes(job.mode), `Unknown test mode: ${job.mode}`)
    const result = observed.get(key)
    assert.ok(result, `Missing result: ${key}`)
    if (job.mode !== 'package') continue
    const source = observed.get(id({ ...job, mode: 'source' }))
    assert.ok(source, `Missing source run: ${job.name}`)
    assert.deepEqual(result.names.toSorted(), source.names.toSorted(), `Different package cases: ${job.name}`)
    assert.equal(result.counts.tests, source.counts.tests, `Different package test count: ${job.name}`)
  }
}

// These suites assert wall-clock budgets. Drain this small lane before launching
// CPU-heavy cold boots or competing compilation. Never relax a deadline or retry.
const timed = new Set([
  'runtime-write-coalescing', 'native-catalog-bound', 'native-catalog-shape',
  'worktree-observation-runtime', 'inbox-perf-web',
].map(name => `tests/${name}.test.mjs`))

export async function dispatch(jobs, run, options = {}) {
  const latency = [], general = []
  for (const job of jobs) {
    if (job.isolated || timed.has(job.file)) latency.push(job)
    else general.push(job)
  }
  if (!latency.length) return runPool(general, run, options)
  const failures = []
  try { await runPool(latency, run, { ...options, label: 'latency', maximum: 1 }) }
  catch (error) {
    if (!(error instanceof AggregateError)) throw error
    failures.push(...error.errors)
  }
  if (general.length) await runPool(general, run, options)
  if (failures.length) throw new AggregateError(failures, 'Latency checks failed')
}

async function main(args) {
  const release = args[0] === '--release'
  if (release) assert.ok(args.length === 2 && args[1].endsWith('.json') && !args[1].startsWith('-'),
    'Usage: --release REPORT.json (no subset)')
  const files = (await readdir('tests')).filter(file => file.endsWith('.test.mjs')).sort().map(file => 'tests/' + file)
  let selected = files
  if (!release && args.length) {
    selected = args[0] === '--files' ? args.slice(1) : args
    for (const file of selected) assert.ok(files.includes(file), `Unknown test suite: ${file}`)
  }
  const jobs = await plan(selected, { release })
  const dir = await mkdtemp(join(tmpdir(), 'workflows-tests-'))
  const totals = { tests: 0, passed: 0, failed: 0, cancelled: 0, skipped: 0, todo: 0 }
  const results = []
  let next = 0, output, packed, success = false
  try {
    if (release) {
      output = await open(args[1], 'wx', 0o600)
      packed = (await import('./lib/release-tests.mjs')).prepareRelease(dir)
    }
    await dispatch(jobs, async job => {
      const receipt = join(dir, `${++next}.json`)
      const selection = job.title ? ['--test-name-pattern=^' + RegExp.escape(job.title) + '$'] : []
      const env = release ? { ...process.env, DSH_TEST_REQUIRE_ALL: '1' } : process.env
      if (job.mode === 'package') Object.assign(env, packed.env)
      // A failed Node run can still have a complete summary. Keep the counts,
      // but never allow the reporter to override the process exit status.
      let failure, report
      try {
        await runNode(['--test', ...selection, '--test-reporter=spec', '--test-reporter-destination=stdout',
          '--test-reporter=./scripts/lib/case-reporter.mjs', '--test-reporter-destination=' + receipt, job.file], { env })
      } catch (error) { failure = error }
      try { report = JSON.parse(await readFile(receipt, 'utf8')) }
      catch (error) { throw failure ?? error }
      if (release) results.push({ ...report, file: job.file, mode: job.mode, title: job.title })
      for (const key in totals) totals[key] += report.counts[key]
      if (failure) throw failure
      validate(report, job, release || process.env.DSH_TEST_REQUIRE_ALL === '1')
    })
    if (release) checkCoverage(jobs, results)
    success = true
    console.log('[tests] complete', totals)
  } finally {
    try {
      if (output) await output.writeFile(JSON.stringify({ success, sha256: packed?.sha256, jobs, results, totals }, null, 2))
    } finally {
      await output?.close()
      await rm(dir, { recursive: true, force: true })
    }
  }
}

if (import.meta.main) await main(process.argv.slice(2))
