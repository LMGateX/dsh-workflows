import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'

const list = { action: 'list' }
const inboxRights = ['inboxBody', 'inboxUpdate']
const inboxGrants = { lead: inboxRights, member: [], operator: inboxRights }
const legacyGrants = { lead: ['facts', 'inboxBody', 'inboxUpdate'], member: [],
  operator: ['facts', 'link', 'report', 'inboxBody', 'inboxUpdate'] }
const api = (rpc, sessionId) => (method, request = {}) => rpc(method, { input: { sessionId, request } })
const key = ({ itemId, version }) => ({ itemId, version })
const item = ({ itemId, version, messageId, sender, seq, state, stateRevision, blocks }) =>
  ({ itemId, version, messageId, sender, seq, state, stateRevision,
    digest: createHash('sha256').update(JSON.stringify(blocks)).digest('hex') })

export async function settle(ctx, parent, name) {
  const activation = await ctx.subagents.startActivation({ parent, name, provider: 'spawn', label: 'Review the sample',
    prompt: [{ type: 'text', text: 'Review this sample.' }], delivery: 'parent', signal: new AbortController().signal })
  try {
    assert.equal((await activation.result).stopReason, 'completed')
    await parent.whenIdle()
    return activation.childId
  } finally { await activation.dispose() }
}

async function enable(call, inboxOnly) {
  const grants = inboxOnly ? inboxGrants : legacyGrants
  const { leadRef, grantRevision, workspaceId, policyRevision } = await call('deliverySettings')
  assert.equal(grantRevision, 0)
  const command = { operationId: 'enable', leadRef, ...(workspaceId && { workspaceId, expectedPolicyRevision: policyRevision, confirmed: true }), expectedGrantRevision: 0, enabled: true, level: 'L0', grants }
  const saved = await call('configureDelivery', command)
  assert.equal(saved.enabled, true)
  assert.equal(saved.grantRevision, 1)
  return command
}

// One active grant, one explicitly revoked grant in the same workspace. No candidate writes the prior state.
export async function revokeDelivery(ctx, rpc, run, inboxOnly) {
  let revoked
  const session = await run('standard', undefined, async (turn, agent) => {
    await turn()
    const call = api(rpc, agent.id)
    const command = await enable(call, inboxOnly)
    const child = await settle(ctx, agent, 'withdrawn')
    const { items } = await call('inbox', list)
    assert.deepEqual(items.map(row => row.sender), [child])
    await call('configureDelivery', { ...command, operationId: 'revoke', expectedGrantRevision: 1, enabled: false })
    revoked = { settings: await call('deliverySettings'), version: key(items[0]) }
    assert.equal(revoked.settings.grantRevision, 2)
    assert.equal(revoked.settings.enabled, false)
    await denied(call, revoked.version)
  })
  return { ...revoked, session }
}

async function denied(call, version) {
  for (const request of [list, { ...list, versions: [version] }]) {
    await assert.rejects(call('inbox', request), error => /access-denied|unavailable|denied/.test(error.message + error.code))
  }
}

async function inboxSnapshot(call, archived) {
  const { leadRef, grantRevision, enabled, level, grants, startSeq } = await call('deliverySettings')
  const { items, complete, coverage } = await call('inbox', list)
  assert.equal(complete, true)
  assert.equal(coverage.startSeq, startSeq)
  const done = await call('inbox', { ...list, versions: [archived] })
  return { settings: { leadRef, grantRevision, enabled, level, grants, startSeq },
    inbox: items.map(item), archived: done.items.map(item) }
}

async function snapshot(call, archived, proxy, mode, handle) {
  const inbox = await inboxSnapshot(call, archived)
  const { rows } = await call('responsibility', handle ? { action: 'get', handle } : list)
  assert.equal(rows.length, 1)
  const [row] = rows
  const { links, exceptions } = row
  assert.equal(links.length, 1)
  if (mode !== 'lease') {
    for (const field of ['epoch', 'held', 'generation', 'lastGeneration']) {
      assert.equal(Object.hasOwn(row, field) || Object.hasOwn(links[0], field), false, field)
    }
  }
  assert.equal(exceptions.length, proxy ? 3 : 1)
  const { memberRef, delegationRef, delegationVersion, revision, slot, linkedAt } = links[0]
  return { ...inbox, ...(mode === 'lease' && { generation: row.generation }), exceptions,
    link: { memberRef, delegationRef, delegationVersion, revision, slot, linkedAt } }
}

async function seedResponsibility(ctx, call, enabled, documents, documentHandle) {
  const { rows, members } = await call('responsibility', list)
  const memberRef = members.find(row => row.name === 'reviewer')?.memberRef
  assert.ok(memberRef)
  const row = documentHandle ? rows.find(row => row.handle.localTicketId === documentHandle.localTicketId) : rows[0]
  if (documentHandle) {
    assert.deepEqual(row.handle, documentHandle)
    assert.ok(row.sourceToken)
  }
  const target = { handle: row.handle, ...(!documents && { generation: 2 }), slot: 'owner',
    ...(documentHandle && { expectedSource: row.sourceToken }) }
  const link = { ...target, action: 'link', operationId: 'delegate', expectedRevision: 0,
    value: { role: 'owner', memberRef, delegationRef: 'review', delegationVersion: '1', scopeRef: 'whole' } }
  assert.equal((await call('responsibility', link)).revision, 1)
  const report = { ...target, action: 'report', operationId: 'missing', expectedRevision: 1, expectedExceptionRevision: 0,
    exceptionId: 'missing', actionRef: 'read', causeRef: 'supply', consumerRef: memberRef,
    assertionRef: 'missing-source', evidenceRef: 'original', observation: 'gap' }
  assert.equal((await call('responsibility', report)).exceptionRevision, 1)
  // Only the previous package can create this legacy ambiguity: the operator
  // used the same actorRef as the lead, even when reporting for the lead.
  let proxy
  if (ctx.pluginPackages.packageOf('@lmgatex/dsh-workflows', ctx.baseUrl).version === '0.20.0') {
    proxy = { ...report, operationId: 'operator-pass', exceptionId: 'other', consumerRef: enabled.leadRef,
      observation: 'rechecked', result: 'passed', evidenceRef: 'operator', versionRef: 'v1' }
    assert.equal((await call('responsibility', proxy)).exceptionRevision, 1)
  }
  return { memberRef, link, report, proxy }
}

export async function seedDelivery(ctx, rpc, agent, state, child, { documents, documentHandle, inboxOnly }) {
  const call = api(rpc, agent.id)
  const enabled = await enable(call, inboxOnly)
  assert.deepEqual((await call('inbox', list)).items, [])
  const carry = { ...enabled, operationId: 'carry', expectedGrantRevision: 1, carryRefs: [state.noticeId] }
  const saved = await call('configureDelivery', carry)
  assert.equal(saved.grantRevision, 2)
  const { memberRef, link, report, proxy } = inboxOnly ? {}
    : await seedResponsibility(ctx, call, enabled, documents, documentHandle)
  const second = await settle(ctx, agent, 'second')
  const third = await settle(ctx, agent, 'third')
  let mismatch
  if (proxy) {
    const { members } = await call('responsibility', list)
    const consumerRef = members.find(row => row.name === 'second').memberRef
    mismatch = { ...report, operationId: 'old-slot', exceptionId: 'old-gap', consumerRef }
    assert.equal((await call('responsibility', mismatch)).exceptionRevision, 1)
  }
  const { items } = await call('inbox', list)
  assert.deepEqual(items.map(row => row.sender), [child, second, third])
  assert.equal(items[0].messageId, state.noticeId)
  assert.ok(items[0].seq < saved.startSeq && items[1].seq >= saved.startSeq)
  const notices = agent.session.ownEvents().filter(e => e.type === 'user/message' && e.data.source.kind === 'subagent-settled')
  assert.deepEqual(items.map(row => row.messageId), notices.map(e => e.data.id))
  assert.deepEqual(items.map(row => row.blocks), notices.map(e => e.data.content))
  const update = { action: 'update', operationId: 'process', changes: [
    { ...key(items[1]), expectedStateRevision: 0, to: 'done' },
    { ...key(items[2]), expectedStateRevision: 0, to: 'current' },
  ] }
  const receipt = await call('inbox', update)
  assert.deepEqual(receipt.results.map(row => row.status), ['applied', 'applied'])
  const archived = key(items[1])
  const before = inboxOnly ? await inboxSnapshot(call, archived)
    : await snapshot(call, archived, proxy, documents ? 'current' : 'lease', documentHandle)
  if (proxy) assert.equal(before.exceptions[1].status, 'rechecked')
  assert.deepEqual(before.inbox, [
    { ...item(items[2]), state: 'current', stateRevision: 1 }, { ...item(items[0]), state: 'pending', stateRevision: 0 },
  ])
  assert.deepEqual(before.archived, [{ ...item(items[1]), state: 'done', stateRevision: 1 }])
  if (inboxOnly) return { archived, before, update, receipt, carry }
  assert.equal(before.link.memberRef, memberRef)
  if (!documents) assert.equal(before.generation, 2)
  assert.equal(before.exceptions[0].status, 'no-return')
  return { archived, before, update, receipt, carry, link, report, ...(proxy && { proxy, mismatch }) }
}

// Evidence is not a new assignment or an exception verdict. Compare the historical
// reports with the actual old commands, including ambiguous operator rechecks.
async function verifyEvidence(call, delivery) {
  const { before, link, report, proxy, mismatch } = delivery
  const { history, next } = await call('deliverySettings', { action: 'evidence', handle: link.handle })
  assert.equal(next, null)
  assert.equal(history.length, 1)
  const [entry] = history
  const { reports, authorRef, ...fields } = entry
  assert.ok(authorRef)
  assert.deepEqual(fields, { historyId: '0', handle: link.handle, ...link.value, ...before.link, proposals: [] })
  assert.equal(reports.length, before.exceptions.length)
  for (const [i, command] of [report, proxy, mismatch].filter(Boolean).entries()) {
    const { action, operationId, handle, generation, expectedSource, slot, expectedRevision, expectedExceptionRevision, ...original } = command
    const { at, authorRef: reporter, ...actual } = reports[i]
    assert.equal(reporter, authorRef)
    assert.ok(Number.isSafeInteger(at))
    assert.deepEqual(actual, { ...original, revision: 1 })
  }
  if (proxy) {
    assert.equal(reports[1].consumerRef, before.settings.leadRef)
    assert.equal(reports[1].leadRecheck, undefined)
    assert.equal(before.exceptions[2].nextRef, mismatch.consumerRef)
  }
}

export async function restoreDelivery(rpc, saved) {
  const { revoked, session, delivery } = saved
  const { before, archived, update, receipt, carry, proxy } = delivery
  const call = api(rpc, session)
  const settings = await call('deliverySettings')
  assert.equal(settings.takeover, false)
  const legacy = !!delivery.link
  assert.equal(settings.canReadEvidence, legacy)
  const supportedRights = inboxRights
  assert.deepEqual(settings.supportedRights, supportedRights)
  const projected = inboxGrants
  const restored = { settings: { ...before.settings, grants: projected }, inbox: before.inbox, archived: before.archived }
  const read = () => inboxSnapshot(call, archived)
  assert.deepEqual(await read(), restored)
  if (legacy) await verifyEvidence(call, delivery)
  assert.equal(settings.source, 'session')
  assert.equal(settings.workspaceId, saved.workspace)
  assert.equal(settings.policyRevision, 0)
  const original = { ...carry, confirmed: true, workspaceId: saved.workspace, expectedPolicyRevision: 0 }
  assert.equal((await call('configureDelivery', original)).replayed, true)
  // Same session, current revision: historical rights cannot be minted again.
  await assert.rejects(call('configureDelivery', { ...original, grants: legacyGrants, operationId: 'new-grant',
    expectedGrantRevision: settings.grantRevision }), { code: 'invalid-input' })
  assert.deepEqual(await call('inbox', update), { ...receipt, replayed: true })
  if (proxy) {
    // A new operation writes the schema 2 receipt without changing the bookmark.
    const current = before.inbox.find(row => row.state === 'current')
    const keep = await call('inbox', { action: 'update', operationId: 'keep-current', changes: [
      { ...key(current), expectedStateRevision: current.stateRevision, to: 'current' },
    ] })
    assert.equal(keep.results[0].status, 'unchanged')
    assert.equal(keep.appliedRevision > receipt.appliedRevision, true)
  }
  assert.deepEqual(await read(), restored)
  const other = api(rpc, revoked.session)
  if (legacy) await verifyEvidence(call, delivery)
  await assert.rejects(other('deliverySettings', { action: 'evidence', handle: delivery.link?.handle ?? { workflowId: 'flow', localTicketId: 'legacy' } }), { code: 'access-denied' })
  assert.deepEqual(await other('deliverySettings'), { ...revoked.settings, takeover: false, supportedRights,
    grants: projected, canReadEvidence: false,
    workspaceId: saved.workspace, policyRevision: 0, source: 'session' })
  await denied(other, revoked.version)
}
