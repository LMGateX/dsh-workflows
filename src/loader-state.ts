import { symbols, type Context, type Fiber } from '@deepseek-ai/cordis'
import type { Entry } from '@deepseek-ai/cordis-plugin-loader'
import { scopeOf, scopeParentOf } from '@deepseek-ai/dsh-scope'

export const bundle = '@lmgatex/dsh-workflows'
export const native = '@deepseek-ai/dsh-tool-skill'
export const selector = bundle + '/skill'
export const presets = ['standard', 'ptc', 'cordis'] as const
export type Preset = typeof presets[number]
export const active = 2 // Cordis 4.2.2-alpha.3 FiberState.ACTIVE is a const enum.

type Reader = 'native' | 'workflows'
type Implementation = Reader | 'absent' | 'unknown'
type Observation = { current: Implementation, reason?: string, retained?: Implementation[] }
export interface LoaderState {
  startup: boolean | null
  next: boolean | null
  pending: boolean | null
  presets: Record<Preset, Observation>
}

// Bound to the application root, not the lifetime of a bridge or Host fiber.
export interface Election {
  readonly startup: boolean
  ready: boolean
  elected: Set<Preset>
  reasons: Map<Preset, string>
}
export const elections = new WeakMap<Context, Election>()
export const mounted = new WeakMap<object, { current: Reader, fiber: Fiber }>()

// The Agent may have joined an earlier revision than the standing preset.
export function isWorkflowLoader(ctx: Context): boolean {
  return isWorkflowScope(scopeOf(ctx))
}

export function isWorkflowScope(key?: object): boolean {
  const parent = key && scopeParentOf(key)
  const reader = parent && mounted.get(parent)
  return reader?.current === 'workflows' && reader.fiber.state === active
}

interface Inventory {
  inspectCompositions(ctx: Context): { id: string; modules: readonly { moduleName: string }[] }[]
  acquireScope(id: string): Promise<AsyncDisposable & { key: object }>
  compositionInventory(): Promise<{ id: string, broken?: string, rows: {
    moduleName: string, enabled: boolean | string, fiberState?: number
  }[] }[]>
}

function implementationOf(modules: readonly { moduleName: string }[], key: object): Implementation {
  const rows = modules.filter(row => row.moduleName === native || row.moduleName === selector)
  if (rows.length !== 1) return 'unknown'
  if (rows[0]!.moduleName === native) return 'native'
  const reader = mounted.get(key)
  return reader?.fiber.state === active ? reader.current : 'unknown'
}

// A module alone cannot prove the Agent inherited its actual definition.
// This is only the preset half of the native-reader identity check.
export function nativeReaderIn(ctx: Context, key: object): boolean {
  const registry = (ctx as Context & { agentPresets: Inventory }).get('agentPresets')
  const revisions = registry?.inspectCompositions(ctx)
  return revisions?.length === 1 && implementationOf(revisions[0]!.modules, key) === 'native'
}

interface Editor {
  edit(entry: Entry, change: (value: Record<string, unknown>) => Record<string, unknown>): Promise<unknown>
}

function bridge(ctx: Context): Entry | undefined {
  try {
    const entry = ctx.loader.resolve('include:workflows-loader')
    if (entry.options.name === bundle + '/bridge' && entry.fiber?.state === active) return entry
  } catch { /* Profile has no bridge row. */ }
}

// Inspect the exact generation live Agents joined. No Session identifiers
// leave the operator-only query, and the standing preset is not a proxy.
function retainedReaders(ctx: Context, registry: Inventory, id: Preset, key: object) {
  const retained = new Set<Implementation>()
  for (const agent of ctx.get('agents')?.list() ?? []) {
    const parent = scopeParentOf(agent)
    if (!parent || parent === key) continue
    const preset = registry.inspectCompositions(agent.ctx).find(row => row.id === id)
    if (!preset) continue
    retained.add(implementationOf(preset.modules, parent))
  }
  return retained.size ? { retained: [...retained] } : {}
}

async function observe(ctx: Context, registry: Inventory, id: Preset, election?: Election): Promise<Observation> {
  try {
    const lease = await registry.acquireScope(id)
    try {
      const preset = (await registry.compositionInventory()).find(row => row.id === id)
      if (!preset || preset.broken) return { current: 'unknown', reason: 'unverified' }
      const prior = retainedReaders(ctx, registry, id, lease.key)
      const rows = preset.rows.filter(row => row.enabled === true && [selector, native].includes(row.moduleName))
      if (!rows.length) return { ...prior, current: 'absent', reason: election?.reasons.get(id) ?? 'not-configured' }
      const [row] = rows
      if (rows.length !== 1 || row?.fiberState !== active) return { current: 'unknown', reason: 'unverified' }
      if (row.moduleName === native) {
        const reason = election?.reasons.get(id) ?? (election?.startup ? 'not-adopted' : undefined)
        return reason ? { ...prior, current: 'native', reason } : { ...prior, current: 'native' }
      }
      const reader = mounted.get(lease.key)
      if (reader?.fiber.state === active) return reader.current === 'workflows'
        ? { ...prior, current: 'workflows' } : { ...prior, current: 'native', reason: 'fallback' }
    } finally { await lease[Symbol.asyncDispose]() }
  } catch { /* Do not infer activation from a saved setting. */ }
  return { current: 'unknown', reason: 'unverified' }
}

export async function readLoaderState(ctx: Context): Promise<LoaderState> {
  const election = elections.get(ctx[symbols.root])
  const startup = election?.startup ?? null
  const config = bridge(ctx)?.fiber?.effectiveConfig as { next: { get(): boolean } } | undefined
  const next = config?.next.get() ?? null
  const registry = (ctx as Context & { agentPresets: Inventory }).get('agentPresets')
  const observations = await Promise.all(presets.map(async id => [id, registry
    ? await observe(ctx, registry, id, election) : { current: 'unknown', reason: 'unverified' }]))
  return { startup, next, pending: next === null || startup === null ? null : next !== startup,
    presets: Object.fromEntries(observations) as LoaderState['presets'] }
}

export async function saveLoaderState(ctx: Context, next: boolean): Promise<LoaderState> {
  const entry = bridge(ctx)
  const editor = (ctx as Context & { configEditor: Editor }).get('configEditor')
  if (!entry || !editor || typeof next !== 'boolean' || ctx.get('profileContext')?.name !== 'web') {
    throw new Error('Skill loader configuration unavailable')
  }
  // A boolean draft can only flip its saved value. Compare inside the
  // editor's exclusive callback, after it has synchronized higher layers.
  await editor.edit(entry, current => {
    if ((current.next ?? false) !== !next) throw new Error('Skill loader selection changed; reload before saving')
    return { ...current, next }
  })
  const state = await readLoaderState(ctx)
  if (state.next !== next) throw new Error('Skill loader configuration unconfirmed')
  return state
}
