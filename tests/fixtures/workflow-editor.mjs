import assert from 'node:assert/strict'
import { loadSDK, mountedFixture, sdk, signal } from './runtime-host.mjs'
import { createTestSession, createTestSessionStore } from './session-sdk.mjs'
const { WorkflowManager } = await import('../../src/workflows/manager.ts')

// Use the real loader, winning provider and Session append. A cold holder
// must instead qualify from its own persisted transaction without any read.
export async function mountedEditor(t, { workspacePath, seedUnits, onWorkflows } = {}) {
  let invalidate = () => {}
  const manager = new WorkflowManager('stable', () => invalidate(), () => {})
  t.after(() => manager.close())
  const f = await mountedFixture(t, { workspacePath, seedUnits, workflowManager: manager,
    onWorkflows: onWorkflows ?? manager.request.bind(manager),
    async configureBeforeMount({ ctx, root, child }) {
      createTestSessionStore(ctx)
      for (const agent of [root, child]) {
        const events = agent.session.ownEvents()
        agent.session = createTestSession(agent.id, [], agent.session.header)
        ctx.effect(() => ctx.sessions.enter(agent.session), 'editor-session')
        ctx.sessions.announce(agent.session)
        for (const event of events) agent.session.append(event.type, event.data)
      }
      ctx.provide('workingDirectory', { ensure: async agent => agent.session.header.cwd, host: () => undefined })
      await ctx.plugin((await loadSDK('@deepseek-ai/dsh-skill')).default)
      await ctx.plugin(await import('../../src/loader.ts'))
    },
  })
  const { ctx, root, mounted: { workflows: host } } = f
  ctx.skills.registerProvider(control => {
    invalidate = control.invalidate
    return manager.provider(async () => host)
  })
  if (!seedUnits) {
    await host.setAuthoring('W', true, 0)
    const messages = [sdk.createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: '/workflow-authoring' }] })]
    const decision = await ctx.waterfall('agent/pre-step', { agent: root, messages, turn: 1, step: 1, signal: signal() },
      async () => ({ kind: 'enter', messages }))
    assert.ok(decision.messages.some(m => m.source.kind === 'skill-invocation' && m.source.name === 'workflow-authoring'))
    assert.equal(ctx.tools.get('workflows_edit', root), undefined)
    for (const message of decision.messages) root.session.append('user/message', message, { surfaceOp: 'append' })
    assert.ok(ctx.tools.get('workflows_edit', root))
  }
  return { ...f, manager }
}
