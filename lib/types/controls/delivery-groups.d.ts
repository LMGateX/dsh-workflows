import { type InboxList, type InboxState } from './delivery-inbox.js';
import { groupRef, senderKey, type InboxSource } from './delivery-inbox-source.js';
export { groupRef, senderKey };
interface Group {
    groupId: string;
    agentName?: string;
    pending: number;
    current: number;
    messages: number;
    settlements: number;
    uncertain: number;
    oldest: number;
    latest: number;
    focused: boolean;
}
export interface InboxGroups extends Omit<InboxList, 'items' | 'action'> {
    action: 'groups';
    groups: Group[];
    open: number;
    current: number;
}
export declare function groupsInbox(state: InboxState, source: InboxSource, raw: unknown): Promise<InboxGroups>;
export interface InboxFocus {
    schemaVersion: 2;
    representationVersion: 2;
    kind: 'receipt';
    action: 'focus' | 'unfocus';
    operationId: string;
    changed: boolean;
    /** Stable bookmark for validating the stored operation, not a group reference. */
    focusKey?: string;
}
export declare function focusInbox(state: InboxState, source: InboxSource, raw: unknown): Promise<InboxFocus>;
