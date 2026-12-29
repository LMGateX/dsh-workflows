import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bindTasks, seedLegacyHistory, fixture, mountedFixture, caller, operator, actualAgent, signal, policy } from './fixtures/runtime-host.mjs'

const workflow = { title: 'Cooperation', axes: [] }
const ref = (label = 'Source task') => ({ source: { kind: 'unverified' }, locator: 'fixture', label })

const ready = t => fixture(t, { initialPolicy: policy(), known: true })
async function withHistory(t) {
  const f = await ready(t)
  await f.apply('put-workflow', { value: workflow })
  return f
}

async function child(f, id, parent) {
  await f.created(actualAgent(id, { parent, managed: true }))
}

test('a child never gets a snapshot or sibling outcome through retained grants', async t => {
  const f = await ready(t)
  await child(f, 'sibling', 'root')
  await f.grants.compareAndSwap(0, { schemaVersion: 1, revision: 1, grants: [{ sessionId: 'sibling', enabled: true }] })
  f.stop({ itemId: 'stop:sibling', sessionId: 'sibling', turn: 1, outcome: 'error', cancelCause: null, diagnostic: 'private sibling body', evidence: null, observed: 'private sibling body' })
  const owner = await f.read()
  assert.deepEqual(owner.policyGrants.grants, [])
  assert.equal(owner.nativeStops[0].diagnostic, 'private sibling body')
  await assert.rejects(f.read('old-child', caller('old-child')), { code: 'access-denied' })
  assert.deepEqual(await f.runtime.preStep(caller('old-child'), signal()), [])
})

test('a child receives no private task hints with or without verifiable lineage', async t => {
  const f = await ready(t)
  await bindTasks(f, 'flow', ['PRIVATE-task-handle'])
  const first = await f.runtime.preStep(caller('old-child'), signal(), [], '1:1')
  assert.deepEqual(first, [])
  f.ports.authority.resolveSession = async () => { throw new Error('current lineage unavailable') }
  const failed = await f.runtime.preStep(caller('old-child'), signal(), [], '2:1')
  assert.deepEqual(failed, [], 'an unprovable worker scope emits neither private content nor an automatic diagnostic')
})

const reference = (label = 'Source task') => ({ source: { kind: 'external', instance: 'tracker', project: 'project', taskId: '42' }, locator: 'https://tracker.invalid/project/42', label })

test('mounted record rejects identity and progress writes without changing the business revision', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  await bindTasks(f, 'flow', ['R'])
  const read = () => f.runtime.readSession(operator, 'root', signal())
  assert.equal((await read()).records.businessRevision, 0)
  for (const agent of [f.root, f.child]) for (const command of [
    { action: 'put-workflow', value: { title: 'References', axes: [] } },
    { action: 'put-task-reference', localTicketId: 'R', value: reference() },
    { action: 'set-task-progress', localTicketId: 'R', value: { status: 'blocked' } },
  ]) {
    const rejected = await f.execute('workflows_record', { request: { action: 'apply', command: {
      workflowId: 'flow', operationId: 'retired-' + command.action, expectedRevision: 0, ...command,
    } } }, agent)
    assert.equal(rejected.isError, true, command.action)
  }
  const current = await read()
  assert.equal(current.records.businessRevision, 0)
  assert.deepEqual(current.records.taskReferences, [])
  assert.equal(current.windows.T, undefined)
})

test('user history pagination and detail remain owner-bound; models cannot use these identifiers', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  let revision = 0
  const seed = command => f.runtime.seedLegacyIdentity(caller('root'), 'root', {
    operationId: 'reference-' + revision, expectedRevision: revision++, workflowId: 'flow', ...command,
  }, signal())
  await seed({ action: 'put-workflow', value: { title: 'References', axes: [] } })
  for (const localTicketId of ['A', 'B']) {
    await seed({ action: 'put-task-reference', localTicketId, value: { ...reference(), source: { ...reference().source, taskId: localTicketId } } })
  }
  await bindTasks(f, 'flow', ['A', 'B'])
  await seedLegacyHistory(f)
  const request = (who, id, input) => f.runtime.historyAction(who, id, input, signal())
  const query = { kind: 'task-reference', limit: 1 }
  const first = await request(operator, 'root', { action: 'query', query })
  assert.ok(first.nextCursor)
  const next = { action: 'query', query: { ...query, cursor: first.nextCursor } }
  const second = await request(operator, 'root', next)
  assert.equal(second.nextCursor, null)
  const historyIds = [first.rows[0].historyId, second.rows[0].historyId]
  const detail = { action: 'detail', historyIds }
  const result = await request(operator, 'root', detail)
  assert.deepEqual(result.rows.map(row => row.snapshot.source.taskId), ['A', 'B'])
  const other = actualAgent('other')
  f.agents.set(other.id, other)
  await f.runtime.created(caller(other.id), signal(), other)
  await assert.rejects(request(operator, other.id, next), /history cursor scope/)
  const foreign = await request(operator, other.id, detail)
  assert.deepEqual(foreign.rows, [])
  assert.deepEqual(foreign.missingHistoryIds, historyIds)
  for (const agent of [f.root, f.child]) for (const input of [detail, next]) {
    await assert.rejects(request(caller(agent.id), agent.id, input), { code: 'access-denied' })
    const rejected = await f.execute('workflows_history', { request: input }, agent)
    assert.equal(rejected.error.info.code, 'UNKNOWN_TOOL')
  }
})

test('reference source cleanup suppresses old captures across compact and reopen without deleting the current reference', async t => {
  const f = await withHistory(t)
  await f.apply('put-task-reference', { localTicketId: 'R', value: { ...reference(), locator: 'PRIVATE-old-reference-marker' } })
  await f.apply('put-task-reference', { localTicketId: 'R', value: { ...reference(), locator: 'current-reference-pointer' } })
  await seedLegacyHistory(f)
  const before = await f.read(), expectedRevision = before.records.revision
  const input = { action: 'purge-source', domain: 'records', request: { operationId: 'cleanup-reference', expectedRevision, throughRevision: expectedRevision, targets: [{ kind: 'task-reference', workflowId: 'flow', localTicketId: 'R' }] } }
  const result = await f.runtime.historyAction(operator, 'root', input, signal())
  assert.equal(result.sourceRecordsDeleted, true)
  assert.equal(result.nativeConversationDeleted, false)
  assert.equal((await f.runtime.legacySnapshot(operator, 'root')).taskReferences[0].value.locator, 'current-reference-pointer')
  const compact = await f.runtime.historyAction(operator, 'root', { action: 'compact-source', domain: 'records', request: { operationId: 'compact-reference', expectedRevision: (await f.read()).records.revision } }, signal())
  assert.equal(compact.nativeConversationDeleted, false)
  await f.reopen()
  assert.deepEqual((await f.read()).records.taskReferences, [])
  const after = await f.runtime.legacySnapshot(operator, 'root')
  assert.equal(after.taskReferences[0].history.length, 1)
  assert.equal(after.taskReferences[0].value.locator, 'current-reference-pointer')
  const page = await f.runtime.historyAction(operator, 'root', { action: 'query', query: { kind: 'task-reference' } }, signal())
  const detail = await f.runtime.historyAction(operator, 'root', { action: 'detail', historyIds: page.rows.map(row => row.historyId) }, signal())
  assert.doesNotMatch(JSON.stringify(detail), /PRIVATE-old-reference-marker/)
  assert.match(JSON.stringify(detail), /current-reference-pointer/)
  assert.equal((await f.runtime.historyAction(operator, 'root', input, signal())).replayed, true)
})

test('T injection exposes only a configured reference value and never restores excluded identities', async t => {
  const initialPolicy = { ...policy(), policyVersion: 2, workspaceOverrides: { W: { windows: { injectT: true } } } }
  const f = await fixture(t, { initialPolicy, known: true })
  await f.apply('put-workflow', { value: { title: 'Required-group', axes: [] } })
  for (const id of ['Included', 'Excluded']) await f.apply('put-task-reference', { localTicketId: id, value: ref(id + '-identity') })
  const history = await seedLegacyHistory(f)
  const source = { kind: 'authored', domain: 'history-actions', author: operator, recordedAt: null, coverage: 'recorded-history' }
  await history.apply({ action: 'set-context', kind: 'task-reference', recordId: JSON.stringify(['flow', 'Excluded']), included: false }, source)
  await history.apply({ action: 'set-context', kind: 'workflow', recordId: 'flow', included: false }, source)
  const prior = await history.activeContext()
  assert.deepEqual(prior.filter(row => row.kind === 'task-reference').map(row => row.recordId), [JSON.stringify(['flow', 'Included'])])
  const message = await f.runtime.preStep(caller('root'), signal(), [], '1:1')
  const text = message[0].content.find(row => row.type === 'text').text
  const facts = JSON.parse(text.split('Current runtime facts (null means unavailable/unknown, not zero):\n')[1])
  assert.equal(facts.records.taskReferences, undefined)
  assert.equal(facts.records.workflows, undefined)
  assert.equal(facts.references.T, 2)
  assert.equal(facts.windows.T, undefined)
  assert.doesNotMatch(text, /Included-identity|Excluded-identity|Required-group|window-ticket|pending-release/)
  await f.save({ ...policy(), policyVersion: 2 })
  const [hidden] = await f.runtime.preStep(caller('root'), signal(), [], '2:1')
  const after = JSON.parse(hidden.content[0].text.split('Current runtime facts (null means unavailable/unknown, not zero):\n')[1])
  assert.equal(after.records.taskReferences, undefined)
  assert.equal(after.references.T, undefined)
  assert.deepEqual(await history.activeContext(), prior)
  assert.equal(after.windows.T, undefined)
})

test('mounted user mapping keeps same-number batch handles distinct without registering either task', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const workflowId = 'flow'
  const sources = new Map()
  f.runtimePorts.readDeliverySource = async (_, path) => ({ root: '/fixture', text: sources.get(path) })
  for (const [expectedRevision, batch] of ['B07', 'B08'].entries()) {
    const source = `plans/${batch}/delivery.md`
    const doc = { revision: 1, batch, nodes: [{ node: 'D20', stage: 'ready' }] }
    sources.set(source, ['## delivery', '```json', JSON.stringify(doc), '```'].join('\n'))
    await f.documentMapping({ kind: 'delivery', action: 'map', expectedRevision, operationId: 'map-' + batch,
      mapping: { workflowId, batch, source, section: 'delivery', rows: 'nodes', key: ['batch', 'node'],
        display: { stage: 'stage' }, occupancy: { idle: ['ready'] } },
    })
  }
  const view = await f.runtime.readSession(operator, 'root', signal())
  assert.deepEqual(view.deliveryMap.rows.map(row => row.localTicketId), ['B07/D20', 'B08/D20'])
  assert.equal(view.records.businessRevision, 0)
  assert.deepEqual(view.records.taskReferences, [])
  assert.equal(view.windows.T, undefined)
  for (const id of ['D20', 'B07/D20', 'B08/D20']) {
    const result = await f.execute('workflows_assign', { request: { sessionId: 'child', workflowId, ticketIds: [id] } })
    assert.equal(result.error.info.code, 'UNKNOWN_TOOL')
  }
  assert.equal((await f.runtime.readSession(operator, 'child', signal())).deliveryMap, undefined)
})
