import { ControlsError, boundedArray, freeze, id, increment, invalid, record, revision } from './validation.js'
import { immutableDocumentParser, type VersionedStorage } from './versioned-storage.js'
import type { InstrumentInstance } from './state.js'
import type { DeliverySourceReader } from './delivery-map.js'
import { digest } from './delivery-map-source.js'
import { extractDecisions, parseMapping, type DecisionMapping, type DecisionMapRow } from './decision-map-source.js'
import { ancestors, loadCollection, forgetCollection, parseCollectionBarrier, type CollectionBarrier } from './decision-collection.js'
import type { DecisionDirectoryReader } from './decision-directory.js'
export type { DecisionMapping, DecisionMapRow } from './decision-map-source.js'

interface Source {
  readonly collectionId?: string
  readonly workflowId: string; readonly source: string; readonly revision: number | null; readonly hash: string | null
  readonly status: 'current' | 'stale' | 'unavailable'; readonly readAt: number | null
}
export interface DecisionMapView {
  readonly configuration: number; readonly sources: readonly Source[]; readonly rows: readonly DecisionMapRow[]; readonly pending: number | null
}
type Receipt = { operationId: string; hash: string }
type Session = { key: string; bindings: readonly DecisionMapping[]; receipts: readonly Receipt[] }
type Barrier = CollectionBarrier | { key: string; root: string; selectors: string; revision: number; hash: string; marks: readonly import('./decision-map-source.js').Mark[] }
function isCollection(barrier: Barrier): barrier is CollectionBarrier { return 'collection' in barrier }
type Document = { schemaVersion: 1; revision: number; key: string; sessions: readonly Session[]; barriers: readonly Barrier[] }
const barrierKey = (mapping: DecisionMapping) => digest(JSON.stringify([mapping.source, mapping.section]))
// parseMapping expands defaults and orders every field. Handoffs may rename the workflow,
// but changing how the same bytes are interpreted must not create another watermark.
const selectorHash = ({ rows, revision, fields, collection }: DecisionMapping) =>
  digest(JSON.stringify(collection ? [rows, revision, fields, collection.id, collection.layout, collection.prefix, collection.extension] : [rows, revision, fields]))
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
  const barriers: Barrier[] = boundedArray(raw.barriers, 'barriers', 256).map(item => {
    if (item && typeof item === 'object' && Object.hasOwn(item, 'collection')) return parseCollectionBarrier(item)
    const b = record(item, 'barrier', ['key', 'root', 'selectors', 'revision', 'hash', 'marks'])
    const marks = boundedArray(b.marks, 'marks', 256).map(entry => {
      const mark = record(entry, 'question mark', ['key', 'length', 'hash'])
      return { key: id(mark.key, 'key'), hash: id(mark.hash, 'hash'), length: revision(mark.length, 'length') }
    })
    if (new Set(marks.map(m => m.key)).size !== marks.length) invalid('duplicate question watermark')
    return { key: id(b.key, 'key'), root: id(b.root, 'root'), selectors: id(b.selectors, 'selectors'),
      hash: id(b.hash, 'hash'), revision: revision(b.revision, 'revision'), marks }
  })
  const selectors = new Map(barriers.map(b => [b.key, b]))
  const paths = barriers.flatMap(b => 'collection' in b ? [b.key, ...b.retired] : [b.key])
  const roots = new Map<string, string>()
  for (const b of barriers.filter(isCollection)) for (const path of [b.key, ...b.retired]) roots.set(path, b.collection)
  for (const b of barriers.filter(isCollection)) {
    if (b.ancestors.some(a => roots.has(a) && roots.get(a) !== b.collection)) invalid('overlapping decision collections')
  }
  for (const session of sessions) for (const binding of session.bindings) {
    if (!binding.collection && roots.size && ancestors(binding.source).some(p => roots.has(p))) invalid('document inside a decision collection')
  }
  if (new Set(paths).size !== paths.length) invalid('reused decision source')
  const collections = barriers.flatMap(b => 'collection' in b ? [b.collection] : [])
  if (new Set(collections).size !== collections.length) invalid('duplicate collection identity')
  if (selectors.size !== barriers.length || sessions.some(s => s.bindings.some(m => {
    const b = selectors.get(barrierKey(m))
    return !b || b.selectors !== selectorHash(m) || ('collection' in b
      ? m.collection?.id !== b.collection || m.collection.branch !== b.branch : !!m.collection)
  })))
    invalid('inconsistent source watermarks')
  return freeze({ schemaVersion: 1 as const, revision: revision(raw.revision, 'revision'), key: id(raw.key, 'workspace key'), sessions, barriers })
})

export async function openDecisionMap(instance: InstrumentInstance,
  open: <T extends { revision: number }>(suffix: string, parse: (raw: unknown) => T) => Promise<VersionedStorage<T>>,
  read: DeliverySourceReader, signal: AbortSignal, directory?: DecisionDirectoryReader, consumerBudgetMs?: number) {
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
  async function load(mapping: DecisionMapping, barriers: readonly Barrier[], force: boolean, transfer?: CollectionBarrier) {
    const key = barrierKey(mapping)
    const old: Barrier | undefined = transfer ?? barriers.find(b => b.key === key)
    const selectors = selectorHash(mapping)
    if (old && old.selectors !== selectors) conflict()
    if (mapping.collection) {
      if (!directory || old && !isCollection(old)) invalid('directory reader or proof missing')
      const current = await loadCollection(instance, mapping, key, selectors, old, directory, read, signal, force, !!transfer, consumerBudgetMs)
      return { ...current, stale: false }
    }
    const { root, text } = await read(instance, mapping.source, signal)
    signal.throwIfAborted()
    const { revision, hash, marks, rows, diverged } = extractDecisions(text, mapping, old?.marks ?? [])
    const stale = diverged || !!old && (old.root !== digest(root) || old.revision > revision || old.revision === revision && old.hash !== hash)
    const next = !stale && old?.revision !== revision ? { key, root: digest(root), selectors, revision, hash, marks } : undefined
    const verify = async () => {
      const latest = await read(instance, mapping.source, signal)
      return latest.root === root && latest.text === text
    }
    return { revision, hash, rows, stale, next, verify, publish: undefined }
  }
  function advance(barriers: Barrier[], next: Barrier | undefined) {
    if (!next) return
    const index = barriers.findIndex(b => b.key === next.key)
    if (index < 0) barriers.push(next)
    else barriers[index] = next
  }
  async function apply(request: unknown, authorize: () => Promise<void>) {
    const input = record(request, 'decision map request')
    const action = input.action
    if (action !== 'map' && action !== 'unmap') invalid('expected map or unmap')
    record(input, 'decision map request', ['action', 'operationId', 'expectedRevision', action === 'map' ? 'mapping' : 'workflowId', ...(action === 'map' ? ['handoff'] : [])])
    const operationId = id(input.operationId, 'operationId'), expected = revision(input.expectedRevision, 'expectedRevision')
    const mapping = action === 'map' ? parseMapping(input.mapping) : undefined
    const workflowId = mapping?.workflowId ?? id(input.workflowId, 'workflowId')
    const from = input.handoff === undefined ? undefined : record(input.handoff, 'handoff', ['source','revision'])
    const transfer = from ? { source: id(from.source, 'old source'), revision: revision(from.revision, 'source revision') } : undefined
    if (transfer && !mapping?.collection) invalid('handoff requires a collection')
    const hash = digest(JSON.stringify([action, expected, workflowId, mapping, ...(transfer ? [transfer] : [])]))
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
    let loaded: Awaited<ReturnType<typeof load>> | undefined
    if (mapping) {
      if (old && JSON.stringify(old) !== JSON.stringify(mapping)) conflict()
      let previous: CollectionBarrier | undefined
      if (transfer) {
        // No other session may still read from the old location. Preserve old address claims
        // and first-seen proofs; a fresh directory must contain precisely the detached cut.
        const previousKey = digest(JSON.stringify([transfer.source, null]))
        const at = barriers.findIndex(b => b.key === previousKey)
        const retained = barriers[at]
        if (!retained || !('collection' in retained) || retained.collection !== mapping.collection!.id
          || retained.revision !== transfer.revision || snapshot.sessions.some(s => s.bindings.some(b => barrierKey(b) === previousKey))) return conflict()
        previous = retained
        barriers.splice(at, 1)
        if (barriers.some(b => b.key === barrierKey(mapping))) return conflict()
      }
      const current = loaded = await load(mapping, barriers, true, previous)
      if (current.stale) conflict()
      advance(barriers, current.next)
      updated.push(mapping)
    } else if (!old) conflict()
    const next = { key: scope, bindings: updated, receipts: [...receipts, { operationId, hash }] }
    const candidate = parse({ ...doc, barriers, revision: increment(doc.revision), sessions: [...doc.sessions.filter(s => s.key !== scope), next] })
    await authorize()
    if (loaded?.publish && !await loaded.verify()) conflict()
    await commit(snapshot, candidate)
    loaded?.publish?.()
    if (!mapping && old?.collection) forgetCollection(directory, instance, old)
    return { action, operationId, appliedRevision: next.receipts.length, configuration: next.receipts.length, replayed: false }
  }
  async function project(force: boolean): Promise<DecisionMapView | undefined> {
    const snapshot = doc, { bindings, receipts } = session()
    await verify(snapshot)
    if (!bindings.length) return undefined
    const sources: Source[] = [], rows: DecisionMapRow[] = []
    const barriers = [...snapshot.barriers]
    const candidates: { index: number; current: Awaited<ReturnType<typeof load>> }[] = []
    for (const mapping of bindings) {
      const { workflowId, source } = mapping
      try {
        const current = await load(mapping, barriers, force)
        if (current.stale) {
          sources.push({ workflowId, source, revision: current.revision, hash: null, status: 'stale', readAt: Date.now() })
          continue
        }
        candidates.push({ index: sources.length, current })
        sources.push({ workflowId, source, ...(mapping.collection && { collectionId: mapping.collection.id }), revision: current.revision, hash: current.hash, status: 'current', readAt: Date.now() })
      } catch {
        signal.throwIfAborted()
        sources.push({ workflowId, source, revision: null, hash: null, status: 'unavailable', readAt: null })
      }
    }
    // Recheck the directory cut even for a single source. Only publish indices after the
    // matching durable watermark is confirmed; a failed final read advances nothing.
    const publish: (() => void)[] = []
    for (const { index, current } of candidates) {
      if (bindings.length > 1 || current.publish) {
        let confirmed = false
        try { confirmed = await current.verify() } catch { signal.throwIfAborted() }
        signal.throwIfAborted()
        if (!confirmed) {
          sources[index] = { ...sources[index]!, revision: null, hash: null, status: 'stale', readAt: null }
          continue
        }
      }
      if (current.publish) publish.push(current.publish)
      advance(barriers, current.next)
      rows.push(...current.rows)
    }
    if (barriers.some((b, i) => snapshot.barriers[i] !== b)) {
      await commit(snapshot, parse({ ...snapshot, revision: increment(snapshot.revision), barriers }))
    } else await verify(snapshot)
    signal.throwIfAborted()
    for (const save of publish) save()
    const pending = sources.every(s => s.status === 'current') ? rows.filter(row => row.value.pending).length : null
    return freeze({ configuration: receipts.length, sources, rows, pending })
  }
  // Concurrent callers of this handle share the same principal, signal and snapshot.
  let flight: { force: boolean; value: Promise<DecisionMapView | undefined> } | undefined
  function view(force = false): Promise<DecisionMapView | undefined> {
    if (!session().bindings.some(b => b.collection)) return project(force)
    if (flight) return !force || flight.force ? flight.value : flight.value.then(() => view(true))
    const value = project(force).finally(() => { flight = undefined })
    flight = { force, value }
    return value
  }
  return { get active() { return !!session().bindings.length }, get configuration() { return session().receipts.length }, apply, view,
    mapping: (workflowId: string) => session().bindings.find(b => b.workflowId === workflowId) }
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
