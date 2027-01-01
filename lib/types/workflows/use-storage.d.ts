import { ControlsError } from '../controls/validation.js';
import { PersonalStore, type PersonalTable } from './personal-storage.js';
import type { ActiveUseCount } from './types.js';
export type Origin = {
    source: string;
    version: string;
    kind: 'workflow' | 'ordinary';
};
export type Use = Origin & {
    useId: string;
    skill: string;
    reason: string;
    required?: string[];
};
export declare class UseStorageLimit extends ControlsError {
    constructor();
}
type PolicyLoss = 'skills-disabled' | 'persistent-use-disabled';
type Disabled = (workspace: string) => boolean | PolicyLoss | null;
export type Loss = 'source-changed' | 'source-unavailable' | 'access-revoked' | PolicyLoss | 'unverified';
export type Invalidation = {
    useId: string;
    cause: Loss;
};
export type RefreshMove = {
    useId: string;
    from: Origin;
    to: Origin;
};
export declare function sameOrigin(a: Origin, b: Origin): boolean;
export type Change = {
    action: 'select';
    operationId: string;
    use: Use;
} | {
    action: 'add';
    operationId: string;
    useId: string;
    use: Use;
} | {
    action: 'end';
    operationId: string;
    useId: string;
    endSeq?: number;
} | {
    action: 'invalidate';
    losses: Invalidation[];
} | {
    action: 'refresh';
    moves: RefreshMove[];
    losses: Invalidation[];
} | {
    action: 'retire';
    cause: PolicyLoss;
};
export interface UseDocument {
    revision: number;
    workspace: string;
    changes: readonly Change[];
    schemaVersion?: 2 | 3;
    legacyRevision?: number;
    v2Revision?: number;
}
export declare function methodName(value: unknown): string;
/** A declaration belongs to exactly one use. It neither grants access nor opens the named uses. */
export declare function requiredMethods(value: unknown): string[];
export declare function reference(value: unknown): string;
export declare function reason(value: unknown): string;
export type Opening = Extract<Change, {
    use: Use;
}>;
type Closure = {
    state: 'ended';
    closedRevision: number;
    endOperationId: string;
} | {
    state: 'invalidated';
    closedRevision: number;
    cause: Loss;
};
type Entry = {
    use: Use;
    operationId: string;
    openedRevision: number;
};
/** Validate only the proposed opening. Full serialization and replay are reserved for a real durable write. */
export declare function prepareOpening(row: UseDocument, change: Opening): Opening;
export declare const parseUseDocument: (value: unknown) => UseDocument;
export declare function endedAfter(row: UseDocument, skill: string, checkpoint: number): boolean | 0 | undefined;
export declare function retiredAt(row: UseDocument): number;
export declare function project(row: UseDocument, seen?: number, upcoming?: Opening): {
    active: Map<string, Use>;
    closed: {
        size: number;
        get: (id: string) => Closure | undefined;
    };
    required: string[];
    exits: Map<string, Closure>;
    refreshedAt: number;
    remainingMoves: number;
    opening: (id: string) => Entry | undefined;
};
export type UseWrite = {
    operationId: string;
    expectedRevision: number;
} & ({
    action: 'select';
    skill: string;
    reason: string;
    required?: string[];
} | {
    action: 'add';
    useId: string;
    reason: string;
    required?: string[];
} | {
    action: 'end';
    useId: string;
});
/** Lookup first, then apply the current revision fence only to a missing operation. */
export declare function useOperation(row: UseDocument, operationId: string, replay?: UseWrite): {
    status: "not-found";
    revision: number;
} | {
    readonly remaining?: {
        useId: string;
    }[];
    readonly remainingCount?: number;
    readonly cause?: Loss;
    readonly status: "ended" | "selected" | "added";
    readonly operationId: string;
    readonly appliedRevision: number;
    readonly revision: number;
    readonly use: Use;
    readonly current: "active" | "ended" | "invalidated";
};
export declare function usePage(row: UseDocument, state: 'active' | 'closed', offset?: number): {
    status: string;
    revision: number;
    uses: ({
        state: "ended";
        closedRevision: number;
        endOperationId: string;
        operationId: string;
        openedRevision: number;
        source: string;
        version: string;
        kind: "workflow" | "ordinary";
        useId: string;
        skill: string;
        reason: string;
        required?: string[];
    } | {
        state: "invalidated";
        closedRevision: number;
        cause: Loss;
        operationId: string;
        openedRevision: number;
        source: string;
        version: string;
        kind: "workflow" | "ordinary";
        useId: string;
        skill: string;
        reason: string;
        required?: string[];
    } | {
        state: "active";
        operationId: string;
        openedRevision: number;
        source: string;
        version: string;
        kind: "workflow" | "ordinary";
        useId: string;
        skill: string;
        reason: string;
        required?: string[];
    })[];
    nextOffset: number | null;
};
export declare class UseStore extends PersonalStore<UseDocument> {
    constructor(table: PersonalTable<UseDocument>);
    hasContext(key: string): boolean;
    read(key: string): Promise<{
        write({ workspace, changes }: Omit<UseDocument, "revision">): Promise<UseDocument>;
        value: UseDocument;
        current: () => boolean;
    }>;
    impact(visible: ReadonlySet<string>, disabled: Disabled): {
        uses: ActiveUseCount[];
        incomplete: boolean;
        cleanup: "unknown";
    } | {
        uses: ActiveUseCount[];
        incomplete: boolean;
        cleanup: "pending" | "confirmed";
    };
    revoke(disabled: Disabled): Promise<void>;
    protected retire(row: UseDocument, disabled: ((workspace: string) => boolean) & {
        policy?: Disabled;
    }): {
        workspace: string;
        changes: Change[];
    } | undefined;
}
export {};
