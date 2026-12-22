import type { ComputePool } from '../compute/pool.js';
import { type Context } from '@deepseek-ai/cordis';
import { type CurrentRange } from './delivery-current.js';
import type { InboxItem } from './delivery-inbox.js';
import { type InboxSource } from './delivery-inbox-source.js';
interface Stats {
    statCount: number;
    directoryMs: number;
    directoryCount: number;
    directorySize: number;
    readCount?: number;
    events?: number;
    fallback?: string;
}
interface Receiver {
    readonly compute?: ComputePool;
    readonly stats?: Stats;
    readonly current?: CurrentRange;
    readonly authorityKey?: string;
    readonly sessionId: string;
    readonly createdAt: number;
    readonly workspaceId: string;
    readonly signal?: AbortSignal;
    readonly valid: () => boolean;
}
interface Member {
    readonly id: string;
    readonly name: string;
    readonly createdAt: number;
    readonly mode: 'continuable' | 'external';
}
export declare function deliveryDirectory(ctx: Context, owner: string, signal: AbortSignal): Promise<{
    id: string;
    name: string;
    createdAt: number;
}[] & {
    known: boolean;
}>;
/** A missing Team service or missing live root is not evidence of ordinary mode. */
export declare function deliveryOrdinary(ctx: Context, owner: string, signal: AbortSignal, createdAt: number): Promise<boolean>;
type Range = Pick<InboxSource, 'stamp' | 'startSeq' | 'intervals' | 'carryRefs' | 'envelope' | 'closed' | 'takeover' | 'legacy' | 'responsibility'>;
export interface DeliveryLease {
    readonly current?: InboxItem[];
    readonly members: readonly Member[];
    readonly inheritedEventCount: number;
    readonly end: number;
    valid(): boolean;
    /** Detachable identity check for live publication only. No access to events or storage. */
    publicationValid(): boolean;
    flush(): Promise<boolean>;
    source(range: Range): InboxSource;
    close(): void;
}
/** Call only inside the authenticated receiver operation. Neither the lease nor
 * its raw read port may cross the private Host -> inbox boundary. */
export declare function openDeliverySource(ctx: Context, receiver: Receiver): Promise<DeliveryLease>;
export {};
