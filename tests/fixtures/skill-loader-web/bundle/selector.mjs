import { scopeOf } from '@deepseek-ai/dsh-scope'

export const inject = ['agents', 'tools', 'skills', 'workingDirectory']
const active = 2 // Cordis 4.2.2-alpha.3 FiberState.ACTIVE is a const enum.

// Dispose partial registrations before handing the same scope back to DSH.
export async function apply(ctx, config) {
  const mounted = ctx.get('loaderProbe')?.mounted
  const key = scopeOf(ctx)
  let attempt
  try {
    attempt = ctx.plugin(await import('./consumer.mjs'), config)
    await attempt
    if (attempt.state !== active) throw new Error('Reader not active')
    mounted?.set(key, 'probe')
  } catch {
    await attempt?.dispose()
    const native = await ctx.fiber.entry.parent.tree.import('@deepseek-ai/dsh-tool-skill')
    const reader = await ctx.plugin(native, config)
    if (reader.state === active && reader.runtime.callback === native.apply) mounted?.set(key, 'native-fallback')
  }
  ctx.effect(() => () => { mounted?.delete(key) })
}
