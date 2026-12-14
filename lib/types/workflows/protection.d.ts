import type { parseWorkflowDocument, WorkflowScope } from './host.js';
import { type Binding, type Library, type Source } from './types.js';
type Bindings = Pick<ReturnType<typeof parseWorkflowDocument>, 'library' | 'workspaces' | 'sessions'>;
export type Protection = {
    protection: 'required';
    sourceIds: string[];
} | {
    protection: 'unknown' | 'restricted' | 'not_required';
};
export declare function eligibleSources(current: Binding, pinned: Binding, library: Library): string[];
interface Target {
    key: string;
    source: Source;
    physical: string;
}
export type ProtectionPlan = {
    protection: 'required';
    targets: Target[];
} | {
    protection: 'unknown' | 'restricted' | 'not_required';
};
/** Private host plan. Never return publication keys or paths to the caller. */
export declare function planProtection(doc: Bindings | undefined, scope: WorkflowScope, path: string, roots?: ReadonlyMap<string, string>, directoryOnly?: boolean): Promise<ProtectionPlan>;
/** A read-only check against one trusted binding snapshot. Never bind or load a Skill. */
export declare function resolveProtection(doc: Bindings | undefined, scope: WorkflowScope, path: string, roots?: ReadonlyMap<string, string>): Promise<Protection>;
export {};
