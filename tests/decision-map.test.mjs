import assert from 'node:assert/strict'
import test from 'node:test'
import { openDecisionMap, mappedDecisionsPage } from '../lib/controls/decision-map.js'
import { MemoryVersionedStorage } from '../lib/controls/versioned-storage.js'

const mapping = { workflowId: 'flow', source: 'notes/review.md' }
const bind = (config = mapping, expectedRevision = 0) => ({ action: 'map', mapping: config, operationId: 'map-' + expectedRevision, expectedRevision })
const allow = async () => {}
function workspace(text) {
  const stores = new Map()
  const open = async (name, parse) => {
    if (!stores.has(name)) stores.set(name, new MemoryVersionedStorage(parse))
    return stores.get(name)
  }
  const files = new Map([[mapping.source, text]])
  const read = async (_, path) => {
    if (!files.has(path)) throw new Error('unavailable')
    return { root: '/project', text: files.get(path) }
  }
  const session = (name = 'main', signal = new AbortController().signal) => openDecisionMap(
    { ownerSessionId: name, instrumentInstanceId: 'i-' + name, controlWorkspaceId: 'workspace' }, open, read, signal)
  return { session, files, stores }
}

test('one partly answered question keeps the remaining scope and document evidence, never a user credential', async () => {
  const { session } = workspace(`revision: 12
decisions:
  - id: Q-7
    questionRevision: 1
    addressee: user
    question: 首批向哪些试点组开放报表导出？
    context: 甲组已备妥操作说明，乙组还在培训。
    options: [{key: A, label: 仅甲组}, {key: B, label: 甲组和乙组}]
    recommendation: A
    impact: 先开甲组可减少误操作；同时开放能更早收集乙组反馈。
    events:
      - {kind: proposed, ref: p1}
      - {kind: partial, target: p1, sourceRef: reply-17, answer: 甲组可以，乙组待定, remaining: 是否同时开放乙组？}`)
  await (await session()).apply(bind(), allow)
  const view = await (await session()).view()
  assert.equal(view.pending, 1)
  assert.equal(view.rows.length, 1)
  const [row] = view.rows
  assert.equal(row.value.status, 'partial')
  assert.equal(row.value.pending, true)
  assert.equal(row.recommendedEligible, false)
  assert.deepEqual(row.value.result, { answer: '甲组可以，乙组待定', source: { kind: 'document', position: 'reply-17' }, excluded: '是否同时开放乙组？' })
})

const challenge = '0a'.repeat(16)
const proposed = { kind: 'proposed', ref: 'p1', challenge }
const resolved = { kind: 'resolved', target: 'p1', sourceRef: 'reply', answer: 'Both groups', selectedOptionKey: 'B' }
const question = { id: 'Q', questionRevision: 1, question: 'Which groups?', addressee: 'user', events: [proposed],
  recommendation: 'A', options: [{ key: 'A', label: 'First' }, { key: 'B', label: 'Both' }] }
const data = (revision, ...decisions) => JSON.stringify({ revision, decisions })

test('resolution, reopening and withdrawal remain separate, append-only observations of the original question', async () => {
  const { session, files } = workspace(data(1, question))
  const map = await session()
  await map.apply(bind(), allow)
  const initial = (await map.view()).rows[0]
  assert.equal(initial.challenge, challenge)
  assert.equal(initial.recommendedEligible, true)
  const events = [proposed, resolved]
  files.set(mapping.source, data(2, { ...question, events }))
  const answered = await map.view()
  assert.equal(answered.pending, 0)
  assert.equal(answered.rows[0].value.result.selectedOptionKey, 'B')
  events.push({ kind: 'reopened', target: 'p1', sourceRef: 'correction', ref: 'p2' })
  files.set(mapping.source, data(3, { ...question, events }))
  const again = await map.view()
  assert.equal(again.pending, 1)
  assert.equal(again.rows[0].recommendedEligible, false)
  assert.equal(again.rows[0].value.result, undefined)
  events.push({ kind: 'withdrawn', target: 'p2', sourceRef: 'withdrawal' })
  files.set(mapping.source, data(4, { ...question, events }))
  const withdrawn = await map.view()
  assert.equal(withdrawn.pending, 0)
  assert.equal(withdrawn.rows[0].value.status, 'withdrawn')
  assert.equal(withdrawn.rows[0].value.result, undefined)
})


test('new rows and revised questions retain earlier evidence across unbind and explicit handoff', async () => {
  const old = { ...question, events: [proposed, resolved] }
  const { session, files } = workspace(data(1, old))
  const map = await session()
  await map.apply(bind(), allow)
  const revised = { ...question, question: 'Next groups?', questionRevision: 2, history: [old], events: [{ kind: 'proposed', ref: 'next' }] }
  const added = { ...question, id: 'Q2' }
  files.set(mapping.source, data(2, revised, added))
  assert.equal((await map.view()).pending, 2)
  for (const bad of [data(1, old), data(2, revised), data(3, revised), data(3, { ...revised, question: 'Changed?' }, added),
    data(3, { ...revised, history: [question] }, added), data(3, { ...revised, events: [...revised.events, resolved] }, added)]) {
    files.set(mapping.source, bad)
    const view = await (await session()).view()
    assert.equal(view.pending, null)
    assert.deepEqual(view.rows, [])
  }
  await map.apply({ action: 'unmap', workflowId: 'flow', expectedRevision: 1, operationId: 'remove' }, allow)
  const next = await session('recipient')
  assert.equal(await next.view(), undefined)
  files.set(mapping.source, data(1, old))
  await assert.rejects(next.apply(bind(), allow), { code: 'revision-conflict' })
  files.set(mapping.source, data(2, revised, added))
  await next.apply(bind(), allow)
  assert.equal((await next.view()).pending, 2)
  assert.equal(await (await session()).view(), undefined)
})


test('literal selectors, bounded health pages and unknown totals stay independent from decision details', async () => {
  const { session, files } = workspace('## 审阅\n```yaml\nrev: 1\nissues:\n  - {uid: X, questionRevision: 1, addressee: user, question: why, events: [{kind: proposed, ref: p1}]}\n```')
  const map = await session()
  await map.apply(bind({ ...mapping, section: '审阅', rows: 'issues', revision: 'rev', fields: { id: 'uid' } }), allow)
  for (let n = 1; n <= 4; n++) {
    const source = `issues/${n}.yaml`
    files.set(source, data(1, { ...question, personalConfirmation: true }))
    await map.apply(bind({ workflowId: 'f' + n, source }, n), allow)
  }
  const view = await map.view()
  assert.equal(view.pending, 5)
  assert.equal(view.rows[0].decisionId, 'X')
  assert.equal(view.rows[1].recommendedEligible, false)
  const first = mappedDecisionsPage(view, map.configuration, { action: 'mapped' })
  assert.deepEqual(Object.keys(first).sort(), ['configuration', 'next', 'sources', 'version'])
  const { kind, ...next } = first.next
  assert.equal(kind, 'decisions')
  assert.equal(mappedDecisionsPage(await map.view(), map.configuration, next).sources.length, 1)
  files.delete(mapping.source)
  const missing = await map.view()
  assert.equal(missing.pending, null)
  assert.equal(missing.rows.length, 4)
  assert.throws(() => mappedDecisionsPage(missing, map.configuration, next), { code: 'revision-conflict' })
})

test('invalid documents and revoked authority leave no binding or copied business data', async () => {
  const { session, stores, files } = workspace('')
  const map = await session()
  for (const text of ['revision: 1\nrevision: 2\ndecisions: []', 'revision: 1\ndecisions: &anchor []',
    data(1, question, question), data(1, { ...question, approvedBy: 'user' }), data(1, { ...question, recommendation: 'C' }),
    ...[{ ...resolved, sourceRef: undefined }, { ...resolved, kind: 'cancelled' }, { ...resolved, selectedOptionKey: 'C' }]
      .map(event => data(1, { ...question, events: [proposed, event] }))]) {
    files.set(mapping.source, text)
    await assert.rejects(map.apply(bind(), allow), { code: 'invalid-input' })
  }
  files.set(mapping.source, data(1, question))
  let authorized = true
  await assert.rejects(map.apply(bind(), async () => {
    if (!authorized) throw new Error('revoked')
    authorized = false
  }), /revoked/)
  assert.equal(await (await session()).view(), undefined)
  await map.apply(bind(), allow)
  assert.equal((await map.apply(bind(), allow)).replayed, true)
  assert.doesNotMatch(JSON.stringify(await [...stores.values()][0].read()), /Which groups|0a0a0a0a0a0a0a0a/)
})

test('an already open reader cannot show a mapping after another handle unbinds it', async () => {
  const { session } = workspace(data(1, question))
  const map = await session()
  await map.apply(bind(), allow)
  const old = await session()
  await map.apply({ action: 'unmap', workflowId: 'flow', expectedRevision: 1, operationId: 'remove' }, allow)
  await assert.rejects(old.view(), { code: 'revision-conflict' })
})
