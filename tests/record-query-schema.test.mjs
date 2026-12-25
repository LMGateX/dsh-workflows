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
  assert.equal(schema.description.split('B07/D20').length, 2)
  const reference = { source: { kind: 'unverified' }, locator: 'plan' }
  const validateReference = value => sdk.validateJsonSchemaValue(schema.parameters, { request: { action: 'apply', command: {
    action: 'put-task-reference', workflowId: 'flow', localTicketId: 'B07/D20', expectedRevision: 1, operationId: 'ref', value,
  } } })
  assert.deepEqual(validateReference(reference), [])
  for (const key of ['nodeId', 'batch', 'requirements', 'after', 'owner', 'statuses'])
    assert.notEqual(validateReference({ ...reference, [key]: 'extra' }).length, 0, key)
  if (process.env.DSH_CONTROLS_HOST_ROOT) {
    const { renderToolsSdk } = await loadSDK('@deepseek-ai/dsh-tool-registry-ptc')
    assert.equal(renderToolsSdk([schema]).split('B07/D20').length, 2)
    t.diagnostic('Record PTC SDK bytes: ' + Buffer.byteLength(renderToolsSdk([schema])))
    t.diagnostic('Record parameter JSON bytes: ' + Buffer.byteLength(JSON.stringify(schema.parameters)))
  }
  const validate = query => sdk.validateJsonSchemaValue(schema.parameters, { request: { action: 'read', query } })
  for (const query of [
    { kind: 'workflow' },
    { kind: 'resource', workflowId: 'flow', recordId: 'legacy-reference', limit: null },
    { kind: 'ticket', workflowId: 'flow', recordId: '["flow","ticket"]', cursor: 'opaque' },
    { kind: 'workflow', target: { workflowId: 'flow' } },
    ...['ticket', 'task-reference', 'window-ticket', 'pending-release'].map(kind => ({ kind, target: { workflowId: 'flow', localTicketId: 'ticket' } })),
    { kind: 'decision', limit: null, target: { workflowId: 'flow', decisionId: 'decision' } },
    { kind: 'status-count', limit: 20, cursor: 'opaque', target: { workflowId: 'flow', axisKey: 'axis' } },
  ]) assert.deepEqual(validate(query), [], JSON.stringify(query))

  for (const [query, repair] of [
    [{ kind: 'decision', recordId: 'legacy', target: { workflowId: 'flow', decisionId: 'decision' } }, /cannot be combined/u],
    [{ kind: 'workflow', workflowId: 'legacy', target: { workflowId: 'flow' } }, /cannot be combined/u],
    [{ kind: 'decision', target: { workflowId: 'flow', localTicketId: 'ticket' } }, /matching kind-specific field/u],
    [{ kind: 'workflow', target: { workflowId: 'flow', axisKey: 'axis' } }, /matching kind-specific field/u],
    [{ kind: 'ticket', target: { workflowId: 'flow' } }, /request[.]query[.]target[.]localTicketId/u],
    [{ kind: 'window-execution', target: { workflowId: 'flow' } }, /target is supported for/u],
  ]) {
    assert.notEqual(validate(query).length, 0, JSON.stringify(query))
    const result = await f.execute('workflows_record', { request: { action: 'read', query } })
    assert.equal(result.isError, true)
    assert.match(result.error.message, repair)
  }
})

test('the admitted schema advertises a narrow progress marker, not a second ticket', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const toolStep = sdk.ToolStep.capture(f.ctx.tools, f.root)
  const assembled = await f.ctx.systemPrompt.assemble({ scope: f.root, toolStep })
  const tool = assembled.tools.find(tool => tool.name === 'workflows_record')
  assert.ok(tool)
  const validate = value => sdk.validateJsonSchemaValue(tool.parameters, { request: { action: 'apply', command: {
    action: 'set-task-progress', workflowId: 'flow', localTicketId: 'task-1', expectedRevision: 2, operationId: 'marker-1', value,
  } } })
  const blocker = { reason: 'Fixture unavailable', owner: 'Maintainer', resumeWhen: 'Open the test source' }
  for (const status of ['not-started', 'in-progress', 'delivered']) assert.deepEqual(validate({ status }), [])
  assert.deepEqual(validate({ status: 'blocked', blocker }), [])
  for (const value of [{ status: 'blocked' }, { status: 'paused' }, { status: 'delivered', blocker },
    { status: 'in-progress', title: 'Duplicate task' }, { status: 'in-progress', author: {} }])
    assert.notEqual(validate(value).length, 0, JSON.stringify(value))
})
