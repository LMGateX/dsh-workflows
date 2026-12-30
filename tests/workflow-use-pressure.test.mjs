import assert from 'node:assert/strict'
import test from 'node:test'
import { loadSDK, sdk, signal } from './fixtures/runtime-host.mjs'
import { createTestSessionStore, mountTestSession } from './fixtures/session-sdk.mjs'

const { mountUsePressure } = await import('../src/workflows/use-pressure.ts')
const installed = { skip: !process.env.DSH_CONTROLS_HOST_ROOT && 'requires installed DSH meter' }
const route = { provider: 'local', model: 'wide' }
const user = (text, source = { kind: 'user' }) => sdk.createUserMessage({ source, content: [{ type: 'text', text }] })

// Exercise the native assembly waterfall without dispatching a model request.
async function prepare(ctx, agent, pressure, modelSelection, declarations) {
  const control = signal()
  const presentation = { sections: [], variables: {}, contexts: [] }
  await ctx.waterfall('system-prompt/assemble', presentation, { agent, session: agent.session, signal: control, modelSelection,
    toolStep: { agent, declarations } }, async () => presentation)
  await pressure.prepare(agent, control)
}

async function fixture(t) {
  const ctx = new sdk.Context()
  t.after(() => ctx.fiber.dispose())
  const store = createTestSessionStore(ctx)
  await ctx.plugin(sdk.SessionProjectionRegistry)
  await ctx.plugin((await loadSDK('@deepseek-ai/dsh-token-meter')).TokenMeter)
  await ctx.fiber.await()
  const session = await mountTestSession(ctx, store, 'pressure', { cwd: '/fixture' })
  const header = { config: { ...route, maxTokens: 8000 },
    tools: [{ name: 'keep', description: 'also charged', parameters: { type: 'object', properties: {} } }] }
  session.append('request/header', { header, reason: 'initial' })
  session.append('request/context', { ...route, contextWindow: 128000 })
  const agent = { session, model: { current: () => route }, options: {} }
  const disposers = []
  const pressure = mountUsePressure(ctx, disposers)
  t.after(() => { for (const dispose of disposers) dispose() })
  return { agent, ctx, session, pressure, header }
}

test('the committed route prices tool schemas, current surface and complete incoming user messages', installed, async t => {
  const { agent, session, pressure, header, ctx } = await fixture(t)
  session.append('user/message', user('peer'), { surfaceOp: 'append' })
  const p = pressure(agent, [user('你好'), user('a'.repeat(40))])
  assert.equal(p.windowTokens, 128000)
  assert.equal(p.answerTokens, 8000)
  assert.equal(p.logRevision, session.seq)
  assert.deepEqual(p.measurement, ctx.tokenMeter.measure(session, header))
  assert.equal(p.pendingTokens, 27)
  assert.equal(p.estimate('body'), 9)
})

test('stable long prefixes do not require reading old events or pricing unrelated nodes again', installed, async t => {
  const { session, agent, ctx, pressure } = await fixture(t)
  const append = message => session.append('user/message', message, { surfaceOp: 'append' }).seq
  const old = append(user('body', { kind: 'workflows-skill-use', form: 'snapshot', revision: 1 }))
  for (let i = 0; i < 2048; i++) append(user('peer'))
  const eventAt = session.eventAt.bind(session)
  const measure = ctx.tokenMeter.measure.bind(ctx.tokenMeter)
  let reads = 0, prices = 0, metering = false
  session.eventAt = seq => { if (!metering) reads++; return eventAt(seq) }
  ctx.tokenMeter.measure = (...args) => {
    metering = true
    try {
      const result = measure(...args)
      return { ...result, nodes: new Proxy(result.nodes, { get(nodes, key) {
        if (typeof key === 'string' && /^\d+$/.test(key)) prices++
        return Reflect.get(nodes, key)
      } }) }
    } finally { metering = false }
  }
  await prepare(ctx, agent, pressure, route, [])
  assert.ok(pressure(agent, []).replaced.has(old))
  reads = prices = 0
  for (let i = 0; i < 3; i++) {
    append(user('new peer'))
    const sample = pressure(agent, [])
    assert.deepEqual([...sample.replaced], [old])
    assert.equal(sample.logRevision, session.seq)
  }
  assert.ok(reads <= 6 && prices <= 9, JSON.stringify({ reads, prices }))
  t.diagnostic(`Three appends after 2049 nodes: ${reads} event reads outside metering, ${prices} positional price lookups.`)
})

test('credit only measured standalone snapshots still on the live surface', installed, async t => {
  const { session, agent, pressure } = await fixture(t)
  const snapshot = { kind: 'workflows-skill-use', form: 'snapshot', revision: 3 }
  const append = message => session.append('user/message', message, { surfaceOp: 'append' }).seq
  append(user('workflows-skill-use'))
  append(user('unverified', { ...snapshot, revision: 0 }))
  const old = append(user('body', snapshot))
  assert.deepEqual([...pressure(agent).replaced], [old])
  session.append('system/message', { turn: 1, step: 1, message: sdk.createMessage({
    role: 'system', source: { kind: 'system-prompt', sections: [] }, content: [],
  }) }, { surfaceOp: { op: 'replace', startSeq: old, endSeq: old }, sourceEventSeqs: [old] })
  assert.equal(pressure(agent).replaced.size, 0)
})

test('the exact route’s pressure trigger ignores both summary and request output caps', installed, async t => {
  const { ctx, pressure, agent, session } = await fixture(t)
  await ctx.plugin(sdk.LlmRuntime)
  await ctx.plugin((await loadSDK('@deepseek-ai/dsh-compaction-basic')).BasicCompactionEngine, {
    headroomTokens: 5000, thresholdRatio: 0.4, maxTokens: 256,
    modelPolicies: [{ ...route, provider: 'other', thresholdRatio: 0.3 },
      { ...route, thresholdRatio: 0.9, headroomTokens: 16000 }],
  })
  await ctx.fiber.await()
  assert.equal(ctx.compaction.config.auto, true)
  const original = pressure(agent)
  assert.equal(original.compressionTokens, 112_000)
  assert.equal(original.answerTokens, 8000)
  session.append('request/header', { header: { config: { ...route, maxTokens: 32_000 } }, reason: 'change' })
  const changed = pressure(agent)
  assert.equal(changed.compressionTokens, 112_000)
  assert.equal(changed.answerTokens, 32_000)
})

test('preparation follows the captured route and this step’s tools, never the old default cap or window', installed, async t => {
  const { ctx, session, agent, pressure, header } = await fixture(t)
  session.append('request/header', { header: { ...header, adapterDefaults: { maxTokens: true } }, reason: 'change' })
  await ctx.plugin(sdk.LlmRuntime)
  const adapter = ctx.llm.registerAdapter(['local'], new class extends sdk.LlmAdapter {
    async resolveModel(provider, id) {
      return { provider, id, name: id, context: { contextWindow: id === 'small' ? 16000 : 128000 }, defaultMaxTokens: 2000 }
    }
  }())
  const selection = { ...route, model: 'small' }
  const tool = { name: 'new', description: 'new schema', parameters: { type: 'object', properties: {} } }
  await prepare(ctx, agent, pressure, selection, [tool])
  const p = pressure(agent, [])
  assert.equal(p.windowTokens, 16000)
  assert.equal(p.answerTokens, 2000)
  assert.deepEqual(p.measurement, ctx.tokenMeter.measure(session, { config: { ...selection, maxTokens: 2000 }, tools: [tool] }))
  assert.equal(session.requestHeader().config.model, 'wide')
  assert.equal(session.requestContext().contextWindow, 128000)
  adapter.replace([])
  assert.equal(pressure(agent, []).windowTokens, undefined)
})

test('without a meter, known limits and pending inputs still constrain the conservative fallback', async t => {
  const ctx = new sdk.Context()
  t.after(() => ctx.fiber.dispose())
  const pressure = mountUsePressure(ctx, [])
  const agent = { model: { current: () => route }, session: {
    requestHeader: () => ({ config: { ...route, maxTokens: 1000 } }),
    requestContext: () => ({ ...route, contextWindow: 10000 }),
  } }
  const p = pressure(agent, [user('界'.repeat(2000))])
  assert.equal(p.windowTokens, 10000)
  assert.ok(p.pendingTokens >= 6000)
  assert.equal(p.measurement, undefined)
  assert.equal(p.estimate, undefined)
  agent.model.current = () => ({ provider: 'other', model: 'wide' })
  assert.equal(pressure(agent).windowTokens, undefined)
})

test('pending images pay the selected adapter’s visual and placeholder price before append', installed, async t => {
  const { agent, ctx, pressure } = await fixture(t)
  await ctx.plugin(sdk.LlmRuntime)
  ctx.llm.registerAdapter(['local'], new class extends sdk.LlmAdapter {
    imageRequestPricing(provider, model) {
      if (provider === 'local' && model === 'wide') return {
        priceImages: blocks => blocks.map(() => ({ visualTokens: 1500, text: 'view' })),
      }
    }
  }())
  const message = { ...user('photo'), content: [{ type: 'image', attachment: { id: 'fixture' } }] }
  assert.equal(pressure(agent, [message]).pendingTokens, 1509)
})

test('a broken meter cannot grant unmeasured headroom or abort the native step', async t => {
  const ctx = new sdk.Context()
  t.after(() => ctx.fiber.dispose())
  ctx.provide('tokenMeter', { measure() { throw new Error('failed measurement') } })
  const pressure = mountUsePressure(ctx, [])
  const agent = { model: { current: () => route }, session: { seq: 1,
    requestHeader: () => ({ config: route }), requestContext: () => ({ ...route, contextWindow: 128000 }),
  } }
  const { parseUseDocument } = await import('../src/workflows/use-storage.ts')
  const { projectUses } = await import('../src/workflows/use-budget.ts')
  const method = { kind: 'workflow', source: 'a'.repeat(64), version: 'b'.repeat(64) }
  const row = parseUseDocument({ schemaVersion: 2, legacyRevision: 0, revision: 1, workspace: 'W', changes: [
    { action: 'select', operationId: 'one', use: { ...method, skill: 'editor', reason: 'draft', useId: 'ref' } },
  ] })
  const plan = projectUses(row, new Map([['editor', { ...method, resources: '', content: 'body' }]]), 0, pressure(agent))
  assert.equal(plan.budget.fits, false)
  assert.deepEqual(plan.provided, [])
})

test('unchanged native envelope retains a larger usage anchor across default effort and tool ordering', installed, async t => {
  const { agent, ctx, session, header, pressure } = await fixture(t)
  const tools = [...header.tools, { ...header.tools[0], name: 'second' }]
  const step = { turn: 1, step: 1 }
  const config = { ...header.config, reasoningEffort: 'medium' }
  session.append('step/start', step)
  session.append('request/header', { header: { config, tools, adapterDefaults: { reasoningEffort: true } }, reason: 'change' })
  const usage = { inputTokens: 50000, outputTokens: 10 }
  const block = { type: 'text', text: 'Done' }
  const stream = new sdk.AssistantStreamAccumulator()
  stream.push({ time: 1, chunk: { type: 'block-end', index: 0, block } })
  stream.push({ time: 2, chunk: { type: 'usage', usage } })
  stream.push({ time: 3, chunk: { type: 'finish', reason: { kind: 'stop' } } })
  session.append('assistant/message', { ...step, usage, stream: stream.snapshot(),
    message: sdk.createAssistantMessage({ source: route, content: [block] }) }, { surfaceOp: 'append' })
  session.append('step/end', step)
  assert.equal(ctx.tokenMeter.measure(session).totalTokens, 50010)
  await ctx.plugin(sdk.LlmRuntime)
  ctx.llm.registerAdapter(['local'], new class extends sdk.LlmAdapter {
    async resolveModel(provider, id) {
      return { provider, id, name: id, context: { contextWindow: 128000 },
        reasoning: { efforts: [{ id: 'medium', name: 'Medium' }], defaultEffort: 'medium' } }
    }
  }())
  await prepare(ctx, agent, pressure, route, [...tools].reverse())
  assert.equal(pressure(agent, []).measurement.totalTokens, 50010)
})

test('a PTC audit-only tail preserves the pressure proof until a real surface or route change', installed, async t => {
  const { session, agent, ctx, pressure } = await fixture(t)
  const origin = { kind: 'workflows-skill-use', form: 'snapshot', revision: 1 }
  session.append('user/message', user('peer'), { surfaceOp: 'append' })
  const old = session.append('user/message', user('selected', origin), { surfaceOp: 'append' }).seq
  const sample = pressure(agent)
  const audit = { rootCallId: 'root', parentCallId: 'root', subCallId: 'inner', name: 'skill', arguments: {} }
  session.append('tool/ptc-dispatch-start', audit)
  session.append('tool/ptc-dispatch', { ...audit, isError: false, content: [] })
  const same = pressure(agent)
  assert.equal(same.logRevision, session.seq)
  assert.equal(same.measurement.totalTokens, ctx.tokenMeter.measure(session).totalTokens)
  assert.deepEqual([...same.replaced], [old])
  assert.equal(same.measurement.nodes.find(node => node.seq === old), sample.measurement.nodes.find(node => node.seq === old),
    'the native meter deep-clones every priced node on every measure; do not remeasure for audit-only children')
  session.append('user/message', user('new user input'), { surfaceOp: 'append' })
  assert.ok(pressure(agent).measurement.totalTokens > same.measurement.totalTokens)
  session.append('request/header', { header: { config: { ...route, maxTokens: 500 } }, reason: 'change' })
  assert.equal(pressure(agent).answerTokens, 500)
})

test('never credit a live snapshot omitted from the same-revision measurement', async t => {
  const ctx = new sdk.Context()
  t.after(() => ctx.fiber.dispose())
  const session = await mountTestSession(ctx, createTestSessionStore(ctx), 'partial', { cwd: '/fixture' })
  session.append('request/header', { header: { config: route }, reason: 'initial' })
  session.append('request/context', { ...route, contextWindow: 128000 })
  const snapshot = { kind: 'workflows-skill-use', form: 'snapshot', revision: 1 }
  session.append('user/message', user('superseded', snapshot), { surfaceOp: 'append' })
  ctx.provide('tokenMeter', { measure: () => ({ logRevision: session.seq, totalTokens: 800, nodes: [] }),
    estimateMessage: () => 100 })
  const pressure = mountUsePressure(ctx, [])
  const p = pressure({ session, model: { current: () => route } })
  assert.equal(p.replaced?.size ?? 0, 0)
})

test('a resumed loop starts with current output options, not a cap from an earlier process', installed, async t => {
  const { agent, ctx, session, pressure } = await fixture(t)
  agent.options.maxTokens = 12000
  await prepare(ctx, agent, pressure, route, [])
  assert.equal(pressure(agent, []).answerTokens, 12000)
})

test('the default large-window trigger rounds down without shrinking the independent answer reserve', installed, async t => {
  const { ctx, pressure, agent, session } = await fixture(t)
  await ctx.plugin(sdk.LlmRuntime)
  await ctx.plugin((await loadSDK('@deepseek-ai/dsh-compaction-basic')).BasicCompactionEngine)
  await ctx.fiber.await()
  session.append('request/header', { header: { config: { ...route, maxTokens: 256_000 } }, reason: 'change' })
  session.append('request/context', { ...route, contextWindow: 1_048_576 })
  const sample = pressure(agent)
  assert.equal(sample.compressionTokens, 943_718)
  assert.equal(sample.answerTokens, 256_000)
  const { projectUses } = await import('../src/workflows/use-budget.ts')
  const { budget } = projectUses({ revision: 0, workspace: '', changes: [] }, new Map(), 0, sample)
  assert.equal(budget.limitTokens, 738_099)
})

test('a route rejected by native pressure validation reports no compaction threshold', installed, async t => {
  const { ctx, pressure, agent, session } = await fixture(t)
  await ctx.plugin(sdk.LlmRuntime)
  ctx.llm.registerAdapter(['local'], new class extends sdk.LlmAdapter {
    async resolveModel(provider, id) { return { provider, id, name: id, context: { contextWindow: 128_000 } } }
  }())
  await ctx.plugin((await loadSDK('@deepseek-ai/dsh-compaction-basic')).BasicCompactionEngine, {
    retainTokens: 1024,
    modelPolicies: [
      { ...route, model: 'no-room', headroomTokens: 128_000 },
      { ...route, model: 'too-tight', headroomTokens: 21_845 },
      { ...route, model: 'just-enough', headroomTokens: 21_846 },
      { ...route, model: 'separate', headroomTokens: 21_845, summarizationProvider: 'local', summarizationModel: 'summary' },
      { ...route, model: 'ratio-tail', retainTail: true, retainRatio: 0.1 },
      { ...route, model: 'full-tail', retainTail: true, retainTokens: 95_232 },
      { ...route, model: 'fixed-tail', retainTail: true },
    ],
  })
  await ctx.fiber.await()
  const sample = model => {
    session.append('request/header', { header: { config: { ...route, model, maxTokens: 128_000 } }, reason: 'change' })
    session.append('request/context', { ...route, model, contextWindow: 128_000 })
    agent.model.current = () => ({ ...route, model })
    return pressure(agent)
  }
  for (const [model, reason] of [
    ['no-room', /no pressure budget/], ['too-tight', /minSummaryTokens/],
    ['ratio-tail', /no message budget/], ['full-tail', /retainTokens/],
  ]) {
    const p = sample(model)
    await assert.rejects(ctx.compaction.compactIfNeeded(agent, 'pressure', signal()), reason)
    assert.equal(p.compressionTokens, undefined)
    assert.equal(p.windowTokens, 128_000)
  }
  for (const [model, trigger] of [['just-enough', 106_154], ['separate', 106_155], ['fixed-tail', 95_232]]) {
    assert.equal(sample(model).compressionTokens, trigger)
    assert.equal(await ctx.compaction.compactIfNeeded(agent, 'pressure', signal()), null)
  }
})

test('Web prices on the Host but uses the active Agent preset’s automatic compaction limit', installed, async t => {
  const { ctx: host, agent, session, pressure } = await fixture(t)
  const { ctx: preset } = await fixture(t)
  await preset.plugin(sdk.LlmRuntime)
  await preset.plugin((await loadSDK('@deepseek-ai/dsh-compaction-basic')).BasicCompactionEngine)
  await preset.fiber.await()
  agent.ctx = host
  host.provide('agentPresets', { serviceFor: (scope, key) => scope === agent ? preset.get(key) : undefined })
  assert.equal(host.get('compaction'), undefined)
  assert.equal(agent.ctx.get('compaction'), undefined)
  const config = host.agentPresets.serviceFor(agent, 'compaction').config
  assert.equal(config.headroomTokens, 32_768)
  assert.equal(config.thresholdRatio, 0.9)
  session.append('request/header', { header: { config: route }, reason: 'change' })
  session.append('request/context', { ...route, contextWindow: 110000 })
  const p = pressure(agent)
  assert.equal(p.compressionTokens, 77_232)
  const price = p.estimate('x'.repeat(320_000))
  assert.ok(price > p.compressionTokens && price < p.windowTokens)
})

test('only the proposed recoverable batch may yield; current and gap messages pay their complete envelopes', installed, async t => {
  const { agent, ctx, pressure } = await fixture(t)
  const stop = user('Stop now.')
  const instruments = user('replaceable instrument')
  const item = user('current original')
  const gap = user('Use workflows_inbox list.')
  const p = pressure(agent, [stop, instruments], { current: [item], optional: [instruments, user('unknown')], gap })
  assert.equal(p.optionalTokens, ctx.tokenMeter.estimateMessage(instruments))
  assert.deepEqual(p.currentTokens, [ctx.tokenMeter.estimateMessage(item)])
  assert.equal(p.gapTokens, ctx.tokenMeter.estimateMessage(gap))
  assert.equal(p.pendingTokens - p.optionalTokens, ctx.tokenMeter.estimateMessage(stop))
})

test('an interrupted meter preserves only exact retained blocks on the same route, never room for another', installed, async t => {
  const { agent, session, ctx, pressure } = await fixture(t)
  const { projectUses } = await import('../src/workflows/use-budget.ts')
  const { parseUseDocument } = await import('../src/workflows/use-storage.ts')
  const origin = { kind: 'workflow', source: 'a'.repeat(64), version: 'b'.repeat(64) }
  const row = parseUseDocument({ schemaVersion: 2, legacyRevision: 0, revision: 1, workspace: 'W', changes: [
    { action: 'select', operationId: 'first', use: { ...origin, skill: 'review', reason: 'check', useId: 'only' } },
  ] })
  const methods = new Map([['review', { ...origin, resources: '', content: 'review body' }]])
  const plan = () => projectUses(row, methods, 0, pressure(agent, []))
  const body = plan().blocks[0]
  session.append('user/message', user(body.text, { kind: 'workflows-skill-use', form: 'method', formatVersion: 1, methodKey: body.key }), { surfaceOp: 'append' })
  ctx.tokenMeter.measure = () => { throw new Error('uncertain') }
  const retained = plan()
  assert.equal(retained.budget.mode, 'unknown')
  assert.deepEqual(retained.blocks, [body])
  agent.model.current = () => ({ ...route, model: 'different' })
  assert.deepEqual(plan().blocks, [])
})
