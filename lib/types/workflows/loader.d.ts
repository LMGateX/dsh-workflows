import { type FileData, type Tree } from './source-tree.js';
import type { Loaded, LoadedSkill, Source } from './types.js';
export declare const usesWorkspaceRoot: (path: string) => boolean;
export declare function sourceLocation(source: Source, root: string): string;
export declare function publicationIdentity(source: Source, root: string): {
    key: string;
    path: string;
};
export declare function sourceStamp(source: Source, root: string, signal?: AbortSignal): Promise<string>;
export declare function sourceChanged(source: Source, root: string, previous: Loaded, signal?: AbortSignal): Promise<boolean>;
interface SkillChecks {
    paired: Set<string>;
    report(code: 'missing-resource' | 'companion-reference' | 'invalid-skill' | 'duplicate-name', path: string): void;
}
export declare function discoverReleases(parent: string, signal: AbortSignal): Promise<string[]>;
export declare class AmbiguousCollection extends Error {
}
export declare const companionSuffix = ".zh-CN.md";
export declare function executionFiles(files: FileData[]): FileData[];
export declare function recheckGitManifest(source: Source, value: Loaded, signal: AbortSignal): Promise<string | undefined>;
export declare function loadSource(source: Source, root: string, cacheDir: string, signal?: AbortSignal, checkRelease?: boolean): Promise<Loaded>;
export declare function readCollection(tree: Tree, signal?: AbortSignal, orphan?: (path: string) => void): Promise<{
    dirs: string[];
    collected: FileData[];
}>;
export declare function parseSkills(dirs: string[], resources: FileData[], checks?: SkillChecks): LoadedSkill[];
export declare function encodeSnapshot(value: Loaded, signal?: AbortSignal): Promise<string>;
export declare function decodeSnapshot(source: Source, revision: string, payload: string, signal?: AbortSignal): Promise<{
    skills: LoadedSkill[];
    files: FileData[];
    commit: string;
    paired: number | undefined;
}>;
export declare function filteredPublication(source: Source, revision: string, payload: string, signal: AbortSignal): Promise<{
    revision: string;
    payload: string;
}>;
export declare function restoreSnapshot(source: Source, revision: string, payload: string, cacheDir: string, signal?: AbortSignal): Promise<Loaded>;
export {};
