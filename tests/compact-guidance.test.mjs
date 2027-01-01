import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadSDK, mountedFixture, policy, sdk } from './fixtures/runtime-host.mjs'
import { mappingFixture } from './fixtures/mapping.mjs'

const retired = ['controls', 'record', 'assign', 'history', 'audit', 'delegate', 'responsibility', 'team', 'window', 'decision', 'resource', 'worktree']
// 5b436e62, seven mounted descriptions on DSH 0.4.0-rc.1 (formerly 26,556 bytes on 4dbff5d).
const baselineBytes = 21157
const supervisionConfig = { schemaVersion: 1, revision: 0, defaults: { enabled: true, dryRun: true }, workspaceOverrides: {} }

test('mounted and PTC declarations never advertise retired tools even with old supervision enabled', async t => {
  const f = await mountedFixture(t, { seedUnits: new Map([
    ['workflows_supervision_config', new Map([['state', supervisionConfig]])],
  ]) })
  await f.saveEnabledFixturePolicy(policy())
  for (const name of retired) assert.equal(f.ctx.tools.get('workflows_' + name), undefined)
  const toolStep = sdk.ToolStep.capture(f.ctx.tools, f.root)
  const { tools } = await f.ctx.systemPrompt.assemble({ scope: f.root, toolStep })
  const definitions = tools.filter(tool => tool.name.startsWith('workflows_'))
  const recommendation = definitions.find(tool => tool.name === 'workflows_recommendation')
  assert.ok(recommendation)
  assert.match(recommendation.description, /prepare.*help/)
  assert.doesNotMatch(recommendation.description, /canonical JSON|nextOffset|operationId: string/)
  assert.match(JSON.stringify(recommendation.parameters), /questionRevision/)
  const bytes = definitions.reduce((n, definition) => n + Buffer.byteLength(definition.description), 0)
  assert.ok(bytes <= Math.floor(baselineBytes * 0.7), JSON.stringify({ baselineBytes, bytes }))
  const obsolete = new RegExp('workflows_(' + retired.join('|') + ')\\b')
  assert.doesNotMatch(JSON.stringify(definitions), obsolete)
  if (process.env.DSH_CONTROLS_HOST_ROOT) {
    const { renderToolsSdk } = await loadSDK('@deepseek-ai/dsh-tool-registry-ptc')
    const { estimateToolsTokens, estimateSystemMessage } = await loadSDK('@deepseek-ai/dsh-token-meter/estimate')
    const text = renderToolsSdk(definitions)
    t.diagnostic(JSON.stringify({ nativeBytes: Buffer.byteLength(JSON.stringify(definitions)), ptcBytes: Buffer.byteLength(text),
      nativeEstimate: estimateToolsTokens({ tools: definitions }), ptcEstimate: estimateSystemMessage({ content: [{ type: 'text', text }] }) }))
    assert.doesNotMatch(text, obsolete)
  }
})

// Parse the actual mounted examples, not a second hand-maintained request copy.
function examples(description) {
  return description.split('Example request: ').slice(1).map(tail => {
    let depth = 0, quoted = false, escaped = false
    for (let i = 0; i < tail.length; i++) {
      const char = tail[i]
      if (escaped) { escaped = false; continue }
      if (quoted && char === '\\') { escaped = true; continue }
      if (char === '"') quoted = !quoted
      if (quoted) continue
      if (char === '{') depth++
      if (char === '}' && --depth === 0) return JSON.parse(tail.slice(0, i + 1))
    }
    assert.fail('unbalanced published JSON example')
  })
}
async function execute(f, suffix, request) {
  const result = await f.execute('workflows_' + suffix, { request })
  assert.notEqual(result.isError, true, result.error?.message)
  const rendered = result.content.filter(row => row.type === 'text').map(row => row.text).join('')
  assert.deepEqual(JSON.parse(rendered), result.value)
  assert.equal(result.value.schemaVersion, 2)
  assert.equal(result.value.representationVersion, 2)
  return result.value
}

test('the mapping tool teaches the owner to bind both sources and detach by the right key', async t => {
  const f = await mappingFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  await f.openMapping()
  const name = 'workflows_mapping'
  assert.match(f.ctx.tools.get(name, f.root).description, /help/)
  const before = f.snapshotUnits()
  const { contract } = await execute(f, 'mapping', { action: 'help' })
  assert.deepEqual(f.snapshotUnits(), before)
  for (const word of ['expectedRevision', 'configuration', 'section', 'occupancy', 'pause', 'fields', 'collection', 'branch', 'handoff', 'unmap', 'control'])
    assert.ok(contract.includes(word), word)
  const [check, delivery, decisions] = examples(contract)
  assert.deepEqual(check, { action: 'mapped', kind: 'delivery' })
  f.mounted.ports.readDeliverySource = async () => ({ root: '/fixture', text:
    '## delivery\n```yaml\nbatch: B07\nrevision: 1\nnodes: [{node: D01, events: [{kind: claimed}]}]\n```' })
  const current = await execute(f, 'mapping', check)
  assert.equal(current.configuration, delivery.expectedRevision)
  assert.equal((await execute(f, 'mapping', delivery)).appliedRevision, 1)
  assert.equal(decisions.mapping.collection.branch, 'main')
  assert.equal((await execute(f, 'mapping', { action: 'unmap', batch: 'B07', operationId: 'remove', expectedRevision: 1 })).appliedRevision, 2)
  assert.deepEqual((await execute(f, 'mapping', check)).sources, [])
})

test('recommendation help is read-only, discoverable and includes an executable example', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const name = 'workflows_recommendation'
  const { description } = f.ctx.tools.get(name, f.root)
  assert.match(description, /action.*help/)
  const before = f.snapshotUnits()
  const value = await execute(f, 'recommendation', { action: 'help' })
  assert.equal(value.kind, 'detail')
  assert.equal(value.tool, name)
  assert.equal(value.action, 'help')
  assert.ok(Buffer.byteLength(JSON.stringify(value)) <= 65536)
  assert.match(value.contract, /prepare.*offset.*version/)
  assert.match(value.contract, /adopt.*questionRevision.*documentRevision.*policyEpochId.*policyRevision.*challenge/)
  assert.doesNotMatch(value.contract, /workflows_|action:"(?:map|unmap|mapped|read|save|purge)"|locator/)
  const extra = await f.execute(name, { request: { action: 'help', tool: 'private-extra-tool' } })
  assert.equal(extra.isError, true)
  assert.doesNotMatch(JSON.stringify(extra.content), /private-extra-tool/)
  assert.deepEqual(f.snapshotUnits(), before)
  const [request] = examples(value.contract)
  assert.deepEqual(request, { action: 'prepare' })
  const prepared = await execute(f, 'recommendation', request)
  assert.deepEqual(prepared.recommendations, [])
  assert.equal(prepared.next, null)
})
