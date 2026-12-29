import { withoutRecent } from './checkpoint.mjs'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { configure, sources, text } from './consumption-agent.mjs'
import { sdk } from './consumption-policy.mjs'
import { installArchive, operatorGateway, ready } from './switch.mjs'
import { leadSession, offline } from './delivery-agent.mjs'
import { bindArticles } from './delivery-document.mjs'

export function deliveryPolicy(workspaceId, { injectT = false, ticketWindowSize = 7, inputSummary = false } = {}) {
  const defaults = { workspace: { enabled: true }, ticketProgress: { enabled: true },
    ...(inputSummary ? { display: { inputSummary: true } } : {}),
    windows: { enabled: true, ticketWindowSize, runningSubagentLimit: 8 } }
  // T is an optional reference value, independent of responsibility reminders.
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

export function responsibilityTarget({ handle, sourceToken }) {
  assert.match(sourceToken, /^[0-9a-f]{64}$/)
  return { handle, expectedSource: sourceToken }
}

const list = { action: 'list' }
const grants = { lead: ['facts', 'link', 'report', 'inboxBody', 'inboxUpdate'], member: [], operator: ['facts', 'inboxBody', 'inboxUpdate'] }
const delivery = request => sources(request, 'workflows-delivery')
const identity = ({ itemId, version }) => ({ itemId, version })
const update = (operationId, to, items) => ({ action: 'update', operationId, refresh: true,
  changes: items.map(item => ({ ...identity(item), expectedStateRevision: item.stateRevision, to })) })

export function offersResponsibility(request, preset) {
  return preset === 'ptc' ? /^tools\.workflows_responsibility: \(args: [{]/m.test(sdk(request))
    : request.tools.some(tool => tool.name === 'workflows_responsibility')
}

function tools(request, preset, expected) {
  const names = preset === 'ptc' ? sdk(request).split('\n').map(line => /^tools\.(workflows_\w+): \(args: [{]/.exec(line)?.[1])
    : request.tools.map(t => t.name)
  assert(names.includes('workflows_record'))
  const declaration = preset === 'ptc' ? sdk(request).match(/^tools\.workflows_record: .*?\) => Promise</ms)?.[0]
    : JSON.stringify(request.tools.find(t => t.name === 'workflows_record').parameters)
  assert.match(declaration, /"read"/)
  assert.doesNotMatch(declaration, /"apply"|put-workflow|put-task-reference/)
  for (const retired of ['workflows_configureDelivery', 'workflows_window', 'workflows_decision', 'workflows_worktree', 'workflows_resource']) {
    assert(!names.includes(retired), retired)
  }
  assert.equal(names.includes('workflows_inbox'), expected)
  assert.equal(offersResponsibility(request, preset), expected)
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
  await bindArticles(agent, call, { workflowId: 'flow', crossBatch: true })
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
  const facts = await call('workflows_responsibility', list)
  assert.equal(facts.counts.unlinked, 7)
  assert.doesNotMatch(JSON.stringify(facts), /"(?:generation|lastGeneration|epoch|held|progress)":/)
  assert.deepEqual(facts.rows.map(row => row.handle), handles.map(localTicketId => ({ workflowId: 'flow', localTicketId })))
  assert(facts.rows.every(row => !row.links.length), 'a child or return does not assign an owner')
  const seventh = facts.rows.find(row => row.handle.localTicketId === 'chapter-7')
  const author = facts.members.find(m => m.name === 'alpha')
  assert(author?.memberRef)
  // Reading the document grants no responsibility. Link the owners explicitly before L1.
  const earlier = facts.members.find(m => m.name === 'charlie')
  assert(earlier?.memberRef)
  for (const [i, row] of facts.rows.entries()) {
    const receipt = await call('workflows_responsibility', { action: 'link', ...responsibilityTarget(row), slot: 'owner',
      operationId: 'prior-' + i, expectedRevision: 0, value: { role: 'owner', memberRef: earlier.memberRef,
        delegationVersion: '1', delegationRef: 'draft-' + i, scopeRef: 'draft' } })
    assert.equal(receipt.revision, 1)
  }
  await grant(2, { level: 'L1' })
  const b = await child('bravo', 'B original', false)
  const reminders = () => agent.session.ownEvents().filter(e => e.type === 'user/message'
    && e.data.source?.kind === 'workflows-delivery' && e.data.source.form === 'reminder')
  const initialHints = reminders()
  const eligible = requests.slice(-2).filter(r => offersResponsibility(r, preset))
  assert(eligible.length > 0)
  assert.equal(initialHints.length, eligible.length)
  // Only requests with the actual tool declaration are L1 opportunities.
  const requestHints = request => delivery(request).filter(m => m.source.form === 'reminder')
  const shown = eligible.map((request, i) => {
    const [hint] = requestHints(request)
    assert.equal(hint?.id, initialHints[i].data.id)
    return text(hint)
  })
  const link = { action: 'supersede', ...responsibilityTarget(seventh), expectedDelegationVersion: '1', operationId: 'owner-seven',
    slot: 'owner', expectedRevision: 1, value: { role: 'owner', memberRef: author.memberRef,
      delegationVersion: '2', delegationRef: 'proposal-7', scopeRef: 'whole-chapter' } }
  const linked = await call('workflows_responsibility', link)
  assert.equal(linked.revision, 2)
  // Scripted consumer: the verified owner link, not an earlier bookmark,
  // is the task action responding to alpha. Do not infer actions for other mail.
  const responseMs = Date.now() - firstA.receivedAt
  assert(Number.isSafeInteger(responseMs) && responseMs >= 0)
  const observed = await api('responsibility', { action: 'get', handle: seventh.handle })
  assert.equal(observed.rows[0].links[0].memberRef, author.memberRef)
  const later = await child('delta', 'A2 / new evidence', true)
  assert.equal(reminders().length, initialHints.length + 1)
  const nextEligible = requests.slice(-2).find(r => offersResponsibility(r, preset))
  assert(nextEligible)
  const [changed] = requestHints(nextEligible)
  assert.equal(changed?.id, reminders().at(-1).data.id)
  shown.push(text(changed))
  // No stale or repeated reminders on other requests, including tool continuations.
  const actual = requests.slice(boundary).flatMap(requestHints)
  assert.deepEqual(actual.map(m => m.id), reminders().map(e => e.data.id))
  assert.deepEqual(shown, reminders().map(e => text(e.data)))
  // Old C's stale state revision cannot swallow the currently selected C.
  const done = update('archive-old', 'done', [currentA, firstC])
  const receipt = await inbox(done)
  assert.deepEqual(receipt.results.map(row => row.status), ['applied', 'conflict'])
  const remaining = [c[0], old[0], a[1], c[1], ...b, ...later]
  const final = await inbox()
  verifyOriginals(final.items, remaining)
  assert.deepEqual(final.items.map(i => i.state), remaining.map((_, i) => i ? 'pending' : 'current'))
  const expectedRequests = 1 + 8 + (4 + handles.length) * 2 // in-flight + native inputs + four actions and seven setup calls
  assert.equal(requests.length - boundary, expectedRequests)
  assert.equal(summaries.length, 0)
  const compaction = ctx.agentPresets.serviceFor(agent, 'compaction')
  assert(await compaction.compactNow(agent, new AbortController().signal))
  assert(agent.session.ownEvents().some(e => e.type === 'compaction/summary'))
  assert.equal(summaries.length, 1)
  return { states: final.items.map(({ itemId, version, stateRevision, state }) => ({ itemId, version, stateRevision, state })), done,
    measurement: { shown, responseMs, originals: events.length + b.length + later.length, taskActions: 1,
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
      await bindArticles(agent, call)
      const { deliveryMap } = await readUnregistered(ctx, agent.id)
      assert.equal(deliveryMap.used, 7)
      const { leadRef, workspaceId, policyRevision } = await rpc(agent.id, 'deliverySettings')
      await rpc(agent.id, 'configureDelivery', { operationId: 'start', workspaceId, expectedPolicyRevision: policyRevision, confirmed: true, expectedGrantRevision: 0, enabled: true, leadRef, level, grants })
      // A caller-delivered child supplies a real member without adding mail to the burst.
      const run = await ctx.subagents.startActivation({ parent: agent, provider: 'spawn', name: 'editor',
        childId: randomUUID(), label: 'Check the introduction', agentPreset: 'standard',
        agentOptions: { provider: 'offline', model: 'wide' }, prompt: [{ type: 'text', text: 'Check the introduction.' }],
        signal: new AbortController().signal, delivery: 'caller' })
      try { assert.equal((await run.result).stopReason, 'completed') } finally { await run.dispose() }
      const { members, rows } = await call('workflows_responsibility', list)
      assert.deepEqual(rows.map(row => row.handle.localTicketId),
        ['C09/D01', 'C09/D02', 'C09/D03', 'C09/D04', 'C09/D05', 'C09/D06', 'C09/D07'])
      const { memberRef } = members.find(m => m.name === 'editor')
      await call('workflows_responsibility', { action: 'link', ...responsibilityTarget(rows[0]), slot: 'owner',
        operationId: 'editor', expectedRevision: 0, value: { role: 'owner', memberRef,
          delegationRef: 'intro', delegationVersion: '1', scopeRef: 'draft' } })
      const { steps, entries } = await burst(takeover)
      const hints = steps.flatMap(delivery).filter(m => m.source.form === 'reminder')
      if (level === 'L1') assert.equal(hints.length, 1, JSON.stringify({ phase, level,
        offered: steps.map(request => offersResponsibility(request, 'standard')),
        messages: steps.map(request => request.messages.filter(m => m.source?.senderSessionId).length) }))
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
