import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { Context } from '@deepseek-ai/cordis'
import SkillRegistry from '@deepseek-ai/dsh-skill'
import { createWorkflowHost } from '../lib/workflows/host.js'
import { WorkflowManager } from '../lib/workflows/manager.js'

const bind = (primary, extras = [], winners = {}) => ({ primary, extras, winners })
async function fixture(t, checkNative = false) {
  const root = await mkdtemp(join(tmpdir(), 'workflow-manager-'))
  const paths = ['a','b','c'].map(id => ({ id, path: join(root, id), name: id, hideCompanions: false }))
  for (const {path,id} of paths) {
    await mkdir(join(path,'plan'), {recursive:true})
    await writeFile(join(path,'plan/SKILL.md'), 'Plan ' + id)
  }
  const library = { sources: paths, fallback: bind('matt') }
  const scopes = new Map()
  const a = { id:'a' }, b = { id:'b' }
  for (const agent of [a,b]) scopes.set(agent, {workspaceId:agent.id,sessionId:agent.id,root,running:false,agent})
  const signal = new AbortController().signal
  let doc, invalidate
  const store = { read: async () => doc, compareAndSwap: async (rev, next) => {
    if ((doc?.revision ?? 0) !== rev) return false
    doc = next; return true
  } }
  const records = new Map()
  const open = async key => ({
    read: async () => records.has(key) ? JSON.parse(records.get(key)) : undefined,
    compareAndSwap: async (revision, next) => {
      if ((JSON.parse(records.get(key) ?? '{}').revision ?? 0) !== revision) return false
      records.set(key, JSON.stringify(next))
      return true
    },
  })
  const host = createWorkflowHost(async () => store, async key => scopes.get(key), signal, undefined, undefined, open)
  const ctx = new Context()
  await ctx.plugin(SkillRegistry)
  const manager = new WorkflowManager('stable', () => invalidate(), () => {}, !checkNative ? undefined : async scope => {
    const { skills } = await ctx.skills.snapshot({scope:scope.agent, cwd:scope.root})
    return new Set(skills.filter(skill => skill.provider !== 'dsh-workflows').map(skill => skill.name))
  })
  ctx.skills.registerProvider(control => { invalidate = control.invalidate; return manager.provider(async () => host) })
  t.after(async () => { await ctx.fiber.dispose(); await manager.close(); await rm(root, {recursive:true,force:true}) })
  const request = (key, action, fields = {}) => manager.request(host, scopes.get(key), { workspaceId:key.id, action, ...fields }, signal)
  const select = async (key, binding) => request(key,'save',{settings:{binding,library},revision:(await host.read(key.id)).revision})
  const get = async key => (await ctx.skills.get('plan',{scope:key,cwd:root}))?.content
  return {request,select,manager,a,b,scopes,paths,library,ctx,host,get,signal,records}
}

test('unscoped first save defaults both library and inline sources, except explicit opt-out', async t => {
  const { a, paths, library, request } = await fixture(t)
  const [{ hideCompanions: _a, ...first }, second, { hideCompanions: _c, ...inline }] = paths
  const local = { ...inline, id: 'local' }
  const settings = { library: { ...library, sources: [first, second] }, binding: { ...bind('local'), local } }
  const view = await request(a, 'save', { settings, revision: 0 })
  assert.deepEqual(view.library.sources, [{ ...first, hideCompanions: true }, second])
  assert.deepEqual(view.binding.local, { ...local, hideCompanions: true })
  assert.equal(view.library.sources[1].hideCompanions, false)
})

test('publication: trailing quiet window, independent sources and reverted bytes do not churn registry', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 })
  const { SourceCache } = await import('../lib/workflows/cache.js')
  const { paths } = await fixture(t)
  let changes = 0
  const cache = new SourceCache(() => changes++)
  t.after(() => cache.close())
  const read = async (i = 0) => (await cache.read(paths[i], '/', true)).skills[0].content
  const put = (text, i = 0) => writeFile(join(paths[i].path, 'plan/SKILL.md'), text)
  await read(); await read(1)
  await put('first'); await put('independent', 1)
  assert.equal(await read(), 'Plan a'); await read(1)
  t.mock.timers.tick(14000)
  await put('second'); assert.equal(await read(), 'Plan a')
  t.mock.timers.tick(1000)
  assert.equal(await read(1), 'independent')
  assert.equal(await read(), 'Plan a')
  t.mock.timers.tick(14000)
  assert.equal(await read(), 'second')
  await put('discard'); await read(); await put('second'); await read()
  t.mock.timers.tick(16000)
  assert.equal(await read(), 'second'); assert.equal(changes, 2)
})

test('publication: one shared transaction, private preview, failed finish, pinned parent, held cancellation and explicit recovery', async t => {
  const { a, b, paths, get, request, select, scopes, host, manager, signal } = await fixture(t)
  await select(a, bind('a')); await select(b, bind('a'))
  assert.equal(await get(a), 'Plan a'); assert.equal(await get(b), 'Plan a')
  const op = async (key, operation, editId) => request(key, 'publication', { sourceId: 'a', operation, editId, revision: (await host.read(key.id)).revision })
  const file = join(paths[0].path, 'plan/SKILL.md')
  const first = (await op(a, 'begin')).publications.a
  assert.ok(first.editId)
  assert.equal((await op(a, 'begin')).publications.a.editId, first.editId)
  assert.equal((await op(b, 'status')).publications.a.editId, undefined)
  await assert.rejects(op(b, 'begin')); await assert.rejects(op(b, 'finish', first.editId))
  await assert.rejects(op(b, 'apply')); await assert.rejects(op(a, 'cancel', 'stale'))
  await writeFile(file, '')
  await assert.rejects(op(a, 'finish', first.editId), /empty Skill/)
  assert.equal((await op(a, 'status')).publications.a.state, 'editing')
  await writeFile(file, 'new plan')
  assert.notEqual((await op(a, 'preview')).preview.revision, first.revision)
  await request(b, 'refresh'); assert.equal(await get(b), 'Plan a')
  scopes.get(a).running = true; await manager.begin(host, a, signal)
  await op(a, 'finish', first.editId)
  assert.equal(await get(a), 'Plan a'); assert.equal(await get(b), 'new plan')
  manager.idle(a.id); scopes.get(a).running = false
  const second = (await op(a, 'begin')).publications.a
  await writeFile(file, 'unpublished'); await op(a, 'cancel', second.editId)
  assert.equal((await request(a, 'refresh')).publications.a.state, 'held')
  assert.equal(await get(a), 'new plan')
  await op(b, 'apply'); assert.equal(await get(a), 'unpublished')
})

test('publication: manual snapshot and indefinite owner survive restart, missing files and large clock changes', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 })
  const { a, paths, get, request, select, host, scopes, signal, manager } = await fixture(t)
  const folder = join(paths[0].path, 'plan')
  await writeFile(join(folder, 'data.bin'), Buffer.from([0, 255, 1]))
  await select(a, bind('a')); await get(a)
  const op = (operation, editId) => request(a, 'publication', { sourceId: 'a', operation, editId, revision: 1 })
  await op('manual'); await writeFile(join(folder, 'SKILL.md'), 'draft')
  await request(a, 'refresh'); t.mock.timers.tick(60000); assert.equal(await get(a), 'Plan a')
  const cold = () => {
    const m = new WorkflowManager('stable', () => {}, () => {})
    t.after(() => m.close())
    return m
  }
  const other = cold()
  const read = m => m.request(host, scopes.get(a), { action: 'read', workspaceId: 'a' }, signal)
  assert.equal((await read(other)).sources[0].skills[0].description, 'Plan a')
  await op('apply'); assert.equal(await get(a), 'draft')
  await op('auto'); const original = (await op('begin')).publications.a
  await manager.close()
  await rm(folder, { recursive: true })
  t.mock.timers.tick(365 * 86400000)
  const reopened = cold()
  const view = await read(reopened)
  assert.equal(view.publications.a.state, 'editing')
  assert.equal(view.publications.a.editId, original.editId)
  assert.equal(view.publications.a.startedAt, original.startedAt)
  assert.equal(view.publications.a.baseRevision, original.revision)
  const provider = reopened.provider(async () => host)
  const [candidate] = await provider.list({scope:a})
  assert.equal((await provider.get(candidate, {scope:a})).content, 'draft')
  assert.deepEqual(await readFile(join(candidate.resourceBase.path, 'data.bin')), Buffer.from([0, 255, 1]))
  const resumed = await reopened.request(host, scopes.get(a), { action:'publication', workspaceId:'a', sourceId:'a', operation:'begin', revision:1 }, signal)
  assert.equal(resumed.publications.a.editId, original.editId)
  await host.bind('a', bind(null), 'a')
  assert.equal(await provider.get(candidate, {scope:a}), undefined)
  assert.deepEqual(await provider.list({scope:a}), [])
})

test('publication: explicit takeover rotates ID, rejects stale confirmations and old owner across managers', async t => {
  const { a, b, paths, get, select, host, scopes, signal, manager } = await fixture(t)
  await select(a, bind('a')); await select(b, bind('a')); await get(a); await get(b)
  const reopened = new WorkflowManager('stable', () => {}, () => {})
  t.after(() => reopened.close())
  const send = async (agent, operation, fields = {}) => {
    const m = agent === a ? manager : reopened
    const view = await m.request(host, scopes.get(agent), { workspaceId:agent.id, action:'publication', sourceId:'a', operation, revision:2, ...fields }, signal)
    return view.publications.a
  }
  const first = await send(a,'begin')
  await writeFile(join(paths[0].path, 'plan/SKILL.md'), 'in progress')
  const { takeoverToken, editId } = await send(b,'status')
  assert.ok(takeoverToken && !editId && takeoverToken !== first.editId)
  assert.equal((await send(b,'status',{fromAgent:true})).takeoverToken, undefined)
  await assert.rejects(send(b,'takeover',{fromAgent:true,takeoverToken}))
  await assert.rejects(send(b,'takeover'))
  await assert.rejects(send(b,'hold'))
  const next = await send(b,'takeover',{takeoverToken})
  assert.ok(next.editId && next.editId !== first.editId)
  assert.equal(next.baseRevision,first.revision)
  for (const operation of ['finish','cancel','hold']) await assert.rejects(send(a,operation,{editId:first.editId}))
  await assert.rejects(send(a,'takeover',{takeoverToken}))
  assert.equal(await get(a),'Plan a')
  await send(b,'finish',{editId:next.editId})
  assert.equal((await send(a,'status')).state,'active')
  assert.equal(await get(a),'in progress')
})

test('publication: concurrent begin is fenced by storage CAS and drafts never appear in settings', async t => {
  const { a,b,paths,select,host,scopes,manager,signal,records } = await fixture(t)
  await select(a, bind('a')); await select(b, bind('a'))
  const other = new WorkflowManager('stable', () => {}, () => {})
  t.after(() => other.close())
  const start = (m,agent) => m.request(host,scopes.get(agent),{ workspaceId:agent.id, action:'publication', sourceId:'a', operation:'begin', revision:2 },signal)
  const results = await Promise.allSettled([start(manager,a),start(other,b)])
  assert.equal(results.filter(x=>x.status==='fulfilled').length,1)
  const [key,raw] = [...records][0]
  assert.ok(JSON.parse(raw).payload)
  await writeFile(join(paths[0].path,'plan/SKILL.md'),'not published')
  const result = await manager.request(host,scopes.get(a),{workspaceId:'a',action:'read'},signal)
  assert.doesNotMatch(JSON.stringify(result), /payload|not published/)
  assert.equal(records.get(key),raw)
})

test('publication: legacy hold never promotes mismatched files, and matching bytes bootstrap durable recovery', async t => {
  const { a, paths, select, host, scopes, signal, records } = await fixture(t)
  await select(a, bind('a'))
  const [key, raw] = [...records][0]
  const { active } = JSON.parse(raw)
  records.clear()
  const file = join(paths[0].path,'plan/SKILL.md')
  const doc = { revision: 1, settingsRevision: 1, library: (await host.read('a')).library, workspaces: { a: bind('a') }, sessions: {},
    guards: { [key]: { manual: false, held: true, active } } }
  const legacy = createWorkflowHost(async () => ({ read: async () => doc }), async key => scopes.get(key), signal, undefined, undefined, async key => ({
    read: async () => records.has(key) ? JSON.parse(records.get(key)) : undefined,
    compareAndSwap: async (_, next) => { records.set(key, JSON.stringify(next)); return true },
  }))
  const cold = new WorkflowManager('stable', () => {}, () => {})
  t.after(() => cold.close())
  const read = () => cold.request(legacy, scopes.get(a), { workspaceId:'a', action:'read' }, signal)
  await writeFile(file, 'unpublished')
  assert.equal((await read()).sources.length, 0); assert.equal(records.size, 0)
  await writeFile(file, 'Plan a')
  assert.equal((await read()).publications.a.state, 'held')
  assert.ok(JSON.parse(records.get(key)).payload)
})

test('publication: a damaged snapshot cannot release a draft or erase the edit', async t => {
  const { a, paths, select, request, host, scopes, signal, records } = await fixture(t)
  await select(a, bind('a'))
  const first = await request(a,'publication',{sourceId:'a',operation:'begin',revision:1})
  const [key,raw] = [...records][0]
  records.set(key, JSON.stringify({ ...JSON.parse(raw), payload:'AAAA' }))
  await writeFile(join(paths[0].path, 'plan/SKILL.md'),'unpublished')
  const cold = new WorkflowManager('stable', () => {}, () => {})
  t.after(() => cold.close())
  const next = await cold.request(host, scopes.get(a), { workspaceId:'a', action:'refresh' }, signal)
  assert.equal(next.sources.length, 0)
  assert.equal(next.publications.a.editId, first.publications.a.editId)
  assert.equal(next.publications.a.state, 'editing')
})

test('bundled Superpowers loads independently or alongside Matt, without exposing Chinese resources', async t => {
  const { a, b, ctx, select, request, host } = await fixture(t)
  const id = '@dsh/superpowers'
  await select(a, bind(id))
  await select(b, bind('matt', [id]))
  const skills = await ctx.skills.list({scope:a})
  assert.equal(skills.length, 15)
  assert.equal((await ctx.skills.list({scope:b})).length, 42)
  assert.equal(await ctx.skills.get('tdd', {scope:a}), undefined)
  const entry = await ctx.skills.get('using-superpowers', {scope:a})
  assert.match(entry.content, /1%/)
  const { readdir } = await import('node:fs/promises')
  const files = await readdir(entry.resourceBase.path, {recursive:true})
  assert.ok(files.includes('SKILL.md'))
  assert.ok(!files.some(file => file.endsWith('.zh-CN.md')))
  assert.equal((await host.read('a')).library.fallback.primary, 'matt')
  await request(a, 'switch', { mode: 'pin' })
  await select(a, bind('matt'))
  assert.equal((await ctx.skills.list({scope:a})).length, 15)
  await request(a,'switch')
  assert.equal((await ctx.skills.list({scope:a})).length, 27)
})

test('registry isolates same-name bodies at identical cwd and preserves an old session until explicit switch', async t => {
  const {select, request, a, b, get, ctx, scopes} = await fixture(t)
  await select(a,bind('a')); await select(b,bind('b'))
  assert.deepEqual(await Promise.all([get(a),get(b),get({...a})]), ['Plan a','Plan b',undefined])
  await request(a, 'switch', { mode: 'pin' })
  await select(a,bind(null))
  assert.equal(await get(a),'Plan a')
  await request(a,'switch')
  assert.deepEqual(await ctx.skills.list({scope:a}),[])
  assert.equal(await get(a),undefined)
  assert.equal(await get(b),'Plan b')
  scopes.delete(b)
  assert.equal(await get(b),undefined)
})

test('preview resolves multiple packs without exposing body or granting inactive sources',async t=>{
  const {request, select, get, a, library} = await fixture(t)
  const binding = bind('a',['b','c'])
  const preview = await request(a,'preview',{settings:{binding,library}})
  assert.deepEqual(preview.conflicts.plan,['a','b','c'])
  assert.equal(JSON.stringify(preview).includes('resourcePath'),false)
  await assert.rejects(select(a,binding),/conflict/)
  binding.winners.plan='b'
  await select(a,binding)
  assert.equal(await get(a),'Plan b')
  await select(a,bind('a',['b'],{plan:'@host'}))
  await request(a,'switch')
  assert.equal(await get(a),undefined)
})

test('an unbound step leaves native discovery complete without caching the miss after attachment', async t => {
  const { manager, host, signal, a, scopes, ctx, get, select } = await fixture(t)
  await select(a, bind('a'))
  const scope = scopes.get(a)
  scopes.delete(a)
  const list = () => ctx.skills.snapshot({ scope: a, cwd: scope.root, signal })
  assert.equal((await list()).complete, false)
  await manager.begin(host, a, signal)
  assert.equal((await list()).complete, true)
  assert.equal(await get(a), undefined)
  scopes.set(a, { ...scope, running: true })
  await manager.begin(host, a, signal)
  assert.equal(await get(a), 'Plan a')
  manager.idle(a.id)
})

test('running parent and child stay on one revision; malformed changes retain the last complete version', async t=>{
  const {a,scopes,select,manager,host,signal,get,paths,request} = await fixture(t)
  const child = {id:'child'}
  const scope = scopes.get(a)
  await select(a,bind('a'))
  scope.running = true; scopes.set(child,scope)
  await manager.begin(host,a,signal); await manager.begin(host,child,signal)
  const file = join(paths[0].path,'plan/SKILL.md')
  await writeFile(file,'new plan')
  await request(a,'refresh')
  await assert.rejects(request(a,'switch'),/idle/)
  assert.equal(await get(a),'Plan a')
  manager.idle(a.id)
  assert.equal(await get(child),'Plan a')
  manager.idle(child.id); scope.running=false
  assert.equal(await get(a),'new plan')
  await writeFile(file,'')
  const view = await request(a,'refresh')
  assert.match(view.errors.join(' '),/Last valid snapshot/)
  assert.equal(view.lastGood[0].id, 'a')
  assert.equal(await get(a),'new plan')
  await writeFile(file,'recovered')
  await request(a,'refresh')
  assert.equal(await get(a),'recovered')
})

test('branch advances invalidate cached discovery without checking out files or pressing refresh', async t => {
  const { a, b, paths, ctx, get, select } = await fixture(t)
  const source = paths[0]
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.org', ...args], { cwd: source.path })
  git('init','-q','-b','main'); git('add','.'); git('commit','-qm','one')
  source.branch = 'main'
  await select(a,bind('a')); await select(b,bind('a'))
  assert.equal(await get(a),'Plan a'); assert.equal(await get(b),'Plan a')
  const changed = new Promise((resolve,reject) => {
    const timer = setTimeout(() => reject(new Error('missing registry refresh')), 30000)
    const stop = ctx.on('skills/change', () => { clearTimeout(timer); stop(); resolve() })
    t.after(() => { clearTimeout(timer); stop() })
  })
  await writeFile(join(source.path,'plan/SKILL.md'),'next')
  git('commit','-qam','two')
  await writeFile(join(source.path,'plan/SKILL.md'),'uncommitted')
  await changed
  assert.equal(await get(a),'next'); assert.equal(await get(b),'next')
  assert.match(git('status','--porcelain').toString(),/M plan/)
})

test('Host conflicts block a proposed selection; excluding the plugin copy leaves the native body intact', async t => {
  const {a,select,request,ctx,get,library} = await fixture(t,true)
  ctx.skills.register({name:'plan', description:'Host plan', content:'native', source:'runtime'})
  const view = await request(a,'preview',{settings:{library,binding:bind('a')}})
  assert.deepEqual(view.conflicts.plan,['a','@host'])
  await assert.rejects(select(a,bind('a')),/DSH owns/)
  await select(a,bind('a',[],{plan:'@host'})); await request(a,'switch')
  assert.equal(await get(a),'native')
})

test('notice and notes examples compose in either order', async t => {
  const { a, select, request, ctx, paths } = await fixture(t, true)
  paths[0].path = join(process.cwd(), 'examples/notice')
  paths[1].path = join(process.cwd(), 'examples/notes')
  for (const binding of [bind('a', ['b']), bind('b', ['a'])]) {
    await select(a, binding)
    await request(a, 'switch')
    const list = await ctx.skills.list({ scope: a })
    assert.deepEqual(list.map(row => row.name), ['brief-note', 'check-notice', 'draft-notice'])
  }
})

test('Neither primary nor extra sources inject workflow.yaml hints into Skill descriptions', async t => {
  const { a, select, request, ctx, paths } = await fixture(t)
  const [primary, extra] = paths
  await writeFile(join(extra.path, 'plan/SKILL.md'), '---\nname: review\ndescription: Review changes\n---\nReview')
  for (const [source, name] of [[primary, 'plan'], [extra, 'review']]) {
    await writeFile(join(source.path, 'workflow.yaml'), [
      'name: Other', 'skillsDir: .', `entry: ${name}`, `stages: [{ id: start, name: Begin, skill: ${name} }]`,
    ].join('\n'))
  }
  const view = await select(a, bind('a', ['b']))
  assert.deepEqual(view.sources.map(s => s.name), ['a', 'b'])
  await request(a, 'switch')
  const expected = { plan: 'Plan a', review: 'Review changes' }
  const list = await ctx.skills.list({ scope: a })
  assert.deepEqual(Object.fromEntries(list.map(s => [s.name, s.description])), expected)
  for (const [name, description] of Object.entries(expected)) {
    assert.equal((await ctx.skills.get(name, { scope: a })).description, description)
  }
})

test('scoped saves reject sibling changes; global preview bypasses overrides without replacing them', async t => {
  const { a, b, request, select, library, get, host, scopes } = await fixture(t)
  await select(a, bind('a'))
  await host.save('off', { library, binding: bind(null) }, 1)
  assert.equal(await get(a), 'Plan a')
  assert.equal(await get(b), undefined)
  await request(b, 'switch', { mode: 'pin' })
  const settings = { library: { ...library, fallback: bind('c') }, binding: bind('a') }
  for (const scope of ['library', 'workspace']) {
    await assert.rejects(request(a,'save',{scope,settings,revision:2}), /outside the selected workflow scope/)
  }
  const global = { scope: 'global', revision: 2, settings }
  assert.equal((await request(a, 'preview', global)).effective.primary, 'c')
  const view = await request(a, 'save', global)
  assert.equal(view.effective.primary, 'a')
  assert.equal(view.canSwitch, true)
  assert.equal((await host.read('off')).binding.primary, null)
  assert.equal((await host.read('b')).library.fallback.primary, 'c')
  assert.equal(await get(b), undefined)
  await request(b, 'switch')
  assert.equal(await get(b), 'Plan c')
  scopes.get(b).running = true
  assert.equal((await request(b,'read')).canSwitch, false)
  await assert.rejects(request(a,'save',global), /reload before saving/)
})

test('workflow navigation counts verified inheritance and masks unavailable references', async () => {
  let state
  const visible = new Map([['A', new Set(['visible'])], ['B', new Set()]])
  const host = createWorkflowHost(async () => ({ read: async () => state, compareAndSwap: async (_, next) => { state = next; return true } }),
    async () => undefined, new AbortController().signal, undefined, async () => visible)
  const { library } = await host.read('A')
  for (const [revision, id] of ['A','private'].entries()) await host.save(id, { library, binding: bind('matt') }, revision)
  for (const id of ['visible','inactive']) await host.bind(id, bind('matt'), 'A')
  const impact = await host.impact()
  assert.deepEqual(impact.inheritingWorkspaceIds, ['B'])
  assert.deepEqual(impact.usage.matt.sort(), ['default', 'session:?', 'session:visible', 'workspace:?', 'workspace:A'])
})
