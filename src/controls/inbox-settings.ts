import { randomUUID } from 'node:crypto'
import type { InboxEdit, InboxSettings } from './remote-contract.js'
import { resolvePolicy, type PolicySnapshot } from './policy.js'
import { array, boolean, ControlsError, freeze, id, increment, invalid, record, revision } from './validation.js'
import { createDomainVersionedStorage, immutableDocumentParser, versionedTableProof, type VersionedTable } from './versioned-storage.js'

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

function selection(config: InboxConfig, workspaceId: string | null) {
  const enabled = workspaceId === null ? config.enabled : config.overrides.find(row => row.workspaceId === workspaceId)?.enabled ?? null
  return { enabled, configured: enabled ?? config.enabled }
}

/** The operator grant is separate from the model-writable policy and its revision. */
export function inboxSettings(table: VersionedTable<InboxConfig>) {
  const store = createDomainVersionedStorage(table, 'state', parseInboxConfig)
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
  return { read, save, forWorkspace(workspaceId: string) {
    const config = current()
    const proof = versionedTableProof(table, 'state')
    return { ...selection(config, workspaceId), epoch: config.epoch, revision: config.revision,
      valid: () => typeof proof === 'number' && versionedTableProof(table, 'state') === proof }
  } }
}
export type InboxConfiguration = ReturnType<typeof inboxSettings>
export type InboxAuthority = Pick<ReturnType<InboxConfiguration['forWorkspace']>, 'epoch' | 'revision' | 'configured'>
