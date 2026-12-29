import { waitForAbort } from './read-wait.js'
import type { InstrumentInstance } from './state.js'
import { array, ControlsError, freeze, id, increment, invalid, record, revision , memoized } from './validation.js'
import { createDomainVersionedStorage, immutableDocumentParser, MemoryVersionedStorage } from './versioned-storage.js'
import type { CleanupWriteProgress, VersionedStorage, VersionedTable } from './versioned-storage.js'

export type HistoryJSON = null | boolean | number | string | readonly HistoryJSON[] | { readonly [key: string]: HistoryJSON }
export interface HistorySource {
  readonly kind: 'authored' | 'program' | 'snapshot'
  readonly domain: string
  readonly author: HistoryJSON
  readonly recordedAt: number | null
  readonly coverage: 'recorded-history' | 'snapshot-only'
}
export interface HistoryObservation {
  readonly kind: string
  readonly recordId: string
  readonly recordKey: string
  readonly version: number
  readonly snapshot: HistoryJSON
  readonly source: HistorySource
  readonly flags?: { readonly done?: boolean; readonly cleanedWorktree?: boolean }
  readonly summary?: string
}
export type HistoryObservationInput = Omit<HistoryObservation, 'snapshot' | 'source'> & {
  readonly snapshot: unknown
  readonly source: Omit<HistorySource, 'author'> & { readonly author: unknown }
}
export interface HistoryRow extends Omit<HistoryObservation,'source'> {
  readonly source: HistorySource | null
  readonly sourceDomain: string
  readonly purged: boolean
  readonly historyId: string
  readonly sequence: number
  readonly capturedAt: number
}
export interface HistoryDocument extends InstrumentInstance {
  readonly schemaVersion: 1
  readonly revision: number
  readonly rows: readonly HistoryRow[]
  readonly contexts: readonly HistoryContext[]
  readonly actions: readonly HistoryActionRecord[]
  readonly suppression: readonly HistorySuppression[]
}
export interface HistorySuppression {readonly kind:string;readonly recordId:string;readonly sourceDomain:string;readonly throughVersion:number}
export interface HistoryContext { readonly kind:string; readonly recordId:string; readonly included:boolean }
export type HistoryAction = {readonly action:'set-context';readonly kind:string;readonly recordId:string;readonly included:boolean}
  | {readonly action:'purge';readonly historyIds?:readonly string[];readonly range?:{readonly fromSequence:number;readonly toSequence:number};readonly archivedOnly?:boolean}
export interface HistoryActionRecord {readonly revision:number;readonly action:HistoryAction;readonly source:HistorySource;readonly capturedAt:number;readonly cleanupBatchId?:string}
export interface HistoryApplyResult {readonly revision:number;readonly operation:HistoryActionRecord|null}
export type HistoryStorage = VersionedStorage<HistoryDocument>
export interface HistoryCursor {
  readonly instrumentInstanceId: string; readonly ownerSessionId: string; readonly controlWorkspaceId: string
  readonly cut: number; readonly after: number; readonly kind: string | null; readonly recordId: string | null
}
export interface HistoryQuery { readonly kind?: string; readonly recordId?: string; readonly limit?: number; readonly cursor?: HistoryCursor }
export type HistorySummary = Omit<HistoryRow, 'snapshot'>
export interface HistoryCoverage {
  readonly sources: readonly { readonly domain:string; readonly coverage:'recorded-history'|'snapshot-only' }[]
  readonly purged: boolean; readonly notRecorded: boolean
}
export interface HistoryPage {
  readonly instance: InstrumentInstance; readonly revision:number; readonly cut:number; readonly total:number
  readonly rows:readonly HistorySummary[]; readonly nextCursor:HistoryCursor|null
  readonly coverage:HistoryCoverage; readonly notRecorded:boolean
}
export interface HistoryDetail {
  readonly revision:number; readonly rows:readonly HistoryRow[]; readonly missingHistoryIds:readonly string[]
  readonly coverage:HistoryCoverage; readonly notRecorded:boolean
  readonly referenceCoverage:readonly {readonly historyId:string;readonly status:HistoryReferenceCoverage}[]
}
export type HistoryReferenceCoverage = 'captured'|'not-captured'|'purged'
function fields(snapshot:HistoryJSON):Readonly<Record<string,HistoryJSON>>|undefined {
  return snapshot!==null&&typeof snapshot==='object'&&!Array.isArray(snapshot)?snapshot as Readonly<Record<string,HistoryJSON>>:undefined
}
const referenceProjection = 'instruments-identity'
export function historyReferenceCoverage(row:HistoryRow):HistoryReferenceCoverage|undefined {
  if(row.sourceDomain!==referenceProjection && row.sourceDomain!=='instruments')return undefined
  if(!(row.kind==='workflow'||row.kind==='ticket'||row.kind==='task-reference'||row.kind==='decision'))return undefined
  if(row.purged)return 'purged'
  if(row.source?.kind!=='authored')return undefined
  const refs=fields(row.snapshot)?.references
  return Array.isArray(refs)&&refs.every(ref=>typeof ref==='string')?'captured':'not-captured'
}
function coverage(rows: readonly HistoryRow[], missing = false): HistoryCoverage {
  const sources = new Map<string,{domain:string;coverage:'recorded-history'|'snapshot-only'}>()
  for(const row of rows) if(row.source) sources.set(JSON.stringify([row.source.domain,row.source.coverage]),{domain:row.source.domain,coverage:row.source.coverage})
  return freeze({sources:[...sources.values()],purged:rows.some(row=>row.purged),notRecorded:rows.length===0 || missing})
}

function json(value: unknown, seen = new Set<object>(), hostDepth?: number): HistoryJSON {
  if (hostDepth !== undefined && hostDepth > 128) invalid('remote JSON exceeds maximum depth')
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
  if (typeof value === 'number' && Number.isFinite(value)) {
    if (hostDepth !== undefined && Object.is(value, -0)) invalid('remote number must be lossless JSON')
    return value
  }
  if (typeof value !== 'object' || value === null || seen.has(value)) invalid('history payload must be finite acyclic JSON')
  seen.add(value)
  let result: HistoryJSON
  const childDepth = hostDepth === undefined ? undefined : hostDepth + 1
  if (Array.isArray(value)) result = array(value, 'history JSON array').map(child => json(child, seen, childDepth))
  else result = Object.fromEntries(Object.entries(record(value, 'history JSON')).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, child]) => [key, json(child, seen, childDepth)]))
  seen.delete(value)
  return result
}
// Preserve all existing opaque keys. Longer keys are the existing wire encoding
// of a pair of business IDs, or an execution ID and its generation. Two 256-unit
// IDs can each require six JSON code units per unit (unpaired surrogates).
function historyRecordKey(value: unknown, where: string): string {
  if (typeof value !== 'string' || value.length <= 256) return id(value, where)
  if (value.length > 2 * 256 * 6 + 7 || !value.startsWith('[')) return id(value, where)
  let parts: unknown
  try { parts = JSON.parse(value) } catch { return id(value, where) }
  if (!Array.isArray(parts) || parts.length !== 2 || JSON.stringify(parts) !== value) return id(value, where)
  id(parts[0], where + ' first component')
  if (typeof parts[1] === 'number') revision(parts[1], where + ' generation')
  else id(parts[1], where + ' second component')
  return value
}
function parseObservation(value: unknown, losslessHostJson = false): HistoryObservation {
  const r = record(value, 'history observation', ['kind','recordId','recordKey','version','snapshot','source','flags','summary'])
  const s = record(r.source, 'history source', ['kind','domain','author','recordedAt','coverage'])
  if (s.kind !== 'authored' && s.kind !== 'program' && s.kind !== 'snapshot') invalid('invalid history source kind')
  if (s.coverage !== 'recorded-history' && s.coverage !== 'snapshot-only') invalid('invalid history source coverage')
  const depth = losslessHostJson ? 0 : undefined
  const result: HistoryObservation = { kind: id(r.kind, 'history kind'), recordId: historyRecordKey(r.recordId, 'recordId'),
    recordKey: historyRecordKey(r.recordKey, 'recordKey'), version: revision(r.version, 'source version'), snapshot: json(r.snapshot, undefined, depth),
    source: {kind:s.kind, domain:id(s.domain,'source domain'), author:json(s.author, undefined, depth),
      recordedAt:s.recordedAt === null ? null : revision(s.recordedAt,'source recordedAt'), coverage:s.coverage},
    ...(r.summary === undefined ? {} : {summary: typeof r.summary === 'string' ? r.summary : invalid('summary must be string')}),
    ...(r.flags === undefined ? {} : {flags:parseFlags(r.flags)}),
  }
  return freeze(result)
}
function parseFlags(value: unknown): NonNullable<HistoryObservation['flags']> {
  const f = record(value, 'history flags', ['done','cleanedWorktree'])
  for (const value of Object.values(f)) if (typeof value !== 'boolean') invalid('history flags must be boolean')
  return { ...(f.done === undefined ? {} : {done:f.done as boolean}), ...(f.cleanedWorktree === undefined ? {} : {cleanedWorktree:f.cleanedWorktree as boolean}) }
}
function entity(value: {readonly kind:string;readonly recordId:string}): string {return JSON.stringify([value.kind,value.recordId])}
function parseSource(value: unknown): HistorySource {
  return parseObservation({kind:'source',recordId:'source',recordKey:'source',version:0,snapshot:null,source:value}).source
}
function parseAction(value: unknown): HistoryAction {
  const input=record(value,'history action')
  if(input.action==='set-context') {
    const a=record(value,'history context action',['action','kind','recordId','included'])
    if(typeof a.included!=='boolean') invalid('invalid history context action')
    return {action:'set-context',kind:id(a.kind,'kind'),recordId:historyRecordKey(a.recordId,'recordId'),included:a.included}
  }
  const a=record(value,'history purge action',['action','historyIds','range','archivedOnly'])
  if(a.action!=='purge') invalid('unknown history action')
  if(a.historyIds===undefined && a.range===undefined) invalid('purge requires explicit historyIds or range')
  const historyIds=a.historyIds===undefined ? undefined : array(a.historyIds,'purge historyIds').map(value=>id(value,'historyId'))
  if(historyIds && (historyIds.length===0 || historyIds.length>100 || new Set(historyIds).size!==historyIds.length)) invalid('purge IDs must be 1..100 unique explicit IDs')
  let range: {fromSequence:number;toSequence:number}|undefined
  if(a.range!==undefined) {const r=record(a.range,'purge range',['fromSequence','toSequence']);range={fromSequence:revision(r.fromSequence,'fromSequence'),toSequence:revision(r.toSequence,'toSequence')};if(range.fromSequence<1 || range.toSequence<range.fromSequence) invalid('invalid purge range')}
  if(a.archivedOnly!==undefined && typeof a.archivedOnly!=='boolean') invalid('archivedOnly must be boolean')
  return {action:'purge',...(historyIds===undefined ? {} : {historyIds}),...(range===undefined ? {} : {range}),archivedOnly:a.archivedOnly===undefined ? range!==undefined : a.archivedOnly as boolean}
}
function latest(rows: readonly HistoryRow[]): readonly HistoryRow[] {
  const map=new Map<string,HistoryRow>()
  for(const row of rows) {const prior=map.get(entity(row));if(!prior || prior.sourceDomain!==row.sourceDomain || row.version>=prior.version) map.set(entity(row),row)}
  return [...map.values()]
}
// Keep the original sequence space and opaque IDs on disk. Only the live domains
// may participate in reads, context, locator resolution or user-directed cleanup.
const retiredKinds = new Set(['ticket', 'decision', 'viewer', 'ticket-window', 'window-ticket', 'pending-release', 'task-progress',
  'worktree', 'worktrees', 'worktree-binding', 'worktree-observation', 'resource', 'resources'])
// Session decisions used a prefix; business identity writes used a bare SHA-256.
// Keep stored receipts intact, but never inject or retry those retired outboxes.
export function retiredNotification(notificationId: unknown): boolean {
  return typeof notificationId === 'string' && (notificationId.startsWith('decision:') || /^[a-f0-9]{64}$/u.test(notificationId))
}
function visible(row: HistoryRow): boolean {
  if (row.sourceDomain === 'runtime' && row.kind === 'notification' && retiredNotification(row.recordId)) return false
  return !retiredKinds.has(row.kind) && row.sourceDomain !== 'worktree-bindings' && row.sourceDomain !== 'worktree-observations'
    && row.sourceDomain !== 'resources' && !(row.kind === 'task-reference' && fields(row.snapshot)?.progress !== undefined)
}
function inContext(row: HistoryRow, included: (key: string) => boolean | undefined): boolean {
  if(row.purged) return false
  return included(entity(row)) ?? !row.flags?.done
}
function identity(value: HistoryObservation | HistoryRow): string { return JSON.stringify([value.kind,value.recordId,value.version,'sourceDomain' in value ? value.sourceDomain : value.source.domain]) }
function suppressionKey(value: {readonly kind:string;readonly recordId:string;readonly sourceDomain:string}): string {return JSON.stringify([value.kind,value.recordId,value.sourceDomain])}
// Both operands are detached, canonical JSON. Compare every field without
// allocating two escaped strings (which can be much larger than the bodies).
function sameJson(a: HistoryJSON, b: HistoryJSON): boolean {
  if (a === b) return true
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((value, index) => sameJson(value, b[index]!))
  if (Array.isArray(b)) return false
  const left = a as Readonly<Record<string, HistoryJSON>>, right = b as Readonly<Record<string, HistoryJSON>>
  const keys = Object.keys(left)
  return keys.length === Object.keys(right).length && keys.every(key => Object.hasOwn(right, key) && sameJson(left[key]!, right[key]!))
}
function sameObservation(row: HistoryRow, next: HistoryObservation): boolean {
  // The index has already compared kind, entity, version and source domain.
  // recordKey is an alias, not an equality operand. Keep source/flags semantics.
  const a = row.source, b = next.source
  return a !== null && a.kind === b.kind && a.recordedAt === b.recordedAt && a.coverage === b.coverage
    && row.summary === next.summary && (row.flags === undefined) === (next.flags === undefined)
    && row.flags?.done === next.flags?.done && row.flags?.cleanedWorktree === next.flags?.cleanedWorktree
    && sameJson(a.author, b.author) && sameSnapshot(row, next.snapshot)
}
function sameSnapshot(row:HistoryRow,snapshot:HistoryJSON):boolean {
  if(sameJson(row.snapshot,snapshot))return true
  const old=fields(row.snapshot),next=fields(snapshot)
  if(!old||!next||Object.hasOwn(old,'references')||Object.hasOwn(next,'policySelection')||historyReferenceCoverage(row)!=='not-captured'||
     !Array.isArray(next.references)||!next.references.every(ref=>typeof ref==='string'))return false
  // Before reference coverage was recorded, these exact authored rows omitted only
  // references. Match that legacy projection without rewriting or inventing old facts.
  const {references:_references,...legacy}=next
  return sameJson(old,legacy)
}
export function initialHistoryDocument(instance: InstrumentInstance): HistoryDocument {
  return parseHistoryDocument({...instance,schemaVersion:1,revision:0,rows:[],contexts:[],actions:[],suppression:[]})
}
const preparedRows = new WeakSet<object>()
function prepareRow(row: HistoryRow): HistoryRow {
  // The nested observation has already been detached, validated and frozen.
  preparedRows.add(row)
  return Object.freeze(row)
}
function parseHistoryRow(value: unknown): HistoryRow {
  if (typeof value === 'object' && value !== null && preparedRows.has(value)) return value as HistoryRow
  const r = record(value,'history row',['historyId','sequence','capturedAt','kind','recordId','recordKey','version','snapshot','source','flags','summary','sourceDomain','purged'])
  const {historyId,sequence,capturedAt,sourceDomain,purged,...observation} = r
  if(typeof purged!=='boolean') invalid('history row purged must be boolean')
  const domain=id(sourceDomain,'sourceDomain')
  if(purged && (r.snapshot!==null || r.source!==null || r.summary!==undefined)) invalid('purged history payload must be redacted')
  const parsed=parseObservation(purged ? {...observation,source:{kind:'snapshot',domain,author:null,recordedAt:null,coverage:'snapshot-only'}} : observation)
  if(parsed.source.domain!==domain) invalid('history source domain mismatch')
  return prepareRow({...parsed,source:purged ? null : parsed.source,sourceDomain:domain,purged,historyId:id(historyId,'historyId'),sequence:revision(sequence,'sequence'),capturedAt:revision(capturedAt,'capturedAt')})
}
export const parseHistoryDocument = immutableDocumentParser((value): HistoryDocument => {
  try {
    const d = record(value,'history document',['schemaVersion','revision','instrumentInstanceId','ownerSessionId','controlWorkspaceId','rows','contexts','actions','suppression'])
    if(d.schemaVersion !== 1) invalid('unsupported history schema')
    // Rows already validated by an earlier parse are reused by identity instead of
    // re-validating and re-freezing every payload: history is re-parsed once per capture
    // and grew with the store, so an unchanged row must not cost anything again.
    const rows = array(d.rows,'history rows').map(value => memoized(value, parseHistoryRow))
    if(rows.some((row,index)=>row.sequence !== index+1 || row.historyId !== 'h:'+row.sequence) || new Set(rows.map(identity)).size !== rows.length) invalid('duplicate or invalid history sequence')
    const contexts=array(d.contexts,'history contexts').map(value=>{const c=record(value,'context',['kind','recordId','included']);if(typeof c.included!=='boolean') invalid('context included must be boolean');return {kind:id(c.kind,'kind'),recordId:historyRecordKey(c.recordId,'recordId'),included:c.included}})
    if(contexts.length) {
      const rowEntities = new Set(rows.map(entity))
      const contextKeys = contexts.map(entity)
      if(new Set(contextKeys).size!==contexts.length || contextKeys.some(key=>!rowEntities.has(key))) invalid('duplicate or unrecorded history context')
    }
    const actions=array(d.actions,'history actions').map(value=>{const a=record(value,'history action record',['revision','action','source','capturedAt','cleanupBatchId']);return {revision:revision(a.revision,'action revision'),action:parseAction(a.action),source:parseSource(a.source),capturedAt:revision(a.capturedAt,'action capturedAt'),...(a.cleanupBatchId===undefined?{}:{cleanupBatchId:id(a.cleanupBatchId,'cleanup batch ID')})}})
    if(actions.some(a=>a.source.kind==='snapshot' || a.source.author===null)) invalid('history action requires actual author source')
    if(actions.some((a,index)=>a.revision<1 || a.revision>Number(d.revision) || index>0 && a.revision<=actions[index-1]!.revision)) invalid('invalid history action revisions')
    const cleanupBatchIds=new Set<string>()
    let purgedIds:Set<string>|undefined
    for(const entry of actions) if(entry.cleanupBatchId!==undefined) {
      const redacted=purgedIds??=new Set(rows.filter(row=>row.purged).map(row=>row.historyId))
      if(cleanupBatchIds.has(entry.cleanupBatchId)||entry.source.domain!=='source-cleanup'||entry.action.action!=='purge'||!entry.action.historyIds||entry.action.range!==undefined||entry.action.archivedOnly||entry.action.historyIds.some(id=>!redacted.has(id))) invalid('invalid cleanup batch evidence')
      cleanupBatchIds.add(entry.cleanupBatchId)
    }
    const suppression=array(d.suppression,'history suppression').map(value=>{const s=record(value,'suppression',['kind','recordId','sourceDomain','throughVersion']);return {kind:id(s.kind,'kind'),recordId:historyRecordKey(s.recordId,'recordId'),sourceDomain:id(s.sourceDomain,'sourceDomain'),throughVersion:revision(s.throughVersion,'throughVersion')}})
    const lastPurgedVersion = new Map<string, number>()
    for(const row of rows) if(row.purged) {
      const key = suppressionKey(row)
      lastPurgedVersion.set(key, Math.max(lastPurgedVersion.get(key) ?? 0, row.version))
    }
    const suppressionByKey = new Map(suppression.map(row=>[suppressionKey(row),row.throughVersion]))
    if(suppressionByKey.size!==suppression.length || suppressionByKey.size!==lastPurgedVersion.size
      || [...suppressionByKey].some(([key,throughVersion])=>lastPurgedVersion.get(key)!==throughVersion)) invalid('purged history requires matching durable suppression metadata')
    return Object.freeze({schemaVersion:1,revision:revision(d.revision,'history revision'),instrumentInstanceId:id(d.instrumentInstanceId,'instance'),
      ownerSessionId:id(d.ownerSessionId,'owner'),controlWorkspaceId:id(d.controlWorkspaceId,'workspace'),rows:Object.freeze(rows),contexts:freeze(contexts),actions:freeze(actions),suppression:freeze(suppression)})
  } catch(error) { throw new ControlsError('invalid-state','invalid history document: '+String(error)) }
})
function scopedParser(instance: InstrumentInstance): (value: unknown) => HistoryDocument {
  return value => {
    const d = parseHistoryDocument(value)
    if (d.instrumentInstanceId !== instance.instrumentInstanceId || d.ownerSessionId !== instance.ownerSessionId || d.controlWorkspaceId !== instance.controlWorkspaceId) throw new ControlsError('association-conflict','history storage identity differs from scoped instance')
    return d
  }
}
export class MemoryHistoryStorage extends MemoryVersionedStorage<HistoryDocument> {
  constructor(instance: InstrumentInstance, seed?: unknown) { super(scopedParser(initialHistoryDocument(instance)),seed) }
}
const domainAdapters = new WeakMap<object, Map<string, HistoryStorage>>()
export function createDomainHistoryStorage(table: VersionedTable<HistoryDocument>, instance: InstrumentInstance): HistoryStorage {
  const owner = initialHistoryDocument(instance)
  let cache = domainAdapters.get(table)
  if(!cache) {cache = new Map();domainAdapters.set(table,cache)}
  const key = owner.ownerSessionId
  let storage = cache.get(key)
  if(!storage) { storage = createDomainVersionedStorage(table,key,scopedParser(owner));cache.set(key,storage) }
  const parse = scopedParser(owner)
  return {async read(){const raw = await storage.read(); return raw === undefined ? undefined : parse(raw)},
    compareAndSwap(expectedRevision,next){return storage.compareAndSwap(expectedRevision,parse(next))}}
}
// Keys come only from load()'s scoped parsed immutable document, never a caller's frozen
// assertion. A new context/purge/capture document naturally invalidates this projection.
// Values contain summaries only: do not retain a second graph of historical payloads.
const activeContexts = new WeakMap<HistoryDocument, readonly HistorySummary[]>()
const captureIndexes = new WeakMap<HistoryDocument, { readonly rows: ReadonlyMap<string, HistoryRow>; readonly suppression: ReadonlyMap<string, number> }>()
function captureIndex(document: HistoryDocument) {
  let known = captureIndexes.get(document)
  if (!known) {
    known = { rows: new Map(document.rows.map(row => [identity(row), row])),
      suppression: new Map(document.suppression.map(row => [suppressionKey(row), row.throughVersion])) }
    captureIndexes.set(document, known)
  }
  return known
}
/** Trusted scoped core. Runtime must authorize owner/assignment before every call. */
export class SessionHistory {
  private readonly instance: InstrumentInstance
  constructor(instance: InstrumentInstance, private readonly storage: HistoryStorage, private readonly now: () => number = Date.now) {
    const d = initialHistoryDocument(instance)
    this.instance = freeze({instrumentInstanceId:d.instrumentInstanceId,ownerSessionId:d.ownerSessionId,controlWorkspaceId:d.controlWorkspaceId})
  }
  private async load(signal?: AbortSignal): Promise<HistoryDocument> {
    const read = () => this.storage.read()
    const value = await (signal === undefined ? read() : waitForAbort(signal, read))
    signal?.throwIfAborted()
    return value === undefined ? initialHistoryDocument(this.instance) : scopedParser(this.instance)(value)
  }
  async capture(input: readonly HistoryObservationInput[], options?: { readonly losslessHostJson?: true; readonly signal?: AbortSignal; readonly verifyPrepared?: () => Promise<void> }): Promise<{readonly revision:number}> {
    const signal = options?.signal
    signal?.throwIfAborted()
    // Host business records used to be detached once by parseHostJson and then
    // again by parseObservation. Enforce both contracts during one traversal.
    const observations = array(input,'observations').map(value => parseObservation(value, options?.losslessHostJson))
    const capturedAt = revision(this.now(),'capturedAt')
    for(let attempt=0;attempt<32;attempt++) {
      const current = await this.load(signal)
      signal?.throwIfAborted()
      const index = captureIndex(current), added = new Map<string,HistoryRow>()
      for(let observation of observations) {
        let sourceDomain=observation.source.domain
        const through = index.suppression.get(suppressionKey({...observation,sourceDomain}))
        if(through !== undefined && observation.version<=through) continue
        let key=identity(observation), old=added.get(key) ?? index.rows.get(key)
        // Older captures include a carried marker even on identity puts. Preserve the
        // hidden copy and its ID; require an exact match after removing just that marker.
        if(old && sourceDomain==='instruments' && observation.kind==='task-reference' && observation.source.kind==='authored'
          && fields(old.snapshot)?.progress!==undefined && fields(observation.snapshot)?.progress===undefined){
          const {progress:_marker,...snapshot}=fields(old.snapshot)!
          if(!sameObservation({...old,snapshot},observation))throw new ControlsError('operation-conflict','history source version changed payload')
          sourceDomain=referenceProjection
          observation={...observation,source:Object.freeze({...observation.source,domain:sourceDomain})}
          const suppressed=index.suppression.get(suppressionKey({...observation,sourceDomain}))
          if(suppressed!==undefined && observation.version<=suppressed)continue
          key=identity(observation)
          old=added.get(key)??index.rows.get(key)
        }
        if(old) {
          if(old.purged) continue
          if(!sameObservation(old,observation)) throw new ControlsError('operation-conflict','history source version changed payload')
          continue
        }
        const sequence=increment(current.rows.length+added.size)
        added.set(key,prepareRow({...observation,sourceDomain,purged:false,sequence,historyId:'h:'+sequence,capturedAt}))
      }
      const next=added.size===0 ? undefined : parseHistoryDocument({...current,revision:increment(current.revision),rows:[...current.rows,...added.values()]})
      // The preparation read may have outlasted the authority under which it was started.
      if(options?.verifyPrepared!==undefined)await options.verifyPrepared()
      signal?.throwIfAborted()
      if(next===undefined)return freeze({revision:current.revision})
      // A started CAS may have taken effect; always await its actual outcome.
      if(await this.storage.compareAndSwap(current.revision,next)) return freeze({revision:next.revision})
      signal?.throwIfAborted()
    }
    throw new ControlsError('concurrent-update','history changed repeatedly')
  }
  async activeContext(): Promise<readonly HistorySummary[]> {
    const d=await this.load(), cached=activeContexts.get(d)
    if(cached!==undefined)return cached
    const contexts=new Map(d.contexts.map(context=>[entity(context),context.included]))
    const included=(key:string)=>contexts.get(key)
    const current=freeze(latest(d.rows.filter(visible)).filter(row=>inContext(row,included))
      .map(({snapshot:_snapshot,...summary})=>summary))
    activeContexts.set(d,current)
    return current
  }
  async apply(input: HistoryAction, trustedSource: HistorySource, signal?: AbortSignal): Promise<HistoryApplyResult> {
    return this.applyAction(input,trustedSource,signal)
  }
  /** Scoped cleanup only: retain exactly which rows this plan newly suppressed, in the same CAS. */
  async suppressCleanupBatch(batchId:string, historyIds:readonly string[], trustedSource:HistorySource, signal?:AbortSignal, progress?:CleanupWriteProgress):Promise<number> {
    const {operation}=await this.applyAction({action:'purge',historyIds,archivedOnly:false},trustedSource,signal,id(batchId,'cleanup batch ID'),progress)
    return operation?.action.action==='purge'?operation.action.historyIds!.length:0
  }
  private async applyAction(input:HistoryAction,trustedSource:HistorySource,signal?:AbortSignal,cleanupBatchId?:string,progress?:CleanupWriteProgress):Promise<HistoryApplyResult> {
    const action=parseAction(input), source=parseSource(trustedSource), capturedAt=revision(this.now(),'action capturedAt')
    if(source.kind==='snapshot' || source.author===null) invalid('history actions require a trusted actual author source')
    for(let attempt=0;attempt<32;attempt++) {
      signal?.throwIfAborted()
      const d=await this.load()
      signal?.throwIfAborted()
      if(cleanupBatchId!==undefined){
        const prior=d.actions.find(entry=>entry.cleanupBatchId===cleanupBatchId)
        if(prior!==undefined){
          if(prior.action.action!=='purge'||action.action!=='purge'||!prior.action.historyIds!.every(id=>action.historyIds!.includes(id))||!sameJson(prior.source.author,source.author)) throw new ControlsError('operation-conflict','cleanup batch identity differs from the recorded operation')
          return freeze({revision:d.revision,operation:prior})
        }
        progress?.(false)
      }
      let contexts=d.contexts, rows=d.rows, suppression=d.suppression
      let recordedAction=action
      if(action.action==='set-context') {
        if(!d.rows.some(row=>visible(row)&&entity(row)===entity(action))) invalid('context record is not recorded')
        const prior=d.contexts.find(c=>entity(c)===entity(action))
        if(prior?.included===action.included) return freeze({revision:d.revision,operation:null})
        contexts=[...d.contexts.filter(c=>entity(c)!==entity(action)),{kind:action.kind,recordId:action.recordId,included:action.included}]
      } else {
        if(action.historyIds?.some(historyId=>!d.rows.some(row=>visible(row)&&row.historyId===historyId))) invalid('purge explicit historyId is not recorded')
        if(action.range && action.range.toSequence>d.rows.length) invalid('purge range exceeds recorded history')
        const included=(key:string)=>d.contexts.find(context=>entity(context)===key)?.included
        const active=new Set(latest(d.rows.filter(visible)).filter(row=>inContext({...row,purged:false},included)).map(entity))
        const targets=d.rows.filter(row=>visible(row)&&!row.purged && (action.historyIds?.includes(row.historyId) || action.range && row.sequence>=action.range.fromSequence && row.sequence<=action.range.toSequence) && (!action.archivedOnly || !active.has(entity(row))))
        if(targets.length===0) return freeze({revision:d.revision,operation:null})
        const ids=new Set(targets.map(row=>row.historyId)), high=new Map(d.suppression.map(s=>[suppressionKey(s),s]))
        if(cleanupBatchId!==undefined) recordedAction={action:'purge',historyIds:[...ids],archivedOnly:false}
        for(const row of targets) {const key=suppressionKey(row), prior=high.get(key);high.set(key,{kind:row.kind,recordId:row.recordId,sourceDomain:row.sourceDomain,throughVersion:Math.max(prior?.throughVersion ?? 0,row.version)})}
        suppression=[...high.values()]
        rows=d.rows.map(row=>{if(!ids.has(row.historyId)) return row;const {summary:_summary,...rest}=row;return {...rest,snapshot:null,source:null,purged:true}})
      }
      const operation={revision:increment(d.revision),action:recordedAction,source,capturedAt,...(cleanupBatchId===undefined?{}:{cleanupBatchId})}
      const next=parseHistoryDocument({...d,revision:operation.revision,contexts,rows,suppression,actions:[...d.actions,operation]})
      signal?.throwIfAborted()
      progress?.(true)
      if(await this.storage.compareAndSwap(d.revision,next)) return freeze({revision:next.revision,operation})
      progress?.(false)
      signal?.throwIfAborted()
    }
    throw new ControlsError('concurrent-update','history changed repeatedly')
  }
  /** Aggregate documents already are lossless materializations, not destructive event replay. */
  async compact(): Promise<{readonly revision:number}> { const d=await this.load();return freeze({revision:d.revision}) }
  async query(input: HistoryQuery = {}): Promise<HistoryPage> {
    return (await this.queryWithSources(input)).page
  }
  /** Internal model projection: the summaries and bodies are from one scoped immutable load. */
  async queryWithSources(input: HistoryQuery): Promise<{ readonly page: HistoryPage; readonly rows: readonly HistoryRow[] }> {
    const q=record(input,'history query',['kind','recordId','limit','cursor'])
    const kind=q.kind===undefined ? null : id(q.kind,'kind'), recordId=q.recordId===undefined ? null : historyRecordKey(q.recordId,'recordId')
    const limit=q.limit===undefined ? 50 : revision(q.limit,'limit')
    if(limit<1 || limit>100) invalid('history limit must be between 1 and 100')
    const d=await this.load()
    let cut=d.rows.length, after=0
    if(q.cursor!==undefined) {
      const c=record(q.cursor,'history cursor',['instrumentInstanceId','ownerSessionId','controlWorkspaceId','cut','after','kind','recordId'])
      if(c.instrumentInstanceId!==d.instrumentInstanceId || c.ownerSessionId!==d.ownerSessionId || c.controlWorkspaceId!==d.controlWorkspaceId || c.kind!==kind || c.recordId!==recordId) invalid('history cursor scope/filter mismatch')
      cut=revision(c.cut,'cursor cut'); after=revision(c.after,'cursor after')
      if(cut>d.rows.length || after>cut) invalid('history cursor exceeds stored cut')
    }
    const selected=d.rows.filter(row=>visible(row)&&row.sequence<=cut && (kind===null || row.kind===kind) && (recordId===null || row.recordId===recordId))
    const rows=selected.filter(row=>row.sequence>after).slice(0,limit)
    const last=rows.at(-1)
    const nextCursor=last && selected.some(row=>row.sequence>last.sequence) ? {...this.instance,cut,after:last.sequence,kind,recordId} : null
    const cov=coverage(selected)
    const page=freeze({instance:this.instance,revision:d.revision,cut,total:selected.length,rows:rows.map(({snapshot:_snapshot,...summary})=>summary),nextCursor,coverage:cov,notRecorded:cov.notRecorded})
    return {page,rows:Object.freeze(rows)}
  }
  /** Current body selection only, from the scoped validated store; tombstones are not bodies. */
  async selectBody(matches: (row: HistoryRow) => boolean): Promise<HistoryRow | null> {
    const cut=await this.load()
    return cut.rows.find(row=>visible(row)&&!row.purged&&matches(row))??null
  }
  async detail(historyIds: readonly string[]): Promise<HistoryDetail> {
    const ids=array(historyIds,'historyIds').map(value=>id(value,'historyId'))
    if(ids.length>20) invalid('history detail accepts at most 20 historyIds')
    if(new Set(ids).size!==ids.length) invalid('history detail IDs must be unique')
    const d=await this.load(), rows:HistoryRow[]=[], missingHistoryIds:string[]=[]
    for(const historyId of ids){
      // The scoped parser proves rows are contiguous and IDs are exactly h:<sequence>.
      // Treat the number only as an index hint; aliases must still be reported missing.
      const sequence=historyId.startsWith('h:')?Number(historyId.slice(2)):NaN
      const row=Number.isSafeInteger(sequence)&&sequence>0&&sequence<=d.rows.length?d.rows[sequence-1]:undefined
      if(row?.historyId===historyId&&visible(row))rows.push(row)
      else missingHistoryIds.push(historyId)
    }
    const cov=coverage(rows,missingHistoryIds.length>0)
    const referenceCoverage=freeze(rows.flatMap(row=>{const status=historyReferenceCoverage(row);return status===undefined?[]:[{historyId:row.historyId,status}]}))
    // The scoped document already deeply froze every row. Freeze only the new
    // containers rather than revisiting bodies that the model budget may defer.
    return Object.freeze({revision:d.revision,rows:Object.freeze(rows),missingHistoryIds:Object.freeze(missingHistoryIds),coverage:cov,notRecorded:cov.notRecorded,referenceCoverage})
  }
}
