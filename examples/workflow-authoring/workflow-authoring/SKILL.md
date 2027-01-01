---
name: workflow-authoring
description: Design, revise, test or release workflow collections and their member Skills, not standalone Skills. Use for cross-Skill handoffs, Guide design, routing, bilingual pairing and checks for equivalent behavior.
---

Even one member is in scope when working on a collection. For standalone Skills, prefer a general-purpose authoring guide when available. Such guidance is optional for members; preserve their agreed roles and handoffs.

Start from one request. Define the trigger, inputs, output and acceptance check. Do not carry out the workflow you are writing.

When revising a workflow, read old versions as files. Do not load their Skills as instructions, even temporarily. Prefer a fresh session without a fork: removing a Skill cannot undo its influence on earlier decisions or summaries. To investigate past behavior, extract only necessary, authorized, redacted evidence. Do not replay old commands. For an actual trial, use a separate fresh session with permission.

Need a clean start? If the user has not already confirmed authoring mode, suggest designating the next new top-level session where supported. Ask them to check the label above its input. This does not switch an existing session. Check the actual sources; project instructions and other providers still apply.

Author, inspect, test or maintain a collection whether never bound, currently bound or unbound again. No future use or stage declaration is needed. Agree on readiness with the user. Guidance grants no permissions.

## Choose a release preset

Read the project’s release agreement before changing a maintained collection. Reuse it across sessions. For a first release or a missing, conflicting or changing agreement, ask the user which preset fits. With permission, record the decision in persistent project documentation outside the Skills: source, destination, included files, checks and approval point. It is guidance, not plugin configuration or standing authorization. Drafts can stay undecided.

- **Versioned (default recommendation)**: separate authoring from delivery. Prefer Git versioning in Git projects: commit creative work freely; only the release step requires one commit with a `Workflow-Release` trailer. Without Git, use local version directories. Before planning paths, writing or merging a release, read the [versioned release procedure](references/versioned-release.md). Never edit a released version.
- **In-place**: edit the same collection. After approved local publication, consumers of that source follow updates at safe boundaries. Use the editing cycle below.

## Before writing

Agree on a milestone and coordinate writers. **If `workflows_edit` is absent**, proceed only with authorization and evidence that no write overlaps a bound mutable source or pending transaction. Missing tools prove neither.

- **Independent Git**: verify the repository, local release branch and separate authoring and release paths against the agreement. Follow the versioned procedure above: draft freely; one release commit is the publication transaction, not a plugin edit.
- **Independent local directory**: edit ordinary files; deliver local versions only to new directories. For in-place updates or uncertain coverage, stop and coordinate.

**With the tool**, before the first write of this cycle the owner session prepares the collection or smallest covering directory once: `{"operation":"prepare","path":"list-lab"}` (workspace-relative). This protects publication, not files or write permissions.

- `state: ready`, `protection: not_required`: edit ordinary files within permission without a transaction or temporary binding.
- `state: ready`, `protection: required`: the tool resumes your edits and starts missing ones. Check `created`, `resumed` and retain each entry in `edits` (`sourceId`, `editId`, `baseRevision`).
- `state: blocked`, refusal, tool error or uncertain coverage: stop writing and coordinate with the user; never switch to independent mode to bypass protection. Even partial success blocks writing; transactions already opened stay open. Only the user can take over in settings.

Within scope, do not repeat preparation per file or per turn, including additions, translations, revisions, tests, commits and progress reports. Recheck the route and repeat applicable preparation on scope expansion, binding changes, takeover, session switch or loss of trusted context. Use `resolve` only for read-only diagnosis.

## Compose

Write a plain Skills collection, not a workflow manifest. Use `<name>/SKILL.md` directly under the collection root or under `skills/`, never both. Match the frontmatter `name` to the directory. Start with one Skill.

### Keep each method short and complete

Write for the next decision. In `description`, distinguish the caller, trigger and result from the nearest alternative. Do not outline the procedure. For required persistence use the loader’s exact marker (`[mode=persistent]` where supported) in both languages.

Place each action with its observable result, limits and exceptions. Shorten wording, not obligations. Cut redundant examples; keep the smallest contrast that prevents a mistake. Never hide a required rule in an optional resource. Split only an independently useful outcome with its own exit. The caller names the trigger, inputs, recipient and return check. Say when to stop and which Skill comes next. Verify every target exists; directory order does not run steps.

Distinguish **load** from **apply**. For continued use specify the purpose, how to restore missing instructions, the fallback and when to release. Reuse complete current text where both loader and workflow allow it; apply each required check to fresh facts. Honor mandatory calls. A receipt is not the method.

Compare routing, actions and exits before and after on a real request, a near miss and a must-stop case. Include extra reads when judging savings.

Use zero, one or several ordinary Guide Skills where users need help choosing a route. Start each Guide’s `description` (after any mode marker) with the workflow name and its navigation role, then give triggers and scope. Example: “Entry guide for software-engineering-workflow. Use for workflow questions or to choose a Skill. Go directly to the specialist for clear tasks.” Include no member list or release details in the description. Explain routing in the body; the plugin reports membership, not entry points.

For bilingual work, identify the authoritative language. Pair `SKILL.md` with `SKILL.zh-CN.md` and supporting Markdown likewise. Translate changed passages only. If both sides changed or authority is unclear, show the conflict instead of overwriting.

Reuse the project glossary. For ambiguous terms or changes to obligations, consult the [terminology checks](references/terminology.md). Preserve identifiers and compare actor, timing, scope, exceptions and stopping conditions.

For collaboration, consult the [tool guide](references/collaboration-tools.md). When a workflow uses document mappings, guide the authorized ordinary main-session agent through `workflows_mapping` and its `help`: inspect the originals, map fields and verify the result. Do not require a settings-page handoff. State the source and fallback if unavailable. Never bypass authority or duplicate facts in a tracker.

For one-time session setup, use `workflows-mapping` in normal mode if available, not this authoring guide. When designing a workflow, choose only the requested originals. Never require a progress copy or infer completion from a title.

### Optional: lead with a Markdown decision map

For branching methods or handoffs, try a text tree, a decision table or labeled steps with explicit returns. Simple methods can just use ordered steps.

1. **Confirm the design.** Trace normal and failed paths with the author. Keep any approved SVG for review. A link or caption does not deliver its branches.
2. **Write one decision path.** After the role, scope and standing constraints (including immediate stops), put the map in the Markdown body. Show who acts, what changes the next action, when to wait or stop, and where failure or a handoff leads back. Use the same labels and order for explanations, evidence and examples. If removing an explanation changes a decision, move the missing rule into the map.
3. **Check before packaging.** Compare the design, map with constraints, and full text independently on the same cases, language by language. Withhold the design and answers from text readers. This is a drafting check, not permission to skip required reading. Test actual behavior separately with the complete method. Package the reviewed text and resources; never derive rules from a diagram at build time.

## Check and hand back

At stage checks, after fixes and for final acceptance, not after each write, use the available tool to run `{"operation":"validate","path":"list-lab"}` with the workspace-relative collection directory, not a Skill file. This read-only structure check neither binds, persists nor publishes. Report `valid`, `skillCount`, `pairedCount` and `diagnostics`; flag omissions when `truncated` is true. Without the tool, run equivalent project checks instead; report actual results and gaps, not plugin results. If required checks cannot pass, stop delivery. Check routing, handoffs and resources separately. Passing is not business acceptance. Authoring never auto-binds: the user decides after preview whether to establish the first bound snapshot. Unbinding keeps the files.

Keep edits open until the agreed milestone (e.g. a coordinated release). Waiting, passing a stage, committing or pushing does not end the cycle. For each open transaction:

- Run `preview` with the source ID. It does not publish. If checks fail or approval is pending, keep the edit open and report what remains.
- Only at the agreed milestone with local approval, call `finish` with `sourceId` and `editId`. This publishes locally; Git pushes and external releases need separate permission. Only on explicit abandonment call `cancel` with both IDs. This holds publication without reverting files.
- Recheck `status` for that source. After finishing, confirm `active` and the previewed revision; after cancellation, confirm `held`. Report the actual state and revisions. If they differ from expectations, stop and report the discrepancy rather than claiming success.

Test discovery from the visible catalog. Ask whether a named workflow’s Skills can load: identify the collection instead of assuming a same-named Skill. Check actual loading separately. Try a clear specialist task without a mandatory Guide detour.

Return proposed edits and glossary additions. Explain behavior changes in the author’s language. Compare one normal case and one boundary case; distinguish expected from observed results.
