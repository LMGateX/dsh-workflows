import assert from 'node:assert/strict'
import test from 'node:test'
import { ComputePool, roomy } from './fixtures/compiled-compute.mjs'
import { signal } from './fixtures/runtime-host.mjs'
import { createTestSession } from './fixtures/session-sdk.mjs'

const { deliveryOrdinary, openDeliverySource } = await import('../src/controls/delivery-source.ts')
const grant = { sessionId: 'root', createdAt: 11, workspaceId: 'work', valid: () => true }

test('an invalid grant rejects before any Session or directory lookup', async () => {
  let touched = false
  await assert.rejects(openDeliverySource({ get() { touched = true } }, { ...grant, valid: () => false }), /delivery source unavailable/)
  assert.equal(touched, false)
})

function fixture() {
  const owner = createTestSession('root', [], { version: 4, id: 'root', createdAt: 11, isSeeded: false })
  const entry = { mode: 'continuable', id: 'child', name: 'assistant', label: 'work', createdAt: 22 }
  const child = { header: { id: entry.id, origin: 'subagent', parentSession: owner.id, createdAt: 22 } }
  const live = new Map([[owner.id, owner], [entry.id, child]])
  const current = { values: { subagentCatalog: [entry], agentTeam: { enabled: false } } }
  const metrics = { disposed: 0, flushes: 0 }
  // Native append/read; the Host boundary supplies directory, registry and a controllable durability witness.
  const services = {
    sessions: { get: id => live.get(id), async flush() { metrics.flushes++; return true } },
    agents: { get: () => undefined },
    sessionQuery: { async observeSession(id) {
      assert.equal(id, owner.id)
      return { source: 'live', cursor: owner.seq - 1, header: owner.header, inheritedEventCount: owner.inheritedEventCount,
        projections: current, [Symbol.dispose]() { metrics.disposed++ },
        get events() { assert.fail('never materialize whole logs') } }
    } },
  }
  const ctx = { ...services, get: key => services[key] }
  return { owner, child, services, ctx, current, metrics, live }
}

test('the reply address uses the direct catalog, never message text, a shadowed id or an external entry', async () => {
  const { emptyInbox, listInbox } = await import('../src/controls/delivery-inbox.ts')
  const { owner, ctx, current } = fixture()
  const [child] = current.values.subagentCatalog
  const external = { id: 'peer', createdAt: 18, name: 'bot', label: 'external', mode: 'external' }
  current.values.subagentCatalog.push(external)
  for (const row of [child, external]) {
    owner.append('subagent/catalog', { version: 3, childId: row.id, childCreatedAt: row.createdAt, mode: row.mode, name: row.name, label: row.label })
    owner.append('user/message', { id: 'notice-' + row.id, role: 'user', content: [{ type: 'text', text: 'Agent lead sent a message' }],
      source: { kind: 'subagent-settled', form: 'notice', senderSessionId: row.id, summary: 'summary' } }, { surfaceOp: 'append' })
  }
  async function items() {
    const lease = await openDeliverySource(ctx, grant)
    try { return (await listInbox(emptyInbox(), lease.source({ stamp: 'reader', startSeq: 0 }), { action: 'list' })).items }
    finally { lease.close() }
  }
  const before = await items()
  assert.deepEqual(before.map(i => [i.agentName, i.senderCreatedAt, i.continuable, i.replyTo]),
    [['assistant', 22, true, { agent: 'assistant' }], ['bot', 18, false, undefined]])
  delete child.name
  const [unnamed] = await items()
  assert.deepEqual([unnamed.replyTo, unnamed.itemId, unnamed.version], [{ agent: 'child' }, before[0].itemId, before[0].version])
  external.name = 'child'
  assert.equal((await items())[0].replyTo, undefined)
  child.name = 'child'
  assert.equal((await items())[0].replyTo, undefined)
})

test('the direct directory returns only current creation identities and marks partial coverage', async () => {
  const { ctx, current, child, metrics } = fixture()
  current.values.subagentCatalog.push({ id: 'retired', mode: 'continuable', label: 'old', createdAt: 9 })
  const read = async () => {
    const lease = await openDeliverySource(ctx, grant)
    try { return lease.source({ stamp: 'reader', startSeq: 0 }) } finally { lease.close() }
  }
  const first = await read()
  assert.deepEqual([...first.memberCreations], [['child', 22]])
  assert.equal(first.gap, true)
  child.header.createdAt++
  assert.equal((await read()).members.size, 0)
  child.header.createdAt--
  child.header.parentSession = 'elsewhere'
  assert.equal((await read()).members.size, 0)
  assert.equal(metrics.disposed, 3)
})

test('revoking the receiver after the last read prevents a cold projection from publishing', async () => {
  const { project } = await import('../src/controls/delivery-inbox-source.ts')
  const { ctx, owner } = fixture()
  for (let i = 0; i < 32768; ++i) owner.append('step/start', { step: i })
  let allowed = true
  const lease = await openDeliverySource(ctx, { ...grant, valid: () => allowed })
  try {
    const source = lease.source({ stamp: 'r', startSeq: 0 })
    const read = source.readEvents
    source.readEvents = async (from, end) => {
      const events = await read(from, end)
      if (end === source.end) allowed = false
      return events
    }
    await assert.rejects(project(source), /source-unavailable/)
  } finally { lease.close() }
})

function prepared() {
  const f = fixture()
  const { owner, live, services, current, metrics } = f
  live.delete(owner.id)
  const snapshot = { header: owner.header, eventCount: 2, revision: 'saved' }
  services.sessionPersistence = { identity: {}, async stat(id) { if (id === owner.id) return snapshot } }
  const events = [{ seq: 0 }, { seq: 1 }, { seq: 2, type: 'turn/end' }]
  services.sessionQuery.observeSession = async () => ({
    source: 'prepared', cursor: 2, revision: 'saved', header: owner.header, inheritedEventCount: 1, persistedEventCount: 2,
    data: { async readEvents(from, end) { return events.slice(from, end) } },
    projections: current, [Symbol.dispose]() { metrics.disposed++ },
  })
  return { ...f, snapshot }
}

test('cold ordinary mode needs the exact owner, current storage revision and a healthy saved projection', async () => {
  const { ctx, current, snapshot, metrics } = prepared()
  const mode = (createdAt = 11) => deliveryOrdinary(ctx, 'root', signal(), createdAt)
  assert.equal(await mode(), true)
  assert.equal(await mode(99), false)
  current.values.agentTeam.enabled = true
  assert.equal(await mode(), false)
  current.values.agentTeam = { enabled: false, failure: 'unknown' }
  assert.equal(await mode(), false)
  delete current.values.agentTeam
  assert.equal(await mode(), false)
  current.values.agentTeam = { enabled: false }
  snapshot.revision = 'different'
  assert.equal(await mode(), false)
  assert.equal(metrics.disposed, 6)
})

test('the live lease fixes an upper bound, keeps a per-session cache and rejects reads after revocation', async () => {
  const { ctx, owner, metrics } = fixture()
  owner.append('subagent/catalog', { version: 3, childId: 'child', childCreatedAt: 22, mode: 'continuable', name: 'assistant', label: 'work' })
  let allowed = true
  const lease = await openDeliverySource(ctx, { ...grant, valid: () => allowed })
  assert.equal(lease?.end, 1)
  const scope = { stamp: 'leader:read', startSeq: 0 }
  const source = lease.source(scope)
  assert.deepEqual([...source.members], ['child'])
  assert.ok(source.cache)
  owner.append('team/mode', { enabled: false })
  assert.deepEqual((await source.readEvents(0, 1)).map(e => e.type), ['subagent/catalog'])
  await assert.rejects(source.readEvents(0, 2), /delivery source unavailable/)
  const second = await openDeliverySource(ctx, grant)
  assert.equal(second.source(scope).cache, source.cache)
  second.close()
  second.close()
  allowed = false
  assert.equal(lease.valid(), false)
  await assert.rejects(source.readEvents(0, 1), /delivery source unavailable/)
  lease.close()
  assert.equal(metrics.disposed, 2)
  assert.equal(metrics.flushes, 0)
})

test('a cold lease excludes inherited and repair events, then refuses a changed backing log', async () => {
  const { ctx, snapshot, metrics } = prepared()
  const lease = await openDeliverySource(ctx, grant)
  assert.equal(lease.end, 2)
  const source = lease.source({ startSeq: 1, stamp: 'view' })
  assert.equal(source.cache, undefined)
  assert.deepEqual(await source.readEvents(1, 2), [{ seq: 1 }])
  await assert.rejects(source.readEvents(0, 2), /delivery source unavailable/)
  await assert.rejects(source.readEvents(2, 3), /delivery source unavailable/)
  assert.equal(await lease.flush(), true)
  snapshot.revision = 'replaced'
  assert.equal(await lease.flush(), false)
  await assert.rejects(source.readEvents(1, 2), /delivery source unavailable/)
  lease.close()
  assert.equal(metrics.disposed, 1)
  assert.equal(metrics.flushes, 0)
})

test('durable effects require both an effective flush participant and a materialized matching storage checkpoint', async () => {
  const { services, ctx, owner, metrics } = fixture()
  owner.append('team/mode', { enabled: false })
  const state = { header: owner.header, eventCount: 1, revision: 'stored' }
  const memory = await openDeliverySource(ctx, grant)
  assert.equal(await memory.flush(), false)
  assert.equal(metrics.flushes, 0)
  memory.close()
  services.sessionPersistence = { identity: {}, async stat() { return state } }
  const active = await openDeliverySource(ctx, grant)
  assert.equal(await active.flush(), true)
  assert.equal(metrics.flushes, 1)
  state.eventCount = 0
  assert.equal(await active.flush(), false)
  delete state.eventCount
  assert.equal(await active.flush(), false)
  state.sizeBytes = 10
  // A non-empty stale JSONL artifact alone cannot testify to this cut.
  assert.equal(await active.flush(), false)
  state.header = { ...owner.header, createdAt: 20 }
  assert.equal(await active.flush(), false)
  state.header = owner.header
  services.sessions.flush = async () => false
  assert.equal(await active.flush(), false)
  services.sessions.flush = async () => { throw new Error('private failure') }
  assert.equal(await active.flush(), false)
  active.close()
})

// Exercise the installed Store, Query, durable writer, Team and catalog projections.
// Synthetic original events are prior state here, not proof of AgentLoop delivery.
test('native JSONL reopens exactly the selected old original, and Team activation invalidates the lease', {
  skip: !process.env.DSH_CONTROLS_HOST_ROOT && 'requires the installed rc.4 Session services',
}, async t => {
  const { mkdtemp, realpath, rm } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { mountTestSession, loadSDK } = await import('./fixtures/session-sdk.mjs')
  const { sdk } = await import('./fixtures/runtime-host.mjs')
  const { carryInbox, emptyInbox, listInbox } = await import('../src/controls/delivery-inbox.ts')
  const root = await realpath(await mkdtemp(join(tmpdir(), 'delivery-source-')))
  let ctx
  const agents = new Map()
  t.after(async () => {
    await ctx?.fiber.dispose()
    assert.equal(await realpath(root), root)
    assert.ok(root.startsWith(join(await realpath(tmpdir()), 'delivery-source-')))
    await rm(root, { recursive: true })
  })
  async function mount() {
    ctx = new sdk.Context()
    await ctx.plugin((await loadSDK('@deepseek-ai/dsh-session-data-persisted')).default)
    await ctx.plugin((await loadSDK('@deepseek-ai/dsh-session-store')).SessionStore)
    await ctx.plugin(sdk.SessionProjectionRegistry)
    await (await loadSDK('@deepseek-ai/dsh-session-persistence-jsonl')).apply(ctx, { root, compression: 'none' })
    await ctx.plugin((await loadSDK('@deepseek-ai/dsh-session-query')).SessionQueryEngine)
    ctx.provide('workingDirectory', {})
    ctx.provide('agents', { get: id => agents.get(id), list: () => [...agents.values()] })
    await ctx.plugin((await loadSDK('@deepseek-ai/dsh-subagent')).default, { maxDepth: 4, maxActiveSubagents: 4 })
    await ctx.plugin((await loadSDK('@deepseek-ai/dsh-agent-team')).default, {})
    await ctx.fiber.await()
  }
  await mount()
  const session = await mountTestSession(ctx, ctx.sessions, 'root', { createdAt: 11 })
  const child = await mountTestSession(ctx, ctx.sessions, 'child', { createdAt: 22, origin: 'subagent', parentSession: 'root' })
  child.append('subagent/descriptor', { version: 3, mode: 'continuable', provider: 'spawn', label: 'work' })
  assert.equal(await ctx.sessions.flush(child), true)
  session.append('subagent/catalog', { version: 3, childId: 'child', childCreatedAt: 22, mode: 'continuable', name: 'assistant', label: 'work' })
  const send = text => {
    const message = sdk.createUserMessage({ source: { kind: 'agent-message', form: 'relay', senderSessionId: 'child' },
      content: [{ type: 'text', text }] })
    session.append('user/message', message, { surfaceOp: 'append' })
    return message.id
  }
  send('not selected')
  const chosen = send('requested\n原件。')
  const lease = await openDeliverySource(ctx, grant)
  const range = { startSeq: lease.end, stamp: 'reader' }
  // Only the caller registry is a fixture. Exercise rc.4's real address resolver
  // against the published catalog; actual send and recipient are Web obligations.
  const caller = { id: session.id, session }
  agents.set(session.id, caller)
  const live = await listInbox(emptyInbox(), lease.source({ ...range, startSeq: 0 }), { action: 'list' })
  const [first] = live.items
  for (const address of [first.replyTo.agent, first.senderSessionId])
    assert.equal(await ctx.subagents.resolveName(caller, address, signal()), child.id)
  agents.clear()
  const source = lease.source(range)
  assert.equal(await lease.flush(), true)
  await assert.rejects(carryInbox(source, ['1']), /invalid-reference/)
  const carryRefs = await carryInbox(source, [chosen])
  assert.equal(carryRefs.length, 1)
  assert.equal(carryRefs[0].includes(chosen), false)
  lease.close()
  await ctx.fiber.dispose()
  await mount()
  assert.equal((await ctx.sessionPersistence.stat('child'))?.header.createdAt, 22, 'durable child header')
  assert.equal(await deliveryOrdinary(ctx, 'root', signal(), 11), true)
  const cold = await openDeliverySource(ctx, grant)
  try {
    const listed = await listInbox(emptyInbox(), cold.source({ ...range, carryRefs }), { action: 'list' })
    assert.deepEqual(listed.items.map(item => item.blocks), [[{ type: 'text', text: 'requested\n原件。' }]])
    assert.deepEqual(listed.items.map(i => [i.messageId, i.senderCreatedAt, i.replyTo]), [[chosen, 22, { agent: 'assistant' }]])
    assert.equal(ctx.sessions.get('root'), undefined)
  } finally { cold.close() }
  const replacement = await mountTestSession(ctx, ctx.sessions, 'new-root', { createdAt: 78 })
  const activated = await openDeliverySource(ctx, { ...grant, sessionId: replacement.id, createdAt: 78 })
  replacement.append('team/mode', { enabled: true })
  try { assert.equal(activated.valid(), false) } finally { activated.close() }
})

test('a conflicting replacement child cannot inherit an in-flight original read', async () => {
  const { ctx, live, child } = fixture()
  const lease = await openDeliverySource(ctx, grant)
  const source = lease.source({ startSeq: 0, stamp: 'operator' })
  const reading = source.readEvents(0, 0)
  live.set('child', { header: { ...child.header, createdAt: 99 } })
  await assert.rejects(reading, /delivery source unavailable/)
  assert.equal(lease.valid(), false)
  lease.close()
})

test('an abort discards the returned lease before even reading the roster or entering the next batch', async () => {
  const { ctx, services, current, metrics } = fixture()
  const controller = new AbortController()
  const observe = services.sessionQuery.observeSession
  let reads = 0
  Object.defineProperty(current.values, 'subagentCatalog', { get() { reads++; return [] } })
  services.sessionQuery.observeSession = async id => {
    const lease = await observe(id)
    controller.abort()
    return lease
  }
  await assert.rejects(openDeliverySource(ctx, { ...grant, signal: controller.signal }))
  assert.equal(reads, 0)
  assert.equal(metrics.disposed, 1)
})

test('a large receiver rebuild uses compact worker replay but a small cache tail stays local', async t => {
  const { project, resolve } = await import('../src/controls/delivery-inbox-source.ts')
  const compute = new ComputePool({ probe: roomy })
  t.after(() => compute.dispose())
  const { owner, ctx } = fixture()
  const content = [{ type: 'text', text: 'only at source'.repeat(20000) }]
  owner.append('subagent/catalog', { childId: 'child', childCreatedAt: 22, mode: 'continuable' })
  for (let step = 0; step < 32766; step++) owner.append('step/start', { step })
  owner.append('user/message', { role: 'user', id: 'receipt', content,
    source: { kind: 'agent-message', form: 'relay', senderSessionId: 'child' } }, { surfaceOp: 'append' })
  async function snapshot() {
    const lease = await openDeliverySource(ctx, { ...grant, compute })
    try {
      const source = lease.source({ stamp: 'r', startSeq: 0 })
      const { rows, gap } = await project(source)
      assert.deepEqual([gap, rows.map(r => r.messageId)], [false, ['receipt']])
      assert.deepEqual((await resolve(source, rows[0])).blocks, content)
    } finally { lease.close() }
  }
  await snapshot()
  const { completed, bytesIn, bytesOut } = compute.stats()
  assert.ok(completed > 0 && bytesIn === owner.seq && bytesOut < 100)
  for (let step = 0; step < 128; step++) owner.append('step/start', { step })
  await snapshot()
  assert.equal(compute.stats().completed, completed)
})

test('a prepared log replaced while the worker runs cannot publish an obsolete projection', async t => {
  const { project } = await import('../src/controls/delivery-inbox-source.ts')
  const compute = new ComputePool({ probe: roomy })
  t.after(() => compute.dispose())
  const { ctx, services, snapshot } = prepared()
  const observe = services.sessionQuery.observeSession
  snapshot.eventCount = 32769
  services.sessionQuery.observeSession = async () => ({ ...await observe(), cursor: snapshot.eventCount - 1,
    persistedEventCount: snapshot.eventCount, data: { async readEvents(from, to) {
      if (to === snapshot.eventCount) setImmediate(() => { snapshot.revision = 'replaced' })
      return Array.from({ length: to - from }, (_, i) => ({ seq: from + i, type: 'step/end' }))
    } } })
  const lease = await openDeliverySource(ctx, { ...grant, compute })
  try {
    await assert.rejects(project(lease.source({ stamp: 'r', startSeq: 1 })), /source-unavailable/)
    assert.equal(compute.stats().completed, 1)
  } finally { lease.close() }
})
