import { SessionLogOffset, type Session, type UserMessage } from '@deepseek-ai/dsh-session'
import { natural, record } from './delivery-inbox-source.js'
import type { DeliveryDocument } from './delivery-store.js'

type Route = NonNullable<DeliveryDocument['route']>
type Event = Record<string, unknown>
type Meter = { events: number }

interface Cursor {
  createdAt: number
  route: string
  inherited: number
  end: number
  exception: number
  through: number
  possible: number
  hasMail: boolean
}
const tails = new WeakMap<Session, Cursor>()

function candidate(source: unknown) {
  return record(source) && (source.kind === 'agent-message' || source.kind === 'subagent-settled')
}

async function visit(session: Session, start: number, end: number, valid: () => boolean, meter: Meter,
  fold: (event: Event, seq: number) => void) {
  let seq = start
  while (seq < end) {
    const to = Math.min(end, seq + 512)
    const batch: readonly unknown[] = await session.readEvents(SessionLogOffset(seq), SessionLogOffset(to))
    meter.events += batch.length
    if (!valid() || batch.length !== to - seq) throw new Error('incomplete log')
    for (const event of batch) {
      if (!record(event) || event.seq !== seq || typeof event.type !== 'string') throw new Error('missing event')
      fold(event, seq++)
    }
  }
}

// Exceptional turns only. Prove a negative without consulting the directory: even
// if *every* possible sender were direct, could a removed batch have entered a
// step without being settled? Replay positions from the native boundary (a queue
// can predate takeover). No bodies, routing or eligibility decisions escape here.
async function possibleReview(session: Session, first: number, cursor: Cursor, valid: () => boolean, meter: Meter) {
  type Slot = { id: string; seq: number; sender: string; kind: unknown; form: unknown; catalog: number }
  const queues: Record<'next-step' | 'next-turn', (Slot | null)[]> = { 'next-step': [], 'next-turn': [] }
  const seen = new Set<string>(), repeated = new Set<string>()
  const claimed: Slot[] = [], entered = new Map<string, Slot>()
  let possible = -1, catalog = 0
  await visit(session, cursor.inherited, cursor.exception + 1, valid, meter, ({ type, data, surfaceOp }, seq) => {
    if (type === 'subagent/catalog') catalog++
    if (type === 'agent/inbox/spliced' && record(data)) {
      const { target, inserted, start, removedCount = 0 } = data
      if (target !== 'next-step' && target !== 'next-turn' || !Array.isArray(inserted) || !natural(start)
        || !natural(removedCount) || start + removedCount > queues[target].length) throw new Error('unknown queue')
      const slots = inserted.map(m => {
        if (!record(m) || typeof m.id !== 'string' || !record(m.source) || !candidate(m.source)
          || typeof m.source.senderSessionId !== 'string') return null
        if (seen.has(m.id)) repeated.add(m.id)
        seen.add(m.id)
        return { id: m.id, seq, sender: m.source.senderSessionId, kind: m.source.kind, form: m.source.form, catalog }
      })
      const removed = queues[target].splice(start, removedCount, ...slots)
      if (data.outcome !== 'canceled') for (const slot of removed) if (slot) claimed.push(slot)
    } else if (type === 'step/start') {
      for (const slot of claimed) entered.set(slot.id, slot)
      claimed.length = 0
    } else if (type === 'user/message' && surfaceOp === 'append' && record(data) && record(data.source)) {
      const s = data.source
      // A native commit also settles an admitted unique claim: same sender,
      // same form and no catalog change since insertion imply the same eligibility.
      if (candidate(s) && data.role === 'user' && typeof data.id === 'string') {
        const slot = entered.get(data.id)
        if (slot && !repeated.has(slot.id) && catalog === slot.catalog && s.senderSessionId === slot.sender
          && s.kind === slot.kind && s.form === slot.form) entered.delete(slot.id)
        return
      }
      if (s.kind !== 'workflows-inbox' || s.form !== 'notice' || s.formatVersion !== 1 || typeof s.messageId !== 'string') return
      const slot = entered.get(s.messageId)
      // A replay/edit could have staged another version of this identity.
      if (slot && !repeated.has(slot.id) && s.seq === slot.seq && s.senderSessionId === slot.sender) entered.delete(slot.id)
    } else if (type === 'turn/end') {
      const reason = record(data) && record(data.reason) && data.reason.kind
      if (seq >= first && seq > cursor.through && (reason === 'interrupted' || reason === 'error') && entered.size) possible = seq
      entered.clear(); claimed.length = 0
    }
  })
  return possible
}

/** An append-only receiver's negative hint, never a grant or an inbox projection.
 * A fresh exception takes the full path once, even if we can exclude it next time. */
export async function probeHandoff(session: Session | undefined, createdAt: number, route: Route,
  claimed: readonly UserMessage[], valid: () => boolean, meter: Meter) {
  if (claimed.some(m => candidate(m.source))) return 'candidate'
  if (!session || session.header.createdAt !== createdAt || !valid()) return 'unknown'
  const { seq: end, inheritedEventCount: inherited } = session, first = route.ranges[0]?.from
  if (!natural(first) || !natural(inherited) || !natural(end) || first < inherited || first > end) return 'unknown'
  const stable = () => valid() && session.seq === end && session.inheritedEventCount === inherited && session.header.createdAt === createdAt
  const prior = tails.get(session)
  const next: Cursor = prior && prior.createdAt === createdAt && prior.route === route.proof && prior.inherited === inherited && prior.end <= end
    ? { ...prior } : { createdAt, route: route.proof, inherited, end: first, exception: -1, through: -1, possible: -1, hasMail: false }
  try {
    const previousException = next.exception
    await visit(session, next.end, end, stable, meter, ({ type, data, surfaceOp }, seq) => {
      if (!record(data)) return
      if (type === 'agent/inbox/spliced' && Array.isArray(data.inserted) && data.inserted.some(m => record(m) && candidate(m.source)))
        next.hasMail = true
      if (type === 'turn/end' && record(data.reason) && (data.reason.kind === 'interrupted' || data.reason.kind === 'error'))
        next.exception = seq
      if (type !== 'user/message' || surfaceOp !== 'append' || !record(data.source)) return
      const s = data.source
      if (s.kind === 'workflows-inbox' && s.form === 'review' && s.formatVersion === 1 && natural(s.through) && s.through < seq)
        next.through = Math.max(next.through, s.through)
    })
    next.end = end
    const fresh = next.exception > Math.max(previousException, next.through)
    if (fresh && next.hasMail) next.possible = await possibleReview(session, first, next, stable, meter)
    if (!stable() || tails.get(session) !== prior) return 'unknown'
    tails.set(session, next)
    return fresh || next.possible > next.through ? 'exception' : 'skip'
  } catch { return 'unknown' }
}
