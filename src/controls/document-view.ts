import type { DecisionMapView } from './decision-map.js'
import type { InstrumentCurrentSnapshot, InstrumentSnapshot } from './instruments.js'
import { referenceIdentityHistory } from './instruments.js'
import type { InputProgressRecords } from './remote-contract.js'
import { freeze } from './validation.js'

type Snapshot = InstrumentSnapshot | InstrumentCurrentSnapshot

/** Never interpret an empty or unreadable mapping as an answer, or consult the old ledger. */
export function decisionCounts(view?: DecisionMapView) {
  const decisionSource = !view ? 'unbound' : view.pending === null ? 'unknown' : 'current'
  return { decisionSource, pendingUserDecisionCount: view?.pending ?? 0 } as const
}

export function documentProgress(records: InputProgressRecords, view?: DecisionMapView): InputProgressRecords {
  return { needsRecordCheck: false,
    summary: { ...records.summary, ...decisionCounts(view), totalTickets: 0, awaitingImplementationCount: 0 },
    workflows: records.workflows.filter(r => r.referenceCount > 0).map(({ workflowId, lastActivity, referenceCount }) =>
      ({ workflowId, lastActivity, referenceCount, ticketCount: 0, axes: [] })) }
}

/** Preserve identity and access metadata, never previous business content or invented authors. */
export function documentRecords(records: Snapshot, view?: DecisionMapView,
  exclude?: (workflowId: string, localTicketId: string) => boolean) {
  const counts = decisionCounts(view)
  const decisionIssues = view?.sources.filter(source => source.status !== 'current').map(source => source.source)
  const decisions = (view?.rows ?? []).map(({ workflowId, decisionId, source, revision, value, episode, documentRevision }) => ({
    workflowId, decisionId, source, revision, value, episode, history: [], view: { read: false, hidden: false },
    documentRevision: documentRevision ?? view?.sources.find(s => s.workflowId === workflowId)?.revision ?? null,
  }))
  const taskReferences = records.taskReferences.filter(row => !exclude?.(row.workflowId, row.localTicketId)).map(row => {
    const { progress: _, ...value } = row.value
    return 'history' in row ? { ...row, value, history: referenceIdentityHistory(row) } : { ...row, value }
  })
  const workflows = records.workflows.map(row => ({ ...row, value: { title: row.value.title, axes: [] },
    ...('history' in row && { history:row.history.map(h => ({ ...h, value:{ title:h.value.title, axes:[] } })) }) }))
  return freeze({ ...records, workflows, taskReferences, decisions, tickets: [], changes: [],
    capabilities: { ...records.capabilities, taskReferenceProgress: false, decisionRecommendationAdoption: false },
    summary: { ...counts, ...(decisionIssues?.length && { decisionIssues }), countingScope: records.summary.countingScope, totalTaskReferences: taskReferences.length,
      totalTickets: 0, statusCounts: [], pendingDecisionCount: counts.pendingUserDecisionCount,
      pendingForPrincipalCount: 0, awaitingImplementationCount: 0 } })
}
