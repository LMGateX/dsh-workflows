import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { caller, mountedFixture, policy, signal } from './fixtures/runtime-host.mjs'

// Cross-lane regression: real registry writes, task identity persistence, current target and exact next requests.
// This does not assert production-session repair or authenticate an authored source report.
test('mounted identity writes retain reference provenance through bounded current and UTF-8 body continuations', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const execute = async (tool, request) => {
    const output = await f.execute(tool, { request })
    assert.notEqual(output.isError, true, output.error?.message)
    const rendered = output.content.find(block => block.type === 'text').text
    assert.equal(rendered, JSON.stringify(output.value))
    assert.equal(output.value.representationVersion, 2)
    assert.ok(Buffer.byteLength(rendered) <= (output.value.kind === 'receipt' ? 8192 : 65536))
    return output.value
  }
  await execute('workflows_record', { action: 'apply', command: {
    operationId: 'workflow', expectedRevision: 0, action: 'put-workflow', workflowId: 'flow',
    value: { title: 'Scoped integration', axes: [] },
  } })
  let revision = 1
  for (const locator of ['Allow isolated reads only', '漢'.repeat(60000)]) {
    const reference = { locator, label: 'Qualified read-only input',
      source: { kind: 'external', instance: 'local', project: 'tests', taskId: 'runtime' } }
    const receipt = await execute('workflows_record', { action: 'apply', command: {
      operationId: 'report-' + revision, expectedRevision: revision, action: 'put-task-reference',
      workflowId: 'flow', localTicketId: 'R', references: ['source:message-42'], value: reference,
    } })
    revision++
    assert.equal(receipt.businessRevision, revision)
    const current = await execute('workflows_record', { action: 'read' })
    assert.deepEqual(current.records.capabilities, { taskReferences: true })
    assert.equal(current.collections['task-reference'].total, 1)
    assert.equal(current.collections.decision, undefined)
    const page = await execute('workflows_record', { action: 'read', query: {
      kind: 'task-reference', target: { workflowId: 'flow', localTicketId: 'R' },
    } })
    assert.equal(page.sourceObservation, 'authored-unverified')
    assert.equal(page.rows.length, 1)
    let next = { tool: 'workflows_record', request: { action: 'detail', locator: page.rows[0].detail.locator } }
    const chunks = []
    let offset = 0, total, hash
    while (next !== null) {
      const part = await execute(next.tool, next.request)
      assert.equal(part.contentType, 'application/json')
      assert.equal(part.encoding, 'utf-8')
      assert.equal(part.offset, offset)
      total ??= part.totalBytes; hash ??= part.contentHash
      assert.equal(part.totalBytes, total); assert.equal(part.contentHash, hash)
      assert.ok(part.nextOffset > offset || part.done)
      assert.equal(part.next === null, part.done)
      chunks.push(part.data); offset = part.nextOffset; next = part.next
      assert.ok(chunks.length < 16, 'continuation must make bounded forward progress')
    }
    const json = chunks.join('')
    assert.equal(Buffer.byteLength(json), total)
    assert.equal(createHash('sha256').update(json).digest('hex'), hash)
    const body = JSON.parse(json)
    assert.deepEqual(body.value, reference)
    assert.equal(body.revision, revision)
    assert.deepEqual(body.provenance.references, ['source:message-42'])
    assert.equal(body.value.progress, undefined)
    assert.equal(body.history, undefined)
    if (locator.length > 1000) assert.ok(chunks.length > 1, 'large Unicode reference exercises real chunk continuation')
  }
})

test('a new identity write preserves V5 structured reply evidence without reopening a legacy model read or write path', async t => {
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
  assert.notEqual(current.isError, true, current.error?.message)
  assert.equal(current.value.revisions.business, 2)
  assert.equal(current.value.collections.decision, undefined)
  const write = await f.execute('workflows_record', { request: { action: 'apply', command: {
    operationId: 'identity', action: 'put-task-reference', expectedRevision: 2, workflowId: 'flow', localTicketId: 'R',
    value: { source: { kind: 'unverified' }, locator: 'scope:R' } } } })
  assert.notEqual(write.isError, true, write.error?.message)
  assert.equal(write.value.businessRevision, 3)
  const history = await f.execute('workflows_history', { request: { action: 'query', query: { kind: 'decision' } } })
  assert.notEqual(history.isError, true, history.error?.message)
  assert.deepEqual(history.value.rows, [])
  assert.doesNotMatch(JSON.stringify([current, write, history]), /漢漢漢|message-42|Which boundary/)
  const after = parseInstrumentDocument(await instrumentStorage.read(instance.instrumentInstanceId))
  assert.equal(after.revision, 3)
  assert.deepEqual(after.events.slice(0, 2), before.events)
  assert.deepEqual(after.events[1].command.value.result, result)
  assert.equal(after.events[1].decisionPolicy, undefined)
})
