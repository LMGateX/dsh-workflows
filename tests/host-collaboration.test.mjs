import { fakeWorkspaceRegistry } from './fixtures/workspace-registry.mjs'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { registerHooks, createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import ts from 'typescript'
import { operatorPeer } from './fixtures/peer.mjs'
import { executeModelTool } from './fixtures/nested-tool.mjs'

// Explicit installed-SDK probes: no profile, GUI, server, or model provider.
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
  sdk = { ...await load('@deepseek-ai/cordis'), ...await load('@deepseek-ai/dsh-typert-registry'), ...await load('@deepseek-ai/dsh-api-gateway'), ...await load('@deepseek-ai/dsh-storage-domain'), ...await load('@deepseek-ai/dsh-tools'), ...await load('@deepseek-ai/dsh-session-store'), ...await load('@deepseek-ai/dsh-util-values'), ...await load('@deepseek-ai/dsh-system-prompt'), ...await load('@deepseek-ai/dsh-llm'), LocalFs: (await load('@deepseek-ai/dsh-fs-local')).default }
}
const signal = () => new AbortController().signal
const retiredTools = [
  'workflows_record', 'workflows_assign', 'workflows_delegate', 'workflows_responsibility', 'workflows_team',
  'workflows_audit', 'workflows_mapping', 'workflows_controls', 'workflows_history',
  'workflows_resource', 'workflows_window', 'workflows_worktree', 'workflows_decision',
]
function agent(id, cwd, origin, parentSession) {
  const descriptor = { type: 'subagent/descriptor', data: { version: 3, mode: 'continuable', provider: 'spawn', label: 'fixture' } }
  const header = { id, version: 4, createdAt: 0, cwd, isSeeded: false, ...(origin ? { origin } : {}), ...(parentSession ? { parentSession } : {}) }
  return { id, session: { header, ownEvents: () => origin ? [descriptor] : [] } }
}
function authorityFixture(workspacePath) {
  const owner = agent('owner', workspacePath), child = agent('child', workspacePath, 'subagent', owner.id), fork = agent('fork', workspacePath, undefined, owner.id)
  const agents = new Map([[owner.id, owner], [child.id, child], [fork.id, fork]])
  const workspace = { id: 'W', path: workspacePath, title: 'Fixture', sessionIds: ['owner', 'fork', 'cold'] }
  let saved, grant, observed = 0, released = 0
  const ctx = { agents: { get: id => agents.get(id) }, connection: { operator: { id: 'operator' } }, workspaceRegistry: fakeWorkspaceRegistry([workspace], id => agents.has(id)),
    sessionQuery: { async observeSession(id) { observed++; assert.equal(id, 'cold'); return { header: { ...child.session.header, id: 'cold' }, inheritedEventCount: 1, events: [{ type: 'subagent/descriptor', data: { version: 99 } }, ...child.session.ownEvents()], [Symbol.dispose]() { released++ } } } } }
  const storage = { async read() { return saved } }
  const grants = { async read() { return grant }, async compareAndSwap(expected, next) { if ((grant?.revision ?? 0) !== expected) return false; grant = next; return true } }
  return { ctx, owner, child, fork, agents, storage, grants, setSaved(value) { saved = value }, get observed() { return observed }, get released() { return released } }
}
const modelIdentity = (caller, sessionId) => ({ caller, sessionId, instance: { instrumentInstanceId: 'I', ownerSessionId: 'owner', controlWorkspaceId: 'W' }, scope: { kind: 'coordinator' } })
const collaborationPolicy = { revision: 0, extensionEnabled: true, defaults: { windows: { enabled: true }, pendingDecisions: { enabled: true } }, workspaceOverrides: { W: { workspace: { enabled: true } } } }
const policyUnits = policy => new Map([['workflows_controls', new Map([['state', { schemaVersion: 1, revision: 0, policy, instances: [], associations: [] }]])]])
function installStorage(ctx, units) {
  const backend = { kv: { async open(descriptor) {
    let rows = units.get(descriptor.name); if (!rows) { rows = new Map(); units.set(descriptor.name, rows) }
    return { async loadAll() { return { global: null, tables: { records: Object.fromEntries(rows) } } }, async putRecord(table, key, value) { assert.equal(table, 'records'); rows.set(key, structuredClone(value)) }, async deleteRecord(table, key) { rows.delete(key) }, async close() {} }
  } } }
  ctx.provide('storage', { backend: { get: () => backend } })
  const domain = new sdk.DomainFacility(ctx, { backend: 'fixture' })
  ctx.provide('storageDomain', domain)
  return domain
}
async function assembly(t, runtimeExtras = {}, factorySetup, seedUnits = new Map(), { workingDirectory = true, workspacePath = '/fixture' } = {}) {
  const ctx = new sdk.Context(), f = authorityFixture(workspacePath)
  const operator = operatorPeer(ctx)
  ctx.provide('connection', { operator, rpc: { intercept() { return async () => {} } } })
  ctx.provide('agents', { get: id => f.agents.get(id), list: () => [...f.agents.values()] })
  ctx.provide('workspaceRegistry', f.ctx.workspaceRegistry)
  ctx.provide('sessionQuery', f.ctx.sessionQuery)
  if (workingDirectory) ctx.provide('workingDirectory', { async ensure() { return f.owner.session.header.cwd } })
  new sdk.TypertRegistry(ctx)
  new sdk.SystemPrompt(ctx, sdk.SystemPrompt.Config({}))
  new sdk.ToolsService(ctx)
  const { NativeToolRegistry } = await load('@deepseek-ai/dsh-tools/pipeline')
  ctx.tools.setRoot(new NativeToolRegistry())
  const units = new Map([...seedUnits].map(([name, rows]) => [name, new Map(rows)]))
  const domainFacility = installStorage(ctx, units)
  const calls = [], events = []
  const owned = sdk.createUserMessage({ content: [{ type: 'text', text: 'plugin snapshot' }], source: { kind: 'test-instrument', form: 'instructions' } })
  let permissionTail = Promise.resolve()
  const runtime = {
    serializePolicyPermission(effect) { const result = permissionTail.then(effect); permissionTail = result.catch(() => {}); return result },
    async readPolicy(caller) { calls.push(caller); return units.get('workflows_controls')?.get('state')?.policy ?? { revision: 0, extensionEnabled: false, defaults: {}, workspaceOverrides: {} } },
    async savePolicy(caller, intent, expectedRevision) { calls.push(caller); return { ...intent, revision: expectedRevision + 1 } },
    async readSession(caller, sessionId) { calls.push(caller); return { sessionId, capabilities: api.HOST_CAPABILITIES } },
    // Required explicit model-only capability; no production full-read fallback.
    async readModelIdentity(caller, sessionId) { return modelIdentity(caller, sessionId) },
    async created() {}, async observe(event) { events.push(event) }, async preStep() { return [owned] },
    async postExecute() {}, context() { return '' }, async dispose() { events.push({ kind: 'runtime-dispose' }) }, ...runtimeExtras,
  }
  const mounted = await api.mountHost(ctx, { createRuntime: async ports => { factorySetup?.(ports, runtime, ctx, f.owner); return runtime } })
  const gateway = new sdk.TypertGatewayService(ctx, {})
  t.after(async () => { await mounted.dispose(); await domainFacility.closeAll() })
  const invoke = (method, args = {}, peer = operator) => gateway.invoke({ namespace: 'workflowsControls', method, args, peer, signal: signal() })
  return { ctx, mounted, gateway, invoke, calls, events, owner: f.owner, owned, units, runtime }
}

const collaborationAssembly = (t, runtimeExtras, factorySetup, environment) => assembly(t, runtimeExtras, factorySetup, policyUnits(collaborationPolicy), environment)

test('installed PTC forwards native results and peer contexts without publishing worktree tracking', { ...options, timeout: 10000 }, async t => {
  const [{ AgentRegistry }, { AgentLoop }, { SessionProjectionRegistry }, { createRuntime }, ptc] = await Promise.all([
    load('@deepseek-ai/dsh-agent'), load('@deepseek-ai/dsh-agent-loop'), load('@deepseek-ai/dsh-session-projection'),
    import('../src/runtime.ts'), load('@deepseek-ai/dsh-tool-registry-ptc'),
  ])
  const ctx = new sdk.Context(), requests = [], admissions = [], postResults = [], typedValues = []
  const rejected = new Map(), obsolete = ['read', 'map', 'unmap', 'mapped', 'fixture-private-query']
  const tree = { created: true, path: '/fixture-tree-from-program', branch: 'program-tree', baseCommit: 'a'.repeat(40), repositoryRoot: '/fixture' }
  const outerId = 'snapshot-fixture-program'
  const owned = messages => messages.filter(message => message.source?.kind === 'workflows-controls')
  const peerMessages = new Map(['read_fixture', 'check_fixture', 'enter_worktree', 'run_code'].map(name => [name, sdk.createUserMessage({
    content: [{ type: 'text', text: `Peer context for ${name}` }], source: { kind: 'user' },
  })]))
  await ctx.plugin(sdk.TypertRegistry)
  await ctx.plugin((await load('@deepseek-ai/dsh-session-data-persisted')).default)
  await ctx.plugin(sdk.SessionStore)
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(AgentRegistry)
  await ctx.plugin(sdk.SystemPrompt, {})
  await ctx.plugin(sdk.ToolRuntime, {})
  ctx.provide('workingDirectory', { async ensure(_agent, control) { control?.throwIfAborted(); return '/fixture' } })
  // Real PTC root, bindings, completion and deferred contexts; inert interpreter.
  ctx.provide('ptcRuntime', {
    language: 'typescript', programFormat: 'function-body',
    resolve: request => ({ ...request, timeoutMs: 60000 }),
    async run({ bindings }) {
      for (const name of retiredTools) assert.equal(bindings[0].functions[name], undefined, name)
      const { read_fixture, check_fixture, enter_worktree, workflows_recommendation } = bindings[0].functions
      typedValues.push(await read_fixture({}), await check_fixture({}), await enter_worktree({}))
      for (const action of obsolete) {
        try { await workflows_recommendation({ request: { action } }) }
        catch (error) { rejected.set(action, error.message) }
      }
      typedValues.push(await workflows_recommendation({ request: { action: 'help' } }))
      return { output: [] }
    },
    async release() {},
  })
  await ctx.plugin(ptc)
  for (const name of ['read_fixture', 'check_fixture']) ctx.tools.register(sdk.defineTool({
    name, description: 'Benign fixture tool', parameters: {},
    output: { schema: { type: 'string' }, render: (_, text) => [{ type: 'text', text }] },
    async execute() { return `Native result for ${name}` },
  }))
  ctx.tools.register(sdk.defineTool({
    name: 'enter_worktree', description: 'Synthetic result in the native worktree shape', parameters: {},
    output: { schema: { type: 'object', additionalProperties: false,
      properties: { created: { type: 'boolean' }, ...Object.fromEntries(['path', 'branch', 'baseCommit', 'repositoryRoot'].map(key => [key, { type: 'string' }])) } },
      render: () => [{ type: 'text', text: 'Native worktree creation receipt' }] },
    async execute() { return tree },
  }))
  await ctx.plugin(sdk.LlmRuntime)
  ctx.llm.registerAdapter(['fixture'], new class extends sdk.LlmAdapter {
    async resolveModel(provider, id) { return { provider, id, name: id, toolUpdate: 'in-history' } }
    async *stream(request) {
      requests.push(request)
      if (requests.length === 1) {
        yield { type: 'block-start', index: 0, blockType: 'tool-call' }
        yield { type: 'block-end', index: 0, block: { type: 'tool-call', id: outerId, name: 'run_code',
          arguments: JSON.stringify({ code: '/* inert fixture */', description: 'Dispatch three synthetic tools' }) } }
        yield { type: 'finish', reason: { kind: 'tool-calls' } }
      } else yield { type: 'finish', reason: { kind: 'stop' } }
    }
  }())
  await ctx.plugin(AgentLoop, { maxParallelToolCalls: 10 })
  ctx.provide('connection', { operator: operatorPeer(ctx), rpc: { intercept() { return async () => {} } } })
  const workspace = { id: 'W', path: '/fixture', sessionIds: ['ptc-snapshot-owner'] }
  ctx.provide('workspaceRegistry', fakeWorkspaceRegistry([workspace]))
  ctx.provide('sessionQuery', { async observeSession() { throw new Error('Unexpected cold lookup in live-owner test') } })
  const domain = installStorage(ctx, policyUnits(collaborationPolicy))
  await ctx.fiber.await()
  const handle = await ctx.agents.create({ sessionId: 'ptc-snapshot-owner', meta: { cwd: '/fixture' }, agentOptions: { provider: 'fixture', model: 'fixture' } })
  const { agent } = handle
  let runtime, mounted
  t.after(async () => { await mounted?.dispose(); await handle.dispose(); await domain.closeAll(); await ctx.fiber.dispose() })
  mounted = await api.mountHost(ctx, { async createRuntime(ports) { runtime = await createRuntime(ports); return runtime } })
  ctx.on('tools/post-execute', async (exec, _result, next) => {
    const decision = await next(), peer = peerMessages.get(exec.name)
  return !peer || decision.kind !== 'accept' ? decision : { ...decision, additionalContexts: [...decision.additionalContexts ?? [], peer] }
  })
  ctx.on('tools/post-execute', async (exec, result, next) => {
    const decision = await next()
    postResults.push({ name: exec.name, result, decision, rootCallId: exec.rootCallId })
    return decision
  }, { prepend: true })
  ctx.on('agent/pre-step', async (input, next) => {
    const decision = await next()
    if (input.agent === agent && decision.kind === 'enter') admissions.push({ input: input.messages, accepted: decision.messages })
    return decision
  }, { prepend: true })
  const input = sdk.createUserMessage({ content: [{ type: 'text', text: 'Ordinary native input' }], source: { kind: 'user' } })
  agent.followup(input)
  await agent.whenIdle()
  assert.equal(requests.length, 2)
  assert.deepEqual(typedValues.slice(0, 2), ['Native result for read_fixture', 'Native result for check_fixture'])
  assert.deepEqual(typedValues[2].value, tree)
  assert.equal(typedValues[2].text, 'Native worktree creation receipt')
  assert.deepEqual([...rejected.keys()], obsolete)
  assert.doesNotMatch(rejected.get('fixture-private-query'), /fixture-private-query/)
  assert.match(JSON.stringify(typedValues[3]), /prepare/)
  assert.doesNotMatch(JSON.stringify(typedValues[3]), /workflows_(record|mapping|assign|history|audit|controls)/)
  const peerPosts = postResults.filter(post => post.name !== 'workflows_recommendation')
  assert.deepEqual(peerPosts.map(post => post.name), [...peerMessages.keys()])
  for (const { name, decision, result, rootCallId } of peerPosts) {
    assert.equal(rootCallId, outerId)
    assert.equal(result.isError, false)
    assert.deepEqual(decision.additionalContexts, [peerMessages.get(name)], `${name} post-execute adds no owned contexts`)
  }
  assert.equal(admissions.length, 2)
  assert.deepEqual(admissions[0].accepted[0], input)
  assert.deepEqual(owned(admissions[1].input), [], 'the native PTC result inbox contains no tool-result snapshots')
  const [first] = owned(admissions[0].accepted)
  assert.match(first.content[0].text, /Current runtime facts/)
  assert.deepEqual(owned(admissions[1].accepted), [], 'native creation is not a collaboration update')
  for (const request of requests) {
    const snapshots = owned(request.messages)
    assert.deepEqual(snapshots.map(message => message.id), [first.id])
    assert(!JSON.stringify(snapshots).includes(tree.path))
  }
  const events = agent.session.ownEvents(), userMessages = events.filter(event => event.type === 'user/message').map(event => event.data)
  assert.deepEqual(owned(userMessages).map(message => message.id), [first.id])
  for (const peer of peerMessages.values()) {
    assert.equal(requests[1].messages.filter(message => message.id === peer.id).length, 1, 'the next request keeps each peer context once')
    assert.equal(userMessages.filter(message => message.id === peer.id).length, 1, 'the native log preserves the peer context')
  }
  const outerResult = events.find(event => event.type === 'tool/result' && event.data.message.toolCallId === outerId)
  assert(outerResult, 'the native log records the outer result')
  assert.equal(outerResult.data.message.isError, false, 'the program can catch the failed read and continue')
  const dispatches = events.filter(event => event.type === 'tool/ptc-dispatch')
  assert.deepEqual(dispatches.map(event => [event.data.name, event.data.isError]), [
    ['read_fixture', false], ['check_fixture', false], ['enter_worktree', false],
    ...obsolete.map(() => ['workflows_recommendation', true]), ['workflows_recommendation', false],
  ])
  assert(dispatches.every(event => event.data.rootCallId === outerId))
  const caller = { kind: 'user', principalId: 'user:operator', sessionId: null }
  const observations = (await runtime.readSession(caller, agent.id, signal())).worktreeObservations
  assert.equal(observations, undefined)
})

test('retired tools and Remote endpoints cannot reach a retained adapter', options, async t => {
  const requests = []
  const retained = (...args) => { requests.push(args) }
  const f = await collaborationAssembly(t, { resourceAction: retained, worktreeAction: retained, applyTicketWindow: retained, applyInstrument: retained, delegate: retained, assign: retained, historyAction: retained, responsibility: retained })
  assert.equal(f.mounted.ports.createContinuable, undefined)
  assert.equal(f.mounted.ports.authorizeInitialChildCwd, undefined)
  for (const name of retiredTools) {
    assert.equal(f.ctx.tools.get(name), undefined)
    assert.equal((await execute(f, name, { action: 'read' })).isError, true)
  }
  const command = { action: 'put-workflow', workflowId: 'flow', operationId: 'O', expectedRevision: 0, value: { title: 'Catalog', axes: [] } }
  assert.equal((await execute(f, 'workflows_record', { action: 'apply', command })).isError, true)
  for (const method of ['resourceAction', 'worktreeAction', 'applyTicketWindow', 'applyInstrument', 'responsibility', 'grantPolicy', 'readSupervisionConfig', 'saveSupervisionConfig']) {
    await assert.rejects(f.invoke(method, { sessionId: 'owner', request: { action: 'read' } }), /no active Remote method/)
  }
  assert.deepEqual(requests, [])
})

test('history service routes operator input and rejects unavailable legacy runtimes explicitly', options, async t => {
  const f = await collaborationAssembly(t, { async historyAction(caller, sessionId, request) { return { principalId: caller.principalId, sessionId, request } } })
  const request = { action: 'query', query: { kind: 'task-reference' } }
  assert.deepEqual(await f.invoke('historyAction', { sessionId: 'owner', request }), { principalId: 'user:operator', sessionId: 'owner', request })
  await assert.rejects(f.invoke('historyAction', { sessionId: 'owner', request: { ...request, illegal: undefined } }))
  const legacy = await assembly(t)
  await assert.rejects(legacy.invoke('historyAction', { sessionId: 'owner', request: { action: 'query' } }), { code: 'feature-disabled' })
})

test('retired dispatch registers neither private checkpoints nor execution guards', options, async t => {
  const f = await assembly(t)
  for (const key of ['flushSession', 'installNativeGuard', 'installManagedGuard', 'createContinuable', 'authorizeInitialChildCwd']) {
    assert.equal(f.mounted.ports[key], undefined, key)
  }
})

const execute = (f, name, request, agent = f.owner) => executeModelTool(f.ctx, { name, arguments: { request }, callId: 'collaboration-call', agent, signal: signal() }, load)

test('history service authenticates the operator and crosses only strict JSON to the runtime', options, async t => {
  const calls = []
  const f = await assembly(t, { async historyAction(caller, sessionId, request, control) { calls.push({ caller, sessionId, request, control }); return { action: request.action, sessionId } } })
  assert.deepEqual(await f.invoke('historyAction', { sessionId: 'owner', request: { action: 'query', limit: 5 } }), { action: 'query', sessionId: 'owner' })
  assert.equal(calls[0].caller.principalId, 'user:operator')
  assert.equal(calls[0].control.aborted, false)
  await assert.rejects(f.invoke('historyAction', { sessionId: 'owner', request: { action: 'query' } }, operatorPeer(f.ctx, { id: 'stranger' })))
  await assert.rejects(f.invoke('historyAction', { sessionId: 'owner', request: { action: 'query', forged: undefined } }))
  assert.equal(calls.length, 1)
})
