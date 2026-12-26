import type { CurrentHandle, DeliveryContext, Member } from './delivery-responsibility.js';
import type { InstrumentCurrentSnapshot } from './instruments.js';
import type { TicketLease } from './windows.js';
import type { RuntimeSnapshot } from './remote-contract.js';
import type { HostPorts } from '../host.js';
import type { NativeExecutionFact } from './native-executions.js';
export interface DeliveryRuntimeFacts {
    readonly context: DeliveryContext;
    /** Private lookup only. Session ids do not travel on responsibility rows. */
    readonly members: ReadonlyMap<string, string>;
}
export interface DeliveryRuntimeCut {
    readonly instance: RuntimeSnapshot['instance'];
    readonly ownerCreatedAt: number;
    readonly coordinator: boolean;
    readonly modelInboxAllowed: boolean;
    /** Verified workspace opt-in for host holds only; no document mapping in effect. */
    readonly injectT?: boolean;
    readonly actorRef: string;
    readonly leadRef: string;
    readonly proof: string;
    facts(purpose?: 'mail'): Promise<DeliveryRuntimeFacts>;
    /** A synchronous final fence, never a replacement for verify(). */
    current(): boolean;
    verify(): Promise<void>;
    commit<V>(write: () => Promise<V>): Promise<V>;
}
export declare function deliveryMemberRef(instanceId: string, sessionId: string, createdAt: number): string;
/** The window program sees all leases. Never use that collection as authority for a row. */
export declare function deliveryHandles(records: InstrumentCurrentSnapshot, leases: readonly TicketLease[]): CurrentHandle[];
/** The old native table has no creation identity. Never graft a pre-restart or
 * unpaired native row onto a reused id. Confirmed associations are separately
 * persisted by the delivery service, not rebuilt here from the latest 64 rows. */
export interface DeliveryStart {
    readonly createdAt: number;
    readonly ownerCreatedAt: number;
    readonly observedAt: number;
    readonly runId: string;
}
type Reader = Pick<DeliveryRuntimeCut, 'instance' | 'ownerCreatedAt' | 'leadRef' | 'actorRef' | 'coordinator'>;
export declare function deliveryRoster(reader: Reader, ports: HostPorts, sessionId: string, signal: AbortSignal, executions: readonly NativeExecutionFact[], starts: ReadonlyMap<string, DeliveryStart>): Promise<{
    members: Map<string, string>;
    rows: Member[];
    running: number;
    known: boolean;
    recheck: () => Promise<boolean>;
}>;
export {};
