import assert from 'node:assert/strict'
import { test } from 'node:test'
import { caller, core, deferred, loadSDK, mountedFixture, operator, policy, sdk, signal } from './fixtures/runtime-host.mjs'
import { createTestSession, createTestSessionStore, mountTestSession } from './fixtures/session-sdk.mjs'

const workflow = { title: 'Assignment identities', axes: [] }

const { createUserMessage } = await loadSDK('@deepseek-ai/dsh-llm')
const { WorkspaceRegistry } = await loadSDK('@deepseek-ai/dsh-workspace')

// Real Cordis waterfall, installed native Session and mounted Host + Runtime; only the
// workspace/storage timing and peer message are controlled, never the authorization outcome.
async function ready(t, { nativeRegistration = false, scopedWorkspaceService = false, coldParent = false } = {}) {
  let checkWorkspace = async () => []
  let runtimePorts
  const fixture = await mountedFixture(t, {
    futureNativeActivityKnown: true,
    runtimeCreated(_runtime, ports) { runtimePorts = ports },
    async configureBeforeMount({ ctx, root }) {
      root.session = nativeRegistration ? await mountTestSession(ctx, createTestSessionStore(ctx), root.id, { cwd: '/fixture' })
        : createTestSession(root.id, [], root.session.header)
      if (coldParent) ctx.provide('sessionPersistence', { identity: Symbol('fixture-current'),
        async stat(id) { return id === root.id ? { header: root.session.header, revision: 'fixture-parent-revision' } : undefined } })
      const row = ctx.workspaceRegistry.get('W')
      ctx.workspaceRegistry.environments.unavailable = () => checkWorkspace()
      if (scopedWorkspaceService) {
        // The installed Service produces a new Cordis proxy per access. Use
        // controlled read-only entries so the fixture never opens a real workspace.
        const workspaceCtx = new sdk.Context(), plain = ctx.workspaceRegistry
        const registry = new WorkspaceRegistry(workspaceCtx)
        Object.assign(registry, { get: plain.get, resolveBySession: plain.resolveBySession, list: plain.list, environments: plain.environments })
        ctx.workspaceRegistry = registry
        t.after(() => workspaceCtx.fiber.dispose())
        assert.notEqual(ctx.workspaceRegistry, ctx.workspaceRegistry)
        assert.equal(ctx.workspaceRegistry.get('W'), row)
      }
    },
  })
  const { ctx, root } = fixture
  await fixture.saveEnabledFixturePolicy(policy())
  const peer = createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'retain unrelated native input' }] })
  const step = (number, next = () => {}) => ctx.waterfall('agent/pre-step', { agent: root, messages: [peer], turn: 1, step: number, signal: signal() }, async () => {
    await next()
    return { kind: 'enter', startsRequestSeries: true, messages: [peer] }
  })
  const first = await step(1)
  assert.equal(first.messages[0], peer)
  assert.equal(first.messages[1]?.source.kind, 'workflows-controls')
  await new Promise(setImmediate)
  return { ...fixture, first, peer, step, runtimePorts, checkWorkspaceWith(fn) { checkWorkspace = fn } }
}

test('a real scoped WorkspaceRegistry service does not make a verified owner appear replaced', async t => {
  const f = await ready(t, { scopedWorkspaceService: true })
  assert.equal(f.first.messages[1]?.source.kind, 'workflows-controls')
  f.root.session.append('user/message', f.first.messages[1], { surfaceOp: 'append' })
  assert.deepEqual((await f.step(2)).messages, [f.peer])
})

test('an unchanged admitted step independently rechecks each Host cut with one control state read', async t => {
  const f = await ready(t)
  f.root.session.append('user/message', f.first.messages[1], { surfaceOp: 'append' })
  const storage = f.mounted.ports.controlsStorage, read = storage.read.bind(storage)
  let reads = 0, beforeNative, entry, exit
  storage.read = (...args) => { reads++; return read(...args) }
  const prepare = f.runtime.preStep.bind(f.runtime)
  f.runtime.preStep = async (...args) => {
    entry = reads
    const result = await prepare(...args)
    exit = reads
    return result
  }
  const result = await f.step(2, () => { beforeNative = reads })
  assert.deepEqual(result.messages, [f.peer])
  assert.equal(result.startsRequestSeries, true)
  assert.deepEqual([beforeNative, entry - beforeNative, reads - exit], [1, 1, 1], 'each Host fence reads the real source; Runtime fences are independent')
  t.diagnostic(`hot mounted control state reads: ${reads} (Host ${reads - (exit - entry)}, Runtime ${exit - entry})`)
  assert(reads <= 16, `expected the mounted Host and Runtime to cut repeated hot reads from 23, got ${reads}`)
})

for (const loss of ['workspace policy', 'Session identity', 'workspace identity', 'controls source health']) {
  test(`a hot Host publication cut rejects loss of ${loss} during workspace verification`, async t => {
    const f = await ready(t), entered = deferred(), release = deferred()
    const prepare = f.runtime.preStep.bind(f.runtime)
    f.runtime.preStep = async (...args) => {
      const result = await prepare(...args)
      assert.equal(result[0]?.source.kind, 'workflows-controls', 'otherwise no candidate would exercise the post-check')
      f.checkWorkspaceWith(async () => {
        f.checkWorkspaceWith(async () => []) // Only the original publication check is held.
        entered.resolve()
        await release.promise
        return []
      })
      return result
    }
    const pending = f.step(2)
    await entered.promise
    try {
      if (loss === 'workspace policy') {
        await f.runtime.savePolicy(operator, { ...policy(), workspaceOverrides: { W: { workspace: { enabled: false } } } }, 1, signal())
      } else if (loss === 'Session identity') {
        f.root.session = createTestSession(f.root.id, [], f.root.session.header)
      } else if (loss === 'workspace identity') {
        f.ctx.workspaceRegistry.get = () => undefined
      } else {
        f.mounted.ports.controlsStorage.read = async () => { throw new core.ControlsError('storage-uncertain', 'simulated source health loss') }
      }
    } finally { release.resolve() }
    const result = await pending
    assert.equal(result.messages.length, 1, 'no package snapshot may survive the lost proof')
    assert.equal(result.messages[0], f.peer)
    assert.equal(result.startsRequestSeries, true)
  })
}

test('native downstream can revoke eligibility before the mounted Runtime is entered', async t => {
  const f = await ready(t)
  const prepare = f.runtime.preStep.bind(f.runtime)
  let entered = false
  f.runtime.preStep = (...args) => { entered = true; return prepare(...args) }
  const result = await f.step(2, () => f.runtime.savePolicy(operator, { ...policy(), workspaceOverrides: { W: { workspace: { enabled: false } } } }, 1, signal()))
  assert.equal(entered, false)
  assert.deepEqual(result.messages, [f.peer])
  assert.equal(result.startsRequestSeries, true)
})

test('Runtime independently rechecks owner authority after observing its policy source', { timeout: 3000 }, async t => {
  const f = await ready(t), entered = deferred(), release = deferred()
  const ports = f.runtimePorts, open = ports.openUnitStorage.bind(ports)
  let ownerPolicyReads = 0, prepared
  ports.openUnitStorage = async (table, parse) => {
    if (table.startsWith('owner_decision_policy_') && ++ownerPolicyReads === 2) {
      entered.resolve()
      await release.promise
    }
    return open(table, parse)
  }
  const prepare = f.runtime.preStep.bind(f.runtime)
  f.runtime.preStep = async (...args) => prepared = await prepare(...args)
  const pending = f.step(2)
  await entered.promise
  f.ctx.workspaceRegistry.get = () => undefined
  release.resolve()
  const result = await pending
  assert.deepEqual(prepared, [], 'the Runtime publication cut must itself lose permission, not rely on the outer Host cut')
  assert.deepEqual(result.messages, [f.peer])
})

test('native iteration drops a prepared owner snapshot after the verified workspace is withdrawn', async t => {
  const f = await ready(t)
  t.after(f.ctx.on('agent/pre-step', async (_payload, next) => {
    const decision = await next()
    const before = decision.messages
    assert.equal(before[1]?.source.kind, 'workflows-controls')
    f.ctx.workspaceRegistry.get = () => undefined
    assert.deepEqual([...before].map(message => message.source.kind), ['user'], 'the native iterator must reject the withdrawn proof')
    return decision
  }, { prepend: true }))
  const result = await f.step(2)
  assert.deepEqual(result.messages, [f.peer])
})

for (const lost of ['the native registration', 'the exact registered Session', 'the mounted controls source']) {
  test(`native iteration rejects an already-copied owner proposal after losing ${lost}`, async t => {
    const f = await ready(t, { nativeRegistration: true })
    t.after(f.ctx.on('agent/pre-step', async (_payload, next) => {
      const decision = await next()
      const before = decision.messages
      assert.equal(before[1]?.source.kind, 'workflows-controls')
      if (lost === 'the mounted controls source') await f.ctx.storageDomain.get('workflows_controls').close()
      else {
        const get = f.ctx.sessions.get.bind(f.ctx.sessions)
        const nextSession = lost === 'the native registration' ? undefined : createTestSession(f.root.id, [], f.root.session.header)
        t.mock.method(f.ctx.sessions, 'get', id => id === f.root.id ? nextSession : get(id))
      }
      assert.deepEqual([...before], [f.peer], 'retaining the copied proposal must not authorize stale facts')
      return decision
    }, { prepend: true }))
    const result = await f.step(2)
    assert.deepEqual(result.messages, [f.peer])
    assert.equal(result.startsRequestSeries, true)
  })
}

for (const lost of ['owner workspace', 'registered parent Session', 'cold parent persistence provider']) {
  test(`an already-copied assigned child proposal cannot survive withdrawal of its ${lost}`, async t => {
    const coldParent = lost === 'cold parent persistence provider'
    const f = await ready(t, { nativeRegistration: !coldParent, coldParent })
    const { runtime, child } = f
    const descriptor = child.session.ownEvents()[0]
    child.session = createTestSession(child.id, [], child.session.header)
    child.session.append(descriptor.type, descriptor.data)
    let sequence = 0
    const apply = async command => {
      const current = await runtime.readSession(caller('root'), 'root', signal())
      await runtime.applyInstrument(caller('root'), 'root', { operationId: 'child-cut-' + ++sequence,
        expectedRevision: current.records.businessRevision, workflowId: 'flow', ...command }, signal())
    }
    await apply({ action: 'put-workflow', value: workflow })
    await apply({ action: 'put-task-reference', localTicketId: 'A', value: { locator: 'fixture-assigned-detail', source: { kind: 'unverified' } } })
    await runtime.assign(caller('root'), { sessionId: child.id, workflowId: 'flow', ticketIds: ['A'] }, signal())
    if (coldParent) f.agents.delete(f.root.id)
    t.after(f.ctx.on('agent/pre-step', async (_payload, next) => {
      const decision = await next(), before = decision.messages
      assert.match(before[1]?.content[0].text, /fixture-assigned-detail/)
      if (lost === 'owner workspace') f.ctx.workspaceRegistry.get = () => undefined
      else if (coldParent) f.ctx.sessionPersistence = { identity: Symbol('fixture-replacement'), async stat() { return undefined } }
      else {
        const replacement = createTestSession(f.root.id, [], f.root.session.header)
        const get = f.ctx.sessions.get.bind(f.ctx.sessions)
        t.mock.method(f.ctx.sessions, 'get', id => id === f.root.id ? replacement : get(id))
      }
      assert.equal(await f.mounted.ports.readSessionPolicy(child.id, signal()), undefined)
      assert.deepEqual([...before], [f.peer])
      return decision
    }, { prepend: true }))
    const decision = await f.ctx.waterfall('agent/pre-step', { agent: child, messages: [f.peer], turn: 1, step: 1, signal: signal() },
      async () => ({ kind: 'enter', messages: [f.peer], startsRequestSeries: true }))
    assert.deepEqual(decision.messages, [f.peer])
    assert.equal(decision.startsRequestSeries, true)
  })
}
