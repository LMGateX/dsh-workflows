import { test } from 'node:test'
import assert from 'node:assert/strict'
import { caller, core, mountedFixture, operator, policy, signal, workflow, ticket, sdk, loadSDK } from './fixtures/runtime-host.mjs'
import { executeRegistryTool } from './fixtures/nested-tool.mjs'

const minimal = () => ({ ...policy(), workspaceOverrides: { W: { workspace: { decisionOnly: true } } } })
const tool = 'mattpocock_decision'
const shown = (f, agent = f.root) => f.ctx.tools.getAll(agent).map(row => row.name).filter(name => name.startsWith('mattpocock_'))
const step = async (f, n, agent = f.root) => {
  const reply = await f.ctx.waterfall('agent/pre-step', { agent, messages: [], turn: 1, step: n, signal: signal() }, async () => ({ kind: 'enter', messages: [] }))
  return reply.messages.map(m => m.content[0].text).join('\n')
}
const invoke = async (f, request) => {
  const result = await f.execute(tool, { request })
  assert.notEqual(result.isError, true, JSON.stringify(result.content))
  return result.value
}
const value = { question: 'Which colour?', status: 'open', pending: true, addressee: { kind: 'user' } }
const ask = { action: 'apply', command: { action: 'put-decision', workflowId: 'decisions', decisionId: 'colour', operationId: 'ask', expectedRevision: 0, value } }

test('decision-only preference inherits separately and cannot reopen disabled Skills or bypass global policy', () => {
  const effective = (intent, workspace = 'W') => core.resolvePolicy({ revision: 1, ...intent }, workspace, true)
  const simple = effective(minimal())
  assert.equal(simple.decisionOnly, true)
  assert.equal(simple.pendingDecisions.interactionMode, 'async-decision')
  assert.equal(simple.display.inputSummary, true)
  assert.deepEqual(Object.keys(simple.features).filter(k => simple.features[k].status === 'configured'), ['pendingDecisions'])
  assert.equal(effective(minimal(), 'other').decisionOnly, false)
  assert.equal(effective({ ...minimal(), extensionEnabled: false }).collaborationEnabled, false)
  assert.equal(effective({ ...minimal(), defaults: { workspace: { enabled: true }, skills: { enabled: false } } }).collaborationEnabled, false)
  const inherited = effective({ extensionEnabled: true, defaults: { workspace: { decisionOnly: true }, display: { inputSummary: false } }, workspaceOverrides: { W: { workspace: { enabled: true } } } })
  assert.equal(inherited.collaborationEnabled, true)
  assert.equal(inherited.display.inputSummary, false)
  assert.equal(inherited.sources['workspace.decisionOnly'], 'global')
  assert.equal(inherited.features.pendingDecisions.status, 'configured')
  assert.throws(() => effective({ ...minimal(), defaults: { workspace: { decisionOnly: 'yes' } } }))
})

test('decision-only owner can ask on an empty ledger, retry, read details and receive the UI answer', async t => {
  const f = await mountedFixture(t, { delegate: true })
  await f.runtime.savePolicy(operator, minimal(), 0, signal())
  assert.deepEqual(shown(f), [tool])
  assert.deepEqual(shown(f, f.child), [])
  assert.equal(await step(f, 1, f.child), '')
  const first = await step(f, 1)
  assert.match(first, /mattpocock_decision/)
  assert.doesNotMatch(first, /mattpocock_(?!decision)|ticket|worktree|subagent|awaitingImplementation/i)
  assert.equal(f.runtime.context(caller('root')), '')
  const page = await invoke(f, { action: 'read' })
  assert.equal(page.revisions.business, 0)
  assert.equal(page.capabilities.structuredDecisionResults, true)
  assert.equal(page.total, 0)
  const saved = await invoke(f, ask)
  assert.equal(saved.replayed, false)
  assert.equal((await invoke(f, ask)).replayed, true)
  const current = await invoke(f, { action: 'read' })
  assert.equal(current.total, 1)
  assert.equal(current.revisions.business, saved.businessRevision)
  assert.equal(current.rows[0].detail.tool, tool)
  const detail = await invoke(f, { action: 'detail', locator: current.rows[0].detail.locator })
  assert.equal(JSON.parse(detail.data).value.question, value.question)
  assert.match(await step(f, 2), /Which colour/)
  const batch = await f.runtime.readSummaries(operator, { sessions: [{ sessionId: 'root' }] }, signal())
  const summary = core.parseSessionSummaryBatch(batch).rows[0].summary
  assert.equal(summary.policy.decisionOnly, true)
  assert.equal(summary.records.summary.pendingUserDecisionCount, 1)
  const answer = { ...ask.command, operationId: 'reply', expectedRevision: saved.businessRevision, value: { question: value.question, pending: false, status: 'answered', result: 'Ultramarine' } }
  const replied = await f.runtime.applyInstrument(operator, 'root', answer, signal())
  assert.equal(replied.snapshot.summary.pendingUserDecisionCount, 0)
  assert.match(await step(f, 3), /Ultramarine/)
  assert.equal((await invoke(f, ask)).replayed, true)
  assert.equal((await f.execute(tool, { request: { action: 'read', query: { kind: 'ticket' } } })).isError, true)
  assert.equal((await f.execute(tool, { request: { ...ask, command: { ...ask.command, value: { ...value, ticketIds: [] } } } })).isError, true)
})

test('decision-only cuts off stale management operations and projections; switching back restores data', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  assert.ok(shown(f).includes('mattpocock_record'))
  assert.ok(!shown(f).includes(tool))
  const apply = command => f.runtime.applyInstrument(operator, 'root', command, signal())
  await apply({ action: 'put-workflow', workflowId: 'w', operationId: 'w', expectedRevision: 0, value: workflow })
  const old = { action: 'put-ticket', workflowId: 'w', localTicketId: 'old', operationId: 't', expectedRevision: 1, value: ticket('partial', 'must-not-leak') }
  await apply(old)
  const previous = await f.execute('mattpocock_record', { request: { action: 'read', query: { kind: 'ticket' } } })
  const locator = previous.value.rows[0].detail.locator
  await f.runtime.savePolicy(operator, minimal(), 1, signal())
  assert.deepEqual(shown(f), [tool])
  assert.deepEqual(shown(f, f.child), [])
  assert.doesNotMatch(await step(f, 1), /must-not-leak|mattpocock_record|worktree|subagent/i)
  await assert.rejects(apply({ ...old, operationId: 'blocked', expectedRevision: 2 }), /full collaboration/)
  await assert.rejects(f.runtime.historyAction(operator, 'root', { action: 'query', query: {} }, signal()), /full collaboration/)
  assert.doesNotMatch(JSON.stringify(await f.execute(tool, { request: { action: 'detail', locator } })), /must-not-leak/)
  const view = await f.runtime.readSession(operator, 'root', signal())
  assert.equal(view.windows, null)
  assert.deepEqual(view.records.tickets, [])
  assert.deepEqual(view.records.workflows, [])
  await f.runtime.savePolicy(operator, policy(), 2, signal())
  assert.ok(!shown(f).includes(tool))
  assert.equal((await f.runtime.readSession(operator, 'root', signal())).records.tickets[0].value.summary, 'must-not-leak')
  await f.runtime.savePolicy(operator, { ...minimal(), extensionEnabled: false }, 3, signal())
  assert.deepEqual(shown(f), [])
  assert.equal(await step(f, 2), '')
})

test('decision-only limits old calls, skips management sources and keeps legacy links on replies', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const stale = sdk.ToolStep.capture(f.ctx.tools, f.root)
  const apply = command => f.runtime.applyInstrument(operator, 'root', { workflowId: 'w', ...command }, signal())
  await apply({ action: 'put-workflow', operationId: 'w', expectedRevision: 0, value: workflow })
  await apply({ action: 'put-ticket', operationId: 't', localTicketId: 'original', expectedRevision: 1, value: ticket() })
  const original = { action: 'put-decision', decisionId: 'q', operationId: 'q', expectedRevision: 2, value: { ...value, awaitingImplementation: true, ticketIds: ['original'] } }
  await apply(original)
  await f.runtime.savePolicy(operator, minimal(), 1, signal())
  const reads = []
  for (const name of ['nativeActivity', 'nativeSubagentActivity', 'nativeSubagentCountState', 'nativeSubagentStops']) {
    t.mock.method(f.mounted.ports, name, () => { reads.push(name); throw Error('unrelated management read') })
  }
  const result = await executeRegistryTool(f.ctx, { name: 'mattpocock_controls', arguments: { request: { action: 'read' } }, callId: 'stale', agent: f.root, signal: signal(), toolStep: stale }, loadSDK)
  assert.equal(result.isError, true)
  const text = await step(f, 1)
  assert.match(text, /Which colour/)
  assert.doesNotMatch(text, /original|awaitingImplementation/)
  const current = await invoke(f, { action: 'read' })
  assert.equal(current.total, 1)
  const detail = await invoke(f, { action: 'detail', locator: current.rows[0].detail.locator })
  assert.doesNotMatch(detail.data, /ticketIds|awaitingImplementation/)
  await apply({ ...original, operationId: 'a', expectedRevision: 3, value: { ...value, pending: false, result: 'Blue' } })
  assert.equal((await f.runtime.readSession(operator, 'root', signal())).records.summary.pendingUserDecisionCount, 0)
  assert.deepEqual(reads, [])
  t.mock.restoreAll()
  await f.runtime.savePolicy(operator, policy(), 2, signal())
  const restored = (await f.runtime.readSession(operator, 'root', signal())).records.decisions[0].value
  assert.deepEqual(restored.ticketIds, ['original'])
  assert.equal(restored.awaitingImplementation, true)
  assert.equal(restored.result, 'Blue')
})
