import type { SessionControlsView, WorkspaceControls } from './index.js';
import type { InstrumentAuthority, InstrumentScope } from './instruments.js';
import type { InstrumentInstance } from './state.js';
import type { CleanupWriteProgress, VersionedTable } from './versioned-storage.js';
/** Actual host execution observation coverage; never an advisory reservation gate. */
export type WindowCapability = 'unsupported' | 'cooperative';
export type ExecutionState = 'reserved' | 'accepted' | 'scheduled' | 'running' | 'stopping' | 'unknown' | 'released';
export interface TicketLease {
    readonly workflowId: string;
    readonly localTicketId: string;
    readonly generation: number;
    readonly held: boolean;
}
export type TicketWindowCommand = {
    readonly operationId: string;
    readonly workflowId: string;
    readonly localTicketId: string;
} & ({
    readonly action: 'reserve';
} | {
    readonly action: 'release' | 'reacquire';
    readonly generation: number;
});
export interface ExecutionRequest {
    readonly operationId: string;
    /** Stable host task/activation identity, not a message or historical child count. */
    readonly executionId: string;
    /** null is real pre-workflow research, never a fabricated business workflow. */
    readonly workflowId: string | null;
    readonly localTicketId: string | null;
}
export interface ExecutionToken {
    readonly instrumentInstanceId: string;
    readonly executionId: string;
    readonly generation: number;
    readonly leaseId: string;
}
export interface ExecutionReceipt extends ExecutionToken {
    readonly operationId: string;
    readonly state: ExecutionState;
}
export interface ExecutionLease extends ExecutionToken {
    readonly workflowId: string | null;
    readonly localTicketId: string | null;
    readonly runtimeId: string;
    readonly state: ExecutionState;
}
export interface ExecutionWindowView extends ExecutionLease {
    readonly ticketApplicable: boolean;
    readonly ticketReason: 'no-ticket-assignment' | null;
}
export interface RuntimeKnowledge {
    readonly runtimeId: string | null;
    readonly known: boolean;
    readonly reason: string | null;
    /** Prior runtime identity whose durable observation this runtime replaced; never a stop signal. */
    readonly previousRuntimeId?: string;
}
/** Native count provenance. A durable observation from another runtime is re-established quietly. */
export interface NativeCountBaseline {
    readonly reestablished: boolean;
    readonly runtimeId: string;
    readonly previousRuntimeId: string | null;
}
export interface RuntimeObservation {
    readonly operationId: string;
    readonly state: 'known' | 'unknown';
    readonly reason: string | null;
}
export interface WindowOperation {
    readonly operationId: string;
    readonly kind: 'ticket' | 'execution' | 'receipt' | 'knowledge';
    readonly caller: string | null;
    readonly fingerprint: string;
    readonly runtimeId: string | null;
    readonly revision: number;
    readonly generation: number;
    readonly leaseId: string | null;
    readonly ignored: boolean;
}
export interface LegacyWindowDocument extends InstrumentInstance {
    readonly schemaVersion: 1;
    readonly revision: number;
    readonly knowledge: RuntimeKnowledge;
    readonly tickets: readonly TicketLease[];
    /** Released generations remain as fencing tombstones. */
    readonly executions: readonly ExecutionLease[];
    readonly operations: readonly WindowOperation[];
}
export type WindowHistoryTarget = {
    readonly kind: 'knowledge';
} | {
    readonly kind: 'ticket';
    readonly workflowId: string;
    readonly localTicketId: string;
} | {
    readonly kind: 'execution';
    readonly executionId: string;
};
export interface WindowReservationOrigin {
    readonly leaseId: string;
    readonly revision: number;
}
export interface WindowCheckpoint {
    readonly throughRevision: number;
    readonly knowledge: RuntimeKnowledge;
    readonly tickets: readonly TicketLease[];
    readonly executions: readonly ExecutionLease[];
    readonly reservationOrigins: readonly WindowReservationOrigin[];
    readonly stateDigest: string;
}
export interface WindowDedupOperation extends Omit<WindowOperation, 'fingerprint'> {
    readonly digest: string;
    readonly target: WindowHistoryTarget;
}
export interface WindowHistoryResult {
    readonly appliedRevision: number;
    readonly replayed: boolean;
    readonly compactedThroughRevision: number;
    readonly purgedOperationIds: readonly string[];
}
export interface WindowHistoryAction extends Omit<WindowHistoryResult, 'appliedRevision' | 'replayed'> {
    readonly operationId: string;
    readonly kind: 'compact' | 'purge';
    readonly caller: string;
    readonly runtimeId: string;
    readonly digest: string;
    readonly revision: number;
}
export interface CheckpointWindowDocument extends Omit<LegacyWindowDocument, 'schemaVersion'> {
    readonly schemaVersion: 2;
    readonly checkpoint: WindowCheckpoint;
    readonly dedup: readonly WindowDedupOperation[];
    readonly retainedOperations: readonly WindowOperation[];
    readonly historyActions: readonly WindowHistoryAction[];
}
export type WindowDocument = LegacyWindowDocument | CheckpointWindowDocument;
export interface WindowCompactRequest {
    readonly operationId: string;
    readonly expectedRevision: number;
}
export interface WindowPurgeRequest extends WindowCompactRequest {
    readonly throughRevision: number;
    readonly targets: readonly WindowHistoryTarget[];
}
export interface WindowStorage {
    read(instanceId: string): Promise<unknown | undefined>;
    compareAndSwap(instanceId: string, expectedRevision: number, next: WindowDocument): Promise<boolean>;
}
export interface WindowUsage {
    /** Saved advisory reference, never an execution authorization limit. */
    readonly capacity: number | null;
    /** T: held tickets. S: the native host's live run status (live Agent.status), not catalog residency. */
    readonly used: number;
    /** Headroom against the reference; null means disabled/unconfigured. Never gates dispatch. */
    readonly available: number | null;
    readonly overcommitted: boolean;
    /** Amount above the reference; null when no reference is configured. */
    readonly overage: number | null;
    /** Signed reference minus observed usage, including negative overage. */
    readonly gap: number | null;
}
/**
 * Structural decomposition of a native running count by edge distance from its owner session.
 *
 * The host pools one active-child capacity per uninterrupted continuable lineage, so a
 * descendant at any distance consumes the same pool as a direct child; this structure keeps
 * that whole count reportable without flattening direct children and deeper descendants.
 */
export interface NativeRunningDepth {
    /** Running direct children: edge distance 1 from the owner session. */
    readonly direct: number;
    /** Running descendants at edge distance 2 or more: a child's own children and below. */
    readonly deeper: number;
    /** Running descendants whose live parent chain could not be measured; normally 0. */
    readonly unknown: number;
    /** Exact running count per edge distance; `"1"` is a direct child. Absent levels hold no run. */
    readonly levels: Readonly<Record<string, number>>;
}
/** Native host descendant activity for one owner session; never this plugin's ledger. */
export interface NativeSubagentActivity {
    /** True only when the host enumerated every descendant without a diagnostic row. */
    readonly known: boolean;
    /** Running descendants the host could read; a lower bound when known is false. */
    readonly running: number;
    /** Readable descendant rows; a lower bound when known is false. */
    readonly total: number;
    /** Mechanical cause when known is false; null when known. */
    readonly reason: string | null;
    /** Depth structure of `running`; null when the source cannot measure depth at all. */
    readonly depth: NativeRunningDepth | null;
}
export interface WindowSnapshot {
    readonly instance: InstrumentInstance;
    readonly revision: number;
    readonly configurationRevision: number;
    readonly capability: WindowCapability;
    /** Observational/advisory status, not authority to deny an otherwise valid dispatch. */
    readonly status: 'disabled' | 'unsupported' | 'reconciling' | 'overcommitted' | 'ready';
    readonly reason: string | null;
    readonly scope: InstrumentScope;
    readonly runtimeKnowledge: RuntimeKnowledge;
    /** Whether this runtime re-established a count a prior runtime observed, and which runtime. */
    readonly nativeBaseline: NativeCountBaseline;
    readonly tickets: readonly TicketLease[];
    readonly executions: readonly ExecutionWindowView[];
    /** Always instance totals, even when detail is assignment-filtered. */
    readonly T: WindowUsage;
    readonly S: WindowUsage & {
        /** True only when the host enumerated every descendant without diagnostics; then used is exact. */
        readonly countKnown: boolean;
        /** Cause of an incomplete native count; null when countKnown. */
        readonly countReason: string | null;
        /** Ledger audit of our own dispatches; never the count source. */
        readonly byState: Readonly<Record<ExecutionState, number>>;
        /**
         * Depth structure of `used`: `direct + deeper + unknown` always equals `used`, and
         * `levels` holds the exact count per edge distance. Null when the native source cannot
         * measure depth; never a fabricated zero structure.
         */
        readonly depth: NativeRunningDepth | null;
    };
}
export interface WindowModelRowSelection {
    readonly tickets?: boolean;
    readonly executions?: boolean;
}
/** Authorized durable ledger cut. Unselected rows and live window summaries are absent. */
export interface WindowModelRows {
    readonly instance: InstrumentInstance;
    readonly revision: number;
    readonly scope: InstrumentScope;
    readonly tickets?: readonly TicketLease[];
    readonly executions?: readonly ExecutionWindowView[];
}
export interface TicketWindowResult {
    readonly appliedRevision: number;
    readonly replayed: boolean;
    readonly ignored: boolean;
    readonly generation: number;
    readonly snapshot: WindowSnapshot;
}
export interface ExecutionReservation {
    readonly appliedRevision: number;
    readonly replayed: boolean;
    /** Only the first reservation of a current-runtime reserved generation can dispatch. */
    readonly dispatchable: boolean;
    readonly token: ExecutionToken;
    readonly snapshot: WindowSnapshot;
}
export interface ReceiptResult {
    readonly appliedRevision: number;
    readonly replayed: boolean;
    readonly ignored: boolean;
}
export interface WindowUsageProjection {
    readonly T: WindowUsage;
    readonly S: WindowUsage & {
        readonly countKnown: boolean;
        readonly depth: Pick<NativeRunningDepth, 'direct' | 'deeper' | 'unknown'> | null;
    };
}
/** Object capability captured only by trusted construction; never serialize as a tool. */
export interface WindowProgramPort {
    /** Internal current T read on an already authorized plugin cut. Never exported as a tool or Remote. */
    readTicketLeasesAtCut(view: SessionControlsView, signal: AbortSignal): Promise<readonly TicketLease[]>;
    readUsageAtCut(view: SessionControlsView, activity: NativeSubagentActivity | undefined, signal: AbortSignal): Promise<WindowUsageProjection>;
    readModelRows(principal: string, sessionId: string, selection: WindowModelRowSelection, signal?: AbortSignal): Promise<WindowModelRows>;
    reserveExecution(principal: string, sessionId: string, request: ExecutionRequest): Promise<ExecutionReservation>;
    receipt(receipt: ExecutionReceipt): Promise<ReceiptResult>;
    reconcileKnowledge(principal: string, sessionId: string, observation: RuntimeObservation): Promise<ReceiptResult>;
    compactHistory(principal: string, sessionId: string, request: WindowCompactRequest, signal?: AbortSignal, progress?: CleanupWriteProgress): Promise<WindowHistoryResult>;
    purgeHistory(principal: string, sessionId: string, request: WindowPurgeRequest, signal?: AbortSignal, progress?: CleanupWriteProgress): Promise<WindowHistoryResult>;
}
export interface WindowOptions {
    /** Shared by coordinators in one host lifetime; MUST change on host restart. */
    readonly runtimeId: string;
    readonly capability: WindowCapability;
    /** Compatibility flag: marks uninspected runtime reconciling, but never blocks reservations. */
    readonly requireKnownRuntime?: boolean;
    /** Native host descendant activity for one owner; absent means no native count is available. */
    readonly nativeActivity?: (ownerSessionId: string, signal?: AbortSignal) => Promise<NativeSubagentActivity>;
    readonly bindProgram: (port: WindowProgramPort) => void;
    readonly newLeaseId?: () => string;
}
export declare function parseTicketWindowCommand(value: unknown): TicketWindowCommand;
export declare const parseWindowDocument: (value: unknown) => WindowDocument;
export declare function initialWindowDocument(instance: InstrumentInstance): WindowDocument;
/** Explicit non-durable helper, NEVER a fallback for storage errors. */
export declare class MemoryWindowStorage implements WindowStorage {
    #private;
    read(instanceId: string): Promise<unknown | undefined>;
    compareAndSwap(instanceId: string, expectedRevision: number, next: WindowDocument): Promise<boolean>;
}
/** Dedicated SINGLE-TABLE domain/handle. No cross-process or sibling-table CAS. */
export declare function createDomainWindowStorage(table: VersionedTable<WindowDocument>): WindowStorage;
/** Two-operation BUSINESS interface. Program operations live in private closures. */
export declare class SessionWindows {
    #private;
    constructor(controls: WorkspaceControls, storage: WindowStorage, authority: InstrumentAuthority, options: WindowOptions);
    read(principal: string, sessionId: string, signal?: AbortSignal): Promise<WindowSnapshot>;
    apply(principal: string, sessionId: string, input: TicketWindowCommand): Promise<TicketWindowResult>;
}
