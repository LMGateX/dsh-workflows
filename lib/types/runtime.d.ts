import type { HostPorts, RuntimeFacade } from './host.js';
type WorktreeCreationTool = 'create_worktree' | 'enter_worktree';
export declare function isWorktreeCreationTool(name: unknown): name is WorktreeCreationTool;
export interface RuntimeOptions {
    readonly runtimeId?: string;
    readonly consumptionTimeoutMs?: number;
    readonly now?: () => number;
}
export declare function createRuntime(ports: HostPorts, options?: RuntimeOptions): Promise<RuntimeFacade>;
export {};
