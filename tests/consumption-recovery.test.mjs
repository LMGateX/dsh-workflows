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
    assert.equal(view.pendingRelease, undefined)
  })
}

test('assignment permits reference recovery but never access to the retired decision reader', async t => {
  const f = await mountedFixture(t, { futureNativeActivityKnown: true })
  await f.saveEnabledFixturePolicy(policy())
  await f.runtime.applyInstrument(caller('root'), 'root', { operationId: 'flow', expectedRevision: 0, workflowId: 'flow',
    action: 'put-workflow', value: { title: 'Recovery task', axes: [] } }, signal())
  await f.runtime.applyInstrument(caller('root'), 'root', { operationId: 'task', expectedRevision: 1, workflowId: 'flow',
    action: 'put-task-reference', localTicketId: 'A', value: { source: { kind: 'unverified' }, locator: 'task:A' } }, signal())
  await f.runtime.assign(caller('root'), { sessionId: 'child', workflowId: 'flow', ticketIds: ['A'] }, signal())
  const [message] = await f.runtime.preStep(caller('child'), signal(), [], 'recovery:1')
  const text = message.content[0].text
  assert.ok(Buffer.byteLength(text) <= 4096)
  const { query } = JSON.parse(text.split('\n')[1]).records.taskReferences
  const request = { action: query.action, query: query.query }
  const recovered = value(await f.execute(query.tool, { request }, f.child))
  assert.equal(recovered.rows.length, 1)
  const denied = await f.execute(query.tool, { request: { action: 'read', query: { kind: 'decision' } } }, f.child)
  assert.equal(denied.isError, true)
  await f.runtime.assign(caller('root'), { sessionId: 'child', workflowId: null, ticketIds: [] }, signal())
  assert.deepEqual(await f.runtime.preStep(caller('child'), signal(), [], 'recovery:2'), [])
  const revoked = value(await f.execute(query.tool, { request }, f.child))
  assert.equal(revoked.rows.length, 0, 'the locator is navigation, never a retained authorization token')
})
