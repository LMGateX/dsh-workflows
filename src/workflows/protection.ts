import { lstat, realpath, stat } from 'node:fs/promises'
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import type { parseWorkflowDocument, WorkflowScope } from './host.js'
import { publicationIdentity, usesWorkspaceRoot } from './loader.js'
import { selection } from './settings.js'
import { SUPERPOWERS_ID, type Binding, type Library, type Source } from './types.js'

type Bindings = Pick<ReturnType<typeof parseWorkflowDocument>, 'library' | 'workspaces' | 'sessions'>
export type Protection = { protection: 'required'; sourceIds: string[] } |
  { protection: 'unknown' | 'restricted' | 'not_required' }

function contains(root: string, path: string) {
  const tail = relative(root, path)
  return !isAbsolute(tail) && tail !== '..' && !tail.startsWith('..' + sep)
}

// A new Skill may have no existing ancestors below its collection. Follow aliases
// of configured roots, but never mistake a dangling link for a missing directory.
async function canonicalDirectory(path: string) {
  let cursor = path
  for (;;) {
    const info = await lstat(cursor).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error
    })
    if (info) {
      const base = await realpath(cursor)
      if (!(await stat(base)).isDirectory()) throw new Error('Invalid workflow directory')
      return resolve(base, relative(cursor, path))
    }
    const parent = dirname(cursor)
    if (parent === cursor) throw new Error('Missing filesystem root')
    cursor = parent
  }
}

// No caller-supplied links, including intermediate links: a directory operation
// can affect either the link itself or its destination. Do not probe outside root.
async function targetPath(root: string, path: string, directoryOnly: boolean) {
  if (!isAbsolute(root) || !path.trim() || path.length > 4096 || isAbsolute(path) ||
      path === '~' || path.startsWith('~/') ||
      /[\\:\x00-\x1f]/.test(path) || path.split('/').includes('..')) return
  const base = await realpath(root)
  if (!(await stat(base)).isDirectory()) return
  const target = resolve(base, path)
  let cursor = base
  for (const part of relative(base, target).split(sep)) {
    cursor = resolve(cursor, part)
    const info = await lstat(cursor).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error
    })
    if (!info) break
    if (!info.isDirectory() && (directoryOnly || cursor !== target || !info.isFile() || info.nlink !== 1)) return
  }
  return { physical: target, logical: resolve(root, path) }
}

// Compare transaction identities, not labels or physical paths. Two spellings
// of a directory can physically overlap yet still have distinct cache guards.
function publication(source: Source, root: string | undefined) {
  if (usesWorkspaceRoot(source.path) && (!root || !isAbsolute(root))) throw new Error('Missing binding root')
  return publicationIdentity(source, root ?? '')
}

// Only start edits that this same session can preview and close through the tool.
export function eligibleSources(current: Binding, pinned: Binding, library: Library) {
  const selected = new Set([current.primary, ...current.extras])
  return [pinned.primary, ...pinned.extras].filter((key): key is string =>
    key !== null && key !== 'matt' && key !== SUPERPOWERS_ID && selected.has(key) &&
    (key === 'local' ? !current.local?.git && isDeepStrictEqual(current.local, pinned.local)
      : library.sources.some(row => row.id === key && !row.git)))
}

interface Target { key: string; source: Source; physical: string }
export type ProtectionPlan = { protection: 'required'; targets: Target[] } | { protection: 'unknown' | 'restricted' | 'not_required' }

/** Private host plan. Never return publication keys or paths to the caller. */
export async function planProtection(doc: Bindings | undefined, scope: WorkflowScope, path: string,
  roots: ReadonlyMap<string, string> = new Map(), directoryOnly = true): Promise<ProtectionPlan> {
  const { workspaceId, sessionId, root } = scope
  if (!sessionId) return { protection: 'restricted' }
  try {
    const target = await targetPath(root, path, directoryOnly)
    if (!target) return { protection: 'unknown' }
    if (!doc) return { protection: 'not_required' }
    const { library, workspaces, sessions } = doc
    const pin = Object.hasOwn(sessions, sessionId) ? sessions[sessionId] : undefined
    if (pin && pin.workspaceId !== workspaceId) return { protection: 'restricted' }
    const effective = Object.hasOwn(workspaces, workspaceId) ? workspaces[workspaceId]! : library.fallback
    const registered = new Set(library.sources.map(item => item.id))
    const sources = (binding: Binding) => selection({ library, binding }, binding).filter((item): item is Source =>
      item !== 'matt' && (item.id === 'local' || registered.has(item.id)))

    // Authors never adopt a session binding. Only this workspace’s selection
    // grants edit eligibility; all other consumers still count for protection.
    const editing = scope.authoringSession ? effective : pin?.binding
    const eligible = new Set(editing ? eligibleSources(effective, editing, library) : [])
    const editable = new Map<string, Source>()
    for (const source of sources(effective)) {
      if (eligible.has(source.id)) {
        const { key } = publication(source, root)
        if (!editable.has(key)) editable.set(key, source)
      }
    }

    const bound = new Map<string, string>()
    function add(binding: Binding, id?: string) {
      const base = id === workspaceId ? root : id && roots.get(id)
      for (const source of sources(binding)) {
        const item = publication(source, base)
        bound.set(item.key, item.path)
      }
    }
    add(library.fallback)
    for (const [id, binding] of Object.entries(workspaces)) add(binding, id)
    for (const saved of Object.values(sessions)) add(saved.binding, saved.workspaceId)

    const required = new Map<string, string>()
    for (const [key, directory] of bound) {
      const physical = await canonicalDirectory(directory)
      // An ancestor rename can also remove a configured symlink, not its referent.
      if (!contains(physical, target.physical) && !contains(target.physical, physical) &&
          !contains(target.logical, directory) && !contains(target.physical, directory)) continue
      if (!editable.has(key)) return { protection: 'restricted' }
      required.set(key, physical)
    }
    // Do not expose foreign binding order through the result.
    const targets = [...editable].filter(([key]) => required.has(key))
      .map(([key, source]) => ({ key, source, physical: required.get(key)! }))
    return targets.length ? { protection: 'required', targets } : { protection: 'not_required' }
  } catch {
    // Do not disclose other bindings, their paths or raw filesystem errors.
    return { protection: 'unknown' }
  }
}

/** A read-only check against one trusted binding snapshot. Never bind or load a Skill. */
export async function resolveProtection(doc: Bindings | undefined, scope: WorkflowScope, path: string,
  roots: ReadonlyMap<string, string> = new Map()): Promise<Protection> {
  const plan = await planProtection(doc, scope, path, roots, false)
  if (plan.protection !== 'required') return plan
  const sourceIds = plan.targets.map(item => item.source.id)
  // A partial list could invite writes while another publication remains live.
  if (Buffer.byteLength(JSON.stringify(sourceIds)) > 8000) return { protection: 'unknown' }
  return { protection: 'required', sourceIds }
}
