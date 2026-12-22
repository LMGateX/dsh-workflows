import type { InboxItem } from './delivery-inbox.js';
export declare function fieldDisplay({ seq, sender, blocks }: InboxItem): {
    prefix: string;
    text: string;
} | undefined;
export declare function displayCandidates(text: string, fields: boolean): Generator<{
    start: number;
    offset: number;
    text: string;
    split: boolean;
}, void, unknown>;
