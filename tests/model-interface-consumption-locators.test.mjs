import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mountedFixture, actualAgent, caller, operator, policy, signal } from './fixtures/runtime-host.mjs'

const workflow = { title: 'Flow', axes: [] }
const facts = messages => {
  assert.equal(messages.length, 1)
  return JSON.parse(messages[0].content[0].text.split('Current runtime facts (null means unavailable/unknown, not zero):\n')[1])
}

test('passive owner observations include live S and selected references, never old locators or identities', async t => {
  const f = await mountedFixture(t, { futureNativeActivityKnown: true })
  await f.saveEnabledFixturePolicy(policy())
  await f.runtime.seedLegacyIdentity(caller('root'), 'root', { operationId: 'flow', expectedRevision: 0,
    workflowId: 'flow', action: 'put-workflow', value: workflow }, signal())
  await f.runtime.seedLegacyIdentity(caller('root'), 'root', { operationId: 'A', expectedRevision: 1,
    workflowId: 'flow', localTicketId: 'A', action: 'put-task-reference', value: { source: { kind: 'unverified' }, locator: 'task:A' } }, signal())
  await f.runtime.seedLegacyIdentity(caller('root'), 'root', { operationId: 'B', expectedRevision: 2,
    workflowId: 'flow', localTicketId: 'B', action: 'put-task-reference', value: { source: { kind: 'unverified' }, locator: 'task:B' } }, signal())
  const messages = await f.runtime.preStep(caller('root'), signal(), [], 'baseline')
  const current = facts(messages)
  assert.deepEqual(current.references, { S: 2 })
  assert.equal(current.windows.S.countKnown, true)
  assert.equal(current.windows.T, undefined)
  assert.equal(current.policy, undefined)
  assert.equal(current.records.summary.pendingUserDecisionCount, null)
  assert.doesNotMatch(messages[0].content[0].text, /workflows_|locator|task:A|task:B|taskReference|configurationRevision|pending-release|window-execution/)
  assert.deepEqual(await f.runtime.preStep(caller('child'), signal(), [], 'worker'), [])
  await assert.rejects(f.runtime.historyAction(caller('child'), 'child', { action: 'query', query: {} }, signal()), { code: 'access-denied' })
  const intent = { ...policy(), policyVersion: 2 }
  intent.workspaceOverrides.W = { windows: { injectT: true } }
  await f.runtime.savePolicy(operator, intent, 1, signal())
  const opted = facts(await f.runtime.preStep(caller('root'), signal(), [], 'opted'))
  assert.deepEqual(opted.references, { T: 2, S: 2 })
  assert.equal(opted.windows.T, undefined)
})

test('completed executions create no task or history recovery guidance', async t => {
  const f = await mountedFixture(t, { futureNativeActivityKnown: true })
  await f.runtime.savePolicy(operator, policy(), 0, signal())
  const child = actualAgent('ordinary-end', { parent: 'root', managed: true, cwd: '/fixture' })
  f.agents.set(child.id, child)
  await f.runtime.created(caller(child.id), signal(), child)
  await f.runtime.observe({ kind: 'subagent-start', sessionId: child.id, actualAgent: child, runId: 'run-1', provider: 'spawn', local: true })
  await f.runtime.observe({ kind: 'subagent-end', sessionId: child.id, actualAgent: child, runId: 'run-1', provider: 'spawn', local: true, stopReason: 'completed' })
  const messages = await f.runtime.preStep(caller('root'), signal(), [], 'normal-end')
  const current = facts(messages)
  assert.deepEqual(current.nativeExecutions, [])
  assert.doesNotMatch(messages[0].content[0].text, /ordinary-end|workflows_|historyQuery|headerCwd|locator/)
  const exec = { name: 'create_worktree', arguments: { name: 'recovery' }, callId: 'tree', rootCallId: 'tree',
    token: {}, agent: f.root, signal: signal(), deferContext() {}, concludeTurn() {} }
  await f.ctx.waterfall('tools/post-execute', exec, { isError: false, value: {
    path: '/trees/recovery', branch: 'recovery', baseCommit: 'a'.repeat(40), repositoryRoot: '/repo',
  } }, async () => ({ kind: 'accept' }))
  const after = await f.runtime.readSession(operator, 'root', signal())
  assert.doesNotMatch(JSON.stringify(after), /trees\/recovery|worktree-observation/)
})
