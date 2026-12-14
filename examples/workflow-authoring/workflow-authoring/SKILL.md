---
name: workflow-authoring
description: Draft or revise software workflow Skills, pair English instructions with Chinese companions, or check whether both versions require the same behavior.
---

Start from one request. Define the trigger, inputs, output and acceptance check. Do not carry out the workflow you are writing.

Write a plain Skills collection, not a workflow manifest. Use `<name>/SKILL.md` directly under the collection root or under `skills/`, never both. Match the frontmatter `name` to the directory and put triggers in `description`.

Start with one Skill. Split independently useful tasks. When paths diverge, use an ordinary router Skill to explain which Skill fits each case. Put handoffs in the calling Skill: when to stop, what to pass, and which Skill to use next. Check every target exists; directory order does not run steps.

For bilingual work, identify the authoritative language. Pair `SKILL.md` with `SKILL.zh-CN.md` and supporting Markdown likewise. Translate changed passages only. If both sides changed or authority is unclear, show the conflict instead of overwriting. Keep drafts outside the live source.

Reuse the project glossary. For ambiguous terms or changes to obligations, consult the [terminology checks](references/terminology.md). Preserve identifiers and compare actor, timing, scope, exceptions and stopping conditions.

Only for collaboration, consult the [tool guide](references/collaboration-tools.md). Examples: record tickets and progress (`workflows_record`), request a decision (`workflows_decision`), assign an existing direct child (`workflows_assign`), inspect worktree bindings (`workflows_worktree`), review history (`workflows_history`). Provide a permitted fallback; never bypass approval.

Return proposed edits and glossary additions. Explain behavior changes in the author’s language. Compare one normal case and one boundary case; distinguish expected from observed results.
