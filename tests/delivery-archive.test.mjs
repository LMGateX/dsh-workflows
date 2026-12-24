import assert from 'node:assert/strict'
import test from 'node:test'
import { actualAgent, sdk } from './fixtures/runtime-host.mjs'
import { createTestSession } from './fixtures/session-sdk.mjs'
const { emptyInbox, listInbox, updateInbox, validateInbox } = await import('../src/controls/delivery-inbox.ts')
const { archiveWrite, archiveRead, parseArchiveReceipt, validateArchive } = await import('../src/controls/delivery-archive.ts')

function setup() {
  const session = createTestSession('lead', [], actualAgent('lead').session.header)
  const members = new Set(['a', 'b'])
  for (const childId of members) session.append('subagent/catalog',
    { version: 3, childId, childCreatedAt: 1, mode: 'continuable', name: 'agent', label: 'test' })
  const source = () => ({ identity: 'lead:1', stamp: 'reader:1', archiveScope: 'scope', archiveAuthority: 'scope',
    members, memberCreations: new Map([['a', 1], ['b', 1]]), startSeq: 0, end: session.seq, inheritedEventCount: 0,
    readEvents: (start, end) => session.readEvents(start, end) })
  const deliver = (count = 1, senderSessionId = 'a') => {
    for (let i = 0; i < count; i++) session.append('user/message', sdk.createUserMessage({
      content: [{ type: 'text', text: 'private original' }], source: { kind: 'agent-message', form: 'relay', senderSessionId }
    }), { surfaceOp: 'append' })
  }
  let n = 0
  const f = { state: emptyInbox(), deliver, source,
    list: async (request = {}) => (await listInbox(f.state, source(), { action: 'list', ...request })).items,
    write: (request, extra) => archiveWrite(f.state, { ...source(), ...extra }, { operationId: `op${++n}`, ...request }),
    preview: (mode = 'archive', filter = {}) => f.write({ action: 'archivePreview', mode, filter, reason: 'reviewed' }),
    history: (request = {}, extra) => archiveRead(f.state, { ...source(), ...extra }, { action: 'archiveHistory', ...request }),
    commit: (batchId, extra) => f.write({ action: 'archiveCommit', batchId }, extra),
    update: (items, to = 'done', extra) => updateInbox(f.state, { ...source(), ...extra }, { action: 'update',
      operationId: `op${++n}`, changes: items.map(({ itemId, version, stateRevision }) =>
        ({ itemId, version, expectedStateRevision: stateRevision, to })) }) }
  return f
}

test('a directory gap cannot be mistaken for an empty all-matches preview', async () => {
  const f = setup()
  await assert.rejects(f.write({ action: 'archivePreview', mode: 'archive', filter: {}, reason: 'all' },
    { gap: true }), /source-unavailable/)
  assert.equal(f.state.archive, undefined)
})

test('preview freezes a cutoff without changing pending mail or storing bodies', async () => {
  const f = setup()
  f.deliver(2)
  const [first] = await f.list()
  const preview = await f.preview('archive', { through: first.seq })
  f.deliver()
  assert.deepEqual([preview.total, preview.remaining, (await f.list()).length], [1, 1, 3])
  assert.doesNotMatch(JSON.stringify(f.state), /private original/)
})

test('segmented confirmation freezes membership and records conflicting revisions after reopen', async () => {
  const f = setup()
  f.deliver(65)
  const [first] = await f.list()
  const { batchId } = await f.preview()
  await f.update([first])
  f.deliver()
  let receipt = await f.commit(batchId)
  assert.ok(receipt.remaining > 0 && receipt.remaining < 65)
  while (receipt.remaining) {
    f.state = JSON.parse(JSON.stringify(f.state))
    const previous = receipt.remaining
    receipt = await f.commit(batchId)
    assert.ok(receipt.remaining < previous)
  }
  assert.deepEqual([receipt.total, receipt.applied, receipt.conflicts, (await f.list()).length], [65, 64, 1, 1])
  assert.equal(f.state.entries.length, 1)
})

test('history pages bind query and permissions, expose protected originals and no bodies', async () => {
  const f = setup()
  f.deliver(350)
  const [first] = await f.list()
  await f.update([first], 'current')
  const { batchId } = await f.preview()
  const page = await f.history({ batchId })
  assert.ok(page.next)
  assert.equal(page.items[0].reason, 'current')
  assert.equal(page.batches[0].protected, 1)
  assert.ok(Buffer.byteLength(JSON.stringify(page)) <= 65536)
  assert.doesNotMatch(JSON.stringify(page), /private original/)
  await assert.rejects(f.history({ cursor: page.next }), /invalid-cursor/)
  await assert.rejects(f.history({ batchId }, { archiveScope: 'new' }), /invalid-reference/)
  assert.deepEqual((await f.history({}, { archiveScope: 'new' })).batches, [])
  const rest = await f.history({ batchId, cursor: page.next })
  assert.equal(page.items.length + rest.items.length, 350)
  await f.commit(batchId)
  await assert.rejects(f.history({ batchId, cursor: page.next }), /invalid-cursor/)
})

test('durable archive rejects extra fields, duplicate versions and forged receipt counts', async () => {
  const f = setup()
  f.deliver()
  const p = await f.preview()
  const c = await f.commit(p.batchId)
  const archive = structuredClone(f.state.archive)
  assert.equal(validateArchive(archive), true)
  assert.equal(validateInbox(f.state), true)
  for (const r of [p, c]) {
    assert.deepEqual(parseArchiveReceipt(r, r.operationId), r)
    assert.throws(() => parseArchiveReceipt({ ...r, total: 9 }, r.operationId))
    assert.throws(() => parseArchiveReceipt(r, 'other'))
  }
  assert.equal(validateArchive({ ...archive, body: 'forbidden' }), false)
  const rows = archive.batches[0].rows
  rows.push(rows[0])
  assert.equal(validateArchive(archive), false)
})

test('restoring only the matched live batch advances the revision and bars stale updates', async () => {
  const f = setup()
  f.deliver(2)
  const [first, second] = await f.list()
  const a = await f.preview('archive', { through: first.seq })
  await f.commit(a.batchId)
  const b = await f.preview()
  await f.commit(b.batchId)
  const restore = await f.preview('restore', { batchId: a.batchId })
  assert.equal((await f.commit(restore.batchId)).applied, 1)
  const after = await f.list()
  assert.deepEqual(after.map(i => [i.itemId, i.state, i.stateRevision]), [[first.itemId, 'pending', 2]])
  assert.deepEqual((await f.update([first, second])).results.map(r => r.status), ['conflict', 'conflict'])
  assert.equal((await f.update(after)).results[0].stateRevision, 3)
  assert.equal((await f.preview('restore', { batchId: a.batchId })).total, 0)
})

test('only a confirmed operator selection with live takeover authority can enable automation', async () => {
  const f = setup()
  f.deliver()
  assert.equal((await f.history()).enabled, false)
  const enable = { action: 'archiveAuto', enabled: true }
  await assert.rejects(f.write(enable))
  const { batchId } = await f.preview('allow')
  await assert.rejects(f.write(enable))
  await assert.rejects(f.commit(batchId, { archiveAuthority: undefined }))
  assert.equal((await f.commit(batchId)).applied, 1)
  await assert.rejects(f.write(enable, { archiveAuthority: 'other' }))
  const result = await f.write(enable)
  assert.deepEqual(parseArchiveReceipt(result, result.operationId), result)
  assert.equal((await f.history()).enabled, true)
  assert.equal((await f.history({}, { archiveAuthority: undefined })).enabled, false)
  assert.equal((await f.write({ ...enable, enabled: false })).enabled, false)
})

async function automatic() {
  const f = setup()
  f.deliver()
  const { batchId } = await f.preview('allow')
  await f.commit(batchId)
  await f.write({ action: 'archiveAuto', enabled: true })
  return f
}

test('logical time uses distinct later originals and complete cuts, not split updates or other senders', async () => {
  const f = await automatic()
  const [target] = await f.list()
  const done = []
  let n = 0, rounds = 0, cut = target.seq
  for (const [arrivals, take, sender] of [[5, 1, 'a'], [0, 1, 'a'], [0, 3, 'a'], [5, 5, 'b'], [2, 1, 'a'], [0, 1, 'a'], [1, 1, 'a']]) {
    f.deliver(arrivals, sender)
    const later = (await f.list()).filter(i => i.seq > target.seq && i.sender === sender).slice(0, take)
    const result = await f.update(later)
    assert.ok(result.results.every(r => r.status === 'applied'))
    done.push(...later.filter(i => i.sender === target.sender))
    n = new Set(done.map(i => i.itemId)).size
    if (done.some(i => i.seq > cut)) { rounds++; cut = f.source().end - 1 }
    f.state = JSON.parse(JSON.stringify(f.state))
    assert.equal(validateInbox(f.state), true)
    assert.equal((await f.list()).some(i => i.itemId === target.itemId), !(n >= 5 && rounds >= 3))
  }
  const [batch] = (await f.history()).batches
  assert.deepEqual([batch.mode, batch.applied], ['auto', 1])
  await f.commit((await f.preview('restore', { batchId: batch.batchId })).batchId)
  assert.equal((await f.preview('allow')).protected, 1)
})

test('automatic aging requires both thresholds and excludes unselected versions', async () => {
  const f = await automatic()
  f.deliver()
  const [target, keep] = await f.list()
  for (const n of [2, 1, 1]) {
    f.deliver(n)
    await f.update((await f.list()).slice(-n))
  }
  assert.deepEqual((await f.list()).map(i => i.itemId), [target.itemId, keep.itemId])
  f.deliver()
  await f.update((await f.list()).slice(-1))
  assert.deepEqual((await f.list()).map(i => i.itemId), [keep.itemId])
})

test('threshold cannot override focus, incomplete coverage, disabled settings or missing authority', async () => {
  const f = await automatic()
  const [target] = await f.list()
  for (const n of [3, 1]) {
    f.deliver(n)
    await f.update((await f.list()).slice(-n))
  }
  for (const extra of [{ gap: true }, { archiveAuthority: undefined }, { closed: false, archiveScope: 'other', archiveAuthority: 'other' }]) {
    f.deliver()
    await f.update((await f.list()).slice(-1), 'done', extra)
  }
  await f.write({ action: 'archiveAuto', enabled: false })
  f.deliver()
  await f.update((await f.list()).slice(-1))
  await f.write({ action: 'archiveAuto', enabled: true })
  assert.equal((await f.list())[0].itemId, target.itemId)
  const { focusInbox, groupsInbox } = await import('../src/controls/delivery-groups.ts')
  const { groups } = await groupsInbox(f.state, f.source(), { action: 'groups' })
  await focusInbox(f.state, f.source(), { action: 'focus', operationId: 'focus', groupId: groups[0].groupId })
  f.deliver()
  await f.update((await f.list()).slice(-1))
  assert.equal((await f.list())[0].itemId, target.itemId)
})

test('scope changes and malformed mixed filters never expand a frozen write', async () => {
  const f = setup()
  f.deliver()
  f.deliver(1, 'b')
  const [first] = await f.list()
  const { batchId } = await f.preview()
  const before = structuredClone(f.state)
  await assert.rejects(f.commit(batchId, { archiveScope: 'other' }))
  for (const filter of [{ through: -1 }, { versions: [] }, { groupIds: [] }, { fromTime: 3, toTime: 2 },
    { kind: 'other' }, { sender: 'a' }, { versions: [{ ...first }] }]) await assert.rejects(f.preview('archive', filter))
  assert.deepEqual(f.state, before)
})

test('durable state rejects authority without a matching confirmed selection and altered frozen versions', async () => {
  const f = await automatic()
  const archive = structuredClone(f.state.archive)
  assert.equal(validateArchive({ ...archive, batches: [] }), false)
  archive.batches[0].rows[0].version = 'x'.repeat(43)
  assert.equal(validateArchive(archive), false)
})

test('stale confirmed selection cannot be revived after manual return to pending', async () => {
  const f = setup()
  f.deliver()
  await f.commit((await f.preview('allow')).batchId)
  await f.update(await f.list(), 'current')
  await f.update(await f.list(), 'pending')
  await assert.rejects(f.write({ action: 'archiveAuto', enabled: true }))
  assert.equal((await f.history()).enabled, false)
})

async function durableInbox() {
  const { configureDelivery, mutateDelivery, parseDeliveryDocument } = await import('../src/controls/delivery-store.ts')
  const { MemoryVersionedStorage } = await import('../src/controls/versioned-storage.ts')
  const f = setup()
  f.deliver()
  const identity = { workspaceId: 'w', ownerSessionId: 'lead', ownerCreatedAt: 1, instrumentInstanceId: 'test', leadRef: 'coordinator' }
  let db = new MemoryVersionedStorage(parseDeliveryDocument)
  const rights = ['inboxBody', 'inboxUpdate']
  await configureDelivery(db, identity, 'operator', { enabled: true, leadRef: identity.leadRef, operationId: 'config',
    level: 'L0', grants: { lead: rights, operator: rights, member: [] }, expectedGrantRevision: 0 }, { seq: 0 })
  const apply = async command => {
    const update = command.action === 'update'
    const intent = { command, operationId: command.operationId, grantRevision: 1, actor: `${update ? 'lead' : 'operator'}:${identity.leadRef}` }
    const saved = await mutateDelivery(db, identity, intent, async doc => {
      const inbox = structuredClone(doc.inbox)
      const receipt = await (update ? updateInbox : archiveWrite)(inbox, f.source(), command)
      return { inbox, receipt }
    })
    db = new MemoryVersionedStorage(parseDeliveryDocument, JSON.parse(JSON.stringify(await db.read())))
    const replay = await mutateDelivery(db, identity, intent, assert.fail)
    assert.ok(replay.replayed)
    assert.deepEqual(replay.receipt, saved.receipt)
    f.state = replay.document.inbox
    return saved.receipt
  }
  const preview = (operationId, mode) => apply({ action: 'archivePreview', operationId, mode, filter: {}, reason: 'ordinary' })
  const commit = (operationId, { batchId }) => apply({ action: 'archiveCommit', operationId, batchId })
  return { f, apply, preview, commit, db: () => db, identity }
}

test('a full delivery row reserves enough room to disable automation and restore an original', async () => {
  const { f, apply, preview, commit, db, identity } = await durableInbox()
  const { recordDelivery } = await import('../src/controls/delivery-store.ts')
  await commit('allow', await preview('select', 'allow'))
  await apply({ action: 'archiveAuto', operationId: 'enable', enabled: true })
  await commit('archive', await preview('hide', 'archive'))
  const value = '测'.repeat(240)
  const runs = Array.from({ length: 8000 }, (_, i) => ({ memberRef: value, runId: value + i, end: { at: 2, observedAt: 3, stopReason: value } }))
  const base = Buffer.byteLength(JSON.stringify(await db().read()))
  const limit = 16 * 1024 * 1024
  const size = n => base + Buffer.byteLength(JSON.stringify(runs.slice(0, n)))
  const fit = spare => {
    let low = 0, high = runs.length
    while (high - low > 1) {
      const mid = (high + low) >>> 1
      if (size(mid) < limit - spare - 128) low = mid
      else high = mid
    }
    return low
  }
  const fill = bytes => recordDelivery(db(), identity, 1, () => ({ responsibility: { runs: runs.slice(0, fit(bytes)), links: [] } }))
  await assert.rejects(fill(0), { code: 'invalid-input', message: /row capacity/ })
  await preview('old-scope', 'restore')
  const original = f.source
  f.source = () => ({ ...original(), archiveScope: 'revised', archiveAuthority: 'revised' })
  // A stale preview cannot donate its reserved space to an ordinary write.
  await assert.rejects(fill(26 * 1024), { code: 'invalid-input', message: /row capacity/ })
  await fill(33 * 1024)
  await apply({ action: 'archiveAuto', operationId: 'off', enabled: false })
  await commit('recover', await preview('undo', 'restore'))
  assert.equal((await f.list()).length, 1)
  assert.ok(Buffer.byteLength(JSON.stringify(await db().read())) <= limit)
})

test('CAS replay across cold reads never consumes another segment or logical round', async () => {
  const { f, apply, preview, commit } = await durableInbox()
  await commit('allow', await preview('select', 'allow'))
  await apply({ action: 'archiveAuto', operationId: 'enable', enabled: true })
  for (const [i, n] of [2, 2, 1].entries()) {
    f.deliver(n)
    const changes = (await f.list()).slice(-n).map(({ itemId, version }) => ({ itemId, version, expectedStateRevision: 0, to: 'done' }))
    await apply({ action: 'update', operationId: `done${i}`, changes })
  }
  assert.equal((await f.list()).length, 0)
  await commit('restore', await preview('undo', 'restore'))
  assert.equal((await f.list())[0].stateRevision, 2)
  f.deliver(64)
  const p = await preview('many', 'archive')
  const segment = await commit('partial', p)
  assert.ok(segment.remaining > 0)
  assert.equal((await f.history({ batchId: p.batchId })).batches[0].remaining, segment.remaining)
})

test('automatic batches need matching progress evidence and reject changed counters', async () => {
  const f = await automatic()
  for (const n of [1, 1, 3]) {
    f.deliver(n)
    await f.update((await f.list()).slice(-n))
  }
  const archive = structuredClone(f.state.archive)
  assert.equal(validateArchive(archive), true)
  archive.batches[0].rows[0].progress.count = 4
  assert.equal(validateArchive(archive), false)
  archive.batches.shift()
  assert.equal(validateArchive({ batches: archive.batches }), false)
})

test('single versions and group filters restore across batches but old batches cannot undo re-archive', async () => {
  const f = setup()
  f.deliver(2)
  f.deliver(1, 'b')
  const [a, second, b] = await f.list()
  const versions = ({ itemId, version }) => [{ itemId, version }]
  const archive = async filter => f.commit((await f.preview('archive', filter)).batchId)
  const restore = async filter => f.commit((await f.preview('restore', filter)).batchId)
  const first = await archive({ versions: versions(a) })
  await archive({ kind: 'agent-message', fromTime: second.receivedAt, toTime: b.receivedAt })
  const { items: [row] } = await f.history({ batchId: first.batchId })
  assert.equal((await restore({ groupIds: [row.groupId] })).applied, 2)
  await archive({ versions: versions(a) })
  assert.equal((await restore({ batchId: first.batchId })).applied, 0)
  assert.equal((await restore({ versions: versions(b) })).applied, 1)
  assert.deepEqual((await f.list()).map(i => i.itemId), [second.itemId, b.itemId])
})

test('unavailable originals and changed versions remain unarchived and separately auditable', async () => {
  const f = setup()
  f.deliver(2)
  const [first, second] = await f.list()
  const { readEvents } = f.source()
  const read = (start, end) => start === first.seq && end === start + 1 ? [] : readEvents(start, end)
  const preview = await f.write({ action: 'archivePreview', mode: 'archive', filter: {}, reason: '原因'.repeat(120) }, { readEvents: read })
  assert.equal(preview.protected, 1)
  const changed = async (start, end) => (await readEvents(start, end)).map(e => e.seq === second.seq ? { ...e,
    data: { ...e.data, content: [{ type: 'text', text: 'changed' }] } } : e)
  const commit = await f.commit(preview.batchId, { readEvents: changed })
  assert.ok(Buffer.byteLength(JSON.stringify(commit)) < 8192)
  assert.deepEqual([commit.applied, commit.conflicts, commit.remaining], [0, 1, 0])
  assert.deepEqual((await f.history({ batchId: preview.batchId })).items.map(i => i.reason), ['unavailable', 'changed'])
  assert.equal((await f.list()).length, 2)
})
