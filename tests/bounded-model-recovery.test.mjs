import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mountedFixture, caller, operator, policy, signal, actualAgent } from './fixtures/runtime-host.mjs'

async function passive(f, step = 'observe') {
  const rows = await f.runtime.preStep(caller('root'), signal(), [], step)
  assert.equal(rows.length, 1)
  const text = rows[0].content[0].text
  assert.doesNotMatch(text, /workflows_|locator|createdWorktrees|headerCwd|task-reference/)
  const payload = text.split('Current runtime facts (null means unavailable/unknown, not zero):\n')[1]
  assert.ok(payload, text)
  return JSON.parse(payload)
}

test('passive observation reports an unknown positive running lower bound rather than a known or empty count', async t => {
  const f = await mountedFixture(t, { configureBeforeMount({ ctx, child }) {
    child.status = 'running'
    ctx.provide('subagents', { async listChildren() { throw new Error('discovery unavailable') } })
  } })
  await f.saveEnabledFixturePolicy(policy())
  // One public read admits the live membership; the second observes the rejected discovery.
  await f.runtime.readSession(operator, 'root', signal())
  const current = await passive(f)
  assert.equal(current.windows.S.used, 1)
  assert.equal(current.windows.S.countKnown, false)
  assert.equal(current.windows.S.countReason, 'native-subagent-listing-rejected')
  assert.equal(current.windows.S.depth.direct, 1)
  assert.equal(current.windows.S.depth.direct + current.windows.S.depth.deeper + current.windows.S.depth.unknown, 1)
})

const catalog = id => ({ kind: 'child', id, mode: 'continuable', activity: 'running', hasChildren: false })
for (const outcome of ['error', 'unobservable']) {
  test('passive observations retain native-stop ' + outcome + ' without a record query', { timeout: 10000 }, async t => {
    let acceptNotice
    const noticed = new Promise(resolve => { acceptNotice = resolve })
    const deniedIdentityReads = []
    const f = await mountedFixture(t, { configureBeforeMount({ ctx, agents }) {
      const worker = actualAgent('worker', { parent: 'root', managed: true })
      worker.status = 'running'
      agents.set(worker.id, worker)
      ctx.provide('subagents', { async listDescendants() { return [catalog('worker')] } })
      if (outcome === 'unobservable') ctx.provide('sessionPersistence', { async stat(id) {
        if (id !== worker.id) return undefined
        // Disposal rechecks the cold identity independently of the former-run log lookup.
        deniedIdentityReads.push(id)
        throw new Error('cold worker identity unavailable')
      } })
    } })
    f.mounted.ports.notifyOwner = async input => { acceptNotice(input); return { status: 'accepted', messageId: 'recovery-wake' } }
    await f.saveEnabledFixturePolicy(policy())
    const before = await passive(f, 'before')
    assert.equal(before.windows.S.used, 1)
    assert.equal(before.windows.S.countKnown, true)
    if (outcome === 'error') {
      f.ctx.emit('subagent/end', { id: 'worker', runId: 'recovery-failed-run', provider: 'spawn', local: true, stopReason: 'error' })
    } else {
      const worker = f.agents.get('worker')
      f.agents.delete('worker')
      f.ctx.emit('agent/disposed', { agent: worker })
    }
    await noticed
    const current = await passive(f, 'after')
    const { rows, total } = current.nativeStops
    assert.equal(total, 1)
    assert.equal(rows[0].sessionId, 'worker')
    assert.equal(rows[0].outcome, outcome)
    assert.equal(rows[0].diagnostic, null, 'no unavailable cause is invented')
    if (outcome === 'unobservable') {
      assert.equal(rows[0].turn, null)
      assert.equal(rows[0].cancelCause, null)
      assert.match(JSON.stringify(rows[0].evidence), /worker/)
      assert.equal(rows[0].observed, 'child log could not be read')
      assert.deepEqual(deniedIdentityReads, ['worker'], 'disposal still checks current cold identity and fails closed')
      assert.deepEqual(f.sessionReads, ['worker'], 'outcome recovery only reads the witnessed worker log, once')
    }
    assert.deepEqual(await f.runtime.preStep(caller('child'), signal(), [], 'worker'), [])
  })
}

test('a window source failure keeps a witnessed native stop but does not assert a live S count', { timeout: 10000 }, async t => {
  const f = await mountedFixture(t, { configureBeforeMount({ ctx, child }) {
    child.status = 'running'
    ctx.provide('subagents', { async listDescendants() { return [catalog(child.id)] } })
  } })
  const noticed = Promise.withResolvers()
  f.mounted.ports.notifyOwner = async () => { noticed.resolve(); return { status: 'accepted', messageId: 'fault-wake' } }
  await f.saveEnabledFixturePolicy(policy())
  const first = await passive(f, 'healthy')
  assert.equal(first.windows.S.used, 1)
  f.ctx.emit('subagent/end', { id: f.child.id, runId: 'run-fault', provider: 'spawn', local: true, stopReason: 'error' })
  await noticed.promise
  const witness = await f.runtime.readObservedSession(operator, 'root', signal())
  assert.equal(witness.nativeStops.length, 1)
  t.mock.method(f.mounted.ports.windowStorage, 'read', async () => { throw new Error('private storage error') })
  const view = await f.runtime.readObservedSession(operator, 'root', signal())
  assert.equal(view.windows, null)
  assert.deepEqual(view.nativeStops, witness.nativeStops)
  const current = await passive(f, 'degraded')
  assert.equal(current.windows, null)
  assert.ok(current.health.some(row => row.scope === 'windows' && row.status === 'unknown'))
  assert.equal(current.nativeStops.total, 1)
  assert.equal(current.nativeStops.rows[0].sessionId, f.child.id)
  assert.equal(current.nativeStops.rows[0].outcome, 'error')
  assert.doesNotMatch(JSON.stringify(current), /private storage error|run-fault.*lane/)
})
