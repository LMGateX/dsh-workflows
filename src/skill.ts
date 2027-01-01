import { symbols, type Context, type Fiber } from '@deepseek-ai/cordis'
import { scopeOf } from '@deepseek-ai/dsh-scope'
import { active, elections, mounted, native } from './loader-state.js'
import type { Config } from './loader.js'

export const inject = ['agents', 'tools', 'skills', 'workingDirectory']

// Loading the optional implementation is itself fallible. Never leave a
// partial registration live while mounting the original DSH plugin.
export async function apply(ctx: Context, config: Config): Promise<void> {
  const key = scopeOf(ctx)
  let attempt: Fiber | undefined
  try {
    if (!key || !elections.get(ctx[symbols.root])?.startup) throw new Error('No startup election')
    const loader = await import('./loader.js')
    attempt = ctx.plugin(loader, config)
    await attempt
    if (attempt.state !== active || attempt.runtime?.callback !== loader.apply) throw new Error('Reader inactive')
    mounted.set(key, { current: 'workflows', fiber: attempt })
  } catch {
    await attempt?.dispose()
    const stock = await ctx.fiber.entry!.parent.tree.import(native)
    const reader = ctx.plugin(stock, config)
    await reader
    if (key && reader.state === active && reader.runtime?.callback === stock.apply) {
      mounted.set(key, { current: 'native', fiber: reader })
    }
  }
  if (key) ctx.effect(() => () => { mounted.delete(key) })
}
