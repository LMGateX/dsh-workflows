import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { actualAgent, mountedFixture } from './fixtures/runtime-host.mjs'
import { mountedEditor } from './fixtures/workflow-editor.mjs'
import { WorkflowManager } from '../lib/workflows/manager.js'

async function mount(t) {
  const workspacePath = await mkdtemp(join(tmpdir(), 'workflow-cycle-'))
  t.after(() => rm(workspacePath, { recursive: true, force: true }))
  const f = await mountedEditor(t, { workspacePath })
  const { manager } = f
  const host = f.mounted.workflows
  const invoke = async (operation, fields) => {
    const result = await f.execute('workflows_edit', { operation, ...fields })
    assert.notEqual(result.isError, true, JSON.stringify(result.content))
    return result.value
  }
  const pubs = () => [...f.snapshotUnits()].filter(([key]) => key.startsWith('workflows_publication_'))
  return { f, host, invoke, pubs, workspacePath, manager }
}

async function relativeFamily(t) {
  const workspacePath = await mkdtemp(join(tmpdir(), 'workflow-roots-'))
  const manager = new WorkflowManager('stable', () => {}, () => {})
  t.after(async () => { await manager.close(); await rm(workspacePath, { recursive: true, force: true }) })
  const second = join(workspacePath, 'next')
  for (const [path, body] of [[workspacePath, 'Plan A'], [second, 'Plan B']]) {
    await mkdir(join(path, 'methods/plan'), { recursive: true })
    await writeFile(join(path, 'methods/plan/SKILL.md'), body)
  }
  const { ctx, root, child, agents, mounted: { workflows: host } } = await mountedFixture(t, { workspacePath, workflowManager: manager })
  const local = { primary: 'local', extras: [], winners: {}, local: { id: 'methods', name: 'Methods', path: 'methods' } }
  await host.save('W', { library: (await host.read('W')).library, binding: local }, 0)
  const { environments } = ctx.workspaceRegistry
  let paths = [workspacePath, second]
  environments.get = () => ({ resources: paths.map(path => ({ kind: 'dir', path })) })
  environments.mainDirectory = () => paths[0]
  let missing
  environments.unavailable = async rows => rows.filter(row => row.path === missing || !paths.includes(row.path))
  const provider = manager.provider(async () => host)
  const signal = new AbortController().signal
  const plan = async scope => {
    const list = await provider.list({ scope, signal })
    return (list.candidates ?? list).find(item => item.name === 'plan')
  }
  const body = async (scope, candidate) => (await provider.get(candidate, { scope, signal }))?.content
  root.status = 'running'
  await manager.begin(host, root, signal)
  const first = await plan(root)
  assert.equal(await body(root, first), 'Plan A')
  const idle = agent => {
    agent.status = 'idle'
    ctx.emit('agent/status', { agent, status: 'idle' })
  }
  const nextRun = async () => {
    root.status = 'running'
    await manager.begin(host, root, signal)
    assert.equal(await body(root, await plan(root)), 'Plan B')
    assert.equal(await body(root, first), undefined)
  }
  return { ctx, root, child, agents, manager, host, signal, first, body, plan, second, idle, nextRun,
    reorder() { paths = [second, workspacePath] }, remove() { paths = [second] },
    unavailable(value) { missing = value ? workspacePath : undefined } }
}

test('reordered directories keep relative workflows on the owner revision until the last child is idle', async t => {
  const f = await relativeFamily(t)
  const { root, child, manager, host, signal, first, body, plan, second, idle } = f
  f.reorder()
  child.status = 'running'
  assert.equal((await host.scope(child)).root, second, 'only a verified pin, never discovery, can retain the former root')
  await manager.begin(host, child, signal)
  const inherited = await plan(child)
  assert.equal(await body(child, inherited), 'Plan A')
  assert.equal(inherited.path, first.path)
  assert.equal(await body(root, first), 'Plan A')
  idle(root)
  assert.equal(await body(child, inherited), 'Plan A')
  f.unavailable(true)
  assert.equal(await body(child, inherited), undefined)
  f.unavailable(false)
  assert.equal(await body(child, inherited), 'Plan A')
  f.remove()
  assert.equal(await body(child, inherited), undefined)
  assert.equal(await plan(child), undefined)
  idle(child)
  await f.nextRun()
})

for (const edge of ['removed', 'unavailable', 'before lookup', 'child first', 'disposed']) {
  test(`a running child holds the family revision without access to the original directory: ${edge}`, async t => {
    const f = await relativeFamily(t)
    const { ctx, root, child, manager, host, signal, plan, body, first, idle } = f
    if (edge === 'unavailable') { f.reorder(); f.unavailable(true) }
    else f.remove()
    child.status = 'running'
    if (edge !== 'before lookup') {
      await manager.begin(host, child, signal)
      assert.equal(await plan(child), undefined)
    }
    if (edge === 'child first') {
      idle(child)
      assert.equal(await plan(root), undefined)
      idle(root)
    } else {
      idle(root)
      await manager.begin(host, child, signal)
      assert.equal(await plan(child), undefined, 'the next step must not switch to B')
      assert.equal(manager.membership(child.id, root.id), undefined)
      assert.equal(await body(child, first), undefined)
      if (edge === 'disposed') {
        f.agents.delete(child.id)
        ctx.emit('agent/disposed', { agent: child })
      } else {
        f.reorder(); f.unavailable(false)
        await manager.begin(host, child, signal)
        assert.equal(await body(child, await plan(child)), 'Plan A')
        idle(child)
      }
    }
    await f.nextRun()
  })
}

test('a denied grandchild outlives both ancestors; unrelated running sessions do not hold the pin', async t => {
  const f = await relativeFamily(t)
  const { ctx, agents, root, child, manager, host, signal, plan, idle } = f
  const next = actualAgent('grandchild', { parent: child.id, managed: true })
  const unrelated = actualAgent('unrelated')
  f.remove()
  for (const agent of [child, next, unrelated]) {
    agent.status = 'running'
    agents.set(agent.id, agent)
  }
  await manager.begin(host, next, signal)
  assert.equal(await plan(next), undefined)
  idle(root); idle(child)
  ctx.emit('agent/disposed', { agent: actualAgent(next.id, { parent: child.id, managed: true }) })
  await manager.begin(host, next, signal)
  assert.equal(await plan(next), undefined)
  f.reorder()
  await manager.begin(host, next, signal)
  assert.equal(await f.body(next, await plan(next)), 'Plan A')
  idle(next)
  await f.nextRun()
})

test('one collection prepare covers 50 bilingual Skills across ten rounds, then one explicit finish', async t => {
  const { f, host, invoke, pubs, workspacePath, manager } = await mount(t)
  const range = { path: 'engineering-workflow' }
  const prepare = () => invoke('prepare', range)
  const dir = i => join(workspacePath, range.path, 'skills', `task-${i}`)
  const originalPin = await host.session('root', 'W')
  const initial = await prepare()
  assert.equal(initial.state, 'ready')
  assert.equal(initial.protection, 'not_required')
  assert.deepEqual(await host.session('root', 'W'), originalPin)
  const update = async (i, text) => {
    await mkdir(dir(i), { recursive: true })
    await writeFile(join(dir(i), 'SKILL.md'), text)
    await writeFile(join(dir(i), 'SKILL.zh-CN.md'), '副本 ' + text)
  }
  for (let i = 0; i < 50; i++) await update(i, 'Original')
  assert.equal(pubs().length, 0)
  const local = { primary: 'local', extras: [], winners: {}, local: { id: 'main', name: 'Main', ...range } }
  const { library } = await host.read('W')
  await host.save('W', { library, binding: local }, 1)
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
    assert.deepEqual(listed.map(s => s.name).sort(), [...Array.from({ length: 50 }, (_, i) => `task-${i}`), 'workflow-authoring'].sort())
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
  await host.save('W', { library, binding: local }, 1)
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
