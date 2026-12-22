import type { Context } from '@deepseek-ai/cordis'

function sourceCounts() {
  return { opens: 0, openMs: 0, failed: 0, directoryCount: 0, directorySize: 0, directoryMs: 0, statCount: 0, readCount: 0, events: 0 }
}
function counts() {
  return { proposals: 0, invokes: 0, queueMs: 0, authorizationMs: 0, decisionMs: 0, events: 0, empty: 0, skipped: 0,
    candidate: 0, exception: 0, unknown: 0, handoffMs: 0, handoffFailed: 0, restores: 0, restoreMs: 0, restoreFailed: 0,
    facts: 0, factsMs: 0, propose: sourceCounts(), tool: sourceCounts(), refresh: sourceCounts(), configure: sourceCounts(),
    precise: 0, fallback: { cold: 0, scope: 0, directory: 0, delta: 0, version: 0, sender: 0, original: 0, other: 0 } }
}
type Stage = 'queueMs' | 'authorizationMs' | 'decisionMs' | 'restoreMs' | 'handoffMs' | 'factsMs'
type Path = 'propose' | 'tool' | 'refresh' | 'configure'
export type DirectoryStats = Pick<ReturnType<typeof sourceCounts>, 'directoryCount' | 'directorySize' | 'directoryMs' | 'statCount'
  | 'readCount' | 'events'> & { fallback?: string }

// Internal, aggregate-only diagnostics. Never retain caller fields, errors or mail.
export function deliveryWindow(ctx: Context) {
  let totals = counts(), active = 0, start = performance.now()
  async function measure<T>(stage: Stage, work: () => Promise<T>) {
    const since = performance.now()
    if (stage === 'factsMs') totals.facts++
    try { return await work() } finally { totals[stage] += performance.now() - since }
  }
  async function open<T>(path: Path, work: (stats: DirectoryStats) => Promise<T>) {
    const since = performance.now(), bucket = totals[path]
    bucket.opens++
    // Event reads continue after open, so share the live counters, not a copy.
    const stats: DirectoryStats = {
      get events() { return bucket.events }, set events(n) { bucket.events = n },
      get readCount() { return bucket.readCount }, set readCount(n) { bucket.readCount = n },
      directoryCount: 0, directorySize: 0, directoryMs: 0, statCount: 0,
    }
    try { return await work(stats) } catch (e) { bucket.failed++; throw e } finally {
      bucket.openMs += performance.now() - since
      bucket.directoryCount += stats.directoryCount; bucket.directorySize += stats.directorySize
      bucket.directoryMs += stats.directoryMs; bucket.statCount += stats.statCount
      const key = stats.fallback as keyof typeof totals.fallback | undefined
      if (key) totals.fallback[Object.hasOwn(totals.fallback, key) ? key : 'other']++
    }
  }
  async function track<T>(kind: 'proposals' | 'invokes', work: () => Promise<T>) {
    active++; totals[kind]++
    try { return await work() } finally {
      if (!--active && (totals.proposals + totals.invokes >= 256 || performance.now() - start >= 60_000)) {
        try { ctx.logger('workflows-controls').info('delivery service window: %s', JSON.stringify(totals)) } catch { /* diagnostics only */ }
        totals = counts(); start = performance.now()
      }
    }
  }
  return { get counts() { return totals }, measure, open, track, snapshot: () => structuredClone(totals) }
}
