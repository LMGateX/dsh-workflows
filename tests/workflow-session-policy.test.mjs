import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { Context } from '@deepseek-ai/cordis'
import SkillRegistry from '@deepseek-ai/dsh-skill'
import { createWorkflowHost } from '../lib/workflows/host.js'
import { WorkflowManager } from '../lib/workflows/manager.js'
import { parseWorkflowRequest } from '../lib/workflows/contract.js'
import { stableBinding, switchBinding } from '../lib/workflows/session-policy.js'

const bind = (primary, extra = {}) => ({ primary, extras: [], winners: {}, ...extra })

async function fixture(t, registry = false) {
  const root = await mkdtemp(join(tmpdir(), 'workflow-follow-'))
  const sources = []
  const add = async (id, subdir, skills = ['plan'], name = 'engineering') => {
    const path = join(root, name)
    for (const skill of skills) {
      const dir = join(path, subdir, 'skills', skill)
      await mkdir(dir, { recursive: true })
      await writeFile(join(dir, 'SKILL.md'), `${skill} ${id}`)
    }
    sources.push({ id, name, path, subdir, versioned: true })
  }
  await add('one', 'v1.0.0')
  const records = new Map()
  const store = async key => ({
    read: async () => records.get(key),
    async compareAndSwap(revision, doc) {
      if ((records.get(key)?.revision ?? 0) !== revision) return false
      records.set(key, doc)
      return true
    },
  })
  const signal = new AbortController().signal
  const agent = { id: 'root' }, child = { id: 'child' }
  const scope = { root, workspaceId: 'W', sessionId: agent.id, running: false, agent }
  const host = createWorkflowHost(() => store('bindings'), async () => scope, signal, undefined, undefined, store)
  const native = new Set()
  const ctx = new Context()
  await ctx.plugin(SkillRegistry)
  let invalidate = () => {}
  const manager = new WorkflowManager('stable', () => invalidate(), () => {}, async () => {
    if (registry) {
      const { skills } = await ctx.skills.snapshot({ scope: agent, cwd: root })
      return new Set(skills.filter(row => row.provider !== 'dsh-workflows').map(row => row.name))
    }
    // The registry calls the provider during native conflict checks. Do not recurse.
    assert.deepEqual(await provider.list({ scope: agent }), { candidates: [], complete: false })
    return native
  })
  const provider = manager.provider(async () => host)
  ctx.skills.registerProvider(control => { invalidate = control.invalidate; return provider })
  t.after(async () => { await ctx.fiber.dispose(); await manager.close(); await rm(root, { recursive: true, force: true }) })
  const read = () => host.read('W')
  const save = async binding => {
    await host.save('W', { library: { sources, fallback: bind(null) }, binding }, (await read()).revision)
  }
  const body = async (scope = agent) => {
    const skill = (await provider.list({ scope })).find(row => row.name === 'plan')
    return skill && (await provider.get(skill, { scope }))?.content
  }
  const request = async (action = 'read', fields = {}) => manager.request(host, scope, parseWorkflowRequest({
    action, workspaceId: 'W', sessionId: agent.id, ...fields,
  }), signal)
  const change = async fields => request('switch', { revision: (await read()).revision, ...fields })
  const session = () => host.session(agent.id, 'W')
  return { host, scope, agent, child, manager, signal, save, add, sources, body, request, change, session, native, ctx }
}

test('follow stable resolves registered releases by branch and preserves explicit conflict winners', () => {
  const release = (id, subdir, branch) => ({ id, subdir, versioned: true, path: '/work/releases', ...(branch ? { git: { branch } } : {}) })
  const library = { sources: [
    release('old', 'v1.2.0', 'main'), release('other', 'v9.0.0', 'dev'), release('local', 'v8.0.0'),
    release('rc', 'v2.0.0-rc.1', 'main'), release('new', 'v1.10.0', 'main'), release('mid', 'v1.3.0', 'main'),
  ] }
  const binding = bind('matt', { extras: ['old'], follow: ['old'], winners: { plan: 'old', hidden: '@host' } })
  assert.deepEqual(stableBinding(library, binding), bind('matt', { extras: ['new'], follow: ['new'], winners: { plan: 'new', hidden: '@host' } }))
  assert.throws(() => switchBinding(library, bind('old'), undefined, { mode: 'pin', versionId: 'local' }), /family/)
  assert.throws(() => switchBinding(library, bind('old'), undefined, { mode: 'pin', versionId: 'other' }), /family/)
  assert.throws(() => stableBinding(library, bind('matt', { follow: ['matt'] })), /versioned/)
})

test('a winning registered release follows the previous origin even with identical content', async t => {
  const { save, add, agent, ctx, scope, manager, change } = await fixture(t, true)
  await add('two', 'v1.1.0')
  await writeFile(join(scope.root, 'engineering', 'v1.1.0', 'skills', 'plan', 'SKILL.md'), 'plan one')
  await save(bind('one'))
  const definition = () => ctx.skills.get('plan', { scope: agent, cwd: scope.root })
  const first = manager.originOf(await definition())
  await change({ mode: 'pin', versionId: 'two' })
  const second = await definition()
  const next = manager.originOf(second)
  assert.equal(next.version, first.version)
  assert.notEqual(next.source, first.source)
  assert.equal(manager.canRefresh(second, first), true)
  assert.equal(manager.canRefresh(second, next), false)
  assert.equal(manager.canRefresh({ ...second }, first), false)
  await change({ mode: 'pin', versionId: 'one' })
  assert.equal(manager.canRefresh(second, first), false) // A definition captured before the switch is stale.
  assert.equal(manager.canRefresh(await definition(), next), true)
})

test('a pinned extra only follows a still registered release from its own family', async t => {
  const { save, add, sources, scope, agent, ctx, manager, host, signal, body } = await fixture(t, true)
  await add('other', 'v1.1.0', ['plan'], 'unrelated')
  await add('two', 'v2.0.0')
  await add('base', 'v1.0.0', ['check'], 'primary')
  const use = async id => {
    await save(bind('base', { extras: [id] }))
    assert.equal(await body(), `plan ${id}`) // Adopt the binding before the registry reuses its prior candidate.
    return ctx.skills.get('plan', { scope: agent, cwd: scope.root })
  }
  const other = manager.originOf(await use('other'))
  const one = manager.originOf(await use('one'))
  await use('two')
  scope.running = true
  await manager.begin(host, agent, signal)
  const two = await use('two')
  assert.equal(manager.canRefresh(two, other), false)
  assert.equal(manager.canRefresh(two, one), true)
  sources.splice(sources.findIndex(row => row.id === 'one'), 1)
  assert.equal(manager.canRefresh(await use('two'), one), false)
})

test('new sessions follow at safe boundaries; pin, rollback and unpin affect only this owner', async t => {
  const { host, scope, agent, child, manager, signal, save, add, body, request, change, session } = await fixture(t)
  const baseline = bind('one', { follow: ['one'] })
  await save(baseline)
  scope.running = true
  await Promise.all([manager.begin(host, agent, signal), manager.begin(host, child, signal)])
  assert.deepEqual(await session(), bind('one', { sessionMode: 'follow' }))
  await add('two', 'v1.1.0')
  await save(baseline)
  const view = await request('refresh')
  assert.equal(view.effective.primary, 'two')
  assert.equal(view.session.primary, 'one')
  await assert.rejects(change({ mode: 'pin' }), /idle/)
  assert.equal(await body(), 'plan one')
  manager.idle(agent.id)
  assert.equal(await body(child), 'plan one')
  manager.idle(child.id)
  scope.running = false
  assert.equal(await body(), 'plan two')
  assert.equal((await change({ mode: 'pin' })).session.primary, 'two')
  await add('three', 'v2.0.0')
  await save(baseline)
  assert.equal(await body(), 'plan two')
  const pinned = await change({ mode: 'pin', versionId: 'one' })
  assert.deepEqual(pinned.session, bind('one', { sessionMode: 'pin' }))
  assert.equal(pinned.effective.primary, 'three')
  assert.equal(await body(), 'plan one')
  await assert.rejects(change({ mode: 'pin', versionId: 'bogus' }), /family/)
  assert.equal((await change({ mode: 'follow' })).session.primary, 'three')
  assert.equal(await body(), 'plan three')
  await save(bind(null))
  assert.equal(await body(), undefined)
})

test('companion policy waits for all running owners, then updates resources without changing the pinned release', async t => {
  const { host, scope, agent, child, manager, signal, save, add, request, change, session, ctx } = await fixture(t)
  await add('two', 'v2.0.0')
  const sourceDir = join(scope.root, 'engineering', 'v1.0.0', 'skills', 'plan')
  await writeFile(join(sourceDir, 'SKILL.zh-CN.md'), 'Translation')
  await writeFile(join(sourceDir, 'notes.zh-CN.md'), 'Standalone')
  await save(bind('two'))
  await host.bind(agent.id, bind('one'), scope.workspaceId)
  const resource = async owner => (await ctx.skills.get('plan', { scope: owner, cwd: scope.root })).resourceBase.path
  scope.running = true
  await manager.begin(host, agent, signal)
  await manager.begin(host, child, signal)
  const before = await resource(agent)
  assert.equal(await readFile(join(before, 'SKILL.zh-CN.md'), 'utf8'), 'Translation')
  const view = await request('companions', { sourceId: 'two', revision: (await request()).revision, hideCompanions: true })
  assert.ok(view.library.sources.every(item => item.hideCompanions === true))
  assert.equal(await resource(agent), before)
  manager.idle(agent.id)
  assert.equal(await resource(child), before)
  manager.idle(child.id)
  scope.running = false
  const after = await resource(agent)
  assert.notEqual(after, before)
  assert.deepEqual(await session(), bind('one'))
  assert.equal(await readFile(join(after, 'SKILL.md'), 'utf8'), 'plan one')
  assert.equal(await readFile(join(after, 'notes.zh-CN.md'), 'utf8'), 'Standalone')
  await assert.rejects(readFile(join(after, 'SKILL.zh-CN.md')), { code: 'ENOENT' })
  assert.equal(await readFile(join(sourceDir, 'SKILL.zh-CN.md'), 'utf8'), 'Translation')
  await change({ mode: 'follow' })
  assert.equal((await session()).primary, 'two')
})

test('historical records without a policy stay fixed until explicitly unlocked', async t => {
  const { host, save, add, body, change, session } = await fixture(t)
  await add('two', 'v2.0.0')
  await save(bind('two'))
  await host.bind('root', bind('one'), 'W')
  assert.equal(await body(), 'plan one')
  assert.deepEqual(await session(), bind('one'))
  await change({ mode: 'follow' })
  assert.equal(await body(), 'plan two')
  await save(bind('one'))
  assert.equal(await body(), 'plan one')
})

test('an unresolved extra or native conflict retains the last valid followed release', async t => {
  const { save, add, body, request, native, manager, host, scope, signal } = await fixture(t)
  await add('extra', 'v1.0.0', ['check'], 'addons')
  const baseline = bind('one', { extras: ['extra'], follow: ['one'] })
  await add('two', 'v2.0.0')
  await save(baseline)
  assert.equal(await body(), 'plan two')
  await add('bad', 'v3.0.0', ['plan', 'check'])
  await save(baseline)
  assert.equal(await body(), 'plan two')
  assert.match((await request()).warnings.join('; '), /conflict: check/)
  const view = await manager.request(host, { workspaceId: 'W', root: scope.root, running: false }, { action: 'read', workspaceId: 'W' }, signal)
  assert.equal(view.effective.primary, 'two')
  native.add('external')
  await add('native', 'v4.0.0', ['plan', 'external'])
  await save(baseline)
  assert.equal(await body(), 'plan two')
  assert.match((await request()).warnings.join('; '), /DSH owns external/)
  native.clear()
  assert.equal(await body(), 'plan native')
})

test('real registry: unavailable binding without a prior snapshot is incomplete until recovery', async t => {
  const { save, agent, ctx, scope, request } = await fixture(t, true)
  const file = join(scope.root, 'engineering', 'v1.0.0', 'skills', 'plan', 'SKILL.md')
  await writeFile(file, '')
  await save(bind('one'))
  const options = { scope: agent, cwd: scope.root }
  const unavailable = await ctx.skills.snapshot(options)
  assert.equal(unavailable.skills.length, 0)
  assert.equal(unavailable.complete, false)
  await writeFile(file, 'Recovered method')
  await request('refresh')
  assert.equal((await ctx.skills.snapshot(options)).complete, true)
  assert.equal((await ctx.skills.get('plan', options)).content, 'Recovered method')
})

test('real registry: an unusable update keeps the last complete composition for the same binding', async t => {
  const { save, add, agent, child, ctx, scope, request } = await fixture(t, true)
  await add('extra', 'v1.0.0', ['check'], 'addons')
  await save(bind('one', { extras: ['extra'] }))
  assert.equal((await ctx.skills.snapshot({ scope: agent, cwd: scope.root })).complete, true)
  const duplicate = join(scope.root, 'addons', 'v1.0.0', 'skills', 'plan')
  await mkdir(duplicate)
  await writeFile(join(duplicate, 'SKILL.md'), 'Conflicting method')
  assert.match((await request('refresh')).errors.join('; '), /conflict: plan/)
  const options = { scope: child, cwd: scope.root }
  const retained = await ctx.skills.snapshot(options)
  assert.equal(retained.complete, true)
  assert.equal((await ctx.skills.get('plan', options)).content, 'plan one')
  assert.equal((await ctx.skills.get('check', options)).content, 'check extra')
})

test('real registry: native conflict probe neither recurses nor caches a partial catalog', { timeout: 8000 }, async t => {
  const { save, add, agent, ctx, scope, manager, signal, host, session } = await fixture(t, true)
  await add('two', 'v2.0.0', ['plan', 'external'])
  await save(bind('one', { follow: ['one'] }))
  const unregister = ctx.skills.register({ name: 'external', description: 'Host resource', content: 'native', source: 'runtime' })
  const options = { scope: agent, cwd: scope.root }
  const catalog = await ctx.skills.snapshot(options)
  assert.equal(catalog.complete, true)
  assert.deepEqual(catalog.skills.map(row => row.name), ['external', 'plan'])
  assert.equal((await ctx.skills.get('external', options)).content, 'native')
  assert.equal((await ctx.skills.get('plan', options)).content, 'plan one')
  unregister()
  scope.running = true
  await manager.begin(host, agent, signal)
  assert.equal((await session()).primary, 'two')
  assert.equal((await ctx.skills.snapshot(options)).complete, true)
  assert.equal((await ctx.skills.get('external', options)).content, 'external two')
  assert.equal((await ctx.skills.get('plan', options)).content, 'plan two')
})

test('an explicit pin that wins during automatic adoption is not overwritten on CAS retry', async t => {
  const { save, add, body, host, session } = await fixture(t)
  await save(bind('one'))
  assert.equal(await body(), 'plan one')
  await add('two', 'v2.0.0')
  await save(bind('two'))
  const original = host.bind
  host.bind = async (...args) => {
    host.bind = original
    await original('root', bind('one', { sessionMode: 'pin' }), 'W')
    return original(...args)
  }
  assert.equal(await body(), 'plan one')
  assert.equal((await session()).sessionMode, 'pin')
})

test('re-registering a removed ID cannot turn an ordinary selection into a release or restore an old release', async t => {
  const { save, add, sources, body, manager, agent, ctx, scope } = await fixture(t, true)
  await add('two', 'v2.0.0')
  const one = sources[0]
  sources[0] = { id: one.id, name: one.name, path: join(one.path, one.subdir) }
  const select = async id => {
    await save(bind(id))
    assert.equal(await body(), `plan ${id}`)
    return ctx.skills.get('plan', { scope: agent, cwd: scope.root })
  }
  let old = manager.originOf(await select('one'))
  for (let cycle = 0; cycle < 2; cycle++) {
    await select('two')
    sources.shift()
    await save(bind('two'))
    sources.unshift(one)
    const next = await select('two')
    assert.equal(manager.canRefresh(next, old), false)
    const current = manager.originOf(await select('one'))
    assert.notEqual(old.source, current.source)
    assert.equal(manager.canRefresh(await select('two'), current), true)
    old = current
  }
})
