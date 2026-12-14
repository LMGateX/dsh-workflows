import type { parseWorkflowDocument, WorkflowScope } from './host.js';
type Bindings = Pick<ReturnType<typeof parseWorkflowDocument>, 'library' | 'workspaces' | 'sessions'>;
export type Protection = {
    protection: 'required';
    sourceIds: string[];
} | {
    protection: 'unknown' | 'restricted' | 'not_required';
};
/** A read-only check against one trusted binding snapshot. Never bind or load a Skill. */
export declare function resolveProtection(doc: Bindings | undefined, scope: WorkflowScope, path: string, roots?: ReadonlyMap<string, string>): Promise<Protection>;
export {};
