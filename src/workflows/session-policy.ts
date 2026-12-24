import { isDeepStrictEqual } from 'node:util'
import type { Binding, Library, Source, WorkflowRequest } from './types.js'
import { compareVersions } from './versions.js'

export function sameFamily(a: Source | undefined, b: Source | undefined) {
  return a?.versioned && b?.versioned && a.path === b.path && a.git?.branch === b.git?.branch
}

// The saved policy refers to concrete baseline IDs. Never reinterpret a pin as a
// floating alias, and carry explicit conflict choices over to the equivalent pack.
function replace(binding: Binding, replacements: Map<string, string>): Binding {
  if (!replacements.size) return binding
  const swap = (id: string) => replacements.get(id) ?? id
  return { ...binding, primary: binding.primary && swap(binding.primary), extras: binding.extras.map(swap),
    ...(binding.follow ? { follow: binding.follow.map(swap) } : {}),
    winners: Object.fromEntries(Object.entries(binding.winners).map(([name, id]) => [name, swap(id)])) }
}

export function stableBinding(library: Library, baseline: Binding): Binding {
  if (!baseline.follow?.length) return baseline
  const updates = new Map<string, string>()
  for (const id of baseline.follow) {
    const current = library.sources.find(source => source.id === id)
    if (!current?.versioned || !(baseline.primary === id || baseline.extras.includes(id))) {
      throw new Error('Follow requires a selected versioned workflow')
    }
    let latest = current
    for (const candidate of library.sources) {
      if (sameFamily(current, candidate) && !candidate.subdir!.includes('-') &&
          compareVersions(candidate.subdir!, latest.subdir!) > 0) latest = candidate
    }
    if (latest !== current) updates.set(id, latest.id)
  }
  return replace(baseline, updates)
}

export function sessionBinding(binding: Binding, sessionMode: 'follow' | 'pin'): Binding {
  const { follow: _policy, ...concrete } = binding
  return { ...concrete, sessionMode }
}

// Retain a previous stable upgrade on failure only if the user still follows the
// same families with the same choices. Never revive a removed or disabled pack.
export function previousStable(library: Library, baseline: Binding, previous?: Binding): Binding {
  if (!previous || !baseline.follow?.length) return baseline
  const updates = new Map<string, string>()
  for (const id of baseline.follow) {
    const prior = id === baseline.primary ? previous.primary : previous.extras[baseline.extras.indexOf(id)]
    if (id === prior) continue
    const from = library.sources.find(source => source.id === id)
    const to = library.sources.find(source => source.id === prior)
    if (!from || !to || !sameFamily(from, to) || to.subdir!.includes('-') ||
        compareVersions(to.subdir!, from.subdir!) <= 0) return baseline
    updates.set(id, to.id)
  }
  const restored = replace(baseline, updates)
  return isDeepStrictEqual(sessionBinding(restored, 'follow'), previous) ? restored : baseline
}

export function switchBinding(library: Library, effective: Binding, session: Binding | undefined, request: WorkflowRequest) {
  // Legacy switch requests adopt once, rather than enrolling in future changes.
  const target = sessionBinding(request.mode === 'pin' ? session ?? effective : effective, request.mode ?? 'pin')
  if (!request.versionId) return target
  const current = library.sources.find(source => source.id === target.primary)
  const next = library.sources.find(source => source.id === request.versionId)
  if (request.mode !== 'pin' || !current || !next || !sameFamily(current, next)) {
    throw new Error('Select a version of the current primary workflow family')
  }
  return replace(target, new Map([[current.id, next.id]]))
}
