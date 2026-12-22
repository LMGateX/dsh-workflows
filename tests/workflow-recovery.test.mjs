import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadSDK, sdk } from './fixtures/runtime-host.mjs'
import { createTestSessionStore, mountTestSession } from './fixtures/session-sdk.mjs'

const { mountRecovery, recoveryObservation } = await import('../src/workflows/recovery.ts')

// Feed the same committed event payloads as rc.4, not predictions from a dry run.
function journey({ growth = 50, count = 16, initial = 5000, misses = growth, rewrites = 3 } = {}) {
  let emit
  const ledger = mountRecovery({ on(name, cb) { assert.equal(name, 'session/event'); emit = cb } }, [])
  const route = { provider: 'private', model: 'secret', contextWindow: 100000 }
  const session = { seq: 5, requestContext: () => route }
  const nodes = [{ seq: 1, tokens: initial - 4200 }, { seq: 2, tokens: 2000 },
    { seq: 3, tokens: 200 }, { seq: 4, tokens: 2000 }]
  const pressure = () => ({ logRevision: session.seq, measurement: { logRevision: session.seq,
    nodes: [...nodes], totalTokens: nodes.reduce((n, row) => n + row.tokens, 0) },
    sameRoute: true, windowTokens: 100000, compressionTokens: 90000, pendingTokens: 0 })
  const plan = (options = {}) => ledger.plan(session, { pressure: pressure(), candidates: [], ...options })
  function send(decision = plan(), missed = misses) {
    ledger.witness(session, decision)
    const usage = { inputTokens: missed, cacheReadTokens: pressure().measurement.totalTokens - missed, outputTokens: 10 }
    emit(session, { type: 'assistant/message', data: { usage, turn: 1, step: session.seq } })
    nodes.push({ seq: session.seq++, tokens: growth })
  }
  for (let i = 0; i < count; i++) {
    if (i > 0 && i <= rewrites) emit(session, { type: 'user/message', surfaceOp: { op: 'replace', startSeq: 1, endSeq: 1 } })
    send()
  }
  return { session, route, pressure, plan, send, nodes, ledger, emit }
}
const candidates = [{ seq: 2, tokens: 2000 }, { seq: 4, tokens: 2000 }]
const batch = { candidates, remaining: 32, ratio: 2 }

test('only a measured, witnessed route permits profitable cleanup; preview cannot claim delivery', () => {
  const { plan, session, send } = journey({ count: 0 })
  for (let i = 0; i < 20; i++) assert.equal(plan(batch).prune, false)
  for (let i = 0; i < 16; i++) send()
  const decision = plan(batch)
  assert.equal(decision.prune, true)
  assert.equal(decision.saved, 4000)
  assert.equal(recoveryObservation(session).prune, false)
  send(decision)
  assert.equal(recoveryObservation(session).prune, true)
  assert.doesNotMatch(JSON.stringify(recoveryObservation(session)), /private|secret/)
})
test('unions old suffixes only, subtracting hard withdrawal and charging new references once', () => {
  const { plan, pressure } = journey()
  // Previous request ends at 5750. 750 is retained after seq 4; this step’s 50 is new.
  const late = { ...batch, candidates: [candidates[1]] }
  const early = { ...batch, candidates: [candidates[0]] }
  assert.equal(plan(early).risk - plan(late).risk, 2200)
  assert.equal(plan(batch).risk, plan(late).risk + 200)
  assert.equal(plan({ ...early, forced: [candidates[1]] }).risk, 200)
  const reference = plan({ ...late, candidates: [{ ...candidates[1], replacementTokens: 100 }], ratio: 5 })
  assert.equal(reference.saved, 1900)
  assert.equal(reference.risk, (750 + 100) * 4)
  assert.equal(plan({ ...batch, candidates: [candidates[0], candidates[0]] }).prune, false)
  assert.equal(plan({ ...batch, candidates: [{ seq: 2, tokens: 3000 }] }).prune, false)
  assert.equal(plan({ ...batch, pressure: { ...pressure(), pendingTokens: NaN } }).prune, false)
})
test('a cold rewrite incurs shared debt; stable usage pays it once and a refetch ends the saving', () => {
  const { plan, send, nodes, session, ledger } = journey()
  const decision = plan({ candidates: [candidates[1]], remaining: 16 })
  assert.equal(decision.prune, true)
  nodes.splice(3, 1)
  send(decision, 3600)
  const next = { ...batch, candidates: [candidates[0]] }
  assert.equal(plan(next).reason, 'debt')
  const debt = plan(next).debt
  assert.ok(debt > decision.risk)
  for (let i = 0; i < 10; i++) assert.equal(plan(next).debt, debt)
  send()
  assert.equal(plan(next).debt, debt - 2000)
  send(plan({ refetched: true }))
  send()
  assert.ok(plan(next).debt >= debt - 2000)
  ledger.reset(session)
  assert.equal(plan(next).prune, false)
  assert.equal(recoveryObservation(session), undefined)
})
test('stress-priced smart defaults actually prune, preferences order cooldown and cost, compression never opts in', () => {
  const { plan, route, pressure, emit, session } = journey()
  const option = preference => ({ candidates, recovery: { mode: 'smart', preference } })
  assert.equal(plan({ candidates }).prune, true)
  assert.deepEqual(['space','balanced','cache'].map(p => plan({ ...option(p), remaining: 8 }).prune), [true, false, false])
  assert.equal(plan({ candidates, recovery: { mode: 'compression', preference: 'space' } }).reason, 'compression')
  assert.equal(plan({ ...batch, remaining: 0 }).prune, false)
  assert.equal(plan({ ...batch, refetchTokens: 50000 }).prune, false)
  assert.equal(plan({ ...batch, pressure: { ...pressure(), compressionTokens: 10850, answerTokens: 99999 } }).steps, 1)
  assert.equal(plan({ ...batch, pressure: { ...pressure(), compressionTokens: 10850, pendingTokens: 50 } }).steps, 0)
  route.model = 'new'
  assert.equal(plan(batch).prune, false)
  route.model = 'secret'
  emit(session, { type: 'tool/result', surfaceOp: { op: 'replace' } })
  assert.equal(plan(batch).reason, 'cooldown')
  const fast = journey({ growth: 2000 })
  assert.equal(fast.plan({ candidates }).prune, false)
})
test('near pressure both paths wait unless an observed same-route summary and cold restart can be avoided', () => {
  const { plan, send, pressure, emit, session, route, ledger } = journey()
  const soon = remaining => plan({ candidates, remaining, pressure: { ...pressure(), errorTokens: 0,
    compressionTokens: pressure().measurement.totalTokens + 100 } })
  assert.equal(soon(8).prune, false)
  const summary = { type: 'compaction/summary', seq: session.seq++, data: { ...route, compactionId: 8,
    shadowedRange: { start: 1, end: 2 }, usage: { inputTokens: 4000, cacheReadTokens: 1000 } } }
  emit(session, summary)
  emit(session, { type: 'user/message', seq: session.seq++, surfaceOp: { op: 'replace', startSeq: 1, endSeq: 2 } })
  emit(session, { type: 'compaction/end', data: { compactionId: 8 } })
  ledger.reset(session)
  for (let i = 0; i < 16; i++) {
    if (i > 0 && i <= 3) emit(session, { type: 'user/message', surfaceOp: { op: 'replace', startSeq: 1, endSeq: 1 } })
    send()
  }
  assert.equal(soon(8).prune, true)
  assert.equal(soon(8).steps, 2)
  assert.equal(plan({ candidates, remaining: 8, pressure: { ...pressure(), errorTokens: 0,
    compressionTokens: pressure().measurement.totalTokens + 100 }, refetchTokens: 10000 }).prune, false)
})
test('incomplete usage is observable as unknown; old proposed edits cannot cross a reset', () => {
  const { plan, send, session, ledger, emit } = journey()
  const stale = plan(batch)
  ledger.witness(session, plan())
  emit(session, { type: 'assistant/message', data: { usage: { inputTokens: 42 } } })
  assert.equal(recoveryObservation(session)?.reason, 'unknown')
  assert.equal(plan(batch).prune, false)
  ledger.reset(session)
  send(stale)
  assert.notEqual(recoveryObservation(session)?.prune, true)
  assert.equal(plan(batch).prune, false)
})
test('native session events and metered historical inputs activate balanced recovery without a price override', {
  skip: !process.env.DSH_CONTROLS_HOST_ROOT && 'requires installed DSH meter',
}, async t => {
  const ctx = new sdk.Context()
  t.after(() => ctx.fiber.dispose())
  const store = createTestSessionStore(ctx)
  await ctx.plugin(sdk.SessionProjectionRegistry)
  await ctx.plugin(sdk.LlmRuntime)
  await ctx.plugin((await loadSDK('@deepseek-ai/dsh-token-meter')).TokenMeter)
  await ctx.plugin((await loadSDK('@deepseek-ai/dsh-compaction-basic')).BasicCompactionEngine)
  await ctx.fiber.await()
  const session = await mountTestSession(ctx, store, 'recovery', { cwd: process.env.TMPDIR })
  const route = { provider: 'local', model: 'wide' }
  session.append('request/header', { header: { config: route }, reason: 'initial' })
  session.append('request/context', { ...route, contextWindow: 128000 })
  const agent = { session, model: { current: () => route }, options: {} }
  const { mountUsePressure } = await import('../src/workflows/use-pressure.ts')
  const ledger = mountRecovery(ctx, [])
  const measure = mountUsePressure(ctx, [])
  const source = { kind: 'workflows-skill-use', form: 'snapshot', revision: 1 }
  const { seq } = session.append('user/message', sdk.createUserMessage({ source,
    content: [{ type: 'text', text: 'body'.repeat(6000) }] }), { surfaceOp: 'append' })
  const plan = () => {
    const pressure = measure(agent)
    assert.ok(pressure.compressionTokens, "native compaction service supplies T")
    const tokens = pressure.measurement.nodes.find(n => n.seq === seq).tokens
    return ledger.plan(session, { pressure, candidates: [{ seq, tokens }] })
  }
  for (let step = 1; step <= 8; step++) {
    const pos = { step, turn: 1 }
    session.append('step/start', pos)
    const decision = plan()
    assert.equal(decision.prune, false)
    ledger.witness(session, decision)
    const usage = { inputTokens: 20, cacheReadTokens: 6000 + step * 20, outputTokens: 10 }
    const block = { type: 'text', text: 'Ok' }
    const stream = new sdk.AssistantStreamAccumulator()
    stream.push({ time: 1, chunk: { type: 'block-end', index: 0, block } })
    stream.push({ time: 2, chunk: { type: 'usage', usage } })
    stream.push({ time: 3, chunk: { type: 'finish', reason: { kind: 'stop' } } })
    session.append('assistant/message', { ...pos, usage, stream: stream.snapshot(),
      message: sdk.createAssistantMessage({ source: route, content: [block] }) }, { surfaceOp: 'append' })
    session.append('step/end', pos)
  }
  assert.equal(plan().prune, true)
  session.append('turn/end', { turn: 1, reason: 'completed' })
  assert.equal(plan().prune, false)
})
test('an unmetered witnessed candidate reports fallback without recycling prior estimates', () => {
  const { plan, send, session } = journey()
  const unavailable = plan({ candidates, pressure: {} })
  assert.equal(unavailable.prune, false)
  send(unavailable)
  assert.equal(recoveryObservation(session)?.reason, 'unknown')
  assert.equal(plan(batch).prune, false)
})
test('append-only samples cannot put a small upper bound on the first rewrite of a large prefix', () => {
  const { plan } = journey({ initial: 70000, rewrites: 0 })
  const decision = plan({ candidates: [candidates[1]] })
  assert.equal(decision.prune, false)
  assert.ok(decision.risk >= 68000 * 19)
})
test('late pricing revisits only appended positions for an uneconomic early candidate', () => {
  const { session, nodes, pressure, plan, send } = journey({ growth: 2 })
  session.surface = { contentGeneration: 1 }
  for (let i = 0; i < 2048; i++) nodes.push({ seq: session.seq++, tokens: 3 })
  send()
  let reads = 0
  function price(remaining = 10) {
    const sample = pressure()
    sample.measurement.surfaceTokens = sample.measurement.totalTokens
    sample.measurement.nodes = new Proxy(sample.measurement.nodes, {
      get(target, key) {
        if (typeof key === 'string' && /^[0-9]+$/.test(key)) reads++
        return target[key]
      },
    })
    return plan({ pressure: sample, candidates: [{ seq: 1, tokens: 800 }], remaining })
  }
  const first = price()
  assert.equal(first.prune, false)
  assert.ok(first.risk > 0)
  reads = 0
  for (let i = 1; i <= 5; i++) {
    send(price())
    const next = price()
    assert.equal(next.risk, first.risk + 2 * 19 * i)
    assert.equal(next.prune, false)
  }
  assert.ok(reads < 100, `reread ${reads} positions for five new nodes`)
  // An older node may be repriced without a new chat message.
  nodes[2].tokens += 7
  assert.equal(price().risk, first.risk + 17 * 19)
  session.surface.contentGeneration++
  nodes[2].tokens += 93
  assert.equal(price().risk, first.risk + 110 * 19)
  reads = 0
  assert.equal(price(0).reason, 'cost')
  assert.equal(reads, 0)
})
