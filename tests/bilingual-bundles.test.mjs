import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative, sep } from 'node:path'
import test from 'node:test'
import './fixtures/runtime-host.mjs'

// The fixture redirects this import to the selected archive's loader on release reruns.
const { loadSource } = await import('../src/workflows/loader.ts')
const root = process.env.DSH_MATTPOCOCK_BUNDLE_ROOT ?? join(import.meta.dirname, '..')

async function files(dir) {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true })
  return entries.filter(entry => !entry.isDirectory()).map(entry => {
    assert.ok(entry.isFile(), entry.name)
    return relative(dir, join(entry.parentPath, entry.name)).split(sep).join('/')
  }).sort()
}

for (const [id, skillCount, pairCount, resourceCount] of [
  ['mattpocock', 27, 50, 29],
  ['superpowers', 15, 66, 15],
]) {
  const dir = join(root, 'bilingual', id)
  test(`${id}: bilingual inventory matches all baseline pairs and SHA-256 digests`, async () => {
    const baseline = JSON.parse(await readFile(join(dir, 'baseline.json'), 'utf8'))
    assert.equal(baseline.authority, 'en')
    assert.equal(baseline.locale, 'zh-CN')
    assert.equal(baseline.pairs.length, pairCount)
    const inventory = await files(dir)
    assert.equal(inventory.length, 3 + pairCount * 2 + resourceCount)
    assert.deepEqual(inventory.filter(path => !path.startsWith('skills/')), ['LICENSE', 'README.md', 'baseline.json'])
    assert.deepEqual(inventory.filter(path => path.startsWith('skills/') && path.endsWith('.md')),
      baseline.pairs.flatMap(pair => [pair.original, pair.translation]).sort())
    for (const pair of baseline.pairs) {
      assert.equal(pair.translation, pair.original.replace(/\.md$/, '.zh-CN.md'))
      for (const key of ['original', 'translation']) {
        const bytes = await readFile(join(dir, pair[key]))
        assert.equal(createHash('sha256').update(bytes).digest('hex'), pair[`${key}Sha256`], pair[key])
      }
    }
  })

  test(`${id}: isolated Skills retain original bodies and resources without Chinese companions`, async t => {
    const cache = await mkdtemp(join(tmpdir(), 'dsh-bilingual-'))
    t.after(() => rm(cache, { recursive: true, force: true }))
    const source = { id, name: id, path: dir, hideCompanions: true }
    const { skills } = await loadSource(source, root, cache)
    const original = join(dir, 'skills')
    assert.equal(skills.length, skillCount)
    assert.deepEqual(skills.map(skill => skill.name).sort(), (await readdir(original)).sort())
    let markdown = 0
    for (const skill of skills) {
      const folder = join(original, skill.name)
      const entry = await readFile(join(folder, 'SKILL.md'), 'utf8')
      assert.equal(skill.content, entry.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, ''), skill.name)
      const expected = (await files(folder)).filter(path => !path.endsWith('.zh-CN.md'))
      assert.deepEqual(await files(skill.resourcePath), expected, skill.name)
      for (const path of expected) {
        if (path.endsWith('.md')) markdown++
        assert.deepEqual(await readFile(join(skill.resourcePath, path)), await readFile(join(folder, path)), `${id}/${skill.name}/${path}`)
      }
    }
    assert.equal(markdown, pairCount)
  })
}

test('Matt bilingual edition flattens categories without modifying any vendored Skill files', async () => {
  const vendor = join(root, 'vendor/mattpocock-skills/skills')
  const copy = join(root, 'bilingual/mattpocock/skills')
  const originals = await files(vendor)
  const flatten = path => path.replace(/^(engineering|productivity)\//, '')
  assert.deepEqual((await files(copy)).filter(path => !path.endsWith('.zh-CN.md')), originals.map(flatten).sort())
  for (const path of originals) {
    assert.deepEqual(await readFile(join(copy, flatten(path))), await readFile(join(vendor, path)), path)
  }
})
