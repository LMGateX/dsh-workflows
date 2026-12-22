import { type UseHistory, type UseMethod, type UsePressure, type UseState } from './use-budget.js';
import { type Use, type UseDocument } from './use-storage.js';
export type Witnessed = {
    state: UseState;
    events: Map<string, string>;
    checkpoint: number;
    prior?: UsePressure['prior'];
};
export declare function useHistory(row: UseDocument, scope: string, pressure: UsePressure, previous: Witnessed | undefined, resolve: (use: Use) => Promise<UseMethod | undefined>): Promise<UseHistory>;
