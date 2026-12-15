import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmod, mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { decodeSnapshot, encodeSnapshot, filteredPublication, loadSource } from '../lib/workflows/loader.js'

async function fixture(t, body = '[ref](notes.md)', branch = false) {
  const root = await mkdtemp(join(tmpdir(), 'workflow-filtered-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const live = join(root, 'live')
  const source = { id: 'one', name: 'Team', path: live, ...(branch ? { branch: 'main' } : {}) }
  const dir = join(live, 'skills', 'plan')
  await mkdir(dir, { recursive: true })
  for (const [name, bytes] of Object.entries({
    'SKILL.md': body, 'SKILL.zh-CN.md': '译稿', 'notes.md': 'approved', 'notes.zh-CN.md': '笔记',
    'only.zh-CN.md': 'unpaired', 'tool': Buffer.from([255, 0, 5]),
  })) await writeFile(join(dir, name), bytes)
  await chmod(join(dir, 'tool'), 0o755)
  if (branch) {
    const git = (...args) => execFileSync('git', args, { cwd: live })
    git('init', '-q', '-b', 'main')
    git('add', '.')
    git('-c', 'user.name=Fixture', '-c', 'user.email=test@example.org', 'commit', '-qm', 'approved', '--no-gpg-sign')
  }
  const cache = join(root, 'cache')
  const approved = await loadSource(source, root, cache)
  const payload = await encodeSnapshot(approved)
  return { root, source, cache, dir, approved, payload }
}

for (const branch of [false, true]) {
  test(`manual ${branch ? 'Git' : 'disk'} filtering uses only approved bytes and preserves provenance`, async t => {
    const { root, source, cache, dir, approved, payload } = await fixture(t, undefined, branch)
    const hidden = { ...source, hideCompanions: true }
    const expected = await loadSource(hidden, root, cache)
    const expectedPayload = await encodeSnapshot(expected)
    await writeFile(join(dir, 'notes.md'), 'unpublished')
    await rename(cache, join(root, 'previous'))
    const signal = new AbortController().signal
    const actual = await filteredPublication(source, approved.revision, payload, signal)
    assert.deepEqual(actual, { revision: expected.revision, payload: expectedPayload })
    await rename(source.path, join(root, 'gone'))
    assert.deepEqual(await filteredPublication(source, approved.revision, payload, signal), actual)
    const decoded = await decodeSnapshot(hidden, actual.revision, actual.payload)
    assert.equal(decoded.commit, approved.sourceCommit ?? '')
    assert.equal(decoded.paired, 2)
    assert.equal(decoded.skills.length, 1)
    const files = Object.fromEntries(decoded.files.map(row => [row.path, row]))
    assert.deepEqual(Object.keys(files), ['skills/plan/SKILL.md', 'skills/plan/notes.md', 'skills/plan/only.zh-CN.md', 'skills/plan/tool'])
    assert.equal(files['skills/plan/notes.md'].bytes.toString(), 'approved')
    assert.equal(files['skills/plan/tool'].executable, true)
    assert.deepEqual(files['skills/plan/tool'].bytes, Buffer.from([255, 0, 5]))
  })
}

test('manual filtering refuses corrupt or already filtered snapshots, mismatched source and cancellation', async t => {
  const { source, approved, payload } = await fixture(t)
  const signal = new AbortController().signal
  await assert.rejects(filteredPublication(source, '0'.repeat(64), payload, signal))
  await assert.rejects(filteredPublication(source, approved.revision, payload.slice(4), signal))
  await assert.rejects(filteredPublication({ ...source, branch: 'main' }, approved.revision, payload, signal))
  await assert.rejects(filteredPublication({ ...source, hideCompanions: true }, approved.revision, payload, signal))
  const hidden = await filteredPublication(source, approved.revision, payload, signal)
  await assert.rejects(filteredPublication(source, hidden.revision, hidden.payload, signal))
  await assert.rejects(filteredPublication(source, approved.revision, payload, AbortSignal.abort()), { name: 'AbortError' })
})

test('manual filtering validates direct links again after removing paired resources', async t => {
  const { source, approved, payload } = await fixture(t, '[translated](notes.zh-CN.md)')
  await assert.rejects(filteredPublication(source, approved.revision, payload, new AbortController().signal), /missing resource notes.zh-CN.md/)
})
