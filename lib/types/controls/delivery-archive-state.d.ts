export type Mode = 'archive' | 'restore' | 'allow' | 'auto';
export interface Key {
    itemId: string;
    version: string;
}
export interface Row extends Key {
    seq: number;
    revision: number;
    operationId?: string;
    progress?: {
        count: number;
        rounds: number;
        end: number;
        proof: string;
    };
    status: 'protected' | 'ready' | 'applied' | 'conflict';
    reason?: string;
}
export interface Batch {
    batchId: string;
    requestHash: string;
    scope: string;
    operationId: string;
    mode: Mode;
    reason: string;
    end: number;
    rows: Row[];
}
export interface ArchiveState {
    batches: Batch[];
    enabledFor?: string;
}
export declare const token: (x: unknown) => x is string;
export declare const text: (x: unknown) => x is string;
export declare const only: (v: object, ...keys: string[]) => boolean;
export declare const key: (v: Key) => string;
export declare function latest(archive?: ArchiveState): Map<string, {
    batch: Batch;
    row: Row;
}>;
export declare function summary(batch: Batch): {
    batchId: string;
    mode: Mode;
    reason: string;
    total: number;
    protected: number;
    applied: number;
    conflicts: number;
    remaining: number;
};
export declare function freezeBatch(batch: Omit<Batch, 'batchId'>): Batch;
export declare function progressAt(batchId: string, row: Key, count: number, rounds: number, end: number): {
    count: number;
    rounds: number;
    end: number;
    proof: string;
};
export declare function threshold(progress: NonNullable<Row['progress']>): boolean;
export declare function validateArchive(value: unknown): value is ArchiveState;
type Receipt = {
    schemaVersion: 2;
    representationVersion: 2;
    kind: 'receipt';
    operationId: string;
} & ({
    action: 'archivePreview' | 'archiveCommit';
} & ReturnType<typeof summary> | {
    action: 'archiveAuto';
    enabled: boolean;
    scope: string;
});
export declare function parseArchiveReceipt(value: unknown, operationId: string): Receipt;
export declare function archiveRevisions(archive: ArchiveState): {
    itemId: string;
    version: string;
    stateRevision: number;
    operationId: string;
}[];
export {};
