import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadSDK, mountedFixture, operator, policy, signal } from './fixtures/runtime-host.mjs'
import { createTestSessionStore, mountTestSession } from './fixtures/session-sdk.mjs'

async function setup(t, seedUnits) {
  const f = await mountedFixture(t, { seedUnits, async configureBeforeMount({ ctx, root, child }) {
    root.session = await mountTestSession(ctx, createTestSessionStore(ctx), root.id, { cwd: '/fixture' })
    const observe = ctx.sessionQuery.observeSession.bind(ctx.sessionQuery)
    ctx.sessionQuery.observeSession = async id => id !== root.id ? observe(id) : { source: 'live', header: root.session.header,
      cursor: root.session.seq - 1, inheritedEventCount: root.session.inheritedEventCount,
      projections: { values: { agentTeam: { enabled: false }, subagentCatalog: [{ mode: 'continuable',
        id: child.id, name: 'assistant', createdAt: child.session.header.createdAt }] } }, [Symbol.dispose]() {} }
  } })
  await f.saveEnabledFixturePolicy(policy())
  const { TypertGatewayService } = await loadSDK('@deepseek-ai/dsh-api-gateway')
  const gateway = new TypertGatewayService(f.ctx, {})
  const invoke = (method, request = {}, sessionId = 'root') => gateway.invoke({ namespace: 'workflowsControls',
    method, args: { input: { sessionId, request } }, peer: f.peer, signal: signal() })
  const names = () => f.ctx.tools.getAll(f.root).map(t => t.name).filter(name => ['workflows_responsibility', 'workflows_inbox'].includes(name)).sort()
  return { ...f, invoke, names }
}

test('only the operator can open delivery for this instance; a facts grant does not open the inbox', async t => {
  const f = await setup(t)
  assert.deepEqual(f.names(), [])
  const before = await f.invoke('deliverySettings')
  assert.equal(before.enabled, false)
  assert.equal(before.grantRevision, 0)
  assert.equal(f.snapshotUnits().get('workflows_delivery')?.size ?? 0, 0)
  const command = { enabled: true, operationId: 'open-facts', leadRef: before.leadRef, expectedGrantRevision: 0, level: 'L0',
    grants: { lead: ['facts'], member: [], operator: [] } }
  await assert.rejects(f.invoke('configureDelivery', command, 'child'))
  await f.invoke('configureDelivery', command)
  assert.deepEqual(f.names(), ['workflows_responsibility'])
  await assert.rejects(f.invoke('responsibility', { action: 'list' }))
  const result = await f.execute('workflows_responsibility', { request: { action: 'list' } })
  assert.notEqual(result.isError, true, result.error?.message)
  assert.equal((await f.execute('workflows_responsibility', { request: command })).isError, true)
  assert.equal((await f.invoke('deliverySettings')).grantRevision, 1)
})

test('concurrent responsibility writes share one slot; role replacement blocks replay by the former assignee', async t => {
  const f = await setup(t)
  const handle = { workflowId: 'proof', localTicketId: 'cut' }
  const apply = (expectedRevision, command) => f.runtime.applyInstrument(operator, 'root', { workflowId: 'proof', operationId: 'setup-' + expectedRevision, expectedRevision, ...command }, signal())
  await apply(0, { action: 'put-workflow', value: { title: 'Test', axes: [] } })
  await apply(1, { action: 'put-task-reference', ...handle, value: { locator: 'claim', source: { kind: 'unverified' } } })
  const { leadRef } = await f.invoke('deliverySettings')
  const grants = { lead: ['facts', 'link'], member: ['facts', 'report'], operator: ['facts', 'link'] }
  await f.invoke('configureDelivery', { enabled: true, operationId: 'start', leadRef, expectedGrantRevision: 0, level: 'L0', grants })
  const read = () => f.invoke('responsibility', { action: 'get', handle })
  const initial = await read()
  const memberRef = initial.members.find(row => row.name === 'assistant').memberRef
  const link = { action: 'link', operationId: 'link', slot: 'owner', handle, generation: null, expectedRevision: 0,
    value: { role: 'owner', memberRef, delegationRef: 'ref', delegationVersion: '1', scopeRef: 'whole' } }
  const send = request => f.invoke('responsibility', request)
  const writes = await Promise.allSettled([send(link), send({ ...link, operationId: 'other' })])
  assert.equal(writes.filter(r => r.status === 'fulfilled').length, 1)
  const row = (await read()).rows[0]
  assert.equal(row.links.length, 1)
  const report = { action: 'report', operationId: 'observed', handle, generation: null, slot: 'owner', expectedRevision: 1,
    exceptionId: 'missing', expectedExceptionRevision: 0, actionRef: 'read', causeRef: 'source', consumerRef: memberRef,
    assertionRef: 'missing-doc', evidenceRef: 'initial', observation: 'gap' }
  const childReport = () => f.execute('workflows_responsibility', { request: report }, f.child)
  assert.equal((await childReport()).isError, true)
  assert.equal(f.ctx.tools.get('workflows_responsibility', f.child), undefined)
  const assigned = await f.execute('workflows_assign', { request: { sessionId: 'child', workflowId: 'proof', ticketIds: ['cut'] } })
  assert.notEqual(assigned.isError, true, assigned.error?.message)
  const posted = await childReport()
  assert.notEqual(posted.isError, true, posted.error?.message)
  assert.equal((await childReport()).value.replayed, true)
  await send({ ...link, action: 'supersede', operationId: 'new', expectedRevision: 1, expectedDelegationVersion: '1',
    value: { ...link.value, memberRef: leadRef, delegationVersion: '2' } })
  assert.equal((await childReport()).isError, true)
  const result = (await read()).rows[0]
  assert.equal(result.links[0].memberRef, leadRef)
  assert.equal(result.exceptions.length, 0)
  assert.equal(result.history[0].exceptions.length, 1)
})

test('request diagnostics expose prices and coverage but never author text or identities', async () => {
  const { deliveryMetrics } = await import('../src/controls/delivery-step.ts')
  const use = { skill: 'private-name', useId: 'private-use', reason: 'private-reason' }
  const actual = { mode: 'metered', measuredTokens: 8500, replacedTokens: 300, candidateTokens: 160, pendingTokens: 40,
    totalTokens: 8400, limitTokens: 8400, compressionTokens: 8000, answerTokens: 1000, windowTokens: 10000,
    errorTokens: 100, toolTokens: 500, text: 'private-body' }
  const sample = deliveryMetrics({ actual, uses: [use], provided: [], omitted: [use.skill] })
  assert.equal(sample.price.totalTokens, 8400)
  assert.equal(sample.price.limitTokens, 8400)
  assert.equal(sample.unwitnessed, 1)
  assert.doesNotMatch(JSON.stringify(sample), /private/)
  assert.equal(deliveryMetrics(undefined).price, null)
})

test('aggregate only first committed inbox actions; count unavailable clocks and separate untouched mail', async () => {
  const { firstDisposition } = await import('../src/controls/delivery-service.ts')
  const rows = [100, 200, null, 301, 150, 20].map((receivedAt, i) => ({ receivedAt, itemId: 'secret-' + i, version: 'private' }))
  const results = rows.slice(0, 5).map((row, i) => ({ ...row, stateRevision: i === 4 ? 2 : 1, status: i === 1 ? 'conflict' : 'applied' }))
  assert.deepEqual(firstDisposition(rows, results, 300), { applied: 3, known: 1, unknown: 2, totalMs: 200, maxMs: 200 })
  assert.deepEqual(firstDisposition(rows, [], 300), { applied: 0, known: 0, unknown: 0, totalMs: 0, maxMs: null })
})

test('work request measurements distinguish changed prefixes, retries, restored bytes and unreported usage', async () => {
  const { requestMeter } = await import('../src/controls/delivery-step.ts')
  const meter = requestMeter()
  const peer = { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'private' }] }
  const recovered = { role: 'user', id: 'recover', source: { kind: 'workflows-delivery', form: 'current' }, content: [{ type: 'text', text: 'secret' }] }
  const first = meter([peer], [], false)
  assert.equal(first.firstChanged, null)
  const next = meter([peer, recovered], [recovered], false)
  assert.equal(next.firstChanged, 1)
  assert.equal(next.recoveredBytes, Buffer.byteLength(JSON.stringify(recovered)))
  const retry = meter([recovered], [], true)
  assert.equal(retry.firstChanged, 0)
  assert.equal(retry.recoveredBytes, 0)
  assert.equal(retry.attempts, 3)
  assert.equal(retry.retries, 1)
  assert.equal(retry.uncachedInput, null)
  assert.equal(retry.usageUnknown, 3)
  assert.doesNotMatch(JSON.stringify([first, next, retry]), /private|secret/)
})
