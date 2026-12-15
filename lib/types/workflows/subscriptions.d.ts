import type { SourceCache } from './cache.js';
import type { WorkflowHost, WorkflowScope } from './host.js';
import type { Stored, WorkflowRequest, WorkflowSettings, WorkflowView } from './types.js';
export declare function normalizeNewSources(stored: Stored, settings: WorkflowSettings, scope?: WorkflowRequest['scope']): WorkflowSettings;
export declare function applyCompanionPolicy(host: WorkflowHost, scope: WorkflowScope, request: WorkflowRequest, signal: AbortSignal, cache: SourceCache): Promise<Stored>;
export declare function checkSubscriptionSave(stored: Stored, settings: WorkflowSettings, signal: AbortSignal, host: WorkflowHost, root: string): Promise<void>;
export declare function subscriptionRequest(host: WorkflowHost, scope: WorkflowScope, request: WorkflowRequest, signal: AbortSignal, cache: SourceCache): Promise<WorkflowView>;
export declare function syncSubscriptions(host: WorkflowHost, workspaceId: string, root: string, signal: AbortSignal, cache: SourceCache): Promise<{
    stored: Stored;
    warnings: string[];
}>;
