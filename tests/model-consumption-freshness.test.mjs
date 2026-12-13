import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import { test } from 'node:test'
import { actualAgent, caller, core, mountedFixture, policy, signal, workflow } from './fixtures/runtime-host.mjs'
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
    const rows = [...decision.messages].filter(message => message.source.kind === 'mattpocock-controls')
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

test('a native worktree observation identity fault reaches the warm owner as redacted health', installedHost, async t => {
  let failure, failed = 0
  const f = await ownerFixture(t, ports => {
    const authorize = ports.authorizeCaller.bind(ports)
    ports.authorizeCaller = (...args) => {
      if (failure && args[1] === 'root') {
        const error = failure; failure = undefined; failed++
        throw error
      }
      return authorize(...args)
    }
  })
  await f.next(); await setImmediate(); await f.next()
  const before = f.reads()
  failure = new Error('private fixture failing before tracked observation')
  await f.runtime.postExecute(caller('root'), { agent: f.root, name: 'create_worktree', callId: 'obs-fault', rootCallId: 'obs-fault' },
    { isError: false, value: { path: '/fixture/new-observation', branch: 'pending', baseCommit: 'a'.repeat(40), repositoryRoot: '/fixture/repo' } }, '1:2')
  assert.equal(failed, 1, 'composing the identity fault must not require a durable CAS or native change')
  const [text] = await f.next()
  assert.match(text, /worktree-observations-unavailable/)
  assert.doesNotMatch(text, /private fixture|new-observation/)
  assert(f.reads() > before, 'the new owner health reaches a real model projection in the same elapsed interval')
})

test('an unattributed observation failure enters the owner cut only after its creator is verified', installedHost, async t => {
  let failCreator = false
  const f = await ownerFixture(t, ports => {
    const authorize = ports.authorizeCaller.bind(ports)
    ports.authorizeCaller = (...args) => {
      if (failCreator && args[1] === 'child') { failCreator = false; throw new Error('private attribution fixture') }
      return authorize(...args)
    }
  })
  await f.next(); await setImmediate(); await f.next()
  failCreator = true
  await f.runtime.postExecute(caller('child'), { agent: f.child, name: 'create_worktree', callId: 'unattributed', rootCallId: 'unattributed' },
    { isError: false, value: { path: '/fixture/unattributed', branch: 'pending', baseCommit: 'a'.repeat(40), repositoryRoot: '/fixture/repo' } }, '1:2')
  assert.equal(failCreator, false)
  assert.deepEqual(await f.next(), [], 'the owner cannot claim failure coverage from an unrelated source hint')
  await f.runtime.readSession(caller('child'), 'child', signal())
  const [text] = await f.next()
  assert.match(text, /worktree-observations-unavailable/)
  assert.doesNotMatch(text, /private attribution fixture/)
})

test('a different owner registering and writing does not dirty the current model proof', installedHost, async t => {
  const f = await ownerFixture(t)
  await f.next(); await setImmediate(); await f.next()
  const other = actualAgent('unrelated-owner')
  f.agents.set(other.id, other)
  await f.runtime.applyInstrument(caller(other.id), other.id, { operationId: 'unrelated', expectedRevision: 0,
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
      assert.equal([...decision.messages].filter(message => message.source.kind === 'mattpocock-controls').length, 1)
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
  await f.ctx.storageDomain.get('mattpocock_instruments').close()
  const [text] = await f.next()
  assert.match(text, /^Instrument state stale: snapshot-read-failed/)
  assert.doesNotMatch(text, /Current runtime facts|mattpocock_instruments/)
})

test('an uncertain write in a shared mounted table withdraws another owner’s warm body', installedHost, async t => {
  let injectFault = false
  const f = await ownerFixture(t, undefined, ctx => {
    const kv = ctx.storage.backend.get().kv, open = kv.open.bind(kv)
    kv.open = async descriptor => {
      const unit = await open(descriptor)
      if (descriptor.name !== 'mattpocock_instruments') return unit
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
  await assert.rejects(f.runtime.applyInstrument(caller(other.id), other.id, { operationId: 'failed-write', expectedRevision: 0,
    action: 'put-workflow', workflowId: 'other-flow', value: workflow }, signal()), /synthetic failure inside instrument table CAS/)
  const [text] = await f.next()
  assert.match(text, /^Instrument state stale: snapshot-read-failed/)
  assert.doesNotMatch(text, /Current runtime facts|synthetic failure/)
})

test('retained resources still observe unversioned Git on the original non-sliding deadline', installedHost, async t => {
  const dir = '/fixture', path = dir + '/tree', repositoryPath = dir + '/repo', gitCommonDir = repositoryPath + '/.git',
    gitDir = gitCommonDir + '/worktrees/tree', branchRef = 'refs/heads/tree', baseOid = 'a'.repeat(40)
  let missing = false, checks = 0
  const f = await ownerFixture(t, ports => {
    ports.gitRunnerForSession = () => ({
      async authorize({ paths }) { if (paths.length === 5) checks++ },
      async lstat(name) { if (name === path && missing) throw Object.assign(new Error('absent'), { code: 'ENOENT' }); return { kind: 'directory', identity: name } },
      async realpath(name) { return name },
      async run(argv, cwd) {
        const args = argv.slice(5).join(' ')
        const outputs = {
          'rev-parse --show-toplevel': cwd,
          'rev-parse --path-format=absolute --git-common-dir': gitCommonDir,
          'rev-parse --absolute-git-dir': cwd === path ? gitDir : gitCommonDir,
          'symbolic-ref --quiet HEAD': cwd === path ? branchRef : 'refs/heads/main',
          'rev-parse --verify HEAD^{commit}': baseOid,
          ['rev-parse --verify ' + branchRef]: baseOid,
          'worktree list --porcelain -z': 'worktree ' + path + '\0branch ' + branchRef + '\0\0',
        }
        return { stdout: outputs[args] ?? '', stderr: '', exitCode: 0 }
      },
    })
  })
  const { instance } = await f.runtime.readSession(caller(f.root.id), f.root.id, signal())
  await f.mounted.ports.resourceStorage.compareAndSwap(0, core.parseResourceDocument({ schemaVersion: 1, revision: 1, leases: [], resources: [{
    resourceId: 'git-live-tree', controlWorkspaceId: instance.controlWorkspaceId, ownerInstanceId: instance.instrumentInstanceId,
    identity: { repositoryPath, root: dir, path, gitCommonDir, gitCommonDirIdentity: gitCommonDir, gitDir, gitDirIdentity: gitDir,
      pathIdentity: path, rootIdentity: dir, branchRef, branchOwned: true, ownership: 'owned', baseOid },
    status: 'retained', business: {}, businessAuthorId: 'agent:root', references: [],
    retireRequest: null, entrancesClosed: false, nativeColdResumeClosed: false, diagnostic: null,
  }] }))
  const [before] = await f.next()
  assert.match(before, /"identityVerified":true/)
  const initialChecks = checks
  missing = true
  f.advance(1_000)
  assert.deepEqual(await f.next(), [])
  assert.equal(checks, initialChecks)
  f.advance(1_000)
  const [after] = await f.next()
  assert.match(after, /"observation":{"facts":null,"factsDigest":null}/)
  assert.equal(checks, initialChecks + 1, 'only a real physical observation discovers the disappeared checkout')
})
