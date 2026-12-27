import { createWorkflowHost, parsePublication, parseWorkflowDocument, type WorkflowHandler, type WorkflowHost, type WorkflowScope } from './workflows/host.js'
import type { DeliveryRuntimeCut } from './controls/delivery-runtime.js'
import { ComputePool } from './compute/pool.js'
import { recoveryObservation } from './workflows/recovery.js'
import { createDeliveryService, type DeliveryService, type DeliveryAction } from './controls/delivery-service.js'
import { parseDeliveryDocument } from './controls/delivery-store.js'
import { inboxSettings, parseSettingsRow, type InboxConfiguration } from './controls/inbox-settings.js'
import { parseDeliveryPolicyEdit, parseInboxEdit, parseInboxScope, type InboxSettings } from './controls/remote-contract.js'
import { deliveryDirectory, deliveryOrdinary } from './controls/delivery-source.js'
import { deliverySteps } from './controls/delivery-step.js'
import { hasDeliverySurface } from './controls/delivery-surface.js'
import { declaredBindings } from './silent-ptc-sdk.js'
import { AuthoringSessions, parseAuthoringState } from './workflows/authoring-session.js'
import { parseAuthoringRequest, parseAuthoringView, type AuthoringRequest, type AuthoringView } from './controls/remote-contract.js'
import { parseWorkflowRequest } from './workflows/contract.js'
import { withWorkflowIdentity } from './workflows/identity.js'
import type { WorkflowManager } from './workflows/manager.js'
import { refreshLoaderAccess } from './loader-access.js'
import { readLoaderState, saveLoaderState } from './loader-state.js'
import { mountRoles } from './workflows/role.js'
import { parseUseDocument, UseStore } from './workflows/use-storage.js'
import { hasDisabledSkills, parseRoleDocument, restoresSkills, RoleStore } from './workflows/role-storage.js'
import { EditNotices, observeCommits } from './workflows/edit-notices.js'
import { authoringOrigin, EditScope } from './workflows/edit-access.js'
import { AUTHORING } from './workflows/settings.js'
import { eligibleSources, resolveProtection } from './workflows/protection.js'
import { prepareEdits } from './workflows/prepare.js'
import { validateCollection } from './workflows/validate.js'
import { isDeepStrictEqual } from 'node:util'
import type { WorkflowRequest, WorkflowView } from './workflows/types.js'
import { symbols } from '@deepseek-ai/cordis'
import type { Context } from '@deepseek-ai/cordis'
import { createHash, randomUUID } from 'node:crypto'
import { waitForAbort } from './controls/read-wait.js'
import { lstat, readlink } from 'node:fs/promises'
import { isAbsolute, join, normalize } from 'node:path'
import { MAX_SOURCE_BYTES } from './controls/delivery-map-source.js'
import type { ConsumptionTiming } from './controls/consumption.js'
import type {} from '@deepseek-ai/dsh-fs'
import type {} from '@deepseek-ai/dsh-subprocess'
import type {} from '@deepseek-ai/dsh-sandbox-policy'
import { classifyRunnerFailure, matchesSignature } from '@deepseek-ai/dsh-sandbox'
import type { ConfinedArgv } from '@deepseek-ai/dsh-sandbox'
import type { AuthorizedGitRunner } from './controls/git-worktrees.js'
import { ResourceError } from './controls/resources.js'
import { createUserMessage, isAgentLoopRequest } from '@deepseek-ai/dsh-llm'
import type { Agent, PreStepDecision } from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-client-connection'
import type {} from '@deepseek-ai/dsh-session-query'
import type {} from '@deepseek-ai/dsh-system-prompt'
import { SessionId } from '@deepseek-ai/dsh-session'
import { Session as NativeSession } from '@deepseek-ai/dsh-session-store'
import type { Session, SessionEvent, SessionHeader, UserMessage } from '@deepseek-ai/dsh-session'
import { WorkspaceId, workspaceRecord, type Workspace } from '@deepseek-ai/dsh-workspace'
import { defineDomain, domainTable } from '@deepseek-ai/dsh-storage-domain'
import type { DomainSpec, Domain } from '@deepseek-ai/dsh-storage-domain'
import { foldSubagentDescriptor } from '@deepseek-ai/dsh-subagent'
import type { SubagentCatalogEntry, SubagentDescendantListEntry } from '@deepseek-ai/dsh-subagent'
import { defineTool, ToolArgsError } from '@deepseek-ai/dsh-tools'
import type { ToolDefinition, ToolExecution, ToolExecutionResult, ToolRunContext, ToolGuard } from '@deepseek-ai/dsh-tools'
import { AgentToolRegistry } from '@deepseek-ai/dsh-tools/pipeline'
import { TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import type { TypertContribution } from '@deepseek-ai/dsh-typert-registry'
import { z } from 'zod'
import { createModelTools, isContentTool, modelAdapterError, sourceKey } from './model-tools.js'
import type { ModelIdentity } from './model-tools.js'
import { isWorktreeCreationTool } from './runtime.js'
import { decisionToolParameters, parseDecisionReadQuery, modelToolDescription, modelToolHelp, parseRecordReadQuery, parseTeamRequest, recordCommandShape, RecordRequestError, recordToolParameters, type TeamRequest } from './model-tool-contract.js'
import { hasCollaborationToolHistory, isOwnedCollaborationReplayMessage, stripOwnedCollaborationReplay, TEAM_ROLE_SECTION } from './silent-replay.js'
import type { ReplayScope } from './silent-ptc-sdk.js'
import { projectSilentCompactionInput } from './silent-compaction.js'
import { modelEnvelope, previewText } from './controls/model-output.js'
import { createDomainControlsStorage } from './controls/storage.js'
import type { ControlsStorage } from './controls/storage.js'
import { parseControlsDocument } from './controls/state.js'
import type { ControlsAuthority, SessionControlsView, TrustedSession } from './controls/index.js'
import { createDomainInstrumentStorage } from './controls/instrument-storage.js'
import type { InstrumentStorage } from './controls/instrument-storage.js'
import { parseInstrumentCommand, parseInstrumentDocument } from './controls/instrument-state.js'
import type { InstrumentCommand } from './controls/instrument-state.js'
import { fullCollaboration, hasDisabledSkillUses, restoresSkillUses, skillUseBlock, INITIAL_POLICY, parsePolicyIntent, parsePolicySnapshot, resolvePolicy, selectedTools } from './controls/policy.js'
import type { EffectivePolicy, PolicyIntent, PolicySnapshot } from './controls/policy.js'
import { INITIAL_SUPERVISION_CONFIG, parseSupervisionConfigDocument, parseSupervisionConfigIntent, parseSupervisionConfigSnapshot, resolveSupervisionSettings } from './controls/supervision-config.js'
import type { SupervisionConfigIntent, SupervisionConfigSnapshot } from './controls/supervision-config.js'
import { SupervisionLedger } from './controls/supervision-ledger.js'
import type { SupervisionTicketRef } from './controls/supervision-ledger.js'
import { decideSupervisionTrigger, deterministicReview, hasSupervisionDeliveryEvidence, initialSupervisionDocument, makeSupervisionEpisode, parseSupervisionDocument, supervisionAgentText, withSupervisionEpisode } from './controls/supervision-audit.js'
import type { SupervisionDocument, SupervisionEpisode, SupervisionReview } from './controls/supervision-audit.js'
import { createDomainWindowStorage, parseWindowDocument, parseTicketWindowCommand } from './controls/windows.js'
import type { NativeRunningDepth, NativeSubagentActivity, WindowStorage, TicketWindowCommand } from './controls/windows.js'
import { createDomainResourceStorage, parseResourceDocument, resourceConsumptionProof } from './controls/resources.js'
import type { ResourceLifecycle, ResourceStorage } from './controls/resources.js'
import { createDomainVersionedStorage, versionedStorageProof, versionedTableProof } from './controls/versioned-storage.js'
import type { VersionedStorage } from './controls/versioned-storage.js'
import { RECOMMENDATION_REMOTE_NAMESPACE, RECOMMENDATION_REMOTE_CONTRIBUTION, parseOwnerDecisionPolicySaveRequest, parseOwnerDecisionPolicySnapshot, parseOwnerDecisionPolicySaveResult } from './controls/recommendation-contract.js'
import type { OwnerDecisionPolicySaveRequest, OwnerDecisionPolicySnapshot, OwnerDecisionPolicySaveResult } from './controls/recommendation-contract.js'
import { REMOTE_NAMESPACE, REMOTE_CONTRIBUTION, parseHostJson, createHostJsonRepresentation, parsePolicyGrants, parseResourceAction, parseSessionSummaryRequest, parseSessionSummaryBatch, parseInputProgress, parseObservedSessionRequest } from './controls/remote-contract.js'
import type { HostCaller, HostJson, LoaderImpact, PolicyGrants, ResourceAction, RuntimeSnapshot, WorkspaceRow, SessionSummaryRequest, SessionSummaryBatch, InputProgress, ObservedSessionResult, TeamSummary } from './controls/remote-contract.js'
import { boolean, ControlsError, freeze, id, increment, memoized, record, revision } from './controls/validation.js'

declare module '@deepseek-ai/dsh-llm/types' {
  interface MessageSourceMap {
    'workflows-edit-change': { readonly kind: 'workflows-edit-change'; readonly form: 'notice'; readonly summary: string }
    'workflows-controls-notification': { readonly kind: 'workflows-controls-notification'; readonly form: 'notice'; readonly summary: string; readonly notificationId: string; readonly ownerSessionId: string; readonly instrumentInstanceId: string; readonly businessRevision: number; readonly authorPrincipalId: string }
    'workflows-controls': { readonly kind: 'workflows-controls'; readonly form: 'snapshot'; readonly sections: readonly { readonly name: string; readonly text: string }[] }
    'workflows-controls-supervision': { readonly kind: 'workflows-controls-supervision'; readonly form: 'notice'; readonly summary: string; readonly episodeId: string; readonly ownerSessionId: string; readonly severity: 'alert' }
  }
}
function snapshotContent(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return '[' + value.map(snapshotContent).join(',') + ']'
  return '{' + Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([key, entry]) => JSON.stringify(key) + ':' + snapshotContent(entry)).join(',') + '}'
}
const immutableSnapshots = new WeakSet<UserMessage>()
export function makeSnapshotMessage(text: string, decisionOnly = false): UserMessage {
  if (typeof text !== 'string' || text.length > 262144 || text.includes('\0')) throw new ControlsError('invalid-input', 'snapshot must be bounded text')
  const message = freeze(createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'workflows-controls', form: 'snapshot', sections: [{ name: decisionOnly ? 'decision-instrument' : 'collaboration-instrument', text }] } }))
  immutableSnapshots.add(message)
  return message
}
/** Recognize only this plugin’s exact former tool-deferred snapshot shape, not notices or peer input. */
function isOwnedSnapshot(message: UserMessage): boolean {
  const { source, content } = message
  return source?.kind === 'workflows-controls' && source.form === 'snapshot'
    && Array.isArray(source.sections) && source.sections.length === 1
    && (source.sections[0]?.name === 'collaboration-instrument' || source.sections[0]?.name === 'decision-instrument')
    && content.length === 1 && content[0]?.type === 'text' && source.sections[0].text === content[0].text
}
export function makeSupervisionNotice(episode: SupervisionEpisode): UserMessage {
  const text = supervisionAgentText(episode)
  return createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'workflows-controls-supervision', form: 'notice', summary: text.slice(0, 240), episodeId: episode.episodeId, ownerSessionId: episode.ownerSessionId, severity: 'alert' } })
}

export const HOST_CAPABILITIES = freeze({
  nativeInitialChildCwd: 'unsupported', allNativeWakeAdmission: 'unsupported',
  multiRootGitWriteScopes: 'unsupported', managedToolRouting: 'supported',
  nativeLifecycleObservation: 'supported', dynamicContext: 'supported',
} as const)
export type HostCapabilities = Omit<typeof HOST_CAPABILITIES, 'nativeInitialChildCwd' | 'allNativeWakeAdmission'> & {
  readonly nativeInitialChildCwd: 'supported' | 'unsupported'
  readonly allNativeWakeAdmission: 'supported' | 'unsupported'
}
/** Which live seam carries an explicit initial child directory. Only `native` —
 * the upstream activation contract (0.2.1-alpha.2 and later, where the provider
 * itself resolves and records the request directory) — is supported. This plugin
 * loads no replacement provider, and the seam is not inferred from a version
 * string: only the public methods the actual service exposes authorize cwd
 * transmission. */
type InitialChildCwdSeam = 'native' | 'unsupported'
interface NativeActivationTask {
  readonly parent: Agent
  readonly prompt: { readonly type: 'text'; readonly text: string }[]
  readonly cwd?: string
  readonly maxDepth?: number
}
/** One structurally compatible call: RC3 consumes the top-level task, while RC1
 * consumes request. Both public implementations ignore the additional fields. */
interface NativeActivationSpec extends NativeActivationTask {
  readonly request: NativeActivationTask
  readonly provider: 'spawn' | 'fork'
  readonly label: string
  readonly childId: SessionId
  readonly signal: AbortSignal
  readonly delivery: 'parent'
}
interface NativeActivationFacade {
  readonly startActivation?: (spec: NativeActivationSpec) => Promise<{ readonly childId?: unknown; readonly messageId?: unknown; readonly result?: unknown }>
}
function initialChildCwdSeam(ctx: Context): InitialChildCwdSeam {
  const subagents = ctx.get('subagents') as (Context['subagents'] & NativeActivationFacade) | undefined
  if (!subagents) return 'unsupported'
  const directories = ctx.get('workingDirectory')
  // A mutable session directory need not match its immutable project header.
  // startActivation can still carry cwd, but without a start-specific observation
  // this adapter cannot confirm an explicit binding. Refuse before dispatch.
  if (directories && typeof Reflect.get(directories, 'set') === 'function') return 'unsupported'
  if (typeof subagents.startActivation === 'function' && typeof directories?.ensure === 'function') return 'native'
  return 'unsupported'
}
function hasNativeInitialChildCwd(ctx: Context): boolean {
  return initialChildCwdSeam(ctx) === 'native'
}
/** Structural view of the native subagent catalog seam; no Agent or provider class is fabricated. */
interface NativeSubagentRow {
  readonly id: unknown
  readonly kind: string
  readonly mode?: string
  readonly activity?: string
  readonly reason?: string
}
interface NativeSubagentLister {
  readonly rootOf?: (caller: Agent) => Agent
  readonly listDescendants?: (rootSessionId: SessionId, signal?: AbortSignal) => Promise<readonly SubagentDescendantListEntry[]>
  readonly listChildren?: (parentSessionId: SessionId, signal?: AbortSignal) => Promise<readonly SubagentCatalogEntry[]>
}
interface NativeTeamReader {
  isEnabled(caller: Agent): boolean
  listTasks?(caller: Agent): readonly { readonly id: string; readonly status: string; readonly revision?: number; readonly ownerId?: string; readonly ownerName?: string; readonly ready?: boolean }[]
}
type NativeTeamTask = { readonly status: 'pending' | 'in_progress' | 'completed' | 'deleted'; readonly revision: number | null; readonly ownerId: string | null; readonly ready: boolean | null }
interface TeamBoard { readonly tasks: ReadonlyMap<string, NativeTeamTask>; readonly modeEpoch: number; readonly proof: string }
interface TeamCut { readonly summary: TeamSummary; readonly token: string; readonly board?: TeamBoard }
/** Direct discovery rows have no kind/activity discriminator. Normalize at this adapter,
 * not in the counter, and keep malformed program data as an explicit coverage gap. */
function nativeDirectRows(value: unknown): readonly NativeSubagentRow[] {
  const malformed = (): NativeSubagentRow => ({ kind: 'diagnostic', id: null, reason: 'invalid' })
  if (!Array.isArray(value)) return [malformed()]
  return Array.from(value, value => {
    try {
      const row = record(value, 'native direct-child catalog row', ['id', 'createdAt', 'mode', 'label', 'name'])
      const childId = id(row.id, 'native catalog child id')
      if (typeof row.createdAt !== 'number' || !Number.isFinite(row.createdAt)
        || row.label !== undefined && typeof row.label !== 'string'
        || row.name !== undefined && typeof row.name !== 'string'
        || row.mode === 'continuable' && typeof row.label !== 'string') {
        throw new ControlsError('invalid-input', 'invalid native direct-child catalog fields')
      }
      if (row.mode === 'unknown') return { kind: 'diagnostic', id: childId, reason: 'unsupported' }
      if (row.mode !== 'one-shot' && row.mode !== 'continuable' && row.mode !== 'external') return malformed()
      return { kind: 'child', id: childId, mode: row.mode }
    } catch { return malformed() }
  })
}
function nativeSubagentLister(ctx: Context): NativeSubagentLister | undefined {
  const service = ctx.get('subagents') as NativeSubagentLister | undefined
  if (service === undefined || typeof service.listDescendants !== 'function' && typeof service.listChildren !== 'function') return undefined
  return service
}
export interface NativeCountDrift {
  /** The counted run whose live Agent disappeared without a paired `subagent/end`. */
  readonly sessionId: string
  /** The running-count delta the node event expected; +1 for every unpaired local start. */
  readonly expectedDelta: number
  /** Live running descendants observed at the reconciling node. */
  readonly observed: number
}
/** The published terminal outcome vocabulary for one child turn. `unobservable` is never a cause. */
export type NativeOutcomeKind = 'completed' | 'aborted' | 'blocked' | 'error' | 'max-tokens' | 'refusal' | 'interrupted' | 'unobservable'
/** One `turn/end` fact read from a child's own log, exactly as the session vocabulary publishes it. */
export interface NativeTurnEndFact {
  /** `unknown` marks a merge-extended kind this build cannot classify; it is never reported as a cause. */
  readonly kind: 'completed' | 'aborted' | 'blocked' | 'error' | 'max-tokens' | 'interrupted' | 'forked' | 'unknown'
  readonly turn: number
  readonly seq: number
  /** Published `TurnCancelCause` kind for an aborted turn; null when the log carried none. */
  readonly cause: string | null
  /** Published `LlmFailure` code/message verbatim (joined for display); null when none was published. */
  readonly diagnostic: string | null
}
/** A child's own log tail: the latest turn's matching end, plus the observed turn/seq. */
export interface NativeTurnObservation {
  readonly end: NativeTurnEndFact | null
  readonly lastTurn: number | null
  readonly lastSeq: number | null
}
/** Reads ONLY one child's own log. A rejected read is unobservable, never a guessed outcome. */
export type NativeTurnReader = (sessionId: string, signal?: AbortSignal, currentSource?: () => boolean, fromSeq?: number) => Promise<NativeTurnObservation>
/** One open terminal-outcome item the main agent is expected to handle. */
export interface NativeSubagentStop {
  /** Durable dedup key: child session id + turn, plus the host runId when the host supplied one. */
  readonly itemId: string
  readonly sessionId: string
  /** The turn whose outcome this item reports; null when no turn could be read. */
  readonly turn: number | null
  /** The published outcome. `unobservable` states the absence of a readable fact, never a cause. */
  readonly outcome: NativeOutcomeKind
  /** Published aborted cancel cause; null when unreadable or not an abort. */
  readonly cancelCause: string | null
  /** Published failure facts (LlmFailure code/message verbatim); null when the host supplied none. */
  readonly diagnostic: string | null
  /** Evidence pointer carried only by an `unobservable` outcome. */
  readonly evidence: { readonly sessionId: string; readonly turn: number | null; readonly seq: number | null } | null
  /** One-line mechanical observation; never a guessed cause. */
  readonly observed: string
}
/** An outcome item plus its owner, queued for the main-agent wake notification. */
export interface NativeSubagentStopEvent extends NativeSubagentStop {
  readonly ownerSessionId: string
}
/** Await a catalog call for at most its deadline: a callee that ignores its own signal, or a
 * single catalog read that never returns, still cannot hold a step or a snapshot read open. */
async function withinDeadline<T>(task: Promise<T>, deadline: AbortSignal): Promise<T> {
  const timeout = new Promise<{ readonly timedOut: true; readonly value: undefined; readonly error: undefined }>(resolve => {
    const fire = () => resolve({ timedOut: true, value: undefined, error: undefined })
    if (deadline.aborted) fire()
    else deadline.addEventListener('abort', fire, { once: true })
  })
  const settled = task.then(
    value => ({ timedOut: false as const, value, error: undefined }),
    error => ({ timedOut: false as const, value: undefined, error }))
  const outcome = await Promise.race([settled, timeout])
  if (outcome.timedOut) throw new ControlsError('deadline-exceeded', 'native subagent catalog did not answer within its budget')
  if (outcome.error !== undefined) throw outcome.error
  return outcome.value as T
}
/** A read path waits at most this long for the native catalog before stating a lower bound. */
const NATIVE_CATALOG_BUDGET_MS = 1_500
/** Following an inconclusive transient query, demand may retry after this backoff. */
const NATIVE_CATALOG_RETRY_MS = 30_000
const NATIVE_POLICY_UNAVAILABLE = 'native-subagent-collaboration-unavailable'
const RETRYABLE_NATIVE_CATALOG_REASONS = new Set([
  'native-subagent-listing-rejected', 'native-subagent-listing-timeout',
  'native-subagent-service-unavailable', 'native-subagent-diagnostic-unavailable',
])
interface NativeObservationPermit {
  readonly workspaceId: string
  readonly rebased: boolean
  liveOwner: WeakRef<Agent> | undefined
  readonly lifetime: AbortController
  readonly eventMembers: Set<string>
}
interface NativeStopAdmission {
  readonly stillCurrent: () => boolean
  /** Existing exact native run in this workspace's uninterrupted observation epoch; never child ACL. */
  readonly formerRunWorkspaceId: string | null
}
interface NativeRunningMembership {
  readonly ids: Set<string>
  known: boolean
  reason: string | null
  total: number
}
interface NativeRunState {
  /** True once the live Agent was observed `running`, so the run was part of the count. */
  counted: boolean
  /** True when an idle transition already explains a loss, so the run is not a suspect. */
  sawIdle: boolean
  /** Host runId for this activation, when a start/end edge supplied one. */
  runId: string | null
  /** The paired, trusted native start edge independently identified the direct creator. */
  startParentSessionId: string | null
  /** Weak incarnation proof for a counted/started run, never a retained Agent graph. */
  agent: WeakRef<Agent> | null
  /** Public next sequence at the start edge, before this activation can append any turns. */
  turnFrom?: { readonly seq: number; readonly session: WeakRef<Agent['session']> } | null
  displaced: boolean
  /** The exact recorded incarnation emitted agent/disposed after registry removal. */
  disposed: boolean
  /** Only unchanged legacy catalog provenance may bridge an unclosed legacy event chain. */
  legacySource: number | null
  /** In-flight classification token; null when none is pending. */
  settle: number | null
}
interface NativeRunningLedger {
  /** Runs observed running (or started) with no paired end; seeded at the first read. */
  readonly runs: Map<string, NativeRunState>
  readonly drifts: NativeCountDrift[]
  /** Open outcome items keyed by the durable dedup itemId; one open item per failed turn. */
  readonly stops: Map<string, NativeSubagentStop>
  /** Weak run provenance retained only while its terminal item remains open. */
  readonly terminalRuns: Map<string, NativeRunState>
  /** Bounded non-counting proofs awaiting native end publication after exact disposal. */
  readonly pendingEnds: Map<string, { readonly run: NativeRunState; readonly currentSource: () => boolean }>
  /** Live subagent ids a walk already failed to list, so a read never repeats that walk for them. */
  readonly unresolved: Set<string>
  /** Per-child activation generation: a stale classification never opens an item after a new run. */
  readonly generations: Map<string, number>
}
const NATIVE_PENDING_END_LIMIT = 64
/** Cancellations this owner side caused: a parent turn cancellation or the run's own disposal. */
const OWN_CANCEL_CAUSES = new Set(['parent', 'disposed'])
function jsonRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined
}
function boundedText(value: unknown, max: number): string | null {
  return typeof value === 'string' && value.length > 0 && value.length <= max && !value.includes('\u0000') ? value : null
}
function safeIndex(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null
}
/**
 * Read a child's own event suffix into the published turn-end vocabulary. Nothing is synthesized:
 * a reason kind this build does not recognize stays `unknown`, an aborted cause is the published
 * `TurnCancelCause` kind, and a failure diagnostic is the published `LlmFailure` code/message.
 */
export function observeNativeTurn(events: readonly SessionEvent[], fromSeq?: number): NativeTurnObservation {
  let lastTurn: number | null = null, lastSeq: number | null = null, end: NativeTurnEndFact | null = null
  let started = false
  for (const event of events) {
    const data = jsonRecord((event as { readonly data?: unknown }).data)
    const turn = safeIndex(data?.turn), seq = safeIndex((event as { readonly seq?: unknown }).seq)
    if (fromSeq !== undefined && (seq === null || seq < fromSeq)) continue
    if (seq !== null) lastSeq = seq
    if (turn === null || seq === null) continue
    if (event.type === 'turn/start') {
      if (lastTurn !== turn || !started) end = null
      started = true
      lastTurn = turn
      continue
    }
    // A baseline may contain a partial own suffix (for example, a fork). Once a start
    // is observed, older or unrelated turn events cannot choose the subject of the result.
    if (!started && fromSeq === undefined && turn !== lastTurn) { lastTurn = turn; end = null }
    if (event.type !== 'turn/end' || turn !== lastTurn || data === undefined) continue
    const reason = jsonRecord(data.reason), kind = reason?.kind
    if (kind === 'error') {
      const failure = jsonRecord(reason?.error)
      const code = boundedText(failure?.code, 256), message = boundedText(failure?.message, 4096)
      const parts = [code, message].filter((part): part is string => part !== null)
      end = freeze({ kind, turn, seq, cause: null, diagnostic: parts.length === 0 ? null : parts.join(': ') })
    } else if (kind === 'aborted') {
      end = freeze({ kind, turn, seq, cause: boundedText(jsonRecord(reason?.reason)?.kind, 64), diagnostic: null })
    } else if (kind === 'completed' || kind === 'blocked' || kind === 'max-tokens' || kind === 'interrupted' || kind === 'forked') {
      end = freeze({ kind, turn, seq, cause: null, diagnostic: null })
    } else {
      // Merge-extended kind: a turn ended, but this build cannot claim why.
      end = freeze({ kind: 'unknown', turn, seq, cause: null, diagnostic: null })
    }
  }
  return freeze({ end, lastTurn, lastSeq })
}
/**
 * Event-driven native running count for one mount.
 *
 * Creator membership is enriched from one direct catalog (legacy recursive-only services
 * retain their existing fallback), only at membership-change nodes (agent/created, agent/disposed,
 * `subagent/catalog`, unknown subagent/start-end ids, a first baseline read, or a read that
 * finds a live descendant the membership does not know). A read is O(live agents) and performs
 * no catalog IO once membership is fresh. Exact public runtime-root facts supplement root
 * owners across cold creator gaps; nonroot owners still require creator ancestry proof.
 *
 * The count is the host's live run status: descendant subagents whose live `Agent.status` is
 * `running`. The catalog `activity` field is session residency, not execution, so idle
 * resident children stay out of the count. External children own no local Agent and are never
 * counted.
 *
 * `subagent/start` / `subagent/end` build an expected-run ledger. The installed host
 * publishes `subagent/start` before the child's driver wakes (dsh-subagent emits the start edge
 * during materialization and delivers the initial prompt afterwards), so a start's own node does
 * not reconcile it; the following node reconciles it against the live set.
 *
 * Terminal outcomes come from the host's own vocabulary, never from inference:
 * - Primary path: a `subagent/end` edge carries the published `stopReason`; any non-`completed`
 *   reason opens one item (a `completed` run is an ordinary slot release).
 * - Reconciliation path: a counted run that lost its live Agent with no paired end and no idle
 *   transition is a suspect; ONLY that child's own log is read. A `turn/end` is classified
 *   only if it belongs to the latest started turn and, when known, to this activation's suffix.
 *   An unreadable log or missing matching `turn/end` yields an
 *   `unobservable` item carrying an evidence pointer - never a guessed cause.
 * Items dedup on child session id + turn (plus the host runId when supplied), so a repeated node
 * observation reuses the same durable item and a later failing turn is a new item. An item clears
 * when the child runs again, its start edge arrives, or a late end arrives. A run that never
 * entered the count is never reported, and an unreadable catalog never produces an outcome claim.
 */
class NativeRunningCounter {
  readonly #liveAgents: () => readonly Agent[]
  readonly #liveAgent: (sessionId: string) => Agent | undefined
  readonly #lister: () => NativeSubagentLister | undefined
  readonly #directChildren: ((owner: SessionId, signal?: AbortSignal) => Promise<unknown>) | undefined
  readonly #signal: AbortSignal | undefined
  readonly #onStop: ((event: NativeSubagentStopEvent, admission: NativeStopAdmission) => void) | undefined
  readonly #turnReader: NativeTurnReader
  readonly #readPolicy: (owner: string, signal?: AbortSignal) => Promise<EffectivePolicy | undefined>
  readonly #permits = new Map<string, NativeObservationPermit>()
  readonly #suspendedStops = new Map<string, { readonly workspaceId: string; readonly stops: Map<string, NativeSubagentStop> }>()
  #committedPolicy: PolicySnapshot | undefined
  readonly #members = new Map<string, NativeRunningMembership>()
  readonly #ledgers = new Map<string, NativeRunningLedger>()
  readonly #idOwners = new Map<string, Set<string>>()
  readonly #tails = new Map<string, Promise<unknown>>()
  readonly #revisions = new Map<string, number>()
  readonly #walkStates = new Map<string, { running: boolean; dirty: boolean; notBefore: number; retryAfter: number }>()
  readonly #reconcileDue = new Map<string, Set<string>>()
  readonly #walkTokens = new Map<string, number>()
  readonly #appliedWalks = new Map<string, number>()
  readonly #identities = new WeakMap<object, number>()
  #nextIdentity = 0
  #identity(value: object): number {
    // Cordis's public original symbol distinguishes providers, not transient scoped wrappers.
    const original: unknown = Reflect.get(value, symbols.original)
    const target = original !== null && (typeof original === 'object' || typeof original === 'function') ? original : value
    let token = this.#identities.get(target)
    if (token === undefined) { token = ++this.#nextIdentity; this.#identities.set(target, token) }
    return token
  }
  #rootMethodIdentity(service: NativeSubagentLister | undefined): number | null {
    if (service === undefined) return null
    // Cordis may create a fresh scoped wrapper each time the method is read.
    // Compare its original service's function, but call via the scoped service.
    const method: unknown = Reflect.get(Reflect.get(service, symbols.original) ?? service, 'rootOf')
    return typeof method === 'function' ? this.#identity(method) : null
  }
  #legacySource(): number | null {
    const service = this.#lister()
    return service === undefined || service.rootOf !== undefined ? null : this.#identity(service)
  }
  readonly #startEpochs = new Map<string, number>()
  #turnSource(owner: string, sessionId: string, source: NativeRunState, permitted = true): () => boolean {
    if (!permitted) return () => false
    const turnFrom = source.turnFrom
    const ownerAgent = this.#liveAgent(owner), ownerRef = ownerAgent === undefined ? null : new WeakRef(ownerAgent)
    const service = this.#lister(), provider = service === undefined ? null : this.#identity(service)
    const method = this.#rootMethodIdentity(service)
    const epoch = this.#startEpochs.get(sessionId) ?? 0
    let rootRef: WeakRef<Agent> | null = null
    try {
      const current = this.#liveAgent(sessionId) ?? ownerAgent
      if (current !== undefined && service?.rootOf !== undefined) rootRef = new WeakRef(service.rootOf(current))
    } catch { return () => false }
    return () => {
      const expected = source.agent?.deref(), expectedOwner = ownerRef?.deref(), current = this.#liveAgent(sessionId)
      if (source.displaced || expected === undefined || expectedOwner === undefined || this.#liveAgent(owner) !== expectedOwner
        || (this.#startEpochs.get(sessionId) ?? 0) !== epoch || (current === undefined ? !source.disposed : current !== expected)) return false
      if (turnFrom != null && expected.session !== turnFrom.session.deref()) return false
      const now = this.#lister()
      if ((now === undefined ? null : this.#identity(now)) !== provider
        || this.#rootMethodIdentity(now) !== method) return false
      try {
        if (now?.rootOf !== undefined) {
          const root = rootRef?.deref()
          if (root === undefined || this.#liveAgent(String(root.id)) !== root || now.rootOf(root) !== root
            || now.rootOf(current ?? expectedOwner) !== root) return false
        }
        return current === undefined || this.#ownersFor(sessionId, current).has(owner)
      } catch { return false }
    }
  }
  /** undefined means revoked; null means the admitted enrichment had no readable turn. */
  async #observeRunTurn(owner: string, sessionId: string, currentSource: () => boolean, permit: NativeObservationPermit, fromSeq?: number): Promise<NativeTurnObservation | null | undefined> {
    if (!await this.#verify(owner, permit) || this.#active(owner) !== permit) return undefined
    const current = () => this.#active(owner) === permit && currentSource()
    let observation: NativeTurnObservation | null = null
    if (current()) {
      const signal = this.#signal === undefined ? permit.lifetime.signal : AbortSignal.any([this.#signal, permit.lifetime.signal])
      try { observation = await this.#turnReader(sessionId, signal, current, fromSeq) } catch { observation = null }
    }
    if (!await this.#verify(owner, permit) || this.#active(owner) !== permit) return undefined
    return current() ? observation : null
  }
  #settles = 0
  constructor(options: { readonly liveAgents: () => readonly Agent[]; readonly liveAgent: (sessionId: string) => Agent | undefined; readonly lister: () => NativeSubagentLister | undefined; readonly directChildren?: (owner: SessionId, signal?: AbortSignal) => Promise<unknown>; readonly signal?: AbortSignal; readonly onStop?: (event: NativeSubagentStopEvent, admission: NativeStopAdmission) => void; readonly turnReader?: NativeTurnReader; readonly readPolicy: (owner: string, signal?: AbortSignal) => Promise<EffectivePolicy | undefined> }) {
    this.#liveAgents = options.liveAgents; this.#liveAgent = options.liveAgent; this.#lister = options.lister; this.#directChildren = options.directChildren; this.#signal = options.signal; this.#onStop = options.onStop
    this.#turnReader = options.turnReader ?? (async () => { throw new ControlsError('feature-disabled', 'child session log observation is unavailable') })
    this.#readPolicy = options.readPolicy
  }
  /** Revoke at the durable policy cut, before the writer resumes or another save can re-enable it. */
  policyCommitted(policy: PolicySnapshot): void {
    if (this.#committedPolicy?.revision === policy.revision) return
    this.#committedPolicy = policy
    for (const [owner, permit] of this.#permits) {
      if (!fullCollaboration(resolvePolicy(policy, permit.workspaceId, true))) this.#forgetOwner(owner, permit)
    }
  }
  policyUnavailable(): void {
    for (const [owner, permit] of this.#permits) this.#forgetOwner(owner, permit)
  }
  #forgetOwner(owner: string, permit: NativeObservationPermit): void {
    this.#permits.delete(owner)
    const stops = this.#ledgers.get(owner)?.stops
    // Already-published facts remain readable on re-enable, without old run routing or a new wake.
    if (stops?.size) this.#suspendedStops.set(owner, { workspaceId: permit.workspaceId, stops })
    this.#members.delete(owner); this.#ledgers.delete(owner); this.#tails.delete(owner)
    this.#walkStates.delete(owner); this.#reconcileDue.delete(owner); this.#walkTokens.delete(owner); this.#appliedWalks.delete(owner)
    for (const id of permit.eventMembers) {
      const owners = this.#idOwners.get(id)
      owners?.delete(owner)
      if (owners?.size === 0) { this.#idOwners.delete(id); this.#startEpochs.delete(id) }
    }
    this.#bump(owner)
    permit.lifetime.abort()
  }
  #active(owner: string): NativeObservationPermit | undefined {
    return this.#signal?.aborted === true ? undefined : this.#permits.get(owner)
  }
  #rememberOwner(owner: string, child: string): void {
    this.#permits.get(owner)!.eventMembers.add(child)
    const owners = this.#idOwners.get(child) ?? new Set<string>()
    owners.add(owner); this.#idOwners.set(child, owners)
  }
  async #permitForRead(owner: string, signal?: AbortSignal): Promise<NativeObservationPermit | undefined> {
    const prior = this.#active(owner), live = this.#liveAgent(owner)
    // An ordinary read is a memory-only projection from the same exact live owner. Public
    // Runtime views and background I/O authorize independently; policy commits revoke here.
    if (live !== undefined && prior?.liveOwner?.deref() === live) return prior
    const policy = await this.#readPolicy(owner, signal)
    if (signal?.aborted === true || this.#signal?.aborted === true || this.#liveAgent(owner) !== live) return undefined
    const current = this.#active(owner)
    if (prior !== undefined && prior !== current) return undefined
    const committed = this.#committedPolicy
    if (!fullCollaboration(policy) || committed !== undefined && !fullCollaboration(resolvePolicy(committed, policy.controlWorkspaceId, true))) {
      if (current !== undefined) this.#forgetOwner(owner, current)
      return undefined
    }
    const liveOwner = live === undefined ? undefined : new WeakRef(live)
    if (current?.workspaceId === policy.controlWorkspaceId) { current.liveOwner = liveOwner; return current }
    if (current !== undefined) this.#forgetOwner(owner, current)
    if (committed !== undefined && policy.configurationRevision < committed.revision) return undefined
    const permit = { workspaceId: policy.controlWorkspaceId, rebased: this.#revisions.has(owner), liveOwner, lifetime: new AbortController(), eventMembers: new Set<string>() }
    this.#permits.set(owner, permit)
    return permit
  }
  /** Queued work must still be admitted for the same trusted workspace at its effect boundary.
   * Existing run/source identity separately fences new edges and cold-log enrichment. */
  async #verify(owner: string, permit: NativeObservationPermit): Promise<boolean> {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (this.#active(owner) !== permit) return false
      const live = this.#liveAgent(owner)
      const policy = await this.#readPolicy(owner, permit.lifetime.signal)
      if (this.#active(owner) !== permit) return false
      if (this.#liveAgent(owner) !== live) continue
      if (fullCollaboration(policy) && policy.controlWorkspaceId === permit.workspaceId) {
        permit.liveOwner = live === undefined ? undefined : new WeakRef(live)
        return true
      }
      break
    }
    this.#forgetOwner(owner, permit)
    return false
  }
  /** Serialize per-owner refreshes so a read after a node awaits that node's walk, never a second one. */
  #serial<T>(owner: string, task: () => Promise<T>): Promise<T> {
    const prior = this.#tails.get(owner) ?? Promise.resolve()
    const next = prior.then(task, task)
    const tail = next.then(() => undefined, () => undefined)
    this.#tails.set(owner, tail)
    // Drop the per-owner chain entry once it settles: otherwise every owner that ever walked
    // keeps a promise for the process lifetime.
    void tail.then(() => { if (this.#tails.get(owner) === tail) this.#tails.delete(owner) }, () => undefined)
    return next
  }
  /** Walk first, then reconcile: a stop is never claimed from a catalog this node just lost.
   * A burst of membership-change events shares one walk: a walk already in flight absorbs later
   * events into one further walk instead of queueing one catalog read per event. */
  #afterWalk(owner: string, task: () => void): void {
    const permit = this.#active(owner)
    if (permit === undefined) return
    const state = this.#walkState(owner)
    if (state.running) { state.dirty = true; return }
    state.dirty = false
    state.running = true
    void this.#serial(owner, async () => {
      try {
        if (this.#active(owner) !== permit) return
        if (performance.now() >= state.notBefore) await this.#refreshNow(owner, permit)
        if (this.#active(owner) !== permit) return
        task()
      } finally { state.running = false }
      if (state.dirty) { state.dirty = false; this.#afterWalk(owner, () => this.#reconcile(owner)) }
    }).catch(() => undefined)
  }
  #walkState(owner: string): { running: boolean; dirty: boolean; notBefore: number; retryAfter: number } {
    let state = this.#walkStates.get(owner)
    if (state === undefined) {
      state = { running: false, dirty: false, notBefore: 0, retryAfter: 0 }
      this.#walkStates.set(owner, state)
    }
    return state
  }
  #bump(owner: string): void { this.#revisions.set(owner, (this.#revisions.get(owner) ?? 0) + 1) }
  /** Coalesce reconciliation for one owner into the current microtask turn. A status burst must
   * not rebuild the live index once per event; the skip set keeps a starting child from being
   * classified as a lost run before its running edge lands. */
  #reconcileSoon(owner: string, skip?: string): void {
    const due = this.#reconcileDue.get(owner)
    if (due !== undefined) { if (skip !== undefined) due.add(skip); return }
    const skips = new Set<string>()
    if (skip !== undefined) skips.add(skip)
    this.#reconcileDue.set(owner, skips)
    queueMicrotask(() => {
      if (this.#reconcileDue.get(owner) !== skips) return
      this.#reconcileDue.delete(owner)
      this.#reconcile(owner, skips.size === 0 ? undefined : skips)
    })
  }
  async #refreshNow(owner: string, permit: NativeObservationPermit): Promise<void> {
    if (!await this.#verify(owner, permit) || this.#active(owner) !== permit) return
    this.#bump(owner)
    const list = this.#lister(), current = this.#members.get(owner)
    if (list === undefined) {
      if (current !== undefined) { current.known = false; current.reason = 'native-subagent-service-unavailable' }
      return
    }
    const control = this.#signal === undefined ? permit.lifetime.signal : AbortSignal.any([permit.lifetime.signal, this.#signal])
    const deadline = AbortSignal.timeout(NATIVE_CATALOG_BUDGET_MS)
    // The deadline bounds what this walk waits for, not the host's projection build. Aborting a
    // slow build makes every retry start over (a large owner log then times out forever); letting
    // it finish once lets the host cache the projection and a late result restore membership.
    const token = (this.#walkTokens.get(owner) ?? 0) + 1
    this.#walkTokens.set(owner, token)
    const liveOwner = this.#liveAgent(owner), ownerRef = liveOwner === undefined ? null : new WeakRef(liveOwner)
    const provider = this.#identity(list)
    const currentWalk = () => {
      const service = this.#lister()
      const expected = ownerRef?.deref()
      return this.#active(owner) === permit && this.#walkTokens.get(owner) === token
        && this.#liveAgent(owner) === expected && (ownerRef === null || expected !== undefined)
        && service !== undefined && this.#identity(service) === provider
    }
    // Exactly one direct-children read. The full-subtree walk this replaces reads every
    // descendant's own session log, which is unbounded work on a read path (measured on a live
    // profile: 2048 descendant logs, 2.1 GB, a baseline walk that never finished); the resident
    // subtree comes from live creator links plus exact runtime-root membership, without cold IO.
    const listing: Promise<readonly NativeSubagentRow[]> = (async () => typeof list.listChildren === 'function'
      ? list.listChildren(SessionId(owner), control).then(nativeDirectRows)
      : list.rootOf !== undefined && this.#directChildren !== undefined
        ? this.#directChildren(SessionId(owner), control).then(nativeDirectRows)
        : list.listDescendants!(SessionId(owner), control))()
    listing.catch(() => undefined)
    let rows: readonly NativeSubagentRow[]
    try {
      rows = await withinDeadline(listing, AbortSignal.any([deadline, control]))
    } catch {
      if (!currentWalk()) return
      const reason = deadline.aborted ? 'native-subagent-listing-timeout' : 'native-subagent-listing-rejected'
      if (current !== undefined) { current.known = false; current.reason = reason }
      else this.#members.set(owner, { ids: new Set(), known: false, reason, total: 0 })
      const state = this.#walkState(owner)
      state.retryAfter = performance.now() + NATIVE_CATALOG_RETRY_MS
      if (deadline.aborted) {
        // Keep the stated lower bound, but let the in-flight build complete. A late result is
        // applied only while this is still the newest attempt for the same owner and provider.
        state.notBefore = state.retryAfter
        void listing.then(
          async lateRows => { if (currentWalk() && await this.#verify(owner, permit) && currentWalk() && this.#applyWalk(owner, permit, token, lateRows)) this.#reconcile(owner) },
          () => undefined).catch(() => undefined)
      }
      return
    }
    if (currentWalk() && await this.#verify(owner, permit) && currentWalk()) this.#applyWalk(owner, permit, token, rows)
  }
  /** Publish only into the current admission and attempt. */
  #applyWalk(owner: string, permit: NativeObservationPermit, token: number, rows: readonly NativeSubagentRow[]): boolean {
    if (this.#active(owner) !== permit || token !== this.#walkTokens.get(owner) || token <= (this.#appliedWalks.get(owner) ?? 0)) return false
    this.#appliedWalks.set(owner, token)
    const state = this.#walkState(owner)
    state.notBefore = 0
    const current = this.#members.get(owner)
    const children = rows.filter(row => row.kind === 'child')
    const diagnostic = rows.find(row => row.kind !== 'child')
    const ids = new Set<string>(current?.ids ?? [])
    for (const row of children) ids.add(String(row.id))
    for (const member of this.#liveSubtree(owner, ids)) ids.add(member)
    const reason = diagnostic === undefined ? null : 'native-subagent-diagnostic-' + (diagnostic.reason ?? 'unknown')
    state.retryAfter = reason !== null && RETRYABLE_NATIVE_CATALOG_REASONS.has(reason) ? performance.now() + NATIVE_CATALOG_RETRY_MS : 0
    this.#members.set(owner, { ids, total: Math.max(ids.size, children.length), known: diagnostic === undefined, reason })
    for (const childId of ids) this.#rememberOwner(owner, childId)
    this.#bump(owner)
    return true
  }
  /** Seed only proven live creator membership: no catalog, no session log, no IO. Publication
   * separately supplements exact runtime-root facts or reports an unclosed chain as unknown. */
  #adoptLiveMembership(owner: string, live: Map<string, Agent>): void {
    const membership: NativeRunningMembership = { ids: new Set<string>(), total: 0, known: true, reason: null }
    this.#absorbLiveMembership(owner, membership, live)
    this.#members.set(owner, membership)
  }
  /** Add every resident member the live index can see right now. Called on each read, so a child
   * created a moment ago is counted by the very next read with no catalog round trip; catalog
   * enumeration then only ever adds non-resident descendants and branch diagnostics. */
  #absorbLiveMembership(owner: string, membership: NativeRunningMembership, live: Map<string, Agent> = this.#liveIndex()): void {
    const added = this.#liveSubtree(owner, membership.ids, live)
    if (added.length === 0) return
    for (const member of added) {
      membership.ids.add(member)
      this.#rememberOwner(owner, member)
    }
    membership.total = Math.max(membership.total, membership.ids.size)
  }
  /** Resident subtree membership from the live Agent index alone: the direct children admit
   * their own resident children, transitively. Reads no session log, bounded by the live count. */
  #liveSubtree(owner: string, known: ReadonlySet<string>, live: Map<string, Agent> = this.#liveIndex()): string[] {
    const members = new Set(known), added: string[] = []
    for (let pass = 0; pass < 64; pass += 1) {
      let grew = false
      for (const agent of live.values()) {
        if (agent.session.header.origin !== 'subagent') continue
        const sessionId = String(agent.id)
        if (members.has(sessionId)) continue
        const parent = agent.session.header.parentSession
        if (parent === undefined) continue
        const candidate = String(parent)
        if (candidate !== owner && !members.has(candidate)) continue
        members.add(sessionId); added.push(sessionId); grew = true
      }
      if (!grew) break
    }
    return added
  }
  #liveIndex(): Map<string, Agent> {
    const index = new Map<string, Agent>()
    for (const agent of this.#liveAgents()) index.set(String(agent.id), agent)
    return index
  }
  /**
   * Edge distance from the owner to one live descendant; a direct child is 1. A chain that never
   * reaches the owner, a missing live parent or a cycle is unmeasurable and stays null, never a
   * fabricated depth. Bounded by the same 64-level walk the resident subtree uses.
   */
  #depthOf(owner: string, sessionId: string, live: Map<string, Agent>): number | null {
    const seen = new Set<string>()
    let cursor = sessionId, depth = 0
    while (cursor !== owner) {
      if (seen.has(cursor) || depth >= 64) return null
      seen.add(cursor)
      const parent = live.get(cursor)?.session.header.parentSession
      if (parent === undefined) return null
      depth += 1
      cursor = String(parent)
    }
    return depth
  }
  /** Depth structure of one running set: every counted run lands in exactly one bucket. */
  #depthStructure(owner: string, running: ReadonlySet<string>, live: Map<string, Agent>): NativeRunningDepth {
    const levels = new Map<number, number>()
    let unknown = 0
    for (const sessionId of running) {
      const depth = this.#depthOf(owner, sessionId, live)
      if (depth === null) { unknown += 1; continue }
      levels.set(depth, (levels.get(depth) ?? 0) + 1)
    }
    let direct = 0, deeper = 0
    const published: Record<string, number> = {}
    for (const distance of [...levels.keys()].sort((left, right) => left - right)) {
      const count = levels.get(distance)!
      published[String(distance)] = count
      if (distance === 1) direct += count
      else deeper += count
    }
    return freeze({ direct, deeper, unknown, levels: freeze(published) })
  }
  #running(owner: string, live: Map<string, Agent>, membership: NativeRunningMembership): Set<string> {
    return this.#runningIds(live, this.#runtimeMembership(owner, membership, live).ids)
  }
  #runningIds(live: ReadonlyMap<string, Agent>, members: ReadonlySet<string>): Set<string> {
    const running = new Set<string>()
    for (const sessionId of members) {
      const agent = live.get(sessionId)
      if (agent?.session.header.origin === 'subagent' && agent.status === 'running') running.add(sessionId)
    }
    return running
  }
  /** Creator ancestry and runtime-tree ownership are deliberately different proofs. Only an
   * exact registry root owner may use a shared runtime root to bridge cold creator edges.
   * This synchronous fact is count-only: it never enters session/business authorization. */
  #runtimeMembership(owner: string, membership: NativeRunningMembership, live: ReadonlyMap<string, Agent>, foreign?: Set<string>): { ids: Set<string>; reason: string | null; token: string } {
    const ids = new Set<string>(), service = this.#lister(), ownerAgent = live.get(owner)
    const serviceSource: object | undefined = service === undefined ? undefined : Reflect.get(service, symbols.original) ?? service
    const facts: unknown[] = [serviceSource === undefined ? null : this.#identity(serviceSource), this.#rootMethodIdentity(service)]
    let root: Agent | undefined, reason: string | null = null
    const rootOf = (agent: Agent): Agent => {
      const found = service!.rootOf!(agent)
      if (live.get(String(agent.id)) !== agent || live.get(String(found.id)) !== found
        || String(found.session.header.id) !== String(found.id) || service!.rootOf!(found) !== found) {
        throw new Error('native runtime root is not the exact registry root')
      }
      return found
    }
    if (service?.rootOf !== undefined) {
      try {
        if (ownerAgent === undefined) throw new Error('owner is not live')
        root = rootOf(ownerAgent)
        facts.push([owner, this.#identity(ownerAgent), String(root.id), this.#identity(root)])
      }
      catch { reason = 'native-subagent-runtime-root-unavailable' }
    }
    for (const agent of live.values()) {
      if (String(agent.id) === owner || agent.session.header.origin !== 'subagent') continue
      let sameTree: boolean | undefined
      if (service?.rootOf !== undefined) {
        try {
          const candidateRoot = rootOf(agent)
          if (root !== undefined) sameTree = candidateRoot === root
          // A verified different tree is not an owner dependency. Its later entry into this
          // tree still changes the next token; rejected/unclosed evidence remains unknown.
          if (sameTree !== false) facts.push([String(agent.id), this.#identity(agent), String(candidateRoot.id), this.#identity(candidateRoot)])
        }
        catch { reason = 'native-subagent-runtime-root-unavailable' }
      }
      if (sameTree === false) { foreign?.add(String(agent.id)); continue }
      if (sameTree === true && root === ownerAgent) { ids.add(String(agent.id)); continue }
      // A known catalog member or a closed creator chain proves nonroot ancestry, never siblings.
      let cursor: string | undefined = String(agent.id), relation: boolean | undefined
      const seen = new Set<string>()
      while (cursor !== undefined) {
        if (cursor === owner || membership.ids.has(cursor)) { relation = true; break }
        if (seen.has(cursor) || seen.size >= 64) break
        seen.add(cursor)
        const current = live.get(cursor)
        if (current === undefined) break
        if (current.session.header.origin !== 'subagent') { relation = false; break }
        cursor = current.session.header.parentSession
      }
      if (relation === true) ids.add(String(agent.id))
      else if (relation === undefined && reason === null) reason = 'native-subagent-membership-unproven'
    }
    return { ids, reason, token: createHash('sha256').update(JSON.stringify([facts, reason])).digest('hex') }
  }
  /** A live subagent belongs to the owner when its parent chain reaches the owner or a known descendant. */
  #inOwnerSubtree(owner: string, agent: Agent, membership: NativeRunningMembership, live: Map<string, Agent>): boolean {
    let cursor = agent.session.header.parentSession
    const seen = new Set<string>()
    while (cursor !== undefined) {
      const current = String(cursor)
      if (current === owner || membership.ids.has(current)) return true
      if (seen.has(current)) return false
      seen.add(current)
      const parent = live.get(current)
      if (parent === undefined) return false
      cursor = parent.session.header.parentSession
    }
    return false
  }
  #unknownLiveMembers(owner: string, membership: NativeRunningMembership, ledger: NativeRunningLedger, live: Map<string, Agent>): string[] {
    const unknown: string[] = []
    for (const agent of live.values()) {
      if (agent.session.header.origin !== 'subagent') continue
      const sessionId = String(agent.id)
      if (membership.ids.has(sessionId) || ledger.unresolved.has(sessionId)) continue
      if (this.#inOwnerSubtree(owner, agent, membership, live)) unknown.push(sessionId)
    }
    return unknown
  }
  #ownersFor(sessionId: string, agent?: Agent): Set<string> {
    const owners = new Set<string>()
    if (this.#permits.size === 0) return owners
    const direct = (candidate: string | undefined): void => {
      if (candidate === undefined) return
      if (this.#members.has(candidate)) owners.add(candidate)
      for (const owner of this.#idOwners.get(candidate) ?? []) owners.add(owner)
    }
    direct(sessionId)
    direct(agent?.session.header.parentSession === undefined ? undefined : String(agent.session.header.parentSession))
    if (agent !== undefined) {
      const ancestry = (owner: string): boolean | undefined => {
        let parent = agent.session.header.parentSession
        const seen = new Set<string>()
        while (parent !== undefined && seen.size < 64 && !seen.has(String(parent))) {
          const current = String(parent)
          if (current === owner) return true
          seen.add(current)
          const ancestor = this.#liveAgent(current)
          if (ancestor === undefined) return undefined
          if (ancestor.session.header.origin !== 'subagent') return false
          parent = ancestor.session.header.parentSession
        }
        return undefined
      }
      const service = this.#lister()
      if (service?.rootOf !== undefined) {
        // Reverse IDs are discovery hints, not authority for this incarnation's events.
        // Revalidate the exact registry Agent/root through the currently loaded service.
        if (this.#liveAgent(sessionId) !== agent) return new Set()
        try {
          const root = service.rootOf(agent)
          if (this.#liveAgent(String(root.id)) !== root || service.rootOf(root) !== root) return new Set()
          direct(String(root.id))
          for (const owner of owners) {
            const ownerAgent = this.#liveAgent(owner)
            if (ownerAgent === root) continue
            try {
              if (ownerAgent === undefined || service.rootOf(ownerAgent) !== root) { owners.delete(owner); continue }
            } catch { owners.delete(owner); continue }
            if (ancestry(owner) !== true) owners.delete(owner)
          }
        } catch { return new Set() }
      } else {
        if (this.#liveAgent(sessionId) !== agent) return new Set()
        const source = this.#legacySource()
        for (const owner of owners) {
          const related = ancestry(owner), run = this.#ledgers.get(owner)?.runs.get(sessionId)
          if (related !== true && (related === false || run?.agent?.deref() !== agent || run.displaced
            || source === null || run.legacySource !== source)) owners.delete(owner)
        }
      }
    }
    for (const owner of owners) if (this.#active(owner) === undefined) owners.delete(owner)
    return owners
  }
  #generation(ledger: NativeRunningLedger, sessionId: string): number {
    return ledger.generations.get(sessionId) ?? 0
  }
  /** Every new activation invalidates an in-flight classification of the previous run. */
  #activate(ledger: NativeRunningLedger, sessionId: string): void {
    ledger.generations.set(sessionId, this.#generation(ledger, sessionId) + 1)
  }
  /** Durable dedup key: sessionId[:runId]:turn; `unknown` is the turn slot when none could be read. */
  #itemId(sessionId: string, runId: string | null, turn: number | null): string {
    return sessionId + ':' + (runId === null ? '' : runId + ':') + (turn === null ? 'unknown' : String(turn))
  }
  /** Open exactly one durable dedup item and queue exactly one wake for it. */
  #openStop(owner: string, ledger: NativeRunningLedger, item: NativeSubagentStop, source: NativeRunState, currentSource: () => boolean, witnessedFormerRun: boolean): void {
    const permit = this.#active(owner)
    if (permit === undefined || this.#ledgers.get(owner) !== ledger || ledger.stops.has(item.itemId)) return
    ledger.stops.set(item.itemId, item)
    ledger.terminalRuns.set(item.sessionId, source)
    this.#bump(owner)
    const queued: NativeSubagentStopEvent = { ownerSessionId: owner, ...item }
    this.#onStop?.(queued, freeze({
      stillCurrent: () => this.#active(owner) === permit && ledger.stops.get(item.itemId) === item && (witnessedFormerRun || currentSource()),
      formerRunWorkspaceId: witnessedFormerRun ? permit.workspaceId : null,
    }))
  }
  /** An item clears when the child runs again, its start edge arrives, or a late end arrives. */
  #closeSessionStops(owner: string, ledger: NativeRunningLedger, sessionId: string): void {
    let closed = false
    ledger.pendingEnds.delete(sessionId)
    ledger.terminalRuns.delete(sessionId)
    for (const [itemId, item] of ledger.stops) if (item.sessionId === sessionId) { ledger.stops.delete(itemId); closed = true }
    if (closed) this.#bump(owner)
  }
  /** An `unobservable` item carries the evidence pointer and never a cause. */
  #unobservable(sessionId: string, runId: string | null, turn: number | null, seq: number | null, observed: string): NativeSubagentStop {
    return freeze({ itemId: this.#itemId(sessionId, runId, turn), sessionId, turn, outcome: 'unobservable', cancelCause: null, diagnostic: null,
      evidence: freeze({ sessionId, turn, seq }), observed })
  }
  /**
   * Reconciliation path: classify one suspect child from its own log tail. `observation === null`
   * means the log could not be read; both that and a missing `turn/end` are unobservable.
   */
  async #classifySuspect(owner: string, run: NativeRunState, token: number, sessionId: string, runIdFact: string | null, generation: number, currentSource: () => boolean, permit: NativeObservationPermit): Promise<void> {
    const observation = await this.#observeRunTurn(owner, sessionId, currentSource, permit, run.turnFrom?.seq)
    if (observation === undefined || this.#active(owner) !== permit) return
    const ledger = this.#ledgers.get(owner)
    if (ledger === undefined || this.#signal?.aborted === true) return
    // A newer activation, a late end or an already-settled check owns the child now: drop this result.
    if (ledger.runs.get(sessionId) !== run || run.settle !== token || this.#generation(ledger, sessionId) !== generation) return
    run.settle = null
    // The run is terminal once classified; retire it so a later node never repeats this log read.
    ledger.runs.delete(sessionId)
    const item = observation === null ? this.#unobservable(sessionId, runIdFact, null, null, 'child log could not be read') : this.#itemFromTurn(sessionId, runIdFact, observation)
    if (item !== null) this.#openStop(owner, ledger, item, run, currentSource, run.disposed && currentSource())
  }
  /** Classify one child's own log tail; null means a normal return that opens no item. */
  #itemFromTurn(sessionId: string, runIdFact: string | null, observation: NativeTurnObservation): NativeSubagentStop | null {
    const end = observation.end
    if (end === null) return this.#unobservable(sessionId, runIdFact, observation.lastTurn, observation.lastSeq, 'no turn/end in the readable child log')
    if (end.kind === 'completed' || end.kind === 'forked') return null
    if (end.kind === 'aborted') {
      // Our own cancellation (the parent turn was cancelled or the run was disposed) needs no item.
      if (end.cause !== null && OWN_CANCEL_CAUSES.has(end.cause)) return null
      const item: NativeSubagentStop = freeze({ itemId: this.#itemId(sessionId, runIdFact, end.turn), sessionId, turn: end.turn, outcome: 'aborted', cancelCause: end.cause, diagnostic: null, evidence: null,
        observed: end.cause === null ? 'turn/end: aborted; cancel cause not readable' : 'turn/end: aborted by ' + end.cause })
      return item
    }
    if (end.kind === 'unknown') return this.#unobservable(sessionId, runIdFact, end.turn, end.seq, 'unrecognized turn/end kind')
    const diagnostic = end.kind === 'error' ? end.diagnostic : null
    const item: NativeSubagentStop = freeze({ itemId: this.#itemId(sessionId, runIdFact, end.turn), sessionId, turn: end.turn, outcome: end.kind, cancelCause: null, diagnostic, evidence: null,
      observed: 'turn/end: ' + end.kind + (diagnostic === null ? '' : ' (' + diagnostic + ')') })
    return item
  }
  /**
   * Primary path: the host's `subagent/end` edge publishes the terminal reason. The child's own log
   * is consulted only for the turn number, the aborted cancel cause and any LlmFailure facts.
   */
  async #classifyEnd(owner: string, sessionId: string, runIdFact: string | null, stopReason: string, generation: number, currentSource: () => boolean, source: NativeRunState, permit: NativeObservationPermit, witnessedStart: boolean): Promise<void> {
    const observation = await this.#observeRunTurn(owner, sessionId, currentSource, permit, source.turnFrom?.seq)
    if (observation === undefined || this.#active(owner) !== permit) return
    const ledger = this.#ledgers.get(owner)
    if (ledger === undefined || this.#signal?.aborted === true || this.#generation(ledger, sessionId) !== generation) return
    const end = observation?.end ?? null
    const turn = end?.turn ?? observation?.lastTurn ?? null
    const itemId = this.#itemId(sessionId, runIdFact, turn)
    const live = this.#liveAgent(sessionId)
    const witnessedFormerRun = witnessedStart && (live === undefined || live !== source.agent?.deref())
    if (stopReason === 'aborted') {
      // Report only a cancellation this owner side did not cause; an unreadable cause stays unobservable.
      if (end?.kind === 'aborted' && end.cause !== null && OWN_CANCEL_CAUSES.has(end.cause)) return
      const cause = end?.kind === 'aborted' ? end.cause : null
      const item: NativeSubagentStop = freeze({ itemId, sessionId, turn, outcome: 'aborted', cancelCause: cause, diagnostic: null, evidence: null,
        observed: cause === null ? 'subagent/end: aborted; cancel cause not observable' : 'subagent/end: aborted by ' + cause })
      this.#openStop(owner, ledger, item, source, currentSource, witnessedFormerRun)
      return
    }
    if (stopReason === 'error') {
      const diagnostic = end?.kind === 'error' ? end.diagnostic : null
      const item: NativeSubagentStop = freeze({ itemId, sessionId, turn, outcome: 'error', cancelCause: null, diagnostic, evidence: null,
        observed: 'subagent/end: error' + (diagnostic === null ? '' : ' (' + diagnostic + ')') })
      this.#openStop(owner, ledger, item, source, currentSource, witnessedFormerRun)
      return
    }
    if (stopReason === 'max-tokens' || stopReason === 'refusal') {
      const item: NativeSubagentStop = freeze({ itemId, sessionId, turn, outcome: stopReason, cancelCause: null, diagnostic: null, evidence: null, observed: 'subagent/end: ' + stopReason })
      this.#openStop(owner, ledger, item, source, currentSource, witnessedFormerRun)
      return
    }
    if (stopReason === 'completed') return
    // A merge-extended reason this build cannot classify: keep the host fact, claim no cause.
    this.#openStop(owner, ledger, this.#unobservable(sessionId, runIdFact, turn, end?.seq ?? observation?.lastSeq ?? null, 'subagent/end: ' + stopReason + ' (unrecognized reason)'), source, currentSource, witnessedFormerRun)
  }
  /**
   * Attribute each expected-delta mismatch by construction; only a counted run with no end and no
   * idle transition is a suspect, and only that child's own log is read.
   */
  #reconcile(owner: string, skip?: string | ReadonlySet<string>): void {
    const permit = this.#active(owner), ledger = this.#ledgers.get(owner), membership = this.#members.get(owner)
    if (permit === undefined || ledger === undefined || membership === undefined) return
    this.#bump(owner)
    // An unreadable catalog cannot distinguish a stopped run from an unlisted branch: keep the
    // stated lower bound instead of inventing an outcome.
    if (!membership.known) return
    const live = this.#liveIndex()
    const proof = this.#runtimeMembership(owner, membership, live)
    if (proof.reason !== null) return
    const running = this.#running(owner, live, membership)
    const skipped = (runId: string): boolean => typeof skip === 'string' ? runId === skip : skip?.has(runId) === true
    for (const [runId, run] of ledger.runs) {
      const current = live.get(runId)
      if (current !== undefined && (run.agent?.deref() !== current || !proof.ids.has(runId))) run.displaced = true
      if (skipped(runId) || running.has(runId) || run.displaced) continue
      const agent = live.get(runId)
      if (agent !== undefined) {
        // A live Agent that is not running is a parked inbox or a driver that has not woken yet,
        // not a lost run; an idle observation explains any later loss.
        if (agent.status === 'idle') run.sawIdle = true
        continue
      }
      // A rebased, count-only run never establishes the activation id needed for a stop.
      if (permit.rebased && run.runId === null) { ledger.runs.delete(runId); continue }
      // Idle explains the count delta, not the native outcome: the manager may publish
      // its end only after disposal and cleanup. Retain bounded weak attribution outside S.
      if (!run.counted || run.sawIdle) {
        ledger.runs.delete(runId)
        if (run.disposed && (run.counted || run.runId !== null)) {
          ledger.pendingEnds.delete(runId)
          ledger.pendingEnds.set(runId, { run, currentSource: this.#turnSource(owner, runId, run) })
          if (ledger.pendingEnds.size > NATIVE_PENDING_END_LIMIT) ledger.pendingEnds.delete(ledger.pendingEnds.keys().next().value!)
        }
        continue
      }
      if (run.settle !== null) continue
      // Expected-delta mismatch: mechanical drift evidence, then classification from this child's
      // own log only. No other child is read and an ordinary count read never reaches here.
      ledger.drifts.push({ sessionId: runId, expectedDelta: 1, observed: running.size })
      if (ledger.drifts.length > 64) ledger.drifts.splice(0, ledger.drifts.length - 64)
      run.settle = ++this.#settles
      const token = run.settle, runIdFact = run.runId, generation = this.#generation(ledger, runId)
      const currentSource = this.#turnSource(owner, runId, run)
      void this.#serial(owner, () => this.#classifySuspect(owner, run, token, runId, runIdFact, generation, currentSource, permit)).catch(() => undefined)
    }
  }
  /** Passive input-dock count. The Runtime has already proved the current owner/workspace.
   * Never establish an observation permit, seed run ledgers or request background work here. */
  readProgress(owner: string, workspace: string, signal?: AbortSignal): NativeSubagentActivity {
    signal?.throwIfAborted()
    const live = this.#liveIndex(), permit = this.#active(owner)
    const retained = permit !== undefined && permit.workspaceId === workspace && permit.liveOwner?.deref() === live.get(owner)
      ? this.#members.get(owner) : undefined
    const available = this.#lister() !== undefined
    if (!available && retained === undefined) return { known: false, running: 0, total: 0,
      reason: 'native-subagent-service-unavailable', depth: this.#depthStructure(owner, new Set(), live) }
    const membership = retained ?? { ids: new Set<string>(), total: 0, known: false, reason: 'native-subagent-membership-unestablished' }
    const proof = this.#runtimeMembership(owner, membership, live)
    const running = new Set([...proof.ids].filter(id => live.get(id)?.status === 'running'))
    const reason = !available ? 'native-subagent-service-unavailable' : proof.reason ?? (membership.known ? null : membership.reason ?? 'native-subagent-membership-unproven')
    return { known: reason === null, running: running.size, total: Math.max(membership.total, running.size), reason, depth: this.#depthStructure(owner, running, live) }
  }
  async read(ownerSessionId: string, signal?: AbortSignal): Promise<NativeSubagentActivity> {
    const owner = id(ownerSessionId, 'ownerSessionId')
    const permit = await this.#permitForRead(owner, signal)
    if (permit === undefined || this.#active(owner) !== permit || permit.liveOwner?.deref() !== this.#liveAgent(owner)) {
      return { known: false, running: 0, total: 0, reason: NATIVE_POLICY_UNAVAILABLE, depth: null }
    }
    // The count never touches a session catalog or a child log: membership is the live Agent
    // index, so this is O(live agents) memory work. Catalog enumeration and branch diagnostics
    // are enrichment that runs off this path, which is why no step or snapshot read can be held
    // by a slow, huge or unreadable catalog.
    // One live index per read: it is the only membership source on this path.
    const live = this.#liveIndex()
    if (this.#lister() === undefined) {
      // No native service: nothing can be enumerated, and the index alone is not a promise of
      // completeness, so the count stays an explicit unknown rather than a live-derived guess.
      const held = this.#members.get(owner)
      const counted = held === undefined ? new Set<string>() : this.#running(owner, live, held)
      const running = counted.size
      return { known: false, running, total: held === undefined ? 0 : Math.max(held.total, running), reason: 'native-subagent-service-unavailable',
        depth: this.#depthStructure(owner, counted, live) }
    }
    if (!this.#members.has(owner)) {
      this.#adoptLiveMembership(owner, live)
      this.#afterWalk(owner, () => this.#reconcile(owner))
    }
    const membership = this.#members.get(owner)
    if (membership === undefined) return { known: false, running: 0, total: 0, reason: 'native-subagent-service-unavailable',
      depth: this.#depthStructure(owner, new Set<string>(), live) }
    this.#absorbLiveMembership(owner, membership, live)
    const proof = this.#runtimeMembership(owner, membership, live)
    // Count-only runtime membership also routes late native run edges after a creator went
    // cold. Keep this reverse event index separate from durable creator membership/ACL.
    for (const member of proof.ids) {
      this.#rememberOwner(owner, member)
    }
    let ledger = this.#ledgers.get(owner)
    if (ledger === undefined) {
      const suspended = this.#suspendedStops.get(owner)
      const stops = suspended?.workspaceId === permit.workspaceId ? suspended.stops : new Map<string, NativeSubagentStop>()
      if (suspended?.stops === stops) this.#suspendedStops.delete(owner)
      ledger = { runs: new Map(), drifts: [], stops, terminalRuns: new Map(), pendingEnds: new Map(), unresolved: new Set(), generations: new Map() }
      this.#ledgers.set(owner, ledger)
    }
    for (const sessionId of this.#running(owner, live, membership)) {
      if (!ledger.runs.has(sessionId)) ledger.runs.set(sessionId, { counted: true, sawIdle: false, runId: null, startParentSessionId: null,
        agent: new WeakRef(live.get(sessionId)!), displaced: false, disposed: false, legacySource: this.#legacySource(), settle: null })
    }
    for (const [sessionId, current] of live) {
      const run = ledger.runs.get(sessionId)
      if (run !== undefined && (run.agent?.deref() !== current || !proof.ids.has(sessionId))) run.displaced = true
    }
    // A live descendant outside the membership is a membership-change node; the refresh that
    // resolves it is queued, never awaited, so the stated count stays immediate.
    const unknown = this.#unknownLiveMembers(owner, membership, ledger, live)
    if (unknown.length > 0) {
      for (const candidate of unknown) ledger.unresolved.add(candidate)
      this.#afterWalk(owner, () => this.#reconcile(owner))
    } else if (!membership.known && membership.reason !== null && RETRYABLE_NATIVE_CATALOG_REASONS.has(membership.reason)) {
      // A read can request one background retry, never queue a second walk behind it.
      // Healthy reads do not reach this branch; merely passing time does nothing.
      const state = this.#walkState(owner)
      if (!state.running && performance.now() >= state.retryAfter) this.#afterWalk(owner, () => this.#reconcile(owner))
    }
    const counted = this.#running(owner, live, membership)
    const running = counted.size, total = Math.max(membership.total, running)
    const depth = this.#depthStructure(owner, counted, live)
    if (proof.reason !== null) return { known: false, running, total, reason: proof.reason, depth }
    if (!membership.known) return { known: false, running, total, reason: membership.reason, depth }
    return { known: true, running, total, reason: null, depth }
  }
  driftFacts(ownerSessionId: string): readonly NativeCountDrift[] {
    const ledger = this.#active(ownerSessionId) === undefined ? undefined : this.#ledgers.get(ownerSessionId)
    return ledger === undefined ? [] : [...ledger.drifts]
  }
  /** Open terminal-outcome items for one owner; the durable dedup set behind the snapshot rows. */
  stops(ownerSessionId: string): readonly NativeSubagentStop[] {
    const permit = this.#active(ownerSessionId)
    if (permit === undefined) return []
    const ledger = this.#ledgers.get(ownerSessionId), suspended = this.#suspendedStops.get(ownerSessionId)
    const stops = ledger?.stops ?? (suspended?.workspaceId === permit.workspaceId ? suspended.stops : undefined)
    return stops === undefined ? [] : [...stops.values()]
  }
  /** Copy stored count knowledge/membership IDs plus current service availability; no refresh or catalog IO. */
  state(ownerSessionId: string, live?: ReadonlyMap<string, Agent>): NativeSubagentCountState {
    const owner = String(ownerSessionId), available = this.#lister() !== undefined
    if (this.#active(owner) === undefined) return { revision: this.revision(owner), available, known: false,
      memberSessionIds: [], liveMembershipToken: '', reason: available ? 'native-subagent-membership-unestablished' : 'native-subagent-service-unavailable' }
    const membership = this.#members.get(owner)
    const foreign = new Set<string>()
    const current = live ?? this.#liveIndex()
    const proof = this.#runtimeMembership(owner, membership ?? { ids: new Set(), known: false, reason: null, total: 0 }, current, foreign)
    return { revision: this.revision(owner), available, known: available && membership?.known === true && proof.reason === null,
      memberSessionIds: [...new Set([...(membership?.ids ?? []), ...(this.#lister()?.rootOf === undefined ? [] : proof.ids)])], liveMembershipToken: proof.token,
      ...(available && membership !== undefined ? { runningSessionIds: [...this.#runningIds(current, proof.ids)] } : {}),
      foreignSessionIds: foreign,
      reason: !available ? 'native-subagent-service-unavailable' : proof.reason ?? membership?.reason ?? (membership === undefined ? 'native-subagent-membership-unestablished' : null) }
  }
  /** Monotone count-state revision so a cached snapshot cannot mask an item or a count change. */
  revision(ownerSessionId: string): number {
    return this.#revisions.get(String(ownerSessionId)) ?? 0
  }
  status(agent: Agent, status: 'idle' | 'running'): void {
    if (agent.session.header.origin !== 'subagent') return
    const sessionId = String(agent.id)
    for (const owner of this.#ownersFor(sessionId, agent)) {
      const ledger = this.#ledgers.get(owner)
      if (ledger === undefined) continue
      const run = ledger.runs.get(sessionId)
      if (status === 'running') {
        // Running again is a new activation: any open item is resolved by the existing clearing path.
        if (run !== undefined) { run.counted = true; run.sawIdle = false; run.settle = null }
        this.#activate(ledger, sessionId)
        this.#closeSessionStops(owner, ledger, sessionId)
        this.#reconcileSoon(owner, sessionId)
      } else if (run !== undefined) run.sawIdle = true
    }
  }
  /** Known member: reconcile now. Unknown id: walk first, then reconcile under the new membership. */
  created(agent: Agent): void {
    if (agent.session.header.origin !== 'subagent') return
    const sessionId = String(agent.id)
    if (this.#liveAgent(sessionId) === agent) for (const owner of this.#idOwners.get(sessionId) ?? []) {
      const retired = this.#ledgers.get(owner)?.pendingEnds.get(sessionId)?.run
      if (retired !== undefined && retired.agent?.deref() !== agent) retired.displaced = true
    }
    for (const owner of this.#ownersFor(sessionId, agent)) {
      if (this.#ledgers.get(owner) === undefined) continue
      if (this.#members.get(owner)?.ids.has(sessionId) === true) this.#reconcileSoon(owner, sessionId)
      else this.#afterWalk(owner, () => this.#reconcileSoon(owner, sessionId))
    }
  }
  disposed(agent: Agent): void {
    if (agent.session.header.origin !== 'subagent') return
    const sessionId = String(agent.id), owners = this.#ownersFor(sessionId, agent)
    for (const owner of this.#idOwners.get(sessionId) ?? []) {
      const ledger = this.#ledgers.get(owner), run = ledger?.runs.get(sessionId) ?? ledger?.terminalRuns.get(sessionId)
      if (run?.agent?.deref() === agent && this.#liveAgent(sessionId) === undefined) run.disposed = true
    }
    // Disposal IDs may request discovery after registry removal, never authorize new run
    // edges. Reconciliation rechecks catalog coverage and the recorded incarnation itself.
    for (const owner of this.#idOwners.get(sessionId) ?? []) owners.add(owner)
    for (const owner of owners) {
      if (this.#ledgers.get(owner) === undefined) continue
      // agent/disposed is a membership-change node: re-walk before deciding whether a run is lost.
      this.#afterWalk(owner, () => this.#reconcile(owner))
    }
    // The reverse id index is kept: a late subagent/end may arrive after disposal with no live
    // Agent to supply the parent chain, and routing must not depend on the Agent still existing.
  }
  start(sessionId: string, local: boolean, agent?: Agent, runId?: string, parentSessionId?: string): void {
    if (local && this.#idOwners.has(sessionId)) this.#startEpochs.set(sessionId, (this.#startEpochs.get(sessionId) ?? 0) + 1)
    const owners = local && agent === undefined ? new Set<string>() : this.#ownersFor(sessionId, agent)
    // Even a rejected/Agent-absent start is a synchronous boundary: it cannot associate
    // a new runId with an older count-only baseline, before any deferred reconciliation.
    if (local) for (const owner of this.#idOwners.get(sessionId) ?? []) {
      const ledger = this.#ledgers.get(owner)
      for (const run of [ledger?.runs.get(sessionId), ledger?.terminalRuns.get(sessionId), ledger?.pendingEnds.get(sessionId)?.run]) {
        if (run !== undefined && (!owners.has(owner) || run.agent?.deref() !== agent)) run.displaced = true
      }
    }
    if (local && (agent === undefined || this.#liveAgent(sessionId) !== agent)) return
    for (const owner of owners) {
      const ledger = this.#ledgers.get(owner)
      if (ledger === undefined) continue
      if (local) {
        const run = ledger.runs.get(sessionId) ?? { counted: false, sawIdle: false, runId: null, startParentSessionId: null, agent: null, displaced: false, disposed: false, legacySource: null, settle: null }
        run.sawIdle = false
        run.agent = agent === undefined ? null : new WeakRef(agent)
        run.displaced = false
        run.disposed = false
        run.legacySource = this.#legacySource()
        run.settle = null
        run.runId = runId ?? null
        const seq = safeIndex(agent?.session.seq)
        run.turnFrom = seq === null || agent === undefined ? null : { seq, session: new WeakRef(agent.session) }
        run.startParentSessionId = runId !== undefined && parentSessionId !== undefined && agent?.session.header.id === sessionId
          && agent.session.header.origin === 'subagent' && agent.session.header.parentSession === parentSessionId ? parentSessionId : null
        this.#activate(ledger, sessionId)
        this.#closeSessionStops(owner, ledger, sessionId)
        ledger.runs.set(sessionId, run)
        this.#rememberOwner(owner, sessionId)
      }
      if (this.#members.get(owner)?.ids.has(sessionId) === true) this.#reconcileSoon(owner, sessionId)
      else this.#afterWalk(owner, () => this.#reconcileSoon(owner, sessionId))
    }
  }
  /**
   * Primary outcome edge. The published `stopReason` is used directly; a non-`completed` reason
   * opens one item after this child's own log supplied the turn/cause/failure detail. A late end
   * also clears any open item for the same child through the existing clearing path.
   */
  end(sessionId: string, local: boolean, agent?: Agent, stopReason?: string, runId?: string, parentSessionId?: string): void {
    const observationStillAdmitteds = this.#ownersFor(sessionId, agent), owners = new Set(observationStillAdmitteds)
    // A terminal edge can arrive after the registry already holds another incarnation.
    // Only an observed matching start runId, not a reverse session ID, restores that old route.
    if (runId !== undefined) for (const owner of this.#idOwners.get(sessionId) ?? []) {
      const ledger = this.#ledgers.get(owner)
      if ((ledger?.runs.get(sessionId) ?? ledger?.terminalRuns.get(sessionId) ?? ledger?.pendingEnds.get(sessionId)?.run)?.runId === runId) owners.add(owner)
    }
    for (const owner of owners) {
      const permit = this.#active(owner), ledger = this.#ledgers.get(owner)
      if (permit === undefined || ledger === undefined) continue
      const activeRun = ledger.runs.get(sessionId), pending = ledger.pendingEnds.get(sessionId)
      // A remounted baseline has no start run ID. Its late end requires the exact
      // disposed incarnation and unchanged owner/source proof, never a reverse ID alone.
      const retired = pending !== undefined && (runId !== undefined && pending.run.runId === runId
        || agent === undefined && pending.run.runId === null && pending.currentSource()) ? pending.run : undefined
      const run = activeRun ?? ledger.terminalRuns.get(sessionId) ?? retired
      // An end from the blind interval can arrive after re-enable, even while the same
      // resident is counted for another activation. A count-only baseline cannot bind that end.
      if (permit.rebased && (run === undefined || run.runId === null)) continue
      if (agent === undefined && !(runId !== undefined && run?.runId === runId)
        && (run?.disposed !== true || run.displaced)) continue
      if (runId !== undefined) {
        const stops = [...ledger.stops.values()].filter(item => item.sessionId === sessionId)
        if (activeRun === undefined && stops.some(item => item.itemId !== this.#itemId(sessionId, null, item.turn)
          && item.itemId !== this.#itemId(sessionId, runId, item.turn))) continue
        if (stops.some(item => item.itemId === this.#itemId(sessionId, runId, item.turn) && item.outcome === stopReason)) continue
      }
      if (run?.displaced === true && (runId === undefined || run.runId !== runId)) continue
      // An old end never retires, clears or classifies a different observed activation.
      if (runId !== undefined && run?.runId !== undefined && run.runId !== null && run.runId !== runId) continue
      const pairedParent = run?.startParentSessionId ?? null
      // A contradictory native creator is not a terminal receipt for this activation.
      if (pairedParent !== null && parentSessionId !== undefined && parentSessionId !== pairedParent) continue
      const witnessedStart = runId !== undefined && run?.runId === runId && parentSessionId !== undefined && pairedParent === parentSessionId
      const hostRunId = runId ?? run?.runId ?? null
      const source = run ?? { counted: false, sawIdle: false, runId: hostRunId, startParentSessionId: null, agent: agent === undefined ? null : new WeakRef(agent),
        displaced: false, disposed: false, legacySource: this.#legacySource(), settle: null }
      source.runId = hostRunId
      // A matching historical run keeps its published outcome, never a replacement's turn tail.
      const observeTurn = observationStillAdmitteds.has(owner) && run?.displaced !== true
        && (agent === undefined || run === undefined || run.agent?.deref() === agent)
        && (pending === undefined || pending.run !== run || pending.currentSource())
      if (run !== undefined) { run.settle = null; ledger.runs.delete(sessionId) }
      this.#closeSessionStops(owner, ledger, sessionId)
      if (this.#members.get(owner)?.ids.has(sessionId) === true) this.#reconcileSoon(owner)
      else this.#afterWalk(owner, () => this.#reconcile(owner))
      if (!local || stopReason === undefined || stopReason === 'completed') continue
      const generation = this.#generation(ledger, sessionId)
      const currentSource = this.#turnSource(owner, sessionId, source, observeTurn)
      void this.#serial(owner, () => this.#classifyEnd(owner, sessionId, hostRunId, stopReason, generation, currentSource, source, permit, witnessedStart)).catch(() => undefined)
    }
  }
  catalog(sessionId: string, childId: string | undefined): void {
    // `subagent/catalog` means the parent's durable membership changed: always re-walk first.
    void childId
    for (const owner of this.#ownersFor(sessionId)) {
      if (this.#ledgers.get(owner) === undefined) continue
      this.#afterWalk(owner, () => this.#reconcile(owner))
    }
  }
}
/** Initial cwd is a file-scope change, not merely an accessible-directory check. */
async function authorizeInitialChildCwd(ctx: Context, parent: Agent, cwd: string, signal: AbortSignal): Promise<() => void> {
  const fs = ctx.get('fs'), policyService = ctx.get('sandboxPolicy'), session = parent.session
  if (!fs || !policyService || typeof fs.resolve !== 'function' || typeof fs.contains !== 'function'
    || typeof fs.stat !== 'function' || typeof fs.processPath !== 'function' || typeof fs.processPathFromHostPath !== 'function'
    || typeof policyService.resolve !== 'function') throw new ResourceError('unsupported', 'initial child cwd requires native filesystem and sandboxPolicy peers')
  const current = () => {
    signal.throwIfAborted(); agentCaller(ctx, parent)
    // Cordis may return a fresh scoped service wrapper for each get(); wrapper
    // pointer equality is not provider identity. Pin the actual parent/session,
    // use provider-owned targets/mapping, and require peers to remain mounted.
    const livePolicyService = ctx.get('sandboxPolicy')
    if (parent.session !== session || !ctx.get('fs') || !livePolicyService) throw new ResourceError('access-denied', 'initial child cwd authorization identity changed')
    if (typeof livePolicyService.resolve !== 'function') throw new ResourceError('unsupported', 'native file policy interface is unavailable')
    const policy = livePolicyService.resolve({ session })
    if (!['read-only', 'workspace-write', 'danger-full-access'].includes(policy.mode)) throw new ResourceError('unsupported', 'unknown native file policy')
    return policy
  }
  const policy = current()
  const root = policy.mode === 'workspace-write' ? await fs.resolve(policy.workspaceRoot, { signal }) : undefined
  current()
  const target = await fs.resolve(cwd, { signal })
  current()
  // Provider-owned canonical targets, not lexical prefixes or opaque-key parsing.
  if (root && !fs.contains(root, target)) throw new ResourceError('access-denied', 'initial child cwd is outside the parent authorized workspace root')
  const processPath = fs.processPath(target)
  // The native manager validates host paths. A different execution world or a
  // mutable symlink alias cannot be silently rebound under the requested identity.
  if (processPath !== cwd || fs.processPathFromHostPath(cwd) !== cwd) throw new ResourceError('unsupported', 'initial child cwd requires a canonical same-world host path; resolve the existing directory first')
  const info = await fs.stat(target, signal)
  current()
  if (!info || info.type !== 'directory') throw new ResourceError('access-denied', 'initial child cwd must be an existing authorized directory')
  const verify = () => {
    const latest = current(), liveFs = ctx.get('fs')!
    if (latest.mode !== policy.mode || latest.workspaceRoot !== policy.workspaceRoot) throw new ResourceError('access-denied', 'parent file policy changed during initial child cwd authorization')
    if (typeof liveFs.processPath !== 'function' || typeof liveFs.processPathFromHostPath !== 'function'
      || liveFs.processPath(target) !== cwd || liveFs.processPathFromHostPath(cwd) !== cwd) throw new ResourceError('unsupported', 'native filesystem mapping changed before initial child creation')
  }
  verify()
  // No mode override enters the native spec: read-only stays read-only and
  // native delegation retains the parent's captured permission state.
  return verify
}
export interface ContinuableChildRequest {
  readonly provider: 'spawn' | 'fork'
  readonly label: string
  readonly prompt: string
  readonly childId: string
  readonly cwd?: string
}
export interface SessionFacts {
  readonly header: SessionHeader
  /** Only this session's owned suffix; never a fork-inherited descriptor. */
  readonly events: readonly SessionEvent[]
  readonly live: boolean
}
export type HostEvent = (
  | { readonly kind: 'agent-status'; readonly sessionId: string; readonly status: 'idle' | 'running' }
  | { readonly kind: 'agent-disposed'; readonly sessionId: string }
  | { readonly kind: 'subagent-start'; readonly sessionId: string; readonly runId: string; readonly provider: string; readonly local: boolean }
  | { readonly kind: 'subagent-end'; readonly sessionId: string; readonly runId: string; readonly provider: string; readonly local: boolean; readonly stopReason: string }
  | { readonly kind: 'native-stop'; readonly ownerSessionId: string; readonly item: NativeSubagentStop; readonly nativeAdmission?: NativeStopAdmission }
) & { readonly actualAgent?: Agent }

export interface SupervisionFacts {
  readonly instance: RuntimeSnapshot['instance']
  readonly policy: RuntimeSnapshot['policy']
  readonly assignment?: RuntimeSnapshot['assignment']
  /** Current authorized legacy tickets only; null means the source was unavailable. */
  readonly ticketModes: readonly { readonly workflowId: string; readonly localTicketId: string; readonly suspicionMode?: 'auto' | 'off' }[] | null
}

/** The core is supplied by the package composition, not fabricated by this adapter. */
export interface RuntimeFacade {
  deliveryMap(caller: HostCaller, sessionId: string, request: Record<string, unknown>, signal: AbortSignal): Promise<unknown>
  deliveryAssigned?(sessionId: string, ownerSessionId: string, signal?: AbortSignal): Promise<boolean>
  withDeliveryContext?<T>(caller: HostCaller, sessionId: string, signal: AbortSignal, write: boolean, effect: (cut: DeliveryRuntimeCut) => Promise<T>, activateWorkspace?: string): Promise<T>
  readSupervisionFacts?(caller: HostCaller, sessionId: string, includeTicketModes: boolean, signal: AbortSignal): Promise<SupervisionFacts>
  /** Plugin-only read permit: callback must perform only model reads. Holds permission ordering through encoding. */
  withModelRead?<T>(caller: HostCaller, sessionId: string, signal: AbortSignal, effect: () => Promise<T>): Promise<T>
  /** Small model-only side-effect diagnostics attached by result identity; Remote results stay complete and unchanged. */
  modelMutationOutcome?(result: unknown): { readonly historyCapture: { readonly status: 'recorded' | 'failed'; readonly diagnostic: string | null } } | null
  /** Required production model-only reads. Missing capability is an explicit error, never full-read fallback. */
  readModelIdentity?(caller: HostCaller, sessionId: string, signal: AbortSignal): Promise<import('./model-tools.js').ModelIdentity>
  readModelCurrent?(caller: HostCaller, sessionId: string, signal: AbortSignal, kind?: import('./model-tool-contract.js').RecordQueryKind | 'worktree-overview'): Promise<import('./model-tools.js').ModelCurrent>
  readModelSource?(caller: HostCaller, sessionId: string, selector: { readonly domain: string; readonly key: string }, signal: AbortSignal): Promise<{ readonly identity: import('./model-tools.js').ModelIdentity; readonly source: import('./model-tools.js').ModelSource | null }>
  readPolicy(caller: HostCaller, signal: AbortSignal): Promise<PolicySnapshot>
  savePolicy(caller: HostCaller, intent: PolicyIntent, expectedRevision: number, signal: AbortSignal): Promise<PolicySnapshot>
  readOwnerDecisionPolicy?(caller: HostCaller, sessionId: string, signal: AbortSignal): Promise<OwnerDecisionPolicySnapshot>
  saveOwnerDecisionPolicy?(caller: HostCaller, sessionId: string, request: OwnerDecisionPolicySaveRequest, signal: AbortSignal): Promise<OwnerDecisionPolicySaveResult>
  readSession(caller: HostCaller, sessionId: string, signal: AbortSignal): Promise<unknown>
  readObservedSession?(caller: HostCaller, sessionId: string, signal: AbortSignal): Promise<RuntimeSnapshot>
  readSummaries(caller: HostCaller, request: SessionSummaryRequest, signal: AbortSignal): Promise<SessionSummaryBatch>
  readInputProgress?(caller: HostCaller, sessionId: string, signal: AbortSignal): Promise<InputProgress>
  /** Operator-only audited owner read; callback must only read the audit source. */
  withSupervisionOwner?<T>(caller: HostCaller, sessionId: string, signal: AbortSignal, read: (ownerSessionId: string) => Promise<T>): Promise<T>
  applyInstrument(caller: HostCaller, sessionId: string, command: InstrumentCommand, signal: AbortSignal, decisionTool?: boolean): Promise<unknown>
  applyTicketWindow(caller: HostCaller, sessionId: string, command: TicketWindowCommand, signal: AbortSignal): Promise<unknown>
  teamAction?(caller: HostCaller, request: TeamRequest, signal: AbortSignal): Promise<HostJson>
  admitTeamMember?(caller: HostCaller, signal: AbortSignal): Promise<void>
  teamMemberContext?(caller: HostCaller, signal: AbortSignal): Promise<{ text: string; current(): boolean } | undefined>
  resourceAction(caller: HostCaller, sessionId: string, request: ResourceAction, signal: AbortSignal): Promise<unknown>
  historyAction?(caller: HostCaller, sessionId: string, input: HostJson, signal: AbortSignal, projectRead?: import('./model-tools.js').ModelHistoryProjector): Promise<unknown>
  worktreeAction?(caller: HostCaller, sessionId: string, input: HostJson, signal: AbortSignal): Promise<unknown>
  delegate?(caller: HostCaller, input: HostJson, exec: ToolRunContext): Promise<unknown>
  /** Trusted launch configuration for the model-facing guidance; the runtime stores no cwd inference. */
  setDelegateRegistered?(registered: boolean): void
  created(caller: HostCaller, signal: AbortSignal, actualAgent: Agent): Promise<void>
  observe(event: HostEvent): Promise<void>
  /** Admitted-step consumption; must return freshly owned, attributed messages. `stepKey` identifies
   * the admitted model step (turn:step), so one step's repeated assembly passes stay one delivery step. */
  preStep(caller: HostCaller, signal: AbortSignal, acceptedMessages?: readonly UserMessage[], stepKey?: string): Promise<readonly UserMessage[]>
  /** Synchronous final publication fence, checked after the Host’s last asynchronous admission check. */
  snapshotAdmissible?(agent: Agent, stepKey: string, message: UserMessage): boolean
  snapshotForHandoff?(agent: Agent, stepKey: string, message: UserMessage): UserMessage
  /** An authority proof for this step, independent of whether a new snapshot was needed. */
  coordinatorAdmissible?(agent: Agent, stepKey: string, signal: AbortSignal): boolean
  postExecute?(caller: HostCaller, exec: ToolExecution, result: Readonly<ToolExecutionResult>, stepKey?: string): Promise<void>
  assign?(caller: HostCaller, request: HostJson, signal: AbortSignal): Promise<unknown>
  /** Explicit-write callers validate and reread inside the FIFO before issuing a real write. */
  serializePolicyPermission?<T>(effect: (issueWrite?: <R>(write: () => Promise<R>) => Promise<R>) => Promise<T>, options?: { readonly explicitWrite: true }): Promise<T>
  notificationCommitted?(ownerSessionId: string, notificationId: string, messageId: string): Promise<void>
  context?(caller: HostCaller): string
  dispose(): Promise<void>
}
export interface OwnerNotificationInput { readonly notificationId: string; readonly ownerSessionId: string; readonly instrumentInstanceId: string; readonly businessRevision: number; readonly authorPrincipalId: string }
export interface OwnerNotificationResult { readonly status: 'accepted' | 'offline' | 'unavailable'; readonly messageId: string | null }
/** @internal The opened handle proves that a read no longer starts or awaits storage initialization. */
export type CaptureSource<T> = { readonly opened: T } | { readonly opening: Promise<T> }
export type ConsumptionStorage = 'records' | 'windows' | 'resources'
export interface NativeSubagentCountState {
  readonly revision: number
  readonly known: boolean
  readonly reason: string | null
  readonly available: boolean
  readonly memberSessionIds?: readonly string[]
  /** Same-source subset used by the native counter, complete only when known. */
  readonly runningSessionIds?: readonly string[]
  readonly liveMembershipToken?: string
  /** Separate exact native root, not an authorization or creator-ancestry grant. */
  readonly foreignSessionIds?: ReadonlySet<string>
}
export interface HostPorts {
  readDeliverySource?: import('./controls/delivery-map.js').DeliverySourceReader
  /** Elapsed admission wait only, excluding authority checks and original reads. */
  reportDeliveryWait?(milliseconds: number): void
  deliveryDirectory?(owner: string, signal: AbortSignal): Promise<readonly { id: string; name: string; createdAt: number }[] & { readonly known?: boolean }>
  deliveryOrdinary?(owner: string, signal: AbortSignal, createdAt: number): Promise<boolean>
  deliveryModeEpoch?(owner: string): number
  readonly controlsStorage: ControlsStorage
  readonly instrumentStorage: InstrumentStorage
  readonly windowStorage: WindowStorage
  readonly resourceStorage: ResourceStorage
  /** @internal History catch-up only. A pending/failed open is not a pure read. */
  captureWindowStorage?(): CaptureSource<WindowStorage>
  /** @internal History catch-up only. A pending/failed open is not a pure read. */
  captureResourceStorage?(): CaptureSource<ResourceStorage>
  /** @internal Open a needed automatic source before sampling its proof. No-op for an opened handle. */
  prepareConsumptionStorage?(source: ConsumptionStorage): Promise<unknown> | undefined
  /** @internal Previously opened, synchronous source-health and row-identity proof. */
  consumptionStorageProof?(instanceId: string, coordinator: boolean, workspaceId: string, decisionOnly?: boolean): readonly (number | null | undefined)[]
  readonly authority: ControlsAuthority
  /** Resolve the trusted root policy without opening or creating an instrument instance. */
  readSessionPolicy?(sessionId: string, signal?: AbortSignal): Promise<EffectivePolicy | undefined>
  /** Synchronous native read on one authorized owner cut. Never wake or restore sessions. */
  teamState?(sessionId: string, ownerSessionId: string, board?: 'compact' | 'detail'): TeamCut | undefined
  /** The exact native root and current direct-member edge, not a plugin data grant. */
  teamRole?(sessionId: string, ownerSessionId: string): 'lead' | 'direct' | 'helper' | undefined
  /** @internal Automatic pre-step only: a fresh proof for an exact registered live owner.
   * Undefined means the original authority path is required; null means no current proof. */
  readPreparedOwnerCut?(agent: Agent, signal: AbortSignal): Promise<SessionControlsView | null | undefined>
  readonly operatorPrincipal: string
  readonly capabilities: HostCapabilities
  readonly resourceLifecycle: ResourceLifecycle
  /** Background startup notification retries await registration; factories must not await their flush. */
  readonly notificationObserverReady?: Promise<void>
  gitRunnerForSession(sessionId: string, signal: AbortSignal): AuthorizedGitRunner
  makeSnapshotMessage(text: string, decisionOnly?: boolean): UserMessage
  /** Program-only proof on the exact live model surface; preparation/log existence is not visibility. */
  snapshotVisible?(caller: HostCaller, actualAgent: Agent, message: UserMessage): boolean
  /** Process-local mechanical measurements; no sessions, paths or payloads. */
  reportConsumptionTiming?(sample: ConsumptionTiming): void
  reportConsumptionActivity?(activity: 'projectionBuilds' | 'candidates'): void
  notifyOwner(input: OwnerNotificationInput, signal: AbortSignal): Promise<OwnerNotificationResult>
  /** Technical scope preflight before runtime records intent; creates no native child or durable facts. */
  authorizeInitialChildCwd?(exec: ToolRunContext, cwd: string): Promise<void>
  /** Returns native inbox acceptance only; runtime verifies actual session facts separately. */
  createContinuable?(exec: ToolRunContext, request: ContinuableChildRequest): Promise<{ readonly childId: string; readonly messageId: string }>
  installNativeGuard(guard: ToolGuard): () => void
  installManagedGuard(guard: ToolGuard): () => void
  liveAgent(sessionId: string): Agent | undefined
  liveAgents(): readonly Agent[]
  nativeActivity(sessionId: string): Promise<{ readonly known: boolean; readonly reason: string | null; readonly liveAgents: readonly Agent[] }>
  /** Native host descendant activity for one owner session; the projected S count source. */
  nativeSubagentActivity(ownerSessionId: string, signal?: AbortSignal): Promise<NativeSubagentActivity>
  /** Preview-only: no observation permit, ledger mutation, or background reconciliation. */
  nativeSubagentProgressActivity?(ownerSessionId: string, workspaceId: string, signal?: AbortSignal): NativeSubagentActivity
  /** Node-reconciliation drifts for one owner; mechanical evidence, never a count source. */
  nativeSubagentDrift(ownerSessionId: string): readonly NativeCountDrift[]
  /** Open terminal-outcome items for one owner; the snapshot items the main agent must handle. */
  nativeSubagentStops(ownerSessionId: string): readonly NativeSubagentStop[]
  /** Monotone native-count state revision; part of snapshot freshness, never a count. */
  nativeSubagentCountRevision(ownerSessionId: string): number
  /** Optional synchronous freshness proof. Missing membership coverage conservatively disables projection reuse. */
  nativeSubagentCountState?(ownerSessionId: string, live?: ReadonlyMap<string, Agent>): NativeSubagentCountState
  openRuntimeStorage<T extends { readonly revision: number }>(parse: (value: unknown) => T): Promise<VersionedStorage<T>>
  openUnitStorage<T extends { readonly revision: number }>(suffix: string, parse: (value: unknown) => T): Promise<VersionedStorage<T>>
  readPolicyGrants(): Promise<PolicyGrants>
  sessionFacts(sessionId: string, signal?: AbortSignal, liveOnly?: Agent): Promise<SessionFacts>
  /** Native acceptance/live facts are not durability; false never certifies persistence. */
  flushSession?(sessionId: string, signal: AbortSignal): Promise<boolean>
  /** Authority checks are repeated at effect boundaries; never wire-supplied principals. */
  authorizeCaller(caller: HostCaller, sessionId?: string, signal?: AbortSignal): Promise<void>
}
export interface HostOptions {
  readonly onWorkflows?: WorkflowHandler
  readonly workflowManager?: WorkflowManager
  createRuntime(ports: HostPorts): Promise<RuntimeFacade>
  /** Opt in to the binding-first delegate creation tool; omitted means disabled. */
  readonly delegate?: boolean
  readonly eventReminders?: boolean
  /** Notified after a saved policy change so derived caches can be refreshed. */
  readonly onPolicyChanged?: () => void
}
export interface HostMount {
  readonly workflows: WorkflowHost
  /** Workspace Skill delivery follows the trusted session scope, not the current checkout. */
  readonly skillsEnabledForScope: (scope: object | undefined, signal?: AbortSignal) => Promise<boolean>
  readonly service: MattPocockControlsService; readonly ports: HostPorts; dispose(): Promise<void> }

function deny(message: string): never { throw new ControlsError('access-denied', message) }
/** The connection-owned Peer supplies the canonical per-process operator ID. */
export interface ConnectionOperatorPeer {
  readonly id: string
  readonly principal?: { readonly kind: string }
  readonly signal?: AbortSignal
}
interface ConnectionOperatorView {
  readonly operator?: ConnectionOperatorPeer
  readonly browserPeer?: ConnectionOperatorPeer
  readonly createPeer?: unknown
}
/** Resolve the canonical operator identity; the caller's credential Peer is not this identity. */
export function connectionOperatorPeer(ctx: Context): ConnectionOperatorPeer {
  const connection = ctx.connection as unknown as ConnectionOperatorView | undefined
  const peer = connection?.browserPeer ?? connection?.operator
  if (peer === undefined || typeof peer.id !== 'string' || peer.id.length === 0)
    throw new ControlsError('feature-disabled', 'this host exposes no operator Peer on the connection service')
  return peer
}
export function operatorCaller(ctx: Context): HostCaller {
  const invocation = ctx.invocation
  const peer: ConnectionOperatorPeer | undefined = invocation?.peer
  if (!invocation || !peer) return deny('authenticated profile operator invocation required')
  const connection = ctx.connection as unknown as ConnectionOperatorView | undefined
  const operator = connectionOperatorPeer(ctx)
  // The connection owns credential Peers separately from its in-process browser Peer.
  // Only the Host-authenticated principal confers authority on that public API.
  if (connection?.browserPeer !== undefined && (operator.principal !== undefined || typeof connection.createPeer === 'function')) {
    if (operator.principal?.kind !== 'owner' || peer.principal?.kind !== 'owner' || peer.signal === undefined)
      return deny('authenticated profile operator invocation required')
  } else if (peer.id !== operator.id || peer.principal !== undefined && peer.principal.kind !== 'owner') {
    // Legacy connection shapes with no principal seam authorize the exact admitted Peer ID only.
    return deny('authenticated profile operator invocation required')
  }
  peer.signal?.throwIfAborted()
  invocation.signal.throwIfAborted()
  return freeze({ kind: 'user', principalId: 'user:' + id(operator.id, 'operator id'), sessionId: null })
}
function operatorRemoteSignal(ctx: Context, lifetime: AbortSignal, supplied?: AbortSignal): AbortSignal {
  const invocation = ctx.invocation! // Both Remote namespaces authenticate synchronously before this call.
  const peer: ConnectionOperatorPeer = invocation.peer
  return AbortSignal.any([invocation.signal, lifetime, ...(peer.signal === undefined ? [] : [peer.signal]), ...(supplied === undefined ? [] : [supplied])])
}
export function agentCaller(ctx: Context, agent: Agent | undefined): HostCaller {
  if (!agent || ctx.agents.get(agent.id) !== agent || agent.session.header.id !== agent.id) return deny('actual live tool caller required')
  return freeze({ kind: 'agent', principalId: 'agent:' + id(agent.id, 'agent id'), sessionId: agent.id })
}

/** Header classification distinguishes ordinary forks from delegated children. */
export function classifySession(facts: SessionFacts, retained?: TrustedSession): 'owner' | TrustedSession | undefined {
  const h = facts.header
  if (h.origin !== 'subagent') return retained?.kind === 'managed-child' ? undefined : 'owner'
  if (!h.parentSession) return undefined
  return classifySessionIdentity(h, foldSubagentDescriptor(facts.events) !== undefined, retained)
}

/** Compact classification is deliberately separate from full public event facts. */
function classifySessionIdentity(h: SessionHeader, hasDescriptor: boolean, retained?: TrustedSession): 'owner' | TrustedSession | undefined {
  if (h.origin !== 'subagent') return retained?.kind === 'managed-child' ? undefined : 'owner'
  if (!h.parentSession) return undefined
  if (!hasDescriptor && !(retained?.kind === 'managed-child' && retained.parentSessionId === h.parentSession)) return undefined
  if (retained?.kind === 'owner' || retained?.kind === 'managed-child' && retained.parentSessionId !== h.parentSession) return undefined
  return freeze({ kind: 'managed-child', parentSessionId: h.parentSession })
}

// Workflows has one root per workspace. Extra environment directories are
// neither fallback roots nor evidence of membership or permission.
function workspaceRoot(ctx: Context, row: Workspace): string {
  return ctx.workspaceRegistry.environments.mainDirectory(row.defaultEnvironmentId)
}
async function workspaceStatus(ctx: Context, row: Workspace, path: string, signal?: AbortSignal): Promise<WorkspaceRow['status']> {
  if (!isAbsolute(path)) return 'missing-dir'
  const registry = ctx.workspaceRegistry, environment = row.defaultEnvironmentId
  const check = () => registry.environments.unavailable([{ kind: 'dir', path }])
  const missing = await (signal ? waitForAbort(signal, check) : check())
  signal?.throwIfAborted()
  return missing.length === 0 && ctx.workspaceRegistry.get(row.id) === row && row.defaultEnvironmentId === environment
    && workspaceRoot(ctx, row) === path ? 'ok' : 'missing-dir'
}

export function createHostAuthority(ctx: Context, storage: ControlsStorage, grants: VersionedStorage<PolicyGrants>): {
  readonly authority: ControlsAuthority; readonly sessionFacts: HostPorts['sessionFacts']; readonly authorizeCaller: HostPorts['authorizeCaller']; readonly operatorPrincipal: string
} {
  const operatorPrincipal = 'user:' + id(connectionOperatorPeer(ctx).id, 'operator id')
  // Only compact, verified classification is retained. Public sessionFacts never pins logs.
  // Tokens are host capabilities, not a version-string or TTL assertion.
  const IDENTITY_CACHE_MAX = 64
  const EMPTY_EVENTS: readonly SessionEvent[] = Object.freeze([])
  interface IdentityFacts { readonly header: SessionHeader; readonly hasDescriptor: boolean }
  interface StoredSnapshot { readonly header: SessionHeader; readonly revision?: unknown }
  interface StoredSessionStat {
    readonly identity?: unknown
    stat(id: SessionId, options?: { readonly signal?: AbortSignal }): Promise<StoredSnapshot | undefined>
  }
  interface ColdIdentity { readonly persistence: symbol; readonly revision: string; readonly fingerprint: string; readonly facts: IdentityFacts; hits: number }
  // Two bounded tiers keep the 96-member polling cohort plus headroom in either tier.
  // Require reuse beyond a short distinct-ID window, or enough repeated hits to also
  // serve a small recurring cohort. Immediate and interleaved ancestor checks within
  // one item should not promote one-use scan entries.
  const COLD_IDENTITY_TIER_MAX = 128
  const COLD_RECENT_MAX = 16
  const COLD_PROMOTION_HITS = 8
  const coldProbation = new Map<string, ColdIdentity>()
  const coldProtected = new Map<string, ColdIdentity>()
  const coldRecent = new Set<string>()
  const noteColdUse = (sessionId: string): boolean => {
    const recent = coldRecent.delete(sessionId)
    coldRecent.add(sessionId)
    if (coldRecent.size > COLD_RECENT_MAX) coldRecent.delete(coldRecent.values().next().value!)
    return recent
  }
  const deleteColdIdentity = (sessionId: string): void => {
    coldProbation.delete(sessionId)
    coldProtected.delete(sessionId)
  }
  const rememberColdIdentity = (tier: Map<string, ColdIdentity>, sessionId: string, value: ColdIdentity): void => {
    tier.set(sessionId, value)
    if (tier.size > COLD_IDENTITY_TIER_MAX) tier.delete(tier.keys().next().value!)
  }
  interface LiveIdentity {
    readonly session: WeakRef<Agent['session']>; readonly agent: WeakRef<Agent> | undefined
    readonly seq: number; readonly fingerprint: string; readonly facts: IdentityFacts
  }
  const liveIdentities = new Map<string, LiveIdentity>()
  const persistencePort = (): StoredSessionStat | undefined => typeof ctx.get === 'function' ? ctx.get('sessionPersistence') as StoredSessionStat | undefined : undefined
  const fingerprint = (h: SessionHeader): string => JSON.stringify([h.id, h.origin, h.parentSession, h.createdAt, h.cwd, h.isSeeded, h.version])
  const checkedHeader = (sessionId: string, header: SessionHeader): SessionHeader => {
    if (header.id !== sessionId) deny('session source returned conflicting identity')
    return Object.freeze({ ...header })
  }
  const liveSource = (sessionId: SessionId): Agent['session'] | undefined => {
    const agent = ctx.agents.get(sessionId)
    const sessions = typeof ctx.get === 'function' ? ctx.get('sessions') : undefined
    const session = typeof sessions?.get === 'function' ? sessions.get(sessionId) : undefined
    if (agent !== undefined && session !== undefined && agent.session !== session) deny('live Session and Agent identity conflict')
    return session ?? agent?.session
  }
  const storedSnapshot = async (sessionId: SessionId, signal?: AbortSignal): Promise<StoredSnapshot | undefined> => {
    signal?.throwIfAborted()
    const persistence = persistencePort()
    if (typeof persistence?.stat !== 'function') return undefined
    const snapshot = await persistence.stat(sessionId, signal === undefined ? undefined : { signal }).catch(error => { signal?.throwIfAborted(); throw error })
    signal?.throwIfAborted()
    if (snapshot !== undefined) checkedHeader(sessionId, snapshot.header)
    return snapshot
  }
  const sessionHeaderFacts = async (raw: string, signal?: AbortSignal): Promise<SessionFacts> => {
    const sessionId = SessionId(id(raw, 'sessionId'))
    signal?.throwIfAborted()
    const live = liveSource(sessionId)
    if (live !== undefined) {
      deleteColdIdentity(sessionId)
      return Object.freeze({ header: checkedHeader(sessionId, live.header), events: EMPTY_EVENTS, live: true })
    }
    const snapshot = await storedSnapshot(sessionId, signal)
    signal?.throwIfAborted()
    if (snapshot !== undefined) return Object.freeze({ header: checkedHeader(sessionId, snapshot.header), events: EMPTY_EVENTS, live: false })
    const observation = await ctx.sessionQuery.observeSession(sessionId, { ...(signal ? { signal } : {}), projectionMode: 'none' }).catch(error => { signal?.throwIfAborted(); throw error })
    try {
      signal?.throwIfAborted()
      return Object.freeze({ header: checkedHeader(sessionId, observation.header), events: EMPTY_EVENTS, live: observation.source === 'live' })
    } finally { observation[Symbol.dispose]() }
  }
  const sessionFacts = async (raw: string, signal?: AbortSignal, liveOnly?: Agent): Promise<SessionFacts> => {
    const sessionId = SessionId(id(raw, 'sessionId'))
    if (liveOnly !== undefined) {
      signal?.throwIfAborted()
      const live = liveSource(sessionId)
      if (live !== liveOnly.session || ctx.agents.get(sessionId) !== liveOnly) deny('worktree replay creator is no longer live')
      return Object.freeze({ header: checkedHeader(sessionId, live.header), events: Object.freeze(live.ownEvents()), live: true })
    }
    const facts = await sessionHeaderFacts(raw, signal)
    signal?.throwIfAborted()
    if (facts.header.origin !== 'subagent') return facts
    const live = liveSource(sessionId)
    if (live !== undefined) return Object.freeze({ header: checkedHeader(sessionId, live.header), events: Object.freeze(live.ownEvents()), live: true })
    const observation = await ctx.sessionQuery.observeSession(sessionId, { ...(signal ? { signal } : {}), projectionMode: 'none' }).catch(error => { signal?.throwIfAborted(); throw error })
    try {
      signal?.throwIfAborted()
      return freeze({ header: checkedHeader(sessionId, observation.header), events: observation.events.slice(observation.inheritedEventCount), live: observation.source === 'live' })
    } finally { observation[Symbol.dispose]() }
  }
  const sessionIdentity = async (raw: string, signal?: AbortSignal): Promise<IdentityFacts> => {
    signal?.throwIfAborted()
    const sessionId = SessionId(id(raw, 'sessionId'))
    const live = liveSource(sessionId)
    if (live !== undefined) {
      deleteColdIdentity(sessionId)
      const header = checkedHeader(sessionId, live.header), key = fingerprint(header)
      const agent = ctx.agents.get(sessionId), seq = live.seq
      const cached = liveIdentities.get(sessionId)
      // The public Session class owns an immutable append-only log, and the first OWN
      // descriptor is authoritative. Only a successfully folded positive fact survives
      // later appends on that exact host Session. Session-like adapters, absence and
      // unsupported descriptors retain the exact-generation fallback below.
      if (Number.isSafeInteger(seq) && seq >= 0 && cached?.session.deref() === live && (cached.agent === undefined ? agent === undefined : agent !== undefined && cached.agent.deref() === agent) && (cached.seq === seq || live instanceof NativeSession && cached.facts.hasDescriptor && seq > cached.seq) && cached.fingerprint === key) return cached.facts
      liveIdentities.delete(sessionId)
      const facts = Object.freeze({ header, hasDescriptor: header.origin === 'subagent' && !!header.parentSession && foldSubagentDescriptor(live.ownEvents()) !== undefined })
      if (Number.isSafeInteger(seq) && seq >= 0) {
        // Weak references prevent this compact cache from pinning an otherwise disposed
        // Session/Agent (and indirectly its whole event log).
        liveIdentities.set(sessionId, { session: new WeakRef(live), agent: agent === undefined ? undefined : new WeakRef(agent), seq, fingerprint: key, facts })
        while (liveIdentities.size > IDENTITY_CACHE_MAX) liveIdentities.delete(liveIdentities.keys().next().value as string)
      }
      return facts
    }
    liveIdentities.delete(sessionId)
    const persistence = persistencePort(), identity = persistence?.identity
    const snapshot = await storedSnapshot(sessionId, signal)
    signal?.throwIfAborted()
    if (persistencePort()?.identity !== identity || liveSource(sessionId) !== undefined) deny('session source changed during identity stat')
    const sourceRevision = snapshot?.revision
    const key = snapshot === undefined ? undefined : fingerprint(snapshot.header)
    const protectedIdentity = coldProtected.get(sessionId)
    const cached = protectedIdentity ?? coldProbation.get(sessionId)
    if (snapshot !== undefined && typeof identity === 'symbol' && typeof sourceRevision === 'string' && sourceRevision.length > 0 && cached?.persistence === identity && cached.revision === sourceRevision && cached.fingerprint === key) {
      const recent = noteColdUse(sessionId)
      if (protectedIdentity !== undefined || !recent || ++cached.hits >= COLD_PROMOTION_HITS) {
        deleteColdIdentity(sessionId)
        rememberColdIdentity(coldProtected, sessionId, cached)
      }
      return cached.facts
    }
    deleteColdIdentity(sessionId)
    // Owner classification needs no log. A child always folds its current OWN descriptor
    // at least once; retained associations can never hide a malformed current descriptor.
    if (snapshot !== undefined && snapshot.header.origin !== 'subagent') return { header: checkedHeader(sessionId, snapshot.header), hasDescriptor: false }
    signal?.throwIfAborted()
    const observation = await ctx.sessionQuery.observeSession(sessionId, { ...(signal ? { signal } : {}), projectionMode: 'none' }).catch(error => { signal?.throwIfAborted(); throw error })
    try {
      signal?.throwIfAborted()
      const header = checkedHeader(sessionId, observation.header)
      if (snapshot !== undefined && fingerprint(header) !== key) deny('stored header conflicts with observed session identity')
      const facts = Object.freeze({ header, hasDescriptor: header.origin === 'subagent' && !!header.parentSession && foldSubagentDescriptor(observation.events.slice(observation.inheritedEventCount)) !== undefined })
      // Reuse requires a source revision for the exact prepared cut. Compositions
      // lacking this proof intentionally pay the conservative observation cost.
      const observed = observation as typeof observation & { readonly revision?: unknown; readonly source?: string }
      if (typeof sourceRevision === 'string' && observed.revision !== undefined && observed.revision !== sourceRevision) deny('observed session source revision conflicts with current stat')
      if (snapshot !== undefined && typeof identity === 'symbol' && typeof sourceRevision === 'string' && sourceRevision.length > 0 && observed.source === 'prepared' && observed.revision === sourceRevision && fingerprint(header) === key) {
        const after = await storedSnapshot(sessionId, signal)
        if (persistencePort()?.identity !== identity || after?.revision !== sourceRevision || fingerprint(after.header) !== key || liveSource(sessionId) !== undefined) deny('session source changed while verifying identity')
        // The observation may have been concurrent with another validated hit.
        deleteColdIdentity(sessionId)
        rememberColdIdentity(coldProbation, sessionId, { persistence: identity, revision: sourceRevision, fingerprint: key, facts, hits: 0 })
        noteColdUse(sessionId)
      }
      return facts
    } finally { observation[Symbol.dispose]() }
  }
  const resolveSession = async (sessionId: string, signal?: AbortSignal): Promise<TrustedSession | undefined> => {
    const facts = await sessionIdentity(sessionId, signal)
    signal?.throwIfAborted()
    const document = await storage.read().catch(error => { signal?.throwIfAborted(); throw error })
    signal?.throwIfAborted()
    const saved = document === undefined ? undefined : memoized(document, parseControlsDocument)
    const association = saved?.associations.find(row => row.sessionId === sessionId)
    const instance = association && saved?.instances.find(row => row.instrumentInstanceId === association.instrumentInstanceId)
    const retained: TrustedSession | undefined = association && instance
      ? association.parentSessionId === null ? { kind: 'owner', controlWorkspaceId: instance.controlWorkspaceId }
        : { kind: 'managed-child', parentSessionId: association.parentSessionId } : undefined
    const classified = classifySessionIdentity(facts.header, facts.hasDescriptor, retained)
    if (classified !== 'owner') return classified
    if (retained?.kind === 'owner') return retained
    // A cwd may be shared or unrelated to the registered owner. Never infer membership.
    const workspace = ctx.workspaceRegistry.resolveBySession(SessionId(sessionId))
    signal?.throwIfAborted()
    return workspace ? freeze({ kind: 'owner', controlWorkspaceId: workspace.id }) : undefined
  }
  const authenticate = (principal: string): void => {
    if (principal === operatorPrincipal) return
    if (!principal.startsWith('agent:')) deny('unknown host principal')
    const sid = principal.slice('agent:'.length), agent = ctx.agents.get(SessionId(id(sid, 'principal sessionId')))
    if (!agent || agent.session.header.id !== sid) deny('agent principal has no actual live session')
  }
  const authority: ControlsAuthority = {
    async authorizePolicy(principal, access) {
      authenticate(principal)
      if (access === 'read' || principal === operatorPrincipal) return
      const state = await grants.read(), saved = state === undefined ? undefined : parsePolicyGrants(state)
      if (!saved?.grants.some(row => row.sessionId === principal.slice('agent:'.length) && row.enabled)) deny('agent policy write requires explicit operator delegation')
    },
    async authorizeSession(principal, sessionId, _access, signal) {
      signal?.throwIfAborted()
      authenticate(principal)
      if (principal !== operatorPrincipal && principal !== 'agent:' + sessionId) deny('agent cannot address another session as its own')
      await sessionHeaderFacts(sessionId, signal)
    },
    resolveSession,
    async verifyWorkspace(workspaceId, signal) {
      signal?.throwIfAborted()
      const row = ctx.workspaceRegistry.get(WorkspaceId(id(workspaceId, 'workspaceId')))
      if (row === undefined) return false
      return await workspaceStatus(ctx, row, workspaceRoot(ctx, row), signal) === 'ok'
    },
  }
  const authorizeCaller: HostPorts['authorizeCaller'] = async (caller, sessionId, signal) => {
    signal?.throwIfAborted()
    if (caller.kind === 'user') { if (caller.principalId !== operatorPrincipal || caller.sessionId !== null) deny('invalid operator caller') }
    else if (caller.sessionId === null || caller.principalId !== 'agent:' + caller.sessionId) deny('invalid actual agent caller')
    authenticate(caller.principalId)
    if (sessionId !== undefined) await authority.authorizeSession(caller.principalId, id(sessionId, 'sessionId'), 'read', signal)
  }
  return { authority, sessionFacts, authorizeCaller, operatorPrincipal }
}

/** A source-mode binding plus a strict descriptor contribution; no monkeypatch. */
export class MattPocockControlsService extends TypertRemoteService {
  private readonly sessionRepresentation = createHostJsonRepresentation()
  private readonly observationTokens = new WeakMap<object, string>()
  private readonly recoveryViews = new WeakMap<object, { reason: string; value: HostJson }>()
  // Keep the observation token stable until the authorized view or reason changes.
  private sessionView(snapshot: unknown, sid: string): HostJson {
    const wire = this.sessionRepresentation(snapshot)
    if (!wire || typeof wire !== 'object' || Array.isArray(wire) || wire.sessionId !== sid) return wire
    const session = this.ports.liveAgent(sid)?.session
    const reason = session?.id === sid ? recoveryObservation(session)?.reason : undefined
    if (reason === undefined) return wire
    const prior = this.recoveryViews.get(wire)
    if (prior?.reason === reason) return prior.value
    const value = Object.freeze({ ...wire, recoveryReason: reason })
    this.recoveryViews.set(wire, { reason, value })
    return value
  }
  constructor(ctx: Context, private readonly runtime: RuntimeFacade, private readonly ports: HostPorts,
    private readonly grants: VersionedStorage<PolicyGrants>, private readonly supervision: VersionedStorage<SupervisionConfigSnapshot>,
    private readonly lifecycle: { readonly inboxConfig: () => Promise<InboxConfiguration>; readonly delivery: DeliveryService; readonly loaderImpact: (caller: HostCaller, signal: AbortSignal) => Promise<LoaderImpact>; readonly authoringSession?: (request: AuthoringRequest, signal: AbortSignal) => Promise<AuthoringView>; readonly workflows?: (request: WorkflowRequest, signal: AbortSignal) => Promise<WorkflowView>; readonly signal: AbortSignal; track<T>(work: () => Promise<T>): Promise<T>; readonly onPolicyChanged?: () => void; readonly onSupervisionChanged?: (snapshot: SupervisionConfigSnapshot) => void }) { super(ctx, REMOTE_NAMESPACE) }
  private run<T>(operation: (caller: HostCaller, signal: AbortSignal) => Promise<T>, suppliedSignal?: AbortSignal): Promise<T> {
    const caller = operatorCaller(this.ctx)
    this.lifecycle.signal.throwIfAborted()
    const signal = operatorRemoteSignal(this.ctx, this.lifecycle.signal, suppliedSignal)
    return this.lifecycle.track(() => operation(caller, signal))
  }
  private deliver(action: DeliveryAction, input: unknown, suppliedSignal?: AbortSignal) {
    return this.run((caller, signal) => {
      const args = record(input, 'delivery call', ['sessionId', 'request'])
      return this.lifecycle.delivery.invoke(action, caller, id(args.sessionId, 'sessionId'), args.request, signal)
    }, suppliedSignal)
  }
  deliverySettings(input: unknown, signal?: AbortSignal): Promise<HostJson> {
    return this.deliver('deliverySettings', input, signal)
  }
  configureDelivery(input: unknown, signal?: AbortSignal): Promise<HostJson> {
    return this.deliver('configureDelivery', input, signal)
  }
  responsibility(input: unknown, signal?: AbortSignal): Promise<HostJson> {
    return this.deliver('responsibility', input, signal)
  }
  inbox(input: unknown, signal?: AbortSignal): Promise<HostJson> {
    return this.deliver('inbox', input, signal)
  }
  authoringSession(request: AuthoringRequest): Promise<AuthoringView> {
    return this.run(async (_caller, signal) => {
      if (!this.lifecycle.authoringSession) throw new ControlsError('feature-disabled', 'authoring sessions unavailable')
      return parseAuthoringView(await this.lifecycle.authoringSession(parseAuthoringRequest(request), signal))
    })
  }
  workflows(request: WorkflowRequest): Promise<WorkflowView> {
    return this.run(async (_caller, signal) => {
      if (!this.lifecycle.workflows) throw new ControlsError('feature-disabled', 'workflow settings unavailable')
      return this.lifecycle.workflows(parseWorkflowRequest(request), signal)
    })
  }
  private deliveryPolicy(input: unknown, write: boolean) {
    return this.run(async (_caller, signal) => {
      const edit = write ? parseDeliveryPolicyEdit(input) : undefined
      const { workspaceId } = edit ?? parseInboxScope(input)
      const config = await this.lifecycle.inboxConfig()
      const verify = async () => {
        if (workspaceId !== null && !await this.ports.authority.verifyWorkspace(workspaceId, signal)) {
          throw new ControlsError('unknown-workspace', 'Cannot verify the delivery workspace.')
        }
        signal.throwIfAborted()
      }
      if (edit) {
        if (!this.runtime.serializePolicyPermission) throw new ControlsError('feature-disabled', 'Delivery permission queue unavailable.')
        await this.runtime.serializePolicyPermission(async () => {
          await verify()
          await config.saveDelivery(edit)
        })
        await this.lifecycle.delivery.refresh()
      }
      await verify()
      return config.readDelivery(workspaceId)
    })
  }
  readDeliveryPolicy(input: unknown) { return this.deliveryPolicy(input, false) }
  saveDeliveryPolicy(input: unknown) { return this.deliveryPolicy(input, true) }
  private inboxSetting(input: unknown, write: boolean): Promise<InboxSettings> {
    return this.run(async (caller, signal) => {
      const edit = write ? parseInboxEdit(input) : undefined
      const { workspaceId } = edit ?? parseInboxScope(input)
      const config = await this.lifecycle.inboxConfig()
      const verified = workspaceId === null || await this.ports.authority.verifyWorkspace(workspaceId, signal)
      signal.throwIfAborted()
      if (edit) {
        if (!verified) throw new ControlsError('unknown-workspace', 'Cannot verify the inbox workspace.')
        if (!this.runtime.serializePolicyPermission) throw new ControlsError('feature-disabled', 'Inbox permission queue unavailable.')
        await this.runtime.serializePolicyPermission(async () => {
          signal.throwIfAborted()
          await config.save(edit)
        })
        await this.lifecycle.delivery.refresh()
      }
      return config.read(workspaceId, await this.runtime.readPolicy(caller, signal), verified)
    })
  }
  readInboxSettings(input: unknown) { return this.inboxSetting(input, false) }
  saveInboxSettings(input: unknown) { return this.inboxSetting(input, true) }
  readLoader() { return this.run(() => readLoaderState(this.ctx)) }
  readLoaderImpact() { return this.run(this.lifecycle.loaderImpact) }
  saveLoader(next: boolean) {
    return this.run(() => saveLoaderState(this.ctx, boolean(next, 'next')))
  }
  readPolicy(): Promise<PolicySnapshot> { return this.run(async (caller, signal) => parsePolicySnapshot(await this.runtime.readPolicy(caller, signal))) }
  readSupervisionConfig(): Promise<SupervisionConfigSnapshot> {
    return this.run(async () => {
      const raw = await this.supervision.read()
      return raw === undefined ? INITIAL_SUPERVISION_CONFIG : parseSupervisionConfigSnapshot(raw)
    })
  }
  saveSupervisionConfig(intent: unknown, expectedRevision: unknown): Promise<SupervisionConfigSnapshot> {
    return this.run(async (_caller, signal) => {
      const parsed = parseSupervisionConfigIntent(intent), expected = revision(expectedRevision, 'expectedRevision')
      const store = this.supervision, raw = await store.read()
      const current = raw === undefined ? INITIAL_SUPERVISION_CONFIG : parseSupervisionConfigSnapshot(raw)
      if (current.revision !== expected) throw new ControlsError('revision-conflict', 'supervision configuration changed; reload the saved revision')
      if (JSON.stringify({ defaults: current.defaults, workspaceOverrides: current.workspaceOverrides }) === JSON.stringify(parsed)) return current
      signal.throwIfAborted()
      const next = parseSupervisionConfigSnapshot({ schemaVersion: 1, revision: increment(expected), ...parsed })
      if (!await store.compareAndSwap(expected, next)) throw new ControlsError('revision-conflict', 'supervision configuration changed; reload the saved revision')
      try { this.lifecycle.onSupervisionChanged?.(next) } catch { /* configuration is saved; tool registration failure must not report a false write failure */ }
      return next
    })
  }
  readSupervision(sessionId: unknown, suppliedSignal?: AbortSignal): Promise<HostJson> {
    return this.run(async (caller, signal) => {
      const sid = id(sessionId, 'sessionId')
      if (!this.runtime.withSupervisionOwner) throw new ControlsError('feature-disabled', 'supervision owner read is unavailable')
      return this.runtime.withSupervisionOwner(caller, sid, signal, async ownerSessionId => {
        const store = await this.ports.openUnitStorage('supervision_state_' + createHash('sha256').update(ownerSessionId).digest('hex').slice(0, 32), parseSupervisionDocument)
        const raw = await waitForAbort(signal, () => store.read())
        if (raw === undefined) return null
        const document = memoized(raw, parseSupervisionDocument)
        if (document.ownerSessionId !== ownerSessionId) throw new ControlsError('association-conflict', 'audit state belongs to another owner')
        return parseHostJson(document)
      })
    }, suppliedSignal)
  }
  savePolicy(intent: unknown, expectedRevision: unknown): Promise<PolicySnapshot> {
    return this.run(async (caller, signal) => {
      const saved = parsePolicySnapshot(await this.runtime.savePolicy(caller, parsePolicyIntent(intent), revision(expectedRevision, 'expectedRevision'), signal))
      this.lifecycle.onPolicyChanged?.()
      return saved
    })
  }
  listWorkspaces(): Promise<readonly WorkspaceRow[]> {
    return this.run(async (_, signal) => {
      const rows = await Promise.all(this.ctx.workspaceRegistry.list().map(async workspace => {
        const path = workspaceRoot(this.ctx, workspace)
        const status = await workspaceStatus(this.ctx, workspace, path, signal)
        return { id: workspace.id, path, title: workspace.title, status, sessionIds: workspace.sessionIds.map(sid => id(sid, 'workspace sessionId')) }
      }))
      signal.throwIfAborted(); return freeze(rows)
    })
  }
  readSession(sessionId: unknown, suppliedSignal?: AbortSignal): Promise<HostJson> { return this.run(async (caller, signal) => {
    const sid = id(sessionId, 'sessionId'); await this.ports.authorizeCaller(caller, sid, signal); signal.throwIfAborted()
    const snapshot = await this.runtime.readSession(caller, sid, signal)
    signal.throwIfAborted()
    return this.sessionView(snapshot, sid)
  }, suppliedSignal) }
  readObservedSession(request: unknown, suppliedSignal?: AbortSignal): Promise<ObservedSessionResult> {
    return this.run(async (caller, signal) => {
      const { sessionId, token: known } = parseObservedSessionRequest(request)
      await this.ports.authorizeCaller(caller, sessionId, signal); signal.throwIfAborted()
      const read = this.runtime.readObservedSession
      if (read === undefined) {
        const snapshot = await this.runtime.readSession(caller, sessionId, signal)
        signal.throwIfAborted()
        return { status: 'current', sessionId, token: null, snapshot: this.sessionView(snapshot, sessionId) }
      }
      const snapshot = await read.call(this.runtime, caller, sessionId, signal)
      signal.throwIfAborted()
      if (snapshot.sessionId !== sessionId || snapshot.caller.kind !== caller.kind || snapshot.caller.principalId !== caller.principalId
        || snapshot.caller.sessionId !== caller.sessionId) throw new ControlsError('association-conflict', 'full observation belongs to a different reader')
      // This representation repeats by identity only for the same strictly validated,
      // deeply immutable Runtime object. A token is never dereferenced to get a body.
      const wire = this.sessionView(snapshot, sessionId)
      if (wire === null || typeof wire !== 'object') return { status: 'current', sessionId, token: null, snapshot: wire }
      let token = this.observationTokens.get(wire)
      if (token !== undefined && token === known) return { status: 'unchanged', sessionId, token }
      if (token === undefined) { token = randomUUID().replaceAll('-', ''); this.observationTokens.set(wire, token) }
      return { status: 'current', sessionId, token, snapshot: wire }
    }, suppliedSignal)
  }
  readSummaries(request: unknown, suppliedSignal?: AbortSignal): Promise<SessionSummaryBatch> {
    const parsed=parseSessionSummaryRequest(request)
    return this.run(async (caller,signal)=>{
      await this.ports.authorizeCaller(caller,undefined,signal);signal.throwIfAborted()
      return parseSessionSummaryBatch(await this.runtime.readSummaries(caller,parsed,signal))
    },suppliedSignal)
  }
  readInputProgress(sessionId: unknown, suppliedSignal?: AbortSignal): Promise<InputProgress> {
    return this.run(async (caller, signal) => {
      const sid = id(sessionId, 'sessionId')
      await this.ports.authorizeCaller(caller, sid, signal)
      signal.throwIfAborted()
      if (this.runtime.readInputProgress === undefined) throw new ControlsError('feature-disabled', 'input progress unavailable')
      const progress = parseInputProgress(await this.runtime.readInputProgress(caller, sid, signal))
      signal.throwIfAborted()
      if (progress.sessionId !== sid || progress.caller.kind !== caller.kind
        || progress.caller.principalId !== caller.principalId || progress.caller.sessionId !== caller.sessionId) {
        throw new ControlsError('association-conflict', 'input progress differs from the authenticated request')
      }
      return progress
    }, suppliedSignal)
  }
  applyInstrument(sessionId: unknown, command: unknown): Promise<HostJson> { return this.run(async (caller, signal) => {
    const sid = id(sessionId, 'sessionId'), parsed = parseInstrumentCommand(command)
    await this.ports.authorizeCaller(caller, sid); signal.throwIfAborted(); return parseHostJson(await this.runtime.applyInstrument(caller, sid, parsed, signal))
  }) }
  applyTicketWindow(sessionId: unknown, command: unknown): Promise<HostJson> { return this.run(async (caller, signal) => {
    const sid = id(sessionId, 'sessionId'), parsed = parseTicketWindowCommand(command)
    await this.ports.authorizeCaller(caller, sid); signal.throwIfAborted(); return parseHostJson(await this.runtime.applyTicketWindow(caller, sid, parsed, signal))
  }) }
  historyAction(sessionId: unknown, request: unknown, suppliedSignal?: AbortSignal): Promise<HostJson> { return this.run(async (caller, signal) => {
    const sid = id(sessionId, 'sessionId'); await this.ports.authorizeCaller(caller, sid); signal.throwIfAborted()
    const parsed = parseHostJson(request)
    if (!this.runtime.historyAction) throw new ControlsError('feature-disabled', 'session history is unavailable in this runtime')
    return parseHostJson(await this.runtime.historyAction(caller, sid, parsed, signal))
  }, suppliedSignal) }
  worktreeAction(sessionId: unknown, request: unknown): Promise<HostJson> { return this.run(async (caller, signal) => {
    const sid = id(sessionId, 'sessionId'); await this.ports.authorizeCaller(caller, sid); signal.throwIfAborted()
    const parsed = parseHostJson(request)
    if (!this.runtime.worktreeAction) throw new ControlsError('feature-disabled', 'worktree bindings are unavailable in this runtime')
    return parseHostJson(await this.runtime.worktreeAction(caller, sid, parsed, signal))
  }) }
  resourceAction(sessionId: unknown, request: unknown): Promise<HostJson> { return this.run(async (caller, signal) => {
    const sid = id(sessionId, 'sessionId'), parsed = parseResourceAction(request)
    await this.ports.authorizeCaller(caller, sid); signal.throwIfAborted()
    if (parsed.action !== 'read') throw new ControlsError('feature-disabled', 'deprecated resource lifecycle writes are disabled; manage Git yourself and use worktree bindings')
    return parseHostJson(await this.runtime.resourceAction(caller, sid, parsed, signal))
  }) }
  grantPolicy(sessionId: unknown, enabled: unknown, expectedRevision: unknown): Promise<PolicyGrants> { return this.run(async (caller, signal) => {
    const sid = id(sessionId, 'sessionId'), value = boolean(enabled, 'enabled'), expected = revision(expectedRevision, 'expectedRevision')
    if (!this.runtime.serializePolicyPermission) throw new ControlsError('feature-disabled', 'policy grants require the runtime shared permission serializer')
    return this.runtime.serializePolicyPermission(async issueWrite => {
      await this.ports.authorizeCaller(caller, sid); signal.throwIfAborted()
      const prior = await this.grants.read(), current = prior === undefined ? parsePolicyGrants({ schemaVersion: 1, revision: 0, grants: [] }) : parsePolicyGrants(prior)
      signal.throwIfAborted()
      if (current.revision !== expected) throw new ControlsError('revision-conflict', 'policy delegations changed')
      if (current.grants.some(row => row.sessionId === sid && row.enabled === value) || !value && !current.grants.some(row => row.sessionId === sid)) return current
      const next = parsePolicyGrants({ schemaVersion: 1, revision: increment(current.revision), grants: [...current.grants.filter(row => row.sessionId !== sid), { sessionId: sid, enabled: value }] })
      const cas = () => { signal.throwIfAborted(); return this.grants.compareAndSwap(expected, next) }
      if (!await (typeof issueWrite === 'function' ? issueWrite(cas) : cas())) throw new ControlsError('revision-conflict', 'policy delegations changed')
      return next
    }, { explicitWrite: true })
  }) }
}


/** Independent optional namespace: old server/client base descriptors are unchanged. */
export class MattPocockRecommendationSupportService extends TypertRemoteService {
  constructor(ctx: Context, private readonly runtime: RuntimeFacade, private readonly ports: HostPorts,
    private readonly lifecycle: { readonly signal: AbortSignal; track<T>(work: () => Promise<T>): Promise<T> }) { super(ctx, RECOMMENDATION_REMOTE_NAMESPACE) }
  private run<T>(operation: (caller: HostCaller, signal: AbortSignal) => Promise<T>, suppliedSignal?: AbortSignal): Promise<T> {
    const caller = operatorCaller(this.ctx)
    this.lifecycle.signal.throwIfAborted()
    const signal = operatorRemoteSignal(this.ctx, this.lifecycle.signal, suppliedSignal)
    return this.lifecycle.track(() => operation(caller, signal))
  }
  readOwnerDecisionPolicy(sessionId: unknown, suppliedSignal?: AbortSignal): Promise<OwnerDecisionPolicySnapshot> {
    return this.run(async (caller, signal) => {
      const sid = id(sessionId, 'sessionId')
      await this.ports.authorizeCaller(caller, sid); signal.throwIfAborted()
      if (!this.runtime.readOwnerDecisionPolicy) throw new ControlsError('feature-disabled', 'owner recommendation policy is unsupported by this runtime')
      return parseOwnerDecisionPolicySnapshot(await this.runtime.readOwnerDecisionPolicy(caller, sid, signal))
    }, suppliedSignal)
  }
  saveOwnerDecisionPolicy(sessionId: unknown, request: unknown): Promise<OwnerDecisionPolicySaveResult> {
    return this.run(async (caller, signal) => {
      const sid = id(sessionId, 'sessionId'), parsed = parseOwnerDecisionPolicySaveRequest(request)
      await this.ports.authorizeCaller(caller, sid); signal.throwIfAborted()
      if (!this.runtime.saveOwnerDecisionPolicy) throw new ControlsError('feature-disabled', 'owner recommendation policy is unsupported by this runtime')
      return parseOwnerDecisionPolicySaveResult(await this.runtime.saveOwnerDecisionPolicy(caller, sid, parsed, signal))
    })
  }
}
export function recommendationHostRemoteContribution(): TypertContribution {
  return { package: RECOMMENDATION_REMOTE_CONTRIBUTION.package, face: 'host', schemas: [], model: { services: [], events: [], objects: [] }, invocations: RECOMMENDATION_REMOTE_CONTRIBUTION.descriptors }
}

export function hostRemoteContribution(): TypertContribution {
  return { package: REMOTE_CONTRIBUTION.package, face: 'host', schemas: [], model: { services: [], events: [], objects: [] }, invocations: REMOTE_CONTRIBUTION.descriptors }
}

/** Fixed Git argv execution; subprocess alone is not a sandbox or permission decision. */
export function createAuthorizedGitRunner(ctx: Context, rawSessionId: string, outerSignal: AbortSignal): AuthorizedGitRunner {
  const sessionId = SessionId(id(rawSessionId, 'Git sessionId'))
  const initial = ctx.agents.get(sessionId)
  if (!initial) throw new ResourceError('unsupported', 'Git requires an existing live session; do not resume a model for resource actions')
  const fs = ctx.get('fs'), subprocess = ctx.get('subprocess'), policyService = ctx.get('sandboxPolicy'), sandbox = ctx.get('sandbox')
  if (!fs || !subprocess || !policyService) throw new ResourceError('unsupported', 'filesystem, subprocess and sandboxPolicy peers are required')
  const current = () => {
    outerSignal.throwIfAborted()
    if (ctx.agents.get(sessionId) !== initial) throw new ResourceError('access-denied', 'Git session identity changed')
    return policyService.resolve({ session: initial.session })
  }
  const signalFor = (signal?: AbortSignal) => signal ? AbortSignal.any([outerSignal, signal]) : outerSignal
  const absolute = (path: string) => {
    if (typeof path !== 'string' || !isAbsolute(path) || normalize(path) !== path || path.includes('\0')) throw new ResourceError('identity-conflict', 'normalized absolute filesystem path required')
    return path
  }
  const checkLocal = async (path: string, signal: AbortSignal) => {
    current(); absolute(path)
    // Only metadata absent from the filesystem seam uses local Node APIs, and only
    // after the provider proves that host and execution-world paths identify the same file.
    if (fs.processPathFromHostPath(path) !== path) throw new ResourceError('unsupported', 'stable inode/readlink metadata requires a same-world local filesystem mapping')
    await fs.lstat(path, {}, signal)
    signal.throwIfAborted()
  }
  const authorize: AuthorizedGitRunner['authorize'] = async (request, signal) => {
    const control = signalFor(signal), policy = current(); control.throwIfAborted()
    for (const path of request.paths) {
      absolute(path)
      if (request.operation === 'create' || request.operation === 'retire') {
        if (policy.mode === 'read-only') throw new ResourceError('access-denied', 'existing session file policy is read-only')
        if (policy.mode === 'workspace-write') {
          const root = await fs.resolve(policy.workspaceRoot, { signal: control }), target = await fs.resolve(path, { signal: control })
          if (!fs.contains(root, target)) throw new ResourceError('access-denied', 'Git metadata or worktree path is outside the existing writable root')
        }
      }
    }
  }
  return {
    authorize,
    async run(argv, cwd, signal) {
      const control = signalFor(signal), policy = current(); control.throwIfAborted(); absolute(cwd)
      if (argv[0] !== 'git' || argv[1] !== '--no-optional-locks' || argv[2] !== '--no-pager' || argv[3] !== '-c' || argv[4] !== 'core.hooksPath=/dev/null'
        || !['rev-parse', 'symbolic-ref', 'worktree', 'check-ref-format', 'show-ref', 'status', 'ls-files', 'update-ref', 'diff', 'ls-tree', 'cat-file'].includes(argv[5] ?? '')
        || argv.some(value => typeof value !== 'string' || value.includes('\0'))) throw new ResourceError('access-denied', 'only the fixed resource adapter Git argv contract may execute')
      const env: NodeJS.ProcessEnv = Object.fromEntries(Object.keys(process.env).filter(key => key.toUpperCase().startsWith('GIT_')).map(key => [key, undefined]))
      Object.assign(env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', GIT_PAGER: 'cat', PAGER: 'cat' })
      const lookupEnv = Object.fromEntries(Object.entries(env).flatMap(([key, value]) => value === undefined ? [] : [[key, value]]))
      const git = await subprocess.resolveExecutable('git', lookupEnv, control)
      const original = [git, '-c', 'core.fsmonitor=false', '-c', 'diff.external=', '-c', 'core.pager=cat', ...argv.slice(1)], bounded = AbortSignal.any([control, AbortSignal.timeout(30000)])
      let confined: ConfinedArgv | undefined
      if (policy.mode !== 'danger-full-access') {
        if (!sandbox) throw new ResourceError('unsupported', 'required Git confinement peer is missing')
        confined = await sandbox.confine(original, { ...policy, mode: policy.mode }, bounded)
        if (confined.enforcement !== 'full') throw new ResourceError('unsupported', 'partial file sandbox cannot certify resource effects')
      }
      current(); bounded.throwIfAborted()
      const handle = subprocess.spawn({ argv: confined?.argv ?? original, cwd, stdio: { stdin: 'ignore', stdout: { maxBytes: 16777216 }, stderr: { maxBytes: 65536 } }, graceMs: 3000, signal: bounded, env })
      let outcome
      try { outcome = await handle.done }
      finally { if (!await handle.waitForExit()) throw new ResourceError('unsupported', 'Git process range did not converge') }
      bounded.throwIfAborted()
      const stdout = handle.collected.stdout!.readFrom(0), stderr = handle.collected.stderr!.readFrom(0)
      if (stdout.lossy || stderr.lossy) throw new ResourceError('unsupported', 'Git output exceeded its complete capture budget')
      if (outcome.exitCode === null || outcome.signal !== null) throw new ResourceError('unsupported', 'Git did not exit normally')
      if (confined && outcome.exitCode !== 0) {
        if (classifyRunnerFailure(outcome.exitCode, stderr.text, confined.runnerFailureRules)) throw new ResourceError('unsupported', 'Git sandbox runner failed before execution')
        if (matchesSignature(outcome.exitCode, stderr.text, confined.denialSignatures)) throw new ResourceError('access-denied', 'Git effect denied by the existing file sandbox')
      }
      return { exitCode: outcome.exitCode, stdout: stdout.text, stderr: stderr.text }
    },
    async lstat(path, signal) {
      const control = signalFor(signal); await checkLocal(path, control)
      const stat = await lstat(path, { bigint: true }); control.throwIfAborted()
      return { kind: stat.isSymbolicLink() ? 'symlink' : stat.isDirectory() ? 'directory' : stat.isFile() ? 'file' : 'other', identity: String(stat.dev) + ':' + String(stat.ino) }
    },
    async realpath(path, signal) { const control = signalFor(signal); current(); const target = await fs.resolve(absolute(path), { signal: control }); return fs.processPath(target) },
    async readFile(path, signal) { const control = signalFor(signal); current(); const target = await fs.resolve(absolute(path), { signal: control }); return fs.readBytes(target, control, 16777216) },
    async readDirectory(path, signal) { const control = signalFor(signal); current(); const target = await fs.resolve(absolute(path), { signal: control }); return (await fs.listDir(target, control)).map(entry => entry.name) },
    async readlink(path, signal) { const control = signalFor(signal); await checkLocal(path, control); const value = await readlink(path); control.throwIfAborted(); return value },
  }
}

/** Mount actual SDK registrations over independently owned single-table domains. */
export async function mountHost(ctx: Context, options: HostOptions): Promise<HostMount> {
  const domains: Domain<DomainSpec>[] = []
  const unitHandles = new Map<string, { readonly parse: (value: unknown) => unknown; opening?: Promise<unknown> }>()
  let runtime: RuntimeFacade | undefined
  let closing = false
  const lifetime = new AbortController(), pending = new Set<Promise<unknown>>(), disposers: (() => unknown)[] = []
  let resolveNotificationObserverReady!: () => void
  const notificationObserverReady = new Promise<void>(resolve => { resolveNotificationObserverReady = resolve })
  const noticeAttempts = new Map<string, { readonly input: OwnerNotificationInput; readonly actualAgent: Agent; readonly message: UserMessage }>()
  const track = <T>(operation: () => Promise<T>): Promise<T> => {
    if (closing) return Promise.reject(new ControlsError('access-denied', 'host is disposing'))
    // Invoke synchronously: native event program ports register their commit fence
    // before a parent pre-step can capture its relevant receipt watermark.
    let promise: Promise<T>
    try { promise = Promise.resolve(operation()) } catch (error) { promise = Promise.reject(error) }
    pending.add(promise)
    void promise.then(() => pending.delete(promise), () => pending.delete(promise)); return promise
  }
  let shutdown: Promise<void> | undefined
  const dispose = (): Promise<void> => shutdown ??= (async () => {
    closing = true; lifetime.abort(); resolveNotificationObserverReady(); noticeAttempts.clear()
    const errors: unknown[] = []
    for (const disposer of disposers.reverse()) { try { await disposer() } catch (error) { errors.push(error) } }
    await Promise.allSettled([...pending])
    try { await runtime?.dispose() } catch (error) { errors.push(error) }
    unitHandles.clear()
    for (const domain of domains.reverse()) { try { await domain.close() } catch (error) { errors.push(error) } }
    if (errors.length) throw new AggregateError(errors, 'Host teardown could not certify complete release')
  })()
  try {
    const open = async <T>(name: string, parse: (value: unknown) => T, retry?: () => void) => {
      if (closing) throw new ControlsError('access-denied', 'host is disposing')
      const spec = defineDomain({ name: 'workflows_' + name, version: 1, tables: { records: domainTable<string, T>(z.unknown().transform(parse)) } })
      const domain = await ctx.storageDomain.open(spec).catch((error: unknown) => {
        // An ordinary backend/I/O error before a Domain handle exists can be
        // retried on the next call. SDK DomainError/StorageError rejections,
        // including corrupt records/media, remain bound and fail closed.
        if (retry && !closing && error instanceof Error && error.name === 'Error' && ctx.storageDomain.get(spec.name) === undefined) retry()
        throw error
      })
      // A lazy open may finish while the host is already disposing; never leak the handle.
      if (closing) { await domain.close(); throw new ControlsError('access-denied', 'host is disposing') }
      domains.push(domain); return domain.table('records')
    }
    const storedControls = createDomainControlsStorage(await open('controls', parseControlsDocument))
    let onNativePolicyCommitted: (policy: PolicySnapshot) => void = () => {}
    let onNativePolicyUnavailable: () => void = () => {}
    let publishToolPolicy: (policy: PolicySnapshot) => Promise<void> = async () => {}
    let withdrawToolPolicy: () => void = () => {}
    const controlsStorage: ControlsStorage = {
      read: () => storedControls.read(),
      async compareAndSwap(expectedRevision, next) {
        // All mounted policy writers share this commit acknowledgment (including direct
        // Runtime saves). Association writes keep the same policy revision and do not revoke.
        const policy = parsePolicySnapshot(next.policy)
        // OFF is durable before sidecar cleanup. If that cleanup was interrupted,
        // no subsequent ON may reopen the old reference, even after a restart.
        if (options.workflowManager && policy.revision > 0) {
          const raw = await storedControls.read()
          const previous = raw === undefined ? undefined : memoized(raw, parseControlsDocument)
          if ((previous?.revision ?? 0) !== expectedRevision) return false
          if (previous && previous.policy.revision !== policy.revision && (restoresSkills(previous.policy, policy) || restoresSkillUses(previous.policy, policy))) {
            try { await revokeSelections(previous.policy, policy) }
            catch { throw new ControlsError('storage-uncertain', 'Cannot restore access: previous selection cleanup is unconfirmed.') }
          }
        }
        let wrote: boolean
        try { wrote = await storedControls.compareAndSwap(expectedRevision, next) }
        catch (error) {
          try { await storedControls.read() } catch { onNativePolicyUnavailable(); withdrawToolPolicy() }
          throw error
        }
        if (wrote) {
          onNativePolicyCommitted(policy)
          await publishToolPolicy(policy)
        }
        return wrote
      },
    }
    const supervisionStorage = createDomainVersionedStorage(await open('supervision_config', parseSupervisionConfigDocument), 'state', parseSupervisionConfigDocument)
    let supervisionSnapshot: SupervisionConfigSnapshot = INITIAL_SUPERVISION_CONFIG
    try {
      const raw = await supervisionStorage.read()
      if (raw !== undefined) supervisionSnapshot = parseSupervisionConfigSnapshot(raw)
    } catch (error) {
      ctx.logger('workflows-controls').warn('supervision configuration unavailable; audit remains off', error)
    }
    // The multi-row instruments/windows domains validate every stored record on open. They are
    // not needed to mount: the first session read opens them, so startup pays only the
    // documents every mount actually needs (controls and supervision configuration).
    const retryableDomain = <T, S>(name: string, parse: (value: unknown) => T, bind: (table: Awaited<ReturnType<typeof open<T>>>) => S) => {
      let pendingOpen: Promise<S> | undefined
      return (): Promise<S> => {
        if (closing) return Promise.reject(new ControlsError('access-denied', 'host is disposing'))
        if (pendingOpen !== undefined) return pendingOpen
        const generation = track(() => Promise.resolve().then(async () => {
          const table = await open(name, parse, () => {
            if (pendingOpen === generation) pendingOpen = undefined
          })
          if (closing) throw new ControlsError('access-denied', 'host is disposing')
          return bind(table)
        }))
        return pendingOpen = generation
      }
    }
    const roleStore = retryableDomain('role_context', parseRoleDocument, table => new RoleStore(table))
    const useStore = retryableDomain('skill_uses', parseUseDocument, table => new UseStore(table))
    const deliveryTable = retryableDomain('delivery', parseDeliveryDocument, table => table)
    const inboxConfig = retryableDomain('inbox_config', parseSettingsRow, inboxSettings)
    const revokeSelections = async (policy: PolicySnapshot, reopening?: PolicySnapshot) => {
      const roles = reopening ? restoresSkills(policy, reopening) : hasDisabledSkills(policy)
      const uses = reopening ? restoresSkillUses(policy, reopening) : hasDisabledSkillUses(policy)
      await Promise.all([
        roles && roleStore().then(store => store.revoke(workspace => !resolvePolicy(policy, workspace, true).skillsEnabled)),
        uses && useStore().then(store => store.revoke(workspace => skillUseBlock(policy, workspace))),
      ])
    }
    let proveInstruments: ((key: string) => number | null | undefined) | undefined
    let proveWindows: typeof proveInstruments
    let proveResources: (() => number | null | undefined) | undefined
    const openInstruments = retryableDomain('instruments', parseInstrumentDocument, table => {
      proveInstruments = key => versionedTableProof(table, key)
      return createDomainInstrumentStorage(table)
    })
    const instrumentStorage: InstrumentStorage = {
      async prepareRead() { await openInstruments() },
      read: async id => (await openInstruments()).read(id),
      compareAndSwap: async (id, expectedRevision, next) => (await openInstruments()).compareAndSwap(id, expectedRevision, next),
    }
    let windowOpened: WindowStorage | undefined
    const openWindows = retryableDomain('windows', parseWindowDocument, table => {
      proveWindows = key => versionedTableProof(table, key)
      return windowOpened = createDomainWindowStorage(table)
    })
    const windowStorage: WindowStorage = {
      read: async id => (await openWindows()).read(id),
      compareAndSwap: async (id, expectedRevision, next) => (await openWindows()).compareAndSwap(id, expectedRevision, next),
    }
    let resourceOpened: ResourceStorage | undefined
    const openResources = retryableDomain('resources', parseResourceDocument, table => {
      proveResources = () => versionedTableProof(table, 'resources')
      return resourceOpened = createDomainResourceStorage(table)
    })
    const resourceStorage: ResourceStorage = {
      read: async () => (await openResources()).read(),
      compareAndSwap: async (expectedRevision, next) => (await openResources()).compareAndSwap(expectedRevision, next),
    }
    const grants = createDomainVersionedStorage(await open('policy_grants', parsePolicyGrants), 'state', parsePolicyGrants)
    const identity = createHostAuthority(ctx, controlsStorage, grants)
    // One event-driven count per mount: membership walks happen only at membership-change
    // nodes, so the panel/tool read path is O(live agents) with no catalog IO.
    let forwardNativeStop: (event: NativeSubagentStopEvent, admission: NativeStopAdmission) => void = () => {}
    // The reconciliation path reads ONLY the suspect child's own log. A live child's owned events
    // are already in memory; a cold child is observed through the public session query, never
    // resumed, and is never walked as a tree.
    const readNativeTurn: NativeTurnReader = async (rawSessionId, signal, currentSource, fromSeq) => {
      const sessionId = SessionId(id(rawSessionId, 'sessionId'))
      const live = ctx.agents.get(sessionId)
      if (currentSource?.() === false) throw new ControlsError('association-conflict', 'native turn source changed before read')
      if (live !== undefined && live.session.header.origin === 'subagent') return observeNativeTurn(live.session.ownEvents(), fromSeq)
      interface NativeTurnQuery { observeSession(id: SessionId, options?: { readonly projectionMode?: 'none'; readonly signal?: AbortSignal }): Promise<{ readonly inheritedEventCount: number; readonly events: readonly SessionEvent[] } & Disposable> }
      const query = ctx.get('sessionQuery') as NativeTurnQuery | undefined
      if (query === undefined || typeof query.observeSession !== 'function') throw new ControlsError('feature-disabled', 'child session log observation is unavailable')
      const observation = await query.observeSession(sessionId, { projectionMode: 'none', ...(signal === undefined ? {} : { signal }) })
      try {
        if (currentSource?.() === false) throw new ControlsError('association-conflict', 'native turn source changed during observation')
        return observeNativeTurn(observation.events.slice(observation.inheritedEventCount), fromSeq)
      } finally { observation[Symbol.dispose]() }
    }
    // RC3 exposes rootOf on the runtime but direct catalogs through public SessionQuery
    // projection values, not a runtime.listChildren method or a package-root helper export.
    // This observation is background enrichment only, with one disposable parent lease.
    const directChildren = async (owner: SessionId, signal?: AbortSignal): Promise<unknown> => {
      signal?.throwIfAborted()
      const query = ctx.get('sessionQuery')
      if (query === undefined) throw new ControlsError('feature-disabled', 'native direct catalog query is unavailable')
      const observation = await query.observeSession(owner, signal === undefined ? {} : { signal })
      try {
        signal?.throwIfAborted()
        return observation.projections?.values.subagentCatalog
      } finally { observation[Symbol.dispose]() }
    }
    const provePolicyWorkspace = async (rawId: string, signal: AbortSignal): Promise<(() => boolean) | undefined> => {
      signal.throwIfAborted()
      const workspaceId = WorkspaceId(id(rawId, 'workspaceId')), registry = ctx.workspaceRegistry
      const provider = Reflect.get(registry, symbols.original) ?? registry
      const row = registry.get(workspaceId)
      if (!row) return undefined
      const path = workspaceRoot(ctx, row), environment = row.defaultEnvironmentId
      if (await workspaceStatus(ctx, row, path, signal) !== 'ok') return undefined
      signal.throwIfAborted()
      const current = () => {
        const registry = ctx.workspaceRegistry
        return (Reflect.get(registry, symbols.original) ?? registry) === provider && registry.get(workspaceId) === row && row.defaultEnvironmentId === environment && workspaceRoot(ctx, row) === path
      }
      return current() ? current : undefined
    }
    const resolveWorkflowRoots = async (signal: AbortSignal) => {
      const roots = new Map<string, string>()
      const proofs = await Promise.all(ctx.workspaceRegistry.list().map(async row => {
        const current = await provePolicyWorkspace(row.id, signal).catch(() => undefined)
        if (current?.() && ctx.workspaceRegistry.get(row.id) === row) roots.set(row.id, workspaceRoot(ctx, row))
        return current
      }))
      signal.throwIfAborted()
      return { roots, proofs }
    }
    const captureLineageSource = (rawId: string): (() => boolean) => {
      const sessionId = SessionId(rawId)
      const live = ctx.agents.get(sessionId), session = live?.session, registered = ctx.get('sessions')?.get(sessionId)
      const direct = (service: object | undefined): object | undefined => service === undefined ? undefined : Reflect.get(service, symbols.original) ?? service
      const coldProviders = (): readonly unknown[] => {
        const persistence = direct(ctx.get('sessionPersistence')), query = direct(ctx.get('sessionQuery'))
        return [persistence, persistence && Reflect.get(persistence, 'identity'), persistence && Reflect.get(persistence, 'stat'),
          query, query && Reflect.get(query, 'observeSession')]
      }
      // Cold ancestry was proved asynchronously by stat/observation. At native
      // handoff, reject a detectable provider change without cold IO or replay.
      const cold = session === undefined && registered === undefined ? coldProviders() : undefined
      return () => {
        const latest = ctx.agents.get(sessionId)
        if (latest !== live || latest?.session !== session || ctx.get('sessions')?.get(sessionId) !== registered) return false
        return cold === undefined || coldProviders().every((source, index) => source === cold[index])
      }
    }
    const authoring = new AuthoringSessions(await open('authoring_sessions', parseAuthoringState))
    // Workspace attachment is a committed event. In Web it can follow agent/created;
    // in a preset it can precede publication of the Agent. Do not wait for a prompt.
    const births = new WeakMap<object, 'new' | 'existing'>()
    disposers.push(ctx.on('session/created', session => {
      // Setup may attach before the Agent is published. A restored seed already
      // has a lifecycle marker, even if the old log itself was empty.
      births.set(session, session.seq === 0 && session.firstLiveSeq === 0 && session.inheritedEventCount === 0 ? 'new' : 'existing')
    }))
    disposers.push(ctx.on('domain/changed', change => {
      if (change.domain !== 'workspace' || change.table !== 'workspaces' || change.operation !== 'put') return
      const workspace = ctx.workspaceRegistry.get(WorkspaceId(change.key))
      if (!workspace) return
      const first = workspaceRecord.parse(change.value).sessionIds[0]
      if (first === undefined || workspace.sessionIds.includes(first)) return
      const session = ctx.agents.get(first)?.session ?? ctx.get('sessions')?.get(first)
      if (!session || session.header.id !== first) return
      const birth = births.get(session)
      births.set(session, 'existing')
      void track(async () => {
        const attached = authoring.attached(workspace, session.header, birth)
        const agent = ctx.agents.get(first)
        if (!options.onWorkflows || agent?.session !== session) return attached
        // A Web startup can announce the Agent before its workspace exists.
        // Resolve only after the synchronous workspace projection catches up;
        // sessionMode awaits this exact assignment before returning a cut.
        const epoch = toolPolicyEpoch
        await Promise.resolve()
        const [cut] = await Promise.all([readSessionPolicyCut(agent.id, lifetime.signal, true), attached])
        if (epoch === toolPolicyEpoch && cut?.authoringSession && cut.proofCurrent?.() && liveScope(agent) === agent && agent.session === session) {
          refreshEditScope(agent, cut)
        }
      })
        .catch(error => ctx.logger('workflows-controls').warn('authoring session assignment needs verification', error))
    }))
    // This overlay is for the model. It never rewrites the workspace policy,
    // ownership, or the host limits for native operations.
    const sessionMode = async (policy: EffectivePolicy, owner: string) => {
      const workspace = ctx.workspaceRegistry.get(WorkspaceId(policy.controlWorkspaceId))
      if (!workspace) return deny('authoring workspace changed')
      const active = await authoring.active(workspace, owner, ctx.agents.get(SessionId(owner))?.session.header)
      return active ? { authoringSession: true, policy: { ...policy, collaborationEnabled: false,
        persistentUse: { ...policy.persistentUse, allowed: false } } } : { policy }
    }
    const readSessionPolicyCut = async (sessionId: string, signal?: AbortSignal, proveHandoff = false):
      Promise<{ readonly policy: EffectivePolicy; readonly authoringSession?: boolean; readonly ownerSessionId: string; proofCurrent?(): boolean } | undefined> => {
      const control = signal === undefined ? lifetime.signal : AbortSignal.any([signal, lifetime.signal])
      try {
        let cursor = sessionId
        const seen = new Set<string>()
        const lineage: (() => boolean)[] = []
        for (let depth = 0; depth < 32; depth += 1) {
          control.throwIfAborted()
          if (seen.has(cursor)) return undefined
          seen.add(cursor)
          if (proveHandoff) lineage.push(captureLineageSource(cursor))
          const resolved = await identity.authority.resolveSession(cursor, control)
          if (resolved === undefined) return undefined
          if (resolved.kind === 'managed-child') { cursor = resolved.parentSessionId; continue }
          const workspace = proveHandoff ? await provePolicyWorkspace(resolved.controlWorkspaceId, control) : undefined
          if (proveHandoff ? workspace === undefined : !await identity.authority.verifyWorkspace(resolved.controlWorkspaceId, control)) return undefined
          const saved = await controlsStorage.read()
          control.throwIfAborted()
          const policy = resolvePolicy(saved === undefined ? INITIAL_POLICY : memoized(saved, parseControlsDocument).policy, resolved.controlWorkspaceId, true)
          const mode = await sessionMode(policy, cursor)
          control.throwIfAborted()
          if (workspace === undefined) return { ...mode, ownerSessionId: cursor }
          const proofCurrent = () => workspace() && lineage.every(current => current())
          return proofCurrent() ? { ...mode, ownerSessionId: cursor, proofCurrent } : undefined
        }
      } catch { /* Optional collaboration/Skill delivery must fail closed without failing native work. */ }
      return undefined
    }
    const readSessionPolicy = async (sessionId: string, signal?: AbortSignal): Promise<EffectivePolicy | undefined> =>
      (await readSessionPolicyCut(sessionId, signal))?.policy
    const nativeCounter = new NativeRunningCounter({ liveAgents: () => ctx.agents.list(), liveAgent: sessionId => ctx.agents.get(SessionId(sessionId)), lister: () => nativeSubagentLister(ctx), directChildren, signal: lifetime.signal, onStop: (event, admission) => forwardNativeStop(event, admission), turnReader: readNativeTurn, readPolicy: readSessionPolicy })
    onNativePolicyCommitted = policy => nativeCounter.policyCommitted(policy)
    onNativePolicyUnavailable = () => nativeCounter.policyUnavailable()
    const readNativeActivity = async (sessionId: string, signal?: AbortSignal): Promise<NativeSubagentActivity> => {
      const ownerSessionId = id(sessionId, 'sessionId')
      const control = signal === undefined ? lifetime.signal : AbortSignal.any([signal, lifetime.signal])
      control.throwIfAborted()
      const activity = await nativeCounter.read(ownerSessionId, control)
      control.throwIfAborted()
      return activity
    }
    const liveScope = (scope: object | undefined): Agent | undefined => {
      if (scope === undefined || closing || !('id' in scope) || typeof scope.id !== 'string') return undefined
      const agent = ctx.agents.get(SessionId(scope.id))
      return agent === scope ? agent : undefined
    }
    const unknownTeam = freeze({ summary: { role: 'unknown' as const }, token: 'unknown' })
    let hadTeamService = false
    // listTasks also computes native advisory overlaps. Reuse only at the same
    // committed Session sequence and service; no retained raw board or task text.
    const teamBoards = new WeakMap<Session, { readonly seq: number; readonly service: object; readonly compact: TeamCut; readonly detail: TeamCut }>()
    const teamModeEpoch = new WeakMap<Session, number>()
    const modeEpoch = (session: Session): number => {
      const current = teamModeEpoch.get(session)
      if (current !== undefined) return current
      const events = session.ownEvents()
      let saved = 0
      for (let i = events.length - 1; i >= 0; i--) {
        const event = events[i]!
        if (String(event.type) === 'team/mode') { saved = event.seq; break }
      }
      teamModeEpoch.set(session, saved)
      return saved
    }
    const nativeRoot = (agent: Agent): Agent | undefined => {
      const subagents = ctx.get('subagents') as NativeSubagentLister | undefined
      const root = liveScope(agent) === agent ? subagents?.rootOf?.(agent) : undefined
      if (root === undefined || liveScope(root) !== root || root.session.header.id !== root.id
        || agent.session.header.id !== agent.id || subagents?.rootOf?.(root) !== root) return undefined
      return root
    }
    const teamState: NonNullable<HostPorts['teamState']> = (sessionId, ownerSessionId, board) => {
      let service: NativeTeamReader | undefined, root: Agent
      try {
        // Optional Cordis service, not a bundle/SDK dependency. After observing it,
        // service loss must not silently re-admit a member as an ordinary child.
        service = ctx.get('agentTeams' as never) as NativeTeamReader | undefined
        if (service === undefined) return hadTeamService ? unknownTeam : undefined
        hadTeamService = true
        const agent = ctx.agents.get(SessionId(sessionId))
        const resolved = agent === undefined ? undefined : nativeRoot(agent)
        if (resolved === undefined || resolved.id !== ownerSessionId) return unknownTeam
        root = resolved
        const enabled = service.isEnabled(root)
        if (enabled === false) return undefined
        if (enabled !== true) return unknownTeam
        if (root !== agent) return { summary: { role: 'member' }, token: 'member' }
      } catch { return unknownTeam }
      if (board === undefined) return { summary: { role: 'lead', used: null }, token: 'lead' }
      try {
        const session = root.session, seq = session.seq
        const provider = Reflect.get(service, symbols.original) ?? service
        const cached = teamBoards.get(session)
        if (cached !== undefined && cached.seq === seq && cached.service === provider) return cached[board]
        const tasks = service.listTasks?.(root)
        if (!Array.isArray(tasks)) throw new Error('team board unavailable')
        const members = new Map<string, { name: string | null; taskIds: string[] }>()
        const assignments = new Map<string, NativeTeamTask>()
        for (const task of tasks) {
          const taskId = id(task.id, 'native team task'), owner = task.ownerId === undefined ? null : id(task.ownerId, 'native team task owner')
          const status = task.status
          if (assignments.has(taskId) || status !== 'pending' && status !== 'in_progress' && status !== 'completed' && status !== 'deleted') throw new Error('invalid team task')
          assignments.set(taskId, { status, ownerId: owner, revision: task.revision === undefined ? null : revision(task.revision, 'native task revision'),
            ready: typeof task.ready === 'boolean' ? task.ready : null })
          if (task.status !== 'in_progress' || owner === null || owner === root.id) continue
          let member = members.get(owner)
          if (member === undefined) { member = { name: null, taskIds: [] }; members.set(owner, member) }
          if (member.name === null && typeof task.ownerName === 'string') member.name = task.ownerName.slice(0, 160)
          member.taskIds.push(taskId)
        }
        const summary = { role: 'lead' as const, used: members.size }
        const ordered = [...assignments].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
        const mode = modeEpoch(session)
        const token = createHash('sha256').update(snapshotContent([mode, ordered.map(([id, { status, ownerId, ready }]) => [id, status, ownerId, ready])])).digest('hex')
        const facts: TeamBoard = { tasks: assignments, modeEpoch: mode, proof: createHash('sha256').update(snapshotContent([mode, ordered])).digest('hex') }
        const rows = [...members].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).slice(0, 16).map(([ownerId, member]) => ({
          ownerId, name: member.name, taskIds: member.taskIds.sort().slice(0, 12), omittedTasks: Math.max(0, member.taskIds.length - 12),
        }))
        const projection = { seq, service: provider, compact: freeze({ summary, token, board: facts }),
          detail: freeze({ summary: { ...summary, members: rows, omittedMembers: members.size - rows.length }, token, board: facts }) }
        if (Number.isSafeInteger(seq) && root.session === session && session.seq === seq) teamBoards.set(session, projection)
        return projection[board]
      } catch { return { summary: { role: 'lead', used: null }, token: 'lead-board-unknown' } }
    }
    const mayUseInstruments = (agent: Agent, ownerSessionId: string) => {
      const role = teamState(agent.id, ownerSessionId)?.summary.role
      return role === undefined || role === 'lead'
    }
    const teamRole: NonNullable<HostPorts['teamRole']> = (sessionId, ownerSessionId) => {
      const role = teamState(sessionId, ownerSessionId)?.summary.role
      if (role === 'lead') return role
      if (role !== 'member') return undefined
      const h = ctx.agents.get(SessionId(sessionId))?.session.header
      if (h?.origin !== 'subagent' || h.parentSession === undefined) return undefined
      return h.parentSession === ownerSessionId ? 'direct' : 'helper'
    }
    const stepWorkspaceHints = new WeakMap<Agent, { readonly session: WeakRef<Session>; readonly workspaceId: string }>()
    const sessionStillRegistered = (agent: Agent, session: Session) => {
      const registered = () => ctx.get('sessions')?.get(agent.id)
      const hadRegistryProof = registered() === session
      return () => {
        const current = registered()
        return liveScope(agent) === agent && agent.session === session && session.header.id === agent.id
          && (current === session || !hadRegistryProof && current === undefined)
      }
    }
    const checkPreparedOwnerCut = async (agent: Agent, signal?: AbortSignal): Promise<{ readonly view: SessionControlsView; proofCurrent(): boolean } | null | undefined> => {
      const session = agent.session, sessionId = agent.id
      const hint = stepWorkspaceHints.get(agent)
      // This is a workspace *locator*, not a remembered workspace check or permission.
      // Only a registered live owner can use it to do the workspace IO before the
      // one fresh state read that proves both retained ownership and current policy.
      if (hint?.session.deref() !== session || !(session instanceof NativeSession) || session.header.origin === 'subagent') return undefined
      const nativeIdentity = sessionStillRegistered(agent, session)
      const control = signal === undefined ? lifetime.signal : AbortSignal.any([signal, lifetime.signal])
      try {
        control.throwIfAborted()
        if (!nativeIdentity()) return null
        const workspaceId = WorkspaceId(hint.workspaceId), workspaceCurrent = await provePolicyWorkspace(workspaceId, control)
        control.throwIfAborted()
        if (workspaceCurrent === undefined || !nativeIdentity()) return null
        const sourceProof = versionedStorageProof(storedControls)
        if (typeof sourceProof !== 'number') return null
        const raw = await controlsStorage.read()
        control.throwIfAborted()
        if (!nativeIdentity()) return null
        if (raw === undefined) return undefined
        const saved = memoized(raw, parseControlsDocument)
        const association = saved.associations.find(row => row.sessionId === sessionId)
        if (association === undefined) return undefined
        if (association.parentSessionId !== null) return null
        const instance = saved.instances.find(row => row.instrumentInstanceId === association.instrumentInstanceId)
        if (instance?.ownerSessionId !== sessionId) return null
        if (instance.controlWorkspaceId !== workspaceId) return undefined
        const proofCurrent = () => {
          try { return nativeIdentity() && versionedStorageProof(storedControls) === sourceProof && workspaceCurrent() }
          catch { return false }
        }
        if (!proofCurrent()) return null
        const view = freeze({ documentRevision: saved.revision, association, instance, policy: resolvePolicy(saved.policy, workspaceId, true) })
        return { view, proofCurrent }
      } catch { return null }
    }
    const readPreStepPolicy = async (agent: Agent, signal?: AbortSignal): Promise<{ readonly policy: EffectivePolicy; readonly authoringSession?: boolean; readonly ownerSessionId: string; proofCurrent(): boolean } | undefined> => {
      const session = agent.session
      const nativeIdentity = sessionStillRegistered(agent, session)
      const current = () => nativeIdentity() && !signal?.aborted
      if (!current()) return undefined
      const cut = await checkPreparedOwnerCut(agent, signal)
      if (!current()) return undefined
      if (cut === null) return undefined
      if (cut !== undefined) {
        const ownerSessionId = cut.view.instance.ownerSessionId
        const mode = await sessionMode(cut.view.policy, ownerSessionId).catch(() => undefined)
        return mode && cut.proofCurrent() ? { ...mode, ownerSessionId, proofCurrent: cut.proofCurrent } : undefined
      }
      // Cold/unregistered, delegated, or relocated facts still take the existing
      // authoritative path; a denied or unreadable source never retries as cached ON.
      const sourceProof = versionedStorageProof(storedControls)
      if (typeof sourceProof !== 'number') return undefined
      const fallback = await readSessionPolicyCut(agent.id, signal, true)
      if (fallback?.proofCurrent === undefined) return undefined
      const proofCurrent = () => {
        try { return current() && versionedStorageProof(storedControls) === sourceProof && fallback.proofCurrent?.() === true } catch { return false }
      }
      if (!proofCurrent()) return undefined
      const { policy } = fallback
      if (session instanceof NativeSession && session.header.origin !== 'subagent') stepWorkspaceHints.set(agent, { session: new WeakRef(session), workspaceId: policy.controlWorkspaceId })
      return { ...fallback, proofCurrent }
    }
    const decisionTool = 'workflows_decision'
    const collaborationForAgent = async (agent: Agent | undefined, signal?: AbortSignal): Promise<boolean> => {
      if (liveScope(agent) === undefined || agent === undefined) return false
      const policy = await readSessionPolicy(agent.id, signal)
      return liveScope(agent) !== undefined && fullCollaboration(policy)
    }
    const modelCollaborationForAgent = async (agent: Agent | undefined, signal?: AbortSignal): Promise<boolean> => {
      if (agent === undefined || liveScope(agent) !== agent) return false
      const cut = await readSessionPolicyCut(agent.id, signal)
      return liveScope(agent) === agent && cut?.policy.collaborationEnabled === true && mayUseInstruments(agent, cut.ownerSessionId)
    }
    // Alpha.3 captures the root registry synchronously, before agent/pre-step.
    // Publish verified per-Agent visibility on lifecycle and durable policy edges;
    // a cached admission is never authority for an actual plugin effect.
    const collaborationTools = new AgentToolRegistry()
    const toolNames = new Set<string>()
    const toolOwner = new WeakMap<Agent, string>()
    const skillScopes = new WeakMap<Agent, string>()
    const editScopes = new Map<Agent, EditScope>()
    let editGeneration = 0, lastProviderChange = 0
    if (options.onWorkflows) {
      // Recheck the winner after any catalog refresh. A routine pin release
      // at idle alone shouldn't hide the editor in the next frozen ToolStep.
      // Count any reentrant notification as a real provider change.
      const released = new WeakSet<object>()
      disposers.push(ctx.on('skills/change', () => {
        editGeneration++
        const release = options.workflowManager?.idleInvalidation
        if (release && !released.has(release)) released.add(release)
        else lastProviderChange = editGeneration
      }))
    }
    const editScope = (agent: Agent) => {
      const entry = editScopes.get(agent)
      if (!entry) return
      try {
        const row = ctx.workspaceRegistry.resolveBySession(agent.id)
        if (entry.current() && row?.id === entry.workspace && workspaceRoot(ctx, row) === entry.root) return entry
      } catch { /* Lost workspace registration is not an authoring grant. */ }
      editScopes.delete(agent)
    }
    const refreshEditScope = (agent: Agent, cut: Awaited<ReturnType<typeof readSessionPolicyCut>>) => {
      if (options.onWorkflows && cut?.policy.skillsEnabled && cut.ownerSessionId === agent.id && agent.session.header.origin !== 'subagent') {
        const previous = editScope(agent), workspace = cut.policy.controlWorkspaceId, author = !!cut.authoringSession
        if (previous?.workspace === workspace && previous.author === author) return
        const row = ctx.workspaceRegistry.resolveBySession(agent.id)
        if (row?.id === workspace) {
          const entry = new EditScope(agent, workspace, workspaceRoot(ctx, row), author, sessionStillRegistered(agent, agent.session))
          editScopes.set(agent, entry)
          return entry
        }
      }
      editScopes.delete(agent)
    }
    // Registry invalidations include unrelated agents. Only re-check an
    // existing read, never activate by probing the catalog or a name.
    const checkReader = async (entry: EditScope, signal: AbortSignal) => {
      const { agent, loaded } = entry, generation = editGeneration
      if (loaded === undefined || generation === loaded) return
      const directory = ctx.get('workingDirectory')
      if (directory) {
        const remote = directory.host(agent.session)
        const location = remote ? { cwd: remote.cwd, host: remote.id } : { cwd: await directory.ensure(agent, signal) }
        const def = await ctx.skills.get(AUTHORING, { scope: agent, ...location, signal })
        if (def && options.workflowManager?.originOf(def)?.source === authoringOrigin && entry.loaded === loaded && generation === editGeneration) {
          entry.loaded = generation
          return
        }
      }
      if (entry.loaded === loaded) entry.loaded = undefined
    }
    const persistentScopes = new WeakSet<Agent>()
    type ToolSurface = { readonly workspace?: string; readonly key: string; readonly names: readonly string[]; readonly standard: boolean }
    const noTools: ToolSurface = { key: 'off', names: [], standard: false }
    const surfaces = new WeakMap<Agent, ToolSurface>()
    const assignedDelivery = new WeakSet<Agent>()
    let delivery: DeliveryService | undefined
    const surfaceFor = (agent: Agent, policy?: EffectivePolicy): ToolSurface => {
      if (!policy?.collaborationEnabled || policy.decisionOnly && agent.session.header.origin === 'subagent') return noTools
      const names = selectedTools(policy, agent.session.header.origin !== 'subagent')
      const owner = toolOwner.get(agent)
      if (owner && (owner === agent.id || assignedDelivery.has(agent)) && names.includes('workflows_record') && !teamState(agent.id, owner)) {
        names.push(...delivery?.names(agent, owner, policy.controlWorkspaceId) ?? [])
      }
      const standard = !policy.decisionOnly && Object.values(policy.tools).every(value => value === true)
      return { workspace: policy.controlWorkspaceId, key: JSON.stringify([policy.controlWorkspaceId, policy.decisionOnly, policy.windows.injectT, names]), names, standard }
    }
    const requireTool = async (agent: Agent | undefined, name: string, signal: AbortSignal) => {
      if (!agent || liveScope(agent) !== agent) deny('collaboration is unavailable for this session')
      const cut = await readSessionPolicyCut(agent.id, signal)
      if (!cut || liveScope(agent) !== agent || !surfaceFor(agent, cut.policy).names.includes(name)) deny('collaboration is unavailable for this session')
      if (name === 'workflows_team') {
        const role = teamRole(agent.id, cut.ownerSessionId)
        if (role !== 'lead' && role !== 'direct') deny('Team delivery is unavailable for this session')
      } else if (!mayUseInstruments(agent, cut.ownerSessionId)) deny('collaboration is unavailable for this session')
      return cut.policy.tools
    }
    const hasVerifiedToolScope = (scope: object): boolean => {
      const agent = liveScope(scope)
      const workspace = agent === undefined ? undefined : surfaces.get(agent)?.workspace
      const owner = agent === undefined ? undefined : toolOwner.get(agent)
      try { return agent !== undefined && owner !== undefined && workspace !== undefined && ctx.workspaceRegistry.get(WorkspaceId(workspace)) !== undefined && mayUseInstruments(agent, owner) }
      catch { return false }
    }
    disposers.push(ctx.tools.include({
      get: (name, scope) => scope === undefined || hasVerifiedToolScope(scope) ? collaborationTools.get(name, scope) : undefined,
      getAll: scope => scope === undefined || hasVerifiedToolScope(scope) ? collaborationTools.getAll(scope) : [],
    }))
    const refreshTokens = new WeakMap<Agent, object>()
    let toolPolicyRevision: number | undefined
    let toolPolicyEpoch = 0
    const applyToolVisibility = (agent: Agent, surface: ToolSurface) => {
      surfaces.set(agent, surface)
      collaborationTools.set(agent, surface.names.filter(name => toolNames.has(name)))
    }
    const refreshToolVisibility = async (agent: Agent, signal?: AbortSignal, read?: typeof readPreStepPolicy, boundary = true): Promise<boolean> => {
      const epoch = toolPolicyEpoch, token = {}
      refreshTokens.set(agent, token)
      if (liveScope(agent) === undefined) return false
      const cut = read === undefined ? await readSessionPolicyCut(agent.id, signal) : await read(agent, signal)
      if (fullCollaboration(cut?.policy) && cut.policy.tools.record === true && delivery) {
        await delivery.ready()
        if (boundary && cut.ownerSessionId === agent.id && !teamState(agent.id, agent.id)) {
          try { await delivery.synchronize(agentCaller(ctx, agent), cut.policy.controlWorkspaceId, signal ?? lifetime.signal) }
          catch { /* A failed cut never adds an inbox grant. Retry at the next working boundary. */ }
        }
      }
      const assigned = cut && cut.ownerSessionId !== agent.id && fullCollaboration(cut.policy) && cut.policy.tools.record === true
        && delivery?.names(agent, cut.ownerSessionId, cut.policy.controlWorkspaceId).length
        && await runtime?.deliveryAssigned?.(agent.id, cut.ownerSessionId, signal).catch(() => false)
      if (toolPolicyEpoch !== epoch || refreshTokens.get(agent) !== token || liveScope(agent) === undefined || signal?.aborted) return false
      if (cut === undefined) toolOwner.delete(agent); else toolOwner.set(agent, cut.ownerSessionId)
      if (assigned) assignedDelivery.add(agent); else assignedDelivery.delete(agent)
      if (cut?.policy.skillsEnabled && !cut.authoringSession) skillScopes.set(agent, cut.policy.controlWorkspaceId)
      else skillScopes.delete(agent)
      const editor = refreshEditScope(agent, cut)
      if (editor && !editor.author) {
        try { await editor.restore(workflows) } catch { /* No unverified recovery grant. */ }
        if (toolPolicyEpoch !== epoch || refreshTokens.get(agent) !== token || editScope(agent) !== editor || signal?.aborted) return false
      } else {
        const entry = editScopes.get(agent)
        if (entry?.loaded !== undefined && entry.loaded !== editGeneration) {
          // A changed registry suspends advertising until this live reader's next verified step.
          try { await checkReader(entry, signal ?? lifetime.signal) } catch { /* Keep a stale proof suspended. */ }
          if (toolPolicyEpoch !== epoch || refreshTokens.get(agent) !== token || editScope(agent) !== entry || signal?.aborted) return false
        }
      }
      if (cut?.policy.persistentUse.allowed) persistentScopes.add(agent)
      else persistentScopes.delete(agent)
      refreshLoaderAccess(ctx, agent)
      const surface = surfaceFor(agent, cut?.policy)
      applyToolVisibility(agent, surface)
      return surface !== noTools && cut !== undefined && mayUseInstruments(agent, cut.ownerSessionId)
    }
    // The owner materializes the grant at its own session cut. An already
    // assigned child must read that new grant, not the previous declaration.
    const refreshDeliveryScopes = async (agents: readonly Agent[]) => {
      const child = (agent: Agent) => agent.session.header.origin === 'subagent'
      const refresh = (agent: Agent) => refreshToolVisibility(agent, lifetime.signal)
      await Promise.all(agents.filter(agent => !child(agent)).map(refresh))
      await Promise.all(agents.filter(child).map(refresh))
    }
    withdrawToolPolicy = () => {
      toolPolicyEpoch += 1
      toolPolicyRevision = undefined
      for (const agent of ctx.agents.list()) { editScopes.delete(agent); skillScopes.delete(agent); persistentScopes.delete(agent); applyToolVisibility(agent, noTools) }
    }
    publishToolPolicy = async policy => {
      if (closing || (toolPolicyRevision !== undefined && policy.revision <= toolPolicyRevision)) return
      toolPolicyRevision = policy.revision
      toolPolicyEpoch += 1
      const agents = ctx.agents.list()
      // Withdraw immediately on the durable commit callback, before any of the
      // asynchronous workspace reads below can yield. Different workspaces keep
      // their independent permission; an unverified binding never grants one.
      for (const agent of agents) {
        const edit = editScopes.get(agent)
        if (edit && !resolvePolicy(policy, edit.workspace, true).skillsEnabled) editScopes.delete(agent)
        const workspace = skillScopes.get(agent)
        if (workspace && !resolvePolicy(policy, workspace, true).skillsEnabled) skillScopes.delete(agent)
        if (!workspace || skillUseBlock(policy, workspace)) persistentScopes.delete(agent)
        const current = surfaces.get(agent)
        if (!current?.workspace || current.key !== surfaceFor(agent, resolvePolicy(policy, current.workspace, true)).key) {
          applyToolVisibility(agent, noTools)
        }
      }
      if (options.workflowManager && (hasDisabledSkills(policy) || hasDisabledSkillUses(policy))) {
        try { await revokeSelections(policy) }
        catch { ctx.logger('workflows-role').warn('Could not confirm revocation of persisted Skill selections.') }
      }
      // Policy publication already owns the permission FIFO. Commit receiver cuts
      // at creation or the next working step, never re-enter that FIFO here.
      await Promise.all(agents.map(agent => refreshToolVisibility(agent, undefined, undefined, false)))
    }
    const registerCollaborationTool = (definition: ToolDefinition) => {
      const unregister = collaborationTools.register(definition)
      toolNames.add(definition.name)
      return () => { unregister(); toolNames.delete(definition.name) }
    }
    const snapshotProofs = new WeakMap<UserMessage, { readonly agent: Agent; readonly session: Session; readonly generation: number; readonly size: number; readonly visible: boolean }>()
    // At most one line per fixed problem class in 30 seconds per mount. No timer,
    // per-session counters, retained identities or caller-provided error text.
    const consumptionLog = new Map<string, number>()
    let cachedConsumptions = 0, degradedCacheHits = 0
    const emptyConsumptionActivity = () => ({ cacheHits: 0, readAttempts: 0, projectionBuilds: 0, timeouts: 0, candidates: 0, nativeAppends: 0 })
    let consumptionActivity = emptyConsumptionActivity(), activityDeadline: number | undefined
    const recordConsumption = (...keys: (keyof typeof consumptionActivity)[]): void => {
      if (closing) return
      const now = performance.now()
      if (activityDeadline === undefined) activityDeadline = now + 30_000
      else if (now >= activityDeadline) {
        const previous = consumptionActivity
        consumptionActivity = emptyConsumptionActivity(); activityDeadline = now + 30_000
        // Log only a closed interval, on the next actual activity, never from a timer.
        try { ctx.logger('workflows-controls').info('instrument consumption activity: %s', JSON.stringify(previous)) }
        catch { /* Diagnostics cannot affect admission or native messages. */ }
      }
      for (const key of keys) consumptionActivity[key] = Math.min(1_000_000, consumptionActivity[key] + 1)
    }
    // In-memory mechanical distributions only. Native downstream time and delayed
    // synchronous visibility/iterator checks are separate, so neither extends the
    // plugin pre-step sample or gets confused with provider latency.
    const timingBucket = () => ({ samples: 0, totalMs: 0, maxMs: 0, over250Ms: 0, over1000Ms: 0 })
    const emptyStepTiming = () => ({ plugin: timingBucket(), nativeExcluded: timingBucket(), readAuthorization: timingBucket(),
      runtime: timingBucket(), publication: timingBucket(), visibility: timingBucket(), handoff: timingBucket(),
      deliveryQueue: timingBucket(), deliveryPrepare: timingBucket(), deliveryThreadBusy: timingBucket(),
      deliveryRetry: timingBucket(), deliveryWitness: timingBucket() })
    let stepTiming = emptyStepTiming(), stepTimingDeadline: number | undefined
    const recordStepTiming = (kind: keyof typeof stepTiming, elapsedMs: number): void => {
      if (closing || !Number.isFinite(elapsedMs) || elapsedMs < 0) return
      const now = performance.now()
      if (stepTimingDeadline === undefined) stepTimingDeadline = now + 30_000
      else if (now >= stepTimingDeadline) {
        const previous = stepTiming
        stepTiming = emptyStepTiming(); stepTimingDeadline = now + 30_000
        try { ctx.logger('workflows-controls').info('instrument step timing: %s', JSON.stringify(previous)) }
        catch { /* Program diagnostics never affect model input. */ }
      }
      const bucket = stepTiming[kind]
      if (bucket.samples >= 1_000_000) return
      const sample = Math.min(60_000, Math.round(elapsedMs))
      bucket.samples++; bucket.totalMs += sample; bucket.maxMs = Math.max(bucket.maxMs, sample)
      if (elapsedMs >= 250) bucket.over250Ms++
      if (elapsedMs >= 1000) bucket.over1000Ms++
    }
    const ports: HostPorts = {
      controlsStorage, instrumentStorage, windowStorage, resourceStorage, ...identity, readSessionPolicy, teamState, teamRole,
      deliveryDirectory: (owner, signal) => deliveryDirectory(ctx, owner, signal),
      deliveryOrdinary: (owner, signal, createdAt) => deliveryOrdinary(ctx, owner, signal, createdAt),
      deliveryModeEpoch(owner) {
        const session = ctx.agents.get(SessionId(owner))?.session
        return session ? teamModeEpoch.get(session) ?? 0 : 0
      },
      async readPreparedOwnerCut(agent, signal) {
        const cut = await checkPreparedOwnerCut(agent, signal)
        return cut == null ? cut : cut.proofCurrent() ? cut.view : null
      },
      captureWindowStorage: () => windowOpened === undefined ? { opening: openWindows() } : { opened: windowOpened },
      captureResourceStorage: () => resourceOpened === undefined ? { opening: openResources() } : { opened: resourceOpened },
      prepareConsumptionStorage(source) {
        if (source === 'records') return proveInstruments === undefined ? openInstruments() : undefined
        if (source === 'windows') return windowOpened === undefined ? openWindows() : undefined
        return resourceOpened === undefined ? openResources() : undefined
      },
      consumptionStorageProof: (instance, coordinator, workspace, decisionOnly) => {
        if (decisionOnly) return [proveInstruments?.(instance)]
        // Grants change authority to write configuration, not effective workspace
        // policy or any fact in the automatic body. Still fence pending/unknown health.
        const grantHealth = versionedStorageProof(grants)
        return [proveInstruments?.(instance), proveWindows?.(instance), typeof grantHealth === 'number' ? 0 : grantHealth,
          ...(coordinator ? [workspace === undefined ? proveResources?.() : resourceConsumptionProof(resourceOpened, workspace, instance)] : [])]
      },
      capabilities: freeze({ ...HOST_CAPABILITIES,
        get nativeInitialChildCwd(): HostCapabilities['nativeInitialChildCwd'] { return hasNativeInitialChildCwd(ctx) ? 'supported' : 'unsupported' },
        get allNativeWakeAdmission(): HostCapabilities['allNativeWakeAdmission'] { return nativeSubagentLister(ctx) === undefined ? 'unsupported' : 'supported' } }),
      makeSnapshotMessage, notificationObserverReady,
      reportDeliveryWait: elapsed => recordStepTiming('deliveryQueue', elapsed),
      reportConsumptionActivity: recordConsumption,
      reportConsumptionTiming(sample) {
        if (closing) return
        if (sample.mode === 'prepared-cache') {
          recordConsumption('cacheHits')
          cachedConsumptions = Math.min(1_000_000, cachedConsumptions + 1)
          if (sample.outcome === 'degraded') degradedCacheHits = Math.min(1_000_000, degradedCacheHits + 1)
          return
        }
        if (sample.outcome === 'timeout') recordConsumption('readAttempts', 'timeouts')
        else recordConsumption('readAttempts')
        if (sample.outcome === 'cancelled' || sample.outcome === 'superseded' || (sample.outcome === 'current' && sample.elapsedMs < 250)) return
        const key = sample.outcome === 'current' ? 'slow' : sample.outcome + '/' + sample.stage
        const now = performance.now()
        if (now < (consumptionLog.get(key) ?? -Infinity)) return
        consumptionLog.set(key, now + 30_000)
        const metrics = { ...sample, cachedConsumptions, degradedCacheHits }
        cachedConsumptions = degradedCacheHits = 0
        ctx.logger('workflows-controls').warn('instrument consumption timing: %s', JSON.stringify(metrics))
      },
      snapshotVisible(caller, actualAgent, message) {
        try {
          const actual = agentCaller(ctx, actualAgent)
          if (closing || caller.kind !== actual.kind || caller.principalId !== actual.principalId || caller.sessionId !== actual.sessionId
            || message.source.kind !== 'workflows-controls' || message.source.form !== 'snapshot') return false
          const session = actualAgent.session
          // SDK SessionSurface generations advance on replacements and content projections,
          // but a pure append cannot remove or rewrite an already visible frozen message.
          const surface = session instanceof NativeSession && immutableSnapshots.has(message) ? session.surface : undefined
          const generation = surface?.contentGeneration, size = surface?.nodes.length
          const proof = surface === undefined ? undefined : snapshotProofs.get(message)
          if (proof?.agent === actualAgent && proof.session === session && proof.generation === generation
            && (proof.visible || proof.size === size)) return proof.visible
          const began = performance.now()
          const expected = snapshotContent({ source: message.source, content: message.content })
          const visible = session.deriveMessages().some(candidate => candidate.role === 'user' && candidate.id === message.id
            && snapshotContent({ source: candidate.source, content: candidate.content }) === expected)
          recordStepTiming('visibility', performance.now() - began)
          if (generation !== undefined && size !== undefined) snapshotProofs.set(message, { agent: actualAgent, session, generation, size, visible })
          return visible
        } catch { return false }
      },
      async notifyOwner(input, signal) {
        const control = AbortSignal.any([signal, lifetime.signal]); control.throwIfAborted()
        if (closing) return { status: 'unavailable', messageId: null }
        const raw = record(input, 'owner notification', ['notificationId', 'ownerSessionId', 'instrumentInstanceId', 'businessRevision', 'authorPrincipalId'])
        const notice: OwnerNotificationInput = freeze({ notificationId: id(raw.notificationId, 'notificationId'), ownerSessionId: id(raw.ownerSessionId, 'ownerSessionId'), instrumentInstanceId: id(raw.instrumentInstanceId, 'instrumentInstanceId'), businessRevision: revision(raw.businessRevision, 'businessRevision'), authorPrincipalId: id(raw.authorPrincipalId, 'authorPrincipalId') })
        const owner = ctx.agents.get(SessionId(notice.ownerSessionId))
        if (!owner) return { status: 'offline', messageId: null }
        const surface = surfaceFor(owner, await readSessionPolicy(owner.id, control))
        if (liveScope(owner) !== owner || owner.session.header.id !== owner.id || owner.session.header.origin === 'subagent' || typeof owner.steer !== 'function'
          || !(surface.names.includes('workflows_record') || surface.names.includes(decisionTool) && notice.notificationId.startsWith('decision:'))) {
          return { status: 'unavailable', messageId: null }
        }
        const summary = notice.notificationId.startsWith('decision:') ? 'A user decision changed. Review the current answer.'
          : ('Collaboration instruments updated at revision ' + notice.businessRevision + '. Review the saved snapshot; no task outcome is inferred.').slice(0, 120)
        const message = createUserMessage({ content: [{ type: 'text', text: summary }], source: { kind: 'workflows-controls-notification', form: 'notice', summary, ...notice } })
        noticeAttempts.set(message.id, { input: notice, actualAgent: owner, message })
        try { control.throwIfAborted(); owner.steer(message) }
        catch (error) { noticeAttempts.delete(message.id); control.throwIfAborted(); return { status: 'unavailable', messageId: null } }
        // Native steering acceptance is not durable delivery or business completion.
        return { status: 'accepted', messageId: message.id }
      },
      gitRunnerForSession(sessionId, signal) { return createAuthorizedGitRunner(ctx, sessionId, AbortSignal.any([signal, lifetime.signal])) },
      async authorizeInitialChildCwd(exec, cwd) {
        lifetime.signal.throwIfAborted(); exec.signal.throwIfAborted()
        const caller = agentCaller(ctx, exec.agent)
        await identity.authorizeCaller(caller, caller.sessionId!)
        if (typeof cwd !== 'string' || cwd.length === 0 || cwd.length > 16384 || cwd.includes('\0') || !isAbsolute(cwd) || normalize(cwd) !== cwd) throw new ControlsError('invalid-input', 'cwd must be a bounded normalized absolute path')
        if (!hasNativeInitialChildCwd(ctx)) throw new ResourceError('unsupported', 'nativeInitialChildCwd unsupported; no child was requested')
        const verify = await authorizeInitialChildCwd(ctx, exec.agent!, cwd, AbortSignal.any([exec.signal, lifetime.signal]))
        if (!hasNativeInitialChildCwd(ctx)) throw new ResourceError('unsupported', 'nativeInitialChildCwd unsupported; no child was requested')
        verify()
        // This is a fresh technical read, not a reusable authorization token.
        // Creation repeats the full scope check at its own native effect boundary.
      },
      async createContinuable(exec, request) {
        lifetime.signal.throwIfAborted(); exec.signal.throwIfAborted()
        const caller = agentCaller(ctx, exec.agent)
        await identity.authorizeCaller(caller, caller.sessionId!)
        const raw = record(parseHostJson(request), 'continuable child request', ['provider', 'label', 'prompt', 'childId', 'cwd'])
        if (raw.provider !== 'spawn' && raw.provider !== 'fork') throw new ControlsError('invalid-input', 'spawn/fork provider required')
        const bounded = (value: unknown, where: string, max: number) => {
          if (typeof value !== 'string' || value.length === 0 || value.length > max || value.includes('\0')) throw new ControlsError('invalid-input', where + ' must be bounded non-empty text')
          return value
        }
        const childId = SessionId(id(raw.childId, 'childId')), label = bounded(raw.label, 'label', 256), prompt = bounded(raw.prompt, 'prompt', 262144)
        const cwd = raw.cwd === undefined ? undefined : bounded(raw.cwd, 'cwd', 16384)
        if (cwd !== undefined && (!isAbsolute(cwd) || normalize(cwd) !== cwd)) throw new ControlsError('invalid-input', 'cwd must be a normalized absolute path')
        const native = ctx.get('subagents') as (Context['subagents'] & NativeActivationFacade) | undefined
        if (!native || typeof native.startActivation !== 'function') throw new ResourceError('unsupported', 'native continuable creation is unavailable; no child was requested')
        // No replacement provider is loaded: an explicit cwd requires the native
        // activation contract, and an unsupported host creates no child at all.
        if (cwd !== undefined && !hasNativeInitialChildCwd(ctx)) throw new ResourceError('unsupported', 'nativeInitialChildCwd unsupported; no child was requested')
        const control = AbortSignal.any([exec.signal, lifetime.signal])
        const verifyCwd = cwd === undefined ? undefined : await authorizeInitialChildCwd(ctx, exec.agent!, cwd, control)
        await requireTool(exec.agent, 'workflows_delegate', control)
        const maxDepth = native.resolveMaxDepth()
        lifetime.signal.throwIfAborted(); exec.signal.throwIfAborted(); agentCaller(ctx, exec.agent)
        verifyCwd?.()
        if (cwd !== undefined && !hasNativeInitialChildCwd(ctx)) throw new ResourceError('unsupported', 'nativeInitialChildCwd unsupported; no child was requested')
        // Public manager owns provider capability/depth checks, permissions, lineage,
        // factory headers and durable descriptors. Never mutate parent/child metadata.
        // Upstream keeps the reserved identity and resolves the task directory
        // before the child exists. RC3 reads top-level task fields; RC1 reads request.
        // Parent delivery is the model-facing completion notice this plugin's receipt
        // already implies; the returned handle stays with the upstream manager, which
        // settles the child and releases its slot without further action here.
        const task: NativeActivationTask = { parent: exec.agent!, prompt: [{ type: 'text', text: prompt }],
          ...(maxDepth === undefined ? {} : { maxDepth }), ...(cwd === undefined ? {} : { cwd }) }
        const spec: NativeActivationSpec = { ...task, request: task, provider: raw.provider, label, childId,
          signal: exec.signal, delivery: 'parent' }
        const activation = await native.startActivation(spec)
        // The result promise rejects on capture failure; nobody here awaits it, and an
        // unhandled rejection would surface in the host process. The parent notice and
        // this plugin's lifecycle observation carry the outcome instead.
        const result = activation.result
        if (result !== null && typeof result === 'object' && typeof (result as Promise<unknown>).catch === 'function') (result as Promise<unknown>).catch(() => undefined)
        // The local-child overload with a reserved childId guarantees the message id.
        return { childId: String(activation.childId), messageId: String(activation.messageId ?? '') }
      },
      installNativeGuard(guard) { const remove = ctx.tools.guard(guard); disposers.push(remove); return remove },
      installManagedGuard(guard) { const remove = ctx.tools.guard(guard); disposers.push(remove); return remove },
      async flushSession(rawSessionId, signal) {
        const sessionId = SessionId(id(rawSessionId, 'sessionId')), control = AbortSignal.any([signal, lifetime.signal])
        control.throwIfAborted()
        const actual = ctx.agents.get(sessionId), sessions = ctx.get('sessions')
        // A cold child is not resumed merely to prove a binding. No peer/actual
        // session means no program checkpoint receipt, not successful durability.
        if (!actual || actual.id !== sessionId || actual.session.header.id !== sessionId || !sessions) return false
        const persisted = await sessions.flush(actual.session)
        control.throwIfAborted(); return persisted === true
      },
      liveAgent(sessionId) { return ctx.agents.get(SessionId(id(sessionId, 'sessionId'))) },
      liveAgents() { return ctx.agents.list() },
      async nativeActivity(sessionId) {
        const activity = await readNativeActivity(sessionId)
        // Complete only when the native catalog traversal succeeded without diagnostics.
        return { known: activity.known, reason: activity.reason, liveAgents: activity.reason === NATIVE_POLICY_UNAVAILABLE ? [] : ctx.agents.list() }
      },
      nativeSubagentActivity(sessionId, signal) { return readNativeActivity(sessionId, signal) },
      nativeSubagentProgressActivity(owner, workspace, signal) { return nativeCounter.readProgress(owner, workspace, signal) },
      nativeSubagentDrift(sessionId) { return nativeCounter.driftFacts(sessionId) },
      nativeSubagentStops(sessionId) { return nativeCounter.stops(sessionId) },
      nativeSubagentCountRevision(sessionId) { return nativeCounter.revision(sessionId) },
      nativeSubagentCountState(sessionId, live) { return nativeCounter.state(sessionId, live) },
      async readDeliverySource(instance, source, signal) {
        const owner = SessionId(instance.ownerSessionId), agent = ctx.agents.get(owner)
        const row = ctx.workspaceRegistry.get(WorkspaceId(instance.controlWorkspaceId))
        const fs = ctx.get('fs'), policy = ctx.get('sandboxPolicy')
        const current = await provePolicyWorkspace(instance.controlWorkspaceId, signal)
        if (!agent || !row || !fs || !policy || !current?.()) throw new ControlsError('access-denied', 'delivery workspace unavailable')
        const session = agent.session, root = workspaceRoot(ctx, row)
        const permission = policy.resolve({ session })
        if (!['workspace-write', 'read-only', 'danger-full-access'].includes(permission.mode)) throw new ControlsError('access-denied', 'unknown file policy')
        // Never interpret a locator, a child cwd, or remote host paths as local authority.
        const base = await fs.resolve(root, { signal })
        let path = root
        for (const segment of source.split('/')) {
          path = join(path, segment)
          const entry = await fs.lstat(path, {}, signal)
          if (entry?.type !== (path === join(root, source) ? 'file' : 'directory')) throw new ControlsError('access-denied', 'delivery path unavailable')
        }
        const target = await fs.resolve(path, { signal }), before = await fs.stat(target, signal)
        if (fs.processPath(base) !== root || !fs.contains(base, target) || fs.processPath(target) !== path
            || fs.processPathFromHostPath(path) !== path || before?.type !== 'file' || (before.size ?? 0) > MAX_SOURCE_BYTES
            || permission.mode === 'workspace-write' && !fs.contains(await fs.resolve(permission.workspaceRoot, { signal }), target))
          throw new ControlsError('access-denied', 'delivery source must be a regular local workspace file')
        const bytes = await fs.readBytes(target, signal, MAX_SOURCE_BYTES)
        const after = await fs.stat(await fs.resolve(path, { signal }), signal)
        const latest = ctx.get('sandboxPolicy')?.resolve({ session })
        if (!current() || ctx.agents.get(owner) !== agent || agent.session !== session || latest?.mode !== permission.mode
            || latest.workspaceRoot !== permission.workspaceRoot || before.version !== after?.version || !ctx.get('fs'))
          throw new ControlsError('revision-conflict', 'delivery authority or source changed during read')
        return { root, text: new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
      },
      async openRuntimeStorage(parse) { return ports.openUnitStorage('runtime_bindings', parse) },
      async openUnitStorage<T extends { readonly revision: number }>(suffix: string, parse: (value: unknown) => T) {
        if (closing) throw new ControlsError('access-denied', 'host is disposing')
        if (!/^[a-z][a-z0-9_]{0,63}$/u.test(suffix)) throw new ControlsError('invalid-input', 'module storage suffix must be a bounded domain identifier')
        let binding = unitHandles.get(suffix)
        if (binding && binding.parse !== parse) throw new ControlsError('invalid-state', 'unit suffix is already bound to a different parser identity')
        if (!binding) { binding = { parse }; unitHandles.set(suffix, binding) }
        // The exact parser identity determines T. All callers share the same
        // opening or accepted handle, including its write uncertainty latch.
        if (binding.opening) return await binding.opening as VersionedStorage<T>
        const unit = binding
        const opening = track(() => Promise.resolve().then(async () => createDomainVersionedStorage(await open(suffix, parse, () => {
          if (unitHandles.get(suffix) === unit && unit.opening === opening) delete unit.opening
        }), 'state', parse)))
        unit.opening = opening
        return await opening
      },
      async readPolicyGrants() { const raw = await grants.read(); return raw === undefined ? parsePolicyGrants({ schemaVersion: 1, revision: 0, grants: [] }) : parsePolicyGrants(raw) },
      resourceLifecycle: {
        async closeEntrypoints() { return { closed: false, nativeColdResumeClosed: false } },
        async verifyInitialBinding() { return false },
      },
    }
    runtime = await options.createRuntime(ports)
    const active = runtime
    const compute = new ComputePool()
    disposers.push(() => compute.dispose())
    delivery = createDeliveryService(ctx, active, deliveryTable, inboxConfig, async owner => {
      // A committed revocation invalidates the old registry before the next await.
      const agents = ctx.agents.list().filter(agent => owner === undefined || agent.id === owner || toolOwner.get(agent) === owner)
      for (const agent of agents) applyToolVisibility(agent, noTools)
      await refreshDeliveryScopes(agents)
      options.onPolicyChanged?.()
    }, compute)
    active.setDelegateRegistered?.(options.delegate === true && active.delegate !== undefined)
    const supervisionLedger = new SupervisionLedger()
    let ledgerActive = false
    const ownerBySession = new Map<string, string>()
    const ownerOf = async (sessionId: string): Promise<string | undefined> => {
      const cached = ownerBySession.get(sessionId)
      if (cached !== undefined) return cached
      let cursor = sessionId
      const seen = new Set<string>()
      for (let depth = 0; depth < 32; depth += 1) {
        if (seen.has(cursor)) return undefined
        seen.add(cursor)
        let identity
        try { identity = await ports.authority.resolveSession(cursor) } catch { return undefined }
        if (identity === undefined) return undefined
        if (identity.kind === 'owner') {
          for (const id of seen) ownerBySession.set(id, cursor)
          return cursor
        }
        cursor = identity.parentSessionId
      }
      return undefined
    }
    let syncAuditTool: (snapshot: SupervisionConfigSnapshot) => void = () => {}
    const assembledAdmission = new WeakMap<Agent, { readonly signal: AbortSignal; readonly surface: ToolSurface; readonly pointer: boolean }>()
    const pointerAdmission = new WeakMap<Agent, AbortSignal>()
    const onPolicyChanged = () => options.onPolicyChanged?.()
    // Running is a lifetime observation only. A child waiting for its first
    // lookup or denied an unavailable root still prevents a family-wide switch.
    const runningMember = (candidate: Agent, owner: string, sessionId?: string) => {
      if (candidate.status !== 'running') return false
      if (candidate.id === owner || candidate.id === sessionId) return true
      try { if (nativeRoot(candidate)?.id === owner) return true }
      catch { /* A disposed ancestor can leave only the native Session headers. */ }
      let cursor: Agent | undefined = candidate
      for (let depth = 0; depth < 32 && cursor?.session.header.origin === 'subagent'; depth++) {
        const parent: string | undefined = cursor.session.header.parentSession
        if (!parent) return false
        if (parent === owner) return true
        cursor = ctx.agents.get(SessionId(parent))
      }
      return false
    }
    const runningFamily = (owner: string) => ctx.agents.list().filter(agent => runningMember(agent, owner)).map(agent => agent.id)
    const workflowScope = async (sessionId: string, signal: AbortSignal, provider: boolean): Promise<WorkflowScope | undefined> => {
      const cut = await readSessionPolicyCut(sessionId, signal, true)
      if (!cut || provider && !cut.policy.skillsEnabled || !cut.proofCurrent?.()) return undefined
      const workspaceId = cut.policy.controlWorkspaceId, owner = cut.ownerSessionId
      const workspace = ctx.workspaceRegistry.get(WorkspaceId(workspaceId))
      if (!workspace || !isAbsolute(workspaceRoot(ctx, workspace))) return undefined
      const agent = ctx.agents.get(SessionId(sessionId))
      const running = ctx.agents.list().some(candidate => runningMember(candidate, owner, sessionId))
        || Boolean(nativeCounter.state(owner).runningSessionIds?.length)
      const primary = workspaceRoot(ctx, workspace)
      const pinned = running && provider && !cut.authoringSession ? options.workflowManager?.pinnedRoot(owner, workspaceId) : undefined
      // Reordering directories must not split an active family. This is only a
      // proof for an already loaded snapshot, never a secondary discovery root.
      if (pinned && pinned !== primary) {
        const environments = ctx.workspaceRegistry.environments
        const retained = () => environments.get(workspace.defaultEnvironmentId)?.resources
          .some(resource => resource.kind === 'dir' && resource.path === pinned)
        if (!retained() || (await waitForAbort(signal, () => environments.unavailable([{ kind: 'dir', path: pinned }]))).length
            || !cut.proofCurrent?.() || !retained() || options.workflowManager?.pinnedRoot(owner, workspaceId) !== pinned) return undefined
      }
      return { workspaceId, root: primary, sessionId: owner, running, ...(cut.authoringSession && { authoringSession: true }), ...(agent ? { agent } : {}) }
    }
    const editNotices = new EditNotices()
    const { recordPrepared } = editNotices
    const openWorkflowStorage = async () => observeCommits(
      await ports.openUnitStorage('source_bindings', parseWorkflowDocument), next => {
        editNotices.bindingsChanged(next)
        for (const entry of editScopes.values()) entry.bindingsChanged(next)
      })
    const openPublication = async (key: string, actor?: Agent) => observeCommits(
      await ports.openUnitStorage('publication_' + key.slice(0, 40), parsePublication), next => {
        editNotices.publicationChanged(next, actor)
        for (const entry of editScopes.values()) entry.publicationChanged(next, actor)
      })
    const workflows = createWorkflowHost(openWorkflowStorage, async (scope, signal) => {
      const agent = liveScope(scope)
      if (!agent) return undefined
      const resolved = await workflowScope(agent.id, signal ? AbortSignal.any([signal, lifetime.signal]) : lifetime.signal, true)
      return resolved?.agent === agent && liveScope(scope) === agent ? resolved : undefined
    }, lifetime.signal, undefined, undefined, openPublication)
    const requestAuthoring = async (request: AuthoringRequest, signal: AbortSignal): Promise<AuthoringView> => {
      if (request.action === 'status') {
        const sid = SessionId(request.sessionId)
        const workspace = ctx.workspaceRegistry.resolveBySession(sid)
        if (!workspace) return deny('session is not registered')
        const proof = await provePolicyWorkspace(workspace.id, signal)
        if (!proof?.()) return deny('session workspace unavailable')
        const active = await authoring.active(workspace, sid, ctx.agents.get(sid)?.session.header)
        signal.throwIfAborted()
        if (!proof() || ctx.workspaceRegistry.resolveBySession(sid) !== workspace) return deny('session workspace changed')
        return { revision: 0, pending: false, active }
      }
      const current = await provePolicyWorkspace(request.workspaceId, signal)
      const workspace = ctx.workspaceRegistry.get(WorkspaceId(request.workspaceId))
      if (!current || !workspace) return deny('authoring workspace unavailable')
      if (request.action === 'arm') {
        const saved = await controlsStorage.read()
        const policy = saved === undefined ? INITIAL_POLICY : memoized(saved, parseControlsDocument).policy
        if (!resolvePolicy(policy, request.workspaceId, true).skillsEnabled)
          throw new ControlsError('feature-disabled', 'enable Workflows in this workspace before arming')
      }
      return authoring.settings(workspace, request, () => !signal.aborted && current() && ctx.workspaceRegistry.get(workspace.id) === workspace)
    }
    const requestWorkflows = async (request: WorkflowRequest, signal: AbortSignal): Promise<WorkflowView> => {
      if (!options.onWorkflows) throw new ControlsError('feature-disabled', 'workflow settings unavailable')
      const { workspaceId, sessionId } = request
      const current = await provePolicyWorkspace(workspaceId, signal)
      const workspace = ctx.workspaceRegistry.get(WorkspaceId(workspaceId))
      if (!current || !workspace || !isAbsolute(workspaceRoot(ctx, workspace))) return deny('workflow workspace is unavailable')
      const scope: WorkflowScope | undefined = sessionId === undefined ? { workspaceId, root: workspaceRoot(ctx, workspace), running: false } : await workflowScope(sessionId, signal, false)
      signal.throwIfAborted()
      if (!scope || scope.workspaceId !== workspaceId || !current()) return deny('workflow session does not belong to this workspace')
      // Source preview can outlive the selected checkout, the caller, or an idle
      // session. Recheck at every write, including retries after a concurrent pin.
      const checked = createWorkflowHost(openWorkflowStorage, workflows.scope, signal, async () => {
        const latest = sessionId === undefined ? await provePolicyWorkspace(workspaceId, signal) && scope : await workflowScope(sessionId, signal, false)
        signal.throwIfAborted()
        if (!latest || latest.workspaceId !== workspaceId || latest.sessionId !== scope.sessionId || latest.authoringSession !== scope.authoringSession || !current())
          return deny('workflow scope changed before save')
        if (request.action === 'switch' && latest.running) return deny('switch requires an idle session')
      }, async () => {
        // Historical references still count, but disclose only IDs from verified navigation rows.
        const proofs = await Promise.all(ctx.workspaceRegistry.list().map(async row => ({
          row, current: await provePolicyWorkspace(row.id, signal).catch(() => undefined),
        })))
        signal.throwIfAborted()
        if (!current()) return deny('workflow workspace changed during request')
        const visible = new Map<string, ReadonlySet<string>>()
        for (const { row, current } of proofs) {
          if (current?.() && ctx.workspaceRegistry.get(row.id) === row) visible.set(row.id, new Set(row.sessionIds))
        }
        return visible
      }, openPublication)
      return options.onWorkflows(checked, scope, request, signal)
    }
    const loaderImpact = async (caller: HostCaller, signal: AbortSignal): Promise<LoaderImpact> => {
      const proofs = await Promise.all(ctx.workspaceRegistry.list().map(async row => ({
        row, current: await provePolicyWorkspace(row.id, signal).catch(() => undefined),
      })))
      const store = options.workflowManager && await useStore()
      const policy = await active.readPolicy(caller, signal)
      signal.throwIfAborted()
      const visible = new Set(proofs.filter(({ current }) => current?.()).map(({ row }) => row.id))
      if (!store) return { revision: policy.revision, cleanup: 'unknown', incomplete: true, uses: [] }
      const impact = store.impact(visible, ws => skillUseBlock(policy, ws))
      return { ...impact, revision: policy.revision, incomplete: impact.incomplete || visible.size !== proofs.length,
        cleanup: hasDisabledSkillUses(policy) ? impact.cleanup : 'none' }
    }
    const service = new MattPocockControlsService(ctx, active, ports, grants, supervisionStorage, { delivery, inboxConfig, loaderImpact, authoringSession: requestAuthoring, workflows: requestWorkflows, signal: lifetime.signal, track, onPolicyChanged, onSupervisionChanged: snapshot => syncAuditTool(snapshot) })
    disposers.push(ctx.typert.register(hostRemoteContribution()))
    // Optional enhancement failure never removes the established base namespace or tools.
    try {
      const unregister = ctx.typert.register(recommendationHostRemoteContribution())
      try { new MattPocockRecommendationSupportService(ctx, active, ports, { signal: lifetime.signal, track }) }
      catch (error) { unregister(); throw error }
      disposers.push(unregister)
    } catch { /* Unsupported optional namespace is observable as unavailable; base remains usable. */ }
    // Model tools always address the actual caller's session, never a supplied principal.
    const model = createModelTools(active)
    // Readable input diagnostics produced from the tool's own parser (not a backend exception).
    class RequestError extends ControlsError { constructor(message: string) { super('invalid-input', previewText(message, 768).text) } }
    const boundedError = (error: unknown): Error => error instanceof RequestError || error instanceof RecordRequestError ? error : modelAdapterError(error)
    if (active.teamAction) {
      const teamTool = defineTool({ name: 'workflows_team',
        description: 'Team delivery only. Lead: link {workflowId,localTicketId,generation,taskId,taskRevision}; unlink {taskId,generation,taskRevision,linkId}. Current direct owner: status {taskId}; report {taskId,linkId,generation,taskRevision,modeToken,expectedReportRevision,report} using modeToken and reportRevision from fresh status. Report is {state:progress,summary}, {state:waiting,condition,notifier,resume}, or {state:candidate,evidence}; strings max 256. This does not complete a task or notify anyone.',
        parameters: { request: { type: 'json', required: true } },
        output: { schema: { type: 'json' }, render: (_, value) => [{ type: 'text', text: JSON.stringify(value) }] },
        async execute(args, exec) {
          const signal = AbortSignal.any([exec.signal, lifetime.signal])
          try {
            const caller = agentCaller(ctx, exec.agent), { request } = toolRecord(args, 'tool arguments', ['request'])
            await requireTool(exec.agent, 'workflows_team', signal)
            return await track(() => active.teamAction!(caller, parseTeamRequest(request), signal))
          } catch (error) { signal.throwIfAborted(); throw boundedError(error) }
        },
      })
      const visible = (scope?: object) => {
        if (scope === undefined) return true
        const agent = liveScope(scope), owner = agent === undefined ? undefined : toolOwner.get(agent)
        if (agent === undefined || owner === undefined || !surfaces.get(agent)?.names.includes('workflows_team')) return false
        const workspace = surfaces.get(agent)?.workspace
        if (workspace === undefined || ctx.workspaceRegistry.get(WorkspaceId(workspace)) === undefined) return false
        const role = teamRole(agent.id, owner)
        return role === 'lead' || role === 'direct'
      }
      // Deliberately not registered in the group guarded by mayUseInstruments.
      disposers.push(ctx.tools.include({ get: (name, scope) => name === teamTool.name && visible(scope) ? teamTool : undefined,
        getAll: scope => visible(scope) ? [teamTool] : [] }))
    }
    const toolInput = <T,>(parse: () => T, guidance: string | (() => string)): T => {
      try { return parse() }
      catch (error) { if (error instanceof ControlsError && error.code === 'invalid-input') throw new RequestError(typeof guidance === 'string' ? guidance : guidance()); throw error }
    }
    const toolRecord: typeof record = (value, where, keys) => toolInput(() => record(value, where, keys),
      where + ' must be a JSON object' + (keys === undefined ? '.' : ' with only these keys: ' + keys.join(', ') + '.'))
    // Publication is a Skills operation, independent of collaboration tools. A child
    // inherits a snapshot but may not act as the owner of its parent's edit transaction.
    const publish = options.onWorkflows
    if (publish) {
      // Query the complete binding document, not a filtered list of visible settings.
      // Neither workspace paths nor foreign source identities leave this boundary.
      const checkRange = async (operation: 'resolve' | 'prepare', owner: Agent, scope: WorkflowScope, path: string, signal: AbortSignal,
        current: () => boolean, recovery?: ReadonlyMap<string, string>) => {
        const unknown = { protection: 'unknown' } as const
        try {
          const store = await openWorkflowStorage()
          const read = async () => {
            const raw = await store.read()
            return raw === undefined ? undefined : parseWorkflowDocument(raw)
          }
          const doc = await read()
          const { roots, proofs } = await resolveWorkflowRoots(signal)
          if (operation === 'prepare') {
            const currentDocument = async () => {
              const now = await workflows.scope(owner, signal)
              if (!current() || now?.sessionId !== owner.id || now.workspaceId !== scope.workspaceId || now.root !== scope.root || now.authoringSession !== scope.authoringSession ||
                  proofs.some(current => current && !current())) return deny('workflow scope changed during preparation')
              const latest = await read()
              signal.throwIfAborted()
              if (latest?.revision !== doc?.revision) return deny('workflow bindings changed during preparation')
              return latest
            }
            const checked = createWorkflowHost(openWorkflowStorage, workflows.scope, signal,
              async () => { await currentDocument() }, undefined, openPublication)
            return await prepareEdits(checked, scope, path, roots, currentDocument,
              (plan, edits) => recordPrepared(owner, scope, path, plan, edits), signal, recovery)
          }
          const result = await resolveProtection(doc, scope, path, roots)
          if ((await read())?.revision !== doc?.revision || proofs.some(current => current && !current())) return unknown
          return result
        } catch {
          signal.throwIfAborted()
          return operation === 'prepare' ? { state: 'blocked', protection: 'unknown', reason: 'recheck_required' } as const : unknown
        }
      }
      const editTool = defineTool({ name: 'workflows_edit',
        description: 'Workflow authoring: prepare the workspace-relative collection path before writing; stop unless ready. Resolve protection or validate by path. By sourceId: status recovers your editId; preview before authorized finish. Cancel only on explicit abandonment. Both require editId; verify status.',
        parameters: { operation: { type: 'string', required: true }, path: { type: 'string' }, sourceId: { type: 'string' }, editId: { type: 'string' } },
        output: { schema: { type: 'json' }, render: (_, value) => [{ type: 'text', text: JSON.stringify(value) }] },
        async execute(args, exec) {
          const signal = AbortSignal.any([exec.signal, lifetime.signal])
          try {
            const agent = exec.agent
            agentCaller(ctx, agent)
            const entry = agent && editScope(agent)
            if (!agent || !entry?.visible || agent.session.header.origin === 'subagent') return deny('workflow authoring required')
            if (entry.loaded !== undefined && entry.loaded !== editGeneration) await track(() => checkReader(entry, signal))
            const full = entry.full
            const allowed = () => editScope(agent) === entry && (full ? entry.author || entry.loaded === editGeneration : entry.visible)
            const authorize = async () => {
              const scope = await workflows.scope(agent, signal)
              if (!allowed() || scope?.sessionId !== agent.id || scope.workspaceId !== entry.workspace || scope.root !== entry.root ||
                !!scope.authoringSession !== entry.author) return deny('live workflow owner required')
              return scope
            }
            const { operation, path, sourceId: rawId, editId } = toolRecord(args, 'tool arguments', ['operation', 'path', 'sourceId', 'editId'])
            if (operation === 'prepare' || operation === 'resolve' || operation === 'validate') {
              if (rawId !== undefined || editId !== undefined || typeof path !== 'string' || !path.trim() ||
                  path.length > 4096 || path.includes('\0') || isAbsolute(path) || path.split(/[\\/]/).includes('..'))
                throw new RequestError('Supply only operation and a workspace-relative path without .. segments.')
              return await track(async () => {
                const scope = await authorize()
                const recovery = full ? undefined : await entry.recovery(workflows, false)
                if (recovery) {
                  const range = await checkRange('resolve', agent, scope, path, signal, allowed)
                  if (!('sourceIds' in range) || !range.sourceIds.every(id => recovery.has(id))) return deny('owned workflow range required')
                  if (operation === 'resolve') { await authorize(); return range }
                }
                const result = operation === 'validate' ? await validateCollection(scope.root, path, signal)
                  : await checkRange(operation, agent, scope, path, signal, allowed, recovery)
                await authorize()
                signal.throwIfAborted()
                return result
              })
            }
            if (path !== undefined) throw new RequestError('Only prepare, resolve and validate accept path.')
            if (operation !== 'status' && operation !== 'begin' && operation !== 'finish' && operation !== 'cancel' && operation !== 'preview')
              throw new RequestError('Expected prepare, resolve, validate, status, begin, finish, cancel or preview.')
            if ((operation === 'finish' || operation === 'cancel') !== (editId !== undefined))
              throw new RequestError('Supply editId only and always for finish or cancel.')
            const sourceId = rawId === undefined && operation === 'status' ? undefined : id(rawId, 'sourceId')
            const transaction = editId === undefined ? {} : { editId: id(editId, 'editId') }
            return await track(async () => {
              const scope = await authorize()
              const { workspaceId } = scope, sessionId = agent.id
              const stored = await workflows.read(workspaceId)
              const current = stored.binding ?? stored.library.fallback
              const pinned = scope.authoringSession ? current : await workflows.session(sessionId, workspaceId)
              if (!pinned) return deny('no bound workflow')
              const recovery = full ? undefined : await entry.recovery(workflows, operation === 'status')
              const eligible = eligibleSources(current, pinned, stored.library).filter(id => !recovery || recovery.has(id))
              const latest = await authorize()
              signal.throwIfAborted()
              if (sourceId === undefined) return { sourceIds: eligible.slice(0, 16), total: eligible.length }
              if (!eligible.includes(sourceId)) return deny('workflow source is not bound')
              const checked = createWorkflowHost(openWorkflowStorage, workflows.scope, signal, async () => {
                await authorize()
                if (recovery && operation === 'begin' || (scope.authoringSession
                      ? (await workflows.read(workspaceId)).revision !== stored.revision
                      : !isDeepStrictEqual(await workflows.session(sessionId, workspaceId), pinned))) return deny('workflow scope changed before publication')
              }, undefined, key => openPublication(key, agent))
              const view = await publish(checked, latest, { action: 'publication', workspaceId, sessionId, fromAgent: true, operation, sourceId, ...transaction }, signal)
              signal.throwIfAborted()
              const item = view.publications && Object.hasOwn(view.publications, sourceId) ? view.publications[sourceId] : undefined
              if (!item) return deny('workflow publication unavailable')
              if (operation === 'status') entry.verified(stored.library, current, pinned, sourceId)
              const preview = operation === 'preview' && view.preview?.id === sourceId ? view.preview : undefined
              return { sourceId, mode: item.mode, state: item.state,
                ...(item.revision && { revision: item.revision.slice(0, 128) }),
                ...(item.editId && { editId: id(item.editId, 'editId') }),
                ...(item.startedAt !== undefined && { startedAt: item.startedAt }),
                ...(item.baseRevision && { baseRevision: item.baseRevision.slice(0, 128) }),
                ...(item.error && { error: previewText(item.error, 512).text }),
                ...(preview && { preview: { revision: preview.revision.slice(0, 128), count: preview.skills.length,
                  names: preview.skills.slice(0, 16).map(skill => previewText(skill.name, 96).text) } }),
              }
            })
          } catch (error) { signal.throwIfAborted(); throw boundedError(error) }
        },
      })
      const visible = (scope?: object) => {
        const agent = liveScope(scope)
        const entry = agent && agent.session.header.origin !== 'subagent' ? editScope(agent) : undefined
        return scope === undefined || entry?.canOffer(lastProviderChange) === true
      }
      disposers.push(ctx.tools.include({ get: (name, scope) => name === editTool.name && visible(scope) ? editTool : undefined,
        getAll: scope => visible(scope) ? [editTool] : [] }))
    }
    const recordAction = (raw: Record<string, unknown>) => {
      switch (raw.action) {
        case 'read': toolRecord(raw, 'request', ['action', 'query']); return raw.action
        case 'apply': toolRecord(raw, 'request', ['action', 'command']); return raw.action
        case 'detail':
          toolRecord(raw, 'request', ['action', 'locator', 'offset'])
          if (typeof raw.locator !== 'string') throw new RequestError('request.locator must be the string locator returned by an authorized read, not a path or query kind.')
          if (raw.offset != null && (typeof raw.offset !== 'number' || !Number.isSafeInteger(raw.offset) || raw.offset < 0))
            throw new RequestError('request.offset must be a nonnegative safe integer UTF-8 byte position; use the returned next.request.offset or omit it to start at 0.')
          return raw.action
        default: throw new RequestError('request.action is required and must be read, detail, apply, or help.')
      }
    }
    const recordCommand = (raw: Record<string, unknown>, decisionOnly = false) => {
      const command = toolInput(() => parseInstrumentCommand(raw.command), () => recordCommandShape(raw.command, decisionOnly))
      if (decisionOnly && !(command.action === 'put-decision' && command.value.ticketIds === undefined && command.value.awaitingImplementation === undefined || command.action === 'set-decision-view' || command.action === 'adopt-decision-recommendation'))
        throw new RequestError('Only put-decision, set-decision-view and adopt-decision-recommendation are supported with the published fields.')
      return command
    }
    type MountedAction = (raw: Record<string, unknown>, caller: HostCaller, exec: ToolRunContext, who: ModelIdentity) => Promise<unknown>
    const tool = (name: string, description: string, action: MountedAction) => {
      const decisionOnly = name === decisionTool
      const structured = decisionOnly || name === 'workflows_record'
      const run = async (args: unknown, exec: ToolRunContext, diagnose?: (raw: Record<string, unknown>, caller: HostCaller) => Promise<never>) => {
        const signal = AbortSignal.any([exec.signal, lifetime.signal])
        try {
          signal.throwIfAborted(); const caller = agentCaller(ctx, exec.agent), envelope = toolRecord(args, 'tool arguments', ['request']), raw = toolRecord(envelope.request, 'request')
          const controlled: ToolRunContext = { ...exec, signal, concludeTurn: exec.concludeTurn.bind(exec), deferContext: exec.deferContext.bind(exec) }
          return parseHostJson(JSON.parse(JSON.stringify(await track(async () => {
            await requireTool(controlled.agent, name, signal)
            const who = await model.identity(caller, signal)
            // Static, same-tool documentation only. Never invoke a business read (history can capture; mapped can advance its watermark).
            const contract = !diagnose && raw.action === 'help' ? modelToolHelp(name, description) : undefined
            if (contract !== undefined) {
              if (name === 'workflows_history' && who.scope.kind !== 'coordinator') deny('session history requires actual owner coordinator')
              if (name === 'workflows_controls') await ports.authority.authorizePolicy(caller.principalId, 'read')
              else await ports.authorizeCaller(caller, caller.sessionId!, signal)
              toolRecord(raw, 'help request', ['action'])
            }
            const selection = await requireTool(controlled.agent, name, signal)
            if (contract !== undefined) return modelEnvelope('detail', {}, { action: 'help', tool: name, contract })
            return model.withTools(selection, async () => {
              if (diagnose) return diagnose(raw, caller)
              if (isContentTool(name) && raw.action === 'content') {
                const body = await model.content(name, caller, raw, signal)
                if (!mayUseInstruments(controlled.agent!, who.instance.ownerSessionId)) deny('collaboration is unavailable for this session')
                return body
              }
              const result = await action(raw, caller, controlled, who)
              if (!mayUseInstruments(controlled.agent!, who.instance.ownerSessionId)) deny('collaboration is unavailable for this session')
              let projected
              try { projected = await model.project(name, who, raw, result, controlled.signal) }
              catch (error) { controlled.signal.throwIfAborted(); projected = model.projectionFailure(name, who, raw, result, error) }
              if (!mayUseInstruments(controlled.agent!, who.instance.ownerSessionId)) deny('collaboration is unavailable for this session')
              return model.finish(projected, name, raw)
            })
          }))))
        } catch (error) { signal.throwIfAborted(); throw boundedError(error) }
      }
      const definition = defineTool({ name, description: modelToolDescription(name, description), parameters: decisionOnly ? decisionToolParameters : structured ? recordToolParameters : { request: { type: 'json', required: true } },
        output: { schema: { type: 'json' }, render: (_, value) => [{ type: 'text', text: JSON.stringify(value) }] },
        execute: (args, exec) => run(args, exec),
      })
      disposers.push(registerCollaborationTool(!structured ? definition : { ...definition,
        async execute(args, exec) {
          try { return await definition.execute(args, exec) }
          catch (error) {
            if (!(error instanceof ToolArgsError)) throw error
            // The SDK validates first and may describe a rejected key or only a failed
            // union branch. Keep the rejection, but use our static parser to explain it
            // after the same identity checks. This path can never dispatch a read/write.
            return run(args, exec, async (raw, caller) => {
              await ports.authorizeCaller(caller, caller.sessionId!)
              if (raw.action === 'help') throw new RequestError('request.action=help accepts no other fields.')
              const action = recordAction(raw)
              if (action === 'read') (decisionOnly ? parseDecisionReadQuery : parseRecordReadQuery)(raw.query)
              if (action === 'apply') recordCommand(raw, decisionOnly)
              throw new RequestError('request must match one of the published record action shapes: read, detail, apply, or help.')
            })
          }
        },
      }))
    }
    tool('workflows_responsibility', 'Read current responsibilities and exceptions; record authorized links, reports and proposal handoffs.',
      (raw, caller, exec) => delivery!.invoke('responsibility', caller, caller.sessionId!, raw, exec.signal))
    tool('workflows_inbox', 'Recover direct returns or explicitly dispose of exact versions. Never marks business work complete.',
      (raw, caller, exec) => delivery!.invoke('inbox', caller, caller.sessionId!, raw, exec.signal))
    tool(decisionTool, 'Manage genuine user decisions for this session. Read before writing. For new unresolved questions use workflowId=decisions, pending=true and addressee.kind=user. Record actual replies and sources on the same decision. Silence is not consent. Never self-authorize recommendation adoption.', async (raw, caller, exec, who) => {
      await ports.authorizeCaller(caller, caller.sessionId!)
      const action = recordAction(raw)
      if (action === 'read') return model.decisions(caller, raw.query, exec.signal, who)
      if (action === 'detail') return model.detail(caller, raw, exec.signal, true)
      return active.applyInstrument(caller, caller.sessionId!, recordCommand(raw, true), exec.signal, true)
    })
    tool('workflows_controls', 'Read saved workspace controls or save an explicitly delegated policy change.', async (raw, caller, exec, who) => {
      if (raw.action === 'read') {
        toolRecord(raw, 'policy read', ['action', 'query']); await ports.authority.authorizePolicy(caller.principalId, 'read')
        return model.readPolicy(who, raw.query, exec.signal, () => active.readPolicy(caller, exec.signal))
      }
      toolRecord(raw, 'policy save', ['action', 'intent', 'expectedRevision']); if (raw.action !== 'save') throw new RequestError('Use read, save, content, or help.')
      await ports.authority.authorizePolicy(caller.principalId, 'write')
      const intent = toolInput(() => parsePolicyIntent(raw.intent), 'request.intent must be a complete sparse policy intent: policyVersion: 2, extensionEnabled, defaults and workspaceOverrides. Use {action:"help"} for allowed leaves.')
      const expected = toolInput(() => revision(raw.expectedRevision, 'expectedRevision'), 'request.expectedRevision must be the nonnegative safe integer revision of the complete policy intent.')
      const saved = await active.savePolicy(caller, intent, expected, exec.signal)
      onPolicyChanged(); return saved
    })
    tool('workflows_record', "Read session instruments; record user decisions, task references and progress. Keep business records in the tracker. local-current is local only; references are unverified author reports, no source fetch. For T/assignment/decision links prefer references (require capabilities.taskReferences=true), never fake tickets. Legacy tickets remain readable. New decisions: genuine unresolved user questions only, pending=true and addressee.kind=user; authored work updates are not user decisions. Record a real reply and source on the same decisionId; authenticated author stays agent. Partial/skipped/cancelled/silent replies are not approval; pending=false requires explicit real resolution. Preserve existing awaitingImplementation=true on answers; never default new await=true. Await counts are raw compatibility markers, not unfinished-task totals; preserve answer/task/source pointers; handoff is not completion, never auto-clear flags. Legacy agent/unspecified/missing-addressee updates remain legal; OFF allows old-record closeout, no new records. Never self-enable or renew recommendation authorization.", async (raw, caller, exec, who) => {
      await ports.authorizeCaller(caller, caller.sessionId!)
      const action = recordAction(raw)
      if (action === 'read') return model.current(caller, raw.query, exec.signal, who)
      if (action === 'detail') return model.detail(caller, raw, exec.signal)
      return active.applyInstrument(caller, caller.sessionId!, recordCommand(raw), exec.signal)
    })
    tool('workflows_window', "Host leases: registered taskReferences or legacy handles only. OFF: authorized release only (no task read). No auto-release on completion, hiding or child exit. Delivery maps: authorized ordinary owner only, with windows and full record enabled.", async (raw, caller, exec) => {
      if (raw.action === 'map' || raw.action === 'unmap' || raw.action === 'mapped' || raw.action === 'sync') {
        await ports.authorizeCaller(caller, caller.sessionId!)
        return active.deliveryMap(caller, caller.sessionId!, raw, exec.signal)
      }
      await ports.authorizeCaller(caller, caller.sessionId!); return active.applyTicketWindow(caller, caller.sessionId!, toolInput(() => parseTicketWindowCommand(raw), 'request must contain action (reserve, release, or reacquire), operationId, workflowId and localTicketId. For release/reacquire, also supply the returned positive integer generation; omit it for reserve. For document actions use {action:"help"}.'), exec.signal)
    })
    if (active.historyAction) tool('workflows_history', "Read retained instrument history separately from current context. Paging summaries are not full detail. Explicit source cleanup preserving current state differs from derived-copy cleanup; neither deletes Git worktrees or native conversation history.", async (raw, caller, exec) => {
      const keys: Record<string, readonly string[]> = {
        query: ['action', 'query'], detail: ['action', 'historyIds'],
        'set-context': ['action', 'kind', 'recordId', 'included'],
        purge: ['action', 'historyIds', 'range', 'archivedOnly'], compact: ['action'],
        'purge-source': ['action','domain','request'], 'compact-source': ['action','domain','request'],
      }
      const allowed = typeof raw.action === 'string' && Object.hasOwn(keys, raw.action) ? keys[raw.action] : undefined
      if (!allowed) throw new RequestError('action required; accepted actions: query, detail, set-context, purge, compact, purge-source, compact-source, content, help')
      toolRecord(raw, 'history request', allowed)
      await ports.authorizeCaller(caller, caller.sessionId!)
      return active.historyAction!(caller, caller.sessionId!, parseHostJson(raw), exec.signal,
        raw.action === 'query' || raw.action === 'detail' ? (identity, result, sources) => model.history(identity, raw, result, sources, exec.signal) : undefined)
    })
    if (active.worktreeAction) tool('workflows_worktree', "Record worktree relationships and authored handling of native observations; action stays at request top level. Distinguish authored marks, native binding facts, native creation observations (enter_worktree only when it creates a tree; historical create_worktree), verified Git identity and creator activity, and read-time nativeChildren observed from creator identity; only lane is inferred from assignment/binding: never a strong binding or directory-use claim. Child header cwd is a source value, not actual initial/current directory proof. Use host enter_worktree/exit_worktree when available; use host Git for merge/delete, not this instrument. Exiting does not prove that a tree was deleted.", async (raw, caller, exec, who) => {
      const action = raw.action
      if (action === 'read') { toolRecord(raw, 'worktree read', ['action', 'query']); return model.worktrees(who, raw.query, exec.signal) }
      else if (action === 'update') toolRecord(raw, 'worktree update', ['action', 'command'])
      else if (action === 'update-observation') toolRecord(raw, 'worktree observation update', ['action', 'command'])
      else if (action === 'reconcile') toolRecord(raw, 'worktree reconcile', ['action', 'operationId'])
      else throw new RequestError('worktree action required at request.action; expected one of {"action":"read"} | {"action":"update","command":{...}} | {"action":"update-observation","command":{...}} | {"action":"reconcile","operationId":"existing-delegation-operation-id"}')
      await ports.authorizeCaller(caller, caller.sessionId!); return active.worktreeAction!(caller, caller.sessionId!, parseHostJson(raw), exec.signal)
    })
    tool('workflows_resource', "Read one recorded resource: Git identity, retention and retirement facts. Use host worktree tools or Git for checkouts/branches and workflows_worktree (if enabled) for lane relationships.", async (raw, caller, exec) => {
      await ports.authorizeCaller(caller, caller.sessionId!)
      const parsed = toolInput(() => parseResourceAction(raw), 'request for this tool must be {action:"read", resourceId: string} using a recorded resource ID.')
      if (parsed.action !== 'read') throw new ControlsError('feature-disabled', 'this tool only reads recorded resources; pass {action:"read", resourceId}. Creating, borrowing and retiring trees is Git work you do with the host tools.')
      return active.resourceAction(caller, caller.sessionId!, parsed, exec.signal)
    })
    if (options.delegate === true && active.delegate) tool('workflows_delegate', 'Opt-in creation of a continuable spawn/fork child with durable intent, idempotency and a pre-creation scope check. Separate capabilities: native subagent/subagent_fork and workflows_assign (if enabled). With nativeInitialChildCwd unsupported the explicit worktree argument is unsupported: the header records the original project, not the effective checkout. Native enter_worktree (when available) does not imply a strong binding. Native acceptance of the creation is not a completed binding or assignment; report those effects separately. Omitting worktree records only the inherited intent, not a claim that the lane owns a dedicated tree. Retrying the same operationId never creates a second child; use a new operationId when you want another one. When workflowId is given, ticketIds must name at least one ticket already recorded in this instrument; omit workflowId entirely for a ticketless research lane. If creation was accepted or its metadata is uncertain, use that existing child and verify the binding; never create it again. A missing assignment is separate: only if authorized, grant it explicitly to the same child with workflows_assign if available. If recording is reported unknown or failed, read the binding with workflows_worktree if available before retrying.', async (raw, caller, exec) => {
      toolRecord(raw, 'delegation request', ['description', 'prompt', 'provider', 'worktree', 'operationId', 'workflowId', 'ticketIds'])
      await ports.authorizeCaller(caller, caller.sessionId!); return active.delegate!(caller, parseHostJson(raw), exec)
    })
    if (active.assign) tool('workflows_assign', "Assign instrument access only to your actual direct child in the same instance. Handles must name existing taskReferences/legacy tickets, not external URLs or tracker claims; unreadable handles fail closed. Effective scope is the intersection of raw grants along the actual current parent chain: ancestor narrowing hides old scope immediately; restoration may reactivate an original raw grant. Never self-grant policy access.", async (raw, caller, exec) => {
      await ports.authorizeCaller(caller, caller.sessionId!)
      const result = await active.assign!(caller, parseHostJson(raw), exec.signal)
      const child = typeof raw.sessionId === 'string' && ctx.agents.get(SessionId(raw.sessionId))
      if (child && surfaces.get(exec.agent!)?.workspace) await refreshToolVisibility(child, lifetime.signal)
      return result
    })
    const supervisionStores = new Map<string, Promise<VersionedStorage<SupervisionDocument>>>()
    const nextSupervisionCheck = new Map<string, number>()
    let assignmentCache = new WeakMap<Agent, readonly SupervisionTicketRef[]>()
    const assignmentAttempts = new WeakSet<Agent>()
    const rememberAssignment = (agent: Agent, assignment: RuntimeSnapshot['assignment']): void => {
      const refs = assignment === undefined ? [] : assignment.ticketIds.map(ticketId => Object.freeze({ workflowId: assignment.workflowId, ticketId }))
      // A newly observed assignment is not evidence for any earlier unassigned write.
      assignmentCache.set(agent, refs)
    }
    const readSupervisionFacts = async (agent: Agent, includeTicketModes: boolean, signal: AbortSignal): Promise<SupervisionFacts> => {
      const caller = agentCaller(ctx, agent)
      if (active.readSupervisionFacts) return active.readSupervisionFacts(caller, agent.id, includeTicketModes, signal)
      // Compatibility for existing custom RuntimeFacade providers; the composed Runtime uses the narrow read.
      const view = await active.readSession(caller, agent.id, signal) as RuntimeSnapshot
      const assignment = view.assignment
      const ticketModes = includeTicketModes && assignment !== undefined ? (view.records?.tickets ?? [])
        .filter(ticket => assignment.ticketIds.includes(ticket.localTicketId) && (assignment.workflowId === null || ticket.workflowId === assignment.workflowId))
        .map(ticket => ({ workflowId: ticket.workflowId, localTicketId: ticket.localTicketId, ...(ticket.value.suspicionMode === undefined ? {} : { suspicionMode: ticket.value.suspicionMode }) })) : []
      return { instance: view.instance, policy: view.policy, ...(assignment === undefined ? {} : { assignment }), ticketModes }
    }
    const openSupervisionState = (owner: string): Promise<VersionedStorage<SupervisionDocument>> => {
      let store = supervisionStores.get(owner)
      if (!store) { store = ports.openUnitStorage('supervision_state_' + createHash('sha256').update(owner).digest('hex').slice(0, 32), parseSupervisionDocument); supervisionStores.set(owner, store) }
      return store
    }
    let auditToolDispose: (() => unknown) | undefined
    const authorizeAudit = async (caller: HostCaller, signal: AbortSignal) => {
      const identity = await model.identity(caller, signal)
      const selected = await active.readModelSource!(caller, caller.sessionId!, { domain: 'policy', key: sourceKey('policy', 'effective', identity.instance.controlWorkspaceId) }, signal)
      if (selected.source === null) throw new ControlsError('invalid-state', 'effective supervision policy unavailable')
      const view = { instance: selected.identity.instance, policy: selected.source.value as RuntimeSnapshot['policy'] }
      if (view.instance.ownerSessionId !== caller.sessionId) throw new ControlsError('access-denied', 'delivery supervision audit is owner-session only')
      if (!view.policy.extensionEnabled || !view.policy.workspaceEnabled || view.policy.decisionOnly) throw new ControlsError('feature-disabled', 'collaboration controls are disabled for this workspace')
      const settings = resolveSupervisionSettings(supervisionSnapshot, view.instance.controlWorkspaceId)
      if (!settings.enabled) throw new ControlsError('feature-disabled', 'delivery supervision is disabled for this workspace')
      return { identity: selected.identity, settings }
    }
    const audit = async ({ identity: { instance }, settings }: Awaited<ReturnType<typeof authorizeAudit>>) => {
      const summary = supervisionLedger.summary(instance.ownerSessionId, {
        deliverableRoots: settings.deliverableRoots, supportRoots: settings.supportRoots, excludeGlobs: settings.excludeGlobs,
      }, Date.now())
      let episodes: readonly SupervisionEpisode[] = [], episodeRevision: number | null = null, episodeCoverage = 'not-recorded'
      try {
        const raw = await (await openSupervisionState(instance.ownerSessionId)).read()
        if (raw !== undefined) { const retained = parseSupervisionDocument(raw); episodes = retained.episodes; episodeRevision = retained.revision; episodeCoverage = 'current' }
      } catch { episodeCoverage = 'unknown' /* A corrupt episode source must not hide the live ledger or claim an empty known set. */ }
      return {
        action: 'read', status: 'ok', generatedAt: new Date().toISOString(),
        coverage: { ownerSessionId: instance.ownerSessionId, workspaceId: instance.controlWorkspaceId,
          persistence: 'mixed', summary: { persistence: 'memory-only', status: 'current' }, events: summary.events, sessions: summary.sessions, dropped: summary.dropped,
          episodes: { persistence: 'durable', status: episodeCoverage, retained: episodeCoverage === 'current' ? episodes.length : null } },
        summary, episodes, episodeRevision,
        note: 'Summary/event observations are memory-only in this host process; retained episodes have a separate durable source with explicit coverage. This read makes no model call, ticket mutation, T/S release or automatic delivery.',
      }
    }
    model.setAuditReader(async (caller, signal) => audit(await authorizeAudit(caller, signal)))
    syncAuditTool = snapshot => {
      supervisionSnapshot = snapshot
      const enabled = snapshot.defaults.enabled === true || Object.values(snapshot.workspaceOverrides).some(patch => patch.enabled === true)
      ledgerActive = enabled
      nextSupervisionCheck.clear()
      if (!enabled) {
        supervisionLedger.clear(); ownerBySession.clear(); assignmentCache = new WeakMap()
        auditToolDispose?.(); auditToolDispose = undefined; return
      }
      if (auditToolDispose !== undefined) return
      try {
        auditToolDispose = registerCollaborationTool(defineTool({ name: 'workflows_audit', description: modelToolDescription('workflows_audit', 'Read the optional delivery-supervision ledger for the authenticated owner session. It never calls a model, mutates tickets, releases T/S or delivers a message. It is registered only while supervision is enabled in configured defaults or a workspace override; per-workspace policy still gates each call.'), parameters: { request: { type: 'json', required: true } },
          output: { schema: { type: 'json' }, render: (_, value) => [{ type: 'text', text: JSON.stringify(value) }] },
          async execute(args, exec) {
            const signal = AbortSignal.any([exec.signal, lifetime.signal])
            try {
              signal.throwIfAborted(); const caller = agentCaller(ctx, exec.agent), envelope = toolRecord(args, 'tool arguments', ['request']), raw = toolRecord(envelope.request, 'request')
              const name = 'workflows_audit'
              await ports.authorizeCaller(caller, caller.sessionId!)
              const selection = await requireTool(exec.agent, name, signal)
              return parseHostJson(JSON.parse(JSON.stringify(await track(() => model.withTools(selection, async () => {
                if (raw.action === 'content') {
                 const body = await model.content(name, caller, raw, signal)
                 if (!await modelCollaborationForAgent(exec.agent, signal)) deny('collaboration is unavailable for this session')
                 return body
                }
                toolRecord(raw, 'request', ['action', 'query'])
                if (raw.action !== 'read') throw new RequestError('audit action required: {action:"read"}')
                const authorized = await authorizeAudit(caller, signal)
                if (!mayUseInstruments(exec.agent!, authorized.identity.instance.ownerSessionId)) deny('collaboration is unavailable for this session')
                const result = await model.audit(authorized.identity, raw.query, signal, () => audit(authorized))
                if (!mayUseInstruments(exec.agent!, authorized.identity.instance.ownerSessionId)) deny('collaboration is unavailable for this session')
                return model.finish(result, 'workflows_audit', raw)
              })))))
            } catch (error) { signal.throwIfAborted(); throw boundedError(error) }
          } }))
        for (const agent of ctx.agents.list()) {
          applyToolVisibility(agent, surfaces.get(agent) ?? noTools)
        }
      } catch (error) {
        auditToolDispose = undefined
        ctx.logger('workflows-controls').warn('audit tool registration failed; supervision observations remain off', error)
      }
    }
    syncAuditTool(supervisionSnapshot)
    const llmReview = async (ownerSessionId: string, settings: ReturnType<typeof resolveSupervisionSettings>, trigger: 'scheduled' | 'suspicion', summary: ReturnType<SupervisionLedger['summary']>, ticket: { readonly id: string | null; readonly research: boolean }, signal: AbortSignal): Promise<{ readonly review: SupervisionReview; readonly tokens: number } | null> => {
      const llm = ctx.get('llm') as { stream(options: Record<string, unknown>): AsyncIterable<{ type: string; text?: string; usage?: { readonly inputTokens: number; readonly outputTokens: number; readonly totalTokens?: number } }> } | undefined
      const ownerAgent = ctx.agents.get(SessionId(ownerSessionId)) as (Agent & { readonly model?: { current(): { readonly provider: string; readonly model: string; readonly reasoningEffort?: string } | undefined } }) | undefined
      const selected = settings.reviewer.routeMode === 'explicit'
        ? (settings.reviewer.provider.length > 0 && settings.reviewer.model.length > 0 ? { provider: settings.reviewer.provider, model: settings.reviewer.model, ...(settings.reviewer.reasoningEffort.length > 0 ? { reasoningEffort: settings.reviewer.reasoningEffort } : {}) } : null)
        : ownerAgent?.model?.current()
      if (!llm || !selected) return null
      const prompt = JSON.stringify({ task: 'delivery-supervision-review', trigger,
        instructions: 'Return one JSON object only with verdict on-track|suspicion|uncertain, severity info|concern|alert, observed (short factual sentence), possibleIssue (short tentative sentence), confidence 0..1. Do not claim certainty and do not issue commands.',
        ticket,
        tickets: summary.tickets.slice(0, 4).map(lane => ({ ...lane, productFiles: lane.productFiles.slice(0, 30), supportFiles: lane.supportFiles.slice(0, 30) })),
        evidence: { events: summary.events, productWrites: summary.productWrites, supportWrites: summary.supportWrites,
          productFiles: summary.productFiles.slice(0, 30), supportFiles: summary.supportFiles.slice(0, 30),
          lastProductAt: summary.lastProductAt, noProductHours: summary.noProductHours, supportOnly: summary.supportOnly, rootsConfigured: summary.rootsConfigured } })
      const control = AbortSignal.any([signal, AbortSignal.timeout(settings.reviewer.timeoutMs)])
      let text = '', tokens = 0
      try {
        for await (const chunk of llm.stream({ provider: selected.provider, model: selected.model, ...(selected.reasoningEffort === undefined ? {} : { reasoningEffort: selected.reasoningEffort }),
          messages: [createUserMessage({ content: [{ type: 'text', text: prompt }], source: { kind: 'user' } })], maxTokens: settings.reviewer.maxTokens, temperature: 0, signal: control })) {
          if (chunk.type === 'text-delta') text += chunk.text ?? ''
          if (chunk.type === 'usage' && chunk.usage !== undefined) tokens = Math.max(tokens, chunk.usage.totalTokens ?? chunk.usage.inputTokens + chunk.usage.outputTokens)
          if (text.length > 16_384) return null
        }
      } catch { return null }
      const start = text.indexOf('{'), end = text.lastIndexOf('}')
      if (start < 0 || end <= start) return null
      try {
        const raw = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>
        const verdict = raw.verdict, severity = raw.severity, observed = raw.observed, possibleIssue = raw.possibleIssue, confidence = raw.confidence
        if (!['on-track', 'suspicion', 'uncertain'].includes(String(verdict)) || !['info', 'concern', 'alert'].includes(String(severity))) return null
        if (typeof observed !== 'string' || observed.length === 0 || observed.length > 4096 || typeof possibleIssue !== 'string' || possibleIssue.length === 0 || possibleIssue.length > 2048) return null
        if (typeof confidence !== 'number' || !Number.isFinite(confidence) || confidence < 0 || confidence > 1) return null
        return Object.freeze({ review: Object.freeze({ verdict: verdict as SupervisionReview['verdict'], severity: severity as SupervisionReview['severity'], observed, possibleIssue, confidence }), tokens })
      } catch { return null }
    }
    const maybeSupervise = async (ownerSessionId: string, agent: Agent, signal: AbortSignal): Promise<void> => {
      if (!ledgerActive || !await collaborationForAgent(agent, signal)) return
      const now = Date.now()
      const due = (nextSupervisionCheck.get(ownerSessionId) ?? 0) <= now
      if (!due && (assignmentCache.has(agent) || assignmentAttempts.has(agent))) return
      const identity = await ports.authority.resolveSession(ownerSessionId)
      if (identity === undefined || identity.kind !== 'owner') return
      const config = supervisionSnapshot
      const settings = resolveSupervisionSettings(config, identity.controlWorkspaceId)
      if (!settings.enabled) return
      const canSupervise = async (subject: Agent) => await collaborationForAgent(subject, signal) && supervisionSnapshot === config
      // Reserve the check before awaiting its sources. Reuse that read for assignment on a new observer.
      const checkDue = due && (nextSupervisionCheck.get(ownerSessionId) ?? 0) <= now
      if (checkDue) nextSupervisionCheck.set(ownerSessionId, now + Math.max(1, settings.checkIntervalMinutes) * 60_000)
      else if (assignmentCache.has(agent) || assignmentAttempts.has(agent)) return
      assignmentAttempts.add(agent)
      const cacheAtRead = assignmentCache
      let view: SupervisionFacts
      try {
        view = await readSupervisionFacts(agent, checkDue, signal)
        if (view.instance.ownerSessionId !== ownerSessionId || view.instance.controlWorkspaceId !== identity.controlWorkspaceId || !view.policy.extensionEnabled || !view.policy.workspaceEnabled || view.policy.decisionOnly || !await canSupervise(agent)) return
        if (assignmentCache !== cacheAtRead) return
        rememberAssignment(agent, view.assignment)
      } finally { assignmentAttempts.delete(agent) }
      if (!checkDue) return
      const store = await openSupervisionState(ownerSessionId)
      let raw = await store.read()
      if (raw === undefined) {
        const initialize = async () => {
          if (!await canSupervise(agent)) return
          // An absent row has expected revision 0; even the initial durable value must advance it.
          await store.compareAndSwap(0, { ...initialSupervisionDocument(ownerSessionId, identity.controlWorkspaceId, now), revision: 1 })
        }
        if (active.serializePolicyPermission) await active.serializePolicyPermission(initialize)
        else await initialize()
        raw = await store.read()
      }
      if (raw === undefined) return
      const document = parseSupervisionDocument(raw)
      if (document.ownerSessionId !== ownerSessionId || document.workspaceId !== identity.controlWorkspaceId || !await canSupervise(agent)) return
      const roots = { deliverableRoots: settings.deliverableRoots, supportRoots: settings.supportRoots, excludeGlobs: settings.excludeGlobs }
      const ownerSummary = supervisionLedger.summary(ownerSessionId, roots, now)
      const assignedTickets = view.ticketModes ?? []
      const markedTicket = assignedTickets.find(ticket => ticket.suspicionMode === 'off') ?? assignedTickets[0]
      const ticketContext = { id: markedTicket?.localTicketId ?? view.assignment?.ticketIds[0] ?? null, research: assignedTickets.some(ticket => ticket.suspicionMode === 'off') }
      const ticketSuspicionMode = ticketContext.research || view.ticketModes === null ? 'off' : markedTicket?.suspicionMode
      // Do not combine one lane's last product write with another lane's support activity.
      const evidenceScope = ticketContext.id === null ? (agent.id === ownerSessionId ? { sessionId: agent.id } : undefined)
        : { workflowId: markedTicket?.workflowId ?? view.assignment?.workflowId ?? null, ticketId: ticketContext.id }
      const minimumSupportFiles = Math.min(settings.supportWriteThreshold, settings.delivery.alertMinSupportFiles)
      const laneEvidence = evidenceScope === undefined || view.ticketModes === null || ownerSummary.supportFiles.length < minimumSupportFiles
        ? null : supervisionLedger.summary(ownerSessionId, roots, now, 24, evidenceScope, settings.fastWindowMinutes)
      const trigger = decideSupervisionTrigger(document, settings, ownerSummary, now, ticketSuspicionMode, laneEvidence)
      if (trigger === null) return
      const summary = trigger === 'suspicion' && laneEvidence !== null ? laneEvidence : ownerSummary
      const reviewed = settings.dryRun ? { review: deterministicReview(trigger, summary), tokens: 0 } : await llmReview(ownerSessionId, settings, trigger, summary, ticketContext, signal)
      if (reviewed === null || !await canSupervise(agent) || assignmentCache !== cacheAtRead) return
      const review = reviewed.review
      const gate = settings.delivery.alert === 'card+agent-check' && laneEvidence !== null && hasSupervisionDeliveryEvidence(laneEvidence, settings, now)
      const ownerAgent = ctx.agents.get(SessionId(ownerSessionId))
      const delivery = settings.dryRun ? 'none' : review.severity === 'alert' && gate && ownerAgent ? 'card+agent' : review.severity === 'info' ? 'none' : 'card'
      const episode = makeSupervisionEpisode({ document, trigger, review, summary, now, delivery, ticketId: ticketContext.id, research: ticketContext.research })
      const commit = async () => {
        if (!await canSupervise(agent) || assignmentCache !== cacheAtRead) return
        if (!await store.compareAndSwap(document.revision, withSupervisionEpisode(document, episode, settings, now, reviewed.tokens))) return
        if (delivery === 'card+agent' && ownerAgent && await canSupervise(ownerAgent)) {
          try { ownerAgent.inject(makeSupervisionNotice(episode)) } catch (error) { ctx.logger('workflows-controls').warn('supervision notice injection failed', error) }
        }
      }
      if (active.serializePolicyPermission) await active.serializePolicyPermission(commit)
      else await commit()
    }
    disposers.push(() => { auditToolDispose?.(); auditToolDispose = undefined })
    // Native compaction sends a mutable one-shot envelope, unlike the
    // frozen AgentLoop request. Safely project only that exact auxiliary input
    // and keep the native continuation (routing, downstream hooks and usage).
    disposers.push(ctx.on('llm/stream', async function* (request, next) {
      if (!closing && String(request.purpose) === 'compaction' && request.sessionId !== undefined && !Object.isFrozen(request)) {
        const agent = liveScope(ctx.agents.get(SessionId(request.sessionId)))
        const cut = agent === undefined ? undefined : await readSessionPolicyCut(agent.id, request.signal)
        if (agent !== undefined && !closing) {
          request.signal?.throwIfAborted()
          const full = !!cut && surfaceFor(agent, cut.policy).standard && mayUseInstruments(agent, cut.ownerSessionId)
          const projection = projectSilentCompactionInput(request, full)
          if (projection !== null) Object.assign(request, projection)
        }
      }
      yield* next()
    }, { prepend: true }))
    // Admission and in-memory append are distinct. Do not count replay, a seed,
    // a rewritten/discarded proposal or one of our other producer's notices.
    const admittedSteps = new WeakMap<Agent, string>()
    const pendingSnapshotAppends = new WeakMap<Session, UserMessage>()
    const countedSnapshots = new WeakSet<UserMessage>()
    disposers.push(ctx.on('session/event', (session, event) => {
      // A parent-owned subagent/catalog fact is a membership-change node.
      if (event.type === 'subagent/catalog') nativeCounter.catalog(String(session.id), event.data.childId === undefined ? undefined : String(event.data.childId))
      if (String(event.type) === 'team/task' || String(event.type) === 'team/mode') teamBoards.delete(session)
      if (String(event.type) === 'team/mode' && ctx.agents.get(session.id)?.session === session) {
        teamModeEpoch.set(session, Number.isSafeInteger(event.seq) ? event.seq : (teamModeEpoch.get(session) ?? 0) + 1)
        // Re-read after the synchronous event feed has updated native projections.
        // Registry lookups and execution are independently fenced during this refresh.
        void track(async () => {
          await Promise.resolve()
          await Promise.all(ctx.agents.list().filter(agent => {
            if (toolOwner.get(agent) === session.id) return true
            try { return nativeRoot(agent)?.session === session } catch { return false }
          }).map(agent => refreshToolVisibility(agent, lifetime.signal)))
        }).catch(error => ctx.logger('workflows-controls').warn('team tool refresh skipped', error))
      }
      if (event.type !== 'user/message') return
      const message = event.data, attempt = noticeAttempts.get(message.id)
      const expected = pendingSnapshotAppends.get(session)
      if (event.surfaceOp === 'append' && expected?.id === message.id && isOwnedSnapshot(message) && (expected === message
        || snapshotContent({ source: expected.source, content: expected.content }) === snapshotContent({ source: message.source, content: message.content }))) {
        // The event is already committed; an earlier observer may have changed
        // a source, so rechecking present authorization here would miscount it.
        pendingSnapshotAppends.delete(session)
        countedSnapshots.add(expected)
        recordConsumption('nativeAppends')
      }
      if (!attempt || session !== attempt.actualAgent.session || message.source.kind !== 'workflows-controls-notification') return
      const source = message.source
      if (source.form !== 'notice' || source.notificationId !== attempt.input.notificationId || source.ownerSessionId !== session.id || source.instrumentInstanceId !== attempt.input.instrumentInstanceId || source.businessRevision !== attempt.input.businessRevision || source.authorPrincipalId !== attempt.input.authorPrincipalId) return
      void track(async () => {
        // Append observers publish after in-memory log commit. Let the entire
        // synchronous append feed buffer before requesting the real checkpoint.
        await Promise.resolve()
        const store = ctx.get('sessions')
        if (!store || !active.notificationCommitted || !await store.flush(session)) return
        await active.notificationCommitted(attempt.input.ownerSessionId, attempt.input.notificationId, message.id)
        for (const [key, pendingAttempt] of noticeAttempts) if (pendingAttempt.input.notificationId === attempt.input.notificationId && pendingAttempt.input.ownerSessionId === attempt.input.ownerSessionId) noticeAttempts.delete(key)
      }).catch(error => ctx.logger.warn('controls notification durability failed', error))
    }))
    disposers.push(ctx.on('agent/created', async ({ agent, source, signal }) => {
      const session = agent.session
      if (source !== 'startup' || session.firstLiveSeq !== 0 || session.inheritedEventCount !== 0) births.set(session, 'existing')
      else if (!births.has(session)) births.set(session, 'new')
      nativeCounter.created(agent)
      const control = signal === undefined ? lifetime.signal : AbortSignal.any([signal, lifetime.signal])
      await track(async () => {
        await active.created(agentCaller(ctx, agent), control, agent)
        await refreshToolVisibility(agent, control)
      })
      return undefined
    }))
    // The host may assemble one model request several times (and a PTC step may complete several
    // nested dispatches); all of them share the same turn:step identity, which is the delivery step.
    const warnedReplay = new WeakMap<Session, Set<string>>()
    const teamRoleProofs = new WeakMap<Agent, { signal: AbortSignal; cut: NonNullable<Awaited<ReturnType<typeof readPreStepPolicy>>>;
      needsRegistration: boolean; member?: Awaited<ReturnType<NonNullable<RuntimeFacade['teamMemberContext']>>> }>()
    const refreshTeamProof = async (agent: Agent, signal: AbortSignal) => {
      teamRoleProofs.delete(agent)
      const owner = toolOwner.get(agent)
      if (agent.session.header.origin !== 'subagent' || (owner !== undefined && teamState(agent.id, owner)?.summary.role !== 'member')) return
      const cut = await readPreStepPolicy(agent, signal)
      if (!cut || !fullCollaboration(cut.policy) || !cut.policy.tools.team || teamState(agent.id, cut.ownerSessionId)?.summary.role !== 'member') return
      let member: Awaited<ReturnType<NonNullable<RuntimeFacade['teamMemberContext']>>>
      let needsRegistration = false
      if (active.teamMemberContext && cut.policy.features.windows.status === 'configured' && teamRole(agent.id, cut.ownerSessionId) === 'direct') {
        try { member = await active.teamMemberContext(agentCaller(ctx, agent), signal) }
        catch (error) { signal.throwIfAborted(); needsRegistration = error instanceof ControlsError && error.code === 'unknown-session' }
      }
      teamRoleProofs.set(agent, { signal, cut, needsRegistration, ...(member === undefined ? {} : { member }) })
    }
    const replayModes = new WeakMap<Session, string>()
    const teamMemberFacts = 'The parent link does not establish task ownership or grant instrument access. A board update does not notify or wake members. Native message delivery and execution are distinct.'
    const teamRoleText = (agent: Agent, signal?: AbortSignal): string => {
      const proof = teamRoleProofs.get(agent)
      if (proof === undefined || proof.signal !== signal || !proof.cut.proofCurrent()
        || teamState(agent.id, proof.cut.ownerSessionId)?.summary.role !== 'member') return ''
      const { header } = agent.session
      if (header.origin !== 'subagent' || header.parentSession === undefined) return ''
      if (header.parentSession !== proof.cut.ownerSessionId) return 'Team nested member: your direct parent is not the Lead. ' + teamMemberFacts
      const member = proof.member?.current() === true ? '\n' + proof.member.text : ''
      return 'Team direct member: your direct parent is the Lead. ' + teamMemberFacts + member
    }
    // SessionStore forbids reentrant append. In the pinned AgentLoop this microtask
    // runs after publication but before the awaited prepareRequest continuation,
    // i.e. before system admission and deriveMessages. Closing cancels the proposal.
    const pendingReplay = new WeakMap<Session, { turn: number; step: number; run(): void }>()
    const observations = new WeakMap<Agent, Set<Promise<void>>>()
    disposers.push(ctx.on('session/event', (session, event) => {
      if (event.type === 'step/end' || event.type === 'turn/end') pendingReplay.delete(session)
      if (event.type !== 'step/start') return
      const pending = pendingReplay.get(session)
      if (!pending || pending.turn !== event.data.turn || pending.step !== event.data.step) return
      queueMicrotask(() => {
        if (pendingReplay.get(session) !== pending) return
        pendingReplay.delete(session)
        if (!closing) pending.run()
      })
    }))
    const scheduleReplay = (agent: Agent, signal: AbortSignal, turn: number, step: number, surface?: ToolSurface): boolean => {
      const session = agent.session
      if (!(session instanceof NativeSession)) return false
      if (!surface) replayModes.delete(session)
      const prior = surface && new Set<number>(session.surface.nodes)
      const scope = (): ReplayScope => {
        if (surface && prior) {
          const owner = toolOwner.get(agent)
          const lead = owner !== undefined && surface.names.includes('workflows_team') && teamRole(agent.id, owner) === 'lead'
          return { names: lead ? surface.names : surface.names.filter(name => name !== 'workflows_team'), prior }
        }
        const proof = teamRoleProofs.get(agent)
        return proof?.signal === signal && proof.cut.proofCurrent() && teamRole(agent.id, proof.cut.ownerSessionId) === 'direct'
          ? 'direct' : 'silent'
      }
      const warn = (reason: string) => {
        let warned = warnedReplay.get(session)
        if (!warned) { warned = new Set(); warnedReplay.set(session, warned) }
        if (!warned.has(reason)) { warned.add(reason); ctx.logger('workflows-controls').warn('Historical model-surface replay could not be reconciled: %s', reason) }
      }
      pendingReplay.set(session, { turn, step, run() {
        if (signal.aborted || agent.session !== session || liveScope(agent) !== agent) return
        try {
          const result = stripOwnedCollaborationReplay(session, { turn, step }, surface ? '' : teamRoleText(agent, signal), scope())
          for (const gap of result.unsupported) warn(gap)
          if (surface && !result.unsupported.length) replayModes.set(session, surface.key)
        } catch { warn('surface-reconciliation-failed') }
      } })
      // Replacements bump contentGeneration. Only a native tool history change
      // without a replacement needs an explicit request series boundary.
      try { return hasCollaborationToolHistory(session, scope()) }
      catch { warn('tool-history-unavailable'); return true }
    }
    disposers.push(ctx.on('agent/pre-step', async ({ agent, signal, turn, step }, next): Promise<PreStepDecision> => {
      const began = performance.now()
      const session = agent.session
      const observed = assembledAdmission.get(agent)
      assembledAdmission.delete(agent)
      const assembled = observed?.signal === signal ? observed : undefined
      // A native edge can still be committing when its parent receives the return.
      // Pending CAS deliberately hides the grant. Before refreshing the registry for
      // the next capture, give only this parent's already registered observations a
      // bounded chance to settle. No permission queue is held; never wait for a run.
      const writes = observations.get(agent)
      if (writes?.size) {
        // A burst of paired edges can span more than one storage flush.
        const deadline = AbortSignal.any([signal, lifetime.signal, AbortSignal.timeout(500)])
        try { await withinDeadline(Promise.allSettled([...writes]), deadline) }
        catch { signal.throwIfAborted() } // A pending or uncertain grant still fails closed.
      }
      const allowedNow = await refreshToolVisibility(agent, signal, readPreStepPolicy)
      signal.throwIfAborted()
      const modelRoleAllowed = () => {
        const owner = toolOwner.get(agent)
        return owner !== undefined && mayUseInstruments(agent, owner)
      }
      const surface = assembled?.surface ?? (allowedNow ? surfaces.get(agent) ?? noTools : noTools)
      const decisionOnly = surface.names.includes(decisionTool)
      const records = surface.names.includes('workflows_record')
      pendingReplay.delete(session)
      const handedToNative = performance.now()
      const admittedStep = turn + ':' + step
      let downstream = await next()
      const returned = performance.now()
      if (downstream.kind === 'reject') return downstream
      // A workflow edit is independent of the collaboration surface. Only a pending
      // commit warrants a scope check; ordinary steps never query edit protection.
      if (editNotices.pending(agent) && agent.session.header.origin !== 'subagent') {
        try {
          const cut = await readPreStepPolicy(agent, signal)
          if (cut?.ownerSessionId === agent.id && cut.policy.skillsEnabled && cut.proofCurrent()) {
            const workspaceId = cut.policy.controlWorkspaceId
            const workspace = ctx.workspaceRegistry.get(WorkspaceId(workspaceId))
            const current = () => liveScope(agent) === agent && agent.session === session && cut.proofCurrent()
              && ctx.workspaceRegistry.get(WorkspaceId(workspaceId)) === workspace && !signal.aborted
            if (workspace && await editNotices.take(agent, { workspaceId, root: workspaceRoot(ctx, workspace), sessionId: agent.id, running: true,
              ...(cut.authoringSession && { authoringSession: true }) },
              async () => (await resolveWorkflowRoots(signal)).roots, current) && current()) {
              const summary = 'Workflow edit protection changed (binding, takeover or transaction end). Stop affected writes. If continuing, coordinate and run workflows_edit prepare before writing again. Do not reopen completed or abandoned edits.'
              const notice = createUserMessage({ content: [{ type: 'text', text: summary }], source: { kind: 'workflows-edit-change', form: 'notice', summary } })
              downstream = { ...downstream, messages: [...downstream.messages, notice] }
            }
          }
        } catch { signal.throwIfAborted() }
      }
      const retainedInput = records || surface === noTools ? downstream.messages : downstream.messages.filter(message =>
        !isOwnedCollaborationReplayMessage(message) || isOwnedSnapshot(message)
        || decisionOnly && message.source.kind === 'workflows-controls-notification' && message.source.notificationId.startsWith('decision:'))
      const decision = retainedInput.length === downstream.messages.length ? downstream : { ...downstream, messages: retainedInput }
      admittedSteps.set(agent, admittedStep)
      pendingSnapshotAppends.delete(session)
      const silentDecision = (): PreStepDecision => {
        signal.throwIfAborted()
        pointerAdmission.delete(agent)
        const rebased = scheduleReplay(agent, signal, turn, step)
        const messages = decision.messages.filter(message => !isOwnedCollaborationReplayMessage(message))
        return !rebased && messages.length === decision.messages.length ? decision
          : { ...decision, messages, ...(rebased ? { startsRequestSeries: true as const } : {}) }
      }
      const proof = teamRoleProofs.get(agent)
      if (proof?.signal === signal && proof.needsRegistration && proof.cut.proofCurrent() && active.admitTeamMember
        && teamRole(agent.id, proof.cut.ownerSessionId) === 'direct') {
        // Assembly stays read-only. After admission, fill a missing association once
        // and renew the policy proof invalidated by that write before refreshContext.
        try {
          const caller = agentCaller(ctx, agent)
          await active.admitTeamMember(caller, signal)
          await refreshTeamProof(agent, signal)
        } catch { signal.throwIfAborted() }
      }
      if (surface === noTools || !modelRoleAllowed()) return silentDecision()
      const startsSeries = replayModes.get(session) !== surface.key && scheduleReplay(agent, signal, turn, step, surface)
      try {
        const withoutOwned = () => {
          const messages = decision.messages.filter(message => !isOwnedSnapshot(message))
          return messages.length === decision.messages.length ? decision : { ...decision, messages }
        }
        if (assembled?.pointer === true) pointerAdmission.set(agent, signal)
        else pointerAdmission.delete(agent)
        // Admission is pinned, but generating a new plugin observation or snapshot
        // remains an effect and requires current permission both before and after it.
        const noNewEffects = () => assembled === undefined ? silentDecision() : withoutOwned()
        const preReadPolicy = await readPreStepPolicy(agent, signal)
        const readBegan = performance.now()
        recordStepTiming('readAuthorization', readBegan - returned + handedToNative - began)
        if (!modelRoleAllowed()) return silentDecision()
        if (preReadPolicy === undefined || surfaceFor(agent, preReadPolicy.policy).key !== surface.key || agent.session !== session) return noNewEffects()
        const messages = await track(() => active.preStep(agentCaller(ctx, agent), signal, decision.messages, admittedStep))
        const publishBegan = performance.now()
        recordStepTiming('runtime', publishBegan - readBegan)
        signal.throwIfAborted()
        if (!records && !decisionOnly) return startsSeries ? { ...withoutOwned(), startsRequestSeries: true } : withoutOwned()
        const publication = await readPreStepPolicy(agent, signal)
        recordStepTiming('publication', performance.now() - publishBegan)
        if (!modelRoleAllowed()) return silentDecision()
        if (!publication || surfaceFor(agent, publication.policy).key !== surface.key || agent.session !== session || !publication.proofCurrent()) return noNewEffects()
        signal.throwIfAborted()
        // Drop only unproved plugin candidates still queued by an old version. Preserve a
        // freshly revalidated exact candidate, its identity and order relative to peer input.
        let retained = false
        const accepted = decision.messages.filter(message => {
          if (!isOwnedSnapshot(message)) return true
          if (retained || active.snapshotAdmissible?.(agent, admittedStep, message) !== true) return false
          return retained = true
        })
        const additions = retained ? [] : messages.filter(message => active.snapshotAdmissible?.(agent, admittedStep, message) !== false)
        if (!retained && additions.length === 0) return !startsSeries && accepted.length === decision.messages.length ? decision
          : { ...decision, messages: accepted, ...(startsSeries ? { startsRequestSeries: true as const } : {}) }
        const entries = [...accepted, ...additions]
        const owned = new Set(retained ? accepted.filter(isOwnedSnapshot) : additions)
        // An outer listener can compact the baseline after assembling the short view.
        // Revalidate at the last synchronous handoff, not just at the first access.
        const handoff = (message: UserMessage) => {
          if (!owned.has(message)) return message
          const actual = active.snapshotForHandoff?.(agent, admittedStep, message) ?? message
          if (actual !== message) {
            owned.add(actual)
            pendingSnapshotAppends.set(session, actual)
          }
          return actual
        }
        const visible = (message: UserMessage) => {
          if (!owned.has(message)) return true
          const began = performance.now()
          try { return !closing && !signal.aborted && agent.session === session
            && modelRoleAllowed() && publication.proofCurrent() && active.snapshotAdmissible?.(agent, admittedStep, message) !== false }
          finally { recordStepTiming('handoff', performance.now() - began) }
        }
        // A surrounding listener and the native request preparation may both await
        // after our return. Snapshot candidates in the intact proposal are fenced again
        // when native copies the decision, and when it iterates to append messages.
        const fence = (prepared: UserMessage[]): UserMessage[] => {
          Object.defineProperties(prepared, {
            [Symbol.iterator]: { value: function* () {
              for (let index = 0; index < prepared.length; index++) {
                const message = prepared[index]!
                if (visible(message)) yield handoff(message)
              }
            } },
            // Observers may slice the admitted message list without materializing its iterator.
            slice: { value: (start?: number, end?: number) => fence(Array.prototype.slice.call(prepared, start, end)) },
          })
          return prepared
        }
        return { ...decision, ...(startsSeries ? { startsRequestSeries: true as const } : {}), get messages() {
          const prepared = entries.filter(visible).map(handoff)
          // Observe an exact native append even when an outer, lawful listener
          // copies this array without using its iterator. This is not publication proof.
          for (const message of prepared) if (owned.has(message) && immutableSnapshots.has(message) && !countedSnapshots.has(message)) {
            pendingSnapshotAppends.set(session, message)
          }
          return fence(prepared)
        } }
      } finally {
        recordStepTiming('plugin', handedToNative - began + performance.now() - returned)
        recordStepTiming('nativeExcluded', returned - handedToNative)
      }
    }, { prepend: true }))
    if (active.postExecute) disposers.push(ctx.on('tools/post-execute', async (exec, result, next) => {
      const decision = await next()
      if (!exec.agent || !isWorktreeCreationTool(exec.name)) return decision
      // A throwing post-execute listener replaces the native result — and every context
      // ferried through it — with a bare error, so this observation must never fail the
      // call. Aborts (including the post-program drain after a PTC run aborts) pass the
      // decision through unchanged.
      try {
        if (!await collaborationForAgent(exec.agent, exec.signal)) return decision
        await track(() => active.postExecute!(agentCaller(ctx, exec.agent), exec, result, admittedSteps.get(exec.agent!)))
        return decision
      } catch (error) {
        // Cancellation keeps the exact caller reason: swallowing an abort would misreport the
        // caller's own cancellation. Any other observer failure must not replace the native
        // result, which is why it is logged and passed through instead of rethrown.
        if (exec.signal.aborted) throw exec.signal.reason ?? error
        ctx.logger.warn('workflows-controls post-execute observation skipped', error)
        return decision
      }
    }))
    disposers.push(ctx.on('tools/post-execute', async (exec, result, next) => {
      const decision = await next()
      // Reading the audit does not itself constitute delivery activity or initialize an audit.
      if (!ledgerActive || !exec.agent || exec.name === 'workflows_audit') return decision
      try {
        const agent = exec.agent
        if (!await collaborationForAgent(agent, exec.signal)) return decision
        const owner = await ownerOf(agent.id)
        if (owner !== undefined) {
          const succeeded = !result.isError && decision.kind === 'accept'
          // Raw command arguments are intent, not proof of an effective grant. A confirmed
          // assignment can narrow descendants too; refresh on subsequent activity instead.
          if (succeeded && exec.name === 'workflows_assign' && jsonRecord(result.value)?.assignment === 'granted') assignmentCache = new WeakMap()
          const tickets = assignmentCache.get(agent) ?? []
          supervisionLedger.record({ ownerSessionId: owner, sessionId: agent.id, callId: exec.callId, rootCallId: exec.rootCallId, tool: exec.name, arguments: exec.arguments, succeeded, tickets })
          void track(() => maybeSupervise(owner, agent, AbortSignal.any([exec.signal, lifetime.signal]))).catch(error => ctx.logger('workflows-controls').warn('supervision audit skipped', error))
        }
      } catch (error) {
        // Ledger observation is an optional side effect; never replace the native result.
        ctx.logger('workflows-controls').warn('supervision ledger observation skipped', error)
      }
      return decision
    }))
    const toolAdmission = (agent: Agent, toolStep: NonNullable<ToolExecution['toolStep']>) => {
      // Native exposes exact step declarations; a PTC root exposes only run_code.
      // Its bindings use our per-Agent admission instead of a direct root lookup.
      const surface = hasVerifiedToolScope(agent) ? surfaces.get(agent) ?? noTools : noTools
      const definition = surface.names.includes('workflows_record') ? collaborationTools.get('workflows_record', agent) : undefined
      return { surface,
        pointer: definition !== undefined && (toolStep.declares(definition) || toolStep.declarations.some(tool => tool.name === 'run_code')) }
    }
    disposers.push(ctx.on('system-prompt/assemble', async (_assembly, { agent, modelSelection, signal, toolStep }, next) => {
      // Capture even if a separate native setting suppresses dynamic context.
      if (agent !== undefined && toolStep?.agent === agent && modelSelection !== undefined && signal !== undefined) {
        assembledAdmission.set(agent, { signal, ...toolAdmission(agent, toolStep) })
        await refreshTeamProof(agent, signal)
      }
      const accepted = await next()
      if (agent === undefined) return accepted
      const role = teamRoleText(agent, signal)
      // DSH evaluates context providers before the assembly waterfall, then refreshes them at request time.
      return role === '' ? accepted : { ...accepted, contexts: accepted.contexts.map(section =>
        section.name === TEAM_ROLE_SECTION ? { ...section, text: role } : section) }
    }, { prepend: true }))
    disposers.push(ctx.systemPrompt.context({ name: TEAM_ROLE_SECTION, order: 131,
      text: ({ agent, signal }) => agent === undefined ? '' : teamRoleText(agent, signal),
    }))
    if (active.context) disposers.push(ctx.systemPrompt.context({ name: 'workflows-controls', order: 130,
      text: ({ agent, modelSelection, signal, toolStep }) => {
        if (agent === undefined || modelSelection === undefined || signal === undefined || !hasVerifiedToolScope(agent)) return ''
        const pointer = toolStep?.agent === agent ? toolAdmission(agent, toolStep).pointer : pointerAdmission.get(agent) === signal
        // Same-step attempts refresh dynamic context without the ToolStep. They
        // retain its pointer decision and never borrow another signal's proof.
        return pointer ? active.context!(agentCaller(ctx, agent)) : ''
      },
    }))
    const observe = (event: HostEvent, parent?: string) => {
      const root = parent && ctx.agents.get(SessionId(parent))
      const observed = track(async () => {
        await active.observe(Object.freeze(event))
        if (root && surfaces.get(root)?.names.includes('workflows_responsibility') && liveScope(root) === root) {
          const session = root.session
          try {
            await delivery?.observe(agentCaller(ctx, root), lifetime.signal)
            // A pre-step can reach the registry while this exact CAS is pending,
            // even after its bounded wait. Re-read current permissions after commit;
            // never restore a cached grant or activate a receiver from an event.
            if (liveScope(root) === root && root.session === session && !surfaces.get(root)?.names.includes('workflows_responsibility')) {
              await refreshToolVisibility(root, lifetime.signal, undefined, false)
            }
          } catch { if (!closing) ctx.logger('workflows-controls').warn('Delivery run observation unavailable.') }
        }
      }).catch(error => ctx.logger('workflows-controls').warn(error))
      if (root && surfaces.get(root)?.names.includes('workflows_responsibility')) {
        const writes = observations.get(root) ?? new Set<Promise<void>>()
        observations.set(root, writes)
        writes.add(observed)
        void observed.then(() => writes.delete(observed), () => writes.delete(observed))
      }
    }
    // One wake event per new terminal-outcome item; the item stays in the counter until the
    // child runs again, its start edge arrives, or a late end arrives.
    forwardNativeStop = (stop, nativeAdmission) => { const { ownerSessionId, ...item } = stop; observe({ kind: 'native-stop', ownerSessionId, item, nativeAdmission }) }
    disposers.push(ctx.on('agent/status', ({ agent, status }) => {
      nativeCounter.status(agent, status)
      observe({ kind: 'agent-status', sessionId: agent.id, status, actualAgent: agent })
    }))
    disposers.push(ctx.on('agent/disposed', ({ agent }) => {
      editNotices.forget(agent)
      editScopes.delete(agent)
      nativeCounter.disposed(agent)
      teamBoards.delete(agent.session)
      skillScopes.delete(agent)
      persistentScopes.delete(agent)
      toolOwner.delete(agent)
      applyToolVisibility(agent, noTools)
      for (const [key, attempt] of noticeAttempts) if (attempt.actualAgent === agent) noticeAttempts.delete(key)
      return observe({ kind: 'agent-disposed', sessionId: agent.id, actualAgent: agent })
    }))
    disposers.push(ctx.on('subagent/start', info => {
      const agent = info.local ? ctx.agents.get(info.id) : undefined
      nativeCounter.start(String(info.id), info.local, agent, info.runId, info.parentSessionId)
      if (agent !== undefined) void track(() => refreshToolVisibility(agent, lifetime.signal))
        .catch(error => ctx.logger('workflows-controls').warn('team start tool refresh skipped', error))
      observe({ kind: 'subagent-start', sessionId: info.id, runId: info.runId, provider: info.provider, local: info.local, ...(agent ? { actualAgent: agent } : {}) }, info.parentSessionId)
    }))
    disposers.push(ctx.on('subagent/end', info => {
      const agent = info.local ? ctx.agents.get(info.id) : undefined
      nativeCounter.end(String(info.id), info.local, agent, info.stopReason, info.runId, info.parentSessionId)
      // The published end is forwarded even when this mount no longer holds the Agent (dispose or
      // registry loss). The runtime records it from durable owner facts or reports an explicit gap.
      observe({ kind: 'subagent-end', sessionId: info.id, runId: info.runId, provider: info.provider, local: info.local, stopReason: info.stopReason, ...(agent ? { actualAgent: agent } : {}) }, info.parentSessionId)
    }))
    const manager = options.workflowManager
    if (manager) {
      const roles = mountRoles(ctx, { manager, store: roleStore, useStore, track, lifetime: lifetime.signal,
        authoring: agent => {
          const entry = editScope(agent)
          if (entry && !entry.author) return () => { if (editScope(agent) === entry) entry.loaded = editGeneration }
          return undefined
        },
        persistent(scope) {
          const agent = liveScope(scope)
          return !!agent && persistentScopes.has(agent) && !!this.workspace(scope)
        },
        workspace(scope) {
          const agent = liveScope(scope)
          const workspace = agent && skillScopes.get(agent)
          return workspace && ctx.workspaceRegistry.get(WorkspaceId(workspace)) ? workspace : undefined
        },
        async authorize(agent, signal) {
          const stepKey = admittedSteps.get(agent)
          const cut = await readPreStepPolicy(agent, signal)
          if (!cut?.policy.skillsEnabled || cut.authoringSession || !cut.proofCurrent()) return
          return { workspace: cut.policy.controlWorkspaceId, current: cut.proofCurrent, persistent: cut.policy.persistentUse.allowed,
            recovery: cut.policy.recovery,
            events: () => options.eventReminders === true && cut.ownerSessionId === agent.id
              && agent.session.header.origin !== 'subagent' && fullCollaboration(cut.policy) && cut.policy.tools.record === true
              && pointerAdmission.get(agent) === signal && mayUseInstruments(agent, agent.id)
              && stepKey !== undefined && active.coordinatorAdmissible?.(agent, stepKey, signal) === true }
        },
      }, disposers)
      const permissions = new WeakMap<Agent, { signal: AbortSignal; originals: boolean; facts: boolean }>()
      const warn = () => ctx.logger('workflows-controls').warn('Delivery proof unavailable; no new authority inferred.')
      const optional = (m: UserMessage) => immutableSnapshots.has(m) && isOwnedSnapshot(m) && m.source.kind === 'workflows-controls'
        && m.source.sections[0]?.name === 'collaboration-instrument'
      const steps = deliverySteps(roles, async ({ agent, signal, step, turn }, hints, claimed, quiet) => {
        const allowed = permissions.get(agent)
        if (allowed?.signal !== signal || !(allowed.originals || allowed.facts && hints)) return
        const cut = await readPreStepPolicy(agent, signal)
        const authorized = () => !!cut && cut.ownerSessionId === agent.id && fullCollaboration(cut.policy)
          && cut.policy.tools.record === true && cut.proofCurrent() && !teamState(agent.id, agent.id)
        if (!authorized()) return
        const coordinator = (hints || quiet) && active.coordinatorAdmissible?.(agent, turn + ':' + step, signal) === true
        const proposal = await track(() => delivery!.propose(agentCaller(ctx, agent), signal, turn, allowed.originals,
          hints && allowed.facts && coordinator, claimed, quiet && coordinator && allowed.originals))
        if (!proposal || !authorized()) return
        return { ...proposal, valid: () => authorized() && proposal.valid() }
      }, optional, warn, options.eventReminders === true, sample => {
        ctx.logger('workflows-controls').info('delivery request change: %s', JSON.stringify(sample))
      }, message => ctx.get('tokenMeter')?.estimateMessage(message), ({ agent, signal }) => {
        const allowed = permissions.get(agent)
        return allowed?.signal === signal && allowed.facts
      })
      // The outer delivery middleware runs after the inner pre-step timer. Count even
      // empty batches. Thread time includes concurrent activity during awaits; it is
      // not an exclusive CPU attribution. No timer, session label or raw data retained.
      const threadTime = () => {
        try { const { user, system } = process.threadCpuUsage(); return (user + system) / 1000 }
        catch { return undefined }
      }
      const timedDelivery = async <T>(kind: 'deliveryPrepare' | 'deliveryRetry' | 'deliveryWitness', run: () => Promise<T>) => {
        const start = performance.now()
        const cpu = kind === 'deliveryPrepare' ? threadTime() : undefined
        try { return await run() }
        finally {
          const end = cpu === undefined ? undefined : threadTime()
          recordStepTiming(kind, performance.now() - start)
          if (cpu !== undefined && end !== undefined) recordStepTiming('deliveryThreadBusy', end - cpu)
        }
      }
      disposers.push(ctx.on('llm/stream', async function* (request, next) {
        if (!closing && request.sessionId && request.signal && isAgentLoopRequest(request)) {
          const agent = liveScope(ctx.agents.get(SessionId(request.sessionId)))
          if (agent) {
            try { await timedDelivery('deliveryWitness', () => track(() => steps.witness(agent, request.signal!, request.messages))) }
            catch { request.signal.throwIfAborted(); warn() }
          }
        }
        yield* next()
      }, { prepend: true }))
      disposers.push(ctx.on('agent/request-finish', async (position, next) => {
        const result = await next()
        if (result?.kind !== 'retry') return result
        const refresh = async () => {
          if (closing || position.signal.aborted || liveScope(position.agent) !== position.agent) return
          try { await timedDelivery('deliveryRetry', () => track(() => steps.retry(position))) }
          catch { position.signal.throwIfAborted(); warn() }
        }
        // A lowered-cap retry compacts after the discarded attempt is logged.
        // Recheck the actual post-compaction surface before the loop resends.
        if (result.beforeResend) return { ...result, beforeResend: async () => {
          await result.beforeResend!()
          await refresh()
        } }
        await refresh()
        return result
      }, { prepend: true }))
      type RoleStep = { agent: Agent; signal: AbortSignal; turn: number; step: number }
      const finish = async ({ agent, signal, turn, step }: RoleStep, messages: UserMessage[], claimed: UserMessage[]) => {
        const session = agent.session
        const plan = await timedDelivery('deliveryPrepare', () => steps.prepare({ agent, signal, turn, step }, messages, claimed))
        if (session instanceof NativeSession && session === agent.session) {
          const collaboration = pendingReplay.get(session)
          pendingReplay.set(session, { turn, step, run() {
            if (signal.aborted || agent.session !== session || liveScope(agent) !== agent) return
            if (collaboration?.turn === turn && collaboration.step === step) collaboration.run()
            plan.publish()
          } })
        }
        return plan
      }
      // In rc.2 a permanent prepend listener can itself be wrapped. Install a
      // single-use observer at actual ToolStep assembly, outside all pre-registered
      // middleware. Neither step/start nor the inner enter proves the final batch.
      const finalizing = new WeakMap<RoleStep, Set<UserMessage>>()
      const waiting = new Map<Agent, () => void>()
      disposers.push(() => { for (const clear of waiting.values()) clear() })
      disposers.push(ctx.on('system-prompt/assemble', async (_, { agent, signal, toolStep, modelSelection }, next) => {
        const assembly = await next()
        if (!agent || !modelSelection || !signal || signal.aborted || toolStep?.agent !== agent || agent.status !== 'running'
          || liveScope(agent) !== agent) return assembly
        const session = agent.session
        // A cold or remounted Session can retain an event from an earlier opt-in.
        permissions.delete(agent)
        const names = surfaces.get(agent)?.names ?? []
        const enabled = names.includes('workflows_inbox') || names.includes('workflows_responsibility')
        if (enabled) {
          const sdk = assembly.sections.find(section => section.name === 'tools:sdk' && !section.retire)
          const bindings = sdk && toolStep.declarations.some(tool => tool.name === 'run_code') ? declaredBindings(sdk.text) : undefined
          const offered = (key: string) => {
            const definition = collaborationTools.get(key, agent)
            return !!definition && names.includes(key) && (toolStep.declares(definition) || bindings?.has(key) === true)
          }
          if (offered('workflows_record')) permissions.set(agent, { signal, originals: offered('workflows_inbox'), facts: offered('workflows_responsibility') })
        }
        if (!(session instanceof NativeSession) || !enabled && !options.eventReminders && !roles.needsReplay(session) && !hasDeliverySurface(session)) return assembly
        waiting.get(agent)?.()
        const remove = ctx.on('agent/pre-step', async (position, next) => {
          if (position.agent !== agent || position.signal !== signal || agent.session !== session) return next()
          clear()
          const previous = session.requestHeader()?.config
          if (previous && (previous.model !== modelSelection.model || previous.provider !== modelSelection.provider)) {
            roles.beforeRouteChange(session, position.turn, position.step)
          }
          const claimed = options.eventReminders === true || enabled ? position.messages.slice() : []
          const verified = new Set<UserMessage>()
          finalizing.set(position, verified)
          try {
            const decision = await next()
            // A direct enter without next still needs replay withdrawal, but has
            // no verified inner batch from which to issue a new reminder.
            if (decision.kind === 'enter' && !signal.aborted && liveScope(agent) === agent && agent.session === session) {
              const plan = await finish(position, decision.messages, claimed.filter(message => verified.has(message)))
              const batch = plan.shed ? decision.messages.filter(message => !optional(message)) : decision.messages
              if (plan.handoff && !closing && !signal.aborted && liveScope(agent) === agent && agent.session === session
                && permissions.get(agent)?.originals && plan.valid?.()) {
                return { ...decision, messages: plan.handoff.apply(batch) }
              }
              if (plan.shed) return { ...decision, messages: batch }
            }
            return decision
          } finally { finalizing.delete(position) }
        }, { prepend: true })
        const clear = () => { remove(); waiting.delete(agent); signal.removeEventListener('abort', clear) }
        waiting.set(agent, clear)
        signal.addEventListener('abort', clear, { once: true })
        return assembly
      }, { prepend: true }))
      disposers.push(ctx.on('agent/pre-step', async (position, next) => {
        const { agent, signal } = position
        await manager.begin(workflows, agent, signal)
        const decision = await next()
        if (closing || decision.kind === 'reject') return decision
        const accepted = await withWorkflowIdentity(ctx, manager, workflows, agent, signal, decision)
        if (accepted.kind === 'reject') return accepted
        const verified = finalizing.get(position)
        if (verified) for (const message of accepted.messages) verified.add(message)
        else if ((await finish(position, accepted.messages, [])).shed) {
          return { ...accepted, messages: accepted.messages.filter(message => !optional(message)) }
        }
        return accepted
      }, { prepend: true }))
      const idle = (agent: Agent) => {
        steps.end(agent); permissions.delete(agent); waiting.get(agent)?.()
        const current = ctx.agents.get(agent.id)
        if (current !== undefined && current !== agent && current.status === 'running') return
        manager.idle(agent.id, runningFamily)
      }
      disposers.push(ctx.on('agent/status', ({ agent, status }) => { if (status === 'idle') idle(agent) }))
      disposers.push(ctx.on('agent/disposed', ({ agent }) => idle(agent)))
    }
    ctx.effect(() => dispose)
    await refreshDeliveryScopes(ctx.agents.list())
    resolveNotificationObserverReady()
    return { service, ports, workflows, dispose, skillsEnabledForScope: async (scope, signal) => {
      const agent = liveScope(scope)
      if (agent === undefined) return false
      const policy = await readSessionPolicy(agent.id, signal)
      return liveScope(scope) === agent && policy?.skillsEnabled === true
    } }
  } catch (error) { await dispose(); throw error }
}
