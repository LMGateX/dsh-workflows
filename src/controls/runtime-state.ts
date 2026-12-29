import { array, boolean, ControlsError, freeze, id, record, revision } from './validation.js'
import type { ExecutionToken } from './windows.js'
import { immutableDocumentParser } from './versioned-storage.js'
import type { VersionedStorage } from './versioned-storage.js'
import { parseNativeExecutionFact } from './native-executions.js'
import type { NativeExecutionFact } from './native-executions.js'
import { parseTeamReport, type TeamReport } from './remote-contract.js'

export interface TeamLink {
  readonly linkId: string; readonly instrumentInstanceId: string; readonly rootSessionId: string; readonly taskId: string
  readonly workflowId: string; readonly localTicketId: string
  readonly taskSource?: string
  readonly report?: { readonly revision: number; readonly taskRevision: number; readonly modeEpoch: number; readonly authorSessionId: string; readonly value: TeamReport }
}
// Lease-bound and registered-only links remain historical evidence, never current associations.
type LegacyTeamLink = TeamLink & { readonly generation: number }
function parseTeamLink(value: unknown): TeamLink | LegacyTeamLink {
  const r = record(value, 'Team link', ['linkId', 'instrumentInstanceId', 'rootSessionId', 'taskId', 'workflowId', 'localTicketId', 'taskSource', 'generation', 'report'])
  if (r.taskSource !== undefined && (typeof r.taskSource !== 'string' || !/^[a-f0-9]{64}$/.test(r.taskSource)))
    throw new ControlsError('invalid-state', 'invalid Team task source')
  const generation = r.generation === undefined ? undefined : revision(r.generation, 'Team link generation')
  if (generation === 0) throw new ControlsError('invalid-state', 'Team link generation must be positive')
  const report = r.report === undefined ? undefined : record(r.report, 'current Team report', ['revision', 'taskRevision', 'modeEpoch', 'authorSessionId', 'value'])
  return { linkId: id(r.linkId, 'linkId'), instrumentInstanceId: id(r.instrumentInstanceId, 'instrumentInstanceId'), rootSessionId: id(r.rootSessionId, 'rootSessionId'),
    taskId: id(r.taskId, 'taskId'), workflowId: id(r.workflowId, 'workflowId'), localTicketId: id(r.localTicketId, 'localTicketId'),
    ...(r.taskSource === undefined ? {} : { taskSource: r.taskSource }),
    ...(generation === undefined ? {} : { generation }),
    ...(report === undefined ? {} : { report: { revision: revision(report.revision, 'report revision'), taskRevision: revision(report.taskRevision, 'task revision'),
      modeEpoch: revision(report.modeEpoch, 'Team mode epoch'), authorSessionId: id(report.authorSessionId, 'report author'), value: parseTeamReport(report.value) } }) }
}

/** Host-produced task permissions and exact execution associations; never model receipts. */
export interface TaskAssignment {
  readonly sessionId: string; readonly parentSessionId: string
  readonly instrumentInstanceId: string; readonly workflowId: string | null
  readonly ticketIds: readonly string[]
  /** Aligned with ticketIds. A legacy grant without provenance cannot identify a mapped task. */
  readonly taskSources?: readonly string[]
}
export interface ExecutionBinding extends ExecutionToken {
  readonly sessionId: string; readonly parentSessionId: string
  readonly runtimeId: string; readonly released: boolean
}
export interface OwnerNotification {
  readonly notificationId:string;readonly instrumentInstanceId:string;readonly ownerSessionId:string
  readonly businessRevision:number;readonly authorPrincipalId:string
  readonly state:'pending'|'accepted'|'consumed';readonly messageId:string|null
}
export interface RuntimeDocument {
  readonly schemaVersion: 1; readonly revision: number
  readonly assignments: readonly TaskAssignment[]; readonly bindings: readonly ExecutionBinding[]
  readonly notifications:readonly OwnerNotification[]
  /** Native-observed lifecycle facts, one row per native child session; never a strong binding. */
  readonly nativeExecutions: readonly NativeExecutionFact[]
  readonly teamLinks?: readonly (TeamLink | LegacyTeamLink)[]
}
export type RuntimeStorage = VersionedStorage<RuntimeDocument>
export const INITIAL_RUNTIME_DOCUMENT: RuntimeDocument = freeze({schemaVersion: 1, revision: 0, assignments: [], bindings: [], notifications: [], nativeExecutions: []})
export const parseRuntimeDocument = immutableDocumentParser((value): RuntimeDocument => {
  try {
    const r = record(value, 'runtime bindings', ['schemaVersion', 'revision', 'assignments', 'bindings', 'notifications', 'nativeExecutions', 'teamLinks'])
    if(r.schemaVersion !== 1) throw new ControlsError('invalid-state','unsupported runtime binding schema')
    const assignments = array(r.assignments, 'assignments').map(value => {
      const a = record(value, 'assignment', ['sessionId','parentSessionId','instrumentInstanceId','workflowId','ticketIds','taskSources'])
      const workflowId = a.workflowId === null ? null : id(a.workflowId, 'workflowId')
      const ticketIds = array(a.ticketIds, 'ticketIds').map(value => id(value, 'ticketId'))
      if (new Set(ticketIds).size !== ticketIds.length || workflowId === null && ticketIds.length > 0) throw new ControlsError('invalid-state','invalid task permission set')
      const taskSources = a.taskSources === undefined ? undefined : array(a.taskSources, 'taskSources').map(value => id(value, 'task source'))
      if (taskSources && (!ticketIds.length || taskSources.length !== ticketIds.length || taskSources.some(value => !/^[a-f0-9]{64}$/u.test(value))))
        throw new ControlsError('invalid-state','invalid task source fingerprints')
      return { sessionId: id(a.sessionId,'sessionId'), parentSessionId: id(a.parentSessionId,'parentSessionId'), instrumentInstanceId: id(a.instrumentInstanceId,'instrumentInstanceId'), workflowId, ticketIds,
        ...(taskSources ? { taskSources } : {}) }
    })
    const bindings = array(r.bindings, 'bindings').map(value => {
      const b = record(value, 'binding', ['sessionId','parentSessionId','instrumentInstanceId','executionId','generation','leaseId','runtimeId','released'])
      const generation = revision(b.generation,'generation')
      if(generation < 1) throw new ControlsError('invalid-state','binding generation must be positive')
      return { sessionId:id(b.sessionId,'sessionId'),parentSessionId:id(b.parentSessionId,'parentSessionId'),instrumentInstanceId:id(b.instrumentInstanceId,'instrumentInstanceId'),executionId:id(b.executionId,'executionId'),generation,leaseId:id(b.leaseId,'leaseId'),runtimeId:id(b.runtimeId,'runtimeId'),released:boolean(b.released,'released') }
    })
    const assignmentsBySession = new Map(assignments.map(a=>[a.sessionId,a]))
    if(assignmentsBySession.size !== assignments.length || new Set(bindings.map(b=>b.leaseId)).size !== bindings.length) throw new ControlsError('invalid-state','duplicate task/execution binding')
    // A native execution can be accepted without any business assignment. If an assignment
    // is present, the two independently recorded identities must still agree.
    for(const b of bindings) { const a = assignmentsBySession.get(b.sessionId); if(a && (a.instrumentInstanceId!==b.instrumentInstanceId || a.parentSessionId!==b.parentSessionId)) throw new ControlsError('invalid-state','execution binding conflicts with task identity') }
    const notifications=array(r.notifications??[],'notifications').map((value):OwnerNotification=>{
      const n=record(value,'owner notification',['notificationId','instrumentInstanceId','ownerSessionId','businessRevision','authorPrincipalId','state','messageId'])
      if(n.state!=='pending'&&n.state!=='accepted'&&n.state!=='consumed')throw new ControlsError('invalid-state','invalid notification state')
      const messageId=n.messageId===null?null:id(n.messageId,'messageId')
      if(n.state!=='pending'&&messageId===null)throw new ControlsError('invalid-state','accepted/consumed notification requires program message identity')
      return {notificationId:id(n.notificationId,'notificationId'),instrumentInstanceId:id(n.instrumentInstanceId,'notification instance'),ownerSessionId:id(n.ownerSessionId,'notification owner'),businessRevision:revision(n.businessRevision,'businessRevision'),authorPrincipalId:id(n.authorPrincipalId,'notification author'),state:n.state,messageId}
    })
    if(new Set(notifications.map(n=>n.notificationId)).size!==notifications.length)throw new ControlsError('invalid-state','duplicate notification identity')
    // Old documents predate the C field: an absent array parses as empty, and no history is invented.
    const nativeExecutions=array(r.nativeExecutions??[],'nativeExecutions').map(parseNativeExecutionFact)
    if(new Set(nativeExecutions.map(row=>row.executionId)).size!==nativeExecutions.length)throw new ControlsError('invalid-state','duplicate native execution identity')
    // Preserve the original array, including ordering and every retired report.
    const teamLinks = array(r.teamLinks === undefined ? [] : r.teamLinks, 'Team links').map(parseTeamLink)
    const ids = teamLinks.map(row => row.linkId)
    const byFormat = [teamLinks.filter(row => 'generation' in row),
      teamLinks.filter(row => !('generation' in row) && row.taskSource === undefined),
      teamLinks.filter(row => !('generation' in row) && row.taskSource !== undefined)]
    if (new Set(ids).size !== ids.length || byFormat.some(rows => [
      rows.map(row => JSON.stringify([row.instrumentInstanceId,row.rootSessionId,row.taskId])),
      rows.map(row => JSON.stringify([row.instrumentInstanceId,row.workflowId,row.localTicketId])),
    ].some(keys => new Set(keys).size !== keys.length))) throw new ControlsError('invalid-state', 'duplicate Team delivery link')
    return freeze({schemaVersion:1,revision:revision(r.revision,'runtime revision'),assignments,bindings,notifications,nativeExecutions,
      ...(r.teamLinks === undefined ? {} : { teamLinks })})
  } catch(error) { if(error instanceof ControlsError && error.code==='invalid-state') throw error; throw new ControlsError('invalid-state','invalid durable runtime binding document: '+String(error)) }
})
