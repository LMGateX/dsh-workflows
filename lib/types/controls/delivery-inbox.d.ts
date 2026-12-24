import { type ArchiveState } from './delivery-archive.js';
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
    focus?: string;
    archive?: ArchiveState;
}
export interface InboxItem extends Original, Entry {
    archived?: true;
    focused?: true;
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
export declare const token: (x: unknown) => x is string;
export declare const textRef: (x: unknown) => x is string;
export declare const only: (v: object, ...keys: string[]) => boolean;
export declare function validateInbox(value: unknown): value is InboxState;
export declare function view(state: InboxState, source: InboxSource, end?: number): Promise<{
    items: InboxItem[];
    newer: boolean;
    phases: {
        entered: number;
        returned: number;
        canceled: number;
        duplicates: number;
        uncommitted: number;
    };
    gap: boolean;
    missingCurrent: boolean;
}>;
export declare function currentInbox(state: InboxState, source: InboxSource): Promise<InboxItem[]>;
export declare function pagination(state: InboxState, source: InboxSource, query: unknown, cursor: unknown): {
    end: number;
    from: number;
    offset: number;
    expected: string | undefined;
    metadata: boolean;
    fragment: boolean;
    next: (cut: string, i: number, pos: number, supplement?: boolean) => string;
};
export declare function listInbox(state: InboxState, source: InboxSource, request: unknown): Promise<InboxList>;
/** The caller owns operation replay and the single CAS. Only modify its private draft. */
export declare function updateInbox(state: InboxState, source: InboxSource, request: unknown): Promise<InboxUpdate>;
/** Called after CAS; this fresh read is never part of a stored receipt or retry. */
export declare function refreshInbox<T extends InboxUpdate>(state: InboxState, source: InboxSource, receipt: T): Promise<T & InboxUpdate>;
