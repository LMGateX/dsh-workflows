---
name: workflow-authoring
description: Draft, revise, test or review workflow Skills, pair English instructions with Chinese companions, or check whether both versions require the same behavior.
---

Start from one request. Define the trigger, inputs, output and acceptance check. Do not carry out the workflow you are writing.

Author, inspect, test or maintain a collection whether never bound, currently bound or unbound again. No future use or stage declaration is needed. Agree on readiness with the user. Guidance grants no permissions.

## Before writing

From the owner session use `workflows_edit` before the first write each turn. Repeat on resume (including after compaction or restart), scope changes or known binding changes. Check each target, including new files, with a workspace-relative path, e.g. `{"operation":"resolve","path":"list-lab/skills/check-range/SKILL.md"}`. Other workspaces, sessions or overlapping bindings can matter. The answer is current protection, not a lock or write permission; coordinate concurrent writers.

- `not_required`: write within permission without a transaction. Use ordinary files, not a temporary binding, invented snapshot or draft transaction.
- `required`: for every ID in `sourceIds`, pass it as `sourceId` to `status`. Recover your `editId` and `baseRevision` for unfinished work. Call `begin` and verify your `editId` for every affected source before any write. Repeating `begin` for your open edit returns the same transaction.
- `restricted` or `unknown`, unavailable tool, incomplete coverage or changed ownership: stop writing and coordinate with the user. An empty source list proves nothing. Only the user can take over in settings.

## Compose

Write a plain Skills collection, not a workflow manifest. Use `<name>/SKILL.md` directly under the collection root or under `skills/`, never both. Match the frontmatter `name` to the directory and put triggers in `description`.

Start with one Skill. Split independently useful tasks. When paths diverge, use an ordinary router Skill to explain which Skill fits each case. Put handoffs in the calling Skill: when to stop, what to pass, and which Skill to use next. Check every target exists; directory order does not run steps.

For bilingual work, identify the authoritative language. Pair `SKILL.md` with `SKILL.zh-CN.md` and supporting Markdown likewise. Translate changed passages only. If both sides changed or authority is unclear, show the conflict instead of overwriting.

Reuse the project glossary. For ambiguous terms or changes to obligations, consult the [terminology checks](references/terminology.md). Preserve identifiers and compare actor, timing, scope, exceptions and stopping conditions.

Only for collaboration, consult the [tool guide](references/collaboration-tools.md). Examples: record tickets and progress (`workflows_record`), request a decision (`workflows_decision`), assign an existing direct child (`workflows_assign`), inspect worktree bindings (`workflows_worktree`), review history (`workflows_history`). Provide a permitted fallback; never bypass approval.

## Check and hand back

Run `{"operation":"validate","path":"list-lab"}` with the workspace-relative collection directory, not a Skill file. This read-only structure check neither binds, persists nor publishes. Report `valid`, `skillCount`, `pairedCount` and `diagnostics`; flag omissions when `truncated` is true. Check routing, handoffs and resources separately. Passing is not business acceptance. Authoring never auto-binds: the user decides after preview whether to establish the first bound snapshot. Unbinding keeps the files.

Only for your open transactions, per source:

- Run `preview` with the source ID. It does not publish. If checks fail or approval is pending, keep the edit open and report what remains.
- Only when complete and authorized, call `finish` with `sourceId` and `editId`. This publishes locally; Git pushes and external releases need separate permission. Only on explicit abandonment call `cancel` with both IDs. This holds publication without reverting files.
- Recheck `status` for that source. After finishing, confirm `active` and the previewed revision; after cancellation, confirm `held`. Report the actual state and revisions. If they differ from expectations, stop and report the discrepancy rather than claiming success.

Return proposed edits and glossary additions. Explain behavior changes in the author’s language. Compare one normal case and one boundary case; distinguish expected from observed results.
