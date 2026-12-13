import assert from 'node:assert/strict'
import { test } from 'node:test'
import { caller, mountedFixture, policy, signal, ticket, workflow } from './fixtures/runtime-host.mjs'

const record = 'mattpocock_record'
const invoke = (f, request, agent) => f.execute(record, { request }, agent)
const value = result => { assert.notEqual(result.isError, true, result.error?.message); return result.value }
const put = async (f, action, expectedRevision, fields) => value(await invoke(f, { action: 'apply', command: { action, expectedRevision, operationId: 'seed-' + expectedRevision, ...fields } }))

function observeReads(ports) {
  const reads = []
  for (const [domain, storage] of [['records', ports.instrumentStorage], ['windows', ports.windowStorage], ['resources', ports.resourceStorage]]) {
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
  await put(f, 'put-workflow', 0, { workflowId: 'flow', value: workflow })
  for (const [index, localTicketId] of ['A', 'B'].entries()) {
    await put(f, 'put-ticket', index + 1, { workflowId: 'flow', localTicketId, value: ticket() })
  }
  const grant = ticketIds => f.runtime.assign(caller('root'), { sessionId: 'child', workflowId: 'flow', ticketIds }, signal())
  await grant(['A', 'B'])
  const request = { action: 'read', query: { kind: 'ticket', limit: 1 } }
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
  assert.deepEqual(fresh.rows.map(row => row.localTicketId), ['A'])
})

test('standalone worktree rejects its malformed cursor before projecting the registry', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const reads = observeReads(f.mounted.ports)
  const request = { action: 'read', query: { kind: 'binding', cursor: 'not-a-cursor' } }
  const denied = await f.execute('mattpocock_worktree', { request }, f.child)
  assert.equal(denied.isError, true)
  assert.match(denied.error.message, /Access denied/u)
  const invalid = await f.execute('mattpocock_worktree', { request })
  assert.equal(invalid.isError, true)
  assert.match(invalid.error.message, /Page cursor is invalid/u)
  assert.deepEqual(reads, [])
})

test('mounted standalone worktree reads only needed registries in one authorized cut', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const ports = f.mounted.ports, reads = observeReads(ports)
  const open = ports.openUnitStorage.bind(ports), watched = new WeakSet()
  ports.openUnitStorage = async (name, parse) => {
    const store = await open(name, parse)
    const domain = name.startsWith('worktrees_') ? 'bindings' : name.startsWith('worktree_observations_') ? 'observations' : null
    if (domain !== null && !watched.has(store)) {
      watched.add(store)
      const read = store.read.bind(store)
      store.read = (...args) => { reads.push(domain); return read(...args) }
    }
    return store
  }
  for (const [kind, expected] of [['binding', ['bindings']], ['observation', ['bindings', 'observations']]]) {
    const page = value(await f.execute('mattpocock_worktree', { request: { action: 'read', query: { kind } } }))
    assert.equal(page.coverage, 'current')
    assert.equal(page.query.kind, kind)
    assert.deepEqual(reads, expected)
    reads.length = 0
  }

  const project = f.runtime.readModelCurrent.bind(f.runtime)
  let cuts = 0
  f.runtime.readModelCurrent = (...args) => { cuts++; return project(...args) }
  const overview = value(await f.execute('mattpocock_worktree', { request: { action: 'read' } }))
  assert.equal(overview.kind, 'current')
  assert.deepEqual(Object.keys(overview.collections).sort(), ['binding', 'observation'])
  assert.equal(cuts, 1, 'both registries share one authorized current cut')
  assert.deepEqual(reads, ['bindings', 'observations'])
})

test('controls rejects its malformed cursor before requesting the complete saved policy', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const source = f.runtime.readPolicy.bind(f.runtime)
  let reads = 0
  f.runtime.readPolicy = (...args) => { reads++; return source(...args) }
  const invalid = await f.execute('mattpocock_controls', { request: { action: 'read', query: { kind: 'workspace', cursor: 'not-a-cursor' } } })
  assert.equal(invalid.isError, true)
  assert.match(invalid.error.message, /Page cursor is invalid/u)
  assert.equal(reads, 0)
})

test('owner-only audit rejects its malformed cursor before opening the retained episode source', async t => {
  const config = { schemaVersion: 1, revision: 0, defaults: { enabled: true, dryRun: true }, workspaceOverrides: {} }
  const f = await mountedFixture(t, { seedUnits: new Map([['mattpocock_supervision_config', new Map([['state', config]])]]) })
  await f.saveEnabledFixturePolicy(policy())
  const ports = f.mounted.ports, open = ports.openUnitStorage.bind(ports)
  let episodes = 0
  ports.openUnitStorage = (name, parse) => { if (name.startsWith('supervision_state_')) episodes++; return open(name, parse) }
  const request = { action: 'read', query: { kind: 'episode', cursor: 'not-a-cursor' } }
  const denied = await f.execute('mattpocock_audit', { request }, f.child)
  assert.equal(denied.isError, true)
  assert.match(denied.error.message, /Access denied/u)
  const invalid = await f.execute('mattpocock_audit', { request })
  assert.equal(invalid.isError, true)
  assert.match(invalid.error.message, /Page cursor is invalid/u)
  assert.equal(episodes, 0)
})
