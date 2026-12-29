import assert from 'node:assert/strict'
import test from 'node:test'
import { sdk, signal } from './fixtures/runtime-host.mjs'
import { createTestSession } from './fixtures/session-sdk.mjs'
const { createDeliveryService } = await import('../src/controls/delivery-service.ts')
const { probeHandoff } = await import('../src/controls/delivery-probe.ts')

const message = source => sdk.createUserMessage({ source, content: [{ type: 'text', text: 'private content' }] })
const user = message({ kind: 'user' })
const mail = () => message({ kind: 'agent-message', form: 'relay', senderSessionId: 'private-child' })

async function fixture() {
  const id = 'recipient', header = { version: 4, id, createdAt: 11, isSeeded: false }
  const session = createTestSession(id, [], header), agent = { id, session }
  const child = { id: 'private-child', mode: 'continuable', createdAt: 12, name: 'child' }
  session.append('subagent/catalog', { version: 3, childId: child.id, childCreatedAt: 12, mode: child.mode, name: child.name, label: 'member' })
  const state = { configured: true, valid: true, revision: 1, opens: 0, stats: 0, closes: 0, logs: [] }
  const ctx = { get(key) { return this[key] }, logger: () => ({ info: (_, s) => state.logs.push(s) }),
    agents: { get: key => key === id ? agent : undefined },
    sessions: { get: key => key === id ? session : undefined, flush: async () => true },
    sessionPersistence: { async stat(key) {
      if (key === id) return { header, revision: 'ok', eventCount: session.seq }
      state.stats++
      if (!state.gap) return { header: { ...child, origin: 'subagent', parentSession: id } }
    } },
    sessionQuery: { async observeSession() {
      state.opens++
      return { source: 'live', cursor: session.seq - 1, header: session.header, inheritedEventCount: 0,
        projections: { values: { subagentCatalog: [child] } }, [Symbol.dispose]() { state.closes++ } }
    } } }
  const cut = { modelInboxAllowed: true, instance: { ownerSessionId: id, instrumentInstanceId: 'I', controlWorkspaceId: 'W' },
    coordinator: true, ownerCreatedAt: 11, leadRef: 'lead', actorRef: 'lead', proof: 'test',
    current: () => state.valid, verify: async () => state.verify?.(), commit: async fn => fn() }
  let row
  const table = { get: () => row, put: async (_, v) => { row = v }, update: async (_, fn) => { row = fn(row) } }
  const service = createDeliveryService(ctx, { withDeliveryContext: (c, id, s, w, fn) => fn(cut) }, async () => table,
    async () => ({ forWorkspace: () => ({ revision: state.revision, configured: state.configured, epoch: 'test',
      delivery: { workspaceId: 'W', revision: 0, source: 'none', stamp: 'none', policy: null, lastDenied: { lead: 0, operator: 0, routeLead: 0 } }, valid: () => true }) }), async () => {})
  const caller = { kind: 'agent', principalId: 'agent:' + id, sessionId: id }
  const sync = () => service.synchronize(caller, 'W', signal())
  const step = (...batch) => service.propose(caller, signal(), 1, batch)
  const splice = (inserted, removedCount = 0, outcome) => session.append('agent/inbox/spliced', { target: 'next-step', start: 0,
    inserted, removedCount, ...(outcome && { outcome }) })
  const enter = () => session.append('step/start', { turn: 1, step: 1 })
  const interrupt = () => session.append('turn/end', { turn: 1, reason: { kind: 'interrupted' } })
  const commit = m => session.append('user/message', m, { surfaceOp: 'append' })
  const invoke = raw => service.invoke('inbox', caller, id, raw, signal())
  await service.ready(); await sync()
  return { ctx, service, session, state, sync, step, splice, enter, interrupt, commit, invoke }
}

test('closed readers leave a live publication check through budgeting and last-minute exact reloads', async () => {
  for (const mode of ['arrival', 'selected', 'reload']) {
    const { ctx, step, state, splice, commit, enter, invoke } = await fixture()
    const a = mail()
    splice([a]); splice([], 1)
    let proposal = await step(a)
    if (mode !== 'arrival') {
      enter(); commit(proposal.handoff.apply([a])[0])
      const { itemId, version } = (await invoke({ action: 'list' })).items[0]
      if (mode === 'selected') {
        await invoke({ action: 'update', operationId: 'pick', changes: [{ itemId, version, expectedStateRevision: 0, to: 'current' }] })
        proposal = await step(user)
        assert.deepEqual(proposal.current[0].blocks, a.content)
      } else {
        proposal = await step(user)
        const [restored] = await proposal.reload([{ itemId, version }])
        assert.deepEqual(restored.blocks, a.content)
      }
    }
    assert.equal(state.opens, state.closes)
    assert.equal(proposal.valid(), true)
    const before = state.stats
    ctx.sessionPersistence = { ...ctx.sessionPersistence, identity: Symbol() }
    assert.equal(proposal.valid(), false, mode)
    assert.equal(state.stats, before)
  }
})

test('idle steps read only the tail; an ordinary cancellation costs at most one directory, even after closing', async () => {
  const { service, state, sync, step, splice, enter, interrupt } = await fixture()
  await step(user)
  splice([user]); splice([], 1); enter(); interrupt()
  await step(user); await step(user)
  assert.equal(state.stats, 1)
  assert.equal(service.metrics().empty, 2)
  state.configured = false; state.revision++; await sync(); await step(user)
  const before = service.metrics().events
  enter(); await step(user); await step(user)
  assert.equal(service.metrics().events, before + 1)
  assert.equal(state.opens, 2) // route change revalidates the prior exception once
  assert.equal(state.closes, state.opens)
})

test('cancelled, native and noticed inputs cannot make a later empty step permanently slow', async () => {
  for (const mode of ['cancel', 'native', 'notice']) {
    const { state, splice, enter, interrupt, step, commit } = await fixture()
    const item = mail()
    splice([item]); splice([], 1, mode === 'cancel' ? 'canceled' : undefined)
    const admitted = mode === 'notice' ? (await step(item)).handoff.apply([item])[0] : item
    enter(); if (mode !== 'cancel') commit(admitted)
    interrupt()
    const before = state.opens
    for (let i = 0; i < 3; i++) assert.deepEqual((await step(user)).handoff.apply([user]), [user])
    assert.equal(state.opens, before + 1, mode)
  }
})

test('a review covering an earlier exception cannot mask another interrupted batch', async () => {
  const { splice, enter, interrupt, step, commit } = await fixture()
  splice([mail()]); splice([], 1); enter(); interrupt()
  const earlier = (await step(user)).handoff.apply([user])[1]
  splice([mail()]); splice([], 1); enter(); interrupt()
  commit(earlier)
  for (let i = 0; i < 2; i++) assert.equal((await step(user)).handoff.apply([user])[1].source.form, 'review')
})

test('a gap cannot dismiss interrupted mail; only a committed, bounded review covers it', async () => {
  const { state, splice, enter, interrupt, step, commit } = await fixture()
  splice([mail()]); splice([], 1); enter(); interrupt()
  state.gap = true; assert.deepEqual((await step(user)).handoff.apply([user]), [user]); state.gap = false
  const review = (await step(user)).handoff.apply([user])[1]
  assert.equal(review.source.form, 'review')
  commit(message({ ...review.source, through: 99999 }))
  assert.equal((await step(user)).handoff.apply([user])[1].source.form, 'review')
  commit(review)
  assert.deepEqual((await step(user)).handoff.apply([user]), [user])
  assert.equal(state.opens, 3)
})

test('one lease restores selected mail and routes a new claim while refresh always opens a fresh cut', async () => {
  const { service, state, splice, step, enter, commit, invoke, sync } = await fixture()
  const a = mail(), b = mail()
  splice([a]); splice([], 1)
  const [notice] = (await step(a)).handoff.apply([a])
  assert.equal(notice.source.form, 'notice')
  enter(); commit(notice); await step(user)
  assert.equal(state.stats, 1)
  const { itemId, version } = (await invoke({ action: 'list' })).items[0]
  await invoke({ action: 'update', operationId: 'select', changes: [{ itemId, version, expectedStateRevision: 0, to: 'current' }], refresh: true })
  assert.equal(service.metrics().refresh.opens, 1)
  splice([b]); state.configured = false; state.revision++; await sync(); splice([], 1)
  const before = state.opens, result = await step(b)
  assert.equal(result.current[0].itemId, itemId)
  assert.equal(result.handoff.apply([b])[0].source.messageId, b.id)
  assert.equal(state.opens - before, 1)
  assert.equal(state.closes, state.opens)
  state.verify = () => { state.valid = false }
  assert.equal(await step(b), undefined)
  assert.equal(state.closes, state.opens)
})

test('automatic body restoration never joins the responsibility directory or expose task annotations', async () => {
  const { service, session, step, splice, enter, commit, invoke } = await fixture()
  const item = mail()
  splice([item]); splice([], 1)
  const [notice] = (await step(item)).handoff.apply([item])
  enter(); commit(notice)
  const { itemId, version } = (await invoke({ action: 'list' })).items[0]
  await invoke({ action: 'update', operationId: 'select', changes: [{ itemId, version, expectedStateRevision: 0, to: 'current' }] })
  await service.invoke('configureDelivery', { kind: 'user', sessionId: null, principalId: 'operator' }, session.id, {
    operationId: 'explicit', confirmed: true, expectedPolicyRevision: 0, workspaceId: 'W', level: 'L0', enabled: true, leadRef: 'lead', expectedGrantRevision: 0,
    grants: { lead: ['inboxBody', 'inboxUpdate'], member: [], operator: [] } }, signal())
  for (let i = 0; i < 2; i++) {
    const result = await step(user)
    assert.equal(result.missing, false)
    assert.deepEqual(result.current[0].blocks, item.content)
    assert.equal(result.current[0].responsibilities, undefined)
  }
  assert.equal(service.metrics().precise, 1)
  // There is no sourced responsibility to look up, even on an explicit read.
  const page = await invoke({ action: 'list' })
  assert.deepEqual(page.items[0].blocks, item.content)
  assert.equal(page.items[0].responsibilities, undefined)
})

test('incomplete and advancing reads publish no new cursor', async () => {
  let fault = true
  const reads = [], session = { header: { createdAt: 1 }, inheritedEventCount: 0, seq: 3, async readEvents(a, b) {
    reads.push(a)
    if (fault) return []
    if (reads.length === 2) this.seq++
    return Array.from({ length: b - a }, (_, n) => ({ type: 'step/end', seq: a + n }))
  } }
  const probe = () => probeHandoff(session, 1, { proof: 'route', ranges: [{ from: 1, end: null }] }, [], () => true, { events: 0 })
  assert.equal(await probe(), 'unknown'); fault = false
  assert.equal(await probe(), 'unknown'); assert.equal(await probe(), 'skip'); assert.equal(await probe(), 'skip')
  assert.deepEqual(reads, [1, 1, 1])
})

test('a normally committed non-direct message cannot poison subsequent idle or closed steps', async () => {
  const { session, splice, enter, interrupt, step, state, commit, sync } = await fixture()
  const native = message({ kind: 'agent-message', form: 'relay', senderSessionId: 'grandchild' })
  splice([native]); splice([], 1)
  assert.deepEqual((await step(native)).handoff.apply([native]), [native])
  enter(); commit(native); session.append('turn/end', { turn: 1, reason: { kind: 'completed' } })
  enter(); interrupt()
  for (const enabled of [true, false]) {
    if (!enabled) { state.configured = false; state.revision++; await sync() }
    const before = state.opens
    for (let n = 0; n < 4; n++) assert.deepEqual((await step(user)).handoff.apply([user]), [user])
    assert.equal(state.opens - before, 1)
  }
})

test('closing before first enqueue cannot strand native or reinserted mail on the slow path', async () => {
  for (const kind of ['interrupted', 'error']) for (const replay of [false, true]) {
    const { service, session, state, sync, splice, enter, commit, step } = await fixture()
    state.configured = false; state.revision++; await sync()
    const item = mail()
    splice([item]); splice([], 1)
    if (replay) { splice([item]); splice([], 1) }
    enter(); if (replay) commit(item)
    session.append('turn/end', { turn: 1, reason: { kind } })
    for (let i = 0; i < 3; i++) assert.deepEqual((await step(user)).handoff.apply([user]), [user])
    assert.equal(state.opens, 1)
    assert.equal(service.metrics().skipped, 2)
  }
})

test('a committed same-ID return during takeover needs no repeated replay, but an earlier unsettled claim survives closure', async () => {
  const { state, sync, splice, enter, commit, step, interrupt, service, session } = await fixture()
  const a = mail(), b = mail()
  splice([a]); splice([], 1); splice([a]); splice([], 1); enter(); commit(a); interrupt()
  await step(user); await step(user)
  assert.equal(state.opens, 1)
  assert.equal(service.metrics().events, session.seq - 1) // one tail, no second full replay
  splice([b]); state.configured = false; state.revision++; await sync()
  splice([], 1); enter(); interrupt()
  for (let i = 0; i < 2; i++) assert.equal((await step(user)).handoff.apply([user])[1].source.form, 'review')
})

test('only verified complete exact dispositions discharge every remaining interruption, without advancing review through', async () => {
  const { state, splice, enter, step, interrupt, invoke, session } = await fixture()
  const arrive = () => { splice([mail()]); splice([], 1); enter(); interrupt() }
  arrive(); arrive()
  const [a, b] = (await invoke({ action: 'list' })).items
  const finish = ({ itemId, version }) => invoke({ action: 'update', operationId: itemId,
    changes: [{ itemId, version, expectedStateRevision: 0, to: 'done' }] })
  await finish(a)
  assert.equal((await step(user)).handoff.apply([user])[1].source.form, 'review')
  await finish(b)
  const before = state.opens
  state.gap = true; await step(user); state.gap = false
  state.verify = () => { state.valid = false }
  assert.equal(await step(user), undefined)
  state.valid = true; delete state.verify
  const end = session.seq
  for (let i = 0; i < 3; i++) assert.deepEqual((await step(user)).handoff.apply([user]), [user])
  assert.equal(state.opens - before, 3)
  assert.equal(session.seq, end)
  arrive()
  assert.equal((await step(user)).handoff.apply([user])[1].source.form, 'review')
})

test('one done exception is rechecked after authority changes and never discharged by an unrelated done version', async () => {
  const { state, splice, enter, step, interrupt, invoke, session } = await fixture()
  splice([mail()]); splice([], 1); enter(); interrupt()
  const [{ itemId, version }] = (await invoke({ action: 'list' })).items
  const result = await invoke({ action: 'update', operationId: 'finished',
    changes: [{ itemId, version, expectedStateRevision: 0, to: 'done' }] })
  assert.equal(result.results[0].status, 'applied')
  const before = state.opens
  await step(user); await step(user)
  assert.equal(state.opens - before, 1)
  state.revision++
  await step(user); await step(user)
  assert.equal(state.opens - before, 2)
  // A later catalog observation invalidates the old directory evidence.
  session.append('subagent/catalog', { version: 3, childId: 'private-child', childCreatedAt: 12, mode: 'continuable', name: 'child', label: 'member' })
  await step(user); await step(user)
  assert.equal(state.opens - before, 3)
  splice([mail()]); splice([], 1); enter(); interrupt()
  assert.equal((await step(user)).handoff.apply([user])[1].source.form, 'review')
})

test('service timing rolls over without logging identities, text or a per-step diagnostic', async () => {
  const { state, service, step } = await fixture()
  await step(mail())
  for (let i = 1; i < 255; i++) await step(user)
  assert.equal(state.logs.length, 0)
  await step(user)
  assert.equal(state.logs.length, 1)
  assert.doesNotMatch(state.logs[0], /private|recipient/)
  assert.equal(JSON.parse(state.logs[0]).empty, 255)
  assert.equal(service.metrics().proposals, 0)
})

test('only inbox access is advertised, never the responsibility service', async () => {
  const { service, session, ctx } = await fixture()
  const operator = { kind: 'user', sessionId: null, principalId: 'operator' }
  assert.deepEqual((await service.invoke('deliverySettings', operator, session.id, {}, signal())).supportedRights, ['inboxBody', 'inboxUpdate'])
  assert.equal(service.observe, undefined)
  await assert.rejects(service.invoke('responsibility', operator, session.id, {}, signal()), { code: 'access-denied' })
  assert.deepEqual(service.names(ctx.agents.get(session.id), session.id, 'W'), ['workflows_inbox'])
})
