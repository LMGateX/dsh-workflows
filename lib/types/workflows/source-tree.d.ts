export type FileData = {
    path: string;
    bytes: Buffer;
    executable: boolean;
};
type Kind = 'directory' | 'file' | 'unsupported';
export interface Tree {
    commit?: string;
    kind(path: string): Promise<Kind | undefined>;
    list(path: string): Promise<string[]>;
    read(paths: string[], limit: number): Promise<FileData[]>;
    verify(signal?: AbortSignal): Promise<void>;
}
export declare function relativeDir(input: string, field: string): string;
interface DiskTree extends Tree {
    stamp(dirs: string[]): string;
}
export declare function diskTree(base: string, subdir: string, signal?: AbortSignal): Promise<DiskTree>;
export declare function gitReader(cwd: string, signal?: AbortSignal): (args: string[], input?: string, maxBuffer?: number) => Promise<NonSharedBuffer>;
export declare function branchTip(base: string, branch: string, signal?: AbortSignal): Promise<string>;
export declare function gitTree(base: string, branch: string, subdir: string, signal?: AbortSignal): Promise<Tree>;
export declare function objectTree(base: string, commit: string, tree: string, signal?: AbortSignal, release?: boolean): Promise<Tree>;
export {};
