/** Current authorized projection only. History and inbox originals are not inputs. */
interface FactRow {
    handle: {
        workflowId: string;
        localTicketId: string;
    };
    generation: number | null;
    lastGeneration?: number;
    held: boolean;
    progress?: unknown;
    links: readonly {
        role: string;
        slot: string;
        memberRef: string;
        revision: number;
        running: boolean | null;
        runId?: string;
        runConflict?: boolean;
        endedAt?: number;
        stopReason?: string;
    }[];
    exceptions: readonly {
        slot: string;
        exceptionId: string;
        revision: number;
        causeRef: string;
        status: string;
        proposalRevision?: number;
        followup?: string;
    }[];
    pending: boolean;
    l0: {
        reason: string;
    };
}
export interface ReminderFacts {
    rows: readonly FactRow[];
    coverage: 'complete' | 'partial';
    next?: string | null;
}
export interface ReminderInput {
    facts: ReminderFacts;
    recipient: string;
    role: string;
    turn: string;
    level: 'L0' | 'L1';
    eligible: boolean;
    limit?: number;
    existing?: boolean;
}
interface Entry {
    version: string;
    lastShown: number;
    missed: boolean;
    missedSince?: number;
}
interface Ledger {
    coverage: ReminderFacts['coverage'];
    turns: string[];
    supplement: boolean;
    rows: Record<string, Entry>;
}
export interface ReminderState {
    recipients: Record<string, Ledger>;
}
export declare function emptyReminders(): ReminderState;
/** Validate the entire durable ledger. Never recover corruption by resetting deduplication. */
export declare function validateReminders(value: unknown, schema?: number): value is ReminderState;
export interface ReminderPlan {
    text: string | null;
    reason: string;
    total: number;
    omitted: number;
    receipt?: {
        recipient: string;
        ledger: Ledger;
    };
}
export declare function planReminder(state: ReminderState, input: ReminderInput): ReminderPlan;
/** The caller must reauthorize and witness the exact proposal in a real work request first. */
export declare function witnessReminder(state: ReminderState, plan: ReminderPlan): ReminderState;
export {};
