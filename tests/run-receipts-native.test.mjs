import assert from 'node:assert/strict'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { test } from 'node:test'
import { operatorPeer } from './fixtures/peer.mjs'
import { createRuntime, host, loadSDK, operator, policy, sdk, signal } from './fixtures/runtime-host.mjs'
import { fakeWorkspaceRegistry } from './fixtures/workspace-registry.mjs'

const provider = 'receipt-probe'
const agentOptions = { provider: 'none', model: 'none' }
const options = { timeout: 30000, skip: !process.env.DSH_CONTROLS_HOST_ROOT && 'set DSH_CONTROLS_HOST_ROOT for the native lifecycle' }

// Only the plugin's KV backend is in memory. Reopening a real Domain must load a fresh copy.
function provideStorage(ctx) {
  const units = new Map()
  const backend = { kv: { async open({ name }) {
    if (!units.has(name)) units.set(name, new Map())
    const rows = units.get(name)
    return {
      async loadAll() { return { global: null, tables: { records: structuredClone(Object.fromEntries(rows)) } } },
      async putRecord(table, key, value) { assert.equal(table, 'records'); rows.set(key, structuredClone(value)) },
      async deleteRecord(table, key) { assert.equal(table, 'records'); rows.delete(key) },
      async close() {},
    }
  } } }
  ctx.provide('storage', { backend: { get: () => backend } })
  const domain = new sdk.DomainFacility(ctx, { backend: 'fixture' })
  ctx.provide('storageDomain', domain)
  return domain
}

async function nativeHost(ctx, dir, prohibitModel) {
  const [{ AgentRegistry }, { SessionStore }, { AgentLoop }, { default: Subagents }, jsonl,
    { default: Query }, { default: LocalFs }, { default: WorkingDirectory }, { default: SessionData }, nativeTools] =
    await Promise.all(['agent', 'session-store', 'agent-loop', 'subagent', 'session-persistence-jsonl',
      'session-query-sqlite', 'fs-local', 'working-directory', 'session-data-persisted', 'tool-registry-native']
      .map(name => loadSDK('@deepseek-ai/dsh-' + name)))
  await ctx.plugin(sdk.TypertRegistry)
  await ctx.plugin(SessionData)
  await ctx.plugin(SessionStore)
  await ctx.plugin(sdk.SessionProjectionRegistry)
  await ctx.plugin(AgentRegistry)
  await ctx.plugin(sdk.SystemPrompt, {})
  await ctx.plugin(sdk.ToolRuntime, {})
  await ctx.plugin(nativeTools)
  await jsonl.apply(ctx, { root: join(dir, 'sessions'), compression: 'none' })
  await ctx.plugin(Query, { path: join(dir, 'query.sqlite'), openAt: 'never' })
  ctx.provide('llm', {
    async resolveCallConfig(selection, control) {
      control.throwIfAborted()
      assert.equal(selection.provider, 'none'); assert.equal(selection.model, 'none')
      return selection
    },
    prepareCall: prohibitModel, stream: prohibitModel,
  })
  await ctx.plugin(LocalFs, { cwd: dir, diffBasisMaxBytes: 10485760 })
  await ctx.plugin(WorkingDirectory, { defaultDirectory: dir })
  await ctx.plugin(AgentLoop, {})
  await ctx.plugin(Subagents, { maxDepth: 6, maxActiveSubagents: 20 })
  ctx.subagents.registerProvider({ name: provider, continuable: true, inheritsParentContext: false,
    capabilities: { agentOptions: true, agentPreset: false, depthLimit: true } })
  await ctx.fiber.await()
}

test('native child receipts survive a cold creator, another activation of the same Session and Host remounts', options, async t => {
  const base = await realpath(tmpdir()), dir = await mkdtemp(join(base, 'dsh-run-receipts-'))
  const ctx = new sdk.Context(), gates = new Map()
  let root, domain, mounted, fiber, runtime, generation = 0, calls = 0
  async function unmount() {
    await mounted?.dispose(); await fiber?.dispose()
    mounted = fiber = undefined
  }
  t.after(async () => {
    for (const gate of gates.values()) gate.release.resolve({ kind: 'reject' })
    try {
      await unmount()
      await domain?.closeAll()
      await root?.dispose()
      await ctx.fiber.dispose()
      assert.equal(ctx.agents?.list().length ?? 0, 0)
      assert.equal(calls, 0, 'no model calls, including during teardown')
    } finally {
      assert.equal(await realpath(dir), dir)
      assert.equal(dirname(dir), base)
      assert.match(basename(dir), /^dsh-run-receipts-[a-zA-Z0-9]{6}$/)
      await rm(dir, { recursive: true, force: true })
    }
  })
  await nativeHost(ctx, dir, () => { calls++; throw new Error('model invocation prohibited') })
  domain = provideStorage(ctx)
  ctx.provide('connection', { operator: operatorPeer(ctx), rpc: { intercept() { return async () => {} } } })
  ctx.provide('workspaceRegistry', fakeWorkspaceRegistry([{ id: 'W', path: dir, sessionIds: ['root'] }]))

  const created = [], starts = [], ends = [], inbox = [], wakes = [], notices = [], committed = []
  ctx.on('agent/created', ({ agent }) => { created.push(agent.id) })
  ctx.on('agent/status', ({ agent, status }) => { if (status === 'running') wakes.push(agent.id) })
  ctx.on('agent/inbox/inserted', ({ agent, message: { source, id } }) => {
    if (source.kind === 'workflows-controls-notification') {
      notices.push({ generation, target: agent.id, author: source.authorPrincipalId, id: source.notificationId })
    } else inbox.push([agent.id, source.kind, source.senderSessionId, source.kind === 'agent-message' ? id : null])
  })
  ctx.on('session/event', (session, event) => {
    if (event.type === 'step/start' || event.type === 'user/message') committed.push([session.id, event.type])
  })
  ctx.on('subagent/start', info => { starts.push(info) })
  ctx.on('subagent/end', info => { ends.push(info); gates.get(info.id)?.ended.resolve(info) })
  ctx.on('agent/pre-step', async ({ agent }) => {
    const gate = gates.get(agent.id)
    if (!gate) return { kind: 'reject' }
    gate.ready.resolve(agent)
    return gate.release.promise
  })

  async function mount() {
    generation++
    await ctx.plugin({
      inject: ['storageDomain', 'tools', 'agents', 'workspaceRegistry', 'sessionQuery', 'systemPrompt', 'typert', 'connection'],
      async apply(child) {
        fiber = child.fiber
        mounted = await host.mountHost(child, { runReceipts: true, async createRuntime(ports) {
          runtime = await createRuntime(ports)
          return runtime
        } })
      },
    })
    assert.equal(typeof mounted.readRunReceipts, 'function')
  }
  await mount()
  const saved = await runtime.savePolicy(operator, policy(undefined, { tools: { record: true } }), 0, signal())
  root = await ctx.agents.create({ sessionId: 'root', meta: { cwd: dir }, agentOptions })

  const prompt = [{ type: 'text', text: 'synthetic private payload' }]
  async function activate(parent, id, resume = false) {
    const gate = { ready: Promise.withResolvers(), release: Promise.withResolvers(), ended: Promise.withResolvers() }
    gates.set(id, gate)
    const messageId = resume ? await ctx.subagents.sendMessage(parent, id, prompt, { signal: signal() })
      : (await ctx.subagents.startActivation({ parent, childId: id, provider, name: id, label: id, prompt,
        agentOptions, delivery: 'parent', signal: signal() })).messageId
    const agent = await gate.ready.promise, start = starts.at(-1)
    assert.equal(ctx.agents.get(id), agent)
    assert.equal(ctx.subagents.rootOf(agent), root.agent)
    assert.equal(start.id, id); assert.equal(start.local, true); assert.equal(start.provider, provider)
    assert.equal(start.parentSessionId, agent.session.header.parentSession)
    assert.ok(start.runId)
    return { agent, gate, runId: start.runId, messageId }
  }
  async function finish({ agent, gate, runId }, outcome) {
    gate.release.resolve(outcome === 'completed' ? { kind: 'enter', messages: [] } : { kind: 'reject' })
    const end = await gate.ended.promise
    assert.equal(end.runId, runId); assert.equal(end.stopReason, outcome)
    assert.equal(ctx.agents.get(agent.id), undefined)
    assert.equal(ctx.sessions.get(agent.id), undefined)
  }
  // The only plugin observation barrier is the public target-scoped read. In particular,
  // a wait while pre-step is gated must see start without waiting for a future end.
  async function read(query = {}) {
    const page = await mounted.readRunReceipts(operator, 'root', { sessionId: 'worker', ...query, wait: true }, signal())
    assert.equal(page.coverage, 'observed-only')
    assert.deepEqual(page.scope, { ownerSessionId: 'root', parentSessionId: 'creator', sessionId: 'worker', policyRevision: saved.revision })
    assert.equal(page.more, false)
    assert.ok(!JSON.stringify(page).includes(dir) && !JSON.stringify(page).includes(prompt[0].text))
    return page
  }
  async function single(runId) {
    const { rows } = await read({ runId })
    assert.equal(rows.length, 1)
    assert.equal(rows[0].runId, runId)
    return rows[0]
  }

  const creator = await activate(root.agent, 'creator')
  const first = await activate(creator.agent, 'worker')
  const open = await single(first.runId)
  assert.ok(Number.isSafeInteger(open.start) && open.start > 0)
  assert.deepEqual(open, { runId: first.runId, provider, start: open.start, end: null, outcome: null, conflict: false })
  await finish(creator, 'completed')
  await root.agent.whenIdle() // The creator's native settlement goes to its live direct parent.
  assert.equal(ctx.subagents.rootOf(first.agent), root.agent)
  assert.deepEqual(await single(first.runId), open)
  await finish(first, 'completed')
  const settled = await read()
  assert.equal(settled.status, 'observed')
  const original = structuredClone(settled.rows[0])
  assert.ok(Number.isSafeInteger(original.end) && original.end > open.start)
  assert.deepEqual(settled.rows, [{ ...open, end: original.end, outcome: 'completed' }])
  await unmount(); await mount()
  const restored = await read()
  assert.equal(restored.status, 'gap'); assert.ok(restored.gaps.includes('mount-boundary'))
  assert.deepEqual(restored.rows, [original])
  assert.deepEqual(wakes, ['creator', 'worker', 'root'])
  assert.deepEqual(notices, [])
  assert.equal(ctx.agents.get('creator'), undefined)
  assert.equal(ctx.agents.get('worker'), undefined)

  const second = await activate(root.agent, 'worker', true)
  assert.notEqual(second.agent, first.agent); assert.notEqual(second.runId, first.runId)
  assert.equal(second.agent.session.header.parentSession, 'creator')
  assert.equal(ctx.agents.get('creator'), undefined)
  const running = await single(second.runId)
  assert.ok(Number.isSafeInteger(running.start) && running.start > original.end)
  assert.deepEqual(running, { ...open, runId: second.runId, start: running.start })
  assert.deepEqual(await single(first.runId), original)
  await finish(second, 'refusal')
  const refused = await single(second.runId)
  assert.ok(Number.isSafeInteger(refused.end) && refused.end > running.start)
  assert.deepEqual(refused, { ...running, end: refused.end, outcome: 'refusal' })
  assert.deepEqual(await single(first.runId), original)
  assert.deepEqual((await read({ after: restored.cursor })).rows, [refused])
  await unmount(); await root.agent.whenIdle(); await mount()
  const final = await read()
  assert.equal(final.status, 'gap'); assert.ok(final.gaps.includes('mount-boundary'))
  assert.deepEqual(final.rows, [original, refused])
  assert.deepEqual(await single(first.runId), original)

  const lease = await ctx.sessionQuery.observeSession('worker', { signal: signal() })
  try {
    assert.equal(lease.source, 'prepared')
    const events = await lease.data.readEvents(lease.inheritedEventCount, lease.persistedEventCount ?? lease.cursor + 1)
    assert.deepEqual(events.filter(e => e.type === 'turn/end').map(e => e.data.reason.kind), ['completed', 'blocked'])
  } finally { lease[Symbol.dispose]() }
  await unmount(); await root.agent.whenIdle()
  assert.deepEqual(created, ['root', 'creator', 'worker', 'worker'])
  assert.deepEqual(starts.map(e => e.runId), [creator.runId, first.runId, second.runId])
  assert.deepEqual(ends.map(e => e.runId), starts.map(e => e.runId))
  assert.deepEqual(inbox, [
    ['creator', 'agent-message', 'root', creator.messageId],
    ['worker', 'agent-message', 'creator', first.messageId],
    ['root', 'subagent-settled', 'creator', null],
    ['worker', 'agent-message', 'root', second.messageId],
  ], 'no worker settlement is rerouted to the root or sent to the cold creator')
  // Existing native-stop delivery can retry an uncommitted root notice on remount.
  // It is not a receipt notification; no other notice or wake is justified.
  for (const notice of notices) {
    assert.equal(notice.target, 'root'); assert.equal(notice.author, 'program:native-outcome')
    assert.equal(notice.id, `native-stop:worker:${second.runId}:2`)
  }
  assert.equal(new Set(notices.map(n => n.generation)).size, notices.length)
  assert.deepEqual(wakes, ['creator', 'worker', 'root', 'worker', ...notices.map(n => n.target)])
  assert.deepEqual(committed, [])
  assert.equal(calls, 0)
})
