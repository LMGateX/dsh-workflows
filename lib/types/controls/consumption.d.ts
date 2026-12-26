import type { InstrumentInstance } from './state.js';
import type { DecisionResultValue } from './decision-result.js';
import type { OwnerDecisionPolicyPublic } from './recommendation-contract.js';
import type { EffectivePolicy } from './policy.js';
import type { InstrumentSnapshot, InstrumentCurrentSnapshot, InstrumentScope } from './instruments.js';
import type { WindowSnapshot } from './windows.js';
import type { ResourceRecord, ResourceView } from './resources.js';
import type { WorktreeBindingCurrent } from './worktree-bindings.js';
import type { WorktreeObservationView } from './worktree-observations.js';
import type { NativeStopRow } from './remote-contract.js';
import type { NativeExecutionView } from './native-executions.js';
/** @internal Model display policy: retired borrowed claims still carry actionable lease facts. */
export declare function resourceContributesToConsumption(row: ResourceRecord): boolean;
/** Supplied by authenticated host associations, never parsed from a model/wire command. */
export interface ConsumptionIdentity {
    readonly principalId: string;
    readonly sessionId: string;
    readonly instrumentInstanceId: string;
    readonly ownerSessionId: string;
    /** Trusted current authorization partition, not a credential; omitted only for legacy callers. */
    readonly scopeFingerprint?: string;
    /** Source revision/effective expiry bucket; never a permission credential. */
    readonly sourceToken?: string;
    /** Host-verified presentation mode, also available when the snapshot read fails. */
    readonly decisionOnly?: boolean;
}
export interface ConsumptionSnapshot {
    readonly team?: import('./remote-contract.js').TeamSummary;
    /** Semantic task/owner proof for delivery equality only. Never rendered. */
    readonly teamToken?: string;
    /** Held T slots whose tickets have authored terminal markers, not automatic releases. */
    readonly pendingRelease?: readonly {
        readonly workflowId: string;
        readonly localTicketId: string;
        readonly generation: number;
        readonly label: string | null;
    }[];
    /** Internal only. Computed before any native execution or ticket display is paged. */
    readonly ticketCloseout?: readonly TicketCloseoutRow[];
    readonly sessionId: string;
    readonly instance: InstrumentInstance;
    readonly policy: EffectivePolicy;
    /** Current Host-verified scope for consumption, including when both ledgers are unavailable. */
    readonly authorizationScope?: InstrumentScope;
    readonly ownerDecisionPolicy?: OwnerDecisionPolicyPublic;
    readonly records: InstrumentSnapshot | InstrumentCurrentSnapshot | null;
    /** The automatic context view may intentionally omit authorized references. */
    readonly taskReferenceProgressCoverage?: 'partial-current';
    readonly windows: WindowSnapshot | null;
    /** Wall time of the actual host window read (ms), never presentation or cache-hit time. */
    readonly windowReadAt?: number;
    readonly deliveryMap?: import('./delivery-map.js').DeliveryMapView;
    readonly resources: readonly ResourceView[];
    /** Re-established native count provenance; null means no window facts were read. */
    readonly nativeCount?: {
        readonly reestablished: boolean;
        readonly runtimeId: string;
        readonly previousRuntimeId: string | null;
    } | null;
    /** Open terminal-outcome items observed for the main agent; never a count source. */
    readonly nativeStops?: readonly NativeStopRow[];
    /** Trusted Host configuration fact; only true makes the opt-in delegate a current entry. Never inferred. */
    readonly delegateRegistered?: boolean;
    /** Latest native-observed execution facts; inferred associations are never completion claims. */
    readonly nativeExecutions?: readonly NativeExecutionView[];
    /** Authorized current rows, already filtered by runtime; never the durable registry/history. */
    readonly worktreeBindings?: readonly (WorktreeBindingCurrent & {
        readonly cleanupDue?: boolean;
    })[];
    /** Observed native creations with read-time creator activity; never a directory-usage claim. */
    readonly worktreeObservations?: readonly WorktreeObservationView[];
    /** Explicitly retained effective conclusions, not resolved question/option histories. */
    readonly contextConclusions?: readonly {
        readonly decisionId: string;
        readonly workflowId: string;
        readonly result: DecisionResultValue;
        readonly ticketIds?: readonly string[];
        readonly policySelection?: import('./recommendation-contract.js').DecisionPolicySelection;
        readonly references?: readonly string[];
        readonly sourceRevision: number;
        readonly source: unknown;
    }[];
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
export interface TicketCloseoutRow {
    readonly workflowId: string;
    readonly localTicketId: string;
    readonly generation: number;
    readonly runningCoverage: 'running' | 'none' | 'unknown';
    /** Known managed pending count only; null when managed proof is incomplete. */
    readonly pendingDispatches: number | null;
}
/** Construction-only object capability. This is NOT a model tool or a child-result reader. */
export interface ConsumptionProgramPort {
    trackCommit(instrumentInstanceId: string, commit: Promise<unknown>): void;
}
/** Mechanical phase markers for the program-owned read, not model input. */
export interface ConsumptionReadTiming {
    enterQueue(): void;
    requeue(): void;
    finishProjection(): void;
}
export type ConsumptionTiming = {
    readonly mode: 'prepared-cache';
    readonly outcome: 'current' | 'degraded';
} | {
    readonly mode: 'refresh';
    readonly stage: 'frontier' | 'queue' | 'projection' | 'reader' | 'verify' | 'render';
    readonly outcome: 'current' | 'degraded' | 'timeout' | 'cancelled' | 'superseded';
    readonly elapsedMs: number;
    readonly frontierWaitMs: number;
    readonly queueWaitMs: number | null;
    readonly projectionMs: number | null;
    readonly readMs: number | null;
    readonly verifyMs: number | null;
    readonly renderMs: number | null;
    readonly overBudgetMs: number;
    readonly budgetTimerLatenessMs: number | null;
};
export interface ConsumptionOptions {
    readonly readSnapshot: (identity: ConsumptionIdentity, signal: AbortSignal, timing: ConsumptionReadTiming, forceProjection: boolean) => Promise<ConsumptionSnapshot>;
    readonly onTiming?: (sample: ConsumptionTiming) => void;
    readonly timeoutMs?: number;
    readonly maxPendingCommits?: number;
    readonly bindProgram?: (program: ConsumptionProgramPort) => void;
}
export interface ConsumptionResult {
    /** null means unchanged facts or no eligible recipient. */
    readonly text: string | null;
    /** Program-only equality for recipient actions, never an authorization or delivery receipt. */
    readonly actionKey?: string;
    /** Exact optional prefix assembled by the formatter; never inferred from authored facts. */
    readonly guidance?: string;
    readonly snapshot?: ConsumptionSnapshot;
    readonly freshness: 'current' | 'stale' | 'unavailable';
    readonly reason?: string;
}
/** Reconstruct transient recommendations and T from the next authorized read,
 * never from a summary (which could outlive this workspace or its opt-in).
 * Only call for an exact owned snapshot; original messages and authored choices are preserved. */
export declare function projectDecisionSnapshotForCompaction(text: string): string | undefined;
/** A parent consumption seam; it owns neither native admission nor message delivery. */
export declare class InstrumentConsumption {
    #private;
    constructor(options: ConsumptionOptions);
    /** Last prepared projection for this identity, including degraded text whose retry is still
     * pending. Fresh is true only for a verified snapshot; degraded text never replays as current. */
    prepared(identity: ConsumptionIdentity): {
        readonly text: string;
        readonly guidance?: string;
        readonly fresh: boolean;
        readonly failed: boolean;
        readonly reason?: string;
        readonly actionKey?: string;
    } | null;
    /** A stale notice for this exact identity, or null when no snapshot was captured. */
    degraded(identity: ConsumptionIdentity, reason: string): string | null;
    cachedText(identity: ConsumptionIdentity): string | null;
    readForConsumption(input: ConsumptionIdentity, signal?: AbortSignal, forceProjection?: boolean): Promise<ConsumptionResult>;
}
