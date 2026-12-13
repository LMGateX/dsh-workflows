import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setImmediate as tick } from 'node:timers/promises'
import { actualAgent, caller, deferred, loadSDK, mountedFixture, policy, signal } from './fixtures/runtime-host.mjs'
import { createTestSession } from './fixtures/session-sdk.mjs'

const { TypertGatewayService } = await loadSDK('@deepseek-ai/dsh-api-gateway')

async function mounted(t) {
  const source = new Map(), other = actualAgent('other')
  const f = await mountedFixture(t, {
    enabledNativeCounter: true,
    configureBeforeMount({ root, agents }) {
      for (const agent of [root, other]) agent.session = createTestSession(agent.id, [], agent.session.header)
      agents.set(other.id, other)
    },
  })
  const ports = f.mounted.ports, open = ports.openUnitStorage.bind(ports)
  ports.openUnitStorage = async (name, parse) => {
    const store = await open(name, parse)
    if (!name.startsWith('worktrees_')) return store
    if (!source.has(name)) source.set(name, { read: store.read.bind(store), compareAndSwap: store.compareAndSwap.bind(store) })
    return source.get(name)
  }
  const gateway = new TypertGatewayService(f.ctx, {})
  const remote = (method, args, control = signal()) => gateway.invoke({ namespace: 'mattpocockControls', method, args, peer: f.peer, signal: control })
  return { ...f, source, other, remote }
}

async function admitted(f, agent, step, commit = false) {
  const messages = []
  const decision = await f.ctx.waterfall('agent/pre-step', { agent, messages, turn: 1, step, signal: signal() },
    async () => ({ kind: 'enter', messages }))
  assert.equal(decision.kind, 'enter')
  const owned = decision.messages.filter(message => message.source.kind === 'mattpocock-controls')
  if (commit) for (const message of owned) agent.session.append('user/message', message, { surfaceOp: 'append' })
  return owned.map(message => message.content[0].text).join('\n')
}

const readRegistry = (f, sid = 'root', control = signal()) => f.runtime.worktreeAction(caller(sid), sid, { action: 'read' }, control)
const remoteWorktree = (f, sessionId, request = { action: 'read' }, control = signal()) =>
  f.remote('worktreeAction', { sessionId, request }, control)

test('a pure registry fault reaches its caller unchanged and does not fail the admitted durability frontier', async t => {
  const f = await mounted(t)
  await readRegistry(f)
  const [store] = f.source.values()
  const error = new Error('fixture registry backend fault')
  const read = store.read, cas = store.compareAndSwap
  let reads = 0, writes = 0
  store.read = async () => { if (++reads === 1) throw error; return read() }
  store.compareAndSwap = (...args) => { writes++; return cas(...args) }
  await assert.rejects(readRegistry(f), actual => actual === error)
  const snapshot = await admitted(f, f.root, 1)
  assert.match(snapshot, /Current runtime facts/)
  assert.doesNotMatch(snapshot, /durability-commit-failed|fixture registry backend fault/)
  assert.ok(reads > 1)
  assert.equal(writes, 0)
})
test('aborting an in-flight registry query releases the permission FIFO before its physical read settles', async t => {
  const f = await mounted(t)
  await readRegistry(f)
  const [store] = f.source.values()
  assert.match(await admitted(f, f.root, 1), /Current runtime facts/)
  assert.match(await admitted(f, f.other, 1), /Current runtime facts/)
  const entered = deferred(), release = deferred(), control = new AbortController()
  const reason = new Error('fixture cancelled worktree caller')
  const read = store.read, cas = store.compareAndSwap
  let reads = 0, writes = 0, readOutcome
  store.read = async () => {
    if (++reads === 1) { entered.resolve(); await release.promise; throw new Error('late fixture read rejection') }
    return read()
  }
  store.compareAndSwap = (...args) => { writes++; return cas(...args) }
  const reading = remoteWorktree(f, f.root.id, { action: 'read' }, control.signal).then(value => { readOutcome = value }, error => { readOutcome = error })
  let permission, snapshots
  try {
    await entered.promise
    control.abort(reason)
    permission = f.remote('grantPolicy', { sessionId: f.child.id, enabled: true, expectedRevision: 0 })
    snapshots = Promise.all([admitted(f, f.root, 2), admitted(f, f.other, 2)])
    const [same, independent] = await snapshots
    assert.match(same, /Current runtime facts/)
    assert.match(independent, /Current runtime facts/)
    assert.equal(readOutcome?.code, 'gateway/cancelled')
    assert.equal(readOutcome?.cause, reason)
    const granted = await permission
    assert.equal(granted.revision, 1)
    assert.deepEqual(granted.grants, [{ sessionId: f.child.id, enabled: true }])
    assert.equal(writes, 0)
  } finally {
    release.resolve()
    await Promise.allSettled([reading, permission, snapshots])
  }
  assert.equal(readOutcome.cause, reason)
  assert.equal(writes, 0)
})

test('a cold registry open does not bypass a mounted policy revocation', async t => {
  const f = await mounted(t), ports = f.mounted.ports
  const entered = deferred(), release = deferred(), open = ports.openUnitStorage
  let opens = 0, queries = 0
  ports.openUnitStorage = async (name, parse) => {
    if (!name.startsWith('worktrees_')) return open(name, parse)
    opens++; entered.resolve(); await release.promise
    const store = await open(name, parse)
    const read = store.read
    store.read = () => { queries++; return read() }
    return store
  }
  const pending = assert.rejects(remoteWorktree(f, f.root.id), { code: 'feature-disabled' })
  try {
    await entered.promise
    const saved = await f.remote('savePolicy', { intent: { ...policy(), extensionEnabled: false }, expectedRevision: 1 })
    assert.equal(saved.extensionEnabled, false)
  } finally { release.resolve(); await pending }
  assert.deepEqual({ opens, queries }, { opens: 1, queries: 0 })
})

test('a completed worktree query cannot publish when the owner lineage changes during the source read', async t => {
  const f = await mounted(t)
  await remoteWorktree(f, f.root.id)
  const [store] = f.source.values()
  const entered = deferred(), release = deferred(), read = store.read
  store.read = async () => { entered.resolve(); await release.promise; return read() }
  const pending = remoteWorktree(f, f.root.id)
  const rejected = assert.rejects(pending, { code: 'feature-disabled' })
  try {
    await entered.promise
    const replacement = actualAgent(f.root.id, { parent: f.other.id, managed: true })
    replacement.session = createTestSession(replacement.id, [], replacement.session.header)
    replacement.session.append('subagent/descriptor', { version: 3, mode: 'continuable', provider: 'spawn', label: 'fixture' })
    f.agents.set(replacement.id, replacement)
  } finally { release.resolve(); await rejected }
})

test('a started worktree mutation still fences other effects and first-use association registration', async t => {
  const f = await mounted(t), ports = f.mounted.ports
  const timeoutStages = []
  const reportTiming = ports.reportConsumptionTiming
  ports.reportConsumptionTiming = sample => { if (sample.outcome === 'timeout') timeoutStages.push(sample.stage); reportTiming(sample) }
  // The controlled native port supplies an accepted child, but Runtime performs the real binding CAS.
  ports.flushSession = async () => true
  ports.createContinuable = async (exec, request) => {
    const agent = actualAgent(request.childId, { parent: exec.agent.id, managed: true })
    f.agents.set(agent.id, agent)
    return { childId: agent.id, messageId: 'fixture native creation' }
  }
  const creation = await f.runtime.delegate(caller(f.root.id), { operationId: 'seed-binding', description: 'Worker', prompt: 'Fixture' },
    { agent: f.root, callId: 'seed-binding', signal: signal() })
  assert.equal(creation.binding, 'confirmed')
  const before = await remoteWorktree(f, f.root.id)
  const [row] = before.rows, [store] = f.source.values()
  assert.equal(before.current[0].bindingId, row.bindingId)
  assert.deepEqual(await remoteWorktree(f, f.root.id), before)
  assert.deepEqual(await remoteWorktree(f, f.child.id), before, 'authenticated operator keeps the legacy owner-route read')
  await assert.rejects(readRegistry(f, f.child.id), { code: 'access-denied' })
  assert.match(await admitted(f, f.root, 1, true), /Current runtime facts/)
  assert.match(await admitted(f, f.other, 1, true), /Current runtime facts/)

  const newOwner = actualAgent('new-owner')
  f.agents.set(newOwner.id, newOwner)
  const writeAssociation = ports.controlsStorage.compareAndSwap.bind(ports.controlsStorage)
  let associationWrites = 0, writes = 0, completed = 0
  ports.controlsStorage.compareAndSwap = (expected, next) => {
    if (next.associations.some(row => row.sessionId === newOwner.id)) associationWrites++
    return writeAssociation(expected, next)
  }
  const entered = deferred(), release = deferred(), cas = store.compareAndSwap
  store.compareAndSwap = async (...args) => {
    writes++; entered.resolve(); await release.promise
    const result = await cas(...args); completed++; return result
  }
  const updating = remoteWorktree(f, f.root.id, { action: 'update', command: {
    operationId: 'write-discarded', bindingId: row.bindingId, expectedRevision: row.revision, state: 'discarded',
  } })
  let newRead, same, other, permission, queuedRead, queuedOutcome
  try {
    await entered.promise
    newRead = remoteWorktree(f, newOwner.id)
    same = admitted(f, f.root, 2)
    other = admitted(f, f.other, 2)
    permission = f.remote('grantPolicy', { sessionId: f.child.id, enabled: true, expectedRevision: 0 })
    const control = new AbortController(), reason = new Error('fixture queued registry cancellation')
    queuedRead = readRegistry(f, f.root.id, control.signal).then(value => { queuedOutcome = value }, error => { queuedOutcome = error })
    await tick()
    control.abort(reason)
    assert.deepEqual(await Promise.all([same, other]), ['', ''])
    assert.equal(timeoutStages.filter(stage => stage === 'frontier').length, 1, 'the relevant submitted write still consumes the fixed frontier budget')
    assert.ok(timeoutStages.every(stage => stage === 'frontier' || stage === 'queue'), 'unrelated policy FIFO work cannot be presented as data')
    assert.equal(queuedOutcome, reason)
    assert.deepEqual({ writes, completed, associationWrites }, { writes: 1, completed: 0, associationWrites: 0 })
    assert.equal((await ports.readPolicyGrants()).revision, 0)
  } finally {
    release.resolve()
    await Promise.allSettled([updating, newRead, same, other, permission, queuedRead])
  }
  assert.deepEqual({ writes, completed, associationWrites }, { writes: 1, completed: 1, associationWrites: 1 })
  assert.equal((await updating).value.business.state, 'discarded')
  assert.equal((await remoteWorktree(f, f.root.id)).current[0].value.business.state, 'discarded')
  assert.equal((await permission).revision, 1)
  assert.deepEqual(await newRead, {
    revision: 0, checkpointRev: 0, rows: [], current: [],
    sourceCoverage: { kind: 'history-only', throughRevision: 0, removedVersions: 0, removed: [] },
  })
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
  const reading = readRegistry(f, owner.id, control.signal).then(value => { outcome = value }, error => { outcome = error })
  let permission
  try {
    await entered.promise
    control.abort(reason)
    permission = f.remote('grantPolicy', { sessionId: f.child.id, enabled: true, expectedRevision: 0 }).then(value => { granted = true; return value })
    await tick()
    assert.equal(outcome, reason)
    assert.deepEqual({ writes, completed, granted }, { writes: 1, completed: 0, granted: false })
    assert.equal(f.source.size, 0)
  } finally {
    release.resolve()
    await Promise.allSettled([reading, permission])
  }
  assert.equal(completed, 1)
  assert.equal((await permission).revision, 1)
  assert.equal((await f.runtime.readModelIdentity(caller(owner.id), owner.id, signal())).instance.ownerSessionId, owner.id)
  assert.equal(f.source.size, 0, 'an aborted caller starts no registry open after the CAS')
})
