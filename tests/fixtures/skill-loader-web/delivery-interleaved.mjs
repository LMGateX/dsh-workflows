import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { leadSession, offline } from './delivery-agent.mjs'
import { enable } from './delivery-takeover.mjs'
import { initialize } from './delivery.mjs'
import { program, text } from './consumption-agent.mjs'

const body = key => `HEAD-${key}\n中段-${key}: "sample" \\ TAIL-${key}`
const send = (agent, message) => ({ name: 'send_message', args: { agent, message } })
const tool = (preset, { name, args }) => preset === 'ptc'
  ? program(`inspect(JSON.stringify(await tools.${name}(${JSON.stringify(args)})))`) : { name, args }

function receipt(request, preset, target) {
  const result = request.messages.findLast(m => m.role === 'tool')
  assert.equal(result?.isError, false, result && text(result).slice(0, 160))
  if (preset === 'ptc') {
    const { messageId } = JSON.parse(text(result))
    assert(messageId)
    return messageId
  }
  assert.equal(text(result), `message delivered to agent ${target}`)
}

// Gate only the response after each real send. The native manager owns all
// delivery, next-step steering, settlement, and cold child reactivation.
export async function paused(ctx, peer, agent, preset, name, key, risk) {
  const childId = randomUUID(), child = peer(childId)
  const reached = Promise.withResolvers(), release = Promise.withResolvers()
  child.script.push(() => tool(preset, send('lead', body(key))))
  if (risk) child.script.push(() => tool(preset, { name: 'list_agents', args: {} }))
  child.script.push(async () => {
    reached.resolve()
    await release.promise
    return body('closing-' + key)
  })
  const activation = await ctx.subagents.startActivation({ provider: 'spawn', name, label: 'Review one chapter',
    childId, parent: agent, agentPreset: preset, agentOptions: { provider: 'offline', model: 'wide' },
    prompt: [{ type: 'text', text: 'Report progress.' }], signal: new AbortController().signal, delivery: 'parent' })
  try {
    await Promise.race([reached.promise, activation.result])
    assert.equal(child.requests.length, risk ? 3 : 2)
    const messageId = receipt(child.requests[1], preset, 'lead')
    if (risk) assert.equal(child.requests[2].messages.findLast(m => m.role === 'tool')?.isError, false)
    await agent.whenIdle()
    return { childId, child, messageId, task: activation.messageId, async finish() {
      release.resolve()
      assert.equal((await activation.result).stopReason, 'completed')
      await agent.whenIdle()
    }, async dispose() { release.resolve(); await activation.dispose() } }
  } catch (error) {
    release.resolve()
    await activation.dispose()
    throw error
  }
}

async function verifyReply(ctx, lead, { childId, child, task }, expected, messageId) {
  const cut = await ctx.sessionQuery.observeSession(childId, { projectionMode: 'none' })
  try {
    assert.equal(cut.header.parentSession, lead)
    const events = await cut.data.readEvents(0, cut.cursor + 1)
    const replies = events.filter(e => e.type === 'user/message' && e.data.source?.senderSessionId === lead
      && e.data.source.kind === 'agent-message')
    assert.equal(replies.length, 2) // task and exactly one subsequent message
    assert.equal(replies[0].data.id, task)
    const { data } = replies[1]
    if (messageId) assert.equal(data.id, messageId)
    assert.equal(data.content[1].text, expected)
    const received = child.requests.at(-1).messages.filter(m => m.id === data.id)
    assert.deepEqual(received.map(m => m.content), [data.content])
  } finally { cut[Symbol.dispose]() }
}

const business = /(?:HEAD-|中段-|TAIL-)(?:a1|b1|a2|closing-a1|closing-b1)/
const signed = m => m.source?.senderSessionId || m.source?.kind === 'workflows-inbox'

// Only the splice contains the original on the notice path. Check both what
// was actually appended and what went out on each work request.
async function observe(agent, start, takeover, samples) {
  const events = await agent.session.readEvents(start, agent.session.seq)
  const incoming = events.filter(e => e.type === 'agent/inbox/spliced')
    .flatMap(e => e.data.inserted.filter(signed).map(message => ({ seq: e.seq, message })))
  const committed = events.filter(e => e.type === 'user/message' && signed(e.data))
  assert.equal(committed.length, samples.length)
  assert.equal(incoming.length, samples.length)
  assert.equal(new Set(incoming.map(row => row.message.id)).size, incoming.length)
  for (const [i, { seq, message }] of incoming.entries()) {
    const { seq: written, data } = committed[i]
    assert(seq < written)
    if (i < 3) {
      const batch = events.filter(e => e.seq > seq && e.seq < written)
      assert.deepEqual(batch.filter(e => e.type === 'agent/inbox/spliced' && !e.data.outcome && e.data.removedCount)
        .map(e => e.data.removedCount), [1])
      assert.equal(batch.filter(e => e.type === 'step/start').length, 1)
    }
    if (takeover) {
      assert.equal(data.source.kind, 'workflows-inbox')
      assert.equal(data.source.form, 'notice')
      assert.equal(data.source.messageId, message.id)
      assert.equal(data.source.seq, seq)
      assert.equal(data.source.senderSessionId, message.source.senderSessionId)
      assert.notEqual(data.id, message.id)
      assert(!business.test(JSON.stringify(data)))
    } else {
      assert.equal(data.id, message.id)
      assert.deepEqual(data.content, message.content)
    }
    const delivered = samples[i].messages.filter(signed)
    assert.deepEqual(delivered.map(m => m.id), committed.slice(0, i + 1).map(e => e.data.id))
    assert.deepEqual(delivered[i].content, data.content)
    assert.deepEqual(delivered[i].source, data.source)
    if (takeover) for (const block of message.content.slice(1)) {
      if (block.text.startsWith('HEAD-')) {
        const marker = block.text.split('\n')[0]
        assert(!JSON.stringify(samples[i].messages).includes(marker), 'unexpected body before list')
      }
    }
  }
  return incoming
}

// The inner PTC value alone cannot prove the caller saw the originals. The
// scripted peer displays complete JSON lines, including reused earlier pages.
function visible(response, items) {
  const shown = []
  for (const message of response.messages) {
    if (message.role !== 'tool') continue
    for (const line of text(message).split('\n')) {
      let page
      try { page = JSON.parse(line) } catch { continue }
      if (page.action === 'list') shown.push(...page.items.filter(item => item.blocks))
    }
  }
  for (const item of items) {
    const copies = shown.filter(i => i.messageId === item.messageId && i.version === item.version)
    assert.deepEqual(copies.map(i => i.blocks), [item.blocks])
  }
}

async function inbox(agent, turn, preset, request) {
  const start = agent.session.seq
  const [, response] = await turn(tool(preset, { name: 'workflows_inbox', args: { request } }))
  const outer = response.messages.findLast(m => m.role === 'tool')
  assert.equal(outer?.isError, false, outer && text(outer).slice(0, 160))
  const events = await agent.session.readEvents(start, agent.session.seq)
  const nested = preset === 'ptc'
  const data = events.filter(e => nested ? e.type === 'tool/ptc-dispatch'
    : e.type === 'tool/result' && e.surfaceOp === 'append').map(e => e.data)
  assert.equal(data.length, 1)
  const [call] = data
  assert.equal(nested ? call.rootCallId : call.message.toolCallId, outer.toolCallId)
  if (nested) assert.equal(call.name, 'workflows_inbox')
  const value = JSON.parse(text(nested ? call : call.message))
  if (request.action === 'list') visible(response, value.items)
  return value
}

function verifyPage(page, incoming, a, b) {
  assert(page.complete && !page.coverage.gap)
  assert.deepEqual(page.items.map(item => item.messageId), incoming.map(({ message }) => message.id))
  assert.equal(new Set(page.items.map(i => i.itemId)).size, incoming.length)
  for (const [i, item] of page.items.entries()) {
    const { message, seq } = incoming[i]
    assert.equal(item.seq, seq)
    assert.equal(item.state, 'pending')
    assert.equal(item.stateRevision, 0)
    assert.equal(item.senderSessionId, message.source.senderSessionId)
    assert.equal(item.agentName, item.senderSessionId === a.childId ? 'alpha' : 'bravo')
    assert([a.childId, b.childId].includes(item.senderSessionId))
    assert.equal(item.continuable, true)
    assert.equal(item.replyTo.agent, item.agentName)
    assert.equal(item.kind, message.source.kind)
    assert.equal(item.form, message.source.form)
    assert.equal(item.stopReason, message.source.stopReason)
    assert.equal(item.summary, message.source.summary)
    assert.deepEqual(item.blocks, message.content)
    assert(!('responsibilities' in item)) // no facts grant
  }
}

async function scenario(ctx, peer, preset, risk, takeover, { agent, turn, requests, summaries }) {
  await turn()
  const start = agent.session.seq, initial = requests.length
  const a = await paused(ctx, peer, agent, preset, 'alpha', 'a1', risk)
  let b
  try {
    b = await paused(ctx, peer, agent, preset, 'bravo', 'b1', false)
    await a.finish()
    const first = requests.slice(initial)
    assert.equal(first.length, 3)
    if (takeover) for (const request of first) {
      assert(!business.test(JSON.stringify(request.messages)), 'unexpected body before list')
    }
    const initialMail = await observe(agent, start, takeover, first)
    const inserted = initialMail.map(row => row.message)
    assert.deepEqual(inserted.map(m => m.source.senderSessionId), [a.childId, b.childId, a.childId])
    assert.deepEqual(inserted.map(m => m.source.kind), ['agent-message', 'agent-message', 'subagent-settled'])
    assert.equal(inserted[0].content[1].text, body('a1'))
    assert.equal(inserted[1].content[1].text, body('b1'))
    if (preset === 'ptc') assert.deepEqual(inserted.slice(0, 2).map(m => m.id), [a.messageId, b.messageId])
    assert.equal(text(inserted[2]).includes(body('closing-a1')), risk)
    assert.equal(text(inserted[2]).includes('closing message is omitted'), !risk)
    const read = request => inbox(agent, turn, preset, request ?? { action: 'list' })
    let toA = 'alpha', toB = b.childId, original
    if (takeover) {
      const page = await read()
      verifyPage(page, initialMail, a, b)
      original = page.items
      const [letter, other, settlement] = original
      assert.deepEqual(settlement.previousBySender, { basis: 'same-sender', seq: letter.seq, messageId: letter.messageId })
      toA = letter.replyTo.agent
      toB = other.senderSessionId
    }

    async function reply(target, message) {
      const [, response] = await turn(tool(preset, send(target, message)))
      return receipt(response, preset, target)
    }
    const busy = await reply(toB, 'Reply for B')
    b.child.script.push(() => body('closing-b1'))
    const before = requests.length
    await b.finish()
    assert.equal(requests.length - before, 1)
    const four = await observe(agent, start, takeover, [...first, requests.at(-1)])
    assert.equal(four[3].message.source.kind, 'subagent-settled')
    assert.equal(four[3].message.source.senderSessionId, b.childId)
    assert(text(four[3].message).includes(body('closing-b1')))
    if (takeover) {
      const page = await read()
      verifyPage(page, four, a, b)
      assert.deepEqual(page.items.slice(0, 3), original)
      const [{ itemId, version }] = original
      const done = await read({ action: 'update', operationId: 'finish-a1',
        changes: [{ itemId, version, expectedStateRevision: 0, to: 'done' }] })
      assert.equal(done.results[0].status, 'applied')
      assert.deepEqual((await read()).items, page.items.slice(1))
    }

    const end = Promise.withResolvers()
    const off = ctx.on('subagent/end', info => {
      if (info.id === a.childId && info.parentSessionId === agent.id) end.resolve(info.stopReason)
    })
    try {
      a.child.script.push(async () => { await agent.whenIdle(); return tool(preset, send('lead', body('a2'))) },
        async () => { await agent.whenIdle(); return 'Done.' })
      const resuming = requests.length
      const idle = await reply(toA, 'Reply for A')
      assert.equal(await end.promise, 'completed')
      await agent.whenIdle()
      assert.equal(requests.length - resuming, 4) // send tool round trip, A2, A2 settlement
      const all = await observe(agent, start, takeover, [...first, requests[before], ...requests.slice(resuming + 2)])
      assert.deepEqual(all.slice(4).map(row => row.message.source.senderSessionId), [a.childId, a.childId])
      assert.equal(all[4].message.content[1].text, body('a2'))
      assert.equal(all[5].message.source.kind, 'subagent-settled')
      if (takeover) {
        const page = await read()
        verifyPage(page, all.slice(1), a, b)
        assert.deepEqual(page.items.slice(0, 2), original.slice(1))
      }
      await verifyReply(ctx, agent.id, a, 'Reply for A', idle)
      await verifyReply(ctx, agent.id, b, 'Reply for B', busy)
      assert.equal(summaries.length, 0)
    } finally { off() }
  } finally { await b?.dispose(); await a.dispose() }
}

export async function exercise(ctx, { install, takeover }, load) {
  const model = await offline(ctx, load)
  if (takeover) await enable(ctx, install)
  else await initialize(ctx, install)
  const result = {}
  for (const preset of ['standard', 'ptc']) {
    result[preset] = []
    for (const risk of [false, true]) {
      await leadSession(ctx, model, preset, undefined, async session => {
        await scenario(ctx, model.peer, preset, risk, takeover, session)
        result[preset].push(risk ? 'risk' : 'omitted')
      })
    }
  }
  return result
}
