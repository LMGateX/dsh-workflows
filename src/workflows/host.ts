import { isDeepStrictEqual } from 'node:util'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { ControlsError, boolean, freeze, id, increment, invalid, record, revision } from '../controls/validation.js'
import { immutableDocumentParser, type VersionedStorage } from '../controls/versioned-storage.js'
import { parseBinding, parseLibrary, parseSettings } from './contract.js'
import { SUPERPOWERS_ID } from './types.js'
import type { Binding, Library, Source, Stored, WorkflowRequest, WorkflowSettings, WorkflowView } from './types.js'

export interface WorkflowScope {
  workspaceId: string
  root: string
  /** Trusted owner, not necessarily the requesting Agent. */
  sessionId?: string
  /** Verified owner mode, inherited by its children. Not a workspace setting. */
  authoringSession?: boolean
  /** Live ordinary owner with document configuration enabled; never inherited. */
  mappingEnabled?: boolean
  agent?: Agent
  running: boolean
}

interface LegacyGuard { manual: boolean; held: boolean; active: string | null }
export interface Edit { owner: string; id: string; startedAt: number; baseRevision: string | null }
export interface Guard extends LegacyGuard {
  key: string
  revision: number
  edit?: Edit
  payload?: string
  stamp?: string
}

// One private record per source. No bodies, owner identities or resource paths in settings.
export const parsePublication = immutableDocumentParser((value: unknown): Guard => {
  const g = record(value, 'publication', ['revision', 'key', 'manual', 'held', 'active', 'edit', 'payload', 'stamp'])
  if (typeof g.manual !== 'boolean' || typeof g.held !== 'boolean') invalid('invalid publication flags')
  const digest = (x: unknown) => {
    if (typeof x !== 'string' || !/^[a-f0-9]{64}$/.test(x)) invalid('invalid publication digest')
    return x
  }
  const guard: Guard = { key: digest(g.key), revision: revision(g.revision, 'publication revision'),
    manual: g.manual, held: g.held, active: g.active === null ? null : digest(g.active) }
  if (g.edit !== undefined) {
    const e = record(g.edit, 'edit', ['owner', 'id', 'startedAt', 'baseRevision'])
    if (!g.held || e.baseRevision !== guard.active) invalid('invalid edit base')
    guard.edit = { owner: digest(e.owner), id: id(e.id, 'edit id'), startedAt: revision(e.startedAt, 'edit start'), baseRevision: guard.active }
  }
  if (g.payload !== undefined) {
    if (!guard.active || typeof g.payload !== 'string' || !g.payload.length || g.payload.length > 140 * 1024 * 1024) invalid('invalid publication snapshot')
    guard.payload = g.payload
    guard.stamp = id(g.stamp, 'snapshot stamp')
  } else if (g.stamp !== undefined) invalid('missing snapshot payload')
  return freeze(guard)
})

interface CompanionPolicy { sourceId: string; hideCompanions: boolean }

export interface WorkflowHost {
  guard(key: string): Promise<Guard>
  protect(guard: Guard, expectedSettings?: number): Promise<Guard>
  scope(scope: object | undefined, signal?: AbortSignal): Promise<WorkflowScope | undefined>
  read(workspaceId: string): Promise<Stored>
  setAuthoring(workspaceId: string, enabled: boolean, revision: number): Promise<void>
  save(workspaceId: string, settings: WorkflowSettings, revision: number, policy?: CompanionPolicy): Promise<Stored>
  usage(): Promise<Record<string, string[]>>
  impact(): Promise<Pick<WorkflowView, 'usage' | 'inheritingWorkspaceIds'>>
  session(sessionId: string, workspaceId: string): Promise<Binding | undefined>
  bind(sessionId: string, binding: Binding, workspaceId: string, expected?: { session: Binding | undefined; revision: number }): Promise<void>
}

export type WorkflowHandler = (host: WorkflowHost, scope: WorkflowScope, request: WorkflowRequest, signal: AbortSignal) => Promise<WorkflowView>

// One CAS covers library removals, workspace references and revoked session pins.
// Session pinning does not invalidate an open settings editor.
interface WorkflowDocument {
  sourceBirths?: Record<string, number>
  authoring?: Record<string, boolean>
  guards?: Record<string, LegacyGuard>
  revision: number
  settingsRevision: number
  library: Library
  workspaces: Record<string, Binding>
  sessions: Record<string, { workspaceId: string; binding: Binding }>
}

function bindings<T>(value: unknown, parse: (item: unknown) => T): Record<string, T> {
  return Object.fromEntries(Object.entries(record(value, 'bindings')).map(([key, item]) => [id(key, 'binding id'), parse(item)]))
}

function pin(doc: WorkflowDocument, key: string, workspaceId: string) {
  id(workspaceId, 'workspaceId')
  if (!Object.hasOwn(doc.sessions, key)) return undefined
  const item = doc.sessions[key]!
  if (item.workspaceId !== workspaceId) throw new ControlsError('access-denied', 'workflow session changed workspace')
  return item.binding
}

function references(binding: Binding): string[] {
  return binding.primary === null ? [] : [...(binding.primary === 'local' ? [] : [binding.primary]), ...binding.extras]
}

function usage(doc: WorkflowDocument, sessions = true, visible?: ReadonlyMap<string, ReadonlySet<string>>): Record<string, string[]> {
  const result = new Map<string, string[]>()
  function add(binding: Binding, label: string) {
    for (const key of references(binding)) {
      const rows = result.get(key) ?? []
      rows.push(label)
      result.set(key, rows)
    }
  }
  add(doc.library.fallback, 'default')
  for (const [key, item] of Object.entries(doc.workspaces)) add(item, 'workspace:' + (!visible || visible.has(key) ? key : '?'))
  if (sessions) for (const [key, item] of Object.entries(doc.sessions)) add(item.binding, 'session:' + (!visible || visible.get(item.workspaceId)?.has(key) ? key : '?'))
  return Object.fromEntries(result)
}

const available = (library: Library) => new Set(['matt', SUPERPOWERS_ID, ...library.sources.map(item => item.id)])
function checkReferences(doc: WorkflowDocument, sessions = true, redact = false, ids = available(doc.library)) {
  const missing = Object.entries(usage(doc, sessions, redact ? new Map() : undefined)).filter(([key]) => !ids.has(key))
  if (missing.length) invalid('missing workflow source: ' + missing.map(([key, labels]) => key + ' (' + labels.join(', ') + ')').join('; '))
}

function checkPolicies(doc: WorkflowDocument) {
  const versions = new Set(doc.library.sources.filter(item => item.versioned).map(item => item.id))
  function check(binding: Binding, session: boolean) {
    if (!session && binding.sessionMode !== undefined) invalid('session mode is only valid for a session')
    // parseBinding already ensures each ID is selected; only storage sees the full library.
    for (const id of binding.follow ?? []) {
      if (!versions.has(id)) invalid('follow requires a selected workflow release: ' + id)
    }
  }
  check(doc.library.fallback, false)
  for (const binding of Object.values(doc.workspaces)) check(binding, false)
  for (const item of Object.values(doc.sessions)) check(item.binding, true)
}

function family(source: Source) { return JSON.stringify([source.path, source.git?.branch]) }

// Derive the only permissible document from the latest CAS read. Even an explicit
// resource change is not permission to alter a release, binding or sibling family.
function changeCompanions(doc: WorkflowDocument, key: string, proposed: WorkflowSettings, policy: CompanionPolicy) {
  const selected = doc.library.sources.find(item => item.id === policy.sourceId)
  if (!selected?.versioned) invalid('select a registered workflow release')
  const target = family(selected)
  const sources = doc.library.sources.map(item => item.versioned && family(item) === target && !!item.hideCompanions !== policy.hideCompanions
    ? { ...item, hideCompanions: policy.hideCompanions } : item)
  const library = { ...doc.library, sources }
  if (!isDeepStrictEqual(proposed, { library, binding: settings(doc, key).binding }))
    invalid('only the entire selected release family companion policy may change')
  return { ...doc, library, settingsRevision: increment(doc.settingsRevision) }
}

// A settings save must not retarget an existing pin. Check the current document
// on every CAS attempt: a new session does not advance settingsRevision.
function checkReleaseChanges(doc: WorkflowDocument, library: Library) {
  const next = new Map(library.sources.map(source => [source.id, source]))
  const families = new Set(library.sources.filter(item => item.versioned).map(family))
  const existing = new Set<string>()
  const policies = new Map<string, Set<boolean>>()
  function remember(item: Source) {
    const key = family(item)
    const modes = policies.get(key) ?? new Set<boolean>()
    modes.add(!!item.hideCompanions)
    policies.set(key, modes)
    return modes.size
  }
  let occupied: Record<string, string[]> | undefined
  for (const source of doc.library.sources) {
    existing.add(source.id)
    if (source.versioned) remember(source)
    const replacement = next.get(source.id)
    if (replacement) {
      if (replacement.versioned !== source.versioned || (source.versioned &&
        (replacement.path !== source.path || replacement.subdir !== source.subdir ||
          !isDeepStrictEqual(replacement.git, source.git) || replacement.hideCompanions !== source.hideCompanions))) {
        invalid('register a new source ID to change workflow release: ' + source.id)
      }
    } else if (source.versioned) {
      if (source.git && families.has(family(source)))
        invalid('remove the entire Git workflow subscription, not an individual release')
      occupied ??= usage(doc)
      if (Object.hasOwn(occupied, source.id)) invalid('workflow release is still referenced: ' + source.id)
    }
  }
  // Old mixed families remain readable and removable, but cannot gain versions
  // until explicitly unified. A simultaneous removal cannot bypass this check.
  for (const source of library.sources) {
    if (source.versioned && !existing.has(source.id) && remember(source) > 1)
      invalid('unify companion policy before adding workflow releases')
  }
}

// Bind registration identity only to trusted, parsed source objects. Never accept a
// generation from client settings or expose internal storage metadata in a view.
const births = new WeakMap<Source, number>()
export function sourceBirth(source: Source) { return births.get(source) }

export const parseWorkflowDocument = immutableDocumentParser((value: unknown): WorkflowDocument => {
  const row = record(value, 'workflow state', ['revision', 'settingsRevision', 'library', 'workspaces', 'sessions', 'guards', 'authoring', 'sourceBirths'])
  const authoring = row.authoring === undefined ? undefined : bindings(row.authoring, item => boolean(item, 'authoring'))
  const guards = row.guards === undefined ? undefined : bindings<LegacyGuard>(row.guards, item => {
    const g = record(item, 'publication guard', ['manual', 'held', 'active'])
    if (typeof g.manual !== 'boolean' || typeof g.held !== 'boolean') invalid('invalid publication guard')
    return { manual: g.manual, held: g.held, active: g.active === null ? null : id(g.active, 'active revision') }
  })
  const sourceBirths = row.sourceBirths === undefined ? undefined
    : bindings(row.sourceBirths, value => revision(value, 'source birth'))
  const doc = { ...(sourceBirths && { sourceBirths }), ...(authoring && { authoring }), ...(guards && { guards }),
    revision: revision(row.revision, 'revision'), settingsRevision: revision(row.settingsRevision, 'settingsRevision'),
    library: parseLibrary(row.library), workspaces: bindings(row.workspaces, parseBinding), sessions: bindings(row.sessions, item => {
      const saved = record(item, 'session workflow', ['workspaceId', 'binding'])
      return { workspaceId: id(saved.workspaceId, 'workspaceId'), binding: parseBinding(saved.binding) }
    }) }
  if (doc.settingsRevision > doc.revision) invalid('inconsistent settings revision')
  checkReferences(doc)
  checkPolicies(doc)
  if (sourceBirths) {
    const sources = new Map(doc.library.sources.map(s => [s.id, s]))
    for (const [key, birth] of Object.entries(sourceBirths)) {
      const source = sources.get(key)
      if (!source || !birth || birth > doc.settingsRevision) invalid('invalid source birth')
      births.set(source, birth)
    }
  }
  return freeze(doc)
})

const initial = parseWorkflowDocument({ revision: 0, settingsRevision: 0, workspaces: {}, sessions: {},
  library: { sources: [], fallback: { primary: 'matt', extras: [], winners: {} } } })
function settings(doc: WorkflowDocument, key: string): Stored {
  return { authoringEnabled: doc.authoring?.[key] === true, revision: doc.settingsRevision, library: doc.library, binding: Object.hasOwn(doc.workspaces, key) ? doc.workspaces[key]! : null }
}

export function createWorkflowHost(open: () => Promise<VersionedStorage<WorkflowDocument>>,
  scope: WorkflowHost['scope'], signal: AbortSignal, beforeWrite?: () => Promise<void>,
  visibility?: () => Promise<ReadonlyMap<string, ReadonlySet<string>>>,
  publication?: (key: string) => Promise<VersionedStorage<Guard>>): WorkflowHost {
  async function read() {
    signal.throwIfAborted()
    const raw = await (await open()).read()
    signal.throwIfAborted()
    return raw === undefined ? initial : parseWorkflowDocument(raw)
  }
  async function update(change: (doc: WorkflowDocument) => WorkflowDocument): Promise<WorkflowDocument> {
    const store = await open()
    for (;;) {
      const doc = await read()
      const next = change(doc)
      if (next === doc) return doc
      const parsed = parseWorkflowDocument({ ...next, revision: increment(doc.revision) })
      if (beforeWrite) await beforeWrite()
      signal.throwIfAborted()
      if (await store.compareAndSwap(doc.revision, parsed)) return parsed
    }
  }
  return {
    scope,
    async guard(key) {
      if (!publication) throw new Error('Workflow publication storage unavailable')
      const raw = await (await publication(key)).read()
      signal.throwIfAborted()
      if (raw === undefined) {
        const legacy = (await read()).guards?.[key]
        return { key, revision: 0, ...(legacy ?? { manual: false, held: false, active: null }) }
      }
      const saved = parsePublication(raw)
      if (saved.key !== key) invalid('publication key mismatch')
      return saved
    },
    async protect(guard, expectedSettings) {
      if (!publication) throw new Error('Workflow publication storage unavailable')
      const next = parsePublication({ ...guard, revision: increment(guard.revision) })
      const store = await publication(next.key)
      if (beforeWrite) await beforeWrite()
      if (expectedSettings !== undefined && (await read()).settingsRevision !== expectedSettings)
        throw new ControlsError('revision-conflict', 'Reload workflow settings before publication')
      signal.throwIfAborted()
      if (!await store.compareAndSwap(guard.revision, next)) throw new ControlsError('revision-conflict', 'Publication changed; recheck status')
      return next
    },
    async read(key) { return settings(await read(), id(key, 'workspaceId')) },
    async usage() { return usage(await read(), true, await visibility?.()) },
    async impact() {
      const visible = await visibility?.()
      const doc = await read()
      return { usage: usage(doc, true, visible),
        ...(visible ? { inheritingWorkspaceIds: [...visible.keys()].filter(key => !Object.hasOwn(doc.workspaces, key)) } : {}) }
    },
    async session(key, workspaceId) {
      return pin(await read(), id(key, 'sessionId'), workspaceId)
    },
    async bind(key, value, workspaceId, expected) {
      id(key, 'sessionId')
      const binding = parseBinding(value)
      await update(doc => {
        const current = pin(doc, key, workspaceId)
        // Recheck on every CAS retry: a concurrent pin does not advance settingsRevision.
        if (expected && (expected.revision !== doc.settingsRevision || !isDeepStrictEqual(current, expected.session)))
          throw new ControlsError('revision-conflict', 'workflow binding changed; reload before switching')
        return isDeepStrictEqual(current, binding) ? doc
          : { ...doc, sessions: { ...doc.sessions, [key]: { workspaceId, binding } } }
      })
    },
    async setAuthoring(key, enabled, expected) {
      id(key, 'workspaceId')
      boolean(enabled, 'enabled')
      await update(doc => {
        if (expected !== doc.settingsRevision) throw new ControlsError('revision-conflict', 'workflow settings changed; reload before saving')
        if ((doc.authoring?.[key] === true) === enabled) return doc
        const authoring = { ...doc.authoring, [key]: enabled }
        if (!enabled) delete authoring[key]
        return { ...doc, authoring, settingsRevision: increment(expected) }
      })
    },
    async save(key, value, expected, policy) {
      id(key, 'workspaceId')
      const { library, binding } = parseSettings(value)
      const change = policy === undefined ? undefined : { sourceId: id(policy.sourceId, 'sourceId'),
        hideCompanions: boolean(policy.hideCompanions, 'hideCompanions') }
      const saved = await update(doc => {
        if (expected !== doc.settingsRevision) throw new ControlsError('revision-conflict', 'workflow settings changed; reload before saving')
        if (change) return changeCompanions(doc, key, { library, binding }, change)
        const workspaces = { ...doc.workspaces }
        if (binding === null) delete workspaces[key]
        else Object.defineProperty(workspaces, key, { value: binding, enumerable: true })
        const next = { ...doc, library, workspaces, settingsRevision: increment(expected) }
        checkReleaseChanges(doc, library)
        // Existing 0.23 registrations keep their original token. Removal drops the
        // birth; a later registration of the same ID and path gets a fresh one.
        const known = new Set(doc.library.sources.map(s => s.id))
        const entries = library.sources.flatMap(({ id }) => {
          if (!known.has(id)) return [[id, next.settingsRevision] as const]
          if (doc.sourceBirths && Object.hasOwn(doc.sourceBirths, id)) return [[id, doc.sourceBirths[id]!] as const]
          return []
        })
        if (entries.length) next.sourceBirths = Object.fromEntries(entries)
        else delete next.sourceBirths
        const ids = available(library)
        // Removing a legacy collision must revoke pins, never silently switch them to the built-in.
        const hadCustom = doc.library.sources.some(source => source.id === SUPERPOWERS_ID)
        const hasCustom = library.sources.some(source => source.id === SUPERPOWERS_ID)
        if (!hadCustom && hasCustom) invalid('reserved source id: ' + SUPERPOWERS_ID)
        if (hadCustom && !hasCustom) ids.delete(SUPERPOWERS_ID)
        checkReferences(next, false, visibility !== undefined, ids)
        // Do not leave a reusable source ID in a historical session after removal.
        next.sessions = Object.fromEntries(Object.entries(doc.sessions).map(([session, pin]) => [session,
          references(pin.binding).every(source => ids.has(source)) ? pin : { ...pin, binding: { primary: null, extras: [], winners: {} } }]))
        return next
      })
      return settings(saved, key)
    },
  }
}
