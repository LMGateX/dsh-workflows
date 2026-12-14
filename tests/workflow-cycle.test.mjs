import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mountedFixture } from './fixtures/runtime-host.mjs'
import { WorkflowManager } from '../lib/workflows/manager.js'

async function mount(t) {
  const workspacePath = await mkdtemp(join(tmpdir(), 'workflow-cycle-'))
  const manager = new WorkflowManager('stable', () => {}, () => {})
  t.after(async () => { await manager.close(); await rm(workspacePath, { recursive: true, force: true }) })
  const f = await mountedFixture(t, { workspacePath, onWorkflows: manager.request.bind(manager) })
  const host = f.mounted.workflows
  const invoke = async (operation, fields) => {
    const result = await f.execute('workflows_edit', { operation, ...fields })
    assert.notEqual(result.isError, true, JSON.stringify(result.content))
    return result.value
  }
  const pubs = () => [...f.snapshotUnits()].filter(([key]) => key.startsWith('workflows_publication_'))
  return { f, host, invoke, pubs, workspacePath, manager }
}

test('one collection prepare covers 50 bilingual Skills across ten rounds, then one explicit finish', async t => {
  const { f, host, invoke, pubs, workspacePath, manager } = await mount(t)
  const range = { path: 'engineering-workflow' }
  const prepare = () => invoke('prepare', range)
  const dir = i => join(workspacePath, range.path, 'skills', `task-${i}`)
  const initial = await prepare()
  assert.equal(initial.state, 'ready')
  assert.equal(initial.protection, 'not_required')
  assert.equal(await host.session('root', 'W'), undefined)
  const update = async (i, text) => {
    await mkdir(dir(i), { recursive: true })
    await writeFile(join(dir(i), 'SKILL.md'), text)
    await writeFile(join(dir(i), 'SKILL.zh-CN.md'), '副本 ' + text)
  }
  for (let i = 0; i < 50; i++) await update(i, 'Original')
  assert.equal(pubs().length, 0)
  const local = { primary: 'local', extras: [], winners: {}, local: { id: 'main', name: 'Main', ...range } }
  const { library } = await host.read('W')
  await host.save('W', { library, binding: local }, 0)
  await host.bind('root', local, 'W')
  const prepared = await prepare()
  assert.equal(prepared.state, 'ready', JSON.stringify(prepared))
  assert.equal(prepared.created, 1)
  assert.equal(prepared.resumed, 0)
  assert.equal(prepared.edits.length, 1)
  const [{ sourceId, editId, baseRevision }] = prepared.edits
  assert.equal(sourceId, 'local')
  assert.ok(editId && baseRevision)
  assert.equal(pubs().length, 1)
  const first = pubs()
  const provider = manager.provider(async () => host)
  const opts = { scope: f.root }
  for (let round = 1; round <= 10; round++) {
    for (let i = 0; i < 5; i++) await update((round - 1) * 5 + i, 'Edited')
    await update(0, `Round ${round}`)
    if (round === 3) await update(50, 'Added')
    const listed = await provider.list(opts)
    assert.equal(listed.length, 50)
    assert.equal((await provider.get(listed.find(s => s.name === 'task-0'), opts)).content, 'Original')
    manager.idle(f.root.id)
  }
  assert.deepEqual(pubs(), first)
  const check = await invoke('validate', range)
  assert.equal(check.skillCount, 51)
  assert.equal(check.pairedCount, 51)
  const preview = await invoke('preview', { sourceId })
  assert.equal(preview.revision, baseRevision)
  assert.equal(preview.preview.count, 51)
  assert.deepEqual(pubs(), first)
  await invoke('finish', { sourceId, editId })
  const after = await invoke('status', { sourceId })
  assert.equal(after.state, 'active')
  assert.equal(after.revision, preview.preview.revision)
  assert.equal(after.editId, undefined)
})

test('prepare refuses unpinned sources, resumes the same edit and never accepts fabricated identity', async t => {
  const { f, host, invoke, pubs, workspacePath } = await mount(t)
  const range = { path: 'one' }
  const name = 'workflows_edit'
  for (const args of [{}, {path:'../outside'}, {path:workspacePath}, {...range, sourceId:'local'}, {...range, sessionId:'other'}, {...range, editId:'fake'}])
    assert.equal((await f.execute(name, { operation:'prepare', ...args })).isError, true)
  assert.equal(f.ctx.tools.get(name, f.child), undefined)
  await mkdir(join(workspacePath, 'one', 'plan'), { recursive: true })
  await writeFile(join(workspacePath, 'one', 'plan', 'SKILL.md'), 'First')
  const local = { primary: 'local', extras: [], winners: {}, local: { id: 'one', name: 'One', ...range } }
  const { library } = await host.read('W')
  await host.save('W', { library, binding: local }, 0)
  assert.equal((await invoke('prepare', range)).state, 'blocked')
  await host.bind('root', local, 'W')
  const start = await invoke('prepare', range)
  const first = pubs()
  const recovery = await invoke('prepare', range)
  assert.equal(recovery.created, 0)
  assert.equal(recovery.resumed, 1)
  assert.deepEqual(recovery.edits, start.edits)
  assert.deepEqual(pubs(), first)
  await invoke('cancel', { sourceId: 'local', editId: start.edits[0].editId })
  assert.equal((await invoke('status', { sourceId: 'local' })).state, 'held')
})
