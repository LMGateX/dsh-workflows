import assert from 'node:assert/strict'
import { test } from 'node:test'
import { caller, mountedFixture, operator, policy, seedLegacyHistory, signal } from './fixtures/runtime-host.mjs'

test('retained references keep their exact provenance and long Unicode text without reinstating a model reader', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const seed = command => f.runtime.seedLegacyIdentity(caller('root'), 'root', command, signal())
  await seed({
    operationId: 'workflow', expectedRevision: 0, action: 'put-workflow', workflowId: 'flow',
    value: { title: 'Scoped integration', axes: [] },
  })
  let revision = 1
  for (const locator of ['Allow isolated reads only', '漢'.repeat(60000)]) {
    const reference = { locator, label: 'Qualified read-only input',
      source: { kind: 'external', instance: 'local', project: 'tests', taskId: 'runtime' } }
    await seed({
      operationId: 'report-' + revision, expectedRevision: revision, action: 'put-task-reference',
      workflowId: 'flow', localTicketId: 'R', references: ['source:message-42'], value: reference,
    })
    revision++
  }
  await seedLegacyHistory(f)
  const history = request => f.runtime.historyAction(operator, 'root', request, signal())
  const page = await history({ action: 'query', query: { kind: 'task-reference' } })
  assert.equal(page.total, 2)
  const detail = await history({ action: 'detail', historyIds: page.rows.map(row => row.historyId) })
  assert.deepEqual(detail.missingHistoryIds, [])
  assert.deepEqual(detail.rows.map(row => row.snapshot.locator), ['Allow isolated reads only', '漢'.repeat(60000)])
  for (const row of detail.rows) {
    assert.deepEqual(row.snapshot.references, ['source:message-42'])
    assert.deepEqual(row.snapshot.source, { kind: 'external', instance: 'local', project: 'tests', taskId: 'runtime' })
  }
  const result = await f.execute('workflows_recommendation', { request: { action: 'prepare' } })
  assert.notEqual(result.isError, true, result.error?.message)
  assert.doesNotMatch(JSON.stringify(result), /漢漢漢|source:message-42|isolated reads only|Qualified read-only input/)
})

test('rejecting identity writes preserves V5 structured reply evidence without reopening a legacy model read or write path', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const { instance } = await f.runtime.readModelIdentity(caller('root'), 'root', signal())
  const { instrumentStorage } = f.mounted.ports
  const { initialInstrumentDocument, upgradeInstrumentDocument, parseInstrumentDocument } = await import('../src/controls/instrument-state.ts')
  // Validated synthetic V5 input on the mounted storage port; no legacy write tool.
  let before = upgradeInstrumentDocument(initialInstrumentDocument(instance), true, true, true)
  assert.equal(before.schemaVersion, 5)
  const result = { answer: '漢'.repeat(60000), selectedOptionKey: 'read-only',
    source: { kind: 'authored-user-citation', messageId: 'message-42', text: 'Read only' },
    included: ['isolated tests'], excluded: ['local installation', 'production restart'] }
  const commands = [{ operationId: 'group', action: 'put-workflow', value: { title: 'Scoped integration', axes: [] } },
    { operationId: 'reply', action: 'put-decision', decisionId: 'D', references: ['source:message-42'],
      value: { question: 'Which boundary?', status: 'partial reply', pending: true, awaitingImplementation: true, result } }]
  for (const [expectedRevision, fields] of commands.entries()) {
    const revision = expectedRevision + 1
    const event = { revision, recordedAt: revision, author: caller('root'), command: { workflowId: 'flow', expectedRevision, ...fields } }
    before = parseInstrumentDocument({ ...before, revision, events: [...before.events, event] })
    assert.equal(await instrumentStorage.compareAndSwap(instance.instrumentInstanceId, expectedRevision, before), true)
  }
  const rejected = await f.execute('workflows_record', { request: { action: 'apply', command: before.events[1].command } })
  assert.equal(rejected.isError, true)
  assert.doesNotMatch(JSON.stringify(rejected), /漢漢漢|message-42/)
  const current = await f.execute('workflows_record', { request: { action: 'read' } })
  assert.equal(current.isError, true)
  const write = await f.execute('workflows_record', { request: { action: 'apply', command: {
    operationId: 'identity', action: 'put-task-reference', expectedRevision: 2, workflowId: 'flow', localTicketId: 'R',
    value: { source: { kind: 'unverified' }, locator: 'scope:R' } } } })
  assert.equal(write.isError, true)
  const history = await f.execute('workflows_history', { request: { action: 'query', query: { kind: 'decision' } } })
  assert.equal(history.isError, true)
  assert.deepEqual((await f.runtime.historyAction(operator, 'root', { action: 'query', query: { kind: 'decision' } }, signal())).rows, [])
  assert.doesNotMatch(JSON.stringify([current, write, history]), /漢漢漢|message-42|Which boundary/)
  const after = parseInstrumentDocument(await instrumentStorage.read(instance.instrumentInstanceId))
  assert.deepEqual(after, before)
  assert.deepEqual(after.events[1].command.value.result, result)
  assert.equal(after.events[1].decisionPolicy, undefined)
})
