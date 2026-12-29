import assert from 'node:assert/strict'
import { test } from 'node:test'
import { seedLegacyHistory, mountedFixture, loadSDK, signal, core, operator, policy } from './fixtures/runtime-host.mjs'

async function remote(t) {
  const f = await mountedFixture(t)
  const { TypertGatewayService } = await loadSDK('@deepseek-ai/dsh-api-gateway')
  const gateway = new TypertGatewayService(f.ctx, {})
  const invoke = (method = 'readSession', args = { sessionId: 'root' }) => gateway.invoke({
    namespace: 'workflowsControls', method, args, peer: f.peer, signal: signal(),
  })
  return { ...f, invoke }
}
test('mounted Remote reuses only a strictly validated immutable representation and keeps authorization before reuse', async t => {
  const f = await remote(t)
  const raw = core.parseHostJson({ sessionId: 'root', records: { decisions: [{ value: { question: 'complete' }, history: [{ value: { question: 'old' } }] }] } })
  let calls = 0
  f.runtime.readSession = async () => { calls++; return raw }
  const first = await f.invoke(), next = await f.invoke()
  assert.deepEqual(first, raw)
  assert.notEqual(first, raw, 'wire graph is detached')
  assert.equal(next, first, 'same validated immutable source does not copy its whole graph again')
  assert.equal(calls, 2, 'Runtime authorization/freshness is never cached by Remote')
  assert(Object.isFrozen(first.records.decisions[0].history))
  f.runtime.readSession = async () => { throw new core.ControlsError('access-denied', 'revoked') }
  await assert.rejects(f.invoke(), { code: 'access-denied' })
})
test('mounted Remote never caches mutable descendants and rejects frozen non-JSON inputs', async t => {
  const f = await remote(t)
  const mutable = Object.freeze({ child: { value: 'before' } })
  f.runtime.readSession = async () => mutable
  const first = await f.invoke()
  mutable.child.value = 'after'
  assert.equal((await f.invoke()).child.value, 'after')
  assert.equal(first.child.value, 'before')
  let getterCalls = 0
  const accessor = Object.freeze(Object.defineProperty({}, 'value', { enumerable: true, get() { getterCalls++; return 1 } }))
  const symbol = Object.freeze({ [Symbol('bad')]: 1 })
  const sparse = Object.freeze(new Array(1))
  const cycle = {}; cycle.self = cycle; Object.freeze(cycle)
  for (const bad of [accessor, symbol, sparse, cycle, Object.freeze({ n: NaN }), Object.freeze({ n: -0 }), Object.freeze({ n: 1n }), Object.freeze({ value: undefined }), Object.freeze({ value: new Date() })]) {
    f.runtime.readSession = async () => bad
    await assert.rejects(f.invoke(), { code: 'invalid-input' })
    await assert.rejects(f.invoke(), { code: 'invalid-input' })
  }
  assert.equal(getterCalls, 0)
})
test('mounted Remote keeps retained history lossless and separate from all live projections', async t => {
  const f = await remote(t)
  await f.saveEnabledFixturePolicy(policy(undefined, { display: { inputSummary: true } }))
  const seed = (operationId, expectedRevision, action, value, more = {}) => f.runtime.seedLegacyIdentity(operator, 'root', { operationId, expectedRevision, workflowId: 'flow', action, value, ...more }, signal())
  await seed('flow', 0, 'put-workflow', { title: 'Task', axes: [] })
  const reference = label => ({ source: { kind: 'unverified' }, locator: 'tasks:A', label })
  await seed('A1', 1, 'put-task-reference', reference('Old label'), { localTicketId: 'A' })
  await seed('A2', 2, 'put-task-reference', reference('Current label'), { localTicketId: 'A' })
  await seedLegacyHistory(f)
  const full = await f.runtime.readSession(operator, 'root', signal())
  const wire = await f.invoke()
  assert.equal(JSON.stringify(wire), JSON.stringify(full))
  assert.deepEqual(wire.records.taskReferences, [])
  assert.deepEqual(wire.records.workflows, [])
  assert.equal(wire.records.businessRevision, 3)
  assert.deepEqual(wire.records.changes, [])
  const progress = await f.invoke('readInputProgress', { sessionId: 'root' })
  assert.deepEqual(progress.records.workflows, [])
  const observed = await f.invoke('readObservedSession', { request: { sessionId: 'root' } })
  assert.equal(observed.status, 'current')
  assert.doesNotMatch(JSON.stringify([observed, wire, progress]), /Old label|Current label|tasks:A/)
  const history = request => f.invoke('historyAction', { sessionId: 'root', request })
  const page = await history({ action: 'query', query: { kind: 'task-reference' } })
  assert.equal(page.total, 2)
  const request = { action: 'detail', historyIds: page.rows.map(row => row.historyId) }
  const detail = await history(request)
  const retained = await f.runtime.historyAction(operator, 'root', request, signal())
  assert.equal(JSON.stringify(detail), JSON.stringify(retained))
  assert.deepEqual(detail.rows.map(row => row.snapshot.label), ['Old label', 'Current label'])
  assert.deepEqual(detail.rows.map(row => row.source.author), [operator, operator])
  assert.deepEqual(detail.rows.map(row => row.version), [2, 3])
  assert.notEqual(detail.rows[0].snapshot, retained.rows[0].snapshot)
  const flow = await history({ action: 'query', query: { kind: 'workflow' } })
  assert.equal(flow.rows[0].version, 1)
})
test('the authenticated Remote reads the owner but no longer exports identity writes', async t => {
  const f = await remote(t)
  await f.saveEnabledFixturePolicy(policy())
  assert.equal((await f.invoke()).records.businessRevision, 0)
  const command = { action: 'put-workflow', operationId: 'old-remote', expectedRevision: 0, workflowId: 'flow', value: { title: 'Old call', axes: [] } }
  await assert.rejects(f.invoke('applyInstrument', { sessionId: 'root', command }), { code: 'gateway/invocation-unavailable' })
  assert.equal((await f.invoke()).records.businessRevision, 0)
})
