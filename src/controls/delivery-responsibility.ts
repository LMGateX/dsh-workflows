import { ControlsError, array, capacity, id, increment, record, revision } from './validation.js'
import { deliveryMemberRef, type DeliveryRuntimeFacts } from './delivery-runtime.js'
import { authorizeProposal, changeProposal, proposalKeys, validateProposals, type ProposalEvent } from './delivery-proposals.js'
import type { Original } from './delivery-inbox-source.js'
export { readResponsibilities, responsibilityFacts } from './delivery-facts.js'

export interface Handle { workflowId: string; localTicketId: string }
export interface Member {
  memberRef: string
  name: string
  running: boolean | null
  runId?: string
  startedAt?: number
  endedAt?: number
  stopReason?: string
}
/** The caller supplies only authority-checked handles and creation-bound identities. */
export interface DeliveryContext {
  actorRef: string
  coordinator: boolean
  leadRef?: string
  scopeToken?: string
  handles: readonly Handle[]
  /** Private resolver for the verified cut. Never accepted from a request. */
  taskSource: (handle: Handle) => string | undefined
  inspectHistory?: boolean
  members: readonly Member[]
  known: boolean
  running: number
  now: number
}
const roles = ['owner', 'coordinator', 'producer', 'reviewer', 'integrator', 'assistant'] as const
interface Delegation {
  role: typeof roles[number]
  memberRef: string
  delegationRef: string
  delegationVersion: string
  scopeRef: string
}
interface Observation {
  exceptionId: string
  actionRef: string
  causeRef: string
  producerRef?: string
  consumerRef: string
  returnWhen?: { kind: string; ref: string }
  assertionRef: string
  evidenceRef: string
  observation: 'gap' | 'supply' | 'received' | 'rechecked'
  result?: 'passed' | 'failed'
  versionRef?: string
  review?: { comparisonRef: string; axisRef: string; causeRef: string; impactRef: string; dispositionRef: string }
  start?: { slot: string; revision: number; runId: string; eventRef: string }
}
export interface Report extends Observation { authorRef: string; at: number; revision: number; activeRunId?: string; leadRecheck?: true }

// Schema 1 used the same actorRef for operator RPC and the lead. Only new,
// agent-only rechecks carry positive provenance. Member identities were distinct.
export function selfPassed(report: Report, leadRef?: string) {
  return report.observation === 'rechecked' && report.result === 'passed' && report.authorRef === report.consumerRef
    && (report.leadRecheck === true || leadRef !== undefined && report.authorRef !== leadRef)
}
export interface Link extends Delegation {
  handle: Handle
  /** Absent on historical delegations that predate source verification. */
  taskSource?: string
  // Numeric values partition pre-upgrade history only. Never infer a live grant from them.
  epoch: number | 'delegation'
  slot: string
  revision: number
  authorRef: string
  linkedAt: number
  reports: Report[]
  proposals?: ProposalEvent[]
  closed?: { action: 'supersede' | 'end'; at: number; authorRef: string }
}
interface RunEdge { at: number; observedAt: number }
export interface Run {
  memberRef: string
  runId: string
  start?: RunEdge & { linkIndex?: number }
  end?: RunEdge & { stopReason?: string }
  conflict?: true
}
export interface ResponsibilityState { links: Link[]; runs: Run[] }
export function emptyResponsibilities(): ResponsibilityState { return { links: [], runs: [] } }

export interface InboxResponsibility extends DeliveryRuntimeFacts {
  readonly instanceId: string
  readonly state: ResponsibilityState
}
export interface MailLink extends Handle {
  slot: string
  role: Link['role']
  revision: number
  delegationVersion: string
}

/** Only explicit delegation intervals on independently authorized handles can be joined.
 * Neither receipt time nor an adjacent run proves authorship. */
export function mailResponsibilities({ state, context, members, instanceId }: InboxResponsibility) {
  const key = (h: Handle) => JSON.stringify([h.workflowId, h.localTicketId])
  const authorized = new Set(context.handles.map(key))
  const byMember = new Map<string, Link[]>()
  for (const link of state.links) {
    if (!authorized.has(key(link.handle)) || !matchesSource(link, context)) continue
    const group = byMember.get(link.memberRef) ?? []
    group.push(link)
    byMember.set(link.memberRef, group)
  }
  return (row: Original): MailLink[] | undefined => {
    const { sender, senderCreatedAt, enqueuedAt: at, receivedAt } = row
    if (!context.coordinator || !row.continuable || row.unavailable || senderCreatedAt === undefined
      || at === undefined || at < senderCreatedAt || at > context.now || receivedAt === undefined || receivedAt < at) return
    const member = members.get(sender)
    if (!member || member !== deliveryMemberRef(instanceId, sender, senderCreatedAt)) return
    const visible: MailLink[] = []
    for (const link of byMember.get(member) ?? []) {
      // Millisecond ties with a link change cannot establish the order across domains.
      if (at <= link.linkedAt || link.closed && at >= link.closed.at) continue
      const { handle, slot, role, revision, delegationVersion } = link
      visible.push({ ...handle, slot, role, revision, delegationVersion })
    }
    return visible.length ? visible : undefined
  }
}

/** Links are append-only. Bind a start once, not when a possibly late end arrives. */
export function observeResponsibilityRuns(state: ResponsibilityState, ctx: DeliveryContext): boolean {
  if (!ctx.coordinator) return false
  const observedAt = revision(ctx.now, 'now')
  const byKey = new Map(state.runs.map(r => [JSON.stringify([r.memberRef, r.runId]), r]))
  let changed = false
  for (const m of ctx.members) {
    if (!m.runId || (m.startedAt === undefined && m.endedAt === undefined)) continue
    const memberRef = id(m.memberRef, 'memberRef'), runId = id(m.runId, 'runId')
    const key = JSON.stringify([memberRef, runId])
    let run = byKey.get(key)
    if (!run) {
      run = { memberRef, runId }; byKey.set(key, run); state.runs.push(run)
    }
    if (run.conflict) continue
    if (m.startedAt !== undefined && !run.start) {
      const at = revision(m.startedAt, 'startedAt')
      const matches = state.links.filter(l => l.memberRef === memberRef && currentLink(l) && matchesSource(l, ctx) && l.linkedAt <= at
        && ctx.handles.some(h => same(h, l.handle)))
      run.start = { at, observedAt, ...(matches.length === 1 ? { linkIndex: state.links.indexOf(matches[0]!) } : {}) }
      changed = true
    }
    if (m.endedAt !== undefined && !run.end) {
      const at = revision(m.endedAt, 'endedAt')
      run.end = { at, observedAt, ...(m.stopReason === undefined ? {} : { stopReason: id(m.stopReason, 'stopReason') }) }
      changed = true
    }
    if ((m.startedAt !== undefined && m.startedAt !== run.start?.at)
      || (m.endedAt !== undefined && (m.endedAt !== run.end?.at || m.stopReason !== run.end.stopReason))
      || (run.start && run.end && run.end.at < run.start.at)) {
      run.conflict = true; changed = true
    }
  }
  return changed
}

export function fail(code = 'invalid-input'): never { throw new Error(code) }
export function parseHandle(input: unknown): Handle {
  const h = record(input, 'handle', ['workflowId', 'localTicketId'])
  return { workflowId: id(h.workflowId, 'workflowId'), localTicketId: id(h.localTicketId, 'localTicketId') }
}
export function same(a: Handle, b: Handle): boolean {
  return a.workflowId === b.workflowId && a.localTicketId === b.localTicketId
}
export function matchesSource(link: Link, ctx: DeliveryContext): boolean {
  return link.epoch === 'delegation' && !!link.taskSource && link.taskSource === ctx.taskSource(link.handle)
}
export function currentLink(link: Link): boolean {
  return link.epoch === 'delegation' && !link.closed
}
function delegation(input: unknown, slot: string): Delegation {
  const v = record(input, 'value', ['role', 'memberRef', 'delegationRef', 'delegationVersion', 'scopeRef'])
  const role = roles.find(r => r === v.role)
  if (!role || (role === 'owner') !== (slot === 'owner') || (role === 'coordinator') !== (slot === 'coordinator')) fail()
  return { role, memberRef: id(v.memberRef, 'memberRef'), delegationRef: id(v.delegationRef, 'delegationRef'),
    delegationVersion: id(v.delegationVersion, 'delegationVersion'), scopeRef: id(v.scopeRef, 'scopeRef') }
}

export function strict<T>(work: () => T): T {
  try { return work() } catch (error) {
    if (error instanceof ControlsError) fail()
    throw error
  }
}

const legacyReportKeys = ['exceptionId', 'actionRef', 'causeRef', 'producerRef', 'consumerRef', 'returnWhen',
  'assertionRef', 'evidenceRef', 'observation', 'result', 'versionRef']
const reportKeys = [...legacyReportKeys, 'start', 'review']
function observation(cmd: Record<string, unknown>): Observation {
  const { observation, result } = cmd
  if (observation !== 'gap' && observation !== 'supply' && observation !== 'received' && observation !== 'rechecked') fail()
  const out: Observation = { exceptionId: id(cmd.exceptionId, 'exceptionId'), actionRef: id(cmd.actionRef, 'actionRef'),
    causeRef: id(cmd.causeRef, 'causeRef'), consumerRef: id(cmd.consumerRef, 'consumerRef'), assertionRef: id(cmd.assertionRef, 'assertionRef'),
    evidenceRef: id(cmd.evidenceRef, 'evidenceRef'), observation }
  if (cmd.producerRef !== undefined) out.producerRef = id(cmd.producerRef, 'producerRef')
  if (cmd.returnWhen !== undefined) {
    const event = record(cmd.returnWhen, 'event', ['kind', 'ref'])
    out.returnWhen = { kind: id(event.kind, 'kind'), ref: id(event.ref, 'ref') }
  }
  if (cmd.review !== undefined) {
    const v = record(cmd.review, 'review', ['comparisonRef', 'axisRef', 'causeRef', 'impactRef', 'dispositionRef'])
    out.review = { comparisonRef: id(v.comparisonRef, 'comparisonRef'), axisRef: id(v.axisRef, 'axisRef'),
      causeRef: id(v.causeRef, 'causeRef'), impactRef: id(v.impactRef, 'impactRef'), dispositionRef: id(v.dispositionRef, 'dispositionRef') }
  }
  if (cmd.start !== undefined) {
    if (observation !== 'gap' || !out.producerRef || !out.returnWhen) fail()
    const s = record(cmd.start, 'start', ['slot', 'revision', 'runId', 'eventRef'])
    out.start = { slot: id(s.slot, 'slot'), revision: capacity(s.revision, 'revision'),
      runId: id(s.runId, 'runId'), eventRef: id(s.eventRef, 'eventRef') }
  }
  if (observation === 'rechecked') {
    if (result !== 'passed' && result !== 'failed') fail()
    out.result = result; out.versionRef = id(cmd.versionRef, 'versionRef')
  } else if (result !== undefined || cmd.versionRef !== undefined) fail()
  return out
}
function basis(r: Observation): string { return JSON.stringify([r.actionRef, r.causeRef, r.consumerRef, r.assertionRef]) }
function validateReports(input: unknown, schema: number, leadRef?: string): void {
  const series = new Map<string, { basis: string; revision: number }>()
  const ids = new Set<string>(), facts = new Set<string>(), evidence = new Set<string>()
  for (const item of array(input, 'reports')) {
    const r = record(item, 'report', [...(schema === 1 ? legacyReportKeys : [...reportKeys, 'leadRecheck']), 'revision', 'authorRef', 'at', 'activeRunId'])
    if (r.activeRunId !== undefined) {
      if (!r.producerRef || r.observation !== 'gap') fail()
      id(r.activeRunId, 'activeRunId')
    }
    id(r.authorRef, 'authorRef'); revision(r.at, 'at')
    if (r.start !== undefined && leadRef !== undefined && r.authorRef !== leadRef) fail()
    if (r.leadRecheck !== undefined && (r.leadRecheck !== true || r.observation !== 'rechecked'
      || r.authorRef !== r.consumerRef || leadRef !== undefined && r.authorRef !== leadRef)) fail()
    const data = observation(r), previous = series.get(data.exceptionId), key = basis(data)
    const fact = JSON.stringify(data), ref = JSON.stringify([data.exceptionId, data.evidenceRef])
    if (facts.has(fact) || (data.observation === 'rechecked' && evidence.has(ref))) fail()
    facts.add(fact); evidence.add(ref)
    if (previous ? previous.basis !== key : ids.has(key)) fail()
    const rev = capacity(r.revision, 'revision')
    if (rev !== (previous?.revision ?? 0) + 1) fail()
    ids.add(key); series.set(data.exceptionId, { basis: key, revision: rev })
  }
}
function report(ctx: DeliveryContext, link: Link, cmd: Record<string, unknown>) {
  const data = observation(cmd)
  const series = link.reports.filter(r => r.exceptionId === data.exceptionId)
  const last = series.at(-1), rev = last?.revision ?? 0
  // New reports must have an in-scope recheck path. This runs after replay:
  // legacy receipts remain recoverable, but another member's link is not a grant.
  const legacyLeadCheck = last && ctx.coordinator && data.observation === 'rechecked'
    && data.consumerRef === ctx.actorRef && last.consumerRef === ctx.actorRef
  if (data.consumerRef !== link.memberRef && !legacyLeadCheck) fail('access-denied')
  if (revision(cmd.expectedExceptionRevision, 'expectedExceptionRevision') !== rev) fail('revision-conflict')
  if (link.reports.some(r => (r.exceptionId === data.exceptionId) !== (basis(r) === basis(data)))) fail('revision-conflict')
  // Repeating a fact (even under a new operation id) is not new evidence.
  const repeated = series.some(r => JSON.stringify(observation({ ...r })) === JSON.stringify(data))
  if (repeated) return { revision: link.revision, changed: false, exceptionRevision: rev }
  if (data.observation === 'rechecked' && series.some(r => r.evidenceRef === data.evidenceRef)) fail('revision-conflict')
  const next = increment(rev)
  const producer = data.observation === 'gap' && ctx.coordinator ? ctx.members.find(m => m.memberRef === data.producerRef) : undefined
  const activeRunId = producer?.running && producer.endedAt === undefined ? producer.runId : undefined
  link.reports.push({ ...data, authorRef: id(ctx.actorRef, 'actorRef'), at: revision(ctx.now, 'now'), revision: next,
    ...(ctx.coordinator && data.observation === 'rechecked' && { leadRecheck: true }),
    ...(activeRunId ? { activeRunId: id(activeRunId, 'runId') } : {}) })
  return { revision: link.revision, changed: true, exceptionRevision: next }
}

const baseKeys = ['action', 'operationId', 'handle', 'slot', 'expectedRevision']
function targetSlot(state: ResponsibilityState, ctx: DeliveryContext, cmd: Record<string, unknown>) {
  const handle = parseHandle(cmd.handle), slot = id(cmd.slot, 'slot')
  const h = ctx.handles.find(item => same(item, handle))
  const proposal = proposalKeys(cmd.action)
  if (!h || (!ctx.coordinator && cmd.action !== 'report' && !proposal)) fail('access-denied')
  const taskSource = ctx.taskSource(h)
  if (!taskSource) fail('access-denied')
  const previous = state.links.filter(l => same(l.handle, h) && l.taskSource === taskSource && l.slot === slot).at(-1)
  const current = previous?.closed ? undefined : previous
  if (!ctx.coordinator && current?.memberRef !== ctx.actorRef) fail('access-denied')
  if (cmd.action === 'report' || proposal) {
    if (!current) fail('access-denied')
    if (proposal) authorizeProposal(current, ctx, cmd)
    else if ((cmd.start !== undefined && !ctx.coordinator)
      || (cmd.observation === 'rechecked' && cmd.consumerRef !== ctx.actorRef)) fail('access-denied')
    if (revision(cmd.expectedRevision, 'expectedRevision') !== current.revision) fail('revision-conflict')
  }
  return { handle, taskSource, slot, previous, current }
}

/** A replay skips changeResponsibility, but must not skip current member authorization. */
export function assertReportScope(state: ResponsibilityState, ctx: DeliveryContext, request: unknown): void {
  strict(() => {
    const { action } = record(request, 'request')
    const keys = action === 'report' ? [...reportKeys, 'expectedExceptionRevision'] : proposalKeys(action)
    if (!keys) fail()
    const cmd = record(request, 'request', [...baseKeys, ...keys])
    targetSlot(state, ctx, cmd)
  })
}

export function changeResponsibility(state: ResponsibilityState, ctx: DeliveryContext, request: unknown): unknown {
  return strict(() => {
    const { action } = record(request, 'request')
    const proposal = proposalKeys(action)
    if (!proposal && action !== 'link' && action !== 'supersede' && action !== 'end' && action !== 'report') fail()
    const extras = action === 'report' ? [...reportKeys, 'expectedExceptionRevision']
      : proposal ?? (action === 'link' ? ['value'] : action === 'end' ? ['expectedDelegationVersion'] : ['expectedDelegationVersion', 'value'])
    const cmd = record(request, 'request', [...baseKeys, ...extras])
    id(cmd.operationId, 'operationId')
    const { handle, taskSource, slot, previous, current } = targetSlot(state, ctx, cmd)
    if (action === 'report') return report(ctx, current!, cmd)
    if (proposal) return changeProposal(current!, ctx, cmd)
    const expected = previous?.closed?.action === 'end' ? increment(previous.revision) : previous?.revision ?? 0
    if (revision(cmd.expectedRevision, 'expectedRevision') !== expected || (action === 'link') !== !current) fail('revision-conflict')
    if (current && id(cmd.expectedDelegationVersion, 'expectedDelegationVersion') !== current.delegationVersion) fail('revision-conflict')
    const next = increment(expected), at = revision(ctx.now, 'now'), authorRef = id(ctx.actorRef, 'actorRef')
    const value = action === 'end' ? undefined : delegation(cmd.value, slot)
    if (value && ctx.members.filter(m => m.memberRef === value.memberRef).length !== 1) fail('access-denied')
    if (current && value && value.memberRef === current.memberRef && value.role === current.role
      && value.scopeRef === current.scopeRef && value.delegationRef === current.delegationRef
      && value.delegationVersion === current.delegationVersion) return { revision: expected, changed: false }
    if (current && (action === 'supersede' || action === 'end')) current.closed = { action, at, authorRef }
    if (value) state.links.push({ ...value, handle, taskSource, epoch: 'delegation', slot, revision: next, authorRef, linkedAt: at, reports: [] })
    return { revision: next, changed: true }
  })
}

function validateRuns(input: unknown, links: Link[]): void {
  const seen = new Set<string>()
  for (const item of array(input, 'runs')) {
    const r = record(item, 'run', ['memberRef', 'runId', 'start', 'end', 'conflict'])
    const key = JSON.stringify([id(r.memberRef, 'memberRef'), id(r.runId, 'runId')])
    if (seen.has(key) || (!r.start && !r.end) || (r.conflict !== undefined && r.conflict !== true)) fail()
    seen.add(key)
    let startedAt: number | undefined
    for (const side of ['start', 'end']) if (r[side] !== undefined) {
      const edge = record(r[side], side, side === 'start' ? ['at', 'observedAt', 'linkIndex'] : ['at', 'observedAt', 'stopReason'])
      const at = revision(edge.at, 'at')
      revision(edge.observedAt, 'observedAt')
      if (side === 'start') startedAt = at
      else if (startedAt !== undefined && at < startedAt && !r.conflict) fail()
      if (edge.stopReason !== undefined) id(edge.stopReason, 'stopReason')
      if (edge.linkIndex !== undefined) {
        const link = links[revision(edge.linkIndex, 'linkIndex')]
        if (!link || link.memberRef !== r.memberRef || link.linkedAt > at) fail()
      }
    }
  }
}

/** Validate transitions as well as shape: a supersede must have exactly one successor. */
export function validateResponsibilities(input: unknown, schema = 2, leadRef?: string): input is ResponsibilityState {
  try {
    if (schema !== 1 && schema !== 2) return false
    const state = record(input, 'state', ['links', 'runs'])
    const slots = new Map<string, { next: number | null; required: boolean }>()
    for (const item of array(state.links, 'links')) {
      const l = record(item, 'link', ['handle', 'slot', 'epoch', 'revision', 'linkedAt', 'authorRef', 'closed',
        'role', 'memberRef', 'delegationRef', 'delegationVersion', 'scopeRef', 'reports', ...(schema === 2 ? ['proposals', 'taskSource'] : [])])
      validateReports(l.reports, schema, leadRef)
      const slot = id(l.slot, 'slot')
      if (l.epoch === 'delegation' ? schema !== 2 : !Number.isSafeInteger(l.epoch) || Object.is(l.epoch, -0)) fail()
      if (l.taskSource !== undefined && (l.epoch !== 'delegation' || !/^[a-f0-9]{64}$/u.test(id(l.taskSource, 'taskSource')))) fail()
      const key = JSON.stringify([parseHandle(l.handle), l.epoch, l.taskSource, slot])
      const expected = slots.get(key)
      const rev = capacity(l.revision, 'revision')
      if (rev !== (expected ? expected.next : 1)) fail()
      revision(l.linkedAt, 'linkedAt'); id(l.authorRef, 'authorRef')
      const { role, memberRef, delegationRef, delegationVersion, scopeRef } = l
      delegation({ role, memberRef, delegationRef, delegationVersion, scopeRef }, slot)
      validateProposals(l as unknown as Link, leadRef)
      if (l.closed === undefined) { slots.set(key, { next: null, required: false }); continue }
      const c = record(l.closed, 'closed', ['action', 'authorRef', 'at'])
      if (c.action !== 'end' && c.action !== 'supersede') fail()
      id(c.authorRef, 'authorRef'); revision(c.at, 'at')
      slots.set(key, { next: rev + (c.action === 'end' ? 2 : 1), required: c.action === 'supersede' })
    }
    validateRuns(state.runs, state.links as Link[])
    return ![...slots.values()].some(s => s.required)
  } catch { return false }
}
