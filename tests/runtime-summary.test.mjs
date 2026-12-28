import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fixture, mountedFixture, caller, policy, signal, operator, actualAgent, loadSDK, core } from './fixtures/runtime-host.mjs'

const settle = () => new Promise(resolve => setImmediate(resolve))

test('input decision visibility follows policy and Team role even with an unchanged Team token', async t => {
  const f = await fixture(t, { initialPolicy: policy(undefined, { display: { inputSummary: true } }) })
  const document = await pendingMatter(f)
  const get = async version => (await f.runtime.readSummaries(operator, request('root', version), signal())).rows[0]
  const solo = await get()
  assert.equal(solo.summary.inputDecisionVisible, true)
  assert.match(solo.summary.inputProgressScope, /^[a-f0-9]{64}$/)
  document.revision++
  document.decisions.push(matter('D2', 'Second'))
  const updated = await get(solo.version)
  assert.equal(updated.status, 'current')
  assert.equal(updated.summary.records.summary.pendingUserDecisionCount, 2)
  assert.equal(updated.summary.inputProgressScope, solo.summary.inputProgressScope)
  assert.equal((await get(updated.version)).status, 'unchanged')
  let role = 'lead'
  f.ports.teamState = () => ({ summary: { role }, token: 'same' })
  const lead = await get()
  assert.equal(lead.summary.inputDecisionVisible, true)
  assert.notEqual(lead.summary.inputProgressScope, solo.summary.inputProgressScope)
  role = 'member'
  const member = await get(lead.version)
  assert.equal(member.status, 'current')
  assert.equal(member.summary.inputDecisionVisible, false)
  assert.equal(member.summary.inputProgressScope, undefined)
  role = 'unknown'
  assert.equal((await get()).summary.inputDecisionVisible, false)
})

test('summary reads count authorized pending-user matters without building full runtime detail', async t => {
  const f = await fixture(t, { initialPolicy: policy() })
  await f.apply('put-workflow', { value: { title: 'Summary task', axes: [] } })
  await bindQuestions(f, [matter('D', 'Do not transfer the decision body')])
  await settle()
  assert.equal(typeof f.runtime.readSummaries, 'function')
  f.runtime.readSession = async () => assert.fail('summary must not call the full facade')
  f.windowStorage.read = async () => assert.fail('summary must not read windows')
  f.ports.sessionFacts = async () => assert.fail('summary must not replay session logs')
  f.ports.gitRunnerForSession = () => assert.fail('summary must not run Git')
  for (const [name, store] of f.units) {
    if (/^(history_|worktree)/u.test(name)) store.read = async () => assert.fail('summary must not read ' + name)
  }
  const response = await f.runtime.readSummaries(operator, { sessions: [{ sessionId: 'root' }] }, signal())
  const row = response.rows[0]
  assert.equal(row.status, 'current')
  assert.equal(row.summary.records.summary.pendingUserDecisionCount, 1)
  assert.equal(row.summary.records.summary.countingScope, 'instance')
  assert.deepEqual(row.summary.health, [])
  assert.equal(row.summary.instance.ownerSessionId, 'root')
  assert.match(row.version, /^[a-f0-9]{64}$/u)
  assert.equal(JSON.stringify(response).includes('Do not transfer'), false)
  assert.ok(Buffer.byteLength(JSON.stringify(response)) < 2_048)
  const unchanged = await f.runtime.readSummaries(operator, { sessions: [{ sessionId: 'root', version: row.version }] }, signal())
  assert.deepEqual(unchanged.rows, [{ sessionId: 'root', status: 'unchanged', version: row.version }])
  assert.equal(row.summary.records.summary.decisionSource, 'current')
})

const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done }); return { promise, resolve } }
const request = (sessionId, version) => ({ sessions: [{ sessionId, ...(version === undefined ? {} : { version }) }] })
const read = (f, sessionId = 'root', version) => f.runtime.readSummaries(sessionId === 'root' ? operator : caller(sessionId), request(sessionId, version), signal())
async function mountedSummary(t) {
  const f = await mountedFixture(t, { enabledNativeCounter: true })
  const { TypertGatewayService } = await loadSDK('@deepseek-ai/dsh-api-gateway')
  const gateway = new TypertGatewayService(f.ctx, {}), ports = f.mounted.ports
  const readRemote = async version => (await gateway.invoke({ namespace: 'workflowsControls', method: 'readSummaries', args: { request: request('root', version) }, peer: f.peer, signal: signal() })).rows[0]
  return { ...f, ports, readRemote }
}
const matter = (id = 'D', question = 'Private matter body') => ({
  id, questionRevision: 1, addressee: 'user', question, context: 'Choose the rollout scope',
  options: [{ key: 'A', label: 'Pilot' }, { key: 'B', label: 'Everyone' }],
  impact: 'Pilot limits risk, full rollout is faster', recommendation: 'A', events: [{ kind: 'proposed', ref: 'p1' }],
})
async function bindQuestions(f, decisions = [matter()]) {
  const document = { revision: 1, decisions }
  const ports = f.ports ?? f.mounted.ports
  ports.readDeliverySource = async () => ({ root: '/fixture', text: ['## decisions', '```yaml', JSON.stringify(document), '```'].join('\n') })
  await f.runtime.deliveryMap(caller('root'), 'root', { action: 'map', kind: 'decisions', operationId: 'bind', expectedRevision: 0,
    mapping: { workflowId: 'flow', source: 'decisions.md', section: 'decisions' } }, signal())
  return document
}

async function pendingMatter(f, ticketIds = []) {
  await f.apply('put-workflow', { value: { title: 'Task', axes: [] } })
  for (const localTicketId of ticketIds) await f.apply('put-task-reference', { localTicketId, value: { source: { kind: 'unverified' }, locator: 'task:' + localTicketId } })
  return bindQuestions(f)
}

test('unreadable question source invalidates a known summary without switching to an empty or cached source', async t => {
  const f = await fixture(t, { initialPolicy: policy() })
  await f.apply('put-workflow', { value: { title: 'Task', axes: [] } })
  const [unbound] = (await read(f)).rows
  assert.equal(unbound.summary.records.summary.decisionSource, 'unbound')
  const doc = await bindQuestions(f)
  const [current] = (await read(f, 'root', unbound.version)).rows
  assert.equal(current.summary.records.summary.pendingUserDecisionCount, 1)
  const source = f.ports.readDeliverySource
  f.ports.readDeliverySource = async () => { throw new Error('private source error') }
  const [failed] = (await read(f, 'root', current.version)).rows
  assert.equal(failed.status, 'current')
  assert.equal(failed.summary.records.summary.decisionSource, 'unknown')
  assert.doesNotMatch(JSON.stringify(failed), /private source error|Private matter body/)
  f.ports.readDeliverySource = source
  doc.revision++
  doc.decisions[0].events.push({ kind: 'resolved', target: 'p1', sourceRef: 'reply-1', answer: 'Pilot' })
  const [recovered] = (await read(f, 'root', failed.version)).rows
  assert.equal(recovered.summary.records.summary.decisionSource, 'current')
  assert.equal(recovered.summary.records.summary.pendingUserDecisionCount, 0)
})

test('summary batches use actual callers and do not ensure unknown cold identities or wake registered cold sessions', async t => {
  const f = await fixture(t, { initialPolicy: policy() })
  const cold = f.agents.get('other'); f.agents.delete('other'); f.cold.set('other', cold)
  f.cold.set('unregistered', actualAgent('unregistered'))
  const before = await f.controlsStorage.read(), unitCount = f.units.size
  const result = await f.runtime.readSummaries(operator, { sessions: [{ sessionId: 'root' }, { sessionId: 'other' }, { sessionId: 'unregistered' }] }, signal())
  assert.deepEqual(result.rows.map(row => row.status), ['current', 'current', 'unavailable'])
  assert.equal(result.rows[1].summary.records.summary.pendingUserDecisionCount, 0)
  assert.equal(result.rows[2].reason, 'unknown-session')
  assert.equal((await f.controlsStorage.read()).revision, before.revision)
  assert.equal(f.units.size, unitCount)
  assert.equal(f.agents.has('other'), false)
  assert.equal(f.agents.has('unregistered'), false)
  assert.equal(f.observations.filter(id => id.startsWith('released:')).length, f.observations.filter(id => !id.startsWith('released:')).length)
  const restricted = await f.runtime.readSummaries(caller('root'), { sessions: [{ sessionId: 'root' }, { sessionId: 'other' }] }, signal())
  assert.equal(restricted.rows[0].status, 'current')
  assert.deepEqual(restricted.rows[1], { sessionId: 'other', status: 'unavailable', reason: 'access-denied' })
  await assert.rejects(f.runtime.readSummaries({ ...caller('root'), principalId: 'agent:old-child' }, request('root'), signal()), { code: 'access-denied' })
})

test('known versions never mask records failure, leak error bodies, or guess a successful zero', async t => {
  const f = await fixture(t, { initialPolicy: policy() }); await pendingMatter(f)
  const healthy = (await read(f)).rows[0], source = f.instrumentStorage.read.bind(f.instrumentStorage)
  f.instrumentStorage.read = async (...args) => { if (args[0] === healthy.summary.instance.instrumentInstanceId) throw new Error('private /storage/path contents'); return source(...args) }
  const failed = await f.runtime.readSummaries(operator, { sessions: [{ sessionId: 'root', version: healthy.version }, { sessionId: 'other' }] }, signal())
  assert.equal(failed.rows[0].status, 'current')
  assert.equal(failed.rows[0].summary.records, null)
  assert.deepEqual(failed.rows[0].summary.health, [{ scope: 'records', status: 'unknown', reason: 'records-unavailable' }])
  assert.equal(failed.rows[1].summary.records.summary.pendingUserDecisionCount, 0)
  assert.equal(JSON.stringify(failed).includes('/storage/path'), false)
  assert.notEqual(failed.rows[0].version, healthy.version)
  f.instrumentStorage.read = source
  const recovered = (await read(f, 'root', failed.rows[0].version)).rows[0]
  assert.equal(recovered.status, 'current'); assert.equal(recovered.version, healthy.version)
  assert.equal(recovered.summary.records.summary.pendingUserDecisionCount, 1)
})

for (const missingAt of ['initial', 'final']) test(`mounted Remote summary starts a fresh read after missing ${missingAt} policy proof`, async t => {
  const { ports, readRemote } = await mountedSummary(t)
  const source = ports.readSessionPolicy.bind(ports), records = ports.instrumentStorage.read.bind(ports.instrumentStorage)
  let proofs = 0, recordReads = 0
  const missing = missingAt === 'initial' ? 1 : 2
  ports.readSessionPolicy = (id, control) => ++proofs === missing ? Promise.resolve(undefined) : source(id, control)
  ports.instrumentStorage.read = (...args) => { recordReads++; return records(...args) }
  const row = await readRemote()
  assert.equal(row.status, 'current')
  assert.equal(row.summary.policy.collaborationEnabled, true, 'missing proof is not verified OFF')
  assert.equal(row.summary.records.summary.pendingUserDecisionCount, 0)
  assert.equal(proofs, missing + 2, 'the retry must verify initial and final policy')
  assert.equal(recordReads, missing, 'the retry must read the records, not reuse the first source cut')
})

test('persistent missing summary policy proof has a bounded retry and cannot stamp a known view', async t => {
  const { ports, readRemote } = await mountedSummary(t)
  const known = await readRemote(), source = ports.readSessionPolicy.bind(ports)
  assert.equal(known.status, 'current')
  const unavailable = { sessionId: 'root', status: 'unavailable', reason: 'summary-policy-unavailable' }
  let proofs = 0
  ports.readSessionPolicy = async () => { proofs++ }
  assert.deepEqual(await readRemote(known.version), unavailable)
  assert.equal(proofs, 2, 'persistent initial failure allows only one retry')
  proofs = 0
  ports.readSessionPolicy = async (id, control) => ++proofs % 2 === 1 ? source(id, control) : undefined
  assert.deepEqual(await readRemote(known.version), unavailable)
  assert.equal(proofs, 4, 'persistent final failure allows only one retry')
})

test('matching verified OFF and a policy from a different workspace never retry', async t => {
  const { ports, readRemote } = await mountedSummary(t)
  const verified = await ports.readSessionPolicy('root', signal())
  assert.equal(verified.collaborationEnabled, true)
  const off = { ...verified, extensionEnabled: false, collaborationEnabled: false }
  const unrelated = { ...verified, controlWorkspaceId: 'other-workspace' }
  const conflict = { sessionId: 'root', status: 'unavailable', reason: 'association-conflict' }
  for (const at of [1, 2]) {
    let proofs = 0
    ports.readSessionPolicy = async () => ++proofs < at ? verified : off
    const silent = await readRemote()
    assert.equal(silent.status, 'current')
    assert.equal(silent.summary.policy.collaborationEnabled, false)
    assert.equal(silent.summary.policy.extensionEnabled, false)
    assert.equal(silent.summary.records, null)
    assert.deepEqual(silent.summary.health, [])
    assert.equal(proofs, at, 'a matching OFF policy is conclusive')
    proofs = 0
    ports.readSessionPolicy = async () => ++proofs < at ? verified : unrelated
    assert.deepEqual(await readRemote(), conflict)
    assert.equal(proofs, at, 'a mismatched workspace is conclusive')
  }
})

test('missing final summary proof yields to a queued permission effect before reauthorizing', { timeout: 3500 }, async t => {
  const { runtime, ports } = await mountedSummary(t)
  const authorize = ports.authorizeCaller.bind(ports), source = ports.readSessionPolicy.bind(ports)
  const entered = deferred(), permit = deferred(), control = signal()
  let revoked = false, proofs = 0
  ports.authorizeCaller = async (who, id, ...args) => {
    await authorize(who, id, ...args)
    if (id === 'root' && revoked) throw new core.ControlsError('access-denied', 'private permission effect')
  }
  ports.readSessionPolicy = async (id, readSignal) => {
    assert.equal(readSignal, control)
    if (++proofs !== 2) return source(id, readSignal)
    entered.resolve(); await permit.promise
    return undefined
  }
  const pending = runtime.readSummaries(operator, request('root'), control)
  await Promise.race([entered.promise, pending.then(() => assert.fail('summary must enter its final proof'))])
  const writer = runtime.serializePolicyPermission(async () => { revoked = true })
  permit.resolve()
  try {
    assert.deepEqual((await pending).rows, [{ sessionId: 'root', status: 'unavailable', reason: 'access-denied' }])
    assert.equal(proofs, 2, 'revoked reads cannot start a new policy lookup')
  } finally { await writer }
})

test('abort while a summary retry is queued preserves the original reason and skips its lookup', { timeout: 3500 }, async t => {
  const { runtime, ports } = await mountedSummary(t)
  const proof = deferred(), releaseProof = deferred(), writerEntered = deferred(), releaseWriter = deferred()
  const control = new AbortController(), reason = new Error('cancel queued summary retry')
  let proofs = 0, completed = false
  ports.readSessionPolicy = async (id, readSignal) => {
    assert.equal(readSignal, control.signal)
    proofs++; proof.resolve(); await releaseProof.promise
    return undefined
  }
  const pending = runtime.readSummaries(operator, request('root'), control.signal)
  void pending.then(() => { completed = true }, () => { completed = true })
  await Promise.race([proof.promise, pending.then(() => assert.fail('summary must enter its initial proof'))])
  const writer = runtime.serializePolicyPermission(async () => { writerEntered.resolve(); await releaseWriter.promise })
  try {
    releaseProof.resolve(); await writerEntered.promise; await settle()
    assert.equal(completed, false, 'retry waits for the permission effect')
    control.abort(reason)
    await assert.rejects(pending, error => error === reason)
  } finally { releaseWriter.resolve(); await Promise.allSettled([writer, pending]) }
  await runtime.serializePolicyPermission(async () => {})
  assert.equal(proofs, 1, 'the cancelled retry cannot look up policy after the writer settles')
})

test('summary known-version lookup waits for queued assignment revocation and hashes scope even when counts match', async t => {
  const f = await fixture(t, { initialPolicy: policy() }); await pendingMatter(f, ['A', 'B'])
  await f.assign('old-child', 'flow', ['A'])
  const before = (await read(f, 'old-child')).rows[0]
  assert.equal(before.summary.records.summary.pendingUserDecisionCount, 0)
  assert.equal(before.summary.records.summary.countingScope, 'assignment')
  const storage = f.units.get('runtime_bindings'), cas = storage.compareAndSwap.bind(storage), entered = deferred(), permit = deferred()
  storage.compareAndSwap = async (revision, next) => { if (next.assignments.some(row => row.sessionId === 'old-child' && row.ticketIds[0] === 'B')) { entered.resolve(); await permit.promise } return cas(revision, next) }
  const revoke = f.assign('old-child', 'flow', ['B']); await entered.promise
  let completed = false
  const pending = read(f, 'old-child', before.version); pending.then(() => { completed = true }, () => { completed = true })
  try { await settle(); assert.equal(completed, false) } finally { permit.resolve() }
  await revoke
  const after = (await pending).rows[0]
  assert.equal(after.status, 'current'); assert.equal(after.summary.records.summary.pendingUserDecisionCount, 0)
  assert.notEqual(after.version, before.version)
  await f.assign('old-child', 'flow', [])
  const sameCountNewScope = (await read(f, 'old-child', after.version)).rows[0]
  assert.equal(sameCountNewScope.status, 'current')
  assert.equal(sameCountNewScope.summary.records.summary.pendingUserDecisionCount, 0)
  assert.doesNotMatch(JSON.stringify([before, after, sameCountNewScope]), /Private matter body/)
  assert.notEqual(sameCountNewScope.version, after.version, 'different permissions are not an unchanged count-only cache hit')
})

test('unknown records do not hide a change in the summary permission version', async t => {
  const f = await fixture(t, { initialPolicy: policy() }); await pendingMatter(f, ['A', 'B'])
  const source = f.instrumentStorage.read.bind(f.instrumentStorage)
  let missing = false
  f.instrumentStorage.read = async (...args) => { if (missing) throw new Error('fixture records offline'); return source(...args) }
  await f.assign('old-child', 'flow', ['A'])
  missing = true
  const before = (await read(f, 'old-child')).rows[0]
  assert.equal(before.status, 'current'); assert.equal(before.summary.records, null)
  missing = false; await f.assign('old-child', 'flow', ['B']); missing = true
  const next = (await read(f, 'old-child', before.version)).rows[0]
  assert.equal(next.status, 'current', 'an equal unavailable records body must not confirm a different scope')
  assert.notEqual(next.version, before.version)
  assert.deepEqual(next.summary, before.summary, 'the opaque version is the only change; the old wire reveals no actual grant')
})

test('each summary item reauthorizes after a queued permission-effect and yields to already queued writers', async t => {
  const f = await fixture(t, { initialPolicy: policy() }), { ControlsError } = await import('../src/controls/validation.ts')
  const before = (await read(f)).rows[0], authorize = f.ports.authorizeCaller.bind(f.ports), entered = deferred(), permit = deferred()
  let revoked = false
  f.ports.authorizeCaller = async (...args) => { if (revoked) throw new ControlsError('access-denied', 'private revocation reason'); return authorize(...args) }
  const revoke = f.runtime.serializePolicyPermission(async () => { entered.resolve(); await permit.promise; revoked = true })
  await entered.promise
  const pending = read(f, 'root', before.version)
  try { await settle() } finally { permit.resolve() }
  await revoke
  assert.deepEqual((await pending).rows, [{ sessionId: 'root', status: 'unavailable', reason: 'access-denied' }])
  revoked = false
  const source = f.instrumentStorage.read.bind(f.instrumentStorage), first = deferred(), release = deferred()
  let marker = false, calls = 0
  f.instrumentStorage.read = async (...args) => { if (++calls === 1) { first.resolve(); await release.promise } else assert.equal(marker, true, 'the next item must not leapfrog an already queued writer'); return source(...args) }
  const batch = f.runtime.readSummaries(operator, { sessions: [{ sessionId: 'root' }, { sessionId: 'other' }] }, signal())
  await Promise.race([first.promise, batch.then(() => assert.fail('the enabled summary batch must enter the records source'))])
  const writer = f.runtime.serializePolicyPermission(async () => { marker = true })
  release.resolve(); await writer
  const rows = (await batch).rows
  assert.equal(calls, 2)
  assert.deepEqual(rows.map(row => row.status), ['current', 'current'])
  assert.deepEqual(rows.map(row => row.summary.health), [[], []], 'an ordering failure must not be hidden as an unknown records read')
  assert.deepEqual(rows.map(row => row.summary.records.summary.pendingUserDecisionCount), [0, 0])
})

test('summary abort propagates instead of turning cancelled source work into a successful unknown row', async t => {
  const f = await fixture(t, { initialPolicy: policy() }), entered = deferred(), permit = deferred(), source = f.instrumentStorage.read.bind(f.instrumentStorage)
  const controller = new AbortController()
  f.instrumentStorage.read = async (...args) => { entered.resolve(); await permit.promise; return source(...args) }
  const pending = f.runtime.readSummaries(caller('root'), request('root'), controller.signal)
  await Promise.race([entered.promise, pending.then(() => assert.fail('the enabled summary must enter the records source'))])
  controller.abort(); permit.resolve()
  await assert.rejects(pending, { name: 'AbortError' })
  await assert.rejects(f.runtime.readSummaries(caller('root'), request('root'), controller.signal), { name: 'AbortError' })
})

test('cancelled pure summary read returns without blocking an independent queued summary and model read', { timeout: 3500 }, async t => {
  const f = await fixture(t, { initialPolicy: policy() })
  const root = (await read(f)).rows[0].summary.instance.instrumentInstanceId
  const source = f.instrumentStorage.read.bind(f.instrumentStorage), entered = deferred(), permit = deferred()
  const control = new AbortController(), reason = new Error('exact summary cancellation')
  let completed = false, otherSummary = false, otherModel = false, rootFinished = false
  f.instrumentStorage.read = async (instanceId, ...args) => {
    if (instanceId === root) { entered.resolve(); await permit.promise; rootFinished = true; throw new Error('late pure source fault') }
    return source(instanceId, ...args)
  }
  const aborted = assert.rejects(f.runtime.readSummaries(caller('root'), request('root'), control.signal), error => error === reason)
    .then(() => { completed = true })
  await entered.promise
  const summary = read(f, 'other').then(batch => { assert.equal(batch.rows[0].status, 'current'); otherSummary = true })
  const model = f.runtime.withModelRead(caller('other'), 'other', signal(), async () => { otherModel = true })
  try {
    await settle()
    assert.deepEqual({ completed, otherSummary, otherModel }, { completed: false, otherSummary: false, otherModel: false }, 'ordinary read ordering is preserved')
    control.abort(reason)
    await settle()
    assert.deepEqual({ completed, otherSummary, otherModel, rootFinished }, { completed: true, otherSummary: true, otherModel: true, rootFinished: false })
  } finally { permit.resolve(); await Promise.all([aborted, summary, model]) }
})

test('aborting an opened workspace status wait releases the summary FIFO to an earlier policy revocation', async t => {
  const f = await mountedFixture(t, { enabledNativeCounter: true })
  const { TypertGatewayService } = await loadSDK('@deepseek-ai/dsh-api-gateway')
  const gateway = new TypertGatewayService(f.ctx, {}), environments = f.ctx.workspaceRegistry.environments
  const entered = deferred(), permit = deferred(), control = new AbortController()
  const reason = new Error('cancel while workspace stat is pending'), check = environments.unavailable
  let calls = 0, sourceSettled = false, saved, later
  environments.unavailable = async resources => {
    if (++calls !== 1) return check(resources)
    entered.resolve(); await permit.promise; sourceSettled = true
    throw new Error('late detached workspace stat failure')
  }
  const pending = f.runtime.readSummaries(operator, request('root'), control.signal)
  const aborted = assert.rejects(pending, error => error === reason)
  let writer, subsequent
  try {
    await Promise.race([entered.promise, pending.then(() => assert.fail('the summary must enter workspace status'))])
    writer = f.runtime.savePolicy(operator, { ...policy(), extensionEnabled: false }, 1, signal()).then(value => { saved = value })
    await settle() // enqueue the revocation before invoking the next authenticated read
    subsequent = gateway.invoke({ namespace: 'workflowsControls', method: 'readSummaries', args: { request: request('root') }, peer: f.peer, signal: signal() }).then(value => { later = value.rows[0] })
    await settle()
    assert.equal(calls, 1, 'later reads cannot enter the workspace source while the head holds the FIFO')
    assert.equal(saved, undefined, 'revocation does not pass the live read')
    control.abort(reason); await aborted; await settle()
    assert.equal(sourceSettled, false, 'cancelling the wait does not settle native stat')
    assert.equal(saved?.revision, 2, 'the already queued revocation proceeds before native stat settles')
    assert.equal(later?.status, 'current')
    assert.equal(later.summary.policy.collaborationEnabled, false, 'later authorization sees the revocation')
    assert.equal(later.summary.records, null)
  } finally { permit.resolve(); await Promise.all([aborted, writer, subsequent]) }
})

test('queued summary cancellation returns promptly without letting others pass a pending permission effect', async t => {
  const f = await fixture(t, { initialPolicy: policy() }), entered = deferred(), permit = deferred()
  const control = new AbortController(), reason = new Error('queued summary cancellation')
  let completed = false, otherComplete = false, sourceCalls = 0
  const source = f.instrumentStorage.read.bind(f.instrumentStorage)
  f.instrumentStorage.read = (...args) => { sourceCalls++; return source(...args) }
  const writer = f.runtime.serializePolicyPermission(async () => { entered.resolve(); await permit.promise })
  await entered.promise
  const aborted = assert.rejects(f.runtime.readSummaries(caller('root'), request('root'), control.signal), error => error === reason)
    .then(() => { completed = true })
  const other = read(f, 'other').then(batch => { assert.equal(batch.rows[0].status, 'current'); otherComplete = true })
  try {
    await settle(); control.abort(reason); await settle()
    assert.deepEqual({ completed, otherComplete, sourceCalls }, { completed: true, otherComplete: false, sourceCalls: 0 })
  } finally { permit.resolve(); await Promise.all([writer, aborted, other]) }
  assert.equal(sourceCalls, 1, 'aborted item cannot start a source after the writer settles')
})

test('cancellation does not skip in-flight storage preparation or start its source after abort', async t => {
  const f = await fixture(t, { initialPolicy: policy() }), entered = deferred(), permit = deferred()
  const control = new AbortController(), reason = new Error('cancel during handle preparation')
  let prepares = 0, sourceCalls = 0, cancelled = false, independent = false
  f.instrumentStorage.prepareRead = async () => { if (++prepares === 1) { entered.resolve(); await permit.promise } }
  const source = f.instrumentStorage.read.bind(f.instrumentStorage)
  f.instrumentStorage.read = (...args) => { sourceCalls++; return source(...args) }
  const a = assert.rejects(f.runtime.readSummaries(caller('root'), request('root'), control.signal), error => error === reason)
    .then(() => { cancelled = true })
  await entered.promise
  const b = read(f, 'other').then(batch => { assert.equal(batch.rows[0].status, 'current'); independent = true })
  try {
    control.abort(reason); await settle()
    assert.deepEqual({ cancelled, independent, sourceCalls, prepares }, { cancelled: true, independent: false, sourceCalls: 0, prepares: 1 })
  } finally { permit.resolve(); await Promise.all([a, b]) }
  assert.equal(sourceCalls, 1, 'only the independent read enters its source')
})

test('mounted Remote reads only authorized supervision owner and audit state, never a full projection', async t => {
  let fullReads = 0
  const f = await mountedFixture(t, { enabledNativeCounter: true, runtimeCreated(runtime) {
    const full = runtime.readSession.bind(runtime)
    runtime.readSession = (...args) => { fullReads++; return full(...args) }
  } })
  const { TypertGatewayService } = await loadSDK('@deepseek-ai/dsh-api-gateway')
  const gateway = new TypertGatewayService(f.ctx, {})
  const read = sessionId => gateway.dispatchRpc('workflowsControls/readSupervision', { args: { sessionId } }, signal(), f.peer)
  const ports = f.mounted.ports, visits = []
  const open = ports.openUnitStorage.bind(ports)
  ports.openUnitStorage = async (...args) => { visits.push(args[0]); return open(...args) }
  const root = await read('root'), child = await read('child')
  assert.equal(root.ok, true); assert.equal(root.value, null)
  assert.deepEqual(child, root, 'an authorized managed session sees its owner audit state')
  assert.equal(fullReads, 0, 'empty supervision never invokes the full session facade')
  const { createHash } = await import('node:crypto')
  const rootAudit = 'supervision_state_' + createHash('sha256').update('root').digest('hex').slice(0, 32)
  assert.deepEqual(visits, [rootAudit, rootAudit], 'no business or history source is opened')
  assert.equal((await read('not-registered')).ok, false)
  await f.runtime.savePolicy(operator, { ...policy(), extensionEnabled: false }, 1, signal())
  assert.equal((await read('child')).ok, false, 'a current collaboration denial prevents the audit read')
  assert.deepEqual(visits, [rootAudit, rootAudit])
})

test('32 cold owner summary rows recheck current sources with bounded identity fanout', async t => {
  const sources = new Map(Array.from({ length: 32 }, (_, i) => {
    const agent = actualAgent('cold-owner-' + i); return [agent.id, agent]
  }))
  let stats = new Map(), records = 0, denyId = null
  const f = await mountedFixture(t, { enabledNativeCounter: true, configureBeforeMount({ ctx, agents }) {
    for (const [id, agent] of sources) agents.set(id, agent)
    ctx.provide('sessionPersistence', { identity: Symbol('cold fixture'), async stat(id, opts) {
      const source = sources.get(id)
      if (!source) return undefined
      assert(opts?.signal instanceof AbortSignal)
      stats.set(id, (stats.get(id) ?? 0) + 1)
      if (id === denyId) throw new core.ControlsError('access-denied', 'synthetic source denied')
      return { header: source.session.header, revision: 'fixture-revision' }
    } })
  } })
  const ports = f.mounted.ports, controls = new core.WorkspaceControls(ports.controlsStorage, ports.authority)
  for (const id of sources.keys()) { await controls.ensureSession(operator.principalId, id); f.agents.delete(id) }
  await f.runtime.serializePolicyPermission(async () => {})
  const source = ports.instrumentStorage.read.bind(ports.instrumentStorage)
  ports.instrumentStorage.read = (...args) => { records++; return source(...args) }
  const { TypertGatewayService } = await loadSDK('@deepseek-ai/dsh-api-gateway')
  const gateway = new TypertGatewayService(f.ctx, {}), beforeLogs = f.sessionReads.length
  const read = async sessions => {
    stats = new Map(); records = 0
    const response = await gateway.dispatchRpc('workflowsControls/readSummaries', { args: { request: { sessions } } }, signal(), f.peer)
    assert.equal(response.ok, true)
    assert.equal(f.sessionReads.length, beforeLogs, 'cold owner does not require a session log')
    return response.value.rows
  }
  const first = await read([...sources.keys()].map(sessionId => ({ sessionId })))
  assert.equal(records, 32); assert(first.every(row => row.status === 'current'))
  const initialCalls = [...stats.values()].reduce((sum, n) => sum + n, 0)
  const hints = first.map(({ sessionId, version }) => ({ sessionId, version }))
  const unchanged = await read(hints)
  assert(unchanged.every(row => row.status === 'unchanged')); assert.equal(records, 32)
  const unchangedCalls = [...stats.values()].reduce((sum, n) => sum + n, 0)
  assert.equal(stats.size, 32, 'every unchanged owner still crosses current identity barriers')
  t.diagnostic(`cold owner header stat calls: current=${initialCalls}, unchanged=${unchangedCalls}, business read calls per batch=32`)
  assert(initialCalls <= 256 && [...stats.values()].every(n => n >= 2 && n <= 8), `redundant cold authority fanout: current=${initialCalls}, unchanged=${unchangedCalls}`)
  denyId = hints[0].sessionId
  const denied = await read(hints)
  assert.deepEqual(denied[0], { sessionId: denyId, status: 'unavailable', reason: 'access-denied' })
  assert(denied.slice(1).every(row => row.status === 'unchanged')); assert.equal(records, 31)
})

test('operator Remote summaries are silent while collaboration is OFF and recover retained obligations on re-enable', async t => {
  const f = await mountedFixture(t)
  const enabled = policy(undefined, { display: { sessionList: true } })
  await f.saveEnabledFixturePolicy(enabled)
  const { TypertGatewayService } = await loadSDK('@deepseek-ai/dsh-api-gateway')
  const gateway = new TypertGatewayService(f.ctx, {})
  const invoke = (method, args) => gateway.invoke({ namespace: 'workflowsControls', method, args, peer: f.peer, signal: signal() })
  const remoteRead = async version => (await invoke('readSummaries', { request: request('root', version) })).rows[0]
  const who = caller('root')
  await f.runtime.applyInstrument(who, 'root', { operationId: 'flow', expectedRevision: 0, workflowId: 'flow', action: 'put-workflow', value: { title: 'Task', axes: [] } }, signal())
  await bindQuestions(f)
  const before = await remoteRead()
  assert.equal(before.status, 'current')
  assert.deepEqual(before.summary.caller, operator)
  assert.equal(before.summary.policy.collaborationEnabled, true)
  assert.equal(before.summary.records.summary.pendingUserDecisionCount, 1)
  await invoke('savePolicy', { intent: { ...enabled, extensionEnabled: false }, expectedRevision: 1 })
  const store = f.mounted.ports.instrumentStorage, source = store.read.bind(store)
  let offReads = 0
  store.read = async (...args) => { offReads++; return source(...args) }
  try {
    const silent = await remoteRead(before.version)
    assert.equal(silent.status, 'current')
    assert.notEqual(silent.version, before.version)
    assert.deepEqual(silent.summary.caller, operator)
    assert.equal(silent.summary.policy.extensionEnabled, false)
    assert.equal(silent.summary.policy.collaborationEnabled, false)
    assert.equal(silent.summary.policy.display.sessionList, true, 'the saved display preference is retained, not effective collaboration')
    assert.equal(silent.summary.records, null)
    assert.deepEqual(silent.summary.health, [], 'omitted by policy is not a failed records read')
    assert.deepEqual(await remoteRead(silent.version), { sessionId: 'root', status: 'unchanged', version: silent.version })
    assert.equal(offReads, 0, 'silent summaries do not open collaboration records')
  } finally { store.read = source }
  await invoke('savePolicy', { intent: enabled, expectedRevision: 2 })
  const after = await remoteRead()
  assert.equal(after.status, 'current')
  assert.equal(after.summary.policy.collaborationEnabled, true)
  assert.deepEqual(after.summary.instance, before.summary.instance)
  assert.deepEqual(after.summary.records, before.summary.records, 'turning collaboration off does not close or rewrite records')
})
