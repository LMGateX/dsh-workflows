import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mountedFixture, policy } from './fixtures/runtime-host.mjs'

const recommendation = 'workflows_recommendation'

test('record rejects all identity and legacy writes without changing storage', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const before = f.snapshotUnits()
  for (const command of [
    { action: 'put-workflow', value: { title: 'x', axes: [] } },
    { action: 'put-task-reference', localTicketId: 'x', value: { source: { kind: 'unverified' }, locator: 'task:x' } },
    { action: 'put-workflow', value: { title: 'x', axes: [{ axisKey: 'a', label: 'a', counting: 'exclusive', statuses: [{ statusKey: 's', label: 's' }] }] } },
    { action: 'put-ticket', localTicketId: 'x', value: { title: 'legacy', statuses: {} } },
    { action: 'put-decision', decisionId: 'x', value: { question: 'Proceed?', status: 'pending' } },
    { action: 'set-decision-view', decisionId: 'x', value: { read: true, hidden: false } },
    { action: 'set-task-progress', localTicketId: 'x', value: { status: 'in-progress' } },
    { action: 'adopt-decision-recommendation', decisionId: 'x', value: { optionKey: 'A', decisionRevision: 1, policyEpochId: 'a', policyRevision: 1 } },
  ]) {
    const request = { action: 'apply', command: { workflowId: 'flow', operationId: 'op', expectedRevision: 0, ...command } }
    const result = await f.execute('workflows_record', { request })
    assert.equal(result.isError, true, command.action)
    assert.doesNotMatch(JSON.stringify(result.content), /read, detail|locator/)
  }
  assert.deepEqual(f.snapshotUnits(), before)
})

test('inbox guidance keeps exact-version recovery but no retired navigation', async () => {
  const { modelToolDescription } = await import('../src/model-tool-contract.ts')
  const inbox = modelToolDescription('workflows_inbox', 'Returns')
  assert.match(inbox, /representationVersion:2/u)
  assert.match(inbox, /cursor.*next/u)
  assert.doesNotMatch(inbox, /workflows_record|locator|configureDelivery|responsibilit/u)
  for (const key of ['versions', 'expectedStateRevision', 'current', 'pending', 'done', 'refreshFailed', 'UTF-8']) assert.ok(inbox.includes(key), key)
  assert.match(inbox, /"action":"list"/u)
  assert.match(inbox, /excludeVersions[?]:[{]itemId:string,version:string[}]/u)
  assert.match(inbox, /never both/u)
  assert.match(inbox, /keep the same filter/u)
  for (const field of ['delivery=uncertain', 'replyTo.agent', 'bodyRef']) assert.ok(inbox.includes(field), field)
})

test('recommendation help is static and its example executes with matching bounded typed and rendered output', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const before = f.snapshotUnits()
  const invoke = async request => {
    const result = await f.execute(recommendation, { request })
    assert.notEqual(result.isError, true, result.error?.message)
    const text = result.content.find(block => block.type === 'text').text
    assert.equal(text, JSON.stringify(result.value))
    assert.ok(Buffer.byteLength(text) <= 65536)
    assert.equal(result.value.representationVersion, 2)
    return result.value
  }
  const { contract, tool } = await invoke({ action: 'help' })
  assert.equal(tool, recommendation)
  assert.deepEqual(f.snapshotUnits(), before)
  assert.doesNotMatch(contract, /locator|workflows_(record|mapping|history|controls)|action:"(?:map|unmap|mapped)"|configuration|expectedRevision/)
  assert.match(contract, /personal confirmation/)
  assert.match(contract, /questionRevision 1.*collection.*documentRevision/)
  assert.match(contract, /not a user reply or permission to execute/)
  const example = JSON.parse(contract.match(/Example request: (\{[^}]+\})/)[1])
  const page = await invoke(example)
  assert.equal(page.kind, 'page')
  assert.deepEqual(page.recommendations, [])
  assert.equal(page.next, null)
})
