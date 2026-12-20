import { PersonalStore, type PersonalTable } from './role-storage.js';
export type Origin = {
    source: string;
    version: string;
    kind: 'workflow' | 'ordinary';
};
export type Use = Origin & {
    useId: string;
    skill: string;
    reason: string;
};
export declare const maxActive = 6;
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
} | {
    action: 'invalidate';
    useIds: string[];
};
export interface UseDocument {
    revision: number;
    workspace: string;
    changes: readonly Change[];
}
export declare function reference(value: unknown): string;
export declare function reason(value: unknown): string;
export declare const parseUseDocument: (value: unknown) => UseDocument;
export declare function project(row: UseDocument): {
    active: Map<string, Use>;
    closed: Map<string, {
        state: "ended" | "invalidated";
        closedRevision: number;
        endOperationId?: string;
    }>;
};
export declare class UseStore extends PersonalStore<UseDocument> {
    constructor(table: PersonalTable<UseDocument>);
    hasContext(key: string): boolean;
    protected retire(row: UseDocument, disabled: (workspace: string) => boolean): {
        workspace: string;
        changes: Change[];
    } | undefined;
}
