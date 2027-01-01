import type { Agent } from '@deepseek-ai/dsh-agent';
import { type VersionedStorage } from '../controls/versioned-storage.js';
import type { Binding, Library, Source, Stored, WorkflowRequest, WorkflowSettings, WorkflowView } from './types.js';
export interface WorkflowScope {
    workspaceId: string;
    root: string;
    /** Trusted owner, not necessarily the requesting Agent. */
    sessionId?: string;
    /** Verified owner mode, inherited by its children. Not a workspace setting. */
    authoringSession?: boolean;
    /** Live ordinary owner with document configuration enabled; never inherited. */
    mappingEnabled?: boolean;
    agent?: Agent;
    running: boolean;
}
interface LegacyGuard {
    manual: boolean;
    held: boolean;
    active: string | null;
}
export interface Edit {
    owner: string;
    id: string;
    startedAt: number;
    baseRevision: string | null;
}
export interface Guard extends LegacyGuard {
    key: string;
    revision: number;
    edit?: Edit;
    payload?: string;
    stamp?: string;
}
export declare const parsePublication: (value: unknown) => Guard;
interface CompanionPolicy {
    sourceId: string;
    hideCompanions: boolean;
}
export interface WorkflowHost {
    guard(key: string): Promise<Guard>;
    protect(guard: Guard, expectedSettings?: number): Promise<Guard>;
    scope(scope: object | undefined, signal?: AbortSignal): Promise<WorkflowScope | undefined>;
    read(workspaceId: string): Promise<Stored>;
    setAuthoring(workspaceId: string, enabled: boolean, revision: number): Promise<void>;
    save(workspaceId: string, settings: WorkflowSettings, revision: number, policy?: CompanionPolicy): Promise<Stored>;
    usage(): Promise<Record<string, string[]>>;
    impact(): Promise<Pick<WorkflowView, 'usage' | 'inheritingWorkspaceIds'>>;
    session(sessionId: string, workspaceId: string): Promise<Binding | undefined>;
    bind(sessionId: string, binding: Binding, workspaceId: string, expected?: {
        session: Binding | undefined;
        revision: number;
    }): Promise<void>;
}
export type WorkflowHandler = (host: WorkflowHost, scope: WorkflowScope, request: WorkflowRequest, signal: AbortSignal) => Promise<WorkflowView>;
interface WorkflowDocument {
    sourceBirths?: Record<string, number>;
    authoring?: Record<string, boolean>;
    guards?: Record<string, LegacyGuard>;
    revision: number;
    settingsRevision: number;
    library: Library;
    workspaces: Record<string, Binding>;
    sessions: Record<string, {
        workspaceId: string;
        binding: Binding;
    }>;
}
export declare function sourceBirth(source: Source): number | undefined;
export declare const parseWorkflowDocument: (value: unknown) => WorkflowDocument;
export declare function createWorkflowHost(open: () => Promise<VersionedStorage<WorkflowDocument>>, scope: WorkflowHost['scope'], signal: AbortSignal, beforeWrite?: () => Promise<void>, visibility?: () => Promise<ReadonlyMap<string, ReadonlySet<string>>>, publication?: (key: string) => Promise<VersionedStorage<Guard>>): WorkflowHost;
export {};
