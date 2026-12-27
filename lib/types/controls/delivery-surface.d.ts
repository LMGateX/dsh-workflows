import type { RequestMessage, UserMessage } from '@deepseek-ai/dsh-llm';
import { type Session, type SessionSeq } from '@deepseek-ai/dsh-session';
import type { InboxItem } from './delivery-inbox.js';
import { type InboxReuse } from './delivery-surface-results.js';
declare const section = "workflows-delivery";
declare module '@deepseek-ai/dsh-llm/types' {
    interface MessageSourceMap {
        'workflows-delivery': {
            kind: typeof section;
            formatVersion: 1;
        } & ({
            form: 'current';
            itemId: string;
            version: string;
        } | {
            form: 'reminder' | 'gap';
        });
    }
}
export interface DeliverySurfacePlan {
    remove: SessionSeq[];
    append: UserMessage[];
    present: string[];
    missing: string[];
    gap?: UserMessage;
}
export declare function isDeliverySurfaceMessage({ role, source, content }: RequestMessage): boolean;
export declare function hasDeliverySurface(session: Session): boolean;
export declare function clearDeliverySurface(session: Session, turn?: number, step?: number): boolean;
export declare function deliverySurfaceWitness(messages: readonly RequestMessage[], current: readonly InboxItem[], session?: Session, reuse?: boolean): string[];
export declare function planDeliverySurface(session: Session, current: readonly InboxItem[], reminder?: string, forceGap?: boolean, reuse?: InboxReuse, repeatedRetry?: boolean): Promise<DeliverySurfacePlan>;
export declare function applyDeliverySurface(session: Session, plan: DeliverySurfacePlan, turn?: number, step?: number): boolean;
export {};
