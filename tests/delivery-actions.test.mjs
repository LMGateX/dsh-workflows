import assert from 'node:assert/strict'
import test from 'node:test'
import { createHash } from 'node:crypto'
import legacy from './delivery-store-legacy.json' with { type: 'json' }
import { setup } from './fixtures/delivery-mounted.mjs'

// Build isolated historical state only. Read, authorization and revocation go through the real gateway.
const handle = legacy.responsibility.links[0].handle
const request = { action: 'evidence', handle }

async function reopen(t, allow) {
  const first = await setup(t)
  const { leadRef, workspaceId, policyRevision } = await first.invoke('deliverySettings')
  const command = { workspaceId, leadRef, confirmed: true, expectedPolicyRevision: policyRevision, enabled: true, level: 'L1',
    operationId: 'start', expectedGrantRevision: 0, grants: { lead: [], operator: [], member: [] } }
  await first.invoke('configureDelivery', command)
  const seed = first.snapshotUnits()
  const [row] = seed.get('workflows_delivery').values()
  row.grant.grants = { lead: ['facts'], operator: allow ? ['facts'] : [], member: ['facts'] }
  const canonical = input => Array.isArray(input) ? input.map(canonical) : typeof input === 'object' && input !== null
    ? Object.fromEntries(Object.keys(input).sort().map(key => [key, canonical(input[key])])) : input
  row.operations[0].configHash = createHash('sha256').update(JSON.stringify(canonical([row.identity, row.grant, row.intervals]))).digest('hex')
  const prior = structuredClone(legacy.responsibility.links[0])
  const link = { ...prior, epoch: 'delegation', taskSource: 'b'.repeat(64) }
  delete link.closed
  const reports = Array.from({ length: 120 }, (_, i) => ({ ...prior.reports[0], revision: i + 1, evidenceRef: '记录'.repeat(100) + i }))
  link.reports = reports
  row.responsibility.links.push(prior, link, { ...prior, handle: { ...handle, workflowId: 'other' }, delegationRef: 'hidden' })
  row.responsibility.runs.push({ memberRef: link.memberRef, runId: 'original', start: { at: 105, observedAt: 106, linkIndex: 1 },
    end: { at: 110, observedAt: 111, stopReason: 'cancelled' } },
  { memberRef: link.memberRef, runId: 'hidden', start: { at: 120, observedAt: 121, linkIndex: 2 } })
  const f = await setup(t, seed)
  return { ...f, reports, command: { ...command, operationId: 'revoke', expectedGrantRevision: 1 } }
}

test('only an authorized operator can recover an exact historical handle without consulting a task source', async t => {
  const f = await reopen(t, true)
  f.runtimePorts.readDeliverySource = async () => { throw new Error('not available') }
  const before = f.snapshotUnits().get('workflows_delivery')
  const settings = await f.invoke('deliverySettings')
  assert.equal(settings.canReadEvidence, true)
  assert.deepEqual(settings.grants, { lead: [], operator: [], member: [] })
  assert.deepEqual(f.names(), [])
  const read = extra => f.invoke('deliverySettings', { ...request, ...extra })
  const first = await read()
  assert.ok(first.next)
  assert.equal(first.grantRevision, 1)
  assert.deepEqual(first.history.map(link => link.historyId), ['0', '1'])
  assert.deepEqual(first.history[0].reports, legacy.responsibility.links[0].reports)
  assert.deepEqual(first.history[0].closed, legacy.responsibility.links[0].closed)
  assert.equal(first.history[0].runId, undefined)
  assert.equal(first.history[1].runId, 'original')
  assert.equal(first.history[1].stopReason, 'cancelled')
  const reports = []
  for (let page = first; page; page = page.next ? await read({ cursor: page.next }) : null) {
    assert.ok(Buffer.byteLength(JSON.stringify(page)) <= 65536)
    assert.doesNotMatch(JSON.stringify(page), /hidden|taskSource|epoch|activeRunId|nextActor/)
    for (const row of page.history) if (row.historyId === '1') reports.push(...row.reports)
    assert.ok(reports.length <= f.reports.length)
  }
  assert.deepEqual(reports, f.reports)
  const missing = { ...handle, localTicketId: 'unknown' }
  assert.deepEqual((await read({ handle: missing })).history, [])
  await assert.rejects(read({ handle: missing, cursor: first.next }))
  await assert.rejects(read({ action: 'list' }))
  await assert.rejects(f.invoke('deliverySettings', request, 'child'))
  await assert.rejects(f.invoke('responsibility', { action: 'report' }))
  assert.deepEqual(f.snapshotUnits().get('workflows_delivery'), before)
  await f.invoke('configureDelivery', f.command)
  await assert.rejects(read({ cursor: first.next }), { code: 'access-denied' })
  assert.equal((await f.invoke('deliverySettings')).canReadEvidence, false)
  const [after] = f.snapshotUnits().get('workflows_delivery').values()
  assert.deepEqual(after.responsibility, [...before.values()][0].responsibility)
})

test('legacy lead and member facts grants enable neither takeover nor operator evidence', async t => {
  const f = await reopen(t, false)
  await f.ctx.get('typertGateway').invoke({ namespace: 'workflowsControls', method: 'saveInboxSettings',
    args: { input: { workspaceId: 'W', enabled: true, expectedRevision: 0 } }, peer: f.peer })
  const settings = await f.invoke('deliverySettings')
  assert.equal(settings.takeover, false)
  assert.deepEqual(f.names(), [])
  await assert.rejects(f.invoke('inbox', { action: 'list' }), { code: 'access-denied' })
  await assert.rejects(f.invoke('deliverySettings', request), { code: 'access-denied' })
})
