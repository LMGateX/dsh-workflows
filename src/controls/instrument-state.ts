import type { InstrumentInstance } from './state.js'
import type { DecisionResultValue } from './decision-result.js'
import { parseDecisionResult } from './decision-result.js'
import type { DecisionPolicyBinding, DecisionPolicySelection, DecisionPolicyEventEffect } from './recommendation-contract.js'
import { parseDecisionPolicyBinding, parseDecisionPolicySelection, parseDecisionPolicyEventEffect } from './recommendation-contract.js'
import { array, boolean, boundedArray, ControlsError, freeze, id, invalid, record, revision } from './validation.js'
import { immutableDocumentParser } from './versioned-storage.js'

export interface InstrumentAuthor { readonly kind: 'agent' | 'user'; readonly principalId: string; readonly sessionId: string | null }
export interface StatusDefinition { readonly statusKey: string; readonly label: string; readonly meaning?: string | null; readonly summaryPriority?: number; readonly terminal?: boolean }
export interface StatusAxis { readonly axisKey: string; readonly label: string; readonly counting: 'exclusive' | 'overlapping'; readonly statuses: readonly StatusDefinition[] }
export interface WorkflowValue { readonly title: string; readonly axes: readonly StatusAxis[] }
export interface TicketValue {
  readonly title: string
  readonly externalRef?: string | null
  readonly statuses: Readonly<Record<string, readonly string[]>>
  readonly summary?: string | null
  readonly disposition?: string | null
  /** Ticket-level supervision override: off disables program suspicion, not periodic audit. */
  readonly suspicionMode?: 'auto' | 'off'
}
/** Authored identity and navigation only; never a source authorization or status receipt. */
export type TaskReferenceSource = { readonly kind: 'external'; readonly instance: string; readonly project: string; readonly taskId: string }
  | { readonly kind: 'repository'; readonly repositoryAnchor: string; readonly relativePath: string; readonly anchor?: string }
  | { readonly kind: 'unverified' }
export type TaskProgressStatus = 'not-started' | 'in-progress' | 'blocked' | 'delivered'
export type TaskProgressValue = { readonly status: Exclude<TaskProgressStatus, 'blocked'>; readonly blocker?: never }
  | { readonly status: 'blocked'; readonly blocker: { readonly reason: string; readonly owner: string; readonly resumeWhen: string } }
export type TaskProgress = TaskProgressValue & { readonly author: InstrumentAuthor; readonly recordedAt: number }
interface TaskReferenceInput { readonly source: TaskReferenceSource; readonly locator: string; readonly label?: string }
export interface TaskReferenceValue extends TaskReferenceInput {
  /** Local authored overlay, not the current state of the source. */
  readonly progress?: TaskProgress
}
export interface DecisionValue {
  readonly question: string
  readonly status: string
  readonly pending?: boolean
  readonly awaitingImplementation?: boolean
  readonly ticketIds?: readonly string[]
  readonly context?: string | null
  readonly options?: readonly { readonly key: string; readonly label: string }[]
  readonly recommendation?: string | null
  readonly impact?: string | null
  readonly addressee?: { readonly kind: 'user' | 'agent' | 'unspecified'; readonly principalId?: string | null; readonly label?: string | null }
  readonly result?: DecisionResultValue
}
export interface DecisionViewValue { readonly read: boolean; readonly hidden: boolean }
interface CommandBase { readonly operationId: string; readonly expectedRevision: number; readonly workflowId: string; readonly references?: readonly string[] }
export type InstrumentCommand = CommandBase & (
  | { readonly action: 'put-workflow'; readonly value: WorkflowValue }
  | { readonly action: 'put-ticket'; readonly localTicketId: string; readonly value: TicketValue }
  | { readonly action: 'put-task-reference'; readonly localTicketId: string; readonly value: TaskReferenceInput }
  | { readonly action: 'set-task-progress'; readonly localTicketId: string; readonly value: TaskProgressValue }
  | { readonly action: 'put-decision'; readonly decisionId: string; readonly value: DecisionValue }
  | { readonly action:'adopt-decision-recommendation';readonly decisionId:string;readonly value:{readonly optionKey:string;readonly decisionRevision:number;readonly policyEpochId:string;readonly policyRevision:number} }
  | { readonly action: 'set-decision-view'; readonly decisionId: string; readonly value: DecisionViewValue }
)
export interface InstrumentEvent { readonly revision: number; readonly recordedAt: number; readonly author: InstrumentAuthor; readonly command: InstrumentCommand; readonly decisionPolicy?: DecisionPolicyEventEffect }
export interface InstrumentDocumentV1 extends InstrumentInstance { readonly schemaVersion: 1; readonly revision: number; readonly events: readonly InstrumentEvent[] }
export interface InstrumentDocumentV2 extends InstrumentInstance {
  readonly schemaVersion: 2; readonly revision: number; readonly events: readonly InstrumentEvent[]
  readonly checkpoint: { readonly throughRevision: number; readonly state: Omit<InstrumentState, 'taskReferences'> }
  readonly dedup: readonly InstrumentDedup[]; readonly coverage: readonly InstrumentCleanupCoverage[]
}
export interface InstrumentDocumentV3 extends Omit<InstrumentDocumentV2, 'schemaVersion' | 'checkpoint'> {
  readonly schemaVersion: 3
  readonly checkpoint: { readonly throughRevision: number; readonly state: InstrumentState }
}
export interface InstrumentDocumentV4 extends Omit<InstrumentDocumentV3, 'schemaVersion'> { readonly schemaVersion:4 }
export interface InstrumentDocumentV5 extends Omit<InstrumentDocumentV4, 'schemaVersion'> { readonly schemaVersion:5 }
export interface InstrumentDocumentV6 extends Omit<InstrumentDocumentV5, 'schemaVersion'> { readonly schemaVersion:6 }
export type InstrumentDocument = InstrumentDocumentV1 | InstrumentDocumentV2 | InstrumentDocumentV3 | InstrumentDocumentV4 | InstrumentDocumentV5 | InstrumentDocumentV6
export interface InstrumentDedup {
  readonly operationId:string; readonly author:InstrumentAuthor; readonly digest:string
  readonly appliedRevision:number; readonly kind:'command'|'compact'|'purge-history'
  readonly command?: InstrumentCommandMetadata
}
export interface InstrumentCommandMetadata {
  readonly action:InstrumentCommand['action'];readonly target:InstrumentHistoryTarget
  readonly expectedRevision:number;readonly recordedAt:number;readonly decisionPolicy?:DecisionPolicyEventEffect
}
export function instrumentCommandMetadata(event:InstrumentEvent):InstrumentCommandMetadata {
  const c=event.command,workflowId=c.workflowId
  const target:InstrumentHistoryTarget=c.action==='put-workflow' ? {kind:'workflow',workflowId} : 'localTicketId' in c ? {kind:c.action==='put-ticket'?'ticket':'task-reference',workflowId,localTicketId:c.localTicketId} : {kind:'decision',workflowId,decisionId:c.decisionId}
  return {action:c.action,target,expectedRevision:c.expectedRevision,recordedAt:event.recordedAt,...(event.decisionPolicy ? {decisionPolicy:event.decisionPolicy} : {})}
}
export type InstrumentHistoryTarget = {readonly kind:'workflow';readonly workflowId:string}
  | {readonly kind:'ticket';readonly workflowId:string;readonly localTicketId:string}
  | {readonly kind:'task-reference';readonly workflowId:string;readonly localTicketId:string}
  | {readonly kind:'decision';readonly workflowId:string;readonly decisionId:string}
export interface InstrumentCleanupCoverage {
  readonly operationId:string; readonly action:'compact'|'purge-history'; readonly appliedRevision:number
  readonly author:InstrumentAuthor; readonly recordedAt:number; readonly throughRevision:number
  readonly targets:readonly InstrumentHistoryTarget[]; readonly removedVersions:number; readonly removedRevisions:readonly number[]
}
export interface InstrumentCompactInput {readonly operationId:string;readonly expectedRevision:number}
export interface InstrumentPurgeHistoryInput extends InstrumentCompactInput {readonly throughRevision:number;readonly targets:readonly InstrumentHistoryTarget[]}
const EMPTY_INSTRUMENT_STATE: InstrumentState = freeze({businessRevision:0,viewerRevisions:{},workflows:[],tickets:[],taskReferences:[],decisions:[],decisionViews:[]})
export function upgradeInstrumentDocument(document: InstrumentDocument, references = false, policy = false, structuredResults = false, taskProgress = false): Exclude<InstrumentDocument, InstrumentDocumentV1> {
  if (document.schemaVersion === 6) return document
  if (taskProgress) {
    const upgraded = upgradeInstrumentDocument(document, true, true, true)
    return freeze({ ...upgraded, schemaVersion: 6, checkpoint: { ...upgraded.checkpoint, state: { ...upgraded.checkpoint.state, taskReferences: 'taskReferences' in upgraded.checkpoint.state ? upgraded.checkpoint.state.taskReferences : [] } } })
  }
  if (document.schemaVersion === 5) return document
  if (structuredResults) { const upgraded=upgradeInstrumentDocument(document,true,true); return freeze({...upgraded,schemaVersion:5,checkpoint:{...upgraded.checkpoint,state:{...upgraded.checkpoint.state,taskReferences:'taskReferences' in upgraded.checkpoint.state ? upgraded.checkpoint.state.taskReferences : []}}}) }
  if (document.schemaVersion === 4) return document
  if (policy) { const upgraded=upgradeInstrumentDocument(document,true); return freeze({...upgraded,schemaVersion:4,checkpoint:{...upgraded.checkpoint,state:{...upgraded.checkpoint.state,taskReferences:'taskReferences' in upgraded.checkpoint.state ? upgraded.checkpoint.state.taskReferences : []}}}) }
  if (document.schemaVersion === 3) return document
  const { taskReferences: _references, ...legacyEmpty } = EMPTY_INSTRUMENT_STATE
  const current: InstrumentDocumentV2 = document.schemaVersion === 2 ? document : freeze({...document,schemaVersion:2,checkpoint:{throughRevision:0,state:legacyEmpty},dedup:[],coverage:[]})
  return references ? freeze({...current,schemaVersion:3,checkpoint:{...current.checkpoint,state:{...current.checkpoint.state,taskReferences:[]}}}) : current
}
export interface Change<T> { readonly revision: number; readonly recordedAt: number; readonly author: InstrumentAuthor; readonly references: readonly string[]; readonly value: T; readonly policySelection?:DecisionPolicySelection }
export interface WorkflowRecord { readonly workflowId: string; readonly revision: number; readonly value: WorkflowValue; readonly history: readonly Change<WorkflowValue>[] }
export interface TicketRecord { readonly workflowId: string; readonly localTicketId: string; readonly revision: number; readonly value: TicketValue; readonly history: readonly Change<TicketValue>[] }
export interface TaskReferenceRecord { readonly workflowId: string; readonly localTicketId: string; readonly revision: number; readonly value: TaskReferenceValue; readonly history: readonly Change<TaskReferenceValue>[] }
export interface DecisionRecord { readonly workflowId: string; readonly decisionId: string; readonly revision: number; readonly value: DecisionValue; readonly history: readonly Change<DecisionValue>[]; readonly creator?: InstrumentAuthor; readonly policyBinding?:DecisionPolicyBinding; readonly policySelection?:DecisionPolicySelection }
export interface DecisionViewRecord { readonly workflowId: string; readonly decisionId: string; readonly principalId: string; readonly revision: number; readonly value: DecisionViewValue }
export interface InstrumentState { readonly businessRevision: number; readonly viewerRevisions: Readonly<Record<string, number>>; readonly workflows: readonly WorkflowRecord[]; readonly tickets: readonly TicketRecord[]; readonly taskReferences: readonly TaskReferenceRecord[]; readonly decisions: readonly DecisionRecord[]; readonly decisionViews: readonly DecisionViewRecord[] }

function text(value: unknown, where: string, maxLength = 65536): string {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > maxLength || value.includes('\0')) invalid(where + ' must be non-empty text, at most ' + maxLength + ' characters')
  return value
}
function nullableText(value: unknown, where: string): string | null { return value === undefined || value === null ? null : text(value, where) }
function ids(value: unknown, where: string): readonly string[] {
  const result = boundedArray(value, where, 256).map(entry => id(entry, where))
  if (new Set(result).size !== result.length) invalid(where + ' contains duplicates')
  return result
}

export function parseAuthor(value: unknown): InstrumentAuthor {
  const raw = record(value, 'author', ['kind', 'principalId', 'sessionId'])
  if (raw.kind !== 'agent' && raw.kind !== 'user') invalid('author kind must be an actual agent or user')
  const session = raw.sessionId === null ? null : id(raw.sessionId, 'author sessionId')
  if ((raw.kind === 'agent') !== (session !== null)) invalid('agent author requires a session; direct user author has no agent session')
  return freeze({ kind: raw.kind, principalId: id(raw.principalId, 'author principalId'), sessionId: session })
}

/** Attaches the expected value shape to a rejected authoring payload: the caller cannot
 * derive nested keys and enum literals from a generic validator message. */
function shape<T>(label: string, expected: string, parse: () => T): T {
  try { return parse() } catch (error) {
    if (error instanceof ControlsError && error.code === 'invalid-input') invalid(error.message + '; ' + label + ' shape: ' + expected)
    throw error
  }
}
const WORKFLOW_VALUE_SHAPE = '{title, axes:[{axisKey, label, counting:"exclusive"|"overlapping", statuses:[{statusKey, label, meaning?, summaryPriority?, terminal?}]}]}'
const TICKET_VALUE_SHAPE = '{title, statuses:{<axisKey>:[<statusKey>, ...]}, externalRef?, summary?, disposition?, suspicionMode?}'
const DECISION_VALUE_SHAPE = '{question, status, pending?, awaitingImplementation?, ticketIds?, context?, options?:[{key, label}], recommendation?, impact?, addressee?:{kind:"user"|"agent"|"unspecified", principalId?, label?}, result?}'

function workflowValue(value: unknown): WorkflowValue {
  const raw = record(value, 'workflow', ['title', 'axes'])
  const axes = boundedArray(raw.axes, 'axes', 64).map(value => {
    const axis = record(value, 'axis', ['axisKey', 'label', 'counting', 'statuses'])
    if (axis.counting !== 'exclusive' && axis.counting !== 'overlapping') invalid('axis.counting must be "exclusive" or "overlapping"')
    const statuses = boundedArray(axis.statuses, 'statuses', 64).map(value => {
      const status = record(value, 'status', ['statusKey', 'label', 'meaning', 'summaryPriority', 'terminal'])
      if (status.terminal !== undefined && typeof status.terminal !== 'boolean') invalid('status.terminal must be boolean')
      return { statusKey: id(status.statusKey, 'statusKey'), label: text(status.label, 'status label'),
        meaning: nullableText(status.meaning, 'status meaning'), ...(status.summaryPriority === undefined ? {} : { summaryPriority: revision(status.summaryPriority, 'summaryPriority') }),
        ...(status.terminal === undefined ? {} : { terminal: status.terminal }) }
    })
    if (new Set(statuses.map(row => row.statusKey)).size !== statuses.length) invalid('duplicate statusKey within an axis')
    return { axisKey: id(axis.axisKey, 'axisKey'), label: text(axis.label, 'axis label'), counting: axis.counting, statuses } as StatusAxis
  })
  if (new Set(axes.map(row => row.axisKey)).size !== axes.length) invalid('duplicate axisKey')
  return { title: text(raw.title, 'workflow title'), axes }
}
function ticketValue(value: unknown): TicketValue {
  const raw = record(value, 'ticket', ['title', 'externalRef', 'statuses', 'summary', 'disposition', 'suspicionMode'])
  const selections = record(raw.statuses, 'ticket statuses')
  return { title: text(raw.title, 'ticket title'),
    statuses: Object.fromEntries(Object.entries(selections).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, value]) => [id(key, 'axisKey'), ids(value, 'status selections')])),
    ...(Object.hasOwn(raw, 'externalRef') ? { externalRef: nullableText(raw.externalRef, 'externalRef') } : {}),
    ...(Object.hasOwn(raw, 'summary') ? { summary: nullableText(raw.summary, 'ticket summary') } : {}),
    ...(Object.hasOwn(raw, 'disposition') ? { disposition: nullableText(raw.disposition, 'ticket disposition') } : {}),
    ...(Object.hasOwn(raw, 'suspicionMode') ? (raw.suspicionMode === 'auto' || raw.suspicionMode === 'off' ? { suspicionMode: raw.suspicionMode } : invalid('ticket suspicionMode must be auto or off')) : {}) }
}
function taskProgressValue(value: unknown, persisted: true): TaskProgress
function taskProgressValue(value: unknown, persisted?: false): TaskProgressValue
function taskProgressValue(value: unknown, persisted = false): TaskProgressValue | TaskProgress {
  const raw = record(value, 'task progress', ['status', 'blocker', ...(persisted ? ['author', 'recordedAt'] : [])])
  const status = raw.status
  if (status !== 'not-started' && status !== 'in-progress' && status !== 'blocked' && status !== 'delivered') invalid('unknown task progress status')
  let report: TaskProgressValue
  if (status === 'blocked') {
    const input = record(raw.blocker, 'task blocker', ['reason', 'owner', 'resumeWhen'])
    report = { status, blocker: { reason: text(input.reason, 'blocker reason', 256), owner: text(input.owner, 'blocker owner', 256), resumeWhen: text(input.resumeWhen, 'blocker resumeWhen', 256) } }
  } else {
    if (Object.hasOwn(raw, 'blocker')) invalid('blocker is only accepted for blocked progress')
    report = { status }
  }
  return persisted ? { ...report, author: parseAuthor(raw.author), recordedAt: revision(raw.recordedAt, 'progress recordedAt') } : report
}
function taskReferenceValue(value: unknown, progress = false): TaskReferenceValue {
  const raw = record(value, 'task reference', ['source', 'locator', 'label', ...(progress ? ['progress'] : [])])
  const input = record(raw.source, 'task reference source')
  let source: TaskReferenceSource
  if (input.kind === 'external') {
    record(input, 'external source', ['kind', 'instance', 'project', 'taskId'])
    source = { kind: 'external', instance: id(input.instance, 'source instance'), project: id(input.project, 'source project'), taskId: id(input.taskId, 'source taskId') }
  } else if (input.kind === 'repository') {
    record(input, 'repository source', ['kind', 'repositoryAnchor', 'relativePath', 'anchor'])
    const relativePath = text(input.relativePath, 'source relativePath')
    if (/^(?:[\\/]|[a-z]:)/iu.test(relativePath) || relativePath.split(/[\\/]/u).some(part => part === '..')) invalid('source relativePath must stay within its repository')
    source = { kind: 'repository', repositoryAnchor: id(input.repositoryAnchor, 'repositoryAnchor'), relativePath,
      ...(Object.hasOwn(input, 'anchor') ? { anchor: text(input.anchor, 'source anchor') } : {}) }
  } else if (input.kind === 'unverified') {
    record(input, 'unverified source', ['kind']); source = { kind: 'unverified' }
  } else return invalid('task reference source kind must be external, repository or unverified')
  return { source, locator: text(raw.locator, 'task reference locator'), ...(Object.hasOwn(raw, 'label') ? { label: text(raw.label, 'task reference label') } : {}),
    ...(Object.hasOwn(raw, 'progress') ? { progress: taskProgressValue(raw.progress, true) } : {}) }
}
function decisionValue(value: unknown, structuredResults = true): DecisionValue {
  const raw = record(value, 'decision', ['question', 'status', 'pending', 'awaitingImplementation', 'ticketIds', 'context', 'options', 'recommendation', 'impact', 'addressee', 'result'])
  const optional: Record<string, unknown> = {}
  for (const key of ['pending', 'awaitingImplementation']) if (Object.hasOwn(raw, key)) optional[key] = boolean(raw[key], key)
  for (const key of ['context', 'recommendation', 'impact']) if (Object.hasOwn(raw, key)) optional[key] = nullableText(raw[key], key)
  if (Object.hasOwn(raw, 'result')) optional.result = structuredResults && raw.result !== null && typeof raw.result === 'object' ? parseDecisionResult(raw.result) : nullableText(raw.result, 'result')
  if (Object.hasOwn(raw, 'ticketIds')) optional.ticketIds = ids(raw.ticketIds, 'decision ticketIds')
  if (Object.hasOwn(raw, 'options')) {
    const options = boundedArray(raw.options, 'decision options', 64).map(value => {
      const option = record(value, 'decision option', ['key', 'label'])
      return { key: id(option.key, 'option key'), label: text(option.label, 'option label') }
    })
    if (new Set(options.map(row => row.key)).size !== options.length) invalid('duplicate decision option')
    optional.options = options
  }
  if (Object.hasOwn(raw, 'addressee')) {
    const target = record(raw.addressee, 'addressee', ['kind', 'principalId', 'label'])
    if (target.kind !== 'user' && target.kind !== 'agent' && target.kind !== 'unspecified') invalid('unknown addressee kind')
    optional.addressee = { kind: target.kind, principalId: target.principalId === undefined || target.principalId === null ? null : id(target.principalId, 'addressee principalId'), label: nullableText(target.label, 'addressee label') }
  }
  return { question: text(raw.question, 'decision question'), status: text(raw.status, 'decision status'), ...optional }
}

/** Thin business declarations. No author/instance/config/lease fields accepted. */
export function parseInstrumentCommand(value: unknown): InstrumentCommand {
  const raw = record(value, 'instrument command')
  const baseKeys = ['operationId', 'expectedRevision', 'action', 'workflowId', 'references', 'value']
  const base = { operationId: id(raw.operationId, 'operationId'), expectedRevision: revision(raw.expectedRevision, 'expected instrument revision'),
    workflowId: id(raw.workflowId, 'workflowId'), references: boundedArray(raw.references ?? [], 'references', 256).map(value => text(value, 'declared reference')) }
  switch (raw.action) {
    case 'put-workflow': record(raw, 'command', baseKeys); return freeze({ ...base, action: raw.action, value: shape('workflow value', WORKFLOW_VALUE_SHAPE, () => workflowValue(raw.value)) })
    case 'put-ticket': record(raw, 'command', [...baseKeys, 'localTicketId']); return freeze({ ...base, action: raw.action, localTicketId: id(raw.localTicketId, 'localTicketId'), value: shape('ticket value', TICKET_VALUE_SHAPE, () => ticketValue(raw.value)) })
    case 'put-task-reference': record(raw, 'command', [...baseKeys, 'localTicketId']); return freeze({ ...base, action: raw.action, localTicketId: id(raw.localTicketId, 'localTicketId'), value: shape('task reference value', '{source, locator, label?}', () => taskReferenceValue(raw.value)) })
    case 'set-task-progress': record(raw, 'command', [...baseKeys, 'localTicketId']); return freeze({ ...base, action: raw.action, localTicketId: id(raw.localTicketId, 'localTicketId'), value: shape('task progress value', '{status:"not-started"|"in-progress"|"blocked"|"delivered", blocker?:{reason, owner, resumeWhen}}', () => taskProgressValue(raw.value)) })
    case 'put-decision': record(raw, 'command', [...baseKeys, 'decisionId']); return freeze({ ...base, action: raw.action, decisionId: id(raw.decisionId, 'decisionId'), value: shape('decision value', DECISION_VALUE_SHAPE, () => decisionValue(raw.value)) })
    case 'adopt-decision-recommendation': {
      record(raw,'command',[...baseKeys,'decisionId'])
      const v=record(raw.value,'adoption value',['optionKey','decisionRevision','policyEpochId','policyRevision'])
      const decisionRevision=revision(v.decisionRevision,'decisionRevision'),policyRevision=revision(v.policyRevision,'policyRevision')
      if(decisionRevision<1||policyRevision<1) invalid('adoption source revisions must be positive')
      return freeze({...base,action:raw.action,decisionId:id(raw.decisionId,'decisionId'),value:{optionKey:id(v.optionKey,'optionKey'),decisionRevision,policyEpochId:id(v.policyEpochId,'policyEpochId'),policyRevision}})
    }
    case 'set-decision-view': {
      record(raw, 'command', [...baseKeys, 'decisionId'])
      const view = shape('decision view value', '{read, hidden}', () => record(raw.value, 'decision view', ['read', 'hidden']))
      return freeze({ ...base, action: raw.action, decisionId: id(raw.decisionId, 'decisionId'), value: { read: boolean(view.read, 'read'), hidden: boolean(view.hidden, 'hidden') } })
    }
    default: return invalid('unknown instrument action; accepted actions: put-workflow, put-ticket, put-task-reference, set-task-progress, put-decision, adopt-decision-recommendation, set-decision-view')
  }
}

function validateTicket(value: TicketValue, workflow: WorkflowValue): void {
  for (const [key, selections] of Object.entries(value.statuses)) {
    const axis = workflow.axes.find(row => row.axisKey === key)
    if (!axis) invalid('ticket refers to undeclared axis ' + key)
    if (axis.counting === 'exclusive' && selections.length > 1) invalid('exclusive axis cannot count multiple selections')
    for (const selection of selections) if (!axis.statuses.some(row => row.statusKey === selection)) invalid('ticket refers to undeclared status ' + selection)
  }
}

/** Replaying task-defined records also checks reference integrity; no semantic judge. */
export function parseInstrumentHistoryTarget(value: unknown): InstrumentHistoryTarget {
  const r=record(value,'history target')
  const workflowId=id(r.workflowId,'workflowId')
  if(r.kind==='workflow') {record(value,'workflow target',['kind','workflowId']);return {kind:'workflow',workflowId}}
  if(r.kind==='ticket' || r.kind==='task-reference') {record(value,'ticket/reference target',['kind','workflowId','localTicketId']);return {kind:r.kind,workflowId,localTicketId:id(r.localTicketId,'localTicketId')}}
  if(r.kind==='decision') {record(value,'decision target',['kind','workflowId','decisionId']);return {kind:'decision',workflowId,decisionId:id(r.decisionId,'decisionId')}}
  return invalid('unknown instrument history target kind; accepted kinds: workflow, ticket, task-reference, decision')
}
function checkpointState(value: unknown, cut: number, references: boolean, policy: boolean, structuredResults: boolean, taskProgress: boolean): InstrumentState {
  const s=record(value,'checkpoint state',['businessRevision','viewerRevisions','workflows','tickets','decisions','decisionViews',...(references ? ['taskReferences'] : [])])
  const viewers=record(s.viewerRevisions,'viewer revisions')
  const viewerRevisions=Object.fromEntries(Object.entries(viewers).map(([key,value])=>[id(key,'viewer'),revision(value,'viewer revision')]))
  const parseRows=<T>(input:unknown,kind:'workflow'|'ticket'|'task-reference'|'decision',parse:(value:unknown)=>T) => array(input,kind+' checkpoint rows').map(value=>{
    const key=kind==='workflow' ? undefined : kind==='ticket' || kind==='task-reference' ? 'localTicketId' : 'decisionId'
    const r=record(value,'checkpoint record',['workflowId',...(key ? [key] : []),'revision','value','history',...(kind==='decision' ? ['creator',...(policy?['policyBinding','policySelection']:[])] : [])])
    const history=array(r.history,'retained history').map(value=>{
      const h=record(value,'history version',['revision','recordedAt','author','references','value',...(kind==='decision'&&policy?['policySelection']:[])])
      return {revision:revision(h.revision,'history revision'),recordedAt:revision(h.recordedAt,'recordedAt'),author:parseAuthor(h.author),references:array(h.references,'references').map(value=>text(value,'reference')),value:parse(h.value),...(h.policySelection===undefined?{}:{policySelection:parseDecisionPolicySelection(h.policySelection)})}
    })
    const current=parse(r.value), rowRevision=revision(r.revision,'row revision'),last=history.at(-1)
    if(!last || rowRevision!==last.revision || rowRevision>cut || history.some((h,i)=>h.revision<1 || h.revision>cut || i>0 && h.revision<=history[i-1]!.revision) || JSON.stringify(current)!==JSON.stringify(last.value)) invalid('checkpoint current value differs from latest retained version')
    return {workflowId:id(r.workflowId,'workflowId'),...(key ? {[key]:id(r[key],key)} : {}),revision:rowRevision,value:current,history,...(kind==='decision' ? {creator:parseAuthor(r.creator),...(r.policyBinding===undefined?{}:{policyBinding:parseDecisionPolicyBinding(r.policyBinding)}),...(r.policySelection===undefined?{}:{policySelection:parseDecisionPolicySelection(r.policySelection)})} : {})}
  })
  const workflows=parseRows(s.workflows,'workflow',workflowValue) as unknown as readonly WorkflowRecord[]
  const tickets=parseRows(s.tickets,'ticket',ticketValue) as unknown as readonly TicketRecord[]
  const taskReferences=references ? parseRows(s.taskReferences,'task-reference',value=>taskReferenceValue(value,taskProgress)) as unknown as readonly TaskReferenceRecord[] : []
  const decisions=parseRows(s.decisions,'decision',value=>decisionValue(value,structuredResults)) as unknown as readonly DecisionRecord[]
  const decisionViews=array(s.decisionViews,'decision views').map(value=>{
    const v=record(value,'decision view',['workflowId','decisionId','principalId','revision','value']),payload=record(v.value,'view value',['read','hidden'])
    return {workflowId:id(v.workflowId,'workflowId'),decisionId:id(v.decisionId,'decisionId'),principalId:id(v.principalId,'principalId'),revision:revision(v.revision,'view revision'),value:{read:boolean(payload.read,'read'),hidden:boolean(payload.hidden,'hidden')}}
  })
  for(const rows of [workflows,tickets,taskReferences,decisions,decisionViews]) {
    const identities=rows.map(row=>JSON.stringify([row.workflowId,'localTicketId' in row ? row.localTicketId : 'decisionId' in row ? row.decisionId : null,'principalId' in row ? row.principalId : null]))
    if(new Set(identities).size!==identities.length) invalid('duplicate checkpoint record identity')
  }
  const workflowIndex=new Map(workflows.map(row=>[row.workflowId,row]))
  const ticketIndex=new Set(tickets.map(row=>entityKey(row.workflowId,row.localTicketId)))
  const referenceIndex=new Set(taskReferences.map(row=>entityKey(row.workflowId,row.localTicketId)))
  const decisionIndex=new Set(decisions.map(row=>entityKey(row.workflowId,row.decisionId)))
  for(const row of tickets) {const workflow=workflowIndex.get(row.workflowId);if(!workflow) invalid('checkpoint ticket has no workflow');validateTicket(row.value,workflow.value)}
  const declaredSources=new Set<string>()
  for(const row of taskReferences) {
    if(!workflowIndex.has(row.workflowId) || ticketIndex.has(entityKey(row.workflowId,row.localTicketId))) invalid('checkpoint task reference has no workflow or collides with legacy ticket')
    const identity=JSON.stringify(row.value.source)
    if(row.history.some(change=>JSON.stringify(change.value.source)!==identity)) invalid('checkpoint task reference changed source identity')
    if(row.value.source.kind!=='unverified') {
      const key=JSON.stringify([row.workflowId,row.value.source])
      if(declaredSources.has(key)) invalid('duplicate declared task reference source')
      declaredSources.add(key)
    }
  }
  for(const row of decisions) if(!workflowIndex.has(row.workflowId) || (row.value.ticketIds??[]).some(id=>!ticketIndex.has(entityKey(row.workflowId,id)) && !referenceIndex.has(entityKey(row.workflowId,id)))) invalid('checkpoint decision references unknown records')
  for(const view of decisionViews) if(view.revision<1 || view.revision>cut || !decisionIndex.has(entityKey(view.workflowId,view.decisionId))) invalid('checkpoint decision view references unknown records')
  const businessRevision=revision(s.businessRevision,'business revision')
  if(businessRevision+Object.values(viewerRevisions).reduce((sum,n)=>sum+n,0)>cut) invalid('checkpoint business/viewer revision exceeds source cut')
  return freeze({businessRevision,viewerRevisions,workflows,tickets,taskReferences,decisions,decisionViews})
}
function parseCommandMetadata(value:unknown,policy:boolean,taskProgress:boolean):InstrumentCommandMetadata {
  const m=record(value,'technical command metadata',['action','target','expectedRevision','recordedAt',...(policy?['decisionPolicy']:[])])
  if(m.action!=='put-workflow' && m.action!=='put-ticket' && m.action!=='put-task-reference' && m.action!=='put-decision' && m.action!=='set-decision-view' && !(policy&&m.action==='adopt-decision-recommendation') && !(taskProgress&&m.action==='set-task-progress')) invalid('unknown technical command action')
  const target=parseInstrumentHistoryTarget(m.target),kind=m.action==='put-workflow'?'workflow':m.action==='put-ticket'?'ticket':m.action==='put-task-reference'||m.action==='set-task-progress'?'task-reference':'decision'
  if(target.kind!==kind) invalid('technical command action and target differ')
  const decisionPolicy=m.decisionPolicy===undefined?undefined:parseDecisionPolicyEventEffect(m.decisionPolicy)
  if(decisionPolicy && (decisionPolicy.kind==='bound' ? m.action!=='put-decision' : m.action!=='adopt-decision-recommendation') || m.action==='adopt-decision-recommendation'&&decisionPolicy?.kind!=='adopted') invalid('technical command/effect action mismatch')
  return {action:m.action as InstrumentCommand['action'],target,expectedRevision:revision(m.expectedRevision,'expectedRevision'),recordedAt:revision(m.recordedAt,'recordedAt'),...(decisionPolicy?{decisionPolicy}:{})}
}
function dedupRows(value: unknown, cut:number, policy:boolean, taskProgress:boolean): readonly InstrumentDedup[] {
  const rows=array(value,'instrument dedup').map(value=>{
    const d=record(value,'dedup receipt',['operationId','author','digest','appliedRevision','kind','command'])
    if(typeof d.digest!=='string' || !/^[a-f0-9]{64}$/u.test(d.digest)) invalid('invalid SHA256 command digest')
    if(d.kind!=='command' && d.kind!=='compact' && d.kind!=='purge-history') invalid('invalid dedup receipt kind')
    if(d.kind!=='command' && d.command!==undefined) invalid('cleanup receipt must not carry command metadata')
    return {operationId:id(d.operationId,'operationId'),author:parseAuthor(d.author),digest:d.digest,appliedRevision:revision(d.appliedRevision,'appliedRevision'),kind:d.kind,...(d.kind==='command'?{command:parseCommandMetadata(d.command,policy,taskProgress)}:{})} as InstrumentDedup
  })
  if(rows.length!==cut || rows.some((d,i)=>d.appliedRevision!==i+1) || new Set(rows.map(d=>d.operationId)).size!==rows.length) invalid('checkpoint dedup receipt revision gap or duplicate')
  return rows
}
function cleanupCoverage(value:unknown,dedup:readonly InstrumentDedup[]):readonly InstrumentCleanupCoverage[] {
  const rows=array(value,'cleanup coverage').map(value=>{
    const c=record(value,'cleanup coverage record',['operationId','action','appliedRevision','author','recordedAt','throughRevision','targets','removedVersions','removedRevisions'])
    if(c.action!=='compact' && c.action!=='purge-history') invalid('unknown cleanup action')
    const targets=array(c.targets,'cleanup targets').map(parseInstrumentHistoryTarget)
    const result={operationId:id(c.operationId,'operationId'),action:c.action,appliedRevision:revision(c.appliedRevision,'appliedRevision'),author:parseAuthor(c.author),recordedAt:revision(c.recordedAt,'recordedAt'),throughRevision:revision(c.throughRevision,'throughRevision'),targets,removedVersions:revision(c.removedVersions,'removedVersions'),removedRevisions:array(c.removedRevisions,'removed revisions').map(value=>revision(value,'removed revision'))} as InstrumentCleanupCoverage
    if(result.removedVersions!==result.removedRevisions.length || result.removedRevisions.some((r,i)=>r<1 || r>result.throughRevision || i>0 && r<=result.removedRevisions[i-1]!) || new Set(targets.map(t=>JSON.stringify(t))).size!==targets.length || targets.length>100) invalid('cleanup coverage removal count/index mismatch')
    const receipt=dedup.find(d=>d.operationId===result.operationId)
    if(!receipt || receipt.kind!==result.action || receipt.appliedRevision!==result.appliedRevision || JSON.stringify(receipt.author)!==JSON.stringify(result.author) || result.throughRevision>=result.appliedRevision || (result.action==='compact' && (targets.length>0 || result.removedVersions!==0 || result.throughRevision!==result.appliedRevision-1)) || (result.action==='purge-history' && targets.length===0)) invalid('cleanup coverage has no matching technical receipt')
    return result
  })
  if(new Set(rows.map(c=>c.operationId)).size!==rows.length || rows.some((c,i)=>i>0 && c.appliedRevision<=rows[i-1]!.appliedRevision) || dedup.filter(d=>d.kind!=='command').length!==rows.length) invalid('cleanup coverage index mismatch')
  return rows
}
function validateCheckpointHistory(state:InstrumentState,dedup:readonly InstrumentDedup[],coverage:readonly InstrumentCleanupCoverage[]):void {
  const versions=dedup.filter(d=>d.kind==='command' && d.command!.action!=='set-decision-view'),removed=new Set<number>()
  for(const c of coverage) {
    const prior=versions.filter(d=>d.appliedRevision<c.appliedRevision),latest=new Map<string,number>()
    for(const d of prior) latest.set(JSON.stringify(d.command!.target),d.appliedRevision)
    if(c.targets.some(t=>!latest.has(JSON.stringify(t)))) invalid('cleanup target has no source versions at its applied revision')
    const selected=new Set(c.targets.map(t=>JSON.stringify(t)))
    const expected=c.action==='compact' ? [] : prior.filter(d=>selected.has(JSON.stringify(d.command!.target)) && d.appliedRevision<=c.throughRevision && latest.get(JSON.stringify(d.command!.target))!==d.appliedRevision && !removed.has(d.appliedRevision)).map(d=>d.appliedRevision)
    if(JSON.stringify(c.removedRevisions)!==JSON.stringify(expected)) invalid('cleanup coverage does not match actual selectable historical revisions')
    for(const r of expected) removed.add(r)
  }
  const records=new Map<string,{readonly revision:number;readonly history:readonly {readonly revision:number}[]}>()
  for(const row of state.workflows) records.set(JSON.stringify({kind:'workflow',workflowId:row.workflowId}),row)
  for(const row of state.tickets) records.set(JSON.stringify({kind:'ticket',workflowId:row.workflowId,localTicketId:row.localTicketId}),row)
  for(const row of state.taskReferences) records.set(JSON.stringify({kind:'task-reference',workflowId:row.workflowId,localTicketId:row.localTicketId}),row)
  for(const row of state.decisions) records.set(JSON.stringify({kind:'decision',workflowId:row.workflowId,decisionId:row.decisionId}),row)
  const byTarget=new Map<string,InstrumentDedup[]>()
  for(const d of versions) {const key=JSON.stringify(d.command!.target),group=byTarget.get(key)??[];group.push(d);byTarget.set(key,group)}
  if(records.size!==byTarget.size) invalid('checkpoint record inventory differs from command receipts')
  for(const [key,group] of byTarget) {
    const row=records.get(key),expected=group.filter(d=>!removed.has(d.appliedRevision)).map(d=>d.appliedRevision)
    if(!row || row.revision!==group.at(-1)!.appliedRevision || JSON.stringify(row.history.map(h=>h.revision))!==JSON.stringify(expected)) invalid('checkpoint history contains an unexplained hole or resurrected purged version')
  }
}
function validateCheckpointCounters(state:InstrumentState,dedup:readonly InstrumentDedup[]):void {
  let businessRevision=0
  const viewers=new Map<string,number>()
  for(const receipt of dedup) if(receipt.kind==='command') {
    const meta=receipt.command!
    const expected=meta.action==='set-decision-view' ? viewers.get(receipt.author.principalId)??0 : businessRevision
    if(meta.expectedRevision!==expected) invalid('technical receipt business/viewer revision chain mismatch')
    if(meta.action==='set-decision-view') viewers.set(receipt.author.principalId,expected+1)
    else businessRevision++
  }
  if(state.businessRevision!==businessRevision || Object.keys(state.viewerRevisions).length!==viewers.size || [...viewers].some(([key,value])=>!Object.hasOwn(state.viewerRevisions,key) || state.viewerRevisions[key]!==value)) invalid('checkpoint counters differ from technical command receipts')
  const latestViews=new Map<string,number>()
  for(const receipt of dedup) if(receipt.command?.action==='set-decision-view') {
    const target=receipt.command.target
    if(target.kind!=='decision') invalid('personal view receipt must target a decision')
    latestViews.set(JSON.stringify([target.workflowId,target.decisionId,receipt.author.principalId]),receipt.appliedRevision)
  }
  if(state.decisionViews.length!==latestViews.size || state.decisionViews.some(view=>latestViews.get(JSON.stringify([view.workflowId,view.decisionId,view.principalId]))!==view.revision)) invalid('checkpoint personal view inventory/revision differs from actual viewer receipts')
}
type ReferenceProvenance = Pick<Change<TaskReferenceValue>, 'author' | 'recordedAt' | 'references'>
function validateReferenceMarkerHistory(row: TaskReferenceRecord, sources: readonly InstrumentDedup[]): ReferenceProvenance | undefined {
  const retained = new Map(row.history.map(version => [version.revision, version]))
  let lastPut: InstrumentDedup | undefined, marker: InstrumentDedup | undefined, previous: Change<TaskReferenceValue> | undefined
  for (const receipt of sources) {
    const version = retained.get(receipt.appliedRevision)
    if (receipt.command!.action === 'put-task-reference') lastPut = receipt
    if (receipt.command!.action === 'set-task-progress') {
      if (!lastPut) invalid('checkpoint task progress has no preceding task reference')
      if (version && previous) {
        const { progress: _before, ...before } = previous.value, { progress: _after, ...after } = version.value
        if (JSON.stringify(before) !== JSON.stringify(after)) invalid('retained progress changed reference fields')
      }
      marker = receipt
    } else if (version && previous && JSON.stringify(version.value.progress) !== JSON.stringify(previous.value.progress)) invalid('retained reference write changed task progress')
    if (version) {
      const progress = version.value.progress
      if (marker ? !progress || progress.recordedAt !== marker.command!.recordedAt || JSON.stringify(progress.author) !== JSON.stringify(marker.author) : progress !== undefined) {
        invalid('checkpoint task progress provenance differs from source receipt')
      }
      const original = marker && retained.get(marker.appliedRevision)
      if (original && JSON.stringify(original.value.progress) !== JSON.stringify(progress)) invalid('checkpoint task progress differs from its retained report')
    }
    previous = version
  }
  if (lastPut && lastPut.appliedRevision !== row.revision) {
    // A purge may remove the old reference version and its evidence, but its
    // technical receipt still proves the author and time of the current source fields.
    return freeze({ author: lastPut.author, recordedAt: lastPut.command!.recordedAt, references: retained.get(lastPut.appliedRevision)?.references ?? [] })
  }
  return undefined
}
function validateCheckpointAuthors(state:InstrumentState,dedup:readonly InstrumentDedup[],taskProgress:boolean): ReadonlyMap<string, ReferenceProvenance> {
  const receipts=new Map(dedup.map(d=>[d.appliedRevision,d])),firstCreators=new Map<string,InstrumentAuthor>(),byTarget=new Map<string,InstrumentDedup[]>()
  const referenceProvenance = new Map<string, ReferenceProvenance>()
  // Cold validation indexes each ordered business receipt once. Re-scanning the
  // full dedup chain per decision makes both legacy and V4 checkpoints quadratic.
  for(const receipt of dedup) if(receipt.kind==='command' && receipt.command!.action!=='set-decision-view') {
    const key=JSON.stringify(receipt.command!.target),source=byTarget.get(key)??[]
    source.push(receipt);byTarget.set(key,source)
    if(receipt.command!.action==='put-decision'&&!firstCreators.has(key)) firstCreators.set(key,receipt.author)
  }
  const groups:{kind:'workflow'|'ticket'|'task-reference'|'decision';rows:readonly (WorkflowRecord|TicketRecord|TaskReferenceRecord|DecisionRecord)[]}[]=[{kind:'workflow',rows:state.workflows},{kind:'ticket',rows:state.tickets},{kind:'task-reference',rows:state.taskReferences},{kind:'decision',rows:state.decisions}]
  for(const group of groups) for(const row of group.rows) {
    const target:InstrumentHistoryTarget=group.kind==='workflow' ? {kind:'workflow',workflowId:row.workflowId} : (group.kind==='ticket' || group.kind==='task-reference') && 'localTicketId' in row ? {kind:group.kind,workflowId:row.workflowId,localTicketId:row.localTicketId} : 'decisionId' in row ? {kind:'decision',workflowId:row.workflowId,decisionId:row.decisionId} : invalid('invalid checkpoint object target')
    const targetKey=JSON.stringify(target)
    if (taskProgress && target.kind === 'task-reference') {
      const provenance = validateReferenceMarkerHistory(row as TaskReferenceRecord, byTarget.get(targetKey) ?? [])
      if (provenance) referenceProvenance.set(entityKey(target.workflowId, target.localTicketId), provenance)
    }
    if(group.kind==='decision') {
      const first=firstCreators.get(targetKey),creator='creator' in row ? row.creator : undefined
      if(!first || JSON.stringify(first)!==JSON.stringify(creator)) invalid('checkpoint decision creator differs from first source target receipt')
      const decision=row as DecisionRecord,source=byTarget.get(targetKey)??[]
      const opening=source[0]!,bound=opening.command!.decisionPolicy,latest=source.at(-1)!.command!.decisionPolicy
      if(bound?.kind==='bound') {
        if(opening.author.kind!=='agent'||bound.binding.createdRevision!==opening.appliedRevision||opening.command!.recordedAt<bound.binding.policy.enabledAt||bound.binding.policy.expiresAt!==null&&opening.command!.recordedAt>=bound.binding.policy.expiresAt||JSON.stringify(bound.binding)!==JSON.stringify(decision.policyBinding)) invalid('checkpoint binding differs from first source receipt')
      }else if(decision.policyBinding) invalid('checkpoint binding has no first source receipt')
      if(source.slice(1).some(d=>d.command!.decisionPolicy?.kind==='bound')) invalid('binding cannot be recreated by a later command')
      const expectedSelection=latest?.kind==='adopted'?latest.selection:undefined
      if(JSON.stringify(decision.policySelection)!==JSON.stringify(expectedSelection)) invalid('checkpoint current selection differs from latest source receipt')
      const original=bound?.kind==='bound'?decision.history.find(h=>h.revision===bound.binding.createdRevision):undefined
      if(original && bound?.kind==='bound' && (original.value.pending!==true||original.value.addressee?.kind!=='user'||original.value.addressee.principalId!=null&&original.value.addressee.principalId!==bound.binding.policy.authorizedBy.principalId||original.value.recommendation!==bound.binding.optionKey||original.value.options?.filter(o=>o.key===bound.binding.optionKey).length!==1)) invalid('retained original value differs from its qualified binding')
      for(const [index,receipt] of source.entries()) if(receipt.command!.action==='adopt-decision-recommendation') {
        if(bound?.kind!=='bound'||source[index-1]?.appliedRevision!==bound.binding.createdRevision) invalid('adoption must immediately follow its bound business source')
        const effect=receipt.command!.decisionPolicy
        if(receipt.author.kind!=='agent'||bound?.kind!=='bound'||effect?.kind!=='adopted'||effect.selection.selectedOptionKey!==bound.binding.optionKey||effect.selection.decisionSourceRevision!==bound.binding.createdRevision||JSON.stringify(effect.selection.policy)!==JSON.stringify(bound.binding.policy)||effect.selection.authorizedAt!==receipt.command!.recordedAt) invalid('checkpoint adoption source does not match original binding')
        const retained=decision.history.find(h=>h.revision===receipt.appliedRevision)
        if(retained && (retained.value.pending!==false||retained.value.recommendation!==effect.selection.selectedOptionKey||retained.value.options?.filter(o=>o.key===effect.selection.selectedOptionKey).length!==1||retained.value.addressee?.kind!=='user'||retained.value.addressee.principalId!=null&&retained.value.addressee.principalId!==effect.selection.policy.authorizedBy.principalId)) invalid('retained adoption differs from bound recommendation')
        if(retained&&original&&(JSON.stringify(retained.value)!==JSON.stringify({...original.value,pending:false})||original.references.some(ref=>!retained.references.includes(ref)))) invalid('retained adoption changed original fields or discarded references')
      }
    }
    for(const version of row.history) {
      const receipt=receipts.get(version.revision),meta=receipt?.command
      if(!receipt || receipt.kind!=='command' || !meta || (meta.action!=='put-'+group.kind && !(group.kind==='decision'&&meta.action==='adopt-decision-recommendation') && !(group.kind==='task-reference'&&meta.action==='set-task-progress')) || JSON.stringify(meta.target)!==targetKey || meta.recordedAt!==version.recordedAt || JSON.stringify(receipt.author)!==JSON.stringify(version.author)) invalid('checkpoint retained version metadata differs from source receipt')
      const expectedSelection=meta.decisionPolicy?.kind==='adopted'?meta.decisionPolicy.selection:undefined
      if(JSON.stringify(version.policySelection)!==JSON.stringify(expectedSelection)) invalid('retained policy selection differs from source receipt')
    }
  }
  return referenceProvenance
}
/** Composite keys never alias opaque IDs containing separators. Map insertion order is
 * the source's first-insertion order, even when a later event replaces a row. */
function entityKey(workflowId: string, localId: string): string { return JSON.stringify([workflowId, localId]) }
// Only successful strict parses register identities here. This is pure source
// state, never a principal/scope-authorized snapshot. Weak keys follow source life.
const validatedDocuments = new WeakMap<object, { readonly document: InstrumentDocument; readonly state: InstrumentState; readonly referenceProvenance: ReadonlyMap<string, ReferenceProvenance> | undefined }>()
/** @internal Source reference author/time for a validated checkpoint whose latest change is a marker. */
export function checkpointReferenceProvenance(document: InstrumentDocument, workflowId: string, localTicketId: string): ReferenceProvenance | undefined {
  return validatedDocuments.get(document)?.referenceProvenance?.get(entityKey(workflowId, localTicketId))
}
function deeplyFrozenData(value: unknown, seen = new WeakSet<object>()): boolean {
  if (value === null || typeof value !== 'object') return true
  if (!Object.isFrozen(value)) return false
  if (seen.has(value)) return true
  seen.add(value)
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key)!
    if (!Object.hasOwn(descriptor, 'value') || !deeplyFrozenData(descriptor.value, seen)) return false
  }
  return true
}
export function projectInstrumentDocument(document: InstrumentDocument): InstrumentState {
  const known = validatedDocuments.get(document)
  if (known) return known.state
  const base = document.schemaVersion !== 1 ? document.checkpoint.state : EMPTY_INSTRUMENT_STATE
  const workflows = new Map(base.workflows.map(row => [row.workflowId, row]))
  const tickets = new Map(base.tickets.map(row => [entityKey(row.workflowId, row.localTicketId), row]))
  const taskReferences = new Map((document.schemaVersion === 1 || document.schemaVersion === 2 ? [] : document.checkpoint.state.taskReferences).map(row => [entityKey(row.workflowId, row.localTicketId), row]))
  const referenceSources = new Map<string, string>()
  const sourceKey = (workflowId: string, source: TaskReferenceSource): string => JSON.stringify([workflowId, source])
  for (const row of taskReferences.values()) if (row.value.source.kind !== 'unverified') referenceSources.set(sourceKey(row.workflowId, row.value.source), row.localTicketId)
  const decisions = new Map(base.decisions.map(row => [entityKey(row.workflowId, row.decisionId), row]))
  const viewKey = (workflowId: string, decisionId: string, principalId: string): string => JSON.stringify([workflowId, decisionId, principalId])
  const decisionViews = new Map(base.decisionViews.map(row => [viewKey(row.workflowId, row.decisionId, row.principalId), row]))
  const workflowTickets = new Map<string, Map<string, TicketRecord>>()
  for (const row of base.tickets) {
    const group = workflowTickets.get(row.workflowId) ?? new Map<string, TicketRecord>()
    group.set(row.localTicketId, row); workflowTickets.set(row.workflowId, group)
  }
  // Only local arrays are mutable. A checkpoint history is copied once on first
  // append; subsequent tail versions push rather than spreading all old versions.
  const histories = new Map<string, Change<unknown>[]>()
  const append = <T>(key: string, previous: readonly Change<T>[], change: Change<T>): readonly Change<T>[] => {
    let history = histories.get(key)
    if (!history) { history = [...previous]; histories.set(key, history) }
    history.push(change)
    return history as Change<T>[]
  }
  let businessRevision = base.businessRevision
  const viewerRevisions = new Map<string, number>(Object.entries(base.viewerRevisions))
  for (const event of document.events) {
    const command = event.command
    if(event.decisionPolicy && command.action!=='put-decision' && command.action!=='adopt-decision-recommendation') invalid('decision policy effect on non-decision event')
    if(command.action==='adopt-decision-recommendation' && document.schemaVersion<4) invalid('adoption requires V4 or V5')
    if(command.action==='put-decision' && command.value.result !== null && typeof command.value.result === 'object' && document.schemaVersion<5) invalid('structured decision results require instrument schemaVersion 5')
    const previousRevision = command.action === 'set-decision-view' ? viewerRevisions.get(event.author.principalId) ?? 0 : businessRevision
    if (command.expectedRevision !== previousRevision) invalid('event expectedRevision mismatches its business/viewer revision')
    if (command.action === 'set-decision-view') viewerRevisions.set(event.author.principalId, previousRevision + 1)
    else businessRevision += 1
    const workflow = workflows.get(command.workflowId)
    const change = <T>(value: T): Change<T> => ({ revision: event.revision, recordedAt: event.recordedAt, author: event.author, references: command.references ?? [], value })
    if (command.action === 'put-workflow') {
      for (const ticket of workflowTickets.get(command.workflowId)?.values() ?? []) validateTicket(ticket.value, command.value)
      workflows.set(command.workflowId, { workflowId: command.workflowId, revision: event.revision, value: command.value,
        history: append(JSON.stringify(['workflow', command.workflowId]), workflow?.history ?? [], change(command.value)) })
      continue
    }
    if (!workflow) invalid('workflow must be declared before its records')
    if (command.action === 'put-ticket') {
      validateTicket(command.value, workflow.value)
      const key = entityKey(command.workflowId, command.localTicketId), previous = tickets.get(key)
      if (taskReferences.has(key)) invalid('local task handle already has another record kind')
      const value = { ...previous?.value, ...command.value }
      const row = { workflowId: command.workflowId, localTicketId: command.localTicketId, revision: event.revision, value,
        history: append('ticket' + key, previous?.history ?? [], change(value)) }
      tickets.set(key, row)
      const group = workflowTickets.get(command.workflowId) ?? new Map<string, TicketRecord>()
      group.set(command.localTicketId, row); workflowTickets.set(command.workflowId, group)
    } else if (command.action === 'put-task-reference') {
      if (document.schemaVersion < 3) invalid('task references require instrument schemaVersion 3 or newer')
      const key = entityKey(command.workflowId, command.localTicketId), previous = taskReferences.get(key)
      if (tickets.has(key)) invalid('local task handle already has another record kind')
      if (previous && JSON.stringify(previous.value.source) !== JSON.stringify(command.value.source)) invalid('task reference source identity is immutable')
      if (command.value.source.kind !== 'unverified') {
        const identity = sourceKey(command.workflowId, command.value.source), existing = referenceSources.get(identity)
        // Diagnostics never disclose an unassigned handle or its authored label.
        if (existing !== undefined && existing !== command.localTicketId) invalid('declared task source already has a local handle')
        referenceSources.set(identity, command.localTicketId)
      }
      const value = { ...previous?.value, ...command.value }
      taskReferences.set(key, { workflowId: command.workflowId, localTicketId: command.localTicketId, revision: event.revision, value,
        history: append('task-reference' + key, previous?.history ?? [], change(value)) })
    } else if (command.action === 'set-task-progress') {
      if (document.schemaVersion < 6) invalid('task progress requires instrument schemaVersion 6')
      const key = entityKey(command.workflowId, command.localTicketId), previous = taskReferences.get(key)
      if (!previous) invalid('task progress requires an existing task reference')
      const value = { ...previous.value, progress: { ...command.value, author: event.author, recordedAt: event.recordedAt } }
      taskReferences.set(key, { ...previous, revision: event.revision, value, history: append('task-reference' + key, previous.history, change(value)) })
    } else if (command.action === 'adopt-decision-recommendation') {
      const key=entityKey(command.workflowId,command.decisionId),previous=decisions.get(key),effect=event.decisionPolicy
      if(document.schemaVersion<4||!previous||event.author.kind!=='agent'||effect?.kind!=='adopted') invalid('adoption requires a trusted V4 agent effect')
      const binding=previous.policyBinding,selection=effect.selection
      if(!binding||previous.revision!==binding.createdRevision||command.value.decisionRevision!==previous.revision
        || previous.value.pending!==true||previous.value.addressee?.kind!=='user'||previous.value.recommendation!==binding.optionKey
        || previous.value.options?.filter(o=>o.key===binding.optionKey).length!==1||command.value.optionKey!==binding.optionKey
        || command.value.policyEpochId!==binding.policy.epochId||command.value.policyRevision!==binding.policy.policyRevision
        || selection.selectedOptionKey!==binding.optionKey||selection.decisionSourceRevision!==binding.createdRevision
        || JSON.stringify(selection.policy)!==JSON.stringify(binding.policy)||selection.authorizedAt!==event.recordedAt) invalid('adoption effect differs from bound source')
      const value={...previous.value,pending:false},version={...change(value),references:[...new Set([...previous.history.at(-1)!.references,...command.references??[]])],policySelection:selection}
      decisions.set(key,{...previous,revision:event.revision,value,policySelection:selection,history:append('decision'+key,previous.history,version)})
    } else if (command.action === 'put-decision') {
      const key = entityKey(command.workflowId, command.decisionId), previous = decisions.get(key)
      const value = { ...previous?.value, ...command.value }
      for (const ticketId of value.ticketIds ?? []) if (!tickets.has(entityKey(command.workflowId, ticketId)) && !taskReferences.has(entityKey(command.workflowId, ticketId))) invalid('decision refers to unknown ticket or task reference')
      decisions.set(key, { workflowId: command.workflowId, decisionId: command.decisionId, revision: event.revision, value,
        history: append('decision' + key, previous?.history ?? [], change(value)), ...(previous?.creator ? { creator: previous.creator } : {}),
        ...(previous?.policyBinding ? {policyBinding:previous.policyBinding} : {}),
        ...(event.decisionPolicy?.kind==='bound' ? {policyBinding:event.decisionPolicy.binding} : {}) })
      if(event.decisionPolicy) {
        if(document.schemaVersion<4 || event.decisionPolicy.kind!=='bound' || previous || event.author.kind!=='agent' || event.decisionPolicy.binding.createdRevision!==event.revision
          || value.pending!==true || value.addressee?.kind!=='user' || value.addressee.principalId!=null&&value.addressee.principalId!==event.decisionPolicy.binding.policy.authorizedBy.principalId
          || value.recommendation!==event.decisionPolicy.binding.optionKey || value.options?.filter(o=>o.key===value.recommendation).length!==1
          || event.recordedAt<event.decisionPolicy.binding.policy.enabledAt || event.decisionPolicy.binding.policy.expiresAt!==null&&event.recordedAt>=event.decisionPolicy.binding.policy.expiresAt) invalid('invalid qualified creation binding')
      }
    } else {
      if (!decisions.has(entityKey(command.workflowId, command.decisionId))) invalid('view refers to unknown decision')
      decisionViews.set(viewKey(command.workflowId, command.decisionId, event.author.principalId),
        { workflowId: command.workflowId, decisionId: command.decisionId, principalId: event.author.principalId, revision: event.revision, value: command.value })
    }
  }
  return freeze({ businessRevision, viewerRevisions: Object.fromEntries(viewerRevisions), workflows: [...workflows.values()], tickets: [...tickets.values()], taskReferences: [...taskReferences.values()], decisions: [...decisions.values()], decisionViews: [...decisionViews.values()] })
}

export function initialInstrumentDocument(instance: InstrumentInstance): InstrumentDocument {
  return parseInstrumentDocument({ ...instance, schemaVersion: 1, revision: 0, events: [] })
}
// The validated event/state fold builds detached records and freezes the entire
// returned document; retain that exact proof through the scoped storage adapter.
export const parseInstrumentDocument = immutableDocumentParser((value: unknown): InstrumentDocument => {
  if (value !== null && typeof value === 'object') {
    const known = validatedDocuments.get(value)
    if (known) return known.document
  }
  try {
    const raw=record(value,'instrument document',['schemaVersion','revision','instrumentInstanceId','ownerSessionId','controlWorkspaceId','events','checkpoint','dedup','coverage'])
    if(raw.schemaVersion!==1 && raw.schemaVersion!==2 && raw.schemaVersion!==3 && raw.schemaVersion!==4 && raw.schemaVersion!==5 && raw.schemaVersion!==6) invalid('unsupported instrument schemaVersion')
    if(raw.schemaVersion===1) record(value,'V1 instrument document',['schemaVersion','revision','instrumentInstanceId','ownerSessionId','controlWorkspaceId','events'])
    const docRevision=revision(raw.revision,'instrument revision')
    let checkpoint:InstrumentDocumentV2['checkpoint']|InstrumentDocumentV3['checkpoint']|undefined, dedup:readonly InstrumentDedup[]=[], coverage:readonly InstrumentCleanupCoverage[]=[]
    let referenceProvenance: ReadonlyMap<string, ReferenceProvenance> | undefined
    if(raw.schemaVersion!==1) {
      const c=record(raw.checkpoint,'instrument checkpoint',['throughRevision','state']),cut=revision(c.throughRevision,'checkpoint revision')
      if(cut>docRevision) invalid('checkpoint exceeds source revision')
      const state=checkpointState(c.state,cut,raw.schemaVersion>=3,raw.schemaVersion>=4,raw.schemaVersion>=5,raw.schemaVersion===6)
      const {taskReferences: _references,...legacy}=state
      checkpoint={throughRevision:cut,state:raw.schemaVersion>=3 ? state : legacy}
      dedup=dedupRows(raw.dedup,cut,raw.schemaVersion>=4,raw.schemaVersion===6);coverage=cleanupCoverage(raw.coverage,dedup)
      if(raw.schemaVersion<3 && (dedup.some(d=>d.command?.action==='put-task-reference') || coverage.some(c=>c.targets.some(t=>t.kind==='task-reference')))) invalid('task reference receipts require instrument schemaVersion 3')
      referenceProvenance=validateCheckpointAuthors(state,dedup,raw.schemaVersion===6)
      validateCheckpointCounters(state,dedup)
      validateCheckpointHistory(state,dedup,coverage)
    }
    const cut=checkpoint?.throughRevision??0
    const events=array(raw.events,'instrument events').map((value,index):InstrumentEvent=>{
      const event=record(value,'instrument event',['revision','recordedAt','author','command',...(typeof raw.schemaVersion==='number' && raw.schemaVersion>=4?['decisionPolicy']:[])]),eventRevision=cut+index+1
      if(revision(event.revision,'event revision')!==eventRevision) invalid('instrument event revision gap')
      return {revision:eventRevision,recordedAt:revision(event.recordedAt,'recordedAt'),author:parseAuthor(event.author),command:parseInstrumentCommand(event.command),...(event.decisionPolicy===undefined?{}:{decisionPolicy:parseDecisionPolicyEventEffect(event.decisionPolicy)})}
    })
    const operationIds=[...dedup.map(d=>d.operationId),...events.map(e=>e.command.operationId)]
    if(events.length+cut!==docRevision || new Set(operationIds).size!==operationIds.length) invalid('revision or operation-id index is inconsistent')
    const identity={instrumentInstanceId:id(raw.instrumentInstanceId,'instrumentInstanceId'),ownerSessionId:id(raw.ownerSessionId,'ownerSessionId'),controlWorkspaceId:id(raw.controlWorkspaceId,'controlWorkspaceId'),revision:docRevision,events}
    const result:InstrumentDocument=checkpoint ? raw.schemaVersion>=3 ? {schemaVersion:raw.schemaVersion,...identity,checkpoint:checkpoint as InstrumentDocumentV3['checkpoint'],dedup,coverage} : {schemaVersion:2,...identity,checkpoint,dedup,coverage} : {schemaVersion:1,...identity}
    const state = projectInstrumentDocument(result)
    const document = freeze(result), entry = { document, state, referenceProvenance }
    validatedDocuments.set(document, entry)
    // A storage snapshot may be detached from the parser's own result. It can be
    // reused only AFTER strict parsing and proof that the entire input graph is
    // immutable. A top-level freeze cannot protect mutable nested commands.
    if (value !== null && typeof value === 'object' && deeplyFrozenData(value)) validatedDocuments.set(value, entry)
    return document
  } catch(error) {if(error instanceof ControlsError && error.code==='invalid-input') throw new ControlsError('invalid-state',error.message);throw error}
})
