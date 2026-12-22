import type { IndexBatch, IndexPlan } from '../controls/delivery-index-batch.js';
export type ComputeInput = IndexBatch;
export type ComputeOutput = IndexPlan;
export declare function take({ kind, codes, from, intervals, startSeq, closed }: ComputeInput): ComputeInput;
export declare function matches(input: ComputeInput, expectedEnd: number, result: ComputeOutput): boolean;
