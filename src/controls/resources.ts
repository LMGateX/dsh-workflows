import { randomUUID } from 'node:crypto'
import { isAbsolute, normalize } from 'node:path'
function resourceContributesToConsumption(row: ResourceRecord): boolean {
  return row.status !== 'retired' || row.identity.ownership !== 'owned'
}
import { array, boolean, freeze, id, increment, memoized, record, revision } from './validation.js'
import { createDomainVersionedStorage, immutableDocumentParser, MemoryVersionedStorage, versionedTableProof } from './versioned-storage.js'
import type { VersionedStorage, VersionedTable } from './versioned-storage.js'

export type ResourceErrorCode = 'access-denied' | 'resource-busy' | 'identity-conflict' | 'unsupported' | 'quarantined' | 'invalid-state' | 'concurrent-update'
export class ResourceError extends Error {
  override readonly name = 'ResourceError'
  constructor(readonly code: ResourceErrorCode, message: string) { super(message) }
}
export interface ResourceActor { readonly controlWorkspaceId: string; readonly instrumentInstanceId: string; readonly authorId: string }
/** Host-authenticated identity and existing access rights, never model claims. */
export interface ResourceAuthority {
  authorize(principal: string, access: 'read' | 'create' | 'borrow' | 'write' | 'retire', resource?: ResourceRecord): Promise<ResourceActor>
}
export interface CreateWorktree { readonly repositoryPath: string; readonly root: string; readonly name: string; readonly startPoint: string }
export interface GitWorktreeIdentity {
  readonly repositoryPath: string
  readonly root: string
  readonly path: string
  readonly gitCommonDir: string
  readonly gitCommonDirIdentity: string
  readonly gitDir: string | null
  readonly gitDirIdentity: string | null
  readonly pathIdentity: string | null
  readonly rootIdentity: string
  readonly branchRef: string | null
  readonly branchOwned: boolean
  readonly ownership: 'owned' | 'borrowed'
  readonly baseOid: string
}
export interface GitWorktreeFacts {
  readonly identityVerified: boolean; readonly exists: boolean
  readonly tracked: readonly string[]; readonly untracked: readonly string[]; readonly ignored: readonly string[]
  readonly headOid: string | null; readonly branchOid: string | null
  readonly digest: string
}
export type RetireDisposition = {
  readonly kind: 'remove-clean' | 'discard'
  readonly branch: 'keep' | 'delete-owned'
  /** Exact content observation to which an explicit discard applies. */
  readonly expectedFactsDigest?: string
  readonly explanation?: string
  readonly expectedBranchOid?: string
}
export interface AuthoredRetireDisposition extends RetireDisposition { readonly authorId: string }
/** All effects cross an authorized host adapter; no subprocess or FS defaults. */
export interface GitWorktreeAdapter {
  planCreate(spec: CreateWorktree, signal?: AbortSignal): Promise<GitWorktreeIdentity>
  create(identity: GitWorktreeIdentity, signal?: AbortSignal): Promise<GitWorktreeIdentity>
  borrow(path: string, signal?: AbortSignal): Promise<GitWorktreeIdentity>
  inspect(identity: GitWorktreeIdentity, signal?: AbortSignal): Promise<GitWorktreeFacts>
  retire(identity: GitWorktreeIdentity, disposition: AuthoredRetireDisposition, signal?: AbortSignal): Promise<void>
}
export type ResourceReferenceState = 'active' | 'queued' | 'accepted-message' | 'idle' | 'cold' | 'closed' | 'unknown'
export interface ResourceReference {
  readonly bindingId: string; readonly instrumentInstanceId: string; readonly sessionId: string
  readonly state: ResourceReferenceState; readonly reusable: boolean; readonly entryOpen: boolean
}
export interface ResourceLifecycle {
  /** Must close ALL native send/resume/admission entrances, not just plugin tools.
   * Closure is durable/idempotent; outstanding accepted work is NOT discarded. */
  closeEntrypoints(identity: ResourceRecord, references: readonly ResourceReference[]): Promise<{ readonly closed: boolean; readonly nativeColdResumeClosed: boolean }>
  /** Verify a real initial/followup binding; absent seam returns false. Never write headers. */
  verifyInitialBinding(identity: ResourceRecord, reference: ResourceReference): Promise<boolean>
}
export interface ResourceBusiness { readonly status?: string; readonly disposition?: string; readonly followup?: string }
export type ResourceStatus = 'creating' | 'retained' | 'retire-requested' | 'retiring' | 'retired' | 'cleanup-failed' | 'quarantined'
export interface ResourceRecord {
  readonly resourceId: string; readonly controlWorkspaceId: string; readonly ownerInstanceId: string
  readonly identity: GitWorktreeIdentity; readonly status: ResourceStatus
  readonly business: ResourceBusiness; readonly businessAuthorId: string
  readonly references: readonly ResourceReference[]
  readonly retireRequest: AuthoredRetireDisposition | null
  readonly entrancesClosed: boolean; readonly nativeColdResumeClosed: boolean
  readonly diagnostic: string | null
}
export interface ResourceLease { readonly leaseId: string; readonly instrumentInstanceId: string; readonly kind: 'writer' | 'integration'; readonly resourceIds: readonly string[] }
/** One resource-domain aggregate: all aliases, instances, references and locks in one CAS.
 * Not an instance business aggregate or a cross-domain/multi-process transaction. */
export interface ResourceDocument { readonly schemaVersion: 1; readonly revision: number; readonly resources: readonly ResourceRecord[]; readonly leases: readonly ResourceLease[] }
export type ResourceStorage = VersionedStorage<ResourceDocument>
export interface ActualCanRetire { readonly allowed: boolean; readonly checkedAt: number; readonly ledgerRevision: number; readonly reasons: readonly string[]; readonly facts: GitWorktreeFacts | null }
export interface ResourceView extends ResourceRecord { readonly actualCanRetire: ActualCanRetire }
export interface ResourceOperations {
  /** Resolve actual host instance, no wire owner id or foreign business projection. */
  list(principal: string, signal?: AbortSignal): Promise<readonly ResourceView[]>
  read(principal: string, resourceId: string, signal?: AbortSignal): Promise<ResourceView>
  create(principal: string, spec: CreateWorktree, signal?: AbortSignal): Promise<ResourceRecord>
  borrow(principal: string, path: string, signal?: AbortSignal): Promise<ResourceRecord>
  retain(principal: string, resourceId: string): Promise<ResourceRecord>
  updateBusiness(principal: string, resourceId: string, business: ResourceBusiness): Promise<ResourceRecord>
  requestRetire(principal: string, resourceId: string, disposition: RetireDisposition): Promise<ResourceRecord>
  actualRetire(principal: string, resourceId: string, signal?: AbortSignal): Promise<ResourceView>
}
/** Trusted host-only program port; MUST NOT be mounted as model tools. */
export interface ResourceProgram {
  setReference(resourceId: string, reference: ResourceReference): Promise<ResourceRecord>
  releaseReference(resourceId: string, bindingId: string): Promise<ResourceRecord>
  acquireLease(lease: ResourceLease): Promise<ResourceLease>
  releaseLease(leaseId: string, instrumentInstanceId: string): Promise<void>
  /** Host reports uncertain late setup/initial-message/catalog publication. */
  quarantine(resourceId: string, diagnostic: string): Promise<ResourceRecord>
  /** Inspect interrupted operations, quarantine rather than auto-delete or infer idle. */
  recover(): Promise<ResourceDocument>
}
function fail(code: ResourceErrorCode, message: string): never { throw new ResourceError(code, message) }
function path(value: unknown, where: string): string {
  if (typeof value !== 'string' || !isAbsolute(value) || normalize(value) !== value || /[\u0000-\u001f\u007f]/u.test(value)) fail('invalid-state', where + ' must be a normalized absolute path')
  return value
}
function text(value: unknown, where: string): string {
  if (typeof value !== 'string' || value.length > 16384 || value.includes('\0')) fail('invalid-state', where + ' must be text')
  return value
}
function oid(value: unknown): string { if (typeof value !== 'string' || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u.test(value)) fail('invalid-state', 'invalid Git object identity'); return value }
function nullable(value: unknown, parse: (value: unknown) => string): string | null { return value === null ? null : parse(value) }
function parseIdentity(value: unknown): GitWorktreeIdentity {
  const r = record(value, 'Git identity', ['repositoryPath', 'root', 'path', 'gitCommonDir', 'gitCommonDirIdentity', 'gitDir', 'gitDirIdentity', 'pathIdentity', 'rootIdentity', 'branchRef', 'branchOwned', 'ownership', 'baseOid'])
  if (r.ownership !== 'owned' && r.ownership !== 'borrowed') fail('invalid-state', 'unknown ownership')
  const branchOwned = boolean(r.branchOwned, 'branchOwned')
  if (r.ownership === 'borrowed' && branchOwned) fail('invalid-state', 'borrowed branch cannot be owned')
  const branchRef = nullable(r.branchRef, v => id(v, 'branchRef'))
  if (branchRef !== null && !branchRef.startsWith('refs/heads/')) fail('invalid-state', 'not a local branch ref')
  return { repositoryPath: path(r.repositoryPath, 'repositoryPath'), root: path(r.root, 'root'), path: path(r.path, 'path'), gitCommonDir: path(r.gitCommonDir, 'gitCommonDir'), gitCommonDirIdentity: id(r.gitCommonDirIdentity, 'gitCommonDirIdentity'), gitDir: nullable(r.gitDir, v => path(v, 'gitDir')), gitDirIdentity: nullable(r.gitDirIdentity, v => id(v, 'gitDirIdentity')), pathIdentity: nullable(r.pathIdentity, v => id(v, 'pathIdentity')), rootIdentity: id(r.rootIdentity, 'rootIdentity'), branchRef, branchOwned, ownership: r.ownership, baseOid: oid(r.baseOid) }
}
function parseBusiness(value: unknown): ResourceBusiness {
  const r = record(value, 'business', ['status', 'disposition', 'followup'])
  return Object.fromEntries(Object.entries(r).map(([k, v]) => [k, text(v, k)]))
}
function parseDisposition(value: unknown, authored: false): RetireDisposition
function parseDisposition(value: unknown, authored: true): AuthoredRetireDisposition
function parseDisposition(value: unknown, authored: boolean): RetireDisposition | AuthoredRetireDisposition {
  const r = record(value, 'retire disposition', ['kind', 'branch', 'expectedFactsDigest', 'explanation', 'expectedBranchOid', ...(authored ? ['authorId'] : [])])
  if (!['remove-clean', 'discard'].includes(String(r.kind)) || !['keep', 'delete-owned'].includes(String(r.branch))) fail('invalid-state', 'invalid content disposition')
  const result = { kind: r.kind, branch: r.branch } as RetireDisposition
  const extra: { expectedFactsDigest?: string; explanation?: string; expectedBranchOid?: string; authorId?: string } = {}
  if (r.expectedFactsDigest !== undefined) extra.expectedFactsDigest = id(r.expectedFactsDigest, 'expectedFactsDigest')
  if (r.explanation !== undefined) extra.explanation = text(r.explanation, 'explanation')
  if (r.expectedBranchOid !== undefined) extra.expectedBranchOid = oid(r.expectedBranchOid)
  if (r.kind === 'discard' && (!extra.expectedFactsDigest || !extra.explanation?.trim())) fail('invalid-state', 'discard requires explicit content observation and explanation')
  if (r.branch === 'delete-owned' && !extra.expectedBranchOid) fail('invalid-state', 'branch deletion requires exact expected ref identity')
  if (authored) extra.authorId = id(r.authorId, 'authorId')
  return { ...result, ...extra } as RetireDisposition | AuthoredRetireDisposition
}
function parseReference(value: unknown): ResourceReference {
  const r = record(value, 'reference', ['bindingId', 'instrumentInstanceId', 'sessionId', 'state', 'reusable', 'entryOpen'])
  if (!['active', 'queued', 'accepted-message', 'idle', 'cold', 'closed', 'unknown'].includes(String(r.state))) fail('invalid-state', 'unknown reference state')
  const result = { bindingId: id(r.bindingId, 'bindingId'), instrumentInstanceId: id(r.instrumentInstanceId, 'instrumentInstanceId'), sessionId: id(r.sessionId, 'sessionId'), state: r.state as ResourceReferenceState, reusable: boolean(r.reusable, 'reusable'), entryOpen: boolean(r.entryOpen, 'entryOpen') }
  if (result.state === 'closed' && (result.reusable || result.entryOpen)) fail('invalid-state', 'closed reference cannot be reusable/open')
  return result
}
function parseLease(value: unknown): ResourceLease {
  const r = record(value, 'lease', ['leaseId', 'instrumentInstanceId', 'kind', 'resourceIds'])
  if (r.kind !== 'writer' && r.kind !== 'integration') fail('invalid-state', 'unknown lease kind')
  const resourceIds = array(r.resourceIds, 'resourceIds').map(v => id(v, 'resourceId'))
  if (!resourceIds.length || new Set(resourceIds).size !== resourceIds.length) fail('invalid-state', 'lease needs a unique nonempty resource set')
  return { leaseId: id(r.leaseId, 'leaseId'), instrumentInstanceId: id(r.instrumentInstanceId, 'instrumentInstanceId'), kind: r.kind, resourceIds }
}
export const parseResourceDocument = immutableDocumentParser((value): ResourceDocument => {
  const r = record(value, 'resource document', ['schemaVersion', 'revision', 'resources', 'leases'])
  if (r.schemaVersion !== 1) fail('invalid-state', 'unsupported resource schema version')
  const resources = array(r.resources, 'resources').map(value => {
    const v = record(value, 'resource', ['resourceId', 'controlWorkspaceId', 'ownerInstanceId', 'identity', 'status', 'business', 'businessAuthorId', 'references', 'retireRequest', 'entrancesClosed', 'nativeColdResumeClosed', 'diagnostic'])
    if (!['creating', 'retained', 'retire-requested', 'retiring', 'retired', 'cleanup-failed', 'quarantined'].includes(String(v.status))) fail('invalid-state', 'unknown resource status')
    const result: ResourceRecord = { resourceId: id(v.resourceId, 'resourceId'), controlWorkspaceId: id(v.controlWorkspaceId, 'controlWorkspaceId'), ownerInstanceId: id(v.ownerInstanceId, 'ownerInstanceId'), identity: parseIdentity(v.identity), status: v.status as ResourceStatus, business: parseBusiness(v.business), businessAuthorId: id(v.businessAuthorId, 'businessAuthorId'), references: array(v.references, 'references').map(parseReference), retireRequest: v.retireRequest === null ? null : parseDisposition(v.retireRequest, true), entrancesClosed: boolean(v.entrancesClosed, 'entrancesClosed'), nativeColdResumeClosed: boolean(v.nativeColdResumeClosed, 'nativeColdResumeClosed'), diagnostic: nullable(v.diagnostic, v => text(v, 'diagnostic')) }
    if (result.nativeColdResumeClosed && !result.entrancesClosed) fail('invalid-state', 'cold closure requires entrance closure')
    if (result.status === 'retired' && (!result.entrancesClosed || !result.nativeColdResumeClosed || result.references.some(v => v.state !== 'closed'))) fail('invalid-state', 'retired resource has open references')
    if (['retained', 'retire-requested', 'retiring', 'retired', 'cleanup-failed'].includes(result.status) && (!result.identity.gitDir || !result.identity.gitDirIdentity || !result.identity.pathIdentity)) fail('invalid-state', 'published resource lacks physical identity')
    if (['retire-requested', 'retiring', 'cleanup-failed'].includes(result.status) && !result.retireRequest) fail('invalid-state', 'retirement has no request')
    return result
  })
  const leases = array(r.leases, 'leases').map(parseLease)
  if (new Set(resources.map(v => v.resourceId)).size !== resources.length || new Set(leases.map(v => v.leaseId)).size !== leases.length) fail('invalid-state', 'duplicate resource/lease identity')
  const bindings = resources.flatMap(v => v.references.map(ref => ref.bindingId))
  const sessions = resources.flatMap(v => v.references.map(ref => ref.sessionId))
  if (new Set(bindings).size !== bindings.length || new Set(sessions).size !== sessions.length) fail('invalid-state', 'binding/session must keep original resource identity')
  for (const lease of leases) for (const resourceId of lease.resourceIds) {
    const target = resources.find(v => v.resourceId === resourceId)
    if (!target || target.status === 'retired') fail('invalid-state', 'lease targets missing/retired resource')
  }
  for (let i = 0; i < leases.length; i++) for (const other of leases.slice(i + 1)) if (leasesConflict(resources, leases[i]!, other)) fail('invalid-state', 'persisted writer/integration collision')
  return freeze({ schemaVersion: 1, revision: revision(r.revision, 'revision'), resources, leases })
})
export class MemoryResourceStorage extends MemoryVersionedStorage<ResourceDocument> {
  constructor(seed?: unknown) { super(parseResourceDocument, seed) }
}
const resourceScope = (workspace: string, instance: string): string => JSON.stringify([workspace, instance])
const consumptionProofs = new WeakMap<ResourceStorage, (scope: string) => number | null | undefined>()

/** @internal Prove the owner rows needed by automatic consumption, not Remote retirement eligibility. */
export function resourceConsumptionProof(storage: ResourceStorage | undefined, workspace: string, instance: string): number | null | undefined {
  return storage === undefined ? undefined : consumptionProofs.get(storage)?.(resourceScope(workspace, instance))
}

export function createDomainResourceStorage(table: VersionedTable<ResourceDocument>): ResourceStorage {
  const storage = createDomainVersionedStorage(table, 'resources', parseResourceDocument)
  if (consumptionProofs.has(storage)) return storage
  let head: number | undefined, serial = 0
  let owners = new Map<string, { readonly signature: string; readonly proof: number }>()
  consumptionProofs.set(storage, scope => {
    // No owner optimization may ignore an in-flight or uncertain shared physical row.
    const current = versionedTableProof(table, 'resources')
    if (typeof current !== 'number') return current
    if (head !== current) {
      try {
        const rows = current === 0 ? [] : parseResourceDocument(table.get('resources')).resources
        const byOwner = new Map<string, ResourceRecord[]>()
        for (const row of rows) {
          if (!resourceContributesToConsumption(row)) continue
          const key = resourceScope(row.controlWorkspaceId, row.ownerInstanceId)
          const owned = byOwner.get(key) ?? []
          owned.push(row); byOwner.set(key, owned)
        }
        // The model uses these rows and their physical observations, not alias-/lease-dependent
        // actualCanRetire decisions. Full reads still derive those decisions from the whole row.
        const next = new Map<string, { readonly signature: string; readonly proof: number }>()
        for (const [key, values] of byOwner) {
          const signature = JSON.stringify(values)
          const prior = owners.get(key)
          next.set(key, prior?.signature === signature ? prior : { signature, proof: ++serial })
        }
        owners = next; head = current
      } catch { return null }
    }
    return owners.get(scope)?.proof ?? 0
  })
  return storage
}
function samePhysical(a: ResourceRecord, b: ResourceRecord): boolean { return a.identity.path === b.identity.path || (a.identity.gitCommonDir === b.identity.gitCommonDir && a.identity.gitDir !== null && a.identity.gitDir === b.identity.gitDir) }
function sameBranch(a: ResourceRecord, b: ResourceRecord): boolean { return a.identity.gitCommonDir === b.identity.gitCommonDir && a.identity.branchRef !== null && a.identity.branchRef === b.identity.branchRef }
function leasesConflict(resources: readonly ResourceRecord[], a: ResourceLease, b: ResourceLease): boolean {
  return a.resourceIds.some(x => b.resourceIds.some(y => {
    const one = resources.find(v => v.resourceId === x)!, two = resources.find(v => v.resourceId === y)!
    return samePhysical(one, two) || (one.identity.gitCommonDir === two.identity.gitCommonDir && (a.kind === 'integration' || b.kind === 'integration' || (one.identity.branchRef !== null && one.identity.branchRef === two.identity.branchRef)))
  }))
}
export interface ResourceDependencies { readonly storage: ResourceStorage; readonly authority: ResourceAuthority; readonly git: GitWorktreeAdapter; readonly lifecycle: ResourceLifecycle; readonly newId?: () => string; readonly now?: () => number }
export function createResourceModule(deps: ResourceDependencies): { readonly resources: ResourceOperations; readonly program: ResourceProgram; readonly listForConsumption: ResourceOperations['list'] } {
  const newId = deps.newId ?? randomUUID, now = deps.now ?? Date.now
  const initial: ResourceDocument = { schemaVersion: 1, revision: 0, resources: [], leases: [] }
  const load = async (): Promise<ResourceDocument> => { const raw = await deps.storage.read(); return raw === undefined ? freeze(initial) : memoized(raw, parseResourceDocument) }
  const transact = async (fn: (document: ResourceDocument) => ResourceDocument): Promise<ResourceDocument> => {
    for (let n = 0; n < 32; n++) {
      const old = await load(), next = fn(old)
      if (next === old) return old
      const parsed = parseResourceDocument({ ...next, revision: increment(old.revision) })
      if (await deps.storage.compareAndSwap(old.revision, parsed)) return parsed
    }
    return fail('concurrent-update', 'resource CAS contention limit reached')
  }
  const target = (d: ResourceDocument, resourceId: string): ResourceRecord => d.resources.find(v => v.resourceId === id(resourceId, 'resourceId')) ?? fail('identity-conflict', 'unknown resource')
  const replace = (d: ResourceDocument, r: ResourceRecord): ResourceDocument => ({ ...d, resources: d.resources.map(v => v.resourceId === r.resourceId ? r : v) })
  const update = async (resourceId: string, fn: (r: ResourceRecord, d: ResourceDocument) => ResourceRecord): Promise<ResourceRecord> => target(await transact(d => replace(d, fn(target(d, resourceId), d))), resourceId)
  const actor = async (principal: string, access: Parameters<ResourceAuthority['authorize']>[1], r?: ResourceRecord): Promise<ResourceActor> => {
    const result = record(await deps.authority.authorize(id(principal, 'principal'), access, r), 'trusted actor', ['controlWorkspaceId', 'instrumentInstanceId', 'authorId'])
    const a = { controlWorkspaceId: id(result.controlWorkspaceId, 'controlWorkspaceId'), instrumentInstanceId: id(result.instrumentInstanceId, 'instrumentInstanceId'), authorId: id(result.authorId, 'authorId') }
    if (r && (a.controlWorkspaceId !== r.controlWorkspaceId || a.instrumentInstanceId !== r.ownerInstanceId)) fail('access-denied', 'resource belongs to another instrument instance')
    return a
  }
  const authorize = async (principal: string, access: Parameters<ResourceAuthority['authorize']>[1], resourceId: string) => { const r = target(await load(), resourceId); return { r, a: await actor(principal, access, r) } }
  const busy = (d: ResourceDocument, r: ResourceRecord): boolean => d.leases.some(l => l.resourceIds.some(x => { const v = target(d, x); return samePhysical(v, r) || (r.retireRequest?.branch === 'delete-owned' && sameBranch(v, r)) || (l.kind === 'integration' && v.identity.gitCommonDir === r.identity.gitCommonDir) }))
  const barrier = (d: ResourceDocument, r: ResourceRecord): boolean => d.resources.some(v => v.resourceId !== r.resourceId && (samePhysical(v, r) || v.identity.gitCommonDir === r.identity.gitCommonDir) && ['creating', 'retiring', 'quarantined', 'cleanup-failed'].includes(v.status))
  const mutable = (r: ResourceRecord) => { if (['creating', 'retiring', 'retired', 'quarantined', 'cleanup-failed'].includes(r.status)) fail(r.status === 'quarantined' ? 'quarantined' : 'resource-busy', 'resource operation is not safely mutable') }
  const check = (d: ResourceDocument, r: ResourceRecord, facts: GitWorktreeFacts | null): ActualCanRetire => {
    const reasons: string[] = []
    if (!r.retireRequest) reasons.push('retire-not-requested')
    if (['creating', 'quarantined', 'retired'].includes(r.status)) reasons.push(r.status)
    if (!r.entrancesClosed) reasons.push('entrances-open')
    if (!r.nativeColdResumeClosed) reasons.push('native-cold-resume-unsupported')
    if (busy(d, r) || barrier(d, r)) reasons.push('resource-lease-or-operation-busy')
    const aliases = d.resources.filter(v => samePhysical(v, r) && v.status !== 'retired')
    if (r.identity.ownership === 'owned' && aliases.some(v => v.resourceId !== r.resourceId)) reasons.push('cross-instance-resource-claim')
    const refs = aliases.flatMap(v => v.references)
    if (refs.some(v => ['active', 'queued', 'accepted-message', 'unknown'].includes(v.state))) reasons.push('active-or-pending-reference')
    if (refs.some(v => v.reusable || v.state === 'cold')) reasons.push('reusable-reference')
    if (refs.some(v => v.entryOpen)) reasons.push('reference-entrance-open')
    if (!facts || !facts.identityVerified || !facts.exists) reasons.push('path-or-git-identity-unverified')
    if (r.identity.ownership === 'owned' && facts && r.retireRequest) {
      if (facts.tracked.length || facts.untracked.length || facts.ignored.length) {
        if (r.retireRequest.kind !== 'discard') reasons.push('content-not-disposed')
        else if (r.retireRequest.expectedFactsDigest !== facts.digest) reasons.push('content-observation-changed')
      } else if (r.retireRequest.kind === 'discard' && r.retireRequest.expectedFactsDigest !== facts.digest) reasons.push('content-observation-changed')
      if (r.retireRequest.branch === 'delete-owned' && d.resources.some(v => v.resourceId !== r.resourceId && v.status !== 'retired' && sameBranch(v, r))) reasons.push('cross-instance-branch-claim')
      if (r.retireRequest.branch === 'delete-owned' && (!r.identity.branchOwned || !r.identity.branchRef)) reasons.push('branch-not-owned')
      if (r.retireRequest.branch === 'delete-owned' && r.retireRequest.expectedBranchOid !== facts.branchOid) reasons.push('branch-identity-changed')
    }
    return freeze({ allowed: reasons.length === 0, checkedAt: now(), ledgerRevision: d.revision, reasons, facts })
  }
  const viewAt = async (d: ResourceDocument, r: ResourceRecord, signal?: AbortSignal): Promise<ResourceView> => {
    // Durable metadata ACL and document validation happened OUTSIDE this catch.
    // A cold caller may read its records without a live physical Git capability.
    let facts: GitWorktreeFacts | null = null, inspectionReason: string | null = null
    try {
      const observed = await deps.git.inspect(r.identity, signal)
      if (observed.exists === false) inspectionReason = 'physical-inspection-missing'
      else if (observed.exists !== true || observed.identityVerified !== true) inspectionReason = 'physical-inspection-identity-unverified'
      else facts = observed
    } catch (error) {
      if (signal?.aborted) throw error
      const code = typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : ''
      inspectionReason = code === 'unsupported' ? 'physical-inspection-unsupported'
        : ['access-denied', 'EACCES', 'EPERM'].includes(code) ? 'physical-inspection-access-denied'
        : code === 'ENOENT' ? 'physical-inspection-missing' : 'physical-inspection-failed'
    }
    const eligibility = check(d, r, facts)
    return freeze({ ...r, actualCanRetire: inspectionReason === null ? eligibility
      : { ...eligibility, allowed: false, reasons: [...eligibility.reasons, inspectionReason] } })
  }
  const view = async (resourceId: string, signal?: AbortSignal): Promise<ResourceView> => { const d = await load(); return viewAt(d, target(d, resourceId), signal) }
  const add = async (a: ResourceActor, identity: GitWorktreeIdentity, status: ResourceStatus): Promise<ResourceRecord> => {
    const resourceId = id(newId(), 'newResourceId')
    const result: ResourceRecord = { resourceId, controlWorkspaceId: a.controlWorkspaceId, ownerInstanceId: a.instrumentInstanceId, identity: parseIdentity(identity), status, business: {}, businessAuthorId: a.authorId, references: [], retireRequest: null, entrancesClosed: false, nativeColdResumeClosed: false, diagnostic: null }
    await transact(d => {
      if (d.resources.some(v => v.resourceId === resourceId)) fail('identity-conflict', 'resource ID collision')
      if (d.resources.some(v => v.status !== 'retired' && (samePhysical(v, result) || (v.identity.gitCommonDir === result.identity.gitCommonDir && v.identity.branchRef === result.identity.branchRef)) && identity.ownership === 'owned')) fail('identity-conflict', 'path/ref already registered')
      if (busy(d, result) || barrier(d, result)) fail('resource-busy', 'resource has a conflicting repository operation')
      return { ...d, resources: [...d.resources, result] }
    })
    return freeze(result)
  }
  const list = async (principal: string, signal: AbortSignal | undefined, consumption: boolean): Promise<readonly ResourceView[]> => {
    signal?.throwIfAborted()
    const a = await actor(principal, 'read'), d = await load()
    const owned = d.resources.filter(r => r.controlWorkspaceId === a.controlWorkspaceId && r.ownerInstanceId === a.instrumentInstanceId
      && (!consumption || resourceContributesToConsumption(r)))
    // Same ledger revision for every row; reauthorize the actual row as well.
    // Cross-instance refs do not grant access to another owner's business.
    return freeze(await Promise.all(owned.map(async r => { await actor(principal, 'read', r); return viewAt(d, r, signal) })))
  }
  const resources: ResourceOperations = {
    list: (principal, signal) => list(principal, signal, false),
    async read(principal, resourceId, signal) { await authorize(principal, 'read', resourceId); return view(resourceId, signal) },
    async create(principal, spec, signal) {
      const a = await actor(principal, 'create'), planned = await deps.git.planCreate(spec, signal), r = await add(a, planned, 'creating')
      try {
        const created = parseIdentity(await deps.git.create(planned, signal))
        if (created.repositoryPath !== planned.repositoryPath || created.root !== planned.root || created.path !== planned.path || created.gitCommonDir !== planned.gitCommonDir || created.gitCommonDirIdentity !== planned.gitCommonDirIdentity || created.branchRef !== planned.branchRef || created.ownership !== 'owned' || !created.branchOwned || created.baseOid !== planned.baseOid || created.rootIdentity !== planned.rootIdentity) fail('identity-conflict', 'created worktree differs from reserved identity')
        return await update(r.resourceId, old => { if (old.status !== 'creating') fail('quarantined', 'creation interrupted by host recovery'); return { ...old, identity: created, status: 'retained' } })
      } catch (error) {
        // No rollback deletion: setup/header publication may have happened.
        try { await update(r.resourceId, old => ({ ...old, status: 'quarantined', diagnostic: String(error) })) } catch { /* Persistence uncertainty remains latched by storage. */ }
        throw error
      }
    },
    async borrow(principal, path, signal) { const a = await actor(principal, 'borrow'); const identity = await deps.git.borrow(path, signal); if (identity.ownership !== 'borrowed' || identity.branchOwned) fail('identity-conflict', 'borrowed resource cannot acquire ownership'); return add(a, identity, 'retained') },
    async retain(principal, resourceId) { await authorize(principal, 'write', resourceId); return update(resourceId, r => { mutable(r); if (r.entrancesClosed) fail('unsupported', 'closed native entrances cannot be reopened implicitly'); return { ...r, status: 'retained', retireRequest: null } }) },
    async updateBusiness(principal, resourceId, business) { const { a } = await authorize(principal, 'write', resourceId); const parsed = parseBusiness(business); return update(resourceId, r => { if (r.status === 'retired') fail('resource-busy', 'resource retired'); return { ...r, business: { ...r.business, ...parsed }, businessAuthorId: a.authorId } }) },
    async requestRetire(principal, resourceId, disposition) { const { a } = await authorize(principal, 'retire', resourceId); const parsed = parseDisposition(disposition, false); return update(resourceId, r => {
      if (!['retained', 'retire-requested', 'cleanup-failed'].includes(r.status)) fail('resource-busy', 'resource cannot accept retirement request')
      if (r.identity.ownership === 'borrowed' && (parsed.branch !== 'keep' || parsed.kind === 'discard')) fail('identity-conflict', 'borrowed resource can only detach, never discard/delete')
      return { ...r, status: 'retire-requested', retireRequest: { ...parsed, authorId: a.authorId }, diagnostic: null }
    }) },
    async actualRetire(principal, resourceId, signal) {
      await authorize(principal, 'retire', resourceId)
      const before = target(await load(), resourceId)
      if (before.status === 'retired') return view(resourceId, signal)
      if (!['retire-requested', 'cleanup-failed'].includes(before.status)) return view(resourceId, signal)
      // Persist reservation before closing anything: all new refs/writers now refuse.
      await update(resourceId, (r, d) => { if (busy(d, r) || barrier(d, r)) fail('resource-busy', 'conflicting writer/integration operation'); if (!['retire-requested', 'cleanup-failed'].includes(r.status)) fail('resource-busy', 'retirement already running'); return { ...r, status: 'retiring' } })
      let deleting = false
      try {
        const d = await load(), r = target(d, resourceId)
        const refs = d.resources.filter(v => samePhysical(v, r) && v.status !== 'retired').flatMap(v => v.references)
        const closure = await deps.lifecycle.closeEntrypoints(r, refs)
        if (typeof closure.closed !== 'boolean' || typeof closure.nativeColdResumeClosed !== 'boolean') fail('unsupported', 'host returned no closure proof')
        await update(resourceId, old => { if (old.status !== 'retiring') fail('quarantined', 'retirement interrupted by host recovery/failure'); return { ...old, entrancesClosed: closure.closed, nativeColdResumeClosed: closure.closed && closure.nativeColdResumeClosed, references: old.references.map(v => closure.closed ? { ...v, entryOpen: false } : v) } })
        const observed = target(await load(), resourceId), facts = await deps.git.inspect(observed.identity, signal)
        const current = await load(), locked = target(current, resourceId), eligibility = check(current, locked, facts)
        if (!eligibility.allowed) { await update(resourceId, old => { if (old.status !== 'retiring') fail('quarantined', 'retirement interrupted by host recovery/failure'); return { ...old, status: 'retire-requested', diagnostic: eligibility.reasons.join(', ') } }); return view(resourceId, signal) }
        // No new refs/leases can enter after reservation. Closure proof is durable;
        // program drains may only make refs safer, never reopen or resume work.
        if (locked.identity.ownership === 'owned') { deleting = true; await deps.git.retire(locked.identity, locked.retireRequest!, signal) }
        await update(resourceId, old => { if (old.status !== 'retiring') fail('quarantined', 'retirement interrupted by host recovery/failure'); return { ...old, status: 'retired', references: old.references.map(v => ({ ...v, state: 'closed', reusable: false, entryOpen: false })), diagnostic: null } })
        return view(resourceId, signal)
      } catch (error) {
        let originalStillVerified = false
        if (deleting) {
          try { const remaining = await deps.git.inspect(before.identity); originalStillVerified = remaining.identityVerified && remaining.exists } catch { /* Unknown effect outcome must quarantine. */ }
        }
        try { await update(resourceId, old => ({ ...old, status: old.status !== 'quarantined' && deleting && originalStillVerified ? 'cleanup-failed' : 'quarantined', diagnostic: String(error) })) } catch { /* Fresh storage handle required. */ }
        throw error
      }
    },
  }
  const program: ResourceProgram = {
    async setReference(resourceId, reference) {
      const parsed = parseReference(reference), r = target(await load(), resourceId)
      if (!await deps.lifecycle.verifyInitialBinding(r, parsed)) fail('unsupported', 'host has no verified initial child cwd binding seam')
      return update(resourceId, (old, d) => {
        const bound = d.resources.find(v => v.references.some(x => x.bindingId === parsed.bindingId || x.sessionId === parsed.sessionId))
        if (bound && bound.resourceId !== resourceId) fail('identity-conflict', 'durable binding cannot migrate worktree')
        const previous = old.references.find(v => v.bindingId === parsed.bindingId)
        if (!previous && old.references.some(v => v.sessionId === parsed.sessionId)) fail('identity-conflict', 'native session already has its original binding ID')
        if (previous && (previous.instrumentInstanceId !== parsed.instrumentInstanceId || previous.sessionId !== parsed.sessionId)) fail('identity-conflict', 'binding owner/session changed')
        if (['creating', 'retired', 'quarantined', 'cleanup-failed'].includes(old.status)) fail('resource-busy', 'resource not available for references')
        if (previous?.state === 'closed' && parsed.state !== 'closed') fail('resource-busy', 'closed durable binding cannot resume')
        if ((old.entrancesClosed || old.status === 'retiring' || barrier(d, old)) && (!previous || parsed.entryOpen || parsed.reusable && !previous.reusable || ![previous.state, 'idle', 'closed'].includes(parsed.state))) fail('resource-busy', 'resource entrances closed/draining')
        return { ...old, references: [...old.references.filter(v => v.bindingId !== parsed.bindingId), parsed] }
      })
    },
    async releaseReference(resourceId, bindingId) { return update(resourceId, r => { const previous = r.references.find(v => v.bindingId === id(bindingId, 'bindingId')); if (!previous) fail('identity-conflict', 'unknown binding'); return { ...r, references: r.references.map(v => v.bindingId === bindingId ? { ...v, state: 'closed', reusable: false, entryOpen: false } : v) } }) },
    async acquireLease(value) {
      const lease = parseLease(value)
      await transact(d => {
        const old = d.leases.find(v => v.leaseId === lease.leaseId)
        if (old) { if (JSON.stringify(old) === JSON.stringify(lease)) return d; fail('identity-conflict', 'lease ID payload changed') }
        for (const resourceId of lease.resourceIds) {
          const r = target(d, resourceId)
          if (r.status !== 'retained' || r.entrancesClosed || barrier(d, r)) fail('resource-busy', 'resource is not open for writer/integration lease')
          if (r.ownerInstanceId !== lease.instrumentInstanceId && !r.references.some(v => v.instrumentInstanceId === lease.instrumentInstanceId && v.state !== 'closed')) fail('access-denied', 'lease instance has no resource reference')
        }
        if (d.leases.some(v => leasesConflict(d.resources, v, lease))) fail('resource-busy', 'cross-instance writer/integration lease conflict')
        return { ...d, leases: [...d.leases, lease] }
      })
      return freeze(lease)
    },
    async releaseLease(leaseId, instrumentInstanceId) { await transact(d => { const lease = d.leases.find(v => v.leaseId === id(leaseId, 'leaseId')); if (!lease) return d; if (lease.instrumentInstanceId !== id(instrumentInstanceId, 'instrumentInstanceId')) fail('access-denied', 'lease owned by another instance'); return { ...d, leases: d.leases.filter(v => v !== lease) } }) },
    async quarantine(resourceId, diagnostic) { const detail = text(diagnostic, 'diagnostic'); return update(resourceId, r => { if (r.status === 'retired') fail('resource-busy', 'resource already retired'); return { ...r, status: 'quarantined', diagnostic: detail } }) },
    async recover() {
      // Retained references and leases survive fresh restore. An interrupted effect
      // has uncertain outcome: never infer release, reopen entrances or auto-delete.
      return transact(d => {
        if (!d.resources.some(v => v.status === 'creating' || v.status === 'retiring')) return d
        return { ...d, resources: d.resources.map(v => ['creating', 'retiring'].includes(v.status) ? { ...v, status: 'quarantined', diagnostic: 'interrupted effect; host reconciliation required, retained without auto-delete' } : v) }
      })
    },
  }
  return freeze({ resources, program, listForConsumption: (principal: string, signal?: AbortSignal) => list(principal, signal, true) })
}
