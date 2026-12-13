import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createDomainWindowStorage, parseWindowDocument } from '../lib/controls/windows.js'
import { parseInstrumentDocument } from '../lib/controls/instrument-state.js'
import { createDomainInstrumentStorage } from '../lib/controls/instrument-storage.js'
import { createDomainVersionedStorage } from '../lib/controls/versioned-storage.js'
import { loadStorageSdk } from './fixtures/storage-sdk.mjs'
import { windowTickets } from './fixtures/parser-work-fixtures.mjs'

const hostRoot = process.env.DSH_CONTROLS_HOST_ROOT
test('native JSON schema rows and exact CAS candidates need no second representation', { skip: !hostRoot }, async () => {
  const { DomainFacility, defineDomain, domainTable, JsonStorageBackend, z } = await loadStorageSdk(hostRoot)
  const root = await mkdtemp(join(tmpdir(), 'mattpocock-parser-bridge-'))
  const name = 'mattpocock_parser_bridge'
  const backend = new JsonStorageBackend(root)
  const host = new DomainFacility({ storage: { backend: { get: () => backend } }, emit() {}, logger: { warn() {}, error() {} } }, { backend: 'json' })
  const spec = defineDomain({ name, version: 1, tables: { records: domainTable(z.unknown().transform(parseWindowDocument)) } })
  try {
    await writeFile(join(root, name + '.json'), JSON.stringify({ unit: { name, version: 1 }, global: null,
      tables: { records: { 'instance-0': windowTickets(0, 2), 'wrong-key': windowTickets(1, 2) } },
    }))
    const table = (await host.open(spec)).table('records')
    const adapter = createDomainWindowStorage(table)
    const prior = await adapter.read('instance-0')
    assert.equal(prior, table.get('instance-0'), 'reuse the frozen parser output kept by the official domain')
    assert(Object.isFrozen(prior.operations[0]))
    await assert.rejects(adapter.read('wrong-key'), { code: 'association-conflict' })
    const next = parseWindowDocument(windowTickets(0, 3))
    assert.equal(await adapter.compareAndSwap('instance-0', prior.revision, next), true)
    assert.equal(await adapter.read('instance-0'), next, 'reuse the exact already validated candidate')
    assert.equal(await adapter.compareAndSwap('instance-0', prior.revision, next), false, 'the old revision cannot write again')
    await host.closeAll()
    const recovered = createDomainWindowStorage((await host.open(spec)).table('records'))
    assert.deepEqual(await recovered.read('instance-0'), next, 'reopen confirms the actual durable write')
  } finally {
    await host.closeAll()
    await backend.close()
    await rm(root, { recursive: true, force: true })
  }
})

test('a generic unproven parser result still requires detached deep freeze', async () => {
  const raw = Object.freeze({ revision: 1, nested: { value: 'original' } })
  const table = { get() { return raw }, async put() {}, async update() {} }
  const adapter = createDomainVersionedStorage(table, 'state', value => value)
  const saved = await adapter.read()
  assert.notEqual(saved, raw)
  raw.nested.value = 'changed'
  assert.deepEqual(saved.nested, { value: 'original' })
  assert(Object.isFrozen(saved.nested))
})

test('a native instruments row retains exact parsed identity and cannot retain a caller-owned mutable command', { skip: !hostRoot }, async () => {
  const { DomainFacility, defineDomain, domainTable, JsonStorageBackend, z } = await loadStorageSdk(hostRoot)
  const root = await mkdtemp(join(tmpdir(), 'mattpocock-instrument-bridge-'))
  const name = 'mattpocock_instrument_bridge', instanceId = 'fixture-instance', sid = 'fixture-owner'
  const backend = new JsonStorageBackend(root)
  const host = new DomainFacility({ storage: { backend: { get: () => backend } }, emit() {}, logger: { warn() {}, error() {} } }, { backend: 'json' })
  const spec = defineDomain({ name, version: 1, tables: { records: domainTable(z.unknown().transform(parseInstrumentDocument)) } })
  const raw = { schemaVersion: 1, revision: 1, instrumentInstanceId: instanceId, ownerSessionId: sid, controlWorkspaceId: 'fixture-workspace',
    events: [{ revision: 1, recordedAt: 1, author: { kind: 'agent', principalId: sid, sessionId: sid }, command: {
      operationId: 'open-workflow', expectedRevision: 0, workflowId: 'flow', action: 'put-workflow', value: { title: 'Original', axes: [] },
    } }] }
  try {
    const table = (await host.open(spec)).table('records'), adapter = createDomainInstrumentStorage(table)
    const next = parseInstrumentDocument(Object.freeze(raw))
    raw.events[0].command.value.title = 'Mutation must not escape caller'
    assert.equal(await adapter.compareAndSwap(instanceId, 0, next), true)
    assert.equal(await adapter.read(instanceId), next)
    assert.equal(table.get(instanceId), next)
    assert.equal(next.events[0].command.value.title, 'Original')
    assert.throws(() => adapter.compareAndSwap('foreign-key', 0, next), { code: 'association-conflict' })
    await host.closeAll()
    const reopened = (await host.open(spec)).table('records')
    assert.equal(await createDomainInstrumentStorage(reopened).read(instanceId), reopened.get(instanceId))
    assert.deepEqual(reopened.get(instanceId), next)
  } finally {
    await host.closeAll()
    await backend.close()
    await rm(root, { recursive: true, force: true })
  }
})

test('merely freezing an input does not make it a validated window document', () => {
  const raw = Object.freeze(windowTickets(0, 2))
  const decoded = parseWindowDocument(raw)
  raw.tickets[0].held = false
  assert.equal(decoded.tickets[0].held, true)
  assert.throws(() => parseWindowDocument(raw), { code: 'invalid-state' })
})
