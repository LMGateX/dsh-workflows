import type { DeliveryDocument } from './delivery-store.js';
/** Operator-only export by exact historical handle. No task lookup, live roster,
 * derived status or permission inference. Each page resumes at an event boundary. */
export declare function readEvidence(doc: DeliveryDocument, principal: string, scopeFingerprint: string, raw: Record<string, unknown>): {
    grantRevision: number;
    history: unknown[];
    next: string;
} | {
    grantRevision: number;
    history: unknown[];
    next: null;
};
