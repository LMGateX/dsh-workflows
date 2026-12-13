import assert from 'node:assert/strict'
import { test } from 'node:test'
import { SessionInstruments } from '../lib/controls/index.js'
import { definition, denied, instrumentFixture } from './fixtures/instrument-fixture.mjs'

test('a selected workflow read does not consult the owner decision policy', async () => {
  const f = await instrumentFixture()
  await f.apply('put-workflow', { value: definition })
  let policyReads = 0
  const instruments = new SessionInstruments(f.controls, f.storage, f.authority, () => 12345, {
    async read() { policyReads++; throw new Error('unrelated policy is unavailable') },
  })
  const result = await instruments.readModelCurrent('A', 'A', 'workflow')
  assert.equal(policyReads, 0, 'workflow reads must not contact the decision policy source')
  assert.deepEqual(result.workflows.map(row => [row.workflowId, row.revision, row.value.title]), [['flow', 1, '自由任务']])
  assert.equal(Object.hasOwn(result, 'summary'), false)
  assert.equal(Object.hasOwn(result, 'decisions'), false)
})

test('assigned model status-count and pending-release cuts use only authorized ticket facts', async () => {
  const f = await instrumentFixture()
  const workflow = structuredClone(definition)
  workflow.axes[0].statuses[1].terminal = true
  await f.apply('put-workflow', { value: workflow })
  await f.apply('put-workflow', { workflowId: 'other', value: definition })
  await f.apply('put-ticket', { localTicketId: 'T1', value: { title: 'Assigned', statuses: { delivery: ['repair'] } } })
  await f.apply('put-ticket', { localTicketId: 'T2', value: { title: 'Outside assignment', statuses: { delivery: ['partial'] } } })
  await f.apply('put-task-reference', { localTicketId: 'R1', value: { source: { kind: 'unverified' }, locator: 'task:visible' } })
  await f.apply('put-task-reference', { localTicketId: 'R2', value: { source: { kind: 'unverified' }, locator: 'task:inaccessible' } })
  f.scopes.set('child', { kind: 'assigned', workflowId: 'flow', ticketIds: ['T1', 'R1'] })
  let policyReads = 0
  const instruments = new SessionInstruments(f.controls, f.storage, f.authority, () => 12345, {
    async read() { policyReads++; throw new Error('unrelated policy is unavailable') },
  })
  const select = (selection) => instruments.readModelCurrent('child', 'child', selection)
  const counts = await select('status-count')
  assert.deepEqual(counts.scope, { kind: 'assigned', workflowId: 'flow', ticketIds: ['T1', 'R1'] })
  assert.deepEqual([counts.revision, counts.businessRevision, counts.viewerRevision], [6, 6, 0])
  assert.deepEqual(counts.statusCounts.map(row => [row.workflowId, row.axisKey, row.unreported, row.statuses.map(s => [s.statusKey, s.count])]), [
    ['flow', 'delivery', 0, [['partial', 0], ['repair', 1]]],
    ['flow', 'qualities', 1, [['review', 0], ['experiment', 0]]],
  ])
  const release = await select('pending-release')
  assert.deepEqual(release.workflows.map(row => row.workflowId), ['flow'])
  assert.equal(release.workflows[0].value.axes[0].statuses[1].terminal, true)
  assert.deepEqual(release.tickets.map(row => [row.localTicketId, row.value.statuses.delivery]), [['T1', ['repair']]])
  assert.equal(Object.hasOwn(release, 'statusCounts'), false)
  assert.deepEqual((await select('ticket')).tickets.map(row => row.localTicketId), ['T1'])
  assert.deepEqual((await select('task-reference')).taskReferences.map(row => row.value.locator), ['task:visible'])
  f.revoked.add('child')
  await assert.rejects(select('ticket'), error => error === denied)
  assert.equal(policyReads, 0)
})

test('selected decisions keep separate viewer and registration evidence and a persisted adoption during policy failure', async () => {
  const f = await instrumentFixture()
  await f.apply('put-workflow', { value: definition })
  for (const id of ['T1', 'T2']) await f.apply('put-task-reference', { localTicketId: id, value: { source: { kind: 'unverified' }, locator: `task:${id}` } })
  let reads = 0, failedPolicy = false, now = 12345
  const epoch = { epochId: 'verified-epoch', policyRevision: 1, scope: 'new-decisions', enabledAt: 12000, expiresAt: null, authorizedBy: { kind: 'user', principalId: 'user', sessionId: null } }
  const instruments = new SessionInstruments(f.controls, f.storage, f.authority, () => now, {
    async read() { reads++; if (failedPolicy) throw new Error('owner policy failed'); return { revision: 1, enabled: true, epoch } },
  })
  const question = { question: 'Choose delivery', status: 'open', pending: true, addressee: { kind: 'user', principalId: 'user' }, options: [{ key: 'A', label: 'Choose A' }], recommendation: 'A' }
  const apply = async (action, fields) => instruments.apply('A', 'A', await f.command(action, fields))
  await apply('put-decision', { decisionId: 'visible', value: { ...question, ticketIds: ['T1'] }, references: ['source:question'] })
  await f.apply('put-decision', { decisionId: 'outside', value: { ...question, ticketIds: ['T2'] } })
  await f.apply('set-decision-view', { decisionId: 'visible', value: { read: true, hidden: true } }, 'child', 'child')
  reads = 0
  const read = () => instruments.readModelCurrent('child', 'child', 'decision')
  const snapshot = await read()
  assert.equal(reads, 1)
  assert.deepEqual(snapshot.decisions.map(row => row.decisionId), ['visible'])
  let row = snapshot.decisions[0]
  assert.deepEqual([snapshot.revision, snapshot.businessRevision, snapshot.viewerRevision, row.revision], [6, 5, 1, 4])
  assert.deepEqual(row.view, { read: true, hidden: true })
  assert.deepEqual(row.registration, { revision: 4, recordedAt: 12345 })
  assert.deepEqual(row.recommendationSupport, { status: 'candidate', candidate: { optionKey: 'A', decisionRevision: 4, policyEpochId: 'verified-epoch', policyRevision: 1, expiresAt: null } })
  now = 20000
  await apply('adopt-decision-recommendation', { decisionId: 'visible', references: ['source:adoption'], value: { optionKey: 'A', decisionRevision: 4, policyEpochId: 'verified-epoch', policyRevision: 1 } })
  failedPolicy = true
  reads = 0
  row = (await read()).decisions[0]
  assert.equal(reads, 1)
  assert.deepEqual(row.registration, { revision: 4, recordedAt: 12345 })
  assert.equal(row.updatedAt, 20000)
  assert.deepEqual(row.provenance.references, ['source:question', 'source:adoption'])
  assert.equal(row.value.pending, false)
  assert.equal(row.recommendationSupport.status, 'adopted')
  assert.equal(row.recommendationSupport.selection.selectedOptionKey, 'A')
  const full = await instruments.readCurrent('child', 'child')
  assert.deepEqual(full.decisions, [row])
  assert.equal(full.summary.pendingDecisionCount, 0)
  assert.equal(reads, 2, 'the full snapshot still reads owner policy')
})

for (const selection of ['decision', 'overview']) test(`a cancelled model ${selection} read does not return a late policy result`, async () => {
  const f = await instrumentFixture()
  await f.apply('put-workflow', { value: definition })
  await f.apply('put-decision', { decisionId: 'D', value: { question: 'Choose delivery', status: 'open' } })
  const entered = Promise.withResolvers(), release = Promise.withResolvers()
  const instruments = new SessionInstruments(f.controls, f.storage, f.authority, () => 12345, {
    async read(_instance, signal) {
      entered.resolve(signal)
      await release.promise
      return { revision: 0, enabled: false, epoch: null }
    },
  })
  const abort = new AbortController()
  const reason = new Error('cancelled by caller')
  const pending = selection === 'overview' ? instruments.readCurrent('A', 'A', abort.signal)
    : instruments.readModelCurrent('A', 'A', selection, abort.signal)
  const signal = await Promise.race([entered.promise, pending])
  abort.abort(reason)
  release.resolve()
  await assert.rejects(pending, error => error === reason)
  assert.equal(signal, abort.signal)
})
