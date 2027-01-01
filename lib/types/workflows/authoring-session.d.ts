import type { SessionHeader } from '@deepseek-ai/dsh-session';
import type { Workspace } from '@deepseek-ai/dsh-workspace';
import type { AuthoringRequest, AuthoringView } from '../controls/remote-contract.js';
import { type VersionedTable } from '../controls/versioned-storage.js';
interface Birth {
    id: string;
    createdAt: number;
}
interface Reservation {
    since: number;
    existing: readonly string[];
    uncertain?: true;
}
interface State {
    revision: number;
    pending?: Reservation;
    sessions: readonly Birth[];
}
export declare const parseAuthoringState: (value: unknown) => State;
export declare class AuthoringSessions {
    private readonly table;
    private readonly writes;
    private readonly attaching;
    private readonly owners;
    constructor(table: VersionedTable<State> & {
        entries(): Iterable<[string, State]>;
    });
    private candidate;
    private load;
    private save;
    private queue;
    private suspend;
    attached(workspace: Workspace, header: SessionHeader, birth?: 'new' | 'existing'): Promise<void>;
    /** Program-only observation never claims or suspends a pending authoring slot. */
    captureOrdinary(workspace: Workspace, header: SessionHeader): (() => boolean) | undefined;
    active(workspace: Workspace, owner: string, live?: SessionHeader): Promise<boolean>;
    settings(workspace: Workspace, request: Exclude<AuthoringRequest, {
        action: 'status';
    }>, current: () => boolean): Promise<AuthoringView>;
}
export {};
