import { createHash } from 'node:crypto'
import type { SessionLogOffset, Session } from '@deepseek-ai/dsh-session'
import { view, type InboxState, type InboxSource } from './delivery-inbox.js'
import { groupRef, senderKey } from './delivery-inbox-source.js'
import { canonicalJson } from './model-output.js'
import { array, record, revision } from './validation.js'

// A snapshot proves comparison, not display. Only witnessed turns advance the queue.
interface Entry { version: string; lastShown: number; missed: boolean; missedSince?: number }
interface Ledger {
  coverage: 'complete' | 'partial'
  turns: string[]
  supplement: boolean
  rows: Record<string, Entry>
}
export interface ReminderState { recipients: Record<string, Ledger> }
export function emptyReminders(): ReminderState { return { recipients: {} } }

function digest(value: unknown) {
  return typeof value === 'string' && /^[a-f0-9]{64}$/u.test(value)
}

/** Validate the entire durable ledger. Never recover corruption by resetting deduplication. */
export function validateReminders(value: unknown, schema = 2): value is ReminderState {
  try {
    const root = record(value, 'reminders', ['recipients'])
    for (const [recipient, data] of Object.entries(record(root.recipients, 'recipients'))) {
      const ledger = record(data, 'ledger', ['coverage', 'turns', 'supplement', 'rows'])
      if (!digest(recipient) || typeof ledger.supplement !== 'boolean'
        || (ledger.coverage !== 'complete' && ledger.coverage !== 'partial')) return false
      const turns = array(ledger.turns, 'turns')
      if (!turns.length || !turns.every(digest) || new Set(turns).size !== turns.length) return false
      for (const [id, row] of Object.entries(record(ledger.rows, 'rows'))) {
        const entry = record(row, 'entry', ['version', 'lastShown', 'missed', 'missedSince'])
        const last = revision(entry.lastShown, 'lastShown')
        if (entry.missedSince !== undefined) {
          const since = revision(entry.missedSince, 'missedSince')
          if (schema !== 2 || !entry.missed || since <= last || since > turns.length) return false
        }
        if (!digest(id) || !digest(entry.version) || typeof entry.missed !== 'boolean' || last > turns.length
          || (entry.missed ? last === turns.length : last === 0)) return false
      }
    }
    return true
  } catch { return false }
}

export interface ReminderPlan {
  text: string | null
  reason: string
  total: number
  omitted: number
  receipt?: { recipient: string; ledger: Ledger }
}

function key(value: unknown) {
  return createHash('sha256').update(canonicalJson(value)).digest('hex')
}

const inboxRecipient = (recipient: string) => key(['inbox', recipient])
export function reminded(state: ReminderState, recipient: string, turn: string, role = 'lead') {
  const id = key([role, turn])
  return [key(recipient), inboxRecipient(recipient)].some(channel => state.recipients[channel]?.turns.includes(id))
}

// Negative cache only: same live session, turn and authorized document. A
// new sender, mail, queue edit or interruption forces a fresh projection.
const quiet = new WeakMap<Session, { scope: string; end: number }>()
export async function needsInboxSummary(session: Session, scope: string, meter: { events: number }) {
  const prior = quiet.get(session), end = session.seq
  if (!prior || prior.scope !== scope || prior.end > end || end - prior.end > 512) return true
  if (prior.end === end) return false
  if (!Number.isSafeInteger(prior.end) || prior.end < 0 || Object.is(prior.end, -0)) return true
  const events = await session.readEvents(prior.end as SessionLogOffset, end)
  meter.events += events.length
  if (events.length !== end - prior.end || session.seq !== end || events.some((e, i) => e.seq !== prior.end + i
    || e.type === 'agent/inbox/spliced' || e.type === 'turn/end' || e.type === 'subagent/catalog'
    || e.type === 'user/message' && (e.data.source.kind === 'agent-message' || e.data.source.kind === 'subagent-settled'
      || e.data.source.kind === 'workflows-inbox'))) return true
  if (quiet.get(session) === prior) quiet.set(session, { scope, end })
  return false
}

export async function planInboxReminder(state: ReminderState, inbox: InboxState, source: InboxSource,
  lead: string, turn: string, grantRevision: number, session: Session, scope: string) {
  const { items, gap, phases } = await view(inbox, source)
  const open = items.filter(item => item.state !== 'done' && !item.archived)
  const first = open[0]
  if (phases.uncommitted || reminded(state, lead, turn)) return
  const recipient = inboxRecipient(lead), prior = state.recipients[recipient]
  const coverage = gap ? 'partial' : 'complete'
  const focus = inbox.focus && open.find(item => senderKey(item) === inbox.focus)
  const settlements = open.filter(item => item.kind === 'subagent-settled').length
  // The relevant cut is the ordered mail frontier, not the ever-advancing
  // session cursor (which includes our own prompts, tool calls and retries).
  // A fresh runtime proof or opaque group handle may change on cold reopen.
  const version = key([source.identity, grantRevision, source.startSeq, source.takeover, source.legacy, coverage, inbox.focus,
    open.map(item => [item.itemId, item.version, item.stateRevision, item.delivery, item.unavailable])])
  if (!first || prior?.rows[version]) {
    if (!gap && session.seq === source.end && source.valid?.()) quiet.set(session, { scope, end: source.end })
    return
  }
  const turns = [...(prior?.turns ?? []), key(['lead', turn])]
  const rows = { ...prior?.rows, [version]: { version, lastShown: turns.length, missed: false } }
  const oldest = `#${first.arrivalSeq ?? first.seq}${first.arrivalIndex ? '.' + first.arrivalIndex : ''}`
  const text = `Inbox facts coverage=${coverage} open=${open.length} settlements=${settlements} oldest=${oldest}`
    + ` focus=${focus ? groupRef(source, focus) : 'none'} workflows_inbox({request:{action:"groups"}})`
  return { text, total: open.length, omitted: 0, reason: 'inbox-change',
    receipt: { recipient, ledger: { coverage, rows, turns, supplement: false } } } satisfies ReminderPlan
}

/** The caller must reauthorize and witness the exact proposal in a real work request first. */
export function witnessReminder(state: ReminderState, plan: ReminderPlan): ReminderState {
  if (!plan.receipt || !plan.text) return state
  const { recipient, ledger } = plan.receipt
  const current = state.recipients[recipient]?.turns ?? []
  if (ledger.turns.length !== current.length + 1 || current.some((value, i) => ledger.turns[i] !== value)) return state
  return { recipients: { ...state.recipients, [recipient]: ledger } }
}
