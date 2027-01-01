import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bindTasks, fixture, caller, operator, signal, policy, actualAgent } from './fixtures/runtime-host.mjs'

const matter = (id = 'D', question = 'Private matter body') => ({
  id, questionRevision: 1, addressee: 'user', question, context: 'Choose the rollout scope',
  options: [{ key: 'A', label: 'Pilot' }, { key: 'B', label: 'Everyone' }],
  impact: 'Pilot limits risk, full rollout is faster', recommendation: 'A', events: [{ kind: 'proposed', ref: 'p1' }],
})
async function bindQuestions(f, decisions = [matter()]) {
  const document = { revision: 1, decisions }
  const ports = f.ports ?? f.mounted.ports
  ports.readDeliverySource = async () => ({ root: '/fixture', text: ['## decisions', '```yaml', JSON.stringify(document), '```'].join('\n') })
  await f.runtime.deliveryMap(operator, 'root', { action: 'map', kind: 'decisions', operationId: 'bind', expectedRevision: 0,
    mapping: { workflowId: 'flow', source: 'decisions.md', section: 'decisions' } }, signal())
  return document
}

const request = (f, command, id = 'root') => f.runtime.deliveryMap(caller(id), id, { kind: 'decisions', ...command }, signal())
const manage = (f, command) => f.runtime.deliveryMap(operator, 'root', { kind: 'decisions', ...command }, signal())
const offers = async f => (await request(f, { action: 'prepare' })).recommendations
const observed = async f => (await f.runtime.readObservedSession(operator, 'root', signal())).records
async function enabledRuntime(t, durationMs = 10000, questions = []) {
  let clock = 1000
  const f = await fixture(t, { initialPolicy: policy(), now: () => clock })
  f.setClock = value => { clock = value }
  f.instance = (await f.runtime.readOwnerDecisionPolicy(operator, 'root', signal())).instance
  f.enable = { operationId: 'open', expectedRevision: 0, expectedScope: f.instance, action: 'enable', durationMs }
  const result = await f.runtime.saveOwnerDecisionPolicy(operator, 'root', f.enable, signal())
  assert.equal(result.snapshot.effective.status, 'active')
  assert.equal(result.snapshot.saved.epoch.expiresAt, durationMs === null ? null : 1000 + durationMs)
  f.document = await bindQuestions(f, questions)
  return f
}
async function candidateQuestion(f, fields = {}) {
  const grants = await offers(f)
  assert.equal(grants.length, 1)
  const [grant] = grants
  assert.equal(grant.workflowId, 'flow')
  assert.match(grant.challenge, /^[0-9a-f]{32}$/)
  assert.equal(grant.policyRevision, 1)
  f.document.revision++
  f.document.decisions.push({ ...matter(), events: [{ kind: 'proposed', ref: 'p1', challenge: grant.challenge }], ...fields })
  return { action: 'adopt', operationId: 'adopt-D', ...grant, decisionId: 'D', optionKey: 'A', questionRevision: 1, documentRevision: 2 }
}
const conflict = { code: 'revision-conflict' }

test('only a real operator on the ordinary owner can enable; child lookup, replay and disable stay available', async t => {
  const f = await fixture(t, { initialPolicy: policy(), now: () => 1000 })
  f.agents.set('later', actualAgent('later'))
  const before = await f.controlsStorage.read()
  await assert.rejects(f.runtime.readOwnerDecisionPolicy(operator, 'later', signal()), e => e.code === 'unknown-session')
  assert.deepEqual(await f.controlsStorage.read(), before)
  await f.runtime.created(caller('root'), signal(), f.agents.get('root'))
  const initial = await f.runtime.readOwnerDecisionPolicy(operator, 'old-child', signal())
  assert.equal(initial.instance.ownerSessionId, 'root')
  const fork = actualAgent('ordinary-fork', { parent: 'root' })
  f.agents.set(fork.id, fork); await f.runtime.created(caller(fork.id), signal(), fork)
  const independent = await f.runtime.readOwnerDecisionPolicy(operator, fork.id, signal())
  assert.equal(independent.instance.ownerSessionId, fork.id)
  assert.notEqual(independent.instance.instrumentInstanceId, initial.instance.instrumentInstanceId)
  assert.equal(independent.revision, 0); assert.equal(independent.saved.enabled, false)
  const request = { operationId: 'open', expectedRevision: 0, expectedScope: initial.instance, action: 'enable', durationMs: 100 }
  await f.grants.compareAndSwap(0, { schemaVersion: 1, revision: 1, grants: [{ sessionId: 'root', enabled: true }] })
  await assert.rejects(f.runtime.readOwnerDecisionPolicy(caller('root'), 'root', signal()), e => e.code === 'access-denied')
  await assert.rejects(f.runtime.saveOwnerDecisionPolicy(caller('root'), 'root', request, signal()), e => e.code === 'access-denied')
  await assert.rejects(f.runtime.saveOwnerDecisionPolicy({ ...operator, sessionId: 'root' }, 'root', request, signal()), e => e.code === 'access-denied')
  await assert.rejects(f.runtime.saveOwnerDecisionPolicy(operator, 'old-child', request, signal()), { code: 'access-denied' })
  assert.equal((await f.runtime.readOwnerDecisionPolicy(operator, 'root', signal())).revision, 0)
  const saved = await f.runtime.saveOwnerDecisionPolicy(operator, 'root', request, signal())
  assert.equal(saved.snapshot.effective.status, 'active')
  assert.equal((await f.runtime.readOwnerDecisionPolicy(operator, 'root', signal())).revision, 1)
  await f.save({ ...policy(), extensionEnabled: false })
  const replay = await f.runtime.saveOwnerDecisionPolicy(operator, 'root', request, signal())
  assert.equal(replay.replayed, true)
  assert.equal(replay.appliedRevision, 1)
  assert.equal(replay.snapshot.effective.status, 'feature-disabled')
  await assert.rejects(f.runtime.saveOwnerDecisionPolicy(operator, 'root', { ...request, operationId: 'new-enable', expectedRevision: 1 }, signal()), e => e.code === 'feature-disabled')
  const disabled = await f.runtime.saveOwnerDecisionPolicy(operator, 'old-child', { operationId: 'close', expectedRevision: 1, expectedScope: initial.instance, action: 'disable' }, signal())
  assert.equal(disabled.snapshot.saved.enabled, false)
  await assert.rejects(f.runtime.saveOwnerDecisionPolicy(operator, 'root', { operationId: 'stale', expectedRevision: 1, expectedScope: initial.instance, action: 'disable' }, signal()), e => e.code === 'revision-conflict')
  await assert.rejects(f.runtime.saveOwnerDecisionPolicy(operator, 'root', { operationId: 'wrong-scope', expectedRevision: 2, expectedScope: { ...initial.instance, ownerSessionId: 'other' }, action: 'disable' }, signal()), e => e.code === 'association-conflict')
  await f.reopen()
  const reopened = await f.runtime.readOwnerDecisionPolicy(operator, 'root', signal())
  assert.equal(reopened.revision, 2)
  assert.equal(reopened.saved.enabled, false)
  assert.equal(reopened.saved.epoch.authorizedBy.principalId, operator.principalId)
})

test('only a verified receipt adopts the exact option; replay after reopen cannot manufacture an answer', async t => {
  const f = await enabledRuntime(t), command = await candidateQuestion(f)
  const before = await observed(f)
  assert.equal(before.decisions[0].value.pending, true)
  const differentChallenge = (command.challenge.startsWith('0') ? '1' : '0') + command.challenge.slice(1)
  for (const mutation of [{ optionKey: 'B' }, { questionRevision: 2 }, { documentRevision: 3 }, { policyRevision: 2 },
    { challenge: differentChallenge }, { decisionId: 'missing' }]) await assert.rejects(request(f, { ...command, ...mutation }), conflict)
  const result = await request(f, command)
  assert.equal(result.status, 'adopted')
  assert.equal(result.replayed, false)
  const { documentHash, proposalHash, ...receipt } = result.receipt
  assert.match(documentHash, /^[a-f0-9]{64}$/)
  assert.match(proposalHash, /^[a-f0-9]{64}$/)
  const { action, challenge, ...expected } = command
  assert.deepEqual(receipt, { ...expected, adoptedAt: 1000 })
  await assert.rejects(request(f, { ...command, optionKey: 'B' }), { code: 'operation-conflict' })
  await assert.rejects(request(f, { ...command, operationId: 'duplicate' }), conflict)
  await f.reopen()
  assert.deepEqual(await request(f, command), { ...result, replayed: true })
  const after = await observed(f)
  assert.equal(after.businessRevision, before.businessRevision)
  assert.equal(after.decisions[0].value.result, undefined)
  assert.equal(after.decisions[0].value.pending, true, 'only the writer can close the question in the source')
  assert.deepEqual(after.decisions[0].history, [])
})

test('receipt storage retains operator, actor and exact policy but no copy of question or options', async t => {
  const f = await enabledRuntime(t), command = await candidateQuestion(f)
  const result = await request(f, command)
  const store = [...f.units].find(([name]) => name.startsWith('decision_receipts_'))[1]
  const state = await store.read()
  assert.equal(state.receipts.length, 1)
  const [row] = state.receipts
  assert.equal(row.actorSessionId, 'root')
  assert.equal(row.policy.authorizedBy.principalId, operator.principalId)
  assert.deepEqual(row.command, { ...command, kind: 'decisions' })
  assert.equal(row.proposalHash, result.receipt.proposalHash)
  assert.equal(row.documentHash, result.receipt.documentHash)
  assert.doesNotMatch(JSON.stringify(state), /Private matter body|Everyone|Pilot/)
  await f.reopen()
  await assert.rejects(manage(f, command), { code: 'access-denied' })
  const model = await f.runtime.preStep(caller('root'), signal(), [], '1:1')
  assert.doesNotMatch(JSON.stringify(model), /Private matter body|policySelection|challenge|proposalHash/)
  assert.deepEqual(await store.read(), state)
})

test('persistent policy can authorize at a later server time without a synthetic expiry', async t => {
  const f = await enabledRuntime(t, null), command = await candidateQuestion(f)
  f.setClock(Number.MAX_SAFE_INTEGER)
  const adopted = await request(f, command)
  assert.equal(adopted.status, 'adopted')
  assert.equal(adopted.receipt.adoptedAt, Number.MAX_SAFE_INTEGER)
  assert.equal((await f.read()).ownerDecisionPolicy.status, 'active')
})

test('expiry removes creation proof before projection TTL without exposing policy or clock churn in prompts', async t => {
  const f = await enabledRuntime(t, 10), command = await candidateQuestion(f)
  const first = await f.runtime.preStep(caller('root'), signal(), [], '1:1')
  assert.doesNotMatch(JSON.stringify(first), /Private matter body|challenge|ownerDecisionPolicy|expiresAt/)
  const current = await offers(f)
  f.setClock(1001)
  assert.deepEqual(await offers(f), current)
  assert.deepEqual(await f.runtime.preStep(caller('root'), signal(), first, '1:2'), [])
  f.setClock(1010)
  assert.equal((await f.read()).ownerDecisionPolicy.status, 'expired')
  assert.deepEqual(await offers(f), [])
  await assert.rejects(request(f, command), conflict)
  const replay = await f.runtime.saveOwnerDecisionPolicy(operator, 'root', f.enable, signal())
  assert.equal(replay.replayed, true)
  assert.equal(replay.operation.expiresAt, 1010)
  assert.equal(replay.snapshot.effective.status, 'expired')
})

test('expiry across an awaited source lookup fences an otherwise valid adoption', async t => {
  const f = await enabledRuntime(t, 10), command = await candidateQuestion(f)
  const read = f.ports.readDeliverySource
  let reads = 0
  f.ports.readDeliverySource = async (...args) => { const value = await read(...args); if (++reads === 2) f.setClock(1010); return value }
  await assert.rejects(request(f, command), conflict)
  assert.ok(reads >= 2)
  assert.equal((await observed(f)).decisions[0].value.pending, true)
})

test('existing questions, skipped revisions and personal confirmation cannot acquire a grant', async t => {
  const f = await enabledRuntime(t, 10000, [matter('old')])
  const command = await candidateQuestion(f, { personalConfirmation: true })
  await assert.rejects(request(f, { ...command, decisionId: 'old' }), conflict)
  await assert.rejects(request(f, command), conflict)
  const [grant] = await offers(f)
  f.document.revision += 2
  f.document.decisions.push({ ...matter('later'), events: [{ kind: 'proposed', ref: 'late', challenge: grant.challenge }] })
  await assert.rejects(request(f, { ...command, ...grant, decisionId: 'later', documentRevision: 4 }), conflict)
  assert.equal((await observed(f)).decisions.length, 3)
})

for (const kind of ['partial', 'resolved']) test(`a ${kind} human answer fences a prior recommendation even after refreshing the document revision`, async t => {
  const f = await enabledRuntime(t), command = await candidateQuestion(f)
  await observed(f)
  const answer = { kind, target: 'p1', sourceRef: 'reply-17', answer: 'Everyone, subject to review',
    ...(kind === 'partial' ? { remaining: 'When?' } : { selectedOptionKey: 'B' }) }
  f.document.decisions[0].events.push(answer)
  f.document.revision++
  await assert.rejects(request(f, command), conflict)
  await assert.rejects(request(f, { ...command, operationId: 'refresh', documentRevision: 3 }), conflict)
  const [row] = (await observed(f)).decisions
  assert.equal(row.value.pending, kind === 'partial')
  assert.equal(row.value.result.answer, answer.answer)
  assert.deepEqual(row.value.result.source, { kind: 'document', position: 'reply-17' })
  assert.equal(row.value.result.selectedOptionKey, answer.selectedOptionKey)
  assert.equal(row.policySelection, undefined)
})

test('a real answer arriving between source reads prevents a stale receipt from being committed', async t => {
  const f = await enabledRuntime(t), command = await candidateQuestion(f)
  const read = f.ports.readDeliverySource
  let changed = false
  f.ports.readDeliverySource = async (...args) => {
    const cut = await read(...args)
    if (!changed) {
      changed = true
      f.document.revision++
      f.document.decisions[0].events.push({ kind: 'resolved', target: 'p1', sourceRef: 'reply-18', answer: 'Everyone', selectedOptionKey: 'B' })
    }
    return cut
  }
  await assert.rejects(request(f, command), conflict)
  const [row] = (await observed(f)).decisions
  assert.equal(row.documentRevision, 3)
  assert.equal(row.value.result.selectedOptionKey, 'B')
  assert.equal(row.value.result.source.position, 'reply-18')
  const store = [...f.units].find(([name]) => name.startsWith('decision_receipts_'))[1]
  assert.deepEqual((await store.read()).receipts, [])
})

test('policy read failure preserves the question but never lends cached active authorization', async t => {
  const f = await enabledRuntime(t), command = await candidateQuestion(f)
  const policyModule = await import('../src/controls/owner-decision-policy.ts')
  const store = await f.ports.openUnitStorage(policyModule.ownerDecisionPolicyTableName(f.instance.instrumentInstanceId), policyModule.parseOwnerDecisionPolicyDocument)
  const read = store.read.bind(store)
  store.read = async () => { throw new Error('injected optional policy source failure') }
  await assert.rejects(request(f, command), conflict)
  const failed = await f.runtime.readObservedSession(operator, 'root', signal())
  assert.equal(failed.ownerDecisionPolicy.status, 'unknown')
  assert.equal(failed.records.decisions[0].value.pending, true)
  store.read = read
  assert.equal((await request(f, command)).replayed, false)
})

test('uncertain owner policy commit stays unknown until reopen and replays committed disable without duplicate effects', async t => {
  const f = await enabledRuntime(t)
  const policyModule = await import('../src/controls/owner-decision-policy.ts')
  const store = await f.ports.openUnitStorage(policyModule.ownerDecisionPolicyTableName(f.instance.instrumentInstanceId), policyModule.parseOwnerDecisionPolicyDocument)
  const write = store.compareAndSwap.bind(store); let effects = 0
  store.compareAndSwap = async (...args) => { effects++; await write(...args); throw new Error('simulated lost policy commit acknowledgement') }
  const command = { operationId: 'disable', expectedRevision: 1, expectedScope: f.instance, action: 'disable' }
  await assert.rejects(f.runtime.saveOwnerDecisionPolicy(operator, 'root', command, signal()), /lost policy commit acknowledgement/)
  await assert.rejects(f.runtime.readOwnerDecisionPolicy(operator, 'root', signal()), e => e.code === 'storage-uncertain')
  assert.equal((await f.read()).ownerDecisionPolicy.status, 'unknown')
  // Explicit fresh public storage handle over the same persisted fixture backing, not a reset of the uncertain handle.
  f.units.set(policyModule.ownerDecisionPolicyTableName(f.instance.instrumentInstanceId), { read: store.read.bind(store), compareAndSwap: write })
  await f.reopen()
  const replay = await f.runtime.saveOwnerDecisionPolicy(operator, 'root', command, signal())
  assert.equal(replay.replayed, true); assert.equal(replay.appliedRevision, 2)
  assert.equal(replay.snapshot.saved.enabled, false); assert.equal(effects, 1)
})

test('policy revoke and adoption share one Runtime FIFO: earlier disable cannot be overtaken by an already-built candidate', async t => {
  const f = await enabledRuntime(t), command = await candidateQuestion(f)
  const policyModule = await import('../src/controls/owner-decision-policy.ts')
  const store = await f.ports.openUnitStorage(policyModule.ownerDecisionPolicyTableName(f.instance.instrumentInstanceId), policyModule.parseOwnerDecisionPolicyDocument)
  const write = store.compareAndSwap.bind(store)
  let enteredResolve, release
  const entered = new Promise(resolve => { enteredResolve = resolve }), held = new Promise(resolve => { release = resolve })
  store.compareAndSwap = async (...args) => { enteredResolve(); await held; return write(...args) }
  const disable = f.runtime.saveOwnerDecisionPolicy(operator, 'root', { operationId: 'disable', expectedRevision: 1, expectedScope: f.instance, action: 'disable' }, signal())
  await entered
  const rejected = assert.rejects(request(f, command), conflict)
  release(); await disable; await rejected
  assert.deepEqual(await offers(f), [])
  assert.equal((await observed(f)).decisions[0].value.pending, true)
})

test('neither a delivery binding nor a copied owner challenge gives a child document adoption authority', async t => {
  const f = await enabledRuntime(t), command = await candidateQuestion(f)
  await bindTasks(f, 'flow', ['A'])
  await assert.rejects(request(f, { action: 'mapped' }, 'old-child'), { code: 'access-denied' })
  await assert.rejects(request(f, command, 'old-child'), { code: 'access-denied' })
  const child = await f.runtime.preStep(caller('old-child'), signal(), [], '1:1')
  assert.deepEqual(child, [])
  assert.doesNotMatch(JSON.stringify(await f.read('old-child')), /Private matter body|challenge|policyEpochId/)
  assert.equal((await request(f, command)).replayed, false)
})

test('neither user nor agent mapping inspection issues a recommendation challenge', async t => {
  const f = await enabledRuntime(t)
  const list = () => manage(f, { action: 'mapped' })
  const receipts = () => [...f.units].find(([name]) => name.startsWith('decision_receipts_'))?.[1].read()
  const before = await receipts()
  for (const view of [await list(), await list()]) {
    assert.equal(view.sources[0].status, 'current')
    assert.equal(view.configuration, 1)
    assert.doesNotMatch(JSON.stringify(view), /recommendations|challenge|policyEpochId/)
  }
  const model = await request(f, { action: 'mapped' })
  assert.equal(model.sources[0].mapping.section, 'decisions')
  assert.equal(model.recommendations, undefined)
  assert.equal(model.challenge, undefined)
  await assert.rejects(manage(f, { action: 'prepare' }), { code: 'access-denied' })
  assert.deepEqual(await receipts(), before)
  assert.equal((await offers(f)).length, 1)
  assert.notDeepEqual(await receipts(), before)
})

test('collection adoption proves the initial file even after reopening and never adopts from a stale index', async t => {
  const f = await enabledRuntime(t)
  await manage(f, {action:'unmap', operationId:'detach', workflowId:'flow', expectedRevision:1})
  let text, reads = 0, stopped = 0
  const day = '2026-12-08T15:00:00Z', decisionId = 'DEC-20261208-0001', path = `2026-12/${decisionId}.yaml`
  f.ports.readDecisionDirectory = async (_instance, _mapping, _signal, token) => {
    const version = text ? 'v2' : 'v1'
    return { root:'/fixture', identity:'project', token:version, verify:async () => true,
      ...(version === token ? {changed:[]} : {files:text ? [path] : []}) }
  }
  f.ports.stopDecisionDirectory = () => { stopped++ }
  f.ports.readDeliverySource = async (_instance, source) => {
    assert.equal(source, 'library/' + path)
    reads++
    return {root:'/fixture', text}
  }
  await manage(f, {action:'map', operationId:'bind-folder', expectedRevision:2,
    mapping:{workflowId:'flow',source:'library',collection:{id:'reports',branch:'main'}}})
  const [grant] = await offers(f)
  text = JSON.stringify({ ...matter(decisionId), schema:1, revision:1, createdAt:day,
    events:[{kind:'proposed',ref:'p',at:day,challenge:grant.challenge}] })
  const row = (await observed(f)).decisions[0]
  assert.equal(row.documentRevision, 1)
  assert.equal(row.source, 'library/' + path)
  const cmd = {action:'adopt', operationId:'choose-file', ...grant, decisionId, optionKey:'A', questionRevision:1, documentRevision:1}
  const before = reads
  const reply = await request(f, cmd)
  assert.equal(reply.status, 'adopted')
  assert.equal(reply.receipt.documentRevision, 1)
  assert.equal(reads - before, 2, 'both critical reads independently see the original')
  await f.reopen()
  assert.equal((await request(f, cmd)).replayed, true)
  text += ' '
  await assert.rejects(request(f, cmd), conflict)
  await manage(f, {action:'unmap', operationId:'retire', workflowId:'flow', expectedRevision:3})
  assert.equal(stopped, 1)
})
