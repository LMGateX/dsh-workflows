import { type Headroom } from './resources.js';
import { type ComputeInput } from './task.js';
interface Options {
    probe?: () => Headroom;
    idleMs?: number;
    timeoutMs?: number;
    workerURL?: URL;
}
/** One pool per plugin mount. Transfers ownership on admission. A rejected task
 * is never replayed here: the owner can resume its authoritative sliced path. */
export declare class ComputePool {
    private readonly options;
    private readonly probe;
    private readonly slots;
    private readonly retiring;
    private readonly lanes;
    private readonly busy;
    private queued;
    private serial;
    private ceiling;
    private sampleAt;
    private growAt;
    private retryAt;
    private timer;
    private closed;
    private readonly counters;
    constructor(options?: Options);
    stats(): {
        workers: number;
        active: number;
        queued: number;
        completed: number;
        contributors: number;
        computeMs: number;
        peak: number;
        failed: number;
        workerCpuUs: number;
        queueMs: number;
        bytesIn: number;
        bytesOut: number;
    };
    run(input: ComputeInput, { lane, signal }: {
        lane: string;
        signal?: AbortSignal | undefined;
    }): Promise<import("../controls/delivery-index-batch.js").IndexPlan>;
    private spawn;
    private retire;
    private failure;
    private drain;
    private cancel;
    private pump;
    dispose(): Promise<void>;
}
export {};
