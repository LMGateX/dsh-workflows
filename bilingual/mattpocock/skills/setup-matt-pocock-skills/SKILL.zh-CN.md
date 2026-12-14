---
name: setup-matt-pocock-skills
description: "为本仓库配置工程类 Skill：设置议题跟踪系统、分诊标签术语和领域文档布局。首次使用其他工程类 Skill 前运行一次。"
disable-model-invocation: true
---

# 设置 Matt Pocock 的 Skill

为本仓库搭建工程类 Skill 所需的基础配置：

- **议题跟踪系统**：议题存放在哪里（默认使用 GitHub，也内置支持本地 Markdown）
- **分诊标签**：五种标准分诊角色使用的字符串
- **领域文档**：`GLOSSARY.md` 和 ADR 存放在哪里，以及使用者应遵守的阅读规则

这是一个由提示驱动的 Skill，不是确定性脚本。先探索，展示发现，与用户确认，然后再写入。

## 流程

### 1. 探索

查看当前仓库，了解初始状态。已有的内容都要读，不要想当然：

- `git remote -v` 和 `.git/config`：这是 GitHub 仓库吗？是哪一个？
- 仓库根目录的 `AGENTS.md` 和 `CLAUDE.md`：其中有文件存在吗？有没有文件已包含 `## Agent skills` 一节？
- 仓库根目录的 `GLOSSARY.md` 和 `GLOSSARY-MAP.md`，以及旧版 `CONTEXT.md` / `CONTEXT-MAP.md`。如果存在旧版文件，提议用 `git mv` 将其改为对应的 `GLOSSARY` 文件名，并在 `docs/agents/domain.md` 中同步改名。
- `docs/adr/` 以及所有 `src/*/docs/adr/` 目录
- `docs/agents/`：是否已有此 Skill 之前生成的内容？
- `.scratch/`：这表明项目可能已采用本地 Markdown 议题跟踪约定
- 是否已安装 `triage` Skill？（查看与本 Skill 同级的目录中是否有 `triage` Skill 文件夹，或可用 Skill 中是否有 `triage`。）这决定了是否执行 B 节。
- 单仓多包（monorepo）的迹象：存在 `pnpm-workspace.yaml`，`package.json` 中有 `workspaces` 字段，或 `packages/*` 下有实际内容且其中的包有自己的 `src/`。只有真正的大型多包仓库才会出现这些迹象；如果没有，就按单上下文处理，几乎所有仓库都属于这种情况。

### 2. 展示发现并提问

概述已有内容和缺失项。然后按顺序逐节处理。每节得到一个答复，再进入下一节。

每节先给出推荐答案，让用户只用一个词就能接受。只有确实存在不同选择时，才用一行话说明；如果探索时已得出结论，就整节跳过（未安装 `triage` 时跳过 B 节，不是单仓多包时跳过 C 节）。

**A 节：议题跟踪系统。**

> 说明：“议题跟踪系统”是本仓库存放议题的地方。`to-tickets`、`triage` 和 `to-spec` 等 Skill 会在这里读写内容。它们需要知道是调用 `gh issue create`、在 `.scratch/` 下写 Markdown 文件，还是遵循你描述的其他工作流。请选择你实际用来跟踪本仓库工作的地方。

默认建议：这些 Skill 是为 GitHub 设计的。如果有 `git remote` 指向 GitHub，就推荐 GitHub。如果有 `git remote` 指向 GitLab（`gitlab.com` 或自托管主机），就推荐 GitLab。否则（或用户另有偏好时），提供以下选项：

- **GitHub**：议题存放在仓库的 GitHub Issues 中（使用 `gh` 命令行工具）
- **GitLab**：议题存放在仓库的 GitLab Issues 中（使用 [`glab`](https://gitlab.com/gitlab-org/cli) 命令行工具）
- **本地 Markdown**：议题以文件形式存放在本仓库的 `.scratch/<feature>/` 下（适合个人项目或没有远程仓库的项目）
- **其他**（Jira、Linear 等）：请用户用一段话描述工作流；此 Skill 会以自由格式的文字记录下来

将选择记录在 `docs/agents/issue-tracker.md` 中。GitHub 和 GitLab 模板都带有“是否将 PR 作为需求入口”标志，默认**关闭**。保持关闭，不必主动提起：希望将外部 PR 纳入分诊队列的用户稍后可自行在文件中切换此标志。

使用 GitHub 或 GitLab 跟踪议题需要有可访问的仓库。如果用户选了其中之一，但没有 `git remote` 指向相应主机，先向用户索取仓库 URL 并完成连接配置（必要时运行 `git init`，再运行 `git remote add origin <url>`），然后才能继续。在本目录中运行 `gh repo view` / `glab repo view` 能打印出项目信息即为完成；如果不能，停下来告诉用户还缺什么。

**B 节：分诊标签术语。** 如果探索时发现未安装 `triage` Skill，整节跳过，因为未安装的 Skill 不需要标签。

如果已安装，只问一个问题：

> 你想保留默认分诊标签吗？（推荐：**是**）

默认采用五种标准角色，每个标签字符串与角色同名：`needs-triage`、`needs-info`、`ready-for-agent`、`ready-for-human`、`wontfix`。若回答**是**，原样写入。只有用户回答否时，才收集替代名称，这通常是因为用户的跟踪系统已有其他命名（例如用 `bug:triage` 表示 `needs-triage`）。这样 `triage` 就能沿用已有标签，而不会创建重复标签。

**C 节：领域文档。** 默认使用**单上下文**（仓库根目录下有一份 `GLOSSARY.md` 和一个 `docs/adr/` 目录）。这适用于几乎所有仓库，无需询问，直接写入。

只有在探索时发现单仓多包的迹象，才提供**多上下文**选项（根目录的 `GLOSSARY-MAP.md` 指向各上下文的 `GLOSSARY.md` 文件）。此时再向用户确认希望采用的布局。

### 3. 确认并编辑

向用户展示以下内容的草稿：

- 将添加到待编辑文件（`CLAUDE.md` / `AGENTS.md`，选择规则见第 4 步）中的 `## Agent skills` 区块
- `docs/agents/issue-tracker.md`、`docs/agents/domain.md` 和 `docs/agents/triage-labels.md` 的内容（最后一个仅在已安装 `triage` 时提供）

写入前先让用户修改。

### 4. 写入

**选择要编辑的文件：**

- 如果存在 `CLAUDE.md`，就编辑它。
- 否则，如果存在 `AGENTS.md`，就编辑它。
- 如果两者都不存在，询问用户要创建哪一个；不要替用户做决定。

已有 `CLAUDE.md` 时绝不创建 `AGENTS.md`（反之亦然）；始终编辑已有的那个文件。

如果所选文件已有 `## Agent skills` 区块，就原地更新其内容，不要重复追加。不要覆盖用户对周围章节所做的修改。

区块如下：

```markdown
## 智能体 Skill

### 议题跟踪系统

[用一行话概述在哪里跟踪议题]。见 `docs/agents/issue-tracker.md`。

### 分诊标签

[用一行话概述标签术语]。见 `docs/agents/triage-labels.md`。

### 领域文档

[用一行话概述布局：“单上下文”或“多上下文”]。见 `docs/agents/domain.md`。
```

只有在已安装 `triage` 且执行了 B 节时，才包含 `### Triage labels` 子区块并写入 `docs/agents/triage-labels.md`。否则两者都省略。

如果针对 GitHub 或 GitLab 执行了 B 节，就为跟踪系统创建配置中指定但尚不存在的每个标签（`gh label create` / `glab label create`）。

然后以本 Skill 文件夹中的初始模板为基础，写入以下文档文件：

- [issue-tracker-github.md](./issue-tracker-github.md)：GitHub 议题跟踪系统
- [issue-tracker-gitlab.md](./issue-tracker-gitlab.md)：GitLab 议题跟踪系统
- [issue-tracker-local.md](./issue-tracker-local.md)：本地 Markdown 议题跟踪系统
- [triage-labels.md](./triage-labels.md)：标签映射（仅在已安装 `triage` 时）
- [domain.md](./domain.md)：领域文档的使用规则和布局

如果选择了“其他”议题跟踪系统，根据用户的描述从头编写 `docs/agents/issue-tracker.md`。

### 5. 完成

告诉用户设置已完成，并说明现在有哪些工程类 Skill 会读取这些文件。提醒用户以后可以直接编辑 `docs/agents/*.md`；只有想切换议题跟踪系统或从头开始时，才需要重新运行此 Skill。
