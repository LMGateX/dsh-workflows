import { createHash } from 'node:crypto'
import { canonicalJson } from './model-output.js'
import { array, record, revision } from './validation.js'

/** Current authorized projection only. History and inbox originals are not inputs. */
interface FactRow {
  handle: { workflowId: string; localTicketId: string }
  generation: number | null
  lastGeneration?: number
  held: boolean
  progress?: unknown
  links: readonly {
    role: string; slot: string; memberRef: string; revision: number; running: boolean | null
    runId?: string; runConflict?: boolean; endedAt?: number; stopReason?: string
  }[]
  exceptions: readonly {
    slot: string; exceptionId: string; revision: number; causeRef: string; status: string
    proposalRevision?: number; followup?: string
  }[]
  pending: boolean
  l0: { reason: string }
}
export interface ReminderFacts {
  rows: readonly FactRow[]
  coverage: 'complete' | 'partial'
  next?: string | null
}
export interface ReminderInput {
  facts: ReminderFacts
  recipient: string
  role: string
  turn: string
  level: 'L0' | 'L1'
  eligible: boolean
  limit?: number
  existing?: boolean
}

// A snapshot proves comparison, not display. Only witnessed turns advance the queue.
interface Entry { version: string; lastShown: number; missed: boolean; missedSince?: number }
interface Ledger {
  coverage: ReminderFacts['coverage']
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

// Compare current bindings and exception versions, not observation times or old generations.
// A helper ending by itself is not a new owner fact. Supplier outcomes enter via status.
function rowVersion(row: FactRow) {
  const links = row.links.map(link => key([link.slot, link.role, link.memberRef, link.revision,
    link.role === 'owner' && row.l0.reason !== 'legacy-review' ? [link.running, link.runId, !!link.runConflict, link.endedAt !== undefined, link.stopReason] : null])).sort()
  // Preserve the exact legacy digest until a proposal exists; a handoff can change
  // without a new exception report or a new top-level reason.
  const exceptions = row.exceptions.map(e => key([e.slot, e.exceptionId, e.causeRef, e.revision, e.status,
    ...(e.proposalRevision ? [e.proposalRevision, e.followup] : [])])).sort()
  const progress = row.progress && typeof row.progress === 'object' && 'status' in row.progress
    ? [row.progress.status, 'blocker' in row.progress ? row.progress.blocker : null] : row.progress
  return key([row.generation, row.lastGeneration, row.held, row.pending, row.l0.reason, links, exceptions, progress])
}

interface Candidate { id: string; row: FactRow; entry: Entry; changed: boolean; urgent: boolean }

function select(candidates: Candidate[], limit: number, supplement: boolean) {
  const due = candidates.filter(x => x.entry.missed)
  const shown = [...due].sort((a, b) => Number(b.urgent) - Number(a.urgent)
    || Number(b.changed) - Number(a.changed) || Number(b.row.pending) - Number(a.row.pending)
    || a.entry.lastShown - b.entry.lastShown).slice(0, limit)
  // Reserve one slot for the oldest omission, even against continuous urgent arrivals.
  // A one-slot budget alternates; equal ages retain the ordinary priority order.
  const last = shown.at(-1)
  if (last && due.length > shown.length) {
    const oldest = due.reduce((a, b) => a.entry.missedSince! <= b.entry.missedSince! ? a : b)
    if ((limit > 1 || supplement) && oldest.entry.missedSince! < last.entry.missedSince! && !shown.includes(oldest)) {
      shown[shown.length - 1] = oldest
    }
    if (limit === 1) supplement = !supplement
  }
  return { shown, supplement }
}

function groupLabels(shown: Candidate[]) {
  const groups = new Map<string, { handles: string[]; reason: string }>()
  for (const { id, row } of shown) {
    const reason = row.l0.reason
    const causes = row.exceptions.filter(e => e.status === reason).map(e => e.causeRef).sort()
    const groupId = causes.length ? key([reason, causes]) : id
    const group = groups.get(groupId) ?? { handles: [], reason }
    const { workflowId, localTicketId } = row.handle
    const label = [workflowId, localTicketId].every(value => /^[a-zA-Z0-9_.-]{1,48}$/u.test(value))
      ? `${workflowId}/${localTicketId}` : `ref#${id.slice(0, 12)}`
    const epoch = row.generation ?? (row.lastGeneration ? `released-${row.lastGeneration}` : 'no-T')
    group.handles.push(`${label}@${epoch}`)
    groups.set(groupId, group)
  }
  return Array.from(groups.values(), g => `${g.handles.join(',')}:${g.reason}`)
}

export function planReminder(state: ReminderState, input: ReminderInput): ReminderPlan {
  const { facts } = input
  const limit = Math.min(input.limit ?? 4, 4)
  const total = facts.rows.length
  const skip = (reason: string): ReminderPlan => ({ text: null, reason, total, omitted: total })
  if (input.level !== 'L1') return skip('observe')
  if (input.eligible !== true) return skip('ineligible')
  if (![input.recipient, input.role, input.turn].every(field => typeof field === 'string' && field.trim())) return skip('identity')
  if (input.existing) return skip('existing')
  if (facts.next != null) return skip('paged')
  if (!Number.isSafeInteger(limit) || limit < 1) return skip('capacity')
  const recipient = key(input.recipient), previous = state.recipients[recipient]
  const turn = key([input.role, input.turn])
  if (previous?.turns.includes(turn)) return skip('turn-used')
  const rows: Record<string, Entry> = {}
  // Count the whole authorized table, but an unrelated reference alone is not a reminder.
  const active = facts.rows.filter(r => r.held || r.exceptions.length || r.links.some(l => l.role === 'owner'))
  const candidates = active.map(row => {
    const id = key(row.handle), prior = previous?.rows[id]
    const version = rowVersion(row)
    const changed = version !== prior?.version
    const missed = changed || prior.missed
    // Older ledgers lack the first omission ordinal. Keep their debt ahead of fresh rows.
    const since = prior?.missed ? prior.missedSince ?? prior.lastShown + 1 : (previous?.turns.length ?? 0) + 1
    rows[id] = { version, lastShown: prior?.lastShown ?? 0, missed, ...(missed && { missedSince: since }) }
    const urgent = changed && (row.l0.reason === 'review-wait' || row.l0.reason === 'review-receipt')
    return { id, row, changed, urgent, entry: rows[id] }
  })
  const removed = previous && Object.keys(previous.rows).length !== active.length
  const coverageChanged = previous && active.length > 0 && previous.coverage !== facts.coverage
  if (!removed && !coverageChanged && !candidates.some(x => x.entry.missed)) return skip('unchanged')
  const { shown, supplement } = select(candidates, limit, previous?.supplement ?? false)
  const turns = [...(previous?.turns ?? []), turn]
  for (const { entry } of shown) {
    entry.lastShown = turns.length
    entry.missed = false
    delete entry.missedSince
  }
  const labels = groupLabels(shown)
  const omitted = total - shown.length
  const change = key(shown.map(x => [x.id, x.entry.version])).slice(0, 12)
  const text = `Responsibility facts coverage=${facts.coverage} total=${total} omitted=${omitted} ${labels.join(' ')}`
    + ` active=${active.length} ref=${change} workflows_responsibility({request:{action:"list"}})`
  return { text, reason: 'change', total, omitted, receipt: { recipient, ledger: { coverage: facts.coverage, rows, turns, supplement } } }
}

/** The caller must reauthorize and witness the exact proposal in a real work request first. */
export function witnessReminder(state: ReminderState, plan: ReminderPlan): ReminderState {
  if (!plan.receipt || !plan.text) return state
  const { recipient, ledger } = plan.receipt
  const current = state.recipients[recipient]?.turns ?? []
  if (ledger.turns.length !== current.length + 1 || current.some((value, i) => ledger.turns[i] !== value)) return state
  return { recipients: { ...state.recipients, [recipient]: ledger } }
}
