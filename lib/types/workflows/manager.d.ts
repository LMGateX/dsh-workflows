import type { SkillCandidate, SkillDefinition, SkillProvider, SkillSummary, SkillViewOptions } from '@deepseek-ai/dsh-skill';
import type { RoleReference } from './role-storage.js';
import { type WorkflowHost, type WorkflowScope } from './host.js';
import { type EventReminders, type Info, type ReleaseDetails, type WorkflowRequest, type WorkflowView } from './types.js';
export interface SkillRole extends Readonly<EventReminders> {
    readonly source: string;
    readonly version: string;
    readonly text: string;
}
type RoleCheck = (scope: WorkflowScope, view: SkillViewOptions, expected: RoleReference) => Promise<(() => boolean) | undefined>;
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
    private authoring?;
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
    private readonly usualRoles;
    private readonly roleEntries;
    private readonly roles;
    private checkRole?;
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
    roleOf(definition: SkillDefinition): SkillRole | undefined;
    matchesRoleEntry(summary: SkillSummary, expected: RoleReference): boolean;
    registerRoleCheck(check: RoleCheck): () => void;
    constructor(channel: string, changed: () => void, warn: (error: string) => void, nativeNames?: ((scope: WorkflowScope, signal: AbortSignal) => Promise<Set<string>>) | undefined);
    close(): Promise<void>;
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
    private loadAuthoring;
    private current;
    private boundSnapshot;
    provider(getHost: (signal?: AbortSignal) => Promise<WorkflowHost | undefined>): SkillProvider;
    private sessionReleases;
    request(host: WorkflowHost, scope: WorkflowScope, request: WorkflowRequest, signal: AbortSignal): Promise<WorkflowView>;
}
export {};
