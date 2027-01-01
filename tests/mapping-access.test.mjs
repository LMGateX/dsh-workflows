import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { mappingFixture } from './fixtures/mapping.mjs'
import { actualAgent, deferred, loadSDK, operator, policy, sdk, signal, teamFixture } from './fixtures/runtime-host.mjs'
import { mountTestSession } from './fixtures/session-sdk.mjs'
import { executeRegistryTool } from './fixtures/nested-tool.mjs'

const guide = 'workflows-mapping', tool = 'workflows_mapping'

test('only the authorized ordinary owner discovers the standalone mapping guide without enabling authoring', async t => {
  const f = await mappingFixture(t)
  const get = agent => f.ctx.skills.get(guide, { scope: agent, cwd: agent.session.header.cwd })
  assert.equal(await get(f.root), undefined)
  await f.saveEnabledFixturePolicy(policy())
  const messages = await f.openMapping('Check the catalog only.')
  const catalog = messages.find(m => m.source.kind === 'skill-catalog')
  assert.ok(catalog?.source.entries.some(e => e.name === guide))
  assert.ok(!catalog.source.entries.some(e => e.name === 'workflow-authoring'))
  const def = await get(f.root)
  assert.equal(def.provider, 'dsh-workflows')
  assert.match(def.content, /workflows_mapping/)
  assert.doesNotMatch(def.description, /mode=persistent/)
  assert.equal(await get(f.child), undefined)
  assert.equal(messages.some(m => m.source.kind === 'skill-invocation'), false)
})

test('slash opens mapping only after the exact guide is committed; end retires the operation, not recommendations', async t => {
  const f = await mappingFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const { ctx, root, child } = f
  const current = () => ctx.tools.get(tool, root)
  const call = action => f.execute(tool, { request: { action } })
  const recommendation = ctx.tools.get('workflows_recommendation', root)
  assert.ok(recommendation)
  assert.equal(current(), undefined)
  assert.equal((await call('help')).isError, true)
  const messages = await f.openMapping()
  assert.ok(messages.some(m => m.source.kind === 'skill-invocation' && m.source.name === guide))
  assert.ok(current())
  assert.equal(ctx.tools.get(tool, child), undefined)
  assert.equal((await call('help')).value.action, 'help')
  assert.equal((await call('mapped')).value.configuration, 0)
  assert.equal((await call('end')).value.action, 'end')
  assert.equal(current(), undefined)
  assert.equal((await call('mapped')).isError, true)
  assert.equal(ctx.tools.get('workflows_recommendation', root), recommendation)
})

async function paged(t, options) {
  const f = await mappingFixture(t, options)
  await f.saveEnabledFixturePolicy(policy())
  await f.openMapping()
  const checkout = { read: 'git', branch: 'main' }
  const commit = 'a'.repeat(40)
  f.mounted.ports.readDeliverySource = async (_, path) => ({ root: '/fixture', token: commit + ':opaque',
    text: ['## delivery', '```json', JSON.stringify({ batch: path.split('.')[0], revision: 1,
      nodes: [{ node: 'PRIVATE_NODE', events: [{ kind: 'claimed' }] }] }), '```'].join('\n') })
  const call = request => f.execute(tool, { request })
  const map = (batch, expectedRevision) => ({ action: 'map', operationId: batch, expectedRevision,
    mapping: { batch, source: batch + '.md', checkout, workflowId: 'flow', section: 'delivery', rows: 'nodes',
      key: ['batch', 'node'], revision: 'revision', display: { stage: 'events[].kind' },
      occupancy: { acquire: ['claimed'], retain: [], release: [], idle: [], overlay: [] } } })
  const read = async (request = { action: 'mapped' }) => {
    const result = await call(request)
    assert.equal(result.isError, false, result.error?.message)
    assert.doesNotMatch(JSON.stringify(result.content), /PRIVATE_NODE|opaque/)
    return result.value
  }
  await read(map('A', 0))
  await read(map('B', 1))
  const first = await read()
  assert.ok(first.next)
  return { f, call, read, map, first, checkout, commit }
}

async function publishing(t, shared = false) {
  const path = await mkdtemp(join(tmpdir(), 'mapping-publication-'))
  t.after(() => rm(path, { recursive: true, force: true }))
  const workspaceId = 'other-workspace', other = actualAgent('publisher', { cwd: path })
  const file = join(path, 'notes', 'SKILL.md')
  await mkdir(join(path, 'notes'))
  await writeFile(file, 'Original notes')
  const f = await mappingFixture(t, { configureBeforeMount({ ctx, agents }) {
    agents.set(other.id, other)
    ctx.workspaceRegistry.add({ id: workspaceId, path, sessionIds: [other.id] })
  } })
  const { ctx, manager, mounted: { workflows } } = f
  other.session = await mountTestSession(ctx, ctx.sessions, other.id, { cwd: path, createdAt: 2 })
  await f.saveEnabledFixturePolicy(policy())
  const local = { id: 'local', path, name: 'Notes' }
  const binding = { primary: 'local', extras: [], winners: {}, local }
  const { library } = await workflows.read('W')
  const saved = await workflows.save(workspaceId, { library, binding }, 0)
  if (shared) {
    const alias = path + '-alias'
    if (shared === 'directory alias') {
      await symlink(path, alias, 'junction')
      t.after(() => rm(alias, { force: true }))
    }
    const second = { ...local, path: shared === 'directory alias' ? alias : path, hideCompanions: shared === 'companion variant' }
    await workflows.save('W', { library, binding: { ...binding, local: second } }, saved.revision)
  }
  const scope = { workspaceId, sessionId: other.id, root: path, agent: other, running: false }
  const read = async () => (await ctx.skills.get('notes', { scope: other, cwd: path }))?.content
  assert.equal(await read(), 'Original notes')
  await f.openMapping()
  const original = ctx.tools.getRegistration(tool, f.root)
  assert.ok(original)
  const request = async (operation, editId) => manager.request(workflows, scope, { workspaceId, sessionId: other.id,
    action: 'publication', sourceId: 'local', revision: (await workflows.read(workspaceId)).revision, operation, editId }, signal())
  const refresh = () => manager.request(workflows, scope, { workspaceId, action: 'refresh' }, signal())
  return { f, file, original, request, read, refresh }
}

test('automatic publication in a separate workspace preserves the running owner’s mapping readback', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const { f, file, original, read } = await publishing(t)
  await writeFile(file, 'Automatically published notes')
  assert.equal(await read(), 'Original notes')
  t.mock.timers.tick(15_001)
  await read() // The triggering lookup may still be holding the previous candidate.
  assert.equal(await read(), 'Automatically published notes')
  assert.equal(f.ctx.tools.getRegistration(tool, f.root), original)
  assert.equal((await f.execute(tool, { request: { action: 'mapped' } })).value.configuration, 0)
})

for (const operation of ['apply', 'finish', 'refresh']) test(`${operation} publishes the other workspace without closing this mapping`, async t => {
  const { f, file, original, read, request, refresh } = await publishing(t)
  const editId = operation === 'finish' ? (await request('begin')).publications.local.editId : undefined
  await writeFile(file, `Published by ${operation}`)
  if (operation === 'refresh') await refresh()
  else await request(operation, editId)
  assert.equal(await read(), `Published by ${operation}`)
  assert.equal(f.ctx.tools.getRegistration(tool, f.root), original)
  assert.equal((await f.execute(tool, { request: { action: 'mapped' } })).value.configuration, 0)
})

for (const shared of ['same source', 'companion variant', 'directory alias']) test(`${shared} across workspaces still revokes mapping on publication`, async t => {
  const { f, file, read, request } = await publishing(t, shared)
  await writeFile(file, 'Shared update')
  await request('apply')
  assert.equal(await read(), 'Shared update')
  assert.equal(f.ctx.tools.getRegistration(tool, f.root), undefined)
  assert.equal((await f.execute(tool, { request: { action: 'mapped' } })).isError, true)
})

test('resetting observers cannot hide a later publication of a shared source', async t => {
  const { f, file, request } = await publishing(t, 'same source')
  const { ctx, root, manager, mounted: { workflows } } = f
  const workspaceId = 'third-workspace'
  const { library, revision } = await workflows.read(workspaceId)
  await manager.request(workflows, { workspaceId, root: root.session.header.cwd, running: false },
    { workspaceId, revision, action: 'save', scope: 'workspace', settings: { library, binding: { primary: null, extras: [], winners: {} } } }, signal())
  assert.ok(ctx.tools.getRegistration(tool, root))
  await writeFile(file, 'Changed after resetting observers')
  await request('apply')
  assert.equal(ctx.tools.getRegistration(tool, root), undefined)
})

for (const change of ['other session', 'other workspace', 'own session', 'shared fallback', 'user copy']) {
  test(`an in-flight built-in guide lookup checks the actual scope of a change: ${change}`, async t => {
    const f = await mappingFixture(t)
    await f.saveEnabledFixturePolicy(policy())
    const { ctx, root, manager, mounted: { workflows } } = f
    if (change === 'user copy') {
      const { mappingSource } = await import('../src/workflows/settings.ts')
      const off = { primary: null, extras: [], winners: {} }
      await workflows.save('W', { library: { sources: [mappingSource], fallback: off }, binding: { ...off, primary: mappingSource.id } }, 0)
    }
    const lookup = { scope: root, cwd: root.session.header.cwd }
    assert.ok((await ctx.skills.list(lookup)).some(s => s.name === guide))
    const env = ctx.workspaceRegistry.environments, check = env.unavailable.bind(env)
    const entered = deferred(), release = deferred()
    let armed = true
    env.unavailable = async resources => {
      if (armed) { armed = false; entered.resolve(); await release.promise }
      return check(resources)
    }
    const pending = ctx.skills.get(guide, lookup)
    try {
      await Promise.race([entered.promise, pending.then(() => assert.fail('expected host authorization'))])
      const sessionId = change === 'own session' ? root.id : 'other-session'
      const workspaceId = change.endsWith('session') ? 'W' : 'elsewhere'
      const scope = { workspaceId, root: lookup.cwd, running: false }
      const { library, revision } = await workflows.read(workspaceId)
      if (change.endsWith('session')) {
        await manager.request(workflows, { ...scope, sessionId }, { action: 'switch', workspaceId, sessionId, revision }, signal())
      } else {
        const off = { primary: null, extras: [], winners: {} }, shared = change === 'shared fallback'
        const settings = shared ? { library: { ...library, fallback: off }, binding: null } : { library, binding: off }
        await manager.request(workflows, scope, { action: 'save', workspaceId, revision, scope: shared ? 'global' : 'workspace', settings }, signal())
      }
    } finally { release.resolve() }
    const result = await pending
    if (change.startsWith('other')) assert.match(result?.content ?? '', /workflows_mapping/)
    else assert.equal(result, undefined)
    assert.equal(ctx.tools.getRegistration(tool, root), undefined, 'a provider read alone is not model delivery')
  })
}

for (const action of ['switch', 'save']) test(`another ${action === 'switch' ? 'session switch' : 'workspace save'} preserves the current page and grant`, async t => {
  const { f, read, first } = await paged(t)
  const { ctx, root, manager, mounted: { workflows } } = f
  const original = ctx.tools.getRegistration(tool, root)
  const workspaceId = action === 'switch' ? 'W' : 'other-workspace'
  const scope = { workspaceId, root: root.session.header.cwd, running: false }
  const { library, revision } = await workflows.read(workspaceId)
  if (action === 'switch') {
    const sessionId = 'other-session'
    await manager.request(workflows, { ...scope, sessionId }, { action, workspaceId, sessionId, revision }, signal())
    assert.equal((await workflows.session(sessionId, workspaceId)).sessionMode, 'pin')
  } else {
    const binding = { primary: null, extras: [], winners: {} }
    await manager.request(workflows, scope, { action, workspaceId, revision, scope: 'workspace', settings: { library, binding } }, signal())
    assert.equal((await workflows.read(workspaceId)).binding.primary, null)
  }
  assert.equal((await read(first.next)).sources[0].batch, 'B')
  assert.equal(ctx.tools.getRegistration(tool, root), original)
  assert.equal((await read()).configuration, 2)
})

for (const change of ['own switch', 'own workspace', 'shared fallback']) {
  test(`${change} still invalidates an open mapping operation`, async t => {
    const f = await mappingFixture(t)
    await f.saveEnabledFixturePolicy(policy())
    await f.openMapping()
    const { ctx, root, manager, mounted: { workflows } } = f
    assert.ok(ctx.tools.getRegistration(tool, root))
    const workspaceId = change === 'shared fallback' ? 'other-workspace' : 'W'
    const scope = { workspaceId, root: root.session.header.cwd, running: false }
    const { library, revision } = await workflows.read(workspaceId)
    if (change === 'own switch') {
      await manager.request(workflows, { ...scope, sessionId: root.id }, { action: 'switch', workspaceId, sessionId: root.id, revision }, signal())
    } else {
      const off = { primary: null, extras: [], winners: {} }
      const shared = change === 'shared fallback'
      const settings = shared ? { library: { ...library, fallback: off }, binding: null } : { library, binding: off }
      await manager.request(workflows, scope, { action: 'save', workspaceId, revision, scope: shared ? 'global' : 'workspace', settings }, signal())
    }
    assert.equal(ctx.tools.getRegistration(tool, root), undefined)
    assert.equal((await f.execute(tool, { request: { action: 'mapped' } })).isError, true)
  })
}

test('another owner entering Team loses its guide without interrupting the current page or readback', async t => {
  const other = actualAgent('other')
  let board
  const { f, first, read } = await paged(t, { configureBeforeMount(env) {
    env.agents.set(other.id, other)
    board = teamFixture({ ...env, root: other }, { enabled: false })
  } })
  const { ctx, root } = f
  other.session = await mountTestSession(ctx, ctx.sessions, other.id, { cwd: other.session.header.cwd, createdAt: 2 })
  const listed = async agent => (await ctx.skills.list({ scope: agent, cwd: agent.session.header.cwd })).some(s => s.name === guide)
  assert.equal(await listed(other), true)
  const original = ctx.tools.getRegistration(tool, root)
  assert.ok(original)
  board.enabled = true
  other.session.append('team/mode', { enabled: true })
  assert.equal(await listed(other), false)
  assert.equal(await listed(root), true)
  assert.equal((await read(first.next)).sources[0].batch, 'B')
  assert.equal(ctx.tools.getRegistration(tool, root), original)
  assert.equal((await read()).configuration, 2)
})

test('a different workspace policy changes no grant here; losing a mapped kind requires a new read', async t => {
  const { f, first, read } = await paged(t)
  const { ctx, root } = f
  const current = () => ctx.tools.getRegistration(tool, root)
  const original = current()
  const different = { ...policy(), workspaceOverrides: { elsewhere: { workspace: { enabled: false } } } }
  await f.runtime.savePolicy(operator, different, 1, signal())
  assert.equal((await read(first.next)).sources[0].batch, 'B')
  assert.equal(current(), original)
  await f.runtime.savePolicy(operator, policy(undefined, { ticketProgress: { enabled: false } }), 2, signal())
  assert.equal(current(), undefined)
  await f.runtime.savePolicy(operator, policy(), 3, signal())
  assert.equal(current(), undefined)
  await f.openMapping()
  assert.equal((await read()).configuration, 2)
})

test('a reentrant same-name registration during a permission refresh still retires the reader', async t => {
  const f = await mappingFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  await f.openMapping()
  const { ctx, root } = f
  assert.ok(ctx.tools.getRegistration(tool, root))
  const stop = ctx.on('skills/change', () => {
    stop()
    ctx.skills.register({ name: guide, source: 'runtime', description: 'Other', content: 'Replaced' })
  })
  await f.runtime.savePolicy(operator, { ...policy(), workspaceOverrides: { elsewhere: { workspace: { enabled: false } } } }, 1, signal())
  assert.equal((await ctx.skills.get(guide, { scope: root, cwd: root.session.header.cwd })).content, 'Replaced')
  assert.equal(ctx.tools.getRegistration(tool, root), undefined)
})

test('binding, page conflicts and reread retain mapping and expose checkout observations, not document contents', async t => {
  const { call, read, map, first, checkout, commit } = await paged(t)
  assert.equal((await call(map('C', 1))).isError, true)
  await read(map('C', (await read()).configuration))
  assert.equal((await call(first.next)).isError, true)
  const pages = []
  for (let page = await read(); ; page = await read(page.next)) {
    pages.push(...page.sources)
    if (!page.next) break
    assert.ok(pages.length < 3)
  }
  assert.deepEqual(pages.map(({ batch }) => batch), ['A', 'B', 'C'])
  for (const row of pages) {
    assert.deepEqual(row.checkout, checkout)
    assert.equal(row.commit, commit)
  }
})

test('native replacement, Team and policy loss end setup; no old step can use a later grant', async t => {
  let board
  const f = await mappingFixture(t, { configureBeforeMount(env) { board = teamFixture(env, { enabled: false }) } })
  await f.saveEnabledFixturePolicy(policy())
  const { ctx, root } = f
  const get = () => ctx.tools.getRegistration(tool, root)
  const listed = async () => (await ctx.skills.list({ scope: root, cwd: root.session.header.cwd })).some(row => row.name === guide)
  await f.openMapping()
  const first = sdk.ToolStep.capture(ctx.tools, root)
  assert.ok(get())
  const remove = ctx.skills.register({ name: guide, source: 'runtime', description: 'Other provider', content: 'Another guide' })
  assert.equal(get(), undefined)
  const messages = await f.openMapping()
  assert.ok(messages.some(m => m.source.kind === 'skill-invocation' && m.content[0].text.includes('Another guide')))
  assert.equal(get(), undefined)
  remove()
  assert.equal(get(), undefined)
  await f.openMapping()
  assert.ok(get())
  const stale = await executeRegistryTool(ctx, { name: tool, arguments: { request: { action: 'end' } },
    agent: root, toolStep: first, callId: 'stale', signal: signal() }, loadSDK)
  assert.equal(stale.isError, true)
  assert.ok(get())
  board.enabled = true
  root.session.append('team/mode', { enabled: true })
  assert.equal(get(), undefined)
  assert.equal(await listed(), false)
  board.enabled = false
  root.session.append('team/mode', { enabled: false })
  assert.equal(get(), undefined)
  await f.openMapping()
  assert.ok(get())
  await f.runtime.savePolicy(operator, policy({ enabled: false }), 1, signal())
  assert.equal(get(), undefined)
  assert.equal(await listed(), false)
  await f.runtime.savePolicy(operator, policy(), 2, signal())
  assert.equal(await listed(), true)
  assert.equal(get(), undefined)
})

test('a user-bound copy of the same guide keeps its own identity and cannot open mapping', async t => {
  const f = await mappingFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const { mappingSource } = await import('../src/workflows/settings.ts')
  const off = { primary: null, extras: [], winners: {} }
  await f.mounted.workflows.save('W', { library: { sources: [mappingSource], fallback: off },
    binding: { ...off, primary: mappingSource.id } }, 0)
  const messages = await f.openMapping()
  assert.ok(messages.some(m => m.source.kind === 'skill-invocation' && m.content[0].text.includes(tool)))
  assert.equal(f.ctx.tools.get(tool, f.root), undefined)
})
