# Collaboration tools for workflow authors

Write the desired outcome before choosing tools. These are examples for the future executor, not instructions to call tools while drafting. Use only the tools, actions, scope and permissions exposed to the acting session. A Skill cannot grant them.

## Five common choices

- `workflows_record`: read the overview with `{"action":"read"}`. Use `put-ticket` for a ticket; `set-task-progress` requires the capability and an authorized task reference. Do not mark the whole ticket delivered for a single subtask.
- `workflows_decision`: read with `{"action":"read"}`. For a new question use `put-decision` with `workflowId` set to `decisions`. Preserve both IDs on updates. A recommendation or recorded result is not authorization.
- `workflows_assign`: supply the real direct child’s `sessionId` plus `workflowId` and `ticketIds` for a scoped assignment. This does not create a child. Omitting the workflow does not grant access to tickets.
- `workflows_worktree`: `{"action":"read","query":{"kind":"binding"}}` inspects bindings. An `observation` is not proof of a binding. Marking a record cleaned does not delete a checkout.
- `workflows_history`: coordinators may query with `{"action":"query","query":{"limit":5}}`. Assigned children use authorized current records instead. Do not add cleanup to a read workflow.

For record or decision writes, check the live `apply` contract. Use the real `workflowId`, target ID, `operationId`, `expectedRevision` and action-specific value. Use the returned revision for the intended operation, not a guessed number. Reuse an operation ID only for the identical request. On conflict, reread before revising the proposal.

## Only if the task calls for more

- Prefer native dispatch for ordinary work. Optional `workflows_delegate` handles managed creation. Check creation, binding and assignment separately. Do not duplicate an accepted child when a later step fails.
- `workflows_team` links existing Team tasks and supports scoped reports; use native messages for handoff. `workflows_window` manages execution reservations, not task completion.
- `workflows_resource` reads a known `resourceId`. `workflows_audit` reads supervision evidence within scope. `workflows_controls` concerns policy; do not change policy to make a Skill work.

Fallback: one agent tracks scope, owner, evidence and blockers in a checklist. Ask the user directly when an answer is missing. Stop any step requiring unavailable authorization.
