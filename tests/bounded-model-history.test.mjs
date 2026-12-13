import assert from 'node:assert/strict'
import { createHash, Hash } from 'node:crypto'
import { test } from 'node:test'
import { caller, mountedFixture, operator, policy, signal, workflow } from './fixtures/runtime-host.mjs'

// Approved public seam: mounted SDK execution/render plus RuntimeFacade's authorized full detail.
// Counters at the retained storage and crypto boundaries; only synthetic bodies are observed.
const bytes = value => Buffer.byteLength(JSON.stringify(value))
async function read(f, name, request, agent = f.root) {
  const result = await f.execute(name, { request }, agent)
  assert.notEqual(result.isError, true, result.error?.message)
  const text = result.content.find(block => block.type === 'text').text
  assert.ok(Buffer.byteLength(text) <= 65536, name + ' rendered budget')
  const value = JSON.parse(text)
  assert.equal(value.schemaVersion, 2)
  assert.ok(bytes(value) <= (value.kind === 'receipt' ? 8192 : 65536), name + ' typed/rendered JSON budget')
  return value
}
async function body(f, locator) {
  const pieces = []
  let offset = 0, expectedHash, total
  for (let count = 0; count < 100; count++) {
    const piece = await read(f, 'mattpocock_record', { action: 'detail', locator, offset })
    assert.equal(piece.kind, 'content')
    assert.equal(piece.offset, offset)
    assert.equal(piece.nextOffset, offset + Buffer.byteLength(piece.data))
    if (expectedHash !== undefined) assert.equal(piece.contentHash, expectedHash)
    expectedHash = piece.contentHash; total = piece.totalBytes
    pieces.push(piece.data)
    if (piece.done) {
      const text = pieces.join('')
      assert.equal(Buffer.byteLength(text), total)
      assert.equal(createHash('sha256').update(text).digest('hex'), expectedHash)
      return JSON.parse(text)
    }
    assert.ok(piece.nextOffset > offset, 'non-EOF reads progress')
    offset = piece.nextOffset
  }
  assert.fail('content did not terminate')
}

test('large history pages advance from the emitted row; detail distinguishes missing, deferred and purged bodies', async t => {
  let sourceReads = 0, historyReads = 0, countWork = false
  const encodedBodies = []
  const update = Hash.prototype.update
  t.mock.method(Hash.prototype, 'update', function (data, ...args) {
    if (countWork) {
      const text = typeof data === 'string' ? data : Buffer.isBuffer(data) ? data.toString('utf8') : ''
      for (const matched of text.matchAll(/Synthetic-History-Body-(\d+)-/g)) encodedBodies.push(Number(matched[1]))
    }
    return update.call(this, data, ...args)
  })
  const f = await mountedFixture(t, { runtimeCreated(runtime, ports) {
    const readSource = runtime.readModelSource.bind(runtime)
    runtime.readModelSource = (...args) => {
      if (countWork && args[2].domain === 'history') sourceReads++
      return readSource(...args)
    }
    const open = ports.openUnitStorage.bind(ports)
    ports.openUnitStorage = async (name, ...args) => {
      const store = await open(name, ...args)
      if (!name.startsWith('history_')) return store
      return { read() { if (countWork) historyReads++; return store.read() }, compareAndSwap: store.compareAndSwap.bind(store) }
    }
  } })
  await f.saveEnabledFixturePolicy(policy())
  // Tracer fails on the old model contract before creating the large fixture.
  await read(f, 'mattpocock_record', { action: 'read' })
  await f.runtime.applyInstrument(caller('root'), 'root', { operationId: 'history-flow', expectedRevision: 0,
    workflowId: 'flow', action: 'put-workflow', value: workflow }, signal())
  const count = 100
  for (let index = 0; index < count; index++) await f.runtime.applyInstrument(caller('root'), 'root', {
    operationId: 'history-decision-' + index, expectedRevision: index + 1, workflowId: 'flow',
    action: 'put-decision', decisionId: 'D' + '\\'.repeat(64) + index, value: {
      question: 'Question-' + index + ' ' + '\n'.repeat(9000), status: 'pending', pending: true,
      result: 'Synthetic-History-Body-' + index + '-' + ' 漢😀\\"' } }, signal())
  const ids = [], sequences = []
  let next = { tool: 'mattpocock_history', request: { action: 'query', query: { kind: 'decision', limit: 100 } } }, pages = 0
  do {
    countWork = pages === 0
    const page = await read(f, next.tool, next.request)
    countWork = false
    if (pages === 0) {
      t.diagnostic(JSON.stringify({ firstPageRows: page.rows.length, firstPageBytes: bytes(page), historyReads, sourceReads, bodyHashes: encodedBodies.length }))
      assert.equal(sourceReads, 0, 'a page must not independently authorize/resolve each history row')
      assert.ok(historyReads <= 4, 'capture plus page selection may read retained storage a constant number of times')
      assert.deepEqual(encodedBodies, page.rows.map(row => Number(JSON.parse(row.recordId)[1].match(/\d+$/)[0])), 'only emitted bodies pay the full locator hash cost')
    }
    assert.ok(page.rows.length > 0, 'nonempty retained query makes progress')
    for (const row of page.rows) { ids.push(row.historyId); sequences.push(row.sequence) }
    if (page.nextCursor !== null) assert.equal(page.nextCursor.after, page.rows.at(-1).sequence)
    assert.equal(page.more, page.nextCursor !== null)
    assert.equal(page.next === null, !page.more)
    if (page.next !== null) assert.deepEqual(page.next, { tool: 'mattpocock_history', request: { action: 'query', query: { kind: 'decision', limit: 100, cursor: page.nextCursor } } })
    next = page.next
    pages++
    assert.ok(pages < 20)
  } while (next !== null)
  assert.ok(pages >= 2, 'large metadata hits the final JSON byte budget')
  assert.equal(ids.length, count)
  assert.equal(new Set(ids).size, count, 'byte packing never drops or duplicates a retained row')
  assert.equal(new Set(sequences).size, count)
  // Test both published detail callers using tail IDs and opaque IDs that must
  // remain missing even when a number parser could interpret their suffixes.
  const found = ids.slice(-10).reverse()
  const absentIds = ['h:01', 'h:1.0', 'h:+1', 'h:0x1', 'h:1e0', 'h:0', 'h:-1', 'h:9007199254740993', 'h:999999', 'not-a-history-id']
  const detailQuery = { action: 'detail', historyIds: [...found, ...absentIds] }
  let candidates = 0, runtimeCandidates, runtimeDetail, mountedDetail
  const find = Array.prototype.find
  Array.prototype.find = function (predicate, receiver) {
    if (this.length < count || this[0]?.historyId !== 'h:1') return find.call(this, predicate, receiver)
    return find.call(this, function (...args) { candidates++; return Reflect.apply(predicate, this, args) }, receiver)
  }
  try {
    runtimeDetail = await f.runtime.historyAction(caller('root'), 'root', detailQuery, signal())
    runtimeCandidates = candidates
    candidates = 0
    mountedDetail = await read(f, 'mattpocock_history', detailQuery)
  } finally { Array.prototype.find = find }
  t.diagnostic(JSON.stringify({ detailRequested: detailQuery.historyIds.length, runtimeCandidates, mountedCandidates: candidates }))
  for (const result of [runtimeDetail, mountedDetail]) {
    assert.deepEqual(result.rows.map(row => row.historyId), found)
    assert.deepEqual(result.missingHistoryIds, absentIds)
  }
  assert.ok(runtimeCandidates <= count, 'full detail must not scan retained rows once for every ID')
  assert.ok(candidates <= count, 'model detail must not scan retained rows once for every ID')
  const allTwenty = ids.slice(0, 20)
  const batch = await read(f, 'mattpocock_history', { action: 'detail', historyIds: allTwenty })
  assert.deepEqual(new Set([...batch.rows.map(row => row.historyId), ...batch.remainingHistoryIds]), new Set(allTwenty))
  assert.deepEqual(batch.missingHistoryIds, [])
  const deliveredDetails = batch.rows.map(row => row.historyId)
  let detailPage = batch, detailPages = 1
  while (detailPage.next !== null) {
    assert.deepEqual(detailPage.next, { tool: 'mattpocock_history', request: { action: 'detail', historyIds: detailPage.remainingHistoryIds } })
    detailPage = await read(f, detailPage.next.tool, detailPage.next.request)
    deliveredDetails.push(...detailPage.rows.map(row => row.historyId))
    assert.ok(++detailPages <= 20)
  }
  assert.deepEqual(detailPage.remainingHistoryIds, [])
  assert.deepEqual(new Set(deliveredDetails), new Set(allTwenty))
  assert.equal(deliveredDetails.length, allTwenty.length, 'unmodified detail next requests never duplicate or omit deferred rows')
  t.diagnostic(JSON.stringify({ requestedLargeDetails: 20, deliveredRows: batch.rows.length, deferredRows: batch.remainingHistoryIds.length, resultBytes: bytes(batch) }))
  const selected = ids.slice(0, 19), absent = 'history-id-that-was-never-recorded'
  const detail = await read(f, 'mattpocock_history', { action: 'detail', historyIds: [...selected, absent] })
  assert.deepEqual(detail.missingHistoryIds, [absent])
  assert.deepEqual(new Set([...detail.rows.map(row => row.historyId), ...detail.remainingHistoryIds]), new Set(selected))
  assert(!detail.remainingHistoryIds.includes(absent))
  const row = detail.rows[0]
  assert.ok(row.detail?.locator)
  const expected = await f.runtime.historyAction(caller('root'), 'root', { action: 'detail', historyIds: [row.historyId] }, signal())
  assert.deepEqual(await body(f, row.detail.locator), expected.rows[0], 'locator reconstructs the actual authorized retained row')
  await read(f, 'mattpocock_history', { action: 'purge', historyIds: [row.historyId] })
  const old = await f.execute('mattpocock_record', { request: { action: 'detail', locator: row.detail.locator } })
  assert.equal(old.isError, true, 'purge cannot resurrect a previously selected body')
  assert.ok(bytes(old.error) <= 8192)
  const tombstone = await read(f, 'mattpocock_history', { action: 'detail', historyIds: [row.historyId] })
  assert.equal(tombstone.rows[0].purged, true)
  assert.equal(tombstone.rows[0].detail, undefined)
  assert.deepEqual(tombstone.missingHistoryIds, [])
  const current = await read(f, 'mattpocock_record', { action: 'read', query: { kind: 'decision', limit: 20 } })
  assert.equal(current.total, count, 'purging a derived copy does not delete current business obligations')
  await f.runtime.assign(caller('root'), { sessionId: 'child' }, signal())
  const childHistory = await f.execute('mattpocock_history', { request: { action: 'query' } }, f.child)
  assert.equal(childHistory.isError, true, 'assigned current scope does not become coordinator history access')
  const childBody = await f.execute('mattpocock_record', { request: { action: 'detail', locator: detail.rows.at(-1).detail.locator } }, f.child)
  assert.equal(childBody.isError, true, 'a locator is not an access grant')
  t.diagnostic(JSON.stringify({ retainedDecisions: count, queryPages: pages, maximumReadBytes: 65536 }))
})

test('warm history continuation reauthorizes and rereads its source without hashing the unchanged body', async t => {
  const marker = 'Synthetic-Continuation-Marker'
  let hashUpdates = 0, reads = 0
  const update = Hash.prototype.update
  t.mock.method(Hash.prototype, 'update', function (data, ...args) {
    if ((typeof data === 'string' ? data : Buffer.isBuffer(data) ? data.toString('utf8') : '').includes(marker)) hashUpdates++
    return update.call(this, data, ...args)
  })
  const f = await mountedFixture(t, { runtimeCreated(_runtime, ports) {
    const open = ports.openUnitStorage.bind(ports)
    ports.openUnitStorage = async (name, ...args) => {
      const store = await open(name, ...args)
      if (!name.startsWith('history_')) return store
      return { read() { reads++; return store.read() }, compareAndSwap: store.compareAndSwap.bind(store) }
    }
  } })
  await f.saveEnabledFixturePolicy(policy())
  await read(f, 'mattpocock_record', { action: 'apply', command: { action: 'put-workflow', operationId: 'content-flow', expectedRevision: 0, workflowId: 'flow', value: workflow } })
  await read(f, 'mattpocock_record', { action: 'apply', command: { action: 'put-decision', operationId: 'content-decision', expectedRevision: 1, workflowId: 'flow', decisionId: 'D', value: { question: 'Question?', status: 'pending', pending: true, result: marker + '漢😀\"'.repeat(12000), context: '文字\\'.repeat(12000) } } })
  const page = await read(f, 'mattpocock_history', { action: 'query', query: { kind: 'decision' } })
  const row = page.rows[0], locator = row.detail.locator
  const first = await read(f, 'mattpocock_record', { action: 'detail', locator })
  assert.equal(first.done, false)
  reads = hashUpdates = 0
  const next = await read(f, first.next.tool, first.next.request)
  assert.equal(next.contentHash, first.contentHash)
  assert.equal(next.offset, first.nextOffset)
  assert.equal(reads, 1, 'continuation still proves current storage availability')
  t.diagnostic(JSON.stringify({ selectedBodyBytes: first.totalBytes, nextEnvelopeBytes: bytes(next), rereads: reads, hashUpdates }))
  assert.equal(hashUpdates, 0, 'the already verified exact source must not be re-encoded or hashed')
  const otherCaller = await f.execute(first.next.tool, { request: first.next.request }, f.child)
  assert.equal(otherCaller.isError, true, 'a warm owner locator grants nothing to another session')
  await read(f, 'mattpocock_history', { action: 'purge', historyIds: [row.historyId] })
  const removed = await f.execute(first.next.tool, { request: first.next.request })
  assert.equal(removed.isError, true, 'a warm cache cannot retain access after purge')
})

test('a warm history locator cannot continue after collaboration policy revocation', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  await read(f, 'mattpocock_record', { action: 'apply', command: { action: 'put-workflow', operationId: 'revoked-flow', expectedRevision: 0, workflowId: 'flow', value: workflow } })
  const page = await read(f, 'mattpocock_history', { action: 'query', query: { kind: 'workflow' } })
  const request = { action: 'detail', locator: page.rows[0].detail.locator }
  await read(f, 'mattpocock_record', request)
  await f.runtime.savePolicy(operator, { ...policy(), extensionEnabled: false }, 1, signal())
  const denied = await f.execute('mattpocock_record', { request })
  assert.equal(denied.isError, true, 'a warm encoded result cannot bypass current collaboration policy')
})

test('an oversized immutable history body encodes only the requested range on warm seeks', async t => {
  const marker = 'SyntheticIndexedMeaning'
  const text = (marker + '漢😀\"').repeat(2600).slice(0, 65_000)
  const statuses = Array.from({ length: 64 }, (_, index) => ({ statusKey: 's' + index, label: 'Status ' + index, meaning: text }))
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  await f.runtime.applyInstrument(caller('root'), 'root', { operationId: 'large-workflow', expectedRevision: 0, workflowId: 'flow', action: 'put-workflow', value: { ...workflow, axes: [{ ...workflow.axes[0], statuses }] } }, signal())
  const page = await read(f, 'mattpocock_history', { action: 'query', query: { kind: 'workflow' } })
  const row = page.rows[0], locator = row.detail.locator
  const source = await f.runtime.historyAction(caller('root'), 'root', { action: 'detail', historyIds: [row.historyId] }, signal())
  const wire = Buffer.from(JSON.stringify(source.rows[0], (_key, value) => value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]])) : value))
  assert.ok(wire.length > 4 * 1024 * 1024, 'legal source exceeds the strong UTF-8 cache')
  const begin = await read(f, 'mattpocock_record', { action: 'detail', locator })
  assert.equal(begin.totalBytes, wire.length)
  assert.equal(begin.contentHash, createHash('sha256').update(wire).digest('hex'))
  const far = wire.lastIndexOf(Buffer.from('漢'), wire.length - 20_000)
  assert.ok(far > 4 * 1024 * 1024)
  let bodyHashParts = 0, encodedBodyBytes = 0
  const update = Hash.prototype.update, from = Buffer.from
  t.mock.method(Hash.prototype, 'update', function (data, ...args) {
    if ((typeof data === 'string' ? data : Buffer.isBuffer(data) ? data.toString('utf8') : '').includes(marker)) bodyHashParts++
    return update.call(this, data, ...args)
  })
  t.mock.method(Buffer, 'from', function (data, ...args) {
    if (typeof data === 'string' && data.includes(marker)) encodedBodyBytes += Buffer.byteLength(data)
    return from.call(this, data, ...args)
  })
  const requested = [far, begin.nextOffset, wire.length]
  for (const offset of requested) {
    const piece = await read(f, 'mattpocock_record', { action: 'detail', locator, offset })
    assert.equal(piece.contentHash, begin.contentHash)
    assert.equal(piece.totalBytes, wire.length)
    assert.equal(piece.data, wire.toString('utf8', offset, piece.nextOffset))
    assert.equal(piece.done, piece.nextOffset === wire.length)
  }
  const midCodePoint = await f.execute('mattpocock_record', { request: { action: 'detail', locator, offset: far + 1 } })
  assert.equal(midCodePoint.isError, true)
  t.diagnostic(JSON.stringify({ totalBytes: wire.length, warmRequests: requested.length + 1, bodyHashParts, encodedBodyBytes }))
  assert.equal(bodyHashParts, 0, 'unchanged oversized bodies must not be hashed again')
  assert.ok(encodedBodyBytes < 4 * 65536, 'only canonical parts touching the byte windows need encoding')
})

test('mounted history reports a safe source refresh failure without changing the operator result', async t => {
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
  const model = await read(f, 'mattpocock_history', request)
  assert.equal(model.sourceRefresh.status, 'unknown')
  assert.ok(model.sourceRefresh.failures.includes('records: unavailable'))
  assert.ok(!JSON.stringify(model).includes(marker))
  const operatorRead = await f.runtime.historyAction(operator, 'root', request, signal())
  assert.ok(operatorRead.sourceRefresh.failures.some(stage => stage.includes(marker)))
})
