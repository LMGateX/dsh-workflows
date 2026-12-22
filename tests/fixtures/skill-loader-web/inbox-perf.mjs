import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, readdir, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { clock, summarize } from '../inbox-stats.mjs'
import { leadSession, offline } from './delivery-agent.mjs'
import { initialize } from './delivery.mjs'
import { operatorGateway } from './switch.mjs'

// Real Web profile + AgentLoop, offline scripted adapter. Give each fresh lead
// the same cold history, without executing child turns or scheduling mail.
async function history(ctx, session, members) {
  for (let i = 0; i < members; i++) {
    const childId = randomUUID(), childCreatedAt = session.header.createdAt + i
    const file = await ctx.sessionPersistence.create({ version: 4, id: childId, createdAt: childCreatedAt,
      origin: 'subagent', parentSession: session.header.id, delegationDepth: 1, cwd: session.header.cwd, isSeeded: false })
    try { await file.flush() } finally { await file.close() }
    session.append('subagent/catalog', { version: 3, childId, childCreatedAt, mode: 'continuable',
      name: 'archive-' + i, label: 'Archived' })
  }
}

async function measure(ctx, model, { agent, requests, summaries }, offered, wide) {
  const { session } = agent, samples = [], n = 30
  const { script } = model.peer(agent.id)
  // At production-like size measure empty steps, not the cost of asking the
  // host for a separate full child listing on every model tool invocation.
  const call = wide ? { name: 'read', args: { file_path: join(session.header.cwd, 'methods/example/SKILL.md') } }
    : { name: 'list_agents', args: {} }
  for (let i = 0; i < n; i++) script.push(() => call)
  // Do not include startup, the first step or time between turns.
  const offset = requests.length
  let elapsed
  const off = ctx.on('session/event', (receiver, event) => {
    if (receiver !== session) return
    if (event.type === 'step/end') elapsed = clock()
    if (event.type === 'step/start' && elapsed) samples.push(elapsed())
  })
  try {
    agent.followup(model.createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'Inspect members.' }] }))
    await agent.whenIdle()
  } finally { off() }
  const work = requests.slice(offset)
  assert.equal(work.length, n + 1)
  assert.equal(samples.length, n)
  assert.equal(summaries.length, 0)
  for (const [i, request] of work.entries()) {
    assert.equal(request.tools.some(t => t.name === 'workflows_inbox'), offered)
    if (i) assert.equal(request.messages.findLast(m => m.role === 'tool')?.isError, false)
  }
  return { requests: work.length, gaps: samples.length, gapMs: summarize(samples.map(s => s.wall)),
    mainMs: summarize(samples.map(s => s.cpu)) }
}

export async function exercise(ctx, { install, projects, states, members }, load) {
  const model = await offline(ctx, load)
  const invoke = await initialize(ctx, install)
  const { id: workspaceId } = await ctx.workspaceRegistry.resolveByPath(join(process.cwd(), 'project'))
  const rpc = operatorGateway(ctx)
  async function toggle(enabled) {
    const prior = await rpc('readInboxSettings', { input: { workspaceId } })
    assert.equal(prior.effective, !enabled)
    await rpc('saveInboxSettings', { input: { workspaceId, expectedRevision: prior.revision, enabled } })
  }
  const report = {}
  for (const state of states) {
    if (state !== 'never' && !report.open) await toggle(true)
    await leadSession(ctx, model, 'standard', undefined, async lead => {
      await history(ctx, lead.agent.session, members)
      const root = await realpath(ctx.sessionPersistence.root)
      assert(root.startsWith(process.cwd() + '/'))
      const dirs = async () => (await readdir(root, { withFileTypes: true })).filter(entry => entry.isDirectory()).length
      for (let i = await dirs(); i < projects; i++) await mkdir(join(root, `--project-${i}--`))
      assert.equal(await dirs(), projects)
      await lead.turn()
      if (state === 'closed') {
        assert.equal((await invoke(lead.agent.id, 'deliverySettings')).takeover, true)
        await toggle(false)
      }
      report[state] = await measure(ctx, model, lead, state !== 'never', members > 8)
      assert.equal((await invoke(lead.agent.id, 'deliverySettings')).takeover, state === 'open')
    })
  }
  return report
}
