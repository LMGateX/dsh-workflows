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
  await call({ action: 'map', operationId: 'map', expectedRevision: 0, mapping: { workflowId: 'pilot', source: 'questions.yaml' } })
  const [grant] = (await call({ action: 'mapped' })).recommendations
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
  await call({ action: 'mapped' }) // the source was already seen with the original creation proof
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
  await call({ action: 'mapped' })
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
  assert.deepEqual((await call({ action: 'mapped' })).recommendations, [])
  await assert.rejects(adopt(), { code: 'revision-conflict' })
  assert.deepEqual(await receipts.read(), before)
})

test('a pending user input also blocks refreshing grants until the writer sees it', async t => {
  const { root, call, adopt } = await liveProposal(t)
  const input = message()
  root.session.append('agent/inbox/spliced', { target: 'next-turn', start: 0, inserted: [input] })
  root.inbox = { nextStep: [], nextTurn: [input] }
  assert.deepEqual((await call({ action: 'mapped' })).recommendations, [])
  root.inbox.nextTurn = []
  root.session.append('agent/inbox/spliced', { target: 'next-turn', start: 0, removedCount: 1, inserted: [] })
  root.session.append('user/message', input, { surfaceOp: 'append' })
  assert.equal((await call({ action: 'mapped' })).recommendations.length, 1)
  await assert.rejects(adopt(), { code: 'revision-conflict' })
})
