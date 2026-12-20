import type { Context } from '@deepseek-ai/cordis';
import type { Agent } from '@deepseek-ai/dsh-agent';
import { type Session, type UserMessage } from '@deepseek-ai/dsh-session';
import type { RolePorts } from './role.js';
import { type Use } from './use-storage.js';
export declare function mountSkillUses(ctx: Context, ports: RolePorts, disposers: (() => unknown)[], offered: (agent: Agent, key: string, admission?: AbortSignal, loading?: boolean) => boolean | undefined, epoch: () => number): {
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
        provided: Use[];
    } | undefined;
    beforeRouteChange(session: Session, turn: number, step: number): void;
    needsReplay: (session: Session) => boolean;
    prepare(agent: Agent, signal: AbortSignal, pending: readonly UserMessage[]): Promise<void>;
    reconcile(agent: Agent, signal: AbortSignal, turn: number, step: number): void;
};
