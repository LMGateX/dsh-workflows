---
name: task-planning
description: Break an agreed design into independently verifiable tasks and plan integration.
---

Use the [plan template](plan.md). Schedule shared contracts first. Give each editable area one owner and each task an acceptance case. Parallelize only independent changes.

If authorized and available, track tickets with `workflows_record`, assign existing direct children with `workflows_assign` and inspect worktree bindings with `workflows_worktree`. A ticket does not grant access or prove isolation.

Otherwise use a local checklist and one agent. The lead reconciles changes, reviews the combined diff and runs the end-to-end case.
