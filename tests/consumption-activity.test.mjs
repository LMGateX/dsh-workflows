import assert from 'node:assert/strict'
import { test } from 'node:test'
import { deferred, mountedFixture, policy, signal } from './fixtures/runtime-host.mjs'
import { createTestSessionStore, mountTestSession } from './fixtures/session-sdk.mjs'

const owned = decision => [...decision.messages].filter(message => message.source.kind === 'workflows-controls')

test('Host separates preparation, actual projection work and native committed append in bounded anonymous logs', {
  skip: !process.env.DSH_CONTROLS_HOST_ROOT, timeout: 8000,
}, async t => {
  const elapsed = performance.now.bind(performance)
  let shift = 0
  t.mock.method(performance, 'now', () => elapsed() + shift)
  const logs = [], hold = deferred()
  let ports, stall = false
  const f = await mountedFixture(t, { futureNativeActivityKnown: true, async configureBeforeMount({ ctx, root }) {
    root.session = await mountTestSession(ctx, createTestSessionStore(ctx), root.id, { cwd: '/fixture' })
    t.after(ctx.logger.exporter({ export(message) {
      if (message.args[0] === 'instrument consumption activity: %s') logs.push(JSON.parse(message.args[1]))
    } }))
  }, runtimeCreated(_runtime, p) { ports = p } })
  t.after(() => hold.resolve())
  await f.saveEnabledFixturePolicy(policy())
  const read = ports.instrumentStorage.read.bind(ports.instrumentStorage)
  let stalledReads = 0
  ports.instrumentStorage.read = async (...args) => {
    if (stall) { stalledReads++; await hold.promise }
    return read(...args)
  }
  const step = n => f.ctx.waterfall('agent/pre-step', { agent: f.root, messages: [], turn: 1, step: n, signal: signal() }, async () => ({ kind: 'enter', messages: [] }))
  // An outer rejection after preparation is not an append. The next step can
  // propose its own current snapshot; counting is on the native committed event.
  const stopRejecting = f.ctx.on('agent/pre-step', async (_input, next) => {
    assert.equal(owned(await next()).length, 1)
    return { kind: 'reject' }
  }, { prepend: true })
  assert.equal((await step(1)).kind, 'reject')
  await stopRejecting()
  assert.equal(f.root.session.deriveMessages().length, 0)
  // A surrounding listener can copy the approved array without invoking its iterator.
  const stopCopying = f.ctx.on('agent/pre-step', async (_input, next) => {
    const decision = await next()
    return decision.kind === 'enter' ? { ...decision, messages: decision.messages.slice() } : decision
  }, { prepend: true })
  const accepted = await step(2)
  await stopCopying()
  const [current] = owned(accepted)
  assert(current)
  const rewritten = ports.makeSnapshotMessage('fixture rewritten, not approved')
  f.root.session.append('user/message', { ...rewritten, id: current.id }, { surfaceOp: 'append' })
  const originalStatus = f.root.status
  const beforeCounters = f.ctx.on('session/event', (session, event) => {
    if (session === f.root.session && event.type === 'user/message' && event.data.id === current.id) f.root.status = 'running'
  }, { prepend: true })
  f.root.session.append('user/message', current, { surfaceOp: 'append' })
  await beforeCounters(); f.root.status = originalStatus
  assert.equal(owned(accepted)[0], current)
  f.root.session.append('user/message', current, { surfaceOp: 'append' }) // same admitted id is never counted twice
  assert.deepEqual(owned(await step(3)), [])
  await f.runtime.serializePolicyPermission(async () => {})
  stall = true
  assert.deepEqual(owned(await step(4)), [], 'a real timeout is measured but not proposed')
  stall = false; hold.resolve()
  assert.equal(stalledReads, 1)
  assert.deepEqual(logs, [], 'no per-step logging or timer')
  shift += 31_000
  await step(5)
  assert.equal(logs.length, 1)
  const [totals] = logs
  assert.deepEqual(Object.keys(totals).sort(), ['cacheHits', 'candidates', 'nativeAppends', 'projectionBuilds', 'readAttempts', 'timeouts'])
  assert(totals.cacheHits >= 1)
  assert(totals.readAttempts >= 2)
  assert(totals.projectionBuilds >= 2)
  assert.equal(totals.timeouts, 1)
  assert.equal(totals.candidates, 2)
  assert.equal(totals.nativeAppends, 1)
  await step(6)
  assert.equal(logs.length, 1, 'repeated steps within the window do not flood logs')
})
