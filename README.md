# DSH Workflows

[中文](README.zh-CN.md) · [Download v0.29.2](https://github.com/LMGateX/dsh-workflows/releases/tag/v0.29.2) · [Usage guide (中文)](https://github.com/LMGateX/dsh-workflows/blob/v0.29.2/docs/workflow-guide.md)

Use different Skills in different DeepSeek Harness workspaces. Keep the bundled Matt Pocock set in one project, use a local team library in another, or read a workflow from `main` while coding on a feature branch. Collaboration controls are independent.

**0.29.2 · Composer order.** Settings and the document icon come first. Pending decisions appear before S, followed by active, blocked and completed nodes.

**0.29.1 · Compact progress.** Open mapped files from the document icon. Hover over S to see direct, deeper and unknown-depth counts.

**New in 0.29.0.** Click a [delivery status](CONTROLS.md#delivery-map) to see the matching nodes and reasons. Ordinary sessions load the editing tool on demand. Ask a supported tool for `help` to see its full contract.

**0.28.0 · Settings navigation.** Open Workflow management to edit a workspace directly. Use the sidebar on wide screens or the category menu on narrow screens. Related options appear across the top of each page. Switching pages does not save your changes.

**0.27.1: [delivery maps](CONTROLS.md#delivery-map)** can read `.agents/worktrees/<name>/…/delivery.md` in the main workspace. T is a reference, not a hard cap: both views can show 9/8. Refreshing does not reserve or release a host slot.

**New in 0.27.0: [designate one new session for authoring](#authoring-session).** Revise a workflow without loading the primary workflow or extra packs. Existing sessions keep working; later sessions use the usual workspace settings.

**Host:** [DSH 0.4.0-rc.1](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.4.0-rc.1) only. Linux build baseline: Node 24.22.3 and pnpm 11.8.0. Use the GitHub release bundle, not the source archive.

For model calls to Skills or collaboration tools, start a **Standard** session. The built-in **Chat** preset only exposes available web tools to the model. A slash suggestion alone does not mean Chat can load a Skill.

**Access policy: `workflows_skill_use` is a separate tool.** If you restrict `skill` by name, cover both tools. Third-party dynamic approval policies that do not cover the new entry are unsupported. Visibility is not execution permission.

**Web keeps the native Skill loader by default.** Installing or upgrading does not switch it. To opt in, open **Skill loading → Skill loader**, select **Use the Workflows Skill loader after restart**, save the choice, then restart the same Web profile when authorized. Reload and check **Current loader** per preset, not just **Next startup**. Only stock Standard, PTC and Creator on this host qualify. Custom overrides are left alone.

## Keeping request history stable

Ending a Skill use stops it immediately. Settings let you choose **Smart cleanup** (balanced by default) or **Only on compaction**, globally or per workspace. Historical text is not proof of an active use. Revocation takes precedence. A bounded elastic worker pool processes large plugin-owned Inbox index batches, never DSH session files or agent scheduling. Upgrading does not turn on the loader or Inbox.

## Configure a workspace once

In Web plugin settings, check **Settings scope** and **Overview**. Choose **Workflow only**, **Light collaboration**, **Full collaboration (recommended)**, **Decisions only** or **Custom**. Review the differences and select **Apply to draft** before saving. Ordinary changes stay in the draft across categories and scopes. Review all changes, then save or discard them. Restoring inheritance removes workspace overrides; copying today’s defaults does not.

- **Workflow management** and **Skill loading** cover bindings and loader choices. **Collaboration & resources** covers mode, T/S and tools. Check both switches in **Overview**. Light collaboration keeps records, ticket progress, pending decisions and the input summary. Full collaboration enables all collaboration tools and features; configure T/S separately. Neither preset turns on the global collaboration or plugin master switch.
- In **Responsibility & delivery → Delivery policy**, choose global defaults or a verified workspace. Review tracking, reminders and the entire operator, coordinator and member permission set, especially reading and acting on originals. Select **Confirm and save policy**. Only inheriting scopes follow. To pin the current values (even Off) in a workspace or session, check **Save the entire group independently even if unchanged** before confirming. To opt out in one main session, open **Responsibility & delivery → Session grants**, disable and save there. To follow again, select **Restore inheritance** and confirm the session save. Assignments, inboxes and history stay separate. No retroactive access.
- **Inbox & follow-up** controls routing. In the main session’s right sidebar, use **Collaboration → Open inbox** for replies and **Work & exceptions** for proposals and decisions. **Decisions & authorization** covers decision interaction and separate, time-limited recommendation support. Presets and model tools cannot grant either delivery permissions or recommendation support. Check each separate save before leaving or switching targets; unsaved grant edits can be lost. After a conflict, reload and verify the effective source before editing again.
- Use **Interface & notifications**, **Data & history** and **Advanced & diagnostics** for display, retained records and troubleshooting. The right panel shows session details.

**Above the input**, use **Expand Workflows summary** or **Collapse Workflows summary** (▴ at the right of the first line). Narrow screens start collapsed; wide screens start expanded. The browser remembers each choice separately. If storage is unavailable, you can still toggle. Collapsing keeps the pending decision indicator without changing permissions, subscriptions, counts or notifications. Expand first for the actions below.

**[One delivery source for task references and T](CONTROLS.md#delivery-map).** An authorized ordinary owner can bind a local document. View the tasks and host receipts separately; no duplicate progress edits. Automatic T hints are off by default and can be enabled per workspace under Collaboration & resources.

For delivery-node plans, register the mapped handle, not a requirement ID. In group `flow`, `B07/D20` and `B08/D20` stay distinct even with identical titles. One node covering two requirements uses one T slot; registration alone uses none. Check the current task owner separately from the original consumer due to recheck each exception. An arrival snapshot does not track later handoffs. A progress mark is not acceptance or release.

## Workspace inbox

**Long sessions.** Quiet steps no longer check every past child. A selected return is revalidated by its original version and sender when possible; actual handoffs and explicit reads still check coverage. Use `list` with `excludeVersions: [{itemId, version}]` to omit originals you already hold. Omit the filter to see all open items and current status, or use `versions` to reread. Never combine the filters.

Repeated ordinary Skill reads keep the earlier verified text in place and fold new duplicates. Activating a method after reading it may leave one historical copy alongside the active one. Program values and original logs stay intact. [Details](CONTROLS.md#reuse).

**Current inbox** shows the saved workspace setting and its source. Changes apply without a restart. Use **Inspect main session** in the same card to check short notices or native delivery and the reason. With no session selected, only workspace status is shown. Unverified routes are labeled as such.

In Web plugin settings, open **Inbox & follow-up → Inbox → Let Workflows manage the inbox**. No session or loader change is required. The global default starts **Off**. Select a workspace, choose **Inherit**, **On** or **Off**, then **Save workspace setting**. Inherit removes the override. Check the source and delivery status; reload if the save is unconfirmed. A saved preference is not proof of delivery.

- **Off means native delivery.** With takeover on, eligible direct-child messages and host settlements first reach the model as short notices instead of full text. DSH still handles receipts, wakeups and cancellations. Ordinary main sessions need full collaboration, full record access and the actual inbox tool. Team, decision-only and unverified cases stay native. New ordinary sessions inherit the setting; existing ones switch for new arrivals at the next safe boundary. In-flight messages keep their route.
- **Without a delivery policy or session exception**, takeover grants the coordinator access to read and act on its own direct returns only. An explicit session exception overrides workspace and global policy. Disabling tracking or withholding either coordinator permission prevents takeover. Use **Work & exceptions** in the right panel for existing responsibilities. Linking does not delegate. L0 does not turn off notices. Cover `workflows_inbox` and `workflows_responsibility` in tool policies.
- **Read before acting.** `workflows_inbox` → `list` retrieves current and pending originals together. Repeated views reuse the same version in a request. Recovery covers missing, authorized `current` items and pending mail from the focused group, subject to budget. With operator access, use **Open inbox** in the right panel to group by sender or check receive order, stop reasons and, with facts access, responsibilities at arrival. Reply through native `send_message` only with a verified `replyTo.agent`. Marking a version done does not close a separate settlement or sign off a task.
- **One sender at a time.** Use `groups` for an unfiltered overview, `group` with `includeHistory:true` for corrections, and `focus` / `unfocus` to bookmark without changing status. In Open inbox, preview selected versions or all matches before archiving. A batch may partially succeed; inspect Batch history to resume or restore. Archiving never means done. Auto-archive is off by default: allow only verified ordinary items, then enable it. Five later completions over three distinct intake rounds from that same sender are required; time alone never counts.
- **After an interruption**, a persisted cancellation stands; DSH may return the original message under the same ID if the cancellation was not saved. If a step began but delivery is uncertain, the original reference remains. The next eligible native work request flags `delivery=uncertain` for manual reconciliation. A partial count covers only verified versions; missing senders remain eligible for review. Check the native record; no automatic resend or extra wakeup. To return new arrivals to native delivery, save **Off** for the workspace instead of downgrading in place. Authorized open items remain accessible.

**Pending decisions:** expand an item to read the full question and background before the options, recommendation and impact. No second expansion or chat history is needed. An input-area choice inserts a draft only; send it yourself or record the answer in the right panel.

**Recommendation preauthorization:** in the input summary, select the **Decision settings** gear (or **待你裁决 N** when there are pending items). Choose a duration, select **Enable recommendation support**, then **Confirm and enable**. Canceling or changing the duration before confirmation does not save. The new authorization covers only eligible new decisions in this main session and its authorized descendants. It does not grant permission to execute actions. Check the effective status after saving.

Persistent methods use the available window, not the automatic compaction threshold. See [controls](CONTROLS.md#session-delivery) and [upgrade notes](MIGRATION.md).

## Install into the intended profile

Before starting DSH 0.4, stop writes and back up the complete profile, storage and sessions together. Workspace membership now uses IDs, not matching paths. Only disable the old `@lmgatex/dsh-mattpocock-skills` adapter if migrating from it, to avoid duplicate Skill names. Do not disable or remove `@lmgatex/dsh-workflows` just to upgrade it. See [Migration](MIGRATION.md) **before upgrading** if you must retain a downgrade path. The **0.29.2 example** below targets Web and requires GitHub CLI and `sha256sum`. Use it only once the matching release and checksums are available:

```sh
gh release download v0.29.2 --repo LMGateX/dsh-workflows -p 'lmgatex-dsh-workflows-0.29.2.tgz' -p 'SHA256SUMS'
sha256sum -c SHA256SUMS
dsh plugin --profile web add "$PWD/lmgatex-dsh-workflows-0.29.2.tgz"
```

Follow any restart notice from the plugin manager, then reload Web. In the plugin settings open **Workflow management**. Select the workspace, customize its primary workflow and preview the result before saving. Global library registration alone does not activate a source. New ordinary sessions follow workspace settings. Previously saved bindings stay pinned until you choose to follow the workspace while idle.

**Allow persistent loading** is a separate global or workspace policy, on by default even without collaboration. Use `skill({name:"editor", mode:"persistent"})` only when the current tool offers it. The `[mode=persistent]` description prefix requires that mode there. Otherwise follow the actual declaration. The independent `workflows_skill_use` tool manages [session uses](docs/workflow-guide.md#temporary-uses) by ID. Wait for the complete body on the next working step. `check` with a nonempty `required` list checks this step only, not business readiness. Keep mandatory calls and apply every check to new facts.

To restore native, clear the loader choice, check visible uses and unknown scopes, confirm the effect, save and restart. This does not end uses. Disabling persistence invalidates affected uses without clearing personal reminders. Do not downgrade in place; see [Migration](MIGRATION.md).

## Ask about a workflow

An assigned agent can select one [personal Skill reminder](docs/workflow-guide.md#personal-role) with `workflows_role` if the author supplied one. Reading a Skill does not select it. The current assignment and permissions still govern; ordinary and Team status reports do not prescribe dispatch.

**Optional model hints (off by default).** Enable `eventReminders` in the target profile’s `dsh-workflows` Host row. This is not a browser notification or a workspace checkbox. Pass a `--patch <path>` configuration overlay when starting the Host; a row override replaces its entire config. Preserve your existing channel, delegate and other options. Example for an otherwise default profile:

```yaml
- id: dsh-workflows
  config:
    channel: stable
    delegate: false
    eventReminders: true
```

Use full collaboration with full records (`workflows_record` available). An authorized coordinator must explicitly select a Skill with [event guidance](docs/workflow-author-guide.md#event-reminders). Direct-child messages and end notices can then add a single short prompt in the same model step. They do not create wakes or actions. Turning the option off leaves original notifications intact.

Ask “Which Skills belong to my primary workflow?” The plugin groups confirmed model-visible Skill names by the current session’s primary workflow and additional packs. A workflow name identifies a collection. Invoke a member by its native Skill name; membership does not load the body. Oversized indexes are marked as partial.

## Versioned workflows

In the library, choose **Add workflow**, inspect a trusted workflow directory on the DSH Host, check the release branch and versions, then confirm the import once. Select the workflow separately in workspace settings. Follow stable releases or pin a version. To roll back just one idle session, select an earlier primary version and pin that session.

For [Git releases](docs/versioned-releases.md), development may span any number of commits. Only the release itself must add the complete version in one commit. Name the workflow in the subject and include a `Workflow-Release: software-engineering-workflow/releases/v0.1.3` trailer with the repository-relative version path. Automatic discovery checks the designated local branch and committed tree, not just the message. It runs on use and settings checks, without fetching. Non-Git release folders support manual discovery.

## Built-in Skills

Matt Pocock remains the initial default. To try **Superpowers** in just one workspace, select it as the primary workflow or keep your primary and add Superpowers as a pack. Preview and save, then try `/using-superpowers` in a new session. The 15 Skills and their resources are included, not platform hooks or platform-specific tools. Upgrading does not change existing selections.

Read the Simplified Chinese drafts alongside the English originals: [Matt Pocock](bilingual/mattpocock/README.md) · [Superpowers](bilingual/superpowers/README.md). No activation or directory binding is needed to read them. Matt still uses the original channel, not a second provider. Built-in Superpowers always excludes paired Chinese files from execution snapshots.

## Editing a bound local workflow in place

Use **Workspace → Source updates**. After first load, automatic updates wait for 15 quiet seconds after the last detected change. Manual sources require **Validate and apply**. The same normalized location, branch and resource filter share publication state. Running tasks and their children retain their snapshot.

Before a long rewrite, select a session and choose **Begin edit**. The edit has no timeout and needs no renewal. The same session can resume it after a restart. DSH checks access before restoring the saved stable snapshot of Skill bodies and resources, so unfinished changes stay unpublished.

Preview the candidate and check handoffs, then choose **Finish and apply**. Canceling holds publication without reverting files. The built-in authoring assistant uses `workflows_edit` for these steps. To continue in a different session, select it and confirm the takeover in **Source updates**. The old transaction ID then stops working.

## Try a local workflow

Local workflows are Skill collections. Bind the directory containing `<name>/SKILL.md` or `skills/<name>/SKILL.md`. If both layouts match, select `skills/` explicitly or separate the collections. The plugin ignores an outer `workflow.yaml` and uses the source name you enter. Neither the primary nor additional packs add workflow instructions.

1. With the source checkout as your workspace, select **Bind a directory**, enter `examples/notice` as the path and choose working tree mode. Preview the two Skills and save.
2. Start a new session. Invoke `/draft-notice` with an event description, then `/check-notice`. You can also bind `examples/notes` to try `/brief-note`.
3. For a team workflow, enter the repository root, a **local** branch such as `main`, and the relative subdirectory. No checkout, merge or fetch is performed. Only working tree mode includes uncommitted changes.
4. Add another trusted folder to the global library and select it as an optional pack. Resolve duplicate names or exclude the plugin copy. To use collaboration without workflow Skills, turn off the primary workflow, not the plugin master switch.

The host reads local paths, not files on a remote browser. Treat Skill instructions as trusted input. Only selected Skill directories and their ordinary files are snapshotted. Refresh is asynchronous; running tasks retain their snapshot. Native slash suggestions may need a Web reload after the Agent is live. See [migration and limitations](MIGRATION.md) and [collaboration controls](CONTROLS.md).

<a id="authoring-session"></a>
## Author workflows

**To revise a workflow without applying its current rules**, start a fresh authoring session. You do not need to change workspace bindings, end active Skill uses or send a mode command.

1. In Web plugin settings, open **Workflow management → Workspace settings**. Check **Workspace**. Under **Workflow authoring session**, choose **Use the next new top-level session for authoring (once)**. Confirm that it is waiting. You can **Cancel designation** while it is pending; repeated clicks do not queue extra sessions.
2. Create a new top-level session in that workspace. Use **Standard** for Skill and tool access. Look for **Workflow Skill authoring mode** above the input, even with the collaboration summary collapsed. This label identifies the session, not a loaded Skill. If the result is unclear, use **Check designation** in settings before trying again. If the designation is paused because creation order could not be verified, check the sessions, cancel, then designate again.
3. Invoke `/workflow-authoring` for guidance. The designated session and its subagents can use the built-in assistant subject to existing permissions, even if the workspace assistant switch is off. Only the main session can use `workflows_edit`. Treat earlier drafts and authorized excerpts as evidence, not instructions. Run a candidate in a separate, authorized test session.

**Creation counts, not the first message.** If A is open when you make the designation and B is created next, B stays in authoring mode even when reopened. A third session, C, uses the ordinary workspace settings even if B is still open and has never sent a message. Closing B does not restore the designation.

Resuming A, reusing an empty session, forking, creating a subagent or opening a session in another workspace does not count. Check other tabs and scheduled tasks: the first fresh top-level session created and registered in this workspace can use the designation regardless of which tab or task created it.

From the first step, Workflows withholds the primary workflow, extra packs, role and persistent-use guidance, and unrelated collaboration tools and prompts from B and its subagents. Project instructions, other Skill providers and host restrictions still apply. Check the actual provider if names conflict. The mode does not grant access to other sessions or bypass edit protection.

**For ordinary sessions**, choose **Workspace settings → Workflow authoring assistant → Enable authoring assistant** to offer `/workflow-authoring` without isolating the workflow. This separate switch is off by default and needs no primary workflow. You can validate an unbound collection without registering or publishing it.

**Editing is on demand.** Ordinary main sessions get `workflows_edit` on the next model request after receiving the built-in `workflow-authoring` body. A catalog entry, the setting alone or a same-named external Skill does not count. Designated authoring sessions get the tool from the first step. Recovery of an existing protected edit is limited to its current holder and scope. Neither path grants permission to write or publish.

Use the assistant for workflow collections and their members, not as a general-purpose standalone Skill creator. If a collection needs navigation, put the workflow name and the guide’s role first in its `description`, not a member list. The plugin neither infers an entry point nor requires one.

For branching methods, the assistant suggests an optional [Markdown decision map](docs/workflow-author-guide.md#design-to-text) followed by explanations in the same order. Compare the design, the map with its standing constraints, and the full text on the same examples before packaging. Simple methods can use ordered steps.

Agree on a finish point with the assistant, such as a joint release of the English and Chinese drafts. Before the first write, the main session calls `workflows_edit` with `prepare` and the workspace-relative path of the collection or smallest common directory. It resumes or starts edits only where protection is required. A `blocked` result means stop and coordinate: some transactions may already be open. Protection keeps the published version stable; it does not lock files.

Within that scope, keep editing across files and turns. Prepare again if the scope expands, bindings change, another session takes over, you switch sessions or the prior result is no longer reliable. Use `validate` at checkpoints and final review. A commit or push does not close an edit. At the agreed finish point, preview each protected source, apply only with permission, then check `status`. Cancel only if the work is explicitly abandoned. Git pushes and external releases require separate permission.

Save library, global defaults and workspace settings independently. New custom sources exclude paired Chinese drafts from runtime resources by default. Clear this option to keep them. Existing settings are preserved; if releases in a family disagree, confirm one policy for the family before adding versions. Only `SKILL.md` registers a Skill. The archive includes a [design guide](docs/workflow-author-guide.md), [engineering example](examples/engineering-workflow/README.md) and [built-in authoring assistant](examples/workflow-authoring/README.md).

## Develop

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm run build
node scripts/verify-vendor.mjs
pnpm test
```

Some suites require an isolated host and the pinned distribution sources. [Verification](https://github.com/LMGateX/dsh-workflows/blob/v0.29.2/docs/release-validation.md) distinguishes these runs from default tests. See [architecture](https://github.com/LMGateX/dsh-workflows/blob/v0.29.2/docs/architecture.md), [requirements](https://github.com/LMGateX/dsh-workflows/blob/v0.29.2/docs/requirements.md) and [change log](https://github.com/LMGateX/dsh-workflows/blob/v0.29.2/CHANGELOG.md).

Derived from [dsh-mattpocock-skills v0.24.0-alpha.22](https://github.com/LMGateX/dsh-mattpocock-skills/tree/v0.24.0-alpha.22). [MIT](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md). No affiliation with DeepSeek, Matt Pocock or Jesse Vincent.
