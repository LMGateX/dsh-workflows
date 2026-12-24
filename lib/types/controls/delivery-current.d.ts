import type { InboxItem, InboxState } from './delivery-inbox.js';
import { type InboxCache, type InboxSource, type Original } from './delivery-inbox-source.js';
export interface CurrentRange {
    state: InboxState;
    startSeq: number | undefined;
    stamp: string;
    closed: boolean;
    takeover: readonly {
        from: number;
        end: number | null;
    }[];
    legacy: readonly {
        from: number;
        end: number | null;
    }[];
    intervals: readonly {
        from: number;
        end: number;
    }[];
    carryRefs: readonly string[];
}
export declare function rememberCurrent(source: InboxSource, row: Original): void;
export declare function rememberFocus(source: InboxSource, state: InboxState, selected: readonly InboxItem[]): void;
type Cut = Pick<InboxSource, 'identity' | 'end' | 'inheritedEventCount' | 'readEvents'>;
export declare function currentCoordinates(cache: InboxCache | undefined, cut: Cut, range: CurrentRange, catalog: string | undefined): Promise<"version" | "directory" | "scope" | "cold" | "delta" | {
    selected: InboxItem[];
    advance(): void;
}>;
export {};
