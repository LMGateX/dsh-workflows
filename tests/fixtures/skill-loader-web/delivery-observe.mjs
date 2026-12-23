import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { leadSession, offline } from './delivery-agent.mjs'
import { initialize, seedTasks } from './delivery.mjs'
import { enable } from './delivery-takeover.mjs'
import { program, text } from './consumption-agent.mjs'

const marker = 'BEGIN-α\n中段: "sample" \\ tail-END'
const list = { action: 'list' }

function copies(request, original) {
  let count = 0
  for (const message of request.messages) {
    if (message.role === 'user' && message.id === original.messageId) {
      assert.deepEqual(message.content, original.blocks)
      count++
    }
    if (message.role !== 'tool') continue
    for (const line of text(message).split('\n')) {
      let page
      try { page = JSON.parse(line) } catch { continue }
      for (const item of (page.refresh ?? page).items ?? []) {
        if (item.messageId !== original.messageId || item.version !== original.version) continue
        assert.deepEqual(item.blocks, original.blocks)
        count++
      }
    }
  }
  return count
}

async function grant(ctx, rpc, agent, turn) {
  await turn()
  await seedTasks(ctx, agent.id)
  await agent.whenIdle()
  const { leadRef, workspaceId, policyRevision } = await rpc(agent.id, 'deliverySettings')
  await rpc(agent.id, 'configureDelivery', { workspaceId, expectedPolicyRevision: policyRevision, confirmed: true, operationId: 'observe', expectedGrantRevision: 0,
    enabled: true, leadRef, level: 'L0', grants: { lead: ['facts', 'inboxBody', 'inboxUpdate'],
      member: [], operator: ['facts', 'inboxBody'] } })
}

async function observe(ctx, rpc, preset, { agent, turn, child, call, requests, summaries }) {
  await grant(ctx, rpc, agent, turn)
  const [event] = await child('source', marker, false)
  const { items: [original] } = await rpc(agent.id, 'inbox', list)
  assert.equal(original.messageId, event.data.id)
  assert.deepEqual(original.blocks, event.data.content)
  assert.equal(original.blocks[1].text, marker)
  const sampled = [requests.at(-1)]
  for (let i = 0; i < 2; i++) {
    const page = await call('workflows_inbox', list)
    assert.deepEqual(page.items[0], original)
    sampled.push(requests.at(-1))
  }
  assert.equal(new Set(sampled).size, 3)
  const counts = sampled.map(request => copies(request, original))
  assert.equal(summaries.length, 0)
  if (preset === 'standard') return { counts }
  const start = agent.session.seq
  const [, request] = await turn(program([
    'const first = await tools.workflows_inbox({request:{action:"list"}})',
    'const second = await tools.workflows_inbox({request:{action:"list"}})',
    'inspect(first); inspect("independent diagnostic"); inspect(JSON.stringify(second))',
  ].join('\n')))
  const outer = request.messages.findLast(m => m.role === 'tool')
  assert.equal(outer.isError, false)
  const nested = (await agent.session.readEvents(start, agent.session.seq)).filter(e => e.type === 'tool/ptc-dispatch')
  assert.equal(nested.length, 2)
  for (const { data } of nested) {
    assert.equal(data.rootCallId, outer.toolCallId)
    assert.deepEqual(JSON.parse(text(data)).items[0], original)
  }
  const lines = text(outer).trimEnd().split('\n')
  assert.equal(lines[1], 'independent diagnostic')
  assert.equal(lines[0], text(nested[0].data))
  assert.equal(lines[2], text(nested[1].data))
  const [, replay] = await turn(program('inspect(first); inspect(JSON.stringify(first))'))
  const repeated = replay.messages.findLast(m => m.role === 'tool')
  assert.equal(repeated.isError, false)
  assert.deepEqual(text(repeated).trimEnd().split('\n'), [lines[0], lines[0]])
  const events = await agent.session.readEvents(start, agent.session.seq)
  assert(!events.some(e => e.type === 'tool/ptc-dispatch' && e.data.rootCallId === repeated.toolCallId))
  return { counts, inOneProgram: copies(request, original), retained: copies(replay, original) }
}

// Interrupt the worker, not a simulated fold. Leave no private message in the receipt.
async function interrupt(ctx, peer, { stage, receipt, preset }) {
  await leadSession(ctx, peer, preset, undefined, async ({ agent, turn, child, requests }) => {
    await turn()
    const committed = stage === 'committed'
    const queued = stage === 'queued'
    const start = agent.session.seq
    const count = requests.length
    const beforeStep = stage === 'claimed' || stage === 'clear' || stage === 'keep'
    async function stop(signal) {
      const events = await agent.session.readEvents(start, agent.session.seq)
      const inbox = events.filter(e => e.type === 'agent/inbox/spliced')
      const inserts = inbox.flatMap(e => e.data.inserted).filter(m => m.source.kind === 'agent-message')
      assert.equal(inserts.length, 1)
      const [mail] = inserts
      assert.equal(mail.source.kind, 'agent-message')
      assert.equal(mail.content[1].text, marker)
      const claims = inbox.slice(inbox.findIndex(e => e.data.inserted.some(m => m.id === mail.id)))
        .filter(e => e.data.removedCount && !e.data.outcome)
      assert.deepEqual(claims.map(e => e.data.removedCount), queued ? [] : [1])
      if (signal) assert.equal(signal.aborted, false)
      assert.equal(events.filter(e => e.type === 'step/start').length, beforeStep ? 0 : 1)
      assert(!events.some(e => e.type === 'user/message' && e.data.id === mail.id))
      const notices = events.filter(e => e.type === 'user/message' && e.data.source.messageId === mail.id)
      assert.equal(notices.length, committed ? 1 : 0)
      assert.equal(requests.length, count + Number(committed || queued))
      if (committed) assert.equal(requests.at(-1).messages.filter(m => m.id === notices[0].data.id).length, 1)
      assert.equal(await ctx.sessions.flush(agent.session), true)
      const end = agent.session.seq
      if (['clear', 'keep', 'cancel'].includes(stage)) {
        agent.cancel({ kind: 'user' }, { keepInbox: stage === 'keep' })
        assert(signal.aborted)
        assert.deepEqual(signal.reason, { kind: 'user' })
        assert.equal(agent.session.seq, end)
      }
      assert.equal(await ctx.sessions.flush(agent.session), true)
      assert.equal(agent.session.seq, end)
      await writeFile(receipt, JSON.stringify({ stage, preset, id: agent.id, start, end, messageId: mail.id }),
        { mode: 0o600, flag: 'wx' })
      process.exit(86)
    }
    if (queued) return child('source', marker, false, () => stop())
    if (committed) peer.peer(agent.id).script.push(() => stop())
    else if (beforeStep) ctx.on('agent/pre-step', async (position, next) => {
      if (position.agent === agent) await stop(position.signal)
      return next()
    })
    // Observation only. This deprecated waterfall precedes the accepted batch append.
    else ctx.on('agent/request', async (position, next) => {
      if (position.agent === agent) await stop(position.signal)
      return next()
    })
    await child('source', marker, false)
    assert.fail('missed interruption')
  })
}

async function reopen(ctx, peer, { hit: { id, preset, messageId, start, end, stage } }) {
  let result
  await leadSession(ctx, peer, preset, id, async ({ agent, requests }) => {
    const events = await agent.session.readEvents(start, agent.session.seq)
    assert.equal(events[end - start - 1].seq, end - 1)
    assert.equal(events[end - start - 1].type, ['entered', 'cancel'].includes(stage) ? 'step/start' : 'agent/inbox/spliced')
    const mail = events.filter(e => e.type === 'agent/inbox/spliced').flatMap(e => e.data.inserted)
      .find(m => m.id === messageId)
    assert.equal(mail.content[1].text, marker)
    const close = events.find(e => e.type === 'turn/end')
    assert.equal(close.data.reason.kind, 'interrupted')
    const queue = [...agent.inbox.nextStep, ...agent.inbox.nextTurn]
    for (const m of queue) if (m.id === messageId) assert.deepEqual(m, mail)
    result = { queued: queue.filter(m => m.id === messageId).length,
      committed: events.filter(e => e.type === 'user/message' && e.data.id === messageId).length,
      requests: requests.length,
      transitions: events.filter(e => ['agent/inbox/spliced', 'step/start', 'step/end', 'turn/end'].includes(e.type))
        .map(e => e.type === 'agent/inbox/spliced' ? e.data.outcome ?? (e.data.removedCount ? 'claim' : 'insert') : e.type) }
  })
  return result
}

export async function exercise(ctx, input, load) {
  const { phase, install } = input
  const peer = await offline(ctx, load)
  if (phase === 'interrupt') {
    if (install) await enable(ctx, install)
    return interrupt(ctx, peer, input)
  }
  if (phase === 'recover') {
    await initialize(ctx)
    return recover(ctx, peer, input.hit)
  }
  if (phase === 'reopen') return reopen(ctx, peer, input)
  const rpc = await initialize(ctx, install)
  assert.equal(phase, 'copies')
  const result = {}
  for (const preset of ['standard', 'ptc']) {
    await leadSession(ctx, peer, preset, undefined, async session => {
      result[preset] = await observe(ctx, rpc, preset, session)
    })
  }
  return result
}

async function recover(ctx, peer, { id, preset, messageId, stage, start }) {
  await leadSession(ctx, peer, preset, id, async ({ agent, requests, call }) => {
    const events = await agent.session.readEvents(start, agent.session.seq)
    const mail = events.filter(e => e.type === 'agent/inbox/spliced').flatMap(e => e.data.inserted).find(m => m.id === messageId)
    assert.equal(mail.content[1].text, marker)
    assert.equal(requests.length, 0)
    assert(events.some(e => e.type === 'turn/end' && e.data.reason.kind === 'interrupted'))
    const returned = ['claimed', 'clear', 'keep'].includes(stage)
    const claimed = returned || stage === 'queued'
    const uncertain = stage === 'entered' || stage === 'cancel'
    // rc.4 prepends an interrupted claim to next-turn. Each followup owns a turn.
    assert.deepEqual([...agent.inbox.nextStep, ...agent.inbox.nextTurn].map(m => m.id), claimed ? [messageId] : [])
    agent.followup(peer.createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'Resume work.' }] }))
    await agent.whenIdle()
    assert.equal(requests.length, agent.session.ownEvents().filter(e => e.seq >= start && e.type === 'step/start' && e.seq > events.at(-1).seq).length)
    assert.equal(requests.length, returned ? 2 : 1)
    const request = requests[0]
    const visible = request.messages.filter(m => m.source?.kind === 'workflows-inbox')
    assert.deepEqual(visible.map(m => m.source.form), [uncertain ? 'review' : 'notice'])
    assert(!JSON.stringify(request.messages).includes('BEGIN-α'))
    const page = await call('workflows_inbox', list)
    assert.equal(page.items.length, 1)
    assert.equal(page.items[0].messageId, messageId)
    assert.equal(page.items[0].delivery, uncertain ? 'uncertain' : 'notice')
    assert.deepEqual(page.items[0].blocks, mail.content)
    assert.equal(requests.at(-1).messages.filter(m => m.source?.kind === 'workflows-inbox').length, 1)
  })
  return stage
}
