import type { DeliveryMapping, DeliveryProgress, DeliveryRow } from './delivery-map-source.js';
import type { InstrumentInstance } from './state.js';
import { type VersionedStorage } from './versioned-storage.js';
export type DeliverySourceReader = (instance: InstrumentInstance, source: string, signal: AbortSignal, preserveBom?: boolean, checkout?: DeliveryMapping['checkout']) => Promise<{
    root: string;
    text: string;
    token?: string;
}>;
export interface DeliveryMapView {
    readonly partial?: DeliveryProgress & {
        readonly total: number;
        readonly unknown: number;
        readonly idle: number;
    };
    readonly mode?: 'control';
    readonly configuration: number;
    readonly used: number | null;
    readonly capacity: number | null;
    readonly progress: DeliveryProgress | null;
    readonly sources: readonly {
        readonly batch: string;
        readonly source: string;
        readonly revision: number | null;
        readonly readAt: number | null;
        readonly status: 'current' | 'stale' | 'unavailable';
        readonly checkout?: DeliveryMapping['checkout'];
        readonly commit?: string;
        readonly issue?: string;
    }[];
    readonly rows: readonly DeliveryRow[];
}
export declare function openDeliveryMap(instance: InstrumentInstance, open: <T extends {
    revision: number;
}>(suffix: string, parse: (raw: unknown) => T) => Promise<VersionedStorage<T>>, read: DeliverySourceReader, signal: AbortSignal, pool?: Pick<import('../compute/pool.js').ComputePool, 'project'>, beforeCommit?: () => Promise<void>, persist?: (write: () => Promise<boolean>) => Promise<boolean>): Promise<{
    readonly active: boolean;
    readonly configuration: number;
    apply: (request: unknown, authorize: () => Promise<void>, human?: boolean) => Promise<{
        action: string;
        operationId: string;
        appliedRevision: number;
        configuration: number;
        replayed: boolean;
    } | {
        commit?: string;
        action: string;
        configuration: number;
        revision: number;
        pin: string;
        ruleVersion: string;
        counts: {
            total: number;
            unknown: number;
            completed: number;
            inProgress: number;
            blocked: number;
            idle: number;
        };
        operationId?: never;
        appliedRevision?: never;
        replayed?: never;
    }>;
    view: (capacity: number | null) => Promise<DeliveryMapView | undefined>;
    taskSources: (capacity?: number | null) => Promise<{
        current: DeliveryMapView | undefined;
        lookup: (workflowId: string, localTicketId: string) => string | undefined;
    }>;
    mapping: (batch: string) => DeliveryMapping | undefined;
    includes: (workflowId: string, localTicketId: string) => boolean;
}>;
/** Agent-facing pages describe only bindings and source health, never GUI facts. */
export declare function mappedPage(current: DeliveryMapView | undefined, configuration: number, request: unknown): {
    configuration: number;
    sources: {
        commit?: string;
        checkout?: Readonly<{
            branch: string;
            read: "working-tree" | "git";
        }>;
        batch: string;
        source: string;
        status: "current" | "stale" | "unavailable";
        revision: number | null;
        readAt: number | null;
    }[];
    version: string;
    next: {
        action: string;
        offset: number;
        version: string;
    } | null;
};
