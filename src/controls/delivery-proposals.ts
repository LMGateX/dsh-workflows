import { array, capacity, id, increment, record, revision } from './validation.js'
import { fail, selfPassed, type DeliveryContext, type Link, type Report } from './delivery-responsibility.js'

type Command = Record<string, unknown>
const fields = ['proposalRef', 'roleNeed', 'scopeRef', 'basisRef', 'returnWhen', 'recheckRef']
function actionFields(action: unknown) {
  if (action === 'propose') return fields
  if (action === 'delivery') return ['stage', 'state', 'eventRef']
  if (action === 'decide') return ['decision', 'scopeRef', 'basisRef', 'conditionRef']
}
export function proposalKeys(action: unknown) {
  const keys = actionFields(action)
  return keys && ['exceptionId', 'expectedExceptionRevision', 'expectedProposalRevision', ...keys]
}

function payload(cmd: Command) {
  if (cmd.action === 'delivery') {
    const { stage, state } = cmd
    if ((stage !== 'proposal' && stage !== 'decision') || (state !== 'sent' && state !== 'received' && state !== 'unknown')) fail()
    return { action: cmd.action, stage, state, eventRef: id(cmd.eventRef, 'eventRef') } as const
  }
  if (cmd.action === 'decide') {
    const { decision } = cmd
    if (decision !== 'approve' && decision !== 'return' && decision !== 'refer') fail()
    return { action: cmd.action, decision, scopeRef: id(cmd.scopeRef, 'scopeRef'),
      basisRef: id(cmd.basisRef, 'basisRef'), conditionRef: id(cmd.conditionRef, 'conditionRef') } as const
  }
  if (cmd.action !== 'propose') fail()
  const event = record(cmd.returnWhen, 'returnWhen', ['kind', 'ref'])
  return { action: cmd.action, proposalRef: id(cmd.proposalRef, 'proposalRef'), roleNeed: id(cmd.roleNeed, 'roleNeed'),
    scopeRef: id(cmd.scopeRef, 'scopeRef'), basisRef: id(cmd.basisRef, 'basisRef'), recheckRef: id(cmd.recheckRef, 'recheckRef'),
    returnWhen: { kind: id(event.kind, 'kind'), ref: id(event.ref, 'ref') } } as const
}

export type ProposalEvent = ReturnType<typeof payload> & {
  exceptionId: string; exceptionRevision: number; revision: number; at: number; authorRef: string
}

function byOwner(cmd: Command) {
  return cmd.action === 'propose' || cmd.action === 'delivery' && ((cmd.stage === 'proposal') !== (cmd.state === 'received'))
}

export function authorizeProposal(link: Link, ctx: DeliveryContext, cmd: Command) {
  if (link.role !== 'owner') fail('access-denied')
  if (byOwner(cmd)) {
    if (link.memberRef !== ctx.actorRef) fail('access-denied')
  } else if (!ctx.coordinator || ctx.actorRef !== ctx.leadRef || ctx.actorRef === link.memberRef) fail('access-denied')
}

interface Series {
  proposal: Extract<ProposalEvent, { action: 'propose' }>
  decision?: Extract<ProposalEvent, { action: 'decide' }>
  last: ProposalEvent
}
function advance(cut: Series | undefined, event: ProposalEvent): Series {
  if (event.action === 'propose') return { proposal: event, last: event }
  if (!cut) fail('revision-conflict')
  return { ...cut, ...(event.action === 'decide' && { decision: event }), last: event }
}

// Both writes and reopen replay the same transitions. A new proposal starts a new
// answer chain, but keeps the per-exception revision monotone across all chains.
interface ReportCut { report: Report; lastPass: number }
function reportCut(report: Report, prior: ReportCut | undefined, leadRef?: string): ReportCut {
  const passed = selfPassed(report, leadRef)
  return { report, lastPass: passed ? report.revision : prior?.lastPass ?? 0 }
}
function transition(cut: Series | undefined, event: ProposalEvent, current: ReportCut | undefined, owner: string, lead?: string) {
  const report = current?.report
  const last = cut?.last
  if (!current || !report || report.consumerRef !== owner || report.revision !== event.exceptionRevision
    || current.lastPass === report.revision
    || event.revision !== increment(last?.revision ?? 0) || (last && event.exceptionRevision < last.exceptionRevision)) fail('revision-conflict')
  if (byOwner(event) ? event.authorRef !== owner : event.authorRef === owner || lead !== undefined && event.authorRef !== lead) fail('access-denied')
  if (event.action !== 'propose') {
    if (!cut || current.lastPass >= cut.proposal.exceptionRevision) fail('revision-conflict')
    // A changed observation cannot inherit approval. Only the outstanding reply
    // to an already recorded decision can still be delivered against the new CAS.
    if (cut.proposal.exceptionRevision !== event.exceptionRevision
      && !(event.action === 'delivery' && event.stage === 'decision')) fail('revision-conflict')
    if (event.action === 'decide') {
      if (cut.decision || event.decision === 'approve' && event.scopeRef !== cut.proposal.scopeRef) fail('revision-conflict')
    } else if ((event.stage === 'decision') !== !!cut.decision
      || last?.action === 'delivery' && last.state === 'received') fail('revision-conflict')
  }
  return advance(cut, event)
}

export function changeProposal(link: Link, ctx: DeliveryContext, cmd: Command) {
  const exceptionId = id(cmd.exceptionId, 'exceptionId')
  let report: ReportCut | undefined
  for (const item of link.reports) if (item.exceptionId === exceptionId) report = reportCut(item, report, ctx.leadRef)
  const cut = link.proposals?.filter(e => e.exceptionId === exceptionId).reduce<Series | undefined>(advance, undefined)
  const event = { ...payload(cmd), exceptionId, exceptionRevision: capacity(cmd.expectedExceptionRevision, 'expectedExceptionRevision'),
    revision: increment(revision(cmd.expectedProposalRevision, 'expectedProposalRevision')),
    authorRef: id(ctx.actorRef, 'actorRef'), at: revision(ctx.now, 'now') }
  transition(cut, event, report, link.memberRef, ctx.leadRef)
  ;(link.proposals ??= []).push(event)
  return { revision: link.revision, changed: true, exceptionRevision: event.exceptionRevision, proposalRevision: event.revision }
}

export function validateProposals(link: Link, leadRef?: string) {
  if (link.proposals === undefined) return
  if (link.role !== 'owner') fail()
  const series = new Map<string, Series>()
  const reports = new Map<string, ReportCut[]>()
  for (const report of link.reports) {
    const group = reports.get(report.exceptionId) ?? []
    group.push(reportCut(report, group.at(-1), leadRef)); reports.set(report.exceptionId, group)
  }
  for (const item of array(link.proposals, 'proposals')) {
    const keys = actionFields(record(item, 'event').action)
    if (!keys) fail()
    const cmd = record(item, 'event', ['action', 'exceptionId', 'exceptionRevision', 'revision', 'authorRef', 'at', ...keys])
    const exceptionId = id(cmd.exceptionId, 'exceptionId')
    const event = { ...payload(cmd), exceptionId, exceptionRevision: capacity(cmd.exceptionRevision, 'exceptionRevision'),
      revision: capacity(cmd.revision, 'revision'), authorRef: id(cmd.authorRef, 'authorRef'), at: revision(cmd.at, 'at') }
    const next = transition(series.get(exceptionId), event, reports.get(exceptionId)?.[event.exceptionRevision - 1], link.memberRef, leadRef)
    series.set(exceptionId, next)
  }
  if (!series.size) fail()
}

function detail(event: ProposalEvent) {
  const { action, exceptionId, exceptionRevision, revision, at, authorRef, ...data } = event
  return { ...data, revision, exceptionRevision, at, source: 'report' }
}

export function proposalFacts(events: ProposalEvent[], reports: Report[], leadRef?: string) {
  const report = reports.at(-1)!
  const cut = events.reduce<Series | undefined>(advance, undefined)
  const last = cut?.last, decision = cut?.decision
  const delivery = last?.action === 'delivery' ? last : undefined
  const stale = cut && cut.proposal.exceptionRevision !== report.revision
  const closed = !cut || reports.some(r => r.revision >= cut.proposal.exceptionRevision
    && selfPassed(r, leadRef))
  const followup = closed ? undefined : decision && delivery?.state !== 'received' ? 'return-due'
    : stale ? undefined : !decision ? 'await-decision' : decision.decision === 'refer' ? 'referred' : 'owner-action'
  return { proposalRevision: last?.revision ?? 0, ...(stale && { proposalStale: true }), ...(cut && { proposal: detail(cut.proposal) }),
    ...(decision && { decision: detail(decision) }), ...(delivery && { delivery: detail(delivery) }), ...(followup && { followup }) }
}
