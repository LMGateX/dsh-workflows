import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadSDK, mountedFixture, policy, sdk } from './fixtures/runtime-host.mjs'

const record = 'workflows_record'
for (const [kind, repair] of [
  ['policy.detail', /response field.*locator.*action:"detail"/u],
  ['window-summary', /action:"read".*overview.*window-execution for execution details/u],
]) {
  test(`mounted record explains how to repair an invalid ${kind} query`, async t => {
    const f = await mountedFixture(t)
    await f.saveEnabledFixturePolicy(policy())
    const result = await f.execute(record, { request: { action: 'read', query: { kind } } })
    assert.equal(result.isError, true)
    assert.match(result.error.message, /request.query.kind/u)
    assert.match(result.error.message, repair)
    assert.ok(result.content.some(block => block.type === 'text' && repair.test(block.text)), 'repair reaches model-facing rendered output')
  })
}

test('admitted record action and query shapes are discoverable through the public PTC SDK', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const toolStep = sdk.ToolStep.capture(f.ctx.tools, f.root)
  const { tools } = await f.ctx.systemPrompt.assemble({ scope: f.root, toolStep })
  const schema = tools.find(tool => tool.name === record)
  assert.ok(schema, 'the actual admitted model schema is visible')
  const variants = schema.parameters.properties.request.oneOf
  assert.ok(variants, 'request must not be opaque JSON')
  const actions = Object.fromEntries(variants.map(variant => [variant.properties.action.const, variant]))
  assert.deepEqual(Object.keys(actions).sort(), ['apply', 'detail', 'help', 'read'])
  assert.deepEqual(actions.help.required, ['action'])
  assert.equal(actions.help.additionalProperties, false)
  const query = actions.read.properties.query.oneOf.find(variant => !Object.hasOwn(variant.properties, 'target'))
  assert.ok(query, 'the schema retains the legacy/unfiltered selector branch')
  assert.deepEqual(query.required, ['kind'])
  assert.deepEqual(query.properties.kind.enum, ['workflow', 'task-reference', 'window-execution',
    'native-execution', 'native-stop', 'capability', 'health'])
  assert.deepEqual(actions.apply.properties.command.oneOf.map(row => row.properties.action.const).sort(),
    ['put-task-reference', 'put-workflow'])
  assert.ok(query.properties.kind.enum.includes('window-execution'))
  assert.ok(!query.properties.kind.enum.includes('window-summary'))
  assert.ok(!query.properties.kind.enum.includes('policy.detail'))
  assert.ok(actions.detail.required.includes('locator'))
  assert.ok(actions.apply.required.includes('command'))
  await t.test('SDK declaration exposes these same fields', { skip: !process.env.DSH_CONTROLS_HOST_ROOT && 'requires the exact Host SDK external dependency' }, async () => {
    const { renderToolsSdk } = await loadSDK('@deepseek-ai/dsh-tool-registry-ptc')
    // Inspect only the input signature, not the tool description, field docs or result type.
    const declaration = renderToolsSdk([schema]).match(/^tools\.workflows_record: \(args: (\{[\s\S]*?)\) => Promise</mu)?.[1]
      ?.replace(/\/\*\*[\s\S]*?\*\//gu, '')
    assert.ok(declaration)
    assert.match(declaration, /action:\s*"help"/u)
    assert.match(declaration, /action:\s*"read"/u)
    assert.match(declaration, /kind:\s*"workflow".*"task-reference".*"window-execution"/u)
    assert.match(declaration, /locator:\s*string/u)
    assert.match(declaration, /action:\s*"put-task-reference"/u)
    assert.doesNotMatch(declaration, /"(?:put-decision|put-ticket|window-ticket|worktree-binding|set-task-progress|pending-release)"/u)
    const { stripSilentPtcSdk } = await import('../src/silent-ptc-sdk.ts')
    const native = { name: 'native_fixture', description: 'Non-plugin tool', parameters: { type: 'object' }, output: { type: 'string' } }
    const switchedOff = stripSilentPtcSdk(renderToolsSdk([schema, native]))
    assert.deepEqual(switchedOff, { status: 'stripped', text: renderToolsSdk([native]) },
      'withdrawal removes the entire structured declaration without altering the unrelated binding')
  })
})

test('mounted record names expected fields without echoing rejected argument keys or values', async t => {
  let applyCalls = 0
  const f = await mountedFixture(t, { runtimeCreated(runtime) {
    const apply = runtime.applyInstrument.bind(runtime)
    runtime.applyInstrument = (...args) => { applyCalls += 1; return apply(...args) }
  } })
  await f.saveEnabledFixturePolicy(policy())
  const privateText = 'fixture-private-opaque-input'
  for (const request of [
    { action: privateText },
    { action: 'help', [privateText]: true },
    { action: 'read', query: { kind: privateText } },
    { action: 'detail', locator: privateText, [privateText]: true },
    { action: 'apply', command: { action: 'put-workflow', operationId: 'op', workflowId: 'wf', expectedRevision: 0, value: { [privateText]: privateText } } },
  ]) {
    const result = await f.execute(record, { request })
    assert.equal(result.isError, true)
    assert.match(result.error.message, /request\.(action|query\.kind|command\.value)|request must/u)
    assert.ok(!JSON.stringify({ error: result.error, content: result.content }).includes(privateText), 'input is not diagnostic text')
  }
  assert.equal(applyCalls, 0, 'an SDK-rejected command is diagnosed but never dispatched')
})

test('mounted structured schema preserves null defaults, opaque locators, and returned pagination', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const invoke = async request => {
    const result = await f.execute(record, { request })
    assert.notEqual(result.isError, true, JSON.stringify(result.error ?? null))
    return result.value
  }
  const overview = await invoke({ action: 'read' })
  assert.ok(overview.windows.S, 'omit query for live S')
  assert.equal(overview.windows.T, undefined)
  const locator = overview.policy.detail.locator
  const detail = await invoke({ action: 'detail', locator, offset: null })
  assert.equal(detail.offset, 0)
  assert.equal(JSON.parse(detail.data).workspaceEnabled, true)
  for (const [index, workflowId] of ['w1', 'w2'].entries()) {
    await invoke({ action: 'apply', command: { action: 'put-workflow', operationId: 'op-' + index, expectedRevision: index, workflowId, references: null, value: { title: workflowId, axes: [] } } })
  }
  const page = await invoke({ action: 'read', query: { kind: 'workflow', limit: null } })
  assert.equal(page.total, 2)
  const first = await invoke({ action: 'read', query: { kind: 'workflow', limit: 1 } })
  assert.equal(first.next.tool, record)
  const second = await invoke(first.next.request)
  assert.equal(second.next, null)
  assert.deepEqual([first.rows[0].recordId, second.rows[0].recordId].sort(), ['w1', 'w2'])
})
