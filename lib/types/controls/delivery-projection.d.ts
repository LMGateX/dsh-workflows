export declare const simple: (x: unknown, name: string) => string;
export declare const segment: (x: unknown) => string;
declare const required: readonly ["batch", "groups", "items", "publication", "sequence", "node", "stage", "id"];
declare const optional: readonly ["target", "title", "owner", "reason"];
declare const names: readonly ["idle", "inProgress", "completed", "transfer", "hold", "lift", "label", "ignore"];
type States = Readonly<Record<typeof names[number], readonly string[]>>;
export type DeliveryProjection = Readonly<Record<typeof required[number], string>> & Readonly<Partial<Record<typeof optional[number], string>>> & {
    readonly states: States;
};
export declare function parseProjection(value: unknown): DeliveryProjection;
type ObjectData = Record<string, unknown>;
export declare function displayValue(value: unknown): string | null;
export declare function projectDelivery(doc: ObjectData, batch: string, rule: DeliveryProjection, wire?: {
    newestFirst: boolean;
    idPrefix: string;
}): {
    rows: {
        node: string;
        title: string | null;
        owner: string | null;
        stage: string;
        status: "idle" | "inProgress" | "completed" | "reference" | "blocked";
        reason: string | null;
    }[];
    progress: {
        completed: number;
        inProgress: number;
        blocked: number;
    } | null;
    revision: number;
};
export {};
