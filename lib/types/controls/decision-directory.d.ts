import type { InstrumentInstance } from './state.js';
import type { DecisionMapping } from './decision-map-source.js';
/** Names are relative to the bound directory. Exactly one of files and changed is present.
 * Changes are valid only relative to the supplied token. verify rechecks authority and the cut. */
export interface DecisionDirectoryCut {
    readonly root: string;
    readonly lifetime?: AbortSignal;
    readonly identity: string;
    readonly token: string;
    readonly files?: readonly string[];
    readonly changed?: readonly string[];
    readonly verify: (signal: AbortSignal) => Promise<boolean>;
}
export type DecisionDirectoryReader = (instance: InstrumentInstance, mapping: DecisionMapping, signal: AbortSignal, previous?: string, resumable?: boolean) => Promise<DecisionDirectoryCut>;
