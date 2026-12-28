import { fakeWorkspaceRegistry } from './fixtures/workspace-registry.mjs'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { caller, createRuntime, fixture, host, mountedFixture, operator, policy, sdk, signal, actualAgent } from './fixtures/runtime-host.mjs'
import { operatorPeer } from './fixtures/peer.mjs'
import { loadStorageSdk } from './fixtures/storage-sdk.mjs'

const workflow = { title: 'History identities', axes: [] }
const { MemoryHistoryStorage, SessionHistory, parseHistoryDocument } = await import('../src/controls/history.ts')

const apply = (f, command) => f.execute('workflows_record', { request: { action: 'apply', command } })
const call = (f, tool, request) => f.execute(tool, { request })
const reference = (f, workflowId, localTicketId, expectedRevision, locator = 'fixture') => apply(f, { action: 'put-task-reference', operationId: 'ref-' + expectedRevision, expectedRevision, workflowId, localTicketId, value: { source: { kind: 'unverified' }, locator } })

async function upgradedReference(t) {
  // Seed a V6 source with the retired writer at the storage boundary, not the runtime API.
  const f = await fixture(t, { initialPolicy: policy(), now: () => 12345 })
  const { WorkspaceControls, SessionInstruments } = await import('../src/controls/index.ts')
  const controls = new WorkspaceControls(f.controlsStorage, f.ports.authority)
  const root = caller('root')
  const legacy = new SessionInstruments(controls, f.instrumentStorage, {
    async resolveAccess() { return { author: root, scope: { kind: 'coordinator' } } },
  }, () => 12345)
  const instance = (await controls.ensureSession(root.principalId, 'root')).instance
  const value = locator => ({ source: { kind: 'unverified' }, locator })
  const write = (expectedRevision, command) => legacy.apply(root.principalId, 'root', {
    expectedRevision, operationId: 'before-' + expectedRevision, workflowId: 'flow', ...command,
  })
  await write(0, { action: 'put-workflow', value: workflow })
  await write(1, { action: 'put-task-reference', localTicketId: 'A', value: value('original') })
  await write(2, { action: 'set-task-progress', localTicketId: 'A', value: { status: 'delivered' }, references: ['hidden-progress-evidence'] })
  await f.reopen()
  const history = request => f.runtime.historyAction(root, 'root', request, signal())
  const change = locator => f.apply('put-task-reference', { localTicketId: 'A', value: value(locator), references: [locator + '-evidence'] })
  return { f, legacy, root, instance, write, value, history, change }
}

test('a locator update after a legacy marker retains identity evidence across compaction without publishing the marker', async t => {
  const { f, history, change } = await upgradedReference(t)
  const moved = await change('moved')
  assert.equal(f.runtime.modelMutationOutcome(moved).historyCapture.status, 'recorded')
  const check = async () => {
    const page = await history({ action: 'query', query: { kind: 'task-reference' } })
    assert.equal(page.sourceRefresh.status, 'current')
    assert.deepEqual(page.rows.map(r => r.version), [2, 4])
    const detail = await history({ action: 'detail', historyIds: page.rows.map(r => r.historyId) })
    assert.deepEqual(detail.rows.map(r => [r.snapshot.locator, r.snapshot.references]), [['original', []], ['moved', ['moved-evidence']]])
    const row = (await f.read()).records.taskReferences[0]
    assert.deepEqual(row.history.map(h => h.revision), [2, 4])
    assert.doesNotMatch(JSON.stringify([row, detail]), /progress|delivered/i)
  }
  await check()
  await history({ action: 'compact-source', domain: 'records', request: { operationId: 'compact', expectedRevision: 4 } })
  await f.reopen()
  await check()
})

test('source cleanup refuses a cut containing hidden progress before suppressing any visible identity', async t => {
  const { f, instance, history, change } = await upgradedReference(t)
  await change('relocated')
  const target = { kind: 'task-reference', workflowId: 'flow', localTicketId: 'A' }
  const purge = (operationId, throughRevision) => history({ action: 'purge-source', domain: 'records', request: {
    operationId, expectedRevision: 4, throughRevision, targets: [target],
  } })
  const source = () => f.instrumentStorage.read(instance.instrumentInstanceId)
  const before = await source()
  const rows = async () => (await history({ action: 'query', query: { kind: 'task-reference' } })).rows
  const copied = await rows()
  await assert.rejects(purge('protected', 3), { code: 'invalid-input' })
  assert.deepEqual(await source(), before)
  assert.deepEqual(await rows(), copied)
  for (const [name, store] of f.units) if (name.startsWith('cleanup_')) assert.equal(await store.read(), undefined)
  const ok = await purge('safe', 2)
  assert.equal(ok.sourceRemovedVersions, 1)
  assert.equal(ok.derivedPurgedRows, 1)
  await f.reopen()
  const versions = (await source()).checkpoint.state.taskReferences[0].history
  assert.deepEqual(versions.map(v => v.revision), [3, 4])
  assert.deepEqual(versions[0].references, ['hidden-progress-evidence'])
  assert.deepEqual((await rows()).map(r => [r.version, r.purged]), [[2, true], [4, false]])
})

test('an older mixed history copy stays byte-stable while the verified address can be read and independently suppressed', async t => {
  const { f, instance, history, write, value } = await upgradedReference(t)
  const update = await write(3, { action: 'put-task-reference', localTicketId: 'A', value: value('before-upgrade'), references: ['identity evidence'] })
  const recordId = JSON.stringify(['flow', 'A'])
  const store = new MemoryHistoryStorage(instance)
  const legacy = new SessionHistory(instance, store)
  await legacy.capture(update.snapshot.taskReferences[0].history.map(h => ({
    kind: 'task-reference', recordId, recordKey: recordId, version: h.revision, snapshot: { ...h.value, references: h.references },
    source: { kind: 'authored', domain: 'instruments', author: h.author, recordedAt: h.recordedAt, coverage: 'recorded-history' },
  })))
  const before = JSON.stringify((await store.read()).rows)
  const { createHash } = await import('node:crypto')
  f.units.set('history_' + createHash('sha256').update(instance.instrumentInstanceId).digest('hex').slice(0, 56), store)
  await f.reopen()
  const query = () => history({ action: 'query', query: { kind: 'task-reference', recordId } })
  const page = await query()
  assert.equal(page.sourceRefresh.status, 'current')
  assert.deepEqual(page.rows.map(r => r.version), [2, 4])
  const historyId = page.rows[1].historyId
  const detail = await history({ action: 'detail', historyIds: ['h:2', 'h:3', historyId] })
  assert.deepEqual(detail.missingHistoryIds, ['h:2', 'h:3'])
  assert.deepEqual(detail.rows[0].snapshot, { ...value('before-upgrade'), references: ['identity evidence'] })
  assert.deepEqual(detail.referenceCoverage, [{ historyId, status: 'captured' }])
  await history({ action: 'purge', historyIds: [historyId] })
  await f.reopen()
  assert.deepEqual((await query()).rows.map(r => [r.version, r.purged]), [[2, false], [4, true]])
  assert.equal(JSON.stringify((await store.read()).rows.slice(0, 3)), before)
})

test('authored references follow workflow and task identity versions into history detail', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const writes = [
    { action: 'put-workflow', value: workflow, references: ['workflow-source'] },
    { action: 'put-task-reference', localTicketId: 'A', value: { source: { kind: 'unverified' }, locator: 'A' }, references: ['task-source'] },
    { action: 'put-task-reference', localTicketId: 'D', value: { source: { kind: 'unverified' }, locator: 'D' }, references: ['second-source'] },
    { action: 'put-task-reference', localTicketId: 'A', value: { source: { kind: 'unverified' }, locator: 'A refreshed' }, references: [] },
  ]
  for (const [expectedRevision, fields] of writes.entries()) {
    const result = await apply(f, { ...fields, expectedRevision, workflowId: 'flow', operationId: 'authored-ref-' + expectedRevision })
    assert.equal(result.value.historyCapture.status, 'recorded')
  }
  const page = await call(f, 'workflows_history', { action: 'query', query: {} })
  const rows = page.value.rows.filter(row => row.sourceDomain === 'instruments')
  const detail = await call(f, 'workflows_history', { action: 'detail', historyIds: rows.map(row => row.historyId) })
  const snapshots = []
  for (const row of detail.value.rows) {
    const body = await call(f, row.detail.tool, { action: 'detail', locator: row.detail.locator })
    snapshots.push(JSON.parse(body.value.data).snapshot.references)
  }
  assert.deepEqual(snapshots, [['workflow-source'], ['task-source'], ['second-source'], []])
  assert.deepEqual(detail.value.rows.map(row => row.referenceCoverage), ['captured', 'captured', 'captured', 'captured'])
  assert.equal(rows.length, 4, 'same-version captures must deduplicate')
})

test('legacy authored history stays byte-stable, reports missing coverage, and cannot be resurrected by capture', async t => {
  const f = await fixture(t, { initialPolicy: policy() })
  await f.apply('put-workflow', { value: workflow, references: ['legacy-source-only'] })
  const [unit, currentStorage] = [...f.units].find(([name]) => name.startsWith('history_'))
  const legacyDocument = structuredClone(await currentStorage.read())
  const legacy = legacyDocument.rows.find(row => row.kind === 'workflow')
  delete legacy.snapshot.references // The old projection stored only the value, regardless of authored references.
  const oldStorage = new MemoryHistoryStorage(legacyDocument, legacyDocument)
  const before = JSON.stringify((await oldStorage.read()).rows.find(row => row.historyId === legacy.historyId))
  f.units.set(unit, oldStorage)
  await f.reopen()
  const history = request => f.runtime.historyAction(caller('root'), 'root', request, signal())
  const prior = await history({ action: 'detail', historyIds: [legacy.historyId] })
  assert.equal(prior.sourceRefresh.status, 'current', 'a matching legacy row must not conflict on source refresh')
  assert.deepEqual(prior.referenceCoverage, [{ historyId: legacy.historyId, status: 'not-captured' }])
  assert.equal(Object.hasOwn(prior.rows[0].snapshot, 'references'), false)
  await f.apply('put-workflow', { value: { ...workflow, title: 'new version' }, references: [] })
  const page = await history({ action: 'query', query: { kind: 'workflow' } })
  assert.equal(page.total, 2)
  assert.equal(JSON.stringify((await oldStorage.read()).rows.find(row => row.historyId === legacy.historyId)), before)
  const currentId = page.rows.at(-1).historyId
  const latest = await history({ action: 'detail', historyIds: [currentId] })
  assert.deepEqual(latest.rows[0].snapshot.references, [])
  assert.deepEqual(latest.referenceCoverage, [{ historyId: currentId, status: 'captured' }])
  await history({ action: 'purge', historyIds: [legacy.historyId] })
  await f.reopen()
  const suppressed = await history({ action: 'detail', historyIds: [legacy.historyId] })
  assert.equal(suppressed.rows[0].snapshot, null)
  assert.deepEqual(suppressed.referenceCoverage, [{ historyId: legacy.historyId, status: 'purged' }])
  const oldRevision = (await f.read()).records.revision
  const cleanup = await history({ action: 'purge-source', domain: 'records', request: { operationId: 'clear-legacy-version', expectedRevision: oldRevision, throughRevision: oldRevision, targets: [{ kind: 'workflow', workflowId: 'flow' }] } })
  assert.equal(cleanup.sourceRemovedVersions, 1)
  assert.equal(cleanup.derivedPurgedRows, 0, 'previously removed copies must not be attributed to this cleanup')
  await f.reopen()
  const purged = await history({ action: 'detail', historyIds: [legacy.historyId, currentId] })
  assert.deepEqual(purged.referenceCoverage.map(row => row.status), ['purged', 'captured'])
  assert.deepEqual(purged.rows.map(row => row.snapshot?.references ?? null), [null, []])
  assert.doesNotMatch(JSON.stringify(purged), /legacy-source-only/)
})

test('mounted history retains task references on both sides of the old composite-key limit', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const workflowId = 'w'.repeat(125)
  const ok = await apply(f, { action: 'put-workflow', operationId: 'wf', expectedRevision: 0, workflowId, value: workflow })
  assert.equal(ok.isError, false); assert.equal(ok.value.appliedRevision, 1)
  const short = await reference(f, workflowId, 'd'.repeat(124), 1)
  const long = await reference(f, workflowId, 'd'.repeat(125), 2)
  const ordinary = await reference(f, workflowId, 'ordinary', 3)
  assert.equal(short.isError, false); assert.equal(long.isError, false); assert.equal(ordinary.isError, false)
  assert.deepEqual([short, long, ordinary].map(x => x.value.appliedRevision), [2, 3, 4])
  const [shortKey,longKey] = [124,125].map(n => JSON.stringify([workflowId, 'd'.repeat(n)]).length)
  assert.deepEqual([shortKey,longKey], [256,257])
  const current = await call(f, 'workflows_record', { action: 'read', query: { kind: 'task-reference' } })
  const history = await call(f, 'workflows_history', { action: 'query', query: { kind: 'task-reference' } })
  assert.equal(current.isError, false); assert.equal(history.isError, false)
  assert.equal(current.value.total, 3)
  assert.equal(history.value.total, 3, 'three committed, source-available task references must retain all three derived observations')
  assert.deepEqual([short, long, ordinary].map(x => x.value.historyCapture.status), ['recorded', 'recorded', 'recorded'])
  assert.equal(history.value.sourceRefresh.status, 'current')
  assert.equal(history.value.rows[0].recordId, JSON.stringify([workflowId, 'd'.repeat(124)]))
  const localTicketId = 'd'.repeat(125), recordId = JSON.stringify([workflowId, localTicketId])
  const updated = await reference(f, workflowId, localTicketId, 4, 'Updated fixture body')
  assert.equal(updated.value.historyCapture.status, 'recorded')
  const first = await call(f, 'workflows_history', { action: 'query', query: { kind: 'task-reference', recordId, limit: 1 } })
  assert.equal(first.isError, false)
  assert.equal(first.value.total, 2)
  assert.equal(first.value.nextCursor.recordId, recordId)
  const next = await reference(f, workflowId, localTicketId, 5, 'Beyond the frozen cut')
  assert.equal(next.value.historyCapture.status, 'recorded')
  const continued = await call(f, first.value.next.tool, first.value.next.request)
  assert.equal(continued.isError, false)
  assert.equal(continued.value.cut, first.value.cut)
  assert.equal(continued.value.next, null)
  const [row] = continued.value.rows
  assert.equal(row.version, 5)
  const detail = { action: 'detail', locator: row.detail.locator }
  const body = await call(f, 'workflows_record', detail)
  assert.equal(body.isError, false)
  assert.equal(JSON.parse(body.value.data).snapshot.locator, 'Updated fixture body')
  const context = await call(f, 'workflows_history', { action: 'set-context', kind: 'task-reference', recordId, included: false })
  assert.equal(context.isError, false)
  const purge = await call(f, 'workflows_history', { action: 'purge', historyIds: [row.historyId] })
  assert.equal(purge.isError, false)
  assert.equal((await call(f, 'workflows_record', detail)).isError, true)
  assert.equal((await call(f, first.value.next.tool, first.value.next.request)).value.rows[0].purged, true)
})

test('maximally escaped keys reopen with persisted context, suppression and old opaque identities', async () => {
  const instance = { instrumentInstanceId: 'fixture', ownerSessionId: 'owner', controlWorkspaceId: 'W' }
  const author = { kind: 'authored', domain: 'instruments', author: { principalId: 'owner' }, recordedAt: 1, coverage: 'recorded-history' }
  const maximum = '\ud800'.repeat(256), key = JSON.stringify([maximum, maximum])
  const legacy = '[legacy opaque key]', observation = (recordId, version) => ({ kind: 'task-reference', recordId, recordKey: recordId, version, snapshot: { title: 'fixture' }, source: author })
  assert.equal(key.length, 3079)
  const storage = new MemoryHistoryStorage(instance), history = new SessionHistory(instance, storage)
  await history.capture([observation(legacy, 1), observation(key, 3)])
  await history.apply({ action: 'set-context', kind: 'task-reference', recordId: key, included: false }, author)
  const recorded = (await history.query({ recordId: key })).rows[0]
  assert.equal(recorded.recordKey, key)
  await history.apply({ action: 'purge', historyIds: [recorded.historyId] }, author)
  const reopened = new SessionHistory(instance, new MemoryHistoryStorage(instance, await storage.read()))
  await reopened.capture([{ ...observation(key, 3), recordKey: 'another-token' }, observation(key, 2), observation(key, 4)])
  const page = await reopened.query({ recordId: key })
  assert.deepEqual(page.rows.map(row => [row.recordId, row.version, row.purged]), [[key, 3, true], [key, 4, false]])
  assert.deepEqual((await reopened.activeContext()).map(row => row.recordId), [legacy])
  assert.equal((await reopened.query({ recordId: legacy })).rows[0].historyId, 'h:1')
  for (const invalid of ['x'.repeat(257), JSON.stringify(['x'.repeat(257), 'y']), key.replace(',', ', '), JSON.stringify([maximum, -1])]) {
    await assert.rejects(reopened.capture([observation(invalid, 5)]), error => error.code === 'invalid-input')
    await assert.rejects(reopened.query({ recordId: invalid }), error => error.code === 'invalid-input')
  }
})

const hostRoot = process.env.DSH_CONTROLS_HOST_ROOT
const exactStorage = { skip: !hostRoot && 'set DSH_CONTROLS_HOST_ROOT for installed JSON storage' }
async function mountedJson(t, openHistory) {
  const { DomainFacility, JsonStorageBackend } = await loadStorageSdk(hostRoot)
  const directory = await mkdtemp(join(tmpdir(), 'mattpocock-history-'))
  const backend = new JsonStorageBackend(directory), ctx = new sdk.Context()
  const open = backend.kv.open.bind(backend.kv)
  const attempts = []
  backend.kv.open = descriptor => {
    if (!descriptor.name.startsWith('workflows_history_')) return open(descriptor)
    attempts.push(descriptor.name)
    return openHistory(descriptor, attempts.length, () => open(descriptor))
  }
  const owner = actualAgent('root')
  const workspace = { id: 'W', path: '/fixture', title: 'Fixture', sessionIds: [owner.id] }
  ctx.provide('connection', { operator: operatorPeer(ctx), rpc: { intercept() { return async () => {} } } })
  ctx.provide('agents', { get: id => id === owner.id ? owner : undefined, list: () => [owner] })
  ctx.provide('workspaceRegistry', fakeWorkspaceRegistry([workspace]))
  ctx.provide('storage', { backend: { get: () => backend } })
  const facility = new DomainFacility(ctx, { backend: 'json' })
  ctx.provide('storageDomain', facility)
  new sdk.TypertRegistry(ctx); new sdk.SystemPrompt(ctx, sdk.SystemPrompt.Config({})); new sdk.ToolsService(ctx)
  ctx.tools.setRoot(new sdk.NativeToolRegistry())
  let mounted, runtime
  t.after(async () => {
    try { await mounted?.dispose(); await facility.closeAll(); await backend.close() }
    finally { await rm(directory, { force: true, recursive: true }) }
  })
  mounted = await host.mountHost(ctx, { async createRuntime(ports) { return runtime = await createRuntime(ports) } })
  await runtime.savePolicy(operator, policy(), 0, signal())
  const who = caller(owner.id)
  return {
    runtime, mounted, attempts, directory, who, owner,
    createWorkflow: () => runtime.applyInstrument(who, owner.id, {
      action: 'put-workflow', operationId: 'create-workflow', expectedRevision: 0, workflowId: 'flow', value: workflow,
    }, signal()),
  }
}

test('same mounted host retries the exact rejected history open and persists the acknowledged source', exactStorage, async t => {
  const f = await mountedJson(t, async (_descriptor, attempt, open) => {
    if (attempt === 1) throw new Error('synthetic pre-open fault')
    return open()
  })
  const outcome = await f.createWorkflow()
  assert.equal(outcome.appliedRevision, 1)
  assert.equal(f.runtime.modelMutationOutcome(outcome).historyCapture.status, 'failed')
  assert.equal(f.attempts.length, 1)
  const readSource = () => f.mounted.ports.instrumentStorage.read(outcome.snapshot.instance.instrumentInstanceId)
  assert.equal((await readSource()).revision, 1)
  const suffix = f.attempts[0].slice('workflows_'.length)
  await assert.rejects(f.mounted.ports.openUnitStorage(suffix, value => value), error => error.code === 'invalid-state')
  await f.runtime.preStep(f.who, signal(), [], '1:1')
  await f.runtime.preStep(f.who, signal(), [], '1:2')
  assert.equal(f.attempts.length, 2, 'only the rejected open is retried')
  assert.equal(f.attempts[0], f.attempts[1])
  const durable = JSON.parse(await readFile(join(f.directory, f.attempts[0] + '.json'), 'utf8'))
  assert.equal(durable.tables.records.state.rows.filter(row =>
    row.kind === 'workflow' && row.recordId === 'flow' && row.version === 1 && !row.purged).length, 1)
  assert.equal((await readSource()).revision, 1)
})

test('history corruption rejects without resetting or opening a fresh handle', exactStorage, async t => {
  const corrupt = { schemaVersion: 999, revision: 1 }
  const f = await mountedJson(t, async (_descriptor, attempts, open) => {
    const unit = await open()
    if (attempts === 1) await unit.putRecord('records', 'state', corrupt)
    return unit
  })
  const outcome = await f.createWorkflow()
  assert.equal(f.runtime.modelMutationOutcome(outcome).historyCapture.status, 'failed')
  assert.equal(outcome.appliedRevision, 1)
  const path = join(f.directory, f.attempts[0] + '.json'), bytes = await readFile(path, 'utf8')
  assert.deepEqual(JSON.parse(bytes).tables.records.state, corrupt)
  await f.runtime.preStep(f.who, signal(), [], '1:1')
  await assert.rejects(f.runtime.historyAction(f.who, f.owner.id, { action: 'query', query: {} }, signal()), error => error.code === 'invalid-record')
  assert.equal(f.attempts.length, 1)
  assert.equal(await readFile(path, 'utf8'), bytes)
})

test('a mounted history write with a lost receipt retains the uncertain live handle', exactStorage, async t => {
  const f = await mountedJson(t, async (_descriptor, _attempt, open) => {
    const unit = await open(), put = unit.putRecord.bind(unit)
    unit.putRecord = async (...args) => {
      await put(...args)
      throw new Error('synthetic lost receipt after durable history write')
    }
    return unit
  })
  const outcome = await f.createWorkflow()
  assert.equal(f.runtime.modelMutationOutcome(outcome).historyCapture.status, 'failed')
  assert.equal(outcome.appliedRevision, 1)
  const path = join(f.directory, f.attempts[0] + '.json'), bytes = await readFile(path, 'utf8')
  assert.equal(JSON.parse(bytes).tables.records.state.rows[0].recordId, 'flow')
  const suffix = f.attempts[0].slice('workflows_'.length)
  const [first, second] = await Promise.all([f.mounted.ports.openUnitStorage(suffix, parseHistoryDocument), f.mounted.ports.openUnitStorage(suffix, parseHistoryDocument)])
  assert.equal(first, second)
  await assert.rejects(first.read(), error => error.code === 'storage-uncertain')
  await f.runtime.preStep(f.who, signal(), [], '1:1')
  await assert.rejects(second.read(), error => error.code === 'storage-uncertain')
  assert.equal(f.attempts.length, 1)
  assert.equal(await readFile(path, 'utf8'), bytes)
})
