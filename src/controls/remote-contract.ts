import { parseWorkflowRequest } from '../workflows/contract.js'
import type { LoaderState } from '../loader-state.js'
import type { ActiveUseCount, WorkflowRequest, WorkflowView } from '../workflows/types.js'
import { parsePolicyIntent, parsePolicySnapshot, DISPLAY_NAMES } from './policy.js'
import { parseSupervisionConfigIntent, parseSupervisionConfigSnapshot } from './supervision-config.js'
import type { SupervisionConfigIntent, SupervisionConfigSnapshot } from './supervision-config.js'
import type { EffectivePolicy, PolicyIntent, PolicySnapshot } from './policy.js'
import { parseInstrumentCommand } from './instrument-state.js'
import type { InstrumentScope, InstrumentSnapshot } from './instruments.js'
import type { WindowSnapshot, WindowUsage, WindowUsageProjection } from './windows.js'
import type { OwnerDecisionPolicyStatus } from './recommendation-contract.js'
import type { ResourceView } from './resources.js'
import type { InstrumentInstance } from './state.js'
import type { InvocationDescriptor, TypertCodec, TypertRemoteContribution } from '@deepseek-ai/dsh-typert-protocol'
import type { InstrumentCommand } from './instrument-state.js'
import type { TicketWindowCommand } from './windows.js'
import type { CreateWorktree, ResourceBusiness, RetireDisposition } from './resources.js'
import { array, boundedArray, boolean, freeze, id, invalid, record, revision } from './validation.js'

/** Shared by Host and Client; no Host SDK or Node imports enter the browser. */
export const REMOTE_NAMESPACE = 'workflowsControls' as const
const deliveryMethods = ['deliverySettings', 'configureDelivery', 'responsibility', 'inbox'] as const
export const REMOTE_METHODS = ['workflows', 'authoringSession', 'readLoader', 'readLoaderImpact', 'saveLoader', 'readPolicy', 'savePolicy', 'readSupervisionConfig', 'saveSupervisionConfig', 'readSupervision', 'listWorkspaces', 'readSession', 'readSummaries', 'readInputProgress', 'applyInstrument', 'applyTicketWindow', 'resourceAction', 'grantPolicy', 'historyAction', 'worktreeAction', 'readObservedSession', 'readInboxSettings', 'saveInboxSettings', 'readDeliveryPolicy', 'saveDeliveryPolicy', ...deliveryMethods] as const
export type RemoteMethod = typeof REMOTE_METHODS[number]
export type HostJson = null | boolean | number | string | HostJson[] | { [key: string]: HostJson }
export interface HostCaller { readonly kind: 'user' | 'agent'; readonly principalId: string; readonly sessionId: string | null }
export interface WorkspaceRow { readonly id: string; readonly path: string; readonly title: string; readonly status: 'ok' | 'missing-dir'; readonly sessionIds?: readonly string[] }
/** One open terminal-outcome row for the main agent: the published outcome, never a guessed cause. */
export interface NativeStopRow {
  /** Durable dedup key: child session id + turn, plus the host runId when the host supplied one. */
  readonly itemId: string
  readonly sessionId: string
  /** The turn whose outcome this row reports; null when no turn could be read. */
  readonly turn: number | null
  /** Published outcome vocabulary, or 'unobservable' when no readable fact exists. */
  readonly outcome: string
  /** Published aborted cancel cause; null when unreadable or not an abort. */
  readonly cancelCause: string | null
  /** Published LlmFailure facts (code/message verbatim); null when the host supplied none. */
  readonly diagnostic: string | null
  /** Evidence pointer carried only by an 'unobservable' outcome. */
  readonly evidence: { readonly sessionId: string; readonly turn: number | null; readonly seq: number | null } | null
  /** One-line mechanical observation; never a guessed cause. */
  readonly observed: string
  readonly lane: { readonly workflowId: string | null; readonly localTicketId: string | null } | null
  /** Trees this child created with the native tool, so one terminal item also names its trees. */
  readonly createdWorktrees?: readonly { readonly path: string; readonly branch: string; readonly businessState: 'open' | 'cleaned' }[]
}
export type TeamReport = { readonly state: 'progress'; readonly summary: string }
  | { readonly state: 'waiting'; readonly condition: string; readonly notifier: string; readonly resume: string }
  | { readonly state: 'candidate'; readonly evidence: string }
export function parseTeamReport(value: unknown): TeamReport {
  const { state } = record(value, 'Team report')
  if (state === 'progress') return { state, summary: id(record(value, 'Team progress', ['state', 'summary']).summary, 'summary') }
  if (state === 'candidate') return { state, evidence: id(record(value, 'Team candidate', ['state', 'evidence']).evidence, 'evidence pointer') }
  if (state === 'waiting') {
    const r = record(value, 'Team wait', ['state', 'condition', 'notifier', 'resume'])
    return { state, condition: id(r.condition, 'wait condition'), notifier: id(r.notifier, 'notifier'), resume: id(r.resume, 'resume action') }
  }
  return invalid('Team report.state must be progress, waiting or candidate')
}
const teamActivity = ['unknown', 'unlinked', 'ready', 'blocked', 'assigned-unconfirmed', 'owner-running', 'helper-running', 'no-visible-run', 'native-completed'] as const
export type TeamActivity = (typeof teamActivity)[number]
const nullableId = (v: unknown, name: string) => v === null ? null : id(v, name)

export interface TeamDeliveryRow {
  readonly workflowId: string; readonly localTicketId: string; readonly generation: number
  readonly taskId: string | null; readonly ownerId: string | null; readonly activity: TeamActivity
  readonly report: { readonly authorSessionId: string; readonly value: TeamReport } | null
}
export interface TeamDelivery {
  readonly owners: number | null; readonly review: number | null; readonly waiting: number | null; readonly candidates: number | null
  readonly rows?: readonly TeamDeliveryRow[]; readonly omitted?: number
}
export const TEAM_DELIVERY_ROW_LIMIT = 12
function parseTeamDelivery(value: unknown, detail: boolean): TeamDelivery {
  const r = record(value, 'Team delivery', ['owners', 'review', 'waiting', 'candidates', 'rows', 'omitted'])
  const count = (v: unknown) => v === null ? null : revision(v, 'Team delivery count')
  const summary = { owners: count(r.owners), review: count(r.review), waiting: count(r.waiting), candidates: count(r.candidates) }
  if (r.rows === undefined && r.omitted === undefined) return summary
  if (!detail) invalid('unexpected Team delivery details')
  const rows = summaryArray(r.rows, 'Team delivery rows', TEAM_DELIVERY_ROW_LIMIT).map((value): TeamDeliveryRow => {
    const row = record(value, 'Team delivery row', ['workflowId', 'localTicketId', 'generation', 'taskId', 'ownerId', 'activity', 'report'])
    if (!teamActivity.some(activity => activity === row.activity)) invalid('invalid Team activity')
    const ownerId = nullableId(row.ownerId, 'Team delivery owner')
    const report = row.report === null ? null : record(row.report, 'Team delivery report', ['authorSessionId', 'value'])
    if (report !== null && (ownerId === null || ownerId !== report.authorSessionId)) invalid('Team report author differs from owner')
    return { workflowId: id(row.workflowId, 'workflowId'), localTicketId: id(row.localTicketId, 'localTicketId'),
      generation: revision(row.generation, 'Team delivery generation'), taskId: nullableId(row.taskId, 'Team task ID'), ownerId,
      activity: row.activity as TeamActivity, report: report === null ? null : { authorSessionId: ownerId!, value: parseTeamReport(report.value) } }
  })
  return { ...summary, rows, omitted: revision(r.omitted, 'omitted Team delivery rows') }
}

/** Omitted by older Hosts and by verified ordinary Sessions. */
export type TeamSummary = { readonly role: 'member' | 'unknown' } | {
  readonly role: 'lead'; readonly used: number | null
  readonly delivery?: TeamDelivery
  readonly members?: readonly { readonly ownerId: string; readonly name: string | null; readonly taskIds: readonly string[]; readonly omittedTasks: number }[]
  readonly omittedMembers?: number
}
export function parseTeamSummary(value: unknown, detail: boolean): TeamSummary | undefined {
  if (value === undefined) return undefined
  const row = record(value, 'team summary', ['role', 'used', 'members', 'omittedMembers', 'delivery'])
  if (row.role === 'member' || row.role === 'unknown') {
    record(row, 'team role', ['role']); return { role: row.role }
  }
  if (row.role !== 'lead') invalid('invalid team role')
  const used = row.used === null ? null : revision(row.used, 'team member count')
  const delivery = row.delivery === undefined ? {} : { delivery: parseTeamDelivery(row.delivery, detail) }
  if (row.members === undefined && row.omittedMembers === undefined) return { role: 'lead', used, ...delivery }
  if (!detail || used === null) invalid('unexpected team member details')
  const omittedMembers = revision(row.omittedMembers, 'omitted team members')
  const members = summaryArray(row.members, 'team members', 16).map(value => {
    const member = record(value, 'team member', ['ownerId', 'name', 'taskIds', 'omittedTasks'])
    const taskIds = summaryArray(member.taskIds, 'team tasks', 12).map(task => id(task, 'team task ID'))
    if (taskIds.length === 0 || new Set(taskIds).size !== taskIds.length) invalid('inconsistent team tasks')
    const name = member.name
    if (name !== null && (typeof name !== 'string' || name.length > 160)) invalid('invalid team member name')
    return { ownerId: id(member.ownerId, 'team member ID'), name, taskIds, omittedTasks: revision(member.omittedTasks, 'omitted team tasks') }
  })
  if (members.length + omittedMembers !== used || new Set(members.map(member => member.ownerId)).size !== members.length) invalid('inconsistent team member count')
  return { role: 'lead', used, members, omittedMembers, ...delivery }
}
export interface RuntimeSnapshot {
  readonly deliveryMap?: import('./delivery-map.js').DeliveryMapView
  readonly windowReadAt?: number
  readonly sessionId: string
  readonly team?: TeamSummary
  readonly caller: HostCaller
  readonly policyGrants: PolicyGrants
  readonly instance: InstrumentInstance
  /** The live task assignment for this Session, when one was recorded. */
  readonly assignment?: { readonly workflowId: string | null; readonly ticketIds: readonly string[] }
  readonly ownerDecisionPolicy?: import('./recommendation-contract.js').OwnerDecisionPolicyPublic
  readonly policy: EffectivePolicy
  readonly records: InstrumentSnapshot | null
  readonly windows: WindowSnapshot | null
  readonly resources: readonly ResourceView[]
  readonly worktreeBindings?: readonly import('./worktree-bindings.js').WorktreeBindingCurrent[]
  /** Observed native create_worktree rows with read-time creator activity and lane; never a usage claim. */
  readonly worktreeObservations?: readonly import('./worktree-observations.js').WorktreeObservationView[]
  /** Native count provenance: a runtime re-establishment is never a terminal-outcome signal. */
  readonly nativeCount?: { readonly reestablished: boolean; readonly runtimeId: string; readonly previousRuntimeId: string | null }
  /** Open terminal-outcome items the main agent must handle; never a count source. */
  readonly nativeStops?: readonly NativeStopRow[]
  /** Latest native-observed execution facts for the owner coordinator; never sibling data for an assigned child. */
  readonly nativeExecutions?: readonly import('./native-executions.js').NativeExecutionView[]
  /** Trusted Host launch configuration: whether the optional delegate tool was registered. */
  readonly delegateRegistered?: boolean
  readonly capabilities: readonly { readonly key: string; readonly status: string; readonly reason: string | null }[]
  readonly health: readonly { readonly scope: string; readonly status: string; readonly reason: string | null }[]
}
/** Bounded UI read model, not a full instrument snapshot or a business ledger. */
export const SUMMARY_BATCH_LIMIT = 32
export const SUMMARY_RESPONSE_LIMIT = 256 * 1024
export interface SessionSummaryRequest {
  readonly sessions: readonly { readonly sessionId: string; readonly version?: string }[]
}
export interface SessionSummary {
  /** Only a current Host proof may expose the input count before progress arrives. */
  readonly inputDecisionVisible?: boolean
  /** Opaque compact cache boundary; not a version for full detail or action authorization. */
  readonly inputProgressScope?: string
  readonly sessionId: string
  readonly caller: HostCaller
  readonly instance: InstrumentInstance
  readonly policy: Pick<EffectivePolicy, 'configurationRevision' | 'controlWorkspaceId' | 'workspaceVerified' | 'extensionEnabled' | 'workspaceEnabled' | 'collaborationEnabled' | 'display'> & { readonly decisionOnly?: boolean }
  readonly records: null | {
    readonly businessRevision: number
    readonly viewerRevision: number
    readonly summary: { readonly countingScope: 'instance' | 'assignment'; readonly pendingUserDecisionCount: number }
  }
  /** Coverage only for fields this read model actually provides, not full runtime health. */
  readonly health: readonly { readonly scope: 'records'; readonly status: 'unknown'; readonly reason: string }[]
}
export type SessionSummaryResult =
  | { readonly sessionId: string; readonly status: 'current'; readonly version: string; readonly summary: SessionSummary }
  | { readonly sessionId: string; readonly status: 'unchanged'; readonly version: string }
  | { readonly sessionId: string; readonly status: 'unavailable'; readonly reason: string }
export interface SessionSummaryBatch { readonly rows: readonly SessionSummaryResult[] }
function summaryArray(value: unknown, where: string, maximum: number): readonly unknown[] {
  if (!Array.isArray(value) || value.length > maximum) invalid(where + ' accepts at most ' + maximum + ' entries')
  return boundedArray(value, where, maximum)
}
function summaryVersion(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/u.test(value)) invalid('summary version must be a SHA-256 token')
  return value
}
export function parseSessionSummaryRequest(value: unknown): SessionSummaryRequest {
  const request = record(value, 'session summary request', ['sessions'])
  const sessions = summaryArray(request.sessions, 'summary sessions', SUMMARY_BATCH_LIMIT).map(value => {
    const row = record(value, 'summary session', ['sessionId', 'version'])
    return { sessionId: id(row.sessionId, 'summary sessionId'), ...(row.version === undefined ? {} : { version: summaryVersion(row.version) }) }
  })
  if (sessions.length === 0 || new Set(sessions.map(row => row.sessionId)).size !== sessions.length) invalid('summary batch needs unique sessions')
  return freeze({ sessions })
}
function parseSummaryIdentity(raw: Record<string, unknown>): Pick<SessionSummary, 'sessionId' | 'caller' | 'instance' | 'policy'> {
  const sessionId = id(raw.sessionId, 'summary sessionId'), c = record(raw.caller, 'summary caller', ['kind', 'principalId', 'sessionId'])
  if (c.kind !== 'user' && c.kind !== 'agent' || (c.kind === 'user' ? c.sessionId !== null : c.sessionId !== sessionId)) invalid('summary caller identity is inconsistent')
  const caller: HostCaller = { kind: c.kind, principalId: id(c.principalId, 'summary principal'), sessionId: c.kind === 'user' ? null : sessionId }
  const i = record(raw.instance, 'summary instance', ['instrumentInstanceId', 'ownerSessionId', 'controlWorkspaceId'])
  const instance = { instrumentInstanceId: id(i.instrumentInstanceId, 'summary instanceId'), ownerSessionId: id(i.ownerSessionId, 'summary owner'), controlWorkspaceId: id(i.controlWorkspaceId, 'summary workspace') }
  const p = record(raw.policy, 'summary policy', ['configurationRevision', 'controlWorkspaceId', 'workspaceVerified', 'extensionEnabled', 'workspaceEnabled', 'collaborationEnabled', 'decisionOnly', 'display'])
  if (p.controlWorkspaceId !== instance.controlWorkspaceId) invalid('summary policy and instance workspace disagree')
  const d = record(p.display, 'summary display', DISPLAY_NAMES)
  const display = Object.fromEntries(DISPLAY_NAMES.map(key => [key, boolean(d[key], 'summary display ' + key)])) as unknown as EffectivePolicy['display']
  const policy = { configurationRevision: revision(p.configurationRevision, 'summary policy revision'), controlWorkspaceId: instance.controlWorkspaceId,
    workspaceVerified: boolean(p.workspaceVerified, 'summary workspace verified'), extensionEnabled: boolean(p.extensionEnabled, 'summary extension enabled'), workspaceEnabled: boolean(p.workspaceEnabled, 'summary workspace enabled'), collaborationEnabled: boolean(p.collaborationEnabled, 'summary collaboration enabled'),
    ...(p.decisionOnly === undefined ? {} : { decisionOnly: boolean(p.decisionOnly, 'summary decision-only mode') }), display }
  if (policy.collaborationEnabled && (!policy.workspaceVerified || !policy.extensionEnabled || !policy.workspaceEnabled)) invalid('summary collaboration and workspace policy disagree')
  return { sessionId, caller, instance, policy }
}
function parseSessionSummary(value: unknown): SessionSummary {
  const raw = record(value, 'session summary', ['sessionId', 'caller', 'instance', 'policy', 'records', 'health', 'inputDecisionVisible', 'inputProgressScope'])
  const { sessionId, caller, instance, policy } = parseSummaryIdentity(raw)
  let records: SessionSummary['records'] = null
  if (raw.records !== null) {
    const r = record(raw.records, 'summary records', ['businessRevision', 'viewerRevision', 'summary'])
    const s = record(r.summary, 'summary counts', ['countingScope', 'pendingUserDecisionCount'])
    if (s.countingScope !== 'instance' && s.countingScope !== 'assignment') invalid('summary counting scope is unavailable')
    records = { businessRevision: revision(r.businessRevision, 'summary business revision'), viewerRevision: revision(r.viewerRevision, 'summary viewer revision'),
      summary: { countingScope: s.countingScope, pendingUserDecisionCount: revision(s.pendingUserDecisionCount, 'summary pending count') } }
  }
  const health = summaryArray(raw.health, 'summary health', 1).map(value => {
    const h = record(value, 'summary health row', ['scope', 'status', 'reason'])
    if (h.scope !== 'records' || h.status !== 'unknown') invalid('unsupported summary health scope')
    return { scope: 'records' as const, status: 'unknown' as const, reason: id(h.reason, 'summary health reason') }
  })
  if (!policy.collaborationEnabled ? records !== null || health.length !== 0 : records === null ? health.length !== 1 : health.length !== 0) invalid('summary record coverage and health disagree')
  const visible = raw.inputDecisionVisible === undefined ? undefined : boolean(raw.inputDecisionVisible, 'input decision visibility')
  if (visible && (!policy.display.inputSummary || records === null || (policy.decisionOnly && sessionId !== instance.ownerSessionId))) invalid('input decision visibility lacks coverage')
  const scope = raw.inputProgressScope === undefined ? undefined : summaryVersion(raw.inputProgressScope)
  if (scope !== undefined && (!visible || records?.summary.countingScope !== 'instance')) invalid('input progress scope lacks instance permission')
  return freeze({ sessionId, caller, instance, policy, records, health, ...(visible === undefined ? {} : { inputDecisionVisible: visible }),
    ...(scope === undefined ? {} : { inputProgressScope: scope }) })
}
export function parseSessionSummaryBatch(value: unknown): SessionSummaryBatch {
  const raw = record(value, 'session summary batch', ['rows'])
  const rows = summaryArray(raw.rows, 'summary rows', SUMMARY_BATCH_LIMIT).map((value): SessionSummaryResult => {
    const row = record(value, 'summary result'), sessionId = id(row.sessionId, 'summary result sessionId')
    if (row.status === 'current') {
      record(row, 'current summary', ['sessionId', 'status', 'version', 'summary'])
      const summary = parseSessionSummary(row.summary)
      if (summary.sessionId !== sessionId) invalid('summary result belongs to another session')
      return { sessionId, status: 'current', version: summaryVersion(row.version), summary }
    }
    if (row.status === 'unchanged') {
      record(row, 'unchanged summary', ['sessionId', 'status', 'version'])
      return { sessionId, status: 'unchanged', version: summaryVersion(row.version) }
    }
    record(row, 'unavailable summary', ['sessionId', 'status', 'reason'])
    if (row.status !== 'unavailable') invalid('unsupported summary result status')
    return { sessionId, status: 'unavailable', reason: id(row.reason, 'summary unavailable reason') }
  })
  if (new Set(rows.map(row => row.sessionId)).size !== rows.length) invalid('duplicate summary result session')
  return freeze({ rows })
}
/** Current input-dock facts only: counts and display labels, not actionable records or window rows. */
export const INPUT_PROGRESS_RESPONSE_LIMIT = 64 * 1024
export interface InputProgressAxis {
  readonly axisKey: string
  readonly label: string
  readonly counting: 'exclusive' | 'overlapping'
  readonly unreported: number
  readonly statuses: readonly { readonly statusKey: string; readonly label: string; readonly count: number }[]
}
const taskProgressKeys = ['unmarked', 'not-started', 'in-progress', 'blocked', 'delivered'] as const
export type InputTaskProgressCounts = Readonly<Record<(typeof taskProgressKeys)[number], number>>
export interface InputProgressRecords {
  readonly summary: Pick<InstrumentSnapshot['summary'], 'countingScope' | 'totalTickets' | 'totalTaskReferences' | 'pendingUserDecisionCount' | 'awaitingImplementationCount'>
  readonly workflows: readonly { readonly workflowId: string; readonly lastActivity: number; readonly ticketCount: number; readonly referenceCount: number; readonly axes: readonly InputProgressAxis[]; readonly progressCounts?: InputTaskProgressCounts }[]
  readonly needsRecordCheck: boolean
}
export interface InputProgress extends Pick<SessionSummary, 'sessionId' | 'caller' | 'instance' | 'policy'> {
  readonly deliveryMap?: Pick<import('./delivery-map.js').DeliveryMapView, 'used' | 'capacity' | 'progress'> & {
    readonly total: number | null
    readonly sources: readonly { readonly batch: string; readonly source: string; readonly status?: 'current' | 'stale' | 'unavailable' }[]
  }
  readonly team?: TeamSummary
  readonly policyGrants: { readonly revision: number }
  readonly scope: InstrumentScope
  readonly records: InputProgressRecords | null
  readonly windows: WindowUsageProjection | null
  readonly ownerDecisionPolicy?: { readonly status: OwnerDecisionPolicyStatus; readonly expiresAt: number | null }
  readonly health: readonly { readonly scope: 'records' | 'windows'; readonly status: 'unknown'; readonly reason: string }[]
}
function progressLabel(value: unknown): string {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > 65536 || value.includes('\0')) invalid('invalid progress label')
  return value
}
const usageKeys = ['capacity', 'used', 'available', 'overcommitted', 'overage', 'gap'] as const
function parseProgressUsage(row: Record<string, unknown>): WindowUsage {
  const nonnegative = (value: unknown) => value === null ? null : revision(value, 'progress usage')
  const gap = row.gap
  if (gap !== null && (typeof gap !== 'number' || !Number.isSafeInteger(gap) || Object.is(gap, -0))) invalid('invalid progress gap')
  return { capacity: nonnegative(row.capacity), used: revision(row.used, 'progress used'), available: nonnegative(row.available),
    overcommitted: boolean(row.overcommitted, 'progress overcommitted'), overage: nonnegative(row.overage), gap }
}
export function parseInputProgress(value: unknown): InputProgress {
  const raw = record(value, 'input progress', ['sessionId', 'caller', 'instance', 'policy', 'policyGrants', 'scope', 'records', 'windows', 'ownerDecisionPolicy', 'health', 'team', 'deliveryMap'])
  const identity = parseSummaryIdentity(raw)
  const team = parseTeamSummary(raw.team, false)
  if (team?.role === 'lead' && identity.sessionId !== identity.instance.ownerSessionId
    || team?.role === 'member' && identity.sessionId === identity.instance.ownerSessionId) invalid('team role and session identity disagree')
  if (!identity.policy.collaborationEnabled || !identity.policy.display.inputSummary) invalid('input progress requires current display permission')
  const grants = record(raw.policyGrants, 'progress grants', ['revision'])
  const policyGrants = { revision: revision(grants.revision, 'progress grant revision') }
  const s = record(raw.scope, 'progress scope')
  let scope: InstrumentScope
  if (s.kind === 'coordinator') {
    record(s, 'progress coordinator scope', ['kind']); scope = { kind: s.kind }
  } else {
    record(s, 'progress assigned scope', ['kind', 'workflowId', 'ticketIds'])
    if (s.kind !== 'assigned') invalid('invalid progress scope')
    const workflowId = s.workflowId === null ? null : id(s.workflowId, 'progress assigned workflow')
    const ticketIds = summaryArray(s.ticketIds, 'progress assigned tickets', INPUT_PROGRESS_RESPONSE_LIMIT).map(value => id(value, 'progress ticket'))
    if ((workflowId === null && ticketIds.length !== 0) || new Set(ticketIds).size !== ticketIds.length) invalid('inconsistent progress assignment')
    scope = { kind: s.kind, workflowId, ticketIds }
  }
  const num = (value: unknown) => revision(value, 'progress count or revision')
  let records: InputProgressRecords | null = null
  if (raw.records !== null) {
    const r = record(raw.records, 'progress records', ['summary', 'workflows', 'needsRecordCheck'])
    const summary = record(r.summary, 'progress counts', ['countingScope', 'totalTickets', 'totalTaskReferences', 'pendingUserDecisionCount', 'awaitingImplementationCount'])
    const countingScope = scope.kind === 'coordinator' ? 'instance' : 'assignment'
    if (summary.countingScope !== countingScope) invalid('progress counts do not belong to the authorized scope')
    const workflows = summaryArray(r.workflows, 'progress workflows', INPUT_PROGRESS_RESPONSE_LIMIT).map(value => {
      const w = record(value, 'progress workflow', ['workflowId', 'lastActivity', 'ticketCount', 'referenceCount', 'axes', 'progressCounts'])
      const workflowId = id(w.workflowId, 'progress workflow')
      if (scope.kind === 'assigned' && workflowId !== scope.workflowId) invalid('progress workflow exceeds the authorized scope')
      const axes = summaryArray(w.axes, 'progress axes', 64).map((value): InputProgressAxis => {
        const a = record(value, 'progress axis', ['axisKey', 'label', 'counting', 'unreported', 'statuses'])
        if (a.counting !== 'exclusive' && a.counting !== 'overlapping') invalid('invalid progress axis counting')
        const statuses = summaryArray(a.statuses, 'progress statuses', 64).map(value => {
          const status = record(value, 'progress status', ['statusKey', 'label', 'count'])
          return { statusKey: id(status.statusKey, 'progress status'), label: progressLabel(status.label), count: num(status.count) }
        })
        return { axisKey: id(a.axisKey, 'progress axis'), label: progressLabel(a.label), counting: a.counting, unreported: num(a.unreported), statuses }
      })
      const referenceCount = num(w.referenceCount)
      let progressCounts: InputTaskProgressCounts | undefined
      if (w.progressCounts !== undefined) {
        const c = record(w.progressCounts, 'task reference progress counts', taskProgressKeys)
        progressCounts = { unmarked: num(c.unmarked), 'not-started': num(c['not-started']), 'in-progress': num(c['in-progress']), blocked: num(c.blocked), delivered: num(c.delivered) }
        if (taskProgressKeys.reduce((sum, key) => sum + progressCounts![key], 0) !== referenceCount) invalid('inconsistent task reference progress counts')
      }
      return { workflowId, lastActivity: num(w.lastActivity), ticketCount: num(w.ticketCount), referenceCount, axes, ...(progressCounts === undefined ? {} : { progressCounts }) }
    })
    records = { summary: { countingScope, totalTickets: num(summary.totalTickets), totalTaskReferences: num(summary.totalTaskReferences),
      pendingUserDecisionCount: num(summary.pendingUserDecisionCount), awaitingImplementationCount: num(summary.awaitingImplementationCount) },
    workflows, needsRecordCheck: boolean(r.needsRecordCheck, 'progress record check') }
  }
  let windows: InputProgress['windows'] = null
  if (raw.windows !== null) {
    const w = record(raw.windows, 'progress windows', ['T', 'S'])
    const T = parseProgressUsage(record(w.T, 'progress T', usageKeys))
    const s = record(w.S, 'progress S', [...usageKeys, 'countKnown', 'depth'])
    const usage = parseProgressUsage(s)
    const d = s.depth === null ? null : record(s.depth, 'progress depth', ['direct', 'deeper', 'unknown'])
    const depth = d === null ? null : { direct: num(d.direct), deeper: num(d.deeper), unknown: num(d.unknown) }
    if (depth !== null && depth.direct + depth.deeper + depth.unknown !== usage.used) invalid('inconsistent progress S depth')
    windows = { T, S: { ...usage, countKnown: boolean(s.countKnown, 'progress native count known'), depth } }
  }
  let ownerDecisionPolicy: InputProgress['ownerDecisionPolicy']
  if (raw.ownerDecisionPolicy !== undefined) {
    const p = record(raw.ownerDecisionPolicy, 'progress recommendation', ['status', 'expiresAt'])
    if (p.status !== 'active' && p.status !== 'disabled' && p.status !== 'expired' && p.status !== 'unknown' && p.status !== 'feature-disabled') invalid('invalid progress recommendation status')
    ownerDecisionPolicy = { status: p.status, expiresAt: p.expiresAt === null ? null : num(p.expiresAt) }
  }
  const health = summaryArray(raw.health, 'progress coverage', 2).map(value => {
    const h = record(value, 'progress health row', ['scope', 'status', 'reason'])
    if ((h.scope !== 'records' && h.scope !== 'windows') || h.status !== 'unknown') invalid('invalid progress coverage')
    return { scope: h.scope, status: h.status, reason: id(h.reason, 'progress unknown reason') } as const
  })
  const decisions = identity.policy.decisionOnly === true
  if (decisions && (windows !== null || team !== undefined || identity.sessionId !== identity.instance.ownerSessionId || records?.workflows.length)) invalid('unexpected decision-only progress data')
  if ((records === null ? 1 : 0) !== health.filter(h => h.scope === 'records').length
    || (!decisions && windows === null ? 1 : 0) !== health.filter(h => h.scope === 'windows').length) invalid('inconsistent progress coverage')
  if ((team?.role === 'member' || team?.role === 'unknown') && (records !== null || windows !== null || ownerDecisionPolicy !== undefined)) invalid('unexpected team instrument data')
  let deliveryMap: InputProgress['deliveryMap']
  if (raw.deliveryMap !== undefined) {
    if (team || decisions || scope.kind !== 'coordinator' || identity.sessionId !== identity.instance.ownerSessionId) invalid('unexpected delivery map')
    const m = record(raw.deliveryMap, 'delivery map counts', ['used', 'capacity', 'total', 'sources', 'progress'])
    const total = m.total === null ? null : num(m.total), used = m.used === null ? null : num(m.used)
    const capacity = m.capacity === null ? null : num(m.capacity)
    if ((total === null) !== (used === null) || used !== null && used > total! || capacity === 0) invalid('inconsistent delivery map')
    const sources = summaryArray(m.sources, 'delivery sources', 8).map((value): NonNullable<InputProgress['deliveryMap']>['sources'][number] => {
      const s = record(value, 'delivery source', ['batch', 'source', 'status'])
      const source = { batch: id(s.batch, 'delivery batch'), source: id(s.source, 'delivery path') }
      if (s.status === undefined) return source
      if (total !== null || s.status !== 'current' && s.status !== 'stale' && s.status !== 'unavailable') invalid('invalid partial source status')
      return { ...source, status: s.status }
    })
    if (!sources.length || (total === null) !== (m.progress === null)) invalid('inconsistent delivery coverage')
    let progress = null
    if (m.progress !== null) {
      const p = record(m.progress, 'delivery progress', ['completed', 'inProgress', 'blocked'])
      const completed = num(p.completed), inProgress = num(p.inProgress), blocked = num(p.blocked)
      if (inProgress > used! || used! > inProgress + blocked || completed + inProgress + blocked > total!) invalid('inconsistent delivery progress')
      progress = { completed, inProgress, blocked }
    }
    deliveryMap = { used, capacity, total, sources, progress }
  }
  const result: InputProgress = { ...identity, ...(deliveryMap === undefined ? {} : { deliveryMap }), policyGrants, scope, records, windows, ...(ownerDecisionPolicy === undefined ? {} : { ownerDecisionPolicy }), health, ...(team === undefined ? {} : { team }) }
  // Exact JSON payload bytes, not a cap on transport framing or cold storage validation.
  const json = JSON.stringify(result)
  if (json.length > INPUT_PROGRESS_RESPONSE_LIMIT || new TextEncoder().encode(json).byteLength > INPUT_PROGRESS_RESPONSE_LIMIT) invalid('input-progress-response-budget-exceeded')
  return freeze(result)
}
export interface PolicyGrant { readonly sessionId: string; readonly enabled: boolean }
export interface PolicyGrants { readonly schemaVersion: 1; readonly revision: number; readonly grants: readonly PolicyGrant[] }
export type ResourceAction =
  | { readonly action: 'create'; readonly spec: CreateWorktree }
  | { readonly action: 'borrow'; readonly path: string }
  | { readonly action: 'read' | 'retain' | 'actual-retire'; readonly resourceId: string }
  | { readonly action: 'update-business'; readonly resourceId: string; readonly business: ResourceBusiness }
  | { readonly action: 'request-retire'; readonly resourceId: string; readonly disposition: RetireDisposition }

export interface LoaderImpact {
  revision: number
  cleanup: 'none' | 'confirmed' | 'pending' | 'unknown'
  incomplete: boolean
  uses: ActiveUseCount[]
}

/** Only the operator can change a workspace reservation. Session status is a separate read. */
export type AuthoringRequest =
  | { readonly action: 'read'; readonly workspaceId: string }
  | { readonly action: 'arm' | 'cancel'; readonly workspaceId: string; readonly revision: number }
  | { readonly action: 'status'; readonly sessionId: string }
export interface AuthoringView {
  readonly revision: number
  readonly pending: boolean
  readonly lastSessionId?: string
  readonly uncertain?: true
  /** Only an explicit true from status identifies the requested session as an authoring session. */
  readonly active?: boolean
}
function authoringRevision(value: unknown): number {
  if (Object.is(value, -0)) invalid('authoring revision must be a lossless JSON number')
  return revision(value, 'authoring revision')
}
export function parseAuthoringRequest(value: unknown): AuthoringRequest {
  const row = record(value, 'authoring request')
  const { action } = row
  if (action === 'status') {
    record(row, 'authoring status', ['action', 'sessionId'])
    return freeze({ action, sessionId: id(row.sessionId, 'sessionId') })
  }
  if (action === 'read') {
    record(row, 'authoring read', ['action', 'workspaceId'])
    return freeze({ action, workspaceId: id(row.workspaceId, 'workspaceId') })
  }
  if (action !== 'arm' && action !== 'cancel') invalid('unsupported authoring action')
  record(row, 'authoring change', ['action', 'workspaceId', 'revision'])
  return freeze({ action, workspaceId: id(row.workspaceId, 'workspaceId'), revision: authoringRevision(row.revision) })
}
export function parseAuthoringView(value: unknown): AuthoringView {
  const row = record(value, 'authoring view', ['revision', 'pending', 'lastSessionId', 'active', 'uncertain'])
  if (row.active !== undefined && (row.pending !== false || row.lastSessionId !== undefined))
    invalid('session status cannot include a workspace designation')
  if (row.uncertain !== undefined && (row.uncertain !== true || row.pending !== true))
    invalid('only a pending designation may be uncertain')
  return freeze({ revision: authoringRevision(row.revision), pending: boolean(row.pending, 'pending'),
    ...(row.uncertain === true && { uncertain: true as const }),
    ...(row.lastSessionId === undefined ? {} : { lastSessionId: id(row.lastSessionId, 'lastSessionId') }),
    ...(row.active === undefined ? {} : { active: boolean(row.active, 'active') }) })
}

// Keep the original canonical order: stored grant and replay hashes depend on it.
export const DELIVERY_LEGACY_RIGHTS = ['facts', 'link', 'report', 'inboxBody', 'inboxUpdate'] as const
export const DELIVERY_RIGHTS = [...DELIVERY_LEGACY_RIGHTS, 'propose', 'decide', 'delivery', 'inquire'] as const
type DeliveryPermission = typeof DELIVERY_RIGHTS[number]
export const DELIVERY_SUBJECT_RIGHTS: Readonly<Record<'operator' | 'lead' | 'member', readonly DeliveryPermission[]>> = {
  lead: DELIVERY_RIGHTS,
  operator: [...DELIVERY_LEGACY_RIGHTS, 'inquire'],
  member: ['facts', 'report', 'propose', 'delivery', 'inquire'],
}
export const DELIVERY_PREREQUISITES: Readonly<Partial<Record<DeliveryPermission, DeliveryPermission>>> = {
  propose: 'facts', decide: 'facts', delivery: 'facts', inquire: 'facts', link: 'facts', report: 'facts', inboxUpdate: 'inboxBody',
}
export function responsibilityRead(action: unknown) {
  return action === 'get' || action === 'list' || action === 'capabilities' || action === 'inquire'
}
/** Session and payload only. Domain actions are validated after authenticating the real operator. */
export interface DeliveryInput { readonly sessionId: string; readonly request: unknown }
export function parseDeliveryInput(value: unknown): DeliveryInput {
  const input = record(value, 'delivery input', ['sessionId', 'request'])
  return Object.freeze({ sessionId: id(input.sessionId, 'sessionId'), request: parseHostJson(input.request) })
}

export interface InboxScope { readonly workspaceId: string | null }
export interface InboxEdit extends InboxScope { readonly expectedRevision: number; readonly enabled: boolean | null }
export interface InboxSettings extends InboxScope {
  readonly revision: number
  readonly enabled: boolean | null
  readonly source: 'global' | 'workspace'
  readonly configured: boolean
  readonly effective: boolean
  readonly reason: 'off' | 'workspace-disabled' | 'decision-only' | 'record-disabled' | 'unverified' | null
}
export function parseInboxScope(value: unknown): InboxScope {
  const input = record(value, 'inbox scope', ['workspaceId'])
  return { workspaceId: nullableId(input.workspaceId, 'workspaceId') }
}
export function parseInboxEdit(value: unknown): InboxEdit {
  const r = record(value, 'inbox setting', ['workspaceId', 'expectedRevision', 'enabled'])
  const workspaceId = nullableId(r.workspaceId, 'workspaceId')
  return { workspaceId, expectedRevision: revision(r.expectedRevision, 'expectedRevision'),
    enabled: workspaceId !== null && r.enabled === null ? null : boolean(r.enabled, 'enabled') }
}

export interface DeliveryPolicy {
  readonly enabled: boolean
  readonly level: 'L0' | 'L1'
  readonly grants: Readonly<Record<keyof typeof DELIVERY_SUBJECT_RIGHTS, readonly DeliveryPermission[]>>
}
export interface DeliveryPolicyView extends InboxScope {
  readonly revision: number
  readonly policy: DeliveryPolicy | null
  readonly source: 'global' | 'workspace' | 'none'
  readonly supportedRights: readonly DeliveryPermission[]
}
export interface DeliveryPolicyEdit extends InboxScope {
  readonly expectedRevision: number
  readonly policy: DeliveryPolicy | null
  readonly confirmed: true
}

export function parseDeliveryPolicy(value: unknown): DeliveryPolicy {
  const row = record(value, 'delivery policy', ['enabled', 'level', 'grants'])
  const grants = record(row.grants, 'delivery grants', ['lead', 'operator', 'member'])
  function permissions(subject: keyof typeof DELIVERY_SUBJECT_RIGHTS) {
    const list = array(grants[subject], 'delivery permissions')
    const rights = DELIVERY_RIGHTS.filter(right => list.includes(right))
    if (rights.length !== list.length || rights.some(right => !DELIVERY_SUBJECT_RIGHTS[subject].includes(right)
      || DELIVERY_PREREQUISITES[right] && !list.includes(DELIVERY_PREREQUISITES[right]))) invalid('invalid delivery permissions')
    return rights
  }
  if (row.level !== 'L0' && row.level !== 'L1') invalid('invalid delivery level')
  return freeze({ enabled: boolean(row.enabled, 'enabled'), level: row.level,
    grants: { lead: permissions('lead'), operator: permissions('operator'), member: permissions('member') } })
}
export function parseDeliveryPolicyEdit(value: unknown): DeliveryPolicyEdit {
  const row = record(value, 'delivery policy edit', ['workspaceId', 'expectedRevision', 'policy', 'confirmed'])
  if (row.confirmed !== true) invalid('explicit delivery authorization required')
  return { workspaceId: nullableId(row.workspaceId, 'workspaceId'), expectedRevision: revision(row.expectedRevision, 'expectedRevision'),
    policy: row.policy === null ? null : parseDeliveryPolicy(row.policy), confirmed: true }
}

export interface ControlsRemote {
  readDeliveryPolicy(input: InboxScope): Promise<DeliveryPolicyView>
  saveDeliveryPolicy(input: DeliveryPolicyEdit): Promise<DeliveryPolicyView>
  readInboxSettings(input: InboxScope): Promise<InboxSettings>
  saveInboxSettings(input: InboxEdit): Promise<InboxSettings>
  deliverySettings(input: DeliveryInput, signal?: AbortSignal): Promise<HostJson>
  configureDelivery(input: DeliveryInput, signal?: AbortSignal): Promise<HostJson>
  responsibility(input: DeliveryInput, signal?: AbortSignal): Promise<HostJson>
  inbox(input: DeliveryInput, signal?: AbortSignal): Promise<HostJson>
  workflows(request: WorkflowRequest): Promise<WorkflowView>
  authoringSession(request: AuthoringRequest): Promise<AuthoringView>
  readLoader(): Promise<LoaderState>
  readLoaderImpact(): Promise<LoaderImpact>
  saveLoader(next: boolean): Promise<LoaderState>
  readPolicy(): Promise<PolicySnapshot>
  savePolicy(intent: PolicyIntent, expectedRevision: number): Promise<PolicySnapshot>
  readSupervisionConfig(): Promise<SupervisionConfigSnapshot>
  saveSupervisionConfig(intent: SupervisionConfigIntent, expectedRevision: number): Promise<SupervisionConfigSnapshot>
  readSupervision(sessionId: string, signal?: AbortSignal): Promise<HostJson>
  listWorkspaces(): Promise<readonly WorkspaceRow[]>
  readSession(sessionId: string, signal?: AbortSignal): Promise<HostJson>
  readObservedSession(request: ObservedSessionRequest, signal?: AbortSignal): Promise<ObservedSessionResult>
  readSummaries(request: SessionSummaryRequest, signal?: AbortSignal): Promise<SessionSummaryBatch>
  readInputProgress?(sessionId: string, signal?: AbortSignal): Promise<InputProgress>
  applyInstrument(sessionId: string, command: InstrumentCommand): Promise<HostJson>
  applyTicketWindow(sessionId: string, command: TicketWindowCommand): Promise<HostJson>
  resourceAction(sessionId: string, request: ResourceAction): Promise<HostJson>
  grantPolicy(sessionId: string, enabled: boolean, expectedRevision: number): Promise<PolicyGrants>
  historyAction(sessionId: string, request: HostJson, signal?: AbortSignal): Promise<HostJson>
  worktreeAction(sessionId: string, request: HostJson): Promise<HostJson>
}

/** A transfer hint only. Neither the request nor receipt grants access or carries a reader identity. */
export interface ObservedSessionRequest { readonly sessionId: string; readonly token?: string }
type ObservedSessionEnvelope<T> =
  | { readonly status: 'current'; readonly sessionId: string; readonly token: string | null; readonly snapshot: T }
  | { readonly status: 'unchanged'; readonly sessionId: string; readonly token: string }
export type ObservedSessionResult = ObservedSessionEnvelope<HostJson>
function observationToken(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-f0-9]{32}$/u.test(value)) invalid('invalid full observation token')
  return value
}
export function parseObservedSessionRequest(value: unknown): ObservedSessionRequest {
  const raw = record(value, 'full observation request', ['sessionId', 'token'])
  return { sessionId: id(raw.sessionId, 'sessionId'), ...(raw.token === undefined ? {} : { token: observationToken(raw.token) }) }
}
export function parseObservedSessionEnvelope(value: unknown): ObservedSessionEnvelope<unknown> {
  const raw = record(value, 'full observation result')
  const sessionId = id(raw.sessionId, 'sessionId')
  if (raw.status === 'unchanged') {
    record(raw, 'unchanged full observation', ['status', 'sessionId', 'token'])
    return { status: 'unchanged', sessionId, token: observationToken(raw.token) }
  }
  if (raw.status !== 'current') invalid('invalid full observation status')
  record(raw, 'current full observation', ['status', 'sessionId', 'token', 'snapshot'])
  if (!Object.hasOwn(raw, 'snapshot')) invalid('missing full observation snapshot')
  return { status: 'current', sessionId, token: raw.token === null ? null : observationToken(raw.token), snapshot: raw.snapshot }
}
function parseObservedSessionResult(value: unknown): ObservedSessionResult {
  const result = parseObservedSessionEnvelope(value)
  return result.status === 'current' ? Object.freeze({ ...result, snapshot: parseHostJson(result.snapshot) }) : Object.freeze(result)
}

/** A complete lossless JSON boundary, not JSON.stringify-based repair. */
function hostJsonRepresentation(value: unknown, inspectImmutable = false): { readonly value: HostJson; readonly immutable: boolean } {
  const ancestors = new Set<object>()
  let immutable = true
  const visit = (input: unknown, depth: number): HostJson => {
    if (depth > 128) invalid('remote JSON exceeds maximum depth')
    if (input === null || typeof input === 'string' || typeof input === 'boolean') return input
    if (typeof input === 'number') { if (!Number.isFinite(input) || Object.is(input, -0)) invalid('remote number must be lossless JSON'); return input }
    if (typeof input !== 'object' || input === null) invalid('remote value must be JSON data')
    if (ancestors.has(input)) invalid('remote JSON must not cycle')
    ancestors.add(input)
    // This is evidence gathered during strict validation, never permission to skip it.
    if (inspectImmutable && !Object.isFrozen(input)) immutable = false
    try {
      if (Array.isArray(input)) return array(input, 'remote array').map(entry => visit(entry, depth + 1))
      const raw = record(input, 'remote object')
      return Object.fromEntries(Object.entries(raw).map(([key, entry]) => [key, visit(entry, depth + 1)]))
    } finally { ancestors.delete(input) }
  }
  return { value: freeze(visit(value, 0)), immutable }
}
export function parseHostJson(value: unknown): HostJson { return hostJsonRepresentation(value).value }
/** Mount-local, weakly keyed representation cache. Only the strict validator above can
 * establish eligibility; a frozen root with mutable descendants never enters the cache.
 * One detached graph (no serialized string) lives at most as long as its source key.
 * Ordinary parseHostJson calls deliberately retain their validate-and-detach semantics. */
export function createHostJsonRepresentation(): (value: unknown) => HostJson {
  const representations = new WeakMap<object, HostJson>()
  return value => {
    const object = value !== null && typeof value === 'object' ? value : null
    const prior = object === null ? undefined : representations.get(object)
    if (prior !== undefined) return prior
    const parsed = hostJsonRepresentation(value, true)
    if (object !== null && parsed.immutable) representations.set(object, parsed.value)
    return parsed.value
  }
}
export function parsePolicyGrants(value: unknown): PolicyGrants {
  const raw = record(value, 'policy grants', ['schemaVersion', 'revision', 'grants'])
  if (raw.schemaVersion !== 1) invalid('unsupported policy grant version')
  const grants = array(raw.grants, 'policy grants').map(value => {
    const row = record(value, 'policy grant', ['sessionId', 'enabled'])
    return { sessionId: id(row.sessionId, 'grant sessionId'), enabled: boolean(row.enabled, 'grant enabled') }
  })
  if (new Set(grants.map(row => row.sessionId)).size !== grants.length) invalid('duplicate policy grant')
  return freeze({ schemaVersion: 1, revision: revision(raw.revision, 'grant revision'), grants })
}
/** Browser-safe equivalent of the window business command boundary, never execution receipts. */
export function parseRemoteTicketWindow(value: unknown): TicketWindowCommand {
  const r = record(value, 'ticket window command')
  if (r.action !== 'reserve' && r.action !== 'release' && r.action !== 'reacquire') invalid('ticket window commands must declare action "reserve", "release" or "reacquire"; there is no read action')
  record(r, 'ticket window command', ['action', 'operationId', 'workflowId', 'localTicketId', ...(r.action === 'reserve' ? [] : ['generation'])])
  const base = { operationId: id(r.operationId, 'operationId'), workflowId: id(r.workflowId, 'workflowId'), localTicketId: id(r.localTicketId, 'localTicketId') }
  if (r.action === 'reserve') return freeze({ ...base, action: 'reserve' })
  const generation = revision(r.generation, 'generation'); if (generation < 1) invalid('generation must be positive')
  return freeze({ ...base, action: r.action, generation })
}
export function parseResourceAction(value: unknown): ResourceAction {
  const raw = record(parseHostJson(value), 'resource action')
  const target = (): string => id(raw.resourceId, 'resourceId')
  const text = (value: unknown, where: string): string => { if (typeof value !== 'string' || value.length > 16384 || value.includes('\0')) invalid(where + ' must be bounded text'); return value }
  const absolute = (value: unknown): string => { const path = text(value, 'resource path'); if (!(path.startsWith('/') || /^[A-Za-z]:/u.test(path) && (path[2] === '/' || path.charCodeAt(2) === 92))) invalid('resource path must be absolute'); return path }
  switch (raw.action) {
    case 'create': {
      record(raw, 'create resource', ['action', 'spec'])
      const spec = record(raw.spec, 'worktree spec', ['repositoryPath', 'root', 'name', 'startPoint'])
      return freeze({ action: 'create', spec: { repositoryPath: absolute(spec.repositoryPath), root: absolute(spec.root), name: id(spec.name, 'name'), startPoint: id(spec.startPoint, 'startPoint') } })
    }
    case 'borrow': record(raw, 'borrow resource', ['action', 'path']); return freeze({ action: 'borrow', path: absolute(raw.path) })
    case 'read': case 'retain': case 'actual-retire':
      record(raw, 'resource target', ['action', 'resourceId']); return freeze({ action: raw.action, resourceId: target() })
    case 'update-business': {
      record(raw, 'resource business', ['action', 'resourceId', 'business'])
      const business = record(raw.business, 'resource business value', ['status', 'disposition', 'followup'])
      return freeze({ action: 'update-business', resourceId: target(), business: Object.fromEntries(Object.entries(business).map(([key, value]) => [key, text(value, key)])) })
    }
    case 'request-retire': {
      record(raw, 'retire resource', ['action', 'resourceId', 'disposition'])
      const d = record(raw.disposition, 'retire disposition', ['kind', 'branch', 'expectedFactsDigest', 'explanation', 'expectedBranchOid'])
      if (d.kind !== 'remove-clean' && d.kind !== 'discard') invalid('explicit retire disposition required')
      if (d.branch !== 'keep' && d.branch !== 'delete-owned') invalid('explicit branch disposition required')
      if (d.expectedBranchOid !== undefined && (typeof d.expectedBranchOid !== 'string' || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u.test(d.expectedBranchOid))) invalid('invalid expected branch OID')
      return freeze({ action: 'request-retire', resourceId: target(), disposition: { kind: d.kind, branch: d.branch,
        ...(d.expectedFactsDigest === undefined ? {} : { expectedFactsDigest: id(d.expectedFactsDigest, 'expectedFactsDigest') }),
        ...(d.explanation === undefined ? {} : { explanation: text(d.explanation, 'explanation') }),
        ...(d.expectedBranchOid === undefined ? {} : { expectedBranchOid: d.expectedBranchOid as string }) } })
    }
    default: return invalid('unsupported resource action; program receipts are not wire operations')
  }
}

function strict(name: string, parse: (value: unknown) => unknown): TypertCodec { return { mode: 'strict', typeSymbol: REMOTE_NAMESPACE + '#' + name, create: () => ({ parse }) } }
const sessionCodec = strict('SessionId', value => id(value, 'sessionId'))
const jsonCodec = strict('Json', parseHostJson)
const revisionCodec = strict('Revision', value => revision(value, 'expectedRevision'))
function descriptor(method: RemoteMethod, parameters: readonly [string, TypertCodec][], result: TypertCodec): InvocationDescriptor {
  return { id: '@lmgatex/dsh-workflows#' + REMOTE_NAMESPACE + '/' + method, service: REMOTE_NAMESPACE, namespace: REMOTE_NAMESPACE, method,
    invocation: { kind: 'direct' }, parameters: parameters.map(([name, codec]) => ({ name, wire: name, source: 'json', codec })), result,
    ...((deliveryMethods.some(name => name === method) || method === 'readSession' || method === 'readObservedSession' || method === 'readSummaries' || method === 'readInputProgress' || method === 'readSupervision' || method === 'historyAction') ? { cancellation: { parameter: 'signal' as const } } : {}) }
}
/** The same strict contract is registered on Host and selected by Client $mount. */
export const REMOTE_CONTRIBUTION: TypertRemoteContribution = Object.freeze({
  package: '@lmgatex/dsh-workflows',
  descriptors: Object.freeze([
    descriptor('workflows', [['request', strict('WorkflowRequest', parseWorkflowRequest)]], jsonCodec),
    descriptor('authoringSession', [['request', strict('AuthoringRequest', parseAuthoringRequest)]], strict('AuthoringView', parseAuthoringView)),
    ...deliveryMethods.map(method => descriptor(method, [['input', strict('DeliveryInput', parseDeliveryInput)]], jsonCodec)),
    descriptor('readDeliveryPolicy', [['input', strict('InboxScope', parseInboxScope)]], jsonCodec),
    descriptor('saveDeliveryPolicy', [['input', strict('DeliveryPolicyEdit', parseDeliveryPolicyEdit)]], jsonCodec),
    descriptor('readInboxSettings', [['input', strict('InboxScope', parseInboxScope)]], jsonCodec),
    descriptor('saveInboxSettings', [['input', strict('InboxEdit', parseInboxEdit)]], jsonCodec),
    descriptor('readLoader', [], jsonCodec),
    descriptor('readLoaderImpact', [], jsonCodec),
    descriptor('saveLoader', [['next', strict('Boolean', value => boolean(value, 'next'))]], jsonCodec),
    descriptor('readPolicy', [], strict('PolicySnapshot', parsePolicySnapshot)),
    descriptor('savePolicy', [['intent', strict('PolicyIntent', parsePolicyIntent)], ['expectedRevision', revisionCodec]], strict('PolicySnapshot', parsePolicySnapshot)),
    descriptor('readSupervisionConfig', [], strict('SupervisionConfigSnapshot', parseSupervisionConfigSnapshot)),
    descriptor('saveSupervisionConfig', [['intent', strict('SupervisionConfigIntent', parseSupervisionConfigIntent)], ['expectedRevision', revisionCodec]], strict('SupervisionConfigSnapshot', parseSupervisionConfigSnapshot)),
    descriptor('readSupervision', [['sessionId', sessionCodec]], jsonCodec),
    descriptor('listWorkspaces', [], jsonCodec), descriptor('readSession', [['sessionId', sessionCodec]], jsonCodec),
    descriptor('readSummaries', [['request', strict('SessionSummaryRequest', parseSessionSummaryRequest)]], strict('SessionSummaryBatch', parseSessionSummaryBatch)),
    descriptor('readInputProgress', [['sessionId', sessionCodec]], strict('InputProgress', parseInputProgress)),
    descriptor('applyInstrument', [['sessionId', sessionCodec], ['command', strict('InstrumentCommand', parseInstrumentCommand)]], jsonCodec),
    descriptor('applyTicketWindow', [['sessionId', sessionCodec], ['command', strict('TicketWindowCommand', parseRemoteTicketWindow)]], jsonCodec),
    descriptor('resourceAction', [['sessionId', sessionCodec], ['request', strict('ResourceAction', parseResourceAction)]], jsonCodec),
    descriptor('historyAction', [['sessionId', sessionCodec], ['request', jsonCodec]], jsonCodec),
    descriptor('worktreeAction', [['sessionId', sessionCodec], ['request', jsonCodec]], jsonCodec),
    descriptor('readObservedSession', [['request', strict('ObservedSessionRequest', parseObservedSessionRequest)]], strict('ObservedSessionResult', parseObservedSessionResult)),
    descriptor('grantPolicy', [['sessionId', sessionCodec], ['enabled', strict('Boolean', value => boolean(value, 'enabled'))], ['expectedRevision', revisionCodec]], strict('PolicyGrants', parsePolicyGrants)),
  ]),
})
