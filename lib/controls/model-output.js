import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
export const MODEL_READ_LIMIT = 65_536;
export const MODEL_RECEIPT_LIMIT = 8_192;
export class ModelOutputError extends Error {
    code;
    reason;
    constructor(code, message, reason) {
        super(message);
        this.code = code;
        this.reason = reason;
        this.name = 'ModelOutputError';
    }
}
/** Byte-limited code-point prefix; JSON escaping is counted later by modelEnvelope. */
export function previewText(text, maxBytes = 256) {
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 0)
        throw new ModelOutputError('invalid-budget', 'Preview byte budget must be a nonnegative integer');
    let shownBytes = 0;
    let end = 0;
    for (const point of text) {
        const bytes = Buffer.byteLength(point, 'utf8');
        if (shownBytes + bytes > maxBytes)
            break;
        shownBytes += bytes;
        end += point.length;
    }
    const totalBytes = Buffer.byteLength(text, 'utf8');
    return { text: text.slice(0, end), totalBytes, shownBytes, truncated: end < text.length };
}
/** Plugin diagnostics only: do not pass commands, snapshots, or foreign errors here. */
export function modelError(code, message, reason) {
    return modelEnvelope('error', {}, { code: previewText(code, 128).text, message: previewText(message, 768).text, ...(reason === undefined ? {} : { reason: previewText(reason, 128).text }) });
}
/** Required and minimal facts are explicitly selected by the domain Adapter. */
export function modelReceipt(identity, facts, optional = {}, minimalFacts = facts) {
    try {
        return modelEnvelope('receipt', identity, { ...optional, ...facts });
    }
    catch (error) {
        if (!(error instanceof ModelOutputError) || error.code !== 'output-budget-exceeded')
            throw error;
    }
    try {
        return modelEnvelope('receipt', identity, { ...facts, omittedOptional: true });
    }
    catch (error) {
        if (!(error instanceof ModelOutputError) || error.code !== 'output-budget-exceeded')
            throw error;
    }
    return modelEnvelope('receipt', identity, { ...minimalFacts, omittedOptional: true, projected: true });
}
/** Deterministic JSON for ONE selected authorized source, never a complete runtime result. */
export function canonicalJson(value, signal) {
    const parts = [];
    for (const part of canonicalParts(value, signal))
        parts.push(encodePart(part));
    return parts.join('');
}
function encodePart(part) {
    return typeof part === 'string' ? part : JSON.stringify(part.text.slice(part.start, part.end)).slice(1, -1);
}
/** Splitting a JS string must not turn an astral code point into two escaped surrogates. */
function* stringParts(text) {
    yield '"';
    for (let start = 0; start < text.length;) {
        let end = Math.min(start + 16_384, text.length);
        if (end < text.length && text.charCodeAt(end - 1) >= 0xd800 && text.charCodeAt(end - 1) <= 0xdbff && text.charCodeAt(end) >= 0xdc00 && text.charCodeAt(end) <= 0xdfff)
            end--;
        yield { text, start, end };
        start = end;
    }
    yield '"';
}
function* canonicalParts(value, signal) {
    const ancestors = new Set();
    function* encode(item, depth) {
        signal?.throwIfAborted();
        if (depth > 256)
            throw new ModelOutputError('invalid-content', 'Selected content is nested too deeply');
        if (item === null) {
            yield 'null';
            return;
        }
        if (typeof item === 'string') {
            yield* stringParts(item);
            return;
        }
        if (typeof item === 'boolean' || (typeof item === 'number' && Number.isFinite(item))) {
            yield JSON.stringify(item);
            return;
        }
        if (typeof item !== 'object' || ancestors.has(item))
            throw new ModelOutputError('invalid-content', 'Selected content must be acyclic JSON data');
        const prototype = Object.getPrototypeOf(item);
        if (!Array.isArray(item) && prototype !== Object.prototype && prototype !== null)
            throw new ModelOutputError('invalid-content', 'Selected content must contain only JSON objects');
        ancestors.add(item);
        try {
            if (Array.isArray(item)) {
                yield '[';
                for (let index = 0; index < item.length; index++) {
                    if (index)
                        yield ',';
                    const descriptor = Object.getOwnPropertyDescriptor(item, index);
                    if (descriptor && !('value' in descriptor))
                        throw new ModelOutputError('invalid-content', 'Selected content cannot contain accessors');
                    yield* encode(descriptor?.value ?? null, depth + 1);
                }
                yield ']';
            }
            else {
                yield '{';
                let first = true;
                for (const key of Object.keys(item).sort()) {
                    const descriptor = Object.getOwnPropertyDescriptor(item, key);
                    if (!('value' in descriptor))
                        throw new ModelOutputError('invalid-content', 'Selected content cannot contain accessors');
                    if (descriptor.value === undefined)
                        continue;
                    if (!first)
                        yield ',';
                    first = false;
                    yield* stringParts(key);
                    yield ':';
                    yield* encode(descriptor.value, depth + 1);
                }
                yield '}';
            }
        }
        finally {
            ancestors.delete(item);
        }
    }
    yield* encode(value, 0);
}
const TOKEN_LIMIT = 4096;
const REPRESENTATION_VERSION = 2;
function digest(value) { return createHash('sha256').update(canonicalJson(value)).digest('hex'); }
/** Opaque cursors are bound to this reader and the exact view, not a grant of access. */
export function createModelOutput(options = {}) {
    const secret = options.secret === undefined ? randomBytes(32) : Buffer.from(options.secret);
    if (secret.length !== 32)
        throw new ModelOutputError('invalid-configuration', 'Model output secret must contain 32 bytes');
    const mount = digest(options.mountEpoch ?? randomBytes(32).toString('hex'));
    const representation = options.representationVersion ?? REPRESENTATION_VERSION;
    if (!Number.isSafeInteger(representation) || representation < 1)
        throw new ModelOutputError('invalid-configuration', 'Representation version must be a positive integer');
    function seal(binding, fields) {
        const payload = canonicalJson({ schema: 2, representation, mount, binding: digest(binding), type: 'page', ...fields });
        const iv = randomBytes(12);
        const cipher = createCipheriv('aes-256-gcm', secret, iv);
        cipher.setAAD(Buffer.from('workflows-model-output-v2'));
        const encrypted = Buffer.concat([cipher.update(payload, 'utf8'), cipher.final()]);
        const token = 'm2.' + Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64url');
        if (Buffer.byteLength(token) > TOKEN_LIMIT)
            throw new ModelOutputError('invalid-selector', 'Page cursor exceeds its bounded representation');
        return token;
    }
    function open(binding, token) {
        const invalid = () => new ModelOutputError('invalid-cursor', 'Selector is invalid for this caller, mount or representation');
        if (typeof token !== 'string' || token.length > TOKEN_LIMIT || !/^m2\.[A-Za-z0-9_-]+$/.test(token))
            throw invalid();
        let value;
        try {
            const encoded = token.slice(3);
            const bytes = Buffer.from(encoded, 'base64url');
            if (bytes.length < 29 || bytes.toString('base64url') !== encoded)
                throw invalid();
            const decipher = createDecipheriv('aes-256-gcm', secret, bytes.subarray(0, 12));
            decipher.setAAD(Buffer.from('workflows-model-output-v2'));
            decipher.setAuthTag(bytes.subarray(12, 28));
            value = JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8'));
        }
        catch {
            throw invalid();
        }
        if (!value || typeof value !== 'object' || Array.isArray(value) || value.schema !== 2 || value.representation !== representation
            || value.mount !== mount || value.type !== 'page')
            throw invalid();
        if (value.binding !== digest(binding))
            throw new ModelOutputError('revision-conflict', 'Current caller or scope changed; reopen its current view', 'current-view-changed');
        return value;
    }
    function preparePageCursor(binding, query, cursor) {
        const value = open(binding, cursor);
        const { lastKey, version } = value;
        if (Object.keys(value).sort().join(',') !== 'binding,lastKey,mount,query,representation,schema,type,version'
            || value.query !== digest(query) || typeof lastKey !== 'string' || Buffer.byteLength(lastKey) > 1024
            || typeof version !== 'string' || !/^[a-f0-9]{64}$/.test(version))
            throw new ModelOutputError('invalid-cursor', 'Cursor does not select this query');
        // Authenticated syntax and query match do not prove that the source cut is still current.
        return (freshBinding, sourceVersion) => {
            if (value.binding !== digest(freshBinding) || version !== digest(sourceVersion))
                throw new ModelOutputError('revision-conflict', 'Current view changed; reopen its first page', 'current-view-changed');
            return lastKey;
        };
    }
    return {
        pageCursor(binding, query, sourceVersion, lastKey) {
            if (typeof lastKey !== 'string' || Buffer.byteLength(lastKey) > 1024)
                throw new ModelOutputError('invalid-selector', 'Cursor sort key requires a bounded stable representation');
            return seal(binding, { query: digest(query), version: digest(sourceVersion), lastKey });
        },
        preparePageCursor,
        readPageCursor(binding, query, sourceVersion, cursor) {
            return preparePageCursor(binding, query, cursor)(binding, sourceVersion);
        },
    };
}
export function jsonBytes(value) {
    return Buffer.byteLength(JSON.stringify(value), 'utf8');
}
/** A final check, never an arbitrary-object truncator or full-result fallback. */
export function modelEnvelope(kind, identity, payload, budget = kind === 'receipt' || kind === 'error' ? MODEL_RECEIPT_LIMIT : MODEL_READ_LIMIT) {
    const maximum = kind === 'receipt' || kind === 'error' ? MODEL_RECEIPT_LIMIT : MODEL_READ_LIMIT;
    if (!Number.isSafeInteger(budget) || budget < 1 || budget > maximum)
        throw new ModelOutputError('invalid-budget', 'Output budget cannot exceed its fixed model-facing maximum');
    const value = { ...identity, ...payload, schemaVersion: 2, representationVersion: REPRESENTATION_VERSION, kind };
    if (jsonBytes(value) > budget)
        throw new ModelOutputError('output-budget-exceeded', 'Projected model output exceeds its JSON byte budget');
    return value;
}
