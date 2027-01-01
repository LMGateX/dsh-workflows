import type { Agent } from '@deepseek-ai/dsh-agent';
import type { Message, RequestMessage } from '@deepseek-ai/dsh-llm';
import type { UserMessage } from '@deepseek-ai/dsh-session';
import type { mountSkillUses } from '../workflows/skill-use.js';
import type { DeliveryProposal } from './delivery-service.js';
interface Position {
    agent: Agent;
    signal: AbortSignal;
    turn: number;
    step: number;
}
type SkillUses = ReturnType<typeof mountSkillUses>;
/** Explicit allowlist: no source ids, paths, content, usage reasons or provider metadata. */
export declare function deliveryMetrics(proof: ReturnType<SkillUses['delivery']>): {
    price: {
        measuredTokens: number;
        replacedTokens: number;
        candidateTokens: number;
        pendingTokens: number;
        totalTokens: number;
        limitTokens: number;
        answerTokens: number;
        toolTokens: number;
        errorTokens: number;
        windowTokens: number;
        compressionTokens: number | null;
    } | null;
    uses: number | null;
    unwitnessed: number | null;
    omitted: number | null;
};
/** Compare the immutable rc.4 message objects, not their contents or provider cache
 * keys. Tokens are local ordinals: no prompt, native id or body is retained. */
export declare function requestMeter(): (messages: readonly RequestMessage[], restored: readonly UserMessage[], retry: boolean) => {
    firstChanged: number | null;
    oldLength: number | null;
    attempts: number;
    retries: number;
    recovered: number;
    recoveredBytes: number;
    uncachedInput: null;
    usageUnknown: number;
    extraRequests: null;
};
/** No message is queued by this component. The plan is applied only after a real
 * step/start or the native loop’s explicit decision to retry that exact step. */
export declare function deliverySteps(uses: SkillUses, offer: (position: Position, claimed: readonly UserMessage[], quiet: boolean) => Promise<DeliveryProposal | undefined>, optional: (message: UserMessage) => boolean, warn: () => void, report: (value: unknown) => void, estimate?: (message: Message) => number | undefined): {
    prepare: (position: Position, messages: UserMessage[], claimed: UserMessage[], retry?: boolean) => Promise<{
        publish: () => void;
        shed: boolean;
        handoff: import("./delivery-handoff.js").HandoffPlan | undefined;
        valid: (() => boolean) | undefined;
    }>;
    retry(position: Position): Promise<void>;
    witness(agent: Agent, signal: AbortSignal, messages: readonly RequestMessage[]): Promise<void>;
    end(agent: Agent): void;
};
export {};
