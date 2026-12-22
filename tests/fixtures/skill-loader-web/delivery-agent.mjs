import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { program, text } from './consumption-agent.mjs'

// Inspect the original invocation, never a later model-facing replacement.
export async function originalInboxValue(agent, preset, start, response) {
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
  return value
}

const agentOptions = { provider: 'offline', model: 'wide' }
const block = text => ({ type: 'text', text })

// A single pending call (consumption-agent) cannot drive an independently
// running child. Keep the scripted peer per session, not per process or turn.
export async function offline(ctx, load) {
  const { LlmAdapter, createUserMessage } = await load('llm')
  const peers = new Map()
  function peer(id) {
    if (!peers.has(id)) peers.set(id, { requests: [], summaries: [], script: [] })
    return peers.get(id)
  }
  ctx.llm.registerAdapter(['offline'], new class extends LlmAdapter {
    async resolveModel(provider, id) {
      return { provider, id, name: id, toolUpdate: 'in-history', context: { contextWindow: 512_000 } }
    }
    async *stream(request) {
      const { script, requests, summaries } = peer(request.sessionId)
      const summary = request.purpose === 'compaction'
      if (summary) {
        summaries.push(request)
        peer(request.sessionId).onSummary?.()
      }
      else requests.push(request)
      const response = summary ? 'Earlier turns summarized.' : await script.shift()?.() ?? 'Finished.'
      const usage = !summary && peer(request.sessionId).usage?.(request)
      if (response.retryableError) {
        yield { type: 'finish', reason: { kind: 'error', failure: { code: 'UNKNOWN', message: 'offline attempt' } } }
      } else if (typeof response === 'string') {
        yield { type: 'block-end', index: 0, block: block(response) }
        if (summary) yield { type: 'usage', usage: { inputTokens: 50000, outputTokens: 10 } }
        else if (usage) yield { type: 'usage', usage }
        yield { type: 'finish', reason: { kind: 'stop' } }
      } else {
        yield { type: 'block-start', index: 0, blockType: 'tool-call' }
        yield { type: 'block-end', index: 0, block: { type: 'tool-call', id: randomUUID(),
          name: response.name, arguments: JSON.stringify(response.args) } }
        if (usage) yield { type: 'usage', usage }
        yield { type: 'finish', reason: { kind: 'tool-calls' } }
      }
    }
  }())
  return { peer, createUserMessage }
}

export async function leadSession(ctx, { peer, createUserMessage }, preset, resume, exercise) {
  const cwd = join(process.cwd(), 'project')
  await mkdir(cwd, { recursive: true })
  const options = { agentOptions, setup: async scope => { await ctx.agentPresets.mount(scope, preset) } }
  const handle = resume ? await ctx.agents.resume({ ...options, resumeSessionId: resume })
    : await ctx.agents.create({ ...options, sessionId: randomUUID(), meta: { cwd, agentPreset: preset } })
  const { agent } = handle
  const { requests, summaries, script } = peer(agent.id)
  async function turn(call, message = 'Read current assignments.') {
    const start = requests.length
    if (call) script.push(() => call)
    agent.followup(createUserMessage({ content: [block(message)], source: { kind: 'user' } }))
    await agent.whenIdle()
    const steps = requests.slice(start)
    assert.equal(steps.length, call ? 2 : 1, `${preset} expected only scheduled work requests`)
    return steps
  }
  async function call(name, request, excerpt = false) {
    const ptc = preset === 'ptc'
    const start = agent.session.ownEvents().length
    const code = `inspect(JSON.stringify(await tools.${name}(${JSON.stringify({ request })}))${excerpt ? '.slice(0, 20)' : ''})`
    const [, after] = await turn(ptc ? program(code) : { name, args: { request } })
    const result = after.messages.findLast(m => m.role === 'tool')
    assert.equal(result?.isError, false, result && text(result).slice(0, 160))
    if (!ptc) return JSON.parse(text(result))
    const nested = agent.session.ownEvents().slice(start).filter(e => e.type === 'tool/ptc-dispatch')
    assert.deepEqual(nested.map(e => e.data.name), [name])
    assert(!nested[0].data.isError)
    const body = text(nested[0].data)
    assert(text(result).includes(excerpt ? body.slice(0, 20) : body))
    if (excerpt) assert(!text(result).includes(body))
    return JSON.parse(body)
  }
  // Hold only a response at the scripted model peer. Every inbox insert, claim,
  // settlement, tool execution and next request remains owned by the native loop.
  async function holdResponse() {
    const started = Promise.withResolvers(), release = Promise.withResolvers()
    script.push(async () => { started.resolve(); await release.promise; return 'Read.' })
    agent.followup(createUserMessage({ content: [block('Compare reports.')], source: { kind: 'user' } }))
    await Promise.race([started.promise, agent.whenIdle()])
    assert.equal(script.length, 0, 'missing lead request')
    return release.resolve
  }
  async function burst(takeover = false) {
    const start = requests.length, offset = agent.session.ownEvents().length
    const release = await holdResponse()
    const senders = []
    try {
      for (let i = 0; i < 11; i++) {
        const childId = randomUUID(), name = 'source-' + i
        const { script } = peer(childId)
        senders.push(childId)
        script.push(() => ({ name: 'send_message', args: { agent: 'lead', message: 'Same progress.' } }))
        const schema = { type: 'object', properties: { proof: { type: 'string' } }, required: ['proof'], additionalProperties: false }
        if (i === 10) script.push(() => ({ name: 'structured_output', args: { proof: 'index-10' } }))
        else script.push(() => 'Private closing text.')
        const activation = await ctx.subagents.startActivation({ provider: 'spawn', name, label: 'Verify one entry', childId,
          parent: agent, agentPreset: 'standard', agentOptions, prompt: [block('Compare the article.')],
          signal: new AbortController().signal, delivery: 'parent', ...(i === 10 && { outputSchema: schema }) })
        try {
          const result = await activation.result
          assert.equal(result.stopReason, 'completed')
          if (i === 10) assert.deepEqual(result.structured, { proof: 'index-10' })
        } finally { await activation.dispose() }
      }
    } finally { release(); await agent.whenIdle() }
    const steps = requests.slice(start)
    const tail = agent.session.ownEvents().slice(offset)
    const commits = tail.filter(e => e.type === 'user/message' && e.data.source?.senderSessionId)
    const entries = takeover ? tail.filter(e => e.type === 'agent/inbox/spliced')
      .flatMap(e => e.data.inserted.filter(m => m.source.senderSessionId).map(data => ({ seq: e.seq, time: e.time, data }))) : commits
    if (takeover) {
      assert.deepEqual(commits.map(e => e.data.source.kind), Array(22).fill('workflows-inbox'))
      assert.deepEqual(commits.map(e => e.data.source.messageId), entries.map(e => e.data.id))
      assert.doesNotMatch(JSON.stringify(steps[1].messages), /Same progress|index-10|Private closing text/)
    }
    assert.equal(entries.length, 22)
    for (const [i, sender] of senders.entries()) {
      const [letter, notice] = entries.slice(i * 2)
      assert.equal(letter.data.source.senderSessionId, sender)
      assert.equal(notice.data.source.senderSessionId, sender)
      assert.equal(letter.data.content[1].text, 'Same progress.')
      assert.equal(notice.data.source.kind, 'subagent-settled')
      assert(text(notice.data).includes(i === 10 ? 'index-10' : 'closing message is omitted'))
    }
    assert.deepEqual(steps[1].messages.filter(m => m.source?.senderSessionId).map(m => m.content), commits.map(e => e.data.content))
    return { steps, entries }
  }
  async function child(name, marker, risk = true, afterSend) {
    const childId = randomUUID()
    const child = peer(childId)
    const release = afterSend && await holdResponse()
    const start = requests.length
    const events = agent.session.ownEvents().length
    child.script.push(() => ({ name: 'send_message', args: { agent: 'lead', message: marker } }))
    if (risk) child.script.push(() => ({ name: 'list_agents', args: {} }))
    child.script.push(async () => {
      try { await afterSend?.() } finally { release?.() }
      await agent.whenIdle()
      return 'Closing risk: ' + marker
    })
    let activation
    try {
      activation = await ctx.subagents.startActivation({ provider: 'spawn', name, label: 'Check sources',
        childId, parent: agent, agentPreset: 'standard', agentOptions, prompt: [block('Report your findings.')],
        signal: new AbortController().signal, delivery: 'parent' })
      const result = await activation.result
      assert.equal(result.stopReason, 'completed')
      await agent.whenIdle()
      assert.equal(child.requests.length, risk ? 3 : 2)
      for (const request of child.requests.slice(1)) {
        const tool = request.messages.findLast(m => m.role === 'tool')
        assert.equal(tool?.isError, false, tool && text(tool).slice(0, 120))
      }
      const entries = agent.session.ownEvents().slice(events).filter(e =>
        e.type === 'user/message' && e.data.source?.senderSessionId === childId)
      assert.deepEqual(entries.map(e => e.data.source.kind), ['agent-message', 'subagent-settled'])
      assert.equal(entries[0].data.content[1].text, marker)
      assert.equal(text(entries[1].data).includes('Closing risk: ' + marker), risk)
      assert.equal(text(entries[1].data).includes('closing message is omitted'), !risk)
      const steps = requests.slice(start)
      assert.equal(steps.length, 2, JSON.stringify(steps.map(s => s.messages.slice(-4).map(m => m.source?.kind ?? m.role))))
      for (const [index, entry] of entries.entries()) {
        const received = steps[index].messages.filter(m => m.source?.senderSessionId === childId)
        assert.equal(received.length, index + 1)
        assert.deepEqual(received[index].content, entry.data.content)
      }
      return entries
    } finally { release?.(); await activation?.dispose() }
  }
  try {
    assert.equal(ctx.agentPresets.composedPreset(agent.ctx), preset)
    await exercise({ agent, turn, call, child, burst, requests, summaries })
    return agent.id
  } finally { await handle.dispose() }
}
