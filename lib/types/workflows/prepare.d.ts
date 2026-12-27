import type { parseWorkflowDocument, WorkflowHost, WorkflowScope } from './host.js';
import { type ProtectionPlan } from './protection.js';
type PreparedEdit = {
    sourceId: string;
    editId: string;
    baseRevision: string;
};
type Reason = 'unknown' | 'restricted' | 'occupied' | 'changed' | 'too_large' | 'unavailable';
export type Preparation = {
    state: 'ready';
    protection: 'not_required';
} | {
    state: 'ready';
    protection: 'required';
    created: number;
    resumed: number;
    edits: PreparedEdit[];
} | {
    state: 'blocked';
    protection: 'unknown' | 'restricted' | 'required';
    reason: Reason;
    created: number;
    resumed: number;
};
/** The host supplies fresh authorization and a complete (not visibility-filtered)
 * binding document. There is no cross-domain lock or compensating cancel. */
export declare function prepareEdits(host: WorkflowHost, scope: WorkflowScope, path: string, roots: ReadonlyMap<string, string>, read: () => Promise<ReturnType<typeof parseWorkflowDocument> | undefined>, onReady?: (plan: ProtectionPlan, edits: readonly PreparedEdit[]) => void, signal?: AbortSignal, recovery?: ReadonlyMap<string, string>): Promise<Preparation>;
export {};
