import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { encodeSnapshot, loadSource, publicationIdentity, recheckGitManifest, restoreSnapshot, sourceStamp } from './loader.js'
import { releaseDetails } from './release-evidence.js'
import type { Guard, WorkflowHost } from './host.js'
import type { Loaded, Operation, Publication, Source } from './types.js'

const quiet = 15_000
const token = (value: string) => createHash('sha256').update(value).digest('hex')
export const editOwner = (workspaceId: string, sessionId: string) => JSON.stringify([workspaceId, sessionId])
export const ownerToken = token

export function startEdit(guard: Guard, owner: string): Guard {
  return { ...guard, held: true, edit: { owner, id: randomUUID(), startedAt: Date.now(), baseRevision: guard.active } }
}

interface Entry {
  key: string
  path: string
  source: Source
  root: string
  guard?: Guard
  observer?: WorkflowHost
  value?: Loaded
  pendingGitProof?: true
  stamp?: string
  dirtyAt?: number
  failure?: string
  generation: number
  tail?: Promise<void>
  observed: boolean
  usedAt: number
}

const message = (error: unknown) => error instanceof Error ? error.message : String(error)
function identify({ releaseVersion, releaseEvidence, ...value }: Loaded, source: Source): Loaded {
  // A physical publication can serve ordinary and versioned registrations.
  return { ...value, id: source.id, name: source.name,
    ...releaseDetails(source, value.revision, value.sourceCommit,
      releaseVersion === source.subdir ? releaseEvidence?.manifestSha256 : undefined) }
}

// Publication is serialized per physical selection. Readers never see a candidate
// before the final stamp check and, for explicit changes, the durable guard CAS.
export class SourceCache {
  private readonly entries = new Map<string, Entry>()
  private directory?: Promise<string>
  private readonly controller = new AbortController()
  private readonly timer: NodeJS.Timeout
  private checking = false

  constructor(private readonly invalidate: (path: string) => void,
    private readonly previouslyBound?: (path: string) => boolean) {
    this.timer = setInterval(() => { void this.check() }, 2000)
    this.timer.unref()
  }

  async close() {
    clearInterval(this.timer)
    this.controller.abort()
    await Promise.allSettled([...this.entries.values()].map(row => row.tail))
    if (this.directory) await rm(await this.directory, { recursive: true, force: true })
  }

  resetObservers() {
    for (const row of this.entries.values()) row.observed = false
  }

  private entry(source: Source, root: string) {
    const { key, path } = publicationIdentity(source, root)
    let row = this.entries.get(key)
    if (!row) {
      row = { key, path, source, root, observed: false, usedAt: Date.now(), generation: 0 }
      this.entries.set(key, row)
    }
    row.usedAt = Date.now()
    return row
  }

  private async run<T>(row: Entry, task: () => Promise<T>) {
    const previous = row.tail
    let done!: () => void
    const tail = row.tail = new Promise<void>(resolve => { done = resolve })
    try {
      await previous
      this.controller.signal.throwIfAborted()
      return await task()
    } finally {
      done()
      if (row.tail === tail) delete row.tail
    }
  }

  private async check() {
    if (this.checking) return
    this.checking = true
    try {
      for (const [key, row] of this.entries) {
        if (this.controller.signal.aborted) break
        if (row.tail) continue
        if (!row.observed && Date.now() - row.usedAt > 60_000) {
          this.entries.delete(key)
          continue
        }
        if (row.observed) {
          try {
            await this.run(row, async () => {
              await this.init(row, row.observer)
              await this.observe(row, false, row.observer)
            })
          } catch { /* reported on read */ }
        }
      }
    } finally { this.checking = false }
  }

  private stamp(row: Entry) { return sourceStamp(row.source, row.root, this.controller.signal) }

  private async candidate(row: Entry, stamp: string, checkRelease = true) {
    const generation = row.generation
    const signal = this.controller.signal
    this.directory ??= mkdtemp(join(tmpdir(), 'dsh-workflows-'))
    const next = await loadSource(row.source, row.root, await this.directory, signal, checkRelease)
    const after = await this.stamp(row)
    if (generation !== row.generation || stamp !== after || (row.source.branch && (next.sourceCommit ?? next.revision) !== stamp)) {
      throw new Error('Workflow changed during validation; retry')
    }
    signal.throwIfAborted()
    return next
  }

  private changed(row: Entry, previous: string | undefined, revision: string) {
    // Stopping background observation is not a release of every pinned reader.
    // An explicit later publication still replaces the previously bound bytes.
    if (previous !== revision && (row.observed || previous !== undefined && this.previouslyBound?.(row.path)))
      this.invalidate(row.path)
  }

  private publish(row: Entry, next: Loaded, stamp: string) {
    const previous = row.value?.revision
    row.value = next
    row.stamp = stamp
    delete row.failure
    delete row.dirtyAt
    this.changed(row, previous, next.revision)
  }

  private async commit(row: Entry, next: Loaded, stamp: string, host?: WorkflowHost, expected?: number) {
    const guard = row.guard!
    if (host && (guard.edit || guard.held || guard.stamp !== stamp || guard.active !== next.revision || !guard.payload)) {
      const payload = await encodeSnapshot(next, this.controller.signal)
      if (stamp !== await this.stamp(row)) throw new Error('Workflow changed while saving snapshot; retry')
      row.guard = await host.protect({ key: row.key, revision: guard.revision, manual: guard.manual,
        held: false, active: next.revision, stamp, payload }, expected)
    }
    this.publish(row, next, stamp)
  }

  private async observe(row: Entry, force: boolean, host?: WorkflowHost, defer = false) {
    // Re-discovery belongs to the subscription, not the immutable snapshot.
    // Even an explicit refresh must work after branch deletion or local GC.
    if (row.source.git && row.value) return row.value
    const protectedSource = row.guard?.held || row.guard?.manual
    try {
      const stamp = await this.stamp(row).catch(error => { delete row.stamp; throw error })
      if (row.stamp !== stamp) {
        row.stamp = stamp
        row.dirtyAt = Date.now()
        row.generation++
        delete row.failure
      }
      if (row.value && (defer || protectedSource || (!force && (row.failure || row.dirtyAt === undefined || Date.now() - row.dirtyAt < quiet)))) return row.value
      if (!row.value && row.failure && !force) throw new Error(row.failure)
      // A matching execution digest cannot identify the original unfiltered package.
      const next = await this.candidate(row, stamp, !protectedSource)
      if (protectedSource && next.revision !== row.guard?.active) throw new Error('Saved snapshot unavailable; review and apply this workflow')
      if (protectedSource) {
        // A 0.5 guard has only a digest. Upgrade it only from identical bytes.
        if (host && !row.guard?.payload) row.guard = await host.protect({ ...row.guard!, stamp, payload: await encodeSnapshot(next, this.controller.signal) })
        this.publish(row, next, stamp)
      } else await this.commit(row, next, stamp, host)
      return next
    } catch (error) {
      row.failure = message(error)
      // Keep an invalid candidate quarantined until another stamp or explicit retry.
      if ((!force || protectedSource) && row.value) return row.value
      throw error
    }
  }

  async read(source: Source, root: string, observe: boolean, force = false, host?: WorkflowHost, defer = false) {
    const row = this.entry(source, root)
    return this.run(row, async () => {
      row.source = source
      row.root = root
      await this.init(row, host)
      // Only an authorized foreground read can reopen the pinned tree. A failed
      // check is sticky until refresh; observers and hot lookups stay offline.
      if (host && source.git && row.value && (row.pendingGitProof || force)) {
        const manifest = await recheckGitManifest(source, row.value, this.controller.signal)
        row.value = { ...row.value, ...releaseDetails(source, row.value.revision, row.value.sourceCommit, manifest) }
        delete row.pendingGitProof
      }
      if (observe && host) row.observer = host
      try { return identify(await this.observe(row, force, host, defer), source) }
      finally { row.observed ||= observe }
    })
  }

  private async init(row: Entry, host?: WorkflowHost) {
    if (!host) {
      row.guard ??= { key: row.key, revision: 0, manual: false, held: false, active: null }
      return
    }
    const guard = await host.guard(row.key)
    if (row.guard?.revision === guard.revision && row.guard?.active === guard.active) return
    const previous = row.value?.revision
    row.guard = guard
    row.generation++
    delete row.dirtyAt
    delete row.failure
    delete row.stamp
    delete row.value
    delete row.pendingGitProof
    if (!guard.payload || !guard.active) return
    this.directory ??= mkdtemp(join(tmpdir(), 'dsh-workflows-'))
    try {
      row.value = await restoreSnapshot(row.source, guard.active, guard.payload, await this.directory, this.controller.signal)
      if (row.source.git) row.pendingGitProof = true
      row.stamp = guard.stamp!
      this.changed(row, previous, guard.active)
    } catch (error) {
      row.failure = message(error)
      // A damaged protected snapshot cannot promote an unreviewed working tree.
      this.controller.signal.throwIfAborted()
    }
  }

  async preview(source: Source, root: string) {
    const row = this.entry(source, root)
    return this.run(row, async () => {
      const draft = { ...row, source, root }
      return this.candidate(draft, await this.stamp(draft))
    })
  }

  status(source: Source, root: string, owner?: string, fromAgent = false): Publication {
    const { guard, value, failure, dirtyAt } = this.entry(source, root)
    const edit = guard?.edit
    return { mode: guard?.manual ? 'manual' : 'auto',
      state: edit ? 'editing' : guard?.held ? 'held' : failure ? 'failed' : dirtyAt !== undefined ? 'pending' : 'active',
      ...(value ? { revision: value.revision } : {}), ...(failure ? { error: failure } : {}),
      ...(edit ? { startedAt: edit.startedAt, ...(edit.baseRevision ? { baseRevision: edit.baseRevision } : {}),
        ...(owner && token(owner) === edit.owner ? { editId: edit.id } : fromAgent ? {} : { takeoverToken: token(edit.id) }) } : {}) }
  }

  async operate(source: Source, root: string, host: WorkflowHost, revision: number, operation: Operation,
    owner?: string, editId?: string, takeoverToken?: string) {
    if (source.git && operation !== 'status' && operation !== 'preview') {
      throw new Error('Git workflow releases are immutable; publish a new version instead')
    }
    const row = this.entry(source, root)
    return this.run(row, async () => {
      row.source = source
      row.root = root
      await this.init(row, host)
      const edit = row.guard!.edit
      const current = owner && token(owner)
      const save = async (next: Guard) => {
        row.guard = await host.protect(next, revision)
        row.generation++
      }
      if (operation === 'status') return
      if (operation === 'preview') return identify(await this.candidate(row, await this.stamp(row)), source)
      if (operation === 'begin' || operation === 'takeover') {
        if (!current) throw new Error('An owner session is required for editing')
        if (operation === 'takeover') {
          if (!edit || current === edit.owner || token(edit.id) !== takeoverToken) throw new Error('Edit changed; confirm takeover again')
        } else if (edit) {
          if (edit.owner !== current) throw new Error('Another session owns this edit')
          return // resuming an edit never rotates its ID or start time
        }
        if (!row.value && !row.guard!.held && !row.guard!.manual) await this.observe(row, false, host)
        await save(startEdit(row.guard!, current))
        return
      }
      const owns = edit && edit.owner === current && edit.id === editId
      if (operation === 'finish' || operation === 'cancel') {
        if (!owns) throw new Error('Missing, foreign or superseded edit transaction')
      } else if (operation === 'hold') {
        if (edit ? !owns && token(edit.id) !== takeoverToken : takeoverToken || editId) throw new Error('Edit changed; confirm interruption again')
      } else if (edit) throw new Error('Finish or interrupt editing first')
      if (operation === 'hold' || operation === 'cancel') {
        const { edit: _edit, ...guard } = row.guard!
        await save({ ...guard, held: true })
        return
      }
      if (operation === 'auto' || operation === 'manual') {
        if (!row.value && !row.guard!.held && !row.guard!.manual) await this.observe(row, false, host)
        await save({ ...row.guard!, manual: operation === 'manual', held: row.guard!.held || !row.value })
        return
      }
      if (operation !== 'apply' && operation !== 'finish') throw new Error('Unknown publication operation')
      try {
        const stamp = await this.stamp(row)
        const next = await this.candidate(row, stamp)
        await this.commit(row, next, stamp, host, revision)
      } catch (error) {
        row.failure = message(error)
        throw error
      }
    })
  }
}
