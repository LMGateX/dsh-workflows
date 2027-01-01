import { test } from 'node:test'
import assert from 'node:assert/strict'
import { caller, core, mountedFixture, operator, policy, signal, sdk, loadSDK } from './fixtures/runtime-host.mjs'
import { executeRegistryTool } from './fixtures/nested-tool.mjs'

const allOff = Object.fromEntries(core.TOOL_NAMES.map(key => [key, false]))
function selected(tools, defaults = allOff) {
  const base = policy()
  return { ...base, defaults: { ...base.defaults, tools: defaults }, workspaceOverrides: { W: { tools } } }
}
const shown = (f, agent = f.root) => f.ctx.tools.getAll(agent).map(row => row.name).filter(name => name.startsWith('workflows_')).sort()
const save = (f, intent, revision) => f.runtime.savePolicy(operator, intent, revision, signal())
const step = (f, n) => f.runtime.preStep(caller('root'), signal(), [], '1:' + n)

test('tool choices inherit by key and reject unknown names, values and combinations', () => {
  const intent = selected({ record: 'decisions', controls: true }, { record: false, history: false })
  const resolve = (value, workspace = 'W') => core.resolvePolicy({ ...value, revision: 1 }, workspace, true)
  const old = resolve(policy())
  assert.ok(core.TOOL_NAMES.every(name => old.tools[name] === true))
  assert.ok(Object.isFrozen(old.tools))
  const current = resolve(intent)
  assert.equal(current.tools.record, 'decisions')
  assert.equal(current.tools.controls, true)
  assert.equal(current.tools.history, false)
  assert.equal(current.tools.worktree, true)
  assert.equal(current.sources['tools.record'], 'workspace')
  assert.equal(current.sources['tools.history'], 'global')
  assert.equal(current.sources['tools.worktree'], 'safe-initial')
  assert.equal(resolve(intent, 'other').tools.record, false)
  assert.equal(resolve(selected({}, { record: 'decisions' })).tools.record, 'decisions')
  assert.deepEqual(core.parsePolicyIntent(selected({}, {})), core.parsePolicyIntent(policy()))
  for (const invalid of [{ missing: true }, { history: 'decisions' }, { record: 'none' }, { delegate: 0 }, { worktree: null }, []]) {
    assert.throws(() => resolve(selected(invalid)), { code: 'invalid-input' })
  }
})

test('retired or coupled choices alone never publish a tool; application, children and operator reads keep their own gates', async t => {
  const audit = new Map([['state', { schemaVersion: 1, revision: 0, defaults: { enabled: true }, workspaceOverrides: {} }]])
  const f = await mountedFixture(t, { seedUnits: new Map([['workflows_supervision_config', audit]]) })
  let rev = 0
  for (const key of core.TOOL_NAMES) {
    await save(f, selected({ [key]: true }), rev++)
    assert.deepEqual(shown(f), [], key)
    assert.deepEqual(shown(f, f.child), [], key)
    const messages = await step(f, rev)
    assert.doesNotMatch(JSON.stringify(messages), /workflows_|policyGrants|taskReferences/)
  }
  await save(f, selected({}), rev++)
  assert.deepEqual(shown(f), [])
  assert.deepEqual(await step(f, rev), [])
  const view = await f.runtime.readSession(operator, 'root', signal())
  assert.equal(view.policy.collaborationEnabled, true)
  assert.equal(view.policy.skillsEnabled, true)
  assert.ok(view.records)
  const quick = selected({})
  quick.workspaceOverrides.W.workspace = { decisionOnly: true }
  const restricted = await save(f, quick, rev++)
  assert.deepEqual(restricted.workspaceOverrides.W.workspace, { enabled: false })
  assert.deepEqual(shown(f), [])
  assert.deepEqual(shown(f, f.child), [])
  await save(f, selected({}), rev++)
  assert.deepEqual(shown(f), [])
})

test('only an ordinary owner with record and window gets mappings and recommendation preparation', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(selected({ record: true, window: true }))
  assert.deepEqual(shown(f), ['workflows_mapping', 'workflows_recommendation'])
  assert.deepEqual(shown(f, f.child), [])
  const toolStep = sdk.ToolStep.capture(f.ctx.tools, f.root)
  await save(f, selected({ record: 'decisions', window: true, worktree: true, resource: true }), 1)
  assert.deepEqual(shown(f), [])
  assert.deepEqual(shown(f, f.child), [])
  const before = f.snapshotUnits()
  const stale = await executeRegistryTool(f.ctx, { name: 'workflows_recommendation', toolStep, arguments: { request: { action: 'prepare' } }, callId: 'stale', agent: f.root, signal: signal() }, loadSDK)
  assert.equal(stale.isError, true)
  assert.deepEqual(f.snapshotUnits(), before)
  assert.deepEqual(await step(f, 2), [])
})

test('retired preferences cannot revive access or authorize stale requests', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const captured = sdk.ToolStep.capture(f.ctx.tools, f.root)
  await save(f, selected({ record: true }), 1)
  const stale = await executeRegistryTool(f.ctx, { name: 'workflows_controls', toolStep: captured, arguments: { request: { action: 'read' } }, callId: 'stale', agent: f.root, signal: signal() }, loadSDK)
  assert.equal(stale.isError, true)
  assert.doesNotMatch(JSON.stringify(await step(f, 1)), /workflows_record|workflows_history|workflows_worktree/)
  assert.equal(f.runtime.assign, undefined)
  await assert.rejects(f.runtime.historyAction(caller('root'), 'root', { action: 'query', query: {} }, signal()), { code: 'access-denied' })
  const request = { action: 'prepare' }
  assert.equal((await f.execute('workflows_record', { request: { action: 'read' } })).isError, true)
  await save(f, selected({ history: true }), 2)
  const before = f.snapshotUnits()
  const withdrawn = await executeRegistryTool(f.ctx, { name: 'workflows_recommendation', toolStep: captured, arguments: { request }, callId: 'stale-record', agent: f.root, signal: signal() }, loadSDK)
  assert.equal(withdrawn.isError, true)
  assert.deepEqual(f.snapshotUnits(), before)
  assert.equal((await f.runtime.readSession(operator, 'root', signal())).records.businessRevision, 0)
})

test('disabled window feature cannot be reopened by tool preferences', async t => {
  const f = await mountedFixture(t)
  const intent = selected({ record: true, window: true })
  intent.defaults.windows.enabled = false
  await save(f, intent, 0)
  assert.deepEqual(shown(f), [])
})
