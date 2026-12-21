import type { Message } from '@deepseek-ai/dsh-llm';
import type { Session } from '@deepseek-ai/dsh-session';
import type { InboxItem } from './delivery-inbox.js';
export declare function indexInboxResults(session: Session): Promise<void>;
export declare function inboxResultWitness(session: Session, selected: Map<string, InboxItem>): (message: Message, seen: Map<string, Message>) => void;
