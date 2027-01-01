import assert from 'node:assert/strict'
import { loadSDK, mountedFixture, sdk, signal } from './runtime-host.mjs'
import { createTestSessionStore, mountTestSession } from './session-sdk.mjs'
const { WorkflowManager } = await import('../../src/workflows/manager.ts')

// Exercise the actual provider, loader and committed slash invocation, not a synthetic grant.
export async function mappingFixture(t, options = {}) {
  let invalidate = () => {}
  const manager = new WorkflowManager('stable', () => invalidate(), assert.fail)
  t.after(() => manager.close())
  const f = await mountedFixture(t, { ...options, workflowManager: manager, async configureBeforeMount(env) {
    await options.configureBeforeMount?.(env)
    const { ctx, root } = env
    if (!ctx.get('sessions')) root.session = await mountTestSession(ctx, createTestSessionStore(ctx), root.id,
      { cwd: root.session.header.cwd, createdAt: 1 })
    ctx.provide('workingDirectory', { ensure: async agent => agent.session.header.cwd, host: () => undefined })
    await ctx.plugin((await loadSDK('@deepseek-ai/dsh-skill')).default)
    await ctx.plugin(await import('../../src/loader.ts'))
  } })
  const { ctx, root } = f
  ctx.skills.registerProvider(control => {
    invalidate = control.invalidate
    return manager.provider(async () => f.mounted.workflows)
  })
  let step = 0
  async function openMapping(text = '/workflows-mapping') {
    const messages = [sdk.createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text }] })]
    const decision = await ctx.waterfall('agent/pre-step', { agent: root, messages, turn: 1, step: ++step, signal: signal() },
      async () => ({ kind: 'enter', messages }))
    assert.equal(decision.kind, 'enter')
    for (const message of decision.messages) root.session.append('user/message', message, { surfaceOp: 'append' })
    return decision.messages
  }
  return { ...f, manager, openMapping }
}
