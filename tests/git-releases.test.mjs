import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { inspectReleases, verifyRelease, updates } from '../lib/workflows/git-releases.js'

const signal = new AbortController().signal
const family = 'project tools/engineering/releases'
const trailer = v => `Workflow-Release: ${family}/${v}`
const ids = result => result.releases.map(s => s.subdir)

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'workflow-git-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  const write = (v, text = 'A') => {
    const path = join(root, family, v, 'skills/test/SKILL.md')
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, `---\nname: test\ndescription: Test\n---\n${text}`)
  }
  const commit = (footer, subject = 'chore: update') => {
    git('add', '.')
    git('commit', '-qm', subject, ...(footer ? ['-m', footer] : []))
  }
  const source = { path: join(root, family), name: '工程', id: 'example' }
  const inspect = (input = {}) => inspectReleases({ ...source, ...input }, signal)
  const init = async () => {
    git('init', '-q', '-b', 'main')
    git('config', 'user.name', 'Example')
    git('config', 'user.email', 'example@example.invalid')
    commit()
    const baseline = await inspect()
    const first = baseline.releases[0]
    return { baseline, first, check: () => updates(first, baseline.releases, signal) }
  }
  write('v1.0.0')
  return { git, write, commit, source, inspect, init, root }
}

test('local discovery normalizes paths, Git inspection ignores dirty files and keeps stable IDs', async t => {
  const { source, inspect, init, write, git, commit } = fixture(t)
  const local = await inspect({ path: dirname(source.path) })
  assert.deepEqual(ids(local), ['v1.0.0'])
  assert.deepEqual(await inspect({ path: join(source.path, 'v1.0.0') }), local)
  assert.deepEqual(await updates(local.releases[0], [], signal), { releases: [], warnings: [] })
  const { baseline, first, check } = await init()
  assert.notEqual(first.id, local.releases[0].id)
  write('v1.0.1')
  assert.deepEqual(await inspect({ path: dirname(source.path) }), baseline)
  assert.deepEqual(ids(await inspect({ branch: '-' })), ['v1.0.1', 'v1.0.0'])
  assert.deepEqual(ids(await check()), [])
  commit(trailer('v1.0.1'))
  assert.deepEqual(ids(await check()), ['v1.0.1'])
  assert.equal((await inspect()).releases[1].id, first.id)
  git('checkout', '--orphan', 'empty')
  git('rm', '-rf', '.')
  await verifyRelease(first, signal)
  assert.deepEqual(ids(await check()), ['v1.0.1'])
  await assert.rejects(verifyRelease({ ...first, git: { ...first.git, tree: first.git.commit } }, signal), /mismatch/)
})

test('one matching trailer and exact version delta, not titles, software releases or partial commits', async t => {
  const { write, commit, init, root } = fixture(t)
  const { check } = await init()
  writeFileSync(join(root, 'app.txt'), 'software')
  commit(undefined, 'release: gateway v2.0.0')
  assert.deepEqual(await check(), { releases: [], warnings: [] })
  write('v1.1.0'); commit(undefined, 'release(workflow): engineering v1.1.0')
  write('v1.2.0'); commit(trailer('v1.1.0'))
  write('v1.3.0'); commit([trailer('v1.3.0'), trailer('v1.3.0')].join('\n'))
  write('v1.4.0'); commit()
  write('v1.4.0', 'finish'); commit(trailer('v1.4.0'))
  write('v1.5.0'); write('v1.6.0'); commit(trailer('v1.5.0'))
  write('v1.7.0'); commit(trailer('v1.7.0').replace('engineering', 'deployment'))
  write('v1.8.0'); commit(trailer('v1.8.0'))
  write('v1.9.0-rc.1'); commit(trailer('v1.9.0-rc.1'))
  const result = await check()
  assert.deepEqual(ids(result), ['v1.9.0-rc.1', 'v1.8.0'])
  assert.equal(result.warnings.length, 7)
  write('v1.0.0', 'rewrite'); commit()
  assert.match((await check()).warnings[0], /changed or missing/)
})

test('follows a local branch and validates the original release through merges', async t => {
  const { git, write, commit, init } = fixture(t)
  const { check } = await init()
  git('checkout', '-qb', 'feature')
  write('v2.0.0'); commit(trailer('v2.0.0'))
  assert.deepEqual(ids(await check()), [])
  git('checkout', '-q', 'main')
  git('merge', '--no-ff', 'feature', '-m', 'merge release')
  assert.deepEqual(ids(await check()), ['v2.0.0'])
  git('checkout', '-qb', 'later')
  write('v2.1.0'); commit(trailer('v2.1.0'))
  git('checkout', '-q', 'main')
  git('merge', '--squash', 'later')
  commit()
  assert.deepEqual(ids(await check()), ['v2.0.0'])
})

test('all retained tips must be ancestors, replacements cannot spoof release history', async t => {
  const { git, write, commit, init } = fixture(t)
  const { first, check } = await init()
  write('v1.1.0'); commit(trailer('v1.1.0'))
  const second = (await check()).releases[0]
  git('replace', first.git.commit, second.git.commit)
  await verifyRelease(first, signal)
  assert.deepEqual(ids(await check()), ['v1.1.0'])
  git('replace', '-d', first.git.commit)
  git('commit', '--amend', '-qm', 'different message', '-m', trailer('v1.1.0'))
  const result = await updates(first, [first, second], signal)
  assert.deepEqual(ids(result), [])
  assert.match(result.warnings[0], /diverged/)
})

test('a valid previously skipped release remains discoverable despite a newer baseline', async t => {
  const { write, commit, init } = fixture(t)
  const { first, check } = await init()
  write('v1.1.0'); commit(trailer('v1.1.0'))
  write('v1.2.0'); commit(trailer('v1.2.0'))
  const newest = (await check()).releases[0]
  assert.deepEqual(ids(await updates(newest, [first, newest], signal)), ['v1.1.0'])
  await assert.rejects(updates(first, [], AbortSignal.abort()), { name: 'AbortError' })
})

test('Git reader does not lazily acquire missing objects from partial clones', async t => {
  const { git, root, init } = fixture(t)
  await init()
  git('config', 'uploadpack.allowFilter', 'true')
  const blob = git('rev-parse', `HEAD:${family}/v1.0.0/skills/test/SKILL.md`)
  const clone = mkdtempSync(join(tmpdir(), 'workflow-clone-'))
  t.after(() => rmSync(clone, { recursive: true, force: true }))
  git('clone', '-q', '--no-checkout', '--no-local', '--filter=blob:none', root, clone)
  const { gitReader } = await import('../lib/workflows/source-tree.js')
  const reader = gitReader(clone, signal)
  const missing = async () => (await reader(['rev-list', '--objects', '--all', '--missing=print'])).toString().includes(`?${blob}`)
  assert.equal(await missing(), true)
  await assert.rejects(reader(['cat-file', 'blob', blob]))
  assert.equal(await missing(), true)
})
