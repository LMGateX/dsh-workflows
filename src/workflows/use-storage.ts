import { isDeepStrictEqual } from 'node:util'
import { isSkillName } from '@deepseek-ai/dsh-skill'
import { immutableDocumentParser } from '../controls/versioned-storage.js'
import { array, capacity, ControlsError, freeze, id, invalid, record, revision as parseRevision } from '../controls/validation.js'
import { PersonalStore, type PersonalTable } from './personal-storage.js'
import type { ActiveUseCount } from './types.js'

export type Origin = { source: string; version: string; kind: 'workflow' | 'ordinary' }
export type Use = Origin & { useId: string; skill: string; reason: string; required?: string[] }
const legacyMaxActive = 6
const pageSize = 6
// Metadata abuse bounds, never context budgets. Count v2 openings, not changes:
// every accepted use retains space for an end or invalidation, including old rows.
const maxStoredActive = 256, maxNewOpenings = 8192
const maxV2Changes = maxNewOpenings * 3 + legacyMaxActive + 1
// Charge each moved reference, not each batch. Never charge a closure against this limit.
const maxRefreshMoves = 8192
export class UseStorageLimit extends ControlsError {
  constructor() { super('invalid-input', 'use storage limit reached') }
}
type PolicyLoss = 'skills-disabled' | 'persistent-use-disabled'
type Disabled = (workspace: string) => boolean | PolicyLoss | null
export type Loss = 'source-changed' | 'source-unavailable' | 'access-revoked' | PolicyLoss | 'unverified'
export type Invalidation = { useId: string; cause: Loss }
export type RefreshMove = { useId: string; from: Origin; to: Origin }

export function sameOrigin(a: Origin, b: Origin) {
  return a.kind === b.kind && a.source === b.source && a.version === b.version
}

export type Change = { action: 'select'; operationId: string; use: Use }
  | { action: 'add'; operationId: string; useId: string; use: Use }
  | { action: 'end'; operationId: string; useId: string; endSeq?: number }
  | { action: 'invalidate'; losses: Invalidation[] }
  | { action: 'refresh'; moves: RefreshMove[]; losses: Invalidation[] }
  | { action: 'retire'; cause: PolicyLoss }
export interface UseDocument {
  revision: number; workspace: string; changes: readonly Change[]
  // The physical domain stays v1. Freeze each prior prefix on first use of the next format.
  schemaVersion?: 2 | 3; legacyRevision?: number; v2Revision?: number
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

export type Opening = Extract<Change, { use: Use }>
type Closure = { state: 'ended'; closedRevision: number; endOperationId: string }
  | { state: 'invalidated'; closedRevision: number; cause: Loss }
type Entry = { use: Use; operationId: string; openedRevision: number }

// Index only the detached immutable parser output. Never index session permissions,
// bodies, meter snapshots, or a caller-owned object (even if superficially frozen).
function emptyIndex() {
  return { active: new Map<string, Use>(), closed: new Map<string, Closure>(), operations: new Map<string, number>(),
    entries: new Map<string, Entry>(), latestExit: new Map<string, number>(), retiredAt: 0, refreshedAt: 0, moveCount: 0, openings: 0,
    pages: { active: [] as Entry[], closed: [] as Entry[] }, exits: [] as [string, Closure][] }
}
type Index = ReturnType<typeof emptyIndex>
const indexes = new WeakMap<UseDocument, Index>()

function indexOf(row: UseDocument): Index {
  if (row.revision === 0 && !row.changes.length) return emptyIndex()
  return indexes.get(parseUseDocument(row))!
}

function opening(entry: unknown, index: Index, v2: boolean): Opening {
  const { action } = record(entry, 'opening')
  if (action !== 'select' && action !== 'add') invalid('invalid opening')
  const item = record(entry, 'operation', ['action', 'operationId', 'use', ...(action === 'add' ? ['useId'] : [])])
  const operationId = reference(item.operationId)
  if (index.operations.has(operationId)) invalid('duplicate operation')
  const fields = ['useId', 'skill', 'reason', 'source', 'version', 'kind']
  if (v2) fields.push('required')
  const use = record(item.use, 'use', fields)
  const useId = reference(use.useId), kind = use.kind
  if (index.entries.has(useId) || kind !== 'workflow' && kind !== 'ordinary') invalid('invalid use')
  if (!v2 && index.active.size >= legacyMaxActive) invalid('invalid legacy use')
  if (v2 && (index.active.size >= maxStoredActive || index.openings >= maxNewOpenings)) throw new UseStorageLimit()
  const next = { useId, kind, skill: methodName(use.skill), reason: reason(use.reason),
    ...(use.required !== undefined && { required: requiredMethods(use.required) }),
    source: digest(use.source), version: digest(use.version) } satisfies Use
  if (v2 && next.skill.length > 1024) invalid('Skill name too large for storage')
  if (action === 'add') {
    const prior = index.active.get(reference(item.useId))
    if (!prior || prior.skill !== next.skill || !sameOrigin(prior, next)) invalid('not the same method')
    return { action, operationId, useId: prior.useId, use: next }
  }
  if ([...index.active.values()].some(row => row.skill === next.skill)) invalid('duplicate selection')
  return { action, operationId, use: next }
}

/** Validate only the proposed opening. Full serialization and replay are reserved for a real durable write. */
export function prepareOpening(row: UseDocument, change: Opening) {
  return freeze(opening(change, indexOf(row), true))
}

function workflowOrigin(value: unknown): Origin {
  const { kind, source, version } = record(value, 'refresh origin', ['kind', 'source', 'version'])
  if (kind !== 'workflow') invalid('invalid refresh origin')
  return { kind, source: digest(source), version: digest(version) }
}

// The caller proves release continuity. Replay proves a single coherent transition
// for every active reference to each moving method, including identical-content releases.
function refreshMoves(value: unknown, state: Index) {
  const rows = array(value, 'moves')
  if (!rows.length || rows.length > state.active.size) invalid('invalid refresh count')
  const moved = new Set<string>(), targets = new Map<string, Origin>()
  const moves = rows.map(raw => {
    const item = record(raw, 'move', ['useId', 'from', 'to'])
    const useId = reference(item.useId), from = workflowOrigin(item.from), to = workflowOrigin(item.to)
    const entry = state.entries.get(useId)
    if (!entry || !state.active.has(useId) || !sameOrigin(entry.use, from)) invalid('invalid refresh start')
    const target = targets.get(entry.use.skill)
    if (moved.has(useId) || from.source === to.source || target && !sameOrigin(target, to)) invalid('invalid refresh target')
    moved.add(useId)
    targets.set(entry.use.skill, to)
    const use = freeze({ ...entry.use, ...to })
    state.active.set(useId, use)
    state.entries.set(useId, Object.freeze({ ...entry, use }))
    return { useId, from, to }
  })
  for (const { skill, useId } of state.active.values()) {
    if (targets.has(skill) && !moved.has(useId)) invalid('partial method refresh')
  }
  return { moves, moved }
}

export const parseUseDocument = immutableDocumentParser((raw: unknown): UseDocument => {
  const row = record(raw, 'uses', ['revision', 'workspace', 'changes', 'schemaVersion', 'legacyRevision', 'v2Revision'])
  const revision = capacity(row.revision, 'revision')
  const legacy = row.schemaVersion === undefined
  const v3 = row.schemaVersion === 3
  if (legacy ? row.legacyRevision !== undefined : !v3 && row.schemaVersion !== 2) invalid('invalid use schema')
  const v2Boundary = v3 ? parseRevision(row.v2Revision, 'v2 boundary') : revision
  const boundary = legacy ? revision : parseRevision(row.legacyRevision, 'legacy boundary')
  if (!legacy && boundary >= revision) invalid('invalid legacy boundary')
  if (v3 ? v2Boundary < boundary || v2Boundary >= revision : row.v2Revision !== undefined) invalid('invalid v2 boundary')
  if (!Array.isArray(row.changes) || row.changes.length !== revision) invalid('invalid use revision')
  if (v2Boundary - boundary > maxV2Changes || revision - boundary > maxV2Changes + maxRefreshMoves) throw new UseStorageLimit()
  const state = emptyIndex()
  const latest = new Map<string, Closure>()
  function close(value: unknown, end: Closure) {
    const key = reference(value)
    const use = state.active.get(key)
    if (!use) invalid('not active')
    state.active.delete(key)
    state.closed.set(key, freeze(end))
    state.latestExit.set(use.skill, end.closedRevision)
    latest.delete(use.skill)
    latest.set(use.skill, end)
    return key
  }
  const changes = array(row.changes, 'changes').map((entry, index): Change => {
    const v2 = index >= boundary
    const { action } = record(entry, 'change')
    if (index === v2Boundary && action !== 'refresh') invalid('expected first refresh')
    if (index < v2Boundary && action === 'refresh') invalid('refresh in legacy prefix')
    const closedRevision = index + 1
    if (action === 'retire') {
      const { cause } = record(entry, 'retirement', ['action', 'cause'])
      if (!v2 || state.active.size || state.retiredAt === index || cause !== 'skills-disabled' && cause !== 'persistent-use-disabled') invalid('invalid retirement')
      state.retiredAt = closedRevision
      return { action, cause }
    }
    if (action === 'invalidate' || action === 'refresh') {
      const { moves, losses } = record(entry, action, action === 'refresh' ? ['action', 'moves', 'losses'] : ['action', 'losses'])
      const refresh = action === 'refresh' ? refreshMoves(moves, state) : undefined
      state.moveCount += refresh?.moves.length ?? 0
      if (state.moveCount > maxRefreshMoves) throw new UseStorageLimit()
      const rows = array(losses, 'losses')
      const parsed = rows.map((raw): Invalidation => {
        const { useId, cause } = record(raw, 'loss', ['useId', 'cause'])
        if (cause !== 'source-changed' && cause !== 'source-unavailable' && cause !== 'access-revoked'
          && cause !== 'skills-disabled' && cause !== 'unverified'
          && !(v2 && cause === 'persistent-use-disabled')) invalid('invalid loss')
        if (refresh && (refresh.moved.has(reference(useId)) || cause === 'unverified')) invalid('invalid refresh loss')
        if (cause === 'skills-disabled' || cause === 'persistent-use-disabled') state.retiredAt = closedRevision
        return { useId: close(useId, { state: 'invalidated', closedRevision, cause }), cause }
      })
      if (!refresh) {
        if (!rows.length) invalid('empty invalidation')
        return { action: 'invalidate', losses: parsed }
      }
      state.refreshedAt = closedRevision
      return { action: 'refresh', moves: refresh.moves, losses: parsed }
    }
    if (action === 'end') {
      const item = record(entry, 'end', ['action', 'operationId', 'useId', ...(v2 ? ['endSeq'] : [])])
      const operationId = reference(item.operationId)
      if (state.operations.has(operationId)) invalid('duplicate operation')
      state.operations.set(operationId, index)
      const useId = close(item.useId, { state: 'ended', closedRevision, endOperationId: operationId })
      return { action, operationId, useId, ...(item.endSeq !== undefined && { endSeq: parseRevision(item.endSeq, 'exit position') }) }
    }
    const change = opening(entry, state, v2)
    const { use, operationId } = change
    if (v2) state.openings++
    state.active.set(use.useId, use)
    state.operations.set(operationId, index)
    state.entries.set(use.useId, Object.freeze({ use, operationId, openedRevision: index + 1 }))
    return change
  })
  for (const entry of state.entries.values()) {
    const page = state.closed.has(entry.use.useId) ? state.pages.closed : state.pages.active
    page.push(entry)
  }
  state.exits = [...latest]
  const document = freeze({ revision, workspace: id(row.workspace, 'workspace'), changes,
    ...(!legacy && { schemaVersion: v3 ? 3 as const : 2 as const, legacyRevision: boundary }),
    ...(v3 && { v2Revision: v2Boundary }) })
  indexes.set(document, state)
  return document
})

// The last close, not the use that originally supplied a shared body,
// determines whether this checkpoint occurred after retirement.
export function endedAfter(row: UseDocument, skill: string, checkpoint: number) {
  const revision = indexOf(row).latestExit.get(skill)
  const change = revision && row.changes[revision - 1]
  return change && change.action === 'end' && change.endSeq !== undefined && change.endSeq > checkpoint
}

export function retiredAt(row: UseDocument) { return indexOf(row).retiredAt }

export function project(row: UseDocument, seen = row.revision, upcoming?: Opening) {
  const state = indexOf(row)
  const active = new Map(state.active)
  if (upcoming) active.set(upcoming.use.useId, upcoming.use)
  const required = [...new Set([...active.values()].flatMap(use => use.required ?? []))].sort()
  // Last exits are ordered by close revision. Stop at the watermark, not the start of history.
  const exits = new Map<string, Closure>()
  for (let i = state.exits.length - 1; i >= 0; i--) {
    const [skill, end] = state.exits[i]!
    if (end.closedRevision <= seen) break
    exits.set(skill, end)
  }
  const closed = { size: state.closed.size, get: (id: string) => state.closed.get(id) }
  return { active, closed, required, exits, refreshedAt: state.refreshedAt, remainingMoves: maxRefreshMoves - state.moveCount,
    opening: (id: string) => state.entries.get(id) }
}

export type UseWrite = { operationId: string; expectedRevision: number } & (
  { action: 'select'; skill: string; reason: string; required?: string[] }
  | { action: 'add'; useId: string; reason: string; required?: string[] }
  | { action: 'end'; useId: string })

/** Lookup first, then apply the current revision fence only to a missing operation. */
export function useOperation(row: UseDocument, operationId: string, replay?: UseWrite) {
  const { operations, entries, active, closed } = indexOf(row)
  const index = operations.get(operationId) ?? -1
  const change = row.changes[index]
  if (!change || !('operationId' in change)) return { status: 'not-found' as const, revision: row.revision }
  if (replay && (replay.operationId !== operationId || replay.expectedRevision !== index || replay.action !== change.action
    || 'useId' in replay && (!('useId' in change) || replay.useId !== change.useId)
    || 'skill' in replay && (!('use' in change) || replay.skill !== change.use.skill)
    || 'reason' in replay && (!('use' in change) || replay.reason !== change.use.reason
      || !isDeepStrictEqual(change.use.required, replay.required === undefined ? undefined : requiredMethods(replay.required))))) {
    throw new ControlsError('operation-conflict', 'operation mismatch')
  }
  const use = 'use' in change ? change.use : entries.get(change.useId)?.use
  if (!use) invalid('missing use')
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
  const { pages, closed } = indexOf(row)
  const entries = pages[state]
  const uses = entries.slice(offset, offset + pageSize).map(({ use, operationId, openedRevision }) => ({
    ...use, operationId, openedRevision, ...(closed.get(use.useId) ?? { state: 'active' as const }),
  }))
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
      const legacyRevision = prior.legacyRevision ?? prior.revision
      if (prior.schemaVersion === 3 || changes.at(-1)?.action === 'refresh') {
        return proof.write({ workspace, changes, schemaVersion: 3, legacyRevision, v2Revision: prior.v2Revision ?? prior.revision })
      }
      return proof.write({ workspace, changes, schemaVersion: 2, legacyRevision })
    } }
  }

  // Operator-only rollback preview. Never expose use IDs, paths, reasons,
  // session identities, closed history or an unverified workspace.
  impact(visible: ReadonlySet<string>, disabled: Disabled) {
    const uses: ActiveUseCount[] = []
    let incomplete = false, pending = false
    if (!this.settled()) return { uses, incomplete: true, cleanup: 'unknown' as const }
    const groups = new Map<string, Map<string, typeof uses[number]>>()
    for (const [, row] of this.table.entries()) {
      const active = indexOf(row).active
      if (!active.size) continue
      if (disabled(row.workspace)) pending = true
      if (!visible.has(row.workspace)) { incomplete = true; continue }
      let group = groups.get(row.workspace)
      if (!group) groups.set(row.workspace, group = new Map())
      for (const { skill } of active.values()) {
        const prior = group.get(skill)
        if (prior) { prior.count++; continue }
        if (uses.length >= 256) { incomplete = true; continue }
        const item = { workspaceId: row.workspace, skill, count: 1 }
        uses.push(item)
        group.set(skill, item)
      }
    }
    return { uses, incomplete, cleanup: pending ? 'pending' as const : 'confirmed' as const }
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
    // A policy cycle may span zero requests. Seal even a fully closed period,
    // without changing any operation receipt or previously closed use.
    if (indexOf(row).retiredAt < row.revision)
      return { workspace: row.workspace, changes: [...row.changes, { action: 'retire' as const, cause }] }
    return undefined
  }
}
