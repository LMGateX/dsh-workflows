---
name: workflow-authoring
description: 起草、修改、测试或审阅工作流 Skill，配对英文指令和中文伴生稿，或核对两版要求的行为是否一致。
---

从一个请求出发，写清触发条件、输入、产物和验收方式。不要执行正在编写的工作流。

无论集合从未绑定、正在绑定还是已经解绑，都可以创作、检查、测试和维护。无需声明未来用途或阶段。与用户共同判断成熟度。指导不授予权限。

## 写入前

每轮首次写入前，由主会话用 `workflows_edit` 查询。恢复（包括压缩或重启后）、范围变化或获悉绑定变化时重查。逐一传工作区相对路径，包括尚不存在的文件，如 `{"operation":"resolve","path":"list-lab/skills/check-range/SKILL.md"}`。其他工作区、会话和重叠绑定都可能影响结果。结果只表示当前发布保护要求，不是文件锁或写入授权；协调并发写入者。

- `not_required`：在授权范围内直接写，不开事务。直接编辑普通文件，不临时绑定、不虚构快照、不另建草稿事务。
- `required`：对 `sourceIds` 中每个 ID，以 `sourceId` 调用 `status`。未完成的编辑要找回本人的 `editId` 和 `baseRevision`。逐个调用 `begin` 并核对本人的 `editId`，全部成功才写入。本人对未结束的编辑重复调用 `begin`，返回同一事务。
- `restricted` 或 `unknown`、工具不可用、覆盖不全或归属变化：停止写入并与用户协调。来源列表为空不能证明无需保护。只有用户能在设置中接管。

## 编写

只写纯 Skills 集合，不生成工作流清单。将 `<name>/SKILL.md` 直接放在集合根目录下，或统一放在 `skills/` 下，二选一。文件头的 `name` 与目录名一致，`description` 写明触发条件。

先写一个 Skill，能独立使用的任务再拆分。有多条路径时，用一个普通的路由 Skill 说明各场景该选哪个 Skill。在发起交接的 Skill 正文中写清何时停止、传递什么、下一步用哪个 Skill。核对所有目标确实存在；目录顺序不决定执行顺序。

双语创作先明确以哪种语言为准。`SKILL.md` 与 `SKILL.zh-CN.md` 配对，附属 Markdown 同理。只译变更段落。双方都有修改或权威来源不明时列出冲突，不覆盖。

复用项目术语库。遇到歧义或约束变化时，查阅[术语检查](references/terminology.zh-CN.md)。保留标识符，对照执行者、时机、范围、例外与停止条件。

仅在涉及协作时查阅[工具参考](references/collaboration-tools.zh-CN.md)。例如记录票据和进度（`workflows_record`）、提请裁决（`workflows_decision`）、分配给已有直属子代理（`workflows_assign`）、查看工作树绑定（`workflows_worktree`）、查阅历史（`workflows_history`）。说明获准的替代方案，不绕过审批。

## 检查与交付

调用 `{"operation":"validate","path":"list-lab"}`，传工作区相对的集合目录，而非 Skill 文件。只读结构检查不绑定、不持久化、不发布。报告 `valid`、`skillCount`、`pairedCount` 和 `diagnostics`，若 `truncated` 为真则指出有省略。另查路由、交接和资源。检查通过不等于业务验收。创作不会自动绑定；由用户预览后决定是否首次绑定并建立生效快照。解绑保留文件。

仅对持有的事务，逐来源处理：

- 用来源 ID 调用 `preview`，预览不发布。检查失败或等待授权时，保持编辑事务并报告待办事项。
- 仅在完成且获准后调用 `finish`，传入 `sourceId` 和 `editId`。这只在本地发布；Git 推送和对外发版需另行授权。明确放弃改写才用这两个 ID 调用 `cancel`，暂停发布但不撤销文件修改。
- 再查该来源的 `status`。完成后确认状态为 `active` 且版本与预览一致；取消后确认状态为 `held`。报告实际状态和版本。若与预期不符，停止并报告差异，不宣称成功。

交付修改建议和术语增补，用作者的语言说明行为变化。对照一个正常例和一个边界例，区分预期结果和实测结果。
