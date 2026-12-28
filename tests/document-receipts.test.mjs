import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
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
  return { instance, actorSessionId: 'owner', policy, now: () => 20, view: { configuration, sources: [source], rows } }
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
