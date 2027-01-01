/** Opt-in, passive, local activation evidence. No message, assignment or step inference. */
import { createHash, randomUUID } from 'node:crypto'
import { waitForAbort } from './read-wait.js'
import { immutableDocumentParser, type VersionedStorage } from './versioned-storage.js'
import { boolean, boundedArray, ControlsError, freeze, id, increment, invalid, record, revision } from './validation.js'

export const RUN_RECEIPT_LIMIT = 128 // Per owner, not per activation or caller.
const PAGE_SIZE = 16

export interface RunReceiptScope {
  readonly ownerSessionId: string
  readonly parentSessionId: string
  readonly sessionId: string
  readonly policyRevision: number
}

export interface RunAuthority extends RunReceiptScope {
  readonly ownerCreatedAt: number
  readonly lineage: string
  readonly workspace: string
  readonly instance: string
  readonly modeEpoch: number
}

export interface RunEdge {
  readonly kind: 'start' | 'end'
  readonly sessionId: string
  readonly parentSessionId: string
  readonly runId: string
  readonly provider: string
  readonly outcome?: string
}

export interface RunReceipt {
  readonly runId: string
  readonly provider: string
  /** Commit sequence of the observed subagent/start and subagent/end, never turn numbers. */
  readonly start: number | null
  readonly end: number | null
  readonly outcome: string | null
  readonly conflict: boolean
}

interface Cursor { readonly scope: string; readonly sequence: number }
export interface RunReceiptQuery {
  readonly sessionId: string
  readonly runId?: string
  readonly after?: Cursor
  /** Join only observations already captured for this session. Never wait for a future end. */
  readonly wait?: boolean
}

export interface RunReceiptPage {
  readonly coverage: 'observed-only'
  readonly status: 'pending' | 'gap' | 'observed'
  readonly scope: RunReceiptScope
  readonly gaps: readonly string[]
  readonly rows: readonly RunReceipt[]
  readonly cursor: Cursor | null
  readonly more: boolean
}

interface Entry extends RunReceipt {
  readonly binding: string
  readonly mount: string
  readonly changed: number
}
interface Journal {
  readonly revision: number
  readonly retiredThrough: number
  readonly entries: readonly Entry[]
}

interface Access { readonly scope: RunAuthority; valid(): boolean }
interface Reader { readonly sessionId: string; readonly childCreatedAt?: number }
interface Port {
  epoch(): number
  capture(sessionId: string, owner?: string, reader?: Reader): ((signal?: AbortSignal) => Promise<Access | undefined>) | undefined
  open(name: string, parse: typeof parseRunJournal): Promise<VersionedStorage<Journal>>
}

function fingerprint(...values: unknown[]): string {
  return createHash('sha256').update(JSON.stringify(values)).digest('hex')
}

// Use an explicit order, not object enumeration or coincidental equality of session ids.
function binding(s: RunAuthority): string {
  return fingerprint(s.instance, s.workspace, s.policyRevision, s.modeEpoch, s.ownerSessionId, s.ownerCreatedAt,
    s.parentSessionId, s.sessionId, s.lineage)
}

const empty: Journal = freeze({ revision: 0, retiredThrough: 0, entries: [] })
export const parseRunJournal = immutableDocumentParser((raw): Journal => {
  const d = record(raw, 'run journal', ['revision', 'retiredThrough', 'entries'])
  const high = revision(d.revision, 'revision'), floor = revision(d.retiredThrough, 'retiredThrough')
  const keys = new Set<string>(), positions = new Set<number>()
  let last = floor
  function position(raw: unknown): number | null {
    if (raw === null) return null
    const n = revision(raw, 'observation sequence')
    if (!n || n > high || positions.has(n)) invalid('invalid run observation sequence')
    positions.add(n)
    return n
  }
  const entries = boundedArray(d.entries, 'run entries', RUN_RECEIPT_LIMIT).map(value => {
    const r = record(value, 'run entry', ['binding', 'mount', 'runId', 'provider', 'start', 'end', 'outcome', 'conflict', 'changed'])
    const key = id(r.binding, 'binding'), runId = id(r.runId, 'runId')
    if (!/^[a-f0-9]{64}$/u.test(key) || keys.has(key + runId)) invalid('invalid or repeated activation')
    keys.add(key + runId)
    const start = position(r.start), end = position(r.end)
    const outcome = r.outcome === null ? null : id(r.outcome, 'outcome')
    const conflict = boolean(r.conflict, 'conflict'), changed = revision(r.changed, 'changed')
    const newest = Math.max(start ?? 0, end ?? 0)
    if (!newest || (end === null) !== (outcome === null) || changed <= last
        || (conflict ? changed <= newest : changed !== newest)) invalid('inconsistent run evidence')
    if (conflict) position(changed)
    last = changed
    return { binding: key, runId, provider: id(r.provider, 'provider'), mount: id(r.mount, 'mount'),
      start, end, outcome, conflict, changed }
  })
  if (last !== high || !entries.length && high !== 0) invalid('inconsistent journal boundary')
  // Retention removes whole runs. Older starts for long-lived retained runs are still legitimate.
  if (floor && (positions.has(floor) || entries.length !== RUN_RECEIPT_LIMIT)) invalid('invalid retirement boundary')
  if ([...positions].filter(n => n > floor).length !== high - floor) invalid('missing run observations')
  return freeze({ revision: high, retiredThrough: floor, entries })
})

function append(old: Journal, key: string, mount: string, event: RunEdge): Journal {
  const row = old.entries.find(r => r.binding === key && r.runId === event.runId)
  if (row?.conflict) return old
  const end = event.kind === 'end'
  const conflict = !!row && (row.provider !== event.provider || (end && row.end !== null && row.outcome !== event.outcome))
  if (row && !conflict && (end ? row.end : row.start) !== null) return old
  const changed = increment(old.revision)
  const first = row ?? { binding: key, mount, runId: event.runId, provider: event.provider,
    start: null, end: null, outcome: null, conflict: false }
  const delta = conflict ? { conflict: true } : end ? { end: changed, outcome: event.outcome! } : { start: changed }
  const entries = old.entries.filter(entry => entry !== row)
  entries.push({ ...first, ...delta, changed })
  const retiredThrough = entries.length > RUN_RECEIPT_LIMIT ? entries.shift()!.changed : old.retiredThrough
  return parseRunJournal({ revision: changed, retiredThrough, entries })
}

function query(input: unknown): RunReceiptQuery {
  const q = record(input, 'receipt query', ['sessionId', 'runId', 'after', 'wait'])
  const c = q.after === undefined ? undefined : record(q.after, 'cursor', ['scope', 'sequence'])
  return { sessionId: id(q.sessionId, 'sessionId'),
    ...(q.runId === undefined ? {} : { runId: id(q.runId, 'runId') }),
    ...(c ? { after: { scope: id(c.scope, 'scope'), sequence: revision(c.sequence, 'sequence') } } : {}),
    ...(q.wait === undefined ? {} : { wait: boolean(q.wait, 'wait') }) }
}

interface Flight { pending?: Promise<void>; readers: number; generation: number }

/** One mount. Capture the cut synchronously, before any identity or storage await. */
export class RunReceipts {
  private readonly mount = randomUUID()
  private readonly flights = new Map<string, Flight>()
  private readonly gaps = new Set<string>()
  private overflow = false
  private gapEpoch = -1

  constructor(private readonly ports: Port) {}

  private flight(child: string): Flight {
    const f = this.flights.get(child) ?? { readers: 0, generation: 0 }
    this.flights.set(child, f)
    return f
  }

  private release(child: string, flight: Flight) {
    if (!flight.pending && !flight.readers) this.flights.delete(child)
  }

  private miss(child: string, epoch: number) {
    if (epoch !== this.ports.epoch()) return
    if (this.gapEpoch !== epoch) { this.gapEpoch = epoch; this.overflow = false; this.gaps.clear() }
    if (this.gaps.size >= RUN_RECEIPT_LIMIT) this.overflow = true
    else this.gaps.add(child)
  }

  private open(s: RunAuthority) {
    const name = 'run_receipts_' + fingerprint(s.instance, s.ownerSessionId, s.ownerCreatedAt).slice(0, 48)
    return this.ports.open(name, parseRunJournal)
  }

  observe(input: RunEdge): Promise<void> {
    const child = id(input.sessionId, 'sessionId'), epoch = this.ports.epoch()
    const resolve = this.ports.capture(child)
    if (!resolve) return Promise.resolve()
    let edge: RunEdge
    try {
      if (input.kind !== 'start' && input.kind !== 'end') invalid('not a lifecycle edge')
      edge = { kind: input.kind, sessionId: child,
        parentSessionId: id(input.parentSessionId, 'parentSessionId'), provider: id(input.provider, 'provider'),
        runId: id(input.runId, 'runId'), ...(input.kind === 'end' ? { outcome: id(input.outcome, 'outcome') } : {}) }
    } catch { this.miss(child, epoch); return Promise.resolve() }
    const f = this.flight(child)
    f.generation++
    const work = async () => {
      if (this.ports.epoch() !== epoch) return this.miss(child, epoch)
      const access = await resolve()
      if (!access || access.scope.parentSessionId !== edge.parentSessionId) return this.miss(child, epoch)
      const { scope } = access
      const valid = () => this.ports.epoch() === epoch && access.valid()
      if (!valid()) return this.miss(child, epoch)
      const store = await this.open(scope)
      for (let attempt = 0; attempt < 32; attempt++) {
        const raw = await store.read()
        const old = raw === undefined ? empty : parseRunJournal(raw)
        const next = append(old, binding(scope), this.mount, edge)
        if (!valid()) return this.miss(child, epoch)
        if (next === old || await store.compareAndSwap(old.revision, next)) return
      }
      this.miss(child, epoch)
    }
    // Failures stay local: never reject a native event, retry an uncertain write or alter S.
    const task = (f.pending ?? Promise.resolve()).then(work).catch(() => this.miss(child, epoch))
    f.pending = task
    void task.then(() => {
      if (f.pending === task) delete f.pending
      this.release(child, f)
    })
    return task
  }

  async read(owner: string, input: RunReceiptQuery, signal: AbortSignal,
             authorize?: () => Promise<void>, reader?: Reader): Promise<RunReceiptPage> {
    const q = query(input), child = q.sessionId
    signal.throwIfAborted()
    const resolve = this.ports.capture(child, owner, reader)
    if (!resolve) throw new ControlsError('access-denied', 'run receipts unavailable')
    const epoch = this.ports.epoch(), f = this.flight(child), { generation, pending } = f
    f.readers++
    try {
      signal.throwIfAborted()
      if (authorize) await authorize()
      const access = await resolve(signal)
      signal.throwIfAborted()
      if (!access || access.scope.ownerSessionId !== owner || !access.valid()
          || reader !== undefined && reader.sessionId !== child && reader.sessionId !== access.scope.parentSessionId) {
        throw new ControlsError('access-denied', 'run receipts unavailable')
      }
      const { ownerSessionId, parentSessionId, sessionId, policyRevision } = access.scope
      const scope = { ownerSessionId, parentSessionId, sessionId, policyRevision }
      const key = binding(access.scope), token = fingerprint(this.mount, key, q.runId ?? null)
      const valid = () => {
        signal.throwIfAborted()
        if (this.ports.epoch() !== epoch || !access.valid()) {
          throw new ControlsError('access-denied', 'run receipt scope changed')
        }
      }
      const incomplete = (status: 'pending' | 'gap', reason: string): RunReceiptPage => {
        valid()
        return freeze({ coverage: 'observed-only', scope, status, gaps: [reason], rows: [], cursor: null, more: false })
      }
      valid()
      if (q.after && q.after.scope !== token) throw new ControlsError('revision-conflict', 'different receipt scope')
      if (pending && q.wait) await waitForAbort(signal, () => pending)
      valid()
      if (pending && !q.wait || generation !== f.generation) return incomplete('pending', 'observing')
      let doc: Journal
      try {
        const store = await waitForAbort(signal, () => this.open(access.scope))
        valid()
        const raw = await waitForAbort(signal, () => store.read())
        doc = raw === undefined ? empty : parseRunJournal(raw)
      } catch { return incomplete('gap', 'storage-unavailable') }
      if (authorize) await authorize()
      valid()
      if (generation !== f.generation) return incomplete('pending', 'changed-during-read')
      const after = q.after?.sequence ?? 0
      if (after > doc.revision) return incomplete('gap', 'history-unavailable')
      const gaps = new Set<string>()
      if (this.gapEpoch === epoch && (this.overflow || this.gaps.has(child))) gaps.add('observation-unavailable')
      // A newer cursor cannot vouch for deduplication of a previously evicted run.
      if (doc.retiredThrough > 0) gaps.add('retention')
      const all = doc.entries.filter(e => e.binding === key && (q.runId === undefined || e.runId === q.runId))
      if (!all.length) gaps.add('no-evidence')
      if (all.some(r => r.mount !== this.mount)) gaps.add('mount-boundary')
      const selected = all.filter(r => r.changed > after)
      const page = selected.slice(0, PAGE_SIZE), more = page.length < selected.length
      // The compact reader must not lose an outstanding contradiction on a quiet delta.
      for (const r of reader === undefined ? page : all) {
        if (reader !== undefined && r.outcome && !stopReasons.has(r.outcome)) gaps.add('unknown-outcome')
        if (r.conflict) gaps.add('conflict')
        if (r.start === null) gaps.add('missing-start')
        else if (r.end !== null && r.end < r.start) gaps.add('end-before-start')
      }
      const rows = page.map(r => {
        return { runId: r.runId, provider: r.provider, start: r.start, end: r.end,
          outcome: r.conflict ? null : r.outcome, conflict: r.conflict }
      })
      // Operator cuts keep their original high-water mark. A filtered reader may
      // advance only past an actual matching change, never another target’s traffic.
      const sequence = more || reader !== undefined ? page.at(-1)?.changed ?? after : doc.revision
      const cursor = { scope: token, sequence }
      return freeze({ coverage: 'observed-only', scope, status: gaps.size ? 'gap' : 'observed',
        gaps: [...gaps], rows, cursor, more })
    } finally {
      f.readers--
      this.release(child, f)
    }
  }
}

const stopReasons = new Set(['completed', 'aborted', 'error', 'max-tokens', 'refusal'])

/** One short-lived, host-authorized reader. Never expose a shared owner sequence,
 * even through cursor churn. Locators are bounded and local to this grant. */
export class RunReceiptView {
  private readonly locators = new Map<string, Cursor>()

  private locate(cut: Cursor): string {
    for (const [token, saved] of this.locators) {
      if (saved.scope === cut.scope && saved.sequence === cut.sequence) return token
    }
    if (this.locators.size >= RUN_RECEIPT_LIMIT) this.locators.delete(this.locators.keys().next().value!)
    const token = randomUUID()
    this.locators.set(token, cut)
    return token
  }

  async read(receipts: RunReceipts, owner: string, reader: Reader, input: unknown, signal: AbortSignal,
             authorize: () => Promise<void>) {
    const { after, ...filters } = record(input, 'receipt query', ['sessionId', 'runId', 'after', 'wait'])
    const cut = after === undefined ? undefined : this.locators.get(id(after, 'after'))
    if (after !== undefined && !cut) invalid('unknown receipt cursor')
    const q = query({ ...filters, ...(cut && { after: cut }) })
    const page = await receipts.read(owner, q, signal, authorize, reader)
    signal.throwIfAborted()
    const rows = page.rows.map(row => ({ runId: row.runId, started: row.start !== null, ended: row.end !== null,
      outcome: row.outcome && stopReasons.has(row.outcome) ? row.outcome : null, conflict: row.conflict }))
    return { sessionId: q.sessionId, coverage: page.coverage, status: page.status, gaps: [...page.gaps],
      rows, cursor: page.cursor ? this.locate(page.cursor) : null, more: page.more }
  }
}
