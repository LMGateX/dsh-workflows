import { fakeWorkspaceRegistry } from './fixtures/workspace-registry.mjs'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { registerHooks, createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { isAbsolute, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import ts from 'typescript'
import { operatorPeer } from './fixtures/peer.mjs'
import { createTestSessionStore, mountTestSession } from './fixtures/session-sdk.mjs'
import { executeModelTool, executeRegistryTool } from './fixtures/nested-tool.mjs'

// Explicit installed-SDK probes: no profile, GUI, server, AgentLoop or model.
const sourceRoot = new URL('../src/', import.meta.url).href
const hostRoot = process.env.DSH_CONTROLS_HOST_ROOT
const options = { skip: !hostRoot && 'set DSH_CONTROLS_HOST_ROOT for installed-host mechanical probes' }
let api, sdk, load
if (hostRoot) {
  assert(isAbsolute(hostRoot))
  const hostRequire = createRequire(pathToFileURL(join(hostRoot, 'package.json')))
  registerHooks({
    resolve(specifier, context, next) {
      if (context.parentURL?.startsWith(sourceRoot) && specifier.startsWith('.')) specifier = specifier.endsWith('.js') ? specifier.slice(0, -3) + '.ts' : specifier
      if ((specifier.startsWith('@deepseek-ai/') || specifier === 'zod') && context.parentURL?.startsWith(sourceRoot)) return { url: pathToFileURL(hostRequire.resolve(specifier)).href, shortCircuit: true }
      return next(specifier, context)
    },
    load(url, context, next) {
      if (url.startsWith(sourceRoot) && url.endsWith('.ts')) return { format: 'module', source: ts.transpileModule(readFileSync(new URL(url), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText, shortCircuit: true }
      return next(url, context)
    },
  })
  api = await import('../src/host.ts')
  load = name => import(pathToFileURL(hostRequire.resolve(name)).href)
  sdk = { ...await load('@deepseek-ai/cordis'), ...await load('@deepseek-ai/dsh-typert-registry'), ...await load('@deepseek-ai/dsh-api-gateway'), ...await load('@deepseek-ai/dsh-storage-domain'), ...await load('@deepseek-ai/dsh-tools'), ...await load('@deepseek-ai/dsh-session-store'), ...await load('@deepseek-ai/dsh-util-values'), ...await load('@deepseek-ai/dsh-system-prompt'), ...await load('@deepseek-ai/dsh-llm') }
}
const signal = () => new AbortController().signal
function agent(id = 'owner', origin, parentSession) {
  const descriptor = { type: 'subagent/descriptor', data: { version: 3, mode: 'continuable', provider: 'spawn', label: 'fixture' } }
  const header = { id, version: 4, createdAt: 0, cwd: '/fixture', isSeeded: false, ...(origin ? { origin } : {}), ...(parentSession ? { parentSession } : {}) }
  return { id, session: { header, ownEvents: () => origin ? [descriptor] : [] } }
}
function authorityFixture() {
  const owner = agent(), child = agent('child', 'subagent', owner.id), fork = agent('fork', undefined, owner.id)
  const agents = new Map([[owner.id, owner], [child.id, child], [fork.id, fork]])
  const workspace = { id: 'W', path: '/fixture', title: 'Fixture', sessionIds: ['owner', 'fork', 'cold'] }
  let saved, grant, observed = 0, released = 0
  const ctx = { agents: { get: id => agents.get(id) }, connection: { operator: { id: 'operator' } }, workspaceRegistry: fakeWorkspaceRegistry([workspace], id => agents.has(id)),
    sessionQuery: { async observeSession(id) { observed++; assert.equal(id, 'cold'); return { header: { ...child.session.header, id: 'cold' }, inheritedEventCount: 1, events: [{ type: 'subagent/descriptor', data: { version: 99 } }, ...child.session.ownEvents()], [Symbol.dispose]() { released++ } } } } }
  const storage = { async read() { return saved } }
  const grants = { async read() { return grant }, async compareAndSwap(expected, next) { if ((grant?.revision ?? 0) !== expected) return false; grant = next; return true } }
  return { ctx, owner, child, fork, agents, storage, grants, setSaved(value) { saved = value }, get observed() { return observed }, get released() { return released } }
}
test('host caller identity requires actual invocation operator or exact live Agent', options, () => {
  const f = authorityFixture()
  assert.throws(() => api.operatorCaller(f.ctx), { code: 'access-denied' })
  f.ctx.invocation = { peer: { id: 'stranger' }, signal: signal() }
  assert.throws(() => api.operatorCaller(f.ctx), { code: 'access-denied' })
  f.ctx.invocation = { peer: f.ctx.connection.operator, signal: signal() }
  assert.deepEqual(api.operatorCaller(f.ctx), { kind: 'user', principalId: 'user:operator', sessionId: null })
  assert.deepEqual(api.agentCaller(f.ctx, f.owner), { kind: 'agent', principalId: 'agent:owner', sessionId: 'owner' })
  assert.throws(() => api.agentCaller(f.ctx, { ...f.owner }), { code: 'access-denied' })
  assert.throws(() => api.agentCaller(f.ctx), { code: 'access-denied' })
})
test('operator identity accepts the alpha.3+ browserPeer spelling and fails closed without one', options, () => {
  const f = authorityFixture()
  // 0.2.1-alpha.3 replaced connection.operator with the owner Peer every browser request speaks for.
  f.ctx.connection = { browserPeer: { id: 'operator' } }
  f.ctx.invocation = { peer: { id: 'operator' }, signal: signal() }
  assert.deepEqual(api.connectionOperatorPeer(f.ctx), { id: 'operator' })
  assert.deepEqual(api.operatorCaller(f.ctx), { kind: 'user', principalId: 'user:operator', sessionId: null })
  assert.equal(api.createHostAuthority(f.ctx, f.storage, f.grants).operatorPrincipal, 'user:operator')
  f.ctx.invocation = { peer: { id: 'stranger' }, signal: signal() }
  assert.throws(() => api.operatorCaller(f.ctx), { code: 'access-denied' })
  // A host exposing neither spelling fails closed with a diagnosable code instead of a TypeError.
  f.ctx.connection = {}
  assert.throws(() => api.connectionOperatorPeer(f.ctx), { code: 'feature-disabled' })
  assert.throws(() => api.createHostAuthority(f.ctx, f.storage, f.grants), { code: 'feature-disabled' })
})
test('owner credential Peer is authorized independently of the in-process browserPeer identity', options, async t => {
  const { Peer } = await load('@deepseek-ai/dsh-client-connection')
  const ctx = new sdk.Context(), f = authorityFixture()
  const browserPeer = new Peer(ctx, { principal: { kind: 'owner' } })
  const credentialPeer = new Peer(ctx, { principal: { kind: 'owner' }, interactions: 'none' })
  t.after(() => Promise.all([browserPeer.dispose(), credentialPeer.dispose()]))
  f.ctx.connection = { browserPeer }
  const { operatorPrincipal } = api.createHostAuthority(f.ctx, f.storage, f.grants)
  assert.notEqual(credentialPeer.id, browserPeer.id)
  assert.throws(() => api.operatorCaller(f.ctx), { code: 'access-denied' })
  f.ctx.invocation = { peer: credentialPeer, signal: signal() }
  assert.deepEqual(api.operatorCaller(f.ctx), { kind: 'user', principalId: operatorPrincipal, sessionId: null })
  f.ctx.invocation = { peer: { id: browserPeer.id, principal: { kind: 'viewer' }, signal: signal() }, signal: signal() }
  assert.throws(() => api.operatorCaller(f.ctx), { code: 'access-denied' }, 'matching a Peer id cannot grant operator authority')
  f.ctx.invocation = { peer: { id: browserPeer.id, signal: signal() }, signal: signal() }
  assert.throws(() => api.operatorCaller(f.ctx), { code: 'access-denied' }, 'missing host principal is not operator authority')
  const revoked = new Error('credential revoked')
  f.ctx.invocation = { peer: { id: credentialPeer.id, principal: credentialPeer.principal, signal: AbortSignal.abort(revoked) }, signal: signal() }
  assert.throws(() => api.operatorCaller(f.ctx), error => error === revoked)
})

test('owner classifier keeps ordinary forks independent and cold child own descriptor authoritative', options, async () => {
  const f = authorityFixture(), port = api.createHostAuthority(f.ctx, f.storage, f.grants)
  assert.deepEqual(await port.authority.resolveSession('owner'), { kind: 'owner', controlWorkspaceId: 'W' })
  assert.deepEqual(await port.authority.resolveSession('fork'), { kind: 'owner', controlWorkspaceId: 'W' })
  assert.deepEqual(await port.authority.resolveSession('child'), { kind: 'managed-child', parentSessionId: 'owner' })
  assert.deepEqual(await port.authority.resolveSession('cold'), { kind: 'managed-child', parentSessionId: 'owner' })
  assert.equal(f.observed, f.released)
  assert.equal(api.classifySession({ header: { ...f.child.session.header, parentSession: undefined }, events: f.child.session.ownEvents(), live: true }), undefined)
  assert.equal(api.classifySession({ header: f.child.session.header, events: [], live: true }), undefined)
})
test('first attachment uses membership, and changing the primary folder invalidates an in-flight directory check', options, async () => {
  const f = authorityFixture()
  const registry = f.ctx.workspaceRegistry = fakeWorkspaceRegistry([
    { id: 'A', path: '/fixture' }, { id: 'B', path: '/different', sessionIds: ['fork'] },
  ])
  const { authority } = api.createHostAuthority(f.ctx, f.storage, f.grants)
  assert.equal(await authority.resolveSession('owner'), undefined)
  assert.deepEqual(await authority.resolveSession('fork'), { kind: 'owner', controlWorkspaceId: 'B' })
  const check = authority.verifyWorkspace('B')
  registry.environments.mainDirectory = () => '/changed'
  assert.equal(await check, false)
})
test('original WorkspaceId survives registration removal but unregistered roots never create workspace', options, async () => {
  const f = authorityFixture(), port = api.createHostAuthority(f.ctx, f.storage, f.grants)
  f.setSaved({ schemaVersion: 1, revision: 1, policy: { revision: 0, extensionEnabled: false, defaults: {}, workspaceOverrides: {} }, instances: [{ instrumentInstanceId: 'I', ownerSessionId: 'owner', controlWorkspaceId: 'W' }], associations: [{ sessionId: 'owner', instrumentInstanceId: 'I', parentSessionId: null }] })
  f.ctx.workspaceRegistry.resolveBySession = () => { throw new Error('must not reselect original workspace') }
  f.ctx.workspaceRegistry.get = () => undefined
  assert.deepEqual(await port.authority.resolveSession('owner'), { kind: 'owner', controlWorkspaceId: 'W' })
  assert.equal(await port.authority.verifyWorkspace('W'), false)
})
test('policy writes default denied for agents, exact operator grants are revisioned and revocable', options, async () => {
  const f = authorityFixture(), port = api.createHostAuthority(f.ctx, f.storage, f.grants)
  await port.authority.authorizePolicy('agent:owner', 'read')
  await assert.rejects(port.authority.authorizePolicy('agent:owner', 'write'), { code: 'access-denied' })
  await f.grants.compareAndSwap(0, { schemaVersion: 1, revision: 1, grants: [{ sessionId: 'owner', enabled: true }] })
  await port.authority.authorizePolicy('agent:owner', 'write')
  await assert.rejects(port.authority.authorizeSession('agent:owner', 'fork', 'read'), { code: 'access-denied' })
  await f.grants.compareAndSwap(1, { schemaVersion: 1, revision: 2, grants: [{ sessionId: 'owner', enabled: false }] })
  await assert.rejects(port.authority.authorizePolicy('agent:owner', 'write'), { code: 'access-denied' })
})
const collaborationPolicy = { revision: 0, extensionEnabled: true, defaults: {}, workspaceOverrides: { W: { workspace: { enabled: true } } } }
const enabledUnits = (seedUnits = new Map()) => new Map([...seedUnits, ['workflows_controls', new Map([['state', { schemaVersion: 1, revision: 0, policy: collaborationPolicy, instances: [], associations: [] }]])]])
async function assembly(t, runtimeExtras = {}, factorySetup, seedUnits = new Map(), connectionShape = 'operator') {
  const ctx = new sdk.Context(), f = authorityFixture()
  const operator = operatorPeer(ctx)
  const connection = { rpc: { intercept() { return async () => {} } } }
  ctx.provide('connection', connectionShape === 'browserPeer' ? { ...connection, browserPeer: operator } : { ...connection, operator })
  ctx.provide('agents', { get: id => f.agents.get(id), list: () => [...f.agents.values()] })
  ctx.provide('workspaceRegistry', f.ctx.workspaceRegistry)
  ctx.provide('sessionQuery', f.ctx.sessionQuery)
  new sdk.TypertRegistry(ctx)
  new sdk.SystemPrompt(ctx, sdk.SystemPrompt.Config({}))
  new sdk.ToolsService(ctx)
  const { NativeToolRegistry } = await load('@deepseek-ai/dsh-tools/pipeline')
  ctx.tools.setRoot(new NativeToolRegistry())
  const units = new Map([...seedUnits].map(([name, rows]) => [name, new Map(rows)]))
  const backend = { kv: { async open(descriptor) {
    let rows = units.get(descriptor.name); if (!rows) { rows = new Map(); units.set(descriptor.name, rows) }
    return { async loadAll() { return { global: null, tables: { records: Object.fromEntries(rows) } } }, async putRecord(table, key, value) { assert.equal(table, 'records'); rows.set(key, structuredClone(value)) }, async deleteRecord(table, key) { rows.delete(key) }, async close() {} }
  } } }
  ctx.provide('storage', { backend: { get: () => backend } })
  const domainFacility = new sdk.DomainFacility(ctx, { backend: 'fixture' })
  ctx.provide('storageDomain', domainFacility)
  const calls = [], events = []
  const owned = api.makeSnapshotMessage('plugin snapshot')
  let permissionTail = Promise.resolve()
  const runtime = {
    serializePolicyPermission(effect) { const result = permissionTail.then(effect); permissionTail = result.catch(() => {}); return result },
    async readPolicy(caller) { calls.push(caller); return units.get('workflows_controls')?.get('state')?.policy ?? { revision: 0, extensionEnabled: false, defaults: {}, workspaceOverrides: {} } },
    async savePolicy(caller, intent, expectedRevision) { calls.push(caller); return { ...intent, revision: expectedRevision + 1 } },
    async readSession(caller, sessionId) { calls.push(caller); return { sessionId, capabilities: api.HOST_CAPABILITIES } },
    async withSupervisionOwner(caller, sessionId, control, read) {
      control.throwIfAborted()
      assert.equal(caller.kind, 'user'); assert.equal(sessionId, f.owner.id)
      return read(f.owner.id)
    },
    // Explicit current-only Host facade fixture. Production has its own actual-runtime seam tests.
    async readModelIdentity(caller, sessionId) { return { caller, sessionId, instance: { instrumentInstanceId: 'I', ownerSessionId: 'owner', controlWorkspaceId: 'W' }, scope: { kind: 'coordinator' } } },
    async readModelCurrent(caller, sessionId) { return { ...await this.readModelIdentity(caller, sessionId), policy: { configurationRevision: 0 }, revisions: {}, records: null, windows: null, nativeCount: null, collections: {} } },
    async readModelSource(caller, sessionId, selector) { const current = await this.readSession(caller, sessionId); return { identity: await this.readModelIdentity(caller, sessionId), source: { ...selector, sourceVersion: '0', value: current.policy ?? { extensionEnabled: true, workspaceEnabled: true } } } },
    async applyInstrument(caller, sessionId, command) { return { sessionId, author: caller, command } },
    async applyTicketWindow(caller, sessionId, command) { return { sessionId, command } },
    async resourceAction(caller, sessionId, request) { return { sessionId, request } },
    async created() {}, async observe(event) { events.push(event) }, async preStep() { return [owned] },
    async postExecute() {}, context() { return '' }, async dispose() { events.push({ kind: 'runtime-dispose' }) }, ...runtimeExtras,
  }
  const mounted = await api.mountHost(ctx, { createRuntime: async ports => (await factorySetup?.(ports, runtime, ctx, f.owner)) ?? runtime })
  const gateway = new sdk.TypertGatewayService(ctx, {})
  t.after(async () => {
    try { await mounted.dispose(); await domainFacility.closeAll() } finally { await ctx.fiber.dispose() }
  })
  const invoke = (method, args = {}, peer = operator) => gateway.invoke({ namespace: 'workflowsControls', method, args, peer, signal: signal() })
  return { ctx, mounted, gateway, invoke, calls, events, owner: f.owner, owned, units, runtime }
}
const collaborationAssembly = (t, runtimeExtras, factorySetup, seedUnits, connectionShape) => assembly(t, runtimeExtras, factorySetup, enabledUnits(seedUnits), connectionShape)

test('host mount derives the same operator principal from the alpha.3+ browserPeer spelling', options, async t => {
  const f = await collaborationAssembly(t, {}, undefined, new Map(), 'browserPeer')
  assert.equal((await f.invoke('readPolicy')).revision, 0)
  assert.equal(f.calls[0].principalId, 'user:operator')
  assert.equal((await executeModelTool(f.ctx, { name: 'workflows_controls', arguments: { request: { action: 'read' } }, callId: 'browser-peer-call', agent: f.owner, signal: signal() }, load)).isError, false)
})
test('mounted Remote accepts a distinct owner credential and observes its revocation', options, async t => {
  const { Peer } = await load('@deepseek-ai/dsh-client-connection')
  const f = await assembly(t, {}, undefined, new Map(), 'browserPeer')
  const credential = new Peer(f.ctx, { principal: { kind: 'owner' }, interactions: 'none' })
  t.after(() => credential.dispose())
  assert.notEqual(credential.id, f.ctx.connection.browserPeer.id)
  assert.equal((await f.invoke('readPolicy', {}, credential)).revision, 0)
  assert.equal(f.calls[0].principalId, 'user:operator')

  const entered = Promise.withResolvers(), released = Promise.withResolvers()
  f.runtime.readPolicy = async (_, control) => {
    entered.resolve(control)
    await released.promise
    control.throwIfAborted()
    return { revision: 0, extensionEnabled: false, defaults: {}, workspaceOverrides: {} }
  }
  const outcome = f.invoke('readPolicy', {}, credential).then(value => ({ value }), error => ({ error }))
  const control = await entered.promise
  try { await credential.dispose() } finally { released.resolve() }
  assert.equal(control.aborted, true, 'the in-flight Remote loses authority when its credential Peer is revoked')
  assert.ok((await outcome).error)
})

test('mounted record description narrows new questions without rejecting legacy closeout', options, async t => {
  const f = await assembly(t)
  const description = f.ctx.tools.get('workflows_record').description
  assert.match(description, /New decisions: genuine unresolved user questions only, pending=true and addressee.kind=user/)
  assert.doesNotMatch(description, /spec[/]ADR|maintainer-provided read-only runtime/)
  assert.match(description, /same decisionId/)
  assert.match(description, /authenticated author stays agent/)
  assert.match(description, /Partial[/]skipped[/]cancelled[/]silent replies are not approval/)
  assert.match(description, /pending=false requires explicit real resolution/)
  assert.match(description, /Preserve existing awaitingImplementation=true/)
  assert.match(description, /raw compatibility markers, not unfinished-task totals/)
  assert.match(description, /handoff is not completion/)
  assert.match(description, /Legacy agent[/]unspecified[/]missing-addressee updates remain legal; OFF allows old-record closeout, no new records/)
  const request = f.ctx.tools.get('workflows_record').parameters.properties.request
  const apply = request.oneOf.find(row => row.properties.action.const === 'apply')
  const put = apply.properties.command.oneOf.find(row => row.properties.action.const === 'put-decision')
  assert.equal(put.properties.decisionId.type, 'string')
  assert.deepEqual(put.properties.value.required, ['question', 'status'])
  for (const [name, type] of Object.entries({ question: 'string', status: 'string', pending: 'boolean', awaitingImplementation: 'boolean' }))
    assert.equal(put.properties.value.properties[name].type, type, name)
  assert.match(description, /Output schemaVersion:2/)
})

test('actual Cordis/Typert gateway dispatches strict bound Remote and rejects forged operator/unknown fields', options, async t => {
  const f = await assembly(t)
  assert.equal((await f.invoke('readPolicy')).revision, 0)
  assert.equal(f.calls[0].principalId, 'user:operator')
  await assert.rejects(f.invoke('readPolicy', {}, operatorPeer(f.ctx, { id: 'stranger' })), { code: 'access-denied' })
  const viewer = operatorPeer(f.ctx, { id: 'non-operator' })
  for (const method of ['readLoader', 'readLoaderImpact', 'saveLoader']) {
    await assert.rejects(f.invoke(method, method === 'saveLoader' ? { next: true } : {}, viewer), { code: 'access-denied' })
  }
  await assert.rejects(f.invoke('readPolicy', { principal: 'user:operator' }))
  await assert.rejects(f.invoke('savePolicy', { intent: { extensionEnabled: true, defaults: { workspace: { enabled: true },}, workspaceOverrides: {}, principal: 'fake' }, expectedRevision: 0 }))
  assert.equal((await f.invoke('readSession', { sessionId: 'owner' })).sessionId, 'owner')
  assert.equal(f.units.size, 4, 'mount opens only the documents it reads')
  assert.deepEqual([...f.units.keys()].sort(), ['workflows_authoring_sessions', 'workflows_controls', 'workflows_policy_grants', 'workflows_supervision_config'])
  assert.equal(await f.mounted.ports.instrumentStorage.read('missing'), undefined)
  assert.equal(await f.mounted.ports.windowStorage.read('missing'), undefined)
  assert.equal(await f.mounted.ports.resourceStorage.read(), undefined)
  assert.equal(f.units.size, 7, 'the first session reads open the remaining domains')
  assert.equal(await f.mounted.ports.resourceLifecycle.verifyInitialBinding(), false)
  assert.deepEqual(await f.mounted.ports.resourceLifecycle.closeEntrypoints(), { closed: false, nativeColdResumeClosed: false })
})
test('a failing post-execute observation never replaces the native tool result', options, async t => {
  const observed = []
  const f = await collaborationAssembly(t, { async postExecute(caller, exec, result) {
    observed.push([caller.sessionId, exec.name, result.value])
    throw new Error('observer exploded')
  } })
  const peer = sdk.createUserMessage({ content: [{ type: 'text', text: 'peer survives a failed observation' }], source: { kind: 'user' } })
  f.ctx.on('tools/post-execute', async (_exec, _result, next) => ({ ...await next(), additionalContexts: [peer] }))
  for (const name of ['create_worktree', 'enter_worktree']) {
    const value = `native result of ${name}`
    f.ctx.tools.register(sdk.defineTool({ name, description: 'Synthetic native worktree tool', parameters: {},
      output: { schema: { type: 'string' }, render: (_, text) => [{ type: 'text', text }] }, async execute() { return value },
    }))
    const result = await executeModelTool(f.ctx, { name, arguments: {}, callId: 'observer-failure-' + name, agent: f.owner, signal: signal() }, load)
    assert.equal(result.isError, false)
    assert.equal(result.value, value, 'observer failure must preserve the native typed result')
    assert.deepEqual(result.content, [{ type: 'text', text: value }])
    assert.deepEqual(result.additionalContexts, [peer])
  }
  assert.deepEqual(observed, ['create_worktree', 'enter_worktree'].map(name => [f.owner.id, name, `native result of ${name}`]),
    'both native worktree results actually reached the throwing runtime observer')
})

test('PTC-style post-execute passes peer contexts through without publishing or observing unrelated tools', options, async t => {
  const observed = []
  const f = await collaborationAssembly(t, { async postExecute(_, exec) { observed.push(exec.name) } })
  const result = Object.freeze({ isError: false, value: null, content: [] })
  const peer = sdk.createUserMessage({ content: [{ type: 'text', text: 'peer context' }], source: { kind: 'peer-fixture' } })
  const peerDecision = Object.freeze({ kind: 'accept', additionalContexts: Object.freeze([peer]) })
  for (const [name, agent] of [['read', f.owner], ['run_code', f.owner], ['enter_worktree', undefined]]) {
    const decision = await f.ctx.waterfall('tools/post-execute', { agent, signal: signal(), name, callId: 'nested-' + name }, result, async () => peerDecision)
    assert.equal(decision, peerDecision)
    assert.deepEqual(result, { isError: false, value: null, content: [] })
  }
  assert.deepEqual(observed, [], 'no observation for benign tools or an unattributed worktree result')
})

test('actual registry native/nested tool execution authenticates caller and cannot self-grant policy', options, async t => {
  const f = await collaborationAssembly(t)
  const execute = (name, args, agent = f.owner) => executeModelTool(f.ctx, { name, arguments: args, callId: 'fixture-call', agent, signal: signal() }, load)
  assert.equal((await execute('workflows_controls', { request: { action: 'read' } })).isError, false)
  assert.equal((await execute('workflows_controls', { request: { action: 'save', intent: { extensionEnabled: true, defaults: { workspace: { enabled: true },}, workspaceOverrides: {} }, expectedRevision: 0 } })).isError, true)
  assert.equal((await execute('workflows_record', { request: { action: 'read', principal: 'user:operator' } })).isError, true)
  const noCaller = await executeRegistryTool(f.ctx, { name: 'workflows_controls', arguments: { request: { action: 'read' } }, callId: 'no-caller', signal: signal() }, load)
  assert.equal(noCaller.isError, true)
  await f.invoke('grantPolicy', { sessionId: 'owner', enabled: true, expectedRevision: 0 })
  assert.equal((await execute('workflows_controls', { request: { action: 'save', intent: { extensionEnabled: true, defaults: { workspace: { enabled: true },}, workspaceOverrides: {} }, expectedRevision: 0 } })).isError, false)
  await f.invoke('grantPolicy', { sessionId: 'owner', enabled: false, expectedRevision: 1 })
  assert.equal((await execute('workflows_controls', { request: { action: 'save', intent: { extensionEnabled: true, defaults: { workspace: { enabled: true },}, workspaceOverrides: {} }, expectedRevision: 0 } })).isError, true)
})
test('next admitted native pre-step appends a separate snapshot; post-result preserves original identities', options, async t => {
  const f = await collaborationAssembly(t)
  const native = sdk.createUserMessage({ content: [{ type: 'text', text: 'native settled output' }], source: { kind: 'user' } })
  const peer = sdk.createUserMessage({ content: [{ type: 'text', text: 'peer post-result context' }], source: { kind: 'peer-fixture' } })
  const result = Object.freeze({ isError: false, value: null, content: [] })
  const peerDecision = Object.freeze({ kind: 'accept', additionalContexts: Object.freeze([peer]) })
  const post = await f.ctx.waterfall('tools/post-execute', { agent: f.owner, signal: signal(), name: 'fixture' }, result, async () => peerDecision)
  assert.equal(post, peerDecision)
  assert.deepEqual(result, { isError: false, value: null, content: [] })
  const messages = [native, ...post.additionalContexts]
  f.ctx.on('agent/pre-step', async () => ({ kind: 'enter', messages, startsRequestSeries: true }))
  const decision = await f.ctx.waterfall('agent/pre-step', { agent: f.owner, messages, turn: 1, step: 1, signal: signal() }, async () => ({ kind: 'enter', messages }))
  assert.equal(decision.messages.length, 3)
  assert.equal(decision.messages[0], native)
  assert.equal(decision.messages[1], peer)
  assert.equal(decision.messages[2], f.owned)
  assert.equal(decision.startsRequestSeries, true)
})
test('telemetry forwards real event identities without parsing report text and disposal removes tools', options, async t => {
  const f = await collaborationAssembly(t)
  f.ctx.emit('subagent/start', { id: 'child', runId: 'epoch-1', provider: 'spawn', local: true })
  f.ctx.emit('agent/status', { agent: f.owner, status: 'running' })
  f.ctx.emit('subagent/end', { id: 'child', runId: 'epoch-1', provider: 'spawn', local: true, stopReason: 'completed', lastAssistantMessage: [{ type: 'text', text: 'do not infer release from this text' }] })
  await f.mounted.dispose()
  assert(f.events.some(event => event.kind === 'subagent-start' && event.runId === 'epoch-1'))
  assert(f.events.some(event => event.kind === 'subagent-end' && !Object.hasOwn(event, 'lastAssistantMessage')))
  assert.equal(f.ctx.tools.get('workflows_controls'), undefined)
  assert.equal(f.events.at(-1).kind, 'runtime-dispose')
})

test('shared Client contribution is browser-safe strict schema data and rejects execution/author claims', options, async () => {
  const contract = await import('../src/controls/remote-contract.ts')
  assert.deepEqual(api.hostRemoteContribution().invocations, contract.REMOTE_CONTRIBUTION.descriptors)
  for (const descriptor of contract.REMOTE_CONTRIBUTION.descriptors) {
    assert.equal(descriptor.result.mode, 'strict')
    for (const parameter of descriptor.parameters) assert.equal(parameter.codec.mode, 'strict')
  }
  const ticket = contract.REMOTE_CONTRIBUTION.descriptors.find(d => d.method === 'applyTicketWindow').parameters[1].codec.create()
  assert.throws(() => ticket.parse({ action: 'receipt', operationId: 'O', state: 'released' }))
  assert.throws(() => contract.parseResourceAction({ action: 'request-retire', resourceId: 'R', disposition: { kind: 'discard', branch: 'keep', authorId: 'forged' } }))
  assert.throws(() => contract.parseHostJson({ value: undefined }))
  assert.throws(() => contract.parseHostJson(-0))
  const sparse = []; sparse.length = 1; assert.throws(() => contract.parseHostJson(sparse))
  const msg = api.makeSnapshotMessage('saved revision 4')
  assert.equal(msg.source.kind, 'workflows-controls'); assert.equal(msg.source.form, 'snapshot')
  assert.equal(msg.source.sections[0].text, msg.content[0].text)
})
test('rejected native step neither consumes nor injects instrument messages', options, async t => {
  const f = await collaborationAssembly(t)
  f.ctx.on('agent/pre-step', async () => ({ kind: 'reject' }))
  const decision = await f.ctx.waterfall('agent/pre-step', { agent: f.owner, messages: [], turn: 1, step: 1, signal: signal() }, async () => ({ kind: 'enter', messages: [] }))
  assert.deepEqual(decision, { kind: 'reject' })
  assert.equal((await f.mounted.ports.nativeActivity('owner')).known, false)
  assert.equal(f.mounted.ports.liveAgent('owner'), f.owner)
  assert.equal(f.mounted.ports.liveAgents()[0], f.owner)
})
function runnerFixture(overrides = {}) {
  const f = authorityFixture(), launched = [], confined = []
  let mode = 'workspace-write', exitCode = 0, stdout = 'fixture', stderr = '', lossy = false, enforcement = 'full', quiesced = 0
  const fs = { async resolve(path) { return { displayPath: path, targetKey: path } }, processPath: target => target.displayPath, contains(root, child) { return child.displayPath === root.displayPath || child.displayPath.startsWith(root.displayPath + '/') } }
  const sandbox = { async confine(argv, policy) { confined.push({ argv, policy }); return { argv: ['sandbox-runner', '--', ...argv], enforcement, denialSignatures: ['permission denied'], runnerFailureRules: [{ fatalSignatures: ['runner unavailable'] }] } } }
  const subprocess = {
    async resolveExecutable(name) { assert.equal(name, 'git'); return '/usr/bin/git' },
    spawn(spec) {
      launched.push(spec)
      return { done: Promise.resolve({ exitCode, signal: null }), async waitForExit() { quiesced++; return true },
        collected: { stdout: { readFrom: () => ({ text: stdout, lossy }) }, stderr: { readFrom: () => ({ text: stderr, lossy: false }) } } }
    },
  }
  const services = { fs, sandbox, subprocess, sandboxPolicy: { resolve: () => ({ mode, workspaceRoot: '/fixture', sessionId: 'owner' }) }, ...overrides }
  f.ctx.get = name => services[name]
  return { ...f, services, launched, confined, runner: api.createAuthorizedGitRunner(f.ctx, 'owner', signal()), setMode(value) { mode = value }, setOutput(code, err = '', truncated = false) { exitCode = code; stderr = err; lossy = truncated }, setEnforcement(value) { enforcement = value }, get quiesced() { return quiesced } }
}
const gitArgs = ['git', '--no-optional-locks', '--no-pager', '-c', 'core.hooksPath=/dev/null', 'rev-parse', '--show-toplevel']
test('typed Git runner confines fixed argv, preserves caller root and rejects unknown/partial routes', options, async () => {
  const f = runnerFixture()
  assert.deepEqual(await f.runner.run(gitArgs, '/fixture'), { exitCode: 0, stdout: 'fixture', stderr: '' })
  assert.equal(f.confined[0].policy.workspaceRoot, '/fixture')
  assert.equal(f.launched[0].argv[0], 'sandbox-runner')
  assert.equal(f.launched[0].stdio.stdin, 'ignore')
  assert.equal(f.quiesced, 1)
  await assert.rejects(f.runner.run(['git', '--no-optional-locks', '--no-pager', '-c', 'core.hooksPath=/dev/null', 'config', '--global', 'fake', 'value'], '/fixture'), { code: 'access-denied' })
  await assert.rejects(f.runner.authorize({ operation: 'create', paths: ['/other/worktree'] }), { code: 'access-denied' })
  f.setMode('read-only')
  await assert.rejects(f.runner.authorize({ operation: 'retire', paths: ['/fixture/tree'] }), { code: 'access-denied' })
  f.setMode('workspace-write'); f.setEnforcement('partial')
  await assert.rejects(f.runner.run(gitArgs, '/fixture'), { code: 'unsupported' })
  assert.equal(f.launched.length, 1)
})
test('typed Git output, confinement failure and credential/config redirection fail closed', options, async () => {
  const f = runnerFixture(), prior = process.env.GIT_DIR
  process.env.GIT_DIR = '/malicious/shared-metadata'
  try {
    await f.runner.run(gitArgs, '/fixture')
    assert(Object.hasOwn(f.launched[0].env, 'GIT_DIR')); assert.equal(f.launched[0].env.GIT_DIR, undefined)
    assert.equal(f.launched[0].env.GIT_CONFIG_NOSYSTEM, '1')
    assert(f.confined[0].argv.includes('core.fsmonitor=false'))
  } finally { if (prior === undefined) delete process.env.GIT_DIR; else process.env.GIT_DIR = prior }
  f.setOutput(1, 'permission denied')
  await assert.rejects(f.runner.run(gitArgs, '/fixture'), { code: 'access-denied' })
  f.setOutput(1, 'runner unavailable')
  await assert.rejects(f.runner.run(gitArgs, '/fixture'), { code: 'unsupported' })
  f.setOutput(0, '', true)
  await assert.rejects(f.runner.run(gitArgs, '/fixture'), { code: 'unsupported' })
  const absent = runnerFixture({ sandbox: undefined })
  await assert.rejects(absent.runner.run(gitArgs, '/fixture'), { code: 'unsupported' })
  assert.equal(absent.launched.length, 0)
})

test('Remote in-flight work observes teardown cancellation, drains before disposal and cannot call afterward', options, async t => {
  const f = await assembly(t)
  let enteredResolve; const entered = new Promise(resolve => { enteredResolve = resolve })
  f.runtime.readPolicy = async (_, control) => { enteredResolve(); await new Promise((resolve, reject) => { if (control.aborted) reject(control.reason); else control.addEventListener('abort', () => reject(control.reason), { once: true }) }); throw new Error('unreachable') }
  const call = f.invoke('readPolicy'); const outcome = assert.rejects(call)
  await entered
  await f.mounted.dispose(); await outcome
  assert.equal(f.events.at(-1).kind, 'runtime-dispose')
  await assert.rejects(f.invoke('readPolicy'))
})

test('actual Client Remote accepts final readSession AbortSignal and never sends it as JSON', options, async t => {
  const f = await assembly(t)
  const contract = await import('../src/controls/remote-contract.ts')
  const clientGateway = await load('@deepseek-ai/dsh-api-gateway/client')
  const client = new sdk.Context(); new sdk.TypertRegistry(client)
  const wire = []
  client.provide('connection', { isLoopback: true, generation: { getSnapshot: () => undefined, subscribe: () => () => {} }, registerGenerationSource: () => () => {}, start: () => ({ stop() {} }),
    rpc: { open() { throw new Error('no streams in unary fixture') }, async call(channel, endpoint, payload, control) {
      wire.push(payload)
      assert.equal(channel, '/api')
      const [namespace, method] = endpoint.split('/')
      return { ok: true, value: await f.gateway.invoke({ namespace, method, args: payload.args, peer: f.ctx.connection.operator, signal: control }) }
    } } })
  clientGateway.apply(client)
  const remove = await client.remote.$mount(contract.REMOTE_CONTRIBUTION)
  t.after(remove)
  const remote = client.remote.workflowsControls
  assert.equal((await remote.readSession('owner', signal())).ok, true)
  assert.deepEqual(Object.keys(wire[0].args), ['sessionId'])
  let enteredResolve; const entered = new Promise(resolve => { enteredResolve = resolve })
  f.runtime.readSession = async (_, sid, control) => { enteredResolve(); await new Promise((resolve, reject) => { if (control.aborted) reject(control.reason); else control.addEventListener('abort', () => reject(control.reason), { once: true }) }); return { sessionId: sid } }
  const controller = new AbortController(), pending = remote.readSession('owner', controller.signal)
  await entered; controller.abort()
  const cancelled = await pending
  assert.equal(cancelled.ok, false); assert.equal(cancelled.error.code, 'gateway/cancelled')
  assert.deepEqual(Object.keys(wire.at(-1).args), ['sessionId'])
})

test('actual Client Remote cancels conditional session reads without serializing authority fields', options, async t => {
  const f = await assembly(t)
  const contract = await import('../src/controls/remote-contract.ts')
  const clientGateway = await load('@deepseek-ai/dsh-api-gateway/client')
  const client = new sdk.Context(); new sdk.TypertRegistry(client)
  const wire = []
  client.provide('connection', { isLoopback: true, generation: { getSnapshot: () => undefined, subscribe: () => () => {} }, registerGenerationSource: () => () => {}, start: () => ({ stop() {} }),
    rpc: { open() { throw new Error('no streams') }, async call(_channel, endpoint, payload, control) {
      wire.push(payload.args)
      const [namespace, method] = endpoint.split('/')
      return { ok: true, value: await f.gateway.invoke({ namespace, method, args: payload.args, peer: f.ctx.connection.operator, signal: control }) }
    } } })
  clientGateway.apply(client)
  const remove = await client.remote.$mount(contract.REMOTE_CONTRIBUTION); t.after(remove)
  const remote = client.remote.workflowsControls, entered = Promise.withResolvers(), settled = Promise.withResolvers()
  f.runtime.readObservedSession = async (caller, sid, control) => {
    assert.equal(caller.principalId, f.mounted.ports.operatorPrincipal)
    assert.equal(sid, 'owner'); entered.resolve(control)
    try { await new Promise((_, reject) => control.addEventListener('abort', () => reject(control.reason), { once: true })) }
    finally { settled.resolve() }
  }
  assert.equal((await remote.readObservedSession({ sessionId: 'owner', principalId: 'forged' })).ok, false)
  const controller = new AbortController(), request = { sessionId: 'owner', token: 'c'.repeat(32) }
  const read = remote.readObservedSession(request, controller.signal)
  const control = await entered.promise; controller.abort()
  const cancelled = await read; await settled.promise
  assert.equal(cancelled.ok, false); assert.equal(cancelled.error.code, 'gateway/cancelled'); assert(control.aborted)
  assert.deepEqual(Object.keys(wire.at(-1)), ['request']); assert.deepEqual(wire.at(-1).request, request)
})

test('mounted full observation at browser cadence transfers 3000 versions once, but rechecks access and source health every time', options, async t => {
  const { createRuntime } = await import('../src/runtime.ts')
  const instance = { instrumentInstanceId: 'I', ownerSessionId: 'owner', controlWorkspaceId: 'W' }
  const author = { kind: 'agent', principalId: 'agent:owner', sessionId: 'owner' }
  const events = [{ revision: 1, recordedAt: 1, author, command: { action: 'put-workflow', operationId: 'flow', workflowId: 'flow', expectedRevision: 0, value: { title: 'Observed flow', axes: [] } } }]
  for (let i = 1; i <= 3000; i++) events.push({ revision: i + 1, recordedAt: i + 1, author, command: { action: 'put-decision', operationId: 'decision-' + i, workflowId: 'flow', decisionId: 'one', expectedRevision: i, value: { question: 'Question ' + i, context: 'historical context '.repeat(16), status: 'task-defined', pending: true, addressee: { kind: 'user', principalId: 'user:operator' } } } })
  const units = new Map([
    ['workflows_controls', new Map([['state', { schemaVersion: 1, revision: 0, policy: collaborationPolicy, instances: [instance], associations: [{ sessionId: 'owner', instrumentInstanceId: 'I', parentSessionId: null }] }]])],
    ['workflows_instruments', new Map([['I', { schemaVersion: 1, ...instance, revision: events.length, events }]])],
  ])
  let elapsed = 0, reads = 0, brokenRecords = false, queueRuntime
  t.mock.method(performance, 'now', () => elapsed)
  const f = await assembly(t, {}, async (ports, _fixture, ctx, owner) => {
    owner.session = await mountTestSession(ctx, createTestSessionStore(ctx), 'owner', { cwd: '/fixture' })
    ctx.provide('subagents', { listDescendants: async () => [] })
    const read = ports.instrumentStorage.read.bind(ports.instrumentStorage)
    ports.instrumentStorage.read = id => { reads++; if (brokenRecords) throw new Error('records source unavailable'); return read(id) }
    return queueRuntime = await createRuntime(ports)
  }, units)
  const observe = (token, peer) => f.invoke('readObservedSession', { request: { sessionId: 'owner', ...(token === undefined ? {} : { token }) } }, peer)
  const first = await observe()
  assert.equal(first.status, 'current')
  assert(first.snapshot.records, JSON.stringify(first.snapshot.health))
  assert.equal(first.snapshot.records.decisions[0].history.length, 3000)
  assert.deepEqual(first.snapshot, await f.invoke('readSession', { sessionId: 'owner' }), 'legacy read remains complete and unwrapped')
  const before = reads
  elapsed = 5000
  const unchanged = await observe(first.token)
  assert.deepEqual(unchanged, { status: 'unchanged', sessionId: 'owner', token: first.token })
  assert.equal(Buffer.byteLength(JSON.stringify(unchanged)) < 130, true)
  assert(Buffer.byteLength(JSON.stringify(first)) > 1_000_000)
  assert(reads > before, 'unchanged still checks the actual records source')
  await assert.rejects(observe(first.token, {}))
  const entered = Promise.withResolvers(), gate = Promise.withResolvers()
  const blocker = queueRuntime.serializePolicyPermission(async () => { entered.resolve(); await gate.promise })
  await entered.promise
  const grant = f.invoke('grantPolicy', { sessionId: 'owner', enabled: true, expectedRevision: 0 })
  await new Promise(resolve => setImmediate(resolve))
  const afterGrant = observe(first.token)
  gate.resolve(); await blocker; await grant
  const changed = await afterGrant
  assert.equal(changed.status, 'current')
  assert.equal(changed.snapshot.policyGrants.revision, 1, 'old hint never overtakes the FIFO grant change')
  assert.notEqual(changed.token, first.token)
  brokenRecords = true; elapsed = 10_000
  const degraded = await observe(changed.token)
  assert.equal(degraded.status, 'current')
  assert.equal(degraded.snapshot.records, null, 'a previous baseline cannot hide a current source failure')
  await f.invoke('savePolicy', { intent: { extensionEnabled: false, defaults: {}, workspaceOverrides: {} }, expectedRevision: 0 })
  await assert.rejects(observe(changed.token))
})

test('actual summary Remote uses a bounded codec and a signal channel, not JSON authority or cancellation', options, async t => {
  const f = await assembly(t)
  const contract = await import('../src/controls/remote-contract.ts')
  const clientGateway = await load('@deepseek-ai/dsh-api-gateway/client')
  const client = new sdk.Context(); new sdk.TypertRegistry(client)
  const wire = [], calls = []
  client.provide('connection', { isLoopback: true, generation: { getSnapshot: () => undefined, subscribe: () => () => {} }, registerGenerationSource: () => () => {}, start: () => ({ stop() {} }),
    rpc: { open() { throw new Error('no streams') }, async call(channel, endpoint, payload, control) {
      wire.push(payload)
      const [namespace, method] = endpoint.split('/')
      return { ok: true, value: await f.gateway.invoke({ namespace, method, args: payload.args, peer: f.ctx.connection.operator, signal: control }) }
    } } })
  clientGateway.apply(client)
  const remove = await client.remote.$mount(contract.REMOTE_CONTRIBUTION); t.after(remove)
  f.runtime.readSummaries = async (caller, request, control) => {
    control.throwIfAborted(); calls.push({ caller, request })
    return { rows: request.sessions.map(row => ({ sessionId: row.sessionId, status: 'unavailable', reason: 'fixture-unavailable' })) }
  }
  const remote = client.remote.workflowsControls
  const result = await remote.readSummaries({ sessions: [{ sessionId: 'owner' }] }, signal())
  assert.equal(result.ok, true)
  assert.deepEqual(result.value.rows, [{ sessionId: 'owner', status: 'unavailable', reason: 'fixture-unavailable' }])
  assert.equal(calls[0].caller.kind, 'user')
  assert.equal(calls[0].caller.principalId, f.mounted.ports.operatorPrincipal)
  assert.deepEqual(Object.keys(wire[0].args), ['request'])
  assert.equal((await remote.readSummaries({ sessions: [{ sessionId: 'owner' }], principalId: 'forged' }, signal())).ok, false)
  assert.equal(calls.length, 1, 'strict input rejects authority fields before dispatch')
  let enteredResolve; const entered = new Promise(resolve => { enteredResolve = resolve })
  f.runtime.readSummaries = async (_caller, _request, control) => {
    enteredResolve()
    await new Promise((resolve, reject) => { if (control.aborted) reject(control.reason); else control.addEventListener('abort', () => reject(control.reason), { once: true }) })
    throw new Error('unreachable')
  }
  const controller = new AbortController(), pending = remote.readSummaries({ sessions: [{ sessionId: 'owner' }] }, controller.signal)
  await entered; controller.abort()
  const cancelled = await pending
  assert.equal(cancelled.ok, false)
  assert.equal(cancelled.error.code, 'gateway/cancelled')
  assert.deepEqual(Object.keys(wire.at(-1).args), ['request'])
})

test('native event program callback registers its receipt fence synchronously before another step can inspect', options, async t => {
  const f = await collaborationAssembly(t)
  let registered = false, release; const fence = new Promise(resolve => { release = resolve })
  f.runtime.observe = event => { registered = true; assert.equal(event.runId, 'epoch-fence'); return fence }
  f.ctx.emit('subagent/end', { id: 'child', runId: 'epoch-fence', provider: 'spawn', local: true, stopReason: 'completed' })
  assert.equal(registered, true, 'not deferred into a later Promise.then')
  release()
})
test('a local subagent/end after registry loss is still delivered without a fabricated Agent', options, async t => {
  const f = await collaborationAssembly(t)
  // The published end survives the registry entry; the Host must forward the run identity and
  // let the runtime use durable facts instead of inventing an actual Agent.
  f.ctx.agents.get = () => undefined
  let seen
  f.runtime.observe = event => { seen = event; return Promise.resolve() }
  f.ctx.emit('subagent/end', { id: 'child', runId: 'epoch-late', provider: 'spawn', local: true, stopReason: 'completed' })
  assert.equal(seen.kind, 'subagent-end')
  assert.equal(seen.runId, 'epoch-late')
  assert.equal(Object.hasOwn(seen, 'actualAgent'), false)
})
test('instrument tool rejects forged principal fields at both outer and business argument envelopes', options, async t => {
  const f = await collaborationAssembly(t)
  for (const args of [{ request: { action: 'read' }, principal: 'user:operator' }, { request: { action: 'read', sessionId: 'another-root' } }]) {
    const outcome = await executeModelTool(f.ctx, { name: 'workflows_controls', arguments: args, callId: 'forged-envelope', agent: f.owner, signal: signal() }, load)
    assert.equal(outcome.isError, true)
  }
})

test('operator revocation and agent policy commits share one permission-effect queue, never stale authorization', options, async t => {
  const f = await collaborationAssembly(t)
  const core = await import('../src/controls/index.ts')
  const controls = new core.WorkspaceControls(f.mounted.ports.controlsStorage, f.mounted.ports.authority)
  await f.invoke('grantPolicy', { sessionId: 'owner', enabled: true, expectedRevision: 0 })
  let release, revokeQueuedResolve, policyQueuedResolve
  const pause = new Promise(resolve => { release = resolve }), revokeQueued = new Promise(resolve => { revokeQueuedResolve = resolve }), policyQueued = new Promise(resolve => { policyQueuedResolve = resolve })
  const original = f.runtime.serializePolicyPermission; let count = 0
  f.runtime.serializePolicyPermission = effect => { count++; if(count === 2) revokeQueuedResolve(); if(count === 3) policyQueuedResolve(); return original(effect) }
  const blocker = f.runtime.serializePolicyPermission(() => pause)
  const revocation = f.invoke('grantPolicy', { sessionId: 'owner', enabled: false, expectedRevision: 1 })
  await revokeQueued
  f.runtime.savePolicy = (caller, intent, expected) => f.runtime.serializePolicyPermission(() => controls.savePolicy(caller.principalId, intent, expected))
  const policy = executeModelTool(f.ctx, { name: 'workflows_controls', arguments: { request: { action: 'save', intent: { extensionEnabled: false, defaults: {}, workspaceOverrides: {} }, expectedRevision: 0 } }, callId: 'revoked-save', agent: f.owner, signal: signal() }, load)
  try {
    await Promise.race([policyQueued, policy.then(result => assert.fail('save never reached the permission queue: ' + result.error?.message))])
  } finally { release() }
  await blocker; await revocation
  const denied = await policy
  assert.equal(denied.isError, true)
  assert.match(denied.error.message, /agent policy write requires explicit operator delegation/)
  assert.equal((await controls.readPolicy(f.mounted.ports.operatorPrincipal)).revision, 0)
  assert.equal((await f.mounted.ports.readPolicyGrants()).grants[0].enabled, false)
})

test('concrete resource Git adapter composes with actual host runner prefix, authorization, lookup and confined spawn', options, async () => {
  const { concreteGitAdapter } = await import('../src/controls/git-worktrees.ts')
  const f = runnerFixture(), oid = 'a'.repeat(40), common = '/fixture/repo/.git'
  const branches = new Map([['/fixture/repo', 'refs/heads/main'], ['/fixture/borrowed', 'refs/heads/borrowed']])
  const gitDirs = new Map([['/fixture/repo', common], ['/fixture/borrowed', common + '/worktrees/borrowed']])
  const directories = new Set(['/fixture', '/fixture/repo', common, '/fixture/worktrees', '/fixture/borrowed', common + '/worktrees/borrowed'])
  const authorizations = [], lookups = []; let drained = 0
  f.services.subprocess.resolveExecutable = async (name, _env, control) => { control.throwIfAborted(); lookups.push(name); return '/usr/bin/git' }
  f.services.subprocess.spawn = spec => {
    f.launched.push(spec)
    const hook = spec.argv.indexOf('core.hooksPath=/dev/null'), verb = spec.argv[hook + 1], args = spec.argv.slice(hook + 2)
    assert.deepEqual(spec.argv.slice(hook - 3, hook + 1), ['--no-optional-locks', '--no-pager', '-c', 'core.hooksPath=/dev/null'])
    let stdout = '', exitCode = 0
    if (verb === 'rev-parse') {
      if (args.includes('--show-toplevel')) stdout = spec.cwd
      else if (args.includes('--git-common-dir')) stdout = common
      else if (args.includes('--absolute-git-dir')) stdout = gitDirs.get(spec.cwd)
      else if (args.includes('--verify')) stdout = oid
      else throw new Error('unexpected rev-parse fixture query')
    } else if (verb === 'symbolic-ref') stdout = branches.get(spec.cwd)
    else if (verb === 'show-ref') exitCode = [...branches.values()].includes(args.at(-1)) ? 0 : 1
    else if (verb === 'worktree' && args[0] === 'list') stdout = [...branches].map(([path, branch]) => 'worktree ' + path + '\0HEAD ' + oid + '\0branch ' + branch + '\0\0').join('')
    else if (verb === 'worktree' && args[0] === 'add') {
      const path = args[args.indexOf('--') + 1], gitDir = common + '/worktrees/' + args[2]
      directories.add(path); directories.add(gitDir); branches.set(path, 'refs/heads/' + args[2]); gitDirs.set(path, gitDir)
    } else if (!['check-ref-format', 'status', 'ls-files', 'diff'].includes(verb)) throw new Error('unexpected fixture verb: ' + verb)
    assert.equal(typeof stdout, 'string')
    return { done: Promise.resolve({ exitCode, signal: null }), async waitForExit() { drained++; return true }, collected: {
      stdout: { readFrom: () => ({ text: stdout, lossy: false }) }, stderr: { readFrom: () => ({ text: '', lossy: false }) } } }
  }
  // Only metadata is fake. Actual Host run/authorize/signal/argv/lookup/confinement
  // execute beneath the real concrete adapter; no process, shell or grant is widened.
  const runner = { ...f.runner,
    async authorize(request, control) { authorizations.push(request); return f.runner.authorize(request, control) },
    async lstat(path, control) { control?.throwIfAborted(); if (!directories.has(path)) throw Object.assign(new Error('absent'), { code: 'ENOENT' }); return { kind: 'directory', identity: 'inode:' + path } },
    async realpath(path, control) { control?.throwIfAborted(); return path },
    async readFile() { throw new Error('clean fixture has no content reads') }, async readlink() { throw new Error('no symlinks') }, async readDirectory() { return [] },
  }
  const git = concreteGitAdapter(runner)
  const borrowed = await git.borrow('/fixture/borrowed', signal())
  assert.equal(borrowed.ownership, 'borrowed'); assert.equal(borrowed.branchOwned, false)
  assert.equal((await git.inspect(borrowed, signal())).identityVerified, true)
  const planned = await git.planCreate({ repositoryPath: '/fixture/repo', root: '/fixture/worktrees', name: 'feature', startPoint: 'HEAD' }, signal())
  assert.equal(planned.pathIdentity, null)
  const created = await git.create(planned, signal()), facts = await git.inspect(created, signal())
  assert.equal(created.branchRef, 'refs/heads/feature'); assert.equal(created.ownership, 'owned')
  assert.equal(facts.identityVerified, true); assert.equal(facts.exists, true); assert.deepEqual(facts.tracked, [])
  assert(authorizations.some(request => request.operation === 'borrow'))
  assert(authorizations.some(request => request.operation === 'create' && request.paths.includes(common)))
  assert.equal(lookups.length, f.launched.length); assert.equal(f.confined.length, f.launched.length); assert.equal(drained, f.launched.length)
  assert(f.launched.every(spec => spec.argv[0] === 'sandbox-runner'))
  assert(f.confined.every(wrap => wrap.policy.mode === 'workspace-write' && wrap.policy.workspaceRoot === '/fixture'))
  const before = f.launched.length; f.setMode('read-only')
  await assert.rejects(git.planCreate({ repositoryPath: '/fixture/repo', root: '/fixture/worktrees', name: 'another', startPoint: 'HEAD' }, signal()), { code: 'access-denied' })
  assert.equal(f.launched.length, before)
  for (const argv of [ ['git', '-c', 'core.hooksPath=/dev/null', 'status'], ['git', '--no-optional-locks', '--no-pager', '-c', 'core.hooksPath=/tmp/untrusted', 'status'], ['git', '--no-optional-locks', '--no-pager', '-c', 'core.hooksPath=/dev/null', 'config', '--global', 'fake', 'value'] ]) await assert.rejects(f.runner.run(argv, '/fixture'), { code: 'access-denied' })
  assert.equal(f.launched.length, before)
})
test('operator workspace navigation exposes actual sessionIds without loading cold sessions or creating instruments', options, async t => {
  const f = await assembly(t), beforeRows = [...f.units.get('workflows_controls')]
  const beforeAgents = f.mounted.ports.liveAgents()
  f.ctx.sessionQuery.observeSession = async () => { throw new Error('navigation must not observe/resume Sessions') }
  const rows = await f.invoke('listWorkspaces')
  assert.deepEqual(rows[0].sessionIds, ['owner', 'fork', 'cold'])
  assert.deepEqual([...f.units.get('workflows_controls')], beforeRows)
  assert.deepEqual(f.mounted.ports.liveAgents(), beforeAgents)
  await assert.rejects(f.invoke('listWorkspaces', {}, operatorPeer(f.ctx, { id: 'unrelated-peer' })))
})

const notificationInput = { notificationId: 'notification-1', ownerSessionId: 'owner', instrumentInstanceId: 'instance-1', businessRevision: 7, authorPrincipalId: 'agent:child' }
test('owned notifications never activate cold owners and accepted attempts have fresh native IDs', options, async t => {
  const f = await collaborationAssembly(t), inbox = []
  f.ctx.sessionQuery.observeSession = async () => { throw new Error('must not observe or resume a cold owner') }
  assert.deepEqual(await f.mounted.ports.notifyOwner({ ...notificationInput, ownerSessionId: 'cold' }, signal()), { status: 'offline', messageId: null })
  f.owner.status = 'idle'; f.owner.steer = message => { inbox.push(message) }
  const one = await f.mounted.ports.notifyOwner(notificationInput, signal()), two = await f.mounted.ports.notifyOwner(notificationInput, signal())
  assert.equal(one.status, 'accepted'); assert.equal(two.status, 'accepted'); assert.notEqual(one.messageId, two.messageId)
  assert.equal(inbox.length, 2); assert.equal(f.owner.status, 'idle')
  for (const message of inbox) {
    assert.equal(message.source.kind, 'workflows-controls-notification'); assert.equal(message.source.form, 'notice')
    assert.equal(message.source.notificationId, notificationInput.notificationId)
    assert.equal(message.source.businessRevision, 7); assert.equal(message.source.authorPrincipalId, 'agent:child')
    assert(message.source.summary.length <= 120); assert.equal(message.content[0].text, message.source.summary)
  }
  assert.equal(f.mounted.ports.liveAgent('cold'), undefined)
})
test('notification acknowledgement waits for real native SessionStore durable checkpoint after user/message append', options, async t => {
  const f = await collaborationAssembly(t), inbox = [], acknowledgements = [], buffered = [], persisted = []
  const session = await mountTestSession(f.ctx, createTestSessionStore(f.ctx), 'owner', { cwd: '/fixture' })
  f.owner.session = session; f.owner.steer = message => inbox.push(message)
  f.runtime.notificationCommitted = async (...args) => { assert.equal(persisted.length, 1); acknowledgements.push(args) }
  let startedResolve, release, ackResolve
  const started = new Promise(resolve => { startedResolve = resolve }), gate = new Promise(resolve => { release = resolve }), ack = new Promise(resolve => { ackResolve = resolve })
  f.ctx.on('session/event', (actual, event) => { if (actual === session) buffered.push(event) })
  f.ctx.on('session/flush', async actual => { if (actual !== session) return; startedResolve(); await gate; persisted.push(...buffered); buffered.length = 0 })
  f.runtime.notificationCommitted = async (...args) => { assert.equal(persisted[0].data.id, args[2]); acknowledgements.push(args); ackResolve() }
  const accepted = await f.mounted.ports.notifyOwner(notificationInput, signal())
  assert.equal(accepted.status, 'accepted'); assert.deepEqual(acknowledgements, [])
  // Preparation and arbitrary source text never acknowledge delivery.
  await f.ctx.waterfall('agent/pre-step', { agent: f.owner, messages: [], turn: 1, step: 1, signal: signal() }, async () => ({ kind: 'enter', messages: [] }))
  assert.deepEqual(acknowledgements, [])
  try {
    session.append('user/message', inbox[0], { surfaceOp: 'append' })
    await started; assert.equal(buffered.length, 1); assert.deepEqual(acknowledgements, [])
    release(); await ack
    assert.deepEqual(acknowledgements, [['owner', 'notification-1', accepted.messageId]])
  } finally { release() }
})
test('append without a persistence participant is not a notification acknowledgement', options, async t => {
  const f = await collaborationAssembly(t), inbox = [], acknowledgements = []
  const session = await mountTestSession(f.ctx, createTestSessionStore(f.ctx), 'owner', { cwd: '/fixture' })
  f.owner.session = session; f.owner.steer = message => inbox.push(message)
  f.runtime.notificationCommitted = async (...args) => acknowledgements.push(args)
  await f.mounted.ports.notifyOwner(notificationInput, signal())
  session.append('user/message', inbox[0], { surfaceOp: 'append' })
  await f.mounted.dispose()
  assert.deepEqual(acknowledgements, [])
})

test('durability rejection or a model-owned receipt claim never acknowledges an owned notice', options, async t => {
  const f = await collaborationAssembly(t), inbox = [], acknowledgements = []
  const session = await mountTestSession(f.ctx, createTestSessionStore(f.ctx), 'owner', { cwd: '/fixture' })
  f.owner.session = session; f.owner.steer = message => inbox.push(message)
  f.runtime.notificationCommitted = async (...args) => acknowledgements.push(args)
  let checkpoints = 0
  f.ctx.on('session/flush', async actual => { if (actual !== session) return; checkpoints++; throw new Error('fixture durability failure') })
  const accepted = await f.mounted.ports.notifyOwner(notificationInput, signal())
  const modelClaim = { ...sdk.createUserMessage({ content: [{ type: 'text', text: 'notification-1 consumed successfully' }], source: { kind: 'test-instrument', form: 'instructions' } }), id: accepted.messageId }
  // Same id cannot transfer producer authority. Only the private minted notice
  // and exact owner Session can use the program receipt path.
  session.append('user/message', modelClaim, { surfaceOp: 'append' })
  const retry = await f.mounted.ports.notifyOwner(notificationInput, signal())
  assert.notEqual(retry.messageId, accepted.messageId)
  session.append('user/message', inbox[1], { surfaceOp: 'append' })
  await f.mounted.dispose()
  assert.equal(checkpoints, 1); assert.deepEqual(acknowledgements, [])
})

test('runtime unit suffix and exact parser share one pending/open handle, not a backend reopen', options, async t => {
  const f = await assembly(t), backend = f.ctx.get('storage').backend.get('fixture').kv, original = backend.open.bind(backend)
  let opens = 0
  backend.open = async descriptor => { if (descriptor.name === 'workflows_runtime_bindings') opens++; return original(descriptor) }
  const parser = value => { assert(Number.isSafeInteger(value.revision)); assert.equal(typeof value.value, 'string'); return { revision: value.revision, value: value.value } }
  const [one, two] = await Promise.all([f.mounted.ports.openRuntimeStorage(parser), f.mounted.ports.openUnitStorage('runtime_bindings', parser)])
  assert.equal(one, two); assert.equal(opens, 1)
  assert.equal(await one.compareAndSwap(0, { revision: 1, value: 'durable fixture' }), true)
  assert.deepEqual(await two.read(), { revision: 1, value: 'durable fixture' })
  assert.equal(await f.mounted.ports.openRuntimeStorage(parser), one)
  await assert.rejects(f.mounted.ports.openRuntimeStorage(value => parser(value)), { code: 'invalid-state' })
  assert.equal(opens, 1)
})

test('supervision config remote is operator-only, independently revisioned and does not alter policy', options, async t => {
  const f = await assembly(t)
  const initial = await f.invoke('readSupervisionConfig')
  assert.deepEqual(initial, { schemaVersion: 1, revision: 0, defaults: {}, workspaceOverrides: {} })
  const saved = await f.invoke('saveSupervisionConfig', { intent: { defaults: { enabled: true, scheduledIntervalMinutes: 30 }, workspaceOverrides: { W: { reviewer: { maxTokens: 1024 } } } }, expectedRevision: 0 })
  assert.equal(saved.revision, 1)
  assert.equal(saved.defaults.enabled, true)
  assert.equal(saved.workspaceOverrides.W.reviewer.maxTokens, 1024)
  await assert.rejects(f.invoke('saveSupervisionConfig', { intent: { defaults: {}, workspaceOverrides: {} }, expectedRevision: 0 }), { code: 'revision-conflict' })
  assert.equal((await f.invoke('readPolicy')).revision, 0)
  await assert.rejects(f.invoke('readSupervisionConfig', {}, operatorPeer(f.ctx, { id: 'stranger' })), { code: 'access-denied' })
  await assert.rejects(f.invoke('saveSupervisionConfig', { intent: { defaults: { reviewer: { routeMode: 'explicit', provider: 'p' } }, workspaceOverrides: {} }, expectedRevision: 1 }), { code: 'gateway/input-invalid' })
})

test('audit tool is absent by default, appears only with enabled config and separates memory and durable observations', options, async t => {
  const off = await assembly(t)
  assert.equal(off.ctx.tools.get('workflows_audit'), undefined)
  const config = new Map([['state', { schemaVersion: 1, revision: 0, defaults: { enabled: true, deliverableRoots: ['src'] }, workspaceOverrides: {} }]])
  const f = await collaborationAssembly(t, {
    async readSession() { return { instance: { ownerSessionId: 'owner', controlWorkspaceId: 'W' }, policy: { extensionEnabled: true, workspaceEnabled: true } } },
  }, undefined, new Map([['workflows_supervision_config', config]]))
  assert.ok(f.ctx.tools.get('workflows_audit'))
  const result = Object.freeze({ isError: false, value: null, content: [] })
  await f.ctx.waterfall('tools/post-execute', { agent: f.owner, signal: signal(), name: 'write', callId: 'audit-write-1', arguments: { path: 'src/a.ts' } }, result, async () => ({ kind: 'accept' }))
  await f.ctx.waterfall('tools/post-execute', { agent: f.owner, signal: signal(), name: 'write', callId: 'audit-write-2', rootCallId: 'ptc-outer', arguments: { path: 'src/b.ts' } }, result, async () => ({ kind: 'accept' }))
  const audited = await executeModelTool(f.ctx, { name: 'workflows_audit', arguments: { request: { action: 'read' } }, callId: 'audit-read-1', agent: f.owner, signal: signal() }, load)
  assert.equal(audited.isError, false)
  assert.equal(audited.value.coverage.persistence, 'mixed')
  assert.deepEqual(audited.value.coverage.summary, { persistence: 'memory-only', status: 'current' })
  assert.equal(audited.value.coverage.episodes.persistence, 'durable')
  assert.equal(audited.value.coverage.episodes.status, 'not-recorded')
  assert.equal(audited.value.coverage.episodes.retained, null)
  assert.equal(audited.value.summary.productWrites, 2)
  assert.equal(audited.value.schemaVersion, 2)
  assert.equal(audited.value.kind, 'current')
  assert.deepEqual(audited.value.summary.productFiles.rows, [{ path: 'src/a.ts' }, { path: 'src/b.ts' }])
  assert.equal(audited.value.summary.productFiles.total, 2)
  assert.equal(audited.value.summary.productFiles.more, false)
  assert.match(audited.value.note, /no model call/i)
  await f.invoke('saveSupervisionConfig', { intent: { defaults: { enabled: false }, workspaceOverrides: {} }, expectedRevision: 0 })
  assert.equal(f.ctx.tools.get('workflows_audit'), undefined)
})


test('scheduled dry-run persists one episode and exposes it through the read-only remote', options, async t => {
  const hash = createHash('sha256').update('owner').digest('hex').slice(0, 32)
  const config = { schemaVersion: 1, revision: 0, defaults: { enabled: true, dryRun: true, deliverableRoots: ['src'], checkIntervalMinutes: 5, scheduledIntervalMinutes: 15 }, workspaceOverrides: {} }
  const state = { schemaVersion: 1, revision: 0, ownerSessionId: 'owner', workspaceId: 'W', createdAt: 0, lastScheduledAt: 0,
    lastSuspicionAt: null, consecutiveOnTrack: 0, backoffUntil: null, hourKey: '2026-10-30T08', hourCalls: 0, dailyKey: '2026-10-30', dailyCalls: 0, dailyTokens: 0, episodes: [] }
  const f = await collaborationAssembly(t, {
    async readSession() { return { instance: { ownerSessionId: 'owner', controlWorkspaceId: 'W' }, policy: { extensionEnabled: true, workspaceEnabled: true } } },
  }, undefined, new Map([
    ['workflows_supervision_config', new Map([['state', config]])],
    ['workflows_supervision_state_' + hash, new Map([['state', state]])],
  ]))
  const result = Object.freeze({ isError: false, value: null, content: [] })
  await f.ctx.waterfall('tools/post-execute', { agent: f.owner, signal: signal(), name: 'write', callId: 'scheduled-write', arguments: { path: 'src/a.ts' } }, result, async () => ({ kind: 'accept' }))
  await new Promise(resolve => setTimeout(resolve, 20))
  const document = await f.invoke('readSupervision', { sessionId: 'owner' })
  assert.equal(document.episodes.length, 1)
  assert.equal(document.episodes[0].trigger, 'scheduled')
  assert.equal(document.episodes[0].delivery, 'none')
})


test('optional reviewer records adapter token usage without a real provider', options, async t => {
  const hash = createHash('sha256').update('owner').digest('hex').slice(0, 32)
  const config = { schemaVersion: 1, revision: 0, defaults: { enabled: true, dryRun: false, deliverableRoots: ['src'], checkIntervalMinutes: 5, scheduledIntervalMinutes: 15 }, workspaceOverrides: {} }
  const state = { schemaVersion: 1, revision: 0, ownerSessionId: 'owner', workspaceId: 'W', createdAt: 0, lastScheduledAt: 0,
    lastSuspicionAt: null, consecutiveOnTrack: 0, backoffUntil: null, hourKey: '2026-10-30T08', hourCalls: 0, dailyKey: '2026-10-30', dailyCalls: 0, dailyTokens: 0, episodes: [] }
  const injected = []
  const fakeLlm = { async *stream() {
    yield { type: 'text-delta', text: JSON.stringify({ verdict: 'on-track', severity: 'info', observed: 'fixture review', possibleIssue: 'fixture possible issue', confidence: 0.2 }) }
    yield { type: 'usage', usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 } }
  } }
  const f = await collaborationAssembly(t, {
    async readSession() { return { instance: { ownerSessionId: 'owner', controlWorkspaceId: 'W' }, policy: { extensionEnabled: true, workspaceEnabled: true } } },
  }, (_ports, _runtime, ctx, owner) => { ctx.provide('llm', fakeLlm); owner.model = { current: () => ({ provider: 'fixture', model: 'fixture' }) }; owner.inject = message => injected.push(message) }, new Map([
    ['workflows_supervision_config', new Map([['state', config]])],
    ['workflows_supervision_state_' + hash, new Map([['state', state]])],
  ]))
  await f.ctx.waterfall('tools/post-execute', { agent: f.owner, signal: signal(), name: 'write', callId: 'review-write', arguments: { path: 'src/a.ts' } }, Object.freeze({ isError: false, value: null, content: [] }), async () => ({ kind: 'accept' }))
  await new Promise(resolve => setTimeout(resolve, 30))
  const saved = f.units.get('workflows_supervision_state_' + hash).get('state')
  assert.equal(saved.dailyTokens, 15)
  assert.equal(saved.episodes.length, 1)
  assert.equal(saved.episodes[0].verdict, 'on-track')
  assert.equal(injected.length, 0)
})


test('assigned ticket off marks the scheduled episode as research/review', options, async t => {
  const hash = createHash('sha256').update('owner').digest('hex').slice(0, 32)
  const config = { schemaVersion: 1, revision: 0, defaults: { enabled: true, dryRun: true, deliverableRoots: ['src'], checkIntervalMinutes: 5, scheduledIntervalMinutes: 15 }, workspaceOverrides: {} }
  const state = { schemaVersion: 1, revision: 0, ownerSessionId: 'owner', workspaceId: 'W', createdAt: 0, lastScheduledAt: 0,
    lastSuspicionAt: null, consecutiveOnTrack: 0, backoffUntil: null, hourKey: '2026-10-30T08', hourCalls: 0, dailyKey: '2026-10-30', dailyCalls: 0, dailyTokens: 0, episodes: [] }
  const f = await collaborationAssembly(t, {
    async readSession() { return { instance: { ownerSessionId: 'owner', controlWorkspaceId: 'W' }, policy: { extensionEnabled: true, workspaceEnabled: true },
      assignment: { workflowId: 'flow', ticketIds: ['T1'] }, records: { tickets: [{ workflowId: 'flow', localTicketId: 'T1', revision: 1, value: { title: 'research', statuses: {}, suspicionMode: 'off' }, history: [] }] } } },
  }, undefined, new Map([
    ['workflows_supervision_config', new Map([['state', config]])],
    ['workflows_supervision_state_' + hash, new Map([['state', state]])],
  ]))
  await f.ctx.waterfall('tools/post-execute', { agent: f.owner, signal: signal(), name: 'write', callId: 'research-write', arguments: { path: 'src/a.ts' } }, Object.freeze({ isError: false, value: null, content: [] }), async () => ({ kind: 'accept' }))
  await new Promise(resolve => setTimeout(resolve, 20))
  const document = await f.invoke('readSupervision', { sessionId: 'owner' })
  assert.equal(document.episodes.length, 1)
  assert.equal(document.episodes[0].ticketId, 'T1')
  assert.equal(document.episodes[0].research, true)
})

test('cached runtime unit preserves table-wide indeterminate latch after committed-but-rejected write', options, async t => {
  const f = await assembly(t), backend = f.ctx.get('storage').backend.get('fixture').kv, original = backend.open.bind(backend)
  let opens = 0
  backend.open = async descriptor => {
    const unit = await original(descriptor)
    if (descriptor.name !== 'workflows_uncertain_shared') return unit
    opens++; const put = unit.putRecord.bind(unit)
    unit.putRecord = async (...args) => { await put(...args); throw new Error('fixture committed-but-unacknowledged write') }
    return unit
  }
  const parser = value => ({ revision: value.revision, value: value.value })
  const one = await f.mounted.ports.openUnitStorage('uncertain_shared', parser)
  await assert.rejects(one.compareAndSwap(0, { revision: 1, value: 'maybe committed' }))
  const two = await f.mounted.ports.openUnitStorage('uncertain_shared', parser)
  assert.equal(one, two); assert.equal(opens, 1)
  await assert.rejects(two.read(), { code: 'storage-uncertain' })
  assert.throws(() => two.compareAndSwap(0, { revision: 1, value: 'cannot overwrite uncertainty' }), { code: 'storage-uncertain' })
})

test('startup background notification waits for real receipt registration before synchronous steer append', options, async t => {
  let pending, ready = false, accept, ackResolve
  const acknowledgements = [], ack = new Promise(resolve => { ackResolve = resolve })
  const f = await collaborationAssembly(t, {
    async notificationCommitted(...args) { acknowledgements.push(args); ackResolve() },
  }, async (ports, _runtime, ctx, owner) => {
    const session = await mountTestSession(ctx, createTestSessionStore(ctx), 'owner', { cwd: '/fixture' })
    owner.session = session
    ctx.on('session/flush', async actual => { assert.equal(actual, session) })
    owner.steer = message => { assert.equal(ready, true); session.append('user/message', message, { surfaceOp: 'append' }) }
    assert(ports.notificationObserverReady instanceof Promise)
    pending = ports.notificationObserverReady.then(async () => { ready = true; accept = await ports.notifyOwner(notificationInput, signal()) })
    // Never await the background job from this factory: Host still needs to
    // register the actual session/event observer against its returned Facade.
    assert.equal(ready, false)
  })
  await pending; await ack
  assert.equal(accept.status, 'accepted')
  assert.deepEqual(acknowledgements, [['owner', 'notification-1', accept.messageId]])
  assert.equal(f.mounted.ports.notificationObserverReady instanceof Promise, true)
})

test('actual DomainFacility restores the fixture raw KV Record shape across fresh mount without empty fallback', options, async t => {
  const one = await assembly(t)
  const parser = value => ({ revision: value.revision, value: value.value })
  const storage = await one.mounted.ports.openUnitStorage('restore_probe', parser)
  assert.equal(await storage.compareAndSwap(0, { revision: 1, value: 'retained across mount' }), true)
  await one.mounted.dispose()
  const two = await assembly(t, {}, undefined, one.units)
  const restored = await two.mounted.ports.openUnitStorage('restore_probe', parser)
  assert.notEqual(restored, storage)
  assert.deepEqual(await restored.read(), { revision: 1, value: 'retained across mount' })
  assert.equal(await restored.compareAndSwap(0, { revision: 1, value: 'must not silently reset' }), false)
})
