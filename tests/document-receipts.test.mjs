import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { caller, fixture, operator, policy as configured, sdk, signal } from './fixtures/runtime-host.mjs'
import { createTestSession } from './fixtures/session-sdk.mjs'
import { MemoryVersionedStorage } from '../lib/controls/versioned-storage.js'
import { documentRecommendation, parseDocumentReceiptState, adoptDocumentRecommendation } from '../lib/controls/document-receipts.js'

const instance = { ownerSessionId: 'owner', instrumentInstanceId: 'instance', controlWorkspaceId: 'workspace' }
const epoch = { epochId: 'enable', policyRevision: 1, scope: 'new-decisions', enabledAt: 10, expiresAt: 100,
  authorizedBy: { kind: 'user', principalId: 'operator', sessionId: null } }
const policy = { revision: 1, enabled: true, epoch }
const store = () => new MemoryVersionedStorage(parseDocumentReceiptState)
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex')
function input(revision, rows = [], configuration = 1) {
  const source = { workflowId: 'pilot', source: 'ask.md', revision, hash: hash(rows), status: 'current' }
  return { instance, actorSessionId: 'owner', policy, now: () => 20, userInput: { stamp: hash('initial'), current: () => true },
    view: { configuration, sources: [source], rows } }
}

test('only a current authorized source issues a stable challenge, not a selection', async () => {
  const db = store(), initial = input(4)
  const stale = input(4); stale.view.sources[0].status = 'stale'
  for (const inactive of [stale, { ...initial, policy: null }, { ...initial, now: () => 100 }]) {
    assert.deepEqual(await documentRecommendation(db, inactive), [])
    assert.equal(await db.read(), undefined)
  }
  const [token] = await documentRecommendation(db, initial)
  assert.match(token.challenge, /^[0-9a-f]{32}$/u)
  assert.deepEqual(token, { workflowId: 'pilot', challenge: token.challenge, policyEpochId: 'enable', policyRevision: 1 })
  const saved = await db.read()
  assert.deepEqual(await documentRecommendation(db, initial), [token])
  assert.deepEqual(await db.read(), saved)
})

function row(challenge, decisionId = 'Q') {
  return { decisionId, workflowId: 'pilot', source: 'ask.md', revision: 1, challenge, recommendedEligible: true,
    proposal: { hash: hash(['Should we ship?', 'A']) }, value: { question: 'Should we ship?', pending: true, status: 'proposed',
      addressee: { kind: 'user' }, options: [{ key: 'A', label: 'Yes' }, { key: 'B', label: 'No' }], recommendation: 'A' } }
}
async function setup(initial = input(4)) {
  const db = store(), [token] = await documentRecommendation(db, initial)
  const current = input(5, [row(token.challenge)])
  const request = { ...token, kind: 'decisions', action: 'adopt', operationId: 'select', optionKey: 'A', decisionId: 'Q', questionRevision: 1, documentRevision: 5 }
  const adopt = (i = current, cmd = request, recheck = async () => i) => adoptDocumentRecommendation(db, { ...i, recheck }, cmd)
  return { db, current, request, adopt }
}

test('explicit adoption survives reopening without copying the question or reexecuting after revocation', async () => {
  const { db, current, request, adopt } = await setup()
  await documentRecommendation(db, current)
  const result = await adopt()
  assert.equal(result.status, 'adopted')
  assert.equal(result.replayed, false)
  assert.equal(result.receipt.optionKey, 'A')
  const saved = await db.read()
  assert.doesNotMatch(JSON.stringify(saved), /Should we ship/)
  assert.doesNotMatch(JSON.stringify(result), /operator/)
  const reopened = new MemoryVersionedStorage(parseDocumentReceiptState, saved)
  assert.deepEqual(await adoptDocumentRecommendation(reopened, { ...current, policy: null, recheck: async () => current }, request), { ...result, replayed: true })
  assert.deepEqual(await reopened.read(), saved)
})

test('editing an old question to carry a fresh challenge never qualifies it', async () => {
  const { db, adopt } = await setup(input(4, [row('0'.repeat(32))]))
  const before = await db.read()
  await assert.rejects(adopt(), { code: 'revision-conflict' })
  assert.deepEqual(await db.read(), before)
})

test('missing issuance, forged challenge, skipped edition and other session cannot grant authority', async () => {
  const { current, request, adopt } = await setup()
  await assert.rejects(adoptDocumentRecommendation(store(), { ...current, recheck: async () => current }, request), { code: 'revision-conflict' })
  const challenge = '0'.repeat(32)
  await assert.rejects(adopt(input(5, [row(challenge)]), { ...request, challenge }), { code: 'revision-conflict' })
  await assert.rejects(adopt(input(6, current.view.rows), { ...request, documentRevision: 6 }), { code: 'revision-conflict' })
  await assert.rejects(adopt({ ...current, actorSessionId: 'child' }), { code: 'access-denied' })
  await assert.rejects(adopt({ ...current, actorSessionId: 'other', instance: { ...instance, ownerSessionId: 'other' } }), { code: 'association-conflict' })
})

test('prior answers, confirmation requirements, changed content and lost authority win the final check', async () => {
  const { db, current, request, adopt } = await setup()
  const before = await db.read()
  for (const mutate of [
    i => { i.view.sources[0].status = 'unavailable' },
    i => { i.view.configuration++ },
    i => { i.policy = null },
    i => { i.policy = { ...policy, enabled: false } },
    i => { i.policy = { ...policy, epoch: { ...epoch, epochId: 'new' } } },
    i => { i.now = () => 100 },
    (_, r) => { r.personalConfirmation = true },
    (_, r) => { r.recommendedEligible = false },
    (_, r) => { r.value.status = 'partial' },
    (_, r) => { r.value.status = 'resolved' },
    (_, r) => { r.proposal.hash = hash('new question') },
    (_, r) => { r.value.options[0].label = 'changed meaning' },
    (_, r) => { r.value.recommendation = 'B' },
  ]) {
    const next = input(5, [row(request.challenge)])
    mutate(next, next.view.rows[0])
    await assert.rejects(adopt(current, request, async () => next), { code: 'revision-conflict' }, String(mutate))
    assert.deepEqual(await db.read(), before)
  }
})

test('concurrent deliveries commit once, conflicting operations never overwrite the receipt', async () => {
  const { adopt, request, current, db } = await setup()
  const outcomes = await Promise.allSettled([adopt(), adopt()])
  assert.equal(outcomes.filter(o => o.status === 'fulfilled' && !o.value.replayed).length, 1)
  const before = await db.read()
  assert.equal((await adopt()).replayed, true)
  await assert.rejects(adopt(current, { ...request, optionKey: 'B' }), { code: 'operation-conflict' })
  await assert.rejects(adopt(current, { ...request, operationId: 'again' }), { code: 'revision-conflict' })
  assert.deepEqual(await db.read(), before)
})

async function liveProposal(t) {
  const f = await fixture(t, { initialPolicy: configured() })
  const root = f.agents.get('root')
  root.session = createTestSession(root.id, [], root.session.header)
  const current = await f.runtime.readOwnerDecisionPolicy(operator, root.id, signal())
  await f.runtime.saveOwnerDecisionPolicy(operator, root.id, { action: 'enable', operationId: 'enable',
    expectedRevision: 0, expectedScope: current.instance, durationMs: null }, signal())
  const source = { revision: 1, decisions: [] }
  f.ports.readDeliverySource = async () => ({ root: '/fixture', text: JSON.stringify(source) })
  const call = request => f.runtime.deliveryMap(caller(root.id), root.id, { kind: 'decisions', ...request }, signal())
  await f.runtime.deliveryMap(operator, root.id, { kind: 'decisions', action: 'map', operationId: 'map', expectedRevision: 0, mapping: { workflowId: 'pilot', source: 'questions.yaml' } }, signal())
  const [grant] = (await call({ action: 'prepare' })).recommendations
  assert.match(grant.challenge, /^[0-9a-f]{32}$/u)
  source.revision++
  source.decisions.push({ id: 'Q', questionRevision: 1, question: 'Which option?', context: 'Pick one.', impact: 'A costs less.', addressee: 'user',
    options: [{ key: 'A', label: 'Cheap' }, { key: 'B', label: 'Fast' }], recommendation: 'A',
    events: [{ kind: 'proposed', ref: 'p', challenge: grant.challenge }] })
  const adopt = () => call({ action: 'adopt', ...grant, operationId: 'select', decisionId: 'Q', questionRevision: 1, documentRevision: 2, optionKey: 'A' })
  const receipts = [...f.units].find(([name]) => name.startsWith('decision_receipts_'))[1]
  return { f, root, call, adopt, receipts }
}

const message = (kind = 'user') => sdk.createUserMessage({ source: { kind }, content: [{ type: 'text', text: 'private text' }] })
test('a native queued human input fences an unrecorded answer before the next model step', async t => {
  const { root, adopt, receipts } = await liveProposal(t)
  const before = await receipts.read()
  const input = message()
  root.session.append('agent/inbox/spliced', { target: 'next-step', start: 0, inserted: [input] })
  await assert.rejects(adopt(), { code: 'revision-conflict' })
  assert.deepEqual(await receipts.read(), before)
})

test('a direct prompt committed during the final document read prevents adoption, including after cold reopen', async t => {
  const { f, root, call, adopt, receipts } = await liveProposal(t)
  await call({ action: 'prepare' }) // the source was already seen with the original creation proof
  const read = f.ports.readDeliverySource, before = await receipts.read()
  let reads = 0
  f.ports.readDeliverySource = async (...args) => {
    const page = await read(...args)
    if (++reads === 2) root.session.append('user/message', message(), { surfaceOp: 'append' })
    return page
  }
  await assert.rejects(adopt(), { code: 'revision-conflict' })
  assert.equal(reads, 2)
  assert.deepEqual(await receipts.read(), before)
  root.session = createTestSession(root.id, await root.session.readEvents(), root.session.header)
  await f.reopen()
  await assert.rejects(adopt(), { code: 'revision-conflict' })
  await call({ action: 'prepare' })
  await assert.rejects(adopt(), { code: 'revision-conflict' })
  assert.deepEqual((await receipts.read()).receipts, [])
})

test('synthetic messages do not revoke a proposal; later human input cannot replay a new effect', async t => {
  const { f, root, adopt, receipts } = await liveProposal(t)
  const notice = message('workflows-controls')
  root.session.append('agent/inbox/spliced', { target: 'next-step', start: 0, inserted: [notice] })
  root.session.append('user/message', notice, { surfaceOp: 'append' })
  root.session = createTestSession(root.id, await root.session.readEvents(), root.session.header)
  await f.reopen()
  const adopted = await adopt()
  assert.equal(adopted.replayed, false)
  const saved = await receipts.read()
  assert.ok(!JSON.stringify(saved).includes(notice.id))
  const human = message()
  root.session.append('user/message', human, { surfaceOp: 'append' })
  assert.deepEqual(await adopt(), { ...adopted, replayed: true })
  assert.deepEqual(await receipts.read(), saved)
  assert.ok(!JSON.stringify(saved).includes(human.id))
})

test('missing native log evidence neither issues a grant nor permits a new receipt', async t => {
  const { root, call, adopt, receipts } = await liveProposal(t)
  const before = await receipts.read()
  root.session = { id: root.id, header: root.session.header, ownEvents: () => [] }
  assert.deepEqual((await call({ action: 'prepare' })).recommendations, [])
  await assert.rejects(adopt(), { code: 'revision-conflict' })
  assert.deepEqual(await receipts.read(), before)
})

test('a pending user input also blocks refreshing grants until the writer sees it', async t => {
  const { root, call, adopt } = await liveProposal(t)
  const input = message()
  root.session.append('agent/inbox/spliced', { target: 'next-turn', start: 0, inserted: [input] })
  root.inbox = { nextStep: [], nextTurn: [input] }
  assert.deepEqual((await call({ action: 'prepare' })).recommendations, [])
  root.inbox.nextTurn = []
  root.session.append('agent/inbox/spliced', { target: 'next-turn', start: 0, removedCount: 1, inserted: [] })
  root.session.append('user/message', input, { surfaceOp: 'append' })
  assert.equal((await call({ action: 'prepare' })).recommendations.length, 1)
  await assert.rejects(adopt(), { code: 'revision-conflict' })
})

const memberId = 'DEC-20261228-0001'
function collection(generation, rows = [], configuration = 1, collectionId = 'project') {
  const current = input(generation, rows, configuration)
  Object.assign(current.view.sources[0], { source: 'docs/decisions', collectionId })
  return current
}
function member(challenge, firstSeen = 5, decisionId = memberId) {
  return { ...row(challenge, decisionId), source: `docs/decisions/2026-12/${decisionId}.yaml`,
    firstSeen, documentRevision: 1, documentHash: hash(['file', decisionId, challenge]) }
}
async function proposedMember(db = store(), initial = collection(4)) {
  const [token] = await documentRecommendation(db, initial)
  const current = collection(5, [member(token.challenge)], initial.view.configuration, initial.view.sources[0].collectionId)
  const request = { ...token, kind: 'decisions', action: 'adopt', operationId: 'pick', optionKey: 'A',
    decisionId: memberId, questionRevision: 1, documentRevision: 1 }
  return { db, current, request }
}
test('collection adoption after mapped and cold reopen certifies the member file, not the observation generation', async () => {
  const { db, current, request } = await proposedMember()
  await documentRecommendation(db, current)
  const reopened = new MemoryVersionedStorage(parseDocumentReceiptState, structuredClone(await db.read()))
  const result = await adoptDocumentRecommendation(reopened, { ...current, recheck: async () => current }, request)
  assert.equal(result.status, 'adopted')
  assert.equal(result.replayed, false)
  assert.equal(result.receipt.documentRevision, 1)
  assert.equal(result.receipt.documentHash, current.view.rows[0].documentHash)
  assert.equal(result.receipt.proposalHash, current.view.rows[0].proposal.hash)
})

test('collection creation needs the next generation, first observation, first file and question, and trusted proposal', async () => {
  const { db, request } = await proposedMember()
  const before = await db.read()
  for (const [change, command = {}, generation = 5] of [
    [{ firstSeen: 2 }], // an old member, even when it was absent from the pending rows
    [{ firstSeen: undefined }],
    [{ firstSeen: 6 }, {}, 6],
    [{ documentRevision: 2 }, { documentRevision: 2 }],
    [{}, { documentRevision: 5 }],
    [{ revision: 2 }, { questionRevision: 2 }],
    [{ recommendedEligible: false }],
    [{ personalConfirmation: true }],
    [{ source: 'docs/decisions-other/2026-12/DEC-20261228-0001.yaml' }],
    [{ challenge: '0'.repeat(32) }, { challenge: '0'.repeat(32) }],
  ]) {
    const current = collection(generation, [{ ...member(request.challenge), ...change }])
    await assert.rejects(adoptDocumentRecommendation(db, { ...current, recheck: async () => current }, { ...request, ...command }),
      { code: 'revision-conflict' }, JSON.stringify([change, command, generation]))
    assert.deepEqual(await db.read(), before)
  }
})

test('collection challenge storage does not mirror ten thousand pending member identities', async () => {
  const db = store()
  const rows = Array.from({ length: 10_000 }, (_, i) => member(undefined, 1,
    `DEC-2026122${i % 2 + 7}-${String(1 + Math.floor(i / 2)).padStart(4, '0')}`))
  const [token] = await documentRecommendation(db, collection(4, rows))
  assert.match(token.challenge, /^[0-9a-f]{32}$/u)
  assert.ok(JSON.stringify(await db.read()).length < 1024)
})

test('collection adoption rechecks the exact member, binding and human input before committing', async () => {
  const { db, request, current } = await proposedMember()
  const before = await db.read()
  for (const change of [
    (i, r) => { r.documentHash = hash('replacement') },
    (i, r) => { r.source = `docs/decisions/${memberId}.yaml` },
    i => { i.view.sources[0].collectionId = 'other' },
    i => { i.view.configuration++ },
    i => { i.view.sources[0].hash = hash('different collection') },
    i => { i.view.rows = [] },
    i => { i.userInput.stamp = hash('human answer') },
    i => { i.userInput.current = () => false },
    i => { i.policy = null },
  ]) {
    const next = collection(5, [member(request.challenge)])
    change(next, next.view.rows[0])
    await assert.rejects(adoptDocumentRecommendation(db, { ...current, recheck: async () => next }, request), { code: 'revision-conflict' }, String(change))
    assert.deepEqual(await db.read(), before)
  }
})

test('collection receipt replay survives closure without a row but never creates an effect under a new binding', async () => {
  const { db, request, current } = await proposedMember()
  const result = await adoptDocumentRecommendation(db, { ...current, recheck: async () => current }, request)
  const before = await db.read()
  const reopened = new MemoryVersionedStorage(parseDocumentReceiptState, structuredClone(before))
  const replay = view => adoptDocumentRecommendation(reopened, { ...view, policy: null, recheck: async () => assert.fail('replayed a new effect') }, request)
  assert.deepEqual(await replay(collection(6)), { ...result, replayed: true })
  await assert.rejects(replay(collection(6, [], 1, 'other')), { code: 'revision-conflict' })
  await assert.rejects(replay(collection(6, [], 3)), { code: 'revision-conflict' })
  assert.deepEqual(await reopened.read(), before)
})

test('collection adoptions are distinct from a single document and from another collection with the same workflow and question IDs', async () => {
  const db = store(), [token] = await documentRecommendation(db, input(2))
  const single = input(3, [row(token.challenge, memberId)])
  await adoptDocumentRecommendation(db, { ...single, recheck: async () => single }, { ...token, kind: 'decisions', action: 'adopt',
    operationId: 'file', optionKey: 'A', decisionId: memberId, questionRevision: 1, documentRevision: 3 })
  for (const [configuration, collectionId] of [[3, 'project'], [5, 'another']]) {
    const { current, request } = await proposedMember(db, collection(4, [], configuration, collectionId))
    const result = await adoptDocumentRecommendation(db, { ...current, recheck: async () => current }, { ...request, operationId: collectionId })
    assert.equal(result.replayed, false)
  }
  assert.equal((await db.read()).receipts.length, 3)
})

test('a new workflow alias and challenge cannot adopt the same collection question twice', async () => {
  const { db, current, request } = await proposedMember()
  await adoptDocumentRecommendation(db, { ...current, recheck: async () => current }, request)
  const reopened = new MemoryVersionedStorage(parseDocumentReceiptState, structuredClone(await db.read()))
  const initial = collection(6, [], 3)
  initial.view.sources[0].workflowId = 'alias'
  const [token] = await documentRecommendation(reopened, initial)
  const before = await reopened.read()
  // Even a second apparent creation proof cannot undo a durable adoption.
  const next = collection(7, [{ ...member(token.challenge, 7), workflowId: 'alias' }], 3)
  next.view.sources[0].workflowId = 'alias'
  await assert.rejects(adoptDocumentRecommendation(reopened, { ...next, recheck: async () => next },
    { ...request, ...token, operationId: 'again' }), { code: 'revision-conflict' })
  assert.deepEqual(await reopened.read(), before)
})

test('a collection first discovered with a proposal cannot borrow a challenge or create one retroactively', async () => {
  const { current, request } = await proposedMember()
  const db = store()
  const adopt = () => adoptDocumentRecommendation(db, { ...current, recheck: async () => current }, request)
  assert.deepEqual(await documentRecommendation(db, { ...collection(4), policy: null }), [])
  assert.deepEqual(await documentRecommendation(db, { ...collection(4), userInput: null }), [])
  await assert.rejects(adopt(), { code: 'revision-conflict' })
  assert.equal(await db.read(), undefined)
  await documentRecommendation(db, current)
  const before = await db.read()
  await assert.rejects(adopt(), { code: 'revision-conflict' })
  assert.deepEqual(await db.read(), before)
})
