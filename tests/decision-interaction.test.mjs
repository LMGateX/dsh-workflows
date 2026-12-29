import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bindTasks, seedLegacyHistory, fixture, mountedFixture, actualAgent, core, caller, operator, signal, policy, sdk, teamFixture, loadSDK } from './fixtures/runtime-host.mjs'
import { createTestSession } from './fixtures/session-sdk.mjs'

const workflow = { title: 'Task identities', axes: [] }

const { createUserMessage } = await loadSDK('@deepseek-ai/dsh-llm')
const factsFrom = text => JSON.parse(text.split('Current runtime facts (null means unavailable/unknown, not zero):\n')[1])
const textFrom = messages => {
  assert.equal(messages.length, 1)
  return messages[0].content[0].text
}
const modePolicy = mode => policy(undefined, { pendingDecisions: { enabled: true, interactionMode: mode } })

test('Team preserves delivery order and native ownership without directing the Lead or granting task access',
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
  const base = policy()
  // Existing members were created while collaboration was off. Do not pre-register them.
  await runtime.savePolicy(operator, { ...base, defaults: { ...base.defaults, display: { inputSummary: true } } }, 0, signal())
  await bindTasks(f, 'flow', ['A'])
  const team = ctx.get('agentTeams')
  await team.setEnabled(root, true)
  const make = (subject, blockedBy = []) => team.createTask(root, { subject, description: subject, blockedBy })
  let a = await make('A')
  const b = await make('B', [a.id]), c = await make('C')
  const update = (actor, row, action, extra = {}) => team.updateTask(actor, { taskId: row.id, expectedRevision: row.revision, action, ...extra })
  a = await update(child, a, 'claim')
  assert.equal(runtime.teamAction, undefined)
  await assert.rejects(f.documentMapping({ kind: 'delivery', action: 'mapped' }), { code: 'access-denied' })
  const admission = { scope: child, agent: child, toolStep: sdk.ToolStep.capture(ctx.tools, child), signal: signal(), modelSelection: { provider: 'test', model: 'test' } }
  const assembly = await ctx.systemPrompt.assemble(admission)
  assert.equal(runtime.teamMemberContext, undefined)
  await ctx.waterfall('agent/pre-step', { ...admission, turn: 1, step: 1 }, async () => ({ kind: 'enter', messages: [] }))
  assert.doesNotMatch(JSON.stringify(ctx.systemPrompt.refreshContext(assembly, admission)), /Current verified linked Team tasks|workflows_team|Team direct member/)
  const status = await f.execute('workflows_team', { request: { action: 'status', taskId: a.id } }, child)
  assert.equal(status.error.info.code, 'UNKNOWN_TOOL')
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
  const before = await f.runtimeStorage.read()
  a = await update(root, a, 'reassign', { owner: 'replacement' })
  const user = createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'Use A1.' }] })
  await assert.rejects(update(child, a, 'reassign', { owner: child.id }), { code: 'TEAM_LEAD_REQUIRED' })
  const candidate = createUserMessage({ source: { kind: 'subagent-settled', form: 'notice', senderSessionId: 'replacement', stopReason: 'completed', summary: 'Candidate' }, content: [{ type: 'text', text: 'Candidate abc, baseline def, tests passed, no open issues.' }] })
  const messages = [question, user, candidate]
  const decision = await ctx.waterfall('agent/pre-step', { agent: root, messages, turn: 1, step: 1, signal: signal() }, async () => ({ kind: 'enter', messages }))
  assert.deepEqual(decision.messages, messages, 'native order is preserved without extra Team guidance')
  const after = await f.runtimeStorage.read()
  assert.deepEqual(after?.assignments, before?.assignments, 'native reassignment does not grant instrument access')
  assert.deepEqual(after?.teamLinks, before?.teamLinks, 'inbox messages do not edit Team links or reports')
  assert.equal(team.getTask(root, a.id).ownerId, 'replacement', 'notices do not auto-transfer the task')
  assert.equal(a.status, 'in_progress')
  await assert.rejects(update(child, b, 'claim'), { code: 'TEAM_TASK_BLOCKED' })
  // Native completion changes board readiness, not the Team link or instrument grants.
  await update(root, a, 'complete')
  assert.equal(team.getTask(root, b.id).ready, true)
  assert.equal((await update(child, b, 'claim')).ownerId, child.id)
  const completed = await runtime.readSession(operator, root.id, signal())
  assert.equal(completed.team.delivery, undefined)
  assert.equal(completed.deliveryMap, undefined)
  assert.deepEqual((await f.runtimeStorage.read())?.teamLinks, before?.teamLinks)
  await team.setEnabled(root, false)
  assert.equal((await f.documentMapping({ kind: 'delivery', action: 'mapped' })).configuration, 1)
})

const matter = (id = 'D', question = 'Private matter body') => ({
  id, questionRevision: 1, addressee: 'user', question, context: 'Choose the rollout scope',
  options: [{ key: 'A', label: 'Pilot' }, { key: 'B', label: 'Everyone' }],
  impact: 'Pilot limits risk, full rollout is faster', recommendation: 'A', events: [{ kind: 'proposed', ref: 'p1' }],
})
async function bindQuestions(f, decisions = [matter()]) {
  const document = { revision: 1, decisions }
  const ports = f.ports ?? f.mounted.ports
  ports.readDeliverySource = async () => ({ root: '/fixture', text: ['## decisions', '```yaml', JSON.stringify(document), '```'].join('\n') })
  await f.runtime.deliveryMap(operator, 'root', { action: 'map', kind: 'decisions', operationId: 'bind', expectedRevision: 0,
    mapping: { workflowId: 'flow', source: 'decisions.md', section: 'decisions' } }, signal())
  return document
}
const observedRecords = async f => (await f.runtime.readObservedSession(operator, 'root', signal())).records

test('a saved legacy preference cannot restore a session question ledger or imply a known empty document', async t => {
  const f = await fixture(t, { initialPolicy: policy(), known: true })
  await f.save(policy(undefined, { pendingDecisions: { enabled: true, interactionMode: 'async-decision' } }))
  const messages = await f.runtime.preStep(caller('root'), signal())
  assert.equal(messages.length, 1)
  const text = messages[0].content[0].text
  assert.match(text, /For unbound decisions use an allowed DSH native question or pause dependent work and ask directly/)
  assert.doesNotMatch(text, /Decision interaction preference|put-decision|adopt-decision-recommendation|workflows_decision/)
  const facts = factsFrom(text)
  assert.equal(facts.records.summary.decisionSource, 'unbound')
  assert.equal(facts.records.summary.pendingUserDecisionCount, null)
  assert.equal(facts.records.decisions, undefined)
  assert.equal((await observedRecords(f)).decisions.length, 0)
})

test('mounted model request limits new decisions to genuine unresolved user questions', async t => {
  const f = await mountedFixture(t)
  await f.runtime.savePolicy(operator, policy(), 0, signal())
  const native = createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'Implement the already agreed plan' }] })
  const request = await f.ctx.waterfall('agent/pre-step', { agent: f.root, messages: [native], turn: 1, step: 1, signal: signal() }, async () => ({ kind: 'enter', messages: [native], startsRequestSeries: true }))
  assert.equal(request.messages[0], native)
  const text = textFrom(request.messages.slice(1))
  assert.match(text, /If unknown, retain replies and verify the original/)
  assert.match(text, /Neither replies nor preauthorization receipts grant execution permission/)
  const help = await f.execute('workflows_recommendation', { request: { action: 'help' } })
  assert.equal(help.isError, false, help.error?.message)
  assert.match(help.value.contract, /designated writer verify the adopted receipt/)
  assert.match(help.value.contract, /Never adopt if a reply exists, personal confirmation is required or eligibility is uncertain/)
  assert.match(help.value.contract, /Adoption is not a user reply/)
  assert.match(help.value.contract, /Check the exact original/)
  assert.doesNotMatch(text, /put-decision|pending=true|awaitingImplementation|workflows_decision/)
  assert.equal(factsFrom(text).records.summary.pendingUserDecisionCount, null)
})

test('a partial answer keeps one issue and changes the reminder signature; resolution stays on its original question', async t => {
  const f = await fixture(t, { initialPolicy: policy(), known: true })
  const doc = await bindQuestions(f)
  const prompt = async () => textFrom(await f.runtime.preStep(caller('root'), signal()))
  const initial = await prompt()
  assert.match(initial, /retain replies and verify the original. Partial replies remain pending/)
  assert.match(initial, /Silence, skip or cancellation is not approval/)
  assert.doesNotMatch(initial, /Private matter body|Pilot|Everyone/)
  const before = factsFrom(initial).records.summary
  assert.equal(before.pendingUserDecisionCount, 1)
  assert.equal(before.decisionSource, 'current')
  doc.revision++
  doc.decisions[0].events.push({ kind: 'partial', target: 'p1', sourceRef: 'reply-17', answer: 'Pilot for now', remaining: 'Everyone later?' })
  const partial = await observedRecords(f)
  assert.equal(partial.decisions.length, 1)
  const [row] = partial.decisions
  assert.equal(row.source, 'decisions.md')
  assert.equal(row.revision, 1)
  assert.equal(row.documentRevision, 2)
  assert.equal(row.value.pending, true)
  assert.equal(row.value.result.excluded, 'Everyone later?')
  assert.equal(row.value.result.selectedOptionKey, undefined)
  assert.deepEqual(row.value.result.source, { kind: 'document', position: 'reply-17' })
  assert.deepEqual(row.history, [])
  const changed = factsFrom(await prompt()).records.summary
  assert.equal(changed.pendingUserDecisionCount, 1)
  assert.notEqual(changed.pendingSignature, before.pendingSignature)
  doc.revision++
  doc.decisions[0].events.push({ kind: 'resolved', target: 'p1', sourceRef: 'reply-18', answer: 'Pilot only', selectedOptionKey: 'A' })
  const resolved = await observedRecords(f)
  assert.equal(resolved.decisions.length, 1)
  const [final] = resolved.decisions
  assert.equal(final.decisionId, 'D')
  assert.equal(final.value.pending, false)
  assert.equal(final.value.context, 'Choose the rollout scope')
  assert.equal(final.value.result.answer, 'Pilot only')
  assert.equal(final.value.result.selectedOptionKey, 'A')
  assert.equal(final.value.result.source.position, 'reply-18')
  assert.equal(resolved.businessRevision, partial.businessRevision)
  assert.equal(factsFrom(await prompt()).records.summary.pendingUserDecisionCount, 0)
})

test('an unreadable binding keeps genuine messages and never creates or falls back to a session question', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  await bindQuestions(f)
  const prior = await observedRecords(f)
  assert.equal(prior.decisions.length, 1)
  const read = f.mounted.ports.readDeliverySource
  f.mounted.ports.readDeliverySource = async () => { throw new Error('private document diagnostic') }
  const native = createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'Pilot for now' }] })
  const result = await f.ctx.waterfall('agent/pre-step', { agent: f.root, messages: [native], turn: 1, step: 1, signal: signal() },
    async () => ({ kind: 'enter', messages: [native], startsRequestSeries: true }))
  assert.equal(result.messages[0], native)
  const text = textFrom(result.messages.slice(1))
  assert.doesNotMatch(text, /private document diagnostic|Private matter body|Pilot for now/)
  const { summary } = factsFrom(text).records
  assert.equal(summary.decisionSource, 'unknown')
  assert.equal(summary.pendingUserDecisionCount, null)
  const unavailable = await observedRecords(f)
  assert.deepEqual(unavailable.decisions, [])
  f.mounted.ports.readDeliverySource = read
  assert.deepEqual((await observedRecords(f)).decisions, prior.decisions)
})

test('binding a task over a historical identity neither notifies the owner nor rewrites the documented answer on reopen', async t => {
  const f = await fixture(t, { initialPolicy: policy(), known: true })
  await f.apply('put-workflow', { value: workflow })
  await f.apply('put-task-reference', { localTicketId: 'implementation', value: { source: { kind: 'unverified' }, locator: 'task:implementation' } }, 'root', operator)
  await seedLegacyHistory(f)
  const doc = await bindQuestions(f)
  doc.revision++
  doc.decisions[0].events.push({ kind: 'resolved', target: 'p1', sourceRef: 'reply-1', answer: 'Pilot only' })
  const before = await observedRecords(f)
  await bindTasks(f, 'flow', ['implementation'])
  const bound = await f.runtime.readObservedSession(operator, 'root', signal())
  assert.equal(bound.deliveryMap.rows[0].localTicketId, 'implementation')
  assert.deepEqual(bound.records.taskReferences, [])
  assert.deepEqual(bound.records.decisions, before.decisions)
  await f.reopen()
  const after = await observedRecords(f)
  await new Promise(setImmediate)
  await f.runtime.serializePolicyPermission(async () => undefined)
  assert.deepEqual(f.notificationCalls, [])
  assert.equal(after.businessRevision, before.businessRevision)
  assert.deepEqual(after.taskReferences, [])
  const history = request => f.runtime.historyAction(operator, 'root', request, signal())
  const page = await history({ action: 'query', query: { kind: 'task-reference' } })
  const [reference] = (await history({ action: 'detail', historyIds: page.rows.map(row => row.historyId) })).rows
  assert.equal(reference.snapshot.locator, 'task:implementation')
  assert.equal(reference.snapshot.progress, undefined)
  assert.deepEqual(after.decisions, before.decisions)
  assert.equal(after.decisions[0].value.result.answer, 'Pilot only')
  assert.equal(after.decisions[0].value.result.source.position, 'reply-1')
  const prompt = textFrom(await f.runtime.preStep(caller('root'), signal()))
  assert.doesNotMatch(prompt, /Pilot only|reply-1|awaitingImplementation|contextConclusions/)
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
  assert.match(text, /For unbound decisions use an allowed DSH native question/)
  assert.equal((await f.read()).policy.sources['pendingDecisions.interactionMode'], 'safe-initial')
})

test('changing a legacy preference cannot revive old tool guidance or rewrite native input', async t => {
  const f = await mountedFixture(t)
  await f.runtime.savePolicy(operator, policy(), 0, signal())
  const native = createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'ordinary user input' }] })
  const assemble = step => f.ctx.waterfall('agent/pre-step', { agent: f.root, messages: [native], turn: 1, step, signal: signal() }, async () => ({ kind: 'enter', messages: [native], startsRequestSeries: true }))
  const first = await assemble(1)
  assert.equal(first.messages[0], native)
  const nativeText = first.messages[1].content[0].text
  assert.match(nativeText, /For unbound decisions use an allowed DSH native question/)
  await f.runtime.savePolicy(operator, modePolicy('async-decision'), 1, signal())
  const second = await assemble(2)
  assert.equal(second.messages[0], native)
  assert.equal(second.messages.length, 2)
  const asyncText = second.messages[1].content[0].text
  const guidance = text => text.split('Current runtime notices:')[0]
  assert.equal(guidance(asyncText), guidance(nativeText))
  assert.doesNotMatch(asyncText, /Decision interaction preference|workflows_decision|put-decision|non-blocking/)
  assert.equal(factsFrom(asyncText).policy, undefined)
  assert.equal((await f.runtime.readPolicy(operator, signal())).revision, 2)
})

test('global and workspace OFF suppress decision guidance without closing or rewriting the original', async t => {
  const f = await mountedFixture(t)
  const enabled = modePolicy('async-decision')
  await f.saveEnabledFixturePolicy(enabled)
  await bindQuestions(f)
  const native = createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'ordinary user input' }] })
  const assemble = (step, messages = [native]) => f.ctx.waterfall('agent/pre-step', { agent: f.root, messages, turn: 1, step, signal: signal() }, async () => ({ kind: 'enter', messages }))
  const before = await observedRecords(f)
  assert.equal(before.decisions[0].value.pending, true)
  const initial = await assemble(1)
  assert.equal(factsFrom(textFrom(initial.messages.slice(1))).records.summary.pendingUserDecisionCount, 1)
  for (const [revision, intent] of [
    [1, { ...enabled, extensionEnabled: false }],
    [2, { ...enabled, defaults: { ...enabled.defaults, workspace: { enabled: false } } }],
  ]) {
    await f.runtime.savePolicy(operator, intent, revision, signal())
    const silent = await assemble(revision + 1, initial.messages)
    assert.deepEqual(silent.messages, [native], 'no new notice or replay of the old owned decision context')
    assert.equal(silent.messages[0], native)
    await assert.rejects(f.runtime.readSession(operator, 'root', signal()), { code: 'feature-disabled' })
  }
  await f.runtime.savePolicy(operator, enabled, 3, signal())
  const restored = textFrom((await assemble(4)).messages.slice(1))
  assert.equal(factsFrom(restored).records.summary.pendingUserDecisionCount, 1)
  const after = await observedRecords(f)
  assert.equal(after.businessRevision, before.businessRevision)
  assert.deepEqual(after.decisions, before.decisions)
})

test('owner bindings and legacy interaction modes never publish question content or guidance to children', async t => {
  const f = await fixture(t, { initialPolicy: policy(), known: true })
  const who = caller('old-child')
  assert.deepEqual(await f.runtime.preStep(who, signal(), [], 'unassigned'), [])
  await bindQuestions(f)
  await bindTasks(f, 'flow', ['A'])
  assert.equal((await observedRecords(f)).decisions[0].value.pending, true)
  for (const mode of ['native-question', 'async-decision']) {
    await f.save(modePolicy(mode))
    assert.deepEqual(await f.runtime.preStep(who, signal(), [], mode), [])
    await assert.rejects(f.runtime.deliveryMap(who, 'old-child', { kind: 'decisions', action: 'mapped' }, signal()), { code: 'access-denied' })
    const child = await f.runtime.readObservedSession(operator, 'old-child', signal())
    assert.deepEqual(child.records.decisions, [])
    assert.doesNotMatch(JSON.stringify(child), /Private matter body|Pilot|Everyone/)
  }
})

test('a retained policy grant cannot restore record tools or use recommendation as a decision query or writer', async t => {
  const legacy = { schemaVersion: 1, revision: 1, grants: [{ sessionId: 'root', enabled: true }] }
  const grants = new Map([['state', legacy]])
  const f = await mountedFixture(t, { seedUnits: new Map([['workflows_policy_grants', grants]]) })
  const decode = result => {
    assert.notEqual(result.isError, true, result.error?.message)
    const parsed = JSON.parse(result.content.find(row => row.type === 'text').text)
    assert.deepEqual(result.value, parsed)
    assert.ok(Buffer.byteLength(JSON.stringify(parsed)) <= (parsed.kind === 'receipt' ? 8192 : 65536))
    return parsed
  }
  await f.saveEnabledFixturePolicy(policy())
  const { TypertGatewayService } = await loadSDK('@deepseek-ai/dsh-api-gateway')
  const gateway = new TypertGatewayService(f.ctx, {})
  await assert.rejects(gateway.invoke({ namespace: 'workflowsControls', method: 'grantPolicy', args: { sessionId: 'root', enabled: true, expectedRevision: legacy.revision }, peer: f.peer, signal: signal() }), { code: 'gateway/invocation-unavailable' })
  await bindQuestions(f)
  const before = await observedRecords(f)
  const current = decode(await f.execute('workflows_recommendation', { request: { action: 'prepare' } }))
  assert.deepEqual(current.recommendations, [])
  assert.doesNotMatch(JSON.stringify(current), /Private matter body|put-decision|set-decision-view|adopt-decision-recommendation/)
  const base = { operationId: 'forbidden', workflowId: 'flow', decisionId: 'D', expectedRevision: before.businessRevision }
  const requests = [{ action: 'read', query: { kind: 'decision' } },
    ...[['put-decision', { question: 'Counterfeit', pending: true, status: 'open', addressee: { kind: 'user' } }],
      ['set-decision-view', { read: true }], ['adopt-decision-recommendation', { optionKey: 'A', decisionRevision: 1, policyEpochId: 'epoch', policyRevision: 1 }]]
      .map(([action, value]) => ({ action: 'apply', command: { ...base, action, value } }))]
  for (const request of requests) {
    for (const name of ['workflows_record', 'workflows_recommendation']) {
      const response = await f.execute(name, { request })
      assert.equal(response.isError, true)
      assert.doesNotMatch(JSON.stringify(response), /Private matter body/)
    }
  }
  assert.deepEqual(f.snapshotUnits().get('workflows_policy_grants'), grants)
  assert.deepEqual((await observedRecords(f)).decisions, before.decisions)
  assert.equal((await observedRecords(f)).businessRevision, before.businessRevision)
})
