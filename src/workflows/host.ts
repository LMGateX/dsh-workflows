import type { Agent } from '@deepseek-ai/dsh-agent'
import { ControlsError, freeze, id, increment, invalid, record, revision } from '../controls/validation.js'
import { immutableDocumentParser, type VersionedStorage } from '../controls/versioned-storage.js'
import { parseBinding, parseLibrary, parseSettings } from './contract.js'
import { SUPERPOWERS_ID } from './types.js'
import type { Binding, Library, Stored, WorkflowRequest, WorkflowSettings, WorkflowView } from './types.js'

export interface WorkflowScope {
  workspaceId: string
  root: string
  /** Trusted owner, not necessarily the requesting Agent. */
  sessionId?: string
  agent?: Agent
  running: boolean
}

export interface Guard { manual: boolean; held: boolean; active: string | null }

export interface WorkflowHost {
  guard(key: string): Promise<Guard | undefined>
  protect(key: string, guard: Guard, expected: number): Promise<void>
  scope(scope: object | undefined, signal?: AbortSignal): Promise<WorkflowScope | undefined>
  read(workspaceId: string): Promise<Stored>
  save(workspaceId: string, settings: WorkflowSettings, revision: number): Promise<Stored>
  usage(): Promise<Record<string, string[]>>
  impact(): Promise<Pick<WorkflowView, 'usage' | 'inheritingWorkspaceIds'>>
  session(sessionId: string, workspaceId: string): Promise<Binding | undefined>
  bind(sessionId: string, binding: Binding, workspaceId: string): Promise<void>
}

export type WorkflowHandler = (host: WorkflowHost, scope: WorkflowScope, request: WorkflowRequest, signal: AbortSignal) => Promise<WorkflowView>

// One CAS covers library removals, workspace references and revoked session pins.
// Session pinning does not invalidate an open settings editor.
interface WorkflowDocument {
  guards?: Record<string, Guard>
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

export const parseWorkflowDocument = immutableDocumentParser((value: unknown): WorkflowDocument => {
  const row = record(value, 'workflow state', ['revision', 'settingsRevision', 'library', 'workspaces', 'sessions', 'guards'])
  const guards = row.guards === undefined ? undefined : bindings<Guard>(row.guards, item => {
    const g = record(item, 'publication guard', ['manual', 'held', 'active'])
    if (typeof g.manual !== 'boolean' || typeof g.held !== 'boolean') invalid('invalid publication guard')
    return { manual: g.manual, held: g.held, active: g.active === null ? null : id(g.active, 'active revision') }
  })
  const doc = { ...(guards ? { guards } : {}), revision: revision(row.revision, 'revision'), settingsRevision: revision(row.settingsRevision, 'settingsRevision'),
    library: parseLibrary(row.library), workspaces: bindings(row.workspaces, parseBinding), sessions: bindings(row.sessions, item => {
      const saved = record(item, 'session workflow', ['workspaceId', 'binding'])
      return { workspaceId: id(saved.workspaceId, 'workspaceId'), binding: parseBinding(saved.binding) }
    }) }
  if (doc.settingsRevision > doc.revision) invalid('inconsistent settings revision')
  checkReferences(doc)
  return freeze(doc)
})

const initial = parseWorkflowDocument({ revision: 0, settingsRevision: 0, workspaces: {}, sessions: {},
  library: { sources: [], fallback: { primary: 'matt', extras: [], winners: {} } } })
function settings(doc: WorkflowDocument, key: string): Stored {
  return { revision: doc.settingsRevision, library: doc.library, binding: Object.hasOwn(doc.workspaces, key) ? doc.workspaces[key]! : null }
}

export function createWorkflowHost(open: () => Promise<VersionedStorage<WorkflowDocument>>,
  scope: WorkflowHost['scope'], signal: AbortSignal, beforeWrite?: () => Promise<void>,
  visibility?: () => Promise<ReadonlyMap<string, ReadonlySet<string>>>): WorkflowHost {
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
    async guard(key) { return (await read()).guards?.[key] },
    async protect(key, guard, expected) {
      await update(doc => {
        if (doc.settingsRevision !== expected) throw new ControlsError('revision-conflict', 'Reload workflow settings before publication')
        const guards = { ...doc.guards }
        if (guard.held || guard.manual) guards[key] = guard
        else delete guards[key]
        return { ...doc, guards }
      })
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
    async bind(key, value, workspaceId) {
      id(key, 'sessionId')
      const binding = parseBinding(value)
      await update(doc => JSON.stringify(pin(doc, key, workspaceId)) === JSON.stringify(binding)
        ? doc : { ...doc, sessions: { ...doc.sessions, [key]: { workspaceId, binding } } })
    },
    async save(key, value, expected) {
      id(key, 'workspaceId')
      const { library, binding } = parseSettings(value)
      const saved = await update(doc => {
        if (expected !== doc.settingsRevision) throw new ControlsError('revision-conflict', 'workflow settings changed; reload before saving')
        const workspaces = { ...doc.workspaces }
        if (binding === null) delete workspaces[key]
        else Object.defineProperty(workspaces, key, { value: binding, enumerable: true })
        const next = { ...doc, library, workspaces, settingsRevision: increment(expected) }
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
