import { createHash } from 'node:crypto'
import { archiveProjection, autoArchive, validateArchive, type ArchiveState } from './delivery-archive.js'
import { mailResponsibilities, type MailLink } from './delivery-responsibility.js'
import { createModelOutput, jsonBytes, MODEL_READ_LIMIT, MODEL_RECEIPT_LIMIT } from './model-output.js'
import { digest, groupRef, natural, senderKey, project, record, resolve, scope, type Original, type InboxSource, type InboxPhases } from './delivery-inbox-source.js'
export { InboxCache, type InboxSource, carryInbox } from './delivery-inbox-source.js'

type Chunk = { text: string; offset: number; totalBytes: number; digest: string; complete: boolean }
interface Key { itemId: string; version: string }
interface Basis { returnRef?: string; basisRef?: string }
type State = 'pending' | 'current' | 'done'
interface Entry extends Key, Basis { stateRevision: number; state: State }
interface Change extends Key, Basis { expectedStateRevision: number; to: State }
export interface InboxState { entries: Entry[]; focus?: string; archive?: ArchiveState }
export interface InboxItem extends Original, Entry {
  archived?: true
  focused?: true
  responsibilities?: MailLink[]
  previousBySender?: { basis: 'same-sender'; seq: number; arrivalIndex?: number; messageId: string }
  blocks?: unknown[]
  retry?: { action: 'list'; versions: Key[] }
  chunk?: Chunk
  metadataDigest?: string
  metadataChunk?: Chunk
}
export interface InboxList {
  schemaVersion: 2; representationVersion: 2; kind: 'page'; action: 'list'
  items: InboxItem[]
  total: number
  next: string | null
  complete: boolean
  coverage: { startSeq: number; end: number; gap: boolean; newer: boolean; from: number; through: number; phases: InboxPhases }
}
export interface InboxUpdate {
  schemaVersion: 2; representationVersion: 2; kind: 'receipt'; action: 'update'
  operationId: string
  results: (Key & { stateRevision: number; status: 'applied' | 'conflict' | 'unchanged' })[]
  refresh?: InboxList
  refreshFailed?: true
}

export function emptyInbox(): InboxState { return { entries: [] } }

export const token = (x: unknown): x is string => typeof x === 'string' && /^[A-Za-z0-9_-]{43}$/.test(x)
const stateName = (x: unknown): x is State => x === 'pending' || x === 'current' || x === 'done'
export const textRef = (x: unknown): x is string => typeof x === 'string' && !!x && x.length <= 256 && x.trim() === x && !x.includes('\0')
export const only = (v: object, ...keys: string[]) => Object.keys(v).every(k => keys.includes(k))
const exactKey = ({ itemId, version }: Key) => itemId + '.' + version
const refs = (v: Record<string, unknown>) => (!('returnRef' in v) || textRef(v.returnRef)) && (!('basisRef' in v) || textRef(v.basisRef))

export function validateInbox(value: unknown): value is InboxState {
  if (!record(value) || !only(value, 'entries', 'focus', 'archive') || !Array.isArray(value.entries)
    || 'focus' in value && !token(value.focus) || 'archive' in value && !validateArchive(value.archive)) return false
  const seen = new Set<string>()
  for (const item of value.entries) {
    if (!record(item) || !only(item, 'itemId', 'version', 'state', 'stateRevision', 'returnRef', 'basisRef')
      || !token(item.itemId) || !token(item.version) || !stateName(item.state)
      || !natural(item.stateRevision) || item.stateRevision === 0 || !refs(item)) return false
    const key = exactKey({ itemId: item.itemId, version: item.version })
    if (seen.has(key)) return false
    seen.add(key)
  }
  return true
}

function validKeys(value: unknown, changing: boolean): value is Key[] {
  if (!Array.isArray(value) || !value.length) return false
  const seen = new Set<string>()
  for (const v of value) {
    if (!record(v) || !token(v.itemId) || !token(v.version) || seen.has(v.itemId)) return false
    if (changing ? !only(v, 'itemId', 'version', 'expectedStateRevision', 'to', 'basisRef', 'returnRef')
      || !natural(v.expectedStateRevision) || !stateName(v.to) || !refs(v) : !only(v, 'itemId', 'version')) return false
    seen.add(v.itemId)
  }
  return true
}

export async function view(state: InboxState, source: InboxSource, end = source.end) {
  const { rows, gap, newer, phases } = await project(source, end)
  const saved = new Map(state.entries.map(e => [exactKey(e), e]))
  const projectArchive = archiveProjection(state)
  const links = source.responsibility && mailResponsibilities(source.responsibility)
  // Derive the predecessor before current-first pagination. Neither native source
  // carries an activation id or a causal reference to a particular earlier message.
  const previous = new Map<string, Original>()
  const items = rows.sort((a, b) => (a.arrivalSeq ?? a.seq) - (b.arrivalSeq ?? b.seq) || (a.arrivalIndex ?? 0) - (b.arrivalIndex ?? 0)).map((row): InboxItem => {
    const key = exactKey(row)
    const entry = saved.get(key)
    saved.delete(key)
    const responsibilities = links?.(row)
    const item: InboxItem = { ...row, ...(entry ?? { state: 'pending', stateRevision: 0 }), ...(responsibilities && { responsibilities }) }
    projectArchive(item)
    if (row.senderCreatedAt !== undefined && !row.unavailable) {
      const prior = previous.get(row.sender)
      if (prior?.senderCreatedAt === row.senderCreatedAt)
        item.previousBySender = { basis: 'same-sender', seq: prior.arrivalSeq ?? prior.seq,
          ...(prior.arrivalIndex && { arrivalIndex: prior.arrivalIndex }), messageId: prior.messageId }
      previous.set(row.sender, row)
    }
    return item
  })
  return { items, newer, phases, gap: !!source.gap || gap || saved.size > 0, missingCurrent: [...saved.values()].some(e => e.state === 'current') }
}

async function body(source: InboxSource, item: InboxItem): Promise<InboxItem> {
  const found = await resolve(source, item)
  if (found.unavailable) return { ...item, ...found, retry: { action: 'list', versions: [{ itemId: item.itemId, version: item.version }] } }
  return { ...item, ...found }
}

export async function currentInbox(state: InboxState, source: InboxSource): Promise<InboxItem[]> {
  if (!state.focus && !state.entries.some(entry => entry.state === 'current')) return []
  const { items, gap, missingCurrent } = await view(state, source)
  if (missingCurrent || state.focus && gap) throw new Error('source-unavailable')
  const selected = []
  for (const item of items) {
    if (item.archived) continue
    if (item.state === 'current') selected.push(await body(source, item))
    else if (item.state === 'pending' && state.focus && senderKey(item) === state.focus)
      selected.push(await body(source, { ...item, focused: true }))
  }
  return selected
}

// A cursor is not a grant. Its authenticated key freezes the log cut, exact ordered selection,
// and the next UTF-8 coordinate. Revalidate the live scope and disposition on every read.
const cursors = createModelOutput()
export function pagination(state: InboxState, source: InboxSource, query: unknown, cursor: unknown) {
  const binding = { instanceId: source.identity, workspaceId: source.identity, callerSessionId: source.identity,
    principal: source.stamp, scopeFingerprint: scope(source) }
  let revision: string | undefined
  let end = source.end, from = 0, offset = 0, metadata = false, expected: string | undefined
  if (cursor !== undefined) {
    try {
      if (typeof cursor !== 'string') throw new Error()
      ;[end, from, offset, expected, metadata] = JSON.parse(cursors.readPageCursor(binding, query, revision ??= digest(state), cursor))
      if (end > source.end || !natural(end) || !natural(from) || !natural(offset) || typeof metadata !== 'boolean' || !token(expected)) throw new Error()
    } catch { throw new Error('invalid-cursor') }
  }
  return { end, from, offset, expected, metadata, fragment: metadata || offset > 0,
    next: (cut: string, i: number, pos: number, supplement = false) =>
      cursors.pageCursor(binding, query, revision ??= digest(state), JSON.stringify([end, i, pos, cut, supplement])) }
}

export async function listInbox(state: InboxState, source: InboxSource, request: unknown): Promise<InboxList> {
  if (!record(request)) throw new Error('invalid-request')
  const grouped = request.action === 'group'
  if (grouped) {
    if (!only(request, 'action', 'groupId', 'includeHistory', 'cursor') || !token(request.groupId)
      || ('includeHistory' in request && typeof request.includeHistory !== 'boolean')) throw new Error('invalid-request')
  } else if (request.action !== 'list' || !only(request, 'action', 'versions', 'excludeVersions', 'cursor')
    || ('excludeVersions' in request && ('versions' in request || !validKeys(request.excludeVersions, false)))
    || ('versions' in request && !validKeys(request.versions, false))) throw new Error('invalid-request')
  const versions = request.versions as Key[] | undefined
  const excludeVersions = request.excludeVersions as Key[] | undefined
  const query = grouped ? { groupId: request.groupId, includeHistory: !!request.includeHistory }
    : excludeVersions ? { excludeVersions } : versions ?? null
  const page = pagination(state, source, query, request.cursor)
  const { end, from } = page
  const { items, gap, newer, phases } = await view(state, source, end)
  const chosen = versions && new Set(versions.map(exactKey))
  // Apply exclusions only to authorized open originals, after deriving predecessors.
  const excluded = excludeVersions && new Set(excludeVersions.map(exactKey))
  const candidates = grouped ? items.filter(i => groupRef(source, i) === request.groupId) : items
  if (grouped && !candidates.length) throw new Error('invalid-reference')
  const selected = grouped && request.includeHistory ? candidates : candidates.filter(i =>
    chosen ? chosen.has(exactKey(i)) : !i.archived && i.state !== 'done' && !excluded?.has(exactKey(i)))
  if (chosen && chosen.size !== selected.length) throw new Error('invalid-reference')
  if (!grouped) selected.sort((a, b) => Number(b.state === 'current') - Number(a.state === 'current'))
  const total = selected.length
  let snapshot: string | undefined
  const cut = () => snapshot ??= digest([gap, phases, selected])
  if (page.expected && ((!page.fragment && cut() !== page.expected) || from >= total)) throw new Error('invalid-cursor')
  const pack = (rows: InboxItem[], next: string | null): InboxList => ({
    schemaVersion: 2, representationVersion: 2, kind: 'page', action: 'list', items: rows, total, next, complete: !next,
    coverage: { startSeq: source.startSeq, end, gap: gap || rows.some(i => i.unavailable), newer, phases,
      from, through: from + rows.length } })
  const fits = (v: InboxList) => jsonBytes(source.envelope ? source.envelope(v) : v) <= MODEL_READ_LIMIT
  const rows: InboxItem[] = []
  let large: InboxItem | undefined
  // Sum a lower bound once per item. Serialize the exact final envelope without a
  // hypothetical cursor first: the cursor can itself push an otherwise exact fit over.
  let rawBytes = 2
  for (let i = from; i < total; i++) {
    const item = await body(source, selected[i]!)
    if (i === from) large = item
    if (page.fragment) break
    rawBytes += jsonBytes(item) + (rows.length ? 1 : 0)
    if (rawBytes > MODEL_READ_LIMIT) break
    rows.push(item)
  }
  if (from + rows.length === total) {
    const all = pack(rows, null)
    if (fits(all)) return all
    rows.pop()
  }
  while (rows.length) {
    const result = pack(rows, page.next(cut(), from + rows.length, 0))
    if (fits(result)) return result
    rows.pop()
  }
  if (!large) throw new Error('output-budget-exceeded')
  // Once a single item overflows, keep the native body on the normal blocks/chunk
  // path. Never repeat unbounded optional fields on each body fragment.
  const { blocks, ...inline } = large
  const { summary, responsibilities, ...base } = inline
  const extra = summary !== undefined || responsibilities ? stream({ summary, responsibilities }) : undefined
  // Keep small fields inline when even the digest pointer would cost as much.
  const metadata = extra && extra.bytes.length > jsonBytes({ metadataDigest: extra.hash }) ? extra : undefined
  const content = blocks && stream(blocks)
  const chunkCut = digest([cut(), content?.hash ?? large.unavailable, metadata?.hash ?? null])
  if (page.fragment && chunkCut !== page.expected) throw new Error('invalid-cursor')
  const after = () => from + 1 === total ? null : page.next(cut(), from + 1, 0)
  if (page.metadata) {
    if (!metadata) throw new Error('invalid-cursor')
    return fitChunk(metadata, page.offset, fits, (metadataChunk, pos) => pack([{ ...base, metadataChunk }],
      metadataChunk.complete ? after() : page.next(chunkCut, from, pos, true)))
  }
  const header = metadata ? { ...base, metadataDigest: metadata.hash } : inline
  const afterBody = () => metadata ? page.next(chunkCut, from, 0, true) : after()
  if (metadata && !page.offset) {
    const whole = pack([blocks ? { ...header, blocks } : header], afterBody())
    if (fits(whole)) return whole
  }
  if (!content) throw new Error(page.offset ? 'invalid-cursor' : 'output-budget-exceeded')
  return fitChunk(content, page.offset, fits, (chunk, pos) => pack([{ ...header, chunk }],
    chunk.complete ? afterBody() : page.next(chunkCut, from, pos)))
}

function stream(value: unknown) {
  const bytes = Buffer.from(JSON.stringify(value))
  return { bytes, hash: createHash('sha256').update(bytes).digest('hex') }
}

// The final piece may fit even when a shorter piece plus its cursor does not.
function fitChunk({ bytes, hash }: ReturnType<typeof stream>, offset: number, fits: (v: InboxList) => boolean,
  pack: (chunk: Chunk, pos: number) => InboxList) {
  if (offset >= bytes.length) throw new Error('invalid-cursor')
  const piece = (pos: number) => pack({ text: bytes.toString('utf8', offset, pos), offset, totalBytes: bytes.length,
    digest: hash, complete: pos === bytes.length }, pos)
  if (bytes.length - offset <= MODEL_READ_LIMIT) {
    const last = piece(bytes.length)
    if (fits(last)) return last
  }
  let low = offset + 1, high = Math.min(bytes.length - 1, offset + MODEL_READ_LIMIT)
  let best: InboxList | undefined
  while (low <= high) {
    const mid = Math.floor((low + high) / 2)
    let pos = mid
    while (pos > offset && (bytes[pos]! & 0xc0) === 0x80) pos--
    const candidate = piece(pos)
    if (fits(candidate)) {
      if (pos > offset) best = candidate
      low = mid + 1
    } else high = pos - 1
  }
  if (!best) throw new Error('output-budget-exceeded')
  return best
}

/** The caller owns operation replay and the single CAS. Only modify its private draft. */
export async function updateInbox(state: InboxState, source: InboxSource, request: unknown): Promise<InboxUpdate> {
  if (!record(request) || request.action !== 'update' || !textRef(request.operationId)
    || !only(request, 'action', 'operationId', 'changes', 'refresh') || !validKeys(request.changes, true)
    || ('refresh' in request && typeof request.refresh !== 'boolean')) throw new Error('invalid-request')
  const changes = request.changes as Change[]
  const { items, gap, newer } = await view(state, source)
  const byId = new Map(items.map(i => [i.itemId, i]))
  const next = new Map(state.entries.map(e => [exactKey(e), e]))
  const results: InboxUpdate['results'] = []
  for (const { itemId, version, to, expectedStateRevision, returnRef, basisRef } of changes) {
    const item = byId.get(itemId)
    if (!item) throw new Error('invalid-reference')
    const { stateRevision } = item
    const same = item.state === to && item.returnRef === returnRef && item.basisRef === basisRef
    if (item.archived || version !== item.version || stateRevision !== expectedStateRevision || !same && (item.state === 'done' || stateRevision === Number.MAX_SAFE_INTEGER)
      || !(await resolve(source, item)).blocks) {
      results.push({ itemId, version, stateRevision, status: 'conflict' })
    } else if (same) {
      results.push({ itemId, version, stateRevision, status: 'unchanged' })
    } else {
      next.set(exactKey(item), { itemId, version, state: to, stateRevision: stateRevision + 1,
        ...(returnRef && { returnRef }), ...(basisRef && { basisRef }) })
      results.push({ itemId, version, stateRevision: stateRevision + 1, status: 'applied' })
    }
  }
  const receipt: InboxUpdate = { schemaVersion: 2, representationVersion: 2, kind: 'receipt', action: 'update', operationId: request.operationId, results }
  if (jsonBytes(source.envelope ? source.envelope(receipt) : receipt) > MODEL_RECEIPT_LIMIT) throw new Error('output-budget-exceeded')
  state.entries = [...next.values()]
  await autoArchive(state, source, items, receipt, gap || newer)
  return receipt
}

/** Called after CAS; this fresh read is never part of a stored receipt or retry. */
export async function refreshInbox<T extends InboxUpdate>(state: InboxState, source: InboxSource, receipt: T): Promise<T & InboxUpdate> {
  try {
    const envelope = (refresh: unknown) => ({ ...receipt, refresh })
    const refresh = await listInbox(state, { ...source, envelope }, { action: 'list' })
    return { ...receipt, refresh }
  } catch {
    return { ...receipt, refreshFailed: true }
  }
}
