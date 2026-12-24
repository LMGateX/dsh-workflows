import assert from 'node:assert/strict'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { loadSDK, mountedFixture, policy, sdk, signal } from './fixtures/runtime-host.mjs'
import { mountTestSession } from './fixtures/session-sdk.mjs'
import { setup } from './fixtures/delivery-mounted.mjs'

const done = ({ itemId, version }, operationId) => ({ action: 'update', operationId,
  changes: [{ itemId, version, expectedStateRevision: 0, to: 'done' }] })

async function pending(t, beforeWrite) {
  const f = await setup(t, undefined, beforeWrite)
  const { leadRef } = await f.invoke('deliverySettings')
  const rights = ['inboxBody', 'inboxUpdate']
  await f.invoke('configureDelivery', { workspaceId: 'W', confirmed: true, expectedPolicyRevision: 0, enabled: true,
    level: 'L0', operationId: 'grant', leadRef, expectedGrantRevision: 0, grants: { lead: rights, operator: rights, member: [] } })
  f.root.session.append('subagent/catalog', { version: 3, childId: f.child.id, childCreatedAt: f.child.session.header.createdAt,
    mode: 'continuable', name: 'assistant', label: 'Work' })
  const message = sdk.createUserMessage({ source: { kind: 'agent-message', form: 'relay', senderSessionId: 'child' },
    content: [{ type: 'text', text: 'outstanding' }] })
  f.root.session.append('user/message', message, { surfaceOp: 'append' })
  const list = () => f.invoke('inbox', { action: 'list' })
  const [item] = (await list()).items
  return { f, item, list }
}

test('a missing persistence checkpoint is not a revision race and writes no disposition', async t => {
  const { f, item, list } = await pending(t)
  assert.deepEqual([item.state, item.stateRevision], ['pending', 0])
  const before = f.snapshotUnits().get('workflows_delivery')
  const result = await f.execute('workflows_inbox', { request: done(item, 'model') })
  assert.equal(result.isError, true)
  assert.match(result.error.message, /Storage outcome is uncertain/)
  await assert.rejects(f.invoke('inbox', done(item, 'operator')), { code: 'storage-uncertain' })
  f.ctx.provide('sessionPersistence', { identity: {}, async stat() { throw new Error('private backend failure') } })
  const remove = f.ctx.on('session/flush', () => {})
  await assert.rejects(f.invoke('inbox', done(item, 'stat')), { code: 'storage-uncertain' })
  remove()
  f.ctx.on('session/flush', () => { f.agents.delete(f.child.id) })
  await assert.rejects(f.invoke('inbox', done(item, 'replaced')), { code: 'revision-conflict' })
  f.agents.set(f.child.id, f.child)
  assert.deepEqual(f.snapshotUnits().get('workflows_delivery'), before)
  assert.deepEqual((await list()).items.map(i => [i.state, i.stateRevision]), [['pending', 0]])
})

test('a failed post-commit refresh preserves the receipt and does not repeat the write', async t => {
  let writes = 0
  const { f, item, list } = await pending(t, () => { writes++ })
  f.ctx.provide('sessionPersistence', { identity: {}, async stat() {
    return { header: f.root.session.header, revision: 'fixture', eventCount: f.root.session.seq }
  } })
  f.ctx.on('session/flush', () => {})
  const before = writes
  const observe = f.ctx.sessionQuery.observeSession
  f.ctx.sessionQuery.observeSession = async (...args) => {
    if (writes > before) throw new Error('private refresh failure')
    return observe(...args)
  }
  const receipt = await f.invoke('inbox', { ...done(item, 'confirm'), refresh: true })
  assert.equal(receipt.refreshFailed, true)
  assert.equal(receipt.results[0].status, 'applied')
  f.ctx.sessionQuery.observeSession = observe
  assert.equal((await list()).total, 0)
  assert.equal(writes, before + 1)
})

test('model and operator can dispose distinct exact versions across a paged native JSONL inbox', {
  skip: !process.env.DSH_CONTROLS_HOST_ROOT && 'requires installed JSONL session services',
}, async t => {
  const path = await realpath(await mkdtemp(join(tmpdir(), 'delivery-conflict-')))
  const senders = Array.from({ length: 6 }, (_, i) => {
    const id = i ? 'child' + i : 'child'
    return { id, createdAt: 22 + i, name: id, mode: 'continuable' }
  })
  t.after(async () => {
    assert.equal(await realpath(path), path)
    assert.ok(path.startsWith(join(await realpath(tmpdir()), 'delivery-conflict-')))
    await rm(path, { recursive: true })
  })
  // Real Store and JSONL provider, controlled caller metadata and directory.
  // Each subtest closes its Host before the next reopens the same session.
  async function mount(t, seedUnits) {
    const f = await mountedFixture(t, { seedUnits, async configureBeforeMount({ ctx, root, child, agents }) {
      await ctx.plugin((await loadSDK('@deepseek-ai/dsh-session-data-persisted')).default)
      await ctx.plugin((await loadSDK('@deepseek-ai/dsh-session-store')).SessionStore)
      await (await loadSDK('@deepseek-ai/dsh-session-persistence-jsonl')).apply(ctx, { root: path, compression: 'zstd' })
      await ctx.fiber.await()
      if (seedUnits) {
        agents.delete(child.id)
        const data = await ctx.sessionData.open(root.id, { mode: 'write' })
        const session = ctx.sessions.prepare(data, { mode: 'restore' })
        await data.flush()
        const detach = ctx.sessions.enter(session)
        ctx.effect(() => async () => { detach(); await data.close() })
        ctx.sessions.announce(session)
        root.session = session
      } else {
        root.session = await mountTestSession(ctx, ctx.sessions, root.id, { cwd: '/fixture', createdAt: 123 })
        for (let i = 0; i < 3000; i++) {
          const message = sdk.createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: i + 'x'.repeat(3000) }] })
          root.session.append('user/message', message, { surfaceOp: 'append' })
        }
        for (const { id, createdAt } of senders) {
          const session = await mountTestSession(ctx, ctx.sessions, id, { createdAt, origin: 'subagent', parentSession: 'root', cwd: '/fixture' })
          if (id === child.id) child.session = session
          session.append('subagent/descriptor', { version: 3, mode: 'continuable', provider: 'spawn', label: 'work' })
          root.session.append('subagent/catalog', { version: 3, childId: id, name: id, childCreatedAt: createdAt, mode: 'continuable', label: 'work' })
        }
      }
      ctx.sessionQuery.observeSession = async () => ({ source: 'live', header: root.session.header,
        cursor: root.session.seq - 1, inheritedEventCount: 0, projections: { values: { subagentCatalog: senders } }, [Symbol.dispose]() {} })
    } })
    const { TypertGatewayService } = await loadSDK('@deepseek-ai/dsh-api-gateway')
    const gateway = new TypertGatewayService(f.ctx, {})
    const invoke = (method, request = {}) => gateway.invoke({ namespace: 'workflowsControls', method,
      args: { input: { sessionId: 'root', request } }, peer: f.peer, signal: signal() })
    const model = async request => {
      const result = await f.execute('workflows_inbox', { request })
      assert.notEqual(result.isError, true, result.error?.message)
      return result.value
    }
    return { ...f, model, invoke }
  }
  let seedUnits, items, arrived
  await t.test('live', async t => {
    const f = await mount(t)
    const { model, invoke } = f
    await f.saveEnabledFixturePolicy(policy())
    const { leadRef } = await invoke('deliverySettings')
    const rights = ['facts', 'inboxBody', 'inboxUpdate']
    await invoke('configureDelivery', { workspaceId: 'W', confirmed: true, expectedPolicyRevision: 0, enabled: true,
      level: 'L0', operationId: 'grant', leadRef, expectedGrantRevision: 0, grants: { lead: rights, operator: rights, member: [] } })
    const send = i => {
      const mail = sdk.createUserMessage({ source: { kind: 'agent-message', form: 'relay', senderSessionId: senders[i % 6].id },
        content: [{ type: 'text', text: String(i) + 'a'.repeat(5000) }] })
      f.root.session.append('user/message', mail, { surfaceOp: 'append' })
      return mail.id
    }
    const expected = Array.from({ length: 15 }, (_, i) => send(i))
    f.root.session.append('turn/start', { turn: 1 })
    f.root.session.append('step/start', { turn: 1, step: 1 })
    const page = await model({ action: 'list' })
    assert.ok(page.next)
    items = [...page.items, ...(await model({ action: 'list', cursor: page.next })).items]
    assert.deepEqual(items.map(item => item.messageId), expected)
    assert.equal((await model(done(items[14], 'model'))).results[0].status, 'applied')
    f.ctx.on('session/flush', session => { if (session === f.root.session && !arrived) arrived = send(15) })
    assert.equal((await invoke('inbox', done(items[0], 'operator'))).results[0].status, 'applied')
    assert.ok(arrived)
    assert.equal((await invoke('inbox', { action: 'list' })).total, 14)
    seedUnits = f.snapshotUnits()
  })
  await t.test('restored', async t => {
    const { model, invoke } = await mount(t, seedUnits)
    const first = await model({ action: 'list' })
    const last = await model({ action: 'list', cursor: first.next })
    assert.equal(last.items.at(-1).messageId, arrived)
    const keys = [items[0], items[14], items[2]].map(({ itemId, version }) => ({ itemId, version }))
    const list = await invoke('inbox', { action: 'list', versions: keys })
    assert.deepEqual(list.items.map(item => [item.state, item.stateRevision]), [['done', 1], ['pending', 0], ['done', 1]])
    assert.equal((await model(done(items[14], 'model'))).replayed, true)
    const racing = await Promise.all([model(done(items[2], 'after')), invoke('inbox', done(items[2], 'competing'))])
    assert.deepEqual(racing.map(result => result.results[0].status).sort(), ['applied', 'conflict'])
    const after = await model({ action: 'list', versions: [keys[2]] })
    assert.deepEqual(after.items.map(i => [i.state, i.stateRevision]), [['done', 1]])
  })
})
