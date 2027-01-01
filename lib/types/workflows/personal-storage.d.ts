import type { Agent } from '@deepseek-ai/dsh-agent';
import { type VersionedTable } from '../controls/versioned-storage.js';
export type PersonalTable<T extends {
    readonly revision: number;
}> = VersionedTable<T> & {
    entries(): IterableIterator<[string, T]>;
};
export declare function selectionKey(agent: Agent, workspace: string): string;
export declare function conflict(): never;
export declare abstract class PersonalStore<T extends {
    readonly revision: number;
}> {
    protected readonly table: PersonalTable<T>;
    private readonly parse;
    private readonly initial;
    private readonly writing;
    constructor(table: PersonalTable<T>, parse: (raw: unknown) => T, initial: T);
    read(key: string): Promise<{
        value: T;
        current: () => boolean;
        write(change: Omit<T, "revision">): Promise<T>;
    }>;
    protected settled(): boolean;
    revoke(disabled: (workspace: string) => boolean): Promise<void>;
    protected abstract retire(row: T, disabled: (workspace: string) => boolean): Omit<T, 'revision'> | undefined;
}
