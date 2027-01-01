import { fakeWorkspaceRegistry } from './workspace-registry.mjs'
import assert from 'node:assert/strict'
import { registerHooks, createRequire } from 'node:module'
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { isAbsolute, join } from 'node:path'
import ts from 'typescript'
import { operatorPeer } from './peer.mjs'
import { executeModelTool } from './nested-tool.mjs'

// Node 24 source loader, or exact packaged Host modules for an explicitly selected
// operator release test. No lib/package emission, live profile or model request.
const sourceRoot = new URL('../../src/', import.meta.url).href
const bundle = process.env.DSH_MATTPOCOCK_BUNDLE_ROOT
assert(bundle === undefined || (isAbsolute(bundle) && process.env.DSH_CONTROLS_HOST_ROOT),
  'archive/installed bundle verification requires absolute package and exact SDK paths')
const bundleLib = bundle === undefined ? undefined : pathToFileURL(join(realpathSync(bundle), 'lib') + '/').href
const sdkRequire = createRequire(process.env.DSH_CONTROLS_HOST_ROOT
  ? pathToFileURL(join(process.env.DSH_CONTROLS_HOST_ROOT, 'package.json'))
  : new URL('../../package.json', import.meta.url))
registerHooks({
  resolve(specifier, context, next) {
    if (bundleLib !== undefined && context.parentURL !== undefined) {
      const named = specifier.startsWith('.') || specifier.startsWith('file:') ? new URL(specifier, context.parentURL).href : undefined
      if (named?.startsWith(sourceRoot) && named.endsWith('.ts')) {
        const url = bundleLib + named.slice(sourceRoot.length, -3) + '.js'
        assert(existsSync(new URL(url)), 'the expected Host module is missing from the selected bundle')
        return { url, shortCircuit: true }
      }
      // A bare extracted archive has no installed dependencies. Resolve its declared parser
      // from the frozen development lock; the PluginManager test installs the actual tgz.
      if (context.parentURL.startsWith(bundleLib) && specifier === 'yaml') {
        const local = createRequire(import.meta.url)
        const declared = JSON.parse(readFileSync(join(bundle, 'package.json'), 'utf8')).dependencies?.yaml
        assert.equal(declared, local('yaml/package.json').version)
        return { url: pathToFileURL(local.resolve(specifier)).href, shortCircuit: true }
      }
      if (context.parentURL.startsWith(bundleLib) && (specifier.startsWith('@deepseek-ai/') || specifier === 'zod'))
        return { url: pathToFileURL(sdkRequire.resolve(specifier)).href, shortCircuit: true }
    }
    if (context.parentURL?.startsWith(sourceRoot)) {
      if (specifier.startsWith('.') && specifier.endsWith('.js')) {
        const candidate = new URL(specifier.slice(0, -3) + '.ts', context.parentURL)
        if (existsSync(candidate)) return { url: candidate.href, shortCircuit: true }
      }
      if (specifier.startsWith('@deepseek-ai/') || specifier === 'zod')
        return { url: pathToFileURL(sdkRequire.resolve(specifier)).href, shortCircuit: true }
    }
    return next(specifier, context)
  },
  load(url, context, next) {
    if (url.startsWith(sourceRoot) && url.endsWith('.ts')) return {
      format: 'module', shortCircuit: true,
      source: ts.transpileModule(readFileSync(fileURLToPath(url), 'utf8'), {
        fileName: fileURLToPath(url), compilerOptions: {
          target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, verbatimModuleSyntax: true,
        },
      }).outputText,
    }
    return next(url, context)
  },
})
export const core = {
  ...await import('../../src/controls/index.ts'),
  ...await import('../../src/controls/windows.ts'),
  ...await import('../../src/controls/versioned-storage.ts'),
  ...await import('../../src/controls/remote-contract.ts'),
}
export const host = await import('../../src/host.ts')
export const { createRuntime } = await import('../../src/runtime.ts')
export const loadSDK = name => import(pathToFileURL(sdkRequire.resolve(name)).href)
const load = loadSDK
// Only exact-Host composition probes mount Session projections; the standalone
// suite does not depend directly on that package. Resolve it from the same CLI.
const sessionProjection = process.env.DSH_CONTROLS_HOST_ROOT
  ? await load('@deepseek-ai/dsh-session-projection')
  : {}
export const sdk = {
  ...await load('@deepseek-ai/cordis'), ...await load('@deepseek-ai/dsh-storage-domain'),
  ...await load('@deepseek-ai/dsh-tools'), ...await load('@deepseek-ai/dsh-tools/pipeline'), ...await load('@deepseek-ai/dsh-system-prompt'),
  ...await load('@deepseek-ai/dsh-typert-registry'), ...await load('@deepseek-ai/dsh-llm'),
  ...sessionProjection,
}
export const signal = () => new AbortController().signal
export const operator = Object.freeze({ kind: 'user', principalId: 'user:operator', sessionId: null })
export const caller = sessionId => ({ kind: 'agent', principalId: 'agent:' + sessionId, sessionId })
export function deferred() {
  let resolve, reject
  const promise = new Promise((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
// These are controlled metadata objects, NOT instantiated SDK Agents or running models.
// Exact object identity is passed to created/observe, never inferred from a returned string.
export function actualAgent(id, { parent, managed = false, cwd = '/fixture' } = {}) {
  const descriptor = { type: 'subagent/descriptor', data: { version: 3, mode: 'continuable', provider: 'spawn', label: 'fixture' } }
  return { id, session: {
    id,
    header: { id, version: 4, createdAt: 0, cwd, isSeeded: false,
      ...(parent ? { parentSession: parent } : {}), ...(managed ? { origin: 'subagent' } : {}) },
    // Ordinary fixture sessions start with a known empty committed input log.
    ...(managed ? {} : { seq: 0, readEvents: async () => [] }),
    ownEvents: () => managed ? [descriptor] : [],
  } }
}
export const policy = (windows = { enabled: true, ticketWindowSize: 2, runningSubagentLimit: 2 }, more = {}) => ({
  extensionEnabled: true, defaults: { workspace: { enabled: true },
    ticketProgress: { enabled: true }, pendingDecisions: { enabled: true }, windows, ...more,
  }, workspaceOverrides: {},
})
export const workflow = { title: '任务自定义', axes: [{ axisKey: 'delivery', label: '业务交付', counting: 'exclusive', statuses: [{ statusKey: 'partial', label: '部分' }, { statusKey: 'repair', label: '回访' }] }] }
export const ticket = (status = 'partial', summary = '原样业务报告') => ({ title: '任务票', statuses: { delivery: [status] }, summary })

/** In-memory optional native Team port. No models, persisted board or production Session. */
export function teamFixture({ ctx, root, agents }, { enabled = true, tasks = [], native = false } = {}) {
  const board = { enabled, tasks, unavailable: false, rootUnavailable: false, reads: 0 }
  const subagents = {
    rootOf(agent) {
      if (board.rootUnavailable || agents.get(agent.id) !== agent) throw new Error('native root unavailable')
      let current = agent
      while (current.session.header.origin === 'subagent') {
        current = agents.get(current.session.header.parentSession)
        if (current === undefined) throw new Error('missing parent')
      }
      return current
    },
    async listDescendants(owner) {
      return [...agents.values()].filter(agent => agent.id !== owner && subagents.rootOf(agent).id === owner)
        .map(agent => ({ kind: 'child', id: agent.id, path: agent.id, label: agent.id, mode: 'continuable', activity: agent.status ?? 'idle' }))
    },
    namesOf(agent) { return { self: agent.id } },
  }
  ctx.provide('subagents', subagents)
  if (!native) ctx.provide('agentTeams', {
    isEnabled: agent => agent === root && board.enabled,
    listTasks(agent) {
      assert.strictEqual(agent, root); board.reads++
      if (board.unavailable) throw new Error('unreadable board')
      return board.tasks
    },
  })
  board.setMode = enabled => { board.enabled = enabled; ctx.emit('session/event', root.session, { type: 'team/mode', data: { enabled } }) }
  board.setTasks = tasks => { board.tasks = tasks; ctx.emit('session/event', root.session, { type: 'team/task', data: {} }) }
  return board
}
let serial = 0
export async function fixture(t, { known = false, initialPolicy, consumptionTimeoutMs = 200, now } = {}) {
  const agents = new Map()
  for (const a of [actualAgent('root'), actualAgent('other'), actualAgent('fork', { parent: 'root' }),
    actualAgent('old-child', { parent: 'root', managed: true, cwd: '/different-worktree' })]) agents.set(a.id, a)
  // This fixture is the native host: created children are live sessions and a disposed
  // session is gone. The S count under test reads these facts, never the plugin's ledger.
  const nativeLive = new Set()
  const cold = new Map(), observations = [], gitCalls = [], guards = [], notificationCalls = [], stops = []
  let stopRevision = 0, nativeRevision = 0
  const controlsStorage = new core.MemoryControlsStorage()
  const instrumentStorage = new core.MemoryInstrumentStorage()
  const windowStorage = new core.MemoryWindowStorage()
  // Obsolete ports are tripwires only: no legacy parser, adapter or lifecycle runs.
  const resourceStorage = new core.MemoryVersionedStorage(value => value)
  const grants = new core.MemoryVersionedStorage(core.parsePolicyGrants)
  const workspace = { id: 'W', path: '/fixture', title: 'fixture' }
  const ctx = {
    agents: { get: id => agents.get(id), list: () => [...agents.values()] },
    connection: { operator: { id: 'operator' } },
    workspaceRegistry: fakeWorkspaceRegistry([workspace], id => agents.has(id) || cold.has(id)),
    sessionQuery: { async observeSession(id) {
      observations.push(id); const a = cold.get(id)
      if (!a) throw new core.ControlsError('unknown-session', 'no actual metadata')
      return { header: a.session.header, inheritedEventCount: 1,
        events: [{ type: 'subagent/descriptor', data: { version: 99 } }, ...a.session.ownEvents()],
        [Symbol.dispose]() { observations.push('released:' + id) },
      }
    } },
  }
  let runtime
  let notify = async () => ({ status: 'offline', messageId: null })
  const units = new Map()
  /** @type {import('../../src/host.ts').HostPorts} */
  const ports = {
    controlsStorage, instrumentStorage, windowStorage, resourceStorage,
    ...host.createHostAuthority(ctx, controlsStorage, grants), capabilities: host.HOST_CAPABILITIES,
    makeSnapshotMessage: host.makeSnapshotMessage,
    async notifyOwner(notice, control) { control.throwIfAborted(); notificationCalls.push(notice); return notify(notice, control) },
    liveAgent: id => agents.get(id), liveAgents: () => [...agents.values()],
    // Controlled program-port fixture only; real path authorization is exercised by Host tests.
    async authorizeInitialChildCwd(exec,cwd) { exec.signal.throwIfAborted(); if(agents.get(exec.agent.id)!==exec.agent)throw new Error('fixture parent changed'); if(typeof cwd!=='string'||!cwd.startsWith('/'))throw new Error('fixture cwd malformed') },
    async nativeActivity() { return { known, reason: known ? null : 'native-subagent-activity-lower-bound', liveAgents: [...agents.values()] } },
    async nativeSubagentActivity() { return { known, running: nativeLive.size, total: nativeLive.size, reason: known ? null : 'native-subagent-activity-lower-bound' } },
    nativeSubagentStops() { return stops },
    nativeSubagentCountRevision() { return stopRevision + nativeRevision },
    // Controlled Adapter knowledge, not an SDK execution receipt or a private-counter probe.
    nativeSubagentCountState() { return { revision: stopRevision + nativeRevision, known, reason: known ? null : 'native-subagent-activity-lower-bound', available: true, memberSessionIds: [...nativeLive] } },
    installNativeGuard(guard) { guards.push(guard); return () => { guards.splice(guards.indexOf(guard), 1) } },
    installManagedGuard(guard) { guards.push(guard); return () => { guards.splice(guards.indexOf(guard), 1) } },
    async openRuntimeStorage(parse) { return ports.openUnitStorage('runtime_bindings', parse) },
    async openUnitStorage(name, parse) {
      if (!units.has(name)) units.set(name, new core.MemoryVersionedStorage(parse))
      return units.get(name)
    },
    async readPolicyGrants() { return await grants.read() ?? { schemaVersion: 1, revision: 0, grants: [] } },
    gitRunnerForSession(sessionId) { gitCalls.push(sessionId); assert.fail('retired Git runner invoked') },
  }
  // The native host would report a created child as live and a disposed one as gone;
  // both observations reach the fixture through the runtime facade the test drives.
  const wrapRuntime = instance => {
    const created = instance.created.bind(instance), observe = instance.observe.bind(instance)
    instance.created = async (who, control, agent) => { if (!nativeLive.has(agent.id)) { nativeLive.add(agent.id); nativeRevision += 1 } return await created(who, control, agent) }
    instance.observe = async event => {
      // A session stays native-live while its current Agent object is resident; disposing a
      // superseded run of the same session id is not the session going away.
      if (event.kind === 'agent-disposed') {
        const current = event.actualAgent === undefined ? undefined : agents.get(event.actualAgent.id)
        if ((current === undefined || current === event.actualAgent) && nativeLive.delete(event.sessionId)) nativeRevision += 1
      }
      return await observe(event)
    }
    return withLegacySeed(instance, ports)
  }
  runtime = wrapRuntime(await createRuntime(ports, { runtimeId: 'fixture-' + ++serial, consumptionTimeoutMs, ...(now ? { now } : {}) }))
  t.after(() => runtime.dispose())
  if (initialPolicy) await runtime.savePolicy(operator, initialPolicy, 0, signal())
  const f = { runtime, ports, agents, nativeLive, cold, stops, ctx, controlsStorage, instrumentStorage, windowStorage, resourceStorage,
    units, grants, observations, gitCalls, guards, notificationCalls,
    setNotify(fn) { notify = fn },
    async reopen() { await runtime.dispose(); runtime = wrapRuntime(await createRuntime(ports, { runtimeId: 'fixture-' + ++serial, consumptionTimeoutMs, ...(now ? { now } : {}) })); f.runtime = runtime; return runtime },
    async read(id = 'root', who = operator) { return runtime.readSession(who, id, signal()) },
    async save(intent) { return runtime.savePolicy(operator, intent, (await runtime.readPolicy(operator, signal())).revision, signal()) },
    async apply(action, fields, id = 'root', who = caller(id)) {
      const before = await runtime.legacySnapshot(who, id)
      return runtime.seedLegacyIdentity(who, id, { operationId: 'business-' + ++serial, expectedRevision: before.businessRevision, workflowId: 'flow', action, ...fields }, signal())
    },
    async window(action, localTicketId, fields = {}, id = 'root') {
      return runtime.applyTicketWindow(caller(id), id, { operationId: 'ticket-' + ++serial, workflowId: 'flow', localTicketId, action, ...fields }, signal())
    },
    stop(item) { stops.push(item); stopRevision += 1 },
    async created(a) { agents.set(a.id, a); await runtime.created(caller(a.id), signal(), a) },
    async event(a, kind = 'agent-disposed', fields = {}) { return runtime.observe({ kind, sessionId: a.id, actualAgent: a, ...fields }) },
  }
  return f
}

// Test setup for historical inputs only. This writer is not mounted or packaged.
export function withLegacySeed(instance, ports) {
  assert.equal(instance.applyInstrument, undefined, 'identity writes must not be exposed by the real runtime')
  const controls = new core.WorkspaceControls(ports.controlsStorage, ports.authority)
  const legacy = new core.SessionInstruments(controls, ports.instrumentStorage, {
    async resolveAccess(principalId, sessionId, owner) {
      assert.equal(sessionId, owner.ownerSessionId, 'legacy seeds must belong to the owner')
      const author = principalId === operator.principalId ? operator : caller(sessionId)
      assert.equal(principalId, author.principalId)
      return { author, scope: { kind: 'coordinator' } }
    },
  })
  instance.legacySnapshot = async (who, id) => {
    await controls.ensureSession(operator.principalId, id)
    return legacy.read(who.principalId, id)
  }
  instance.seedLegacyIdentity = async (who, id, command, control) => {
    await controls.ensureSession(operator.principalId, id)
    return legacy.apply(who.principalId, id, command, control)
  }
  return instance
}

// Upgrade input only. Derive retained copies from the versioned originals, never
// from the result of the read or cleanup operation under test.
export async function seedLegacyHistory(f, sessionId = 'root') {
  const { createHash } = await import('node:crypto')
  const { SessionHistory, parseHistoryDocument } = await import('../../src/controls/history.ts')
  const { referenceIdentityHistory } = await import('../../src/controls/instruments.ts')
  const ports = f.runtimePorts ?? f.ports
  const records = await f.runtime.legacySnapshot(operator, sessionId)
  const key = records.instance.instrumentInstanceId
  const table = 'history_' + createHash('sha256').update(key).digest('hex').slice(0, 56)
  const storage = await ports.openUnitStorage(table, parseHistoryDocument)
  const history = new SessionHistory(records.instance, storage)
  const observations = []
  for (const row of [...records.workflows, ...records.taskReferences]) {
    const task = 'localTicketId' in row
    const recordId = task ? JSON.stringify([row.workflowId, row.localTicketId]) : row.workflowId
    for (const h of task ? referenceIdentityHistory(row) : row.history) observations.push({
      kind: task ? 'task-reference' : 'workflow', recordId, recordKey: recordId, version: h.revision,
      snapshot: { ...h.value, references: h.references },
      source: { kind: 'authored', domain: 'instruments', author: h.author, recordedAt: h.recordedAt, coverage: 'recorded-history' },
    })
  }
  const windows = await ports.windowStorage.read(key)
  for (const op of [...(windows?.retainedOperations ?? []), ...(windows?.operations ?? [])]) {
    if (op.kind !== 'knowledge') continue
    observations.push({
      kind: 'runtime-knowledge', recordId: key, recordKey: op.operationId, version: op.revision,
      snapshot: { operation: op, payload: JSON.parse(op.fingerprint) },
      source: { kind: 'program', domain: 'windows', author: op.caller === null ? null : { principalId: op.caller },
        recordedAt: null, coverage: 'recorded-history' },
    })
  }
  await history.capture(observations)
  return history
}

// Supply the source at the Host file boundary; bind through the real user path.
export async function bindTasks(f, workflowId, ticketIds, root = f.root?.id ?? 'root') {
  const ports = f.runtimePorts ?? f.ports ?? f.mounted.ports
  const fallback = ports.readDeliverySource ??= async () => { throw new Error('unknown fixture document') }
  const { configuration } = await f.runtime.deliveryMap(operator, root, { action: 'mapped' }, signal())
  const batch = 'Fixture' + configuration, source = `plans/${batch}/delivery.md`
  const nodes = ticketIds.map((_, i) => ({ node: 'D' + i, stage: 'ready' }))
  const handles = Object.fromEntries(nodes.map(({ node }, i) => [node, ticketIds[i]]))
  const text = ['## delivery', '```json', JSON.stringify({ batch, revision: 1, nodes }), '```'].join('\n')
  ports.readDeliverySource = async (who, path, ...args) => path === source && who.ownerSessionId === root
    ? { root: '/fixture', text } : fallback(who, path, ...args)
  const mapping = { workflowId, batch, source, section: 'delivery', rows: 'nodes', key: ['batch', 'node'],
    handles, display: { stage: 'stage' }, occupancy: { idle: ['ready'] } }
  return f.runtime.deliveryMap(operator, root, { action: 'map', operationId: 'bind-' + batch,
    expectedRevision: configuration, mapping }, signal())
}

// Installed SDK registries + actual mountHost/RuntimeFacade composition. No GUI/profile boot.
export async function mountedFixture(t, { workspacePath = '/fixture', futureNativeActivityKnown = false, seedUnits = new Map(), sessionLogs = new Map(), configureBeforeMount, onWorkflows, workflowManager, runtimeCreated, enabledNativeCounter = false, runReceipts = false, runReceiptReader } = {}) {
  const ctx = new sdk.Context(), agents = new Map(), nativeLive = new Set()
  const root = actualAgent('root', { cwd: workspacePath }), child = actualAgent('child', { cwd: workspacePath, parent: 'root', managed: true })
  agents.set(root.id, root); agents.set(child.id, child)
  const peer = operatorPeer(ctx)
  ctx.provide('connection', { operator: peer, rpc: { intercept() { return async () => {} } } })
  ctx.provide('agents', { get: id => agents.get(id), list: () => [...agents.values()] })
  const workspace = { id: 'W', path: workspacePath, title: 'Fixture', sessionIds: [root.id, child.id] }
  ctx.provide('workspaceRegistry', fakeWorkspaceRegistry([workspace], id => agents.has(id) || sessionLogs.has(id)))
  // Controlled cold-log fixture: only the child session ids a test registered have a readable
  // own-event suffix; every other id is an unreadable log (never invented data).
  const sessionReads = []
  ctx.provide('sessionQuery', { async observeSession(id) {
    const key = String(id)
    sessionReads.push(key)
    const events = sessionLogs.get(key)
    if (events === undefined) throw new Error('No cold session log for ' + key)
    return { header: { id: key, version: 4, createdAt: 0, cwd: workspacePath }, inheritedEventCount: 0, events, [Symbol.dispose]() {} }
  } })
  new sdk.TypertRegistry(ctx); new sdk.SystemPrompt(ctx, sdk.SystemPrompt.Config({})); new sdk.ToolsService(ctx)
  ctx.tools.setRoot(new sdk.NativeToolRegistry())
  const units = new Map([...seedUnits].map(([name, rows]) => [name, new Map(rows)]))
  const openedUnits = new Set()
  const backend = { kv: { async open(descriptor) {
    openedUnits.add(descriptor.name)
    let rows = units.get(descriptor.name)
    if (!rows) { rows = new Map(); units.set(descriptor.name, rows) }
    return { async loadAll() { return { global: null, tables: { records: Object.fromEntries(rows) } } },
      async putRecord(table, key, value) { assert.equal(table, 'records'); rows.set(key, structuredClone(value)) },
      async deleteRecord(table, key) { rows.delete(key) }, async close() {} }
  } } }
  ctx.provide('storage', { backend: { get: () => backend } })
  const domain = new sdk.DomainFacility(ctx, { backend: 'fixture' }); ctx.provide('storageDomain', domain)
  let runtime, runtimeStorage, fixturePorts
  await configureBeforeMount?.({ ctx, root, child, agents })
  // The opt-in mechanical simulator asserts known activity and a catalog over live fixture
  // children, so the host's event-driven counter stays the one S source. Tests that configure
  // their own subagents provider keep it.
  if (futureNativeActivityKnown && ctx.get('subagents') === undefined) {
    ctx.provide('subagents', { async listDescendants() {
      return [...nativeLive].map(id => ({ kind: 'child', id, mode: 'continuable', label: 'fixture-live', activity: 'running', hasChildren: false }))
    } })
  }
  const mounted = await host.mountHost(ctx, { runReceipts, runReceiptReader, onWorkflows, workflowManager, async createRuntime(ports) {
    const openRuntime = ports.openRuntimeStorage.bind(ports)
    ports.openRuntimeStorage = async parse => { runtimeStorage = await openRuntime(parse); return runtimeStorage }
    // Only nativeActivity is simulated here; nativeSubagentActivity stays the host counter
    // under test, so idle/resident versus running semantics are the real implementation's.
    const runtimePorts = futureNativeActivityKnown ? { ...ports,
      async nativeActivity() { return { known: true, reason: null, liveAgents: [...agents.values()] } },
    } : ports
    fixturePorts = runtimePorts
    runtime = await createRuntime(runtimePorts); runtimeCreated?.(runtime, runtimePorts); return runtime
  } })
  // The mounted host is the native side here too: a created child becomes a live
  // session the native activity query can see, and disposal removes it.
  const created = runtime.created.bind(runtime), observe = runtime.observe.bind(runtime)
  runtime.created = async (who, control, agent) => { nativeLive.add(agent.id); return await created(who, control, agent) }
  runtime.observe = async event => {
    if (event.kind === 'agent-disposed') {
      const current = event.actualAgent === undefined ? undefined : agents.get(event.actualAgent.id)
      if (current === undefined || current === event.actualAgent) nativeLive.delete(event.sessionId)
    }
    return await observe(event)
  }
  t.after(async () => {
    try { await mounted.dispose(); await domain.closeAll() } finally { await ctx.fiber.dispose() }
  })
  // Opt-in setup for probes that model already-registered live fixture sessions but
  // cannot run a real pre-step (e.g. bounded reads without automatic injection).
  async function saveEnabledFixturePolicy(intent, revision = 0) {
    const control = signal()
    const saved = await runtime.savePolicy(operator, intent, revision, control)
    const controls = new core.WorkspaceControls(mounted.ports.controlsStorage, mounted.ports.authority)
    for (const agent of [root, child]) {
      if (agents.get(agent.id) !== agent) continue
      const effective = await mounted.ports.readSessionPolicy(agent.id, control)
      if (!effective?.workspaceVerified || !effective.extensionEnabled || !effective.workspaceEnabled || !effective.skillsEnabled) continue
      await controls.ensureSession(operator.principalId, agent.id)
    }
    return saved
  }
  // Counter-specific fixtures start with collaboration admitted; ordinary fixture
  // mounts intentionally remain OFF until an individual test enables them.
  if (enabledNativeCounter) await saveEnabledFixturePolicy(policy())
  withLegacySeed(runtime, fixturePorts)
  return { runtimePorts: fixturePorts, ctx, root, child, agents, nativeLive, peer, runtime, mounted, sessionLogs, sessionReads, saveEnabledFixturePolicy,
    async documentMapping(request, sessionId = 'root', control = signal()) {
      const { TypertGatewayService } = await load('@deepseek-ai/dsh-api-gateway')
      const gateway = ctx.get('typertGateway') ?? new TypertGatewayService(ctx, {})
      return gateway.invoke({ namespace: 'workflowsControls', method: 'documentMapping',
        args: { sessionId, request }, peer, signal: control })
    },
    // Write fixture input at the raw KV boundary, never through a product adapter.
    seedUnopenedUnit(name, key, value) {
      assert.equal(openedUnits.has(name), false, `already opened: ${name}`)
      if (!units.has(name)) units.set(name, new Map())
      units.get(name).set(key, structuredClone(value))
    },
    openedUnits,
    snapshotUnits: () => structuredClone(units), get runtimeStorage() { return runtimeStorage },
    // This fixture stands in for a normal model dispatch; raw/stale calls use executeRegistryTool directly.
    execute(name, args = {}, agent = root) { return executeModelTool(ctx, { name, arguments: args, callId: 'registry-' + ++serial, agent, signal: signal() }, load) },
  }
}
