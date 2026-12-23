// External pinned Playwright Test lives beside PLAYWRIGHT_BROWSERS_PATH.
// Run with the same TMPDIR, DSH_CONTROLS_HOST_ROOT and archive pair as switch.mjs.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdtemp, realpath, rm, statfs } from 'node:fs/promises'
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
  const result = spawnSync(process.execPath, [runtime.resolve('@playwright/test/cli'), 'test', '-c', config,
    '--reporter', `list,${complete}`], {
    // Sixteen serial journeys each boot at least one private Web profile.
    // Leave room for cold installation while retaining per-case deadlines.
    stdio: 'inherit', cwd: home, timeout: 900000, env: {
      PATH: process.env.PATH, HOME: home, TMPDIR: home, TEMP: home, TMP: home, CI: 'true',
      PLAYWRIGHT_BROWSERS_PATH: browsers, DSH_CONTROLS_HOST_ROOT: process.env.DSH_CONTROLS_HOST_ROOT,
      DSH_CONTROLS_TARBALL: process.env.DSH_CONTROLS_TARBALL,
      DSH_CONTROLS_TARBALL_SHA256: process.env.DSH_CONTROLS_TARBALL_SHA256,
    },
  })
  if (result.error) throw result.error
  process.exitCode = result.status ?? 1
} finally {
  assert.equal(await realpath(home), home)
  await rm(home, { recursive: true })
}
