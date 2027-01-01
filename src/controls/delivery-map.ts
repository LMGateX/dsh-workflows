import { randomBytes } from 'node:crypto'
import { ControlsError, boundedArray, freeze, id, increment, invalid, record, revision } from './validation.js'
import { digest, extractDelivery, handleFor, parseDeliveryMapping, pauseRules } from './delivery-map-source.js'
import type { DeliveryMapping, DeliveryProgress, DeliveryRow } from './delivery-map-source.js'
import type { InstrumentInstance } from './state.js'
import { immutableDocumentParser, type VersionedStorage } from './versioned-storage.js'

export type DeliverySourceReader = (instance: InstrumentInstance, source: string, signal: AbortSignal, preserveBom?: boolean,
  checkout?: DeliveryMapping['checkout']) => Promise<{ root: string; text: string; token?: string }>
type Binding = { readonly mapping: DeliveryMapping; readonly rootHash: string; readonly nodes: readonly string[];
  readonly revision: number; readonly hash: string; readonly legacyPause?: true }
type Conversion = { readonly before: string; readonly after: string; readonly revision: number; readonly content: string; readonly source: string }
type Receipt = { readonly operationId: string; readonly hash: string; readonly appliedRevision: number; readonly conversion?: Conversion }
function fingerprint(value: unknown) {
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/u.test(value)) invalid('invalid mapping proof')
  return value
}
function conversion(value: unknown): Conversion {
  const item = record(value, 'conversion', ['before', 'after', 'revision', 'content', 'source'])
  return { before: fingerprint(item.before), after: fingerprint(item.after), content: fingerprint(item.content),
    source: fingerprint(item.source), revision: revision(item.revision, 'conversion revision') }
}
function issue(error: unknown) {
  if (error instanceof ControlsError && error.code === 'invalid-input') {
    // Only report known parser coordinates; arbitrary YAML, key names and I/O paths remain private.
    if (error.message === 'delivery batch mismatch' || error.message === 'invalid publication list') return error.message
    if (error.message === 'empty delivery table' || /^unresolved handle at position [0-9]+$/u.test(error.message)
      || /^(?:duplicate node|duplicate handle|mixed delivery batches|missing occupancy|invalid (?:row|node|events|owner|title|reason)) at row [0-9]+$/u.test(error.message)
      || /^(?:invalid (?:event|stage|reference|target|reason)|unknown or inconsistent occupancy|duplicate event reference|missing pause reference|ambiguous delivery pauses|pause reason must use the stage stream|unknown pause target) at row [0-9]+ event [0-9]+$/u.test(error.message)) return error.message
    if (/^(?:unknown projection event|unknown pause|duplicate event reference|invalid (?:event reference|node|stage|pause target|title|owner|reason)|completion conflicts with a pause|too many nodes) at sequence [0-9]+$/u.test(error.message)
      || /^(?:expected|empty) publication [0-9]+$/u.test(error.message)
      || /^invalid (?:publication at position|items in publication) [0-9]+$/u.test(error.message)
      || /^invalid sequence in publication [0-9]+ at position [0-9]+$/u.test(error.message)
      || /^expected sequence [0-9]+ in publication [0-9]+$/u.test(error.message)) return error.message
    return 'invalid document or mapping rules'
  }
  return 'source or worker unavailable'
}
interface Document { readonly schemaVersion: 1; readonly revision: number; readonly key: string; readonly configuration: number;
  readonly bindings: readonly Binding[]; readonly receipts: readonly Receipt[] }
export interface DeliveryMapView {
  readonly partial?: DeliveryProgress & { readonly total: number; readonly unknown: number; readonly idle: number }
  readonly mode?: 'control'
  readonly configuration: number; readonly used: number | null; readonly capacity: number | null
  readonly progress: DeliveryProgress | null
  readonly sources: readonly { readonly batch: string; readonly source: string; readonly revision: number | null; readonly readAt: number | null;
    readonly status: 'current' | 'stale' | 'unavailable'; readonly checkout?: DeliveryMapping['checkout']; readonly commit?: string; readonly issue?: string }[]
  readonly rows: readonly DeliveryRow[]
}
const keyOf = (workflowId: string, localTicketId: string) => JSON.stringify([workflowId, localTicketId])
const conflict = (): never => { throw new ControlsError('revision-conflict', 'delivery mapping changed; read mapped again') }
// An unconfirmed preview expires on restart; durable receipt replay is checked first.
const previewScope = randomBytes(32).toString('hex')
function knownCounts(rows: readonly DeliveryRow[]) {
  const result = { total: rows.length, unknown: 0, completed: 0, inProgress: 0, blocked: 0, idle: 0 }
  for (const row of rows) result[row.status === 'reference' ? 'unknown' : row.status]++
  return result
}

function identityIndex(bindings: readonly Binding[]) {
  if (bindings.length > 1 && bindings.some(b => b.mapping.mode === 'control')) invalid('control requires a single source')
  const keys = new Map<string, string>(), batches = new Set<string>(), sources = new Set<string>()
  const conflicts = new Set<string>()
  for (const { mapping, nodes } of bindings) {
    if (mapping.mode === 'control') continue
    if (batches.has(mapping.batch) || sources.has(mapping.source)) invalid('duplicate batch or source')
    batches.add(mapping.batch); sources.add(mapping.source)
    if ('projection' in mapping) continue // Display rows never establish task identities.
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
    const mapping = parseDeliveryMapping(b.mapping)
    if (!nodes.length && (!('projection' in mapping) || b.revision !== 0)) invalid('missing bound nodes')
    return { mapping, rootHash: id(b.rootHash, 'root'), nodes, revision: revision(b.revision, 'revision'),
      hash: id(b.hash, 'hash'), ...(b.legacyPause ? { legacyPause: true as const } : {}) }
  })
  if (identityIndex(bindings).conflicts.size) invalid('duplicate or excessive mapped identities')
  const configuration = revision(raw.configuration, 'delivery configuration')
  const receipts = boundedArray(raw.receipts, 'receipts', 4096).map(v => {
    const r = record(v, 'receipt', ['operationId', 'hash', 'appliedRevision', 'conversion'])
    return { operationId: id(r.operationId, 'operationId'), hash: id(r.hash, 'hash'), appliedRevision: revision(r.appliedRevision, 'appliedRevision'),
      ...(r.conversion === undefined ? {} : { conversion: conversion(r.conversion) }) }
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
function sourceKey(mapping: DeliveryMapping) {
  if (mapping.checkout?.read === 'git') {
    // A committed blob is read from the common repository, regardless of the
    // worktree used to locate it. Local working copies remain distinct.
    const path = mapping.source.replace(/^\.agents\/worktrees\/[^/]+\//u, '')
    return digest(JSON.stringify(['git', mapping.checkout.branch, path, mapping.section]))
  }
  return digest(JSON.stringify([mapping.source, mapping.section]))
}
// A selector is not a new source. Preserve the meaning of a revision, even on handoff.
// Workflow handles remain local; only stable document keys participate in the shared mark.
type Rule = Pick<Binding, 'mapping' | 'legacyPause'>
function selectors({ mapping, legacyPause }: Rule) {
  const location = mapping.checkout ? [mapping.checkout] : []
  if (mapping.mode === 'control') return digest(JSON.stringify([mapping.mode, mapping.batch, ...location]))
  if ('projection' in mapping) return digest(JSON.stringify(['projection', mapping.batch, mapping.projection, ...location]))
  const { batch, revision, rows, key, display, occupancy } = mapping
  const pause = pauseRules(mapping, legacyPause)
  const phases = Object.values(occupancy).map(terms => [...terms].sort())
  const declared = new Set(phases.flat())
  const terms = (values: readonly string[]) => values.filter(term => declared.has(term)).sort()
  return digest(JSON.stringify([batch, revision, rows, key, display, phases, terms(pause.start), terms(pause.end), pause.ref, pause.target, ...location]))
}
function diagnosis(binding: Rule, problem: string) {
  return { issue: `rule ${selectors(binding).slice(0, 12)}: ${problem}` }
}
// Only the currently bound reader may see its own previous revision or node position.
function difference(previous: Binding | undefined, current: Binding, barrier?: Barrier, conversion = false): string {
  const own = previous && mark(previous)
  const floor = barrier && (!own || barrier.revision > own.revision) ? barrier : own
  if (!floor) return 'source or identity conflict'
  const observed = mark(current)
  if (observed.key !== floor.key) return 'source changed'
  if (observed.rootHash !== floor.rootHash) return 'working root changed'
  if (!conversion && observed.selectors !== floor.selectors) return 'interpretation changed'
  if (observed.revision < floor.revision) return floor === own
    ? `revision regressed from ${floor.revision} to ${observed.revision}` : 'revision regressed'
  if (observed.revision === floor.revision && observed.hash !== floor.hash) return floor === own
    ? `content changed at revision ${floor.revision}` : 'content changed at same revision'
  const ids = new Set(observed.nodes)
  const missing = floor.nodes.findIndex(node => !ids.has(node))
  if (missing < 0) return 'source or identity conflict'
  return floor === own ? `missing prior node at position ${missing + 1}` : 'missing prior node'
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
    if ((!nodes.length && b.revision !== 0) || new Set(nodes).size !== nodes.length) invalid('invalid delivery identities')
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
  read: DeliverySourceReader, signal: AbortSignal, pool?: Pick<import('../compute/pool.js').ComputePool, 'project'>,
  beforeCommit?: () => Promise<void>,
  persist: (write: () => Promise<boolean>) => Promise<boolean> = write => write()) {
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
    b.mapping.mode === 'control' || 'projection' in b.mapping || b.mapping.pause ? b : { ...b, legacyPause: true }) })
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
  async function commit(snapshot: Workspace, changes?: Partial<Pick<Document, 'configuration' | 'bindings' | 'receipts'>>, upgradeKey?: string) {
    const next = changes ? parse({ ...doc, ...changes, revision: increment(doc.revision) }) : doc
    const barriers = new Map(snapshot.barriers.map(b => [b.key, b]))
    for (const binding of next.bindings) {
      const prior = barriers.get(sourceKey(binding.mapping))
      if (prior && !changes) barriers.set(prior.key, reconcileLegacy(prior, mark(binding)))
      else if (!prior || prior.key === upgradeKey || binding.revision > prior.revision && honors(prior, binding)) barriers.set(sourceKey(binding.mapping), mark(binding))
    }
    const candidate = parseWorkspace({ ...snapshot, revision: increment(snapshot.revision), barriers: [...barriers.values()],
      sessions: [...snapshot.sessions.filter(s => s.key !== key), next] })
    signal.throwIfAborted()
    if (beforeCommit) await beforeCommit()
    signal.throwIfAborted()
    if (workspace !== snapshot || !await persist(() => store.compareAndSwap(snapshot.revision, candidate))) conflict()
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
    const { root, text, token } = await read(instance, mapping.source, signal, false, mapping.checkout)
    signal.throwIfAborted()
    if (mapping.checkout && !token?.match(/^(?:[a-f0-9]{40}|[a-f0-9]{64}):.+$/u)) invalid('unverified checkout')
    const { rows, progress, revision, hash } = pool
      ? await pool.project(text, mapping, legacyPause, { lane: 'delivery:' + key + ':' + sourceKey(mapping), signal })
      : extractDelivery(text, mapping, legacyPause)
    signal.throwIfAborted()
    return { root, text, token, rows, progress, binding: { mapping, revision, hash, rootHash: digest(root), nodes: rows.map(row => row.node).sort(),
      ...(legacyPause ? { legacyPause: true as const } : {}) } }
  }
  async function apply(request: unknown, authorize: () => Promise<void>, human = false) {
    await authorize()
    const input = record(request, 'map request')
    const action = input.action
    const preview = action === 'preview'
    // Preview must not migrate an old session journal, even on first access.
    const snapshot = preview ? workspace : await prepare()
    if (preview) await verify(snapshot)
    if (!preview && action !== 'map' && action !== 'unmap') invalid('expected map or unmap')
    record(input, 'map request', ['action', 'expectedRevision', ...(preview ? ['mapping', 'upgrade']
      : action === 'map' ? ['operationId', 'mapping', 'upgrade', 'previewPin'] : ['operationId', 'batch'])])
    const previewPin = input.previewPin === undefined ? undefined : id(input.previewPin, 'previewPin')
    const from = input.upgrade === undefined ? undefined : record(input.upgrade, 'upgrade', ['source', 'revision'])
    const upgrade = from && { source: id(from.source, 'upgrade source'), revision: revision(from.revision, 'upgrade revision') }
    const operationId = preview ? '' : id(input.operationId, 'operationId'), expected = revision(input.expectedRevision, 'expectedRevision')
    const mapping = action === 'unmap' ? undefined : parseDeliveryMapping(input.mapping)
    const batch = mapping?.batch ?? id(input.batch, 'batch')
    const hash = digest(JSON.stringify([action, expected, batch, mapping, ...(upgrade ? [upgrade] : []), ...(previewPin ? [previewPin] : [])]))
    const prior = !preview && doc.receipts.find(r => r.operationId === operationId)
    if (prior) {
      if (prior.hash !== hash) throw new ControlsError('operation-conflict', 'delivery map operationId already used')
      return { action, operationId, appliedRevision: prior.appliedRevision, configuration: doc.configuration, replayed: true }
    }
    if (expected !== doc.configuration) conflict()
    const old = doc.bindings.find(b => b.mapping.batch === batch)
    const bindings = doc.bindings.filter(b => b !== old)
    let transition: Conversion | undefined
    if (mapping) {
      const result = await load(mapping).catch(async error => {
        if (!human || !(error instanceof ControlsError) || error.code !== 'invalid-input') throw error
        await authorize()
        await verify(snapshot)
        return invalid(diagnosis({ mapping }, issue(error)).issue)
      })
      const { binding } = result
      const changed = async (): Promise<never> => {
        if (!human) return conflict()
        await authorize()
        await verify(snapshot)
        const barrier = snapshot.barriers.find(b => b.key === sourceKey(binding.mapping))
        const reason = difference(old, binding, barrier, !!upgrade)
        throw new ControlsError('revision-conflict', diagnosis(binding, reason).issue)
      }
      if (old && (!follows(old, binding) || !upgrade && selectors(old) !== selectors(binding))) return changed()
      if (upgrade) {
        // Only an explicit conversion of this session’s verified dispatch reference.
        // Retain the same file, bytes, publication, stable IDs and workspace watermark.
        if (!old || old.mapping.mode !== 'control' || !('projection' in mapping) || mapping.checkout?.read === 'git'
          || old.mapping.checkout && JSON.stringify(old.mapping.checkout) !== JSON.stringify(mapping.checkout)
          || upgrade.source !== mapping.source || upgrade.revision !== old.revision || old.revision !== binding.revision
          || old.hash !== binding.hash || !compatible(old) || snapshot.sessions.some(other => other.key !== key
            && other.bindings.some(b => sourceKey(b.mapping) === sourceKey(mapping)))) return conflict()
        transition = { before: selectors(old), after: selectors(binding), revision: old.revision,
          content: old.hash, source: sourceKey(mapping) }
      } else if (!compatible(binding)) return changed()
      const pin = digest(JSON.stringify([previewScope, key, expected, mapping, upgrade, binding.hash, binding.rootHash, result.token]))
      if ((upgrade && !preview || previewPin !== undefined) && pin !== previewPin) conflict()
      if (preview || previewPin || upgrade || mapping.checkout || pool) {
        const last = await read(instance, mapping.source, signal, false, mapping.checkout)
        if (result.root !== last.root || result.text !== last.text || result.token !== last.token) conflict()
      }
      bindings.push(binding)
      if (preview) {
        if (identityIndex(bindings).conflicts.size) invalid('conflicting delivery identities')
        await authorize()
        await verify(snapshot)
        return { action, configuration: expected, revision: binding.revision, pin, ruleVersion: selectors(binding), counts: knownCounts(result.rows),
          ...(result.token ? { commit: result.token.split(':')[0] } : {}) }
      }
    } else if (!old) conflict()
    const appliedRevision = increment(expected)
    await authorize()
    const receipt: Receipt = { operationId, hash, appliedRevision, ...(transition ? { conversion: transition } : {}) }
    await commit(snapshot, { configuration: appliedRevision, bindings, receipts: [...doc.receipts, receipt] }, transition?.source)
    return { action, operationId, appliedRevision, configuration: appliedRevision, replayed: false }
  }
  async function view(capacity: number | null): Promise<DeliveryMapView | undefined> {
    const snapshot = await prepare()
    if (!doc.bindings.length) return undefined
    const sources: DeliveryMapView['sources'][number][] = [], bindings = [...doc.bindings]
    const loaded = new Map<string, Awaited<ReturnType<typeof load>>>()
    // Independent documents use independent worker lanes. Preserve original order
    // in the result, regardless of which projection finishes first.
    await Promise.all(doc.bindings.map(async (old, index) => {
      const { source, batch, checkout } = old.mapping
      const location = checkout ? { checkout } : {}
      try {
        const result = await load(old.mapping, old.legacyPause)
        const current = follows(old, result.binding) && compatible(result.binding)
        sources[index] = { batch, source, ...location, ...(result.token ? { commit: result.token.split(':')[0]! } : {}),
          revision: result.binding.revision, readAt: Date.now(), status: current ? 'current' : 'stale',
          ...(!current ? diagnosis(old, difference(old, result.binding, workspace.barriers.find(b => b.key === sourceKey(old.mapping)))) : {}) }
        if (current) {
          loaded.set(batch, result)
          if (result.binding.revision > old.revision) bindings[index] = result.binding
        }
      } catch (error) {
        signal.throwIfAborted()
        sources[index] = { batch, source, ...location, revision: null, readAt: null, status: 'unavailable',
          ...diagnosis(old, issue(error)) }
      }
    }))
    // A worker result is not a lease on the file or the branch. Reopen after
    // all reads, even for a single offloaded or explicitly scoped document.
    await Promise.all(sources.map(async ({ batch, source, checkout }, index) => {
      const first = loaded.get(batch)
      if (!first || (!pool && !checkout && sources.length === 1)) return
      try {
        const latest = await read(instance, source, signal, false, checkout)
        signal.throwIfAborted()
        if (latest.root === first.root && latest.text === first.text && latest.token === first.token) return
      } catch {
        signal.throwIfAborted()
      }
      loaded.delete(batch)
      bindings[index] = doc.bindings[index]!
      sources[index] = { batch, source, ...(checkout ? { checkout } : {}), revision: null, readAt: null, status: 'unavailable',
        ...diagnosis(bindings[index]!, 'source changed or access lost on recheck') }
    }))
    // Test proposed additions together, retaining the reserved identities of unavailable sources.
    const { conflicts } = identityIndex(bindings)
    const rows: DeliveryRow[] = [], progress = { completed: 0, inProgress: 0, blocked: 0 }
    for (const [index, source] of sources.entries()) {
      const result = loaded.get(source.batch)
      if (!result) continue
      if (conflicts.has(source.batch)) {
        sources[index] = { ...source, status: 'stale', ...diagnosis(bindings[index]!, 'delivery identity conflict across sources') }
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
    const complete = sources.every(row => row.status === 'current')
    const partial = complete && knownCounts(rows)
    if (partial && partial.unknown) return { configuration: doc.configuration, rows, sources, used: null, capacity, progress: null, partial }
    const used = complete ? progress.inProgress : null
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
      if ('projection' in mapping) continue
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
  const version = digest(JSON.stringify([configuration, sources.map(({ batch, source, status, revision, commit }) => [batch, source, status, revision, commit])]))
  if (offset > sources.length || (offset || raw.version !== undefined) && raw.version !== version) conflict()
  const page = sources.slice(offset, offset + 1).map(({ batch, source, status, revision, readAt, checkout, commit }) =>
    ({ batch, source, status, revision, readAt, ...(checkout ? { checkout } : {}), ...(commit ? { commit } : {}) }))
  const end = offset + page.length
  return { configuration, sources: page, version, next: end < sources.length ? { action: 'mapped', offset: end, version } : null }
}
