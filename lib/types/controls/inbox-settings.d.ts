import type { InboxEdit, InboxSettings } from './remote-contract.js';
import { type PolicySnapshot } from './policy.js';
import { type VersionedTable } from './versioned-storage.js';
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
/** The operator grant is separate from the model-writable policy and its revision. */
export declare function inboxSettings(table: VersionedTable<InboxConfig>): {
    read: (workspaceId: string | null, snapshot: PolicySnapshot, verified: boolean) => InboxSettings;
    save: ({ workspaceId, enabled, expectedRevision }: InboxEdit) => Promise<void>;
    forWorkspace(workspaceId: string): {
        epoch: string;
        revision: number;
        valid: () => boolean;
        enabled: boolean | null;
        configured: boolean;
    };
};
export type InboxConfiguration = ReturnType<typeof inboxSettings>;
export type InboxAuthority = Pick<ReturnType<InboxConfiguration['forWorkspace']>, 'epoch' | 'revision' | 'configured'>;
export {};
