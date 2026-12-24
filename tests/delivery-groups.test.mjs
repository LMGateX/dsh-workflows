import assert from 'node:assert/strict'
import test from 'node:test'
import './fixtures/runtime-host.mjs'
const { InboxCache, listInbox, currentInbox, updateInbox, validateInbox } = await import('../src/controls/delivery-inbox.ts')
const groups = await import('../src/controls/delivery-groups.ts')

function fixture(ids = ['a']) {
  const events = []
  const append = (type, data) => events.push({ seq: events.length, type, data, surfaceOp: 'append' })
  const creations = new Map(ids.map((id, i) => [id, i + 1]))
  for (const [childId, childCreatedAt] of creations) append('subagent/catalog', { childId, childCreatedAt, mode: 'continuable' })
  const source = { identity: 'receiver', stamp: 'grant', startSeq: 0, inheritedEventCount: 0,
    members: new Set(ids), memberCreations: creations, memberNames: new Map(ids.map(id => [id, 'same'])),
    get end() { return events.length }, readEvents: (from, end) => events.slice(from, end) }
  const state = { entries: [] }
  const deliver = (senderSessionId, id, text = id, settled = false) => append('user/message', { role: 'user', id,
    source: settled ? { senderSessionId, kind: 'subagent-settled', form: 'notice', summary: 'private' }
      : { senderSessionId, kind: 'agent-message', form: 'relay' }, content: [{ type: 'text', text }] })
  const list = (params = {}) => listInbox(state, source, { action: 'list', ...params })
  const overview = (params = {}) => groups.groupsInbox(state, source, { action: 'groups', ...params })
  const group = (groupId, params = {}) => listInbox(state, source, { action: 'group', groupId, ...params })
  const update = (items, to = 'done') => updateInbox(state, source, { action: 'update', operationId: 'update',
    changes: items.map(({ itemId, version, stateRevision }) => ({ itemId, version, expectedStateRevision: stateRevision, to })) })
  return { source, state, deliver, list, overview, group, update, events }
}
const key = ({ itemId, version }) => ({ itemId, version })

test('an empty read delta does not hide an earlier pending request behind its handled withdrawal', async () => {
  const f = fixture()
  f.deliver('a', 'request')
  f.deliver('a', 'withdrawal')
  const { items } = await f.list()
  await f.update([items[1]])
  assert.equal((await f.list({ excludeVersions: items.map(key) })).total, 0)
  const page = await f.overview()
  assert.deepEqual([page.total, page.open, page.current, page.groups[0].pending, page.groups[0].oldest, page.groups[0].latest],
    [1, 1, 0, 1, 1, 2])
})

test('a group keeps arrival order across senders and current marks, and can recover the exact handled correction', async () => {
  const f = fixture(['a', 'b'])
  f.deliver('a', 'request')
  f.deliver('b', 'other')
  f.deliver('a', 'withdrawal')
  f.deliver('a', 'settlement', 'omitted', true)
  const { items } = await f.list()
  await f.update([items[2]])
  await f.update([items[3]], 'current')
  const page = await f.overview()
  const [{ groupId }, other] = page.groups
  assert.notEqual(groupId, other.groupId)
  assert.doesNotMatch(JSON.stringify(page), /private|request|withdrawal|omitted/)
  assert.deepEqual((await f.group(groupId)).items.map(i => i.messageId), ['request', 'settlement'])
  const history = await f.group(groupId, { includeHistory: true })
  assert.equal(history.action, 'list')
  assert.deepEqual(history.items.map(i => i.blocks[0].text), ['request', 'withdrawal', 'omitted'])
  await assert.rejects(f.group(groupId, { versions: [key(items[1])] }), /invalid-request/)
  await assert.rejects(f.list({ groupId }), /invalid-request/)
  f.source.stamp = 'renewed'
  await assert.rejects(f.group(groupId), /invalid-reference/)
})

test('a focus bookmark restores only pending mail in that group alongside independent current items', async () => {
  const f = fixture(['a', 'b'])
  f.deliver('a', 'first')
  f.deliver('b', 'current')
  f.deliver('b', 'unselected')
  await f.update([(await f.list()).items[1]], 'current')
  const { groupId } = (await f.overview()).groups[0]
  const before = structuredClone(f.state.entries)
  const focus = (extra = {}) => groups.focusInbox(f.state, f.source, { action: 'focus', operationId: 'set', groupId, ...extra })
  await assert.rejects(focus({ operationId: '' }), /invalid-request/)
  await assert.rejects(focus({ groupId: 'x'.repeat(43) }), /invalid-reference/)
  assert.equal(f.state.focus, undefined)
  const saved = await focus()
  assert.equal(saved.changed, true)
  assert.equal(saved.focusKey, f.state.focus)
  assert.equal((await focus({ operationId: 'again' })).changed, false)
  assert.equal(validateInbox(f.state), true)
  assert.equal(validateInbox({ ...f.state, focus: 'agent' }), false)
  assert.deepEqual(f.state.entries, before)
  f.deliver('a', 'new')
  const restored = await currentInbox(structuredClone(f.state), f.source)
  assert.deepEqual(restored.map(i => [i.messageId, i.state, i.focused]), [
    ['first', 'pending', true], ['current', 'current', undefined], ['new', 'pending', true]])
  assert.deepEqual((await f.overview()).groups.map(g => g.focused), [true, false])
  await assert.rejects(currentInbox(f.state, { ...f.source, gap: true }), /source-unavailable/)
  const clear = { action: 'unfocus', operationId: 'clear' }
  await assert.rejects(groups.focusInbox(f.state, f.source, { ...clear, groupId }), /invalid-request/)
  const cleared = await groups.focusInbox(f.state, f.source, clear)
  assert.equal(cleared.changed, true)
  assert.equal('focusKey' in cleared, false)
  assert.deepEqual((await currentInbox(f.state, f.source)).map(i => i.messageId), ['current'])
})

test('the overview pages whole groups under the encoded budget and freezes the ordered cut and disposition', async () => {
  const ids = Array.from({ length: 440 }, (_, i) => `agent-${i}`)
  const f = fixture(ids)
  for (const id of ids) f.deliver(id, id)
  f.source.envelope = result => result.kind === 'page' ? { result, outer: '测'.repeat(3000) } : { result }
  const first = await f.overview()
  assert.ok(first.next)
  assert.equal(first.total, ids.length)
  assert.equal(first.open, ids.length)
  f.deliver(ids[0], 'new')
  let page = first
  const seen = new Set()
  do {
    assert.ok(Buffer.byteLength(JSON.stringify(f.source.envelope(page))) <= 65536)
    assert.equal(page.coverage.from, seen.size)
    assert.equal(page.coverage.newer, page !== first)
    for (const row of page.groups) seen.add(row.groupId)
    assert.equal(page.coverage.through, seen.size)
    if (page.complete) break
    page = await f.overview({ cursor: page.next })
  } while (seen.size < ids.length)
  assert.equal(seen.size, ids.length)
  await assert.rejects(f.group(first.groups[0].groupId, { cursor: first.next }), /invalid-cursor/)
  await f.update([(await f.list()).items[0]])
  await assert.rejects(f.overview({ cursor: first.next }), /invalid-cursor/)
})

test('missing creation facts keep each original separate and flag incomplete coverage', async () => {
  const f = fixture()
  f.deliver('a', 'one')
  f.deliver('a', 'two')
  delete f.source.memberCreations
  const page = await f.overview()
  assert.equal(page.total, 2)
  assert.equal(page.coverage.gap, true)
  for (const row of page.groups) {
    assert.equal(row.uncertain, 1)
    assert.equal((await f.group(row.groupId)).total, 1)
  }
})

test('archived pending mail stays available as history but cannot reappear or be disposed by update', async () => {
  const { archiveWrite } = await import('../src/controls/delivery-archive.ts')
  const f = fixture()
  f.source.archiveScope = 'operator'
  f.source.archiveAuthority = 'operator'
  f.deliver('a', 'before')
  const [{ groupId }] = (await f.overview()).groups
  const { batchId } = await archiveWrite(f.state, f.source, { action: 'archivePreview', mode: 'archive',
    operationId: 'preview', reason: 'operator', filter: { groupIds: [groupId] } })
  const receipt = await archiveWrite(f.state, f.source, { action: 'archiveCommit', batchId, operationId: 'commit' })
  assert.equal(receipt.applied, 1)
  assert.equal((await f.list()).total, 0)
  assert.equal((await f.group(groupId)).total, 0)
  assert.equal((await f.overview()).open, 0)
  const [item] = (await f.group(groupId, { includeHistory: true })).items
  assert.deepEqual([item.archived, item.state, item.stateRevision], [true, 'pending', 1])
  assert.deepEqual((await f.list({ versions: [key(item)] })).items, [item])
  assert.equal((await f.update([item])).results[0].status, 'conflict')
  assert.deepEqual(f.state.entries, [])
  assert.equal(validateInbox(f.state), true)
  await assert.rejects(groups.focusInbox(f.state, f.source, { action: 'focus', groupId, operationId: 'set' }), /invalid-reference/)
})

test('55 arrival runs remain eight senders with all 65 open versions after 169 dispositions', async () => {
  const counts = [11, 10, 9, 11, 5, 11, 5, 3]
  const ids = counts.map((_, i) => `sender-${i}`)
  const f = fixture(ids)
  const arrivals = []
  for (let round = 0; round < 11; round++) {
    for (const [i, count] of counts.entries()) {
      const extra = i < 2 ? 2 : 1
      if (round >= count - extra) continue
      arrivals.push(ids[i])
      if (!round) for (let j = 0; j < extra; j++) arrivals.push(ids[i])
    }
  }
  assert.equal(arrivals.filter((id, i) => id !== arrivals[i - 1]).length, 55)
  for (let i = 0; i < 234; i++) f.deliver(arrivals[i] ?? ids[i % 8], `mail-${i}`, 'same text', i < 28)
  const all = []
  let page = await f.list()
  while (true) {
    all.push(...page.items)
    if (!page.next) break
    page = await f.list({ cursor: page.next })
  }
  assert.equal(all.length, 234)
  for (let i = 65; i < all.length; i += 32) await f.update(all.slice(i, i + 32))
  assert.equal((await f.list({ excludeVersions: all.map(key) })).total, 0)
  const overview = await f.overview()
  assert.deepEqual(overview.groups.map(g => g.pending), counts)
  assert.equal(overview.groups.reduce((n, g) => n + g.settlements, 0), 28)
  assert.equal(overview.groups.reduce((n, g) => n + g.messages, 0), 37)
  const recovered = []
  for (const { groupId } of overview.groups) recovered.push(...(await f.group(groupId)).items.map(i => i.messageId))
  assert.deepEqual(recovered.sort(), arrivals.map((_, i) => `mail-${i}`).sort())
})

test('group cursors bind the query and reassemble escaped multibyte bodies and metadata without mixing new mail', async () => {
  const f = fixture(['a', 'b'])
  const text = '终\n🌉'.repeat(12000)
  const summary = '🔍'.repeat(20000)
  f.deliver('a', 'large', text, true)
  f.events.at(-1).data.source.summary = summary
  f.deliver('b', 'other')
  const [{ groupId }, b] = (await f.overview()).groups
  let page = await f.group(groupId)
  const { next: cursor } = page
  assert.ok(cursor)
  await assert.rejects(f.group(b.groupId, { cursor }), /invalid-cursor/)
  await assert.rejects(f.group(groupId, { includeHistory: true, cursor }), /invalid-cursor/)
  await assert.rejects(f.list({ cursor }), /invalid-cursor/)
  f.deliver('a', 'late')
  const chunks = { chunk: '', metadataChunk: '' }
  while (true) {
    assert.equal(page.total, 1)
    assert.ok(Buffer.byteLength(JSON.stringify(page)) <= 65536)
    for (const field of Object.keys(chunks)) {
      const part = page.items[0][field]
      if (part) {
        assert.equal(part.offset, Buffer.byteLength(chunks[field]))
        chunks[field] += part.text
      }
    }
    if (!page.next) break
    page = await f.group(groupId, { cursor: page.next })
    assert.equal(page.coverage.newer, true)
  }
  assert.deepEqual(JSON.parse(chunks.chunk), [{ type: 'text', text }])
  assert.deepEqual(JSON.parse(chunks.metadataChunk), { summary })
  f.source.stamp = 'changed'
  await assert.rejects(f.group(groupId, { cursor }), /invalid-cursor/)
})

test('initial insertion slots, not reversed native commits, choose the oldest open group and order its originals', async () => {
  const f = fixture(['a', 'b'])
  f.source.takeover = [{ from: 0, end: null }]
  f.deliver('a', 'first')
  f.deliver('b', 'other')
  f.deliver('a', 'later')
  const sent = f.events.splice(2).map(e => e.data)
  f.events.push({ seq: 2, type: 'agent/inbox/spliced', data: { target: 'next-step', start: 0, inserted: sent } })
  f.events.push({ seq: 3, type: 'agent/inbox/spliced', data: { target: 'next-step', start: 0, removedCount: 3, inserted: [] } })
  f.events.push({ seq: 4, type: 'step/start' })
  for (const data of sent.toReversed()) f.events.push({ seq: f.events.length, type: 'user/message', surfaceOp: 'append', data })
  const [a] = (await f.overview()).groups
  assert.equal(a.oldest, 2)
  assert.deepEqual((await f.group(a.groupId)).items.map(i => i.messageId), ['first', 'later'])
  await f.update([(await f.list()).items[0]])
  const [b] = (await f.overview()).groups
  assert.deepEqual((await f.group(b.groupId)).items.map(i => i.messageId), ['other'])
})

test('directory fallback ids stay private in the overview and a new creation never inherits a bookmark', async () => {
  const f = fixture(['session-private'])
  f.source.memberNames.set('session-private', 'session-private')
  f.deliver('session-private', 'notice')
  const page = await f.overview()
  assert.doesNotMatch(JSON.stringify(page), /session-private/)
  const [{ groupId }] = page.groups
  await groups.focusInbox(f.state, f.source, { action: 'focus', groupId, operationId: 'old' })
  f.events[0].data.childCreatedAt = 2
  f.source.memberCreations.set('session-private', 2)
  const [replacement] = (await f.overview()).groups
  assert.notEqual(replacement.groupId, groupId)
  assert.equal(replacement.focused, false)
  assert.deepEqual(await currentInbox(f.state, f.source), [])
  await assert.rejects(f.group(groupId), /invalid-reference/)
  f.source.memberNames.set('session-private', '名'.repeat(26000))
  assert.equal((await f.overview()).groups[0].agentName, undefined)
})

test('overview reads the log tail only and never resolves bodies on a hot source', async () => {
  const f = fixture()
  f.source.cache = new InboxCache()
  const reads = []
  const reader = f.source.readEvents
  f.source.readEvents = (from, end) => { reads.push([from, end]); return reader(from, end) }
  f.deliver('a', 'original')
  const first = await f.overview()
  assert.deepEqual(reads, [[0, 2]])
  reads.length = 0
  assert.deepEqual(await f.overview(), first)
  assert.deepEqual(reads, [])
  f.deliver('a', 'later')
  assert.equal((await f.overview()).open, 2)
  assert.deepEqual(reads, [[2, 3]])
  f.source.valid = () => false
  await assert.rejects(f.overview(), /source-unavailable/)
})
