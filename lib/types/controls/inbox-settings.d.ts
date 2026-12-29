import { type DeliveryPolicy, type DeliveryPolicyEdit, type DeliveryPolicyView, type InboxEdit, type InboxSettings } from './remote-contract.js';
import { type PolicySnapshot } from './policy.js';
import { type VersionedTable } from './versioned-storage.js';
export declare function inboxGrants(grants: DeliveryPolicy['grants']): DeliveryPolicy['grants'];
export declare function requireInboxGrants(grants: DeliveryPolicy['grants']): void;
interface InboxConfig {
    readonly schemaVersion: 1;
    readonly epoch: string;
    readonly revision: number;
    readonly enabled: boolean;
    readonly overrides: readonly {
        workspaceId: string;
        enabled: boolean;
    }[];
}
export declare const parseInboxConfig: (value: unknown) => InboxConfig;
type Readers = {
    readonly lead: number;
    readonly operator: number;
    readonly routeLead: number;
};
interface PolicyEntry {
    readonly lastDenied: Readers;
    readonly workspaceId: string | null;
    readonly policy: DeliveryPolicy | null;
    readonly revision: number;
}
interface PolicyDocument {
    readonly schemaVersion: 2;
    readonly epoch: string;
    readonly revision: number;
    readonly entries: readonly PolicyEntry[];
}
type SettingsRow = InboxConfig | PolicyDocument;
export declare function parseSettingsRow(value: unknown): SettingsRow;
/** The operator grant is separate from the workspace policy and its revision. */
export declare function inboxSettings(table: VersionedTable<SettingsRow>): {
    read: (workspaceId: string | null, snapshot: PolicySnapshot, verified: boolean) => InboxSettings;
    save: ({ workspaceId, enabled, expectedRevision }: InboxEdit) => Promise<void>;
    saveDelivery: ({ workspaceId, policy, expectedRevision }: DeliveryPolicyEdit) => Promise<void>;
    readDelivery: (workspaceId: string | null) => DeliveryPolicyView;
    forWorkspace(workspaceId: string): {
        epoch: string;
        revision: number;
        delivery: {
            stamp: string;
            lastDenied: {
                lead: number;
                operator: number;
                routeLead: number;
            };
            revision: number;
            policy: DeliveryPolicy | null;
            source: "global" | "workspace" | "none";
            supportedRights: readonly ("link" | "delivery" | "report" | "facts" | "inboxBody" | "inboxUpdate" | "propose" | "decide" | "inquire")[];
            workspaceId: string | null;
        };
        valid: () => boolean;
        enabled: boolean | null;
        configured: boolean;
    };
};
export type InboxConfiguration = ReturnType<typeof inboxSettings>;
export type InboxAuthority = Pick<ReturnType<InboxConfiguration['forWorkspace']>, 'epoch' | 'revision' | 'configured'>;
export {};
