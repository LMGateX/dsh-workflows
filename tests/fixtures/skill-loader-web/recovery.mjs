import assert from 'node:assert/strict'
import { body, calls, configure, driver, program, section, sources, text, use } from './consumption-agent.mjs'
import { leadSession, offline } from './delivery-agent.mjs'
import { installArchive, operatorGateway, ready, saveNext, verifyInstalledArchive } from './switch.mjs'

const managed = request => sources(request, 'workflows-skill-use')
const events = (session, type) => session.ownEvents().filter(e => e.type === type)
const tool = 'workflows_skill_use'
const open = (call, skill, expectedRevision) => call(tool, { action: 'select', skill, expectedRevision,
  operationId: 'open-' + expectedRevision, reason: 'Check the example' })
const end = (call, useId, expectedRevision) => call(tool, { action: 'end', useId, expectedRevision, operationId: 'end-' + expectedRevision })

function methodPosition(session, name) {
  return session.surface.nodes.find(seq => {
    const event = session.eventAt(seq)
    return event.type === 'user/message' && event.data.source.kind === 'workflows-skill-use' && text(event.data).includes(body(name))
  })
}

async function compact(ctx, peer, { agent, turn, call, requests, summaries }) {
  const { session } = agent
  const compaction = ctx.agentPresets.serviceFor(agent, 'compaction')
  const adapter = peer.peer(agent.id)
  await turn(program("inspect('large-output-'.repeat(1600))"), 'Earlier user facts. '.repeat(100))
  assert.equal((await open(call, 'review', 0)).status, 'selected')
  const early = session.surface.nodes.at(-1)
  const tail = await open(call, 'editor', 1)
  assert.equal((await open(call, 'example', 2)).status, 'selected')
  assert.equal(tail.status, 'selected')
  assert.equal((await end(call, tail.use.useId, 3)).status, 'ended')
  const before = structuredClone(managed(requests.at(-1)))
  const position = name => methodPosition(session, name)
  const retired = position('editor'), active = position('example'), covered = position('review')
  assert.ok(covered <= early && retired > early && active > early)
  const old = session.eventAt(retired).data.id
  const pruner = ctx.agentPresets.serviceFor(agent, 'toolResultPruner')
  const { pruned } = pruner.pruneSession(session)
  assert.equal(pruned.length, 1)
  const [trimmed] = await turn()
  assert.ok(trimmed.messages.some(m => m.role === 'tool' && /large-output.*middle pruned/s.test(text(m))))
  const retained = [structuredClone(managed(trimmed))]
  assert.equal(summaries.length, 0)

  const stop = new AbortController()
  adapter.onSummary = () => stop.abort()
  await assert.rejects(compaction.compactNow(agent, stop.signal))
  delete adapter.onSummary
  assert.equal(summaries.length, 1)
  assert.equal(events(session, 'compaction/summary').length, 0)
  assert.equal(events(session, 'compaction/start').length, 1)
  const [interrupted] = await turn()
  retained.push(structuredClone(managed(interrupted)))

  // compactRegion requires a live turn. The peer holds its reply while the
  // native service replaces only the earlier span, leaving the later tail.
  let committed
  adapter.script.push(async () => {
    const start = session.surface.nodes.find(seq => session.eventAt(seq).type === 'user/message')
    committed = await compaction.compactRegion(start, early, agent, new AbortController().signal)
    return 'Continue after the checkpoint.'
  })
  await turn()
  assert.ok(committed)
  assert.equal(summaries.length, 2)
  for (const request of summaries) assert.doesNotMatch(request.messages.map(text).join(''), /BEGIN-review|BEGIN-editor/)
  const [summary] = events(session, 'compaction/summary')
  assert.equal(summary.data.shadowedRange.end, early)
  assert.ok(summary.data.shadowedSeqs.includes(covered))
  assert.ok(!summary.data.shadowedSeqs.includes(retired))
  const [after] = await turn()
  assert.equal(position('editor'), undefined)
  assert.equal(session.eventAt(retired).data.id, old)
  assert.equal(position('example'), active)
  assert.equal(section(after).split(body('example')).length, 2)
  assert.equal(section(after).split(body('review')).length, 2)
  assert.doesNotMatch(section(after), /BEGIN-editor/)
  assert.deepEqual(await call(tool, { action: 'check', required: ['review', 'example'] }), { status: 'complete' })
  assert.deepEqual(managed(requests.at(-1)), managed(after))
  for (const snapshot of retained) assert.deepEqual(snapshot, before)
  return { pruned: pruned.length, interrupted: events(session, 'compaction/end').filter(e => e.data.error).length,
    committed: events(session, 'compaction/summary').length }
}

// Replay the high-risk shapes rather than replaying a private conversation or
// attributing a provider cache price to the local offline peer.
async function prefix({ agent, call, turn, requests, summaries }) {
  const names = ['review', 'editor', 'example', 'report', 'merge', 'verify', 'release']
  let revision = 0
  async function select(name) {
    const opened = await open(call, name, revision++)
    assert.equal(opened.status, 'selected')
    return opened.use.useId
  }
  async function retire(id) {
    assert.equal((await end(call, id, revision++)).status, 'ended')
  }
  const first = await select('review')
  await retire(first)
  const active = [await select('review')]
  assert.notEqual(first, active[0])
  for (const name of ['editor', 'example']) {
    await retire(await select(name))
    await turn()
    active.push(await select(name))
  }
  for (const name of names.slice(3)) active.push(await select(name))
  const batch = active.map(useId => ({ action: 'end', useId, expectedRevision: revision, operationId: `close-${revision++}` }))
  const [, final] = await turn(program(batch.map(request =>
    `inspect((await tools.workflows_skill_use(${JSON.stringify({ request })})).status)`).join('; ')))
  assert.equal(text(final.messages.findLast(m => m.role === 'tool')).match(/ended/g)?.length, 7)
  const closed = events(agent.session, 'tool/ptc-dispatch').slice(-7).map(e => JSON.parse(text(e.data)))
  assert.deepEqual(closed.map(row => row.revision), batch.map(row => row.expectedRevision + 1))
  assert.equal(summaries.length, 0)
  let prior = []
  const appended = requests.map(request => {
    const blocks = managed(request)
    assert.deepEqual(blocks.slice(0, prior.length), prior, 'history must be append-only without priced evidence')
    const added = blocks.slice(prior.length)
    prior = blocks
    return added.map(m => m.source.form)
  })
  for (const name of names) {
    assert.equal(section(final).split(body(name)).length, 2)
    assert.ok(text(prior.at(-1)).includes(`${name}: last use ended`))
  }
  assert.deepEqual(appended.at(-1), ['uses'])
  return appended
}

// Stock automatic compaction rejects a route with no contextWindow before a
// tool can run. Use its supported manual-only setting for this route alone.
export async function prepare({ phase }, load, sdk) {
  if (phase !== 'unknown') return []
  const { loadOverlayPatches } = await load('app-boot')
  const path = sdk.resolve('@deepseek-ai/dsh-web-app/presets/standard.patch.yml')
  const standard = loadOverlayPatches('web-test', path)[0].insert[0]
  const group = standard.config.plugins.find(row => row.id === 'compaction')
  group.config.find(row => row.id === 'compaction-basic').config = { auto: false }
  return [standard]
}

async function unpriced(run) {
  await run('standard', undefined, async (turn, agent) => {
    const call = calls(turn, agent)
    const select = (skill, expectedRevision) => use({ action: 'select', skill, expectedRevision,
      operationId: `open-${skill}`, reason: 'Test capacity' })
    const original = JSON.parse((await call(select('review', 0))).output)
    agent.model.select({ provider: 'offline', model: 'unpriced' })
    const check = await call(use({ action: 'check', required: ['review'] }))
    assert.equal(check.before.model, 'unpriced')
    assert.equal(agent.session.requestContext().contextWindow, undefined)
    assert.deepEqual(JSON.parse(check.output), { status: 'unknown', reason: 'unverified' })
    assert.match((await call(select('editor', 1), undefined, true)).output, /headroom|capacity/i)
    const closed = await call(use({ action: 'end', useId: original.use.useId, expectedRevision: 1, operationId: 'close' }))
    assert.equal(JSON.parse(closed.output).status, 'ended')
    assert.deepEqual(JSON.parse((await call(use({ action: 'list' }))).output).uses, [])
  })
  return 'released'
}

async function policy(rpc, mode, persistentUse = true) {
  const { revision, ...prior } = await rpc('readPolicy', {})
  const defaults = { skills: { persistentUse }, recovery: { mode } }
  const saved = await rpc('savePolicy', { expectedRevision: revision, intent: { ...prior, policyVersion: 2, defaults } })
  assert.equal(saved.revision, revision + 1)
  assert.deepEqual(saved.defaults, defaults)
  assert.equal(saved.extensionEnabled, false)
  return saved
}

async function revoke(ctx, peer, rpc) {
  for (const mode of ['smart', 'compression']) {
    const prior = await policy(rpc, mode)
    await assert.rejects(policy(rpc, 'not-a-mode'))
    assert.deepEqual(await rpc('readPolicy', {}), prior)
    const id = await leadSession(ctx, peer, 'standard', undefined, async ({ turn, call, summaries, requests }) => {
      const review = await open(call, 'review', 0)
      await open(call, 'editor', 1)
      await end(call, review.use.useId, 2)
      const prior = structuredClone(managed(requests.at(-1)))
      assert.match(section(requests.at(-1)), /BEGIN-review/)
      assert.match(section(requests.at(-1)), /BEGIN-editor/)
      await policy(rpc, mode, false)
      const [disabled] = await turn()
      assert.deepEqual(managed(requests.at(-2)), prior)
      assert.doesNotMatch(section(disabled), /BEGIN-review|BEGIN-editor/)
      assert.equal(summaries.length, 0)
      await policy(rpc, mode, true)
    })
    await leadSession(ctx, peer, 'standard', id, async ({ call, requests }) => {
      assert.deepEqual((await call(tool, { action: 'list' })).uses, [])
      assert.doesNotMatch(section(requests.at(-1)), /BEGIN-review|BEGIN-editor/)
      const closed = await call(tool, { action: 'list', state: 'closed' })
      assert.equal(closed.uses.length, 2)
      assert.equal(closed.uses.find(row => row.skill === 'editor').cause, 'persistent-use-disabled')
    })
  }
  return 'revoked'
}

// A single turn matters: rc.4 reports disjoint misses and cache reads on each
// committed assistant message. Only the offline model supplies these samples.
async function priced(ctx, peer, rpc, mode, closeout) {
  // readSession exposes the last recovery reason only to an authorized reader.
  const { revision } = await rpc('readPolicy', {})
  await rpc('savePolicy', { expectedRevision: revision, intent: { policyVersion: 2, extensionEnabled: true,
    defaults: { workspace: { enabled: true }, recovery: { mode } }, workspaceOverrides: {} } })
  let result
  await leadSession(ctx, peer, 'ptc', undefined, async ({ agent, requests, call, summaries }) => {
    const { session } = agent
    const model = peer.peer(agent.id)
    const current = name => methodPosition(session, name)
    const names = closeout ? ['review', 'editor', 'example', 'merge', 'verify', 'release', 'chapter'] : ['review', 'chapter']
    const uses = []
    for (const name of names) uses.push((await open(call, name, uses.length)).use.useId)
    const positions = names.map(current)
    const active = positions[0], old = positions.at(-1)
    assert.ok(active < old)
    const start = requests.length
    const warm = 16
    const invoke = request => `await tools.workflows_skill_use(${JSON.stringify({ request })})`
    const check = program(`inspect((${invoke({ action: 'check', required: ['review'] })}).status)`)
    const close = (useId, i) => invoke({ action: 'end', useId, operationId: `retire-${i}`, expectedRevision: uses.length + i })
    const ends = (closeout ? uses : uses.slice(-1)).map((id, i) => `inspect((${close(id, i)}).status)`)
    const add = { action: 'select', skill: 'appendix', operationId: 'another', expectedRevision: 3, reason: 'Check another method' }
    const next = { action: 'end', operationId: 'retire-appendix', expectedRevision: 4 }
    const script = [...Array(warm).fill(check), program(ends.join('; '))]
    if (!closeout) script.push(check, program(`const extra = ${invoke(add)}; inspect(extra.status)`),
      program(`inspect((await tools.workflows_skill_use({ request: { ...${JSON.stringify(next)}, useId: extra.use.useId } })).status)`), check)
    model.script.push(...script.map(action => () => action))
    let previous = 0
    model.usage = () => {
      const total = ctx.tokenMeter.measure(session).totalTokens
      const cacheReadTokens = Math.min(previous, total - 20)
      previous = total
      return { inputTokens: total - cacheReadTokens, cacheReadTokens, outputTokens: 10 }
    }
    agent.followup(peer.createUserMessage({ content: [{ type: 'text', text: 'Continue reviewing.' }], source: { kind: 'user' } }))
    await agent.whenIdle()
    const steps = requests.slice(start)
    assert.equal(steps.length, script.length + 1)
    const emitted = events(session, 'assistant/message').slice(start)
    assert.equal(emitted.length, steps.length)
    assert.ok(emitted.slice(1, warm).every(({ data: { usage } }) => usage.inputTokens > 0 && usage.cacheReadTokens > 0))
    const statuses = steps.slice(1).map(r => text(r.messages.findLast(m => m.role === 'tool')).trim())
    assert.deepEqual(statuses.slice(0, warm), Array(warm).fill('complete'))
    if (closeout) {
      assert.deepEqual(statuses[warm].split('\n'), Array(7).fill('ended'))
      for (const name of names) assert.ok(section(steps.at(-1)).includes(`${name}: last use ended`))
    } else assert.deepEqual(statuses.slice(warm), ['ended', 'complete', 'selected', 'ended', 'complete'])
    const reason = (await rpc('readSession', { sessionId: agent.id })).recoveryReason
    const reclaimed = current('chapter') === undefined
    if (closeout) assert.deepEqual(names.map(current), positions, reason)
    else assert.equal(current('review'), active)
    assert.ok(section(steps[warm]).includes(body('chapter')))
    assert.equal(section(steps[warm + 1]).includes(body('chapter')), !reclaimed, reason)
    assert.equal(section(steps.at(-1)).includes(body('chapter')), !reclaimed)
    if (!closeout) {
      const appendix = request => managed(request).find(m => text(m).includes(body('appendix')))
      const second = appendix(steps[warm + 3])
      assert.ok(second)
      assert.equal(appendix(steps.at(-1))?.id, second.id)
    }
    assert.equal(summaries.length, 0)
    if (!reclaimed) assert.equal(current('chapter'), old)
    assert.ok(text(session.eventAt(old).data).includes(body('chapter')))
    result = { reclaimed, reason, steps: steps.length }
  })
  return result
}

async function toggle(ctx, peer, rpc, mode) {
  await policy(rpc, mode)
  await leadSession(ctx, peer, 'standard', undefined, async ({ turn, requests, call, summaries }) => {
    const { use } = await open(call, 'review', 0)
    assert.equal((await end(call, use.useId, 1)).status, 'ended')
    const prior = requests.at(-1)
    assert.match(section(prior), /BEGIN-review/)
    assert.match(section(prior), /review: last use ended/)
    const length = requests.length
    await policy(rpc, mode, false)
    await policy(rpc, mode, true)
    assert.equal(requests.length, length)
    const [after] = await turn()
    assert.doesNotMatch(section(after), /BEGIN-review/)
    assert.deepEqual((await call(tool, { action: 'list' })).uses, [])
    assert.deepEqual((await call(tool, { action: 'list', state: 'closed' })).uses.map(row => row.useId), [use.useId])
    assert.equal(summaries.length, 0)
  })
  return 'withdrawn'
}

export async function exercise(ctx, { install, phase, mode }, load) {
  if (install) await installArchive(ctx, install)
  await ready(ctx)
  await verifyInstalledArchive(ctx)
  const rpc = operatorGateway(ctx)
  if (install) {
    await configure(ctx, rpc, { extraMethods: ['report', 'merge', 'verify', 'release'] })
    await saveNext(ctx, true)
    return 'installed'
  }
  if (phase === 'unknown') return unpriced(await driver(ctx, load))
  const peer = await offline(ctx, load)
  if (phase === 'off-on') return toggle(ctx, peer, rpc, mode)
  if (phase === 'priced' || phase === 'closeout') return priced(ctx, peer, rpc, mode, phase === 'closeout')
  if (phase === 'revoke') return revoke(ctx, peer, rpc)
  if (phase === 'compact') await policy(rpc, 'compression')
  let result
  assert.ok(['compact', 'prefix'].includes(phase))
  await leadSession(ctx, peer, 'ptc', undefined, async session => {
    result = phase === 'compact' ? await compact(ctx, peer, session) : await prefix(session)
  })
  return result
}
