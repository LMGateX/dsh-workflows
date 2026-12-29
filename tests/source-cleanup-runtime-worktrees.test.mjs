import assert from 'node:assert/strict'
import {test} from 'node:test'
import { operator, fixture, policy, signal } from './fixtures/runtime-host.mjs'
import { createHash } from 'node:crypto'
const { MemoryHistoryStorage, initialHistoryDocument } = await import('../src/controls/history.ts')

test('retired sources survive reopening but cannot be read, reactivated or purged through history', async t => {
  const f = await fixture(t, { initialPolicy: policy() })
  const { instance } = await f.read()
  const key = 'history_' + createHash('sha256').update(instance.instrumentInstanceId).digest('hex').slice(0, 56)
  const previous = structuredClone(initialHistoryDocument(instance))
  const kinds = ['worktree', 'resource', 'decision', 'ticket-window', 'ticket', 'task-reference']
  const legacy = kinds.map((kind, i) => {
    const sequence = previous.rows.length + i + 1
    const sourceDomain = ['worktree-bindings', 'resources', 'instruments', 'windows', 'instruments', 'instruments'][i]
    return { kind, sequence, historyId: 'h:' + sequence, version: 1, capturedAt: 1, purged: false,
      recordId: 'legacy-' + kind, recordKey: 'old', snapshot: { progress: { status: 'blocked' }, marker: 'retired-source' },
      sourceDomain, source: { kind: 'program', domain: sourceDomain, author: null, recordedAt: null, coverage: 'recorded-history' } }
  })
  previous.rows.push(...legacy)
  const storage = new MemoryHistoryStorage(instance, previous)
  f.units.set(key, storage)
  await f.reopen()
  const history = request => f.runtime.historyAction(operator, 'root', request, signal())
  const historyIds = legacy.map(row => row.historyId)
  const page = await history({ action: 'query', query: {} })
  assert.equal('worktrees' in page.sourceRevisions, false)
  assert.equal(page.rows.some(row => historyIds.includes(row.historyId)), false)
  const detail = await history({ action: 'detail', historyIds })
  assert.deepEqual(detail.missingHistoryIds, historyIds)
  assert.deepEqual(detail.rows, [])
  await assert.rejects(history({ action: 'purge', historyIds }), { code: 'invalid-input' })
  await assert.rejects(history({ action: 'set-context', kind: 'worktree', recordId: 'legacy-worktree', included: true }), { code: 'invalid-input' })
  await assert.rejects(history({ action: 'compact-source', domain: 'worktrees', request: { operationId: 'cleanup', expectedRevision: 0 } }), { code: 'invalid-input' })
  await history({ action: 'purge', range: { fromSequence: legacy[0].sequence, toSequence: legacy.at(-1).sequence }, archivedOnly: false })
  assert.deepEqual((await storage.read()).rows.filter(row => historyIds.includes(row.historyId)), legacy)
  assert.equal([...f.units.keys()].some(name => name.startsWith('worktree')), false)
})
