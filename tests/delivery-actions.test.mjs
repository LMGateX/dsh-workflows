import assert from 'node:assert/strict'
import test from 'node:test'
import { bindTasks, caller, signal } from './fixtures/runtime-host.mjs'
import { setup } from './fixtures/delivery-mounted.mjs'

const tool = 'workflows_responsibility'
const handle = { workflowId: 'proof', localTicketId: 'cut' }
async function fixture(t) {
  const f = await setup(t)
  const { leadRef, workspaceId, policyRevision } = await f.invoke('deliverySettings')
  const configure = (expectedGrantRevision, grants) => f.invoke('configureDelivery', { workspaceId, expectedPolicyRevision: policyRevision, confirmed: true, enabled: true, leadRef,
    operationId: 'grant-' + expectedGrantRevision, expectedGrantRevision, level: 'L1', grants })
  const agent = async (request, child = false) => {
    const result = await f.execute(tool, { request }, child ? f.child : f.root)
    assert.notEqual(result.isError, true, result.error?.message)
    return result.value
  }
  return { ...f, leadRef, configure, agent }
}

test('facts alone allow capability discovery but not inquiry or proposal writes', async t => {
  const f = await fixture(t)
  await f.configure(0, { lead: ['facts', 'report'], member: [], operator: [] })
  const request = { action: 'capabilities' }
  const before = f.snapshotUnits().get('workflows_delivery')
  const caps = await f.agent(request)
  assert.equal(caps.kind, 'current')
  assert.equal(caps.subject, 'lead')
  assert.deepEqual(caps.rights, ['facts', 'report'])
  assert.equal(caps.linked, false)
  assert.equal(caps.hintLevel, 'L1')
  await assert.rejects(f.invoke('responsibility', request))
  for (const action of ['inquire', 'propose', 'delivery', 'decide', 'capabilities']) {
    assert.equal((await f.execute(tool, { request: { action, handle } })).isError, true)
  }
  assert.deepEqual(f.snapshotUnits().get('workflows_delivery'), before)
})

async function assigned(t, grants) {
  const f = await fixture(t)
  await bindTasks(f, handle.workflowId, [handle.localTicketId])
  await f.configure(0, grants)
  const { members, rows } = await f.agent({ action: 'get', handle })
  const memberRef = members.find(row => row.name === 'assistant').memberRef
  const expectedSource = rows[0].sourceToken
  assert.match(expectedSource, /^[a-f0-9]{64}$/)
  const target = { handle, slot: 'owner', expectedRevision: 1, expectedSource }
  const value = { role: 'owner', memberRef, delegationRef: 'private-reference', delegationVersion: '1', scopeRef: 'panel' }
  await f.agent({ ...target, action: 'link', operationId: 'link', expectedRevision: 0, value })
  const assigned = await f.execute('workflows_assign', { request: { sessionId: 'child', workflowId: 'proof', ticketIds: ['cut'] } })
  assert.notEqual(assigned.isError, true, assigned.error?.message)
  return { ...f, target, value, memberRef }
}

test('a new source with the same handle inherits neither ownership, inquiry, child access nor receipts', async t => {
  const f = await assigned(t, { lead: ['facts', 'link', 'inquire'], operator: ['facts'], member: ['facts', 'report'] })
  const get = { action: 'get', handle }
  assert.equal((await f.agent(get, true)).rows[0].links.length, 1)
  await f.runtime.deliveryMap(caller('root'), 'root', { action: 'unmap', operationId: 'remove',
    expectedRevision: 1, batch: 'Fixture0' }, signal())
  await bindTasks(f, handle.workflowId, [handle.localTicketId])
  const before = f.snapshotUnits().get('workflows_delivery')
  const row = (await f.agent(get)).rows[0]
  assert.deepEqual(row.links, [])
  assert.deepEqual(row.history, [])
  assert.equal((await f.agent({ action: 'inquire', scopeRef: 'panel' })).status, 'unknown')
  assert.equal((await f.execute(tool, { request: get }, f.child)).isError, true)
  const link = { ...f.target, action: 'link', operationId: 'link', expectedRevision: 0, value: f.value }
  assert.equal((await f.execute(tool, { request: link })).isError, true)
  const archived = (await f.invoke('responsibility', get)).rows[0].history
  assert.equal(archived[0].legacy, true)
  assert.equal(archived[0].delegationRef, 'private-reference')
  assert.deepEqual(f.snapshotUnits().get('workflows_delivery'), before)
  const renewed = await f.execute('workflows_assign', { request: { sessionId: 'child', workflowId: 'proof', ticketIds: ['cut'] } })
  assert.notEqual(renewed.isError, true, renewed.error?.message)
  assert.deepEqual((await f.agent({ action: 'list' }, true)).rows, [])
  assert.notEqual(row.sourceToken, f.target.expectedSource)
  for (const expectedSource of [f.target.expectedSource, undefined, 'malformed']) {
    const draft = { ...link, operationId: 'stale-empty', expectedSource }
    if (expectedSource === undefined) delete draft.expectedSource
    assert.equal((await f.execute(tool, { request: draft })).isError, true)
  }
  assert.deepEqual(f.snapshotUnits().get('workflows_delivery'), before)
  await f.agent({ ...link, expectedSource: row.sourceToken, operationId: 'renew' })
  const newRow = (await f.agent(get, true)).rows[0]
  assert.equal(newRow.links[0].revision, 1)
  assert.deepEqual(newRow.history, [])
  const staleEnd = { ...f.target, action: 'end', operationId: 'late-first-end', expectedDelegationVersion: '1' }
  const staleReport = { ...f.target, action: 'report', operationId: 'late-first-report', consumerRef: f.memberRef,
    exceptionId: 'missing', expectedExceptionRevision: 0, actionRef: 'build', causeRef: 'A', assertionRef: 'read',
    evidenceRef: 'prior', observation: 'gap' }
  const committed = f.snapshotUnits().get('workflows_delivery')
  assert.equal((await f.execute(tool, { request: staleEnd })).isError, true, 'A must not close B on first delivery')
  assert.equal((await f.execute(tool, { request: staleReport }, f.child)).isError, true, 'A must not report on B')
  assert.deepEqual(f.snapshotUnits().get('workflows_delivery'), committed)
  assert.doesNotMatch(JSON.stringify(newRow), /taskSource/)
  const currentReport = { ...staleReport, expectedSource: newRow.sourceToken, operationId: 'current-first-report' }
  assert.equal((await f.agent(currentReport, true)).exceptionRevision, 1)
  assert.equal((await f.agent({ ...staleEnd, expectedSource: row.sourceToken, operationId: 'current-end' })).changed, true)
})

test('a direct member cannot focus another mapped handle held by the same member', async t => {
  const f = await assigned(t, { lead: ['facts', 'link'], operator: [], member: ['facts'] })
  const second = { ...handle, localTicketId: 'outside' }
  await bindTasks(f, second.workflowId, [second.localTicketId])
  const [outside] = (await f.agent({ action: 'get', handle: second })).rows
  await f.agent({ ...f.target, action: 'link', handle: second, expectedSource: outside.sourceToken, operationId: 'outside', expectedRevision: 0, value: f.value })
  assert.deepEqual((await f.agent({ action: 'list' }, true)).rows.map(r => r.handle), [handle])
  const denied = await f.execute(tool, { request: { action: 'get', handle: second } }, f.child)
  assert.equal(denied.isError, true)
})

test('directed inquiries return only a unique current scope, never the directory or private delegation', async t => {
  const grants = { lead: ['facts', 'link', 'inquire'], operator: ['facts', 'inquire'], member: ['facts', 'inquire'] }
  const f = await assigned(t, grants)
  const request = { action: 'inquire', scopeRef: 'panel' }
  const before = f.snapshotUnits().get('workflows_delivery')
  const self = await f.agent(request, true)
  for (const result of [self, await f.agent({ action: 'inquire', handle }), await f.invoke('responsibility', request)]) {
    assert.equal(result.status, 'matched')
    assert.deepEqual(result.summary, { role: 'owner', slot: 'owner', scopeRef: 'panel', delegationVersion: '1', revision: 1,
      contact: result === self ? 'self' : 'directory' })
    assert.doesNotMatch(JSON.stringify(result), /private-reference|memberRef|assistant/)
  }
  for (const selector of [{ scopeRef: 'absent' }, { handle: { ...handle, localTicketId: 'outside' } }]) {
    const result = await f.agent({ action: 'inquire', ...selector }, true)
    assert.equal(result.status, 'unknown')
    assert.equal(result.summary, undefined)
  }
  assert.deepEqual(f.snapshotUnits().get('workflows_delivery'), before)
  await f.configure(1, { ...grants, member: ['facts'] })
  assert.equal((await f.execute(tool, { request }, f.child)).isError, true)
})

test('proposal and decision require separate actors and current grants even on replay', async t => {
  const grants = { lead: ['facts', 'link', 'decide', 'delivery'], operator: ['facts', 'report'],
    member: ['facts', 'report', 'propose', 'delivery'] }
  const f = await assigned(t, grants)
  const { memberRef, target } = f
  const request = { ...target, exceptionId: 'missing' }
  const post = { ...request, action: 'report', operationId: 'gap', expectedExceptionRevision: 0, actionRef: 'build',
    causeRef: 'shared', consumerRef: memberRef, assertionRef: 'rebuild', evidenceRef: 'failure', observation: 'gap' }
  assert.equal((await f.agent(post, true)).exceptionRevision, 1)
  const base = { ...request, expectedExceptionRevision: 1 }
  const proposal = { ...base, action: 'propose', operationId: 'request', expectedProposalRevision: 0, proposalRef: 'fix',
    roleNeed: 'producer', scopeRef: 'panel', basisRef: 'trace', returnWhen: { kind: 'build', ref: 'ready' }, recheckRef: 'rebuild' }
  const decide = { ...base, action: 'decide', operationId: 'decision', expectedProposalRevision: 1, decision: 'approve',
    scopeRef: 'panel', basisRef: 'verified', conditionRef: 'isolated' }
  const before = f.snapshotUnits().get('workflows_delivery')
  await assert.rejects(f.invoke('responsibility', proposal))
  assert.equal((await f.execute(tool, { request: proposal })).isError, true)
  assert.equal((await f.execute(tool, { request: decide }, f.child)).isError, true)
  assert.deepEqual(f.snapshotUnits().get('workflows_delivery'), before)
  const proposed = await f.agent(proposal, true)
  assert.equal(proposed.proposalRevision, 1)
  assert.equal(proposed.kind, 'receipt')
  assert.equal((await f.agent(proposal, true)).replayed, true)
  const result = await f.agent(decide)
  assert.equal(result.proposalRevision, 2)
  const get = { action: 'get', handle }
  const exception = (await f.agent(get, true)).rows[0].exceptions[0]
  assert.equal(exception.followup, 'return-due')
  assert.equal(exception.decision.decision, 'approve')
  const sent = { ...base, action: 'delivery', operationId: 'sent', expectedProposalRevision: 2, stage: 'decision', state: 'sent', eventRef: 'outbound' }
  assert.equal((await f.agent(sent)).proposalRevision, 3)
  assert.equal((await f.agent(get)).rows[0].exceptions[0].followup, 'return-due')
  const received = { ...sent, operationId: 'received', expectedProposalRevision: 3, state: 'received', eventRef: 'inbound' }
  assert.equal((await f.agent(received, true)).proposalRevision, 4)
  await f.configure(1, { ...grants, member: ['facts', 'report'] })
  const revoked = f.snapshotUnits().get('workflows_delivery')
  for (const command of [proposal, received]) assert.equal((await f.execute(tool, { request: command }, f.child)).isError, true)
  assert.deepEqual(f.snapshotUnits().get('workflows_delivery'), revoked)
  const cold = await setup(t, f.snapshotUnits())
  cold.runtimePorts.readDeliverySource = f.runtimePorts.readDeliverySource
  const current = (await cold.invoke('responsibility', get)).rows[0].exceptions[0]
  assert.equal(current.proposalRevision, 4)
  assert.equal(current.followup, 'owner-action')
  assert.notEqual(current.status, 'rechecked')
})

test('the operator shares the directory cut, never the lead identity for personal assertions', async t => {
  const f = await assigned(t, { lead: ['facts', 'link'], operator: ['facts', 'report', 'inquire'], member: [] })
  const call = request => f.invoke('responsibility', request)
  await f.agent({ action: 'link', handle, expectedSource: f.target.expectedSource, expectedRevision: 0, slot: 'coordinator', operationId: 'coordinate',
    value: { ...f.value, role: 'coordinator', memberRef: f.leadRef } })
  const before = f.snapshotUnits().get('workflows_delivery')
  assert.equal((await call({ action: 'capabilities' })).linked, false)
  assert.equal((await call({ action: 'inquire', handle })).status, 'unknown', 'two slots are ambiguous')
  const contact = await call({ action: 'inquire', handle, slot: 'coordinator' })
  assert.notEqual(contact.summary.contact, 'self')
  await assert.rejects(call({ ...f.target, slot: 'coordinator', exceptionId: 'review', expectedExceptionRevision: 0,
    action: 'report', operationId: 'not-lead', observation: 'rechecked', result: 'passed', versionRef: 'v1',
    consumerRef: f.leadRef, actionRef: 'a', causeRef: 'c', assertionRef: 'test', evidenceRef: 'e' }))
  assert.deepEqual(f.snapshotUnits().get('workflows_delivery'), before)
})

test('consumers act through their own slots; an owner and a separate reviewer clear only their own checks', async t => {
  const f = await assigned(t, { lead: ['facts', 'link', 'report'], operator: ['facts', 'report'], member: ['facts', 'report'] })
  const lead = f.leadRef, owner = f.memberRef
  await f.agent({ ...f.target, action: 'link', operationId: 'review', expectedRevision: 0, slot: 'review',
    value: { ...f.value, memberRef: lead, role: 'reviewer' } })
  const report = { ...f.target, action: 'report', exceptionId: 'common', observation: 'gap', expectedExceptionRevision: 0,
    actionRef: 'compile', causeRef: 'library', assertionRef: 'output', evidenceRef: 'trace', consumerRef: lead, operationId: 'mismatch' }
  const before = f.snapshotUnits().get('workflows_delivery')
  for (const agent of [f.root, f.child]) assert.equal((await f.execute(tool, { request: report }, agent)).isError, true)
  await assert.rejects(f.invoke('responsibility', report))
  assert.deepEqual(f.snapshotUnits().get('workflows_delivery'), before)
  const mine = { ...report, operationId: 'owner-gap', consumerRef: owner }
  const theirs = { ...report, operationId: 'review-gap', slot: 'review' }
  for (const request of [mine, theirs]) assert.equal((await f.invoke('responsibility', request)).exceptionRevision, 1)
  const check = request => ({ ...request, operationId: request.operationId + '-check', expectedExceptionRevision: 1,
    observation: 'rechecked', versionRef: 'v2', result: 'passed', evidenceRef: 'build' })
  const read = async child => (await f.agent({ action: 'get', handle }, child)).rows[0].exceptions
  assert.deepEqual((await read(true)).map(e => e.slot), ['owner'])
  assert.equal((await f.execute(tool, { request: check(theirs) }, f.child)).isError, true)
  assert.equal((await f.execute(tool, { request: check(mine) })).isError, true)
  await f.agent(check(theirs))
  assert.deepEqual((await read()).map(e => e.status), ['no-return', 'rechecked'])
  await f.agent(check(mine), true)
  assert.deepEqual((await read()).map(e => e.status), ['rechecked', 'rechecked'])
})
