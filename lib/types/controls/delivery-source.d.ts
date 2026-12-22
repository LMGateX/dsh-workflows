import { type Context } from '@deepseek-ai/cordis';
import { type InboxSource } from './delivery-inbox-source.js';
interface Receiver {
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
    readonly members: readonly Member[];
    readonly inheritedEventCount: number;
    readonly end: number;
    valid(): boolean;
    flush(): Promise<boolean>;
    source(range: Range): InboxSource;
    close(): void;
}
/** Call only inside the authenticated receiver operation. Neither the lease nor
 * its raw read port may cross the private Host -> inbox boundary. */
export declare function openDeliverySource(ctx: Context, receiver: Receiver): Promise<DeliveryLease>;
export {};
