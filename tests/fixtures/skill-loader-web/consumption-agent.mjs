import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const project = join(process.cwd(), 'project')
const provider = 'offline'
const windows = { wide: 512_000, tight: 110_000, pair: 184_000 }
const sample = {
  example: 'The body merely illustrates [mode=persistent].',
  // 77,640 tokens: just above alpha.2's stock 77,232-token trigger on tight.
  // Together the two fit pair's raw window, but not its reserved headroom.
  appendix: 'A 1 B 2. '.repeat(34_500),
  chapter: 'C 3 D 4. '.repeat(45_000),
}
export const body = name => `BEGIN-${name}\n${sample[name] ?? `Proof of ${name}.`}\nEND-${name}`
export const text = m => m.content.map(b => b.text).join('')
export const sources = (request, kind) => request.messages.filter(m => m.source?.kind === kind)
export const section = request => sources(request, 'workflows-skill-use').map(text).join('\n')

async function fixture(root, name, description, content = body(name), metadata = '') {
  const dir = join(root, name)
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'SKILL.md'), `---\nname: ${name}\ndescription: ${JSON.stringify(description)}\n${metadata}---\n${content}`)
}

export async function configure(ctx, rpc, { cwd = project, reviewMetadata = '', extraMethods = [] } = {}) {
  const path = join(cwd, 'methods')
  await fixture(path, 'editor', '[mode=persistent] Assigned editor only. ' + 'Check this. '.repeat(60))
  await fixture(path, 'review', 'Review the changes.', body('review'), reviewMetadata)
  await fixture(path, 'example', 'An ordinary method.')
  for (const name of extraMethods) await fixture(path, name, 'Another method.')
  await fixture(path, 'appendix', 'A large appendix.')
  await fixture(path, 'chapter', 'A large chapter.')
  await fixture(join(cwd, '.agents/skills'), 'local-note', 'Take notes.')
  const workspace = await ctx.workspaceRegistry.create(cwd, 'Consumption')
  const workflows = request => rpc('workflows', { request: { workspaceId: workspace.id, ...request } })
  const { library, revision } = await workflows({ action: 'read' })
  const binding = { primary: 'local', local: { id: 'inline', name: 'Methods', path }, extras: [], winners: {} }
  const result = await workflows({ action: 'save', scope: 'workspace', revision, settings: { library, binding } })
  assert.deepEqual(result.errors, [])
  assert.equal(result.effective.primary, 'local')
  return workspace.id
}

// Only the model peer is scripted. Each observed request went through the real
// AgentLoop, prompt assembly, provider registry and (for PTC) nested dispatcher.
export async function driver(ctx, load) {
  const { LlmAdapter, createUserMessage } = await load('llm')
  let pending = [], requests
  ctx.llm.registerAdapter([provider], new class extends LlmAdapter {
    async resolveModel(provider, id) { return { provider, id, name: id, toolUpdate: 'in-history', context: id === 'unpriced' ? undefined : { contextWindow: windows[id] } } }
    async *stream(request) {
      if (request.purpose === 'compaction') {
        yield { type: 'block-end', index: 0, block: { type: 'text', text: 'Summary of earlier turns.' } }
        yield { type: 'usage', usage: { inputTokens: 50000, outputTokens: 10 } }
        yield { type: 'finish', reason: { kind: 'stop' } }
        return
      }
      requests.push(request)
      if (pending[0]?.retry) {
        pending.shift()
        yield { type: 'finish', reason: { kind: 'error', failure: { code: 'UNKNOWN', message: 'offline attempt' } } }
        return
      }
      if (pending.length) {
        const { name, args } = pending.shift()
        yield { type: 'block-start', index: 0, blockType: 'tool-call' }
        yield { type: 'block-end', index: 0, block: { type: 'tool-call', id: randomUUID(), name, arguments: JSON.stringify(args) } }
        yield { type: 'finish', reason: { kind: 'tool-calls' } }
      } else {
        yield { type: 'block-end', index: 0, block: { type: 'text', text: 'done' } }
        yield { type: 'finish', reason: { kind: 'stop' } }
      }
    }
  }())

  return async function run(preset, resume, exercise, { deny, parentSession, cwd = project } = {}) {
    const options = { agentOptions: { provider, model: 'wide' },
      setup: async (scope, agent) => {
        if (!resume && !parentSession) await (await ctx.workspaceRegistry.resolveByPath(cwd))?.attachSession(agent.id)
        if (parentSession) {
          // A child-session input, not a delegation or simulated load result.
          const { snapshotSubagentDescriptor } = await load('subagent')
          agent.session.append('subagent/descriptor', snapshotSubagentDescriptor({
            mode: 'continuable', provider, label: 'Scoped permissions',
          }))
        }
        await ctx.agentPresets.mount(scope, preset)
        if (deny) scope.tools.restrict({ deny })
      } }
    const meta = { cwd, agentPreset: preset, ...(parentSession && { parentSession, origin: 'subagent', delegationDepth: 1 }) }
    const handle = resume ? await ctx.agents.resume({ ...options, resumeSessionId: resume })
      : await ctx.agents.create({ ...options, sessionId: randomUUID(), meta })
    const { agent } = handle
    try {
      assert.equal(ctx.agentPresets.composedPreset(agent.ctx), preset)
      async function turn(call, message = 'Continue.', kind = 'user', retry = false) {
        requests = []
        if (retry) ctx.once('agent/request-finish', async () => ({ kind: 'retry' }))
        // Arrays script consecutive tool steps without injecting another user turn.
        pending = Array.isArray(call) ? [...call] : call ? [call] : []
        if (retry) pending.unshift({ retry })
        const expected = pending.length + 1
        agent.followup(createUserMessage({ content: [{ type: 'text', text: message }], source: { kind } }))
        await agent.whenIdle()
        if (requests.length !== expected) {
          const tail = agent.session.ownEvents().slice(-6).map(e => [e.type, e.data?.error?.message, e.data?.reason])
          assert.fail(`${preset} ${call?.name ?? 'text'}: ${requests.length} requests; ${JSON.stringify(tail).slice(-600)}`)
        }
        const failedAttempt = retry ? requests.shift() : undefined
        if (Array.isArray(call)) return requests
        const [before, after] = requests
        const result = after?.messages.findLast(m => m.role === 'tool')
        if (call) assert.ok(result)
        return { before, after, result, failedAttempt, output: result && text(result) }
      }
      await exercise(turn, agent)
      return agent.id
    } finally { await handle.dispose() }
  }
}

export const skill = (name, extra = {}) => ({ name: 'skill', args: { name, ...extra } })
export const persist = (name, required) => skill(name, { mode: 'persistent', required })
export const use = request => ({ name: 'workflows_skill_use', args: { request } })
export const program = code => ({ name: 'run_code', args: { code, description: 'Use a local method for this step' } })

// Inspect the durable inner event independently of what run_code exposed.
export function calls(turn, agent) {
  return async (call, message, denied = false) => {
    const ptc = agent.session.header.agentPreset === 'ptc'
    const start = agent.session.ownEvents().length
    const request = ptc ? program(`await tools.${call.name}(${JSON.stringify(call.args)})`) : call
    const step = await turn(request, message)
    const { result, output } = step
    const reported = step.before.tools.map(tool => tool.name).filter(name => /skill|run_code/.test(name))
    assert.equal(result.isError, denied, `${agent.session.header.agentPreset}: ${reported}: ${output.slice(0, 300)}`)
    if (!ptc) {
      if (call.name !== 'skill' || denied || !output.includes('duplicate omitted.')) return step
      // The invocation still returned the complete original. The next request
      // may fold only this fresh copy, never the older displayed body.
      const original = agent.session.ownEvents().slice(start).find(e => e.type === 'tool/result'
        && e.surfaceOp === 'append' && e.data.message.toolCallId === result.toolCallId)
      assert.ok(original)
      const full = text(original.data.message)
      const content = body(call.args.name)
      assert.ok(full.includes(content))
      assert.equal(output, full.replace(content, `[Skill ${call.args.name}: duplicate omitted.]`))
      const previous = step.before.messages.find(m => m.role === 'tool' && text(m).includes(content))
      assert.ok(previous)
      assert.ok(step.after.messages.some(m => m.id === previous.id && text(m) === text(previous)))
      return { ...step, output: full }
    }
    const events = agent.session.ownEvents().slice(start).filter(e => e.type === 'tool/ptc-dispatch')
    assert.deepEqual(events.map(e => e.data.name), [call.name], output)
    const inner = events[0].data
    assert.equal(!!inner.isError, denied, text(inner).slice(0, 400))
    assert.doesNotMatch(output, /BEGIN-|END-|selected|reused|useId/)
    return { ...step, output: text(inner) }
  }
}
