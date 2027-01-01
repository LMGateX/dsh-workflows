import assert from 'node:assert/strict'
import { AsyncLocalStorage } from 'node:async_hooks'
import { test } from 'node:test'
import { actualAgent, caller, core, deferred, mountedFixture, operator, policy, signal, teamFixture } from './fixtures/runtime-host.mjs'

// Use the public mount and the native event boundary, never a receipt store or a runtime row.
const options = { runReceipts: true, configureBeforeMount(env) { teamFixture(env, { native: true }) } }
const enabled = () => policy(undefined, { tools: { record: true } })
async function setup(t, overrides = {}) {
  const f = await mountedFixture(t, { ...options, ...overrides })
  await f.saveEnabledFixturePolicy(enabled())
  return f
}

const edge = (runId, fields) => ({ id: 'child', parentSessionId: 'root', runId, local: true, provider: 'spawn', ...fields })
const start = (f, run) => f.ctx.emit('subagent/start', run)
const end = (f, run, stopReason = 'completed') => f.ctx.emit('subagent/end', { ...run, stopReason })
const read = async (f, query = {}, owner = 'root', who = operator) =>
  f.mounted.readRunReceipts(who, owner, { sessionId: 'child', wait: true, ...query }, signal())
const register = async (f, agent) => {
  f.agents.set(agent.id, agent)
  await f.ctx.serial('agent/created', { agent, source: 'startup', signal: signal() })
}
const denied = error => error instanceof core.ControlsError &&
  ['access-denied', 'feature-disabled', 'unknown-session', 'association-conflict'].includes(error.code)

function only(page, runId) {
  assert.equal(page.coverage, 'observed-only')
  assert.equal(page.more, false)
  assert.deepEqual(page.rows.map(row => row.runId), [runId])
  return page.rows[0]
}
function gap(page) {
  assert.equal(page.status, 'gap')
  assert.ok(page.gaps.length > 0 && page.gaps.every(reason => typeof reason === 'string' && reason.length > 0))
}

test('run receipts are opt-in and add neither a Remote nor a model tool', async t => {
  const baseline = await mountedFixture(t, { configureBeforeMount: options.configureBeforeMount })
  await baseline.saveEnabledFixturePolicy(enabled())
  assert.equal('readRunReceipts' in baseline.mounted, false)
  const f = await setup(t)
  assert.equal(typeof f.mounted.readRunReceipts, 'function')
  assert.equal(f.mounted.service.readRunReceipts, undefined)
  assert.equal(core.REMOTE_METHODS.includes('readRunReceipts'), false)
  const tools = (host, agent) => host.ctx.tools.getAll(agent).map(tool => tool.name).sort()
  assert.ok(tools(baseline, baseline.root).includes('workflows_recommendation'))
  for (const scope of ['root', 'child']) assert.deepEqual(tools(f, f[scope]), tools(baseline, baseline[scope]))
})

test('a registered child still requires full collaboration and unrestricted record access', async t => {
  const f = await setup(t)
  const before = await read(f)
  let revision = before.scope.policyRevision
  for (const intent of [
    { ...enabled(), extensionEnabled: false },
    { ...enabled(), workspaceOverrides: { W: { workspace: { enabled: false } } } },
    { ...enabled(), workspaceOverrides: { W: { tools: { record: false } } } },
    policy(undefined, { tools: { record: 'decisions' } }),
  ]) {
    const saved = await f.saveEnabledFixturePolicy(intent, revision)
    revision = saved.revision
    await assert.rejects(read(f), denied)
  }
})

test('only the authenticated operator can read through the current live ordinary owner', async t => {
  let team
  const f = await setup(t, { configureBeforeMount(env) { team = teamFixture(env, { enabled: false }) } })
  start(f, edge('local'))
  only(await read(f), 'local')
  for (const who of [caller('root'), caller('child'), { ...operator, principalId: 'user:other' }, { ...operator, sessionId: 'root' }]) {
    await assert.rejects(read(f, {}, 'root', who), denied)
  }
  await assert.rejects(read(f, {}, 'child'), denied)
  await assert.rejects(read(f, { sessionId: 'root' }), denied)
  team.setMode(true)
  await assert.rejects(read(f), denied)
  team.setMode(false)
  f.sessionLogs.set('root', []) // Even a readable cold owner is not a live owner.
  f.agents.delete('root')
  await assert.rejects(read(f), denied)
})

test('a read cannot enroll a descendant; direct parent, root and cursor remain distinct', async t => {
  const f = await setup(t)
  const leaf = actualAgent('leaf', { parent: 'child', managed: true })
  f.agents.set(leaf.id, leaf)
  const before = await f.mounted.ports.controlsStorage.read()
  await assert.rejects(read(f, { sessionId: 'leaf' }), denied)
  assert.deepEqual(await f.mounted.ports.controlsStorage.read(), before)
  await register(f, leaf)
  await register(f, actualAgent('other'))
  await register(f, actualAgent('peer', { parent: 'other', managed: true }))
  start(f, edge('direct'))
  start(f, edge('nested', { id: 'leaf', parentSessionId: 'child' }))
  start(f, edge('foreign', { id: 'peer', parentSessionId: 'other' }))
  const direct = await read(f)
  const nested = await read(f, { sessionId: 'leaf' })
  only(direct, 'direct')
  only(nested, 'nested')
  only(await read(f, { sessionId: 'peer' }, 'other'), 'foreign')
  assert.equal(nested.scope.ownerSessionId, 'root')
  assert.equal(nested.scope.parentSessionId, 'child')
  assert.equal(nested.scope.sessionId, 'leaf')
  await assert.rejects(read(f, { sessionId: 'leaf' }, 'child'), denied)
  await assert.rejects(read(f, { sessionId: 'peer' }), denied)
  await assert.rejects(read(f, {}, 'other'), denied)
  assert.ok(direct.cursor && nested.cursor)
  await assert.rejects(read(f, { sessionId: 'leaf', after: direct.cursor }), { code: 'revision-conflict' })
  await assert.rejects(read(f, { sessionId: 'peer', after: nested.cursor }, 'other'), { code: 'revision-conflict' })
  f.agents.set('child', actualAgent('child', { parent: 'other', managed: true }))
  await assert.rejects(read(f), denied)
  await assert.rejects(read(f, {}, 'other'), denied)
})

test('non-local and contradictory creator events cannot supply local run facts', async t => {
  const f = await setup(t)
  for (const invalid of [edge('external', { local: false }), edge('wrong-parent', { parentSessionId: 'other' })]) {
    start(f, invalid)
    end(f, invalid)
  }
  const run = edge('verified')
  start(f, run)
  end(f, { ...run, parentSessionId: 'other' })
  const row = only(await read(f), run.runId)
  assert.equal(row.end, null)
  assert.equal(row.outcome, null)
})

test('a cutoff follows observations, including a later end for an already seen run, not messages or paths', async t => {
  const f = await setup(t)
  const first = edge('first'), second = edge('second')
  start(f, first)
  const begun = await read(f)
  const open = only(begun, first.runId)
  assert.equal(begun.status, 'observed')
  assert.deepEqual(begun.gaps, [])
  assert.equal(open.provider, first.provider)
  assert.ok(Number.isSafeInteger(open.start))
  assert.equal(open.end, null)
  assert.equal(open.outcome, null)
  assert.equal(open.conflict, false)
  assert.equal(typeof begun.cursor.scope, 'string')
  assert.equal(begun.cursor.sequence, open.start)
  end(f, { ...first, lastAssistantMessage: [{ type: 'text', text: 'PRIVATE_FIXTURE_REPORT' }] })
  const settled = await read(f, { after: begun.cursor })
  const closed = only(settled, first.runId)
  assert.equal(settled.status, 'observed')
  assert.equal(closed.start, open.start)
  assert.ok(Number.isSafeInteger(closed.end) && closed.end > closed.start)
  assert.equal(closed.outcome, 'completed')
  assert.equal(closed.conflict, false)
  assert.equal(settled.cursor.scope, begun.cursor.scope)
  assert.equal(settled.cursor.sequence, closed.end)
  assert.doesNotMatch(JSON.stringify(settled), /PRIVATE_FIXTURE_REPORT|lastAssistantMessage|fixture|headerCwd|workflowId|localTicketId|ticketIds/)
  start(f, second)
  end(f, second)
  const tail = await read(f, { after: settled.cursor })
  const again = only(tail, second.runId)
  assert.ok(again.start > closed.end && again.end > again.start)
  assert.equal(again.outcome, 'completed')
  assert.deepEqual((await read(f, { after: tail.cursor })).rows, [])
  assert.deepEqual(only(await read(f, { runId: first.runId }), first.runId), closed)
  assert.deepEqual((await read(f, { runId: 'absent' })).rows, [])
})

test('a late first end advances only its own run past the second start', async t => {
  const f = await setup(t)
  const a = edge('older'), b = edge('newer')
  start(f, a)
  start(f, b)
  const both = await read(f)
  assert.deepEqual(both.rows.map(row => row.runId).sort(), ['newer', 'older'])
  const current = only(await read(f, { runId: b.runId }), b.runId)
  end(f, a)
  const late = only(await read(f, { after: both.cursor }), a.runId)
  assert.ok(late.start < current.start && current.start < late.end)
  assert.equal(late.outcome, 'completed')
  assert.deepEqual(only(await read(f, { runId: b.runId }), b.runId), current)
  assert.equal(current.end, null)
  assert.equal(current.outcome, null)
  end(f, b, 'refusal')
  assert.equal(only(await read(f, { runId: b.runId }), b.runId).outcome, 'refusal')
  assert.deepEqual(only(await read(f, { runId: a.runId }), a.runId), late)
})

test('replayed edges are idempotent and contradictory ends never pick a winner', async t => {
  const f = await setup(t)
  const run = edge('duplicate')
  start(f, run)
  const begun = await read(f)
  start(f, run)
  assert.deepEqual(await read(f), begun)
  end(f, run)
  const settled = await read(f)
  const original = only(settled, run.runId)
  assert.equal(original.outcome, 'completed')
  end(f, run)
  assert.deepEqual(await read(f), settled)
  end(f, run, 'error')
  const changed = await read(f, { after: settled.cursor })
  gap(changed)
  const conflict = only(changed, run.runId)
  assert.equal(conflict.conflict, true)
  assert.equal(conflict.start, original.start)
  assert.equal(conflict.end, original.end)
  assert.equal(conflict.outcome, null)
})

test('a locally proved end without a start is partial evidence, not a complete activation', async t => {
  const f = await setup(t)
  end(f, edge('end-only'))
  const page = await read(f)
  gap(page)
  const row = only(page, 'end-only')
  assert.equal(row.start, null)
  assert.ok(Number.isSafeInteger(row.end))
  assert.equal(row.outcome, 'completed')
})

test('remount retains settled metadata but explicitly loses continuity', async t => {
  const f = await setup(t)
  const run = edge('durable')
  start(f, run)
  end(f, run)
  const before = only(await read(f), run.runId)
  assert.equal(before.outcome, 'completed')
  await f.mounted.dispose()
  const reopened = await mountedFixture(t, { ...options, seedUnits: f.snapshotUnits() })
  const restored = await read(reopened)
  gap(restored)
  assert.deepEqual(only(restored, run.runId), before)
})

test('any policy revision fences history and cursors, including a revoke and re-enable cycle', async t => {
  const f = await setup(t)
  start(f, edge('first-grant'))
  end(f, edge('first-grant'))
  const first = await read(f)
  only(first, 'first-grant')
  const displayOnly = { ...enabled(), workspaceOverrides: { W: { display: { header: false } } } }
  const revised = await f.saveEnabledFixturePolicy(displayOnly, first.scope.policyRevision)
  const empty = await read(f)
  assert.equal(empty.scope.policyRevision, revised.revision)
  assert.deepEqual(empty.rows, [])
  await assert.rejects(read(f, { after: first.cursor }), { code: 'revision-conflict' })
  start(f, edge('second-grant'))
  const second = await read(f)
  only(second, 'second-grant')
  const off = await f.saveEnabledFixturePolicy(policy(undefined, { tools: { record: false } }), revised.revision)
  start(f, edge('while-off'))
  end(f, edge('while-off'))
  await assert.rejects(read(f), denied)
  const fresh = await f.saveEnabledFixturePolicy(enabled(), off.revision)
  await assert.rejects(read(f, { after: second.cursor }), { code: 'revision-conflict' })
  assert.deepEqual((await read(f, { runId: 'first-grant' })).rows, [])
  start(f, edge('renewed'))
  end(f, edge('renewed'))
  const current = await read(f)
  assert.equal(current.scope.policyRevision, fresh.revision)
  assert.equal(only(current, 'renewed').outcome, 'completed')
  assert.notEqual(current.cursor.scope, second.cursor.scope)
  assert.ok(!current.gaps.includes('observation-unavailable'), 'an intentional off period is not another grant’s observation fault')
})

test('wait captures just this target at call time, before authorization can yield', { timeout: 5000 }, async t => {
  const blocked = deferred(), entered = deferred(), later = new AsyncLocalStorage()
  t.after(() => blocked.resolve([]))
  const f = await setup(t)
  await register(f, actualAgent('sibling', { parent: 'root', managed: true }))
  const run = edge('in-flight')
  start(f, run)
  start(f, edge('independent', { id: 'sibling' }))
  only(await read(f), run.runId)
  const env = f.ctx.workspaceRegistry.environments, check = env.unavailable.bind(env)
  // Hold authorization only in the future end's async context, never in the reads.
  env.unavailable = resources => {
    if (!later.getStore()) return check(resources)
    entered.resolve()
    return blocked.promise
  }
  const earlier = read(f)
  later.run(true, () => end(f, run))
  try {
    await entered.promise
    const [changed, immediate, sibling] = await Promise.all([
      earlier, read(f, { wait: false }), read(f, { sessionId: 'sibling' }),
    ])
    for (const pending of [changed, immediate]) {
      assert.equal(pending.status, 'pending')
      assert.deepEqual(pending.rows, [])
      assert.equal(pending.cursor, null)
    }
    only(sibling, 'independent')
  } finally { blocked.resolve([]) }
  assert.equal(only(await read(f), run.runId).outcome, 'completed')
})

test('observing and rereading preserves live S and the single native failure notice', { timeout: 5000 }, async t => {
  const f = await setup(t)
  const notices = [], wake = deferred(), unexpected = []
  f.root.steer = message => { notices.push(message.source.notificationId); wake.resolve() }
  for (const method of ['startActivation', 'sendMessage']) f.ctx.subagents[method] = () => { unexpected.push(method) }
  for (const agent of [f.root, f.child]) {
    for (const method of ['followup', 'inject']) agent[method] = () => { unexpected.push(method) }
  }
  const status = value => {
    f.child.status = value
    f.ctx.emit('agent/status', { agent: f.child, status: value })
  }
  const count = async () => (await f.mounted.ports.nativeSubagentActivity('root', signal())).running
  const initial = await f.runtime.readSession(operator, 'root', signal())
  assert.equal(initial.windows.S.used, 0)
  const normal = edge('normal')
  start(f, normal)
  status('running')
  await read(f)
  assert.equal(await count(), 1)
  status('idle')
  end(f, normal)
  await read(f)
  assert.equal(await count(), 0)
  assert.deepEqual(notices, [])
  const failed = edge('failed')
  start(f, failed)
  status('running')
  status('idle')
  end(f, failed, 'refusal')
  const receipt = await read(f, { runId: failed.runId })
  assert.equal(only(receipt, failed.runId).outcome, 'refusal')
  await wake.promise // The existing notification channel is independent of the receipt fence.
  assert.deepEqual(await read(f, { runId: failed.runId }), receipt)
  assert.equal(await count(), 0)
  assert.deepEqual(f.mounted.ports.nativeSubagentStops('root').map(item => item.outcome), ['refusal'])
  assert.deepEqual(notices, ['native-stop:child:failed:unknown'])
  assert.deepEqual(unexpected, [])
})

test('an event seen in Team mode or a replaced incarnation must never be reassigned at lookup', async t => {
  let team
  const f = await setup(t, { configureBeforeMount(env) { team = teamFixture(env, { enabled: false }) } })
  team.setMode(true)
  start(f, edge('restricted'))
  team.setMode(false)
  assert.deepEqual((await read(f, { runId: 'restricted' })).rows, [])
})

test('synchronous replacement cannot give a former run to another birth of the same child', async t => {
  const f = await setup(t)
  start(f, edge('retired'))
  const replacement = actualAgent('child', { managed: true, parent: 'root' })
  replacement.session.header.createdAt = 1
  f.agents.set('child', replacement)
  assert.deepEqual((await read(f, { runId: 'retired' })).rows, [])
})

test('a live native tree disagrees with the stored owner even when a header still matches', async t => {
  const f = await setup(t)
  const other = actualAgent('other')
  await register(f, other)
  start(f, edge('retained'))
  only(await read(f), 'retained')
  const rootOf = f.ctx.subagents.rootOf.bind(f.ctx.subagents)
  f.ctx.subagents.rootOf = agent => agent === f.child ? other : rootOf(agent)
  await assert.rejects(read(f), denied)
})

test('unverified authoring claims are denied without editing the reservation', async t => {
  const state = { revision: 1, sessions: [], pending: { since: 1, existing: [] } }
  const name = 'workflows_authoring_sessions'
  const f = await setup(t, { seedUnits: new Map([[name, new Map([['W', state]])]]) })
  const replacement = actualAgent('root')
  replacement.session.header.createdAt = 1
  f.agents.set('root', replacement)
  const before = f.snapshotUnits().get(name)
  await assert.rejects(read(f), denied)
  assert.deepEqual(f.snapshotUnits().get(name), before)
})

test('a disabled operator observation cannot read a cold child to determine membership', async t => {
  const f = await setup(t)
  const p = await read(f)
  await f.saveEnabledFixturePolicy(policy(undefined, { tools: { record: false } }), p.scope.policyRevision)
  f.agents.delete('child'); f.sessionLogs.set('child', []); f.sessionReads.length = 0
  await assert.rejects(read(f), denied)
  assert.ok(!f.sessionReads.includes('child'))
})

test('losing the controls table while opening the receipt store invalidates the response', async t => {
  const f = await setup(t)
  start(f, edge('visible'))
  only(await read(f), 'visible')
  const open = f.mounted.ports.openUnitStorage.bind(f.mounted.ports)
  f.mounted.ports.openUnitStorage = async (name, ...args) => {
    if (name.startsWith('run_receipts_')) await f.ctx.storageDomain.get('workflows_controls').close()
    return open(name, ...args)
  }
  await assert.rejects(read(f))
})

test('a reused intermediate ancestor cannot donate the complete former lineage', async t => {
  const f = await setup(t)
  const mid = actualAgent('middle', { parent: 'child', managed: true })
  const leaf = actualAgent('last', { parent: 'middle', managed: true })
  mid.session.header.createdAt = 2; leaf.session.header.createdAt = 3
  await register(f, mid); await register(f, leaf)
  start(f, edge('past', { id: 'last', parentSessionId: 'middle' }))
  const before = await read(f, { sessionId: 'last' })
  only(before, 'past')
  const changed = actualAgent('child', { parent: 'root', managed: true })
  changed.session.header.createdAt = 1
  f.agents.set('child', changed)
  assert.deepEqual((await read(f, { sessionId: 'last' })).rows, [])
  await assert.rejects(read(f, { sessionId: 'last', after: before.cursor }))
})

test('a rejected target does not cold-open an unrelated caller-supplied owner', async t => {
  const f = await setup(t)
  f.sessionLogs.set('elsewhere', [])
  f.sessionReads.length = 0
  await assert.rejects(read(f, {}, 'elsewhere'))
  assert.ok(!f.sessionReads.includes('elsewhere'))
})
