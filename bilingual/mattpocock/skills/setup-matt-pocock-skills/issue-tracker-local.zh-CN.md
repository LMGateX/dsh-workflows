# 议题跟踪系统：本地 Markdown

本仓库的议题和规格说明以 Markdown 文件的形式存放在 `.scratch/` 中。

## 约定

- 每项功能一个目录：`.scratch/<feature-slug>/`
- 规格说明位于 `.scratch/<feature-slug>/spec.md`
- 实现类议题按工单分别存放在 `.scratch/<feature-slug>/issues/<NN>-<slug>.md`，从 `01` 开始编号，绝不将所有工单合并到一个文件中
- 在每份议题文件靠近开头的位置用一行 `Status:` 记录分诊状态（角色字符串见 `triage-labels.md`）
- 将评论和对话历史追加到文件底部的 `## Comments` 标题下

## 当 Skill 要求“发布到议题跟踪系统”时

在 `.scratch/<feature-slug>/` 下新建文件（必要时创建目录）。

## 当 Skill 要求“获取相关工单”时

读取引用路径指向的文件。用户通常会直接给出路径或议题编号。

## 寻路操作

供 `/wayfinder` 使用。**地图**是一个文件，每张工单对应一个**子文件**。

- **地图**：`.scratch/<effort>/map.md`（正文包含备注、迄今的决策和迷雾）。
- **子工单**：`.scratch/<effort>/issues/NN-<slug>.md`，从 `01` 开始编号，正文写明问题。用一行 `Type:` 记录工单类型（`research`/`prototype`/`grilling`/`task`），用一行 `Status:` 记录 `claimed`/`resolved`。
- **阻塞关系**：在靠近开头的位置写一行 `Blocked by: NN, NN`。列出的所有文件都标为 `resolved` 后，工单即解除阻塞。
- **前沿**：扫描 `.scratch/<effort>/issues/`，找出尚未关闭、未受阻塞且无人认领的文件，优先选编号最小的。
- **认领**：在开展任何工作前，设置 `Status: claimed` 并保存。
- **解决**：在 `## Answer` 标题下追加答案，设置 `Status: resolved`，然后在 `map.md` 地图的“迄今的决策”中追加一条上下文指引（要点 + 链接）。
