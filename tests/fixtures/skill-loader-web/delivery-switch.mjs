import { withoutRecent } from './checkpoint.mjs'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { leadSession, offline } from './delivery-agent.mjs'
import { paused } from './delivery-interleaved.mjs'
import { initialize } from './delivery.mjs'
import { operatorGateway } from './switch.mjs'
import { program, text } from './consumption-agent.mjs'
import { sdk } from './consumption-policy.mjs'

const queued = agent => [...agent.inbox.nextStep, ...agent.inbox.nextTurn].map(m => m.id)
const signed = m => m.source?.senderSessionId || m.source?.kind === 'workflows-inbox'

// Hold only the model response. The child sends through the real tool while the
// lead is busy; observe the native splice before saving the workspace setting.
async function switchDuringSend(ctx, model, agent, send, toggle) {
  const started = Promise.withResolvers(), release = Promise.withResolvers(), inserted = Promise.withResolvers()
  model.peer(agent.id).script.push(async () => { started.resolve(); await release.promise; return 'Ready.' })
  agent.followup(model.createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'Check progress.' }] }))
  const off = ctx.on('session/event', (session, event) => {
    if (session !== agent.session || event.type !== 'agent/inbox/spliced') return
    const mail = event.data.inserted.find(m => m.source?.kind === 'agent-message')
    if (mail) inserted.resolve(mail.id)
  })
  let pending
  try {
    await Promise.race([started.promise, agent.whenIdle()])
    pending = send()
    const id = await Promise.race([inserted.promise, pending])
    assert.deepEqual(queued(agent), [id])
    await toggle()
    assert.deepEqual(queued(agent), [id])
  } finally {
    off()
    release.resolve()
    await pending
  }
}

const listCall = preset => preset === 'ptc'
  ? program('inspect(JSON.stringify(await tools.workflows_inbox({request:{action:"list"}})))')
  : { name: 'workflows_inbox', args: { request: { action: 'list' } } }
const containsManagedBody = request => /(?:HEAD-|中段-|TAIL-)(?:active|crossing)/.test(JSON.stringify(request.messages))

async function list(agent, turn, preset) {
  const start = agent.session.seq
  const [, after] = await turn(listCall(preset))
  const outer = after.messages.findLast(m => m.role === 'tool')
  assert.equal(outer?.isError, false)
  const page = JSON.parse(text(outer))
  assert(page.complete && !page.coverage.gap)
  if (preset === 'ptc') {
    const events = await agent.session.readEvents(start, agent.session.seq)
    const nested = events.filter(e => e.type === 'tool/ptc-dispatch')
    assert.deepEqual(nested.map(e => e.data.name), ['workflows_inbox'])
    assert.equal(nested[0].data.rootCallId, outer.toolCallId)
    // Reused originals can be references in the outer view, not in the tool value.
    const inner = JSON.parse(text(nested[0].data))
    assert.deepEqual(inner.items.map(i => i.messageId), page.items.map(i => i.messageId))
  }
  return page.items
}

async function scenario(ctx, model, preset, toggle, { agent, turn, call, requests, summaries }) {
  await turn()
  const children = [], delivered = [], routes = []
  async function letter(key, enabled) {
    const start = agent.session.seq, initial = requests.length
    const send = async () => { children.push(await paused(ctx, model.peer, agent, preset, key, key, false)) }
    if (enabled === undefined) await send()
    else await switchDuringSend(ctx, model, agent, send, () => toggle(enabled))
    const child = children.at(-1)
    const events = await agent.session.readEvents(start, agent.session.seq)
    const splices = events.filter(e => e.type === 'agent/inbox/spliced')
    const arrivals = splices.filter(e => e.data.inserted.some(signed))
    assert.equal(arrivals.length, 1)
    const [arrival] = arrivals, [mail] = arrival.data.inserted
    assert.equal(mail.source.senderSessionId, child.childId)
    assert.equal(mail.source.kind, 'agent-message')
    assert.equal(mail.content[1].text, `HEAD-${key}\n中段-${key}: "sample" \\ TAIL-${key}`)
    if (preset === 'ptc') assert.equal(mail.id, child.messageId)
    const claims = splices.filter(e => e.seq > arrival.seq && e.data.removedCount && !e.data.outcome)
    assert.deepEqual(claims.map(e => e.data.removedCount), [1])
    assert.deepEqual(queued(agent), [])
    const commits = events.filter(e => e.type === 'user/message' && signed(e.data))
    assert.equal(commits.length, 1)
    const entered = events.filter(e => e.type === 'step/start' && claims[0].seq < e.seq && e.seq < commits[0].seq)
    assert.equal(entered.length, 1)
    const { data } = commits[0]
    const notice = data.source.kind === 'workflows-inbox'
    if (notice) {
      assert.equal(data.source.form, 'notice')
      assert.equal(data.source.seq, arrival.seq)
      assert.equal(data.source.messageId, mail.id)
      assert.equal(data.source.senderSessionId, child.childId)
      assert.notEqual(data.id, mail.id)
    } else {
      assert.equal(data.id, mail.id)
      assert.deepEqual(data.content, mail.content)
      assert.deepEqual(data.source, mail.source)
    }
    routes.push(notice ? 'notice' : 'native')
    delivered.push(data)
    assert.equal(requests.length - initial, enabled === undefined ? 1 : 2)
    const actual = requests.at(-1).messages.filter(signed)
    assert.deepEqual(actual.map(m => m.id), delivered.map(m => m.id))
    assert.deepEqual(actual.at(-1).content, data.content)
    assert.deepEqual(actual.at(-1).source, data.source)
    return mail
  }
  try {
    await letter('early', true)
    const before = await list(agent, turn, preset)
    assert.deepEqual(before.map(i => i.messageId), [], 'pre-enable queue is outside the workspace grant')
    const first = await letter('active')
    const second = await letter('crossing', false)
    await letter('later')
    assert(!requests.some(containsManagedBody), 'notice path exposed the original before list')
    const items = await list(agent, turn, preset)
    assert.deepEqual(items.map(i => i.messageId), [first.id, second.id])
    assert.deepEqual(items.map(i => i.blocks), [first.content, second.content])
    assert.deepEqual(items.map(i => i.state), ['pending', 'pending'])
    assert.equal(summaries.length, 0)

    // Closing acquisition preserves the right to select and restore an old item.
    // Explicitly revoke it separately and check the next real work request.
    const { itemId, version } = items[0]
    const selected = await call('workflows_inbox', { action: 'update', operationId: 'select',
      changes: [{ itemId, version, expectedStateRevision: 0, to: 'current' }] })
    assert.equal(selected.results[0].status, 'applied')
    const compaction = ctx.agentPresets.serviceFor(agent, 'compaction')
    assert(await compaction.compactNow(agent, new AbortController().signal))
    assert.equal(summaries.length, 1)
    const [restored] = await turn()
    const current = restored.messages.filter(m => m.source?.kind === 'workflows-delivery' && m.source.form === 'current')
    assert.deepEqual(current.map(m => m.source.itemId), [itemId])
    assert.deepEqual(current[0].content.slice(1), first.content)
    const rpc = operatorGateway(ctx)
    const settings = () => rpc('deliverySettings', { input: { sessionId: agent.id, request: {} } })
    const prior = await settings()
    assert.equal(prior.takeover, false)
    assert.equal(prior.enabled, true)
    await rpc('configureDelivery', { input: { sessionId: agent.id, request: { operationId: 'revoke',
      enabled: false, leadRef: prior.leadRef, workspaceId: prior.workspaceId, expectedPolicyRevision: prior.policyRevision, confirmed: true, expectedGrantRevision: prior.grantRevision, level: 'L0', grants: prior.grants } } })
    assert.equal((await settings()).enabled, false)
    const [revoked, denied] = await turn(listCall(preset))
    if (preset === 'ptc') assert.doesNotMatch(sdk(revoked), /^tools\.workflows_inbox: /m)
    else assert(!revoked.tools.some(t => t.name === 'workflows_inbox'))
    assert.equal(denied.messages.findLast(m => m.role === 'tool')?.isError, true)
    for (const request of [restored, revoked, denied]) {
      assert(containsManagedBody(request), 'stock history still quotes the earlier result')
      assert.deepEqual(request.messages.filter(m => m.source?.kind === 'compact-checkpoint'),
        restored.messages.filter(m => m.source?.kind === 'compact-checkpoint'))
    }
    assert(!containsManagedBody(withoutRecent(agent.session, revoked)) && !containsManagedBody(withoutRecent(agent.session, denied)), 'revoked request recovered a body')
    return routes
  } finally {
    for (const child of children) await child.dispose()
  }
}

export async function exercise(ctx, { install, preset }, load) {
  const model = await offline(ctx, load)
  await initialize(ctx, install)
  const { id: workspaceId } = await ctx.workspaceRegistry.resolveByPath(join(process.cwd(), 'project'))
  const rpc = operatorGateway(ctx)
  const read = () => rpc('readInboxSettings', { input: { workspaceId } })
  async function toggle(enabled) {
    const prior = await read()
    assert.equal(prior.effective, !enabled)
    await rpc('saveInboxSettings', { input: { workspaceId, expectedRevision: prior.revision, enabled } })
    assert.equal((await read()).effective, enabled)
  }
  let result
  await leadSession(ctx, model, preset, undefined, async session => {
    result = await scenario(ctx, model, preset, toggle, session)
  })
  return result
}
