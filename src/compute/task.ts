import type { IndexBatch, IndexPlan } from '../controls/delivery-index-batch.js'
import { MAX_SOURCE_BYTES, handleFor, legacyProjection, parseDeliveryMapping, pauseRules,
  type DeliveryMapping, type extractDelivery } from '../controls/delivery-map-source.js'
import { segment } from '../controls/delivery-projection.js'
import { array, invalid, record } from '../controls/validation.js'

// The scheduler only handles owned, bounded messages. Never spread caller objects
// into a worker payload: structural typing permits additional, private fields.
interface DeliveryTask { kind: 'delivery'; text: string; mapping: DeliveryMapping; legacyPause: boolean }
export type Projection = ReturnType<typeof extractDelivery>
export type ComputeInput = IndexBatch | DeliveryTask
export type ComputeOutput = IndexPlan | { kind: 'delivery'; value: Projection }
  | { kind: 'invalid-input'; message: string }

function natural(value: number) { return Number.isSafeInteger(value) && value >= 0 }

export function take(input: ComputeInput): ComputeInput {
  if (input.kind === 'delivery') {
    const { text, mapping, legacyPause } = input
    if (typeof text !== 'string' || typeof legacyPause !== 'boolean' || text.length > MAX_SOURCE_BYTES
      || Buffer.byteLength(text) > MAX_SOURCE_BYTES) invalid('invalid delivery input')
    return { kind: 'delivery', text, mapping: parseDeliveryMapping(mapping), legacyPause }
  }
  const { kind, codes, from, intervals, startSeq, closed } = input
  if (kind !== 'inbox-index' || !(codes instanceof Uint8Array) || !(codes.buffer instanceof ArrayBuffer)
    || !codes.length || codes.length > 65536 || codes.buffer.byteLength !== codes.length || ('resizable' in codes.buffer && codes.buffer.resizable)
    || !natural(from) || !natural(from + codes.length) || !natural(startSeq) || !Array.isArray(intervals)
    || intervals.length > 4096 || typeof closed !== 'boolean') throw new Error('invalid-compute-input')
  const ranges = []
  for (const { from, end } of intervals) {
    if (!natural(from) || !natural(end) || from > end) throw new Error('invalid-compute-range')
    ranges.push({ from, end })
  }
  return { kind, from, startSeq, closed, intervals: ranges, codes: new Uint8Array(structuredClone(codes.buffer, { transfer: [codes.buffer] })) }
}

function label(value: unknown, limit: number | null) {
  return value === null || limit !== null && typeof value === 'string' && value.length <= limit && !/[\u0000-\u001f\u007f]/u.test(value)
}

type Row = Projection['rows'][number]

// Tables report the last event. An overlay may keep an earlier phase, whereas
// an explicit non-overlay stage always decides the phase of a valid row.
function tableRules(map: Extract<DeliveryMapping, { occupancy: unknown }>, legacy: boolean) {
  const { acquire, retain, release, idle, overlay } = map.occupancy
  const stream = map.display.stage.includes('[].')
  const pause = pauseRules(map, legacy)
  const active = new Set([...acquire, ...retain])
  // Old implicit hold terms can occur in any class, even release. A later
  // start restores the base phase, not a lift of the outstanding hold.
  const declared = new Set(Object.values(map.occupancy).flat())
  const holds = new Set(pause.start.filter(stage => declared.has(stage)))
  function accepts({ stage, status }: Row) {
    const keepsPhase = stream && overlay.includes(stage)
    if (status === 'completed') return release.includes(stage) || keepsPhase && release.length > 0
    const running = active.has(stage) || keepsPhase && active.size > 0
    const waiting = idle.includes(stage) || keepsPhase && idle.length > 0
    if (status === 'blocked') return (running || waiting) && (holds.has(stage) || stream && holds.size > 0)
    if (holds.has(stage)) return false
    return status === 'idle' && waiting || status === 'inProgress' && running
  }
  return { fields: map.display, accepts }
}

// Grouped logs report the retained base stage, not the last event. Without a
// base, only a live hold can turn a reference into a classified node.
function replyRules({ mapping: map, legacyPause }: DeliveryTask) {
  if ('occupancy' in map) return tableRules(map, legacyPause)
  const fields = map.mode === 'control' ? legacyProjection : map.projection
  const actions = new Map(Object.entries(fields.states).flatMap(([action, terms]) => terms.map(term => [term, action] as const)))
  function accepts({ stage, status, reason, title }: Row) {
    const action = actions.get(stage)
    if (!action || title !== null && !fields.states.label.length) return false
    const held = action === 'hold' || fields.states.hold.length > 0 && (action === 'idle' || action === 'inProgress')
    if (map.mode === 'control') return status === 'reference' && (reason ? held : action !== 'hold')
    if (status === 'blocked') return held && !!reason
    if (action === 'hold' || reason !== null) return false
    return action === 'completed' || action === 'idle' || action === 'inProgress' ? status === action : status === 'reference'
  }
  return { fields, accepts }
}

// Validate the bounded reply, not the source. No parsing or event replay on the host.
function matchesProjection(input: DeliveryTask, value: Projection) {
  const map = input.mapping
  record(value, 'projection', ['rows', 'hash', 'revision', 'progress'])
  const { rows, hash, revision, progress } = value
  if (!Array.isArray(rows) || rows.length > 512 || !natural(revision) || typeof hash !== 'string'
    || !/^[a-f0-9]{64}$/u.test(hash)) return false
  // Only grouped mappings can describe zero publications (and therefore zero rows).
  if ('projection' in map) {
    if ((revision === 0) !== (rows.length === 0)) return false
  } else if (!revision || !rows.length) return false
  if (!('handles' in map) && revision > 4096) return false
  array(rows, 'projection rows')
  const { fields, accepts } = replyRules(input)
  const nodes = new Set<string>(), handles = new Set<string>()
  const counts = { completed: 0, blocked: 0, inProgress: 0 }
  let partial = map.mode === 'control'
  for (const row of rows) {
    record(row, 'projection row', ['batch', 'workflowId', 'node', 'localTicketId', 'stage', 'status', 'title', 'owner', 'reason'])
    if (row.batch !== map.batch || row.workflowId !== map.workflowId
      || nodes.has(segment(row.node))
      || row.localTicketId !== handleFor(map, row.node) || handles.has(row.localTicketId)
      || !accepts(row)
      || !label(row.title, fields.title ? 512 : null) || !label(row.owner, fields.owner ? 512 : null)) return false
    // A pause can synthesize a reason from references even without a reason selector.
    const reasonLimit = row.status === 'blocked' || map.mode === 'control' ? MAX_SOURCE_BYTES
      : 'display' in map && fields.reason ? 512 : null
    if (!label(row.reason, reasonLimit)) return false
    nodes.add(row.node)
    handles.add(row.localTicketId)
    if (row.status === 'reference') partial = true
    else if (row.status !== 'idle') counts[row.status]++
  }
  if ('handles' in map && Object.keys(map.handles).some(node => !nodes.has(node))) return false
  if (partial) return progress === null
  record(progress, 'projection counts', Object.keys(counts))
  return progress?.completed === counts.completed
    && progress.inProgress === counts.inProgress && progress.blocked === counts.blocked
}

export function matches(input: ComputeInput, expectedEnd: number, result: ComputeOutput) {
  if (input.kind === 'delivery') {
    try {
      if (result?.kind === 'invalid-input') {
        record(result, 'delivery error', ['kind', 'message'])
        return typeof result.message === 'string' && /^[a-zA-Z0-9 ._-]{1,160}$/u.test(result.message)
      }
      record(result, 'delivery reply', ['kind', 'value'])
      return result.kind === 'delivery' && matchesProjection(input, result.value)
    } catch {
      // A malformed worker reply fails the job, not the host's message handler.
      return false
    }
  }
  return result?.kind === input.kind && result.from === input.from && result.end === expectedEnd
    && result.offsets instanceof Uint32Array && result.offsets.length <= expectedEnd - input.from
}
