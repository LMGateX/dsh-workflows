import assert from 'node:assert/strict'
import { mkdtemp, realpath, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { test } from 'node:test'
import { operatorPeer } from './fixtures/peer.mjs'
import { createRuntime, host, loadSDK, operator, policy, sdk, signal } from './fixtures/runtime-host.mjs'
import { fakeWorkspaceRegistry } from './fixtures/workspace-registry.mjs'

const name = 'workflows_run_receipts'
const provider = 'local-reader-probe'
const agentOptions = { provider: 'scripted', model: 'fixture' }
const options = { timeout: 30000, skip: !process.env.DSH_CONTROLS_HOST_ROOT && 'requires installed AgentLoop and SubagentRuntime' }

// Real Domains, with only their backing KV held in this test.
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

async function nativeHost(ctx, dir, nextCall) {
  const [{ AgentRegistry }, { SessionStore }, { AgentLoop }, { default: Subagents }, jsonl,
    { default: Query }, { default: LocalFs }, { default: WorkingDirectory }, { default: SessionData }, nativeTools] =
    await Promise.all(['agent', 'session-store', 'agent-loop', 'subagent', 'session-persistence-jsonl',
      'session-query-sqlite', 'fs-local', 'working-directory', 'session-data-persisted', 'tool-registry-native']
      .map(key => loadSDK('@deepseek-ai/dsh-' + key)))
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
  await ctx.plugin(LocalFs, { cwd: dir, diffBasisMaxBytes: 10485760 })
  await ctx.plugin(WorkingDirectory, { defaultDirectory: dir })
  // Only this in-process script supplies blocks. AgentLoop owns request assembly,
  // ToolStep capture, tools.execute and both sides of the durable call/result pair.
  await ctx.plugin(sdk.LlmRuntime)
  ctx.llm.registerAdapter([agentOptions.provider], new class extends sdk.LlmAdapter {
    async resolveModel(provider, id) { return { provider, id, name: id, toolUpdate: 'in-history' } }
    async *stream(request) {
      const call = await nextCall(request)
      if (call) {
        yield { type: 'block-start', index: 0, blockType: 'tool-call' }
        yield { type: 'block-end', index: 0, block: call }
        yield { type: 'finish', reason: { kind: 'tool-calls' } }
      } else {
        yield { type: 'block-end', index: 0, block: { type: 'text', text: 'PRIVATE_OUTPUT_' + request.sessionId } }
        yield { type: 'finish', reason: { kind: 'stop' } }
      }
    }
  }())
  await ctx.plugin(AgentLoop, {})
  await ctx.plugin(Subagents, { maxDepth: 6 })
  ctx.subagents.registerProvider({ name: provider, continuable: true, inheritsParentContext: false,
    capabilities: { agentOptions: true, agentPreset: false, depthLimit: true } })
  await ctx.fiber.await()
}

test('native receipt steps read self and direct children, not ancestors or grandchildren; cold reads do not wake the worker', options, async t => {
  const base = await realpath(tmpdir()), dir = await mkdtemp(join(base, 'dsh-run-reader-'))
  const identity = await stat(dir)
  const ctx = new sdk.Context(), grants = new WeakMap()
  const workerReadsDone = Promise.withResolvers(), finishWorker = Promise.withResolvers()
  let root, domain, runtime, mounted
  t.after(async () => {
    workerReadsDone.resolve(); finishWorker.resolve()
    try {
      if (root) await ctx.subagents.drainDescendants([root.agent])
      await root?.agent.whenIdle()
      await mounted?.dispose()
      await domain?.closeAll()
      await root?.dispose()
      await ctx.fiber.dispose()
    } finally {
      assert.equal(await realpath(dir), dir)
      assert.equal(dirname(dir), base)
      assert.match(basename(dir), /^dsh-run-reader-[a-zA-Z0-9]{6}$/)
      const current = await stat(dir)
      assert.equal(current.dev, identity.dev); assert.equal(current.ino, identity.ino)
      await rm(dir, { recursive: true })
      await assert.rejects(realpath(dir), { code: 'ENOENT' })
    }
  })

  const created = [], starts = [], ends = [], wakes = [], inbox = [], errors = []
  const declarations = new Map(), results = new Map(), committed = new Map()
  function read(id, target) {
    const { runId } = starts.find(run => run.id === target)
    const request = { sessionId: target, runId, wait: true }
    return { type: 'tool-call', id, name, arguments: JSON.stringify({ request }) }
  }
  // Keep the creator live for both worker calls, then let it leave first.
  // Its native settlement drives the root's turn while the worker is still running.
  const script = {
    creator: [async () => { await workerReadsDone.promise; return read('direct-worker', 'worker') }],
    worker: [() => read('self', 'worker'), () => read('upward', 'creator'),
      () => { workerReadsDone.resolve(); return finishWorker.promise }],
    root: [() => read('direct-creator', 'creator'), () => read('grandchild', 'worker')],
  }
  await nativeHost(ctx, dir, async request => {
    const call = await script[request.sessionId].shift()?.()
    if (call) declarations.set(call.id, request.tools?.some(tool => tool.name === name))
    return call
  })
  domain = provideStorage(ctx)
  ctx.provide('connection', { operator: operatorPeer(ctx), rpc: { intercept() { return async () => {} } } })
  ctx.provide('workspaceRegistry', fakeWorkspaceRegistry([{ id: 'W', path: dir, sessionIds: ['root'] }]))
  ctx.on('agent/created', ({ agent }) => { created.push(agent); grants.set(agent, new AbortController()) })
  ctx.on('agent/disposed', ({ agent }) => { grants.get(agent).abort(); grants.delete(agent) })
  ctx.on('agent/error', ({ error }) => { errors.push(error) })
  ctx.on('agent/status', ({ agent, status }) => { if (status === 'running') wakes.push(agent.id) })
  ctx.on('agent/inbox/inserted', ({ agent, message: { source } }) => { inbox.push([agent.id, source.kind, source.senderSessionId]) })
  ctx.on('subagent/start', info => { starts.push(info) })
  ctx.on('subagent/end', info => { ends.push(info) })
  ctx.on('tools/result', (exec, result) => {
    results.set(exec.callId, { exec, result, running: exec.agent.status === 'running' && ctx.agents.get(exec.agent.id) === exec.agent })
  })
  ctx.on('session/event', (session, event) => {
    if (event.type === 'tool/result') committed.set(event.data.message.toolCallId, { session, message: event.data.message })
  })
  mounted = await host.mountHost(ctx, { runReceipts: true, runReceiptReader: agent => grants.get(agent)?.signal,
    async createRuntime(ports) { runtime = await createRuntime(ports); return runtime } })
  await runtime.savePolicy(operator, policy(undefined, { tools: { record: true } }), 0, signal())
  root = await ctx.agents.create({ sessionId: 'root', meta: { cwd: dir }, agentOptions })

  const prompt = [{ type: 'text', text: 'PRIVATE_INPUT' }]
  const start = (parent, childId) => ctx.subagents.startActivation({ parent, childId, provider, label: childId, name: childId,
    prompt, agentOptions, delivery: 'parent', signal: signal() })
  const creator = await start(root.agent, 'creator')
  const original = ctx.agents.get('creator'), permit = grants.get(original).signal
  const worker = await start(original, 'worker')
  const executor = ctx.agents.get('worker')
  assert.equal(ctx.subagents.rootOf(executor), root.agent)
  const firstExit = await Promise.race([creator.result, worker.result])
  assert.equal(firstExit.stopReason, 'completed')
  assert.equal(ends[0].id, 'creator')
  await root.agent.whenIdle()
  assert.equal(permit.aborted, true)
  assert.equal(ctx.agents.get('creator'), undefined)
  assert.equal(ctx.sessions.get('creator'), undefined)
  assert.equal(ctx.agents.get('worker'), executor)
  finishWorker.resolve()
  assert.equal((await worker.result).stopReason, 'completed')
  assert.equal(ctx.agents.get('worker'), undefined)
  assert.equal(ctx.sessions.get('worker'), undefined)
  assert.deepEqual(inbox, [['creator', 'agent-message', 'root'], ['worker', 'agent-message', 'creator'],
    ['root', 'subagent-settled', 'creator']], 'no worker settlement reaches the offline creator or its root')

  // Native settlement only publishes the end. Fence that observation through
  // the public operator port before changing the creator from cold to live.
  const settled = await mounted.readRunReceipts(operator, 'root', {
    sessionId: 'worker', runId: starts[1].runId, wait: true,
  }, signal())
  assert.equal(settled.status, 'observed')
  assert.deepEqual(settled.rows.map(row => [row.runId, row.outcome]), [[starts[1].runId, 'completed']])
  assert.equal(ctx.agents.get('creator'), undefined)
  assert.equal(ctx.agents.get('worker'), undefined)

  // Only this explicit message restores the creator. Measure from its first
  // assembled request through the next request after the result is committed.
  const counts = () => [starts.length, created.length, wakes.length, inbox.length]
  const cold = []
  script.creator = [() => { cold.push(counts()); return read('cold-worker', 'worker') }, () => { cold.push(counts()) }]
  await ctx.subagents.sendMessage(root.agent, 'creator', prompt, { signal: signal() })
  await ctx.subagents.waitForTreeWork(root.agent)
  await root.agent.whenIdle()
  assert.deepEqual(errors, [])
  const resumed = created.at(-1)
  assert.notEqual(resumed, original)
  assert.equal(resumed.session.header.createdAt, original.session.header.createdAt)
  assert.deepEqual(created.map(agent => agent.id), ['root', 'creator', 'worker', 'creator'])
  assert.deepEqual(starts.map(run => [run.id, run.parentSessionId, run.local]), [
    ['creator', 'root', true], ['worker', 'creator', true], ['creator', 'root', true],
  ])
  assert.notEqual(starts[0].runId, starts[2].runId)
  assert.deepEqual(ends.map(run => [run.runId, run.stopReason]), starts.map(run => [run.runId, 'completed']))
  assert.deepEqual(wakes, ['creator', 'worker', 'root', 'creator', 'root'])
  assert.deepEqual(inbox.slice(3), [['creator', 'agent-message', 'root'], ['root', 'subagent-settled', 'creator']])
  assert.deepEqual(cold, [[3, 4, 4, 4], [3, 4, 4, 4]], 'no extra activation, Agent, wake or input during cold read')
  assert.equal(ctx.agents.get('worker'), undefined)
  assert.equal(ctx.sessions.get('worker'), undefined)
  t.diagnostic(`native calls=${results.size}, committed=${committed.size}; cold starts/creates/wakes/inputs=${cold.join(' -> ')}`)

  function check(id, agent, denied = false) {
    const { exec, result, running } = results.get(id)
    assert.equal(running, true)
    assert.equal(exec.agent, agent)
    assert.ok(exec.toolStep instanceof sdk.ToolStep)
    assert.equal(exec.toolStep.agent, agent)
    const { session, message } = committed.get(id)
    assert.equal(session, agent.session)
    assert.equal(message.isError, result.isError)
    assert.deepEqual(message.content, result.content)
    assert.equal(result.isError, denied, `${id}: ${JSON.stringify(result.error)}`)
    assert.equal(declarations.get(id), true, id)
    assert.ok(exec.definition && exec.toolStep.declares(exec.definition), id)
    const exposed = JSON.stringify(result)
    for (const secret of [dir, provider, 'PRIVATE_INPUT', 'PRIVATE_OUTPUT_', 'parentSessionId', 'ownerSessionId']) {
      assert.ok(!exposed.includes(secret), id)
    }
    if (denied) {
      assert.equal(result.value, undefined)
      assert.ok(!exposed.includes(exec.arguments.request.runId), id)
    }
    return result.value
  }
  function receipt(id, agent, { id: sessionId, runId }, ended) {
    const page = check(id, agent)
    assert.ok(typeof page.cursor === 'string' && page.cursor.length > 0)
    assert.deepEqual(page, { sessionId, coverage: 'observed-only', status: 'observed', gaps: [], cursor: page.cursor, more: false,
      rows: [{ runId, started: true, ended, outcome: ended ? 'completed' : null, conflict: false }] })
  }
  receipt('self', executor, starts[1], false)
  receipt('direct-worker', original, starts[1], false)
  receipt('direct-creator', root.agent, starts[0], true)
  check('upward', executor, true)
  check('grandchild', root.agent, true)
  receipt('cold-worker', resumed, starts[1], true)
})
