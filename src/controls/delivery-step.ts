import type { Agent } from '@deepseek-ai/dsh-agent'
import { isDeepStrictEqual } from 'node:util'
import type { RequestMessage } from '@deepseek-ai/dsh-llm'
import type { Session, UserMessage } from '@deepseek-ai/dsh-session'
import type { mountRoles } from '../workflows/role.js'
import type { DeliveryProposal } from './delivery-service.js'
import { applyDeliverySurface, clearDeliverySurface, deliverySurfaceWitness, hasDeliverySurface, planDeliverySurface, type DeliverySurfacePlan } from './delivery-surface.js'

interface Position { agent: Agent; signal: AbortSignal; turn: number; step: number }
type Roles = ReturnType<typeof mountRoles>
/** Explicit allowlist: no source ids, paths, content, usage reasons or provider metadata. */
export function deliveryMetrics(proof: ReturnType<Roles['delivery']>) {
  const p = proof?.actual
  const price = p?.mode === 'metered' ? { measuredTokens: p.measuredTokens, replacedTokens: p.replacedTokens,
    candidateTokens: p.candidateTokens, pendingTokens: p.pendingTokens, totalTokens: p.totalTokens, limitTokens: p.limitTokens,
    answerTokens: p.answerTokens, toolTokens: p.toolTokens, errorTokens: p.errorTokens, windowTokens: p.windowTokens,
    compressionTokens: p.compressionTokens ?? null } : null
  return { price, uses: proof?.uses.length ?? null, unwitnessed: proof ? proof.uses.length - proof.provided.length : null,
    omitted: proof?.omitted?.length ?? null }
}

interface Witness extends Position {
  session: Session
  retry: boolean
  shed: boolean
  reason?: string
  originals?: DeliveryProposal['current']
  reminder?: { message: UserMessage; seen(): Promise<void> }
}

/** No message is queued by this component. The plan is applied only after a real
 * step/start or the native loop’s explicit decision to retry that exact step. */
export function deliverySteps(roles: Roles,
  offer: (position: Position, hints: boolean) => Promise<DeliveryProposal | undefined>,
  optional: (message: UserMessage) => boolean,
  warn: () => void, roleEvents: boolean, report: (value: unknown) => void) {
  const previous = new WeakMap<Agent, string>()
  const active = new WeakMap<Agent, Witness>()
  async function prepare(position: Position, messages: UserMessage[], claimed: UserMessage[], retry = false) {
    const { agent, signal, turn, step } = position
    const { session } = agent
    active.delete(agent)
    let plan: DeliverySurfacePlan | undefined, proposal: DeliveryProposal | undefined
    try {
      // Only direct native returns make a step eligible for an unsolicited L1 fact.
      // User input and unrelated steps may still need explicitly selected originals.
      const hints = !retry && claimed.some(m => m.source.kind === 'agent-message' || m.source.kind === 'subagent-settled')
        && !messages.some(m => m.source.kind === 'user')
      proposal = await offer(position, hints)
      if (proposal || hasDeliverySurface(session)) {
        plan = await planDeliverySurface(session, proposal?.current ?? [], proposal?.reminder?.text ?? undefined, proposal?.missing)
      }
    } catch {
      signal.throwIfAborted(); warn()
      proposal = undefined
      if (hasDeliverySurface(session)) {
        // Prime positions even on a failed cold read: withdrawal needs no grant.
        try { plan = await planDeliverySurface(session, []) } catch { warn() }
      }
    }
    const hint = plan?.append.find(m => m.source.kind === 'workflows-delivery' && m.source.form === 'reminder')
    const extras = { optional: messages.filter(optional), ...(plan && { remove: plan.remove,
      current: plan.append.filter(m => m !== hint), missing: !!proposal?.missing || !!plan.missing.length,
      ...(plan.gap && { gap: plan.gap }), ...(hint && { hint }) }) }
    const budget = retry ? await roles.retry(agent, signal, turn, step, extras)
      : await roles.prepare(agent, signal, messages, roleEvents ? claimed : [], extras)
    const publish = () => {
      if (signal.aborted || agent.session !== session) return
      const witness: Witness = { agent, signal, turn, step, session, retry, shed: budget.shed }
      let ok = true
      try {
        if (plan && (!proposal || proposal.valid())) {
          plan.append = [...budget.current, ...(budget.hint ? [budget.hint] : []), ...(budget.gap ? [budget.gap] : [])]
          ok = applyDeliverySurface(session, plan, turn, step)
          if (ok && proposal?.current.length) witness.originals = proposal.current
          if (ok && proposal?.reminder) witness.reason = hint && !budget.hint ? budget.roleHint ? 'existing' : 'capacity' : proposal.reminder.reason
          if (ok && budget.hint && proposal) witness.reminder = { message: budget.hint, seen: proposal.witnessed }
        } else if (hasDeliverySurface(session)) ok = clearDeliverySurface(session, turn, step)
        if (!ok) clearDeliverySurface(session, turn, step)
      } catch {
        ok = false
        try { clearDeliverySurface(session, turn, step) } catch { /* reported below */ }
      }
      if (!ok) warn()
      roles.reconcile(agent, signal, turn, step, ok)
      active.set(agent, witness)
    }
    return { publish, shed: budget.shed }
  }
  return { prepare,
    async retry(position: Position) {
      const w = active.get(position.agent)
      if (!w || w.signal !== position.signal || w.turn !== position.turn || w.step !== position.step || w.session !== position.agent.session) return
      const plan = await prepare(position, [], [], true)
      plan.publish()
    },
    async witness(agent: Agent, signal: AbortSignal, messages: readonly RequestMessage[]) {
      const w = active.get(agent)
      if (!w || w.signal !== signal || signal.aborted || w.session !== agent.session) return
      roles.witness(agent, signal, w.turn, w.step, messages)
      const candidate = w.reminder
      const shown = !!candidate && messages.some(m => m.role === 'user' && m.id === candidate.message.id
        && isDeepStrictEqual(m.source, candidate.message.source) && isDeepStrictEqual(m.content, candidate.message.content))
      const expected = w.originals
      delete w.originals
      try {
        const present = expected ? deliverySurfaceWitness(messages, expected, w.session).length : 0
        const metrics = deliveryMetrics(roles.delivery(agent, w.turn, w.step))
        const selected = expected?.length ?? 0
        const reminder = candidate ? shown ? 'witnessed' : 'not-visible' : w.reason
        const signature = JSON.stringify([metrics.uses, metrics.unwitnessed, metrics.omitted, !!metrics.price, selected, present, reminder, w.shed])
        if (w.retry || shown || signature !== previous.get(agent) && (selected || reminder || metrics.uses || previous.has(agent))) {
          previous.set(agent, signature)
          report({ ...metrics, selected, present, reminder, shed: w.shed, retry: w.retry })
        }
        if (present !== selected) warn()
      } catch { warn() }
      if (!candidate || !shown) return
      delete w.reminder
      await candidate.seen()
    },
    end(agent: Agent) { active.delete(agent) },
  }
}
