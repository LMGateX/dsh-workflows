import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { on } from 'node:events'
import { join } from 'node:path'
import { bindDecisions, bindDocument } from './delivery-document.mjs'
import { leadSession, offline } from './delivery-agent.mjs'
import { paused } from './delivery-interleaved.mjs'
import { send } from './delivery-takeover.mjs'
import { initialize, seedHandles } from './delivery.mjs'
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

// The owner must use its own declared tools after a genuine parent assignment.
// Only the offline model response is held; the Host drives both native loops.
async function submit(ctx, peer, session) {
  const { agent, call } = session
  const author = await paused(ctx, peer.peer, agent, 'standard', 'writer', 'Chapter draft', false)
  try {
    const handle = { workflowId: 'articles', localTicketId: 'chapter-3' }
    await call('workflows_assign', { sessionId: author.childId, workflowId: 'articles', ticketIds: ['chapter-3'] })
    const facts = request => call('workflows_responsibility', request)
    const { members } = await facts({ action: 'list' })
    const { memberRef } = members.find(m => m.name === 'writer')
    const target = { handle, slot: 'owner' }
    await facts({ ...target, action: 'link', operationId: 'appoint', expectedRevision: 0, value: { role: 'owner',
      memberRef, delegationVersion: '1', delegationRef: 'chapter-edit', scopeRef: 'chapter' } })
    const issue = { ...target, expectedRevision: 1, exceptionId: 'missing-figure' }
    const report = { ...issue, expectedExceptionRevision: 0, action: 'report', observation: 'gap', operationId: 'gap',
      actionRef: 'edit', causeRef: 'art', consumerRef: memberRef, assertionRef: 'image', evidenceRef: 'draft' }
    const proposal = { ...issue, expectedExceptionRevision: 1, expectedProposalRevision: 0, action: 'propose',
      operationId: 'proposal', proposalRef: 'redraw-figure', roleNeed: 'artist', scopeRef: 'image', basisRef: 'draft',
      returnWhen: { kind: 'message', ref: 'artwork' }, recheckRef: 'compare' }
    const { requests, script } = author.child
    for (const request of [report, proposal]) script.push(() => ({ name: 'workflows_responsibility', args: { request } }))
    await author.finish({ name: 'list_agents', args: {} })
    assert.equal(requests.length, 5)
    for (const work of requests.slice(2)) {
      assert(work.tools.some(t => t.name === 'workflows_responsibility'))
      assert.equal(work.messages.findLast(m => m.role === 'tool')?.isError, false)
    }
  } finally { await author.dispose() }
}

export async function exercise(ctx, { install, resume, decision, recommendation, documentMap, extraWorkflows = [] }, load) {
  const origin = ctx.webServer.getOrigin()
  assert.equal(new URL(origin).hostname, '127.0.0.1')
  const peer = await offline(ctx, load)
  const gateway = await initialize(ctx, install, documentMap ? { ticketWindowSize: 8, inputSummary: true } : undefined)
  await verifyInstalledArchive(ctx)
  if (decision || recommendation) {
    const defaults = { workspace: { enabled: true }, display: { inputSummary: true },
      pendingDecisions: { enabled: true },
      ...(decision ? { windows: { enabled: true, ticketWindowSize: 8, runningSubagentLimit: 8 } } : {}) }
    await operatorGateway(ctx)('savePolicy', { expectedRevision: 1,
      intent: { policyVersion: 2, extensionEnabled: true, defaults, workspaceOverrides: {} } })
  }
  await leadSession(ctx, peer, 'standard', resume, async session => {
    const { agent, turn } = session
    const title = 'Review chapter notes'
    let writeDocument, writeDecisions
    if (!resume) {
      const workspace = await ctx.workspaceRegistry.resolveByPath(agent.session.header.cwd)
      await workspace.attachSession(agent.id)
      ctx.sessionTitle.rename(agent.session, title)
      const [request] = await turn(undefined, documentMap ? 'Check the project schedule.' : 'Read all seven articles.')
      const names = request.tools.map(tool => tool.name)
      for (const retired of ['workflows_window', 'workflows_decision', 'workflows_resource', 'workflows_worktree']) {
        assert(!names.includes(retired), retired)
      }
      if (documentMap || decision) assert(names.includes('workflows_mapping'))
      if (documentMap) {
        const root = ctx.workspaceRegistry.environments.mainDirectory(workspace.defaultEnvironmentId)
        assert.equal(root, join(process.cwd(), 'project'))
        writeDocument = await bindDocument(root, session.call)
      } else if (decision) {
        const root = ctx.workspaceRegistry.environments.mainDirectory(workspace.defaultEnvironmentId)
        assert.equal(root, join(process.cwd(), 'project'))
        writeDecisions = await bindDecisions(root, session.call, decision)
        for (const [i, title] of extraWorkflows.entries()) {
          await operatorGateway(ctx)('applyInstrument', { sessionId: agent.id, command: { action: 'put-workflow',
            workflowId: 'appendix-' + i, operationId: 'setup-' + i, expectedRevision: i, value: { title, axes: [] } } })
        }
      } else if (!recommendation) await seedHandles(ctx, agent.id, 'articles',
        ['B07/D20', 'B08/D20', 'chapter-3', 'chapter-4', 'chapter-5', 'chapter-6', 'chapter-7'])
      await agent.whenIdle()
    }
    const entries = []
    ctx.emit(ctx.webServer, 'webserver/entry-url', origin, entries)
    const { url } = entries.find(entry => entry.open)
    assert.equal(new URL(url).origin, origin)
    const commands = on(process, 'message', { close: ['disconnect'] })
    process.send({ url, current: { id: agent.id, title } })
    let source, archive
    const consumers = new Map()
    const tree = []
    const task = { workflowId: 'articles', localTicketId: 'chapter-4' }
    try {
      for await (const [command] of commands) {
        if (writeDecisions && command.change) {
          await writeDecisions(command.change)
          process.send(true)
        } else if (writeDocument && command.change) {
          await writeDocument(command.change)
          process.send(true)
        } else if (writeDocument && command === 'map-state') {
          const { deliveryMap, windows } = await operatorGateway(ctx)('readSession', { sessionId: agent.id })
          const [{ revision, status }] = deliveryMap.sources
          assert(!Object.hasOwn(windows, 'T'))
          process.send({ revision, status, configuration: deliveryMap.configuration, used: deliveryMap.used })
        } else if (writeDocument && command === 'run-tree') {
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
          const { records } = await operatorGateway(ctx)('readSession', { sessionId: agent.id })
          const { decisionSource, pendingUserDecisionCount } = records.summary
          process.send({ source: decisionSource, count: pendingUserDecisionCount,
            pending: records.decisions.filter(row => row.value.pending).map(row => row.decisionId).sort() })
        } else if (command === 'prepareConsumers') {
          for (const slot of ['owner', 'review']) {
            const child = await paused(ctx, peer.peer, agent, 'standard', slot, slot, false)
            consumers.set(slot, child)
            await session.call('workflows_assign', { sessionId: child.childId, workflowId: task.workflowId, ticketIds: [task.localTicketId] })
            const { members } = await session.call('workflows_responsibility', { action: 'list' })
            const { memberRef } = members.find(m => m.name === slot)
            await session.call('workflows_responsibility', { action: 'link', handle: task, slot, expectedRevision: 0,
              operationId: 'link-' + slot, value: { role: slot === 'owner' ? 'owner' : 'reviewer', memberRef,
                delegationVersion: '1', delegationRef: slot + '-assignment', scopeRef: 'chapter' } })
          }
          process.send(true)
        } else if (command === 'endReview') {
          await session.call('workflows_responsibility', { action: 'end', handle: task, slot: 'review',
            expectedRevision: 1, expectedDelegationVersion: '1', operationId: 'end-review' })
          process.send(true)
        } else if (consumers.has(command)) {
          const { child, finish } = consumers.get(command)
          const get = () => gateway(agent.id, 'responsibility', { action: 'get', handle: task })
          const { links, exceptions } = (await get()).rows[0]
          const { memberRef } = links.find(l => l.slot === command)
          assert.equal(exceptions.find(e => e.slot === command).consumerRef, memberRef)
          const request = { action: 'report', handle: task, slot: command, expectedRevision: 1,
            operationId: 'check-' + command, exceptionId: 'fix', expectedExceptionRevision: 1, consumerRef: memberRef,
            observation: 'rechecked', actionRef: 'draw', causeRef: 'figure', assertionRef: 'shape',
            versionRef: 'v2', evidenceRef: 'verified', result: 'passed' }
          child.script.push(() => ({ name: 'workflows_responsibility', args: { request } }))
          await finish({ name: 'list_agents', args: {} })
          assert.equal(child.requests.at(-1).messages.findLast(m => m.role === 'tool')?.isError, false)
          process.send((await get()).rows[0].exceptions.map(e => e.status))
        } else if (command === 'submit') {
          await submit(ctx, peer, session)
          process.send(true)
        } else if (command === 'approve') {
          const decision = await session.call('workflows_responsibility', { action: 'decide', operationId: 'approve',
            handle: { workflowId: 'articles', localTicketId: 'chapter-3' }, slot: 'owner',
            expectedRevision: 1, expectedExceptionRevision: 1, expectedProposalRevision: 1, exceptionId: 'missing-figure',
            decision: 'approve', scopeRef: 'image', basisRef: 'draft', conditionRef: 'redraw-only' })
          process.send(decision.proposalRevision)
        } else if (command === 'verifyRevoke') {
          await assert.rejects(gateway(agent.id, 'responsibility', { action: 'list' }), { code: 'access-denied' })
          const { rows } = await session.call('workflows_responsibility', { action: 'list' })
          const { exceptions } = rows.find(row => row.handle.localTicketId === 'chapter-3')
          process.send(exceptions.map(e => e.followup))
        } else if (command === 'mailbox') {
          await mailbox(ctx, peer, agent)
          process.send(await openItems(gateway, agent.id))
        } else if (command === 'openItems') {
          process.send(await openItems(gateway, agent.id))
        } else if (command === 'late') {
          await send(ctx, peer, agent, 'extra', 'New after preview')
          process.send(true)
        } else if (command === 'deliver') {
          // Settle A after B has reported. Hold B until the operator links the assignment.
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
        else if (command === 'inbox' || command === 'responsibility') process.send(await gateway(agent.id, command, { action: 'list' }))
        else assert.fail('Unexpected browser command')
      }
    } finally {
      for (const dispose of tree) await dispose()
      await source?.dispose()
      for (const item of consumers.values()) await item.dispose()
    }
  })
}
