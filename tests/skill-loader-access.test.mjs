import assert from 'node:assert/strict'
import test from 'node:test'
import { actualAgent, loadSDK, sdk, signal } from './fixtures/runtime-host.mjs'
import { createTestSessionStore, mountTestSession } from './fixtures/session-sdk.mjs'
const { loaderBinding, observeNativeReader, loaderRequest, registerAccess, registerLoader, persistentAllowed, persist, publicError } = await import('../src/loader-access.ts')
const { managementPosition } = await import('../src/loader-access.ts')
const { createScope } = await loadSDK('@deepseek-ai/dsh-scope')
const use = 'workflows_skill_use'

test('persistent availability follows only this host and the verified agent across Cordis scopes', async t => {
  const ctx = new sdk.Context(), other = new sdk.Context()
  const agent = actualAgent('loader')
  const scope = createScope(ctx, agent)
  t.after(() => scope.dispose())
  t.after(() => ctx.fiber.dispose())
  t.after(() => other.fiber.dispose())
  let enabled = true
  const dispose = registerAccess(ctx, { name: use }, subject => enabled && subject === agent)
  assert.equal(persistentAllowed(scope.ctx, agent), true)
  assert.equal(persistentAllowed(other, agent), false)
  assert.equal(persistentAllowed(ctx), false)
  assert.equal(persistentAllowed(ctx, { ...agent }), false)
  enabled = false
  assert.equal(persistentAllowed(scope.ctx, agent), false)
  enabled = true
  dispose()
  assert.equal(persistentAllowed(scope.ctx, agent), false)
})

// The endpoint records only calls that actually reached its body. Storage and
// Skill lookup are exercised by the AgentLoop suite, not simulated here.
async function setup(t, ptc = false) {
  const ctx = new sdk.Context()
  t.after(() => ctx.fiber.dispose())
  const store = createTestSessionStore(ctx)
  new sdk.SystemPrompt(ctx, sdk.SystemPrompt.Config({}))
  new sdk.ToolsService(ctx)
  if (ptc) {
    ctx.provide('workingDirectory', { host: () => undefined, ensure: async () => '/fixture' })
    // Only the program driver is deterministic. The installed registry creates
    // its own SDK, call identities and child dispatches.
    ctx.provide('ptcRuntime', { language: 'typescript', programFormat: 'function-body', retainsState: false,
      resolve: request => ({ ...request, timeoutMs: 60000 }),
      async run({ bindings }) {
        await bindings[0].functions.skill({ name: 'editor' })
        return { output: [] }
      },
    })
    await ctx.plugin(await loadSDK('@deepseek-ai/dsh-tool-registry-ptc'))
  } else ctx.tools.setRoot(new sdk.NativeToolRegistry())
  const agent = actualAgent('reader')
  const scope = createScope(ctx, agent)
  t.after(() => scope.dispose())
  agent.ctx = scope.ctx
  agent.session = await mountTestSession(ctx, store, agent.id, { cwd: '/fixture' })
  const received = []
  const output = { schema: { type: 'json' }, render: (_, value) => [{ type: 'text', text: JSON.stringify(value) }] }
  const endpoint = loaderBinding(sdk.defineTool({
    name: use, description: 'Manage uses.', parameters: { request: { type: 'json', required: true } }, output,
    async execute(args, exec) {
      if (!loaderRequest(exec, args)) throw new Error('explicit revision required')
      if (args.request.skill === 'overflow') throw publicError('Not added: insufficient headroom.')
      received.push({ args, exec, position: managementPosition(ctx, exec) })
      return args.request
    },
  }))
  const loader = loaderBinding(sdk.defineTool({
    name: 'skill', description: 'Select a method.', parameters: { name: { type: 'string', required: true }, required: { type: 'json' } }, output,
    async execute({ name, required }, exec) { return persist(scope.ctx, exec, name, required) },
  }))
  ctx.tools.register(loader)
  const remove = ctx.tools.register(endpoint)
  const policy = { enabled: true }
  t.after(registerLoader(scope.ctx, loader))
  t.after(registerAccess(ctx, endpoint, subject => policy.enabled && subject === agent))
  const capture = () => sdk.ToolStep.capture(ctx.tools, agent)
  const run = async ({ name = 'skill', args = { name: 'editor', required: ['editor', 'check'] }, id = 'repeat', step = capture(), log = { turn: 1, step: 1 } } = {}) => {
    const batch = await ctx.tools.execute({ agent, signal: signal(), toolStep: step, log: log ?? undefined,
      calls: [{ type: 'tool-call', name, id, arguments: JSON.stringify(args) }] })
    return batch.results[0].result
  }
  return { ctx, agent, run, capture, received, remove, policy, endpoint }
}

const installed = { skip: !process.env.DSH_CONTROLS_HOST_ROOT && 'requires installed DSH PTC registry' }
test('the private registration view keeps both Agent roots intact and refuses unknown preset identity', installed, async t => {
  for (const ptc of [false, true]) {
    const { ctx, agent } = await setup(t, ptc)
    ctx.provide('profileContext', { name: 'web' })
    const key = ptc ? 'run_code' : 'skill'
    const prior = ctx.tools.get(key, agent)
    assert.ok(prior)
    const disposers = []
    let changes = 0
    const stop = ctx.on('tools/change', () => { changes++ })
    try {
      const proof = observeNativeReader(ctx, disposers)
      const mounted = changes
      assert.equal(mounted, 1)
      for (let i = 0; i < 5; i++) {
        // This standalone test Agent never joined a verified preset.
        assert.equal(proof(agent), undefined)
        assert.equal(ctx.tools.get(key, agent), prior)
      }
      assert.equal(changes, mounted)
    } finally {
      for (const dispose of disposers.reverse()) await dispose()
      stop()
    }
    assert.equal(changes, 2)
    assert.equal(ctx.tools.get(key, agent), prior)
  }
})

test('a nested select uses the real policy chain, root call and a stable per-step operation', async t => {
  const { ctx, run, received } = await setup(t)
  const chain = []
  ctx.on('tools/result', exec => { chain.push(exec) })
  const first = await run()
  assert.equal(first.isError, false, first.error?.message)
  const { operationId } = first.value
  assert.match(operationId, /^load-[a-zA-Z0-9_-]{43}$/)
  assert.deepEqual(first.value, { action: 'select', skill: 'editor', reason: 'Persistent Skill load', operationId, required: ['editor', 'check'] })
  assert.deepEqual(chain.map(exec => exec.name), [use, 'skill'])
  assert.equal(chain[0].parent.token, chain[1].token)
  assert.equal(chain[0].rootCallId, 'repeat')
  assert.deepEqual(received[0].position, { name: 'skill', turn: 1, step: 1 })
  assert.equal(managementPosition(ctx, chain[0]), undefined)
  assert.equal(chain[0].callId, operationId)
  assert.equal(chain[0].toolStep, chain[1].toolStep)
  assert.equal((await run()).value.operationId, operationId)
  assert.notEqual((await run({ log: { turn: 1, step: 2 } })).value.operationId, operationId)
  assert.notEqual((await run({ log: { turn: 2, step: 1 } })).value.operationId, operationId)
  const replay = await run({ name: use, args: { request: first.value } })
  assert.match(replay.error.message, /explicit revision required/)
  assert.equal(received.length, 4)
})

test('guards, approval refusal, scoped restrictions and approval-time revocation keep the use endpoint untouched', async t => {
  const { ctx, agent, run, received, policy, remove, endpoint } = await setup(t)
  const pop = agent.ctx.tools.restrict({ deny: [use] })
  assert.equal((await run()).isError, true)
  pop()
  const release = ctx.tools.guard(exec => exec.name === use ? 'policy detail' : undefined)
  const denied = await run()
  assert.equal(denied.isError, true)
  assert.doesNotMatch(denied.error.message, /policy detail/)
  release()
  const requests = []
  let decide = () => 'rejected'
  ctx.provide('approval', { async request(input) { requests.push(input); return decide() } })
  ctx.on('tools/pre-execute', (exec, next) => exec.name === use ? { kind: 'ask' } : next())
  assert.equal((await run()).isError, true)
  assert.equal(requests[0].toolName, use)
  decide = () => { policy.enabled = false; return 'allowed-once' }
  assert.equal((await run()).isError, true)
  policy.enabled = true
  decide = () => { remove(); ctx.tools.register({ ...endpoint }); return 'allowed-once' }
  assert.equal((await run()).isError, true)
  assert.equal(requests.length, 3)
  assert.equal(received.length, 0)
})

test('a policy failure after dispatch returns the original operation ID but never exception details', async t => {
  const { ctx, run, received } = await setup(t)
  ctx.on('tools/post-execute', (exec, result, next) => {
    if (exec.name === use) throw new Error('private diagnostic')
    return next()
  })
  const failure = await run()
  assert.equal(failure.isError, true)
  assert.equal(received.length, 1)
  assert.match(failure.error.message, /Outcome unknown/)
  assert.ok(failure.error.message.includes(received[0].args.request.operationId))
  assert.doesNotMatch(failure.error.message, /private diagnostic/)
})

async function program(f, prepare = true, step = f.capture()) {
  if (prepare) await f.ctx.systemPrompt.assemble({ scope: f.agent, agent: f.agent, toolStep: step, signal: signal() })
  return () => f.run({ step, name: 'run_code', args: { code: '/* scripted */', description: 'Select a method' } })
}

test('PTC requires this step’s SDK, both exact winners and a fresh, independently permitted select', installed, async t => {
  const f = await setup(t, true)
  const { ctx, agent, received, endpoint } = f
  const observed = []
  ctx.on('tools/result', exec => { observed.push(exec) })
  const accepted = await (await program(f))()
  assert.equal(accepted.isError, false, accepted.error?.message)
  assert.equal(received.length, 1)
  assert.deepEqual(observed.map(exec => exec.name), [use, 'skill', 'run_code'])
  assert.equal(observed[0].parent.token, observed[1].token)
  assert.equal(observed[1].parent.token, observed[2].token)
  assert.equal(observed[1].callId, 'repeat:ptc:1')
  assert.equal(observed[0].rootCallId, 'repeat')
  assert.deepEqual(received[0].position, { name: 'run_code', turn: 1, step: 1 })
  assert.equal(managementPosition(ctx, observed[0]), undefined)
  assert.equal(observed[0].schema?.name, use)
  assert.ok(Object.isFrozen(observed[0].schema.parameters))
  assert.equal((await (await program(f, false))()).isError, true)
  const stale = await program(f)
  const release = agent.ctx.tools.restrict({ deny: [use] })
  assert.equal((await (await program(f))()).isError, true)
  release()
  assert.equal((await stale()).isError, true)
  const unshadow = agent.ctx.tools.register({ ...endpoint })
  assert.equal((await (await program(f))()).isError, true)
  unshadow()
  ctx.tools.guard(exec => exec.name === use ? 'unavailable' : undefined)
  assert.equal((await (await program(f))()).isError, true)
  assert.equal(received.length, 1)
})

test('inspecting an unrelated schema inside run_code does not authorize a shadowed binding', installed, async t => {
  const f = await setup(t, true)
  f.agent.ctx.tools.register({ ...f.endpoint })
  f.ctx.on('tools/execute', (exec, next) => {
    if (exec.name === 'run_code') void f.endpoint.parameters
    return next()
  })
  f.ctx.on('tools/pre-execute', (exec, next) => {
    if (exec.name === 'skill') sdk.projectToolSchema(f.endpoint, true)
    return next()
  })
  const blocked = await (await program(f))()
  assert.equal(blocked.isError, true)
  assert.equal(f.received.length, 0)
})

test('a stale step cannot reissue pinned SDK bindings after a tool restriction', installed, async t => {
  const f = await setup(t, true)
  const step = f.capture()
  const dispatch = await program(f, true, step)
  const restrict = f.agent.ctx.tools.restrict({ deny: [use] })
  assert.equal((await dispatch()).isError, true)
  assert.equal((await (await program(f, true, step))()).isError, true)
  assert.equal(f.received.length, 0)
  restrict()
})

test('unlogged calls and altered inner arguments never become authorized selects; safe feedback survives', async t => {
  const { ctx, received, run } = await setup(t)
  assert.equal((await run({ log: null })).isError, true)
  const feedback = await run({ args: { name: 'overflow' } })
  assert.match(feedback.error.message, /Not added: insufficient headroom/)
  const remove = ctx.on('tools/pre-execute', (exec, next) => {
    if (exec.name === use) {
      exec.arguments.request.required.push('changed')
    }
    return next()
  })
  assert.equal((await run()).isError, true)
  remove()
  ctx.on('tools/execute', (exec, next) => {
    if (exec.name === use) exec.arguments = { request: { ...exec.arguments.request, skill: 'changed' } }
    return next()
  })
  assert.equal((await run()).isError, true)
  assert.equal(received.length, 0)
})
