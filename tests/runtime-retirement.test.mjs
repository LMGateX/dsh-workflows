import assert from 'node:assert/strict'
import { test } from 'node:test'
import { caller, core, fixture, operator, policy, seedLegacyHistory, signal } from './fixtures/runtime-host.mjs'

test('only the agent paginates offers; user inspection neither opens the receipt store nor adopts', async t => {
  const f = await fixture(t, { initialPolicy: policy(), now: () => 1000 })
  const { instance } = await f.runtime.readOwnerDecisionPolicy(operator, 'root', signal())
  await f.runtime.saveOwnerDecisionPolicy(operator, 'root', { action: 'enable', operationId: 'open',
    expectedRevision: 0, expectedScope: instance, durationMs: 10000 }, signal())
  f.ports.readDeliverySource = async () => ({ root: '/fixture', text: '## decisions\n```yaml\nrevision: 1\ndecisions: []\n```' })
  const run = (who, request) => f.runtime.deliveryMap(who, 'root', { kind: 'decisions', ...request }, signal())
  const map = { action: 'map', operationId: 'bind', expectedRevision: 0,
    mapping: { workflowId: 'flow', source: 'decisions.md', section: 'decisions' } }
  await run(operator, map)
  for (let i = 1; i <= 4; i++) await run(operator, { action: 'map', operationId: `bind-${i}`, expectedRevision: i,
    mapping: { workflowId: `flow-${i}`, source: `private-${i}.md`, section: 'decisions' } })
  const page = await run(operator, { action: 'mapped' })
  assert.equal(page.sources[0].status, 'current')
  assert.ok(!('recommendations' in page))
  assert.equal([...f.units.keys()].some(name => name.startsWith('decision_receipts_')), false)
  await assert.rejects(run(operator, { action: 'adopt' }), { code: 'access-denied' })
  await assert.rejects(run(caller('old-child'), map), { code: 'access-denied' })
  const bindings = await run(caller('root'), { action: 'mapped' })
  assert.equal(bindings.sources[0].mapping.source, 'decisions.md')
  assert.ok(!('recommendations' in bindings))
  assert.equal([...f.units.keys()].some(name => name.startsWith('decision_receipts_')), false)
  const offer = await run(caller('root'), { action: 'prepare' })
  assert.deepEqual(Object.keys(offer).sort(), ['next', 'recommendations'])
  assert.deepEqual(offer.recommendations.map(row => row.workflowId), ['flow', 'flow-1', 'flow-2', 'flow-3'])
  assert.deepEqual(offer.next, { action: 'prepare', offset: 4, version: page.version })
  const last = await run(caller('root'), offer.next)
  assert.deepEqual(last.recommendations.map(row => row.workflowId), ['flow-4'])
  assert.equal(last.next, null)
  assert.doesNotMatch(JSON.stringify([offer, last]), /configuration|private-|decisions[.]md|sources|readAt/)
  await run(operator, { action: 'unmap', operationId: 'detach', workflowId: 'flow-4', expectedRevision: 5 })
  await assert.rejects(run(caller('root'), offer.next), { code: 'revision-conflict' })
})

test('policy, native events and observation do not seed or backfill the retained history', async t => {
  const f = await fixture(t, { initialPolicy: policy() })
  await f.created(f.agents.get('old-child'))
  await f.runtime.readSession(operator, 'root', signal())
  await f.runtime.preStep(caller('root'), signal())
  const page = await f.runtime.historyAction(operator, 'root', { action: 'query', query: {} }, signal())
  assert.deepEqual(page.rows, [])
  await assert.rejects(f.runtime.historyAction(operator, 'root', { action: 'set-context', kind: 'workflow', recordId: 'flow', included: true }, signal()), { code: 'invalid-input' })
})

test('reopen and native events preserve old execution and Team evidence without re-admission or relinking', async t => {
  const f = await fixture(t, { initialPolicy: policy(), known: true })
  const controls = new core.WorkspaceControls(f.controlsStorage, f.ports.authority)
  let legacy
  new core.SessionWindows(controls, f.windowStorage, {
    async resolveAccess() { return { author: operator, scope: { kind: 'coordinator' } } },
  }, { runtimeId: 'old', capability: 'cooperative', bindProgram(port) { legacy = port } })
  const { token } = await legacy.reserveExecution(operator.principalId, 'root', { operationId: 'old-start',
    executionId: 'old-child', workflowId: 'old-flow', localTicketId: 'old-task' })
  const bindings = [{ ...token, sessionId: 'old-child', parentSessionId: 'root', runtimeId: 'old', released: false }]
  const teamLinks = [{ instrumentInstanceId: token.instrumentInstanceId, rootSessionId: 'root', taskId: 'board-task',
    linkId: 'old-link', workflowId: 'old-flow', localTicketId: 'old-task', report: { revision: 1, taskRevision: 1,
      modeEpoch: 1, authorSessionId: 'old-child', value: { state: 'progress', summary: 'old-private-report' } } }]
  const store = f.units.get('runtime_bindings')
  assert.equal(await store.compareAndSwap(0, { schemaVersion: 1, revision: 1, assignments: [], bindings, teamLinks }), true)
  const child = f.agents.get('old-child')
  child.status = 'running'
  f.nativeLive.add(child.id)
  await f.reopen()
  await f.event(child, 'subagent-start', { local: true, runId: 'new', provider: 'spawn' })
  const snapshot = await f.runtime.readSession(operator, 'root', signal())
  assert.equal(snapshot.windows.S.used, 1)
  assert.equal(snapshot.nativeExecutions[0].runId, 'new')
  assert.doesNotMatch(JSON.stringify(snapshot.nativeExecutions), /old-flow|old-task/)
  assert.doesNotMatch(JSON.stringify(snapshot), /board-task|old-private-report/)
  await f.event(child, 'agent-disposed')
  const persisted = await store.read()
  assert.deepEqual(persisted.bindings, bindings)
  assert.deepEqual(persisted.teamLinks, teamLinks)
  const windows = await f.windowStorage.read(token.instrumentInstanceId)
  assert.deepEqual(windows.executions.map(row => [row.runtimeId, row.state]), [['old', 'reserved']])
})

test('retained identity is available by explicit user history only, never on a dashboard or automatic step', async t => {
  const f = await fixture(t, { initialPolicy: policy(undefined, { display: { inputSummary: true } }) })
  await f.apply('put-workflow', { value: { title: 'retired-title', axes: [] } })
  await f.apply('put-task-reference', { localTicketId: 'old', value: { locator: 'retired-location', source: { kind: 'unverified' } } })
  await seedLegacyHistory(f)
  await f.reopen()
  for (const method of ['readSession', 'readObservedSession', 'readInputProgress']) {
    const view = await f.runtime[method](operator, 'root', signal())
    assert.deepEqual(view.records.workflows, [])
    assert.equal(view.records.summary.totalTaskReferences, 0)
    assert.doesNotMatch(JSON.stringify(view), /retired-title|retired-location/)
  }
  const messages = await f.runtime.preStep(caller('root'), signal())
  assert.match(JSON.stringify(messages), /Current runtime facts/)
  assert.doesNotMatch(JSON.stringify(messages), /retired-title|retired-location/)
  const query = { action: 'query', query: { kind: 'task-reference' } }
  const page = await f.runtime.historyAction(operator, 'root', query, signal())
  assert.equal(page.rows.length, 1)
  const request = { action: 'detail', historyIds: [page.rows[0].historyId] }
  const detail = await f.runtime.historyAction(operator, 'root', request, signal())
  assert.equal(detail.rows[0].snapshot.locator, 'retired-location')
  await assert.rejects(f.runtime.historyAction(caller('root'), 'root', request, signal()), { code: 'access-denied' })
})

test('Team mode blocks a new recommendation epoch but not old receipts, inspection or closing', async t => {
  const f = await fixture(t, { initialPolicy: policy(), now: () => 1000 })
  const read = () => f.runtime.readOwnerDecisionPolicy(operator, 'root', signal())
  const save = request => f.runtime.saveOwnerDecisionPolicy(operator, 'root', request, signal())
  const { instance } = await read()
  const enable = { action: 'enable', operationId: 'one', expectedRevision: 0, expectedScope: instance, durationMs: 10000 }
  const first = await save(enable)
  f.ports.teamState = () => ({ summary: { role: 'lead', used: null }, token: 'team' })
  await assert.rejects(save({ ...enable, operationId: 'two', expectedRevision: 1 }), { code: 'access-denied' })
  assert.equal((await save(enable)).replayed, true)
  assert.deepEqual((await read()).saved, first.snapshot.saved)
  await save({ action: 'disable', operationId: 'close', expectedRevision: 1, expectedScope: instance })
  assert.equal((await read()).saved.enabled, false)
})
