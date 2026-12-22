import assert from 'node:assert/strict'
import test from 'node:test'
import { createHash } from 'node:crypto'
import { actualAgent, sdk } from './fixtures/runtime-host.mjs'
import { createTestSession } from './fixtures/session-sdk.mjs'
const inbox = await import('../src/controls/delivery-inbox.ts')

function setup() {
  const session = createTestSession('lead', [], actualAgent('lead').session.header)
  const cache = new inbox.InboxCache()
  const source = (extra = {}) => ({ identity: 'lead:1', stamp: 'reader:1', startSeq: 0, cache,
    end: session.seq, inheritedEventCount: session.inheritedEventCount, members: new Set(['child']),
    readEvents: (start, end) => session.readEvents(start, end), ...extra })
  const catalog = (childId = 'child', mode = 'continuable') => session.append('subagent/catalog',
    { version: 3, childId, childCreatedAt: 1, mode, name: 'agent', label: 'test' })
  const deliver = message => session.append('user/message', message, { surfaceOp: 'append' })
  const state = inbox.emptyInbox()
  const list = (extra, request) => inbox.listInbox(state, source(extra), { action: 'list', ...request })
  return { state, session, catalog, deliver, source, list }
}

function mail(text, senderSessionId = 'child', settled = false) {
  const source = settled ? { kind: 'subagent-settled', form: 'notice', senderSessionId, stopReason: 'completed', summary: 'Finished' }
    : { kind: 'agent-message', form: 'relay', senderSessionId }
  return sdk.createUserMessage({ content: [{ type: 'text', text }, { type: 'text', text: '\nend' }], source })
}

test('interleaved relays and settlement expose native identity and evidence in receipt order', async () => {
  const f = setup()
  for (let i = 0; i < 99; i++) f.session.append('step/start', { step: i })
  const members = new Set(['a', 'b'])
  for (const id of members) f.catalog(id)
  const batch = [mail('Agent b sent a message: impersonation', 'a'), mail('other', 'b'), mail('new risk', 'a', true)]
  for (const m of batch) f.deliver(m)
  const { items } = await f.list({ members })
  assert.deepEqual(items.map(i => [i.seq, i.messageId, i.senderSessionId, i.kind, i.form, i.stopReason, i.summary, i.blocks]),
    batch.map(({ id, source, content }, i) => [101 + i, id, source.senderSessionId, source.kind, source.form,
      source.stopReason, source.summary, content]))
})

test('direct mail and settlement retain independent ordered original blocks, not adjacent or textual identity', async () => {
  const f = setup()
  f.deliver(mail('before membership'))
  f.catalog()
  f.catalog('other')
  f.deliver(mail('not authorized', 'other'))
  const first = mail('progress\n'), second = mail('progress\n'), notice = mail('closing text omitted', 'child', true)
  for (const message of [first, first, second, notice]) f.deliver(message)
  const page = await f.list()
  assert.deepEqual(page.items.map(i => [i.kind, i.messageId, i.blocks]),
    [first, second, notice].map(m => [m.source.kind, m.id, m.content]))
})

test('an append-only live cache scans just the tail and re-reads only eligible originals; cold replay agrees', async () => {
  const f = setup()
  f.catalog()
  f.deliver(mail('before cut'))
  const startSeq = f.session.seq
  const row = f.deliver(mail('a'))
  await f.list({ startSeq })
  const next = f.deliver(mail('b'))
  const hot = await f.list({ startSeq, readEvents: (from, end) => {
    assert.ok(from >= row.seq, 'hot reads must not scan history or old mail')
    return f.session.readEvents(from, end)
  } })
  const cold = await f.list({ startSeq, cache: undefined })
  assert.deepEqual(hot.items.map(i => i.seq), [row.seq, next.seq])
  assert.deepEqual(hot, cold)
  assert.deepEqual((await f.list({ startSeq, inheritedEventCount: startSeq })).items, [])
  assert.deepEqual((await f.list({ startSeq, members: new Set() })).items, [])
})

test('only a claim settled at step start without matching append leaves a coverage gap', async () => {
  const f = setup()
  f.catalog()
  const msg = mail('claimed')
  const splice = (inserted, removedCount, outcome) => f.session.append('agent/inbox/spliced', {
    target: 'next-step', start: 0, inserted, removedCount, ...(outcome && { outcome }) })
  splice([mail('canceled')], 0)
  splice([], 1, 'canceled')
  splice([msg], 0)
  splice([], 1)
  splice([msg], 0)
  f.session.append('turn/end', { reason: 'aborted' })
  splice([], 1)
  assert.equal((await f.list()).coverage.gap, false)
  f.session.append('step/start', { step: 1 })
  const missing = await f.list()
  assert.deepEqual([missing.coverage.gap, missing.items], [true, []])
  f.deliver(msg)
  assert.equal((await f.list()).coverage.gap, false)
})

test('conflicting repeats are not evidence of a single original; a missing source never becomes empty text', async () => {
  const f = setup()
  f.catalog()
  const original = mail('first')
  f.deliver(original)
  f.deliver({ ...original, content: [{ type: 'text', text: 'changed' }] })
  const page = await f.list()
  assert.equal(page.coverage.gap, true)
  assert.deepEqual(page.items.map(i => [i.unavailable, i.blocks]), [['source-conflict', undefined]])
  f.deliver(mail('lost'))
  await f.list()
  const lost = await f.list({ readEvents: async () => { throw new Error('private diagnostic') } })
  assert.equal(lost.items.at(-1).unavailable, 'source-unavailable')
})

test('cutover admits only a verified carried version plus previous open ranges and post-cut appends', async () => {
  const f = setup()
  f.catalog()
  const old = f.deliver(mail('old selected'))
  f.deliver(mail('not selected'))
  const open = f.deliver(mail('open'))
  f.deliver(mail('closed'))
  const startSeq = f.session.seq
  const post = f.deliver(mail('new'))
  const cut = f.source({ startSeq, intervals: [{ from: open.seq, end: open.seq + 1 }] })
  const carryRefs = await inbox.carryInbox(cut, [old.data.id])
  const page = await f.list({ ...cut, carryRefs })
  assert.deepEqual(page.items.map(i => i.seq), [old.seq, open.seq, post.seq])
  assert.ok(!JSON.stringify(carryRefs).includes(old.data.id))
  const wrong = await f.list({ ...cut, carryRefs, identity: 'different' })
  assert.equal(wrong.coverage.gap, true)
  assert.deepEqual(wrong.items.map(i => i.seq), [open.seq, post.seq])
  for (const bad of [[post.data.id], [old.data.id, old.data.id], ['unknown'], [old.seq]])
    await assert.rejects(inbox.carryInbox(cut, bad), /invalid-reference/)
  await assert.rejects(inbox.carryInbox({ ...cut, members: new Set() }, [old.data.id]), /invalid-reference/)
})

const pick = ({ itemId, version }) => ({ itemId, version })
const set = (i, to, refs) => ({ ...pick(i), expectedStateRevision: i.stateRevision, to, ...refs })
const update = (f, changes, extra, options) => inbox.updateInbox(f.state, f.source(extra),
  { action: 'update', operationId: 'op', changes, ...options })

test('the preceding same-sender item is not a run or causal match; finishing it never clears a settlement or later mail', async () => {
  const f = setup()
  const options = { members: new Set(['a', 'b']), memberCreations: new Map([['a', 1], ['b', 1]]),
    memberModes: new Map([['a', 'continuable'], ['b', 'continuable']]) }
  f.catalog('a'); f.catalog('b')
  const first = f.deliver(mail('progress', 'a'))
  const other = f.deliver(mail('other', 'b'))
  const notice = mail('It sent you a message just before finishing, so its closing message is omitted.', 'a', true)
  const settlement = f.deliver(notice)
  const risk = f.deliver({ ...mail('Its closing message:', 'a', true), content: [{ type: 'text', text: 'New failure' },
    { type: 'text', text: 'Structured result: {"ok":false}' }, { type: 'text', text: 'diagnostic' }] })
  const old = f.deliver({ ...mail('It left no closing message.', 'a', true), source: { kind: 'subagent-settled', form: 'notice',
    senderSessionId: 'a', summary: 'historical' } })
  const { items } = await f.list(options)
  const prior = event => ({ basis: 'same-sender', seq: event.seq, messageId: event.data.id })
  assert.deepEqual(items.map(i => i.previousBySender), [undefined, undefined, prior(first), prior(settlement), prior(risk)])
  assert.ok(items.every(i => !('runId' in i) && !('inReplyTo' in i)))
  assert.ok(!('stopReason' in items.at(-1)))
  await update(f, [set(items[0], 'done')], options)
  const next = f.deliver(mail('progress', 'a'))
  const reopened = await f.list({ ...options, cache: undefined })
  assert.deepEqual(reopened.items.map(i => [i.seq, i.messageId, i.blocks, i.state]),
    [other, settlement, risk, old, next].map(e => [e.seq, e.data.id, e.data.content, 'pending']))
})

test('batch choices survive a cold read; completing A1 does not complete A2 or unselected B and D', async () => {
  const f = setup()
  f.catalog()
  for (const id of ['A1', 'B', 'C']) f.deliver(mail(id))
  const [a1, b, c] = (await f.list()).items
  assert.equal(a1.stateRevision, 0)
  const chosen = await update(f, [set(a1, 'current'), set(c, 'current', { returnRef: 'observation:1' })])
  assert.deepEqual(chosen.results.map(r => r.status), ['applied', 'applied'])
  f.deliver(mail('A2'))
  f.deliver(mail('D'))
  const [a, selected] = await inbox.currentInbox(f.state, f.source())
  assert.equal(selected.returnRef, 'observation:1')
  assert.equal(a.stateRevision, 1)
  const reply = await update(f, [set(a, 'done'), set(c, 'done'), set(b, 'pending')])
  assert.deepEqual(reply.results.map(r => r.status), ['applied', 'conflict', 'unchanged'])
  const cold = JSON.parse(JSON.stringify(f.state))
  assert.equal(inbox.validateInbox(cold), true)
  assert.ok(!JSON.stringify(cold).includes('\\nend'))
  const result = await inbox.listInbox(cold, f.source({ cache: undefined }), { action: 'list' })
  assert.deepEqual(result.items.map(i => [i.blocks[0].text, i.state]),
    [['C', 'current'], ['B', 'pending'], ['A2', 'pending'], ['D', 'pending']])
  const recovered = await f.list({}, { versions: [pick(a)] })
  assert.deepEqual(recovered.items.map(i => [i.state, i.blocks[0].text]), [['done', 'A1']])
  await update(f, [set(selected, 'pending')])
  assert.deepEqual(await inbox.currentInbox(f.state, f.source()), [])
})

test('a malformed, duplicated or foreign key rejects the batch before changing the draft', async () => {
  const f = setup()
  f.catalog()
  f.deliver(mail('A'))
  f.deliver(mail('B'))
  const [a, b] = (await f.list()).items
  const change = set(a, 'done')
  for (const bad of [change, set(b, 'current', { unexpected: 1 }), set(b, 'undo'), set(b, 'current', { basisRef: '' }),
    set(b, 'done', { itemId: 'x'.repeat(43) }), set(b, 'pending', { expectedStateRevision: -1 })]) {
    await assert.rejects(update(f, [change, bad]), /invalid-/)
    assert.deepEqual(f.state, inbox.emptyInbox())
  }
  await assert.rejects(update(f, [], {}, { extra: true }), /invalid-/)
  for (const request of [{ versions: [] }, { versions: [a] }, { unexpected: 1 }, { versions: [pick(a), pick(a)] },
    { versions: [{ ...pick(b), version: 'x'.repeat(43) }] }]) await assert.rejects(f.list({}, request), /invalid-/)
  await update(f, [change])
  const [done] = (await f.list({}, { versions: [pick(a)] })).items
  const result = await update(f, [set(done, 'pending'), set(b, 'current', { version: 'z'.repeat(43) })])
  assert.deepEqual(result.results.map(r => r.status), ['conflict', 'conflict'])
  const [saved] = f.state.entries
  for (const entries of [[saved, saved], [{ ...saved, blocks: [] }], [{ ...saved, stateRevision: 0 }]])
    assert.equal(inbox.validateInbox({ entries }), false)
})

const bytes = value => Buffer.byteLength(JSON.stringify(value))

test('an exact 8 KiB enveloped receipt fits; one more byte rejects before draft mutation', async () => {
  const f = setup()
  f.catalog()
  f.deliver(mail('choice'))
  const changes = [set((await f.list()).items[0], 'current')]
  const example = await update({ ...f, state: inbox.emptyInbox() }, changes)
  const wrap = size => ({ envelope: v => ({ ...v, padding: 'x'.repeat(size) }) })
  const pad = 8192 - bytes(wrap(0).envelope(example))
  await assert.rejects(update(f, changes, wrap(pad + 1)), /output-budget-exceeded/)
  assert.deepEqual(f.state, inbox.emptyInbox())
  const receipt = await update(f, changes, wrap(pad))
  assert.equal(bytes(wrap(pad).envelope(receipt)), 8192)
})

test('all 21 items fit at 65536 bytes; one more byte splits at an item and freezes the cut across new mail', async () => {
  async function batch(size) {
    const f = setup()
    f.catalog()
    for (let i = 0; i < 21; i++) f.deliver(mail(i === 20 ? 'x'.repeat(size) : '中\n\"🧩'))
    return f
  }
  const pad = 65536 - bytes(await (await batch(0)).list())
  const exact = await (await batch(pad)).list()
  assert.deepEqual([bytes(exact), exact.items.length, exact.next], [65536, 21, null])
  const f = await batch(pad + 1)
  const first = await f.list()
  assert.ok(bytes(first) <= 65536 && first.next && !first.complete)
  assert.equal(first.items.length, 20)
  f.deliver(mail('after cut'))
  const more = { cursor: first.next }
  const rest = await f.list({}, more)
  assert.deepEqual([rest.items.length, rest.total, rest.coverage.newer, rest.next], [1, 21, true, null])
  assert.equal(rest.coverage.end, first.coverage.end)
  assert.equal((await f.list()).total, 22)
  for (const extra of [{ stamp: 'other' }, { identity: 'other' }, { members: new Set() }])
    await assert.rejects(f.list(extra, more), /invalid-cursor/)
  await assert.rejects(f.list({}, { cursor: first.next + 'x' }), /invalid-cursor/)
  await update(f, [set(first.items[1], 'current')])
  await assert.rejects(f.list({}, more), /invalid-cursor/)
})

test('oversized escaped UTF-8 blocks reassemble byte for byte, then continue at the next item', async () => {
  const f = setup()
  f.catalog()
  const long = mail('文\n\"🧩\\'.repeat(16000))
  f.deliver(long)
  f.deliver(mail('short'))
  const expected = JSON.stringify(long.content)
  const digest = createHash('sha256').update(expected).digest('hex')
  let page = await f.list(), restored = '', count = 0
  const first = page.items[0]
  while (page.items[0]?.chunk) {
    const [{ chunk, ...item }] = page.items
    assert.ok(++count < 16 && bytes(page) <= 65536 && chunk.text && !item.blocks)
    assert.deepEqual(pick(item), pick(first))
    assert.deepEqual([chunk.digest, chunk.offset, chunk.totalBytes], [digest, Buffer.byteLength(restored), Buffer.byteLength(expected)])
    assert.ok(chunk.text.isWellFormed())
    restored += chunk.text
    assert.equal(chunk.complete, restored === expected)
    page = await f.list({}, { cursor: page.next })
  }
  assert.ok(count > 1)
  assert.deepEqual([page.items[0].blocks[0].text, page.next], ['short', null])
  assert.ok(restored === expected)
  const selected = { versions: [pick(first)] }
  const single = await f.list({}, selected)
  await assert.rejects(f.list({}, { cursor: single.next }), /invalid-cursor/)
  const next = await f.list({}, { ...selected, cursor: single.next })
  assert.equal(next.items[0].chunk.offset, Buffer.byteLength(single.items[0].chunk.text))
})

test('a short settlement summary stays inline on large body chunks instead of adding a metadata-only read', async () => {
  const f = setup()
  f.catalog()
  const msg = mail('文'.repeat(24000), 'child', true)
  f.deliver(msg)
  const first = await f.list()
  assert.equal(first.items[0].summary, msg.source.summary)
  const last = await f.list({}, { cursor: first.next })
  assert.equal(last.next, null)
  assert.ok(first.items[0].chunk.text + last.items[0].chunk.text === JSON.stringify(msg.content))
})

test('refresh continues a large body and an escaped settlement summary independently before the next arrival', async () => {
  const f = setup()
  f.catalog()
  const msg = mail('🧩'.repeat(18000), 'child', true)
  const summary = '文🧩\"\n'.repeat(10000)
  f.deliver({ ...msg, source: { ...msg.source, summary } })
  f.deliver(mail('next'))
  const receipt = { action: 'update', results: [], operationId: 'refresh', appliedRevision: 9, replayed: false }
  const result = await inbox.refreshInbox(f.state, f.source(), receipt)
  assert.ok(bytes(result) <= 65536 && result.refresh?.next)
  let page = result.refresh
  const key = pick(page.items[0])
  const expected = { chunk: JSON.stringify(msg.content), metadataChunk: JSON.stringify({ summary }) }
  const digest = field => createHash('sha256').update(expected[field]).digest('hex')
  for (const field of ['chunk', 'metadataChunk']) {
    let text = '', count = 0
    do {
      const [item] = page.items, part = item[field]
      assert.ok(++count < 12 && bytes(page) <= 65536 && part.text.isWellFormed())
      assert.deepEqual(pick(item), key)
      assert.equal(item.metadataDigest, field === 'chunk' ? digest('metadataChunk') : undefined)
      assert.ok(!item.blocks && !item.summary && !(item.chunk && item.metadataChunk))
      assert.deepEqual([page.coverage.from, page.coverage.through, part.offset, part.digest, part.totalBytes],
        [0, 1, Buffer.byteLength(text), digest(field), Buffer.byteLength(expected[field])])
      text += part.text
      assert.equal(part.complete, text === expected[field])
      await assert.rejects(f.list({ stamp: 'other' }, { cursor: page.next }), /invalid-cursor/)
      page = await f.list({ cache: undefined }, { cursor: page.next })
    } while (page.items[0][field])
    assert.ok(text === expected[field] && count > 1)
  }
  assert.deepEqual([page.coverage.from, page.items[0].blocks[0].text, page.next], [1, 'next', null])
})

test('refresh packs a new view with the committed receipt; a failed refresh only signals to re-read', async () => {
  const f = setup()
  f.catalog()
  f.deliver(mail('choice'))
  const changes = [set((await f.list()).items[0], 'current')]
  const receipt = { ...await update(f, changes, {}, { refresh: true }), appliedRevision: 7, replayed: false }
  assert.equal(receipt.refresh, undefined)
  const saved = structuredClone(f.state)
  f.deliver(mail('x'.repeat(65000)))
  const result = await inbox.refreshInbox(f.state, f.source(), receipt)
  assert.equal(result.refresh?.total, 2)
  assert.ok(bytes(result) <= 65536 && result.refresh.next)
  assert.equal(result.appliedRevision, 7)
  const failed = await inbox.refreshInbox(f.state, f.source({ cache: undefined, readEvents: () => [] }), receipt)
  assert.deepEqual(failed, { ...receipt, refreshFailed: true })
  assert.deepEqual(f.state, saved)
})

test('a tool continuation does not report unrelated appended events as new mail', async () => {
  const f = setup()
  f.catalog()
  f.deliver(mail('x'.repeat(66000)))
  const first = await f.list()
  f.session.append('step/start', { step: 2 })
  const continuation = await f.list({}, { cursor: first.next })
  assert.equal(continuation.coverage.newer, false)
  assert.equal(continuation.next, null)
})

test('only external settlement notices and continuable relays at the committed position count', async () => {
  const f = setup()
  f.catalog('child', 'external')
  f.deliver(mail('external relay'))
  const genuine = f.deliver(mail('settlement', 'child', true))
  const { seq } = genuine
  f.session.append('user/message', mail('replacement', 'child', true),
    { surfaceOp: { op: 'replace', startSeq: seq, endSeq: seq }, sourceEventSeqs: [seq] })
  const wrongRole = { ...mail('not a user', 'child', true), role: 'assistant' }
  const snapshot = await f.session.readEvents()
  const invalid = { ...genuine, seq: snapshot.length, data: wrongRole }
  const rows = [...snapshot, invalid]
  const page = await f.list({ end: rows.length, readEvents: (from, to) => rows.slice(from, to) })
  assert.deepEqual(page.items.map(i => i.seq), [seq])
})

test('an old committed ID replayed after cut cannot import closed history as new mail', async () => {
  const f = setup()
  f.catalog()
  const old = mail('committed before cut')
  f.deliver(old)
  const startSeq = f.session.seq
  f.deliver(old)
  f.deliver(mail('new'))
  const page = await f.list({ startSeq })
  assert.deepEqual(page.items.map(i => i.blocks[0].text), ['new'])
  assert.equal(page.coverage.gap, true, 'unselected prior body is not available for equality checks')
})

test('lossy or unsupported originals surface a versioned recovery entry, never a false done', async () => {
  const f = setup()
  f.catalog()
  const msg = f.deliver(mail('unavailable'))
  const log = await f.session.readEvents()
  for (const content of [[], [{ type: 'attachment', ref: 'private' }], [{ type: 'text', text: 'ok', meta: -0 }]]) {
    const source = { cache: undefined, readEvents(from, end) {
      return log.slice(from, end).map(e => e.seq === msg.seq ? { ...e, data: { ...e.data, content } } : e)
    } }
    const page = await f.list(source)
    const [lost] = page.items
    assert.ok(page.coverage.gap && lost.unavailable && !lost.blocks)
    assert.deepEqual(lost.retry, { action: 'list', versions: [pick(lost)] })
    const result = await update(f, [set(lost, 'done')], source)
    assert.equal(result.results[0].status, 'conflict')
    assert.deepEqual(f.state, inbox.emptyInbox())
  }
})

test('75 direct reports plus 11 omitted and 8 additional closings survive a long log, warm reads and disposition replay', async t => {
  const f = setup()
  const members = new Set(Array.from({ length: 19 }, (_, i) => `direct-${i}`))
  for (const id of members) f.catalog(id)
  for (let i = 0; i < 600; i++) f.deliver(mail('not a direct sender', 'unrelated'))
  const sent = []
  for (let i = 0; i < 75; i++) sent.push(mail(`progress ${i} 老件\n补充`, `direct-${i % 19}`))
  for (let i = 0; i < 19; i++) sent.push(mail(i < 11 ? 'It sent you a message just before finishing, so its closing message is omitted.'
    : `Its closing message: additional risk ${i}`, `direct-${i}`, true))
  for (const msg of sent) f.deliver(msg)
  const log = JSON.stringify(await f.session.readEvents())
  const truth = sent.map(m => [m.id, m.source.kind, m.content])
  const cold = [], warm = [], actions = [], reopened = []
  const measure = async (samples, fn) => {
    const start = performance.now()
    const result = await fn()
    samples.push(performance.now() - start)
    return result
  }
  const reopen = () => {
    const session = createTestSession('lead', JSON.parse(log), actualAgent('lead').session.header, 0)
    const reads = []
    const source = f.source({ members, cache: new inbox.InboxCache(), end: session.seq,
      readEvents: (from, end) => { reads.push(end - from); return session.readEvents(from, end) } })
    return { source, reads }
  }
  let readBytes, receiptBytes, savedBytes
  for (let run = 0; run < 30; run++) {
    const { source, reads } = reopen()
    const state = inbox.emptyInbox()
    const list = () => inbox.listInbox(state, source, { action: 'list' })
    const first = await measure(cold, list)
    assert.ok(first.complete && !first.coverage.gap && !first.next)
    assert.deepEqual(first.items.map(i => [i.messageId, i.kind, i.blocks]), truth)
    readBytes = bytes(first)
    assert.ok(readBytes <= 65536)
    reads.length = 0
    const hot = await measure(warm, list)
    assert.deepEqual(hot, first)
    assert.equal(reads.reduce((a, b) => a + b, 0), sent.length)
    const changes = hot.items.map((item, i) => set(item, i >= 86 ? 'current' : 'done'))
    const command = (batch, operationId) => ({ action: 'update', operationId, changes: batch })
    await assert.rejects(inbox.updateInbox(state, source, command(changes, 'too-many')), /output-budget-exceeded/)
    assert.deepEqual(state, inbox.emptyInbox())
    receiptBytes = []
    await measure(actions, async () => {
      for (let i = 0; i < changes.length; i += 32) {
        const batch = changes.slice(i, i + 32)
        const ack = await inbox.updateInbox(state, source, command(batch, 'apply-' + i))
        assert.ok(ack.results.length === batch.length && ack.results.every(row => row.status === 'applied'))
        assert.ok(bytes(ack) <= 8192)
        receiptBytes.push(bytes(ack))
      }
    })
    savedBytes = bytes(state)
    const saved = JSON.parse(JSON.stringify(state))
    assert.ok(inbox.validateInbox(saved))
    const again = reopen().source
    const active = await measure(reopened, () => inbox.listInbox(saved, again, { action: 'list' }))
    assert.deepEqual(active.items.map(i => [i.messageId, i.kind, i.blocks]), truth.slice(86))
    assert.ok(active.items.every(i => i.state === 'current' && i.stateRevision === 1))
    assert.deepEqual(await inbox.currentInbox(saved, again), active.items)
  }
  const stats = samples => {
    samples.sort((a, b) => a - b)
    return { n: samples.length, medianMs: ((samples[14] + samples[15]) / 2).toFixed(2), p95Ms: samples[28].toFixed(2) }
  }
  t.diagnostic(JSON.stringify({ cold: stats(cold), warm: stats(warm), threeBatches: stats(actions), afterReopen: stats(reopened),
    readBytes, receiptBytes, savedBytes }))
})

const none = { uncommitted: 0, entered: 0, returned: 0, canceled: 0, duplicates: 0 }
function spliceQueue(f, inserted, removedCount = 0, outcome, target = 'next-step') {
  f.session.append('agent/inbox/spliced', { target, start: 0, inserted, removedCount, ...(outcome && { outcome }) })
}

test('only the first native enqueue can date a delayed original, including after a return and cold replay', async () => {
  const f = setup()
  f.catalog()
  f.catalog('other')
  const msg = mail('slow')
  spliceQueue(f, [msg])
  spliceQueue(f, [], 1)
  spliceQueue(f, [msg])
  spliceQueue(f, [], 1)
  f.deliver(msg)
  f.deliver(mail('old without enqueue'))
  const spoof = mail('changed sender')
  spliceQueue(f, [spoof])
  f.deliver({ ...spoof, source: { ...spoof.source, senderSessionId: 'other' } })
  const log = (await f.session.readEvents()).map(e => ({ ...e, time: 100 + e.seq }))
  const extra = { members: new Set(['child', 'other']), readEvents: (a, b) => log.slice(a, b) }
  for (const takeover of [undefined, [{ from: 0, end: null }]]) {
    const { items } = await f.list({ ...extra, takeover })
    assert.deepEqual(items.map(i => [i.enqueuedAt, i.receivedAt]), [[102, 106], [undefined, 107], [undefined, 109]])
    assert.deepEqual((await f.list({ ...extra, takeover, cache: undefined })).items, items)
  }
})

test('only a facts reader sees the sender’s authorized delegations at enqueue, not at commit or read time', async () => {
  const { deliveryMemberRef } = await import('../src/controls/delivery-runtime.ts')
  const { emptyResponsibilities, changeResponsibility } = await import('../src/controls/delivery-responsibility.ts')
  const f = setup()
  f.catalog()
  const msg = mail('I claim to be owner of C')
  spliceQueue(f, [msg])
  spliceQueue(f, [], 1)
  f.deliver(msg)
  f.deliver(mail('undated'))
  const log = (await f.session.readEvents()).map(e => ({ ...e, time: [80, 110, 145, 155, 160][e.seq] }))
  const options = { memberCreations: new Map([['child', 1]]), memberModes: new Map([['child', 'continuable']]),
    readEvents: (a, b) => log.slice(a, b) }
  const instanceId = 'instance', memberRef = deliveryMemberRef(instanceId, 'child', 1)
  const state = emptyResponsibilities()
  const handle = { workflowId: 'flow', localTicketId: 'A' }, second = { ...handle, localTicketId: 'B' }
  const context = { coordinator: true, actorRef: 'leader', members: [{ memberRef, name: 'agent' }], now: 90,
    handles: [handle, second].map(h => ({ ...h, held: true, generation: 1 })) }
  const responsibility = { instanceId, state, context, members: new Map([['child', memberRef]]) }
  const value = { role: 'owner', memberRef, delegationRef: 'private', delegationVersion: 'v1', scopeRef: 'private' }
  const link = { action: 'link', handle, value, operationId: 'one', slot: 'owner', generation: 1, expectedRevision: 0 }
  changeResponsibility(state, context, link)
  changeResponsibility(state, context, { ...link, handle: second, operationId: 'two' })
  context.now = 120
  changeResponsibility(state, context, { ...link, action: 'supersede', operationId: 'three', expectedRevision: 1,
    expectedDelegationVersion: 'v1', value: { ...value, delegationVersion: 'v2' } })
  context.now = 170
  const read = grant => f.list({ ...options, responsibility: grant })
  const [item, old] = (await read(responsibility)).items
  const expected = [handle, second].map(h => ({ ...h, generation: 1, role: 'owner', slot: 'owner', revision: 1, delegationVersion: 'v1' }))
  assert.deepEqual(item.responsibilities, expected)
  assert.ok(!('responsibilities' in old))
  for (const denied of [undefined, { ...responsibility, instanceId: 'another' }, { ...responsibility, members: new Map() },
    ...[{ coordinator: false }, { handles: [] }, { now: 100 }].map(change => ({ ...responsibility, context: { ...context, ...change } }))]) {
    const [hidden] = (await read(denied)).items
    assert.deepEqual(pick(hidden), pick(item))
    assert.ok(!('responsibilities' in hidden) && !JSON.stringify(hidden).includes('"delegationVersion"'))
  }
  context.handles[0].generation = 2
  context.handles[1].generation = 2
  changeResponsibility(state, context, { ...link, generation: 2, operationId: 'four', value: { ...value, delegationVersion: 'v3' } })
  // Closure in the old generation proves A was still held; no such boundary survives for B.
  assert.deepEqual((await read(responsibility)).items[0].responsibilities, expected.slice(0, 1))
})

test('fifty authorized assistant slots can be read completely by list and exact version without repeating the body', async () => {
  const { deliveryMemberRef } = await import('../src/controls/delivery-runtime.ts')
  const { emptyResponsibilities, changeResponsibility } = await import('../src/controls/delivery-responsibility.ts')
  const f = setup()
  f.catalog()
  const msg = mail('one copy')
  spliceQueue(f, [msg]); spliceQueue(f, [], 1)
  f.deliver(msg)
  const log = (await f.session.readEvents()).map(e => ({ ...e, time: 100 + e.seq }))
  const instanceId = 'instance', memberRef = deliveryMemberRef(instanceId, 'child', 1)
  const state = emptyResponsibilities(), handle = { workflowId: 'flow', localTicketId: 'A' }
  const context = { coordinator: true, actorRef: 'leader', members: [{ memberRef, name: 'agent' }], now: 90,
    handles: [{ ...handle, held: true, generation: 1 }] }
  const options = { memberCreations: new Map([['child', 1]]), memberModes: new Map([['child', 'continuable']]),
    readEvents: (a, b) => log.slice(a, b), responsibility: { instanceId, state, context, members: new Map([['child', memberRef]]) } }
  const expected = []
  for (let i = 0; i < 50; i++) {
    const slot = '任'.repeat(255) + String.fromCharCode(0x4e00 + i), delegationVersion = '版'.repeat(256)
    const value = { role: 'assistant', memberRef, delegationRef: 'private', delegationVersion, scopeRef: 'private' }
    changeResponsibility(state, context, { action: 'link', handle, value, operationId: 'link-' + i, slot, generation: 1, expectedRevision: 0 })
    expected.push({ ...handle, generation: 1, role: 'assistant', slot, revision: 1, delegationVersion })
  }
  context.now = 110
  const key = pick((await f.list({ ...options, responsibility: undefined })).items[0])
  for (const request of [{}, { versions: [key] }]) {
    let page = await f.list(options, request), text = '', count = 0
    const bodies = []
    await assert.rejects(f.list({ ...options, responsibility: undefined }, { ...request, cursor: page.next }), /invalid-cursor/)
    for (;;) {
      const [item] = page.items
      assert.deepEqual(pick(item), key)
      assert.ok(++count < 10 && bytes(page) <= 65536 && !item.responsibilities)
      if (item.blocks) bodies.push(item.blocks)
      if (item.metadataChunk) {
        const part = item.metadataChunk
        assert.ok(part.text && part.text.isWellFormed())
        assert.equal(part.offset, Buffer.byteLength(text))
        text += part.text
        assert.equal(part.complete, !page.next)
        if (part.complete) {
          assert.equal(part.totalBytes, Buffer.byteLength(text))
          assert.equal(part.digest, createHash('sha256').update(text).digest('hex'))
        }
      }
      if (!page.next) break
      page = await f.list(options, { ...request, cursor: page.next })
    }
    assert.deepEqual(bodies, [msg.content])
    assert.deepEqual(JSON.parse(text), { responsibilities: expected })
  }
})

test('phase evidence distinguishes in-flight, returned, canceled, entered and repeated without publishing proposals', async () => {
  const f = setup()
  f.catalog()
  const msg = mail('private proposal')
  const check = async expected => {
    const page = await f.list()
    assert.deepEqual(page.coverage.phases, { ...none, ...expected })
    assert.equal(page.total, 0)
    assert.ok(!JSON.stringify(page).includes(msg.id) && !JSON.stringify(page).includes('private proposal'))
  }
  await check({})
  spliceQueue(f, [msg, mail('removed')])
  await check({ uncommitted: 2 })
  spliceQueue(f, [], 1)
  await check({ uncommitted: 2 })
  spliceQueue(f, [msg], 0, undefined, 'next-turn')
  f.session.append('turn/end', { reason: { kind: 'aborted' } })
  await check({ uncommitted: 2, returned: 1 })
  spliceQueue(f, [], 1, 'canceled')
  await check({ uncommitted: 1, returned: 1, canceled: 1 })
  spliceQueue(f, [], 1, undefined, 'next-turn')
  f.session.append('step/start', { step: 1 })
  await check({ uncommitted: 1, returned: 1, canceled: 1, entered: 1 })
  f.deliver(msg)
  f.deliver(msg)
  const final = await f.list()
  assert.deepEqual(final.coverage.phases, { ...none, returned: 1, canceled: 1, entered: 1, duplicates: 1 })
  assert.equal(final.total, 1)
  assert.deepEqual(await f.list({ cache: undefined }), final)
})

test('an unopened claim lost on abort or rejection leaves a coverage gap, not pending mail or a proven cancellation', async () => {
  for (const kind of ['aborted', 'blocked']) {
    const f = setup()
    f.catalog()
    const msg = mail('discarded before step')
    spliceQueue(f, [msg])
    spliceQueue(f, [], 1)
    assert.deepEqual((await f.list()).coverage.phases, { ...none, uncommitted: 1 })
    f.session.append('turn/end', { reason: { kind } })
    const page = await f.list()
    assert.deepEqual([page.coverage.phases, page.coverage.gap, page.total], [none, true, 0])
    assert.ok(!JSON.stringify(page).includes(msg.id) && !JSON.stringify(page).includes('discarded before step'))
    assert.deepEqual(await f.list({ cache: undefined }), page)
  }
})

test('only an actual requeue after interruption counts as returned; same-id edits are not cancellations', async () => {
  const f = setup()
  f.catalog()
  const msg = mail('interrupted')
  spliceQueue(f, [msg])
  spliceQueue(f, [msg], 1, 'canceled')
  spliceQueue(f, [], 1)
  f.session.append('turn/end', { reason: { kind: 'interrupted' } })
  assert.deepEqual((await f.list()).coverage.phases, { ...none, uncommitted: 1 })
  spliceQueue(f, [msg], 0, undefined, 'next-turn')
  assert.deepEqual((await f.list()).coverage.phases, { ...none, returned: 1, uncommitted: 1 })
})

test('historical catalog creation and mode must agree with the current member, including warm phases and carry', async () => {
  const f = setup()
  f.catalog()
  spliceQueue(f, [mail('queued')])
  const msg = mail('a'.repeat(70000))
  f.deliver(msg)
  const known = { memberCreations: new Map([['child', 1]]), memberModes: new Map([['child', 'continuable']]) }
  const good = await f.list(known)
  assert.ok(good.next && good.total === 1 && good.coverage.phases.uncommitted === 1)
  for (const mismatch of [{ memberCreations: new Map([['child', 2]]) }, { memberCreations: new Map() },
    { memberModes: new Map([['child', 'external']]) }, { memberModes: new Map() }]) {
    const bad = { ...known, ...mismatch }
    const hidden = await f.list(bad)
    assert.deepEqual([hidden.total, hidden.coverage.gap, hidden.coverage.phases], [0, true, none])
    await assert.rejects(f.list(bad, { cursor: good.next }), /invalid-cursor/)
    await assert.rejects(inbox.carryInbox(f.source({ ...bad, startSeq: f.session.seq }), [msg.id]), /invalid-reference/)
  }
})

test('receivedAt comes only from the first committed original event, never from replay or read time', async () => {
  const f = setup()
  f.catalog()
  const msg = mail('first commit')
  const original = f.deliver(msg)
  f.deliver(msg)
  const [item] = (await f.list()).items
  assert.equal(item.receivedAt, original.time)
  await update(f, [set(item, 'current')])
  assert.equal((await inbox.currentInbox(f.state, f.source()))[0].receivedAt, original.time)
  const old = (await f.session.readEvents()).map(e => e.seq === original.seq ? { ...e, time: undefined } : e)
  const missing = await f.list({ cache: undefined, readEvents: (from, end) => old.slice(from, end) })
  assert.ok(!('receivedAt' in missing.items[0]))
})

test('phase counts respect cutover, closed intervals, sender authority and a frozen continuation', async () => {
  const f = setup()
  f.catalog()
  f.catalog('other')
  const prior = mail('prior'), old = mail('closed'), incoming = mail('across cut')
  f.deliver(prior)
  const from = f.session.seq
  spliceQueue(f, [mail('previously canceled')])
  spliceQueue(f, [], 1, 'canceled')
  const end = f.session.seq
  f.deliver(old)
  f.deliver(old)
  spliceQueue(f, [mail('canceled while closed')])
  spliceQueue(f, [], 1, 'canceled')
  spliceQueue(f, [incoming])
  spliceQueue(f, [], 1)
  const startSeq = f.session.seq
  const cut = { startSeq, intervals: [{ from, end }] }
  cut.carryRefs = await inbox.carryInbox(f.source(cut), [prior.id])
  assert.deepEqual((await f.list(cut)).coverage.phases, { ...none, canceled: 1 })
  f.session.append('step/start', { step: 1 })
  f.deliver(incoming)
  spliceQueue(f, [mail('foreign', 'other')])
  spliceQueue(f, [], 1, 'canceled')
  f.deliver(mail('x'.repeat(70000)))
  const first = await f.list(cut)
  assert.ok(first.next)
  assert.deepEqual(first.coverage.phases, { ...none, canceled: 1, entered: 1 })
  spliceQueue(f, [mail('later')])
  f.deliver(incoming)
  const rest = await f.list(cut, { cursor: first.next })
  assert.deepEqual(rest.coverage.phases, first.coverage.phases)
  assert.deepEqual((await f.list(cut)).coverage.phases, { ...none, uncommitted: 1, canceled: 1, entered: 1, duplicates: 1 })
  const hidden = await f.list({ ...cut, members: new Set() })
  assert.deepEqual(hidden.coverage.phases, none)
  assert.equal(hidden.total, 0)
})

test('a previous interval’s uncommitted balance is not carried as live across an observation gap', async () => {
  const f = setup()
  f.catalog()
  spliceQueue(f, [mail('old')])
  const end = f.session.seq
  spliceQueue(f, [], 1, 'canceled')
  const cut = { startSeq: f.session.seq, intervals: [{ from: 0, end }] }
  const view = await f.list(cut)
  assert.deepEqual(view.coverage.phases, none)
  assert.equal(view.coverage.gap, true)
})

test('incremental list excludes only exact held versions and binds every continuation to query and authority', async () => {
  const f = setup()
  f.catalog()
  f.deliver(mail('known'))
  const known = pick((await f.list()).items[0])
  const request = { excludeVersions: [known] }
  assert.equal((await f.list({}, request)).total, 0)
  f.deliver(mail('new'.repeat(23000)))
  const page = await f.list({}, request)
  assert.equal(page.total, 1)
  assert.equal(page.items[0].chunk.offset, 0)
  const newer = pick(page.items[0])
  assert.equal((await f.list()).total, 2)
  assert.equal((await f.list({}, { excludeVersions: [{ ...known, version: newer.version }] })).total, 2)
  assert.deepEqual(pick((await f.list({}, { versions: [known] })).items[0]), known)
  for (const bad of [[], [known, known], [false], null])
    await assert.rejects(f.list({}, { excludeVersions: bad }), /invalid-request/)
  await assert.rejects(f.list({}, { ...request, versions: [known] }), /invalid-request/)
  const cursor = page.next
  for (const bad of [{}, { versions: [known] }, { excludeVersions: [newer] }])
    await assert.rejects(f.list({}, { ...bad, cursor }), /invalid-cursor/)
  for (const bad of [{ stamp: 'other' }, { identity: 'foreign' }, { members: new Set() }])
    await assert.rejects(f.list(bad, { ...request, cursor }), /invalid-cursor/)
  f.deliver(mail('later'))
  const next = await f.list({}, { ...request, cursor })
  assert.equal(next.coverage.newer, true)
  assert.equal(next.total, 1)
  assert.ok(next.complete && next.items[0].chunk.complete)
  assert.equal(next.items[0].chunk.offset, Buffer.byteLength(page.items[0].chunk.text))
  assert.deepEqual(pick(next.items[0]), newer)
})
