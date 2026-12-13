import assert from 'node:assert/strict'
import { AsyncLocalStorage } from 'node:async_hooks'
import { test } from 'node:test'
import { fixture, actualAgent, caller, policy, signal, deferred } from './fixtures/runtime-host.mjs'

const oid = 'a'.repeat(40)
const success = (over = {}) => ({ isError: false, value: { path: '/trees/A', branch: 'worktree-A', baseCommit: oid, repositoryRoot: '/repo', ...over } })
function worktreeExec(agent, callId = 'wb-call-1', over = {}) {
  return { name: 'create_worktree', arguments: { name: 'worktree-A' }, callId, rootCallId: callId, token: {}, agent, signal: signal(), deferContext() {}, concludeTurn() {}, ...over }
}
function gitRunner({ head = oid, pathIdentity = '1:2', beforeBranchOid } = {}) {
  const answers = {
    'rev-parse --show-toplevel': '/trees/A',
    'rev-parse --path-format=absolute --git-common-dir': '/repo/.git',
    'rev-parse --absolute-git-dir': '/repo/.git/worktrees/A',
    'symbolic-ref --quiet HEAD': 'refs/heads/worktree-A',
    'rev-parse --verify HEAD^{commit}': head,
    'rev-parse --verify refs/heads/worktree-A': head,
  }
  return {
    async authorize() {},
    async lstat(path) { return { kind: 'directory', identity: path.startsWith('/repo/.git') ? '7:7' : pathIdentity } },
    async realpath(path) { return path },
    async readFile() { return new Uint8Array() },
    async readlink() { return '' },
    async readDirectory() { return [] },
    async run(argv) {
      const key = argv.slice(5).join(' ')
      if (key === 'rev-parse --verify refs/heads/worktree-A') await beforeBranchOid?.()
      if (!Object.hasOwn(answers, key)) return { exitCode: 1, stdout: '', stderr: 'unexpected argv' }
      return { exitCode: 0, stdout: answers[key] + '\n', stderr: '' }
    },
  }
}
async function until(check, timeout = 3000) {
  const started = Date.now()
  for (;;) {
    if (await check()) return
    if (Date.now() - started > timeout) throw new Error('condition was not reached')
    await new Promise(resolve => setTimeout(resolve, 5))
  }
}
const checkState = view => view.worktreeObservations[0]?.value.check.state

test('a successful native creation is observed once and verified through the owner-anchored runner', async t => {
  const f = await fixture(t, { initialPolicy: policy() })
  const child = actualAgent('observer-child', { parent: 'root', managed: true })
  await f.created(child)
  f.setRunner(() => gitRunner())
  const before = await f.read()
  assert.deepEqual(before.worktreeObservations, [])
  await f.runtime.postExecute(caller(child.id), worktreeExec(f.agents.get(child.id)), success(), '4:2')
  const view = await f.read()
  assert.equal(view.worktreeObservations.length, 1)
  const row = view.worktreeObservations[0]
  assert.equal(row.value.path, '/trees/A')
  assert.equal(row.value.branch, 'worktree-A')
  assert.equal(row.value.creatorSessionId, child.id)
  assert.equal(row.value.turn, 4)
  assert.equal(row.value.step, 2)
  assert.equal(row.creatorActivity, 'idle', 'a live resident child that is not running reads as idle')
  assert.equal(row.lane, null, 'no lane binding means the ticket information stays unknown')
  assert.equal(row.value.business.state, 'open')
  assert.equal(view.health.some(entry => entry.scope === 'worktree-observations' && entry.status === 'unknown'), false)
  assert.deepEqual(f.gitCalls.map(entry => entry.sessionId), ['root'], 'verification is anchored at the owner session, not the creating child')
  await until(async () => checkState(await f.read()) === 'verified')
  const checked = (await f.read()).worktreeObservations[0]
  assert.equal(checked.value.check.facts.gitCommonDir, '/repo/.git')
  assert.equal(checked.value.check.facts.pathIdentity, '1:2')
  // The same call replayed (PTC retry, hot reload, duplicate result) never adds a second row.
  await f.runtime.postExecute(caller(child.id), worktreeExec(f.agents.get(child.id)), success(), '4:2')
  assert.equal((await f.read()).worktreeObservations.length, 1)
  assert.equal((await f.read()).worktreeObservations[0].revision, checked.revision)
})

test('a failed call writes nothing and an unavailable Git seam records unknown, never success', async t => {
  const f = await fixture(t, { initialPolicy: policy() })
  const child = actualAgent('unverified-child', { parent: 'root', managed: true })
  await f.created(child)
  await f.runtime.postExecute(caller(child.id), worktreeExec(f.agents.get(child.id), 'wb-failed'), { isError: true, value: null, error: { message: 'creation failed' } }, '4:1')
  assert.deepEqual((await f.read()).worktreeObservations, [], 'a failed tool call is not an observation')
  await f.runtime.postExecute(caller(child.id), worktreeExec(f.agents.get(child.id), 'wb-ok'), success(), '4:2')
  await until(async () => checkState(await f.read()) === 'failed')
  const row = (await f.read()).worktreeObservations[0]
  assert.match(row.value.check.diagnostic, /no permitted fake runner|access-denied/)
  assert.equal(row.value.check.facts, null)
  assert.equal(row.value.check.checkedAt !== null, true)
})

test('native enter_worktree observes only a successful result explicitly marked as created', async t => {
  const f = await fixture(t, { initialPolicy: policy() })
  const child = actualAgent('enter-child', { parent: 'root', managed: true })
  await f.created(child)
  f.setRunner(() => gitRunner())
  const execute = (callId, result, name = 'enter_worktree') => f.runtime.postExecute(
    caller(child.id), worktreeExec(f.agents.get(child.id), callId, { name }), result, '5:1',
  )
  await execute('enter-existing', { isError: false, value: { path: '/trees/existing', repositoryRoot: '/repo', created: false } })
  await execute('enter-not-created', success({ created: false }))
  await execute('enter-missing-marker', success())
  await execute('enter-untyped-marker', success({ created: 'true' }))
  await execute('enter-missing-base', { isError: false, value: { path: '/trees/A', branch: 'worktree-A', repositoryRoot: '/repo', created: true } })
  await execute('enter-failed', { ...success({ created: true }), isError: true })
  await execute('exit', success(), 'exit_worktree')
  assert.deepEqual((await f.read()).worktreeObservations, [])
  assert.deepEqual(f.gitCalls, [])

  await execute('enter-created', success({ created: true, repositoryRoot: '/repo/.agents/worktrees/parent' }))
  await execute('enter-created', success({ created: true, repositoryRoot: '/repo/.agents/worktrees/parent' }))
  const rows = (await f.read()).worktreeObservations
  assert.equal(rows.length, 1)
  assert.equal(rows[0].source, 'program')
  assert.equal(rows[0].value.creatorSessionId, child.id)
  assert.equal(rows[0].value.callId, 'enter-created')
  assert.equal(rows[0].value.repositoryRoot, '/repo/.agents/worktrees/parent', 'do not re-anchor a nested pool to the original project')
  assert.equal(Object.hasOwn(rows[0].value, 'created'), false, 'the tool discriminator is not part of the persisted observation')
})

test('a new native creation at the same path retains the previous proof only in history', async t => {
  const f = await fixture(t, { initialPolicy: policy() })
  const child = actualAgent('new-generation', { parent: 'root', managed: true })
  await f.created(child)
  const replacement = 'b'.repeat(40)
  const create = (callId, baseCommit) => f.runtime.postExecute(caller(child.id),
    worktreeExec(child, callId, { name: 'enter_worktree' }), success({ created: true, baseCommit }), '5:1')
  f.setRunner(() => gitRunner())
  await create('first', oid)
  await until(async () => checkState(await f.read()) === 'verified')
  const [first] = (await f.read()).worktreeObservations
  f.setRunner(() => gitRunner({ head: replacement, pathIdentity: '1:3' }))
  await create('replacement', replacement)
  const unit = [...f.units].find(([name]) => name.startsWith('worktree_observations_'))[1]
  assert.equal((await unit.read()).rows[0].value.callId, 'replacement', 'the native result waits for the new creation to be recorded')
  await until(async () => (await f.read()).worktreeObservations[0].value.check.facts?.headOid === replacement)
  const [latest] = (await f.read()).worktreeObservations
  assert.equal(latest.observationId, first.observationId)
  assert.equal(latest.value.check.facts.pathIdentity, '1:3')
  assert.deepEqual((await unit.read()).rows[0].history.map(v => [v.event, v.value.callId, v.value.check.facts?.headOid]), [
    ['observed', 'first', undefined], ['verified', 'first', oid],
    ['observed', 'replacement', undefined], ['verified', 'replacement', replacement],
  ])
})

test('a late Git probe cannot certify a new creation at the same path', { timeout: 3500 }, async t => {
  const f = await fixture(t, { initialPolicy: policy() })
  const child = actualAgent('racing-generation', { parent: 'root', managed: true })
  await f.created(child)
  const replacement = 'b'.repeat(40)
  const firstEntered = deferred(), nextEntered = deferred(), firstRelease = deferred(), nextRelease = deferred()
  const create = (callId, baseCommit) => f.runtime.postExecute(caller(child.id),
    worktreeExec(child, callId, { name: 'enter_worktree' }), success({ created: true, baseCommit }), '5:1')
  try {
    f.setRunner(() => gitRunner({ beforeBranchOid: async () => { firstEntered.resolve(); await firstRelease.promise } }))
    await create('first', oid)
    await firstEntered.promise
    f.setRunner(() => gitRunner({ head: replacement, pathIdentity: '1:3', beforeBranchOid: async () => { nextEntered.resolve(); await nextRelease.promise } }))
    await create('replacement', replacement)
    await nextEntered.promise
    firstRelease.resolve()
    // With both Git wakes controlled, let the first probe drain its in-memory commit while the second stays parked.
    await new Promise(resolve => setImmediate(resolve))
    const [pending] = (await f.read()).worktreeObservations
    assert.deepEqual([pending.value.callId, pending.value.check.state, pending.value.check.facts], ['replacement', 'unverified', null])
  } finally { firstRelease.resolve(); nextRelease.resolve() }
  await until(async () => (await f.read()).worktreeObservations[0].value.check.facts?.headOid === replacement)
  assert.equal((await f.read()).health.some(h => h.scope === 'worktree-observations'), false)
})

test('restart replay tolerates missing PTC position for a known call and still records the following call', async t => {
  const f = await fixture(t, { initialPolicy: policy() })
  const child = actualAgent('ptc-generation', { parent: 'root', managed: true })
  await f.created(child)
  const first = success({ created: true }), next = success({ created: true, path: '/trees/B', branch: 'worktree-B' })
  const [descriptor] = child.session.ownEvents()
  const recordCall = (subCallId, result) => ({ type: 'tool/ptc-dispatch', data: {
    rootCallId: 'outer', parentCallId: 'outer', subCallId, name: 'enter_worktree', isError: false,
    content: [{ type: 'text', text: JSON.stringify(result.value) }],
  } })
  await f.runtime.postExecute(caller(child.id), worktreeExec(child, 'outer:ptc:1', { rootCallId: 'outer', name: 'enter_worktree' }), first, '5:1')
  child.session.ownEvents = () => [descriptor, recordCall('outer:ptc:1', first), recordCall('outer:ptc:2', next)]
  await f.reopen()
  await until(async () => {
    const view = await f.read()
    return view.worktreeObservations.length === 2 || view.health.some(h => h.scope === 'worktree-observations')
  })
  const view = await f.read()
  assert.deepEqual(view.worktreeObservations.map(({ value, source }) => [value.callId, value.turn, value.step, source]).sort(), [
    ['outer:ptc:1', 5, 1, 'program'], ['outer:ptc:2', null, null, 'replay'],
  ])
  assert.deepEqual(view.health.filter(h => h.scope === 'worktree-observations'), [])
})

test('replay reports a true PTC creation conflict without adopting it or dropping independent missing calls', async t => {
  const f = await fixture(t, { initialPolicy: policy() })
  const child = actualAgent('ptc-conflict', { parent: 'root', managed: true })
  await f.created(child)
  const native = success({ created: true })
  const [descriptor] = child.session.ownEvents()
  const dispatch = (subCallId, result) => ({ type: 'tool/ptc-dispatch', data: {
    rootCallId: 'outer', parentCallId: 'outer', subCallId, name: 'enter_worktree', isError: false,
    content: [{ type: 'text', text: JSON.stringify(result.value) }],
  } })
  await f.runtime.postExecute(caller(child.id), worktreeExec(child, 'outer:ptc:1', { rootCallId: 'outer', name: 'enter_worktree' }), native, '5:1')
  child.session.ownEvents = () => [descriptor, dispatch('outer:ptc:1', success({ created: true, path: '/trees/contradiction' })),
    dispatch('outer:ptc:2', success({ created: true, path: '/trees/B', branch: 'worktree-B' }))]
  await f.reopen()
  await until(async () => (await f.read()).worktreeObservations.length === 2)
  const view = await f.read()
  assert.deepEqual(view.worktreeObservations.map(({ value }) => value.path).sort(), ['/trees/A', '/trees/B'])
  assert.equal(view.health.find(h => h.scope === 'worktree-observations')?.status, 'unknown')
})

for (const [scenario, description] of [
  ['restart', 'restart replay cannot supersede an already-recorded later same-path generation'],
  ['captured', 'a captured replay suffix cannot supersede a fresh live same-path generation'],
  ['pending', 'replay cannot claim an older creation while a fresh live same-path creation awaits admission'],
]) test(description, { timeout: 3500 }, async t => {
  const f = await fixture(t, { initialPolicy: policy() })
  const child = actualAgent('replay-order-child', { parent: 'root', managed: true })
  await f.created(child)
  const later = 'b'.repeat(40)
  const [descriptor] = child.session.ownEvents()
  const value = (baseCommit, path = '/trees/A') => success({ created: true, path, baseCommit })
  const ptc = (subCallId, result) => ({ type: 'tool/ptc-dispatch', data: {
    rootCallId: 'outer', parentCallId: 'outer', subCallId, name: 'enter_worktree', isError: false,
    content: [{ type: 'text', text: JSON.stringify(result.value) }],
  } })
  const requestedPaths = []
  f.setRunner(() => ({ ...gitRunner({ head: later }), async authorize(request) { requestedPaths.push(...request.paths) } }))
  let nativeRevision
  const appendLater = async () => {
    const exec = worktreeExec(child, 'outer:ptc:2', { rootCallId: 'outer', name: 'enter_worktree' })
    await f.runtime.postExecute(caller(child.id), exec, value(later), '5:2')
    await until(async () => (await f.read()).worktreeObservations.some(r => r.value.path === '/trees/A' && r.value.check.state === 'verified'))
    nativeRevision = (await f.read()).worktreeObservations.find(r => r.value.path === '/trees/A').revision
  }
  // Leave the first successful tool result solely in native history (e.g. interrupted
  // observation), and use an independent missing call as the replay completion marker.
  const log = [descriptor, ptc('outer:ptc:1', value(oid)),
    ...(scenario === 'restart' ? [ptc('outer:ptc:2', value(later))] : []), ptc('outer:ptc:3', value(oid, '/trees/marker'))]
  if (scenario === 'restart') await appendLater()
  child.session.ownEvents = () => log
  const entered = deferred(), release = deferred(), facts = f.ports.sessionFacts.bind(f.ports)
  if (scenario === 'captured') f.ports.sessionFacts = async (id, control) => {
    const captured = await facts(id, control)
    if (id === child.id) { entered.resolve(); await release.promise }
    return captured
  }
  const liveObservation = new AsyncLocalStorage()
  if (scenario === 'pending') {
    const authorize = f.ports.authorizeCaller.bind(f.ports)
    f.ports.authorizeCaller = async (...args) => {
      if (liveObservation.getStore()) { entered.resolve(); await release.promise }
      return authorize(...args)
    }
  }
  await f.reopen()
  let pending
  try {
    if (scenario === 'pending') { pending = liveObservation.run(true, appendLater); await entered.promise }
    await f.read()
    if (scenario === 'captured') { await entered.promise; await appendLater(); release.resolve() }
    await until(async () => (await f.read()).worktreeObservations.some(r => r.value.path === '/trees/marker'))
    if (scenario === 'pending') assert.equal((await f.read()).worktreeObservations.some(r => r.value.path === '/trees/A'), false)
  } finally { release.resolve(); await pending }
  const view = await f.read()
  const row = view.worktreeObservations.find(r => r.value.path === '/trees/A')
  assert.deepEqual([row.value.callId, row.value.check.facts?.headOid], ['outer:ptc:2', later])
  assert.equal(row.revision, nativeRevision, 'replay neither appends to nor rewrites the verified generation')
  assert.equal(requestedPaths.filter(path => path === '/trees/A').length, 1, 'only the native generation may probe the reused path')
  assert.equal(view.health.find(h => h.scope === 'worktree-observations')?.status, 'unknown', 'the missing creation remains an explicit coverage gap')
})

test('ordered missing same-path creations backfill, but only the last captured creation gets a Git probe', async t => {
  const f = await fixture(t, { initialPolicy: policy() })
  const child = actualAgent('ascending-replay', { parent: 'root', managed: true })
  const replacement = 'b'.repeat(40)
  const [descriptor] = child.session.ownEvents()
  child.session.ownEvents = () => [descriptor, ...[oid, replacement].flatMap((baseCommit, step) => [
    { type: 'tool/call', data: { turn: 5, step, callId: 'generation-' + step, name: 'enter_worktree' } },
    { type: 'tool/result', data: { message: { toolCallId: 'generation-' + step, content: [{
      type: 'text', text: JSON.stringify(success({ baseCommit, created: true }).value),
    }] } } },
  ])]
  f.setRunner(() => gitRunner({ head: replacement }))
  await f.created(child)
  await until(async () => (await f.read()).worktreeObservations.some(r => r.value.callId === 'generation-1' && r.value.check.state === 'verified'))
  assert.equal(f.gitCalls.length, 1, 'the late Git snapshot is not applied to the older historical call')
  const unit = [...f.units].find(([name]) => name.startsWith('worktree_observations_'))[1]
  assert.deepEqual((await unit.read()).rows[0].history.map(v => [v.value.callId, v.value.check.state]), [
    ['generation-0', 'unverified'], ['generation-1', 'unverified'], ['generation-1', 'verified'],
  ])
})

test('a PTC sub-dispatch keeps its own call identity inside the outer call', async t => {
  const f = await fixture(t, { initialPolicy: policy() })
  const child = actualAgent('ptc-child', { parent: 'root', managed: true })
  await f.created(child)
  const ptc = worktreeExec(f.agents.get(child.id), 'outer-call:ptc:1', { rootCallId: 'outer-call', parent: { token: Symbol(), environment: undefined } })
  await f.runtime.postExecute(caller(child.id), ptc, success({ path: '/trees/P', branch: 'worktree-P' }), '5:1')
  const rows = (await f.read()).worktreeObservations
  assert.equal(rows.length, 1)
  assert.equal(rows[0].value.callId, 'outer-call:ptc:1')
  assert.equal(rows[0].value.rootCallId, 'outer-call')
  assert.equal(rows[0].value.path, '/trees/P')
})

test('durable session events backfill a missing row once and mark it as lower-evidence replay', async t => {
  const f = await fixture(t, { initialPolicy: policy() })
  const child = actualAgent('replay-child', { parent: 'root', managed: true })
  const descriptor = { type: 'subagent/descriptor', data: { version: 3, mode: 'continuable', provider: 'spawn', label: 'fixture' } }
  const payload = (path, branch) => JSON.stringify({ path, branch, baseCommit: oid, repositoryRoot: '/repo' })
  child.session.ownEvents = () => [descriptor,
    { type: 'tool/call', data: { turn: 7, step: 1, callId: 'logged-1', name: 'create_worktree', arguments: '{"name":"worktree-R"}' } },
    { type: 'tool/result', data: { turn: 7, step: 1, message: { toolCallId: 'logged-1', content: [{ type: 'text', text: payload('/trees/R', 'worktree-R') }] } } },
    { type: 'tool/call', data: { turn: 7, step: 2, callId: 'logged-failed', name: 'create_worktree', arguments: '{}' } },
    { type: 'tool/result', data: { turn: 7, step: 2, message: { toolCallId: 'logged-failed', content: [{ type: 'text', text: 'boom' }] }, error: { name: 'Error', code: 'failed' } } },
    { type: 'tool/ptc-dispatch', data: { rootCallId: 'run-1', parentCallId: 'run-1', subCallId: 'run-1:ptc:2', name: 'create_worktree', isError: false, content: [{ type: 'text', text: payload('/trees/Q', 'worktree-Q') }] } },
  ]
  await f.created(child)
  // Replay is background enrichment now: the first snapshot returns without scanning every live
  // descendant's session facts; wait for the replay to land and invalidate the projection.
  let view
  await until(async () => { view = await f.read(); return view.worktreeObservations.length === 2 })
  const rows = view.worktreeObservations
  assert.deepEqual(rows.map(row => row.value.path).sort(), ['/trees/Q', '/trees/R'])
  assert(rows.every(row => row.source === 'replay'), 'replay evidence is stated as such')
  const logged = rows.find(row => row.value.path === '/trees/R')
  assert.equal(logged.value.callId, 'logged-1')
  assert.equal(logged.value.turn, 7)
  assert.equal(rows.find(row => row.value.path === '/trees/Q').value.callId, 'run-1:ptc:2')
  assert.equal((await f.read()).worktreeObservations.length, 2, 'replay is idempotent')
})

test('an established owner catches up a late live creator once without scanning again on warm demand', async t => {
  const f = await fixture(t, { initialPolicy: policy() })
  const factsReads = [], facts = f.ports.sessionFacts
  f.ports.sessionFacts = async (id, ...args) => { factsReads.push(id); return facts(id, ...args) }
  f.setRunner(() => gitRunner())
  const withHistory = (id, root) => {
    const agent = actualAgent(id, { parent: root, managed: true })
    const [descriptor] = agent.session.ownEvents()
    agent.session.ownEvents = () => [descriptor,
      { type: 'tool/call', data: { turn: 3, step: 1, callId: id, name: 'create_worktree', arguments: '{}' } },
      { type: 'tool/result', data: { message: { toolCallId: id, content: [{ type: 'text', text: JSON.stringify(success().value) }] } } },
    ]
    return agent
  }
  f.cold.set('cold-log', withHistory('cold-log', 'root'))
  await f.created(withHistory('other-live', 'other'))
  assert.deepEqual((await f.read()).worktreeObservations, [])
  await new Promise(resolve => setImmediate(resolve))
  const initialReads = factsReads.slice()
  const child = withHistory('late-live', 'root')
  await f.created(child)
  let view
  for (let i = 0; i < 5; i++) {
    await new Promise(resolve => setImmediate(resolve))
    view = await f.read()
  }
  assert.deepEqual(view.worktreeObservations.map(row => [row.value.creatorSessionId, row.value.callId, row.source]), [['late-live', 'late-live', 'replay']])
  assert.deepEqual(factsReads.slice(initialReads.length), ['late-live'], 'only this creator log was read once')
  assert.equal(factsReads.includes('cold-log'), false, 'the replay never looks for cold children')
  assert.equal(factsReads.includes('other-live'), false, 'the replay never opens another owner log')
  await f.created(child)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal((await f.read()).worktreeObservations.length, 1)
  assert.deepEqual(factsReads.slice(initialReads.length), ['late-live'])
  assert.deepEqual(f.notificationCalls, [])
})

test('a live creator read failure retries only that log on demand after backoff', async t => {
  let now = 0, reads = 0
  t.mock.method(performance, 'now', () => now)
  const f = await fixture(t, { initialPolicy: policy() })
  f.setRunner(() => gitRunner())
  const child = actualAgent('retry-creator', { parent: 'root', managed: true })
  const [descriptor] = child.session.ownEvents()
  child.session.ownEvents = () => [descriptor,
    { type: 'tool/call', data: { turn: 3, step: 1, callId: 'recover-on-demand', name: 'create_worktree' } },
    { type: 'tool/result', data: { message: { toolCallId: 'recover-on-demand', content: [{ type: 'text', text: JSON.stringify(success().value) }] } } },
  ]
  const read = f.ports.sessionFacts
  f.ports.sessionFacts = async (id, ...args) => {
    if (id === child.id && ++reads === 1) throw new Error('temporary creator read failure')
    return read(id, ...args)
  }
  await f.created(child)
  await until(async () => (await f.read()).health.some(row => row.reason?.includes('temporary creator read failure')))
  assert.equal(reads, 1)
  await f.read()
  assert.equal(reads, 1, 'unexpired demand is not a retry')
  now = 31_000
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(reads, 1, 'backoff expiration alone does not open any log')
  await until(async () => (await f.read()).worktreeObservations.some(row => row.value.callId === 'recover-on-demand' && row.value.check.state === 'verified'))
  assert.deepEqual((await f.read()).health.filter(row => row.scope === 'worktree-observations'), [], 'a successful replay clears its transient read failure')
  await f.read(); await f.read()
  assert.equal(reads, 2)
  assert.deepEqual(f.notificationCalls, [])
})

test('a healthy replay preserves another creator read gap and an independent write failure', async t => {
  let now = 0, recoverB = false
  t.mock.method(performance, 'now', () => now)
  const f = await fixture(t, { initialPolicy: policy() })
  f.setRunner(() => gitRunner())
  const a = actualAgent('transient-a', { parent: 'root', managed: true })
  const b = actualAgent('transient-b', { parent: 'root', managed: true })
  const writer = actualAgent('independent-writer', { parent: 'root', managed: true })
  const [descriptor] = b.session.ownEvents()
  b.session.ownEvents = () => [descriptor,
    { type: 'tool/call', data: { turn: 3, step: 1, callId: 'b-observation', name: 'create_worktree' } },
    { type: 'tool/result', data: { message: { toolCallId: 'b-observation', content: [{ type: 'text', text: JSON.stringify(success().value) }] } } },
  ]
  const read = f.ports.sessionFacts, logReads = []
  f.ports.sessionFacts = async (id, ...args) => {
    logReads.push(id)
    if (id === a.id && now === 0) throw new Error('creator A log unavailable')
    if (id === b.id && !recoverB) throw new Error('creator B log unavailable')
    return read(id, ...args)
  }
  for (const agent of [a, b, writer]) await f.created(agent)
  const health = async () => (await f.read()).health.find(row => row.scope === 'worktree-observations')?.reason
  await f.read()
  await until(async () => logReads.includes(b.id) && (await health()) === 'Error: creator A log unavailable')
  now = 31_000
  await until(async () => (await health()) === 'Error: creator B log unavailable')
  assert.equal((await f.read()).worktreeObservations.length, 0, 'replaying a healthy empty log still updates coverage')
  const store = [...f.units].find(([name]) => name.startsWith('worktree_observations_'))[1]
  const cas = store.compareAndSwap.bind(store)
  store.compareAndSwap = async (...args) => {
    if (args[1].rows.some(row => row.value.callId === 'unconfirmed-write')) throw new Error('independent observation write failed')
    return cas(...args)
  }
  await f.runtime.postExecute(caller(writer.id), worktreeExec(writer, 'unconfirmed-write'), success(), '3:1')
  assert.equal(await health(), 'Error: independent observation write failed')
  recoverB = true
  now = 62_000
  await until(async () => (await f.read()).worktreeObservations.some(row => row.value.callId === 'b-observation' && row.value.check.state === 'verified'))
  assert.equal(await health(), 'Error: independent observation write failed')
  assert.deepEqual((await f.read()).worktreeObservations.map(row => row.value.callId), ['b-observation'])
})

test('a newer live creator Session supersedes an in-flight replay of its previous log', async t => {
  const f = await fixture(t, { initialPolicy: policy() })
  const started = deferred(), release = deferred()
  t.after(() => release.resolve())
  const child = actualAgent('changing-creator', { parent: 'root', managed: true })
  const suffix = (descriptor, callId) => [descriptor,
    { type: 'tool/call', data: { turn: 3, step: 1, callId, name: 'create_worktree' } },
    { type: 'tool/result', data: { message: { toolCallId: callId, content: [{ type: 'text', text: JSON.stringify(success().value) }] } } },
  ]
  const [descriptor] = child.session.ownEvents()
  child.session.ownEvents = () => suffix(descriptor, 'superseded-creation')
  const read = f.ports.sessionFacts
  let reads = 0
  f.ports.sessionFacts = async (id, ...args) => {
    const facts = await read(id, ...args)
    if (id === child.id && ++reads === 1) { started.resolve(); await release.promise }
    return facts
  }
  await f.created(child)
  await f.read()
  await started.promise
  const replacement = actualAgent(child.id, { parent: 'root', managed: true })
  replacement.session.ownEvents = () => suffix(descriptor, 'current-creation')
  await f.created(replacement)
  await until(async () => (await f.read()).worktreeObservations.some(row => row.value.callId === 'current-creation'))
  release.resolve()
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual((await f.read()).worktreeObservations.map(row => row.value.callId), ['current-creation'])
  assert.equal(reads, 2)
  assert.deepEqual(f.notificationCalls, [])
})

test('native enter_worktree replay uses the recorded tool and creation discriminator for direct and PTC calls', async t => {
  const f = await fixture(t, { initialPolicy: policy() })
  const child = actualAgent('enter-replay-child', { parent: 'root', managed: true })
  const [descriptor] = child.session.ownEvents()
  const content = value => [{ type: 'text', text: JSON.stringify(value) }]
  const direct = (callId, value, { name = 'enter_worktree', error, isError } = {}) => [
    { type: 'tool/call', data: { turn: 8, step: 3, callId, name, arguments: '{}' } },
    { type: 'tool/result', data: { message: { toolCallId: callId, content: content(value), ...(isError ? { isError } : {}) }, ...(error ? { error } : {}) } },
  ]
  const ptc = (subCallId, value, isError = false) => ({ type: 'tool/ptc-dispatch', data: {
    name: 'enter_worktree', rootCallId: 'run-8', parentCallId: 'run-8:ptc:1', subCallId, content: content(value), isError,
  } })
  child.session.ownEvents = () => [descriptor,
    ...direct('replayed-entry', success({ created: false }).value),
    ...direct('replayed-missing-marker', success().value),
    ...direct('replayed-exit', success().value, { name: 'exit_worktree' }),
    ...direct('replayed-error', success({ created: true }).value, { error: { name: 'Error', code: 'failed' } }),
    ...direct('replayed-error-flag', success({ created: true }).value, { isError: true }),
    { type: 'plugin:worktree/created', data: success({ path: '/trees/forge' }).value },
    ptc('run-8:ptc:2', success({ created: 'true' }).value),
    ptc('run-8:ptc:3', success({ created: true }).value, true),
    ...direct('replayed-create', success({ created: true }).value),
    ptc('run-8:ptc:4', success({ created: true, path: '/trees/P' }).value),
  ]
  await f.created(child)
  let rows
  await until(async () => { rows = (await f.read()).worktreeObservations; return rows.length >= 2 })
  assert.deepEqual(rows.map(row => row.value.callId).sort(), ['replayed-create', 'run-8:ptc:4'])
  assert(rows.every(row => row.source === 'replay'))
  const directRow = rows.find(row => row.value.callId === 'replayed-create')
  assert.deepEqual({ rootCallId: directRow.value.rootCallId, turn: directRow.value.turn, step: directRow.value.step },
    { rootCallId: 'replayed-create', turn: 8, step: 3 })
  assert.equal(rows.find(row => row.value.callId === 'run-8:ptc:4').value.rootCallId, 'run-8')
})

test('the first snapshot returns without waiting for the background replay scan', async t => {
  const f = await fixture(t, { initialPolicy: policy() })
  const child = actualAgent('slow-replay-child', { parent: 'root', managed: true })
  const descriptor = { type: 'subagent/descriptor', data: { version: 3, mode: 'continuable', provider: 'spawn', label: 'fixture' } }
  const payload = JSON.stringify({ path: '/trees/S', branch: 'worktree-S', baseCommit: oid, repositoryRoot: '/repo' })
  child.session.ownEvents = () => [descriptor,
    { type: 'tool/call', data: { turn: 3, step: 1, callId: 'slow-1', name: 'create_worktree', arguments: '{}' } },
    { type: 'tool/result', data: { turn: 3, step: 1, message: { toolCallId: 'slow-1', content: [{ type: 'text', text: payload }] } } },
  ]
  let release
  const gate = new Promise(resolve => { release = resolve })
  const original = f.ports.sessionFacts
  f.ports.sessionFacts = async id => { await gate; return original(id) }
  await f.created(child)
  const started = Date.now()
  const first = await f.read()
  assert.ok(Date.now() - started < 500, 'the read must not wait for the replay scan')
  assert.deepEqual(first.worktreeObservations, [])
  release()
  await until(async () => (await f.read()).worktreeObservations.length === 1)
})

test('background replay verification invalidates a cached unverified observation when it commits', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 })
  t.mock.method(performance, 'now', () => 0)
  const f = await fixture(t, { initialPolicy: policy() })
  const child = actualAgent('verify-replay-child', { parent: 'root', managed: true })
  const descriptor = child.session.ownEvents()[0]
  const payload = JSON.stringify(success().value)
  child.session.ownEvents = () => [descriptor,
    { type: 'tool/call', data: { turn: 3, step: 1, callId: 'verify-replay', name: 'create_worktree', arguments: '{}' } },
    { type: 'tool/result', data: { message: { toolCallId: 'verify-replay', content: [{ type: 'text', text: payload }] } } },
  ]
  const verify = deferred(), committed = deferred()
  t.after(() => verify.resolve())
  const runner = gitRunner()
  runner.authorize = async () => { await verify.promise }
  f.setRunner(() => runner)
  await f.created(child)
  await f.read()
  await new Promise(resolve => setImmediate(resolve))
  const unverified = await f.read()
  assert.equal(checkState(unverified), 'unverified')
  await new Promise(resolve => setImmediate(resolve))
  assert.strictEqual(await f.read(), unverified, 'the pending verification alone is not a mutation')
  // Synchronize at the supplied storage port, but observe the result through readSession.
  const store = [...f.units].find(([name]) => name.startsWith('worktree_observations_'))[1]
  const cas = store.compareAndSwap.bind(store)
  store.compareAndSwap = async (...args) => {
    const result = await cas(...args)
    if (result) committed.resolve()
    return result
  }
  verify.resolve()
  await committed.promise
  await new Promise(resolve => setImmediate(resolve))
  const verified = await f.read()
  assert.equal(checkState(verified), 'verified', 'the committed check must appear without waiting for the freshness window')
  assert.equal(verified.worktreeObservations[0].source, 'replay')
  await new Promise(resolve => setImmediate(resolve))
  assert.strictEqual(await f.read(), verified, 'settled replay must stop invalidating the projection')
})

test('a rejected replay verification write invalidates the owner health without claiming a checked fact', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 })
  t.mock.method(performance, 'now', () => 0)
  const f = await fixture(t, { initialPolicy: policy() })
  const child = actualAgent('write-failed-replay-child', { parent: 'root', managed: true })
  const descriptor = child.session.ownEvents()[0]
  child.session.ownEvents = () => [descriptor,
    { type: 'tool/call', data: { turn: 3, step: 1, callId: 'write-failed-replay', name: 'create_worktree', arguments: '{}' } },
    { type: 'tool/result', data: { message: { toolCallId: 'write-failed-replay', content: [{ type: 'text', text: JSON.stringify(success().value) }] } } },
  ]
  const verify = deferred(), attempted = deferred()
  t.after(() => verify.resolve())
  const runner = gitRunner()
  runner.authorize = async () => { await verify.promise }
  f.setRunner(() => runner)
  await f.created(child)
  await f.read()
  await new Promise(resolve => setImmediate(resolve))
  const before = await f.read()
  assert.equal(checkState(before), 'unverified')
  assert.equal(before.health.some(row => row.scope === 'worktree-observations'), false)
  const store = [...f.units].find(([name]) => name.startsWith('worktree_observations_'))[1]
  store.compareAndSwap = async () => { attempted.resolve(); throw new Error('fixture verification write rejected') }
  verify.resolve()
  await attempted.promise
  await new Promise(resolve => setImmediate(resolve))
  const after = await f.read()
  assert.equal(checkState(after), 'unverified', 'no checked fact was committed')
  assert.deepEqual(after.health.filter(row => row.scope === 'worktree-observations'), [
    { scope: 'worktree-observations', status: 'unknown', reason: 'Error: fixture verification write rejected' },
  ])
  await new Promise(resolve => setImmediate(resolve))
  assert.strictEqual(await f.read(), after, 'an unchanged write failure must not keep invalidating')
  await f.read('other')
  await new Promise(resolve => setImmediate(resolve))
  const other = await f.read('other')
  assert.equal(other.health.some(row => row.scope === 'worktree-observations'), false)
})

test('a failed background replay invalidates the owner projection with an honest health diagnostic', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 })
  t.mock.method(performance, 'now', () => 0)
  const f = await fixture(t, { initialPolicy: policy() })
  const child = actualAgent('failed-replay-child', { parent: 'root', managed: true })
  await f.created(child)
  const facts = f.ports.sessionFacts, replay = deferred()
  t.after(() => replay.resolve())
  f.ports.sessionFacts = async id => {
    if (id === child.id) { await replay.promise; throw new Error('fixture replay read rejected') }
    return facts(id)
  }
  await f.read()
  await new Promise(resolve => setImmediate(resolve))
  const before = await f.read()
  assert.equal(before.health.some(row => row.scope === 'worktree-observations'), false)
  replay.resolve()
  await new Promise(resolve => setImmediate(resolve))
  const after = await f.read()
  assert.deepEqual(after.health.filter(row => row.scope === 'worktree-observations'), [
    { scope: 'worktree-observations', status: 'unknown', reason: 'Error: fixture replay read rejected' },
  ])
  assert.deepEqual(after.worktreeObservations, [])
  await new Promise(resolve => setImmediate(resolve))
  assert.strictEqual(await f.read(), after, 'the unchanged failure must not repeatedly dirty reads')
  await f.read('other')
  await new Promise(resolve => setImmediate(resolve))
  const other = await f.read('other')
  assert.equal(other.health.some(row => row.scope === 'worktree-observations'), false, 'replay health belongs to its owner instance')
})

test('a terminal item names the trees its child created, and creation itself never wakes the owner', async t => {
  const f = await fixture(t, { initialPolicy: policy() })
  const child = actualAgent('stop-child', { parent: 'root', managed: true })
  await f.created(child)
  await f.runtime.postExecute(caller(child.id), worktreeExec(f.agents.get(child.id), 'wb-stop'), success(), '6:1')
  await f.read()
  assert.deepEqual(f.notificationCalls, [], 'observing a creation is not a wake')
  f.stop({ itemId: 'stop-1', sessionId: child.id, turn: 6, outcome: 'completed', cancelCause: null, diagnostic: null, evidence: null, observed: 'ended with completed' })
  const view = await f.read()
  assert.equal(view.nativeStops.length, 1)
  assert.deepEqual(view.nativeStops[0].createdWorktrees, [{ path: '/trees/A', branch: 'worktree-A', businessState: 'open' }])
  await f.runtime.observe({ kind: 'native-stop', ownerSessionId: 'root', item: { ...f.stops[0], ownerSessionId: undefined } })
  await f.runtime.observe({ kind: 'native-stop', ownerSessionId: 'root', item: { ...f.stops[0], ownerSessionId: undefined } })
  await until(async () => f.notificationCalls.length === 1)
  assert.equal(f.notificationCalls.length, 1, 'one terminal item is one durable owner notice')
})

test('the management extension gate suppresses observation writes entirely', async t => {
  const f = await fixture(t)
  const child = actualAgent('off-child', { parent: 'root', managed: true })
  await f.created(child)
  await f.runtime.postExecute(caller(child.id), worktreeExec(f.agents.get(child.id)), success(), '2:1')
  assert.deepEqual((await f.read()).worktreeObservations, [])
})

test('an author-declared cleaned row leaves the current view through the worktree action', async t => {
  const f = await fixture(t, { initialPolicy: policy() })
  const child = actualAgent('clean-child', { parent: 'root', managed: true })
  await f.created(child)
  await f.runtime.postExecute(caller(child.id), worktreeExec(f.agents.get(child.id)), success(), '3:1')
  const before = await f.read()
  const row = before.worktreeObservations[0]
  const updated = await f.runtime.worktreeAction(caller('root'), 'root', {
    action: 'update-observation',
    command: { operationId: 'clean-1', observationId: row.observationId, expectedRevision: row.revision, state: 'cleaned', notes: 'removed by hand' },
  }, signal())
  assert.equal(updated.value.business.state, 'cleaned')
  assert.deepEqual((await f.read()).worktreeObservations, [])
  const units = [...f.units.entries()].find(([name]) => name.startsWith('worktree_observations_'))
  assert.equal((await units[1].read()).rows.length, 1, 'the durable record is retained after the authored mark')
})
