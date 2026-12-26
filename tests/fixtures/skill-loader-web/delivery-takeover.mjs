import { withoutRecent } from './checkpoint.mjs'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { leadSession, offline, originalInboxValue } from './delivery-agent.mjs'
import { initialize } from './delivery.mjs'
import { operatorGateway } from './switch.mjs'
import { program, text } from './consumption-agent.mjs'

const list = { action: 'list' }
const body = 'HEAD unique progress\n中间 "quoted" TAIL'
const block = text => ({ type: 'text', text })

export async function enable(ctx, install, options) {
  await initialize(ctx, install, options)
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
    const value = await originalInboxValue(agent, preset, at, response)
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

async function rejectThenRemove(ctx, peer, install, preset) {
  await enable(ctx, install)
  const id = await leadSession(ctx, peer, preset, undefined, async ({ agent, turn, requests, call }) => {
    await turn()
    const start = agent.session.seq
    const off = ctx.on('agent/pre-step', async (position, next) => {
      if (position.agent !== agent || !position.messages.some(m => m.source.kind === 'agent-message')) return next()
      off(); return { kind: 'reject' }
    })
    const sender = await send(ctx, peer, agent, 'first', body)
    const events = await agent.session.readEvents(start, agent.session.seq)
    assert(events.some(e => e.type === 'turn/end' && e.data.reason.kind === 'blocked'))
    const sent = events.filter(e => e.type === 'agent/inbox/spliced').flatMap(e => e.data.inserted)
      .filter(m => m.source.senderSessionId === sender)
    assert.equal(sent.length, 2)
    assert.equal(requests.length, 2)
    assert.equal(count(requests.at(-1)), 0)
    assert.deepEqual(requests.at(-1).messages.filter(m => m.source?.kind === 'workflows-inbox').map(m => m.source.messageId), [sent[1].id])
    const page = await call('workflows_inbox', list)
    assert(page.coverage.gap)
    assert.deepEqual(page.items.map(item => item.blocks), [sent[1].content])
  })
  const result = await ctx.pluginManager.removeBundle('@lmgatex/dsh-workflows')
  assert(result.changed && ['applied', 'restart-required'].includes(result.application))
  return id
}

export async function exercise(ctx, { install, sessions, mode, id: resume, preset: requested }, load) {
  const peer = await offline(ctx, load)
  if (mode === 'reject') return rejectThenRemove(ctx, peer, install, requested)
  if (mode === 'removed') {
    assert(!(await ctx.pluginManager.listBundles()).some(row => row.name === '@lmgatex/dsh-workflows'))
    await leadSession(ctx, peer, requested, resume, async ({ agent, child, turn }) => {
      // rc.4 may retain an old request header. Check the registry and an actual
      // stale attempt, then verify fresh mail uses native delivery only.
      assert.equal(ctx.tools.get('workflows_inbox', agent), undefined)
      const [request, response] = await turn(requested === 'ptc'
        ? program('inspect(await tools.workflows_inbox({request:{action:"list"}}))')
        : { name: 'workflows_inbox', args: { request: list } })
      assert.equal(response.messages.findLast(m => m.role === 'tool')?.isError, true)
      assert.equal(count(request), 0)
      assert.equal(count(response), 0)
      await child('new-native', 'Native after removal', false)
    })
    return 'native'
  }
  if (install) await enable(ctx, install)
  else await initialize(ctx)
  const result = {}
  for (const preset of ['standard', 'ptc']) {
    const prior = sessions?.[preset]
    const id = await leadSession(ctx, peer, preset, prior?.id, async session => {
      if (!prior) { result[preset] = await check(ctx, peer, preset, session); return }
      peer.peer(session.agent.id).script.push(() => ({ retryableError: true }))
      ctx.once('agent/request-finish', async () => ({ kind: 'retry' }))
      session.agent.followup(peer.createUserMessage({ source: { kind: 'user' }, content: [block('Resume.')] }))
      await session.agent.whenIdle()
      assert.equal(session.requests.length, 2)
      const [restored, retry] = session.requests
      for (const request of [restored, retry]) {
        assert.equal(count(request), 2, 'one stock quote and one authorized current original')
        assert.equal(count(withoutRecent(session.agent.session, request)), 1)
      }
      assert.deepEqual(retry.messages.filter(m => m.source?.form === 'current').map(m => m.source.itemId), [prior.itemId])
      const current = restored.messages.filter(m => m.source?.kind === 'workflows-delivery' && m.source.form === 'current')
      assert.deepEqual(current.map(m => m.source.itemId), [prior.itemId])
      const done = await session.call('workflows_inbox', { action: 'update', operationId: 'finish',
        changes: [{ itemId: prior.itemId, version: prior.version, to: 'done', expectedStateRevision: 1 }] })
      assert.equal(done.results[0].status, 'applied')
      assert.equal(count(session.requests.at(-1)), 1, 'only the unchanged historical quote remains')
      assert.equal(count(withoutRecent(session.agent.session, session.requests.at(-1))), 0)
      result[preset] = true
    })
    if (!prior) result[preset].id = id
  }
  return result
}
