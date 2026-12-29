import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, isAbsolute, join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
// Snapshot produced by bcbf7f3 with configure, select, link, gap, end.
import legacy from './delivery-store-legacy.json' with { type: 'json' }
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

test('proposal, decision, delivery and inquiry need independent subject grants and fact access', () => {
  const extra = {
    lead: ['propose', 'decide', 'delivery', 'inquire'], operator: ['inquire'], member: ['propose', 'delivery', 'inquire'],
  }
  for (const [subject, allowed] of Object.entries(extra)) {
    const grant = rights => store.parseDeliveryConfiguration({ ...configure, grants: { ...grants, [subject]: rights } })
    for (const right of extra.lead) {
      assert.throws(() => grant([right]), { code: 'invalid-input' })
      const rights = ['facts', right]
      if (allowed.includes(right)) assert.deepEqual(grant(rights).grants[subject], rights)
      else assert.throws(() => grant(rights), { code: 'invalid-input' })
    }
  }
})

test('responsibility queries never classify disposition or unknown actions as reads', async () => {
  const { responsibilityRead } = await controls('remote-contract')
  for (const action of ['get', 'list', 'capabilities', 'inquire']) assert.equal(responsibilityRead(action), true)
  for (const action of ['report', 'propose', 'decide', 'delivery', 'unknown', null]) assert.equal(responsibilityRead(action), false)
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

const inherited = { workspaceId: 'W', revision: 1, stamp: 'settings:1', source: 'global',
  lastDenied: { lead: 0, operator: 0, routeLead: 0 }, policy: { enabled: true, grants, level: 'L0' } }
const sync = (storage, doc, delivery, seq) => store.syncDeliveryPolicy(storage, doc, delivery, { seq }, () => {})

test('a new session inherits only settings from its own workspace and cold discovery needs the current policy', async () => {
  const handle = table(), storage = adapter(handle)
  const initial = await store.readDelivery(storage, identity)
  const doc = await sync(storage, initial, inherited, 20)
  assert.equal(doc.grant.inherited.source, 'global')
  assert.equal(doc.grant.leadRef, identity.leadRef)
  assert.deepEqual(doc.intervals, [{ startSeq: 20, endSeq: null, carryRefs: [] }])
  const cold = table(handle.rows)
  const next = { ...inherited, revision: 2 }
  const read = delivery => store.readDeliveryGrant(cold, identity, { delivery })
  assert.deepEqual(read(next).grants, grants)
  assert.equal(read(undefined), undefined)
  assert.equal(read({ ...next, workspaceId: 'foreign' }), undefined)
  assert.equal(read({ ...next, stamp: 'settings:2' }), undefined)
  assert.equal(read({ ...next, policy: { ...next.policy, enabled: false } }), undefined)
  const reopened = await store.readDelivery(adapter(cold), identity)
  assert.deepEqual(await sync(adapter(cold), reopened, next, 25), doc)
  for (const stamp of ['none', 'replacement:2']) {
    await assert.rejects(sync(adapter(cold), reopened, { ...next, stamp }, 26), { code: 'access-denied' })
  }
  assert.equal(cold.attempts, 0)
})

// Synthetic configure rows from 0.21.0 delivery-store.js (SHA-256 fe66b097…ca9d69).
function explicit021(enabled) {
  return { schemaVersion: 2, identity, revision: 1, observationRevision: 0,
    grant: { enabled, level: 'L0', leadRef: identity.leadRef, grantRevision: 1,
      grants: { lead: ['facts', 'inquire'], operator: [], member: ['facts', 'propose'] } },
    intervals: enabled ? [{ startSeq: 15, endSeq: null, carryRefs: [] }] : [],
    operations: [{ operationId: 'configure', actorHash: '3190d261d186aeead3a8deec202737c7775af5c8d455a9e5ba958c48b5fd3f59',
      commandHash: enabled ? '30e58a94c4502dba2adda396ec98aaca9a91bbfb8b6d9387464ab3c6ceeebec0' : '8f8cfdfdc016f2f55e8cde193e6d94080ce38ed465450172079eec8f03035f7a',
      appliedRevision: 1, grantRevision: 1, receipt: null,
      configHash: enabled ? '1c5c5bc09146b27e7a4fcd8fbf51b0bdb9805ef9e7b21635f2873096518d0cb5' : '66629028de1b57651482d0efba9aeff774b5a47c2bbcdca6ace0314ec4357daa' }],
    responsibility: { links: [], runs: [] }, inbox: { entries: [] }, reminders: { recipients: {} } }
}

test('both 0.21 explicit states survive policy saves until the session restores inheritance', async () => {
  for (const enabled of [false, true]) {
    const prior = explicit021(enabled)
    const handle = table(new Map([[store.deliveryKey(identity), prior]])), storage = adapter(handle)
    const doc = await store.readDelivery(storage, identity)
    assert.deepEqual(await sync(storage, doc, inherited, 20), prior)
    assert.equal(handle.attempts, 0)
    const command = { leadRef: identity.leadRef, inherit: true, expectedGrantRevision: 1, operationId: 'reset' }
    const cut = { seq: 21, workspace: { configured: false, revision: 0, epoch: '', delivery: inherited } }
    const reset = (db, input) => store.configureDelivery(db, identity, 'user', input, cut)
    await assert.rejects(reset(storage, { ...command, expectedGrantRevision: 0 }), { code: 'revision-conflict' })
    await assert.rejects(reset(storage, { ...command, enabled: true }), { code: 'invalid-input' })
    const result = await reset(storage, command)
    assert.equal(result.replayed, false)
    const cold = table(handle.rows)
    const replay = await reset(adapter(cold), command)
    assert.equal(replay.replayed, true)
    assert.equal(replay.appliedRevision, 2)
    assert.deepEqual(replay.document.grant.grants, grants)
    assert.deepEqual(replay.document.operations[0], prior.operations[0])
    assert.equal(replay.document.grant.inherited.source, 'global')
    assert.equal(handle.attempts, 1)
    assert.equal(cold.attempts, 0)
  }
})

test('an unobserved policy denial fences only the affected role across cold replay and a later override', async () => {
  const handle = table(), storage = adapter(handle)
  const doc = await sync(storage, await store.readDelivery(storage, identity), inherited, 12)
  await store.mutateDelivery(storage, identity, operation, () => ({ inbox: { entries: [entry] }, receipt }))
  const cold = adapter(table(handle.rows))
  const current = await store.readDelivery(cold, identity)
  const changed = { ...inherited, revision: 4, stamp: 'settings:4', lastDenied: { lead: 0, operator: 2, routeLead: 0 } }
  const updated = await sync(cold, current, changed, 40)
  assert.deepEqual(updated.grant.historyStart, { lead: 12, operator: 40 })
  assert.deepEqual(updated.intervals, [{ startSeq: 12, endSeq: 40, carryRefs: [] }, { startSeq: 40, endSeq: null, carryRefs: [] }])
  assert.deepEqual(updated.inbox.entries, [entry])
  await assert.rejects(store.mutateDelivery(cold, identity, operation, assert.fail), { code: 'access-denied' })
  const override = { ...configure, expectedGrantRevision: 2 }
  await store.configureDelivery(cold, identity, 'user', override, { seq: 60, workspace: { configured: false, delivery: changed } })
  const saved = await store.readDelivery(adapter(table(handle.rows)), identity)
  assert.deepEqual(saved.grant.historyStart, { lead: 12, operator: 40 })
  assert.equal(saved.grant.inherited, undefined)
  assert.deepEqual(saved.inbox.entries, [entry])
  const corrupt = structuredClone(saved)
  corrupt.grant.historyStart.operator = 0
  assert.throws(() => store.parseDeliveryDocument(corrupt), { code: 'invalid-state' })
})

test('restoring no policy keeps only independent takeover rights and excludes old delivery history', async () => {
  const handle = table(), storage = adapter(handle)
  await store.configureDelivery(storage, identity, 'user', { ...configure, enabled: false }, { seq: 20 })
  const delivery = { ...inherited, source: 'none', policy: null, revision: 0, stamp: 'none' }
  const workspace = { delivery, configured: true, epoch: 'inbox', revision: 1 }
  const reset = { leadRef: identity.leadRef, inherit: true, expectedGrantRevision: 1, operationId: 'reset' }
  const { document } = await store.configureDelivery(storage, identity, 'user', reset, { seq: 30, workspace })
  assert.deepEqual(document.route?.ranges, [{ from: 30, end: null }])
  const grant = store.readDeliveryGrant(table(handle.rows), identity, workspace)
  assert.deepEqual(grant.grants, { lead: ['inboxBody', 'inboxUpdate'], operator: [], member: [] })
  assert.equal(grant.historyStart.lead, 30)
  assert.equal(document.grant.enabled, false)
  const revoked = { ...inherited, source: 'workspace', policy: { ...inherited.policy, enabled: false }, lastDenied: { lead: 1, operator: 1, routeLead: 1 } }
  const saved = await store.syncDeliveryPolicy(storage, document, revoked, { seq: 50, workspace: { ...workspace, delivery: revoked } }, () => {})
  assert.deepEqual(saved.route.ranges, [{ from: 30, end: 50 }])
  assert.equal(store.effectiveGrant(saved).enabled, false)
})

test('restoring inheritance at the same sequence cannot give a new reader old carries', async () => {
  const handle = table(), storage = adapter(handle)
  const carry = 'a'.repeat(43) + '.' + 'b'.repeat(43)
  const request = { ...configure, grants: { ...grants, lead: ['facts'] }, carryRefs: ['private'] }
  await store.configureDelivery(storage, identity, 'user', request, { seq: 20, carryRefs: [carry] })
  const reset = { leadRef: identity.leadRef, inherit: true, expectedGrantRevision: 1, operationId: 'reset' }
  await store.configureDelivery(storage, identity, 'user', reset, { seq: 20, workspace: { delivery: inherited, configured: false } })
  const saved = await store.readDelivery(adapter(table(handle.rows)), identity)
  assert.deepEqual(saved.grant.carryStart, { lead: 1, operator: 0 })
  assert.deepEqual(saved.intervals.map(i => i.carryRefs), [[carry], []])
})

test('a receiver-only row cannot bridge an offline policy refusal back to default takeover', async () => {
  const handle = table(), storage = adapter(handle)
  const workspace = { configured: true, revision: 1, epoch: 'inbox' }
  await store.switchReceiver(storage, await store.readDelivery(storage, identity), workspace, 10, () => {})
  const delivery = { ...inherited, source: 'none', policy: null, stamp: 'settings:2', revision: 2, lastDenied: { lead: 1, operator: 2, routeLead: 1 } }
  assert.equal(store.readDeliveryGrant(handle, identity, { ...workspace, delivery }), undefined)
  const saved = await sync(storage, await store.readDelivery(storage, identity), delivery, 40)
  assert.equal(saved.grant.routeStart, 40)
  assert.deepEqual(saved.route.ranges, [{ from: 10, end: null }])
  assert.equal(store.readDeliveryGrant(table(handle.rows), identity, { ...workspace, delivery }).enabled, true)
})

test('takeover stays readable across a policy gap that excludes ordinary delivery history', async () => {
  const handle = table(), storage = adapter(handle)
  const workspace = { configured: true, epoch: 'inbox', revision: 1, delivery: inherited }
  const initial = await store.readDelivery(storage, identity)
  const doc = await store.syncDeliveryPolicy(storage, initial, inherited, { seq: 10, workspace }, () => {})
  const next = { ...inherited, revision: 3, stamp: 'settings:3', lastDenied: { lead: 2, operator: 2, routeLead: 0 } }
  const saved = await store.syncDeliveryPolicy(storage, doc, next, { seq: 40, workspace: { ...workspace, delivery: next } }, () => {})
  assert.deepEqual(saved.grant.historyStart, { lead: 40, operator: 40 })
  assert.equal(saved.grant.routeStart, 10)
  assert.deepEqual(saved.route.ranges, [{ from: 10, end: null }])
})

test('a first takeover after an earlier refusal is usable at its own verified cut', async () => {
  const handle = table(), storage = adapter(handle)
  const delivery = { ...inherited, source: 'none', policy: null, stamp: 'settings:2', revision: 2, lastDenied: { lead: 2, operator: 2, routeLead: 1 } }
  const workspace = { configured: true, epoch: 'inbox', revision: 1, delivery }
  await store.switchReceiver(storage, await store.readDelivery(storage, identity), workspace, 20, () => {})
  assert.equal(store.readDeliveryGrant(table(handle.rows), identity, workspace)?.enabled, true)
  assert.equal(handle.attempts, 1)
})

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

test('legacy reads and replay are write-free; the first observation upgrades just this row with its history intact', async () => {
  const other = store.deliveryKey({ ...identity, ownerSessionId: 'other' })
  const handle = table(new Map([[store.deliveryKey(identity), structuredClone(legacy)], [other, legacy]]))
  const storage = adapter(handle)
  assert.deepEqual(await store.readDelivery(storage, identity), legacy)
  assert.equal((await store.mutateDelivery(storage, identity, operation, assert.fail)).replayed, true)
  assert.equal(handle.attempts, 0)
  const runs = [{ memberRef: 'worker', runId: 'run', start: { at: 101, observedAt: 102 } }]
  const responsibility = { ...legacy.responsibility, runs }
  await store.recordDelivery(storage, identity, 1, () => ({ responsibility }))
  assert.equal(handle.attempts, 1)
  assert.equal(handle.rows.get(other), legacy)
  const fresh = adapter(table(handle.rows))
  assert.deepEqual(await store.readDelivery(fresh, identity),
    { ...legacy, schemaVersion: 2, revision: 6, observationRevision: 1, responsibility })
  assert.deepEqual((await store.mutateDelivery(fresh, identity, operation, assert.fail)).receipt, receipt)
})

test('a legacy version tag cannot carry new rights even with a matching grant digest', async () => {
  const handle = table()
  const request = { ...configure, grants: { ...grants, member: ['facts', 'propose'] } }
  const { document } = await store.configureDelivery(adapter(handle), identity, 'user', request, { seq: 40 })
  assert.equal(document.schemaVersion, 2)
  assert.throws(() => store.parseDeliveryDocument({ ...document, schemaVersion: 1 }), { code: 'invalid-state' })
})

test('legacy rows reject start evidence and reminder ordering reserved for the new format', () => {
  const digest = 'a'.repeat(64)
  for (const change of [
    row => Object.assign(row.responsibility.links[0].reports[0], { authorRef: row.identity.leadRef, producerRef: 'supplier', returnWhen: { kind: 'handoff', ref: 'out' },
      start: { slot: 'producer', revision: 1, runId: 'run', eventRef: 'ref' } }),
    row => { row.reminders.recipients[digest] = { coverage: 'complete', supplement: true, turns: [digest],
      rows: { [digest]: { version: digest, missed: true, missedSince: 1, lastShown: 0 } } } },
  ]) {
    const row = structuredClone(legacy)
    change(row)
    assert.doesNotThrow(() => store.parseDeliveryDocument({ ...row, schemaVersion: 2 }))
    assert.throws(() => store.parseDeliveryDocument(row), { code: 'invalid-state' })
  }
})

test('proposal replay preserves only the revision tuple; lost history and stale grants cannot replay it', async () => {
  const handle = table(), storage = adapter(handle)
  const request = { ...configure, grants: { ...grants, lead: [...grants.lead, 'decide'], member: ['facts', 'propose'] } }
  await store.configureDelivery(storage, identity, 'user', request, { seq: 40 })
  const task = { workflowId: 'flow', localTicketId: 'a' }
  const base = { handle: task, slot: 'owner', expectedRevision: 1 }
  const gap = { ...base, exceptionId: 'gap', expectedExceptionRevision: 1 }
  const lead = identity.leadRef
  function save(actor, action, fields) {
    const command = { ...fields, action, operationId: action }
    const context = { actorRef: actor, leadRef: lead, coordinator: actor === lead, now: 100,
      taskSource: () => 'a'.repeat(64), handles: [{ ...task }], members: [{ memberRef: 'worker', running: true }] }
    return store.mutateDelivery(storage, identity, { actor, operationId: action, grantRevision: 1, command }, doc => {
      const responsibility = structuredClone(doc.responsibility)
      return { responsibility, receipt: changeResponsibility(responsibility, context, command) }
    })
  }
  await save(lead, 'link', { ...base, expectedRevision: 0, value: { role: 'owner', memberRef: 'worker', delegationRef: 'd',
    delegationVersion: 'v', scopeRef: 'a' } })
  await save(lead, 'report', { ...gap, expectedExceptionRevision: 0, actionRef: 'a', causeRef: 'c', consumerRef: 'worker',
    assertionRef: 'k', evidenceRef: 'ref', observation: 'gap' })
  const proposal = { ...gap, expectedProposalRevision: 0, proposalRef: 'private-ref', roleNeed: 'producer', scopeRef: 'a',
    basisRef: 'b', returnWhen: { kind: 'handoff', ref: 'out' }, recheckRef: 'k' }
  await save('worker', 'propose', proposal)
  const { document } = await save(lead, 'decide', { ...gap, expectedProposalRevision: 1, decision: 'return',
    scopeRef: 'a', basisRef: 'b', conditionRef: 'condition' })
  assert.equal(JSON.stringify(document.operations).includes('private-ref'), false)
  const cold = adapter(table(handle.rows))
  const intent = { actor: 'worker', operationId: 'propose', grantRevision: 1,
    command: { ...proposal, action: 'propose', operationId: 'propose' } }
  const result = await store.mutateDelivery(cold, identity, intent, assert.fail)
  assert.equal(result.replayed, true)
  assert.deepEqual(result.receipt, { revision: 1, changed: true, exceptionRevision: 1, proposalRevision: 1 })
  for (const damage of [
    row => { row.responsibility.links[0].taskSource = 'not-a-source' },
    row => { row.responsibility.links[0].epoch = 1 },
    row => { row.responsibility.links[0].proposals[1].authorRef = 'outsider' },
    row => { row.operations.at(-1).receipt.proposalRef = 'private-ref' },
    row => { row.operations.at(-1).receipt.proposalRevision = 0 },
    row => { delete row.operations.at(-1).receipt.exceptionRevision },
    row => { row.responsibility.links[0].proposals.pop() },
    row => { delete row.operations.at(-1).receipt.proposalRevision },
    row => { row.operations.at(-1).receipt.proposalRevision = 10 },
  ]) {
    const row = structuredClone(document); damage(row)
    assert.throws(() => store.parseDeliveryDocument(row), { code: 'invalid-state' }, String(damage))
  }
  await store.configureDelivery(cold, identity, 'user', { ...configure, expectedGrantRevision: 1, operationId: 'narrow' }, { seq: 41 })
  await assert.rejects(store.mutateDelivery(cold, identity, intent, assert.fail), { code: 'access-denied' })
})

test('a grant narrowed during a legacy write wins the upgrade without publishing the stale change', async () => {
  const key = store.deliveryKey(identity)
  const handle = table(new Map([[key, structuredClone(legacy)]])), storage = adapter(handle)
  const pause = Promise.withResolvers(), resume = Promise.withResolvers()
  const intent = { actor: 'lead', operationId: 'late', grantRevision: 1, command: { action: 'link', operationId: 'late' } }
  const pending = store.mutateDelivery(storage, identity, intent, async () => {
    pause.resolve()
    await resume.promise
    return { receipt: { revision: 3, changed: true } }
  })
  await pause.promise
  const narrow = { ...configure, expectedGrantRevision: 1, operationId: 'narrow', grants: { ...grants, lead: ['facts'] } }
  try { await store.configureDelivery(storage, identity, 'user', narrow, { seq: 41 }) } finally { resume.resolve() }
  await assert.rejects(pending, { code: 'access-denied' })
  const doc = await store.readDelivery(adapter(table(handle.rows)), identity)
  assert.equal(doc.schemaVersion, 2)
  assert.equal(doc.revision, 6)
  assert.deepEqual(doc.grant.grants.lead, ['facts'])
  assert.deepEqual(doc.operations.slice(0, 5), legacy.operations)
  assert.equal(doc.operations.at(-1).operationId, 'narrow')
  assert.deepEqual(doc.inbox, legacy.inbox)
  assert.deepEqual(doc.responsibility, legacy.responsibility)
})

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
    row => { row.schemaVersion = 3 }, row => { row.revision++ }, row => { row.operations.pop() },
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
  const context = { actorRef: 'lead', coordinator: true, now: 100, taskSource: () => 'a'.repeat(64), handles: [{ ...task }],
    members: [{ memberRef: 'worker', running: true }] }
  const command = { action: 'link', handle: task, slot: 'owner', expectedRevision: 0, operationId: 'link',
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

test('delivery documents reject orphaned bookmarks and archive consent without operator receipts', () => {
  const token = 'a'.repeat(43)
  for (const schemaVersion of [1, 2]) {
    for (const extra of [{ focus: token }, { archive: { batches: [], enabledFor: token } }]) {
      const row = { ...legacy, schemaVersion, inbox: { ...legacy.inbox, ...extra } }
      assert.throws(() => store.parseDeliveryDocument(row), { code: 'invalid-state' })
    }
  }
})
