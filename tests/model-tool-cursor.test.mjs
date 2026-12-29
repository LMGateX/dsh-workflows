import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mountedFixture, operator, policy, signal } from './fixtures/runtime-host.mjs'

const recommendation = 'workflows_recommendation'
const value = result => { assert.notEqual(result.isError, true, result.error?.message); return result.value }

test('recommendation pages follow the exact source version without disclosing management data or accepting stale continuation', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const initial = await f.runtime.readOwnerDecisionPolicy(operator, 'root', signal())
  await f.runtime.saveOwnerDecisionPolicy(operator, 'root', { operationId: 'enable', expectedRevision: 0,
    expectedScope: initial.instance, action: 'enable', durationMs: null }, signal())
  let revision = 1, reads = 0
  f.mounted.ports.readDeliverySource = async () => {
    reads++
    return { root: '/fixture', text: JSON.stringify({ revision, decisions: [] }) }
  }
  const ids = []
  for (let i = 0; i < 5; i++) {
    const workflowId = 'flow-' + i
    ids.push(workflowId)
    await f.documentMapping({ action: 'map', kind: 'decisions', operationId: 'bind-' + i, expectedRevision: i,
      mapping: { workflowId, source: 'private-' + i + '.yaml' } })
  }
  const invoke = (request, agent = f.root) => f.execute(recommendation, { request }, agent)
  const before = reads
  assert.equal((await invoke({ action: 'prepare', offset: 4 })).isError, true)
  assert.equal(reads, before, 'malformed requests must not read a document')
  const first = value(await invoke({ action: 'prepare' }))
  assert.deepEqual(first.next, { action: 'prepare', offset: 4, version: first.next.version })
  assert.equal((await invoke(first.next, f.child)).isError, true)
  const second = value(await invoke(first.next))
  assert.equal(second.next, null)
  const offers = [...first.recommendations, ...second.recommendations]
  assert.deepEqual(offers.map(row => row.workflowId).sort(), ids)
  for (const row of offers) assert.match(row.challenge, /^[a-f0-9]{32}$/)
  assert.doesNotMatch(JSON.stringify([first, second]), /private-|sources|configuration|locator|ownerDecisionPolicy/)
  revision++
  const stale = await invoke(first.next)
  assert.equal(stale.isError, true)
  assert.doesNotMatch(JSON.stringify(stale.content), /private-|challenge/)
  assert.notEqual(value(await invoke({ action: 'prepare' })).next.version, first.next.version)
})
