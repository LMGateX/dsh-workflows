import assert from 'node:assert/strict'
import test from 'node:test'
import './fixtures/runtime-host.mjs'
import { createTestSession } from './fixtures/session-sdk.mjs'

const { openDeliverySource } = await import('../src/controls/delivery-source.ts')
const { currentInbox, listInbox, updateInbox } = await import('../src/controls/delivery-inbox.ts')

async function fixture() {
  const header = { version: 4, id: 'root', createdAt: 11, isSeeded: false }
  const owner = createTestSession('root', [], header)
  const catalog = Array.from({ length: 12 }, (_, i) => ({ id: 'kid' + i, name: 'helper' + i, createdAt: i + 20, mode: 'continuable' }))
  const headers = new Map()
  for (const row of catalog) {
    headers.set(row.id, { ...row, parentSession: owner.id, origin: 'subagent' })
    owner.append('subagent/catalog', { version: 3, childId: row.id, childCreatedAt: row.createdAt, mode: row.mode, name: row.name, label: 'work' })
  }
  const calls = []
  const ctx = { get(key) { return this[key] }, sessions: { get: id => id === owner.id ? owner : undefined },
    sessionPersistence: { async stat(id) { calls.push(id); return { header: headers.get(id) } } },
    sessionQuery: { async observeSession() { return { source: 'live', cursor: owner.seq - 1, header: owner.header, inheritedEventCount: 0,
      projections: { values: { subagentCatalog: catalog } }, [Symbol.dispose]() {} } } } }
  const grant = { sessionId: owner.id, createdAt: header.createdAt, workspaceId: 'W', valid: () => true }
  const msg = (id, text, senderSessionId = 'kid0') => ({ id, role: 'user', content: [{ type: 'text', text }],
    source: { kind: 'agent-message', form: 'relay', senderSessionId } })
  const append = message => owner.append('user/message', message, { surfaceOp: 'append' })
  const messages = [msg('b', 'second'), msg('a', 'first')]
  const seq = owner.seq
  owner.append('agent/inbox/spliced', { target: 'next-step', start: 0, inserted: messages })
  owner.append('agent/inbox/spliced', { target: 'next-step', start: 0, removedCount: 2, inserted: [] })
  owner.append('step/start', { turn: 1, step: 1 })
  for (const m of messages.toReversed()) append({ ...msg('notice-' + m.id, 'short'),
    source: { kind: 'workflows-inbox', form: 'notice', formatVersion: 1, messageId: m.id, seq, senderSessionId: 'kid0' } })
  const state = { entries: [] }
  const range = { stamp: 'grant', startSeq: 0, closed: false, takeover: [{ from: 0, end: null }], legacy: [], intervals: [], carryRefs: [] }
  const lease = await openDeliverySource(ctx, grant)
  try {
    const source = lease.source(range)
    const { items } = await listInbox(state, source, { action: 'list' })
    assert.deepEqual(items.map(i => i.messageId), ['b', 'a'])
    await updateInbox(state, source, { action: 'update', operationId: 'pick', changes: items.toReversed().map(({ itemId, version }) =>
      ({ itemId, version, expectedStateRevision: 0, to: 'current' })) })
  } finally { lease.close() }
  async function restore(fast = true) {
    calls.length = 0
    const stats = { statCount: 0, directoryCount: 0, directorySize: 0, directoryMs: 0 }
    const lease = await openDeliverySource(ctx, { ...grant, stats, ...(fast && { current: { ...range, state } }) })
    try {
      if (lease.current) assert.throws(() => lease.source(range))
      const items = lease.current ?? await currentInbox(state, lease.source(range))
      assert.equal(stats.statCount, calls.length)
      return { items, stats, hit: !!lease.current }
    } finally { lease.close() }
  }
  return { calls, owner, state, range, restore, append, msg, catalog, headers, ctx, grant }
}

test('one cold sender restores two exact originals in arrival order across step and closure', async () => {
  const { restore, owner, calls, range, state } = await fixture()
  const visible = items => items.map(({ itemId, version, seq, arrivalSeq, arrivalIndex, sender, senderCreatedAt, kind, messageId, blocks }) =>
    ({ itemId, version, seq, arrivalSeq, arrivalIndex, sender, senderCreatedAt, kind, messageId, blocks }))
  const expected = visible((await restore(false)).items)
  for (const closed of [false, true]) {
    owner.append('step/end', { turn: 1, step: 1 })
    if (closed) Object.assign(range, { stamp: 'closed', closed, intervals: [{ from: 0, end: owner.seq }], takeover: [{ from: 0, end: owner.seq }] })
    const result = await restore()
    assert.equal(result.hit, true)
    assert.deepEqual(calls, ['kid0'])
    assert.deepEqual(visible(result.items), expected)
  }
  state.entries[0].state = 'done'
  assert.deepEqual(visible((await restore()).items), expected.slice(0, 1))
})

test('shadowing, old creation identity or a different version never authorize cached recovery', async () => {
  const { restore, calls, catalog, headers, state } = await fixture()
  catalog[1].name = catalog[0].name
  const shadowed = await restore()
  assert.equal(shadowed.stats.fallback, 'directory')
  assert.equal(shadowed.items[0].replyTo, undefined)
  assert.equal(calls.length, catalog.length)
  catalog[1].name = 'helper1'
  headers.get('kid0').createdAt++
  await assert.rejects(restore(), /source-unavailable/)
  assert.equal(calls.length, catalog.length)
  assert.equal(new Set(calls).size, catalog.length)
  headers.get('kid0').createdAt--
  state.entries[0].version = 'x'.repeat(43)
  await assert.rejects(restore(), /source-unavailable/)
  assert.equal(calls.length, catalog.length)
})

test('the exact route, workspace and sender association are rechecked', async () => {
  const { restore, calls, catalog, grant, range, headers } = await fixture()
  grant.workspaceId = 'other'
  await assert.rejects(restore(), /source-unavailable/)
  grant.workspaceId = 'W'
  range.takeover = []
  await assert.rejects(restore(), /source-unavailable/)
  range.takeover = [{ from: 0, end: null }]
  headers.get('kid0').parentSession = 'other'
  await assert.rejects(restore(), /source-unavailable/)
  assert.equal(calls.length, catalog.length)
})

test('ordinary user and job batches keep selected coordinates; ambiguous queue removals fall back', async () => {
  const { owner, restore, calls, catalog } = await fixture()
  for (const kind of ['user', 'tool-jobs']) {
    const message = { role: 'user', id: kind, source: { kind }, content: [{ type: 'text', text: 'continue' }] }
    const target = kind === 'user' ? 'next-turn' : 'next-step'
    owner.append('agent/inbox/spliced', { target, start: 0, inserted: [message] })
    owner.append('agent/inbox/spliced', { target, start: 0, removedCount: 1, inserted: [] })
    const result = await restore()
    assert.equal(result.hit, true)
    assert.deepEqual(calls, ['kid0'])
  }
  owner.append('agent/inbox/spliced', { target: 'next-step', start: 0, removedCount: 1, inserted: [] })
  assert.equal((await restore()).hit, false)
  assert.equal(calls.length, catalog.length)
})

test('conflicting replay forces full recovery, never a stale original', async () => {
  const { restore, calls, catalog, append, msg } = await fixture()
  append(msg('a', 'different'))
  for (let step = 0; step < 2; step++) {
    const result = await restore()
    assert.equal(result.stats.fallback, 'delta')
    assert.equal(calls.length, catalog.length)
    assert.equal(result.items[1].unavailable, 'source-conflict')
    assert.equal(result.items[1].blocks, undefined)
  }
})

test('an unrelated missing child cannot make a later complete source look gap-free', async () => {
  const { restore, calls, catalog, grant, range, ctx, headers } = await fixture()
  headers.delete('kid1')
  assert.equal((await restore()).hit, true)
  calls.length = 0
  const full = await openDeliverySource(ctx, grant)
  try {
    assert.equal(full.current, undefined)
    assert.equal(full.source(range).gap, true)
    assert.equal(calls.length, catalog.length)
  } finally { full.close() }
})

test('revocation while checking a selected sender drops the read', async () => {
  const { restore, grant, ctx } = await fixture()
  const stat = ctx.sessionPersistence.stat
  let allowed = true
  grant.valid = () => allowed
  ctx.sessionPersistence.stat = async id => { allowed = false; return stat(id) }
  await assert.rejects(restore(), /delivery source unavailable/)
})

test('the original coordinate is read again and content changes cannot satisfy its version', async () => {
  const { restore, owner } = await fixture()
  const read = owner.readEvents.bind(owner)
  owner.readEvents = async (from, to) => {
    const events = structuredClone(await read(from, to))
    for (const event of events) if (event.type === 'agent/inbox/spliced' && event.data.inserted.length)
      event.data.inserted[0].content[0].text = 'changed'
    return events
  }
  const result = await restore()
  assert.equal(result.stats.fallback, 'original')
  assert.equal(result.items[0].blocks, undefined)
  assert.equal(result.items[0].unavailable, 'source-unavailable')
})


test('legacy commit coordinates survive, independently rechecking each distinct sender', async () => {
  const { owner, restore, calls, ctx, grant, range, append, msg, state } = await fixture()
  range.legacy = [{ from: owner.seq, end: null }]
  append({ ...msg('legacy', 'settled'), source: { kind: 'subagent-settled', form: 'notice', senderSessionId: 'kid1', summary: 'private' } })
  const lease = await openDeliverySource(ctx, grant)
  try {
    const source = lease.source(range)
    const { items } = await listInbox(state, source, { action: 'list' })
    const { itemId, version } = items.find(row => row.messageId === 'legacy')
    await updateInbox(state, source, { action: 'update', operationId: 'also', changes: [
      { itemId, version, expectedStateRevision: 0, to: 'current' },
    ] })
  } finally { lease.close() }
  const hot = await restore()
  assert.deepEqual(calls, ['kid0', 'kid1'])
  assert.deepEqual(hot.items.map(row => row.messageId), ['b', 'a', 'legacy'])
  assert.deepEqual(hot.items[2].blocks, [{ type: 'text', text: 'settled' }])
  assert.equal(hot.items[2].summary, undefined)
  assert.equal(hot.items[2].seq, owner.seq - 1)
  assert.equal(hot.items[2].arrivalSeq, undefined)
  assert.equal(hot.items[2].senderCreatedAt, 21)
})

test('a failed tail read falls back to the unchanged full projection; no partial cursor escapes', async () => {
  const { owner, restore, calls, catalog } = await fixture()
  const read = owner.readEvents.bind(owner)
  const end = owner.seq
  owner.append('step/end', { turn: 1, step: 1 })
  let attempts = 0
  owner.readEvents = async (from, to) => {
    if (from === end && !attempts++) return []
    return read(from, to)
  }
  const full = await restore()
  assert.equal(attempts, 2)
  assert.equal(full.stats.fallback, 'delta')
  assert.equal(calls.length, catalog.length)
  assert.equal((await restore()).hit, true)
  assert.deepEqual(calls, ['kid0'])
})


test('a replacement authorization starts from the complete source even with unchanged native identifiers', async () => {
  const { grant, restore, calls, catalog } = await fixture()
  grant.authorityKey = 'another-instance-or-grant'
  const result = await restore()
  assert.equal(result.hit, false)
  assert.equal(calls.length, catalog.length)
  assert.equal((await restore()).hit, true)
})

for (const exact of [true, false]) {
  test(`${exact ? 'exact' : 'full'} publication survives close without using the disposed observation and rejects provider changes`, async () => {
    const { ctx, grant, range, state, owner, calls } = await fixture()
    const observe = ctx.sessionQuery.observeSession
    const mode = { enabled: false }
    ctx.agentTeams = {}
    ctx.sessionProjections = { getProjections: () => ({ values: { agentTeam: mode } }) }
    ctx.sessionPersistence.identity = {}
    let disposed = false, allowed = true
    ctx.sessionQuery.observeSession = async () => {
      const observation = await observe()
      observation.projections.values.agentTeam = mode
      return new Proxy(observation, { get(target, key) {
        assert.equal(disposed, false, 'post-close checks must not dereference the observation')
        if (key === Symbol.dispose) return () => { disposed = true }
        return target[key]
      } })
    }
    const lease = await openDeliverySource(ctx, { ...grant, valid: () => allowed, ...(exact && { current: { ...range, state } }) })
    assert.equal(!!lease.current, exact)
    const { publicationValid } = lease
    assert.equal(publicationValid(), true)
    lease.close()
    assert.equal(disposed, true)
    assert.equal(lease.valid(), false)
    assert.throws(() => lease.source(range))
    owner.append('step/end', { turn: 1, step: 2 })
    calls.length = 0
    assert.equal(publicationValid(), true)
    for (const name of ['sessionQuery', 'sessionPersistence', 'sessionProjections', 'agentTeams']) {
      const original = ctx[name]
      ctx[name] = { ...original }
      assert.equal(publicationValid(), false, name)
      ctx[name] = original
    }
    const old = ctx.sessionPersistence.identity
    ctx.sessionPersistence.identity = {}
    assert.equal(publicationValid(), false)
    ctx.sessionPersistence.identity = old
    mode.enabled = true
    assert.equal(publicationValid(), false)
    mode.enabled = false
    assert.equal(publicationValid(), true)
    allowed = false
    assert.equal(publicationValid(), false)
    assert.deepEqual(calls, [])
  })

  test(`${exact ? 'exact' : 'full'} publication rechecks the registered receiver and bound child sessions`, async () => {
    const { ctx, grant, range, state, owner, headers } = await fixture()
    const child = { header: headers.get('kid0') }
    const live = new Map([[owner.id, owner], ['kid0', child]])
    ctx.sessions.get = id => live.get(id)
    const lease = await openDeliverySource(ctx, { ...grant, ...(exact && { current: { ...range, state } }) })
    const { publicationValid } = lease
    lease.close()
    assert.equal(publicationValid(), true)
    live.delete('kid0')
    assert.equal(publicationValid(), false)
    live.set('kid0', { ...child })
    assert.equal(publicationValid(), false)
    live.set('kid0', child)
    live.set('kid1', { header: { ...headers.get('kid1'), createdAt: 900 } })
    assert.equal(publicationValid(), exact, 'unrelated children are outside selected-only publication')
    live.delete('kid1')
    assert.equal(publicationValid(), true)
    live.set(owner.id, { header: owner.header, seq: owner.seq })
    assert.equal(publicationValid(), false)
  })
}
