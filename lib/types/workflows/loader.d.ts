import type { Loaded, Source } from './types.js';
export declare function sourceLocation(source: Source, root: string): string;
export declare function sourceStamp(source: Source, root: string, signal?: AbortSignal): Promise<string>;
export declare function sourceChanged(source: Source, root: string, previous: Loaded, signal?: AbortSignal): Promise<boolean>;
export declare function loadSource(source: Source, root: string, cacheDir: string, signal?: AbortSignal): Promise<Loaded>;
