import { ControlsError, boundedArray, freeze, id, increment, invalid, record, revision } from './validation.js'
import { immutableDocumentParser, type VersionedStorage } from './versioned-storage.js'
import type { InstrumentInstance } from './state.js'
import type { DeliverySourceReader } from './delivery-map.js'
import { digest } from './delivery-map-source.js'
import { extractDecisions, parseMapping, type DecisionMapping, type DecisionMapRow } from './decision-map-source.js'
export type { DecisionMapping, DecisionMapRow } from './decision-map-source.js'

interface Source {
  readonly workflowId: string; readonly source: string; readonly revision: number | null; readonly hash: string | null
  readonly status: 'current' | 'stale' | 'unavailable'; readonly readAt: number | null
}
export interface DecisionMapView {
  readonly configuration: number; readonly sources: readonly Source[]; readonly rows: readonly DecisionMapRow[]; readonly pending: number | null
}
type Receipt = { operationId: string; hash: string }
type Session = { key: string; bindings: readonly DecisionMapping[]; receipts: readonly Receipt[] }
type Barrier = { key: string; root: string; revision: number; hash: string; marks: readonly import('./decision-map-source.js').Mark[] }
type Document = { schemaVersion: 1; revision: number; key: string; sessions: readonly Session[]; barriers: readonly Barrier[] }
const barrierKey = (mapping: DecisionMapping) => digest(JSON.stringify([mapping.source, mapping.section]))
const conflict = (): never => { throw new ControlsError('revision-conflict', 'decision source or configuration changed; read mapped again') }
const parse = immutableDocumentParser<Document>(value => {
  const raw = record(value, 'decision bindings', ['schemaVersion', 'key', 'revision', 'sessions', 'barriers'])
  if (raw.schemaVersion !== 1) invalid('unsupported decision bindings')
  const sessions = boundedArray(raw.sessions, 'sessions', 256).map(item => {
    const session = record(item, 'session', ['key', 'bindings', 'receipts'])
    const bindings = boundedArray(session.bindings, 'bindings', 8).map(parseMapping)
    const receipts = boundedArray(session.receipts, 'receipts', 4096).map(entry => {
      const r = record(entry, 'receipt', ['operationId', 'hash'])
      return { operationId: id(r.operationId, 'operationId'), hash: id(r.hash, 'hash') }
    })
    if (new Set(receipts.map(r => r.operationId)).size !== receipts.length || new Set(bindings.map(b => b.workflowId)).size !== bindings.length
        || new Set(bindings.map(b => JSON.stringify([b.source, b.section]))).size !== bindings.length) invalid('duplicate decision binding or receipt')
    return { key: id(session.key, 'session key'), bindings, receipts }
  })
  if (new Set(sessions.map(s => s.key)).size !== sessions.length) invalid('duplicate decision scope')
  const barriers = boundedArray(raw.barriers, 'barriers', 256).map(item => {
    const b = record(item, 'barrier', ['key', 'root', 'revision', 'hash', 'marks'])
    const marks = boundedArray(b.marks, 'marks', 256).map(entry => {
      const mark = record(entry, 'question mark', ['key', 'length', 'hash'])
      return { key: id(mark.key, 'key'), hash: id(mark.hash, 'hash'), length: revision(mark.length, 'length') }
    })
    if (new Set(marks.map(m => m.key)).size !== marks.length) invalid('duplicate question watermark')
    return { key: id(b.key, 'key'), root: id(b.root, 'root'), hash: id(b.hash, 'hash'), revision: revision(b.revision, 'revision'), marks }
  })
  const keys = new Set(barriers.map(b => b.key))
  if (keys.size !== barriers.length || sessions.some(s => s.bindings.some(m => !keys.has(barrierKey(m))))) invalid('inconsistent source watermarks')
  return freeze({ schemaVersion: 1 as const, revision: revision(raw.revision, 'revision'), key: id(raw.key, 'workspace key'), sessions, barriers })
})

export async function openDecisionMap(instance: InstrumentInstance,
  open: <T extends { revision: number }>(suffix: string, parse: (raw: unknown) => T) => Promise<VersionedStorage<T>>,
  read: DeliverySourceReader, signal: AbortSignal) {
  const key = digest(instance.controlWorkspaceId), scope = digest(JSON.stringify([instance.instrumentInstanceId, instance.ownerSessionId]))
  const store = await open('decision_map_' + key.slice(0, 40), parse)
  const initial = await store.read()
  signal.throwIfAborted()
  let doc: Document = initial === undefined ? { schemaVersion: 1, key, revision: 0, sessions: [], barriers: [] } : parse(initial)
  if (doc.key !== key) throw new ControlsError('invalid-state', 'wrong decision map scope')
  const session = (): Session => doc.sessions.find(s => s.key === scope) ?? { key: scope, bindings: [], receipts: [] }
  async function verify(snapshot: Document) {
    const latest = await store.read()
    signal.throwIfAborted()
    if (doc !== snapshot || (latest === undefined ? 0 : parse(latest).revision) !== snapshot.revision) conflict()
  }
  async function commit(snapshot: Document, next: Document) {
    signal.throwIfAborted()
    if (doc !== snapshot || !await store.compareAndSwap(snapshot.revision, next)) conflict()
    doc = next
  }
  // An explicit handoff binds independently, but cannot escape an observed source watermark.
  async function load(mapping: DecisionMapping, barriers: Barrier[]) {
    const { root, text } = await read(instance, mapping.source, signal)
    signal.throwIfAborted()
    const key = barrierKey(mapping), old = barriers.find(b => b.key === key)
    const { revision, hash, marks, rows, diverged } = extractDecisions(text, mapping, old?.marks ?? [])
    const stale = diverged || !!old && (old.root !== digest(root) || old.revision > revision || old.revision === revision && old.hash !== hash)
    if (!stale && old?.revision !== revision) {
      const next = { key, root: digest(root), revision, hash, marks }
      if (old) barriers[barriers.indexOf(old)] = next
      else barriers.push(next)
    }
    return { revision, hash, rows, stale }
  }
  async function apply(request: unknown, authorize: () => Promise<void>) {
    const input = record(request, 'decision map request')
    const action = input.action
    if (action !== 'map' && action !== 'unmap') invalid('expected map or unmap')
    record(input, 'decision map request', ['action', 'operationId', 'expectedRevision', action === 'map' ? 'mapping' : 'workflowId'])
    const operationId = id(input.operationId, 'operationId'), expected = revision(input.expectedRevision, 'expectedRevision')
    const mapping = action === 'map' ? parseMapping(input.mapping) : undefined
    const workflowId = mapping?.workflowId ?? id(input.workflowId, 'workflowId')
    const hash = digest(JSON.stringify([action, expected, workflowId, mapping]))
    const snapshot = doc, { receipts, bindings } = session()
    const prior = receipts.findIndex(r => r.operationId === operationId)
    await authorize()
    await verify(snapshot)
    if (prior >= 0) {
      if (receipts[prior]!.hash !== hash) throw new ControlsError('operation-conflict', 'decision map operationId already used')
      return { action, operationId, appliedRevision: prior + 1, configuration: receipts.length, replayed: true }
    }
    if (expected !== receipts.length) conflict()
    const old = bindings.find(b => b.workflowId === workflowId)
    const updated = bindings.filter(b => b !== old), barriers = [...doc.barriers]
    if (mapping) {
      if (old && JSON.stringify(old) !== JSON.stringify(mapping)) conflict()
      if ((await load(mapping, barriers)).stale) conflict()
      updated.push(mapping)
    } else if (!old) conflict()
    const next = { key: scope, bindings: updated, receipts: [...receipts, { operationId, hash }] }
    const candidate = parse({ ...doc, barriers, revision: increment(doc.revision), sessions: [...doc.sessions.filter(s => s.key !== scope), next] })
    await authorize()
    await commit(snapshot, candidate)
    return { action, operationId, appliedRevision: next.receipts.length, configuration: next.receipts.length, replayed: false }
  }
  async function view(): Promise<DecisionMapView | undefined> {
    const snapshot = doc, { bindings, receipts } = session()
    await verify(snapshot)
    if (!bindings.length) return undefined
    const sources: Source[] = [], rows: DecisionMapRow[] = []
    const barriers = [...doc.barriers]
    for (const mapping of bindings) {
      const { workflowId, source } = mapping
      try {
        const current = await load(mapping, barriers)
        if (current.stale) {
          sources.push({ workflowId, source, revision: current.revision, hash: null, status: 'stale', readAt: Date.now() })
          continue
        }
        sources.push({ workflowId, source, revision: current.revision, hash: current.hash, status: 'current', readAt: Date.now() })
        rows.push(...current.rows)
      } catch {
        signal.throwIfAborted()
        sources.push({ workflowId, source, revision: null, hash: null, status: 'unavailable', readAt: null })
      }
    }
    if (barriers.some((b, i) => snapshot.barriers[i] !== b)) {
      await commit(snapshot, parse({ ...snapshot, revision: increment(snapshot.revision), barriers }))
    } else await verify(snapshot)
    signal.throwIfAborted()
    const pending = sources.every(s => s.status === 'current') ? rows.filter(row => row.value.pending).length : null
    return freeze({ configuration: receipts.length, sources, rows, pending })
  }
  return { get active() { return !!session().bindings.length }, get configuration() { return session().receipts.length }, apply, view }
}

export function mappedDecisionsPage(view: DecisionMapView | undefined, configuration: number, request: unknown) {
  const raw = record(request, 'mapped', ['action', 'offset', 'version'])
  if (raw.action !== 'mapped') invalid('expected mapped')
  const offset = revision(raw.offset === undefined ? 0 : raw.offset, 'offset')
  const sources = view?.sources ?? []
  const version = digest(JSON.stringify([configuration, sources.map(({ readAt: _, ...source }) => source)]))
  if (view && view.configuration !== configuration || offset > sources.length || (offset || raw.version !== undefined) && raw.version !== version) conflict()
  const page = sources.slice(offset, offset + 4).map(({ hash: _, ...source }) => source)
  const end = offset + page.length
  return { configuration, sources: page, version, next: end < sources.length ? { action: 'mapped', kind: 'decisions', offset: end, version } : null }
}
