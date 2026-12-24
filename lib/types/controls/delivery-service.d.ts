import type { Context } from '@deepseek-ai/cordis';
import type { ComputePool } from '../compute/pool.js';
import type { Agent } from '@deepseek-ai/dsh-agent';
import { type UserMessage } from '@deepseek-ai/dsh-session';
import { type HandoffPlan } from './delivery-handoff.js';
import type { RuntimeFacade } from '../host.js';
import { type HostCaller, type HostJson } from './remote-contract.js';
import { type VersionedTable } from './versioned-storage.js';
import type { InboxConfiguration } from './inbox-settings.js';
import { type DeliveryDocument } from './delivery-store.js';
import { type InboxItem, type InboxUpdate } from './delivery-inbox.js';
import { type ReminderPlan } from './delivery-reminders.js';
export type DeliveryAction = 'deliverySettings' | 'configureDelivery' | 'responsibility' | 'inbox';
export interface DeliveryProposal {
    current: readonly InboxItem[];
    missing: boolean;
    pending: number | null;
    reminder?: ReminderPlan;
    reuse?: boolean;
    handoff?: HandoffPlan;
    reload?(versions: {
        itemId: string;
        version: string;
    }[]): Promise<readonly InboxItem[]>;
    valid(): boolean;
    witnessed(): Promise<void>;
}
type OriginalTime = {
    itemId: string;
    version: string;
    receivedAt?: number;
};
/** First explicit disposition is observable. Reading, delivery and business activity are not dispositions. */
export declare function firstDisposition(rows: readonly OriginalTime[], results: InboxUpdate['results'], now: number): {
    applied: number;
    known: number;
    unknown: number;
    totalMs: number;
    maxMs: number | null;
};
type Table = VersionedTable<DeliveryDocument>;
/** Shared by operator RPC, the two model tools and on-request restoration. Registry
 * visibility is a hint only: each operation enters the runtime permission queue,
 * binds the owner creation and instance, and checks the current grant afresh. */
export declare function createDeliveryService(ctx: Context, runtime: RuntimeFacade, open: () => Promise<Table>, config: () => Promise<InboxConfiguration>, refresh: (owner?: string) => Promise<void>, compute?: ComputePool): {
    ready: () => Promise<void>;
    names: (agent: Agent, owner: string, workspaceId: string) => string[];
    observe: (caller: HostCaller, signal: AbortSignal) => Promise<void>;
    synchronize: (caller: HostCaller, workspaceId: string, signal: AbortSignal) => Promise<void>;
    refresh: (owner?: string) => Promise<void>;
    metrics: () => {
        proposals: number;
        invokes: number;
        queueMs: number;
        authorizationMs: number;
        decisionMs: number;
        events: number;
        empty: number;
        skipped: number;
        candidate: number;
        exception: number;
        unknown: number;
        handoffMs: number;
        handoffFailed: number;
        restores: number;
        restoreMs: number;
        restoreFailed: number;
        facts: number;
        factsMs: number;
        propose: {
            opens: number;
            openMs: number;
            failed: number;
            directoryCount: number;
            directorySize: number;
            directoryMs: number;
            statCount: number;
            readCount: number;
            events: number;
        };
        tool: {
            opens: number;
            openMs: number;
            failed: number;
            directoryCount: number;
            directorySize: number;
            directoryMs: number;
            statCount: number;
            readCount: number;
            events: number;
        };
        refresh: {
            opens: number;
            openMs: number;
            failed: number;
            directoryCount: number;
            directorySize: number;
            directoryMs: number;
            statCount: number;
            readCount: number;
            events: number;
        };
        configure: {
            opens: number;
            openMs: number;
            failed: number;
            directoryCount: number;
            directorySize: number;
            directoryMs: number;
            statCount: number;
            readCount: number;
            events: number;
        };
        precise: number;
        fallback: {
            cold: number;
            scope: number;
            directory: number;
            delta: number;
            version: number;
            sender: number;
            original: number;
            other: number;
        };
    };
    invoke: (action: DeliveryAction, caller: HostCaller, sessionId: string, request: unknown, signal: AbortSignal) => Promise<HostJson>;
    propose: (caller: HostCaller, signal: AbortSignal, turn: number, originals: boolean, hints: boolean, claimed?: readonly UserMessage[] | undefined, quiet?: boolean | undefined) => Promise<DeliveryProposal | undefined>;
};
export type DeliveryService = ReturnType<typeof createDeliveryService>;
export {};
