import assert from 'node:assert/strict'
import { test } from 'node:test'
import { caller, mountedFixture, policy, signal } from './fixtures/runtime-host.mjs'

async function setup(t) {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  return f
}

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
  for (const [tool, action] of [['workflows_inbox', 'update'], ['workflows_inbox', 'focus'], ['workflows_inbox', 'unfocus']]) {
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

test('recommendation pages and receipts omit documents, policy, challenge history and user-only metadata', async t => {
  const f = await setup(t)
  const { createModelTools } = await import('../src/model-tools.ts')
  const model = createModelTools(f.runtime)
  const who = await model.identity(caller('root'), signal())
  const tool = 'workflows_recommendation'
  const prepare = { action: 'prepare' }
  const next = { action: 'prepare', offset: 4, version: 'v' }
  const offer = { workflowId: 'wf', challenge: 'a'.repeat(32), policyEpochId: 'ep', policyRevision: 1 }
  const extra = { configuration: 1, sources: ['private'], rows: ['private'], version: 'private', policy: 'private' }
  const data = { ...extra, next: { ...next, sources: extra.sources }, recommendations: [{ ...offer, ...extra }] }
  const page = model.finish(await model.project(tool, who, prepare, data, signal()), tool, prepare)
  assert.deepEqual(page.recommendations, [offer])
  assert.deepEqual(page.next, next)
  assert.doesNotMatch(JSON.stringify(page), /private|configuration|sources|rows/)
  const raw = { ...offer, action: 'adopt', operationId: 'op', decisionId: 'q', questionRevision: 1, documentRevision: 2, optionKey: 'A' }
  const { challenge, action, ...fields } = raw
  const receipt = { ...fields, adoptedAt: 1, proposalHash: 'p', documentHash: 'd' }
  const result = { status: 'adopted', replayed: true, receipt: { ...receipt, ...extra, challenge }, ...extra }
  const projected = model.finish(await model.project(tool, who, raw, result, signal()), tool, raw)
  assert.deepEqual(projected.receipt, receipt)
  assert.doesNotMatch(JSON.stringify(projected), /private|configuration|sources|rows|challenge/)
  const bad = { ...result, receipt: { ...result.receipt, documentHash: 'x'.repeat(8192) } }
  const error = await model.project(tool, who, raw, bad, signal()).catch(error => error)
  assert.equal(error.code, 'output-budget-exceeded')
  const failure = model.finish(model.projectionFailure(tool, who, raw, bad, error), tool, raw)
  assert.equal(failure.projection, 'failed')
  assert.equal(failure.commit, 'confirmed')
  assert.equal(failure.status, 'adopted')
  assert.equal(failure.operationId, raw.operationId)
  assert.equal(failure.replayed, true)
  assert.doesNotMatch(JSON.stringify(failure), /private|challenge|documentHash/)
})
