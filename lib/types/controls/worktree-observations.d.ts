import type { InstrumentInstance } from './state.js';
import type { InstrumentAuthor } from './instrument-state.js';
import type { VersionedStorage } from './versioned-storage.js';
import type { NativeExecutionChild } from './native-executions.js';
/** Immutable worktree creation facts from a native tool call, never from entering an existing tree. */
export interface WorktreeObservationInput {
    readonly creatorSessionId: string;
    /** Tool call identity; a PTC sub-dispatch uses its own sub-call id. */
    readonly callId: string;
    readonly rootCallId: string;
    readonly turn: number | null;
    readonly step: number | null;
    readonly path: string;
    readonly branch: string;
    readonly baseCommit: string;
    readonly repositoryRoot: string;
}
/** Author-visible, strictly bounded Git facts for one observed checkout; never inferred. */
export interface WorktreeObservationFacts {
    readonly repositoryPath: string;
    readonly gitCommonDir: string;
    readonly gitDir: string;
    readonly pathIdentity: string;
    readonly branchRef: string | null;
    readonly branchOid: string | null;
    readonly headOid: string;
}
export interface WorktreeObservationCheck {
    readonly state: 'unverified' | 'verified' | 'failed' | 'absent';
    readonly checkedAt: number | null;
    readonly diagnostic: string | null;
    /** Last proven facts; retained across a later failed check, never invented. */
    readonly facts: WorktreeObservationFacts | null;
}
export interface WorktreeObservationValue extends WorktreeObservationInput {
    readonly check: WorktreeObservationCheck;
    /** Authored business state. `cleaned` and notes are author declarations, not proof of physical cleanup. */
    readonly business: {
        readonly state: 'open' | 'cleaned';
        readonly notes?: string;
    };
}
export interface WorktreeObservationVersion {
    readonly revision: number;
    readonly recordedAt: number;
    readonly event: 'observed' | 'verified' | 'verification-failed' | 'absent' | 'cleaned';
    /** 'replay' is a lower-evidence reconstruction from durable session events, never a live observation. */
    readonly source: 'program' | 'replay' | 'agent';
    readonly author: InstrumentAuthor;
    readonly value: WorktreeObservationValue;
}
export interface WorktreeObservationRow {
    readonly observationId: string;
    readonly revision: number;
    readonly value: WorktreeObservationValue;
    readonly history: readonly WorktreeObservationVersion[];
}
export interface WorktreeObservationsDocument {
    readonly schemaVersion: 1;
    readonly revision: number;
    readonly owner: InstrumentInstance;
    readonly rows: readonly WorktreeObservationRow[];
}
export interface WorktreeObservationCurrent {
    readonly observationId: string;
    readonly revision: number;
    readonly value: WorktreeObservationValue;
    readonly source: WorktreeObservationVersion['source'];
    readonly recordedAt: number;
}
/** Lane association inferred at read time from assignment/binding; null when neither names the creator.
 * It never creates a binding, grants scope or proves directory use. */
export interface WorktreeObservationLane {
    readonly workflowId: string | null;
    readonly ticketIds: readonly string[];
    readonly task: string | null;
    readonly source: 'inferred';
}
/** One current row as projected to the model/GUI: durable facts plus read-time live facts. */
export interface WorktreeObservationView extends WorktreeObservationCurrent {
    /** Creator session activity right now; never stored, so it cannot go stale. */
    readonly creatorActivity: 'running' | 'idle' | 'gone';
    readonly lane: WorktreeObservationLane | null;
    /** Read-time child associations from native execution facts; observed, never a usage or binding claim. */
    readonly nativeChildren: readonly NativeExecutionChild[];
}
export interface WorktreeObservationCurrentRow extends WorktreeObservationCurrent {
    readonly latest: Omit<WorktreeObservationVersion, 'value'>;
    /** Last observed creation corresponding to the current value, never the later verifier/cleaner. */
    readonly creation: Omit<WorktreeObservationVersion, 'value' | 'event'> & {
        readonly event: 'observed';
    };
}
export interface WorktreeObservationsCurrentSnapshot {
    readonly revision: number;
    /** Includes authored-cleaned rows without retaining any historical bodies. */
    readonly rows: readonly WorktreeObservationCurrentRow[];
}
export interface WorktreeObservationsSnapshot {
    readonly revision: number;
    /** Entire retained registry, including author-cleaned rows and their retained versions. */
    readonly rows: readonly WorktreeObservationRow[];
    /** Open rows only; the runtime adds read-time creator activity and ticket association. */
    readonly current: readonly WorktreeObservationCurrent[];
}
/** Program-only checks. A failed check keeps the unknown explicit instead of reporting success. */
export type WorktreeObservationCheckInput = {
    readonly observationId: string;
    readonly expectedCallId: string;
} & ({
    readonly kind: 'facts';
    readonly facts: WorktreeObservationFacts;
} | {
    readonly kind: 'absent';
} | {
    readonly kind: 'failed';
    readonly diagnostic: string;
});
export interface WorktreeObservationBusinessUpdate {
    readonly operationId: string;
    readonly observationId: string;
    /** Latest row revision, not the owner document revision. */
    readonly expectedRevision: number;
    readonly state: 'open' | 'cleaned';
    readonly notes?: string;
}
/** Ordering evidence from one authorized, captured native creator log suffix. */
export interface WorktreeReplayOrder {
    readonly earlier: (callId: string) => WorktreeObservationInput | undefined;
    readonly stillCurrent: () => boolean;
}
export interface WorktreeObservations {
    observe(owner: InstrumentInstance, actualAuthor: InstrumentAuthor, input: WorktreeObservationInput, source: 'program' | 'replay', order?: WorktreeReplayOrder): Promise<{
        readonly recorded: boolean;
        readonly row: WorktreeObservationRow;
    }>;
    check(owner: InstrumentInstance, actualAuthor: InstrumentAuthor, input: WorktreeObservationCheckInput, stillCurrent?: () => boolean): Promise<WorktreeObservationRow>;
    updateBusiness(owner: InstrumentInstance, actualAuthor: InstrumentAuthor, command: WorktreeObservationBusinessUpdate): Promise<WorktreeObservationRow>;
    readCurrent(owner: InstrumentInstance): Promise<WorktreeObservationsCurrentSnapshot>;
    query(owner: InstrumentInstance): Promise<WorktreeObservationsSnapshot>;
}
export type WorktreeObservationsStorage = (ownerSessionId: string) => VersionedStorage<WorktreeObservationsDocument>;
/** Storage parser: malformed history is rejected, never reset to an empty registry. */
export declare function parseWorktreeObservationsDocument(value: unknown): WorktreeObservationsDocument;
/** Trusted program seam, not an authorization module. Runtime MUST authenticate the owner and
 * authorize every call before exposing any part to tools; no model tool writes observations. */
export declare function createWorktreeObservations(storageForOwner: WorktreeObservationsStorage, now?: () => number): WorktreeObservations;
