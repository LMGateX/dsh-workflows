import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadSDK, mountedFixture, policy, sdk } from './fixtures/runtime-host.mjs'

const recommendation = 'workflows_recommendation'
const retired = ['record', 'assign', 'delegate', 'responsibility', 'team', 'audit', 'controls', 'history', 'mapping']

test('standard and PTC declarations advertise only scoped recommendation operations; replay withdrawal preserves native tools', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const toolStep = sdk.ToolStep.capture(f.ctx.tools, f.root)
  const { tools } = await f.ctx.systemPrompt.assemble({ scope: f.root, toolStep })
  const schema = tools.find(tool => tool.name === recommendation)
  const variants = schema.parameters.properties.request.oneOf
  assert.deepEqual(variants.map(v => v.properties.action.const).sort(), ['adopt', 'help', 'prepare', 'prepare'])
  assert.ok(variants.every(v => v.additionalProperties === false))
  assert.doesNotMatch(JSON.stringify(schema), /workflows_(record|mapping|controls|history)|locator|action:"(?:map|mapped|unmap)"/)
  const { PtcToolRegistry, renderToolsSdk } = await loadSDK('@deepseek-ai/dsh-tool-registry-ptc')
  const registry = new PtcToolRegistry(f.ctx, { name: 'run_code', runtime: { language: 'typescript', programFormat: 'function-body' } })
  registry.register(f.ctx.tools.get(recommendation, f.root))
  const sdkText = registry.renderSdk(sdk.ToolStep.capture(registry, f.root))
  const declaration = sdkText.match(/^tools\.workflows_recommendation: \(args: (\{[\s\S]*?)\) => Promise</mu)?.[1]
  assert.ok(declaration, sdkText)
  for (const action of ['prepare', 'help', 'adopt']) assert.ok(declaration.includes('action: "' + action + '"'))
  for (const field of ['operationId', 'policyEpochId', 'policyRevision', 'challenge', 'decisionId', 'questionRevision', 'documentRevision', 'optionKey'])
    assert.ok(declaration.includes(field + ':'), field)
  assert.doesNotMatch(declaration, /locator|mapping|kind:|unmap|content/)
  const { stripSilentPtcSdk } = await import('../src/silent-ptc-sdk.ts')
  const native = { name: 'native_fixture', description: 'Non-plugin tool', parameters: { type: 'object' }, output: { type: 'string' } }
  const legacy = retired.map(suffix => ({ ...native, name: 'workflows_' + suffix, description: 'Historical contract with a locator' }))
  for (const format of [undefined, 'function-body']) {
    const historical = renderToolsSdk([schema, ...legacy, native], format)
    assert.deepEqual(stripSilentPtcSdk(historical), { status: 'stripped', text: renderToolsSdk([native], format) })
  }
  t.diagnostic(`Recommendation first step: native ${Buffer.byteLength(JSON.stringify(schema))} bytes; PTC ${Buffer.byteLength(sdkText)} bytes`)
})

test('mounted recommendation directs invalid requests to help without echoing rejected argument keys or values', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const before = f.snapshotUnits()
  const privateText = 'fixture-private-opaque-input'
  for (const request of [
    { action: privateText },
    { action: 'help', [privateText]: true },
    { action: 'prepare', [privateText]: privateText },
    { action: 'detail', locator: privateText, [privateText]: true },
    { action: 'apply', command: { action: 'put-workflow', operationId: 'op', workflowId: 'wf', expectedRevision: 0, value: { [privateText]: privateText } } },
  ]) {
    const result = await f.execute(recommendation, { request })
    assert.equal(result.isError, true)
    assert.match(result.error.message, /published request schema.*request.action=help/u)
    assert.ok(!JSON.stringify({ error: result.error, content: result.content }).includes(privateText), 'input is not diagnostic text')
  }
  assert.deepEqual(f.snapshotUnits(), before, 'rejected arguments never change storage')
})
