import type { Message, RequestMessage } from '@deepseek-ai/dsh-llm';
import { type Session, type SessionEvent, type SessionEventInput, type SessionSeq } from '@deepseek-ai/dsh-session';
import type { InboxItem } from './delivery-inbox.js';
type TextEdit = {
    block: number;
    start: number;
    end: number;
    length: number;
};
export type InboxEdits = Map<SessionSeq, {
    before: Location['message'];
    edits: TextEdit[];
}>;
export declare function indexInboxReplacement(session: Session, event: SessionEvent<'tool/result'>, edits?: InboxEdits): void;
export declare function sealInboxResults(session: Session): void;
export declare function indexInboxResults(session: Session): Promise<void>;
interface Row {
    shape: string;
    refetch?: true;
    field?: {
        prefix: string;
        lines: number;
        messageId: string;
    };
    slot: number;
    native: string;
    itemId: string;
    version: string;
    origin: string;
    digest: string;
    piece?: {
        cut: string;
        offset: number;
        bytes: number;
        totalBytes: number;
        complete: boolean;
        hash: string;
    };
}
type Located = Row & {
    block: number;
    line: number;
    retained: boolean;
};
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
type Location = {
    message: Extract<Message, {
        role: 'tool';
    }>;
    row: Located;
};
export declare function nativeInboxCoordinate(session: Session, messageId: string): SessionSeq | undefined;
export declare function reuseInboxResults(session: Session, messages: readonly Message[], options: InboxReuse, current: readonly InboxItem[], residents: ReadonlyMap<string, Message>): Promise<{
    writes: SessionEventInput[];
    pending: InboxItem[];
    missing: string[];
    rebases: InboxEdits;
}>;
export {};
