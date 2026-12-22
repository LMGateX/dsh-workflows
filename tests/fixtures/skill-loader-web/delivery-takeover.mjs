import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { offline, leadSession } from './delivery-agent.mjs'
import { initialize } from './delivery.mjs'
import { operatorGateway } from './switch.mjs'
import { program, text } from './consumption-agent.mjs'

const list = { action: 'list' }
const body = 'HEAD unique progress\n中间 "quoted" TAIL'
const block = text => ({ type: 'text', text })

export async function enable(ctx, install) {
  await initialize(ctx, install)
  const { id: workspaceId } = await ctx.workspaceRegistry.resolveByPath(join(process.cwd(), 'project'))
  const rpc = operatorGateway(ctx)
  const prior = await rpc('readInboxSettings', { input: { workspaceId } })
  assert.equal(prior.configured, false)
  const settings = await rpc('saveInboxSettings', { input: { workspaceId, expectedRevision: prior.revision, enabled: true } })
  assert.equal(settings.effective, true)
  return workspaceId
}

export async function send(ctx, peer, agent, name, message) {
  const childId = randomUUID()
  peer.peer(childId).script.push(() => ({ name: 'send_message', args: { agent: 'lead', message } }),
    async () => { await agent.whenIdle(); return 'No additional details.' })
  const activation = await ctx.subagents.startActivation({ provider: 'spawn', name, label: 'Check one fact',
    childId, parent: agent, agentPreset: 'standard', agentOptions: { provider: 'offline', model: 'wide' },
    prompt: [block('Send a report.')], signal: new AbortController().signal, delivery: 'parent' })
  try {
    assert.equal((await activation.result).stopReason, 'completed')
    await agent.whenIdle()
  } finally { await activation.dispose() }
  return childId
}

function count(request) {
  const encoded = JSON.stringify(body).slice(1, -1)
  return request.messages.reduce((sum, m) => sum + m.content.reduce((n, b) => {
    if (b.type !== 'text') return n
    return n + b.text.split(body).length - 1 + b.text.split(encoded).length - 1
  }, 0), 0)
}

async function check(ctx, peer, preset, { agent, turn, requests, summaries }) {
  await turn()
  const start = agent.session.seq, initial = requests.length
  const sender = await send(ctx, peer, agent, 'writer', body)
  const events = await agent.session.readEvents(start, agent.session.seq)
  const originals = events.filter(e => e.type === 'agent/inbox/spliced').flatMap(e => e.data.inserted)
    .filter(m => m.source.senderSessionId === sender)
  assert.deepEqual(originals.map(m => m.source.kind), ['agent-message', 'subagent-settled'])
  assert.equal(originals[0].content[1].text, body)
  assert.equal(requests.length - initial, 2)
  assert.deepEqual(requests.slice(initial).map(count), [0, 0])
  const notices = requests.at(-1).messages.filter(m => m.source?.kind === 'workflows-inbox' && m.source.form === 'notice')
  assert.deepEqual(notices.map(m => m.source.messageId), originals.map(m => m.id))
  assert(notices.every(m => text(m).includes(sender)))
  await assert.rejects(operatorGateway(ctx)('inbox', { input: { sessionId: agent.id, request: list } }))
  async function read(request) {
    const at = agent.session.seq
    const [, response] = await turn(preset === 'ptc' ? program(`inspect(await tools.workflows_inbox(${JSON.stringify({ request })}))`)
      : { name: 'workflows_inbox', args: { request } })
    const result = response.messages.findLast(m => m.role === 'tool')
    assert.equal(result?.isError, false, result && text(result).slice(0, 180))
    const events = await agent.session.readEvents(at, agent.session.seq)
    const raw = preset === 'ptc' ? events.find(e => e.type === 'tool/ptc-dispatch')?.data
      : events.find(e => e.type === 'tool/result')?.data.message
    const value = JSON.parse(text(raw))
    return { page: value.refresh ?? value, response }
  }
  const { page, response } = await read(list)
  assert.deepEqual(page.items.map(i => i.blocks), originals.map(m => m.content))
  assert.equal(count(response), 1)
  const second = await read(list)
  assert.deepEqual(second.page.items, page.items)
  assert.equal(count(second.response), 1)
  const { itemId, version } = page.items[0]
  const updated = await read({ action: 'update', operationId: 'select', refresh: true,
    changes: [{ itemId, version, expectedStateRevision: 0, to: 'current' }] })
  assert.deepEqual(updated.page.items[0].blocks, originals[0].content)
  assert.equal(count(updated.response), 1)
  if (preset === 'ptc') {
    const [, both] = await turn(program('const lookup = () => tools.workflows_inbox({request:{action:"list"}}); inspect(await lookup()); inspect("extra"); inspect(JSON.stringify(await lookup()))'))
    assert.equal(count(both), 1)
    assert(text(both.messages.findLast(m => m.role === 'tool')).includes('extra'))
    const [, captured] = await turn(program('const retainedInbox = await lookup(); inspect(retainedInbox)'))
    assert.equal(count(captured), 1)
    const start = agent.session.seq
    const [, again] = await turn(program('inspect(retainedInbox); inspect(JSON.stringify(retainedInbox))'))
    assert(!agent.session.ownEvents().some(e => e.seq >= start && e.type === 'tool/ptc-dispatch'))
    assert.equal(count(again), 1)
    assert.match(text(again.messages.findLast(m => m.role === 'tool')), /bodyRef/)
  }
  const compaction = ctx.agentPresets.serviceFor(agent, 'compaction')
  assert(await compaction.compactNow(agent, new AbortController().signal))
  assert.equal(summaries.length, 1)
  return { itemId, version }
}

export async function exercise(ctx, { install, sessions }, load) {
  const peer = await offline(ctx, load)
  if (install) await enable(ctx, install)
  else await initialize(ctx)
  const result = {}
  for (const preset of ['standard', 'ptc']) {
    const prior = sessions?.[preset]
    const id = await leadSession(ctx, peer, preset, prior?.id, async session => {
      if (!prior) { result[preset] = await check(ctx, peer, preset, session); return }
      peer.peer(session.agent.id).script.push(() => ({ retryableError: true }))
      ctx.once('agent/request-error', async () => ({ kind: 'retry' }))
      session.agent.followup(peer.createUserMessage({ source: { kind: 'user' }, content: [block('Resume.')] }))
      await session.agent.whenIdle()
      assert.equal(session.requests.length, 2)
      const [restored, retry] = session.requests
      assert.equal(count(retry), 1)
      assert.deepEqual(retry.messages.filter(m => m.source?.form === 'current').map(m => m.source.itemId), [prior.itemId])
      assert.equal(count(restored), 1)
      const current = restored.messages.filter(m => m.source?.kind === 'workflows-delivery' && m.source.form === 'current')
      assert.deepEqual(current.map(m => m.source.itemId), [prior.itemId])
      const done = await session.call('workflows_inbox', { action: 'update', operationId: 'finish',
        changes: [{ itemId: prior.itemId, version: prior.version, to: 'done', expectedStateRevision: 1 }] })
      assert.equal(done.results[0].status, 'applied')
      assert.equal(count(session.requests.at(-1)), 0)
      result[preset] = true
    })
    if (!prior) result[preset].id = id
  }
  return result
}
