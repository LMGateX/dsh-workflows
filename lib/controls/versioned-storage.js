import { ControlsError, freeze, id, increment, invalid, revision } from './validation.js';
const immutableDocuments = new WeakSet();
/** Internal opt-in: the parser must validate and rebuild detached JSON, then deep
 * freeze its entire result. Only its exact outputs earn trust, never caller-owned
 * frozen values or a different parser’s outputs. The host’s domain retains its
 * schema transform output by identity, including inside the CAS callback.
 */
export function immutableDocumentParser(parse) {
    const outputs = new WeakSet();
    return value => {
        if (value !== null && typeof value === 'object' && outputs.has(value))
            return value;
        const parsed = parse(value);
        outputs.add(parsed);
        immutableDocuments.add(parsed);
        return parsed;
    };
}
function snapshot(parse, value) {
    const parsed = parse(value);
    revision(parsed.revision, 'document revision');
    // Validate before cloning; never turn malformed input into a valid document.
    // Detachment/freezing also protect callers of parsers that retain references.
    return immutableDocuments.has(parsed) ? parsed : freeze(structuredClone(parsed));
}
function candidate(parse, expectedRevision, next) {
    revision(expectedRevision, 'expected document revision');
    const parsed = snapshot(parse, next);
    if (parsed.revision !== increment(expectedRevision))
        invalid('CAS must advance document revision by exactly one');
    return parsed;
}
/** Explicitly NON-durable; never an automatic persistence fallback. */
export class MemoryVersionedStorage {
    parse;
    value;
    constructor(parse, seed) {
        this.parse = parse;
        this.value = seed === undefined ? undefined : snapshot(parse, seed);
    }
    async read() {
        return this.value === undefined ? undefined : snapshot(this.parse, this.value);
    }
    async compareAndSwap(expectedRevision, next) {
        const parsed = candidate(this.parse, expectedRevision, next);
        if ((this.value?.revision ?? 0) !== expectedRevision)
            return false;
        this.value = parsed;
        return true;
    }
}
// Identity is the actual handle, not its generic document type or record key.
// Single-file backends can leave ALL rows uncertain after one rejected write.
const tables = new WeakMap();
const adapterProofs = new WeakMap();
const rowProofs = new WeakMap();
let nextRowProof = 0;
class CasConflict extends Error {
}
function tableContext(table) {
    let context = tables.get(table);
    if (context === undefined) {
        context = { tail: Promise.resolve(), uncertain: false, pending: new Map(), adapters: new Map() };
        tables.set(table, context);
    }
    return context;
}
/** @internal A validated multi-row adapter owns this table even before its first row is read. */
export function registerVersionedTable(table) {
    tableContext(table);
}
function assertReadable(context) {
    if (context.uncertain)
        throw new ControlsError('storage-uncertain', 'storage write outcome requires closing and reopening the domain');
}
/** Internal, synchronous lookup on an already-open, plugin-owned table. Undefined
 * means no proof capability; null means currently unprovable/unsafe. Never opens
 * a source, awaits a write, parses a body, or clears either storage failure latch. */
export function versionedTableProof(table, key, healthOnly = false) {
    const context = tables.get(table);
    if (context === undefined)
        return undefined;
    if (context.uncertain || !healthOnly && context.pending.has(key))
        return null;
    try {
        const row = table.get(key);
        if (row === undefined || healthOnly)
            return 0;
        // This helper is used only on mounted, plugin-owned tables whose schemas already
        // deeply validate and detach rows. A top-level frozen foreign object is not that proof.
        if (row === null || typeof row !== 'object' || !Object.isFrozen(row))
            return null;
        let proof = rowProofs.get(row);
        if (proof === undefined) {
            proof = ++nextRowProof;
            rowProofs.set(row, proof);
        }
        return proof;
    }
    catch {
        return null;
    }
}
export function versionedStorageProof(storage, healthOnly = false) {
    return storage === undefined ? undefined : adapterProofs.get(storage)?.(healthOnly);
}
/** Same handle/key/parser returns the same adapter. The table-wide chain also
 * serializes first-row put, while existing-row CAS runs INSIDE host update.
 * A fresh wrapper around an uncertain handle does not clear its failure latch.
 */
export function createDomainVersionedStorage(table, key, parse) {
    id(key, 'storage record key');
    const context = tableContext(table);
    const existing = context.adapters.get(key);
    if (existing) {
        if (existing.parse !== parse)
            invalid('storage record key already uses a different document parser');
        // Parser identity establishes the cached adapter's document type.
        return existing.storage;
    }
    const shared = context;
    // Every read used to parse, structured-clone and deep-freeze the whole document.
    // Instrument polling reads the same revision many times per second, so the frozen
    // snapshot is retained and reused while the stored revision is unchanged; CAS above
    // advances the revision, which invalidates this cache automatically.
    let cached;
    const storage = {
        async read() {
            assertReadable(shared);
            const raw = table.get(key);
            if (raw === undefined)
                return undefined;
            const stored = typeof raw === 'object' && raw !== null ? raw.revision : undefined;
            if (cached !== undefined && stored === cached.revision)
                return cached;
            const value = snapshot(parse, raw);
            cached = value;
            return value;
        },
        compareAndSwap(expectedRevision, next) {
            assertReadable(shared);
            const parsed = candidate(parse, expectedRevision, next);
            shared.pending.set(key, (shared.pending.get(key) ?? 0) + 1);
            const result = shared.tail.then(async () => {
                assertReadable(shared);
                try {
                    if (table.get(key) === undefined) {
                        if (expectedRevision !== 0)
                            return false;
                        await table.put(key, parsed);
                        cached = parsed;
                        return true;
                    }
                    await table.update(key, current => {
                        if (snapshot(parse, current).revision !== expectedRevision)
                            throw new CasConflict();
                        return parsed;
                    });
                    cached = parsed;
                    return true;
                }
                catch (error) {
                    if (error instanceof CasConflict)
                        return false;
                    // I/O rejection may occur AFTER rename. Do not blindly overwrite
                    // potentially committed rows from the backend's old memory image.
                    shared.uncertain = true;
                    throw error;
                }
            }).finally(() => {
                const pending = shared.pending.get(key);
                if (pending === 1)
                    shared.pending.delete(key);
                else
                    shared.pending.set(key, pending - 1);
            });
            shared.tail = result.then(() => undefined, () => undefined);
            return result;
        },
    };
    adapterProofs.set(storage, healthOnly => versionedTableProof(table, key, healthOnly));
    shared.adapters.set(key, { parse, storage });
    return storage;
}
