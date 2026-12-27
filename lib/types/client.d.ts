import type { ReactElement, SetStateAction } from 'react';
import type { Context } from '@deepseek-ai/cordis';
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots';
import type { PluginConfigViewProps } from '@deepseek-ai/dsh-client-ui-plugin-manager/client';
import type { ToolCallViewProps } from '@deepseek-ai/dsh-client-ui-tool/client';
import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol';
import type { InputProgressChoice } from './client-input-progress.js';
import { type DecisionText } from './client-recommendation-policy.js';
import type { RecommendationRemote } from './controls/recommendation-contract.js';
import type { EffectivePolicy, PolicyField, PolicyIntent, PolicySnapshot } from './controls/policy.js';
import type { InstrumentSnapshot } from './controls/instruments.js';
import type { DecisionRecord, InstrumentCommand } from './controls/instrument-state.js';
import type { WindowSnapshot } from './controls/windows.js';
import type { WorktreeBindingCurrent } from './controls/worktree-bindings.js';
import type { WorktreeObservationView } from './controls/worktree-observations.js';
import type { NativeExecutionView } from './controls/native-executions.js';
import type { ControlsRemote as HostControlsRemote, HostCaller, NativeStopRow, PolicyGrants, RuntimeSnapshot, SessionSummary, SessionSummaryBatch, ObservedSessionRequest } from './controls/remote-contract.js';
export declare const PACKAGE_NAME = "@lmgatex/dsh-workflows";
export declare const TAB_KIND = "workflows-collaboration";
export declare const TAB_ID: string;
export declare const ROW_KEY: string;
export declare const OWN_TOOL_NAMES: readonly ["workflows_record", "workflows_window", "workflows_resource", "workflows_controls", "workflows_assign", "workflows_history", "workflows_worktree", "workflows_delegate", "workflows_audit", "workflows_decision", "workflows_team"];
export declare const UNSUPPORTED_SEATS: readonly {
    key: string;
    reason: string;
}[];
export interface CapabilityView {
    readonly key: string;
    readonly status: string;
    readonly reason: string | null;
}
export interface WorkspaceChoice {
    readonly workspaceId: string;
    readonly label: string;
    readonly verified: boolean;
    readonly sessionTitles?: Record<string, string>;
    readonly sessionIds: readonly string[] | null;
}
type RecoveryReason = 'compression' | 'unknown' | 'cooldown' | 'debt' | 'cost' | 'profitable' | 'none';
export type ClientSessionSnapshot = RuntimeSnapshot & {
    readonly recoveryReason?: RecoveryReason;
};
type RemoteProjection<T> = {
    [K in keyof T]: NonNullable<T[K]> extends (...args: infer A) => Promise<infer R> ? (...args: A) => Promise<RemoteResult<R>> : never;
};
export type ControlsRemote = RemoteProjection<HostControlsRemote>;
export type DeliveryConnection = {
    deliveryGeneration?: {
        getSnapshot(): unknown;
        subscribe(fn: () => void): () => void;
    } | undefined;
};
/** Additional UI boundary check: an arriving result must belong to the requested Session. */
export declare function decodeSession(value: unknown, sessionId: string): ClientSessionSnapshot;
export type Observation<T> = {
    readonly status: 'unknown';
    readonly value: null;
    readonly error: string | null;
} | {
    readonly status: 'ready';
    readonly value: T;
    readonly error: null;
};
type FullObservationRead = (request: ObservedSessionRequest, signal: AbortSignal) => Promise<RemoteResult<unknown>>;
interface InputReadIdentity {
    readonly identity: string;
    readonly scope: 'instance' | 'assignment' | null;
}
/** Per-Session, mounted-only observation. It never creates an instance or wakes a model. */
export declare class SessionObserver {
    readonly sessionId: string;
    private readonly read;
    private readonly intervalMs;
    private readonly takeReadSlot;
    private readonly waitForReadSlot?;
    private readonly getSummary?;
    private readonly readObserved?;
    private state;
    private readonly listeners;
    private holds;
    private generation;
    private timer;
    private closed;
    private controller;
    private lastPolicy;
    private deadline;
    private confirmation;
    private expirationTimer;
    private observedUnavailable;
    private inFlight;
    private cancelSlotRetry;
    private retryOnSettlement;
    private hiddenPollDue;
    private readonly inputWitnesses;
    private inputProof;
    private inputGoal;
    private requestTarget;
    get pending(): number;
    getDisplay: () => EffectivePolicy["display"] | undefined;
    constructor(sessionId: string, read: (sessionId: string, signal?: AbortSignal) => Promise<RemoteResult<unknown>>, intervalMs?: number, takeReadSlot?: () => (() => void) | undefined, waitForReadSlot?: ((retry: () => void) => () => void) | undefined, getSummary?: (() => Observation<SessionSummary> | undefined) | undefined, readObserved?: FullObservationRead | undefined);
    getSnapshot: () => Observation<ClientSessionSnapshot>;
    pendingInput: () => InputReadIdentity | undefined;
    subscribe: (listener: () => void) => (() => void);
    retain: () => (() => void);
    /** Joined by authorized input seats; all lazy handles for this Session share the target. */
    watchInput(summary: SummaryObserver, identity: string, version: string | undefined): () => void;
    private currentInputTarget;
    private reconcileInput;
    private currentGoal;
    catchUpVisible: () => void;
    refresh: (invalidate?: boolean, renewOnly?: boolean) => Promise<void>;
    dispose(): void;
    private cancelRead;
    private clearConfirmation;
    private pollDelay;
    private confirm;
    private arm;
    private clearTimer;
    private notify;
    private publish;
}
export type SessionObservation = Pick<SessionObserver, 'sessionId' | 'getSnapshot' | 'getDisplay' | 'subscribe' | 'retain' | 'refresh'>;
/** Faces carry lazy handles, never bare evictable observers. A render-to-effect gap and
 * even a previously evicted native face can reacquire the single current Session entry.
 * TTL is checked on registry activity; the last full holder already clears its snapshot.
 * Only transient UI metadata is evicted, never durable records or model consumption. */
export declare class SessionObserverCache {
    private readonly read;
    private readonly intervalMs;
    private readonly idleTtlMs;
    private readonly maxIdle;
    private readonly getSummary?;
    private readonly readObserved?;
    private readonly entries;
    private closed;
    private pending;
    private readonly waiting;
    private readonly visibilityDocument;
    private readonly onVisibility;
    private takeReadSlot;
    private waitForReadSlot;
    constructor(read: (sessionId: string, signal?: AbortSignal) => Promise<RemoteResult<unknown>>, intervalMs?: number, idleTtlMs?: number, maxIdle?: number, getSummary?: ((sessionId: string) => Observation<SessionSummary>) | undefined, readObserved?: FullObservationRead | undefined);
    get size(): number;
    observe(sessionId: string): SessionObservation;
    refreshAll(invalidate?: boolean): void;
    dispose(): void;
    private prune;
}
type SummaryPriority = 'background' | 'foreground';
type SummaryRead = (request: {
    readonly sessions: readonly {
        readonly sessionId: string;
        readonly version?: string;
    }[];
}, signal?: AbortSignal) => Promise<RemoteResult<SessionSummaryBatch>>;
/** A lightweight handle, not a second per-Session timer. Old handles route back through the
 * shared registry after idle eviction, so a native injected face cannot retain a dead observer. */
export declare class SummaryObserver {
    readonly sessionId: string;
    private readonly scheduler;
    constructor(sessionId: string, scheduler: SummaryScheduler);
    getSnapshot: () => Observation<SessionSummary>;
    getCurrentVersion: () => string | undefined;
    getDisplay: () => EffectivePolicy["display"] | undefined;
    getConfigurationRevision: () => number | undefined;
    subscribe: (listener: () => void) => (() => void);
    retain: (priority?: SummaryPriority) => (() => void);
    refresh: () => void;
}
/** One scheduler per mounted plugin namespace: 32 identities per batch, two requests in flight,
 * one timer, and no host Session activation. Only mounted holders become query work. */
export declare class SummaryScheduler {
    private readonly read;
    private readonly intervalMs;
    private readonly idleTtlMs;
    private readonly maxIdle;
    private readonly entries;
    private readonly flights;
    private sequence;
    private timer;
    private closed;
    private hidden;
    private foregroundSeats;
    private contestedTurn;
    private readonly onVisibility;
    constructor(read: SummaryRead, intervalMs?: number, idleTtlMs?: number, maxIdle?: number);
    get size(): number;
    observe(sessionId: string): SummaryObserver;
    snapshot(sessionId: string): Observation<SessionSummary>;
    display(sessionId: string): EffectivePolicy['display'] | undefined;
    currentVersion(sessionId: string): string | undefined;
    configurationRevision(sessionId: string): number | undefined;
    subscribe(sessionId: string, listener: () => void): () => void;
    retain(sessionId: string, priority?: SummaryPriority): () => void;
    refresh(sessionId?: string, invalidate?: boolean): void;
    dispose(): void;
    private entry;
    private prune;
    private clearTimer;
    private arm;
    private isForeground;
    private dueBatch;
    private pump;
    private attached;
    private current;
    private clearConfirmation;
    private expireConfirmation;
    private expireFlight;
    private delay;
    private fail;
    private failWith;
    private publish;
    private run;
}
type RecoveryValue = EffectivePolicy['recovery'][keyof EffectivePolicy['recovery']];
type PolicyLeafValue = RecoveryValue | boolean | number | 'decisions' | EffectivePolicy['pendingDecisions']['interactionMode'] | undefined;
/** Changes a draft only. undefined deletes a leaf and restores inheritance. */
export declare function setPolicyLeaf(intent: PolicyIntent, workspaceId: string | null, field: PolicyField, value: PolicyLeafValue): PolicyIntent;
export declare function savePolicyDraft(remote: Pick<ControlsRemote, 'savePolicy'>, draft: PolicyIntent, expectedRevision: number): Promise<PolicySnapshot>;
/** Policy-only impact snapshot: never an invented execution or convergence receipt. */
export declare function policyDraftImpact(saved: PolicySnapshot, draft: PolicyIntent, workspaceId: string | null, verified: boolean): {
    readonly readRevision: number;
    readonly scope: string;
    readonly changes: readonly {
        readonly field: string;
        readonly before: unknown;
        readonly after: unknown;
    }[];
    readonly executionEffects: string;
};
export interface SubagentNavigationPort {
    available(id: string, parent: string): boolean;
    open(id: string, parent: string, expected: ClientSessionSnapshot): boolean;
}
export interface SubagentNavigationSource {
    subscribe(listener: () => void): () => void;
    getSnapshot(): SubagentNavigationPort | null;
}
export interface SubagentFace {
    readonly subagentNavigation?: SubagentNavigationSource;
}
export interface RecommendationPolicyPort extends RemoteProjection<RecommendationRemote> {
    isCurrent(): boolean;
}
export interface RecommendationPolicySource {
    subscribe(listener: () => void): () => void;
    getSnapshot(): RecommendationPolicyPort | null;
}
export interface RecommendationPolicyFace {
    readonly recommendationPolicy?: RecommendationPolicySource | undefined;
}
interface DecisionInputFace {
    readonly inputActions?: unknown;
    readonly workflowLocale?: WorkflowLocale | undefined;
}
export interface DeliveryNavigation {
    readonly openDocument?: ((workspaceId: string, source: string) => boolean) | undefined;
}
interface SessionFace extends DeliveryNavigation, DecisionInputFace, SubagentFace, RecommendationPolicyFace {
    readonly observer: SessionObservation;
    readonly openDetails: () => void;
}
interface SummaryFace extends DeliveryNavigation, DecisionInputFace, SubagentFace, RecommendationPolicyFace {
    readonly summary: SummaryObserver;
    readonly observe: () => SessionObservation;
    readonly openDetails: () => void;
    readonly readProgress?: NonNullable<ControlsRemote['readInputProgress']>;
}
type HeaderProps = PropsRuntime<'conversation.session.header.utilities'> & SummaryFace;
/** T is explicit bookkeeping; S tracking is not proof that all runtime work is known. */
/** State the published outcome; 'unobservable' reads as unobservable, never as a cause. */
export declare function nativeStopText(row: NativeStopRow, t?: DecisionText): string;
/** One native execution row; observed/inferred labels never become completion proof. */
export declare function nativeExecutionText(row: NativeExecutionView, t?: DecisionText): string;
export declare function windowSummary(windows: WindowSnapshot | null, health?: ClientSessionSnapshot['health'], t?: DecisionText): readonly string[];
export declare function WindowProjection(props: {
    readonly t?: DecisionText;
    readonly view: ClientSessionSnapshot;
}): ReactElement;
/** Aggregate read health controls the count; per-resource physical inspection never erases metadata. */
export declare function resourceSummary(view: ClientSessionSnapshot, t?: DecisionText): {
    readonly label: string;
    readonly count: number | null;
    readonly reason: string | null;
};
export declare function ResourceProjection(props: {
    readonly t?: DecisionText;
    readonly view: ClientSessionSnapshot;
}): ReactElement;
export declare function compactInstrumentSummary(view: ClientSessionSnapshot): {
    readonly parts: readonly string[];
    readonly detail: string;
};
export declare function HeaderEntry(props: HeaderProps): ReactElement | null;
export declare function ObservedHeaderEntry(props: PropsRuntime<'conversation.session.header.utilities'> & SessionFace & {
    readonly summaryGate?: SummaryObserver;
    readonly summaryIdentity?: string;
}): ReactElement | null;
export declare function InputSummary(props: PropsRuntime<'conversation.input.dock'> & SummaryFace & DeliveryConnection & {
    readonly authoringRemote?: ControlsRemote;
}): ReactElement | null;
declare function useInputDisclosure(): {
    expanded: boolean;
    toggle: () => void;
};
type InputDisclosure = InputProgressChoice;
interface InputReadingPosition {
    readonly category: InputDisclosure;
    readonly reader: string;
    readonly cut: string | null;
    readonly identity: string;
    readonly decisionKeys: readonly string[];
    readonly expandedKeys: readonly string[];
    readonly scrollTop: number;
}
type InputReadingUpdate = (update: SetStateAction<InputReadingPosition | null>) => void;
interface InputOpening {
    readonly category: InputDisclosure;
    readonly reader: string;
    readonly cut: string;
    readonly returnFocus: boolean;
}
interface InputReadingControl {
    readonly disclosure: ReturnType<typeof useInputDisclosure>;
    readonly decisionCount: number | null | undefined;
    readonly reading: InputReadingPosition | null;
    readonly setReading: InputReadingUpdate;
    readonly regionId?: string;
    readonly opening?: InputOpening | null;
    readonly clearOpening?: () => void;
    readonly returnToCompact?: () => void;
    readonly saveCompactFocus?: (category: InputDisclosure) => void;
}
interface NotificationReadingValue {
    readonly sessionId: string | null;
    readonly scope: string | null;
    readonly key: string | null;
    readonly identity: string | null;
    readonly summaryIdentity: string | null;
}
interface NotificationReading {
    readonly getSnapshot: () => NotificationReadingValue;
    readonly subscribe: (listener: () => void) => () => void;
    readonly select: (view: ClientSessionSnapshot | null, key: string | null) => void;
}
/** Independent native header lifetime; no policy display gate or automatic navigation. */
interface NotificationFace {
    readonly summary: SummaryObserver;
    readonly observer: SessionObservation;
    readonly reading: NotificationReading;
}
export declare function DecisionNotificationSeat(props: PropsRuntime<'conversation.session.header.utilities'> & NotificationFace): ReactElement | null;
/** Reuse the native input dock, not a custom overlay or a second composer. */
type NotificationReaderProps = PropsRuntime<'conversation.input.dock'> & NotificationFace & DecisionInputFace;
export declare function DecisionNotificationReader(props: NotificationReaderProps): ReactElement | null;
export declare function ObservedInputSummary(props: PropsRuntime<'conversation.input.dock'> & SessionFace & {
    readonly summaryAvailable?: boolean;
    readonly summaryIdentity?: string;
    readonly summary?: SummaryObserver;
    readonly assignedProof?: string | undefined;
    readonly awaitingHandoff?: boolean;
    readonly inputPending?: boolean;
    readonly prior?: WeakSet<Observation<ClientSessionSnapshot>> | undefined;
    readonly readingControl?: InputReadingControl;
}): ReactElement | null;
/** Explicit user answer; the Host RPC derives the real author, never the command. */
export declare function decisionAnswerCommand(records: InstrumentSnapshot, decision: DecisionRecord, answer: string, status: string, pending: boolean, awaitingImplementation: boolean | undefined, operationId: string): InstrumentCommand;
type DetailsProps = PropsRuntime<'sidebar.right.pane.tab'> & SessionFace & DeliveryConnection & {
    readonly remote: ControlsRemote;
};
export declare function Details(props: DetailsProps & {
    readonly summaryIdentity?: string;
}): ReactElement | null;
/** The host owns layout; retire only our own tab occurrence after confirmed silence. */
export declare function CollaborationTabTitle(props: PropsRuntime<'sidebar.right.pane.tab.title'> & {
    readonly summary: SummaryObserver;
    readonly workflowLocale?: WorkflowLocale | undefined;
}): ReactElement | null;
export declare function bindingSummary(view: ClientSessionSnapshot): string;
export declare function WorktreeBindingsPanel(props: {
    readonly t?: DecisionText;
    readonly view: ClientSessionSnapshot;
    readonly remote: ControlsRemote;
    readonly refresh: () => Promise<void>;
}): ReactElement;
export declare function observationSummary(view: ClientSessionSnapshot): string;
export declare function WorktreeObservationsPanel(props: {
    readonly view: ClientSessionSnapshot;
    readonly remote: ControlsRemote;
    readonly refresh: () => Promise<void>;
}): ReactElement;
export declare function WorktreeObservationEditor(props: {
    readonly sessionId: string;
    readonly row: WorktreeObservationView;
    readonly remote: ControlsRemote;
    readonly refresh: () => Promise<void>;
}): ReactElement;
export declare function WorktreeBindingEditor(props: {
    readonly t?: DecisionText;
    readonly sessionId: string;
    readonly row: WorktreeBindingCurrent;
    readonly remote: ControlsRemote;
    readonly refresh: () => Promise<void>;
}): ReactElement;
/** Effects only fence lifetime; all history reads are initiated by explicit clicks. */
export declare function HistoryPanel(props: {
    readonly t?: DecisionText;
    readonly sessionId: string;
    readonly instance: ClientSessionSnapshot['instance'];
    readonly remote: ControlsRemote;
    readonly refresh: () => Promise<void>;
}): ReactElement;
export declare function sessionListRequested(policy: PolicySnapshot | null): boolean;
export declare class PolicyObserver {
    private readonly read;
    private value;
    private generation;
    private closed;
    private pending;
    private timer;
    private hidden;
    private readonly listeners;
    private readonly onVisibility;
    constructor(read: () => Promise<RemoteResult<unknown>>);
    getSnapshot: () => PolicySnapshot | null;
    subscribe: (listener: () => void) => (() => void);
    refresh(): Promise<void>;
    private clearTimer;
    private arm;
    dispose(): void;
}
export declare function WorkspaceBadge(props: PropsRuntime<'sidebar.session.row.leading'> & {
    readonly observeSummary: (sessionId: string) => SummaryObserver;
    readonly visibility: PolicyObserver;
}): ReactElement | null;
export declare function decodeWorkspaces(value: unknown): readonly WorkspaceChoice[];
/** Navigation only. Listed ids grant neither ACL rights nor an owner-instance association. */
export declare function settingsSessionChoices(workspaces: readonly WorkspaceChoice[], workspaceId: string | null): {
    readonly ids: readonly string[];
    readonly unknown: boolean;
};
/** Explicit selected-session read projection on the settings page, independent of sidebar placement. */
export declare function SettingsInspection(props: {
    readonly workflowLocale?: WorkflowLocale | undefined;
    readonly sessionId: string;
    readonly observer: SessionObservation;
    readonly remote?: ControlsRemote;
}): ReactElement;
export declare function ObservedSettingsInspection(props: {
    readonly workflowLocale?: WorkflowLocale | undefined;
    readonly sessionId: string;
    readonly observer: SessionObservation;
    readonly remote?: ControlsRemote;
}): ReactElement;
export declare function SupervisionSettingsPanel(props: {
    readonly remote: ControlsRemote;
    readonly workspace: string | null;
    readonly workspaceTitle?: (id: string) => string;
    readonly hidden?: boolean;
    readonly text?: DecisionText;
}): ReactElement | null;
export declare function SupervisionHistory(props: {
    readonly t?: DecisionText;
    readonly remote: ControlsRemote;
    readonly sessionId: string | null;
}): ReactElement;
export interface WorkflowLocale {
    resolveText(text: {
        zh: string;
        en: string;
    }): string;
    getSnapshot(): {
        active: string;
    };
    subscribe(fn: () => void): () => void;
}
export declare function SettingsPage(props: PluginConfigViewProps & DeliveryConnection & {
    readonly workflowTitles?: () => Readonly<Record<string, {
        title?: string;
        displayTitle?: string;
    }>> | undefined;
    readonly workflowLocale?: WorkflowLocale | undefined;
} & RecommendationPolicyFace & {
    readonly remote: ControlsRemote;
    readonly refreshAll: () => void;
    readonly observe: (sessionId: string) => SessionObservation;
}): ReactElement;
type SourceState = 'preparing' | 'running' | 'ok' | 'error' | 'stopped';
export interface SourceView {
    readonly state: SourceState;
    readonly summary: string;
    readonly color: string | null;
    readonly expandable: boolean;
}
/** Compact English summary from wire action/target values; no translated title map. */
export declare function sourceAction(toolName: string, request: Record<string, unknown> | null): string;
export declare function sourceTarget(request: Record<string, unknown> | null): string;
export declare function sourceView(props: ToolCallViewProps): SourceView;
/** Read only public call material; never serialize the lazy argument reader's internals. */
export declare function sourceRecord(props: ToolCallViewProps): unknown;
/** Only our own wire Tool names may claim a toolview; never another plugin's key. */
export declare function SourceCard(props: ToolCallViewProps & SummaryFace): ReactElement;
export declare const inject: string[];
/** Browser plugin activation, governed by Host Loader/package manifest, not DOM insertion. */
export declare function apply(ctx: Context): Promise<void>;
/** Existing Host authorization, not a model-supplied permission or business approval. */
export declare function grantPolicyFromSnapshot(remote: Pick<ControlsRemote, 'grantPolicy'>, view: RuntimeSnapshot & {
    readonly caller: HostCaller;
    readonly policyGrants: PolicyGrants;
}, targetSessionId: string, enabled: boolean): Promise<PolicyGrants>;
export {};
