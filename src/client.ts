import { createElement as h, Fragment, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { ReactElement, ChangeEvent, SetStateAction, SyntheticEvent } from 'react'
import type { Context } from '@deepseek-ai/cordis'
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { Button, Checkbox, Input, CodeBlock, DisclosureRow, IconSparkleRegular, JsonBlock } from '@deepseek-ai/dsh-client-ui-primitives'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { PluginConfigViewProps } from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type { SidebarRightTabDefinition } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import type { ToolCallViewProps } from '@deepseek-ai/dsh-client-ui-tool/client'
import type {} from '@deepseek-ai/dsh-api-gateway/client'
import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol'
import { useAuthoringStatus, WorkflowSettingsPanel } from './client-workflows.js'
import { categories, categoryHints, moveInNavigation, settingLabel, SettingsNavigation, settingsStyles, workspaceTitles, type Category } from './client-settings-navigation.js'
import { DeliveryPanel, DeliveryPolicySettings, DeliverySettings, DeliverySelector, InboxRoute, deliveryEligible, hasDelivery, operationId as newOperationId } from './client-delivery.js'
import { InboxSettingsCard, useSettingsConnection } from './client-delivery-settings.js'
import { LoaderSettings, impactOf } from './client-loader.js'
import type { LoaderImpact } from './controls/remote-contract.js'
import { NativeSubagentTree, createSubagentNavigationSource } from './client-subagents.js'
import { CompactInputProgress, teamDeliveryText, teamInputHint, teamMemberCountText, useInputProgress } from './client-input-progress.js'
import { DeliveryRows, deliveryBlue, deliveryStatus, isDeliveryFilter, mappedLabel, mappedCounts, openDeliveryDocument, type OpenSource } from './client-delivery-map.js'
import { decisionSettings, InputOverview, inputWindow, overviewStyle, recordCounts, type WindowLabel } from './client-input-overview.js'
import type { InputProgressChoice } from './client-input-progress.js'
import { countTaskMarkers, taskGeneration, taskHandle, readTaskMarker, taskMarkerLabel, workflowReferenceSummaryLine } from './client-task-progress.js'
import { type DecisionText, OwnerDecisionPolicyPanel, installRecommendationPolicy, DecisionRecommendationProvenance } from './client-recommendation-policy.js'
import type { RecommendationRemote } from './controls/recommendation-contract.js'
import { BrowserNotificationPreferencesPanel, DecisionNotifications, notificationScope } from './client-notifications.js'
import { hasDisabledSkillUses, parsePolicyIntent, parsePolicySnapshot, policyPatch, protectSkillsTransition, resolvePolicy, FEATURE_NAMES, DISPLAY_NAMES, TOOL_NAMES } from './controls/policy.js'
import type { EffectivePolicy, PolicyField, PolicyIntent, PolicySnapshot, ToolName } from './controls/policy.js'
import { ownSupervisionLeaf, parseSupervisionConfigSnapshot, resolveSupervisionSettings, setSupervisionLeaf, supervisionIntentOf } from './controls/supervision-config.js'
import type { SupervisionConfigIntent, SupervisionConfigSnapshot, SupervisionField, SupervisionSettings } from './controls/supervision-config.js'
import { parseSupervisionDocument } from './controls/supervision-audit.js'
import { waitForAbort } from './controls/read-wait.js'
import type { SupervisionEpisode } from './controls/supervision-audit.js'
import type { InstrumentCurrentTaskReference, InstrumentDecisionTime, InstrumentSnapshot } from './controls/instruments.js'
import type { DecisionRecord, InstrumentCommand } from './controls/instrument-state.js'
import { decisionResultText } from './controls/decision-result.js'
import type { WindowSnapshot } from './controls/windows.js'
import type { WorktreeBindingCurrent } from './controls/worktree-bindings.js'
import type { WorktreeObservationView } from './controls/worktree-observations.js'
import type { NativeExecutionView } from './controls/native-executions.js'
import { REMOTE_CONTRIBUTION, parseHostJson, parsePolicyGrants, SUMMARY_BATCH_LIMIT, SUMMARY_RESPONSE_LIMIT, parseSessionSummaryBatch, parseSessionSummaryRequest, parseObservedSessionEnvelope, parseTeamSummary } from './controls/remote-contract.js'
import type { ControlsRemote as HostControlsRemote, HostJson, HostCaller, InputProgress, InputTaskProgressCounts, NativeStopRow, PolicyGrants, RuntimeSnapshot, SessionSummary, SessionSummaryBatch, ObservedSessionRequest } from './controls/remote-contract.js'

export const PACKAGE_NAME = '@lmgatex/dsh-workflows'
export const TAB_KIND = 'workflows-collaboration'
export const TAB_ID = PACKAGE_NAME + ':collaboration'
export const ROW_KEY = PACKAGE_NAME + '#dsh-workflows'
export const OWN_TOOL_NAMES = ['workflows_record', 'workflows_window', 'workflows_resource', 'workflows_controls', 'workflows_assign', 'workflows_history', 'workflows_worktree', 'workflows_delegate', 'workflows_audit', 'workflows_decision', 'workflows_team'] as const
export const UNSUPPORTED_SEATS = Object.freeze([
  { key: 'secondary-header', reason: 'No additive full-width secondary session header slot.' },
  { key: 'persistent-session-list-badge', reason: 'Native leading decoration is idle-only; hover detail is hover-only.' },
  { key: 'background-tab-open', reason: 'Native openTab selects and expands; no background/no-focus option.' },
])

export interface CapabilityView { readonly key: string; readonly status: string; readonly reason: string | null }
export interface WorkspaceChoice { readonly workspaceId: string; readonly label: string; readonly verified: boolean; readonly sessionTitles?: Record<string, string>; readonly sessionIds: readonly string[] | null }
type RecoveryReason = 'compression' | 'unknown' | 'cooldown' | 'debt' | 'cost' | 'profitable' | 'none'
export type ClientSessionSnapshot = RuntimeSnapshot & { readonly recoveryReason?: RecoveryReason }
type RemoteProjection<T> = { [K in keyof T]: NonNullable<T[K]> extends (...args: infer A) => Promise<infer R> ? (...args: A) => Promise<RemoteResult<R>> : never }
export type ControlsRemote = RemoteProjection<HostControlsRemote>
export type DeliveryConnection = { deliveryGeneration?: { getSnapshot(): unknown; subscribe(fn: () => void): () => void } | undefined }

function object(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected a record from the Host')
  return value as Record<string, unknown>
}
function nonempty(value: unknown): string { if (typeof value !== 'string' || !value.trim()) throw new Error('Host identity is unavailable'); return value }
function remoteValue<T>(result: RemoteResult<T>): T { if (!result.ok) throw result.error; return result.value }
function errorText(error: unknown): string { return error instanceof Error ? error.message : String(error) }

/** Additional UI boundary check: an arriving result must belong to the requested Session. */
export function decodeSession(value: unknown, sessionId: string): ClientSessionSnapshot {
  const parsed = parseHostJson(value)
  const raw = object(parsed)
  if (raw.sessionId !== sessionId) throw new Error('Session snapshot belongs to a different caller Session')
  const caller = object(raw.caller)
  nonempty(caller.principalId)
  if ((caller.kind !== 'user' && caller.kind !== 'agent') || (caller.kind === 'user' ? caller.sessionId !== null : caller.sessionId !== sessionId)) throw new Error('Host caller identity is inconsistent')
  parsePolicyGrants(raw.policyGrants)
  const instance = object(raw.instance)
  nonempty(instance.instrumentInstanceId); nonempty(instance.ownerSessionId); nonempty(instance.controlWorkspaceId)
  const team = parseTeamSummary(raw.team, true)
  if (team?.role === 'lead' && sessionId !== instance.ownerSessionId || team?.role === 'member' && sessionId === instance.ownerSessionId) throw new Error('Team role and session identity disagree')
  const policy = object(raw.policy)
  if (policy.controlWorkspaceId !== instance.controlWorkspaceId) throw new Error('Policy and instance workspace disagree')
  if (policy.decisionOnly !== undefined && typeof policy.decisionOnly !== 'boolean') throw new Error('Collaboration mode is unavailable')
  const display = object(policy.display); object(policy.features); const capacities = object(policy.windows)
  for (const key of DISPLAY_NAMES) if (typeof display[key] !== 'boolean') throw new Error('Display policy is unavailable')
  for (const key of ['ticketWindowSize', 'runningSubagentLimit']) { const value = capacities[key]; if (value !== null && (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1)) throw new Error('Window capacity is unavailable') }
  for (const key of ['records', 'windows'] as const) {
    if (raw[key] === null) continue
    const child = object(raw[key]); const bound = object(child.instance)
    if (bound.instrumentInstanceId !== instance.instrumentInstanceId || bound.ownerSessionId !== instance.ownerSessionId) throw new Error('Instrument snapshot belongs to a different instance')
  }
  if (!Array.isArray(raw.resources) || !Array.isArray(raw.capabilities) || !Array.isArray(raw.health)) throw new Error('Host snapshot sections are unavailable')
  return parsed as unknown as ClientSessionSnapshot
}

export type Observation<T> =
  | { readonly status: 'unknown'; readonly value: null; readonly error: string | null }
  | { readonly status: 'ready'; readonly value: T; readonly error: null }

/** Document visibility is a polling hint, not a claim about row viewport visibility. */
function documentHidden(): boolean { return typeof document !== 'undefined' && document.visibilityState === 'hidden' }
const FULL_READ_DEADLINE_MS = 10_000
const FULL_READ_TIMEOUT: Observation<ClientSessionSnapshot> = Object.freeze({ status: 'unknown', value: null, error: 'Session read timed out' })
const FULL_READ_PENDING: Observation<ClientSessionSnapshot> = Object.freeze({ status: 'unknown', value: null, error: 'Session read transport is still pending' })
const FULL_CONFIRMATION_EXPIRED: Observation<ClientSessionSnapshot> = Object.freeze({ status: 'unknown', value: null, error: 'Session confirmation expired' })
const FULL_READ_INVALIDATED: Observation<ClientSessionSnapshot> = Object.freeze({ status: 'unknown', value: null, error: null })
const FULL_READ_TEMPORARY: Observation<ClientSessionSnapshot> = Object.freeze({ status: 'unknown', value: null, error: 'Session transport is temporarily unavailable' })
function isTemporaryFullRead(observation: Observation<ClientSessionSnapshot>): boolean {
  return observation === FULL_READ_TEMPORARY || observation === FULL_READ_TIMEOUT || observation === FULL_READ_PENDING || observation === FULL_CONFIRMATION_EXPIRED
}
function isTemporaryFullTransport(error: unknown, observed: boolean): boolean {
  // DSH Web folds carrier failures and unrelated failures into gateway/internal.
  // Match only its known per-endpoint HTTP unavailability, never raw errors,
  // HTTP authentication failures, protocol faults, or Host error text.
  const endpoint = 'workflowsControls/' + (observed ? 'readObservedSession' : 'readSession')
  return error !== null && typeof error === 'object' && 'code' in error && error.code === 'gateway/internal' && 'message' in error
    && [502, 503, 504].some(status => error.message === `client api: ${endpoint} failed: transport failure for /api/${endpoint}: HTTP ${status}`)
}
type FullObservationRead = (request: ObservedSessionRequest, signal: AbortSignal) => Promise<RemoteResult<unknown>>
const MAX_FULL_FLIGHTS = 64
interface InputReadIdentity { readonly identity: string; readonly scope: 'instance' | 'assignment' | null }
interface InputReadTarget extends InputReadIdentity { readonly summary: SummaryObserver }
function sameInputTarget(a: InputReadIdentity | undefined, b: InputReadIdentity | undefined): boolean {
  return a?.identity === b?.identity && (a?.scope == null || b?.scope == null || a.scope === b.scope)
}
function fullInputTarget(view: ClientSessionSnapshot): InputReadIdentity {
  return { identity: summaryReadingIdentity(view), scope: inputRecords(view)?.summary.countingScope ?? null }
}
function summaryInputIdentity(summary: SessionSummary): InputReadIdentity {
  return { identity: summaryReadingIdentity(summary), scope: summary.records?.summary.countingScope ?? null }
}
function provesInputTarget(proof: InputReadIdentity | undefined, target: InputReadIdentity): boolean {
  return proof?.identity === target.identity && (target.scope === null || proof.scope === target.scope)
}
function matchesInputRead(view: ClientSessionSnapshot, target: InputReadTarget): boolean {
  return sameInputTarget(fullInputTarget(view), target) && view.policy.collaborationEnabled === true && view.policy.display.inputSummary
}
/** Per-Session, mounted-only observation. It never creates an instance or wakes a model. */
export class SessionObserver {
  private state: Observation<ClientSessionSnapshot> = { status: 'unknown', value: null, error: null }
  private readonly listeners = new Set<() => void>()
  private holds = 0
  private generation = 0
  private timer: ReturnType<typeof setTimeout> | undefined
  private closed = false
  private controller: AbortController | undefined
  private lastPolicy: EffectivePolicy | null = null
  private deadline: number | undefined
  private confirmation: { readonly token: string | null; readonly until: number } | undefined
  private expirationTimer: ReturnType<typeof setTimeout> | undefined
  private observedUnavailable = false
  private inFlight = 0
  private cancelSlotRetry: (() => void) | undefined
  private retryOnSettlement = false
  private hiddenPollDue: number | undefined
  private readonly inputWitnesses = new Map<() => InputReadTarget | undefined, () => void>()
  private inputProof: InputReadTarget | undefined
  private inputGoal: InputReadTarget | undefined
  private requestTarget: InputReadIdentity | undefined
  get pending(): number { return this.inFlight }
  getDisplay = (): EffectivePolicy['display'] | undefined => this.lastPolicy?.display
  constructor(readonly sessionId: string, private readonly read: (sessionId: string, signal?: AbortSignal) => Promise<RemoteResult<unknown>>, private readonly intervalMs = 5000,
    private readonly takeReadSlot: () => (() => void) | undefined = () => () => {},
    private readonly waitForReadSlot?: (retry: () => void) => () => void,
    private readonly getSummary?: () => Observation<SessionSummary> | undefined, private readonly readObserved?: FullObservationRead) {}
  // Wall time also catches suspension, before the browser has delivered delayed timer callbacks.
  getSnapshot = (): Observation<ClientSessionSnapshot> => {
    const now = Date.now()
    if (this.deadline !== undefined && now >= this.deadline) return FULL_READ_TIMEOUT
    return this.confirmation !== undefined && now >= this.confirmation.until ? FULL_CONFIRMATION_EXPIRED : this.state
  }
  pendingInput = (): InputReadIdentity | undefined => this.deadline === undefined || Date.now() < this.deadline ? this.inputGoal : undefined
  subscribe = (listener: () => void): (() => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }
  retain = (): (() => void) => {
    if (this.closed) throw new Error('Session observer has been disposed')
    if (this.holds++ === 0) { this.inputGoal = this.currentInputTarget(); this.publish(SESSION_UNKNOWN); void this.refresh() }
    let released = false
    return () => {
      if (released || this.closed) return
      released = true
      if (--this.holds !== 0) return
      this.cancelRead(); this.clearTimer(); this.clearConfirmation(); this.inputGoal = this.requestTarget = undefined; this.state = SESSION_UNKNOWN
    }
  }
  /** Joined by authorized input seats; all lazy handles for this Session share the target. */
  watchInput(summary: SummaryObserver, identity: string, version: string | undefined): () => void {
    const witness = (): InputReadTarget | undefined => {
      const target = verifiedInputTarget(summary, this.sessionId)
      // Only a still-mounted seat for this precise presentation can request
      // a full read. An old reader must not start one for its replacement.
      return target?.identity === identity && (version === undefined || summary.getCurrentVersion() === version) ? target : undefined
    }
    const update = () => this.reconcileInput()
    const unsubscribe = summary.subscribe(update)
    this.inputWitnesses.set(witness, unsubscribe)
    update()
    return () => { if (this.inputWitnesses.delete(witness)) { unsubscribe(); update() } }
  }
  private currentInputTarget(): InputReadTarget | undefined {
    for (const witness of this.inputWitnesses.keys()) { const target = witness(); if (target !== undefined) return target }
    return undefined
  }
  private reconcileInput(): void {
    const target = this.currentInputTarget(), previous = this.inputProof
    this.inputProof = target
    if (this.closed || this.holds === 0 || sameInputTarget(previous, target) && !(previous?.scope == null && target?.scope != null)) return
    if (target === undefined) {
      // Losing only input display does not revoke an otherwise authorized
      // reading already shared by independently gated seats such as Header.
      if (this.inputGoal !== undefined && !this.currentGoal(this.inputGoal)) {
        // This call was superseded before a new seat bound its witness; it is
        // not a rejected response for the newly verified reader.
        this.inputGoal = undefined; this.cancelRead(); this.publish(SESSION_UNKNOWN); this.arm()
      }
      return
    }
    const state = this.getSnapshot()
    const sameReader = state.status === 'ready' && sameInputTarget(fullInputTarget(state.value), target)
    if (sameReader && matchesInputRead(state.value, target)) {
      // A matching full-first result is already usable. Fence a still-running
      // older/unproved observation without discarding B or starting another read.
      if (this.controller !== undefined && !provesInputTarget(this.requestTarget, target)) {
        this.inputGoal = undefined; this.cancelRead(); this.arm(); this.notify()
      }
      return
    }
    // An empty full cache proves nothing about the caller of its first flight.
    // Join only when the summary at dispatch proved the requested reader/scope.
    if (this.controller !== undefined && !this.controller.signal.aborted && Date.now() < (this.deadline ?? 0)
      && provesInputTarget(this.requestTarget, target)) {
      this.inputGoal = target
      if (sameReader) this.notify(); else this.publish(SESSION_UNKNOWN)
      return
    }
    if (provesInputTarget(this.inputGoal, target)) return
    this.inputGoal = target
    // Input-only policy lag does not revoke an authorized same-reader snapshot
    // from Header/Details. The input seat independently observes its pending read.
    void this.refresh(!sameReader)
  }
  private currentGoal(goal: InputReadTarget): boolean {
    return sameInputTarget(goal, verifiedInputTarget(goal.summary, this.sessionId, false))
  }
  catchUpVisible = (): void => {
    if (this.holds > 0 && this.hiddenPollDue !== undefined && Date.now() >= this.hiddenPollDue
      && this.controller === undefined && this.cancelSlotRetry === undefined && !this.retryOnSettlement) void this.refresh(false, true)
  }
  refresh = async (invalidate = false, renewOnly = false): Promise<void> => {
    if (this.closed || this.holds === 0) return
    if (invalidate) this.publish(FULL_READ_INVALIDATED)
    else if (this.deadline !== undefined && Date.now() >= this.deadline) this.publish(FULL_READ_TIMEOUT)
    else if (this.confirmation !== undefined && Date.now() >= this.confirmation.until) this.publish(FULL_CONFIRMATION_EXPIRED)
    this.clearTimer(); this.cancelRead()
    const generation = this.generation
    if (this.inputGoal !== undefined && !this.currentGoal(this.inputGoal)) this.inputGoal = undefined
    // A superseding read can recover from one parked call, but abort/deadline is not
    // physical settlement. Retain that slot until the underlying transport finishes.
    const localSlot = this.inFlight < 2
    const releaseSlot = localSlot ? this.takeReadSlot() : undefined
    if (releaseSlot === undefined) {
      if (localSlot) this.cancelSlotRetry = this.waitForReadSlot?.(() => { void this.refresh(invalidate, renewOnly) })
      this.retryOnSettlement = !localSlot && this.inputGoal !== undefined
      // Routine capacity wait is not loss of the current cut. Its original
      // expiry timer stays armed; invalidation or an unproved read still fails closed.
      const waitingOnCurrent = renewOnly && !invalidate && this.confirmation !== undefined && this.state.status === 'ready'
      if (this.inputGoal === undefined && !waitingOnCurrent) this.publish(FULL_READ_PENDING); else this.notify()
      if (this.cancelSlotRetry === undefined && !this.retryOnSettlement) this.arm()
      return
    }
    this.inFlight++
    const complete = () => { this.inFlight--; releaseSlot(); if (this.retryOnSettlement) void this.refresh() }
    const request = new AbortController(); this.controller = request
    const summary = this.getSummary?.()
    this.requestTarget = summary !== undefined && permitsCollaboration(summary, this.sessionId) ? summaryInputIdentity(summary.value) : this.currentInputTarget()
    const deadline = Date.now() + FULL_READ_DEADLINE_MS, timeout = new Error('Session read timed out')
    this.deadline = deadline
    const timer = setTimeout(() => request.abort(timeout), FULL_READ_DEADLINE_MS)
    const current = () => generation === this.generation && !this.closed && this.holds > 0
    const observe = this.observedUnavailable ? undefined : this.readObserved
    const baseline = this.state.status === 'ready' && (this.requestTarget === undefined || sameInputTarget(fullInputTarget(this.state.value), this.requestTarget))
      ? this.confirmation : undefined
    const known = baseline?.token ?? undefined
    let conditional = observe !== undefined, retryWithoutBaseline = false
    try {
      const flight = (async () => {
        if (observe !== undefined) {
          const result = await observe({ sessionId: this.sessionId, ...(known === undefined ? {} : { token: known }) }, request.signal)
          if (result.ok || !['gateway/invocation-unavailable', 'gateway/method-unavailable'].includes(result.error.code)) return result
          // Only an unavailable endpoint (not denial, malformed data or carrier
          // failure) means old Remote. Never dispatch after cancellation/deadline.
          request.signal.throwIfAborted()
          if (!current() || Date.now() >= deadline) throw timeout
          conditional = false; this.observedUnavailable = true
        }
        return this.read(this.sessionId, request.signal)
      })()
      void flight.then(complete, complete)
      if (this.inputGoal !== undefined) this.notify()
      const result = await waitForAbort(request.signal, () => flight)
      if (!current()) return
      if (Date.now() >= deadline) throw timeout
      let value: ClientSessionSnapshot, token: string | null = null, unchanged = false
      if (conditional) {
        const receipt = parseObservedSessionEnvelope(remoteValue(result))
        if (receipt.sessionId !== this.sessionId) throw new Error('Full observation belongs to a different Session')
        token = receipt.token
        if (receipt.status === 'unchanged') {
          if (known === undefined || receipt.token !== known || baseline === undefined) throw new Error('Full observation has no matching baseline')
          if (Date.now() >= baseline.until) {
            this.publish(FULL_CONFIRMATION_EXPIRED); retryWithoutBaseline = true; return
          }
          if (this.confirmation !== baseline || this.state.status !== 'ready') throw new Error('Full observation has no current baseline')
          value = this.state.value; unchanged = true
        } else value = decodeSession(receipt.snapshot, this.sessionId)
      } else value = decodeSession(remoteValue(result), this.sessionId)
      if (Date.now() >= deadline) throw timeout
      this.deadline = undefined
      if (this.inputGoal !== undefined && (!this.currentGoal(this.inputGoal) || !sameInputTarget(fullInputTarget(value), this.inputGoal))) {
        this.publish(FULL_INPUT_UNVERIFIED)
        return
      }
      this.lastPolicy = value.policy
      if (conditional) this.confirm(token); else this.clearConfirmation()
      if (!unchanged || !renewOnly) this.publish({ status: 'ready', value, error: null })
    } catch (error) {
      if (!current()) return
      this.deadline = undefined
      this.publish(this.inputGoal !== undefined && !this.currentGoal(this.inputGoal) ? FULL_INPUT_UNVERIFIED
        : error === timeout || request.signal.reason === timeout ? FULL_READ_TIMEOUT
          : isTemporaryFullTransport(error, conditional) ? FULL_READ_TEMPORARY : { status: 'unknown', value: null, error: errorText(error) })
    } finally {
      clearTimeout(timer)
      if (current() && retryWithoutBaseline) {
        this.controller = undefined; this.deadline = undefined
        void this.refresh()
      } else if (current()) {
        const finishedInput = this.inputGoal !== undefined
        this.inputGoal = this.requestTarget = undefined; this.controller = undefined; this.arm()
        if (finishedInput) this.notify()
      }
    }
  }
  dispose(): void {
    this.closed = true; this.cancelRead(); this.holds = 0; this.clearTimer(); this.clearConfirmation()
    for (const unsubscribe of this.inputWitnesses.values()) unsubscribe()
    this.inputWitnesses.clear(); this.state = { status: 'unknown', value: null, error: 'Observer disposed' }; this.listeners.clear()
  }
  private cancelRead(): void {
    this.generation++; this.controller?.abort(); this.controller = undefined; this.deadline = undefined
    this.cancelSlotRetry?.(); this.cancelSlotRetry = undefined; this.retryOnSettlement = false
  }
  private clearConfirmation(): void {
    if (this.expirationTimer !== undefined) clearTimeout(this.expirationTimer)
    this.expirationTimer = undefined; this.confirmation = undefined
  }
  private pollDelay(): number { return documentHidden() ? Math.max(this.intervalMs * 4, 30_000) : this.intervalMs }
  private confirm(token: string | null): void {
    this.clearConfirmation()
    const confirmation = { token, until: Date.now() + Math.max(0, this.pollDelay()) + FULL_READ_DEADLINE_MS }
    this.confirmation = confirmation
    const expire = (): void => {
      if (this.confirmation !== confirmation) return
      const remaining = confirmation.until - Date.now()
      if (remaining > 0) { this.expirationTimer = setTimeout(expire, remaining); return }
      this.publish(FULL_CONFIRMATION_EXPIRED)
    }
    this.expirationTimer = setTimeout(expire, confirmation.until - Date.now())
  }
  private arm(): void {
    if (this.closed || this.holds === 0 || this.intervalMs <= 0) return
    // Tab visibility is a polling hint, never a claim about viewport visibility.
    const delay = this.pollDelay()
    this.hiddenPollDue = delay > this.intervalMs ? Date.now() + this.intervalMs : undefined
    this.timer = setTimeout(() => { void this.refresh(false, true) }, delay)
  }
  private clearTimer(): void { if (this.timer !== undefined) clearTimeout(this.timer); this.timer = undefined; this.hiddenPollDue = undefined }
  private notify(): void { for (const listener of this.listeners) listener() }
  private publish(state: Observation<ClientSessionSnapshot>): void { if (state.status !== 'ready') this.clearConfirmation(); this.state = state; this.notify() }
}

export type SessionObservation = Pick<SessionObserver, 'sessionId' | 'getSnapshot' | 'getDisplay' | 'subscribe' | 'retain' | 'refresh'>
const SESSION_UNKNOWN: Observation<ClientSessionSnapshot> = Object.freeze({ status: 'unknown', value: null, error: null })
const FULL_INPUT_UNVERIFIED: Observation<ClientSessionSnapshot> = Object.freeze({ status: 'unknown', value: null, error: 'Input reading proof no longer matches' })
// Only registry-created lazy handles may share a lifetime. Weak keys neither retain
// Sessions nor add a second handle cache; each handle still reacquires the live entry.
const observationDomains = new WeakMap<object, object>()
const inputNotPending = (): undefined => undefined
const inputObservationPorts = new WeakMap<SessionObservation, { watch(summary: SummaryObserver, identity: string, version: string | undefined): () => void; pending(): InputReadIdentity | undefined }>()
interface FullCacheEntry { readonly observer: SessionObserver; active: number; idleSince: number }
/** Faces carry lazy handles, never bare evictable observers. A render-to-effect gap and
 * even a previously evicted native face can reacquire the single current Session entry.
 * TTL is checked on registry activity; the last full holder already clears its snapshot.
 * Only transient UI metadata is evicted, never durable records or model consumption. */
export class SessionObserverCache {
  private readonly entries = new Map<string, FullCacheEntry>()
  private closed = false
  private pending = 0
  private readonly waiting = new Set<() => void>()
  private readonly visibilityDocument = typeof document === 'undefined' ? undefined : document
  private readonly onVisibility = (): void => {
    if (!documentHidden()) for (const entry of this.entries.values()) entry.observer.catchUpVisible()
  }
  private takeReadSlot = (): (() => void) | undefined => {
    if (this.pending >= MAX_FULL_FLIGHTS) return undefined
    this.pending++
    return () => {
      this.pending--
      const next = this.waiting.values().next().value
      if (next !== undefined) { this.waiting.delete(next); next() }
    }
  }
  private waitForReadSlot = (retry: () => void): (() => void) => {
    this.waiting.add(retry)
    return () => { this.waiting.delete(retry) }
  }
  constructor(private readonly read: (sessionId: string, signal?: AbortSignal) => Promise<RemoteResult<unknown>>, private readonly intervalMs = 5000,
    private readonly idleTtlMs = 60_000, private readonly maxIdle = 64,
    private readonly getSummary?: (sessionId: string) => Observation<SessionSummary>, private readonly readObserved?: FullObservationRead) { this.visibilityDocument?.addEventListener('visibilitychange', this.onVisibility) }
  get size(): number { return this.entries.size }
  observe(sessionId: string): SessionObservation {
    nonempty(sessionId)
    const acquire = (action: (observer: SessionObserver) => () => void): (() => void) => {
      if (this.closed) throw new Error('Session observer cache has been disposed')
      this.prune()
      let entry = this.entries.get(sessionId)
      if (entry === undefined) {
        const observer = new SessionObserver(sessionId, this.read, this.intervalMs, this.takeReadSlot, this.waitForReadSlot, () => this.getSummary?.(sessionId), this.readObserved)
        entry = { observer, active: 0, idleSince: Date.now() }; this.entries.set(sessionId, entry)
      }
      entry.active++
      const cleanup = action(entry.observer), held = entry
      let released = false
      return () => { if (released) return; released = true; cleanup(); if (--held.active === 0) held.idleSince = Date.now(); this.prune() }
    }
    const handle: SessionObservation = { sessionId,
      getSnapshot: () => this.entries.get(sessionId)?.observer.getSnapshot() ?? SESSION_UNKNOWN,
      getDisplay: () => this.entries.get(sessionId)?.observer.getDisplay(),
      subscribe: listener => acquire(observer => observer.subscribe(listener)), retain: () => acquire(observer => observer.retain()),
      refresh: async () => { await this.entries.get(sessionId)?.observer.refresh() },
    }
    observationDomains.set(handle, this)
    inputObservationPorts.set(handle, { watch: (summary, identity, version) => acquire(observer => observer.watchInput(summary, identity, version)),
      pending: () => this.entries.get(sessionId)?.observer.pendingInput() })
    return handle
  }
  refreshAll(invalidate = false): void { for (const entry of this.entries.values()) if (entry.active > 0) void entry.observer.refresh(invalidate) }
  dispose(): void {
    if (this.closed) return
    this.closed = true; this.visibilityDocument?.removeEventListener('visibilitychange', this.onVisibility); this.waiting.clear()
    for (const entry of this.entries.values()) entry.observer.dispose()
    this.entries.clear()
  }
  private prune(): void {
    // A noncooperative transport keeps the entry pinned within the mount-wide budget.
    const idle = [...this.entries].filter(([, entry]) => entry.active === 0 && entry.observer.pending === 0).sort((a, b) => a[1].idleSince - b[1].idleSince)
    for (let i = 0; i < idle.length; i++) { const [id, entry] = idle[i]!; if (Date.now() - entry.idleSince >= this.idleTtlMs || idle.length - i > this.maxIdle) { entry.observer.dispose(); this.entries.delete(id) } }
  }
}

interface SummaryEntry {
  readonly sessionId: string
  readonly handle: SummaryObserver
  readonly listeners: Set<() => void>
  state: Observation<SessionSummary>
  display: EffectivePolicy['display'] | undefined
  policyRevision: number | undefined
  version: string | undefined
  holds: number
  foregroundHolds: number
  /** A continuously held cohort; refresh changes generation, reacquisition changes lifetime. */
  lifetime: number
  generation: number
  failures: number
  served: number
  due: number
  confirmedAt: number
  readyUntil: number
  idleSince: number
  flight: SummaryFlight | undefined
}
interface SummaryFlight {
  readonly controller: AbortController
  readonly members: readonly { readonly entry: SummaryEntry; readonly lifetime: number; readonly generation: number; readonly version: string | undefined }[]
  readonly deadline: number
  expired: boolean
}
type SummaryPriority = 'background' | 'foreground'
type SummaryRead = (request: { readonly sessions: readonly { readonly sessionId: string; readonly version?: string }[] }, signal?: AbortSignal) => Promise<RemoteResult<SessionSummaryBatch>>
const SUMMARY_UNKNOWN: Observation<SessionSummary> = Object.freeze({ status: 'unknown', value: null, error: null })
const SUMMARY_READ_DEADLINE_MS = 10_000
const SUMMARY_TIMEOUT = Object.freeze({ status: 'unknown' as const, value: null, error: 'Summary read timed out' })
const SUMMARY_EXPIRED: Observation<SessionSummary> = Object.freeze({ status: 'unknown', value: null, error: 'Summary confirmation expired' })
function boundedSummaryBytes(value: unknown): void {
  const text = JSON.stringify(value)
  if (typeof text !== 'string' || new TextEncoder().encode(text).byteLength > SUMMARY_RESPONSE_LIMIT) throw new Error('Summary batch exceeds its byte budget')
}
/** A lightweight handle, not a second per-Session timer. Old handles route back through the
 * shared registry after idle eviction, so a native injected face cannot retain a dead observer. */
export class SummaryObserver {
  constructor(readonly sessionId: string, private readonly scheduler: SummaryScheduler) { observationDomains.set(this, scheduler) }
  getSnapshot = (): Observation<SessionSummary> => this.scheduler.snapshot(this.sessionId)
  getCurrentVersion = (): string | undefined => this.scheduler.currentVersion(this.sessionId)
  getDisplay = (): EffectivePolicy['display'] | undefined => this.scheduler.display(this.sessionId)
  getConfigurationRevision = (): number | undefined => this.scheduler.configurationRevision(this.sessionId)
  subscribe = (listener: () => void): (() => void) => this.scheduler.subscribe(this.sessionId, listener)
  retain = (priority?: SummaryPriority): (() => void) => this.scheduler.retain(this.sessionId, priority)
  refresh = (): void => this.scheduler.refresh(this.sessionId)
}
/** One scheduler per mounted plugin namespace: 32 identities per batch, two requests in flight,
 * one timer, and no host Session activation. Only mounted holders become query work. */
export class SummaryScheduler {
  private readonly entries = new Map<string, SummaryEntry>()
  private readonly flights = new Set<SummaryFlight>()
  private sequence = 0
  private timer: ReturnType<typeof setTimeout> | undefined
  private closed = false
  private hidden = documentHidden()
  private foregroundSeats = 0
  private contestedTurn: 'input' | 'list' | 'input-handoff' | 'list-mandatory' = 'input'
  private readonly onVisibility = (): void => {
    const hidden = documentHidden()
    if (hidden === this.hidden) return
    this.hidden = hidden
    const now = Date.now()
    if (!hidden) {
      // Timers can have been suspended while hidden. Honor each existing deadline
      // before deciding which requests are still useful on return.
      for (const flight of this.flights) this.expireFlight(flight, now)
      for (const entry of this.entries.values()) if (entry.holds > 0) {
        // The hidden cadence must not extend a confirmation once it is visible.
        if (entry.state.status === 'ready') entry.readyUntil = Math.min(entry.readyUntil, entry.confirmedAt + this.delay(entry) + SUMMARY_READ_DEADLINE_MS)
        this.expireConfirmation(entry, now)
        if (entry.holds === 0) continue
        const flight = entry.flight
        if (flight !== undefined) {
          const sharesBatch = this.isForeground(entry) && flight.members.length > 1
          if (!sharesBatch && !flight.controller.signal.aborted) continue
          // Only detach the logical result. The original transport may still
          // serve list members and occupies its physical slot until settlement.
          entry.flight = undefined
          if (!flight.members.some(member => this.current(member, flight))) flight.controller.abort()
        }
        entry.due = now
      }
      this.arm(); return
    }
    for (const entry of this.entries.values()) if (entry.holds > 0) {
      this.expireConfirmation(entry, now)
      // A hidden document may use the slower cadence, but visibility toggling
      // cannot keep extending a confirmation from the same original receipt.
      if (entry.state.status === 'ready') entry.readyUntil = entry.confirmedAt + this.delay(entry) + SUMMARY_READ_DEADLINE_MS
      if (entry.flight === undefined) entry.due = Math.max(entry.due, now + 30_000)
    }
    this.arm()
  }
  constructor(private readonly read: SummaryRead, private readonly intervalMs = 5000, private readonly idleTtlMs = 60_000, private readonly maxIdle = 64) {
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', this.onVisibility)
  }
  get size(): number { return this.entries.size }
  observe(sessionId: string): SummaryObserver { nonempty(sessionId); return this.entries.get(sessionId)?.handle ?? new SummaryObserver(sessionId, this) }
  snapshot(sessionId: string): Observation<SessionSummary> {
    const entry = this.entries.get(sessionId), flight = entry?.flight
    // Promise continuations and renders can run before a suspended timer. Do not
    // mutate or notify from the external-store getter; the deadline pump does that.
    if (entry === undefined) return SUMMARY_UNKNOWN
    const now = Date.now()
    if (entry.state !== SUMMARY_EXPIRED && flight !== undefined && !flight.expired && now >= flight.deadline
      && flight.members.some(member => member.entry === entry && this.attached(member, flight))) return SUMMARY_TIMEOUT
    return now >= entry.readyUntil ? SUMMARY_EXPIRED : entry.state
  }
  display(sessionId: string): EffectivePolicy['display'] | undefined { return this.entries.get(sessionId)?.display }
  currentVersion(sessionId: string): string | undefined { return this.snapshot(sessionId).status === 'ready' ? this.entries.get(sessionId)?.version : undefined }
  configurationRevision(sessionId: string): number | undefined { return this.entries.get(sessionId)?.policyRevision }
  subscribe(sessionId: string, listener: () => void): () => void {
    const entry = this.entry(sessionId); entry.listeners.add(listener)
    return () => { entry.listeners.delete(listener); this.prune() }
  }
  retain(sessionId: string, priority: SummaryPriority = 'background'): () => void {
    if (this.closed) throw new Error('Summary scheduler has been disposed')
    const entry = this.entry(sessionId)
    if (priority === 'foreground') { entry.foregroundHolds++; this.foregroundSeats++ }
    if (entry.holds++ === 0) { entry.lifetime++; entry.generation++; entry.due = Date.now(); this.publish(entry, SUMMARY_UNKNOWN); this.arm() }
    let released = false
    return () => {
      if (released || this.closed) return
      released = true
      if (priority === 'foreground') {
        entry.foregroundHolds--
        // A new foreground cohort can take one extra turn, never erase a turn it already bypassed.
        if (--this.foregroundSeats === 0 && this.contestedTurn === 'list') this.contestedTurn = 'input-handoff'
      }
      if (--entry.holds === 0) {
        entry.generation++; entry.state = SUMMARY_UNKNOWN; this.clearConfirmation(entry); entry.failures = 0; entry.idleSince = Date.now()
        // End the logical attachment, not the physical transport. The next holder
        // can use another slot, and old members cannot fail or detach the new read.
        const flight = entry.flight
        entry.flight = undefined
        if (flight !== undefined && !flight.members.some(member => this.current(member, flight))) flight.controller.abort()
        this.prune(); this.arm()
      }
    }
  }
  refresh(sessionId?: string, invalidate = false): void {
    if (this.closed) return
    for (const entry of this.entries.values()) if (entry.holds > 0 && (sessionId === undefined || entry.sessionId === sessionId)) {
      entry.generation++; entry.due = Date.now()
      if (invalidate) { this.clearConfirmation(entry); this.publish(entry, SUMMARY_UNKNOWN) }
    }
    for (const flight of this.flights) if (!flight.members.some(member => this.current(member, flight))) flight.controller.abort()
    this.arm()
  }
  dispose(): void {
    this.closed = true; this.clearTimer()
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.onVisibility)
    for (const flight of this.flights) flight.controller.abort()
    for (const entry of this.entries.values()) { entry.generation++; entry.state = SUMMARY_UNKNOWN; entry.listeners.clear(); entry.holds = 0 }
    this.entries.clear()
  }
  private entry(sessionId: string): SummaryEntry {
    let entry = this.entries.get(sessionId)
    if (entry === undefined) {
      this.prune()
      entry = { sessionId, handle: new SummaryObserver(sessionId, this), listeners: new Set(), state: SUMMARY_UNKNOWN, display: undefined, policyRevision: undefined, version: undefined,
        holds: 0, foregroundHolds: 0, lifetime: 0, generation: 0, failures: 0, served: 0, due: Infinity, confirmedAt: 0, readyUntil: Infinity, idleSince: Date.now(), flight: undefined }
      this.entries.set(sessionId, entry)
    }
    return entry
  }
  private prune(): void {
    const idle = [...this.entries.values()].filter(entry => entry.holds === 0 && entry.listeners.size === 0 && entry.flight === undefined).sort((a, b) => a.idleSince - b.idleSince)
    for (let i = 0; i < idle.length; i++) {
      const entry = idle[i]!
      if (Date.now() - entry.idleSince >= this.idleTtlMs || idle.length - i > this.maxIdle) this.entries.delete(entry.sessionId)
    }
  }
  private clearTimer(): void { if (this.timer !== undefined) clearTimeout(this.timer); this.timer = undefined }
  private arm(): void {
    this.clearTimer()
    if (this.closed) return
    let next = Infinity
    for (const flight of this.flights) if (!flight.expired && flight.members.some(member => this.attached(member, flight))) next = Math.min(next, flight.deadline)
    for (const entry of this.entries.values()) if (entry.holds > 0) {
      next = Math.min(next, entry.readyUntil)
      if (this.flights.size < 2 && entry.flight === undefined) next = Math.min(next, entry.due)
    }
    if (Number.isFinite(next)) this.timer = setTimeout(() => this.pump(), Math.max(0, next - Date.now()))
  }
  private isForeground(entry: SummaryEntry): boolean { return !this.hidden && entry.foregroundHolds > 0 }
  private dueBatch(now: number): SummaryEntry[] {
    const due = [...this.entries.values()].filter(entry => entry.holds > 0 && entry.flight === undefined && entry.due <= now).sort((a, b) => a.due - b.due || a.served - b.served)
    const foreground = due.find(entry => this.isForeground(entry))
    if (foreground === undefined) { this.contestedTurn = 'input'; return due.slice(0, SUMMARY_BATCH_LIMIT) }
    // Isolate the input from slow list members. Give the list the next contested
    // slot, except for one genuine handoff; two input polls always exhaust the round.
    const background = due.filter(entry => !this.isForeground(entry))
    if (background.length === 0) { this.contestedTurn = 'input'; return [foreground] }
    if (this.contestedTurn === 'input' || this.contestedTurn === 'input-handoff') {
      this.contestedTurn = this.contestedTurn === 'input' ? 'list' : 'list-mandatory'
      return [foreground]
    }
    this.contestedTurn = 'input'
    return background.slice(0, SUMMARY_BATCH_LIMIT)
  }
  private pump(): void {
    this.clearTimer()
    if (this.closed) return
    for (const flight of this.flights) this.expireFlight(flight)
    const now = Date.now()
    for (const entry of this.entries.values()) if (entry.holds > 0) this.expireConfirmation(entry, now)
    while (this.flights.size < 2) {
      const startedAt = Date.now(), deadline = startedAt + SUMMARY_READ_DEADLINE_MS
      const entries = this.dueBatch(startedAt)
      if (entries.length === 0) break
      const members = entries.map(entry => ({ entry, lifetime: entry.lifetime, generation: entry.generation,
        version: entry.readyUntil <= startedAt || (this.isForeground(entry) && entry.readyUntil < deadline) ? undefined : entry.version }))
      const flight: SummaryFlight = { controller: new AbortController(), members, deadline, expired: false }
      for (const entry of entries) { entry.flight = flight; entry.due = Infinity; entry.served = ++this.sequence }
      this.flights.add(flight); void this.run(flight)
    }
    this.prune(); this.arm()
  }
  private attached(member: SummaryFlight['members'][number], flight: SummaryFlight): boolean {
    return !this.closed && this.entries.get(member.entry.sessionId) === member.entry && member.entry.holds > 0 && member.entry.lifetime === member.lifetime && member.entry.flight === flight
  }
  private current(member: SummaryFlight['members'][number], flight: SummaryFlight): boolean {
    return this.attached(member, flight) && member.entry.generation === member.generation
  }
  private clearConfirmation(entry: SummaryEntry): void { entry.version = undefined; entry.readyUntil = Infinity }
  private expireConfirmation(entry: SummaryEntry, now: number): void {
    if (now < entry.readyUntil) return
    this.clearConfirmation(entry)
    // Expiry is not a transport failure. Preserve the waiting row's original
    // refresh priority so it can recover as soon as a physical slot is free.
    this.publish(entry, SUMMARY_EXPIRED)
  }
  private expireFlight(flight: SummaryFlight, now = Date.now()): boolean {
    if (!flight.expired && now >= flight.deadline) {
      flight.expired = true; flight.controller.abort()
      // The physical transport remains tracked until run() settles. A new hold
      // lifetime is not attached to the old transport for timeout/backoff.
      for (const member of flight.members) if (this.attached(member, flight)) this.fail(member.entry, SUMMARY_TIMEOUT)
    }
    return flight.expired
  }
  private delay(entry: SummaryEntry): number { return Math.max(this.hidden ? 30_000 : 0, entry.failures === 0 ? this.intervalMs : Math.min(60_000, this.intervalMs * 2 ** Math.min(entry.failures - 1, 10))) }
  private fail(entry: SummaryEntry, state: Extract<Observation<SessionSummary>, { status: 'unknown' }>): void {
    entry.failures++; this.clearConfirmation(entry); entry.due = Date.now() + this.delay(entry)
    if (state !== SUMMARY_TIMEOUT || entry.state !== SUMMARY_EXPIRED) this.publish(entry, state)
  }
  private failWith(entry: SummaryEntry, error: unknown): void { this.fail(entry, { status: 'unknown', value: null, error: errorText(error) }) }
  private publish(entry: SummaryEntry, state: Observation<SessionSummary>): void { entry.state = state; for (const listener of entry.listeners) listener() }
  private async run(flight: SummaryFlight): Promise<void> {
    try {
      const request = parseSessionSummaryRequest({ sessions: flight.members.map(member => ({ sessionId: member.entry.sessionId, ...(member.version === undefined ? {} : { version: member.version }) })) })
      boundedSummaryBytes(request)
      const value = remoteValue(await this.read(request, flight.controller.signal))
      if (this.closed || this.expireFlight(flight)) return
      boundedSummaryBytes(value)
      const batch = parseSessionSummaryBatch(value), expected = new Set(flight.members.map(member => member.entry.sessionId))
      if (batch.rows.length !== expected.size || batch.rows.some(row => !expected.has(row.sessionId))) throw new Error('Summary batch does not match requested Sessions')
      const confirmedAt = Date.now()
      if (this.expireFlight(flight, confirmedAt)) return
      for (const member of flight.members) {
        if (!this.current(member, flight)) continue
        const row = batch.rows.find(row => row.sessionId === member.entry.sessionId)!, entry = member.entry
        this.expireConfirmation(entry, confirmedAt)
        if (!this.current(member, flight)) continue
        if (row.status === 'unavailable') { this.failWith(entry, row.reason); continue }
        if (row.status === 'unchanged' && (member.version !== row.version || entry.version !== row.version || entry.state.status !== 'ready')) {
          // A timely, matching conditional receipt cannot reconstruct an expired base.
          // The original version is gone, so this schedules exactly one unconditional read.
          if (member.version === row.version && entry.state === SUMMARY_EXPIRED) entry.due = confirmedAt
          else this.failWith(entry, new Error('Unchanged summary has no matching current base'))
          continue
        }
        entry.failures = 0; entry.confirmedAt = confirmedAt; entry.due = confirmedAt + this.delay(entry); entry.readyUntil = entry.due + SUMMARY_READ_DEADLINE_MS
        if (row.status === 'current') {
          entry.version = row.version; entry.display = row.summary.policy.display; entry.policyRevision = row.summary.policy.configurationRevision; this.publish(entry, { status: 'ready', value: row.summary, error: null })
        }
      }
    } catch (error) {
      const cancelled = flight.controller.signal.aborted && typeof error === 'object' && error !== null
        && (('code' in error && error.code === 'gateway/cancelled') || ('name' in error && error.name === 'AbortError'))
      // Real failures invalidate attached holders even after supersession; intentional
      // cancellation and an already-published timeout must not become another UI error.
      if (!this.closed && !this.expireFlight(flight) && !cancelled) for (const member of flight.members) if (this.attached(member, flight)) this.failWith(member.entry, error)
    } finally {
      this.flights.delete(flight)
      for (const member of flight.members) if (member.entry.flight === flight) member.entry.flight = undefined
      this.prune(); this.arm()
    }
  }
}

type RecoveryValue = EffectivePolicy['recovery'][keyof EffectivePolicy['recovery']]
type PolicyLeafValue = RecoveryValue | boolean | number | 'decisions' | EffectivePolicy['pendingDecisions']['interactionMode'] | undefined
/** Changes a draft only. undefined deletes a leaf and restores inheritance. */
export function setPolicyLeaf(intent: PolicyIntent, workspaceId: string | null, field: PolicyField, value: PolicyLeafValue): PolicyIntent {
  return setPolicyLeaves(intent, workspaceId, [[field, value]])
}
type PolicyChange = readonly [PolicyField, PolicyLeafValue]
/** Apply a shortcut to one scope atomically, without rebuilding unrelated overrides per tool. */
function setPolicyLeaves(intent: PolicyIntent, workspaceId: string | null, changes: readonly PolicyChange[]): PolicyIntent {
  const patch = object(structuredClone(policyPatch(intent, workspaceId)))
  for (const [field, value] of changes) {
    const [group, key] = field.split('.')
    if (group === undefined || key === undefined) throw new Error('Invalid policy field')
    const leaf = { ...(patch[group] === undefined ? {} : object(patch[group])) }
    if (value === undefined) delete leaf[key]; else leaf[key] = value
    if (Object.keys(leaf).length) patch[group] = leaf; else delete patch[group]
  }
  const overrides = { ...intent.workspaceOverrides }
  if (workspaceId !== null) { if (Object.keys(patch).length) Object.defineProperty(overrides, workspaceId, { value: patch, enumerable: true, configurable: true }); else delete overrides[workspaceId] }
  return parsePolicyIntent({ extensionEnabled: intent.extensionEnabled, defaults: workspaceId === null ? patch : intent.defaults, workspaceOverrides: overrides })
}
function ownLeaf(intent: PolicyIntent, workspaceId: string | null, field: PolicyField): PolicyLeafValue {
  const [group, key] = field.split('.')
  const patch = policyPatch(intent, workspaceId)
  if (group === undefined || key === undefined) return undefined
  const row = object(patch)[group]
  return row === undefined ? undefined : object(row)[key] as PolicyLeafValue
}
export async function savePolicyDraft(remote: Pick<ControlsRemote, 'savePolicy'>, draft: PolicyIntent, expectedRevision: number): Promise<PolicySnapshot> {
  const intent = { ...parsePolicyIntent(draft), policyVersion: 2 as const }
  return parsePolicySnapshot(remoteValue(await remote.savePolicy(intent, expectedRevision)))
}
/** Policy-only impact snapshot: never an invented execution or convergence receipt. */
export function policyDraftImpact(saved: PolicySnapshot, draft: PolicyIntent, workspaceId: string | null, verified: boolean): { readonly readRevision: number; readonly scope: string; readonly changes: readonly { readonly field: string; readonly before: unknown; readonly after: unknown }[]; readonly executionEffects: string } {
  const scope = workspaceId ?? 'global-preview'
  const old = resolvePolicy({ ...saved, workspaceOverrides: workspaceId === null ? {} : saved.workspaceOverrides }, scope, verified)
  const { policyVersion: _wire, ...protectedDraft } = protectSkillsTransition(saved, draft)
  const next = resolvePolicy({ ...protectedDraft, revision: saved.revision, workspaceOverrides: workspaceId === null ? {} : protectedDraft.workspaceOverrides }, scope, verified)
  const changes: { field: string; before: unknown; after: unknown }[] = []
  const add = (field: string, before: unknown, after: unknown): void => { if (JSON.stringify(before) !== JSON.stringify(after)) changes.push({ field, before, after }) }
  add('extensionEnabled', old.extensionEnabled, next.extensionEnabled)
  add('skills.enabled', { value: old.skillsEnabled, source: old.sources['skills.enabled'] }, { value: next.skillsEnabled, source: next.sources['skills.enabled'] })
  add('skills.persistentUse', { value: old.persistentUse.requested, source: old.sources['skills.persistentUse'] },
    { value: next.persistentUse.requested, source: next.sources['skills.persistentUse'] })
  for (const key of ['mode', 'preference'] as const) {
    const field = `recovery.${key}` as const
    add(field, { value: old.recovery[key], source: old.sources[field] }, { value: next.recovery[key], source: next.sources[field] })
  }
  add('workspace.enabled', { value: old.workspaceEnabled, source: old.sources['workspace.enabled'] }, { value: next.workspaceEnabled, source: next.sources['workspace.enabled'] })
  add('workspace.decisionOnly', { value: old.decisionOnly, source: old.sources['workspace.decisionOnly'] }, { value: next.decisionOnly, source: next.sources['workspace.decisionOnly'] })
  add('collaborationEnabled', old.collaborationEnabled, next.collaborationEnabled)
  for (const name of TOOL_NAMES) {
    const field = toolField(name)
    add(field, { value: old.tools[name], source: old.sources[field] }, { value: next.tools[name], source: next.sources[field] })
  }
  for (const feature of FEATURE_NAMES) add(feature + '.enabled', { value: old.features[feature], source: old.sources[(feature + '.enabled') as PolicyField] }, { value: next.features[feature], source: next.sources[(feature + '.enabled') as PolicyField] })
  for (const key of ['ticketWindowSize', 'runningSubagentLimit'] as const) add('windows.' + key, { value: old.windows[key], source: old.sources[('windows.' + key) as PolicyField] }, { value: next.windows[key], source: next.sources[('windows.' + key) as PolicyField] })
  if (workspaceId !== null) add('windows.injectT', { value: old.windows.injectT, source: old.sources['windows.injectT'] }, { value: next.windows.injectT, source: next.sources['windows.injectT'] })
  add('pendingDecisions.interactionMode', { value: old.pendingDecisions.interactionMode, source: old.sources['pendingDecisions.interactionMode'] }, { value: next.pendingDecisions.interactionMode, source: next.sources['pendingDecisions.interactionMode'] })
  for (const key of DISPLAY_NAMES) add('display.' + key, { value: old.display[key], source: old.sources[('display.' + key) as PolicyField] }, { value: next.display[key], source: next.sources[('display.' + key) as PolicyField] })
  return { readRevision: saved.revision, scope: workspaceId ?? 'global-defaults', changes, executionEffects: 'Intent only. Existing obligations/executions remain; inspect the authorized Session snapshot for actual usage/convergence.' }
}
function intentOf(snapshot: PolicySnapshot): PolicyIntent { return parsePolicyIntent({ extensionEnabled: snapshot.extensionEnabled, defaults: snapshot.defaults, workspaceOverrides: snapshot.workspaceOverrides }) }
/** Preserve mounted lifetimes across injection closures, never across registries or Sessions.
 * The incoming port is evaluated every render, so a replacement callback is not frozen. */
function useStableObservation<T extends { readonly sessionId: string }>(incoming: T): { readonly observer: T; readonly key: number } {
  const domain = observationDomains.get(incoming) ?? incoming
  const [held, setHeld] = useState(() => ({ domain, observer: incoming, key: 0 }))
  if (held.domain !== domain || held.observer.sessionId !== incoming.sessionId) {
    const next = { domain, observer: incoming, key: held.key + 1 }
    setHeld(next)
    return next
  }
  return held
}
function useObservation(incoming: SessionObservation): Observation<ClientSessionSnapshot> {
  const { observer } = useStableObservation(incoming)
  useEffect(() => observer.retain(), [observer])
  return useSyncExternalStore(observer.subscribe, observer.getSnapshot, observer.getSnapshot)
}
const panelStyle = { boxSizing: 'border-box' as const, padding: '16px', height: '100%', width: '100%', maxWidth: '100%', minWidth: 0, overflow: 'auto', minHeight: 0, overflowWrap: 'anywhere' as const, textAlign: 'left' as const }
function diagnostic(message: string): ReactElement { return h('p', { role: 'status' }, message) }
function pretty(value: unknown): ReactElement { return h('pre', { style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } }, JSON.stringify(value, null, 2)) }

export interface SubagentNavigationPort {
  available(id: string, parent: string): boolean
  open(id: string, parent: string, expected: ClientSessionSnapshot): boolean
}
export interface SubagentNavigationSource {
  subscribe(listener: () => void): () => void
  getSnapshot(): SubagentNavigationPort | null
}
export interface SubagentFace { readonly subagentNavigation?: SubagentNavigationSource }
export interface RecommendationPolicyPort extends RemoteProjection<RecommendationRemote> { isCurrent(): boolean }
export interface RecommendationPolicySource { subscribe(listener: () => void): () => void; getSnapshot(): RecommendationPolicyPort | null }
export interface RecommendationPolicyFace { readonly recommendationPolicy?: RecommendationPolicySource | undefined }
interface DecisionInputFace { readonly inputActions?: unknown; readonly workflowLocale?: WorkflowLocale | undefined }
interface InsertionSpan { readonly start: number; readonly end: number; readonly draftRev: number }
interface DecisionInputActions { captureInsertion(): InsertionSpan; insertText(text: string, span: InsertionSpan): boolean }
interface DecisionTemplateAccess { readonly actions: DecisionInputActions | null; readonly current: (decision: DecisionRecord) => boolean }
/** Structural capability check: older hosts keep reading without an InputActions dependency. */
function decisionInputActions(value: unknown): DecisionInputActions | null {
  if (value === null || typeof value !== 'object') return null
  const actions = value as Partial<DecisionInputActions>
  return typeof actions.captureInsertion === 'function' && typeof actions.insertText === 'function' ? actions as DecisionInputActions : null
}
function decisionTemplateAccess(props: DecisionInputFace & { readonly sessionId: string; readonly observer: SessionObservation }, view: ClientSessionSnapshot,
  display: 'inputSummary' | 'rightPanel' | null, extra: () => boolean = () => true): DecisionTemplateAccess {
  const identity = decisionReadingIdentity(view)
  return { actions: decisionInputActions(props.inputActions), current: row => {
    const latest = props.observer.getSnapshot()
    if (!extra() || latest.status !== 'ready' || props.sessionId !== props.observer.sessionId || latest.value.sessionId !== props.sessionId || latest.value.policy.collaborationEnabled !== true
      || display !== null && (!latest.value.policy.display[display] || props.observer.getDisplay()?.[display] === false) || decisionReadingIdentity(latest.value) !== identity) return false
    const current = inputRecords(latest.value)?.decisions.find(item => decisionRecordKey(item) === decisionRecordKey(row))
    return current !== undefined && current.revision === row.revision && isPendingUserDecision(current)
  } }
}
export interface DeliveryNavigation {
  readonly openDocument?: ((workspaceId: string, source: string) => boolean) | undefined
}
interface SessionFace extends DeliveryNavigation, DecisionInputFace, SubagentFace, RecommendationPolicyFace { readonly observer: SessionObservation; readonly openDetails: () => void }
interface SummaryFace extends DeliveryNavigation, DecisionInputFace, SubagentFace, RecommendationPolicyFace { readonly summary: SummaryObserver; readonly observe: () => SessionObservation; readonly openDetails: () => void; readonly readProgress?: NonNullable<ControlsRemote['readInputProgress']> }
type HeaderProps = PropsRuntime<'conversation.session.header.utilities'> & SummaryFace
function useSummaryObservation(incoming: SummaryObserver, priority: SummaryPriority = 'background'): Observation<SessionSummary> {
  const { observer } = useStableObservation(incoming)
  useEffect(() => observer.retain(priority), [observer, priority])
  return useSyncExternalStore(observer.subscribe, observer.getSnapshot, observer.getSnapshot)
}
function permitsCollaboration(observation: Observation<SessionSummary>, sessionId: string): observation is Extract<Observation<SessionSummary>, { status: 'ready' }> {
  return observation.status === 'ready' && observation.value.sessionId === sessionId && observation.value.policy.collaborationEnabled === true
}
function permitsSummaryDisplay(observation: Observation<SessionSummary>, sessionId: string, display: keyof EffectivePolicy['display'], identity?: string): observation is Extract<Observation<SessionSummary>, { status: 'ready' }> {
  return observation.status === 'ready' && permitsCollaboration(observation, sessionId) && observation.value.policy.display[display]
    && (identity === undefined || summaryReadingIdentity(observation.value) === identity)
}
function verifiedInputTarget(summary: SummaryObserver, sessionId: string, requireInputDisplay = true): InputReadTarget | undefined {
  const proof = summary.getSnapshot()
  if (summary.sessionId !== sessionId || !permitsCollaboration(proof, sessionId) || requireInputDisplay && !proof.value.policy.display.inputSummary) return undefined
  return { ...summaryInputIdentity(proof.value), summary }
}
function countText(value: unknown): string { return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? String(value) : '未知' }
function capacityText(value: unknown): string { return value === null ? '未配置' : typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? String(value) : '未知' }
/** T is explicit bookkeeping; S tracking is not proof that all runtime work is known. */
/** State the published outcome; 'unobservable' reads as unobservable, never as a cause. */
export function nativeStopText(row: NativeStopRow, t: DecisionText = zh => zh): string {
  const where = row.sessionId + (row.turn === null ? '' : t(' 第', ' turn ') + row.turn + t('回合', ''))
  const outcome = row.outcome === 'unobservable'
    ? t('结局不可观测（无可读 turn/end', 'Outcome unobservable (no readable turn/end') + (row.evidence !== null && row.evidence.seq !== null ? t('；最后观测 seq ', '; last observed seq ') + row.evidence.seq : '') + t('）', ')')
    : row.outcome === 'error' ? t('回合失败', 'Turn failed') + (row.diagnostic === null ? '' : t('（', ' (') + row.diagnostic + t('）', ')'))
    : row.outcome === 'interrupted' ? t('回合从未正常结束（崩溃或强制停止）', 'Turn ended abnormally (crash or force stop)')
    : row.outcome === 'aborted' ? t('回合被取消', 'Turn cancelled') + (row.cancelCause === null ? t('（取消原因不可观测）', ' (cause unobservable)') : t('（原因 ', ' (cause ') + row.cancelCause + t('）', ')'))
    : t('结局 ', 'Outcome ') + row.outcome
  const lane = row.lane !== null && row.lane.workflowId !== null ? t('（lane ', ' (lane ') + row.lane.workflowId + (row.lane.localTicketId === null ? '' : '/' + row.lane.localTicketId) + t('）', ')') : ''
  return where + t('：', ': ') + outcome + lane
}
/** One native execution row; observed/inferred labels never become completion proof. */
export function nativeExecutionText(row: NativeExecutionView, t: DecisionText = zh => zh): string {
  const outcome = row.outcome === null ? '' : t(' · 结局 ', ' · outcome ') + row.outcome
  // The header is a recorded source value. It does not prove the effective initial directory.
  const headerCwd = row.headerCwd === null ? '' : t(' · header cwd（来源值，不证明实际初始目录）', ' · header cwd (reported, not proof of initial directory) ') + row.headerCwd
  const lane = row.lane === null ? '' : t(' · lane（inferred）', ' · lane (inferred) ') + String(row.lane.workflowId ?? t('无工作流', 'No workflow'))
    + (row.lane.ticketIds.length === 0 ? '' : '/' + row.lane.ticketIds.join(','))
  return row.sessionId + ' · ' + row.state + outcome + t(' · 活动 ', ' · activity ') + row.activity + headerCwd + lane
}
function hasKnownNativeRunningTotal(windows: WindowSnapshot): boolean {
  return windows.S.countKnown === true && windows.capability === 'cooperative'
}
export function windowSummary(windows: WindowSnapshot | null, health: ClientSessionSnapshot['health'] = [], t: DecisionText = zh => zh): readonly string[] {
  if (windows === null || health.some(row => row.scope === 'windows' && row.status === 'unknown')) return [t('T 未知', 'T unknown'), t('S 未知', 'S unknown')]
  const signed = (value: unknown): string => typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : t('未知', 'Unknown')
  const reference = (usage: WindowSnapshot['T']): string => '/' + (usage.capacity === null ? t('未配置', 'Not configured') : capacityText(usage.capacity)) + t(' · 超出 ', ' · Over by ') + countText(usage.overage) + t(' · 差额 ', ' · Gap ') + signed(usage.gap)
  const T = 'T ' + countText(windows.T.used) + reference(windows.T)
  // Depth is a structural fact of the native count, so it rides with the number it decomposes;
  // a source that cannot measure depth prints nothing rather than a fabricated 0.
  const depthText = (usage: WindowSnapshot['S']): string => {
    const depth = usage.depth
    if (depth === null || depth === undefined) return ''
    return t('（直接 ', ' (direct ') + countText(depth.direct) + t(' · 更深 ', ' · deeper ') + countText(depth.deeper)
      + (depth.unknown === 0 ? '' : t(' · 深度未知 ', ' · unknown depth ') + countText(depth.unknown)) + t('）', ')')
  }
  const knownS = hasKnownNativeRunningTotal(windows)
  const S = knownS ? 'S ' + countText(windows.S.used) + depthText(windows.S) + reference(windows.S)
    : t('S 在跑 ', 'S running ') + countText(windows.S.used) + depthText(windows.S) + reference(windows.S) + t('（下界） · 总数未知', ' (lower bound) · total unknown')
  return [T, S]
}
export function WindowProjection(props: { readonly t?: DecisionText; readonly view: ClientSessionSnapshot }): ReactElement {
  const t: DecisionText = props.t ?? (zh => zh)
  const failed = props.view.health.find(row => row.scope === 'windows' && row.status === 'unknown')
  const windows = props.view.windows
  if (failed || windows === null) return diagnostic(t('窗口观测未知：', 'Window status unknown: ') + (failed?.reason ?? t('未返回 T/S；不是 0 或默认容量', 'No T/S data; neither zero nor default capacity')))
  const stops = props.view.nativeStops ?? []
  const executions = props.view.nativeExecutions ?? []
  const executionHealth = props.view.health.find(row => row.scope === 'native-executions')
  return h('section', { 'aria-label': t('窗口观测', 'Window observations') },
    diagnostic(t('T/S 是参考值，不是硬名额；超出或统计未知不拒绝派发，也不要求额外审批。', 'T/S are references, not hard limits. Exceeding them or missing counts does not block dispatch or require extra approval.')),
    h('div', { key: decisionReadingIdentity(props.view), 'aria-label': t('T 占位明细', 'T occupancy details') }, h('h4', null, t('T 占位明细', 'T occupancy details')), inputTicketDetails(props.view, t)),
    diagnostic(t('S 是宿主的实时运行状态（当前 Agent.status 为 running 的后代子代理；idle 常驻子代理不算在跑）；countKnown 为 false 时它是明示下界（总数未知），available 只是参考余量，不是全机可派发数量。S.depth 按到本会话的边距分解：direct（1 级）、deeper（2 级及更深）、unknown（父链不可测量），三者恒等于 S.used；depth.levels 给出各层精确计数，depth 为 null 表示来源无法测量深度。宿主的活动子代理名额按 continuable 血缘共用一个池，孙代与直接子代消耗同一个名额。', 'S counts running descendants, not idle agents. If countKnown is false, this is a lower bound. Available capacity is a reference, not host-wide free slots. Direct, deeper and unknown depths sum to S.used. Levels gives counts by depth; null depth means unavailable. All generations share the same pool.')),
    ...(props.view.nativeCount?.reestablished === true ? [diagnostic(t('S 计数已由新 runtime 依据实时事实重建（前一个 ', 'S was rebuilt from live observations (previous runtime ') + String(props.view.nativeCount.previousRuntimeId) + t('），不是未归因的消失。', '), not an unexplained loss.'))] : []),
    ...(stops.length > 0 ? [diagnostic(t('原生子代理结局待处理：', 'Native subagent outcomes pending: ') + stops.map(row => nativeStopText(row, t)).join(t('；', '; ')) + t('。每项对应一个子代理回合的宿主公开结局或明示不可观测；子代理重新运行或其结束回执到达后清除。', '. Each outcome is host-reported or explicitly unobservable. Cleared on rerun or receipt of the end event.'))] : []),
    ...(executionHealth?.status === 'unknown' ? [diagnostic(t('原生执行事实未知：', 'Native execution data unknown: ') + (executionHealth.reason ?? t('宿主未返回该类别', 'Not returned by the host')))] : []),
    ...(executionHealth?.status === 'restricted' ? [diagnostic(t('原生执行事实受限：', 'Native execution data restricted: ') + (executionHealth.reason ?? t('仅协调者可读取', 'Coordinator only')))] : []),
    ...(executions.length > 0 ? [h('div', { 'aria-label': t('原生执行事实', 'Native execution data') },
      diagnostic(t('原生执行事实 ', 'Native executions: ') + executions.length + t(' 行（native-observed；lane=inferred；header cwd 是来源值，不证明实际初始目录；不是任务完成证明）', ' rows (native-observed; inferred lane; header cwd does not prove initial directory or task completion)')),
      executions.map(row => h('p', { key: row.sessionId, role: 'status' }, nativeExecutionText(row, t))))] : []),
    diagnostic((props.view.deliveryMap ? t('单独的宿主回执：', 'Separate host receipts: ') : '') + windowSummary(windows, props.view.health, t).join(' · ')), pretty(windows))
}
/** Aggregate read health controls the count; per-resource physical inspection never erases metadata. */
export function resourceSummary(view: ClientSessionSnapshot, t: DecisionText = zh => zh): { readonly label: string; readonly count: number | null; readonly reason: string | null } {
  const failedRoot = view.health.find(row => row.scope === 'resources' && row.status === 'unknown')
  if (failedRoot !== undefined) return { label: '资源未知 · 程序读取提醒', count: null, reason: failedRoot.reason ?? 'Resource domain read is unavailable' }
  const reminders = view.resources.filter(resource => ['cleanup-failed', 'quarantined', 'retire-requested'].includes(resource.status)).length
  return { label: t('资源 ', 'Resources ') + view.resources.length + (reminders > 0 ? t(' · 提醒 ', ' · Alerts ') + reminders : ''), count: view.resources.length, reason: null }
}
export function ResourceProjection(props: { readonly t?: DecisionText; readonly view: ClientSessionSnapshot }): ReactElement {
  const t: DecisionText = props.t ?? (zh => zh)
  const summary = resourceSummary(props.view, t)
  if (summary.count === null) return h('section', { 'aria-label': t('资源读取未知', 'Resource status unknown') }, diagnostic(t('资源未知：', 'Resources unknown: ') + summary.reason),
    props.view.resources.length > 0 ? h('div', null, diagnostic(t('仅展示已返回元数据；整体资源数量未知。', 'Only returned metadata is shown. Total resource count unknown.')), pretty(props.view.resources)) : null)
  return h('section', { 'aria-label': t('资源授权投影', 'Authorized resources') }, diagnostic(summary.label), pretty(props.view.resources))
}
export function compactInstrumentSummary(view: ClientSessionSnapshot) {
  return headerSummary(view, zh => zh)
}
function headerSummary(view: ClientSessionSnapshot, t: DecisionText): { readonly parts: readonly string[]; readonly detail: string } {
  const hint = teamInputHint(view.team, view.policy.decisionOnly, t)
  if (hint !== null) return { parts: [hint], detail: hint }
  const records = inputRecords(view)
  if (view.policy.decisionOnly) {
    const detail = '待你裁决 ' + countText(records?.summary.pendingUserDecisionCount)
    return { parts: [detail], detail }
  }
  const statuses = records?.summary.statusCounts.flatMap(axis => axis.statuses.map(status => ({
    key: axis.workflowId + '/' + axis.axisKey + '/' + status.statusKey,
    priority: status.summaryPriority ?? Number.MAX_SAFE_INTEGER,
    text: axis.workflowId + '/' + axis.label + ':' + status.label + ' ' + countText(status.count) + ' (' + axis.counting + ')',
  }))).sort((a, b) => a.priority - b.priority || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)) ?? []
  const custom = statuses.slice(0, 2).map(row => row.text).join(' · ')
  const oldTickets = records === null ? t('未知', 'unknown') : countText(records.summary.totalTickets)
  const counts = view.deliveryMap ? mappedCounts(view.deliveryMap, t)
    : t('任务引用 ', 'Task references ') + taskReferenceCount(records, t) + t(' · 旧票 ', ' · Legacy tickets ') + oldTickets + t('（业务报告）', ' (reported)')
  const ticket = counts + (custom ? ' · ' + custom : '') + (statuses.length > 2 ? t(' · 更多 ', ' · More ') + (statuses.length - 2) : '')
  const [hostT = 'T 未知', S = 'S 未知'] = windowSummary(view.windows, view.health)
  const T = view.deliveryMap ? mappedLabel(view.deliveryMap, t) : hostT
  const resource = resourceSummary(view)
  const parts = ['待用户裁决 ' + (records === null ? '未知' : countText(records.summary.pendingUserDecisionCount)), ticket, T, view.team?.role === 'lead' ? teamDeliveryText(view.team) : S,
    bindingSummary(view), observationSummary(view), resource.label]
  const detail = '实例 ' + view.instance.instrumentInstanceId + ' · ' + (records?.summary.countingScope ?? '统计未知') + ' · ' + parts.join(' · ') + (needsRecordCheck(inputRecords(view)) ? ' · 记录核对' : '')
    + (statuses.length ? ' · 完整状态：' + statuses.map(row => row.text).join(' · ') : '') + (resource.reason === null ? '' : ' · 资源读取原因：' + resource.reason)
  return { parts, detail }
}
export function HeaderEntry(props: HeaderProps): ReactElement | null {
  const { observer: summary, key } = useStableObservation(props.summary)
  const observation = useSummaryObservation(summary)
  if (summary.sessionId !== props.sessionId || !permitsSummaryDisplay(observation, props.sessionId, 'header')) return null
  return h(HeaderSnapshot, { ...props, summary, key, summaryIdentity: summaryReadingIdentity(observation.value) })
}
function HeaderSnapshot(props: HeaderProps & { readonly summaryIdentity: string }): ReactElement | null {
  const { observer, key } = useStableObservation(props.observe())
  return h(ObservedHeaderEntry, { ...props, observer, summaryGate: props.summary, key })
}
export function ObservedHeaderEntry(props: PropsRuntime<'conversation.session.header.utilities'> & SessionFace & { readonly summaryGate?: SummaryObserver; readonly summaryIdentity?: string }): ReactElement | null {
  const t = useDecisionText(props.workflowLocale)
  const observation = useObservation(props.observer)
  if (observation.status !== 'ready' || props.observer.sessionId !== props.sessionId || observation.value.sessionId !== props.sessionId) return null
  const view = observation.value, identity = summaryReadingIdentity(view)
  const permits = (display: 'header' | 'rightPanel'): boolean => props.summaryGate === undefined ||
    props.summaryGate.sessionId === props.sessionId && permitsSummaryDisplay(props.summaryGate.getSnapshot(), props.sessionId, display, identity)
  if (view.policy.collaborationEnabled !== true || !view.policy.display.header
    || (props.summaryIdentity !== undefined && identity !== props.summaryIdentity) || !permits('header')) return null
  const open = (): void => {
    const latest = props.observer.getSnapshot()
    if (latest.status === 'ready' && summaryReadingIdentity(latest.value) === identity && latest.value.policy.collaborationEnabled === true
      && latest.value.policy.display.header && latest.value.policy.display.rightPanel && permits('header') && permits('rightPanel')) props.openDetails()
  }
  const summary = headerSummary(view, t)
  const style = { display: 'inline-flex', alignItems: 'center', gap: '6px', maxWidth: 'min(36vw, 320px)', minWidth: 0, overflow: 'hidden', fontSize: '11px' }
  const hint = teamInputHint(view.team, view.policy.decisionOnly, t)
  const content = [view.policy.decisionOnly ? null : h('span', { key: 'identity', style: { flexShrink: 0 } }, '协作'), ...summary.parts.map((part, index) => h('span', { key: index, style: { minWidth: 0, maxWidth: index === 1 ? '220px' : '180px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, part)), hint === null && !view.policy.decisionOnly && needsRecordCheck(inputRecords(view)) ? h('span', { key: 'record-check', style: { color: 'var(--dsw-alias-label-secondary, #61666b)', fontWeight: 400, flexShrink: 0 } }, '记录核对') : null]
  if (hint !== null) return h('span', { title: hint, style }, ...content)
  return view.policy.display.rightPanel && permits('rightPanel') ? h('button', { type: 'button', onClick: open, title: summary.detail, 'aria-label': summary.detail, style }, ...content)
    : h('span', { title: summary.detail + ' · 右侧详情入口已关闭', 'aria-label': summary.detail, style }, ...content)
}
function countingScopeText(scope: InstrumentSnapshot['summary']['countingScope']): string {
  return ({ instance: '当前实例统计', assignment: '当前分配范围统计' } satisfies Record<InstrumentSnapshot['summary']['countingScope'], string>)[scope] ?? '统计范围未知'
}
const INPUT_SUMMARY_WORKFLOW_LIMIT = 2
type InputSummaryAxis = InstrumentSnapshot['summary']['statusCounts'][number]
interface InputSummaryWorkflow {
  readonly workflowId: string
  readonly axes: readonly InputSummaryAxis[]
  readonly lastActivity: number
  readonly ticketCount: number | null
  readonly referenceCount: number | null
  readonly markerCounts: InputTaskProgressCounts | null | undefined
  readonly order: number
}
function completeMarkerInventory(records: InstrumentSnapshot, references: InstrumentSnapshot['taskReferences'] | null): boolean {
  if (references === null || references.length !== records.summary.totalTaskReferences) return false
  const scope = records.scope
  if (scope?.kind === 'assigned') {
    if (records.summary.countingScope !== 'assignment' || !Array.isArray(scope.ticketIds)) return false
    const assigned = new Set(scope.ticketIds)
    if (!references.every(row => row.workflowId === scope.workflowId && assigned.has(row.localTicketId))) return false
  } else if (scope?.kind !== 'coordinator' || records.summary.countingScope !== 'instance') return false
  return new Set(references.map(row => JSON.stringify([row.workflowId, row.localTicketId]))).size === references.length
}
/** Order the compact summary by real activity, not by the order workflows first appeared.
 * The revision is a program fact; a newer ticket can lift an older long-lived workflow. */
function inputSummaryWorkflows(records: InstrumentSnapshot): { workflows: readonly InputSummaryWorkflow[]; markerCoverageIncomplete: boolean } {
  const axesByWorkflow = new Map<string, InputSummaryAxis[]>()
  for (const axis of records.summary.statusCounts) {
    const axes = axesByWorkflow.get(axis.workflowId)
    if (axes === undefined) axesByWorkflow.set(axis.workflowId, [axis])
    else axes.push(axis)
  }
  const workflowRows = Array.isArray(records.workflows) ? records.workflows : []
  const ticketRows = Array.isArray(records.tickets) ? records.tickets : []
  const ticketInventoryKnown = Array.isArray(records.tickets)
  const workflowById = new Map(workflowRows.map(row => [row.workflowId, row] as const))
  const ticketsByWorkflow = new Map<string, (typeof ticketRows)[number][]>()
  for (const ticket of ticketRows) {
    const rows = ticketsByWorkflow.get(ticket.workflowId)
    if (rows === undefined) ticketsByWorkflow.set(ticket.workflowId, [ticket])
    else rows.push(ticket)
  }
  const references = taskReferenceRows(records)
  const markerSupport = taskReferenceMarkersSupported(records)
  const markerCoverageIncomplete = markerSupport && !completeMarkerInventory(records, references)
  const referencesByWorkflow = new Map<string, NonNullable<typeof references>[number][]>()
  for (const reference of references ?? []) {
    if (!axesByWorkflow.has(reference.workflowId)) axesByWorkflow.set(reference.workflowId, [])
    const rows = referencesByWorkflow.get(reference.workflowId)
    if (rows === undefined) referencesByWorkflow.set(reference.workflowId, [reference])
    else rows.push(reference)
  }
  const workflows = [...axesByWorkflow].map(([workflowId, axes], order) => {
    const scopedReferences = referencesByWorkflow.get(workflowId) ?? []
    const scopedTickets = ticketsByWorkflow.get(workflowId) ?? []
    const revisions = [...scopedTickets, ...scopedReferences].map(row => row.revision)
    const workflow = workflowById.get(workflowId)
    if (workflow !== undefined) revisions.push(workflow.revision)
    const lastActivity = revisions.reduce((latest, revision) => revision > latest ? revision : latest, 0)
    const markerCounts = !markerSupport ? undefined : markerCoverageIncomplete ? null : countTaskMarkers(scopedReferences)
    return { workflowId, axes, lastActivity, ticketCount: ticketInventoryKnown ? scopedTickets.length : null,
      referenceCount: references === null || markerCoverageIncomplete ? null : scopedReferences.length, markerCounts, order }
  }).sort((left, right) => right.lastActivity - left.lastActivity || left.order - right.order)
  return { workflows, markerCoverageIncomplete }
}
function workflowSummaryLine(workflowId: string, axis: InputSummaryAxis): ReactElement {
  const statuses = axis.statuses.filter(status => status.count !== 0)
  return h('div', { key: workflowId + ':' + axis.axisKey }, workflowId + ' / ' + axis.label + '（' + (axis.counting === 'exclusive' ? '互斥统计' : '可重叠统计') + '） · ' + (statuses.length === 0 ? '当前无非零状态计数' : statuses.map(status => status.label + ' ' + countText(status.count)).join(' · ')))
}
const composerWidth = { width: 'calc(100% - 2 * var(--dsh-composer-side-clearance, 16px))', maxWidth: 'var(--dsh-composer-card-max-width, 952px)', marginInline: 'auto', minWidth: 0 }
function AuthoringBadge(props: DeliveryConnection & { sessionId: string; remote: ControlsRemote; locale: WorkflowLocale | undefined }): ReactElement | null {
  const { online, epoch } = useSettingsConnection(props.deliveryGeneration)
  const active = useAuthoringStatus(props.remote, online ? props.sessionId : '', epoch)
  const t = useDecisionText(props.locale)
  if (active !== true) return null
  return h(Fragment, null,
    h('style', null, '@container (max-width: 560px) { [data-workflow-authoring-mode] [data-authoring-explanation] { display: none } }'),
    h('div', { 'data-workflow-authoring-mode': '', role: 'note', style: { ...composerWidth, containerType: 'inline-size',
      textAlign: 'center', overflowWrap: 'anywhere', paddingBlock: 4, fontSize: 13, lineHeight: 1.5, color: 'var(--dsw-alias-label-primary)' } },
      h('strong', null, t('工作流 Skill 创作模式', 'Workflow Skill authoring mode')),
      h('span', { 'data-authoring-explanation': '', style: { color: 'var(--dsw-alias-label-secondary)' } },
        t(' · 本会话不加载主工作流和附加包', ' · This session skips the primary workflow and extra packs'))))
}
export function InputSummary(props: PropsRuntime<'conversation.input.dock'> & SummaryFace & DeliveryConnection & { readonly authoringRemote?: ControlsRemote }): ReactElement | null {
  const { observer: summary, key: summaryKey } = useStableObservation(props.summary)
  const { observer, key: fullKey } = useStableObservation(props.observe())
  const observation = useSummaryObservation(summary, 'foreground')
  const { sessionId, session, authoringRemote } = props
  const key = JSON.stringify([sessionId, summaryKey, fullKey])
  // The mode is a sibling, not content in the collapsible or permission-gated summary.
  // Use the strict seat identity, including on the blank-session composer; ignore draft updates.
  const current = sessionId && sessionId === summary.sessionId && sessionId === observer.sessionId
    && (!session || session.sessionId === sessionId && !session.removed && session.openState !== 'error')
  return h(Fragment, null, h(InputReadingSeat, { ...props, summary, observer, observation, key }),
    current && authoringRemote && h(AuthoringBadge, { key: 'mode:' + key, remote: authoringRemote, sessionId,
      deliveryGeneration: props.deliveryGeneration, locale: props.workflowLocale }))
}
function useInputDisclosure() {
  const [media] = useState(() => typeof window === 'undefined' ? undefined : window.matchMedia?.('(max-width: 767px)'))
  const [narrow, setNarrow] = useState(!!media?.matches)
  useLayoutEffect(() => {
    if (!media) return
    const update = () => setNarrow(media.matches)
    media.addEventListener('change', update)
    update()
    return () => media.removeEventListener('change', update)
  }, [media])
  const mode = narrow ? 'narrow' : 'wide'
  const [choices, setChoices] = useState(() => {
    const read = (size: string, fallback: boolean) => {
      try {
        const saved = window.localStorage.getItem('dsh-workflows.input-summary.' + size)
        if (saved === 'expanded' || saved === 'collapsed') return saved === 'expanded'
      } catch { /* Storage may be unavailable in this browser. */ }
      return fallback
    }
    return { narrow: read('narrow', false), wide: read('wide', true) }
  })
  const expanded = choices[mode]
  const toggle = () => {
    setChoices(previous => ({ ...previous, [mode]: !expanded }))
    try { window.localStorage.setItem('dsh-workflows.input-summary.' + mode, expanded ? 'collapsed' : 'expanded') }
    catch { /* Keep the choice for this mount. */ }
  }
  return { expanded, toggle }
}
function inputFrame(t: DecisionText, disclosure: ReturnType<typeof useInputDisclosure>, id: string, count: number | null | undefined, content: ReactElement): ReactElement {
  const { expanded, toggle } = disclosure
  const label = expanded ? t('收起 Workflows 摘要', 'Collapse Workflows summary') : t('展开 Workflows 摘要', 'Expand Workflows summary')
  const badge = !expanded && count != null && Number.isSafeInteger(count) && count > 0 ? t('待你裁决 ', 'Pending ') + count : null
  return h('div', { 'data-workflows-input-summary': '', style: {
    ...composerWidth, display: 'grid', gridTemplateColumns: expanded ? 'minmax(0, 1fr) 36px' : 'minmax(0, 1fr)', alignItems: 'start' } },
    h('style', null, overviewStyle),
    h('button', { type: 'button', 'data-workflows-input-toggle': '', 'aria-label': label, 'aria-expanded': expanded, 'aria-controls': id,
      'aria-describedby': badge ? id + '-count' : undefined, onClick: toggle,
      title: label, style: { ...inputSummaryStyle, gridColumn: expanded ? 2 : 1, gridRow: 1, height: '36px', padding: '0 4px', background: 'none', border: 0, borderRadius: 6, color: 'inherit',
        cursor: 'pointer', flexDirection: 'row', justifyContent: 'center', gap: 8, whiteSpace: 'nowrap', fontFamily: 'inherit', fontSize: '13px', outlineOffset: '-2px' } },
      expanded ? null : h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 } }, 'Workflows'),
      badge ? h('strong', { id: id + '-count', title: badge, style: { color: INPUT_DISCLOSURES.pending.color, overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0, maxWidth: 'calc(100% - 88px)', flexShrink: 0 } }, badge) : null,
      h('span', { style: { flexShrink: 0 } }, expanded ? '▴' : t('展开', 'Expand') + ' ▾')),
    h('div', { id, hidden: !expanded, style: { gridColumn: 1, gridRow: 1, minWidth: 0, maxHeight: 'min(440px, 40dvh)', overflow: 'auto', overflowWrap: 'anywhere' } }, expanded ? content : null))
}
type InputDisclosure = InputProgressChoice
interface InputReadingPosition {
  readonly category: InputDisclosure
  readonly reader: string
  readonly cut: string | null
  readonly identity: string
  readonly decisionKeys: readonly string[]
  readonly expandedKeys: readonly string[]
  readonly scrollTop: number
}
type InputReadingUpdate = (update: SetStateAction<InputReadingPosition | null>) => void
interface InputOpening { readonly category: InputDisclosure; readonly reader: string; readonly cut: string; readonly returnFocus: boolean }
interface InputReadingControl { readonly disclosure: ReturnType<typeof useInputDisclosure>; readonly decisionCount: number | null | undefined; readonly reading: InputReadingPosition | null; readonly setReading: InputReadingUpdate; readonly regionId?: string; readonly opening?: InputOpening | null; readonly clearOpening?: () => void; readonly returnToCompact?: () => void; readonly saveCompactFocus?: (category: InputDisclosure) => void }
function inputOpeningCut(value: InputProgress | ClientSessionSnapshot): string {
  const scope = 'scope' in value ? value.scope : inputRecords(value)?.scope ?? inputWindows(value)?.scope
  return JSON.stringify([summaryReadingIdentity(value), value.policy.configurationRevision, value.policyGrants.revision,
    scope?.kind === 'assigned' ? [scope.kind, scope.workflowId, [...scope.ticketIds].sort()] : scope?.kind ?? null, value.team?.role ?? null])
}
function isTemporaryInputSummaryLoss(observation: Observation<SessionSummary>): boolean {
  return observation === SUMMARY_EXPIRED || observation === SUMMARY_TIMEOUT
    || observation.status === 'unknown' && observation.error === 'summary-policy-unavailable'
}
function fullInputDisplayKey(value: SessionSummary, version: string | undefined): string {
  return JSON.stringify([summaryReadingIdentity(value), value.records?.summary.countingScope === 'instance' ? null : version])
}
function InputReadingSeat(props: PropsRuntime<'conversation.input.dock'> & SummaryFace & { readonly observer: SessionObservation; readonly observation: Observation<SessionSummary> }): ReactElement | null {
  const t = useDecisionText(props.workflowLocale)
  const disclosure = useInputDisclosure()
  const { summary, observer, sessionId, observation } = props
  const [reading, setReading] = useState<InputReadingPosition | null>(null)
  const [opening, setOpening] = useState<InputOpening | null>(null)
  const clearOpening = useCallback(() => setOpening(null), [])
  const [explicitFullKey, setExplicitFullKey] = useState<string | null>(null)
  const [regionId] = useState(() => 'workflows-input-details-' + ++nextInputDisclosureId)
  const compactFocus = useRef<InputDisclosure | null>(null)
  const [recheck, setRecheck] = useState(0)
  const eligible = summary.sessionId === sessionId && observer.sessionId === sessionId && permitsSummaryDisplay(observation, sessionId, 'inputSummary')
  const wasAuthorized = useRef(eligible)
  const progressProof = eligible ? summary.getCurrentVersion() ?? null : null
  const displayKey = eligible ? fullInputDisplayKey(observation.value, progressProof ?? undefined) : null
  const explicitFull = explicitFullKey !== null && explicitFullKey === displayKey
  const compact = props.readProgress !== undefined && reading === null && opening === null && !explicitFull
  const progress = useInputProgress(props.readProgress, sessionId, progressProof, compact, eligible ? observation.value.inputProgressScope : undefined)
  // Subscribe to the gate itself: an explicit invalidation followed quickly by
  // ready can be batched out of React rendering but must still discard intent.
  useLayoutEffect(() => summary.subscribe(() => {
    const evidence = summary.getSnapshot()
    if (!permitsSummaryDisplay(evidence, sessionId, 'inputSummary')) {
      if (wasAuthorized.current) setRecheck(epoch => epoch + 1)
      wasAuthorized.current = false
      clearOpening()
      setExplicitFullKey(null); compactFocus.current = null
      setReading(position => isTemporaryInputSummaryLoss(evidence) && position?.cut != null ? position : null)
    } else {
      wasAuthorized.current = true
      const reader = summaryReadingIdentity(evidence.value)
      const currentKey = fullInputDisplayKey(evidence.value, summary.getCurrentVersion())
      setExplicitFullKey(previous => previous === currentKey ? previous : null)
      setOpening(request => request?.reader === reader ? request : null)
      setReading(position => position?.reader === reader ? position : null)
    }
  }), [summary, sessionId, clearOpening])
  if (!eligible) return null
  const identity = summaryReadingIdentity(observation.value)
  // The legacy small projection exposes only the coarse counting scope. A new
  // version from an assigned (or unproved) cut might mean different ticket IDs,
  // even when caller, instance and countingScope did not change. Require a new
  // authorized full result before showing the previous detail again.
  const assignedProof = observation.value.records?.summary.countingScope === 'instance' ? undefined : progressProof ?? undefined
  // An absent flag is a legacy Host; a negative proof must not fall back to stale counts.
  const visible = observation.value.inputDecisionVisible
  const stillPermits = () => permitsSummaryDisplay(summary.getSnapshot(), sessionId, 'inputSummary', identity)
    && progressProof !== null && summary.getCurrentVersion() === progressProof
  const decisionCount = visible === undefined ? undefined : visible && stillPermits()
    ? observation.value.records?.summary.pendingUserDecisionCount ?? null : null
  if (compact && progress.state !== 'unsupported') {
    const authorized = (value: InputProgress): boolean => {
      const latest = summary.getSnapshot()
      return permitsSummaryDisplay(latest, sessionId, 'inputSummary', identity) && progressProof !== null && summary.getCurrentVersion() === progressProof
        && summaryReadingIdentity(value) === identity && value.policy.configurationRevision === latest.value.policy.configurationRevision
        && (latest.value.records === null || latest.value.records.summary.countingScope === (value.scope.kind === 'assigned' ? 'assignment' : 'instance'))
    }
    const fallback = decisionCount === undefined && progress.state === 'ready' && authorized(progress.value)
      && teamInputHint(progress.value.team, progress.value.policy.decisionOnly) === null ? progress.value.records?.summary.pendingUserDecisionCount : undefined
    const content = h(CompactInputProgress, { t, openDocument: props.openDocument, status: progress, decisionCount, authorized, labels: { ...INPUT_DISCLOSURES, T: { ...INPUT_DISCLOSURES.T, entrance: t(INPUT_DISCLOSURES.T.entrance, 'View T task occupancy') } }, style: inputSummaryStyle,
      buttonStyle: inputTextButtonStyle, regionId, openDetails: props.openDetails,
      rightPanel: observation.value.policy.display.rightPanel && progress.state === 'ready' && progress.value.policy.display.rightPanel,
      showFull: () => { if (stillPermits()) setExplicitFullKey(displayKey) },
      restoreFocus: section => {
        const category = compactFocus.current
        if (category === null) return
        const target = section.querySelector<HTMLElement>('[data-input-entrance="' + category + '"]')
          ?? (category === 'pending' ? section.querySelector<HTMLElement>('[data-wf-settings]') : null)
          ?? section.querySelector<HTMLElement>('[data-wf-source]')
          ?? section.querySelector<HTMLElement>('[data-input-entrance="pending"], [data-input-entrance="T"]')
        if (target === null) return
        compactFocus.current = null
        if (section.ownerDocument.activeElement === section.ownerDocument.body) target.focus({ preventScroll: true })
      },
      select: (category: InputDisclosure, returnFocus: boolean) => {
        if (progress.state === 'ready' && authorized(progress.value)) setOpening({ category, reader: identity, cut: inputOpeningCut(progress.value), returnFocus })
      } })
    return inputFrame(t, disclosure, regionId + '-summary', decisionCount === undefined ? fallback : decisionCount, content)
  }
  return h(InputSnapshot, { ...props, key: JSON.stringify([recheck, assignedProof]), recheck: recheck > 0 || opening !== null || explicitFull || assignedProof !== undefined,
    summaryAvailable: true, summaryIdentity: identity, assignedProof,
    readingControl: { disclosure, decisionCount, reading, setReading, regionId, opening, clearOpening,
      ...(explicitFull ? { returnToCompact: () => { setReading(null); setExplicitFullKey(null) } } : {}),
      ...(props.readProgress !== undefined && progress.state !== 'unsupported' && !explicitFull ? { saveCompactFocus: (category: InputDisclosure) => { compactFocus.current = category } } : {}) } })
}
function InputSnapshot(props: PropsRuntime<'conversation.input.dock'> & SummaryFace & { readonly observer: SessionObservation; readonly summaryAvailable: boolean; readonly summaryIdentity: string; readonly assignedProof: string | undefined; readonly recheck: boolean; readonly readingControl: InputReadingControl }): ReactElement | null {
  const { observer, recheck } = props
  const port = inputObservationPorts.get(observer)
  // A different holder may keep the previous full snapshot alive. Fence it on
  // recovery even if coarse lightweight identity/scope still match. Refresh
  // an existing holder; with none, the subsequent retain starts its own read.
  const [prior] = useState(() => recheck ? new WeakSet([observer.getSnapshot()]) : undefined)
  const previousIdentity = useRef(props.summaryIdentity)
  const awaitingHandoff = previousIdentity.current !== props.summaryIdentity
  useLayoutEffect(() => {
    previousIdentity.current = props.summaryIdentity
    if (recheck) void observer.refresh()
    return port?.watch(props.summary, props.summaryIdentity, props.assignedProof)
  }, [observer, port, props.summary, props.summaryIdentity, props.assignedProof, recheck])
  const pending = useSyncExternalStore(observer.subscribe, port?.pending ?? inputNotPending, inputNotPending)
  const proof = pending === undefined ? undefined : verifiedInputTarget(props.summary, props.sessionId)
  return h(ObservedInputSummary, { ...props, prior, awaitingHandoff, inputPending: proof !== undefined && provesInputTarget(pending, proof) })
}
const INPUT_DISCLOSURES = {
  T: { entrance: '查看 T 任务占位', region: 'T 任务占位详情', color: deliveryBlue },
  S: { entrance: '查看 S 在跑子代理', region: 'S 在跑详情', color: 'var(--dsw-alias-state-done-primary, #7460c8)' },
  M: { entrance: '查看负责中成员', region: '团队成员详情', color: 'var(--dsw-alias-state-done-primary, #7460c8)' },
  pending: { entrance: '查看待你裁决事项', region: '待你裁决详情', color: 'var(--dsw-alias-state-error-primary, #dc4444)' },
  awaiting: { entrance: '查看记录核对', region: '记录核对详情', color: 'var(--dsw-alias-label-secondary, #61666b)' },
} as const
const inputSummaryStyle = { boxSizing: 'border-box' as const, display: 'flex', flexDirection: 'column' as const, alignItems: 'center', textAlign: 'center' as const, width: '100%', fontSize: '13px', padding: '8px 4px 8px 12px', minWidth: 0, overflowWrap: 'anywhere' as const, gap: '4px', lineHeight: 1.5 }
const inputTextButtonStyle = { background: 'none', border: 0, padding: 0, color: 'inherit', font: 'inherit', cursor: 'pointer', textDecoration: 'underline', textUnderlineOffset: '2px' } as const
let nextInputDisclosureId = 0
function inputReadFailure(view: ClientSessionSnapshot, scope: string): string | null {
  const row = view.health.find(row => row.scope === scope && (row.status === 'unknown' || row.status === 'restricted'))
  return row === undefined ? null : (row.status === 'restricted' ? '受限：' : '未知：') + (row.reason ?? '未返回可读数据')
}
function inputRecords(view: ClientSessionSnapshot): InstrumentSnapshot | null { return inputReadFailure(view, 'records') === null ? view.records : null }
function inputWindows(view: ClientSessionSnapshot): WindowSnapshot | null { return inputReadFailure(view, 'windows') === null ? view.windows : null }
/** Strict decision membership: pending-user and business awaiting are independent flags. */
function isPendingUserDecision(row: DecisionRecord): boolean { return row.value.pending === true && row.value.addressee?.kind === 'user' }
function isAwaitingImplementation(row: DecisionRecord): boolean { return row.value.awaitingImplementation === true }
function isNonUserPending(row: DecisionRecord): boolean { return row.value.pending === true && row.value.addressee?.kind !== 'user' }
function needsRecordCheck(records: InstrumentSnapshot | null): boolean {
  if (records === null || !Array.isArray(records.decisions)) return true
  const s = records.summary
  return s.awaitingImplementationCount !== 0 || records.decisions.some(row => isAwaitingImplementation(row) || isNonUserPending(row))
    || s.pendingUserDecisionCount !== uniqueDecisionRecords(records.decisions).filter(isPendingUserDecision).length
    || typeof s.pendingDecisionCount !== 'number' || typeof s.pendingUserDecisionCount !== 'number' || s.pendingDecisionCount !== s.pendingUserDecisionCount
}
function decisionRecordKey(row: DecisionRecord): string { return row.workflowId + '\u0000' + row.decisionId }
/** Duplicate projection rows never become a second editor or a second queue item. */
function uniqueDecisionRecords(rows: readonly DecisionRecord[]): readonly DecisionRecord[] {
  const seen = new Set<string>()
  const result: DecisionRecord[] = []
  for (const row of rows) {
    const key = decisionRecordKey(row)
    if (seen.has(key)) continue
    seen.add(key)
    result.push(row)
  }
  return result
}
function decisionAddresseeText(row: DecisionRecord): string {
  const addressee = row.value.addressee
  if (addressee === undefined) return '缺省（未指定）'
  return addressee.kind + (addressee.principalId ? ' · ' + addressee.principalId : '') + (addressee.label ? ' · ' + addressee.label : '')
}
/** The authorized summary count stays authoritative; a disagreement is diagnosed, never recomputed. */
function decisionSummaryMismatch(label: string, summary: unknown, listLength: number): ReactElement | null {
  if (typeof summary !== 'number' || !Number.isSafeInteger(summary) || summary < 0 || summary === listLength) return null
  return diagnostic(label + '摘要计数 ' + summary + ' 与当前可显示列表 ' + listLength + ' 条不一致；不从列表重算计数，请刷新后核实授权快照。')
}
function technicalDetails(value: unknown, t: DecisionText = zh => zh): ReactElement { return h('details', null, h('summary', null, t('技术详情', 'Technical details')), pretty(value)) }
function workflowIdentity(records: InstrumentSnapshot | null, workflowId: string): string {
  const workflow = records?.workflows?.find(row => row.workflowId === workflowId)
  return workflow === undefined ? workflowId : workflow.value.title + '（' + workflowId + '）'
}
/** Capability absence is an old endpoint, never evidence of zero references. */
function taskReferenceRows(records: InstrumentSnapshot | null): InstrumentSnapshot['taskReferences'] | null {
  return records?.capabilities?.taskReferences === true && Array.isArray(records.taskReferences) ? records.taskReferences : null
}
function taskReferenceMarkersSupported(records: InstrumentSnapshot | null): boolean {
  // Older endpoints do not guarantee that the absence of a marker means unmarked.
  const capabilities: (InstrumentSnapshot['capabilities'] & { readonly taskReferenceProgress?: true }) | undefined = records?.capabilities
  return capabilities?.taskReferences === true && capabilities.taskReferenceProgress === true
}
function taskReferenceCount(records: InstrumentSnapshot | null, t: DecisionText = zh => zh): string {
  return records?.capabilities?.taskReferences === true ? countText(records.summary.totalTaskReferences) : t('未知', 'Unknown')
}
function TaskReferenceMarker(props: { readonly t: DecisionText; readonly value: unknown }): ReactElement {
  const { t } = props
  const marker = readTaskMarker(props.value)
  return h('div', { role: 'group', 'aria-label': t('任务标记详情', 'Task marker details') },
    h('p', { style: decisionBodyStyle }, marker === null ? t('任务标记未知', 'Task marker unknown') : t('任务标记：', 'Task marker: ') + taskMarkerLabel(marker === 'unmarked' ? marker : marker.status, t) + t('（本地报告，不代表源状态）', ' (local report, not source status)')),
    marker === null || marker === 'unmarked' ? null : h('p', { style: decisionBodyStyle },
      t('标记作者：', 'Marker author: ') + marker.author.kind + ' / ' + marker.author.principalId + ' · ', decisionTime(t('标记时间', 'Marked at'), marker.recordedAt, t('标记时间未知', 'Marker time unknown'))),
    marker !== null && marker !== 'unmarked' && marker.status === 'blocked'
      ? h('div', null,
        h('p', { style: decisionBodyStyle }, t('阻塞原因：', 'Blocked because: ') + marker.blocker.reason),
        h('p', { style: decisionBodyStyle }, t('阻塞负责人：', 'Blocker owner: ') + marker.blocker.owner),
        h('p', { style: decisionBodyStyle }, t('恢复条件：', 'Resume when: ') + marker.blocker.resumeWhen)) : null)
}
function TaskReferenceItem(props: { readonly t: DecisionText; readonly row: InstrumentSnapshot['taskReferences'][number] | InstrumentCurrentTaskReference; readonly showMarker: boolean }): ReactElement {
  const { t } = props
  const row = props.row, value = row.value
  const source = value.source
  const provenance = row.provenance ?? (value.progress === undefined && 'history' in row ? row.history?.find(change => change.revision === row.revision) : undefined)
  return h('details', { style: { borderTop: decisionBorder, padding: '8px 0', minWidth: 0, overflowWrap: 'anywhere' } },
    h('summary', { style: { cursor: 'pointer', whiteSpace: 'normal', lineHeight: 1.6 } }, taskHandle(t, row.workflowId, row.localTicketId), value.label && ' · ' + value.label),
    h('div', { style: { paddingInlineStart: '12px', minWidth: 0 } },
      h('p', { style: decisionBodyStyle }, t('引用修订 ', 'Reference revision ') + row.revision),
      props.showMarker ? h(TaskReferenceMarker, { t, value }) : null,
      h('p', { style: decisionBodyStyle }, t('来源：作者报告（authored），未核验；未观察源状态。', 'Source: authored, unverified. Source status not observed.')),
      h('p', { style: decisionBodyStyle }, source.kind === 'external' ? t('外部任务：', 'External task: ') + source.instance + ' / ' + source.project + ' / ' + source.taskId
        : source.kind === 'repository' ? t('仓内任务：', 'Repository task: ') + source.repositoryAnchor + ' / ' + source.relativePath + (source.anchor ? ' # ' + source.anchor : '') : t('未核验来源（unverified）', 'Unverified source')),
      h('p', { style: decisionBodyStyle }, t('导航位置（仅文本）：', 'Location (text only): ') + value.locator),
      provenance === undefined ? h('p', null, t('来源报告作者与时间未知', 'Report author and time unknown')) : h('p', { style: decisionBodyStyle },
        t('报告作者：', 'Report author: ') + provenance.author.kind + ' / ' + provenance.author.principalId + ' · ', decisionTime(t('本地报告时间', 'Reported at'), provenance.recordedAt, t('报告时间未知', 'Report time unknown'))),
      h(DecisionTechnicalDetails, { label: t('引用技术详情与历史（不证明来源时效）', 'Reference details and history (not proof of source freshness)'), value: row })))
}
function TaskReferences(props: { readonly t?: DecisionText; readonly view: ClientSessionSnapshot }): ReactElement {
  const t: DecisionText = props.t ?? (zh => zh)
  const records = inputRecords(props.view), rows = taskReferenceRows(records)
  const showMarker = taskReferenceMarkersSupported(records)
  return h('section', { 'aria-label': t('任务引用', 'Task references'), style: { minWidth: 0, overflowWrap: 'anywhere' } },
    props.view.deliveryMap ? h(DeliveryRows, { map: props.view.deliveryMap, t, other: rows, windowReadAt: props.view.windowReadAt, leases: inputWindows(props.view)?.tickets, filter: 'all' }) : null,
    h('h4', null, (props.view.deliveryMap ? t('其他引用 ', 'Other references ') : t('任务引用 ', 'Task references ')) + taskReferenceCount(records, t) + t(' · 旧票 ', ' · Legacy tickets ') + (records === null ? t('未知', 'Unknown') : countText(records.summary.totalTickets)) + t('（业务报告）', ' (reported)')),
    rows === null ? diagnostic(t('任务引用读取能力未知或不支持（旧端可能缺少能力标记）；不是 0，不创建替代业务票。', 'Task reference support is unknown or unavailable. This does not mean zero; no substitute tickets are created.'))
      : h('div', null, diagnostic(t(countingScopeText(records!.summary.countingScope), records!.summary.countingScope === 'assignment' ? 'Assignment scope' : records!.summary.countingScope === 'instance' ? 'Instance scope' : 'Unknown scope') + t('；仅本地引用，不是外部任务总数或完成率。', '; local references only, not an external task count or completion rate.')),
        rows.length === 0 ? props.view.deliveryMap ? null : diagnostic(t('本次授权投影没有任务引用。', 'No task references in the authorized view.')) : rows.map(row => h(TaskReferenceItem, { t, key: JSON.stringify([row.workflowId, row.localTicketId]), row, showMarker }))))
}
function resolveTask(records: InstrumentSnapshot | null, workflowId: string, ticketId: string, t: DecisionText) {
  const reference = taskReferenceRows(records)?.find(row => row.workflowId === workflowId && row.localTicketId === ticketId)
  const ticket = records?.tickets?.find(row => row.workflowId === workflowId && row.localTicketId === ticketId)
  const title = reference !== undefined ? t(' · 任务引用 · ', ' · Task reference · ') + (reference.value.label ?? reference.value.locator) : ticket === undefined ? '' : t(' · 旧票报告 · ', ' · Legacy ticket · ') + ticket.value.title
  return { reference, ticket, title }
}
function ticketStatusText(records: InstrumentSnapshot, ticket: InstrumentSnapshot['tickets'][number], t: DecisionText = zh => zh): string {
  const workflow = records.workflows.find(row => row.workflowId === ticket.workflowId)
  return Object.entries(ticket.value.statuses).map(([axisKey, keys]) => {
    const axis = workflow?.value.axes.find(row => row.axisKey === axisKey)
    return (axis?.label ?? axisKey) + t('：', ': ') + (keys.length === 0 ? t('未报告', 'Not reported') : keys.map(key => axis?.statuses.find(row => row.statusKey === key)?.label ?? key).join(t('、', ', ')))
  }).join(' · ') || t('未报告状态', 'Status not reported')
}
function inputTicketDetails(view: ClientSessionSnapshot, t: DecisionText = zh => zh, openSource?: OpenSource): ReactElement {
  if (view.deliveryMap) return h('div', null, h(DeliveryRows, { map: view.deliveryMap, t, other: taskReferenceRows(inputRecords(view)), windowReadAt: view.windowReadAt, leases: inputWindows(view)?.tickets, filter: 'T', openSource }),
    h('details', { 'data-wf-receipts': '' }, h('summary', { style: { cursor: 'pointer' } }, t('单独查看宿主占位回执', 'Inspect separate host leases')), hostTicketDetails(view, t)))
  return hostTicketDetails(view, t)
}
function hostTicketDetails(view: ClientSessionSnapshot, t: DecisionText): ReactElement {
  const windows = inputWindows(view), records = inputRecords(view)
  const showMarker = taskReferenceMarkersSupported(records)
  if (windows === null) return diagnostic(t('任务占位未知：', 'Task occupancy unknown: ') + (inputReadFailure(view, 'windows') ?? t('未返回窗口；不是空清单或 0', 'No window returned; not an empty list or zero')))
  const held = Array.isArray(windows.tickets) ? windows.tickets.filter(row => row.held === true) : null
  return h('div', { style: { minWidth: 0, overflowWrap: 'anywhere' } },
    diagnostic(t('实例总占用 T ', 'Instance T usage ') + countText(windows.T.used) + t(' / 参考 ', ' / Reference ') + (windows.T.capacity === null ? t('未配置', 'Not configured') : capacityText(windows.T.capacity)) + t('；仅作规模提示，不是硬名额。', '; for scale only, not a hard limit.')),
    diagnostic(windows.scope?.kind === 'assigned' ? t('当前可见 scope：分配范围，明细只是子集，不能从子集重算实例总数。', 'Assignment scope: details are a subset, not an instance total.') : windows.scope?.kind === 'coordinator' ? t('当前可见 scope：协调者实例范围。', 'Scope: coordinator instance.') : t('当前可见 scope 未知，不从明细重算实例总数。', 'Scope unknown; do not infer instance totals.')),
    records === null ? diagnostic(t('票账本未知：', 'Ticket ledger unknown: ') + (inputReadFailure(view, 'records') ?? t('未返回账本', 'Ledger not returned')) + t('；保留显式占位身份。', '; explicit occupancy IDs retained.')) : null,
    taskReferenceRows(records) === null ? diagnostic(t('任务引用读取能力未知或不支持；未解析 handle 不视为业务票或空清单。', 'Task reference support unknown or unavailable. Unresolved handles do not imply tickets or an empty list.')) : null,
    held === null ? diagnostic(t('占位明细未知：未返回占位记录。', 'Occupancy unknown: no records returned.')) : h('div', null,
      diagnostic(t('本次可展示 held=true 占位 ', 'Visible held entries: ') + held.length + t(' 条。', '.')),
      held.map(row => {
        const { reference, ticket, title } = resolveTask(records, row.workflowId, row.localTicketId, t)
        return h('article', { key: JSON.stringify([row.workflowId, row.localTicketId]) },
          h('p', { style: { margin: '8px 0 4px' } }, h('strong', null, taskHandle(t, row.workflowId, row.localTicketId), ' · ', taskGeneration(t, row.generation)),
            title,
            reference?.value.source.kind === 'external' && t(' · 外部任务：', ' · External task: ') + reference.value.source.taskId),
          h('p', { style: { color: decisionSecondary, fontSize: '12px' } }, t('工作流：', 'Workflow: ') + workflowIdentity(records, row.workflowId), t(' · held=true 占位', ' · held=true')),
          reference === undefined ? h('p', null, ticket === undefined || records === null ? t('票标题/状态未在当前授权账本返回。', 'No ticket title or status returned in the authorized ledger.') : ticketStatusText(records, ticket, t)) : h(TaskReferenceItem, { t, row: reference, showMarker }), technicalDetails(row, t))
      })),
    records === null ? null : h('details', null, h('summary', null, t('全部状态定义与计数（含零值）', 'All status definitions and counts (including zero)')),
      records.summary.statusCounts.map(axis => h('div', { key: axis.workflowId + ':' + axis.axisKey },
        h('p', null, axis.workflowId + ' / ' + axis.label + '（' + axis.counting + t('） · 未报告 ', '） · Unreported ') + countText(axis.unreported)),
        axis.statuses.map(status => h('p', { key: status.statusKey }, status.label + ' [' + status.statusKey + '] ' + countText(status.count) + (status.meaning ? ' · ' + status.meaning : '')))))))
}
const decisionBorder = '1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.22))'
const decisionSecondary = 'var(--dsw-alias-label-secondary, #61666b)'
const decisionBodyStyle = { margin: '8px 0', whiteSpace: 'pre-wrap' as const, overflowWrap: 'anywhere' as const }
function DecisionTechnicalDetails(props: { readonly value: unknown; readonly label?: string }): ReactElement {
  const [open, setOpen] = useState(false)
  return h('details', { onToggle: (event: SyntheticEvent<HTMLDetailsElement>) => { if (event.target === event.currentTarget) setOpen(event.currentTarget.open) }, style: { borderTop: decisionBorder, padding: '8px 0', minWidth: 0 } },
    h('summary', { style: { cursor: 'pointer' } }, props.label ?? '技术详情'), open ? pretty(props.value) : null)
}
function decisionLongText(label: string, text: string | null | undefined): ReactElement | null {
  return text ? h('details', { style: { borderTop: decisionBorder, padding: '8px 0' } }, h('summary', { style: { cursor: 'pointer' } }, label), h('p', { style: decisionBodyStyle }, text)) : null
}
// Optional authorized READ metadata; not a stored DecisionValue or a creation guess from retained history.
type DecisionReadingRow = DecisionRecord & InstrumentDecisionTime
function decisionTime(label: string, value: number | undefined, unknown: string): ReactElement {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || !Number.isFinite(new Date(value).getTime())) return h('span', null, unknown)
  return h('span', null, label + ' ', h('time', { dateTime: new Date(value).toISOString() }, new Intl.DateTimeFormat(undefined, {
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, timeZoneName: 'longOffset',
  }).format(value)))
}
/** Template placeholders are one line; authored reading text remains untouched. */
function templateLine(value: string): string { return value.replace(/\r\n|[\n\r\u0085\u2028\u2029]/g, ' ') }
function markedDecisionOption(value: DecisionRecord['value']) {
  const recommendation = value.recommendation?.trim()
  const matches = recommendation ? (value.options ?? []).filter(option => option.key === recommendation || option.label === recommendation) : []
  return matches.length === 1 ? matches[0] : undefined
}
function useDecisionText(locale?: WorkflowLocale): DecisionText {
  const subscribe = useCallback((listener: () => void) => locale?.subscribe?.(listener) ?? (() => {}), [locale])
  useSyncExternalStore(subscribe, () => locale?.getSnapshot?.().active, () => undefined)
  return (zh, en) => locale?.resolveText({ zh, en }) ?? zh
}
interface DecisionBodyProps {
  readonly t: DecisionText
  readonly decision: DecisionReadingRow
  readonly access?: DecisionTemplateAccess | undefined
  readonly answer?: { readonly busy: boolean; readonly choose: (label: string) => void } | undefined
}
function DecisionBody(props: DecisionBodyProps): ReactElement {
  const { value, revision } = props.decision, { t } = props
  return h('div', { style: { minWidth: 0, lineHeight: 1.65, overflowWrap: 'anywhere' } },
    h('h4', { style: { ...decisionBodyStyle, fontSize: '1em', fontWeight: 600 } }, t('问题：', 'Question: '), value.question),
    value.context ? h('p', { style: decisionBodyStyle }, h('strong', null, t('背景：', 'Background: ')), value.context) : null,
    h(DecisionOptions, { ...props, key: revision }),
    h(DecisionRecommendationProvenance, { row: props.decision }))
}
function DecisionOptions(props: DecisionBodyProps): ReactElement {
  const { decision: row, access, answer, t } = props, value = row.value
  const [message, setMessage] = useState<string | null>(null)
  const options = value.options ?? [], recommended = markedDecisionOption(value)
  const ordered = recommended === undefined ? options : [recommended, ...options.filter(option => option !== recommended)]
  const recommendationNote = recommended !== undefined || options.length === 0 ? null
    : value.recommendation?.trim() ? t('这条建议未指向唯一选项，未标记推荐。', 'No single option matches the recommendation.')
      : options.length > 1 && isPendingUserDecision(row) ? t('未记录推荐选项。', 'No recommended option was recorded.') : null
  const available = access?.actions !== null && access?.actions !== undefined && isPendingUserDecision(row)
  const insert = (label: string | null): void => {
    if (!access?.actions || !access.current(row)) { setMessage(t('未插入：会话、显示许可或事项已变更，请重新读取。', 'Not inserted. The session, display permission or decision changed. Reload and try again.')); return }
    try {
      const span = access.actions.captureInsertion()
      if (!span || !Number.isSafeInteger(span.start) || !Number.isSafeInteger(span.end) || !Number.isSafeInteger(span.draftRev) || span.start < 0 || span.end < 0 || span.draftRev < 0) {
        setMessage(t('未插入：无法确认当前输入位置，请重新读取。', 'Not inserted. The insertion point is unknown. Reload and try again.')); return
      }
      if (span.start !== span.end) { setMessage(t('未插入：请取消输入框中的非空选区后重试，不会覆盖已有选择。', 'Not inserted. Clear the selection and try again. Selected text was not replaced.')); return }
      if (!access.current(row)) { setMessage(t('未插入：会话或事项已变更，请重新读取。', 'Not inserted. The session or decision changed. Reload and try again.')); return }
      const text = '关于待裁决项: ”' + templateLine(value.question) + '”\n' + (label === null ? '我认为：' : '我认可 “' + templateLine(label) + '”')
      setMessage(access.actions.insertText(text, span) === true ? t('仅插入输入框，尚未发送或记录裁决。', 'Inserted into the composer. Nothing has been sent or recorded.') : t('未插入：草稿已变更或输入框已锁定，请重试。', 'Not inserted. The draft changed or is locked. Try again.'))
    } catch (error) { setMessage(t('未插入：', 'Not inserted: ') + errorText(error)) }
  }
  const ownAnswer = t('我有自己的看法……', 'Write my own answer…')
  const optionText = (option: typeof options[number]): ReactElement | string => {
    const prefix = (option === recommended ? t('推荐 · ', 'Recommended · ') : '') + option.key + t('：', ': ')
    if (answer) return h('span', null, prefix, h(Button, { type: 'button', disabled: answer.busy, onClick: () => answer.choose(option.label),
      style: { textAlign: 'left', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxWidth: '100%', height: 'auto' } }, option.label))
    const label = prefix + option.label
    if (access === undefined) return label
    return h('button', { type: 'button', 'aria-label': t('插入选项：', 'Insert option: ') + option.label, disabled: !available, onClick: () => insert(option.label),
      style: { ...inputTextButtonStyle, textAlign: 'left', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxWidth: '100%' } }, label)
  }
  return h('div', access === undefined ? null : { role: 'group', 'aria-label': t('裁决文字模板', 'Reply templates') },
    ordered.map(option => h('p', { key: option.key, 'data-decision-option': option.key, style: { ...decisionBodyStyle,
      padding: option === recommended ? '8px' : '4px 0', border: option === recommended ? '1px solid var(--dsw-alias-state-done-primary, #7460c8)' : undefined,
      color: option === recommended ? 'var(--dsw-alias-state-done-primary, #7460c8)' : 'var(--dsw-alias-state-business-primary, #2563eb)' } }, optionText(option))),
    value.recommendation ? h('p', { style: decisionBodyStyle }, h('strong', null, t('建议：', 'Recommendation: ')), value.recommendation) : null,
    recommendationNote === null ? null : h('small', { style: { color: decisionSecondary } }, recommendationNote),
    value.impact ? h('p', { style: decisionBodyStyle }, h('strong', null, t('影响与代价：', 'Impact and trade-offs: ')), value.impact) : null,
    access === undefined ? null : h('button', { type: 'button', 'aria-label': ownAnswer, disabled: !available, onClick: () => insert(null), style: inputTextButtonStyle }, ownAnswer),
    access === undefined || available ? null : h('p', { style: { color: decisionSecondary, fontSize: '12px' } }, t('文字模板不可用：宿主缺少公开输入 API 或此事项已不属于待你裁决；仍可阅读并在原聊天中答复。', 'Reply templates unavailable: the host lacks input support or this question is no longer pending. You can still reply in the original chat.')),
    message === null ? null : diagnostic(message))
}
/** Semantic details supports multi-line previews and native keyboard/touch disclosure without truncating the full question. */
function DecisionReadingItem(props: { readonly t: DecisionText; readonly decision: DecisionReadingRow; readonly decisionOnly: boolean; readonly records: InstrumentSnapshot; readonly open?: boolean | undefined; readonly updated?: boolean; readonly edit?: (() => void) | undefined; readonly onOpen?: (open: boolean) => void; readonly template?: DecisionTemplateAccess | undefined }): ReactElement {
  const row = props.decision, value = row.value, { t } = props
  const source = row.history?.find(change => change.revision === row.revision)
  const workflow = props.records.workflows?.find(item => item.workflowId === row.workflowId)?.value.title ?? row.workflowId
  const preview = Array.from(value.question).slice(0, 96).join('') + (Array.from(value.question).length > 96 ? '…' : '')
  return h('details', { 'data-decision-item': decisionRecordKey(row), open: props.open, onToggle: (event: SyntheticEvent<HTMLDetailsElement>) => { if (event.target === event.currentTarget) props.onOpen?.(event.currentTarget.open) }, style: { borderTop: decisionBorder, padding: '10px 0', minWidth: 0, color: 'var(--dsw-alias-label-primary, CanvasText)', overflowWrap: 'anywhere' } },
    h('summary', { style: { cursor: 'pointer', lineHeight: 1.6 } },
      h('span', { style: { fontWeight: 600 } }, preview),
      h('span', { style: { display: 'block', color: decisionSecondary, fontSize: '12px' } }, (props.decisionOnly ? '' : workflow + ' · ') + value.status + ' · ', decisionTime(t('首次登记', 'Registered'), row.registration?.recordedAt, t('创建时间未知', 'Registration time unknown')), ' · ', decisionTime(t('业务更新', 'Updated'), row.updatedAt, t('业务更新时间未知', 'Update time unknown')), props.updated ? t(' · 已更新 / 已解决：此事项已不在原分类', ' · Updated or resolved: no longer in this category') : null)),
    h('div', { style: { padding: '4px 0 0 12px', lineHeight: 1.65, minWidth: 0 } },
      h(DecisionBody, { t, decision: row, access: props.template }),
      !props.decisionOnly && value.ticketIds?.length ? h('p', { style: decisionBodyStyle }, t('关联任务（引用 / 旧票报告）：', 'Related tasks (references / legacy reports): ') + value.ticketIds.map(id => taskHandle(t, row.workflowId, id) + resolveTask(props.records, row.workflowId, id, t).title).join(t('；', '; '))) : null,
      decisionLongText(t('已记录结果', 'Recorded result'), decisionResultText(value.result)),
      h('details', { style: { borderTop: decisionBorder, padding: '8px 0' } }, h('summary', null, t('标识与来源', 'Identifiers and sources')),
        h('p', { style: decisionBodyStyle }, '工作流：' + row.workflowId + ' · 事项：' + row.decisionId + ' · 裁决者：' + decisionAddresseeText(row)),
        source === undefined ? h('p', null, '当前版本来源未知') : h('p', { style: decisionBodyStyle }, '来源（authored）：' + source.author.kind + ' / ' + source.author.principalId + ' · 修订 ' + source.revision + (source.references.length ? ' · 引用：' + source.references.join('；') : ''))),
      props.decisionOnly ? null : h(DecisionTechnicalDetails, { label: t('技术详情', 'Technical details'), value: row }),
      props.edit && !(props.decisionOnly && props.updated) ? h(Button, { variant: 'ghost', onClick: props.edit, size: 'sm', style: { marginTop: '8px', maxWidth: '100%', height: 'auto', whiteSpace: 'normal', overflowWrap: 'anywhere', textAlign: 'left' } }, props.decisionOnly ? t('答复此项', 'Reply') : t('阅读 / 编辑：', 'Read / edit: ') + preview) : null))
}
/** Mount with an authorization identity key. Open items retain their original region on classification changes. */
function DecisionQueues(props: { readonly labels?: DecisionText; readonly t: DecisionText; readonly view: ClientSessionSnapshot; readonly edit?: (row: DecisionRecord) => void; readonly template?: DecisionTemplateAccess }): ReactElement {
  const t: DecisionText = props.labels ?? (zh => zh)
  const records = inputRecords(props.view)
  const [opened, setOpened] = useState<Record<string, readonly string[]>>({ pending: [], check: [], other: [] })
  if (records === null || !Array.isArray(records.decisions)) return diagnostic(t('裁决账本未知：未返回授权事项列表，不作空清单或 0。', 'Decision ledger unknown: no authorized list returned. Do not infer an empty list or zero.'))
  const all = uniqueDecisionRecords(records.decisions)
  const matches = { pending: isPendingUserDecision, check: (row: DecisionRecord) => isAwaitingImplementation(row) || isNonUserPending(row), other: (row: DecisionRecord) => !isPendingUserDecision(row) && !isAwaitingImplementation(row) && !isNonUserPending(row) }
  const rows = (group: keyof typeof matches): readonly DecisionRecord[] => all.filter(row => matches[group](row) || opened[group]!.includes(decisionRecordKey(row)))
  const items = (group: keyof typeof matches): readonly ReactElement[] => rows(group).map(row => h('article', { key: decisionRecordKey(row), 'data-decision-key': props.view.sessionId + ':' + row.workflowId + ':' + row.decisionId },
    h(DecisionReadingItem, { t: props.t, decision: row, records, decisionOnly: props.view.policy.decisionOnly, template: props.template, updated: !matches[group](row), edit: props.edit === undefined ? undefined : () => props.edit!(row),
      onOpen: (open: boolean) => setOpened(current => { const key = decisionRecordKey(row), keys = current[group]!; return { ...current, [group]: open ? [...new Set([...keys, key])] : keys.filter(item => item !== key) } }) })))
  return h('div', { style: { minWidth: 0, textAlign: 'left' } },
    h('section', { 'aria-label': t('待你裁决', 'Pending your decision') }, h('h4', { style: { fontSize: '14px', margin: '12px 0 6px' } }, t('待你裁决 ', 'Pending your decision ') + countText(records.summary.pendingUserDecisionCount)),
      decisionSummaryMismatch(t('待你裁决', 'Pending your decision'), records.summary.pendingUserDecisionCount, all.filter(isPendingUserDecision).length),
      rows('pending').length ? items('pending') : h('p', { style: { fontSize: '12px', color: decisionSecondary } }, t('本次授权账本未返回待你裁决事项；不从空明细重算摘要计数。', 'No pending decisions returned in this authorized view. The summary count remains authoritative.'))),
    props.view.policy.decisionOnly ? null : h('section', { 'aria-label': t('记录核对', 'Record checks') }, h('h4', { style: { fontSize: '14px', margin: '12px 0 6px' } }, t('记录核对', 'Record checks')), recordCheckFacts(records, t), items('check')),
    props.view.policy.decisionOnly ? null : h('details', { 'aria-label': t('其他裁决记录', 'Other decisions') }, h('summary', { style: { fontSize: '13px', color: decisionSecondary, cursor: 'pointer' } }, t('其他裁决记录（不是待你裁决） · ', 'Other decisions (not awaiting you) · ') + all.filter(matches.other).length + t(' 条', '')), items('other')))
}
function decisionReadingIdentity(view: ClientSessionSnapshot): string {
  const scope = view.records?.scope
  const scopeIdentity = scope?.kind === 'assigned' ? [scope.kind, scope.workflowId, Array.isArray(scope.ticketIds) ? [...scope.ticketIds].sort() : null] : scope?.kind ?? null
  return JSON.stringify([summaryReadingIdentity(view), view.policyGrants.revision, scopeIdentity, inputRecords(view) !== null])
}
function recordCheckFacts(records: InstrumentSnapshot, t: DecisionText = zh => zh): ReactElement {
  const rows = Array.isArray(records.decisions) ? uniqueDecisionRecords(records.decisions) : null
  return h('div', { style: { fontSize: '12px', color: decisionSecondary, lineHeight: 1.6 } },
    h('p', { style: { margin: '6px 0' } }, t('原待落实标记 ', 'Legacy implementation flags: ') + countText(records.summary.awaitingImplementationCount) + t('，不等于未完成任务；保留原始兼容标记，需按任务依据核对。', '. These are not unfinished task counts. Check the underlying tasks.')),
    h('p', { style: { margin: '6px 0' } }, t('非用户 pending 记录：', 'Pending for others: ') + (rows === null ? t('未知', 'Unknown') : rows.filter(isNonUserPending).length) + t('（当前授权列表）；与原待落实标记可重叠，不能相加。', ' (authorized list). May overlap with legacy flags; do not add them.')),
    rows === null ? diagnostic(t('核对清单未知：未返回授权事项列表，不作空清单或 0。', 'No authorized list returned. Count unknown, not zero.')) : h('div', null,
      decisionSummaryMismatch(t('原待落实标记', 'Legacy flags'), records.summary.awaitingImplementationCount, rows.filter(isAwaitingImplementation).length),
      decisionSummaryMismatch(t('待你裁决', 'Pending your decision'), records.summary.pendingUserDecisionCount, rows.filter(isPendingUserDecision).length)))
}
function inputDecisionDetails(view: ClientSessionSnapshot, category: 'pending' | 'awaiting', openedKeys: readonly string[], t: DecisionText, template?: DecisionTemplateAccess,
  disclosure?: { readonly expanded: readonly string[]; readonly toggle: (key: string, open: boolean) => void }): ReactElement {
  const records = inputRecords(view)
  if (records === null || !Array.isArray(records.decisions)) return diagnostic('裁决账本未知：' + (inputReadFailure(view, 'records') ?? '未返回可读事项'))
  // Keep deliberately opened identities; bodies always come from the current authorized projection.
  const decisions = openedKeys.flatMap(key => { const row = records.decisions.find(row => decisionRecordKey(row) === key); return row === undefined ? [] : [row] })
  return h('div', null, h('p', { style: { color: decisionSecondary, margin: '6px 0', fontSize: '12px' } }, countingScopeText(records.summary.countingScope) + '；只读查看，不标记已读或解决事项。可在原聊天中回答。'),
    decisions.length === 0 ? diagnostic('本次授权账本未返回此类事项；不从空明细重算摘要计数。') : null,
    category === 'awaiting' ? recordCheckFacts(records) : decisionSummaryMismatch('待你裁决', records.summary.pendingUserDecisionCount, uniqueDecisionRecords(records.decisions).filter(isPendingUserDecision).length),
    decisions.map(decision => {
      const key = decisionRecordKey(decision)
      return h(DecisionReadingItem, { key, t, decision, records, decisionOnly: view.policy.decisionOnly, template, open: disclosure?.expanded.includes(key),
        ...(disclosure === undefined ? {} : { onOpen: (open: boolean) => disclosure.toggle(key, open) }),
        updated: category === 'pending' ? !isPendingUserDecision(decision) : !(isAwaitingImplementation(decision) || isNonUserPending(decision)) })
    }))
}
// One explicit navigation selection per plugin activation; no business content, polling or Session retention.
interface NotificationReadingValue { readonly sessionId: string | null; readonly scope: string | null; readonly key: string | null; readonly identity: string | null; readonly summaryIdentity: string | null }
interface NotificationReading { readonly getSnapshot: () => NotificationReadingValue; readonly subscribe: (listener: () => void) => () => void; readonly select: (view: ClientSessionSnapshot | null, key: string | null) => void }
function summaryReadingIdentity(view: Pick<SessionSummary, 'sessionId' | 'instance' | 'caller' | 'policy'>): string {
  const i = view.instance, c = view.caller
  // A lightweight mode change invalidates older full views, open panels and draft actions.
  return JSON.stringify([view.sessionId, i.instrumentInstanceId, i.ownerSessionId, i.controlWorkspaceId, c.kind, c.principalId, c.sessionId, view.policy.decisionOnly === true])
}
function notificationReadingIdentity(view: ClientSessionSnapshot): string {
  return JSON.stringify([summaryReadingIdentity(view), view.policyGrants.revision])
}
function createNotificationReading(): NotificationReading {
  const empty = { sessionId: null, scope: null, key: null, identity: null, summaryIdentity: null }
  let value: NotificationReadingValue = empty
  const listeners = new Set<() => void>()
  return { getSnapshot: () => value, subscribe: listener => { listeners.add(listener); return () => { listeners.delete(listener) } },
    select: (view, key) => {
      const scope = view !== null && key !== null ? notificationScope(view) : null
      const next = view !== null && scope !== null ? { sessionId: view.sessionId, scope, key, identity: notificationReadingIdentity(view), summaryIdentity: summaryReadingIdentity(view) } : empty
      if (value.sessionId === next.sessionId && value.scope === next.scope && value.key === next.key && value.identity === next.identity) return
      value = next; for (const listener of listeners) listener()
    } }
}
/** Independent native header lifetime; no policy display gate or automatic navigation. */
interface NotificationFace { readonly summary: SummaryObserver; readonly observer: SessionObservation; readonly reading: NotificationReading }
function notificationSummaryIdentity(summary: SummaryObserver, sessionId: string, observation = summary.getSnapshot()): string | null {
  return summary.sessionId === sessionId && permitsCollaboration(observation, sessionId) ? summaryReadingIdentity(observation.value) : null
}
export function DecisionNotificationSeat(props: PropsRuntime<'conversation.session.header.utilities'> & NotificationFace): ReactElement | null {
  const { observer: summary } = useStableObservation(props.summary)
  const observation = useSummaryObservation(summary)
  const { observer, key } = useStableObservation(props.observer)
  const identity = notificationSummaryIdentity(summary, props.sessionId, observation)
  if (identity === null) return null
  const isEligible = (view: ClientSessionSnapshot): boolean => view.policy.collaborationEnabled === true && teamInputHint(view.team) === null && summaryReadingIdentity(view) === identity
    && notificationSummaryIdentity(summary, props.sessionId) === identity
  return h(DecisionNotifications, { key, sessionId: props.sessionId, observer, isEligible, onOpenDecision: (workflowId, decisionId) => {
    const latest = observer.getSnapshot()
    if (latest.status !== 'ready' || observer.sessionId !== props.sessionId || !isEligible(latest.value) || inputRecords(latest.value) === null) return
    const scope = notificationScope(latest.value), row = latest.value.records?.decisions.find(row => row.workflowId === workflowId && row.decisionId === decisionId)
    if (scope !== null && row !== undefined && isPendingUserDecision(row)) props.reading.select(latest.value, decisionRecordKey(row))
  } })
}
/** Reuse the native input dock, not a custom overlay or a second composer. */
type NotificationReaderProps = PropsRuntime<'conversation.input.dock'> & NotificationFace & DecisionInputFace
export function DecisionNotificationReader(props: NotificationReaderProps): ReactElement | null {
  const { observer: summary, key } = useStableObservation(props.summary)
  const observation = useSummaryObservation(summary)
  const summaryIdentity = notificationSummaryIdentity(summary, props.sessionId, observation)
  return summaryIdentity === null ? null : h(ObservedDecisionNotificationReader, { ...props, summary, summaryIdentity, key })
}
function ObservedDecisionNotificationReader(props: NotificationReaderProps & { readonly summaryIdentity: string }): ReactElement | null {
  const t = useDecisionText(props.workflowLocale)
  const observation = useObservation(props.observer), store = props.reading
  const selection = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
  const view = observation.status === 'ready' ? observation.value : null
  const scope = view === null ? null : notificationScope(view)
  const identityMatches = props.observer.sessionId === props.sessionId && (view === null || (view.sessionId === props.sessionId && notificationReadingIdentity(view) === selection.identity))
  const unknown = view === null || scope === null || inputRecords(view) === null
  const present = view?.records?.decisions.some(row => decisionRecordKey(row) === selection.key) === true
  const summaryMatches = (): boolean => selection.summaryIdentity === props.summaryIdentity && notificationSummaryIdentity(props.summary, props.sessionId) === props.summaryIdentity
  const valid = selection.sessionId === props.sessionId && selection.key !== null && identityMatches && (view === null || view.policy.collaborationEnabled === true && teamInputHint(view.team) === null)
    && summaryMatches() && (scope === null || scope === selection.scope) && (unknown || present)
  const close = (): void => { if (store.getSnapshot() === selection) store.select(null, null) }
  useEffect(() => { if (selection.sessionId === props.sessionId && !valid && selection.key !== null && store.getSnapshot() === selection) store.select(null, null) }, [store, valid, selection, props.sessionId])
  useEffect(() => () => { if (store.getSnapshot().sessionId === props.sessionId) store.select(null, null) }, [store, props.sessionId])
  if (!valid) return null
  const draftIsCurrent = (): boolean => {
    const latest = props.observer.getSnapshot()
    return store.getSnapshot() === selection && summaryMatches() && latest.status === 'ready' && teamInputHint(latest.value.team) === null
      && notificationReadingIdentity(latest.value) === selection.identity && notificationScope(latest.value) === selection.scope
  }
  return h('section', { 'aria-label': '通知裁决阅读', style: { boxSizing: 'border-box', width: 'calc(100% - 2 * var(--dsh-composer-side-clearance, 16px))', maxWidth: 'var(--dsh-composer-card-max-width, 952px)', marginInline: 'auto', padding: '8px 12px', maxHeight: '50vh', overflow: 'auto', overflowWrap: 'anywhere' } },
    h(Button, { type: 'button', onClick: close }, '关闭通知阅读'), unknown || view === null ? diagnostic('裁决读取未知；暂停显示正文，待相同授权范围恢复后继续阅读。') : inputDecisionDetails(view, 'pending', [selection.key!], t, decisionTemplateAccess(props, view, null, draftIsCurrent)))
}

function inputRunningDetails(view: ClientSessionSnapshot, props: PropsRuntime<'conversation.input.dock'> & SessionFace): ReactElement {
  const windows = inputWindows(view)
  const failure = inputReadFailure(view, 'native-executions')
  const assigned = inputRecords(view)?.scope?.kind === 'assigned' || windows?.scope?.kind === 'assigned' || view.caller.kind === 'agent'
  // Neither a persisted state nor execution leases prove live activity. This is a bounded observation, never a roster.
  const rows = failure !== null || assigned || !Array.isArray(view.nativeExecutions) ? null : view.nativeExecutions.filter(row => row.activity === 'running')
  return h('div', null,
    windows === null ? diagnostic('宿主在跑数未知：' + (inputReadFailure(view, 'windows') ?? '未返回窗口'))
      : diagnostic('宿主在跑数：' + countText(windows.S.used) + (hasKnownNativeRunningTotal(windows) ? '' : '（已知下界；总数未知）') + (windows.S.countReason ? ' · ' + windows.S.countReason : '')),
    diagnostic('本次可观测在跑明细：' + (rows === null ? '未知/受限' : rows.length + ' 条') + '；最近原生观测快照默认最多 64 行，明细可能不完整，即使条数相等也不代表完整在跑名册。租约仅作审计，不是实时名册。'),
    rows === null ? diagnostic('原生明细' + (failure ?? (assigned ? '受限：仅 owner 协调者可读取，不展示 sibling。' : '未知：未返回 nativeExecutions。')))
      : rows.length === 0 ? diagnostic('本次未返回 activity=running 的可观测记录，不代表没有在跑子代理。')
      : h(NativeSubagentTree, { ...props, view, rows, describeRow: nativeExecutionText }),
    windows?.S.depth == null ? diagnostic('深度结构未知/不可测量。') : h('div', null,
      diagnostic('深度结构：直接 ' + countText(windows.S.depth.direct) + ' · 更深 ' + countText(windows.S.depth.deeper) + ' · 深度未知 ' + countText(windows.S.depth.unknown)),
      Object.entries(windows.S.depth.levels).map(([level, count]) => h('p', { key: level }, '距离 ' + level + '：' + countText(count)))))
}
/** Exact scope comes only from a freshly authorized full result, not countingScope. */
function inputResumeCut(view: ClientSessionSnapshot, category: InputDisclosure): string | null {
  const scope = inputRecords(view)?.scope
  if (view.policy.workspaceVerified !== true || scope == null || scope.kind !== 'coordinator'
    && (scope.kind !== 'assigned' || !Array.isArray(scope.ticketIds))) return null
  const windows = inputWindows(view), windowScope = windows?.scope
  if (windows !== null && (windowScope == null || windowScope.kind !== 'coordinator'
    && (windowScope.kind !== 'assigned' || !Array.isArray(windowScope.ticketIds)))) return null
  return JSON.stringify([decisionReadingIdentity(view), windowScope?.kind === 'assigned'
    ? [windowScope.kind, windowScope.workflowId, [...windowScope.ticketIds].sort()] : windowScope?.kind ?? null,
  category === 'S' && inputReadFailure(view, 'native-executions') !== null, view.team?.role ?? null])
}
export function ObservedInputSummary(props: PropsRuntime<'conversation.input.dock'> & SessionFace & { readonly summaryAvailable?: boolean; readonly summaryIdentity?: string; readonly summary?: SummaryObserver; readonly assignedProof?: string | undefined; readonly awaitingHandoff?: boolean; readonly inputPending?: boolean; readonly prior?: WeakSet<Observation<ClientSessionSnapshot>> | undefined; readonly readingControl?: InputReadingControl }): ReactElement | null {
  const { observer, key } = useStableObservation(props.observer)
  const observation = useObservation(observer)
  const t = useDecisionText(props.workflowLocale)
  const { summary, sessionId, assignedProof } = props
  const summaryCut = (): boolean => assignedProof === undefined || summary?.getCurrentVersion() === assignedProof
  const target = summary === undefined || !summaryCut() ? undefined : verifiedInputTarget(summary, sessionId)
  const superseded = props.prior?.has(observation) === true
  const view = !superseded && observation.status === 'ready' && props.sessionId === observer.sessionId && observation.value.sessionId === props.sessionId
    && (props.summaryIdentity === undefined || summaryReadingIdentity(observation.value) === props.summaryIdentity)
    && (summary === undefined || target !== undefined && sameInputTarget(fullInputTarget(observation.value), target)) ? observation.value : null
  const currentSummaryPermits = (display: 'inputSummary' | 'rightPanel', identity = props.summaryIdentity): boolean => props.summary?.sessionId === props.sessionId
    && summaryCut() && permitsSummaryDisplay(props.summary.getSnapshot(), props.sessionId, display, identity)
  const shown = view?.policy.collaborationEnabled === true && view.policy.display.inputSummary && observer.getDisplay()?.inputSummary !== false
    && (props.summary === undefined || currentSummaryPermits('inputSummary', summaryReadingIdentity(view)))
  const permitKey = target === undefined ? null : JSON.stringify([target.identity, target.scope])
  const [permit, setPermit] = useState(() => ({ observer, sessionId, key: permitKey, allowed: false }))
  const same = permit.observer === observer && permit.sessionId === sessionId && permit.key === permitKey
  const allowed = view !== null ? shown : observation.status === 'unknown' && same && permit.allowed && currentSummaryPermits('inputSummary')
  if (!same || view !== null && permit.allowed !== shown) setPermit({ observer, sessionId, key: permitKey, allowed: shown })
  // The verified current lightweight result can show a noninteractive loading
  // shell while the authorized new input witness takes over from an old full
  // result. Keep the same DOM through the render-to-layout-effect handoff.
  const handingOff = props.awaitingHandoff === true && view === null && target !== undefined && observation.status === 'ready'
  const loading = (handingOff || superseded || props.inputPending === true || observation.status === 'unknown' && observation.error === null) && props.summaryAvailable === true
    && observer.sessionId === props.sessionId && currentSummaryPermits('inputSummary')
  const currentInput = useCallback((expected: ClientSessionSnapshot): boolean => {
    if (summary === undefined) return true
    if (assignedProof !== undefined && summary.getCurrentVersion() !== assignedProof) return false
    const proof = verifiedInputTarget(summary, sessionId), latest = observer.getSnapshot()
    return proof !== undefined && latest.status === 'ready' && matchesInputRead(latest.value, proof)
      && decisionReadingIdentity(latest.value) === decisionReadingIdentity(expected) && latest.value.team?.role === expected.team?.role
  }, [summary, sessionId, observer, assignedProof])
  const policyObserver = useMemo<SessionObservation>(() => summary === undefined ? observer : { ...observer, getSnapshot: () => {
    const state = observer.getSnapshot()
    if (state.status !== 'ready') return state
    if (assignedProof !== undefined && summary.getCurrentVersion() !== assignedProof) return SESSION_UNKNOWN
    const proof = verifiedInputTarget(summary, sessionId)
    return proof !== undefined && matchesInputRead(state.value, proof) ? state : SESSION_UNKNOWN
  } }, [observer, summary, sessionId, assignedProof])
  const navigation = useMemo<SubagentNavigationSource | undefined>(() => {
    const source = props.subagentNavigation
    if (source === undefined || summary === undefined) return source
    const wrapped = new WeakMap<SubagentNavigationPort, SubagentNavigationPort>()
    return { subscribe: source.subscribe, getSnapshot: () => {
      const port = source.getSnapshot()
      if (port === null) return null
      let guarded = wrapped.get(port)
      if (guarded === undefined) {
        guarded = { available: (id, parent) => port.available(id, parent), open: (id, parent, expected) => currentInput(expected) && port.open(id, parent, expected) }
        wrapped.set(port, guarded)
      }
      return guarded
    } }
  }, [props.subagentNavigation, summary, currentInput])
  // Render-time fencing prevents even one stale frame on a new Session/instance or an unreadable/gated view.
  // Healthy refresh keeps selection/DOM. Only removal of a focused trigger or explicit close repairs focus.
  const identity = JSON.stringify([key, props.sessionId, observer.sessionId, shown, view === null ? null : decisionReadingIdentity(view), view?.policy.extensionEnabled, view?.policy.workspaceEnabled,
    view !== null && !view.policy.decisionOnly && inputWindows(view) !== null, view?.team?.role ?? null])
  const [localReading, setLocalReading] = useState<InputReadingPosition | null>(null)
  const { reading, setReading } = props.readingControl ?? { reading: localReading, setReading: setLocalReading }
  const [regionPrefix] = useState(() => props.readingControl?.regionId ?? 'workflows-input-details-' + ++nextInputDisclosureId)
  const records = view === null ? null : inputRecords(view)
  const decisionOnly = view?.policy.decisionOnly === true
  const pending = records?.summary.pendingUserDecisionCount
  const policy = view?.ownerDecisionPolicy
  const policyActive = policy?.status === 'active'
  const canShow = (category: InputDisclosure) => !isDeliveryFilter(category) && category !== 'settings' || !!view?.deliveryMap && !decisionOnly && !view.team
  const selection = reading !== null && shown && view !== null && canShow(reading.category) && reading.identity === identity
    && reading.cut === inputResumeCut(view, reading.category) ? reading : null
  const selected = selection?.category ?? null
  const team = view?.team?.role === 'lead' ? view.team : undefined
  const temporary = isTemporaryFullRead(observation)
  const hardFullLoss = (snapshot: Observation<ClientSessionSnapshot>): boolean => snapshot === FULL_READ_INVALIDATED
    || snapshot.status === 'unknown' && snapshot.error !== null && !isTemporaryFullRead(snapshot)
  const fullReadFailed = hardFullLoss(observation)
  const mayResume = reading?.cut != null && currentSummaryPermits('inputSummary', reading.reader)
  const select = (category: InputDisclosure): void => {
    if (view !== null && canShow(category) && currentInput(view)) setReading({ identity, cut: inputResumeCut(view, category), reader: summaryReadingIdentity(view), category, expandedKeys: [], scrollTop: 0,
      decisionKeys: uniqueDecisionRecords(records?.decisions ?? []).filter(row => category === 'pending' ? isPendingUserDecision(row) : category === 'awaiting' && (isAwaitingImplementation(row) || isNonUserPending(row))).map(decisionRecordKey) })
  }
  const { opening, clearOpening } = props.readingControl ?? {}
  // A hard rejection and a succeeding fetch may be batched into a single render.
  // Revoke inert intent at the publication seam rather than relying on that render.
  useLayoutEffect(() => observer.subscribe(() => {
    if (!hardFullLoss(observer.getSnapshot())) return
    setReading(null); clearOpening?.()
  }), [observer, setReading, clearOpening])
  const recoveringOpening = temporary && opening != null && currentSummaryPermits('inputSummary', opening.reader)
  const retryingOpening = useRef(false)
  const [retrying, setRetrying] = useState(false)
  const mayActOnOpening = (): boolean => opening != null && recoveringOpening && props.summaryAvailable !== false
    && observer.getSnapshot() === observation && currentSummaryPermits('inputSummary', opening.reader)
  const retryOpening = (): void => {
    if (retryingOpening.current || props.inputPending === true || !mayActOnOpening()) return
    retryingOpening.current = true; setRetrying(true)
    void observer.refresh().finally(() => { retryingOpening.current = false; setRetrying(false) })
  }
  useLayoutEffect(() => {
    if (opening == null || superseded) return
    if (observation.status === 'ready' || fullReadFailed) {
      if (shown && view !== null && teamInputHint(view.team) === null && inputOpeningCut(view) === opening.cut) select(opening.category)
      clearOpening?.()
    }
  })
  useLayoutEffect(() => {
    if (reading === null || superseded) return
    if (observation.status === 'ready' && selection === null || fullReadFailed || temporary && !mayResume) {
      setReading(previous => previous === reading ? null : previous)
    } else if (selection !== null && records !== null && Array.isArray(records.decisions)) {
      const available = new Set(records.decisions.map(decisionRecordKey))
      const keys = selection.decisionKeys.filter(key => available.has(key))
      if (keys.length !== selection.decisionKeys.length) setReading(previous => previous === selection
        ? { ...selection, decisionKeys: keys, expandedKeys: selection.expandedKeys.filter(key => available.has(key)) } : previous)
    }
  }, [reading, superseded, observation, selection, fullReadFailed, temporary, mayResume, records, setReading])
  const root = useRef<HTMLElement | null>(null)
  const region = useRef<HTMLElement | null>(null)
  const focusOnOpening = useRef(false)
  useLayoutEffect(() => {
    if (opening?.returnFocus) focusOnOpening.current = true
    const section = root.current
    if (!focusOnOpening.current || section === null) return
    const { activeElement, body } = section.ownerDocument
    if (selected !== null) {
      focusOnOpening.current = false
      const fromStatus = (isDeliveryFilter(selected) || selected === 'settings') && section.contains(activeElement)
        && activeElement?.getAttribute('data-input-entrance') === selected
      if (fromStatus || activeElement === body || activeElement === section) region.current?.focus({ preventScroll: true })
    } else if (opening && activeElement === body) section.focus({ preventScroll: true })
  })
  useLayoutEffect(() => {
    if (selected !== null && region.current !== null) region.current.scrollTop = selection?.scrollTop ?? 0
  }, [selected])
  const pendingTrigger = useRef<HTMLButtonElement | null>(null)
  const removedFocus = useRef<string | null>(null)
  const closeFocus = useRef<{ identity: string; category: InputDisclosure } | null>(null)
  const pendingRef = useCallback((node: HTMLButtonElement | null): void => {
    const previous = pendingTrigger.current
    if (node === null && previous !== null && previous.ownerDocument.activeElement === previous) removedFocus.current = identity
    pendingTrigger.current = node
  }, [identity])
  useLayoutEffect(() => {
    const removed = removedFocus.current, closing = closeFocus.current
    removedFocus.current = null; closeFocus.current = null
    if (!shown || view === null || props.summaryAvailable === false) return
    const category = closing?.identity === identity ? closing.category : null
    const target = decisionOnly && (category !== null || removed === identity && pending === 0) ? '[data-input-entrance="pending"]' : category === null
      ? removed === identity && pending === 0 ? selected === 'pending' || selected === 'awaiting' ? '[aria-label="切换到裁决"]' : '[data-input-entrance="T"]' : null
      : '[data-input-entrance="' + (category === 'awaiting' ? 'T' : category) + '"]'
    if (target !== null) (root.current?.querySelector<HTMLElement>(target)
      ?? (category === 'pending' ? root.current?.querySelector<HTMLElement>('[data-wf-settings]') : null)
      ?? root.current?.querySelector<HTMLElement>('[data-wf-source]')
      ?? root.current?.querySelector<HTMLElement>('[data-input-entrance="T"]'))?.focus({ preventScroll: true })
  })
  const close = (): void => {
    if (view !== null && !currentInput(view)) return
    const region = root.current?.querySelector('[role="region"]')
    const activeElement = root.current?.ownerDocument.activeElement ?? null
    if (selected !== null) {
      const inside = region?.contains(activeElement) === true
      const toggle = root.current?.contains(activeElement) === true && activeElement?.getAttribute('data-input-entrance') === selected
      if ((inside || toggle) && props.readingControl?.saveCompactFocus) props.readingControl.saveCompactFocus(selected)
      else if (inside) closeFocus.current = { identity, category: selected }
    }
    setReading(null)
  }
  if (!allowed && !loading && !recoveringOpening) return null
  const frame = (content: ReactElement, fallback?: number): ReactElement => {
    const control = props.readingControl
    if (!control) return content
    return inputFrame(t, control.disclosure, regionPrefix + '-summary', control.decisionCount === undefined ? fallback : control.decisionCount, content)
  }
  if (!shown || view === null || props.summaryAvailable === false) return frame(h('section', { ref: root, tabIndex: -1, 'aria-label': '协作进度摘要', style: inputSummaryStyle },
    diagnostic(retrying || !allowed && loading && !recoveringOpening ? '正在加载协作进度…' : '协作状态暂不可用，正在恢复；不显示旧正文或计数。'),
    recoveringOpening ? h('div', { style: { display: 'flex', gap: 12 } },
      h('button', { type: 'button', style: inputTextButtonStyle, disabled: retrying || props.inputPending === true, onClick: retryOpening }, '重试读取详情'),
      h('button', { type: 'button', style: inputTextButtonStyle, onClick: () => { if (mayActOnOpening()) clearOpening?.() } }, '取消打开详情')) : null))
  const teamHint = teamInputHint(view.team, decisionOnly, t)
  if (teamHint !== null) return frame(h('section', { ref: root, tabIndex: -1, 'aria-label': '协作进度摘要', style: inputSummaryStyle },
    h('p', { role: 'status' }, teamHint), props.readingControl?.returnToCompact ? h('button', { type: 'button', onClick: props.readingControl.returnToCompact, style: inputTextButtonStyle }, '返回轻量摘要') : null))
  const workflowProjection = decisionOnly || view.deliveryMap || records === null ? null : inputSummaryWorkflows(records)
  const workflows = workflowProjection?.workflows ?? []
  // Collapsing without an enabled details entrance would make the omitted rows unreachable.
  const identityOfView = summaryReadingIdentity(view)
  const rightPanel = view.policy.display.rightPanel && (props.summary === undefined || currentSummaryPermits('rightPanel', identityOfView))
  const visible = rightPanel ? workflows.slice(0, INPUT_SUMMARY_WORKFLOW_LIMIT) : workflows
  const hidden = rightPanel ? workflows.slice(INPUT_SUMMARY_WORKFLOW_LIMIT) : []
  const openDetails = (): void => {
    const latest = observer.getSnapshot()
    if (currentInput(view) && latest.status === 'ready' && summaryReadingIdentity(latest.value) === identityOfView && latest.value.policy.collaborationEnabled === true
      && latest.value.policy.display.inputSummary && latest.value.policy.display.rightPanel
      && (props.summary === undefined || currentSummaryPermits('inputSummary', identityOfView) && currentSummaryPermits('rightPanel', identityOfView))) props.openDetails()
  }
  const entrance = (category: keyof typeof INPUT_DISCLOSURES, text: string | WindowLabel, direct = false): ReactElement => h('button', {
    key: category, type: 'button', ref: category === 'pending' ? pendingRef : undefined, 'data-input-entrance': category, 'aria-label': direct ? '直接查看记录核对' : category === 'T' ? t(INPUT_DISCLOSURES.T.entrance, 'View T task occupancy') : INPUT_DISCLOSURES[category].entrance, 'aria-expanded': selected === category,
    ...(typeof text === 'string' ? { children: text } : text),
    'aria-controls': regionPrefix, style: { color: INPUT_DISCLOSURES[category].color },
    onClick: () => selected === category ? close() : select(category),
  })
  const windows = inputWindows(view)
  const windowEntrance = (category: 'T' | 'S') => inputWindow(category, windows, view.deliveryMap, t, entrance,
    windows === null || hasKnownNativeRunningTotal(windows))
  const status = isDeliveryFilter(selected) ? { ...deliveryStatus(selected, t), count: view.deliveryMap?.progress?.[selected] } : null
  const regionLabel = selected === null ? undefined : isDeliveryFilter(selected) ? status?.title
    : selected === 'settings' ? t('裁决设置', 'Decision settings')
    : selected === 'T' ? t(INPUT_DISCLOSURES.T.region, 'T task occupancy details') : INPUT_DISCLOSURES[selected].region
  const settings = view.deliveryMap ? 'settings' : 'pending'
  const closeLabel = t('关闭详情', 'Close details')
  const openSource: OpenSource = source => currentInput(view) && observer.getSnapshot() === observation
    && props.openDocument?.(view.instance.controlWorkspaceId, source) === true
  return frame(h('section', { ref: root, tabIndex: -1, 'aria-label': '协作进度摘要', style: inputSummaryStyle },
    h(InputOverview, { t, openSource, map: decisionOnly ? undefined : view.deliveryMap, regionId: regionPrefix,
      ticketWindow: decisionOnly ? null : windowEntrance('T'),
      settings: view.deliveryMap || pending === 0 ? decisionSettings(t, regionPrefix, selected === settings, focused => {
        if (selected === settings) return close()
        focusOnOpening.current = focused
        select(settings)
      }, settings) : null,
      decision: pending === 0 ? null : entrance('pending', '待你裁决 ' + countText(pending)),
      running: decisionOnly ? null : team === undefined ? windowEntrance('S') : entrance('M', teamDeliveryText(team, t)),
      selected: isDeliveryFilter(selected) ? selected : null, onStatus: (key, focused) => {
        if (selected === key) return close()
        if (!currentInput(view)) return
        focusOnOpening.current = focused
        select(key)
      },
      fallback: decisionOnly ? null : records === null ? diagnostic(t('节点进度未知', 'Node progress unknown'))
        : recordCounts(t, taskReferenceCount(records, t), countText(records.summary.totalTickets), records.summary.countingScope === 'assignment') },
        policyActive ? h('span', { key: 'recommendation-policy', 'data-recommendation-policy': 'active', title: t('推荐支持预授权已启用', 'Recommendation preauthorization enabled') + (policy?.expiresAt === null ? t(' · 持续生效', ' · Until turned off') : ''), 'aria-label': t('推荐支持预授权已启用', 'Recommendation preauthorization enabled') + (policy?.expiresAt === null ? t('（持续生效）', ' (until turned off)') : ''), style: { color: 'var(--dsw-alias-state-success-primary, #2f855a)', fontWeight: 600, whiteSpace: 'nowrap' } }, t('推荐支持 启用', 'Recommendation support on')) : null,
        !decisionOnly && pending === 0 && needsRecordCheck(records) ? entrance('awaiting', '记录核对', true) : null,
        props.readingControl?.returnToCompact ? h('button', { type: 'button', onClick: props.readingControl.returnToCompact }, '返回轻量摘要') : null),
    decisionOnly || view.deliveryMap ? null : h('div', { 'aria-label': '工作流进度', style: { maxHeight: '96px', overflowY: 'auto', width: '100%', minHeight: 0 } },
      workflowProjection?.markerCoverageIncomplete ? diagnostic('任务标记未知：当前授权引用覆盖不完整。') : null,
      ...visible.flatMap(workflow => workflow.markerCounts === null || workflow.referenceCount !== null && workflow.referenceCount > 0
        ? [workflowReferenceSummaryLine(workflow.workflowId, workflow.referenceCount, countText(workflow.ticketCount), workflow.markerCounts),
          ...workflow.axes.map(axis => workflowSummaryLine(workflow.workflowId, axis))]
        : workflow.ticketCount === 0
        ? [h('div', { key: workflow.workflowId + ':no-tickets' }, workflow.workflowId + ' / ' + workflow.axes.map(axis => axis.label).join(' / ') + ' · 暂无节点')]
        : workflow.axes.map(axis => workflowSummaryLine(workflow.workflowId, axis))),
      hidden.length === 0 ? null : h('button', { key: 'workflow-rest', type: 'button', onClick: openDetails,
        'aria-label': '查看其余 ' + hidden.length + ' 个工作流的完整详情', style: inputTextButtonStyle }, '其余 ' + hidden.length + ' 个工作流 · 查看详情')),
    h('section', {
      ref: region, id: regionPrefix, role: 'region', tabIndex: -1, 'aria-label': regionLabel,
      onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => {
        if (event.key === 'Escape' && !event.defaultPrevented) { event.preventDefault(); event.stopPropagation(); close() }
      },
      onScroll: (event: SyntheticEvent<HTMLElement>) => {
        if (event.target !== event.currentTarget || selection === null || !currentInput(view)) return
        const scrollTop = event.currentTarget.scrollTop
        setReading(previous => previous?.identity === identity && previous.category === selected && previous.scrollTop !== scrollTop
          ? { ...previous, scrollTop } : previous)
      },
      hidden: selected === null, style: { width: '100%', minWidth: 0, maxHeight: 'min(320px, 35vh)', overflowY: 'auto', textAlign: 'left' },
    }, selected === null ? null : h('div', { 'data-wf-panel': '' },
      h('div', { 'data-wf-toolbar': '' },
        status ? h('h3', { style: { borderInlineStart: '3px solid ' + status.color } }, regionLabel,
          h('span', { style: { color: status.color, marginInlineStart: 8 } }, status.count)) : null,
        decisionOnly && rightPanel && typeof pending === 'number' && pending > 0 ? h(Button, { variant: 'ghost', size: 'sm', onClick: openDetails }, '在右栏查看并答复') : null,
        decisionOnly || status ? null : h('nav', { 'aria-label': '协作详情导航' },
          (['pending', 'T', team === undefined ? 'S' : 'M'] as const).map(category => {
            const active = selected === category || category === 'pending' && selected === 'awaiting'
            const label = category === 'pending' ? t('裁决', 'Decisions') : category === 'M' ? t('成员', 'Members') : category
            return h(Button, { key: category, variant: 'ghost', size: 'sm', 'aria-label': t('切换到', 'Switch to ') + label, 'aria-pressed': active,
              style: { color: active ? INPUT_DISCLOSURES[category].color : decisionSecondary }, onClick: () => select(category) }, (active ? '✓ ' : '') + label)
          })),
        !decisionOnly && (selected === 'pending' || selected === 'awaiting') && needsRecordCheck(records) ? entrance('awaiting', '记录核对') : null,
        h(Button, { variant: 'ghost', size: 'sm', 'aria-label': closeLabel, style: { marginInlineStart: 'auto' }, onClick: close }, closeLabel)),
      status || selected === 'T' && view.deliveryMap ? null : h('h3', null, regionLabel),
      isDeliveryFilter(selected) ? view.deliveryMap && h(DeliveryRows, { map: view.deliveryMap, t, filter: selected, openSource,
        other: null, windowReadAt: view.windowReadAt, leases: windows?.tickets })
        : selected === 'T' ? inputTicketDetails(view, t, openSource) : selected === 'S' || selected === 'M' ? h('div', null,
        selected === 'M' && team !== undefined ? h(TeamMembers, { team }) : null,
        selected === 'M' ? h('details', null, h('summary', null, 'S 在跑诊断'), inputRunningDetails(view, { ...props, observer, ...(navigation === undefined ? {} : { subagentNavigation: navigation }) }))
          : inputRunningDetails(view, { ...props, observer, ...(navigation === undefined ? {} : { subagentNavigation: navigation }) }))
        : h('div', null, h(OwnerDecisionPolicyPanel, { t, view, observer: policyObserver, source: props.recommendationPolicy, display: 'inputSummary' }),
          selected === 'settings' ? null : inputDecisionDetails(view, selected, selection!.decisionKeys, t, decisionTemplateAccess({ ...props, observer }, view, 'inputSummary', () => currentInput(view)),
            { expanded: selection!.expandedKeys, toggle: (decisionKey, open) => {
              if (!currentInput(view)) return
              setReading(previous => previous?.identity === identity && previous.category === selected && previous.expandedKeys.includes(decisionKey) !== open
                ? { ...previous, expandedKeys: open ? [...previous.expandedKeys, decisionKey] : previous.expandedKeys.filter(key => key !== decisionKey) } : previous)
            } }))))), pending)
}

function TeamMembers({ team }: { readonly team: NonNullable<Extract<ClientSessionSnapshot['team'], { role: 'lead' }>> }): ReactElement {
  const delivery = team.delivery
  const activity = { unknown: '运行未知', unlinked: '未关联', ready: '就绪待领', blocked: '原生依赖未就绪', 'assigned-unconfirmed': '已在办，待核运行',
    'owner-running': '负责人在跑', 'helper-running': '已核实助手在跑', 'no-visible-run': '无可见运行', 'native-completed': '原生任务已完成；仍占 T' } as const
  return h('div', { 'aria-label': '负责中成员与共享任务' },
    delivery === undefined ? null : h('div', { 'aria-label': '逐票交付状态' },
      diagnostic(teamDeliveryText(team) + ' · 运行证据与负责人报告分别显示；不以运行状态判断验收。'),
      delivery.rows === undefined ? diagnostic('逐票详情未知。') : h('ul', null, ...delivery.rows.map(row => {
        const report = row.report?.value
        return h('li', { key: JSON.stringify([row.workflowId, row.localTicketId]) },
          row.workflowId + ' / ' + row.localTicketId + ' · ' + (row.taskId ?? '无关联') + ' · ' + activity[row.activity]
            + (row.ownerId === null ? '' : ' · ' + (team.members?.find(member => member.ownerId === row.ownerId)?.name ?? row.ownerId)),
          report === undefined ? null : h('p', null, '负责人报告：' + (report.state === 'waiting'
            ? '等待 ' + report.condition + '；通知人 ' + report.notifier + '；恢复 ' + report.resume
            : report.state === 'candidate' ? '候选报告 · ' + report.evidence : report.summary)))
      })), delivery.omitted ? diagnostic('另有 ' + delivery.omitted + ' 张票。') : null),
    diagnostic(teamMemberCountText(team) + ' · 按进行中任务的非 Lead 负责人去重，不是在线人数或配额。'),
    team.members === undefined ? diagnostic('成员详情未知。') :
      h('ul', null, ...team.members.map(row => h('li', { key: row.ownerId, title: row.ownerId },
        (row.name ?? row.ownerId) + '：' + row.taskIds.join('、') + (row.omittedTasks ? ' · 另有 ' + row.omittedTasks + ' 项' : '')))),
    team.omittedMembers ? diagnostic('另有 ' + team.omittedMembers + ' 位负责人；完整分工请看原生任务板。') : null)
}

/** Explicit user answer; the Host RPC derives the real author, never the command. */
export function decisionAnswerCommand(records: InstrumentSnapshot, decision: DecisionRecord, answer: string, status: string,
  pending: boolean, awaitingImplementation: boolean | undefined, operationId: string): InstrumentCommand {
  if (!answer.trim() || !status.trim()) throw new Error('Answer and user-selected status are required')
  return { operationId, expectedRevision: records.businessRevision, workflowId: decision.workflowId,
    action: 'put-decision', decisionId: decision.decisionId,
    value: { question: decision.value.question, status, result: answer, pending, ...(awaitingImplementation === undefined ? {} : { awaitingImplementation }) } }
}

/** Compatibility disposition is an authored context append, never a synthetic user answer. */
type DecisionFlagEdit = 'keep' | 'true' | 'false'
function decisionSourceTranscription(decision: DecisionRecord): string {
  return decision.history?.filter(change => change.references.length > 0).map(change =>
    '修订 ' + change.revision + ' · 原作者 ' + change.author.kind + ' / ' + change.author.principalId + '\n' + change.references.join('\n')).join('\n\n') ?? ''
}
// Mirrors the unchanged DecisionValue text wire bound; no source or context is truncated to fit it.
const DECISION_CONTEXT_TEXT_LIMIT = 65536
function decisionCloseoutContext(decision: DecisionRecord, note: string, sources: string): string {
  return [decision.value.context ?? '', '【核账处置（authored 声明，不是用户答复或完成证明）】\n' + note.trim(),
    sources.trim() ? '【本次 authored 转录：所选必要旧来源；不认证引用内容】\n' + sources.trim() : '本次未转录旧来源；不代表历史不存在，未知来源未补造。'].filter(Boolean).join('\n\n')
}
function decisionCloseoutContextError(context: string): string | null {
  if (context.length <= DECISION_CONTEXT_TEXT_LIMIT) return null
  return '超过现有背景字段 ' + DECISION_CONTEXT_TEXT_LIMIT + ' 字符上限，不能提交。请精简核账说明或仅保留必要旧来源转录；不会自动截断原背景或来源。若原背景本身无法容纳追加内容，请先通过原有授权编辑流程整理背景并保留必要指针，再显式重新读取。'
}
function decisionCloseoutCommand(records: InstrumentSnapshot, decision: DecisionRecord, note: string, references: string, sources: string,
  changes: { readonly status: string; readonly pending: DecisionFlagEdit; readonly awaiting: DecisionFlagEdit }, operationId: string): InstrumentCommand {
  if (!note.trim()) throw new Error('请填写核账说明与任务去向；这不是用户答复或完成证明。')

  const context = decisionCloseoutContext(decision, note, sources)
  const contextError = decisionCloseoutContextError(context)
  if (contextError !== null) throw new Error(contextError)
  return { operationId, expectedRevision: records.businessRevision, workflowId: decision.workflowId, action: 'put-decision', decisionId: decision.decisionId,
    references: [...new Set(references.split(/\r?\n/).map(value => value.trim()).filter(Boolean))],
    value: { question: decision.value.question, status: changes.status.trim() || decision.value.status, context,
      ...(changes.pending === 'keep' ? {} : { pending: changes.pending === 'true' }),
      ...(changes.awaiting === 'keep' ? {} : { awaitingImplementation: changes.awaiting === 'true' }) } }
}
function DecisionEditor(props: { readonly t: DecisionText; readonly decision: DecisionRecord; readonly decisionOnly: boolean; readonly records: InstrumentSnapshot;
  readonly sessionId: string; readonly remote: ControlsRemote; readonly refresh: () => Promise<void> }): ReactElement {
  const { t } = props
  const [base, setBase] = useState({ records: props.records, decision: props.decision })
  const [answer, setAnswer] = useState('')
  const [intent, setIntent] = useState<'answer' | 'closeout'>('answer')
  const [closeoutNote, setCloseoutNote] = useState('')
  const [closeoutReferences, setCloseoutReferences] = useState('')
  const [closeoutSources, setCloseoutSources] = useState(() => decisionSourceTranscription(props.decision))
  const [closeoutStatus, setCloseoutStatus] = useState('')
  const [closeoutPending, setCloseoutPending] = useState<DecisionFlagEdit>('keep')
  const [closeoutAwaiting, setCloseoutAwaiting] = useState<DecisionFlagEdit>('keep')
  const [status, setStatus] = useState(props.decision.value.status)
  const [pending, setPending] = useState(props.decisionOnly ? false : props.decision.value.pending ?? false)
  const [awaiting, setAwaiting] = useState(props.decision.value.awaitingImplementation ?? false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const closeoutContext = decisionCloseoutContext(base.decision, closeoutNote, closeoutSources)
  const closeoutContextError = decisionCloseoutContextError(closeoutContext)
  const noLongerPending = props.decisionOnly && !isPendingUserDecision(props.decision)
  const save = async (): Promise<void> => {
    if (noLongerPending) return
    setBusy(true); setMessage(null)
    try {
      const command = intent === 'closeout' ? decisionCloseoutCommand(base.records, base.decision, closeoutNote, closeoutReferences, closeoutSources,
        { status: closeoutStatus, pending: closeoutPending, awaiting: closeoutAwaiting }, newOperationId())
        : decisionAnswerCommand(base.records, base.decision, answer, status, pending, props.decisionOnly ? undefined : awaiting, newOperationId())
      remoteValue(await props.remote.applyInstrument(props.sessionId, command))
      setMessage(intent === 'closeout' ? t('已登记核账处置（作者声明）；未替代用户答复或证明任务完成。', 'Reconciliation recorded as an author statement, not a user answer or proof of completion.') : props.decisionOnly ? t('已记录你的裁决。', 'Decision saved.') : t('已记录你的裁决；待落实标记按你的明确选择保存。', 'Decision saved. The implementation flag reflects your selection.'))
      await props.refresh()
    } catch (error) { setMessage(errorText(error)) } finally { setBusy(false) }
  }
  const flagChoice = (label: string, value: DecisionFlagEdit, setValue: (value: DecisionFlagEdit) => void): ReactElement =>
    h('label', { style: { display: 'block', margin: '8px 0' } }, label, h('select', { 'aria-label': label, value, disabled: busy, onChange: (event: ChangeEvent<HTMLSelectElement>) => setValue(event.target.value as DecisionFlagEdit) },
      h('option', { value: 'keep' }, '保持原值（本次不修改）'), h('option', { value: 'true' }, '明确设为 true'), h('option', { value: 'false' }, '明确设为 false')))
  return h('article', { style: { borderBottom: '1px solid currentColor', padding: '12px 0' } },
    h(DecisionBody, { t, decision: props.decision, answer: intent === 'answer' ? { busy, choose: setAnswer } : undefined }),
    props.decisionOnly ? null : h('p', null, props.decision.workflowId + ' · ' + props.decision.value.status + (props.decision.value.pending ? t(' · 未解决', ' · Unresolved') : '') + (props.decision.value.awaitingImplementation ? t(' · 原待落实标记', ' · Implementation flagged') : '')),
    props.decisionOnly ? null : h('label', { style: { display: 'block', margin: '10px 0' } }, t('保存意图', 'Action'), h('select', { 'aria-label': t('保存意图', 'Action'), value: intent, disabled: busy, onChange: (event: ChangeEvent<HTMLSelectElement>) => { setIntent(event.target.value as 'answer' | 'closeout'); setMessage(null) } },
      h('option', { value: 'answer' }, t('记录用户答复', 'Record an answer')), h('option', { value: 'closeout' }, t('登记核账处置', 'Reconcile a record')))),
    decisionLongText(t('已记录结果', 'Recorded result'), decisionResultText(props.decision.value.result)),
    intent === 'closeout' ? h('fieldset', { style: { border: decisionBorder, padding: '10px', minWidth: 0 } },
      h('legend', null, '登记核账处置'),
      h('p', { style: { color: decisionSecondary, fontSize: '12px', lineHeight: 1.6 } }, '在原背景后追加作者声明与任务去向，不改原用户答复；必要旧来源须由你在下方明确保留，所选内容以 authored 转录写入持久背景，不认证引用内容。这不是完成证明，不自动清除标记。'),
      h('label', { style: { display: 'block' } }, '核账说明与任务去向', h('textarea', { 'aria-label': '核账说明与任务去向', value: closeoutNote, disabled: busy, style: { width: '100%', boxSizing: 'border-box' }, onChange: (event: ChangeEvent<HTMLTextAreaElement>) => setCloseoutNote(event.target.value) })),
      h('label', { style: { display: 'block', margin: '8px 0' } }, '必要旧来源转录（authored，可编辑）', h('textarea', { 'aria-label': '必要旧来源转录（authored，可编辑）', rows: 5, value: closeoutSources, disabled: busy, style: { width: '100%', boxSizing: 'border-box' }, onChange: (event: ChangeEvent<HTMLTextAreaElement>) => setCloseoutSources(event.target.value) })),
      h('p', { style: { color: decisionSecondary, fontSize: '12px', lineHeight: 1.6 } }, '预填当前授权可见引用，可删减为本次必要来源并编辑；请连同原修订与原作者保留。不会静默截断或替你判断哪些来源可以丢弃。本次来源引用是另一个字段，不代替持久背景中的必要旧来源。'),
      h('label', { style: { display: 'block' } }, '本次来源引用（每行一条）', h('textarea', { 'aria-label': '本次来源引用（每行一条）', value: closeoutReferences, disabled: busy, style: { width: '100%', boxSizing: 'border-box' }, onChange: (event: ChangeEvent<HTMLTextAreaElement>) => setCloseoutReferences(event.target.value) })),
      h('label', { style: { display: 'block', margin: '8px 0' } }, '核账状态（留空保留原状态）', h(Input, { 'aria-label': '核账状态（留空保留原状态）', value: closeoutStatus, disabled: busy, placeholder: base.decision.value.status, onChange: (event: ChangeEvent<HTMLInputElement>) => setCloseoutStatus(event.target.value) })),
      flagChoice('核账 pending', closeoutPending, setCloseoutPending), flagChoice('核账原待落实标记', closeoutAwaiting, setCloseoutAwaiting),
      h('p', { 'aria-label': '核账背景长度', role: closeoutContextError === null ? undefined : 'status', style: { color: closeoutContextError === null ? decisionSecondary : 'var(--dsw-alias-state-error-primary, #dc4444)', fontSize: '12px', lineHeight: 1.6 } },
        '拼接后背景 ' + closeoutContext.length + ' / ' + DECISION_CONTEXT_TEXT_LIMIT + ' 字符；原背景 ' + (base.decision.value.context?.length ?? 0) + ' 字符原样保留。' + (closeoutContextError ?? '')),
      h(Button, { disabled: busy || !closeoutNote.trim() || closeoutContextError !== null, onClick: () => { void save() } }, '登记核账处置'))
    : h('div', null,
      h('label', null, t('你的裁决', 'Your decision'), h('textarea', { 'aria-label': t('用户答复', 'Your answer'), autoFocus: props.decisionOnly, value: answer, disabled: busy, onChange: (event: ChangeEvent<HTMLTextAreaElement>) => setAnswer(event.target.value) })),
      h('label', null, props.decisionOnly ? t('裁决状态', 'Decision status') : t('保存状态（任务自定义）', 'Status (task-defined)'), h('input', { value: status, disabled: busy, onChange: (event: ChangeEvent<HTMLInputElement>) => setStatus(event.target.value) })),
      h('label', null, h('input', { type: 'checkbox', checked: pending, disabled: busy, onChange: (event: ChangeEvent<HTMLInputElement>) => setPending(event.target.checked) }), props.decisionOnly ? t('保存后仍待你裁决', 'Keep this decision pending') : t('仍 pending', 'Keep pending')),
      props.decisionOnly ? null : h('label', null, h('input', { type: 'checkbox', checked: awaiting, disabled: busy, onChange: (event: ChangeEvent<HTMLInputElement>) => setAwaiting(event.target.checked) }), t('保留原待落实标记（不代表已经用户裁决）', 'Keep the implementation flag (not proof of a user decision)')),
      h(Button, { disabled: busy || noLongerPending || !answer.trim() || !status.trim(), onClick: () => { void save() } }, t('按明确选择记录裁决', 'Save decision'))),
    h('button', { type: 'button', disabled: busy, onClick: () => { setBase({ records: props.records, decision: props.decision }); setAnswer(''); setIntent('answer'); setCloseoutNote(''); setCloseoutReferences(''); setCloseoutSources(decisionSourceTranscription(props.decision)); setCloseoutStatus(''); setCloseoutPending('keep'); setCloseoutAwaiting('keep'); setStatus(props.decision.value.status); setPending(props.decisionOnly ? false : props.decision.value.pending ?? false); setAwaiting(props.decision.value.awaitingImplementation ?? false); setMessage(null) } }, t('重新读取事项（丢弃草稿）', 'Reload decision (discard draft)')),
    diagnostic(t('草稿业务修订 ', 'Draft revision ') + base.records.businessRevision + t('；背景刷新不会升级保存修订。', '. Background refreshes do not update the revision used to save.')),
    message === null ? null : diagnostic(message),
    props.decisionOnly ? null : h(DecisionTechnicalDetails, { label: t('来源历史（不是当前状态）', 'Source history (not current status)'), value: props.decision.history }))
}

type DetailsProps = PropsRuntime<'sidebar.right.pane.tab'> & SessionFace & DeliveryConnection & { readonly remote: ControlsRemote }
function SummaryGatedDetails(props: DetailsProps & { readonly summary: SummaryObserver }): ReactElement | null {
  const observation = useSummaryObservation(props.summary)
  if (observation.status !== 'ready' || !permitsCollaboration(observation, props.sessionId) || !observation.value.policy.display.rightPanel) return null
  return h(Details, { ...props, summaryIdentity: summaryReadingIdentity(observation.value) })
}
export function Details(props: DetailsProps & { readonly summaryIdentity?: string }): ReactElement | null {
  const t = useDecisionText(props.workflowLocale)
  const { observer, key } = useStableObservation(props.observer)
  const observation = useObservation(observer)
  const tab = props.useTabInfo()
  const current = observation.status === 'ready' && observation.value.sessionId === props.sessionId && observer.sessionId === props.sessionId
    && (props.summaryIdentity === undefined || summaryReadingIdentity(observation.value) === props.summaryIdentity) ? observation.value : null
  const readIdentity = JSON.stringify([key, props.sessionId, observer.sessionId, current === null ? null : summaryReadingIdentity(current), current?.policyGrants.revision, current?.records?.scope,
    current?.policy.display.rightPanel, current !== null && inputRecords(current) !== null, current?.team?.role ?? null])
  const [reading, setReading] = useState<{ readonly identity: string; readonly key: string | null }>({ identity: readIdentity, key: null })
  if (reading.identity !== readIdentity) setReading({ identity: readIdentity, key: null })
  if (current?.policy.collaborationEnabled !== true) return null
  const view = current
  if (!view.policy.display.rightPanel) return h('section', { style: panelStyle }, diagnostic('右侧显示已关闭；账本和模型消费不受影响。'))
  const hint = teamInputHint(view.team, view.policy.decisionOnly, t)
  if (hint !== null) return h('section', { style: panelStyle, 'aria-label': '协作详情' }, diagnostic(hint))
  const records = inputRecords(view)
  const decisions = records === null || !Array.isArray(records.decisions) ? [] : uniqueDecisionRecords(records.decisions)

  const selectedDecision = reading.identity === readIdentity ? decisions.find(row => decisionRecordKey(row) === reading.key) : undefined
  if (reading.identity === readIdentity && reading.key !== null && selectedDecision === undefined) setReading({ identity: readIdentity, key: null })

  // The editor is mounted at one stable location, never moved between queue parents.
  // Current authorized rows supply the body; scope/identity/read failures unmount all draft content.
  const reader = selectedDecision === undefined || records === null ? null : h('section', { key: 'decision-reader', 'aria-label': '裁决阅读与编辑' },
    h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' } }, h('h4', { style: { fontSize: '14px', margin: 0 } }, '裁决阅读与编辑'),
      h(Button, { variant: 'ghost', size: 'sm', onClick: () => setReading({ identity: readIdentity, key: null }) }, '关闭阅读')),
    view.policy.decisionOnly ? isPendingUserDecision(selectedDecision) ? null : diagnostic('此事项已不再待你裁决。') : diagnostic('当前分类：' + (isPendingUserDecision(selectedDecision) ? '待你裁决' : isAwaitingImplementation(selectedDecision) || isNonUserPending(selectedDecision) ? '记录核对（已更新）' : '其他 / 已解决（已更新）') + '；分类变化不关闭阅读。'),
    h(DecisionEditor, { t, key: readIdentity + ':' + decisionRecordKey(selectedDecision), decision: selectedDecision, decisionOnly: view.policy.decisionOnly, records, sessionId: props.sessionId, remote: props.remote, refresh: observer.refresh }))
  const queue = h(DecisionQueues, { t, key: readIdentity, view, template: decisionTemplateAccess({ ...props, observer }, view, 'rightPanel'), edit: (decision: DecisionRecord) => setReading({ identity: readIdentity, key: decisionRecordKey(decision) }) })
  if (view.policy.decisionOnly) return h('section', { key: readIdentity, style: panelStyle, 'aria-label': '裁决详情' },
    h(Button, { type: 'button', variant: 'ghost', onClick: () => { void observer.refresh() } }, '刷新裁决'),
    queue, reader, h(OwnerDecisionPolicyPanel, { t, view, observer, source: props.recommendationPolicy, display: 'rightPanel' }))
  return h('section', { key: readIdentity, style: panelStyle, 'aria-label': '协作详情' },
    h('h3', null, '协作 · ' + view.instance.ownerSessionId),
    tab.tab.visible && deliveryEligible(view, props.sessionId) && hasDelivery(props.remote)
      ? h(DeliveryPanel, { key: JSON.stringify([view.policy.configurationRevision, view.instance.instrumentInstanceId, view.instance.controlWorkspaceId]),
          workspaceId: view.instance.controlWorkspaceId, sessionId: props.sessionId, remote: props.remote, locale: props.workflowLocale, deliveryGeneration: props.deliveryGeneration }) : null,
    h(OwnerDecisionPolicyPanel, { t, view, observer, source: props.recommendationPolicy, display: 'rightPanel' }),
    diagnostic('实例 ' + view.instance.instrumentInstanceId + ' · Session ' + props.sessionId + (tab.tab.visible ? '' : ' · 非前台')),
    h('button', { type: 'button', onClick: () => { void observer.refresh() } }, '刷新已提交投影'),
    h(TaskReferences, { t, key: readIdentity + ':references', view }),
    h('h4', null, '旧票业务报告'),
    records === null ? diagnostic('票/事项账本未知或不可用') : h('div', null,
      diagnostic('统计范围：' + records.summary.countingScope + ' · 业务修订 ' + records.businessRevision),
      records.workflows.map(workflow => h('section', { key: workflow.workflowId }, h('h4', null, workflow.value.title),
        workflow.value.axes.map(axis => h('div', { key: axis.axisKey }, h('p', null, axis.label + ' · ' + axis.counting), axis.statuses.map(status => h('span', { key: status.statusKey, title: status.meaning ?? undefined }, status.label + ' ')))),
        records.tickets.filter(ticket => ticket.workflowId === workflow.workflowId).map(ticket => h('article', { key: ticket.localTicketId }, h('strong', null, ticket.value.title), pretty(ticket.value))))),
      queue),
    reader,
    view.team?.role === 'lead' ? h('div', null, h('h4', null, t('T 任务占位与负责中成员', 'T task occupancy and assigned members')), inputTicketDetails(view, t), h(TeamMembers, { team: view.team }),
      h('details', null, h('summary', null, 'S 在跑诊断与窗口技术数据'), h(WindowProjection, { t, view })))
      : h('div', null, h('h4', null, '双窗口（实例范围，观测）'), h(WindowProjection, { t, view })),
    h(WorktreeBindingsPanel, { key: props.sessionId + ':bindings', view, remote: props.remote, refresh: observer.refresh }),
    h(WorktreeObservationsPanel, { key: props.sessionId + ':observations', view, remote: props.remote, refresh: observer.refresh }),
    h('details', null, h('summary', null, '旧资源记录（仅只读，不提供创建/实际退役入口）'), ResourceProjection({ view })),
    h('h4', null, '能力与健康（观测标签）'), diagnostic('能力与健康标签是宿主观测，不是操作许可或业务裁决。'), pretty({ capabilities: view.capabilities, health: view.health }),
    h(HistoryPanel, { key: props.sessionId + ':history', sessionId: props.sessionId, instance: view.instance, remote: props.remote, refresh: observer.refresh }),
    h(SupervisionHistory, { remote: props.remote, sessionId: props.sessionId }),
    h(PolicyDelegation, { key: props.sessionId + ':policy-grants', view, remote: props.remote, refresh: observer.refresh }),
    h('details', null, h('summary', null, '有效策略及来源'), pretty(view.policy)))
}

/** The host owns layout; retire only our own tab occurrence after confirmed silence. */
export function CollaborationTabTitle(props: PropsRuntime<'sidebar.right.pane.tab.title'> & { readonly summary: SummaryObserver; readonly workflowLocale?: WorkflowLocale | undefined }): ReactElement | null {
  const t = useDecisionText(props.workflowLocale)
  const observation = useSummaryObservation(props.summary)
  const tab = props.useTabInfo().tab
  const silent = observation.status === 'ready' && observation.value.sessionId === props.sessionId && observation.value.policy.collaborationEnabled === false
  useEffect(() => { if (silent && !tab.signal.aborted) tab.actions.close() }, [silent, tab.actions, tab.signal])
  return permitsCollaboration(observation, props.sessionId) ? h('span', null, observation.value.policy.decisionOnly ? t('待你裁决', 'Pending decisions') : t('协作', 'Collaboration')) : null
}

function bindingRows(view: ClientSessionSnapshot): readonly WorktreeBindingCurrent[] | null {
  const failure = view.health.find(row => ['worktree-bindings', 'worktrees'].includes(row.scope) && row.status === 'unknown')
  if (failure !== undefined || view.worktreeBindings === undefined) return null
  if (!Array.isArray(view.worktreeBindings)) throw new Error('工作树绑定列表未知')
  return view.worktreeBindings.map(value => {
    const row = object(value); nonempty(row.bindingId); safeCount(row.revision)
    const binding = object(row.value); const business = object(binding.business)
    if (!['active', 'discarded', 'cleaned'].includes(String(business.state))) throw new Error('工作树业务状态未知')
    if (!['intent', 'program', 'agent'].includes(String(row.source))) throw new Error('工作树来源未知')
    nonempty(binding.parentSessionId); nonempty(binding.plannedChildSessionId); nonempty(binding.requestedCwd)
    if (binding.actualChildSessionId !== null) nonempty(binding.actualChildSessionId)
    if (binding.actualCwd !== null) nonempty(binding.actualCwd)
    if (!['unknown', 'accepted', 'rejected'].includes(String(binding.acceptance)) || !['pending', 'confirmed', 'failed', 'cancelled', 'accepted-unknown'].includes(String(binding.outcome))) throw new Error('原生绑定观测状态未知')
    if (Object.hasOwn(row, 'history')) throw new Error('当前工作树投影不能夹带完整历史')
    return value
  }).filter(row => row.value.business.state !== 'cleaned')
}
export function bindingSummary(view: ClientSessionSnapshot): string {
  try { const rows = bindingRows(view)
    if (rows === null) return '工作树绑定未知'
    const reminders = rows.filter(row => row.value.business.state === 'discarded').length
    return '工作树绑定 ' + rows.length + (reminders ? ' · 待处置 ' + reminders : '')
  } catch { return '工作树绑定未知' }
}
export function WorktreeBindingsPanel(props: { readonly t?: DecisionText; readonly view: ClientSessionSnapshot; readonly remote: ControlsRemote; readonly refresh: () => Promise<void> }): ReactElement {
  const t: DecisionText = props.t ?? (zh => zh)
  let rows: readonly WorktreeBindingCurrent[] | null
  try { rows = bindingRows(props.view) } catch (error) { return diagnostic(t('工作树绑定未知：', 'Worktree bindings unknown: ') + errorText(error)) }
  const reason = props.view.health.find(row => ['worktree-bindings', 'worktrees'].includes(row.scope) && row.status === 'unknown')?.reason
  return h('section', { 'aria-label': t('工作树绑定仪器', 'Worktree binding status') }, h('h4', null, t('工作树绑定（当前注入视图）', 'Worktree bindings (current context)')),
    diagnostic(t('这里只登记业务状态，不创建、合并或删除工作树/分支，不证明已执行 Git。已清理树退出当前视图，历史需主动查询。', 'Records status only. It does not create, merge or delete worktrees or branches, or prove Git ran. Query history for cleaned worktrees.')),
    rows === null ? diagnostic(t('工作树绑定数量未知：', 'Worktree binding count unknown: ') + (reason ?? t('宿主未返回绑定投影', 'No bindings view returned by the host'))) : h('div', null,
      diagnostic(t('当前绑定 ', 'Current bindings: ') + rows.length + t('（不是完整历史或执行总数）', ' (not full history or execution count)')),
      rows.map(row => h(WorktreeBindingEditor, { t, key: props.view.sessionId + ':' + row.bindingId, sessionId: props.view.sessionId, row, remote: props.remote, refresh: props.refresh })),
      rows.some(row => row.value.business.state === 'discarded') ? diagnostic(t('废弃但未清理的工作树仍待处置，不自动隐藏或删除。', 'Discarded worktrees still need cleanup. They are not hidden or deleted automatically.')) : null))
}
function observationRows(view: ClientSessionSnapshot): readonly WorktreeObservationView[] | null {
  const failure = view.health.find(row => row.scope === 'worktree-observations' && row.status === 'unknown')
  if (failure !== undefined || view.worktreeObservations === undefined) return null
  if (!Array.isArray(view.worktreeObservations)) throw new Error('工作树观测列表未知')
  return view.worktreeObservations.map(value => {
    const row = object(value); nonempty(row.observationId); safeCount(row.revision)
    const observed = object(row.value)
    nonempty(observed.creatorSessionId); nonempty(observed.path); nonempty(observed.branch); nonempty(observed.baseCommit); nonempty(observed.repositoryRoot)
    if (!['running', 'idle', 'gone'].includes(String(row.creatorActivity))) throw new Error('创建者活动性未知')
    if (!['program', 'replay', 'agent'].includes(String(row.source))) throw new Error('工作树观测来源未知')
    const check = object(observed.check)
    if (!['unverified', 'verified', 'failed', 'absent'].includes(String(check.state))) throw new Error('工作树核验状态未知')
    const business = object(observed.business)
    if (!['open', 'cleaned'].includes(String(business.state))) throw new Error('工作树观测业务状态未知')
    if (!Array.isArray(row.nativeChildren)) throw new Error('工作树观测的原生子会话关联未知')
    for (const child of row.nativeChildren) {
      const linked = object(child)
      nonempty(linked.sessionId)
      if (Object.hasOwn(linked, 'initialCwd')) throw new Error('原生子会话关联不再接受初始 cwd 字段')
      if (linked.headerCwd !== null && (typeof linked.headerCwd !== 'string' || !linked.headerCwd.trim())) throw new Error('原生子会话 header cwd 未知')
      if (linked.relation !== 'created-tree' || linked.source !== 'observed') throw new Error('原生子会话关联来源未知')
    }
    if (row.lane !== null && row.lane !== undefined) {
      const lane = object(row.lane)
      if (lane.source !== 'inferred') throw new Error('工作树观测 lane 来源未知')
    }
    if (Object.hasOwn(row, 'history')) throw new Error('当前工作树观测不能夹带完整历史')
    return value
  }).filter(row => row.value.business.state !== 'cleaned')
}
export function observationSummary(view: ClientSessionSnapshot): string {
  try { const rows = observationRows(view); return rows === null ? '原生建树未知' : '原生建树 ' + rows.length } catch { return '原生建树未知' }
}
export function WorktreeObservationsPanel(props: { readonly view: ClientSessionSnapshot; readonly remote: ControlsRemote; readonly refresh: () => Promise<void> }): ReactElement {
  let rows: readonly WorktreeObservationView[] | null
  try { rows = observationRows(props.view) } catch (error) { return diagnostic('工作树观测未知：' + errorText(error)) }
  const reason = props.view.health.find(row => row.scope === 'worktree-observations' && row.status === 'unknown')?.reason
  const linked = rows?.reduce((total, row) => total + row.nativeChildren.length, 0) ?? 0
  return h('section', { 'aria-label': '工作树观测仪器' }, h('h4', null, '原生建树观测'),
    diagnostic('只登记 DSH 工具管线确认的原生创建（enter_worktree 的 created 为 true，或历史 create_worktree）；进入已有树与退出不算创建。创建者活动性是读取时的宿主事实，树是否存在以受权 Git 核验为准。不记录、不推测目录被谁使用，也不创建或删除任何树。'),
    rows === null ? diagnostic('工作树观测数量未知：' + (reason ?? '宿主未返回观测投影')) : h('div', null,
      diagnostic('当前观测 ' + rows.length + (linked === 0 ? '' : ' · 原生子会话关联 ' + linked + ' 条（created-tree；observed）') + '（已登记清理的行退出当前视图，记录与历史保留）'),
      rows.map(row => h(WorktreeObservationEditor, { key: props.view.sessionId + ':' + row.observationId, sessionId: props.view.sessionId, row, remote: props.remote, refresh: props.refresh }))))
}
export function WorktreeObservationEditor(props: { readonly sessionId: string; readonly row: WorktreeObservationView; readonly remote: ControlsRemote; readonly refresh: () => Promise<void> }): ReactElement {
  const [base, setBase] = useState(props.row)
  const [state, setState] = useState(props.row.value.business.state)
  const [notes, setNotes] = useState(props.row.value.business.notes ?? '')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [lifetime] = useState(() => ({ active: false, generation: 0, sessionId: props.sessionId, observationId: props.row.observationId }))
  useEffect(() => { lifetime.active = true; lifetime.sessionId = props.sessionId; lifetime.observationId = props.row.observationId; lifetime.generation++
    setBase(props.row); setState(props.row.value.business.state); setNotes(props.row.value.business.notes ?? ''); setBusy(false); setMessage(null)
    return () => { lifetime.active = false; lifetime.generation++ }
  }, [props.sessionId, props.row.observationId, props.remote, lifetime])
  const save = async (): Promise<void> => {
    if (!lifetime.active || lifetime.sessionId !== props.sessionId || lifetime.observationId !== props.row.observationId) return
    const generation = ++lifetime.generation; setBusy(true); setMessage(null)
    try { const request = parseHostJson({ action: 'update-observation', command: { operationId: crypto.randomUUID(), observationId: base.observationId, expectedRevision: base.revision, state, notes } })
      const response = object(parseHostJson(remoteValue(await props.remote.worktreeAction(props.sessionId, request))))
      if (!lifetime.active || generation !== lifetime.generation) return
      if (response.observationId !== base.observationId) throw new Error('工作树观测更新回执归属不一致')
      safeCount(response.revision)
      const saved = object(object(response.value).business)
      if (saved.state !== state || (saved.notes ?? '') !== notes) throw new Error('工作树观测业务回执缺失或与登记不一致')
      setMessage('已保存作者登记；未执行 Git，程序核验事实不变。')
      await props.refresh()
    } catch (error) { if (lifetime.active && generation === lifetime.generation) setMessage('登记结果未知/冲突：' + errorText(error)) }
    finally { if (lifetime.active && generation === lifetime.generation) setBusy(false) }
  }
  if (lifetime.sessionId !== props.sessionId || lifetime.observationId !== props.row.observationId) return diagnostic('工作树观测归属变化；登记草稿未知，等待重新读取。')
  const check = props.row.value.check
  return h('article', { 'aria-label': '工作树观测 ' + props.row.observationId },
    h('strong', null, props.row.value.branch + ' · ' + check.state),
    diagnostic('目录 ' + props.row.value.path + ' · 仓库 ' + props.row.value.repositoryRoot),
    diagnostic('创建者 ' + props.row.value.creatorSessionId + '（当前 ' + props.row.creatorActivity + '） · 观测来源 ' + props.row.source + ' · 调用 ' + props.row.value.callId),
    diagnostic('核验时间 ' + (check.checkedAt ?? '尚未核验') + ' · Git 身份 ' + (check.facts === null ? '未知（未留下已证事实）' : check.facts.gitCommonDir + ' · ' + (check.facts.branchRef ?? '无本地分支') + ' @ ' + (check.facts.branchOid ?? '未知'))),
    check.diagnostic === null ? null : diagnostic('核验失败原因（未知即未知）：' + check.diagnostic),
    props.row.lane === null ? diagnostic('票信息未知：该创建者没有可核对的 lane 绑定。') : diagnostic('lane（inferred）' + (props.row.lane.workflowId ?? '无工作流') + ' · 票 ' + (props.row.lane.ticketIds.join(', ') || '无') + (props.row.lane.task === null ? '' : ' · ' + props.row.lane.task)),
    h('div', { 'aria-label': '原生子会话关联' }, diagnostic('原生子会话关联（created-tree；observed；只证明创建，不是强绑定，也不表示目录正在被使用）'),
      props.row.nativeChildren.length === 0 ? diagnostic('没有可观测的 created-tree 创建者关联；空关联不等于没人使用该目录。')
        : props.row.nativeChildren.map(child => diagnostic(child.sessionId + ' · 创建此树（created-tree） · header cwd '
          + (child.headerCwd === null ? '未知' : child.headerCwd + '（来源值，不证明实际初始目录）')))),
    h('label', null, '业务状态 ', h('select', { disabled: busy, value: state, onChange: (event: ChangeEvent<HTMLSelectElement>) => { const next = event.target.value; if (next === 'open' || next === 'cleaned') setState(next) } },
      h('option', { value: 'open' }, '未处理'), h('option', { value: 'cleaned' }, '登记已处理'))),
    h('label', null, '业务说明 ', h('textarea', { disabled: busy, value: notes, onChange: (event: ChangeEvent<HTMLTextAreaElement>) => setNotes(event.target.value) })),
    diagnostic('草稿观测修订 ' + base.revision + '；背景刷新不会升级保存修订。已处理只是作者登记，不是此界面执行 Git 的回执。'),
    h('button', { type: 'button', disabled: busy, onClick: () => { void save() } }, '保存作者登记（不执行 Git）'),
    h('button', { type: 'button', disabled: busy, onClick: () => { setBase(props.row); setState(props.row.value.business.state); setNotes(props.row.value.business.notes ?? ''); setMessage(null) } }, '重新读取观测（丢弃草稿）'),
    message === null ? null : diagnostic(message))
}
export function WorktreeBindingEditor(props: { readonly t?: DecisionText; readonly sessionId: string; readonly row: WorktreeBindingCurrent; readonly remote: ControlsRemote; readonly refresh: () => Promise<void> }): ReactElement {
  const t: DecisionText = props.t ?? (zh => zh)
  const [base, setBase] = useState(props.row)
  const [state, setState] = useState(props.row.value.business.state)
  const [notes, setNotes] = useState(props.row.value.business.notes ?? '')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [lifetime] = useState(() => ({ active: false, generation: 0, sessionId: props.sessionId, bindingId: props.row.bindingId }))
  useEffect(() => { lifetime.active = true; lifetime.sessionId = props.sessionId; lifetime.bindingId = props.row.bindingId; lifetime.generation++
    setBase(props.row); setState(props.row.value.business.state); setNotes(props.row.value.business.notes ?? ''); setBusy(false); setMessage(null)
    return () => { lifetime.active = false; lifetime.generation++ }
  }, [props.sessionId, props.row.bindingId, props.remote, lifetime])
  const save = async (): Promise<void> => {
    if (!lifetime.active || lifetime.sessionId !== props.sessionId || lifetime.bindingId !== props.row.bindingId) return
    const generation = ++lifetime.generation; setBusy(true); setMessage(null)
    try { const request = parseHostJson({ action: 'update', command: { operationId: crypto.randomUUID(), bindingId: base.bindingId, expectedRevision: base.revision, state, notes } })
      const response = object(parseHostJson(remoteValue(await props.remote.worktreeAction(props.sessionId, request))))
      if (!lifetime.active || generation !== lifetime.generation) return
      if (response.bindingId !== base.bindingId) throw new Error(t('工作树更新回执归属不一致', 'Binding receipt mismatch'))
      safeCount(response.revision)
      const saved = object(object(response.value).business)
      if (saved.state !== state || (saved.notes ?? '') !== notes) throw new Error(t('工作树业务回执缺失或与登记不一致', 'Missing or inconsistent binding receipt'))
      setMessage(t('已保存业务登记；未执行 Git 或物理删除，事实观测与业务登记分别标来源。', 'Record saved. No Git or physical deletion performed. Observations and reports have separate sources.'))
      await props.refresh()
    } catch (error) { if (lifetime.active && generation === lifetime.generation) setMessage(t('登记结果未知/冲突：', 'Record unknown or conflicting: ') + errorText(error)) }
    finally { if (lifetime.active && generation === lifetime.generation) setBusy(false) }
  }
  if (lifetime.sessionId !== props.sessionId || lifetime.bindingId !== props.row.bindingId) return diagnostic(t('工作树归属变化；登记草稿未知，等待重新读取。', 'Worktree ownership changed. Draft unknown; awaiting reload.'))
  return h('article', { 'aria-label': t('工作树绑定 ', 'Worktree binding ') + props.row.bindingId },
    h('strong', null, props.row.bindingId + ' · ' + props.row.value.business.state),
    diagnostic(t('计划子会话 ', 'Planned child session ') + props.row.value.plannedChildSessionId + t(' · 实际子会话 ', ' · Actual child session ') + (props.row.value.actualChildSessionId ?? t('未知', 'Unknown')) + t(' · 实际目录 ', ' · Actual directory ') + (props.row.value.actualCwd ?? t('未知', 'Unknown'))),
    diagnostic(t('原生接收观测 ', 'Native acceptance ') + props.row.value.acceptance + ' / ' + props.row.value.outcome + t('（程序字段） · 当前登记来源 ', ' (program data) · Record source ') + props.row.source + t(' · 当前登记时间 ', ' · Recorded at ') + props.row.recordedAt),
    pretty({ requestedCwd: props.row.value.requestedCwd, task: props.row.value.task ?? null, author: props.row.author, diagnostic: props.row.value.diagnostic }),
    props.row.value.business.state === 'discarded' ? diagnostic(t('废弃但未清理：待处置提醒仍保留。', 'Discarded but not cleaned: reminder retained.')) : null,
    h('label', null, t('业务状态 ', 'Reported status '), h('select', { disabled: busy, value: state, onChange: (event: ChangeEvent<HTMLSelectElement>) => { const next = event.target.value; if (next === 'active' || next === 'discarded' || next === 'cleaned') setState(next) } },
      h('option', { value: 'active' }, t('使用中', 'Active')), h('option', { value: 'discarded' }, t('废弃但未清理', 'Discarded, not cleaned')), h('option', { value: 'cleaned' }, t('登记已清理', 'Reported cleaned')))),
    h('label', null, t('业务说明 ', 'Notes '), h('textarea', { disabled: busy, value: notes, onChange: (event: ChangeEvent<HTMLTextAreaElement>) => setNotes(event.target.value) })),
    diagnostic(t('草稿绑定修订 ', 'Draft binding revision ') + base.revision + t('；背景刷新不会升级保存修订。已清理是业务登记，不是此界面执行 Git 的回执。', '. Background refresh does not update the save revision. Cleaned is a report, not evidence of Git operations.')),
    h('button', { type: 'button', disabled: busy, onClick: () => { void save() } }, t('保存业务登记（不执行 Git）', 'Save record (no Git operations)')),
    h('button', { type: 'button', disabled: busy, onClick: () => { setBase(props.row); setState(props.row.value.business.state); setNotes(props.row.value.business.notes ?? ''); setMessage(null) } }, t('重新读取绑定（丢弃草稿）', 'Reload binding (discard draft)')),
    message === null ? null : diagnostic(message))
}

interface HistorySummaryView { readonly historyId: string; readonly kind: string; readonly recordId: string; readonly sequence: number; readonly purged: boolean; readonly [key: string]: unknown }
type SourceDomain = 'records' | 'windows' | 'worktrees'
interface HistoryPageView { readonly rows: readonly HistorySummaryView[]; readonly total: number; readonly cut: number; readonly nextCursor: HostJson; readonly coverage: HostJson; readonly sourceRevisions: Readonly<Record<SourceDomain, number | null>> }
function knownRevision(value: unknown): number | null { return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null }
function sourceCleanupPlan(row: HistorySummaryView, page: HistoryPageView, instanceId: string, t: DecisionText): { readonly domain: SourceDomain; readonly request: HostJson | null; readonly reason: string } | null {
  const domain: SourceDomain | null = row.sourceDomain === 'worktree-bindings' && row.kind === 'worktree' ? 'worktrees'
    : row.sourceDomain === 'instruments' && ['workflow', 'ticket', 'decision'].includes(row.kind) ? 'records'
      : row.sourceDomain === 'windows' && ['ticket-window', 'execution', 'runtime-knowledge'].includes(row.kind) ? 'windows' : null
  if (domain === null) return null
  let selector: HostJson
  try {
    if (domain === 'worktrees') selector = { bindingIds: [row.recordId] }
    else if (domain === 'records' && row.kind === 'workflow') selector = { targets: [{ kind: 'workflow', workflowId: row.recordId }] }
    else if (row.kind === 'runtime-knowledge') { if (row.recordId !== instanceId) throw new Error('knowledge belongs to another instance'); selector = { targets: [{ kind: 'knowledge' }] } }
    else {
      const pair: unknown = JSON.parse(row.recordId)
      if (!Array.isArray(pair) || pair.length !== 2) throw new Error('source identity must be a pair')
      const first = nonempty(pair[0])
      if (row.kind === 'execution') { const generation = knownRevision(pair[1]); if (generation === null || generation < 1) throw new Error('execution generation is unknown'); selector = { targets: [{ kind: 'execution', executionId: first }] } }
      else { const second = nonempty(pair[1]); selector = { targets: [row.kind === 'decision' ? { kind: 'decision', workflowId: first, decisionId: second } : { kind: 'ticket', workflowId: first, localTicketId: second }] } }
    }
  } catch { return { domain, request: null, reason: t('源对象选择器未知或不一致，删除不可用；不猜测工作流/票/执行身份。', 'Deletion unavailable: the source selector is unknown or inconsistent. Verify the workflow, ticket or execution.') } }
  const expectedRevision = page.sourceRevisions[domain]; const throughRevision = knownRevision(row.version)
  if (expectedRevision === null || throughRevision === null) return { domain, request: null, reason: t('源修订或本版本未知，源旧历史删除不可用；请重新查询，不补零。', 'Deletion unavailable: source revision or record version unknown. Query again.') }
  if (throughRevision > expectedRevision) return { domain, request: null, reason: t('本版本超出已读取源修订，删除不可用；请重新查询。', 'Deletion unavailable: version newer than the source revision. Query again.') }
  return { domain, request: { expectedRevision, throughRevision, ...object(selector) } as HostJson, reason: t('源修订 ', 'Source revision ') + expectedRevision + t(' · 截至版本 ', ' · through version ') + throughRevision + t('；仅此对象的源旧历史，保留最新/当前记录。', '; older source history for this object only. Current record retained.') }
}
function safeCount(value: unknown): number { if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw new Error('Host count is unavailable'); return value }
function sameInstance(value: unknown, expected: ClientSessionSnapshot['instance']): void {
  const bound = object(value)
  for (const key of ['instrumentInstanceId', 'ownerSessionId', 'controlWorkspaceId'] as const) if (bound[key] !== expected[key]) throw new Error('历史查询属于不同实例')
}
function historySummary(value: unknown): HistorySummaryView {
  const row = object(value)
  nonempty(row.historyId); nonempty(row.kind); nonempty(row.recordId); safeCount(row.sequence)
  if (typeof row.purged !== 'boolean') throw new Error('历史保留状态未知')
  if (Object.hasOwn(row, 'snapshot')) throw new Error('历史摘要不应夹带详情正文')
  return row as unknown as HistorySummaryView
}
function historyPage(value: unknown, expected: ClientSessionSnapshot['instance']): HistoryPageView {
  const raw = object(parseHostJson(value)); sameInstance(raw.instance, expected); safeCount(raw.revision)
  if (typeof raw.notRecorded !== 'boolean') throw new Error('历史记录覆盖状态未知')
  if (!Array.isArray(raw.rows)) throw new Error('历史摘要页未知')
  const rows = raw.rows.map(historySummary); const total = safeCount(raw.total); const cut = safeCount(raw.cut)
  const coverage = parseHostJson(raw.coverage); const covered = object(coverage)
  if (typeof covered.purged !== 'boolean' || typeof covered.notRecorded !== 'boolean' || !Array.isArray(covered.sources)) throw new Error('历史覆盖范围未知')
  const nextCursor = parseHostJson(raw.nextCursor)
  if (nextCursor !== null) { const cursor = object(nextCursor); sameInstance(cursor, expected); if (safeCount(cursor.cut) !== cut) throw new Error('历史游标截点不一致'); safeCount(cursor.after) }
  const sourceData = raw.sourceRevisions !== null && typeof raw.sourceRevisions === 'object' && !Array.isArray(raw.sourceRevisions) ? object(raw.sourceRevisions) : {}
  const sourceRevisions = { records: knownRevision(sourceData.records), windows: knownRevision(sourceData.windows), worktrees: knownRevision(sourceData.worktrees) }
  return { rows, total, cut, nextCursor, coverage, sourceRevisions }
}
/** Effects only fence lifetime; all history reads are initiated by explicit clicks. */
export function HistoryPanel(props: { readonly t?: DecisionText; readonly sessionId: string; readonly instance: ClientSessionSnapshot['instance']; readonly remote: ControlsRemote; readonly refresh: () => Promise<void> }): ReactElement {
  const t: DecisionText = props.t ?? (zh => zh)
  const [kind, setKind] = useState('')
  const [recordId, setRecordId] = useState('')
  const [page, setPage] = useState<HistoryPageView | null>(null)
  const [details, setDetails] = useState<Record<string, HostJson>>({})
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [lifetime] = useState(() => ({ generation: 0, active: false, sessionId: props.sessionId, instanceId: props.instance.instrumentInstanceId, controller: undefined as AbortController | undefined }))
  useEffect(() => { lifetime.active = true; lifetime.sessionId = props.sessionId; lifetime.instanceId = props.instance.instrumentInstanceId; lifetime.generation++; setPage(null); setDetails({}); setBusy(false); setMessage(null)
    return () => { lifetime.active = false; lifetime.generation++; lifetime.controller?.abort() }
  }, [props.sessionId, props.remote, props.instance.instrumentInstanceId, lifetime])
  const run = async (request: HostJson, receive: (value: HostJson) => void): Promise<void> => {
    if (!lifetime.active || lifetime.sessionId !== props.sessionId || lifetime.instanceId !== props.instance.instrumentInstanceId) return
    const generation = ++lifetime.generation; lifetime.controller?.abort(); const controller = new AbortController(); lifetime.controller = controller; setBusy(true); setMessage(null)
    try { const value = parseHostJson(remoteValue(await props.remote.historyAction(props.sessionId, parseHostJson(request), controller.signal)))
      if (lifetime.active && generation === lifetime.generation) receive(value)
    } catch (error) { if (lifetime.active && generation === lifetime.generation) {
      const action = object(request); const operation = action.action === 'purge-source' ? t(' · 操作 ', ' · operation ') + String(object(action.request).operationId) : ''
      setPage(null); setDetails({}); setMessage(t('历史状态未知：', 'History status unknown: ') + errorText(error) + operation)
    } }
    finally { if (lifetime.active && generation === lifetime.generation) setBusy(false) }
  }
  const query = (cursor?: HostJson): void => {
    setPage(null); setDetails({})
    void run({ action: 'query', query: { ...(kind.trim() ? { kind: kind.trim() } : {}), ...(recordId.trim() ? { recordId: recordId.trim() } : {}), limit: 20, ...(cursor === undefined ? {} : { cursor }) } }, value => setPage(historyPage(value, props.instance)))
  }
  const expand = (row: HistorySummaryView): void => {
    void run({ action: 'detail', historyIds: [row.historyId] }, value => {
      const detail = object(value); safeCount(detail.revision)
      const coverage = object(detail.coverage)
      if (typeof coverage.purged !== 'boolean' || typeof coverage.notRecorded !== 'boolean' || !Array.isArray(coverage.sources) || typeof detail.notRecorded !== 'boolean') throw new Error(t('历史详情覆盖范围未知', 'History detail coverage unknown'))
      if (!Array.isArray(detail.rows) || !Array.isArray(detail.missingHistoryIds)) throw new Error(t('历史详情未知', 'History details unavailable'))
      for (const item of detail.rows) { const found = object(item); if (found.historyId !== row.historyId || !Object.hasOwn(found, 'snapshot')) throw new Error(t('历史详情身份不一致', 'History detail identity mismatch')) }
      setDetails(previous => ({ ...previous, [row.historyId]: value }))
    })
  }
  const mutate = (request: HostJson): void => {
    void run(request, value => {
      safeCount(object(value).revision); setPage(null); setDetails({})
      setMessage(t('已提交历史副本/注入操作；未执行 Git 删除或磁盘清理，未声称删除源事件或原生会话。可重新查询核对结果。', 'History copy or context change submitted. Query again to verify. No Git or disk cleanup; this does not confirm deletion of source events or native sessions.'))
      void props.refresh()
    })
  }
  const sourceControls = (row: HistorySummaryView, page: HistoryPageView): ReactElement | null => {
    const plan = sourceCleanupPlan(row, page, props.instance.instrumentInstanceId, t)
    if (plan === null) return null
    const purgeSource = (): void => {
      if (plan.request === null) return
      const operationId = crypto.randomUUID()
      void run({ action: 'purge-source', domain: plan.domain, request: { ...object(plan.request), operationId } } as HostJson, value => {
        const receipt = object(value)
        if ((receipt.operationId !== undefined && receipt.operationId !== operationId) || (receipt.domain !== undefined && receipt.domain !== plan.domain)) throw new Error(t('源清理回执操作身份不一致', 'Source cleanup receipt identity mismatch'))
        const sourceCount = receipt.sourceRemovedVersions == null ? null : safeCount(receipt.sourceRemovedVersions)
        const derivedCount = receipt.derivedPurgedRows == null ? null : safeCount(receipt.derivedPurgedRows)
        const confirmed = receipt.acknowledgedSuppressionRows == null ? 0 : safeCount(receipt.acknowledgedSuppressionRows)
        const source = sourceCount === null ? t('源旧历史删除条数未知', 'Older source history removal count unknown') : sourceCount === 0 ? t('源旧历史未删除（0 条）', 'No older source history removed (0)') : t('已删除所选对象的源旧历史 ', 'Older source history removed: ') + sourceCount + t(' 条', ' rows')
        const derived = derivedCount === null ? (confirmed > 0 ? t('衍生副本确认至少删除 ', 'Derived copies removed: at least ') + confirmed + t(' 条，总数未知', ' rows; total unknown') : t('衍生副本删除条数未知', 'Derived copy removal count unknown')) : derivedCount === 0 ? t('衍生副本未删除（0 条）', 'No derived copies removed (0)') : t('已删除衍生副本 ', 'Derived copies removed: ') + derivedCount + t(' 条', ' rows')
        const evidence = source + t('；', '; ') + derived + t('。', '. ')
        if (receipt.receiptRecording === 'failed-or-uncertain') throw new Error(t('源清理回执记录失败或不确定。', 'Source cleanup receipt missing or uncertain. ') + evidence + String(receipt.error ?? ''))
        if (receipt.phase === 'partial') throw new Error(t('源清理部分完成/状态未知。', 'Source cleanup incomplete or uncertain. ') + evidence + String(receipt.error ?? ''))
        if (receipt.scope !== 'selected-source-history-only' || receipt.domain !== plan.domain || receipt.sourceOutcome !== 'completed' || receipt.derivedOutcome !== 'completed' || receipt.nativeConversationDeleted !== false || typeof receipt.replayed !== 'boolean') throw new Error(t('源清理回执不完整或归属不一致', 'Source cleanup receipt incomplete or mismatched'))
        safeCount(receipt.appliedRevision ?? receipt.revision); setPage(null); setDetails({})
        setMessage(t('源清理阶段已确认：', 'Source cleanup confirmed: ') + evidence + t('保留当前/最新记录。未删除原生会话，未执行 Git 或磁盘清理。', 'Current records retained. No native session deletion, Git operations or disk cleanup.') + (receipt.replayed ? t('（原操作回执重放）', ' (original receipt replayed)') : ''))
        void props.refresh()
      })
    }
    return h('div', { 'aria-label': t('源旧历史操作 ', 'Source history actions for ') + row.historyId }, diagnostic(plan.reason),
      h('button', { type: 'button', disabled: busy || plan.request === null, onClick: purgeSource }, t('删除此对象截至本版本的源旧历史（保当前）', 'Delete older source history through this version (keep current)')))
  }
  const changeFilter = (set: (value: string) => void, value: string): void => { lifetime.generation++; lifetime.controller?.abort(); set(value); setPage(null); setDetails({}); setBusy(false); setMessage(null) }
  if (lifetime.sessionId !== props.sessionId || lifetime.instanceId !== props.instance.instrumentInstanceId) return diagnostic(t('所选会话 历史状态未知；等待重新选择查询。', 'History unknown. Select the session and query again.'))
  return h('section', { 'aria-label': t('主动历史查询', 'History query') }, h('h4', null, t('会话历史（按需查询）', 'Session history (on demand)')),
    diagnostic(t('主动查询历史不等于自动注入；摘要页不包含正文，详情按行展开。已清理工作树仍可查。', 'Querying history does not add it to context. Expand a summary for details. Cleaned worktrees remain searchable.')),
    diagnostic(t('永久删除此条历史副本不可恢复，不等于 Git 删除、工作树磁盘清理，也不声称删除源事件或原生会话历史；仅提供单条显式操作。', 'Deleting a history copy is permanent and affects one copy only. It does not delete Git data, worktrees, source events or native session history.')),
    diagnostic(t('源旧历史删除是独立操作：仅删除所选对象截至本版本的源旧载荷与关联副本，保留最新/当前；不删除原生会话、Git 或磁盘，不自动清理或设置默认保留期限。源修订未知不可用。', 'Deleting older source history separately removes only older data and linked copies through the selected version, preserving current state. It does not delete native sessions, Git data or files. No automatic cleanup or default retention period. Requires a known source revision.')),
    h('label', null, t('类别（留空全部） ', 'Kind (blank for all) '), h('input', { 'aria-label': t('历史类别', 'History kind'), value: kind, onChange: (event: ChangeEvent<HTMLInputElement>) => changeFilter(setKind, event.target.value) })),
    h('label', null, t('记录 ID（留空全部） ', 'Record ID (blank for all) '), h('input', { 'aria-label': t('历史记录 ID', 'History record ID'), value: recordId, onChange: (event: ChangeEvent<HTMLInputElement>) => changeFilter(setRecordId, event.target.value) })),
    h('button', { type: 'button', disabled: busy, onClick: () => query() }, t('查询历史', 'Query history')),
    message === null ? null : diagnostic(message),
    page === null ? diagnostic(busy ? t('历史读取中…', 'Loading history…') : t('历史尚未查询或状态未知；不是 0 条。', 'History not queried or unknown. Do not assume zero records.')) : h('div', null,
      diagnostic(t('匹配总数 ', 'Matches: ') + page.total + t(' · 截点 ', ' · cut ') + page.cut + t(' · 本页摘要 ', ' · summaries on page: ') + page.rows.length),
      diagnostic(t('覆盖是观测标签，不保证所有原生历史已记录。recorded-history 是已记录历史；snapshot-only 只是快照。purged 表示有已删除副本，notRecorded 表示未记录或缺失。', 'Coverage does not guarantee complete history. recorded-history means a recorded event, snapshot-only a snapshot. purged indicates deleted copies; notRecorded indicates missing history.')), pretty(page.coverage),
      page.rows.map(row => h('article', { key: row.historyId, 'aria-label': t('历史行 ', 'History row ') + row.historyId },
        h('strong', null, row.kind + ' · ' + row.recordId + ' · ' + row.historyId + t(' · 序号 ', ' · sequence ') + row.sequence), pretty(row),
        h('button', { type: 'button', disabled: busy, onClick: () => { if (details[row.historyId] !== undefined) setDetails(previous => { const next = { ...previous }; delete next[row.historyId]; return next }); else expand(row) } }, details[row.historyId] === undefined ? t('展开详情', 'Expand details') : t('收起详情', 'Collapse details')),
        details[row.historyId] === undefined ? null : pretty(details[row.historyId]),
        row.kind === 'worktree' || row.kind === 'worktrees' ? diagnostic(t('工作树当前注入由已清理状态决定；废弃但未清理仍提示待处置。', 'Cleaned worktrees leave context; discarded worktrees still require attention.')) : h('div', null,
          h('button', { type: 'button', disabled: busy || row.purged, onClick: () => mutate({ action: 'set-context', kind: row.kind, recordId: row.recordId, included: false }) }, t('退出当前注入（保留历史）', 'Remove from context (keep history)')),
          h('button', { type: 'button', disabled: busy || row.purged, onClick: () => mutate({ action: 'set-context', kind: row.kind, recordId: row.recordId, included: true }) }, t('纳入当前注入', 'Include in context'))),
        h('button', { type: 'button', disabled: busy || row.purged, onClick: () => mutate({ action: 'purge', historyIds: [row.historyId], archivedOnly: false }) }, t('永久删除此条历史副本', 'Permanently delete this history copy')), sourceControls(row, page))),
      h('button', { type: 'button', disabled: busy || page.nextCursor === null, onClick: () => { if (page.nextCursor !== null) query(page.nextCursor) } }, t('下一页', 'Next page'))))
}

export function sessionListRequested(policy: PolicySnapshot | null): boolean {
  if (!policy?.extensionEnabled) return false
  const visible = (patch: PolicyIntent['defaults']): boolean => (patch.skills?.enabled ?? policy.defaults.skills?.enabled ?? true)
    && (patch.workspace?.enabled ?? policy.defaults.workspace?.enabled ?? false)
    && (patch.display?.sessionList ?? policy.defaults.display?.sessionList ?? false)
  return visible({}) || Object.values(policy.workspaceOverrides).some(visible)
}
export class PolicyObserver {
  private value: PolicySnapshot | null = null
  private generation = 0
  private closed = false
  private pending: Promise<void> | undefined
  private timer: ReturnType<typeof setTimeout> | undefined
  private hidden = documentHidden()
  private readonly listeners = new Set<() => void>()
  private readonly onVisibility = (): void => {
    const hidden = documentHidden(), restored = this.hidden && !hidden
    this.hidden = hidden
    if (restored) { this.clearTimer(); void this.refresh() }
    else if (hidden) this.arm()
  }
  constructor(private readonly read: () => Promise<RemoteResult<unknown>>) { if (typeof document !== 'undefined') document.addEventListener('visibilitychange', this.onVisibility) }
  getSnapshot = (): PolicySnapshot | null => this.value
  subscribe = (listener: () => void): (() => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }
  refresh(): Promise<void> {
    if (this.closed) return Promise.resolve()
    if (this.pending !== undefined) return this.pending
    const generation = ++this.generation
    this.pending = (async () => {
      try { const value = parsePolicySnapshot(remoteValue(await this.read())); if (this.closed || generation !== this.generation) return; this.value = value }
      catch { if (this.closed || generation !== this.generation) return; this.value = null }
      for (const listener of this.listeners) listener()
    })().finally(() => { this.pending = undefined; this.arm() })
    return this.pending
  }
  private clearTimer(): void { if (this.timer !== undefined) clearTimeout(this.timer); this.timer = undefined }
  private arm(): void { this.clearTimer(); if (!this.closed) this.timer = setTimeout(() => { void this.refresh() }, documentHidden() ? 60_000 : 30_000) }
  dispose(): void { this.closed = true; this.generation++; this.clearTimer(); if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.onVisibility); this.listeners.clear() }
}
export function WorkspaceBadge(props: PropsRuntime<'sidebar.session.row.leading'> & { readonly observeSummary: (sessionId: string) => SummaryObserver; readonly visibility: PolicyObserver }): ReactElement | null {
  const policy = useSyncExternalStore(props.visibility.subscribe, props.visibility.getSnapshot, props.visibility.getSnapshot)
  if (!sessionListRequested(policy)) return null
  return h(BadgeContent, { observer: props.observeSummary(props.sessionId), policyRevision: policy!.revision })
}
function BadgeContent(props: { readonly observer: SummaryObserver; readonly policyRevision: number }): ReactElement | null {
  const observation = useSyncExternalStore(props.observer.subscribe, props.observer.getSnapshot, props.observer.getSnapshot)
  const active = props.observer.getDisplay()?.sessionList !== false || props.observer.getConfigurationRevision() !== props.policyRevision
  useEffect(() => active ? props.observer.retain() : undefined, [props.observer, active])
  if (observation.status !== 'ready' || observation.value.policy.collaborationEnabled !== true || !observation.value.policy.display.sessionList) return null
  const count = observation.value.records?.summary.pendingUserDecisionCount
  const label = observation.value.policy.decisionOnly ? '待你裁决' : '待用户裁决'
  return count === undefined ? h('span', { title: observation.value.policy.decisionOnly ? '待你裁决未知' : '协作提醒未知' }, '?') : count === 0 ? null : h('span', { title: label + ' ' + count, 'aria-label': label + ' ' + count, style: { display: 'inline-block', maxWidth: '16px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } }, String(count))
}

export function decodeWorkspaces(value: unknown): readonly WorkspaceChoice[] {
  if (!Array.isArray(value)) throw new Error('Host workspace list is unavailable')
  return value.map(value => { const row = object(value)
    if (row.sessionIds !== undefined && !Array.isArray(row.sessionIds)) throw new Error('Host Session navigation is unavailable')
    return { workspaceId: nonempty(row.id), label: nonempty(row.title), verified: row.status === 'ok',
      sessionIds: row.sessionIds === undefined ? null : [...new Set((row.sessionIds as unknown[]).map(nonempty))] }
  })
}
/** Navigation only. Listed ids grant neither ACL rights nor an owner-instance association. */
export function settingsSessionChoices(workspaces: readonly WorkspaceChoice[], workspaceId: string | null): { readonly ids: readonly string[]; readonly unknown: boolean } {
  const rows = workspaceId === null ? workspaces : workspaces.filter(row => row.workspaceId === workspaceId)
  const ids = [...new Set(rows.flatMap(row => row.sessionIds ?? []))].sort()
  return { ids, unknown: rows.length === 0 || rows.some(row => row.sessionIds === null) }
}
/** Explicit selected-session read projection on the settings page, independent of sidebar placement. */
export function SettingsInspection(props: { readonly workflowLocale?: WorkflowLocale | undefined; readonly sessionId: string; readonly observer: SessionObservation; readonly remote?: ControlsRemote }): ReactElement {
  if (props.observer.sessionId !== props.sessionId) {
    const zh = '会话选择与观察归属不一致；状态未知。'
    return diagnostic(props.workflowLocale?.resolveText({ zh, en: 'Session mismatch. Status unknown.' }) ?? zh)
  }
  return h(ObservedSettingsInspection, props)
}
export function ObservedSettingsInspection(props: { readonly workflowLocale?: WorkflowLocale | undefined; readonly sessionId: string; readonly observer: SessionObservation; readonly remote?: ControlsRemote }): ReactElement {
  const { observer, key } = useStableObservation(props.observer)
  const observation = useObservation(observer)
  const t = useDecisionText(props.workflowLocale)
  if (observer.sessionId !== props.sessionId || (observation.status === 'ready' && observation.value.sessionId !== props.sessionId)) return diagnostic(t('会话选择与观察归属不一致；状态未知。', 'Session mismatch. Status unknown.'))
  const supervision = props.remote ? h(SupervisionHistory, { t, remote: props.remote, sessionId: props.sessionId }) : null
  if (observation.status !== 'ready') return h('section', { key, 'aria-label': t('设置页会话仪器', 'Session instruments'), style: { maxHeight: '50vh', overflow: 'auto' } }, diagnostic(props.sessionId + ' · ' + (observation.error === null ? t('仪器状态未知：读取中', 'Loading session…') : t('仪器状态未知：', 'Session status unknown: ') + observation.error)),
    h('button', { type: 'button', onClick: () => { void observer.refresh() } }, t('重新读取所选会话', 'Reload selected session')), observation.error === null ? null : supervision)
  const view = observation.value
  const hint = teamInputHint(view.team, view.policy.decisionOnly, t)
  if (hint !== null) return h('section', { key }, diagnostic(hint),
    h('button', { type: 'button', onClick: () => { void observer.refresh() } }, t('刷新所选会话', 'Refresh selected session')))
  if (view.policy.decisionOnly) return h('section', { key: JSON.stringify([key, decisionReadingIdentity(view)]), 'aria-label': t('设置页裁决记录', 'Session decisions'), style: { maxHeight: '50vh', overflow: 'auto' } },
    h(Button, { type: 'button', variant: 'ghost', onClick: () => { void observer.refresh() } }, t('刷新所选会话', 'Refresh selected session')), h(DecisionQueues, { t, labels: t, view }))
  return h('section', { key: JSON.stringify([key, decisionReadingIdentity(view)]), 'aria-label': t('设置页会话仪器', 'Session instruments'), style: { maxHeight: '50vh', overflow: 'auto' } },
    h('h4', null, t('所选会话 ', 'Selected session ') + props.sessionId + t(' · 当前投影与显式登记', ' · Current view and explicit records')),
    diagnostic(t('实例 ', 'Instance ') + view.instance.instrumentInstanceId + t(' · 主会话 ', ' · Main session ') + view.instance.ownerSessionId + t(' · 真实调用者 ', ' · Authenticated caller ') + view.caller.kind + ':' + view.caller.principalId),
    h('button', { type: 'button', onClick: () => { void observer.refresh() } }, t('刷新所选会话', 'Refresh selected session')),
    recoveryObservationText(view, t),
    h('h4', null, t('任务引用、旧票报告与裁决记录', 'Task references, legacy tickets and decisions')),
    h(TaskReferences, { t, key: decisionReadingIdentity(view) + ':references', view }),
    h('section', { 'aria-label': t('设置页裁决记录', 'Session decisions') }, h(DecisionQueues, { t, labels: t, key: decisionReadingIdentity(view), view })),
    h(DecisionTechnicalDetails, { key: decisionReadingIdentity(view) + ':raw', label: t('票与事项账本技术数据', 'Ticket and decision ledger data'), value: inputRecords(view) }),
    h('h4', null, t('独立 T/S（观测）', 'Independent T/S observations')), h(WindowProjection, { t, view }),
    props.remote ? h(WorktreeBindingsPanel, { t, key: props.sessionId + ':bindings', view, remote: props.remote, refresh: observer.refresh }) : null,
    h('details', null, h('summary', null, t('旧资源记录（仅只读）', 'Legacy resources (read-only)')), ResourceProjection({ t, view })),
    props.remote ? h(HistoryPanel, { t, key: props.sessionId + ':history', sessionId: props.sessionId, instance: view.instance, remote: props.remote, refresh: observer.refresh }) : null,
    h('h4', null, t('能力、健康观测与有效策略', 'Capabilities, health and effective policy')), diagnostic(t('能力与健康标签是宿主观测，不是操作许可或业务裁决。', 'Capability and health labels are host observations, not permissions or business decisions.')), pretty({ capabilities: view.capabilities, health: view.health, policy: view.policy }), supervision)
}
// Settings-only composition: public primitives keep their native control/focus styling.
const settingsBorder = '1px solid var(--dsw-alias-border-l2)'
const settingsSecondary = 'var(--dsw-alias-label-secondary, currentColor)'
const settingsAccent = 'color-mix(in srgb, var(--dsw-alias-state-business-primary, currentColor) 85%, var(--dsw-alias-label-primary, CanvasText))'
const settingsWarning = 'color-mix(in srgb, var(--dsw-alias-state-warn-label, currentColor) 65%, var(--dsw-alias-label-primary, CanvasText))'
const settingsCard = { border: 0, borderTop: settingsBorder, padding: '20px 0', minWidth: 0, overflowWrap: 'anywhere' as const }
const settingsGroup = { border: settingsBorder, borderRadius: '12px', padding: 'clamp(10px, 3cqi, 16px)', margin: 0, minWidth: 0, background: 'var(--dsw-alias-bg-base, Canvas)' }
const settingsLegend = { padding: '0 8px', fontSize: '15px', fontWeight: 650 }
const settingsHint = { color: settingsSecondary, fontSize: '13px', lineHeight: 1.6, margin: '8px 0 12px' }
const settingsGrid = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))', gap: '20px', minWidth: 0, alignItems: 'start' }
const settingsActions = { display: 'flex', flexWrap: 'wrap' as const, gap: '8px', marginTop: '16px' }
const settingsField = { display: 'flex', flexWrap: 'wrap' as const, alignItems: 'center', gap: '6px 12px', padding: '12px 0', margin: 0, minWidth: 0, borderBottom: settingsBorder }
const settingsSelect = { font: 'inherit', color: 'var(--dsw-alias-label-primary, CanvasText)', background: 'var(--dsw-alias-bg-base, Canvas)', border: settingsBorder, borderRadius: '8px', minHeight: '36px', padding: '6px 28px 6px 10px', maxWidth: '100%', minWidth: 0, boxSizing: 'border-box' as const }
function settingsHeading(title: string, detail: string): ReactElement {
  return h('header', { style: { marginBottom: '20px', borderLeft: '3px solid ' + settingsAccent, paddingLeft: '12px' } },
    h('h4', { style: { margin: 0, fontSize: '15px', fontWeight: 650 } }, title), h('p', { style: { ...settingsHint, margin: '4px 0 0' } }, detail))
}
function settingsState(text: string, tone: 'accent' | 'warning' | 'muted' = 'muted'): ReactElement {
  return h('span', { style: { fontWeight: 600, color: tone === 'warning' ? settingsWarning : tone === 'accent' ? settingsAccent : settingsSecondary } }, text)
}
const FEATURE_LABELS = { binding: '工作树绑定', lifecycle: '子代理生命周期观测', windows: '任务与子代理参考窗口', ticketProgress: '任务票进度', pendingDecisions: '待裁决事项' } satisfies Record<typeof FEATURE_NAMES[number], string>
const TOOL_LABELS = {
  record: ['协作记录', '读写任务与裁决，提供完整协作摘要。'],
  window: ['任务窗口', '为任务占用、释放或重新申请参考名额。'],
  assign: ['任务分配', '指定子代理可以查看和处理的任务。'],
  delegate: ['托管委派', '创建受管子代理，需在插件中另行开启。'],
  worktree: ['工作树登记', '查看或更新绑定和观测记录。'],
  resource: ['资源查询', '只读查询指定的旧资源。'],
  history: ['历史记录', '查询或按权限清理协作历史。'],
  controls: ['协作配置', '按已有权限读取或保存协作设置。'],
  audit: ['监督记录', '读取监督结果，需另外开启交付监督。'],
  team: ['团队协作', '查询关联任务、建立关联或报告进展。需启用原生 Team，仍受角色权限限制。'],
} satisfies Record<ToolName, [string, string]>
const TOOL_GROUPS = [
  { title: '记录与查阅', names: ['record', 'history', 'resource'] },
  { title: '任务与委派', names: ['window', 'assign', 'delegate', 'team'] },
  { title: '工作区与监督', names: ['worktree', 'controls', 'audit'] },
] as const satisfies readonly { title: string; names: readonly ToolName[] }[]
function toolField(name: ToolName): `tools.${ToolName}` { return `tools.${name}` }
const FULL_MODE_FIELDS: readonly PolicyField[] = ['binding.enabled', 'lifecycle.enabled', 'windows.enabled', 'windows.injectT', 'windows.ticketWindowSize', 'windows.runningSubagentLimit', 'ticketProgress.enabled', 'pendingDecisions.enabled', ...TOOL_NAMES.map(toolField)]
const DISPLAY_LABELS = { header: '会话标题栏', inputSummary: '输入区摘要', rightPanel: '右侧协作面板', sessionList: '会话列表提醒', timeline: '工具记录标注' } satisfies Record<typeof DISPLAY_NAMES[number], string>
const CAPACITY_LABELS = { ticketWindowSize: '任务票参考上限（T）', runningSubagentLimit: '运行中子代理参考上限（S）' }
const SOURCE_LABELS = { workspace: '工作区覆盖', global: '全局默认', 'safe-initial': '安全初始值' } satisfies Record<EffectivePolicy['sources'][PolicyField], string>
const POLICY_FIELD_LABELS: Readonly<Record<PolicyField | 'extensionEnabled' | 'collaborationEnabled', string>> = {
  ...Object.fromEntries(TOOL_NAMES.map(name => [toolField(name), '模型工具 · ' + TOOL_LABELS[name][0]])) as Record<`tools.${ToolName}`, string>,
  'skills.persistentUse': '允许持久化加载',
  'recovery.mode': '回收模式', 'recovery.preference': '回收偏好',
  extensionEnabled: '协作管理总闸（全局）', collaborationEnabled: '实际生效的协作管理', 'workspace.enabled': '本工作区协作管理', 'workspace.decisionOnly': '协作管理模式', 'skills.enabled': '本工作区插件总开关', 'binding.enabled': FEATURE_LABELS.binding, 'lifecycle.enabled': FEATURE_LABELS.lifecycle,
  'windows.enabled': FEATURE_LABELS.windows, 'ticketProgress.enabled': FEATURE_LABELS.ticketProgress, 'pendingDecisions.enabled': FEATURE_LABELS.pendingDecisions, 'pendingDecisions.interactionMode': '裁决交互偏好',
  'windows.ticketWindowSize': CAPACITY_LABELS.ticketWindowSize, 'windows.runningSubagentLimit': CAPACITY_LABELS.runningSubagentLimit,
  'windows.injectT': '向 Agent 上下文注入 T 占位摘要',
  'display.header': DISPLAY_LABELS.header, 'display.inputSummary': DISPLAY_LABELS.inputSummary, 'display.rightPanel': DISPLAY_LABELS.rightPanel,
  'display.sessionList': DISPLAY_LABELS.sessionList, 'display.timeline': DISPLAY_LABELS.timeline,
}
function policyFeatureText(value: EffectivePolicy['features'][typeof FEATURE_NAMES[number]], t: DecisionText): string {
  const state = ({ configured: t('已配置（仅意图）', 'Configured (intent only)'), disabled: t('未启用', 'Disabled'), unsupported: t('条件不满足', 'Unavailable') } satisfies Record<typeof value.status, string>)[value.status]
  const reasons = { 'extension-disabled': t('全局总闸已关闭', 'Global switch off'), 'workspace-disabled': t('本工作区协作管理已关闭', 'Workspace collaboration off'), 'skills-disabled': t('插件已停用', 'Plugin disabled'), 'decision-only': t('仅待你裁决模式', 'Decisions only'), 'feature-disabled': t('此功能已关闭', 'Feature off'), 'workspace-unverified': t('工作区未核验', 'Unverified workspace'), 'window-capacity-unset': t('参考上限未配置', 'Limits unset') } satisfies Record<Exclude<typeof value.reason, null>, string>
  return state + (value.reason === null ? '' : ' · ' + reasons[value.reason])
}
function recoveryObservationText(view: ClientSessionSnapshot, t: DecisionText): ReactElement | null {
  if (!view.policy.recovery || !view.policy.workspaceVerified) return null
  const reasons: Record<RecoveryReason, string> = {
    compression: t('上一步保留：等待成功压缩', 'Last step: retained until successful compaction'),
    unknown: t('上一步保留：估算依据不足', 'Last step: retained — not enough evidence'),
    cooldown: t('上一步保留：上次改写后尚未稳定', 'Last step: retained — cache not yet stable after rewriting'),
    debt: t('上一步保留：尚未抵消上次改写的成本', 'Last step: retained — previous rewrite cost not yet recovered'),
    cost: t('上一步保留：预计收益不足', 'Last step: retained — insufficient expected savings'),
    profitable: t('上一步选择回收：预计收益足够', 'Last step: cleanup selected — sufficient expected savings'),
    none: t('上一步没有待回收内容', 'Last step: nothing to clean up'),
  }
  const reason = view.recoveryReason
  return h('p', { 'aria-label': t('Skill 回收状态', 'Skill cleanup status'), style: settingsHint },
    t('Skill 回收设置：', 'Skill cleanup: '), recoverySummary(view.policy, t), ' · ',
    reason && Object.hasOwn(reasons, reason) ? reasons[reason] : t('暂无当步观测', 'No step observation'))
}
function recoveryLabels(t: DecisionText): Record<RecoveryValue, string> {
  return { smart: t('智能回收', 'Smart cleanup'), compression: t('仅随压缩回收', 'Only on compaction'),
    cache: t('优先保缓存', 'Preserve cache'), balanced: t('均衡', 'Balanced'), space: t('优先腾空间', 'Free up space') }
}
function policySourceText(source: EffectivePolicy['sources'][PolicyField], t: DecisionText): string {
  const english = { workspace: 'workspace override', global: 'global default', 'safe-initial': 'initial' }
  return t(`（${SOURCE_LABELS[source]}）`, ` (${english[source]})`)
}
function recoverySummary(policy: EffectivePolicy, t: DecisionText): string {
  const labels = recoveryLabels(t)
  const describe = (key: keyof EffectivePolicy['recovery']) => {
    const source = policy.sources[`recovery.${key}`]
    return labels[policy.recovery[key]] + policySourceText(source, t)
  }
  return policy.recovery.mode === 'smart' ? describe('mode') + ' · ' + describe('preference') : describe('mode')
}
function policyImpactText(value: unknown, field?: string, t: DecisionText = zh => zh): string {
  if (field?.startsWith('recovery.') && typeof value === 'string') return recoveryLabels(t)[value as RecoveryValue]
  if (field === 'workspace.decisionOnly' && typeof value === 'boolean') return value ? t('仅待你裁决', 'Decisions only') : t('完整协作', 'Full collaboration')
  if (value === 'decisions') return t('裁决专用', 'Decisions only')
  if (field === 'tools.record' && value === true) return t('完整记录', 'Full records')
  if (typeof value === 'boolean') return value ? t('启用', 'Enabled') : t('禁用', 'Disabled')
  if (value === null) return t('未配置', 'Not set')
  if (typeof value === 'number') return String(value)
  if (value === 'native-question') return t('原生提问优先', 'Prefer native questions')
  if (value === 'async-decision') return t('异步裁决优先', 'Prefer async decisions')
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    const row = value as { readonly value: PolicyLeafValue | null | EffectivePolicy['features'][typeof FEATURE_NAMES[number]]; readonly source: EffectivePolicy['sources'][PolicyField] }
    const label = row.value !== null && typeof row.value === 'object' ? policyFeatureText(row.value, t) : policyImpactText(row.value, field, t)
    return label + policySourceText(row.source, t)
  }
  return t('未知（详见原始诊断）', 'Unknown (see diagnostics)')
}
const settingsPane = { borderBottom: settingsBorder, padding: '0 4px', minWidth: 0 }
const settingsStack = { display: 'grid', gap: '12px', minWidth: 0 }
const settingsCaption = { color: settingsSecondary, fontSize: '12px', fontWeight: 400 }
function settingsSummary(title: string, caption: string): ReactElement {
  return h('summary', { tabIndex: 0, style: { cursor: 'pointer', padding: '13px 0', color: settingsAccent } },
    h('span', { style: { display: 'inline-flex', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', width: 'calc(100% - 1.5em)', gap: '4px 12px', verticalAlign: 'middle' } },
      h('strong', { style: { fontSize: '15px', fontWeight: 600, color: 'var(--dsw-alias-label-primary, CanvasText)' } }, title),
      h('span', { style: settingsCaption }, caption)))
}
function ModelToolsSettings(props: { readonly text: DecisionText; readonly preview: EffectivePolicy; readonly draft: PolicyIntent; readonly workspace: string | null; readonly busy: boolean; readonly update: (changes: readonly PolicyChange[]) => void }): ReactElement {
  const { text, preview, draft, workspace, busy, update } = props
  const tools = preview.tools
  const count = TOOL_NAMES.filter(name => tools[name] !== false).length
  const recordLabel = tools.record === 'decisions' ? text('裁决专用', 'Decisions only') : tools.record ? text('完整记录', 'Full records') : text('无记录工具', 'No record tool')
  const reset = workspace === null ? text('恢复默认', 'Restore defaults') : text('恢复继承', 'Restore inheritance')
  const all = (value: boolean | undefined): void => update(TOOL_NAMES.map(name => [toolField(name), value]))
  const row = (name: ToolName): ReactElement => {
    const field = toolField(name), explicit = ownLeaf(draft, workspace, field)
    const [label, hint] = TOOL_LABELS[name].map(value => settingLabel(text, value))
    const selected = explicit === undefined ? 'inherit' : explicit === 'decisions' ? 'decisions' : explicit ? 'on' : 'off'
    const tool = name === 'record' && tools.record === 'decisions' ? 'decision' : name
    const description = name !== 'record' ? hint : tools.record === 'decisions'
      ? text('仅向主会话提供裁决工具与裁决摘要，不改变协作模式或其他工具。', 'Only the main session gets the decision tool and summary. Mode and other tools are unchanged.')
      : tools.record ? hint : text('不提供记录工具或自动摘要，不影响其他工具。', 'No record tool or automatic summary. Other tools are unaffected.')
    return h('label', { key: name, style: { ...settingsField, alignItems: 'baseline', justifyContent: 'space-between' } },
      h('span', { style: { flex: '1 1 220px', minWidth: 0 } },
        h('strong', { style: { fontWeight: 600 } }, label),
        h('code', { style: { ...settingsCaption, marginLeft: '8px' } }, 'workflows_' + tool),
        h('span', { style: { ...settingsHint, display: 'block', margin: '2px 0 0' } }, description),
        name === 'record' && tools.record === 'decisions' && !preview.features.pendingDecisions.requested
          ? h('span', { style: { ...settingsCaption, color: settingsWarning } }, text('新增裁决需在「功能与上限」中启用「待裁决事项」。', 'Enable Pending decisions in Features & limits to add decisions.')) : null),
      h('span', { style: { display: 'flex', gap: '6px 12px', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', marginLeft: 'auto', minWidth: 0 } },
        h('span', { style: settingsCaption }, settingLabel(text, SOURCE_LABELS[preview.sources[field]]) + ' · ', settingsState(policyImpactText(tools[name], field, text), tools[name] ? 'accent' : 'muted')),
        h('select', { style: settingsSelect, 'aria-label': text('模型工具：', 'Model tool: ') + label, value: selected, disabled: busy,
          onChange: (event: ChangeEvent<HTMLSelectElement>) => {
            const choice = event.target.value
            update([[field, choice === 'inherit' ? undefined : choice === 'decisions' ? 'decisions' : choice === 'on']])
          } },
          h('option', { value: 'inherit' }, workspace === null ? text('使用默认', 'Use default') : text('继承全局', 'Inherit global')),
          h('option', { value: 'on' }, name === 'record' ? text('完整记录', 'Full records') : text('启用', 'Enabled')),
          name === 'record' ? h('option', { value: 'decisions' }, text('裁决专用', 'Decisions only')) : null,
          h('option', { value: 'off' }, text('禁用', 'Disabled')))))
  }
  return h('section', { 'aria-label': text('模型工具', 'Model tools'), style: settingsPane },
    h('strong', { role: 'status' }, text('已选 ', 'Selected ') + count + ' / ' + TOOL_NAMES.length + ' · ' + recordLabel + (preview.collaborationEnabled ? '' : text(' · 协作未生效', ' · Collaboration inactive'))),
    h('div', { style: { paddingBottom: '12px' } },
      h('p', { style: settingsHint }, text('只决定提供给模型的工具，实际可用性仍取决于权限和额外开关。禁用工具不关闭观测或界面，也不阻止其他工具读取关联数据。', 'Availability still depends on permissions and other switches. Disabling a tool does not hide data from other tools, turn off observations or hide the interface.')),
      h('div', { style: { ...settingsActions, marginTop: 0, alignItems: 'center' } },
        h(Button, { type: 'button', size: 'sm', variant: 'outline', disabled: busy, onClick: () => all(true) }, text('全部启用（含完整记录）', 'Enable all (including full records)')),
        h(Button, { type: 'button', size: 'sm', variant: 'outline', disabled: busy, onClick: () => all(false) }, text('全部清空', 'Clear all')),
        h(Button, { type: 'button', size: 'sm', variant: 'ghost', disabled: busy, onClick: () => all(undefined) }, reset),
        h('span', { style: settingsCaption }, workspace === null ? text('仅修改全局默认，初始全部选中', 'Global defaults only; initially all selected') : text('仅修改本工作区的工具选择', 'Tools in this workspace only'))),
      TOOL_GROUPS.map(({ title, names }, index) => {
        const label = settingLabel(text, title)
        const selected = names.filter(name => tools[name] !== false).length
        return h('details', { key: title, 'aria-label': label, open: index === 0, style: { borderTop: settingsBorder, marginTop: '8px' } },
          settingsSummary(label, text('已选 ', 'Selected ') + selected + ' / ' + names.length), names.map(row))
      })))
}
function unsupportedSeatsDetails(text: DecisionText): ReactElement {
  return h('section', { 'data-settings-segment': '' }, h('h4', null, text('显示限制（宿主暂未提供对应接口）', 'Display limits (host interfaces unavailable)')),
    h('ul', null, h('li', null, text('独立的第二行会话标题：宿主没有可追加的全宽标题栏位置。', 'No full-width second row in the session header.')),
      h('li', null, text('会话列表常驻徽标：当前装饰只在空闲时显示，详情只在鼠标悬停时显示。', 'Session list badges appear only when idle; hover for details.')),
      h('li', null, text('后台打开协作面板：宿主打开标签页时会选中并展开，暂不支持不切换焦点的后台打开。', 'Opening a panel focuses and expands it. Background opening is unavailable.'))),
    h('details', null, h('summary', null, text('原始接口诊断', 'Raw diagnostics')), pretty(UNSUPPORTED_SEATS)))
}
function supervisionNumber(value: unknown): number | undefined { return typeof value === 'number' ? value : undefined }

export function SupervisionSettingsPanel(props: { readonly remote: ControlsRemote; readonly workspace: string | null; readonly workspaceTitle?: (id: string) => string; readonly hidden?: boolean; readonly text?: DecisionText }): ReactElement | null {
  const t: DecisionText = props.text ?? (zh => zh)
  const SUPERVISION_ROUTE_LABELS = { inherit: t('继承主路由', 'Inherit primary route'), explicit: t('显式 provider / model', 'Explicit provider / model') } satisfies Record<SupervisionSettings['reviewer']['routeMode'], string>
  const SUPERVISION_START_LABELS = { 'ticket-held': t('开始处理票后', 'After holding a ticket'), 'first-support-surge': t('首次支撑写入激增', 'First surge in support writes') } satisfies Record<SupervisionSettings['suspicionStartMode'], string>
  const SUPERVISION_DELIVERY_LABELS = { card: t('仅卡片', 'Card only'), 'card+agent-check': t('卡片 + agent 检查句', 'Card and agent reminder') } satisfies Record<SupervisionSettings['delivery']['concern'], string>
  const SUPERVISION_SUSPICION_LABELS = { auto: t('自动', 'Automatic'), off: t('关闭程序嫌疑（定期审计仍运行）', 'Off (scheduled audits still run)') } satisfies Record<SupervisionSettings['suspicionMode'], string>
  const [saved, setSaved] = useState<SupervisionConfigSnapshot | null>(null)
  const [draft, setDraft] = useState<SupervisionConfigIntent | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
  // Defer the initial read, but retain independent unsaved settings across mode/scope changes.
  const requested = !props.hidden || saved !== null
  useEffect(() => {
    if (!requested) return
    let active = true
    setMessage(null)
    void Promise.resolve().then(() => props.remote.readSupervisionConfig()).then(result => {
      const snapshot = parseSupervisionConfigSnapshot(remoteValue(result))
      if (!active) return
      setSaved(snapshot); setDraft(supervisionIntentOf(snapshot))
    }).catch(error => { if (active) setMessage(t('交付监督配置不可用：', 'Supervision settings unavailable: ') + errorText(error)) })
    return () => { active = false }
  }, [props.remote, reload, requested])
  if (props.hidden) return null
  if (saved === null || draft === null) return h('section', { 'aria-label': t('交付监督配置', 'Delivery supervision settings'), style: settingsCard },
    settingsHeading(t('交付监督', 'Delivery supervision'), t('进阶设置 · 独立于协作策略保存', 'Advanced · saved separately from collaboration policy')), diagnostic(t('读取交付监督配置…', 'Reading supervision settings…')), message === null ? null : diagnostic(message),
    h(Button, { type: 'button', onClick: () => setReload(value => value + 1) }, t('重新读取监督配置', 'Reload supervision settings')))
  const scopeTitle = (id: string | null) => id === null ? t('全局默认', 'Global default') : props.workspaceTitle?.(id) ?? id
  const scope = scopeTitle(props.workspace)
  const inheritLabel = props.workspace === null ? t('未设置（安全初始值）', 'Unset (safe initial value)') : t('继承全局', 'Inherit global')
  const effective = resolveSupervisionSettings(draft, props.workspace ?? 'global-preview')
  const own = (field: SupervisionField): unknown => ownSupervisionLeaf(draft, props.workspace, field)
  const update = (field: SupervisionField, value: unknown): void => {
    try { setDraft(setSupervisionLeaf(draft, props.workspace, field, value)); setMessage(null) }
    catch (error) { setMessage(t('配置值无效：', 'Invalid setting: ') + errorText(error)) }
  }
  const ids = new Set([...Object.keys(saved.workspaceOverrides), ...Object.keys(draft.workspaceOverrides)])
  const pending: (string | null)[] = [...ids].filter(id => JSON.stringify(saved.workspaceOverrides[id]) !== JSON.stringify(draft.workspaceOverrides[id]))
  if (JSON.stringify(saved.defaults) !== JSON.stringify(draft.defaults)) pending.unshift(null)
  const dirty = pending.length > 0
  const save = async (): Promise<void> => {
    setBusy(true); setMessage(null)
    try {
      const snapshot = parseSupervisionConfigSnapshot(remoteValue(await props.remote.saveSupervisionConfig(draft, saved.revision)))
      setSaved(snapshot); setDraft(supervisionIntentOf(snapshot))
      setMessage(t('已保存监督配置（修订 ', 'Saved supervision settings (revision ') + snapshot.revision + t('）。运行时将按两级总闸、监督开关、活动与预算条件读取此配置；保存不代表必定启动模型调用。', '). Both gates, supervision, activity and budget still apply. Saving does not guarantee a model call.'))
    } catch (error) { setMessage(t('保存结果未确认：', 'Save unconfirmed: ') + errorText(error) + t('。请重新读取并核对，草稿未作为成功回执。', '. Reload and verify before relying on this draft.')) }
    finally { setBusy(false) }
  }
  const boolField = (field: SupervisionField, label: string, value: boolean): ReactElement => {
    const raw = own(field)
    return h('label', { key: field, style: { ...settingsField, justifyContent: 'space-between' } },
      h('span', { style: { flex: '1 1 180px' } }, label),
      h('select', { style: settingsSelect, 'aria-label': label, value: raw === undefined ? 'inherit' : raw === true ? 'on' : 'off', disabled: busy,
        onChange: (event: ChangeEvent<HTMLSelectElement>) => update(field, event.target.value === 'inherit' ? undefined : event.target.value === 'on') },
        h('option', { value: 'inherit' }, inheritLabel), h('option', { value: 'on' }, t('启用', 'Enabled')), h('option', { value: 'off' }, t('禁用', 'Disabled'))),
      h('small', { style: { flexBasis: '100%' } }, t('有效值：', 'Effective: ') + (value ? t('启用', 'Enabled') : t('禁用', 'Disabled'))))
  }
  const numberField = (field: SupervisionField, label: string, value: number, minimum: number, maximum: number, step = 1): ReactElement => {
    const raw = supervisionNumber(own(field))
    return h('label', { key: field, style: settingsField }, h('span', null, label),
      h(Input, { 'aria-label': label, type: 'number', min: minimum, max: maximum, step, value: raw === undefined ? '' : String(raw), disabled: busy,
        placeholder: inheritLabel + t('：', ': ') + value, style: { width: '130px', maxWidth: '100%' },
        onChange: (event: ChangeEvent<HTMLInputElement>) => {
          const text = event.target.value
          if (text === '') { update(field, undefined); return }
          const number = Number(text)
          if (Number.isFinite(number) && number >= minimum && number <= maximum) update(field, number)
        } }),
      h('small', { style: { flexBasis: '100%' } }, t('有效值：', 'Effective: ') + value))
  }
  const textField = (field: SupervisionField, label: string, value: string, placeholder = ''): ReactElement => {
    const raw = own(field)
    return h('label', { key: field, style: settingsField }, h('span', null, label),
      h(Input, { 'aria-label': label, type: 'text', value: typeof raw === 'string' ? raw : '', disabled: busy, placeholder: inheritLabel + t('：', ': ') + (value || placeholder || t('空', 'Empty')), style: { width: '100%', maxWidth: '360px' },
        onChange: (event: ChangeEvent<HTMLInputElement>) => update(field, event.target.value === '' ? undefined : event.target.value) }),
      h('small', { style: { flexBasis: '100%' } }, t('有效值：', 'Effective: ') + (value || t('空', 'Empty'))))
  }
  const selectField = (field: SupervisionField, label: string, value: string, options: readonly [string, string][]): ReactElement => {
    const raw = own(field)
    return h('label', { key: field, style: settingsField }, h('span', null, label),
      h('select', { style: settingsSelect, 'aria-label': label, value: typeof raw === 'string' ? raw : '__unset__', disabled: busy,
        onChange: (event: ChangeEvent<HTMLSelectElement>) => update(field, event.target.value === '__unset__' ? undefined : event.target.value) },
        h('option', { value: '__unset__' }, inheritLabel), ...options.map(([option, text]) => h('option', { key: option, value: option }, text))),
      h('small', { style: { flexBasis: '100%' } }, t('有效值：', 'Effective: ') + (options.find(([option]) => option === value)?.[1] ?? value)))
  }
  const listField = (field: SupervisionField, label: string, values: readonly string[], hint: string): ReactElement => {
    const raw = own(field)
    const text = Array.isArray(raw) ? (raw as readonly string[]).join('\n') : ''
    return h('label', { key: field, style: settingsField }, h('span', null, label),
      h('textarea', { 'aria-label': label, value: text, disabled: busy, rows: 3, placeholder: inheritLabel + t('：', ': ') + (values.length === 0 ? t('空', 'Empty') : values.join(', ')), style: { width: '100%', minHeight: '64px', boxSizing: 'border-box' as const },
        onChange: (event: ChangeEvent<HTMLTextAreaElement>) => {
          const rows = event.target.value.split(/[\n,]/u).map(row => row.trim()).filter(row => row.length > 0)
          update(field, rows.length === 0 ? undefined : rows)
        } }),
      h('small', { style: { flexBasis: '100%' } }, hint + t(' 有效值：', ' Effective: ') + (values.length === 0 ? t('空', 'Empty') : values.join(', '))))
  }
  const route = effective.reviewer.routeMode
  const softBudget = own('softBudgetHours')
  const tuning = (title: string, summary: { value: string; open?: boolean }, help: string, ...fields: ReactElement[]) =>
    h('details', { 'aria-label': title, open: summary.open, style: { borderBottom: settingsBorder } },
      settingsSummary(title, summary.value), h('p', { style: settingsHint }, help),
      h('fieldset', { disabled: busy, 'aria-label': title, style: { ...settingsGrid, gap: '0 20px', border: 0, padding: '0 0 12px', margin: 0 } }, ...fields))
  return h('section', { 'aria-label': t('交付监督配置', 'Delivery supervision settings'), style: settingsCard },
    settingsHeading(t('交付监督', 'Delivery supervision'), t('进阶设置 · 独立于协作策略保存', 'Advanced · saved separately from collaboration policy')),
    h('p', { style: settingsHint }, t('当前编辑范围：', 'Editing: ') + scope + t('。监督配置由宿主运行时读取；定期/嫌疑审计与 LLM reviewer 受两级总闸、监督开关、活动和预算等条件约束，保存不代表必定启动模型调用。', '. The host checks both gates, supervision, activity and budget before running scheduled or signal-based audits. Saving does not guarantee a model call.')),
    h('div', null,
      boolField('enabled', t('请求启用交付监督', 'Request delivery supervision'), effective.enabled),
      selectField('reviewer.routeMode', t('模型路由', 'Model route'), route, [['inherit', SUPERVISION_ROUTE_LABELS.inherit], ['explicit', SUPERVISION_ROUTE_LABELS.explicit]]),
      route === 'explicit' ? diagnostic(t('显式路由会把审计所需的路径/摘要发送给指定的 provider，可能不同于主模型；请确认这是你要的隐私边界。', 'An explicit route sends audit paths and summaries to the specified provider, which may differ from the primary provider. Check your privacy requirements.')) : null,
      route === 'explicit' && (effective.reviewer.provider.length === 0 || effective.reviewer.model.length === 0) ? diagnostic(t('显式路由还缺 provider/model；保存会被拒绝，不会静默回退。', 'An explicit route needs both provider and model. Saving will fail without them.')) : null,
      tuning(t('模型参数与限制', 'Reviewer settings and limits'), { value: SUPERVISION_ROUTE_LABELS[route], open: route === 'explicit' },
        t('父代理与子代理共用这条轻量 reviewer 路由；周期性审计和嫌疑审计共用。继承主路由时，owner 不活跃即审计不可用（失败关闭），不回退到旧路由。', 'Parent and child agents share this lightweight reviewer for both audit types. An inherited route requires an active owner. There is no fallback to an older route.'),
        textField('reviewer.provider', t('显式 provider', 'Explicit provider'), effective.reviewer.provider), textField('reviewer.model', t('显式 model', 'Explicit model'), effective.reviewer.model),
        textField('reviewer.reasoningEffort', t('reasoning effort（可选）', 'Reasoning effort (optional)'), effective.reviewer.reasoningEffort),
        numberField('reviewer.maxTokens', t('单次输出上限', 'Max output tokens per call'), effective.reviewer.maxTokens, 256, 8192, 1),
        numberField('reviewer.timeoutMs', t('超时（毫秒）', 'Timeout (ms)'), effective.reviewer.timeoutMs, 5000, 120000, 1000),
        numberField('reviewer.toolRounds', t('只读工具轮数', 'Read-only tool rounds'), effective.reviewer.toolRounds, 0, 2, 1)),
      tuning(t('定期审计', 'Scheduled audits'), { value: t(`每 ${effective.scheduledIntervalMinutes} 分钟 · 每日最多 ${effective.scheduledMaxPerDay} 次`, `Every ${effective.scheduledIntervalMinutes} min · ${effective.scheduledMaxPerDay} per day max`) },
        t('定期审计是底线；程序嫌疑只提前/加深。无新活动时跳过模型调用。', 'Signals can advance or deepen a scheduled audit. No model call is made without new activity.'),
        numberField('scheduledIntervalMinutes', t('间隔（分钟）', 'Interval (minutes)'), effective.scheduledIntervalMinutes, 15, 240, 5),
        numberField('scheduledMaxPerHour', t('每小时最多调用', 'Max calls per hour'), effective.scheduledMaxPerHour, 1, 4, 1),
        numberField('scheduledMaxPerDay', t('每日最多调用', 'Max calls per day'), effective.scheduledMaxPerDay, 1, 24, 1),
        numberField('scheduledDailyTokenBudget', t('每日 token 预算', 'Daily token budget'), effective.scheduledDailyTokenBudget, 1000, 1000000, 1000),
        numberField('rollingSummaryHours', t('滚动摘要回看（小时）', 'Summary lookback (hours)'), effective.rollingSummaryHours, 1, 72, 1),
        numberField('scheduledSummaryTopLanes', t('owner 摘要活跃 lane 上限', 'Max active lanes in owner summary'), effective.scheduledSummaryTopLanes, 1, 20, 1)),
      tuning(t('嫌疑与停滞巡检', 'Signals and stalls'), { value: SUPERVISION_SUSPICION_LABELS[effective.suspicionMode] },
        t('程序信号只决定是否更深地看；研究/评审票可使用票级 off，定期审计仍按条件运行。', 'Signals prompt closer inspection only. Research or review tickets can opt out without disabling scheduled audits.'),
        selectField('suspicionStartMode', t('开始方式', 'Start checking'), effective.suspicionStartMode, [['ticket-held', SUPERVISION_START_LABELS['ticket-held']], ['first-support-surge', SUPERVISION_START_LABELS['first-support-surge']]]),
        selectField('suspicionMode', t('程序嫌疑模式', 'Signal detection'), effective.suspicionMode, [['auto', SUPERVISION_SUSPICION_LABELS.auto], ['off', SUPERVISION_SUSPICION_LABELS.off]]),
        numberField('checkIntervalMinutes', t('检查间隔（分钟）', 'Check interval (minutes)'), effective.checkIntervalMinutes, 5, 60, 1),
        numberField('noProgressChecks', t('连续无进展检查数（K）', 'Consecutive checks without progress (K)'), effective.noProgressChecks, 2, 12, 1),
        numberField('fastWindowMinutes', t('快周期窗口（分钟）', 'Fast window (minutes)'), effective.fastWindowMinutes, 15, 180, 5),
        numberField('supportWriteThreshold', t('支撑写入阈值', 'Support write threshold'), effective.supportWriteThreshold, 1, 100, 1),
        numberField('supportReadBackThreshold', t('支撑回读比例', 'Support reread ratio'), effective.supportReadBackThreshold, 0, 1, 0.05),
        numberField('cooldownMinutes', t('冷却（分钟）', 'Cooldown (minutes)'), effective.cooldownMinutes, 15, 360, 5),
        numberField('maxAuditsPer6h', t('每 6 小时最多审计', 'Max audits per six hours'), effective.maxAuditsPer6h, 1, 12, 1),
        numberField('backoffFactor', t('退避倍数', 'Backoff multiplier'), effective.backoffFactor, 1, 4, 1),
        boolField('lazyCheck', t('懒检查（不后台唤醒）', 'Lazy check (no background wake-up)'), effective.lazyCheck), boolField('dryRun', t('dry-run（只记录不投递）', 'Dry run (log only)'), effective.dryRun),
        numberField('episodeRetentionDays', t('审计 episode 保留天数', 'Audit retention (days)'), effective.episodeRetentionDays, 1, 365, 1),
        numberField('episodeMaxEntries', t('每 owner episode 上限', 'Max episodes per owner'), effective.episodeMaxEntries, 100, 10000, 100)),
      tuning(t('投递与预算', 'Delivery and budget'), { value: 'alert · ' + SUPERVISION_DELIVERY_LABELS[effective.delivery.alert] },
        t('info 只写日志；concern 默认只出卡片；alert 还需 noProductGap 与 supportFiles 门槛才自动注入 agent。', 'Info is logged only; concern defaults to a card. Alerts require both the noProductGap and supportFiles thresholds to reach the agent automatically.'),
        selectField('delivery.concern', t('concern 档', 'Concern delivery'), effective.delivery.concern, [['card', SUPERVISION_DELIVERY_LABELS.card], ['card+agent-check', SUPERVISION_DELIVERY_LABELS['card+agent-check']]]),
        selectField('delivery.alert', t('alert 档', 'Alert delivery'), effective.delivery.alert, [['card', SUPERVISION_DELIVERY_LABELS.card], ['card+agent-check', SUPERVISION_DELIVERY_LABELS['card+agent-check']]]),
        numberField('delivery.alertMinNoProductHours', t('alert：无产品写入小时', 'Alert: hours without product writes'), effective.delivery.alertMinNoProductHours, 1, 24, 1),
        numberField('delivery.alertMinSupportFiles', t('alert：支撑文件数', 'Alert: support files'), effective.delivery.alertMinSupportFiles, 1, 100, 1),
        h('div', { role: 'group', style: settingsField }, h('span', null, t('软预算（小时）', 'Soft budget (hours)')),
          h(Input, { 'aria-label': t('软预算（小时）', 'Soft budget (hours)'), type: 'number', min: 1, max: 720, value: typeof softBudget === 'number' ? String(softBudget) : '', disabled: busy, placeholder: inheritLabel + t('：', ': ') + (effective.softBudgetHours === null ? t('关闭', 'Off') : effective.softBudgetHours), style: { width: '120px' },
            onChange: (event: ChangeEvent<HTMLInputElement>) => {
              const text = event.target.value
              if (text === '') { update('softBudgetHours', undefined); return }
              const number = Number(text)
              if (Number.isFinite(number) && number >= 1 && number <= 720) update('softBudgetHours', number)
            } }),
          h('label', { style: { display: 'flex', alignItems: 'center', gap: '6px' } }, h(Input, { type: 'checkbox', checked: softBudget === null, disabled: busy, onChange: (event: ChangeEvent<HTMLInputElement>) => update('softBudgetHours', event.target.checked ? null : undefined) }), t('关闭', 'Off')),
          h('small', { style: { flexBasis: '100%' } }, t('有效值：', 'Effective: ') + (effective.softBudgetHours === null ? t('关闭（仅人工提醒）', 'Off (manual reminders only)') : effective.softBudgetHours + t(' 小时', ' hours'))))),
      tuning(t('交付路径', 'Delivery paths'), { value: t(`产品根 ${effective.deliverableRoots.length} · 支撑根 ${effective.supportRoots.length}`, `Product roots: ${effective.deliverableRoots.length} · Support roots: ${effective.supportRoots.length}`) },
        t('产品/支撑根用于区分交付写入与支撑写入；空表示未配置。这里只保存，不改变任何文件或票。', 'Product and support roots distinguish writes. Empty means unset. This setting changes no files or tickets.'),
        listField('deliverableRoots', t('产品根（每行/逗号一项）', 'Product roots (lines or commas)'), effective.deliverableRoots, t('留空继承。', 'Leave blank to inherit.')),
        listField('supportRoots', t('支撑根（每行/逗号一项）', 'Support roots (lines or commas)'), effective.supportRoots, t('留空继承。', 'Leave blank to inherit.')),
        listField('excludeGlobs', t('排除 glob（每行/逗号一项）', 'Exclude globs (lines or commas)'), effective.excludeGlobs, t('留空继承。', 'Leave blank to inherit.')))),
    h('div', { role: 'status', style: { overflowWrap: 'anywhere' } },
      h('strong', null, t('配置修订 ', 'Revision ') + saved.revision + ' · ' + (dirty ? t('有未保存更改', 'Unsaved changes') : t('与已保存配置一致', 'Matches saved settings'))),
      h('p', null, t('监督配置单独保存，不提交协作策略。', 'Supervision settings are saved separately from collaboration policy.')),
      dirty ? h('div', null,
        h('strong', null, t('保存将一起提交以下范围的监督更改，包括启用状态和模型路由等：', 'Saving submits all supervision changes in these scopes together, including enablement and model routing:')),
        h('ul', { 'aria-label': t('待保存的监督范围', 'Pending supervision scopes') }, ...pending.map(id => h('li', { key: id === null ? 'global' : 'workspace:' + id }, scopeTitle(id)))),
        pending.includes(null) ? h('p', null, t('全局默认更改会影响继承这些设置的工作区。', 'Global changes affect workspaces inheriting these settings.')) : null,
        t('切换范围保留草稿。放弃或成功重读会清除所有范围的监督草稿，退出设置也会丢失未保存的更改。', 'Switching scopes keeps drafts. Discarding, successfully reloading or leaving settings clears unsaved supervision changes in every scope.')) : null),
    h('div', { style: settingsActions }, h(Button, { type: 'button', variant: 'primary', disabled: busy || !dirty, onClick: () => { void save() } }, busy ? t('正在保存…', 'Saving…') : t('保存监督配置', 'Save supervision settings')),
      h(Button, { type: 'button', disabled: busy || !dirty, onClick: () => { setDraft(supervisionIntentOf(saved)); setMessage(null) } }, t('放弃未保存更改', 'Discard unsaved changes')),
      h(Button, { type: 'button', disabled: busy, onClick: () => setReload(value => value + 1) }, t('重新读取监督配置', 'Reload supervision settings'))),
    message === null ? null : diagnostic(message),
    h('details', { style: { marginTop: '12px' } }, h('summary', null, t('技术详情（有效监督配置）', 'Technical details (effective supervision settings)')), pretty(effective)))
}

export function SupervisionHistory(props: { readonly t?: DecisionText; readonly remote: ControlsRemote; readonly sessionId: string | null }): ReactElement {
  const t: DecisionText = props.t ?? (zh => zh)
  const title = t('交付监督记录', 'Delivery supervision history')
  const { remote, sessionId } = props
  const [read, setRead] = useState<{ readonly remote: ControlsRemote; readonly sessionId: string; readonly reload: number; readonly result: Observation<readonly SupervisionEpisode[]> } | null>(null)
  const [reload, setReload] = useState(0)
  // Fence visible data during render, before the previous effect's cleanup or this effect's reset.
  const current = read?.sessionId === sessionId && read.remote === remote && read.reload === reload ? read.result : null
  useEffect(() => {
    setRead(null)
    if (sessionId === null) return
    const request = new AbortController(), { signal } = request
    void Promise.resolve().then(() => {
      signal.throwIfAborted()
      return remote.readSupervision(sessionId, signal)
    }).then(result => {
      if (signal.aborted) return
      const value = remoteValue(result)
      setRead({ remote, sessionId, reload, result: { status: 'ready', value: value === null ? [] : parseSupervisionDocument(value).episodes, error: null } })
    }).catch(error => {
      if (!signal.aborted) setRead({ remote, sessionId, reload, result: { status: 'unknown', value: null, error: errorText(error) } })
    })
    return () => request.abort()
  }, [remote, sessionId, reload])
  return h('section', { 'aria-label': title, style: settingsCard },
    h('h4', { style: { marginTop: 0 } }, title),
    h('p', null, t('只读查看所属主会话已保存的监督记录。不会推送卡片，也不会修改票、T/S 或工作树。',
      'Read-only history saved for the main session. Viewing it does not send cards or change tickets, T/S or worktrees.')),
    sessionId === null ? diagnostic(t('先选择一个会话查看监督记录。', 'Select a session to view supervision history.')) : current === null ? diagnostic(t('读取监督记录…', 'Loading supervision history…'))
      : current.status === 'unknown' ? diagnostic(t('监督记录不可用：', 'Supervision history unavailable: ') + (current.error ?? ''))
      : current.value.length === 0 ? diagnostic(t('暂无监督记录。可能尚未启用、仍在试运行或未到检查时间。', 'No supervision records. Supervision may be off, in dry run, or not due yet.')) :
      h('ul', { style: { display: 'grid', gap: '8px', paddingLeft: '18px' } }, current.value.slice().reverse().map(episode => h('li', { key: episode.episodeId },
        h('strong', null, episode.trigger + ' · ' + episode.severity + ' · ' + episode.verdict + ' · ' + episode.delivery + ' · ' + new Date(episode.at).toISOString() + (episode.ticketId === null ? '' : ' · ' + episode.ticketId) + (episode.research ? t(' · 研究/评审标记', ' · Research/review') : '')),
        h('div', null, t('观察：', 'Observed: ') + episode.observed),
        h('div', null, t('可能的问题：', 'Possible issue: ') + episode.possibleIssue)))),
    props.sessionId === null ? null : h(Button, { type: 'button', onClick: () => setReload(value => value + 1) }, t('重新读取监督记录', 'Reload supervision history')))
}
function RecommendationSettings(props: RecommendationPolicyFace & Pick<DecisionInputFace, 'workflowLocale'> & { readonly workspaces: readonly WorkspaceChoice[]; readonly unknown: boolean; readonly observe: (sessionId: string) => SessionObservation }): ReactElement {
  const t = useDecisionText(props.workflowLocale)
  const [target, setTarget] = useState<string | null>(null)
  const choices = settingsSessionChoices(props.workspaces, null)
  const selected = target !== null && choices.ids.includes(target) ? target : null
  return h('section', { 'aria-label': t('会话推荐支持预授权', 'Session recommendation preauthorization'), style: settingsPane },
    h('p', { style: settingsHint }, t('按主会话单独保存，适用于该主会话及其获准子会话。', 'Saved separately for the selected main session and its authorized descendants.')),
    h('label', { style: settingsField }, t('目标会话 ', 'Target session '), h('select', { 'aria-label': t('选择预授权会话', 'Select a session for preauthorization'), value: selected ?? '', style: settingsSelect, onChange: (event: ChangeEvent<HTMLSelectElement>) => setTarget(event.target.value || null) },
      h('option', { value: '' }, t('请选择会话', 'Select a session')), ...choices.ids.map(id => h('option', { key: id, value: id }, id)))),
    props.unknown || choices.unknown ? diagnostic(t('会话列表暂不完整。', 'The session list is incomplete.')) : null,
    selected === null ? diagnostic(t('未选择会话，尚未读取预授权。', 'No session selected. Preauthorization has not been loaded.')) : h(RecommendationSettingsTarget, { t, key: selected, sessionId: selected, observer: props.observe(selected), source: props.recommendationPolicy }))
}
function RecommendationSettingsTarget(props: { readonly t: DecisionText; readonly sessionId: string; readonly observer: SessionObservation; readonly source?: RecommendationPolicySource | undefined }): ReactElement {
  const { t } = props
  const { observer, key } = useStableObservation(props.observer)
  const observation = useObservation(observer)
  if (observation.status !== 'ready' || props.sessionId !== observer.sessionId || observation.value.sessionId !== props.sessionId) return diagnostic(t('目标会话归属/授权状态未知，暂不可配置。', 'Session ownership or permissions are unknown. Editing is unavailable.'))
  return h(OwnerDecisionPolicyPanel, { t, key, view: observation.value, observer, source: props.source })
}
function DeliveryTarget(props: DeliveryConnection & { targetWorkspace?: string | null; inboxTarget?: { workspaceId: string; blocked: string | null }; sessionId: string; observer: SessionObservation; remote: ControlsRemote; locale: WorkflowLocale | undefined }) {
  const { observer, key } = useStableObservation(props.observer)
  const { value, error } = useObservation(observer)
  const identity = value && JSON.stringify([key, summaryReadingIdentity(value), value.policy.configurationRevision, value.policyGrants.revision])
  if (props.inboxTarget) {
    const t = (zh: string, en: string) => props.locale?.resolveText({ zh, en }) ?? zh
    if (!value && error === null) return h('span', null, t('核实中…', 'Checking…'))
    if (!value || observer.sessionId !== props.sessionId || value.sessionId !== props.sessionId || !value.policy.workspaceVerified
      || value.instance.controlWorkspaceId !== props.inboxTarget.workspaceId || value.caller.kind !== 'user' || value.caller.sessionId !== null)
      return h('span', null, t('会话归属未核实，请检查工作区或重读。', 'Session ownership unverified. Check the workspace or reload.'))
    if (props.inboxTarget.blocked || !deliveryEligible(value, props.sessionId) || value.policy.tools?.record !== true) {
      const reason = value.instance.ownerSessionId !== props.sessionId ? t('不是主会话', 'Not a main session')
        : value.team ? t('Team 模式不接管', 'Team mode is not supported')
        : props.inboxTarget.blocked ? props.inboxTarget.blocked
        : !value.policy.collaborationEnabled ? t('协作管理已关闭', 'Collaboration disabled')
        : value.policy.decisionOnly ? t('仅待你裁决模式', 'Decision-only mode')
        : t('未允许完整记录', 'Full recording disabled')
      return h('span', null, t('原生投递', 'Native delivery'), ' · ', reason)
    }
    return h(InboxRoute, { ...props, workspaceId: value.instance.controlWorkspaceId, key: identity })
  }
  if (!value || observer.sessionId !== props.sessionId || !deliveryEligible(value, props.sessionId)
    || (props.targetWorkspace != null && value.instance.controlWorkspaceId !== props.targetWorkspace)) {
    const message = { zh: '请选择已核实且开启完整协作的普通主会话。', en: 'Select a verified main session with full collaboration outside Team mode.' }
    return diagnostic(props.locale?.resolveText(message) ?? message.zh)
  }
  return h(DeliverySettings, { ...props, workspaceId: value.instance.controlWorkspaceId, key: identity })
}
export interface WorkflowLocale {
  resolveText(text: { zh: string; en: string }): string
  getSnapshot(): { active: string }
  subscribe(fn: () => void): () => void
}
const presetLabels = {
  workflow: ['仅工作流', 'Workflow only'], light: ['轻量协作', 'Light collaboration'],
  full: ['完整协作（推荐）', 'Full collaboration (recommended)'], decisions: ['仅待裁决', 'Decisions only'],
  custom: ['自定义', 'Custom'],
} as const
type Preset = keyof typeof presetLabels
function presetLeaves(key: Preset): PolicyChange[] {
  if (key === 'custom') return []
  if (key === 'workflow') return [['workspace.enabled', false]]
  if (key === 'decisions') return [['workspace.enabled', true], ['workspace.decisionOnly', true]]
  const full = key === 'full'
  return [['workspace.enabled', true], ['workspace.decisionOnly', false],
    ['pendingDecisions.enabled', true], ['ticketProgress.enabled', true], ['display.inputSummary', true],
    ['binding.enabled', full], ['lifecycle.enabled', full], ['windows.enabled', full],
    ...TOOL_NAMES.map((name): PolicyChange => [toolField(name), full || name === 'record'])]
}
export function SettingsPage(props: PluginConfigViewProps & DeliveryConnection & { readonly workflowTitles?: () => Readonly<Record<string, { title?: string; displayTitle?: string }>> | undefined; readonly workflowLocale?: WorkflowLocale | undefined } & RecommendationPolicyFace & { readonly remote: ControlsRemote; readonly refreshAll: () => void; readonly observe: (sessionId: string) => SessionObservation }): ReactElement {
  const text = useDecisionText(props.workflowLocale)
  const settingsId = useId()
  const layoutRef = useRef<HTMLDivElement>(null)
  const [category, setCategory] = useState<Category>('overview')
  const [subpage, setSubpage] = useState<Partial<Record<Category, string>>>({})
  const [preset, choosePreset] = useState<Preset>('custom')
  const [saved, setSaved] = useState<PolicySnapshot | null>(null)
  const [draft, setDraft] = useState<PolicyIntent | null>(null)
  const [workspaces, setWorkspaces] = useState<readonly WorkspaceChoice[]>([])
  const [navigation, setNavigation] = useState<'loading' | 'ready' | 'failed' | 'global-only'>('loading')
  const [readingPolicy, setReadingPolicy] = useState(true)
  const [cleanup, setCleanup] = useState<LoaderImpact | null>(null)
  const [workspace, setWorkspace] = useState<string | null>(null)
  const [inspection, setInspection] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | { receipt: string } | null>(null)
  const [reload, setReload] = useState(0)
  useEffect(() => {
    if (props.view === 'summary') return
    let active = true
    setNavigation('loading'); setReadingPolicy(true)
    setSaved(null); setDraft(null); setMessage(null); choosePreset('custom')
    void props.remote.listWorkspaces().then(list => {
      const rows = decodeWorkspaces(remoteValue(list)); if (!active) return
      // Use titles already visible to the Client. No Host log reads or session opens.
      const catalog = props.workflowTitles?.()
      const choices = rows.map(row => {
        if (!catalog || !row.verified || !row.sessionIds) return row
        const sessionTitles = Object.fromEntries(row.sessionIds.flatMap(id => {
          const item = Object.hasOwn(catalog, id) ? catalog[id] : undefined
          const label = item?.displayTitle?.trim() || item?.title?.trim()
          return label ? [[id, label]] : []
        }))
        return { ...row, sessionTitles }
      })
      setWorkspaces(choices); setWorkspace(rows[0]?.workspaceId ?? null); setInspection(null); setNavigation('ready')
    }).catch(() => { if (active) { setWorkspaces([]); setWorkspace(null); setInspection(null); setNavigation('failed') } })
    void props.remote.readPolicy().then(policy => {
      const snapshot = parsePolicySnapshot(remoteValue(policy)); if (!active) return
      setSaved(snapshot); setDraft(intentOf(snapshot)); setMessage(null)
    }).catch(error => { if (active) setMessage(text('协作配置不可用：', 'Collaboration settings unavailable: ') + errorText(error)) })
      .finally(() => { if (active) setReadingPolicy(false) })
    return () => { active = false }
  }, [props.remote, props.view, reload])
  useEffect(() => {
    setCleanup(null)
    if (!saved || !hasDisabledSkillUses(saved)) return
    let active = true
    void impactOf(props.remote).then(value => { if (active) setCleanup(value) })
    return () => { active = false }
  }, [saved, props.remote])
  if (props.view === 'summary') return h('span', null, props.workflowLocale?.resolveText({ zh: '工作流、Skills、模型工具、协作与提醒。', en: 'Workflows, Skills, model tools, collaboration and alerts.' }) ?? '工作流、Skills、模型工具、协作与提醒。')
  const workflowSettings = typeof props.remote.workflows === 'function' ? h(WorkflowSettingsPanel, { key: 'workflows', remote: props.remote, workspaces,
    visible: category === 'workflows', deliveryGeneration: props.deliveryGeneration, locale: props.workflowLocale }) : null
  const loaderSettings = h(LoaderSettings, { key: 'loader-settings', remote: props.remote, locale: props.workflowLocale, workspaces,
    ui: { Button, Checkbox, group: settingsGroup, hint: settingsHint, actions: settingsActions } })
  const pageStyle = { display: 'grid', gap: '12px', minWidth: 0, width: '100%', maxWidth: '960px', margin: '0 auto', color: 'var(--dsw-alias-label-primary, CanvasText)', fontSize: '14px', lineHeight: 1.6, overflowWrap: 'anywhere' as const }
  const inboxSettings = h(InboxSettingsCard, { key: 'inbox-settings', remote: props.remote, deliveryGeneration: props.deliveryGeneration, locale: props.workflowLocale,
    renderSession: (id, inboxTarget) => h(DeliveryTarget, { key: id, sessionId: id, inboxTarget, observer: props.observe(id),
      deliveryGeneration: props.deliveryGeneration, remote: props.remote, locale: props.workflowLocale }),
    workspaces, ready: navigation === 'ready', revision: saved?.revision, style: settingsGroup, select: settingsSelect, hint: settingsHint })
  const recommendationSettings = h(RecommendationSettings, { key: 'recommendation-settings', workflowLocale: props.workflowLocale, workspaces, unknown: navigation !== 'ready', observe: props.observe, recommendationPolicy: props.recommendationPolicy })
  const delivery = saved === null || !hasDelivery(props.remote) ? null : {
    key: JSON.stringify(['delivery', workspace]), remote: props.remote, deliveryGeneration: props.deliveryGeneration, workspaceId: workspace,
    verified: workspace === null || workspaces.some(row => row.workspaceId === workspace && row.verified), locale: props.workflowLocale,
  }
  const deliverySettings = delivery && h(DeliverySelector, {
    ...delivery, ids: settingsSessionChoices(workspaces.filter(row => row.verified), workspace).ids,
    label: id => {
      const row = workspaces.find(w => w.verified && w.sessionIds?.includes(id))
      const title = row?.sessionTitles && Object.hasOwn(row.sessionTitles, id) ? row.sessionTitles[id] : undefined
      return [row?.label, title, id].filter(Boolean).join(' · ')
    },
    render: id => h(DeliveryTarget, { key: id, targetWorkspace: workspace, deliveryGeneration: props.deliveryGeneration, sessionId: id, observer: props.observe(id), remote: props.remote, locale: props.workflowLocale }) })
  const categoryNames = Object.keys(categories) as Category[]
  const localized = ([zh, en]: readonly [string, string]) => text(zh, en)
  const title = (key: Category) => localized(categories[key].title)
  const panelId = (key: Category) => `${settingsId}-${key}`
  const ordinary = categories[category].scope === 'policy' && subpage[category] !== 'alerts' && subpage[category] !== 'authorization'
  // Hiding a page is not a reload. Keep each editor (including its original revision) mounted.
  const sections = (key: Category, pages: readonly [id: string, label: string | null, body: ReactElement][]) => {
    const active = pages.find(([id, label]) => label && id === subpage[key])?.[0] ?? pages[0]![0]
    const idFor = (id: string) => panelId(key) + '-' + id
    return h('div', { style: settingsStack },
      h('div', { 'data-settings-sections': '', role: 'group', 'aria-label': title(key), onKeyDown: moveInNavigation },
        pages.map(([id, label]) => label && h('button', { key: id, type: 'button', 'data-settings-view': id,
          'aria-pressed': active === id, 'aria-controls': idFor(id), onClick: () => setSubpage(old => ({ ...old, [key]: id })) }, label))),
      pages.map(([id, , body]) => h('div', { key: id, id: idFor(id), hidden: active !== id, style: settingsStack }, body)))
  }
  const openCategory = (next: Category) => {
    setCategory(next)
    // Switching from a long page must not land halfway down the next editor.
    const layout = layoutRef.current
    if (layout && layout.getBoundingClientRect().top < 0) layout.scrollIntoView({ block: 'start' })
  }
  const unavailable = diagnostic(text('请核实工作区与访问权限后重新读取配置。', 'Verify workspace access and reload settings.'))
  // Keep independent editors mounted (with their own revisions and targets). Only the
  // active category gets a shared scope picker, directly before the fields it affects.
  const layout = (scopeBar: ReactElement, panels: Partial<Record<Category, ReactElement>>, saveBar?: ReactElement, edits = 0) => {
    const content = { ...panels, workflows: workflowSettings ?? unavailable, inbox: inboxSettings }
    const page = (key: Category) => {
      const scope = key === category && (ordinary || categories[key].scope === 'filter') ? scopeBar : null
      const editor = h(Fragment, null, key === 'skills' && loaderSettings, scope, content[key])
      if (key === 'decisions') return sections(key, [
        ['interaction', text('交互偏好', 'Interaction'), editor],
        ['authorization', text('推荐支持预授权', 'Recommendation preauthorization'), recommendationSettings],
      ])
      if (key === 'display') return sections(key, [
        ['placements', text('界面显示', 'Interface'), editor],
        ['alerts', text('本浏览器提醒', 'Browser alerts'), h(BrowserNotificationPreferencesPanel, { text })],
      ])
      return editor
    }
    return h('section', { 'data-workflows-settings': '', 'aria-label': text('插件配置', 'Plugin settings'), style: pageStyle },
      h('style', null, settingsStyles),
      h('header', { 'data-settings-heading': '' },
        h('h2', { style: { margin: 0, fontSize: '22px', fontWeight: 650 } }, text('Workflows 设置', 'Workflows settings')),
        !ordinary && edits > 0 && h('button', { type: 'button', 'data-settings-draft': '', 'aria-label': text('普通策略草稿', 'Ordinary policy draft'),
          onClick: () => {
            openCategory('overview')
            const overview = layoutRef.current?.querySelector<HTMLButtonElement>('[data-settings-category=overview]')
            overview?.focus()
            if (overview && overview.ownerDocument.activeElement !== overview) layoutRef.current?.querySelector<HTMLSelectElement>('[data-settings-picker]')?.focus()
          } },
          text(`普通策略 · ${edits} 项未保存 · 返回概览`, `Policy · ${edits} unsaved · Back to overview`))),
      h('section', { 'aria-label': text('工作区协作管理', 'Workspace collaboration'), style: settingsStack },
        h('div', { ref: layoutRef, 'data-settings-layout': '' },
          h(SettingsNavigation, { active: category, choose: openCategory, panelId, t: text }),
          h('div', { style: settingsStack }, categoryNames.map(key =>
            h('section', { key, id: panelId(key), 'aria-labelledby': panelId(key) + '-title', hidden: key !== category, 'data-settings-panel': key, style: settingsStack },
              h('header', null, h('h3', { id: panelId(key) + '-title', style: { margin: 0, fontSize: '18px', fontWeight: 650 } }, title(key)),
                categoryHints[key] && h('p', { style: { ...settingsHint, margin: '2px 0 0' } }, localized(categoryHints[key]))),
              page(key))),
            saveBar && h('div', { hidden: !ordinary }, saveBar)))))
  }
  if (saved === null || draft === null) return layout(h('section', { style: settingsCard },
    diagnostic(typeof message === 'string' ? message : text('读取已保存的协作配置…', 'Reading settings…')),
    h(Button, { type: 'button', onClick: () => setReload(value => value + 1) }, text('重新读取协作配置', 'Reload settings'))), {})
  const selected = workspaces.find(row => row.workspaceId === workspace)
  const sessionChoices = settingsSessionChoices(workspaces, workspace)
  const selectedInspection = inspection !== null && sessionChoices.ids.includes(inspection) ? inspection : null
  const verified = workspace === null || selected?.verified === true
  const scope = workspace ?? 'global-preview'
  const savedIntent = intentOf(saved)
  const protectedDraft = protectSkillsTransition(savedIntent, draft)
  const preview = resolvePolicy({ ...protectedDraft, workspaceOverrides: workspace === null ? {} : protectedDraft.workspaceOverrides, revision: saved.revision }, scope, verified)
  const committed = resolvePolicy({ ...saved, workspaceOverrides: workspace === null ? {} : saved.workspaceOverrides }, scope, verified)
  const skillsReopening = preview.skillsEnabled && !committed.skillsEnabled
  const impact = policyDraftImpact(saved, draft, workspace, verified)
  const changes = preview.decisionOnly ? impact.changes.filter(({ field }) => !FULL_MODE_FIELDS.some(key => key === field)) : impact.changes
  const hiddenChanges = preview.decisionOnly && FULL_MODE_FIELDS.some(field => ownLeaf(draft, workspace, field) !== ownLeaf(savedIntent, workspace, field))
  // Never allow a temporary global fallback to receive a workspace's edits.
  const scopeReady = !readingPolicy && (navigation === 'ready' || navigation === 'global-only')
  const hideSupervision = preview.decisionOnly || !scopeReady
  const update = (changes: readonly PolicyChange[]): void => {
    try { setDraft(setPolicyLeaves(draft, workspace, changes)); choosePreset('custom'); setMessage(null) } catch (error) { setMessage(text('配置值无效：', 'Invalid setting: ') + errorText(error)) }
  }
  const change = (field: PolicyField, value: PolicyLeafValue): void => update([[field, value]])
  const save = async (): Promise<void> => {
    setBusy(true); setMessage(null)
    try {
      const snapshot = await savePolicyDraft(props.remote, protectedDraft, saved.revision)
      setSaved(snapshot); setDraft(intentOf(snapshot)); choosePreset('custom'); props.refreshAll()
      const receipt = text('已保存配置（修订 ' + snapshot.revision + '）。', 'Policy saved (revision ' + snapshot.revision + ').')
      setMessage({ receipt })
    } catch (error) { setMessage(text('保存结果未确认：' + errorText(error) + '。草稿已保留，请重新读取配置后再编辑。',
      'Save not confirmed: ' + errorText(error) + '. Draft retained. Reload settings before editing again.')) } finally { setBusy(false) }
  }
  const cleanupStatus = !hasDisabledSkillUses(saved) ? null
    : cleanup?.revision !== saved.revision ? text('未确认用途清退。请重新读取配置。', 'Cleanup unverified. Reload settings.')
    : cleanup.cleanup === 'confirmed' ? text('已确认禁用范围内的用途清退。下次组装撤文。', 'Uses in disabled scopes cleared. Bodies will be withdrawn at next assembly.')
    : cleanup.cleanup === 'pending' ? text('禁用范围内仍有未清退的用途，未确认前不能重开。', 'Outstanding uses in disabled scopes. Cannot reopen until cleared.')
    : text('未确认用途清退。重开前将复核，请检查存储状态。', 'Cleanup unverified. Check storage before reopening.')
  const globalScope = workspace === null
  const inheritLabel = globalScope ? text('使用默认', 'Use default') : text('继承全局', 'Inherit global')
  const scopeLabel = text('配置编辑范围', 'Settings scope')
  const scopeTitle = workspaceTitles(workspaces)
  const currentTitle = selected ? scopeTitle(selected) : text('全局默认', 'Global defaults')
  const scopeWord = globalScope ? text('所有工作区默认', 'Default ') : text('本工作区', 'Workspace ')
  const selectBoolean = (field: PolicyField) => (event: ChangeEvent<HTMLSelectElement>) => {
    const value = event.target.value
    change(field, value === 'inherit' ? undefined : value === 'on')
  }
  const booleanField = (field: PolicyField, label: string, effective: string): ReactElement => {
    const explicit = ownLeaf(draft, workspace, field)
    return h('label', { key: field, style: { ...settingsField, justifyContent: 'space-between' } }, h('span', { style: { flex: '1 1 170px', fontWeight: 550 } }, label),
      h('select', { style: settingsSelect, 'aria-label': label, value: explicit === undefined ? 'inherit' : explicit ? 'on' : 'off', disabled: busy,
        onChange: selectBoolean(field) },
        h('option', { value: 'inherit' }, inheritLabel), h('option', { value: 'on' }, text('启用', 'Enabled')), h('option', { value: 'off' }, text('禁用', 'Disabled'))),
      h('small', { style: { ...settingsCaption, flexBasis: '100%' } }, effective + ' · ' + settingLabel(text, SOURCE_LABELS[preview.sources[field]])))
  }
  const gateField = (field: PolicyField, label: string, open: boolean, effectiveText: string, disabled = false): ReactElement => {
    const explicit = ownLeaf(protectedDraft, workspace, field)
    return h('div', { key: field, style: { ...settingsField, padding: '8px 0', borderBottom: 0 } },
      h('span', { style: { fontWeight: 600, flex: '1 1 134px' } }, label),
      h('select', { style: settingsSelect, 'aria-label': label, value: explicit === undefined ? 'inherit' : explicit ? 'on' : 'off', disabled: busy || disabled,
        onChange: selectBoolean(field) },
        h('option', { value: 'inherit' }, inheritLabel), h('option', { value: 'on' }, field === 'workspace.decisionOnly' ? text('仅待你裁决', 'Decisions only') : text('启用', 'Enabled')), h('option', { value: 'off' }, field === 'workspace.decisionOnly' ? text('完整协作', 'Full collaboration') : text('禁用', 'Disabled'))),
      h('small', { style: { ...settingsCaption, flexBasis: '100%' } }, settingsState(effectiveText, open ? 'accent' : 'muted'), ' · ' + settingLabel(text, SOURCE_LABELS[preview.sources[field]])))
  }
  const persistentField = 'skills.persistentUse' as const
  const persistentLabel = text('允许持久化加载', 'Allow persistent loading')
  const useOn = text('开', 'On'), useOff = text('关', 'Off')
  const explicitUse = ownLeaf(draft, workspace, persistentField)
  const useStatus = (policy: EffectivePolicy) => {
    const source = policy.sources[persistentField]
    const origin = text(SOURCE_LABELS[source], { workspace: 'workspace', global: 'global', 'safe-initial': 'initial' }[source])
    const block = policy.persistentUse.reason
    const status = block === 'workspace-unverified' ? text('工作区未核验', 'Unverified workspace')
      : block === 'skills-disabled' ? text('插件已停用', 'Plugin disabled')
      : block === 'persistent-use-disabled' ? text('禁止持久化', 'Persistence disabled')
      : text('策略允许，仍需核权', 'Allowed by policy; authorization required')
    return [policy.persistentUse.requested ? useOn : useOff, origin, status].join(' · ')
  }
  const savedUse = useStatus(committed), previewUse = useStatus(preview)
  const persistentSetting = h('section', { 'data-settings-segment': '' },
    h('h4', null, text('持久化加载', 'Persistent loading')),
    h('label', { style: { ...settingsField, justifyContent: 'space-between' } }, h('strong', null, persistentLabel),
      h('select', { style: settingsSelect, 'aria-label': persistentLabel, disabled: busy || !verified,
        value: explicitUse === undefined ? 'inherit' : explicitUse ? 'on' : 'off',
        onChange: selectBoolean(persistentField) },
        h('option', { value: 'inherit' }, text(inheritLabel, globalScope ? 'Use default' : 'Inherit')),
        h('option', { value: 'on' }, useOn), h('option', { value: 'off' }, useOff))),
    h('p', { style: settingsCaption }, text('已保存策略：', 'Saved policy: '), savedUse,
      savedUse !== previewUse ? text('；保存后：', '; after saving: ') + previewUse : null),
    cleanupStatus ? h('p', { style: settingsCaption }, text(`已保存修订 ${saved.revision}：`, `Saved revision ${saved.revision}: `), cleanupStatus) : null,
    h('p', { style: settingsHint }, text('禁止后停止提供持续正文，原用途失效；普通读取与个人提醒不受此项影响。',
      'Turning this off invalidates uses and withdraws persistent bodies. Ordinary reads and personal reminders are unchanged.')))
  const recoverySelect = (key: keyof EffectivePolicy['recovery'], label: string, options: readonly RecoveryValue[]) => {
    const field = `recovery.${key}` as const
    const labels = recoveryLabels(text)
    return h('label', { key, style: { ...settingsField, justifyContent: 'space-between' } }, label,
      h('select', { style: settingsSelect, 'aria-label': label, disabled: busy || !verified, value: ownLeaf(draft, workspace, field) ?? 'inherit',
        onChange: (event: ChangeEvent<HTMLSelectElement>) => change(field, event.target.value === 'inherit' ? undefined : event.target.value as RecoveryValue) },
        h('option', { value: 'inherit' }, text(inheritLabel, globalScope ? 'Use default' : 'Inherit global')),
        options.map(value => h('option', { key: value, value }, labels[value]))))
  }
  const smart = preview.recovery.mode === 'smart'
  const savedRecovery = recoverySummary(committed, text), nextRecovery = recoverySummary(preview, text)
  const recoverySetting = h('section', { 'data-settings-segment': '', 'aria-label': text('Skill 上下文回收', 'Skill context cleanup') },
    h('h4', null, text('上下文回收', 'Context cleanup')),
    h('p', { style: settingsHint }, text('结束后立即停用，不再自动补回。已发送的文字可能暂留在历史中。撤权和来源失效始终立即处理。',
      'Ended Skills stop applying immediately and are not restored automatically. Sent text may remain in history. Revocation and invalid sources take effect immediately.')),
    h('div', { style: settingsGrid }, recoverySelect('mode', text('回收模式', 'Cleanup mode'), ['smart', 'compression']),
      smart ? recoverySelect('preference', text('回收偏好', 'Cleanup preference'), ['cache', 'balanced', 'space']) : null),
    h('p', { style: settingsCaption }, text('已保存：', 'Saved: '), savedRecovery,
      savedRecovery === nextRecovery ? null : text('；保存后：', '; after saving: ') + nextRecovery),
    h('p', { style: settingsHint }, smart
      ? text('预计节省足够费用才合并清理，可能影响缓存。保缓存要求更高收益，腾空间会更早考虑大块内容。拿不准就等压缩。',
        'Clean up together only when expected savings justify a possible cache miss. Preserving cache requires greater savings; freeing space considers large blocks earlier. When unsure, wait for compaction.')
      : text('等 DSH 成功压缩后再清理。更少干扰缓存，但保留内容会占用窗口，可能更早触发压缩。',
        'Wait for successful DSH compaction. This protects the cache, but retained text takes up space and may trigger compaction sooner.')),
    !preview.persistentUse.allowed ? diagnostic(text('当前不能持久化加载。更改回收设置不会开启它。', 'Persistent loading is unavailable. Changing cleanup settings will not enable it.'))
      : !preview.decisionOnly ? h('small', { style: settingsCaption }, text('在「数据与历史」选择会话，可查看最近一次回收判断。',
        'Select a session under Data & history to see the last cleanup decision.')) : null)
  const stateOf = (p: EffectivePolicy) => settingsState(!verified ? text('工作区未核验', 'Workspace unverified')
    : !p.skillsEnabled ? text('插件已停用', 'Plugin disabled')
    : !p.collaborationEnabled ? text('插件已启用，协作关闭', 'Plugin enabled, collaboration off')
    : p.decisionOnly ? text('已启用待你裁决', 'Decisions only active') : text('已启用完整协作', 'Full collaboration active'),
  p.collaborationEnabled ? 'accent' : 'muted')
  const gatePanel = h('section', { 'aria-label': text('范围与总闸', 'Scope and switches'), 'data-settings-scope': '' },
    h('label', { style: { display: 'flex', flexWrap: 'wrap', gap: '6px 12px', alignItems: 'center', fontWeight: 600 } },
      scopeLabel,
      h('select', { 'aria-label': scopeLabel, value: workspace ?? '', disabled: busy, style: settingsSelect, onChange: (event: ChangeEvent<HTMLSelectElement>) => { choosePreset('custom'); setWorkspace(event.target.value || null); setInspection(null) } },
        ...workspaces.map(row => h('option', { key: row.workspaceId, value: row.workspaceId }, scopeTitle(row) + (row.verified ? '' : text('（未核验）', ' (unverified)')))), h('option', { value: '' }, text('全局默认', 'Global defaults')))),
    ordinary && h('span', { 'aria-label': text('生效状态', 'Effective status'), role: 'status', style: { fontSize: '13px' } },
      text('已保存：', 'Saved: '), stateOf(committed), impact.changes.length > 0 && text(' · 保存后：', ' · After saving: '),
      impact.changes.length > 0 && stateOf(preview)))
  const contextTitle = text('Agent 上下文', 'Agent context')
  const injectT = h('section', { 'aria-label': contextTitle, 'data-settings-segment': '' },
    h('h4', { style: { margin: '0 0 8px', fontSize: '15px' } }, contextTitle),
    globalScope ? h('p', { style: settingsHint }, text('T 占位摘要默认关闭。选择具体工作区后，可单独设置是否自动注入。',
      'T occupancy summaries are off by default. Select a workspace to enable automatic injection.')) :
      h('div', null,
        h(Checkbox, { label: settingLabel(text, POLICY_FIELD_LABELS['windows.injectT']), checked: preview.windows.injectT,
          disabled: busy || !verified, onChange: (checked: boolean) => change('windows.injectT', checked) }),
        h('p', { style: settingsCaption }, currentTitle, ' · ', verified ? text('已保存：', 'Saved: ') + (committed.windows.injectT ? useOn : useOff)
          + policySourceText(committed.sources['windows.injectT'], text) + (preview.windows.injectT !== committed.windows.injectT
            ? text(' · 保存后：', ' · After saving: ') + (preview.windows.injectT ? useOn : useOff) : '') : text('工作区未核验', 'Workspace unverified')),
        h('p', { style: settingsHint }, text('默认关闭。仅在协作生效时向有权 Agent 自动提供摘要，不改变 T 占位、窗口限制、S、面板或主动查询。',
          'Off by default. Only authorized Agents with active collaboration can receive the summary. T occupancy, window limits, S, panels and manual queries are unaffected.')),
        preview.windows.injectT && h('p', { style: { ...settingsHint, color: settingsWarning } },
          text('来源：占位取自交付文档映射，未映射时取自宿主窗口快照；上限来自宿主配置。摘要非权威、非实时，可能滞后。派工前请核对 lead 的最新交付记录和同版检查结果。',
            'Source: delivery document mapping or, without a mapping, the host window snapshot. The host sets the limits. This summary is advisory, not real-time, and may lag. Before dispatch, verify the lead’s latest delivery record and the checks for that revision.'))))
  const featureField = (name: typeof FEATURE_NAMES[number]): ReactElement => booleanField((name + '.enabled') as PolicyField, settingLabel(text, FEATURE_LABELS[name]), policyFeatureText(preview.features[name], text))
  const interactionField = 'pendingDecisions.interactionMode' as const
  const interactionMode = preview.pendingDecisions.interactionMode
  // No public Select export on the supported baseline: use native semantic HTML.
  const interaction = h('label', { style: settingsField }, h('span', { style: { fontWeight: 600, flex: '1 1 170px' } }, text('裁决交互偏好', 'Decision interaction')),
    h('select', { style: settingsSelect, 'aria-label': text('裁决交互偏好', 'Decision interaction'), value: ownLeaf(draft, workspace, interactionField) ?? '__unset__', disabled: busy,
      onChange: (event: ChangeEvent<HTMLSelectElement>) => change(interactionField, event.target.value === '__unset__' ? undefined : event.target.value as 'native-question' | 'async-decision') },
      h('option', { value: '__unset__' }, inheritLabel), h('option', { value: 'native-question' }, text('原生提问优先', 'Prefer native questions')), h('option', { value: 'async-decision' }, text('异步裁决优先', 'Prefer async decisions'))),
    h('small', { style: { flexBasis: '100%', color: settingsSecondary, fontSize: '12px' } }, text('草稿有效值：', 'Draft value: ') + policyImpactText(interactionMode, interactionField, text) + text(' · 来源：', ' · Source: ') + settingLabel(text, SOURCE_LABELS[preview.sources[interactionField]]) + ' · ' + policyFeatureText(preview.features.pendingDecisions, text)))
  const saveLabel = busy ? text('正在保存…', 'Saving…') : saved.extensionEnabled !== draft.extensionEnabled ? draft.extensionEnabled ? text('保存并启用协作管理', 'Save and enable collaboration') : text('保存并关闭协作管理', 'Save and disable collaboration') : text('保存并应用配置', 'Save and apply settings')
  const previewLabel = text('保存前预览', 'Save preview')
  const impactLine = (row: typeof changes[number]) => {
    const field = POLICY_FIELD_LABELS[row.field as keyof typeof POLICY_FIELD_LABELS]
    const label = field?.startsWith('模型工具 · ') ? text('模型工具 · ', 'Model tools · ') + settingLabel(text, field.slice('模型工具 · '.length))
      : field ? settingLabel(text, field) : text('未知配置项', 'Unknown field')
    return label + text('：', ': ') + policyImpactText(row.before, row.field, text) + ' → ' + policyImpactText(row.after, row.field, text)
  }
  const candidate = preset === 'custom' ? null : setPolicyLeaves(draft, workspace, presetLeaves(preset))
  const delta = candidate ? policyDraftImpact({ ...protectedDraft, revision: saved.revision }, protectSkillsTransition(savedIntent, candidate), workspace, verified).changes : []
  const presets = h('section', { 'data-settings-segment': '' },
    h('h4', null, text('普通策略预设', 'Ordinary policy presets')),
    h('p', { style: settingsHint }, text('预设不改工作流绑定、插件和全局总闸。工具选择不是授权，不会确认交付、接管或推荐。自定义保留当前草稿。',
      'Presets keep workflow bindings, plugin and global switches. Tools do not grant delivery, takeover or recommendation rights. Custom keeps your draft.')),
    h('div', { style: settingsActions }, (Object.keys(presetLabels) as Preset[]).map(key =>
      h('button', { type: 'button', key, 'data-settings-preset': key, 'aria-pressed': preset === key, disabled: busy || !verified,
        onClick: () => choosePreset(key) }, text(presetLabels[key][0], presetLabels[key][1])))),
    candidate && h('div', { 'data-settings-diff': '', 'aria-label': text('预设差异', 'Preset changes'), 'aria-live': 'polite' },
      h('p', null, h('strong', null, text('相对当前草稿 · ', 'Compared with draft · ')), globalScope ? text('影响继承这些默认值的工作区', 'Affects workspaces inheriting these defaults') : currentTitle),
      preset === 'full' ? diagnostic(text('开放完整工具选择。窗口仍需在协作与资源中设置 T/S 上限。', 'Selects all tools. Set T/S limits under Collaboration & resources to use windows.')) : null,
      delta.length ? h('ul', { style: { ...settingsHint, paddingInlineStart: 20 } }, delta.map(row => h('li', { key: row.field }, impactLine(row))))
        : diagnostic(text('与当前草稿一致。', 'Matches current draft.')),
      h('button', { type: 'button', 'data-settings-apply': '', disabled: busy || !verified || !delta.length || !preview.skillsEnabled || skillsReopening,
        onClick: () => { setDraft(candidate); setMessage(null); choosePreset('custom') } }, text('确认加入草稿', 'Apply to draft'))),
    !globalScope && h('div', { style: { ...settingsActions, alignItems: 'center' } },
      h(Button, { type: 'button', size: 'sm', disabled: busy || !verified || !Object.hasOwn(draft.workspaceOverrides, workspace),
        onClick: () => update((Object.keys(preview.sources) as PolicyField[]).map(field => [field, undefined])) },
        text('恢复本工作区全部普通策略继承', 'Inherit all ordinary workspace settings')),
      ownLeaf(draft, workspace, 'windows.injectT') !== undefined && h('small', { style: settingsCaption },
        text('同时将此工作区的 T 摘要恢复为关闭。', 'This also resets T summaries to off for this workspace.'))))
  const featureCount = FEATURE_NAMES.filter(name => preview.features[name].requested).length
  const displayCount = DISPLAY_NAMES.filter(name => preview.display[name]).length
  const fields = Object.keys(preview.sources) as PolicyField[]
  const scopes = new Set([null, ...Object.keys(savedIntent.workspaceOverrides), ...Object.keys(protectedDraft.workspaceOverrides)])
  const changedScopes = Array.from(scopes, id => ({ id, count: fields.filter(field =>
    ownLeaf(savedIntent, id, field) !== ownLeaf(protectedDraft, id, field)).length })).filter(row => row.count)
  const otherScopes = changedScopes.filter(row => row.id !== workspace)
  const total = changedScopes.reduce((n, row) => n + row.count, Number(saved.extensionEnabled !== draft.extensionEnabled))
  const dirty = total > 0
  if (!scopeReady) return layout(h('section', { 'aria-label': text('工作区协作管理', 'Workspace collaboration'), style: settingsGroup },
      navigation === 'failed' ? diagnostic(text('无法读取工作区列表。请重试，或明确选择只编辑全局默认。', 'Cannot read workspaces. Retry or explicitly choose global defaults only.')) : diagnostic(text('正在读取工作区和配置…', 'Reading workspaces and settings…')),
      h('div', { style: settingsActions }, h(Button, { type: 'button', onClick: () => setReload(value => value + 1) }, text('重新读取协作配置', 'Reload settings')),
        navigation === 'failed' ? h(Button, { type: 'button', onClick: () => setNavigation('global-only') }, text('只编辑全局默认', 'Edit global defaults only')) : null)), {})
  const paused = diagnostic(text('仅待你裁决模式下暂停。请在协作与资源切回完整协作。', 'Paused in decisions-only mode. Switch to full collaboration under Collaboration & resources.'))
  const features = () => h('section', { 'aria-label': text('功能与上限', 'Features & limits'), style: settingsStack },
    injectT,
    h('div', { style: { ...settingsGrid, paddingBottom: '16px' } },
      h('fieldset', { disabled: busy, style: settingsGroup }, h('legend', { style: settingsLegend }, text('协作功能', 'Collaboration features')),
        h('p', { style: settingsHint }, text(`已选 ${featureCount} / ${FEATURE_NAMES.length} 项功能。不会自动勾选对应的模型工具。`, `Selected ${featureCount} / ${FEATURE_NAMES.length} features. Model tools are configured separately.`)),
        FEATURE_NAMES.map(featureField)),
      h('fieldset', { disabled: busy, style: settingsGroup }, h('legend', { style: settingsLegend }, text('参考上限', 'Reference limits')),
        h('p', { style: settingsHint }, text('留空继承。调整上限不会中止正在运行的子代理。', 'Leave blank to inherit. Changing limits will not terminate running agents.')),
        (['ticketWindowSize', 'runningSubagentLimit'] as const).map(name => { const field = ('windows.' + name) as PolicyField; return h('label', { key: name, style: settingsField },
          h('span', { style: { flex: '1 1 200px', fontWeight: 550, color: settingsAccent } }, settingLabel(text, CAPACITY_LABELS[name])), h(Input, { 'aria-label': settingLabel(text, CAPACITY_LABELS[name]), type: 'number', min: 1, step: 1, style: { width: '100px', maxWidth: '100%' }, value: String(ownLeaf(draft, workspace, field) ?? ''),
            onChange: (event: ChangeEvent<HTMLInputElement>) => change(field, event.target.value === '' ? undefined : Number(event.target.value)) }),
          h('small', { style: { flexBasis: '100%', color: settingsSecondary, fontSize: '12px' } }, text('草稿有效值：', 'Draft value: ') + (preview.windows[name] ?? text('未配置', 'Not set')) + text(' · 来源：', ' · Source: ') + settingLabel(text, SOURCE_LABELS[preview.sources[field]]))) }))))
  return layout(gatePanel, {
    overview: h('div', { style: settingsStack },
      h('section', { 'data-settings-segment': '' },
        h('h4', null, text('插件与协作开关', 'Plugin and collaboration switches')),
        gateField('skills.enabled', scopeWord + text('插件总开关', 'plugin switch'), preview.skillsEnabled, preview.skillsEnabled ? text('启用', 'Enabled') : text('禁用', 'Disabled')),
        h('div', { style: { minWidth: 0, padding: '8px 0' } },
          h(Checkbox, { label: text('协作管理总闸（全局）', 'Global collaboration switch'), checked: draft.extensionEnabled, disabled: busy, onChange: (checked: boolean) => { setDraft({ ...draft, extensionEnabled: checked }); setMessage(null) } }),
          h('p', { style: { ...settingsCaption, margin: '6px 0 0' } }, text('影响所有工作区，不影响插件总开关。只关闭 Skills，请在工作区绑定中选择关闭，不影响协作。', 'Affects all workspaces, not the plugin switch. To stop only Skills, turn off the workflow binding.'))),
        gateField('workspace.enabled', scopeWord + text('协作管理', 'collaboration'), preview.collaborationEnabled, preview.collaborationEnabled ? text('已生效', 'Active') : preview.workspaceEnabled ? text('已启用，暂未生效', 'Enabled, currently inactive') : text('未生效', 'Inactive'), !preview.skillsEnabled || skillsReopening),
        h('div', { style: { ...settingsHint, borderTop: settingsBorder, paddingTop: '10px', margin: 0 } },
          preview.decisionOnly ? text('仅待你裁决：协作开启后，仅向主会话提供裁决工具。其他协作功能暂停，原配置保留。', 'With collaboration on, only the main session gets decision tools. Other collaboration features pause without losing settings.') : text('完整协作可分别选择模型工具、功能与显示位置。如只需处理裁决，可切换为「仅待你裁决」。', 'Choose tools, features and display independently, or choose Decisions only in Collaboration & resources.'),
          skillsReopening ? diagnostic(text('请先保存以重新开启插件；之后可单独开启协作管理。', 'Save to reopen the plugin first, then enable collaboration separately.')) : !preview.skillsEnabled ? diagnostic(text('插件已停用，Skills 和协作均不会生效。', 'Plugin off. Enable it first to use Skills and collaboration.')) : !verified ? diagnostic(text('工作区未核验；协作不会生效。', 'Unverified workspace. Verify it before enabling collaboration.')) : !draft.extensionEnabled ? diagnostic(text('全局总闸已关闭。可先配置，开启总闸和工作区协作后才生效。', 'Global switch off. Settings take effect only after enabling both global and workspace collaboration.')) : null)),
      presets),
    skills: h('div', { style: settingsStack }, persistentSetting, recoverySetting),
    collaboration: h('div', { style: settingsStack },
      gateField('workspace.decisionOnly', text('协作管理模式', 'Collaboration mode'), preview.decisionOnly, preview.decisionOnly ? text('仅待你裁决', 'Decisions only') : text('完整协作', 'Full collaboration')),
      preview.decisionOnly ? paused : sections('collaboration', [
        ['features', text('功能与上限', 'Features & limits'), features()],
        ['tools', text('模型工具', 'Model tools'), h(ModelToolsSettings, { text, preview, draft, workspace, busy, update })],
      ])),
    decisions: h('section', { style: settingsGroup }, interaction,
            h('p', { style: settingsHint }, text('原生提问优先等待回复。异步裁决可在右栏或会话中答复，不需要等待该答复的工作可继续。', 'Native questions wait for a reply. Answer async decisions in chat or the sidebar while independent work continues.'))),
    display: h('section', { 'aria-label': text('界面显示', 'Display') },
      h('fieldset', { disabled: busy, style: { ...settingsGroup, border: 0, padding: '0 0 12px' } },
        h('legend', { style: settingsLegend }, text('界面显示位置', 'Interface placements')),
        h('p', { style: settingsHint }, text(`已选 ${displayCount} / ${DISPLAY_NAMES.length} 个位置。隐藏入口不关闭功能，不删除已有记录。`,
          `${displayCount} / ${DISPLAY_NAMES.length} placements selected. Hiding a view keeps features and records intact.`)),
        h('div', { style: { ...settingsGrid, gap: '0 24px' } }, DISPLAY_NAMES.map(name => booleanField(('display.' + name) as PolicyField, settingLabel(text, DISPLAY_LABELS[name]), preview.display[name] ? text('显示', 'Shown') : text('隐藏', 'Hidden'))))),
    ),
    delivery: h('div', { style: settingsStack },
      sections('delivery', [
        ['policy', text('交付策略', 'Delivery policy'), delivery ? h(DeliveryPolicySettings, delivery) : unavailable],
        ['grants', text('会话授权', 'Session grants'), deliverySettings ?? unavailable],
        ['supervision', hideSupervision ? null : text('交付监督', 'Delivery supervision'),
          h(SupervisionSettingsPanel, { text, remote: props.remote, workspace, hidden: hideSupervision, workspaceTitle: id => {
            const row = workspaces.find(item => item.workspaceId === id && item.verified)
            return row ? scopeTitle(row) : id
          } })],
      ]), hideSupervision ? paused : null),
    history: preview.decisionOnly ? paused :
      h('section', { 'aria-label': text('会话状态查看', 'Session status'), style: settingsStack },
      h('label', { style: settingsField }, text('选择会话', 'Session'), h('select', { 'aria-label': text('选择查看会话', 'Session to inspect'), value: selectedInspection ?? '', style: settingsSelect, onChange: (event: ChangeEvent<HTMLSelectElement>) => setInspection(event.target.value || null) },
        h('option', { value: '' }, text('选择会话查看', 'Select a session')), ...sessionChoices.ids.map(id => h('option', { key: id, value: id }, id)))),
      sessionChoices.unknown ? diagnostic(text('会话列表暂不完整。', 'Session list incomplete. Reload settings.')) : sessionChoices.ids.length === 0 ? h('p', null, text('当前范围未列出会话。', 'No sessions listed for this scope.')) : null,
      selectedInspection === null ? null : h(SettingsInspection, { workflowLocale: props.workflowLocale, key: selectedInspection, sessionId: selectedInspection, observer: props.observe(selectedInspection), remote: props.remote }),
      selectedInspection === null ? h(SupervisionHistory, { t: text, remote: props.remote, sessionId: null }) : null),
    advanced: h('div', { style: settingsStack }, unsupportedSeatsDetails(text),
      preview.decisionOnly ? paused : h('section', { 'data-settings-segment': '' },
        h('h4', null, text('普通策略', 'Ordinary policy'), ' · ', currentTitle),
        h('p', { style: settingsHint }, text('已保存修订 ', 'Saved revision '), saved.revision, ' · ', stateOf(committed)),
        h('details', null, settingsSummary(text('策略与变更原文', 'Policy and change data'), text('当前范围的草稿', 'Draft for this scope')), pretty(preview), pretty(impact)))),
  },
      h('section', { 'aria-label': previewLabel, style: { ...settingsGroup, borderLeft: '3px solid ' + (dirty ? settingsWarning : settingsAccent) } },
        h('div', { style: { display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', gap: '6px' } },
          h('h4', { style: { margin: 0, fontSize: '15px' } }, previewLabel),
          h('span', { style: settingsCaption, 'aria-live': 'polite' }, text('修订 ', 'Revision ') + saved.revision + ' · ', text(`共 ${total} 项 · `, `${total} edits · `), settingsState(dirty ? text('有未保存更改', 'Unsaved changes') : text('与已保存配置一致', 'Matches saved settings'), dirty ? 'warning' : 'muted'))),
        h('p', { style: { ...settingsHint, margin: '4px 0' } }, text('普通策略：切换范围保留草稿，保存会提交全部策略更改。退出将丢弃未保存项。',
          'Ordinary policy: drafts survive scope changes. Save commits all policy edits. Unsaved edits are lost on exit.')),
        changes.length === 0 ? null : h('details', null, settingsSummary(text('本范围的变更', 'Changes in this scope'), currentTitle + ' · ' + text(changes.length + ' 项', String(changes.length))),
          h('ul', { style: { ...settingsHint, margin: 0, paddingLeft: '20px' } }, changes.map(row => h('li', { key: row.field }, impactLine(row))))),
        otherScopes.length > 0 && h('div', { style: { ...settingsHint, marginBlock: '8px' } },
          text('另有 ', 'Also saving edits in ') + otherScopes.length + text(' 个范围的更改将一并保存，可切换范围检查。', ' other scopes. Switch scope to review.'),
          h('ul', { 'aria-label': text('同时保存的范围', 'Other scopes being saved'), style: { margin: '4px 0 0', paddingInlineStart: '20px' } },
            otherScopes.map(({ id, count }) => {
              const target = workspaces.find(item => item.verified && item.workspaceId === id)
              const label = id === null ? text('全局默认', 'Global defaults') : target ? scopeTitle(target) : text('未核验范围', 'Unverified scope')
              return h('li', { key: JSON.stringify(id) }, h('bdi', null, label), ' · ', text(`${count} 项`, `${count} edits`))
            }))),
        hiddenChanges ? diagnostic(text('还有隐藏的完整协作设置将一并保存，可切回「完整协作」检查。', 'Hidden full collaboration edits will also be saved. Switch back to review.')) : null,
        h('div', { style: settingsActions }, h(Button, { type: 'button', variant: 'primary', disabled: busy || !dirty, onClick: () => { void save() } }, saveLabel),
          h(Button, { type: 'button', disabled: busy || !dirty, onClick: () => { setDraft(savedIntent); choosePreset('custom'); setMessage(null) } }, text('放弃未保存更改', 'Discard unsaved changes')),
          h(Button, { type: 'button', disabled: busy, onClick: () => setReload(value => value + 1) }, text('重新读取协作配置（丢弃草稿）', 'Reload settings (discard draft)'))),
        message === null ? null : diagnostic(typeof message === 'string' ? message
          : message.receipt + (cleanupStatus ? text('', ' ') + cleanupStatus : ''))), total)
}

type SourceState = 'preparing' | 'running' | 'ok' | 'error' | 'stopped'
export interface SourceView {
  readonly state: SourceState
  readonly summary: string
  readonly color: string | null
  readonly expandable: boolean
}
interface SourcePayload { readonly kind: 'json' | 'text'; readonly text: string; readonly note: string | null }

const SOURCE_ERROR_COLOR = 'var(--dsw-alias-state-error-primary, #dc2626)'
const SOURCE_STOPPED_COLOR = 'var(--dsw-alias-state-warn-label, #b45309)'
const SOURCE_CAPTION_COLOR = 'var(--dsw-alias-label-caption, #6b7280)'
const SOURCE_SECONDARY_COLOR = 'var(--dsw-alias-label-secondary, #4b5563)'
/** Expanded bodies and payloads are user-opened; parse/format only then, with a cap for pathological results. */
const SOURCE_MAX_INLINE = 200_000
const SOURCE_SUMMARY_STYLE = { display: 'inline-flex', alignItems: 'center', minWidth: 0, maxWidth: '100%' } as const
const SOURCE_SUMMARY_TEXT_STYLE = { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 'var(--dsh-content-font-size-secondary, 13px)', lineHeight: 'calc(24px + var(--dsh-content-font-delta, 0px))' } as const
const SOURCE_SECTION_STYLE = { display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 } as const
const SOURCE_SECTION_LABEL_STYLE = { color: SOURCE_CAPTION_COLOR, fontSize: '11px', lineHeight: '16px', margin: '0 0 0 4px' } as const
const SOURCE_CAPTION_STYLE = { margin: '0 0 0 4px', color: SOURCE_CAPTION_COLOR, fontSize: '12px', lineHeight: '18px' } as const
const SOURCE_PRE_STYLE = { margin: '0 0 0 4px', maxHeight: '200px', overflow: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', wordBreak: 'break-word', borderRadius: '8px', border: '.5px solid var(--dsw-alias-border-l1, rgba(127,127,127,.25))', background: 'var(--dsw-alias-markdown-code-block, rgba(127,127,127,.08))', color: SOURCE_SECONDARY_COLOR, font: 'var(--dsw-font-markdown-code-block-small, 12px/1.5 ui-monospace, monospace)', padding: '8px 10px' } as const
const SOURCE_BODY_STYLE = { display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '360px', overflowY: 'auto', overflowX: 'hidden', minWidth: 0, marginTop: '2px', paddingRight: '2px' } as const
const SOURCE_NOTE_STYLE = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', minWidth: 0 } as const
const SOURCE_NOTE_TEXT_STYLE = { minWidth: 0, color: SOURCE_CAPTION_COLOR, fontSize: '12px', lineHeight: '18px', overflowWrap: 'anywhere' } as const

function sourceTruncatedLabel(total: number): string { return '内容过长（' + String(total) + ' 字符），已截断显示' }
function isSourceRecord(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === 'object' && !Array.isArray(value) }
function sourceTextField(value: unknown): string | null { return typeof value === 'string' && value.trim() !== '' ? value.trim() : null }
function sourceFirstLine(value: string): string { const newline = value.search(/\r?\n/u); return newline === -1 ? value : value.slice(0, newline) }
function sourceTruncate(value: string, max: number): string { return value.length <= max ? value : value.slice(0, Math.max(1, max - 1)) + '…' }
function sourceParse(text: string): unknown | undefined {
  if (text === '' || text.length > SOURCE_MAX_INLINE) return undefined
  try { return JSON.parse(text) as unknown } catch { return undefined }
}
function sourceRequest(argsRaw: string | null): Record<string, unknown> | null {
  if (argsRaw === null) return null
  const parsed = sourceParse(argsRaw)
  if (!isSourceRecord(parsed)) return null
  return isSourceRecord(parsed.request) ? parsed.request : parsed
}
function sourceCommand(request: Record<string, unknown> | null): Record<string, unknown> | null {
  return request !== null && isSourceRecord(request.command) ? request.command : null
}
function sourceArgsRaw(props: ToolCallViewProps): string | null {
  if (props.phase === 'preparing') return null
  if (props.phase === 'start') return props.block.argsRaw
  return props.block.call?.argsRaw ?? null
}
function sourceState(props: ToolCallViewProps): SourceState {
  if (props.phase === 'preparing') return 'preparing'
  if (props.phase === 'start') return 'running'
  if (props.block.error?.code === 'interrupted') return 'stopped'
  return props.block.isError ? 'error' : 'ok'
}
/** Compact English summary from wire action/target values; no translated title map. */
export function sourceAction(toolName: string, request: Record<string, unknown> | null): string {
  const command = sourceCommand(request)
  const commandAction = command === null ? null : sourceTextField(command.action)
  if (commandAction !== null) return commandAction
  const action = request === null ? null : sourceTextField(request.action)
  if (action !== null) return action
  if (toolName === 'workflows_assign') return 'assign'
  if (toolName === 'workflows_delegate') return 'delegate'
  return toolName.replace(/^workflows_/u, '') || 'instrument'
}
export function sourceTarget(request: Record<string, unknown> | null): string {
  if (request === null) return ''
  const command = sourceCommand(request)
  const pick = (key: string): unknown => command !== null && command[key] !== undefined ? command[key] : request[key]
  const parts: string[] = []
  const add = (value: string | null): void => { if (value !== null && value !== '' && !parts.includes(value)) parts.push(value) }
  add(sourceTextField(request.sessionId))
  const workflow = sourceTextField(pick('workflowId'))
  const item = sourceTextField(pick('localTicketId')) ?? sourceTextField(pick('decisionId'))
  if (workflow !== null && item !== null) add(workflow + '/' + item)
  else { add(workflow); add(item) }
  add(sourceTextField(request.resourceId))
  add(sourceTextField(pick('bindingId')))
  add(sourceTextField(pick('observationId')))
  add(sourceTextField(pick('state')))
  add(sourceTextField(request.domain))
  const query = isSourceRecord(request.query) ? request.query : null
  add(sourceTextField(query?.kind))
  add(sourceTextField(request.kind))
  add(sourceTextField(request.recordId))
  const historyIds = Array.isArray(request.historyIds) ? request.historyIds.filter(value => typeof value === 'string') : []
  if (historyIds.length > 0) add(String(historyIds.length) + ' history item(s)')
  const ticketIds = Array.isArray(request.ticketIds) ? request.ticketIds.filter(value => typeof value === 'string') : []
  if (ticketIds.length > 0) add(String(ticketIds.length) + ' ticket(s)')
  const description = sourceTextField(request.description)
  if (description !== null) add(sourceFirstLine(description))
  add(sourceTextField(request.provider))
  const expectedRevision = pick('expectedRevision')
  if (typeof expectedRevision === 'number' && Number.isSafeInteger(expectedRevision)) add('rev ' + String(expectedRevision))
  const generation = pick('generation')
  if (typeof generation === 'number' && Number.isSafeInteger(generation)) add('gen ' + String(generation))
  if (typeof request.included === 'boolean') add(request.included ? 'include' : 'exclude')
  return sourceTruncate(parts.join(' · '), 180)
}
export function sourceView(props: ToolCallViewProps): SourceView {
  const state = sourceState(props)
  if (state === 'preparing') return { state, summary: '', color: null, expandable: false }
  const request = sourceRequest(sourceArgsRaw(props))
  const parts = [sourceAction(props.toolName, request), sourceTarget(request)].filter(part => part !== '')
  if (state === 'running') parts.push('running')
  if (state === 'stopped') parts.push('interrupted')
  if (state === 'error') {
    const error = props.phase === 'result' ? props.block.error : undefined
    const reason = error === undefined ? null : sourceTextField(error.reason) ?? sourceTextField(error.code)
    parts.push(reason === null ? 'failed' : 'failed: ' + sourceFirstLine(reason))
  }
  return { state, summary: sourceTruncate(parts.join(' · '), 180), color: state === 'error' ? SOURCE_ERROR_COLOR : state === 'stopped' ? SOURCE_STOPPED_COLOR : null, expandable: true }
}
function sourceSummaryElement(view: SourceView): ReactElement | null {
  if (view.summary === '') return null
  return h('span', { style: SOURCE_SUMMARY_STYLE },
    h('span', { 'aria-hidden': true, style: { flex: 'none', width: 2, height: 2, borderRadius: 1, background: SOURCE_CAPTION_COLOR, opacity: 0.55, margin: '0 8px' } }),
    h('span', { title: view.summary, style: { ...SOURCE_SUMMARY_TEXT_STYLE, color: view.color ?? 'inherit' } }, view.summary))
}
function decodeSourcePayload(text: string, fallbackNote: string | null = null): SourcePayload {
  if (text === '') return { kind: 'text', text: '', note: fallbackNote }
  if (text.length > SOURCE_MAX_INLINE) return { kind: 'text', text, note: '内容较长，按原文显示' }
  const parsed = sourceParse(text)
  if (parsed === undefined) return { kind: 'text', text, note: fallbackNote }
  if (typeof parsed === 'string') return { kind: 'text', text: parsed, note: fallbackNote }
  try {
    const pretty = JSON.stringify(parsed, null, 2)
    return { kind: 'json', text: pretty ?? text, note: fallbackNote }
  } catch { return { kind: 'text', text, note: fallbackNote } }
}
function sourceInput(props: ToolCallViewProps): SourcePayload | null {
  const argsRaw = sourceArgsRaw(props)
  if (argsRaw === null) return null
  return decodeSourcePayload(argsRaw, props.phase === 'start' ? '参数可能仍在准备中，按原文显示' : null)
}
function sourceOutput(props: ToolCallViewProps): SourcePayload | null {
  if (props.phase !== 'result') return null
  const content = props.block.content
  if (content.length === 0) return null
  const texts: string[] = []
  const other: string[] = []
  for (const block of content) {
    if (block.type === 'text') texts.push(block.text)
    else other.push(block.type)
  }
  const otherNote = other.length === 0 ? null : '另含非文本内容：' + other.join(', ')
  if (texts.length === 0) return { kind: 'text', text: '[non-text content: ' + other.join(', ') + ']', note: null }
  if (texts.length === 1) return decodeSourcePayload(texts[0]!, otherNote)
  const payloads = texts.map(text => decodeSourcePayload(text))
  if (payloads.every(payload => payload.kind === 'json')) return { kind: 'json', text: payloads.map(payload => payload.text).join('\n\n'), note: otherNote }
  return { kind: 'text', text: texts.join('\n\n'), note: otherNote }
}
function sourceErrorText(props: ToolCallViewProps): string | null {
  if (props.phase !== 'result' || !props.block.isError) return null
  const error = props.block.error
  if (error === undefined) return '错误详情不可用（请查看原始记录）'
  const text = [error.name, error.code, error.reason].filter((value): value is string => typeof value === 'string' && value.trim() !== '').join(' · ')
  return text === '' ? '错误详情不可用（请查看原始记录）' : text
}
function sourcePayloadElement(payload: SourcePayload): ReactElement {
  const content = payload.kind === 'json'
    ? h(CodeBlock, { code: payload.text, lang: 'json', showHeader: true, copyLabel: '复制', copiedLabel: '已复制' })
    : payload.text === '' ? h('span', { style: SOURCE_CAPTION_STYLE }, '空文本') : h('pre', { style: SOURCE_PRE_STYLE }, payload.text)
  return h('div', { style: { minWidth: 0 } }, content, payload.note === null ? null : h('p', { style: SOURCE_CAPTION_STYLE }, payload.note))
}
function sourceBody(props: ToolCallViewProps, openDetails: () => void, annotate: boolean, canOpenDetails: boolean): ReactElement {
  const children: ReactElement[] = []
  const input = sourceInput(props)
  if (input === null) children.push(h('p', { key: 'input-unknown', style: SOURCE_CAPTION_STYLE }, '输入未知（调用头不在当前窗口）'))
  else if (input.kind === 'text' && input.text === '') children.push(h('p', { key: 'input-empty', style: SOURCE_CAPTION_STYLE }, '输入为空'))
  else children.push(h('div', { key: 'input', style: SOURCE_SECTION_STYLE }, h('div', { style: SOURCE_SECTION_LABEL_STYLE }, '输入'), sourcePayloadElement(input)))
  if (props.phase === 'result') {
    const output = sourceOutput(props)
    children.push(h('div', { key: 'output', style: SOURCE_SECTION_STYLE }, h('div', { style: SOURCE_SECTION_LABEL_STYLE }, '输出'), output === null ? h('p', { style: SOURCE_CAPTION_STYLE }, '无输出') : sourcePayloadElement(output)))
  } else children.push(h('p', { key: 'running-output', style: SOURCE_CAPTION_STYLE }, '运行中，尚无输出'))
  const error = sourceErrorText(props)
  if (error !== null) children.push(h('div', { key: 'error', style: SOURCE_SECTION_STYLE }, h('div', { style: SOURCE_SECTION_LABEL_STYLE }, '错误'), h('pre', { style: { ...SOURCE_PRE_STYLE, color: SOURCE_ERROR_COLOR } }, error)))
  if (annotate) children.push(h('div', { key: 'source-note', style: SOURCE_NOTE_STYLE },
    h('span', { style: SOURCE_NOTE_TEXT_STYLE }, '来源记录 · call ' + props.callId + ' · 历史快照；当前事实以实例账本为准。'),
    canOpenDetails ? h(Button, { size: 'sm', variant: 'ghost', onClick: openDetails }, '打开当前实例') : null))
  children.push(h(JsonBlock, { key: 'raw', label: '原始记录（JSON）', payload: sourceRecord(props), defaultOpen: false, truncatedLabel: sourceTruncatedLabel }))
  return h('div', { style: SOURCE_BODY_STYLE }, ...children)
}

/** Read only public call material; never serialize the lazy argument reader's internals. */
export function sourceRecord(props: ToolCallViewProps): unknown {
  if (props.phase === 'preparing') return { phase: props.phase, callId: props.callId, name: props.toolName, time: props.block.time, note: 'Arguments are still preparing and may be incomplete.' }
  if (props.phase === 'start') return { phase: props.phase, callId: props.callId, name: props.toolName, time: props.block.time, argsRaw: props.block.argsRaw }
  return { phase: props.phase, callId: props.callId, name: props.toolName, time: props.block.time, seq: props.block.seq, argsRaw: props.block.call?.argsRaw ?? null, content: props.block.content, isError: props.block.isError, error: props.block.error ?? null, meta: props.block.meta ?? null }
}
/** Only our own wire Tool names may claim a toolview; never another plugin's key. */
export function SourceCard(props: ToolCallViewProps & SummaryFace): ReactElement {
  const observation = useSummaryObservation(props.summary)
  const disclosure = props.useDisclosure()
  const view = useMemo(() => sourceView(props), [props.phase, props.block, props.toolName])
  const annotate = observation.status === 'ready' && observation.value.policy.collaborationEnabled === true && observation.value.policy.display.timeline
    && (!observation.value.policy.decisionOnly || props.toolName === 'workflows_decision')
  const canOpenDetails = annotate && observation.status === 'ready' && observation.value.policy.display.rightPanel
  const open = disclosure.expanded && view.expandable
  const body = useMemo(() => open ? sourceBody(props, props.openDetails, annotate, canOpenDetails) : null,
    [open, annotate, canOpenDetails, props.phase, props.block, props.callId, props.toolName, props.openDetails])
  return h('section', { 'aria-label': '协作工具记录', 'data-tool': props.toolName, 'data-state': view.state,
    style: { boxSizing: 'border-box', width: '100%', maxWidth: '100%', minWidth: 0, textAlign: 'left' } },
  h(DisclosureRow, {
    icon: h(IconSparkleRegular, { size: 14 }),
    title: props.toolName || 'instrument',
    running: view.state === 'preparing' || view.state === 'running',
    open,
    expandable: view.expandable,
    expandOnRowClick: true,
    keepContentWhenOpen: true,
    onToggle: disclosure.toggle,
    collapsedContent: sourceSummaryElement(view),
  }, body))
}

export const inject = ['slots', 'remote', 'sidebarRight', 'sidebarRightTabs']
/** Browser plugin activation, governed by Host Loader/package manifest, not DOM insertion. */
export async function apply(ctx: Context): Promise<void> {
  await ctx.remote.$mount(REMOTE_CONTRIBUTION)
  // Both namespace contributions belong to the bootstrap. Mounting the optional one
  // inside a Controls-dependent child would make serialized namespace cleanup wait
  // on that child while the child waits for the next cleanup in the same queue.
  const recommendationPolicy = installRecommendationPolicy(ctx)
  // $mount creates the namespace. Requiring it on the bootstrap itself would
  // prevent apply from running; all consumers instead belong to this child scope.
  await ctx.inject(['remote:workflowsControls'], (ctx) => {
    const remote = (ctx.remote as typeof ctx.remote & { readonly workflowsControls: ControlsRemote }).workflowsControls
    const summaries = new SummaryScheduler((request, signal) => remote.readSummaries(request, signal))
    const observers = new SessionObserverCache((id, signal) => remote.readSession(id, signal), undefined, undefined, undefined, id => summaries.snapshot(id),
      typeof remote.readObservedSession === 'function' ? (request, signal) => remote.readObservedSession(request, signal) : undefined)
    const notificationReading = createNotificationReading()
    const observe = (sessionId: string): SessionObservation => observers.observe(sessionId)
    const navigation = createSubagentNavigationSource(observe)
    // Optional capability scope: missing/revoked sessions must never disable base reading.
    void ctx.inject(['sessions'], scoped => {
      scoped.effect(() => navigation.publish(scoped), 'collaboration: native subagent navigation')
    })
    const observeSummary = (sessionId: string): SummaryObserver => summaries.observe(sessionId)
    const readProgress: SummaryFace['readProgress'] = typeof remote.readInputProgress === 'function' ? (id, signal) => remote.readInputProgress!(id, signal) : undefined
    const visibility = new PolicyObserver(() => remote.readPolicy())
    ctx.effect(() => { void visibility.refresh(); return () => visibility.dispose() }, 'collaboration: committed policy visibility')
    const refreshAll = (): void => { void visibility.refresh(); summaries.refresh(undefined, true); observers.refreshAll(true) }
    ctx.effect(() => () => { summaries.dispose(); observers.dispose() }, 'collaboration: observations')
    const face = (sessionId: string): SummaryFace => ({ recommendationPolicy, subagentNavigation: navigation.source, ...(readProgress === undefined ? {} : { readProgress }), summary: observeSummary(sessionId), observe: () => observe(sessionId), openDetails: () => {
      if (ctx.sidebarRight.mounted.getSnapshot() !== sessionId) return
      const snapshot = observeSummary(sessionId).getSnapshot()
      if (snapshot.status !== 'ready' || snapshot.value.sessionId !== sessionId || snapshot.value.policy.collaborationEnabled !== true || !snapshot.value.policy.display.rightPanel) return
      ctx.sidebarRight.openTab(TAB_KIND, { preferNewPane: true })
    } })
    const workflowLocale: WorkflowLocale | undefined = ctx.get?.('locale', false)
    const definition: SidebarRightTabDefinition = { id: TAB_ID, kind: TAB_KIND, keepMounted: false,
      title: () => workflowLocale?.resolveText({ zh: '协作', en: 'Collaboration' }) ?? '协作' }
    ctx.effect(() => ctx.sidebarRightTabs.register(definition), 'collaboration: tab type')
    const deliveryGeneration = ctx.get?.('connection', false)?.generation
    const workflowTitles = () => {
      try { return ctx.get?.('sessions', false)?.list.getSnapshot().byId } catch { return undefined }
    }
    ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({ name: 'plugins.bundle.config', key: PACKAGE_NAME,
      inject: () => ({ remote, refreshAll, observe, recommendationPolicy, deliveryGeneration, workflowLocale, workflowTitles }) }, SettingsPage))
    ctx.slots.inject('plugins.row.config', () => ctx.slots.register({ name: 'plugins.row.config', key: ROW_KEY,
      inject: () => ({ remote, refreshAll, observe, recommendationPolicy, deliveryGeneration, workflowLocale, workflowTitles }) }, SettingsPage))
    ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({ name: 'conversation.session.header.utilities',
      id: TAB_ID + ':header', order: 100, inject: sessionId => ({ ...face(sessionId), workflowLocale }) }, HeaderEntry))
    ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({ name: 'conversation.session.header.utilities',
      id: TAB_ID + ':notifications', order: 110, inject: (sessionId) => ({ summary: observeSummary(sessionId), observer: observe(sessionId), reading: notificationReading }) }, DecisionNotificationSeat))
    ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({ name: 'conversation.input.dock',
      id: TAB_ID + ':notification-reader', order: 110, inject: (sessionId) => ({ summary: observeSummary(sessionId), observer: observe(sessionId), reading: notificationReading, workflowLocale }) }, DecisionNotificationReader))
    ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({ name: 'conversation.input.dock',
      id: TAB_ID + ':input', order: 100, inject: (sessionId) => ({ ...face(sessionId), workflowLocale, deliveryGeneration,
        openDocument: (workspaceId: string, source: string) => openDeliveryDocument(ctx, sessionId, workspaceId, source),
        ...(typeof remote.authoringSession === 'function' ? { authoringRemote: remote } : {}) }) }, InputSummary))
    ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({ name: 'sidebar.right.pane.tab', key: TAB_ID,
      inject: (sessionId) => ({ summary: observeSummary(sessionId), observer: observe(sessionId), openDetails: face(sessionId).openDetails, remote, recommendationPolicy, deliveryGeneration, workflowLocale }) }, SummaryGatedDetails))
    ctx.slots.inject('sidebar.right.pane.tab.title', () => ctx.slots.register({ name: 'sidebar.right.pane.tab.title', key: TAB_ID,
      inject: (sessionId) => ({ summary: observeSummary(sessionId), workflowLocale }) }, CollaborationTabTitle))
    ctx.slots.inject('sidebar.session.row.leading', () => ctx.slots.register({ name: 'sidebar.session.row.leading',
      id: TAB_ID + ':row', order: 100, inject: () => ({ observeSummary, visibility }) }, WorkspaceBadge))
    ctx.slots.inject('tool.call.toolview', () => OWN_TOOL_NAMES.map(key => ctx.slots.register({ name: 'tool.call.toolview', key, inject: face }, SourceCard)))
  })
}

/** Existing Host authorization, not a model-supplied permission or business approval. */
export async function grantPolicyFromSnapshot(remote: Pick<ControlsRemote, 'grantPolicy'>,
  view: RuntimeSnapshot & { readonly caller: HostCaller; readonly policyGrants: PolicyGrants }, targetSessionId: string, enabled: boolean): Promise<PolicyGrants> {
  if (view.caller.kind !== 'user') throw new Error('Only the authenticated operator may grant agent configuration access')
  return remoteValue(await remote.grantPolicy(nonempty(targetSessionId), enabled, view.policyGrants.revision))
}
function PolicyDelegation(props: { readonly view: RuntimeSnapshot & { readonly caller: HostCaller; readonly policyGrants: PolicyGrants };
  readonly remote: ControlsRemote; readonly refresh: () => Promise<void> }): ReactElement {
  const [baseGrants, setBaseGrants] = useState(props.view.policyGrants)
  const [target, setTarget] = useState(props.view.sessionId)
  const [enabled, setEnabled] = useState(props.view.policyGrants.grants.find(row => row.sessionId === props.view.sessionId)?.enabled ?? false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  if (props.view.caller.kind !== 'user') return diagnostic('当前调用者是 agent：不能自行授予配置修改权限。')
  const save = async (): Promise<void> => {
    setBusy(true); setMessage(null)
    try { const grants = await grantPolicyFromSnapshot(props.remote, { ...props.view, policyGrants: baseGrants }, target, enabled); setBaseGrants(grants); await props.refresh(); setMessage('已保存明确配置委托；这不授予业务 scope 或资源租约。') }
    catch (error) { setMessage(errorText(error)) } finally { setBusy(false) }
  }
  return h('fieldset', { disabled: busy }, h('legend', null, 'Operator 明确授予 agent 配置权限（默认拒绝）'),
    h('label', null, '目标 Session ', h('input', { value: target, onChange: (event: ChangeEvent<HTMLInputElement>) => { const id = event.target.value; setTarget(id); setEnabled(props.view.policyGrants.grants.find(row => row.sessionId === id)?.enabled ?? false) } })),
    h('label', null, h('input', { type: 'checkbox', checked: enabled, onChange: (event: ChangeEvent<HTMLInputElement>) => setEnabled(event.target.checked) }), '允许此 agent 修改配置'),
    h('button', { type: 'button', disabled: !target.trim() || busy, onClick: () => { void save() } }, '明确保存委托'),
    h('button', { type: 'button', onClick: () => { setBaseGrants(props.view.policyGrants); setEnabled(props.view.policyGrants.grants.find(row => row.sessionId === target)?.enabled ?? false); setMessage(null) } }, '重新读取委托'),
    diagnostic('草稿委托修订 ' + baseGrants.revision), message === null ? null : diagnostic(message))
}
