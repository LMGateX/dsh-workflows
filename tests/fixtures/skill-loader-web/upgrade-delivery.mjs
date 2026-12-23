import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'

const list = { action: 'list' }
const grants = { lead: ['facts', 'inboxBody', 'inboxUpdate'], member: [],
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

async function enable(call) {
  const { leadRef, grantRevision, workspaceId, policyRevision } = await call('deliverySettings')
  assert.equal(grantRevision, 0)
  const command = { operationId: 'enable', leadRef, ...(workspaceId && { workspaceId, expectedPolicyRevision: policyRevision, confirmed: true }), expectedGrantRevision: 0, enabled: true, level: 'L0', grants }
  const saved = await call('configureDelivery', command)
  assert.equal(saved.enabled, true)
  assert.equal(saved.grantRevision, 1)
  return command
}

// One active grant, one explicitly revoked grant in the same workspace. No candidate writes the prior state.
export async function revokeDelivery(ctx, rpc, run) {
  let revoked
  const session = await run('standard', undefined, async (turn, agent) => {
    await turn()
    const call = api(rpc, agent.id)
    const command = await enable(call)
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

async function snapshot(call, archived, proxy) {
  const { leadRef, grantRevision, enabled, level, grants, startSeq } = await call('deliverySettings')
  const { items, complete, coverage } = await call('inbox', list)
  assert.equal(complete, true)
  assert.equal(coverage.startSeq, startSeq)
  const done = await call('inbox', { ...list, versions: [archived] })
  const { rows } = await call('responsibility', list)
  assert.equal(rows.length, 1)
  const [{ links, generation, exceptions }] = rows
  assert.equal(links.length, 1)
  assert.equal(exceptions.length, proxy ? 3 : 1)
  const { memberRef, delegationRef, delegationVersion, revision, slot, linkedAt } = links[0]
  return { settings: { leadRef, grantRevision, enabled, level, grants, startSeq },
    inbox: items.map(item), archived: done.items.map(item), generation, exceptions,
    link: { memberRef, delegationRef, delegationVersion, revision, slot, linkedAt } }
}

export async function seedDelivery(ctx, rpc, agent, state, child) {
  const call = api(rpc, agent.id)
  const enabled = await enable(call)
  assert.deepEqual((await call('inbox', list)).items, [])
  const carry = { ...enabled, operationId: 'carry', expectedGrantRevision: 1, carryRefs: [state.noticeId] }
  const saved = await call('configureDelivery', carry)
  assert.equal(saved.grantRevision, 2)
  const { rows, members } = await call('responsibility', list)
  const memberRef = members.find(row => row.name === 'reviewer')?.memberRef
  assert.ok(memberRef)
  const target = { handle: rows[0].handle, generation: 2, slot: 'owner' }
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
  const before = await snapshot(call, archived, proxy)
  if (proxy) assert.equal(before.exceptions[1].status, 'rechecked')
  assert.deepEqual(before.inbox, [
    { ...item(items[2]), state: 'current', stateRevision: 1 }, { ...item(items[0]), state: 'pending', stateRevision: 0 },
  ])
  assert.deepEqual(before.archived, [{ ...item(items[1]), state: 'done', stateRevision: 1 }])
  assert.equal(before.link.memberRef, memberRef)
  assert.equal(before.generation, 2)
  assert.equal(before.exceptions[0].status, 'no-return')
  return { archived, before, update, receipt, carry, link, report, ...(proxy && { proxy, mismatch }) }
}

export async function restoreDelivery(rpc, saved) {
  const { revoked, session, delivery } = saved
  const { before, archived, update, receipt, carry, link, report, proxy, mismatch } = delivery
  const call = api(rpc, session)
  const settings = await call('deliverySettings')
  assert.equal(settings.takeover, false)
  const supportedRights = ['facts', 'link', 'report', 'inboxBody', 'inboxUpdate', 'propose', 'decide', 'delivery', 'inquire']
  assert.deepEqual(settings.supportedRights, supportedRights)
  const restored = { ...before, exceptions: [{ ...before.exceptions[0], proposalRevision: 0, startEvidence: 'unknown',
    responsibleOwner: before.link.memberRef, nextActor: 'owner' }] }
  if (proxy) {
    restored.exceptions.push({ ...before.exceptions[1], proposalRevision: 0, startEvidence: 'unknown',
      responsibleOwner: before.link.memberRef, status: 'review-receipt', nextActor: 'consumer', nextRef: settings.leadRef, recheckRoute: 'lead' })
    await assert.rejects(call('responsibility', proxy), error => /access-denied|denied/.test(error.message + error.code))
    const { nextRef, ...old } = before.exceptions[2]
    assert.equal(nextRef, mismatch.consumerRef)
    restored.exceptions.push({ ...old, proposalRevision: 0, startEvidence: 'unknown',
      responsibleOwner: before.link.memberRef, status: 'legacy-review', recheckRoute: 'manual' })
    assert.equal((await call('responsibility', mismatch)).replayed, true)
    await assert.rejects(call('responsibility', { ...mismatch, operationId: 'retry-as-new', expectedExceptionRevision: 1,
      observation: 'received', evidenceRef: 'another' }), error => /access-denied|denied/.test(error.message + error.code))
  }
  assert.deepEqual(await snapshot(call, archived, proxy), restored)
  assert.equal(settings.source, 'session')
  assert.equal(settings.workspaceId, saved.workspace)
  assert.equal(settings.policyRevision, 0)
  assert.equal((await call('configureDelivery', { ...carry, confirmed: true, workspaceId: saved.workspace, expectedPolicyRevision: 0 })).replayed, true)
  assert.equal((await call('responsibility', link)).replayed, true)
  assert.equal((await call('responsibility', report)).replayed, true)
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
  assert.deepEqual(await snapshot(call, archived, proxy), restored)
  const other = api(rpc, revoked.session)
  assert.deepEqual(await other('deliverySettings'), { ...revoked.settings, takeover: false, supportedRights,
    workspaceId: saved.workspace, policyRevision: 0, source: 'session' })
  await denied(other, revoked.version)
}
