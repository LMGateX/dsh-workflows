import assert from 'node:assert/strict'
import { test } from 'node:test'
import { caller, mountedFixture, operator, policy, signal, sdk, loadSDK, deferred } from './fixtures/runtime-host.mjs'
import { mappingFixture } from './fixtures/mapping.mjs'
import { executeModelTool, executeRegistryTool } from './fixtures/nested-tool.mjs'

const recommendation = 'workflows_recommendation'

const value = result => {
  assert.notEqual(result.isError, true, result.error?.message)
  const text = result.content.find(row => row.type === 'text').text
  const parsed = JSON.parse(text)
  assert.deepEqual(result.value, parsed, 'the actual typed value and rendered compact JSON must be the same DTO')
  assert.equal(text, JSON.stringify(result.value))
  assert.ok(Buffer.byteLength(text) <= (parsed.kind === 'receipt' ? 8192 : 65536))
  return parsed
}

test('an owner maps a decision file with aliases; workers and mismatched revisions cannot change it', async t => {
  const f = await mappingFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  await f.openMapping()
  const mapping = { workflowId: 'survey', source: 'plan/questions.yaml', rows: 'issues', revision: 'edition', fields: { id: 'code' } }
  const text = JSON.stringify({ edition: 8, issues: [{ code: 'D', question: 'Private question', addressee: 'user',
    questionRevision: 1, events: [{ kind: 'proposed', ref: 'p1' }] }] })
  f.mounted.ports.readDeliverySource = async () => ({ root: '/fixture', text })
  const call = (request, agent = f.root) => f.execute('workflows_mapping', { request: { kind: 'decisions', ...request } }, agent)
  const bind = { action: 'map', operationId: 'bind-file', expectedRevision: 0, mapping }
  assert.equal((await call(bind, f.child)).isError, true)
  assert.equal((await call({ ...bind, sessionId: 'other' })).isError, true)
  assert.equal(value(await call(bind)).configuration, 1)
  assert.equal((await call({ ...bind, mapping: { ...mapping, rows: 'questions' } })).isError, true)
  const page = value(await call({ action: 'mapped' }))
  assert.equal(page.configuration, 1)
  assert.equal(page.sources[0].revision, 8)
  assert.equal(page.sources[0].mapping.fields.id, 'code')
  assert.doesNotMatch(JSON.stringify(page), /Private question|recommendations|policyEpochId/)
  assert.equal(value(await f.execute('workflows_mapping', { request: { action: 'mapped' } })).configuration, 0)
})

test('preparing a recommendation does not expose the recommendation setting, while the operator still reads it', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const initial = await f.runtime.readOwnerDecisionPolicy(operator, 'root', signal())
  await f.runtime.saveOwnerDecisionPolicy(operator, 'root', { operationId: 'persistent', expectedRevision: 0, expectedScope: initial.instance, action: 'enable', durationMs: null }, signal())
  const current = value(await f.execute(recommendation, { request: { action: 'prepare' } }))
  assert.doesNotMatch(JSON.stringify(current), /ownerDecisionPolicy|expiresAt|authorizedBy/)
  const operatorRead = await f.runtime.readOwnerDecisionPolicy(operator, 'root', signal())
  assert.equal(operatorRead.effective.status, 'active')
  assert.equal(operatorRead.saved.epoch.expiresAt, null)
  assert.equal(operatorRead.saved.epoch.authorizedBy.principalId, operator.principalId)
})

test('the independent inbox, mapping and recommendation bound direct and genuinely nested typed values', async t => {
  const { setup } = await import('./fixtures/delivery-mounted.mjs')
  const f = await setup(t, undefined, undefined, mappingFixture)
  const gateway = f.ctx.get('typertGateway')
  await gateway.invoke({ namespace: 'workflowsControls', method: 'saveInboxSettings', peer: f.peer,
    args: { input: { workspaceId: 'W', enabled: true, expectedRevision: 0 } }, signal: signal() })
  await f.openMapping()
  const requests = [['workflows_inbox', { action: 'list' }], ['workflows_mapping', { action: 'mapped', kind: 'decisions' }], [recommendation, { action: 'prepare' }]]
  const { PtcToolRegistry } = await loadSDK('@deepseek-ai/dsh-tool-registry-ptc')
  const registry = new PtcToolRegistry(f.ctx, { name: 'run_code', runtime: { language: 'typescript', programFormat: 'function-body' } })
  for (const [name] of requests) registry.register(f.ctx.tools.get(name, f.root))
  const sdkText = registry.renderSdk(sdk.ToolStep.capture(registry, f.root))
  for (const [name] of requests) assert.ok(sdkText.includes('tools.' + name + ':'))
  assert.doesNotMatch(sdkText, /workflows_(record|controls|history|assign|audit|delegate|team|responsibility)|locator/)
  const direct = new Map()
  for (const [name, request] of requests) direct.set(name, value(await f.execute(name, { request })))
  assert.deepEqual(direct.get('workflows_inbox').items, [])
  assert.deepEqual(direct.get(recommendation).recommendations, [])
  const observed = new Map()
  let parent, rootCall
  f.ctx.on('tools/post-execute', async (exec, result, next) => {
    if (direct.has(exec.name) && exec.parent !== undefined) observed.set(exec.name, { parent: exec.parent, rootCallId: exec.rootCallId })
    return next()
  })
  f.ctx.tools.register(sdk.defineTool({ name: 'bounded_public_outer', description: 'Mechanical nested pipeline probe', parameters: {},
    output: { schema: { type: 'json' }, render: () => [] }, async execute(_, exec) {
      parent = { token: exec.token, host: exec.host }; rootCall = exec.rootCallId
      const results = []
      for (const [name, request] of requests) {
        const result = await executeRegistryTool(f.ctx, { name, arguments: { request }, callId: 'nested-' + name,
          rootCallId: exec.rootCallId, parent, agent: exec.agent, signal: exec.signal, toolStep: exec.toolStep }, loadSDK)
        results.push({ name, value: value(result) })
      }
      for (const [name, request] of [['workflows_mapping', { action: 'adopt', kind: 'decisions' }],
        ['workflows_history', { action: 'content', locator: 'stale' }], [recommendation, { action: 'prepare', kind: 'delivery' }]]) {
        const rejected = await executeRegistryTool(f.ctx, { name, arguments: { request }, callId: 'retired-' + name,
          rootCallId: exec.rootCallId, parent, agent: exec.agent, signal: exec.signal, toolStep: exec.toolStep }, loadSDK)
        assert.equal(rejected.isError, true, name)
        assert.doesNotMatch(JSON.stringify(rejected.content), /challenge|locator/)
      }
      return results
    },
  }))
  const outer = await f.execute('bounded_public_outer')
  assert.equal(outer.isError, false, outer.error?.message)
  assert.equal(outer.value.length, requests.length)
  for (const [name] of requests) {
    const child = observed.get(name)
    assert.equal(child?.parent.token, parent.token, name + ' must preserve the real outer execution token')
    assert.equal(child.parent.host, parent.host, name + ' must carry the outer target')
    assert.equal(child.rootCallId, rootCall)
  }
  for (const { name, value: dto } of outer.value) assert.deepEqual(dto, direct.get(name))
  await f.runtime.savePolicy(operator, policy(undefined, { pendingDecisions: { enabled: false } }), 1, signal())
  assert.equal(f.ctx.tools.get(recommendation, f.root), undefined)
  await f.openMapping()
  assert.equal((await f.execute('workflows_mapping', { request: { action: 'mapped', kind: 'decisions' } })).isError, true)
  assert.deepEqual(value(await f.execute('workflows_mapping', { request: { action: 'mapped', kind: 'delivery' } })).sources, [])
  assert.deepEqual(value(await f.execute('workflows_inbox', { request: { action: 'list' } })).items, [])
})

test('bounded rejection and cancellation do not expose a document or keep the permission queue blocked', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const bad = await f.execute(recommendation, { request: { action: 'x'.repeat(200000) } })
  assert.equal(bad.isError, true)
  assert.ok(Buffer.byteLength(JSON.stringify({ error: bad.error, content: bad.content })) <= 8192)
  const document = { revision: 1, decisions: [] }
  const source = { root: '/fixture', text: JSON.stringify(document) }
  f.mounted.ports.readDeliverySource = async () => source
  await f.documentMapping({ action: 'map', kind: 'decisions', operationId: 'bind', expectedRevision: 0,
    mapping: { workflowId: 'flow', source: 'private.yaml' } })
  const entered = deferred(), release = deferred()
  f.mounted.ports.readDeliverySource = async () => { entered.resolve(); await release.promise; return source }
  const controller = new AbortController()
  const pending = executeModelTool(f.ctx, { name: recommendation, arguments: { request: { action: 'prepare' } },
    callId: 'cancel-prepare', agent: f.root, signal: controller.signal }, loadSDK).catch(error => error)
  try {
    await Promise.race([entered.promise, pending.then(() => assert.fail('document was not read'))])
    controller.abort(new Error('cancel preparation'))
  } finally { release.resolve() }
  const result = await pending
  assert.ok(result instanceof Error || result.isError)
  const text = result instanceof Error ? result.message : JSON.stringify(result.content)
  assert.match(text, /cancel preparation/)
  assert.doesNotMatch(text, /private.yaml|challenge/)
  await f.runtime.readModelIdentity(caller('root'), 'root', signal())
})
