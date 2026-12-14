---
name: using-git-worktrees
description: "开始需要与当前工作区隔离的功能开发时，或在执行实施计划之前使用。通过原生工具或备用的 git worktree 方式，确保有隔离的工作区可用。"
---

# 使用 Git 工作树

## 概述

确保工作在隔离的工作区中进行。优先使用平台原生的工作树工具。只有没有可用原生工具时，才改用 Git 手动创建工作树。

**核心原则：**先检测是否已隔离，再用原生工具，最后才退回到 Git。绝不要与运行环境的管理机制对着干。

**开始时说明：**“我正在使用 using-git-worktrees Skill 设置隔离的工作区。”

## 第 0 步：检测是否已隔离

**创建任何东西之前，先检查自己是否已经处于隔离的工作区中。**

```bash
GIT_DIR=$(cd "$(git rev-parse --git-dir)" 2>/dev/null && pwd -P)
GIT_COMMON=$(cd "$(git rev-parse --git-common-dir)" 2>/dev/null && pwd -P)
BRANCH=$(git branch --show-current)
START_HEAD=$(git rev-parse --verify HEAD 2>/dev/null || echo unborn)
printf 'GIT_DIR=%s\nGIT_COMMON=%s\nBRANCH=%s\nSTART_HEAD=%s\n' "$GIT_DIR" "$GIT_COMMON" "$BRANCH" "$START_HEAD"
```

保留输出的 `START_HEAD`（`<START_HEAD>`），以便在第 1a 步由原生工具创建新工作树时查用。

**子模块检查：**在断定“已经位于工作树中”之前，先确认自己不在子模块中：

```bash
# If this returns a path, you're in a submodule, not a worktree — treat as normal repo
git rev-parse --show-superproject-working-tree 2>/dev/null
```

**如果 `GIT_DIR != GIT_COMMON`（且不在子模块中）：**你已位于关联工作树中。跳到第 2 步（项目设置）。不得另建工作树。

报告时说明分支状态：
- 在分支上：“已位于 `<path>` 的隔离工作区，当前分支为 `<name>`。”
- HEAD 分离：“已位于 `<path>` 的隔离工作区（HEAD 分离，由外部管理）。收尾时需要创建分支。”

**如果 `GIT_DIR == GIT_COMMON`（或位于子模块中）：**你在普通的仓库检出目录中。

用户是否已在指令中表明有关工作树的偏好？如果没有，创建工作树前先征得同意：

> “需要我设置一个隔离的工作树吗？这样可以避免改动影响你当前的分支。”

已有明确偏好就照办，无须再问。如果用户不同意，就在原地工作，跳到第 2 步。

## 第 1 步：创建隔离的工作区

**有两种机制。按以下顺序尝试。**

### 1a. 原生工作树工具（首选）

用户已要求使用隔离的工作区（第 0 步已征得同意）。你是否已有创建工作树的方式？可能是名为 `EnterWorktree` 或 `create_worktree` 之类的工具、`/worktree` 命令，或 `--worktree` 标志。如果有，就用它（若工具接受基准引用或修订版本，传入 `<START_HEAD>`），并在第 2 步之前核实基准提交。

原生工具会自动安排目录位置、创建分支并负责清理。有原生工具却使用 `git worktree add`，会产生运行环境看不到也管不了的隐形状态。

**在新工作树中工作。**有些工具会把会话移入新工作树（例如 `EnterWorktree`）；另一些（例如 `create_worktree`）会让你留在当前检出目录，只返回新路径。下面的基准检查、第 2 步、第 3 步以及所有工作，都要在新工作树路径下进行，而不是在最初的检出目录中。

**在第 2 步之前核实基准提交。**如果 `<START_HEAD>` 为 `unborn`，跳过此检查。原生工具可能从远程默认分支而非 `<START_HEAD>` 创建新工作树，从而遗漏尚未推送的本地提交，例如刚写好的计划。在新工作树中运行：

```bash
if [ "$(git rev-parse HEAD)" != "<START_HEAD>" ]; then
    if git merge-base --is-ancestor HEAD "<START_HEAD>"; then
        git merge --ff-only "<START_HEAD>"
    elif ! git merge-base --is-ancestor "<START_HEAD>" HEAD; then
        echo "DIVERGED: worktree=$(git rev-parse --short HEAD) start=<START_HEAD>"
    fi
fi
```

如果输出 `DIVERGED:`（或 `git merge --ff-only` 失败），就停下来，在重置任何内容之前先问人类搭档要基于哪个提交开展工作。否则继续第 2 步。

只有在没有可用的原生工作树工具时，才进入第 1b 步。

### 1b. 备用方案：Git 工作树

**仅当第 1a 步不适用时才用此方案**——即没有可用的原生工作树工具。使用 Git 手动创建工作树。

#### 选择目录

按以下优先顺序选择。用户明确表达的偏好始终优先于观察到的文件系统状态。

1. **检查指令中是否声明了工作树目录偏好。**如果用户已经指定目录，直接使用，无须询问。

2. **检查项目内是否已有工作树目录：**
   ```bash
   ls -d .worktrees 2>/dev/null     # Preferred (hidden)
   ls -d worktrees 2>/dev/null      # Alternative
   ```
   如果找到，就用它。两者都存在时，优先用 `.worktrees`。

3. **如果没有其他指引**，默认使用项目根目录下的 `.worktrees/`。

#### 安全验证（仅限项目内目录）

如果所选目录位于仓库外部（例如指令中声明的外部路径），跳过此检查——`git check-ignore` 在仓库外部会以状态码 128 退出。

**创建工作树之前，必须核实项目内的目录已被忽略**（替换为上面选定的项目内目录，如 `.worktrees`）：

```bash
git check-ignore -q "<project-local-worktree-dir>/"
```

**如果未被忽略（退出码为 1）：**将其加入 `.gitignore`，提交改动后再继续。

**为什么这很关键：**防止意外将工作树内容提交到仓库。

#### 创建工作树

```bash
# Determine path based on chosen location
worktree_path="$LOCATION/$BRANCH_NAME"

git worktree add "$worktree_path" -b "$BRANCH_NAME"
cd "$worktree_path"
```

**沙箱备用方案：**如果 `git worktree add` 因权限错误（沙箱拒绝）而失败，告知用户沙箱阻止了工作树创建，你将改在当前目录中工作。然后在原地进行设置并运行基线测试。

## 第 2 步：项目设置

自动检测并执行适当的设置操作：

```bash
# Node.js
if [ -f package.json ]; then npm install; fi

# Rust
if [ -f Cargo.toml ]; then cargo build; fi

# Python
if [ -f requirements.txt ]; then pip install -r requirements.txt; fi
if [ -f poetry.lock ] || grep -q '\[tool\.poetry\]' pyproject.toml 2>/dev/null; then poetry install; fi

# Go
if [ -f go.mod ]; then go mod download; fi
```

## 第 3 步：验证基线无异常

运行测试，确保工作区一开始就处于正常状态：

```bash
# Use project-appropriate command
npm test / cargo test / pytest / go test ./...
```

**如果测试失败：**报告失败情况，询问是继续还是先调查。

**如果测试通过：**报告准备就绪。

### 报告

```
工作树已就绪，路径为 <full-path>
测试通过（共 <N> 项测试，0 项失败）
已准备好实现 <feature-name>
```

## 速查表

| 情况 | 操作 |
|-----------|--------|
| 已在关联工作树中 | 跳过创建（第 0 步） |
| 位于子模块中 | 按普通仓库处理（第 0 步的子模块检查） |
| 有原生工作树工具可用 | 使用该工具（第 1a 步） |
| 无原生工具 | 改用 Git 工作树（第 1b 步） |
| 存在 `.worktrees/` | 使用它（核实已被忽略） |
| 存在 `worktrees/` | 使用它（核实已被忽略） |
| 两者都存在 | 使用 `.worktrees/` |
| 两者都不存在 | 检查指令文件，然后默认使用 `.worktrees/` |
| 目录未被忽略 | 加入 .gitignore 并提交 |
| 创建时发生权限错误 | 采用沙箱备用方案，在原地工作 |
| 基线测试失败 | 报告失败情况并询问 |
| 没有 package.json/Cargo.toml | 跳过依赖安装 |
| 计划涉及多个仓库 | 在每个仓库中创建对应的工作树，使用相同的分支名 |

## 常见借口

| 借口 | 实际情况 |
|--------|---------|
| “我显然不在工作树里——没必要检查” | 执行第 0 步。运行环境创建的隔离工作区和子模块都容易让人看走眼；用检测命令才能确定。 |
| “`git worktree add` 比找原生工具快” | 原生工具（如 `EnterWorktree`）负责目录选址、分支创建和清理。绕过它是最常犯的错误——这会产生运行环境看不到也管不了的隐形状态。 |
| “工作树目录肯定早就被忽略了” | 运行 `git check-ignore`。工作树目录未被忽略会导致整棵工作树被提交到仓库。 |
| “目录叫什么都行” | 明确指令优先于项目内已有的目录，已有目录又优先于默认的 `.worktrees/`。 |
| “这是全新的工作区——基线测试不着急” | 基线有问题，后面每次失败的原因都会变得难以判断。现在就运行测试；遇到失败后是否继续，由人类搭档决定。 |
