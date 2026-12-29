import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bindTasks, fixture, caller, policy, operator, signal } from './fixtures/runtime-host.mjs'

const settled = () => new Promise(resolve => setImmediate(resolve))
function freezeFreshness(t) {
  let elapsed = 0
  t.mock.method(performance, 'now', () => elapsed)
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 })
  return { tick(ms) { elapsed += ms; t.mock.timers.tick(ms) } }
}

async function warm(f, id = 'root') {
  for (let i = 0; i < 3; i++) { await f.read(id); await settled() }
  return f.read(id)
}

test('completed empty replay preserves an unchanged coordinator projection inside its freshness window', async t => {
  const clock = freezeFreshness(t)
  const f = await fixture(t, { initialPolicy: policy() })
  // Let baseline initialization and the one background replay finish before observing hot reads.
  await warm(f)
  const read = f.instrumentStorage.read.bind(f.instrumentStorage)
  let reads = 0
  f.instrumentStorage.read = async (...args) => { reads++; return read(...args) }
  const before = await f.read()
  assert.ok(Object.isFrozen(before))
  const baseline = reads
  for (let i = 0; i < 5; i++) {
    await settled()
    assert.strictEqual(await f.read(), before, 'an unchanged read must reuse the frozen projection, not invalidate itself')
  }
  assert.equal(reads, baseline, 'hot reads must not rebuild the business snapshot')
})

test('cached projections refresh on a document grant and at the freshness deadline', async t => {
  const clock = freezeFreshness(t)
  const f = await fixture(t, { initialPolicy: policy() })
  await bindTasks(f, 'flow', ['A', 'B'])
  await f.assign('old-child', 'flow', ['A'])
  const before = await warm(f, 'old-child')
  assert.deepEqual(before.assignment, { workflowId: 'flow', ticketIds: ['A'] })
  await f.assign('old-child', 'flow', ['B'])
  const changed = await f.read('old-child')
  assert.notStrictEqual(changed, before)
  assert.deepEqual(changed.assignment, { workflowId: 'flow', ticketIds: ['B'] })
  assert.equal((await f.read()).records.businessRevision, 0, 'grants never register business data')
  clock.tick(1_999)
  assert.strictEqual(await f.read('old-child'), changed)
  clock.tick(1)
  const refreshed = await f.read('old-child')
  assert.notStrictEqual(refreshed, changed, 'the existing 2-second reconciliation window is preserved')
  assert.deepEqual(refreshed.records, changed.records)
})

test('a new document binding refreshes only the hot projection of the affected owner', async t => {
  freezeFreshness(t)
  const f = await fixture(t, { initialPolicy: policy() })
  const root = await warm(f)
  const other = await warm(f, 'other')
  assert.strictEqual(await f.read(), root)
  await bindTasks(f, 'flow', ['A'])
  assert.strictEqual(await f.read('other'), other, 'a write in root must not dirty an unrelated owner')
  const changed = await f.read()
  assert.notStrictEqual(changed, root)
  assert.equal(changed.deliveryMap, undefined)
  assert.equal(changed.records.businessRevision, root.records.businessRevision)
  assert.equal((await f.read('root', operator)).deliveryMap.rows.length, 1)
})

test('owner notification bookkeeping does not invalidate unrelated owner projections', async t => {
  freezeFreshness(t)
  const f = await fixture(t, { initialPolicy: policy() })
  const root = await warm(f)
  const other = await warm(f, 'other')
  assert.strictEqual(await f.read(), root)
  await f.runtime.observe({ kind: 'native-stop', ownerSessionId: 'root', item: {
    itemId: 'worker:1', sessionId: 'old-child', turn: 1, outcome: 'completed', cancelCause: null,
    diagnostic: null, evidence: null, observed: 'completed',
  } })
  assert.equal((await f.units.get('runtime_bindings').read()).notifications.length, 1)
  assert.strictEqual(await f.read('other'), other, 'a root notification is not a change to another owner')
  const status = snapshot => snapshot.health.find(row => row.scope === 'notifications').status
  assert.equal(status(root), 'current')
  assert.equal(status(await f.read()), 'pending')
})

test('completed empty replays in another initialized owner do not invalidate a hot projection', async t => {
  const clock = freezeFreshness(t)
  const f = await fixture(t, { initialPolicy: policy() })
  await warm(f)
  await warm(f, 'other')
  clock.tick(2_000)
  const root = await f.read()
  const other = await f.read('other')
  assert.notEqual(root.instance.instrumentInstanceId, other.instance.instrumentInstanceId)
  await settled()
  assert.strictEqual(await f.read(), root)
})

test('an observed decision projection never masks a same-count edit or failed read inside the hot window', async t => {
  freezeFreshness(t)
  const f = await fixture(t, { initialPolicy: policy() })
  const row = { id: 'Q', questionRevision: 1, addressee: 'user', question: 'Which scope?', events: [{ kind: 'proposed', ref: 'p1' }] }
  const doc = { revision: 1, decisions: [row] }
  f.ports.readDeliverySource = async () => ({ root: '/fixture', text: ['## decisions', '```yaml', JSON.stringify(doc), '```'].join('\n') })
  await f.runtime.deliveryMap(caller('root'), 'root', { action: 'map', kind: 'decisions', operationId: 'bind', expectedRevision: 0,
    mapping: { workflowId: 'flow', source: 'decisions.md', section: 'decisions' } }, signal())
  const read = async () => (await f.runtime.readObservedSession(operator, 'root', signal())).records
  const before = await read()
  assert.equal(before.decisions[0].value.status, 'proposed')
  doc.revision++
  row.events.push({ kind: 'partial', target: 'p1', sourceRef: 'reply-1', answer: 'Pilot', remaining: 'Which month?' })
  const changed = await read()
  assert.equal(changed.decisions[0].value.status, 'partial')
  assert.equal(changed.decisions[0].documentRevision, 2)
  assert.equal(changed.summary.pendingUserDecisionCount, 1)
  assert.equal(before.decisions[0].value.status, 'proposed')
  row.events[1].answer = 'Conflicting same-version edit'
  const stale = await read()
  assert.equal(stale.summary.decisionSource, 'unknown')
  assert.deepEqual(stale.decisions, [])
  row.events[1].answer = 'Pilot'
  assert.deepEqual((await read()).decisions, changed.decisions)
  f.ports.readDeliverySource = async () => { throw new Error('source unavailable') }
  const unknown = await read()
  assert.equal(unknown.summary.decisionSource, 'unknown')
  assert.deepEqual(unknown.decisions, [])
})
