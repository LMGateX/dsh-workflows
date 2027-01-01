import { type VersionedStorage } from './versioned-storage.js';
import type { InstrumentInstance } from './state.js';
import type { DeliverySourceReader } from './delivery-map.js';
import { type DecisionMapping, type DecisionMapRow } from './decision-map-source.js';
import type { DecisionDirectoryReader } from './decision-directory.js';
export type { DecisionMapping, DecisionMapRow } from './decision-map-source.js';
interface Source {
    readonly collectionId?: string;
    readonly workflowId: string;
    readonly source: string;
    readonly revision: number | null;
    readonly hash: string | null;
    readonly status: 'current' | 'stale' | 'unavailable';
    readonly readAt: number | null;
}
export interface DecisionMapView {
    readonly configuration: number;
    readonly sources: readonly Source[];
    readonly rows: readonly DecisionMapRow[];
    readonly pending: number | null;
}
export declare function openDecisionMap(instance: InstrumentInstance, open: <T extends {
    revision: number;
}>(suffix: string, parse: (raw: unknown) => T) => Promise<VersionedStorage<T>>, read: DeliverySourceReader, signal: AbortSignal, directory?: DecisionDirectoryReader, consumerBudgetMs?: number): Promise<{
    readonly active: boolean;
    readonly configuration: number;
    apply: (request: unknown, authorize: () => Promise<void>) => Promise<{
        action: string;
        operationId: string;
        appliedRevision: number;
        configuration: number;
        replayed: boolean;
    }>;
    view: (force?: boolean) => Promise<DecisionMapView | undefined>;
    mapping: (workflowId: string) => DecisionMapping | undefined;
}>;
export declare function mappedDecisionsPage(view: DecisionMapView | undefined, configuration: number, request: unknown): {
    configuration: number;
    sources: {
        collectionId?: string;
        workflowId: string;
        source: string;
        revision: number | null;
        status: "current" | "stale" | "unavailable";
        readAt: number | null;
    }[];
    version: string;
    next: {
        action: string;
        kind: string;
        offset: number;
        version: string;
    } | null;
};
