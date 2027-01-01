import { loadSDK, mountedFixture, policy, signal } from './runtime-host.mjs'
import { createTestSessionStore, mountTestSession } from './session-sdk.mjs'

export async function setup(t, seedUnits, beforeDeliveryWrite, mount = mountedFixture) {
  const f = await mount(t, { seedUnits, async configureBeforeMount({ ctx, root, child }) {
    if (beforeDeliveryWrite) {
      const { kv } = ctx.storage.backend.get('fixture')
      const open = kv.open.bind(kv)
      kv.open = async descriptor => {
        const unit = await open(descriptor)
        if (descriptor.name === 'workflows_delivery') {
          const put = unit.putRecord.bind(unit)
          unit.putRecord = async (...args) => { await beforeDeliveryWrite(); return put(...args) }
        }
        return unit
      }
    }
    root.session = await mountTestSession(ctx, createTestSessionStore(ctx), root.id, { cwd: '/fixture', createdAt: 123 })
    const observe = ctx.sessionQuery.observeSession.bind(ctx.sessionQuery)
    ctx.sessionQuery.observeSession = async id => id !== root.id ? observe(id) : { source: 'live', header: root.session.header,
      cursor: root.session.seq - 1, inheritedEventCount: root.session.inheritedEventCount,
      projections: { values: { agentTeam: { enabled: false }, subagentCatalog: [{ mode: 'continuable',
        id: child.id, name: 'assistant', createdAt: child.session.header.createdAt }] } }, [Symbol.dispose]() {} }
  } })
  if (!seedUnits) await f.saveEnabledFixturePolicy(policy())
  const { TypertGatewayService } = await loadSDK('@deepseek-ai/dsh-api-gateway')
  const gateway = new TypertGatewayService(f.ctx, {})
  const invoke = (method, request = {}, sessionId = 'root') => gateway.invoke({ namespace: 'workflowsControls',
    method, args: { input: { sessionId, request } }, peer: f.peer, signal: signal() })
  const names = () => f.ctx.tools.getAll(f.root).map(t => t.name).filter(name => ['workflows_responsibility', 'workflows_inbox'].includes(name)).sort()
  return { ...f, invoke, names }
}
