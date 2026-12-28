import { setImmediate as yieldToHost } from 'node:timers/promises'
import { boundedArray, capacity, id, increment, invalid, record, revision } from './validation.js'
import { digest } from './delivery-map-source.js'
import type { InstrumentInstance } from './state.js'
import type { DeliverySourceReader } from './delivery-map.js'
import type { DecisionDirectoryReader } from './decision-directory.js'
import { extractDecisionMember, validateDecisionLinks, type DecisionLinks, type DecisionMapping, type DecisionMapRow, type Mark } from './decision-map-source.js'

// Durable evidence, not a question store. Never retain question text, answer text or request IDs here.
type MemberMark = Mark & { documentRevision: number; documentHash: string; firstSeen: number }
export interface CollectionBarrier {
  key: string; root: string; selectors: string; revision: number; hash: string; collection: string; marks: readonly MemberMark[]
  branch: string; retired: readonly string[]
}
const MAX_MEMBERS = 100_000
function fingerprint(value: unknown) {
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/u.test(value)) invalid('invalid decision proof')
  return value
}
export function parseCollectionBarrier(value: unknown): CollectionBarrier {
  const b = record(value, 'collection barrier', ['key','root','selectors','revision','hash','collection','marks','branch','retired'])
  const generation = capacity(b.revision, 'observation generation')
  const marks = boundedArray(b.marks, 'member watermarks', MAX_MEMBERS).map(entry => {
    const m = record(entry, 'member proof', ['key','length','hash','intakeLength','documentRevision','documentHash','firstSeen'])
    const firstSeen = capacity(m.firstSeen, 'first observation')
    if (firstSeen > generation) invalid('invalid first observation')
    return { key: fingerprint(m.key), length: capacity(m.length, 'history length'), hash: fingerprint(m.hash),
      intakeLength: revision(m.intakeLength, 'intake length'), documentRevision: capacity(m.documentRevision, 'file revision'),
      documentHash: fingerprint(m.documentHash), firstSeen }
  })
  if (new Set(marks.map(m => m.key)).size !== marks.length || digest(JSON.stringify(marks)) !== b.hash) invalid('inconsistent collection watermarks')
  return { key: fingerprint(b.key), root: fingerprint(b.root), selectors: fingerprint(b.selectors), revision: generation,
    branch: id(b.branch, 'branch'), retired: boundedArray(b.retired, 'retired sources', 256).map(fingerprint),
    hash: fingerprint(b.hash), collection: id(b.collection, 'collection id'), marks }
}

// A disposable index retains only open rows, edge identities and version evidence. Its token is
// never sufficient for access: directory reads and the final guard always go through the host.
type Entry = { mark: MemberMark; links: DecisionLinks; row?: DecisionMapRow; bytes: number }
interface Index {
  readonly token: string; readonly barrier: CollectionBarrier; readonly entries: ReadonlyMap<string, Entry>
  readonly rows: readonly DecisionMapRow[]
}
const indices = new WeakMap<DecisionDirectoryReader, Map<string, Index>>()
function namespace(instance: InstrumentInstance, mapping: DecisionMapping) {
  return JSON.stringify([instance.controlWorkspaceId, instance.instrumentInstanceId, instance.ownerSessionId, mapping])
}
export function forgetCollection(reader: DecisionDirectoryReader | undefined, instance: InstrumentInstance, mapping: DecisionMapping) {
  if (reader) indices.get(reader)?.delete(namespace(instance, mapping))
}

function validateName(mapping: DecisionMapping, relative: string) {
  const { prefix, extension, layout } = mapping.collection!
  const parts = relative.split('/'), name = parts.pop()!
  if (layout === 'flat' ? parts.length !== 0 : parts.length !== 1 || !/^[0-9]{4}-[0-9]{2}$/u.test(parts[0]!)) invalid('invalid collection directory')
  if (!name.startsWith(prefix + '-') || !name.endsWith('.' + extension) || !/^[0-9]{8}-[0-9]{4}$/u.test(name.slice(prefix.length + 1, -extension.length - 1))) invalid('invalid member name')
  return digest(name.slice(0, -extension.length - 1))
}

export async function loadCollection(instance: InstrumentInstance, mapping: DecisionMapping, key: string, selectors: string,
  previous: CollectionBarrier | undefined, directory: DecisionDirectoryReader, read: DeliverySourceReader, signal: AbortSignal, force: boolean, handoff = false) {
  const cache = indices.get(directory) ?? new Map<string, Index>()
  indices.set(directory, cache)
  const scope = namespace(instance, mapping), cached = cache.get(scope)
  const prior = previous && cached?.barrier.hash === previous.hash && cached.barrier.revision === previous.revision
    && cached.barrier.root === previous.root ? cached : undefined
  const cut = await directory(instance, mapping, signal, force ? undefined : prior?.token)
  signal.throwIfAborted()
  const root = digest(JSON.stringify([cut.root, cut.identity]))
  if (previous && !handoff && (previous.root !== root || previous.branch !== mapping.collection!.branch)) invalid('collection root changed')
  const { files, changed } = cut
  if ((files === undefined) === (changed === undefined) || (!files && (force || !prior)) || !cut.token || !cut.identity)
    invalid('missing directory coverage')
  const paths = (files ?? changed)!
  if (paths.length > MAX_MEMBERS || new Set(paths).size !== paths.length) invalid('ambiguous directory listing')
  const verify = () => cut.verify(signal)
  function result(index: Index) {
    const { barrier, rows } = index
    return { verify, revision: barrier.revision, hash: barrier.hash, rows,
      next: !handoff && previous?.revision === barrier.revision ? undefined : barrier,
      publish() {
        cache.delete(scope)
        if (cache.size >= 8) cache.delete(cache.keys().next().value!)
        cache.set(scope, index)
      } }
  }
  if (prior && changed?.length === 0) return result(prior.token === cut.token ? prior : { ...prior, token: cut.token })

  const generation = increment(previous?.revision ?? 0)
  const old = new Map(previous?.marks.map(m => [m.key, m]))
  const entries = new Map(files ? undefined : prior?.entries)
  let readBytes = 0
  for (let start = 0; start < paths.length; start += 8) {
    signal.throwIfAborted()
    const batch = paths.slice(start, start + 8)
    const keys = batch.map(path => validateName(mapping, path))
    // Finish all issued reads on failure. No unbounded Promise.all over a cold directory.
    const results = await Promise.allSettled(batch.map(path => read(instance, `${mapping.source}/${path}`, signal)))
    signal.throwIfAborted()
    for (const [i, item] of results.entries()) {
      if (item.status === 'rejected') throw item.reason
      const { root: workspace, text } = item.value, path = batch[i]!, priorEntry = prior?.entries.get(path)
      const bytes = Buffer.byteLength(text)
      readBytes += bytes
      if (workspace !== cut.root || readBytes > 128 * 1024 * 1024) invalid('collection read exceeds scope')
      if (priorEntry && digest(text) === priorEntry.mark.documentHash) { entries.set(path, priorEntry); continue }
      const before = old.get(keys[i]!)
      const { row, links, mark, diverged } = extractDecisionMember(text, mapping, path, before)
      const documentRevision = row.documentRevision!, documentHash = row.documentHash!
      if (diverged || mark.key !== keys[i] || before && (documentRevision < before.documentRevision
        || documentRevision === before.documentRevision && documentHash !== before.documentHash))
        invalid('decision member history changed')
      const firstSeen = before?.firstSeen ?? generation
      entries.set(path, { links, bytes, mark: { key: mark.key, length: mark.length, hash: mark.hash,
        intakeLength: mark.intakeLength!, documentRevision, documentHash, firstSeen },
        ...(row.value.pending && { row: { ...row, firstSeen } }) })
    }
    if (start + batch.length < paths.length) await yieldToHost(undefined, { signal })
  }
  let bytes = 0, openBytes = 0
  const rows: DecisionMapRow[] = [], links: DecisionLinks[] = [], marks: MemberMark[] = []
  for (const entry of entries.values()) {
    bytes += entry.bytes
    if (entry.row) { rows.push(entry.row); openBytes += entry.bytes }
    marks.push(entry.mark); old.delete(entry.mark.key); links.push(entry.links)
  }
  if (old.size || entries.size > MAX_MEMBERS || bytes > 128 * 1024 * 1024 || openBytes > 16 * 1024 * 1024 || rows.length > 4096)
    invalid('missing member or excessive decision collection')
  validateDecisionLinks(links)
  marks.sort((a,b) => a.key < b.key ? -1 : a.key === b.key ? 0 : 1)
  rows.sort((a,b) => a.decisionId < b.decisionId ? -1 : a.decisionId === b.decisionId ? 0 : 1)
  const hash = digest(JSON.stringify(marks))
  if (handoff && previous?.hash !== hash) invalid('handoff requires the exact prior collection')
  const retired = new Set(previous?.retired)
  if (handoff && previous) retired.add(previous.key)
  retired.delete(key)
  const barrier = !handoff && previous?.hash === hash ? previous : { key, root, selectors, collection: mapping.collection!.id,
    branch: mapping.collection!.branch, retired: [...retired], revision: generation, hash, marks }
  return result({ entries, barrier, rows, token: cut.token })
}
