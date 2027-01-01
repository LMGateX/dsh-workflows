import assert from 'node:assert/strict'
import { cp, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { actualAgent, sdk } from './fixtures/runtime-host.mjs'
import { loadStorageSdk } from './fixtures/storage-sdk.mjs'

const api = await import('../src/workflows/use-storage.ts')
const { selectionKey } = await import('../src/workflows/personal-storage.ts')
const host = process.env.DSH_CONTROLS_HOST_ROOT
const old = process.env.DSH_WORKFLOWS_PREVIOUS_ROOT
const installed = { skip: !host && 'requires installed DSH storage' }
const key = selectionKey(actualAgent('owner'), 'W')
const origin = { kind: 'workflow', source: 'a'.repeat(64), version: 'b'.repeat(64) }
const select = (skill, id = skill) => ({ action: 'select', operationId: 'open-' + id,
  use: { ...origin, skill, useId: id, reason: 'inspect' } })
const end = useId => ({ action: 'end', operationId: 'end-' + useId, useId })
const append = (proof, change, workspace = 'W') => proof.write({ workspace, changes: [...proof.value.changes, change] })

async function storage(t) {
  const { DomainFacility, JsonStorageBackend, defineDomain, domainTable, z } = await loadStorageSdk(host)
  const dir = await mkdtemp(join(tmpdir(), 'workflow-uses-'))
  const live = new Set()
  t.after(async () => {
    for (const close of live) await close()
    await rm(dir, { recursive: true })
  })
  const state = join(dir, 'state')
  async function open(version = api, location = state) {
    const ctx = new sdk.Context()
    const backend = new JsonStorageBackend(location)
    ctx.provide('storage', { backend: { get: () => backend } })
    const facility = new DomainFacility(ctx, { backend: 'json' })
    const close = async () => {
      await facility.closeAll(); await backend.close(); await ctx.fiber.dispose()
      live.delete(close)
    }
    live.add(close)
    try {
      const domain = await facility.open(defineDomain({ name: 'workflows_skill_uses', version: 1,
        tables: { records: domainTable(z.unknown().transform(version.parseUseDocument)) } }))
      const table = domain.table('records')
      return { close, table, store: new version.UseStore(table) }
    } catch (error) { await close(); throw error }
  }
  return { open, state, backup: join(dir, 'backup') }
}

// DSH_WORKFLOWS_PREVIOUS_ROOT points at v0.15.0 Git lib/ + package.json with locked dependencies.
test('first authorized append migrates just that session, preserving old references and rejecting downgrade', {
  skip: (!host || !old) && 'requires installed DSH and separate v0.15.0 package',
}, async t => {
  const previous = await import(pathToFileURL(join(old, 'lib/workflows/use-storage.js')))
  const { open, state, backup } = await storage(t)
  const second = selectionKey(actualAgent('owner'), 'B')
  const before = await open(previous)
  const add = { ...select('review', 'second'), action: 'add', useId: 'review' }
  for (const change of [select('review'), add, end('review'), select('expired'),
    { action: 'invalidate', losses: [{ useId: 'expired', cause: 'access-revoked' }] }]) {
    await append(await before.store.read(key), change)
  }
  await append(await before.store.read(second), select('other'), 'B')
  const original = before.table.get(key)
  assert.equal(original.schemaVersion, undefined)
  await before.close()
  await cp(state, backup, { recursive: true })
  const upgrade = await open()
  const proof = await upgrade.store.read(key)
  assert.deepEqual(proof.value, original)
  await assert.rejects(append(proof, end('review')))
  assert.deepEqual(upgrade.table.get(key), original)
  await append(proof, end('second'))
  await upgrade.close()
  await assert.rejects(open(previous), { code: 'invalid-record' })
  const cold = await open()
  const row = (await cold.store.read(key)).value
  assert.equal(row.schemaVersion, 2)
  assert.equal(row.legacyRevision, 5)
  assert.deepEqual(row.changes.slice(0, 5), original.changes)
  assert.equal(api.project(row).active.size, 0)
  assert.equal(api.project(row).closed.get('expired').cause, 'access-revoked')
  assert.equal((await cold.store.read(second)).value.schemaVersion, undefined)
  const fork = selectionKey(actualAgent('fork', { parent: 'owner' }), 'W')
  assert.equal((await cold.store.read(fork)).value.revision, 0)
  const restored = await open(previous, backup)
  assert.deepEqual((await restored.store.read(key)).value, original)
  assert.equal((await cold.store.read(key)).value.revision, 6)
})

test('declarations follow each explicit use, not the method, and policy retirement ends only its workspace', installed, async t => {
  const { open } = await storage(t)
  const { store, close } = await open()
  const primary = select('editor')
  primary.use.required = ['review', 'editor']
  await append(await store.read(key), primary)
  const added = { ...select('editor', 'extra'), action: 'add', useId: 'editor' }
  added.use.required = ['check']
  await append(await store.read(key), added)
  const other = selectionKey(actualAgent('owner'), 'B')
  await append(await store.read(other), select('review'), 'B')
  await close()
  const cold = await open()
  const active = await cold.store.read(key)
  assert.deepEqual(api.project(active.value).required, ['check', 'editor', 'review'])
  assert.equal(api.project(active.value).active.size, 2)
  const remaining = await append(active, end('editor'))
  assert.deepEqual(api.project(remaining).required, ['check'])
  await cold.store.revoke(workspace => workspace === 'W' ? 'persistent-use-disabled' : null)
  const result = api.project((await cold.store.read(key)).value)
  assert.deepEqual(result.required, [])
  assert.equal(result.closed.get('extra').cause, 'persistent-use-disabled')
  assert.equal(api.project((await cold.store.read(other)).value).active.size, 1)
})

test('history over six reopens after all exits, while pages and legacy validation stay bounded separately', installed, async t => {
  const { open } = await storage(t)
  const { store, close } = await open()
  for (let i = 0; i < 8; i++) await append(await store.read(key), select(`s${i}`))
  const { value } = await store.read(key)
  assert.throws(() => api.parseUseDocument({ revision: 8, workspace: 'W', changes: value.changes }))
  const page = api.usePage(value, 'active', 0)
  assert.equal(page.nextOffset, 6)
  assert.deepEqual(api.usePage(value, 'active', page.nextOffset).uses.map(use => use.skill), ['s6', 's7'])
  for (let i = 0; i < 8; i++) await append(await store.read(key), end(`s${i}`))
  await close()
  const cold = await open()
  const row = (await cold.store.read(key)).value
  assert.equal(api.project(row).active.size, 0)
  assert.equal(api.usePage(row, 'closed', 6).uses[1].closedRevision, 16)
})

test('lost commit acknowledgement fences the handle; replay resolves the original operation, not a new selection', installed, async t => {
  const { open } = await storage(t)
  const lost = await open()
  const put = lost.table.put.bind(lost.table)
  lost.table.put = async (...args) => { await put(...args); throw new Error('lost receipt') }
  const first = select('editor')
  first.use.required = ['review', 'editor']
  await assert.rejects(append(await lost.store.read(key), first), { code: 'storage-uncertain' })
  await assert.rejects(lost.store.read(key), { code: 'storage-uncertain' })
  await lost.close()
  const { store } = await open()
  const { value } = await store.read(key)
  const { operationId } = first
  const request = { operationId, action: 'select', expectedRevision: 0, skill: 'editor', reason: 'inspect', required: ['editor', 'review'] }
  assert.equal(api.useOperation(value, operationId).status, 'selected')
  assert.equal(api.useOperation(value, operationId, request).appliedRevision, 1)
  for (const patch of [{ reason: 'different' }, { expectedRevision: 1 }, { required: ['editor'] }]) {
    assert.throws(() => api.useOperation(value, operationId, { ...request, ...patch }), { code: 'operation-conflict' })
  }
  await append(await store.read(key), end('editor'))
  const next = await append(await store.read(key), select('editor', 'later'))
  const receipt = api.useOperation(next, operationId, request)
  assert.equal(receipt.current, 'ended')
  assert.equal(receipt.revision, 3)
  assert.equal(receipt.use.useId, 'editor')
  assert.equal(api.useOperation(next, 'end-editor').remaining[0].useId, 'later')
  assert.equal((await store.read(key)).value.revision, 3)
})

test('corrupt rows and altered prefixes cannot be overwritten or assigned a v2 extension in the old prefix', installed, async t => {
  const { open } = await storage(t)
  const raw = await open({ ...api, parseUseDocument: value => value })
  const bad = { workspace: 'W', revision: 1, changes: [end('absent')] }
  await raw.table.put(key, bad)
  await raw.close()
  await assert.rejects(open(), { code: 'invalid-record' })
  const inspect = await open({ ...api, parseUseDocument: value => value })
  assert.deepEqual(inspect.table.get(key), bad)
  const first = select('first')
  first.use.required = ['first']
  const migrated = { workspace: 'W', schemaVersion: 2, legacyRevision: 1, revision: 2, changes: [first, end('first')] }
  assert.throws(() => api.parseUseDocument(migrated))
  for (const required of [[], ['invalid name'], ['editor', 'editor'], ['a'.repeat(4096)]]) {
    assert.throws(() => api.requiredMethods(required))
  }
})

test('storage bounds leave room for every exit, while stale writers cannot replace history', installed, async t => {
  const { open } = await storage(t)
  const { store, table } = await open()
  const changes = Array.from({ length: 256 }, (_, index) => select(`skill-${index}`))
  await table.put(key, api.parseUseDocument({ revision: 256, schemaVersion: 2, legacyRevision: 0, workspace: 'W', changes }))
  const proof = await store.read(key)
  await assert.rejects(append(proof, select('extra')), /storage limit/)
  await assert.rejects(proof.write({ workspace: 'W', changes: [select('new'), ...changes.slice(1), end('new')] }), /append/)
  await append(proof, end('skill-1'))
  await assert.rejects(append(proof, end('skill-2')), { code: 'revision-conflict' })
  await store.revoke(() => true)
  const { closed } = api.project((await store.read(key)).value)
  assert.equal(closed.size, 256)
  assert.equal(closed.get('skill-2').cause, 'skills-disabled')
})

test('one CAS wins the last headroom; same-step followup includes pending bodies and cannot displace them', installed, async t => {
  const { admitUse, projectUses } = await import('../src/workflows/use-budget.ts')
  const { open } = await storage(t)
  const { store, close } = await open()
  const body = marker => ({ ...origin, resources: '', content: marker + 'x'.repeat(70000) + 'END' })
  const methods = new Map([['zulu', body('ZULU')], ['alpha', body('ALPHA')]])
  const tight = { windowTokens: 100000, estimate: text => text.length, logRevision: 10,
    measurement: { totalTokens: 1000, logRevision: 10, nodes: [] } }
  const [a, b] = await Promise.all([store.read(key), store.read(key)])
  const commit = (proof, skill, pressure = tight) => admitUse(proof, 'W', select(skill), methods, 0, pressure)
  const [first, late] = await Promise.allSettled([commit(a, 'zulu'), commit(b, 'alpha')])
  assert.equal(first.value.status, 'admitted')
  assert.equal(late.reason.code, 'revision-conflict')
  const saved = await store.read(key)
  assert.equal((await commit(saved, 'alpha')).status, 'capacity')
  assert.equal((await store.read(key)).value.revision, 1)
  assert.ok(projectUses(saved.value, methods, 0, tight).text.includes(methods.get('zulu').content))
  assert.equal((await commit(saved, 'alpha', { ...tight, windowTokens: 200000 })).status, 'admitted')
  await close()
  const cold = await open()
  const current = await cold.store.read(key)
  assert.equal(current.value.revision, 2)
  assert.ok(!JSON.stringify(current.value).includes('ZULU'))
  assert.ok(JSON.stringify(current.value).length < 1200)
  const reduced = projectUses(current.value, methods, 0, tight)
  assert.deepEqual(reduced.provided, ['zulu'])
  assert.ok(reduced.text.includes(methods.get('zulu').content))
  assert.doesNotMatch(reduced.text, /ALPHA/)
  assert.match(reduced.text, /alpha: not supplied/)
  const restored = projectUses(current.value, methods, 0, { ...tight, windowTokens: 200000 })
  assert.deepEqual(restored.provided, ['zulu', 'alpha'])
  assert.ok(restored.text.indexOf('ZULU') < restored.text.indexOf('ALPHA'))
  const left = await append(current, end('alpha'))
  assert.deepEqual(projectUses(left, methods, 0, tight).provided, ['zulu'])
})

test('small exit receipts retain full remaining reference details for existing consumers', () => {
  const added = { ...select('review', 'extra'), action: 'add', useId: 'review' }
  const row = api.parseUseDocument({ revision: 3, workspace: 'W', changes: [select('review'), added, end('review')] })
  assert.deepEqual(api.useOperation(row, 'end-review').remaining, [added.use])
})

test('the v2 lifetime opening bound excludes the old prefix, and does not consume the last exit', () => {
  const changes = [select('legacy'), end('legacy')]
  const read = () => api.parseUseDocument({ schemaVersion: 2, legacyRevision: 2, workspace: 'W', revision: changes.length, changes })
  for (let index = 0; index < 8192; index++) {
    const id = `r-${index}`
    changes.push(select('review', id), end(id))
  }
  const history = read()
  assert.equal(api.project(history).active.size, 0)
  changes.push(select('review', 'extra'))
  assert.throws(read, /storage limit/)
})

test('wide budget admits eight references to a single large method but never skips authorization of a pending one', installed, async t => {
  const { admitUse, projectUses } = await import('../src/workflows/use-budget.ts')
  const { open } = await storage(t)
  const { store } = await open()
  const wide = { windowTokens: 96000, logRevision: 5, measurement: { totalTokens: 1500, logRevision: 5, nodes: [] },
    estimate: text => text.length }
  const body = 'BEGIN' + 'y'.repeat(68000) + 'END'
  const methods = new Map([['review', { ...origin, resources: '', content: body }]])
  for (let i = 0; i < 8; i++) {
    const proof = await store.read(key)
    const change = i === 0 ? select('review') : { ...select('review', `use-${i}`), action: 'add', useId: 'review' }
    assert.equal((await admitUse(proof, 'W', change, methods, 0, wide)).status, 'admitted')
  }
  const proof = await store.read(key)
  assert.equal(proof.value.revision, 8)
  assert.equal(projectUses(proof.value, methods, 0, wide).text.split(body).length, 2)
  const incomplete = new Map([['new', { ...origin, resources: '', content: 'extra' }]])
  assert.equal((await admitUse(proof, 'W', select('new'), incomplete, 0, wide)).status, 'unverified')
  assert.equal((await store.read(key)).value.revision, 8)
})

test('hot pages and rejected candidates on long history keep decisions current and isolate returned views', installed, async t => {
  const { admitUse } = await import('../src/workflows/use-budget.ts')
  const { open } = await storage(t)
  const { table, store } = await open()
  const changes = []
  for (let i = 0; i < 4000; i++) changes.push(select('review', 'r' + i), end('r' + i))
  changes.push(select('editor'))
  const row = api.parseUseDocument({ revision: changes.length, schemaVersion: 2, legacyRevision: 0, workspace: 'W', changes })
  await table.put(key, row)
  const proof = await store.read(key)
  const methods = new Map(['editor', 'new'].map(skill => [skill, { ...origin, resources: '', content: 'BODY' }]))
  const start = performance.now()
  for (let i = 0; i < 32; i++) {
    const page = api.usePage(proof.value, 'closed', 3996)
    assert.equal(page.uses[3].useId, 'r3999')
    page.uses.pop()
    const view = api.project(proof.value)
    view.active.clear()
    assert.equal(api.useOperation(proof.value, 'end-r3999').current, 'ended')
    const admission = await admitUse(proof, 'W', select('new'), methods, 8000, { windowTokens: 1 })
    assert.equal(admission.status, 'capacity')
  }
  t.diagnostic(`32 page + replay + capacity rejection cycles: ${Math.round(performance.now() - start)} ms`)
  assert.equal(api.project(proof.value).active.get('editor').skill, 'editor')
  assert.equal((await store.read(key)).value.revision, 8001)
  assert.equal((await admitUse(proof, 'W', select('new'), methods, 8000, {})).status, 'capacity')
  assert.equal((await store.read(key)).value.revision, 8001)
  const result = await admitUse(proof, 'W', select('new'), methods, 8000, { windowTokens: 96000, logRevision: 5,
    measurement: { totalTokens: 1500, logRevision: 5, nodes: [] }, estimate: text => text.length })
  assert.equal(result.status, 'admitted')
  assert.equal(api.usePage(result.value, 'active').uses.length, 2)
  await assert.rejects(admitUse(proof, 'W', select('stale'), methods, 8000, {}), { code: 'revision-conflict' })
})

const newer = { ...origin, source: 'c'.repeat(64) }
const move = (useId, from = origin, to = newer) => ({ useId, from, to })
const refresh = (moves, losses = []) => ({ action: 'refresh', moves, losses })

test('refresh changes active origins together but keeps opening receipts and closure versions after reopen', installed, async t => {
  const { open } = await storage(t)
  const { store, close } = await open()
  const first = select('alpha')
  first.use.required = ['alpha', 'beta']
  const second = { ...select('alpha', 'extra'), action: 'add', useId: 'alpha' }
  for (const change of [first, second, select('beta')]) await append(await store.read(key), change)
  const before = await store.read(key)
  const changed = await append(before, refresh([move('alpha'), move('extra')], [{ useId: 'beta', cause: 'source-unavailable' }]))
  assert.equal(api.project(before.value).refreshedAt, 0)
  assert.equal(api.project(changed).refreshedAt, 4)
  assert.equal(api.project(before.value).remainingMoves, 8192)
  assert.equal(api.project(changed).remainingMoves, 8190)
  assert.equal(changed.schemaVersion, 3)
  assert.equal(changed.v2Revision, 3)
  assert.equal(changed.legacyRevision, 0)
  assert.deepEqual(changed.changes.slice(0, 3), before.value.changes)
  assert.equal(api.project(changed).closed.get('beta').closedRevision, 4)
  assert.deepEqual(api.project(changed).required, ['alpha', 'beta'])
  await close()
  const cold = await open()
  const proof = await cold.store.read(key)
  const view = api.project(proof.value)
  assert.deepEqual(view.opening('alpha'), { operationId: 'open-alpha', openedRevision: 1, use: { ...first.use, ...newer } })
  assert.deepEqual(view.active.get('extra'), { ...second.use, ...newer })
  assert.deepEqual(api.usePage(proof.value, 'active').uses.map(use => use.source), [newer.source, newer.source])
  assert.deepEqual(api.useOperation(proof.value, 'open-alpha').use, first.use)
  assert.deepEqual(api.useOperation(proof.value, 'open-extra').use, second.use)
  const added = { ...select('alpha', 'third'), action: 'add', useId: 'extra' }
  await assert.rejects(append(proof, added), /not the same method/)
  await append(proof, { ...added, use: { ...added.use, ...newer } })
  await append(await cold.store.read(key), end('alpha'))
  const back = await append(await cold.store.read(key), refresh(['extra', 'third'].map(id => move(id, newer, origin))))
  assert.equal(back.v2Revision, 3)
  assert.equal(api.usePage(back, 'closed').uses[0].source, newer.source)
  assert.equal(api.useOperation(back, 'end-alpha').use.source, newer.source)
  assert.equal(api.useOperation(back, 'open-third').use.source, newer.source)
  assert.equal(api.project(back).active.get('third').source, origin.source)
})

test('refresh rejects split groups, duplicate IDs, stale starts and non-workflow changes without appending', installed, async t => {
  const { open } = await storage(t)
  const { store, table } = await open()
  await append(await store.read(key), select('alpha'))
  await append(await store.read(key), { ...select('alpha', 'extra'), action: 'add', useId: 'alpha' })
  const ordinary = select('local')
  ordinary.use.kind = 'ordinary'
  await append(await store.read(key), ordinary)
  await append(await store.read(key), select('gone'))
  const row = await append(await store.read(key), end('gone'))
  const proof = await store.read(key)
  const both = [move('alpha'), move('extra')]
  const loss = { useId: 'extra', cause: 'source-changed' }
  for (const change of [
    refresh([]), refresh([], [loss]), refresh([move('alpha')]), refresh([move('alpha')], [loss]),
    refresh(both, [loss]), refresh(both, [{ ...loss, useId: 'local', cause: 'unverified' }]),
    refresh([...both, move('alpha', newer, origin)]), refresh([...both, move('gone')]),
    refresh([...both, move('local', { ...origin, kind: 'ordinary' })]),
    ...[origin, { ...origin, version: 'd'.repeat(64) }, { ...newer, kind: 'ordinary' },
      { ...newer, source: 'invalid' }, { ...newer, content: 'body' }].map(to => refresh(both.map(item => ({ ...item, to })))),
    refresh([move('alpha', newer, origin), move('extra')]),
    refresh([move('alpha'), move('extra', origin, { ...newer, version: 'd'.repeat(64) })]),
  ]) {
    await assert.rejects(append(proof, change), { code: 'invalid-input' }, JSON.stringify(change))
    assert.deepEqual(table.get(key), row)
  }
})

test('refresh freezes the exact legacy and v2 prefixes, including a direct v1 upgrade', installed, async t => {
  const { open } = await storage(t)
  const { store, table } = await open()
  const legacy = { workspace: 'W', revision: 1, changes: [select('alpha')] }
  await table.put(key, api.parseUseDocument(legacy))
  const next = await append(await store.read(key), refresh([move('alpha')]))
  assert.equal(next.legacyRevision, 1)
  assert.equal(next.v2Revision, 1)
  const ended = await append(await store.read(key), end('alpha'))
  const v2 = { ...legacy, schemaVersion: 2, legacyRevision: 0 }
  for (const bad of [
    { ...v2, v2Revision: 0 }, { ...legacy, v2Revision: 1 },
    { ...next, legacyRevision: 0, v2Revision: 0 }, { ...ended, v2Revision: 2 },
    { ...next, v2Revision: 2 }, { ...v2, schemaVersion: 3, v2Revision: 0 },
    { ...v2, revision: 2, changes: next.changes }, { ...legacy, revision: 2, changes: next.changes },
    { ...next, revision: 3 }, { ...next, schemaVersion: 4 },
  ]) assert.throws(() => api.parseUseDocument(bad), { code: 'invalid-input' }, JSON.stringify(bad))
})

test('refresh has a separate lifetime move limit and leaves room for exits and revocation', installed, async t => {
  const { open } = await storage(t)
  const { store, table } = await open()
  const ids = Array.from({ length: 256 }, (_, i) => `s${i}`)
  const changes = ids.map(id => select(id))
  for (let i = 0; i < 32; i++) {
    changes.push(refresh(ids.map(id => i % 2 ? move(id, newer, origin) : move(id))))
  }
  const full = api.parseUseDocument({ workspace: 'W', schemaVersion: 3, legacyRevision: 0, v2Revision: 256,
    revision: changes.length, changes })
  await table.put(key, full)
  const saved = await store.read(key)
  assert.equal(api.project(saved.value).remainingMoves, 0)
  const losses = [{ useId: 's2', cause: 'access-revoked' }]
  await assert.rejects(append(saved, refresh([move('s0')], losses)), api.UseStorageLimit)
  assert.equal((await store.read(key)).value.revision, full.revision)
  // The bound is enforced even without preflight. Confirmed losses alone still fit the same CAS.
  const reduced = await append(saved, { action: 'invalidate', losses })
  assert.equal(api.project(reduced).active.get('s0').source, origin.source)
  await append(await store.read(key), end('s0'))
  await store.revoke(() => true)
  const retired = (await store.read(key)).value
  assert.equal(retired.revision, full.revision + 3)
  assert.equal(api.project(retired).closed.get('s2').cause, 'access-revoked')
  assert.equal(api.project(retired).closed.size, 256)
  assert.equal(api.project(retired).closed.get('s1').cause, 'skills-disabled')
})

test('refresh loses a stale CAS to end and resolves a lost acknowledgement only after reopening', installed, async t => {
  const { open } = await storage(t)
  const { store, table, close } = await open()
  await append(await store.read(key), select('alpha'))
  await append(await store.read(key), select('beta'))
  const stale = await store.read(key)
  await append(await store.read(key), end('beta'))
  await assert.rejects(append(stale, refresh([move('alpha'), move('beta')])), { code: 'revision-conflict' })
  const proof = await store.read(key)
  assert.equal(proof.value.schemaVersion, 2)
  assert.equal(api.project(proof.value).active.get('alpha').source, origin.source)
  const update = table.update.bind(table)
  table.update = async (...args) => { await update(...args); throw new Error('lost receipt') }
  const change = refresh([move('alpha')])
  await assert.rejects(append(proof, change), { code: 'storage-uncertain' })
  await assert.rejects(store.read(key), { code: 'storage-uncertain' })
  await close()
  const cold = await open()
  const saved = await cold.store.read(key)
  assert.equal(saved.value.revision, 4)
  assert.equal(api.project(saved.value).active.get('alpha').source, newer.source)
  assert.equal(api.project(saved.value).closed.get('beta').state, 'ended')
  await assert.rejects(append(saved, change), /invalid refresh start/)
  assert.equal((await cold.store.read(key)).value.revision, 4)
})

const v023 = process.env.DSH_WORKFLOWS_V023_ROOT
test('refresh upgrades a live 0.23.0 row and the old reader rejects v3 without altering it', {
  skip: (!host || !v023) && 'requires installed DSH and separate v0.23.0 package',
}, async t => {
  assert.equal(JSON.parse(await readFile(join(v023, 'package.json'), 'utf8')).version, '0.23.0')
  const previous = await import(pathToFileURL(join(v023, 'lib/workflows/use-storage.js')))
  const { open, state, backup } = await storage(t)
  const oldStore = await open(previous)
  const first = select('alpha')
  first.use.required = ['alpha']
  const original = await append(await oldStore.store.read(key), first)
  assert.equal(original.schemaVersion, 2)
  await oldStore.close()
  const upgrade = await open()
  const saved = await upgrade.store.read(key)
  assert.deepEqual(saved.value, original)
  const changed = await append(saved, refresh([move('alpha')]))
  assert.equal(changed.schemaVersion, 3)
  assert.equal(changed.v2Revision, original.revision)
  assert.deepEqual(changed.changes.slice(0, 1), original.changes)
  await upgrade.close()
  await cp(state, backup, { recursive: true })
  await assert.rejects(open(previous, backup), { code: 'invalid-record' })
  const cold = await open(api, backup)
  const row = (await cold.store.read(key)).value
  assert.deepEqual(row, changed)
  assert.equal(api.project(row).active.get('alpha').source, newer.source)
  assert.deepEqual(api.useOperation(row, 'open-alpha').use, first.use)
})
