import type { DeliveryProgress, DeliveryRow } from './delivery-map-source.js';
import type { InstrumentInstance } from './state.js';
import { type VersionedStorage } from './versioned-storage.js';
export type DeliverySourceReader = (instance: InstrumentInstance, source: string, signal: AbortSignal) => Promise<{
    root: string;
    text: string;
}>;
export interface DeliveryMapView {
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
    }[];
    readonly rows: readonly DeliveryRow[];
}
/** One sidecar per instrument. Persist selectors, identity and a monotonic read barrier only;
 * no copied progress, ticket lease, authorization, plan, time series or business event. */
export declare function openDeliveryMap(instance: InstrumentInstance, open: <T extends {
    revision: number;
}>(suffix: string, parse: (raw: unknown) => T) => Promise<VersionedStorage<T>>, read: DeliverySourceReader, signal: AbortSignal): Promise<{
    active: boolean;
    configuration: number;
    apply: (request: unknown, authorize: () => Promise<void>) => Promise<{
        action: string;
        operationId: string;
        appliedRevision: number;
        configuration: number;
        replayed: boolean;
    }>;
    view: (capacity: number | null) => Promise<DeliveryMapView | undefined>;
    sync: (request: unknown) => Promise<import("./windows.js").TicketWindowCommand>;
    includes: (workflowId: string, localTicketId: string) => boolean;
}>;
export declare function mappedPage(current: DeliveryMapView | undefined, configuration: number, request: unknown): {
    configuration: number;
    sources: readonly {
        readonly batch: string;
        readonly source: string;
        readonly revision: number | null;
        readonly readAt: number | null;
        readonly status: "current" | "stale" | "unavailable";
    }[];
    used: number | null;
    capacity: number | null;
    version: string;
    rows: {
        batch: string;
        node: string;
        workflowId: string;
        localTicketId: string;
        stage: string;
        held: boolean;
        owner: string | null;
        title: string | null;
        reason: string | null;
    }[];
    total: number | null;
    next: {
        action: string;
        offset: number;
        version: string;
    } | null;
};
