import type { ComputePool } from '../compute/pool.js';
import type { InboxResponsibility } from './delivery-responsibility.js';
export declare const partialReviewLimit = 64;
/** Host snapshots authority and an exclusive log bound before entering this module. */
export interface InboxSource {
    identity: string;
    stamp: string;
    archiveAuthority?: string;
    archiveScope?: string;
    end: number;
    inheritedEventCount: number;
    startSeq: number;
    closed?: boolean;
    members: ReadonlySet<string>;
    memberCreations?: ReadonlyMap<string, number>;
    memberModes?: ReadonlyMap<string, 'continuable' | 'external'>;
    memberNames?: ReadonlyMap<string, string>;
    replyAgents?: ReadonlyMap<string, string>;
    /** Present only on a separately facts-authorized read. Never retained in Index. */
    responsibility?: InboxResponsibility;
    readEvents(from: number, end: number): readonly unknown[] | Promise<readonly unknown[]>;
    intervals?: readonly {
        from: number;
        end: number;
    }[];
    takeover?: readonly {
        from: number;
        end: number | null;
    }[];
    legacy?: readonly {
        from: number;
        end: number | null;
    }[];
    carryRefs?: readonly string[];
    valid?: () => boolean;
    verifyPrepared?: () => Promise<boolean>;
    signal?: AbortSignal;
    compute?: ComputePool;
    cache?: InboxCache;
    gap?: boolean;
    catalogKey?: string;
    onResolved?: (source: InboxSource, row: Original) => void;
    envelope?: (value: unknown) => unknown;
}
export interface Original {
    itemId: string;
    version: string;
    sender: string;
    senderSessionId: string;
    senderCreatedAt?: number;
    agentName?: string;
    continuable?: boolean;
    replyTo?: {
        agent: string;
    };
    form: 'relay' | 'notice';
    stopReason?: string;
    summary?: string;
    seq: number;
    kind: 'agent-message' | 'subagent-settled';
    messageId: string;
    delivery?: 'notice' | 'uncertain';
    arrivalSeq?: number;
    arrivalIndex?: number;
    enqueuedAt?: number;
    receivedAt?: number;
    unavailable?: string;
}
export declare function digest(value: unknown): string;
/** Never merge missing creation identities on a name or session id alone. */
export declare function senderKey(item: Original): string;
export declare function groupRef(source: InboxSource, item: Original): string;
export declare function record(value: unknown): value is Record<string, unknown>;
export declare function natural(value: unknown): value is number;
type OriginalSource = Pick<InboxSource, 'identity' | 'memberCreations' | 'memberModes' | 'memberNames' | 'replyAgents'>;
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
/** A claim is a candidate for substitution, never proof that a notice was committed. */
export declare function handoffCandidates(source: InboxSource, messages: readonly unknown[]): Promise<{
    candidates: Map<string, Original>;
    uncertain: Original[];
    complete: boolean;
}>;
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
export declare function readOriginal(source: OriginalSource & Pick<InboxSource, 'readEvents'>, row: Original): Promise<{
    unavailable: string;
    blocks?: never;
} | {
    blocks: unknown[];
    unavailable?: never;
}>;
/** Only the operator's native MessageIds are accepted, never a session or free sequence. */
export declare function carryInbox(source: InboxSource, refs: readonly string[]): Promise<string[]>;
export {};
