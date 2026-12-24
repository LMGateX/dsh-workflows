import { digest, natural, record } from './delivery-inbox-source.js'

export type Mode = 'archive' | 'restore' | 'allow' | 'auto'
export interface Key { itemId: string; version: string }
export interface Row extends Key {
  seq: number
  revision: number
  operationId?: string
  progress?: { count: number; rounds: number; end: number; proof: string }
  status: 'protected' | 'ready' | 'applied' | 'conflict'
  reason?: string
}
export interface Batch {
  batchId: string
  requestHash: string
  scope: string
  operationId: string
  mode: Mode
  reason: string
  end: number
  rows: Row[]
}
export interface ArchiveState { batches: Batch[]; enabledFor?: string }

export const token = (x: unknown): x is string => typeof x === 'string' && /^[A-Za-z0-9_-]{43}$/.test(x)
export const text = (x: unknown): x is string => typeof x === 'string' && !!x && x.length <= 256 && x.trim() === x && !x.includes('\0')
export const only = (v: object, ...keys: string[]) => Object.keys(v).every(k => keys.includes(k))
export const key = (v: Key) => v.itemId + '.' + v.version

export function latest(archive?: ArchiveState) {
  const marks = new Map<string, { batch: Batch; row: Row }>()
  for (const batch of archive?.batches ?? []) for (const row of batch.rows) {
    if (row.status !== 'applied') continue
    const prior = marks.get(key(row))
    if (!prior || prior.row.revision < row.revision || prior.row.revision === row.revision && prior.batch.mode === 'allow')
      marks.set(key(row), { batch, row })
  }
  return marks
}

export function summary(batch: Batch) {
  const { rows, batchId, mode, reason } = batch
  const count = (status: Row['status']) => rows.filter(r => r.status === status).length
  return { batchId, mode, reason, total: rows.length, protected: count('protected'), applied: count('applied'),
    conflicts: count('conflict'), remaining: count('ready') }
}

// Bind the immutable selection, including protection decisions, independently of commit progress.
export function freezeBatch(batch: Omit<Batch, 'batchId'>): Batch {
  const { requestHash, scope, mode, reason, operationId, end } = batch
  const selection = batch.rows.map(row => [row.itemId, row.version, row.revision, row.seq,
    row.status === 'protected' ? row.reason : null])
  return { ...batch, batchId: digest([requestHash, scope, mode, reason, operationId, end, selection]) }
}

export function progressAt(batchId: string, row: Key, count: number, rounds: number, end: number) {
  return { count, rounds, end, proof: digest([batchId, key(row), count, rounds, end]) }
}

export function threshold(progress: NonNullable<Row['progress']>) {
  return progress.count >= 5 && progress.rounds >= 3
}

const manual = (x: unknown) => x === 'archive' || x === 'restore' || x === 'allow'
const reasons = ['current', 'revision-limit', 'uncertain', 'return', 'abnormal', 'unavailable',
  'changed', 'focused', 'retained', 'ineligible', 'allowed']

export function validateArchive(value: unknown): value is ArchiveState {
  if (!record(value) || !only(value, 'batches', 'enabledFor') || !Array.isArray(value.batches)
    || 'enabledFor' in value && !token(value.enabledFor)) return false
  let permitted = value.enabledFor === undefined
  const ids = new Set<string>()
  const eligible = new Map<string, number>()
  for (const batch of value.batches) {
    if (!record(batch) || !only(batch, 'batchId', 'requestHash', 'scope', 'operationId', 'mode', 'reason', 'end', 'rows')
      || !token(batch.requestHash) || !token(batch.batchId) || ids.has(batch.batchId) || !token(batch.scope) || !text(batch.operationId)
      || !manual(batch.mode) && batch.mode !== 'auto' || !text(batch.reason) || !natural(batch.end)
      || !Array.isArray(batch.rows)) return false
    ids.add(batch.batchId)
    const items = new Set<string>()
    for (const r of batch.rows) {
      if (!record(r) || !only(r, 'itemId', 'version', 'seq', 'revision', 'operationId', 'status', 'reason', 'progress')
        || 'progress' in r && (batch.mode !== 'allow' || r.status !== 'applied' || !record(r.progress)
          || !only(r.progress, 'count', 'rounds', 'end', 'proof') || !natural(r.progress.count) || !natural(r.progress.rounds)
          || !natural(r.progress.end) || r.progress.end < batch.end || !r.progress.rounds || r.progress.rounds > r.progress.count)
        || !token(r.itemId) || items.has(r.itemId) || !token(r.version) || !natural(r.revision)
        || !natural(r.seq) || r.seq >= batch.end || !['ready', 'protected', 'applied', 'conflict'].some(s => s === r.status)
        || (r.status === 'applied' || r.status === 'conflict' ? !text(r.operationId) : 'operationId' in r)
        || (r.status === 'protected' || r.status === 'conflict' ? !reasons.some(s => s === r.reason) : 'reason' in r)
        || batch.mode === 'auto' && (r.status !== 'applied' || r.operationId !== batch.operationId)) return false
      const row = r as unknown as Row
      const ref = batch.scope + key(row)
      if (batch.mode === 'allow' && r.status === 'applied') {
        if (r.revision !== 0) return false
        if (batch.scope === value.enabledFor) permitted = true
        if (row.progress) {
          const { count, rounds, end, proof } = row.progress
          if (progressAt(batch.batchId, row, count, rounds, end).proof !== proof) return false
          if (threshold(row.progress)) eligible.set(ref, end)
        }
      }
      if (batch.mode === 'auto') {
        const end = eligible.get(ref)
        if (r.revision !== 0 || end === undefined || end > batch.end) return false
        eligible.delete(ref)
      }
      items.add(r.itemId)
    }
    if (freezeBatch(batch as unknown as Batch).batchId !== batch.batchId) return false
  }
  return permitted
}

const header = ['schemaVersion', 'representationVersion', 'kind', 'operationId', 'action']
type Receipt = { schemaVersion: 2; representationVersion: 2; kind: 'receipt'; operationId: string } & (
  { action: 'archivePreview' | 'archiveCommit' } & ReturnType<typeof summary> | { action: 'archiveAuto'; enabled: boolean; scope: string })

export function parseArchiveReceipt(value: unknown, operationId: string): Receipt {
  if (!record(value) || value.schemaVersion !== 2 || value.representationVersion !== 2 || value.kind !== 'receipt'
    || !text(operationId) || value.operationId !== operationId) throw new Error('invalid-receipt')
  if (value.action === 'archiveAuto') {
    if (!only(value, ...header, 'enabled', 'scope') || !token(value.scope) || typeof value.enabled !== 'boolean') throw new Error('invalid-receipt')
  } else if (!only(value, ...header, 'batchId', 'mode', 'reason', 'total', 'protected', 'applied', 'conflicts', 'remaining')
    || value.action !== 'archivePreview' && value.action !== 'archiveCommit' || !token(value.batchId)
    || !manual(value.mode) || !text(value.reason) || !natural(value.total) || !natural(value.protected)
    || !natural(value.applied) || !natural(value.conflicts) || !natural(value.remaining)
    || value.total !== value.protected + value.applied + value.conflicts + value.remaining
    || value.action === 'archivePreview' && (value.applied || value.conflicts)) throw new Error('invalid-receipt')
  return { ...value } as Receipt
}

export function archiveRevisions(archive: ArchiveState) {
  return archive.batches.flatMap(batch => batch.mode === 'allow' ? [] : batch.rows.flatMap(row =>
    row.status === 'applied' ? [{ itemId: row.itemId, version: row.version, stateRevision: row.revision + 1,
      operationId: row.operationId! }] : []))
}
