import { isSkillName } from '@deepseek-ai/dsh-skill'
import { immutableDocumentParser } from '../controls/versioned-storage.js'
import { array, capacity, freeze, id, invalid, record } from '../controls/validation.js'
import { PersonalStore, type PersonalTable } from './role-storage.js'

export type Origin = { source: string; version: string; kind: 'workflow' | 'ordinary' }
export type Use = Origin & { useId: string; skill: string; reason: string }
export const maxActive = 6
export type Loss = 'source-changed' | 'source-unavailable' | 'access-revoked' | 'skills-disabled' | 'unverified'
export type Invalidation = { useId: string; cause: Loss }

export function sameOrigin(a: Origin, b: Origin) {
  return a.kind === b.kind && a.source === b.source && a.version === b.version
}

export type Change = { action: 'select'; operationId: string; use: Use }
  | { action: 'add'; operationId: string; useId: string; use: Use }
  | { action: 'end'; operationId: string; useId: string }
  | { action: 'invalidate'; losses: Invalidation[] }
export interface UseDocument { revision: number; workspace: string; changes: readonly Change[] }

export function methodName(value: unknown): string {
  if (typeof value !== 'string' || !isSkillName(value)) invalid('invalid Skill name')
  return value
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
  const row = record(raw, 'uses', ['revision', 'workspace', 'changes'])
  const revision = capacity(row.revision, 'revision')
  const active = new Map<string, Use>(), ids = new Set<string>(), operations = new Set<string>()
  function close(value: unknown) {
    const key = reference(value)
    if (!active.delete(key)) invalid('not active')
    return key
  }
  const changes = array(row.changes, 'changes').map((entry): Change => {
    const { action } = record(entry, 'change')
    if (action === 'invalidate') {
      const { losses } = record(entry, 'invalidation', ['action', 'losses'])
      const rows = array(losses, 'losses')
      if (!rows.length) invalid('empty invalidation')
      return { action, losses: rows.map((raw): Invalidation => {
        const { useId, cause } = record(raw, 'loss', ['useId', 'cause'])
        if (cause !== 'source-changed' && cause !== 'source-unavailable' && cause !== 'access-revoked'
          && cause !== 'skills-disabled' && cause !== 'unverified') invalid('invalid loss')
        return { useId: close(useId), cause }
      }) }
    }
    const fields = action === 'end' ? ['useId'] : action === 'add' ? ['useId', 'use'] : ['use']
    const item = record(entry, 'operation', ['action', 'operationId', ...fields])
    const operationId = reference(item.operationId)
    if (operations.has(operationId)) invalid('duplicate operation')
    operations.add(operationId)
    if (action === 'end') return { action, operationId, useId: close(item.useId) }
    const use = record(item.use, 'use', ['useId', 'skill', 'reason', 'source', 'version', 'kind'])
    const useId = reference(use.useId), kind = use.kind
    if (ids.has(useId) || kind !== 'workflow' && kind !== 'ordinary' || active.size >= maxActive) invalid('invalid use')
    const next = { useId, kind, skill: methodName(use.skill), reason: reason(use.reason),
      source: digest(use.source), version: digest(use.version) } satisfies Use
    if (action === 'add') {
      const prior = active.get(reference(item.useId))
      if (!prior || prior.skill !== next.skill || !sameOrigin(prior, next))
        invalid('not the same method')
    } else if (action !== 'select' || [...active.values()].some(row => row.skill === next.skill)) invalid('duplicate selection')
    ids.add(useId); active.set(useId, next)
    return action === 'add' ? { action, operationId, useId: reference(item.useId), use: next } : { action, operationId, use: next }
  })
  if (changes.length !== revision) invalid('invalid use revision')
  return freeze({ revision, workspace: id(row.workspace, 'workspace'), changes })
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
  return { active, closed }
}

export class UseStore extends PersonalStore<UseDocument> {
  constructor(table: PersonalTable<UseDocument>) {
    super(table, parseUseDocument, { revision: 0, workspace: '', changes: [] })
  }
  hasContext(key: string) { return this.table.get(key) !== undefined }

  protected retire(row: UseDocument, disabled: (workspace: string) => boolean) {
    if (!disabled(row.workspace)) return
    const losses = [...project(row).active.keys()].map((useId): Invalidation => ({ useId, cause: 'skills-disabled' }))
    if (losses.length) return { workspace: row.workspace, changes: [...row.changes, { action: 'invalidate' as const, losses }] }
    return undefined
  }
}
