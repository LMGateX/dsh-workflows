import { createHash } from 'node:crypto'
import type { Message, RequestMessage } from '@deepseek-ai/dsh-llm'
import { SessionLogOffset, type Session, type SessionEvent, type SessionEventInput, type SessionSeq } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-tool-registry-ptc/types'
import type { InboxItem } from './delivery-inbox.js'
import { displayCandidates, fieldDisplay } from './delivery-surface-inspect.js'
import { overlapsSkillResult, rebaseSkillResult } from '../workflows/skill-results.js'

// A ToolResultMessage carries only a call id. Bind it to the actual invocation
// in the same Session. Do not retain tool text or trust a guessed tool name.
interface Call { callId: string; dispatches?: Set<string>; refetch?: Set<string> }
interface Result {
  callId: string
  seq: SessionSeq
  lines: Map<string, Row[]>
  retained: Set<string>
}
interface Index {
  end: SessionLogOffset
  fresh: Set<SessionSeq>
  pending: Map<string, Call>
  dispatched: Set<string>
  fields: Map<string, Row | null>
  originals: Map<string, SessionSeq>
  results: Map<string, Result>
  query?: { turn: number; step: number; requested: Map<string, Row> }
}
const indexes = new WeakMap<Session, Index>()
const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex')

function isRefetch(args: unknown) {
  if (!args || typeof args !== 'object' || !('request' in args)) return false
  const request = args.request
  return !!request && typeof request === 'object' && 'action' in request && request.action === 'list'
    && 'versions' in request && Array.isArray(request.versions) && request.versions.length > 0
}

function indexResult(index: Index, event: SessionEvent<'tool/result'>) {
  const { message } = event.data
  const { id, toolCallId: callId } = message
  const prior = index.results.get(id)
  const replace = event.surfaceOp !== 'append'
  const call = index.pending.get(callId)
  if (!replace) index.pending.delete(callId)
  if (message.isError || message.source.callId !== callId) return
  if (event.surfaceOp !== 'append') {
    if (prior?.callId !== callId || event.surfaceOp.startSeq !== prior.seq || event.surfaceOp.endSeq !== prior.seq) return
  } else if (!call || prior || call.dispatches && !index.dispatched.size) return
  const result: Result = { callId, seq: event.seq, lines: new Map(), retained: new Set() }
  // A pruned result may keep entire lines, or a previous reuse pass may
  // have replaced individual rows. Never attest new data via an old id.
  const known = new Map<string, boolean>()
  if (prior) for (const [line, entries] of prior.lines) for (const row of entries)
    known.set(lineage(row), prior.retained.has(line))
  for (const block of message.content) {
    if (block.type !== 'text') continue
    for (const candidate of displayCandidates(block.text, !!index.fields.size && !!(prior || call?.dispatches))) {
      const id = hash(candidate.text)
      const retained = !prior && !!call?.dispatches && !call.dispatches.has(id)
      if (retained && !index.dispatched.has(id)) continue
      const field = candidate.split && index.fields.get(id)
      const found = candidate.split ? (field ? [field] : []) : rows(candidate.text)
      if (!found.length || prior && found.some(r => !known.has(lineage(r)))) continue
      const refetch = call?.refetch && (!call.dispatches || call.refetch.has(id))
      result.lines.set(id, refetch ? found.map(row => ({ ...row, refetch: true })) : found)
      if (retained || prior && found.some(r => known.get(lineage(r)))) result.retained.add(id)
    }
  }
  if (!result.lines.size) return
  index.results.set(id, result)
  // Track only the pages a program actually exposed, never its hidden
  // inner results. Original append coordinates survive later pruning.
  if (!replace) {
    index.fresh.add(event.seq)
    const { turn, step } = event.data
    if (index.query?.turn !== turn || index.query.step !== step)
      index.query = { turn, step, requested: new Map() }
    for (const entries of result.lines.values()) for (const row of entries)
      index.query.requested.set(keyOf(row), row)
  }
}

type TextEdit = { block: number; start: number; end: number; length: number }
export type InboxEdits = Map<SessionSeq, { before: Location['message']; edits: TextEdit[] }>

// Refresh the witness for mixed pages immediately. The ordinary incremental
// fold may encounter this event again; it only accepts the shadowed seq once.
export function indexInboxReplacement(session: Session, event: SessionEvent<'tool/result'>, edits?: InboxEdits) {
  const index = indexes.get(session)
  if (index && event.surfaceOp !== 'append') indexResult(index, event)
  if (edits && event.surfaceOp !== 'append') {
    const change = edits.get(event.surfaceOp.startSeq)
    if (change) rebaseSkillResult(session, change.before, event, change.edits)
  }
}

export function sealInboxResults(session: Session) {
  indexes.get(session)?.fresh.clear()
}

export async function indexInboxResults(session: Session) {
  const index: Index = indexes.get(session) ?? { end: session.inheritedEventCount, fresh: new Set(), pending: new Map(),
    results: new Map(), dispatched: new Set(), fields: new Map(), originals: new Map() }
  const end = session.seq
  if (index.end === end && indexes.has(session)) return
  const events = await session.readEvents(index.end, end)
  if (session.seq !== end) throw new Error('view-changed')
  for (const event of events) {
    if (event.type === 'step/start') index.fresh.clear()
    else if (event.type === 'tool/call') {
      const { callId, name } = event.data
      if (name === 'workflows_inbox') {
        const call: Call = { callId }
        try { if (isRefetch(JSON.parse(event.data.arguments))) call.refetch = new Set() } catch { /* not an explicit read */ }
        index.pending.set(callId, call)
      }
      else if (name === 'run_code') index.pending.set(callId, { callId, dispatches: new Set() })
      else index.pending.delete(callId)
    } else if (event.type === 'tool/ptc-dispatch') {
      const { name, parentCallId, rootCallId, content, isError } = event.data
      const call = index.pending.get(parentCallId)
      if (call?.dispatches && name === 'workflows_inbox' && !isError && parentCallId === rootCallId
        && content.length === 1 && content[0]?.type === 'text') {
        const dispatches = call.dispatches
        const refetch = isRefetch(event.data.arguments)
        const mark = (id: string) => {
          dispatches.add(id)
          index.dispatched.add(id)
          if (refetch) (call.refetch ??= new Set()).add(id)
        }
        mark(hash(content[0].text))
        rows(content[0].text, (row, item) => {
          const display = fieldDisplay(item)
          if (!display) return
          const id = hash(display.text)
          const prior = index.fields.get(id)
          // A field group has no explicit version. Multiple possible originals
          // make it unusable, including for a retained value printed later.
          if (prior === null || prior && bodyKey(prior) !== bodyKey(row)) {
            index.fields.set(id, null)
            return
          }
          mark(id)
          index.fields.set(id, { ...row, slot: 0, shape: id, field: { prefix: display.prefix,
            lines: display.text.split('\n').length, messageId: item.messageId } })
        })
      }
    } else if (event.type === 'tool/result') indexResult(index, event)
    else if (event.type === 'user/message' && event.surfaceOp === 'append'
      && (event.data.source.kind === 'agent-message' || event.data.source.kind === 'subagent-settled')
      && !index.originals.has(event.data.id)) index.originals.set(event.data.id, event.seq)
  }
  index.end = end
  indexes.set(session, index)
}

// Cache only coordinates and fingerprints for unchanged, immutable nodes.
// A projection or a pruned replacement creates a different message object.
interface Row {
  shape: string
  refetch?: true
  field?: { prefix: string; lines: number; messageId: string }
  slot: number
  native: string
  itemId: string
  version: string
  origin: string
  digest: string
  piece?: { cut: string; offset: number; bytes: number; totalBytes: number; complete: boolean; hash: string }
}
type Located = Row & { block: number; line: number; retained: boolean }
const parsed = new WeakMap<Message, { call: Result; rows: Located[] }>()
const nativeKey = (sender: string, kind: string, messageId: string, seq: number, digest: string) =>
  JSON.stringify([sender, kind, messageId, seq, digest])
const bodyKey = (r: Row) => JSON.stringify([r.itemId, r.origin, r.digest])
const originalKey = (item: InboxItem) => JSON.stringify([item.itemId, origin(item), hash(JSON.stringify(item.blocks))])
const lineage = (r: Row) => JSON.stringify([r.shape, r.slot, keyOf(r)])
const keyOf = (r: Row) => JSON.stringify([r.itemId, r.origin, r.digest, r.piece])
const origin = (row: InboxItem) => JSON.stringify([row.version, row.sender, row.kind, row.seq, row.messageId])

function rows(line: string, onBody?: (row: Row, item: InboxItem) => void): Row[] {
  try {
    const value = JSON.parse(line)
    const page = value?.action === 'update' ? value.refresh : value
    if (page?.schemaVersion !== 2 || page.representationVersion !== 2 || page.action !== 'list' || !Array.isArray(page.items)) return []
    const found: Omit<Row, 'shape'>[] = []
    for (const [slot, row] of page.items.entries()) {
      if (!row || typeof row.itemId !== 'string' || row.unavailable) continue
      const { itemId, chunk } = row
      const native = (digest: string) => nativeKey(row.sender, row.kind, row.messageId, row.seq, digest)
      if (!chunk && Array.isArray(row.blocks)) {
        const digest = hash(JSON.stringify(row.blocks))
        found.push({ slot, native: native(digest), itemId, version: row.version, origin: origin(row), digest })
      } else if (chunk && typeof chunk.text === 'string' && chunk.text.length) {
        const { startSeq, end, from } = page.coverage ?? {}
        const { offset, totalBytes, digest, complete, text } = chunk
        if (![startSeq, end, from, offset, totalBytes].every(Number.isSafeInteger)) continue
        const cut = JSON.stringify([startSeq, end, from, row.stateRevision])
        found.push({ slot, native: native(digest), itemId, version: row.version, origin: origin(row), digest, piece: { cut, offset, bytes: Buffer.byteLength(text), totalBytes, complete, hash: hash(text) } })
      }
    }
    if (!found.length) return []
    // A surviving row alone does not prove the *line* came from an inbox
    // dispatch. Preserve an exact fingerprint of its envelope and metadata
    // across this plugin's only permitted edit: a body becomes a reference.
    for (const row of found) {
      if (!row.piece) onBody?.({ ...row, shape: '' }, page.items[row.slot])
      reference(page.items[row.slot], !!row.piece)
    }
    const shape = hash(JSON.stringify(value))
    return found.map(row => ({ ...row, shape }))
  } catch { return [] } // A pruned or partial representation does not attest the item.
}

function visibleRows(session: Session, message: Message): Located[] {
  if (message.role !== 'tool' || message.isError || message.source.callId !== message.toolCallId) return []
  const call = indexes.get(session)?.results.get(message.id)
  if (!call || call.callId !== message.toolCallId) return []
  const prior = parsed.get(message)
  if (prior?.call === call) return prior.rows
  const visible: Located[] = []
  message.content.forEach((block, i) => {
    if (block.type !== 'text') return
    for (const { text, start, offset } of displayCandidates(block.text, true)) {
      if (overlapsSkillResult(session, message, i, offset, offset + text.length)) continue
      const id = hash(text)
      for (const row of call.lines.get(id) ?? [])
        visible.push({ ...row, block: i, line: start, retained: call.retained.has(id) })
    }
  })
  if (Object.isFrozen(message)) parsed.set(message, { call, rows: visible })
  return visible
}

// One pass per actual request. Neither a previous attempt nor a cached result
// proves that the visible subsequence still covers the authorized original.
export function inboxResultWitness(session: Session, messages: readonly RequestMessage[], selected: Map<string, InboxItem>, reuse: boolean) {
  const seen = new Map<string, Message>()
  const keys = new Map([...selected.values()].map(item => [item.itemId, originalKey(item)]))
  for (const copy of completeCopies(session, messages, reuse)) {
    const { row, message } = copy[0]!
    if (keys.get(row.itemId) === bodyKey(row)) seen.set(row.itemId, message)
  }
  return seen
}

// The optional compaction package extends the rc.4 log with this shadow-price
// record. Keep it adjacent to the replacement in one native append batch.
declare module '@deepseek-ai/dsh-session/types' {
  interface SessionEventMap {
    'compaction/prune': {
      shadowedRange: { start: SessionSeq; end: SessionSeq }
      shadowedSeqs: SessionSeq[]
      shadowedTokenCount: number
    }
  }
}

export interface InboxReuse {
  turn: number
  step: number
  estimate?: (message: Message) => number | undefined
  reload?: (versions: { itemId: string; version: string }[]) => Promise<readonly InboxItem[]>
}

type Location = { message: Extract<Message, { role: 'tool' }>; row: Located }

// A cut is part of the piece assembly proof, not of the original's identity.
// Never fold a prefix from one cut together with a suffix from another.
function completeCopies(session: Session, messages: readonly RequestMessage[], reuse: boolean, requested?: Map<string, Row>) {
  const copies: Location[][] = []
  const pieces = new Map<string, { locations: Location[]; offset: number; digest: ReturnType<typeof createHash> }>()
  for (const message of messages) {
    if (message.role !== 'tool') continue
    for (const row of visibleRows(session, message)) {
      if (row.retained && !reuse) continue
      requested?.delete(keyOf(row))
      const location = { message, row }
      const p = row.piece
      if (!p) { copies.push([location]); continue }
      const cut = JSON.stringify([bodyKey(row), p.cut, p.totalBytes])
      if (!p.offset) pieces.set(cut, { locations: [], offset: 0, digest: createHash('sha256') })
      const chain = pieces.get(cut)
      if (!chain || chain.offset !== p.offset) continue
      const block = message.content[row.block]
      if (block?.type !== 'text') continue
      const value = JSON.parse(block.text.split('\n')[row.line]!)
      chain.digest.update((value.refresh ?? value).items[row.slot].chunk.text)
      chain.locations.push(location)
      chain.offset += p.bytes
      if (!p.complete) continue
      pieces.delete(cut)
      if (chain.offset === p.totalBytes && chain.digest.digest('hex') === row.digest) copies.push(chain.locations)
    }
  }
  return copies
}

export function nativeInboxCoordinate(session: Session, messageId: string) {
  return indexes.get(session)?.originals.get(messageId)
}

function nativeCopies(session: Session, messages: readonly Message[]) {
  const positions = indexes.get(session)!.originals
  const active = new Set(session.surface.nodes)
  const originals = new Set<string>()
  for (const message of messages) {
    if (message.role !== 'user') continue
    const { source, content, id } = message
    const seq = positions.get(id)
    if (seq === undefined || !active.has(seq)) continue
    if (source.kind === 'agent-message' && source.form === 'relay'
      || source.kind === 'subagent-settled' && source.form === 'notice')
      originals.add(nativeKey(source.senderSessionId, source.kind, id, seq, hash(JSON.stringify(content))))
  }
  return originals
}

function reference(row: { blocks?: unknown; chunk?: { text?: string }; bodyRef?: string }, piece: boolean) {
  if (piece && row.chunk) delete row.chunk.text
  else delete row.blocks
  row.bodyRef = 'same-message'
}

// Only rewrite attested rows, even where an outer PTC result interleaves
// multiple pages with unrelated inspections and non-text blocks.
function referenceBodies(message: Location['message'], refs: Located[]) {
  // Keep half-open offsets in the original UTF-16 block. An unrelated Skill
  // printed in this same PTC result must survive an Inbox replacement.
  const edits: TextEdit[] = []
  const byBlock = new Map<number, Map<number, Located[]>>()
  for (const ref of refs) {
    let lines = byBlock.get(ref.block)
    if (!lines) byBlock.set(ref.block, lines = new Map())
    const group = lines.get(ref.line)
    if (group) group.push(ref)
    else lines.set(ref.line, [ref])
  }
  const content = message.content.map((block, i) => {
    const groups = byBlock.get(i)
    if (!groups || block.type !== 'text') return block
    const lines = block.text.split('\n')
    let offset = 0
    const output: string[] = []
    for (let j = 0; j < lines.length; j++) {
      const line = lines[j]!
      const group = groups.get(j)
      const start = offset
      offset += line.length + 1
      if (!group) { output.push(line); continue }
      const { field, itemId, version } = group[0]!
      let text: string
      if (field) {
        for (let n = 1; n < field.lines; n++) offset += lines[++j]!.length + 1
        text = field.prefix + JSON.stringify({ itemId, version, messageId: field.messageId, bodyRef: 'same-message' })
      } else {
        const value = JSON.parse(line)
        for (const { slot, piece } of group) reference((value.refresh ?? value).items[slot], !!piece)
        text = JSON.stringify(value)
      }
      edits.push({ block: i, start, end: offset - 1, length: text.length })
      output.push(text)
    }
    return { ...block, text: output.join('\n') }
  })
  return { content, edits }
}

// Only replace model-facing nodes: never edit the actual tool outcome, a
// dispatch, or a request. Prefer the first complete copy unless explicitly reread.
export async function reuseInboxResults(session: Session, messages: readonly Message[], options: InboxReuse,
  current: readonly InboxItem[], residents: ReadonlyMap<string, Message>) {
  const seen = new Set(current.filter(item => item.blocks && residents.has(item.itemId))
    .map(originalKey))
  const native = nativeCopies(session, messages)
  const index = indexes.get(session)!
  const wanted = new Map(index.query?.turn === options.turn && index.query.step === options.step - 1
    ? index.query.requested : undefined)
  const changes = new Map<Location['message'], Located[]>()
  const copies = completeCopies(session, messages, true, wanted)
  // Keep historical copies in place, even for an explicit reread. A chunk
  // chain spanning steps cannot safely be shortened as a unit.
  const fresh = copies.filter(copy => {
    if (copy.every(({ message }) => index.fresh.has(index.results.get(message.id)!.seq))) return true
    seen.add(bodyKey(copy[0]!.row))
    return false
  })
  const preferred = new Map<string, Location[]>()
  for (const copy of fresh) if (copy.every(loc => loc.row.refetch)) preferred.set(bodyKey(copy[0]!.row), copy)
  for (const copy of fresh) {
    const row = copy[0]!.row
    const key = bodyKey(row)
    const chosen = preferred.get(key)
    if (chosen ? copy === chosen : !native.has(row.native) && !seen.has(key)) { seen.add(key); continue }
    for (const { message, row } of copy) {
      const refs = changes.get(message) ?? []
      refs.push(row)
      changes.set(message, refs)
    }
  }
  const writes: SessionEventInput[] = []
  const active = new Set(session.surface.nodes)
  const rebases: InboxEdits = new Map()
  for (const [message, refs] of changes) {
    const { content, edits } = referenceBodies(message, refs)
    const { seq } = index.results.get(message.id)!
    rebases.set(seq, { before: message, edits })
    if (!active.has(seq)) throw new Error('view-changed')
    const [event] = await session.readEvents(SessionLogOffset(seq), SessionLogOffset(seq + 1))
    if (event?.type !== 'tool/result' || event.data.message.id !== message.id) throw new Error('view-changed')
    const price = options.estimate?.(message)
    if (price !== undefined) writes.push(['compaction/prune', { shadowedRange: { start: seq, end: seq },
      shadowedSeqs: [seq], shadowedTokenCount: price }])
    writes.push(['tool/result', { ...event.data, message: { ...message, content } },
      { surfaceOp: { op: 'replace', startSeq: seq, endSeq: seq }, sourceEventSeqs: [seq] }])
  }
  const pending: InboxItem[] = []
  const missing: string[] = []
  const lost = new Map([...wanted.values()].map(row => [bodyKey(row), row]))
  const needed = [...lost.values()].filter(row => !native.has(row.native) && !seen.has(bodyKey(row))
    && !current.some(item => item.itemId === row.itemId && item.version === row.version))
  if (needed.length) {
    let loaded: readonly InboxItem[] = []
    try { loaded = await options.reload?.(needed.map(({ itemId, version }) => ({ itemId, version }))) ?? [] }
    catch { /* A failed read is a gap, never permission to replay an old result. */ }
    for (const row of needed) {
      const item = loaded.find(i => i.itemId === row.itemId && origin(i) === row.origin)
      if (!item?.blocks || item.unavailable || item.chunk || item.archived || item.state === 'done'
        || hash(JSON.stringify(item.blocks)) !== row.digest) missing.push(row.itemId)
      else pending.push(item)
    }
  }
  return { writes, pending, missing, rebases }
}
