import { type Change, type Origin, type UseDocument, type UseStore } from './use-storage.js';
export type UseMethod = Origin & {
    content: string;
    resources: string;
};
/** Supply only the current route's measure(session, header), never historical contextPressure.
 * replaced contains only verified standalone Skill snapshot seqs removed by this projection.
 * estimate must price the complete user message, including its framing. */
export interface UsePressure {
    windowTokens?: number;
    compressionTokens?: number;
    answerTokens?: number;
    toolTokens?: number;
    errorTokens?: number;
    pendingTokens?: number;
    estimate?: (text: string) => number;
    logRevision?: number;
    measurement?: {
        logRevision: number;
        totalTokens: number;
        nodes: readonly {
            seq: number;
            tokens: number;
        }[];
    };
    replaced?: ReadonlySet<number>;
}
/** Plan only. The caller must still verify actual replacement before claiming delivery. */
export declare function projectUses(row: UseDocument, methods: ReadonlyMap<string, UseMethod>, seen: number, pressure: UsePressure): {
    budget: {
        mode: "unknown";
        bytes: number;
        replacedTokens: number;
        totalTokens: null;
        limitTokens: null;
        fits: boolean;
    } | {
        mode: "fallback" | "metered";
        bytes: number;
        replacedTokens: number;
        candidateTokens: number;
        totalTokens: number | null;
        limitTokens: number | null;
        fits: boolean;
    };
    missing: string[];
    unverified: string[];
    provided: string[];
    text: string;
    revision: number;
};
/** Authorize and resolve every active method first. No await between planning and the CAS fence.
 * End and invalidate always use saved.write directly; lack of space must never block release. */
export declare function admitUse(saved: Awaited<ReturnType<UseStore['read']>>, workspace: string, change: Extract<Change, {
    use: unknown;
}>, methods: ReadonlyMap<string, UseMethod>, seen: number, pressure: UsePressure): Promise<{
    status: "unverified";
    budget?: never;
    value?: never;
} | {
    status: "capacity";
    budget: {
        mode: "unknown";
        bytes: number;
        replacedTokens: number;
        totalTokens: null;
        limitTokens: null;
        fits: boolean;
    } | {
        mode: "fallback" | "metered";
        bytes: number;
        replacedTokens: number;
        candidateTokens: number;
        totalTokens: number | null;
        limitTokens: number | null;
        fits: boolean;
    };
    value?: never;
} | {
    status: "admitted";
    budget: {
        mode: "unknown";
        bytes: number;
        replacedTokens: number;
        totalTokens: null;
        limitTokens: null;
        fits: boolean;
    } | {
        mode: "fallback" | "metered";
        bytes: number;
        replacedTokens: number;
        candidateTokens: number;
        totalTokens: number | null;
        limitTokens: number | null;
        fits: boolean;
    };
    value: UseDocument;
}>;
