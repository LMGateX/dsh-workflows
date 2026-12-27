import { ControlsError, boundedArray, freeze, id, increment, invalid, record, revision } from './validation.js'
import { digest, extractDelivery, handleFor, parseDeliveryMapping } from './delivery-map-source.js'
import type { DeliveryMapping, DeliveryProgress, DeliveryRow } from './delivery-map-source.js'
import type { InstrumentInstance } from './state.js'
import { immutableDocumentParser, type VersionedStorage } from './versioned-storage.js'

export type DeliverySourceReader = (instance: InstrumentInstance, source: string, signal: AbortSignal) => Promise<{ root: string; text: string }>
type Binding = { readonly mapping: DeliveryMapping; readonly rootHash: string; readonly nodes: readonly string[];
  readonly revision: number; readonly hash: string }
type Receipt = { readonly operationId: string; readonly hash: string; readonly appliedRevision: number }
interface Document { readonly schemaVersion: 1; readonly revision: number; readonly key: string; readonly configuration: number;
  readonly bindings: readonly Binding[]; readonly receipts: readonly Receipt[] }
export interface DeliveryMapView {
  readonly configuration: number; readonly used: number | null; readonly capacity: number | null
  readonly progress: DeliveryProgress | null
  readonly sources: readonly { readonly batch: string; readonly source: string; readonly revision: number | null; readonly readAt: number | null; readonly status: 'current' | 'stale' | 'unavailable' }[]
  readonly rows: readonly DeliveryRow[]
}
const keyOf = (workflowId: string, localTicketId: string) => JSON.stringify([workflowId, localTicketId])
const conflict = (): never => { throw new ControlsError('revision-conflict', 'delivery mapping changed; read mapped again') }
function identities(bindings: readonly Binding[]) {
  const keys = new Set<string>(), batches = new Set<string>(), sources = new Set<string>()
  for (const { mapping, nodes } of bindings) {
    if (batches.has(mapping.batch) || sources.has(mapping.source)) invalid('duplicate batch or source')
    batches.add(mapping.batch); sources.add(mapping.source)
    for (const node of nodes) {
      const key = keyOf(mapping.workflowId, handleFor(mapping, node))
      if (keys.has(key)) invalid('duplicate mapped handle')
      keys.add(key)
    }
  }
  if (keys.size > 1024) invalid('too many mapped nodes')
  return keys
}
const parse = immutableDocumentParser<Document>(value => {
  const raw = record(value, 'delivery bindings', ['schemaVersion', 'revision', 'key', 'configuration', 'bindings', 'receipts'])
  if (raw.schemaVersion !== 1) invalid('unsupported delivery bindings')
  const bindings = boundedArray(raw.bindings, 'bindings', 8).map(v => {
    const b = record(v, 'binding', ['mapping', 'rootHash', 'nodes', 'revision', 'hash'])
    const nodes = boundedArray(b.nodes, 'nodes', 512).map(n => id(n, 'node'))
    if (!nodes.length) invalid('missing bound nodes')
    return { mapping: parseDeliveryMapping(b.mapping), rootHash: id(b.rootHash, 'root'), nodes, revision: revision(b.revision, 'revision'), hash: id(b.hash, 'hash') }
  })
  identities(bindings)
  const configuration = revision(raw.configuration, 'delivery configuration')
  const receipts = boundedArray(raw.receipts, 'receipts', 4096).map(v => {
    const r = record(v, 'receipt', ['operationId', 'hash', 'appliedRevision'])
    return { operationId: id(r.operationId, 'operationId'), hash: id(r.hash, 'hash'), appliedRevision: revision(r.appliedRevision, 'appliedRevision') }
  })
  if (receipts.length !== configuration || receipts.some((r, index) => r.appliedRevision !== index + 1)
      || new Set(receipts.map(r => r.operationId)).size !== receipts.length) invalid('inconsistent delivery receipts')
  return freeze({ schemaVersion: 1 as const, revision: revision(raw.revision, 'revision'), key: id(raw.key, 'key'), configuration, bindings, receipts })
})

/** One sidecar per instrument. Persist selectors, identity and a monotonic read barrier only;
 * no copied progress, ticket lease, authorization, plan, time series or business event. */
export async function openDeliveryMap(instance: InstrumentInstance,
  open: <T extends { revision: number }>(suffix: string, parse: (raw: unknown) => T) => Promise<VersionedStorage<T>>,
  read: DeliverySourceReader, signal: AbortSignal) {
  const key = digest(JSON.stringify([instance.controlWorkspaceId, instance.instrumentInstanceId, instance.ownerSessionId]))
  const store = await open('delivery_map_' + key.slice(0, 40), parse)
  const raw = await store.read()
  signal.throwIfAborted()
  const doc: Document = raw === undefined ? { schemaVersion: 1, revision: 0, key, configuration: 0, bindings: [], receipts: [] } : parse(raw)
  if (doc.key !== key) throw new ControlsError('invalid-state', 'wrong delivery map scope')
  const handles = identities(doc.bindings)
  async function commit(changes: Partial<Pick<Document, 'configuration' | 'bindings' | 'receipts'>>) {
    const next = parse({ ...doc, ...changes, revision: increment(doc.revision) })
    signal.throwIfAborted()
    if (!await store.compareAndSwap(doc.revision, next)) conflict()
  }
  async function load(mapping: DeliveryMapping) {
    const { root, text } = await read(instance, mapping.source, signal)
    signal.throwIfAborted()
    const { rows, progress, revision, hash } = extractDelivery(text, mapping)
    return { rows, progress, binding: { mapping, revision, hash, rootHash: digest(root), nodes: rows.map(row => row.node).sort() } }
  }
  async function apply(request: unknown, authorize: () => Promise<void>) {
    const input = record(request, 'map request')
    const action = input.action
    if (action !== 'map' && action !== 'unmap') invalid('expected map or unmap')
    record(input, 'map request', ['action', 'operationId', 'expectedRevision', action === 'map' ? 'mapping' : 'batch'])
    const operationId = id(input.operationId, 'operationId'), expected = revision(input.expectedRevision, 'expectedRevision')
    const mapping = action === 'map' ? parseDeliveryMapping(input.mapping) : undefined
    const batch = mapping?.batch ?? id(input.batch, 'batch')
    const hash = digest(JSON.stringify([action, expected, batch, mapping]))
    const prior = doc.receipts.find(r => r.operationId === operationId)
    if (prior) {
      if (prior.hash !== hash) throw new ControlsError('operation-conflict', 'delivery map operationId already used')
      return { action, operationId, appliedRevision: prior.appliedRevision, configuration: doc.configuration, replayed: true }
    }
    if (expected !== doc.configuration) conflict()
    const old = doc.bindings.find(b => b.mapping.batch === batch)
    const bindings = doc.bindings.filter(b => b !== old)
    if (mapping) {
      const { binding } = await load(mapping)
      if (old && (old.rootHash !== binding.rootHash || old.mapping.source !== mapping.source || old.mapping.workflowId !== mapping.workflowId
          || old.nodes.some(node => !binding.nodes.includes(node) || handleFor(mapping, node) !== handleFor(old.mapping, node))
          || old.revision > binding.revision || old.revision === binding.revision && old.hash !== binding.hash)) conflict()
      bindings.push(binding)
    } else if (!old) conflict()
    const appliedRevision = increment(expected)
    await authorize()
    await commit({ configuration: appliedRevision, bindings, receipts: [...doc.receipts, { operationId, hash, appliedRevision }] })
    return { action, operationId, appliedRevision, configuration: appliedRevision, replayed: false }
  }
  async function view(capacity: number | null): Promise<DeliveryMapView | undefined> {
    if (!doc.bindings.length) return undefined
    const rows: DeliveryRow[] = [], sources: DeliveryMapView['sources'][number][] = [], bindings = [...doc.bindings]
    const progress = { completed: 0, inProgress: 0, blocked: 0 }
    let changed = false
    for (const [index, old] of doc.bindings.entries()) {
      const { source, batch } = old.mapping
      try {
        const { binding, rows: current, progress: counts } = await load(old.mapping)
        const stale = binding.rootHash !== old.rootHash || binding.revision < old.revision || binding.revision === old.revision && binding.hash !== old.hash
          || JSON.stringify(binding.nodes) !== JSON.stringify(old.nodes)
        sources.push({ batch, source, revision: binding.revision, readAt: Date.now(), status: stale ? 'stale' : 'current' })
        if (!stale) {
          rows.push(...current)
          progress.completed += counts.completed
          progress.inProgress += counts.inProgress
          progress.blocked += counts.blocked
          if (binding.revision > old.revision) { bindings[index] = binding; changed = true }
        }
      } catch {
        signal.throwIfAborted()
        sources.push({ batch, source, revision: null, readAt: null, status: 'unavailable' })
      }
    }
    if (changed) await commit({ bindings })
    const used = sources.every(row => row.status === 'current') ? rows.filter(row => row.held).length : null
    return { configuration: doc.configuration, rows, sources, used, capacity, progress: used === null ? null : progress }
  }
  async function sync(request: unknown): Promise<import('./windows.js').TicketWindowCommand> {
    const r = record(request, 'sync', ['action', 'expectedRevision', 'operationId', 'batch', 'node', 'revision', 'generation'])
    const batch = id(r.batch, 'batch'), node = id(r.node, 'node'), operationId = id(r.operationId, 'operationId')
    if (revision(r.expectedRevision, 'expectedRevision') !== doc.configuration) conflict()
    const current = await view(null)
    const source = current?.sources.find(row => row.batch === batch)
    const row = current?.rows.find(row => row.batch === batch && row.node === node)
    const map = doc.bindings.find(b => b.mapping.batch === batch)?.mapping
    if (!row || !map || source?.status !== 'current' || source.revision !== revision(r.revision, 'revision')) return conflict()
    const handle = { operationId, workflowId: row.workflowId, localTicketId: row.localTicketId }
    if (row.held && map.occupancy.acquire.includes(row.stage) && r.generation === undefined) return { ...handle, action: 'reserve' }
    if (!row.held && map.occupancy.release.includes(row.stage) && r.generation !== undefined) {
      const generation = revision(r.generation, 'generation')
      if (generation > 0) return { ...handle, action: 'release', generation }
    }
    return invalid('sync requires a mapped acquisition or a verified release with the exact generation')
  }
  return { active: handles.size > 0, configuration: doc.configuration, apply, view, sync,
    includes: (workflowId: string, localTicketId: string) => handles.has(keyOf(workflowId, localTicketId)) }
}

export function mappedPage(current: DeliveryMapView | undefined, configuration: number, request: unknown) {
  const raw = record(request, 'mapped', ['action', 'offset', 'version'])
  const offset = revision(raw.offset === undefined ? 0 : raw.offset, 'offset')
  const { rows = [], sources = [], used = null, capacity = null } = current ?? {}
  const version = digest(JSON.stringify([configuration, sources.map(({ batch, status, revision }) => [batch, status, revision])]))
  if (offset > rows.length || (offset || raw.version !== undefined) && raw.version !== version) conflict()
  const page = rows.slice(offset, offset + 6).map(({ status: _displayOnly, ...row }) => row)
  const end = offset + page.length
  return { configuration, sources, used, capacity, version, rows: page, total: used === null ? null : rows.length,
    next: end < rows.length ? { action: 'mapped', offset: end, version } : null }
}
