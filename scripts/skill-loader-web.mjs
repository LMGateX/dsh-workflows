import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdtemp, readFile, realpath, rm, statfs, writeFile } from 'node:fs/promises'
import { basename, isAbsolute, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'

const run = promisify(execFile)
const version = '0.3.0-rc.4'

// One private HOME across several actual CLI processes. A worker exports
// async function exercise(ctx, input, load) and returns JSON-safe observations.
export async function isolatedWeb(t) {
  const base = process.env.TMPDIR
  assert(base && isAbsolute(base), 'set TMPDIR to a dedicated disk directory')
  const path = await realpath(base)
  assert(path !== '/tmp' && !path.startsWith('/tmp/') && (await statfs(path)).type !== 0x01021994)
  const host = await realpath(process.env.DSH_CONTROLS_HOST_ROOT)
  const manifest = JSON.parse(await readFile(join(host, 'package.json'), 'utf8'))
  assert.equal(manifest.name, '@deepseek-ai/dsh')
  assert.equal(manifest.version, version)
  const home = await mkdtemp(join(path, 'skill-loader-web-'))
  t.after(async () => {
    assert.equal(await realpath(home), home)
    await rm(home, { recursive: true })
  })
  let sequence = 0
  return { home, async cold(worker, input = {}) {
    const output = join(home, `observation-${++sequence}.json`)
    const env = { PATH: process.env.PATH, HOME: home, DSH_HOME: join(home, '.dsh'),
      TMPDIR: home, TMP: home, TEMP: home, DSH_CONTROLS_HOST_ROOT: host,
      DSH_TELEMETRY_DISABLED: '1', NO_UPDATE_NOTIFIER: '1', CI: 'true' }
    await run(process.execPath, [fileURLToPath(import.meta.url), worker.href, JSON.stringify(input), output],
      { cwd: home, env, timeout: 90000 })
    return JSON.parse(await readFile(output, 'utf8'))
  } }
}

async function main(worker, json, output) {
  const { HOME: home, DSH_HOME, DSH_CONTROLS_HOST_ROOT: host } = process.env
  assert.equal(process.cwd(), home)
  assert.equal(home, process.env.TMPDIR)
  assert.match(basename(home), /^skill-loader-web-[a-zA-Z0-9]{6}$/)
  assert.equal(DSH_HOME, join(home, '.dsh'))
  const sdk = createRequire(join(host, 'package.json'))
  const load = name => import(pathToFileURL(sdk.resolve('@deepseek-ai/dsh-' + name)))
  const { runProfile } = await import(pathToFileURL(join(host, 'lib/profile-boot.js')))
  const { createLaunchEnvironmentSnapshot } = await load('launch-environment')
  const input = JSON.parse(json)
  // Preserve both official layers, the registry, all presets, HMR and manager.
  // No HTTP listener, title request, model fallback or external model adapters.
  const disabled = ['webserver', 'web-runtime', 'modules', 'client-hmr', 'session-title-llm',
    'llm-pi-ai', 'llm-deepseek', 'llm-deepseek-account', 'llm-retry', 'agent-default-model']
  const overlay = join(home, 'offline.patch.yml')
  const patches = disabled.map(id => ({ id, disabled: true }))
  const { prepare, exercise } = await import(worker)
  const extra = await prepare?.(input, load, sdk) ?? []
  await writeFile(overlay, JSON.stringify([...extra, ...patches]))
  const { ctx } = await runProfile({ profile: 'web', args: [], patchFiles: [overlay],
    environment: createLaunchEnvironmentSnapshot([{ source: 'process', values: process.env }]) })
  try {
    assert.equal(ctx.get('webServer'), undefined)
    assert.deepEqual(ctx.profileContext.startedBundles.slice(0, 2), ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'])
    const observation = await exercise(ctx, input, load)
    await writeFile(output, JSON.stringify(observation), { flag: 'wx' })
  } finally { await ctx.fiber.dispose() }
}

if (import.meta.main) await main(...process.argv.slice(2))
