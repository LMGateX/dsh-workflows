import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MemoryVersionedStorage } from '../lib/controls/versioned-storage.js'
import { createWorkflowHost, parsePublication, parseWorkflowDocument } from '../lib/workflows/host.js'
import { parseWorkflowRequest } from '../lib/workflows/contract.js'
import { WorkflowManager } from '../lib/workflows/manager.js'
import { publicationIdentity } from '../lib/workflows/loader.js'
import { normalizeNewSources } from '../lib/workflows/subscriptions.js'

test('new library and inline sources default to filter; preserve explicit and missing historical policies', () => {
  const old = { name: 'Team', path: '/one', id: 'old' }
  const enabled = { ...old, id: 'hidden', hideCompanions: true }
  const fallback = { primary: 'matt', extras: [], winners: {} }
  const initial = { revision: 0, library: { sources: [old, enabled], fallback }, binding: null }
  const sources = [old, { ...old, id: 'hidden' }, { ...old, id: 'fresh' }, { ...old, id: 'keep', hideCompanions: false }]
  const binding = { ...fallback, primary: 'local', local: { ...old, id: 'local' } }
  const result = normalizeNewSources(initial, { library: { fallback, sources }, binding })
  assert.deepEqual(result.library.sources.map(s => s.hideCompanions), [undefined, true, true, false])
  assert.equal(result.binding.local.hideCompanions, true)
  const legacy = { ...initial, binding }
  assert.deepEqual(normalizeNewSources(legacy, { binding, library: legacy.library }).binding, binding)
})

test('family command rejects malformed, cross-scope and incomplete requests', () => {
  const valid = { workspaceId: 'W', action: 'companions', revision: 0, sourceId: 'one', hideCompanions: false }
  assert.deepEqual(parseWorkflowRequest(valid), valid)
  for (const patch of [{ revision: undefined }, { sourceId: '' }, { hideCompanions: 1 }, { hideCompanions: undefined },
    { scope: 'library' }, { settings: {} }, { action: 'read' }, { action: 'publication', operation: 'auto' }]) {
    assert.throws(() => parseWorkflowRequest({ ...valid, ...patch }))
  }
})

test('mixed disk family: explicit all-version validation, publication protection and policy inheritance', async t => {
  const root = await mkdtemp(join(tmpdir(), 'companion-family-'))
  const manager = new WorkflowManager('stable', () => {}, () => {})
  t.after(async () => { await manager.close(); await rm(root, { recursive: true, force: true }) })
  const source = { path: join(root, 'releases'), name: 'Team', id: 'parent' }
  const old = { ...source, versioned: true, id: 'one', subdir: 'v1.0.0', hideCompanions: true }
  const current = { ...source, versioned: true, id: 'two', subdir: 'v2.0.0' }
  const dir = version => join(source.path, version, 'skills', 'plan')
  for (const version of ['v1.0.0', 'v2.0.0', 'v3.0.0']) {
    await mkdir(dir(version), { recursive: true })
    await writeFile(join(dir(version), 'SKILL.md'), 'Original')
    await writeFile(join(dir(version), 'SKILL.zh-CN.md'), '译稿')
  }
  const fallback = { primary: current.id, extras: [], winners: {} }
  const store = new MemoryVersionedStorage(parseWorkflowDocument, { revision: 1, settingsRevision: 1,
    library: { sources: [old, current], fallback }, workspaces: {}, sessions: {} })
  const publications = new Map()
  const signal = new AbortController().signal
  const scope = { workspaceId: 'W', root, running: false }
  const host = createWorkflowHost(async () => store, async () => scope, signal, undefined, undefined, async key => {
    if (!publications.has(key)) publications.set(key, new MemoryVersionedStorage(parsePublication))
    return publications.get(key)
  })
  const request = fields => manager.request(host, scope, parseWorkflowRequest({ workspaceId: 'W', ...fields }), signal)
  const apply = { action: 'companions', sourceId: old.id, hideCompanions: true, revision: 1 }
  await assert.rejects(request({ action: 'inspect', source }), /unify/)
  const key = publicationIdentity(current, root).key
  const guard = await host.protect({ ...await host.guard(key), held: true })
  await assert.rejects(request(apply), /CompanionPolicy:hold:v2.0.0/)
  await host.protect({ ...guard, held: false })
  const entry = join(dir(current.subdir), 'SKILL.md')
  await writeFile(entry, '[translation](SKILL.zh-CN.md)')
  await assert.rejects(request(apply), /CompanionPolicy:invalid:v2.0.0/)
  assert.deepEqual((await host.read('W')).library.sources, [old, current])
  await writeFile(entry, 'Original')
  // v0.12.0 rejected the whole change because the already-filtered release was manual.
  const oldKey = publicationIdentity(old, root).key
  const previous = await host.protect({ ...await host.guard(oldKey), manual: true })
  const guardRead = host.guard
  host.guard = key => {
    assert.notEqual(key, oldKey, 'do not even query protection of an unaffected release')
    return guardRead(key)
  }
  const saved = await request(apply)
  host.guard = guardRead
  assert.deepEqual(await host.guard(oldKey), previous)
  await host.protect({ ...previous, manual: false })
  assert.equal(saved.revision, 2)
  assert.deepEqual(saved.sources[0].companions, { paired: 1, excluded: 1 })
  assert.equal(await readFile(join(dir(current.subdir), 'SKILL.zh-CN.md'), 'utf8'), '译稿')
  await assert.rejects(request(apply), /CompanionPolicy:stale:/)
  const { inspection } = await request({ action: 'inspect', source: { ...source, hideCompanions: false } })
  assert(inspection.releases.every(s => s.hideCompanions))
  const expanded = await request({ action: 'subscribe', source, inspection, revision: 2 })
  assert.equal(expanded.library.sources.length, 3)
  assert(expanded.library.sources.every(s => s.hideCompanions))
  const retained = await request({ ...apply, revision: 3, hideCompanions: false })
  assert.deepEqual(retained.sources[0].companions, { paired: 1, excluded: 0 })
  assert(retained.library.sources.every(s => s.hideCompanions === false))
})
test('manual release keeps its mode, excludes only published companions and never reimports dirty bytes', async t => {
  const root = await mkdtemp(join(tmpdir(), 'manual-companions-'))
  const manager = new WorkflowManager('stable', () => {}, () => {})
  t.after(async () => { await manager.close(); await rm(root, { recursive: true, force: true }) })
  const source = { id: 'one', name: 'Team', path: root, versioned: true, subdir: 'v0.1.2' }
  const hidden = { ...source, hideCompanions: true }
  const dir = join(root, source.subdir, 'skills', 'plan')
  await mkdir(dir, { recursive: true })
  const entry = join(dir, 'SKILL.md'), translation = join(dir, 'SKILL.zh-CN.md')
  await writeFile(entry, 'Published')
  await writeFile(translation, '译稿')
  const fallback = { primary: source.id, extras: [], winners: {} }
  const store = new MemoryVersionedStorage(parseWorkflowDocument, { revision: 1, settingsRevision: 1,
    library: { sources: [source], fallback }, workspaces: {}, sessions: {} })
  const publications = new Map()
  const signal = new AbortController().signal
  const scope = { workspaceId: 'W', root, running: false }
  const host = createWorkflowHost(async () => store, async () => scope, signal, undefined, undefined, async key => {
    if (!publications.has(key)) publications.set(key, new MemoryVersionedStorage(parsePublication))
    return publications.get(key)
  })
  const request = fields => manager.request(host, scope, parseWorkflowRequest({ workspaceId: 'W', ...fields }), signal)
  const key = publicationIdentity(source, root).key, target = publicationIdentity(hidden, root).key
  await request({ action: 'read' })
  await request({ action: 'publication', operation: 'manual', sourceId: source.id, revision: 1 })
  const published = await host.guard(key)
  assert.ok(published.manual && published.payload)
  const apply = { action: 'companions', sourceId: source.id, revision: 1, hideCompanions: true }
  await writeFile(entry, 'Unpublished')
  await assert.rejects(request(apply), /CompanionPolicy:pending:v0.1.2/)
  assert.equal((await host.guard(target)).active, null)
  await writeFile(entry, 'Published')
  const held = await host.protect({ ...await host.guard(target), held: true })
  await assert.rejects(request(apply), /CompanionPolicy:hold:v0.1.2/)
  const edit = { owner: 'a'.repeat(64), id: 'edit', startedAt: 1, baseRevision: null }
  const editing = await host.protect({ ...held, edit })
  await assert.rejects(request(apply), /CompanionPolicy:edit:v0.1.2/)
  await host.protect({ ...held, revision: editing.revision, held: false })
  const switched = await request(apply)
  assert.equal(switched.publications.one.mode, 'manual')
  assert.deepEqual(switched.sources[0].companions, { paired: 1, excluded: 1 })
  assert.deepEqual(await host.guard(key), published)
  const pinned = await host.guard(target)
  assert.ok(pinned.manual && pinned.payload)
  const restore = { ...apply, revision: 2, hideCompanions: false }
  await writeFile(translation, '未发布')
  await assert.rejects(request(restore), /CompanionPolicy:restore:v0.1.2/)
  assert.deepEqual(await host.guard(target), pinned)
  await writeFile(translation, '译稿')
  const restored = await request(restore)
  assert.equal(restored.publications.one.mode, 'manual')
  assert.deepEqual(restored.sources[0].companions, { paired: 1, excluded: 0 })
  assert.deepEqual(await host.guard(key), published)
  assert.equal((await request({ ...restore, revision: 3 })).revision, 3)
})
