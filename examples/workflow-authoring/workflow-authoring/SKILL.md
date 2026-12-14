---
name: workflow-authoring
description: Draft or revise software workflow Skills, pair English instructions with Chinese companions, or check whether both versions require the same behavior.
---

Start from one request. Define the trigger, inputs, output and acceptance check. Do not carry out the workflow you are writing.

Before changing a live collection, call `workflows_edit` with `operation: status` to list eligible sources. Confirm the target `sourceId` (not a path); call `begin` with that ID before the first write. Keep the returned `editId` and repeat `begin` before expiry to renew. If the target is unclear, held for someone else, or the tool is unavailable, stage drafts outside the live source and ask the owner instead of editing it.

Write a plain Skills collection, not a workflow manifest. Use `<name>/SKILL.md` directly under the collection root or under `skills/`, never both. Match the frontmatter `name` to the directory and put triggers in `description`.

Start with one Skill. Split independently useful tasks. When paths diverge, use an ordinary router Skill to explain which Skill fits each case. Put handoffs in the calling Skill: when to stop, what to pass, and which Skill to use next. Check every target exists; directory order does not run steps.

For bilingual work, identify the authoritative language. Pair `SKILL.md` with `SKILL.zh-CN.md` and supporting Markdown likewise. Translate changed passages only. If both sides changed or authority is unclear, show the conflict instead of overwriting. Keep drafts outside the live source.

Reuse the project glossary. For ambiguous terms or changes to obligations, consult the [terminology checks](references/terminology.md). Preserve identifiers and compare actor, timing, scope, exceptions and stopping conditions.

Only for collaboration, consult the [tool guide](references/collaboration-tools.md). Examples: record tickets and progress (`workflows_record`), request a decision (`workflows_decision`), assign an existing direct child (`workflows_assign`), inspect worktree bindings (`workflows_worktree`), review history (`workflows_history`). Provide a permitted fallback; never bypass approval.

For an open edit, use `preview` with the same source ID after checking the changes. A preview does not publish or prove the handoffs work. Only when complete and authorized, call `finish` with the source and edit IDs and report the returned state. If abandoning the edit, use `cancel` with both IDs; this holds publication without undoing files. If interrupted or the lease is lost, stop writing and ask the owner to check the pending changes.

Return proposed edits and glossary additions. Explain behavior changes in the author’s language. Compare one normal case and one boundary case; distinguish expected from observed results.
