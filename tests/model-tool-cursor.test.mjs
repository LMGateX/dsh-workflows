import assert from 'node:assert/strict'
import { test } from 'node:test'
import { caller, bindTasks, mountedFixture, policy, signal } from './fixtures/runtime-host.mjs'

const workflow = { title: 'Flow', axes: [] }
const record = 'workflows_record'
const invoke = (f, request, agent) => f.execute(record, { request }, agent)
const value = result => { assert.notEqual(result.isError, true, result.error?.message); return result.value }
const put = async (f, action, expectedRevision, fields) => f.runtime.seedLegacyIdentity(caller('root'), 'root', { action, expectedRevision, operationId: 'seed-' + expectedRevision, ...fields }, signal())

function observeReads(ports) {
  const reads = []
  for (const [domain, storage] of [['records', ports.instrumentStorage], ['windows', ports.windowStorage]]) {
    const read = storage.read.bind(storage)
    storage.read = (...args) => { reads.push(domain); return read(...args) }
  }
  return reads
}

test('mounted record rejects a malformed cursor without reading its selected domain', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const reads = observeReads(f.mounted.ports)
  const result = await f.execute(record, { request: { action: 'read', query: { kind: 'workflow', cursor: 'not-a-cursor' } } })
  assert.equal(result.isError, true)
  assert.match(result.error.message, /Page cursor is invalid/u)
  assert.doesNotMatch(JSON.stringify(result.content), /not-a-cursor/u)
  assert.deepEqual(reads, [], 'fixed cursor errors must not open a business projection')
})

test('mounted record binds continuations to the caller and filters, then checks the latest source cut', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  for (const [index, workflowId] of ['first', 'second'].entries()) {
    await put(f, 'put-workflow', index, { workflowId, value: workflow })
  }
  const first = value(await invoke(f, { action: 'read', query: { kind: 'workflow', limit: 1 } }))
  const next = first.next.request
  const reads = observeReads(f.mounted.ports)
  const cursor = next.query.cursor
  const index = Math.floor(cursor.length / 2)
  const damaged = cursor.slice(0, index) + (cursor[index] === 'A' ? 'B' : 'A') + cursor.slice(index + 1)
  for (const query of [{ ...next.query, recordId: 'first' }, { ...next.query, cursor: damaged }, { ...next.query, cursor: 'm2.' + 'A'.repeat(4096) }]) {
    const result = await invoke(f, { action: 'read', query })
    assert.equal(result.isError, true)
    assert.match(result.error.message, /Page cursor is invalid/u)
  }
  const foreign = await invoke(f, next, f.child)
  assert.equal(foreign.isError, true)
  assert.match(foreign.error.message, /Current view changed/u)
  assert.equal(foreign.value, undefined)
  assert.deepEqual(reads, [], 'wrong query, token or caller cannot open the records projection')

  const second = value(await invoke(f, next))
  assert.deepEqual([first.rows[0].recordId, second.rows[0].recordId].sort(), ['first', 'second'])
  assert.equal(second.next, null)
  assert.deepEqual(reads, ['records'])

  await put(f, 'put-workflow', 2, { workflowId: 'third', value: workflow })
  reads.length = 0
  const stale = await invoke(f, next)
  assert.equal(stale.isError, true)
  assert.match(stale.error.message, /Current view changed/u)
  assert.equal(stale.value, undefined)
  assert.deepEqual(reads, ['records'], 'a matching cursor still checks the live source revision')

  const remount = await mountedFixture(t)
  await remount.saveEnabledFixturePolicy(policy())
  const remountReads = observeReads(remount.mounted.ports)
  const old = await invoke(remount, next)
  assert.equal(old.isError, true)
  assert.match(old.error.message, /Page cursor is invalid/u)
  assert.deepEqual(remountReads, [], 'a previous mount cursor cannot open a new mount projection')
})

test('mounted record rechecks the cursor scope if a grant narrows before the runtime read', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  await bindTasks(f, 'flow', ['A', 'B'])
  const grant = ticketIds => f.runtime.assign(caller('root'), { sessionId: 'child', workflowId: 'flow', ticketIds }, signal())
  await grant(['A', 'B'])
  const request = { action: 'read', query: { kind: 'capability', limit: 1 } }
  const first = value(await invoke(f, request, f.child))
  const original = f.runtime.readModelCurrent.bind(f.runtime)
  f.runtime.readModelCurrent = async (...args) => {
    f.runtime.readModelCurrent = original
    await grant(['A'])
    return original(...args)
  }
  const stale = await invoke(f, first.next.request, f.child)
  assert.equal(stale.isError, true)
  assert.match(stale.error.message, /Current view changed/u)
  assert.equal(stale.value, undefined)
  const fresh = value(await invoke(f, request, f.child))
  assert.equal(fresh.sourceVersion, first.sourceVersion, 'only scope changed, not the record cut')
  assert.deepEqual(fresh.rows.map(row => row.recordId), first.rows.map(row => row.recordId))
  const overview = value(await invoke(f, { action: 'read' }, f.child))
  const exact = value(await invoke(f, { action: 'detail', locator: overview.scopeDetail.locator }, f.child))
  assert.deepEqual(JSON.parse(exact.data).ticketIds, ['A'])
})

test('retired locator domains and standalone readers cannot recover old business or tree content', async () => {
  const { createModelOutput } = await import('../src/controls/model-output.ts')
  const { isContentTool } = await import('../src/model-tools.ts')
  const output = createModelOutput()
  const identity = { instanceId: 'i', workspaceId: 'w', callerSessionId: 's', principal: 'a', scopeFingerprint: 'f' }
  for (const domain of ['resource', 'observation', 'worktree-binding']) {
    const source = { domain, key: 'k', sourceVersion: '1', value: { private: true } }
    assert.throws(() => output.locator(identity, source), { code: 'invalid-source' })
    assert.throws(() => output.locatorPlaceholder(identity, source), { code: 'invalid-source' })
  }
  for (const name of ['workflows_worktree', 'workflows_resource', 'workflows_decision']) assert.equal(isContentTool(name), false)
})

test('controls rejects its malformed cursor before requesting the complete saved policy', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const source = f.runtime.readPolicy.bind(f.runtime)
  let reads = 0
  f.runtime.readPolicy = (...args) => { reads++; return source(...args) }
  const invalid = await f.execute('workflows_controls', { request: { action: 'read', query: { kind: 'workspace', cursor: 'not-a-cursor' } } })
  assert.equal(invalid.isError, true)
  assert.match(invalid.error.message, /Page cursor is invalid/u)
  assert.equal(reads, 0)
})

test('owner-only audit rejects its malformed cursor before opening the retained episode source', async t => {
  const config = { schemaVersion: 1, revision: 0, defaults: { enabled: true, dryRun: true }, workspaceOverrides: {} }
  const f = await mountedFixture(t, { seedUnits: new Map([['workflows_supervision_config', new Map([['state', config]])]]) })
  await f.saveEnabledFixturePolicy(policy())
  const ports = f.mounted.ports, open = ports.openUnitStorage.bind(ports)
  let episodes = 0
  ports.openUnitStorage = (name, parse) => { if (name.startsWith('supervision_state_')) episodes++; return open(name, parse) }
  const request = { action: 'read', query: { kind: 'episode', cursor: 'not-a-cursor' } }
  const denied = await f.execute('workflows_audit', { request }, f.child)
  assert.equal(denied.isError, true)
  assert.match(denied.error.message, /Access denied/u)
  const invalid = await f.execute('workflows_audit', { request })
  assert.equal(invalid.isError, true)
  assert.match(invalid.error.message, /Page cursor is invalid/u)
  assert.equal(episodes, 0)
})
