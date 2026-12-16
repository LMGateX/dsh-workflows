import type { Agent } from '@deepseek-ai/dsh-agent';
import { type PolicySnapshot } from '../controls/policy.js';
import { type VersionedTable } from '../controls/versioned-storage.js';
export interface RoleReference {
    readonly workspace: string;
    readonly skill: string;
    readonly source: string;
    readonly version: string;
}
export interface RoleDocument {
    readonly revision: number;
    readonly selected?: RoleReference;
    readonly invalidated?: true;
}
export declare function skillName(value: unknown): string;
export declare const parseRoleDocument: (value: unknown) => RoleDocument;
export declare function hasDisabledSkills(policy: PolicySnapshot): boolean;
export declare function restoresSkills(before: PolicySnapshot, after: PolicySnapshot): boolean;
type RoleTable = VersionedTable<RoleDocument> & {
    entries(): IterableIterator<[string, RoleDocument]>;
};
export declare function selectionKey(agent: Agent, workspace: string): string;
export declare function conflict(): never;
export declare class RoleStore {
    private readonly table;
    private readonly writing;
    constructor(table: RoleTable);
    hasContext(key: string): boolean;
    read(key: string): Promise<{
        value: RoleDocument;
        current: () => boolean;
        write(change: Omit<RoleDocument, "revision">): Promise<{
            selected?: RoleReference;
            invalidated?: true;
            revision: number;
        }>;
    }>;
    revoke(disabled: (workspace: string) => boolean): Promise<void>;
}
export {};
