import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setImmediate as tick } from 'node:timers/promises'
import { actualAgent, caller, deferred, loadSDK, mountedFixture, policy, signal } from './fixtures/runtime-host.mjs'
import { createTestSession } from './fixtures/session-sdk.mjs'

const { TypertGatewayService } = await loadSDK('@deepseek-ai/dsh-api-gateway')

async function mounted(t, seedUnits) {
  const source = new Map(), other = actualAgent('other')
  const f = await mountedFixture(t, {
    seedUnits, enabledNativeCounter: true,
    configureBeforeMount({ root, agents }) {
      for (const agent of [root, other]) agent.session = createTestSession(agent.id, [], agent.session.header)
      agents.set(other.id, other)
    },
  })
  const ports = f.mounted.ports, open = ports.openUnitStorage.bind(ports)
  ports.openUnitStorage = async (name, parse) => {
    if (name.startsWith('worktree')) source.set(name, true)
    return open(name, parse)
  }
  const gateway = new TypertGatewayService(f.ctx, {})
  const remote = (method, args, control = signal()) => gateway.invoke({ namespace: 'workflowsControls', method, args, peer: f.peer, signal: control })
  return { ...f, source, other, remote }
}

test('mounted session reads never open a registry or offer a registry facade', async t => {
  const retained = new Map([['resources', { schemaVersion: 1, revision: 1, resources: [], leases: [] }]])
  const f = await mounted(t, new Map([['workflows_resources', retained]]))
  await f.runtime.readSession(caller('root'), 'root', signal())
  await f.runtime.readModelCurrent(caller('root'), 'root', signal())
  assert.equal(f.source.size, 0)
  assert.deepEqual([...f.openedUnits].filter(name => /^workflows_(worktree|resources)/.test(name)), [])
  assert.deepEqual(f.snapshotUnits().get('workflows_resources'), retained)
  assert.equal('worktreeAction' in f.runtime, false)
  assert.equal('resourceAction' in f.runtime, false)
})

test('cancellation of the first-use read does not abandon its started association CAS', async t => {
  const f = await mounted(t), ports = f.mounted.ports
  const owner = actualAgent('register-before-abort')
  f.agents.set(owner.id, owner)
  const entered = deferred(), release = deferred(), control = new AbortController()
  const reason = new Error('fixture cancelled first use after CAS admission')
  const cas = ports.controlsStorage.compareAndSwap.bind(ports.controlsStorage)
  let writes = 0, completed = 0, granted = false, outcome
  ports.controlsStorage.compareAndSwap = async (...args) => {
    writes++; entered.resolve(); await release.promise
    const result = await cas(...args); completed++; return result
  }
  const reading = f.runtime.historyAction(caller(owner.id), owner.id, { action: 'query', query: {} }, control.signal).then(value => { outcome = value }, error => { outcome = error })
  let permission
  try {
    await entered.promise
    control.abort(reason)
    permission = f.remote('grantPolicy', { sessionId: f.child.id, enabled: true, expectedRevision: 0 }).then(value => { granted = true; return value })
    await tick()
    assert.equal(outcome, undefined, 'first-use history admission remains ordered behind its CAS')
    assert.deepEqual({ writes, completed, granted }, { writes: 1, completed: 0, granted: false })
    assert.equal(f.source.size, 0)
  } finally {
    release.resolve()
    await Promise.allSettled([reading, permission])
  }
  assert.equal(outcome, reason)
  assert.equal(completed, 1)
  assert.equal((await permission).revision, 1)
  assert.equal((await f.runtime.readModelIdentity(caller(owner.id), owner.id, signal())).instance.ownerSessionId, owner.id)
  assert.equal(f.source.size, 0, 'an aborted caller starts no registry open after the CAS')
})
