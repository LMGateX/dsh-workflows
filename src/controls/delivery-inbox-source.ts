import type { ComputePool } from '../compute/pool.js'
import { createHash } from 'node:crypto'
import { setImmediate } from 'node:timers/promises'
import { isDeepStrictEqual } from 'node:util'
import { indexBatch, type IndexBatch } from './delivery-index-batch.js'
import { canonicalJson } from './model-output.js'
import type { InboxResponsibility } from './delivery-responsibility.js'

export const partialReviewLimit = 64

/** Host snapshots authority and an exclusive log bound before entering this module. */
export interface InboxSource {
  identity: string
  stamp: string
  archiveAuthority?: string
  archiveScope?: string
  end: number
  inheritedEventCount: number
  startSeq: number
  closed?: boolean
  members: ReadonlySet<string>
  memberCreations?: ReadonlyMap<string, number>
  memberModes?: ReadonlyMap<string, 'continuable' | 'external'>
  memberNames?: ReadonlyMap<string, string>
  replyAgents?: ReadonlyMap<string, string>
  /** Present only on a separately facts-authorized read. Never retained in Index. */
  responsibility?: InboxResponsibility
  readEvents(from: number, end: number): readonly unknown[] | Promise<readonly unknown[]>
  intervals?: readonly { from: number; end: number }[]
  takeover?: readonly { from: number; end: number | null }[]
  legacy?: readonly { from: number; end: number | null }[]
  carryRefs?: readonly string[]
  valid?: () => boolean
  verifyPrepared?: () => Promise<boolean>
  signal?: AbortSignal
  compute?: ComputePool
  cache?: InboxCache
  gap?: boolean
  catalogKey?: string
  onResolved?: (source: InboxSource, row: Original) => void
  envelope?: (value: unknown) => unknown
}

export interface Original {
  itemId: string
  version: string
  sender: string
  senderSessionId: string
  senderCreatedAt?: number
  agentName?: string
  continuable?: boolean
  replyTo?: { agent: string }
  form: 'relay' | 'notice'
  stopReason?: string
  summary?: string
  seq: number
  kind: 'agent-message' | 'subagent-settled'
  messageId: string
  delivery?: 'notice' | 'uncertain'
  arrivalSeq?: number
  arrivalIndex?: number
  enqueuedAt?: number
  receivedAt?: number
  unavailable?: string
}

export function digest(value: unknown) {
  return createHash('sha256').update(canonicalJson(value)).digest('base64url')
}

/** Never merge missing creation identities on a name or session id alone. */
export function senderKey(item: Original) {
  return natural(item.senderCreatedAt)
    ? digest(['sender', item.senderSessionId, item.senderCreatedAt])
    : digest(['original', item.itemId, item.version])
}

export function groupRef(source: InboxSource, item: Original) {
  return digest([source.identity, source.stamp, senderKey(item)])
}

export function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

export function natural(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function senderOf(message: unknown) {
  if (!record(message) || message.role !== 'user' || typeof message.id !== 'string' || !message.id || !record(message.source)) return
  const { kind, form, senderSessionId: sender } = message.source
  if (typeof sender !== 'string' || !sender) return
  if (kind === 'agent-message' && form === 'relay' || kind === 'subagent-settled' && form === 'notice')
    return { sender, senderSessionId: sender, kind, form, messageId: message.id } as const
}

type OriginalSource = Pick<InboxSource, 'identity' | 'memberCreations' | 'memberModes' | 'memberNames' | 'replyAgents'>
function original(source: OriginalSource, seq: number, message: Record<string, unknown>) {
  const who = senderOf(message)
  if (!who) return
  const itemId = digest([source.identity, who.messageId])
  const fingerprint = digest([source.memberCreations?.get(who.sender), source.memberModes?.get(who.sender),
    message.source, message.content ?? null])
  const version = digest([itemId, seq, fingerprint])
  // Directory facts can change without creating a new version of the mail.
  const row: Original = { ...who, itemId, version, seq }
  const createdAt = source.memberCreations?.get(who.sender), mode = source.memberModes?.get(who.sender)
  const name = source.memberNames?.get(who.sender), agent = source.replyAgents?.get(who.sender)
  if (natural(createdAt)) row.senderCreatedAt = createdAt
  if (name) row.agentName = name
  if (mode) row.continuable = mode === 'continuable'
  if (row.continuable && natural(createdAt) && agent) row.replyTo = { agent }
  if (who.kind === 'subagent-settled' && record(message.source)) {
    const { stopReason, summary } = message.source
    if (typeof stopReason === 'string') row.stopReason = stopReason
    if (typeof summary === 'string') row.summary = summary
  }
  return row
}

/** In-flight distinct IDs at the cut; the other counters count observed transitions, not letters. */
export interface InboxPhases {
  uncommitted: number
  entered: number
  returned: number
  canceled: number
  duplicates: number
}

interface Index {
  bound: string
  end: number
  direct: Map<string, unknown>
  rows: Map<string, Original>
  queues: Record<'next-step' | 'next-turn', (string | null)[]>
  claims: Set<string>
  interrupted: Set<string>
  inFlight: Set<string>
  transitions: Omit<InboxPhases, 'uncommitted'>
  // Keep coordinates, never a second copy of private blocks. The first insertion
  // fixes the route even after an in-place edit, rejection or interrupted claim.
  routes: Map<string, { seq: number; slot: number; sender: string; time: number | undefined }>
  staged: Map<string, Original>
  entered: Set<string>
  review: Map<string, number>
  missing: Set<string>
  carry: Map<string, string>
  excluded: Set<string>
  // Too many ambiguous identities disable only the coordinate optimization.
  replayed: Set<string>
  unverifiedSender: boolean
  invalidQueue: boolean
  gap: boolean
}

/** Reuse only for a single live, append-only Session. Never cache original bodies. */
export class InboxCache {}
const indexes = new WeakMap<InboxCache, Index>()
const projections = new WeakMap<InboxSource, Index>()

const replayLimit = 256
function replay(index: Index, id: string) {
  if (index.replayed.size <= replayLimit) index.replayed.add(id)
}

function covered(source: InboxSource, seq: number) {
  return (!source.closed && seq >= source.startSeq) || !!source.intervals?.some(range => range.from <= seq && seq < range.end)
}

// Session grants admit native commits; workspace grants follow the first enqueue.
function admits(index: Index, source: InboxSource, id: string, seq: number) {
  if (!source.legacy) return covered(source, seq) || index.staged.has(id)
  if (source.legacy.some(r => seq >= r.from && (r.end === null || seq < r.end))) return true
  const first = index.routes.get(id)
  return first && source.takeover?.some(r => first.seq >= r.from && (r.end === null || first.seq < r.end))
}

function eligible(index: Index, source: InboxSource, message: unknown) {
  const who = senderOf(message)
  if (!who || !source.members.has(who.sender)) return
  const mode = index.direct.get(who.sender)
  if (mode === 'continuable' || mode === 'external' && who.kind === 'subagent-settled') return who
}

function takeoverAt(source: InboxSource, seq: number) {
  return source.takeover?.some(r => r.from <= seq && (r.end === null || seq < r.end))
}

// Replay splice coordinates, not the proposal payload. Keep positions even for unrelated inputs.
function splice(index: Index, source: InboxSource, data: Record<string, unknown>, open: boolean, seq: number, time: unknown) {
  const { target, inserted, start, removedCount = 0 } = data
  if ((target !== 'next-step' && target !== 'next-turn') || !Array.isArray(inserted) || !natural(start)
    || !natural(removedCount) || start + removedCount > index.queues[target].length) {
    index.invalidQueue = index.gap = true
    return
  }
  const keys = inserted.map(m => {
    const who = eligible(index, source, m)
    // A grandchild may send a native message directly to the root. Without a
    // prior direct catalog event it was never eligible for a handoff. A missing
    // header for a declared child or a collision on an earlier route is different.
    if (!who) {
      const sender = senderOf(m)
      const prior = sender && index.routes.get(sender.messageId)
      if (sender && (index.direct.get(sender.sender) === 'unverified' || prior)
        && (takeoverAt(source, seq) || prior && takeoverAt(source, prior.seq))) index.unverifiedSender = true
    }
    return who?.messageId ?? null
  })
  const removed = index.queues[target].splice(start, removedCount, ...keys)
  const queued = new Set(keys)
  for (const id of removed) if (id !== null) {
    if (data.outcome === 'canceled') {
      if (queued.has(id)) continue // native edit, not a canceled identity
      const tracked = index.staged.delete(id)
      index.claims.delete(id)
      index.interrupted.delete(id)
      if (open || tracked) { index.transitions.canceled++; index.inFlight.delete(id) }
    } else {
      index.claims.add(id)
      if (admits(index, source, id, seq)) index.inFlight.add(id)
    }
  }
  for (const [slot, id] of keys.entries()) {
    if (id === null) continue
    const message = inserted[slot]
    const who = senderOf(message)
    if (!who || !record(message)) continue
    const first = index.routes.get(id) ?? { seq, slot, sender: who.sender, time: natural(time) ? time : undefined }
    if (index.routes.has(id)) replay(index, id)
    index.routes.set(id, first)
    if (!takeoverAt(source, first.seq)) continue
    if (first.sender !== who.sender) index.unverifiedSender = true
    const row = original(source, seq, message)
    if (row && !index.rows.has(row.itemId) && !index.excluded.has(row.itemId)) {
      if (row.sender !== first.sender) continue
      row.arrivalSeq = first.seq
      if (first.slot) row.arrivalIndex = first.slot
      if (first.time !== undefined) row.enqueuedAt = first.time
      index.staged.set(id, natural(time) ? { ...row, receivedAt: time } : row)
    }
  }
  for (const id of queued) if (id !== null) {
    const restored = index.interrupted.delete(id)
    if ((index.claims.delete(id) || restored) && open) index.transitions.returned++
    if (open) index.inFlight.add(id)
  }
}

function fold(index: Index, source: InboxSource, event: Record<string, unknown>, seq: number) {
  const { data, type } = event
  // A blind interval ends our in-flight observation. Keep native queue positions for
  // later verified transitions, but never report a closed interval's outcome or stale balance.
  if (index.inFlight.size && !covered(source, seq)) {
    for (const id of index.inFlight) if (!index.staged.has(id)) {
      index.gap = true
      index.inFlight.delete(id)
    }
  }
  if (type === 'turn/end') {
    const reason = record(data) && record(data.reason) ? data.reason.kind : undefined
    for (const id of index.entered) {
      const row = index.staged.get(id)
      if (row && (reason === 'interrupted' || reason === 'error') && !index.rows.has(row.itemId)) {
        index.rows.set(row.itemId, { ...row, delivery: 'uncertain' })
        index.review.set(row.itemId, seq)
        index.inFlight.delete(id)
        index.missing.delete(id)
      }
      index.staged.delete(id)
    }
    index.entered.clear()
    // Only an interrupted turn retains its unopened batch. A clear during pre-step can
    // discard a claim without a cancellation splice; a failed return looks the same.
    const interrupted = record(data) && record(data.reason) && data.reason.kind === 'interrupted'
    for (const id of index.interrupted) if (index.inFlight.delete(id)) index.gap = true
    if (!interrupted) for (const id of index.claims) if (index.inFlight.delete(id)) index.gap = true
    index.interrupted = interrupted ? index.claims : new Set()
    index.claims = new Set()
  }
  if (type === 'step/start') {
    for (const id of index.claims) {
      if (!admits(index, source, id, seq)) continue
      index.transitions.entered++
      index.inFlight.add(id)
      index.missing.add(id)
      if (index.staged.has(id)) index.entered.add(id)
    }
    index.claims.clear()
  }
  if (type === 'agent/inbox/spliced' && record(data)) splice(index, source, data, covered(source, seq), seq, event.time)
  if (!record(data)) return
  if (type === 'subagent/catalog' && typeof data.childId === 'string') {
    const { childId, childCreatedAt, mode } = data
    if (!source.members.has(childId)) {
      if (mode === 'continuable' || mode === 'external') index.direct.set(childId, 'unverified')
      return
    }
    if (!natural(childCreatedAt) || (mode !== 'continuable' && mode !== 'external')
      || source.memberCreations && source.memberCreations.get(childId) !== childCreatedAt
      || source.memberModes && source.memberModes.get(childId) !== mode) {
      index.direct.delete(childId)
      index.gap = true
    } else index.direct.set(childId, mode)
  }
  if (type !== 'user/message' || event.surfaceOp !== 'append') return
  const notice = data.source
  if (record(notice) && notice.kind === 'workflows-inbox' && notice.form === 'partial-review' && notice.formatVersion === 1) {
    // A temporary directory gap may hide other senders from the very same turn.
    // Only these exact versions were included, never the entire log prefix.
    if (Array.isArray(notice.keys) && notice.keys.length <= partialReviewLimit) for (const key of notice.keys) {
      if (record(key) && typeof key.itemId === 'string' && typeof key.version === 'string'
        && index.rows.get(key.itemId)?.version === key.version) index.review.delete(key.itemId)
    }
    return
  }
  if (record(notice) && notice.kind === 'workflows-inbox' && notice.form === 'review' && notice.formatVersion === 1
    && natural(notice.through) && notice.through < seq) {
    for (const [key, at] of index.review) if (at <= notice.through) index.review.delete(key)
    return
  }
  if (record(notice) && notice.kind === 'workflows-inbox' && notice.form === 'notice' && notice.formatVersion === 1) {
    const id = notice.messageId
    if (typeof id !== 'string' || !index.entered.has(id)) return
    const row = index.staged.get(id)
    if (!row || row.seq !== notice.seq || row.sender !== notice.senderSessionId || index.rows.has(row.itemId)) return
    index.rows.set(row.itemId, { ...row, delivery: 'notice' })
    index.missing.delete(id)
    index.inFlight.delete(id)
    index.entered.delete(id)
    index.staged.delete(id)
    return
  }
  const who = eligible(index, source, data)
  if (!who) return
  const key = digest([source.identity, who.messageId])
  // Do not inspect closed history's bodies, even to compare a replay. Its first commit
  // cannot be reclassified as a new arrival by repeating the same native ID later.
  if (!admits(index, source, who.messageId, seq) && !index.carry.has(key)) {
    if (!index.rows.has(key)) index.excluded.add(key)
    return
  }
  if (index.excluded.has(key)) { index.gap = true; return }
  index.staged.delete(who.messageId)
  index.entered.delete(who.messageId)
  index.missing.delete(who.messageId)
  index.inFlight.delete(who.messageId)
  const row = original(source, seq, data)!
  const first = index.routes.get(who.messageId)
  if (first && first.sender !== row.sender && takeoverAt(source, first.seq)) index.unverifiedSender = true
  if (first?.sender === row.sender) {
    if (first.time !== undefined) row.enqueuedAt = first.time
    // Keep the original commit coordinate in seq/version, even in a mixed batch.
    if (source.takeover?.length) {
      row.arrivalSeq = first.seq
      if (first.slot) row.arrivalIndex = first.slot
    }
  }
  const seen = index.rows.get(row.itemId)
  if (seen || first && first.sender !== row.sender) replay(index, who.messageId)
  if (!seen) index.rows.set(row.itemId, natural(event.time) ? { ...row, receivedAt: event.time } : row)
  else if (seen.version !== original(source, seen.seq, data)?.version) {
    index.gap = true
    index.rows.set(row.itemId, { ...seen, unavailable: 'source-conflict' })
  } else if (covered(source, seq)) index.transitions.duplicates++
}

export function scope(source: InboxSource) {
  return digest([source.identity, source.stamp, source.inheritedEventCount, source.startSeq,
    !!source.closed, source.legacy ?? null, source.takeover ?? [], source.intervals ?? [], source.carryRefs ?? [], !!source.memberCreations, !!source.memberModes,
    [...source.members].sort().map(id => [id, source.memberCreations?.get(id), source.memberModes?.get(id),
      source.memberNames?.get(id), source.replyAgents?.get(id)])])
}

function checkSource(source: InboxSource) {
  if (source.signal?.aborted || source.valid && !source.valid()) throw new Error('source-unavailable')
}

const minBatch = 16384

function classify(events: readonly unknown[], seq: number, from: number, codes: Uint8Array, records: Map<number, Record<string, unknown>>) {
  let barriers = 0
  for (let j = 0; j < events.length; j++) {
    const event = events[j]
    if (!record(event) || event.seq !== seq + j) throw new Error('source-unavailable')
    const i = seq + j - from, type = event.type
    if (type === 'step/start') codes[i] = 1
    else if (type === 'turn/end') { codes[i] = 2; records.set(i, event) }
    else if (type === 'agent/inbox/spliced' || type === 'subagent/catalog'
      || type === 'user/message' && event.surfaceOp === 'append') {
      codes[i] = 3
      barriers++
      records.set(i, event)
    }
  }
  return barriers
}

// Keep host objects on this side of the lease. Only the compact event classes
// and numeric coverage bounds are disposable worker input.
async function replayBatch(index: Index, source: InboxSource, from: number, limit: number) {
  const codes = new Uint8Array(limit - from)
  const records = new Map<number, Record<string, unknown>>()
  let seq = from, barriers = 0
  // Bound retention of native payloads even on mail-heavy logs.
  while (seq < limit && records.size < 512) {
    const to = Math.min(limit, seq + 512)
    const events = await source.readEvents(seq, to)
    if (events.length !== to - seq) throw new Error('source-unavailable')
    barriers += classify(events, seq, from, codes, records)
    seq = to
    if (seq < limit && (seq - from) % 8192 === 0) { await setImmediate(); checkSource(source) }
  }
  checkSource(source)
  const input: IndexBatch = { kind: 'inbox-index', from, codes: codes.subarray(0, seq - from),
    intervals: source.intervals ?? [], startSeq: source.startSeq, closed: !!source.closed }
  let plan
  if (source.compute && input.codes.length >= minBatch) {
    try {
      // Transfer only an owned copy. Retain one byte/event for verifying the
      // sparse plan and resuming this bounded slice on admission failure.
      plan = await source.compute.run({ ...input, codes: input.codes.slice() },
        { lane: source.identity, signal: source.signal })
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') throw error
      await setImmediate()
    }
    // The final page's revision check predates this asynchronous computation.
    if (source.verifyPrepared && !await source.verifyPrepared()) throw new Error('source-unavailable')
    checkSource(source)
  }
  plan ??= indexBatch(input)
  const step = { type: 'step/start' }, inert = {}
  let previous = -1
  for (const offset of plan.offsets) {
    if (offset <= previous || offset >= seq - from) throw new Error('source-unavailable')
    previous = offset
    if (codes[offset] === 3) barriers--
    fold(index, source, records.get(offset) ?? (codes[offset] === 1 ? step : inert), from + offset)
  }
  if (barriers) throw new Error('source-unavailable')
  return seq
}

async function scan(source: InboxSource, requested?: Set<string>, seed?: Index) {
  const { cache, inheritedEventCount, end, startSeq } = source
  if (!natural(end) || !natural(inheritedEventCount) || !natural(startSeq) || end < Math.max(startSeq, inheritedEventCount)
    || !source.identity || !source.stamp) throw new Error('source-unavailable')
  const bound = scope(source)
  const cached = !requested && cache ? indexes.get(cache) : undefined
  const prior = seed ?? (cached?.bound === bound && cached.end <= end ? cached : undefined)
  checkSource(source)
  if (prior?.end === end) return prior
  // Publish only after the full tail succeeds. Concurrent projections never mutate each other's cut.
  const index: Index = { bound, end, direct: new Map(prior?.direct), rows: new Map(prior?.rows), gap: prior?.gap ?? false,
    inFlight: new Set(prior?.inFlight), interrupted: new Set(prior?.interrupted),
    transitions: prior ? { ...prior.transitions } : { entered: 0, returned: 0, canceled: 0, duplicates: 0 },
    queues: { 'next-step': prior?.queues['next-step'].slice() ?? [], 'next-turn': prior?.queues['next-turn'].slice() ?? [] },
    replayed: new Set(prior?.replayed), unverifiedSender: prior?.unverifiedSender ?? false,
    review: new Map(prior?.review), invalidQueue: prior?.invalidQueue ?? false,
    routes: new Map(prior?.routes), staged: new Map(prior?.staged), entered: new Set(prior?.entered),
    claims: new Set(prior?.claims), missing: new Set(prior?.missing), carry: new Map(), excluded: new Set(prior?.excluded) }
  if (requested) for (const id of requested) index.carry.set(id, '')
  else for (const ref of source.carryRefs ?? []) index.carry.set(ref.slice(0, 43), ref.slice(44))
  let seq = prior?.end ?? inheritedEventCount
  if (end - seq >= minBatch && (source.intervals?.length ?? 0) <= 4096) {
    while (seq < end) {
      seq = await replayBatch(index, source, seq, Math.min(end, seq + 65536))
      if (seq < end) { await setImmediate(); checkSource(source) }
    }
  }
  let nextYield = seq + 8192
  while (seq < end) {
    if (seq >= nextYield) {
      await setImmediate()
      checkSource(source)
      nextYield = seq + 8192
    }
    const to = Math.min(end, seq + 512)
    const events = await source.readEvents(seq, to)
    if (events.length !== to - seq) throw new Error('source-unavailable')
    for (const event of events) {
      if (!record(event) || event.seq !== seq) throw new Error('source-unavailable')
      fold(index, source, event, seq++)
    }
  }
  checkSource(source)
  if (!seed && !requested && cache && indexes.get(cache) === cached && (!cached || bound !== cached.bound || cached.end < end)) indexes.set(cache, index)
  return index
}

/** A claim is a candidate for substitution, never proof that a notice was committed. */
export async function handoffCandidates(source: InboxSource, messages: readonly unknown[]) {
  const index = await scan(source)
  const candidates = new Map<string, Original>()
  // A past unreturned claim is a coverage gap, not a corrupt queue coordinate.
  if (!index.invalidQueue && !source.gap) for (const message of messages) {
    const who = eligible(index, source, message)
    if (!who || !record(message) || !index.claims.has(who.messageId)) continue
    const row = index.staged.get(who.messageId)
    if (!row || row.version !== original(source, row.seq, message)?.version || index.rows.has(row.itemId)) continue
    const recovered = await resolve(source, { ...row, delivery: 'notice' })
    if (recovered.blocks && isDeepStrictEqual(recovered.blocks, message.content)) candidates.set(row.messageId, row)
  }
  const uncertain = [...index.review.keys()].map(key => index.rows.get(key)!)
  const complete = !source.gap && !index.unverifiedSender && !index.gap && !index.invalidQueue && !index.missing.size
    && [...index.carry].every(([key, version]) => index.rows.get(key)?.version === version)
  return { candidates, uncertain, complete }
}

export async function project(source: InboxSource, end = source.end) {
  try {
    const fixed = await scan({ ...source, end })
    const { rows, gap, missing, carry } = fixed
    const mismatch = new Set<string>()
    for (const [id, version] of carry) if (rows.get(id)?.version !== version) mismatch.add(id)
    // Tool calls and ordinary user appends advance the log too. Only new originals count.
    const latest = end === source.end ? fixed : await scan(source, undefined, fixed)
    if (source.onResolved && fixed === latest && !gap && !missing.size && !mismatch.size && fixed.replayed.size <= replayLimit)
      projections.set(source, fixed)
    return { rows: [...rows.values()].filter(row => !mismatch.has(row.itemId) || covered(source, row.seq)),
      phases: { uncommitted: fixed.inFlight.size, ...fixed.transitions },
      gap: gap || missing.size > 0 || mismatch.size > 0, newer: latest.rows.size > rows.size }
  } catch { throw new Error('source-unavailable') }
}

/** Read bodies only from the recipient's original event, never from a cache or surface. */
export async function resolve(source: InboxSource, row: Original) {
  const result = await readOriginal(source, row)
  if (result.blocks && source.onResolved) {
    const index = projections.get(source), verified = index?.rows.get(row.itemId)
    if (index && verified?.version === row.version && !verified.unavailable && !index.replayed.has(row.messageId))
      source.onResolved(source, verified)
  }
  return result
}

export async function readOriginal(source: OriginalSource & Pick<InboxSource, 'readEvents'>, row: Original) {
  if (row.unavailable) return { unavailable: row.unavailable }
  try {
    const [event] = await source.readEvents(row.seq, row.seq + 1)
    if (!record(event) || event.seq !== row.seq || !record(event.data)) return { unavailable: 'source-unavailable' }
    const message = row.delivery
      ? event.type === 'agent/inbox/spliced' && Array.isArray(event.data.inserted)
        && event.data.inserted.find(m => record(m) && m.id === row.messageId)
      : event.type === 'user/message' && event.surfaceOp === 'append' && event.data
    if (record(message) && original(source, row.seq, message)?.version === row.version) {
      const blocks = message.content
      if (Array.isArray(blocks) && blocks.length && blocks.every(b => record(b) && b.type === 'text' && typeof b.text === 'string')) {
        const copy: unknown[] = JSON.parse(JSON.stringify(blocks))
        if (isDeepStrictEqual(blocks, copy)) return { blocks: copy }
      }
      return { unavailable: 'unsupported-block' }
    }
  } catch { /* Never forward a reader diagnostic. */ }
  return { unavailable: 'source-unavailable' }
}

/** Only the operator's native MessageIds are accepted, never a session or free sequence. */
export async function carryInbox(source: InboxSource, refs: readonly string[]): Promise<string[]> {
  if (!Array.isArray(refs) || refs.some(id => typeof id !== 'string' || !id) || new Set(refs).size !== refs.length)
    throw new Error('invalid-reference')
  if (!refs.length) return []
  const ids = new Set(refs.map(id => digest([source.identity, id])))
  try {
    const { rows } = await scan({ ...source, end: source.startSeq, intervals: [] }, ids)
    const selected = []
    for (const id of ids) {
      const row = rows.get(id)
      if (!row || !(await resolve(source, row)).blocks) throw new Error('invalid-reference')
      selected.push(id + '.' + row.version)
    }
    return selected
  } catch { throw new Error('invalid-reference') }
}
