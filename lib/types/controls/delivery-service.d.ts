import type { Context } from '@deepseek-ai/cordis';
import type { Agent } from '@deepseek-ai/dsh-agent';
import type { RuntimeFacade } from '../host.js';
import { type HostCaller, type HostJson } from './remote-contract.js';
import { type VersionedTable } from './versioned-storage.js';
import { type DeliveryDocument } from './delivery-store.js';
import { type InboxItem } from './delivery-inbox.js';
import { type ReminderPlan } from './delivery-reminders.js';
export type DeliveryAction = 'deliverySettings' | 'configureDelivery' | 'responsibility' | 'inbox';
export interface DeliveryProposal {
    current: readonly InboxItem[];
    missing: boolean;
    reminder?: ReminderPlan;
    valid(): boolean;
    witnessed(): Promise<void>;
}
type Table = VersionedTable<DeliveryDocument>;
/** Shared by operator RPC, the two model tools and on-request restoration. Registry
 * visibility is a hint only: each operation enters the runtime permission queue,
 * binds the owner creation and instance, and checks the current grant afresh. */
export declare function createDeliveryService(ctx: Context, runtime: RuntimeFacade, open: () => Promise<Table>, refresh: (owner: string) => Promise<void>): {
    ready: () => Promise<void>;
    names: (agent: Agent, owner: string, workspaceId: string) => string[];
    invoke: (action: DeliveryAction, caller: HostCaller, sessionId: string, request: unknown, signal: AbortSignal) => Promise<HostJson>;
    propose: (caller: HostCaller, signal: AbortSignal, turn: number, originals: boolean, hints: boolean) => Promise<DeliveryProposal | undefined>;
    observe: (caller: HostCaller, signal: AbortSignal) => Promise<void>;
};
export type DeliveryService = ReturnType<typeof createDeliveryService>;
export {};
