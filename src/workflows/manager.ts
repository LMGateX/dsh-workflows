import { isDeepStrictEqual } from 'node:util'
import { isAbsolute, join } from 'node:path'
import type { SkillCandidate, SkillDefinition, SkillProvider, SkillViewOptions } from '@deepseek-ai/dsh-skill'
import { createMattPocockSkillProvider, PROVIDER_NAME } from '../provider.js'
import { SourceCache } from './cache.js'
import { compose, describe, selection } from './settings.js'
import type { WorkflowHost, WorkflowScope } from './host.js'
import type { Binding, Info, Loaded, WorkflowRequest, WorkflowSettings, WorkflowView } from './types.js'

interface Snapshot {
  sources: Info[]
  candidates: SkillCandidate[]
  bodies: Map<SkillCandidate, string>
  errors: string[]
  conflicts: Record<string, string[]>
  skills: WorkflowView['skills']
}

const message = (error: unknown) => error instanceof Error ? error.message : String(error)

export class WorkflowManager {
  private readonly cache: SourceCache
  private readonly matt: SkillProvider
  private readonly bundled: Promise<readonly SkillCandidate[]>
  private readonly pinned = new Map<string, { key: string; snapshot: Snapshot }>()
  private readonly previous = new Map<string, Snapshot>()
  private readonly bindings = new Map<string, Promise<Binding>>()
  private readonly runningOwners = new Map<string, string>()
  private generation = 0

  constructor(private readonly channel: string, private readonly changed: () => void,
    private readonly warn: (error: string) => void,
    private readonly nativeNames?: (scope: WorkflowScope, signal: AbortSignal) => Promise<Set<string>>) {
    this.cache = new SourceCache(changed)
    this.matt = createMattPocockSkillProvider(channel, { diagnostic: warn })
    this.bundled = this.matt.list({}).then(rows => 'candidates' in rows ? rows.candidates : rows)
  }

  async close() { await this.cache.close() }

  idle(id: string) {
    const owner = this.runningOwners.get(id) ?? id
    this.runningOwners.delete(id)
    if ([...this.runningOwners.values()].includes(owner)) return
    const pin = this.pinned.get(owner)
    this.pinned.delete(owner)
    if (pin?.snapshot.sources.some(row => row.id !== 'matt')) this.changed()
  }

  // The native registry can satisfy a list from cache without calling us. Pin before
  // the first step so a change between listing and tool execution cannot mix revisions.
  async begin(host: WorkflowHost, agent: { id: string }, signal: AbortSignal) {
    if (this.runningOwners.has(agent.id)) return
    try {
      const scope = await host.scope(agent, signal)
      if (!scope?.sessionId || !scope.running) return
      this.runningOwners.set(agent.id, scope.sessionId)
      await this.current(host, scope)
    } catch (error) {
      this.runningOwners.delete(agent.id)
      signal.throwIfAborted()
      this.warn(message(error))
    }
  }

  private async resolve(settings: WorkflowSettings, binding: Binding, root: string, observe: boolean, force = false): Promise<Snapshot> {
    const sources: Info[] = []
    const bodies = new Map<SkillCandidate, string>()
    const available = new Map<string, readonly SkillCandidate[]>()
    const failures: string[] = []
    for (const source of selection(settings, binding)) {
      if (source === 'matt') {
        const skills = await this.bundled
        sources.push({ id: source, name: 'Matt Pocock', revision: this.channel, skills: skills.map(({ name, description }) => ({ name, description })) })
        available.set(source, skills)
        continue
      }
      let loaded: Loaded
      try { loaded = await this.cache.read(source, root, observe, force) }
      catch (error) { failures.push(`${source.name}: ${message(error)}`); continue }
      sources.push(describe(loaded))
      const primary = source.id === binding.primary
      available.set(source.id, loaded.skills.map(skill => {
        const entry = primary && skill.name === loaded.entry
        const stages = primary ? loaded.stages?.filter(stage => stage.skill === skill.name).map(stage => stage.name) : []
        const hint = [entry ? 'Entry' : '', ...(stages ?? [])].filter(Boolean).join(' · ')
        const candidate: SkillCandidate = Object.freeze({
          name: skill.name, description: hint ? `[${loaded.name}: ${hint}] ${skill.description}` : skill.description,
          invocation: Object.freeze({ modelInvocable: true, userInvocable: true }),
          provider: PROVIDER_NAME, source: 'custom', rank: Number.MAX_SAFE_INTEGER,
          resourceBase: Object.freeze({ kind: 'directory' as const, path: skill.resourcePath }),
          path: join(skill.resourcePath, 'SKILL.md'), locator: loaded.revision,
        })
        bodies.set(candidate, skill.content)
        return candidate
      }))
    }
    const { skills, conflicts, errors } = compose(sources, binding)
    const winners = new Map(skills.map(row => [row.name, row.source]))
    const candidates = [...available].flatMap(([id, rows]) => rows.filter(row => winners.get(row.name) === id))
    return { sources, candidates, bodies, conflicts, skills, errors: failures.concat(errors) }
  }

  // Coalesce first lookup so concurrent parent and child discovery commit the same binding.
  private async binding(host: WorkflowHost, id: string, effective: Binding, workspaceId: string) {
    const key = JSON.stringify([workspaceId, id])
    const pending = this.bindings.get(key)
    if (pending) return pending
    const read = host.session(id, workspaceId).then(async existing => {
      if (existing) return existing
      await host.bind(id, effective, workspaceId)
      return effective
    })
    this.bindings.set(key, read)
    try { return await read } finally { this.bindings.delete(key) }
  }

  private async current(host: WorkflowHost, scope: WorkflowScope) {
    const { workspaceId, root, sessionId } = scope
    const settings = await host.read(workspaceId)
    const effective = settings.binding ?? settings.library.fallback
    const binding = sessionId ? await this.binding(host, sessionId, effective, workspaceId) : effective
    const key = JSON.stringify([workspaceId, root, binding, selection(settings, binding)])
    const pin = sessionId && this.pinned.get(sessionId)
    if (pin && scope.running && pin.key === key) return pin.snapshot
    const next = await this.resolve(settings, binding, root, true)
    let result: Snapshot
    if (next.errors.length) {
      this.warn(next.errors.join('; '))
      const fallback = this.previous.get(key)
      if (!fallback) return undefined
      result = fallback
    } else {
      result = next
      if (!this.previous.has(key) && this.previous.size >= 128) this.previous.delete(this.previous.keys().next().value!)
      this.previous.set(key, next)
    }
    if (sessionId && scope.running) {
      const concurrent = this.pinned.get(sessionId)
      if (concurrent?.key === key) return concurrent.snapshot
      this.pinned.set(sessionId, { key, snapshot: result })
    }
    return result
  }

  provider(getHost: (signal?: AbortSignal) => Promise<WorkflowHost | undefined>): SkillProvider {
    const lookup = async ({ scope, signal }: SkillViewOptions) => {
      if (!scope) return
      signal?.throwIfAborted()
      const generation = this.generation
      try {
        const host = await getHost(signal)
        const who = await host?.scope(scope, signal)
        if (!host || !who) return
        const value = await this.current(host, who)
        signal?.throwIfAborted()
        const current = await host.scope(scope, signal)
        if (current?.sessionId === who.sessionId && current?.workspaceId === who.workspaceId && generation === this.generation && host === await getHost(signal)) return value
      } catch (error) { signal?.throwIfAborted(); this.warn(message(error)) }
      return undefined
    }
    return {
      name: PROVIDER_NAME,
      list: async options => (await lookup(options))?.candidates ?? [],
      get: async (candidate, options): Promise<SkillDefinition | undefined> => {
        const snapshot = await lookup(options)
        const row = snapshot?.candidates.find(item => item.name === candidate.name)
        if (!snapshot || !row) return
        if (row.source === 'bundled') {
          if (candidate !== row) return
          const definition = await this.matt.get(candidate, options)
          return (await lookup(options))?.candidates.includes(candidate) ? definition : undefined
        }
        if (row.locator !== candidate.locator || row.path !== candidate.path || row.description !== candidate.description) return
        const content = snapshot.bodies.get(row)
        if (content === undefined) return
        const { rank: _rank, locator: _locator, ...summary } = row
        return { ...summary, content }
      },
    }
  }

  async request(host: WorkflowHost, scope: WorkflowScope, request: WorkflowRequest, signal: AbortSignal): Promise<WorkflowView> {
    const { workspaceId, sessionId, root } = scope
    const { action } = request
    let stored = await host.read(workspaceId)
    const settings = (action === 'save' || action === 'preview') && request.settings ? request.settings : stored
    if (action === 'save' && request.scope) {
      if (request.revision !== stored.revision) throw new Error('Workflow settings changed; reload before saving')
      // Never let a stale editor submit sibling drafts. Legacy unscoped clients
      // retain their atomic combined save and the same CAS revision check.
      if ((request.scope !== 'library' && !isDeepStrictEqual(settings.library.sources, stored.library.sources)) ||
          (request.scope !== 'global' && !isDeepStrictEqual(settings.library.fallback, stored.library.fallback)) ||
          (request.scope !== 'workspace' && !isDeepStrictEqual(settings.binding, stored.binding))) {
        throw new Error('Changes outside the selected workflow scope; save each scope separately')
      }
    }
    const global = request.scope === 'global' && (action === 'preview' || action === 'save')
    const effective = global ? settings.library.fallback : settings.binding ?? settings.library.fallback
    const result = await this.resolve(settings, effective, root, false, action === 'refresh')
    const { skills, sources, conflicts, errors } = result
    const failedLoad = errors.length > 0
    let preview: Info | undefined
    if (action === 'preview' && request.source) {
      try { preview = describe(await this.cache.read(request.source, root, false, true)) }
      catch (error) { errors.unshift(message(error)) }
    }
    if (this.nativeNames && scope.agent && !request.source) {
      const names = await this.nativeNames(scope, signal)
      for (const skill of skills) {
        if (!names.has(skill.name)) continue
        conflicts[skill.name] = [...(conflicts[skill.name] ?? [skill.source]), '@host']
        errors.push(`DSH owns ${skill.name}; exclude the plugin copy (@host)`)
      }
    }
    signal.throwIfAborted()
    if (action === 'save') {
      if (settings.library.sources.some(source => !isAbsolute(source.path)) || settings.library.fallback.local) {
        throw new Error('Global sources require absolute paths. Use a workspace binding for relative paths.')
      }
      if (request.scope === 'library') {
        const original = new Map(stored.library.sources.map(source => [source.id, source]))
        for (const source of settings.library.sources) {
          if (!isDeepStrictEqual(original.get(source.id), source)) await this.cache.read(source, root, false, true)
        }
      }
      if (!global && settings.binding && !isDeepStrictEqual(stored.library, settings.library)) {
        errors.push(...(await this.resolve(settings, settings.library.fallback, root, false)).errors)
      }
      if (errors.length) throw new Error(errors.join('; '))
      stored = await host.save(workspaceId, settings, request.revision!)
      this.cache.resetObservers()
    }
    if (action === 'switch') {
      if (request.revision !== undefined && request.revision !== stored.revision) throw new Error('Reload workflow settings before switching')
      if (!sessionId || scope.running) throw new Error('Switch requires an idle session')
      if (errors.length) throw new Error(errors.join('; '))
      await host.bind(sessionId, effective, workspaceId)
      this.pinned.delete(sessionId)
    }
    if (action === 'switch' || action === 'save' || action === 'refresh') {
      this.generation++
      this.changed()
    }
    if (global && action === 'save' && stored.binding) {
      return this.request(host, scope, { workspaceId, action: 'read' }, signal)
    }
    const session = sessionId && await host.session(sessionId, workspaceId)
    let lastGood: Info[] | undefined
    if (errors.length && !preview && action !== 'preview') {
      const key = JSON.stringify([workspaceId, root, effective, selection(settings, effective)])
      const last = this.previous.get(key)
      if (failedLoad && last) lastGood = last.sources
      if (last) errors.push(`Last valid snapshot: ${last.sources.map(row => row.revision).join(', ')}`)
    }
    return { ...stored, library: settings.library, binding: settings.binding, effective, sources, skills, errors, conflicts, refreshedAt: Date.now(),
      ...await host.impact(), ...(lastGood ? { lastGood } : {}),
      ...(sessionId ? { canSwitch: !scope.running } : {}),
      ...(session ? { session } : {}), ...(preview ? { preview } : {}) }
  }
}
