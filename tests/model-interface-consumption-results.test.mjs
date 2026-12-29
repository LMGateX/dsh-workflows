import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fixture, caller, operator, policy, seedLegacyHistory, signal } from './fixtures/runtime-host.mjs'

const textFrom = messages => { assert.equal(messages.length, 1); return messages[0].content[0].text }
const factsFrom = text => JSON.parse(text.split('Current runtime facts (null means unavailable/unknown, not zero):\n')[1])

const owner = caller('root')
const decision = () => ({ id: 'runtime', questionRevision: 1, addressee: 'user', question: 'Need qualified input',
  options: [{ key: 'read', label: 'Read only' }, { key: 'wait', label: 'Wait' }],
  events: [{ kind: 'proposed', ref: 'p1' }, { kind: 'partial', target: 'p1', sourceRef: 'original-answer',
    answer: 'Wait for read-only input', remaining: 'SDK installation and production restart' }] })
const partial = { answer: 'Wait for read-only input', source: { kind: 'document', position: 'original-answer' },
  excluded: 'SDK installation and production restart' }

async function bind(t) {
  const f = await fixture(t, { initialPolicy: policy(), known: true })
  const document = { revision: 1, decisions: [decision()] }
  f.ports.readDeliverySource = async () => ({ root: '/fixture', text: JSON.stringify(document) })
  await f.runtime.deliveryMap(operator, 'root', { action: 'map', kind: 'decisions', operationId: 'bind', expectedRevision: 0,
    mapping: { workflowId: 'flow', source: 'decisions.yaml' } }, signal())
  return { f, document }
}

test('a partial document answer remains pending; guidance directs the writer to the original without copying replies', async t => {
  const { f, document } = await bind(t)
  const text = textFrom(await f.runtime.preStep(owner, signal()))
  assert.match(text, /verify the original.*Partial replies remain pending/)
  assert.match(text, /Neither replies nor preauthorization receipts grant execution permission/)
  assert.doesNotMatch(text, /Wait for read-only input|original-answer|SDK installation|put-decision|awaitingImplementation/)
  const current = factsFrom(text)
  assert.equal(current.records.summary.decisionSource, 'current')
  assert.equal(current.records.summary.pendingUserDecisionCount, 1)
  assert.equal(current.records.decisions, undefined)
  const [row] = (await f.read()).records.decisions
  assert.equal(row.value.pending, true)
  assert.deepEqual(row.value.result, partial)
  assert.equal(row.value.awaitingImplementation, undefined)
  document.revision++
  document.decisions[0].events.push({ kind: 'resolved', target: 'p1', sourceRef: 'final-answer', answer: 'Read only', selectedOptionKey: 'read' })
  const resolved = (await f.read()).records
  assert.equal(resolved.summary.pendingUserDecisionCount, 0)
  assert.equal(resolved.decisions[0].value.pending, false)
  assert.deepEqual(resolved.decisions[0].value.result, { answer: 'Read only', selectedOptionKey: 'read',
    source: { kind: 'document', position: 'final-answer' } })
})

test('reopen keeps mapped answer scope and separate reference inclusion choices without an editable decision history', async t => {
  const { f } = await bind(t)
  const history = request => f.runtime.historyAction(operator, 'root', request, signal())
  await f.apply('put-workflow', { value: { title: 'Historical group', axes: [] } })
  const selections = ['included', 'excluded'].map(localTicketId => ({ action: 'set-context', kind: 'task-reference',
    recordId: JSON.stringify(['flow', localTicketId]), included: localTicketId === 'included' }))
  for (const choice of selections) {
    const [, localTicketId] = JSON.parse(choice.recordId)
    await f.apply('put-task-reference', { localTicketId, references: ['native:original-answer'],
      value: { locator: 'task:' + localTicketId, source: { kind: 'unverified' } } })
  }
  const legacy = await seedLegacyHistory(f)
  for (const choice of selections) await legacy.apply(choice, { kind: 'authored', domain: 'history-actions', author: operator, recordedAt: null, coverage: 'recorded-history' })
  await assert.rejects(history({ action: 'set-context', kind: 'decision', recordId: '["flow","runtime"]', included: true }),
    error => error.code === 'invalid-input')
  await f.reopen()
  const reopened = (await f.read()).records
  assert.equal(reopened.decisions.length, 1)
  assert.deepEqual(reopened.decisions[0].value.result, partial)
  assert.deepEqual(reopened.decisions[0].history, [])
  assert.equal((await history({ action: 'query', query: { kind: 'decision' } })).total, 0)
  const page = await history({ action: 'query', query: { kind: 'task-reference' } })
  assert.equal(page.total, 2)
  const retained = await history({ action: 'detail', historyIds: page.rows.map(row => row.historyId) })
  assert.deepEqual(retained.missingHistoryIds, [])
  for (const row of retained.rows) assert.deepEqual(row.snapshot.references, ['native:original-answer'])
  for (const choice of selections) await assert.rejects(history(choice), { code: 'invalid-input' })
  assert.deepEqual((await legacy.activeContext()).filter(row => row.kind === 'task-reference').map(row => row.recordId), [selections[0].recordId])
  const current = factsFrom(textFrom(await f.runtime.preStep(owner, signal())))
  assert.equal(current.records.summary.pendingUserDecisionCount, 1)
  assert.equal(current.contextConclusions, undefined)
})
