import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { operatorPeer } from './fixtures/peer.mjs'
import { actualAgent, createRuntime, host, loadSDK, mountedFixture, operator, policy, sdk, signal, teamFixture } from './fixtures/runtime-host.mjs'
import { createTestSession, createTestSessionStore, mountTestSession } from './fixtures/session-sdk.mjs'
import { loadStorageSdk } from './fixtures/storage-sdk.mjs'

const { TypertGatewayService } = await loadSDK('@deepseek-ai/dsh-api-gateway')
const { buildSessionHeader } = await loadSDK('@deepseek-ai/dsh-session')
const { WorkflowManager } = await import('../src/workflows/manager.ts')
const { AuthoringSessions } = await import('../src/workflows/authoring-session.ts')

// Publishing a durable workspace header and starting an Agent are distinct edges.
// Control the workspace index, cold log and Agent metadata, never the authorization result.
async function mount(t, { saved, workspacePath = '/fixture', loader } = {}) {
  if (!saved) t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const headers = new Map()
  let invalidate = () => {}
  const manager = loader && new WorkflowManager('stable', () => invalidate(), assert.fail)
  if (manager) t.after(() => manager.close())
  const f = await mountedFixture(t, { workspacePath, seedUnits: saved?.units, workflowManager: manager,
    onWorkflows: manager?.request.bind(manager),
    async configureBeforeMount(input) {
      const { ctx, agents } = input
      teamFixture(input, { enabled: false })
      createTestSessionStore(ctx)
      ctx.workspaceRegistry.add({ id: 'B', path: '/other' })
      for (const agent of agents.values()) headers.set(agent.id, agent.session.header)
      for (const row of ctx.workspaceRegistry.list()) {
        if (saved) {
          row.sessionIds = saved.rows[row.id].map(header => header.id)
          for (const header of saved.rows[row.id]) headers.set(header.id, header)
        }
        row.getSessionHeaders = () => row.sessionIds.map(id => headers.get(id))
      }
      ctx.sessionQuery.observeSession = async id => {
        const header = headers.get(id)
        if (!header) throw new Error('No such session')
        return { header, inheritedEventCount: 0, events: agents.get(id)?.session.ownEvents() ?? [], [Symbol.dispose]() {} }
      }
      if (loader) {
        ctx.provide('workingDirectory', { ensure: async agent => agent.session.header.cwd, host: () => undefined })
        await ctx.plugin((await loadSDK('@deepseek-ai/dsh-skill')).default)
        await ctx.plugin(loader)
      }
    },
  })
  const { ctx, agents } = f
  if (manager) {
    ctx.skills.registerProvider(control => {
      invalidate = control.invalidate
      return manager.provider(async () => f.mounted.workflows)
    })
    ctx.skills.register({ name: 'independent', source: 'runtime', description: 'Other provider', content: 'INDEPENDENT' })
  }
  const gateway = new TypertGatewayService(ctx, {})
  const invoke = (method, args, peer = f.peer) => gateway.invoke({
    namespace: 'workflowsControls', method, args, peer, signal: signal(),
  })
  const call = (request, peer) => invoke('authoringSession', { request }, peer)
  function publish(header) {
    const session = createTestSession(header.id, [], header, 0)
    ctx.effect(() => ctx.sessions.enter(session), 'authoring-test-session')
    ctx.sessions.announce(session)
    return session
  }
  function prepareAttachment(id, { workspaceId = 'W', ...meta } = {}) {
    t.mock.timers.tick(1)
    const row = ctx.workspaceRegistry.get(workspaceId)
    const cwd = ctx.workspaceRegistry.environments.mainDirectory(row.defaultEnvironmentId)
    assert.ok(!headers.has(id))
    const { header } = publish(buildSessionHeader(id, { cwd, ...meta }))
    headers.set(id, header)
    return () => {
      // Like WorkspaceEntity.attachSession: the durable put precedes the entity's new projection.
      const now = new Date().toISOString()
      const value = { title: row.title, defaultEnvironmentId: row.defaultEnvironmentId,
        sessionIds: [id, ...row.sessionIds], createdAt: now, updatedAt: now }
      ctx.emit('domain/changed', { domain: 'workspace', table: 'workspaces', operation: 'put', key: workspaceId, value })
      row.sessionIds = value.sessionIds
      return id
    }
  }
  const attach = (id, meta) => prepareAttachment(id, meta)()
  async function start(id, source = 'startup') {
    const header = headers.get(id)
    const agent = actualAgent(id, { parent: header.parentSession, managed: header.origin === 'subagent' })
    const descriptors = agent.session.ownEvents()
    agent.session = ctx.sessions.get(id) ?? publish(header)
    for (const event of descriptors) agent.session.append(event.type, event.data)
    agents.set(id, agent)
    await ctx.serial('agent/created', { agent, source, signal: signal() })
    return agent
  }
  return { ...f, attach, prepareAttachment, start, call, invoke,
    read: (workspaceId = 'W') => call({ action: 'read', workspaceId }),
    arm: ({ revision }, workspaceId = 'W') => call({ action: 'arm', workspaceId, revision }),
    cancel: ({ revision }) => call({ action: 'cancel', workspaceId: 'W', revision }),
    status: sessionId => call({ action: 'status', sessionId }),
    checkpoint: () => ({ units: f.snapshotUnits(), rows: structuredClone(Object.fromEntries(
      ctx.workspaceRegistry.list().map(row => [row.id, row.getSessionHeaders()]))) }),
  }
}

test('only the operator can arm a verified workspace; two pages cannot stack or cancel a stale revision', async t => {
  const f = await mount(t)
  await f.saveEnabledFixturePolicy(policy())
  const initial = await f.read()
  assert.equal(initial.pending, false)
  const request = { action: 'arm', workspaceId: 'W', revision: initial.revision }
  const other = operatorPeer(f.ctx, { id: 'other' })
  await assert.rejects(f.call(request, other))
  await assert.rejects(f.call({ action: 'status', sessionId: 'root' }, other))
  await assert.rejects(f.arm(initial, 'missing'))
  await assert.rejects(f.status('unknown'))
  // Policy delegation is retired: neither the Remote nor the model can arm a workspace that way.
  await assert.rejects(async () => f.invoke('grantPolicy', { sessionId: 'root', enabled: true, expectedRevision: 0 }))
  assert.equal(f.ctx.tools.get('workflows_controls', f.root), undefined)
  assert.ok(!sdk.ToolStep.capture(f.ctx.tools, f.root).declarations.some(tool => tool.name.includes('authoring')))
  assert.equal((await f.execute('workflows_recommendation', { request })).isError, true)
  assert.deepEqual(await f.read(), initial)

  const pages = await Promise.allSettled([f.arm(initial), f.arm(initial)])
  assert.equal(pages.filter(page => page.status === 'fulfilled').length, 1)
  assert.equal(pages.find(page => page.status === 'rejected').reason.code, 'revision-conflict')
  const pending = await f.read()
  assert.equal(pending.pending, true)
  assert.ok(pending.revision > initial.revision)
  await assert.rejects(f.cancel(initial), { code: 'revision-conflict' })
  const cancelled = await f.cancel(pending)
  assert.equal(cancelled.pending, false)
  assert.ok(cancelled.revision > pending.revision)
  await assert.rejects(f.arm(pending), { code: 'revision-conflict' })
  await f.start(f.attach('ordinary'))
  assert.notEqual((await f.status('ordinary')).active, true)
  assert.deepEqual(await f.read(), cancelled)
  await f.runtime.savePolicy(operator, policy(undefined, { skills: { enabled: false } }), 1, signal())
  await assert.rejects(f.arm(cancelled), { code: 'feature-disabled' })
})

test('only a fresh top-level header in the selected workspace consumes, even before its first Agent', async t => {
  const f = await mount(t)
  f.attach('empty') // already present at the exact millisecond the user arms
  const pending = await f.arm(await f.read())
  await f.start('empty', 'resume')
  await f.start(f.attach('elsewhere', { workspaceId: 'B', cwd: '/fixture' }))
  await f.start(f.attach('nested', { origin: 'subagent', parentSession: 'root' }))
  await f.start(f.attach('fork', { isSeeded: true })) // ordinary forks omit parentSession
  f.attach('rewound', { origin: 'rewind', parentSession: 'root', isSeeded: true })
  f.attach('side', { origin: 'side', parentSession: 'root', isSeeded: true })
  f.attach('legacy-fork', { parentSession: 'root' })
  f.attach('late-attachment', { createdAt: 1 })
  assert.deepEqual(await f.read(), pending)
  assert.equal((await f.read('B')).pending, false)
  for (const id of ['root', 'empty', 'fork', 'elsewhere']) assert.notEqual((await f.status(id)).active, true)

  f.attach('author')
  // A second page cancels immediately after the put, without waiting for the assignment write.
  const [, used] = await Promise.all([assert.rejects(f.cancel(pending), { code: 'revision-conflict' }), f.read()])
  assert.equal(used.pending, false)
  assert.equal(used.lastSessionId, 'author')
  assert.ok(used.revision > pending.revision)
  assert.equal((await f.status('author')).active, true)
  const next = await f.arm(used)
  const ordinary = await f.status('root')
  assert.notEqual(ordinary.active, true)
  assert.equal(ordinary.pending, false)
  assert.equal(ordinary.lastSessionId, undefined)
  const author = await f.start('author', 'resume')
  const child = await f.start(f.attach('writer', { parentSession: author.id, origin: 'subagent', cwd: '/checkout' }))
  const scope = await f.mounted.workflows.scope(child)
  assert.equal(scope.sessionId, 'author')
  assert.equal(scope.authoringSession, true)
  assert.deepEqual(await f.read(), next)
  await f.cancel(next)
  for (const id of ['later', 'last']) {
    await f.start(f.attach(id))
    assert.notEqual((await f.status(id)).active, true)
  }
  assert.equal((await f.status('author')).active, true)
  const { environments } = f.ctx.workspaceRegistry
  environments.unavailable = async resources => resources
  await assert.rejects(f.status('author'))
  await assert.rejects(f.read())
  assert.equal(await f.mounted.workflows.scope(author), undefined)
})

test('creation order wins over sidebar and activation order; pending and every consumed identity survive remount', async t => {
  const original = await mount(t)
  const armed = await original.arm(await original.read())
  const other = await original.arm(await original.read('B'), 'B')
  const f = await mount(t, { saved: original.checkpoint() })
  assert.deepEqual(await f.read(), armed)
  f.attach('earliest')
  f.attach('newer')
  const workspace = f.ctx.workspaceRegistry.get('W')
  workspace.sessionIds = workspace.sessionIds.toReversed()
  const [newer, earliest, outside] = await Promise.all([
    f.start('newer'), f.start('earliest'), f.start(f.attach('outside', { workspaceId: 'B' })),
  ])
  assert.notEqual((await f.mounted.workflows.scope(newer)).authoringSession, true)
  for (const agent of [earliest, outside]) assert.equal((await f.mounted.workflows.scope(agent)).authoringSession, true)
  const first = await f.read()
  assert.equal(first.lastSessionId, earliest.id)
  assert.equal((await f.read('B')).lastSessionId, outside.id)
  assert.ok((await f.read('B')).revision > other.revision)
  await f.arm(first)
  await f.start(f.attach('second'))
  assert.equal((await f.read()).lastSessionId, 'second')

  const restored = await mount(t, { saved: f.checkpoint() })
  for (const id of ['earliest', 'second', 'outside']) {
    assert.equal((await restored.status(id)).active, true)
    const resumed = await restored.start(id, 'resume')
    assert.equal((await restored.mounted.workflows.scope(resumed)).authoringSession, true)
  }
  assert.notEqual((await restored.status('newer')).active, true)
  await restored.start(restored.attach('ordinary'))
  assert.notEqual((await restored.status('ordinary')).active, true)
  assert.equal((await restored.read()).pending, false)
})

test('a different creation under an old id cannot borrow the marker or any old authorization', async t => {
  const before = await mount(t)
  await before.arm(await before.read())
  before.attach('author')
  assert.equal((await before.status('author')).active, true)
  const saved = before.checkpoint()
  const replacement = saved.rows.W.find(header => header.id === 'author')
  replacement.createdAt++
  const f = await mount(t, { saved })
  assert.equal((await f.read()).lastSessionId, undefined)
  await assert.rejects(f.status('author'), { code: 'access-denied' })
  const agent = await f.start('author', 'resume')
  assert.equal(await f.mounted.workflows.scope(agent), undefined)
})

for (const cold of [false, true]) test(`a known author moved into a waiting workspace cannot consume or suspend it (cold: ${cold})`, async t => {
  const a = await mount(t)
  const pending = await a.arm(await a.read('B'), 'B')
  await a.arm(await a.read())
  await a.start(a.attach('writer'))
  assert.equal((await a.status('writer')).active, true)
  const from = a.ctx.workspaceRegistry.get('W'), to = a.ctx.workspaceRegistry.get('B')
  assert.equal(from.sessionIds.shift(), 'writer')
  const now = new Date().toISOString()
  const value = { sessionIds: ['writer', ...to.sessionIds], defaultEnvironmentId: to.defaultEnvironmentId, title: 'B', createdAt: now, updatedAt: now }
  if (!cold) a.ctx.emit('domain/changed', { domain: 'workspace', table: 'workspaces', operation: 'put', key: 'B', value })
  to.sessionIds = value.sessionIds
  const b = cold ? await mount(t, { saved: a.checkpoint() }) : a
  await assert.rejects(b.status('writer'), { code: 'access-denied' })
  assert.deepEqual(await b.read('B'), pending)
  await b.start(b.attach('fresh', { workspaceId: 'B' }))
  assert.equal((await b.read('B')).lastSessionId, 'fresh')
  assert.equal((await b.status('fresh')).active, true)
  await assert.rejects(b.status('writer'), { code: 'access-denied' })
})

test('an owner cannot turn ordinary during a slow assignment in another workspace', async () => {
  const saving = Promise.withResolvers(), finish = Promise.withResolvers()
  const rows = new Map()
  const table = { entries: () => rows.entries(), get: key => rows.get(key), async put(key, value) { rows.set(key, value) },
    async update(key, fn) {
      const next = fn(rows.get(key))
      saving.resolve(); await finish.promise
      rows.set(key, next); return next
    } }
  const sessions = new AuthoringSessions(table)
  const a = { id: 'A', sessionIds: [], getSessionHeaders: () => [] }
  await sessions.settings(a, { action: 'arm', workspaceId: 'A', revision: 0 }, () => true)
  const header = buildSessionHeader('writer')
  const attaching = sessions.attached(a, header, 'new')
  await saving.promise
  const b = { id: 'B', sessionIds: ['writer'], getSessionHeaders: () => [header] }
  const rejected = assert.rejects(sessions.active(b, 'writer', header), { code: 'access-denied' })
  finish.resolve(); await attaching; await rejected
})

test('reattaching a designated identity in another workspace does not release it to ordinary supply', async t => {
  const original = await mount(t)
  await original.arm(await original.read())
  original.attach('writer')
  assert.equal((await original.status('writer')).active, true)
  const saved = original.checkpoint()
  const writer = saved.rows.W.shift()
  assert.equal(writer.id, 'writer')
  saved.rows.B.unshift(writer)
  const moved = await mount(t, { saved })
  assert.equal((await moved.read()).lastSessionId, undefined)
  assert.equal((await moved.read('B')).lastSessionId, undefined)
  await assert.rejects(moved.status('writer'), { code: 'access-denied' })
  assert.equal(await moved.mounted.workflows.scope(await moved.start('writer', 'resume')), undefined)
  saved.rows.W.unshift(saved.rows.B.shift())
  const restored = await mount(t, { saved })
  assert.equal((await restored.status('writer')).active, true)
})

test('author edit notice ignores unrelated pins and still reports a later takeover', async t => {
  const workspacePath = await mkdtemp(join(tmpdir(), 'author-notice-'))
  t.after(() => rm(workspacePath, { recursive: true, force: true }))
  await mkdir(join(workspacePath, 'draft', 'demo'), { recursive: true })
  await writeFile(join(workspacePath, 'draft', 'demo', 'SKILL.md'), 'Example')
  const f = await mount(t, { workspacePath, loader: await import('../src/loader.ts') })
  const host = f.mounted.workflows
  const binding = { primary: 'local', extras: [], winners: {}, local: { id: 'inline', name: 'Local', path: 'draft' } }
  await host.save('W', { library: (await host.read('W')).library, binding }, 0)
  await f.arm(await f.read())
  const author = await f.start(f.attach('author'))
  const prepared = await f.execute('workflows_edit', { operation: 'prepare', path: 'draft' }, author)
  assert.equal(prepared.value.state, 'ready')
  assert.equal(prepared.value.protection, 'required')
  await host.bind('root', binding, 'W')
  const notices = async step => {
    const decision = await f.ctx.waterfall('agent/pre-step', { agent: author, turn: 1, step, signal: signal(), messages: [] },
      async () => ({ kind: 'enter', messages: [] }))
    return decision.messages.filter(m => m.source?.kind === 'workflows-edit-change')
  }
  assert.deepEqual(await notices(1), [])
  const publication = { workspaceId: 'W', sessionId: 'root', action: 'publication', sourceId: 'local', revision: 1 }
  const { takeoverToken } = (await f.invoke('workflows', { request: { ...publication, operation: 'status' } })).publications.local
  await f.invoke('workflows', { request: { ...publication, operation: 'takeover', takeoverToken } })
  assert.equal((await notices(2)).length, 1)
  assert.deepEqual(await notices(3), [])
})

test('a cold header without creation evidence blocks supply and reassignment until the operator cancels', async t => {
  const before = await mount(t)
  await before.saveEnabledFixturePolicy(policy())
  await before.arm(await before.read())
  const saved = before.checkpoint()
  t.mock.timers.tick(1)
  saved.rows.W.unshift(buildSessionHeader('unwitnessed', { cwd: '/fixture' }))
  const f = await mount(t, { saved })
  await assert.rejects(f.status('unwitnessed'), { code: 'storage-uncertain' })
  const uncertain = await f.read()
  assert.equal(uncertain.pending, true)
  assert.equal(uncertain.uncertain, true)
  const agent = await f.start('unwitnessed', 'resume')
  assert.equal(await f.mounted.workflows.scope(agent), undefined)
  assert.equal(f.ctx.tools.get('workflows_record', agent), undefined)
  await f.start(f.attach('candidate'))
  const blocked = await f.read()
  assert.equal(blocked.uncertain, true)
  assert.equal(blocked.pending, true)
  assert.equal(blocked.lastSessionId, undefined)
  assert.equal((await f.cancel(blocked)).pending, false)
})

for (const probe of ['read', 'status']) {
  test(`the ${probe} suspension survives detachment, restart and a later creation`, async t => {
    const before = await mount(t)
    const pending = await before.arm(await before.read())
    const saved = before.checkpoint()
    t.mock.timers.tick(1)
    saved.rows.W.unshift(buildSessionHeader('unwitnessed', { cwd: '/fixture' }))
    const f = await mount(t, { saved })
    if (probe === 'read') assert.equal((await f.read()).uncertain, true)
    else await assert.rejects(f.status('unwitnessed'), { code: 'storage-uncertain' })
    const checkpoint = f.checkpoint()
    checkpoint.rows.W = checkpoint.rows.W.filter(h => h.id !== 'unwitnessed')
    const restored = await mount(t, { saved: checkpoint })
    const pause = await restored.read()
    assert.equal(pause.uncertain, true)
    assert.ok(pause.revision > pending.revision)
    await assert.rejects(restored.cancel(pending), { code: 'revision-conflict' })
    await restored.start(restored.attach('too-late'))
    assert.deepEqual(await restored.read(), pause)
    assert.equal((await restored.cancel(pause)).pending, false)
  })
}

test('Web startup before attach: actual workspace puts decide same-tick ownership before any prompt or read',
  { skip: !process.env.DSH_CONTROLS_HOST_ROOT && 'requires installed JSON storage' }, async t => {
    const { WorkspaceRegistry } = await loadSDK('@deepseek-ai/dsh-workspace')
    const { DomainFacility, JsonStorageBackend } = await loadStorageSdk(process.env.DSH_CONTROLS_HOST_ROOT)
    const directory = await mkdtemp(join(tmpdir(), 'authoring-workspace-'))
    t.after(() => rm(directory, { recursive: true, force: true }))
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
    const headers = new Map()
    // Both the workspace registry and plugin reopen their own SDK JSON domains.
    // Only the Session store's retained header listing and live Agent registry are in memory.
    async function withHost(check) {
      const ctx = new sdk.Context(), agents = new Map(), peer = operatorPeer(ctx)
      const backend = new JsonStorageBackend(join(directory, 'state'))
      const storage = new DomainFacility(ctx, { backend: 'json' })
      let mounted
      try {
        ctx.provide('storage', { backend: { get: () => backend } })
        ctx.provide('storageDomain', storage)
        ctx.provide('sessionPersistence', { async list() { return [...headers.values()].map(header => ({ header })) } })
        ctx.provide('sessionQuery', { async observeSession(id) {
          return { header: headers.get(id), events: [], inheritedEventCount: 0, [Symbol.dispose]() {} }
        } })
        ctx.provide('agents', { get: id => agents.get(id), list: () => [...agents.values()] })
        ctx.provide('connection', { operator: peer, rpc: { intercept() { return async () => {} } } })
        new sdk.TypertRegistry(ctx); new sdk.SystemPrompt(ctx, sdk.SystemPrompt.Config({})); new sdk.ToolsService(ctx)
        ctx.tools.setRoot(new sdk.NativeToolRegistry())
        const store = createTestSessionStore(ctx)
        await ctx.plugin(WorkspaceRegistry)
        const workspace = await ctx.workspaceRegistry.create(directory)
        mounted = await host.mountHost(ctx, { createRuntime, onWorkflows: () => assert.fail('unexpected publication') })
        const gateway = new TypertGatewayService(ctx, {})
        const call = request => gateway.invoke({ namespace: 'workflowsControls', method: 'authoringSession',
          args: { request }, peer, signal: signal() })
        const start = async (id, source = 'startup') => {
          const agent = actualAgent(id)
          agent.session = await mountTestSession(ctx, store, id, { cwd: directory })
          headers.set(id, agent.session.header)
          agents.set(id, agent)
          await ctx.serial('agent/created', { agent, source, signal: signal() })
        }
        await check({ workspace, start, call, read: () => call({ action: 'read', workspaceId: workspace.id }),
          canEdit: id => !!ctx.tools.get('workflows_edit', agents.get(id)) })
      } finally {
        try { await mounted?.dispose(); await ctx.fiber.dispose() }
        finally { await storage.closeAll(); await backend.close() }
      }
    }
    await withHost(async ({ workspace, start, call, read, canEdit }) => {
      const pending = await call({ action: 'arm', revision: (await read()).revision, workspaceId: workspace.id })
      t.mock.timers.tick(1)
      await start('not-attached')
      assert.deepEqual(await read(), pending)
      // Even with an empty prefix, the Agent's explicit resume source rules out a fresh start.
      await start('resumed', 'resume')
      await workspace.attachSession('resumed')
      const retained = await read()
      assert.equal(retained.pending, true)
      assert.notEqual(retained.uncertain, true)
      t.mock.timers.tick(1)
      await start('first')
      await start('second')
      assert.equal(headers.get('first').createdAt, headers.get('second').createdAt)
      await workspace.attachSession('first')
      await workspace.attachSession('second')
      assert.equal((await call({ action: 'status', sessionId: 'first' })).active, true)
      assert.equal(canEdit('first'), true)
      assert.equal(canEdit('second'), false)
      assert.equal(canEdit('not-attached'), false)
    })
    await withHost(async ({ workspace, call, read }) => {
      assert.deepEqual(workspace.sessionIds, ['second', 'first', 'resumed'])
      const used = await read()
      assert.equal(used.pending, false)
      assert.equal(used.lastSessionId, 'first')
      assert.equal((await call({ action: 'status', sessionId: 'first' })).active, true)
      assert.notEqual((await call({ action: 'status', sessionId: 'second' })).active, true)
      await workspace.detachSession('first')
      assert.equal((await read()).lastSessionId, undefined)
      assert.equal((await read()).pending, false)
      await assert.rejects(call({ action: 'status', sessionId: 'first' }))
    })
  })

async function firstStep(f, agent, text = '/old-main /old-extra') {
  agent.status = 'running'
  const control = signal()
  // DSH captures tool declarations before pre-step; a later filter is too late.
  const toolStep = sdk.ToolStep.capture(f.ctx.tools, agent)
  const prompt = await f.ctx.systemPrompt.assemble({ scope: agent, agent, toolStep, signal: control })
  const messages = [sdk.createUserMessage({ source: { kind: 'user' },
    content: [{ type: 'text', text }] })]
  const decision = await f.ctx.waterfall('agent/pre-step', { agent, signal: control, turn: 1, step: 1, messages },
    async () => ({ kind: 'enter', startsRequestSeries: true, messages }))
  assert.equal(decision.kind, 'enter')
  for (const message of decision.messages) agent.session.append('user/message', message, { surfaceOp: 'append' })
  const catalog = decision.messages.find(message => message.source.kind === 'skill-catalog')
  assert.ok(catalog)
  assert.notEqual(catalog.source.incomplete, true)
  return { tools: toolStep.declarations.map(tool => tool.name),
    skillFields: Object.keys(toolStep.declarations.find(tool => tool.name === 'skill').parameters.properties),
    names: catalog.source.entries.map(entry => entry.name).sort(),
    contexts: prompt.contexts.filter(section => section.name.startsWith('workflows-') && section.text !== ''),
    text: JSON.stringify(decision.messages),
  }
}

for (const kind of ['enhanced', 'native']) {
  test(`${kind} first authoring invocation after Web attaches a running ordinary session opens the next step`,
    { skip: kind === 'native' && !process.env.DSH_CONTROLS_HOST_ROOT && 'requires installed native skill loader' }, async t => {
      const loader = kind === 'native' ? await loadSDK('@deepseek-ai/dsh-tool-skill') : await import('../src/loader.ts')
      const workspacePath = await mkdtemp(join(tmpdir(), 'authoring-attachment-'))
      t.after(() => rm(workspacePath, { recursive: true, force: true }))
      const f = await mount(t, { loader, workspacePath })
      await f.mounted.workflows.setAuthoring('W', true, 0)
      // A Web session has no registered workspace until attach. Disable the fixture's
      // ordinary fallback that assigns every known Agent to W, even before the put.
      const registry = f.ctx.workspaceRegistry
      registry.resolveBySession = id => registry.list().find(row => row.sessionIds.includes(id))
      const attach = f.prepareAttachment('first')
      const editor = await f.start('first')
      assert.equal(registry.resolveBySession(editor.id), undefined)
      attach()
      assert.equal(registry.resolveBySession(editor.id)?.id, 'W')
      const request = await firstStep(f, editor, '/workflow-authoring')
      assert(!request.tools.includes('workflows_edit'))
      assert.match(request.text, /workflows_edit/)
      assert.ok(sdk.ToolStep.capture(f.ctx.tools, editor).declarations.some(d => d.name === 'workflows_edit'))
      const result = await f.execute('workflows_edit', { operation: 'resolve', path: 'draft' }, editor)
      assert.equal(result.value?.protection, 'not_required')
    })

  test(`${kind} direct authoring invocation admits just its own live editor, never the catalog or a matching shadow`,
    { skip: kind === 'native' && !process.env.DSH_CONTROLS_HOST_ROOT && 'requires installed native skill loader' }, async t => {
      const loader = kind === 'native' ? await loadSDK('@deepseek-ai/dsh-tool-skill') : await import('../src/loader.ts')
      const workspacePath = await mkdtemp(join(tmpdir(), 'authoring-invocation-'))
      t.after(() => rm(workspacePath, { recursive: true, force: true }))
      const f = await mount(t, { loader, workspacePath })
      const name = 'workflow-authoring', edit = 'workflows_edit'
      const editor = await f.start(f.attach('editor')), other = await f.start(f.attach('other'))
      await f.mounted.workflows.setAuthoring('W', true, 0)
      const lookup = { scope: editor, cwd: workspacePath }
      const definition = await f.ctx.skills.get(name, lookup)
      assert.equal(definition.provider, 'dsh-workflows')
      const visible = agent => sdk.ToolStep.capture(f.ctx.tools, agent).declarations.some(d => d.name === edit)
      const args = { operation: 'resolve', path: 'draft' }
      assert.equal(visible(editor), false)
      await assert.rejects(f.ctx.tools.get(edit).execute(args, { agent: editor, signal: signal() }))
      const remove = f.ctx.skills.register({ ...definition })
      const shadow = await firstStep(f, other, '/' + name)
      assert.match(shadow.text, /workflows_edit/)
      assert.equal(visible(other), false)
      remove()
      const step = await firstStep(f, editor, 'Please use /workflow-authoring')
      assert.ok(!step.tools.includes(edit))
      assert.match(step.text, /workflows_edit/)
      assert.equal(visible(editor), true)
      assert.equal(visible(other), false)
      const copied = await f.start(f.attach('copied'))
      const original = editor.session.ownEvents().find(e => e.type === 'user/message' && e.data.source.kind === 'skill-invocation')
      copied.session.append('user/message', original.data, { surfaceOp: 'append' })
      assert.equal(visible(copied), false)
      assert.equal((await f.execute(edit, args, editor)).value.protection, 'not_required')
      const captured = f.ctx.tools.get(edit, editor)
      const revoked = await f.start(f.attach('revoked'))
      await firstStep(f, revoked, '/' + name)
      assert.equal(visible(revoked), true)
      const registry = f.ctx.workspaceRegistry, resolve = registry.resolveBySession.bind(registry)
      registry.resolveBySession = id => id === revoked.id ? undefined : resolve(id)
      assert.equal(visible(revoked), false)
      await assert.rejects(captured.execute(args, { agent: revoked, signal: signal() }))
      const replace = f.ctx.skills.register({ ...definition })
      assert.equal(visible(editor), false, 'a new winner withdraws the declaration before any attempted call')
      await assert.rejects(captured.execute(args, { agent: editor, signal: signal() }))
      replace()
      assert.equal(visible(editor), false)
      const enabled = await f.start(f.attach('enabled'))
      await firstStep(f, enabled, '/' + name)
      assert.equal(visible(enabled), true)
      await f.mounted.workflows.setAuthoring('W', false, 1)
      assert.equal(visible(enabled), false)
      await assert.rejects(captured.execute(args, { agent: enabled, signal: signal() }))
    })

  test(`${kind} first step: an author and its child are isolated without changing ordinary sessions or edit protection`,
    { skip: kind === 'native' && !process.env.DSH_CONTROLS_HOST_ROOT && 'requires installed native skill loader' }, async t => {
      const workspacePath = await mkdtemp(join(tmpdir(), 'authoring-session-'))
      t.after(() => rm(workspacePath, { recursive: true, force: true }))
      const sources = []
      for (const id of ['main', 'extra']) {
        const path = join(workspacePath, id), name = 'old-' + id
        await mkdir(join(path, name), { recursive: true })
        await writeFile(join(path, name, 'SKILL.md'), [
          '---', `name: ${name}`, `description: LEGACY_DESCRIPTION_${id}`, 'metadata:',
          '  dsh-workflows-role-context: LEGACY_ROLE', '---', `LEGACY_BODY_${id}`,
        ].join('\n'))
        sources.push({ id, path, name: 'LEGACY_COLLECTION_' + id })
      }
      const loader = kind === 'native' ? await loadSDK('@deepseek-ai/dsh-tool-skill') : await import('../src/loader.ts')
      const f = await mount(t, { workspacePath, loader })
      await f.runtime.savePolicy(operator, policy(), 0, signal())
      const host = f.mounted.workflows
      const settings = await host.save('W', { library: { sources, fallback: { primary: null, extras: [], winners: {} } },
        binding: { primary: 'main', extras: ['extra'], winners: {} } }, 0)
      assert.equal(settings.authoringEnabled, false)
      const ordinary = async agent => {
        const step = await firstStep(f, agent)
        assert.ok(!step.tools.includes('workflows_edit'))
        assert.deepEqual(step.names, ['independent', 'old-extra', 'old-main', 'workflows-mapping'])
        assert.ok(!step.tools.includes('workflows_controls') && !step.tools.includes('workflows_record'))
        assert.ok(!step.tools.includes('workflows_role'))
        assert.doesNotMatch(step.text, /LEGACY_ROLE/)
        assert.ok(!step.tools.includes('workflows_mapping'))
        for (const tool of ['skill', 'workflows_recommendation', 'workflows_skill_use']) {
          assert.ok(step.tools.includes(tool), tool)
        }
        assert.match(step.text, /LEGACY_COLLECTION_main/)
        assert.match(step.text, /LEGACY_BODY_extra/)
        assert.equal((await f.execute('skill', { name: 'old-main' }, agent)).value.content, 'LEGACY_BODY_main')
      }
      const older = await f.start(f.attach('older'))
      await ordinary(older)
      assert.equal((await f.execute('workflows_role', { request: { action: 'select', skill: 'old-main' } }, older)).isError, true)
      const pin = await host.session('older', 'W')
      assert.equal(pin.sessionMode, 'follow')
      await f.arm(await f.read())
      const author = await f.start(f.attach('author'))
      const child = await f.start(f.attach('author-child', { origin: 'subagent', parentSession: 'author' }))
      for (const agent of [author, child]) {
        const step = await firstStep(f, agent)
        assert.deepEqual(step.tools.filter(name => name.startsWith('workflows_')), agent === author ? ['workflows_edit'] : [])
        assert.ok(step.tools.includes('skill'))
        assert.deepEqual(step.names, ['independent', 'workflow-authoring'])
        assert.deepEqual(step.skillFields, ['name'])
        assert.deepEqual(step.contexts, [])
        assert.doesNotMatch(step.text, /LEGACY_|workflows-identity|workflows-controls|workflows-personal-role|workflows-skill-use/)
        for (const name of ['old-main', 'old-extra']) {
          const denied = await f.execute('skill', { name }, agent)
          assert.equal(denied.isError, true)
          assert.doesNotMatch(JSON.stringify(denied), /LEGACY_/)
        }
        assert.equal((await f.execute('skill', { name: 'independent' }, agent)).value.content, 'INDEPENDENT')
        assert.equal((await f.execute('skill', { name: 'workflow-authoring' }, agent)).value.provider, 'dsh-workflows')
        assert.deepEqual(Object.keys(f.ctx.tools.get('skill', agent).parameters.properties), ['name'])
      }
      const resolve = (agent, path) => f.execute('workflows_edit', { operation: 'resolve', path }, agent)
      assert.equal((await resolve(child, 'main')).isError, true)
      assert.equal((await resolve(author, 'draft')).value.protection, 'not_required')
      assert.deepEqual((await resolve(author, 'main')).value, { protection: 'required', sourceIds: ['main'] })
      assert.equal(await host.session('author', 'W'), undefined)
      await ordinary(await f.start(f.attach('later')))
      assert.deepEqual(await host.read('W'), settings)
      assert.deepEqual(await host.session('older', 'W'), pin)
      assert.equal((await f.execute('skill', { name: 'old-main' }, older)).value.content, 'LEGACY_BODY_main')
      assert.equal((await f.status('author')).active, true)

      await f.runtime.savePolicy(operator, policy(undefined, { skills: { enabled: false } }), 1, signal())
      assert.equal((await resolve(author, 'draft')).isError, true)
      for (const name of ['workflow-authoring', 'old-main', 'old-extra']) {
        assert.equal((await f.execute('skill', { name }, author)).isError, true)
      }
      assert.equal((await f.execute('skill', { name: 'independent' }, author)).value.content, 'INDEPENDENT')
    })
}
