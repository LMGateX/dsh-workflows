import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const collection = new URL('../examples/workflow-authoring/workflow-authoring/', import.meta.url)
for (const file of ['SKILL.md', 'SKILL.zh-CN.md']) {
  test(`${file}: resolve each target before editing, validate the collection independently of preview`, async () => {
    const text = await readFile(new URL(file, collection), 'utf8')
    const calls = Array.from(text.matchAll(/`(\{[^`]+\})`/g), match => JSON.parse(match[1]))
    assert.deepEqual(calls, [
      { operation: 'resolve', path: 'list-lab/skills/check-range/SKILL.md' },
      { operation: 'validate', path: 'list-lab' },
    ])
    assert.match(text, /"resolve"[\s\S]*`required`.*`sourceIds`.*`sourceId`.*`status`.*`begin`/)
    assert.match(text, /`not_required`.*(?:without a transaction|不开事务)/)
    assert.match(text, /`restricted`.*`unknown`.*(?:stop writing|停止写入)/)
    assert.match(text, /"validate".*(?:read-only|只读).*`diagnostics`.*`truncated`[\s\S]*`preview`/)
    assert.match(text, /(?:each turn|每轮).*(?:resume|恢复).*(?:scope changes|范围变化).*(?:binding changes|绑定变化)/)
    assert.match(text, /(?:never auto-binds|不会自动绑定).*(?:Unbinding keeps the files|解绑保留文件)/)
    assert.doesNotMatch(text, /outside (?:the )?live sources?|生效来源之外|operation: status/)
  })
}
