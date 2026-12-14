---
name: workflow-authoring
description: 起草或修改研发工作流 Skill，配对英文指令和中文伴生稿，或核对两版要求的行为是否一致。
---

从一个请求出发，写清触发条件、输入、产物和验收方式。不要执行正在编写的工作流。

修改生效中的集合前，调用 `workflows_edit`，传 `operation: status` 列出可用来源。确认目标 `sourceId`（不是路径），首次写入前用该 ID 调用 `begin`。保留返回的 `editId`，到期前重复调用 `begin` 续租。如果目标不明确、由他人占用或工具不可用，在生效来源之外起草并询问负责人，不直接修改。

只写纯 Skills 集合，不生成工作流清单。将 `<name>/SKILL.md` 直接放在集合根目录下，或统一放在 `skills/` 下，二选一。文件头的 `name` 与目录名一致，`description` 写明触发条件。

先写一个 Skill，能独立使用的任务再拆分。有多条路径时，用一个普通的路由 Skill 说明各场景该选哪个 Skill。在发起交接的 Skill 正文中写清何时停止、传递什么、下一步用哪个 Skill。核对所有目标确实存在；目录顺序不决定执行顺序。

双语创作先明确以哪种语言为准。`SKILL.md` 与 `SKILL.zh-CN.md` 配对，附属 Markdown 同理。只译变更段落。双方都有修改或权威来源不明时列出冲突，不覆盖。草稿放在生效来源之外。

复用项目术语库。遇到歧义或约束变化时，查阅[术语检查](references/terminology.zh-CN.md)。保留标识符，对照执行者、时机、范围、例外与停止条件。

仅在涉及协作时查阅[工具参考](references/collaboration-tools.zh-CN.md)。例如记录票据和进度（`workflows_record`）、提请裁决（`workflows_decision`）、分配给已有直属子代理（`workflows_assign`）、查看工作树绑定（`workflows_worktree`）、查阅历史（`workflows_history`）。说明获准的替代方案，不绕过审批。

有编辑事务时，检查修改后用同一来源 ID 调用 `preview`。预览不发布，也不能证明交接正确。仅在完成且获准后，携带来源和编辑 ID 调用 `finish`，报告返回状态。放弃编辑时用这两个 ID 调用 `cancel`；这会暂停发布，不会撤销文件修改。若中断或失去租约，停止写入并请负责人核对待处理变更。

交付修改建议和术语增补，用作者的语言说明行为变化。对照一个正常例和一个边界例，区分预期结果和实测结果。
