/** Host snapshots authority and an exclusive log bound before entering this module. */
export interface InboxSource {
    identity: string;
    stamp: string;
    end: number;
    inheritedEventCount: number;
    startSeq: number;
    members: ReadonlySet<string>;
    memberCreations?: ReadonlyMap<string, number>;
    memberModes?: ReadonlyMap<string, 'continuable' | 'external'>;
    readEvents(from: number, end: number): readonly unknown[] | Promise<readonly unknown[]>;
    intervals?: readonly {
        from: number;
        end: number;
    }[];
    carryRefs?: readonly string[];
    cache?: InboxCache;
    gap?: boolean;
    envelope?: (value: unknown) => unknown;
}
export interface Original {
    itemId: string;
    version: string;
    sender: string;
    seq: number;
    kind: 'agent-message' | 'subagent-settled';
    messageId: string;
    receivedAt?: number;
    unavailable?: string;
}
export declare function digest(value: unknown): string;
export declare function record(value: unknown): value is Record<string, unknown>;
export declare function natural(value: unknown): value is number;
/** In-flight distinct IDs at the cut; the other counters count observed transitions, not letters. */
export interface InboxPhases {
    uncommitted: number;
    entered: number;
    returned: number;
    canceled: number;
    duplicates: number;
}
/** Reuse only for a single live, append-only Session. Never cache original bodies. */
export declare class InboxCache {
}
export declare function scope(source: InboxSource): string;
export declare function project(source: InboxSource, end?: number): Promise<{
    rows: Original[];
    phases: {
        entered: number;
        returned: number;
        canceled: number;
        duplicates: number;
        uncommitted: number;
    };
    gap: boolean;
    newer: boolean;
}>;
/** Read bodies only from the recipient's original event, never from a cache or surface. */
export declare function resolve(source: InboxSource, row: Original): Promise<{
    unavailable: string;
    blocks?: never;
} | {
    blocks: unknown[];
    unavailable?: never;
}>;
/** Only the operator's native MessageIds are accepted, never a session or free sequence. */
export declare function carryInbox(source: InboxSource, refs: readonly string[]): Promise<string[]>;
