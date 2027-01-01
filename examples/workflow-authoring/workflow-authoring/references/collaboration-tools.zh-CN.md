# 工作流作者的协作工具参考

先写结果，再选工具。这些例子供将来的执行者参考，不是让作者在起草时调用工具。只使用执行会话实际获得的工具、动作、范围和权限，Skill 不能授予它们。

## 谁来做什么？

- 指定写者维护原件。工作流说明字段，不授权、不选检出。按真实委派认角色、写区与交回对象。

## 文档映射

任务包括绑定时，让获权普通主会话的 Agent 直接做。设置页是备选，不必再请用户确认。不得改权限或借别的会话。没有工具就按权查原件，说明尚未绑定的部分。

1. 查指定检出、分支、工作区相对路径和当前原件。用 `workflows_mapping` 传 `request: {action:"help"}`。示例只说明结构，值按实际项目填。
2. 查 `request: {action:"mapped",kind:"delivery"}`，裁决改用 `kind:"decisions"`。把每个 `next` 原样作为下次请求，直到空值。相同绑定直接沿用。`mappingOmitted` 不代表格式为空。
3. 调 `workflows_mapping`，传 `request: {action:"map",kind,operationId,expectedRevision,mapping}`。操作号用新号，取该类 `configuration` 作 `expectedRevision`，不用文档修订。在 `mapping` 里与 `workflowId` 和 `source` 并列填字段规则。
   - 交付：加 `batch`、Markdown 必需的 `section`、`rows`、`key`（先批次后节点）、`display`、互斥的 `occupancy` 阶段和适用的 `pause` 规则。覆盖实际事件。只接控制册则用裸 YAML 和 `{workflowId,source,batch,mode:"control"}`。不混用，不推定完成。
   - 裁决单文件：默认格式 `{}`，别名如 `fields:{question:"prompt"}`。目录加 `collection:{id,branch,layout:"monthly",prefix:"DEC",extension:"yaml"}`，按实际分支、布局和文件名填写。不覆盖章节或行选择器。
4. 重新读全各页，核对路径、规范化字段、来源修订和 `current` 健康状态与原件相符。冲突或结果不明先核原效，只有同一请求才可原号重试。获权解绑才用 `unmap`，以 `batch` 或 `workflowId` 代替映射。水位保留。换目录前留存集合观察修订，所有旧读者解绑，再在新绑定请求带 `handoff:{source,revision}`。不要为重置历史解绑。

## 其他协作工具

- 用 DSH 原生委派和消息。分别核对创建、实际委派、交回、复验和签收。后续步骤失败，不重复创建已受理的子代理。已有 Team 仍用原生共享板。工作树核 Git 与现场使用；路径不是清退许可。
- 获权协调者可用 `workflows_inbox` 找回直属回件，逐件读原文并核确版。已办不是签收。不可用时核对原生消息和结算。

## 缺少裁决

没有有效预授权时直接询问。仅针对新题，获权普通主会话在写者提题**之前**用 `workflows_recommendation` → `prepare`，再按确版和唯一推荐项逐题 `adopt`。先核真人答复。不能以推荐代替本人确认、已有答复或未决部分。缺证、冲突、过期或撤权均不新采用。

写者核实回执后记回原件。回执不是人工答复或施工许可。核写权与修订；只有同一请求才复用操作号，冲突先重读。不能并行时仅在原有权限内串行处理。缺权停相关步骤，不改策略。
