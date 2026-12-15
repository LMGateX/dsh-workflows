import { isDeepStrictEqual } from 'node:util'
import type { SourceCache } from './cache.js'
import type { WorkflowHost, WorkflowScope } from './host.js'
import type { Inspection, Source, Stored, WorkflowRequest, WorkflowSettings, WorkflowView } from './types.js'
import { inspectReleases, updates } from './git-releases.js'

function family(source: Source) {
  return JSON.stringify([source.path, source.git?.branch])
}

// A generic library edit may remove a subscription, but must not bypass
// the explicit initial inspection or manufacture a release from an arbitrary commit.
export async function checkSubscriptionSave(stored: Stored, settings: WorkflowSettings, signal: AbortSignal) {
  signal.throwIfAborted()
  const before = new Map(stored.library.sources.map(item => [item.id, item]))
  for (const item of settings.library.sources) {
    if (item.git && !isDeepStrictEqual(item, before.get(item.id))) {
      throw new Error('Inspect and confirm Git workflow releases before adding them')
    }
  }
}

function policy(source: Source, parent: Source): Source {
  return { ...source, name: parent.name, ...(parent.hideCompanions === undefined ? {} : { hideCompanions: parent.hideCompanions }) }
}

async function inspect(parent: Source, signal: AbortSignal): Promise<Inspection> {
  const result = await inspectReleases(parent, signal)
  return { ...result, releases: result.releases.map(item => policy(item, parent)) }
}

async function append(host: WorkflowHost, workspaceId: string, stored: Stored, additions: Source[], signal: AbortSignal) {
  if (!additions.length) return stored
  signal.throwIfAborted()
  const library = { ...stored.library, sources: [...stored.library.sources, ...additions] }
  return host.save(workspaceId, { library, binding: stored.binding }, stored.revision)
}

export async function subscriptionRequest(host: WorkflowHost, scope: WorkflowScope, request: WorkflowRequest,
  signal: AbortSignal, cache: SourceCache): Promise<WorkflowView> {
  const { workspaceId, root } = scope
  let stored = await host.read(workspaceId)
  if (request.action === 'subscribe' && request.revision !== stored.revision) throw new Error('Settings changed; inspect again')
  const inspection = await inspect(request.source!, signal)
  if (request.action === 'subscribe') {
    // Never trust a previously rendered list, a moving branch, or client-supplied object IDs.
    if (!isDeepStrictEqual(inspection, request.inspection)) throw new Error('Release candidates changed; inspect again')
    if (!inspection.releases.length) throw new Error('No workflow releases found')
    const known = stored.library.sources.filter(item => item.versioned && family(item) === family(inspection.releases[0]!))
    const candidates = new Map(inspection.releases.map(item => [item.subdir, item]))
    for (const item of known) {
      if (item.git && item.git.tree !== candidates.get(item.subdir)?.git?.tree) {
        throw new Error('Published release changed or missing: ' + item.subdir)
      }
      candidates.delete(item.subdir)
    }
    const additions: Source[] = []
    for (const candidate of candidates.values()) {
      signal.throwIfAborted()
      const source = policy(candidate, known[0] ?? candidate)
      if (source.git) await cache.read(source, root, false, true, host)
      else await cache.preview(source, root)
      additions.push(source)
    }
    stored = await append(host, workspaceId, stored, additions, signal)
  }
  return { ...stored, inspection, effective: stored.binding ?? stored.library.fallback,
    sources: [], skills: [], errors: [], conflicts: {}, refreshedAt: Date.now() }
}

// The first confirmed commit remains the historical trust boundary, including
// when an intervening candidate failed validation. Never substitute the working tree.
export async function syncSubscriptions(host: WorkflowHost, workspaceId: string, root: string, signal: AbortSignal, cache: SourceCache) {
  let stored = await host.read(workspaceId)
  const groups = new Map<string, Source[]>()
  for (const source of stored.library.sources) {
    if (!source.git) continue
    const key = family(source)
    const group = groups.get(key) ?? []
    group.push(source)
    groups.set(key, group)
  }
  const additions: Source[] = [], warnings: string[] = []
  for (const known of groups.values()) {
    const parent = known[0]!
    try {
      const result = await updates(parent, known, signal)
      warnings.push(...result.warnings)
      for (const item of result.releases) {
        signal.throwIfAborted()
        const source = policy(item, parent)
        try {
          await cache.read(source, root, false, true, host)
          additions.push(source)
        } catch (error) {
          signal.throwIfAborted()
          warnings.push(`${source.name} ${source.subdir}: ${String(error)}`)
        }
      }
    } catch (error) {
      signal.throwIfAborted()
      warnings.push(`${parent.name}: ${String(error)}`)
    }
  }
  try {
    stored = await append(host, workspaceId, stored, additions, signal)
  } catch (error) {
    signal.throwIfAborted()
    // An explicit settings save always wins. Do not overwrite it with our stale copy.
    stored = await host.read(workspaceId)
    warnings.push(String(error))
  }
  return { stored, warnings }
}
