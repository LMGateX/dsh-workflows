import assert from 'node:assert/strict'
import { test } from 'node:test'
import './fixtures/instrument-source.mjs'

const { InstrumentConsumption } = await import('../src/controls/consumption.ts')
const { resolvePolicy } = await import('../src/controls/policy.ts')
const identity = { principalId: 'agent:root', sessionId: 'root', ownerSessionId: 'root', instrumentInstanceId: 'I', decisionOnly: true }
const instance = { instrumentInstanceId: 'I', ownerSessionId: 'root', controlWorkspaceId: 'W' }
const policy = (patch = {}) => resolvePolicy({ revision: 1, extensionEnabled: true, defaults: {}, workspaceOverrides: {
  W: { workspace: { enabled: true, decisionOnly: true }, ...patch },
} }, 'W', true)
const forbidden = /private-|workflows_(?!decision)|worktree|subagent|child|descendant|ticket|awaiting|implementation|nativeStops|nativeExecutions|pendingRelease|assignment|resources|windows|T\/S|taskReference/i
const facts = text => JSON.parse(text.split('Current runtime facts (null means unavailable/unknown, not zero):\n')[1])
function question(id) {
  return { workflowId: 'decisions', decisionId: id, revision: 7,
    value: { question: 'Which format?', status: 'open', pending: true, addressee: { kind: 'user' },
      ticketIds: ['private-binding'], awaitingImplementation: true },
    provenance: { author: { kind: 'agent', principalId: 'agent:root', sessionId: 'root' }, references: ['message:1'], recordedAt: 100 },
  }
}
function fixture() {
  const candidate = question('new')
  candidate.value.options = [{ key: 'md', label: 'Markdown' }]
  candidate.value.recommendation = 'md'
  candidate.recommendationSupport = { status: 'candidate', candidate: { optionKey: 'md', decisionRevision: 7,
    policyEpochId: 'epoch', policyRevision: 4, expiresAt: null } }
  const current = { sessionId: 'root', instance, policy: policy(), authorizationScope: { kind: 'coordinator' },
    ownerDecisionPolicy: { revision: 4, status: 'active', epochId: 'epoch', expiresAt: null, scope: 'new-decisions', reason: null },
    records: { instance, scope: { kind: 'coordinator' }, summary: { pendingUserDecisionCount: 1, awaitingImplementationCount: 3, statusCounts: [] },
      tickets: [], workflows: [], taskReferences: [], decisions: [candidate,
        { ...question('private-agent'), value: { pending: true, addressee: { kind: 'agent' } } },
        { ...question('private-followup'), value: { pending: false, awaitingImplementation: true } },
        { ...question('answered'), value: { pending: false, awaitingImplementation: true, ticketIds: ['private-old'],
          result: { answer: 'Local only', included: ['docs'], excluded: 'publish', source: { kind: 'message', messageId: 'msg' } } } },
      ] },
    contextConclusions: [{ workflowId: 'flow', decisionId: 'retained', ticketIds: ['private-linked'], sourceRevision: 1, source: null, result: 'Keep this answer' }],
    windows: null, resources: [], delegateRegistered: true, nativeStops: [{ itemId: 'private-stop' }],
    pendingRelease: [{ workflowId: 'private-flow', localTicketId: 'private-id', generation: 2 }],
    health: [{ scope: 'windows', status: 'unknown', reason: 'private-failure' }], capabilities: [{ key: 'private-tool' }],
  }
  const feed = new InstrumentConsumption({ readSnapshot: async () => current })
  return { feed, current, candidate, read: () => feed.readForConsumption(identity) }
}

test('a narrow decision snapshot does not carry Team guidance or admit a member or unknown role', async () => {
  const { current, read, feed } = fixture()
  current.team = { role: 'lead', used: 2, delivery: { rows: [] } }
  current.teamToken = 'private-team-proof'
  current.ticketCloseout = [{ workflowId: 'private-flow', localTicketId: 'private-id', generation: 2 }]
  const lead = await read()
  assert.match(lead.text, /workflows_decision/)
  assert.doesNotMatch(lead.text, /team|lead|ticketCloseout/i)
  assert.doesNotMatch(lead.actionKey, /team|ticketCloseout/i)
  for (const role of ['member', 'unknown']) {
    current.team = { role }
    assert.equal((await read()).text, null)
    assert.equal(feed.prepared(identity), null)
  }
})

test('decision-only owner receives questions, scoped answers, preference and exact actionable support only', async () => {
  const { read, current, candidate } = fixture()
  const before = structuredClone(current)
  const { text, freshness, actionKey } = await read()
  assert.equal(freshness, 'current')
  assert.doesNotMatch(text, forbidden)
  assert.doesNotMatch(actionKey, forbidden)
  assert.match(text, /async-decision.*DSH native session messages/s)
  assert.match(text, /workflowId:"decisions"/)
  assert.match(text, /adopt-decision-recommendation/)
  assert.match(text, /revisions.business/)
  assert.match(text, /SAME decisionId/)
  assert.match(text, /Local only.*publish|publish.*Local only/)
  assert.match(text, /Keep this answer/)
  const { records } = facts(text)
  assert.equal(records.summary.pendingUserDecisionCount, 1)
  assert.deepEqual(records.decisions.query, { tool: 'workflows_decision', request: { action: 'read' } })
  const [row] = records.decisions.rows
  assert.equal(row.recommendationSupport.status, 'candidate')
  const { expiresAt: _, ...fields } = candidate.recommendationSupport.candidate
  assert.deepEqual(row.recommendationSupport.candidate, fields)
  assert.match(row.recommendationSupport.notice, /preauthorized this recommended option for this decision.*Not yet adopted/)
  assert.doesNotMatch(text, /ownerDecisionPolicy|expiresAt/)
  assert.deepEqual(row.query, { tool: 'workflows_decision', request: { action: 'read', query: { kind: 'decision',
    target: { workflowId: 'decisions', decisionId: 'new' } } } })
  assert.equal(row.source.author.kind, 'agent')
  assert.deepEqual(records.answers.rows[0].result, current.records.decisions.at(-1).value.result)
  assert.deepEqual(current, before)
})

test('only decision facts affect deduplication; an omitted change and a genuine reply matter', async () => {
  const { current, candidate, read } = fixture()
  const questions = Array.from({ length: 16 }, (_, i) => question('extra-' + i))
  current.records.decisions.push(...questions)
  current.records.summary.pendingUserDecisionCount += questions.length
  const initial = await read()
  const page = facts(initial.text).records.decisions
  assert.ok(page.more && JSON.stringify(page).length <= 1850)
  assert.equal(page.rows[0].decisionId, 'new')
  current.records.decisions.reverse()
  candidate.view = { hidden: true, read: true }
  candidate.value.ticketIds.push('private-next')
  candidate.value.awaitingImplementation = false
  current.records.summary.awaitingImplementationCount--
  current.pendingRelease = []
  current.policy = { ...current.policy, configurationRevision: 12 }
  const unchanged = await read()
  assert.equal(unchanged.text, null)
  assert.equal(unchanged.actionKey, initial.actionKey)
  questions.at(-1).value.context = 'New context outside the page'
  const edited = await read()
  assert.notEqual(edited.actionKey, initial.actionKey)
  assert.notEqual(edited.text, null)
  candidate.value.pending = false
  candidate.value.result = 'Use plain text'
  delete candidate.recommendationSupport
  current.records.summary.pendingUserDecisionCount--
  const replied = await read()
  assert.match(replied.text, /Use plain text/)
  assert.notEqual(replied.actionKey, edited.actionKey)
  current.policy = policy({ pendingDecisions: { interactionMode: 'native-question' } })
  current.ownerDecisionPolicy.status = 'expired'
  const changed = await read()
  assert.match(changed.text, /native-question.*prefer an available native user-question tool/s)
  assert.doesNotMatch(changed.text, /Recommendation support:|ownerDecisionPolicy|expiresAt|preauthorized this recommended option/)
  assert.doesNotMatch(changed.text, forbidden)
})

test('adopted answers preserve the exact selection but not a new permission or an obsolete answer', async () => {
  const { current, candidate, read } = fixture()
  const old = { workflowId: 'decisions', decisionId: 'new', sourceRevision: 6, result: 'obsolete answer', source: null }
  current.contextConclusions.push(old)
  assert.doesNotMatch((await read()).text, /obsolete answer/)
  candidate.revision++
  candidate.value.pending = false
  current.records.summary.pendingUserDecisionCount = 0
  candidate.policySelection = { kind: 'owner-policy', selectedOptionKey: 'md', decisionSourceRevision: 7, authorizedAt: 101,
    policy: { epochId: 'epoch', policyRevision: 4, authorizedBy: { principalId: 'private-operator' } } }
  candidate.recommendationSupport = { status: 'adopted', selection: candidate.policySelection }
  const { text } = await read()
  const records = facts(text).records
  assert.deepEqual(records.decisions, [])
  assert.equal(records.answers.rows[0].policySelection.selectedOptionKey, 'md')
  assert.equal(records.answers.rows[0].result, null)
  assert.doesNotMatch(text, /obsolete answer/)
  assert.doesNotMatch(text, forbidden)
})

test('decision-only record tool still shows existing matters without offering new questions when registration is off', async () => {
  const { read, current, candidate } = fixture()
  // Full workspace, narrow model surface: the runtime projects the tool mode without changing the real feature gate.
  const projected = enabled => ({ ...policy({ workspace: { enabled: true }, tools: { record: 'decisions' },
    pendingDecisions: { enabled } }), decisionOnly: true })
  current.ownerDecisionPolicy.status = 'disabled'
  delete candidate.recommendationSupport
  current.policy = projected(false)
  const closed = await read()
  assert.equal(closed.freshness, 'current')
  assert.match(closed.text, /Do not initiate new decision registration/)
  assert.match(closed.text, /Which format/)
  assert.match(closed.text, /Local only/)
  assert.match(closed.text, /SAME decisionId/)
  assert.match(closed.text, /workflows_decision/)
  assert.doesNotMatch(closed.text, /New question:|New decisions:|adopt-decision-recommendation/)
  assert.doesNotMatch(closed.text, forbidden)
  current.policy = projected(true)
  const enabled = await read()
  assert.match(enabled.text, /New question:/)
  assert.notEqual(enabled.actionKey, closed.actionKey)
})

test('decision-only never falls back to worker or full text for unauthorized or disabled scopes', async () => {
  const { feed, read, current } = fixture()
  await read()
  assert.equal(feed.cachedText({ ...identity, decisionOnly: false }), null)
  current.authorizationScope = { kind: 'assigned', workflowId: 'decisions', ticketIds: ['private-binding'] }
  assert.equal((await read()).text, null)
  assert.equal(feed.prepared(identity), null)
  current.authorizationScope = { kind: 'coordinator' }
  current.policy = policy({ skills: { enabled: false } })
  assert.equal((await read()).text, null)
  current.policy = policy()
  current.sessionId = 'worker'
  current.records.scope = current.authorizationScope = { kind: 'assigned', workflowId: 'decisions', ticketIds: ['private-binding'] }
  const worker = { ...identity, principalId: 'agent:worker', sessionId: 'worker' }
  assert.equal((await feed.readForConsumption(worker)).text, null)
  assert.equal(feed.prepared(worker), null)
  assert.equal((await feed.readForConsumption({ ...worker, decisionOnly: undefined })).text, null)
})

test('decision-only read failure uses only its own recovery entry; stale content is not replayed', async () => {
  const { current } = fixture()
  let down = true
  const feed = new InstrumentConsumption({ readSnapshot: async () => { if (down) throw new Error('private-error'); return current } })
  const cold = await feed.readForConsumption(identity)
  assert.equal(cold.freshness, 'unavailable')
  assert.match(cold.text, /workflows_decision/)
  assert.doesNotMatch(cold.text, forbidden)
  down = false
  const healthy = await feed.readForConsumption(identity)
  down = true
  const stale = await feed.readForConsumption(identity)
  assert.equal(stale.freshness, 'stale')
  assert.equal(feed.cachedText(identity), null)
  assert.equal(stale.text, feed.degraded(identity, 'snapshot-read-failed'))
  assert.doesNotMatch(stale.text, forbidden)
  assert.doesNotMatch(stale.text, /Which format|Keep this answer/)
  down = false
  assert.equal((await feed.readForConsumption(identity)).text, healthy.text)
  current.health.push({ scope: 'records', status: 'unknown', reason: 'private-diagnostic' })
  const degraded = await feed.readForConsumption(identity)
  assert.equal(degraded.freshness, 'stale')
  assert.equal(facts(degraded.text).records, null)
  assert.doesNotMatch(degraded.text, /Which format|Keep this answer/)
  assert.doesNotMatch(degraded.text, forbidden)
})
