import { randomUUID } from 'node:crypto'
import { INBOX_RIGHTS, parseDeliveryPolicy, type DeliveryPolicy, type DeliveryPolicyEdit, type DeliveryPolicyView,
  type InboxEdit, type InboxSettings } from './remote-contract.js'
import { resolvePolicy, type PolicySnapshot } from './policy.js'
import { array, boolean, ControlsError, freeze, id, increment, invalid, record, revision } from './validation.js'
import { createDomainVersionedStorage, immutableDocumentParser, versionedTableProof, type VersionedTable } from './versioned-storage.js'

export function inboxGrants(grants: DeliveryPolicy['grants']): DeliveryPolicy['grants'] {
  const visible = (list: readonly string[]) => INBOX_RIGHTS.filter(right => list.includes(right))
  return { lead: visible(grants.lead), operator: visible(grants.operator), member: [] }
}
export function requireInboxGrants(grants: DeliveryPolicy['grants']) {
  if (Object.values(grants).some(list => list.some(right => right !== 'inboxBody' && right !== 'inboxUpdate'))) {
    invalid('unsupported inbox permission')
  }
}

interface InboxConfig {
  readonly schemaVersion: 1
  readonly epoch: string
  readonly revision: number
  readonly enabled: boolean
  readonly overrides: readonly { workspaceId: string; enabled: boolean }[]
}
const initial: InboxConfig = freeze({ schemaVersion: 1, epoch: '', revision: 0, enabled: false, overrides: [] })
export const parseInboxConfig = immutableDocumentParser((value: unknown): InboxConfig => {
  const row = record(value, 'inbox configuration', ['schemaVersion', 'epoch', 'revision', 'enabled', 'overrides'])
  const seen = new Set<string>()
  const overrides = array(row.overrides, 'overrides').map(value => {
    const item = record(value, 'inbox override', ['workspaceId', 'enabled'])
    const workspaceId = id(item.workspaceId, 'workspaceId')
    if (seen.has(workspaceId)) invalid('duplicate inbox workspace')
    seen.add(workspaceId)
    return { workspaceId, enabled: boolean(item.enabled, 'enabled') }
  })
  const version = revision(row.revision, 'revision')
  if (row.schemaVersion !== 1 || !version) invalid('invalid inbox configuration')
  return freeze({ schemaVersion: 1, epoch: id(row.epoch, 'epoch'), revision: version, enabled: boolean(row.enabled, 'enabled'), overrides })
})

// A distinct row and revision: changing delivery grants must not move a takeover cut.
type Readers = { readonly lead: number; readonly operator: number; readonly routeLead: number }
interface PolicyEntry {
  readonly lastDenied: Readers
  readonly workspaceId: string | null
  readonly policy: DeliveryPolicy | null
  readonly revision: number
}
interface PolicyDocument {
  readonly schemaVersion: 2
  readonly epoch: string
  readonly revision: number
  readonly entries: readonly PolicyEntry[]
}
const emptyPolicy: PolicyDocument = freeze({ schemaVersion: 2, epoch: '', revision: 0, entries: [] })
const parsePolicies = immutableDocumentParser((value: unknown): PolicyDocument => {
  const row = record(value, 'delivery policies', ['schemaVersion', 'epoch', 'revision', 'entries'])
  const version = revision(row.revision, 'revision')
  if (row.schemaVersion !== 2 || !version) invalid('invalid delivery policies')
  const seen = new Set<string | null>()
  const entries = array(row.entries, 'entries').map(value => {
    const entry = record(value, 'delivery policy entry', ['workspaceId', 'policy', 'revision', 'lastDenied'])
    const workspaceId = entry.workspaceId === null ? null : id(entry.workspaceId, 'workspaceId')
    const changed = revision(entry.revision, 'revision')
    if (seen.has(workspaceId) || !changed || changed > version) invalid('invalid delivery policy entry')
    seen.add(workspaceId)
    const raw = record(entry.lastDenied, 'denial watermark', ['lead', 'operator', 'routeLead'])
    const lastDenied = { lead: revision(raw.lead, 'lead'), operator: revision(raw.operator, 'operator'),
      routeLead: revision(raw.routeLead, 'routeLead') }
    if (lastDenied.routeLead > lastDenied.lead || Math.max(lastDenied.lead, lastDenied.operator) > changed) invalid('future denial watermark')
    return { workspaceId, policy: entry.policy === null ? null : parseDeliveryPolicy(entry.policy), revision: changed, lastDenied }
  })
  if (entries.at(-1)?.revision !== version) invalid('missing delivery policy revision')
  return freeze({ schemaVersion: 2, epoch: id(row.epoch, 'epoch'), revision: version, entries })
})
type SettingsRow = InboxConfig | PolicyDocument
export function parseSettingsRow(value: unknown): SettingsRow {
  return record(value, 'settings').schemaVersion === 2 ? parsePolicies(value) : parseInboxConfig(value)
}
function selection(config: InboxConfig, workspaceId: string | null) {
  const enabled = workspaceId === null ? config.enabled : config.overrides.find(row => row.workspaceId === workspaceId)?.enabled ?? null
  return { enabled, configured: enabled ?? config.enabled }
}

/** The operator grant is separate from the workspace policy and its revision. */
export function inboxSettings(table: VersionedTable<SettingsRow>) {
  const store = createDomainVersionedStorage(table, 'state', parseInboxConfig)
  const policies = createDomainVersionedStorage(table, 'delivery', parsePolicies)
  function delivery(workspaceId: string | null) {
    const proof = versionedTableProof(table, 'delivery')
    if (typeof proof !== 'number') throw new ControlsError('storage-uncertain', 'Delivery policy unavailable')
    const doc = proof === 0 ? emptyPolicy : parsePolicies(table.get('delivery'))
    const local = doc.entries.find(entry => entry.workspaceId === workspaceId)
    const selected = local?.policy ? local : doc.entries.find(entry => entry.workspaceId === null)
    const policy = selected?.policy ?? null
    const source = !policy ? 'none' : selected?.workspaceId === null ? 'global' : 'workspace'
    const view: DeliveryPolicyView = { workspaceId, revision: doc.revision, policy, source, supportedRights: INBOX_RIGHTS }
    // Retain the local reset revision: deny → inherit between two reads is still a new cut.
    const changed = Math.max(local?.revision ?? 0, selected?.revision ?? 0)
    const stamp = changed ? doc.epoch + ':' + changed : 'none'
    // A workspace reset follows only global changes since that reset, not
    // global denials made while the workspace had its own override.
    const denied = (reader: keyof Readers) => Math.max(local?.lastDenied[reader] ?? 0,
      (selected?.lastDenied[reader] ?? 0) > (local?.revision ?? 0) ? selected!.lastDenied[reader] : 0)
    const lastDenied = { lead: denied('lead'), operator: denied('operator'), routeLead: denied('routeLead') }
    return { doc, proof, stamp, view, lastDenied }
  }
  async function saveDelivery({ workspaceId, policy, expectedRevision }: DeliveryPolicyEdit) {
    const conflict = () => new ControlsError('revision-conflict', 'Delivery policy changed. Reload before confirming.')
    const { doc, lastDenied } = delivery(workspaceId)
    if (doc.revision !== expectedRevision) throw conflict()
    if (policy) requireInboxGrants(policy.grants)
    const revision = increment(expectedRevision)
    const entries = doc.entries.filter(row => row.workspaceId !== workspaceId)
    const effective = policy ?? entries.find(entry => entry.workspaceId === null)?.policy
    const denied = (reader: 'lead' | 'operator') => effective?.enabled && effective.grants[reader].includes('inboxBody')
      ? lastDenied[reader] : revision
    // No delivery policy is not a denial of the separate takeover right.
    const routeLead = effective && denied('lead') === revision ? revision : lastDenied.routeLead
    entries.push({ workspaceId, policy, revision, lastDenied: { lead: denied('lead'), operator: denied('operator'), routeLead } })
    if (!await policies.compareAndSwap(expectedRevision, { ...doc, epoch: doc.epoch || randomUUID(), revision, entries })) throw conflict()
  }
  function current() {
    const proof = versionedTableProof(table, 'state')
    if (typeof proof !== 'number') throw new ControlsError('storage-uncertain', 'Inbox settings unavailable')
    return proof === 0 ? initial : parseInboxConfig(table.get('state'))
  }
  function read(workspaceId: string | null, snapshot: PolicySnapshot, verified: boolean): InboxSettings {
    const config = current(), { enabled, configured } = selection(config, workspaceId)
    const policy = workspaceId === null ? resolvePolicy({ ...snapshot, workspaceOverrides: {} }, 'defaults', true)
      : resolvePolicy(snapshot, workspaceId, verified)
    const reason = !verified ? 'unverified' : !configured ? 'off' : !policy.collaborationEnabled ? 'workspace-disabled'
      : policy.decisionOnly ? 'decision-only' : policy.tools.record !== true ? 'record-disabled' : null
    return { workspaceId, revision: config.revision, enabled, configured, source: workspaceId !== null && enabled !== null ? 'workspace' : 'global',
      effective: reason === null, reason }
  }
  async function save({ workspaceId, enabled, expectedRevision }: InboxEdit) {
    const conflict = () => new ControlsError('revision-conflict', 'Inbox settings changed. Read the current revision.')
    const config = current()
    if (config.revision !== expectedRevision) throw conflict()
    if (selection(config, workspaceId).enabled === enabled) return
    const overrides = config.overrides.filter(row => row.workspaceId !== workspaceId)
    if (workspaceId !== null && enabled !== null) overrides.push({ workspaceId, enabled })
    const next = { ...config, epoch: config.epoch || randomUUID(), revision: increment(config.revision), overrides,
      enabled: workspaceId === null ? boolean(enabled, 'enabled') : config.enabled }
    if (!await store.compareAndSwap(expectedRevision, next)) throw conflict()
  }
  // Keep the exact stored policy internally for grant comparisons, including explicit
  // facts-only denials. The editable view cannot grant retired permissions.
  function readDelivery(workspaceId: string | null): DeliveryPolicyView {
    const { view } = delivery(workspaceId)
    return view.policy ? { ...view, policy: { ...view.policy, grants: inboxGrants(view.policy.grants) } } : view
  }
  return { read, save, saveDelivery, readDelivery,
    forWorkspace(workspaceId: string) {
      const { view, stamp, lastDenied, proof: policyProof } = delivery(workspaceId)
      const config = current()
      const proof = versionedTableProof(table, 'state')
      return { ...selection(config, workspaceId), epoch: config.epoch, revision: config.revision,
        delivery: { ...view, stamp, lastDenied },
        valid: () => typeof proof === 'number' && versionedTableProof(table, 'state') === proof && versionedTableProof(table, 'delivery') === policyProof }
  } }
}
export type InboxConfiguration = ReturnType<typeof inboxSettings>
export type InboxAuthority = Pick<ReturnType<InboxConfiguration['forWorkspace']>, 'epoch' | 'revision' | 'configured'>
