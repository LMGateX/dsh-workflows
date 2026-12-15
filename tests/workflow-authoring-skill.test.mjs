import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const collection = new URL('../examples/workflow-authoring/workflow-authoring/', import.meta.url)
for (const file of ['SKILL.md', 'SKILL.zh-CN.md']) {
  test(`${file}: scope and optional Guide discovery stay visible in both languages`, async () => {
    const text = await readFile(new URL(file, collection), 'utf8')
    const description = text.match(/^description: (.+)$/m)?.[1] ?? ''
    assert.ok(description.length <= 500, 'keep the scope visible under the default catalog limit')
    assert.match(description, /workflow collections|工作流集合/)
    assert.match(description, /member Skill|成员 Skill/)
    assert.match(description, /not standalone Skills|不用于独立 Skill/)
    assert.match(text, /general-purpose.*optional|通用.*非必需/)
    assert.match(text, /zero, one or several|零个、一个或多个/)
    assert.match(text, /`description`.*workflow name.*role|`description`.*工作流名称.*角色/)
    assert.match(text, /no member list|不列成员清单/)
    assert.match(text, /software-engineering-workflow/)
    assert.match(text, /directly.*specialist|直接.*专业 Skill/)
    assert.match(text, /same-named Skill|同名 Skill/)
  })

  test(`${file}: prepare once per editing cycle and validate at milestones`, async () => {
    const text = await readFile(new URL(file, collection), 'utf8')
    const calls = Array.from(text.matchAll(/`(\{[^`]+\})`/g), match => JSON.parse(match[1]))
    assert.deepEqual(calls, [
      { operation: 'prepare', path: 'list-lab' },
      { operation: 'validate', path: 'list-lab' },
    ])
    assert.match(text, /`state: ready`.*`protection: not_required`.*(?:without a transaction|不开事务)/)
    assert.match(text, /`state: ready`.*`protection: required`.*`created`.*`resumed`.*`edits`/)
    assert.match(text, /`state: blocked`.*(?:stop writing|停止写入).*(?:partial success|部分成功).*(?:stay open|事务保留)/)
    assert.match(text, /(?:per file or per turn|不逐文件、不逐轮)/)
    assert.match(text, /(?:scope expansion|扩大范围).*(?:binding changes|绑定变化).*(?:takeover|接管).*(?:session switch|换会话).*(?:loss of trusted context|丢失可信上下文)/)
    assert.match(text, /(?:stage checks|阶段检查).*(?:after fixes|修复复查).*(?:final acceptance|最终验收).*"validate".*(?:read-only|只读).*`diagnostics`.*`truncated`/)
    assert.match(text, /(?:passing a stage|阶段通过).*(?:pushing|推送).*(?:does not end|不结束)/)
    assert.match(text, /(?:agreed milestone with local approval|约定节点且获准本地应用).*`finish`/)
    assert.doesNotMatch(text, /first write each turn|每轮首次写入|Check each target|逐一传工作区相对路径|`begin`/)
    assert.match(text, /(?:never auto-binds|不会自动绑定).*(?:Unbinding keeps the files|解绑保留文件)/)
    assert.doesNotMatch(text, /outside (?:the )?live sources?|生效来源之外|operation: status/)
  })
}
