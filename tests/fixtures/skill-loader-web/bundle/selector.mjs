import { scopeOf } from '@deepseek-ai/dsh-scope'

export const inject = ['agents', 'tools', 'skills', 'workingDirectory']

// Dispose partial registrations before handing the same scope back to DSH.
export async function apply(ctx, config) {
  const mounted = ctx.get('loaderProbe')?.mounted
  const key = scopeOf(ctx)
  let attempt
  try {
    attempt = ctx.plugin(await import('./consumer.mjs'), config)
    await attempt
    if (!attempt.isReady) throw new Error('Reader not active')
    mounted?.set(key, 'probe')
  } catch {
    await attempt?.dispose()
    const native = await ctx.fiber.entry.parent.tree.import('@deepseek-ai/dsh-tool-skill')
    const reader = ctx.plugin(native, config)
    await reader
    if (reader.isReady && reader.runtime.callback === native.apply) mounted?.set(key, 'native-fallback')
  }
  ctx.effect(() => () => { mounted?.delete(key) })
}
