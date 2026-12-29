import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadSDK, mountedFixture, policy, sdk } from './fixtures/runtime-host.mjs'

test('mounted record machine schema accepts only one matching selector form', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const toolStep = sdk.ToolStep.capture(f.ctx.tools, f.root)
  const assembled = await f.ctx.systemPrompt.assemble({ scope: f.root, toolStep })
  const schema = assembled.tools.find(tool => tool.name === 'workflows_record')
  assert.ok(schema, 'the admitted record tool advertises the machine schema')
  assert.doesNotMatch(schema.description, /put-workflow|put-task-reference/)
  const reference = { source: { kind: 'unverified' }, locator: 'plan' }
  const validateReference = value => sdk.validateJsonSchemaValue(schema.parameters, { request: { action: 'apply', command: {
    action: 'put-task-reference', workflowId: 'flow', localTicketId: 'B07/D20', expectedRevision: 1, operationId: 'ref', value,
  } } })
  assert.notEqual(validateReference(reference).length, 0)
  for (const key of ['nodeId', 'batch', 'requirements', 'after', 'owner', 'statuses'])
    assert.notEqual(validateReference({ ...reference, [key]: 'extra' }).length, 0, key)
  if (process.env.DSH_CONTROLS_HOST_ROOT) {
    const { renderToolsSdk } = await loadSDK('@deepseek-ai/dsh-tool-registry-ptc')
    assert.doesNotMatch(renderToolsSdk([schema]), /put-workflow|put-task-reference|action: "apply"/)
    t.diagnostic('Record PTC SDK bytes: ' + Buffer.byteLength(renderToolsSdk([schema])))
    t.diagnostic('Record parameter JSON bytes: ' + Buffer.byteLength(JSON.stringify(schema.parameters)))
  }
  const validate = query => sdk.validateJsonSchemaValue(schema.parameters, { request: { action: 'read', query } })
  for (const query of [
    { kind: 'workflow' },
    { kind: 'window-execution', limit: null },
    { kind: 'task-reference', workflowId: 'flow', recordId: '["flow","ticket"]', cursor: 'opaque' },
    { kind: 'workflow', target: { workflowId: 'flow' } },
    { kind: 'task-reference', target: { workflowId: 'flow', localTicketId: 'ticket' } },
  ]) assert.deepEqual(validate(query), [], JSON.stringify(query))

  for (const [query, repair] of [
    ...['ticket', 'decision', 'status-count', 'window-ticket', 'pending-release', 'worktree-binding', 'worktree-observation', 'resource']
      .map(kind => [{ kind }, /request[.]query[.]kind must be one of/u]),
    [{ kind: 'task-reference', recordId: 'legacy', target: { workflowId: 'flow', localTicketId: 'decision' } }, /cannot be combined/u],
    [{ kind: 'workflow', workflowId: 'legacy', target: { workflowId: 'flow' } }, /cannot be combined/u],
    [{ kind: 'task-reference', target: { workflowId: 'flow', decisionId: 'ticket' } }, /matching kind-specific field/u],
    [{ kind: 'workflow', target: { workflowId: 'flow', axisKey: 'axis' } }, /matching kind-specific field/u],
    [{ kind: 'task-reference', target: { workflowId: 'flow' } }, /request[.]query[.]target[.]localTicketId/u],
    [{ kind: 'window-execution', target: { workflowId: 'flow' } }, /target is supported for/u],
  ]) {
    assert.notEqual(validate(query).length, 0, JSON.stringify(query))
    const result = await f.execute('workflows_record', { request: { action: 'read', query } })
    assert.equal(result.isError, true)
    assert.match(result.error.message, repair)
  }
})

test('Team requests use a positive task revision without any lease generation', async () => {
  const { parseTeamRequest } = await import('../src/model-tool-contract.ts')
  const link = { action: 'link', workflowId: 'flow', localTicketId: 'task', taskId: 'id', taskRevision: 1 }
  assert.deepEqual(parseTeamRequest(link), link)
  assert.throws(() => parseTeamRequest({ ...link, generation: 1 }), { code: 'invalid-input' })
  assert.throws(() => parseTeamRequest({ ...link, taskRevision: 0 }), { code: 'invalid-input' })
})
