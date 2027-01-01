import { type FileData, type Tree } from './source-tree.js';
import type { ReleaseDetails, Source } from './types.js';
export declare function releaseDetails(source: Source, revision: string, commit?: string, manifestSha256?: string): ReleaseDetails;
export declare function verifyManifest(tree: Tree, version: string, collected: FileData[], maxFiles: number, maxBytes: number, signal?: AbortSignal): Promise<string | undefined>;
