import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fixture, mountedFixture, actualAgent, core, caller, operator, signal, policy, sdk, teamFixture, ticket, workflow, loadSDK } from './fixtures/runtime-host.mjs'
import { createTestSession } from './fixtures/session-sdk.mjs'

const { createUserMessage } = await loadSDK('@deepseek-ai/dsh-llm')
const factsFrom = text => JSON.parse(text.split('Current runtime facts (null means unavailable/unknown, not zero):\n')[1])
const textFrom = messages => {
  assert.equal(messages.length, 1)
  return messages[0].content[0].text
}
const modePolicy = mode => policy(undefined, { pendingDecisions: { enabled: true, interactionMode: mode } })

test('Team v2 preserves delivery order and native ownership without directing the Lead or changing T',
  { skip: !process.env.DSH_CONTROLS_HOST_ROOT }, async t => {
  const { TeamService } = await loadSDK('@deepseek-ai/dsh-agent-team')
  const f = await mountedFixture(t, { async configureBeforeMount(input) {
    const { ctx, root, agents } = input
    for (const id of ['replacement', 'independent']) agents.set(id, actualAgent(id, { parent: root.id, managed: true }))
    agents.set('reviewer', actualAgent('reviewer', { parent: input.child.id, managed: true }))
    root.session = createTestSession(root.id, [], root.session.header)
    teamFixture(input, { native: true })
    ctx.provide('sessions', { get: id => agents.get(id)?.session, flush: async () => true })
    ctx.provide('sessionPersistence', {})
    ctx.provide('sessionProjections', { async register(definition) {
      return { stateOf: session => [...session.ownEvents()].reduce(definition.apply, definition.init(session.header, 0)) }
    } })
    await ctx.plugin(TeamService, {})
  } })
  const { root, child, runtime, ctx } = f
  const base = { ...modePolicy('async-decision'), policyVersion: 2, workspaceOverrides: { W: { windows: { injectT: true } } } }
  // Existing members were created while collaboration was off. Do not pre-register them.
  await runtime.savePolicy(operator, { ...base, defaults: { ...base.defaults, display: { inputSummary: true } } }, 0, signal())
  const rootCaller = caller(root.id)
  const write = (expectedRevision, command) => runtime.applyInstrument(rootCaller, root.id, { workflowId: 'flow', expectedRevision, ...command }, signal())
  await write(0, { action: 'put-workflow', operationId: 'flow', value: workflow })
  await write(1, { action: 'put-ticket', operationId: 'A', localTicketId: 'A', value: ticket() })
  await write(2, { action: 'put-decision', operationId: 'question', decisionId: 'question', value: { question: 'Use A1 or A2?', status: 'open', pending: true, addressee: { kind: 'user' }, ticketIds: ['A'] } })
  await runtime.applyTicketWindow(rootCaller, root.id, { operationId: 'hold-A', action: 'reserve', workflowId: 'flow', localTicketId: 'A' }, signal())
  const team = ctx.get('agentTeams')
  await team.setEnabled(root, true)
  const make = (subject, blockedBy = []) => team.createTask(root, { subject, description: subject, blockedBy })
  let a = await make('A')
  const b = await make('B', [a.id]), c = await make('C')
  const update = (actor, row, action, extra = {}) => team.updateTask(actor, { taskId: row.id, expectedRevision: row.revision, action, ...extra })
  a = await update(child, a, 'claim')
  const link = await runtime.teamAction(rootCaller, { action: 'link', workflowId: 'flow', localTicketId: 'A', generation: 1, taskId: a.id, taskRevision: a.revision }, signal())
  const admission = { scope: child, agent: child, toolStep: sdk.ToolStep.capture(ctx.tools, child), signal: signal(), modelSelection: { provider: 'test', model: 'test' } }
  const assembly = await ctx.systemPrompt.assemble(admission)
  await assert.rejects(runtime.teamMemberContext(caller(child.id), signal()), { code: 'unknown-session' })
  await ctx.waterfall('agent/pre-step', { ...admission, turn: 1, step: 1 }, async () => ({ kind: 'enter', messages: [] }))
  assert.match(JSON.stringify(ctx.systemPrompt.refreshContext(assembly, admission)), /Current verified linked Team tasks/)
  const status = await runtime.teamAction(caller(child.id), { action: 'status', taskId: a.id }, signal())
  assert.equal(status.linkId, link.linkId)
  assert.match((await runtime.teamMemberContext(caller(child.id), signal())).text, /Current verified linked Team tasks/)
  const question = createUserMessage({ source: { kind: 'subagent-settled', form: 'notice', senderSessionId: child.id, stopReason: 'completed', summary: 'Question' }, content: [{ type: 'text', text: 'A is waiting for an A1/A2 decision.' }] })
  await update(f.agents.get('independent'), c, 'claim')
  // Simulate one ticket-local feedback cycle. No Lead message or board write starts the next action.
  const reviewerResult = createUserMessage({ source: { kind: 'agent-message', form: 'relay', senderSessionId: 'reviewer' }, content: [{ type: 'text', text: 'Found a boundary case; add one assertion and retest.' }] })
  const peerInput = createUserMessage({ source: { kind: 'agent-message', form: 'relay', senderSessionId: 'independent' }, content: [{ type: 'text', text: 'C can supply the independent fixture.' }] })
  const inbox = [reviewerResult, peerInput]
  const reviewStep = await ctx.waterfall('agent/pre-step', { agent: child, turn: 1, step: 2, signal: signal() }, async () => ({ kind: 'enter', messages: inbox }))
  assert.deepEqual(reviewStep.messages, inbox)
  assert.equal(team.getTask(root, c.id).status, 'in_progress', 'independent C can continue while A is waiting')
  assert.equal(team.getTask(root, b.id).ready, false)
  const pendingBefore = await runtime.readInputProgress(operator, root.id, signal())
  a = await update(root, a, 'reassign', { owner: 'replacement' })
  const user = createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'Use A1.' }] })
  await assert.rejects(update(child, a, 'reassign', { owner: child.id }), { code: 'TEAM_LEAD_REQUIRED' })
  const candidate = createUserMessage({ source: { kind: 'subagent-settled', form: 'notice', senderSessionId: 'replacement', stopReason: 'completed', summary: 'Candidate' }, content: [{ type: 'text', text: 'Candidate abc, baseline def, tests passed, no open issues.' }] })
  const messages = [question, user, candidate]
  const decision = await ctx.waterfall('agent/pre-step', { agent: root, messages, turn: 1, step: 1, signal: signal() }, async () => ({ kind: 'enter', messages }))
  assert.deepEqual(decision.messages.slice(0, 3), messages)
  const text = textFrom(decision.messages.slice(3))
  const view = factsFrom(text)
  assert.equal(view.team.role, 'lead')
  assert.equal(view.team.delivery.rows.find(row => row.taskId === a.id).ownerId, 'replacement')
  assert.equal(view.ticketCloseout.rows[0].generation, 1)
  assert.match(text, /only the Lead can reassign native tasks/)
  assert.match(text, /Only the Lead uses the decision instrument in Team mode/)
  assert.match(text, /Board edits do not wake agents/)
  assert.doesNotMatch(text, /delegate the whole ticket|helper slots|send_message to resume|Keep the original member|explicitly relay the answer|Only after integration|transfer the shared task to yourself/i)
  const pendingAfter = await runtime.readInputProgress(operator, root.id, signal())
  assert.equal(pendingAfter.windows.T.used, pendingBefore.windows.T.used)
  assert.equal(pendingAfter.records.summary.pendingUserDecisionCount, 1, 'guidance does not write an answer or close a record')
  assert.equal(team.getTask(root, a.id).ownerId, 'replacement', 'notices do not auto-transfer the task')
  assert.equal(a.status, 'in_progress')
  await assert.rejects(update(child, b, 'claim'), { code: 'TEAM_TASK_BLOCKED' })
  // Native completion changes board readiness; it is not a plugin acceptance or T operation.
  await update(root, a, 'complete')
  assert.equal(team.getTask(root, b.id).ready, true)
  assert.equal((await update(child, b, 'claim')).ownerId, child.id)
  assert.equal((await runtime.readInputProgress(operator, root.id, signal())).windows.T.used, 1, 'native completion never releases T')
})

// Public Runtime save/read/preStep seams fixed by the accepted interaction contract.
// Source-only integration: no model, Profile installation or GUI is exercised.
test('saved interaction mode enters the next real model-consumption request', async t => {
  const f = await fixture(t, { initialPolicy: policy(), known: true })
  await f.save(policy(undefined, { pendingDecisions: { enabled: true, interactionMode: 'async-decision' } }))
  const messages = await f.runtime.preStep(caller('root'), signal())
  assert.equal(messages.length, 1)
  const text = messages[0].content[0].text
  assert.ok(text.includes('Decision interaction preference: async-decision (active)'))
  assert.match(text, /non-blocking.*without calling a blocking question tool/)
  const facts = factsFrom(text)
  assert.equal(facts.policy.pendingDecisions.interactionMode, 'async-decision')
  assert.equal((await f.read()).policy.sources['pendingDecisions.interactionMode'], 'global')
})

test('mounted model request limits new decisions to genuine unresolved user questions', async t => {
  const f = await mountedFixture(t)
  await f.runtime.savePolicy(operator, policy(), 0, signal())
  const native = createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'Implement the already agreed plan' }] })
  const request = await f.ctx.waterfall('agent/pre-step', { agent: f.root, messages: [native], turn: 1, step: 1, signal: signal() }, async () => ({ kind: 'enter', messages: [native], startsRequestSeries: true }))
  assert.equal(request.messages[0], native)
  const text = textFrom(request.messages.slice(1))
  assert.match(text, /New decisions: genuine unresolved user questions only/)
  assert.match(text, /pending=true[/]addressee.kind=user/)
  assert.match(text, /no self-question[/]answer ledger/)
  assert.doesNotMatch(text, /spec[/]ADR|Block only actions|end the current turn|continue independent work/i)
  assert.equal(factsFrom(text).records.summary.pendingDecisionCount, 0, 'guidance never manufactures a question')
})

test('reply guidance keeps the original decision, actual agent author and existing await marker', async t => {
  const f = await fixture(t, { initialPolicy: modePolicy('async-decision'), known: true })
  await f.apply('put-workflow', { value: workflow })
  const question = 'Choose A or B for the user-facing behavior'
  await f.apply('put-decision', { decisionId: 'reply', value: { question, status: 'open', pending: true, awaitingImplementation: true, addressee: { kind: 'user' }, context: 'Original constraints' } })
  const text = textFrom(await f.runtime.preStep(caller('root'), signal()))
  assert.match(text, /Replies: SAME decisionId [+] source; agent author stays agent/)
  assert.match(text, /pending=false only for explicit resolution/)
  assert.match(text, /partial replies stay pending/)
  assert.match(text, /Skip[/]cancel[/]silence is not approval/)
  assert.match(text, /Answers preserve awaitingImplementation=true/)
  await f.apply('put-decision', { decisionId: 'reply', references: ['native-message:partial'], value: { question, status: 'clarifying', result: 'User answered A but has not resolved the constraint' } })
  let records = (await f.read()).records
  assert.equal(records.decisions.length, 1)
  assert.equal(records.decisions[0].value.pending, true)
  assert.equal(records.decisions[0].value.awaitingImplementation, true)
  assert.deepEqual(records.decisions[0].history.at(-1).author, caller('root'))
  assert.equal(factsFrom(textFrom(await f.runtime.preStep(caller('root'), signal()))).records.summary.pendingUserDecisionCount, 1)
  await f.apply('put-decision', { decisionId: 'reply', references: ['native-message:explicit-answer'], value: { question, status: 'answered', pending: false, result: 'User explicitly chose A with the constraint preserved' } })
  records = (await f.read()).records
  assert.equal(records.decisions.length, 1)
  assert.equal(records.decisions[0].decisionId, 'reply')
  assert.equal(records.decisions[0].value.awaitingImplementation, true)
  assert.equal(records.decisions[0].value.context, 'Original constraints')
  assert.deepEqual(records.decisions[0].history.at(-1).author, caller('root'))
  assert.deepEqual(records.decisions[0].history.at(-1).references, ['native-message:explicit-answer'])
  const facts = factsFrom(textFrom(await f.runtime.preStep(caller('root'), signal())))
  assert.equal(facts.records.summary.pendingUserDecisionCount, 0)
  assert.equal(facts.records.summary.awaitingImplementationCount, 1)
  assert.equal(facts.records.decisions.rows[0].decisionId, 'reply', 'await retains actual consumption after the answer')
})

test('legacy marker review remains when only pending decisions are OFF, without becoming an unfinished-task total', async t => {
  const f = await fixture(t, { initialPolicy: policy(), known: true })
  await f.apply('put-workflow', { value: workflow })
  const rows = [
    { decisionId: 'agent', value: { question: 'Legacy agent matter', status: 'legacy', pending: true, awaitingImplementation: false, addressee: { kind: 'agent' } } },
    { decisionId: 'unspecified', value: { question: 'Legacy unspecified matter', status: 'legacy', pending: true, awaitingImplementation: true, addressee: { kind: 'unspecified' } } },
    { decisionId: 'omitted', value: { question: 'Legacy await-only matter', status: 'legacy', pending: false, awaitingImplementation: true, result: 'Original answer', context: 'Original source: native-message:old' } },
  ]
  for (const row of rows) await f.apply('put-decision', row)
  await f.save(policy(undefined, { pendingDecisions: { enabled: false } }))
  const text = textFrom(await f.runtime.preStep(caller('root'), signal()))
  assert.match(text, /awaitingImplementationCount: raw compatibility markers, not unfinished tasks/)
  assert.match(text, /Clearing a marker requires an explicit change/)
  assert.doesNotMatch(text, /review task evidence|Block only actions|end the current turn/)
  assert.match(text, /Handoff is not completion/)
  assert.match(text, /Never infer clearance from status[/]count[/]hidden[/]links/)
  assert.match(text, /Old agent[/]unspecified[/]no-addressee updates legal/)
  assert.doesNotMatch(text, /New decisions:/)
  const facts = factsFrom(text)
  assert.equal(facts.records.summary.pendingDecisionCount, 2)
  assert.equal(facts.records.summary.pendingUserDecisionCount, 0)
  assert.equal(facts.records.summary.awaitingImplementationCount, 2)
  // Pending legacy questions precede await-only compatibility markers; disabling new decisions clears no obligations.
  assert.deepEqual(facts.records.decisions.rows.map(row => row.decisionId), ['agent', 'unspecified', 'omitted'])
  for (const row of rows) {
    await f.apply('put-decision', { decisionId: row.decisionId, value: { question: row.value.question, status: 'explicitly reviewed' } })
  }
  const records = (await f.read()).records
  assert.deepEqual(records.decisions.map(row => row.value.awaitingImplementation), [false, true, true], 'omitted fields preserve old flags with pending decisions disabled')
  assert.equal(records.decisions.find(row => row.decisionId === 'omitted').value.result, 'Original answer')
  await assert.rejects(f.apply('put-decision', { decisionId: 'new', value: { question: 'Not allowed while OFF', status: 'open', pending: true, addressee: { kind: 'user' } } }), { code: 'feature-disabled' })
})

// Preservation regressions exercise existing public behavior; no business-judgment gate is added.
test('explicit task handoff preserves original replies, inclusion choices and owner notification without claiming completion', async t => {
  const f = await fixture(t, { initialPolicy: policy(), known: true })
  await f.apply('put-workflow', { value: workflow })
  await f.apply('put-ticket', { localTicketId: 'follow-through', value: { title: 'Implement the remaining commitment from both decisions', statuses: { delivery: ['partial'] }, summary: 'Remaining acceptance constraint and source: native-message:original; decisions flow/included and flow/excluded' } })
  for (const decisionId of ['included', 'excluded']) {
    await f.apply('put-decision', { decisionId, value: { question: 'Original ' + decisionId + ' question', status: 'answered', pending: false, awaitingImplementation: true, result: 'Original ' + decisionId + ' reply', context: 'Original source: native-message:original' } })
    await f.runtime.historyAction(caller('root'), 'root', { action: 'set-context', kind: 'decision', recordId: JSON.stringify(['flow', decisionId]), included: decisionId === 'included' }, signal())
  }
  await f.runtime.applyInstrument(caller('root'), 'root', { action: 'set-decision-view', operationId: 'hide-legacy-await', expectedRevision: 0, workflowId: 'flow', decisionId: 'excluded', value: { read: true, hidden: true } }, signal())
  const before = factsFrom(textFrom(await f.runtime.preStep(caller('root'), signal())))
  assert.equal(before.records.decisions.total, 2, 'excluded and hidden cannot erase await obligations')
  f.setNotify(async notice => ({ status: 'accepted', messageId: 'review-notice-' + notice.notificationId }))
  for (const decisionId of ['included', 'excluded']) {
    await f.apply('put-decision', { decisionId, references: ['task:flow/follow-through'], value: { question: 'Original ' + decisionId + ' question', status: 'answered', awaitingImplementation: false, ticketIds: ['follow-through'], context: 'Original source: native-message:original; authored review: remaining responsibility handed to flow/follow-through, not a completion declaration' } }, 'root', decisionId === 'included' ? operator : caller('root'))
  }
  await new Promise(setImmediate)
  await f.runtime.serializePolicyPermission(async () => undefined)
  assert.equal(f.notificationCalls.length, 1, 'explicit user review still uses the existing owner-notification channel')
  assert.equal(f.notificationCalls[0].authorPrincipalId, operator.principalId)
  const records = (await f.read()).records
  assert.equal(records.tickets[0].value.statuses.delivery[0], 'partial', 'handoff did not complete execution')
  assert.deepEqual(records.decisions.map(row => row.value.result), ['Original included reply', 'Original excluded reply'])
  assert.equal(records.summary.pendingUserDecisionCount, 0)
  assert.equal(records.summary.awaitingImplementationCount, 0)
  let facts = factsFrom(textFrom(await f.runtime.preStep(caller('root'), signal())))
  assert.deepEqual(facts.records.decisions, [])
  assert.equal(facts.contextConclusions.total, 1)
  assert.equal(facts.contextConclusions.rows[0].result, 'Original included reply')
  assert.deepEqual(facts.contextConclusions.rows[0].source.author, operator)
  await f.reopen()
  facts = factsFrom(textFrom(await f.runtime.preStep(caller('root'), signal())))
  assert.deepEqual(facts.contextConclusions.rows.map(row => row.decisionId), ['included'], 'reopen preserves included/excluded rather than manufacturing general memory')
})

test('old missing mode stays sparse and resolves native with safe-initial source', () => {
  const old = core.parsePolicySnapshot({ revision: 1, ...policy() })
  assert.deepEqual(old.defaults.pendingDecisions, { enabled: true })
  const effective = core.resolvePolicy(old, 'W', true)
  assert.deepEqual(effective.pendingDecisions, { interactionMode: 'native-question' })
  assert.equal(effective.sources['pendingDecisions.interactionMode'], 'safe-initial')
  assert.equal(effective.features.pendingDecisions.status, 'configured')
  assert.ok(Object.isFrozen(effective.pendingDecisions))
  const modeOnly = core.parsePolicyIntent({ extensionEnabled: true, defaults: { pendingDecisions: { interactionMode: 'async-decision' } }, workspaceOverrides: {} })
  assert.deepEqual(modeOnly.defaults.pendingDecisions, { interactionMode: 'async-decision' })
  assert.equal(core.resolvePolicy({ revision: 2, ...modeOnly }, 'W', true).features.pendingDecisions.status, 'disabled')
})

test('mode validates strict enums without relaxing enabled or other feature shapes', () => {
  for (const interactionMode of ['native', 'async', '', null, false, 1, {}, []]) {
    assert.throws(() => core.parsePolicyIntent(modePolicy(interactionMode)), { code: 'invalid-input' })
  }
  for (const patch of [{ interactionMode: undefined }, { interactionMode: 'async-decision', enabled: 'yes' }, { mode: 'async-decision' }]) {
    assert.throws(() => core.parsePolicyIntent(policy(undefined, { pendingDecisions: patch })), { code: 'invalid-input' })
  }
  assert.throws(() => core.parsePolicyIntent(policy(undefined, { ticketProgress: { interactionMode: 'async-decision' } })), { code: 'invalid-input' })
})

test('workspace mode overrides one leaf, deletion restores global inheritance, and stale CAS cannot overwrite it', async t => {
  const initial = modePolicy('async-decision')
  initial.workspaceOverrides.W = { pendingDecisions: { interactionMode: 'native-question' } }
  const f = await fixture(t, { initialPolicy: initial, known: true })
  let effective = (await f.read()).policy
  assert.equal(effective.pendingDecisions.interactionMode, 'native-question')
  assert.equal(effective.sources['pendingDecisions.interactionMode'], 'workspace')
  assert.equal(effective.sources['pendingDecisions.enabled'], 'global')
  const inherited = modePolicy('async-decision')
  inherited.workspaceOverrides.W = { pendingDecisions: {} }
  await f.save(inherited)
  effective = (await f.read()).policy
  assert.equal(effective.pendingDecisions.interactionMode, 'async-decision')
  assert.equal(effective.sources['pendingDecisions.interactionMode'], 'global')
  assert.equal((await f.runtime.readPolicy(operator, signal())).workspaceOverrides.W, undefined)
  await assert.rejects(f.runtime.savePolicy(operator, initial, 1, signal()), { code: 'revision-conflict' })
  assert.equal((await f.read()).policy.pendingDecisions.interactionMode, 'async-decision')
  const revision = (await f.runtime.readPolicy(operator, signal())).revision
  await assert.rejects(f.save(modePolicy('unknown')), { code: 'invalid-input' })
  assert.equal((await f.runtime.readPolicy(operator, signal())).revision, revision)
  await f.save(policy())
  const text = textFrom(await f.runtime.preStep(caller('root'), signal()))
  assert.equal(factsFrom(text).policy.pendingDecisions.interactionMode, 'native-question')
  assert.equal((await f.read()).policy.sources['pendingDecisions.interactionMode'], 'safe-initial')
})

test('hot native-to-async preference reaches the admitted Host request without restart or rewriting native input', async t => {
  const f = await mountedFixture(t)
  await f.runtime.savePolicy(operator, policy(), 0, signal())
  const native = createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'ordinary user input' }] })
  const assemble = step => f.ctx.waterfall('agent/pre-step', { agent: f.root, messages: [native], turn: 1, step, signal: signal() }, async () => ({ kind: 'enter', messages: [native], startsRequestSeries: true }))
  const first = await assemble(1)
  assert.equal(first.messages[0], native)
  const nativeText = first.messages[1].content[0].text
  assert.ok(nativeText.includes('Decision interaction preference: native-question (active)'))
  assert.match(nativeText, /prefer an available native user-question tool; receive the answer through the native question flow/)
  await f.runtime.savePolicy(operator, modePolicy('async-decision'), 1, signal())
  const second = await assemble(2)
  assert.equal(second.messages[0], native)
  assert.equal(second.messages.length, 2)
  const asyncText = second.messages[1].content[0].text
  assert.ok(asyncText.includes('Decision interaction preference: async-decision (active)'))
  assert.match(asyncText, /user replies through DSH native session messages/)
  assert.match(asyncText, /without calling a blocking question tool to wait for the reply/)
  assert.equal(factsFrom(asyncText).policy.configRevision, 2)
  assert.equal(factsFrom(asyncText).policy.pendingDecisions.interactionMode, 'async-decision')
  const commonTail = text => {
    const start = text.indexOf('Skip/cancel/silence is not approval')
    assert.ok(start >= 0, 'shared non-approval guidance is present')
    const end = text.indexOf('Current runtime notices:', start)
    assert.ok(end > start, 'decision guidance ends before runtime notices')
    return text.slice(start, end)
  }
  assert.equal(commonTail(nativeText), commonTail(asyncText), 'only mode-specific channel/wait fragments differ')
  assert.match(asyncText, /non-blocking/)
  assert.doesNotMatch(nativeText, /non-blocking/)
  assert.doesNotMatch(asyncText, /Block only actions|end the current turn|claim overall completion|continue independent work|spec[/]ADR/i)
  assert.match(asyncText, /Never claim registration after a failed write/)
})

test('decision-feature OFF retains guidance; global and workspace OFF are silent and preserve pending obligations', async t => {
  const f = await mountedFixture(t)
  const enabled = modePolicy('async-decision')
  await f.saveEnabledFixturePolicy(enabled)
  const who = caller('root')
  const value = { question: 'Keep unresolved obligation', status: 'open', pending: true, addressee: { kind: 'user', principalId: operator.principalId } }
  await f.runtime.applyInstrument(who, 'root', { operationId: 'flow', expectedRevision: 0, workflowId: 'flow', action: 'put-workflow', value: workflow }, signal())
  await f.runtime.applyInstrument(who, 'root', { operationId: 'old', expectedRevision: 1, workflowId: 'flow', action: 'put-decision', decisionId: 'old', value }, signal())
  const native = createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'ordinary user input' }] })
  const assemble = (step, messages = [native]) => f.ctx.waterfall('agent/pre-step', { agent: f.root, messages, turn: 1, step, signal: signal() }, async () => ({ kind: 'enter', messages }))
  const before = await f.runtime.readSession(who, 'root', signal())
  await f.runtime.savePolicy(operator, policy(undefined, { pendingDecisions: { enabled: false, interactionMode: 'async-decision' } }), 1, signal())
  const inactive = await assemble(1)
  const text = textFrom(inactive.messages.slice(1))
  assert.match(text, /Decision interaction preference: async-decision \(inactive\)/)
  assert.match(text, /Preserve existing records, unresolved obligations and necessary closeout/)
  assert.doesNotMatch(text, /New decisions:|prefer an available native user-question tool|non-blocking/)
  assert.match(text, /Keep unresolved obligation/)
  assert.equal(factsFrom(text).records.summary.pendingUserDecisionCount, 1)
  for (const [revision, intent] of [
    [2, { ...enabled, extensionEnabled: false }],
    [3, { ...enabled, defaults: { ...enabled.defaults, workspace: { enabled: false } } }],
  ]) {
    await f.runtime.savePolicy(operator, intent, revision, signal())
    const silent = await assemble(revision, inactive.messages)
    assert.deepEqual(silent.messages, [native], 'no new notice or replay of the old owned decision context')
    assert.equal(silent.messages[0], native)
    await assert.rejects(f.runtime.readSession(who, 'root', signal()), { code: 'feature-disabled' })
  }
  await f.runtime.savePolicy(operator, enabled, 4, signal())
  const restored = textFrom((await assemble(4)).messages.slice(1))
  assert.match(restored, /Decision interaction preference: async-decision \(active\)/)
  assert.equal(factsFrom(restored).records.summary.pendingUserDecisionCount, 1)
  const after = await f.runtime.readSession(who, 'root', signal())
  assert.deepEqual(after.instance, before.instance)
  assert.equal(after.records.businessRevision, before.records.businessRevision)
  assert.deepEqual(after.records.decisions[0], before.records.decisions[0])
})

test('unassigned children are silent and assigned children get concise guidance, not the owner question template', async t => {
  const f = await fixture(t, { initialPolicy: policy(), known: true })
  const who = caller('old-child')
  assert.deepEqual(await f.runtime.preStep(who, signal(), [], 'unassigned'), [])
  await f.apply('put-workflow', { value: workflow })
  await f.apply('put-task-reference', { localTicketId: 'A', value: { source: { kind: 'unverified' }, locator: 'task:A' } })
  await f.assign('old-child', 'flow', [])
  assert.deepEqual(await f.runtime.preStep(who, signal(), [], 'workflow-only'), [])
  await f.assign('old-child', 'flow', ['A'])
  const text = textFrom(await f.runtime.preStep(who, signal(), [], 'assigned-native-mode'))
  assert.match(text, /^Assigned worker instrument state:/)
  assert.match(text, /Hand user questions back to the main agent unless explicitly authorized/)
  assert.doesNotMatch(text, /Decision interaction preference:|prefer an available native user-question tool/)
  await f.save(modePolicy('async-decision'))
  const asyncText = textFrom(await f.runtime.preStep(who, signal(), [], 'assigned-async-mode'))
  assert.equal(asyncText, text, 'owner interaction mode is not replicated in the worker brief')
})

test('controls help, save and bounded current DTO expose the mode and source', async t => {
  const f = await mountedFixture(t)
  const decode = result => {
    assert.notEqual(result.isError, true, result.error?.message)
    const parsed = JSON.parse(result.content.find(row => row.type === 'text').text)
    assert.deepEqual(result.value, parsed)
    assert.ok(Buffer.byteLength(JSON.stringify(parsed)) <= (parsed.kind === 'receipt' ? 8192 : 65536))
    return parsed
  }
  await f.saveEnabledFixturePolicy(policy())
  const { contract } = decode(await f.execute('workflows_controls', { request: { action: 'help' } }))
  assert.ok(contract.includes('pendingDecisions {enabled?: boolean, interactionMode?: "native-question" | "async-decision"}'))
  const grant = await f.mounted.ports.readPolicyGrants()
  const { TypertGatewayService } = await loadSDK('@deepseek-ai/dsh-api-gateway')
  const gateway = new TypertGatewayService(f.ctx, {})
  await gateway.invoke({ namespace: 'workflowsControls', method: 'grantPolicy', args: { sessionId: 'root', enabled: true, expectedRevision: grant.revision }, peer: f.peer, signal: signal() })
  const request = { action: 'save', intent: modePolicy('async-decision'), expectedRevision: 1 }
  const receipt = decode(await f.execute('workflows_controls', { request }))
  assert.equal(receipt.configurationRevision, 2)
  const current = decode(await f.execute('workflows_record', { request: { action: 'read' } }))
  assert.equal(current.policy.pendingDecisions.interactionMode, 'async-decision')
  assert.equal(current.policy.sources['pendingDecisions.interactionMode'], 'global')
  const detail = decode(await f.execute('workflows_record', { request: { action: 'detail', locator: current.policy.detail.locator } }))
  assert.equal(detail.done, true)
  assert.equal(JSON.parse(detail.data).pendingDecisions.interactionMode, 'async-decision')
  const stale = await f.execute('workflows_controls', { request: { ...request, expectedRevision: 1 } })
  assert.equal(stale.isError, true)
  const text = textFrom(await f.runtime.preStep(caller('root'), signal(), [], 'next:1'))
  assert.equal(factsFrom(text).policy.pendingDecisions.interactionMode, 'async-decision')
})
