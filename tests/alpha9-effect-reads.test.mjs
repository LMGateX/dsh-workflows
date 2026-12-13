import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { setImmediate as tick } from 'node:timers/promises'
import { actualAgent, caller, core, deferred, fixture, loadSDK, mountedFixture, operator, policy, signal } from './fixtures/runtime-host.mjs'
import { createTestSession } from './fixtures/session-sdk.mjs'

test('an ordinary legacy resource lookup failure does not claim a failed durability commit', async t => {
  const f = await fixture(t, { initialPolicy: policy(), known: true })
  const who = caller('root')
  const samples = []
  f.ports.reportConsumptionTiming = sample => samples.push(sample)
  const first = await f.runtime.preStep(who, signal())
  assert.match(first[0]?.content[0]?.text, /Current runtime facts/)
  const read = f.resourceStorage.read.bind(f.resourceStorage)
  const compareAndSwap = f.resourceStorage.compareAndSwap.bind(f.resourceStorage)
  const outage = new Error('ordinary fixture resource read failure')
  let failed = false, writes = 0
  f.resourceStorage.read = async () => { if (!failed) { failed = true; throw outage } return read() }
  f.resourceStorage.compareAndSwap = (...args) => { writes++; return compareAndSwap(...args) }
  await assert.rejects(f.runtime.resourceAction(who, 'root', { action: 'read', resourceId: 'fixture-resource' }, signal()), error => error === outage)
  samples.length = 0
  const next = await f.runtime.preStep(who, signal())
  assert.deepEqual(samples.map(sample => sample.outcome), ['current'])
  assert.doesNotMatch(next.map(message => message.content[0].text).join(''), /durability-commit-failed/)
  assert.equal(writes, 0)
})

test('an aborted opened resource read releases only its read wait', async t => {
  const f = await fixture(t, { initialPolicy: policy() })
  const who = caller('root'), control = new AbortController()
  await f.read()
  const entered = deferred(), release = deferred()
  const storage = f.resourceStorage
  const opened = { ...storage, async read() { entered.resolve(); await release.promise; return storage.read() } }
  f.ports.captureResourceStorage = () => ({ opened })
  const reading = f.runtime.resourceAction(who, 'root', { action: 'read', resourceId: 'fixture-resource' }, control.signal)
  const reason = new Error('operator abandoned fixture read')
  const rejected = assert.rejects(reading, error => error === reason)
  let next
  try {
    const reached = await Promise.race([entered.promise.then(() => 'read'), reading.then(() => 'done', () => 'done')])
    assert.equal(reached, 'read')
    next = f.runtime.serializePolicyPermission(async () => true)
    control.abort(reason)
    await rejected
    assert.equal(await Promise.race([next, tick(false)]), true)
  } finally {
    release.resolve()
    await Promise.allSettled([reading, next])
  }
})

test('aborting a history query cannot release an already-issued backfill CAS', { timeout: 4_000 }, async t => {
  const f = await fixture(t, { initialPolicy: policy() })
  const who = caller('root'), control = new AbortController()
  const entered = deferred(), release = deferred()
  const { instance } = await f.read()
  const suffix = createHash('sha256').update(instance.instrumentInstanceId).digest('hex').slice(0, 56)
  const history = f.units.get('history_' + suffix)
  assert.ok(history)
  const cas = history.compareAndSwap.bind(history)
  history.compareAndSwap = async () => { throw new Error('fixture initial capture unavailable') }
  const saved = await f.save(policy({ enabled: true, ticketWindowSize: 2, runningSubagentLimit: 3 }))
  assert.equal(f.runtime.modelMutationOutcome(saved).historyCapture.status, 'failed')
  let writes = 0
  history.compareAndSwap = async (...args) => {
    writes++; entered.resolve(); await release.promise
    return cas(...args)
  }
  const request = { action: 'query', query: { kind: 'configuration' } }
  const reading = f.runtime.historyAction(who, 'root', request, control.signal)
  const reason = new Error('operator abandoned fixture history query')
  const outcome = reading.then(value => ({ value }), error => ({ error }))
  let next
  try {
    const reached = await Promise.race([entered.promise.then(() => 'cas'), outcome.then(() => 'done')])
    assert.equal(reached, 'cas')
    control.abort(reason)
    assert.equal(control.signal.reason, reason)
    next = f.runtime.serializePolicyPermission(async () => true)
    assert.equal(await Promise.race([next, tick(false)]), false, 'the FIFO still holds the issued history CAS')
  } finally {
    release.resolve()
    await Promise.allSettled([reading, next])
  }
  assert.deepEqual(await outcome, { error: reason })
  const after = await f.runtime.historyAction(who, 'root', request, signal())
  assert.equal(after.total, 2)
  assert.equal(writes, 1)
})

const { TypertGatewayService } = await loadSDK('@deepseek-ai/dsh-api-gateway')

async function warmMounted(t) {
  const samples = []
  const other = actualAgent('another-owner')
  const f = await mountedFixture(t, {
    futureNativeActivityKnown: true,
    runtimeCreated(_runtime, ports) { ports.reportConsumptionTiming = sample => samples.push(sample) },
    configureBeforeMount({ root, agents }) {
      root.session = createTestSession(root.id, [], root.session.header)
      agents.set(other.id, other)
    },
  })
  await f.saveEnabledFixturePolicy(policy())
  const controls = new core.WorkspaceControls(f.mounted.ports.controlsStorage, f.mounted.ports.authority)
  const otherView = await controls.ensureSession(operator.principalId, other.id)
  assert.equal(otherView.instance.ownerSessionId, other.id)
  const gateway = new TypertGatewayService(f.ctx, {})
  let step = 0
  async function admit() {
    samples.length = 0
    const decision = await f.ctx.waterfall('agent/pre-step', { agent: f.root, messages: [], turn: 1, step: ++step, signal: signal() },
      async () => ({ kind: 'enter', messages: [] }))
    assert.equal(decision.kind, 'enter')
    for (const message of decision.messages) f.root.session.append('user/message', message, { surfaceOp: 'append' })
    return samples.map(row => row.mode)
  }
  await admit()
  await admit()
  assert.deepEqual(await admit(), ['prepared-cache'], 'control: unchanged warm step is proved and reusable')
  return { ...f, other, admit, remote: (method, args) => gateway.invoke({ namespace: 'mattpocockControls', method, args, peer: f.peer, signal: signal() }) }
}

test('a history query with no backfill work preserves the prepared owner cut', async t => {
  const snapshots = session => session.ownEvents().filter(event => event.type === 'user/message' && event.data.source.kind === 'mattpocock-controls').length
  const f = await warmMounted(t)
  const seen = snapshots(f.root.session)
  const result = await f.remote('historyAction', { sessionId: f.root.id, request: { action: 'query', query: { kind: 'configuration' } } })
  assert.equal(result.sourceRefresh.status, 'current')
  assert.equal(result.total, 1)
  assert.equal((await f.remote('historyAction', { sessionId: f.root.id, request: { action: 'detail', historyIds: [result.rows[0].historyId] } })).rows.length, 1)
  assert.deepEqual(await f.admit(), ['prepared-cache'])
  assert.equal(snapshots(f.root.session), seen)
})

test('a settled grant without model-visible facts does not rebuild a verified cut', async t => {
  const f = await warmMounted(t)
  const grant = (sessionId, enabled, expectedRevision) => f.remote('grantPolicy', { sessionId, enabled, expectedRevision })
  const before = f.root.session.ownEvents().filter(event => event.type === 'user/message').length
  const noChange = await grant(f.other.id, false, 0)
  assert.equal(noChange.revision, 0)
  assert.deepEqual(await f.admit(), ['prepared-cache'])
  assert.equal((await grant(f.other.id, true, 0)).revision, 1)
  assert.deepEqual(await f.admit(), ['prepared-cache'], 'another owner grant has no automatic model fields')
  assert.equal((await grant(f.other.id, false, 1)).revision, 2)
  assert.deepEqual(await f.admit(), ['prepared-cache'])
  const changed = await grant(f.root.id, true, 2)
  assert.deepEqual(changed.grants, [{ sessionId: f.other.id, enabled: false }, { sessionId: f.root.id, enabled: true }])
  assert.deepEqual(await f.admit(), ['prepared-cache'])
  assert.equal((await grant(f.root.id, true, 3)).revision, 3)
  assert.deepEqual(await f.admit(), ['prepared-cache'])
  assert.deepEqual((await f.remote('readSession', { sessionId: f.root.id })).policyGrants, { ...changed, grants: [{ sessionId: f.root.id, enabled: true }] },
    'explicit authorized view sees its scoped live grant and aggregate CAS revision')
  assert.equal(f.root.session.ownEvents().filter(event => event.type === 'user/message').length, before)
})
