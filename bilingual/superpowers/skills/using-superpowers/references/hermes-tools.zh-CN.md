# Hermes Agent 工具映射

Skill 用动作描述操作（如“派发子代理”“创建待办事项”“读取文件”）。在 Hermes Agent 中，这些动作对应以下工具。

## 工具

| Skill 要求的动作 | Hermes 工具 |
|---|---|
| 读取文件 | `read_file` |
| 新建文件 | `write_file` |
| 编辑文件（定向打补丁） | `patch` |
| 运行 shell 命令 | `terminal` |
| 搜索文件内容 | `search_files` |
| 按名称查找文件 | 在 `terminal` 中使用 `find` |
| 获取 URL 内容 / 读取网页 | `web_extract(urls=[...])` |
| 搜索网页 | `web_search(query=...)` |
| 派发子代理 | `delegate_task(goal=..., context=..., role="leaf")` |
| 任务跟踪 | `todo` 工具 |
| 调用 Skill | `skill_view("superpowers:skill-name")` |

## 指令文件

Skill 提到的“你的指令文件”，在 Hermes Agent 中指项目目录下的 **`AGENTS.md`**，或位于 `~/.hermes/SOUL.md` 的全局 **`SOUL.md`**。

## 调用 Skill

Hermes Agent 的 `skills` 工具集包含 `skill_view` 和 `skills_list` 两个工具。
要调用 superpowers 的 Skill，请使用：

```
skill_view("superpowers:brainstorming")
skill_view("superpowers:test-driven-development")
```

如果 `skill_view` 找不到某个 superpowers 的 Skill（在插件完成注册前，它可能不会出现在目录中），则改为直接读取 SKILL.md：

```
read_file(path="~/.hermes/plugins/superpowers/skills/<skill-name>/SKILL.md")
```

其他不支持原生加载 Skill 的智能体运行环境也采用这一回退机制。

## 派发子代理

使用 `delegate_task` 创建相互隔离的子代理，让它们并行或按顺序开展工作：

```
delegate_task(goal="...", context="...", role="leaf")
```

如果 `delegate_task` 不可用，就在当前会话中直接完成工作，不要编造工具调用。

## 任务跟踪

在会话内使用 `todo` 工具跟踪任务。对于多智能体任务看板，如果 `hermes kanban` 命令行工具可用，就使用它。旧文档中提到的 `TodoWrite` 指的就是任务跟踪动作。
