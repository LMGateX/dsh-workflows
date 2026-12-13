type VersionedDocument = {
    readonly revision: number;
};
type ParseDocument<T extends VersionedDocument> = (value: unknown) => T;
/** Internal opt-in: the parser must validate and rebuild detached JSON, then deep
 * freeze its entire result. Only its exact outputs earn trust, never caller-owned
 * frozen values or a different parser’s outputs. The host’s domain retains its
 * schema transform output by identity, including inside the CAS callback.
 */
export declare function immutableDocumentParser<T extends VersionedDocument>(parse: ParseDocument<T>): ParseDocument<T>;
/** Atomic and durable CAS; an absent record has revision 0. Explicitly owned by
 * trusted plugin code, not exposed as a model tool. A rejected write may have
 * committed: reads/writes must stop until a fresh domain/table handle is opened.
 */
export interface VersionedStorage<T extends VersionedDocument> {
    read(): Promise<unknown | undefined>;
    compareAndSwap(expectedRevision: number, next: T): Promise<boolean>;
}
/** Trusted cleanup coordination only. Report absence after a scoped replay lookup,
 * uncertainty at CAS submission, and no commit after an explicit CAS refusal.
 * A rejected CAS does not clear the issued state. Never transported as request data. */
export type CleanupWriteProgress = (issued: boolean) => void;
/** Structural slice of DSH KvTable. The host owns schema/open/close. Every key
 * used by these adapters must be exclusively owned: no external put/delete.
 * One actual table handle in a dedicated SINGLE-TABLE unit/domain in one host.
 * Uncoordinated sibling tables sharing a backend image are unsupported: callers
 * must not write around this table-wide failure latch. NOT cross-process CAS.
 */
export interface VersionedTable<T extends VersionedDocument> {
    get(key: string): unknown | undefined;
    put(key: string, value: T): Promise<void>;
    update(key: string, fn: (current: T) => T): Promise<T>;
}
/** Explicitly NON-durable; never an automatic persistence fallback. */
export declare class MemoryVersionedStorage<T extends VersionedDocument> implements VersionedStorage<T> {
    private readonly parse;
    private value;
    constructor(parse: ParseDocument<T>, seed?: unknown);
    read(): Promise<T | undefined>;
    compareAndSwap(expectedRevision: number, next: T): Promise<boolean>;
}
/** @internal A validated multi-row adapter owns this table even before its first row is read. */
export declare function registerVersionedTable(table: VersionedTable<VersionedDocument>): void;
/** Internal, synchronous lookup on an already-open, plugin-owned table. Undefined
 * means no proof capability; null means currently unprovable/unsafe. Never opens
 * a source, awaits a write, parses a body, or clears either storage failure latch. */
export declare function versionedTableProof(table: Pick<VersionedTable<VersionedDocument>, 'get'>, key: string, healthOnly?: boolean): number | null | undefined;
export declare function versionedStorageProof(storage: object | undefined, healthOnly?: boolean): number | null | undefined;
/** Same handle/key/parser returns the same adapter. The table-wide chain also
 * serializes first-row put, while existing-row CAS runs INSIDE host update.
 * A fresh wrapper around an uncertain handle does not clear its failure latch.
 */
export declare function createDomainVersionedStorage<T extends VersionedDocument>(table: VersionedTable<T>, key: string, parse: ParseDocument<T>): VersionedStorage<T>;
export {};
