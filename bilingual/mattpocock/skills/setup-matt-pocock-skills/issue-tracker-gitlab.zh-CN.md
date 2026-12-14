# 议题跟踪系统：GitLab

本仓库的议题和规格说明均以 GitLab 议题的形式保存。所有操作都使用 [`glab`](https://gitlab.com/gitlab-org/cli) 命令行工具。

## 约定

- **创建议题**：`glab issue create --title "..." --description "..."`。多行描述请用 heredoc。传入 `--description -` 可打开编辑器。
- **读取议题**：`glab issue view <number> --comments`。使用 `-F json` 获取机器可读的输出。
- **列出议题**：`glab issue list -O json`，配合适当的 `--label` 筛选条件。
- **评论议题**：`glab issue note <number> --message "..."`。GitLab 将评论称为“notes”。
- **添加 / 移除标签**：`glab issue update <number> --label "..."` / `--unlabel "..."`。多个标签可以用逗号分隔，也可以重复使用该选项。
- **关闭**：`glab issue close <number>`。`glab issue close` 不接受关闭时的评论，因此先用 `glab issue note <number> --message "..."` 发布说明，再关闭。
- **合并请求**：GitLab 将 PR 称为“合并请求”。使用 `glab mr create`、`glab mr view`、`glab mr note` 等命令，形式与 `gh pr ...` 相同，只需用 `mr` 替代 `pr`，用 `note`/`--message` 替代 `comment`/`--body`。

根据 `git remote -v` 推断仓库；在克隆的仓库内运行时，`glab` 会自动完成这一步。

## 将合并请求纳入分诊

**是否将 MR 作为需求入口：no。** _（若本仓库将外部合并请求视为功能请求，请设为 `yes`；`/triage` 会读取此标志。）_

设为 `yes` 时，MR 使用与议题相同的标签和状态流转，操作使用对应的 `glab mr` 命令：

- **读取 MR**：运行 `glab mr view <number> --comments`，用 `glab mr diff <number>` 查看差异。
- **列出待分诊的外部 MR**：运行 `glab mr list -O json`，然后只保留作者既不是项目成员也不是项目所有者的 MR（即贡献者的 MR，而非维护者正在进行的工作）。
- **评论 / 打标签 / 关闭**：`glab mr note`、`glab mr update --label`/`--unlabel`、`glab mr close`。

与 GitHub 不同，GitLab 分别为议题和 MR 编号，因此只要知道维护者指的是哪一类，`#42` 就没有歧义。

## 当 Skill 要求“发布到议题跟踪系统”时

创建一个 GitLab 议题。

## 当 Skill 要求“获取相关工单”时

运行 `glab issue view <number> --comments`。

## 寻路操作

供 `/wayfinder` 使用。**地图**是一个议题，其**子议题**即工单。

- **地图**：一个带 `wayfinder:map` 标签的议题，正文包含备注、迄今的决策和迷雾。`glab issue create --label wayfinder:map`。（支持原生史诗的 GitLab 版本也可以用史诗承载地图；带标签的议题则适用于所有版本。）
- **子工单**：在议题描述顶部写上 `Part of #<map>`，将其关联到地图（`glab issue create --linked-issues <map> --link-type relates_to`），并打上 `wayfinder:<type>` 标签（`research`/`prototype`/`grilling`/`task`）。工单一经认领，即指派给主导这项工作的开发者。
- **阻塞关系**：以 GitLab 的**原生阻塞链接**为准，界面上也能看到。通过评论发布 `/blocked_by #<n>` 快捷操作来添加链接（`glab issue note <child> --message "/blocked_by #<blocker>"`）。原生阻塞链接是 Premium/Ultimate 版功能；在免费版中（或此功能不可用时），改在描述顶部写一行 `Blocked by: #<n>, #<n>`。所有阻塞方都关闭后，工单即解除阻塞。
- **查询前沿**：用 `glab api projects/:id/issues/<map>/links` 列出地图的子议题，保留带有 `wayfinder:<type>` 标签且尚未关闭的议题；排除仍有未关闭的阻塞方（存在指向未关闭议题的原生 `blocked_by` 链接（`glab api projects/:id/issues/<child-iid>/links`），或 `Blocked by` 行中有未关闭的议题）或已有负责人的议题；按地图顺序取第一项。
- **认领**：`glab issue update <n> --assignee @me`，这是本次会话的首次写操作。
- **解决**：先执行 `glab issue note <n> --message "<answer>"`，再执行 `glab issue close <n>`，然后在地图的“迄今的决策”中追加一条上下文指引（要点 + 链接）。
