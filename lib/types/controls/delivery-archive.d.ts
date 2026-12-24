import { type InboxItem, type InboxState, type InboxUpdate } from './delivery-inbox.js';
import { type InboxSource } from './delivery-inbox-source.js';
export { type ArchiveState, validateArchive, parseArchiveReceipt, archiveRevisions } from './delivery-archive-state.js';
/** Only modify the caller's private CAS draft. The service owns operation replay. */
export declare function archiveWrite(state: InboxState, source: InboxSource, raw: unknown): Promise<{
    operationId: string;
    action: string;
    enabled: boolean;
    scope: string;
    schemaVersion: 2;
    representationVersion: 2;
    kind: "receipt";
} | {
    batchId: string;
    mode: import("./delivery-archive-state.js").Mode;
    reason: string;
    total: number;
    protected: number;
    applied: number;
    conflicts: number;
    remaining: number;
    operationId: string;
    action: string;
    schemaVersion: 2;
    representationVersion: 2;
    kind: "receipt";
}>;
export declare function archiveRead(state: InboxState, source: InboxSource, raw: unknown): Promise<{
    readonly schemaVersion: 2;
    readonly representationVersion: 2;
    readonly kind: "page";
    readonly action: "archiveHistory";
    readonly enabled: boolean;
    readonly canEnable: boolean;
    readonly batches: {
        batchId: string;
        mode: import("./delivery-archive-state.js").Mode;
        reason: string;
        total: number;
        protected: number;
        applied: number;
        conflicts: number;
        remaining: number;
    }[];
    readonly items: {
        agentName?: string;
        reason?: string;
        itemId: string;
        version: string;
        seq: number;
        status: "conflict" | "ready" | "protected" | "applied";
        groupId: string;
    }[];
    readonly next: string | null;
    readonly complete: boolean;
}>;
export declare function archiveProjection(state: InboxState): (item: InboxItem) => void;
/** Called once per non-replayed update, in its CAS. Applied done is terminal for an exact version.
 * The view is in arrival order, so a reverse scan accumulates only later same-sender changes. */
export declare function autoArchive(state: InboxState, source: InboxSource, items: InboxItem[], receipt: InboxUpdate, gap: boolean): Promise<void>;
