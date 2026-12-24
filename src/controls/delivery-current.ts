import type { InboxItem, InboxState } from './delivery-inbox.js'
import { digest, natural, record, type InboxCache, type InboxSource, type Original } from './delivery-inbox-source.js'

export interface CurrentRange {
  state: InboxState
  startSeq: number | undefined
  stamp: string
  closed: boolean
  takeover: readonly { from: number; end: number | null }[]
  legacy: readonly { from: number; end: number | null }[]
  intervals: readonly { from: number; end: number }[]
  carryRefs: readonly string[]
}

type Coordinate = Pick<Original, 'itemId' | 'version' | 'seq' | 'messageId' | 'sender' | 'senderSessionId' | 'kind' | 'form'
  | 'senderCreatedAt' | 'continuable' | 'delivery' | 'arrivalSeq' | 'arrivalIndex' | 'receivedAt' | 'enqueuedAt'>
interface Proof {
  prefix: string
  catalog: string
  end: number
  rows: Map<string, Coordinate>
  focused?: { revision: string; pending: { id: string; stateRevision: number }[] }
}
const coordinates = new WeakMap<InboxCache, Proof>()
const limit = 256

// A new grant never comes from the cache. Compare the entire historical coverage
// of the freshly authorized cut, allowing closure *after* the verified prefix.
function prefix(source: Pick<InboxSource, 'identity' | 'inheritedEventCount' | 'legacy' | 'takeover' | 'carryRefs'>, end: number) {
  const clip = (ranges: InboxSource['legacy']) => ranges?.filter(r => r.from < end).map(r => [r.from, Math.min(r.end ?? end, end)])
  return digest([source.identity, source.inheritedEventCount, clip(source.legacy), clip(source.takeover), source.carryRefs ?? []])
}

// Only called after a full projection and successful exact body read. No original,
// summary, reply address, permission, event or reader survives in this index.
export function rememberCurrent(source: InboxSource, row: Original) {
  const { cache, catalogKey, end } = source
  if (!cache || !catalogKey || !source.legacy || !source.takeover || source.gap || row.senderCreatedAt === undefined) return
  const key = prefix(source, end)
  let proof = coordinates.get(cache)
  if (proof && proof.end > end) return
  if (!proof || proof.end !== end || proof.prefix !== key || proof.catalog !== catalogKey) {
    proof = { prefix: key, catalog: catalogKey, end, rows: new Map() }
    coordinates.set(cache, proof)
  }
  const { itemId, version, seq, messageId, sender, senderSessionId, kind, form, senderCreatedAt } = row
  const coordinate: Coordinate = { itemId, version, seq, messageId, sender, senderSessionId, kind, form, senderCreatedAt }
  if (row.continuable !== undefined) coordinate.continuable = row.continuable
  if (row.delivery) coordinate.delivery = row.delivery
  if (row.arrivalSeq !== undefined) coordinate.arrivalSeq = row.arrivalSeq
  if (row.arrivalIndex !== undefined) coordinate.arrivalIndex = row.arrivalIndex
  if (row.receivedAt !== undefined) coordinate.receivedAt = row.receivedAt
  if (row.enqueuedAt !== undefined) coordinate.enqueuedAt = row.enqueuedAt
  const id = itemId + '.' + version
  proof.rows.delete(id)
  if (proof.rows.size >= limit) proof.rows.delete(proof.rows.keys().next().value!)
  proof.rows.set(id, coordinate)
}

// Individual coordinates alone cannot prove group completeness. Seal the
// exact pending subset only after currentInbox's complete, gap-free read.
export function rememberFocus(source: InboxSource, state: InboxState, selected: readonly InboxItem[]) {
  const proof = source.cache && coordinates.get(source.cache)
  if (!state.focus || !proof || source.gap || !source.valid?.() || source.end !== proof.end
    || source.catalogKey !== proof.catalog || prefix(source, source.end) !== proof.prefix || selected.length > limit) return
  const pending = []
  for (const item of selected) {
    const id = item.itemId + '.' + item.version
    if (!item.blocks || !proof.rows.has(id)) return
    if (item.focused) pending.push({ id, stateRevision: item.stateRevision })
  }
  proof.focused = { revision: digest(state), pending }
}

// A routine prompt or job can pass through the same native queues as mail.
// Track only the prefix we actually saw inserted in this delta. An edit,
// cancellation or removal that could touch an older slot still takes the full path.
type Prefix = { 'next-step': number; 'next-turn': number }
function relevant(event: unknown, prefix: Prefix) {
  if (!record(event) || event.type === 'subagent/catalog') return true
  if (event.type === 'agent/inbox/spliced') {
    if (!record(event.data)) return true
    const { target, start, inserted, removedCount = 0, outcome } = event.data
    if (target !== 'next-step' && target !== 'next-turn' || outcome !== undefined || !Array.isArray(inserted)
      || !natural(start) || !natural(removedCount) || start + removedCount > prefix[target]
      || removedCount && inserted.length) return true
    for (const message of inserted) {
      if (!record(message) || message.role !== 'user' || !record(message.source)
        || message.source.kind !== 'user' && message.source.kind !== 'tool-jobs') return true
    }
    prefix[target] += inserted.length - removedCount
    return false
  }
  if (event.type !== 'user/message' || event.surfaceOp !== 'append') return false
  const source = record(event.data) && event.data.source
  return record(source) && (source.kind === 'agent-message' || source.kind === 'subagent-settled' || source.kind === 'workflows-inbox')
}

type Cut = Pick<InboxSource, 'identity' | 'end' | 'inheritedEventCount' | 'readEvents'>
export async function currentCoordinates(cache: InboxCache | undefined, cut: Cut, range: CurrentRange, catalog: string | undefined) {
  const proof = cache && coordinates.get(cache)
  if (!proof) return 'cold'
  if (proof.catalog !== catalog) return 'directory'
  if (!range.stamp || range.startSeq === undefined || range.startSeq < cut.inheritedEventCount || range.startSeq > cut.end
    || [...range.legacy, ...range.takeover].some(r => (r.end ?? r.from) > cut.end) || proof.end > cut.end
    || proof.prefix !== prefix({ ...cut, ...range }, proof.end)) return 'scope'
  const selected: InboxItem[] = []
  if (range.state.focus) {
    if (!proof.focused || proof.focused.revision !== digest(range.state)) return 'scope'
    for (const { id, stateRevision } of proof.focused.pending) {
      const row = proof.rows.get(id)
      if (!row) return 'version'
      selected.push({ ...row, state: 'pending', stateRevision, focused: true })
    }
  }
  for (const entry of range.state.entries) if (entry.state === 'current') {
    const row = proof.rows.get(entry.itemId + '.' + entry.version)
    if (!row) return 'version'
    selected.push({ ...row, ...entry })
  }
  const order = (a: Original, b: Original) => (a.arrivalSeq ?? a.seq) - (b.arrivalSeq ?? b.seq) || (a.arrivalIndex ?? 0) - (b.arrivalIndex ?? 0)
  selected.sort(order)
  if (!selected.length || selected.some((row, i) => i && !order(selected[i - 1]!, row))) return 'version'
  // Only advance over events that cannot affect any selected original. A replay,
  // edit or cancellation goes through the complete queue and conflict fold.
  const prefixLengths: Prefix = { 'next-step': 0, 'next-turn': 0 }
  for (let seq = proof.end; seq < cut.end; seq += 512) {
    const batch = await cut.readEvents(seq, Math.min(seq + 512, cut.end))
    if (batch.some(event => relevant(event, prefixLengths) || proof.focused && record(event) && event.type === 'turn/end')) return 'delta'
  }
  return { selected, advance() {
    if (proof.end < cut.end && coordinates.get(cache) === proof) {
      coordinates.set(cache, { ...proof, end: cut.end, prefix: prefix({ ...cut, ...range }, cut.end) })
    }
  } }
}
