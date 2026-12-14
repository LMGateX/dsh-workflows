import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mountedFixture } from './fixtures/runtime-host.mjs'

import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { WorkflowManager } from '../lib/workflows/manager.js'

test('owner tool and real manager publish only after a completed edit', async t => {
  const manager = new WorkflowManager('stable', () => {}, () => {})
  const folder = await mkdtemp(join(tmpdir(), 'workflow-lease-'))
  t.after(async () => { await manager.close(); await rm(folder, { recursive: true, force: true }) })
  const f = await mountedFixture(t, { onWorkflows: manager.request.bind(manager) })
  const host = f.mounted.workflows
  const current = { ...binding('local'), local: { id: 'inline', name: 'Inline', path: folder } }
  await mkdir(join(folder, 'plan'))
  const file = join(folder, 'plan', 'SKILL.md')
  await writeFile(file, 'first')
  await host.save('W', { library, binding: current }, 0)
  await host.bind('root', current, 'W')
  const invoke = async (operation, args = {}) => {
    const result = await f.execute('workflows_edit', { operation, sourceId: 'local', ...args })
    assert.notEqual(result.isError, true, JSON.stringify(result.content))
    return result.value
  }
  const { editId, revision } = await invoke('begin')
  assert.ok(editId && revision)
  await writeFile(file, 'new')
  const draft = await invoke('preview')
  assert.equal(draft.revision, revision)
  assert.notEqual(draft.preview.revision, revision)
  const applied = await invoke('finish', { editId })
  assert.equal(applied.revision, draft.preview.revision)
  assert.equal(applied.state, 'active')
})

const binding = primary => ({ primary, extras: [], winners: {} })
const library = { sources: ['blue', 'red'].map(id => ({ id, name: id, path: '/' + id })), fallback: binding('blue') }

test('workflows_edit dispatches only bound source operations and projects bounded results', async t => {
  const calls = []
  const f = await mountedFixture(t, { async onWorkflows(_host, scope, request) {
    calls.push({ session: scope.sessionId, request })
    return { publications: { blue: { state: 'editing', mode: 'auto', editId: 'token', error: 'x'.repeat(50000) } },
      library, preview: { id: 'blue', revision: 'hash', skills: Array(1024).fill({ name: 'a'.repeat(500), description: 'private' }) } }
  } })
  const invoke = (operation, args = {}, agent = f.root) => f.execute('workflows_edit', { operation, ...args }, agent)
  const host = f.mounted.workflows
  await host.save('W', { library, binding: null }, 0)
  const blue = { sourceId: 'blue' }
  assert.equal((await invoke('begin', blue)).isError, true)
  await host.bind('root', binding('blue'), 'W')
  assert.deepEqual((await invoke('status')).value, { sourceIds: ['blue'], total: 1 })
  assert.equal(f.ctx.tools.get('workflows_edit', f.child), undefined)
  assert.equal(f.ctx.tools.get('workflows_edit', { ...f.root }), undefined)
  for (const operation of ['apply', 'hold', 'manual', 'auto', 'finish', 'cancel', 'read'])
    assert.equal((await invoke(operation, blue)).isError, true)
  for (const args of [{ sourceId: 'red' }, { sourceId: 'matt' }, { ...blue, path: '/other' }, { ...blue, sessionId: 'child' }, { ...blue, editId: 'extra' }])
    assert.equal((await invoke('begin', args)).isError, true)
  assert.equal(calls.length, 0)
  for (const operation of ['status', 'begin', 'preview', 'finish', 'cancel']) {
    const args = ['finish', 'cancel'].includes(operation) ? { ...blue, editId: 'token' } : blue
    const result = await invoke(operation, args)
    assert.notEqual(result.isError, true, JSON.stringify(result.content))
    assert.deepEqual(calls.at(-1), { session: 'root', request: { action: 'publication', workspaceId: 'W', sessionId: 'root', fromAgent: true, operation, ...args } })
    assert.equal(result.value.editId, 'token')
    assert.ok(Buffer.byteLength(JSON.stringify(result.value)) < 8192)
    assert.doesNotMatch(JSON.stringify(result), /private|[/]blue/)
    assert.equal(result.value.preview?.count, operation === 'preview' ? 1024 : undefined)
  }
  await host.save('W', { library, binding: binding('red') }, 1)
  for (const sourceId of ['blue', 'red']) assert.equal((await invoke('begin', { sourceId })).isError, true)
  assert.equal(calls.length, 5)
})

test('workflows_edit does not treat a replaced inline directory as the pinned local source', async t => {
  let calls = 0
  const f = await mountedFixture(t, { async onWorkflows() { calls++ } })
  const host = f.mounted.workflows
  const local = path => ({ ...binding('local'), local: { id: 'inline', name: 'Inline', path } })
  await host.save('W', { library, binding: local('/before') }, 0)
  await host.bind('root', local('/before'), 'W')
  const list = async () => (await f.execute('workflows_edit', { operation: 'status' })).value.sourceIds
  assert.deepEqual(await list(), ['local'])
  await host.save('W', { library, binding: local('/after') }, 1)
  assert.deepEqual(await list(), [])
  assert.equal((await f.execute('workflows_edit', { operation: 'begin', sourceId: 'local' })).isError, true)
  assert.equal(calls, 0)
})
