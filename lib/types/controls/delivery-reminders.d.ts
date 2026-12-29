import type { Session } from '@deepseek-ai/dsh-session';
import { type InboxState, type InboxSource } from './delivery-inbox.js';
interface Entry {
    version: string;
    lastShown: number;
    missed: boolean;
    missedSince?: number;
}
interface Ledger {
    coverage: 'complete' | 'partial';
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
export declare function reminded(state: ReminderState, recipient: string, turn: string, role?: string): boolean;
export declare function needsInboxSummary(session: Session, scope: string, meter: {
    events: number;
}): Promise<boolean>;
export declare function planInboxReminder(state: ReminderState, inbox: InboxState, source: InboxSource, lead: string, turn: string, grantRevision: number, session: Session, scope: string): Promise<{
    text: string;
    total: number;
    omitted: number;
    reason: string;
    receipt: {
        recipient: string;
        ledger: {
            coverage: "partial" | "complete";
            rows: {
                [x: string]: Entry | {
                    version: string;
                    lastShown: number;
                    missed: boolean;
                };
            };
            turns: string[];
            supplement: false;
        };
    };
} | undefined>;
/** The caller must reauthorize and witness the exact proposal in a real work request first. */
export declare function witnessReminder(state: ReminderState, plan: ReminderPlan): ReminderState;
export {};
