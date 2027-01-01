# Collaboration tools for workflow authors

Write the desired outcome before choosing tools. These are examples for the future executor, not instructions to call tools while drafting. Use only the tools, actions, scope and permissions exposed to the acting session. A Skill cannot grant them.

## Who does what?

- The designated writer updates the original. The workflow describes fields; it does not grant access or select a checkout. Use the actual assignment for role, write scope and recipient.

## Choose what the dashboard can show

**One source can be enough.** Ask which original the user wants to expose and what a human should learn from it. A binding is a read-only view, not a new journal, task grant, acceptance or source of scheduling authority. Do not change the workflow schema, add a progress file or require another role to repeat a fact.

- For an ordinary node list, map the stable batch and node keys, title, optional owner, stage and reason. Translate business stages into the four display categories. For example, `unassigned` is idle; `claimed` or `adopted` starts work; `dispatched`, `received`, `transferred`, `submitted`, `integrated`, `rejected` and `accepted` retain it. Only `return_verified` counts as completed in this example. Pair each `hold` with its own `lifted` target. Two open holds on one node mean one blocked node; lifting one keeps it blocked. T counts only in-progress nodes. Use the actual project terms, not this example as a default.
- For a dispatch journal, check the installed contract. In 0.37.0 the single-journal form below shows dispatch references only. Do not mix its format with ordinary field selectors. `current` means the source was readable, not that progress is complete. A `display` event names a node; it says nothing about completion. Missing stages are unknown, not idle or zero.
- Example: GW1 exposes only `control.yaml`. Verify the designated checkout and its working copy. Do not bind or follow node reports, target dispositions or the legacy ledger, even if the journal names them. Four active holds on three nodes do not mean four blocked nodes. Do not promise a completion count from titles and holds. The separate decision binding is unaffected.

**Design versus installed capability.** The general design uses declarative rules for fields, ordering, grouping and status translation. A complex mapping may use an explicitly approved, isolated TypeScript mapper only if the host supports it. It receives only authorized input and returns data, never authority. Never run pasted code or load project scripts to fill a gap. Do not send proposed branch, nested-selector or mapper options unless `help` supports them. If the requested view is unsupported, explain the missing facts or capability; leave bindings intact.

## Document mappings

When the task includes binding, have the authorized agent in the ordinary main session do it directly. Settings are an alternative, not a required confirmation. Do not change permissions or use another session. If the tool is absent, read authorized originals and report what remains unbound.

1. Inspect the designated checkout, branch, workspace-relative path and current original. Ask `workflows_mapping` for `request: {action:"help"}`. Use the examples as shapes, not as project values.
2. Read `request: {action:"mapped",kind:"delivery"}` or use `kind:"decisions"`. Pass each `next` as the next request unchanged until null. Reuse a matching binding. `mappingOmitted` is not an empty format.
3. Call `workflows_mapping` with `request: {action:"map",kind,operationId,expectedRevision,mapping}`. Use a new operation ID and that kind’s `configuration` as `expectedRevision`, not a document revision. Put selectors directly in `mapping` beside `workflowId` and `source`.
   - Delivery: add `batch`, the Markdown `section` if needed, `rows`, `key` (batch then node), `display`, disjoint `occupancy` stages and any `pause` rules. Include every actual event. For a single control journal instead use `{workflowId,source,batch,mode:"control"}` with plain YAML. No mixed modes or inferred completion.
   - Decision file: default format `{}`; use e.g. `fields:{question:"prompt"}` for aliases. For a directory add `collection:{id,branch,layout:"monthly",prefix:"DEC",extension:"yaml"}` using the actual branch, layout and names. Omit section and row overrides.
4. Reread all pages. Match path, normalized selectors, source revision and `current` health against the original. If stale or uncertain, check the effect first; replay only the identical request with the same ID. To detach when authorized, use `unmap` with `batch` or `workflowId` instead of the mapping. Watermarks survive. Before a directory move preserve the collection observation, detach all old readers and supply `handoff:{source,revision}` on the new map. Never detach just to reset history.

## Other collaboration tools

- Use native DSH delegation and messages. Check creation, actual assignment, return, recheck and acceptance separately. Do not duplicate an accepted child if a later step fails. Keep existing Team work on the native board. Verify worktrees with Git and current usage; a path does not authorize removal.
- An authorized coordinator can use `workflows_inbox` to recover direct returns. Read each original and its exact version. Marking mail done does not accept work. If unavailable, reconcile native messages and settlements.

## A decision is missing

Ask directly unless a valid preauthorization applies. For a new question only, the authorized ordinary main session uses `workflows_recommendation` → `prepare` **before** the writer proposes it, then `adopt` for the exact version and sole recommended option. Check the actual reply first. Never substitute a recommendation for personal confirmation, a prior reply or an unresolved remainder. Missing proof, conflict, expiry or revocation bars new adoption.

The writer verifies the receipt and records it in the original. It is not a human reply or permission to implement. Check write authority and revision. Reuse an operation ID only for the identical request; reread on conflict. Where parallel work is unavailable, proceed serially only within existing authority. Stop affected steps rather than changing policy.
