import type { InstrumentInstance } from './state.js'
import type { DecisionResultValue } from './decision-result.js'
import { modelRecommendationOutcome, modelRecommendationSelection as selectionReference } from './recommendation-contract.js'
import type { OwnerDecisionPolicyPublic } from './recommendation-contract.js'
import type { EffectivePolicy } from './policy.js'
import type { InstrumentSnapshot, InstrumentCurrentSnapshot, InstrumentCurrentProvenance, InstrumentScope } from './instruments.js'
import type { InstrumentAuthor } from './instrument-state.js'
import type { WindowSnapshot } from './windows.js'
import type { ResourceRecord, ResourceView } from './resources.js'
import type { WorktreeBindingCurrent } from './worktree-bindings.js'
import type { WorktreeObservationView } from './worktree-observations.js'
import type { NativeStopRow } from './remote-contract.js'
import type { NativeExecutionView } from './native-executions.js'

/** @internal Model display policy: retired borrowed claims still carry actionable lease facts. */
export function resourceContributesToConsumption(row: ResourceRecord): boolean {
  return row.status !== 'retired' || row.identity.ownership !== 'owned'
}

/** Supplied by authenticated host associations, never parsed from a model/wire command. */
export interface ConsumptionIdentity {
  readonly principalId: string
  readonly sessionId: string
  readonly instrumentInstanceId: string
  readonly ownerSessionId: string
  /** Trusted current authorization partition, not a credential; omitted only for legacy callers. */
  readonly scopeFingerprint?: string
  /** Source revision/effective expiry bucket; never a permission credential. */
  readonly sourceToken?: string
  /** Host-verified presentation mode, also available when the snapshot read fails. */
  readonly decisionOnly?: boolean
}
export interface ConsumptionSnapshot {
  readonly team?: import('./remote-contract.js').TeamSummary
  /** Semantic task/owner proof for delivery equality only. Never rendered. */
  readonly teamToken?: string
  /** Held T slots whose tickets have authored terminal markers, not automatic releases. */
  readonly pendingRelease?: readonly { readonly workflowId: string; readonly localTicketId: string; readonly generation: number; readonly label: string | null }[]
  /** Internal only. Computed before any native execution or ticket display is paged. */
  readonly ticketCloseout?: readonly TicketCloseoutRow[]
  readonly sessionId: string
  readonly instance: InstrumentInstance
  readonly policy: EffectivePolicy
  /** Current Host-verified scope for consumption, including when both ledgers are unavailable. */
  readonly authorizationScope?: InstrumentScope
  readonly ownerDecisionPolicy?: OwnerDecisionPolicyPublic
  readonly records: InstrumentSnapshot | InstrumentCurrentSnapshot | null
  /** The automatic context view may intentionally omit authorized references. */
  readonly taskReferenceProgressCoverage?: 'partial-current'
  readonly windows: WindowSnapshot | null
  /** Wall time of the actual host window read (ms), never presentation or cache-hit time. */
  readonly windowReadAt?: number
  readonly deliveryMap?: import('./delivery-map.js').DeliveryMapView
  readonly resources: readonly ResourceView[]
  /** Re-established native count provenance; null means no window facts were read. */
  readonly nativeCount?: { readonly reestablished: boolean; readonly runtimeId: string; readonly previousRuntimeId: string | null } | null
  /** Open terminal-outcome items observed for the main agent; never a count source. */
  readonly nativeStops?: readonly NativeStopRow[]
  /** Trusted Host configuration fact; only true makes the opt-in delegate a current entry. Never inferred. */
  readonly delegateRegistered?: boolean
  /** Latest native-observed execution facts; inferred associations are never completion claims. */
  readonly nativeExecutions?: readonly NativeExecutionView[]
  /** Authorized current rows, already filtered by runtime; never the durable registry/history. */
  readonly worktreeBindings?: readonly (WorktreeBindingCurrent & { readonly cleanupDue?: boolean })[]
  /** Observed native creations with read-time creator activity; never a directory-usage claim. */
  readonly worktreeObservations?: readonly WorktreeObservationView[]
  /** Explicitly retained effective conclusions, not resolved question/option histories. */
  readonly contextConclusions?: readonly { readonly decisionId: string; readonly workflowId: string; readonly result: DecisionResultValue;
    readonly ticketIds?: readonly string[];
    readonly policySelection?: import('./recommendation-contract.js').DecisionPolicySelection; readonly references?: readonly string[];
    readonly sourceRevision: number; readonly source: unknown }[]
  readonly capabilities: readonly { readonly key: string; readonly status: string; readonly reason: string | null }[]
  readonly health: readonly { readonly scope: string; readonly status: string; readonly reason: string | null }[]
}
export interface TicketCloseoutRow {
  readonly workflowId: string
  readonly localTicketId: string
  readonly generation: number
  readonly runningCoverage: 'running' | 'none' | 'unknown'
  /** Known managed pending count only; null when managed proof is incomplete. */
  readonly pendingDispatches: number | null
}
/** Construction-only object capability. This is NOT a model tool or a child-result reader. */
export interface ConsumptionProgramPort {
  trackCommit(instrumentInstanceId: string, commit: Promise<unknown>): void
}
/** Mechanical phase markers for the program-owned read, not model input. */
export interface ConsumptionReadTiming { enterQueue(): void; requeue(): void; finishProjection(): void }
export type ConsumptionTiming =
  | { readonly mode: 'prepared-cache'; readonly outcome: 'current' | 'degraded' }
  | { readonly mode: 'refresh'; readonly stage: 'frontier' | 'queue' | 'projection' | 'reader' | 'verify' | 'render';
      readonly outcome: 'current' | 'degraded' | 'timeout' | 'cancelled' | 'superseded';
      readonly elapsedMs: number; readonly frontierWaitMs: number; readonly queueWaitMs: number | null;
      readonly projectionMs: number | null; readonly readMs: number | null; readonly verifyMs: number | null; readonly renderMs: number | null;
      readonly overBudgetMs: number; readonly budgetTimerLatenessMs: number | null }
export interface ConsumptionOptions {
  readonly readSnapshot: (identity: ConsumptionIdentity, signal: AbortSignal, timing: ConsumptionReadTiming, forceProjection: boolean) => Promise<ConsumptionSnapshot>
  readonly onTiming?: (sample: ConsumptionTiming) => void
  readonly timeoutMs?: number
  readonly maxPendingCommits?: number
  readonly bindProgram?: (program: ConsumptionProgramPort) => void
}
export interface ConsumptionResult {
  /** null means unchanged facts or no eligible recipient. */
  readonly text: string | null
  /** Program-only equality for recipient actions, never an authorization or delivery receipt. */
  readonly actionKey?: string
  /** Exact optional prefix assembled by the formatter; never inferred from authored facts. */
  readonly guidance?: string
  readonly snapshot?: ConsumptionSnapshot
  readonly freshness: 'current' | 'stale' | 'unavailable'
  readonly reason?: string
}
interface Commit { done: Promise<void>; failed: boolean }
interface Cached { text: string; guidance?: string; valid: boolean; failed: boolean; captured: boolean; decisionOnly: boolean; reason?: string; actionKey?: string }
class ConsumptionFailure extends Error {
  constructor(readonly reason: string) { super(reason) }
}
function bounded(value: number | undefined, initial: number, maximum: number, name: string): number {
  const result = value ?? initial
  if (!Number.isSafeInteger(result) || result < 1 || result > maximum) throw new RangeError(name + ' must be an integer in 1..' + maximum)
  return result
}
function checkedIdentity(identity: ConsumptionIdentity): ConsumptionIdentity {
  for (const key of ['principalId', 'sessionId', 'instrumentInstanceId', 'ownerSessionId'] as const) {
    if (typeof identity[key] !== 'string' || !identity[key].trim() || identity[key].includes('\0')) throw new TypeError('trusted identity requires ' + key)
  }
  const scope = identity.scopeFingerprint
  if (scope !== undefined && (typeof scope !== 'string' || !scope.trim() || scope.length > 1024 || scope.includes('\0'))) throw new TypeError('trusted identity requires scopeFingerprint of 1..1024 characters without NUL')
  return Object.freeze({ principalId: identity.principalId, sessionId: identity.sessionId,
    instrumentInstanceId: identity.instrumentInstanceId, ownerSessionId: identity.ownerSessionId,
    ...(identity.decisionOnly === undefined ? {} : { decisionOnly: identity.decisionOnly }),
    ...(scope === undefined ? {} : { scopeFingerprint: scope }),
    ...(identity.sourceToken === undefined ? {} : { sourceToken: identity.sourceToken }) })
}
function cacheKey(identity: ConsumptionIdentity): string {
  return JSON.stringify([identity.principalId, identity.sessionId, identity.instrumentInstanceId, identity.ownerSessionId,
    identity.scopeFingerprint ?? null, identity.sourceToken ?? null, identity.decisionOnly ?? null])
}
function sameInstance(a: InstrumentInstance, b: InstrumentInstance): boolean {
  return a.instrumentInstanceId === b.instrumentInstanceId && a.ownerSessionId === b.ownerSessionId && a.controlWorkspaceId === b.controlWorkspaceId
}
function verify(snapshot: ConsumptionSnapshot, identity: ConsumptionIdentity): void {
  const instance = snapshot.instance
  if (snapshot.sessionId !== identity.sessionId || instance.instrumentInstanceId !== identity.instrumentInstanceId ||
      instance.ownerSessionId !== identity.ownerSessionId || instance.controlWorkspaceId !== snapshot.policy.controlWorkspaceId ||
      (snapshot.records !== null && !sameInstance(snapshot.records.instance, instance)) ||
      (snapshot.windows !== null && !sameInstance(snapshot.windows.instance, instance))) throw new ConsumptionFailure('identity-mismatch')
  // A shared physical resource can belong to another instance, but must have an authorized reference to this one.
  if (snapshot.resources.some(resource => resource.ownerInstanceId !== instance.instrumentInstanceId &&
      !resource.references.some(reference => reference.instrumentInstanceId === instance.instrumentInstanceId))) throw new ConsumptionFailure('identity-mismatch')
}
/** Canonical facts, not a cryptographic/security digest. No Node crypto or host imports. */
function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null'
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']'
  return '{' + Object.entries(value).filter(([, entry]) => entry !== undefined).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([key, entry]) => JSON.stringify(key) + ':' + canonical(entry)).join(',') + '}'
}
function sorted<T>(rows: readonly T[], key: (row: T) => string): T[] {
  // Composite keys may require canonical encoding. Compute once per row in this
  // projection only; retain stable tie order without a cross-snapshot cache.
  return rows.map(row => ({ row, key: key(row) }))
    .sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0).map(entry => entry.row)
}
function provenance(row: { readonly provenance: InstrumentCurrentProvenance } | { readonly history: readonly { readonly author: unknown; readonly references: readonly string[]; readonly recordedAt?: number }[] }) {
  const last = 'provenance' in row ? row.provenance : row.history.at(-1)
  return last ? { author: last.author, references: last.references, ...(last.recordedAt === undefined ? {} : { recordedAt: last.recordedAt }) } : null
}
// Mechanical representation budgets (UTF-16 characters), never business/capacity limits.
// Reserve space for reference facts and shared guidance within the existing overall text bound.
const CATEGORY_TEXT_BUDGET = 1600
const FIELD_TEXT_BUDGET = 384
const recordOverview = { tool: 'workflows_record', action: 'read' } as const
interface QueryLocator { readonly [key: string]: unknown }
// Continuations recover the current authorized representation, never coordinator-only history.
const CURRENT_KINDS: Readonly<Record<string, string>> = { workflows: 'workflow', tickets: 'ticket', decisions: 'decision',
  taskReferences: 'task-reference', 'status-summary': 'status-count', 'ticket-window': 'window-ticket', 'ticket-closeout': 'window-ticket', executions: 'window-execution',
  'task-reference-progress': 'task-reference',
  resources: 'resource', worktree: 'worktree-binding', 'worktree-observations': 'worktree-observation', 'native-stops': 'native-stop',
  nativeExecutions: 'native-execution', 'pending-release': 'pending-release', capabilities: 'capability', health: 'health' }
function currentLocator(kind: string, row?: Record<string, unknown>): QueryLocator | undefined {
  if (kind === 'decision-only') return { tool: 'workflows_decision', request: { action: 'read',
    ...(row === undefined ? {} : { query: { kind: 'decision', target: { workflowId: row.workflowId, decisionId: row.decisionId } } }) } }
  const name = CURRENT_KINDS[kind]
  if (name === undefined) return undefined
  let recordId: string | undefined
  if (row && kind !== 'task-reference-progress') {
    if (typeof row.bindingId === 'string') recordId = row.bindingId
    else if (typeof row.observationId === 'string') recordId = row.observationId
    else if (typeof row.resourceId === 'string') recordId = row.resourceId
    else if (typeof row.executionId === 'string') recordId = row.executionId
    else if (typeof row.sessionId === 'string') recordId = row.sessionId
    else if (typeof row.localTicketId === 'string') recordId = JSON.stringify([row.workflowId, row.localTicketId])
    else if (typeof row.decisionId === 'string') recordId = JSON.stringify([row.workflowId, row.decisionId])
    else if (typeof row.axisKey === 'string') recordId = JSON.stringify([row.workflowId, row.axisKey])
    else if (typeof row.workflowId === 'string') recordId = row.workflowId
  }
  return { tool: 'workflows_record', action: 'read', query: { kind: name, ...(recordId === undefined ? {} : { recordId }),
    ...(kind === 'task-reference-progress' && typeof row?.workflowId === 'string' ? { workflowId: row.workflowId } : {}), limit: 20 } }
}
function brief(value: unknown, query: QueryLocator | undefined, depth = 0, textBudget = FIELD_TEXT_BUDGET): unknown {
  const located = query === undefined ? {} : { query }
  if (typeof value === 'string') return value.length <= textBudget ? value : {
    // A truncated body keeps a fingerprint of the whole string: the visible prefix and length
    // alone cannot distinguish two different tails.
    text: value.slice(0, textBudget), truncated: true, originalChars: value.length, signature: currentSignature([value]), ...located,
  }
  if (value === null || typeof value !== 'object') return value
  if (depth >= 6) return { truncated: true, ...located }
  if (Array.isArray(value)) {
    const rows = value.slice(0, 8).map(entry => brief(entry, query, depth + 1, textBudget))
    // The shown prefix cannot identify the omitted tail; the digest covers the whole array.
    return rows.length === value.length ? rows : { rows, shown: rows.length, total: value.length, more: true, truncated: true, tailSignature: currentSignature(value), ...located }
  }
  const entries = Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
  const selected = entries.slice(0, 32)
  return { ...Object.fromEntries(selected.map(([key, entry]) => [key, brief(entry, query, depth + 1, textBudget)])),
    ...(selected.length < entries.length ? { truncated: true, totalFields: entries.length, fieldsSignature: currentSignature(entries.map(([key]) => key)), ...located } : {}) }
}
/** Compact non-security checksum of current rows, including details outside the text budget. */
function currentSignature(rows: readonly unknown[]): string {
  const value = canonical(rows)
  let a = 2166136261, b = 5381
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index)
    a = Math.imul(a ^ code, 16777619)
    b = Math.imul(b, 33) ^ code
  }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0')
}
/** Decision recovery never abbreviates opaque identifiers or adoptable option/epoch keys. */
function decisionRow(raw: Record<string, unknown>, query: QueryLocator | undefined, compact: false | 'body' | 'minimal' = false, supportStatusOnly = false): unknown {
  const value = raw.value as Record<string, unknown> | undefined
  const support = raw.recommendationSupport as ReturnType<typeof modelRecommendationOutcome>
  const { options, recommendation, addressee, ...body } = value ?? {}
  return { workflowId: raw.workflowId, decisionId: raw.decisionId, sourceRevision: raw.sourceRevision,
    ...(value === undefined ? {} : { value: compact ? {
      pending: value.pending, addressee, awaitingImplementation: value.awaitingImplementation,
      ...(compact === 'body' ? { question: brief(value.question, query, 0, 96),
        status: brief(value.status, query, 0, 96), result: brief(value.result, query, 0, 96) } : {}),
    } : { ...brief(body, query) as object, addressee, recommendation,
      ...(Array.isArray(options) ? { options: options.map(option => ({ key: option.key, label: brief(option.label, query) })) } : {}) } }),
    recommendationSupport: supportStatusOnly && support !== undefined ? { status: support.status } : support,
    ...(supportStatusOnly ? {} : { policySelection: raw.policySelection }),
    ...(compact ? { truncated: true, ...(compact === 'body' && raw.result !== undefined ? { result: brief(raw.result, query, 0, 96) } : {}) } : { source: brief(raw.source, query),
      ...(raw.references === undefined ? {} : { references: brief(raw.references, query) }),
      ...(raw.result === undefined ? {} : { result: brief(raw.result, query) }) }),
    ...(query === undefined ? {} : { query }) }
}
function category(rows: readonly unknown[], location: QueryLocator, counts: unknown = undefined, coverage = 'current'): unknown {
  const kind = String(location.kind)
  if (rows.length === 0) return coverage === 'current' ? [] : { coverage, ...(currentLocator(kind) === undefined ? {} : { query: currentLocator(kind) }) }
  // Keep the prior review allowance: shrinking it can hide a third short legacy
  // obligation even though its compatibility count is still shown. Other categories
  // retain the smaller allocation that reserves space for task references.
  const decision = kind === 'decisions' || kind === 'decision-only'
  // The host T page shares its allowance with the mandatory source and warning.
  const textBudget = decision ? 1850 : kind === 'ticket-window' ? CATEGORY_TEXT_BUDGET - 448 : CATEGORY_TEXT_BUDGET
  const query = currentLocator(kind)
  const shown: unknown[] = []
  const currentFactsSignature = currentSignature(rows)
  const envelope = (): unknown => ({ rows: shown, shown: shown.length, total: rows.length, more: shown.length < rows.length,
    ...(query === undefined ? {} : { query }), currentFactsSignature, ...(counts === undefined ? {} : { counts }) })
  for (let index = 0; index < rows.length; index++) {
    const raw = rows[index] as Record<string, unknown>
    const locator = currentLocator(kind, raw)
    if (kind === 'ticket-closeout' || kind === 'ticket-window') {
      // Held handles are opaque. If a row does not fit, omit it whole and keep the authorized page locator.
      shown.push({ ...raw, query: locator })
      if (canonical(envelope()).length > textBudget) shown.pop()
      continue
    }
    if (decision) {
      shown.push(decisionRow(raw, locator))
      if (canonical(envelope()).length <= textBudget) continue
      shown.pop()
      shown.push(decisionRow(raw, locator, 'body'))
      if (canonical(envelope()).length <= textBudget) continue
      shown.pop()
      // Prefer readable short business text, but never let it displace exact support.
      shown.push(decisionRow(raw, locator, 'minimal'))
      if (canonical(envelope()).length <= textBudget) continue
      shown.pop()
      shown.push(decisionRow(raw, locator, 'minimal', true))
      if (canonical(envelope()).length > textBudget) shown.pop()
      // An oversized opaque identity cannot be shortened into a different actionable ID.
      // Keep honest total/more and try subsequent rows rather than starving the category.
      continue
    }
    let row: unknown = { ...brief(raw, locator) as object, ...(locator === undefined ? {} : { query: locator }) }
    if (canonical(row).length > 1000) {
      // Keep a readable identifier/state while referring to the full authored payload.
      const keys = ['workflowId', 'localTicketId', 'decisionId', 'executionId', 'generation', 'resourceId', 'bindingId', 'observationId', 'sessionId', 'parentSessionId', 'sourceRevision', 'state', 'held', 'status', 'activity', 'outcome', 'observed', 'lane', 'cleanupDue',
        ...(kind === 'taskReferences' ? ['sourceEvidence', 'sourceState'] : [])]
      const value = raw.value !== null && typeof raw.value === 'object' ? raw.value as Record<string, unknown> : null
      const details = ['title', 'question', 'status', 'pending', 'awaitingImplementation', 'result', 'business', 'acceptance', 'outcome',
        ...(kind === 'taskReferences' ? ['label', 'locator', 'source', 'progress'] : [])]
      row = { ...Object.fromEntries(keys.filter(key => Object.hasOwn(raw, key)).map(key => [key, key.endsWith('Id') ? raw[key] : brief(raw[key], locator, 0, 96)])),
        ...(value ? { value: brief(Object.fromEntries(details.filter(key => Object.hasOwn(value, key)).map(key => [key, value[key]])), locator, 0, 96) } : {}),
        ...(typeof raw.result === 'string' ? { result: brief(raw.result, locator, 0, 96) } : {}),
        ...(kind === 'taskReferences' ? { source: brief(raw.source, locator, 0, 96) } : {}),
        ...(locator === undefined ? { truncated: true } : { truncated: true, query: locator }) }
    }
    shown.push(row)
    if (canonical(envelope()).length > textBudget) {
      shown.pop()
      // Skip an oversized first identity, but do not reformat the whole tail once the page is full.
      if (shown.length > 0) break
    }
  }
  return envelope()
}
/** Coverage is independent of row count: restricted/missing observations are never known-empty. */
function coverage(snapshot: ConsumptionSnapshot, scope: string, present = true): string {
  return snapshot.health.find(row => row.scope === scope && row.status !== 'current')?.status ?? (present ? 'current' : 'not-recorded')
}
/** A derived empty needs every input, not merely an allocated fallback array. */
function derivedCoverage(snapshot: ConsumptionSnapshot, own: string, dependencies: readonly (readonly [string, boolean])[], present: boolean): string {
  const ownCoverage = coverage(snapshot, own, present)
  if (ownCoverage !== 'current') return ownCoverage
  for (const [scope, available] of dependencies) {
    const status = coverage(snapshot, scope)
    if (status !== 'current') return status
    if (!available) return 'unknown'
  }
  return 'current'
}
/** Completed is an execution outcome only; associations with retained obligations stay actionable. */
function executionHasObligation(snapshot: ConsumptionSnapshot, row: NativeExecutionView): boolean {
  if (snapshot.resources.some(resource => resource.status !== 'retired' && resource.references.some(reference => reference.sessionId === row.sessionId))) return true
  if ((snapshot.nativeStops ?? []).some(stop => stop.sessionId === row.sessionId)) return true
  if ((snapshot.worktreeBindings ?? []).some(binding => binding.value.business.state !== 'cleaned'
    && [binding.value.plannedChildSessionId, binding.value.actualChildSessionId].includes(row.sessionId))) return true
  if ((snapshot.worktreeObservations ?? []).some(tree => tree.value.creatorSessionId === row.sessionId && tree.value.business.state !== 'cleaned')) return true
  const lane = row.lane
  if (lane === null || lane.workflowId === null) return false
  return (snapshot.pendingRelease ?? []).some(ticket => ticket.workflowId === lane.workflowId && lane.ticketIds.includes(ticket.localTicketId))
    || (snapshot.windows?.tickets ?? []).some(ticket => ticket.held && ticket.workflowId === lane.workflowId && lane.ticketIds.includes(ticket.localTicketId))
    || (snapshot.records?.decisions ?? []).some(decision => decision.workflowId === lane.workflowId
      && (decision.value.pending === true || decision.value.awaitingImplementation === true))
}
function actionableExecutions(snapshot: ConsumptionSnapshot): NativeExecutionView[] {
  const rows = snapshot.nativeExecutions ?? []
  const obligationsKnown = snapshot.records !== null && snapshot.windows !== null
    && snapshot.worktreeBindings !== undefined && snapshot.worktreeObservations !== undefined && snapshot.nativeStops !== undefined
    && ['records', 'windows', 'resources', 'worktree-bindings', 'worktree-observations', 'native-stops', 'native-executions'].every(scope => coverage(snapshot, scope) === 'current')
  const ordinary = (row: NativeExecutionView): boolean => obligationsKnown
    && row.activity !== 'running' && ['ended', 'disposed'].includes(row.state)
    && row.outcome === 'completed' && !executionHasObligation(snapshot, row)
  return sorted(rows.filter(row => !ordinary(row)), row => canonical([row.activity === 'running' ? 0 : row.outcome === null ? 2 : 1, row.sessionId]))
}
/** Only entries used by owner guidance affect its action key. A selected delegate
 * still needs a real Host registration. Missing selections retain the legacy defaults. */
function guidanceTools(snapshot: ConsumptionSnapshot) {
  const { tools } = snapshot.policy
  return { window: tools?.window !== false, assign: tools?.assign !== false, worktree: tools?.worktree !== false,
    team: snapshot.team?.role === 'lead' && snapshot.team.delivery !== undefined && tools?.team !== false,
    history: tools?.history !== false, delegate: tools?.delegate !== false && snapshot.delegateRegistered === true }
}
type GuidanceTools = ReturnType<typeof guidanceTools>

function nativeExecutionFacts(snapshot: ConsumptionSnapshot, important: readonly NativeExecutionView[], tools: GuidanceTools): unknown {
  const rows = snapshot.nativeExecutions ?? []
  const projected = category(important, { kind: 'nativeExecutions' }, undefined, coverage(snapshot, 'native-executions', snapshot.nativeExecutions !== undefined)) as { rows?: unknown[] }
  if (rows.length === 0) return projected
  return { ...projected, rows: projected.rows ?? [], shown: projected.rows?.length ?? 0, total: rows.length,
    more: (projected.rows?.length ?? 0) < rows.length, ordinaryEnded: rows.length - important.length,
    query: currentLocator('nativeExecutions'), detailsCoverage: 'live-current-only; recorded history is separate',
    ...(tools.history && snapshot.sessionId === snapshot.instance.ownerSessionId && snapshot.records?.scope.kind === 'coordinator'
      ? { historyQuery: { tool: 'workflows_history', action: 'query', query: { kind: 'native-execution', limit: 20 } } } : {}),
    currentFactsSignature: currentSignature(sorted(rows, row => row.sessionId)) }
}
interface OwnerSnapshot extends ConsumptionSnapshot {
  readonly hostTickets: boolean
  readonly tUsage?: Pick<WindowSnapshot['T'], 'used' | 'capacity'>
  readonly tSource?: Record<string, unknown>
  readonly tVersions?: unknown
}

const tWarning = "Reference only: non-authoritative, not real-time, may lag. Use the lead’s latest delivery document and matching checks; respect host denials. Never dispatch, wake, reserve or release based on this hint."
const readTime = (value?: number | null) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null

// Project before selecting notices, linked executions and equality keys. A hidden
// hold must not reappear as a pending release, a Team row or a reason to re-send.
function ownerSnapshot(snapshot: ConsumptionSnapshot): OwnerSnapshot {
  const { policy, windows, team, deliveryMap } = snapshot
  const { pendingRelease: _release, ticketCloseout: _closeout, ...rest } = snapshot
  const hidden: OwnerSnapshot = { ...rest, hostTickets: false, windows: windows && { ...windows, tickets: [] },
    ...(team?.role === 'lead' && { team: { role: 'lead', used: team.used } }) }
  if (!policy.workspaceVerified || !policy.collaborationEnabled || policy.windows.injectT !== true
    || snapshot.authorizationScope?.kind === 'assigned' || snapshot.records?.scope.kind === 'assigned'
    || windows?.scope.kind === 'assigned') return hidden
  const origin = { capacity: 'host window configuration', warning: tWarning }
  if (deliveryMap === undefined) {
    const source = { ...origin, used: 'host window snapshot' }
    if (!windows || windows.scope.kind !== 'coordinator' || coverage(snapshot, 'windows') !== 'current'
      || windows.T.used !== windows.tickets.filter(row => row.held).length) {
      return { ...hidden, tSource: { ...source, status: 'unknown' } }
    }
    return { ...snapshot, hostTickets: true, tUsage: windows.T,
      tSource: { ...source, revision: windows.revision ?? null, readAtMs: readTime(snapshot.windowReadAt) } }
  }
  // Copy only the authorized location and observation, never document rows or diagnostics.
  const { used, capacity } = deliveryMap
  const sources = deliveryMap.sources.map(({ source, batch, revision, status, readAt }) =>
    ({ source, batch, revision, status, readAt: readTime(readAt) }))
  const source = { ...origin, used: 'delivery document mapping', timestampUnit: 'unix-ms' }
  const tVersions = sources.map(({ source, batch, revision, status }) => [source, batch, revision, status])
  const fits = canonical({ ...source, sources }).length <= CATEGORY_TEXT_BUDGET
  if (!windows || windows.scope.kind !== 'coordinator' || !fits || !sources.length || used === null || !Number.isSafeInteger(used) || used < 0
    || sources.some(row => row.status !== 'current' || !row.source || !row.batch)) {
    return { ...hidden, tVersions, tSource: { ...source, status: 'unknown', ...(fits && { sources }) } }
  }
  return { ...hidden, tVersions, tSource: { ...source, sources }, tUsage: { used, capacity } }
}

function windowLimits({ hostTickets, policy, team }: OwnerSnapshot) {
  return { ...(hostTickets && { ticketWindowSize: policy.windows.ticketWindowSize }),
    ...(team?.role !== 'lead' && { runningSubagentLimit: policy.windows.runningSubagentLimit }) }
}

// Aggregate readiness can disclose a T overage even with the counts removed.
function windowStatus({ windows, hostTickets }: OwnerSnapshot) {
  return !hostTickets && (windows?.status === 'ready' || windows?.status === 'overcommitted') ? undefined : windows?.status
}

function facts(snapshot: OwnerSnapshot, important: readonly NativeExecutionView[], tickets: TicketClaimRows, closeout: readonly TicketCloseoutRow[] | undefined, tools: GuidanceTools) {
  const records = snapshot.records
  const windows = snapshot.windows
  const taskReferencesAvailable = records?.capabilities?.taskReferences === true && Array.isArray(records.taskReferences)
  const summary = records === null ? null : Object.fromEntries(Object.entries(records.summary).filter(([key]) => key !== 'taskReferenceProgressCounts'))
  const progress = records === null ? undefined : referenceProgressGroups(snapshot, records)
  return {
    sessionId: snapshot.sessionId,
    // Keep the warning and provenance in the facts, not the optional guidance prefix.
    tSource: snapshot.tSource,
    ...(snapshot.team?.role === 'lead' ? { team: { role: 'lead', used: snapshot.team.used, delivery: snapshot.team.delivery } } : {}),
    ...(closeout === undefined ? {} : { ticketCloseout: { ...category(closeout, { kind: 'ticket-closeout' }) as object, nativePendingCoverage: 'unknown' } }),
    instance: snapshot.instance, delegateRegistered: tools.delegate,
    policy: brief({ configRevision: snapshot.policy.configurationRevision, extensionEnabled: snapshot.policy.extensionEnabled, workspaceEnabled: snapshot.policy.workspaceEnabled,
      workspaceVerified: snapshot.policy.workspaceVerified, features: snapshot.policy.features,
      windows: windowLimits(snapshot),
      pendingDecisions: snapshot.policy.pendingDecisions, query: recordOverview,
      detailsSignature: currentSignature([snapshot.policy.sources]) }, recordOverview),
    records: records === null ? null : {
      decisions: category(sorted(records.decisions.filter(row => row.value.pending === true || row.value.awaitingImplementation === true), row => canonical([
        row.value.pending === true ? row.value.addressee?.kind === 'user' ? row.recommendationSupport?.status === 'candidate' ? 0 : 1 : 2 : 3,
        row.workflowId, row.decisionId])).map(row => ({ workflowId: row.workflowId, decisionId: row.decisionId, sourceRevision: row.revision, value: row.value,
          recommendationSupport: modelRecommendationOutcome(row.recommendationSupport), policySelection: selectionReference(row.policySelection), source: provenance(row) })), { kind: 'decisions' }),
      scope: brief(records.scope, recordOverview),
      capabilities: records.capabilities ?? null,
      ...(progress === undefined ? {} : { taskReferenceProgress: progress }),
      summary: { ...summary, totalTaskReferences: taskReferencesAvailable ? records.summary.totalTaskReferences ?? null : null,
        statusCounts: category(records.summary.statusCounts, { kind: 'status-summary' }) },
      workflows: category(sorted<InstrumentSnapshot['workflows'][number] | InstrumentCurrentSnapshot['workflows'][number]>(records.workflows, row => row.workflowId).map(row => ({ workflowId: row.workflowId, sourceRevision: row.revision, value: row.value, source: provenance(row) })), { kind: 'workflows' }),
      tickets: category(tickets, { kind: 'tickets' }),
      taskReferences: taskReferencesAvailable ? category(sorted<InstrumentSnapshot['taskReferences'][number] | InstrumentCurrentSnapshot['taskReferences'][number]>(records.taskReferences, row => canonical([row.workflowId, row.localTicketId]))
        .map(row => ({ workflowId: row.workflowId, localTicketId: row.localTicketId, sourceRevision: row.revision, value: row.value,
          source: provenance(row), sourceEvidence: 'authored', sourceState: 'unknown' })), { kind: 'taskReferences' }) : null },
    windows: windows === null ? null : { configRevision: windows.configurationRevision,
      status: windowStatus(snapshot), reason: brief(windows.reason, recordOverview), scope: brief(windows.scope, recordOverview),
      runtimeKnowledge: brief(windows.runtimeKnowledge, recordOverview), T: snapshot.tUsage,
      ...(snapshot.hostTickets && {
        tickets: category(sorted(windows.tickets.filter(row => row.held), ticketKey), { kind: 'ticket-window' }) }),
      ...(snapshot.team?.role === 'lead' ? { runningDiagnostic: { count: windows.S.used, countKnown: windows.S.countKnown } }
        : { S: { ...windows.S, byState: Object.fromEntries(Object.entries(windows.S.byState).filter(([state]) => state !== 'released')) } }),
      executions: category(sorted(windows.executions.filter(row => row.state !== 'released'), row => canonical([row.executionId, row.generation])), { kind: 'executions' }) },
    resources: category(sorted(snapshot.resources.filter(resourceContributesToConsumption), row => row.resourceId).map(resource => ({ resourceId: resource.resourceId,
      ownerInstanceId: resource.ownerInstanceId, identity: { path: resource.identity.path, ownership: resource.identity.ownership }, status: resource.status,
      business: resource.business, businessAuthorId: resource.businessAuthorId,
      references: sorted(resource.references, row => row.bindingId), diagnostic: resource.diagnostic,
      observation: { factsDigest: resource.actualCanRetire.facts?.digest ?? null, facts: resource.actualCanRetire.facts } })), { kind: 'resources' }, undefined, coverage(snapshot, 'resources')),
    contextConclusions: category(sorted(snapshot.contextConclusions ?? [], decisionKey).map(modelConclusion),
      { kind: 'decisions' }, undefined, coverage(snapshot, 'context-conclusions', snapshot.contextConclusions !== undefined)),
    worktreeRelations: category(sorted(snapshot.worktreeBindings ?? [], row => row.bindingId).map(row => ({
      bindingId: row.bindingId, sourceRevision: row.revision, value: row.value,
      source: { kind: row.source, author: row.author, recordedAt: row.recordedAt },
      ...(row.cleanupDue === undefined ? {} : { cleanupDue: row.cleanupDue }),
    })), { kind: 'worktree' }, { cleanupDue: (snapshot.worktreeBindings ?? []).filter(row => row.cleanupDue === true).length }, coverage(snapshot, 'worktree-bindings', snapshot.worktreeBindings !== undefined)),
    worktreeObservations: category(sorted(snapshot.worktreeObservations ?? [], row => canonical([row.recordedAt, row.observationId])).map(row => ({
      observationId: row.observationId, sourceRevision: row.revision, creatorSessionId: row.value.creatorSessionId, creatorActivity: row.creatorActivity,
      lane: row.lane, path: row.value.path, branch: row.value.branch, repositoryRoot: row.value.repositoryRoot,
      check: { state: row.value.check.state, coverage: row.value.check.facts === null ? 'unknown' : 'observed', detailsSignature: currentSignature([row.value.check]) },
      business: row.value.business, source: row.source, recordedAt: row.recordedAt,
    })), { kind: 'worktree-observations' }, { open: (snapshot.worktreeObservations ?? []).filter(row => row.value.business.state === 'open').length }, coverage(snapshot, 'worktree-observations', snapshot.worktreeObservations !== undefined)),
    nativeCount: snapshot.nativeCount ?? null,
    nativeStops: category(sorted(snapshot.nativeStops ?? [], row => row.sessionId), { kind: 'native-stops' }, undefined,
      snapshot.sessionId !== snapshot.instance.ownerSessionId || records?.scope.kind === 'assigned' || windows?.scope.kind === 'assigned' ? 'restricted'
        : derivedCoverage(snapshot, 'native-stops', [['windows', windows !== null]], snapshot.nativeStops !== undefined)),
    nativeExecutions: nativeExecutionFacts(snapshot, important, tools),
    ...(snapshot.hostTickets && { pendingRelease: category(sorted(snapshot.pendingRelease ?? [], ticketKey), { kind: 'pending-release' }, undefined,
      derivedCoverage(snapshot, 'pending-release', [['records', records !== null], ['windows', windows !== null]], snapshot.pendingRelease !== undefined)) }),
    capabilities: category(sorted(snapshot.capabilities, row => row.key), { kind: 'capabilities' }),
    health: category(sorted(snapshot.health, row => row.scope), { kind: 'health' }, {
      unknown: snapshot.health.filter(row => ['stale', 'unknown', 'unavailable', 'error', 'failed'].includes(row.status)).length }),
  }
}
/** Complete current claims, before paging/briefing. Audit chronology is not claim identity. */
function claim(row: { readonly value: unknown } & Parameters<typeof provenance>[0]): unknown {
  const source = 'provenance' in row ? row.provenance : row.history.at(-1)
  return { value: row.value, source: source === undefined ? null : { author: source.author, references: source.references } }
}
type ActionRecords = NonNullable<ConsumptionSnapshot['records']>
type ReferenceRow = ActionRecords['taskReferences'][number]
type ReferenceProgressStatus = 'not-started' | 'in-progress' | 'blocked' | 'delivered'
interface ReferenceProgress {
  readonly status: ReferenceProgressStatus
  readonly blocker?: { readonly reason: string; readonly owner: string; readonly resumeWhen: string }
  readonly author: InstrumentAuthor
  readonly recordedAt: number
}
const referenceProgress = (row: ReferenceRow): ReferenceProgress | undefined =>
  (row.value as ReferenceRow['value'] & { readonly progress?: ReferenceProgress }).progress
const hasReferenceProgress = (records: ActionRecords): boolean => records.capabilities?.taskReferences === true
  && (records.capabilities as { readonly taskReferenceProgress?: true }).taskReferenceProgress === true && Array.isArray(records.taskReferences)
const emptyProgressCounts = () => ({ unmarked: 0, 'not-started': 0, 'in-progress': 0, blocked: 0, delivered: 0 })
function referenceProgressCounts(rows: readonly ReferenceRow[]): ReturnType<typeof emptyProgressCounts> {
  const counts = emptyProgressCounts()
  for (const row of rows) counts[referenceProgress(row)?.status ?? 'unmarked']++
  return counts
}
function referenceProgressGroups(snapshot: ConsumptionSnapshot, records: ActionRecords) {
  if (!hasReferenceProgress(records)) return undefined
  const status = coverage(snapshot, 'records')
  if (status !== 'current') return { coverage: status, query: currentLocator('taskReferences') }
  const byWorkflow = new Map<string, ReferenceRow[]>()
  for (const row of records.taskReferences) {
    if (records.scope.kind === 'assigned' && (row.workflowId !== records.scope.workflowId || !records.scope.ticketIds.includes(row.localTicketId))) continue
    const group = byWorkflow.get(row.workflowId)
    if (group === undefined) byWorkflow.set(row.workflowId, [row])
    else group.push(row)
  }
  const groups = sorted([...byWorkflow].map(([workflowId, rows]) => ({ workflowId, counts: referenceProgressCounts(rows) })), row => row.workflowId)
  return { coverage: snapshot.taskReferenceProgressCoverage ?? 'local-current', scope: records.scope.kind, groups: category(groups, { kind: 'task-reference-progress' }) }
}
function referenceAction(row: ReferenceRow): unknown {
  const marker = referenceProgress(row)
  if (marker === undefined) return claim(row)
  const { recordedAt: _time, ...progress } = marker
  return claim({ ...row, value: { ...row.value, progress } })
}
const ticketKey = (row: { readonly workflowId: string; readonly localTicketId: string }): string => canonical([row.workflowId, row.localTicketId])
const decisionKey = (row: { readonly workflowId: string; readonly decisionId: string }): string => canonical([row.workflowId, row.decisionId])
function closeoutRows(snapshot: ConsumptionSnapshot): readonly TicketCloseoutRow[] | undefined {
  if (snapshot.sessionId !== snapshot.instance.ownerSessionId || !snapshot.policy.extensionEnabled || snapshot.policy.workspaceEnabled === false
    || [snapshot.authorizationScope, snapshot.windows?.scope, snapshot.records?.scope].some(scope => scope?.kind === 'assigned')
    || !snapshot.ticketCloseout?.length) return undefined
  return sorted(snapshot.ticketCloseout, row => canonical([row.runningCoverage === 'none' ? 0 : row.runningCoverage === 'unknown' ? 1 : 2, row.workflowId, row.localTicketId]))
}
// Share ordering and captured identities between bounded display and complete claim comparison.
function ticketClaimRows(rows: readonly ActionRecords['tickets'][number][]) {
  return sorted(rows.map(row => ({ workflowId: row.workflowId, localTicketId: row.localTicketId, sourceRevision: row.revision,
    value: row.value, source: provenance(row) })), ticketKey)
}
type TicketClaimRows = ReturnType<typeof ticketClaimRows>
const pendingDecision = ({ value }: ActionRecords['decisions'][number]): boolean => value.pending === true || value.awaitingImplementation === true
function recordActions(records: ActionRecords, inScope: (row: ActionRecords['tickets'][number] | ActionRecords['taskReferences'][number]) => boolean,
  relevant: (row: ActionRecords['decisions'][number]) => boolean, tickets = ticketClaimRows(records.tickets.filter(inScope))) {
  return {
    tickets: tickets.map(({ workflowId, localTicketId, value, source }) => [workflowId, localTicketId, value,
      source === null ? null : { author: source.author, references: source.references }]),
    taskReferences: records.capabilities?.taskReferences !== true || !Array.isArray(records.taskReferences) ? null
      : sorted<ActionRecords['taskReferences'][number]>(records.taskReferences.filter(inScope), ticketKey).map(row => [row.workflowId, row.localTicketId, referenceAction(row)]),
    taskReferenceProgress: hasReferenceProgress(records),
    // Pending/awaiting versions are actionable: exact-key adoption and follow-through must
    // not reuse an out-of-date version. The general ticket/report CAS is not this signal.
    decisions: sorted(records.decisions.filter(row => pendingDecision(row) && relevant(row)), decisionKey).map(row => ({
      workflowId: row.workflowId, decisionId: row.decisionId, revision: row.revision, creator: row.creator,
      claim: claim(row), recommendationSupport: modelRecommendationOutcome(row.recommendationSupport), policySelection: selectionReference(row.policySelection),
    })),
  }
}
type ContextConclusion = NonNullable<ConsumptionSnapshot['contextConclusions']>[number]
function modelConclusion({ policySelection, ...row }: ContextConclusion) {
  return { ...row, policySelection: selectionReference(policySelection) }
}
function conclusionActions(rows: readonly ContextConclusion[] | undefined, relevant: (row: ContextConclusion) => boolean) {
  return rows === undefined ? null : sorted(rows.filter(relevant), decisionKey).map(row => {
    const { sourceRevision: _, source, policySelection, ...rest } = row
    const conclusion = { ...rest, policySelection: selectionReference(policySelection) }
    if (source === null || typeof source !== 'object') return { ...conclusion, source }
    const { recordedAt: _time, ...evidence } = source as Record<string, unknown>
    return { ...conclusion, source: evidence }
  })
}

/** Compare recipient actions, never claims that historic messages are ours or still visible. */
function ownerActionKey(snapshot: OwnerSnapshot, resources: unknown, important: readonly NativeExecutionView[], tickets: TicketClaimRows,
  closeout: readonly TicketCloseoutRow[] | undefined, tools: GuidanceTools): string {
  const { records, windows } = snapshot
  const { extensionEnabled, workspaceEnabled, workspaceVerified, features, pendingDecisions } = snapshot.policy
  const isLead = snapshot.team?.role === 'lead'
  const delivery = snapshot.team?.role === 'lead' ? snapshot.team.delivery : undefined
  const linkedGenerations = new Map(delivery?.rows?.filter(row => row.taskId !== null).map(row => [ticketKey(row), row.generation]))
  const linked = linkedGenerations.size > 0
  const health = sorted(snapshot.health.filter(row => row.scope !== 'notifications'
    || !['current', 'pending', 'accepted'].includes(row.status)), row => row.scope)
  return canonical({
    team: !linked && snapshot.team?.role === 'lead' ? [snapshot.team.used, snapshot.teamToken] : null,
    delivery: delivery === undefined ? null : { owners: delivery.owners, review: delivery.review, waiting: delivery.waiting, candidates: delivery.candidates,
      rows: delivery.rows?.map(row => [row.workflowId, row.localTicketId, row.generation, row.taskId, row.ownerId,
        row.activity === 'owner-running' || row.activity === 'helper-running' ? 'visible-run' : row.activity,
        row.report?.value.state === 'progress' ? 'progress' : row.report]), omitted: delivery.omitted },
    policy: { extensionEnabled, workspaceEnabled, workspaceVerified, features, pendingDecisions,
      limits: !features.windows.requested ? null : windowLimits(snapshot) },
    tools,
    records: records === null ? null : { capabilities: records.capabilities,
      workflows: sorted<ActionRecords['workflows'][number]>(records.workflows, row => row.workflowId).map(row => [row.workflowId, claim(row)]),
      ...recordActions(records, () => true, () => true, tickets) },
    windows: windows === null ? null : { status: windowStatus(snapshot), reason: windows.reason,
      runtimeKnowledge: { known: windows.runtimeKnowledge.known, reason: windows.runtimeKnowledge.reason },
      T: snapshot.tUsage, tVersions: snapshot.tVersions,
      ...(snapshot.hostTickets && { tickets: sorted(windows.tickets.filter(row => row.held), ticketKey) }),
      S: isLead ? { ...(linked ? {} : { used: windows.S.used }), countKnown: windows.S.countKnown }
        : { capacity: windows.S.capacity, available: windows.S.available, used: windows.S.used,
          countKnown: windows.S.countKnown, countReason: windows.S.countReason },
      executions: sorted(windows.executions.filter(row => row.state !== 'released'), row => canonical([row.executionId, row.generation])) },
    resources, contextConclusions: conclusionActions(snapshot.contextConclusions, () => true),
    worktreeRelations: snapshot.worktreeBindings === undefined ? null
      : sorted(snapshot.worktreeBindings, row => row.bindingId).map(({ revision: _, recordedAt: _time, ...row }) => row),
    worktreeObservations: snapshot.worktreeObservations === undefined ? null : sorted(snapshot.worktreeObservations, row => row.observationId).map(row => {
      const { revision: _, recordedAt: _time, value: { check: { checkedAt: _checkTime, ...check }, ...value }, ...relation } = row
      return { ...relation, value: { ...value, check } }
    }),
    nativeStops: snapshot.nativeStops === undefined ? null : sorted(snapshot.nativeStops, row => row.itemId),
    nativeExecutionCoverage: coverage(snapshot, 'native-executions', snapshot.nativeExecutions !== undefined),
    nativeExecutions: important.filter(row => !linked || row.parentSessionId === snapshot.instance.ownerSessionId
      || row.outcome !== null && row.outcome !== 'completed' || executionHasObligation(snapshot, row)).map(({ recordedAt: _, ...row }) => row),
    // Coverage orders the display. Do not let that ordering undo owner/helper deduplication,
    // or drop run changes for other held tasks whose activity is absent from the linked rows.
    ticketCloseout: linked && closeout ? sorted(closeout, ticketKey).map(({ runningCoverage, ...row }) =>
      linkedGenerations.get(ticketKey(row)) === row.generation ? row : { ...row, runningCoverage }) : closeout,
    referenceProgressCoverage: records !== null && hasReferenceProgress(records) ? snapshot.taskReferenceProgressCoverage : undefined,
    pendingRelease: snapshot.pendingRelease === undefined ? null : sorted(snapshot.pendingRelease, ticketKey),
    capabilities: sorted(snapshot.capabilities, row => row.key), health,
  })
}

// A snapshot is historical at the next action boundary, even if its text is still visible.
const observationBoundary = 'Point-in-time only; use authoritative reads when the next action needs current facts.'
const overviewCall = `${recordOverview.tool}({"request":{"action":"${recordOverview.action}"}})`
const detailCall = 'workflows_record({request:{action:"detail",locator}})'
const assignedScopeRecovery = `For exact assigned scope, use the returned scopeDetail.locator, if present, in ${detailCall}.`
const referenceProgressGuidance = 'workflows_record set-task-progress: blocked and delivered are reports of stoppage and acceptance of the entire referenced task, not proof or a T release.'

/** One common decision protocol; only the presentation/wait fragments differ by preference. */
function decisionGuidance(snapshot: ConsumptionSnapshot): string {
  const p = snapshot.policy
  const mode = p.pendingDecisions.interactionMode
  const active = p.extensionEnabled && p.workspaceEnabled !== false && p.features.pendingDecisions.status === 'configured'
  if (!active) return 'Decision interaction preference: ' + mode + ' (inactive). Do not initiate new decision registration or follow earlier interaction-mode instructions; Preserve existing records, unresolved obligations and necessary closeout; do not self-enable.'
  const child = snapshot.sessionId !== snapshot.instance.ownerSessionId
  const team = snapshot.team?.role === 'lead'
  const channel = mode === 'async-decision'
    ? 'prefer the decision instrument; user replies through DSH native session messages' + (p.decisionOnly ? ' or the decision panel' : '')
    : child ? 'hand the user question back to the main agent under host restrictions; do not call a user-question tool forbidden to an owned child'
    : 'prefer an available native user-question tool'
  const waiting = mode === 'async-decision'
    ? 'use non-blocking registration without calling a blocking question tool to wait for the reply'
    : child ? 'let the main agent receive the answer through its permitted native question flow'
    : 'receive the answer through the native question flow'
  return 'Decision interaction preference: ' + mode + ' (active). New decisions: genuine unresolved user questions only, pending=true/addressee.kind=user. '
    + (p.decisionOnly ? '' : 'User decisions are not task logs; no self-question/answer ledger. ')
    + 'Ordinary flow applies unless the recommendation is currently adoptable: ' + channel + '; ' + waiting + '. '
    + 'Skip/cancel/silence is not approval. Native failure/cancel: keep unresolved, explain fallback; no retry loop. '
    + (p.decisionOnly ? '' : team ? 'Only the Lead uses the decision instrument in Team mode. ' : 'Owned children hand questions without a currently adoptable recommendation or recorded selection to the main agent. ')
    + 'Never claim registration after a failed write or silently enable a feature. Higher-priority/confirmation/host/task restrictions prevail.'
}

function recommendationGuidance(snapshot: ConsumptionSnapshot): string {
  const p = snapshot.policy
  if (!p.extensionEnabled || p.workspaceEnabled === false || p.features.pendingDecisions.status !== 'configured') return 'A recorded selection is historical evidence, not a new permission or a fresh user reply.'
  const tool = p.decisionOnly ? 'workflows_decision' : 'workflows_record'
  return 'Recommend an exact option key. A candidate is not a choice; ask again only if explicitly required. Reread the SAME decisionId via ' + tool + ' for the current candidate and business revision, not sourceRevision. Use adopt-decision-recommendation with the exact fields. A receipt is not a user reply or execution permission. Never reuse stale authority.'
}

function decisionOnlyProtocol(snapshot: ConsumptionSnapshot): string {
  return ['This decision summary supersedes earlier record instructions. ' + observationBoundary,
    decisionGuidance(snapshot),
    'Read current decisions with workflows_decision({request:{action:"read"}}); use returned locators with workflows_decision({request:{action:"detail",locator}}). [] means known empty.',
    snapshot.policy.features.pendingDecisions.status === 'configured'
      ? 'New question: workflows_decision({request:{action:"apply",command:{action:"put-decision",workflowId:"decisions",decisionId,operationId,expectedRevision,value:{question,status,pending:true,addressee:{kind:"user"}}}}}). Use a new operationId per change and current revisions.business for expectedRevision, not sourceRevision.'
      : 'For existing decisions only, use workflows_decision({request:{action:"apply",command}}) with action put-decision, a new operationId per change and current revisions.business for expectedRevision.',
    'Replies: update the SAME decisionId and workflowId with the question, status and source. Keep partial replies pending; pending=false only for explicit resolution. Use result.answer, result.source, result.included and result.excluded for structured replies. Agent reports are not user authorizations.',
    recommendationGuidance(snapshot),
  ].join('\n')
}

function referenceGuidance(snapshot: ConsumptionSnapshot, tools: GuidanceTools): string {
  const records = snapshot.records, p = snapshot.policy
  const sourceLimits = 'Task references are authored source/navigation reports; source state remains unknown without an authorized source observation. local-current is not source-current. totalTaskReferences differs from totalTickets/statusCounts; neither proves external totals/completion. '
  if (records?.capabilities?.taskReferences !== true || !Array.isArray(records.taskReferences)) return sourceLimits
    + 'Task-reference capability is unknown or unsupported here. Use an authorized current record read to check support; do not create mirrored business tickets as a fallback. Missing reference coverage is not a known zero.'
  const enabled = p.extensionEnabled && p.workspaceEnabled !== false && ['windows', 'ticketProgress', 'pendingDecisions'].some(key => p.features[key as 'windows' | 'ticketProgress' | 'pendingDecisions'].status === 'configured')
  if (!enabled) return sourceLimits + 'New task-reference registration is inactive; old references/closeout remain.'
  const purpose = (tools.assign || tools.delegate ? 'association/' : '') + (tools.window ? 'T/' : '') + 'instrument access'
  return sourceLimits + 'For ' + purpose + ', workflows_record put-task-reference accepts source+locator (empty workflow axes allowed). Task content and acceptance remain with the source. Ticketless native work needs no reference/T.'
}

function protocol(snapshot: OwnerSnapshot, closeout: boolean, tools: GuidanceTools): string {
  const p = snapshot.policy
  const managementOn = p.extensionEnabled && p.workspaceEnabled !== false
  const team = snapshot.team?.role === 'lead'
  const lines = ['Instrument state: current effective policy supersedes earlier instrument instructions.', observationBoundary,
    'Records are author reports, not program execution/S receipts or physical proof. Skills, user agreements and task documents govern business actions/questions.',
    team ? 'Team Lead: only the Lead can reassign native tasks and access global instrument records. Board edits do not wake agents. Native send_message is subject to Host admission; inbox acceptance is not proof of execution.'
      + ' T counts held task handles. Team used (M) counts distinct non-Lead owners of in-progress shared tasks; null means unknown. It is not S or proof of a particular task running. runningDiagnostic counts running descendants (S), a lower bound when countKnown is false, not available capacity.'
      : "Ordinary mode: when enabled, T and S are this session's configured limits. S is the host's live run status (running descendants, not idle residents). countKnown false means S.used is a stated lower bound with the total unknown. S.depth structures that count by edge distance: direct=1, deeper>=2, unknown=unmeasurable; sum=S.used, levels=exact distances, null=unavailable. S includes all depths; native activation capacity is shared and also counts idle residents. Host permissions prevail.",
    'Execution facts: native subagent lifecycle observation. Capability/health show coverage. Never infer clearance from status/count/hidden/links.',
    ...(managementOn || (snapshot.worktreeBindings?.length ?? 0) + (snapshot.worktreeObservations?.length ?? 0) + (snapshot.nativeExecutions?.length ?? 0) > 0 ? ['Worktree bindings differ from observations. A worktree observation lane is inferred from assignment/binding at read time; cleaned/notes are authored, and created-tree only proves that child created the tree. Detachment does not prove cleanup. Native execution lanes are inferred, not strong bindings or task-completion proof; header cwd is a recorded source value, not proof of the effective initial directory. Ended/completed proves neither business completion nor resource release.'] : ['A worktree observation lane is inferred; tree/cleanup reports are authored, not directory-use or physical cleanup proof.'])]
  if (snapshot.tVersions !== undefined) lines.push('Mapped T reflects delivery document phases, not host holds or permission to act. Window commands and queries concern separate host registrations.')
  else if (!snapshot.hostTickets) lines.push('Omitted T data does not mean zero holds.')
  if (closeout) lines.push('Held tasks: runningCoverage reports observed run associations (running, none or unknown), not assignment, completion or permission to resume. pendingDispatches counts verified managed dispatches awaiting execution; native inbox coverage is unknown.')
  lines.push(decisionGuidance(snapshot))
  if (snapshot.team?.role === 'lead' && snapshot.team.delivery !== undefined) lines.push(
    (tools.team ? 'workflows_team link requires the held T generation and current native task ID/revision. ' : '')
      + 'Team delivery reports are authored separately from live run evidence. A link grants no task access. Unlinked or unconfirmed rows, quiet runs and unknown coverage do not establish completion, blocking or permission to resume.')
  lines.push(recommendationGuidance(snapshot))
  lines.push(referenceGuidance(snapshot, tools))
  if (snapshot.records !== null && hasReferenceProgress(snapshot.records) && managementOn) lines.push(referenceProgressGuidance)
  if (managementOn || (snapshot.records?.decisions.length ?? 0) + (snapshot.contextConclusions?.length ?? 0) > 0) {
    lines.push('Replies: SAME decisionId + source; agent author stays agent. pending=false only for explicit resolution; partial replies stay pending; refusal/withdrawal is not approval.'
      + ' Answers preserve awaitingImplementation=true; no default new await. awaitingImplementationCount: raw compatibility markers, not unfinished tasks. Handoff is not completion.'
      + ' Clearing a marker requires an explicit change. Preserve result/included/excluded/contextConclusions, constraints and source references.'
      + ' Structured replies use result.answer/result.source/result.included/result.excluded (not top-level); legacy text/null remain valid.'
      + ' Applicability/exclusions are not authenticated approval or operation permission. Old agent/unspecified/no-addressee updates legal; OFF no new records.')
  } else lines.push('Legacy decisions: preserve pending/awaiting/result applicability and exclusions; no inferred clearance or new records.')
  if (managementOn && !team) {
    lines.push('Native enter_worktree/exit_worktree change the active checkout when available.'
      + (tools.assign ? ' workflows_assign grants instrument scope to an actual direct child, subject to ancestor permissions.' : '')
      + ' This instrument neither creates nor deletes trees; an observation never becomes a strong binding.'
      + (tools.worktree ? ' workflows_worktree update-observation records authored handling, not physical cleanup.' : ''))
    if (tools.delegate) lines.push('Opt-in workflows_delegate reports creation, binding and assignment separately. Explicit worktree binding requires nativeInitialChildCwd support and Host permission. If a delegate operation was accepted or its result is uncertain, do not create another child: keep the existing child, re-read its effects'
      + (tools.assign ? ' and use an explicit workflows_assign when assignment is needed' : '')
      + (tools.worktree ? '; reconcile only rechecks binding' : '')
      + '.')
  }
  lines.push('[] means known empty (shown=total=0, more=false); null/coverage are not zero. Authorized row queries; native rows live-only'
    + (tools.history ? ', history coordinator-only' : '') + '. OFF: keep obligations/closeout; no new records/self-enabling.',
    `${overviewCall} (no query): windows gives the T/S summary (null if unavailable); top-level scope applies to records and windows. For window rows, set request.query.kind to "window-ticket" or "window-execution".`,
    `Policy sources: use the returned policy.detail.locator, if present, in ${detailCall}. policy.detail is a response field, not a query kind.`)
  if (snapshot.records?.scope.kind === 'assigned' || snapshot.windows?.scope.kind === 'assigned') lines.push(assignedScopeRecovery)
  if (!p.extensionEnabled) lines.push('Management feature is OFF: existing records and execution facts remain.')
  else if (p.workspaceEnabled === false) lines.push('Management feature is OFF for this workspace: existing records and execution facts remain.')
  else if (p.features.windows.status === 'configured') {
    if (tools.window) {
      lines.push('Windows explicitly enabled: workflows_window records explicit T reserve/release/reacquire; release and reacquire require the current generation. Stale generations are ignored.')
      lines.push('Reference discipline: every handle used for T reserve/reacquire' + (tools.assign ? ' or instrument assignment' : '')
        + ' must already exist in this instrument as an authorized task reference or retained legacy ticket. workflows_window reserve rejects an unregistered handle'
        + (!team && tools.delegate ? ', and an opted-in workflows_delegate does too' : '')
        + '; the rejection names it. Do not mirror tickets for this.')
    } else {
      lines.push('Windows are configured. Missing observations are unknown.')
      if (tools.assign || tools.delegate) lines.push('Reference discipline: instrument assignment requires registered task references or retained legacy tickets. Do not mirror tickets for this.')
    }
    lines.push('Host T counts selected local task handles. Source completion and child outcomes do not release T or clear pending; T release is explicit, not business proof. S follows live program observations, not business labels or managed leases.')
  }
  else if (p.features.windows.status === 'disabled') lines.push('Windows are OFF: preserve existing execution facts and records.')
  else lines.push('Windows are unsupported for this policy: usage coverage remains explicit in capabilities; missing facts are not known/free slots.')
  return lines.join('\n')
}
/** Current notices are deliberately after all policy guidance, inside the same owned snapshot. */
function currentNotices(snapshot: ConsumptionSnapshot, tools: GuidanceTools): string {
  const lines: string[] = []
  // Counts and identities live once in facts. Notices describe observations, not dispositions.
  if ((snapshot.pendingRelease ?? []).length > 0) lines.push('T pending release: pendingRelease reflects authored terminal markers. T stays held until explicit release; no business completion inferred.'
    + (tools.window ? ' workflows_window release requires the exact workflowId/localTicketId/generation.' : ''))
  if ((snapshot.nativeStops ?? []).length > 0) lines.push('Native child outcomes: nativeStops includes abnormal or unobservable endings; unknown/unobservable is not a cause. Items clear only on a new run or published end, not a business report.')
  const delivery = snapshot.team?.role === 'lead' ? snapshot.team.delivery : undefined
  if (delivery?.review === null || delivery?.rows?.some(row => row.activity === 'unknown'))
    lines.push('Team review: task or run coverage is unknown.')
  if (delivery?.rows?.some(row => row.activity === 'unlinked' || row.activity === 'assigned-unconfirmed' && row.report === null))
    lines.push('Team review: a held task is unlinked or its assignment is unconfirmed.')
  if (delivery?.rows?.some(row => row.activity === 'no-visible-run' && (row.report === null || row.report.value.state === 'progress')))
    lines.push('Team review: a linked owner has no visible run.' + (tools.team ? ' No current waiting or candidate report is visible for that task.' : ''))
  return lines.length === 0 ? 'No current notices in this projection.' : lines.join('\n')
}

type AssignedScope = Extract<InstrumentScope, { kind: 'assigned' }>
function workerScope(snapshot: ConsumptionSnapshot): AssignedScope | null {
  const scopes = [snapshot.authorizationScope, snapshot.records?.scope, snapshot.windows?.scope].filter(scope => scope !== undefined)
  const first = scopes[0]
  if (first?.kind !== 'assigned' || first.workflowId === null || first.ticketIds.length === 0) return null
  const tickets = new Set(first.ticketIds)
  return scopes.every(scope => scope.kind === 'assigned' && scope.workflowId === first.workflowId
    && new Set(scope.ticketIds).size === tickets.size && scope.ticketIds.every(ticket => tickets.has(ticket))) ? first : null
}

const workerEncoder = new TextEncoder()
const workerBytes = (value: unknown): number => workerEncoder.encode(JSON.stringify(value)).byteLength
/** Each section reserves space for its omission count, signature and authorized current query.
 * Large opaque identifiers are omitted, never turned into a different actionable ID. */
function workerPage<T>(rows: readonly T[], budget: number, excerpt: (row: T) => unknown,
  query?: QueryLocator, handle?: (row: T) => unknown) {
  const page = { rows: [] as unknown[], omitted: rows.length, ...(query === undefined ? {} : { query }),
    ...(rows.length === 0 ? {} : { signature: currentSignature(rows) }) }
  for (const row of rows) {
    page.rows.push(excerpt(row)); page.omitted--
    if (workerBytes(page) <= budget) continue
    if (handle !== undefined) {
      page.rows[page.rows.length - 1] = handle(row)
      if (workerBytes(page) <= budget) continue
    }
    page.rows.pop(); page.omitted++
  }
  return page
}

function workerPartition(snapshot: ConsumptionSnapshot) {
  const scope = workerScope(snapshot)
  if (scope === null) return null
  const assigned = new Set(scope.ticketIds)
  const inScope = (row: { readonly workflowId: string; readonly localTicketId: string }): boolean =>
    row.workflowId === scope.workflowId && assigned.has(row.localTicketId)
  const relevant = (workflowId: string, tickets?: readonly string[]): boolean =>
    workflowId === scope.workflowId && tickets !== undefined && tickets.length > 0 && tickets.every(ticket => assigned.has(ticket))
  return { scope, inScope, relevant, ticketIds: [...assigned].sort() }
}
type WorkerPartition = ReturnType<typeof workerPartition>
function workerActionKey(snapshot: ConsumptionSnapshot, partition: WorkerPartition): string {
  if (partition === null) return canonical({ assignment: null })
  const { scope, ticketIds, inScope, relevant } = partition
  const records = snapshot.records
  return canonical({ assignment: { workflowId: scope.workflowId, ticketIds },
    records: records === null ? null : recordActions(records, inScope, row => relevant(row.workflowId, row.value.ticketIds)),
    referenceProgressCoverage: records !== null && hasReferenceProgress(records) ? snapshot.taskReferenceProgressCoverage : undefined,
    contextConclusions: records === null ? null : conclusionActions(snapshot.contextConclusions,
      row => relevant(row.workflowId, row.ticketIds) && (row.result !== null || row.policySelection !== undefined)),
  })
}
function withGuidance(protocol: string, facts: string) {
  const guidance = protocol + '\n'
  return { guidance, text: guidance + facts }
}

function workerText(snapshot: ConsumptionSnapshot, partition: WorkerPartition) {
  const guidance = 'Assigned worker instrument state: current task scope only. Follow task sources, user agreements and Host permissions. References are authored navigation, not source status; summaries are not approval, task completion or cleanup proof. Hand user questions back to the main agent unless explicitly authorized. This snapshot is a point-in-time observation, not a substitute for native validation. '
  const readGuidance = 'Use workflows_record read only when your next action needs current authorized detail.'
  if (partition === null) return withGuidance(guidance + readGuidance, '{"assignment":null,"records":null}')
  const { scope, ticketIds, inScope, relevant } = partition
  const records = snapshot.records
  const marked = records !== null && hasReferenceProgress(records)
  const referenceRows = (records?.taskReferences ?? []).filter(inScope)
  // Section limits account for serialized UTF-8, including escaping; the fixed header/keys
  // and all section budgets below together stay below 4 KiB.
  const assignmentBudget = 540
  const workflowBytes = workerBytes(scope.workflowId) + 16
  const assignedTickets = () => {
    const { rows, ...more } = workerPage(ticketIds, assignmentBudget - workflowBytes, ticketId => ticketId)
    return { workflowId: scope.workflowId, ticketIds: rows, ...more }
  }
  const assignment = workflowBytes < assignmentBudget - 90
    ? assignedTickets()
    : { workflowIdOmitted: true, omitted: ticketIds.length, signature: currentSignature([scope.workflowId, ticketIds]) }
  const simple = <T extends Record<string, unknown>>(row: T): unknown => ({ ...brief(row, undefined, 0, 80) as object,
    ...(row.localTicketId === undefined ? {} : { localTicketId: row.localTicketId }),
    ...(row.decisionId === undefined ? {} : { decisionId: row.decisionId }) })
  const tickets = sorted((records?.tickets ?? []).filter(inScope).map(row => ({ localTicketId: row.localTicketId,
    sourceRevision: row.revision, title: row.value.title, statuses: row.value.statuses, summary: row.value.summary, disposition: row.value.disposition,
  })), row => row.localTicketId)
  const hasReferences = records?.capabilities?.taskReferences === true && Array.isArray(records.taskReferences)
  const references = hasReferences ? sorted(referenceRows.map(row => ({ localTicketId: row.localTicketId,
    sourceRevision: row.revision, label: row.value.label, locator: row.value.locator, sourceKind: row.value.source.kind,
    ...(marked ? { progress: referenceProgress(row) } : {}),
  })), row => row.localTicketId) : null
  const obligations = sorted((records?.decisions ?? []).filter(row => relevant(row.workflowId, row.value.ticketIds)
    && (row.value.pending === true || row.value.awaitingImplementation === true)).map(row => ({
      decisionId: row.decisionId, sourceRevision: row.revision, ticketIds: [...row.value.ticketIds!].sort(),
      pending: row.value.pending === true, awaitingImplementation: row.value.awaitingImplementation === true,
      question: row.value.question, status: row.value.status, addressee: row.value.addressee?.kind, result: row.value.result,
      recommendationStatus: row.recommendationSupport?.status, selection: selectionReference(row.policySelection),
    })), row => canonical([row.pending ? 0 : 1, row.decisionId]))
  const conclusions = records === null || snapshot.contextConclusions === undefined ? null
    : sorted(snapshot.contextConclusions.filter(row => relevant(row.workflowId, row.ticketIds) && (row.result !== null || row.policySelection !== undefined)).map(row => ({
      decisionId: row.decisionId, sourceRevision: row.sourceRevision, ticketIds: [...row.ticketIds!].sort(),
      result: row.result, selection: selectionReference(row.policySelection),
    })), row => row.decisionId)
  // Task scope does not authorize the worktree registry. The native per-agent context
  // already carries its working directory; do not copy coordinator associations here.
  const ticketHandle = (row: { localTicketId: string }) => ({ localTicketId: row.localTicketId, excerptOmitted: true })
  const decisionHandle = (row: { decisionId: string }) => ({ decisionId: row.decisionId, excerptOmitted: true })
  const recovery = assignment.omitted > 0 ? `${overviewCall} returns your scope. ${assignedScopeRecovery}` : readGuidance
  const progressCoverage = coverage(snapshot, 'records')
  const progress = !marked ? undefined : progressCoverage !== 'current' ? { coverage: progressCoverage } :
    { coverage: snapshot.taskReferenceProgressCoverage ?? 'local-current', counts: referenceProgressCounts(referenceRows) }
  return withGuidance(guidance + (marked ? referenceProgressGuidance + ' ' : '') + recovery, JSON.stringify({ assignment,
    records: records === null ? null : {
      tickets: workerPage(tickets, 600, simple, currentLocator('tickets'), ticketHandle),
      ...(progress === undefined ? {} : { taskReferenceProgress: progress }),
      taskReferences: references === null ? null : workerPage(references, 550, simple, currentLocator('taskReferences'), row => ({ ...ticketHandle(row), status: row.progress?.status })),
      obligations: workerPage(obligations, marked ? 650 : 745, simple, currentLocator('decisions'), decisionHandle),
      contextConclusions: conclusions === null ? null : workerPage(conclusions, marked ? 500 : 585, simple, currentLocator('decisions'), decisionHandle),
    },
  }))
}

const factsHeader = 'Current runtime facts (null means unavailable/unknown, not zero):\n'
const unhealthyStatus = (status: string): boolean => ['stale', 'unknown', 'unavailable', 'error', 'failed'].includes(status)

/** Reconstruct transient recommendations and T from the next authorized read,
 * never from a summary (which could outlive this workspace or its opt-in).
 * Only call for an exact owned snapshot; original messages and authored choices are preserved. */
export function projectDecisionSnapshotForCompaction(text: string): string | undefined {
  const header = text.lastIndexOf(factsHeader)
  if (header < 0) return undefined
  const start = header + factsHeader.length, json = text.slice(start)
  try {
    const facts = JSON.parse(json) as {
      records?: { decisions?: { rows?: { recommendationSupport?: { status?: string } }[] } }
      windows?: Record<string, unknown>; policy?: { windows?: Record<string, unknown> }; team?: Record<string, unknown>
    } | null
    if (!facts || typeof facts !== 'object') return undefined
    const rows = facts.records?.decisions?.rows
    let changed = false
    if (Array.isArray(rows)) for (const row of rows) if (row?.recommendationSupport?.status === 'candidate') {
      delete row.recommendationSupport
      changed = true
    }
    // Match specific owned fields, including pre-opt-in layouts. Never search
    // inside ticket content, answers, native observations or user prose.
    const omit = (row: Record<string, unknown> | undefined, ...keys: string[]) => {
      if (!row || typeof row !== 'object') return
      for (const key of keys) if (Object.hasOwn(row, key)) { delete row[key]; changed = true }
    }
    omit(facts, 'tSource', 'ticketCloseout', 'pendingRelease')
    omit(facts.policy?.windows, 'ticketWindowSize', 'injectT')
    omit(facts.team, 'delivery')
    omit(facts.windows, 'T', 'tickets')
    if (facts.windows?.status === 'overcommitted' || facts.windows?.status === 'ready') omit(facts.windows, 'status')
    if (!changed) return undefined
    const prefix = text.slice(0, start).split('\n').filter(line => !line.startsWith('T pending release:')
      && !line.startsWith('Team review:') && !line.startsWith('Held tasks:')).join('\n')
    return prefix + JSON.stringify(facts)
  } catch { return undefined }
}

/** Select decision data before either paging or comparing actions. The full snapshot may
 * contain historical links, other ledgers and viewer state even when they are disabled. */
function decisionOnlyProjection(snapshot: ConsumptionSnapshot) {
  const { ownerDecisionPolicy } = snapshot
  const records = coverage(snapshot, 'records') === 'current' ? snapshot.records : null
  const policy = { decisionOnly: true, pendingDecisions: snapshot.policy.pendingDecisions,
    ...(snapshot.policy.features.pendingDecisions.status === 'configured' ? {} : { registrationEnabled: false }) }
  const decisions = sorted((records?.decisions ?? []).filter(row => row.value.pending === true && row.value.addressee?.kind === 'user'),
    row => canonical([row.recommendationSupport?.status === 'candidate' ? 0 : 1, row.workflowId, row.decisionId])).map(row => {
    const { question, status, pending, addressee, options, recommendation, context, impact, result } = row.value
    return { workflowId: row.workflowId, decisionId: row.decisionId, sourceRevision: row.revision,
      value: { question, status, pending, addressee, options, recommendation, context, impact, result },
      recommendationSupport: modelRecommendationOutcome(row.recommendationSupport), policySelection: selectionReference(row.policySelection), source: provenance(row) }
  })
  // A reply or an adopted selection remains meaningful in its own right. Never turn a
  // follow-through flag into an answer, or let an old answer crowd out a new question.
  const replies = new Map<string, ContextConclusion>()
  for (const row of snapshot.contextConclusions ?? []) {
    const { workflowId, decisionId, sourceRevision, result, source, references, policySelection } = row
    replies.set(decisionKey(row), { workflowId, decisionId, sourceRevision, result, source,
      ...(references && { references }), ...(policySelection && { policySelection }) })
  }
  for (const row of records?.decisions ?? []) {
    if (row.value.pending === true || (row.value.result == null && row.policySelection === undefined)) {
      replies.delete(decisionKey(row))
      continue
    }
    replies.set(decisionKey(row), { workflowId: row.workflowId, decisionId: row.decisionId, sourceRevision: row.revision,
      result: row.value.result ?? null, source: provenance(row), ...(row.policySelection && { policySelection: row.policySelection }) })
  }
  const answers = sorted([...replies.values()], decisionKey).sort((a, b) => b.sourceRevision - a.sourceRevision)
  const summary = records === null ? null : { pendingUserDecisionCount: records.summary.pendingUserDecisionCount }
  const facts = { policy, records: records === null ? null : { summary,
    decisions: category(decisions, { kind: 'decision-only' }), answers: category(answers.map(modelConclusion), { kind: 'decision-only' }) } }
  const actionKey = canonical({ policy, summary, decisions,
    answers: records === null ? null : conclusionActions(answers, () => true) })
  const unhealthy = records === null || ownerDecisionPolicy?.status === 'unknown'
  return { ...withGuidance(decisionOnlyProtocol(snapshot), factsHeader + JSON.stringify(facts)), actionKey, unhealthy }
}

function render(input: ConsumptionSnapshot, owner: boolean) {
  if (input.policy.decisionOnly) return decisionOnlyProjection(input)
  const unhealthy = input.health.some(row => unhealthyStatus(row.status))
  if (!owner) {
    const partition = workerPartition(input)
    return { ...workerText(input, partition), actionKey: workerActionKey(input, partition), unhealthy }
  }
  const snapshot = ownerSnapshot(input)
  const important = actionableExecutions(snapshot), tickets = ticketClaimRows(snapshot.records?.tickets ?? [])
  const closeout = closeoutRows(snapshot), tools = guidanceTools(snapshot)
  const projection = facts(snapshot, important, tickets, closeout, tools)
  const tail = 'Current runtime notices:\n' + currentNotices(snapshot, tools) + '\n' + factsHeader + JSON.stringify(projection)
  return { ...withGuidance(protocol(snapshot, closeout !== undefined, tools), tail), actionKey: ownerActionKey(snapshot, projection.resources, important, tickets, closeout, tools), unhealthy }
}

function diagnostic(reason: string, captured: boolean, decisionOnly: boolean): string {
  const code = /^[a-z][a-z0-9-]{0,63}$/.test(reason) ? reason : 'snapshot-read-failed'
  if (decisionOnly) return `Decision state ${captured ? 'stale' : 'unknown'}: ${code}. No current decisions asserted. Read with workflows_decision({request:{action:"read"}}).`
  return `Instrument state ${captured ? 'stale' : 'unknown'}: ${code}. No current facts are asserted. Prior facts are not current capacity, completion or release proof. Accepted business input is retained; use workflows_record read for current authorized details.`
}

/** A parent consumption seam; it owns neither native admission nor message delivery. */
export class InstrumentConsumption {
  readonly #options: ConsumptionOptions
  readonly #timeoutMs: number
  readonly #maxPending: number
  readonly #commits = new Map<string, Set<Commit>>()
  readonly #overflow = new Map<string, { pending: number }>()
  readonly #cache = new Map<string, Cached>()
  readonly #flights = new Map<string, { latest: number; active: number }>()
  readonly #cacheMax = 64
  #sequence = 0
  constructor(options: ConsumptionOptions) {
    this.#timeoutMs = bounded(options.timeoutMs, 1000, 10000, 'timeoutMs')
    this.#maxPending = bounded(options.maxPendingCommits, 1024, 65536, 'maxPendingCommits')
    this.#options = Object.freeze({ ...options })
    options.bindProgram?.(Object.freeze({ trackCommit: (instanceId: string, commit: Promise<unknown>): void => this.#track(instanceId, commit) }))
  }
  /** Bounded insertion-ordered cache: a long-lived host must not retain one text per session ever seen. */
  #store(key: string, entry: Cached): void {
    this.#cache.delete(key)
    this.#cache.set(key, entry)
    while (this.#cache.size > this.#cacheMax) this.#cache.delete(this.#cache.keys().next().value as string)
  }
  #track(instanceId: string, promise: Promise<unknown>): void {
    if (typeof instanceId !== 'string' || !instanceId.trim()) throw new TypeError('commit requires a trusted instance ID')
    let commits = this.#commits.get(instanceId)
    if (!commits) { commits = new Set(); this.#commits.set(instanceId, commits) }
    if (commits.size >= this.#maxPending) {
      let overflow = this.#overflow.get(instanceId)
      if (!overflow) { overflow = { pending: 0 }; this.#overflow.set(instanceId, overflow) }
      overflow.pending++
      // Retain unknown until untracked work settles; observe rejection without cancelling it.
      const state = overflow
      void Promise.resolve(promise).then(() => { state.pending-- }, () => { state.pending-- })
      return
    }
    const entries = commits
    const commit: Commit = { done: Promise.resolve(), failed: false }
    entries.add(commit) // synchronous registration precedes any parent capture
    commit.done = Promise.resolve(promise).then(() => {
      entries.delete(commit)
      if (entries.size === 0 && this.#commits.get(instanceId) === entries) this.#commits.delete(instanceId)
    }, () => { commit.failed = true })
  }
  /** Last prepared projection for this identity, including degraded text whose retry is still
   * pending. Fresh is true only for a verified snapshot; degraded text never replays as current. */
  prepared(identity: ConsumptionIdentity): { readonly text: string; readonly guidance?: string; readonly fresh: boolean; readonly failed: boolean; readonly reason?: string; readonly actionKey?: string } | null {
    const cached = this.#cache.get(cacheKey(checkedIdentity(identity)))
    return cached === undefined ? null : { text: cached.text, ...(cached.guidance && { guidance: cached.guidance }), fresh: cached.valid, failed: cached.failed, ...(cached.reason === undefined ? {} : { reason: cached.reason }),
      ...(cached.actionKey === undefined ? {} : { actionKey: cached.actionKey }) }
  }
  /** A stale notice for this exact identity, or null when no snapshot was captured. */
  degraded(identity: ConsumptionIdentity, reason: string): string | null {
    const cached = this.#cache.get(cacheKey(checkedIdentity(identity)))
    return cached?.captured === true ? diagnostic(reason, true, cached.decisionOnly) : null
  }
  cachedText(identity: ConsumptionIdentity): string | null {
    const cached = this.#cache.get(cacheKey(checkedIdentity(identity)))
    return cached?.valid ? cached.text : null
  }
  async readForConsumption(input: ConsumptionIdentity, signal?: AbortSignal, forceProjection = false): Promise<ConsumptionResult> {
    signal?.throwIfAborted()
    const identity = checkedIdentity(input)
    const key = cacheKey(identity)
    const owner = identity.sessionId === identity.ownerSessionId
    if (identity.decisionOnly && !owner) return { text: null, freshness: 'unavailable' }
    const sequence = ++this.#sequence
    const flight = this.#flights.get(key) ?? { latest: sequence, active: 0 }
    flight.latest = sequence; flight.active++
    this.#flights.set(key, flight)
    // Freeze a frontier once. New commits, other instances and child lifetimes are not awaited.
    const frontier = [...(this.#commits.get(identity.instrumentInstanceId) ?? [])]
    const overflow = this.#overflow.has(identity.instrumentInstanceId)
    const controller = new AbortController()
    const started = performance.now()
    let stage: Extract<ConsumptionTiming, { mode: 'refresh' }>['stage'] = 'frontier'
    let outcome: Extract<ConsumptionTiming, { mode: 'refresh' }>['outcome'] = 'degraded'
    let frontierEnd: number | undefined, entered: number | undefined, projected: number | undefined, readEnd: number | undefined, verified: number | undefined, budgetFired: number | undefined
    let requeuedAt: number | undefined, extraQueueMs = 0
    const timing: ConsumptionReadTiming = {
      enterQueue: () => {
        if (controller.signal.aborted) return
        const now = performance.now()
        entered ??= now
        if (requeuedAt !== undefined) { extraQueueMs += now - requeuedAt; requeuedAt = undefined }
        stage = 'projection'
      },
      requeue: () => { if (!controller.signal.aborted) { requeuedAt = performance.now(); stage = 'queue' } },
      finishProjection: () => { if (!controller.signal.aborted) { projected ??= performance.now(); stage = 'reader' } },
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    let rejectStop: (reason: unknown) => void = () => {}
    const stopped = new Promise<never>((_, reject) => { rejectStop = reject })
    const onAbort = (): void => { controller.abort(signal?.reason); rejectStop(signal?.reason) }
    signal?.addEventListener('abort', onAbort, { once: true })
    timer = setTimeout(() => {
      budgetFired = performance.now()
      const error = new ConsumptionFailure('consumption-timeout')
      controller.abort(error); rejectStop(error)
    }, this.#timeoutMs)
    const read = async (): Promise<ConsumptionSnapshot> => {
      await Promise.all(frontier.map(commit => commit.done))
      controller.signal.throwIfAborted()
      if (overflow) throw new ConsumptionFailure('commit-frontier-overflow')
      if (frontier.some(commit => commit.failed)) throw new ConsumptionFailure('durability-commit-failed')
      frontierEnd = performance.now()
      stage = 'queue'
      // The runtime builds a deeply frozen snapshot and no consumer mutates it, so the read is
      // detached by construction: cloning 100+ KB of rows on every assembly pass bought nothing.
      const snapshot = await this.#options.readSnapshot(identity, controller.signal, timing, forceProjection)
      controller.signal.throwIfAborted()
      readEnd = performance.now(); stage = 'verify'
      verify(snapshot, identity)
      verified = performance.now()
      return snapshot
    }
    try {
      const snapshot = await Promise.race([read(), stopped])
      signal?.throwIfAborted()
      const previous = this.#cache.get(key)
      if (sequence !== flight.latest) throw new ConsumptionFailure('superseded-read')
      stage = 'render'
      const decisionOnly = snapshot.policy.decisionOnly === true
      if ((snapshot.team !== undefined && (snapshot.team.role !== 'lead' || !owner))
        || (identity.decisionOnly !== undefined && identity.decisionOnly !== decisionOnly) || (decisionOnly &&
          (!owner || !snapshot.policy.collaborationEnabled
            || snapshot.authorizationScope?.kind === 'assigned' || snapshot.records?.scope.kind === 'assigned'))) {
        this.#cache.delete(key)
        return { text: null, freshness: 'unavailable' }
      }
      const { text, guidance, actionKey, unhealthy } = render(snapshot, owner)
      // Notices such as pending release can change without changing the facts JSON. Compare
      // the complete representation so adding or clearing an obligation is never consumed.
      const changed = !previous?.valid || previous.text !== text
      // A late older read cannot regress a newer projection/cache. Unknown details are
      // still returned, but a degraded snapshot cannot be replayed as fresh context.
      this.#store(key, { text, guidance, actionKey, decisionOnly, captured: true, valid: !unhealthy, failed: false })
      outcome = unhealthy ? 'degraded' : 'current'
      return { text: changed ? text : null, guidance, actionKey, snapshot, freshness: unhealthy ? 'stale' : 'current', ...(unhealthy ? { reason: 'snapshot-health-degraded' } : {}) }
    } catch (error) {
      if (signal?.aborted) outcome = 'cancelled'
      signal?.throwIfAborted() // exact caller reason; never convert cancellation into a diagnostic
      const cached = this.#cache.get(key)
      const decisionOnly = identity.decisionOnly ?? cached?.decisionOnly ?? false
      if (sequence !== flight.latest) { outcome = 'superseded'; return { text: diagnostic('superseded-read', false, decisionOnly), freshness: 'unavailable', reason: 'superseded-read' } }
      const reason = error instanceof ConsumptionFailure ? error.reason : 'snapshot-read-failed'
      if (reason === 'consumption-timeout') outcome = 'timeout'
      const captured = cached?.captured === true
      // A short diagnostic replaces the prior body. Never duplicate old facts, and invalidate
      // the entry so a successful retry can re-establish the current baseline.
      const text = diagnostic(reason, captured, decisionOnly)
      this.#store(key, { text, captured, decisionOnly, valid: false, failed: true, reason })
      if (reason === 'durability-commit-failed') {
        const commits = this.#commits.get(identity.instrumentInstanceId)
        for (const commit of frontier) if (commit.failed) commits?.delete(commit)
        if (commits?.size === 0) this.#commits.delete(identity.instrumentInstanceId)
      }
      if (overflow && this.#overflow.get(identity.instrumentInstanceId)?.pending === 0) this.#overflow.delete(identity.instrumentInstanceId)
      return { text, freshness: captured ? 'stale' : 'unavailable', reason }
    } finally {
      if (--flight.active === 0) this.#flights.delete(key)
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      if (this.#options.onTiming) {
        const ended = performance.now(), ms = (duration: number) => Math.max(0, Math.round(duration))
        const span = (from: number | undefined, to?: number) => from === undefined ? null : ms((to ?? ended) - from)
        const elapsedMs = ms(ended - started), budgetWall = budgetFired ?? verified ?? ended
        const queueWaitMs = frontierEnd === undefined ? null : ms((entered ?? readEnd ?? ended) - frontierEnd
          + extraQueueMs + (requeuedAt === undefined ? 0 : ended - requeuedAt))
        const projectionMs = entered === undefined ? null : ms((requeuedAt ?? projected ?? readEnd ?? ended) - entered - extraQueueMs)
        const sample: ConsumptionTiming = {
          mode: 'refresh', stage, outcome, elapsedMs, frontierWaitMs: ms((frontierEnd ?? ended) - started),
          queueWaitMs, projectionMs,
          readMs: span(projected, readEnd), verifyMs: span(readEnd, verified),
          renderMs: stage === 'render' ? span(verified) : null,
          overBudgetMs: ms(budgetWall - started - this.#timeoutMs),
          budgetTimerLatenessMs: budgetFired === undefined ? null : ms(budgetFired - started - this.#timeoutMs),
        }
        try { this.#options.onTiming(sample) } catch { /* Diagnostics never change delivery. */ }
      }
    }
  }
}
