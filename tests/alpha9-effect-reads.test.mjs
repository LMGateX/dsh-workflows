import assert from 'node:assert/strict'
import { test } from 'node:test'
import { actualAgent, caller, core, fixture, loadSDK, mountedFixture, operator, policy, signal } from './fixtures/runtime-host.mjs'
import { createTestSession } from './fixtures/session-sdk.mjs'

const workflow = { title: 'Reader', axes: [] }

test('an ordinary identity lookup failure does not claim a failed durability commit', async t => {
  const f = await fixture(t, { initialPolicy: policy(), known: true })
  const who = caller('root')
  await f.apply('put-workflow', { value: workflow })
  const samples = []
  f.ports.reportConsumptionTiming = sample => samples.push(sample)
  const first = await f.runtime.preStep(who, signal())
  assert.match(first[0]?.content[0]?.text, /Current runtime facts/)
  const read = f.instrumentStorage.read.bind(f.instrumentStorage)
  const compareAndSwap = f.instrumentStorage.compareAndSwap.bind(f.instrumentStorage)
  const outage = new Error('ordinary fixture identity read failure')
  let failed = false, writes = 0
  f.instrumentStorage.read = async (...args) => { if (!failed) { failed = true; throw outage } return read(...args) }
  f.instrumentStorage.compareAndSwap = (...args) => { writes++; return compareAndSwap(...args) }
  const unknown = await f.runtime.readSession(operator, 'root', signal())
  assert.equal(unknown.records, null)
  assert.equal(unknown.health.find(row => row.scope === 'records').status, 'unknown')
  assert.equal(failed, true)
  samples.length = 0
  const next = await f.runtime.preStep(who, signal())
  assert.deepEqual(samples.map(sample => sample.outcome), ['current'])
  assert.doesNotMatch(next.map(message => message.content[0].text).join(''), /durability-commit-failed/)
  await f.runtime.serializePolicyPermission(async () => {})
  const recovered = await f.runtime.readSession(operator, 'root', signal())
  assert.equal(recovered.records.businessRevision, 1)
  assert.equal(writes, 0)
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
  return { ...f, other, admit, remote: (method, args) => gateway.invoke({ namespace: 'workflowsControls', method, args, peer: f.peer, signal: signal() }) }
}

test('a history query with no backfill work preserves the prepared owner cut', async t => {
  const snapshots = session => session.ownEvents().filter(event => event.type === 'user/message' && event.data.source.kind === 'workflows-controls').length
  const f = await warmMounted(t)
  const seen = snapshots(f.root.session)
  const result = await f.remote('historyAction', { sessionId: f.root.id, request: { action: 'query', query: { kind: 'configuration' } } })
  assert.equal(result.sourceRefresh.status, 'current')
  assert.equal(result.total, 0, 'configuration saves cannot create new history')
  assert.deepEqual(await f.admit(), ['prepared-cache'])
  assert.equal(snapshots(f.root.session), seen)
})

test('a stale grant request has no effect on verified observations or authorized policy', async t => {
  const f = await warmMounted(t)
  const before = f.root.session.ownEvents().filter(event => event.type === 'user/message').length
  for (const sessionId of [f.other.id, f.root.id]) {
    await assert.rejects(f.remote('grantPolicy', { sessionId, enabled: true, expectedRevision: 0 }), { code: 'gateway/invocation-unavailable' })
    assert.deepEqual(await f.admit(), ['prepared-cache'])
  }
  assert.deepEqual((await f.remote('readSession', { sessionId: f.root.id })).policyGrants, { schemaVersion: 1, revision: 0, grants: [] })
  assert.equal(f.root.session.ownEvents().filter(event => event.type === 'user/message').length, before)
})
