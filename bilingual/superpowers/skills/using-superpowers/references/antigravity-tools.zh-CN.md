# Antigravity CLI (`agy`) 工具映射

Skill 用动作来表述要求（“派发子代理”“创建待办事项”“读取文件”）。在 Antigravity CLI (`agy`) 中，这些动作对应以下工具。

| Skill 要求的动作 | Antigravity CLI 中的对应方式 |
|----------------------|----------------------|
| 派发子代理（`Subagent (general-purpose):` 模板） | 使用 `invoke_subagent` 并指定内置的 `TypeName`：需要完整能力的工作用 `self`，只读工作用 `research` |
| 跟踪任务（“创建待办事项”“标记为完成”） | 使用**任务产物**：调用 `write_to_file`，设置 `IsArtifact: true` 和 `ArtifactType: "task"`（见[任务跟踪](#task-tracking)）。**不要**用 `manage_task`，它用于管理后台进程。 |

<a id="task-tracking"></a>
## 任务跟踪

Antigravity **没有待办事项工具**（`manage_task` 通过 `list`/`kill`/`status`/`send_input` 管理后台进程，*不是*核对清单）。当 Skill 要求创建待办清单或跟踪任务时，维护一份**任务产物**：用 `write_to_file`（`IsArtifact: true`、`ArtifactMetadata.ArtifactType: "task"`）保存一份 Markdown 核对清单，随工作进展用 `replace_file_content` / `multi_replace_file_content` 编辑。

开始任何多步骤任务时，先创建任务产物，列出计划的每一步。每完成一步，就编辑产物，标记为已完成（`- [x]`）。计划有变，就更新清单。务必让清单反映最新进展——判断还有哪些工作未完成，以它为准；对话变长后，每开始一步前都要重新阅读。
