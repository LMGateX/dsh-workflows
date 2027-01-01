import type { Context } from '@deepseek-ai/cordis';
import type { Agent } from '@deepseek-ai/dsh-agent';
import { type RequestMessage } from '@deepseek-ai/dsh-llm';
import { type Session, type UserMessage } from '@deepseek-ai/dsh-session';
import type { WorkflowManager } from './manager.js';
import { type UseExtras } from './use-pressure.js';
import { type Use, type UseStore } from './use-storage.js';
interface SkillUsePorts {
    readonly useStore: () => Promise<UseStore>;
    readonly manager: WorkflowManager;
    readonly lifetime: AbortSignal;
    authoring?(agent: Agent): (() => void) | undefined;
    mapping?(agent: Agent): (() => void) | undefined;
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
    } | undefined>;
    track<T>(work: () => Promise<T>): Promise<T>;
}
export declare function mountSkillUses(ctx: Context, ports: SkillUsePorts, disposers: (() => unknown)[], offered?: (agent: Agent, key: string, admission?: AbortSignal, loading?: boolean, affected?: () => number) => boolean | undefined): {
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
        uses: readonly Use[];
        provided: Use[];
    } | undefined;
    witness: (agent: Agent, signal: AbortSignal, turn: number, step: number, messages: readonly RequestMessage[]) => void;
    beforeRouteChange(session: Session, turn: number, step: number): void;
    needsReplay: (session: Session) => boolean;
    prepare(agent: Agent, signal: AbortSignal, pending: readonly UserMessage[], extras?: UseExtras, retry?: {
        turn: number;
        step: number;
    }): Promise<{
        gap?: UserMessage;
        hint?: UserMessage;
        current: UserMessage[];
        shed: boolean;
    }>;
    reconcile(agent: Agent, signal: AbortSignal, turn: number, step: number, ok?: boolean): void;
};
export {};
