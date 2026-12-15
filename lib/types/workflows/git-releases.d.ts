import type { Inspection, Source } from './types.js';
type Repository = {
    root: string;
    prefix: string;
};
export declare function releaseRepository(parent: string, signal: AbortSignal): Promise<Repository>;
export declare function inspectReleases(source: Source, signal: AbortSignal): Promise<Inspection>;
export declare function verifyRelease(source: Source, signal: AbortSignal): Promise<void>;
export declare function verifyReleaseRoot(source: Source, signal: AbortSignal): Promise<string>;
export declare function updates(source: Source, known: Source[], signal: AbortSignal): Promise<{
    releases: Source[];
    warnings: string[];
}>;
export {};
