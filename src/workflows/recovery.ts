import type { Context } from '@deepseek-ai/cordis'
import type { Session } from '@deepseek-ai/dsh-session'
import type { UsePressure } from './use-budget.js'

export interface RecoveryDecision {
  prune: boolean
  reason: 'compression' | 'unknown' | 'cooldown' | 'debt' | 'cost' | 'profitable' | 'none'
  saved: number
  steps: number
  risk: number | null
  debt: number
}
interface Change { seq: number; tokens: number; replacementTokens?: number }
interface Input {
  pressure: UsePressure
  recovery?: { mode: 'smart' | 'compression'; preference: 'cache' | 'balanced' | 'space' } | undefined
  candidates: readonly Change[]
  forced?: readonly Change[]
  remaining?: number
  ratio?: number
  refetchTokens?: number
  refetched?: boolean
}
const observations = new WeakMap<object, RecoveryDecision>()
export const recoveryObservation = (session: object) => observations.get(session)

// rc.4 exposes disjoint cache reads/misses, not monetary rates. Stress the
// research range (2–20×) at its high end; this is a scenario, not a bill.
const stressRatio = 20
const limits = { cache: [12, 3], balanced: [8, 2], space: [4, 1.5] } as const
interface Cycle {
  suffix?: { generation: number; key: string; length: number; total: number; suffix: number }
  route: string
  stable: number
  previous: number
  through: number
  growth: number[]
  losses: { fraction: number; rewritten: boolean; size: number }[]
  debt: number
  credit: number
  expires: number
  changed: boolean
}
const count = (n: unknown): n is number => Number.isSafeInteger(n) && Number(n) >= 0
function routeOf(session: Session) {
  const c = session.requestContext?.()
  return c?.provider && c.model && c.contextWindow ? JSON.stringify([c.provider, c.model, c.contextWindow]) : undefined
}
// Reuse a price only for the same candidate set and immutable surface
// generation, when the measured total agrees with the appended delta.
function quote(input: Input, cycle: Cycle, generation: number | undefined) {
  const { candidates, forced = [], ratio = stressRatio, refetchTokens = 0 } = input
  if (!Number.isFinite(ratio) || ratio < 1 || !count(refetchTokens)) return
  const changes = new Map<number, { change: Change; mandatory: boolean }>()
  let removed = 0, added = 0
  for (const list of [candidates, forced]) {
    for (const change of list) {
      const { seq, tokens, replacementTokens = 0 } = change
      if (!count(seq) || seq >= cycle.through || !count(tokens) || !tokens || changes.has(seq)
        || !count(replacementTokens)) return
      changes.set(seq, { change, mandatory: list === forced })
      if (list === candidates) { removed += tokens; added += replacementTokens }
    }
  }
  if (removed <= added) return
  const { nodes, surfaceTokens } = input.pressure.measurement!
  const key = JSON.stringify([...changes.values()].map(({ change, mandatory }) => [change.seq, change.tokens, mandatory]))
  const prior = cycle.suffix
  delete cycle.suffix
  let suffix: number | undefined
  // Exclude new input that was not yet in the last witnessed request.
  let length = nodes.length, total = surfaceTokens
  while (length && nodes[length - 1]!.seq >= cycle.through) {
    const node = nodes[--length]!
    if (total !== undefined) total -= node.tokens
  }
  if (prior && prior.generation === generation && prior.key === key && prior.length <= length && count(total)) {
    let delta = 0
    for (let i = prior.length; i < length; i++) delta += nodes[i]!.tokens
    // Mandatory and optional edits share the same newly appended suffix.
    if (count(delta) && prior.total + delta === total) suffix = prior.suffix + (forced.length ? 0 : delta)
  }
  if (suffix === undefined) {
    let retained = 0, affected = 0, mandatory = 0
    // Replacements are positional, not ordered by log sequence.
    for (let i = length - 1; changes.size && i >= 0; i--) {
      const { seq, tokens } = nodes[i]!
      if (seq >= cycle.through || !count(tokens)) return
      const row = changes.get(seq)
      if (!row) { retained += tokens; continue }
      if (row.change.tokens > tokens) return
      retained += tokens - row.change.tokens
      if (row.mandatory) mandatory = retained
      else affected = retained
      changes.delete(seq)
    }
    if (changes.size || !count(retained)) return
    suffix = Math.max(0, affected - mandatory)
  }
  if (count(generation) && count(total)) cycle.suffix = { generation, key, length, total, suffix }
  // Never assume a provider stops falling back at the edit boundary.
  // Scale the worst recent rollback to the current context, even after a forced edit.
  // Append hits alone say nothing about a first rewrite. Without comparable
  // edits, stress a miss of the complete previously reusable input instead.
  const comparable = cycle.losses.filter(row => row.rewritten && row.size >= cycle.previous / 2 && row.size <= cycle.previous * 2)
  const fallback = comparable.length < 3 ? Math.max(0, cycle.previous - removed)
    : Math.ceil(Math.max(0, ...cycle.losses.map(row => row.fraction)) * cycle.previous)
  const risk = Math.ceil((ratio - 1) * (Math.max(suffix, fallback) + added) + ratio * refetchTokens)
  if (count(risk)) return { saved: removed - added, risk }
}

type Usage = { inputTokens: number; cacheReadTokens?: number; cacheWriteTokens?: number }
function priced(u?: Usage): u is Usage & { cacheReadTokens: number } {
  return !!u && count(u.inputTokens) && count(u.cacheReadTokens) && (u.cacheWriteTokens ?? 0) === 0
}

// Summary events are contributed by the optional basic compactor. A summary
// without its adjacent replacement and successful close is not a cost sample.
interface Summary {
  route: string; id: unknown; seq: number; start: number; end: number
  stage: 'summary' | 'replaced' | 'closed'
  hits: number; misses: number
}
function summaryHistory() {
  const pending = new WeakMap<Session, Summary>()
  const costs = new WeakMap<Session, { route: string; hits: number; misses: number; resumed: number }>()
  function observe(session: Session, event: { seq: number; type: string; data: unknown; surfaceOp?: unknown }) {
    const sample = pending.get(session)
    if (event.type === 'compaction/summary') {
      pending.delete(session)
      costs.delete(session)
      const d = event.data as { provider: string; model: string; usage?: Usage; compactionId: unknown;
        shadowedRange?: { start: number; end: number } }
      const route = routeOf(session)
      const current = session.requestContext?.()
      if (route && d.provider === current?.provider && d.model === current?.model && priced(d.usage) && d.shadowedRange)
        pending.set(session, { route, id: d.compactionId, seq: event.seq, stage: 'summary',
          start: d.shadowedRange.start, end: d.shadowedRange.end, hits: d.usage.cacheReadTokens, misses: d.usage.inputTokens })
    } else if (sample?.stage === 'summary') {
      const op = event.surfaceOp as { op?: string; startSeq?: number; endSeq?: number } | undefined
      if (event.seq === sample.seq + 1 && event.type === 'user/message' && op?.op === 'replace'
        && op.startSeq === sample.start && op.endSeq === sample.end) sample.stage = 'replaced'
      else pending.delete(session)
    } else if (sample?.stage === 'replaced' && event.type === 'compaction/end') {
      const d = event.data as { compactionId: unknown; error?: string }
      if (sample.id === d.compactionId && d.error === undefined) sample.stage = 'closed'
      else pending.delete(session)
    } else if (sample && event.type === 'assistant/message') {
      pending.delete(session)
      const { usage, interrupted } = event.data as { usage?: Usage; interrupted?: boolean }
      if (sample.stage === 'closed' && sample.route === routeOf(session) && !interrupted && priced(usage)) {
        costs.set(session, { route: sample.route, hits: sample.hits, misses: sample.misses,
          resumed: usage.inputTokens + usage.cacheReadTokens })
      }
    }
  }
  return { observe, costs }
}

export function mountRecovery(ctx: Context, disposers: (() => unknown)[]) {
  const summaries = summaryHistory()
  const cycles = new WeakMap<Session, Cycle>()
  type Proposal = { cycle?: Cycle; decision: RecoveryDecision; ratio: number; forced: boolean; refetched: boolean }
  const pending = new WeakMap<Session, Proposal>()
  const proposals = new WeakMap<Session, Proposal>()
  function reset(session: Session) {
    proposals.delete(session)
    observations.delete(session)
    cycles.delete(session)
    pending.delete(session)
  }
  disposers.push(ctx.on('session/event', (session, event) => {
    summaries.observe(session, event)
    const current = cycles.get(session)
    if (current && (event.surfaceOp && event.surfaceOp !== 'append' || event.type === 'assistant/attempt')) {
      current.changed = true
      current.stable = 0
    }
    if (event.type === 'turn/end') {
      proposals.delete(session)
      cycles.delete(session)
      pending.delete(session)
      return
    }
    if (event.type !== 'assistant/message') return
    const request = pending.get(session)
    const u = event.data.usage
    proposals.delete(session)
    if (!request || event.data.interrupted) return reset(session)
    if (!request.cycle || request.cycle.route !== routeOf(session) || !priced(u)) {
      reset(session)
      observations.set(session, Object.freeze({ ...request.decision, reason: 'unknown' }))
      return
    }
    pending.delete(session)
    const { cycle, decision } = request
    const total = u.inputTokens + u.cacheReadTokens
    if (!count(total) || !total) return reset(session)
    const delta = total - cycle.previous
    const lost = Math.max(0, cycle.previous - (decision.prune ? decision.saved : 0) - u.cacheReadTokens)
    const changed = cycle.changed || request.forced || decision.prune || delta < 0
    cycle.changed = false
    if (cycle.previous) {
      cycle.losses.push({ fraction: lost / cycle.previous, rewritten: changed, size: cycle.previous })
      if (cycle.losses.length > 32) cycle.losses.shift()
    }
    if (decision.prune) {
      cycle.debt = Math.max(decision.risk!, Math.ceil(lost * (request.ratio - 1)))
      cycle.credit = decision.saved
      cycle.expires = decision.steps
    } else if (request.refetched || changed || cycle.expires <= 0) {
      cycle.credit = 0 // no future credit without continued evidence
    } else if (cycle.credit) {
      cycle.debt = Math.max(0, cycle.debt - Math.min(cycle.credit, u.cacheReadTokens))
      cycle.expires--
    }
    const stable = !changed && lost <= cycle.previous / 10
    if (stable && cycle.previous && delta > 0) {
      cycle.growth.push(delta)
      if (cycle.growth.length > 24) cycle.growth.shift()
    }
    cycle.stable = stable ? cycle.stable + 1 : 0
    cycle.previous = total
    cycles.set(session, cycle)
    observations.set(session, Object.freeze({ ...decision, debt: cycle.debt }))
  }))
  function plan(session: Session, input: Input): RecoveryDecision {
    const route = routeOf(session)
    const prior = cycles.get(session)
    const cycle = route && route === prior?.route ? prior : undefined
    const decision: RecoveryDecision = { prune: false, reason: 'unknown', saved: 0, steps: 0, risk: null, debt: 0 }
    const { pressure: p, candidates } = input
    const [cooldown, margin] = limits[input.recovery?.preference ?? 'balanced']
    const m = p.measurement
    const proposal: Proposal = { decision, ratio: input.ratio ?? stressRatio, forced: !!input.forced?.length,
      refetched: input.refetched === true }
    proposals.set(session, proposal)
    if (!route || !m || !p.sameRoute || m.logRevision !== p.logRevision || p.logRevision !== session.seq
      || !count(m.totalTokens) || !count(p.compressionTokens) || !count(p.pendingTokens)
      || !count(p.windowTokens) || p.windowTokens !== session.requestContext()?.contextWindow) return Object.freeze(decision)
    proposal.cycle = cycle ?? { route, previous: 0, stable: 0, through: 0, growth: [],
      losses: [], debt: 0, credit: 0, expires: 0, changed: false }
    decision.debt = cycle?.debt ?? 0
    if (!candidates.length) decision.reason = 'none'
    else if (input.recovery?.mode === 'compression') decision.reason = 'compression'
    else if (input.remaining === 0) decision.reason = 'cost'
    else if (decision.debt) decision.reason = 'debt'
    else if (cycle && cycle.stable < cooldown) decision.reason = 'cooldown'
    else if (cycle && cycle.growth.length >= 3 && !input.refetched) {
      const error = p.errorTokens ?? Math.ceil(p.windowTokens * 0.05)
      if (!count(error) || !count(input.remaining ?? 0) || p.compressionTokens > p.windowTokens) return Object.freeze(decision)
      const rates = [...cycle.growth].sort((a, b) => a - b)
      const rate = Math.max(rates[Math.ceil(rates.length * .75) - 1]!, ...cycle.growth.slice(-3))
      // Use the host trigger as-is, without subtracting the admission budget’s
      // output reserve. Never project beyond one stable run or the current phase.
      const room = p.compressionTokens - m.totalTokens - p.pendingTokens - error
      const horizon = Math.min(input.remaining ?? cycle.stable, 32)
      decision.steps = Math.max(0, Math.min(Math.floor(room / rate), horizon))
      const price = quote(input, cycle, session.surface?.contentGeneration)
      if (!price) return Object.freeze(decision)
      decision.saved = price.saved
      decision.risk = price.risk
      let savings = decision.steps * decision.saved
      if (decision.steps < horizon) {
        // Same end point: if both paths compact, do not price a delay as
        // prevention. Otherwise compare observed summary + restart against
        // continuing with the larger context. Ignore output and recovery fees
        // on the keep path and charge the restart only its observed hit floor.
        const history = summaries.costs.get(session)
        const avoids = room > 0 && room + price.saved > horizon * rate
        if (avoids && history?.route === route) {
          const summary = history.hits + history.misses * (input.ratio ?? stressRatio)
          const continued = m.totalTokens + p.pendingTokens + horizon * rate - price.saved
          savings += summary + history.resumed - (horizon - decision.steps) * continued
        } else savings = 0
      }
      decision.prune = Number.isSafeInteger(savings) && savings > decision.risk * margin
      decision.reason = decision.prune ? 'profitable' : 'cost'
    }
    return Object.freeze(decision)
  }
  function witness(session: Session, decision: RecoveryDecision) {
    const request = proposals.get(session)
    if (request?.decision !== decision) return
    proposals.delete(session)
    if (request.cycle) request.cycle.through = session.seq
    pending.set(session, request)
  }
  return { plan, witness, reset }
}
