import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { on } from 'node:events'
import { join } from 'node:path'
import { mapping, decisionMapping, writeDecisions, writeDocument, writeGroupedLog, checkGroupedLog } from './delivery-document.mjs'
import { text } from './consumption-agent.mjs'
import { leadSession, offline } from './delivery-agent.mjs'
import { paused } from './delivery-interleaved.mjs'
import { send } from './delivery-takeover.mjs'
import { checkRetired, initialize, readUnregistered, userMapping } from './delivery.mjs'
import { operatorGateway, verifyInstalledArchive } from './switch.mjs'
export { prepare } from './browser-host.mjs'

// Wake the same sender through the real lead tool, then acknowledge only the new versions.
async function round(ctx, session, sender, number) {
  const { agent, turn, call } = session
  const end = Promise.withResolvers()
  const off = ctx.on('subagent/end', info => {
    if (info.id === sender.childId && info.parentSessionId === agent.id) end.resolve(info.stopReason)
  })
  try {
    sender.child.script.push(async () => {
      await agent.whenIdle()
      return { name: 'send_message', args: { agent: 'lead', message: `Follow-up ${number}` } }
    }, async () => { await agent.whenIdle(); return 'Finished.' })
    await turn({ name: 'send_message', args: { agent: 'archive', message: `Check ${number}` } })
    assert.equal(await end.promise, 'completed')
    await agent.whenIdle()
    const page = await call('workflows_inbox', { action: 'list' })
    const later = page.items.slice(-2)
    assert.deepEqual(later.map(i => i.senderSessionId), [sender.childId, sender.childId])
    assert.deepEqual(later.map(i => i.kind), ['agent-message', 'subagent-settled'])
    const changes = later.slice(0, number === 3 ? 1 : 2).map(({ itemId, version }) =>
      ({ itemId, version, expectedStateRevision: 0, to: 'done' }))
    const result = await call('workflows_inbox', { action: 'update', operationId: `round-${number}`, changes })
    assert.deepEqual(result.results.map(r => r.status), changes.map(() => 'applied'))
  } finally { off() }
}

// Drive one real child through 64 distinct sends. Its settlement is item 65.
// Bodies alone exceed a list page; make the browser prove it assembled the cut.
async function mailbox(ctx, peer, agent) {
  const sender = await paused(ctx, peer.peer, agent, 'standard', 'editor', 'first', false)
  try {
    const message = i => ({ name: 'send_message', args: { agent: 'lead', message: `Entry ${i}: ${'文'.repeat(360)}` } })
    for (let i = 3; i <= 64; i++) sender.child.script.push(() => message(i))
    await sender.finish(message(2))
    assert.equal(sender.child.requests.length, 65)
    for (const request of sender.child.requests.slice(1)) {
      assert.equal(request.messages.findLast(m => m.role === 'tool')?.isError, false)
    }
  } finally { await sender.dispose() }
}

async function openItems(gateway, sessionId) {
  const items = []
  let cursor, pages = 0
  do {
    const page = await gateway(sessionId, 'inbox', { action: 'list', ...(cursor && { cursor }) })
    assert.equal(page.coverage.gap, false)
    assert(++pages <= 65)
    for (const { itemId, version, state, stateRevision, blocks } of page.items) {
      assert.ok(blocks)
      items.push({ itemId, version, state, stateRevision })
    }
    cursor = page.next
  } while (cursor)
  return { items, pages }
}

// Read both leads only after both received mail: neither may see the other lead’s pair.
async function compareReceivers(ctx, peer, gateway, existing) {
  const settings = []
  await leadSession(ctx, peer, 'standard', undefined, async fresh => {
    const leads = [existing, fresh], senders = []
    for (const [i, { agent, turn, requests }] of leads.entries()) {
      const [request] = await turn()
      assert(request.tools.some(tool => tool.name === 'workflows_inbox'))
      const start = requests.length
      const sender = await send(ctx, peer, agent, 'writer', 'Private report ' + i)
      senders.push(sender)
      assert.equal(requests.length - start, 2)
      for (const work of requests.slice(start)) assert(!JSON.stringify(work.messages).includes('Private report'))
      const notices = requests.at(-1).messages.filter(m => m.source?.kind === 'workflows-inbox' && m.source.form === 'notice')
      assert.deepEqual(notices.map(m => m.source.senderSessionId), [sender, sender])
    }
    for (const [i, { agent, call }] of leads.entries()) {
      const page = await call('workflows_inbox', { action: 'list' })
      assert.deepEqual(page.items.map(m => m.senderSessionId), [senders[i], senders[i]])
      assert.equal(page.items[0].blocks[1].text, 'Private report ' + i)
      await assert.rejects(gateway(agent.id, 'inbox', { action: 'list' }), { code: 'access-denied' })
      settings.push(await gateway(agent.id, 'deliverySettings'))
    }
  })
  return settings
}

async function bind(map, kind, mapping) {
  const receipt = await map({ kind, action: 'map', operationId: 'bind', expectedRevision: 0, mapping })
  assert.equal(receipt.appliedRevision, 1)
  assert.equal(receipt.replayed, false)
  const page = await map({ kind, action: 'mapped' })
  assert.equal(page.configuration, 1)
  assert.equal(page.sources.length, 1)
  assert.equal(page.sources[0].source, mapping.source)
  assert.equal(page.sources[0].status, 'current')
  assert.equal(page.next, null)
  assert(!('recommendations' in page))
  for (const result of [receipt, page]) {
    assert.doesNotMatch(JSON.stringify(result), /"(?:rows|nodes|used|capacity|available|progress|counts|pending|stage|question|answer|events)":/)
  }
}

// Simulate only the model and the project writer. The real Host prepares and adopts
// in one native turn: inserting another human message here must invalidate the proof.
async function adopt({ turn, requests }, writeDecisions) {
  const invoke = request => ({ name: 'workflows_recommendation', args: { request } })
  function result() {
    const message = requests.at(-1).messages.findLast(m => m.role === 'tool')
    assert.equal(message?.isError, false)
    return JSON.parse(text(message))
  }
  await turn([
    () => invoke({ action: 'prepare' }),
    async () => {
      const page = result()
      assert.equal(page.next, null)
      assert.equal(page.recommendations.length, 1)
      const [grant] = page.recommendations
      assert.equal(grant.workflowId, 'articles')
      assert.match(grant.challenge, /^[a-f0-9]{32}$/)
      await writeDecisions({ challenge: grant.challenge })
      return invoke({ action: 'adopt', operationId: 'index-choice', ...grant, decisionId: 'index',
        optionKey: 'A', documentRevision: 2, questionRevision: 1 })
    },
  ], 'Prepare the next proposal and check its recommendation.')
  const outcome = result()
  await writeDecisions('check')
  return outcome
}

export async function exercise(ctx, { install, resume, decision, recommendation, grouped, documentMap, bindInPage }, load) {
  const origin = ctx.webServer.getOrigin()
  assert.equal(new URL(origin).hostname, '127.0.0.1')
  if (grouped) await writeGroupedLog(join(process.cwd(), 'project'))
  const peer = await offline(ctx, load)
  const gateway = await initialize(ctx, install, documentMap || grouped ? { ticketWindowSize: 8, inputSummary: true } : undefined)
  await verifyInstalledArchive(ctx)
  if (decision || recommendation) {
    const defaults = { workspace: { enabled: true }, display: { inputSummary: true },
      pendingDecisions: { enabled: true },
      windows: { enabled: true, ticketWindowSize: 8, runningSubagentLimit: 8 } }
    await operatorGateway(ctx)('savePolicy', { expectedRevision: 1,
      intent: { policyVersion: 2, extensionEnabled: true, defaults, workspaceOverrides: {} } })
  }
  await leadSession(ctx, peer, 'standard', resume, async session => {
    const { agent, turn } = session
    const title = 'Review chapter notes'
    const map = userMapping(ctx, agent.id)
    let changeDocument, changeDecisions
    if (!resume) {
      const workspace = await ctx.workspaceRegistry.resolveByPath(agent.session.header.cwd)
      await workspace.attachSession(agent.id)
      ctx.sessionTitle.rename(agent.session, title)
      const [request] = await turn(undefined, documentMap ? 'Check the project schedule.' : 'Read all seven articles.')
      const names = checkRetired(request, 'standard')
      const root = ctx.workspaceRegistry.environments.mainDirectory(workspace.defaultEnvironmentId)
      assert.equal(root, join(process.cwd(), 'project'))
      if (documentMap) {
        changeDocument = await writeDocument(root)
        if (bindInPage) await writeDocument(root, 'replacement/B07/delivery.md')
        else await bind(map, 'delivery', mapping)
      } else if (decision) {
        assert(names.includes('workflows_recommendation'))
        changeDecisions = await writeDecisions(root, decision)
        if (!bindInPage) await bind(map, 'decisions', decisionMapping)
      }
      await agent.whenIdle()
    }
    const entries = []
    ctx.emit(ctx.webServer, 'webserver/entry-url', origin, entries)
    const { url } = entries.find(entry => entry.open)
    assert.equal(new URL(url).origin, origin)
    const commands = on(process, 'message', { close: ['disconnect'] })
    process.send({ url, current: { id: agent.id, title } })
    let source, archive
    const tree = []
    try {
      for await (const [command] of commands) {
        if (changeDecisions && command.change) {
          await changeDecisions(command.change)
          process.send(true)
        } else if (changeDocument && command.change) {
          await changeDocument(command.change)
          process.send(true)
        } else if (command === 'adopt') {
          process.send(await adopt(session, changeDecisions))
        } else if (command.kind) {
          const page = await map({ kind: command.kind, action: 'mapped' })
          assert(!('recommendations' in page))
          process.send(page)
        } else if (command === 'grouped-state') {
          const { deliveryMap } = await readUnregistered(ctx, agent.id)
          const commit = await checkGroupedLog(agent.session.header.cwd)
          assert.equal(deliveryMap.sources[0].commit, commit)
          assert.equal(deliveryMap.rows.length, 112)
          assert.deepEqual(deliveryMap.rows.filter(r => r.status === 'blocked').map(r => r.node).sort(), ['D15', 'D36', 'D61'])
          assert.equal(deliveryMap.rows.find(r => r.node === 'D112').status, 'reference')
          const { configuration, sources, used, progress, partial } = deliveryMap
          process.send({ configuration, sources, used, progress, partial })
        } else if (command === 'map-state') {
          const { deliveryMap, windows } = await readUnregistered(ctx, agent.id)
          const [{ revision, status }] = deliveryMap.sources
          assert(!Object.hasOwn(windows, 'T'))
          process.send({ revision, status, configuration: deliveryMap.configuration, used: deliveryMap.used })
        } else if (changeDocument && command === 'run-tree') {
          // Hold only model responses; both generations and the counts are owned by DSH.
          let parent = agent
          for (const name of ['direct', 'nested']) {
            const childId = randomUUID(), started = Promise.withResolvers(), release = Promise.withResolvers()
            peer.peer(childId).script.push(async () => { started.resolve(); await release.promise; return 'Finished.' })
            const run = await ctx.subagents.startActivation({ parent, childId, provider: 'spawn', name, label: 'Check a section',
              agentPreset: 'standard', agentOptions: { provider: 'offline', model: 'wide' }, maxDepth: 2,
              prompt: [{ type: 'text', text: 'Check the index.' }], signal: new AbortController().signal, delivery: 'caller' })
            tree.unshift(async () => { release.resolve(); await run.dispose() })
            await Promise.race([started.promise, run.result.then(() => assert.fail('expected an active child'))])
            parent = ctx.agents.get(childId)
            assert(parent)
          }
          const { windows } = await operatorGateway(ctx)('readSession', { sessionId: agent.id })
          process.send(windows.S.depth)
        } else if (command === 'recommendation') {
          const { ownerDecisionPolicy } = await operatorGateway(ctx)('readSession', { sessionId: agent.id })
          process.send(ownerDecisionPolicy)
        } else if (command === 'decision-state') {
          const { records } = await readUnregistered(ctx, agent.id)
          const { decisionSource, pendingUserDecisionCount } = records.summary
          process.send({ source: decisionSource, count: pendingUserDecisionCount,
            pending: records.decisions.filter(row => row.value.pending).map(row => row.decisionId).sort() })
        } else if (command === 'mailbox') {
          await mailbox(ctx, peer, agent)
          process.send(await openItems(gateway, agent.id))
        } else if (command === 'openItems') {
          process.send(await openItems(gateway, agent.id))
        } else if (command === 'late') {
          await send(ctx, peer, agent, 'extra', 'New after preview')
          process.send(true)
        } else if (command === 'deliver') {
          // Settle A after B reported. Keep B running until the next command.
          archive = await paused(ctx, peer.peer, agent, 'standard', 'archive', 'Paper: 报告', false)
          try {
            source = await paused(ctx, peer.peer, agent, 'standard', 'source', 'Report: 证据', true)
            await archive.finish()
          } finally { await archive.dispose() }
          process.send(true)
        } else if (command.round) {
          await round(ctx, session, archive, command.round)
          process.send(true)
        } else if (command === 'settle') {
          await source.finish()
          process.send(true)
        } else if (command === 'receivers') {
          process.send(await compareReceivers(ctx, peer, gateway, session))
        } else if (command === 'afterRevoke') {
          const [request] = await turn()
          assert(!request.tools.some(tool => tool.name === 'workflows_inbox'))
          await session.child('native', 'Native after refusal', false)
          process.send(await gateway(agent.id, 'deliverySettings'))
        } else if (command === 'settings') process.send(await gateway(agent.id, 'deliverySettings'))
        else if (command === 'archiveHistory') process.send(await gateway(agent.id, 'inbox', { action: 'archiveHistory' }))
        else if (command === 'inbox') process.send(await gateway(agent.id, command, { action: 'list' }))
        else assert.fail('Unexpected browser command')
      }
    } finally {
      for (const dispose of tree) await dispose()
      await source?.dispose()
    }
  })
}
