import { createHash, randomUUID } from 'node:crypto'
import { archiveRevisions, latest, key, parseArchiveReceipt } from './delivery-archive-state.js'
import { inboxGrants, requireInboxGrants, type InboxAuthority } from './inbox-settings.js'
import { DELIVERY_RIGHTS as rights, DELIVERY_LEGACY_RIGHTS as legacyRights, parseDeliveryPolicy, type DeliveryPolicyView } from './remote-contract.js'
import { isDeepStrictEqual } from 'node:util'
import { canonicalJson, MODEL_RECEIPT_LIMIT } from './model-output.js'
import { emptyResponsibilities, validateResponsibilities, type ResponsibilityState } from './delivery-responsibility.js'
import { emptyInbox, validateInbox, type InboxState, type InboxUpdate } from './delivery-inbox.js'
import { emptyReminders, validateReminders, type ReminderState } from './delivery-reminders.js'
import { ControlsError, array, boolean, capacity, freeze, id, increment, invalid, record, revision } from './validation.js'
import { immutableDocumentParser, registerVersionedTable, versionedTableProof, type VersionedStorage, type VersionedTable } from './versioned-storage.js'

export interface DeliveryOwner {
  readonly workspaceId: string
  readonly ownerSessionId: string
  readonly ownerCreatedAt: number
}
export interface DeliveryIdentity extends DeliveryOwner {
  readonly instrumentInstanceId: string
  readonly leadRef: string
}

function digest(value: unknown): string {
  return createHash('sha256').update(canonicalJson(value)).digest('hex')
}

export function deliveryKey(owner: DeliveryOwner): string {
  return digest([id(owner.workspaceId, 'workspaceId'), id(owner.ownerSessionId, 'ownerSessionId'), revision(owner.ownerCreatedAt, 'ownerCreatedAt')])
}

export type DeliveryRight = typeof rights[number]
export type DeliverySubject = 'lead' | 'operator' | 'member'
export type DeliveryGrants = Readonly<Record<DeliverySubject, readonly DeliveryRight[]>>
interface Settings {
  readonly enabled: boolean
  readonly leadRef: string
  readonly grants: DeliveryGrants
  readonly level: 'L0' | 'L1'
}
type PolicyStamp = Pick<DeliveryPolicyView, 'source' | 'revision'> & { readonly stamp: string }
type Boundaries = Readonly<Record<'lead' | 'operator', number>>
type Selection = PolicyStamp & Pick<DeliveryPolicyView, 'policy' | 'workspaceId'> & { readonly lastDenied: Boundaries & { readonly routeLead: number } }
type Workspace = InboxAuthority & { readonly delivery?: Selection }
export interface DeliveryGrant extends Settings {
  readonly grantRevision: number
  readonly inherited?: PolicyStamp
  readonly historyStart?: Boundaries
  /** Lead-only fallback is continuous for takeover, not ordinary history. */
  readonly routeStart?: number
  /** First permitted interval index: several cuts can share a sequence. */
  readonly carryStart?: Boundaries
}
export interface DeliveryConfiguration extends Settings {
  readonly expectedGrantRevision: number
  readonly operationId: string
  readonly carryRefs: readonly string[]
}

function distinctIds(value: unknown, label: string): string[] {
  const values = array(value, label).map(item => id(item, label))
  if (new Set(values).size !== values.length) invalid('duplicate ' + label)
  return values.sort()
}

function settings(r: Record<string, unknown>, schema: DeliveryDocument['schemaVersion'] = 2): Settings {
  const policy = parseDeliveryPolicy({ enabled: r.enabled, level: r.level, grants: r.grants })
  if (schema === 1 && Object.values(policy.grants).some(list => list.some(right => !legacyRights.some(old => old === right)))) {
    invalid('invalid legacy delivery permissions')
  }
  return { ...policy, leadRef: id(r.leadRef, 'leadRef') }
}

const settingKeys = ['enabled', 'leadRef', 'grants', 'level']
export function parseDeliveryConfiguration(value: unknown): DeliveryConfiguration {
  const r = record(value, 'delivery configuration', [...settingKeys, 'expectedGrantRevision', 'operationId', 'carryRefs'])
  const carryRefs = r.carryRefs === undefined ? [] : distinctIds(r.carryRefs, 'carry reference')
  if (carryRefs.length && !r.enabled) invalid('disabled grants cannot carry references')
  return freeze({ ...settings(r), expectedGrantRevision: revision(r.expectedGrantRevision, 'expectedGrantRevision'),
    operationId: id(r.operationId, 'operationId'), carryRefs })
}

export interface DeliveryInterval {
  readonly startSeq: number
  readonly endSeq: number | null
  readonly carryRefs: readonly string[]
}
interface Operation {
  readonly operationId: string
  readonly actorHash: string
  readonly commandHash: string
  readonly appliedRevision: number
  readonly grantRevision: number
  readonly configHash: string | null
  readonly receipt: unknown
}
interface Domains {
  readonly responsibility: ResponsibilityState
  readonly inbox: InboxState
  readonly reminders: ReminderState
}
export type TakeoverRange = { readonly from: number; readonly end: number | null }
interface ReceiverRoute {
  readonly epoch: string
  readonly revision: number
  readonly ranges: readonly TakeoverRange[]
  readonly proof: string
}
export interface DeliveryDocument extends Domains {
  readonly route?: ReceiverRoute
  readonly schemaVersion: 1 | 2
  readonly identity: DeliveryIdentity
  readonly revision: number
  readonly observationRevision: number
  readonly grant: DeliveryGrant
  readonly intervals: readonly DeliveryInterval[]
  readonly operations: readonly Operation[]
}
type Storage = VersionedStorage<DeliveryDocument>
type Guard = () => void
interface Result {
  readonly document: DeliveryDocument
  readonly appliedRevision: number
  readonly replayed: boolean
  readonly receipt: unknown
}

function parseIdentity(value: unknown): DeliveryIdentity {
  const r = record(value, 'delivery identity', ['workspaceId', 'ownerSessionId', 'ownerCreatedAt', 'instrumentInstanceId', 'leadRef'])
  return { workspaceId: id(r.workspaceId, 'workspaceId'), ownerSessionId: id(r.ownerSessionId, 'ownerSessionId'),
    ownerCreatedAt: revision(r.ownerCreatedAt, 'ownerCreatedAt'), instrumentInstanceId: id(r.instrumentInstanceId, 'instrumentInstanceId'),
    leadRef: id(r.leadRef, 'leadRef') }
}

function parseRefs(value: unknown): string[] {
  const refs = distinctIds(value, 'verified carry reference')
  if (refs.some(ref => !/^[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{43}$/u.test(ref))) invalid('invalid carry version')
  return refs
}

function parseIntervals(value: unknown, enabled: boolean): DeliveryInterval[] {
  let bound: number | null = 0
  const intervals = array(value, 'intervals').map(item => {
    const r = record(item, 'interval', ['startSeq', 'endSeq', 'carryRefs'])
    const startSeq = revision(r.startSeq, 'startSeq')
    const endSeq = r.endSeq === null ? null : revision(r.endSeq, 'endSeq')
    if (bound === null || startSeq < bound || (endSeq !== null && endSeq < startSeq)) invalid('invalid delivery cut')
    bound = endSeq
    return { startSeq, endSeq, carryRefs: parseRefs(r.carryRefs) }
  })
  if ((intervals.at(-1)?.endSeq === null) !== enabled) invalid('delivery cut does not match grant')
  return intervals
}

function routeFor(identity: DeliveryIdentity, epoch: string, version: number, ranges: readonly TakeoverRange[]): ReceiverRoute {
  return { epoch, revision: version, ranges, proof: digest([identity, epoch, version, ranges]) }
}
function parseRoute(value: unknown, identity: DeliveryIdentity) {
  const r = record(value, 'receiver route', ['epoch', 'revision', 'ranges', 'proof'])
  let bound: number | null = 0
  const ranges = array(r.ranges, 'receiver ranges').map(value => {
    const range = record(value, 'receiver range', ['from', 'end'])
    const from = revision(range.from, 'from'), end = range.end === null ? null : revision(range.end, 'end')
    if (bound === null || from < bound || end !== null && end < from) invalid('invalid takeover cut')
    bound = end
    return { from, end }
  })
  const route = routeFor(identity, id(r.epoch, 'epoch'), revision(r.revision, 'revision'), ranges)
  if (!route.revision || !ranges.length || route.proof !== r.proof) invalid('invalid receiver route')
  return route
}

function hash(value: unknown) {
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/u.test(value)) invalid('invalid delivery digest')
  return value
}

/** Whitelist only replay metadata. In particular an inbox refresh, raw request or
 * exception text can never become part of an operation tombstone. */
function parseReceipt(value: unknown, operationId: string, schema: DeliveryDocument['schemaVersion']) {
  const r = record(value, 'receipt')
  if (r.kind === undefined) {
    const fields = ['revision', 'exceptionRevision', 'changed']
    if (schema === 2 && r.exceptionRevision !== undefined) fields.push('proposalRevision')
    record(r, 'responsibility receipt', fields)
    return { revision: revision(r.revision, 'slot revision'), changed: boolean(r.changed, 'changed'),
      ...(r.proposalRevision === undefined ? {} : { proposalRevision: capacity(r.proposalRevision, 'proposal revision') }),
      ...(r.exceptionRevision === undefined ? {} : { exceptionRevision: revision(r.exceptionRevision, 'exception revision') }) }
  }
  if (schema === 2 && (r.action === 'focus' || r.action === 'unfocus')) {
    record(r, 'bookmark receipt', ['schemaVersion', 'representationVersion', 'kind', 'action', 'operationId', 'changed', 'focusKey'])
    if (r.action === 'focus' ? typeof r.focusKey !== 'string' || !/^[A-Za-z0-9_-]{43}$/u.test(r.focusKey) : 'focusKey' in r)
      invalid('invalid bookmark identity')
    if (r.schemaVersion !== 2 || r.representationVersion !== 2 || r.kind !== 'receipt' || r.operationId !== operationId)
      invalid('invalid bookmark receipt')
    return { action: r.action, operationId, kind: 'receipt', schemaVersion: 2, representationVersion: 2,
      ...(r.action === 'focus' && { focusKey: r.focusKey }), changed: boolean(r.changed, 'changed') }
  }
  if (schema === 2 && typeof r.action === 'string' && r.action.startsWith('archive')) return parseArchiveReceipt(r, operationId)
  record(r, 'inbox receipt', ['schemaVersion', 'representationVersion', 'kind', 'action', 'operationId', 'results'])
  if (r.schemaVersion !== 2 || r.representationVersion !== 2 || r.kind !== 'receipt' || r.action !== 'update'
    || r.operationId !== operationId) invalid('invalid inbox receipt')
  const ids = new Set<string>()
  const results = array(r.results, 'results').map(item => {
    const e = record(item, 'inbox result', ['itemId', 'version', 'stateRevision', 'status'])
    const itemId = id(e.itemId, 'itemId'), version = id(e.version, 'version')
    if (ids.has(itemId) || !/^[A-Za-z0-9_-]{43}$/u.test(itemId) || !/^[A-Za-z0-9_-]{43}$/u.test(version)
      || typeof e.status !== 'string' || !['applied', 'conflict', 'unchanged'].includes(e.status)) invalid('invalid inbox result')
    ids.add(itemId)
    return { itemId, version, stateRevision: revision(e.stateRevision, 'stateRevision'), status: e.status }
  })
  const receipt = { schemaVersion: 2, representationVersion: 2, kind: 'receipt', action: 'update', operationId, results }
  if (!results.length || Buffer.byteLength(JSON.stringify(receipt)) > MODEL_RECEIPT_LIMIT) invalid('invalid receipt size')
  return receipt
}

/** Validate new projections against the same append-only operation stream as dispositions. */
function checkInboxHistory(inbox: InboxState, operations: Operation[], leadRef: string) {
  let focus: string | undefined, enabled: string | undefined
  const batches = new Map(inbox.archive?.batches.map(batch => [batch.batchId, batch]))
  const previews = new Set<string>()
  const totals = new Map<string, { applied: number; conflicts: number }>()
  const operator = digest('operator:' + leadRef)
  const byId = new Map(operations.map(op => [op.operationId, op]))
  for (const batch of batches.values()) {
    const origin = byId.get(batch.operationId)
    if (!origin) invalid('missing batch origin')
    if (batch.mode === 'auto') {
      if ((origin.receipt as InboxUpdate)?.action !== 'update') invalid('missing automatic trigger')
      continue
    }
    for (const row of batch.rows) {
      if (!row.operationId) continue
      const op = byId.get(row.operationId)
      const receipt = op?.receipt as Record<string, unknown> | undefined
      if (!op || op.appliedRevision <= origin.appliedRevision || receipt?.action !== 'archiveCommit'
        || receipt.batchId !== batch.batchId) invalid('missing archive confirmation')
      const count = totals.get(op.operationId) ?? { applied: 0, conflicts: 0 }
      if (row.status === 'applied') count.applied++
      else count.conflicts++
      totals.set(op.operationId, count)
    }
  }
  const progress = new Map<string, { applied: number; conflicts: number }>()
  for (const op of operations) {
    const r = op.receipt as Record<string, unknown> | null
    if (!r || typeof r.action !== 'string') continue
    if (r.action === 'focus' || r.action === 'unfocus') {
      const next = r.focusKey as string | undefined
      if (r.changed !== (focus !== next)) invalid('inconsistent bookmark')
      focus = next
    } else if (r.action.startsWith('archive')) {
      if (op.actorHash !== operator) invalid('operator receipt required')
      if (r.action === 'archiveAuto') {
        enabled = r.enabled ? r.scope as string : undefined
        continue
      }
      const batch = batches.get(String(r.batchId))
      if (!batch || batch.mode !== r.mode || batch.reason !== r.reason || batch.rows.length !== r.total)
        invalid('unmatched archive batch')
      if (r.action === 'archivePreview') {
        if (batch.operationId !== op.operationId || batch.rows.filter(row => row.status === 'protected').length !== r.protected)
          invalid('inconsistent preview')
        previews.add(batch.batchId)
      } else {
        const delta = totals.get(op.operationId)
        const count = progress.get(batch.batchId) ?? { applied: 0, conflicts: 0 }
        count.applied += delta?.applied ?? 0
        count.conflicts += delta?.conflicts ?? 0
        if (r.applied !== count.applied || r.conflicts !== count.conflicts) invalid('inconsistent archive progress')
        progress.set(batch.batchId, count)
      }
    }
  }
  for (const batch of batches.values()) if (batch.mode !== 'auto' && !previews.has(batch.batchId)) invalid('missing preview')
  if (focus !== inbox.focus || enabled !== inbox.archive?.enabledFor) invalid('inconsistent inbox selection')
}

function parseOperations(value: unknown, doc: Omit<DeliveryDocument, keyof Domains | 'operations'>, inbox: InboxState,
  responsibility: ResponsibilityState): Operation[] {
  const seen = new Set<string>()
  const dispositions = new Map<string, number>()
  // Archive and restore advance the same CAS clock without manufacturing a disposition.
  const clocks = new Map<string, number>()
  const archived = new Map<string, ReturnType<typeof archiveRevisions>>()
  for (const event of inbox.archive ? archiveRevisions(inbox.archive) : []) {
    const events = archived.get(event.operationId) ?? []
    events.push(event)
    archived.set(event.operationId, events)
  }
  const advance = (key: string, next: number) => {
    if ((clocks.get(key) ?? 0) + 1 !== next) invalid('broken disposition revision')
    clocks.set(key, next)
  }
  // Each proposal event has one operation. Tuples can repeat across slots and
  // exceptions, so compare counts without copying identifying data into receipts.
  const proposals = new Map<string, number>()
  for (const link of responsibility.links) for (const event of link.proposals ?? []) {
    const key = JSON.stringify([link.revision, event.exceptionRevision, event.revision])
    proposals.set(key, (proposals.get(key) ?? 0) + 1)
  }
  let applied = 0, grantRevision = 0, config: string | null = null
  const operations = array(value, 'operations').map(item => {
    const r = record(item, 'delivery operation', ['operationId', 'actorHash', 'commandHash', 'appliedRevision', 'grantRevision', 'configHash', 'receipt'])
    const operationId = id(r.operationId, 'operationId')
    const next = revision(r.appliedRevision, 'appliedRevision')
    if (seen.has(operationId) || next <= applied || next > doc.revision) invalid('inconsistent operation revision')
    seen.add(operationId)
    applied = next
    const configHash = r.configHash === null ? null : hash(r.configHash)
    if (configHash !== null) { config = configHash; grantRevision++ }
    if ((!grantRevision && !doc.route) || r.grantRevision !== grantRevision || (configHash !== null && r.receipt !== null)) invalid('inconsistent delivery operation')
    const receipt = configHash === null ? parseReceipt(r.receipt, operationId, doc.schemaVersion) : null
    if (!grantRevision && (!receipt || !('action' in receipt) || !['focus', 'unfocus', 'update'].includes(receipt.action)))
      invalid('invalid workspace inbox operation')
    if (receipt && 'proposalRevision' in receipt) {
      const key = JSON.stringify([receipt.revision, receipt.exceptionRevision, receipt.proposalRevision])
      const count = proposals.get(key)
      if (!count || !receipt.changed) invalid('unmatched proposal receipt')
      if (count === 1) proposals.delete(key)
      else proposals.set(key, count - 1)
    }
    if (receipt && 'results' in receipt) {
      for (const item of receipt.results) {
        if (item.status !== 'applied') continue
        const key = item.itemId + '.' + item.version
        advance(key, item.stateRevision)
        dispositions.set(key, item.stateRevision)
      }
    }
    const events = archived.get(operationId)
    if (events) {
      if (!receipt || !('action' in receipt) || !['update', 'archiveCommit'].includes(receipt.action)) invalid('invalid archive event')
      for (const event of events) advance(event.itemId + '.' + event.version, event.stateRevision)
      archived.delete(operationId)
    }
    return { operationId, actorHash: hash(r.actorHash), commandHash: hash(r.commandHash), appliedRevision: next, grantRevision, configHash, receipt }
  })
  if (archived.size) invalid('missing archive receipt')
  checkInboxHistory(inbox, operations, doc.identity.leadRef)
  if (proposals.size) invalid('missing proposal receipt')
  if (dispositions.size !== inbox.entries.length
    || inbox.entries.some(item => dispositions.get(item.itemId + '.' + item.version) !== item.stateRevision)) invalid('missing disposition')
  const original = !grantRevision && doc.route && !doc.grant.enabled && doc.grant.level === 'L0' && !doc.intervals.length
    && Object.values(doc.grant.grants).every(rights => !rights.length)
  if ((!doc.route || !doc.observationRevision) && operations[0]?.appliedRevision !== 1
    || operations.length + doc.observationRevision !== doc.revision || grantRevision !== doc.grant.grantRevision
    || (!original && config !== digest([doc.identity, doc.grant, doc.intervals]))) {
    invalid('delivery revision or grant mismatch')
  }
  return operations
}

/** Only validated, detached, deeply frozen rows may be reused on a hot read. */
export const parseDeliveryDocument = immutableDocumentParser((value: unknown): DeliveryDocument => {
  try {
    const r = record(value, 'delivery', ['schemaVersion', 'identity', 'revision', 'observationRevision', 'grant', 'intervals', 'operations',
      'responsibility', 'inbox', 'reminders', 'route'])
    const identity = parseIdentity(r.identity)
    const g = record(r.grant, 'grant', [...settingKeys, 'grantRevision', 'inherited', 'historyStart', 'carryStart', 'routeStart'])
    const { schemaVersion } = r
    if (schemaVersion !== 1 && schemaVersion !== 2) invalid('invalid delivery version')
    const grant: DeliveryGrant = { ...settings(g, schemaVersion), grantRevision: revision(g.grantRevision, 'grantRevision'),
      ...(g.inherited !== undefined && { inherited: policyStamp(g.inherited) }),
      ...(g.historyStart !== undefined && { historyStart: boundaries(g.historyStart) }),
      ...(g.routeStart !== undefined && { routeStart: revision(g.routeStart, 'route start') }),
      ...(g.carryStart !== undefined && { carryStart: boundaries(g.carryStart) }) }
    if (!!grant.historyStart !== (grant.routeStart !== undefined) || !!grant.historyStart !== !!grant.carryStart
      || grant.inherited && !grant.historyStart
      || grant.historyStart && (schemaVersion !== 2 || !grant.grantRevision)) invalid('invalid inherited grant')
    if (identity.leadRef !== grant.leadRef || !validateResponsibilities(r.responsibility, schemaVersion, identity.leadRef)
      || !validateInbox(r.inbox) || !validateReminders(r.reminders, schemaVersion)) invalid('invalid delivery document')
    if (schemaVersion === 1 && (r.inbox.focus || r.inbox.archive)) invalid('legacy inbox extension')
    const doc: Omit<DeliveryDocument, keyof Domains | 'operations'> = {
      schemaVersion, identity, revision: revision(r.revision, 'revision'), grant,
      ...(r.route === undefined ? {} : { route: parseRoute(r.route, identity) }),
      observationRevision: revision(r.observationRevision, 'observationRevision'), intervals: parseIntervals(r.intervals, grant.enabled) }
    return freeze({ ...doc, operations: parseOperations(r.operations, doc, r.inbox, r.responsibility),
      responsibility: structuredClone(r.responsibility),
      inbox: structuredClone(r.inbox), reminders: structuredClone(r.reminders) })
  } catch { throw new ControlsError('invalid-state', 'Invalid delivery document. Reopen and verify the stored row.') }
})

function matches(actual: DeliveryIdentity, owner: DeliveryOwner | DeliveryIdentity) {
  if (actual.workspaceId !== owner.workspaceId || actual.ownerSessionId !== owner.ownerSessionId
    || actual.ownerCreatedAt !== owner.ownerCreatedAt) return false
  if (!('instrumentInstanceId' in owner) && !('leadRef' in owner)) return true
  return 'instrumentInstanceId' in owner && 'leadRef' in owner
    && actual.instrumentInstanceId === owner.instrumentInstanceId && actual.leadRef === owner.leadRef
}

/** A recreated, rolled-back or lost settings row cannot revive a receiver. */
export function verifyReceiver(doc: DeliveryDocument, workspace?: InboxAuthority) {
  if (doc.route && (doc.route.epoch !== workspace?.epoch || doc.route.revision > workspace.revision)) denied()
}

function boundaries(value: unknown): Boundaries {
  const row = record(value, 'delivery boundaries', ['lead', 'operator'])
  return { lead: revision(row.lead, 'lead boundary'), operator: revision(row.operator, 'operator boundary') }
}

function policyStamp(value: unknown): PolicyStamp {
  const row = record(value, 'delivery policy stamp', ['stamp', 'source', 'revision'])
  const { source } = row
  if (source !== 'none' && source !== 'global' && source !== 'workspace') denied()
  const stamp = id(row.stamp, 'stamp'), version = revision(row.revision, 'policy revision')
  if (stamp === 'none') {
    if (source !== 'none') denied()
  } else {
    const changed = stamp.slice(stamp.lastIndexOf(':') + 1)
    if (stamp.lastIndexOf(':') < 1 || !/^[1-9]\d*$/u.test(changed) || Number(changed) > version) denied()
  }
  return { stamp, source, revision: version }
}

function inheritedSettings(identity: DeliveryIdentity, delivery: Selection) {
  const { source, stamp, revision, policy } = delivery
  if (delivery.workspaceId !== identity.workspaceId || (source === 'none') !== (policy === null)) denied()
  const inherited = policyStamp({ source, stamp, revision })
  const settings = policy === null ? { enabled: false, level: 'L0' as const, grants: { lead: [], operator: [], member: [] } }
    : parseDeliveryPolicy(policy)
  return { ...settings, leadRef: identity.leadRef, inherited }
}

/** A pre-inheritance configuration, including a refusal, is a session override. */
export function needsDeliverySync(doc: DeliveryDocument | undefined, delivery?: Selection): boolean {
  const prior = doc?.grant.inherited
  if (!delivery) {
    if (prior) denied()
    return false
  }
  if (doc && delivery.workspaceId !== doc.identity.workspaceId) denied()
  if (!prior) return !doc?.grant.grantRevision && (delivery.policy !== null || !!doc?.route && delivery.lastDenied.routeLead > 0)
  if (!doc) denied()
  const next = inheritedSettings(doc.identity, delivery)
  if (delivery.revision < prior.revision) denied()
  if (delivery.stamp !== prior.stamp) {
    const epoch = (stamp: string) => stamp.slice(0, stamp.lastIndexOf(':'))
    if (delivery.stamp === 'none' || prior.stamp !== 'none' && epoch(prior.stamp) !== epoch(delivery.stamp)) denied()
    if (Number(delivery.stamp.slice(delivery.stamp.lastIndexOf(':') + 1)) <= prior.revision) denied()
    return true
  }
  // An unchanged pre-cutover row must still match its legacy policy exactly.
  // A new inheritance cut can carry only the mailbox subset of that policy.
  const { grant } = doc
  const matches = isDeepStrictEqual(grant.grants, next.grants) || isDeepStrictEqual(grant.grants, inboxGrants(next.grants))
  if (prior.source !== delivery.source || grant.enabled !== next.enabled || grant.level !== next.level
    || !matches) denied()
  return false
}

export function verifyDeliveryPolicy(doc: DeliveryDocument, delivery?: Selection) {
  if (needsDeliverySync(doc, delivery)) denied()
}

/** Synchronous declaration hint only. Pending or uncertain storage is never a grant. */
export function readDeliveryGrant(table: VersionedTable<DeliveryDocument>, owner: DeliveryOwner | DeliveryIdentity, workspace?: Workspace): DeliveryGrant | undefined {
  try {
    const key = deliveryKey(owner)
    registerVersionedTable(table)
    if (!versionedTableProof(table, key)) return
    const doc = parseDeliveryDocument(table.get(key))
    verifyReceiver(doc, workspace)
    verifyDeliveryPolicy(doc, workspace?.delivery)
    if (matches(doc.identity, owner)) return effectiveGrant(doc)
  } catch { /* Fail closed. The authorized read reports the fault. */ }
}

export async function readDelivery(storage: Storage, owner: DeliveryIdentity): Promise<DeliveryDocument> {
  const identity = parseIdentity(owner)
  const raw = await storage.read()
  if (raw === undefined) return freeze({ schemaVersion: 2, identity, revision: 0, observationRevision: 0,
    grant: { enabled: false, leadRef: identity.leadRef, level: 'L0', grantRevision: 0, grants: { lead: [], operator: [], member: [] } },
    intervals: [], operations: [], responsibility: emptyResponsibilities(), inbox: emptyInbox(), reminders: emptyReminders() })
  const doc = parseDeliveryDocument(raw)
  if (!matches(doc.identity, identity)) throw new ControlsError('association-conflict', 'Delivery instance changed.')
  return doc
}

/** A verified receiver cut, never a read or a missing/invalid row, activates the
 * default lead rights. Explicit user grants (including refusals) always win. */
export function effectiveGrant(doc: DeliveryDocument): DeliveryGrant {
  if (!doc.route || !unconfigured(doc.grant)) return doc.grant
  return { ...doc.grant, enabled: true, grants: { lead: ['inboxBody', 'inboxUpdate'], operator: [], member: [] } }
}
function unconfigured(grant: DeliveryGrant) {
  return !grant.grantRevision || grant.inherited?.source === 'none'
}
export function permitsTakeover(grant: DeliveryGrant) {
  return unconfigured(grant) || grant.enabled && grant.grants.lead.includes('inboxBody') && grant.grants.lead.includes('inboxUpdate')
}

function denied(): never { throw new ControlsError('access-denied', 'Delivery grant unavailable.') }
function conflict(): never { throw new ControlsError('revision-conflict', 'Delivery changed. Read the current revision.') }

// Ordinary writes must always leave room for a batch preview, an independent
// single-item preview and a confirmation. Only recovery itself may draw on
// that reserve. A different grant cannot spend a prior scope’s preview credit.
function recoveryReserve(current: DeliveryDocument, next: DeliveryDocument) {
  const archive = next.inbox.archive
  if (!archive) return 0
  const op = next.operations.length > current.operations.length ? next.operations.at(-1) : undefined
  const receipt = op?.receipt as Record<string, unknown> | undefined
  const scope = receipt?.action === 'archiveAuto' && receipt.enabled === false ? receipt.scope
    : receipt?.mode === 'restore' ? archive.batches.find(b => b.batchId === receipt.batchId)?.scope : undefined
  const single = new Set<string>(), multiple = new Set<string>()
  if (scope) for (const batch of archive.batches) {
    if (batch.mode !== 'restore' || batch.scope !== scope) continue
    const credits = batch.rows.length === 1 ? single : multiple
    for (const row of batch.rows) if (row.status === 'ready') credits.add(key(row) + ':' + row.revision)
  }
  let units = archive.enabledFor ? 1 : 0 // disabling automation
  for (const [id, { batch, row }] of latest(archive)) {
    if (batch.mode !== 'archive' && batch.mode !== 'auto') continue
    const version = id + ':' + (row.revision + 1)
    units += 3 - Number(single.has(version)) - Number(multiple.has(version))
  }
  return units * MODEL_RECEIPT_LIMIT
}

async function commit(storage: Storage, current: DeliveryDocument, candidate: DeliveryDocument, guard?: Guard) {
  // Change format only with a real revision in the same CAS. Old readers reject
  // v2 rather than silently replacing fields they cannot understand.
  const next = parseDeliveryDocument({ ...candidate, schemaVersion: 2 })
  // Keep revocation possible even when the single-row budget is exhausted.
  const closing = current.route?.ranges.at(-1)?.end === null && next.route?.ranges.at(-1)?.end !== null
  const revoking = effectiveGrant(current).enabled && !effectiveGrant(next).enabled
  if (!closing && !revoking && Buffer.byteLength(JSON.stringify(next)) + recoveryReserve(current, next) > 16 * 1024 * 1024) {
    invalid('delivery row capacity exceeded')
  }
  guard?.()
  try {
    if (await storage.compareAndSwap(current.revision, next)) return next
  } catch { throw new ControlsError('storage-uncertain', 'Reopen delivery storage and reconcile with the original operation.') }
  return undefined
}

function nextRoute(doc: DeliveryDocument, grant: DeliveryGrant, workspace: InboxAuthority, seq: number) {
  verifyReceiver(doc, workspace)
  const { configured, revision: version, epoch } = workspace
  const ranges = [...doc.route?.ranges ?? []], last = ranges.at(-1)
  const active = configured && permitsTakeover(grant)
  if (active === (last?.end === null)) return
  if (seq < (last?.end ?? last?.from ?? 0)) conflict()
  if (active) ranges.push({ from: seq, end: null })
  else if (last) ranges[ranges.length - 1] = { ...last, end: seq }
  return routeFor(doc.identity, epoch, version, ranges)
}

/** Persist only the receiver's half-open sequence intervals. Switching to native
 * closes acquisition, not the right to recover already admitted work. */
export async function switchReceiver(storage: Storage, doc: DeliveryDocument, workspace: Workspace, seq: number, guard: Guard) {
  // A new route must checkpoint earlier withdrawals in this same write, or
  // it would be indistinguishable from a legacy receiver that missed them.
  if (workspace.delivery && firstReceiverAfterDenial(doc, workspace.delivery, workspace)) {
    await syncDeliveryPolicy(storage, doc, workspace.delivery, { seq, workspace }, guard)
    return
  }
  const route = nextRoute(doc, doc.grant, workspace, seq)
  if (!route) return
  await commit(storage, doc, { ...doc, revision: increment(doc.revision), observationRevision: increment(doc.observationRevision), route }, guard) ?? conflict()
}

interface Intent { actor: string; operationId: string; command: unknown; grantRevision?: number }
interface Update { inbox?: InboxState; receipt?: unknown }
type Change = (doc: DeliveryDocument) => Update | Promise<Update>

/** The runtime authorizes the actor, operation and target before *every* call,
 * including replay. Hash original input, never a refreshed source cut or a body. */
async function apply(storage: Storage, identity: DeliveryIdentity, intent: Intent,
  change: (doc: DeliveryDocument) => Promise<Update & Partial<Pick<DeliveryDocument, 'grant' | 'intervals' | 'route'>>>, guard?: Guard): Promise<Result> {
  const actorHash = digest(id(intent.actor, 'actor'))
  const operationId = id(intent.operationId, 'operationId')
  const expected = intent.grantRevision
  const commandHash = digest([expected === undefined ? 'configure' : 'change', intent.command])
  const current = await readDelivery(storage, identity)
  function replay(doc: DeliveryDocument): Result | undefined {
    guard?.()
    if (expected !== undefined && (!effectiveGrant(doc).enabled || expected !== doc.grant.grantRevision)) denied()
    const prior = doc.operations.find(op => op.operationId === operationId)
    if (!prior) return
    if (prior.actorHash !== actorHash || prior.commandHash !== commandHash || (expected !== undefined && prior.grantRevision !== expected)) {
      throw new ControlsError('operation-conflict', 'Operation ID already in use.')
    }
    return { document: doc, appliedRevision: prior.appliedRevision, replayed: true, receipt: prior.receipt }
  }
  const previous = replay(current)
  if (previous) return previous
  const result = await change(current)
  const grant = result.grant ?? current.grant
  const intervals = result.intervals ?? current.intervals
  const appliedRevision = increment(current.revision)
  const operation = { operationId, actorHash, commandHash, appliedRevision, grantRevision: grant.grantRevision,
    configHash: result.grant ? digest([current.identity, grant, intervals]) : null, receipt: result.receipt ?? null }
  const next = await commit(storage, current, { ...current, grant, intervals, revision: appliedRevision,
    ...(result.route && { route: result.route }),
    inbox: result.inbox ?? current.inbox,
    operations: [...current.operations, operation] }, guard)
  if (!next) return replay(await readDelivery(storage, current.identity)) ?? conflict()
  return { document: next, appliedRevision, replayed: false, receipt: next.operations.at(-1)!.receipt }
}

/** Only a continuously authorized reader retains the previous cut. Include the
 * policy's last withdrawal even if no receiver was online to observe it. */
function transition(doc: DeliveryDocument, grant: DeliveryGrant, seq: number, carryRefs: readonly string[], workspace?: Workspace, delivery?: Selection) {
  // Resetting an override must not re-grant historical evidence via old global settings.
  if (grant.inherited) grant = { ...grant, grants: inboxGrants(grant.grants) }
  let split = false
  if (grant.inherited || doc.grant.historyStart) {
    const before = doc.grant
    const follow = delivery && (before.inherited || !before.grantRevision)
    const lastSeen = before.inherited?.revision ?? 0
    const route = effectiveGrant(doc)
    const routeStart = route.enabled && route.grants.lead.includes('inboxBody')
      && !(follow && delivery.lastDenied.routeLead > lastSeen) ? before.routeStart ?? 0 : seq
    if (seq < routeStart) conflict()
    const carryStart = { lead: 0, operator: 0, ...before.carryStart }
    function boundary(subject: keyof Boundaries) {
      const previous = before.historyStart?.[subject] ?? 0
      if (seq < previous) conflict()
      const interrupted = follow && delivery.lastDenied[subject] > lastSeen
      if (!interrupted && before.enabled && before.grants[subject].includes('inboxBody')) return previous
      carryStart[subject] = doc.intervals.length
      split = true
      return seq
    }
    grant = { ...grant, historyStart: { lead: boundary('lead'), operator: boundary('operator') }, carryStart, routeStart }
  }
  const intervals = [...doc.intervals]
  const last = intervals.at(-1)
  if (last && seq < (last.endSeq ?? last.startSeq)) conflict()
  if (last?.endSeq === null && split && grant.enabled) {
    intervals[intervals.length - 1] = { ...last, endSeq: seq }
    intervals.push({ startSeq: seq, endSeq: null, carryRefs })
  } else if (last?.endSeq === null) {
    intervals[intervals.length - 1] = { ...last, endSeq: grant.enabled ? null : seq,
      carryRefs: [...new Set([...last.carryRefs, ...carryRefs])].sort() }
  } else if (grant.enabled) intervals.push({ startSeq: seq, endSeq: null, carryRefs })
  const route = workspace && nextRoute(doc, grant, workspace, seq)
  return { grant, intervals, ...(route && { route }) }
}

function firstReceiverAfterDenial(doc: DeliveryDocument, delivery: Selection, workspace?: Workspace) {
  return !doc.route && !doc.grant.grantRevision && workspace?.configured && delivery.lastDenied.routeLead > 0
}

export async function syncDeliveryPolicy(storage: Storage, doc: DeliveryDocument, delivery: Selection,
  cut: { seq: number; workspace?: Workspace }, guard: Guard): Promise<DeliveryDocument> {
  guard()
  if (!needsDeliverySync(doc, delivery) && !firstReceiverAfterDenial(doc, delivery, cut.workspace)) return doc
  const settings = inheritedSettings(doc.identity, delivery)
  const intent = { actor: 'policy', operationId: randomUUID(), command: settings.inherited }
  const result = await apply(storage, doc.identity, intent, async current => {
    if (current.revision !== doc.revision) conflict()
    const grant = { ...settings, grantRevision: increment(current.grant.grantRevision) }
    return transition(current, grant, revision(cut.seq, 'delivery cut'), [], cut.workspace, delivery)
  }, guard)
  return result.document
}

/** Operator-only; cut carries resolved item/version pairs from the authorized source. */
export async function configureDelivery(storage: Storage, identity: DeliveryIdentity, actor: string, request: unknown,
  cut: { seq: number; carryRefs?: readonly string[]; workspace?: Workspace }, guard?: Guard): Promise<Result> {
  const input = record(request, 'delivery configuration')
  if (input.inherit === true) {
    record(input, 'restore delivery policy', ['inherit', 'leadRef', 'operationId', 'expectedGrantRevision'])
    const delivery = cut.workspace?.delivery
    if (!delivery || input.leadRef !== identity.leadRef || cut.carryRefs?.length) denied()
    const expected = revision(input.expectedGrantRevision, 'expectedGrantRevision')
    const command = { ...input, policyRevision: delivery.revision }
    return apply(storage, identity, { actor, operationId: id(input.operationId, 'operationId'), command }, async doc => {
      if (expected !== doc.grant.grantRevision) conflict()
      verifyDeliveryPolicy(doc, delivery)
      const grant = { ...inheritedSettings(identity, delivery), grantRevision: increment(expected) }
      return transition(doc, grant, revision(cut.seq, 'delivery cut'), [], cut.workspace, delivery)
    }, guard)
  }
  const command = parseDeliveryConfiguration(input)
  const seq = revision(cut.seq, 'delivery cut')
  const carryRefs = parseRefs(cut.carryRefs ?? [])
  if (command.leadRef !== identity.leadRef || carryRefs.length !== command.carryRefs.length) denied()
  return apply(storage, identity, { actor, operationId: command.operationId, command }, async doc => {
    if (command.expectedGrantRevision !== doc.grant.grantRevision) conflict()
    const { enabled, level, leadRef, grants } = command
    // Accept an exact legacy configuration replay above, never a new grant.
    requireInboxGrants(grants)
    const grant = { enabled, level, leadRef, grants, grantRevision: increment(doc.grant.grantRevision) }
    return transition(doc, grant, seq, carryRefs, cut.workspace)
  }, guard)
}

export function mutateDelivery(storage: Storage, identity: DeliveryIdentity, intent: Intent & { grantRevision: number }, change: Change, guard?: Guard) {
  revision(intent.grantRevision, 'grantRevision')
  return apply(storage, identity, intent, async doc => {
    const result = await change(doc)
    record(result, 'delivery change', ['inbox', 'receipt'])
    // Historical tuple receipts remain valid in storage, never as new mutations.
    if (!('action' in record(result.receipt, 'inbox receipt'))) invalid('inbox receipt required')
    return result
  }, guard)
}

type Observation = Pick<Domains, 'reminders'> | undefined
/** Only an inbox reminder witness may advance the reminder ledger. */
export async function recordDelivery(storage: Storage, identity: DeliveryIdentity, grantRevision: number,
  change: (doc: DeliveryDocument) => Observation | Promise<Observation>, guard?: Guard): Promise<DeliveryDocument> {
  const doc = await readDelivery(storage, identity)
  guard?.()
  if (!doc.grant.enabled || doc.grant.grantRevision !== grantRevision) denied()
  const result = await change(doc)
  if (result === undefined) return doc
  record(result, 'delivery observation', ['reminders'])
  const { reminders } = result
  if (isDeepStrictEqual(reminders, doc.reminders)) return doc
  return await commit(storage, doc, { ...doc, reminders, revision: increment(doc.revision),
    observationRevision: increment(doc.observationRevision) }, guard) ?? conflict()
}
