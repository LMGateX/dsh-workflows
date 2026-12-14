import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { SourceCache } from '../lib/workflows/cache.js'
import { createWorkflowHost } from '../lib/workflows/host.js'
import { publicationIdentity } from '../lib/workflows/loader.js'
import { prepareEdits } from '../lib/workflows/prepare.js'
import { resolveProtection } from '../lib/workflows/protection.js'

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'workflow-prepare-test-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const scope = { root, workspaceId: 'w', sessionId: 's', running: true }
  const path = join(root, 'packs')
  const body = join(path, 'plan/SKILL.md')
  await mkdir(join(path, 'plan'), { recursive: true })
  await writeFile(body, 'Original')
  const sources = [{ id: 'a', name: 'A', path }, { id: 'alias', name: 'Alias', path: root, subdir: 'packs' },
    { id: 'b', name: 'B', path, hideCompanions: true }]
  const binding = { primary: 'a', extras: ['alias', 'b'], winners: {} }
  const doc = { revision: 5, settingsRevision: 3, library: { sources, fallback: binding }, workspaces: {},
    sessions: { s: { workspaceId: 'w', binding } } }
  const guards = new Map(), ready = [], writes = []
  const read = async () => doc
  const host = createWorkflowHost(async () => ({ read }), async () => scope, new AbortController().signal,
    undefined, undefined, async key => ({
      read: async () => guards.get(key),
      compareAndSwap: async (revision, next) => {
        if ((guards.get(key)?.revision ?? 0) !== revision) return false
        guards.set(key, next)
        writes.push(key)
        return true
      },
    }))
  const prepare = (target = 'packs', latest = read) => prepareEdits(host, scope, target, new Map(), latest,
    (plan, edits) => ready.push({ plan, edits }))
  const [a, , b] = sources.map(source => publicationIdentity(source, root).key)
  return { host, prepare, scope, sources, doc, guards, writes, ready, body, a, b }
}

test('prepare does not bind, publish or create an edit for uncovered or ambiguous scopes', async t => {
  const { prepare, doc, ready, writes } = await fixture(t)
  delete doc.sessions.s
  assert.deepEqual(await prepare('draft'), { state: 'ready', protection: 'not_required' })
  assert.deepEqual(ready, [{ plan: { protection: 'not_required' }, edits: [] }])
  assert.equal((await prepare('packs')).protection, 'restricted')
  assert.equal((await prepare('../unsafe')).state, 'blocked')
  assert.equal((await prepare('draft', async () => ({ ...doc, revision: ++doc.revision }))).state, 'blocked')
  assert.deepEqual(doc.sessions, {})
  assert.equal(ready.length, 1)
  assert.deepEqual(writes, [])
})

test('prepare requests directory scope while resolve can still diagnose an existing file', async t => {
  const { prepare, doc, scope, writes } = await fixture(t)
  const file = 'packs/plan/SKILL.md'
  assert.equal((await prepare(file)).state, 'blocked')
  assert.equal((await resolveProtection(doc, scope, file)).protection, 'required')
  assert.deepEqual(writes, [])
  assert.equal((await prepare('packs/future.v2')).state, 'ready')
})

test('prepare deduplicates aliases, preserves an existing begin and freezes only missing baselines', async t => {
  const { host, prepare, scope, sources, guards, writes, ready, body, a, b } = await fixture(t)
  const cache = new SourceCache(() => {})
  t.after(() => cache.close())
  const owner = JSON.stringify(['w', 's'])
  await cache.operate(sources[0], scope.root, host, 3, 'begin', owner)
  const original = guards.get(a)
  writes.length = 0
  const result = await prepare('packs/new')
  assert.equal(result.state, 'ready')
  assert.deepEqual([result.created, result.resumed], [1, 1])
  assert.deepEqual(result.edits, [[a, 'a'], [b, 'b']].map(([key, sourceId]) => ({ sourceId,
    editId: guards.get(key).edit.id, baseRevision: original.active })))
  assert.equal(guards.get(a), original)
  assert.deepEqual(writes, [b])
  assert.deepEqual(ready[0].plan.targets.map(row => row.key), [a, b])
  assert.deepEqual(ready[0].edits, result.edits)
  await writeFile(body, 'Unapproved draft')
  assert.deepEqual(await prepare('.'), { ...result, created: 0, resumed: 2 })
  assert.deepEqual(writes, [b])
  await cache.operate(sources[2], scope.root, host, 3, 'status', owner)
  assert.equal(cache.status(sources[2], scope.root, owner, true).editId, result.edits[1].editId)
  assert.equal(cache.status(sources[2], scope.root, owner, true).revision, original.active)
})

test('later foreign edit blocks the entire scope before CAS and never leaks its ID', async t => {
  const { prepare, guards, b, writes, ready } = await fixture(t)
  const active = '1'.repeat(64)
  guards.set(b, { key: b, revision: 1, manual: false, held: true, active,
    edit: { id: 'secret-id', owner: '2'.repeat(64), baseRevision: active, startedAt: 123 } })
  const result = await prepare()
  assert.equal(result.state, 'blocked')
  assert.equal(result.reason, 'occupied')
  assert.doesNotMatch(JSON.stringify(result), /secret-id|222222/)
  assert.deepEqual(writes, [])
  assert.deepEqual(ready, [])
})

test('a real second-source CAS conflict preserves the first edit; retry resumes it', async t => {
  const { prepare, host, guards, writes, ready, a, b } = await fixture(t)
  const protect = host.protect
  host.protect = async (guard, revision) => {
    assert.equal(revision, 3)
    if (guard.key === b) guards.set(b, { key: b, revision: 1, held: false, manual: false, active: null })
    return protect(guard, revision)
  }
  const partial = await prepare()
  assert.equal(partial.state, 'blocked')
  assert.equal(partial.created, 1)
  assert.deepEqual(writes, [a])
  assert.deepEqual(ready, [])
  const first = guards.get(a)
  host.protect = protect
  const retry = await prepare()
  assert.deepEqual([retry.created, retry.resumed], [1, 1])
  assert.equal(retry.edits[0].editId, first.edit.id)
  assert.deepEqual(writes, [a, b])
})

test('takeover during the last CAS prevents returning stale IDs or recording coverage', async t => {
  const { prepare, host, guards, ready, a, b } = await fixture(t)
  const protect = host.protect
  host.protect = async (...args) => {
    const result = await protect(...args)
    if (result.key === b) {
      const first = guards.get(a)
      guards.set(a, { ...first, revision: first.revision + 1, edit: { ...first.edit, owner: '3'.repeat(64), id: 'new' } })
    }
    return result
  }
  const result = await prepare()
  assert.equal(result.state, 'blocked')
  assert.equal(result.created, 2)
  assert.equal(result.edits, undefined)
  assert.deepEqual(ready, [])
})

test('a pin-only revision change fences the next write despite matching settings revision', async t => {
  const { prepare, host, doc, writes, ready, a } = await fixture(t)
  const protect = host.protect
  host.protect = async (...args) => {
    const first = await protect(...args)
    doc.revision++
    return first
  }
  const result = await prepare()
  assert.equal(result.state, 'blocked')
  assert.equal(result.created, 1)
  assert.deepEqual(writes, [a])
  assert.deepEqual(ready, [])
})

test('legacy digest-only protection upgrades only matching content and preserves manual mode', async t => {
  const { prepare, guards, writes, a } = await fixture(t)
  await prepare()
  const { active, revision } = guards.get(a)
  guards.set(a, { key: a, revision: revision + 1, held: true, manual: true, active })
  writes.length = 0
  const result = await prepare()
  assert.equal(result.state, 'ready')
  assert.equal(result.edits[0].baseRevision, active)
  assert.equal(guards.get(a).manual, true)
  assert.ok(guards.get(a).payload)
  assert.deepEqual(writes, [a])
})

test('manual without baseline, corrupt payload and mismatched legacy digest cannot promote a working copy', async t => {
  const { prepare, guards, writes, a } = await fixture(t)
  const active = '1'.repeat(64)
  for (const data of [{ active: null, manual: true }, { active, payload: 'AAAA', stamp: 'stamp' }, { active }]) {
    guards.set(a, { key: a, revision: 1, manual: false, held: false, ...data })
    assert.equal((await prepare()).state, 'blocked')
  }
  assert.deepEqual(writes, [])
})

test('budget includes all receipt fields and UTF-8 bytes before starting any edit', async t => {
  const { prepare, sources, doc, writes } = await fixture(t)
  for (let i = 0; i < 12; i++) {
    const id = '源'.repeat(200) + i
    sources.push({ ...sources[0], id, branch: 'branch-' + i })
    doc.library.fallback.extras.push(id)
  }
  const result = await prepare()
  assert.equal(result.reason, 'too_large')
  assert.ok(Buffer.byteLength(JSON.stringify(result)) < 8192)
  assert.deepEqual(writes, [])
})
