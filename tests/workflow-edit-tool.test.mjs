import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mountedEditor } from './fixtures/workflow-editor.mjs'

import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SourceCache } from '../lib/workflows/cache.js'
import { parseWorkflowRequest } from '../lib/workflows/contract.js'
import { createWorkflowHost } from '../lib/workflows/host.js'
import { WorkflowManager } from '../lib/workflows/manager.js'
import { prepareEdits } from '../lib/workflows/prepare.js'

test('remounted host restores the exact transaction and snapshot without reading a missing working tree', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'workflow-remount-'))
  const live = join(folder, 'live')
  t.after(() => rm(folder, { recursive: true, force: true }))
  await mkdir(join(live, 'plan'), { recursive: true })
  await writeFile(join(live, 'plan', 'SKILL.md'), 'Original')
  const mount = async seedUnits => {
    const fixture = await mountedEditor(t, { workspacePath: folder, seedUnits })
    const { manager } = fixture
    return { manager, fixture, invoke: async (operation, fields = {}) => {
      const result = await fixture.execute('workflows_edit', { operation, sourceId: 'local', ...fields })
      assert.notEqual(result.isError, true, JSON.stringify(result.content))
      return result.value
    } }
  }
  const first = await mount()
  const host = first.fixture.mounted.workflows
  const current = { ...binding('local'), local: { id:'inline', name:'Inline', path:live } }
  await host.save('W', { library, binding:current }, 1); await host.bind('root', current, 'W')
  const started = await first.invoke('begin')
  await host.setAuthoring('W', false, 2)
  const saved = first.fixture.snapshotUnits()
  await first.manager.close()
  await rm(live, { recursive:true })
  const next = await mount(saved)
  assert.ok(next.fixture.ctx.tools.get('workflows_edit', next.fixture.root))
  assert.equal(next.fixture.ctx.tools.get('workflows_edit', next.fixture.child), undefined)
  assert.equal((await next.fixture.execute('workflows_edit', { operation: 'prepare', path: 'unrelated' })).isError, true)
  const prepared = await next.fixture.execute('workflows_edit', { operation: 'prepare', path: 'live' })
  assert.deepEqual(prepared.value, { state: 'ready', protection: 'required', created: 0, resumed: 1,
    edits: [{ sourceId: 'local', editId: started.editId, baseRevision: started.revision }] })
  const resumed = await next.invoke('status')
  assert.equal(resumed.editId, started.editId); assert.equal(resumed.revision, started.revision)
  const provider = next.manager.provider(async () => next.fixture.mounted.workflows)
  const scope = next.fixture.root
  const [candidate] = await provider.list({ scope })
  assert.equal((await provider.get(candidate, { scope })).content, 'Original')
  assert.equal((await next.invoke('cancel', { editId: started.editId })).state, 'held')
  assert.equal((await next.invoke('status')).state, 'held')
  assert.equal(next.fixture.ctx.tools.get('workflows_edit', next.fixture.root), undefined)
})

test('owner tool and real manager publish only after a completed edit', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'workflow-edit-'))
  t.after(() => rm(folder, { recursive: true, force: true }))
  const f = await mountedEditor(t, { workspacePath: folder })
  const host = f.mounted.workflows
  const current = { ...binding('local'), local: { id: 'inline', name: 'Inline', path: folder } }
  await mkdir(join(folder, 'plan'))
  const file = join(folder, 'plan', 'SKILL.md')
  await writeFile(file, 'first')
  await host.save('W', { library, binding: current }, 1)
  await host.bind('root', current, 'W')
  const invoke = async (operation, args = {}) => {
    const result = await f.execute('workflows_edit', { operation, sourceId: 'local', ...args })
    assert.notEqual(result.isError, true, JSON.stringify(result.content))
    return result.value
  }
  const { editId, revision, startedAt, baseRevision } = await invoke('begin')
  assert.ok(editId && revision)
  assert.equal(baseRevision, revision)
  assert.ok(Number.isSafeInteger(startedAt))
  for (const operation of ['status', 'begin']) {
    const recovered = await invoke(operation)
    assert.equal(recovered.editId, editId)
    assert.equal(recovered.startedAt, startedAt)
    assert.equal(recovered.baseRevision, revision)
    assert.ok(!('expiresAt' in recovered))
  }
  await writeFile(file, 'new')
  const draft = await invoke('preview')
  assert.equal(draft.revision, revision)
  assert.notEqual(draft.preview.revision, revision)
  const applied = await invoke('finish', { editId })
  assert.equal(applied.revision, draft.preview.revision)
  assert.equal(applied.state, 'active')
  const verified = await invoke('status')
  assert.equal(verified.revision, applied.revision)
  assert.equal(verified.editId, undefined)
  const next = await invoke('begin')
  assert.notEqual(next.editId, editId)
  assert.equal((await f.execute('workflows_edit', { operation: 'finish', sourceId: 'local', editId })).isError, true)
  await invoke('cancel', { editId: next.editId })
  const cancelled = await invoke('status')
  assert.equal(cancelled.state, 'held')
  assert.equal(cancelled.editId, undefined)
  await host.setAuthoring('W', false, 2)
  assert.equal(f.ctx.tools.get('workflows_edit', f.root), undefined)
})

const binding = primary => ({ primary, extras: [], winners: {} })
const library = { sources: ['blue', 'red'].map(id => ({ id, name: id, path: '/' + id })), fallback: binding('blue') }

test('workflows_edit dispatches only bound source operations and projects bounded results', async t => {
  const calls = []
  const f = await mountedEditor(t, { async onWorkflows(_host, scope, request) {
    calls.push({ session: scope.sessionId, request })
    return { publications: { blue: { state: 'editing', mode: 'auto', editId: 'token', startedAt: 123, baseRevision: 'x'.repeat(50000),
      takeoverToken: 'ui-only', expiresAt: 321, error: 'x'.repeat(50000) } },
      library, preview: { id: 'blue', revision: 'hash', skills: Array(1024).fill({ name: 'a'.repeat(500), description: 'private' }) } }
  } })
  const invoke = (operation, args = {}, agent = f.root) => f.execute('workflows_edit', { operation, ...args }, agent)
  const host = f.mounted.workflows
  await host.save('W', { library, binding: null }, 1)
  const blue = { sourceId: 'blue' }
  assert.equal((await invoke('begin', blue)).isError, true)
  await host.bind('root', binding('blue'), 'W')
  assert.deepEqual((await invoke('status')).value, { sourceIds: ['blue'], total: 1 })
  assert.equal(f.ctx.tools.get('workflows_edit', f.child), undefined)
  assert.equal(f.ctx.tools.get('workflows_edit', { ...f.root }), undefined)
  for (const operation of ['apply', 'hold', 'manual', 'auto', 'finish', 'cancel', 'read', 'takeover'])
    assert.equal((await invoke(operation, blue)).isError, true)
  for (const args of [{ sourceId: 'red' }, { sourceId: 'matt' }, { ...blue, path: '/other' }, { ...blue, sessionId: 'child' }, { ...blue, editId: 'extra' }, { ...blue, takeoverToken: 'ui-only' }])
    assert.equal((await invoke('begin', args)).isError, true)
  assert.equal(calls.length, 0)
  for (const operation of ['status', 'begin', 'preview', 'finish', 'cancel']) {
    const args = ['finish', 'cancel'].includes(operation) ? { ...blue, editId: 'token' } : blue
    const result = await invoke(operation, args)
    assert.notEqual(result.isError, true, JSON.stringify(result.content))
    assert.deepEqual(calls.at(-1), { session: 'root', request: { action: 'publication', workspaceId: 'W', sessionId: 'root', fromAgent: true, operation, ...args } })
    assert.equal(result.value.editId, 'token')
    assert.equal(result.value.startedAt, 123)
    assert.equal(result.value.baseRevision.length, 128)
    assert.ok(Buffer.byteLength(JSON.stringify(result.value)) < 8192)
    assert.doesNotMatch(JSON.stringify(result), /private|[/]blue|takeoverToken|ui-only|expiresAt/)
    assert.equal(result.value.preview?.count, operation === 'preview' ? 1024 : undefined)
  }
  await host.save('W', { library, binding: binding('red') }, 2)
  for (const sourceId of ['blue', 'red']) assert.equal((await invoke('begin', { sourceId })).isError, true)
  assert.equal(calls.length, 5)
})

test('workflows_edit does not treat a replaced inline directory as the pinned local source', async t => {
  let calls = 0
  const f = await mountedEditor(t, { async onWorkflows() { calls++ } })
  const host = f.mounted.workflows
  const local = path => ({ ...binding('local'), local: { id: 'inline', name: 'Inline', path } })
  await host.save('W', { library, binding: local('/before') }, 1)
  await host.bind('root', local('/before'), 'W')
  const list = async () => (await f.execute('workflows_edit', { operation: 'status' })).value.sourceIds
  assert.deepEqual(await list(), ['local'])
  await host.save('W', { library, binding: local('/after') }, 2)
  assert.deepEqual(await list(), [])
  assert.equal((await f.execute('workflows_edit', { operation: 'begin', sourceId: 'local' })).isError, true)
  assert.equal(calls, 0)
})

test('authoring checks unbound files without creating a pin, then follows actual publication scope', async t => {
  const workspacePath = await mkdtemp(join(tmpdir(), 'workflow-author-'))
  t.after(() => rm(workspacePath, { recursive: true, force: true }))
  const f = await mountedEditor(t, { workspacePath, async onWorkflows() { assert.fail('unexpected publication') } })
  const invoke = (operation, args = {}) => f.execute('workflows_edit', { operation, ...args })
  const resolve = async path => (await invoke('resolve', { path })).value
  const folder = join(workspacePath, 'draft')
  await mkdir(join(folder, 'plan'), { recursive: true })
  await writeFile(join(folder, 'plan', 'SKILL.md'), 'Private body')
  const host = f.mounted.workflows
  const before = await host.read('W')
  const originalPin = await host.session('root', 'W')
  assert.deepEqual(await resolve('draft/new'), { protection: 'not_required' })
  const checked = await invoke('validate', { path: 'draft' })
  assert.equal(checked.value?.valid, true, JSON.stringify(checked.content))
  assert.equal(checked.value.skillCount, 1)
  assert.doesNotMatch(JSON.stringify(checked), /Private body|workflow-author-/)
  assert.deepEqual(await host.read('W'), before)
  assert.deepEqual(await host.session('root', 'W'), originalPin)
  for (const op of ['resolve', 'validate']) {
    for (const args of [{}, { path: '../other' }, { path: folder }, { path: '.', editId: 'a' }, { path: '.', sourceId: 'local' }])
      assert.equal((await invoke(op, args)).isError, true)
  }
  const local = { ...binding('local'), local: { id: 'inline', name: 'Draft', path: 'draft' } }
  await host.save('W', { library: before.library, binding: local }, before.revision)
  assert.deepEqual(await resolve('draft/new'), { protection: 'restricted' })
  await host.bind('root', local, 'W')
  assert.deepEqual(await resolve('draft/new'), { protection: 'required', sourceIds: ['local'] })
  assert.deepEqual(await resolve('draft-other'), { protection: 'not_required' })
  await host.save('W', { library: before.library, binding: null }, before.revision + 1)
  assert.deepEqual(await resolve('draft/new'), { protection: 'restricted' })
  await host.bind('root', before.library.fallback, 'W')
  assert.deepEqual(await resolve('draft/new'), { protection: 'not_required' })
})

async function editableAuthor(t) {
  const root = await mkdtemp(join(tmpdir(), 'workflow-author-edit-'))
  const manager = new WorkflowManager('stable', () => {}, () => {})
  t.after(async () => { await manager.close(); await rm(root, { recursive: true, force: true }) })
  const scope = { workspaceId: 'W', sessionId: 'author', root, running: true, authoringSession: true, agent: { id: 'author' } }
  const signal = new AbortController().signal
  const rows = new Map()
  const store = async key => ({
    read: async () => rows.get(key),
    async compareAndSwap(revision, value) {
      if ((rows.get(key)?.revision ?? 0) !== revision) return false
      rows.set(key, value)
      return true
    },
  })
  const host = createWorkflowHost(() => store('settings'), async () => scope, signal, undefined, undefined, store)
  const read = async () => rows.get('settings')
  const file = join(root, 'draft/plan/SKILL.md')
  await mkdir(join(root, 'draft/plan'), { recursive: true })
  await writeFile(file, 'Old')
  const source = { id: 'target', name: 'Target', path: join(root, 'draft') }
  const sibling = { id: 'other', name: 'Other', path: join(root, 'other') }
  const fallback = { ...binding('target'), extras: [sibling.id] }
  await host.save('W', { library: { sources: [source, sibling], fallback }, binding: null }, 0)
  const prepare = () => prepareEdits(host, scope, 'draft', new Map(), read)
  const send = (operation, fields = {}) => manager.request(host, scope, { action: 'publication', workspaceId: 'W',
    sessionId: scope.sessionId, fromAgent: true, sourceId: source.id, operation, ...fields }, signal)
  return { host, scope, source, manager, read, signal, prepare, send, file }
}

test('an unpinned author can prepare and publish only current workspace sources, never bypassing other consumers', async t => {
  const { host, source, prepare, send, file } = await editableAuthor(t)
  const prepared = await prepare()
  assert.equal(prepared.state, 'ready')
  assert.equal(prepared.protection, 'required')
  const [{ editId, baseRevision }] = prepared.edits
  const guard = t.mock.method(host, 'guard')
  await writeFile(file, 'New')
  const draft = await send('preview')
  assert.deepEqual(Object.keys(draft.publications), [source.id])
  assert.deepEqual(draft.skills, [])
  assert.deepEqual(draft.sources, [])
  assert.notEqual(draft.preview.revision, baseRevision)
  await assert.rejects(send('finish', { editId: 'stale' }))
  await assert.rejects(send('takeover'))
  assert.equal((await send('finish', { editId })).publications.target.revision, draft.preview.revision)
  assert.equal((await send('status')).publications.target.state, 'active')
  assert.equal(new Set(guard.mock.calls.map(call => call.arguments[0])).size, 1)
  assert.equal(await host.session('author', 'W'), undefined)
  const foreign = { ...binding('local'), local: { ...source, hideCompanions: true } }
  await host.bind('foreign', foreign, 'B')
  assert.equal((await prepare()).protection, 'restricted')
  await host.save('W', { library: (await host.read('W')).library, binding: binding('other') }, 1)
  await assert.rejects(send('begin'))
  assert.equal((await prepare()).protection, 'restricted')
  assert.equal(await host.session('author', 'W'), undefined)
})

test('authoring settings expose only a guard: explicit takeover rotates the edit and prepare resumes it without a pin', async t => {
  const { host, scope, source, manager, read, signal, prepare, send, file } = await editableAuthor(t)
  const other = { ...scope, sessionId: 'previous', agent: { id: 'previous' }, authoringSession: false }
  await host.bind(other.sessionId, binding(source.id), 'W')
  const previous = await prepareEdits(host, other, 'draft', new Map(), read)
  assert.equal(previous.state, 'ready')
  const [{ editId, baseRevision }] = previous.edits
  await writeFile(file, 'Unpublished working copy')
  assert.equal((await prepare()).reason, 'occupied')
  const selected = { workspaceId: 'W', sessionId: scope.sessionId }
  const settings = fields => manager.request(host, scope, parseWorkflowRequest({ ...selected, ...fields }), signal)
  const takeover = (takeoverToken, revision) => settings({ action: 'publication', operation: 'takeover',
    sourceId: source.id, takeoverToken, revision })
  const catalog = ['read', 'preview', 'operate'].map(key => t.mock.method(SourceCache.prototype, key))
  const view = await settings({ action: 'read' })
  const { takeoverToken, ...metadata } = view.publications.target
  assert.deepEqual(Object.keys(view.publications), [source.id])
  assert.ok(Number.isSafeInteger(metadata.startedAt))
  assert.deepEqual(metadata, { mode: 'auto', state: 'editing', revision: baseRevision, baseRevision,
    startedAt: view.publications.target.startedAt })
  assert.ok(takeoverToken && takeoverToken !== editId)
  assert.deepEqual((await settings({ action: 'refresh' })).publications, view.publications)
  assert.deepEqual(view.effective, binding(null))
  assert.deepEqual(view.sources, [])
  assert.deepEqual(view.skills, [])
  assert.deepEqual(view.errors, [])
  assert.doesNotMatch(JSON.stringify(view), /Unpublished working copy|payload/)
  const child = { ...scope, agent: { id: 'child' } }
  const childRequest = { ...selected, sessionId: child.agent.id, action: 'read' }
  assert.deepEqual(Object.keys((await manager.request(host, child, childRequest, signal)).publications), [])
  const modelRead = { ...selected, action: 'read', fromAgent: true }
  assert.deepEqual(Object.keys((await manager.request(host, scope, modelRead, signal)).publications), [])
  await assert.rejects(manager.request(host, child, { ...childRequest, action: 'publication', operation: 'takeover',
    sourceId: source.id, takeoverToken, revision: view.revision }, signal))
  for (const operation of ['status', 'begin', 'finish', 'cancel', 'preview', 'hold']) {
    const change = { ...childRequest, action: 'publication', operation, sourceId: source.id, revision: view.revision }
    await assert.rejects(manager.request(host, child, change, signal), /authoring owner/)
    await assert.rejects(manager.request(host, { ...scope, agent: undefined }, change, signal), /authoring owner/)
  }
  await assert.rejects(send('takeover', { takeoverToken }))
  await assert.rejects(takeover('stale', view.revision), /changed/)
  await assert.rejects(takeover(takeoverToken, view.revision - 1), /Reload/)
  assert.equal((await prepare()).reason, 'occupied')
  const taken = (await takeover(takeoverToken, view.revision)).publications.target
  assert.ok(taken.editId && taken.editId !== editId)
  assert.equal(taken.takeoverToken, undefined)
  assert.equal(taken.baseRevision, baseRevision)
  await assert.rejects(takeover(takeoverToken, view.revision), /changed/)
  assert.deepEqual((await settings({ action: 'read' })).publications.target, taken)
  assert.deepEqual(catalog.map(call => call.mock.callCount()), [0, 0, 0])
  assert.equal((await prepareEdits(host, other, 'draft', new Map(), read)).reason, 'occupied')
  assert.deepEqual(await prepare(), { state: 'ready', protection: 'required', created: 0, resumed: 1,
    edits: [{ sourceId: source.id, editId: taken.editId, baseRevision }] })
  assert.equal(await host.session(scope.sessionId, 'W'), undefined)
  assert.deepEqual(await host.session(other.sessionId, 'W'), binding(source.id))
})
