import assert from 'node:assert/strict'
import { calls } from './consumption-agent.mjs'

const history = (rpc, sessionId) => request => rpc('historyAction', { sessionId, request })
const configuration = { kind: 'configuration', limit: 1 }

// Exercise a real delegated model write before the cutover. Neither this old
// delegation nor a stale operator draft may replace the new user's settings.
export async function seedHistory(rpc, sessionId, workspace, call) {
  const grants = await rpc('grantPolicy', { sessionId, enabled: true, expectedRevision: 0 })
  assert.deepEqual(grants.grants, [{ sessionId, enabled: true }])
  const { revision, ...draft } = await rpc('readPolicy', {})
  const overrides = draft.workspaceOverrides[workspace]
  const tools = { record: true, window: true, controls: true, history: true, assign: true, audit: false, team: false }
  const intent = { ...draft, workspaceOverrides: { [workspace]: { ...overrides, tools } } }
  const request = { action: 'save', intent, expectedRevision: revision }
  const result = await call({ name: 'workflows_controls', args: { request } })
  assert.equal(JSON.parse(result.output).configurationRevision, revision + 1)
  const policy = await rpc('readPolicy', {})
  assert.deepEqual(policy, { ...intent, revision: revision + 1 })
  const send = history(rpc, sessionId)
  const page = await send({ action: 'query', query: configuration })
  assert.equal(page.total, 2)
  const second = await send({ action: 'query', query: { ...configuration, cursor: page.nextCursor } })
  const historyIds = [page.rows[0].historyId, second.rows[0].historyId]
  const original = await send({ action: 'detail', historyIds })
  assert.deepEqual(original.rows.map(row => row.snapshot), [{ ...draft, revision }, policy])
  await send({ action: 'set-context', kind: 'configuration', recordId: original.rows[1].recordId, included: false })
  await send({ action: 'purge', historyIds: historyIds.slice(0, 1) })
  const { rows } = await send({ action: 'detail', historyIds })
  assert.deepEqual(rows.map(row => row.snapshot), [null, policy])
  return { grants, draft, policy, rows, cursor: page.nextCursor }
}

export async function restoreHistory(rpc, saved) {
  const { draft, policy, rows, cursor } = saved.history
  const send = history(rpc, saved.session)
  const next = { action: 'query', query: { ...configuration, cursor } }
  const page = await send(next)
  assert.equal(page.nextCursor, null)
  assert.deepEqual(page.rows.map(row => row.historyId), [rows[1].historyId])
  await assert.rejects(history(rpc, saved.revoked.session)(next), /cursor scope/)
  const detail = await send({ action: 'detail', historyIds: rows.map(row => row.historyId) })
  assert.deepEqual(detail.rows, rows)
  await assert.rejects(send({ action: 'set-context', kind: rows[1].kind, recordId: rows[1].recordId, included: true }),
    { code: 'invalid-input' })
  await assert.rejects(rpc('savePolicy', { expectedRevision: policy.revision - 1, intent: draft }), { code: 'revision-conflict' })
  assert.deepEqual(await rpc('readPolicy', {}), policy)
}

// 0.32.0 is the last package able to author two record versions. Use its own
// session so resuming cleanup cannot invalidate the immutable upgrade witnesses.
export async function interruptCleanup(ctx, rpc, run) {
  let saved
  await run('standard', undefined, async (turn, agent) => {
    const sessionId = agent.id, call = calls(turn, agent)
    for (const [expectedRevision, title] of ['retire-this-copy', 'current-copy'].entries()) {
      const command = { operationId: 'create-' + expectedRevision, action: 'put-workflow', expectedRevision,
        workflowId: 'cleanup', value: { title, axes: [] } }
      await call({ name: 'workflows_record', args: { request: { action: 'apply', command } } })
    }
    const { records, instance } = await rpc('readSession', { sessionId })
    const request = { action: 'purge-source', domain: 'records', request: { operationId: 'clear-copy',
      expectedRevision: records.revision, throughRevision: records.revision,
      targets: [{ kind: 'workflow', workflowId: 'cleanup' }] } }
    const send = history(rpc, sessionId)
    const page = await send({ action: 'query', query: { kind: 'workflow' } })
    assert.equal(page.total, 2)
    const historyIds = page.rows.map(row => row.historyId)
    const initial = await send({ action: 'detail', historyIds })
    assert.match(JSON.stringify(initial.rows[0].snapshot), /retire-this-copy/)
    assert.match(JSON.stringify(initial.rows[1].snapshot), /current-copy/)
    // Stock SDK notification fires after durable commit. Abort the actual RPC,
    // not the backend; no domain is rewritten and no receipt is manufactured.
    const control = new AbortController()
    const off = ctx.on('domain/changed', ({ domain, value }) => {
      if (domain.startsWith('workflows_history_') && value?.instrumentInstanceId === instance.instrumentInstanceId
        && value.actions.at(-1)?.cleanupBatchId) control.abort()
    })
    try {
      const partial = await ctx.typertGateway.invoke({ namespace: 'workflowsControls', method: 'historyAction',
        args: { sessionId, request }, peer: ctx.connection.browserPeer, signal: control.signal })
      assert.equal(control.signal.aborted, true)
      assert.equal(partial.phase, 'partial')
      assert.equal(partial.operationId, request.request.operationId)
      assert.equal(partial.derivedHistoryDeleted, true)
      assert.equal(partial.sourceRecordsDeleted, false)
    } finally { off() }
    saved = { sessionId, request, historyIds, current: initial.rows[1], id: instance.instrumentInstanceId }
  })
  return saved
}

export async function verifyInterruptedCleanup(rpc, { sessionId, request, historyIds, current }) {
  const send = history(rpc, sessionId)
  const verify = async () => {
    const { rows } = await send({ action: 'detail', historyIds })
    assert.equal(rows[0].purged, true)
    assert.equal(rows[0].snapshot, null)
    assert.deepEqual(rows[1], current)
  }
  await verify()
  // Each cold Web boot creates a different operator peer. It may read the evidence,
  // but must not finish a destructive request belonging to the previous principal.
  await assert.rejects(send(request), { code: 'operation-conflict' })
  await verify()
}
