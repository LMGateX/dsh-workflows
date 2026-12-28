import assert from 'node:assert/strict'
import { test } from 'node:test'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const policy = { enabled: true, level: 'L1', grants: { lead: ['facts', 'link'], member: ['facts'], operator: [] } }
async function gateway(t, seedUnits, prepared) {
  const { loadSDK, mountedFixture, signal } = await import('./fixtures/runtime-host.mjs')
  const fixture = prepared ?? await mountedFixture(t, { seedUnits })
  const { TypertGatewayService } = await loadSDK('@deepseek-ai/dsh-api-gateway')
  const gateway = fixture.ctx.get('typertGateway') ?? new TypertGatewayService(fixture.ctx, {})
  const call = (method, input) => gateway.invoke({ namespace: 'workflowsControls', method, args: { input }, peer: fixture.peer, signal: signal() })
  const read = workspaceId => call('readDeliveryPolicy', { workspaceId })
  const save = (workspaceId, expectedRevision, policy, extra) => call('saveDeliveryPolicy', { workspaceId, expectedRevision, policy, confirmed: true, ...extra })
  return { read, save, fixture, takeover: workspaceId => call('readInboxSettings', { workspaceId }) }
}

test('operator delivery defaults, workspace denial and restore survive reopening without changing takeover', async t => {
  const { read, save, fixture } = await gateway(t)
  assert.equal((await read('W')).source, 'none')
  await save(null, 0, policy)
  assert.deepEqual((await read('W')).policy, policy)
  await save('W', 1, { ...policy, enabled: false })
  const cold = await gateway(t, fixture.snapshotUnits())
  const denied = await cold.read('W')
  assert.equal(denied.source, 'workspace')
  assert.equal(denied.policy.enabled, false)
  assert.deepEqual((await cold.save('W', 2, null)).policy, policy)
  assert.equal((await cold.read('W')).source, 'global')
  assert.equal((await cold.read(null)).revision, 3)
  assert.equal((await cold.takeover('W')).revision, 0)
})

test('policy writes reject unverified workspaces, missing confirmation, identities, invalid dependencies and stale revisions', async t => {
  const { read, save } = await gateway(t)
  await assert.rejects(read('unknown'), { code: 'unknown-workspace' })
  await assert.rejects(save('unknown', 0, policy), { code: 'unknown-workspace' })
  await assert.rejects(save(null, 0, policy, { confirmed: false }), { code: 'gateway/input-invalid' })
  await assert.rejects(save(null, 0, { ...policy, leadRef: 'borrowed' }), { code: 'gateway/input-invalid' })
  for (const grants of [{ lead: ['report'] }, { member: ['facts', 'link'] }, { operator: ['inboxUpdate'] }]) {
    await assert.rejects(save(null, 0, { ...policy, grants: { ...policy.grants, ...grants } }), { code: 'gateway/input-invalid' })
  }
  assert.equal((await read(null)).revision, 0)
  const races = await Promise.allSettled([save(null, 0, policy), save('W', 0, policy)])
  assert.equal(races.filter(r => r.status === 'fulfilled').length, 1)
  assert.equal(races.find(r => r.status === 'rejected').reason.code, 'revision-conflict')
  await assert.rejects(save('W', 0, null), { code: 'revision-conflict' })
  assert.equal((await read('W')).revision, 1)
})

test('denial watermarks track each reader across missed cuts, ignoring global edits masked by workspace grants', async () => {
  const root = process.env.DSH_MATTPOCOCK_BUNDLE_ROOT ?? join(import.meta.dirname, '..')
  const { inboxSettings } = await import(pathToFileURL(join(root, 'lib/controls/inbox-settings.js')))
  const rows = new Map()
  const settings = inboxSettings({ get: key => rows.get(key), async put(key, value) { rows.set(key, value) },
    async update(key, change) { rows.set(key, change(rows.get(key))) } })
  const save = (workspaceId, expectedRevision, policy) => settings.saveDelivery({ workspaceId, expectedRevision, policy, confirmed: true })
  const both = { ...policy, grants: { ...policy.grants, lead: ['inboxBody'], operator: ['inboxBody'] } }
  await save(null, 0, both)
  await save('W', 1, both)
  const before = settings.forWorkspace('W')
  await save(null, 2, { ...both, grants: { ...both.grants, operator: [] } })
  await save(null, 3, both)
  assert.equal(settings.forWorkspace('W').delivery.stamp, before.delivery.stamp)
  await save('W', 4, null)
  assert.deepEqual(settings.forWorkspace('W').delivery.lastDenied, { lead: 0, operator: 0, routeLead: 0 })
  assert.deepEqual(settings.forWorkspace('other').delivery.lastDenied, { lead: 0, operator: 3, routeLead: 0 })
  await save(null, 5, { ...both, grants: { ...both.grants, lead: [] } })
  await save('W', 6, both)
  assert.deepEqual(settings.forWorkspace('W').delivery.lastDenied, { lead: 6, operator: 0, routeLead: 6 })
  await save(null, 7, null)
  assert.deepEqual(settings.forWorkspace('other').delivery.lastDenied, { lead: 8, operator: 8, routeLead: 6 })
  assert.equal(before.valid(), false)
})

test('an existing assigned member gains the inherited tool after the owner cut, and loses it on revocation', async t => {
  const { setup } = await import('./fixtures/delivery-mounted.mjs')
  const { operator, signal } = await import('./fixtures/runtime-host.mjs')
  const f = await setup(t)
  const { save } = await gateway(t, undefined, f)
  const apply = (expectedRevision, command) => f.runtime.applyInstrument(operator, 'root', { workflowId: 'proof',
    operationId: 'setup-' + expectedRevision, expectedRevision, ...command }, signal())
  await apply(0, { action: 'put-workflow', value: { title: 'Test', axes: [] } })
  await apply(1, { action: 'put-task-reference', localTicketId: 'cut', value: { locator: 'claim', source: { kind: 'unverified' } } })
  const assigned = await f.execute('workflows_assign', { request: { sessionId: 'child', workflowId: 'proof', ticketIds: ['cut'] } })
  assert.notEqual(assigned.isError, true)
  const tool = () => f.ctx.tools.get('workflows_responsibility', f.child)
  assert.equal(tool(), undefined)
  await save(null, 0, policy)
  assert.ok(tool())
  const result = await f.execute('workflows_responsibility', { request: { action: 'capabilities' } }, f.child)
  assert.notEqual(result.isError, true, JSON.stringify(result.content))
  assert.equal(result.value.subject, 'member')
  assert.deepEqual(result.value.rights, ['facts'])
  await save('W', 1, { ...policy, enabled: false })
  assert.equal(tool(), undefined)
})
