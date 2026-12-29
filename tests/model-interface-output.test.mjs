import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHash } from 'node:crypto'
import { caller, bindTasks, mountedFixture, policy, signal } from './fixtures/runtime-host.mjs'

const workflow = { title: 'Flow', axes: [] }
// Approved seam: real mountHost SDK registry execute, typed output and rendered JSON.
async function execute(f, tool, request, agent = f.root) {
  const result = await f.execute(tool, { request }, agent)
  assert.notEqual(result.isError, true, result.error?.message)
  const text = result.content.find(block => block.type === 'text').text
  assert.equal(text, JSON.stringify(result.value))
  assert.deepEqual(JSON.parse(text), result.value)
  assert.equal(result.value.schemaVersion, 2)
  assert.equal(result.value.representationVersion, 2)
  assert.ok(Buffer.byteLength(text) <= (result.value.kind === 'receipt' ? 8192 : 65536))
  return result.value
}
async function setup(t) {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  await f.runtime.seedLegacyIdentity(caller('root'), 'root', { operationId: 'flow', expectedRevision: 0, action: 'put-workflow', workflowId: 'flow', value: workflow }, signal())
  return f
}

test('mounted v2 keeps small exact fields and omits long fields into separate explicit previews', async t => {
  const f = await setup(t)
  const label = 'Long 漢😀'.repeat(1000)
  await f.runtime.seedLegacyIdentity(caller('root'), 'root', { operationId: 'ref', expectedRevision: 1, workflowId: 'flow', localTicketId: 'T', action: 'put-task-reference', value: { source: { kind: 'unverified' }, locator: 'task:T', label } }, signal())
  const page = await execute(f, 'workflows_record', { action: 'read', query: { kind: 'task-reference' } })
  assert.deepEqual(page.rows[0].source, { kind: 'unverified' })
  assert.equal(page.rows[0].locator, 'task:T')
  assert.equal(Object.hasOwn(page.rows[0], 'label'), false)
  const preview = page.rows[0].previews.label
  assert.equal(preview.truncated, true)
  assert.equal(preview.totalBytes, Buffer.byteLength(label))
  assert.ok(label.startsWith(preview.text))
  assert.equal(preview.shownBytes, Buffer.byteLength(preview.text))
})

test('mounted current target selects composite identities exactly and rejects ambiguous selectors', async t => {
  const f = await setup(t)
  await f.runtime.seedLegacyIdentity(caller('root'), 'root', { operationId: 'ref', expectedRevision: 1, workflowId: 'flow', localTicketId: 'T', action: 'put-task-reference', value: { source: { kind: 'unverified' }, locator: 'task:A' } }, signal())
  for (const [kind, target, recordId] of [
    ['workflow', { workflowId: 'flow' }, 'flow'],
    ['task-reference', { workflowId: 'flow', localTicketId: 'T' }, '["flow","T"]'],
  ]) {
    const modern = await execute(f, 'workflows_record', { action: 'read', query: { kind, target } })
    const legacy = await execute(f, 'workflows_record', { action: 'read', query: { kind, workflowId: 'flow', recordId } })
    assert.equal(modern.rows.length, 1)
    assert.equal(modern.rows[0].recordId, recordId)
    assert.deepEqual(modern.query, legacy.query)
  }
  for (const query of [
    { kind: 'task-reference', target: { workflowId: 'flow', localTicketId: 'T' }, workflowId: 'flow' },
    { kind: 'task-reference', target: { workflowId: 'flow', localTicketId: 'T' }, recordId: '["flow","T"]' },
    { kind: 'task-reference', target: { workflowId: 'flow', decisionId: 'D' } },
    { kind: 'workflow', target: { workflowId: 'flow', localTicketId: 'T' } },
    { kind: 'health', target: { workflowId: 'flow' } },
    { kind: 'decision', target: null },
    { kind: 'decision', target: { workflowId: 'flow', decisionId: '' } },
  ]) {
    const result = await f.execute('workflows_record', { request: { action: 'read', query } })
    assert.equal(result.isError, true, JSON.stringify(query))
    await assert.rejects(f.ctx.tools.get('workflows_record').execute({ request: { action: 'read', query } }, { agent: f.root, signal: signal(), concludeTurn() {}, deferContext() {} }), error => error.code === 'invalid-input')
  }
})

test('mounted next requests execute unchanged across current pages and canonical UTF-8 body chunks', async t => {
  const f = await setup(t)
  for (let index = 0; index < 3; index++) await f.runtime.seedLegacyIdentity(caller('root'), 'root', { operationId: 'ticket-' + index, expectedRevision: index + 1, workflowId: 'flow', localTicketId: 'T' + index, action: 'put-task-reference', value: { source: { kind: 'unverified' }, locator: 'task:A' } }, signal())
  const ids = []
  let next = { tool: 'workflows_record', request: { action: 'read', query: { kind: 'task-reference', workflowId: 'flow', limit: 1 } } }
  while (next !== null) {
    const page = await execute(f, next.tool, next.request)
    ids.push(...page.rows.map(row => row.recordId))
    assert.equal(page.next === null, !page.more)
    if (page.next) {
      assert.deepEqual(page.next.request.query, { kind: 'task-reference', workflowId: 'flow', limit: 1, cursor: page.nextCursor })
      assert.equal(page.next.tool, 'workflows_record')
    }
    next = page.next
    assert.ok(ids.length <= 3)
  }
  assert.deepEqual(new Set(ids), new Set(['["flow","T0"]', '["flow","T1"]', '["flow","T2"]']))
  const context = '漢😀\n\\"'.repeat(6000)
  await f.runtime.seedLegacyIdentity(caller('root'), 'root', { operationId: 'large', expectedRevision: 4, workflowId: 'flow', localTicketId: 'D', action: 'put-task-reference', value: { source: { kind: 'unverified' }, locator: context } }, signal())
  const page = await execute(f, 'workflows_record', { action: 'read', query: { kind: 'task-reference', target: { workflowId: 'flow', localTicketId: 'D' } } })
  const chunks = []
  next = { tool: 'workflows_record', request: { action: 'detail', locator: page.rows[0].detail.locator } }
  let previous = 0, hash, total
  while (next !== null) {
    const part = await execute(f, next.tool, next.request)
    assert.equal(part.contentType, 'application/json')
    assert.equal(part.encoding, 'utf-8')
    assert.equal(part.offset, previous)
    hash ??= part.contentHash; total ??= part.totalBytes
    assert.equal(part.contentHash, hash); assert.equal(part.totalBytes, total)
    chunks.push(part.data)
    assert.equal(part.next === null, part.done)
    if (part.next) assert.deepEqual(part.next, { tool: 'workflows_record', request: { action: 'detail', locator: part.locator, offset: part.nextOffset } })
    assert.ok(part.nextOffset > previous || part.done)
    previous = part.nextOffset; next = part.next
    assert.ok(chunks.length < 20)
  }
  assert.ok(chunks.length > 1)
  const text = chunks.join('')
  assert.equal(Buffer.byteLength(text), total)
  assert.equal(createHash('sha256').update(text).digest('hex'), hash)
  assert.equal(JSON.parse(text).value.locator, context)
})

test('mounted history next preserves its structured cut/filter and absent summaries remain null', async t => {
  const f = await setup(t)
  for (let index = 0; index < 3; index++) await f.runtime.seedLegacyIdentity(caller('root'), 'root', { operationId: 'ref-' + index, expectedRevision: index + 1, workflowId: 'flow', localTicketId: 'D' + index, action: 'put-task-reference', value: { source: { kind: 'unverified' }, locator: 'task:A' } }, signal())
  const ids = []
  let next = { tool: 'workflows_history', request: { action: 'query', query: { kind: 'task-reference', limit: 1 } } }, cut
  while (next !== null) {
    const page = await execute(f, next.tool, next.request)
    assert.equal(page.rows.length, 1)
    assert.equal(page.rows[0].summary, null)
    ids.push(page.rows[0].historyId)
    cut ??= page.cut; assert.equal(page.cut, cut)
    if (page.more) {
      assert.equal(page.next.tool, 'workflows_history')
      assert.equal(page.next.request.query.kind, 'task-reference')
      assert.equal(page.next.request.query.limit, 1)
      assert.deepEqual(page.next.request.query.cursor, page.nextCursor)
      assert.equal(typeof page.nextCursor, 'object')
    } else assert.equal(page.next, null)
    next = page.next
    assert.ok(ids.length <= 3)
  }
  assert.equal(new Set(ids).size, 3)
})

test('mounted audit preserves unknown and not-recorded episode coverage without inventing zero or completion', async t => {
  const config = { schemaVersion: 1, revision: 0, defaults: { enabled: true, dryRun: true }, workspaceOverrides: {} }
  const name = 'workflows_supervision_state_' + createHash('sha256').update('root').digest('hex').slice(0, 32)
  for (const status of ['unknown', 'not-recorded']) {
    const seedUnits = new Map([['workflows_supervision_config', new Map([['state', config]])]])
    if (status === 'unknown') seedUnits.set(name, new Map([['state', { schemaVersion: 999, corrupt: true }]]))
    const f = await mountedFixture(t, { seedUnits })
    await f.saveEnabledFixturePolicy(policy())
    const overview = await execute(f, 'workflows_audit', { action: 'read' })
    assert.equal(overview.coverage.episodes.status, status)
    assert.equal(overview.collections.episode.coverage, status)
    assert.equal(overview.collections.episode.total, null)
    assert.equal(overview.collections.episode.more, null)
    assert.equal(overview.collections.episode.query, null)
    assert.equal(typeof overview.collections.episode.reason, 'string')
    const page = await execute(f, 'workflows_audit', { action: 'read', query: { kind: 'episode' } })
    assert.equal(page.coverage, status)
    assert.deepEqual(page.auditCoverage.episodes, overview.coverage.episodes)
    assert.equal(page.auditCoverage.persistence, overview.coverage.persistence)
    assert.equal(page.auditCoverage.previews, undefined)
    assert.ok(page.auditCoverage.events >= overview.coverage.events, 'live summary can gain audit tool events between reads')
    assert.equal(page.total, null)
    assert.equal(page.more, null)
    assert.equal(page.next, null)
    assert.equal(page.nextCursor, null)
    assert.equal(typeof page.reason, 'string')
    const denied = await f.execute('workflows_audit', { request: { action: 'read' } }, f.child)
    assert.equal(denied.isError, true)
  }
})

test('delivery adapter keeps responsibility pages distinct from small revision receipts', async t => {
  const f = await setup(t)
  const { createModelTools } = await import('../src/model-tools.ts')
  const model = createModelTools(f.runtime)
  const who = await model.identity(caller('root'), signal())
  const tool = 'workflows_responsibility'
  const project = async (raw, dto) => model.finish(await model.project(tool, who, raw, dto, signal()), tool, raw)
  const handle = { workflowId: 'flow', localTicketId: 'T' }
  const page = { asOf: 7, coverage: 'partial', counts: { held: 1 }, members: [], rows: [{ handle, held: true }], next: 'cursor' }
  for (const request of [{ action: 'list' }, { action: 'get', handle }]) {
    const view = await project(request, { ...page, snapshot: 'not-a-page' })
    assert.equal(view.kind, 'page')
    assert.equal(view.schemaVersion, 2)
    assert.equal(view.representationVersion, 2)
    for (const key of Object.keys(page)) assert.deepEqual(view[key], page[key])
    assert.ok(!Object.hasOwn(view, 'snapshot'))
  }
  const rights = ['facts', 'report']
  const caps = await project({ action: 'capabilities' }, { rights, subject: 'member', hintLevel: 'L0', private: 'not public' })
  assert.equal(caps.kind, 'current')
  assert.deepEqual(caps.rights, rights)
  assert.equal(caps.private, undefined)
  const saved = { revision: 4, exceptionRevision: 1, changed: true, appliedRevision: 7, replayed: true }
  for (const action of ['link', 'supersede', 'end', 'report']) {
    const raw = { action, operationId: 'operation', handle, slot: 'owner', generation: 3 }
    const receipt = await project(raw, { ...saved, diagnostic: 'private error' })
    assert.equal(receipt.kind, 'receipt')
    assert.equal(receipt.action, action)
    for (const key of Object.keys(saved)) assert.equal(receipt[key], saved[key])
    assert.doesNotMatch(JSON.stringify(receipt), /private error/u)
    assert.throws(() => model.finish({ ...receipt, extra: '文'.repeat(3000) }, tool, raw), /budget/u)
  }
})

const inboxPage = text => ({ schemaVersion: 2, representationVersion: 2, kind: 'page', action: 'list',
  items: [{ itemId: 'A', version: 'v2', stateRevision: 0, state: 'pending', sender: 'child', kind: 'agent-message',
    seq: 1, messageId: 'm', blocks: [{ type: 'text', text }] }], total: 1, next: null, complete: true,
  coverage: { startSeq: 0, end: 2, gap: false, newer: false } })
const inboxReceipt = { schemaVersion: 2, representationVersion: 2, kind: 'receipt', action: 'update',
  operationId: 'o', appliedRevision: 9, replayed: false, results: [{ itemId: 'A', version: 'v2', stateRevision: 1, status: 'applied' }] }

test('inbox adapter counts the final UTF-8 representation and separates batched receipts from refresh pages', async t => {
  const f = await setup(t)
  const { createModelTools } = await import('../src/model-tools.ts')
  const model = createModelTools(f.runtime)
  const who = await model.identity(caller('root'), signal())
  const tool = 'workflows_inbox'
  const list = { action: 'list' }
  const update = { action: 'update', operationId: 'o', changes: [{ itemId: 'A', version: 'v2', expectedStateRevision: 0, to: 'current' }] }
  const combined = { ...update, refresh: true }
  const size = value => Buffer.byteLength(JSON.stringify(value))
  const body = '文\n😀"'.repeat(1000)
  for (const [raw, build] of [[list, inboxPage], [combined, text => ({ ...inboxReceipt, refresh: inboxPage(text) })]]) {
    const text = body + 'x'.repeat(65536 - size(build(body)))
    const dto = build(text)
    assert.equal(size(dto), 65536)
    assert.deepEqual(model.finish(await model.project(tool, who, raw, dto, signal()), tool, raw), dto)
    assert.throws(() => model.finish(build(text + 'x'), tool, raw), /budget/u)
  }
  const receipt = { ...inboxReceipt, results: [] }
  const repeated = { ...inboxReceipt.results[0], itemId: '' }
  receipt.results = Array.from({ length: 100 }, (_, i) => ({ ...repeated, itemId: String(i) }))
  receipt.results[0].itemId += 'x'.repeat(8192 - size(receipt))
  assert.equal(size(receipt), 8192)
  assert.deepEqual(model.finish(receipt, tool, update), receipt)
  receipt.results[0].itemId += 'x'
  assert.throws(() => model.finish(receipt, tool, update), /budget/u)
  assert.throws(() => model.finish({ ...receipt, refresh: inboxPage(body) }, tool, combined), /budget/u)
  assert.throws(() => model.finish({ ...inboxReceipt, refresh: inboxPage(body) }, tool, update))
})

test('inbox adapter rejects old output paths and unrequested refresh without disclosing private blocks', async t => {
  const f = await setup(t)
  const { createModelTools } = await import('../src/model-tools.ts')
  const model = createModelTools(f.runtime)
  const who = await model.identity(caller('root'), signal())
  const page = inboxPage('private return')
  const update = { action: 'update', operationId: 'o' }
  const receipt = { ...inboxReceipt, refresh: page }
  for (const [tool, raw, dto] of [['workflows_record', { action: 'read' }, page],
    ['workflows_history', { action: 'detail' }, receipt], ['workflows_inbox', update, receipt],
    ['workflows_inbox', { action: 'list' }, { ...page, representationVersion: 1 }]]) {
    await assert.rejects(model.project(tool, who, raw, dto, signal()), error => {
      assert.doesNotMatch(error.message, /private return/u)
      return error.code === 'invalid-content'
    })
  }
})

test('delivery receipt failure preserves the commit watermark but not private response metadata', async t => {
  const f = await setup(t)
  const { createModelTools } = await import('../src/model-tools.ts')
  const model = createModelTools(f.runtime)
  const who = await model.identity(caller('root'), signal())
  for (const [tool, action] of [['workflows_inbox', 'update'], ['workflows_responsibility', 'report']]) {
    const raw = { action, operationId: 'o' }
    const privatePage = inboxPage('private return')
    const result = { ...inboxReceipt, recovery: privatePage, refresh: privatePage, diagnostic: 'private return' }
    const failure = model.projectionFailure(tool, who, raw, result, new Error('private return'))
    const dto = model.finish(failure, tool, raw)
    assert.equal(dto.kind, 'receipt')
    assert.equal(dto.projection, 'failed')
    assert.equal(dto.commit, 'confirmed')
    assert.equal(dto.appliedRevision, 9)
    assert.equal(dto.replayed, false)
    assert.equal(dto.operationId, 'o')
    assert.ok(Buffer.byteLength(JSON.stringify(dto)) <= 8192)
    assert.doesNotMatch(JSON.stringify(dto), /private return|recovery|refresh/u)
  }
})

test('mapped exposes only binding health and decision challenges; write projections stay separate and bounded', async t => {
  const f = await setup(t)
  const { createModelTools } = await import('../src/model-tools.ts')
  const model = createModelTools(f.runtime)
  const who = await model.identity(caller('root'), signal())
  const tool = 'workflows_mapping'
  const raw = { action: 'mapped', kind: 'delivery' }
  const health = { batch: 'batch', source: 'plan.md', status: 'current', revision: 3, readAt: 12 }
  const extra = { used: 2, progress: { active: 2 }, rows: [{ phase: 'private' }], capacity: 9 }
  const recommendations = [{ workflowId: 'wf', challenge: 'a'.repeat(32), policyEpochId: 'ep', policyRevision: 1 }]
  const data = { configuration: 1, version: 'v', next: null, sources: [{ ...health, ...extra }], recommendations, ...extra }
  const page = await model.project(tool, who, raw, data, signal())
  assert.equal(page.kind, 'page')
  assert.deepEqual(page.sources, [health])
  assert.doesNotMatch(JSON.stringify(page), /private|progress|capacity|used|recommendations/)
  const decisions = await model.project(tool, who, { ...raw, kind: 'decisions' }, data, signal())
  assert.deepEqual(decisions.recommendations, recommendations)
  for (const action of ['map', 'unmap']) {
    const facts = { action, operationId: 'm', appliedRevision: 1, replayed: false, configuration: 2 }
    const dto = await model.project(tool, who, facts, { ...facts, ...extra }, signal())
    assert.equal(dto.kind, 'receipt')
    assert.equal(dto.appliedRevision, 1)
    assert.equal(dto.configuration, 2)
    assert.doesNotMatch(JSON.stringify(dto), /private|progress|capacity|used/)
  }
})

test('mounted target supports reference selectors without granting history or task state', async t => {
  const f = await setup(t)
  await f.runtime.seedLegacyIdentity(caller('root'), 'root', { operationId: 'reference', expectedRevision: 1, workflowId: 'flow', localTicketId: 'R', action: 'put-task-reference', value: { source: { kind: 'unverified' }, locator: 'task:R' } }, signal())
  const reference = await execute(f, 'workflows_record', { action: 'read', query: { kind: 'task-reference', target: { workflowId: 'flow', localTicketId: 'R' } } })
  assert.deepEqual(reference.rows[0].source, { kind: 'unverified' })
  assert.equal(reference.rows[0].sourceObservation, 'authored-unverified')
  await bindTasks(f, 'flow', ['R'])
  await f.runtime.assign(caller('root'), { sessionId: 'child', workflowId: 'flow', ticketIds: ['R'] }, signal())
  const child = await execute(f, 'workflows_record', { action: 'read', query: { kind: 'task-reference', target: { workflowId: 'flow', localTicketId: 'R' } } }, f.child)
  assert.deepEqual(child.rows, [], 'a grant for a mapped node never grants access to a same-named historical reference')
  const unrelated = await execute(f, 'workflows_record', { action: 'read', query: { kind: 'task-reference', target: { workflowId: 'done', localTicketId: 'T' } } }, f.child)
  assert.deepEqual(unrelated.rows, [])
  assert.equal((await f.execute('workflows_history', { request: { action: 'query' } }, f.child)).isError, true)
  const current = await execute(f, 'workflows_record', { action: 'read' })
  assert.equal(current.windows.T, undefined)
})

test('mounted oversized structured fields are omitted with previews and authorized detail retains the exact object', async t => {
  const f = await setup(t)
  const source = { kind: 'repository', repositoryAnchor: 'root', relativePath: 'docs/' + '字'.repeat(200) }
  await f.runtime.seedLegacyIdentity(caller('root'), 'root', { operationId: 'ref', expectedRevision: 1, workflowId: 'flow', localTicketId: 'T', action: 'put-task-reference', value: { source, locator: 'local' } }, signal())
  const page = await execute(f, 'workflows_record', { action: 'read', query: { kind: 'task-reference', target: { workflowId: 'flow', localTicketId: 'T' } } })
  assert.equal(Object.hasOwn(page.rows[0], 'source'), false)
  assert.equal(page.rows[0].previews.source.truncated, true)
  assert.equal(page.rows[0].previews.source.totalBytes, Buffer.byteLength(JSON.stringify(source)))
  const body = await execute(f, 'workflows_record', { action: 'detail', locator: page.rows[0].detail.locator })
  assert.equal(body.done, true); assert.equal(body.next, null)
  assert.deepEqual(JSON.parse(body.data).value.source, source)
})

test('adapter keeps critical row coverage exact while long explanatory reasons are explicitly previewed', async t => {
  const f = await setup(t)
  const { createModelTools } = await import('../src/model-tools.ts')
  const view = await f.runtime.readModelCurrent(caller('root'), 'root', signal())
  const coverage = { status: 'unknown', reasons: Array.from({ length: 40 }, (_, index) => 'source-gap-' + index) }
  const reason = 'source detail '.repeat(100)
  const health = { ...view.collections.health, reason, rows: [{ ...view.collections.health.rows[0], preview: { coverage } }] }
  const adapter = createModelTools({ ...f.runtime, readModelCurrent: async () => ({ ...view, collections: { health } }) })
  const page = await adapter.current(caller('root'), { kind: 'health' }, signal())
  assert.deepEqual(page.rows[0].coverage, coverage)
  assert.equal(Object.hasOwn(page, 'reason'), false)
  assert.equal(page.previews.reason.truncated, true)
  const current = await adapter.current(caller('root'), undefined, signal())
  assert.equal(Object.hasOwn(current.collections.health, 'reason'), false)
  assert.equal(current.collections.health.previews.reason.totalBytes, Buffer.byteLength(reason))
})

test('mounted byte-deferred history detail next consumes exact remaining IDs from a legal retained fixture', async t => {
  const f = await setup(t)
  const history = await import('../src/controls/history.ts')
  const who = await f.runtime.readModelIdentity(caller('root'), 'root', signal())
  const suffix = 'history_' + createHash('sha256').update(who.instance.instrumentInstanceId).digest('hex').slice(0, 56)
  const store = await f.mounted.ports.openUnitStorage(suffix, history.parseHistoryDocument)
  const initial = await store.read() ?? history.initialHistoryDocument(who.instance)
  const kind = '種'.repeat(256), sourceDomain = '源'.repeat(256), now = Date.now()
  const rows = Array.from({ length: 20 }, (_, index) => ({
    historyId: 'h:' + (initial.rows.length + index + 1), sequence: initial.rows.length + index + 1, capturedAt: now,
    kind, recordId: '件'.repeat(250) + index, recordKey: '件'.repeat(250) + index, version: 1,
    snapshot: { answer: 'retained fixture ' + index }, source: { kind: 'snapshot', domain: sourceDomain, author: null, recordedAt: null, coverage: 'snapshot-only' },
    summary: index === 0 ? 'Exact short summary' : '\u0001'.repeat(1000), sourceDomain, purged: false,
  }))
  await store.compareAndSwap(initial.revision, history.parseHistoryDocument({ ...initial, revision: initial.revision + 1, rows: [...initial.rows, ...rows] }))
  const ids = rows.map(row => row.historyId), delivered = []
  let next = { tool: 'workflows_history', request: { action: 'detail', historyIds: ids } }, count = 0
  while (next !== null) {
    const page = await execute(f, next.tool, next.request)
    assert.ok(page.rows.length > 0)
    assert.deepEqual(page.missingHistoryIds, [])
    if (count === 0) {
      assert.ok(page.rows.length < 20, 'final JSON budget defers legal large metadata, not missing rows')
      assert.ok(page.remainingHistoryIds.length > 0)
      assert.notEqual(page.next, null)
      t.diagnostic(JSON.stringify({ firstDetailRows: page.rows.length, deferred: page.remainingHistoryIds.length, bytes: Buffer.byteLength(JSON.stringify(page)) }))
    }
    for (const row of page.rows) {
      if (row.historyId === ids[0]) assert.equal(row.summary, 'Exact short summary')
      else { assert.equal(Object.hasOwn(row, 'summary'), false); assert.equal(row.previews.summary.totalBytes, 1000) }
      delivered.push(row.historyId)
    }
    if (page.next !== null) assert.deepEqual(page.next, { tool: 'workflows_history', request: { action: 'detail', historyIds: page.remainingHistoryIds } })
    next = page.next
    assert.ok(++count <= 20)
  }
  assert.deepEqual(new Set(delivered), new Set(ids))
  assert.equal(delivered.length, ids.length)
})
