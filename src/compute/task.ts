import type { IndexBatch, IndexPlan } from '../controls/delivery-index-batch.js'

// The scheduler only handles owned, bounded messages. Never spread caller objects
// into a worker payload: structural typing permits additional, private fields.
export type ComputeInput = IndexBatch
export type ComputeOutput = IndexPlan

function natural(value: number) { return Number.isSafeInteger(value) && value >= 0 }

export function take({ kind, codes, from, intervals, startSeq, closed }: ComputeInput): ComputeInput {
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

export function matches(input: ComputeInput, expectedEnd: number, result: ComputeOutput) {
  return result?.kind === input.kind && result.from === input.from && result.end === expectedEnd
    && result.offsets instanceof Uint32Array && result.offsets.length <= expectedEnd - input.from
}
