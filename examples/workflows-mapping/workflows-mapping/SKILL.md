---
name: workflows-mapping
description: One-time setup or repair of delivery and decision document bindings in an ordinary DSH main session. Not routine status checks, workflow authoring or business decisions.
---

# Connect existing documents once

Read once in normal mode when asked to inspect, bind, move or detach a source. Usually this is session setup. Do not keep this guide active, run it on every turn or remap after ordinary document updates. If asked for advice, explain only. A new session does not inherit authorization.

## Check the source first

1. Confirm the ordinary main session, the exact request and the designated local checkout, branch and original. Use a workspace-relative path; the checkout can contain uncommitted work. Never switch branches or change permissions. Do not create a progress file, duplicate a fact, answer a question or modify the workflow.
2. Only an authorized ordinary main session that actually reads this built-in guide gets `workflows_mapping` on the next model request. If the first slash step lacks it, do the authorized read-only source check above, then check again. Use `request: {action:"help"}` for the contract. If unavailable, report the gap; use settings, not another session.
3. Inspect only the requested kinds: `request: {action:"mapped",kind:"delivery"}` or `request: {action:"mapped",kind:"decisions"}`. Follow each `next` unchanged to the end; restart the read on a version change. Compare the actual path, selectors, branch where applicable, revision and health. `mappingOmitted` is not empty. Reuse a matching binding. For inspection alone, stop here.

## Map only what was requested

- **Grouped events**: set `workflowId`, `source`, `batch` and `projection`. Match the actual groups, items, order, node keys, phases, hold references and `states`; do not change the workflow. For GW1 read **only** `control.yaml`, never the legacy ledger, reports or target dispositions. `display` supplies a title, not completion or T. Optional `checkout` specifies `branch` and `read`: `working-tree` includes uncommitted files; `git` reads a local branch commit. Legacy `mode:"control"` remains dispatch-only. Convert only with explicit authorization at the same source and revision with no competing binding. Never detach first. Use `request: {action:"preview",kind:"delivery",expectedRevision,mapping,upgrade:{source,revision}}` and check `ruleVersion` and the source revision. Once confirmed, keep the exact `mapping` and `upgrade`, adding top-level `previewPin` from `pin` to the new map operation. Only mapping metadata is returned. Stop and recheck on source or authority changes.
- **Ordinary delivery table**: declare `rows`, `key` (batch, node), `revision`, `display`, disjoint `occupancy` groups and optional `pause` rules. For Markdown supply `section`. Cover the actual stages. If `accepted` still awaits return, retain it; map `return_verified` to release. Two independent holds on one node still mean one blocked node. Do not guess missing stages or send unsupported selectors or code.
- **Decision directory**: use `workflowId`, `source` and `collection:{id,branch,layout:"monthly",prefix:"DEC",extension:"yaml"}` with the existing collection ID, actual checked-out branch, layout and file convention. Do not infer the ID from the batch. No section or row overrides. For a single decision file omit `collection`. Never change one binding just because the other changed.

## Verify, then leave the setup path

For a requested change use `request: {action:"map",kind,operationId,expectedRevision,mapping}`. Use a fresh operation ID and the selected kind’s `configuration`, not the file revision. Reread all pages and match the saved source, format, revision and `current` status. Report whether it is a dispatch reference or a progress view. Readability proves neither completeness nor authority.

On conflict or uncertain effect, inspect again before any retry. Reuse an ID only for the identical operation and inputs. Only with explicit authority use `unmap` with `batch` for delivery or `workflowId` for decisions instead of the mapping. Watermarks survive. For a directory move preserve the old observation, verify all old readers detached and pass `handoff:{source,revision}` on the new mapping. Do not detach to reset history. End the lookup; resume the original task only within its own authority.

After inspection, verified readback or abandonment, finish with `request: {action:"end"}` if available. This does not detach anything. Turn end or revocation also closes the tool. Read the guide again for a new operation.
