import type { DecisionPolicyReader, RecommendationOutcome } from './recommendation-contract.js';
import type { WorkspaceControls } from './index.js';
import type { InstrumentInstance } from './state.js';
import type { InstrumentStorage } from './instrument-storage.js';
import type { InputProgressRecords } from './remote-contract.js';
import type { CleanupWriteProgress } from './versioned-storage.js';
import type { InstrumentAuthor, InstrumentCommand, InstrumentEvent, WorkflowRecord, TicketRecord, TaskReferenceRecord, DecisionRecord, DecisionViewValue, InstrumentCompactInput, InstrumentPurgeHistoryInput, InstrumentCleanupCoverage, Change } from './instrument-state.js';
export type InstrumentScope = {
    readonly kind: 'coordinator';
} | {
    readonly kind: 'assigned';
    readonly workflowId: string | null;
    readonly ticketIds: readonly string[];
};
export interface InstrumentAccess {
    readonly author: InstrumentAuthor;
    readonly scope: InstrumentScope;
}
/** The authenticated host derives actual author and delegated assignment, never the command. */
export interface InstrumentAuthority {
    /** Document grants never authorize same-name records or leases in the legacy store. */
    readonly assignmentSource?: 'delivery';
    resolveAccess(principal: string, sessionId: string, instance: InstrumentInstance, access: 'read' | 'write', signal?: AbortSignal): Promise<InstrumentAccess>;
}
export interface InstrumentFilter {
    readonly workflowId?: string;
    readonly afterRevision?: number;
}
/** Optional additive READ metadata; absent on older hosts, null when first-version proof/access is unavailable. */
export interface InstrumentDecisionTime {
    readonly source?: string;
    readonly documentRevision?: number | null;
    readonly episode?: string;
    /** First put: epoch milliseconds and source revision (not a business CAS token). */
    readonly registration?: {
        readonly recordedAt: number;
        readonly revision: number;
    } | null;
    /** Latest business update, never a viewer update or idempotent replay. */
    readonly updatedAt?: number;
    readonly recommendationSupport?: RecommendationOutcome;
}
export interface InstrumentSnapshot {
    readonly instance: InstrumentInstance;
    readonly revision: number;
    readonly businessRevision: number;
    readonly viewerRevision: number;
    readonly scope: InstrumentScope;
    readonly focusedWorkflowId: string | null;
    readonly workflows: readonly WorkflowRecord[];
    readonly tickets: readonly TicketRecord[];
    readonly taskReferences: readonly (TaskReferenceRecord & {
        readonly provenance?: Pick<InstrumentCurrentProvenance, 'author' | 'recordedAt'>;
    })[];
    readonly capabilities: {
        readonly taskReferences: true;
        readonly taskReferenceProgress: boolean;
        readonly storageVersions: readonly [1, 2, 3, 4, 5, 6];
        readonly structuredDecisionResults: true;
        readonly decisionRecommendationAdoption: boolean;
    };
    /** Unfiltered authorized obligations; focusing a new workflow never erases old matters. */
    readonly decisions: readonly (DecisionRecord & InstrumentDecisionTime & {
        readonly view: DecisionViewValue;
    })[];
    readonly changes: readonly InstrumentEvent[];
    readonly historyCoverage?: {
        readonly checkpointRevision: number;
        readonly purged: boolean;
    };
    readonly summary: {
        readonly countingScope: 'instance' | 'assignment';
        readonly decisionSource?: 'unbound' | 'current' | 'unknown';
        readonly decisionIssues?: readonly string[];
        readonly totalTickets: number;
        readonly totalTaskReferences: number;
        readonly statusCounts: readonly {
            readonly workflowId: string;
            readonly axisKey: string;
            readonly label: string;
            readonly counting: 'exclusive' | 'overlapping';
            readonly unreported: number;
            readonly statuses: readonly {
                readonly statusKey: string;
                readonly label: string;
                readonly count: number;
                readonly meaning: string | null;
                readonly summaryPriority?: number;
            }[];
        }[];
        readonly pendingDecisionCount: number;
        readonly pendingUserDecisionCount: number;
        readonly pendingForPrincipalCount: number;
        readonly awaitingImplementationCount: number;
    };
}
/** Metadata of the latest business version, not a retained history entry. */
export type InstrumentCurrentProvenance = Pick<Change<unknown>, 'author' | 'recordedAt' | 'references'>;
export type InstrumentCurrentWorkflow = Omit<WorkflowRecord, 'history'> & {
    readonly provenance: InstrumentCurrentProvenance;
};
export type InstrumentCurrentTicket = Omit<TicketRecord, 'history'> & {
    readonly provenance: InstrumentCurrentProvenance;
};
export type InstrumentCurrentTaskReference = Omit<TaskReferenceRecord, 'history'> & {
    readonly provenance: InstrumentCurrentProvenance;
};
export type InstrumentCurrentDecision = Omit<DecisionRecord, 'history' | 'creator'> & InstrumentDecisionTime & {
    readonly creator: InstrumentAuthor;
    readonly provenance: InstrumentCurrentProvenance;
    readonly view: DecisionViewValue;
};
/** Authorized current bodies and full summary; never contains histories or changes.
 * Bodies are intentionally complete here: the model adapter owns its byte budget and locators.
 */
export interface InstrumentCurrentSnapshot extends Omit<InstrumentSnapshot, 'workflows' | 'tickets' | 'taskReferences' | 'decisions' | 'changes' | 'historyCoverage'> {
    readonly workflows: readonly InstrumentCurrentWorkflow[];
    readonly tickets: readonly InstrumentCurrentTicket[];
    readonly taskReferences: readonly InstrumentCurrentTaskReference[];
    readonly decisions: readonly InstrumentCurrentDecision[];
}
type InstrumentCurrentCut = Pick<InstrumentCurrentSnapshot, 'instance' | 'scope' | 'revision' | 'businessRevision' | 'viewerRevision'>;
/** @internal One authorized model collection or its current source dependencies.
 * Unselected fields are absent, not empty or calculated from an incomplete view.
 */
export type InstrumentModelCurrent = InstrumentCurrentCut & ({
    readonly selection: 'source-health';
} | {
    readonly selection: 'workflow';
    readonly workflows: InstrumentCurrentSnapshot['workflows'];
} | {
    readonly selection: 'ticket';
    readonly tickets: InstrumentCurrentSnapshot['tickets'];
} | {
    readonly selection: 'task-reference';
    readonly taskReferences: InstrumentCurrentSnapshot['taskReferences'];
} | {
    readonly selection: 'decision';
    readonly capabilities: InstrumentSnapshot['capabilities'];
    readonly decisions: InstrumentCurrentSnapshot['decisions'];
} | {
    readonly selection: 'status-count';
    readonly statusCounts: InstrumentCurrentSnapshot['summary']['statusCounts'];
} | ({
    readonly selection: 'pending-release';
} & Pick<InstrumentCurrentSnapshot, 'workflows' | 'tickets'>));
export type InstrumentModelCurrentSelection = InstrumentModelCurrent['selection'];
/** Current authorized badge facts; no retained versions, changes or decision bodies. */
export interface InstrumentSummary {
    readonly instance: InstrumentInstance;
    readonly revision: number;
    readonly businessRevision: number;
    readonly viewerRevision: number;
    readonly scope: InstrumentScope;
    readonly summary: {
        readonly countingScope: 'instance' | 'assignment';
        readonly pendingUserDecisionCount: number;
    };
}
export interface InstrumentApplyResult {
    readonly appliedRevision: number;
    readonly replayed: boolean;
    readonly snapshot: InstrumentSnapshot;
    readonly recommendation?: RecommendationOutcome;
}
export interface InstrumentCleanupResult extends InstrumentApplyResult {
    readonly removedVersions: number;
    readonly checkpointRevision: number;
    readonly coverage: readonly InstrumentCleanupCoverage[];
}
export type { InstrumentCompactInput, InstrumentPurgeHistoryInput, InstrumentHistoryTarget, InstrumentCleanupCoverage } from './instrument-state.js';
export declare function referenceIdentityHistory(row: TaskReferenceRecord): TaskReferenceRecord['history'];
/** Unmounted instrument seam; records model/user judgment, never judges it. */
export declare class SessionInstruments {
    private readonly controls;
    private readonly storage;
    private readonly authority;
    private readonly now;
    private readonly decisionPolicy?;
    constructor(controls: WorkspaceControls, storage: InstrumentStorage, authority: InstrumentAuthority, now?: () => number, decisionPolicy?: DecisionPolicyReader | undefined);
    private policyState;
    private supportDecisions;
    private supportSnapshot;
    private refreshWriteContext;
    private applyResult;
    read(principal: string, sessionId: string, filter?: InstrumentFilter, signal?: AbortSignal): Promise<InstrumentSnapshot>;
    private readonly observedRecords;
    /** Full observed records: always reauthorize and check the actual source before
     * reusing a projection of that exact parsed document and current reader/policy. */
    readObserved(principal: string, sessionId: string, signal: AbortSignal): Promise<InstrumentSnapshot>;
    private currentCut;
    /** @internal Same authenticated, current source cut as readCurrent; projects only the selected collection. */
    readModelCurrent(principal: string, sessionId: string, selection: InstrumentModelCurrentSelection, signal?: AbortSignal): Promise<InstrumentModelCurrent>;
    readCurrent(principal: string, sessionId: string, signal?: AbortSignal, decisionsOnly?: boolean): Promise<InstrumentCurrentSnapshot>;
    readSummary(principal: string, sessionId: string, signal?: AbortSignal): Promise<InstrumentSummary>;
    /** @internal Projection of one freshly authorized read cut. The Runtime owns both
     * authorization barriers; this source method has no Remote or model tool entry point. */
    readSummaryAtCut(instance: InstrumentInstance, access: InstrumentAccess, signal?: AbortSignal): Promise<InstrumentSummary>;
    /** @internal Fresh authorized cut supplied and revalidated by the UI Runtime read.
     * Do not build registration proofs, decision views, policy support, or retained row histories. */
    readInputProgressAtCut(instance: InstrumentInstance, access: InstrumentAccess, signal: AbortSignal, decisionOnly?: boolean, markerMode?: (workflowId: string, localTicketId: string) => 'exclude' | 'unmarked' | undefined): Promise<InputProgressRecords>;
    apply(principal: string, sessionId: string, input: InstrumentCommand, signal?: AbortSignal, commit?: (write: () => Promise<boolean>) => Promise<boolean>): Promise<InstrumentApplyResult>;
    compact(principal: string, sessionId: string, input: InstrumentCompactInput, signal?: AbortSignal, progress?: CleanupWriteProgress): Promise<InstrumentCleanupResult>;
    purgeHistory(principal: string, sessionId: string, input: InstrumentPurgeHistoryInput, signal?: AbortSignal, progress?: CleanupWriteProgress): Promise<InstrumentCleanupResult>;
    private cleanupAccess;
    private cleanupResult;
    private context;
    private visibleDocument;
    private load;
    private viewerRevision;
    private checkChange;
    private checkFeature;
    private filter;
    private snapshot;
}
