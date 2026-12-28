import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRuntime, host, loadSDK, mountedFixture, operator, policy, sdk, signal } from './fixtures/runtime-host.mjs'
import { createTestSession } from './fixtures/session-sdk.mjs'
import { fakeWorkspaceRegistry } from './fixtures/workspace-registry.mjs'
import { operatorPeer } from './fixtures/peer.mjs'

const update = 'Workflows reference update (replaces the named values; null means cleared): '
const body = message => message.content[0].text
const snapshots = messages => messages.filter(m => m.source?.kind === 'workflows-controls')
const intent = (T, S, injectT = true) => ({ ...policy({ enabled: true, ...(T != null && { ticketWindowSize: T }),
  ...(S != null && { runningSubagentLimit: S }) }), policyVersion: 2, workspaceOverrides: { W: { windows: { injectT } } } })

async function setup(t) {
  const f = await mountedFixture(t, { futureNativeActivityKnown: true, configureBeforeMount({ root }) {
    root.session = createTestSession(root.id, [], root.session.header)
  } })
  let revision = 0
  const save = async config => { revision = (await f.runtime.savePolicy(operator, config, revision, signal())).revision }
  const propose = async (step, messages = [], agent = f.root) => {
    const decision = await f.ctx.waterfall('agent/pre-step', { agent, messages, turn: 1, step, signal: signal() },
      async () => ({ kind: 'enter', messages }))
    return snapshots([...decision.messages])
  }
  const append = message => f.root.session.append('user/message', message, { surfaceOp: 'append' })
  await save(intent(11, 15))
  return { ...f, save, propose, append }
}

test('an unappended reference change is retried; an admitted one is not repeated', async t => {
  const { save, propose, append } = await setup(t)
  append((await propose(1))[0])
  await save(intent(12, 15))
  await save(intent(13, 15))
  const retry = await propose(2)
  assert.deepEqual(retry.map(body), [update + '{"T":13}'])
  assert.deepEqual(await propose(2, retry), retry)
  const [accepted] = await propose(3)
  assert.equal(body(accepted), body(retry[0]))
  assert.notEqual(accepted.id, retry[0].id)
  append(accepted)
  assert.deepEqual(await propose(4), [])
})
const facts = message => JSON.parse(body(message).split('Current runtime facts (null means unavailable/unknown, not zero):\n')[1])

test('clearing values is explicit and compaction restores the latest complete snapshot', async t => {
  const { root, append, propose, save } = await setup(t)
  const start = append((await propose(1))[0])
  await save(intent(null, 16))
  const [delta] = await propose(2)
  assert.equal(body(delta), update + '{"T":null,"S":16}')
  const end = append(delta)
  const summary = sdk.createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'Compacted' }] })
  root.session.append('user/message', summary, { surfaceOp: { op: 'replace', startSeq: start.seq, endSeq: end.seq }, sourceEventSeqs: [start.seq, end.seq] })
  const [restored] = await propose(3)
  assert.deepEqual(facts(restored).references, { T: null, S: 16 })
  assert.equal(facts(restored).windows?.T, undefined)
  assert.ok(!body(restored).startsWith('Current runtime notices:'))
})

test('revocation fences an in-flight update and hidden T never reappears', async t => {
  const { ctx, root, child, append, propose, save } = await setup(t)
  append((await propose(1))[0])
  await save(intent(12, 15))
  const decision = await ctx.waterfall('agent/pre-step', { agent: root, messages: [], turn: 1, step: 2, signal: signal() },
    async () => ({ kind: 'enter', messages: [] }))
  const prepared = decision.messages
  assert.deepEqual([...prepared].map(body), [update + '{"T":12}'])
  await save(intent(12, 15, false))
  assert.deepEqual([...prepared], [])
  const [hidden] = await propose(3)
  assert.deepEqual(facts(hidden).references, { S: 15 })
  append(hidden)
  await save(intent(99, 15, false))
  assert.deepEqual(await propose(4), [])
  assert.deepEqual(await propose(1, [], child), [])
})

// Exercise the pinned AgentLoop through its real native registry and capture at the offline adapter.
for (const nextT of [11, 13]) test(`numeric edits preserve every earlier request entry, then retire the update history next turn (T=${nextT})`,
  { skip: !process.env.DSH_CONTROLS_HOST_ROOT && 'requires the installed AgentLoop SDK' }, async t => {
  const [{ AgentRegistry }, { AgentLoop }, { SessionStore }, { PersistedSessionDataService }] = await Promise.all([
    loadSDK('@deepseek-ai/dsh-agent'), loadSDK('@deepseek-ai/dsh-agent-loop'), loadSDK('@deepseek-ai/dsh-session-store'),
    loadSDK('@deepseek-ai/dsh-session-data-persisted'),
  ])
  const ctx = new sdk.Context(), requests = []
  await ctx.plugin(sdk.TypertRegistry)
  await ctx.plugin(PersistedSessionDataService)
  await ctx.plugin(SessionStore)
  await ctx.plugin(sdk.SessionProjectionRegistry)
  await ctx.plugin(AgentRegistry)
  await ctx.plugin(sdk.SystemPrompt, {})
  await ctx.plugin(sdk.ToolRuntime, {})
  await ctx.plugin(await loadSDK('@deepseek-ai/dsh-tool-registry-native'))
  ctx.tools.register(sdk.defineTool({ name: 'continue_fixture', description: 'Continue the turn', parameters: {},
    output: { schema: { type: 'string' }, render: (_, text) => [{ type: 'text', text }] }, execute: () => 'ok' }))
  await ctx.plugin(sdk.LlmRuntime)
  ctx.llm.registerAdapter(['fixture'], new class extends sdk.LlmAdapter {
    async resolveModel(provider, id) { return { provider, id, name: id, toolUpdate: 'in-history' } }
    async *stream(request) {
      requests.push(request)
      const step = requests.length
      if (step === 1) await runtime.savePolicy(operator, intent(nextT, 17), 1, signal())
      if (step <= 2) {
        yield { type: 'block-start', index: 0, blockType: 'tool-call' }
        yield { type: 'block-end', index: 0, block: { type: 'tool-call', id: 'next-' + step, name: 'continue_fixture', arguments: '{}' } }
        yield { type: 'finish', reason: { kind: 'tool-calls' } }
      } else yield { type: 'finish', reason: { kind: 'stop' } }
    }
  }())
  await ctx.plugin(AgentLoop, { maxParallelToolCalls: 10 })
  const peer = operatorPeer(ctx)
  ctx.provide('connection', { operator: peer, rpc: { intercept() { return async () => {} } } })
  const ws = { id: 'W', path: '/fixture', sessionIds: ['limits-owner'] }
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
  const agentHandle = await ctx.agents.create({ sessionId: 'limits-owner', meta: { cwd: '/fixture' }, agentOptions: { provider: 'fixture', model: 'fixture' } })
  const { agent } = agentHandle
  let runtime
  const mounted = await host.mountHost(ctx, { async createRuntime(ports) { runtime = await createRuntime(ports); return runtime } })
  t.after(async () => { await mounted.dispose(); await agentHandle.dispose(); await domain.closeAll(); await ctx.fiber.dispose() })
  const follow = async text => {
    agent.followup(sdk.createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } }))
    await agent.whenIdle()
  }
  await runtime.savePolicy(operator, intent(11, 15), 0, signal())
  await follow('Keep this ordinary input')
  assert.equal(requests.length, 3)
  const [first, changed, stable] = requests
  assert.deepEqual(facts(snapshots(first.messages)[0]).references, { T: 11, S: 15 })
  for (const [prior, next] of [[first, changed], [changed, stable]]) {
    assert.deepEqual(next.tools, prior.tools)
    assert.deepEqual(next.toolHistory, prior.toolHistory)
    assert.deepEqual(next.messages.slice(0, prior.messages.length), prior.messages)
  }
  assert.equal(body(changed.messages.at(-1)), update + (nextT === 11 ? '{"S":17}' : '{"T":13,"S":17}'))
  assert.equal(snapshots(stable.messages).length, 2)
  await follow('Next turn')
  assert.equal(requests.length, 4)
  const latest = snapshots(requests[3].messages)
  assert.equal(latest.length, 1)
  assert.deepEqual(facts(latest[0]).references, { T: nextT, S: 17 })
  assert.match(JSON.stringify(requests[3].messages), /Keep this ordinary input/)
})
