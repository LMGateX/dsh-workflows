# Muse 工具映射

Skill 用动作描述操作（如“派发子代理”“创建待办事项”“读取文件”）。在 Muse 中，这些动作对应以下工具。

| Skill 要求的动作 | Muse 中的对应操作 |
|----------------------|----------------|
| 读取文件 | `read_file` |
| 读取多个文件 | 多次调用 `read_file` 或使用 `search` |
| 新建文件 | `write_file` |
| 编辑文件 | `edit_file` |
| 运行 shell 命令 | `bash` |
| 搜索文件内容 | `search` |
| 按名称查找文件 | 使用 `search` 并指定 `glob` |
| 获取 URL 内容 | `web_fetch` |
| 搜索网页 | `web_search` |
| 调用 Skill | 用 `read_file` 读取 `skills/<name>/SKILL.md` 或使用 `read_skill` |
| 派发子代理（`Subagent (general-purpose):` 模板） | 填好提示词后调用 `subagent_spawn` |
| 任务跟踪（“创建待办事项”“标记为已完成”） | 使用 `write_todos` 或通过 `bash` 维护任务文件 |
| 向用户提问 | `request_user_input` |

## 指令文件

Skill 提到的“你的指令文件”，在 Muse 中指项目根目录下的 **`CLAUDE.md`** 或 **`AGENTS.md`**。如果做了相应配置，Muse 会按层级加载这些文件。

## 调用 Skill

Muse 使用 `read_skill` 加载 Skill：按 Skill 目录中的写法传入 Skill 的 ID 或路径（也可以直接读取其 `SKILL.md`）。插件钩子会在 `SessionStart` 时自动注入引导 Skill（`using-superpowers`）。你已经在遵循它，不要重复加载。

## 派发子代理

使用 `subagent_spawn` 将工作委派给相互隔离的子代理。派发前先填好提示词模板（如 `implementer-prompt.md`、`task-reviewer-prompt.md`）。如果没有可用的子代理工具，就在当前会话中直接完成工作，不要编造工具调用。

## 任务跟踪

使用 `write_todos` 跟踪清单。为 Skill 清单中的每一项创建一个待办事项，随进度将状态标记为 in_progress 或 completed。如果 `write_todos` 不可用，就通过 `write_file`/`edit_file` 维护一份 Markdown 任务文件。
