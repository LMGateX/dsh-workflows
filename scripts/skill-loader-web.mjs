import assert from 'node:assert/strict'
import { execFile, fork } from 'node:child_process'
import { once } from 'node:events'
import { createRequire } from 'node:module'
import { mkdtemp, readFile, realpath, rm, statfs, writeFile } from 'node:fs/promises'
import { basename, isAbsolute, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { dshVersion, verifyCli } from './lib/release.mjs'

const run = promisify(execFile)

const cliRoots = new Map([
  [dshVersion, 'DSH_CONTROLS_HOST_ROOT'],
  ['0.4.1-alpha.1', 'DSH_CONTROLS_041_ALPHA1_HOST_ROOT'],
  ['0.4.0-rc.1', 'DSH_CONTROLS_RC1_HOST_ROOT'],
  ['0.4.0-alpha.2', 'DSH_CONTROLS_ALPHA2_HOST_ROOT'],
  ['0.4.0-alpha.1', 'DSH_CONTROLS_ALPHA1_HOST_ROOT'],
  ['0.3.0-rc.4', 'DSH_CONTROLS_OLD_HOST_ROOT'],
])

export function webHostRoot(version, env = process.env) {
  const key = cliRoots.get(version)
  assert(key, `unexpected Web CLI: ${version}`)
  assert(env[key], `set ${key} to the original DSH ${version} CLI root`)
  return verifyCli(env[key], version).root
}

// One private HOME across several actual CLI processes. A worker exports
// async function exercise(ctx, input, load) and returns JSON-safe observations.
export async function isolatedWeb(t) {
  const base = process.env.TMPDIR
  assert(base && isAbsolute(base), 'set TMPDIR to a dedicated disk directory')
  const path = await realpath(base)
  assert(path !== '/tmp' && !path.startsWith('/tmp/') && (await statfs(path)).type !== 0x01021994)
  const host = webHostRoot(dshVersion)
  const home = await mkdtemp(join(path, 'skill-loader-web-'))
  t.after(async () => {
    assert.equal(await realpath(home), home)
    await rm(home, { recursive: true })
  })
  let sequence = 0
  const env = { PATH: process.env.PATH, HOME: home, DSH_HOME: join(home, '.dsh'),
    TMPDIR: home, TMP: home, TEMP: home, DSH_CONTROLS_HOST_ROOT: host,
    DSH_TELEMETRY_DISABLED: '1', NO_UPDATE_NOTIFIER: '1', CI: 'true' }
  return { home, async cold(worker, input = {}) {
    const output = join(home, `observation-${++sequence}.json`)
    await run(process.execPath, [fileURLToPath(import.meta.url), worker.href, JSON.stringify(input), output],
      { cwd: home, env, timeout: 90000 })
    return JSON.parse(await readFile(output, 'utf8'))
  }, async interrupt(worker, input) {
    const receipt = join(home, `breakpoint-${++sequence}.json`)
    const args = [fileURLToPath(import.meta.url), worker.href, JSON.stringify({ ...input, receipt }), receipt]
    await assert.rejects(run(process.execPath, args, { cwd: home, env, timeout: 90000 }), error => {
      if (error.code !== 86 || error.killed || error.signal) throw error
      return true
    })
    const hit = JSON.parse(await readFile(receipt, 'utf8'))
    assert.equal(hit.stage, input.stage)
    assert.equal(hit.preset, input.preset)
    return hit
  }, async http(worker, input, visit, version = dshVersion) {
    const launch = version === dshVersion ? env : { ...env, DSH_CONTROLS_HOST_ROOT: webHostRoot(version) }
    const lifetime = 90_000
    const child = fork(fileURLToPath(import.meta.url), [worker.href, JSON.stringify(input)], {
      cwd: home, env: launch, timeout: lifetime, execArgv: [], stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
    })
    const exited = once(child, 'exit')
    async function receive(action) {
      // The first reply includes cold Web startup and installation, not just an IPC command.
      const phase = action ?? 'ready'
      const timeout = action === undefined ? lifetime : 45_000
      const next = once(child, 'message', { signal: AbortSignal.timeout(timeout) }).catch(error => {
        if (error.name !== 'AbortError') throw error
        throw new Error(`Timed out waiting for Web profile ${phase} (${timeout} ms)`, { cause: error })
      })
      if (action) child.send(action)
      const [response] = await Promise.race([next, exited.then(([code, signal]) => {
        throw new Error(`Web profile stopped before ${phase} (${signal ?? code})`)
      })])
      return response
    }
    // A failed visit can also make the worker fail during teardown. Keep both.
    const failures = []
    let result
    try { result = await visit(await receive(), receive) }
    catch (error) { failures.push(error) }
    try {
      if (child.connected) child.disconnect()
      const [code, signal] = await exited
      assert.equal(code, 0, `Web profile exited with ${signal ?? code}`)
    } catch (error) { failures.push(error) }
    if (failures.length > 1) {
      throw new AggregateError(failures, failures.map(String).join('\n'), { cause: failures[0] })
    }
    if (failures.length) throw failures[0]
    return result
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
  // HTTP is opt-in for the IPC browser worker only. No external model adapters.
  const http = !!process.send
  const args = http ? ['--host', '127.0.0.1', '--port', '0', '--no-open'] : []
  const disabled = ['session-title-llm',
    'llm-pi-ai', 'llm-deepseek', 'llm-deepseek-account', 'llm-retry']
  if (!http) disabled.push('webserver', 'web-runtime', 'modules', 'client-hmr', 'agent-default-model')
  const overlay = join(home, 'offline.patch.yml')
  const patches = disabled.map(id => ({ id, disabled: true }))
  const { prepare, exercise } = await import(worker)
  const extra = await prepare?.(input, load, sdk) ?? []
  await writeFile(overlay, JSON.stringify([...extra, ...patches]))
  const { ctx } = await runProfile({ profile: 'web', args, patchFiles: [overlay],
    environment: createLaunchEnvironmentSnapshot([{ source: 'process', values: process.env }]) })
  try {
    if (!http) assert.equal(ctx.get('webServer'), undefined)
    assert.deepEqual(ctx.profileContext.startedBundles.slice(0, 2), ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'])
    const observation = await exercise(ctx, input, load)
    if (!http) await writeFile(output, JSON.stringify(observation), { flag: 'wx' })
  } finally { await ctx.fiber.dispose() }
}

if (import.meta.main) await main(...process.argv.slice(2))
