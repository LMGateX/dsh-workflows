import assert from 'node:assert/strict'
import test from 'node:test'
import { openDecisionMap, mappedDecisionsPage } from '../lib/controls/decision-map.js'
import { MemoryVersionedStorage } from '../lib/controls/versioned-storage.js'

const mapping = { workflowId: 'flow', source: 'notes/review.md' }
const bind = (config = mapping, expectedRevision = 0) => ({ action: 'map', mapping: config, operationId: 'map-' + expectedRevision, expectedRevision })
const allow = async () => {}
function workspace(text, beforeRead = () => '/project') {
  const stores = new Map()
  const open = async (name, parse) => {
    if (!stores.has(name)) stores.set(name, new MemoryVersionedStorage(parse))
    return stores.get(name)
  }
  const files = new Map([[mapping.source, text]])
  const read = async (_, path) => {
    const root = beforeRead(path, files)
    if (!files.has(path)) throw new Error('unavailable')
    return { root, text: files.get(path) }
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

test('handoff cannot reinterpret an answered question through alternate selectors, even after unbinding', async () => {
  const decisions = [{ ...question, context: 'A different question?', events: [proposed, resolved] }]
  const { session } = workspace(JSON.stringify({ revision: 1, alternateRevision: 1, decisions, alternateRows: decisions }))
  const owner = await session()
  await owner.apply(bind(), allow)
  await owner.apply({ action: 'unmap', workflowId: 'flow', expectedRevision: 1, operationId: 'remove' }, allow)
  const recipient = await session('recipient')
  const next = { ...mapping, workflowId: 'another' }
  for (const override of [{ fields: { question: 'context', context: 'question' } }, { rows: 'alternateRows' }, { revision: 'alternateRevision' }]) {
    await assert.rejects(recipient.apply(bind({ ...next, ...override }), allow), { code: 'revision-conflict' })
    assert.equal(await (await session('recipient')).view(), undefined)
  }
  await recipient.apply(bind({ ...next, fields: { context: 'context', question: 'question' } }), allow)
  const [row] = (await (await session('recipient')).view()).rows
  assert.equal(row.workflowId, 'another')
  assert.equal(row.value.question, 'Which groups?')
  assert.equal(row.value.result.source.position, 'reply')
})

for (const change of ['text', 'root', 'access']) test(`changing ${change} during another source read cannot publish or advance the earlier question`, async () => {
  const other = { workflowId: 'second', source: 'second.md' }
  const original = data(1, question)
  let mutate = false, root = '/project'
  const { session, files } = workspace(original, (path, files) => {
    if (path === mapping.source) return root
    if (mutate) {
      mutate = false
      if (change === 'text') files.set(mapping.source, original)
      if (change === 'root') root = '/replacement'
      if (change === 'access') files.delete(mapping.source)
    }
    return '/project'
  })
  files.set(other.source, data(1, { ...question, id: 'other' }))
  const map = await session()
  await map.apply(bind(), allow)
  await map.apply(bind(other, 1), allow)
  files.set(mapping.source, data(2, { ...question, events: [proposed, resolved] }))
  mutate = true
  const view = await map.view()
  assert.equal(view.pending, null)
  assert.notEqual(view.sources[0].status, 'current')
  assert.equal(view.sources[0].hash, null)
  assert.deepEqual(view.rows.map(row => row.decisionId), ['other'])
  root = '/project'
  files.set(mapping.source, original)
  assert.equal((await (await session()).view()).pending, 2, 'the unconfirmed resolution was not committed as a watermark')
})

test('a single bound source still needs only one read per view', async () => {
  let reads = 0
  const { session } = workspace(data(1, question), () => { reads++; return '/project' })
  const map = await session()
  await map.apply(bind(), allow)
  const before = reads
  assert.equal((await map.view()).pending, 1)
  assert.equal(reads - before, 1)
})

const setMapping = { workflowId: 'project', source: 'docs/decisions', collection: { id: 'pilot', branch: 'main' } }
function collectionFixture() {
  const files = new Map(), stores = new Map(), changes = [], reads = []
  const open = async (key, parse) => {
    if (!stores.has(key)) stores.set(key, new MemoryVersionedStorage(parse))
    return stores.get(key)
  }
  const root = '/workspace'
  const directory = async (_instance, _mapping, _signal, previous) => {
    const token = String(changes.length)
    const list = previous === undefined ? { files: [...files.keys()] } : { changed: [...new Set(changes.slice(Number(previous)))] }
    return { root, identity: 'worktree', token, ...list, verify: async () => token === String(changes.length) }
  }
  const read = async (_instance, source) => {
    const relative = source.slice(setMapping.source.length + 1)
    reads.push(relative)
    if (!files.has(relative)) throw Error('missing')
    return { root, text: files.get(relative) }
  }
  const session = (name = 'main', dir = directory) => openDecisionMap(
    { ownerSessionId: name, instrumentInstanceId: 'i-' + name, controlWorkspaceId: 'workspace' }, open, read, new AbortController().signal, dir)
  const put = (day, extra = {}) => {
    const id = `DEC-${day.replaceAll("-", "")}-0001`, path = `${day.slice(0,7)}/${id}.yaml`, at = day + "T01:00:00Z"
    files.set(path, JSON.stringify({ schema: 1, id, createdAt: at, revision: 1, questionRevision: 1,
      addressee: 'user', question: 'Export?', events: [{ kind: 'proposed', ref: 'p', at }], ...extra }))
    changes.push(path)
    return path
  }
  return { put, files, reads, changes, stores, session, directory }
}

test('one directory binding discovers new months and retains open questions from prior months', async () => {
  const f = collectionFixture(), map = await f.session()
  const path = f.put('2026-12-28')
  await map.apply(bind(setMapping), allow)
  f.put('2027-01-02')
  const view = await map.view()
  assert.equal(view.pending, 2)
  assert.equal(view.sources[0].collectionId, 'pilot')
  assert.equal(view.rows.find(r => r.source === setMapping.source + "/" + path).documentRevision, 1)
  assert.equal(view.configuration, 1)
})

test('a closed file cannot disappear or lose its prefix on cold handoff and a failed read consumes no file revision', async () => {
  const f = collectionFixture(), map = await f.session()
  const date = '2026-12-15', path = f.put(date)
  await map.apply(bind(setMapping), allow)
  const data = JSON.parse(f.files.get(path))
  const answer = { kind: 'resolved', target: 'p', sourceRef: 'r', answer: 'Yes', at: '2027-02-01T11:00:00Z' }
  f.put(date, { revision: 2, events: [...data.events, answer] })
  assert.equal((await map.view()).pending, 0)
  await map.apply({ action: 'unmap', workflowId: 'project', operationId: 'detach', expectedRevision: 1 }, allow)
  const other = await f.session('handoff')
  f.files.delete(path)
  await assert.rejects(other.apply(bind(setMapping), allow))
  f.put(date, { revision: 3 })
  await assert.rejects(other.apply(bind(setMapping), allow))
  const reopen = {kind:'reopened',target:'p',sourceRef:'r2', ref:'p2', at:'2027-02-03T11:00:00Z'}
  f.put(date, { revision: 3, events: [...data.events, answer, reopen] })
  await other.apply(bind(setMapping), allow)
  const view = await other.view()
  assert.equal(view.pending, 1)
  assert.equal(view.rows[0].documentRevision, 3)
  assert.equal(view.rows[0].firstSeen, 1)
  assert.equal(view.rows[0].proposal.ref, 'p2')
  f.files.set(path, f.files.get(path) + " ")
  assert.equal((await other.view(true)).pending, null)
})

test('moving a collection requires an explicit detached handoff of exactly the same questions and answers', async () => {
  const f = collectionFixture(), map = await f.session()
  const date = '2026-12-01', file = f.put(date), original = f.files.get(file)
  await map.apply(bind(setMapping), allow)
  const moved = { ...setMapping, source: 'work/decisions', collection: { id: 'pilot', branch: 'new-lead' } }
  const load = async (instance, path) => {
    const text = f.files.get(path.slice(moved.source.length + 1))
    if (!text) throw Error('missing')
    return {root:'/workspace', text}
  }
  const open = () => openDecisionMap({ownerSessionId:'new',instrumentInstanceId:'new-instance',controlWorkspaceId:'workspace'},
    async key => f.stores.get(key), load, new AbortController().signal, async (...args) => ({
      ...await f.directory(...args), identity:'new-directory' }))
  const other = await open()
  const move = { ...bind(moved), handoff: { source: setMapping.source, revision: 1 } }
  await assert.rejects(other.apply(move, allow))
  await map.apply({ action:'unmap',workflowId:'project',operationId:'detach',expectedRevision:1 }, allow)
  const next = await open()
  await assert.rejects(next.apply(bind(moved), allow))
  f.put(date, {revision:2,topics:['not the same bytes']})
  await assert.rejects(next.apply(move, allow))
  f.files.set(file, original)
  await next.apply(move, allow)
  const view = await next.view()
  assert.equal(view.rows[0].firstSeen, 1)
  assert.equal(view.sources[0].source, 'work/decisions')
  const again = await f.session()
  await assert.rejects(again.apply(bind({...setMapping,collection:{id:'alias',branch:'main'}},2), allow))
  f.files.delete(file)
  assert.equal((await next.view(true)).pending, null)
})

test('a monthly source and its flat child cannot count the same original twice, even after detaching', async () => {
  const f = collectionFixture(), map = await f.session()
  const path = f.put('2026-12-10')
  await map.apply(bind(setMapping), allow)
  const sub = {workflowId:'alias', source:'docs/decisions/2026-12', collection:{ id:'other', branch:'main', layout:'flat' }}
  const next = await openDecisionMap({ownerSessionId:"main",instrumentInstanceId:"i-main",controlWorkspaceId:"workspace"},
    async key => f.stores.get(key), async () => ({root:"/workspace",text:f.files.get(path)}), new AbortController().signal,
    async () => ({root:'/workspace',identity:'child',token:'1',files:[path.split('/')[1]],verify:async()=>true}))
  await assert.rejects(next.apply(bind(sub, 1), allow))
  assert.equal((await map.view()).pending, 1)
  await map.apply({action:'unmap',workflowId:'project',operationId:'detach',expectedRevision:1}, allow)
  await assert.rejects((await f.session('new', async () => ({root:'/workspace',identity:'child',token:'1',
    files:[],verify:async()=>true}))).apply(bind(sub), allow))
})

test('nine active readers retain separate hot indices; scope disposal drops only its own cache', async () => {
  const f = collectionFixture(), lifetimes = new Map(), calls = []
  f.put('2026-12-08')
  const reader = async (instance, mapping, s, token) => {
    const key = instance.ownerSessionId
    if (!lifetimes.has(key)) lifetimes.set(key, new AbortController())
    calls.push({ key, token })
    return { ...await f.directory(instance, mapping, s, token), lifetime: lifetimes.get(key).signal }
  }
  const readers = Array.from({length:9},(_,i) => 'lead-' + i)
  for (const name of readers) await (await f.session(name, reader)).apply(bind(setMapping), allow)
  calls.length = 0
  for (const name of readers) assert.equal((await (await f.session(name, reader)).view()).pending, 1)
  assert.equal(calls.filter(c => !c.token).length, 0, 'no cold read on the ninth active principal')
  lifetimes.get(readers[0]).abort()
  lifetimes.delete(readers[0])
  calls.length = 0
  for (const name of readers) assert.equal((await (await f.session(name, reader)).view()).pending, 1)
  assert.deepEqual(calls.filter(c => !c.token).map(c => c.key), [readers[0]])
})

test('one edited member costs one body per warm reader, without trusting a peer’s view or stale local bytes', async () => {
  const f = collectionFixture()
  const first = f.put('2026-12-03'), original = f.files.get(first)
  f.put('2026-12-04')
  const names = ['a','b','c']
  for (const name of names) await (await f.session(name)).apply(bind(setMapping), allow)
  const update = JSON.parse(original)
  update.revision++
  update.events.push({kind:'partial', at:'2027-01-03T00:00:00Z', target:'p',sourceRef:'e1',answer:'A',remaining:'B?'})
  f.files.set(first, JSON.stringify(update)); f.changes.push(first)
  for (const name of names.slice(0,2)) {
    f.reads.length = 0
    const view = await (await f.session(name)).view()
    assert.deepEqual(f.reads, [first])
    assert.equal(view.pending, 2)
    assert.equal(view.rows[0].value.result.excluded, 'B?')
    assert.equal(view.rows[0].firstSeen, 1)
  }
  f.files.set(first, original); f.changes.push(first)
  assert.equal((await (await f.session('c')).view()).pending, null, 'cannot accept cached data predating the committed edit')
  f.files.set(first, JSON.stringify(update)); f.changes.push(first)
  assert.equal((await (await f.session('c')).view()).pending, 2)
})
