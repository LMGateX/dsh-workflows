import type { IndexBatch, IndexPlan } from '../controls/delivery-index-batch.js'
import { MAX_SOURCE_BYTES, handleFor, parseDeliveryMapping, type DeliveryMapping, type extractDelivery } from '../controls/delivery-map-source.js'
import { invalid } from '../controls/validation.js'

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

function label(value: unknown, limit = 512) {
  return value === null || typeof value === 'string' && value.length <= limit && !/[\u0000-\u001f\u007f]/u.test(value)
}

// Validate the bounded reply, not the source. No parsing or event replay on the host.
function matchesProjection(map: DeliveryMapping, { rows, hash, revision, progress }: Projection) {
  if (!Array.isArray(rows) || rows.length > 512 || !natural(revision) || typeof hash !== 'string'
    || !/^[a-f0-9]{64}$/u.test(hash)) return false
  const nodes = new Set<string>(), handles = new Set<string>()
  const counts = { completed: 0, blocked: 0, inProgress: 0 }
  let partial = map.mode === 'control'
  for (const row of rows) {
    if (row?.batch !== map.batch || row.workflowId !== map.workflowId
      || typeof row.node !== 'string' || !row.node || !label(row.node, 96) || nodes.has(row.node)
      || row.localTicketId !== handleFor(map, row.node) || handles.has(row.localTicketId)
      || !row.stage || !label(row.stage, 96) || !label(row.title) || !label(row.owner) || !label(row.reason, MAX_SOURCE_BYTES)) return false
    nodes.add(row.node)
    handles.add(row.localTicketId)
    if (row.status === 'reference') partial = true
    else if (map.mode === 'control') return false
    else if (row.status === 'completed' || row.status === 'blocked' || row.status === 'inProgress') counts[row.status]++
    else if (row.status !== 'idle') return false
  }
  return partial ? progress === null : progress?.completed === counts.completed
    && progress.inProgress === counts.inProgress && progress.blocked === counts.blocked
}

export function matches(input: ComputeInput, expectedEnd: number, result: ComputeOutput) {
  if (input.kind === 'delivery') {
    if (result?.kind === 'invalid-input') return typeof result.message === 'string' && result.message.length <= 160
    return result?.kind === 'delivery' && !!result.value && matchesProjection(input.mapping, result.value)
  }
  return result?.kind === input.kind && result.from === input.from && result.end === expectedEnd
    && result.offsets instanceof Uint32Array && result.offsets.length <= expectedEnd - input.from
}
