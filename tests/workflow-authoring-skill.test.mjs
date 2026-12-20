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

  test(`${file}: composing a short method keeps stops and requires a fresh decision`, async () => {
    const text = await readFile(new URL(file, collection), 'utf8')
    const section = text.split(/^## (?:Compose|编写)$/m)[1]?.split(/^## /m)[0] ?? ''
    assert.match(section, /caller, trigger and result|调用者、触发条件和结果/)
    assert.match(section, /`\[mode=persistent\]`/)
    assert.match(section, /observable result, limits and exceptions|可观察结果、限制和例外/)
    assert.match(section, /Never hide a required rule|不得把必守规则藏/)
    assert.match(section, /inputs, recipient and return check|输入、接收方和回验/)
    assert.match(section, /restore missing instructions.*fallback.*release|缺文恢复.*不可用.*释放时机/)
    assert.match(section, /complete current text.*loader and workflow.*fresh facts|加载器与生效工作流都允许时复用完整有效的正文.*新事实/)
    assert.match(section, /Honor mandatory calls|有强制调用要求仍须照做/)
    assert.match(section, /receipt is not the method|回执不是方法/)
    assert.match(section, /near miss and a must-stop case.*extra reads|易误选.*必须停止.*额外重读/)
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

test('the same complete methods still lead to different decisions and do not waive required calls', async () => {
  const guide = await readFile(new URL('../docs/workflow-author-guide.md', import.meta.url), 'utf8')
  assert.match(guide, /两次检查.*`complete`.*只说明本步.*不是送审或签收许可/)
  assert.match(guide, /11–19 .*补正并复测两例/)
  assert.match(guide, /11–20 .*仍核范围、候选和证据.*未固定就不送审/)
  assert.match(guide, /0\.8\.0 .*每次调用.*0\.9\.0 .*加载器和生效工作流都允许.*不复用上次决定/)
})
