import assert from 'node:assert/strict'
import { test } from 'node:test'
import { caller, mountedFixture, operator, policy, seedLegacyHistory, signal } from './fixtures/runtime-host.mjs'

test('large retained history pages advance without omissions, reject model reads, and distinguish missing from purged', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const workflow = { title: 'History identities', axes: [] }
  await f.runtime.seedLegacyIdentity(caller('root'), 'root', { operationId: 'history-flow', expectedRevision: 0,
    workflowId: 'flow', action: 'put-workflow', value: workflow }, signal())
  const count = 100
  for (let index = 0; index < count; index++) await f.runtime.seedLegacyIdentity(caller('root'), 'root', {
    operationId: 'history-task-reference-' + index, expectedRevision: index + 1, workflowId: 'flow',
    action: 'put-task-reference', localTicketId: 'D' + '\\'.repeat(64) + index, value: {
      source: { kind: 'unverified' }, label: 'Question-' + index + ' ' + '\n'.repeat(9000),
      locator: 'Synthetic-History-Body-' + index + '-' + ' 漢😀\"' } }, signal())
  await seedLegacyHistory(f)
  const history = request => f.runtime.historyAction(operator, 'root', request, signal())
  const ids = [], sequences = []
  let cursor, pages = 0
  do {
    const query = { kind: 'task-reference', limit: 15, ...(cursor && { cursor }) }
    const page = await history({ action: 'query', query })
    assert.ok(page.rows.length > 0, 'nonempty retained query makes progress')
    for (const row of page.rows) { ids.push(row.historyId); sequences.push(row.sequence) }
    if (page.nextCursor !== null) assert.equal(page.nextCursor.after, page.rows.at(-1).sequence)
    cursor = page.nextCursor
    assert.ok(++pages <= 7)
  } while (cursor)
  assert.equal(pages, 7)
  assert.equal(ids.length, count)
  assert.equal(new Set(ids).size, count, 'pagination never drops or duplicates a retained row')
  assert.equal(new Set(sequences).size, count)
  const found = ids.slice(-10).reverse()
  const absentIds = ['h:01', 'h:1.0', 'h:+1', 'h:0x1', 'h:1e0', 'h:0', 'h:-1', 'h:9007199254740993', 'h:999999', 'not-a-history-id']
  const detailQuery = { action: 'detail', historyIds: [...found, ...absentIds] }
  let candidates = 0, detail
  const find = Array.prototype.find
  Array.prototype.find = function (predicate, receiver) {
    if (this.length < count || this[0]?.historyId !== 'h:1') return find.call(this, predicate, receiver)
    return find.call(this, function (...args) { candidates++; return Reflect.apply(predicate, this, args) }, receiver)
  }
  try { detail = await history(detailQuery) } finally { Array.prototype.find = find }
  assert.ok(candidates <= count, 'retained detail must not scan all retained rows once for every ID')
  assert.deepEqual(detail.rows.map(row => row.historyId), found)
  assert.deepEqual(detail.missingHistoryIds, absentIds)
  for (const agent of [f.root, f.child]) {
    const result = await f.execute('workflows_history', { request: detailQuery }, agent)
    assert.equal(result.isError, true)
    assert.doesNotMatch(JSON.stringify(result.content), /Synthetic-History-Body/)
  }
  await assert.rejects(f.runtime.historyAction(caller('root'), 'root', detailQuery, signal()), { code: 'access-denied' })
  await history({ action: 'purge', historyIds: [found[0]] })
  const tombstone = await history(detailQuery)
  assert.equal(tombstone.rows[0].purged, true)
  assert.deepEqual(tombstone.missingHistoryIds, absentIds)
  assert.deepEqual(tombstone.rows.slice(1), detail.rows.slice(1))
  const retained = await f.runtime.legacySnapshot(operator, 'root')
  assert.equal(retained.taskReferences.length, count)
})

test('history source refresh failures stay available to the user without exposing backend details to models', async t => {
  const marker = 'SYNTHETIC_HISTORY_BACKEND_DETAIL'
  let failing = false
  const f = await mountedFixture(t, { runtimeCreated(_runtime, ports) {
    const read = ports.instrumentStorage.read.bind(ports.instrumentStorage)
    ports.instrumentStorage.read = (...args) => {
      if (failing) throw new Error(marker)
      return read(...args)
    }
  } })
  await f.saveEnabledFixturePolicy(policy())
  failing = true
  const request = { action: 'query', query: { kind: 'workflow' } }
  const reply = await f.execute('workflows_history', { request })
  assert.equal(reply.isError, true)
  assert.ok(!JSON.stringify(reply).includes(marker))
  const operatorRead = await f.runtime.historyAction(operator, 'root', request, signal())
  assert.equal(operatorRead.sourceRefresh.status, 'unknown')
  assert.ok(operatorRead.sourceRefresh.failures.some(stage => stage.includes(marker)))
})
