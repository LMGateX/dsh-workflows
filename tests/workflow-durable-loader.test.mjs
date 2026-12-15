import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { gunzipSync, gzipSync } from 'node:zlib'
import { chmod, mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { encodeSnapshot, loadSource, restoreSnapshot } from '../lib/workflows/loader.js'

const source = { id: 'team', name: 'Team', path: 'live', hideCompanions: true }
const body = '---\r\nname: plan\r\ndescription: Plan changes\r\n---\r\n[ref](references/notes.md)\r\n'
const data = Buffer.from([0, 255, 10, 34, 0])

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'workflow-durable-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  return root
}

for (const branch of [false, true]) {
  test(`restore published ${branch ? 'Git' : 'disk'} files with no working copy or previous cache`, async t => {
    const root = await fixture(t)
    const live = join(root, source.path)
    const skill = join(live, branch ? 'skills/plan' : 'plan')
    await mkdir(join(skill, 'references'), { recursive: true })
    await writeFile(join(skill, 'SKILL.md'), body)
    await writeFile(join(skill, 'SKILL.zh-CN.md'), 'private translation')
    await writeFile(join(skill, 'references/notes.md'), 'notes')
    await writeFile(join(skill, 'references/文件'), data)
    await chmod(join(skill, 'references/文件'), 0o755)
    if (branch) {
      const git = (...args) => execFileSync('git', args, { cwd: live })
      git('init', '-q', '-b', 'main'); git('add', '.')
      git('-c', 'user.name=Fixture', '-c', 'user.email=test@example.org', 'commit', '-qm', 'sample', '--no-gpg-sign')
    }
    const binding = branch ? { ...source, branch: 'main' } : source
    const old = join(root, 'old')
    const initial = await loadSource(binding, root, old)
    await rename(live, join(root, 'removed'))
    const payload = await encodeSnapshot({ ...initial })
    await rename(old, join(root, 'previous'))
    const renamed = { ...binding, id: 'new', name: 'Renamed' }
    const restored = await restoreSnapshot(renamed, initial.revision, payload, join(root, 'cache'))
    assert.equal(restored.revision, initial.revision)
    assert.equal(restored.id, 'new'); assert.equal(restored.name, 'Renamed')
    assert.equal(restored.sourceCommit, initial.sourceCommit)
    assert.deepEqual(restored.companions, { paired: 1, excluded: 1 })
    const path = restored.skills[0].resourcePath
    assert.notEqual(path, initial.skills[0].resourcePath)
    assert.deepEqual(restored.skills, [{ ...initial.skills[0], resourcePath: path }])
    assert.equal(await readFile(join(path, 'SKILL.md'), 'utf8'), body)
    assert.deepEqual(await readFile(join(path, 'references/文件')), data)
    assert.ok((await stat(join(path, 'references/文件'))).mode & 0o100)
    await assert.rejects(readFile(join(path, 'SKILL.zh-CN.md')), { code: 'ENOENT' })
    assert.equal(await encodeSnapshot(restored), payload)
    await assert.rejects(encodeSnapshot(restored, AbortSignal.abort()), { name: 'AbortError' })
    await assert.rejects(restoreSnapshot(renamed, initial.revision, payload, old, AbortSignal.abort()), { name: 'AbortError' })
    await assert.rejects(restoreSnapshot(renamed, '0'.repeat(64), payload, old))
    await assert.rejects(restoreSnapshot(renamed, initial.revision, payload + '!', old))
    await assert.rejects(restoreSnapshot(renamed, initial.revision, payload.slice(4), old))
    await assert.rejects(stat(old), { code: 'ENOENT' })
  })
}

test('filtered WFS1 lacks counts; WFS2 and unfiltered WFS1 retain the real pair count offline', async t => {
  const root = await fixture(t)
  const skill = join(root, source.path, 'plan')
  const cache = join(root, 'snapshot')
  await mkdir(skill, { recursive: true })
  await writeFile(join(skill, 'SKILL.md'), 'Plan')
  await writeFile(join(skill, 'SKILL.zh-CN.md'), 'Not published')
  const shown = { ...source, hideCompanions: false }
  const original = await loadSource(shown, root, cache)
  const hidden = await loadSource(source, root, cache)
  await rename(join(root, source.path), join(root, 'removed'))
  const visible = await restoreSnapshot(shown, original.revision, await encodeSnapshot(original), cache)
  assert.deepEqual(visible.companions, { paired: 1, excluded: 0 })
  const raw = gunzipSync(Buffer.from(await encodeSnapshot(hidden), 'base64')).toString()
  assert.match(raw, /^WFS2::1\n/)
  assert(!raw.includes('Not published'))
  const replace = header => gzipSync(raw.replace(/^WFS2::1/, header)).toString('base64')
  const legacy = await restoreSnapshot(source, hidden.revision, replace('WFS1:'), cache)
  assert.equal(Object.hasOwn(legacy, 'companions'), false)
  assert.equal(await encodeSnapshot(legacy), replace('WFS1:'))
  for (const count of ['-1', '01', '8192', 'NaN', '1:2']) {
    await assert.rejects(restoreSnapshot(source, hidden.revision, replace('WFS2::' + count), cache), /Invalid workflow snapshot/)
  }
  await assert.rejects(restoreSnapshot(shown, hidden.revision, replace('WFS2::1'), cache), /Invalid workflow snapshot/)
})

test('matching digest does not bypass snapshot layout, path, metadata or Skill validation', async t => {
  const root = await fixture(t)
  const cache = join(root, 'cache')
  async function reject(rows, error) {
    const hash = createHash('sha256')
    const chunks = ['WFS1:\n']
    for (const [path, content, mode = false] of rows) {
      const header = JSON.stringify([path, Buffer.byteLength(content), mode])
      hash.update(header).update(content)
      chunks.push(header, '\n', content)
    }
    const payload = gzipSync(chunks.join('')).toString('base64')
    await assert.rejects(restoreSnapshot(source, hash.digest('hex'), payload, cache), error)
  }
  const entry = ['plan/SKILL.md', 'Plan']
  for (const path of ['../outside', '/tmp/file', 'plan/.git/HEAD', 'plan/../other', 'plan//asset', 'orphan/x', 'plan/SKILL.zh-CN.md'])
    await reject([entry, [path, 'forbidden']])
  await reject([entry, entry])
  await reject([entry, ['plan/script', 'script', 1]])
  await reject([entry, ['skills/other/SKILL.md', 'ambiguous']])
  await reject([['plan/SKILL.md', body]], /missing resource/)
  await reject([['plan/SKILL.md', '']], /empty Skill/)
  await assert.rejects(stat(cache), { code: 'ENOENT' })
})
