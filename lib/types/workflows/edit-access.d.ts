import type { Agent } from '@deepseek-ai/dsh-agent';
import type { Guard, parseWorkflowDocument, WorkflowHost } from './host.js';
import type { Binding, Library } from './types.js';
export declare const authoringOrigin: string;
/** Declaration hints only. No stored message, other Agent or child can restore
 * a Skill read. The existing guard is the sole durable recovery authority. */
export declare class EditScope {
    readonly agent: Agent;
    readonly workspace: string;
    readonly root: string;
    readonly author: boolean;
    readonly current: () => boolean;
    loaded: number | undefined;
    private readonly owner;
    private readonly held;
    constructor(agent: Agent, workspace: string, root: string, author: boolean, current: () => boolean);
    get full(): boolean;
    get visible(): boolean;
    canOffer(lastProviderChange: number): boolean;
    restore(host: WorkflowHost): Promise<void>;
    bindingsChanged(doc: ReturnType<typeof parseWorkflowDocument>): void;
    publicationChanged(guard: Guard, actor?: Agent): void;
    recovery(host: WorkflowHost, status: boolean): Promise<Map<string, string>>;
    verified(library: Library, current: Binding, pinned: Binding, id: string): void;
}
