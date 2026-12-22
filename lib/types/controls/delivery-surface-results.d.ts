import type { Message, RequestMessage } from '@deepseek-ai/dsh-llm';
import { type Session, type SessionEvent, type SessionEventInput } from '@deepseek-ai/dsh-session';
import type { InboxItem } from './delivery-inbox.js';
export declare function indexInboxReplacement(session: Session, event: SessionEvent<'tool/result'>): void;
export declare function indexInboxResults(session: Session): Promise<void>;
export declare function inboxResultWitness(session: Session, messages: readonly RequestMessage[], selected: Map<string, InboxItem>, reuse: boolean): Map<string, Message>;
declare module '@deepseek-ai/dsh-session/types' {
    interface SessionEventMap {
        'compaction/prune': {
            shadowedRange: {
                start: SessionSeq;
                end: SessionSeq;
            };
            shadowedSeqs: SessionSeq[];
            shadowedTokenCount: number;
        };
    }
}
export interface InboxReuse {
    turn: number;
    step: number;
    estimate?: (message: Message) => number | undefined;
    reload?: (versions: {
        itemId: string;
        version: string;
    }[]) => Promise<readonly InboxItem[]>;
}
export declare function reuseInboxResults(session: Session, messages: readonly Message[], options: InboxReuse, current: readonly InboxItem[], residents: ReadonlyMap<string, Message>): Promise<{
    writes: SessionEventInput[];
    pending: InboxItem[];
    missing: string[];
    refetched: Set<string>;
}>;
