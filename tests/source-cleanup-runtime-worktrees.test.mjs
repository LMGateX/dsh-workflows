import assert from 'node:assert/strict'
import {test} from 'node:test'
import {fixture,policy,caller,signal,actualAgent} from './fixtures/runtime-host.mjs'
import { createHash } from 'node:crypto'
const { MemoryHistoryStorage } = await import('../src/controls/history.ts')

test('retired sources survive reopening but cannot be read, reactivated or purged through history', async t => {
  const f = await fixture(t, { initialPolicy: policy() })
  const { instance } = await f.read()
  const key = 'history_' + createHash('sha256').update(instance.instrumentInstanceId).digest('hex').slice(0, 56)
  const previous = structuredClone(await f.units.get(key).read())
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
  const history = request => f.runtime.historyAction(caller('root'), 'root', request, signal())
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

test('ordinary delegation reuses the child receipt without a registry, and rejects old directory input', async t => {
  const f = await fixture(t, { initialPolicy: policy() })
  let creations = 0
  f.ports.flushSession = async () => true
  f.ports.createContinuable = async (exec, request) => {
    creations++
    assert.equal('cwd' in request, false)
    await f.created(actualAgent(request.childId, { parent: exec.agent.id, managed: true }))
    return { childId: request.childId, messageId: 'initial-message' }
  }
  const delegate = extra => f.runtime.delegate(caller('root'), { description: 'Task', prompt: 'Work', operationId: 'delegate', ...extra }, f.exec())
  await assert.rejects(delegate({ worktree: '/old' }), { code: 'invalid-input' })
  const created = await delegate()
  assert.equal(created.assignment, 'granted')
  assert.equal('binding' in created, false)
  await f.reopen()
  const replay = await delegate()
  assert.equal(replay.childId, created.childId)
  assert.deepEqual(replay.recovery, { assignment: 'granted' })
  assert.equal('binding' in replay, false)
  assert.equal(creations, 1)
  assert.equal([...f.units.keys()].some(name => name.startsWith('worktree')), false)
})
