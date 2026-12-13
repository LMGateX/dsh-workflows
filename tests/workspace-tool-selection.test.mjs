import { test } from 'node:test'
import assert from 'node:assert/strict'
import { caller, core, mountedFixture, operator, policy, signal, workflow, sdk, loadSDK } from './fixtures/runtime-host.mjs'
import { executeRegistryTool } from './fixtures/nested-tool.mjs'

const allOff = Object.fromEntries(core.TOOL_NAMES.map(key => [key, false]))
function selected(tools, defaults = allOff) {
  const base = policy()
  return { ...base, defaults: { ...base.defaults, tools: defaults }, workspaceOverrides: { W: { tools } } }
}
const shown = (f, agent = f.root) => f.ctx.tools.getAll(agent).map(row => row.name).filter(name => name.startsWith('mattpocock_')).sort()
const save = (f, intent, revision) => f.runtime.savePolicy(operator, intent, revision, signal())
const step = (f, n) => f.runtime.preStep(caller('root'), signal(), [], '1:' + n)
const ask = { action: 'put-decision', operationId: 'new', expectedRevision: 0, workflowId: 'decisions', decisionId: 'colour',
  value: { question: 'Which colour?', status: 'open', pending: true, addressee: { kind: 'user' } } }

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

test('each tool is selectable alone; application, children and operator reads keep their own gates', async t => {
  const audit = new Map([['state', { schemaVersion: 1, revision: 0, defaults: { enabled: true }, workspaceOverrides: {} }]])
  const f = await mountedFixture(t, { delegate: true, seedUnits: new Map([['mattpocock_supervision_config', audit]]) })
  let rev = 0
  for (const key of core.TOOL_NAMES) {
    await save(f, selected({ [key]: true }), rev++)
    const expected = key === 'team' ? [] : ['mattpocock_' + key] // No native Team in this fixture.
    assert.deepEqual(shown(f), expected)
    assert.deepEqual(shown(f, f.child), expected)
    const messages = await step(f, rev)
    assert.equal(messages.length, key === 'record' ? 1 : 0, key)
    if (key !== 'record') assert.equal(f.runtime.context(caller('root')), '')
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
  await save(f, quick, rev++)
  assert.deepEqual(shown(f), ['mattpocock_decision'])
  assert.deepEqual(shown(f, f.child), [])
  await save(f, selected({}), rev++)
  assert.deepEqual(shown(f), [])
})

test('custom decisions coexist with worktree only; switching removes the old writer and does not lose answers', async t => {
  const f = await mountedFixture(t)
  await save(f, selected({ record: 'decisions', worktree: true }), 0)
  assert.deepEqual(shown(f), ['mattpocock_decision', 'mattpocock_worktree'])
  assert.deepEqual(shown(f, f.child), ['mattpocock_worktree'])
  const [initial] = await step(f, 1)
  assert.match(initial.content[0].text, /mattpocock_decision/)
  assert.doesNotMatch(initial.content[0].text, /mattpocock_record|worktree|windows|ticket/i)
  const toolStep = sdk.ToolStep.capture(f.ctx.tools, f.root)
  const saved = await f.execute('mattpocock_decision', { request: { action: 'apply', command: ask } })
  assert.notEqual(saved.isError, true, JSON.stringify(saved.error))
  const view = await f.runtime.readSession(operator, 'root', signal())
  assert.equal(view.policy.decisionOnly, false)
  assert.equal(view.records.summary.pendingUserDecisionCount, 1)
  assert.ok(view.windows, 'model tool choices do not disable the operator UI')
  await save(f, selected({ worktree: true }), 1)
  const reply = { ...ask, operationId: 'reply', expectedRevision: view.records.businessRevision, value: { ...ask.value, result: 'Cyan', pending: false } }
  const stale = await executeRegistryTool(f.ctx, { name: 'mattpocock_decision', toolStep, arguments: { request: { action: 'apply', command: reply } }, callId: 'stale', agent: f.root, signal: signal() }, loadSDK)
  assert.equal(stale.isError, true)
  assert.deepEqual(await step(f, 2), [])
  await f.runtime.applyInstrument(operator, 'root', reply, signal())
  await save(f, selected({ record: 'decisions' }), 2)
  assert.match((await step(f, 3))[0].content[0].text, /Cyan/)
})

test('disabling individual tools denies stale mutations without withdrawing full record access', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const captured = sdk.ToolStep.capture(f.ctx.tools, f.root)
  await save(f, selected({ record: true }), 1)
  const stale = await executeRegistryTool(f.ctx, { name: 'mattpocock_controls', toolStep: captured, arguments: { request: { action: 'read' } }, callId: 'stale', agent: f.root, signal: signal() }, loadSDK)
  assert.equal(stale.isError, true)
  assert.match(f.runtime.context(caller('root')) || (await step(f, 1))[0].content[0].text, /mattpocock_record/)
  assert.doesNotMatch(f.runtime.context(caller('root')), /mattpocock_history|mattpocock_worktree/)
  await assert.rejects(f.runtime.assign(caller('root'), { sessionId: 'child', ticketIds: [] }, signal()), { code: 'access-denied' })
  await assert.rejects(f.runtime.historyAction(caller('root'), 'root', { action: 'query', query: {} }, signal()), { code: 'access-denied' })
  await f.runtime.applyInstrument(caller('root'), 'root', { action: 'put-workflow', workflowId: 'work', operationId: 'setup', expectedRevision: 0, value: workflow }, signal())
  await save(f, selected({ history: true }), 2)
  await assert.rejects(f.runtime.applyInstrument(caller('root'), 'root', { action: 'put-workflow', workflowId: 'work', operationId: 'mutate', expectedRevision: 1, value: workflow }, signal()), { code: 'access-denied' })
  assert.equal((await f.runtime.readSession(operator, 'root', signal())).records.businessRevision, 1)
})

test('choosing the decision reader does not grant new decisions when the feature is disabled', async t => {
  const f = await mountedFixture(t)
  const intent = selected({ record: 'decisions' })
  intent.defaults.pendingDecisions.enabled = false
  await save(f, intent, 0)
  const text = (await step(f, 1))[0].content[0].text
  assert.doesNotMatch(text, /New question:|mattpocock_record/)
  const failed = await f.execute('mattpocock_decision', { request: { action: 'apply', command: ask } })
  assert.equal(failed.isError, true)
  assert.equal((await f.runtime.readSession(operator, 'root', signal())).records.businessRevision, 0)
})
