import { type Session, type UserMessage } from '@deepseek-ai/dsh-session';
import type { DeliveryDocument } from './delivery-store.js';
type Route = NonNullable<DeliveryDocument['route']>;
type Meter = {
    events: number;
};
/** An append-only receiver's negative hint, never a grant or an inbox projection.
 * A fresh exception takes the full path once, even if we can exclude it next time. */
export declare function probeHandoff(session: Session | undefined, createdAt: number, route: Route, claimed: readonly UserMessage[], valid: () => boolean, meter: Meter): Promise<"unknown" | "candidate" | "exception" | "skip">;
export {};
