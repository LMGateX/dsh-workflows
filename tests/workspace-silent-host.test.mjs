import { fakeWorkspaceRegistry } from './fixtures/workspace-registry.mjs'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bindTasks, actualAgent, caller, createRuntime, host, loadSDK, mountedFixture, operator, policy, sdk, signal, teamFixture } from './fixtures/runtime-host.mjs'
import { operatorPeer } from './fixtures/peer.mjs'
import { executeRegistryTool } from './fixtures/nested-tool.mjs'
import { createTestSession } from './fixtures/session-sdk.mjs'

const installedHost = { skip: !process.env.DSH_CONTROLS_HOST_ROOT && 'set DSH_CONTROLS_HOST_ROOT for installed-host probes' }
const capture = (ctx, agent) => sdk.ToolStep.capture(ctx.tools, agent)
const owned = step => step.declarations.map(t => t.name).filter(name => name.startsWith('workflows_'))
const execute = (ctx, agent, toolStep) => executeRegistryTool(ctx, { name: 'workflows_controls', arguments: { request: { action: 'read' } }, callId: 'silent-controls', agent, signal: signal(), toolStep }, loadSDK)

test('Team v2 admits role guidance without global instruments and restores ordinary behavior', installedHost, async t => {
  let board, nested, fork
  const f = await mountedFixture(t, { configureBeforeMount(input) {
    nested = actualAgent('nested', { parent: 'child', managed: true })
    fork = actualAgent('ordinary-fork', { parent: 'root' })
    for (const agent of [input.child, nested]) {
      const descriptor = agent.session.ownEvents()[0]
      agent.session = createTestSession(agent.id, [], agent.session.header)
      agent.session.append(descriptor.type, descriptor.data)
    }
    input.agents.set(nested.id, nested); input.agents.set(fork.id, fork)
    input.child.status = 'running'; nested.status = 'idle'
    board = teamFixture(input, { enabled: false, tasks: [{ id: 'task-1', ownerId: 'child', status: 'in_progress' }] })
    input.ctx.tools.register(sdk.defineTool({ name: 'test_native_team', description: 'Unrelated native tool remains available.', parameters: {},
      output: { schema: { type: 'string' }, render: (_, text) => [{ type: 'text', text }] }, execute: () => 'native' }))
  } })
  const { ctx, runtime, root, child } = f
  const intent = policy(undefined, { display: { inputSummary: true } })
  await f.saveEnabledFixturePolicy(intent)
  await runtime.created(caller(fork.id), signal(), fork)
  await runtime.seedLegacyIdentity(caller(root.id), root.id, { action: 'put-workflow', workflowId: 'flow', expectedRevision: 0, operationId: 'flow', value: { title: 'Team', axes: [] } }, signal())
  const reference = { source: { kind: 'unverified' }, locator: 'fixture-A' }
  await runtime.seedLegacyIdentity(caller(root.id), root.id, { action: 'put-task-reference', workflowId: 'flow', localTicketId: 'A', expectedRevision: 1, operationId: 'ticket', value: reference }, signal())
  await bindTasks(f, 'flow', ['A'])
  await runtime.assign(caller(root.id), { sessionId: child.id, workflowId: 'flow', ticketIds: ['A'] }, signal())
  await runtime.assign(caller(child.id), { sessionId: nested.id, workflowId: 'flow', ticketIds: ['A'] }, signal())
  const pre = (agent, step, messages = []) => ctx.waterfall('agent/pre-step', { agent, turn: 1, step, signal: signal() }, async () => ({ kind: 'enter', messages }))
  const promptFor = (agent, toolStep = capture(ctx, agent)) => ctx.systemPrompt.assemble({ scope: agent, agent, toolStep, signal: signal(), modelSelection: { provider: 'test', model: 'test' } }).then(assembly => JSON.stringify(assembly))
  const peer = sdk.createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'Keep peer input.' }] })
  const old = capture(ctx, child)
  assert.ok(owned(old).includes('workflows_record'))
  const ordinary = await f.execute('workflows_record', { request: { action: 'read' } }, child)
  assert.notEqual(ordinary.isError, true, ordinary.error?.message)
  assert.equal(ordinary.value.scope.ticketCount, 1)
  const messages = (await pre(child, 1)).messages.filter(message => message.source.kind === 'workflows-controls')
  assert.equal(messages.length, 1)
  assert.doesNotMatch(JSON.stringify([ordinary.value, messages]), /fixture-A/)
  board.setMode(true)
  const readsBeforeMemberUse = board.reads
  for (const agent of [child, nested]) {
    const step = capture(ctx, agent)
    assert.deepEqual(owned(step), agent === child ? ['workflows_team'] : [])
    assert.ok(step.declarations.some(tool => tool.name === 'test_native_team'))
    const prompt = await promptFor(agent, step)
    assert.doesNotMatch(prompt, /workflows_record|Collaboration instruments/)
    assert.match(prompt, /board update does not notify/i)
    assert.match(prompt, /does not establish task ownership/i)
    assert.doesNotMatch(prompt, /whole ticket|use subagent|send_message.*lead|first independent|complete candidate|integrate, review|start now/i)
    if (agent === child) assert.match(prompt, /Team direct member:/)
    else {
      assert.match(prompt, /Team nested member:/)
      assert.doesNotMatch(prompt, /Team direct member|workflows_team/)
    }
    assert.deepEqual((await pre(agent, 2, [peer])).messages, [peer])
  }
  const capturedRead = await executeRegistryTool(ctx, { name: 'workflows_record', arguments: { request: { action: 'read' } }, callId: 'team-stale-record', agent: child, signal: signal(), toolStep: old }, loadSDK)
  assert.equal(capturedRead.isError, true, 'pinned record overview must not leak T/S')
  const writes = await executeRegistryTool(ctx, { name: 'workflows_record', arguments: { request: { action: 'apply', command: { action: 'put-task-reference', workflowId: 'flow', localTicketId: 'A', expectedRevision: 2, operationId: 'stale-reference', value: { ...reference, locator: 'stale-update' } } } }, callId: 'team-stale-reference', agent: child, signal: signal(), toolStep: old }, loadSDK)
  assert.equal(writes.isError, true, 'captured plugin record surface is not authority')
  const userRead = await runtime.readSession(operator, child.id, signal())
  assert.equal(userRead.team.role, 'member'); assert.ok(userRead.records, 'operator keeps the existing authorized read')
  const compact = await runtime.readInputProgress(operator, child.id, signal())
  assert.deepEqual(compact.team, { role: 'member' }); assert.equal(compact.windows, null); assert.equal(compact.records, null)
  assert.equal(board.reads, readsBeforeMemberUse, 'unlinked prompts and member panel do not sample the board')
  assert.equal((await f.execute('workflows_team', { request: { action: 'status', taskId: 'task-1' } }, child)).isError, true)
  const { renderToolsSdk } = await loadSDK('@deepseek-ai/dsh-tool-registry-ptc')
  const teamSdk = renderToolsSdk([{ name: 'workflows_team', description: 'Team delivery', parameters: { type: 'object' }, output: {} }])
  const boundary = (type, step) => ctx.emit('session/event', child.session, child.session.append(type, { turn: 1, step }))
  child.session.append('turn/start', { turn: 1 })
  boundary('step/start', 1)
  child.session.append('system/message', { turn: 1, step: 1, message: sdk.createMessage({
    role: 'system', content: [{ type: 'text', text: teamSdk }],
    source: { kind: 'system-prompt', sections: [{ name: 'tools:sdk', state: 'active', contentIndex: 0, order: 1 }] },
  }) }, { surfaceOp: 'append' })
  const control = signal()
  const admitted = await ctx.systemPrompt.assemble({ scope: child, agent: child, toolStep: capture(ctx, child), signal: control, modelSelection: { provider: 'test', model: 'test' } })
  const sections = admitted.contexts.filter(section => section.name === 'workflows-team-role').map(({ name, text }) => ({ name, text }))
  assert.equal(sections.length, 1)
  const retained = sdk.createUserMessage({ source: { kind: 'runtime-context', form: 'snapshot', sections },
    content: [{ type: 'text', text: '<system-reminder>\nThe following information describes your current session:\n\n' + sections[0].text + '\n</system-reminder>' }] })
  child.session.append('user/message', retained, { surfaceOp: 'append' })
  child.session.append('user/message', peer, { surfaceOp: 'append' })
  boundary('step/end', 1)
  await ctx.waterfall('agent/pre-step', { agent: child, signal: control, turn: 1, step: 2 }, async () => ({ kind: 'enter', messages: [peer] }))
  boundary('step/start', 2)
  await Promise.resolve()
  assert.equal(child.session.deriveMessages()[0].content[0].text, teamSdk, 'the direct member still needs its SDK on step two')
  boundary('step/end', 2)
  assert.equal((await runtime.readInputProgress(operator, fork.id, signal())).team, undefined)
  assert.doesNotMatch(await promptFor(fork), /Team direct member|Team helper/)
  assert.ok(owned(capture(ctx, root)).includes('workflows_record'))
  const lead = await runtime.readSession(operator, root.id, signal())
  assert.equal(lead.records.taskReferences[0].value.locator, 'fixture-A')
  assert.equal(lead.windows.T, undefined)
  assert.ok(owned(capture(ctx, root)).includes('workflows_mapping'))
  const mapped = kind => f.execute('workflows_mapping', { request: { action: 'mapped', kind } })
  assert.equal((await mapped('delivery')).isError, false, 'Team Lead retains delivery mapping')
  assert.equal((await mapped('decisions')).isError, true, 'Team mode grants no decision mapping')
  assert.equal(lead.windows.S.used, 1, 'native running observation remains available to Lead')
  board.rootUnavailable = true
  assert.doesNotMatch(await promptFor(child), /Team direct member/)
  assert.deepEqual(owned(capture(ctx, child)), [])
  assert.equal((await runtime.readInputProgress(operator, root.id, signal())).team.role, 'unknown')
  board.rootUnavailable = false
  board.setMode(false)
  assert.doesNotMatch(await promptFor(child), /Team direct member/)
  const before = child.session.seq
  await pre(child, 3, [peer])
  assert.equal(child.session.seq, before, 'a proposal alone must not rewrite history')
  // This fixture uses a detached Session. Publish the same committed boundary as SessionStore.
  boundary('step/start', 3)
  await Promise.resolve()
  const currentSurface = [...child.session.surface.nodes].map(seq => child.session.deriveEventMessage(child.session.eventAt(seq)))
  assert.ok(currentSurface.some(message => message?.id === peer.id))
  assert.doesNotMatch(JSON.stringify(currentSurface), /workflows_team:/)
  boundary('step/end', 3)
  child.session.append('turn/end', { turn: 1, reason: { kind: 'completed' } })
  assert.deepEqual(await coldReplay(child.session), child.session.deriveMessages())
  assert.ok(!currentSurface.some(message => message?.id === retained.id), 'former Team guidance is absent from the ordinary surface')
  assert.ok(child.session.ownEvents().some(event => event.type === 'user/message' && event.data.id === retained.id), 'reconciliation preserves raw history')
  assert.ok(owned(capture(ctx, child)).includes('workflows_record'))
  assert.notEqual((await f.execute('workflows_record', { request: { action: 'read' } }, child)).isError, true)
  board.setMode(true)
  await runtime.savePolicy(operator, { ...intent, extensionEnabled: false }, 1, signal())
  for (const agent of [root, child]) {
    assert.deepEqual(owned(capture(ctx, agent)), [])
    assert.deepEqual((await pre(agent, 4)).messages, [])
    assert.doesNotMatch(await promptFor(agent), /Team direct member|Team helper/)
  }
})

test('settings turn off collaboration in existing owner and child tool sets without changing another workspace', installedHost, async t => {
  const wA = { id: 'A', path: '/a', sessionIds: ['a'] }
  const wB = { id: 'B', path: '/b', sessionIds: ['b', 'a-child'] }
  const f = await mountedFixture(t, { delegate: true, configureBeforeMount({ ctx, agents }) {
    for (const a of [actualAgent('a', { cwd: '/a' }), actualAgent('b', { cwd: '/b' }), actualAgent('a-child', { parent: 'a', managed: true, cwd: '/b' })]) agents.set(a.id, a)
    Object.assign(ctx.workspaceRegistry, fakeWorkspaceRegistry([wA, wB]))
  } })
  const { ctx, agents, runtime } = f
  const a = agents.get('a'), b = agents.get('b'), child = agents.get('a-child')
  const enabled = policy()
  await runtime.savePolicy(operator, enabled, 0, signal())
  // Production starts the instrument in the first admitted step; drive that
  // public boundary before this fixture dispatches a tool directly.
  await runtime.preStep({ kind: 'agent', principalId: 'agent:a', sessionId: 'a' }, signal())
  await runtime.preStep({ kind: 'agent', principalId: 'agent:b', sessionId: 'b' }, signal())
  const oldStep = capture(ctx, a)
  assert(owned(oldStep).includes('workflows_controls'))
  assert.equal((await execute(ctx, a, oldStep)).isError, false)
  await runtime.savePolicy(operator, { ...enabled, workspaceOverrides: { A: { workspace: { enabled: false } } } }, 1, signal())
  for (const agent of [a, child]) {
    const step = capture(ctx, agent)
    assert.deepEqual(owned(step), [])
    assert.equal((await execute(ctx, agent, step)).isError, true)
  }
  assert.equal((await execute(ctx, a, oldStep)).isError, true, 'stale admitted steps cannot enter plugin effects')
  const other = capture(ctx, b)
  assert(owned(other).includes('workflows_delegate'))
  assert.equal((await execute(ctx, b, other)).isError, false)
  await runtime.savePolicy(operator, enabled, 2, signal())
  for (const agent of [a, child, b]) assert(owned(capture(ctx, agent)).includes('workflows_controls'), 're-enabled trusted Agents see the tool on their next capture')
})

async function coldReplay(session) {
  const { mkdtemp, rm } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { SessionStore } = await loadSDK('@deepseek-ai/dsh-session-store')
  const { SessionQueryEngine } = await loadSDK('@deepseek-ai/dsh-session-query')
  const jsonl = await loadSDK('@deepseek-ai/dsh-session-persistence-jsonl')
  const directory = await mkdtemp(join(tmpdir(), 'team-replay-'))
  const ctx = new sdk.Context()
  try {
    await ctx.plugin(typeof jsonl.apply === 'function' ? jsonl : jsonl.default, { root: directory, compression: 'zstd' })
    await ctx.plugin((await loadSDK('@deepseek-ai/dsh-session-data-persisted')).default)
    const store = new SessionStore(ctx), query = new SessionQueryEngine(ctx)
    const writer = await ctx.sessionPersistence.create(session.header)
    try { await writer.append(await session.readEvents()); await writer.flush() }
    finally { await writer.close() }
    const cold = await query.observeSession(session.id, { projectionMode: 'none' })
    try {
      assert.equal(store.get(session.id), undefined, 'cold read without a live Agent')
      return createTestSession(session.id, cold.events, cold.header, cold.inheritedEventCount).deriveMessages()
    } finally { cold[Symbol.dispose]() }
  } finally {
    await ctx.fiber.dispose()
    await rm(directory, { recursive: true, force: true })
  }
}

// Capture the real AgentLoop and LlmRuntime output at an inert adapter; no Profile or network.
const requestProbes = ['native', 'ptc'].flatMap(executor => [false, true].map(held => ({ executor, held })))
for (const { executor, held } of requestProbes) test(
  `${executor}: ${held
    ? 'next step admitted after OFF is silent even when an ON step was in flight'
    : 'existing session drops owned replay on its next model request without erasing history'}`,
  { ...installedHost, timeout: 10000 }, async t => {
  const [{ AgentRegistry }, { AgentLoop }, { SessionStore }, { PersistedSessionDataService }] = await Promise.all([
    loadSDK('@deepseek-ai/dsh-agent'), loadSDK('@deepseek-ai/dsh-agent-loop'), loadSDK('@deepseek-ai/dsh-session-store'),
    loadSDK('@deepseek-ai/dsh-session-data-persisted'),
  ])
  const ctx = new sdk.Context(), requests = []
  const handoffEntered = Promise.withResolvers(), handoffReleased = Promise.withResolvers()
  let heldHandoff = false
  await ctx.plugin(sdk.TypertRegistry)
  await ctx.plugin(PersistedSessionDataService)
  await ctx.plugin(SessionStore)
  await ctx.plugin(sdk.SessionProjectionRegistry)
  await ctx.plugin(AgentRegistry)
  await ctx.plugin(sdk.SystemPrompt, {})
  await ctx.plugin(sdk.ToolRuntime, {})
  // The genuine PTC root builds the SDK, pins bindings and runs its dispatch
  // pipeline; this inert, stateless interpreter invokes only two fixture bindings.
  let invokeProgramBindings
  if (executor === 'ptc') {
    ctx.provide('workingDirectory', { async ensure(_agent, control) { control?.throwIfAborted(); return '/fixture' } })
    ctx.provide('ptcRuntime', {
      language: 'typescript', programFormat: 'function-body',
      retainsState: false,
      resolve: request => ({ ...request, timeoutMs: 60000 }),
      async run(request) { await invokeProgramBindings(request.bindings[0].functions); return { output: [] } },
      async release() {},
    })
  }
  await ctx.plugin(await loadSDK('@deepseek-ai/dsh-tool-registry-' + executor))
  let nativeCalls = 0
  ctx.tools.register(sdk.defineTool({ name: 'unrelated_host_tool', description: 'Other tool remains available.', parameters: {}, output: { schema: { type: 'string' }, render: (_, text) => [{ type: 'text', text }] }, async execute() { nativeCalls++; return 'unrelated execution' } }))
  await ctx.plugin(sdk.LlmRuntime)
  ctx.llm.registerAdapter(['fixture'], new class extends sdk.LlmAdapter {
    async resolveModel(provider, id) { return { provider, id, name: id, toolUpdate: 'in-history' } }
    async *stream(request) {
      requests.push(request)
      yield { type: 'finish', reason: { kind: 'stop' } }
    }
  }())
  await ctx.plugin(AgentLoop, { maxParallelToolCalls: 10 })
  const peer = operatorPeer(ctx)
  ctx.provide('connection', { operator: peer, rpc: { intercept() { return async () => {} } } })
  const ws = { id: 'W', path: '/fixture', sessionIds: ['existing-silent-owner'] }
  ctx.provide('workspaceRegistry', fakeWorkspaceRegistry([ws]))
  ctx.provide('sessionQuery', { async observeSession() { throw new Error('Unexpected cold lookup in live-owner test') } })
  const units = new Map()
  const backend = { kv: { async open(descriptor) {
    let rows = units.get(descriptor.name)
    if (rows === undefined) { rows = new Map(); units.set(descriptor.name, rows) }
    return { async loadAll() { return { global: null, tables: { records: Object.fromEntries(rows) } } },
      async putRecord(_table, key, value) { rows.set(key, structuredClone(value)) }, async deleteRecord(_table, key) { rows.delete(key) }, async close() {} }
  } } }
  ctx.provide('storage', { backend: { get: () => backend } })
  const domain = new sdk.DomainFacility(ctx, { backend: 'fixture' })
  ctx.provide('storageDomain', domain)
  await ctx.fiber.await()
  const agentHandle = await ctx.agents.create({ sessionId: 'existing-silent-owner', meta: { cwd: '/fixture' }, agentOptions: { provider: 'fixture', model: 'fixture' } })
  const { agent } = agentHandle
  let runtime
  const mounted = await host.mountHost(ctx, { async createRuntime(ports) { runtime = await createRuntime(ports); return runtime } })
  t.after(async () => { handoffReleased.resolve(); await mounted.dispose(); await agentHandle.dispose(); await domain.closeAll(); await ctx.fiber.dispose() })
  ctx.on('llm/stream', async function* (request, next) {
    // The second real AgentLoop request is already assembled, but the native
    // continuation has not handed it to the adapter. Suspend without changing it.
    if (held && requests.length === 1 && !heldHandoff) {
      heldHandoff = true
      handoffEntered.resolve(request)
      await handoffReleased.promise
    }
    yield* next()
  })
  let capturedStep, heldAssembly
  ctx.on('system-prompt/assemble', async (_presentation, context, next) => {
    if (context.agent === agent) {
      capturedStep = context.toolStep
      if (heldAssembly !== undefined) {
        const barrier = heldAssembly
        heldAssembly = undefined
        barrier.entered.resolve()
        await barrier.release.promise
      }
    }
    return next()
  })
  ctx.systemPrompt.context({ name: 'other-plugin-fixture', order: 126, text: 'unrelated context stays' })
  const follow = async text => {
    agent.followup(sdk.createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } }))
    await agent.whenIdle()
  }
  const enabled = policy()
  const disable = () => runtime.savePolicy(operator, { ...enabled, workspaceOverrides: { W: { workspace: { enabled: false } } } }, 1, signal())
  await runtime.savePolicy(operator, enabled, 0, signal())
  const ownedNames = tools => [...new Set((tools ?? []).map(tool => tool.name).filter(name => name.startsWith('workflows_')))].sort()
  const ownedContent = request => ({
    nativeTools: ownedNames(request.tools),
    historyTools: ownedNames([...(request.toolHistory?.tools ?? []), ...(request.toolHistory?.updates ?? []).flatMap(update => update.additions)]),
    ptcDeclaration: request.messages.some(message => message.role === 'system' && /tools\.workflows_\w+: \(args: /.test(JSON.stringify(message.content))),
    snapshot: request.messages.some(message => message.source?.kind === 'workflows-controls'),
  })
  const assertEnabled = request => {
    const { nativeTools, ptcDeclaration, snapshot } = ownedContent(request)
    assert(executor === 'native' ? nativeTools.includes('workflows_controls') : ptcDeclaration, 'ON must expose owned tool declarations')
    assert(snapshot, 'ON must expose the owned snapshot')
  }
  const assertUnrelated = (request, text) => {
    const serialized = JSON.stringify(request.messages)
    if (executor === 'native') assert(request.tools?.some(tool => tool.name === 'unrelated_host_tool'))
    else {
      assert(request.tools?.some(tool => tool.name === 'run_code'), 'PTC transport remains available')
      assert(serialized.includes('unrelated_host_tool:'))
    }
    for (const expected of ['ordinary first input', text, 'unrelated context stays']) assert(serialized.includes(expected), expected)
  }
  const silent = { nativeTools: [], historyTools: [], ptcDeclaration: false, snapshot: false }
  await follow('ordinary first input')
  assert.equal(requests.length, 1)
  assertEnabled(requests[0])
  const original = structuredClone(agent.session.ownEvents())
  assert(original.some(event => event.type === 'user/message' && event.data.source.kind === 'workflows-controls'))
  if (held) {
    const pending = follow('ordinary held input')
    try {
      const assembled = await Promise.race([handoffEntered.promise, pending.then(() => { throw new Error('AgentLoop never entered the handoff barrier') })])
      assertEnabled(assembled)
      assert.equal(requests.length, 1, 'only the earlier ON request has reached the adapter')
      const savedOff = await disable()
      const current = await mounted.ports.readSessionPolicy(agent.id)
      assert.equal(current.configurationRevision, savedOff.revision)
      assert.equal(current.workspaceVerified, true)
      assert.equal(current.collaborationEnabled, false, 'OFF already saved and effective before release')
      if (executor === 'ptc') {
        const settings = { request: { action: 'read' } }
        assert(capturedStep?.declarations.some(tool => tool.name === 'run_code'))
        let outer, nested
        ctx.on('tools/pre-execute', (exec, next) => {
          if (exec.callId === 'stale-ptc') outer = exec
          else if (exec.rootCallId === 'stale-ptc' && exec.name === 'unrelated_host_tool') nested = exec
          return next()
        })
        let attempted = false, rejected = false, otherRan = false
        invokeProgramBindings = async functions => {
          attempted = true
          // Old declarations still reach the interpreter; the current policy
          // withdraws the actual execution without breaking unrelated bindings.
          assert.equal(typeof functions.workflows_controls, 'function')
          await assert.rejects(functions.workflows_controls(settings), /unknown tool|collaboration is unavailable/i)
          rejected = true
          await functions.unrelated_host_tool({})
          otherRan = true
        }
        const result = await executeRegistryTool(ctx, { name: 'run_code', arguments: { code: '/* inert fixture */', description: 'Run stale program bindings' }, callId: 'stale-ptc', agent, signal: signal(), toolStep: capturedStep }, loadSDK)
        assert.equal(result.isError, false, JSON.stringify(result))
        assert.deepEqual({ attempted, rejected, otherRan, nativeCalls }, { attempted: true, rejected: true, otherRan: true, nativeCalls: 1 })
        assert.equal(typeof outer?.token, 'symbol', 'the model-direct run_code has an SDK execution token')
        assert.equal(outer.parent, undefined)
        assert.equal(nested?.parent?.token, outer.token, 'the real PTC dispatch preserves its enclosing execution token')
        assert.equal(nested.parent.host, outer.host, 'the PTC parent carries its enclosing target')
      }
    } finally { handoffReleased.resolve() }
    await pending
    assert.equal(requests.length, 2, 'the held turn must complete through the normal adapter')
    assertUnrelated(requests[1], 'ordinary held input')
    // This step was already admitted ON; its eventual payload is not the gate.
    t.diagnostic(`In-flight diagnostic: ${executor} held adapter payload ${JSON.stringify(ownedContent(requests[1]))}`)
  } else await disable()
  agent.inject(host.makeSnapshotMessage('fixture-not-yet-admitted-plugin-snapshot'))
  await follow('ordinary second input')
  assert.equal(requests.length, held ? 3 : 2)
  const request = requests.at(-1)
  assert.deepEqual(ownedContent(request), silent, 'fresh OFF request contains no owned material')
  const serialized = JSON.stringify(request.messages)
  assert(!serialized.includes('workflows_controls'))
  assert(!serialized.includes('fixture-not-yet-admitted-plugin-snapshot'))
  assertUnrelated(request, 'ordinary second input')
  assert.deepEqual(agent.session.ownEvents().slice(0, original.length), original, 'earlier raw transcript and request records are unchanged')
  // A Session snapshot alone does not check the V4 lifecycle. Close and reopen real JSONL.
  const cold = await coldReplay(agent.session)
  const prompts = messages => messages.filter(message => message.role === 'user' || message.role === 'system')
  assert.deepEqual(prompts(cold), prompts(request.messages), 'cold replay keeps the same silent prompts')
  await runtime.savePolicy(operator, enabled, 2, signal())
  await follow('ordinary re-enabled input')
  assertEnabled(requests.at(-1))
  if (!held) {
    await runtime.savePolicy(operator, { ...enabled, workspaceOverrides: { W: { workspace: { decisionOnly: true } } } }, 3, signal())
    for (const text of ['decision-only', 'decision-only again']) {
      await follow(text)
      const current = requests.at(-1)
      assertUnrelated(current, text)
      const { nativeTools, historyTools, snapshot } = ownedContent(current)
      assert.equal(snapshot, false)
      assert.deepEqual(nativeTools, [])
      assert.deepEqual(historyTools, [])
      assert.doesNotMatch(JSON.stringify(current.messages), /workflows_(decision|record|mapping|window|resource|worktree)|collaboration-instrument/)
    }
    await runtime.savePolicy(operator, enabled, 4, signal())
    await follow('back to full')
    assertEnabled(requests.at(-1))
    assert.doesNotMatch(JSON.stringify(requests.at(-1).messages), /workflows_decision/)
    const off = { record: false, controls: false, history: false, worktree: false, resource: false, assign: false, window: false, delegate: false, audit: false, team: false }
    let revision = 5
    for (const [selection, names, quick = false] of [
      [{ record: true, history: true }, ['history', 'record']],
      [{ record: true }, ['record']],
      [{ record: true, window: true }, ['mapping', 'record']],
      [{ record: 'decisions', worktree: true }, []],
      [{}, [], true],
      [{ worktree: true, resource: true, window: true }, []],
      [{}, []],
    ]) {
      const text = 'custom tools ' + revision
      const patch = quick ? { workspace: { decisionOnly: true } } : { tools: { ...off, ...selection } }
      await runtime.savePolicy(operator, { ...enabled, workspaceOverrides: { W: patch } }, revision++, signal())
      await follow(text)
      const current = requests.at(-1)
      assertUnrelated(current, text)
      const expected = names.map(name => 'workflows_' + name)
      const { nativeTools, historyTools, snapshot } = ownedContent(current)
      const bindings = current.messages.filter(m => m.role === 'system').flatMap(m => [...JSON.stringify(m.content).matchAll(/tools\.(workflows_[a-z]+): \(args: /g)].map(match => match[1]))
      assert.deepEqual(executor === 'native' ? nativeTools : [...new Set(bindings)].sort(), expected, text)
      assert.ok(historyTools.every(name => expected.includes(name)), text)
      assert.equal(snapshot, selection.record === true, text)
      const prompts = current.messages.filter(m => m.role === 'user').map(m => JSON.stringify(m.content)).join(' ')
      for (const ref of prompts.matchAll(/workflows_[a-z]+/g)) assert.ok(expected.includes(ref[0]), text + ': stale guidance ' + ref[0])
    }
    assert.deepEqual(prompts(await coldReplay(agent.session)), prompts(requests.at(-1).messages), 'custom tool transitions remain cold-readable')
  }
  if (held) {
    // Also cross the earlier boundary: the root and system prompt have already
    // captured the ON declarations, while native agent/pre-step has not begun.
    const barrier = { entered: Promise.withResolvers(), release: Promise.withResolvers() }
    heldAssembly = barrier
    const count = requests.length
    const pending = follow('ordinary assembled input')
    try {
      await Promise.race([barrier.entered.promise, pending.then(() => { throw new Error('AgentLoop never entered the assembly barrier') })])
      await runtime.savePolicy(operator, { ...enabled, workspaceOverrides: { W: { workspace: { enabled: false } } } }, 3, signal())
      assert.equal((await mounted.ports.readSessionPolicy(agent.id)).collaborationEnabled, false)
    } finally { barrier.release.resolve() }
    await pending
    assert.equal(requests.length, count + 1, 'already captured assembly completes normally')
    const { nativeTools, ptcDeclaration } = ownedContent(requests.at(-1))
    assert(executor === 'native' ? nativeTools.includes('workflows_controls') : ptcDeclaration, 'already captured declarations remain pinned')
    await follow('ordinary fresh input after assembly barrier')
    assert.deepEqual(ownedContent(requests.at(-1)), silent)
  }
})
