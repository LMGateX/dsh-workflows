import type { Guard, WorkflowHost } from './host.js';
import type { Loaded, Operation, Publication, Source } from './types.js';
export declare const editOwner: (workspaceId: string, sessionId: string) => string;
export declare const ownerToken: (value: string) => string;
export declare function startEdit(guard: Guard, owner: string): Guard;
export declare class SourceCache {
    private readonly invalidate;
    private readonly entries;
    private directory?;
    private readonly controller;
    private readonly timer;
    private checking;
    constructor(invalidate: () => void);
    close(): Promise<void>;
    resetObservers(): void;
    private entry;
    private run;
    private check;
    private stamp;
    private candidate;
    private publish;
    private commit;
    private observe;
    read(source: Source, root: string, observe: boolean, force?: boolean, host?: WorkflowHost, defer?: boolean): Promise<{
        id: string;
        name: string;
        skills: import("./types.js").LoadedSkill[];
        companions?: {
            paired: number;
            excluded: number;
        };
        sourceCommit?: string;
        revision: string;
    }>;
    private init;
    preview(source: Source, root: string): Promise<Loaded>;
    status(source: Source, root: string, owner?: string, fromAgent?: boolean): Publication;
    operate(source: Source, root: string, host: WorkflowHost, revision: number, operation: Operation, owner?: string, editId?: string, takeoverToken?: string): Promise<{
        id: string;
        name: string;
        skills: import("./types.js").LoadedSkill[];
        companions?: {
            paired: number;
            excluded: number;
        };
        sourceCommit?: string;
        revision: string;
    } | undefined>;
}
