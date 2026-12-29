import type { RuntimeSnapshot } from './remote-contract.js';
export interface DeliveryRuntimeCut {
    readonly instance: RuntimeSnapshot['instance'];
    readonly ownerCreatedAt: number;
    readonly coordinator: boolean;
    readonly modelInboxAllowed: boolean;
    readonly actorRef: string;
    readonly leadRef: string;
    readonly proof: string;
    /** A synchronous final fence, never a replacement for verify(). */
    current(): boolean;
    verify(): Promise<void>;
    commit<V>(write: () => Promise<V>): Promise<V>;
}
export declare function deliveryMemberRef(instanceId: string, sessionId: string, createdAt: number): string;
