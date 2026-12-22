import { type MailLink } from './delivery-responsibility.js';
import { type Original, type InboxSource, type InboxPhases } from './delivery-inbox-source.js';
export { InboxCache, type InboxSource, carryInbox } from './delivery-inbox-source.js';
type Chunk = {
    text: string;
    offset: number;
    totalBytes: number;
    digest: string;
    complete: boolean;
};
interface Key {
    itemId: string;
    version: string;
}
interface Basis {
    returnRef?: string;
    basisRef?: string;
}
type State = 'pending' | 'current' | 'done';
interface Entry extends Key, Basis {
    stateRevision: number;
    state: State;
}
export interface InboxState {
    entries: Entry[];
}
export interface InboxItem extends Original, Entry {
    responsibilities?: MailLink[];
    previousBySender?: {
        basis: 'same-sender';
        seq: number;
        arrivalIndex?: number;
        messageId: string;
    };
    blocks?: unknown[];
    retry?: {
        action: 'list';
        versions: Key[];
    };
    chunk?: Chunk;
    metadataDigest?: string;
    metadataChunk?: Chunk;
}
export interface InboxList {
    schemaVersion: 2;
    representationVersion: 2;
    kind: 'page';
    action: 'list';
    items: InboxItem[];
    total: number;
    next: string | null;
    complete: boolean;
    coverage: {
        startSeq: number;
        end: number;
        gap: boolean;
        newer: boolean;
        from: number;
        through: number;
        phases: InboxPhases;
    };
}
export interface InboxUpdate {
    schemaVersion: 2;
    representationVersion: 2;
    kind: 'receipt';
    action: 'update';
    operationId: string;
    results: (Key & {
        stateRevision: number;
        status: 'applied' | 'conflict' | 'unchanged';
    })[];
    refresh?: InboxList;
    refreshFailed?: true;
}
export declare function emptyInbox(): InboxState;
export declare function validateInbox(value: unknown): value is InboxState;
export declare function currentInbox(state: InboxState, source: InboxSource): Promise<InboxItem[]>;
export declare function listInbox(state: InboxState, source: InboxSource, request: unknown): Promise<InboxList>;
/** The caller owns operation replay and the single CAS. Only modify its private draft. */
export declare function updateInbox(state: InboxState, source: InboxSource, request: unknown): Promise<InboxUpdate>;
/** Called after CAS; this fresh read is never part of a stored receipt or retry. */
export declare function refreshInbox<T extends InboxUpdate>(state: InboxState, source: InboxSource, receipt: T): Promise<T & InboxUpdate>;
