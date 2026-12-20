import type { Context } from '@deepseek-ai/cordis';
import type { Agent } from '@deepseek-ai/dsh-agent';
import type { Session, UserMessage } from '@deepseek-ai/dsh-session';
import type { UseStore } from './use-storage.js';
import type { WorkflowManager } from './manager.js';
import { type RoleStore } from './role-storage.js';
export interface RolePorts {
    readonly useStore: () => Promise<UseStore>;
    readonly manager: WorkflowManager;
    readonly store: () => Promise<RoleStore>;
    readonly lifetime: AbortSignal;
    workspace(scope: object): string | undefined;
    authorize(agent: Agent, signal: AbortSignal): Promise<{
        workspace: string;
        current(): boolean;
        events(): boolean;
    } | undefined>;
    track<T>(work: () => Promise<T>): Promise<T>;
}
export declare function mountRoles(ctx: Context, ports: RolePorts, disposers: (() => unknown)[]): {
    reconcile: (agent: Agent, signal: AbortSignal, turn: number, step: number) => void;
    needsReplay: (session: Session) => boolean;
    prepare(agent: Agent, signal: AbortSignal, pending: readonly UserMessage[], claimed: readonly UserMessage[]): Promise<void>;
};
