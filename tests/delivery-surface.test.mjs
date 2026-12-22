import assert from 'node:assert/strict'
import { test } from 'node:test'
import { inspect } from 'node:util'
import { sdk } from './fixtures/runtime-host.mjs'
import { createTestSession, loadSDK } from './fixtures/session-sdk.mjs'

const { planDeliverySurface, applyDeliverySurface, isDeliverySurfaceMessage, hasDeliverySurface, clearDeliverySurface,
  deliverySurfaceWitness } = await import('../src/controls/delivery-surface.ts')

const text = text => ({ type: 'text', text })
const append = { surfaceOp: 'append' }
function open() {
  const session = createTestSession('lead', [])
  session.append('system/message', { turn: 1, step: 1, message: sdk.createSystemMessage('host') }, append)
  return session
}
const blocks = [text('Agent 乙 sent a message: first\nsecond\n'), text('末尾\n')]
const item = { itemId: 'item-a', version: 'a1', stateRevision: 1, state: 'current', sender: 'child', kind: 'agent-message',
  seq: 1, messageId: 'm-a', blocks }

test('only a missing, selected original is restored as ordered historical blocks without changing native input', async () => {
  const session = open()
  const input = sdk.createUserMessage({ content: blocks, source: { kind: 'user' } })
  session.append('user/message', input, append)
  const selected = [item, { ...item, state: 'pending', itemId: 'p' }, { ...item, state: 'done', itemId: 'd' },
    { ...item, itemId: 'lost', blocks: undefined, unavailable: 'missing' }]
  const plan = await planDeliverySurface(session, selected)
  assert.deepEqual(plan.missing, ['lost'])
  assert.equal(plan.append.length, 1)
  assert.equal(applyDeliverySurface(session, plan, 1, 2), true)
  const [, native, added] = session.deriveMessages()
  assert.deepEqual(native, input)
  assert.equal(added.source.kind, 'workflows-delivery')
  assert.equal(added.source.form, 'current')
  assert.match(added.content[0].text, /historical.*child.*item-a.*a1/i)
  assert.deepEqual(added.content.slice(1), blocks)
})

test('native source, id and exact block boundaries or the same full supplement suppress another copy', async () => {
  const session = open()
  const source = { kind: 'agent-message', senderSessionId: 'child', form: 'relay' }
  const native = sdk.createUserMessage({ source, content: blocks })
  const { seq } = session.append('user/message', native, append)
  const a = { ...item, messageId: native.id, seq }
  const b = { ...item, itemId: 'item-b', messageId: 'new' }
  const plan = await planDeliverySurface(session, [a, b])
  assert.deepEqual(plan.present, ['item-a'])
  assert.deepEqual(plan.append.map(m => m.source.itemId), ['item-b'])
  assert.equal(applyDeliverySurface(session, plan), true)
  const visible = session.deriveMessages()
  assert.deepEqual(deliverySurfaceWitness(visible, [a, b]), ['item-a', 'item-b'])
  const next = await planDeliverySurface(session, [a, b])
  assert.deepEqual([next.append, next.remove], [[], []])
  for (const change of [{ sender: 'other' }, { messageId: 'other' }, { blocks: [text(blocks.map(b => b.text).join(''))] }])
    assert.deepEqual(deliverySurfaceWitness(visible, [{ ...a, ...change }]), [])
  assert.deepEqual(deliverySurfaceWitness(visible, [{ ...b, version: 'b2' }]), [])
  assert.deepEqual(deliverySurfaceWitness([native, { ...visible.at(-1), content: visible.at(-1).content.slice(0, -1) }], [b]), [])
})

test('withdrawal after a cold reopen masks only owned supplements and the step hint, leaving the original log intact', async () => {
  const session = open()
  const hint = 'Changed: 1. See workflows_inbox.'
  const plan = await planDeliverySurface(session, [item], hint)
  assert.equal(applyDeliverySurface(session, plan, 2, 1), true)
  const [, selected, reminder] = session.deriveMessages()
  assert.ok(isDeliverySurfaceMessage(selected))
  assert.ok(reminder && isDeliverySurfaceMessage(reminder))
  assert.deepEqual(reminder.content, [text(hint)])
  const peer = sdk.createUserMessage({ content: selected.content, source: { kind: 'user' } })
  const newer = sdk.createUserMessage({ content: selected.content, source: { ...selected.source, formatVersion: 2 } })
  for (const message of [peer, newer]) session.append('user/message', message, append)
  const log = await session.readEvents()
  const cold = createTestSession(session.id, log, session.header)
  assert.equal(hasDeliverySurface(cold), true)
  const keep = await planDeliverySurface(cold, [item])
  assert.deepEqual([keep.present, keep.remove, keep.append], [['item-a'], [2], []])
  assert.equal(applyDeliverySurface(cold, keep, 3, 1), true)
  assert.deepEqual(cold.deriveMessages().slice(1), [selected, peer, newer])
  assert.equal(clearDeliverySurface(cold, 3, 2), true)
  assert.equal(hasDeliverySurface(cold), false)
  assert.deepEqual(cold.deriveMessages().slice(1), [peer, newer])
  assert.deepEqual((await cold.readEvents()).slice(0, log.length), log)
})

test('publication is single-use, scoped to one Session and rechecked after a surface replacement', async () => {
  const session = open()
  const plan = await planDeliverySurface(session, [item], 'once')
  assert.equal(applyDeliverySurface(open(), plan), false)
  const filtered = await planDeliverySurface(session, [item], 'omit')
  filtered.append = filtered.append.slice(0, 1)
  session.append('user/message', sdk.createUserMessage({ source: { kind: 'user' }, content: [text('input')] }), append)
  assert.equal(applyDeliverySurface(session, filtered), true)
  assert.equal(applyDeliverySurface(session, filtered), false)
  const stale = await planDeliverySurface(session, [item], 'stale')
  const summary = sdk.createUserMessage({ source: { kind: 'user' }, content: [text('summary')] })
  session.append('user/message', summary, { surfaceOp: { op: 'replace', startSeq: 2, endSeq: 2 }, sourceEventSeqs: [2] })
  assert.equal(applyDeliverySurface(session, stale), false)
  const again = await planDeliverySurface(session, [item])
  assert.equal(again.append.length, 1)
  assert.deepEqual(again.remove, [])
  assert.equal(applyDeliverySurface(session, again), true)
  const exit = await planDeliverySurface(session, [{ ...item, state: 'done' }])
  assert.equal(applyDeliverySurface(session, exit), true)
  assert.deepEqual(session.deriveMessages().slice(1).map(m => m.content[0].text), ['input', 'summary'])
})

const listed = (record = item) => JSON.stringify({ schemaVersion: 2, representationVersion: 2, kind: 'page',
  action: 'list', items: [{ ...record, state: 'pending', stateRevision: 0 }], total: 1, complete: true, next: null })
function result(session, name, body, inner, args = {}) {
  const callId = `c${session.seq}`
  session.append('tool/call', { callId, name, arguments: JSON.stringify(inner ? {} : args), turn: 1, step: 1 })
  if (inner) session.append('tool/ptc-dispatch', { rootCallId: callId, parentCallId: callId, subCallId: `${callId}:ptc:1`,
    name: 'workflows_inbox', arguments: args, isError: false, content: [text(inner)] })
  const message = sdk.createToolResultMessage({ callId, content: [text(body)], isError: false })
  return session.append('tool/result', { turn: 1, step: 1, message }, append).seq
}

test('a bound standard list suppresses only the exact version while its complete item is visible', async () => {
  const session = open()
  result(session, 'read', listed())
  result(session, 'workflows_inbox', listed({ ...item, version: 'a0' }))
  result(session, 'workflows_inbox', listed({ ...item, blocks: blocks.slice(0, 1) }))
  result(session, 'workflows_inbox', listed({ ...item, sender: 'wrong' }))
  assert.equal((await planDeliverySurface(session, [item])).append.length, 1)
  const seq = result(session, 'workflows_inbox', listed())
  assert.equal((await planDeliverySurface(session, [item])).append.length, 0)
  assert.deepEqual(deliverySurfaceWitness(session.deriveMessages(), [item], session), ['item-a'])
  const message = { ...session.deriveMessages().at(-1), content: [text('truncated')] }
  session.append('tool/result', { turn: 1, step: 1, message }, { surfaceOp: { op: 'replace', startSeq: seq, endSeq: seq }, sourceEventSeqs: [seq] })
  assert.equal((await planDeliverySurface(session, [item])).append.length, 1)
})

test('budget can replace a missing current with a disposable, body-free recovery hint', async () => {
  const session = open()
  const plan = await planDeliverySurface(session, [item])
  assert.equal(plan.gap?.source.form, 'gap')
  assert.match(plan.gap.content[0].text, /workflows_inbox/)
  assert.doesNotMatch(plan.gap.content[0].text, /item-a|child|first/)
  plan.append = [plan.gap]
  assert.equal(applyDeliverySurface(session, plan), true)
  assert.deepEqual(deliverySurfaceWitness(session.deriveMessages(), [item]), [])
  assert.equal(clearDeliverySurface(session), true)
  assert.equal(session.deriveMessages().length, 1)
  assert.equal((await planDeliverySurface(session, [], undefined, true)).gap.source.form, 'gap')
})

test('PTC requires the same successful dispatch and its complete serialized item on the outer surface', async () => {
  const session = open()
  result(session, 'run_code', 'excerpt', listed())
  result(session, 'run_code', listed())
  result(session, 'run_code', listed(), listed({ ...item, version: 'stale' }))
  assert.equal((await planDeliverySurface(session, [item])).append.length, 1)
  const full = listed()
  result(session, 'run_code', ['other output', full, 'more output'].join('\n'), full)
  assert.deepEqual((await planDeliverySurface(session, [item])).present, ['item-a'])
  const visible = session.deriveMessages()
  assert.deepEqual(deliverySurfaceWitness(visible, [item], session), ['item-a'])
  assert.deepEqual(deliverySurfaceWitness(visible.slice(0, -1), [item], session), [])
  assert.deepEqual(deliverySurfaceWitness(visible, [item], open()), [])
})

test('request-only user input and fork-inherited nodes cannot prove a recipient original', async () => {
  const session = open()
  const native = sdk.createUserMessage({ source: { kind: 'agent-message', senderSessionId: 'child', form: 'relay' }, content: blocks })
  const { seq } = session.append('user/message', native, append)
  const selected = [{ ...item, messageId: native.id, seq }]
  const seed = await session.readEvents()
  const { buildSessionHeader } = await loadSDK('@deepseek-ai/dsh-session')
  const header = buildSessionHeader('other', { isSeeded: true, parentSession: session.id })
  const fork = createTestSession('other', seed, header, seed.length)
  const inherited = await planDeliverySurface(fork, selected)
  assert.deepEqual([inherited.present, inherited.append], [[], []])
  assert.deepEqual(deliverySurfaceWitness([{ role: 'user', content: blocks }], selected, session), [])
  assert.deepEqual((await planDeliverySurface(session, selected)).present, ['item-a'])
  assert.deepEqual(deliverySurfaceWitness(session.deriveMessages(), selected, session), ['item-a'])
})

test('an ordered series of list chunks on one cut attests a large item only when every byte is visible', async () => {
  const { createHash } = await import('node:crypto')
  const body = JSON.stringify(blocks)
  const digest = createHash('sha256').update(body).digest('hex')
  const at = body.indexOf('末尾')
  const page = (part, end, changed = false) => {
    const value = JSON.parse(listed())
    value.coverage = { startSeq: 0, end, from: 0 }
    const [row] = value.items
    delete row.blocks
    row.chunk = { text: changed ? 'wrong' : part ? body.slice(at) : body.slice(0, at), offset: part ? Buffer.byteLength(body.slice(0, at)) : 0,
      totalBytes: Buffer.byteLength(body), digest, complete: !!part }
    return JSON.stringify(value)
  }
  const session = open()
  result(session, 'workflows_inbox', page(0, 9))
  result(session, 'workflows_inbox', page(1, 10))
  result(session, 'workflows_inbox', page(1, 9, true))
  assert.deepEqual((await planDeliverySurface(session, [item])).present, [])
  result(session, 'workflows_inbox', page(0, 15))
  result(session, 'workflows_inbox', page(1, 15))
  assert.deepEqual((await planDeliverySurface(session, [item])).present, ['item-a'])
  const messages = session.deriveMessages()
  assert.deepEqual(deliverySurfaceWitness(messages.slice(0, -1), [item], session), [])
})

test('tool message identity cannot turn a different standard response into the selected item', async () => {
  const session = open()
  result(session, 'workflows_inbox', listed({ ...item, version: 'other' }))
  await planDeliverySurface(session, [item])
  const altered = { ...session.deriveMessages().at(-1), content: [text(listed())] }
  assert.deepEqual(deliverySurfaceWitness([altered], [item], session), [])
  const refresh = JSON.stringify({ schemaVersion: 2, representationVersion: 2, kind: 'receipt', action: 'update', refresh: JSON.parse(listed()) })
  result(session, 'workflows_inbox', refresh)
  assert.deepEqual((await planDeliverySurface(session, [item])).present, ['item-a'])
})

test('a real selected settlement is reused, restored after compaction and withdrawn when returned to pending', async () => {
  const inbox = await import('../src/controls/delivery-inbox.ts')
  const session = open()
  session.append('subagent/catalog', { version: 3, childId: 'child', childCreatedAt: 1, mode: 'continuable', name: 'member', label: 'test' })
  const notice = sdk.createUserMessage({ content: blocks, source: { kind: 'subagent-settled', form: 'notice',
    senderSessionId: 'child', stopReason: 'completed', summary: 'Finished' } })
  const { seq } = session.append('user/message', notice, append)
  const source = () => ({ identity: 'lead:1', stamp: 'grant:1', inheritedEventCount: 0, startSeq: 0, end: session.seq,
    members: new Set(['child']), readEvents: (from, end) => session.readEvents(from, end) })
  const state = inbox.emptyInbox()
  const [{ itemId, version }] = (await inbox.listInbox(state, source(), { action: 'list' })).items
  const set = (to, expectedStateRevision) => inbox.updateInbox(state, source(), { action: 'update', operationId: to,
    changes: [{ itemId, version, to, expectedStateRevision }] })
  const plan = async () => planDeliverySurface(session, await inbox.currentInbox(state, source()))
  await set('current', 0)
  assert.deepEqual((await plan()).present, [itemId])
  session.append('user/message', sdk.createUserMessage({ source: { kind: 'user' }, content: [text('summary')] }),
    { surfaceOp: { op: 'replace', startSeq: seq, endSeq: seq }, sourceEventSeqs: [seq] })
  assert.ok(applyDeliverySurface(session, await plan()))
  assert.deepEqual(session.deriveMessages().at(-1).content.slice(1), blocks)
  await set('pending', 1)
  assert.ok(applyDeliverySurface(session, await plan()))
  assert.equal(hasDeliverySurface(session), false)
  assert.deepEqual((await inbox.listInbox(state, source(), { action: 'list' })).items[0].blocks, blocks)
})

const reuse = { turn: 1, step: 2, estimate: () => 50 }
async function project(session, selected = [], options = reuse) {
  const plan = await planDeliverySurface(session, selected, undefined, false, options)
  assert.ok(applyDeliverySurface(session, plan, options.turn, options.step))
  return session.deriveMessages().filter(m => m.role === 'tool').flatMap(m => m.content.map(b => b.text))
}

test('successive lists and a refresh reuse one original without replacing a receipt or settling another call', async () => {
  const session = open()
  const page = JSON.parse(listed())
  const receipt = { schemaVersion: 2, representationVersion: 2, kind: 'receipt', action: 'update',
    operationId: 'select-A', results: [{ itemId: item.itemId, version: item.version, stateRevision: 1, status: 'applied' }] }
  result(session, 'workflows_inbox', listed())
  result(session, 'workflows_inbox', listed())
  result(session, 'workflows_inbox', JSON.stringify({ ...receipt, refresh: { ...page, items: [item] } }))
  const original = await session.readEvents()
  const pages = (await project(session, [item])).map(line => JSON.parse(line))
  assert.equal(pages.flatMap(v => (v.refresh ?? v).items).filter(r => r.blocks).length, 1)
  assert.deepEqual(pages[0], page)
  const { refresh, ...actual } = pages[2]
  assert.deepEqual(actual, receipt)
  const { blocks: omitted, ...metadata } = item
  assert.deepEqual(refresh.items[0], { ...metadata, bodyRef: 'same-message' })
  const log = await session.readEvents()
  assert.deepEqual(log.slice(0, original.length), original)
  assert.equal(log.filter(e => e.type === 'tool/result' && e.surfaceOp === 'append').length, 3)
  for (const event of log.slice(original.length).filter(e => e.type === 'tool/result')) {
    assert.deepEqual(event.sourceEventSeqs, [event.surfaceOp.startSeq])
    const source = log[event.surfaceOp.startSeq]
    assert.deepEqual(event.data, { ...source.data, message: { ...source.data.message, content: event.data.message.content } })
    assert.equal(log[event.seq - 1].data.shadowedTokenCount, 50)
  }
  const cold = createTestSession(session.id, log, session.header)
  const reopened = await cold.readEvents()
  assert.deepEqual(reopened.slice(0, log.length), log)
  await project(cold, [item])
  assert.deepEqual(await cold.readEvents(), reopened)
  assert.deepEqual(deliverySurfaceWitness(cold.deriveMessages(), [item], cold), ['item-a'])
})

test('I2 preserves native A and only supplies missing B; replayed PTC lines never swallow other output', async () => {
  const session = open()
  const native = sdk.createUserMessage({ source: { kind: 'agent-message', senderSessionId: 'child', form: 'relay' }, content: blocks })
  const { seq } = session.append('user/message', native, append)
  const a = { ...item, seq, messageId: native.id }
  const b = { ...item, itemId: 'item-b', version: 'b1', messageId: 'm-b', seq: 2 }
  const page = JSON.stringify({ ...JSON.parse(listed()), items: [a, b], total: 2 })
  result(session, 'run_code', [page, 'independent diagnostic', page, ''].join('\n'), page)
  result(session, 'run_code', [page, 'excerpt', page].join('\n'))
  result(session, 'read', page)
  const [first, second, other] = await project(session, [a, b])
  assert.equal(first.split('\n')[1], 'independent diagnostic')
  assert.ok(first.endsWith('\n'))
  assert.equal(second.split('\n')[1], 'excerpt')
  assert.equal(other, page)
  const visible = [first, second].flatMap(text => text.split('\n').filter(x => x.startsWith('{')).flatMap(v => JSON.parse(v).items))
  assert.deepEqual(visible.filter(v => v.blocks).map(v => v.itemId), ['item-b'])
  assert.deepEqual(session.deriveMessages().filter(m => m.role === 'user'), [native])
  assert.deepEqual(deliverySurfaceWitness(session.deriveMessages(), [a, b], session, true), ['item-a', 'item-b'])
  const cold = createTestSession(session.id, await session.readEvents(), session.header)
  const replay = await project(cold, [a, b])
  assert.deepEqual(replay, [first, second, other])
  assert.deepEqual(cold.deriveMessages().filter(m => m.role === 'user'), [native])
  assert.deepEqual(deliverySurfaceWitness(cold.deriveMessages(), [a, b], cold), ['item-a', 'item-b'])
})

test('I2 rechecks this query after losing its source, never keeps unselected originals on the next step', async () => {
  const session = open()
  const first = result(session, 'workflows_inbox', listed())
  result(session, 'workflows_inbox', listed())
  const [full, pointer] = await project(session)
  assert.deepEqual(JSON.parse(full).items[0].blocks, blocks)
  assert.equal(JSON.parse(pointer).items[0].bodyRef, 'same-message')
  const summary = sdk.createUserMessage({ source: { kind: 'user' }, content: [text('summary')] })
  session.append('user/message', summary, { surfaceOp: { op: 'replace', startSeq: first, endSeq: first }, sourceEventSeqs: [first] })
  const reload = async versions => {
    assert.deepEqual(versions, [{ itemId: item.itemId, version: item.version }])
    return JSON.parse(listed()).items
  }
  const retry = { ...reuse, reload }
  await project(session, [], retry)
  const one = session.deriveMessages().filter(isDeliverySurfaceMessage)
  assert.deepEqual(one.map(m => m.content.slice(1)), [blocks])
  await project(session, [], retry)
  assert.deepEqual(session.deriveMessages().filter(isDeliverySurfaceMessage), one)
  await project(session, [], { ...retry, step: 3 })
  assert.deepEqual(session.deriveMessages().filter(isDeliverySurfaceMessage), [])
  const denied = await planDeliverySurface(session, [], undefined, false, { ...retry, reload: async () => [] })
  assert.deepEqual(denied.missing, ['item-a'])
  assert.equal(denied.gap?.source.form, 'gap')
  assert.deepEqual(denied.append, [])
})

test('I2 reuses a complete ordered chunk sequence while retaining byte offsets, cursors and different versions', async () => {
  const { createHash } = await import('node:crypto')
  const body = JSON.stringify(blocks)
  const digest = createHash('sha256').update(body).digest('hex')
  const pos = body.indexOf('末尾')
  const chunk = (end, offset) => {
    const page = JSON.parse(listed())
    page.coverage = { startSeq: 0, end, from: 0 }
    page.next = offset ? null : `cursor-${end}`
    page.complete = !!offset
    delete page.items[0].blocks
    page.items[0].chunk = { text: offset ? body.slice(pos) : body.slice(0, pos),
      offset: offset ? Buffer.byteLength(body.slice(0, pos)) : 0, totalBytes: Buffer.byteLength(body), digest, complete: !!offset }
    return JSON.stringify(page)
  }
  const session = open()
  for (const cut of [7, 10]) for (const offset of [0, 1]) result(session, 'workflows_inbox', chunk(cut, offset))
  const newer = listed({ ...item, version: 'a2' })
  result(session, 'workflows_inbox', newer)
  const visible = await project(session, [item])
  assert.equal(visible[4], newer)
  assert.deepEqual(visible.slice(0, 2), [chunk(7, 0), chunk(7, 1)])
  for (const offset of [0, 1]) {
    const ref = JSON.parse(chunk(10, offset))
    delete ref.items[0].chunk.text
    ref.items[0].bodyRef = 'same-message'
    assert.deepEqual(JSON.parse(visible[2 + offset]), ref)
  }
  assert.deepEqual(deliverySurfaceWitness(session.deriveMessages(), [item], session), ['item-a'])
})

test('I2 rejects a mismatched native coordinate and never rewrites unrelated or unexposed values', async () => {
  const session = open()
  const native = sdk.createUserMessage({ source: { kind: 'agent-message', senderSessionId: 'child', form: 'relay' }, content: blocks })
  const { seq } = session.append('user/message', native, append)
  const mismatch = listed({ ...item, messageId: native.id, seq: seq + 1 })
  result(session, 'workflows_inbox', mismatch)
  result(session, 'run_code', 'only an excerpt', listed())
  result(session, 'read', listed())
  const start = session.seq
  const visible = await project(session, [], { ...reuse, reload: async () => { throw new Error('unexpected') } })
  assert.deepEqual(visible, [mismatch, 'only an excerpt', listed()])
  assert.equal(session.seq, start)
})

test('I2 keeps an already restored selected body in place and detaches new lookups after withdrawal', async () => {
  const session = open()
  await project(session, [item])
  const restored = session.deriveMessages().at(-1)
  result(session, 'workflows_inbox', listed())
  const [again] = await project(session, [item])
  assert.equal(JSON.parse(again).items[0].bodyRef, 'same-message')
  assert.deepEqual(session.deriveMessages().filter(isDeliverySurfaceMessage), [restored])
  result(session, 'workflows_inbox', listed())
  assert.equal((await project(session)).at(-1), listed())
  assert.deepEqual(session.deriveMessages().filter(isDeliverySurfaceMessage), [])
})

test('I2 reports a missing freshly displayed byte range rather than inferring a whole item from a cut', async () => {
  const session = open()
  const page = JSON.parse(listed())
  const row = page.items[0]
  delete row.blocks
  row.chunk = { text: 'abc', offset: 0, totalBytes: 20, digest: 'unverified', complete: false }
  page.coverage = { startSeq: 0, end: 10, from: 0 }
  const seq = result(session, 'workflows_inbox', JSON.stringify(page))
  assert.deepEqual((await planDeliverySurface(session, [], undefined, false, reuse)).missing, [])
  const original = session.deriveMessages().at(-1)
  const message = { ...original, content: [text('pruned')] }
  session.append('tool/result', { turn: 1, step: 1, message }, { surfaceOp: { op: 'replace', startSeq: seq, endSeq: seq }, sourceEventSeqs: [seq] })
  const retry = await planDeliverySurface(session, [], undefined, false, reuse)
  assert.deepEqual(retry.missing, [item.itemId])
  assert.equal(retry.gap.source.form, 'gap')
  assert.deepEqual(retry.append, [])
})

test('I2 never promotes unrelated PTC JSON to an inbox result after reducing a neighbouring line', async () => {
  const session = open()
  const page = JSON.parse(listed())
  const annotated = JSON.stringify({ ...page, diagnostic: 'independent output' })
  const original = JSON.stringify(page)
  result(session, 'run_code', [original, annotated, original].join('\n'), original)
  const [once] = await project(session)
  assert.equal(once.split('\n')[1], annotated)
  const [twice] = await project(session)
  assert.equal(twice.split('\n')[1], annotated)
  assert.equal(once, twice)
})

const split = ({ seq, sender, blocks }) => `${seq} ${sender} ${inspect(blocks, { depth: null, maxArrayLength: null, maxStringLength: null })}`

test('PTC seq sender blocks reuse requires a complete dispatch-bound display and preserves adjacent output', async () => {
  const session = open()
  const a = { ...item, blocks: [text('引文\n'.repeat(138)), ...blocks] }
  const rendered = split(a)
  const page = listed(a)
  const adjacent = ['diagnostic', `prefix ${rendered}`, `${rendered} suffix`, rendered.slice(0, -1),
    split({ ...a, sender: 'different' }), split({ ...a, seq: 2 }), split({ ...a, blocks: blocks.slice(1) })].join('\n')
  result(session, 'run_code', `${rendered}\n${adjacent}\n${rendered}\n`, page)
  const [first] = await project(session, [a])
  assert.ok(first.startsWith(`${rendered}\n${adjacent}\n`))
  assert.match(first.slice(rendered.length + adjacent.length + 2), /bodyRef/)
  assert.equal(first.split(rendered).length, 4)
  assert.equal(session.deriveMessages().filter(isDeliverySurfaceMessage).length, 0)
  assert.deepEqual(deliverySurfaceWitness(session.deriveMessages(), [a], session, true), [item.itemId])
  result(session, 'run_code', rendered)
  result(session, 'workflows_inbox', page)
  const visible = await project(session, [a])
  assert.equal(visible[0], first)
  assert.match(visible[1], /bodyRef/)
  assert.equal(JSON.parse(visible[2]).items[0].bodyRef, 'same-message')
  const cold = createTestSession(session.id, await session.readEvents(), session.header)
  assert.deepEqual(await project(cold, [a]), visible)
  assert.deepEqual(deliverySurfaceWitness(cold.deriveMessages(), [a], cold, true), [item.itemId])
})

test('PTC field displays do not prove hidden, ambiguous, unrelated or truncated originals', async () => {
  const rendered = split(item)
  const session = open()
  result(session, 'run_code', rendered)
  result(session, 'run_code', 'hidden', listed())
  result(session, 'read', rendered)
  result(session, 'run_code', rendered.slice(0, -1), listed())
  result(session, 'run_code', rendered, listed({ ...item, version: 'other' }))
  assert.deepEqual(await project(session, [item]), [rendered, 'hidden', rendered, rendered.slice(0, -1), rendered])
  assert.equal(session.deriveMessages().filter(isDeliverySurfaceMessage).length, 1)
})

test('a lost reference cannot restore done, denied or superseded mail, and a new version stays complete', async () => {
  for (const reload of [async () => [{ ...item, state: 'done' }], async () => { throw new Error('denied') },
    async () => [{ ...item, version: 'a2', state: 'pending' }]]) {
    const session = open()
    const seq = result(session, 'workflows_inbox', listed())
    result(session, 'workflows_inbox', listed())
    const [, ref] = await project(session)
    assert.equal(JSON.parse(ref).items[0].bodyRef, 'same-message')
    const summary = sdk.createUserMessage({ source: { kind: 'user' }, content: [text('summary')] })
    session.append('user/message', summary, { surfaceOp: { op: 'replace', startSeq: seq, endSeq: seq }, sourceEventSeqs: [seq] })
    const lost = await planDeliverySurface(session, [], undefined, false, { ...reuse, reload })
    assert.deepEqual(lost.missing, [item.itemId])
    assert.deepEqual(lost.append, [])
    const newer = listed({ ...item, version: 'a2' })
    result(session, 'workflows_inbox', newer)
    assert.deepEqual(await project(session, [], { ...reuse, step: 3 }), [ref, newer])
  }
})

test('explicit versions supplies fresh text without evicting a resident or an earlier tool result', async () => {
  const session = open()
  const args = { request: { action: 'list', versions: [{ itemId: item.itemId, version: item.version }] } }
  await project(session, [item])
  const resident = session.deriveMessages().at(-1)
  const seq = result(session, 'workflows_inbox', listed(), undefined, args)
  assert.deepEqual(await project(session, [item]), [listed()])
  const prefix = session.deriveMessages().slice()
  assert.equal(prefix.at(-2), resident)
  const display = split(item)
  const newer = result(session, 'run_code', display, listed(), args)
  const [first, second] = await project(session, [item])
  assert.equal(first, listed())
  for (const [i, message] of prefix.entries()) assert.equal(session.deriveMessages()[i], message)
  assert.equal(second, display)
  assert.equal((await session.readEvents())[seq].data.message.content[0].text, listed())
  const summary = sdk.createUserMessage({ source: { kind: 'user' }, content: [text('summary')] })
  session.append('user/message', summary, { surfaceOp: { op: 'replace', startSeq: newer, endSeq: newer }, sourceEventSeqs: [newer] })
  await project(session, [item])
  assert.deepEqual(session.deriveMessages().filter(isDeliverySurfaceMessage).map(m => m.content.slice(1)), [blocks])
  await project(session, [], { ...reuse, step: 3 })
  assert.deepEqual(session.deriveMessages().filter(isDeliverySurfaceMessage), [])
  result(session, 'workflows_inbox', listed(), undefined, args)
  assert.equal((await project(session)).at(-1), listed())
})
