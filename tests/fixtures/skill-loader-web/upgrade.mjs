import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { body, calls, configure, driver, section, use } from './consumption-agent.mjs'
import { operatorGateway, ready, verifyInstalledArchive } from './switch.mjs'
export { prepare } from './browser-host.mjs'

const bundle = '@lmgatex/dsh-workflows'
const oldVersion = '0.15.0'
const version = '0.16.0'

async function install(ctx, file, expected) {
  const result = await ctx.pluginManager.installBundle(join(process.cwd(), file))
  const { application, restartReason, changed } = result
  assert.equal(result.bundle, bundle, JSON.stringify({ application, restartReason, changed }))
  assert.equal(result.version, expected)
  assert.equal(result.packageResult.exitCode, 0)
  const profile = ctx.profileContext.dir
  const manifest = JSON.parse(await readFile(join(profile, 'package.json'), 'utf8'))
  assert.deepEqual(manifest.dsh.profile.bundles.filter(name => name === bundle), [bundle])
  const root = join(profile, 'node_modules', bundle)
  assert.equal(JSON.parse(await readFile(join(root, 'package.json'), 'utf8')).version, expected)
  if (expected === version) assert.ok((await readFile('package/lib/bridge.js')).equals(await readFile(join(root, 'lib/bridge.js'))))
  return { application, restartReason, changed }
}

async function verifyNative(ctx, rpc) {
  await ready(ctx)
  await verifyInstalledArchive(ctx)
  const state = await rpc('readLoader', {})
  assert.equal(state.startup, false)
  assert.equal(state.next, false)
  assert.deepEqual(Object.keys(state.presets).sort(), ['cordis', 'ptc', 'standard'])
  for (const row of Object.values(state.presets)) assert.equal(row.current, 'native')
}

export async function exercise(ctx, { phase, saved }, load) {
  assert.match(ctx.webServer.getOrigin(), /^http:\/\/127\.0\.0\.1:\d+$/)
  const rpc = operatorGateway(ctx)
  let result
  if (phase === 'install') {
    result = await install(ctx, 'lmgatex-dsh-workflows-0.15.0.tgz', oldVersion)
  } else if (phase === 'upgrade') {
    await ready(ctx)
    assert.equal(ctx.pluginPackages.packageOf(bundle, ctx.baseUrl).version, oldVersion)
    await configure(ctx, rpc)
    const run = await driver(ctx, load)
    let useId
    const session = await run('standard', undefined, async (turn, agent) => {
      const selection = await calls(turn, agent)(use({ action: 'select', skill: 'review', reason: 'Read back',
        expectedRevision: 0, operationId: 'before' }))
      assert.ok(section(selection.after).includes(body('review')))
      useId = JSON.parse(selection.output).use.useId
    })
    result = { ...await install(ctx, 'workflows.tgz', version), saved: { session, useId } }
    if (result.application === 'applied') await verifyNative(ctx, rpc)
  } else {
    assert.equal(phase, 'cold')
    await verifyNative(ctx, rpc)
    const run = await driver(ctx, load)
    await run('standard', saved.session, async (turn, agent) => {
      const call = calls(turn, agent)
      const prior = await call(use({ action: 'operation', operationId: 'before' }))
      assert.equal(JSON.parse(prior.output).use.useId, saved.useId)
      assert.ok(section(prior.before).includes(body('review')))
      const ended = await call(use({ action: 'end', useId: saved.useId, expectedRevision: 1, operationId: 'after' }))
      assert.equal(JSON.parse(ended.output).status, 'ended')
      assert.ok(!section(ended.after).includes(body('review')))
    })
    result = { restored: true }
  }
  const closed = once(process, 'disconnect')
  process.send(result)
  await closed
}
