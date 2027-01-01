import { type Opening, type Origin, type UseDocument, type UseStore } from './use-storage.js';
import type { SkillSource } from '../silent-replay.js';
type Source = Extract<SkillSource, {
    formatVersion: 2;
}>;
export type PriorBlock = {
    seq: number;
    text: string;
    source?: Source;
    id?: string;
};
export interface UseState {
    revision: number;
    active: string[];
    missing: string[];
    unverified: string[];
    omitted: string[];
}
export interface UseHistory {
    scope: string;
    blocks: MethodBlock[];
    state?: UseState;
    needsBaseline?: boolean;
}
export type UseMethod = Origin & {
    content: string;
    resources: string;
    releaseVersion?: string;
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
    optionalTokens?: number;
    currentTokens?: readonly number[];
    hintTokens?: number;
    gapTokens?: number;
    missing?: boolean;
    sameRoute?: boolean;
    estimate?: (text: string) => number;
    checkpoint?: number;
    logRevision?: number;
    measurement?: {
        logRevision: number;
        totalTokens: number;
        surfaceTokens?: number;
        nodes: readonly {
            seq: number;
            tokens: number;
        }[];
    };
    priced?: readonly {
        seq: number;
        tokens: number;
    }[];
    replaced?: ReadonlySet<number>;
    prior?: ReadonlyMap<string, PriorBlock>;
    history?: UseHistory;
}
export interface MethodBlock {
    key: string;
    text: string;
    skill?: string;
    useIds?: string[];
    priorId?: string;
}
export declare function methodBlock(skill: string, method: UseMethod): MethodBlock;
/** Plan only. The caller must verify both reconciliation and the live request. */
export declare function projectUses(row: UseDocument, methods: ReadonlyMap<string, UseMethod>, seen: number, pressure: UsePressure, upcoming?: Opening): {
    budget: {
        mode: "unknown";
        bytes: number;
        replacedTokens: number;
        totalTokens: null;
        limitTokens: null;
        fits: boolean;
    } | {
        mode: "metered";
        bytes: number;
        windowTokens: number;
        compressionTokens: number | undefined;
        answerTokens: number;
        errorTokens: number;
        toolTokens: number;
        measuredTokens: number;
        pendingTokens: number;
        replacedTokens: number;
        candidateTokens: number;
        totalTokens: number;
        limitTokens: number;
        fits: boolean;
    };
    actual: {
        mode: "unknown";
        bytes: number;
        replacedTokens: number;
        totalTokens: null;
        limitTokens: null;
        fits: boolean;
    } | {
        mode: "metered";
        bytes: number;
        windowTokens: number;
        compressionTokens: number | undefined;
        answerTokens: number;
        errorTokens: number;
        toolTokens: number;
        measuredTokens: number;
        pendingTokens: number;
        replacedTokens: number;
        candidateTokens: number;
        totalTokens: number;
        limitTokens: number;
        fits: boolean;
    };
    missing: string[];
    unverified: string[];
    provided: string[];
    blocks: MethodBlock[];
    omitted: string[];
    state: {
        revision: number;
        active: string[];
        missing: string[];
        unverified: string[];
        omitted: string[];
    };
    current: number[];
    hint: boolean;
    gap: boolean;
    shed: boolean;
    text: string;
    revision: number;
};
/** Authorize and resolve every active method first. No await between planning and the CAS fence.
 * End and invalidate always use saved.write directly; lack of space must never block release. */
export declare function admitUse(saved: Awaited<ReturnType<UseStore['read']>>, workspace: string, change: Opening, methods: ReadonlyMap<string, UseMethod>, seen: number, pressure: UsePressure): Promise<{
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
        mode: "metered";
        bytes: number;
        windowTokens: number;
        compressionTokens: number | undefined;
        answerTokens: number;
        errorTokens: number;
        toolTokens: number;
        measuredTokens: number;
        pendingTokens: number;
        replacedTokens: number;
        candidateTokens: number;
        totalTokens: number;
        limitTokens: number;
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
        mode: "metered";
        bytes: number;
        windowTokens: number;
        compressionTokens: number | undefined;
        answerTokens: number;
        errorTokens: number;
        toolTokens: number;
        measuredTokens: number;
        pendingTokens: number;
        replacedTokens: number;
        candidateTokens: number;
        totalTokens: number;
        limitTokens: number;
        fits: boolean;
    };
    value: UseDocument;
}>;
export {};
