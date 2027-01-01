# Collaboration tools for workflow authors

Write the desired outcome before choosing tools. These are examples for the future executor, not instructions to call tools while drafting. Use only the tools, actions, scope and permissions exposed to the acting session. A Skill cannot grant them.

## Who does what?

- The designated writer updates the original. The workflow describes fields; it does not grant access or select a checkout. Use the actual assignment for role, write scope and recipient.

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
