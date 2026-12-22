import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mountRecovery, recoveryObservation } from '../lib/workflows/recovery.js'

// Feed the same committed event payloads as rc.4, not predictions from a dry run.
function journey({ growth = 50, count = 16, initial = 5000, misses = growth } = {}) {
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
  for (let i = 0; i < count; i++) send()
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
  const decision = plan({ candidates: [candidates[1]] })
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
  for (let i = 0; i < 16; i++) send()
  assert.equal(soon(8).prune, true)
  assert.equal(soon(8).steps, 2)
  assert.equal(plan({ candidates, remaining: 8, pressure: { ...pressure(), errorTokens: 0,
    compressionTokens: pressure().measurement.totalTokens + 100 }, refetchTokens: 10000 }).prune, false)
})
