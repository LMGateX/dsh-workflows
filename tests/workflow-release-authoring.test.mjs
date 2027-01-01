import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { loadSource } from '../lib/workflows/loader.js'
import { authoringSource } from '../lib/workflows/settings.js'
import { validateCollection } from '../lib/workflows/validate.js'

const root = fileURLToPath(new URL('../', import.meta.url))
const reference = 'references/versioned-release'
const text = file => readFile(join(authoringSource.path, 'workflow-authoring', file), 'utf8')

test('built-in authoring keeps the release procedure reachable without exposing the companion', async t => {
  assert.deepEqual(await validateCollection(root, authoringSource.path), {
    valid: true, skillCount: 1, pairedCount: 4, diagnostics: [], truncated: false,
  })
  const cache = await mkdtemp(join(tmpdir(), 'release-authoring-'))
  t.after(() => rm(cache, { recursive: true, force: true }))
  const { skills: [skill] } = await loadSource(authoringSource, root, cache)
  assert.ok(skill.content.includes(`](${reference}.md)`))
  assert.equal(await readFile(join(skill.resourcePath, `${reference}.md`), 'utf8'), await text(`${reference}.md`))
  await assert.rejects(readFile(join(skill.resourcePath, `${reference}.zh-CN.md`)), { code: 'ENOENT' })
})

test('both presets preserve the project agreement and require confirmation before a new release', async () => {
  const english = await text('SKILL.md')
  const chinese = await text('SKILL.zh-CN.md')
  assert.match(english, /across sessions.*ask the user.*persistent project documentation/)
  assert.match(chinese, /跨会话.*请用户.*持久记录/)
  assert.match(english, /Versioned .*default recommendation.*Workflow-Release.*In-place/s)
  assert.match(chinese, /版本化发版.*默认推荐.*Workflow-Release.*原地更新/s)
  assert.ok(chinese.includes(`](${reference}.zh-CN.md)`))

  const en = await text(`${reference}.md`)
  const zh = await text(`${reference}.zh-CN.md`)
  const tokens = body => body.match(/```[\s\S]*?```|`[^`\n]+`/g)
  assert.deepEqual(tokens(zh), tokens(en))
  for (const body of [en, zh]) {
    for (const token of ['`v1.2.0-rc.1`', '`v1.2.0`', '`+build`']) assert.ok(body.includes(token), token)
    assert.match(body, /explicit user confirmation.*before creating|制包前.*用户明确确认/)
    assert.match(body, /real copies.*hard links|真实副本.*硬链接/)
    assert.match(body, /Never overwrite.*existing target|不得覆盖.*已有目标/)
    assert.match(body, /`finish`.*Git.*(?:separate authorization|分别授权)/)
    assert.match(body, /manually switched while idle|空闲时才能手动切换/)
  }
})

test('Git publication uses a single scoped tree addition, not a product release title', async () => {
  for (const lang of ['', '.zh-CN']) {
    const body = await text(`${reference}${lang}.md`)
    const example = body.match(/^```text\n([^`]+)\n```$/m)?.[1]
    assert.equal(example, 'release(workflow): list-lab v1.2.0\n\nWorkflow-Release: list-lab/releases/v1.2.0')
    assert.match(body, /Creative work.*any number of commits|创作.*不限次数/)
    assert.match(body, /one commit introduce one complete new version|一个提交中首次引入一个完整的新版本/)
    assert.match(body, /exactly one `Workflow-Release`|恰好有一条 `Workflow-Release`/)
    assert.match(body, /committed tree.*trailer.*squash|已提交的文件树和尾注.*squash/)
    assert.match(body, /equivalent project checks.*same checks at delivery|项目等价校验.*交付时沿用同一套检查/)
    assert.match(body, /sole parent.*`git rev-parse <commit>:<path>`.*even if restored|唯一父提交.*`git rev-parse <commit>:<path>`.*恢复也不接受/)
    assert.match(body, /historical versions.*baseline|历史版本作为基线/)
    assert.match(body, /latest stable release.*pin|最新稳定版或固定/)
  }
})

test('release guidance separates the package inventory from the runtime companion policy', async () => {
  for (const lang of ['', '.zh-CN']) {
    const body = await text(`${reference}${lang}.md`)
    assert.match(body, /Keep agreed companion drafts in the package|约定交付的伴生稿.*保留在包中/)
    assert.match(body, /`X\.zh-CN\.md`.*`X\.md`/)
    assert.match(body, /`pairedCount`.*not exclusions|`pairedCount`.*不是排除数/)
    assert.match(body, /ask the user to unify the family policy|请用户先统一家族策略/)
  }
})
