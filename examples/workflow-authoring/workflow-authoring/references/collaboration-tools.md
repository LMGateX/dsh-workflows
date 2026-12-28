# Collaboration tools for workflow authors

Write the desired outcome before choosing tools. These are examples for the future executor, not instructions to call tools while drafting. Use only the tools, actions, scope and permissions exposed to the acting session. A Skill cannot grant them.

## Five common choices

- `workflows_record` reads collaboration identities. Only use `put-workflow` with empty `axes` and `put-task-reference` for authorized identity or access needs, not to report progress.
- `workflows_mapping` binds authorized structured documents with `map`, checks the source with `mapped` and detaches with `unmap`. Read actual work and unresolved questions from their original documents. For an unmapped question use ordinary user input.
- `workflows_assign`: supply the real direct child’s `sessionId` plus `workflowId` and `ticketIds` for a scoped assignment. This does not create a child. Omitting the workflow does not grant access to tickets.
- Use native Git facilities to check worktrees. A path or a name does not grant permission to remove a checkout.
- `workflows_history`: coordinators may query with `{"action":"query","query":{"limit":5}}`. Assigned children use authorized current records instead. Do not add cleanup to a read workflow.

Check write authority and the current revision. Reuse an operation ID only for the identical request. Reread the source after a conflict.

## Only if the task calls for more

- Prefer native dispatch for ordinary work. Optional `workflows_delegate` handles managed creation. Check creation and assignment separately. Do not duplicate an accepted child when a later step fails.
- `workflows_team` links existing Team tasks and supports scoped reports; use native messages for handoff.
- `workflows_audit` reads supervision evidence within scope. `workflows_controls` concerns policy; do not change policy to make a Skill work.

Fallback: one agent tracks scope, owner, evidence and blockers in a checklist. Ask the user directly when an answer is missing. Stop any step requiring unavailable authorization.
