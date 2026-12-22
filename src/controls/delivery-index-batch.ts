/** Private event classes: 0 inert, 1 step/start, 2 turn/end, 3 state barrier
 * (catalog, splice or user append). No message, identity or log reader crosses. */
export interface IndexBatch {
  kind: 'inbox-index'
  codes: Uint8Array
  from: number
  intervals: readonly { from: number; end: number }[]
  startSeq: number
  closed: boolean
}

export interface IndexPlan {
  kind: 'inbox-index'
  from: number
  end: number
  offsets: Uint32Array
}

/** Compute an ordered sparse replay. Preserve the first blind event after
 * every possible in-flight change, including an otherwise inert event. */
export function indexBatch({ codes, from, intervals, startSeq, closed }: IndexBatch): IndexPlan {
  const ranges = [...intervals].sort((a, b) => a.from - b.from)
  const offsets = new Uint32Array(codes.length)
  let count = 0, r = 0, until = from, blind = false
  let step = true, turns = 2
  for (let i = 0; i < codes.length; i++) {
    const seq = from + i, code = codes[i]
    while (r < ranges.length && ranges[r]!.from <= seq) until = Math.max(until, ranges[r++]!.end)
    const gap: boolean = !blind && seq >= until && (closed || seq < startSeq)
    // A step drains claims. One turn drains entries and moves interrupted
    // claims; a second drains that interrupted set. Only barriers add claims.
    if (code === 3) { step = true; turns = 2 }
    else if (code === 1 && step) step = false
    else if (code === 2 && turns) { step = false; turns-- }
    else if (!gap) continue
    offsets[count++] = i
    blind = code === 3 || code === 1 ? false : blind || gap
  }
  return { kind: 'inbox-index', from, end: from + codes.length, offsets: offsets.slice(0, count) }
}
