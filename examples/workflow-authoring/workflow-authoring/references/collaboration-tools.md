# Collaboration tools for workflow authors

Write the desired outcome before choosing tools. These are examples for the future executor, not instructions to call tools while drafting. Use only the tools, actions, scope and permissions exposed to the acting session. A Skill cannot grant them.

## Five common choices

- `workflows_record` is read-only. Use node identities from the current delivery document; do not create groups or register tasks. Historical references grant no access.
- `workflows_mapping` binds authorized structured documents with `map`, checks the source with `mapped` and detaches with `unmap`. Read actual work and unresolved questions from their original documents. For an unmapped question use ordinary user input.
- `workflows_assign`: scope access to the real direct child’s `sessionId` using the delivery mapping’s `workflowId` and `ticketIds`. Verify current sources and the actual parent chain. Do not reuse a name after source loss, replacement or revocation. This does not create a child. Never use a ticketless fallback to bypass restrictions.
- Use native Git facilities to check worktrees. A path or a name does not grant permission to remove a checkout.
- `workflows_history`: coordinators may query with `{"action":"query","query":{"limit":5}}`. Assigned children use authorized current records instead. Do not add cleanup to a read workflow.

Check write authority and the current revision. Reuse an operation ID only for the identical request. Reread the source after a conflict.

## Only if the task calls for more

- Prefer native dispatch for ordinary work. Optional `workflows_delegate` handles managed creation. Check creation and assignment separately. Do not duplicate an accepted child when a later step fails.
- `workflows_team` links existing Team tasks and supports scoped reports; use native messages for handoff.
- `workflows_audit` reads supervision evidence within scope. `workflows_controls` concerns policy; do not change policy to make a Skill work.

Fallback: one agent tracks scope, owner, evidence and blockers in a checklist. Ask the user directly when an answer is missing. Stop any step requiring unavailable authorization.
