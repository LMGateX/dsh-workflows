import type { IndexBatch, IndexPlan } from '../controls/delivery-index-batch.js';
import type { DeliveryMapping } from '../controls/delivery-map-source.js';
import { type Headroom } from './resources.js';
import { type Projection } from './task.js';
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
    private lastKind?;
    private queued;
    private serial;
    private ceiling;
    private parserCeiling;
    private projections;
    private sampleAt;
    private growAt;
    private readonly retryAt;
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
    run(input: IndexBatch, options: {
        lane: string;
        signal?: AbortSignal | undefined;
    }): Promise<IndexPlan>;
    project(text: string, mapping: DeliveryMapping, legacyPause: boolean, options: {
        lane: string;
        signal: AbortSignal;
    }): Promise<Projection>;
    private submit;
    private spawn;
    private retire;
    private failure;
    private drain;
    private cancel;
    private nextLane;
    private pump;
    dispose(): Promise<void>;
}
export {};
