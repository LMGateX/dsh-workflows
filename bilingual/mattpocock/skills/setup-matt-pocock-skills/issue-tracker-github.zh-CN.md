# 议题跟踪系统：GitHub

本仓库的议题和规格说明均以 GitHub 议题的形式保存。所有操作都使用 `gh` 命令行工具。

## 约定

- **创建议题**：`gh issue create --title "..." --body "..."`。多行正文请用 heredoc。
- **读取议题**：`gh issue view <number> --json number,title,body,labels,comments`。
- **列出议题**：`gh issue list --state open --json number,title,body,labels,comments --jq '[.[] | {number, title, body, labels: [.labels[].name], comments: [.comments[].body]}]'`，配合适当的 `--label` 和 `--state` 筛选条件。
- **将议题设为某个父议题的子议题**：使用 `gh issue create --parent <parent> ...`，或事后使用 `gh issue edit <parent> --add-sub-issue <child>`（`gh` 2.94 及以上版本）。旧版 `gh`：`gh api --method POST repos/<owner>/<repo>/issues/<parent>/sub_issues -F sub_issue_id=<child-db-id>`（数据库 ID，见下文的**阻塞关系**）。不支持子议题时，在子议题正文顶部写上 `Part of #<parent>`。
- **阻塞关系**：以 GitHub 的**原生议题依赖关系**为准，界面上也能看到。使用 `gh issue create --blocked-by <n>,<n> ...` 或 `gh issue edit <child> --add-blocked-by <blocker>` 添加依赖边（`gh` 2.94 及以上版本）。旧版 `gh`：`gh api --method POST repos/<owner>/<repo>/issues/<child>/dependencies/blocked_by -F issue_id=<blocker-db-id>`，其中 `<blocker-db-id>` 是阻塞方的数字**数据库 ID**（用 `gh api repos/<owner>/<repo>/issues/<n> --jq .id` 获取，_不是_ `#number` 或 `node_id`）。无法使用依赖关系时，改在子议题正文顶部写一行 `Blocked by: #<n>, #<n>`。所有阻塞方都关闭后，工单即解除阻塞。
- **统计尚未关闭的阻塞方**：`gh api repos/<owner>/<repo>/issues/<n> --jq .issue_dependencies_summary.blocked_by`（仅统计尚未关闭的阻塞方；0 表示可以开始）。`gh issue view <n> --json blockedBy` 也会列出已关闭的阻塞方，因此需要筛选：`--jq '[.blockedBy.nodes[] | select(.state == "OPEN")] | length'`。
- **评论议题**：`gh issue comment <number> --body "..."`
- **添加 / 移除标签**：`gh issue edit <number> --add-label "..."` / `--remove-label "..."`
- **关闭**：先用 `gh issue comment <number> --body "..."` 发布说明，再执行 `gh issue close <number>`。对已关闭的议题执行 `gh issue close --comment` 会丢弃评论，但退出码仍为 0。

根据 `git remote -v` 推断仓库；在克隆的仓库内运行时，`gh` 会自动完成这一步。

只在用户自己的仓库中提交议题。除非用户拥有 `mattpocock/skills`（这些 Skill 的来源仓库），否则绝不可向该仓库提交议题。在派生仓库中，`gh` 可能默认指向上游父仓库。因此，在每次会话首次运行 `gh issue create` 前，用 `gh repo view --json nameWithOwner` 检查目标仓库；如果不是用户自己的仓库，向用户确认。

## 将拉取请求纳入分诊

**是否将 PR 作为需求入口：no。** _（若本仓库将外部 PR 视为功能请求，请设为 `yes`；`/triage` 会读取此标志。）_

设为 `yes` 时，PR 使用与议题相同的标签和状态流转，操作使用对应的 `gh pr` 命令：

- **读取 PR**：先运行 `gh pr view <number>`，再运行 `gh pr view <number> --comments`（不在 TTY 中时，`--comments` 只打印评论，不打印正文），用 `gh pr diff <number>` 查看差异。
- **列出待分诊的外部 PR**：`gh api --paginate 'repos/{owner}/{repo}/pulls?state=open' --jq '.[] | select(.author_association | IN("OWNER","MEMBER","COLLABORATOR") | not) | {number, title, author: .user.login, author_association, labels: [.labels[].name]}'`。
- **评论 / 打标签 / 关闭**：`gh pr comment`、`gh pr edit --add-label`/`--remove-label`、`gh pr close`。

GitHub 的议题与 PR 共用一套编号，因此单独一个 `#42` 可能指两者中的任意一种：先用 `gh pr view 42` 查询，查不到再用 `gh issue view 42`。

## 当 Skill 要求“发布到议题跟踪系统”时

创建一个 GitHub 议题。

## 当 Skill 要求“获取相关工单”时

按上文的**读取议题**操作。

## 寻路操作

供 `/wayfinder` 使用。**地图**是一个议题，其**子议题**即工单。

- **地图**：一个带 `wayfinder:map` 标签的议题，正文包含备注、迄今的决策和迷雾。`gh issue create --label wayfinder:map`。
- **子工单**：作为 GitHub 子议题关联到地图的议题（见**将议题设为某个父议题的子议题**）。若未启用子议题，把子议题加入地图正文中的任务列表，并在子议题正文顶部写上 `Part of #<map>`。标签：`wayfinder:<type>`（`research`/`prototype`/`grilling`/`task`）。工单一经认领，即指派给主导这项工作的开发者。
- **阻塞关系**：见“约定”下的**阻塞关系**。
- **查询前沿**：列出地图中尚未关闭的子议题（`gh issue list --state open`，范围限定为地图的子议题或任务列表），排除仍有未关闭的阻塞方（见**统计尚未关闭的阻塞方**，或检查 `Blocked by` 行中是否有尚未关闭的议题）或已有负责人的议题；按地图顺序取第一项。
- **认领**：`gh issue edit <n> --add-assignee @me`，这是本次会话的首次写操作。
- **解决**：先执行 `gh issue comment <n> --body "<answer>"`，再执行 `gh issue close <n>`，然后在地图的“迄今的决策”中追加一条上下文指引（要点 + 链接）。
