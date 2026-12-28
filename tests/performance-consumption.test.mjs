import assert from 'node:assert/strict'
import { test } from 'node:test'
import { caller } from './fixtures/runtime-host.mjs'
const { SessionHistory, createDomainHistoryStorage } = await import('../src/controls/history.ts')
const instance = { instrumentInstanceId: 'I', ownerSessionId: 'root', controlWorkspaceId: 'W' }
const author = caller('root')
const source = { kind: 'authored', domain: 'instruments', author, recordedAt: 10, coverage: 'recorded-history' }
const observation = (kind, id, version, flags = {}) => ({ kind, recordId: id, recordKey: id, version, snapshot: { value: version }, source, flags })

test('trusted immutable history reuses active context, invalidating context, purge, suppression and source changes', async () => {
  let document
  const table = { get() { return document }, async put(_key, value) { document = value }, async update(_key, fn) { document = fn(document); return document } }
  const storage = createDomainHistoryStorage(table, instance)
  const history = new SessionHistory(instance, storage, () => 100)
  const archived = JSON.stringify(['flow', 'archive']), other = JSON.stringify(['flow', 'other'])
  await history.capture([observation('workflow', 'flow', 1), observation('task-reference', archived, 1, { done: true }),
    observation('task-reference', other, 1), observation('ticket', 'T', 1), observation('decision', 'D', 1), observation('worktree', 'W', 1)])
  const first = await history.activeContext()
  assert.deepEqual(first.map(row => row.recordId), ['flow', other])
  assert.equal(await new SessionHistory(instance, storage).activeContext(), first, 'hot trusted document does not scan all retained rows again')
  const retained = document.rows.slice(3)
  assert.deepEqual(retained.map(row => row.kind), ['ticket', 'decision', 'worktree'])
  for (const { kind, recordId } of retained) {
    await assert.rejects(history.apply({ action: 'set-context', kind, recordId, included: true }, source), { code: 'invalid-input' })
  }
  assert.equal(await history.activeContext(), first, 'denied legacy actions do not invalidate the current cut')
  await history.apply({ action: 'set-context', kind: 'task-reference', recordId: archived, included: true }, source)
  assert.deepEqual((await history.activeContext()).map(row => row.recordId), ['flow', archived, other])
  await history.capture([observation('task-reference', other, 2, { done: true })])
  assert.deepEqual((await history.activeContext()).map(row => row.recordId), ['flow', archived])
  await history.apply({ action: 'set-context', kind: 'task-reference', recordId: archived, included: false }, source)
  const id = (await history.query({ kind: 'task-reference', recordId: archived })).rows[0].historyId
  await history.apply({ action: 'purge', historyIds: [id] }, source)
  await history.capture([observation('task-reference', archived, 1, { done: true })])
  assert.equal((await history.detail([id])).rows[0].snapshot, null, 'capture cannot resurrect a suppressed historical source')
  assert.deepEqual((await history.activeContext()).map(row => row.recordId), ['flow'])
  assert.deepEqual(document.rows.slice(3, 6), retained, 'legacy history survives current-domain cleanup')
  await history.capture([observation('workflow', 'flow', 2)])
  assert.equal((await history.activeContext())[0].version, 2)
})
