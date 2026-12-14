import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, truncate, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { validateCollection } from '../lib/workflows/validate.js'

async function fixture(t) {
  const base = await mkdtemp(join(tmpdir(), 'workflow-validate-'))
  t.after(() => rm(base, { recursive: true, force: true }))
  const root = join(base, 'workspace')
  async function put(path, body) {
    const file = join(root, path)
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, body)
    return file
  }
  return { root, put, check: (path = '.') => validateCollection(root, path) }
}

test('validation reads the current tree without publishing, persisting or requiring a binding', async t => {
  const { root, put, check } = await fixture(t)
  const path = 'draft/skills/write/SKILL.md'
  const body = '[guide](./ref/guide.md#header)\n```md\n[example](ignore.md)\n```'
  const file = await put(path, body)
  await put('draft/skills/write/ref/guide.md', 'guide')
  await put('draft/skills/write/ref/guide.zh-CN.md', '译文')
  await put('draft/skills/write/SKILL.zh-CN.md', '草稿')
  const before = await readdir(root, { recursive: true })
  const result = await check('draft')
  assert.deepEqual(result, { valid: true, skillCount: 1, pairedCount: 2, diagnostics: [], truncated: false })
  assert.deepEqual(await check(join(root, 'draft')), result)
  assert.deepEqual(await check('draft/skills'), result)
  assert.deepEqual(await readdir(root, { recursive: true }), before)
  assert.equal(await readFile(file, 'utf8'), body)
  await put(path, '[x](ref/guide.zh-CN.md)')
  await put('draft/skills/write/orphan.zh-CN.md', '可执行资源')
  const warnings = await check('draft')
  assert.equal(warnings.valid, true)
  assert.deepEqual(warnings.diagnostics.map(d => d.code), ['companion-reference', 'unpaired-companion'])
  assert.ok(warnings.diagnostics.every(d => d.severity === 'warning'))
})

test('entry and reference failures use loader rules without echoing content', async t => {
  const { root, put, check } = await fixture(t)
  await put('empty/SKILL.zh-CN.md', 'not an entry')
  assert.deepEqual((await check()).diagnostics.map(d => d.code), ['no-skills', 'unpaired-companion'])
  const entry = '---\nname: shared\ndescription: private description\n---\nprivate body'
  await put('one/SKILL.md', entry)
  await put('two/SKILL.md', entry + ' [link](private-destination.md)')
  await put('bad/SKILL.md', '---\nname: private value\ndescription: x\n---\nx')
  const result = await check()
  assert.equal(result.valid, false)
  assert.deepEqual(result.diagnostics.map(d => d.code), ['invalid-skill', 'missing-resource', 'duplicate-name', 'unpaired-companion'])
  assert.ok(!JSON.stringify(result).includes(root))
  assert.doesNotMatch(JSON.stringify(result), /private/)
  await put('skills/nested/SKILL.md', 'nested')
  assert.equal((await check()).diagnostics[0].code, 'ambiguous-collection')
})

test('validation rejects traversal, links, oversized resources and cancellation', async t => {
  const { root, put, check } = await fixture(t)
  await put('draft/a/SKILL.md', 'entry')
  await put('../workspace-other/draft/outside/SKILL.md', 'not permitted')
  const outside = join(dirname(root), 'workspace-other')
  await symlink(outside, join(root, 'alias'), 'junction')
  for (const path of ['', '~/draft', './draft/../draft', '../workspace-other/draft', join(outside, 'draft'), 'alias/draft', '.git']) {
    const result = await check(path)
    assert.equal(result.valid, false, path)
    assert.equal(result.diagnostics[0].code, 'unsafe-or-unavailable-path')
    assert.ok(!JSON.stringify(result).includes(outside))
  }
  const file = await put('draft/a/SKILL.zh-CN.md', 'translation')
  await truncate(file, 64 * 1024 * 1024 + 1)
  assert.equal((await check('draft')).valid, false)
  await writeFile(file, 'restored')
  await symlink(outside, join(root, 'draft/a/link'), 'junction')
  assert.equal((await check('draft')).valid, false)
  await assert.rejects(validateCollection(root, 'draft', AbortSignal.abort()), { name: 'AbortError' })
})

test('diagnostics stay bounded; a flood of warnings cannot mask an error', async t => {
  const { put, check } = await fixture(t)
  await put('a/SKILL.md', '[draft](SKILL.zh-CN.md)\n'.repeat(100))
  await put('a/SKILL.zh-CN.md', 'translation')
  await put('b/SKILL.md', '---\nname: invalid')
  const result = await check()
  assert.equal(result.valid, false)
  assert.equal(result.truncated, true)
  assert.ok(result.diagnostics.some(d => d.severity === 'error'))
  assert.ok(Buffer.byteLength(JSON.stringify(result)) < 8192)
})
