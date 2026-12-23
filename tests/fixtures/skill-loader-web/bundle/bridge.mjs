import { existsSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import Schema from '@deepseek-ai/schemastery'
import { getDshRuntimeVersion, loadOverlayPatches, readProfilePatches } from '@deepseek-ai/dsh-app-boot'

export const Config = Schema.object({ next: Schema.boolean().default(false).volatile() })
const version = '0.4.0-alpha.1'
const bundle = '@fixture/skill-loader-web'
const web = '@deepseek-ai/dsh-web-app'
const native = '@deepseek-ai/dsh-tool-skill'
const candidates = ['standard', 'ptc', 'cordis']
const decisions = new WeakMap()

// rc.4's launcher calls onReady synchronously for late subscribers. Neither
// hot install nor re-enabling a row after startup may elect a new loader.
function election(ctx, config) {
  const root = ctx[Symbol.for('cordis.root')]
  if (!decisions.has(root)) {
    const decision = { enabled: config.next.get(), ready: false, elected: new Set(),
      reasons: new Map(), mounted: new WeakMap() }
    ctx.get('appReady').onReady(() => { decision.ready = true })
    decisions.set(root, decision)
  }
  return decisions.get(root)
}

function choose(ctx, entry, config) {
  const profile = ctx.get('profileContext')
  const packages = ctx.get('pluginPackages')
  const installed = packages.packageOf(web, ctx.baseUrl)
  if (installed?.version !== version || packages.packageOf(native, ctx.baseUrl)?.version !== version) return 'version'
  const file = installed.dir + '/presets/' + config.id + '.patch.yml'
  const [declaration] = loadOverlayPatches('probe', file)
  const original = declaration.insert[0]
  if (!isDeepStrictEqual(entry.options, original) || !isDeepStrictEqual(config, original.config)) return 'modified'
  // Even a higher-priority byte-identical restatement belongs to its author.
  const patches = readProfilePatches('probe', profile)
  if (patches.some(p => p.id === original.id) ||
      patches.flatMap(p => p.insert ?? []).filter(row => row.id === original.id).length !== 1) return 'overridden'
  const selector = new URL('./selector.mjs', import.meta.url)
  if (!existsSync(selector) || import.meta.resolve(bundle + '/skill') !== selector.href) return 'missing'
  return { ...config, plugins: config.plugins.map(row => row.id === 'tool-skill' && row.name === native
    ? { ...row, name: bundle + '/skill' } : row) }
}

// A separate, early row. No calls to register(), no new preset or service
// dependency on this package, no updates to any Loader entry or source file.
export function apply(ctx, config) {
  const profile = ctx.get('profileContext')
  if (profile?.name !== 'web' || !profile.startedBundles.includes(web) ||
      !profile.startedBundles.includes(bundle) || !ctx.get('appReady')) return
  const state = election(ctx, config)
  if (!state.enabled) return
  const { reasons, elected } = state
  ctx.provide('loaderProbe', { reasons, mounted: state.mounted })
  ctx.on('internal/config', (fiber, next) => {
    const raw = next()
    const entry = fiber.entry
    if (entry?.options.name !== '@deepseek-ai/dsh-agent-preset' || !candidates.includes(raw?.id) ||
        entry.id !== 'include:preset-' + raw.id || fiber.parent.fiber.entry === entry) return raw
    try {
      // Missed a preset during concurrent startup? Never adopt it on HMR.
      if (state.ready && !elected.has(raw.id)) return raw
      const result = getDshRuntimeVersion() === version ? choose(ctx, entry, raw) : 'version'
      if (typeof result !== 'string') {
        elected.add(raw.id)
        return result
      }
      reasons.set(raw.id, result)
    } catch { reasons.set(raw.id, 'unverified') }
    return raw
  })
}
