import type { Context } from '@deepseek-ai/cordis';
import type { Agent } from '@deepseek-ai/dsh-agent';
import type { UserMessage } from '@deepseek-ai/dsh-session';
import type { UsePressure } from './use-budget.js';
export declare function mountUsePressure(ctx: Context, disposers: (() => unknown)[]): ((agent: Agent, pending?: readonly UserMessage[]) => UsePressure) & {
    prepare: (agent: Agent, signal: AbortSignal) => Promise<void>;
};
