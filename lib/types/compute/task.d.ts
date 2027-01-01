import type { IndexBatch, IndexPlan } from '../controls/delivery-index-batch.js';
import { type DeliveryMapping, type extractDelivery } from '../controls/delivery-map-source.js';
interface DeliveryTask {
    kind: 'delivery';
    text: string;
    mapping: DeliveryMapping;
    legacyPause: boolean;
}
export type Projection = ReturnType<typeof extractDelivery>;
export type ComputeInput = IndexBatch | DeliveryTask;
export type ComputeOutput = IndexPlan | {
    kind: 'delivery';
    value: Projection;
} | {
    kind: 'invalid-input';
    message: string;
};
export declare function take(input: ComputeInput): ComputeInput;
export declare function matches(input: ComputeInput, expectedEnd: number, result: ComputeOutput): boolean;
export {};
