import assert from 'node:assert/strict'
import test from 'node:test'
import { mappingFixture } from './fixtures/mapping.mjs'
import { actualAgent, loadSDK, operator, policy, sdk, signal, teamFixture } from './fixtures/runtime-host.mjs'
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
