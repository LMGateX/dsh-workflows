import { existsSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { symbols, type Context } from '@deepseek-ai/cordis'
import type { Entry, EntryOptions } from '@deepseek-ai/cordis-plugin-loader'
import Schema from '@deepseek-ai/schemastery'
import { getDshRuntimeVersion, loadOverlayPatches, readProfilePatches } from '@deepseek-ai/dsh-app-boot'
import { bundle, elections, native, presets, selector, type Election, type Preset } from './loader-state.js'
export { readLoaderState, saveLoaderState, isWorkflowLoader } from './loader-state.js'

export const Config = Schema.object({ next: Schema.boolean().default(false).volatile() })
const version = '0.4.0-alpha.1'
const web = '@deepseek-ai/dsh-web-app'
type PresetConfig = { id: Preset, plugins: EntryOptions[] }

function choose(ctx: Context, entry: Entry, raw: PresetConfig): PresetConfig | string {
  const main = ctx.loader.resolve('include:dsh-workflows')
  if (main.options.name !== bundle || main.disabled) return 'provider-disabled'
  const packages = ctx.get('pluginPackages')
  const installed = packages?.packageOf(web, ctx.baseUrl!)
  if (installed?.version !== version || getDshRuntimeVersion() !== version ||
      packages?.packageOf(native, ctx.baseUrl!)?.version !== version) return 'version'

  // Compare the complete factory declaration. A later identical override
  // still belongs to its author, not this bundle.
  const file = installed.dir + '/presets/' + raw.id + '.patch.yml'
  const original = loadOverlayPatches('workflows', file)[0]?.insert?.[0]
  if (!original || !isDeepStrictEqual(entry.options, original) ||
      !isDeepStrictEqual(raw, original.config)) return 'modified'
  const patches = readProfilePatches('workflows', ctx.profileContext)
  if (patches.some(patch => patch.id === original.id) ||
      patches.flatMap(patch => patch.insert ?? []).filter(row => row.id === original.id).length !== 1) return 'overridden'
  const url = new URL('./skill.js', import.meta.url)
  if (!existsSync(url) || import.meta.resolve(selector) !== url.href) return 'missing'
  const tool = raw.plugins.find(row => row.id === 'tool-skill')
  if (tool?.name !== native) return 'modified'
  return { ...raw, plugins: raw.plugins.map(row => row === tool ? { ...row, name: selector } : row) }
}

// This listener must be ready before preset registration, independently of
// Host activation. Late subscribers receive onReady synchronously in rc.4.
export function apply(ctx: Context, config: { next: { get(): boolean } }): void {
  const profile = ctx.get('profileContext')
  const ready = (ctx as Context & { appReady: { onReady(callback: () => void): void } }).get('appReady')
  if (!ready || profile?.name !== 'web' || !profile.startedBundles.includes(web)) return
  const root = ctx[symbols.root]
  let election = elections.get(root)
  if (!election) {
    const first: Election = { startup: profile.startedBundles.includes(bundle) && config.next.get(),
      ready: false, elected: new Set(), reasons: new Map() }
    ready.onReady(() => { first.ready = true })
    elections.set(root, first)
    election = first
  }
  if (!election.startup) return
  const state = election
  ctx.on('internal/config', (fiber, next) => {
    const raw = next()
    const entry = fiber.entry
    if (entry?.options.name !== '@deepseek-ai/dsh-agent-preset' || !presets.includes(raw?.id) ||
        entry.id !== 'include:preset-' + raw.id || fiber.parent.fiber.entry === entry) return raw
    if (state.ready && !state.elected.has(raw.id)) return raw
    try {
      const result = choose(ctx, entry, raw)
      if (typeof result !== 'string') {
        state.elected.add(raw.id)
        state.reasons.delete(raw.id)
        return result
      }
      state.reasons.set(raw.id, result)
    } catch { state.reasons.set(raw.id, 'unverified') }
    return raw
  })
}
