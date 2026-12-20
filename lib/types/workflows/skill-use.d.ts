import type { Context } from '@deepseek-ai/cordis';
import type { Agent } from '@deepseek-ai/dsh-agent';
import { type Session, type UserMessage } from '@deepseek-ai/dsh-session';
import type { RolePorts } from './role.js';
declare const section = "workflows-skill-use";
declare module '@deepseek-ai/dsh-llm' {
    interface MessageSourceMap {
        'workflows-skill-use': {
            kind: typeof section;
            form: 'snapshot';
            revision: number;
        };
    }
}
export declare function mountSkillUses(ctx: Context, ports: RolePorts, disposers: (() => unknown)[], offered: (agent: Agent, key: string, admission?: AbortSignal) => boolean | undefined, epoch: () => number): {
    needsReplay: (session: Session) => boolean;
    prepare(agent: Agent, signal: AbortSignal, pending: readonly UserMessage[]): Promise<void>;
    reconcile(agent: Agent, signal: AbortSignal, turn: number, step: number): void;
};
export {};
