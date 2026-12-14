import assert from 'node:assert/strict'
import { test } from 'node:test'
import { core, mountedFixture, loadSDK, signal } from './fixtures/runtime-host.mjs'
import { operatorPeer } from './fixtures/peer.mjs'

const binding = primary => ({ primary, extras: [], winners: {} })
const library = { sources: [{ id: 'blue', name: 'Blue', path: '/blue' }], fallback: binding('matt') }

test('legacy library ID cannot silently transfer workspace or session references to Superpowers', async () => {
  const { createWorkflowHost } = await import('../lib/workflows/host.js')
  const id = '@dsh/superpowers'
  const legacy = { sources: [{id, name:'Legacy', path:'/legacy'}], fallback: binding('matt') }
  let raw = { revision:1, settingsRevision:1, library:legacy, workspaces:{ W:binding(id) },
    sessions:{ S:{workspaceId:'W',binding:binding(id)} } }
  const host = createWorkflowHost(async () => ({ read:async () => raw, compareAndSwap:async (_, next) => {raw=next; return true} }),
    async () => undefined, new AbortController().signal)
  await assert.rejects(host.save('W',{library,binding:binding(id)},1), /missing workflow source/)
  await host.save('W',{library,binding:null},1)
  assert.deepEqual(await host.session('S','W'), binding(null))
  await assert.rejects(host.save('W',{library:legacy,binding:null},2), /reserved source id/)
})

test('workflow CAS keeps defaults, overrides and pins separate; removal revokes pins atomically', async t => {
  const { mounted: { workflows: host } } = await mountedFixture(t)
  const defaults = await host.read('W')
  assert.equal(defaults.revision, 0)
  assert.equal(defaults.binding, null)
  assert.equal(defaults.library.fallback.primary, 'matt')
  const settings = { library, binding: binding('blue') }
  await host.save('W', settings, 0)
  assert.equal((await host.read('B')).binding, null)
  await Promise.all(['one', 'two'].map(key => host.bind(key, settings.binding, 'W')))
  assert.equal((await host.read('W')).revision, 1)
  assert.deepEqual((await host.usage()).blue.sort(), ['session:one', 'session:two', 'workspace:W'])
  await assert.rejects(host.session('one', 'B'), { code: 'access-denied' })
  await assert.rejects(host.bind('one', binding('matt'), 'B'), { code: 'access-denied' })
  await assert.rejects(host.save('B', { library: defaults.library, binding: null }, 1), /workspace:W/)
  await assert.rejects(host.save('W', settings, 0), { code: 'revision-conflict' })
  await host.save('W', { library: defaults.library, binding: null }, 1)
  await host.save('W', settings, 2)
  assert.deepEqual(await host.session('one', 'W'), binding(null))
  assert.deepEqual(await host.session('two', 'W'), binding(null))
})

test('workflow scope requires a live Agent, inherits verified owner despite another checkout, and tracks running children', async t => {
  const { mounted: { workflows: host }, root, child, ctx } = await mountedFixture(t)
  child.session.header.cwd = '/other/worktree'
  assert.equal(await host.scope({ ...root }), undefined)
  assert.equal(await host.scope(undefined), undefined)
  child.status = 'running'
  const scoped = await host.scope(child)
  assert.equal(scoped.workspaceId, 'W')
  assert.equal(scoped.root, '/fixture')
  assert.equal(scoped.sessionId, root.id)
  assert.equal(scoped.agent, child)
  assert.equal((await host.scope(root)).running, true)
  child.status = 'idle'
  assert.equal((await host.scope(root)).running, false)
  ctx.workspaceRegistry.get('W').status = async () => 'missing-dir'
  assert.equal(await host.scope(child), undefined)
})

test('workflow settings survive a fresh storage handle and reject malformed snapshots', async () => {
  const { createWorkflowHost, parseWorkflowDocument } = await import('../src/workflows/host.ts')
  let raw
  const connect = () => {
    const store = new core.MemoryVersionedStorage(parseWorkflowDocument, raw)
    return { store, host: createWorkflowHost(async () => store, async () => undefined, signal()) }
  }
  const first = connect()
  await first.host.save('W', { library, binding: binding('blue') }, 0)
  await first.host.bind('root', binding('matt'), 'W')
  raw = structuredClone(await first.store.read())
  const second = connect()
  assert.equal((await second.host.read('W')).binding.primary, 'blue')
  assert.equal((await second.host.session('root', 'W')).primary, 'matt')
  raw.library.sources = []
  assert.throws(connect, /workspace:W/)
})

test('workflow RPC denies unknown workspaces, mismatched sessions and non-operators before dispatch',
  { skip: !process.env.DSH_CONTROLS_HOST_ROOT && 'requires installed API gateway' }, async t => {
    const { TypertGatewayService } = await loadSDK('@deepseek-ai/dsh-api-gateway')
    const calls = []
    const { ctx, peer, root, mounted } = await mountedFixture(t, {
      async onWorkflows(host, scope, request) {
        calls.push(scope)
        if (request.action === 'switch') {
          root.status = 'running'
          await host.bind(scope.sessionId, binding(null), scope.workspaceId)
        }
        return host.read(scope.workspaceId)
      },
    })
    const gateway = new TypertGatewayService(ctx, {})
    const invoke = (request, actor = peer) => gateway.invoke({
      namespace: 'workflowsControls', method: 'workflows', args: { request }, peer: actor, signal: signal(),
    })
    const req = { workspaceId: 'W', sessionId: 'child', action: 'read' }
    await assert.rejects(invoke({ ...req, workspaceId: 'missing' }))
    await assert.rejects(invoke({ ...req, sessionId: 'missing' }))
    await assert.rejects(invoke({ ...req, root: '/forged' }))
    await assert.rejects(invoke(req, operatorPeer(ctx, { id: 'stranger' })))
    const get = ctx.workspaceRegistry.get
    const other = { id: 'B', path: '/other', status: async () => 'ok' }
    ctx.workspaceRegistry.get = key => key === 'B' ? other : get(key)
    await assert.rejects(invoke({ ...req, workspaceId: 'B' }))
    assert.equal(calls.length, 0)
    assert.equal((await invoke(req)).revision, 0)
    assert.equal(calls[0].sessionId, 'root')
    assert.equal(calls[0].root, '/fixture')
    await assert.rejects(invoke({ ...req, action: 'switch' }))
    assert.equal(await mounted.workflows.session('root', 'W'), undefined)
  })
