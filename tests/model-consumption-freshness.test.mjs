import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import { test } from 'node:test'
import { actualAgent, caller, mountedFixture, policy, signal } from './fixtures/runtime-host.mjs'
const workflow = { title: 'Cooperation', axes: [] }
import { createTestSession } from './fixtures/session-sdk.mjs'

const installedHost = { skip: !process.env.DSH_CONTROLS_HOST_ROOT && 'set DSH_CONTROLS_HOST_ROOT for installed-host probes' }

async function ownerFixture(t, configurePorts = () => {}, configureHost = () => {}) {
  let elapsed = 0, reads = 0
  t.mock.method(performance, 'now', () => elapsed)
  const f = await mountedFixture(t, {
    configureBeforeMount({ ctx, root, child }) {
      root.session = createTestSession(root.id, [], root.session.header)
      configureHost(ctx)
      child.status = 'idle'
      ctx.provide('subagents', { async listChildren(owner) {
        return owner === root.id ? [{ id: child.id, mode: 'continuable', createdAt: 0, label: 'child' }] : []
      } })
    },
    runtimeCreated(_runtime, ports) {
      const read = ports.instrumentStorage.read.bind(ports.instrumentStorage)
      ports.instrumentStorage.read = (...args) => { reads++; return read(...args) }
      configurePorts(ports)
    },
  })
  await f.saveEnabledFixturePolicy(policy())
  let step = 0
  const next = async () => {
    const decision = await f.ctx.waterfall('agent/pre-step', { agent: f.root, messages: [], turn: 1, step: ++step, signal: signal() },
      async () => ({ kind: 'enter', messages: [] }))
    const rows = [...decision.messages].filter(message => message.source.kind === 'workflows-controls')
    for (const message of rows) f.root.session.append('user/message', message, { surfaceOp: 'append' })
    return rows.map(row => row.content[0].text)
  }
  await f.mounted.ports.nativeSubagentActivity(f.root.id)
  await setImmediate()
  return { ...f, next, reads: () => reads, advance: ms => { elapsed += ms } }
}

test('a warm model step consumes a pure owner-child running change without waiting for elapsed freshness', installedHost, async t => {
  const f = await ownerFixture(t)
  await f.next()
  await setImmediate()
  await f.next()
  const before = f.reads()
  f.child.status = 'running' // No event, durable write, or elapsed-time change.
  const after = await f.next()
  const [text] = after
  assert(text?.includes('Current runtime facts'), String(text))
  const facts = JSON.parse(text.split('Current runtime facts (null means unavailable/unknown, not zero):\n')[1])
  assert.equal(facts.windows.S.used, 1, 'the next native input shows one running child')
  assert(f.reads() > before, 'the stale cut cannot be reused by either cache')
})

test('proven unchanged mounted model sources do not rebuild at elapsed deadlines', installedHost, async t => {
  const f = await ownerFixture(t)
  await f.next()
  await setImmediate()
  await f.next()
  const before = f.reads()
  for (const delay of [2_001, 60_000]) {
    f.advance(delay)
    assert.deepEqual(await f.next(), [])
    assert.equal(f.reads(), before, 'elapsed time alone does not rebuild the model body')
  }
})

test('native tree creation results do not dirty a warm owner proof or expose creator state', installedHost, async t => {
  const f = await ownerFixture(t)
  await f.next(); await setImmediate(); await f.next()
  const before = f.reads()
  for (const agent of [f.root, f.child]) {
    const receipt = { isError: false, value: { created: true, path: '/fixture/private-' + agent.id, branch: 'private', baseCommit: 'a'.repeat(40), repositoryRoot: '/fixture' } }
    const result = await f.ctx.waterfall('tools/post-execute', { agent, name: 'enter_worktree', callId: 'native-' + agent.id, rootCallId: 'native-' + agent.id, signal: signal() }, receipt, async () => ({ kind: 'accept' }))
    assert.equal(result.kind, 'accept')
    assert.deepEqual(await f.next(), [])
  }
  assert.equal(f.reads(), before)
  const snapshot = await f.runtime.readSession(caller('root'), 'root', signal())
  assert.doesNotMatch(JSON.stringify(snapshot), /private-root|private-child|worktree-observations-unavailable/)
})

test('a different owner registering and writing does not dirty the current model proof', installedHost, async t => {
  const f = await ownerFixture(t)
  await f.next(); await setImmediate(); await f.next()
  const other = actualAgent('unrelated-owner')
  f.agents.set(other.id, other)
  await f.runtime.seedLegacyIdentity(caller(other.id), other.id, { operationId: 'unrelated', expectedRevision: 0,
    action: 'put-workflow', workflowId: 'other-flow', value: workflow }, signal())
  const before = f.reads()
  f.advance(5_000)
  assert.deepEqual(await f.next(), [])
  assert.equal(f.reads(), before, 'unrelated owner registration and durable records do not replace the current proof')
})

test('a live change after prepare fences the actual native candidate iteration', installedHost, async t => {
  const f = await ownerFixture(t)
  let candidates
  t.after(f.ctx.on('agent/pre-step', async (_payload, next) => {
    const decision = await next()
    if (candidates === undefined) {
      assert.equal([...decision.messages].filter(message => message.source.kind === 'workflows-controls').length, 1)
      candidates = decision.messages
      f.child.status = 'running'
    }
    return decision
  }, { prepend: true }))
  assert.deepEqual(await f.next(), [], 'do not iterate the candidate proved against idle state')
  assert.deepEqual([...candidates], [], 'a retained earlier decision cannot resurrect the old body')
  const [text] = await f.next()
  const facts = JSON.parse(text.split('Current runtime facts (null means unavailable/unknown, not zero):\n')[1])
  assert.equal(facts.windows.S.used, 1, 'the next admitted step installs the current running count')
})

test('an already-open mounted source becoming unreadable invalidates the warm body immediately', installedHost, async t => {
  const f = await ownerFixture(t)
  await f.next(); await setImmediate(); await f.next()
  await f.ctx.storageDomain.get('workflows_instruments').close()
  const [text] = await f.next()
  assert.match(text, /^Instrument state stale: snapshot-read-failed/)
  assert.doesNotMatch(text, /Current runtime facts|workflows_instruments/)
})

test('an uncertain write in a shared mounted table withdraws another owner’s warm body', installedHost, async t => {
  let injectFault = false
  const f = await ownerFixture(t, undefined, ctx => {
    const kv = ctx.storage.backend.get().kv, open = kv.open.bind(kv)
    kv.open = async descriptor => {
      const unit = await open(descriptor)
      if (descriptor.name !== 'workflows_instruments') return unit
      const put = unit.putRecord.bind(unit)
      return { ...unit, async putRecord(...args) {
        if (injectFault) throw new Error('synthetic failure inside instrument table CAS')
        return put(...args)
      } }
    }
  })
  await f.next(); await setImmediate(); await f.next()
  const other = actualAgent('independent-writer')
  f.agents.set(other.id, other)
  injectFault = true
  await assert.rejects(f.runtime.seedLegacyIdentity(caller(other.id), other.id, { operationId: 'failed-write', expectedRevision: 0,
    action: 'put-workflow', workflowId: 'other-flow', value: workflow }, signal()), /synthetic failure inside instrument table CAS/)
  const [text] = await f.next()
  assert.match(text, /^Instrument state stale: snapshot-read-failed/)
  assert.doesNotMatch(text, /Current runtime facts|synthetic failure/)
})

test('historical resources neither trigger physical Git probes nor reappear at elapsed deadlines', installedHost, async t => {
  const dir = '/fixture', path = dir + '/tree', repositoryPath = dir + '/repo', gitCommonDir = repositoryPath + '/.git',
    gitDir = gitCommonDir + '/worktrees/tree', branchRef = 'refs/heads/tree', baseOid = 'a'.repeat(40)
  let checks = 0
  const f = await ownerFixture(t, ports => {
    ports.gitRunnerForSession = () => { checks++; throw new Error('no resource probe permitted') }
  })
  const { instance } = await f.runtime.readSession(caller(f.root.id), f.root.id, signal())
  const retained = { schemaVersion: 1, revision: 1, leases: [], resources: [{
    resourceId: 'git-live-tree', controlWorkspaceId: instance.controlWorkspaceId, ownerInstanceId: instance.instrumentInstanceId,
    identity: { repositoryPath, root: dir, path, gitCommonDir, gitCommonDirIdentity: gitCommonDir, gitDir, gitDirIdentity: gitDir,
      pathIdentity: path, rootIdentity: dir, branchRef, branchOwned: true, ownership: 'owned', baseOid },
    status: 'retained', business: {}, businessAuthorId: 'agent:root', references: [],
    retireRequest: null, entrancesClosed: false, nativeColdResumeClosed: false, diagnostic: null,
  }] }
  f.seedUnopenedUnit('workflows_resources', 'resources', retained)
  const [before] = await f.next()
  assert.match(before, /Current runtime facts/)
  assert.doesNotMatch(before, /git-live-tree|fixture\/tree|identityVerified/)
  for (const delay of [1_000, 1_000, 60_000]) {
    f.advance(delay)
    assert.deepEqual(await f.next(), [])
  }
  assert.equal(checks, 0)
  assert.equal(f.openedUnits.has('workflows_resources'), false)
  assert.deepEqual(f.snapshotUnits().get('workflows_resources').get('resources'), retained)
})
