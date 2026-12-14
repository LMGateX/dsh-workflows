# 工作流作者的协作工具参考

先写结果，再选工具。这些例子供将来的执行者参考，不是让作者在起草时调用工具。只使用执行会话实际获得的工具、动作、范围和权限，Skill 不能授予它们。

## 五个常用选择

- `workflows_record`：用 `{"action":"read"}` 读概览。票据用 `put-ticket`；`set-task-progress` 需要相应能力和已授权的任务引用。一个子任务完成不能把整票标为已交付。
- `workflows_decision`：用 `{"action":"read"}` 查询。新问题用 `put-decision`，将 `workflowId` 设为 `decisions`。更新时保留两个 ID。推荐或记录的结果不等于操作授权。
- `workflows_assign`：用真实直属子代理的 `sessionId` 和 `workflowId`、`ticketIds` 限定分配范围。该工具不创建子代理，省略工作流不会授予票据访问权。
- `workflows_worktree`：用 `{"action":"read","query":{"kind":"binding"}}` 查看绑定。`observation` 不能证明绑定，标记已清理不等于删除工作树。
- `workflows_history`：协调者可用 `{"action":"query","query":{"limit":5}}` 查询。获分配的子代理改用获准的当前记录。查阅流程不附带清理操作。

写记录或裁决前核对当前 `apply` 契约。提供真实的 `workflowId`、目标 ID、`operationId`、`expectedRevision` 及对应动作的值。使用该操作所需的返回修订号，不猜测。仅相同请求可复用操作 ID。冲突先重读，再修改提案。

## 仅在任务需要时扩展

- 普通任务优先原生派发。可选的 `workflows_delegate` 用于受管理的创建。分别核实创建、绑定和分配；后续失败不能重复创建已接受的子代理。
- `workflows_team` 关联已有 Team 任务并支持限定范围的报告；交接仍用原生消息。`workflows_window` 管理执行占位，不代表任务完成。
- `workflows_resource` 读取已知的 `resourceId`。`workflows_audit` 在授权范围内读取监督证据。`workflows_controls` 涉及策略；不要为使 Skill 可用而修改策略。

替代方案：单代理用清单记录范围、负责人、证据与阻塞项。缺少答复时直接询问用户。缺少必要授权时停止相关步骤。
