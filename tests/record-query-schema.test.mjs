import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mountedFixture, policy, sdk } from './fixtures/runtime-host.mjs'

test('mounted recommendation accepts only the exact credential, continuation and adoption forms', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const toolStep = sdk.ToolStep.capture(f.ctx.tools, f.root)
  const assembled = await f.ctx.systemPrompt.assemble({ scope: f.root, toolStep })
  const schema = assembled.tools.find(tool => tool.name === 'workflows_recommendation')
  assert.ok(schema, 'the ordinary owner receives the scoped recommendation tool')
  const validate = request => sdk.validateJsonSchemaValue(schema.parameters, { request })
  const adopt = { action: 'adopt', workflowId: 'flow', decisionId: 'q', questionRevision: 1, documentRevision: 2,
    optionKey: 'A', policyEpochId: 'epoch', policyRevision: 1, challenge: 'a'.repeat(32), operationId: 'op' }
  for (const request of [{ action: 'prepare' }, { action: 'prepare', offset: 4, version: 'v' }, { action: 'help' }, adopt])
    assert.deepEqual(validate(request), [], JSON.stringify(request))
  for (const field of Object.keys(adopt)) {
    const incomplete = { ...adopt }
    delete incomplete[field]
    assert.notEqual(validate(incomplete).length, 0, field)
  }
  for (const request of [
    { action: 'prepare', offset: 4 }, { action: 'prepare', version: 'v' }, { action: 'help', workflowId: 'flow' },
    { action: 'prepare', kind: 'decisions' }, { ...adopt, kind: 'decisions' }, { ...adopt, documentRevision: '2' },
    { ...adopt, challenge: null }, { action: 'mapped' }, { action: 'map' }, { action: 'unmap' }, { action: 'apply' },
  ]) assert.notEqual(validate(request).length, 0, JSON.stringify(request))
})
