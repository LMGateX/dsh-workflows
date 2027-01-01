import type { Agent } from '@deepseek-ai/dsh-agent'
import { ControlsError, increment } from '../controls/validation.js'
import { createDomainVersionedStorage, versionedStorageProof, versionedTableProof, type VersionedTable } from '../controls/versioned-storage.js'
import { ownerToken } from './cache.js'

export type PersonalTable<T extends { readonly revision: number }> = VersionedTable<T> & { entries(): IterableIterator<[string, T]> }

export function selectionKey(agent: Agent, workspace: string) {
  // The workflow owner may be shared; a session (including a fork) never is.
  return ownerToken(JSON.stringify([workspace, agent.id, agent.session.header.createdAt]))
}

export function conflict(): never { throw new ControlsError('revision-conflict', 'Selection changed; read current before writing.') }

export abstract class PersonalStore<T extends { readonly revision: number }> {
  private readonly writing = new Set<Promise<boolean>>()
  constructor(protected readonly table: PersonalTable<T>, private readonly parse: (raw: unknown) => T, private readonly initial: T) {}

  async read(key: string) {
    const storage = createDomainVersionedStorage<T>(this.table, key, this.parse)
    const proof = versionedStorageProof(storage)
    const raw = await storage.read()
    const value = raw === undefined ? this.initial : this.parse(raw)
    const current = () => typeof proof === 'number' && versionedStorageProof(storage) === proof
    if (!current()) conflict()
    const writing = this.writing
    const parse = this.parse
    return { value, current, async write(change: Omit<T, 'revision'>) {
      if (!current()) conflict()
      const next = parse({ ...change, revision: increment(value.revision) })
      const commit = storage.compareAndSwap(value.revision, next)
      writing.add(commit)
      let wrote: boolean
      try { wrote = await commit }
      catch { throw new ControlsError('storage-uncertain', 'Selection write was not acknowledged.') }
      finally { writing.delete(commit) }
      if (!wrote) conflict()
      return next
    } }
  }

  protected settled(): boolean {
    return !this.writing.size && versionedTableProof(this.table, '', true) !== null
  }

  // Administrative revocation touches sidecar references only, not sessions,
  // delegated state, Skill files, or any cross-session query exposed as a tool.
  async revoke(disabled: (workspace: string) => boolean) {
    // Admission has already been withdrawn. Include any previous writes whose
    // durability was still pending when the policy changed.
    await Promise.all(this.writing)
    // A rejected first put may be durable even if the domain still enumerates
    // an empty in-memory table. Null means poisoned; undefined means this fresh
    // handle has never had a CAS adapter (and cannot have lost a write).
    if (versionedTableProof(this.table, '', true) === null) {
      throw new ControlsError('storage-uncertain', 'Cannot certify selection cleanup until storage reopens.')
    }
    for (const [key, row] of this.table.entries()) {
      if (!this.retire(row, disabled)) continue
      const saved = await this.read(key)
      const change = this.retire(saved.value, disabled)
      if (change) await saved.write(change)
    }
  }

  protected abstract retire(row: T, disabled: (workspace: string) => boolean): Omit<T, 'revision'> | undefined
}
