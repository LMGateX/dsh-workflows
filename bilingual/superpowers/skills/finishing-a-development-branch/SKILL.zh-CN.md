---
name: finishing-a-development-branch
description: 实现已完成、所有测试均已通过，需要决定如何集成工作成果时使用
---

# 开发分支收尾

## 概述

**核心原则：** 验证测试 → 检测环境 → 列出选项 → 执行所选操作 → 清理。

**开始时声明：** “我正在使用 finishing-a-development-branch Skill 完成这项工作的收尾。”

## 你无权自行删除从未提交过的文件

工作树中从未提交过的文件（`git status --porcelain` 列出的所有内容）在别处没有副本：任何分支上都没有，Git 历史记录中也没有，无法恢复。不得通过任何途径自行删除：不能使用 `rm`、`git clean`、`git stash`、`git checkout`/`git restore` 或 `git worktree remove --force`。“清理”“移除工作树”和“删除分支”都不涵盖这些文件。只有你的人类搭档针对这些具体文件给出的答复才算数。

如果你提问后没有得到答复（问题被跳过、会话不支持交互，或对方没有回复），就按**保留这些文件**处理：将文件及其工作树保留在原处，完成其余工作，并在本轮结束时列出文件清单并再次提问。

## 第 1 步：验证测试

运行项目的完整测试套件（`npm test` / `cargo test` / `pytest` / `go test ./...`）。

**如果测试失败**，报告失败情况并停下。只有全部测试通过后才能展示菜单：

```
测试未通过（<N> 项失败）。必须先修复才能完成收尾：

[展示失败情况]
```

**如果测试通过：** 继续第 2 步。

## 第 2 步：检测环境

```bash
GIT_DIR=$(cd "$(git rev-parse --git-dir)" 2>/dev/null && pwd -P)
GIT_COMMON=$(cd "$(git rev-parse --git-common-dir)" 2>/dev/null && pwd -P)
# Capture now, while still inside the workspace — Step 5 changes directory
# before cleanup (Step 6) needs this value
WORKTREE_PATH=$(git rev-parse --show-toplevel)
```

如果 `GIT_DIR != GIT_COMMON`，列出仅存在于此工作树中的文件：

```bash
git status --porcelain -uall
```

只要有任何输出，在你的人类搭档决定如何处理这些文件之前，就不能清理工作树（见第 6 步）。测试和选定的集成操作仍可继续。

Superpowers 自己的计划工作区和持久化的头脑风暴会话会把自身设为忽略项，因此 `git status` 不会列出它们，而第 6 步的 `git worktree remove` 会直接删除它们，不会拒绝执行。还要从工作树根目录检查这些位置是否有留存的目录：

```bash
find .superpowers/sdd .superpowers/brainstorm -mindepth 1 -maxdepth 1 -type d 2>/dev/null || true
```

输出的每个目录（未完成的计划工作区、其他并行计划的工作区，或通过 `--project-dir` 持久化的头脑风暴会话）都要与上面 `git status` 列出的内容一并处理。在你的人类搭档做出决定之前，必须暂停清理（见第 6 步）。

据此决定展示哪个菜单，以及如何清理：

| 状态 | 菜单 | 清理方式 |
|-------|------|---------|
| `GIT_DIR == GIT_COMMON`（普通仓库） | 标准的 3 个选项 | 没有要清理的工作树 |
| `GIT_DIR != GIT_COMMON`，具名分支 | 标准的 3 个选项 | 视来源而定（见第 6 步） |
| `GIT_DIR != GIT_COMMON`，HEAD 分离 | 精简为 2 个选项（不提供合并） | 由外部管理，保留在原处 |

## 第 3 步：确定基线分支

基线分支就是本次工作从中分出的分支，通常在计划、对话或该分支的上游设置中有说明。如果还不确定，就问：“这个分支是从 <your best guess> 分出来的，对吗？”合并前先确认：合并到错误的基线分支后，撤销的代价很高。

## 第 4 步：列出选项

**普通仓库和具名分支的工作树——严格按原样展示以下 3 个选项：**

```
实现已完成。你想怎么处理？

1. 在本地合并回 <base-branch>
2. 推送并创建拉取请求
3. 保持分支原样（我稍后自行处理）

你选哪一项？
```

**HEAD 分离——严格按原样展示以下 2 个选项：**

```
实现已完成。当前 HEAD 处于分离状态（工作区由外部管理）。

1. 推送为新分支并创建拉取请求
2. 保持原样（我稍后自行处理）

你选哪一项？
```

原样展示菜单，保持简洁，所有选项都必须来自上面的列表。只有你的人类搭档明确提出要丢弃工作成果时，才可以这样做（见下文“如果你的人类搭档要求丢弃工作成果”）。等待对方答复；如何集成由对方决定。

## 第 5 步：执行所选操作

### 选项 1：在本地合并

```bash
# Get main repo root for CWD safety
MAIN_ROOT=$(git -C "$(git rev-parse --git-common-dir)/.." rev-parse --show-toplevel)
cd "$MAIN_ROOT"

# Merge first — verify success before removing anything
git checkout <base-branch>
git pull
git merge <feature-branch>

# Verify tests on merged result
<test command>
```

如果合并后的测试失败，立即停下，将工作树和分支保留在原处并调查原因。由于尚未推送任何内容，合并只发生在本地，可以恢复。

合并后的测试全部通过后，先清理工作树（第 6 步），再删除分支：

```bash
git branch -d <feature-branch>
```

### 选项 2：推送并创建 PR

```bash
git push -u origin <feature-branch>
# From a detached HEAD, name the new branch on the remote:
# git push origin HEAD:refs/heads/<new-branch>
```

然后使用代码托管平台的工具，向 <base-branch> 发起拉取请求或合并请求。如果平台提供 CLI，就使用 CLI；否则使用大多数平台在推送时输出的创建链接。如果仓库有 PR 模板和惯例，请遵循它们，并将请求的 URL 告知你的人类搭档。

如果计划执行者的最后一条消息列出了推迟处理的轻微问题或暂时搁置的审查发现，请把这些行复制到 PR 描述的“延期事项”一节。你的人类搭档会在那里审查这些内容，而且会话结束后它们仍会保留。

保留工作树，你的人类搭档会在那里根据 PR 反馈反复修改。

### 选项 3：保持原样

报告：“保留分支 <name>。工作树已保留在 <path>。”

### 如果你的人类搭档要求丢弃工作成果

只有在对方明确要求丢弃工作成果时，才走这条路径。先请求确认：

```
以下内容将被永久删除：
- 分支 <name>
- 所有提交：<commit-list>
- 位于 <path> 的工作树

请输入 ‘discard’ 确认。
```

等待对方输入完全一致的确认词。收到后执行：

```bash
MAIN_ROOT=$(git -C "$(git rev-parse --git-common-dir)/.." rev-parse --show-toplevel)
cd "$MAIN_ROOT"
```

然后清理工作树（第 6 步）并强制删除分支：

```bash
git branch -D <feature-branch>
```

## 第 6 步：清理工作区

**仅在选择选项 1 或已确认丢弃时执行。** 选项 2 和 3 始终保留工作树。进入清理步骤的两条路径都已将当前目录切换到主仓库根目录，因为必须在工作树外执行移除操作。两条路径都使用第 2 步在切换目录之前记录的 `GIT_DIR`、`GIT_COMMON` 和 `WORKTREE_PATH` 值。

**如果 `GIT_DIR == GIT_COMMON`：** 这是普通仓库，没有要清理的工作树。到此结束。

**如果 `WORKTREE_PATH` 位于 `.worktrees/`、`worktrees/` 或指令中声明的工作树目录下：** 此工作树由 Superpowers 创建，清理由我们负责：

针对 `"$WORKTREE_PATH"` 重新执行第 2 步的两项检查（`git -C "$WORKTREE_PATH" status --porcelain -uall` 和 `find "$WORKTREE_PATH/.superpowers/sdd" "$WORKTREE_PATH/.superpowers/brainstorm" -mindepth 1 -maxdepth 1 -type d 2>/dev/null || true`）。仅当两项检查均无任何输出时，才执行下面的命令块（`git worktree remove` 会直接删除 `.superpowers/`，不会拒绝执行）：

```bash
git worktree remove "$WORKTREE_PATH"
git worktree prune  # Self-healing: clean up any stale registrations
```

**如果移除被拒绝**（`contains modified or untracked files`），或第 2 步列出了文件，就说明工作树中有仅存于此处的文件，如未提交的计划、笔记或草稿。立即停止清理。工作树、其中的文件及其分支都要保持原样，并询问：

```
已合并并通过测试。我在移除工作树前停了下来，因为 <path> 中的以下文件
从未提交过，其他地方也没有副本（Git 历史记录中也没有）：

<file list>

a. 将它们提交到 <branch>，然后由我移除工作树
b. 将它们移到 <main repo root>，然后由我移除工作树
c. 永久删除它们
d. 保持工作树原样

你选哪一项？
```

仅执行对方选择的操作。没有答复就按 (d) 处理，保留工作树。绝不能替对方选择 (c) 删除，也绝不能声称删除的文件可以恢复。

`.superpowers/` 下的目录存放的是本地草稿和原型，不是分支提交的内容。可以将它们移到 `<main repo root>`，也可以删除，或保持工作树原样；绝不能提交或强制添加（`git add -f`）这些目录。第 2 步的两项检查均无输出后，再移除工作树。

**其他情况：** 此工作区归宿主环境管理，保留在原处。如果平台提供退出工作区的工具，就使用它。

## 速查表

| 选项 | 合并 | 推送 | 保留工作树 | 清理分支 |
|--------|-------|------|---------------|----------------|
| 1. 在本地合并 | 是 | - | - | 是 |
| 2. 创建 PR | - | 是 | 是 | - |
| 3. 保持原样 | - | - | 是 | - |
| 丢弃（仅限明确要求） | - | - | - | 是（强制） |

## 常见借口

| 借口 | 实情 |
|--------|---------|
| “这次会话早些时候测试已经通过了。” | 在即将集成的代码树上运行测试套件。一次测试通过只能证明当时受测的那棵代码树通过了测试。 |
| “对方显然希望合并。” | 如何集成由你的人类搭档决定。展示菜单并等待答复。 |
| “对方似乎不打算再做这个功能了，我来提供丢弃选项。” | 现有菜单就是完整菜单。只有你的人类搭档明确说要丢弃时才能丢弃。 |
| “‘嗯，删了吧’就算确认了。” | 只有输入 `discard` 一词才算授权删除。 |
| “PR 已经建好了，工作树现在只是累赘。” | 还要在该工作树中根据 PR 反馈修正问题。工作成果合入之前，必须保留它。 |
| “另一个工作树看起来过时了，我顺手清理一下。” | 只清理 `.worktrees/`、`worktrees/` 或指令中声明的工作树目录下的工作树。其余都归宿主管理。 |
| “移除被拒绝了，用 `--force` 只是把清理做完。” | 被拒绝说明有文件只存在于那个工作树中。`--force` 会永久销毁它们。把情况展示给你的人类搭档并询问。 |
| “我先删除未跟踪的文件，这样就不用 `--force` 也能移除了。” | 这与 `--force` 造成的损失相同。在这里，`rm`、`git clean` 和 `git stash` 都等同于删除。列出清单并询问。 |
| “对方说要清理，所以也包括这些文件。” | 对方要求清理工作树，还没见过这些文件。要针对文件单独询问。 |
| “我问过了，问题被跳过了，那我就自行判断。” | 跳过问题不等于同意。保留文件和工作树，在最后一条消息中再次询问。 |
| “只是些随手记的笔记。” | 你无法判断它们的价值。只有你的人类搭档能判断。 |
| “可以从 Git 历史记录中恢复。” | 从未提交过的文件不在 Git 历史记录中。一旦删除，就再也找不回来了。 |
| “合并后测试失败大概只是偶发的。” | 合并后的测试一旦失败，一切操作都要停下。调查期间，分支和工作树保持原样。 |
| “基线分支显然是 main。” | 确认分叉点，或询问对方。合并到错误的基线分支后，撤销的代价很高。 |
| “推送被拒绝了，强制推送就能解决。” | 推送被拒绝说明远端发生了变化。先调查；只有你的人类搭档明确要求时才能强制推送。 |
