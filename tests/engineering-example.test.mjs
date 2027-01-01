import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { loadSource } from '../lib/workflows/loader.js'

const root = fileURLToPath(new URL('../', import.meta.url))
const source = { id: 'example', name: 'Engineering', path: 'examples/engineering-workflow' }
const names = [
  'engineering-guide', 'requirement-analysis', 'technical-design', 'task-planning', 'implementation',
  'bug-diagnosis', 'verification', 'code-review-project', 'documentation', 'release-check',
]
const templates = new Map([
  ['requirement-analysis', 'acceptance.md'], ['task-planning', 'plan.md'], ['verification', 'evidence.md'],
])

test('engineering example: both modes load ten Skills and isolation retains only execution resources', async t => {
  const cache = await mkdtemp(join(tmpdir(), 'dsh-engineering-example-'))
  t.after(() => rm(cache, { recursive: true, force: true }))
  const original = await loadSource(source, root, cache)
  const isolated = await loadSource({ ...source, hideCompanions: true }, root, cache)
  for (const loaded of [original, isolated]) {
    assert.equal(loaded.name, source.name)
    assert.deepEqual(loaded.skills.map(s => s.name).sort(), [...names].sort())
  }

  for (const skill of isolated.skills) {
    const before = original.skills.find(s => s.name === skill.name)
    assert.equal(skill.content, before.content)
    assert.equal(skill.description, before.description)
    const template = templates.get(skill.name)
    const files = ['SKILL.md']
    if (template) {
      assert.ok(skill.content.includes(`](${template})`), skill.name)
      files.push(template)
    }
    assert.deepEqual((await readdir(skill.resourcePath)).sort(), files.sort())
    for (const file of files) {
      const companion = file.replace(/\.md$/, '.zh-CN.md')
      const english = await readFile(join(skill.resourcePath, file), 'utf8')
      const chinese = await readFile(join(before.resourcePath, companion), 'utf8')
      assert.equal(english, await readFile(join(before.resourcePath, file), 'utf8'))
      assert.match(chinese, /\p{Script=Han}/u)
      assert.deepEqual(chinese.match(/`[^`]+`/g), english.match(/`[^`]+`/g), `${skill.name}/${file}`)
    }
  }
})

test('optional authoring pack exposes only the English entry and its three references when paired drafts are hidden', async t => {
  const cache = await mkdtemp(join(tmpdir(), 'workflow-authoring-'))
  t.after(() => rm(cache, { recursive: true, force: true }))
  const loaded = await loadSource({ ...source, path: 'examples/workflow-authoring', hideCompanions: true }, root, cache)
  assert.deepEqual(loaded.skills.map(row => row.name), ['workflow-authoring'])
  const [skill] = loaded.skills
  const companion = await readFile(join(root, 'examples/workflow-authoring', skill.name, 'SKILL.zh-CN.md'), 'utf8')
  assert.deepEqual(companion.match(/`[^`]+`/g), skill.content.match(/`[^`]+`/g))
  assert.match(skill.content, /ordinary Guide Skills/)
  for (const text of [skill.content, companion]) {
    assert.doesNotMatch(text, /\blease\b|\brenew\b|expiry|续租|租约|到期/i)
    assert.match(text, /"prepare"[\s\S]*`edits`.*`sourceId`.*`editId`.*`baseRevision`/)
    assert.match(text, /`preview`[\s\S]*`finish`[\s\S]*`cancel`[\s\S]*`status`.*`active`.*`held`/)
  }
  assert.match(companion, /导航 Skill/)
  for (const text of [skill.content, companion]) assert.doesNotMatch(text, /workflow\.yaml|skillsDir/)
  const guide = await readFile(join(skill.resourcePath, 'references', 'collaboration-tools.md'), 'utf8')
  const translated = await readFile(join(root, 'examples/workflow-authoring', skill.name, 'references', 'collaboration-tools.zh-CN.md'), 'utf8')
  assert.deepEqual(translated.match(/`[^`]+`/g), guide.match(/`[^`]+`/g))
  for (const text of [skill.content, companion]) {
    assert.match(text, /`workflows_edit`/)
    assert.match(text, /references\/collaboration-tools(?:\.zh-CN)?\.md/)
  }
  for (const text of [skill.content, companion, guide, translated]) {
    assert.doesNotMatch(text, /workflows_(?:window|worktree|resource|decision)\b|put-workflow|put-task-reference|put-ticket|set-task-progress|put-decision|adopt-decision-recommendation/)
  }
  assert.deepEqual((await readdir(skill.resourcePath)).sort(), ['SKILL.md', 'references'])
  assert.deepEqual((await readdir(join(skill.resourcePath, 'references'))).sort(), ['collaboration-tools.md', 'terminology.md', 'versioned-release.md'])
})

test('document mapping is a standalone ordinary lookup, not a persistent or authoring method', async t => {
  const cache = await mkdtemp(join(tmpdir(), 'workflows-mapping-'))
  t.after(() => rm(cache, { recursive: true, force: true }))
  const path = 'examples/workflows-mapping'
  const loaded = await loadSource({ ...source, path, hideCompanions: true }, root, cache)
  assert.deepEqual(loaded.skills.map(s => s.name), ['workflows-mapping'])
  const [skill] = loaded.skills
  const companion = await readFile(join(root, path, skill.name, 'SKILL.zh-CN.md'), 'utf8')
  assert.deepEqual(companion.match(/`[^`]+`/g), skill.content.match(/`[^`]+`/g))
  assert.deepEqual(await readdir(skill.resourcePath), ['SKILL.md'])
  for (const text of [skill.content, companion]) {
    assert.doesNotMatch(text, /\[mode=persistent\]|workflows_edit/)
    for (const key of ['workflows_mapping', 'help', 'mapped', 'next', 'configuration', 'expectedRevision',
      'operationId', 'delivery', 'decisions', 'collection', 'current', 'control.yaml', 'return_verified']) {
      assert.ok(text.includes(key), key)
    }
  }
})
