/** Private event classes: 0 inert, 1 step/start, 2 turn/end, 3 state barrier
 * (catalog, splice or user append). No message, identity or log reader crosses. */
export interface IndexBatch {
    kind: 'inbox-index';
    codes: Uint8Array;
    from: number;
    intervals: readonly {
        from: number;
        end: number;
    }[];
    startSeq: number;
    closed: boolean;
}
export interface IndexPlan {
    kind: 'inbox-index';
    from: number;
    end: number;
    offsets: Uint32Array;
}
/** Compute an ordered sparse replay. Preserve the first blind event after
 * every possible in-flight change, including an otherwise inert event. */
export declare function indexBatch({ codes, from, intervals, startSeq, closed }: IndexBatch): IndexPlan;
