import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mountedFixture, policy, signal } from './fixtures/runtime-host.mjs'
import { createTestSessionStore, mountTestSession } from './fixtures/session-sdk.mjs'

test('step timings exclude native downstream wait and bound anonymous aggregate output', {
  skip: !process.env.DSH_CONTROLS_HOST_ROOT,
}, async t => {
  let clock = 0
  t.mock.method(performance, 'now', () => clock)
  const logs = []
  const fixture = await mountedFixture(t, { futureNativeActivityKnown: true, async configureBeforeMount({ ctx, root }) {
    root.session = await mountTestSession(ctx, createTestSessionStore(ctx), root.id, { cwd: '/fixture' })
    t.after(ctx.logger.exporter({ export(message) {
      if (message.args[0] === 'instrument step timing: %s') logs.push(JSON.parse(message.args[1]))
    } }))
  } })
  await fixture.saveEnabledFixturePolicy(policy())
  const preStep = fixture.runtime.preStep.bind(fixture.runtime)
  fixture.runtime.preStep = async (...args) => { clock += 42; return preStep(...args) }
  const step = n => fixture.ctx.waterfall('agent/pre-step', { agent: fixture.root, messages: [],
    turn: 1, step: n, signal: signal() }, async () => {
    clock += 8_000 // Native downstream latency is not plugin work.
    return { kind: 'enter', messages: [] }
  })
  const [initial] = (await step(1)).messages
  assert(initial)
  fixture.root.session.append('user/message', initial, { surfaceOp: 'append' })
  await step(2) // The next step proves the new baseline is visible.
  assert.deepEqual(logs, [])
  clock += 31_000
  await step(3)
  assert.equal(logs.length, 1, 'next activity emits a closed cut, not a timer')
  const [window] = logs
  assert.deepEqual(Object.keys(window).sort(), ['deliveryPrepare', 'deliveryQueue', 'deliveryRetry', 'deliveryThreadBusy', 'deliveryWitness',
    'handoff', 'nativeExcluded', 'plugin', 'publication', 'readAuthorization', 'runtime', 'visibility'])
  assert.equal(window.deliveryPrepare.samples, 0, 'no manager, no outer prepare samples')
  assert.equal(window.plugin.samples, 2)
  assert.equal(window.plugin.maxMs, 42)
  assert.equal(window.runtime.maxMs, 42)
  assert.equal(window.nativeExcluded.maxMs, 8000)
  assert(window.handoff.samples >= 1, 'separate native iterator proof, not request or persistence time')
  assert.equal(window.visibility.samples, 1)
  assert.equal(window.publication.samples, 2)
  assert.equal(window.readAuthorization.samples, 2)
  assert(!JSON.stringify(window).includes(fixture.root.id), 'no paths, payload or session IDs')
  await step(4)
  assert.equal(logs.length, 1)
})

test('the outer prepare window includes empty batches without charging native work', {
  skip: !process.env.DSH_CONTROLS_HOST_ROOT,
}, async t => {
  const { WorkflowManager } = await import('../src/workflows/manager.ts')
  const workflowManager = new WorkflowManager('stable', () => {}, assert.fail)
  t.after(() => workflowManager.close())
  let clock = 0
  t.mock.method(performance, 'now', () => clock)
  const logs = []
  const f = await mountedFixture(t, { workflowManager, async configureBeforeMount({ ctx, root }) {
    root.session = await mountTestSession(ctx, createTestSessionStore(ctx), root.id, { cwd: '/fixture' })
    t.after(ctx.logger.exporter({ export(message) {
      if (message.args[0] === 'instrument step timing: %s') logs.push(JSON.parse(message.args[1]))
    } }))
  } })
  await f.saveEnabledFixturePolicy(policy())
  const step = n => f.ctx.waterfall('agent/pre-step', { agent: f.root, messages: [], turn: 1, step: n, signal: signal() },
    async () => { clock += 6000; return { kind: 'enter', messages: [] } })
  await step(1)
  await step(2)
  clock += 31000
  await step(3)
  assert.equal(logs.length, 1)
  assert.equal(logs[0].deliveryPrepare.samples, 2)
  assert.equal(logs[0].deliveryPrepare.maxMs, 0)
  assert.equal(logs[0].deliveryThreadBusy.samples, 2)
  assert.equal(logs[0].nativeExcluded.maxMs, 6000)
  assert.equal(logs[0].deliveryRetry.samples, 0)
  assert.doesNotMatch(JSON.stringify(logs), /fixture|root/)
})
