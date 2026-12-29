import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bindTasks, seedLegacyHistory, caller, core, mountedFixture, operator, policy, signal, workflow, sdk, loadSDK } from './fixtures/runtime-host.mjs'
import { executeRegistryTool } from './fixtures/nested-tool.mjs'

const minimal = () => ({ ...policy(), workspaceOverrides: { W: { workspace: { decisionOnly: true } } } })
const tool = 'workflows_decision'
const shown = (f, agent = f.root) => f.ctx.tools.getAll(agent).map(row => row.name).filter(name => name.startsWith('workflows_'))
const step = async (f, n, agent = f.root) => {
  const reply = await f.ctx.waterfall('agent/pre-step', { agent, messages: [], turn: 1, step: n, signal: signal() }, async () => ({ kind: 'enter', messages: [] }))
  return reply.messages.map(m => m.content[0].text).join('\n')
}

test('legacy decision-only disables collaboration, not Skills or unrelated workspaces', () => {
  const effective = (intent, workspace = 'W') => core.resolvePolicy({ revision: 1, ...intent }, workspace, true)
  const original = { ...minimal(), revision: 1 }
  assert.deepEqual(core.parsePolicySnapshot(original), original, 'storage decoding preserves the original preference')
  const simple = effective(minimal())
  assert.equal(simple.decisionOnly, false)
  assert.equal(simple.workspaceEnabled, false)
  assert.equal(simple.collaborationEnabled, false)
  assert.equal(simple.skillsEnabled, true)
  assert.equal(simple.pendingDecisions.interactionMode, 'native-question')
  assert.equal(simple.display.inputSummary, false)
  assert.ok(Object.values(simple.features).every(feature => feature.status === 'disabled' && feature.reason === 'workspace-disabled'))
  assert.equal(effective(minimal(), 'other').collaborationEnabled, true)
  const legacy = { extensionEnabled: true, defaults: { workspace: { enabled: true, decisionOnly: true } },
    workspaceOverrides: { W: { workspace: { enabled: true } }, existing: { workspace: { decisionOnly: false } } } }
  for (const intent of [legacy, core.parsePolicyIntent(legacy)]) {
    assert.equal(effective(intent).collaborationEnabled, false)
    assert.equal(effective(intent, 'other').collaborationEnabled, false)
    assert.equal(effective(intent, 'existing').collaborationEnabled, true, 'preserve an existing explicit full-access exception')
  }
  assert.throws(() => effective({ ...minimal(), defaults: { workspace: { decisionOnly: 'yes' } } }))
})

test('legacy decision-only policy cannot open a session ledger or mapping tools', async t => {
  const f = await mountedFixture(t)
  await f.runtime.savePolicy(operator, minimal(), 0, signal())
  assert.deepEqual(shown(f), [])
  assert.deepEqual(shown(f, f.child), [])
  assert.equal(await step(f, 1, f.child), '')
  assert.equal(await step(f, 1), '')
  assert.equal(f.runtime.context, undefined)
  assert.equal(f.ctx.tools.get(tool), undefined)
})

async function seedHistory(f) {
  const seed = command => f.runtime.seedLegacyIdentity(operator, 'root', command, signal())
  await seed({ action: 'put-workflow', workflowId: 'w', operationId: 'w', expectedRevision: 0, value: { ...workflow, axes: [] } })
  await seed({ action: 'put-task-reference', workflowId: 'w', localTicketId: 'old', operationId: 't', expectedRevision: 1,
    value: { source: { kind: 'unverified' }, locator: 'must-not-leak' } })
  await seedLegacyHistory(f)
}

test('decision-only cuts off stale management operations and projections; switching back restores data', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  assert.ok(shown(f).includes('workflows_recommendation'))
  assert.ok(!shown(f).includes(tool))
  await seedHistory(f)
  await bindTasks(f, 'w', ['current'])
  const map = request => f.runtime.deliveryMap(operator, 'root', request, signal())
  const { configuration, sources } = await map({ action: 'mapped' })
  const detach = { action: 'unmap', batch: sources[0].batch, operationId: 'detach', expectedRevision: configuration }
  const previous = sdk.ToolStep.capture(f.ctx.tools, f.root)
  await f.runtime.savePolicy(operator, minimal(), 1, signal())
  assert.deepEqual(shown(f), [])
  assert.deepEqual(shown(f, f.child), [])
  assert.doesNotMatch(await step(f, 1), /must-not-leak|workflows_record|worktree|subagent/i)
  const disabled = { code: 'feature-disabled' }
  await assert.rejects(map(detach), disabled)
  await assert.rejects(f.runtime.historyAction(operator, 'root', { action: 'query', query: {} }, signal()), disabled)
  const stale = await executeRegistryTool(f.ctx, { name: 'workflows_recommendation', arguments: { request: { action: 'prepare' } }, callId: 'stale', agent: f.root, signal: signal(), toolStep: previous }, loadSDK)
  assert.equal(stale.isError, true)
  assert.doesNotMatch(JSON.stringify(stale), /must-not-leak/)
  await assert.rejects(f.runtime.readSession(operator, 'root', signal()), disabled)
  await f.runtime.savePolicy(operator, policy(), 2, signal())
  assert.ok(!shown(f).includes(tool))
  const history = request => f.runtime.historyAction(operator, 'root', request, signal())
  const page = await history({ action: 'query', query: { kind: 'task-reference' } })
  const { rows } = await history({ action: 'detail', historyIds: page.rows.map(row => row.historyId) })
  assert.equal(rows[0].snapshot.locator, 'must-not-leak')
  assert.equal((await map({ action: 'mapped' })).configuration, configuration)
  assert.equal((await map(detach)).appliedRevision, configuration + 1)
  await f.runtime.savePolicy(operator, { ...minimal(), extensionEnabled: false }, 3, signal())
  assert.deepEqual(shown(f), [])
  assert.equal(await step(f, 2), '')
})

test('stale controls and mapping calls cannot use a former grant', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const stale = sdk.ToolStep.capture(f.ctx.tools, f.root)
  await f.runtime.savePolicy(operator, minimal(), 1, signal())
  for (const name of ['workflows_controls', 'workflows_mapping', 'workflows_record']) {
    const request = { action: name === 'workflows_mapping' ? 'mapped' : 'read' }
    const result = await executeRegistryTool(f.ctx, { name, arguments: { request }, callId: 'stale-' + name, agent: f.root, signal: signal(), toolStep: stale }, loadSDK)
    assert.equal(result.isError, true)
  }
})

test('Remote reads retained identity history but exposes no identity or business write method', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const { TypertGatewayService } = await loadSDK('@deepseek-ai/dsh-api-gateway')
  const gateway = new TypertGatewayService(f.ctx, {})
  const invoke = (method, args) => gateway.invoke({ namespace: 'workflowsControls', method, args: { sessionId: 'root', ...args }, peer: f.peer, signal: signal() })
  await seedHistory(f)
  const history = (await invoke('readSession', {})).records
  assert.deepEqual(history.taskReferences, [])
  const page = await invoke('historyAction', { request: { action: 'query', query: { kind: 'task-reference' } } })
  const detail = await invoke('historyAction', { request: { action: 'detail', historyIds: [page.rows[0].historyId] } })
  assert.equal(detail.rows[0].snapshot.locator, 'must-not-leak')
  const base = { workflowId: 'w', expectedRevision: history.businessRevision, operationId: 'op' }
  const before = f.snapshotUnits()
  for (const method of ['applyTicketWindow', 'worktreeAction', 'resourceAction', 'grantPolicy', 'responsibility', 'readSupervisionConfig', 'saveSupervisionConfig']) {
    await assert.rejects(invoke(method, {}), { code: 'gateway/invocation-unavailable' })
  }
  for (const command of [
    { action: 'put-workflow', value: { title: 'Group', axes: [] } },
    { action: 'put-task-reference', localTicketId: 'new', value: { source: { kind: 'unverified' }, locator: 'new' } },
    { action: 'put-workflow', value: { title: 'x', axes: [{ axisKey: 'a', label: 'a', counting: 'exclusive', statuses: [{ statusKey: 's', label: 's' }] }] } },
    { action: 'put-decision', decisionId: 'q', value: { question: 'Proceed?', status: 'open', pending: true, addressee: { kind: 'user' } } },
  ]) await assert.rejects(invoke('applyInstrument', { command: { ...base, ...command } }), { code: 'gateway/invocation-unavailable' })
  assert.deepEqual(f.snapshotUnits(), before)
  assert.deepEqual((await invoke('readSession', {})).records, history)
})
