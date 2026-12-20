import { isDeepStrictEqual } from 'node:util'
import { isSkillName } from '@deepseek-ai/dsh-skill'
import { immutableDocumentParser } from '../controls/versioned-storage.js'
import { array, capacity, ControlsError, freeze, id, invalid, record, revision as parseRevision } from '../controls/validation.js'
import { PersonalStore, type PersonalTable } from './role-storage.js'

export type Origin = { source: string; version: string; kind: 'workflow' | 'ordinary' }
export type Use = Origin & { useId: string; skill: string; reason: string; required?: string[] }
/** @deprecated Only the 0.15 caller still uses this admission rule. */
export const maxActive = 6
const pageSize = 6
// Metadata abuse bounds, never context budgets. Count v2 openings, not changes:
// every accepted use retains space for an end or invalidation, including old rows.
const maxStoredActive = 256, maxNewOpenings = 8192
export class UseStorageLimit extends ControlsError {
  constructor() { super('invalid-input', 'use storage limit reached') }
}
type PolicyLoss = 'skills-disabled' | 'persistent-use-disabled'
type Disabled = (workspace: string) => boolean | PolicyLoss | null
export type Loss = 'source-changed' | 'source-unavailable' | 'access-revoked' | PolicyLoss | 'unverified'
export type Invalidation = { useId: string; cause: Loss }

export function sameOrigin(a: Origin, b: Origin) {
  return a.kind === b.kind && a.source === b.source && a.version === b.version
}

export type Change = { action: 'select'; operationId: string; use: Use }
  | { action: 'add'; operationId: string; useId: string; use: Use }
  | { action: 'end'; operationId: string; useId: string }
  | { action: 'invalidate'; losses: Invalidation[] }
export interface UseDocument {
  revision: number; workspace: string; changes: readonly Change[]
  // The physical domain stays v1. A v2 row has a frozen, strictly v1 prefix.
  schemaVersion?: 2; legacyRevision?: number
}

export function methodName(value: unknown): string {
  if (typeof value !== 'string' || !isSkillName(value)) invalid('invalid Skill name')
  return value
}

/** A declaration belongs to exactly one use. It neither grants access nor opens the named uses. */
export function requiredMethods(value: unknown): string[] {
  const names = array(value, 'required').map(methodName)
  if (!names.length || names.length > 32 || new Set(names).size !== names.length
    || JSON.stringify(names).length > 4096) invalid('invalid required set')
  return names.sort()
}

export function reference(value: unknown): string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(value)) invalid('invalid reference')
  return value
}
export function reason(value: unknown): string {
  const text = id(value, 'reason')
  if (text.length > 120 || Buffer.byteLength(JSON.stringify(text)) > 384 || /[<>\u0080-\u009f\u2028-\u202e\u2066-\u2069]/u.test(text)) invalid('invalid reason')
  return text
}
function digest(value: unknown) {
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value)) invalid('invalid fingerprint')
  return value
}

export const parseUseDocument = immutableDocumentParser((raw: unknown): UseDocument => {
  const row = record(raw, 'uses', ['revision', 'workspace', 'changes', 'schemaVersion', 'legacyRevision'])
  const revision = capacity(row.revision, 'revision')
  const legacy = row.schemaVersion === undefined
  if (legacy ? row.legacyRevision !== undefined : row.schemaVersion !== 2) invalid('invalid use schema')
  const boundary = legacy ? revision : parseRevision(row.legacyRevision, 'legacy boundary')
  if (!legacy && boundary >= revision) invalid('invalid legacy boundary')
  if (!Array.isArray(row.changes) || row.changes.length !== revision) invalid('invalid use revision')
  if (revision - boundary > maxNewOpenings * 2 + maxActive) throw new UseStorageLimit()
  const active = new Map<string, Use>(), ids = new Set<string>(), operations = new Set<string>()
  let openings = 0
  function close(value: unknown) {
    const key = reference(value)
    if (!active.delete(key)) invalid('not active')
    return key
  }
  const changes = array(row.changes, 'changes').map((entry, index): Change => {
    const v2 = index >= boundary
    const { action } = record(entry, 'change')
    if (action === 'invalidate') {
      const { losses } = record(entry, 'invalidation', ['action', 'losses'])
      const rows = array(losses, 'losses')
      if (!rows.length) invalid('empty invalidation')
      return { action, losses: rows.map((raw): Invalidation => {
        const { useId, cause } = record(raw, 'loss', ['useId', 'cause'])
        if (cause !== 'source-changed' && cause !== 'source-unavailable' && cause !== 'access-revoked'
          && cause !== 'skills-disabled' && cause !== 'unverified'
          && !(v2 && cause === 'persistent-use-disabled')) invalid('invalid loss')
        return { useId: close(useId), cause }
      }) }
    }
    const fields = action === 'end' ? ['useId'] : action === 'add' ? ['useId', 'use'] : ['use']
    const item = record(entry, 'operation', ['action', 'operationId', ...fields])
    const operationId = reference(item.operationId)
    if (operations.has(operationId)) invalid('duplicate operation')
    operations.add(operationId)
    if (action === 'end') return { action, operationId, useId: close(item.useId) }
    const fieldsOfUse = ['useId', 'skill', 'reason', 'source', 'version', 'kind']
    if (v2) fieldsOfUse.push('required')
    const use = record(item.use, 'use', fieldsOfUse)
    const useId = reference(use.useId), kind = use.kind
    if (ids.has(useId) || kind !== 'workflow' && kind !== 'ordinary') invalid('invalid use')
    if (!v2 && active.size >= maxActive) invalid('invalid legacy use')
    if (v2 && (active.size >= maxStoredActive || ++openings > maxNewOpenings)) throw new UseStorageLimit()
    const next = { useId, kind, skill: methodName(use.skill), reason: reason(use.reason),
      ...(use.required !== undefined && { required: requiredMethods(use.required) }),
      source: digest(use.source), version: digest(use.version) } satisfies Use
    if (v2 && next.skill.length > 1024) invalid('Skill name too large for storage')
    if (action === 'add') {
      const prior = active.get(reference(item.useId))
      if (!prior || prior.skill !== next.skill || !sameOrigin(prior, next))
        invalid('not the same method')
    } else if (action !== 'select' || [...active.values()].some(row => row.skill === next.skill)) invalid('duplicate selection')
    ids.add(useId); active.set(useId, next)
    return action === 'add' ? { action, operationId, useId: reference(item.useId), use: next } : { action, operationId, use: next }
  })
  return freeze({ revision, workspace: id(row.workspace, 'workspace'), changes,
    ...(!legacy && { schemaVersion: 2 as const, legacyRevision: boundary }) })
})

export function project(row: UseDocument) {
  const active = new Map<string, Use>()
  const closed = new Map<string, { state: 'ended'; closedRevision: number; endOperationId: string }
    | { state: 'invalidated'; closedRevision: number; cause: Loss }>()
  for (const [i, change] of row.changes.entries()) {
    if ('use' in change) { active.set(change.use.useId, change.use); continue }
    if (change.action === 'end') {
      active.delete(change.useId)
      closed.set(change.useId, { state: 'ended', closedRevision: i + 1, endOperationId: change.operationId })
    } else for (const { useId, cause } of change.losses) {
      active.delete(useId)
      closed.set(useId, { state: 'invalidated', closedRevision: i + 1, cause })
    }
  }
  const required = [...new Set([...active.values()].flatMap(use => use.required ?? []))].sort()
  return { active, closed, required }
}

export type UseWrite = { operationId: string; expectedRevision: number } & (
  { action: 'select'; skill: string; reason: string; required?: string[] }
  | { action: 'add'; useId: string; reason: string; required?: string[] }
  | { action: 'end'; useId: string })

/** Lookup first, then apply the current revision fence only to a missing operation. */
export function useOperation(row: UseDocument, operationId: string, replay?: UseWrite) {
  const index = row.changes.findIndex(c => 'operationId' in c && c.operationId === operationId)
  const change = row.changes[index]
  if (!change || change.action === 'invalidate') return { status: 'not-found' as const, revision: row.revision }
  if (replay && (replay.operationId !== operationId || replay.expectedRevision !== index || replay.action !== change.action
    || 'useId' in replay && (!('useId' in change) || replay.useId !== change.useId)
    || 'skill' in replay && (!('use' in change) || replay.skill !== change.use.skill)
    || 'reason' in replay && (!('use' in change) || replay.reason !== change.use.reason
      || !isDeepStrictEqual(change.use.required, replay.required === undefined ? undefined : requiredMethods(replay.required))))) {
    throw new ControlsError('operation-conflict', 'operation mismatch')
  }
  const original = 'use' in change ? change : row.changes.find(c => 'use' in c && c.use.useId === change.useId)
  if (!original || !('use' in original)) invalid('missing use')
  const { use } = original
  const { active, closed } = project(row)
  const end = closed.get(use.useId)
  const status = change.action === 'select' ? 'selected' : change.action === 'add' ? 'added' : 'ended'
  const remaining = [...active.values()].filter(item => item.skill === use.skill)
  const sample = remaining.slice(0, pageSize)
  const compact = Buffer.byteLength(JSON.stringify([use, ...sample])) > 7 * 1024
  return { status, operationId, appliedRevision: index + 1, revision: row.revision, use,
    current: end?.state ?? 'active', ...(end?.state === 'invalidated' && { cause: end.cause }),
    ...(change.action === 'end' && { remaining: compact ? sample.map(({ useId }) => ({ useId })) : sample,
      remainingCount: remaining.length }) } as const
}

export function usePage(row: UseDocument, state: 'active' | 'closed', offset = 0) {
  parseRevision(offset, 'offset')
  const { closed } = project(row)
  const entries = row.changes.flatMap((change, index) => {
    if (!('use' in change)) return []
    const end = closed.get(change.use.useId)
    if ((state === 'closed') !== !!end) return []
    return [{ ...change.use, openedRevision: index + 1, operationId: change.operationId, ...(end ?? { state: 'active' as const }) }]
  })
  const uses = entries.slice(offset, offset + pageSize)
  return { status: 'ok', revision: row.revision, uses, nextOffset: offset + uses.length < entries.length ? offset + uses.length : null }
}

export class UseStore extends PersonalStore<UseDocument> {
  constructor(table: PersonalTable<UseDocument>) {
    super(table, parseUseDocument, { revision: 0, workspace: '', changes: [] })
  }
  hasContext(key: string) { return this.table.get(key) !== undefined }

  override async read(key: string) {
    const proof = await super.read(key)
    const prior = proof.value
    return { ...proof, async write({ workspace, changes }: Omit<UseDocument, 'revision'>) {
      if (prior.revision && prior.workspace !== workspace || changes.length !== prior.revision + 1
        || !isDeepStrictEqual(changes.slice(0, -1), prior.changes)) invalid('expected one append to the current history')
      return proof.write({ workspace, changes, schemaVersion: 2, legacyRevision: prior.legacyRevision ?? prior.revision })
    } }
  }

  override revoke(disabled: Disabled) {
    // Carry the reason through the shared PersonalStore revocation fence, per invocation.
    return super.revoke(Object.assign((workspace: string) => !!disabled(workspace), { policy: disabled }))
  }

  protected retire(row: UseDocument, disabled: ((workspace: string) => boolean) & { policy?: Disabled }) {
    const loss = (disabled.policy ?? disabled)(row.workspace)
    if (!loss) return
    const cause = loss === true ? 'skills-disabled' : loss
    const losses = [...project(row).active.keys()].map((useId): Invalidation => ({ useId, cause }))
    if (losses.length) return { workspace: row.workspace, changes: [...row.changes, { action: 'invalidate' as const, losses }] }
    return undefined
  }
}
