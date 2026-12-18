import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fixture, mountedFixture, caller, operator, policy, signal } from './fixtures/runtime-host.mjs'

const facts = messages => {
  assert.equal(messages.length, 1)
  return JSON.parse(messages[0].content[0].text.split('Current runtime facts (null means unavailable/unknown, not zero):\n')[1])
}
const value = result => {
  assert.notEqual(result.isError, true, result.error?.message)
  assert.deepEqual(result.value, JSON.parse(result.content.find(part => part.type === 'text').text))
  return result.value
}

for (const [storage, category] of [['instrumentStorage', 'records'], ['windowStorage', 'windows']]) {
  test('runtime ' + category + ' source failure cannot publish derived obligations as known-empty', async t => {
    const f = await fixture(t, { initialPolicy: policy(), known: true })
    await f.read() // establish real identity, authorization and healthy source before the read failure
    t.mock.method(f[storage], 'read', async () => { throw new Error('synthetic-' + category + '-source-failure') })
    const [notice] = await f.runtime.preStep(caller('root'), signal(), [], 'source-failed:' + category)
    assert.match(notice.content[0].text, /^Instrument state unknown: snapshot-read-failed/)
    assert.doesNotMatch(notice.content[0].text, /synthetic-|Current runtime facts/)
    await f.runtime.serializePolicyPermission(async () => {})
    const view = await f.read()
    assert.equal(view[category], null)
    assert.ok(view.health.some(row => row.scope === category && row.status === 'unknown'))
    assert.deepEqual(view.pendingRelease, [], 'absence is qualified by the failed source health')
  })
}

// Real Runtime/record/policy and mounted current-read seam, synthetic business data only.
// This proves the injected recovery locator works for its actual assigned consumer, not
// that a live model adopts or that the production GUI/SDK has changed.
test('assigned consumption recovers a real candidate ahead of old awaits through its authorized current locator', async t => {
  const f = await mountedFixture(t, { futureNativeActivityKnown: true })
  await f.saveEnabledFixturePolicy(policy())
  const initial = await f.runtime.readOwnerDecisionPolicy(operator, 'root', signal())
  await f.runtime.saveOwnerDecisionPolicy(operator, 'root', { operationId: 'enable-recovery', expectedRevision: 0,
    expectedScope: initial.instance, action: 'enable', durationMs: null }, signal())
  await f.runtime.applyInstrument(caller('root'), 'root', { operationId: 'flow', expectedRevision: 0, workflowId: 'flow',
    action: 'put-workflow', value: { title: 'Recovery task', axes: [] } }, signal())
  await f.runtime.applyInstrument(caller('root'), 'root', { operationId: 'task', expectedRevision: 1, workflowId: 'flow',
    action: 'put-task-reference', localTicketId: 'A', value: { source: { kind: 'unverified' }, locator: 'task:A' } }, signal())
  await f.runtime.assign(caller('root'), { sessionId: 'child', workflowId: 'flow', ticketIds: ['A'] }, signal())
  for (let i = 0; i < 4; i++) await f.runtime.applyInstrument(caller('child'), 'child', {
    operationId: 'old-' + i, expectedRevision: i + 2, workflowId: 'flow', decisionId: 'a-old-' + i, action: 'put-decision',
    value: { ticketIds: ['A'], question: 'Old follow-through', status: 'answered', pending: false, awaitingImplementation: true,
      result: 'Retained commitment '.repeat(200) } }, signal())
  const put = await f.runtime.applyInstrument(caller('child'), 'child', { operationId: 'candidate', expectedRevision: 6,
    workflowId: 'flow', decisionId: 'z-current', action: 'put-decision', references: ['task:source'],
    value: { ticketIds: ['A'], question: 'Choose a read-only runtime path', status: 'open', pending: true, addressee: { kind: 'user', principalId: operator.principalId },
      context: 'Existing constraints '.repeat(1000), options: [{ key: 'wait-read-only', label: 'Wait for maintenance-provided input' }],
      recommendation: 'wait-read-only', awaitingImplementation: true } }, signal())
  assert.equal(put.recommendation.status, 'candidate')
  const messages = await f.runtime.preStep(caller('child'), signal(), [], 'recovery:1')
  assert.equal(messages.length, 1)
  const text = messages[0].content[0].text
  assert.match(text, /^Assigned worker instrument state:/)
  assert.ok(Buffer.byteLength(text, 'utf8') <= 4096)
  assert.doesNotMatch(text, /Existing constraints|policyEpochId|pendingUserDecisionCount/)
  const current = JSON.parse(text.slice(text.indexOf('\n') + 1))
  const { rows, omitted, query } = current.records.obligations
  const row = rows[0]
  assert.equal(row.decisionId, 'z-current')
  assert.equal(row.recommendationStatus, 'candidate')
  assert.equal(row.pending, true)
  assert.equal(row.awaitingImplementation, true)
  assert.equal(rows.length + omitted, 5)
  assert.equal(query.tool, 'workflows_record')
  assert.equal(query.query.kind, 'decision')
  const request = { action: query.action, query: { ...query.query, target: { workflowId: current.assignment.workflowId, decisionId: row.decisionId } } }
  const recovered = value(await f.execute(query.tool, { request }, f.child))
  assert.equal(recovered.rows.length, 1)
  const { expiresAt: _, ...currentFields } = put.recommendation.candidate
  assert.equal(recovered.rows[0].recommendationSupport.status, 'candidate')
  assert.deepEqual(recovered.rows[0].recommendationSupport.candidate, currentFields)
  assert.match(recovered.rows[0].recommendationSupport.notice, /preauthorized this recommended option for this decision/)
  assert.equal(recovered.revisions.business, 7)
  await assert.rejects(f.runtime.historyAction(caller('child'), 'child', { action: 'query', query: { kind: 'decision' } }, signal()), error => error.code === 'access-denied')
  await f.runtime.assign(caller('root'), { sessionId: 'child', workflowId: null, ticketIds: [] }, signal())
  assert.deepEqual(await f.runtime.preStep(caller('child'), signal(), [], 'recovery:2'), [])
  const revoked = value(await f.execute(query.tool, { request }, f.child))
  assert.equal(revoked.rows.length, 0, 'the locator is navigation, never a retained authorization token')
})
