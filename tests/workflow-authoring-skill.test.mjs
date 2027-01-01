import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

test('the shipped bilingual guide follows the independent workflow authoring path', async () => {
  const text = await readFile(new URL('../docs/bilingual-authoring.md', import.meta.url), 'utf8')
  const section = text.split('## 从编辑到发布')[1].split('## ')[0]
  assert.match(section, /独立.*作者指南.*等价校验/)
  assert.match(section, /有工具时.*`prepare`.*`ready`.*`blocked`/)
  assert.match(section, /检查执行树.*有工具时.*`validate`.*独立模式.*等价校验/)
})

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

  test(`${file}: missing tools allow independent work, never bypass protection`, async () => {
    const text = await readFile(new URL(file, collection), 'utf8')
    assert.match(text, /`workflows_edit` is absent.*bound mutable source.*pending transaction|没有 `workflows_edit`.*已绑定的可变来源.*未决事务/)
    assert.match(text, /Independent Git.*repository.*branch.*paths.*one release commit|Git 独立模式.*仓库.*分支.*路径.*单提交/)
    assert.match(text, /Independent local.*ordinary files.*in-place.*stop|独立本地目录.*普通文件.*原地更新.*停写/)
    assert.match(text, /`state: blocked`.*refusal.*never switch|`state: blocked`.*拒绝.*不得改走/)
    assert.match(text, /equivalent project checks.*gaps.*stop|项目等价校验.*缺口.*停止/)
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

test('authoring references distinguish agent document bindings from adoption of one recommendation', async () => {
  for (const suffix of ['.md', '.zh-CN.md']) {
    const reference = await readFile(new URL('references/collaboration-tools' + suffix, collection), 'utf8')
    assert.match(reference, /Document mappings|文档映射/)
    for (const item of ['workflows_mapping', 'help', 'mapped', 'next', 'expectedRevision', 'configuration', 'operationId',
      'delivery', 'decisions', 'collection', 'branch', 'control', 'fields', 'unmap', 'handoff']) assert.ok(reference.includes(item), item)
    assert.match(reference, /ordinary main session|普通主会话/)
    assert.match(reference, /`workflows_recommendation`.*`prepare`.*`adopt`/)
    assert.match(reference, /personal confirmation|本人确认/)
    assert.match(reference, /not a human reply|不是人工答复/)
    assert.match(reference, /`workflows_inbox`/)
    const examples = await Promise.all(['requirement-analysis', 'task-planning'].map(name =>
      readFile(new URL(`../../engineering-workflow/skills/${name}/SKILL${suffix}`, collection), 'utf8')))
    for (const text of [reference, ...examples]) {
      assert.doesNotMatch(text, /workflows_(?:record|assign|delegate|responsibility|team|audit|controls|history|decision|worktree)\b/)
    }
  }
})

test('workflow format examples read the supplied originals without embedding a binding or a grant', async () => {
  const { parseDeliveryMapping, extractDelivery } = await import('../lib/controls/delivery-map-source.js')
  const { parseMapping, extractDecisions, extractDecisionMember } = await import('../lib/controls/decision-map-source.js')
  const guide = await readFile(new URL('../CONTROLS.md', import.meta.url), 'utf8')
  function example(anchor) {
    const section = guide.split(`<a id="${anchor}"></a>`)[1]?.split('<a id=')[0] ?? ''
    const format = JSON.parse(section.match(/^```json\n([\s\S]*?)\n```$/m)?.[1] ?? 'null')
    const text = section.match(/^````md\n([\s\S]*?)\n````$/m)?.[1] ?? section.match(/^```yaml\n([\s\S]*?)\n```$/m)?.[1]
    assert.ok(format && text, anchor)
    for (const field of ['workflowId', 'batch', 'source', 'branch', 'operationId']) assert.ok(!(field in format), field)
    return { format, text }
  }
  const delivery = example('delivery-format')
  const map = parseDeliveryMapping({ ...delivery.format, workflowId: 'flow', batch: 'B07', source: 'plans/B07/delivery.md' })
  assert.deepEqual(extractDelivery(delivery.text, map).progress, { inProgress: 0, blocked: 2, completed: 0 })
  const file = example('decision-map')
  assert.deepEqual(file.format, {})
  const decisions = parseMapping({ ...file.format, workflowId: 'export', source: 'plans/questions.yaml' })
  assert.equal(extractDecisions(file.text, decisions, []).rows[0].value.pending, true)
  const monthly = example('decision-collection')
  assert.deepEqual(monthly.format, { collection: { layout: 'monthly', prefix: 'DEC', extension: 'yaml' } })
  const directory = parseMapping({ workflowId: 'reports', source: 'docs/decisions',
    collection: { ...monthly.format.collection, id: 'pilot', branch: 'main' } })
  assert.equal(extractDecisionMember(monthly.text, directory, '2026-12/DEC-20261228-0001.yaml').row.value.pending, true)
})
