import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { canonicalJson } from './model-output.js'

/** Host snapshots authority and an exclusive log bound before entering this module. */
export interface InboxSource {
  identity: string
  stamp: string
  end: number
  inheritedEventCount: number
  startSeq: number
  members: ReadonlySet<string>
  memberCreations?: ReadonlyMap<string, number>
  memberModes?: ReadonlyMap<string, 'continuable' | 'external'>
  readEvents(from: number, end: number): readonly unknown[] | Promise<readonly unknown[]>
  intervals?: readonly { from: number; end: number }[]
  carryRefs?: readonly string[]
  cache?: InboxCache
  gap?: boolean
  envelope?: (value: unknown) => unknown
}

export interface Original {
  itemId: string
  version: string
  sender: string
  seq: number
  kind: 'agent-message' | 'subagent-settled'
  messageId: string
  receivedAt?: number
  unavailable?: string
}

export function digest(value: unknown) {
  return createHash('sha256').update(canonicalJson(value)).digest('base64url')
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
    return { sender, kind, messageId: message.id } as const
}

function original(source: InboxSource, seq: number, message: Record<string, unknown>) {
  const who = senderOf(message)
  if (!who) return
  const itemId = digest([source.identity, who.messageId])
  const fingerprint = digest([source.memberCreations?.get(who.sender), source.memberModes?.get(who.sender),
    message.source, message.content ?? null])
  const version = digest([itemId, seq, fingerprint])
  return { ...who, itemId, version, seq }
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
  missing: Set<string>
  carry: Map<string, string>
  excluded: Set<string>
  gap: boolean
}

/** Reuse only for a single live, append-only Session. Never cache original bodies. */
export class InboxCache {}
const indexes = new WeakMap<InboxCache, Index>()

function covered(source: InboxSource, seq: number) {
  return seq >= source.startSeq || !!source.intervals?.some(range => range.from <= seq && seq < range.end)
}

function eligible(index: Index, source: InboxSource, message: unknown) {
  const who = senderOf(message)
  if (!who || !source.members.has(who.sender)) return
  const mode = index.direct.get(who.sender)
  if (mode === 'continuable' || mode === 'external' && who.kind === 'subagent-settled') return who
}

// Replay splice coordinates, not the proposal payload. Keep positions even for unrelated inputs.
function splice(index: Index, source: InboxSource, data: Record<string, unknown>, open: boolean) {
  const { target, inserted, start, removedCount = 0 } = data
  if ((target !== 'next-step' && target !== 'next-turn') || !Array.isArray(inserted) || !natural(start)
    || !natural(removedCount) || start + removedCount > index.queues[target].length) { index.gap = true; return }
  const keys = inserted.map(m => eligible(index, source, m)?.messageId ?? null)
  const removed = index.queues[target].splice(start, removedCount, ...keys)
  const queued = new Set(keys)
  for (const id of removed) if (id !== null) {
    if (data.outcome === 'canceled') {
      if (queued.has(id)) continue // native edit, not a canceled identity
      index.claims.delete(id)
      index.interrupted.delete(id)
      if (open) { index.transitions.canceled++; index.inFlight.delete(id) }
    } else {
      index.claims.add(id)
      if (open) index.inFlight.add(id)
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
    index.gap = true
    index.inFlight.clear()
  }
  if (type === 'turn/end') {
    // Only an interrupted turn retains its unopened batch. A clear during pre-step can
    // discard a claim without a cancellation splice; a failed return looks the same.
    const interrupted = record(data) && record(data.reason) && data.reason.kind === 'interrupted'
    for (const id of index.interrupted) if (index.inFlight.delete(id)) index.gap = true
    if (!interrupted) for (const id of index.claims) if (index.inFlight.delete(id)) index.gap = true
    index.interrupted = interrupted ? index.claims : new Set()
    index.claims = new Set()
  }
  if (type === 'step/start') {
    if (covered(source, seq)) for (const id of index.claims) {
      index.transitions.entered++
      index.inFlight.add(id)
      index.missing.add(id)
    }
    index.claims.clear()
  }
  if (type === 'agent/inbox/spliced' && record(data)) splice(index, source, data, covered(source, seq))
  if (!record(data)) return
  if (type === 'subagent/catalog' && typeof data.childId === 'string' && source.members.has(data.childId)) {
    const { childId, childCreatedAt, mode } = data
    if (!natural(childCreatedAt) || (mode !== 'continuable' && mode !== 'external')
      || source.memberCreations && source.memberCreations.get(childId) !== childCreatedAt
      || source.memberModes && source.memberModes.get(childId) !== mode) {
      index.direct.delete(childId)
      index.gap = true
    } else index.direct.set(childId, mode)
  }
  if (type !== 'user/message' || event.surfaceOp !== 'append') return
  const who = eligible(index, source, data)
  if (!who) return
  const key = digest([source.identity, who.messageId])
  // Do not inspect closed history's bodies, even to compare a replay. Its first commit
  // cannot be reclassified as a new arrival by repeating the same native ID later.
  if (!covered(source, seq) && !index.carry.has(key)) {
    if (!index.rows.has(key)) index.excluded.add(key)
    return
  }
  if (index.excluded.has(key)) { index.gap = true; return }
  index.missing.delete(who.messageId)
  index.inFlight.delete(who.messageId)
  const row = original(source, seq, data)!
  const seen = index.rows.get(row.itemId)
  if (!seen) index.rows.set(row.itemId, natural(event.time) ? { ...row, receivedAt: event.time } : row)
  else if (seen.version !== original(source, seen.seq, data)?.version) {
    index.gap = true
    index.rows.set(row.itemId, { ...seen, unavailable: 'source-conflict' })
  } else if (covered(source, seq)) index.transitions.duplicates++
}

export function scope(source: InboxSource) {
  return digest([source.identity, source.stamp, source.inheritedEventCount, source.startSeq,
    source.intervals ?? [], source.carryRefs ?? [], !!source.memberCreations, !!source.memberModes,
    [...source.members].sort().map(id => [id, source.memberCreations?.get(id), source.memberModes?.get(id)])])
}

async function scan(source: InboxSource, requested?: Set<string>, seed?: Index) {
  const { cache, inheritedEventCount, end, startSeq } = source
  if (!natural(end) || !natural(inheritedEventCount) || !natural(startSeq) || end < Math.max(startSeq, inheritedEventCount)
    || !source.identity || !source.stamp) throw new Error('source-unavailable')
  const bound = scope(source)
  const cached = !requested && cache ? indexes.get(cache) : undefined
  const prior = seed ?? (cached?.bound === bound && cached.end <= end ? cached : undefined)
  if (prior?.end === end) return prior
  // Publish only after the full tail succeeds. Concurrent projections never mutate each other's cut.
  const index: Index = { bound, end, direct: new Map(prior?.direct), rows: new Map(prior?.rows), gap: prior?.gap ?? false,
    inFlight: new Set(prior?.inFlight), interrupted: new Set(prior?.interrupted),
    transitions: prior ? { ...prior.transitions } : { entered: 0, returned: 0, canceled: 0, duplicates: 0 },
    queues: { 'next-step': prior?.queues['next-step'].slice() ?? [], 'next-turn': prior?.queues['next-turn'].slice() ?? [] },
    claims: new Set(prior?.claims), missing: new Set(prior?.missing), carry: new Map(), excluded: new Set(prior?.excluded) }
  if (requested) for (const id of requested) index.carry.set(id, '')
  else for (const ref of source.carryRefs ?? []) index.carry.set(ref.slice(0, 43), ref.slice(44))
  let seq = prior?.end ?? inheritedEventCount
  while (seq < end) {
    const to = Math.min(end, seq + 512)
    const events = await source.readEvents(seq, to)
    if (events.length !== to - seq) throw new Error('source-unavailable')
    for (const event of events) {
      if (!record(event) || event.seq !== seq) throw new Error('source-unavailable')
      fold(index, source, event, seq++)
    }
  }
  if (!seed && !requested && cache && indexes.get(cache) === cached && (!cached || bound !== cached.bound || cached.end < end)) indexes.set(cache, index)
  return index
}

export async function project(source: InboxSource, end = source.end) {
  try {
    const fixed = await scan({ ...source, end })
    const { rows, gap, missing, carry } = fixed
    const mismatch = new Set<string>()
    for (const [id, version] of carry) if (rows.get(id)?.version !== version) mismatch.add(id)
    // Tool calls and ordinary user appends advance the log too. Only new originals count.
    const latest = end === source.end ? fixed : await scan(source, undefined, fixed)
    return { rows: [...rows.values()].filter(row => !mismatch.has(row.itemId) || covered(source, row.seq)),
      phases: { uncommitted: fixed.inFlight.size, ...fixed.transitions },
      gap: gap || missing.size > 0 || mismatch.size > 0, newer: latest.rows.size > rows.size }
  } catch { throw new Error('source-unavailable') }
}

/** Read bodies only from the recipient's original event, never from a cache or surface. */
export async function resolve(source: InboxSource, row: Original) {
  if (row.unavailable) return { unavailable: row.unavailable }
  try {
    const [event] = await source.readEvents(row.seq, row.seq + 1)
    if (record(event) && event.seq === row.seq && event.type === 'user/message' && event.surfaceOp === 'append'
      && record(event.data) && original(source, row.seq, event.data)?.version === row.version) {
      const blocks = event.data.content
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
