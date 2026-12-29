import type { ExecutionToken } from './windows.js';
import type { VersionedStorage } from './versioned-storage.js';
import type { NativeExecutionFact } from './native-executions.js';
import { type TeamReport } from './remote-contract.js';
export interface TeamLink {
    readonly linkId: string;
    readonly instrumentInstanceId: string;
    readonly rootSessionId: string;
    readonly taskId: string;
    readonly workflowId: string;
    readonly localTicketId: string;
    readonly taskSource?: string;
    readonly report?: {
        readonly revision: number;
        readonly taskRevision: number;
        readonly modeEpoch: number;
        readonly authorSessionId: string;
        readonly value: TeamReport;
    };
}
type LegacyTeamLink = TeamLink & {
    readonly generation: number;
};
/** Host-produced task permissions and exact execution associations; never model receipts. */
export interface TaskAssignment {
    readonly sessionId: string;
    readonly parentSessionId: string;
    readonly instrumentInstanceId: string;
    readonly workflowId: string | null;
    readonly ticketIds: readonly string[];
    /** Aligned with ticketIds. A legacy grant without provenance cannot identify a mapped task. */
    readonly taskSources?: readonly string[];
}
export interface ExecutionBinding extends ExecutionToken {
    readonly sessionId: string;
    readonly parentSessionId: string;
    readonly runtimeId: string;
    readonly released: boolean;
}
export interface OwnerNotification {
    readonly notificationId: string;
    readonly instrumentInstanceId: string;
    readonly ownerSessionId: string;
    readonly businessRevision: number;
    readonly authorPrincipalId: string;
    readonly state: 'pending' | 'accepted' | 'consumed';
    readonly messageId: string | null;
}
export interface RuntimeDocument {
    readonly schemaVersion: 1;
    readonly revision: number;
    readonly assignments: readonly TaskAssignment[];
    readonly bindings: readonly ExecutionBinding[];
    readonly notifications: readonly OwnerNotification[];
    /** Native-observed lifecycle facts, one row per native child session; never a strong binding. */
    readonly nativeExecutions: readonly NativeExecutionFact[];
    readonly teamLinks?: readonly (TeamLink | LegacyTeamLink)[];
}
export type RuntimeStorage = VersionedStorage<RuntimeDocument>;
export declare const INITIAL_RUNTIME_DOCUMENT: RuntimeDocument;
export declare const parseRuntimeDocument: (value: unknown) => RuntimeDocument;
export {};
