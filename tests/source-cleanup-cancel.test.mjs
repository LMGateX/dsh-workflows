import assert from 'node:assert/strict'
import { test } from 'node:test'
import { seedLegacyHistory, operator, fixture, policy, signal } from './fixtures/runtime-host.mjs'

const workflow = { title: 'Identity', axes: [] }
const reference = locator => ({ source: { kind: 'unverified' }, locator })

// Agreed seam: RuntimeFacade.historyAction, real production source cores, and
// controlled VersionedStorage transport barriers. No live SDK/Profile/model.
async function ready(t) {
  const f = await fixture(t, { initialPolicy: policy() })
  await f.apply('put-workflow', { value: workflow })
  await f.apply('put-task-reference', { localTicketId: 'A', value: reference('cancel-old-source-secret') })
  await f.apply('put-task-reference', { localTicketId: 'A', value: reference('current-report') })
  await seedLegacyHistory(f)
  const before = await f.read()
  const request = { action: 'purge-source', domain: 'records', request: {
    operationId: 'cancelled-source-cleanup', expectedRevision: before.records.revision,
    throughRevision: before.records.revision, targets: [{ kind: 'task-reference', workflowId: 'flow', localTicketId: 'A' }],
  } }
  return { f, before, request }
}

test('abort before cleanup planning rejects without changing source, history or durable cleanup plan', async t => {
  const { f, before, request } = await ready(t)
  const read = f.instrumentStorage.read.bind(f.instrumentStorage)
  const sourceBefore = await read(before.instance.instrumentInstanceId)
  const openedAfterAbort = []
  const open = f.ports.openUnitStorage.bind(f.ports)
  f.ports.openUnitStorage = (...args) => {
    if (control.signal.aborted) openedAfterAbort.push(args[0])
    return open(...args)
  }
  const unitBefore = new Map(await Promise.all([...f.units].map(async ([key, store]) => [key, await store.read()])))
  const entered = Promise.withResolvers(), resume = Promise.withResolvers()
  let pause = true
  f.instrumentStorage.read = async (...args) => {
    if (pause) { pause = false; entered.resolve(); await resume.promise }
    return read(...args)
  }
  const control = new AbortController(), reason = new Error('User cancelled before cleanup planning')
  const pending = f.runtime.historyAction(operator, 'root', request, control.signal)
  // Attach rejection observation before releasing the transport barrier.
  const outcome = pending.then(value => ({ value }), error => ({ error }))
  await entered.promise
  control.abort(reason)
  resume.resolve()
  const result = await outcome
  assert.equal(result.error, reason, 'cancellation before any cleanup side effect must reject with the actual caller reason')
  assert.deepEqual(await read(before.instance.instrumentInstanceId), sourceBefore)
  assert.deepEqual(openedAfterAbort, [], 'must not open a cleanup plan after cancellation')
  for (const [name, unit] of f.units) if (!unitBefore.has(name)) {
    assert.match(name, /^cleanup_/)
    assert.equal(await unit.read(), undefined, 'checking for an existing receipt before planning must not write a plan')
  }
  for (const [key, saved] of unitBefore) assert.deepEqual(await f.units.get(key).read(), saved, key + ' changed after cancellation')
})

test('abort after durable derived suppression reports partial, preserves source and resumes the same cleanup identity', async t => {
  const { f, before, request } = await ready(t)
  const sourceBefore = await f.instrumentStorage.read(before.instance.instrumentInstanceId)
  const history = [...f.units].find(([key]) => key.startsWith('history_'))?.[1]
  assert(history, 'the authorized owner history is already opened by normal reads')
  const swap = history.compareAndSwap.bind(history)
  const entered = Promise.withResolvers(), resume = Promise.withResolvers()
  t.after(() => resume.resolve())
  let pause = true
  history.compareAndSwap = async (expected, next) => {
    const committed = await swap(expected, next)
    if (committed && pause && next.actions.at(-1)?.action.action === 'purge') {
      pause = false
      // The real production History CAS already committed. Only its transport
      // receipt is held; this is NOT a fake pre-commit failure or rollback.
      entered.resolve()
      await resume.promise
    }
    return committed
  }
  const control = new AbortController()
  const pending = f.runtime.historyAction(operator, 'root', request, control.signal)
  const outcome = pending.then(value => ({ value }), error => ({ error }))
  await Promise.race([entered.promise, outcome.then(() => { throw new Error('cleanup settled before reaching the committed suppression barrier') })])
  control.abort(new Error('User cancelled after derived history commit'))
  resume.resolve()
  const result = await outcome
  assert.equal(result.error, undefined, 'committed derived changes require a truthful partial receipt, not a claim that nothing happened')
  assert.equal(result.value.phase, 'partial')
  assert.equal(result.value.operationId, request.request.operationId)
  assert.equal(result.value.derivedHistoryDeleted, true)
  assert.equal(result.value.sourceRecordsDeleted, false)
  assert.equal(result.value.nativeConversationDeleted, false)
  assert.deepEqual(await f.instrumentStorage.read(before.instance.instrumentInstanceId), sourceBefore, 'source CAS must not start after cancellation')
  const retained = await history.read()
  assert(retained.rows.some(row => row.kind === 'task-reference' && row.purged))
  assert(!JSON.stringify(retained).includes('cancel-old-source-secret'), 'suppression must not be rolled back or its body resurrected')
  assert(retained.suppression.length > 0)
  const page = await f.runtime.historyAction(operator, 'root', { action: 'query', query: { kind: 'task-reference' } }, signal())
  const detail = await f.runtime.historyAction(operator, 'root', { action: 'detail', historyIds: page.rows.map(row => row.historyId) }, signal())
  assert(!JSON.stringify(detail).includes('cancel-old-source-secret'), 'a later source refresh must honor the committed suppression')
  const finished = await f.runtime.historyAction(operator, 'root', request, signal())
  assert.equal(finished.sourceRecordsDeleted, true, 'a fresh authorized signal must recover the same durable plan, not replay terminal partial forever')
  const sourceAfter = await f.instrumentStorage.read(before.instance.instrumentInstanceId)
  assert(!JSON.stringify(sourceAfter).includes('cancel-old-source-secret'))
  assert(JSON.stringify(sourceAfter).includes('current-report'))
  const replay = await f.runtime.historyAction(operator, 'root', request, signal())
  assert.equal(replay.replayed, true)
  assert.deepEqual(await f.instrumentStorage.read(before.instance.instrumentInstanceId), sourceAfter)
})

test('abort during source core load still fences the not-yet-started source CAS and preserves recoverable suppression', async t => {
  const { f, before, request } = await ready(t)
  const history = [...f.units].find(([key]) => key.startsWith('history_'))?.[1]
  assert(history)
  const read = f.instrumentStorage.read.bind(f.instrumentStorage)
  const sourceBefore = await read(before.instance.instrumentInstanceId)
  const swap = f.instrumentStorage.compareAndSwap.bind(f.instrumentStorage)
  const entered = Promise.withResolvers(), resume = Promise.withResolvers()
  t.after(() => resume.resolve())
  let pause = true, sourceCAS = 0
  f.instrumentStorage.read = async (...args) => {
    const derived = await history.read()
    // Initial refresh reads have no suppression; the mutation's own source
    // load occurs only after the derived domain has actually committed.
    if (pause && derived.rows.some(row => row.kind === 'task-reference' && row.purged)) {
      pause = false; entered.resolve(); await resume.promise
    }
    return read(...args)
  }
  f.instrumentStorage.compareAndSwap = async (...args) => { sourceCAS++; return swap(...args) }
  const control = new AbortController()
  const pending = f.runtime.historyAction(operator, 'root', request, control.signal)
  const outcome = pending.then(value => ({ value }), error => ({ error }))
  await Promise.race([entered.promise, outcome.then(() => { throw new Error('cleanup settled before the source core load barrier') })])
  assert.equal(sourceCAS, 0, 'source API entry is not a source CAS acceptance receipt')
  control.abort(new Error('User cancelled during source load before its CAS'))
  resume.resolve()
  const result = await outcome
  assert.equal(result.error, undefined)
  assert.equal(result.value.phase, 'partial')
  assert.equal(result.value.derivedHistoryDeleted, true)
  assert.equal(result.value.sourceRecordsDeleted, false)
  assert.equal(result.value.sourceRemovedVersions, 0)
  assert.equal(result.value.sourceOutcome, 'not-started')
  assert.equal(sourceCAS, 0, 'the trusted cancellation signal must reach the core pre-CAS boundary')
  assert.deepEqual(await read(before.instance.instrumentInstanceId), sourceBefore)
  const suppressed = await history.read()
  assert(suppressed.suppression.length > 0)
  assert(!JSON.stringify(suppressed).includes('cancel-old-source-secret'))
  const finished = await f.runtime.historyAction(operator, 'root', request, signal())
  assert.equal(finished.sourceRecordsDeleted, true)
  assert.equal(sourceCAS, 1)
  const after = await read(before.instance.instrumentInstanceId)
  assert(!JSON.stringify(after).includes('cancel-old-source-secret'))
  assert(JSON.stringify(after).includes('current-report'))
})

test('window checkpoint acknowledgment survives cancellation without starting the source purge', async t => {
  const f = await fixture(t, { initialPolicy: policy() })
  f.ports.nativeActivity = async () => ({ known: false, reason: 'synthetic-window-old-marker', liveAgents: [...f.agents.values()] })
  await f.reopen(); await f.read()
  f.ports.nativeActivity = async () => ({ known: false, reason: 'synthetic-window-current-marker', liveAgents: [...f.agents.values()] })
  await f.reopen(); const before = await f.read()
  await seedLegacyHistory(f)
  const request = { action: 'purge-source', domain: 'windows', request: { operationId: 'checkpoint-ack-cancel', expectedRevision: before.windows.revision, throughRevision: before.windows.revision, targets: [{ kind: 'knowledge' }] } }
  const control = new AbortController(), swap = f.windowStorage.compareAndSwap.bind(f.windowStorage)
  let checkpoints = 0, purges = 0
  f.windowStorage.compareAndSwap = async (...args) => {
    const next = args[2], kind = next.historyActions?.at(-1)?.kind
    if (kind === 'compact') checkpoints++; if (kind === 'purge') purges++
    const committed = await swap(...args)
    if (committed && kind === 'compact') control.abort(new Error('synthetic cancellation after checkpoint acknowledgment'))
    return committed
  }
  const partial = await f.runtime.historyAction(operator, 'root', request, control.signal)
  assert.equal(partial.phase, 'partial'); assert.equal(partial.sourceRecordsDeleted, false)
  assert.equal(partial.sourceOutcome, 'checkpoint-committed-purge-not-started')
  assert.equal(partial.checkpointAppliedRevision, before.windows.revision + 1)
  assert.equal(checkpoints, 1); assert.equal(purges, 0)
  assert.equal(Object.hasOwn(partial, 'snapshot'), false)
  const durable = await f.windowStorage.read(before.instance.instrumentInstanceId)
  assert.equal(durable.revision, before.windows.revision + 1)
  assert(JSON.stringify(durable).includes('synthetic-window-old-marker'))
  const finished = await f.runtime.historyAction(operator, 'root', request, signal())
  assert.equal(finished.sourceRecordsDeleted, true); assert.equal(purges, 1)
  assert(!JSON.stringify(await f.windowStorage.read(before.instance.instrumentInstanceId)).includes('synthetic-window-old-marker'))
})

test('a window purge read failure after a confirmed checkpoint is not an unknown deletion', async t => {
  const f = await fixture(t, { initialPolicy: policy() })
  f.ports.nativeActivity = async () => ({ known: false, reason: 'fixture window old', liveAgents: [...f.agents.values()] })
  await f.reopen(); await f.read()
  f.ports.nativeActivity = async () => ({ known: false, reason: 'fixture window current', liveAgents: [...f.agents.values()] })
  await f.reopen(); const before = await f.read()
  await seedLegacyHistory(f)
  const request = { action: 'purge-source', domain: 'windows', request: { operationId: 'window-purge-load-failure', expectedRevision: before.windows.revision, throughRevision: before.windows.revision, targets: [{ kind: 'knowledge' }] } }
  const read = f.windowStorage.read.bind(f.windowStorage), swap = f.windowStorage.compareAndSwap.bind(f.windowStorage)
  let checkpoint = false, purges = 0
  f.windowStorage.read = async (...args) => { if (checkpoint) throw new Error('fixture purge load failed'); return read(...args) }
  f.windowStorage.compareAndSwap = async (...args) => {
    const kind = args[2].historyActions?.at(-1)?.kind
    if (kind === 'purge') purges++
    const committed = await swap(...args)
    if (committed && kind === 'compact') checkpoint = true
    return committed
  }
  const partial = await f.runtime.historyAction(operator, 'root', request, signal())
  assert.equal(partial.phase, 'partial'); assert.equal(partial.sourceOutcome, 'checkpoint-committed-purge-not-started')
  assert.equal(partial.sourceRecordsDeleted, false); assert.equal(partial.sourceRemovedVersions, 0)
  assert.equal(partial.checkpointAppliedRevision, before.windows.revision + 1); assert.equal(purges, 0)
  f.windowStorage.read = read
  const finished = await f.runtime.historyAction(operator, 'root', request, signal())
  assert.equal(finished.sourceRecordsDeleted, true); assert.equal(purges, 1)
})

test('a refused source CAS is not uncertain and is not retried after cancellation', async t => {
  const { f, before, request } = await ready(t)
  const old = await f.instrumentStorage.read(before.instance.instrumentInstanceId)
  const control = new AbortController()
  let attempts = 0
  f.instrumentStorage.compareAndSwap = async () => { attempts++; control.abort(new Error('cancel after a refused source CAS')); return false }
  const partial = await f.runtime.historyAction(operator, 'root', request, control.signal)
  assert.equal(partial.phase, 'partial'); assert.equal(partial.sourceOutcome, 'not-started')
  assert.equal(partial.sourceRemovedVersions, 0); assert.equal(partial.sourceRecordsDeleted, false)
  assert.equal(attempts, 1); assert.deepEqual(await f.instrumentStorage.read(before.instance.instrumentInstanceId), old)
})

test('source validation conflict reports no source CAS and preserves prior derived changes', async t => {
  const { f, before, request } = await ready(t)
  const old = await f.instrumentStorage.read(before.instance.instrumentInstanceId)
  const operationId = old.events.at(-1).command.operationId
  let attempts = 0
  f.instrumentStorage.compareAndSwap = async () => { attempts++; return false }
  const partial = await f.runtime.historyAction(operator, 'root', { ...request, request: { ...request.request, operationId } }, signal())
  assert.equal(partial.phase, 'partial'); assert.match(partial.error, /business command/)
  assert.equal(partial.derivedPurgedRows, 1); assert.equal(partial.sourceOutcome, 'not-started')
  assert.equal(partial.sourceRemovedVersions, 0); assert.equal(partial.sourceRecordsDeleted, false)
  assert.equal(attempts, 0); assert.deepEqual(await f.instrumentStorage.read(before.instance.instrumentInstanceId), old)
})
