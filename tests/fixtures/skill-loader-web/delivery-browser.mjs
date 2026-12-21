import assert from 'node:assert/strict'
import { on } from 'node:events'
import { leadSession, offline } from './delivery-agent.mjs'
import { initialize, seedTasks } from './delivery.mjs'
import { verifyInstalledArchive } from './switch.mjs'
export { prepare } from './browser-host.mjs'

export async function exercise(ctx, { install, resume }, load) {
  const origin = ctx.webServer.getOrigin()
  assert.equal(new URL(origin).hostname, '127.0.0.1')
  const peer = await offline(ctx, load)
  const gateway = await initialize(ctx, install)
  await verifyInstalledArchive(ctx)
  await leadSession(ctx, peer, 'standard', resume, async ({ agent, turn, child }) => {
    const title = 'Review chapter notes'
    if (!resume) {
      const workspace = await ctx.workspaceRegistry.resolveByPath(agent.session.header.cwd)
      await workspace.attachSession(agent.id)
      ctx.sessionTitle.rename(agent.session, title)
      await turn(undefined, 'Read all seven articles.')
      await seedTasks(ctx, agent.id)
      await agent.whenIdle()
    }
    const entries = []
    ctx.emit(ctx.webServer, 'webserver/entry-url', origin, entries)
    const { url } = entries.find(entry => entry.open)
    assert.equal(new URL(url).origin, origin)
    const commands = on(process, 'message', { close: ['disconnect'] })
    process.send({ url, current: { id: agent.id, title } })
    for await (const [command] of commands) {
      if (command === 'deliver') {
        await child('archive', 'Paper: 报告\nCheck section 7.', false)
        await child('source', 'Report: 证据', true)
        process.send(true)
      } else if (command === 'settings') process.send(await gateway(agent.id, 'deliverySettings'))
      else if (command === 'inbox' || command === 'responsibility') process.send(await gateway(agent.id, command, { action: 'list' }))
      else assert.fail('Unexpected browser command')
    }
  })
}
