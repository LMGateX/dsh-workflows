import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHash } from 'node:crypto'
import { mountedFixture, sdk, policy, signal, loadSDK } from './fixtures/runtime-host.mjs'
import { operatorPeer } from './fixtures/peer.mjs'

const options = { skip: !process.env.DSH_CONTROLS_HOST_ROOT }
const stateUnit = 'workflows_supervision_state_' + createHash('sha256').update('root').digest('hex').slice(0, 32)
const configUnit = 'workflows_supervision_config'
const at = Date.UTC(2026, 0, 2)
const retained = { schemaVersion: 1, revision: 2, ownerSessionId: 'root', workspaceId: 'W', createdAt: at,
  lastScheduledAt: at, lastSuspicionAt: null, consecutiveOnTrack: 0, backoffUntil: null,
  hourKey: '2026-01-02T00', hourCalls: 1, dailyKey: '2026-01-02', dailyCalls: 1, dailyTokens: 321,
  episodes: [{ episodeId: 'legacy', ownerSessionId: 'root', ticketId: 'T1', research: true, at, trigger: 'scheduled',
    verdict: 'uncertain', severity: 'concern', observed: 'retained observation', possibleIssue: 'check', confidence: 0.6,
    delivery: 'card', evidence: { events: 1, productWrites: 1, supportWrites: 0, productFiles: ['src/old.ts'],
      supportFiles: [], noProductHours: 0, rootsConfigured: true } }],
}

test('enabled legacy supervision cannot observe tool activity, call a reviewer or deliver new episodes', options, async t => {
  const config = { schemaVersion: 1, revision: 1, defaults: { enabled: true, dryRun: false, checkIntervalMinutes: 20,
    scheduledIntervalMinutes: 60, fastWindowMinutes: 90, deliverableRoots: ['src'], supportRoots: ['notes'],
    reviewer: { routeMode: 'explicit', provider: 'fixture', model: 'fixture' } }, workspaceOverrides: {} }
  const reviews = [], injected = []
  const seedUnits = new Map([[configUnit, new Map([['state', config]])], [stateUnit, new Map([['state', retained]])]])
  const f = await mountedFixture(t, { seedUnits, configureBeforeMount({ ctx, root }) {
    root.inject = message => injected.push(message)
    ctx.provide('llm', { async *stream(request) {
      reviews.push(request)
      yield { type: 'text-delta', text: JSON.stringify({ verdict: 'suspicion', severity: 'alert', observed: 'burst', possibleIssue: 'check', confidence: 0.6 }) }
    } })
  } })
  await f.saveEnabledFixturePolicy(policy())
  let clock = Date.now()
  t.mock.method(Date, 'now', () => clock)
  const allowed = Object.freeze({ kind: 'accept' })
  const post = async (callId, path, name = 'write') => {
    const result = Object.freeze({ isError: false, value: null, content: [] })
    const decision = await f.ctx.waterfall('tools/post-execute', { agent: f.root, signal: signal(), name, callId, arguments: { path } }, result, async () => allowed)
    assert.equal(decision, allowed)
  }
  await post('product-write', 'src/first.ts')
  await new Promise(resolve => setImmediate(resolve))
  clock += 4 * 3_600_000
  for (let i = 0; i < 10; i++) await post('support-' + i, 'notes/report-' + i + '.md')
  clock += 20 * 60_000
  await post('next-check', 'notes/read', 'read')
  await new Promise(resolve => setImmediate(resolve))
  const registered = f.ctx.tools.get('workflows_audit') !== undefined
  await f.mounted.dispose()
  assert.equal(reviews.length, 0)
  assert.equal(registered, false)
  assert.deepEqual(injected, [])
  for (const [name, rows] of seedUnits) {
    assert.equal(f.openedUnits.has(name), false, 'no background read of ' + name)
    assert.deepEqual(f.snapshotUnits().get(name), rows)
  }
})

test('only an authorized operator can read the preserved owner evidence and losing access blocks rereads', options, async t => {
  const { TypertGatewayService } = await loadSDK('@deepseek-ai/dsh-api-gateway')
  const f = await mountedFixture(t, { seedUnits: new Map([[stateUnit, new Map([['state', retained]])]]) })
  const gateway = new TypertGatewayService(f.ctx, {})
  const read = (peer = f.peer) => gateway.invoke({ namespace: 'workflowsControls', method: 'readSupervision', args: { sessionId: 'root' }, peer, signal: signal() })
  await f.saveEnabledFixturePolicy(policy())
  await assert.rejects(read(operatorPeer(f.ctx, { id: 'other' })), { code: 'access-denied' })
  assert.equal(f.openedUnits.has(stateUnit), false)
  assert.deepEqual(await read(), retained)
  await assert.rejects(f.runtime.withSupervisionOwner({ kind: 'agent', principalId: 'agent:root', sessionId: 'root' },
    'root', signal(), () => assert.fail('an agent must not reach the owner evidence')), { code: 'access-denied' })
  await f.saveEnabledFixturePolicy({ ...policy(), extensionEnabled: false }, 1)
  await assert.rejects(read(), { code: 'feature-disabled' })
  assert.deepEqual(f.snapshotUnits().get(stateUnit).get('state'), retained)
})

const marker = 'SYNTHETIC_PRIVATE_BACKEND_VALUE'
const modelRead = f => f.execute('workflows_recommendation', { request: { action: 'prepare' } })
test('typed model adapter hides backend payload but preserves real abort and native tool output', options, async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const failure = new Error('backend failure ' + marker)
  Object.assign(failure, { code: marker, reason: marker })
  f.runtime.deliveryMap = async () => { throw failure }
  const response = await modelRead(f)
  assert.equal(response.isError, true)
  assert.equal(JSON.stringify(response).includes(marker), false)
  const abort = new Error('caller abort identity')
  const controller = new AbortController()
  f.runtime.deliveryMap = async () => { controller.abort(abort); throw failure }
  const tool = f.ctx.tools.get('workflows_recommendation')
  await assert.rejects(tool.execute({ request: { action: 'prepare' } }, { agent: f.root, signal: controller.signal, concludeTurn() {}, deferContext() {} }), error => error === abort)
  f.ctx.tools.register(sdk.defineTool({ name: 'fixture_native_failure', description: 'Independent native tool fixture', parameters: {},
    output: { schema: { type: 'json' }, render: () => [] }, async execute() { throw failure } }))
  const native = await f.execute('fixture_native_failure')
  assert.equal(native.isError, true)
  assert.match(native.error.message, new RegExp(marker))
})
