import type { Agent } from '@deepseek-ai/dsh-agent';
import type { VersionedStorage } from '../controls/versioned-storage.js';
import type { Guard, parseWorkflowDocument, WorkflowScope } from './host.js';
import { type ProtectionPlan } from './protection.js';
type Bindings = ReturnType<typeof parseWorkflowDocument>;
export declare function observeCommits<T extends {
    revision: number;
}>(store: VersionedStorage<T>, committed: (next: T) => void): VersionedStorage<T>;
export declare class EditNotices {
    private readonly watches;
    forget(agent: Agent): void;
    readonly recordPrepared: (agent: Agent, scope: WorkflowScope, path: string, plan: ProtectionPlan, edits: readonly {
        sourceId: string;
        editId: string;
    }[]) => void;
    readonly bindingsChanged: (next: Bindings) => void;
    publicationChanged(next: Guard, actor?: Agent): void;
    pending(agent: Agent): boolean;
    take(agent: Agent, scope: WorkflowScope, roots: () => Promise<ReadonlyMap<string, string>>, current: () => boolean): Promise<boolean>;
}
export {};
