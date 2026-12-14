import type { Agent } from '@deepseek-ai/dsh-agent';
import { type VersionedStorage } from '../controls/versioned-storage.js';
import type { Binding, Library, Stored, WorkflowRequest, WorkflowSettings, WorkflowView } from './types.js';
export interface WorkflowScope {
    workspaceId: string;
    root: string;
    /** Trusted owner, not necessarily the requesting Agent. */
    sessionId?: string;
    agent?: Agent;
    running: boolean;
}
export interface Guard {
    manual: boolean;
    held: boolean;
    active: string | null;
}
export interface WorkflowHost {
    guard(key: string): Promise<Guard | undefined>;
    protect(key: string, guard: Guard, expected: number): Promise<void>;
    scope(scope: object | undefined, signal?: AbortSignal): Promise<WorkflowScope | undefined>;
    read(workspaceId: string): Promise<Stored>;
    save(workspaceId: string, settings: WorkflowSettings, revision: number): Promise<Stored>;
    usage(): Promise<Record<string, string[]>>;
    impact(): Promise<Pick<WorkflowView, 'usage' | 'inheritingWorkspaceIds'>>;
    session(sessionId: string, workspaceId: string): Promise<Binding | undefined>;
    bind(sessionId: string, binding: Binding, workspaceId: string): Promise<void>;
}
export type WorkflowHandler = (host: WorkflowHost, scope: WorkflowScope, request: WorkflowRequest, signal: AbortSignal) => Promise<WorkflowView>;
interface WorkflowDocument {
    guards?: Record<string, Guard>;
    revision: number;
    settingsRevision: number;
    library: Library;
    workspaces: Record<string, Binding>;
    sessions: Record<string, {
        workspaceId: string;
        binding: Binding;
    }>;
}
export declare const parseWorkflowDocument: (value: unknown) => WorkflowDocument;
export declare function createWorkflowHost(open: () => Promise<VersionedStorage<WorkflowDocument>>, scope: WorkflowHost['scope'], signal: AbortSignal, beforeWrite?: () => Promise<void>, visibility?: () => Promise<ReadonlyMap<string, ReadonlySet<string>>>): WorkflowHost;
export {};
