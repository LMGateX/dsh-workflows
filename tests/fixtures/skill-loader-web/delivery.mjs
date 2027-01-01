import { withoutRecent } from './checkpoint.mjs'
import assert from 'node:assert/strict'
import { configure, sources, text } from './consumption-agent.mjs'
import { sdk } from './consumption-policy.mjs'
import { installArchive, operatorGateway, ready } from './switch.mjs'
import { leadSession, offline } from './delivery-agent.mjs'
import { bindArticles } from './delivery-document.mjs'

export function deliveryPolicy(workspaceId, { injectT = false, ticketWindowSize = 7, inputSummary = false } = {}) {
  const defaults = { workspace: { enabled: true }, ticketProgress: { enabled: true },
    ...(inputSummary ? { display: { inputSummary: true } } : {}),
    windows: { enabled: true, ticketWindowSize, runningSubagentLimit: 8 } }
  const workspaceOverrides = injectT ? { [workspaceId]: { windows: { injectT: true } } } : {}
  return { policyVersion: 2, extensionEnabled: true, defaults, workspaceOverrides }
}

export async function initialize(ctx, install, options) {
  const rpc = operatorGateway(ctx)
  if (install) await installArchive(ctx, install)
  await ready(ctx)
  if (install) {
    const workspaceId = await configure(ctx, rpc)
    const policy = await rpc('savePolicy', { expectedRevision: 0, intent: deliveryPolicy(workspaceId, options) })
    assert.equal(policy.revision, 1)
    if (options?.injectT) assert.equal(policy.workspaceOverrides[workspaceId].windows.injectT, true)
  }
  return (sessionId, method, request = {}) => rpc(method, { input: { sessionId, request } })
}

// A mapped row must never cause a write to the historical identity ledger.
export async function readUnregistered(ctx, sessionId) {
  const view = await operatorGateway(ctx)('readSession', { sessionId })
  assert.equal(view.records.businessRevision, 0)
  assert.deepEqual(view.records.workflows, [])
  assert.deepEqual(view.records.taskReferences, [])
  assert.deepEqual(view.records.tickets, [])
  return view
}

export function userMapping(ctx, sessionId) {
  const rpc = operatorGateway(ctx)
  return request => rpc('documentMapping', { sessionId, request })
}

const list = { action: 'list' }
const grants = { lead: ['inboxBody', 'inboxUpdate'], member: [], operator: ['inboxBody', 'inboxUpdate'] }
const delivery = request => sources(request, 'workflows-delivery')
const identity = ({ itemId, version }) => ({ itemId, version })
const update = (operationId, to, items) => ({ action: 'update', operationId, refresh: true,
  changes: items.map(item => ({ ...identity(item), expectedStateRevision: item.stateRevision, to })) })

export function checkRetired(request, preset) {
  const names = preset === 'ptc' ? sdk(request).split('\n').map(line => /^tools\.(workflows_\w+): \(args: [{]/.exec(line)?.[1])
    : request.tools.map(t => t.name)
  // These main sessions can map documents independently of their inbox grant.
  assert.ok(names.includes('workflows_mapping'))
  for (const retired of ['record', 'assign', 'delegate', 'responsibility', 'team', 'audit', 'role', 'controls',
    'history', 'configureDelivery', 'window', 'decision', 'worktree', 'resource']) {
    assert(!names.includes('workflows_' + retired), retired)
  }
  return names
}

function tools(request, preset, expected) {
  const names = checkRetired(request, preset)
  assert.equal(names.includes('workflows_inbox'), expected)
}

function verifyOriginals(items, events) {
  assert.equal(items.length, events.length)
  for (const [index, event] of events.entries()) {
    const item = items[index]
    assert.equal(item.messageId, event.data.id)
    assert.equal(item.seq, event.seq)
    assert.equal(item.receivedAt, event.time)
    assert.equal(item.kind, event.data.source.kind)
    assert.equal(item.sender, event.data.source.senderSessionId)
    assert.deepEqual(item.blocks, event.data.content)
    assert(item.itemId && item.version)
  }
}

async function deliver(ctx, preset, rpc, { agent, turn, child, call, requests, summaries }) {
  const api = (method, request) => rpc(agent.id, method, request)
  const inbox = request => api('inbox', request ?? list)
  tools((await turn())[0], preset, false)
  const handles = ['B07/D20', 'B08/D20', 'X91/../private', 'chapter-4', 'C09/D05', 'C09/D06', 'chapter-7']
  await bindArticles(agent, userMapping(ctx, agent.id), { workflowId: 'flow', crossBatch: true })
  const { deliveryMap } = await readUnregistered(ctx, agent.id)
  assert.deepEqual(deliveryMap.rows.map(row => row.localTicketId), handles)
  const old = await child('before', 'Before cut', false)
  const initial = await api('deliverySettings')
  assert.equal(initial.enabled, false)
  assert.equal(initial.grantRevision, 0)
  const grant = (revision, overrides) => api('configureDelivery', { operationId: 'grant-' + revision,
    leadRef: initial.leadRef, workspaceId: initial.workspaceId, expectedPolicyRevision: initial.policyRevision, confirmed: true, expectedGrantRevision: revision, enabled: true, level: 'L0', grants, ...overrides })
  // Hold the scripted peer after the native sender is acknowledged, before append.
  let startSeq
  const boundary = requests.length
  const a = await child('alpha', 'A1 / 证据\nsecond line', false, async () => {
    startSeq = (await grant(0)).startSeq
  })
  const inserted = agent.session.ownEvents().find(e => e.type === 'agent/inbox/spliced'
    && e.data.inserted.some(message => message.id === a[0].data.id))
  assert(old[1].seq < inserted.seq && inserted.seq < startSeq && startSeq <= a[0].seq)
  assert.equal(requests.length - boundary, 3) // one existing in-flight request plus both native deliveries
  tools(requests.at(-1), preset, true)
  assert(requests.slice(boundary).every(request => !delivery(request).length))
  const first = await inbox()
  assert(first.complete && first.coverage.startSeq === startSeq)
  verifyOriginals(first.items, a)
  await assert.rejects(grant(1, { operationId: 'unknown-ref', carryRefs: ['not-a-native-message'] }))
  assert.equal((await api('deliverySettings')).grantRevision, 1)
  assert.deepEqual((await inbox()).items, first.items)
  await grant(1, { carryRefs: [old[0].data.id] })
  const c = await child('charlie', 'C original', true)
  const events = [old[0], ...a, ...c]
  const page = await call('workflows_inbox', list, preset === 'ptc')
  verifyOriginals(page.items, events)
  assert(page.items.every(item => item.state === 'pending' && item.stateRevision === 0))
  assert.deepEqual((await inbox()).items, page.items)
  const [, firstA, , firstC] = page.items
  await assert.rejects(inbox(update('duplicate', 'current', [firstA, firstA])))
  assert.deepEqual((await inbox()).items, page.items)
  const batch = update('select-both', 'current', [firstA, firstC])
  const chosen = await call('workflows_inbox', batch)
  assert.deepEqual(chosen.results.map(row => row.status), ['applied', 'applied'])
  assert(!delivery(requests.at(-1)).some(m => m.source.form === 'current'), 'already present originals must not be copied')
  const pending = await inbox()
  assert.deepEqual(pending.items, chosen.refresh.items)
  const [currentA, currentC] = pending.items
  assert.deepEqual([currentA, currentC].map(identity), [firstA, firstC].map(identity))
  assert.equal(currentA.state, 'current')
  assert.equal(currentC.state, 'current')
  const b = await child('bravo', 'B original', false)
  const later = await child('delta', 'A2 / new evidence', true)
  const shown = requests.slice(boundary).flatMap(delivery).filter(m => m.source.form === 'reminder').map(text)
  assert.deepEqual(shown, [])
  assert(!agent.session.ownEvents().some(e => e.type === 'user/message'
    && e.data.source?.kind === 'workflows-delivery' && e.data.source.form === 'reminder'))
  // Old C's stale state revision cannot swallow the currently selected C.
  const done = update('archive-old', 'done', [currentA, firstC])
  const receipt = await inbox(done)
  assert.deepEqual(receipt.results.map(row => row.status), ['applied', 'conflict'])
  const remaining = [c[0], old[0], a[1], c[1], ...b, ...later]
  const final = await inbox()
  verifyOriginals(final.items, remaining)
  assert.deepEqual(final.items.map(i => i.state), remaining.map((_, i) => i ? 'pending' : 'current'))
  const expectedRequests = 1 + 8 + 2 * 2 // in-flight + native inputs + inbox list and update
  assert.equal(requests.length - boundary, expectedRequests)
  assert.equal(summaries.length, 0)
  const compaction = ctx.agentPresets.serviceFor(agent, 'compaction')
  assert(await compaction.compactNow(agent, new AbortController().signal))
  assert(agent.session.ownEvents().some(e => e.type === 'compaction/summary'))
  assert.equal(summaries.length, 1)
  return { states: final.items.map(({ itemId, version, stateRevision, state }) => ({ itemId, version, stateRevision, state })), done,
    measurement: { shown, originals: events.length + b.length + later.length,
      extraRequests: requests.length - boundary - expectedRequests, summaries: summaries.length, uncachedInput: null } }
}

export async function exercise(ctx, { phase, install, sessions, level }, load) {
  const peer = await offline(ctx, load)
  const modes = ['standard', 'ptc']
  if (phase === 'burst' || phase === 'takeover-burst') {
    const takeover = phase === 'takeover-burst'
    const options = { injectT: true }
    if (takeover) await (await import('./delivery-takeover.mjs')).enable(ctx, install, options)
    const rpc = await initialize(ctx, takeover ? undefined : install, options)
    assert.ok(ctx.typert.local.get('workflowsControls/readSession'))
    assert.equal(ctx.typert.local.get('workflowsControls/applyInstrument'), undefined)
    let result
    await leadSession(ctx, peer, 'standard', undefined, async ({ agent, turn, burst, summaries, call }) => {
      await turn()
      await bindArticles(agent, userMapping(ctx, agent.id))
      const { deliveryMap } = await readUnregistered(ctx, agent.id)
      assert.equal(deliveryMap.used, 7)
      const { leadRef, workspaceId, policyRevision } = await rpc(agent.id, 'deliverySettings')
      await rpc(agent.id, 'configureDelivery', { operationId: 'start', workspaceId, expectedPolicyRevision: policyRevision, confirmed: true, expectedGrantRevision: 0, enabled: true, leadRef, level, grants })
      assert.deepEqual(deliveryMap.rows.map(row => row.localTicketId),
        ['C09/D01', 'C09/D02', 'C09/D03', 'C09/D04', 'C09/D05', 'C09/D06', 'C09/D07'])
      const { steps, entries } = await burst(takeover)
      const hints = steps.flatMap(delivery).filter(m => m.source.form === 'reminder')
      // L1 inbox reminders are for quiet continuations, not incoming native returns.
      assert.deepEqual(hints, [])
      const page = await call('workflows_inbox', list)
      verifyOriginals(page.items, entries)
      assert.deepEqual(page.coverage.phases, { uncommitted: 0, entered: 22, returned: 0, canceled: 0, duplicates: 0 })
      assert(page.complete && page.next === null)
      result = { originals: entries.length, attempts: steps.length, summaries: summaries.length, hints: hints.length }
    })
    return result
  }
  if (phase === 'delivery') {
    const rpc = await initialize(ctx, install, { injectT: true })
    const result = {}
    for (const preset of modes) {
      let saved
      const id = await leadSession(ctx, peer, preset, undefined, async session => {
        saved = await deliver(ctx, preset, rpc, session)
      })
      result[preset] = { id, ...saved }
    }
    return result
  }
  if (phase === 'restore' || phase === 'revoke') {
    const rpc = await initialize(ctx)
    for (const preset of modes) {
      const { id, states, done } = sessions[preset]
      const api = (method, request) => rpc(id, method, request)
      const cold = await api('inbox', list)
      assert.deepEqual(cold.items.map(({ itemId, version, stateRevision, state }) => ({ itemId, version, stateRevision, state })), states)
      assert.equal((await api('inbox', done)).replayed, true)
      // Reopen the actual lead before asking for a view gated on live workspace and Team identity.
      await leadSession(ctx, peer, preset, id, async ({ agent, turn }) => {
        const [before] = await turn()
        const { deliveryMap } = await readUnregistered(ctx, id)
        assert.equal(deliveryMap.configuration, 3)
        assert.equal(deliveryMap.used, 7)
        tools(before, preset, true)
        const restored = delivery(before).filter(m => m.source.form === 'current')
        assert.equal(restored.length, 1)
        assert.equal(restored[0].source.itemId, states[0].itemId)
        assert.equal(restored[0].source.version, states[0].version)
        assert.deepEqual(restored[0].content.slice(1), cold.items[0].blocks)
        assert(!delivery(before).some(m => text(m).includes('A2 / new evidence')))
        if (phase === 'restore') return
        const config = await api('deliverySettings')
        const drop = { operationId: 'remove-grants', enabled: false, leadRef: config.leadRef, workspaceId: config.workspaceId, expectedPolicyRevision: config.policyRevision, confirmed: true,
          level: 'L0', grants, expectedGrantRevision: config.grantRevision }
        const saved = await api('configureDelivery', drop)
        assert.equal(saved.enabled, false)
        for (const request of [list, done, { action: 'list', versions: [identity(cold.items[0])] }]) {
          await assert.rejects(api('inbox', request), error => {
            assert(!JSON.stringify(error).includes('C original'))
            return /access-denied|unavailable|denied/.test(error.message + error.code)
          })
        }
        const [revoked] = await turn()
        tools(revoked, preset, false)
        assert.deepEqual(delivery(revoked), [])
        assert(!withoutRecent(agent.session, revoked).messages.some(m => text(m).includes('C original')))
      })
    }
    return phase
  }
  assert.equal(phase, 'native')
  const counts = []
  for (const preset of modes) {
    await leadSession(ctx, peer, preset, undefined, async ({ child }) => {
      counts.push((await child('alpha', 'A1', preset === 'ptc')).length)
    })
  }
  return counts
}
