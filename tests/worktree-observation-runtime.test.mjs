import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fixture, actualAgent, policy, signal, caller } from './fixtures/runtime-host.mjs'

const oid = 'a'.repeat(40)
const success = (over = {}) => ({ isError: false, value: { path: '/trees/A', branch: 'worktree-A', baseCommit: oid, repositoryRoot: '/repo', ...over } })
async function until(check, timeout = 3000) {
  const started = Date.now()
  for (;;) {
    if (await check()) return
    if (Date.now() - started > timeout) throw new Error('condition was not reached')
    await new Promise(resolve => setTimeout(resolve, 5))
  }
}

test('native worktree results are not an instrument hook or a registry API', async t => {
  const { runtime } = await fixture(t, { initialPolicy: policy() })
  for (const method of ['postExecute', 'worktreeAction', 'resourceAction']) assert.equal(method in runtime, false, method)
})

test('native creation history is never scanned or probed on child creation, reads or restart', async t => {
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
  const events = [descriptor,
    ...direct('replayed-create', success({ created: true }).value),
    ptc('run-8:ptc:4', success({ created: true, path: '/trees/P' }).value),
    ...direct('legacy-create', success().value, { name: 'create_worktree' }),
  ]
  child.session.ownEvents = () => events
  let scans = 0
  const facts = f.ports.sessionFacts
  f.ports.sessionFacts = (...args) => { scans++; return facts(...args) }
  await f.created(child)
  for (let pass = 0; pass < 2; pass++) {
    if (pass) await f.reopen()
    const view = await f.read()
    assert.ok(view.nativeExecutions.some(row => row.sessionId === child.id))
    assert.equal(view.worktreeObservations, undefined)
    assert.equal(view.worktreeBindings, undefined)
    assert.equal('resources' in view, false)
    assert.equal(view.capabilities.some(row => row.key === 'multiRootGitWriteScopes'), false)
    const { collections } = await f.runtime.readModelCurrent(caller('root'), 'root', signal())
    for (const key of ['resource', 'worktree-observation', 'worktree-binding']) assert.equal(collections[key], undefined)
    assert.equal(collections['native-execution'].rows.some(row => row.recordId === child.id), true)
    assert.doesNotMatch(f.runtime.context(caller('root')), /workflows_worktree|workflows_resource/)
  }
  assert.equal(scans, 0)
  assert.deepEqual(f.gitCalls, [])
  assert.deepEqual([...f.units.keys()].filter(name => name.startsWith('worktree')), [])
})

test('native terminal outcomes still notify exactly once without creating a tree report', async t => {
  const f = await fixture(t, { initialPolicy: policy() })
  const child = actualAgent('stop-child', { parent: 'root', managed: true })
  await f.created(child)
  await f.read()
  assert.deepEqual(f.notificationCalls, [], 'observing a creation is not a wake')
  f.stop({ itemId: 'stop-1', sessionId: child.id, turn: 6, outcome: 'completed', cancelCause: null, diagnostic: null, evidence: null, observed: 'ended with completed' })
  const view = await f.read()
  assert.equal(view.nativeStops.length, 1)
  assert.equal('createdWorktrees' in view.nativeStops[0], false)
  await f.runtime.observe({ kind: 'native-stop', ownerSessionId: 'root', item: { ...f.stops[0], ownerSessionId: undefined } })
  await f.runtime.observe({ kind: 'native-stop', ownerSessionId: 'root', item: { ...f.stops[0], ownerSessionId: undefined } })
  await until(async () => f.notificationCalls.length === 1)
  assert.equal(f.notificationCalls.length, 1, 'one terminal item is one durable owner notice')
})
