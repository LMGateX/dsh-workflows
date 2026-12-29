/** Session and caller binding for inbox and archive page cursors. */
export interface ModelBinding {
    instanceId: string;
    workspaceId: string;
    callerSessionId: string;
    principal: string;
    scopeFingerprint: string;
}
export declare const MODEL_READ_LIMIT = 65536;
export declare const MODEL_RECEIPT_LIMIT = 8192;
export type ModelKind = 'current' | 'page' | 'receipt' | 'detail' | 'error';
export declare class ModelOutputError extends Error {
    readonly code: string;
    readonly reason?: string | undefined;
    constructor(code: string, message: string, reason?: string | undefined);
}
/** Byte-limited code-point prefix; JSON escaping is counted later by modelEnvelope. */
export declare function previewText(text: string, maxBytes?: number): {
    text: string;
    totalBytes: number;
    shownBytes: number;
    truncated: boolean;
};
/** Plugin diagnostics only: do not pass commands, snapshots, or foreign errors here. */
export declare function modelError(code: string, message: string, reason?: string): {
    reason?: string;
    code: string;
    message: string;
} & {
    schemaVersion: 2;
    representationVersion: number;
    kind: ModelKind;
};
/** Required and minimal facts are explicitly selected by the domain Adapter. */
export declare function modelReceipt<I extends object, F extends object>(identity: I, facts: F, optional?: object, minimalFacts?: object): (I & F & {
    schemaVersion: 2;
    representationVersion: number;
    kind: ModelKind;
}) | (I & {
    omittedOptional: boolean;
    projected: boolean;
} & {
    schemaVersion: 2;
    representationVersion: number;
    kind: ModelKind;
});
/** Deterministic JSON for ONE selected authorized source, never a complete runtime result. */
export declare function canonicalJson(value: unknown, signal?: AbortSignal): string;
/** Opaque cursors are bound to this reader and the exact view, not a grant of access. */
export declare function createModelOutput(options?: {
    secret?: Uint8Array;
    mountEpoch?: string;
    representationVersion?: number;
}): {
    pageCursor(binding: ModelBinding, query: unknown, sourceVersion: unknown, lastKey: string): string;
    preparePageCursor: (binding: ModelBinding, query: unknown, cursor: string) => (freshBinding: ModelBinding, sourceVersion: unknown) => string;
    readPageCursor(binding: ModelBinding, query: unknown, sourceVersion: unknown, cursor: string): string;
};
export declare function jsonBytes(value: unknown): number;
/** A final check, never an arbitrary-object truncator or full-result fallback. */
export declare function modelEnvelope<I extends object, P extends object>(kind: ModelKind, identity: I, payload: P, budget?: number): I & P & {
    schemaVersion: 2;
    representationVersion: number;
    kind: ModelKind;
};
