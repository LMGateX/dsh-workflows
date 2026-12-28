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
function identityIndex(bindings: readonly Binding[]) {
  const keys = new Map<string, string>(), batches = new Set<string>(), sources = new Set<string>()
  const conflicts = new Set<string>()
  for (const { mapping, nodes } of bindings) {
    if (batches.has(mapping.batch) || sources.has(mapping.source)) invalid('duplicate batch or source')
    batches.add(mapping.batch); sources.add(mapping.source)
    for (const node of nodes) {
      const key = keyOf(mapping.workflowId, handleFor(mapping, node))
      const prior = keys.get(key)
      if (prior !== undefined) { conflicts.add(prior); conflicts.add(mapping.batch) }
      keys.set(key, mapping.batch)
    }
  }
  if (keys.size > 1024) for (const batch of batches) conflicts.add(batch)
  return { keys, conflicts }
}
function follows(old: Binding, next: Binding): boolean {
  const nodes = new Set(next.nodes)
  return old.rootHash === next.rootHash && old.mapping.source === next.mapping.source && old.mapping.workflowId === next.mapping.workflowId
    && (next.revision > old.revision || next.revision === old.revision && next.hash === old.hash && nodes.size === old.nodes.length)
    && old.nodes.every(node => nodes.has(node) && handleFor(next.mapping, node) === handleFor(old.mapping, node))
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
  if (identityIndex(bindings).conflicts.size) invalid('duplicate or excessive mapped identities')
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
  const { keys: handles } = identityIndex(doc.bindings)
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
      if (old && !follows(old, binding)) conflict()
      bindings.push(binding)
    } else if (!old) conflict()
    const appliedRevision = increment(expected)
    await authorize()
    await commit({ configuration: appliedRevision, bindings, receipts: [...doc.receipts, { operationId, hash, appliedRevision }] })
    return { action, operationId, appliedRevision, configuration: appliedRevision, replayed: false }
  }
  async function view(capacity: number | null): Promise<DeliveryMapView | undefined> {
    if (!doc.bindings.length) return undefined
    const sources: DeliveryMapView['sources'][number][] = [], bindings = [...doc.bindings]
    const loaded = new Map<string, Awaited<ReturnType<typeof load>>>()
    for (const [index, old] of doc.bindings.entries()) {
      const { source, batch } = old.mapping
      try {
        const result = await load(old.mapping)
        const current = follows(old, result.binding)
        sources.push({ batch, source, revision: result.binding.revision, readAt: Date.now(), status: current ? 'current' : 'stale' })
        if (current) {
          loaded.set(batch, result)
          if (result.binding.revision > old.revision) bindings[index] = result.binding
        }
      } catch {
        signal.throwIfAborted()
        sources.push({ batch, source, revision: null, readAt: null, status: 'unavailable' })
      }
    }
    // Test proposed additions together, retaining the reserved identities of unavailable sources.
    const { conflicts } = identityIndex(bindings)
    const rows: DeliveryRow[] = [], progress = { completed: 0, inProgress: 0, blocked: 0 }
    for (const [index, source] of sources.entries()) {
      const result = loaded.get(source.batch)
      if (!result) continue
      if (conflicts.has(source.batch)) {
        sources[index] = { ...source, status: 'stale' }
        bindings[index] = doc.bindings[index]!
        continue
      }
      rows.push(...result.rows)
      progress.completed += result.progress.completed
      progress.inProgress += result.progress.inProgress
      progress.blocked += result.progress.blocked
    }
    if (bindings.some((b, i) => b !== doc.bindings[i])) await commit({ bindings })
    const used = sources.every(row => row.status === 'current') ? rows.filter(row => row.held).length : null
    return { configuration: doc.configuration, rows, sources, used, capacity, progress: used === null ? null : progress }
  }
  return { active: handles.size > 0, configuration: doc.configuration, apply, view,
    includes: (workflowId: string, localTicketId: string) => handles.has(keyOf(workflowId, localTicketId)) }
}

/** Agent-facing pages describe only bindings and source health, never GUI facts. */
export function mappedPage(current: DeliveryMapView | undefined, configuration: number, request: unknown) {
  const raw = record(request, 'mapped', ['action', 'offset', 'version'])
  const offset = revision(raw.offset === undefined ? 0 : raw.offset, 'offset')
  const sources = current?.sources ?? []
  const version = digest(JSON.stringify([configuration, sources.map(({ batch, source, status, revision }) => [batch, source, status, revision])]))
  if (offset > sources.length || (offset || raw.version !== undefined) && raw.version !== version) conflict()
  const page = sources.slice(offset, offset + 1).map(({ batch, source, status, revision, readAt }) => ({ batch, source, status, revision, readAt }))
  const end = offset + page.length
  return { configuration, sources: page, version, next: end < sources.length ? { action: 'mapped', offset: end, version } : null }
}
