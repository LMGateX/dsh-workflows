import assert from 'node:assert/strict'
import { test } from 'node:test'
import { seedLegacyHistory, operator, fixture, core, caller, signal, policy } from './fixtures/runtime-host.mjs'

const { upgradeInstrumentDocument } = await import('../src/controls/instrument-state.ts')

function referenceEvent(revision, localTicketId, locator, references = []) {
  return { revision, recordedAt: revision * 10, author: caller('root'), command: {
    action: 'put-task-reference', operationId: 'identity-' + revision, expectedRevision: revision - 1,
    workflowId: 'flow', localTicketId, references, value: { source: { kind: 'unverified' }, locator },
  } }
}

async function seeded(t) {
  const f = await fixture(t, { known: true, initialPolicy: policy() })
  await new Promise(resolve => setImmediate(resolve))
  const controls = new core.WorkspaceControls(f.controlsStorage, f.ports.authority)
  const { instance } = await controls.readSession('agent:root', 'root')
  const author = caller('root')
  const events = [
    { revision: 1, recordedAt: 10, author, command: { action: 'put-workflow', operationId: 'flow', expectedRevision: 0, workflowId: 'flow', value: { title: 'Current task', axes: [] } } },
    referenceEvent(2, 'private', 'Previous source', ['ref-1']),
    referenceEvent(3, 'private', 'Current source', ['ref-2']),
  ]
  // Seed only the legacy source. Reading it must not copy a single row into history.
  const base = upgradeInstrumentDocument(core.initialInstrumentDocument(instance), true)
  for (let revision = 1; revision <= events.length; revision++) {
    assert(await f.instrumentStorage.compareAndSwap(instance.instrumentInstanceId, revision - 1,
      { ...base, revision, events: events.slice(0, revision) }))
  }
  return Object.assign(f, { instance })
}
function countFullReads(t) {
  let count = 0
  const original = core.SessionInstruments.prototype.read
  core.SessionInstruments.prototype.read = async function(...args) { count++; return original.apply(this, args) }
  t.after(() => { core.SessionInstruments.prototype.read = original })
  return () => count
}
const text = messages => messages.map(message => message.content.map(part => part.text ?? '').join('')).join('')

const query = f => f.runtime.historyAction(operator, 'root', { action: 'query', query: { kind: 'task-reference' } }, signal())

test('cold and warm consumption never hydrate or backfill retained business histories', async t => {
  const f = await seeded(t), reads = countFullReads(t)
  for (const step of ['cold', 'hot']) {
    const messages = await f.runtime.preStep(caller('root'), signal(), [], step)
    assert.match(text(messages), /Current runtime facts/)
    assert.doesNotMatch(text(messages), /Current source|Previous source|ref-1|ref-2|Current task/)
    assert.equal(reads(), 0)
    assert.deepEqual(await f.runtime.preStep(caller('old-child'), signal(), [], step + ':child'), [])
    await f.runtime.serializePolicyPermission(async () => {})
  }
  assert.equal([...f.units.keys()].some(key => key.startsWith('history_')), false)
  const history = await query(f)
  assert.equal(history.total, 0)
  assert.equal(history.sourceRevisions.records, 3)
})

test('concurrent consumers recover from one failed open without discarding the successor handle', async t => {
  const f = await seeded(t)
  await seedLegacyHistory(f)
  const open = f.ports.openUnitStorage.bind(f.ports), entered = Promise.withResolvers(), release = Promise.withResolvers()
  let attempts = 0
  f.ports.openUnitStorage = async (name, parse) => {
    if (name.startsWith('history_') && ++attempts === 1) { entered.resolve(); await release.promise }
    return open(name, parse)
  }
  await f.reopen()
  const first = query(f)
  await entered.promise
  const second = query(f)
  release.reject(new Error('isolated concurrent open fault'))
  await assert.rejects(first, /isolated concurrent open fault/)
  assert.equal((await second).total, 2)
  assert.equal(attempts, 2, 'FIFO successor opens a fresh handle after the first rejection')
  assert.equal((await query(f)).total, 2)
  assert.equal(attempts, 2, 'later reads retain the successful successor handle')
})

test('a later source change cannot change retained observations or enter automatic messages', async t => {
  const f = await seeded(t)
  await seedLegacyHistory(f)
  const prior = await query(f)
  assert.deepEqual(prior.rows.map(row => row.version), [2, 3])
  const reads = countFullReads(t)
  await f.runtime.preStep(caller('root'), signal(), [], 'cold')
  const before = await f.instrumentStorage.read(f.instance.instrumentInstanceId)
  const event = referenceEvent(4, 'private', 'Changed source', ['ref-3'])
  assert(await f.instrumentStorage.compareAndSwap(f.instance.instrumentInstanceId, 3, { ...before, revision: 4, events: [...before.events, event] }))
  await f.runtime.serializePolicyPermission(async () => {})
  const changed = await f.runtime.preStep(caller('root'), signal(), [], 'changed')
  assert.equal(reads(), 0)
  assert.match(text(changed), /Current runtime facts/)
  assert.doesNotMatch(text(changed), /Changed source|Current source|Previous source|ref-[123]/)
  const page = await query(f)
  assert.equal(page.sourceRevisions.records, 4)
  assert.deepEqual(page.rows, prior.rows)
  const detail = await f.runtime.historyAction(operator, 'root', { action: 'detail', historyIds: page.rows.map(row => row.historyId) }, signal())
  assert.deepEqual(detail.rows.map(row => [row.snapshot.locator, row.snapshot.references, row.source.recordedAt]),
    [['Previous source', ['ref-1'], 20], ['Current source', ['ref-2'], 30]])
  assert.equal(f.runtime.postExecute, undefined, 'no background tool-result observer remains')
})
