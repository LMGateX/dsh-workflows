import { type ResponsibilityState } from './delivery-responsibility.js';
import { type InboxState } from './delivery-inbox.js';
import { type ReminderState } from './delivery-reminders.js';
import { type VersionedStorage, type VersionedTable } from './versioned-storage.js';
export interface DeliveryOwner {
    readonly workspaceId: string;
    readonly ownerSessionId: string;
    readonly ownerCreatedAt: number;
}
export interface DeliveryIdentity extends DeliveryOwner {
    readonly instrumentInstanceId: string;
    readonly leadRef: string;
}
export declare function deliveryKey(owner: DeliveryOwner): string;
declare const rights: readonly ["facts", "link", "report", "inboxBody", "inboxUpdate"];
export type DeliveryRight = typeof rights[number];
export type DeliverySubject = 'lead' | 'operator' | 'member';
export type DeliveryGrants = Readonly<Record<DeliverySubject, readonly DeliveryRight[]>>;
interface Settings {
    readonly enabled: boolean;
    readonly leadRef: string;
    readonly grants: DeliveryGrants;
    readonly level: 'L0' | 'L1';
}
export interface DeliveryGrant extends Settings {
    readonly grantRevision: number;
}
export interface DeliveryConfiguration extends Settings {
    readonly expectedGrantRevision: number;
    readonly operationId: string;
    readonly carryRefs: readonly string[];
}
export declare function parseDeliveryConfiguration(value: unknown): DeliveryConfiguration;
export interface DeliveryInterval {
    readonly startSeq: number;
    readonly endSeq: number | null;
    readonly carryRefs: readonly string[];
}
interface Operation {
    readonly operationId: string;
    readonly actorHash: string;
    readonly commandHash: string;
    readonly appliedRevision: number;
    readonly grantRevision: number;
    readonly configHash: string | null;
    readonly receipt: unknown;
}
interface Domains {
    readonly responsibility: ResponsibilityState;
    readonly inbox: InboxState;
    readonly reminders: ReminderState;
}
export interface DeliveryDocument extends Domains {
    readonly schemaVersion: 1;
    readonly identity: DeliveryIdentity;
    readonly revision: number;
    readonly observationRevision: number;
    readonly grant: DeliveryGrant;
    readonly intervals: readonly DeliveryInterval[];
    readonly operations: readonly Operation[];
}
type Storage = VersionedStorage<DeliveryDocument>;
type Guard = () => void;
interface Result {
    readonly document: DeliveryDocument;
    readonly appliedRevision: number;
    readonly replayed: boolean;
    readonly receipt: unknown;
}
/** Only validated, detached, deeply frozen rows may be reused on a hot read. */
export declare const parseDeliveryDocument: (value: unknown) => DeliveryDocument;
/** Synchronous declaration hint only. Pending or uncertain storage is never a grant. */
export declare function readDeliveryGrant(table: VersionedTable<DeliveryDocument>, owner: DeliveryOwner | DeliveryIdentity): DeliveryGrant | undefined;
export declare function readDelivery(storage: Storage, owner: DeliveryIdentity): Promise<DeliveryDocument>;
interface Intent {
    actor: string;
    operationId: string;
    command: unknown;
    grantRevision?: number;
}
interface Update extends Partial<Domains> {
    receipt?: unknown;
}
type Change = (doc: DeliveryDocument) => Update | Promise<Update>;
/** Operator-only; cut carries resolved item/version pairs from the authorized source. */
export declare function configureDelivery(storage: Storage, identity: DeliveryIdentity, actor: string, request: unknown, cut: {
    seq: number;
    carryRefs?: readonly string[];
}, guard?: Guard): Promise<Result>;
export declare function mutateDelivery(storage: Storage, identity: DeliveryIdentity, intent: Intent & {
    grantRevision: number;
}, change: Change, guard?: Guard): Promise<Result>;
type Observation = Partial<Pick<Domains, 'responsibility' | 'reminders'>> | undefined;
/** The native run key / reminder ledger already provides idempotency. */
export declare function recordDelivery(storage: Storage, identity: DeliveryIdentity, grantRevision: number, change: (doc: DeliveryDocument) => Observation | Promise<Observation>, guard?: Guard): Promise<DeliveryDocument>;
export {};
