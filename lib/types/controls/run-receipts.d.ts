import { type VersionedStorage } from './versioned-storage.js';
export declare const RUN_RECEIPT_LIMIT = 128;
export interface RunReceiptScope {
    readonly ownerSessionId: string;
    readonly parentSessionId: string;
    readonly sessionId: string;
    readonly policyRevision: number;
}
export interface RunAuthority extends RunReceiptScope {
    readonly ownerCreatedAt: number;
    readonly lineage: string;
    readonly workspace: string;
    readonly instance: string;
    readonly modeEpoch: number;
}
export interface RunEdge {
    readonly kind: 'start' | 'end';
    readonly sessionId: string;
    readonly parentSessionId: string;
    readonly runId: string;
    readonly provider: string;
    readonly outcome?: string;
}
export interface RunReceipt {
    readonly runId: string;
    readonly provider: string;
    /** Commit sequence of the observed subagent/start and subagent/end, never turn numbers. */
    readonly start: number | null;
    readonly end: number | null;
    readonly outcome: string | null;
    readonly conflict: boolean;
}
interface Cursor {
    readonly scope: string;
    readonly sequence: number;
}
export interface RunReceiptQuery {
    readonly sessionId: string;
    readonly runId?: string;
    readonly after?: Cursor;
    /** Join only observations already captured for this session. Never wait for a future end. */
    readonly wait?: boolean;
}
export interface RunReceiptPage {
    readonly coverage: 'observed-only';
    readonly status: 'pending' | 'gap' | 'observed';
    readonly scope: RunReceiptScope;
    readonly gaps: readonly string[];
    readonly rows: readonly RunReceipt[];
    readonly cursor: Cursor | null;
    readonly more: boolean;
}
interface Entry extends RunReceipt {
    readonly binding: string;
    readonly mount: string;
    readonly changed: number;
}
interface Journal {
    readonly revision: number;
    readonly retiredThrough: number;
    readonly entries: readonly Entry[];
}
interface Access {
    readonly scope: RunAuthority;
    valid(): boolean;
}
interface Reader {
    readonly sessionId: string;
    readonly childCreatedAt?: number;
}
interface Port {
    epoch(): number;
    capture(sessionId: string, owner?: string, reader?: Reader): ((signal?: AbortSignal) => Promise<Access | undefined>) | undefined;
    open(name: string, parse: typeof parseRunJournal): Promise<VersionedStorage<Journal>>;
}
export declare const parseRunJournal: (value: unknown) => Journal;
/** One mount. Capture the cut synchronously, before any identity or storage await. */
export declare class RunReceipts {
    private readonly ports;
    private readonly mount;
    private readonly flights;
    private readonly gaps;
    private overflow;
    private gapEpoch;
    constructor(ports: Port);
    private flight;
    private release;
    private miss;
    private open;
    observe(input: RunEdge): Promise<void>;
    read(owner: string, input: RunReceiptQuery, signal: AbortSignal, authorize?: () => Promise<void>, reader?: Reader): Promise<RunReceiptPage>;
}
/** One short-lived, host-authorized reader. Never expose a shared owner sequence,
 * even through cursor churn. Locators are bounded and local to this grant. */
export declare class RunReceiptView {
    private readonly locators;
    private locate;
    read(receipts: RunReceipts, owner: string, reader: Reader, input: unknown, signal: AbortSignal, authorize: () => Promise<void>): Promise<{
        sessionId: string;
        coverage: "observed-only";
        status: "pending" | "observed" | "gap";
        gaps: string[];
        rows: {
            runId: string;
            started: boolean;
            ended: boolean;
            outcome: string | null;
            conflict: boolean;
        }[];
        cursor: string | null;
        more: boolean;
    }>;
}
export {};
