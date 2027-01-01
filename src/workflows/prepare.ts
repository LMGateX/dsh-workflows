import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { editOwner, ownerToken, startEdit } from './cache.js'
import type { Guard, parseWorkflowDocument, WorkflowHost, WorkflowScope } from './host.js'
import { decodeSnapshot, encodeSnapshot, loadSource, sourceStamp } from './loader.js'
import { planProtection, type ProtectionPlan } from './protection.js'
import type { Source } from './types.js'

type PreparedEdit = { sourceId: string; editId: string; baseRevision: string }
type Reason = 'unknown' | 'restricted' | 'occupied' | 'changed' | 'too_large' | 'unavailable'
export type Preparation =
  | { state: 'ready'; protection: 'not_required' }
  | { state: 'ready'; protection: 'required'; created: number; resumed: number; edits: PreparedEdit[] }
  | { state: 'blocked'; protection: 'unknown' | 'restricted' | 'required'; reason: Reason; created: number; resumed: number }

// First automatic use needs a complete stable baseline. Upgrade digest-only
// legacy records from identical bytes only. Never repair a corrupt payload
// from the working copy. The baseline and edit will share one guard CAS.
async function baseline(guard: Guard, source: Source, root: string, signal?: AbortSignal): Promise<Guard> {
  const directory = await mkdtemp(join(tmpdir(), 'workflow-prepare-'))
  try {
    const stamp = await sourceStamp(source, root, signal)
    const value = await loadSource(source, root, directory, signal, false)
    if ((guard.active && value.revision !== guard.active) || (source.branch && value.sourceCommit !== stamp))
      throw new Error('Workflow baseline mismatch')
    const payload = await encodeSnapshot(value, signal)
    if (stamp !== await sourceStamp(source, root, signal)) throw new Error('Workflow changed during preparation')
    return { ...guard, stamp, active: value.revision, payload }
  } finally { await rm(directory, { recursive: true, force: true }) }
}

/** The host supplies fresh authorization and a complete (not visibility-filtered)
 * binding document. There is no cross-domain lock or compensating cancel. */
export async function prepareEdits(host: WorkflowHost, scope: WorkflowScope, path: string,
  roots: ReadonlyMap<string, string>, read: () => Promise<ReturnType<typeof parseWorkflowDocument> | undefined>,
  onReady?: (plan: ProtectionPlan, edits: readonly PreparedEdit[]) => void, signal?: AbortSignal,
  recovery?: ReadonlyMap<string, string>): Promise<Preparation> {
  let created = 0, resumed = 0
  const blocked = (reason: Reason, protection: 'unknown' | 'restricted' | 'required' = 'required'): Preparation =>
    ({ state: 'blocked', protection, reason, created, resumed })
  try {
    signal?.throwIfAborted()
    const doc = await read()
    const revision = doc?.revision
    const plan = await planProtection(doc, scope, path, roots)
    if (recovery && (plan.protection !== 'required' || plan.targets.some(({ key, source }) => recovery.get(source.id) !== key)))
      return blocked('restricted', 'restricted')
    const current = async () => {
      const latest = await read()
      signal?.throwIfAborted()
      return latest?.revision === revision
    }
    const unchanged = async () => isDeepStrictEqual(plan, await planProtection(doc, scope, path, roots)) && await current()
    if (plan.protection === 'not_required') {
      if (!await unchanged()) return blocked('changed', 'unknown')
      onReady?.(plan, [])
      return { state: 'ready', protection: 'not_required' }
    }
    if (plan.protection !== 'required') return blocked(plan.protection, plan.protection)
    if (!scope.sessionId || !doc) return blocked('restricted', 'restricted')
    const owner = ownerToken(editOwner(scope.workspaceId, scope.sessionId))

    // Preflight all owners and the full serialized receipt before the first
    // write. Keep only small fences, not a batch of large snapshot payloads.
    const rows = []
    for (const { key, source } of plan.targets) {
      const guard = await host.guard(key)
      if (recovery && !guard.edit) return blocked('changed')
      if (guard.edit && guard.edit.owner !== owner) return blocked('occupied')
      if (!guard.active && (guard.manual || guard.held)) return blocked('unavailable')
      if (guard.payload) await decodeSnapshot(source, guard.active!, guard.payload, signal)
      if (guard.edit) resumed++
      rows.push({ key, source, revision: guard.revision,
        receipt: { sourceId: source.id, editId: guard.edit?.id ?? '0'.repeat(36), baseRevision: guard.active ?? '0'.repeat(64) } })
    }
    const edits = rows.map(row => row.receipt)
    const ready = { state: 'ready', protection: 'required', created: rows.length - resumed, resumed, edits } as const
    if (Buffer.byteLength(JSON.stringify(ready)) > 8192) return blocked('too_large')
    if (!await unchanged()) return blocked('changed', 'unknown')

    for (const row of rows) {
      let guard = await host.guard(row.key)
      if (guard.revision !== row.revision) return blocked('changed')
      const needsWrite = !guard.edit || !guard.payload
      if (!guard.payload) guard = await baseline(guard, row.source, scope.root, signal)
      if (needsWrite) {
        if (!await current()) return blocked('changed', 'unknown')
        const next = guard.edit ? guard : startEdit(guard, owner)
        row.revision = (await host.protect(next, doc.settingsRevision)).revision
        if (!guard.edit) created++
        guard = next
      }
      row.receipt.editId = guard.edit!.id
      row.receipt.baseRevision = guard.active!
    }

    // A takeover or cancellation can supersede an earlier edit while another
    // source is opening. Never return IDs from a stale or partial plan.
    if (!await unchanged()) return blocked('changed', 'unknown')
    for (const { key, revision, receipt } of rows) {
      const guard = await host.guard(key)
      if (guard.revision !== revision || guard.edit?.owner !== owner ||
          guard.edit.id !== receipt.editId || guard.active !== receipt.baseRevision) return blocked('changed')
    }
    if (!await current()) return blocked('changed', 'unknown')
    onReady?.(plan, edits)
    return ready
  } catch {
    signal?.throwIfAborted()
    return blocked('unknown', 'unknown')
  }
}
