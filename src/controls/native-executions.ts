import { isAbsolute, normalize } from 'node:path'
import { ControlsError, freeze, id, invalid, record, revision } from './validation.js'

/** One native child session's latest observed lifecycle facts. Program facts only. */
export type NativeExecutionState = 'created' | 'running' | 'ended' | 'disposed'

export interface NativeExecutionFact {
  /** One row per native child session; always equal to `sessionId`. */
  readonly executionId: string
  readonly sessionId: string
  readonly parentSessionId: string
  readonly instrumentInstanceId: string
  /** Provider reported by `subagent/start`; null until an actual run starts. */
  readonly provider: string | null
  /** Host run identity of the latest observed start; cleared by neither end nor disposal. */
  readonly runId: string | null
  /**
   * First readable child header cwd, kept only as a header source value. It does not prove
   * the child's actual initial directory, current directory or use of any tree; null means no
   * readable header value, not "no directory". Immutable after the first observed value.
   */
  readonly headerCwd: string | null
  readonly state: NativeExecutionState
  /** Host-published stopReason; null unless a `subagent/end` published one. */
  readonly outcome: string | null
  /** Latest fact source, e.g. `agent/created`, `subagent/start` or `subagent/end: completed`. */
  readonly observed: string
  readonly startedAt: number
  readonly endedAt: number | null
  readonly recordedAt: number
}

export type NativeExecutionActivity = 'running' | 'idle' | 'gone'
/** Read-time activity from the live Agent; never persisted, so it cannot go stale. */
export interface NativeExecutionLane {
  readonly workflowId: string | null
  readonly ticketIds: readonly string[]
  readonly task: string | null
  /** Associations resolved from assignment/binding are inferred, never a strong binding. */
  readonly source: 'inferred'
}
export interface NativeExecutionView extends NativeExecutionFact {
  readonly activity: NativeExecutionActivity
  readonly lane: NativeExecutionLane | null
}
/** One read-time association shown on a worktree observation row; never a usage claim. */
export interface NativeExecutionChild {
  readonly sessionId: string
  /** The creator's stored header value; null is retained, not treated as a missing row. */
  readonly headerCwd: string | null
  /** Only an observed `create_worktree` creator relation; no path-equality relation exists. */
  readonly relation: 'created-tree'
  readonly source: 'observed'
}

/** Snapshot cap only; the durable owner document retains one row per child. */
export const NATIVE_EXECUTION_SNAPSHOT_LIMIT = 64

const STATES: readonly NativeExecutionState[] = ['created', 'running', 'ended', 'disposed']

function boundedText(value: unknown, where: string, maximum = 1024): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > maximum || /[\u0000-\u001f\u007f]/u.test(value)) invalid(where + ' must be bounded non-empty text')
  return value
}
function optionalText(value: unknown, where: string): string | null {
  if (value === null) return null
  return boundedText(value, where, 512)
}
function absolutePath(value: unknown, where: string): string {
  if (typeof value !== 'string' || !isAbsolute(value) || normalize(value) !== value || /[\u0000-\u001f\u007f]/u.test(value)) invalid(where + ' must be a normalized absolute path')
  return value
}
function optionalPath(value: unknown, where: string): string | null {
  return value === null ? null : absolutePath(value, where)
}
function optionalRevision(value: unknown, where: string): number | null {
  return value === null ? null : revision(value, where)
}

/**
 * Strict storage parser; malformed rows are rejected, never silently reset. `initialCwd` is
 * accepted only as the legacy spelling of the same header value. A row that carries both keys
 * is accepted only when the values agree; conflicting values are rejected rather than choosing
 * one silently. Every read result exposes only `headerCwd`, and every new write stores only
 * `headerCwd`.
 */
export function parseNativeExecutionFact(value: unknown): NativeExecutionFact {
  const r = record(value, 'native execution fact', ['executionId', 'sessionId', 'parentSessionId', 'instrumentInstanceId',
    'provider', 'runId', 'headerCwd', 'initialCwd', 'state', 'outcome', 'observed', 'startedAt', 'endedAt', 'recordedAt'])
  const hasHeader = Object.hasOwn(r, 'headerCwd'), hasLegacy = Object.hasOwn(r, 'initialCwd')
  if (!hasHeader && !hasLegacy) invalid('native execution fact requires headerCwd (legacy initialCwd is accepted only as a read-compatible input)')
  const headerCwd = hasHeader ? optionalPath(r.headerCwd, 'native headerCwd') : optionalPath(r.initialCwd, 'legacy native initialCwd')
  if (hasHeader && hasLegacy && headerCwd !== optionalPath(r.initialCwd, 'legacy native initialCwd'))
    invalid('native execution fact has conflicting headerCwd and legacy initialCwd values')
  const executionId = id(r.executionId, 'native executionId'), sessionId = id(r.sessionId, 'native sessionId')
  if (executionId !== sessionId) invalid('native execution identity must equal its child session')
  if (!STATES.includes(r.state as NativeExecutionState)) invalid('unknown native execution state')
  const state = r.state as NativeExecutionState
  const outcome = optionalText(r.outcome, 'native outcome')
  const endedAt = optionalRevision(r.endedAt, 'native endedAt')
  if (state === 'ended' ? outcome === null || endedAt === null : outcome !== null || endedAt !== null) invalid('native execution outcome/end belong only to an ended row')
  return freeze({ executionId, sessionId, parentSessionId: id(r.parentSessionId, 'native parentSessionId'),
    instrumentInstanceId: id(r.instrumentInstanceId, 'native instrumentInstanceId'),
    provider: optionalText(r.provider, 'native provider'), runId: optionalText(r.runId, 'native runId'),
    headerCwd,
    state, outcome, observed: boundedText(r.observed, 'native observed'), startedAt: revision(r.startedAt, 'native startedAt'),
    endedAt, recordedAt: revision(r.recordedAt, 'native recordedAt') })
}

export interface NativeExecutionEventBase {
  readonly sessionId: string
  readonly parentSessionId: string
  readonly instrumentInstanceId: string
  /** Readable child header cwd, or null when the host supplied none. Only a header value. */
  readonly headerCwd: string | null
}
export type NativeExecutionEvent =
  | (NativeExecutionEventBase & { readonly kind: 'created'; readonly createdAt: number | null })
  | (NativeExecutionEventBase & { readonly kind: 'start'; readonly provider: string | null; readonly runId: string | null })
  | (NativeExecutionEventBase & { readonly kind: 'end'; readonly outcome: string; readonly runId: string | null
    /** A matching start at native ingress, whose authorization/write has not necessarily settled. */
    readonly pairedStart?: { readonly runId: string; readonly provider: string; readonly observedAt: number } })
  | (NativeExecutionEventBase & { readonly kind: 'disposed' })

function sameFact(a: NativeExecutionFact, b: NativeExecutionFact): boolean {
  return a.executionId === b.executionId && a.sessionId === b.sessionId && a.parentSessionId === b.parentSessionId
    && a.instrumentInstanceId === b.instrumentInstanceId && a.provider === b.provider && a.runId === b.runId
    && a.headerCwd === b.headerCwd && a.state === b.state && a.outcome === b.outcome
    && a.observed === b.observed && a.startedAt === b.startedAt && a.endedAt === b.endedAt
}
function committed(existing: NativeExecutionFact | undefined, candidate: NativeExecutionFact, at: number): NativeExecutionFact | null {
  if (existing === undefined) return freeze({ ...candidate, recordedAt: at })
  if (sameFact(candidate, existing)) return null
  return freeze({ ...candidate, recordedAt: at })
}

/**
 * Pure event fold for one native child session. Returns null when the event is equivalent to
 * the stored row, so repeated lifecycle edges never add a document revision. `agent/status`
 * has no event here: activity is read from the live Agent and never stored.
 *
 * An end edge is fenced by host run identity. When both the stored row and the event name a
 * run they must agree; when the event omits the run while the row belongs to one, the outcome
 * cannot be attributed and is rejected instead of guessed from write order. The exception is
 * a paired newer start witnessed by the native ingress observer. A row that never learned a
 * run id may learn it from end alone. Repeated end of the same run/outcome writes no revision.
 */
export function applyNativeExecutionEvent(existing: NativeExecutionFact | undefined, event: NativeExecutionEvent, at: number): NativeExecutionFact | null {
  const timestamp = revision(at, 'native recordedAt')
  if (existing !== undefined && (existing.parentSessionId !== event.parentSessionId || existing.instrumentInstanceId !== event.instrumentInstanceId))
    throw new ControlsError('association-conflict', 'native execution row belongs to another parent or instrument instance')
  const headerCwd = existing?.headerCwd ?? event.headerCwd ?? null
  const base: NativeExecutionFact = existing ?? { executionId: event.sessionId, sessionId: event.sessionId,
    parentSessionId: event.parentSessionId, instrumentInstanceId: event.instrumentInstanceId, provider: null, runId: null,
    headerCwd: null, state: 'created', outcome: null, observed: 'agent/created', startedAt: timestamp, endedAt: null, recordedAt: timestamp }
  let candidate: NativeExecutionFact
  switch (event.kind) {
    case 'created':
      // A creation edge fills an absent row. On an existing row it may fill the immutable
      // header cwd but never rewrites a recorded state: a wake is proven by its start edge.
      candidate = existing === undefined
        ? { ...base, headerCwd, state: 'created', outcome: null, endedAt: null, observed: 'agent/created', startedAt: event.createdAt ?? timestamp }
        : { ...base, headerCwd }
      break
    case 'start': {
      // A new activation with no host run identity cannot be told apart from a duplicate start or
      // from an older run. Never inherit the previous run id: that would let the old end pass the
      // run fence and overwrite the new activation. Preserve the current row and report a gap.
      if (event.runId === null && base.runId !== null) {
        if (base.state === 'running') return null
        throw new ControlsError('association-conflict', 'native start has no host run identity while the stored row belongs to a specific run; new activation is not attributable')
      }
      if (base.runId === event.runId && (base.state === 'ended' || base.state === 'disposed'))
        return committed(existing, { ...base, headerCwd, provider: base.provider ?? event.provider }, timestamp)
      const newActivation = base.state !== 'running' || base.runId !== event.runId
      candidate = { ...base, headerCwd, state: 'running', provider: event.provider ?? base.provider,
        runId: newActivation ? event.runId ?? null : base.runId, outcome: null, endedAt: null, observed: 'subagent/start',
        startedAt: newActivation ? timestamp : base.startedAt }
      break
    }
    case 'end': {
      const runId = event.runId ?? null
      const pairedStart = base.runId !== runId && event.pairedStart?.runId === runId ? event.pairedStart : undefined
      if (base.runId !== null && runId !== null && base.runId !== runId && pairedStart === undefined)
        throw new ControlsError('association-conflict', 'native execution end belongs to another host run than the stored row')
      if (base.runId !== null && runId === null)
        throw new ControlsError('association-conflict', 'native execution end has no host run identity while the stored row belongs to a specific run; outcome coverage is unknown')
      if (pairedStart === undefined && base.state === 'ended' && base.outcome !== event.outcome)
        throw new ControlsError('association-conflict', 'native execution already published a different outcome for this run; later end coverage is unknown')
      const observed = 'subagent/end: ' + event.outcome
      const duplicate = pairedStart === undefined && base.state === 'ended' && base.outcome === event.outcome && base.observed === observed
      candidate = { ...base, headerCwd, state: 'ended', outcome: event.outcome, runId: runId ?? base.runId,
        ...(pairedStart === undefined ? {} : { provider: pairedStart.provider, startedAt: revision(pairedStart.observedAt, 'native start observation') }),
        endedAt: duplicate ? base.endedAt : timestamp, observed }
      break
    }
    default:
      candidate = base.state === 'ended' ? { ...base, headerCwd } : { ...base, headerCwd, state: 'disposed', outcome: null, endedAt: null, observed: 'agent/disposed' }
      break
  }
  return committed(existing, candidate, timestamp)
}

/** Latest rows first; ties use the stable execution id so a snapshot is deterministic. */
export function latestNativeExecutions(facts: readonly NativeExecutionFact[], limit = NATIVE_EXECUTION_SNAPSHOT_LIMIT): readonly NativeExecutionFact[] {
  const maximum = Math.max(0, Math.floor(limit))
  return [...facts].sort((a, b) => b.recordedAt - a.recordedAt || (a.executionId < b.executionId ? -1 : a.executionId > b.executionId ? 1 : 0)).slice(0, maximum)
}

export function nativeExecutionActivity(agent: { readonly status?: string } | undefined): NativeExecutionActivity {
  return agent === undefined ? 'gone' : agent.status === 'running' ? 'running' : 'idle'
}

export interface NativeExecutionAssignmentSource {
  readonly workflowId: string | null
  readonly ticketIds: readonly string[]
}
export interface NativeExecutionBindingSource {
  readonly task?: string
  readonly ticketIds?: readonly string[]
}
/** Assignment/binding association is inferred; it never creates or rewrites a binding. */
export function nativeExecutionLane(assignment: NativeExecutionAssignmentSource | undefined,
  binding: NativeExecutionBindingSource | undefined): NativeExecutionLane | null {
  if (assignment === undefined && binding === undefined) return null
  return freeze({ workflowId: assignment?.workflowId ?? null, ticketIds: assignment?.ticketIds ?? binding?.ticketIds ?? [],
    task: binding?.task ?? null, source: 'inferred' })
}

/**
 * Read-time child association for one observed tree. Only the observed tree creator yields a
 * `created-tree` row; the creator's header cwd is carried as source data and may be null. No
 * path-equality relation is produced: a matching header path does not prove the child started
 * in, or uses, that tree.
 */
export function nativeChildrenForObservation(creatorSessionId: string,
  facts: readonly NativeExecutionFact[]): readonly NativeExecutionChild[] {
  const rows: NativeExecutionChild[] = []
  for (const fact of facts) {
    if (fact.sessionId !== creatorSessionId) continue
    rows.push(freeze({ sessionId: fact.sessionId, headerCwd: fact.headerCwd, relation: 'created-tree', source: 'observed' }))
  }
  return freeze(rows.sort((a, b) => a.sessionId < b.sessionId ? -1 : a.sessionId > b.sessionId ? 1 : 0))
}

export function projectNativeExecution(fact: NativeExecutionFact, assignment: NativeExecutionAssignmentSource | undefined,
  binding: NativeExecutionBindingSource | undefined,
  agent: { readonly status?: string } | undefined): NativeExecutionView {
  return freeze({ ...fact, activity: nativeExecutionActivity(agent), lane: nativeExecutionLane(assignment, binding) })
}
