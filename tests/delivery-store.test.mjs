import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, isAbsolute, join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { loadStorageSdk } from './fixtures/storage-sdk.mjs'

const root = process.env.DSH_MATTPOCOCK_BUNDLE_ROOT ?? join(import.meta.dirname, '..')
const controls = name => import(pathToFileURL(join(root, 'lib', 'controls', name + '.js')))
const store = await controls('delivery-store')
const { createDomainVersionedStorage } = await controls('versioned-storage')
const { changeResponsibility } = await controls('delivery-responsibility')

const identity = { workspaceId: 'W', ownerSessionId: 'owner', ownerCreatedAt: 123, instrumentInstanceId: 'inst', leadRef: 'lead-token' }

test('declaration key binds workspace and owner creation without looking up an instrument', () => {
  const expected = createHash('sha256').update('["W","owner",123]').digest('hex')
  assert.equal(store.deliveryKey(identity), expected)
  assert.notEqual(store.deliveryKey({ ...identity, ownerCreatedAt: 124 }), expected)
  assert.throws(() => store.deliveryKey({ ...identity, ownerCreatedAt: null }), { code: 'invalid-input' })
})

const grants = { lead: ['facts', 'link', 'report', 'inboxBody', 'inboxUpdate'], operator: ['inboxBody', 'inboxUpdate'], member: ['facts'] }
const configure = { expectedGrantRevision: 0, operationId: 'enable', enabled: true, leadRef: 'lead-token', grants, level: 'L0' }

test('configuration rejects privileges outside the subject or without prerequisites', () => {
  for (const change of [
    { member: ['facts', 'link'] }, { member: ['inboxBody'] }, { lead: ['report'] }, { operator: ['link'] },
    { operator: ['inboxUpdate'] }, { lead: ['facts', 'facts'] }, { lead: ['delegate'] }, { other: [] },
  ]) {
    assert.throws(() => store.parseDeliveryConfiguration({ ...configure, grants: { ...grants, ...change } }), { code: 'invalid-input' })
  }
  for (const change of [{ level: 'L2' }, { extra: 1 }, { enabled: 1 }, { carryRefs: ['same', 'same'] }, { expectedGrantRevision: -1 }]) {
    assert.throws(() => store.parseDeliveryConfiguration({ ...configure, ...change }), { code: 'invalid-input' })
  }
  assert.deepEqual(store.parseDeliveryConfiguration(configure), { ...configure, carryRefs: [] })
})

function table(rows = new Map()) {
  return { rows, attempts: 0, get(key) { return rows.get(key) },
    async put(key, next) { this.attempts++; rows.set(key, next) },
    async update(key, transform) { this.attempts++; const next = transform(rows.get(key)); rows.set(key, next); return next },
  }
}
function adapter(handle, instance = identity) {
  return createDomainVersionedStorage(handle, store.deliveryKey(instance), store.parseDeliveryDocument)
}

test('missing rows are disabled without side effects; only a verified cut enables delivery', async () => {
  const handle = table(), storage = adapter(handle)
  const initial = await store.readDelivery(storage, identity)
  assert.equal(initial.grant.enabled, false)
  assert.equal(initial.grant.grantRevision, 0)
  assert.deepEqual(initial.intervals, [])
  assert.equal(store.readDeliveryGrant(handle, identity), undefined)
  const opaque = 'a'.repeat(43) + '.' + 'b'.repeat(43)
  const req = { ...configure, carryRefs: ['old-id'] }
  await assert.rejects(store.configureDelivery(storage, identity, 'user', req, { seq: 40 }), { code: 'access-denied' })
  await assert.rejects(store.configureDelivery(storage, identity, 'user', { ...configure, leadRef: 'other' }, { seq: 40 }), { code: 'access-denied' })
  assert.equal(handle.attempts, 0)
  const { document } = await store.configureDelivery(storage, identity, 'user', req, { seq: 40, carryRefs: [opaque] })
  assert.equal(document.revision, 1)
  assert.equal(document.grant.grantRevision, 1)
  assert.deepEqual(document.intervals, [{ startSeq: 40, endSeq: null, carryRefs: [opaque] }])
  assert.equal(store.readDeliveryGrant(handle, identity).enabled, true)
  assert.equal(handle.attempts, 1)
})

const key = { itemId: 'a'.repeat(43), version: 'b'.repeat(43) }
const entry = { ...key, state: 'current', stateRevision: 1 }
const operation = { actor: 'lead', operationId: 'select', grantRevision: 1,
  command: { action: 'update', operationId: 'select', changes: [{ ...key, expectedStateRevision: 0, to: 'current' }] } }
const receipt = { schemaVersion: 2, representationVersion: 2, kind: 'receipt', action: 'update', operationId: 'select',
  results: [{ ...key, stateRevision: 1, status: 'applied' }] }

test('one CAS persists disposition and exact bounded receipt; replay is canonical and scoped', async () => {
  const handle = table(), storage = adapter(handle)
  await store.configureDelivery(storage, identity, 'user', configure, { seq: 40 })
  const result = await store.mutateDelivery(storage, identity, operation, async () => ({ inbox: { entries: [entry] }, receipt }))
  assert.equal(result.appliedRevision, 2)
  assert.equal(result.replayed, false)
  assert.deepEqual(result.receipt, receipt)
  assert.ok(Object.isFrozen(result.receipt.results[0]))
  const fresh = adapter(table(handle.rows))
  const doc = await store.readDelivery(fresh, identity)
  assert.deepEqual(doc.inbox.entries, [entry])
  assert.equal(doc.grant.grantRevision, 1)
  const replay = await store.mutateDelivery(fresh, identity, { ...operation, command: { changes: operation.command.changes, operationId: 'select', action: 'update' } }, assert.fail)
  assert.equal(replay.replayed, true)
  assert.equal(replay.appliedRevision, 2)
  assert.deepEqual(replay.receipt, receipt)
  for (const changed of [{ actor: 'other' }, { command: { ...operation.command, refresh: true } }, { operationId: 'enable' }]) {
    await assert.rejects(store.mutateDelivery(storage, identity, { ...operation, ...changed }, assert.fail), { code: 'operation-conflict' })
  }
  assert.equal(handle.attempts, 2)
  assert.equal(handle.rows.values().next().value.revision, 2)
})

test('native observations advance only the row; identical observations never write or consume an operation ID', async () => {
  const handle = table(), storage = adapter(handle)
  await store.configureDelivery(storage, identity, 'user', configure, { seq: 40 })
  const responsibility = { links: [], runs: [{ memberRef: 'child', runId: 'run', start: { at: 123, observedAt: 124 } }] }
  const observe = () => store.recordDelivery(storage, identity, 1, () => ({ responsibility }))
  const saved = await observe()
  assert.equal(saved.revision, 2)
  assert.deepEqual(saved.responsibility, responsibility)
  assert.equal((await observe()).revision, 2)
  assert.equal((await store.recordDelivery(storage, identity, 1, () => undefined)).revision, 2)
  assert.equal(handle.attempts, 2)
  const replay = await store.configureDelivery(storage, identity, 'user', configure, { seq: 50 })
  assert.equal(replay.appliedRevision, 1)
  assert.equal(replay.document.revision, 2)
  assert.equal(replay.document.intervals[0].startSeq, 40)
  assert.equal(replay.document.grant.grantRevision, 1)
  assert.equal(handle.attempts, 2)
})

test('switching grants freezes the old interval, keeps approved carries, and fences earlier receipts', async () => {
  const handle = table(), storage = adapter(handle)
  const set = (operationId, expectedGrantRevision, seq, extra = {}, carryRefs = []) => store.configureDelivery(storage, identity, 'user',
    { ...configure, operationId, expectedGrantRevision, ...extra }, { seq, carryRefs })
  const opaque = key.itemId + '.' + key.version
  await set('enable', 0, 10)
  await store.mutateDelivery(storage, identity, operation, () => ({ inbox: { entries: [entry] }, receipt }))
  await set('opts', 1, 20, { level: 'L1', carryRefs: ['original-ref'] }, [opaque])
  await set('disable', 2, 30, { enabled: false })
  await assert.rejects(store.mutateDelivery(storage, identity, operation, assert.fail), { code: 'access-denied' })
  await assert.rejects(store.recordDelivery(storage, identity, 3, assert.fail), { code: 'access-denied' })
  await assert.rejects(set('stale', 2, 31), { code: 'revision-conflict' })
  await assert.rejects(set('rewind', 3, 29), { code: 'revision-conflict' })
  const { document } = await set('again', 3, 45)
  assert.deepEqual(document.intervals, [
    { startSeq: 10, endSeq: 30, carryRefs: [opaque] }, { startSeq: 45, endSeq: null, carryRefs: [] },
  ])
  assert.deepEqual(document.inbox.entries, [entry])
  assert(!JSON.stringify(document).includes('original-ref'))
  await assert.rejects(store.mutateDelivery(storage, identity, { ...operation, grantRevision: 4 }, assert.fail), { code: 'operation-conflict' })
  assert.equal(handle.attempts, 5)
})

test('a pending settings write invalidates publication without throwing in a native step', async () => {
  const { inboxSettings } = await controls('inbox-settings')
  const db = table(), settings = inboxSettings(db)
  await settings.save({ workspaceId: 'W', enabled: true, expectedRevision: 0 })
  const cut = settings.forWorkspace('W')
  assert.equal(cut.valid(), true)
  const pending = settings.save({ workspaceId: 'W', enabled: false, expectedRevision: 1 })
  try { assert.equal(cut.valid(), false) } finally { await pending }
  assert.equal(cut.valid(), false)
  assert.equal(settings.forWorkspace('W').configured, false)
})

test('workspace-only dispositions survive fallback and cold replay, but a session denial fences earlier receipts', async () => {
  const handle = table(), storage = adapter(handle)
  const read = () => store.readDelivery(storage, identity)
  await store.switchReceiver(storage, await read(), { configured: true, epoch: 'a', revision: 1 }, 10, () => {})
  const intent = { ...operation, grantRevision: 0 }
  const selection = await store.mutateDelivery(storage, identity, intent, () => ({ inbox: { entries: [entry] }, receipt }))
  await store.switchReceiver(storage, await read(), { configured: false, epoch: 'a', revision: 2 }, 30, () => {})
  const cold = adapter(table(handle.rows))
  const replay = await store.mutateDelivery(cold, identity, intent, assert.fail)
  assert.equal(replay.replayed, true)
  assert.equal(replay.appliedRevision, selection.appliedRevision)
  assert.deepEqual(replay.document.route.ranges, [{ from: 10, end: 30 }])
  assert.deepEqual(replay.document.inbox.entries, [entry])
  const broken = structuredClone(replay.document)
  broken.route.ranges[0].end = null
  assert.throws(() => store.parseDeliveryDocument(broken), { code: 'invalid-state' })
  const deny = { ...configure, enabled: false, operationId: 'deny' }
  await store.configureDelivery(cold, identity, 'user', deny, { seq: 31 })
  await assert.rejects(store.mutateDelivery(cold, identity, intent, assert.fail), { code: 'access-denied' })
})

test('cold parsing rejects lost dispositions, corrupt domains and unknown receipt fields without resetting the row', async () => {
  const handle = table(), storage = adapter(handle)
  await store.configureDelivery(storage, identity, 'user', configure, { seq: 40 })
  const { document } = await store.mutateDelivery(storage, identity, operation, () => ({ inbox: { entries: [entry] }, receipt }))
  const seed = structuredClone(document), frozen = store.parseDeliveryDocument(seed)
  seed.inbox.entries[0].state = 'done'
  assert.equal(frozen.inbox.entries[0].state, 'current')
  for (const damage of [
    row => { row.inbox.entries = [] }, row => { row.inbox.entries[0].stateRevision++ },
    row => { row.schemaVersion = 2 }, row => { row.revision++ }, row => { row.operations.pop() },
    row => { row.operations[1].operationId = 'enable' }, row => { row.operations[1].appliedRevision = 1 },
    row => { row.operations[1].receipt.refresh = { blocks: ['private'] } }, row => { row.grant.grantRevision++ },
    row => { row.grant.grants.member.push('link') }, row => { row.intervals[0].startSeq++ },
    row => { row.responsibility.runs.push({}) }, row => { row.reminders.recipients.bad = {} },
    row => { row.inbox.entries[0].blocks = ['private'] },
  ]) {
    const row = structuredClone(document); damage(row)
    const cold = table(new Map([[store.deliveryKey(identity), Object.freeze(row)]]))
    await assert.rejects(store.readDelivery(adapter(cold), identity), { code: 'invalid-state' }, String(damage))
    assert.equal(store.readDeliveryGrant(cold, identity), undefined)
    assert.equal(cold.attempts, 0)
  }
})

test('wrong instrument and owner creation never grant access to an existing row', async () => {
  const handle = table(), storage = adapter(handle)
  await store.configureDelivery(storage, identity, 'user', configure, { seq: 40 })
  const { workspaceId, ownerCreatedAt, ownerSessionId } = identity
  assert.ok(store.readDeliveryGrant(handle, { workspaceId, ownerCreatedAt, ownerSessionId }).enabled)
  for (const mismatch of [{ instrumentInstanceId: 'other' }, { ownerCreatedAt: 124 }, { workspaceId: 'B' },
    { ownerSessionId: 'fork' }, { leadRef: 'old' }]) {
    const other = { ...identity, ...mismatch }
    assert.equal(store.readDeliveryGrant(handle, other), undefined)
    await assert.rejects(store.readDelivery(storage, other), { code: 'association-conflict' })
  }
  assert.equal(handle.attempts, 1)
})

test('independent first writers compete in one CAS and async cancellation before submission writes nothing', async () => {
  const handle = table(), storage = adapter(handle)
  const save = operationId => store.configureDelivery(storage, identity, 'user', { ...configure, operationId }, { seq: 40 })
  const race = await Promise.allSettled([save('a'), save('b')])
  assert.equal(race.filter(r => r.status === 'fulfilled').length, 1)
  assert.equal(race.find(r => r.status === 'rejected').reason.code, 'revision-conflict')
  // A conflicting CAS can still enter table.update before it is rejected.
  const attemptsAfterRace = handle.attempts
  assert.equal((await store.readDelivery(storage, identity)).revision, 1)
  const abort = new AbortController()
  await assert.rejects(store.mutateDelivery(storage, identity, operation, async () => {
    await Promise.resolve(); abort.abort()
    return { inbox: { entries: [entry] }, receipt }
  }, () => abort.signal.throwIfAborted()), { name: 'AbortError' })
  assert.equal(handle.attempts, attemptsAfterRace)
  assert.equal((await store.readDelivery(storage, identity)).revision, 1)
})

const hostRoot = process.env.DSH_CONTROLS_HOST_ROOT
test('post-publication loss fences every row; fresh SDK JSON handles replay without a second write', {
  skip: !hostRoot && 'set DSH_CONTROLS_HOST_ROOT to the installed CLI root',
}, async t => {
  const sdk = await loadStorageSdk(hostRoot)
  const dir = await mkdtemp(join(tmpdir(), 'delivery-store-'))
  const spec = sdk.defineDomain({ name: 'workflows_delivery', version: 1, layout: 'single',
    tables: { records: sdk.domainTable(sdk.z.unknown().transform(store.parseDeliveryDocument)) } })
  let facility, backend, writes = 0
  async function close() {
    try { await facility?.closeAll() } finally { await backend?.close() }
  }
  t.after(async () => {
    await close()
    assert(isAbsolute(dir) && basename(dir).startsWith('delivery-store-'))
    await rm(dir, { recursive: true, force: true })
  })
  async function open() {
    await close()
    backend = new sdk.JsonStorageBackend(dir)
    facility = new sdk.DomainFacility({ storage: { backend: { get: () => backend } },
      emit(name) { if (name === 'domain/changed') writes++ }, logger: { warn() {}, error() {} } }, { backend: 'json' })
    return (await facility.open(spec)).table('records')
  }
  const target = await open()
  const issued = Promise.withResolvers(), release = Promise.withResolvers()
  const handle = {
    get: key => target.get(key), put: (key, value) => target.put(key, value),
    async update(key, change) {
      issued.resolve(); await release.promise
      await target.update(key, change)
      throw new Error('synthetic receipt loss')
    },
  }
  const sibling = { ...identity, ownerSessionId: 'sibling', instrumentInstanceId: 'sibling-inst' }
  const storage = adapter(handle)
  await store.configureDelivery(storage, identity, 'user', configure, { seq: 40 })
  assert.equal(writes, 1)
  const mutation = store.mutateDelivery(storage, identity, operation, () => ({ inbox: { entries: [entry] }, receipt }))
  await issued.promise
  assert.equal(store.readDeliveryGrant(handle, identity), undefined)
  const queued = store.configureDelivery(adapter(handle, sibling), sibling, 'user', configure, { seq: 40 })
  release.resolve()
  await Promise.all([mutation, queued].map(write => assert.rejects(write, { code: 'storage-uncertain' })))
  assert.equal(writes, 2)
  assert.equal(store.readDeliveryGrant(handle, identity), undefined)
  await assert.rejects(store.readDelivery(adapter(handle, sibling), sibling), { code: 'storage-uncertain' })
  for (let n = 0; n < 2; n++) {
    const fresh = await open()
    assert.equal(fresh.get(store.deliveryKey(sibling)), undefined)
    assert.deepEqual(fresh.get(store.deliveryKey(identity)).inbox.entries, [entry])
    const replay = await store.mutateDelivery(adapter(fresh), identity, operation, assert.fail)
    assert.equal(replay.appliedRevision, 2)
    assert.equal(replay.replayed, true)
    assert.deepEqual(replay.receipt, receipt)
    assert.equal(writes, 2)
  }
})

test('responsibility link and original slot receipt survive same-id races without a second effect', async () => {
  const handle = table(), storage = adapter(handle)
  await store.configureDelivery(storage, identity, 'user', configure, { seq: 40 })
  const task = { workflowId: 'flow', localTicketId: 'a' }
  const context = { actorRef: 'lead', coordinator: true, now: 100, handles: [{ ...task, generation: 1, held: true }],
    members: [{ memberRef: 'worker', running: true }] }
  const command = { action: 'link', handle: task, generation: 1, slot: 'owner', expectedRevision: 0, operationId: 'link',
    value: { role: 'owner', memberRef: 'worker', delegationRef: 'd', delegationVersion: 'v', scopeRef: 'a' } }
  const intent = { actor: 'lead', operationId: 'link', command, grantRevision: 1 }
  const link = () => store.mutateDelivery(storage, identity, intent, doc => {
    const responsibility = structuredClone(doc.responsibility)
    return { responsibility, receipt: changeResponsibility(responsibility, context, command) }
  })
  const race = await Promise.all([link(), link()])
  assert.deepEqual(race.map(r => r.replayed).sort(), [false, true])
  for (const result of race) {
    assert.equal(result.appliedRevision, 2)
    assert.deepEqual(result.receipt, { revision: 1, changed: true })
  }
  const saved = await store.readDelivery(adapter(table(handle.rows)), identity)
  assert.equal(saved.responsibility.links.length, 1)
  assert.equal(saved.revision, 2)
})

test('an oversized single-row observation cannot replace acknowledged facts or prevent revocation', async () => {
  const handle = table(), storage = adapter(handle)
  await store.configureDelivery(storage, identity, 'user', configure, { seq: 40 })
  const value = '测'.repeat(240)
  const runs = Array.from({ length: 8000 }, (_, i) => ({ memberRef: value, runId: value + i, end: { at: 2, observedAt: 3, stopReason: value } }))
  assert(Buffer.byteLength(JSON.stringify(runs)) > 16 * 1024 * 1024)
  await assert.rejects(store.recordDelivery(storage, identity, 1, () => ({ responsibility: { runs, links: [] } })),
    { code: 'invalid-input', message: /row capacity/ })
  assert.equal(handle.attempts, 1)
  assert.equal((await store.readDelivery(storage, identity)).revision, 1)
  await store.configureDelivery(storage, identity, 'user', { ...configure, expectedGrantRevision: 1, operationId: 'stop', enabled: false }, { seq: 50 })
  assert.equal(store.readDeliveryGrant(handle, identity).enabled, false)
})
