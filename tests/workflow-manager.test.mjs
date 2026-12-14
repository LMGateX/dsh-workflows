import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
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
  const paths = ['a','b','c'].map(id => ({ id, path: join(root, id), name: id }))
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
  const host = createWorkflowHost(async () => store, async key => scopes.get(key), signal)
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
  return {request,select,manager,a,b,scopes,paths,library,ctx,host,get,signal}
}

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
  await select(a, bind('matt'))
  assert.equal((await ctx.skills.list({scope:a})).length, 15)
  await request(a,'switch')
  assert.equal((await ctx.skills.list({scope:a})).length, 27)
})

test('registry isolates same-name bodies at identical cwd and preserves an old session until explicit switch', async t => {
  const {select, request, a, b, get, ctx, scopes} = await fixture(t)
  await select(a,bind('a')); await select(b,bind('b'))
  assert.deepEqual(await Promise.all([get(a),get(b),get({...a})]), ['Plan a','Plan b',undefined])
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
    const timer = setTimeout(() => reject(new Error('missing registry refresh')), 12000)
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
