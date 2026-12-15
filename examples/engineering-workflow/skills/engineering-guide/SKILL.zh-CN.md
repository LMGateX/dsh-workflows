---
name: engineering-guide
description: engineering-workflow 的导航指南。工程任务的范围、风险或下一步不明确时，选择合适的处理路径。
---

明确目标、影响边界和授权范围。简述路径及选择依据。若仅需建议，给出建议后停止。用用户的语言答复。

- 预期明确的局部缺陷：`bug-diagnosis` → `implementation` → `verification`。如果修复会改变共用行为，转入设计。

- 跨模块变更：`requirement-analysis` → `technical-design` → `task-planning` → `implementation` → `verification`。依赖业务选择的修改应等待明确答复。即使各任务通过，也要集成后验证整体结果。

- 审查、使用说明或发布评估分别直接使用 `code-review-project`、`documentation` 或 `release-check`。不要推断已有发布授权。

只选必要步骤。协作不可用时，列清单并顺序执行，不能跳过用户裁决。汇报结果、证据和未决问题。
