import { createHash } from 'node:crypto'
import { lstat, mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, posix, resolve } from 'node:path'
import { parse } from 'yaml'
import { branchTip, diskTree, gitTree, relativeDir, type FileData, type Tree } from './source-tree.js'
import type { Loaded, LoadedSkill, Source, Stage } from './types.js'

const manifest = 'workflow.yaml'
const maxFiles = 8192
const decoder = new TextDecoder('utf-8', { fatal: true })
const watches = new WeakMap<Loaded, { key: string; verify?: Tree['verify'] }>()

function directory(path: string, root: string) {
  if (!path.trim()) throw new Error('Missing workflow path')
  return path === '~' || path.startsWith('~/') ? resolve(homedir(), path.slice(2)) : resolve(root, path)
}

// An observation is a hint to refresh, not an authorization or fallback to cached data.
export async function sourceChanged(source: Source, root: string, previous: Loaded, signal?: AbortSignal): Promise<boolean> {
  signal?.throwIfAborted()
  const watch = watches.get(previous)
  if (!watch || watch.key !== JSON.stringify([source, root])) return true
  try {
    if (source.branch !== undefined) {
      const tip = await branchTip(directory(source.path, root), source.branch, signal)
      return tip !== (previous.sourceCommit ?? previous.revision)
    }
    if (!watch.verify) return true
    await watch.verify(signal)
    return false
  } catch {
    signal?.throwIfAborted()
    return true
  }
}

function record(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label}: expected a mapping`)
  return value as Record<string, unknown>
}

function yaml(text: string, label: string) {
  try {
    return record(parse(text, { maxAliasCount: 0, prettyErrors: false, logLevel: 'error' }), label)
  } catch (error) {
    throw new Error(`${label}: invalid YAML: ${String(error)}`)
  }
}

function field(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${label}: expected a nonempty string`)
  return value.trim()
}

function textOf(file: FileData) {
  try { return decoder.decode(file.bytes) }
  catch { throw new Error(`${file.path}: invalid UTF-8`) }
}

function descriptor(file: FileData, source: Source) {
  const data = yaml(textOf(file), manifest)
  for (const key of Object.keys(data)) {
    if (!['id', 'name', 'version', 'description', 'skillsDir', 'stages', 'entry'].includes(key)) throw new Error(`${manifest}: unexpected field ${key}`)
  }
  const skillsDir = data.skillsDir === undefined ? 'skills' : relativeDir(field(data.skillsDir, 'workflow.yaml.skillsDir'), 'workflow.yaml.skillsDir')
  if (data.id !== undefined) field(data.id, 'workflow.yaml.id') // Source.id, not a repository declaration, owns this registration.
  const name = data.name === undefined ? source.name : field(data.name, 'workflow.yaml.name')
  const details: Pick<Loaded, 'description' | 'version' | 'stages' | 'entry'> = {}
  for (const key of ['description', 'version', 'entry'] as const) {
    if (data[key] !== undefined) details[key] = field(data[key], `${manifest}.${key}`)
  }
  if (data.stages !== undefined) {
    if (!Array.isArray(data.stages)) throw new Error('workflow.yaml.stages: expected a list')
    const ids = new Set<string>()
    details.stages = data.stages.map((row, index): Stage => {
      const label = `workflow.yaml.stages[${index}]`
      const item = record(row, label)
      const id = field(item.id, `${label}.id`)
      if (ids.has(id)) throw new Error(`${label}: duplicate stage id ${id}`)
      ids.add(id)
      return { id, name: field(item.name, `${label}.name`), skill: field(item.skill, `${label}.skill`) }
    })
  }
  return { skillsDir, name, details }
}

function skill(file: FileData): LoadedSkill {
  const path = file.path
  const text = textOf(file)
  const hasHeader = /^---[ \t]*(?:\r?\n|$)/.test(text)
  const front = hasHeader && /^---[ \t]*\r?\n([\s\S]*?)^---[ \t]*(?:\r?\n|$)/m.exec(text)
  if (hasHeader && !front) throw new Error(`${path}: unclosed frontmatter`)
  const header = front ? yaml(front[1]!, path) : undefined
  const content = front ? text.slice(front[0].length) : text
  if (!content.trim()) throw new Error(`${path}: empty Skill body`)
  const resourcePath = posix.dirname(path)
  const name = header ? field(header.name, `${path}.name`) : posix.basename(resourcePath)
  if (name.length > 64 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) throw new Error(`${path}: invalid Skill name ${name}`)
  const description = header ? field(header.description, `${path}.description`) : content.trim().split('\n')[0]!.trim().slice(0, 256)
  return { name, description, resourcePath, content }
}

// Check direct local file links, not URLs, code examples, or arbitrary prose.
function checkLinks(item: LoadedSkill, files: Map<string, FileData>) {
  let fence = ''
  for (const line of item.content.split('\n')) {
    const marker = /^ {0,3}(```|~~~)/.exec(line)?.[1]
    if (marker) { fence = fence === marker ? '' : fence || marker; continue }
    if (fence || line.startsWith('    ')) continue
    for (const match of line.replace(/`[^`]*`/g, '').matchAll(/\]\(([^()\s]+)\)/g)) {
      const link = match[1]!.split(/[?#]/)[0]!
      if (!link || link.startsWith('/') || link.includes(':') || link.startsWith('../') || !posix.extname(link)) continue
      let path: string
      try { path = decodeURIComponent(link) } catch { continue }
      if (!files.has(posix.join(item.resourcePath, path))) {
        throw new Error(`${item.resourcePath}/SKILL.md: missing resource ${link}`)
      }
    }
  }
}

async function candidates(tree: Tree, dir: string): Promise<string[]> {
  const found: string[] = []
  for (const name of await tree.list(dir)) {
    if (name.toLowerCase() === '.git') continue
    const path = posix.join(dir, name)
    if (await tree.kind(path) !== 'directory') continue
    if (await tree.kind(posix.join(path, 'SKILL.md'))) found.push(path)
  }
  return found
}

async function discover(tree: Tree, source: Source) {
  const kind = await tree.kind(manifest)
  if (kind) {
    if (kind !== 'file') throw new Error(`${manifest}: expected a regular file`)
    const files = await tree.read([manifest], 256 * 1024)
    const { skillsDir, name, details } = descriptor(files[0]!, source)
    let dir = '.'
    for (const part of skillsDir.split('/')) {
      dir = posix.join(dir, part)
      if (await tree.kind(dir) !== 'directory') throw new Error(`workflow.yaml.skillsDir: missing or unsafe directory ${dir}`)
    }
    return { name, details, files, dirs: await candidates(tree, dir) }
  }
  const direct = await candidates(tree, '.')
  const nested = await tree.kind('skills') === 'directory' ? await candidates(tree, 'skills') : []
  if (direct.length && nested.length) throw new Error('Ambiguous Skills directories: specify skills/ or set workflow.yaml.skillsDir')
  return { name: source.name, details: {} as Partial<Pick<Loaded, 'stages' | 'entry'>>, files: [], dirs: direct.length ? direct : nested }
}

async function collect(tree: Tree, dir: string, paths: string[], signal?: AbortSignal) {
  signal?.throwIfAborted()
  relativeDir(dir, 'Skill directory')
  for (const name of await tree.list(dir)) {
    if (name.toLowerCase() === '.git') continue
    const path = posix.join(dir, name)
    relativeDir(path, 'Skill resource')
    const kind = await tree.kind(path)
    if (kind === 'directory') await collect(tree, path, paths, signal)
    else if (kind === 'file') paths.push(path)
    else throw new Error(`${path}: links and non-regular resources are not supported`)
    if (paths.length > maxFiles) throw new Error(`Workflow exceeds ${maxFiles} files`)
  }
}

const companionSuffix = '.zh-CN.md'

function executionFiles(files: FileData[]) {
  const paths = new Set(files.map(file => file.path))
  return files.filter(({ path }) => {
    if (!path.endsWith(companionSuffix) || posix.basename(path).length === companionSuffix.length) return true
    // Exact sibling only: an unpaired localized resource is still part of the workflow.
    return !paths.has(path.slice(0, -companionSuffix.length) + '.md')
  })
}

// Build privately, then publish all resource roots at once. Identical loads
// converge on the same immutable directory, including concurrent refreshes.
async function publish(cache: string, files: FileData[], signal?: AbortSignal) {
  const hash = createHash('sha256')
  for (const { path, bytes, executable } of files) hash.update(JSON.stringify([path, bytes.length, executable])).update(bytes)
  const revision = hash.digest('hex')
  const target = resolve(cache, revision)
  const exists = async () => lstat(target).then(s => s.isDirectory(), (e: NodeJS.ErrnoException) => {
    if (e.code !== 'ENOENT') throw e
    return false
  })
  if (!await exists()) {
    await mkdir(cache, { recursive: true, mode: 0o700 })
    const stage = await mkdtemp(join(cache, '.loading-'))
    try {
      for (const { path, bytes, executable } of files) {
        signal?.throwIfAborted()
        const dest = join(stage, path)
        await mkdir(dirname(dest), { recursive: true, mode: 0o700 })
        await writeFile(dest, bytes, { flag: 'wx', mode: executable ? 0o500 : 0o400, signal })
      }
      signal?.throwIfAborted()
      await rename(stage, target).catch(async error => { if (!await exists()) throw error })
    } finally { await rm(stage, { recursive: true, force: true }) }
  }
  return { revision, target }
}

export async function loadSource(source: Source, root: string, cacheDir: string, signal?: AbortSignal): Promise<Loaded> {
  signal?.throwIfAborted()
  const base = directory(source.path, root)
  const subdir = relativeDir(source.subdir ?? '.', 'subdir')
  const tree = source.branch === undefined ? await diskTree(base, subdir, signal) : await gitTree(base, source.branch, subdir, signal)
  const { name, details, dirs, files } = await discover(tree, source)
  if (!dirs.length) throw new Error(`${base}/${subdir}: no Skill directories containing SKILL.md`)
  const paths: string[] = []
  for (const dir of dirs) await collect(tree, dir, paths, signal)
  // Validate the whole source (paths, types, file count and byte limit) before filtering.
  const collected = await tree.read(paths, 64 * 1024 * 1024)
  const resources = source.hideCompanions ? executionFiles(collected) : collected
  const byPath = new Map(resources.map(file => [file.path, file]))
  const names = new Set<string>()
  const skills = dirs.map(dir => {
    const file = byPath.get(posix.join(dir, 'SKILL.md'))
    if (!file) throw new Error(`${dir}/SKILL.md: missing regular file`)
    const item = skill(file)
    checkLinks(item, byPath)
    if (names.has(item.name)) throw new Error(`${file.path}: duplicate Skill name ${item.name}`)
    names.add(item.name)
    return item
  })
  if (details.entry && !names.has(details.entry)) throw new Error(`workflow.yaml.entry: unknown Skill ${details.entry}`)
  details.stages?.forEach(({ skill }, index) => {
    if (!names.has(skill)) throw new Error(`workflow.yaml.stages[${index}].skill: unknown Skill ${skill}`)
  })
  await tree.verify(signal)
  const snapshot = await publish(cacheDir, [...files, ...resources], signal)
  signal?.throwIfAborted()
  for (const item of skills) item.resourcePath = join(snapshot.target, item.resourcePath)
  // A translation-only commit changes the watched tip, not the execution revision.
  const revision = source.hideCompanions ? snapshot.revision : tree.commit ?? snapshot.revision
  const loaded: Loaded = { id: source.id, name, ...details, skills, revision }
  if (source.hideCompanions && tree.commit) loaded.sourceCommit = tree.commit
  const key = JSON.stringify([source, root])
  watches.set(loaded, tree.commit ? { key } : { key, verify: tree.verify })
  return loaded
}
