import type { Context } from '@deepseek-ai/cordis';
import type { Agent } from '@deepseek-ai/dsh-agent';
import type { Session, SessionSeq, UserMessage } from '@deepseek-ai/dsh-session';
import type { UsePressure } from './use-budget.js';
export interface UseExtras {
    current?: readonly UserMessage[];
    hint?: UserMessage;
    optional?: readonly UserMessage[];
    remove?: readonly number[];
    gap?: UserMessage;
    missing?: boolean;
}
export declare function managedNodes(session: Session): readonly SessionSeq[];
export declare function mountUsePressure(ctx: Context, disposers: (() => unknown)[]): ((agent: Agent, pending?: readonly UserMessage[], extras?: UseExtras) => UsePressure) & {
    prepare: (agent: Agent, signal: AbortSignal) => Promise<void>;
    routeChanged: (agent: Agent, signal: AbortSignal) => boolean;
};
