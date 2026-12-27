import type { LoaderState } from '../loader-state.js';
import type { ActiveUseCount, WorkflowRequest, WorkflowView } from '../workflows/types.js';
import type { SupervisionConfigIntent, SupervisionConfigSnapshot } from './supervision-config.js';
import type { EffectivePolicy, PolicyIntent, PolicySnapshot } from './policy.js';
import type { InstrumentScope, InstrumentSnapshot } from './instruments.js';
import type { WindowSnapshot, WindowUsageProjection } from './windows.js';
import type { OwnerDecisionPolicyStatus } from './recommendation-contract.js';
import type { ResourceView } from './resources.js';
import type { InstrumentInstance } from './state.js';
import type { TypertRemoteContribution } from '@deepseek-ai/dsh-typert-protocol';
import type { InstrumentCommand } from './instrument-state.js';
import type { TicketWindowCommand } from './windows.js';
import type { CreateWorktree, ResourceBusiness, RetireDisposition } from './resources.js';
/** Shared by Host and Client; no Host SDK or Node imports enter the browser. */
export declare const REMOTE_NAMESPACE: "workflowsControls";
export declare const REMOTE_METHODS: readonly ["workflows", "authoringSession", "readLoader", "readLoaderImpact", "saveLoader", "readPolicy", "savePolicy", "readSupervisionConfig", "saveSupervisionConfig", "readSupervision", "listWorkspaces", "readSession", "readSummaries", "readInputProgress", "applyInstrument", "applyTicketWindow", "resourceAction", "grantPolicy", "historyAction", "worktreeAction", "readObservedSession", "readInboxSettings", "saveInboxSettings", "readDeliveryPolicy", "saveDeliveryPolicy", "deliverySettings", "configureDelivery", "responsibility", "inbox"];
export type RemoteMethod = typeof REMOTE_METHODS[number];
export type HostJson = null | boolean | number | string | HostJson[] | {
    [key: string]: HostJson;
};
export interface HostCaller {
    readonly kind: 'user' | 'agent';
    readonly principalId: string;
    readonly sessionId: string | null;
}
export interface WorkspaceRow {
    readonly id: string;
    readonly path: string;
    readonly title: string;
    readonly status: 'ok' | 'missing-dir';
    readonly sessionIds?: readonly string[];
}
/** One open terminal-outcome row for the main agent: the published outcome, never a guessed cause. */
export interface NativeStopRow {
    /** Durable dedup key: child session id + turn, plus the host runId when the host supplied one. */
    readonly itemId: string;
    readonly sessionId: string;
    /** The turn whose outcome this row reports; null when no turn could be read. */
    readonly turn: number | null;
    /** Published outcome vocabulary, or 'unobservable' when no readable fact exists. */
    readonly outcome: string;
    /** Published aborted cancel cause; null when unreadable or not an abort. */
    readonly cancelCause: string | null;
    /** Published LlmFailure facts (code/message verbatim); null when the host supplied none. */
    readonly diagnostic: string | null;
    /** Evidence pointer carried only by an 'unobservable' outcome. */
    readonly evidence: {
        readonly sessionId: string;
        readonly turn: number | null;
        readonly seq: number | null;
    } | null;
    /** One-line mechanical observation; never a guessed cause. */
    readonly observed: string;
    readonly lane: {
        readonly workflowId: string | null;
        readonly localTicketId: string | null;
    } | null;
    /** Trees this child created with the native tool, so one terminal item also names its trees. */
    readonly createdWorktrees?: readonly {
        readonly path: string;
        readonly branch: string;
        readonly businessState: 'open' | 'cleaned';
    }[];
}
export type TeamReport = {
    readonly state: 'progress';
    readonly summary: string;
} | {
    readonly state: 'waiting';
    readonly condition: string;
    readonly notifier: string;
    readonly resume: string;
} | {
    readonly state: 'candidate';
    readonly evidence: string;
};
export declare function parseTeamReport(value: unknown): TeamReport;
declare const teamActivity: readonly ["unknown", "unlinked", "ready", "blocked", "assigned-unconfirmed", "owner-running", "helper-running", "no-visible-run", "native-completed"];
export type TeamActivity = (typeof teamActivity)[number];
export interface TeamDeliveryRow {
    readonly workflowId: string;
    readonly localTicketId: string;
    readonly generation: number;
    readonly taskId: string | null;
    readonly ownerId: string | null;
    readonly activity: TeamActivity;
    readonly report: {
        readonly authorSessionId: string;
        readonly value: TeamReport;
    } | null;
}
export interface TeamDelivery {
    readonly owners: number | null;
    readonly review: number | null;
    readonly waiting: number | null;
    readonly candidates: number | null;
    readonly rows?: readonly TeamDeliveryRow[];
    readonly omitted?: number;
}
export declare const TEAM_DELIVERY_ROW_LIMIT = 12;
/** Omitted by older Hosts and by verified ordinary Sessions. */
export type TeamSummary = {
    readonly role: 'member' | 'unknown';
} | {
    readonly role: 'lead';
    readonly used: number | null;
    readonly delivery?: TeamDelivery;
    readonly members?: readonly {
        readonly ownerId: string;
        readonly name: string | null;
        readonly taskIds: readonly string[];
        readonly omittedTasks: number;
    }[];
    readonly omittedMembers?: number;
};
export declare function parseTeamSummary(value: unknown, detail: boolean): TeamSummary | undefined;
export interface RuntimeSnapshot {
    readonly deliveryMap?: import('./delivery-map.js').DeliveryMapView;
    readonly windowReadAt?: number;
    readonly sessionId: string;
    readonly team?: TeamSummary;
    readonly caller: HostCaller;
    readonly policyGrants: PolicyGrants;
    readonly instance: InstrumentInstance;
    /** The live task assignment for this Session, when one was recorded. */
    readonly assignment?: {
        readonly workflowId: string | null;
        readonly ticketIds: readonly string[];
    };
    readonly ownerDecisionPolicy?: import('./recommendation-contract.js').OwnerDecisionPolicyPublic;
    readonly policy: EffectivePolicy;
    readonly records: InstrumentSnapshot | null;
    readonly windows: WindowSnapshot | null;
    readonly resources: readonly ResourceView[];
    readonly worktreeBindings?: readonly import('./worktree-bindings.js').WorktreeBindingCurrent[];
    /** Observed native create_worktree rows with read-time creator activity and lane; never a usage claim. */
    readonly worktreeObservations?: readonly import('./worktree-observations.js').WorktreeObservationView[];
    /** Native count provenance: a runtime re-establishment is never a terminal-outcome signal. */
    readonly nativeCount?: {
        readonly reestablished: boolean;
        readonly runtimeId: string;
        readonly previousRuntimeId: string | null;
    };
    /** Open terminal-outcome items the main agent must handle; never a count source. */
    readonly nativeStops?: readonly NativeStopRow[];
    /** Latest native-observed execution facts for the owner coordinator; never sibling data for an assigned child. */
    readonly nativeExecutions?: readonly import('./native-executions.js').NativeExecutionView[];
    /** Trusted Host launch configuration: whether the optional delegate tool was registered. */
    readonly delegateRegistered?: boolean;
    readonly capabilities: readonly {
        readonly key: string;
        readonly status: string;
        readonly reason: string | null;
    }[];
    readonly health: readonly {
        readonly scope: string;
        readonly status: string;
        readonly reason: string | null;
    }[];
}
/** Bounded UI read model, not a full instrument snapshot or a business ledger. */
export declare const SUMMARY_BATCH_LIMIT = 32;
export declare const SUMMARY_RESPONSE_LIMIT: number;
export interface SessionSummaryRequest {
    readonly sessions: readonly {
        readonly sessionId: string;
        readonly version?: string;
    }[];
}
export interface SessionSummary {
    /** Only a current Host proof may expose the input count before progress arrives. */
    readonly inputDecisionVisible?: boolean;
    /** Opaque compact cache boundary; not a version for full detail or action authorization. */
    readonly inputProgressScope?: string;
    readonly sessionId: string;
    readonly caller: HostCaller;
    readonly instance: InstrumentInstance;
    readonly policy: Pick<EffectivePolicy, 'configurationRevision' | 'controlWorkspaceId' | 'workspaceVerified' | 'extensionEnabled' | 'workspaceEnabled' | 'collaborationEnabled' | 'display'> & {
        readonly decisionOnly?: boolean;
    };
    readonly records: null | {
        readonly businessRevision: number;
        readonly viewerRevision: number;
        readonly summary: {
            readonly countingScope: 'instance' | 'assignment';
            readonly pendingUserDecisionCount: number;
        };
    };
    /** Coverage only for fields this read model actually provides, not full runtime health. */
    readonly health: readonly {
        readonly scope: 'records';
        readonly status: 'unknown';
        readonly reason: string;
    }[];
}
export type SessionSummaryResult = {
    readonly sessionId: string;
    readonly status: 'current';
    readonly version: string;
    readonly summary: SessionSummary;
} | {
    readonly sessionId: string;
    readonly status: 'unchanged';
    readonly version: string;
} | {
    readonly sessionId: string;
    readonly status: 'unavailable';
    readonly reason: string;
};
export interface SessionSummaryBatch {
    readonly rows: readonly SessionSummaryResult[];
}
export declare function parseSessionSummaryRequest(value: unknown): SessionSummaryRequest;
export declare function parseSessionSummaryBatch(value: unknown): SessionSummaryBatch;
/** Current input-dock facts only: counts and display labels, not actionable records or window rows. */
export declare const INPUT_PROGRESS_RESPONSE_LIMIT: number;
export interface InputProgressAxis {
    readonly axisKey: string;
    readonly label: string;
    readonly counting: 'exclusive' | 'overlapping';
    readonly unreported: number;
    readonly statuses: readonly {
        readonly statusKey: string;
        readonly label: string;
        readonly count: number;
    }[];
}
declare const taskProgressKeys: readonly ["unmarked", "not-started", "in-progress", "blocked", "delivered"];
export type InputTaskProgressCounts = Readonly<Record<(typeof taskProgressKeys)[number], number>>;
export interface InputProgressRecords {
    readonly summary: Pick<InstrumentSnapshot['summary'], 'countingScope' | 'totalTickets' | 'totalTaskReferences' | 'pendingUserDecisionCount' | 'awaitingImplementationCount'>;
    readonly workflows: readonly {
        readonly workflowId: string;
        readonly lastActivity: number;
        readonly ticketCount: number;
        readonly referenceCount: number;
        readonly axes: readonly InputProgressAxis[];
        readonly progressCounts?: InputTaskProgressCounts;
    }[];
    readonly needsRecordCheck: boolean;
}
export interface InputProgress extends Pick<SessionSummary, 'sessionId' | 'caller' | 'instance' | 'policy'> {
    readonly deliveryMap?: Pick<import('./delivery-map.js').DeliveryMapView, 'used' | 'capacity' | 'progress'> & {
        readonly total: number | null;
        readonly sources: readonly {
            readonly batch: string;
            readonly source: string;
            readonly status?: 'current' | 'stale' | 'unavailable';
        }[];
    };
    readonly team?: TeamSummary;
    readonly policyGrants: {
        readonly revision: number;
    };
    readonly scope: InstrumentScope;
    readonly records: InputProgressRecords | null;
    readonly windows: WindowUsageProjection | null;
    readonly ownerDecisionPolicy?: {
        readonly status: OwnerDecisionPolicyStatus;
        readonly expiresAt: number | null;
    };
    readonly health: readonly {
        readonly scope: 'records' | 'windows';
        readonly status: 'unknown';
        readonly reason: string;
    }[];
}
export declare function parseInputProgress(value: unknown): InputProgress;
export interface PolicyGrant {
    readonly sessionId: string;
    readonly enabled: boolean;
}
export interface PolicyGrants {
    readonly schemaVersion: 1;
    readonly revision: number;
    readonly grants: readonly PolicyGrant[];
}
export type ResourceAction = {
    readonly action: 'create';
    readonly spec: CreateWorktree;
} | {
    readonly action: 'borrow';
    readonly path: string;
} | {
    readonly action: 'read' | 'retain' | 'actual-retire';
    readonly resourceId: string;
} | {
    readonly action: 'update-business';
    readonly resourceId: string;
    readonly business: ResourceBusiness;
} | {
    readonly action: 'request-retire';
    readonly resourceId: string;
    readonly disposition: RetireDisposition;
};
export interface LoaderImpact {
    revision: number;
    cleanup: 'none' | 'confirmed' | 'pending' | 'unknown';
    incomplete: boolean;
    uses: ActiveUseCount[];
}
/** Only the operator can change a workspace reservation. Session status is a separate read. */
export type AuthoringRequest = {
    readonly action: 'read';
    readonly workspaceId: string;
} | {
    readonly action: 'arm' | 'cancel';
    readonly workspaceId: string;
    readonly revision: number;
} | {
    readonly action: 'status';
    readonly sessionId: string;
};
export interface AuthoringView {
    readonly revision: number;
    readonly pending: boolean;
    readonly lastSessionId?: string;
    readonly uncertain?: true;
    /** Only an explicit true from status identifies the requested session as an authoring session. */
    readonly active?: boolean;
}
export declare function parseAuthoringRequest(value: unknown): AuthoringRequest;
export declare function parseAuthoringView(value: unknown): AuthoringView;
export declare const DELIVERY_LEGACY_RIGHTS: readonly ["facts", "link", "report", "inboxBody", "inboxUpdate"];
export declare const DELIVERY_RIGHTS: readonly ["facts", "link", "report", "inboxBody", "inboxUpdate", "propose", "decide", "delivery", "inquire"];
type DeliveryPermission = typeof DELIVERY_RIGHTS[number];
export declare const DELIVERY_SUBJECT_RIGHTS: Readonly<Record<'operator' | 'lead' | 'member', readonly DeliveryPermission[]>>;
export declare const DELIVERY_PREREQUISITES: Readonly<Partial<Record<DeliveryPermission, DeliveryPermission>>>;
export declare function responsibilityRead(action: unknown): action is "get" | "list" | "inquire" | "capabilities";
/** Session and payload only. Domain actions are validated after authenticating the real operator. */
export interface DeliveryInput {
    readonly sessionId: string;
    readonly request: unknown;
}
export declare function parseDeliveryInput(value: unknown): DeliveryInput;
export interface InboxScope {
    readonly workspaceId: string | null;
}
export interface InboxEdit extends InboxScope {
    readonly expectedRevision: number;
    readonly enabled: boolean | null;
}
export interface InboxSettings extends InboxScope {
    readonly revision: number;
    readonly enabled: boolean | null;
    readonly source: 'global' | 'workspace';
    readonly configured: boolean;
    readonly effective: boolean;
    readonly reason: 'off' | 'workspace-disabled' | 'decision-only' | 'record-disabled' | 'unverified' | null;
}
export declare function parseInboxScope(value: unknown): InboxScope;
export declare function parseInboxEdit(value: unknown): InboxEdit;
export interface DeliveryPolicy {
    readonly enabled: boolean;
    readonly level: 'L0' | 'L1';
    readonly grants: Readonly<Record<keyof typeof DELIVERY_SUBJECT_RIGHTS, readonly DeliveryPermission[]>>;
}
export interface DeliveryPolicyView extends InboxScope {
    readonly revision: number;
    readonly policy: DeliveryPolicy | null;
    readonly source: 'global' | 'workspace' | 'none';
    readonly supportedRights: readonly DeliveryPermission[];
}
export interface DeliveryPolicyEdit extends InboxScope {
    readonly expectedRevision: number;
    readonly policy: DeliveryPolicy | null;
    readonly confirmed: true;
}
export declare function parseDeliveryPolicy(value: unknown): DeliveryPolicy;
export declare function parseDeliveryPolicyEdit(value: unknown): DeliveryPolicyEdit;
export interface ControlsRemote {
    readDeliveryPolicy(input: InboxScope): Promise<DeliveryPolicyView>;
    saveDeliveryPolicy(input: DeliveryPolicyEdit): Promise<DeliveryPolicyView>;
    readInboxSettings(input: InboxScope): Promise<InboxSettings>;
    saveInboxSettings(input: InboxEdit): Promise<InboxSettings>;
    deliverySettings(input: DeliveryInput, signal?: AbortSignal): Promise<HostJson>;
    configureDelivery(input: DeliveryInput, signal?: AbortSignal): Promise<HostJson>;
    responsibility(input: DeliveryInput, signal?: AbortSignal): Promise<HostJson>;
    inbox(input: DeliveryInput, signal?: AbortSignal): Promise<HostJson>;
    workflows(request: WorkflowRequest): Promise<WorkflowView>;
    authoringSession(request: AuthoringRequest): Promise<AuthoringView>;
    readLoader(): Promise<LoaderState>;
    readLoaderImpact(): Promise<LoaderImpact>;
    saveLoader(next: boolean): Promise<LoaderState>;
    readPolicy(): Promise<PolicySnapshot>;
    savePolicy(intent: PolicyIntent, expectedRevision: number): Promise<PolicySnapshot>;
    readSupervisionConfig(): Promise<SupervisionConfigSnapshot>;
    saveSupervisionConfig(intent: SupervisionConfigIntent, expectedRevision: number): Promise<SupervisionConfigSnapshot>;
    readSupervision(sessionId: string, signal?: AbortSignal): Promise<HostJson>;
    listWorkspaces(): Promise<readonly WorkspaceRow[]>;
    readSession(sessionId: string, signal?: AbortSignal): Promise<HostJson>;
    readObservedSession(request: ObservedSessionRequest, signal?: AbortSignal): Promise<ObservedSessionResult>;
    readSummaries(request: SessionSummaryRequest, signal?: AbortSignal): Promise<SessionSummaryBatch>;
    readInputProgress?(sessionId: string, signal?: AbortSignal): Promise<InputProgress>;
    applyInstrument(sessionId: string, command: InstrumentCommand): Promise<HostJson>;
    applyTicketWindow(sessionId: string, command: TicketWindowCommand): Promise<HostJson>;
    resourceAction(sessionId: string, request: ResourceAction): Promise<HostJson>;
    grantPolicy(sessionId: string, enabled: boolean, expectedRevision: number): Promise<PolicyGrants>;
    historyAction(sessionId: string, request: HostJson, signal?: AbortSignal): Promise<HostJson>;
    worktreeAction(sessionId: string, request: HostJson): Promise<HostJson>;
}
/** A transfer hint only. Neither the request nor receipt grants access or carries a reader identity. */
export interface ObservedSessionRequest {
    readonly sessionId: string;
    readonly token?: string;
}
type ObservedSessionEnvelope<T> = {
    readonly status: 'current';
    readonly sessionId: string;
    readonly token: string | null;
    readonly snapshot: T;
} | {
    readonly status: 'unchanged';
    readonly sessionId: string;
    readonly token: string;
};
export type ObservedSessionResult = ObservedSessionEnvelope<HostJson>;
export declare function parseObservedSessionRequest(value: unknown): ObservedSessionRequest;
export declare function parseObservedSessionEnvelope(value: unknown): ObservedSessionEnvelope<unknown>;
export declare function parseHostJson(value: unknown): HostJson;
/** Mount-local, weakly keyed representation cache. Only the strict validator above can
 * establish eligibility; a frozen root with mutable descendants never enters the cache.
 * One detached graph (no serialized string) lives at most as long as its source key.
 * Ordinary parseHostJson calls deliberately retain their validate-and-detach semantics. */
export declare function createHostJsonRepresentation(): (value: unknown) => HostJson;
export declare function parsePolicyGrants(value: unknown): PolicyGrants;
/** Browser-safe equivalent of the window business command boundary, never execution receipts. */
export declare function parseRemoteTicketWindow(value: unknown): TicketWindowCommand;
export declare function parseResourceAction(value: unknown): ResourceAction;
/** The same strict contract is registered on Host and selected by Client $mount. */
export declare const REMOTE_CONTRIBUTION: TypertRemoteContribution;
export {};
