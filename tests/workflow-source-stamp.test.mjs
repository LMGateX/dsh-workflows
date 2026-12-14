import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import test from 'node:test'
import { publicationIdentity, sourceLocation, sourceStamp } from '../lib/workflows/loader.js'

const source = { id: 'team', name: 'Team', path: 'process' }

test('publication key shares lexical locations without merging branches', () => {
  const root = tmpdir()
  const key = sourceLocation(source, root)
  assert.deepEqual(publicationIdentity(source, root), { path: join(root, 'process'),
    key: createHash('sha256').update(JSON.stringify([key, false])).digest('hex') })
  assert.equal(key, sourceLocation({ ...source, id: 'local', name: 'Other', path: root, subdir: './process//.', hideCompanions: true }, root))
  assert.notEqual(key, sourceLocation({ ...source, branch: 'main' }, root))
  assert.notEqual(key, sourceLocation(source, join(root, 'other')))
  assert.throws(() => sourceLocation({ ...source, subdir: '../outside' }, root), /relative directory/)
})

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'workflow-stamp-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const dir = join(root, source.path)
  await mkdir(dir)
  return { root, dir }
}

for (const folder of ['plan', 'skills/plan']) {
  test(`metadata stamp tracks only Skill subtrees: ${folder}`, async t => {
    const { root, dir } = await fixture(t)
    const stamp = () => sourceStamp(source, root)
    const empty = await stamp()
    const skill = join(dir, folder)
    await mkdir(join(skill, 'references'), { recursive: true })
    await writeFile(join(skill, 'SKILL.md'), '---\nunfinished')
    const first = await stamp()
    assert.notEqual(first, empty)
    await writeFile(join(dir, 'README.md'), 'unrelated')
    await mkdir(join(dir, 'docs'))
    assert.equal(await stamp(), first)
    const resource = join(skill, 'references/example')
    await writeFile(resource, 'one')
    const second = await stamp()
    assert.notEqual(second, first)
    await writeFile(resource, 'longer')
    const third = await stamp()
    assert.notEqual(third, second)
    await rename(resource, resource + '.md')
    assert.notEqual(await stamp(), third)
    await symlink('example.md', resource)
    await assert.rejects(stamp(), /links and non-regular/)
    await assert.rejects(sourceStamp(source, root, AbortSignal.abort()), { name: 'AbortError' })
  })
}

test('branch stamp uses local tip even without a Skill tree', async t => {
  const { root, dir } = await fixture(t)
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim()
  git('init', '-q', '-b', 'main')
  git('-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid', 'commit', '-q', '--no-gpg-sign', '--allow-empty', '-m', 'fixture')
  assert.equal(await sourceStamp({ ...source, branch: 'main' }, root), git('rev-parse', 'HEAD'))
})
