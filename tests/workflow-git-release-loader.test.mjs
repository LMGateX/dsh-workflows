import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { SourceCache } from '../lib/workflows/cache.js'
import { decodeSnapshot, loadSource, publicationIdentity, sourceChanged, sourceStamp } from '../lib/workflows/loader.js'
import { resolveProtection } from '../lib/workflows/protection.js'

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'workflow-release-loader-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const repo = join(root, 'repo')
  const parent = 'project tools/releases'
  const version = 'v1.0.0'
  const path = join(repo, parent)
  const skill = join(path, version, 'skills/plan')
  await mkdir(skill, { recursive: true })
  const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim()
  git('init', '-q', '-b', 'main')
  await writeFile(join(skill, 'SKILL.md'), 'Released')
  await writeFile(join(skill, 'file'), 'stable bytes')
  git('add', '.')
  git('-c', 'user.name=Fixture', '-c', 'user.email=test@example.org', 'commit', '-qm', 'baseline', '--no-gpg-sign')
  const source = { id: 'plan', name: 'Plan', path, subdir: version, versioned: true,
    git: { branch: 'main', commit: git('rev-parse', 'HEAD'), tree: git('rev-parse', `HEAD:${parent}/${version}`) } }
  return { root, repo, skill, source, git }
}

test('Git release is read from its verified object, independent of checkout and branch lifetime', async t => {
  const { root, skill, source, git } = await fixture(t)
  await writeFile(join(skill, 'SKILL.md'), 'Unpublished')
  const cache = join(root, 'cache')
  const first = await loadSource(source, root, cache)
  assert.equal(first.skills[0].content, 'Released')
  assert.equal(first.sourceCommit, source.git.commit)
  git('switch', '-qc', 'other')
  git('branch', '-D', 'main')
  await rename(source.path, join(root, 'moved'))
  assert.equal(await sourceStamp(source, root), source.git.commit)
  assert.equal(await sourceChanged(source, root, first), false)
  assert.deepEqual(await loadSource(source, root, cache), first)
  const wrong = { ...source, git: { ...source.git, tree: git('rev-parse', 'HEAD^{tree}') } }
  await assert.rejects(loadSource(wrong, root, cache))
  const key = row => publicationIdentity(row, root).key
  assert.notEqual(key(source), key(wrong))
  assert.notEqual(key(source), key({ ...source, git: undefined }))
  assert.notEqual(key(source), key({ ...source, git: undefined, branch: 'main' }))
})

test('a release containing links outside the Skill directories cannot be published', async t => {
  const { root, source, git } = await fixture(t)
  await symlink('skills/plan', join(source.path, source.subdir, 'alias'))
  git('add', '.')
  git('-c', 'user.name=Fixture', '-c', 'user.email=test@example.org', 'commit', '-qm', 'link', '--no-gpg-sign')
  source.git.commit = git('rev-parse', 'HEAD')
  source.git.tree = git('rev-parse', 'HEAD:project tools/releases/v1.0.0')
  await assert.rejects(loadSource(source, root, join(root, 'cache')), /regular release entry/)
})

test('Git release snapshot persists across restart, with checked provenance and no editable guard', async t => {
  const { root, repo, source } = await fixture(t)
  let saved
  const host = {
    async guard(key) { return saved ?? { key, revision: 0, manual: false, held: false, active: null } },
    async protect(next) { return saved = { ...next, revision: next.revision + 1 } },
  }
  const cache = new SourceCache(() => {})
  const first = await cache.read(source, root, true, false, host).finally(() => cache.close())
  assert.ok(saved.payload)
  const wrong = { ...source, git: { ...source.git, commit: '0'.repeat(40) } }
  await assert.rejects(decodeSnapshot(wrong, saved.active, saved.payload), /Invalid workflow snapshot/)
  await rename(repo, join(root, 'offline'))
  const restored = new SourceCache(() => {})
  t.after(() => restored.close())
  const second = await restored.read(source, root, true, true, host)
  assert.equal(second.revision, first.revision)
  assert.equal(second.sourceCommit, source.git.commit)
  assert.equal(await readFile(join(second.skills[0].resourcePath, 'file'), 'utf8'), 'stable bytes')
  for (const op of ['begin', 'finish', 'manual', 'takeover', 'apply', 'hold']) {
    await assert.rejects(restored.operate(source, root, host, 0, op, 'user'), /immutable/)
  }
  assert.equal(saved.revision, 1)
})

test('prepare cannot open a transaction against a registered Git release', async t => {
  const { repo, source } = await fixture(t)
  const scope = { workspaceId: 'w', sessionId: 's', root: repo }
  const binding = { primary: source.id, extras: [], winners: {} }
  const doc = { library: { sources: [source], fallback: binding }, workspaces: {},
    sessions: { s: { workspaceId: 'w', binding } } }
  assert.deepEqual(await resolveProtection(doc, scope, 'project tools/releases/v1.0.0'), { protection: 'restricted' })
  assert.deepEqual(await resolveProtection(doc, scope, 'project tools/releases/v1.0.1'), { protection: 'not_required' })
})
