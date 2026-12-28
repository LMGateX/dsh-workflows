import type { InstrumentInstance } from './state.js';
import type { DeliverySourceReader } from './delivery-map.js';
import type { DecisionDirectoryReader } from './decision-directory.js';
import { type DecisionMapping, type DecisionMapRow, type Mark } from './decision-map-source.js';
type MemberMark = Mark & {
    documentRevision: number;
    documentHash: string;
    firstSeen: number;
};
export interface CollectionBarrier {
    key: string;
    root: string;
    selectors: string;
    revision: number;
    hash: string;
    collection: string;
    marks: readonly MemberMark[];
    branch: string;
    retired: readonly string[];
    ancestors: readonly string[];
}
export declare function ancestors(path: string): string[];
export declare function parseCollectionBarrier(value: unknown): CollectionBarrier;
export declare function forgetCollection(reader: DecisionDirectoryReader | undefined, instance: InstrumentInstance, mapping: DecisionMapping): void;
export declare function loadCollection(instance: InstrumentInstance, mapping: DecisionMapping, key: string, selectors: string, previous: CollectionBarrier | undefined, directory: DecisionDirectoryReader, read: DeliverySourceReader, signal: AbortSignal, force: boolean, handoff?: boolean, consumerBudgetMs?: number): Promise<{
    verify: () => Promise<boolean>;
    revision: number;
    hash: string;
    rows: readonly DecisionMapRow[];
    next: CollectionBarrier | undefined;
    publish(): void;
}>;
export {};
