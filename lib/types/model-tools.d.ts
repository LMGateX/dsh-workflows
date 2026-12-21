import type { ModelBinding } from './controls/model-output.js';
import type { RuntimeFacade } from './host.js';
import type { InstrumentScope } from './controls/instruments.js';
import type { InstrumentInstance } from './controls/state.js';
import type { HostCaller } from './controls/remote-contract.js';
import type { HistoryRow } from './controls/history.js';
import type { ToolSelection } from './controls/policy.js';
declare const decisionTool = "workflows_decision";
declare const recordTool = "workflows_record";
type BodyTool = NonNullable<ModelBinding['detailTool']> | typeof recordTool;
type ContentTool = Exclude<BodyTool, typeof recordTool | typeof decisionTool>;
export declare function isContentTool(name: string): name is ContentTool;
export declare function modelDiagnosticCode(error: unknown, fallback: string): string;
/** Only use for errors crossing a plugin model tool boundary, after checking the exact signal. */
export declare function modelAdapterError(error: unknown): Error;
/** Plugin-private model seam. Sources contain one authorized current object, never a document. */
export interface ModelIdentity {
    readonly instance: InstrumentInstance;
    readonly caller: HostCaller;
    readonly sessionId: string;
    readonly scope: InstrumentScope;
}
/** Called inside the runtime history effect, after reauthorizing the scoped immutable cut. */
export type ModelHistoryProjector = (identity: ModelIdentity, result: unknown, sources: readonly HistoryRow[]) => unknown;
export interface ModelSource {
    readonly domain: string;
    readonly key: string;
    readonly sourceVersion: string;
    readonly value: unknown;
}
export interface ModelRow extends ModelSource {
    readonly recordId: string;
    readonly workflowId?: string;
    readonly durable: boolean;
    readonly preview: Readonly<Record<string, unknown>>;
}
export interface ModelCollection {
    readonly rows: readonly ModelRow[];
    readonly version: string;
    readonly coverage: 'current' | 'restricted' | 'unknown' | 'not-recorded';
    readonly reason?: string;
}
export interface ModelCurrent extends ModelIdentity {
    readonly policy: unknown;
    readonly revisions: Readonly<Record<string, number | null>>;
    readonly records: Readonly<Record<string, unknown>> | null;
    readonly windows: Readonly<Record<string, unknown>> | null;
    readonly nativeCount: unknown;
    readonly collections: Readonly<Record<string, ModelCollection>>;
}
export declare function sourceKey(domain: string, ...ids: readonly unknown[]): string;
export declare function sourceVersion(value: unknown): string;
export declare function modelSource(domain: string, ids: readonly unknown[], version: number | string, value: unknown): ModelSource;
/** A persisted program diagnostic can contain arbitrary backend text; do not inspect its
 * wording or redact authored fields on the surrounding record. */
export declare function modelBackendDiagnostic<T extends object>(value: T): T;
export declare function modelObservationDiagnostic<T extends object>(value: T): T;
/** One model adapter per Host mount; all tools share these stateless authenticated selectors. */
export declare function createModelTools(runtime: RuntimeFacade): {
    withTools: <T>(tools: ToolSelection, run: () => Promise<T>) => Promise<T>;
    content: (name: string, caller: HostCaller, request: Record<string, unknown>, signal: AbortSignal) => Promise<Record<string, unknown>>;
    identity: (caller: HostCaller, signal: AbortSignal) => Promise<ModelIdentity>;
    current: (caller: HostCaller, rawQuery: unknown, signal: AbortSignal, admitted?: ModelIdentity) => Promise<(({
        instance: InstrumentInstance;
        sessionId: string;
        scope: {
            kind: "coordinator" | "assigned";
            workflowId?: never;
            ticketCount?: never;
            fingerprint?: never;
        };
    } | {
        instance: InstrumentInstance;
        sessionId: string;
        scope: {
            readonly kind: "coordinator";
        } | {
            kind: "assigned";
            workflowId: string | null;
            ticketCount: number;
            fingerprint: string;
        };
    }) & {
        sourceVersion: string;
        rows: ({
            detail: {
                tool: string;
                action: string;
                locator: string;
            };
            sourceVersion: string;
            workflowId?: string;
            recordId: string;
        } | {
            observation: {
                recordId: string;
                coverage: string;
            };
            sourceVersion: string;
            workflowId?: string;
            recordId: string;
        })[];
        shown: number;
        total: number | null;
        more: boolean | null;
        nextCursor: string | null;
        next: {
            tool: string;
            request: {
                action: string;
                query: {
                    limit: number;
                    cursor: string;
                    recordId?: string;
                    workflowId?: string;
                    kind: string;
                };
            };
        } | null;
        query: {
            recordId?: string;
            workflowId?: string;
            kind: string;
        };
        coverage: "unknown" | "current" | "not-recorded" | "restricted";
    } & {
        schemaVersion: 2;
        representationVersion: number;
        kind: import("./controls/model-output.js").ModelKind;
    }) | (({
        instance: InstrumentInstance;
        sessionId: string;
        scope: {
            kind: "coordinator" | "assigned";
            workflowId?: never;
            ticketCount?: never;
            fingerprint?: never;
        };
    } | {
        instance: InstrumentInstance;
        sessionId: string;
        scope: {
            readonly kind: "coordinator";
        } | {
            kind: "assigned";
            workflowId: string | null;
            ticketCount: number;
            fingerprint: string;
        };
    }) & (({
        revisions: Readonly<Record<string, number | null>>;
        policy: {
            configurationRevision: unknown;
            workspaceVerified: unknown;
            extensionEnabled: unknown;
            workspaceEnabled: unknown;
            features: unknown;
            windows: unknown;
            pendingDecisions: unknown;
            sources: unknown;
            detail: {
                tool: string;
                action: string;
                locator: string;
            };
        };
        records: Readonly<Record<string, unknown>> | null;
        windows: Readonly<Record<string, unknown>> | null;
        nativeCount: unknown;
        collections: {
            [k: string]: {
                query: {
                    tool: string;
                    action: string;
                    query: {
                        kind: string;
                        limit: number;
                    };
                } | null;
                counts?: {
                    [k: string]: number;
                };
                rows: {
                    recordId: string;
                }[];
                shown: number;
                total: number | null;
                more: boolean;
                coverage: "unknown" | "current" | "not-recorded" | "restricted";
            };
        };
        scopeDetail?: never;
    } | {
        revisions: Readonly<Record<string, number | null>>;
        policy: {
            configurationRevision: unknown;
            workspaceVerified: unknown;
            extensionEnabled: unknown;
            workspaceEnabled: unknown;
            features: unknown;
            windows: unknown;
            pendingDecisions: unknown;
            sources: unknown;
            detail: {
                tool: string;
                action: string;
                locator: string;
            };
        };
        records: Readonly<Record<string, unknown>> | null;
        windows: Readonly<Record<string, unknown>> | null;
        nativeCount: unknown;
        collections: {
            [k: string]: {
                query: {
                    tool: string;
                    action: string;
                    query: {
                        kind: string;
                        limit: number;
                    };
                } | null;
                counts?: {
                    [k: string]: number;
                };
                rows: {
                    recordId: string;
                }[];
                shown: number;
                total: number | null;
                more: boolean;
                coverage: "unknown" | "current" | "not-recorded" | "restricted";
            };
        };
        scopeDetail: {
            tool: string;
            action: string;
            locator: string;
        };
    }) & {
        schemaVersion: 2;
        representationVersion: number;
        kind: import("./controls/model-output.js").ModelKind;
    }))>;
    decisions: (caller: HostCaller, rawQuery: unknown, signal: AbortSignal, admitted?: ModelIdentity) => Promise<({
        instance: InstrumentInstance;
        sessionId: string;
        scope: {
            kind: "coordinator" | "assigned";
            workflowId?: never;
            ticketCount?: never;
            fingerprint?: never;
        };
    } | {
        instance: InstrumentInstance;
        sessionId: string;
        scope: {
            readonly kind: "coordinator";
        } | {
            kind: "assigned";
            workflowId: string | null;
            ticketCount: number;
            fingerprint: string;
        };
    }) & {
        sourceVersion: string;
        rows: ({
            detail: {
                tool: string;
                action: string;
                locator: string;
            };
            sourceVersion: string;
            workflowId?: string;
            recordId: string;
        } | {
            observation: {
                recordId: string;
                coverage: string;
            };
            sourceVersion: string;
            workflowId?: string;
            recordId: string;
        })[];
        shown: number;
        total: number | null;
        more: boolean | null;
        nextCursor: string | null;
        next: {
            tool: string;
            request: {
                action: string;
                query: {
                    limit: number;
                    cursor: string;
                    recordId?: string;
                    workflowId?: string;
                    kind: string;
                };
            };
        } | null;
        query: {
            recordId?: string;
            workflowId?: string;
            kind: string;
        };
        coverage: "unknown" | "current" | "not-recorded" | "restricted";
    } & {
        schemaVersion: 2;
        representationVersion: number;
        kind: import("./controls/model-output.js").ModelKind;
    }>;
    detail: (caller: HostCaller, request: Record<string, unknown>, signal: AbortSignal, decisionOnly?: boolean) => Promise<Record<string, unknown>>;
    worktrees: (admitted: ModelIdentity, rawQuery: unknown, signal: AbortSignal) => Promise<(({
        instance: InstrumentInstance;
        sessionId: string;
        scope: {
            kind: "coordinator" | "assigned";
            workflowId?: never;
            ticketCount?: never;
            fingerprint?: never;
        };
    } | {
        instance: InstrumentInstance;
        sessionId: string;
        scope: {
            readonly kind: "coordinator";
        } | {
            kind: "assigned";
            workflowId: string | null;
            ticketCount: number;
            fingerprint: string;
        };
    }) & {
        sourceVersion: string;
        rows: ({
            detail: {
                tool: string;
                action: string;
                locator: string;
            };
            sourceVersion: string;
            workflowId?: string;
            recordId: string;
        } | {
            observation: {
                recordId: string;
                coverage: string;
            };
            sourceVersion: string;
            workflowId?: string;
            recordId: string;
        })[];
        shown: number;
        total: number | null;
        more: boolean | null;
        nextCursor: string | null;
        next: {
            tool: string;
            request: {
                action: string;
                query: {
                    limit: number;
                    cursor: string;
                    recordId?: string;
                    workflowId?: string;
                    kind: string;
                };
            };
        } | null;
        query: {
            recordId?: string;
            workflowId?: string;
            kind: string;
        };
        coverage: "unknown" | "current" | "not-recorded" | "restricted";
    } & {
        schemaVersion: 2;
        representationVersion: number;
        kind: import("./controls/model-output.js").ModelKind;
    }) | (({
        instance: InstrumentInstance;
        sessionId: string;
        scope: {
            kind: "coordinator" | "assigned";
            workflowId?: never;
            ticketCount?: never;
            fingerprint?: never;
        };
    } | {
        instance: InstrumentInstance;
        sessionId: string;
        scope: {
            readonly kind: "coordinator";
        } | {
            kind: "assigned";
            workflowId: string | null;
            ticketCount: number;
            fingerprint: string;
        };
    }) & {
        collections: {
            [k: string]: {
                shown: number;
                total: number | null;
                more: boolean;
                coverage: "unknown" | "current" | "not-recorded" | "restricted";
                query: {
                    tool: string;
                    action: string;
                    query: {
                        kind: string;
                        limit: number;
                    };
                };
            };
        };
        note: string;
    } & {
        schemaVersion: 2;
        representationVersion: number;
        kind: import("./controls/model-output.js").ModelKind;
    })>;
    readPolicy: (admitted: ModelIdentity, rawQuery: unknown, signal: AbortSignal, read: () => Promise<unknown>) => Promise<(({
        instance: InstrumentInstance;
        sessionId: string;
        scope: {
            kind: "coordinator" | "assigned";
            workflowId?: never;
            ticketCount?: never;
            fingerprint?: never;
        };
    } | {
        instance: InstrumentInstance;
        sessionId: string;
        scope: {
            readonly kind: "coordinator";
        } | {
            kind: "assigned";
            workflowId: string | null;
            ticketCount: number;
            fingerprint: string;
        };
    }) & {
        sourceVersion: string;
        rows: ({
            detail: {
                tool: string;
                action: string;
                locator: string;
            };
            sourceVersion: string;
            workflowId?: string;
            recordId: string;
        } | {
            observation: {
                recordId: string;
                coverage: string;
            };
            sourceVersion: string;
            workflowId?: string;
            recordId: string;
        })[];
        shown: number;
        total: number | null;
        more: boolean | null;
        nextCursor: string | null;
        next: {
            tool: string;
            request: {
                action: string;
                query: {
                    limit: number;
                    cursor: string;
                    recordId?: string;
                    workflowId?: string;
                    kind: string;
                };
            };
        } | null;
        query: {
            recordId?: string;
            workflowId?: string;
            kind: string;
        };
        coverage: "unknown" | "current" | "not-recorded" | "restricted";
    } & {
        schemaVersion: 2;
        representationVersion: number;
        kind: import("./controls/model-output.js").ModelKind;
    }) | (({
        instance: InstrumentInstance;
        sessionId: string;
        scope: {
            kind: "coordinator" | "assigned";
            workflowId?: never;
            ticketCount?: never;
            fingerprint?: never;
        };
    } | {
        instance: InstrumentInstance;
        sessionId: string;
        scope: {
            readonly kind: "coordinator";
        } | {
            kind: "assigned";
            workflowId: string | null;
            ticketCount: number;
            fingerprint: string;
        };
    }) & {
        collections: {
            [k: string]: {
                shown: number;
                total: number;
                more: boolean;
                query: {
                    tool: string;
                    action: string;
                    query: {
                        kind: string;
                        limit: number;
                    };
                };
            };
        };
        revision: unknown;
        extensionEnabled: unknown;
        completeIntent: boolean;
        reconstruction: {
            revision: unknown;
            steps: string;
        };
    } & {
        schemaVersion: 2;
        representationVersion: number;
        kind: import("./controls/model-output.js").ModelKind;
    })>;
    history: (who: ModelIdentity, raw: Record<string, unknown>, result: unknown, sources: readonly HistoryRow[], signal: AbortSignal) => {
        rows: Record<string, unknown>[];
        instance: InstrumentInstance;
        sessionId: string;
        scope: {
            kind: "coordinator" | "assigned";
            workflowId?: never;
            ticketCount?: never;
            fingerprint?: never;
        };
        cut: unknown;
        total: unknown;
        more: boolean;
        nextCursor: {} | null;
        revision: unknown;
        coverage: unknown;
        notRecorded: unknown;
        sourceRevisions: unknown;
        sourceRefresh: Record<string, unknown>;
        shown: number;
        next: {
            tool: string;
            request: {
                action: string;
                query: {
                    cursor: {};
                };
                historyIds?: never;
            };
        } | {
            tool: string;
            request: {
                action: string;
                historyIds: unknown[];
                query?: never;
            };
        } | null;
        schemaVersion: 2;
        representationVersion: number;
        kind: import("./controls/model-output.js").ModelKind;
    } | {
        rows: Record<string, unknown>[];
        instance: InstrumentInstance;
        sessionId: string;
        scope: {
            kind: "coordinator" | "assigned";
            workflowId?: never;
            ticketCount?: never;
            fingerprint?: never;
        };
        missingHistoryIds: unknown;
        remainingHistoryIds: unknown[];
        revision: unknown;
        coverage: unknown;
        notRecorded: unknown;
        sourceRevisions: unknown;
        sourceRefresh: Record<string, unknown>;
        shown: number;
        next: {
            tool: string;
            request: {
                action: string;
                query: {
                    cursor: {};
                };
                historyIds?: never;
            };
        } | {
            tool: string;
            request: {
                action: string;
                historyIds: unknown[];
                query?: never;
            };
        } | null;
        schemaVersion: 2;
        representationVersion: number;
        kind: import("./controls/model-output.js").ModelKind;
    } | {
        rows: Record<string, unknown>[];
        instance: InstrumentInstance;
        sessionId: string;
        scope: {
            readonly kind: "coordinator";
        } | {
            kind: "assigned";
            workflowId: string | null;
            ticketCount: number;
            fingerprint: string;
        };
        cut: unknown;
        total: unknown;
        more: boolean;
        nextCursor: {} | null;
        revision: unknown;
        coverage: unknown;
        notRecorded: unknown;
        sourceRevisions: unknown;
        sourceRefresh: Record<string, unknown>;
        shown: number;
        next: {
            tool: string;
            request: {
                action: string;
                query: {
                    cursor: {};
                };
                historyIds?: never;
            };
        } | {
            tool: string;
            request: {
                action: string;
                historyIds: unknown[];
                query?: never;
            };
        } | null;
        schemaVersion: 2;
        representationVersion: number;
        kind: import("./controls/model-output.js").ModelKind;
    } | {
        rows: Record<string, unknown>[];
        instance: InstrumentInstance;
        sessionId: string;
        scope: {
            readonly kind: "coordinator";
        } | {
            kind: "assigned";
            workflowId: string | null;
            ticketCount: number;
            fingerprint: string;
        };
        missingHistoryIds: unknown;
        remainingHistoryIds: unknown[];
        revision: unknown;
        coverage: unknown;
        notRecorded: unknown;
        sourceRevisions: unknown;
        sourceRefresh: Record<string, unknown>;
        shown: number;
        next: {
            tool: string;
            request: {
                action: string;
                query: {
                    cursor: {};
                };
                historyIds?: never;
            };
        } | {
            tool: string;
            request: {
                action: string;
                historyIds: unknown[];
                query?: never;
            };
        } | null;
        schemaVersion: 2;
        representationVersion: number;
        kind: import("./controls/model-output.js").ModelKind;
    };
    project: (name: string, who: ModelIdentity, raw: Record<string, unknown>, result: unknown, signal: AbortSignal) => Promise<unknown>;
    audit: (admitted: ModelIdentity, rawQuery: unknown, signal: AbortSignal, read: () => Promise<unknown>) => Promise<(({
        instance: InstrumentInstance;
        sessionId: string;
        scope: {
            kind: "coordinator" | "assigned";
            workflowId?: never;
            ticketCount?: never;
            fingerprint?: never;
        };
    } | {
        instance: InstrumentInstance;
        sessionId: string;
        scope: {
            readonly kind: "coordinator";
        } | {
            kind: "assigned";
            workflowId: string | null;
            ticketCount: number;
            fingerprint: string;
        };
    }) & {
        sourceVersion: string;
        rows: ({
            detail: {
                tool: string;
                action: string;
                locator: string;
            };
            sourceVersion: string;
            workflowId?: string;
            recordId: string;
        } | {
            observation: {
                recordId: string;
                coverage: string;
            };
            sourceVersion: string;
            workflowId?: string;
            recordId: string;
        })[];
        shown: number;
        total: number | null;
        more: boolean | null;
        nextCursor: string | null;
        next: {
            tool: string;
            request: {
                action: string;
                query: {
                    limit: number;
                    cursor: string;
                    recordId?: string;
                    workflowId?: string;
                    kind: string;
                };
            };
        } | null;
        query: {
            recordId?: string;
            workflowId?: string;
            kind: string;
        };
        coverage: "unknown" | "current" | "not-recorded" | "restricted";
    } & {
        schemaVersion: 2;
        representationVersion: number;
        kind: import("./controls/model-output.js").ModelKind;
    }) | (({
        instance: InstrumentInstance;
        sessionId: string;
        scope: {
            kind: "coordinator" | "assigned";
            workflowId?: never;
            ticketCount?: never;
            fingerprint?: never;
        };
    } | {
        instance: InstrumentInstance;
        sessionId: string;
        scope: {
            readonly kind: "coordinator";
        } | {
            kind: "assigned";
            workflowId: string | null;
            ticketCount: number;
            fingerprint: string;
        };
    }) & {
        generatedAt: unknown;
        coverage: Record<string, unknown>;
        summary: {
            [x: string]: unknown;
        };
        collections: {
            episode: {
                shown: number;
                total: number | null;
                more: boolean | null;
                coverage: "unknown" | "current" | "not-recorded" | "restricted";
                reason: string | null;
                source: Record<string, unknown>;
                query: {
                    tool: string;
                    action: string;
                    query: {
                        kind: string;
                        limit: number;
                    };
                } | null;
            };
            session: {
                shown: number;
                total: number;
                ownerSessions: unknown;
                source: {};
                coverage: string;
                more: boolean;
                query: {
                    tool: string;
                    action: string;
                    query: {
                        kind: string;
                        limit: number;
                    };
                };
            };
        };
    } & {
        schemaVersion: 2;
        representationVersion: number;
        kind: import("./controls/model-output.js").ModelKind;
    })>;
    finish: (value: unknown, name: string, raw: Record<string, unknown>) => Record<string, unknown>;
    projectionFailure: (name: string, who: ModelIdentity, raw: Record<string, unknown>, result: unknown, error: unknown) => ({
        instance: InstrumentInstance;
        sessionId: string;
        scope: {
            kind: "coordinator" | "assigned";
            workflowId?: never;
            ticketCount?: never;
            fingerprint?: never;
        };
    } & {
        omittedOptional: boolean;
        projected: boolean;
    } & {
        schemaVersion: 2;
        representationVersion: number;
        kind: import("./controls/model-output.js").ModelKind;
    }) | ({
        instance: InstrumentInstance;
        sessionId: string;
        scope: {
            readonly kind: "coordinator";
        } | {
            kind: "assigned";
            workflowId: string | null;
            ticketCount: number;
            fingerprint: string;
        };
    } & {
        omittedOptional: boolean;
        projected: boolean;
    } & {
        schemaVersion: 2;
        representationVersion: number;
        kind: import("./controls/model-output.js").ModelKind;
    }) | ({
        instance: InstrumentInstance;
        sessionId: string;
        scope: {
            kind: "coordinator" | "assigned";
            workflowId?: never;
            ticketCount?: never;
            fingerprint?: never;
        };
    } & {
        historyCapture: {
            status: "failed" | "recorded";
            diagnostic: string | null;
        };
        action: string;
        operationId: unknown;
    } & {
        schemaVersion: 2;
        representationVersion: number;
        kind: import("./controls/model-output.js").ModelKind;
    }) | ({
        instance: InstrumentInstance;
        sessionId: string;
        scope: {
            kind: "coordinator" | "assigned";
            workflowId?: never;
            ticketCount?: never;
            fingerprint?: never;
        };
    } & {
        historyCapture?: never;
        action: string;
        operationId: unknown;
    } & {
        schemaVersion: 2;
        representationVersion: number;
        kind: import("./controls/model-output.js").ModelKind;
    }) | ({
        instance: InstrumentInstance;
        sessionId: string;
        scope: {
            readonly kind: "coordinator";
        } | {
            kind: "assigned";
            workflowId: string | null;
            ticketCount: number;
            fingerprint: string;
        };
    } & {
        historyCapture: {
            status: "failed" | "recorded";
            diagnostic: string | null;
        };
        action: string;
        operationId: unknown;
    } & {
        schemaVersion: 2;
        representationVersion: number;
        kind: import("./controls/model-output.js").ModelKind;
    }) | ({
        instance: InstrumentInstance;
        sessionId: string;
        scope: {
            readonly kind: "coordinator";
        } | {
            kind: "assigned";
            workflowId: string | null;
            ticketCount: number;
            fingerprint: string;
        };
    } & {
        historyCapture?: never;
        action: string;
        operationId: unknown;
    } & {
        schemaVersion: 2;
        representationVersion: number;
        kind: import("./controls/model-output.js").ModelKind;
    }) | ({
        instance: InstrumentInstance;
        sessionId: string;
        scope: {
            kind: "coordinator" | "assigned";
            workflowId?: never;
            ticketCount?: never;
            fingerprint?: never;
        };
    } & Record<string, unknown> & {
        schemaVersion: 2;
        representationVersion: number;
        kind: import("./controls/model-output.js").ModelKind;
    }) | ({
        instance: InstrumentInstance;
        sessionId: string;
        scope: {
            readonly kind: "coordinator";
        } | {
            kind: "assigned";
            workflowId: string | null;
            ticketCount: number;
            fingerprint: string;
        };
    } & Record<string, unknown> & {
        schemaVersion: 2;
        representationVersion: number;
        kind: import("./controls/model-output.js").ModelKind;
    }) | ({
        instance: InstrumentInstance;
        sessionId: string;
        scope: {
            kind: "coordinator" | "assigned";
            workflowId?: never;
            ticketCount?: never;
            fingerprint?: never;
        };
    } & {
        diagnostic: string;
        replayed?: boolean;
        appliedRevision?: number;
        action: unknown;
        operationId: unknown;
        projection: string;
        effect: string;
        commit: string;
    } & {
        schemaVersion: 2;
        representationVersion: number;
        kind: import("./controls/model-output.js").ModelKind;
    }) | ({
        instance: InstrumentInstance;
        sessionId: string;
        scope: {
            readonly kind: "coordinator";
        } | {
            kind: "assigned";
            workflowId: string | null;
            ticketCount: number;
            fingerprint: string;
        };
    } & {
        diagnostic: string;
        replayed?: boolean;
        appliedRevision?: number;
        action: unknown;
        operationId: unknown;
        projection: string;
        effect: string;
        commit: string;
    } & {
        schemaVersion: 2;
        representationVersion: number;
        kind: import("./controls/model-output.js").ModelKind;
    });
    setAuditReader(reader: ((caller: HostCaller, signal: AbortSignal) => Promise<unknown>) | undefined): void;
};
export {};
