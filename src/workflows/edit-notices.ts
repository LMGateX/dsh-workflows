import { isDeepStrictEqual } from 'node:util'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { VersionedStorage } from '../controls/versioned-storage.js'
import type { Guard, parseWorkflowDocument, WorkflowScope } from './host.js'
import { planProtection, type ProtectionPlan } from './protection.js'

type Bindings = ReturnType<typeof parseWorkflowDocument>
interface Range {
  plan: ProtectionPlan
  transactions: Map<string, string>
  ended: boolean
}
interface Watch {
  session: Agent['session']
  scope: WorkflowScope
  ranges: Map<string, Range>
  bindings?: Bindings
  ended: boolean
}

// Observe the same successful commits for provider, remote and agent writes. Never
// run a lookup or await notification inside a storage update or publication lock.
export function observeCommits<T extends { revision: number }>(store: VersionedStorage<T>, committed: (next: T) => void): VersionedStorage<T> {
  return {
    read: () => store.read(),
    async compareAndSwap(expected, next) {
      const saved = await store.compareAndSwap(expected, next)
      if (saved) committed(next)
      return saved
    },
  }
}

// Advisory only: live owner incarnations, never persisted, no timers or model wakeups.
export class EditNotices {
  private readonly watches = new Map<Agent, Watch>()

  forget(agent: Agent) { this.watches.delete(agent) }

  readonly recordPrepared = (agent: Agent, scope: WorkflowScope, path: string, plan: ProtectionPlan,
    edits: readonly { sourceId: string; editId: string }[]) => {
    let watch = this.watches.get(agent)
    if (!watch || watch.session !== agent.session || watch.scope.workspaceId !== scope.workspaceId || watch.scope.root !== scope.root) {
      watch = { session: agent.session, scope, ranges: new Map(), ended: false }
      this.watches.set(agent, watch)
    }
    const transactions = new Map<string, string>()
    if (plan.protection === 'required') for (const { key, source } of plan.targets) {
      const edit = edits.find(item => item.sourceId === source.id)
      if (edit) transactions.set(key, edit.editId)
    }
    // Keep only recent distinct ranges; repeated preparation replaces its old watch.
    watch.ranges.delete(path)
    if (watch.ranges.size >= 64) watch.ranges.delete(watch.ranges.keys().next().value!)
    watch.ranges.set(path, { plan, transactions, ended: false })
  }

  readonly bindingsChanged = (next: Bindings) => {
    // Every pending watch shares the same latest immutable snapshot, never a history.
    for (const watch of this.watches.values()) watch.bindings = next
  }

  publicationChanged(next: Guard, actor?: Agent) {
    for (const [agent, watch] of this.watches) {
      for (const [path, range] of watch.ranges) {
        const id = range.transactions.get(next.key)
        if (!id || id === next.edit?.id) continue
        if (actor === agent && !next.edit) {
          // Own finish/cancel already has a tool receipt. Other sources remain watched.
          range.transactions.delete(next.key)
          if (!range.transactions.size && !range.ended) watch.ranges.delete(path)
        } else range.ended = watch.ended = true
      }
      if (!watch.ranges.size) this.forget(agent)
    }
  }

  pending(agent: Agent) {
    const watch = this.watches.get(agent)
    return watch?.session === agent.session && (watch.ended || !!watch.bindings)
  }

  async take(agent: Agent, scope: WorkflowScope, roots: () => Promise<ReadonlyMap<string, string>>, current: () => boolean) {
    const watch = this.watches.get(agent)
    if (!watch || watch.session !== agent.session || watch.scope.workspaceId !== scope.workspaceId || watch.scope.root !== scope.root) return false
    const doc = watch.bindings
    const changed = new Map<string, Range>()
    const ranges = [...watch.ranges]
    const verified = doc && await roots()
    for (const [path, range] of ranges) {
      if (range.ended || verified && !isDeepStrictEqual(range.plan, await planProtection(doc, scope, path, verified))) {
        changed.set(path, range)
      }
    }
    // New commits remain pending; never consume a replacement prepare or a different session.
    if (this.watches.get(agent) !== watch || agent.session !== watch.session || !current()) return false
    if (doc === watch.bindings) delete watch.bindings
    let notify = false
    for (const [path, range] of changed) if (watch.ranges.get(path) === range) {
      watch.ranges.delete(path)
      notify = true
    }
    watch.ended = [...watch.ranges.values()].some(range => range.ended)
    if (!watch.ranges.size) this.forget(agent)
    return notify
  }
}
