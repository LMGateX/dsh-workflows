// External pinned Playwright Test lives beside PLAYWRIGHT_BROWSERS_PATH.
// Run with the same TMPDIR, DSH_CONTROLS_HOST_ROOT and archive pair as switch.mjs.
import assert from 'node:assert/strict'
import { runNode, runPool } from './lib/test-pool.mjs'
import { checkCoverage } from '../tests/fixtures/skill-loader-web/delivery-browser-report.mjs'
import { createRequire } from 'node:module'
import { mkdir, mkdtemp, readFile, realpath, rm, statfs } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const { TMPDIR, PLAYWRIGHT_BROWSERS_PATH: browsers } = process.env
assert(isAbsolute(TMPDIR) && isAbsolute(browsers))
const disk = await realpath(TMPDIR)
assert(disk !== '/tmp' && !disk.startsWith('/tmp/') && (await statfs(disk)).type !== 0x01021994)
const runtime = createRequire(join(browsers, '../package.json'))
for (const name of ['@playwright/test', 'playwright', 'playwright-core']) {
  assert.equal(runtime(name + '/package.json').version, '1.66.1')
}
const home = await mkdtemp(join(disk, 'browser-'))
try {
  const config = fileURLToPath(new URL('../tests/fixtures/skill-loader-web/browser-config.mjs', import.meta.url))
  const complete = fileURLToPath(new URL('../tests/fixtures/skill-loader-web/delivery-browser-report.mjs', import.meta.url))
  const cli = runtime.resolve('@playwright/test/cli')
  const run = async (name, selection) => {
    const path = join(home, name)
    await mkdir(path, { mode: 0o700 })
    const output = join(path, 'journeys.json')
    await runNode([cli, 'test', '-c', config, '--fully-parallel', '--workers=1',
      '--reporter', `list,${complete}`, selection], {
      cwd: path, timeout: 240_000, env: {
        PATH: process.env.PATH, HOME: path, TMPDIR: path, TEMP: path, TMP: path, CI: 'true',
        PLAYWRIGHT_BROWSERS_PATH: browsers, DSH_CONTROLS_HOST_ROOT: process.env.DSH_CONTROLS_HOST_ROOT,
        DSH_CONTROLS_TARBALL: process.env.DSH_CONTROLS_TARBALL,
        DSH_CONTROLS_TARBALL_SHA256: process.env.DSH_CONTROLS_TARBALL_SHA256,
        DSH_TEST_RECEIPT: output, DSH_TEST_DISCOVERY: name === 'plan' ? '1' : '0',
      },
    })
    return JSON.parse(await readFile(output, 'utf8'))
  }
  // Let the pinned Playwright CLI discover and partition, not a second parser.
  const expected = await run('plan', '--list')
  const completed = []
  await runPool(expected.map((_, i) => i + 1), async index => {
    const ids = await run(`shard-${index}`, `--shard=${index}/${expected.length}`)
    completed.push(...ids)
  }, { label: 'browser', maximum: process.env.DSH_TEST_MAX_JOBS ?? 10, memoryMiB: 2048 })
  checkCoverage(expected, completed)
  console.log(`[browser] ${completed.length} passed; every discovered journey ran once`)
} finally {
  assert.equal(await realpath(home), home)
  await rm(home, { recursive: true })
}
