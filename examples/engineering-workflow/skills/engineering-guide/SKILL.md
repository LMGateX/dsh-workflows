---
name: engineering-guide
description: Navigation guide for engineering-workflow. Choose a route for an engineering task when its scope, risk or next step is unclear.
---

Identify the requested outcome, affected boundaries and what the user authorized. Give a short route and explain the risk that justifies it. For advice only, stop at the recommendation. Respond in the user’s language.

- Local defect with known expected behavior: `bug-diagnosis` → `implementation` → `verification`. Escalate to design if fixing it changes shared behavior.

- Cross-module change: `requirement-analysis` → `technical-design` → `task-planning` → `implementation` → `verification`. Resolve business choices before dependent edits. Integrate and check the combined result even when individual tasks pass.

- For a review, instructions or a release assessment, go directly to `code-review-project`, `documentation` or `release-check` respectively. Do not infer permission to publish.

Use only the steps needed. If collaboration is unavailable, keep a checklist and do the work sequentially. Never skip user decisions. Report the result, evidence and open questions.
