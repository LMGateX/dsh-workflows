import type { UserMessage } from '@deepseek-ai/dsh-session';
import type { InboxState } from './delivery-inbox.js';
import { type InboxSource, type Original } from './delivery-inbox-source.js';
declare module '@deepseek-ai/dsh-llm/types' {
    interface MessageSourceMap {
        'workflows-inbox': {
            kind: 'workflows-inbox';
            formatVersion: 1;
        } & ({
            form: 'notice';
            messageId: string;
            seq: number;
            senderSessionId: string;
        } | {
            form: 'review';
            through: number;
        } | {
            form: 'partial-review';
            keys: {
                itemId: string;
                version: string;
            }[];
        });
    }
}
export interface HandoffPlan {
    apply(messages: UserMessage[]): UserMessage[];
}
export declare function reviewProof(plan: HandoffPlan): {
    end: number;
    stamp: string;
    done: Pick<Original, "itemId" | "version">[];
} | undefined;
export declare function planHandoff(source: InboxSource, entries: InboxState['entries'], claimed: readonly UserMessage[], flush: () => Promise<boolean>): Promise<HandoffPlan>;
