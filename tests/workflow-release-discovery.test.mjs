import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { compareVersions, isVersion } from '../lib/workflows/versions.js'
import { parseWorkflowRequest, parseLibrary } from '../lib/workflows/contract.js'
import { discoverReleases } from '../lib/workflows/loader.js'
import { selection } from '../lib/workflows/settings.js'
import { planProtection } from '../lib/workflows/protection.js'

test('release names are exact and compare numeric identifiers without Number rounding', () => {
  const names = ['v0.0.0', 'v1.0.0-1', 'v1.0.0-A', 'v1.0.0-alpha', 'v1.0.0-alpha.2', 'v1.0.0-alpha.10',
    'v1.0.0-rc.1', 'v1.0.0', 'v2.0.0', 'v9007199254740992.0.0', 'v9007199254740993.0.0']
  assert.ok(names.every(isVersion))
  assert.deepEqual([...names].reverse().sort(compareVersions), names)
  for (const bad of ['v1', 'V1.2.3', 'v1.00.1', 'v1.2.3-01', 'v1.2.3+', 'v1.2.3+build', 'v1.2.3-',
    'v1.2.3-rc..2', 'v1.2.3/x', '../v1.2.3', 'latest', 'v1.2.3-' + 'a'.repeat(128)]) assert.equal(isVersion(bad), false)
})

test('discovery is separate from save, and only a single release per family can be selected', () => {
  const source = { id: 'one', name: 'Family', path: '/data/releases' }
  const request = { action: 'discover', source, workspaceId: 'W' }
  assert.deepEqual(parseWorkflowRequest(request), request)
  for (const bad of [{ revision: 0 }, { scope: 'library' }, { settings: {} }, { source: { ...source, path: 'relative' } },
    { source: { ...source, branch: 'main' } }, { source: { ...source, subdir: 'v1.0.0' } }]) {
    assert.throws(() => parseWorkflowRequest({ ...request, ...bad }), { code: 'invalid-input' })
  }
  const first = { ...source, versioned: true, subdir: 'v1.0.0' }
  const fallback = { primary: 'one', extras: [], winners: {} }
  const second = { ...first, id: 'two', subdir: 'v2.0.0' }
  for (const bad of [{ branch: 'main' }, { subdir: 'latest' }, { path: './releases' }, { versioned: false }, { subdir: first.subdir }]) {
    assert.throws(() => parseLibrary({ sources: [first, { ...second, ...bad }], fallback }), { code: 'invalid-input' })
  }
  const library = parseLibrary({ sources: [first, second], fallback })
  assert.throws(() => selection({ library }, { ...fallback, extras: ['two'] }), /one release/)
})

test('direct and nested layouts work; ignore symlinks and unrelated trees; prepare isolates old releases', async t => {
  const root = await mkdtemp(join(tmpdir(), 'release-scope-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const path = join(root, 'releases')
  for (const version of ['v1.0.0/check', 'v2.0.0/skills/check', 'v3.0.0/deeper/skills/check', '.staging/check']) {
    await mkdir(join(path, version), { recursive: true })
    await writeFile(join(path, version, 'SKILL.md'), 'Check')
  }
  await symlink('v1.0.0', join(path, 'v9.0.0'))
  await mkdir(join(path, 'v8.0.0'))
  await symlink('../v1.0.0', join(path, 'v8.0.0/skills'))
  assert.deepEqual(await discoverReleases(path, new AbortController().signal), ['v2.0.0', 'v1.0.0'])
  await assert.rejects(discoverReleases(path, AbortSignal.abort()), { name: 'AbortError' })
  const old = { id: 'old', name: 'Test', path, versioned: true, subdir: 'v1.0.0' }
  const binding = { primary: old.id, extras: [], winners: {} }
  const doc = { library: { sources: [old], fallback: binding }, sessions: {}, workspaces: {} }
  const prepare = dir => planProtection(doc, { root, workspaceId: 'W', sessionId: 'A' }, dir)
  for (const dir of ['skills', 'releases/v4.0.0']) assert.equal((await prepare(dir)).protection, 'not_required')
  assert.equal((await prepare('releases')).protection, 'restricted')
})
