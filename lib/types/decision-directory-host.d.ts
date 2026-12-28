import { type Context } from '@deepseek-ai/cordis';
import type { DecisionDirectoryReader } from './controls/decision-directory.js';
import type { InstrumentInstance } from './controls/state.js';
type Authorize = (instance: InstrumentInstance, signal: AbortSignal) => Promise<() => boolean>;
export declare class DecisionDirectoryHost {
    #private;
    private readonly ctx;
    private readonly lifetime;
    private readonly authorize;
    constructor(ctx: Context, lifetime: AbortSignal, authorize: Authorize);
    policyChanged(revision: number): void;
    stop(owner?: string, instance?: string): void;
    readonly read: DecisionDirectoryReader;
}
export {};
