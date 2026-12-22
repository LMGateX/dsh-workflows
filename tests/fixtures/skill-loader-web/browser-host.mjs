import assert from 'node:assert/strict'
import { on } from 'node:events'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { body, calls, configure, driver, persist, skill } from './consumption-agent.mjs'
import { installArchive, verifyInstalledArchive, operatorGateway, ready } from './switch.mjs'

const bundle = '@lmgatex/dsh-workflows'
const native = '@deepseek-ai/dsh-tool-skill'
const managed = bundle + '/skill'

export function prepare() {
  return [{ id: 'agent-default-model', config: { provider: 'offline', model: 'wide' } }]
}

// Read the host's actual preset modules independently of the plugin's UI/API.
function modules(ctx, afterRemount = false) {
  const current = {}
  for (const { id, modules } of ctx.agentPresets.inspectCompositions()) {
    const readers = modules.map(row => row.moduleName).filter(name => name === native || name === managed)
    // Web can keep a Standard session bound to the pre-remount revision.
    if (current[id]) {
      assert(afterRemount && id === 'standard')
      assert.deepEqual(readers, current[id])
    }
    current[id] = readers
  }
  return current
}

async function remount(ctx) {
  const row = (await ctx.pluginManager.listPlugins()).find(row => row.moduleName === bundle + '/bridge')
  const entry = () => ctx.loader.resolve('include:workflows-loader').fiber
  const previous = entry()
  for (const enabled of [false, true]) {
    const result = await ctx.pluginManager.setPluginEnabled(row.entryId, enabled)
    assert.equal(result.application, 'applied')
    assert.equal(!!entry()?.uid, enabled)
  }
  assert.notEqual(entry(), previous)
  await ctx.loader.resolve('include:preset-standard').fiber.restart()
}

export async function exercise(ctx, { install, retain, removed, inbox }, load) {
  const origin = ctx.webServer.getOrigin()
  assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/)
  const run = await driver(ctx, load)
  const rpc = operatorGateway(ctx)
  if (install) await installArchive(ctx, install)
  if (removed) {
    assert(!ctx.profileContext.startedBundles.includes(bundle))
    assert(!(await ctx.pluginManager.listBundles()).some(row => row.name === bundle))
    await run('standard', undefined, async (turn, agent) => {
      const read = await calls(turn, agent)(skill('local-note'))
      assert(read.output.includes(body('local-note')))
    })
  } else {
    await ready(ctx)
    await verifyInstalledArchive(ctx)
  }
  if (install) {
    await configure(ctx, rpc)
    const path = join(process.cwd(), 'Project B')
    await mkdir(path)
    const second = await ctx.workspaceRegistry.create(path, 'Project B')
    if (inbox) {
      // Native Web opens a session in the most recently added workspace on first visit.
      // Keep both workspaces under test empty, and check this again on every read.
      const landing = join(process.cwd(), 'Landing')
      await mkdir(landing)
      await ctx.workspaceRegistry.create(landing, 'Landing')
      await rpc('savePolicy', { expectedRevision: 0, intent: { policyVersion: 2, extensionEnabled: true,
        defaults: { workspace: { enabled: true } }, workspaceOverrides: { [second.id]: { workspace: { enabled: false } } } } })
    }
  }
  if (retain) await run('standard', undefined, async (turn, agent) => {
    const selection = await calls(turn, agent)(persist('review'))
    assert.equal(JSON.parse(selection.output).status, 'selected')
  })
  // Pass the normal ephemeral browser handoff privately; no HTTP auth overrides.
  const entries = []
  ctx.emit(ctx.webServer, 'webserver/entry-url', origin, entries)
  const { url } = entries.find(entry => entry.open)
  assert(new URL(url).origin === origin)
  const commands = on(process, 'message', { close: ['disconnect'] })
  process.send({ url, current: modules(ctx) })
  for await (const [command] of commands) {
    if (command === 'remount') await remount(ctx)
    else if (command === 'remove') {
      const result = await ctx.pluginManager.removeBundle(bundle)
      assert(['applied', 'restart-required'].includes(result.application), result.application)
      assert(result.changed)
      assert.equal(result.packageResult?.exitCode, 0)
      assert(!(await ctx.pluginManager.listBundles()).some(row => row.name === bundle))
      process.send({ application: result.application, reason: result.restartReason })
      continue
    } else if (inbox && command === 'routes') {
      const routes = {}
      for (const name of ['project', 'Project B']) {
        const workspace = await ctx.workspaceRegistry.resolveByPath(join(process.cwd(), name))
        assert.equal(workspace.sessionIds.length, 0, name + ' should have no sessions')
        routes[name] = await rpc('readInboxSettings', { input: { workspaceId: workspace.id } })
      }
      routes.global = await rpc('readInboxSettings', { input: { workspaceId: null } })
      process.send(routes)
      continue
    } else if (command === 'policy') {
      process.send(await rpc('readPolicy', {}))
      continue
    } else assert.fail('Unexpected command')
    process.send(modules(ctx, true))
  }
}
