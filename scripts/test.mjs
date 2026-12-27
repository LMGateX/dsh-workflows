import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { runNode, runPool } from './lib/test-pool.mjs'

// One cold install/upgrade chain is indivisible. Different profiles are not.
const separate = new Set([
  'skill-loader-upgrade', 'skill-loader-recovery', 'skill-loader-switch', 'delivery-web',
  'skill-loader-web', 'skill-loader-check',
].map(name => `tests/${name}.test.mjs`))

export async function plan(files) {
  assert.equal(new Set(files).size, files.length, 'Duplicate suite')
  const jobs = []
  for (const file of files) {
    if (!separate.has(file)) { jobs.push({ name: file, file }); continue }
    const { titles, isolatedTitles } = await import(pathToFileURL(file).href + '?plan')
    assert.ok(titles.length && new Set(titles).size === titles.length, `Empty or duplicate Web case: ${file}`)
    for (const [index, title] of titles.entries()) jobs.push({
      name: `${file}: ${title}`, file, title, index, isolated: isolatedTitles?.has(title) ?? false,
    })
  }
  // Start long chains early, interleaving different types of setup.
  return jobs.sort((a, b) => (a.index ?? Infinity) - (b.index ?? Infinity))
}

export function validate(report, job, requireAll = process.env.DSH_TEST_REQUIRE_ALL === '1') {
  assert.ok(report.success && report.counts.tests > 0, `No successful test run: ${job.name}`)
  // Node can report the file itself as a pass when a pattern selects zero cases.
  assert.ok(report.names.length && !report.names.includes(job.file), `No cases selected: ${job.name}`)
  if (job.title) assert.deepEqual(report.names, [job.title], `Wrong selection: ${job.name}`)
  if (requireAll) assert.equal(report.counts.passed, report.counts.tests, `Incomplete tests: ${job.name}`)
  return report.counts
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
  const files = (await readdir('tests')).filter(file => file.endsWith('.test.mjs')).sort().map(file => 'tests/' + file)
  for (const file of args) assert.ok(files.includes(file), `Unknown test suite: ${file}`)
  const jobs = await plan(args.length ? args : files)
  const dir = await mkdtemp(join(tmpdir(), 'workflows-tests-'))
  const totals = { tests: 0, passed: 0, failed: 0, cancelled: 0, skipped: 0, todo: 0 }
  let next = 0
  try {
    await dispatch(jobs, async job => {
      const receipt = join(dir, `${++next}.json`)
      const selection = job.title ? ['--test-name-pattern=^' + RegExp.escape(job.title) + '$'] : []
      await runNode(['--test', ...selection, '--test-reporter=spec', '--test-reporter-destination=stdout',
        '--test-reporter=./scripts/lib/case-reporter.mjs', '--test-reporter-destination=' + receipt, job.file])
      const counts = validate(JSON.parse(await readFile(receipt, 'utf8')), job)
      for (const key in totals) totals[key] += counts[key]
    })
    console.log('[tests] complete', totals)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

if (import.meta.main) await main(process.argv.slice(2))
