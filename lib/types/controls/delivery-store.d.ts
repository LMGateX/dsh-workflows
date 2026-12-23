import type { InboxAuthority } from './inbox-settings.js';
import { DELIVERY_RIGHTS as rights, type DeliveryPolicyView } from './remote-contract.js';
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
export type DeliveryRight = typeof rights[number];
export type DeliverySubject = 'lead' | 'operator' | 'member';
export type DeliveryGrants = Readonly<Record<DeliverySubject, readonly DeliveryRight[]>>;
interface Settings {
    readonly enabled: boolean;
    readonly leadRef: string;
    readonly grants: DeliveryGrants;
    readonly level: 'L0' | 'L1';
}
type PolicyStamp = Pick<DeliveryPolicyView, 'source' | 'revision'> & {
    readonly stamp: string;
};
type Boundaries = Readonly<Record<'lead' | 'operator', number>>;
type Selection = PolicyStamp & Pick<DeliveryPolicyView, 'policy' | 'workspaceId'> & {
    readonly lastDenied: Boundaries & {
        readonly routeLead: number;
    };
};
type Workspace = InboxAuthority & {
    readonly delivery?: Selection;
};
export interface DeliveryGrant extends Settings {
    readonly grantRevision: number;
    readonly inherited?: PolicyStamp;
    readonly historyStart?: Boundaries;
    /** Lead-only fallback is continuous for takeover, not ordinary history. */
    readonly routeStart?: number;
    /** First permitted interval index: several cuts can share a sequence. */
    readonly carryStart?: Boundaries;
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
export type TakeoverRange = {
    readonly from: number;
    readonly end: number | null;
};
interface ReceiverRoute {
    readonly epoch: string;
    readonly revision: number;
    readonly ranges: readonly TakeoverRange[];
    readonly proof: string;
}
export interface DeliveryDocument extends Domains {
    readonly route?: ReceiverRoute;
    readonly schemaVersion: 1 | 2;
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
/** A recreated, rolled-back or lost settings row cannot revive a receiver. */
export declare function verifyReceiver(doc: DeliveryDocument, workspace?: InboxAuthority): void;
/** A pre-inheritance configuration, including a refusal, is a session override. */
export declare function needsDeliverySync(doc: DeliveryDocument | undefined, delivery?: Selection): boolean;
export declare function verifyDeliveryPolicy(doc: DeliveryDocument, delivery?: Selection): void;
/** Synchronous declaration hint only. Pending or uncertain storage is never a grant. */
export declare function readDeliveryGrant(table: VersionedTable<DeliveryDocument>, owner: DeliveryOwner | DeliveryIdentity, workspace?: Workspace): DeliveryGrant | undefined;
export declare function readDelivery(storage: Storage, owner: DeliveryIdentity): Promise<DeliveryDocument>;
/** A verified receiver cut, never a read or a missing/invalid row, activates the
 * default lead rights. Explicit user grants (including refusals) always win. */
export declare function effectiveGrant(doc: DeliveryDocument): DeliveryGrant;
export declare function permitsTakeover(grant: DeliveryGrant): boolean;
/** Persist only the receiver's half-open sequence intervals. Switching to native
 * closes acquisition, not the right to recover already admitted work. */
export declare function switchReceiver(storage: Storage, doc: DeliveryDocument, workspace: Workspace, seq: number, guard: Guard): Promise<void>;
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
export declare function syncDeliveryPolicy(storage: Storage, doc: DeliveryDocument, delivery: Selection, cut: {
    seq: number;
    workspace?: Workspace;
}, guard: Guard): Promise<DeliveryDocument>;
/** Operator-only; cut carries resolved item/version pairs from the authorized source. */
export declare function configureDelivery(storage: Storage, identity: DeliveryIdentity, actor: string, request: unknown, cut: {
    seq: number;
    carryRefs?: readonly string[];
    workspace?: Workspace;
}, guard?: Guard): Promise<Result>;
export declare function mutateDelivery(storage: Storage, identity: DeliveryIdentity, intent: Intent & {
    grantRevision: number;
}, change: Change, guard?: Guard): Promise<Result>;
type Observation = Partial<Pick<Domains, 'responsibility' | 'reminders'>> | undefined;
/** The native run key / reminder ledger already provides idempotency. */
export declare function recordDelivery(storage: Storage, identity: DeliveryIdentity, grantRevision: number, change: (doc: DeliveryDocument) => Observation | Promise<Observation>, guard?: Guard): Promise<DeliveryDocument>;
export {};
