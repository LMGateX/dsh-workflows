import { fakeWorkspaceRegistry } from './fixtures/workspace-registry.mjs'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { registerHooks, createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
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
test('retained agent policy grants cannot authorize a write', options, async () => {
  const f = authorityFixture(), port = api.createHostAuthority(f.ctx, f.storage, f.grants)
  await port.authority.authorizePolicy('user:operator', 'write')
  await assert.rejects(port.authority.authorizePolicy('agent:owner', 'write'), { code: 'access-denied' })
  await f.grants.compareAndSwap(0, { schemaVersion: 1, revision: 1, grants: [{ sessionId: 'owner', enabled: true }] })
  await assert.rejects(port.authority.authorizePolicy('agent:owner', 'write'), { code: 'access-denied' })
  await assert.rejects(port.authority.authorizeSession('agent:owner', 'fork', 'read'), { code: 'access-denied' })
  await f.grants.compareAndSwap(1, { schemaVersion: 1, revision: 2, grants: [{ sessionId: 'owner', enabled: false }] })
  await assert.rejects(port.authority.authorizePolicy('agent:owner', 'write'), { code: 'access-denied' })
})
const collaborationPolicy = { revision: 0, extensionEnabled: true, defaults: { windows: { enabled: true }, pendingDecisions: { enabled: true } }, workspaceOverrides: { W: { workspace: { enabled: true } } } }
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
  assert.equal((await executeModelTool(f.ctx, { name: 'workflows_recommendation', arguments: { request: { action: 'help' } }, callId: 'browser-peer-call', agent: f.owner, signal: signal() }, load)).isError, false)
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

test('mounted recommendation supports preparation, adoption and help only', options, async t => {
  const f = await assembly(t)
  const { description, parameters } = f.ctx.tools.get('workflows_recommendation')
  assert.match(description, /Output schemaVersion:2/)
  assert.doesNotMatch(description, /put-workflow|put-task-reference|put-decision|put-ticket|set-task-progress|set-decision-view|adopt-decision-recommendation/)
  const variants = parameters.properties.request.oneOf
  assert.deepEqual(variants.map(row => row.properties.action.const), ['prepare', 'prepare', 'adopt', 'help'])
  for (const variant of variants) assert.equal(variant.additionalProperties, false)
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
  const command = { action: 'put-workflow', workflowId: 'flow', operationId: 'O', expectedRevision: 0, value: { title: 'Catalog', axes: [] } }
  await assert.rejects(f.invoke('applyInstrument', { sessionId: 'owner', command }))
  assert.equal(f.units.size, 2, 'mount opens only the documents it reads')
  assert.deepEqual([...f.units.keys()].sort(), ['workflows_authoring_sessions', 'workflows_controls'])
  assert.equal(await f.mounted.ports.instrumentStorage.read('missing'), undefined)
  assert.equal(await f.mounted.ports.windowStorage.read('missing'), undefined)
  assert.equal(f.units.size, 4, 'only instrument and window reads open additional domains')
  assert.equal(api.createAuthorizedGitRunner, undefined)
  for (const name of ['resourceStorage', 'captureResourceStorage', 'resourceLifecycle', 'gitRunnerForSession']) {
    assert.equal(name in f.mounted.ports, false, name)
  }
})
test('native tree results and peer contexts bypass even an available old observer', options, async t => {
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
  assert.deepEqual(observed, [])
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
  assert.equal((await execute('workflows_recommendation', { request: { action: 'help' } })).isError, false)
  assert.equal((await execute('workflows_controls', { request: { action: 'save', intent: { extensionEnabled: true, defaults: { workspace: { enabled: true },}, workspaceOverrides: {} }, expectedRevision: 0 } })).isError, true)
  assert.equal((await execute('workflows_record', { request: { action: 'read', principal: 'user:operator' } })).isError, true)
  const noCaller = await executeRegistryTool(f.ctx, { name: 'workflows_recommendation', arguments: { request: { action: 'help' } }, callId: 'no-caller', signal: signal() }, load)
  assert.equal(noCaller.isError, true)
  await assert.rejects(f.invoke('grantPolicy', { sessionId: 'owner', enabled: true, expectedRevision: 0 }), /no active Remote method/)
  assert.equal(f.units.has('workflows_policy_grants'), false)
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
  assert.equal(f.ctx.tools.get('workflows_recommendation'), undefined)
  assert.equal(f.events.at(-1).kind, 'runtime-dispose')
})

test('shared Client contribution is browser-safe strict schema data without retired execution or identity writes', options, async () => {
  const contract = await import('../src/controls/remote-contract.ts')
  assert.deepEqual(api.hostRemoteContribution().invocations, contract.REMOTE_CONTRIBUTION.descriptors)
  for (const descriptor of contract.REMOTE_CONTRIBUTION.descriptors) {
    assert.equal(descriptor.result.mode, 'strict')
    for (const parameter of descriptor.parameters) assert.equal(parameter.codec.mode, 'strict')
  }
  for (const name of ['applyInstrument', 'applyTicketWindow', 'resourceAction', 'worktreeAction', 'responsibility', 'grantPolicy', 'saveSupervisionConfig', 'readSupervisionConfig']) {
    assert.equal(contract.REMOTE_METHODS.includes(name), false, name)
    assert.equal(contract.REMOTE_CONTRIBUTION.descriptors.some(d => d.method === name), false, name)
  }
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

test('mounted observation transfers a large decision source once without leaking 3000 retired versions, but rechecks access and source health every time', options, async t => {
  const { createRuntime } = await import('../src/runtime.ts')
  const instance = { instrumentInstanceId: 'I', ownerSessionId: 'owner', controlWorkspaceId: 'W' }
  const author = { kind: 'agent', principalId: 'agent:owner', sessionId: 'owner' }
  const events = [{ revision: 1, recordedAt: 1, author, command: { action: 'put-workflow', operationId: 'flow', workflowId: 'flow', expectedRevision: 0, value: { title: 'Observed flow', axes: [] } } }]
  const { upgradeInstrumentDocument, initialInstrumentDocument } = await import('../src/controls/instrument-state.ts')
  const initial = upgradeInstrumentDocument(initialInstrumentDocument(instance), true)
  for (let i = 1; i <= 3000; i++) events.push({ revision: i + 1, recordedAt: i + 1, author, command: { action: 'put-task-reference', operationId: 'ref-' + i, workflowId: 'flow', localTicketId: 'one', expectedRevision: i, value: { source: { kind: 'unverified' }, locator: 'fixture-' + i, label: 'historical label '.repeat(20) } } })
  const units = new Map([
    ['workflows_controls', new Map([['state', { schemaVersion: 1, revision: 0, policy: collaborationPolicy, instances: [instance], associations: [{ sessionId: 'owner', instrumentInstanceId: 'I', parentSessionId: null }] }]])],
    ['workflows_instruments', new Map([['I', { ...initial, revision: events.length, events }]])],
  ])
  let elapsed = 0, reads = 0, brokenRecords = false, queueRuntime
  t.mock.method(performance, 'now', () => elapsed)
  const f = await assembly(t, {}, async (ports, _fixture, ctx, owner) => {
    owner.session = await mountTestSession(ctx, createTestSessionStore(ctx), 'owner', { cwd: '/fixture' })
    ctx.provide('subagents', { listDescendants: async () => [] })
    // Large bodies, not a wide graph: equality is intentionally bounded for unfamiliar projections.
    const decisions = Array.from({ length: 125 }, (_, i) => ({ id: `question-${i}`, questionRevision: 1,
      addressee: 'user', question: 'Q'.repeat(4000), context: 'C'.repeat(4000), events: [{ kind: 'proposed', ref: `p${i}` }] }))
    const text = JSON.stringify({ revision: 1, decisions })
    ports.readDeliverySource = async () => ({ root: '/fixture', text })
    const read = ports.instrumentStorage.read.bind(ports.instrumentStorage)
    ports.instrumentStorage.read = id => { reads++; if (brokenRecords) throw new Error('records source unavailable'); return read(id) }
    return queueRuntime = await createRuntime(ports)
  }, units)
  const observe = (token, peer) => f.invoke('readObservedSession', { request: { sessionId: 'owner', ...(token === undefined ? {} : { token }) } }, peer)
  await f.invoke('documentMapping', { sessionId: 'owner', request: { kind: 'decisions', action: 'map', operationId: 'observe-map',
    expectedRevision: 0, mapping: { workflowId: 'flow', source: 'decisions.md' } } })
  const first = await observe()
  assert.equal(first.status, 'current')
  assert(first.snapshot.records, JSON.stringify(first.snapshot.health))
  assert.equal(first.snapshot.records.decisions.length, 125)
  assert.equal(first.snapshot.records.decisions.at(-1).value.question, 'Q'.repeat(4000))
  assert.equal(first.snapshot.records.businessRevision, 3001)
  assert.deepEqual(first.snapshot.records.taskReferences, [])
  assert.doesNotMatch(JSON.stringify(first), /fixture-3000|historical label/)
  assert.deepEqual(first.snapshot, await f.invoke('readSession', { sessionId: 'owner' }), 'legacy read remains complete and unwrapped')
  const before = reads
  elapsed = 5000
  const unchanged = await observe(first.token)
  assert.equal(unchanged.status, 'unchanged')
  assert.deepEqual(unchanged, { status: 'unchanged', sessionId: 'owner', token: first.token })
  assert.equal(Buffer.byteLength(JSON.stringify(unchanged)) < 130, true)
  assert(Buffer.byteLength(JSON.stringify(first)) > 1_000_000)
  assert(reads > before, 'unchanged still checks the actual records source')
  await assert.rejects(observe(first.token, {}))
  const entered = Promise.withResolvers(), gate = Promise.withResolvers()
  const blocker = queueRuntime.serializePolicyPermission(async () => { entered.resolve(); await gate.promise })
  await entered.promise
  const write = f.invoke('savePolicy', { intent: { extensionEnabled: true, defaults: { workspace: { enabled: true }, windows: { ticketWindowSize: 7 } }, workspaceOverrides: {} }, expectedRevision: 0 })
  await new Promise(resolve => setImmediate(resolve))
  const afterSave = observe(first.token)
  gate.resolve(); await blocker; await write
  const changed = await afterSave
  assert.equal(changed.status, 'current')
  assert.equal(changed.snapshot.policy.configurationRevision, 1, 'old hint never overtakes the FIFO policy change')
  assert.deepEqual(changed.snapshot.policyGrants, { schemaVersion: 1, revision: 0, grants: [] })
  assert.notEqual(changed.token, first.token)
  brokenRecords = true; elapsed = 10_000
  const degraded = await observe(changed.token)
  assert.equal(degraded.status, 'current')
  assert.equal(degraded.snapshot.records, null, 'a previous baseline cannot hide a current source failure')
  await f.invoke('savePolicy', { intent: { extensionEnabled: false, defaults: {}, workspaceOverrides: {} }, expectedRevision: 1 })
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
  for (const args of [{ request: { action: 'prepare' }, principal: 'user:operator' }, { request: { action: 'prepare', sessionId: 'another-root' } }]) {
    const outcome = await executeModelTool(f.ctx, { name: 'workflows_recommendation', arguments: args, callId: 'forged-envelope', agent: f.owner, signal: signal() }, load)
    assert.equal(outcome.isError, true)
  }
})

test('a stale agent save cannot consume a legacy grant even while an operator save is queued', options, async t => {
  const grants = { schemaVersion: 1, revision: 1, grants: [{ sessionId: 'owner', enabled: true }] }
  const { createRuntime } = await import('../src/runtime.ts')
  let runtime
  const f = await collaborationAssembly(t, {}, async ports => runtime = await createRuntime(ports),
    new Map([['workflows_policy_grants', new Map([['state', grants]])]]))
  const gate = Promise.withResolvers()
  const blocker = runtime.serializePolicyPermission(() => gate.promise)
  const save = f.invoke('savePolicy', { intent: { extensionEnabled: true, defaults: { workspace: { enabled: true } }, workspaceOverrides: {} }, expectedRevision: 0 })
  const intent = { extensionEnabled: false, defaults: {}, workspaceOverrides: {} }
  const stale = executeRegistryTool(f.ctx, { name: 'workflows_controls', arguments: { request: { action: 'save', intent, expectedRevision: 1 } }, callId: 'stale-save', agent: f.owner, signal: signal() }, load)
  gate.resolve(); await blocker; await save
  assert.equal((await stale).isError, true)
  await assert.rejects(runtime.savePolicy(api.agentCaller(f.ctx, f.owner), intent, 1, signal()), { code: 'access-denied' })
  const current = await f.invoke('readPolicy')
  assert.equal(current.revision, 1)
  assert.equal(current.extensionEnabled, true)
  assert.deepEqual(f.units.get('workflows_policy_grants').get('state'), grants)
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
