import assert from 'node:assert/strict'
import { sources, text } from './consumption-agent.mjs'
import { initialize, offersResponsibility, readUnregistered, responsibilityTarget } from './delivery.mjs'
import { bindArticles } from './delivery-document.mjs'
import { leadSession, offline } from './delivery-agent.mjs'

const list = { action: 'list' }
const grants = { lead: ['facts', 'link', 'report', 'inboxBody', 'inboxUpdate'], member: [], operator: ['facts', 'link', 'report'] }

async function observe(ctx, preset, rpc, { agent, call, child, turn, requests, summaries }) {
  await turn()
  await bindArticles(agent, call, { count: 5 })
  const { deliveryMap } = await readUnregistered(ctx, agent.id)
  assert.equal(deliveryMap.used, 5)
  const { leadRef, workspaceId, policyRevision } = await rpc(agent.id, 'deliverySettings')
  const grant = (level, expectedGrantRevision) => rpc(agent.id, 'configureDelivery', { workspaceId, expectedPolicyRevision: policyRevision, confirmed: true, enabled: true, level,
    operationId: 'grant-' + level, expectedGrantRevision, leadRef, grants })
  const facts = request => call('workflows_responsibility', request)
  await grant('L0', 0)
  const entries = []
  for (let n = 1; n <= 5; n++) entries.push(...await child('writer-' + n, 'Report ' + n, false))
  const record = request => rpc(agent.id, 'responsibility', request)
  const initial = await record(list)
  assert.equal(initial.rows.length, 5)
  for (let n = 1; n <= 5; n++) {
    const row = initial.rows.find(row => row.handle.localTicketId === 'C09/D0' + n)
    const { memberRef } = initial.members.find(member => member.name === 'writer-' + n)
    const target = { ...responsibilityTarget(row), slot: 'owner' }
    await record({ ...target, action: 'link', operationId: 'bind-' + n, expectedRevision: 0, value: { role: 'owner',
      memberRef, delegationVersion: '1', delegationRef: 'assignment-' + n, scopeRef: 'chapter' } })
    await record({ ...target, action: 'report', operationId: 'gap-' + n, expectedRevision: 1,
      expectedExceptionRevision: 0, exceptionId: 'missing-' + n, observation: 'gap', actionRef: 'edit-' + n,
      causeRef: 'source-' + n, consumerRef: memberRef, assertionRef: 'page-' + n, evidenceRef: 'proof-' + n })
  }
  const { items } = await call('workflows_inbox', list)
  assert.deepEqual(items.map(item => item.messageId), entries.map(event => event.data.id))
  const changes = items.map(({ itemId, version, stateRevision }) => ({ itemId, version, expectedStateRevision: stateRevision, to: 'done' }))
  const saved = await call('workflows_inbox', { action: 'update', operationId: 'archive', changes })
  assert.deepEqual(saved.results.map(r => r.status), Array(10).fill('applied'))
  assert.deepEqual((await call('workflows_inbox', list)).items, [])
  const pending = async () => (await facts(list)).rows.flatMap(row => row.exceptions.map(e => [e.exceptionId, e.revision, e.status])).sort()
  const before = await pending()
  assert.deepEqual(before, Array.from({ length: 5 }, (_, i) => ['missing-' + (i + 1), 1, 'no-return']))
  const hints = request => sources(request, 'workflows-delivery').filter(m => m.source.form === 'reminder')
  assert.equal(requests.flatMap(hints).length, 0)
  await grant('L1', 1)
  const offset = agent.session.ownEvents().length
  const start = requests.length
  await child('reader', 'Independent note', false)
  await child('editor', 'Independent correction', false)
  const work = requests.slice(start)
  assert.equal(work.length, 4)
  const positions = agent.session.ownEvents().slice(offset).filter(e => e.type === 'step/start')
    .map(({ data }) => [data.turn, data.step])
  assert.equal(positions.length, 4)
  assert.equal(new Set(positions.map(([turn]) => turn)).size, 4)
  const offered = work.map(request => offersResponsibility(request, preset))
  const seen = new Set()
  const batches = work.map(request => {
    const fresh = hints(request).filter(m => !seen.has(m.id))
    assert(fresh.length <= 1)
    if (!fresh.length) return []
    assert(fresh[0].id)
    seen.add(fresh[0].id)
    const message = text(fresh[0])
    const ids = [...message.matchAll(/articles[/]C09[/]D0([1-5]):/g)].map(m => Number(m[1]))
    assert(message.includes('total=5 omitted=' + (5 - ids.length)))
    assert(message.includes('workflows_responsibility'))
    return ids
  })
  assert.deepEqual(await pending(), before)
  return { batches, positions, offered, summaries: summaries.length, bytes: work.map(request => Buffer.byteLength(JSON.stringify(request.messages))) }
}

export async function exercise(ctx, { install }, load) {
  const peer = await offline(ctx, load)
  const rpc = await initialize(ctx, install)
  const results = {}
  for (const preset of ['standard', 'ptc']) {
    await leadSession(ctx, peer, preset, undefined, async session => {
      results[preset] = await observe(ctx, preset, rpc, session)
    })
  }
  return results
}
