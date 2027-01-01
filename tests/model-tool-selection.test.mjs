import assert from 'node:assert/strict'
import { test } from 'node:test'
import { actualAgent, loadSDK, mountedFixture, operator, policy, sdk, signal, teamFixture } from './fixtures/runtime-host.mjs'
import { executeRegistryTool } from './fixtures/nested-tool.mjs'

const recommendation = 'workflows_recommendation'
const selected = tools => ({ ...policy(), workspaceOverrides: { W: { tools } } })

test('help cannot create its own session association before admission', async t => {
  const f = await mountedFixture(t)
  // Publish tools, but do not simulate the first admitted step or seed an association.
  await f.runtime.savePolicy(operator, policy(), 0, signal())
  const before = f.snapshotUnits()
  assert.ok(f.ctx.tools.get(recommendation, f.root))
  const result = await f.execute(recommendation, { request: { action: 'help' } })
  assert.equal(result.isError, true)
  assert.doesNotMatch(JSON.stringify(result.content), /new question|challenge/u)
  assert.deepEqual(f.snapshotUnits(), before)
})

test('a captured owner tool cannot disclose credentials or help to a worker or after a policy withdrawal', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const step = sdk.ToolStep.capture(f.ctx.tools, f.root)
  assert.ok(f.ctx.tools.get(recommendation, f.root))
  assert.equal(f.ctx.tools.get(recommendation, f.child), undefined)
  const stale = async agent => {
    const before = f.snapshotUnits()
    for (const action of ['prepare', 'help']) {
      const response = await executeRegistryTool(f.ctx, { name: recommendation, toolStep: step, arguments: { request: { action } },
        callId: 'stale-' + agent.id + action, agent, signal: signal() }, loadSDK)
      assert.equal(response.isError, true)
      assert.doesNotMatch(JSON.stringify(response.content), /new question|challenge/u)
    }
    assert.deepEqual(f.snapshotUnits(), before)
  }
  await stale(f.child)
  const withdrawals = [
    selected({ record: 'decisions' }), selected({ record: false }), selected({ window: false }),
    { ...policy(), workspaceOverrides: { W: { workspace: { decisionOnly: true } } } },
    policy(undefined, { pendingDecisions: { enabled: false } }), policy({ enabled: false }),
  ]
  for (const [i, intent] of withdrawals.entries()) {
    await f.runtime.savePolicy(operator, intent, i + 1, signal())
    assert.equal(f.ctx.tools.get(recommendation, f.root), undefined)
    await stale(f.root)
  }
})

test('persistent-use overrides stay user-only and reject stale and legacy replacements', async t => {
  const f = await mountedFixture(t)
  const old = policy()
  await f.saveEnabledFixturePolicy(old)
  const name = 'workflows_controls'
  const intent = { ...old, policyVersion: 2, workspaceOverrides: { W: { skills: { persistentUse: false } } } }
  const request = { action: 'save', intent, expectedRevision: 1 }
  assert.equal((await f.execute(name, { request })).isError, true)
  assert.deepEqual(await f.runtime.readPolicy(operator, signal()), { ...old, revision: 1 })
  const { TypertGatewayService } = await loadSDK('@deepseek-ai/dsh-api-gateway')
  const gateway = new TypertGatewayService(f.ctx, {})
  const invoke = (method, args) => gateway.invoke({ namespace: 'workflowsControls', method, args, peer: f.peer, signal: signal() })
  await assert.rejects(invoke('grantPolicy', { sessionId: 'root', enabled: true, expectedRevision: 0 }))
  const saved = await invoke('savePolicy', { intent, expectedRevision: 1 })
  assert.equal(saved.revision, 2)
  assert.deepEqual((await f.runtime.readPolicy(operator, signal())).workspaceOverrides.W, intent.workspaceOverrides.W)
  await assert.rejects(invoke('savePolicy', { intent, expectedRevision: 1 }), { code: 'revision-conflict' })
  const legacy = { action: 'save', intent: old, expectedRevision: 2 }
  assert.equal((await f.execute(name, { request: legacy })).isError, true)
  await assert.rejects(invoke('savePolicy', { intent: old, expectedRevision: 2 }), { code: 'invalid-input' })
  assert.equal((await f.mounted.ports.readSessionPolicy('root', signal())).persistentUse.allowed, false)
  const restored = await invoke('savePolicy', { intent: { ...old, policyVersion: 2 }, expectedRevision: 2 })
  assert.equal(restored.revision, 3)
  assert.equal((await f.mounted.ports.readSessionPolicy('root', signal())).persistentUse.allowed, true)
})

test('native Team mode excludes recommendation and the retired board even for its lead', async t => {
  let board, helper
  const f = await mountedFixture(t, { configureBeforeMount(host) {
    helper = actualAgent('helper', { parent: 'child', managed: true })
    host.agents.set(helper.id, helper)
    board = teamFixture(host, { enabled: false })
  } })
  const owned = agent => sdk.ToolStep.capture(f.ctx.tools, agent).declarations.map(row => row.name).filter(name => name.startsWith('workflows_'))
  await f.saveEnabledFixturePolicy(selected({ team: true }))
  assert.deepEqual(owned(f.root), ['workflows_mapping', recommendation])
  board.setMode(true)
  for (const agent of [f.root, f.child, helper]) assert.deepEqual(owned(agent), [])
  assert.equal((await f.execute(recommendation, { request: { action: 'prepare' } })).isError, true)
  assert.equal((await f.execute('workflows_mapping', { request: { action: 'mapped' } })).isError, true)
  const agent = f.child
  const prompt = await f.ctx.systemPrompt.assemble({ scope: agent, agent, toolStep: sdk.ToolStep.capture(f.ctx.tools, agent), signal: signal(), modelSelection: { provider: 'test', model: 'test' } })
  assert.ok(!prompt.contexts.some(section => section.name === 'workflows-team-role' && section.text))
  assert.doesNotMatch(JSON.stringify(prompt), /workflows_team|Team direct member/)
  assert.equal(board.reads, 0, 'mode checks never consult the task board')
  board.setMode(false)
  await f.ctx.waterfall('agent/pre-step', { agent: f.root, messages: [], turn: 1, step: 1, signal: signal() },
    async () => ({ kind: 'enter', messages: [] }))
  assert.deepEqual(owned(f.root), ['workflows_mapping', recommendation])
})
