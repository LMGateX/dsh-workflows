import type { SkillCandidate, SkillDefinition, SkillProvider } from '@deepseek-ai/dsh-skill';
import { type WorkflowHost, type WorkflowScope } from './host.js';
import { type Info, type ReleaseDetails, type WorkflowRequest, type WorkflowView } from './types.js';
type BindingChange = {
    sessionId: string;
} | {
    workspaceId: string;
};
interface Snapshot {
    primary: string | null;
    sources: Info[];
    candidates: SkillCandidate[];
    bodies: Map<SkillCandidate, string>;
    errors: string[];
    conflicts: Record<string, string[]>;
    skills: WorkflowView['skills'];
}
export declare class WorkflowManager {
    private readonly channel;
    private readonly changed;
    private readonly warn;
    private readonly nativeNames?;
    private readonly guides;
    private readonly catalogModes;
    private readonly cache;
    private readonly matt;
    private readonly bundled;
    private readonly pinned;
    private readonly previous;
    private readonly loaded;
    private readonly upgrades;
    private readonly bindings;
    private readonly nativeProbe;
    private readonly runningOwners;
    private readonly unbound;
    private readonly holds;
    private generation;
    private readonly origins;
    private readonly registrations;
    private indexed?;
    private releases;
    canRefresh(definition: SkillDefinition, prior: {
        source: string;
        version: string;
    }): boolean;
    originOf(definition: SkillDefinition): (ReleaseDetails & {
        source: string;
        version: string;
    }) | undefined;
    private readonly observers;
    private observeWorkspace;
    constructor(channel: string, changed: () => void, warn: (error: string) => void, nativeNames?: ((scope: WorkflowScope, signal: AbortSignal) => Promise<Set<string>>) | undefined);
    close(): Promise<void>;
    permissionsChanged(): void;
    private invalidating;
    get bindingInvalidation(): BindingChange | undefined;
    private readonly scopedChanges;
    private settingsChanged;
    private independentMappingRead;
    private bindingChanged;
    pinnedRoot(owner: string, workspaceId: string): string | undefined;
    private releasing;
    get idleInvalidation(): object | undefined;
    idle(id: string, runningFamily?: (owner: string) => readonly string[]): void;
    membership(agentId: string, owner: string): Snapshot | undefined;
    private observeMode;
    begin(host: WorkflowHost, agent: {
        id: string;
    }, signal: AbortSignal): Promise<void>;
    private resolve;
    private native;
    private automatic;
    private binding;
    private loadGuide;
    private current;
    private boundSnapshot;
    provider(getHost: (signal?: AbortSignal) => Promise<WorkflowHost | undefined>): SkillProvider;
    private sessionReleases;
    request(host: WorkflowHost, scope: WorkflowScope, request: WorkflowRequest, signal: AbortSignal): Promise<WorkflowView>;
}
export {};
