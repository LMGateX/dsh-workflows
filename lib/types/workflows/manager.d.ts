import type { SkillProvider } from '@deepseek-ai/dsh-skill';
import type { WorkflowHost, WorkflowScope } from './host.js';
import { type WorkflowRequest, type WorkflowView } from './types.js';
export declare class WorkflowManager {
    private readonly channel;
    private readonly changed;
    private readonly warn;
    private readonly nativeNames?;
    private authoring?;
    private readonly cache;
    private readonly matt;
    private readonly bundled;
    private readonly pinned;
    private readonly previous;
    private readonly bindings;
    private readonly runningOwners;
    private generation;
    constructor(channel: string, changed: () => void, warn: (error: string) => void, nativeNames?: ((scope: WorkflowScope, signal: AbortSignal) => Promise<Set<string>>) | undefined);
    close(): Promise<void>;
    idle(id: string): void;
    begin(host: WorkflowHost, agent: {
        id: string;
    }, signal: AbortSignal): Promise<void>;
    private resolve;
    private binding;
    private current;
    private boundSnapshot;
    provider(getHost: (signal?: AbortSignal) => Promise<WorkflowHost | undefined>): SkillProvider;
    request(host: WorkflowHost, scope: WorkflowScope, request: WorkflowRequest, signal: AbortSignal): Promise<WorkflowView>;
}
