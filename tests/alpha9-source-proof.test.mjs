import assert from 'node:assert/strict'
import { test } from 'node:test'
import { actualAgent, caller, core, deferred, mountedFixture, operator, policy, signal } from './fixtures/runtime-host.mjs'
import { createTestSessionStore, mountTestSession } from './fixtures/session-sdk.mjs'

async function sourceFixture(t, configure = () => {}) {
  let ports, builds = 0, elapsed = 0
  t.mock.method(performance, 'now', () => elapsed)
  const f = await mountedFixture(t, { futureNativeActivityKnown: true,
    async configureBeforeMount(state) {
      state.root.session = await mountTestSession(state.ctx, createTestSessionStore(state.ctx), state.root.id, { cwd: '/fixture' })
      configure(state)
    },
    runtimeCreated(_runtime, p) {
      ports = p
      const report = p.reportConsumptionActivity
      p.reportConsumptionActivity = event => {
        if (event === 'projectionBuilds') builds++
        report?.(event)
      }
    },
  })
  await f.saveEnabledFixturePolicy(policy())
  async function step(n) {
    const decision = await f.ctx.waterfall('agent/pre-step', { agent: f.root, messages: [], turn: 1, step: n, signal: signal() },
      async () => ({ kind: 'enter', messages: [] }))
    const additions = [...decision.messages].filter(message => message.source.kind === 'workflows-controls')
    for (const message of additions) f.root.session.append('user/message', message, { surfaceOp: 'append' })
    return additions.map(message => message.content[0].text)
  }
  return { ...f, ports, step, builds: () => builds, advance: ms => { elapsed += ms } }
}

test('P2: a proved cold body reuses the freshly opened source cut on the next admitted step', async t => {
  const f = await sourceFixture(t)
  const count = await f.ports.nativeSubagentActivity(f.root.id, signal())
  await new Promise(setImmediate)
  assert.equal(count.known || (await f.ports.nativeSubagentActivity(f.root.id, signal())).known, true, 'native membership must be established independently of the body')
  assert.match((await f.step(1))[0], /Current runtime facts/)
  assert.equal(f.builds(), 1)
  assert.deepEqual(await f.step(2), [])
  assert.equal(f.builds(), 1, 'the first successful body must not retain pre-open source tokens')
  f.advance(60_001)
  assert.deepEqual(await f.step(3), [])
  assert.equal(f.builds(), 1)
})

test('E2: a proved foreign root with a cold creator does not refresh the local automatic cut', async t => {
  let leaf, other, replacementUnproved = false
  const f = await sourceFixture(t, ({ ctx, agents, child, root }) => {
    other = actualAgent('other')
    leaf = actualAgent('foreign-leaf', { parent: 'cold-parent', managed: true })
    leaf.status = 'idle'
    agents.set(other.id, other); agents.set(leaf.id, leaf)
    ctx.provide('subagents', {
      rootOf(agent) {
        if (agent.id === leaf.id && replacementUnproved) throw new Error('native root unavailable')
        return agent === child ? root : agent === leaf ? other : agent
      },
      async listChildren(sid) { return sid === root.id ? [{ id: child.id, createdAt: 0, mode: 'continuable', label: child.id, name: child.id }] : [] },
    })
  })
  await f.ports.nativeSubagentActivity(f.root.id, signal())
  await new Promise(setImmediate)
  assert.equal((await f.ports.nativeSubagentActivity(f.root.id, signal())).known, true)
  assert.match((await f.step(1))[0], /Current runtime facts/)
  const baseline = f.builds()
  f.advance(60_001)
  leaf.status = 'running'
  assert.deepEqual(await f.step(2), [])
  assert.equal(f.builds(), baseline, 'foreign runtime and creator gaps do not stale a closed local cut')
  assert.equal((await f.runtime.readSession(caller('root'), 'root', signal())).windows.S.used, 0)
  leaf = actualAgent(leaf.id, { parent: 'cold-parent', managed: true })
  f.agents.set(leaf.id, leaf)
  assert.deepEqual(await f.step(3), [])
  assert.equal(f.builds(), baseline, 'the new foreign Agent must provide its own exact root proof')
  replacementUnproved = true
  await f.step(4)
  assert(f.builds() > baseline, 'loss of the independently verified runtime root must refresh')
  const unknown = await f.runtime.readSession(caller('root'), 'root', signal())
  assert.equal(unknown.windows.S.countKnown, false)
  assert.equal(unknown.windows.S.countReason, 'native-subagent-runtime-root-unavailable')
})

test('P1: one live-index enumeration per synchronous cut on an unchanged admitted step', async t => {
  const f = await sourceFixture(t)
  await f.ports.nativeSubagentActivity(f.root.id, signal())
  await new Promise(setImmediate)
  await f.step(1)
  await f.step(2)
  const base = f.builds()
  const counts = []
  let calls = 0, rows = 0
  t.mock.method(f.ctx.agents, 'list', () => {
    calls++; rows += f.agents.size
    return [...f.agents.values()]
  })
  for (const [i, size] of [2, 102, 1002].entries()) {
    while (f.agents.size < size) {
      const a = actualAgent('unrelated-root-' + f.agents.size)
      f.agents.set(a.id, a)
    }
    calls = rows = 0
    assert.deepEqual(await f.step(i + 3), [])
    counts.push([calls, rows])
  }
  assert.equal(f.builds(), base)
  t.diagnostic(`enumeration calls / rows: ${JSON.stringify(counts)}`)
  assert.deepEqual(counts, [[2, 4], [2, 204], [2, 2004]])
})

test('E2: ordinary cold child lookup attributes an earlier native coverage gap to its owner cut', async t => {
  const f = await sourceFixture(t, ({ ctx, child }) => {
    const header = child.session.header, events = child.session.ownEvents()
    ctx.provide('sessionPersistence', { identity: Symbol('cold-child'), async stat(id) {
      if (id === child.id) return { header, revision: 'initial' }
    } })
    ctx.set('sessionQuery', { async observeSession(id) {
      assert.equal(id, child.id, 'only the fixture child has cold source evidence')
      return { header, events, inheritedEventCount: 0, source: 'cold', [Symbol.dispose]() {} }
    } })
  })
  f.agents.delete(f.child.id)
  await f.ports.nativeSubagentActivity(f.root.id, signal())
  await new Promise(setImmediate)
  await f.runtime.observe({ kind: 'subagent-end', local: true, sessionId: f.child.id, provider: 'spawn', runId: 'cold-run', stopReason: 'completed' })
  const [initial] = await f.step(1)
  assert.match(initial, /Current runtime facts/)
  assert.doesNotMatch(initial, /native-executions-unavailable/)
  const builds = f.builds()
  await f.runtime.readModelCurrent(operator, f.child.id, signal())
  const read = await f.runtime.readSession(operator, f.root.id, signal())
  assert.equal(read.health.find(row => row.scope === 'native-executions')?.status, 'unknown')
  f.advance(60_001)
  await f.step(2)
  assert(f.builds() > builds, 'proved attribution invalidates the automatic owner even without another mutation')
})

function resource(instance, name, status = 'retained', ownership = 'owned') {
  const root = '/fixture', repositoryPath = root + '/repo', gitCommonDir = repositoryPath + '/.git'
  const path = root + '/' + name, gitDir = gitCommonDir + '/worktrees/' + name
  return { resourceId: name, ownerInstanceId: instance.instrumentInstanceId, controlWorkspaceId: instance.controlWorkspaceId,
    identity: { root, repositoryPath, path, gitCommonDir, gitDir, gitCommonDirIdentity: gitCommonDir, gitDirIdentity: gitDir,
      pathIdentity: path, rootIdentity: root, branchRef: 'refs/heads/' + name, branchOwned: ownership === 'owned', ownership, baseOid: 'a'.repeat(40) },
    status, business: {}, businessAuthorId: 'agent:' + instance.ownerSessionId, references: [], retireRequest: null,
    entrancesClosed: status === 'retired', nativeColdResumeClosed: status === 'retired', diagnostic: null }
}

const seed = (f, revision, resources) => f.mounted.ports.resourceStorage.compareAndSwap(revision - 1,
  core.parseResourceDocument({ schemaVersion: 1, revision, resources, leases: [] }))

test('retired owned and borrowed rows stay preserved without Git observations on automatic or explicit reads', async t => {
  const checks = []
  const f = await sourceFixture(t)
  f.ports.gitRunnerForSession = () => ({
    async authorize({ paths }) { checks.push(paths[2]) },
    async lstat() { throw Object.assign(new Error('fixture path absent'), { code: 'ENOENT' }) },
  })
  const before = await f.runtime.readSession(operator, f.root.id, signal())
  await new Promise(setImmediate)
  const retired = resource(before.instance, 'retired-tree', 'retired')
  assert.equal(await seed(f, 1, [retired]), true)
  assert.match((await f.step(1))[0], /Current runtime facts/)
  const baseline = f.builds()
  f.advance(2_001)
  assert.deepEqual(await f.step(2), [])
  f.advance(60_001)
  assert.deepEqual(await f.step(3), [])
  assert.deepEqual(checks, [], 'no physical inspection for an owned, fully retired, noncontributing model row')
  assert.equal(f.builds(), baseline)
  assert.equal(f.runtime.resourceAction, undefined)
  const explicit = await f.runtime.readSession(operator, f.root.id, signal())
  assert.doesNotMatch(JSON.stringify(explicit), /retired-tree/)
  assert.deepEqual(checks, [])
  const borrowed = resource(before.instance, 'retired-borrow', 'retired', 'borrowed')
  assert.equal(await seed(f, 2, [retired, borrowed]), true)
  const retained = await f.ports.resourceStorage.read()
  assert.deepEqual(await f.step(4), [])
  assert.equal(f.builds(), baseline)
  const observed = await f.runtime.readObservedSession(operator, f.root.id, signal())
  assert.deepEqual(observed.instance, before.instance)
  assert.equal(observed.sessionId, f.root.id)
  assert.doesNotMatch(JSON.stringify(observed), /retired-borrow|retired-tree/)
  assert.deepEqual(checks, [])
  assert.deepEqual(await f.ports.resourceStorage.read(), retained)
})

// A separate storage writer changes the source proof without an in-process invalidation.
function publishWorkflow(f, instance, title) {
  const command = { action: 'put-workflow', operationId: 'workflow', expectedRevision: 0, workflowId: 'flow', value: { title, axes: [] } }
  const events = [{ revision: 1, recordedAt: 1, author: caller(instance.ownerSessionId), command }]
  return f.ports.instrumentStorage.compareAndSwap(instance.instrumentInstanceId, 0, { ...instance, schemaVersion: 1, revision: 1, events })
}

test('foreign identity updates and retained tree changes do not invalidate a stable local source proof', async t => {
  const f = await sourceFixture(t)
  const before = await f.runtime.readSession(operator, f.root.id, signal())
  await new Promise(setImmediate)
  const other = actualAgent('other')
  f.agents.set(other.id, other)
  const controls = new core.WorkspaceControls(f.mounted.ports.controlsStorage, f.mounted.ports.authority)
  const { instance } = await controls.ensureSession(operator.principalId, other.id)
  assert.notEqual(instance.instrumentInstanceId, before.instance.instrumentInstanceId)
  const foreign = resource(instance, 'other-tree')
  assert.equal(await seed(f, 1, [foreign]), true)
  assert.match((await f.step(1))[0], /Current runtime facts/)
  const baseline = f.builds()
  assert.equal(await seed(f, 2, [{ ...foreign, business: { status: 'other owner progress' } }]), true)
  assert.equal(await publishWorkflow(f, instance, 'foreign-workflow'), true)
  assert.deepEqual(await f.step(2), [])
  assert.equal(f.builds(), baseline)
  const local = resource(before.instance, 'local-tree')
  assert.equal(await seed(f, 3, [foreign, local]), true)
  assert.deepEqual(await f.step(3), [])
  assert.equal(f.builds(), baseline)
  assert.equal(await publishWorkflow(f, before.instance, 'local-workflow'), true)
  const [current] = await f.step(4)
  assert.match(current, /local-workflow/, 'a real locally visible identity change is not ignored')
  assert.doesNotMatch(current, /local-tree|other-tree|foreign-workflow/)
  assert(f.builds() > baseline)
})

test('a cold body cannot be stamped with a newer workflow proof observed after the first source read', async t => {
  const readStarted = deferred(), resume = deferred()
  const f = await sourceFixture(t)
  t.after(() => resume.resolve())
  await f.ports.nativeSubagentActivity(f.root.id, signal())
  await new Promise(setImmediate)
  const grants = f.ports.readPolicyGrants.bind(f.ports)
  let first = true
  f.ports.readPolicyGrants = async () => {
    if (first) { first = false; readStarted.resolve(); await resume.promise }
    return grants()
  }
  const controls = new core.WorkspaceControls(f.mounted.ports.controlsStorage, f.mounted.ports.authority)
  const { instance } = await controls.readSession(operator.principalId, f.root.id)
  const pending = f.step(1)
  await readStarted.promise
  try {
    assert.equal(await publishWorkflow(f, instance, 'arrived-during-read'), true)
  } finally { resume.resolve() }
  const [current] = await pending
  assert.match(current, /arrived-during-read/, 'published facts come from a body rebuilt under a new A')
  assert.equal(f.builds(), 2)
  assert.deepEqual(await f.step(2), [])
  assert.equal(f.builds(), 2)
})
