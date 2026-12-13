import type { Loaded, Source } from './types.js';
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
    private check;
    private load;
    read(source: Source, root: string, observe: boolean, force?: boolean): Promise<Loaded>;
}
