import { createHash } from 'node:crypto'
import type { DecisionPolicyReader, OwnerDecisionPolicyState, RecommendationOutcome, DecisionPolicyEventEffect } from './recommendation-contract.js'
import { evaluateOwnerDecisionPolicy, evaluateRecommendationSupport, parseOwnerDecisionPolicyState } from './recommendation-contract.js'
import type { WorkspaceControls, SessionControlsView } from './index.js'
import type { InstrumentInstance } from './state.js'
import type { InstrumentStorage } from './instrument-storage.js'
import type { InputProgressRecords } from './remote-contract.js'
import type { CleanupWriteProgress } from './versioned-storage.js'
import { initialInstrumentDocument, parseAuthor, parseInstrumentCommand, parseInstrumentDocument, projectInstrumentDocument, upgradeInstrumentDocument, parseInstrumentHistoryTarget, instrumentCommandMetadata, checkpointReferenceProvenance } from './instrument-state.js'
import type { InstrumentAuthor, InstrumentCommand, InstrumentDocument, InstrumentDocumentV1, InstrumentEvent, InstrumentState, WorkflowRecord, TicketRecord, TicketValue, TaskReferenceRecord, DecisionRecord, DecisionViewValue, DecisionValue, InstrumentCompactInput, InstrumentPurgeHistoryInput, InstrumentCleanupCoverage, InstrumentDedup, InstrumentHistoryTarget, Change } from './instrument-state.js'
import { array, ControlsError, freeze, id, increment, invalid, record, revision } from './validation.js'
import { waitForAbort } from './read-wait.js'

const RECORD_CAPABILITIES = freeze({ taskReferences: true as const, taskReferenceProgress: true as const, storageVersions: [1, 2, 3, 4, 5, 6] as const, structuredDecisionResults: true as const, decisionRecommendationAdoption: true as const })

export type InstrumentScope = { readonly kind: 'coordinator' }
  | { readonly kind: 'assigned'; readonly workflowId: string | null; readonly ticketIds: readonly string[] }
export interface InstrumentAccess { readonly author: InstrumentAuthor; readonly scope: InstrumentScope }
/** The authenticated host derives actual author and delegated assignment, never the command. */
export interface InstrumentAuthority {
  /** Document grants never authorize same-name records or leases in the legacy store. */
  readonly assignmentSource?: 'delivery'
  resolveAccess(principal: string, sessionId: string, instance: InstrumentInstance, access: 'read' | 'write', signal?: AbortSignal): Promise<InstrumentAccess>
}
export interface InstrumentFilter { readonly workflowId?: string; readonly afterRevision?: number }
/** Optional additive READ metadata; absent on older hosts, null when first-version proof/access is unavailable. */
export interface InstrumentDecisionTime {
  readonly source?: string
  readonly documentRevision?: number | null
  readonly episode?: string
  /** First put: epoch milliseconds and source revision (not a business CAS token). */
  readonly registration?: { readonly recordedAt: number; readonly revision: number } | null
  /** Latest business update, never a viewer update or idempotent replay. */
  readonly updatedAt?: number
  readonly recommendationSupport?:RecommendationOutcome
}
export interface InstrumentSnapshot {
  readonly instance: InstrumentInstance
  readonly revision: number
  readonly businessRevision: number
  readonly viewerRevision: number
  readonly scope: InstrumentScope
  readonly focusedWorkflowId: string | null
  readonly workflows: readonly WorkflowRecord[]
  readonly tickets: readonly TicketRecord[]
  readonly taskReferences: readonly (TaskReferenceRecord & { readonly provenance?: Pick<InstrumentCurrentProvenance, 'author' | 'recordedAt'> })[]
  readonly capabilities: { readonly taskReferences: true; readonly taskReferenceProgress: boolean; readonly storageVersions: readonly [1, 2, 3, 4, 5, 6]; readonly structuredDecisionResults: true; readonly decisionRecommendationAdoption: boolean }
  /** Unfiltered authorized obligations; focusing a new workflow never erases old matters. */
  readonly decisions: readonly (DecisionRecord & InstrumentDecisionTime & { readonly view: DecisionViewValue })[]
  readonly changes: readonly InstrumentEvent[]
  readonly historyCoverage?: {readonly checkpointRevision:number;readonly purged:boolean}
  readonly summary: {
    readonly countingScope: 'instance' | 'assignment'
    readonly decisionSource?: 'unbound' | 'current' | 'unknown'
    readonly decisionIssues?: readonly string[]
    readonly totalTickets: number
    readonly totalTaskReferences: number
    readonly statusCounts: readonly { readonly workflowId: string; readonly axisKey: string; readonly label: string; readonly counting: 'exclusive' | 'overlapping'; readonly unreported: number; readonly statuses: readonly { readonly statusKey: string; readonly label: string; readonly count: number; readonly meaning: string | null; readonly summaryPriority?: number }[] }[]
    readonly pendingDecisionCount: number
    readonly pendingUserDecisionCount: number
    readonly pendingForPrincipalCount: number
    readonly awaitingImplementationCount: number
  }
}
/** Metadata of the latest business version, not a retained history entry. */
export type InstrumentCurrentProvenance = Pick<Change<unknown>, 'author' | 'recordedAt' | 'references'>
export type InstrumentCurrentWorkflow = Omit<WorkflowRecord, 'history'> & { readonly provenance: InstrumentCurrentProvenance }
export type InstrumentCurrentTicket = Omit<TicketRecord, 'history'> & { readonly provenance: InstrumentCurrentProvenance }
export type InstrumentCurrentTaskReference = Omit<TaskReferenceRecord, 'history'> & { readonly provenance: InstrumentCurrentProvenance }
export type InstrumentCurrentDecision = Omit<DecisionRecord, 'history' | 'creator'> & InstrumentDecisionTime & {
  readonly creator: InstrumentAuthor
  readonly provenance: InstrumentCurrentProvenance
  readonly view: DecisionViewValue
}
type InstrumentDecisionRow = InstrumentSnapshot['decisions'][number] | InstrumentCurrentDecision
/** Authorized current bodies and full summary; never contains histories or changes.
 * Bodies are intentionally complete here: the model adapter owns its byte budget and locators.
 */
export interface InstrumentCurrentSnapshot extends Omit<InstrumentSnapshot, 'workflows' | 'tickets' | 'taskReferences' | 'decisions' | 'changes' | 'historyCoverage'> {
  readonly workflows: readonly InstrumentCurrentWorkflow[]
  readonly tickets: readonly InstrumentCurrentTicket[]
  readonly taskReferences: readonly InstrumentCurrentTaskReference[]
  readonly decisions: readonly InstrumentCurrentDecision[]
}
type InstrumentCurrentCut = Pick<InstrumentCurrentSnapshot, 'instance' | 'scope' | 'revision' | 'businessRevision' | 'viewerRevision'>
/** @internal One authorized model collection or its current source dependencies.
 * Unselected fields are absent, not empty or calculated from an incomplete view.
 */
export type InstrumentModelCurrent = InstrumentCurrentCut & (
  | { readonly selection: 'source-health' }
  | { readonly selection: 'workflow'; readonly workflows: InstrumentCurrentSnapshot['workflows'] }
  | { readonly selection: 'ticket'; readonly tickets: InstrumentCurrentSnapshot['tickets'] }
  | { readonly selection: 'task-reference'; readonly taskReferences: InstrumentCurrentSnapshot['taskReferences'] }
  | { readonly selection: 'decision'; readonly capabilities: InstrumentSnapshot['capabilities']; readonly decisions: InstrumentCurrentSnapshot['decisions'] }
  | { readonly selection: 'status-count'; readonly statusCounts: InstrumentCurrentSnapshot['summary']['statusCounts'] }
  | ({ readonly selection: 'pending-release' } & Pick<InstrumentCurrentSnapshot, 'workflows' | 'tickets'>)
)
export type InstrumentModelCurrentSelection = InstrumentModelCurrent['selection']
/** Current authorized badge facts; no retained versions, changes or decision bodies. */
export interface InstrumentSummary {
  readonly instance: InstrumentInstance
  readonly revision: number
  readonly businessRevision: number
  readonly viewerRevision: number
  readonly scope: InstrumentScope
  readonly summary: {
    readonly countingScope: 'instance' | 'assignment'
    readonly pendingUserDecisionCount: number
  }
}
export interface InstrumentApplyResult { readonly appliedRevision: number; readonly replayed: boolean; readonly snapshot: InstrumentSnapshot; readonly recommendation?:RecommendationOutcome }
export interface InstrumentCleanupResult extends InstrumentApplyResult {
  readonly removedVersions:number;readonly checkpointRevision:number;readonly coverage:readonly InstrumentCleanupCoverage[]
}
export type { InstrumentCompactInput, InstrumentPurgeHistoryInput, InstrumentHistoryTarget, InstrumentCleanupCoverage } from './instrument-state.js'
function digest(payload:unknown,author:InstrumentAuthor):string {return createHash('sha256').update(JSON.stringify({payload,author})).digest('hex')}
// Source order, author and timestamp cannot distinguish a marker from a subsequent put.
// Index only immutable, validated histories; never add receipt metadata to the wire DTO.
const referenceIdentities = new WeakMap<TaskReferenceRecord['history'], TaskReferenceRecord['history']>()
function indexReferenceHistory(document: InstrumentDocument, row: TaskReferenceRecord): void {
  if (document.schemaVersion !== 6 || !row.value.progress || referenceIdentities.has(row.history)) return
  const cut = document.checkpoint.throughRevision
  const identities = row.history.flatMap(change => {
    const action = change.revision <= cut ? document.dedup[change.revision - 1]?.command?.action
      : document.events[change.revision - cut - 1]?.command.action
    if (action === 'set-task-progress') return []
    if (action !== 'put-task-reference') throw new ControlsError('invalid-state', 'reference history lacks a source operation')
    const { progress: _marker, ...value } = change.value
    return [Object.freeze({ ...change, value: Object.freeze(value) })]
  })
  referenceIdentities.set(row.history, Object.freeze(identities))
}
export function referenceIdentityHistory(row: TaskReferenceRecord): TaskReferenceRecord['history'] {
  if (!row.value.progress) return row.history
  const identities = referenceIdentities.get(row.history)
  if (!identities) throw new ControlsError('invalid-state', 'reference identity history unavailable')
  return identities
}

const verifiedMarkerReceipts = new WeakSet<InstrumentDocument>()
/** Verify reconstructable marker receipts on the Host, where Node crypto is available.
 * Purged versions no longer have the original declaration array and cannot be reconstructed. */
function verifyRetainedMarkerReceipts(document: InstrumentDocument): void {
  if (document.schemaVersion !== 6 || verifiedMarkerReceipts.has(document)) return
  const markers = new Map(document.dedup.filter(row => row.command?.action === 'set-task-progress').map(row => [row.appliedRevision, row]))
  if (markers.size > 0) for (const row of document.checkpoint.state.taskReferences) for (const version of row.history) {
    const receipt = markers.get(version.revision), metadata = receipt?.command, progress = version.value.progress
    if (!receipt || !metadata || metadata.target.kind !== 'task-reference' || !progress) continue // structural proof is checked by the document parser
    const { author, recordedAt: _time, ...value } = progress
    const command = parseInstrumentCommand({ action: metadata.action, operationId: receipt.operationId, expectedRevision: metadata.expectedRevision,
      workflowId: row.workflowId, localTicketId: row.localTicketId, references: version.references, value })
    if (digest(command, author) !== receipt.digest) throw new ControlsError('invalid-state', 'retained task progress differs from original operation digest')
  }
  verifiedMarkerReceipts.add(document)
}
function compactInput(value:unknown):InstrumentCompactInput {
  const c=record(value,'source compact input',['operationId','expectedRevision'])
  return freeze({operationId:id(c.operationId,'operationId'),expectedRevision:revision(c.expectedRevision,'expected document revision')})
}

function purgeInput(value:unknown):InstrumentPurgeHistoryInput {
  const p=record(value,'source purge input',['operationId','expectedRevision','throughRevision','targets'])
  const targets=array(p.targets,'explicit history targets').map(parseInstrumentHistoryTarget).sort((a,b)=>JSON.stringify(a)<JSON.stringify(b)?-1:JSON.stringify(a)>JSON.stringify(b)?1:0)
  if(targets.length===0 || targets.length>100 || new Set(targets.map(t=>JSON.stringify(t))).size!==targets.length) invalid('source purge requires 1..100 unique explicit targets')
  return freeze({operationId:id(p.operationId,'operationId'),expectedRevision:revision(p.expectedRevision,'expected document revision'),throughRevision:revision(p.throughRevision,'throughRevision'),targets})
}
type CheckpointDocument = Exclude<InstrumentDocument, InstrumentDocumentV1>
function checkpointPayload(document:CheckpointDocument,state:InstrumentState):InstrumentState|Omit<InstrumentState,'taskReferences'> {
  const {taskReferences:_references,...legacy}=state
  return document.schemaVersion>=3 ? state : legacy
}
function targetMatches(target:InstrumentHistoryTarget,kind:'workflow'|'ticket'|'task-reference'|'decision',row:WorkflowRecord|TicketRecord|TaskReferenceRecord|DecisionRecord):boolean {
  if(target.kind!==kind || target.workflowId!==row.workflowId) return false
  if(target.kind==='workflow') return true
  if(target.kind==='ticket' || target.kind==='task-reference') return 'localTicketId' in row && target.localTicketId===row.localTicketId
  return 'decisionId' in row && target.decisionId===row.decisionId
}
function parseAccess(value: unknown, principal: string, sessionId: string): InstrumentAccess {
  const raw = record(value, 'instrument access', ['author', 'scope'])
  const author = parseAuthor(raw.author)
  if (author.principalId !== principal || (author.kind === 'agent' && author.sessionId !== sessionId)) throw new ControlsError('access-denied', 'host author does not match authenticated caller')
  const scope = record(raw.scope, 'instrument scope')
  if (scope.kind === 'coordinator') { record(scope, 'coordinator scope', ['kind']); return freeze({ author, scope: { kind: 'coordinator' } }) }
  record(scope, 'assignment scope', ['kind', 'workflowId', 'ticketIds'])
  if (scope.kind !== 'assigned') invalid('host must supply a coordinator or assigned scope')
  const ticketIds = array(scope.ticketIds, 'assigned ticketIds').map(value => id(value, 'assigned ticketId'))
  if (new Set(ticketIds).size !== ticketIds.length) invalid('duplicate assigned ticketId')
  return freeze({ author, scope: { kind: 'assigned', workflowId: scope.workflowId === null ? null : id(scope.workflowId, 'assigned workflowId'), ticketIds } })
}
function creatorOf(row:DecisionRecord):string {return row.creator?.principalId ?? row.history[0]!.author.principalId}
function decisionAllowed(access: InstrumentAccess, workflowId: string, value: Pick<DecisionValue, 'ticketIds'>, creator: string): boolean {
  if (access.scope.kind === 'coordinator') return true
  if (access.scope.workflowId !== workflowId) return false
  const tickets = value.ticketIds ?? []
  return tickets.length === 0 ? creator === access.author.principalId : tickets.every(ticket => access.scope.kind === 'assigned' && access.scope.ticketIds.includes(ticket))
}

interface DecisionRegistrationProof {
  readonly registration: NonNullable<InstrumentDecisionTime['registration']>
  readonly creator: string
  readonly ticketIds?: readonly string[]
}
// Only load()'s validated immutable source identities enter this cache. It stores
// first-version authorization facts, not first bodies or principal-specific results.
const registrationIndexes = new WeakMap<InstrumentDocument, ReadonlyMap<string, DecisionRegistrationProof>>()
function registrationIndex(document: InstrumentDocument): ReadonlyMap<string, DecisionRegistrationProof> {
  const known = registrationIndexes.get(document)
  if (known) return known
  const proofs = new Map<string, DecisionRegistrationProof>()
  if (document.schemaVersion !== 1) {
    // Receipts are validated as a complete, ordered source-revision chain. They
    // survive purge without retaining deleted business bodies. Time need not be monotonic.
    for (const receipt of document.dedup) {
      const metadata = receipt.command
      if (metadata?.action !== 'put-decision' || metadata.target.kind !== 'decision') continue
      const key = JSON.stringify([metadata.target.workflowId, metadata.target.decisionId])
      if (!proofs.has(key)) proofs.set(key, { registration: { recordedAt: metadata.recordedAt, revision: receipt.appliedRevision }, creator: receipt.author.principalId })
    }
    for (const row of document.checkpoint.state.decisions) {
      const key = JSON.stringify([row.workflowId, row.decisionId]), proof = proofs.get(key)
      const firstRetained = row.history[0]
      // Retained history is only an ACL witness when its revision matches the
      // independently proven first put. A purged or filtered first version is unknown.
      if (proof && firstRetained?.revision === proof.registration.revision) proofs.set(key, { ...proof, ticketIds: firstRetained.value.ticketIds ?? [] })
    }
  }
  for (const event of document.events) {
    const command = event.command
    if (command.action !== 'put-decision') continue
    const key = JSON.stringify([command.workflowId, command.decisionId])
    if (!proofs.has(key)) proofs.set(key, { registration: { recordedAt: event.recordedAt, revision: event.revision },
      creator: event.author.principalId, ticketIds: command.value.ticketIds ?? [] })
  }
  registrationIndexes.set(document, proofs)
  return proofs
}
function registrationFor(document: InstrumentDocument, access: InstrumentAccess, workflowId: string, decisionId: string): Exclude<InstrumentDecisionTime['registration'], undefined> {
  const proof = registrationIndex(document).get(JSON.stringify([workflowId, decisionId]))
  if (!proof || (access.scope.kind !== 'coordinator' && (proof.ticketIds === undefined || !decisionAllowed(access, workflowId, proof, proof.creator)))) return null
  return proof.registration
}

function selectionsFor(value: TicketValue, axisKey: string): readonly string[] {
  return Object.hasOwn(value.statuses, axisKey) ? value.statuses[axisKey]! : []
}
function statusCountsFor(workflows: readonly InstrumentCurrentWorkflow[], tickets: readonly InstrumentCurrentTicket[]): InstrumentSnapshot['summary']['statusCounts'] {
  return workflows.flatMap(workflow => workflow.value.axes.map(axis => {
    const scoped = tickets.filter(ticket => ticket.workflowId === workflow.workflowId)
    return { workflowId: workflow.workflowId, axisKey: axis.axisKey, label: axis.label, counting: axis.counting,
      unreported: scoped.filter(ticket => selectionsFor(ticket.value, axis.axisKey).length === 0).length,
      statuses: axis.statuses.map(status => ({ statusKey: status.statusKey, label: status.label, meaning: status.meaning ?? null,
        ...(status.summaryPriority === undefined ? {} : { summaryPriority: status.summaryPriority }),
        count: scoped.filter(ticket => selectionsFor(ticket.value, axis.axisKey).includes(status.statusKey)).length })) }
  }))
}

interface CurrentDecision {
  readonly workflowId: string
  readonly creator: string
  readonly ticketIds: readonly string[]
  readonly pending: boolean
  readonly userAddressee: boolean
}
interface CurrentDecisionIndex {
  readonly businessRevision: number
  readonly viewerRevisions: ReadonlyMap<string, number>
  readonly decisions: readonly CurrentDecision[]
}
// Only load()'s validated immutable documents enter this cache. This is deliberately
// separate from the full pure-state memo used by projectInstrumentDocument.
const currentDecisionIndexes = new WeakMap<InstrumentDocument, CurrentDecisionIndex>()
function currentDecisionIndex(document: InstrumentDocument): CurrentDecisionIndex {
  const known = currentDecisionIndexes.get(document)
  if (known !== undefined) return known
  const base = document.schemaVersion !== 1 ? document.checkpoint.state : undefined
  let businessRevision = base?.businessRevision ?? 0
  const viewerRevisions = new Map(Object.entries(base?.viewerRevisions ?? {}))
  const decisions = new Map<string, CurrentDecision>()
  const key = (workflowId: string, decisionId: string): string => JSON.stringify([workflowId, decisionId])
  for (const row of base?.decisions ?? []) decisions.set(key(row.workflowId, row.decisionId), {
    workflowId: row.workflowId, creator: creatorOf(row), ticketIds: row.value.ticketIds ?? [],
    pending: row.value.pending === true, userAddressee: row.value.addressee?.kind === 'user',
  })
  // Fold only count/authorization fields; never project or copy retained histories.
  for (const event of document.events) {
    const command = event.command
    if (command.action === 'set-decision-view') {
      viewerRevisions.set(event.author.principalId, command.expectedRevision + 1)
      continue
    }
    businessRevision++
    if(command.action==='adopt-decision-recommendation') {
      const target=key(command.workflowId,command.decisionId),previous=decisions.get(target)!
      decisions.set(target,{...previous,pending:false});continue
    }
    if (command.action !== 'put-decision') continue
    const target = key(command.workflowId, command.decisionId), previous = decisions.get(target)
    decisions.set(target, {
      workflowId: command.workflowId, creator: previous?.creator ?? event.author.principalId,
      ticketIds: command.value.ticketIds ?? previous?.ticketIds ?? [],
      pending: command.value.pending ?? previous?.pending ?? false,
      userAddressee: command.value.addressee === undefined ? previous?.userAddressee ?? false : command.value.addressee.kind === 'user',
    })
  }
  const current = Object.freeze({ businessRevision, viewerRevisions, decisions: freeze([...decisions.values()]) })
  currentDecisionIndexes.set(document, current)
  return current
}

interface InstrumentCurrentIndex {
  readonly businessRevision: number
  readonly viewerRevisions: Readonly<Record<string, number>>
  readonly workflows: readonly InstrumentCurrentWorkflow[]
  readonly tickets: readonly InstrumentCurrentTicket[]
  readonly taskReferences: readonly InstrumentCurrentTaskReference[]
  readonly decisions: readonly Omit<InstrumentCurrentDecision, 'view'>[]
  readonly decisionViews: InstrumentState['decisionViews']
}
const currentIndexes = new WeakMap<InstrumentDocument, InstrumentCurrentIndex>()
function currentIndex(document: InstrumentDocument): InstrumentCurrentIndex {
  const known = currentIndexes.get(document)
  if (known !== undefined) return known
  const base = document.schemaVersion !== 1 ? document.checkpoint.state : undefined
  let businessRevision = base?.businessRevision ?? 0
  const viewerRevisions = new Map(Object.entries(base?.viewerRevisions ?? {}))
  const workflows = new Map<string, InstrumentCurrentWorkflow>()
  const tickets = new Map<string, InstrumentCurrentTicket>()
  const taskReferences = new Map<string, InstrumentCurrentTaskReference>()
  const decisions = new Map<string, Omit<InstrumentCurrentDecision, 'view'>>()
  const views = new Map<string, InstrumentState['decisionViews'][number]>()
  const key = (...ids: string[]): string => JSON.stringify(ids)
  const provenance = (change: Pick<Change<unknown>, 'author' | 'recordedAt' | 'references'>): InstrumentCurrentProvenance =>
    ({ author: change.author, recordedAt: change.recordedAt, references: change.references })
  // Checkpoints retain histories for their separate callers; read only the latest metadata
  // and authoritative merged value here. Never spread a retained row into this index.
  for (const row of base?.workflows ?? []) workflows.set(row.workflowId, {
    workflowId: row.workflowId, revision: row.revision, value: row.value, provenance: provenance(row.history.at(-1)!) })
  for (const row of base?.tickets ?? []) tickets.set(key(row.workflowId, row.localTicketId), {
    workflowId: row.workflowId, localTicketId: row.localTicketId, revision: row.revision, value: row.value, provenance: provenance(row.history.at(-1)!) })
  for (const row of document.schemaVersion === 1 || document.schemaVersion === 2 ? [] : document.checkpoint.state.taskReferences) taskReferences.set(key(row.workflowId, row.localTicketId), {
    workflowId: row.workflowId, localTicketId: row.localTicketId, revision: row.revision, value: row.value,
    provenance: checkpointReferenceProvenance(document, row.workflowId, row.localTicketId) ?? provenance(row.history.at(-1)!) })
  for (const row of base?.decisions ?? []) decisions.set(key(row.workflowId, row.decisionId), {
    workflowId: row.workflowId, decisionId: row.decisionId, revision: row.revision, value: row.value,
    creator: row.creator ?? row.history[0]!.author, provenance: provenance(row.history.at(-1)!),
    ...(row.policyBinding ? {policyBinding:row.policyBinding} : {}),...(row.policySelection ? {policySelection:row.policySelection} : {}) })
  for (const row of base?.decisionViews ?? []) views.set(key(row.workflowId, row.decisionId, row.principalId), row)
  // The document was validated by load(). Fold only latest values and metadata, with
  // O(current rows) retained space, independent of the number of historic versions.
  for (const event of document.events) {
    const command = event.command, workflowId = command.workflowId
    if (command.action === 'set-decision-view') {
      viewerRevisions.set(event.author.principalId, command.expectedRevision + 1)
      views.set(key(workflowId, command.decisionId, event.author.principalId), {
        workflowId, decisionId: command.decisionId, principalId: event.author.principalId, revision: event.revision, value: command.value })
      continue
    }
    businessRevision++
    const metadata = { revision: event.revision, provenance: provenance({ ...event, references: command.references ?? [] }) }
    if (command.action === 'put-workflow') workflows.set(workflowId, { workflowId, ...metadata, value: command.value })
    else if (command.action === 'put-ticket') {
      const target = key(workflowId, command.localTicketId), previous = tickets.get(target)
      tickets.set(target, { workflowId, localTicketId: command.localTicketId, ...metadata, value: { ...previous?.value, ...command.value } })
    } else if (command.action === 'put-task-reference') {
      const target = key(workflowId, command.localTicketId), previous = taskReferences.get(target)
      taskReferences.set(target, { workflowId, localTicketId: command.localTicketId, ...metadata, value: { ...previous?.value, ...command.value } })
    } else if (command.action === 'set-task-progress') {
      const target = key(workflowId, command.localTicketId), previous = taskReferences.get(target)!
      taskReferences.set(target, { ...previous, revision: event.revision, value: { ...previous.value, progress: { ...command.value, author: event.author, recordedAt: event.recordedAt } } })
    } else if(command.action==='adopt-decision-recommendation') {
      const target=key(workflowId,command.decisionId),previous=decisions.get(target)!
      decisions.set(target,{...previous,...metadata,value:{...previous.value,pending:false},provenance:{...metadata.provenance,references:[...new Set([...previous.provenance.references,...command.references??[]])]},...(event.decisionPolicy?.kind==='adopted'?{policySelection:event.decisionPolicy.selection}:{})})
    } else {
      const target = key(workflowId, command.decisionId), previous = decisions.get(target)
      decisions.set(target, { workflowId, decisionId: command.decisionId, ...metadata,
        creator: previous?.creator ?? event.author, value: { ...previous?.value, ...command.value },
        ...(previous?.policyBinding ? {policyBinding:previous.policyBinding} : {}),...(event.decisionPolicy?.kind==='bound' ? {policyBinding:event.decisionPolicy.binding} : {}) })
    }
  }
  const current = freeze({ businessRevision, viewerRevisions: Object.fromEntries(viewerRevisions),
    workflows: [...workflows.values()], tickets: [...tickets.values()], taskReferences: [...taskReferences.values()], decisions: [...decisions.values()], decisionViews: [...views.values()] })
  currentIndexes.set(document, current)
  return current
}

/** Unmounted instrument seam; records model/user judgment, never judges it. */
export class SessionInstruments {
  constructor(private readonly controls: WorkspaceControls, private readonly storage: InstrumentStorage,
    private readonly authority: InstrumentAuthority, private readonly now: () => number = Date.now, private readonly decisionPolicy?:DecisionPolicyReader) {}

  private async policyState(instance:InstrumentInstance,signal?:AbortSignal):Promise<OwnerDecisionPolicyState|undefined> {
    signal?.throwIfAborted()
    if(this.decisionPolicy===undefined)return undefined
    try {
      const raw=await this.decisionPolicy.read(instance,signal)
      signal?.throwIfAborted()
      return parseOwnerDecisionPolicyState(raw)
    }catch{signal?.throwIfAborted();return undefined}
  }
  private supportDecisions<Rows extends readonly InstrumentDecisionRow[]>(decisions: Rows, controls: SessionControlsView, policy: OwnerDecisionPolicyState | undefined): readonly Rows[number][] {
    const now = this.now(), feature = controls.policy.features.pendingDecisions.status === 'configured'
    return decisions.map(row => ({ ...row, recommendationSupport: evaluateRecommendationSupport(row, policy, feature, now) }))
  }
  private supportSnapshot<T extends InstrumentSnapshot|InstrumentCurrentSnapshot>(snapshot:T,controls:SessionControlsView,policy:OwnerDecisionPolicyState|undefined):T {
    return freeze({...snapshot,capabilities:{...RECORD_CAPABILITIES,decisionRecommendationAdoption:this.decisionPolicy!==undefined},decisions:this.supportDecisions(snapshot.decisions,controls,policy)}) as T
  }

  private async refreshWriteContext(principal:string,sessionId:string,previous:{controls:SessionControlsView;access:InstrumentAccess},state:InstrumentState,command:InstrumentCommand,signal?:AbortSignal):Promise<{controls:SessionControlsView;access:InstrumentAccess}> {
    const fresh=await this.context(principal,sessionId,'write',signal)
    const a=previous.controls.instance,b=fresh.controls.instance
    if(a.instrumentInstanceId!==b.instrumentInstanceId||a.ownerSessionId!==b.ownerSessionId||a.controlWorkspaceId!==b.controlWorkspaceId) throw new ControlsError('association-conflict','owner instance changed during policy read')
    if(JSON.stringify(previous.access.author)!==JSON.stringify(fresh.access.author)) throw new ControlsError('access-denied','actual author changed during policy read')
    this.checkChange(state,command,fresh.access)
    return fresh
  }
  private applyResult(command:InstrumentCommand,appliedRevision:number,replayed:boolean,snapshot:InstrumentSnapshot,effect?:DecisionPolicyEventEffect):InstrumentApplyResult {
    const recommendation=command.action==='adopt-decision-recommendation'&&effect?.kind==='adopted' ? {status:'adopted' as const,selection:effect.selection}
      : command.action==='put-decision' ? snapshot.decisions.find(r=>r.workflowId===command.workflowId&&r.decisionId===command.decisionId)?.recommendationSupport : undefined
    return freeze({appliedRevision,replayed,snapshot,...(recommendation?{recommendation}:{})})
  }
  async read(principal: string, sessionId: string, filter: InstrumentFilter = {}, signal?: AbortSignal): Promise<InstrumentSnapshot> {
    signal?.throwIfAborted()
    const parsedFilter = this.filter(filter)
    const context = await this.context(principal, sessionId, 'read', signal)
    const document = await this.visibleDocument(context.controls.instance, context.access, signal)
    const policy = await this.policyState(context.controls.instance)
    signal?.throwIfAborted()
    return this.supportSnapshot(this.snapshot(document, context.access, parsedFilter, context.controls.policy.decisionOnly),context.controls,policy)
  }

  private readonly observedRecords = new WeakMap<InstrumentDocument, { readonly key: string; readonly value: WeakRef<InstrumentSnapshot> }>()
  /** Full observed records: always reauthorize and check the actual source before
   * reusing a projection of that exact parsed document and current reader/policy. */
  async readObserved(principal: string, sessionId: string, signal: AbortSignal): Promise<InstrumentSnapshot> {
    const { controls, access } = await this.context(principal, sessionId, 'read', signal)
    const document = await this.visibleDocument(controls.instance, access, signal)
    const policy = await this.policyState(controls.instance, signal)
    signal.throwIfAborted()
    const now = this.now(), feature = controls.policy.features.pendingDecisions.status === 'configured'
    const key = JSON.stringify([controls.policy.decisionOnly, access, policy, policy === undefined ? null : evaluateOwnerDecisionPolicy(policy, feature, now)])
    const entry = this.observedRecords.get(document), cached = entry?.key === key ? entry.value.deref() : undefined
    if (cached !== undefined) return cached
    const snapshot = this.snapshot(document, access, {}, controls.policy.decisionOnly)
    const value = freeze({ ...snapshot, decisions: snapshot.decisions.map(row => ({ ...row, recommendationSupport: evaluateRecommendationSupport(row, policy, feature, now) })) })
    this.observedRecords.set(document, { key, value: new WeakRef(value) })
    return value
  }

  private async currentCut(principal: string, sessionId: string, signal?: AbortSignal) {
    const { controls, access } = await this.context(principal, sessionId, 'read', signal)
    const { instance } = controls
    const document = await this.visibleDocument(instance, access, signal)
    signal?.throwIfAborted()
    const state = currentIndex(document), { scope, author } = access
    const withinWorkflow = (row: { workflowId: string }): boolean => scope.kind === 'coordinator' || row.workflowId === scope.workflowId
    const withinTicket = (row: { workflowId: string; localTicketId: string }): boolean => withinWorkflow(row) && (scope.kind === 'coordinator' || scope.ticketIds.includes(row.localTicketId))
    const cut: InstrumentCurrentCut = { instance, revision: document.revision, businessRevision: state.businessRevision, viewerRevision: this.viewerRevision(state, author.principalId), scope }
    return { controls, access, cut,
      workflows: () => state.workflows.filter(withinWorkflow),
      tickets: () => state.tickets.filter(withinTicket),
      taskReferences: () => state.taskReferences.filter(withinTicket),
      decisions: () => state.decisions.filter(row => decisionAllowed(access, row.workflowId, row.value, row.creator.principalId))
        .map(row => ({ ...row, registration: registrationFor(document, access, row.workflowId, row.decisionId), updatedAt: row.provenance.recordedAt, view: state.decisionViews.find(view => view.workflowId === row.workflowId && view.decisionId === row.decisionId && view.principalId === author.principalId)?.value ?? { read: false, hidden: false } })),
    }
  }

  /** @internal Same authenticated, current source cut as readCurrent; projects only the selected collection. */
  async readModelCurrent(principal: string, sessionId: string, selection: InstrumentModelCurrentSelection, signal?: AbortSignal): Promise<InstrumentModelCurrent> {
    const current = await this.currentCut(principal, sessionId, signal)
    signal?.throwIfAborted()
    const { cut } = current
    switch (selection) {
      case 'source-health': return freeze({ ...cut, selection })
      case 'workflow': return freeze({ ...cut, selection, workflows: current.workflows() })
      case 'ticket': return freeze({ ...cut, selection, tickets: current.tickets() })
      case 'task-reference': return freeze({ ...cut, selection, taskReferences: current.taskReferences() })
      case 'status-count': return freeze({ ...cut, selection, statusCounts: statusCountsFor(current.workflows(), current.tickets()) })
      case 'pending-release': return freeze({ ...cut, selection, workflows: current.workflows(), tickets: current.tickets() })
      case 'decision': {
        const policy = await this.policyState(cut.instance, signal)
        signal?.throwIfAborted()
        return freeze({ ...cut, selection, capabilities: { ...RECORD_CAPABILITIES, decisionRecommendationAdoption:this.decisionPolicy!==undefined }, decisions: this.supportDecisions(current.decisions(), current.controls, policy) })
      }
    }
  }

  async readCurrent(principal: string, sessionId: string, signal?: AbortSignal, decisionsOnly = false): Promise<InstrumentCurrentSnapshot> {
    const current = await this.currentCut(principal, sessionId, signal)
    const { access, controls, cut } = current
    const workflows = decisionsOnly || controls.policy.decisionOnly ? [] : current.workflows()
    const tickets = decisionsOnly || controls.policy.decisionOnly ? [] : current.tickets()
    const taskReferences = decisionsOnly || controls.policy.decisionOnly ? [] : current.taskReferences()
    const decisions = current.decisions()
    const statusCounts = statusCountsFor(workflows, tickets)
    const snapshot:InstrumentCurrentSnapshot=freeze({ ...cut,
      focusedWorkflowId: null, capabilities: { ...RECORD_CAPABILITIES, decisionRecommendationAdoption:this.decisionPolicy!==undefined }, workflows, tickets, taskReferences, decisions,
      summary: { countingScope: access.scope.kind === 'coordinator' ? 'instance' : 'assignment', totalTickets: tickets.length, totalTaskReferences: taskReferences.length, statusCounts,
        pendingDecisionCount: decisions.filter(row => row.value.pending).length,
        pendingUserDecisionCount: decisions.filter(row => row.value.pending && row.value.addressee?.kind === 'user').length,
        pendingForPrincipalCount: decisions.filter(row => row.value.pending && row.value.addressee?.principalId === access.author.principalId).length,
        awaitingImplementationCount: decisions.filter(row => row.value.awaitingImplementation).length } })
    return this.supportSnapshot(snapshot,controls,await this.policyState(cut.instance,signal))
  }

  async readSummary(principal: string, sessionId: string, signal?: AbortSignal): Promise<InstrumentSummary> {
    const { controls, access } = await this.context(principal, sessionId, 'read', signal)
    return this.readSummaryAtCut(controls.instance, access, signal)
  }

  /** @internal Projection of one freshly authorized read cut. The Runtime owns both
   * authorization barriers; this source method has no Remote or model tool entry point. */
  async readSummaryAtCut(instance: InstrumentInstance, access: InstrumentAccess, signal?: AbortSignal): Promise<InstrumentSummary> {
    const document = await this.visibleDocument(instance, access, signal)
    const current = currentDecisionIndex(document)
    let pendingUserDecisionCount = 0
    for (const decision of current.decisions) {
      if (decision.pending && decision.userAddressee && decisionAllowed(access, decision.workflowId, decision, decision.creator)) pendingUserDecisionCount++
    }
    return freeze({ instance, revision: document.revision,
      businessRevision: current.businessRevision, viewerRevision: current.viewerRevisions.get(access.author.principalId) ?? 0,
      scope: access.scope, summary: { countingScope: access.scope.kind === 'coordinator' ? 'instance' : 'assignment', pendingUserDecisionCount } })
  }

  /** @internal Fresh authorized cut supplied and revalidated by the UI Runtime read.
   * Do not build registration proofs, decision views, policy support, or retained row histories. */
  async readInputProgressAtCut(instance: InstrumentInstance, access: InstrumentAccess, signal: AbortSignal, decisionOnly = false, markerMode?: (workflowId: string, localTicketId: string) => 'exclude' | 'unmarked' | undefined): Promise<InputProgressRecords> {
    if (decisionOnly) {
      const { summary } = await this.readSummaryAtCut(instance, access, signal)
      signal.throwIfAborted()
      return freeze({ workflows: [], needsRecordCheck: false,
        summary: { ...summary, totalTickets: 0, totalTaskReferences: 0, awaitingImplementationCount: 0 } })
    }
    const document = await this.visibleDocument(instance, access, signal)
    signal.throwIfAborted()
    const state = currentIndex(document), { scope } = access
    const withinWorkflow = (workflowId: string) => scope.kind === 'coordinator' || workflowId === scope.workflowId
    const assigned = scope.kind === 'assigned' ? new Set(scope.ticketIds) : null
    const withinTicket = (row: { workflowId: string; localTicketId: string }) => withinWorkflow(row.workflowId) && (assigned === null || assigned.has(row.localTicketId))
    const workflows = state.workflows.filter(row => withinWorkflow(row.workflowId))
    const group = new Map(workflows.map(row => [row.workflowId, { definition: row, tickets: [] as InstrumentCurrentTicket[], references: 0, lastActivity: row.revision,
      progressCounts: { unmarked: 0, 'not-started': 0, 'in-progress': 0, blocked: 0, delivered: 0 } }]))
    let totalTickets = 0, totalTaskReferences = 0
    for (const ticket of state.tickets) {
      if (!withinTicket(ticket)) continue
      totalTickets++
      const lane = group.get(ticket.workflowId)!
      lane.tickets.push(ticket); lane.lastActivity = Math.max(lane.lastActivity, ticket.revision)
    }
    const referenceOrder = new Set<string>()
    for (const reference of state.taskReferences) {
      if (!withinTicket(reference)) continue
      const mode = markerMode?.(reference.workflowId, reference.localTicketId)
      if (mode === 'exclude') continue
      totalTaskReferences++
      const lane = group.get(reference.workflowId)!
      lane.references++; lane.lastActivity = Math.max(lane.lastActivity, reference.revision)
      lane.progressCounts[mode ?? reference.value.progress?.status ?? 'unmarked']++
      referenceOrder.add(reference.workflowId)
    }
    // Stable ties preserve the existing grouping order: first defined axes, then references-only workflows.
    const shown = new Set([...workflows.filter(row => row.value.axes.length !== 0).map(row => row.workflowId), ...referenceOrder])
    const progress = [...shown].map(workflowId => {
      const lane = group.get(workflowId)!
      return { workflowId, lastActivity: lane.lastActivity, ticketCount: lane.tickets.length, referenceCount: lane.references, progressCounts: lane.progressCounts,
        axes: statusCountsFor([lane.definition], lane.tickets).map(({ axisKey, label, counting, unreported, statuses }) =>
          ({ axisKey, label, counting, unreported, statuses: statuses.map(({ statusKey, label, count }) => ({ statusKey, label, count })) })) }
    }).sort((left, right) => right.lastActivity - left.lastActivity)
    let pendingUserDecisionCount = 0, awaitingImplementationCount = 0, needsRecordCheck = false
    for (const decision of state.decisions) {
      const value = decision.value
      if (!decisionAllowed(access, decision.workflowId, value, decision.creator.principalId)) continue
      if (value.awaitingImplementation === true) { awaitingImplementationCount++; needsRecordCheck = true }
      if (value.pending === true) {
        if (value.addressee?.kind === 'user') pendingUserDecisionCount++
        else needsRecordCheck = true
      }
    }
    return { workflows: progress, needsRecordCheck, summary: { countingScope: scope.kind === 'coordinator' ? 'instance' : 'assignment',
      totalTickets, totalTaskReferences, pendingUserDecisionCount, awaitingImplementationCount } }
  }

  async apply(principal: string, sessionId: string, input: InstrumentCommand, signal?: AbortSignal,
    commit: (write: () => Promise<boolean>) => Promise<boolean> = write => write()): Promise<InstrumentApplyResult> {
    signal?.throwIfAborted()
    const original = parseInstrumentCommand(input) // detach before any awaited host access
    const prepare = async <T>(work: Promise<T>): Promise<T> => {
      try {const value=await work;signal?.throwIfAborted();return value}
      catch(error){signal?.throwIfAborted();throw error}
    }
    for (let attempt = 0; attempt < 32; attempt += 1) {
      signal?.throwIfAborted()
      let command = original
      let context = await prepare(this.context(principal, sessionId, 'write', signal))
      const current = await prepare(this.load(context.controls.instance, signal))
      const state = projectInstrumentDocument(current)
      this.checkChange(state, command, context.access)
      // Storage requires a declared workflow. Only the first owner question may create
      // this empty namespace; it is not a ticket or a model-facing setup operation.
      // Keep both one-revision CAS receipts. An interrupted/retried request may advance
      // its expected revision only across its own exact initialization, never another edit.
      if((context.controls.policy.decisionOnly || context.controls.policy.tools?.record==='decisions') && command.action==='put-decision' && context.access.scope.kind==='coordinator'){
        const {workflowId,decisionId}=command
        const existing=state.decisions.some(row=>row.workflowId===workflowId&&row.decisionId===decisionId)
        if(!existing&&command.workflowId!=='decisions')invalid('new questions require workflowId=decisions')
        if(!existing)this.checkFeature(context.controls,state,command)
        const operationId='decision-init:'+digest(command,context.access.author)
        const initialized=current.events.some(event=>event.command.operationId===operationId)
          || current.schemaVersion!==1&&current.dedup.some(receipt=>receipt.operationId===operationId)
        if(initialized||!state.workflows.some(row=>row.workflowId===command.workflowId)){
          await this.apply(principal,sessionId,{action:'put-workflow',operationId,expectedRevision:command.expectedRevision,
            workflowId:command.workflowId,value:{title:'待你裁决',axes:[]}},signal,commit)
          command={...command,expectedRevision:increment(command.expectedRevision)}
          if(!initialized)continue
        }
      }
      const receipt=current.schemaVersion!==1 ? current.dedup.find(d=>d.operationId===command.operationId) : undefined
      if(receipt) {
        if(receipt.kind!=='command' || receipt.digest!==digest(command,context.access.author)) throw new ControlsError('operation-conflict','operationId already belongs to another author or payload')
        const policy=await this.policyState(context.controls.instance,signal)
        signal?.throwIfAborted()
        if(this.decisionPolicy) context=await prepare(this.refreshWriteContext(principal,sessionId,context,state,command,signal))
        const snapshot=this.supportSnapshot(this.snapshot(current,context.access,{},context.controls.policy.decisionOnly),context.controls,policy)
        return this.applyResult(command,receipt.appliedRevision,true,snapshot,receipt.command?.decisionPolicy)
      }
      const prior = current.events.find(event => event.command.operationId === command.operationId)
      if (prior) {
        if (JSON.stringify(prior.command) !== JSON.stringify(command) || JSON.stringify(prior.author) !== JSON.stringify(context.access.author)) throw new ControlsError('operation-conflict', 'operationId already belongs to another author or payload')
        const policy=await this.policyState(context.controls.instance,signal)
        signal?.throwIfAborted()
        if(this.decisionPolicy) context=await prepare(this.refreshWriteContext(principal,sessionId,context,state,command,signal))
        const snapshot=this.supportSnapshot(this.snapshot(current,context.access,{},context.controls.policy.decisionOnly),context.controls,policy)
        return this.applyResult(command,prior.revision,true,snapshot,prior.decisionPolicy)
      }
      const targetRevision = command.action === 'set-decision-view' ? this.viewerRevision(state, principal) : state.businessRevision
      if (targetRevision !== command.expectedRevision) throw new ControlsError('revision-conflict', 'instrument business/viewer revision changed; reload before updating')
      this.checkFeature(context.controls, state, command)
      if(command.action==='adopt-decision-recommendation' && (!this.decisionPolicy||context.access.author.kind!=='agent')) throw new ControlsError('access-denied','recommendation adoption requires supported agent context')
      const policy=await this.policyState(context.controls.instance,signal)
      signal?.throwIfAborted()
      if(this.decisionPolicy && (command.action==='put-decision'||command.action==='adopt-decision-recommendation'||command.action==='set-task-progress')) context=await prepare(this.refreshWriteContext(principal,sessionId,context,state,command,signal))
      this.checkFeature(context.controls,state,command)
      const finalTime=revision(this.now(),'recordedAt')
      let decisionPolicy:DecisionPolicyEventEffect|undefined
      if(command.action==='adopt-decision-recommendation') {
        const row=state.decisions.find(row=>row.workflowId===command.workflowId&&row.decisionId===command.decisionId)
        if(!row) invalid('adoption refers to unknown decision')
        if(row.revision!==command.value.decisionRevision) throw new ControlsError('revision-conflict','decision source revision changed')
        const support=evaluateRecommendationSupport(row,policy,context.controls.policy.features.pendingDecisions.status==='configured',finalTime)
        if(support.status!=='candidate') throw new ControlsError(support.status==='unknown'?'invalid-state':'feature-disabled','recommendation cannot be adopted: '+('reason' in support ? support.reason : support.status))
        const c=support.candidate,v=command.value
        if(c.decisionRevision!==v.decisionRevision||c.optionKey!==v.optionKey||c.policyEpochId!==v.policyEpochId||c.policyRevision!==v.policyRevision) throw new ControlsError('revision-conflict','adoption candidate changed')
        decisionPolicy={kind:'adopted',selection:{kind:'owner-policy',selectedOptionKey:c.optionKey,decisionSourceRevision:c.decisionRevision,policy:row.policyBinding!.policy,authorizedAt:finalTime}}
      }
      if(command.action==='put-decision' && !state.decisions.some(row=>row.workflowId===command.workflowId&&row.decisionId===command.decisionId)
        && context.access.author.kind==='agent' && command.value.pending===true && command.value.addressee?.kind==='user'
        && policy?.epoch && evaluateOwnerDecisionPolicy(policy,context.controls.policy.features.pendingDecisions.status==='configured',finalTime).status==='active'
        && (command.value.addressee.principalId==null||command.value.addressee.principalId===policy.epoch.authorizedBy.principalId)
        && typeof command.value.recommendation==='string' && command.value.options?.filter(o=>o.key===command.value.recommendation).length===1) {
        decisionPolicy={kind:'bound',binding:{createdRevision:increment(current.revision),optionKey:command.value.recommendation,policy:policy.epoch}}
      }
      const candidate: InstrumentDocument = { ...upgradeInstrumentDocument(current, command.action === 'put-task-reference',decisionPolicy!==undefined,command.action==='put-decision' && command.value.result!==null && typeof command.value.result==='object',command.action==='set-task-progress'), revision: increment(current.revision),
        events: [...current.events, { revision: increment(current.revision), recordedAt:finalTime, author: context.access.author, command,...(decisionPolicy?{decisionPolicy}:{}) }] }
      projectInstrumentDocument(candidate) // malformed references are input errors, not business rulings
      let next = parseInstrumentDocument(candidate)
      // Finish all validation/projection work BEFORE the final trusted clock gate.
      // The storage CAS validates/detaches its input inside the CAS invocation.
      this.snapshot(next,context.access,{},context.controls.policy.decisionOnly)
      if(decisionPolicy) {
        const authorizedAt=revision(this.now(),'final authorization time')
        if(!policy || evaluateOwnerDecisionPolicy(policy,context.controls.policy.features.pendingDecisions.status==='configured',authorizedAt).status!=='active') {
          if(decisionPolicy.kind==='adopted') throw new ControlsError('feature-disabled','recommendation authorization expired before CAS')
          // Losing optional eligibility must not discard a legitimate ordinary question.
          decisionPolicy=undefined
          next={...upgradeInstrumentDocument(current,command.action==='put-task-reference',false,command.action==='put-decision' && command.value.result!==null && typeof command.value.result==='object'),revision:increment(current.revision),events:[...current.events,{revision:increment(current.revision),recordedAt:authorizedAt,author:context.access.author,command}]}
        }else {
          if(decisionPolicy.kind==='adopted') decisionPolicy={kind:'adopted',selection:{...decisionPolicy.selection,authorizedAt}}
          const last=next.events.at(-1)!
          next={...next,events:[...next.events.slice(0,-1),{...last,recordedAt:authorizedAt,decisionPolicy}]}
        }
      }
      signal?.throwIfAborted()
      // Do not race an issued CAS against cancellation: its true result owns the receipt.
      if (await commit(() => this.storage.compareAndSwap(current.instrumentInstanceId, current.revision, next))) {
        const snapshot=this.snapshot(parseInstrumentDocument(next),context.access,{},context.controls.policy.decisionOnly)
        return this.applyResult(command,next.revision,false,this.supportSnapshot(snapshot,context.controls,policy),decisionPolicy)
      }
      signal?.throwIfAborted()
    }
    throw new ControlsError('concurrent-update', 'instrument changed repeatedly; retry against the saved revision')
  }

  async compact(principal:string,sessionId:string,input:InstrumentCompactInput,signal?:AbortSignal,progress?:CleanupWriteProgress):Promise<InstrumentCleanupResult> {
    signal?.throwIfAborted()
    const command=compactInput(input), recordedAt=revision(this.now(),'cleanup recordedAt')
    for(let attempt=0;attempt<32;attempt++) {
      signal?.throwIfAborted()
      const context=await this.context(principal,sessionId,'write',signal)
      signal?.throwIfAborted()
      this.cleanupAccess(context,sessionId)
      const loaded=await this.load(context.controls.instance,signal)
      signal?.throwIfAborted()
      const current=upgradeInstrumentDocument(loaded),hash=digest({action:'compact',...command},context.access.author)
      const prior=current.dedup.find(d=>d.operationId===command.operationId)
      if(prior) {
        if(prior.kind!=='compact' || prior.digest!==hash) throw new ControlsError('operation-conflict','cleanup operation belongs to another author or payload')
        return this.cleanupResult(current,context.access,prior.appliedRevision,true,0)
      }
      progress?.(false)
      if(current.events.some(e=>e.command.operationId===command.operationId)) throw new ControlsError('operation-conflict','cleanup operation belongs to a business command')
      if(command.expectedRevision!==current.revision) throw new ControlsError('revision-conflict','source document changed; reload before cleanup')
      const state=projectInstrumentDocument(current), appliedRevision=increment(current.revision)
      const checkpointState={...state,decisions:state.decisions.map(row=>({...row,creator:row.creator??row.history[0]!.author}))}
      const receipt:InstrumentDedup={operationId:command.operationId,author:context.access.author,digest:hash,kind:'compact',appliedRevision}
      const coverage:InstrumentCleanupCoverage={operationId:command.operationId,action:'compact',appliedRevision,author:context.access.author,recordedAt,throughRevision:current.revision,targets:[],removedVersions:0,removedRevisions:[]}
      const dedup=[...current.dedup,...current.events.map((event):InstrumentDedup=>({operationId:event.command.operationId,author:event.author,digest:digest(event.command,event.author),kind:'command',appliedRevision:event.revision,command:instrumentCommandMetadata(event)})),receipt]
      const next=parseInstrumentDocument({...current,revision:appliedRevision,checkpoint:{throughRevision:appliedRevision,state:checkpointPayload(current,checkpointState)},events:[],dedup,coverage:[...current.coverage,coverage]}) as CheckpointDocument
      signal?.throwIfAborted()
      // CAS has begun: cancellation cannot turn a durable acknowledgement into rollback.
      progress?.(true)
      const committed=await this.storage.compareAndSwap(current.instrumentInstanceId,current.revision,next)
      if(committed) return this.cleanupResult(next,context.access,appliedRevision,false,0)
      progress?.(false)
      signal?.throwIfAborted()
    }
    throw new ControlsError('concurrent-update','source changed repeatedly during compact')
  }
  async purgeHistory(principal:string,sessionId:string,input:InstrumentPurgeHistoryInput,signal?:AbortSignal,progress?:CleanupWriteProgress):Promise<InstrumentCleanupResult> {
    signal?.throwIfAborted()
    const command=purgeInput(input),recordedAt=revision(this.now(),'cleanup recordedAt')
    for(let attempt=0;attempt<32;attempt++) {
      signal?.throwIfAborted()
      const context=await this.context(principal,sessionId,'write',signal)
      signal?.throwIfAborted()
      this.cleanupAccess(context,sessionId)
      const loaded=await this.load(context.controls.instance,signal)
      signal?.throwIfAborted()
      const current=upgradeInstrumentDocument(loaded),hash=digest({action:'purge-history',...command},context.access.author)
      const prior=current.dedup.find(d=>d.operationId===command.operationId)
      if(prior) {
        if(prior.kind!=='purge-history' || prior.digest!==hash) throw new ControlsError('operation-conflict','cleanup operation belongs to another author or payload')
        const result=current.coverage.find(c=>c.operationId===command.operationId)!
        return this.cleanupResult(current,context.access,prior.appliedRevision,true,result.removedVersions)
      }
      progress?.(false)
      if(current.events.some(e=>e.command.operationId===command.operationId)) throw new ControlsError('operation-conflict','cleanup operation belongs to a business command')
      if(command.expectedRevision!==current.revision) throw new ControlsError('revision-conflict','source document changed; reload before cleanup')
      if(command.throughRevision>current.revision) invalid('source purge throughRevision exceeds saved source revision')
      const state=projectInstrumentDocument(current)
      if(command.targets.some(t=>!(t.kind==='workflow' ? state.workflows : t.kind==='ticket' ? state.tickets : t.kind==='task-reference' ? state.taskReferences : state.decisions).some(row=>targetMatches(t,t.kind,row)))) invalid('source purge target is not recorded in scoped owner')
      let removedVersions=0
      const removedRevisions:number[]=[]
      const history=<T>(kind:'workflow'|'ticket'|'task-reference'|'decision',row:WorkflowRecord|TicketRecord|TaskReferenceRecord|DecisionRecord,versions:readonly Change<T>[]):readonly Change<T>[]=>{
        if(!command.targets.some(t=>targetMatches(t,kind,row))) return versions
        return versions.filter(version=>{const keep=version.revision===row.revision || version.revision>command.throughRevision;if(!keep) {removedVersions++;removedRevisions.push(version.revision)}return keep})
      }
      const checkpointState={...state,
        workflows:state.workflows.map(row=>({...row,history:history('workflow',row,row.history)})),
        tickets:state.tickets.map(row=>({...row,history:history('ticket',row,row.history)})),
        taskReferences:state.taskReferences.map(row=>({...row,history:history('task-reference',row,row.history)})),
        decisions:state.decisions.map(row=>({...row,creator:row.creator??row.history[0]!.author,history:history('decision',row,row.history)}))}
      const appliedRevision=increment(current.revision),receipt:InstrumentDedup={operationId:command.operationId,author:context.access.author,digest:hash,kind:'purge-history',appliedRevision}
      const coverage:InstrumentCleanupCoverage={operationId:command.operationId,action:'purge-history',appliedRevision,author:context.access.author,recordedAt,throughRevision:command.throughRevision,targets:command.targets,removedVersions,removedRevisions:removedRevisions.sort((a,b)=>a-b)}
      const dedup=[...current.dedup,...current.events.map((event):InstrumentDedup=>({operationId:event.command.operationId,author:event.author,digest:digest(event.command,event.author),kind:'command',appliedRevision:event.revision,command:instrumentCommandMetadata(event)})),receipt]
      const next=parseInstrumentDocument({...current,revision:appliedRevision,checkpoint:{throughRevision:appliedRevision,state:checkpointPayload(current,checkpointState)},events:[],dedup,coverage:[...current.coverage,coverage]}) as CheckpointDocument
      signal?.throwIfAborted()
      // CAS has begun: cancellation cannot turn a durable acknowledgement into rollback.
      progress?.(true)
      const committed=await this.storage.compareAndSwap(current.instrumentInstanceId,current.revision,next)
      if(committed) return this.cleanupResult(next,context.access,appliedRevision,false,removedVersions)
      progress?.(false)
      signal?.throwIfAborted()
    }
    throw new ControlsError('concurrent-update','source changed repeatedly during history purge')
  }
  private cleanupAccess(context:{controls:SessionControlsView;access:InstrumentAccess},sessionId:string):void {
    if(context.access.scope.kind!=='coordinator' || sessionId!==context.controls.instance.ownerSessionId) throw new ControlsError('access-denied','source cleanup requires authenticated owner coordinator context')
  }
  private cleanupResult(document:CheckpointDocument,access:InstrumentAccess,appliedRevision:number,replayed:boolean,removedVersions:number):InstrumentCleanupResult {
    return freeze({appliedRevision,replayed,removedVersions,checkpointRevision:document.checkpoint.throughRevision,coverage:document.coverage,snapshot:this.snapshot(document,access,{})})
  }
  private async context(principal: string, sessionId: string, mode: 'read' | 'write', signal?:AbortSignal): Promise<{ controls: SessionControlsView; access: InstrumentAccess }> {
    signal?.throwIfAborted()
    const actor = id(principal, 'principal'), session = id(sessionId, 'sessionId')
    const controls = await this.controls.readSession(actor, session, mode === 'read' ? signal : undefined)
    signal?.throwIfAborted()
    const rawAccess=await this.authority.resolveAccess(actor, session, controls.instance, mode, mode === 'read' ? signal : undefined)
    signal?.throwIfAborted()
    const access = parseAccess(rawAccess, actor, session)
    if (mode === 'write' && this.authority.assignmentSource === 'delivery' && access.scope.kind === 'assigned')
      throw new ControlsError('access-denied', 'document assignment does not authorize legacy records')
    return { controls, access }
  }
  private async visibleDocument(instance: InstrumentInstance, access: InstrumentAccess, signal?: AbortSignal) {
    const document = await this.load(instance, signal)
    return this.authority.assignmentSource === 'delivery' && access.scope.kind === 'assigned'
      ? initialInstrumentDocument(instance) : document
  }
  private async load(instance: InstrumentInstance, signal?:AbortSignal): Promise<InstrumentDocument> {
    signal?.throwIfAborted()
    const read = () => this.storage.read(instance.instrumentInstanceId)
    // Never detach lazy open/hydrate or an unknown storage setup effect. After
    // preparation the leaf read cannot produce durable work or publish anything.
    if (signal !== undefined) {
      await this.storage.prepareRead?.()
      signal.throwIfAborted()
    }
    const raw = await (signal === undefined ? read() : waitForAbort(signal, read))
    signal?.throwIfAborted()
    const document = raw === undefined ? initialInstrumentDocument(instance) : parseInstrumentDocument(raw)
    if (document.instrumentInstanceId !== instance.instrumentInstanceId || document.ownerSessionId !== instance.ownerSessionId || document.controlWorkspaceId !== instance.controlWorkspaceId) throw new ControlsError('association-conflict', 'instrument record conflicts with trusted owner instance')
    verifyRetainedMarkerReceipts(document)
    return document
  }
  private viewerRevision(state: Pick<InstrumentState, 'viewerRevisions'>, principal: string): number {
    return Object.hasOwn(state.viewerRevisions, principal) ? state.viewerRevisions[principal]! : 0
  }
  private checkChange(state: InstrumentState, command: InstrumentCommand, access: InstrumentAccess): void {
    if (access.scope.kind === 'coordinator') return
    const denied = (): never => { throw new ControlsError('access-denied', 'change exceeds authenticated assignment') }
    if (command.workflowId !== access.scope.workflowId || command.action === 'put-workflow') denied()
    if ('localTicketId' in command) {
      if (!access.scope.ticketIds.includes(command.localTicketId)) denied()
      return
    }
    if (command.action !== 'put-decision' && command.action !== 'set-decision-view' && command.action !== 'adopt-decision-recommendation') return denied()
    const previous = state.decisions.find(row => row.workflowId === command.workflowId && row.decisionId === command.decisionId)
    if (previous && !decisionAllowed(access, command.workflowId, previous.value, creatorOf(previous))) denied()
    if (command.action === 'put-decision' && !decisionAllowed(access, command.workflowId, { ...previous?.value, ...command.value }, previous ? creatorOf(previous) : access.author.principalId)) denied()
  }
  private checkFeature(controls: SessionControlsView, state: InstrumentState, command: InstrumentCommand): void {
    let allowed = true
    if (command.action === 'put-workflow' && !state.workflows.some(row => row.workflowId === command.workflowId)) allowed = controls.policy.features.ticketProgress.status === 'configured' || controls.policy.features.pendingDecisions.status === 'configured' || command.value.axes.length === 0 && controls.policy.features.windows?.status === 'configured'
    if (command.action === 'put-task-reference' && !state.taskReferences.some(row => row.workflowId === command.workflowId && row.localTicketId === command.localTicketId)) allowed = controls.policy.features.ticketProgress.status === 'configured' || controls.policy.features.pendingDecisions.status === 'configured' || controls.policy.features.windows?.status === 'configured'
    if (command.action === 'put-ticket' && !state.tickets.some(row => row.workflowId === command.workflowId && row.localTicketId === command.localTicketId)) allowed = controls.policy.features.ticketProgress.status === 'configured'
    if (command.action === 'set-task-progress' && !state.taskReferences.some(row => row.workflowId === command.workflowId && row.localTicketId === command.localTicketId && row.value.progress)) allowed = controls.policy.features.ticketProgress.status === 'configured'
    if (command.action === 'put-decision' && !state.decisions.some(row => row.workflowId === command.workflowId && row.decisionId === command.decisionId)) allowed = controls.policy.features.pendingDecisions.status === 'configured'
    if (!allowed) throw new ControlsError('feature-disabled', 'new instrument records require the corresponding configured feature; retained records remain available')
  }
  private filter(value: unknown): InstrumentFilter {
    const raw = record(value, 'instrument filter', ['workflowId', 'afterRevision'])
    return { ...(raw.workflowId === undefined ? {} : { workflowId: id(raw.workflowId, 'filter workflowId') }),
      ...(raw.afterRevision === undefined ? {} : { afterRevision: revision(raw.afterRevision, 'afterRevision') }) }
  }

  private snapshot(document: InstrumentDocument, access: InstrumentAccess, filter: InstrumentFilter, decisionOnly = false): InstrumentSnapshot {
    const state = projectInstrumentDocument(document)
    if ((filter.afterRevision ?? 0) > document.revision) invalid('change cursor exceeds this instance revision')
    const withinWorkflow = (workflowId: string): boolean => access.scope.kind === 'coordinator' || access.scope.workflowId === workflowId
    const withinTicket = (workflowId: string, ticketId: string): boolean => withinWorkflow(workflowId) && (access.scope.kind === 'coordinator' || access.scope.ticketIds.includes(ticketId))
    const workflows = decisionOnly ? [] : state.workflows.filter(row => withinWorkflow(row.workflowId))
    const tickets = decisionOnly ? [] : state.tickets.filter(row => withinTicket(row.workflowId, row.localTicketId))
    const taskReferences = decisionOnly ? [] : state.taskReferences.filter(row => withinTicket(row.workflowId, row.localTicketId))
    const referenceKey = (workflowId: string, localTicketId: string): string => JSON.stringify([workflowId, localTicketId])
    const sourceProvenance = taskReferences.some(row => row.value.progress !== undefined)
      ? new Map(currentIndex(document).taskReferences.map(row => [referenceKey(row.workflowId, row.localTicketId), row.provenance])) : null
    const selectedReferences = taskReferences.filter(row => filter.workflowId === undefined || row.workflowId === filter.workflowId).map(row => {
      indexReferenceHistory(document, row)
      // Only author and time represent the current source report here; retained/purged evidence stays in its existing lane.
      const source = row.value.progress === undefined ? undefined : sourceProvenance?.get(referenceKey(row.workflowId, row.localTicketId))
      return source === undefined ? row : { ...row, provenance: { author: source.author, recordedAt: source.recordedAt } }
    })
    const keyOf = (workflowId: string, decisionId: string): string => JSON.stringify([workflowId, decisionId])
    const views = new Map(state.decisionViews.filter(view => view.principalId === access.author.principalId)
      .map(view => [keyOf(view.workflowId, view.decisionId), view.value]))
    // Source revisions are unique within this document. Index the merged value at
    // that exact revision, never the raw optional patch or the latest association.
    const versions = new Map<number, { readonly value: DecisionValue; readonly creator: string }>()
    if (!decisionOnly) for (const row of state.decisions) for (const change of row.history) versions.set(change.revision, { value: change.value, creator: creatorOf(row) })
    const decisions = state.decisions.filter(row => decisionAllowed(access, row.workflowId, row.value, creatorOf(row)))
      .map(row => ({ ...row, registration: registrationFor(document, access, row.workflowId, row.decisionId), updatedAt: row.history.at(-1)!.recordedAt, history: row.history.filter(change => decisionAllowed(access, row.workflowId, change.value, creatorOf(row))),
        view: views.get(keyOf(row.workflowId, row.decisionId)) ?? { read: false, hidden: false } }))
    const visibleDecisions = new Set(decisions.map(row => keyOf(row.workflowId, row.decisionId)))
    const changes = decisionOnly ? [] : document.events.filter(event => {
      if (event.revision <= (filter.afterRevision ?? 0)) return false
      const command = event.command
      if (!withinWorkflow(command.workflowId)) return false
      if ('localTicketId' in command) return withinTicket(command.workflowId, command.localTicketId)
      if (command.action === 'put-decision' || command.action==='adopt-decision-recommendation') {
        const version = versions.get(event.revision)
        return !!version && visibleDecisions.has(keyOf(command.workflowId, command.decisionId)) && decisionAllowed(access, command.workflowId, version.value, version.creator)
      }
      if (command.action === 'set-decision-view') return event.author.principalId === access.author.principalId && visibleDecisions.has(keyOf(command.workflowId, command.decisionId))
      return true
    })
    const statusCounts = workflows.flatMap(workflow => workflow.value.axes.map(axis => {
      const scoped = tickets.filter(ticket => ticket.workflowId === workflow.workflowId)
      return { workflowId: workflow.workflowId, axisKey: axis.axisKey, label: axis.label, counting: axis.counting,
        unreported: scoped.filter(ticket => selectionsFor(ticket.value, axis.axisKey).length === 0).length,
        statuses: axis.statuses.map(status => ({ statusKey: status.statusKey, label: status.label, meaning: status.meaning ?? null,
          ...(status.summaryPriority === undefined ? {} : { summaryPriority: status.summaryPriority }),
          count: scoped.filter(ticket => selectionsFor(ticket.value, axis.axisKey).includes(status.statusKey)).length })) }
    }))
    return freeze({ instance: { instrumentInstanceId: document.instrumentInstanceId, ownerSessionId: document.ownerSessionId, controlWorkspaceId: document.controlWorkspaceId },
      revision: document.revision, businessRevision: state.businessRevision, viewerRevision: this.viewerRevision(state, access.author.principalId), scope: access.scope,
      capabilities: { ...RECORD_CAPABILITIES, decisionRecommendationAdoption:this.decisionPolicy!==undefined }, focusedWorkflowId: filter.workflowId ?? null, workflows: workflows.filter(row => filter.workflowId === undefined || row.workflowId === filter.workflowId),
      tickets: tickets.filter(row => filter.workflowId === undefined || row.workflowId === filter.workflowId), taskReferences: selectedReferences, decisions, changes,
      ...(document.schemaVersion!==1 && document.checkpoint.throughRevision>0 ? {historyCoverage:{checkpointRevision:document.checkpoint.throughRevision,purged:document.coverage.some(c=>c.removedVersions>0)}} : {}),
      summary: { countingScope: access.scope.kind === 'coordinator' ? 'instance' : 'assignment', totalTickets: tickets.length, totalTaskReferences: taskReferences.length, statusCounts,
        pendingDecisionCount: decisions.filter(row => row.value.pending).length,
        pendingUserDecisionCount: decisions.filter(row => row.value.pending && row.value.addressee?.kind === 'user').length,
        pendingForPrincipalCount: decisions.filter(row => row.value.pending && row.value.addressee?.principalId === access.author.principalId).length,
        awaitingImplementationCount: decisions.filter(row => row.value.awaitingImplementation).length } })
  }
}
