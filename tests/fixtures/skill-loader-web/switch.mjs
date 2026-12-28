import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { constants, cp, mkdir, open, readFile, realpath, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join } from 'node:path'
import { promisify } from 'node:util'
import { workflowsVersion } from '../../../scripts/lib/release.mjs'
import { prepare as presetOverrides, skillBindings } from './exercise.mjs'

const bundle = '@lmgatex/dsh-workflows'
const target = 'include:workflows-loader'

// Ordinary source-only runs have no archive. Once either identity field is
// supplied (or this surface is required), incomplete input must fail, not skip.
export const archiveOptions = { skip: process.env.DSH_SKILL_LOADER_REQUIRED !== '1'
  && !process.env.DSH_CONTROLS_TARBALL && !process.env.DSH_CONTROLS_TARBALL_SHA256
  && 'requires Web CLI and a pinned Workflows archive' }

export async function installArchive(ctx, install) {
  const result = await ctx.pluginManager.installBundle(install)
  assert.equal(result.application, 'applied', JSON.stringify(result))
  assert.equal(result.bundle, bundle)
}

export async function verifyInstalledArchive(ctx) {
  const owner = ctx.pluginPackages.packageOf(bundle, ctx.baseUrl)
  assert.equal(owner.version, workflowsVersion)
  const dir = await realpath(owner.dir)
  assert(dir.startsWith(process.cwd() + '/'))
  const lock = await readFile(join(ctx.profileContext.dir, 'pnpm-lock.yaml'), 'utf8')
  const project = await readFile(new URL('../../../pnpm-lock.yaml', import.meta.url), 'utf8')
  const yaml = project.match(/\n  yaml@2\.9\.0:\n    resolution: [{]integrity: (sha512-[^}]+)[}]/)
  assert(yaml && lock.includes(yaml[1]), 'Profile must use the locked yaml archive')
  for (const file of ['lib/client.js', 'lib/host.js', 'lib/bridge.js', 'lib/skill.js',
    'lib/loader-state.js', 'lib/loader-access.js', 'lib/loader.js', 'lib/loader-catalog.js',
    'lib/controls/delivery-map.js', 'lib/controls/delivery-map-source.js',
    'lib/controls/decision-map.js', 'lib/controls/decision-map-source.js',
    'lib/controls/decision-directory.js', 'lib/controls/decision-collection.js', 'lib/decision-directory-host.js',
    'lib/controls/delivery-current.js', 'lib/controls/delivery-probe.js', 'lib/controls/delivery-metrics.js',
    'lib/controls/delivery-surface-inspect.js', 'lib/controls/delivery-surface-results.js', 'lib/controls/delivery-service.js',
    'lib/workflows/skill-results.js', 'lib/workflows/recovery.js', 'lib/workflows/use-history.js',
    'lib/compute/pool.js', 'lib/compute/resources.js', 'lib/compute/task.js', 'lib/compute/worker.js',
    'lib/controls/delivery-index-batch.js', 'lib/controls/delivery-inbox-source.js',
    'lib/workflows/skill-use.js', 'lib/workflows/use-storage.js', 'lib/workflows/use-budget.js', 'lib/workflows/use-pressure.js',
    'locale/en.json', 'locale/zh.json', 'docs/workflow-guide.md', 'docs/workflow-author-guide.md',
    'examples/workflow-authoring/workflow-authoring/SKILL.md', 'examples/workflow-authoring/workflow-authoring/SKILL.zh-CN.md']) {
    const bytes = await readFile(join('package', file))
    assert(bytes.equals(await readFile(join(dir, file))), `Installed ${file} differs from the archive`)
  }
}

export function operatorGateway(ctx) {
  return (method, args) => ctx.typertGateway.invoke({ namespace: 'workflowsControls', method, args,
    peer: ctx.connection.browserPeer, signal: new AbortController().signal })
}

export function prepare(input, load, sdk) {
  if (input.overrides === 'provider-disabled') return [{ id: 'dsh-workflows', disabled: true }]
  return presetOverrides(input, load, sdk)
}

// Pin a private copy for the entire sequence of cold boots. The manager
// receives the copy, never the operator-owned archive.
export async function archive(t, home, omit) {
  const path = process.env.DSH_CONTROLS_TARBALL
  const checksum = process.env.DSH_CONTROLS_TARBALL_SHA256
  assert(path && isAbsolute(path), 'set DSH_CONTROLS_TARBALL to a read-only archive')
  assert.match(checksum, /^[0-9a-f]{64}$/i, 'set DSH_CONTROLS_TARBALL_SHA256 to its full digest')
  function verify(bytes) {
    assert.equal(createHash('sha256').update(bytes).digest('hex'), checksum.toLowerCase())
  }
  async function read() {
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
    try {
      const identity = await file.stat({ bigint: true })
      assert(identity.isFile() && !(identity.mode & 0o222n))
      const bytes = await file.readFile()
      verify(bytes)
      return { bytes, identity }
    } finally { await file.close() }
  }
  const { bytes, identity } = await read()
  const install = join(home, 'workflows.tgz')
  await writeFile(install, bytes, { mode: 0o444, flag: 'wx' })
  verify(await readFile(install))
  const exclude = omit ? ['--exclude=package/lib/' + omit] : []
  await promisify(execFile)('tar', [...exclude, '-xzf', install, '-C', home])
  const dir = join(home, 'package')
  const manifest = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8'))
  // A valid checksum is not sufficient if the caller pinned an older release.
  const { validatePackagePolicy } = await import('../../../scripts/verify-package.mjs')
  validatePackagePolicy(manifest)
  const yaml = await realpath(new URL('../../../node_modules/yaml', import.meta.url))
  const version = JSON.parse(await readFile(join(yaml, 'package.json'), 'utf8')).version
  assert.deepEqual(manifest.dependencies, { yaml: version })
  await cp(yaml, join(dir, 'node_modules/yaml'), { recursive: true })
  await mkdir(join(home, '.config/pnpm'), { recursive: true })
  await writeFile(join(home, '.config/pnpm/config.yaml'), 'offline: true\n', { flag: 'wx' })
  t.after(async () => {
    const current = await read()
    for (const k of ['dev', 'ino', 'size', 'mtimeNs', 'ctimeNs']) assert.equal(current.identity[k], identity[k])
  })
  return dir
}

async function bridge(ctx) {
  const entry = ctx.loader.resolve(target)
  assert.equal(entry.options.name, bundle + '/bridge')
  return entry.parent.tree.import(entry.options.name)
}

export async function saveNext(ctx, next) {
  const state = await (await bridge(ctx)).saveLoaderState(ctx, next)
  assert.equal(state.next, next)
  assert.equal(ctx.loader.resolve(target).fiber.effectiveConfig.next.get(), next)
  return state
}

// A manager receipt settles the root entry, not its async Host injection.
// A real cold catalog query awaits that provider's Host mount.
export async function ready(ctx) {
  const lease = await ctx.agentPresets.acquireScope('standard')
  try { await ctx.skills.snapshot({ scope: lease.key, cwd: process.cwd() }) }
  finally { await lease[Symbol.asyncDispose]() }
}

const stock = '@deepseek-ai/dsh-tool-skill'
const selected = bundle + '/skill'
const presets = ['standard', 'ptc', 'cordis', 'chat', 'minimal']

async function modules(ctx) {
  const result = {}
  for (const { id, modules, leakedServices } of ctx.agentPresets.inspectCompositions()) {
    assert.deepEqual(leakedServices, [])
    assert(!result[id], `unexpected retained revision: ${id}`)
    result[id] = modules.map(row => row.moduleName).sort()
    for (const row of modules.filter(row => [stock, selected].includes(row.moduleName))) {
      const owner = ctx.pluginPackages.packageOf(row.moduleName, row.baseUrl ?? ctx.baseUrl)
      const expected = row.moduleName === stock ? dirname(createRequire(join(process.env.DSH_CONTROLS_HOST_ROOT, 'package.json')).resolve(stock + '/package.json'))
        : join(process.cwd(), 'package')
      assert.equal(await realpath(owner.dir), await realpath(expected))
    }
    const entry = ctx.loader.resolve('include:preset-' + id)
    const raw = entry.options.config
    assert(!JSON.stringify(raw).includes(selected))
    const live = entry.fiber.effectiveConfig
    assert.deepEqual({ ...live, plugins: live.plugins.map(row => row.name === selected
      ? { ...row, name: stock } : row) }, raw)
  }
  assert.deepEqual(Object.keys(result).sort(), [...presets].sort())
  return result
}

async function consume(ctx, load, plugin) {
  const { driver, skill, sources, text, calls } = await import('./consumption-agent.mjs')
  await mkdir('project', { recursive: true })
  const run = await driver(ctx, load)
  for (const name of ['probe', 'official-plugins']) {
    ctx.skills.register({ name, provider: 'switch', source: 'runtime', description: 'Read ' + name, content: 'BODY ' + name })
  }
  const observations = {}
  for (const id of presets) await run(id, undefined, async (turn, agent) => {
    const message = '/probe /probe /official-plugins'
    const { before, output } = id === 'ptc' || ctx.tools.get('skill', agent)
      ? await calls(turn, agent)(skill('probe'), message) : await turn(undefined, message)
    const catalogs = sources(before, 'skill-catalog')
    const direct = sources(before, 'skill-invocation')
    observations[id] = {
      workflows: plugin?.isWorkflowLoader(agent.ctx) ?? false,
      definition: before.tools.filter(tool => tool.name === 'skill'),
      sdk: skillBindings(text(before.messages[0])).map(binding => binding.description),
      catalogText: catalogs.map(text), entries: catalogs.map(row => row.source.entries),
      invocations: direct.map(row => row.source.name), bodies: direct.map(text), output,
    }
  })
  return observations
}

export async function exercise(ctx, { install, save, cancel, reattach, remove, operator }, load) {
  if (install) await installArchive(ctx, install)
  const rows = await ctx.pluginManager.listPlugins()
  const row = rows.find(row => row.moduleName === bundle + '/bridge')
  const plugin = row && await bridge(ctx)
  const before = await modules(ctx)
  if (operator) await ready(ctx)
  const state = plugin ? await plugin.readLoaderState(ctx) : null
  const rpc = operatorGateway(ctx)
  if (operator) assert.deepEqual(await rpc('readLoader', {}), state)
  const persist = next => operator ? rpc('saveLoader', { next }) : saveNext(ctx, next)
  if (save !== undefined) {
    assert(state, 'Workflows should expose a separate startup choice')
    if (operator) {
      await assert.rejects(rpc('saveLoader', { next: String(save) }))
      assert.deepEqual(await rpc('readLoader', {}), state)
    }
    const saved = await persist(save)
    assert.equal(saved.next, save)
    assert.equal(ctx.loader.resolve(target).fiber.effectiveConfig.next.get(), save)
    assert.deepEqual(saved.presets, state.presets)
    assert.equal(saved.pending, state.startup !== save)
    if (cancel) assert.deepEqual(await persist(!save), state)
    if (reattach) {
      const previous = ctx.loader.resolve(target).fiber
      for (const enabled of [false, true]) {
        const result = await ctx.pluginManager.setPluginEnabled(row.entryId, enabled)
        assert.equal(result.application, 'applied', JSON.stringify(result))
        assert.equal(!!ctx.loader.resolve(target).fiber?.uid, enabled)
      }
      assert.notEqual(ctx.loader.resolve(target).fiber, previous)
      await ctx.loader.resolve('include:preset-standard').fiber.restart()
      assert.deepEqual(await plugin.readLoaderState(ctx), cancel ? state : saved)
      if (operator) assert.deepEqual(await rpc('readLoader', {}), cancel ? state : saved)
    }
    assert.deepEqual(await modules(ctx), before)
  }
  if (remove) {
    const result = await ctx.pluginManager.removeBundle(bundle)
    assert.equal(result.application, 'applied', JSON.stringify(result))
    assert(!(await ctx.pluginManager.listBundles()).some(row => row.name === bundle))
  }
  return { state, modules: await modules(ctx), agents: await consume(ctx, load, plugin) }
}
