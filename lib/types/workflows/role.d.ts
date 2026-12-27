import type { Context } from '@deepseek-ai/cordis';
import type { Agent } from '@deepseek-ai/dsh-agent';
import type { Session, UserMessage } from '@deepseek-ai/dsh-session';
import type { UseExtras } from './use-pressure.js';
import type { UseStore } from './use-storage.js';
import type { SkillRole, WorkflowManager } from './manager.js';
import { type RoleStore } from './role-storage.js';
export interface RolePorts {
    readonly useStore: () => Promise<UseStore>;
    readonly manager: WorkflowManager;
    readonly store: () => Promise<RoleStore>;
    readonly lifetime: AbortSignal;
    authoring?(agent: Agent): (() => void) | undefined;
    workspace(scope: object): string | undefined;
    persistent(scope: object): boolean;
    authorize(agent: Agent, signal: AbortSignal): Promise<{
        workspace: string;
        current(): boolean;
        persistent: boolean;
        recovery?: {
            mode: 'smart' | 'compression';
            preference: 'cache' | 'balanced' | 'space';
        };
        events(): boolean;
    } | undefined>;
    track<T>(work: () => Promise<T>): Promise<T>;
}
export declare function mountRoles(ctx: Context, ports: RolePorts, disposers: (() => unknown)[]): {
    reconcile: (agent: Agent, signal: AbortSignal, turn: number, step: number, ok?: boolean) => void;
    needsReplay: (session: Session) => boolean;
    delivery: (agent: Agent, turn: number, step: number) => {
        budget: {
            mode: "unknown";
            bytes: number;
            replacedTokens: number;
            totalTokens: null;
            limitTokens: null;
            fits: boolean;
        } | {
            mode: "metered";
            bytes: number;
            windowTokens: number;
            compressionTokens: number | undefined;
            answerTokens: number;
            errorTokens: number;
            toolTokens: number;
            measuredTokens: number;
            pendingTokens: number;
            replacedTokens: number;
            candidateTokens: number;
            totalTokens: number;
            limitTokens: number;
            fits: boolean;
        } | undefined;
        actual: {
            mode: "unknown";
            bytes: number;
            replacedTokens: number;
            totalTokens: null;
            limitTokens: null;
            fits: boolean;
        } | {
            mode: "metered";
            bytes: number;
            windowTokens: number;
            compressionTokens: number | undefined;
            answerTokens: number;
            errorTokens: number;
            toolTokens: number;
            measuredTokens: number;
            pendingTokens: number;
            replacedTokens: number;
            candidateTokens: number;
            totalTokens: number;
            limitTokens: number;
            fits: boolean;
        } | undefined;
        omitted: string[] | undefined;
        uses: readonly import("./use-storage.js").Use[];
        provided: import("./use-storage.js").Use[];
    } | undefined;
    witness: (agent: Agent, signal: AbortSignal, turn: number, step: number, messages: readonly import("@deepseek-ai/dsh-llm").RequestMessage[]) => void;
    beforeRouteChange: (session: Session, turn: number, step: number) => void;
    prepare(agent: Agent, signal: AbortSignal, pending: readonly UserMessage[], claimed: readonly UserMessage[], extras?: UseExtras): Promise<{
        roleHint: boolean;
        gap?: UserMessage;
        hint?: UserMessage;
        current: UserMessage[];
        shed: boolean;
    }>;
    retry(agent: Agent, signal: AbortSignal, turn: number, step: number, extras?: UseExtras): Promise<{
        roleHint: boolean;
        gap?: UserMessage;
        hint?: UserMessage;
        current: UserMessage[];
        shed: boolean;
    }>;
};
export declare function directReturn(session: Session, claimed: readonly UserMessage[], pending: readonly UserMessage[], role?: SkillRole): Promise<'onMessage' | 'onSettled' | undefined>;
