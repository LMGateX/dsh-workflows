import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadSource, sourceLocation, sourceStamp } from './loader.js'
import type { Guard, WorkflowHost } from './host.js'
import type { Loaded, Operation, Publication, Source } from './types.js'

const quiet = 15_000
const lease = 30 * 60_000
interface Entry {
  key: string
  source: Source
  root: string
  guard?: Guard
  edit?: { owner: string; id: string; expiresAt: number }
  value?: Loaded
  stamp?: string
  dirtyAt?: number
  failure?: string
  generation: number
  tail?: Promise<void>
  observed: boolean
  usedAt: number
}

const message = (error: unknown) => error instanceof Error ? error.message : String(error)
const identify = (value: Loaded, source: Source) => ({ ...value, id: source.id, name: source.name })

// Publication is serialized per physical selection. Readers never see a candidate
// before the final stamp check and, for explicit changes, the durable guard CAS.
export class SourceCache {
  private readonly entries = new Map<string, Entry>()
  private directory?: Promise<string>
  private readonly controller = new AbortController()
  private readonly timer: NodeJS.Timeout
  private checking = false

  constructor(private readonly invalidate: () => void) {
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
    const key = createHash('sha256').update(JSON.stringify([sourceLocation(source, root), source.hideCompanions === true])).digest('hex')
    let row = this.entries.get(key)
    if (!row) {
      row = { key, source, root, observed: false, usedAt: Date.now(), generation: 0 }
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
      if (row.edit && row.edit.expiresAt <= Date.now()) delete row.edit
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
        if (!row.observed && !row.edit && !row.guard?.held && !row.guard?.manual && Date.now() - row.usedAt > 60_000) {
          this.entries.delete(key)
          continue
        }
        if (row.observed) {
          try { await this.run(row, () => this.observe(row, false)) } catch { /* reported on read */ }
        }
      }
    } finally { this.checking = false }
  }

  private stamp(row: Entry) { return sourceStamp(row.source, row.root, this.controller.signal) }

  private async candidate(row: Entry, stamp: string) {
    const generation = row.generation
    const signal = this.controller.signal
    this.directory ??= mkdtemp(join(tmpdir(), 'dsh-workflows-'))
    const next = await loadSource(row.source, row.root, await this.directory, signal)
    const after = await this.stamp(row)
    if (generation !== row.generation || stamp !== after || (row.source.branch && (next.sourceCommit ?? next.revision) !== stamp)) {
      throw new Error('Workflow changed during validation; retry')
    }
    signal.throwIfAborted()
    return next
  }

  private publish(row: Entry, next: Loaded, stamp: string) {
    const changed = row.value?.revision !== next.revision
    row.value = next
    row.stamp = stamp
    delete row.failure
    delete row.dirtyAt
    if (row.observed && changed) this.invalidate()
  }

  private async observe(row: Entry, force: boolean, defer = false) {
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
      const next = await this.candidate(row, stamp)
      if (protectedSource && next.revision !== row.guard?.active) throw new Error('Saved snapshot unavailable; review and apply this workflow')
      this.publish(row, next, stamp)
      return next
    } catch (error) {
      row.failure = message(error)
      // Keep an invalid candidate quarantined until another stamp or explicit retry.
      if (!force && row.value) return row.value
      throw error
    }
  }

  async read(source: Source, root: string, observe: boolean, force = false, host?: WorkflowHost, defer = false) {
    const row = this.entry(source, root)
    return this.run(row, async () => {
      await this.init(row, host)
      try { return identify(await this.observe(row, force, defer), source) }
      finally { row.observed ||= observe }
    })
  }

  private async init(row: Entry, host?: WorkflowHost) {
    row.guard ??= await host?.guard(row.key) ?? { manual: false, held: false, active: null }
  }

  async preview(source: Source, root: string) {
    const row = this.entry(source, root)
    return this.run(row, async () => {
      const draft = { ...row, source, root }
      return this.candidate(draft, await this.stamp(draft))
    })
  }

  status(source: Source, root: string, owner?: string): Publication {
    const row = this.entry(source, root)
    const { guard, edit, value, failure } = row
    return { mode: guard?.manual ? 'manual' : 'auto',
      state: edit ? 'editing' : guard?.held ? 'held' : failure ? 'failed' : row.dirtyAt !== undefined ? 'pending' : 'active',
      ...(value ? { revision: value.revision } : {}), ...(failure ? { error: failure } : {}),
      ...(edit ? { expiresAt: edit.expiresAt, ...(owner === edit.owner ? { editId: edit.id } : {}) } : {}) }
  }

  async operate(source: Source, root: string, host: WorkflowHost, revision: number, operation: Operation, owner?: string, editId?: string) {
    const row = this.entry(source, root)
    return this.run(row, async () => {
      await this.init(row, host)
      const guard = row.guard!
      const save = async (manual: boolean, held: boolean, active = row.value?.revision ?? guard.active) => {
        const next = { manual, held, active }
        await host.protect(row.key, next, revision)
        row.guard = next
        row.generation++
      }
      const edit = row.edit
      if (operation === 'status') return
      if (operation === 'preview') {
        const value = await this.candidate(row, await this.stamp(row))
        if (edit && edit.owner === owner) edit.expiresAt = Date.now() + lease
        return identify(value, source)
      }
      if (operation === 'begin') {
        if (!owner || (edit && edit.owner !== owner)) throw new Error('A single owner session is required for editing')
        if (!row.value && !guard.held && !guard.manual) await this.observe(row, false)
        await save(guard.manual, true)
        row.edit = { owner, id: edit?.id ?? randomUUID(), expiresAt: Date.now() + lease }
        return
      }
      if (operation === 'finish' || operation === 'cancel') {
        if (!edit || edit.owner !== owner || edit.id !== editId) throw new Error('Missing, foreign or expired edit transaction')
      } else if (edit && operation !== 'hold') throw new Error('Finish or interrupt editing first')
      if (operation === 'hold' || operation === 'cancel') {
        await save(guard.manual, true)
        delete row.edit
        return
      }
      if (operation === 'auto' || operation === 'manual') {
        if (!row.value && !guard.held && !guard.manual) await this.observe(row, false)
        await save(operation === 'manual', guard.held || !row.value)
        return
      }
      if (operation !== 'apply' && operation !== 'finish') throw new Error('Unknown publication operation')
      try {
        const stamp = await this.stamp(row)
        const next = await this.candidate(row, stamp)
        if (edit && edit.expiresAt <= Date.now()) throw new Error('Expired edit transaction')
        await save(guard.manual, false, next.revision)
        delete row.edit
        this.publish(row, next, stamp)
      } catch (error) {
        row.failure = message(error)
        throw error
      }
    })
  }
}
