import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { on } from 'node:events'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { stringify } from 'yaml'
import { leadSession, offline } from './delivery-agent.mjs'
import { checkRetired, initialize, userMapping } from './delivery.mjs'
import { operatorGateway, verifyInstalledArchive } from './switch.mjs'
export { prepare } from './browser-host.mjs'

// Keep subsequent changes in the working copy. Stage complete YAML outside the mapped directory.
async function project(root) {
  await mkdir(root, { recursive: true })
  execFileSync('git', ['init', '-b', 'main'], { cwd: root, timeout: 5000 })
  let directory = join(root, 'docs/decisions')
  const file = row => join(directory, row.createdAt.slice(0, 7), row.id + '.yaml')
  const stage = join(root, 'proposal.yaml')
  async function publish(row) {
    await writeFile(stage, stringify(row), { flag: 'wx' })
    await rename(stage, file(row))
  }
  function proposal(id, createdAt, question) {
    return { schema: 1, id, revision: 1, questionRevision: 1, createdAt, question, addressee: 'user',
      events: [{ kind: 'proposed', ref: 'p1', at: createdAt }] }
  }
  await mkdir(join(directory, '2026-12'), { recursive: true })
  const first = proposal('DEC-20261231-0001', '2026-12-31T23:00:00Z', 'Publish the index and the appendix?')
  await publish(first)
  const closed = proposal('DEC-20261231-0002', '2026-12-31T23:10:00Z', 'Reprint the cover?')
  closed.revision++
  closed.events.push({ kind: 'resolved', target: 'p1', at: '2026-12-31T23:12:00Z', sourceRef: 'reply-1', answer: 'Yes.' })
  await publish(closed)
  const january = n => proposal(`DEC-20270101-${String(n).padStart(4, '0')}`, '2027-01-01T00:00:00Z', `Translate chapter ${n}?`)
  return async change => {
    assert.equal(await readFile(file(first), 'utf8'), stringify(first))
    if (change === 'new-month') {
      await mkdir(join(directory, '2027-01'))
      await publish(january(1))
    } else if (change === 'partial') {
      first.revision++
      first.events.push({ kind: 'partial', target: 'p1', at: '2027-01-01T00:30:00Z', sourceRef: 'reply-2',
        answer: 'Publish the index.', remaining: 'Include the appendix?' })
      await publish(first)
    } else if (change === 'more') {
      for (let n = 2; n <= 10; n++) await publish(january(n))
    } else if (change === 'move') {
      const moved = join(root, 'replacement/decisions')
      await mkdir(join(root, 'replacement'))
      await rename(directory, moved)
      directory = moved
    } else if (change === 'missing') await rename(file(first), join(root, 'missing.yaml'))
    else assert.fail('Unknown collection change')
  }
}

export async function exercise(ctx, { install }, load) {
  const origin = ctx.webServer.getOrigin()
  assert.equal(new URL(origin).hostname, '127.0.0.1')
  const root = join(process.cwd(), 'project')
  const change = await project(root)
  const peer = await offline(ctx, load)
  await initialize(ctx, install)
  await verifyInstalledArchive(ctx)
  const rpc = operatorGateway(ctx)
  const defaults = { workspace: { enabled: true }, display: { inputSummary: true }, pendingDecisions: { enabled: true },
    windows: { enabled: true, ticketWindowSize: 8, runningSubagentLimit: 8 } }
  await rpc('savePolicy', { expectedRevision: 1,
    intent: { policyVersion: 2, extensionEnabled: true, defaults, workspaceOverrides: {} } })
  await leadSession(ctx, peer, 'standard', undefined, async ({ agent, turn }) => {
    const workspace = await ctx.workspaceRegistry.resolveByPath(agent.session.header.cwd)
    assert.equal(ctx.workspaceRegistry.environments.mainDirectory(workspace.defaultEnvironmentId), root)
    await workspace.attachSession(agent.id)
    const title = 'Review the publication schedule'
    ctx.sessionTitle.rename(agent.session, title)
    const [request] = await turn()
    assert(checkRetired(request, 'standard').includes('workflows_recommendation'))
    const map = userMapping(ctx, agent.id)

    const entries = []
    ctx.emit(ctx.webServer, 'webserver/entry-url', origin, entries)
    const { url } = entries.find(entry => entry.open)
    assert.equal(new URL(url).origin, origin)
    const commands = on(process, 'message', { close: ['disconnect'] })
    process.send({ url, current: { id: agent.id, title } })
    for await (const [command] of commands) {
      if (command === 'sources') {
        const page = await map({ action: 'mapped', kind: 'decisions' })
        assert(!('recommendations' in page))
        assert.doesNotMatch(JSON.stringify(page), /"(?:rows|counts|pending|question|answer|events)":/)
        process.send(page)
      } else if (command === 'decision-state') {
        const { records } = await rpc('readSession', { sessionId: agent.id })
        process.send({ source: records.summary.decisionSource, count: records.summary.pendingUserDecisionCount,
          ids: records.decisions.map(row => row.decisionId).sort() })
      } else {
        await change(command)
        process.send(true)
      }
    }
  })
}
