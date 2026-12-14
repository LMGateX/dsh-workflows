# Gemini CLI 工具映射

Skill 用动作描述操作（如“派发子代理”“创建待办事项”“读取文件”）。在 Gemini CLI 中，这些动作对应以下工具。

| Skill 要求的动作 | Gemini CLI 中的对应操作 |
|----------------------|----------------------|
| 读取文件 | `read_file` |
| 一次读取多个文件 | `read_many_files` |
| 新建文件 | `write_file` |
| 编辑文件 | `replace` |
| 运行 shell 命令 | `run_shell_command` |
| 搜索文件内容 | `grep_search` |
| 按名称查找文件 | `glob` |
| 列出文件和子目录 | `list_directory` |
| 获取 URL 内容 | `web_fetch` |
| 搜索网页 | `google_web_search` |
| 调用 Skill | `activate_skill` |
| 派发子代理（`Subagent (general-purpose):` 模板） | 调用 `invoke_agent` 并指定 `agent_name: "generalist"`（也可通过 `@generalist` 聊天语法调用，见[子代理支持](#subagent-support)） |
| 并行派发多个任务 | 在同一条回复中多次调用 `invoke_agent` |
| 任务跟踪（“创建待办事项”“标记为已完成”） | 如果提供了 `write_todos`，就使用它（状态：pending、in_progress、completed、cancelled、blocked） |

## 指令文件

Skill 提到的“你的指令文件”，在 Gemini CLI 中指 **`GEMINI.md`**。Gemini CLI 按层级加载 `GEMINI.md`：全局文件位于 `~/.gemini/GEMINI.md`，项目级文件位于工作区目录及其各级上级目录中，而子目录中的 `GEMINI.md` 则在工具访问相应子目录内的文件时加载。

## 个人 Skill 目录

用户级 Skill 存放在 **`~/.gemini/skills/`**，**`~/.agents/skills/`** 是跨运行环境的别名（与 Codex 和 Copilot CLI 共用）。如果同一作用域下两个目录都存在，则 `.agents/skills/` 优先。每个 Skill 都是一个子目录，其中包含一份 `SKILL.md`（文件头元数据包含 `name` 和 `description`）。

<a id="subagent-support"></a>
## 子代理支持

Gemini CLI 通过 `invoke_agent` 工具派发子代理，该工具接受 `agent_name` 和 `prompt` 参数。也可以用聊天语法快捷执行同样的派发操作：输入 `@generalist <prompt>` 等同于调用 `invoke_agent` 并指定 `agent_name: "generalist"`。内置智能体名称包括 `generalist`、`cli_help`、`codebase_investigator`，以及启用浏览器工具后可用的 `browser_agent`。

Skill 使用 `Subagent (general-purpose):` 派发子代理时，既可以引用提示词模板文件（例如 `superpowers:subagent-driven-development` 的 `./implementer-prompt.md`），也可以直接提供内联提示词。在 Gemini CLI 中，对应操作如下：

| Skill 的派发形式 | Gemini CLI 中的对应操作 |
|---------------------|----------------------|
| 引用 `*-prompt.md` 模板（implementer、task-reviewer、code-reviewer 等） | 填好模板，然后调用 `invoke_agent`，指定 `agent_name: "generalist"` 并传入填好的提示词 |
| 引用 `superpowers:requesting-code-review` 的 `./code-reviewer.md` | 调用 `invoke_agent`，指定 `agent_name: "generalist"` 并传入填好的审查模板 |
| 内联提示词（未引用模板） | 调用 `invoke_agent`，指定 `agent_name: "generalist"` 并传入你的内联提示词 |

### 填写提示词

Skill 提供的提示词模板包含 `{WHAT_WAS_IMPLEMENTED}` 或 `[FULL TEXT of task]` 等占位符。先填好所有占位符，再将完整的提示词传给 `invoke_agent`。提示词模板本身就包含智能体的角色、审查标准和预期输出格式，子代理会遵照执行。

### 并行派发

Gemini CLI 支持并行派发子代理。在同一条回复中多次调用 `invoke_agent`（或在同一条提示词中多次调用 `@generalist`），即可让子代理并行执行相互独立的工作。有依赖关系的任务要按顺序执行，但不要仅为了让历史记录更简单，就让相互独立的子代理任务串行执行。

## Gemini CLI 的其他工具

以下工具为 Gemini CLI 所独有：

| 工具 | 用途 |
|------|---------|
| `get_internal_docs` | 查阅 Gemini CLI 自带的文档 |
| `ask_user` | 向用户提出结构化问题（文本 / 单选 / 多选） |
| `enter_plan_mode` / `exit_plan_mode` | 进入和退出只读计划模式 |
| `update_topic` | 更新当前对话的主题 / 战略意图元数据 |
| `complete_task` | 发出 Gemini 子代理已完成任务的信号，并将结果返回给父智能体 |
| `tracker_create_task`、`tracker_update_task`、`tracker_get_task`、`tracker_list_tasks`、`tracker_add_dependency`、`tracker_visualize` | 功能丰富的任务跟踪器，支持依赖关系和可视化 |
| `read_mcp_resource`、`list_mcp_resources` | 访问 MCP 资源 |
