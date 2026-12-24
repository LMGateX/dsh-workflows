import assert from 'node:assert/strict'
import { initialize } from './delivery.mjs'
import { leadSession, offline, originalInboxValue } from './delivery-agent.mjs'
import { paused } from './delivery-interleaved.mjs'
import { enable, send } from './delivery-takeover.mjs'
import { program, text } from './consumption-agent.mjs'

const exact = ({ itemId, version }) => ({ itemId, version })

const hints = request => request.messages.filter(m => m.source?.kind === 'workflows-delivery'
  && m.source.form === 'reminder' && text(m).startsWith('Inbox facts')).map(text)

async function check(ctx, peer, preset, { agent, turn, requests }) {
  async function inbox(request) {
    const start = agent.session.seq
    const [, response] = await turn(preset === 'ptc'
      ? program(`inspect(JSON.stringify(await tools.workflows_inbox(${JSON.stringify({ request })})))`)
      : { name: 'workflows_inbox', args: { request } })
    const result = await originalInboxValue(agent, preset, start, response)
    if (request.action === 'groups') {
      assert.deepEqual(JSON.parse(text(response.messages.findLast(m => m.role === 'tool'))), result)
      assert.doesNotMatch(JSON.stringify(result), /HEAD-A1|WITHDRAW-A2|OTHER-B1/)
    }
    return result
  }
  await turn()
  const rpc = await initialize(ctx)
  const { workspaceId, policyRevision, leadRef } = await rpc(agent.id, 'deliverySettings')
  await rpc(agent.id, 'configureDelivery', { operationId: 'enable-hints', workspaceId, expectedPolicyRevision: policyRevision,
    confirmed: true, expectedGrantRevision: 0, enabled: true, leadRef, level: 'L1',
    grants: { lead: ['facts', 'inboxBody', 'inboxUpdate'], operator: [], member: [] } })
  const a = await paused(ctx, peer.peer, agent, 'standard', 'alpha', 'A1', false)
  try {
    await send(ctx, peer, agent, 'bravo', 'OTHER-B1')
    await a.finish({ name: 'send_message', args: { agent: 'lead', message: 'WITHDRAW-A2' } })
  } finally { await a.dispose() }
  const { items } = await inbox({ action: 'list' })
  assert.deepEqual(items.map(m => m.agentName), ['alpha', 'bravo', 'bravo', 'alpha', 'alpha'])
  const [first, , , withdrawn, settlement] = items
  assert.match(first.blocks[1].text, /^HEAD-A1/)
  assert.equal(withdrawn.blocks[1].text, 'WITHDRAW-A2')
  const done = await inbox({ action: 'update', operationId: 'record-withdrawal',
    changes: [{ ...exact(withdrawn), expectedStateRevision: 0, to: 'done' }] })
  assert.equal(done.results[0].status, 'applied')
  const delta = await inbox({ action: 'list', excludeVersions: items.map(exact) })
  assert.deepEqual(delta.items, [])
  const summary = await inbox({ action: 'groups' })
  assert.equal(summary.open, 4)
  assert.deepEqual(summary.groups.map(g => [g.agentName, g.pending, g.messages, g.settlements]),
    [['alpha', 2, 1, 1], ['bravo', 2, 1, 1]])
  const { groupId } = summary.groups[0]
  const open = await inbox({ action: 'group', groupId })
  assert.deepEqual(open.items.map(exact), [first, settlement].map(exact))
  const history = await inbox({ action: 'group', groupId, includeHistory: true })
  assert.deepEqual(history.items.map(exact), [first, withdrawn, settlement].map(exact))
  assert.equal(history.items[1].state, 'done')
  assert.deepEqual(history.items[1].blocks, withdrawn.blocks)
  const focus = await inbox({ action: 'focus', operationId: 'read-alpha', groupId })
  assert.equal(focus.changed, true)
  const [hint] = hints(requests.at(-1))
  assert.equal(hints(requests.at(-1)).length, 1)
  assert.equal(hint, `Inbox facts coverage=complete open=4 settlements=2 oldest=#${first.arrivalSeq ?? first.seq}`
    + ` focus=${groupId} workflows_inbox({request:{action:"groups"}})`)
  const compaction = ctx.agentPresets.serviceFor(agent, 'compaction')
  assert(await compaction.compactNow(agent, new AbortController().signal))
  return [first, settlement].map(item => ({ ...exact(item), blocks: item.blocks }))
}

async function restore({ turn, call, requests }, expected) {
  const [request] = await turn()
  const quoted = request.messages.filter(m => m.source?.kind === 'workflows-delivery' && m.source.form === 'current')
  assert.deepEqual(quoted.map(m => ({ ...exact(m.source), blocks: m.content.slice(1) })), expected)
  const summary = await call('workflows_inbox', { action: 'groups' })
  assert.equal(summary.current, 0)
  assert.deepEqual(requests.flatMap(hints), [], 'unchanged facts must not reappear after a cold reopen')
  assert.deepEqual(summary.groups.map(g => g.focused), [true, false])
  const clear = await call('workflows_inbox', { action: 'unfocus', operationId: 'clear-alpha' })
  assert.equal(clear.changed, true)
}

export async function exercise(ctx, { install, sessions }, load) {
  const peer = await offline(ctx, load)
  if (install) await enable(ctx, install)
  else await initialize(ctx)
  const result = {}
  for (const preset of ['standard', 'ptc']) {
    const prior = sessions?.[preset]
    const id = await leadSession(ctx, peer, preset, prior?.id, async session => {
      if (prior) await restore(session, prior.expected)
      else result[preset] = { expected: await check(ctx, peer, preset, session) }
    })
    if (prior) result[preset] = id === prior.id
    else result[preset].id = id
  }
  return result
}
