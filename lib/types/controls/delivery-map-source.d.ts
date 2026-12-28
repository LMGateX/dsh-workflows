/** Selectors are literal keys, optionally the last matching field of one flat event stream. */
export interface DeliveryMapping {
    readonly workflowId: string;
    readonly batch: string;
    readonly source: string;
    readonly section: string;
    readonly key: readonly [string, string];
    readonly rows: string;
    readonly revision: string;
    readonly handles: Readonly<Record<string, string>>;
    readonly display: {
        readonly stage: string;
        readonly title?: string;
        readonly owner?: string;
        readonly reason?: string;
    };
    readonly occupancy: Readonly<Record<'acquire' | 'retain' | 'release' | 'idle' | 'overlay', readonly string[]>>;
    readonly pause?: {
        readonly start: readonly string[];
        readonly end: readonly string[];
        readonly ref: string;
        readonly target: string;
    };
}
export interface DeliveryRow {
    readonly batch: string;
    readonly node: string;
    readonly workflowId: string;
    readonly localTicketId: string;
    readonly status: keyof DeliveryProgress | 'idle';
    readonly stage: string;
    readonly held: boolean;
    readonly owner: string | null;
    readonly title: string | null;
    readonly reason: string | null;
}
export interface DeliveryProgress {
    readonly completed: number;
    readonly inProgress: number;
    readonly blocked: number;
}
export declare const MAX_SOURCE_BYTES: number;
export declare const digest: (text: string) => string;
export declare function pauseRules(mapping: DeliveryMapping, legacy?: boolean): NonNullable<DeliveryMapping['pause']>;
export declare function parseDeliveryMapping(value: unknown): DeliveryMapping;
export declare const handleFor: (map: DeliveryMapping, node: string) => string;
export declare function extractDelivery(text: string, map: DeliveryMapping, legacy?: boolean): {
    rows: DeliveryRow[];
    progress: {
        completed: number;
        inProgress: number;
        blocked: number;
    };
    revision: number;
    hash: string;
};
