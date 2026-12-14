import { isAbsolute, relative, sep } from 'node:path'
import { AmbiguousCollection, companionSuffix, executionFiles, parseSkills, readCollection } from './loader.js'
import { diskTree, relativeDir } from './source-tree.js'

type Diagnostic = { code: string; severity: 'error' | 'warning'; path?: string }
export type ValidationResult = {
  valid: boolean
  skillCount: number
  pairedCount: number
  diagnostics: Diagnostic[]
  truncated: boolean
}

// The workspace comes from the owner, never the tool request. Walk *from* it so
// diskTree checks each component rather than realpath-ing an untrusted base.
function workspacePath(root: string, path: string) {
  const parts = path.split(/[\\/]/)
  if (!isAbsolute(root) || !path.trim() || parts[0] === '~' || parts.includes('..')) {
    throw new Error('Invalid collection path')
  }
  const local = isAbsolute(path) ? relative(root, path) || '.' : path
  return relativeDir(local.split(sep).join('/'), 'collection')
}

// Read only the current disk tree. Never materialize, encode, bind or cache it.
export async function validateCollection(root: string, path: string, signal?: AbortSignal): Promise<ValidationResult> {
  signal?.throwIfAborted()
  const result: ValidationResult = { valid: true, skillCount: 0, pairedCount: 0, diagnostics: [], truncated: false }
  function report(code: string, file?: string) {
    const warning = code === 'unpaired-companion' || code === 'companion-reference'
    if (!warning) result.valid = false
    // Only collection-relative filenames, never YAML values, link text or filesystem errors.
    const issue: Diagnostic = { code, severity: warning ? 'warning' : 'error' }
    if (file && Buffer.byteLength(JSON.stringify(file)) <= 256) issue.path = file
    else if (file) result.truncated = true
    if (result.diagnostics.length < 20) result.diagnostics.push(issue)
    else {
      result.truncated = true
      if (!warning && result.diagnostics.every(item => item.severity === 'warning')) result.diagnostics[0] = issue
    }
  }
  let tree
  try {
    tree = await diskTree(root, workspacePath(root, path), signal)
  } catch {
    signal?.throwIfAborted()
    report('unsafe-or-unavailable-path')
    return result
  }
  try {
    const orphans: string[] = []
    const { dirs, collected } = await readCollection(tree, signal, file => orphans.push(file))
    await tree.verify(signal)
    signal?.throwIfAborted()
    result.skillCount = dirs.length
    if (!dirs.length) report('no-skills')
    const execution = new Set(executionFiles(collected))
    const paired = new Set<string>()
    for (const file of collected) {
      if (!execution.has(file)) paired.add(file.path)
      else if (file.path.endsWith(companionSuffix)) orphans.push(file.path)
    }
    result.pairedCount = paired.size
    parseSkills(dirs, collected, { paired, report })
    for (const file of orphans) report('unpaired-companion', file)
  } catch (error) {
    signal?.throwIfAborted()
    report(error instanceof AmbiguousCollection ? 'ambiguous-collection' : 'unsafe-unreadable-or-changed-collection')
  }
  return result
}
