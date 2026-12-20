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
    persistent(scope: object): boolean;
    authorize(agent: Agent, signal: AbortSignal): Promise<{
        workspace: string;
        current(): boolean;
        persistent: boolean;
        events(): boolean;
    } | undefined>;
    track<T>(work: () => Promise<T>): Promise<T>;
}
export declare function mountRoles(ctx: Context, ports: RolePorts, disposers: (() => unknown)[]): {
    reconcile: (agent: Agent, signal: AbortSignal, turn: number, step: number) => void;
    needsReplay: (session: Session) => boolean;
    delivery: (agent: Agent, turn: number, step: number) => {
        revision: number;
        budget: {
            mode: "unknown";
            bytes: number;
            replacedTokens: number;
            totalTokens: null;
            limitTokens: null;
            fits: boolean;
        } | {
            mode: "fallback" | "metered";
            bytes: number;
            replacedTokens: number;
            candidateTokens: number;
            totalTokens: number | null;
            limitTokens: number | null;
            fits: boolean;
        };
        missing: string[];
        unverified: string[];
        provided: import("./use-storage.js").Use[];
    } | undefined;
    beforeRouteChange: (session: Session, turn: number, step: number) => void;
    prepare(agent: Agent, signal: AbortSignal, pending: readonly UserMessage[], claimed: readonly UserMessage[]): Promise<void>;
};
