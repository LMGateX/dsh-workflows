import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import { setImmediate as yieldToCaller } from 'node:timers/promises'
import { types } from 'node:util'

/** Model-facing output only. Adapters select authorized domain facts before calling. */
export interface ModelBinding {
  instanceId: string
  workspaceId: string
  callerSessionId: string
  principal: string
  scopeFingerprint: string
  /** The authenticated binding prevents reuse between distinct body readers. */
  detailTool?: 'mattpocock_decision' | 'mattpocock_controls' | 'mattpocock_history' | 'mattpocock_worktree' | 'mattpocock_resource' | 'mattpocock_audit'
}
export type ModelSourceDomain = 'records' | 'windows' | 'assignment' | 'worktree-binding' | 'observation' | 'policy' | 'resource' | 'audit' | 'history'
export interface ModelSource {
  domain: ModelSourceDomain
  /** Stable bounded key from sourceKey(), not an arbitrary storage key or JSONPath. */
  key: string
  sourceVersion: string | number
  value: unknown
  coverage?: unknown
}
/** Must re-authorize the real caller on every call; a locator is never a credential. */
export type AuthorizedSourceResolver = (selector: { domain: ModelSourceDomain; key: string }, signal?: AbortSignal) => ModelSource | null | Promise<ModelSource | null>
export const MODEL_READ_LIMIT = 65_536
export const MODEL_RECEIPT_LIMIT = 8_192
export type ModelKind = 'current' | 'page' | 'receipt' | 'detail' | 'content' | 'error'

export class ModelOutputError extends Error {
  constructor(readonly code: string, message: string, readonly reason?: string) {
    super(message)
    this.name = 'ModelOutputError'
  }
}

/** Byte-limited code-point prefix; JSON escaping is counted later by modelEnvelope. */
export function previewText(text: string, maxBytes = 256) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) throw new ModelOutputError('invalid-budget', 'Preview byte budget must be a nonnegative integer')
  let shownBytes = 0
  let end = 0
  for (const point of text) {
    const bytes = Buffer.byteLength(point, 'utf8')
    if (shownBytes + bytes > maxBytes) break
    shownBytes += bytes
    end += point.length
  }
  const totalBytes = Buffer.byteLength(text, 'utf8')
  return { text: text.slice(0, end), totalBytes, shownBytes, truncated: end < text.length }
}

/** Explicit representation for a long identity, never a silently shortened ID. */
export function referenceText(text: string, maxBytes = 128) {
  const preview = previewText(text, maxBytes)
  return preview.truncated ? { ...preview, sha256: createHash('sha256').update(text).digest('hex') } : text
}

/** Plugin diagnostics only: do not pass commands, snapshots, or foreign errors here. */
export function modelError(code: string, message: string, reason?: string) {
  return modelEnvelope('error', {}, { code: previewText(code, 128).text, message: previewText(message, 768).text, ...(reason === undefined ? {} : { reason: previewText(reason, 128).text }) })
}

/** Required and minimal facts are explicitly selected by the domain Adapter. */
export function modelReceipt<I extends object, F extends object>(identity: I, facts: F, optional: object = {}, minimalFacts: object = facts) {
  try {
    return modelEnvelope('receipt', identity, { ...optional, ...facts })
  } catch (error) {
    if (!(error instanceof ModelOutputError) || error.code !== 'output-budget-exceeded') throw error
  }
  try {
    return modelEnvelope('receipt', identity, { ...facts, omittedOptional: true })
  } catch (error) {
    if (!(error instanceof ModelOutputError) || error.code !== 'output-budget-exceeded') throw error
  }
  return modelEnvelope('receipt', identity, { ...minimalFacts, omittedOptional: true, projected: true })
}

/** Packs already-authorized, already-projected rows, never raw history/snapshot values.
 * makeEnvelope must be pure; its cursor uses the supplied delivered lastIndex.
 * An oversized first row needs a domain preview/locator, not an endlessly empty page. */
export function packModelRows<T, E>(options: { rows: readonly T[]; limit?: number; budget?: number; makeEnvelope: (rows: T[], lastIndex: number, more: boolean) => E }): E {
  const { rows, makeEnvelope, budget = MODEL_READ_LIMIT, limit = 20 } = options
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new ModelOutputError('invalid-limit', 'Page limit must be between 1 and 100')
  if (!Number.isSafeInteger(budget) || budget < 1 || budget > MODEL_READ_LIMIT) throw new ModelOutputError('invalid-budget', 'Page budget must be between 1 and 65536')
  const empty = makeEnvelope([], -1, rows.length > 0)
  if (jsonBytes(empty) > budget) throw new ModelOutputError('output-budget-exceeded', 'Page metadata exceeds the JSON byte budget')
  if (!rows.length) return empty
  let result = empty
  const packed: T[] = []
  for (let index = 0; index < Math.min(rows.length, limit); index++) {
    packed.push(rows[index]!)
    let candidate: E
    try {
      candidate = makeEnvelope([...packed], index, index + 1 < rows.length)
      if (jsonBytes(candidate) > budget) throw new ModelOutputError('output-budget-exceeded', 'Page exceeds the JSON byte budget')
    } catch (error) {
      if (!(error instanceof ModelOutputError) || error.code !== 'output-budget-exceeded') throw error
      if (index === 0) throw new ModelOutputError('row-too-large', 'First projected row requires a smaller domain preview and a content locator')
      break
    }
    result = candidate
  }
  return result
}

/** Deterministic JSON for ONE selected authorized source, never a complete runtime result. */
export function canonicalJson(value: unknown, signal?: AbortSignal): string {
  const parts: string[] = []
  for (const part of canonicalParts(value, signal)) parts.push(encodePart(part))
  return parts.join('')
}

// A string part is a source reference, not its escaped copy. Warm byte windows skip
// unneeded parts without running JSON.stringify or copying any bytes of them.
type CanonicalPart = string | { readonly text: string; readonly start: number; readonly end: number }
function encodePart(part: CanonicalPart): string {
  return typeof part === 'string' ? part : JSON.stringify(part.text.slice(part.start, part.end)).slice(1, -1)
}

/** Splitting a JS string must not turn an astral code point into two escaped surrogates. */
function* stringParts(text: string): Generator<CanonicalPart> {
  yield '"'
  for (let start = 0; start < text.length;) {
    let end = Math.min(start + 16_384, text.length)
    if (end < text.length && text.charCodeAt(end - 1) >= 0xd800 && text.charCodeAt(end - 1) <= 0xdbff && text.charCodeAt(end) >= 0xdc00 && text.charCodeAt(end) <= 0xdfff) end--
    yield { text, start, end }
    start = end
  }
  yield '"'
}
function* canonicalParts(value: unknown, signal?: AbortSignal, observeObject?: (value: object) => void): Generator<CanonicalPart> {
  const ancestors = new Set<object>()
  function* encode(item: unknown, depth: number): Generator<CanonicalPart> {
    signal?.throwIfAborted()
    if (depth > 256) throw new ModelOutputError('invalid-content', 'Selected content is nested too deeply')
    if (item === null) { yield 'null'; return }
    if (typeof item === 'string') { yield* stringParts(item); return }
    if (typeof item === 'boolean' || (typeof item === 'number' && Number.isFinite(item))) { yield JSON.stringify(item); return }
    if (typeof item !== 'object' || ancestors.has(item)) throw new ModelOutputError('invalid-content', 'Selected content must be acyclic JSON data')
    const prototype = Object.getPrototypeOf(item)
    if (!Array.isArray(item) && prototype !== Object.prototype && prototype !== null) throw new ModelOutputError('invalid-content', 'Selected content must contain only JSON objects')
    observeObject?.(item)
    ancestors.add(item)
    try {
      if (Array.isArray(item)) {
        yield '['
        for (let index = 0; index < item.length; index++) {
          if (index) yield ','
          const descriptor = Object.getOwnPropertyDescriptor(item, index)
          if (descriptor && !('value' in descriptor)) throw new ModelOutputError('invalid-content', 'Selected content cannot contain accessors')
          yield* encode(descriptor?.value ?? null, depth + 1)
        }
        yield ']'
      } else {
        yield '{'
        let first = true
        for (const key of Object.keys(item).sort()) {
          const descriptor = Object.getOwnPropertyDescriptor(item, key)!
          if (!('value' in descriptor)) throw new ModelOutputError('invalid-content', 'Selected content cannot contain accessors')
          if (descriptor.value === undefined) continue
          if (!first) yield ','
          first = false
          yield* stringParts(key)
          yield ':'
          yield* encode(descriptor.value, depth + 1)
        }
        yield '}'
      }
    } finally { ancestors.delete(item) }
  }
  yield* encode(value, 0)
}

const CONTENT_INDEX_CHECKPOINTS = 4096
interface ContentIndex { readonly stride: number; readonly ends: Float64Array }

/** Awaited cooperative encoding, with immutability verified during the canonical walk. */
async function selectedContent(value: unknown, signal?: AbortSignal) {
  const chunks: Buffer[] = []
  const hash = createHash('sha256')
  let reusable = value !== null && typeof value === 'object'
  let sinceYield = 0, ordinal = 0, total = 0, stride = 1
  let ends: number[] = []
  for (const part of canonicalParts(value, signal, item => {
    if (reusable && (types.isProxy(item) || !Object.isFrozen(item))) reusable = false
  })) {
    signal?.throwIfAborted()
    const bytes = Buffer.from(encodePart(part), 'utf8')
    chunks.push(bytes)
    hash.update(bytes)
    total += bytes.length
    if (reusable && ++ordinal % stride === 0) {
      ends.push(total)
      if (ends.length === CONTENT_INDEX_CHECKPOINTS) {
        // Coarsen, rather than dropping verification for unusually complex bodies.
        // Each saved offset still ends exactly a group of `stride` canonical parts.
        ends = ends.filter((_, index) => index % 2 === 1)
        stride *= 2
      }
    }
    sinceYield += bytes.length
    if (sinceYield >= 65_536) {
      await yieldToCaller()
      signal?.throwIfAborted()
      sinceYield = 0
    }
  }
  signal?.throwIfAborted()
  return { bytes: Buffer.concat(chunks, total), contentHash: hash.digest('hex'), reusable, stride, ends }
}

/** Read only the intersecting checkpoint groups of a freshly authorized, verified immutable object. */
async function canonicalWindow(value: unknown, index: ContentIndex, start: number, end: number, signal?: AbortSignal): Promise<Buffer> {
  const { stride, ends } = index
  const window = Buffer.alloc(end - start)
  if (start === end) return window
  let group = 0
  while (group < ends.length && ends[group]! <= start) group++
  const skip = group * stride
  let ordinal = 0, at = ends[group - 1] ?? 0, copied = 0
  for (const part of canonicalParts(value, signal)) {
    if (++ordinal % CONTENT_INDEX_CHECKPOINTS === 0) await yieldToCaller()
    signal?.throwIfAborted()
    if (ordinal <= skip) continue
    const bytes = Buffer.from(encodePart(part), 'utf8')
    const from = Math.max(0, start - at), to = Math.min(bytes.length, end - at)
    if (from < to) copied += bytes.copy(window, copied, from, to)
    at += bytes.length
    if (at >= end) break
  }
  if (copied !== window.length) throw new ModelOutputError('invalid-content', 'Verified content range is unavailable')
  return window
}

export function sourceKey(domain: string, recordId: string): string {
  return createHash('sha256').update(canonicalJson([domain, recordId])).digest('hex')
}

const SOURCE_DOMAINS: readonly string[] = ['records', 'windows', 'assignment', 'worktree-binding', 'observation', 'policy', 'resource', 'audit', 'history']
const TOKEN_LIMIT = 4096
const REPRESENTATION_VERSION = 2
function digest(value: unknown): string { return createHash('sha256').update(canonicalJson(value)).digest('hex') }
type ModelSourceIdentity = Pick<ModelSource, 'domain' | 'key' | 'sourceVersion'>
function validSource(source: ModelSourceIdentity): void {
  if (!SOURCE_DOMAINS.includes(source.domain) || typeof source.key !== 'string' || !source.key || Buffer.byteLength(source.key) > 1024
    || (typeof source.sourceVersion !== 'string' && typeof source.sourceVersion !== 'number')
    || (typeof source.sourceVersion === 'number' && !Number.isFinite(source.sourceVersion))
    || (typeof source.sourceVersion === 'string' && Buffer.byteLength(source.sourceVersion) > 1024)) {
    throw new ModelOutputError('invalid-source', 'Selected source requires an allowed domain and bounded identity/version')
  }
}
interface ContentSelector { domain: ModelSourceDomain; key: string; version: string; hash: string }
const CONTENT_CACHE_BYTES = 4 * 1024 * 1024
const CONTENT_CACHE_ENTRIES = 8
type EncodedBody = { readonly bytes: Buffer } | { readonly totalBytes: number; readonly index: ContentIndex }
interface VerifiedContent { readonly source: WeakRef<object>; readonly body: EncodedBody; readonly contentHash: string }

/** One instance per plugin mount, shared by every model tool and record.detail.
 * Bounded encoded bodies or byte indexes are useful only after fresh resolution of the exact
 * previously verified immutable source object. No source object is retained or authorized by this cache. */
export function createModelOutput(options: { secret?: Uint8Array; mountEpoch?: string; representationVersion?: number } = {}) {
  const secret = options.secret === undefined ? randomBytes(32) : Buffer.from(options.secret)
  if (secret.length !== 32) throw new ModelOutputError('invalid-configuration', 'Model output secret must contain 32 bytes')
  const mount = digest(options.mountEpoch ?? randomBytes(32).toString('hex'))
  const representation = options.representationVersion ?? REPRESENTATION_VERSION
  if (!Number.isSafeInteger(representation) || representation < 1) throw new ModelOutputError('invalid-configuration', 'Representation version must be a positive integer')
  const verified = new Map<string, VerifiedContent>()
  let verifiedBytes = 0
  function forget(key: string) {
    const prior = verified.get(key)
    if (prior === undefined) return
    if ('bytes' in prior.body) verifiedBytes -= prior.body.bytes.length
    verified.delete(key)
  }
  function remember(key: string, entry: VerifiedContent) {
    forget(key)
    verified.set(key, entry)
    if ('bytes' in entry.body) verifiedBytes += entry.body.bytes.length
    while (verified.size > CONTENT_CACHE_ENTRIES || verifiedBytes > CONTENT_CACHE_BYTES) forget(verified.keys().next().value!)
  }
  function selectorPayload(type: 'content' | 'page', binding: ModelBinding, fields: object): string {
    return canonicalJson({ schema: 2, representation, mount, binding: digest(binding), type, ...fields })
  }
  function seal(type: 'content' | 'page', binding: ModelBinding, fields: object): string {
    const payload = selectorPayload(type, binding, fields)
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', secret, iv)
    cipher.setAAD(Buffer.from('mattpocock-model-output-v2'))
    const encrypted = Buffer.concat([cipher.update(payload, 'utf8'), cipher.final()])
    const token = 'm2.' + Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64url')
    if (Buffer.byteLength(token) > TOKEN_LIMIT) throw new ModelOutputError('invalid-selector', 'Selected locator identity exceeds its bounded representation')
    return token
  }
  function open(type: 'content' | 'page', binding: ModelBinding, token: string): Record<string, unknown> {
    const invalid = () => new ModelOutputError(type === 'content' ? 'invalid-locator' : 'invalid-cursor', 'Selector is invalid for this caller, mount or representation')
    if (typeof token !== 'string' || token.length > TOKEN_LIMIT || !/^m2\.[A-Za-z0-9_-]+$/.test(token)) throw invalid()
    let value: Record<string, unknown>
    try {
      const encoded = token.slice(3)
      const bytes = Buffer.from(encoded, 'base64url')
      if (bytes.length < 29 || bytes.toString('base64url') !== encoded) throw invalid()
      const decipher = createDecipheriv('aes-256-gcm', secret, bytes.subarray(0, 12))
      decipher.setAAD(Buffer.from('mattpocock-model-output-v2'))
      decipher.setAuthTag(bytes.subarray(12, 28))
      value = JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8')) as Record<string, unknown>
    } catch { throw invalid() }
    if (!value || typeof value !== 'object' || Array.isArray(value) || value.schema !== 2 || value.representation !== representation
      || value.mount !== mount || value.type !== type) throw invalid()
    if (value.binding !== digest(binding)) {
      if (type === 'page') throw new ModelOutputError('revision-conflict', 'Current caller or scope changed; reopen its current view', 'current-view-changed')
      throw invalid()
    }
    return value
  }
  function contentSelector(binding: ModelBinding, token: string): ContentSelector {
    const value = open('content', binding, token)
    if (Object.keys(value).sort().join(',') !== 'binding,domain,hash,key,mount,representation,schema,type,version'
      || typeof value.domain !== 'string' || !SOURCE_DOMAINS.includes(value.domain) || typeof value.key !== 'string'
      || typeof value.version !== 'string' || !/^[a-f0-9]{64}$/.test(value.version)
      || typeof value.hash !== 'string' || !/^[a-f0-9]{64}$/.test(value.hash)) throw new ModelOutputError('invalid-locator', 'Content selector has an invalid schema')
    return value as unknown as ContentSelector
  }
  function preparePageCursor(binding: ModelBinding, query: unknown, cursor: string) {
    const value = open('page', binding, cursor)
    const { lastKey, version } = value
    if (Object.keys(value).sort().join(',') !== 'binding,lastKey,mount,query,representation,schema,type,version'
      || value.query !== digest(query) || typeof lastKey !== 'string' || Buffer.byteLength(lastKey) > 1024
      || typeof version !== 'string' || !/^[a-f0-9]{64}$/.test(version)) throw new ModelOutputError('invalid-cursor', 'Cursor does not select this query')
    // Authenticated syntax and query match do not prove that the source cut is still current.
    return (freshBinding: ModelBinding, sourceVersion: unknown): string => {
      if (value.binding !== digest(freshBinding) || version !== digest(sourceVersion))
        throw new ModelOutputError('revision-conflict', 'Current view changed; reopen its first page', 'current-view-changed')
      return lastKey
    }
  }
  return {
    pageCursor(binding: ModelBinding, query: unknown, sourceVersion: unknown, lastKey: string): string {
      if (typeof lastKey !== 'string' || Buffer.byteLength(lastKey) > 1024) throw new ModelOutputError('invalid-selector', 'Cursor sort key requires a bounded stable representation')
      return seal('page', binding, { query: digest(query), version: digest(sourceVersion), lastKey })
    },
    preparePageCursor,
    readPageCursor(binding: ModelBinding, query: unknown, sourceVersion: unknown, cursor: string): string {
      return preparePageCursor(binding, query, cursor)(binding, sourceVersion)
    },
    locator(binding: ModelBinding, source: ModelSource): string {
      validSource(source)
      const hash = createHash('sha256')
      for (const part of canonicalParts(source.value)) hash.update(encodePart(part))
      return seal('content', binding, { domain: source.domain, key: source.key, version: digest(source.sourceVersion), hash: hash.digest('hex') })
    },
    /** Size the exact wire token with no body access. Every digest is 64 ASCII bytes,
     * GCM preserves payload length and adds a 12-byte IV and 16-byte tag. */
    locatorPlaceholder(binding: ModelBinding, source: ModelSourceIdentity): string {
      validSource(source)
      const payload = selectorPayload('content', binding, { domain: source.domain, key: source.key, version: digest(source.sourceVersion), hash: '0'.repeat(64) })
      const size = 3 + Math.ceil((Buffer.byteLength(payload) + 28) * 4 / 3)
      if (size > TOKEN_LIMIT) throw new ModelOutputError('invalid-selector', 'Selected locator identity exceeds its bounded representation')
      return 'x'.repeat(size)
    },
    async readContent(binding: ModelBinding, request: { locator: string; offset?: number }, resolve: AuthorizedSourceResolver, signal?: AbortSignal) {
      signal?.throwIfAborted()
      const selector = contentSelector(binding, request.locator)
      const cacheKey = canonicalJson([digest(binding), selector.domain, selector.key, selector.version, selector.hash])
      const source = await resolve({ domain: selector.domain, key: selector.key }, signal)
      signal?.throwIfAborted()
      if (source === null) {
        forget(cacheKey)
        throw new ModelOutputError('unavailable', 'Selected source is unavailable in current authorized coverage')
      }
      validSource(source)
      if (source.domain !== selector.domain || source.key !== selector.key || digest(source.sourceVersion) !== selector.version) {
        forget(cacheKey)
        throw new ModelOutputError('revision-conflict', 'Selected content changed; reopen its current view before reading', 'content-version-changed')
      }
      const value = source.value
      let body: EncodedBody, contentHash: string
      const prior = verified.get(cacheKey)
      if (prior !== undefined && value !== null && typeof value === 'object' && prior.source.deref() === value) {
        // Same object, not just the same id, version, or a caller-supplied hash.
        verified.delete(cacheKey)
        verified.set(cacheKey, prior)
        body = prior.body
        contentHash = prior.contentHash
      } else {
        forget(cacheKey)
        const fresh = await selectedContent(value, signal)
        if (fresh.contentHash !== selector.hash) throw new ModelOutputError('revision-conflict', 'Selected content changed; reopen its current view before reading', 'content-version-changed')
        body = { bytes: fresh.bytes }
        contentHash = fresh.contentHash
        if (fresh.reusable && value !== null && typeof value === 'object') {
          const retained = fresh.bytes.length <= CONTENT_CACHE_BYTES ? body : { totalBytes: fresh.bytes.length, index: { stride: fresh.stride, ends: Float64Array.from(fresh.ends) } }
          remember(cacheKey, { source: new WeakRef(value), body: retained, contentHash })
        }
      }
      const totalBytes = 'bytes' in body ? body.bytes.length : body.totalBytes
      const offset = request.offset ?? 0
      const invalidOffset = () => new ModelOutputError('invalid-offset', 'Content offset must be a UTF-8 code-point byte position within the selected content')
      if (!Number.isSafeInteger(offset) || offset < 0 || offset > totalBytes) throw invalidOffset()
      // One look-ahead byte is enough to test the raw-budget upper bound for a UTF-8 boundary.
      const windowEnd = Math.min(totalBytes, offset + MODEL_READ_LIMIT + 1)
      const bytes = 'bytes' in body ? body.bytes.subarray(offset, windowEnd) : await canonicalWindow(value, body.index, offset, windowEnd, signal)
      signal?.throwIfAborted()
      if (offset < totalBytes && (bytes[0]! & 0xc0) === 0x80) throw invalidOffset()
      const { detailTool = 'mattpocock_record', ...identity } = binding
      const action = detailTool === 'mattpocock_record' || detailTool === 'mattpocock_decision' ? 'detail' : 'content'
      const envelope = (end: number) => ({ ...identity, schemaVersion: 2 as const, representationVersion: representation, kind: 'content' as const, contentType: 'application/json' as const, encoding: 'utf-8' as const, next: end === totalBytes ? null : { tool: detailTool, request: { action, locator: request.locator, offset: end } }, locator: request.locator, sourceVersion: source.sourceVersion, contentHash, totalBytes, offset, nextOffset: end, done: end === totalBytes, data: bytes.toString('utf8', 0, end - offset), ...(source.coverage === undefined ? {} : { coverage: source.coverage }) })
      // Upper bound by raw bytes first, then account for all JSON string escaping and metadata.
      let low = offset
      let high = Math.min(totalBytes, offset + MODEL_READ_LIMIT)
      let result = envelope(offset)
      if (jsonBytes(result) > MODEL_READ_LIMIT) throw new ModelOutputError('output-budget-exceeded', 'Selected content metadata requires a bounded domain projection')
      while (low <= high) {
        signal?.throwIfAborted()
        const mid = Math.floor((low + high) / 2)
        let end = mid
        while (end > offset && end < totalBytes && (bytes[end - offset]! & 0xc0) === 0x80) end--
        const candidate = envelope(end)
        if (jsonBytes(candidate) <= MODEL_READ_LIMIT) {
          result = candidate
          low = mid + 1
        } else high = mid - 1
      }
      if (offset < totalBytes && result.nextOffset <= offset) throw new ModelOutputError('output-budget-exceeded', 'Content metadata leaves no room for one UTF-8 code point')
      return result
    },
  }
}

export function jsonBytes(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value), 'utf8')
}

/** A final check, never an arbitrary-object truncator or full-result fallback. */
export function modelEnvelope<I extends object, P extends object>(kind: ModelKind, identity: I, payload: P, budget = kind === 'receipt' || kind === 'error' ? MODEL_RECEIPT_LIMIT : MODEL_READ_LIMIT) {
  const maximum = kind === 'receipt' || kind === 'error' ? MODEL_RECEIPT_LIMIT : MODEL_READ_LIMIT
  if (!Number.isSafeInteger(budget) || budget < 1 || budget > maximum) throw new ModelOutputError('invalid-budget', 'Output budget cannot exceed its fixed model-facing maximum')
  const value = { ...identity, ...payload, schemaVersion: 2 as const, representationVersion: REPRESENTATION_VERSION, kind }
  if (jsonBytes(value) > budget) throw new ModelOutputError('output-budget-exceeded', 'Projected model output exceeds its JSON byte budget')
  return value
}
