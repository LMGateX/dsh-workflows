import { type Session, type UserMessage } from '@deepseek-ai/dsh-session';
import { type HandoffPlan } from './delivery-handoff.js';
import type { InboxState } from './delivery-inbox.js';
import type { DeliveryDocument } from './delivery-store.js';
type Route = NonNullable<DeliveryDocument['route']>;
type Meter = {
    events: number;
};
export declare function confirmHandoff(session: Session | undefined, route: Route, plan: HandoffPlan): void;
interface Authority {
    stamp: string;
    entries: InboxState['entries'];
}
/** An append-only receiver's negative hint, never a grant or an inbox projection.
 * A fresh exception takes the full path once, even if we can exclude it next time. */
export declare function probeHandoff(session: Session | undefined, createdAt: number, route: Route, claimed: readonly UserMessage[], valid: () => boolean, meter: Meter, authority?: Authority): Promise<"unknown" | "candidate" | "exception" | "skip">;
export {};
