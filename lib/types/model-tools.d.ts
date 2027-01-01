import type { RuntimeFacade } from './host.js';
import type { InstrumentScope } from './controls/instruments.js';
import type { InstrumentInstance } from './controls/state.js';
import type { HostCaller } from './controls/remote-contract.js';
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
export declare function sourceVersion(value: unknown): string;
/** A persisted program diagnostic can contain arbitrary backend text; do not inspect its
 * wording or redact authored fields on the surrounding record. */
export declare function modelBackendDiagnostic<T extends object>(value: T): T;
export declare function createModelTools(runtime: RuntimeFacade): {
    identity: (caller: HostCaller, signal: AbortSignal) => Promise<ModelIdentity>;
    project: (name: string, who: ModelIdentity, raw: Record<string, unknown>, result: unknown, signal: AbortSignal) => Promise<Record<string, unknown> | ({
        instance: InstrumentInstance;
        sessionId: string;
        scope: {
            kind: "coordinator" | "assigned";
        };
    } & {
        documentKind: {};
    } & {
        schemaVersion: 2;
        representationVersion: number;
        kind: import("./controls/model-output.js").ModelKind;
    }) | ({
        instance: InstrumentInstance;
        sessionId: string;
        scope: {
            kind: "coordinator" | "assigned";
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
        };
    } & {
        recommendations: {
            [k: string]: unknown;
        }[];
        next: {
            [k: string]: unknown;
        } | null;
    } & {
        schemaVersion: 2;
        representationVersion: number;
        kind: import("./controls/model-output.js").ModelKind;
    }) | ({
        instance: InstrumentInstance;
        sessionId: string;
        scope: {
            kind: "coordinator" | "assigned";
        };
    } & {
        status: string;
        replayed: unknown;
        receipt: {
            [k: string]: unknown;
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
        };
    } & {
        diagnostic: string;
        replayed?: boolean;
        appliedRevision?: number;
        projection: string;
        effect: string;
        commit: string;
        status?: string;
        action: unknown;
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
        };
    } & {
        omittedOptional: boolean;
        projected: boolean;
    } & {
        schemaVersion: 2;
        representationVersion: number;
        kind: import("./controls/model-output.js").ModelKind;
    });
};
