import assert from 'node:assert/strict'
import test from 'node:test'
import { actualAgent, sdk } from './fixtures/runtime-host.mjs'
import { createTestSession } from './fixtures/session-sdk.mjs'
const { listInbox, emptyInbox, InboxCache } = await import('../src/controls/delivery-inbox.ts')

function fixture() {
  const session = createTestSession('lead', [], actualAgent('lead').session.header)
  session.append('subagent/catalog', { version: 3, childId: 'child', childCreatedAt: 1, mode: 'continuable', name: 'alpha', label: 'Original' })
  const state = emptyInbox(), cache = new InboxCache()
  const source = (overrides = {}) => ({ identity: 'lead:1', stamp: 'receiver', startSeq: 0, cache,
    end: session.seq, inheritedEventCount: 0, members: new Set(['child']),
    memberCreations: new Map([['child', 1]]), memberModes: new Map([['child', 'continuable']]),
    memberNames: new Map([['child', 'alpha']]), takeover: [{ from: 1, end: null }],
    readEvents: (from, end) => session.readEvents(from, end), ...overrides })
  const splice = (inserted, removedCount = 0, outcome) => session.append('agent/inbox/spliced', {
    target: 'next-step', start: 0, inserted, removedCount, ...(outcome && { outcome }) })
  const list = overrides => listInbox(state, source(overrides), { action: 'list' })
  const mail = sdk.createUserMessage({ source: { kind: 'agent-message', form: 'relay', senderSessionId: 'child' },
    content: [{ type: 'text', text: 'private body' }, { type: 'text', text: 'second line' }] })
  return { session, state, source, list, splice, mail }
}

test('an interrupted open step retains the original for review, not a confirmed delivery', async () => {
  const { splice, mail, session, list } = fixture()
  splice([mail])
  splice([], 1)
  session.append('step/start', { turn: 1, step: 1 })
  assert.deepEqual((await list()).items, [])
  session.append('step/end', { turn: 1, step: 1 })
  session.append('turn/end', { turn: 1, reason: { kind: 'interrupted' } })
  const page = await list()
  assert.equal(page.items.length, 1)
  assert.equal(page.items[0].delivery, 'uncertain')
  assert.equal(page.items[0].messageId, mail.id)
  assert.deepEqual(page.items[0].blocks, mail.content)
  assert.deepEqual(await list({ cache: undefined }), page)
  assert.deepEqual((await list({ takeover: [] })).items, [])
})

test('a committed short notice resolves only the claimed edit and never becomes a second original', async () => {
  const { splice, mail, session, list } = fixture()
  splice([mail])
  const edit = { ...mail, content: [{ type: 'text', text: 'amended' }] }
  const { seq } = splice([edit], 1, 'canceled')
  splice([], 1)
  session.append('step/start', { turn: 1, step: 1 })
  const notify = sdk.createUserMessage({ source: { kind: 'workflows-inbox', form: 'notice', formatVersion: 1,
    messageId: mail.id, seq, senderSessionId: 'child' }, content: [{ type: 'text', text: 'Inbox' }] })
  session.append('user/message', notify, { surfaceOp: 'append' })
  session.append('turn/end', { turn: 1, reason: { kind: 'interrupted' } })
  const page = await list()
  assert.equal(page.items.length, 1)
  const [row] = page.items
  assert.deepEqual([row.delivery, row.seq, row.messageId, row.blocks], ['notice', seq, mail.id, edit.content])
  assert.equal(page.coverage.gap, false)
  assert.deepEqual(await list({ cache: undefined }), page)
  assert.deepEqual((await list({ takeover: [{ from: seq, end: null }] })).items, [])
})

const { planHandoff } = await import('../src/controls/delivery-handoff.ts')

test('only a durable identical claim in the admitted batch becomes a short notice', async () => {
  const { mail, source, splice, session, state, list } = fixture()
  splice([mail])
  splice([], 1)
  const user = sdk.createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'Stop' }] })
  const plan = (durable, overrides) => planHandoff(source(overrides), state.entries, [mail], async () => durable)
  const batch = [user, mail]
  assert.deepEqual((await plan(false)).apply(batch), batch)
  assert.deepEqual((await plan(true, { takeover: [] })).apply(batch), batch)
  const proposal = await plan(true)
  assert.deepEqual(proposal.apply([user]), [user])
  assert.deepEqual(proposal.apply([{ ...mail }]), [mail])
  const [stop, notice] = proposal.apply(batch)
  assert.equal(stop, user)
  assert.equal(notice.source.kind, 'workflows-inbox')
  assert.notEqual(notice.id, mail.id)
  assert.equal(notice.source.messageId, mail.id)
  assert(!JSON.stringify(notice).includes(mail.content[0].text))
  assert.deepEqual((await list()).items, [])
  session.append('step/start', { turn: 1, step: 1 })
  session.append('user/message', notice, { surfaceOp: 'append' })
  assert.deepEqual((await list()).items[0].blocks, mail.content)
})

test('only unresolved interrupted mail gets a review prompt on the next admitted request', async () => {
  const { mail, source, splice, session, state, list } = fixture()
  splice([mail])
  splice([], 1)
  session.append('step/start', { turn: 1, step: 1 })
  session.append('turn/end', { turn: 1, reason: { kind: 'interrupted' } })
  const prepare = () => planHandoff(source(), state.entries, [], async () => true)
  const proposal = await prepare()
  assert.deepEqual(proposal.apply([]), [])
  const user = sdk.createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'Resume' }] })
  const [same, review] = proposal.apply([user])
  assert.equal(same, user)
  assert.equal(review?.source.form, 'review')
  assert.match(review.content[0].text, /uncertain/)
  assert(!JSON.stringify(review).includes(mail.content[0].text))
  session.append('user/message', review, { surfaceOp: 'append' })
  assert.deepEqual((await prepare()).apply([user]), [user])
  assert.equal((await list()).items.length, 1)
})

test('closing a workspace preserves the route of mail already queued, not later native mail', async () => {
  const { mail, source, splice, session, state, list } = fixture()
  splice([mail])
  const end = session.seq
  const cut = { closed: true, startSeq: end, intervals: [{ from: 1, end }], takeover: [{ from: 1, end }] }
  splice([], 1)
  const plan = await planHandoff(source(cut), state.entries, [mail], async () => true)
  const [notice] = plan.apply([mail])
  assert.equal(notice.source.form, 'notice')
  session.append('step/start', { turn: 1, step: 1 })
  session.append('user/message', notice, { surfaceOp: 'append' })
  const later = sdk.createUserMessage({ source: mail.source, content: mail.content })
  splice([later])
  splice([], 1)
  session.append('step/start', { turn: 1, step: 2 })
  session.append('user/message', later, { surfaceOp: 'append' })
  const page = await list(cut)
  assert.deepEqual(page.items.map(row => row.messageId), [mail.id])
  assert.equal(page.coverage.gap, false)
})


test('a pre-switch claim committed later still needs a separate read grant', async () => {
  const { mail, splice, session, list } = fixture()
  splice([mail])
  const startSeq = session.seq
  splice([], 1)
  session.append('step/start', { turn: 1, step: 1 })
  session.append('user/message', mail, { surfaceOp: 'append' })
  const ranges = [{ from: startSeq, end: null }]
  const page = await list({ startSeq, takeover: ranges, legacy: [] })
  assert.equal(page.items.length, 0)
  assert.equal(page.coverage.gap, false)
  assert.equal(page.coverage.phases.uncommitted, 0)
  assert.deepEqual((await list({ startSeq, takeover: ranges, legacy: ranges })).items[0].blocks, mail.content)
})


test('an ambiguous final batch or mutated claim stays native instead of promising the wrong body', async () => {
  const { mail, splice, source, state } = fixture()
  splice([mail])
  splice([], 1)
  const plan = await planHandoff(source(), state.entries, [mail], async () => true)
  assert.deepEqual(plan.apply([mail, { ...mail }]), [mail, mail])
  const changed = structuredClone(mail)
  changed.content[0].text = 'different'
  const mixed = await planHandoff(source(), state.entries, [mail, changed], async () => true)
  assert.deepEqual(mixed.apply([changed]), [changed])
})
