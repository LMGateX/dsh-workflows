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
