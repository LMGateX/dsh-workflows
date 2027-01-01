import assert from 'node:assert/strict'
import test from 'node:test'
import { core, deferred, signal } from './fixtures/runtime-host.mjs'

const { RunReceipts, parseRunJournal, RUN_RECEIPT_LIMIT } = await import('../src/controls/run-receipts.ts')

const scope = { ownerSessionId: 'owner', parentSessionId: 'creator', sessionId: 'subject', policyRevision: 7,
  ownerCreatedAt: 10, lineage: 'ancestors', workspace: 'work', instance: 'test', modeEpoch: 0 }
const start = runId => ({ kind: 'start', sessionId: 'subject', parentSessionId: 'creator', runId, provider: 'lab' })
const end = (runId, outcome = 'completed') => ({ ...start(runId), kind: 'end', outcome })

function setup() {
  const store = new core.MemoryVersionedStorage(parseRunJournal)
  const f = { store, scope, generation: 0, writes: 0, async beforeWrite() {}, async beforeRead() {} }
  const journal = {
    async read() { await f.beforeRead(); return store.read() },
    async compareAndSwap(rev, next) { f.writes++; await f.beforeWrite(); return store.compareAndSwap(rev, next) },
  }
  f.mount = () => new RunReceipts({ epoch: () => f.generation, open: async () => journal,
    capture(id) {
      assert.equal(id, f.scope.sessionId)
      const current = f.scope
      return async () => ({ scope: current, valid: () => current === f.scope })
    },
  })
  f.log = f.mount()
  f.read = (input = {}, abort = signal()) => f.log.read('owner', { sessionId: 'subject', ...input }, abort)
  return f
}

test('a pending edge is visible before the first await and cancellation does not release its fence', async () => {
  const f = setup(), entered = deferred(), next = deferred()
  f.beforeWrite = async () => { entered.resolve(); await next.promise }
  const writing = f.log.observe(start('one'))
  const immediate = f.read()
  await entered.promise
  try {
    const cut = await immediate
    assert.equal(cut.status, 'pending')
    assert.deepEqual(cut.rows, [])
    assert.equal(cut.cursor, null)
    const controller = new AbortController()
    const blocked = f.read({ wait: true }, controller.signal)
    controller.abort()
    await assert.rejects(blocked, { name: 'AbortError' })
    assert.equal((await f.read()).status, 'pending')
  } finally { next.resolve(); await writing }
  assert.equal((await f.read()).rows[0].start, 1)
})

test('delayed end changes only that run and the cursor returns it even after a newer activation', async () => {
  const f = setup()
  await f.log.observe(start('earlier'))
  await f.log.observe(start('later'))
  await f.log.observe(end('later', 'refusal'))
  const before = await f.read()
  const arriving = f.log.observe(end('earlier'))
  const current = await f.read({ wait: true, after: before.cursor })
  await arriving
  assert.deepEqual(current.rows.map(r => [r.runId, r.start, r.end, r.outcome]), [['earlier', 1, 4, 'completed']])
  assert.equal((await f.read({ runId: 'later' })).rows[0].outcome, 'refusal')
  await f.log.observe(end('earlier'))
  assert.equal(f.writes, 4)
  f.log = f.mount()
  const again = await f.read()
  assert.equal(again.status, 'gap')
  assert.equal(again.rows.length, 2)
  assert.equal(f.writes, 4, 'no registration or history writes on a read')
})

test('neither a changed terminal reason nor a conflicting provider can replace a proved pair', async () => {
  for (const other of [end('run', 'error'), { ...start('run'), provider: 'other' }]) {
    const f = setup()
    await f.log.observe(start('run'))
    await f.log.observe(end('run'))
    await f.log.observe(other)
    const page = await f.read()
    assert.equal(page.status, 'gap')
    assert.equal(page.rows[0].conflict, true)
    assert.equal(page.rows[0].outcome, null)
    assert.notEqual(page.rows[0].end, null)
    const counter = f.writes
    await f.log.observe(other)
    assert.equal(f.writes, counter)
  }
})

test('reversed terminal evidence stays marked and is never attached to another run', async () => {
  const f = setup()
  await f.log.observe(end('run'))
  assert.equal((await f.read()).rows[0].start, null)
  await f.log.observe(start('run'))
  const after = await f.read()
  assert.equal(after.status, 'gap')
  assert.ok(after.rows[0].end < after.rows[0].start)
})

test('changing an effective scope during a read discards the cut and fences an old cursor', async () => {
  const f = setup(), reading = deferred(), go = deferred()
  await f.log.observe(start('same'))
  const before = await f.read()
  f.beforeRead = async () => { reading.resolve(); await go.promise }
  const outstanding = f.read()
  await reading.promise
  f.scope = { ...scope, policyRevision: 9 }; f.generation++; go.resolve()
  await assert.rejects(outstanding)
  await assert.rejects(f.read({ after: before.cursor }))
  assert.deepEqual((await f.read()).rows, [])
})

test('bounded retention and continuation do not turn a pruned prefix into an empty history', async () => {
  const f = setup()
  const initial = await f.read()
  for (let n = 0; n < RUN_RECEIPT_LIMIT + 3; n++) await f.log.observe(start('run-' + n))
  let page = await f.read({ after: initial.cursor })
  assert.equal(page.status, 'gap')
  assert.ok(page.more)
  const seen = new Set()
  while (true) {
    for (const row of page.rows) { assert.ok(!seen.has(row.runId)); seen.add(row.runId) }
    if (!page.more) break
    page = await f.read({ after: page.cursor })
  }
  assert.equal(seen.size, RUN_RECEIPT_LIMIT)
  assert.ok(!seen.has('run-0'))
  assert.equal((await f.read({ runId: 'run-0' })).status, 'gap')
})

test('a failed store is a gap, not an observation exception or a trusted negative', async () => {
  const f = setup()
  f.beforeWrite = async () => { throw Error('private text never exposed') }
  await f.log.observe(start('unknown'))
  const page = await f.read()
  assert.equal(page.status, 'gap')
  assert.ok(!JSON.stringify(page).includes('private'))
  f.beforeRead = f.beforeWrite
  const unavailable = await f.read()
  assert.equal(unavailable.status, 'gap')
  assert.equal(unavailable.cursor, null)
})

test('malformed storage or request fields fail closed; response mutations do not change history', async () => {
  const f = setup()
  await f.log.observe(start('one'))
  const doc = await f.store.read()
  assert.throws(() => parseRunJournal({ ...doc, content: 'not an input' }))
  assert.throws(() => parseRunJournal({ ...doc, revision: 0 }))
  await assert.rejects(f.read({ messageId: 'not-a-run' }))
  await assert.rejects(f.read({ request: 'not-authority' }))
  const view = await f.read()
  assert.throws(() => { view.rows[0].outcome = 'completed' })
  assert.equal((await f.read()).rows[0].outcome, null)
})

test('the caller admission await cannot move a read past a later end', async () => {
  const f = setup(), entered = deferred(), release = deferred()
  await f.log.observe(start('visible'))
  const authorize = async () => { entered.resolve(); await release.promise }
  const cut = f.log.read('owner', { sessionId: 'subject', wait: true }, signal(), authorize)
  assert.equal(await Promise.race([entered.promise.then(() => 'admitted'), cut.then(() => 'skipped')]), 'admitted')
  await f.log.observe(end('visible'))
  release.resolve()
  const result = await cut
  assert.equal(result.status, 'pending')
  assert.equal(result.cursor, null)
  assert.deepEqual(result.rows, [])
  assert.equal((await f.read()).rows[0].outcome, 'completed')
})

test('an undeclared hole cannot be read as complete or repaired by appending another run', async () => {
  const f = setup()
  await f.log.observe(start('first'))
  await f.log.observe(start('later'))
  const full = await f.store.read()
  assert.throws(() => parseRunJournal({ ...full, entries: full.entries.slice(1) }))
  assert.throws(() => parseRunJournal({ ...full, retiredThrough: 1, entries: full.entries.slice(1) }))
  assert.throws(() => parseRunJournal({ ...full, retiredThrough: 1 }))
})

test('late completion keeps its old start even after older finished entries expire', async () => {
  const f = setup()
  await f.log.observe(start('long'))
  for (let i = 1; i < RUN_RECEIPT_LIMIT; i++) await f.log.observe(start(`other-${i}`))
  await f.log.observe(end('long'))
  await f.log.observe(start('recent'))
  const cut = await f.read({ runId: 'long' })
  assert.equal(cut.status, 'gap')
  assert.equal(cut.rows[0].start, 1)
  assert.equal(cut.rows[0].end, RUN_RECEIPT_LIMIT + 1)
  assert.equal(cut.rows[0].outcome, 'completed')
  const state = await f.store.read()
  assert.equal(state.retiredThrough, 2)
  assert.deepEqual(parseRunJournal(structuredClone(state)), state)
})

test('an older mount cursor is never a continuation proof after its original row expires', async () => {
  const f = setup()
  await f.log.observe(start('before'))
  await f.log.observe(end('before'))
  const { cursor } = await f.read()
  f.log = f.mount()
  for (let i = 0; i < RUN_RECEIPT_LIMIT; i++) await f.log.observe(start(`new-${i}`))
  await assert.rejects(f.read({ after: cursor }), { code: 'revision-conflict' })
})

test('a new cursor cannot prove uniqueness past retention for a replayed run id', async () => {
  const f = setup()
  await f.log.observe(start('old'))
  await f.log.observe(end('old'))
  for (let i = 1; i < RUN_RECEIPT_LIMIT; i++) await f.log.observe(start(`new-${i}`))
  const { cursor } = await f.read({ runId: 'old' })
  await f.log.observe(start('extra'))
  await f.log.observe(start('old'))
  await f.log.observe(end('old', 'error'))
  const changed = await f.read({ after: cursor, runId: 'old' })
  assert.equal(changed.status, 'gap')
  assert.ok(changed.gaps.includes('retention'))
})
