import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, symlink, truncate, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { SourceCache } from '../lib/workflows/cache.js'
import { loadSource, sourceChanged } from '../lib/workflows/loader.js'

const source = { id: 'team', name: 'Team', path: 'engineering/process' }
const body = '---\r\nname: plan\r\ndescription: >-\r\n  Plan changes\r\n---\r\n# Plan\r\n'
const descriptor = ['id: upstream', 'name: 团队', 'version: "1.0"', 'description: workflow', 'skillsDir: custom/set',
  'entry: plan', 'stages:', '  - { id: one, name: Begin, skill: plan }'].join('\n')

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-workflow-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const root = join(dir, 'repo with space')
  const folder = join(root, source.path)
  const cache = join(dir, 'cache')
  await mkdir(folder, { recursive: true })
  async function put(path, content) {
    const dest = join(folder, path)
    await mkdir(dirname(dest), { recursive: true })
    await writeFile(dest, content)
  }
  return { root, folder, cache, put, load: (args = source) => loadSource(args, root, cache) }
}

test('A: direct and repository paths; concurrent loads, binary resources and dirty updates', async t => {
  const { root, folder, load, put } = await fixture(t)
  await assert.rejects(load(), /no Skill/)
  await put('skills/plan/SKILL.md', body)
  const data = Buffer.from([0, 1, 255, 10])
  await put('skills/plan/assets/a b', data)
  const [first, same] = await Promise.all([load(), load({ ...source, path: folder })])
  assert.deepEqual(first, same)
  const [skill] = first.skills
  assert.equal(skill.content, '# Plan\r\n')
  assert.equal(skill.description, 'Plan changes')
  assert.notEqual(skill.resourcePath, join(folder, 'skills/plan'))
  assert.equal(await sourceChanged(source, root, first), false)
  await put('skills/plan/assets/a b', 'next')
  assert.equal(await sourceChanged(source, root, first), true)
  const next = await load()
  assert.notEqual(next.revision, first.revision)
  assert.deepEqual(await readFile(join(skill.resourcePath, 'assets/a b')), data)
  await put('extra/SKILL.md', 'plain body')
  await assert.rejects(load(), /Ambiguous/)
  assert.equal((await load({ ...source, subdir: 'skills' })).skills[0].name, 'plan')
})

test('B: custom directory wins; broken YAML, references and duplicate names never fall back to A', async t => {
  const { put, load } = await fixture(t)
  await put('extra/SKILL.md', 'plain body')
  await put('custom/set/plan/SKILL.md', body)
  await put('workflow.yaml', descriptor)
  const result = await load()
  assert.equal(result.id, source.id)
  assert.equal(result.name, '团队')
  assert.equal(result.version, '1.0')
  assert.deepEqual(result.stages, [{ id: 'one', name: 'Begin', skill: 'plan' }])
  assert.equal(result.entry, 'plan')
  assert.deepEqual(result.skills.map(s => s.name), ['plan'])
  for (const [bad, expected] of [
    ['name: [', /workflow.yaml/],
    ['skillsDir: ../bad', /skillsDir/],
    ['skillsDir: missing', /skillsDir/],
    [descriptor.replace('entry: plan', 'entry: missing'), /workflow.yaml.entry/],
    [descriptor.replace('skill: plan', 'skill: missing'), /stages\[0\].skill/],
  ]) {
    await put('workflow.yaml', bad)
    await assert.rejects(load(), expected)
  }
  await put('workflow.yaml', descriptor)
  await put('custom/set/copy/SKILL.md', body)
  await assert.rejects(load(), /duplicate Skill/)
  await put('custom/set/copy/SKILL.md', body.replace('name: plan', 'name: invalid/name'))
  await assert.rejects(load(), /invalid Skill name/)
})

test('Direct local Markdown references require resources but examples and remote links do not', async t => {
  const { put, load } = await fixture(t)
  await put('plan/SKILL.md', body + '[guide](./notes.md#section)\n[site](https://example.org/)\n```md\n[x](fake.md)\n```')
  await assert.rejects(load(), /missing resource .*notes.md/)
  await put('plan/notes.md', '# Section')
  assert.equal((await load()).skills.length, 1)
})

test('Disk refuses escaped subdirectories, linked resources and cancelled reads', async t => {
  const { root, folder, cache, load, put } = await fixture(t)
  await put('plan/SKILL.md', body)
  await assert.rejects(load({ ...source, subdir: '../' }), /subdir/)
  await assert.rejects(loadSource(source, root, cache, AbortSignal.abort()), { name: 'AbortError' })
  await symlink(root, join(folder, 'plan', 'link'), 'junction')
  await assert.rejects(load(), /link/)
})

test('A: opt-in pairs are isolated before link checks and publication, with separate cache entries', async t => {
  const { put, root } = await fixture(t)
  const hidden = { ...source, hideCompanions: true }
  let changes = 0
  const cache = new SourceCache(() => { changes++ })
  t.after(() => cache.close())
  await put('plan/SKILL.md', body + '[local](guide.zh-CN.md)')
  await put('plan/SKILL.zh-CN.md', '[draft](missing.md)')
  await put('plan/ref/guide.md', 'guide')
  await put('plan/ref/guide.zh-CN.md', 'translation')
  await put('plan/guide.zh-CN.md', 'unpaired')
  await put('plan/ref/check.md', 'guide')
  await put('plan/ref/check.zh-cn.md', 'other spelling')
  const original = await cache.read(source, root, false)
  const first = await cache.read(hidden, root, true)
  assert.notEqual(first.revision, original.revision)
  assert.equal(first.skills.length, 1)
  const skill = first.skills[0]
  assert.equal(skill.content, '# Plan\r\n[local](guide.zh-CN.md)')
  assert.equal(skill.description, 'Plan changes')
  for (const name of ['SKILL.zh-CN.md', 'ref/guide.zh-CN.md']) {
    await readFile(join(original.skills[0].resourcePath, name))
    await assert.rejects(readFile(join(skill.resourcePath, name)), { code: 'ENOENT' })
  }
  assert.equal(await readFile(join(skill.resourcePath, 'guide.zh-CN.md'), 'utf8'), 'unpaired')
  assert.equal(await readFile(join(skill.resourcePath, 'ref/check.zh-cn.md'), 'utf8'), 'other spelling')
  assert.equal((await cache.read({ ...source, hideCompanions: false }, root, false)).revision, original.revision)
  await put('plan/SKILL.zh-CN.md', 'new draft')
  await put('plan/ref/guide.zh-CN.md', 'new translation')
  assert.deepEqual(await cache.read(hidden, root, true), first)
  assert.equal(changes, 0)
  await put('plan/ref/guide.md', 'new guide')
  assert.notEqual((await cache.read(hidden, root, true)).revision, first.revision)
  assert.equal(changes, 1)
  await put('plan/SKILL.md', body + '[draft](ref/guide.zh-CN.md)')
  await assert.rejects(cache.read(hidden, root, true), /missing resource ref\/guide\.zh-CN\.md/)
  await cache.read(source, root, false)
})

test('A: companion files cannot replace an entry or bypass file type and aggregate limits', async t => {
  const { folder, load, put } = await fixture(t)
  const hidden = { ...source, hideCompanions: true }
  await put('plan/SKILL.zh-CN.md', 'draft')
  await assert.rejects(load(hidden), /no Skill/)
  await put('plan/SKILL.md', body)
  await truncate(join(folder, 'plan/SKILL.zh-CN.md'), 64 * 1024 * 1024 + 1)
  await assert.rejects(load(hidden), /size limit/)
  await put('plan/SKILL.zh-CN.md', 'draft')
  await put('plan/notes.md', 'notes')
  await symlink(folder, join(folder, 'plan/notes.zh-CN.md'), 'junction')
  await assert.rejects(load(hidden), /links and non-regular/)
})

function git(cwd, ...args) {
  return execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args],
    { cwd, encoding: 'utf8', stdio: 'pipe' }).trim()
}

test('Git: independent worktrees read a pinned local branch without switching or touching dirty files', async t => {
  const { root, cache, put } = await fixture(t)
  git(root, 'init', '-b', 'main')
  git(root, 'commit', '--allow-empty', '-m', 'empty')
  const a = join(dirname(root), 'a')
  const b = join(dirname(root), 'b')
  git(root, 'worktree', 'add', '-b', 'feature/a', a)
  git(root, 'worktree', 'add', '-b', 'fix/b', b)
  const binding = { ...source, branch: 'main', path: '.', subdir: source.path }
  const load = cwd => loadSource(binding, cwd, cache)
  await put('workflow.yaml', descriptor)
  await put('custom/set/plan/SKILL.md', body)
  const asset = 'custom/set/plan/assets/binary'
  const artifact = Buffer.from([1, 10, 0, 255])
  await put(asset, artifact)
  git(root, 'add', '.')
  git(root, 'commit', '-m', 'workflow')
  await put(asset, 'dirty')
  await writeFile(join(a, 'keep'), 'untracked')
  const state = () => [root, a, b].map(dir => [git(dir, 'branch', '--show-current'), git(dir, 'status', '--porcelain')])
  const before = state()
  const first = await load(a)
  assert.deepEqual(first, await load(b))
  assert.equal(first.revision, git(root, 'rev-parse', 'HEAD'))
  assert.equal(await sourceChanged(binding, a, first), false)
  assert.deepEqual(await readFile(join(first.skills[0].resourcePath, 'assets/binary')), artifact)
  assert.deepEqual(state(), before)
  git(root, 'commit', '-am', 'update')
  assert.equal(await sourceChanged(binding, a, first), true)
  const second = await load(a)
  assert.deepEqual(second, await load(b))
  assert.notEqual(second.revision, first.revision)
  assert.equal(await readFile(join(second.skills[0].resourcePath, 'assets/binary'), 'utf8'), 'dirty')
  git(root, 'branch', '-m', 'main', 'renamed')
  assert.equal(await sourceChanged(binding, a, second), true)
  await assert.rejects(load(a), /refs\/heads\/main/)
  await assert.rejects(loadSource({ ...binding, branch: 'renamed~1' }, root, cache))
})

test('B: branch tips track translations separately from the execution digest', async t => {
  const { root, put, load } = await fixture(t)
  git(root, 'init', '-b', 'main')
  const binding = { ...source, branch: 'main', path: '.', subdir: source.path, hideCompanions: true }
  await put('workflow.yaml', descriptor)
  await put('custom/set/plan/SKILL.md', body)
  const draft = 'custom/set/plan/SKILL.zh-CN.md'
  await put(draft, 'v1')
  git(root, 'add', '.')
  git(root, 'commit', '-m', 'initial')
  git(root, 'branch', 'prior')
  const initial = await load(binding)
  assert.equal(initial.sourceCommit, git(root, 'rev-parse', 'HEAD'))
  await assert.rejects(readFile(join(initial.skills[0].resourcePath, 'SKILL.zh-CN.md')), { code: 'ENOENT' })
  await put(draft, 'v2')
  git(root, 'commit', '-am', 'translation only')
  assert.equal(await sourceChanged(binding, root, initial), true)
  const refreshed = await load(binding)
  assert.equal(refreshed.revision, initial.revision)
  assert.equal(refreshed.skills[0].resourcePath, initial.skills[0].resourcePath)
  assert.equal(refreshed.sourceCommit, git(root, 'rev-parse', 'HEAD'))
  assert.equal(await sourceChanged(binding, root, refreshed), false)
  await put('custom/set/plan/SKILL.md', body + 'Updated')
  git(root, 'commit', '-am', 'execution')
  assert.notEqual((await load(binding)).revision, initial.revision)
  assert.deepEqual(await load({ ...binding, branch: 'prior' }), initial)
})
