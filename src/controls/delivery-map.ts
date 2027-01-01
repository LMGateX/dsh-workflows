import { ControlsError, boundedArray, freeze, id, increment, invalid, record, revision } from './validation.js'
import { digest, extractDelivery, handleFor, parseDeliveryMapping, pauseRules } from './delivery-map-source.js'
import type { DeliveryMapping, DeliveryProgress, DeliveryRow } from './delivery-map-source.js'
import type { InstrumentInstance } from './state.js'
import { immutableDocumentParser, type VersionedStorage } from './versioned-storage.js'

export type DeliverySourceReader = (instance: InstrumentInstance, source: string, signal: AbortSignal, preserveBom?: boolean) => Promise<{ root: string; text: string }>
type Binding = { readonly mapping: DeliveryMapping; readonly rootHash: string; readonly nodes: readonly string[];
  readonly revision: number; readonly hash: string; readonly legacyPause?: true }
type Receipt = { readonly operationId: string; readonly hash: string; readonly appliedRevision: number }
interface Document { readonly schemaVersion: 1; readonly revision: number; readonly key: string; readonly configuration: number;
  readonly bindings: readonly Binding[]; readonly receipts: readonly Receipt[] }
export interface DeliveryMapView {
  readonly mode?: 'control'
  readonly configuration: number; readonly used: number | null; readonly capacity: number | null
  readonly progress: DeliveryProgress | null
  readonly sources: readonly { readonly batch: string; readonly source: string; readonly revision: number | null; readonly readAt: number | null; readonly status: 'current' | 'stale' | 'unavailable' }[]
  readonly rows: readonly DeliveryRow[]
}
const keyOf = (workflowId: string, localTicketId: string) => JSON.stringify([workflowId, localTicketId])
const conflict = (): never => { throw new ControlsError('revision-conflict', 'delivery mapping changed; read mapped again') }
function identityIndex(bindings: readonly Binding[]) {
  if (bindings.length > 1 && bindings.some(b => b.mapping.mode === 'control')) invalid('control requires a single source')
  const keys = new Map<string, string>(), batches = new Set<string>(), sources = new Set<string>()
  const conflicts = new Set<string>()
  for (const { mapping, nodes } of bindings) {
    if (mapping.mode === 'control') continue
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
  return old.rootHash === next.rootHash && sourceKey(old.mapping) === sourceKey(next.mapping) && old.mapping.workflowId === next.mapping.workflowId
    && (next.revision > old.revision || next.revision === old.revision && next.hash === old.hash && nodes.size === old.nodes.length)
    && old.nodes.every(node => nodes.has(node) && handleFor(next.mapping, node) === handleFor(old.mapping, node))
}
const parse = immutableDocumentParser<Document>(value => {
  const raw = record(value, 'delivery bindings', ['schemaVersion', 'revision', 'key', 'configuration', 'bindings', 'receipts'])
  if (raw.schemaVersion !== 1) invalid('unsupported delivery bindings')
  const bindings = boundedArray(raw.bindings, 'bindings', 8).map(v => {
    const b = record(v, 'binding', ['mapping', 'rootHash', 'nodes', 'revision', 'hash', 'legacyPause'])
    if (b.legacyPause !== undefined && b.legacyPause !== true) invalid('invalid pause compatibility flag')
    const nodes = boundedArray(b.nodes, 'nodes', 512).map(n => id(n, 'node'))
    if (!nodes.length) invalid('missing bound nodes')
    return { mapping: parseDeliveryMapping(b.mapping), rootHash: id(b.rootHash, 'root'), nodes, revision: revision(b.revision, 'revision'),
      hash: id(b.hash, 'hash'), ...(b.legacyPause ? { legacyPause: true as const } : {}) }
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

// One atomic authority for source watermarks and strictly session-scoped bindings.
// Never expose an earlier owner’s selectors, handles or receipts to a new owner.
type Barrier = { readonly key: string; readonly rootHash: string; readonly revision: number; readonly hash: string | null;
  readonly selectors: string; readonly nodes: readonly string[] }
interface Workspace { readonly schemaVersion: 1; readonly revision: number; readonly key: string;
  readonly sessions: readonly Document[]; readonly barriers: readonly Barrier[] }
const sessionKey = (owner: InstrumentInstance) => digest(JSON.stringify([owner.controlWorkspaceId, owner.instrumentInstanceId, owner.ownerSessionId]))
const sourceKey = (mapping: DeliveryMapping) => digest(JSON.stringify([mapping.source, mapping.section]))
// A selector is not a new source. Preserve the meaning of a revision, even on handoff.
// Workflow handles remain local; only stable document keys participate in the shared mark.
function selectors({ mapping, legacyPause }: Binding) {
  if (mapping.mode === 'control') return digest(JSON.stringify([mapping.mode, mapping.batch]))
  const { batch, revision, rows, key, display, occupancy } = mapping
  const pause = pauseRules(mapping, legacyPause)
  const phases = Object.values(occupancy).map(terms => [...terms].sort())
  const declared = new Set(phases.flat())
  const terms = (values: readonly string[]) => values.filter(term => declared.has(term)).sort()
  return digest(JSON.stringify([batch, revision, rows, key, display, phases, terms(pause.start), terms(pause.end), pause.ref, pause.target]))
}
function mark(binding: Binding): Barrier {
  return { key: sourceKey(binding.mapping), rootHash: binding.rootHash, revision: binding.revision, hash: binding.hash,
    selectors: selectors(binding), nodes: binding.nodes.map(digest) }
}
function honors(barrier: Barrier, binding: Binding) {
  const next = mark(binding), nodes = new Set(next.nodes)
  return next.rootHash === barrier.rootHash && next.selectors === barrier.selectors && (next.revision > barrier.revision
    || next.revision === barrier.revision && next.hash === barrier.hash && nodes.size === barrier.nodes.length)
    && barrier.nodes.every(node => nodes.has(node))
}
// Two previously independent owners may have seen conflicting copies. Require a newer
// revision containing all witnessed identities; a tie must not silently pick a winner.
function reconcileLegacy(prior: Barrier, incoming: Barrier): Barrier {
  const latest = incoming.revision > prior.revision ? incoming : prior
  const nodes = [...new Set([...prior.nodes, ...incoming.nodes])]
  const disputed = nodes.length !== latest.nodes.length || prior.revision === incoming.revision && prior.hash !== incoming.hash
  return { ...prior, revision: latest.revision, hash: disputed ? null : latest.hash, nodes }
}
const parseWorkspace = immutableDocumentParser<Workspace>(value => {
  const raw = record(value, 'delivery workspace', ['schemaVersion', 'revision', 'key', 'sessions', 'barriers'])
  if (raw.schemaVersion !== 1) invalid('unsupported delivery workspace')
  const sessions = boundedArray(raw.sessions, 'delivery sessions', 256).map(parse)
  const barriers = boundedArray(raw.barriers, 'delivery barriers', 256).map(item => {
    const b = record(item, 'delivery barrier', ['key', 'rootHash', 'revision', 'hash', 'selectors', 'nodes'])
    const nodes = boundedArray(b.nodes, 'delivery identities', 512).map(n => id(n, 'identity hash'))
    if (!nodes.length || new Set(nodes).size !== nodes.length) invalid('invalid delivery identities')
    return { key: id(b.key, 'source key'), rootHash: id(b.rootHash, 'root'), hash: b.hash === null ? null : id(b.hash, 'source hash'),
      revision: revision(b.revision, 'source revision'), selectors: id(b.selectors, 'selectors'), nodes }
  })
  const keys = new Set(barriers.map(b => b.key))
  if (new Set(sessions.map(s => s.key)).size !== sessions.length || keys.size !== barriers.length
      || sessions.some(s => s.bindings.some(b => !keys.has(sourceKey(b.mapping))))) invalid('inconsistent delivery workspace')
  return freeze({ schemaVersion: 1 as const, revision: revision(raw.revision, 'revision'), key: id(raw.key, 'workspace key'), sessions, barriers })
})

export async function openDeliveryMap(instance: InstrumentInstance,
  open: <T extends { revision: number }>(suffix: string, parse: (raw: unknown) => T) => Promise<VersionedStorage<T>>,
  read: DeliverySourceReader, signal: AbortSignal) {
  const workspaceKey = digest(instance.controlWorkspaceId), key = sessionKey(instance)
  const store = await open('delivery_workspace_' + workspaceKey.slice(0, 40), parseWorkspace)
  const raw = await store.read()
  signal.throwIfAborted()
  let workspace: Workspace = raw === undefined ? { schemaVersion: 1, revision: 0, key: workspaceKey, sessions: [], barriers: [] } : parseWorkspace(raw)
  if (workspace.key !== workspaceKey) throw new ControlsError('invalid-state', 'wrong delivery workspace')
  // Only the caller’s own v1 sidecar is eligible. Retain it as history, never read it
  // again after this session has a workspace entry (including an empty detached entry).
  const migrated = workspace.sessions.find(s => s.key === key)
  const legacy = migrated ? undefined : await (await open('delivery_map_' + key.slice(0, 40), parse)).read()
  signal.throwIfAborted()
  let doc: Document = migrated ?? (legacy === undefined
    ? { schemaVersion: 1, revision: 0, key, configuration: 0, bindings: [], receipts: [] } : parse(legacy))
  if (doc.key !== key) throw new ControlsError('invalid-state', 'wrong delivery map scope')
  if (legacy !== undefined) doc = parse({ ...doc, bindings: doc.bindings.map(b =>
    b.mapping.mode === 'control' || b.mapping.pause ? b : { ...b, legacyPause: true }) })
  let handles = identityIndex(doc.bindings).keys
  const compatible = (binding: Binding) => {
    const barrier = workspace.barriers.find(b => b.key === sourceKey(binding.mapping))
    return !barrier || honors(barrier, binding)
  }
  async function verify(snapshot: Workspace) {
    const latest = await store.read()
    signal.throwIfAborted()
    if (workspace !== snapshot || (latest === undefined ? 0 : parseWorkspace(latest).revision) !== snapshot.revision) conflict()
  }
  async function commit(snapshot: Workspace, changes?: Partial<Pick<Document, 'configuration' | 'bindings' | 'receipts'>>) {
    const next = changes ? parse({ ...doc, ...changes, revision: increment(doc.revision) }) : doc
    const barriers = new Map(snapshot.barriers.map(b => [b.key, b]))
    for (const binding of next.bindings) {
      const prior = barriers.get(sourceKey(binding.mapping))
      if (prior && !changes) barriers.set(prior.key, reconcileLegacy(prior, mark(binding)))
      else if (!prior || binding.revision > prior.revision && honors(prior, binding)) barriers.set(sourceKey(binding.mapping), mark(binding))
    }
    const candidate = parseWorkspace({ ...snapshot, revision: increment(snapshot.revision), barriers: [...barriers.values()],
      sessions: [...snapshot.sessions.filter(s => s.key !== key), next] })
    signal.throwIfAborted()
    if (workspace !== snapshot || !await store.compareAndSwap(snapshot.revision, candidate)) conflict()
    workspace = candidate
    doc = next
    handles = identityIndex(next.bindings).keys
  }
  async function prepare() {
    const snapshot = workspace
    // Carry a verified old watermark forward before a failed read, replay or detach.
    if (legacy !== undefined && !snapshot.sessions.some(s => s.key === key)) await commit(snapshot)
    else await verify(snapshot)
    return workspace
  }
  async function load(mapping: DeliveryMapping, legacyPause = false) {
    const { root, text } = await read(instance, mapping.source, signal)
    signal.throwIfAborted()
    const { rows, progress, revision, hash } = extractDelivery(text, mapping, legacyPause)
    return { root, text, rows, progress, binding: { mapping, revision, hash, rootHash: digest(root), nodes: rows.map(row => row.node).sort(),
      ...(legacyPause ? { legacyPause: true as const } : {}) } }
  }
  async function apply(request: unknown, authorize: () => Promise<void>) {
    await authorize()
    const snapshot = await prepare()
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
      if (old && !follows(old, binding) || !compatible(binding)) conflict()
      bindings.push(binding)
    } else if (!old) conflict()
    const appliedRevision = increment(expected)
    await authorize()
    await commit(snapshot, { configuration: appliedRevision, bindings, receipts: [...doc.receipts, { operationId, hash, appliedRevision }] })
    return { action, operationId, appliedRevision, configuration: appliedRevision, replayed: false }
  }
  async function view(capacity: number | null): Promise<DeliveryMapView | undefined> {
    const snapshot = await prepare()
    if (!doc.bindings.length) return undefined
    const sources: DeliveryMapView['sources'][number][] = [], bindings = [...doc.bindings]
    const loaded = new Map<string, Awaited<ReturnType<typeof load>>>()
    for (const [index, old] of doc.bindings.entries()) {
      const { source, batch } = old.mapping
      try {
        const result = await load(old.mapping, old.legacyPause)
        const current = follows(old, result.binding) && compatible(result.binding)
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
    // Recheck the exact inputs after the last source read. Keep the first parse only
    // if both the workspace and the full document still match; never save torn marks.
    if (sources.length > 1) {
      for (const [index, { batch, source }] of sources.entries()) {
        const first = loaded.get(batch)
        if (!first) continue
        try {
          const latest = await read(instance, source, signal)
          signal.throwIfAborted()
          if (latest.root === first.root && latest.text === first.text) continue
        } catch {
          signal.throwIfAborted()
        }
        loaded.delete(batch)
        bindings[index] = doc.bindings[index]!
        sources[index] = { batch, source, revision: null, readAt: null, status: 'unavailable' }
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
      if (!result.progress) continue
      progress.completed += result.progress.completed
      progress.inProgress += result.progress.inProgress
      progress.blocked += result.progress.blocked
    }
    if (bindings.some((b, i) => b !== doc.bindings[i])) await commit(snapshot, { bindings })
    else await verify(snapshot)
    if (bindings[0]!.mapping.mode === 'control') return { mode: 'control', configuration: doc.configuration, rows, sources,
      used: null, capacity: null, progress: null }
    const used = sources.every(row => row.status === 'current') ? progress.inProgress : null
    return { configuration: doc.configuration, rows, sources, used, capacity, progress: used === null ? null : progress }
  }
  // Reserved handles survive a stale or unreadable document. Only rows from this
  // verified read, never the reservation index, can establish a grant identity.
  async function taskSources(capacity: number | null = null) {
    const current = await view(capacity)
    const bindings = new Map(doc.bindings.map(binding => [binding.mapping.batch, binding]))
    const sources = new Map<string, string>()
    for (const { batch, node, workflowId, localTicketId } of current?.mode === 'control' ? [] : current?.rows ?? []) {
      const { rootHash, mapping } = bindings.get(batch)!
      sources.set(keyOf(workflowId, localTicketId),
        digest(JSON.stringify([key, rootHash, sourceKey(mapping), batch, node, workflowId, localTicketId])))
    }
    return { current, lookup: (workflowId: string, localTicketId: string) => sources.get(keyOf(workflowId, localTicketId)) }
  }
  return { get active() { return !!doc.bindings.length }, get configuration() { return doc.configuration }, apply, view, taskSources,
    mapping: (batch: string) => doc.bindings.find(b => b.mapping.batch === batch)?.mapping,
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
