import { type WorkflowHandler, type WorkflowHost } from './workflows/host.js';
import type { DeliveryRuntimeCut } from './controls/delivery-runtime.js';
import { type DeliveryService } from './controls/delivery-service.js';
import { type InboxConfiguration } from './controls/inbox-settings.js';
import { type InboxSettings } from './controls/remote-contract.js';
import { type AuthoringRequest, type AuthoringView } from './controls/remote-contract.js';
import type { WorkflowManager } from './workflows/manager.js';
import type { WorkflowRequest, WorkflowView } from './workflows/types.js';
import type { Context } from '@deepseek-ai/cordis';
import type { ConsumptionTiming } from './controls/consumption.js';
import type { AuthorizedGitRunner } from './controls/git-worktrees.js';
import type { Agent } from '@deepseek-ai/dsh-agent';
import type { SessionEvent, SessionHeader, UserMessage } from '@deepseek-ai/dsh-session';
import type { ToolExecution, ToolExecutionResult, ToolRunContext, ToolGuard } from '@deepseek-ai/dsh-tools';
import { TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol';
import type { TypertContribution } from '@deepseek-ai/dsh-typert-registry';
import { type TeamRequest } from './model-tool-contract.js';
import type { ControlsStorage } from './controls/storage.js';
import type { ControlsAuthority, SessionControlsView, TrustedSession } from './controls/index.js';
import type { InstrumentStorage } from './controls/instrument-storage.js';
import type { InstrumentCommand } from './controls/instrument-state.js';
import type { EffectivePolicy, PolicyIntent, PolicySnapshot } from './controls/policy.js';
import type { SupervisionConfigSnapshot } from './controls/supervision-config.js';
import type { SupervisionEpisode } from './controls/supervision-audit.js';
import type { NativeSubagentActivity, WindowStorage, TicketWindowCommand } from './controls/windows.js';
import type { ResourceLifecycle, ResourceStorage } from './controls/resources.js';
import type { VersionedStorage } from './controls/versioned-storage.js';
import type { OwnerDecisionPolicySaveRequest, OwnerDecisionPolicySnapshot, OwnerDecisionPolicySaveResult } from './controls/recommendation-contract.js';
import type { HostCaller, HostJson, LoaderImpact, PolicyGrants, ResourceAction, RuntimeSnapshot, WorkspaceRow, SessionSummaryRequest, SessionSummaryBatch, InputProgress, ObservedSessionResult, TeamSummary } from './controls/remote-contract.js';
declare module '@deepseek-ai/dsh-llm/types' {
    interface MessageSourceMap {
        'workflows-edit-change': {
            readonly kind: 'workflows-edit-change';
            readonly form: 'notice';
            readonly summary: string;
        };
        'workflows-controls-notification': {
            readonly kind: 'workflows-controls-notification';
            readonly form: 'notice';
            readonly summary: string;
            readonly notificationId: string;
            readonly ownerSessionId: string;
            readonly instrumentInstanceId: string;
            readonly businessRevision: number;
            readonly authorPrincipalId: string;
        };
        'workflows-controls': {
            readonly kind: 'workflows-controls';
            readonly form: 'snapshot';
            readonly sections: readonly {
                readonly name: string;
                readonly text: string;
            }[];
        };
        'workflows-controls-supervision': {
            readonly kind: 'workflows-controls-supervision';
            readonly form: 'notice';
            readonly summary: string;
            readonly episodeId: string;
            readonly ownerSessionId: string;
            readonly severity: 'alert';
        };
    }
}
export declare function makeSnapshotMessage(text: string, decisionOnly?: boolean): UserMessage;
export declare function makeSupervisionNotice(episode: SupervisionEpisode): UserMessage;
export declare const HOST_CAPABILITIES: {
    readonly nativeInitialChildCwd: "unsupported";
    readonly allNativeWakeAdmission: "unsupported";
    readonly multiRootGitWriteScopes: "unsupported";
    readonly managedToolRouting: "supported";
    readonly nativeLifecycleObservation: "supported";
    readonly dynamicContext: "supported";
};
export type HostCapabilities = Omit<typeof HOST_CAPABILITIES, 'nativeInitialChildCwd' | 'allNativeWakeAdmission'> & {
    readonly nativeInitialChildCwd: 'supported' | 'unsupported';
    readonly allNativeWakeAdmission: 'supported' | 'unsupported';
};
type NativeTeamTask = {
    readonly status: 'pending' | 'in_progress' | 'completed' | 'deleted';
    readonly revision: number | null;
    readonly ownerId: string | null;
    readonly ready: boolean | null;
};
interface TeamBoard {
    readonly tasks: ReadonlyMap<string, NativeTeamTask>;
    readonly modeEpoch: number;
    readonly proof: string;
}
interface TeamCut {
    readonly summary: TeamSummary;
    readonly token: string;
    readonly board?: TeamBoard;
}
export interface NativeCountDrift {
    /** The counted run whose live Agent disappeared without a paired `subagent/end`. */
    readonly sessionId: string;
    /** The running-count delta the node event expected; +1 for every unpaired local start. */
    readonly expectedDelta: number;
    /** Live running descendants observed at the reconciling node. */
    readonly observed: number;
}
/** The published terminal outcome vocabulary for one child turn. `unobservable` is never a cause. */
export type NativeOutcomeKind = 'completed' | 'aborted' | 'blocked' | 'error' | 'max-tokens' | 'refusal' | 'interrupted' | 'unobservable';
/** One `turn/end` fact read from a child's own log, exactly as the session vocabulary publishes it. */
export interface NativeTurnEndFact {
    /** `unknown` marks a merge-extended kind this build cannot classify; it is never reported as a cause. */
    readonly kind: 'completed' | 'aborted' | 'blocked' | 'error' | 'max-tokens' | 'interrupted' | 'forked' | 'unknown';
    readonly turn: number;
    readonly seq: number;
    /** Published `TurnCancelCause` kind for an aborted turn; null when the log carried none. */
    readonly cause: string | null;
    /** Published `LlmFailure` code/message verbatim (joined for display); null when none was published. */
    readonly diagnostic: string | null;
}
/** A child's own log tail: the latest turn's matching end, plus the observed turn/seq. */
export interface NativeTurnObservation {
    readonly end: NativeTurnEndFact | null;
    readonly lastTurn: number | null;
    readonly lastSeq: number | null;
}
/** Reads ONLY one child's own log. A rejected read is unobservable, never a guessed outcome. */
export type NativeTurnReader = (sessionId: string, signal?: AbortSignal, currentSource?: () => boolean, fromSeq?: number) => Promise<NativeTurnObservation>;
/** One open terminal-outcome item the main agent is expected to handle. */
export interface NativeSubagentStop {
    /** Durable dedup key: child session id + turn, plus the host runId when the host supplied one. */
    readonly itemId: string;
    readonly sessionId: string;
    /** The turn whose outcome this item reports; null when no turn could be read. */
    readonly turn: number | null;
    /** The published outcome. `unobservable` states the absence of a readable fact, never a cause. */
    readonly outcome: NativeOutcomeKind;
    /** Published aborted cancel cause; null when unreadable or not an abort. */
    readonly cancelCause: string | null;
    /** Published failure facts (LlmFailure code/message verbatim); null when the host supplied none. */
    readonly diagnostic: string | null;
    /** Evidence pointer carried only by an `unobservable` outcome. */
    readonly evidence: {
        readonly sessionId: string;
        readonly turn: number | null;
        readonly seq: number | null;
    } | null;
    /** One-line mechanical observation; never a guessed cause. */
    readonly observed: string;
}
/** An outcome item plus its owner, queued for the main-agent wake notification. */
export interface NativeSubagentStopEvent extends NativeSubagentStop {
    readonly ownerSessionId: string;
}
interface NativeStopAdmission {
    readonly stillCurrent: () => boolean;
    /** Existing exact native run in this workspace's uninterrupted observation epoch; never child ACL. */
    readonly formerRunWorkspaceId: string | null;
}
/**
 * Read a child's own event suffix into the published turn-end vocabulary. Nothing is synthesized:
 * a reason kind this build does not recognize stays `unknown`, an aborted cause is the published
 * `TurnCancelCause` kind, and a failure diagnostic is the published `LlmFailure` code/message.
 */
export declare function observeNativeTurn(events: readonly SessionEvent[], fromSeq?: number): NativeTurnObservation;
export interface ContinuableChildRequest {
    readonly provider: 'spawn' | 'fork';
    readonly label: string;
    readonly prompt: string;
    readonly childId: string;
    readonly cwd?: string;
}
export interface SessionFacts {
    readonly header: SessionHeader;
    /** Only this session's owned suffix; never a fork-inherited descriptor. */
    readonly events: readonly SessionEvent[];
    readonly live: boolean;
}
export type HostEvent = ({
    readonly kind: 'agent-status';
    readonly sessionId: string;
    readonly status: 'idle' | 'running';
} | {
    readonly kind: 'agent-disposed';
    readonly sessionId: string;
} | {
    readonly kind: 'subagent-start';
    readonly sessionId: string;
    readonly runId: string;
    readonly provider: string;
    readonly local: boolean;
} | {
    readonly kind: 'subagent-end';
    readonly sessionId: string;
    readonly runId: string;
    readonly provider: string;
    readonly local: boolean;
    readonly stopReason: string;
} | {
    readonly kind: 'native-stop';
    readonly ownerSessionId: string;
    readonly item: NativeSubagentStop;
    readonly nativeAdmission?: NativeStopAdmission;
}) & {
    readonly actualAgent?: Agent;
};
export interface SupervisionFacts {
    readonly instance: RuntimeSnapshot['instance'];
    readonly policy: RuntimeSnapshot['policy'];
    readonly assignment?: RuntimeSnapshot['assignment'];
    /** Current authorized legacy tickets only; null means the source was unavailable. */
    readonly ticketModes: readonly {
        readonly workflowId: string;
        readonly localTicketId: string;
        readonly suspicionMode?: 'auto' | 'off';
    }[] | null;
}
/** The core is supplied by the package composition, not fabricated by this adapter. */
export interface RuntimeFacade {
    deliveryMap(caller: HostCaller, sessionId: string, request: Record<string, unknown>, signal: AbortSignal): Promise<unknown>;
    deliveryAssigned?(sessionId: string, ownerSessionId: string, signal?: AbortSignal): Promise<boolean>;
    withDeliveryContext?<T>(caller: HostCaller, sessionId: string, signal: AbortSignal, write: boolean, effect: (cut: DeliveryRuntimeCut) => Promise<T>, activateWorkspace?: string): Promise<T>;
    readSupervisionFacts?(caller: HostCaller, sessionId: string, includeTicketModes: boolean, signal: AbortSignal): Promise<SupervisionFacts>;
    /** Plugin-only read permit: callback must perform only model reads. Holds permission ordering through encoding. */
    withModelRead?<T>(caller: HostCaller, sessionId: string, signal: AbortSignal, effect: () => Promise<T>): Promise<T>;
    /** Small model-only side-effect diagnostics attached by result identity; Remote results stay complete and unchanged. */
    modelMutationOutcome?(result: unknown): {
        readonly historyCapture: {
            readonly status: 'recorded' | 'failed';
            readonly diagnostic: string | null;
        };
    } | null;
    /** Required production model-only reads. Missing capability is an explicit error, never full-read fallback. */
    readModelIdentity?(caller: HostCaller, sessionId: string, signal: AbortSignal): Promise<import('./model-tools.js').ModelIdentity>;
    readModelCurrent?(caller: HostCaller, sessionId: string, signal: AbortSignal, kind?: import('./model-tool-contract.js').RecordQueryKind | 'worktree-overview'): Promise<import('./model-tools.js').ModelCurrent>;
    readModelSource?(caller: HostCaller, sessionId: string, selector: {
        readonly domain: string;
        readonly key: string;
    }, signal: AbortSignal): Promise<{
        readonly identity: import('./model-tools.js').ModelIdentity;
        readonly source: import('./model-tools.js').ModelSource | null;
    }>;
    readPolicy(caller: HostCaller, signal: AbortSignal): Promise<PolicySnapshot>;
    savePolicy(caller: HostCaller, intent: PolicyIntent, expectedRevision: number, signal: AbortSignal): Promise<PolicySnapshot>;
    readOwnerDecisionPolicy?(caller: HostCaller, sessionId: string, signal: AbortSignal): Promise<OwnerDecisionPolicySnapshot>;
    saveOwnerDecisionPolicy?(caller: HostCaller, sessionId: string, request: OwnerDecisionPolicySaveRequest, signal: AbortSignal): Promise<OwnerDecisionPolicySaveResult>;
    readSession(caller: HostCaller, sessionId: string, signal: AbortSignal): Promise<unknown>;
    readObservedSession?(caller: HostCaller, sessionId: string, signal: AbortSignal): Promise<RuntimeSnapshot>;
    readSummaries(caller: HostCaller, request: SessionSummaryRequest, signal: AbortSignal): Promise<SessionSummaryBatch>;
    readInputProgress?(caller: HostCaller, sessionId: string, signal: AbortSignal): Promise<InputProgress>;
    /** Operator-only audited owner read; callback must only read the audit source. */
    withSupervisionOwner?<T>(caller: HostCaller, sessionId: string, signal: AbortSignal, read: (ownerSessionId: string) => Promise<T>): Promise<T>;
    applyInstrument(caller: HostCaller, sessionId: string, command: InstrumentCommand, signal: AbortSignal, decisionTool?: boolean): Promise<unknown>;
    applyTicketWindow(caller: HostCaller, sessionId: string, command: TicketWindowCommand, signal: AbortSignal): Promise<unknown>;
    teamAction?(caller: HostCaller, request: TeamRequest, signal: AbortSignal): Promise<HostJson>;
    admitTeamMember?(caller: HostCaller, signal: AbortSignal): Promise<void>;
    teamMemberContext?(caller: HostCaller, signal: AbortSignal): Promise<{
        text: string;
        current(): boolean;
    } | undefined>;
    resourceAction(caller: HostCaller, sessionId: string, request: ResourceAction, signal: AbortSignal): Promise<unknown>;
    historyAction?(caller: HostCaller, sessionId: string, input: HostJson, signal: AbortSignal, projectRead?: import('./model-tools.js').ModelHistoryProjector): Promise<unknown>;
    worktreeAction?(caller: HostCaller, sessionId: string, input: HostJson, signal: AbortSignal): Promise<unknown>;
    delegate?(caller: HostCaller, input: HostJson, exec: ToolRunContext): Promise<unknown>;
    /** Trusted launch configuration for the model-facing guidance; the runtime stores no cwd inference. */
    setDelegateRegistered?(registered: boolean): void;
    created(caller: HostCaller, signal: AbortSignal, actualAgent: Agent): Promise<void>;
    observe(event: HostEvent): Promise<void>;
    /** Admitted-step consumption; must return freshly owned, attributed messages. `stepKey` identifies
     * the admitted model step (turn:step), so one step's repeated assembly passes stay one delivery step. */
    preStep(caller: HostCaller, signal: AbortSignal, acceptedMessages?: readonly UserMessage[], stepKey?: string): Promise<readonly UserMessage[]>;
    /** Synchronous final publication fence, checked after the Host’s last asynchronous admission check. */
    snapshotAdmissible?(agent: Agent, stepKey: string, message: UserMessage): boolean;
    snapshotForHandoff?(agent: Agent, stepKey: string, message: UserMessage): UserMessage;
    /** An authority proof for this step, independent of whether a new snapshot was needed. */
    coordinatorAdmissible?(agent: Agent, stepKey: string, signal: AbortSignal): boolean;
    postExecute?(caller: HostCaller, exec: ToolExecution, result: Readonly<ToolExecutionResult>, stepKey?: string): Promise<void>;
    assign?(caller: HostCaller, request: HostJson, signal: AbortSignal): Promise<unknown>;
    /** Explicit-write callers validate and reread inside the FIFO before issuing a real write. */
    serializePolicyPermission?<T>(effect: (issueWrite?: <R>(write: () => Promise<R>) => Promise<R>) => Promise<T>, options?: {
        readonly explicitWrite: true;
    }): Promise<T>;
    notificationCommitted?(ownerSessionId: string, notificationId: string, messageId: string): Promise<void>;
    context?(caller: HostCaller): string;
    dispose(): Promise<void>;
}
export interface OwnerNotificationInput {
    readonly notificationId: string;
    readonly ownerSessionId: string;
    readonly instrumentInstanceId: string;
    readonly businessRevision: number;
    readonly authorPrincipalId: string;
}
export interface OwnerNotificationResult {
    readonly status: 'accepted' | 'offline' | 'unavailable';
    readonly messageId: string | null;
}
/** @internal The opened handle proves that a read no longer starts or awaits storage initialization. */
export type CaptureSource<T> = {
    readonly opened: T;
} | {
    readonly opening: Promise<T>;
};
export type ConsumptionStorage = 'records' | 'windows' | 'resources';
export interface NativeSubagentCountState {
    readonly revision: number;
    readonly known: boolean;
    readonly reason: string | null;
    readonly available: boolean;
    readonly memberSessionIds?: readonly string[];
    /** Same-source subset used by the native counter, complete only when known. */
    readonly runningSessionIds?: readonly string[];
    readonly liveMembershipToken?: string;
    /** Separate exact native root, not an authorization or creator-ancestry grant. */
    readonly foreignSessionIds?: ReadonlySet<string>;
}
export interface HostPorts {
    readDeliverySource?: import('./controls/delivery-map.js').DeliverySourceReader;
    /** Elapsed admission wait only, excluding authority checks and original reads. */
    reportDeliveryWait?(milliseconds: number): void;
    deliveryDirectory?(owner: string, signal: AbortSignal): Promise<readonly {
        id: string;
        name: string;
        createdAt: number;
    }[] & {
        readonly known?: boolean;
    }>;
    deliveryOrdinary?(owner: string, signal: AbortSignal, createdAt: number): Promise<boolean>;
    deliveryModeEpoch?(owner: string): number;
    readonly controlsStorage: ControlsStorage;
    readonly instrumentStorage: InstrumentStorage;
    readonly windowStorage: WindowStorage;
    readonly resourceStorage: ResourceStorage;
    /** @internal History catch-up only. A pending/failed open is not a pure read. */
    captureWindowStorage?(): CaptureSource<WindowStorage>;
    /** @internal History catch-up only. A pending/failed open is not a pure read. */
    captureResourceStorage?(): CaptureSource<ResourceStorage>;
    /** @internal Open a needed automatic source before sampling its proof. No-op for an opened handle. */
    prepareConsumptionStorage?(source: ConsumptionStorage): Promise<unknown> | undefined;
    /** @internal Previously opened, synchronous source-health and row-identity proof. */
    consumptionStorageProof?(instanceId: string, coordinator: boolean, workspaceId: string, decisionOnly?: boolean): readonly (number | null | undefined)[];
    readonly authority: ControlsAuthority;
    /** Resolve the trusted root policy without opening or creating an instrument instance. */
    readSessionPolicy?(sessionId: string, signal?: AbortSignal): Promise<EffectivePolicy | undefined>;
    /** Synchronous native read on one authorized owner cut. Never wake or restore sessions. */
    teamState?(sessionId: string, ownerSessionId: string, board?: 'compact' | 'detail'): TeamCut | undefined;
    /** The exact native root and current direct-member edge, not a plugin data grant. */
    teamRole?(sessionId: string, ownerSessionId: string): 'lead' | 'direct' | 'helper' | undefined;
    /** @internal Automatic pre-step only: a fresh proof for an exact registered live owner.
     * Undefined means the original authority path is required; null means no current proof. */
    readPreparedOwnerCut?(agent: Agent, signal: AbortSignal): Promise<SessionControlsView | null | undefined>;
    readonly operatorPrincipal: string;
    readonly capabilities: HostCapabilities;
    readonly resourceLifecycle: ResourceLifecycle;
    /** Background startup notification retries await registration; factories must not await their flush. */
    readonly notificationObserverReady?: Promise<void>;
    gitRunnerForSession(sessionId: string, signal: AbortSignal): AuthorizedGitRunner;
    makeSnapshotMessage(text: string, decisionOnly?: boolean): UserMessage;
    /** Program-only proof on the exact live model surface; preparation/log existence is not visibility. */
    snapshotVisible?(caller: HostCaller, actualAgent: Agent, message: UserMessage): boolean;
    /** Process-local mechanical measurements; no sessions, paths or payloads. */
    reportConsumptionTiming?(sample: ConsumptionTiming): void;
    reportConsumptionActivity?(activity: 'projectionBuilds' | 'candidates'): void;
    notifyOwner(input: OwnerNotificationInput, signal: AbortSignal): Promise<OwnerNotificationResult>;
    /** Technical scope preflight before runtime records intent; creates no native child or durable facts. */
    authorizeInitialChildCwd?(exec: ToolRunContext, cwd: string): Promise<void>;
    /** Returns native inbox acceptance only; runtime verifies actual session facts separately. */
    createContinuable?(exec: ToolRunContext, request: ContinuableChildRequest): Promise<{
        readonly childId: string;
        readonly messageId: string;
    }>;
    installNativeGuard(guard: ToolGuard): () => void;
    installManagedGuard(guard: ToolGuard): () => void;
    liveAgent(sessionId: string): Agent | undefined;
    liveAgents(): readonly Agent[];
    nativeActivity(sessionId: string): Promise<{
        readonly known: boolean;
        readonly reason: string | null;
        readonly liveAgents: readonly Agent[];
    }>;
    /** Native host descendant activity for one owner session; the projected S count source. */
    nativeSubagentActivity(ownerSessionId: string, signal?: AbortSignal): Promise<NativeSubagentActivity>;
    /** Preview-only: no observation permit, ledger mutation, or background reconciliation. */
    nativeSubagentProgressActivity?(ownerSessionId: string, workspaceId: string, signal?: AbortSignal): NativeSubagentActivity;
    /** Node-reconciliation drifts for one owner; mechanical evidence, never a count source. */
    nativeSubagentDrift(ownerSessionId: string): readonly NativeCountDrift[];
    /** Open terminal-outcome items for one owner; the snapshot items the main agent must handle. */
    nativeSubagentStops(ownerSessionId: string): readonly NativeSubagentStop[];
    /** Monotone native-count state revision; part of snapshot freshness, never a count. */
    nativeSubagentCountRevision(ownerSessionId: string): number;
    /** Optional synchronous freshness proof. Missing membership coverage conservatively disables projection reuse. */
    nativeSubagentCountState?(ownerSessionId: string, live?: ReadonlyMap<string, Agent>): NativeSubagentCountState;
    openRuntimeStorage<T extends {
        readonly revision: number;
    }>(parse: (value: unknown) => T): Promise<VersionedStorage<T>>;
    openUnitStorage<T extends {
        readonly revision: number;
    }>(suffix: string, parse: (value: unknown) => T): Promise<VersionedStorage<T>>;
    readPolicyGrants(): Promise<PolicyGrants>;
    sessionFacts(sessionId: string, signal?: AbortSignal, liveOnly?: Agent): Promise<SessionFacts>;
    /** Native acceptance/live facts are not durability; false never certifies persistence. */
    flushSession?(sessionId: string, signal: AbortSignal): Promise<boolean>;
    /** Authority checks are repeated at effect boundaries; never wire-supplied principals. */
    authorizeCaller(caller: HostCaller, sessionId?: string, signal?: AbortSignal): Promise<void>;
}
export interface HostOptions {
    readonly onWorkflows?: WorkflowHandler;
    readonly workflowManager?: WorkflowManager;
    createRuntime(ports: HostPorts): Promise<RuntimeFacade>;
    /** Opt in to the binding-first delegate creation tool; omitted means disabled. */
    readonly delegate?: boolean;
    readonly eventReminders?: boolean;
    /** Notified after a saved policy change so derived caches can be refreshed. */
    readonly onPolicyChanged?: () => void;
}
export interface HostMount {
    readonly workflows: WorkflowHost;
    /** Workspace Skill delivery follows the trusted session scope, not the current checkout. */
    readonly skillsEnabledForScope: (scope: object | undefined, signal?: AbortSignal) => Promise<boolean>;
    readonly service: MattPocockControlsService;
    readonly ports: HostPorts;
    dispose(): Promise<void>;
}
/** The connection-owned Peer supplies the canonical per-process operator ID. */
export interface ConnectionOperatorPeer {
    readonly id: string;
    readonly principal?: {
        readonly kind: string;
    };
    readonly signal?: AbortSignal;
}
/** Resolve the canonical operator identity; the caller's credential Peer is not this identity. */
export declare function connectionOperatorPeer(ctx: Context): ConnectionOperatorPeer;
export declare function operatorCaller(ctx: Context): HostCaller;
export declare function agentCaller(ctx: Context, agent: Agent | undefined): HostCaller;
/** Header classification distinguishes ordinary forks from delegated children. */
export declare function classifySession(facts: SessionFacts, retained?: TrustedSession): 'owner' | TrustedSession | undefined;
export declare function createHostAuthority(ctx: Context, storage: ControlsStorage, grants: VersionedStorage<PolicyGrants>): {
    readonly authority: ControlsAuthority;
    readonly sessionFacts: HostPorts['sessionFacts'];
    readonly authorizeCaller: HostPorts['authorizeCaller'];
    readonly operatorPrincipal: string;
};
/** A source-mode binding plus a strict descriptor contribution; no monkeypatch. */
export declare class MattPocockControlsService extends TypertRemoteService {
    private readonly runtime;
    private readonly ports;
    private readonly grants;
    private readonly supervision;
    private readonly lifecycle;
    private readonly sessionRepresentation;
    private readonly observationTokens;
    private readonly recoveryViews;
    private sessionView;
    constructor(ctx: Context, runtime: RuntimeFacade, ports: HostPorts, grants: VersionedStorage<PolicyGrants>, supervision: VersionedStorage<SupervisionConfigSnapshot>, lifecycle: {
        readonly inboxConfig: () => Promise<InboxConfiguration>;
        readonly delivery: DeliveryService;
        readonly loaderImpact: (caller: HostCaller, signal: AbortSignal) => Promise<LoaderImpact>;
        readonly authoringSession?: (request: AuthoringRequest, signal: AbortSignal) => Promise<AuthoringView>;
        readonly workflows?: (request: WorkflowRequest, signal: AbortSignal) => Promise<WorkflowView>;
        readonly signal: AbortSignal;
        track<T>(work: () => Promise<T>): Promise<T>;
        readonly onPolicyChanged?: () => void;
        readonly onSupervisionChanged?: (snapshot: SupervisionConfigSnapshot) => void;
    });
    private run;
    private deliver;
    deliverySettings(input: unknown, signal?: AbortSignal): Promise<HostJson>;
    configureDelivery(input: unknown, signal?: AbortSignal): Promise<HostJson>;
    responsibility(input: unknown, signal?: AbortSignal): Promise<HostJson>;
    inbox(input: unknown, signal?: AbortSignal): Promise<HostJson>;
    authoringSession(request: AuthoringRequest): Promise<AuthoringView>;
    workflows(request: WorkflowRequest): Promise<WorkflowView>;
    private deliveryPolicy;
    readDeliveryPolicy(input: unknown): Promise<import("./controls/remote-contract.js").DeliveryPolicyView>;
    saveDeliveryPolicy(input: unknown): Promise<import("./controls/remote-contract.js").DeliveryPolicyView>;
    private inboxSetting;
    readInboxSettings(input: unknown): Promise<InboxSettings>;
    saveInboxSettings(input: unknown): Promise<InboxSettings>;
    readLoader(): Promise<import("./loader-state.js").LoaderState>;
    readLoaderImpact(): Promise<LoaderImpact>;
    saveLoader(next: boolean): Promise<import("./loader-state.js").LoaderState>;
    readPolicy(): Promise<PolicySnapshot>;
    readSupervisionConfig(): Promise<SupervisionConfigSnapshot>;
    saveSupervisionConfig(intent: unknown, expectedRevision: unknown): Promise<SupervisionConfigSnapshot>;
    readSupervision(sessionId: unknown, suppliedSignal?: AbortSignal): Promise<HostJson>;
    savePolicy(intent: unknown, expectedRevision: unknown): Promise<PolicySnapshot>;
    listWorkspaces(): Promise<readonly WorkspaceRow[]>;
    readSession(sessionId: unknown, suppliedSignal?: AbortSignal): Promise<HostJson>;
    readObservedSession(request: unknown, suppliedSignal?: AbortSignal): Promise<ObservedSessionResult>;
    readSummaries(request: unknown, suppliedSignal?: AbortSignal): Promise<SessionSummaryBatch>;
    readInputProgress(sessionId: unknown, suppliedSignal?: AbortSignal): Promise<InputProgress>;
    applyInstrument(sessionId: unknown, command: unknown): Promise<HostJson>;
    applyTicketWindow(sessionId: unknown, command: unknown): Promise<HostJson>;
    historyAction(sessionId: unknown, request: unknown, suppliedSignal?: AbortSignal): Promise<HostJson>;
    worktreeAction(sessionId: unknown, request: unknown): Promise<HostJson>;
    resourceAction(sessionId: unknown, request: unknown): Promise<HostJson>;
    grantPolicy(sessionId: unknown, enabled: unknown, expectedRevision: unknown): Promise<PolicyGrants>;
}
/** Independent optional namespace: old server/client base descriptors are unchanged. */
export declare class MattPocockRecommendationSupportService extends TypertRemoteService {
    private readonly runtime;
    private readonly ports;
    private readonly lifecycle;
    constructor(ctx: Context, runtime: RuntimeFacade, ports: HostPorts, lifecycle: {
        readonly signal: AbortSignal;
        track<T>(work: () => Promise<T>): Promise<T>;
    });
    private run;
    readOwnerDecisionPolicy(sessionId: unknown, suppliedSignal?: AbortSignal): Promise<OwnerDecisionPolicySnapshot>;
    saveOwnerDecisionPolicy(sessionId: unknown, request: unknown): Promise<OwnerDecisionPolicySaveResult>;
}
export declare function recommendationHostRemoteContribution(): TypertContribution;
export declare function hostRemoteContribution(): TypertContribution;
/** Fixed Git argv execution; subprocess alone is not a sandbox or permission decision. */
export declare function createAuthorizedGitRunner(ctx: Context, rawSessionId: string, outerSignal: AbortSignal): AuthorizedGitRunner;
/** Mount actual SDK registrations over independently owned single-table domains. */
export declare function mountHost(ctx: Context, options: HostOptions): Promise<HostMount>;
export {};
