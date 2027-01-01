# 工作流作者的协作工具参考

先写结果，再选工具。这些例子供将来的执行者参考，不是让作者在起草时调用工具。只使用执行会话实际获得的工具、动作、范围和权限，Skill 不能授予它们。

## 谁来做什么？

- 指定写者维护原件。工作流说明字段，不授权、不选检出。按真实委派认角色、写区与交回对象。

## 先判断仪表能显示什么

**一份来源也可以够用。** 先确认用户愿意开放哪份原件、希望人从中看到什么。绑定是只读视图，不是新账本，不授任务、签收或调度权。不要改工作流原件结构，不增设进度文件，不让其他角色重复登记。

- 普通节点表：映射稳定批次和节点键、标题、可选负责人、阶段与原因。把业务阶段归到四类展示状态。例如 `unassigned` 是未开始；`claimed` 或 `adopted` 进入在办；`dispatched`、`received`、`transferred`、`submitted`、`integrated`、`rejected` 和 `accepted` 仍在办。本例仅 `return_verified` 算已完成。按引用逐条配对 `hold` 和 `lifted`；同一节点两条暂停只算一个阻塞节点，解除一条仍阻塞。T 只统计进行中节点。按实际项目约定归类，不把示例当默认规则。
- 分组日志：在获权普通主会话普通读取内置 `workflows-mapping` 后，下一次模型请求才有映射工具。新日志用 `projection`，按阶段归类，旧 `mode:"control"` 仍仅调度参考。`current` 表示可读；`display` 仅给标题，未知不是未开始或零。
- 例：GW1 只开放 `control.yaml`。核指定检出及其实际工作版。即使册中列出路径，也不绑定、不顺着引用读取节点报告、目标处置或旧交付册。三节点上的四条有效暂停不是四个阻塞节点。不能凭标题和暂停承诺已完成数。独立裁决绑定不受影响。

0.38.0 使用声明式归并，不支持 TypeScript 脚本。只传 `help` 列出的字段，不运行粘贴的代码。完成核对或放弃时调用 `request: {action:"end"}`，不解除绑定。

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
