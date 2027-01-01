import assert from 'node:assert/strict'
import { test } from 'node:test'
import { actualAgent, deferred, loadSDK, mountedFixture, operator, policy, sdk, signal, teamFixture } from './fixtures/runtime-host.mjs'
import { executeRegistryTool } from './fixtures/nested-tool.mjs'

const name = 'workflows_run_receipts'
async function setup(t) {
  const grants = new WeakMap()
  const f = await mountedFixture(t, { runReceipts: true, runReceiptReader: agent => grants.get(agent)?.signal,
    configureBeforeMount(env) { teamFixture(env, { native: true }) },
  })
  await f.saveEnabledFixturePolicy(policy())
  function grant(agent) {
    grants.get(agent)?.abort()
    grants.set(agent, new AbortController())
  }
  grant(f.root); grant(f.child)
  const edge = (runId, outcome, target = 'child') => f.ctx.emit(outcome ? 'subagent/end' : 'subagent/start', {
    id: target, runId, parentSessionId: 'root', provider: 'spawn', local: true, ...(outcome && { stopReason: outcome }),
  })
  const invoke = (query = {}, agent = f.root) => f.execute(name, { request: { sessionId: 'child', wait: true, ...query } }, agent)
  async function read(query = {}, agent = f.root) {
    const result = await invoke(query, agent)
    assert.ok(result.value, JSON.stringify(result.error))
    assert.deepEqual(result.content.map(b => JSON.parse(b.text)), [result.value])
    return result.value
  }
  return { ...f, edge, grant, invoke, read }
}

test('a scoped page names the target and run, not the owner journal, other readers or program-only fields', async t => {
  const f = await setup(t)
  f.edge('earlier'); f.edge('later'); f.edge('earlier', 'completed')
  const page = await f.read({}, f.child)
  assert.equal(typeof page.cursor, 'string')
  assert.deepEqual(page, { sessionId: 'child', coverage: 'observed-only', status: 'observed', gaps: [],
    cursor: page.cursor, more: false, rows: [
      { runId: 'later', started: true, ended: false, outcome: null, conflict: false },
      { runId: 'earlier', started: true, ended: true, outcome: 'completed', conflict: false },
    ] })
  assert.doesNotMatch(JSON.stringify(page), /root|spawn|sequence|workspace|policyRevision|binding|fixture/)
  f.edge('later', 'refusal')
  const changes = await f.read({ after: page.cursor }, f.child)
  assert.deepEqual(changes.rows, [{ runId: 'later', started: true, ended: true, outcome: 'refusal', conflict: false }])
  assert.notEqual(changes.cursor, page.cursor)
})

test('a cursor stays stable across unrelated activity, not across targets, grants, readers or filters', async t => {
  const f = await setup(t)
  const sibling = actualAgent('peer', { parent: 'root', managed: true })
  f.agents.set(sibling.id, sibling)
  await f.ctx.serial('agent/created', { agent: sibling, signal: signal(), source: 'startup' })
  f.edge('one')
  const page = await f.read({ runId: 'one' })
  const from = { after: page.cursor, runId: 'one' }
  const empty = await f.read(from)
  assert.deepEqual(empty, { ...page, rows: [] })
  f.edge('two'); f.edge('another', undefined, 'peer')
  await f.mounted.readRunReceipts(operator, 'root', { sessionId: 'peer', wait: true }, signal())
  assert.deepEqual(await f.read(from), empty)
  assert.deepEqual(await f.read({ runId: 'one' }), page)
  for (const bad of [{ after: page.cursor }, { ...from, sessionId: 'peer' }, { ...from, runId: 'two' },
    { ...from, after: 'unknown' }, { ...from, after: { sequence: 1, scope: page.cursor } }]) {
    assert.equal((await f.invoke(bad)).isError, true)
  }
  assert.equal((await f.invoke(from, f.child)).isError, true)
  f.grant(f.root)
  assert.equal((await f.invoke(from)).isError, true)
  assert.deepEqual((await f.read({ runId: 'one' })).rows, page.rows)
})

test('paging and a late change preserve the order of facts without exposing numeric watermarks', async t => {
  const f = await setup(t)
  const ids = Array.from({ length: 19 }, (_, i) => 'activation-' + i)
  for (const run of ids) f.edge(run)
  const page = await f.read()
  assert.equal(page.more, true)
  assert.equal(page.rows.length, 16)
  f.edge(ids[0], 'completed')
  const last = await f.read({ after: page.cursor })
  assert.equal(last.more, false)
  assert.deepEqual([...page.rows, ...last.rows].map(row => row.runId), [...ids, ids[0]])
  assert.deepEqual(last.rows.map(row => row.ended), [false, false, false, true])
  assert.deepEqual(await f.read({ after: last.cursor }), { ...last, rows: [] })
})

test('an unresolved, missing or conflicting receipt never becomes positive completion evidence', async t => {
  const f = await setup(t)
  const absent = await f.read({ runId: 'none' })
  assert.equal(absent.status, 'gap')
  assert.ok(absent.gaps.includes('no-evidence'))
  f.edge('orphan', 'completed')
  const orphan = await f.read({ runId: 'orphan' })
  assert.equal(orphan.status, 'gap')
  assert.equal(orphan.rows[0].started, false)
  f.edge('orphan', 'refusal')
  const conflicts = await f.read({ runId: 'orphan', after: orphan.cursor })
  assert.equal(conflicts.status, 'gap')
  assert.equal(conflicts.rows[0].outcome, null)
  assert.equal(conflicts.rows[0].conflict, true)
})

test('adding then withdrawing only the reader between steps retains ordinary stops, snapshots and existing PTC bindings', {
  skip: !process.env.DSH_CONTROLS_HOST_ROOT && 'requires native PTC and Session',
}, async t => {
  const [{ createScope }, { PtcToolRegistry }, { createTestSessionStore, mountTestSession }] = await Promise.all([
    loadSDK('@deepseek-ai/dsh-scope'), loadSDK('@deepseek-ai/dsh-tool-registry-ptc'), import('./fixtures/session-sdk.mjs'),
  ])
  const grant = new AbortController()
  let offered = false
  const f = await mountedFixture(t, { runReceipts: true, runReceiptReader: () => offered ? grant.signal : undefined,
    async configureBeforeMount(env) {
      teamFixture(env, { native: true })
      const { ctx, root } = env
      root.session = await mountTestSession(ctx, createTestSessionStore(ctx), root.id, { cwd: '/fixture' })
    },
  })
  const { ctx, root } = f
  await f.saveEnabledFixturePolicy(policy())
  root.ctx = createScope(ctx, root).ctx
  new PtcToolRegistry(root.ctx, { name: 'run_code', runtime: { language: 'typescript', programFormat: 'function-body' } }).mountRoot()
  const seen = []
  for (const step of [1, 2]) {
    offered = step === 1
    if (!offered) grant.abort()
    const control = signal(), toolStep = sdk.ToolStep.capture(ctx.tools, root)
    const prompt = await ctx.systemPrompt.assemble({ scope: root, agent: root, toolStep, signal: control,
      modelSelection: { provider: 'fixture', model: 'fixture' } })
    const text = prompt.sections.find(s => s.name === 'tools:sdk').text
    const notice = sdk.createUserMessage({ source: { kind: 'workflows-controls-notification', form: 'notice',
      notificationId: 'native-stop:child:' + step, ownerSessionId: root.id, authorPrincipalId: 'program:native-outcome' },
      content: [{ type: 'text', text: 'Native outcome' }] })
    const decision = await ctx.waterfall('agent/pre-step', { agent: root, turn: 1, step, signal: control, messages: [notice] },
      async () => ({ kind: 'enter', messages: [notice] }))
    seen.push([text.includes('tools.' + name + ':'), text.includes('tools.workflows_recommendation:'),
      decision.messages.includes(notice), decision.messages.some(m => m.source.kind === 'workflows-controls')])
  }
  assert.deepEqual(seen, [[true, true, true, true], [false, true, true, true]])
})

test('a pending read never advances the cut; caller cancellation does not cancel the underlying observation', { timeout: 5000 }, async t => {
  const f = await setup(t)
  f.edge('pending')
  const first = await f.read()
  const open = f.mounted.ports.openUnitStorage, entered = deferred(), release = deferred()
  let hold = true
  f.mounted.ports.openUnitStorage = async (...args) => {
    if (hold && args[0].startsWith('run_receipts_')) {
      hold = false; entered.resolve(); await release.promise
    }
    return open(...args)
  }
  try {
    f.edge('pending', 'completed')
    await entered.promise
    const now = await f.read({ after: first.cursor, wait: false })
    assert.equal(now.status, 'pending'); assert.deepEqual(now.rows, []); assert.equal(now.cursor, null)
    const ctrl = new AbortController(), check = f.mounted.ports.authorizeCaller, began = deferred()
    f.mounted.ports.authorizeCaller = async (...args) => { await check(...args); began.resolve() }
    const waiting = executeRegistryTool(f.ctx, { agent: f.root, signal: ctrl.signal, toolStep: sdk.ToolStep.capture(f.ctx.tools, f.root),
      callId: 'cancel-read', name, arguments: { request: { sessionId: 'child', wait: true, after: first.cursor } } }, loadSDK)
    await began.promise
    ctrl.abort()
    const stopped = await waiting
    assert.equal(stopped.isError, true); assert.equal(stopped.value, undefined)
    f.mounted.ports.authorizeCaller = check
  } finally { release.resolve(); f.mounted.ports.openUnitStorage = open }
  assert.equal((await f.read({ after: first.cursor })).rows[0].outcome, 'completed')
})

test('quiet deltas preserve gaps and never repeat an unknown backend reason or a caller-supplied field', async t => {
  const f = await setup(t)
  const privateText = 'PRIVATE_ADAPTER_PAYLOAD'
  f.edge('extension'); f.edge('extension', privateText)
  const page = await f.read()
  const quiet = await f.read({ after: page.cursor })
  assert.equal(page.status, 'gap'); assert.ok(page.gaps.includes('unknown-outcome'))
  assert.equal(page.rows[0].ended, true); assert.equal(page.rows[0].outcome, null)
  assert.equal(JSON.stringify(page).includes(privateText), false)
  assert.deepEqual(quiet, { ...page, rows: [] })
  for (const extra of ['owner', 'principalId', 'reader', 'parentSessionId', 'grant', 'scope', privateText]) {
    const result = await f.invoke({ [extra]: privateText })
    assert.equal(result.isError, true)
    assert.ok(!JSON.stringify([result.error, result.content]).includes(privateText))
  }
})

test('expired locators cannot degrade into first pages or evict another reader’s cut', async t => {
  const f = await setup(t)
  f.edge('visible')
  const first = await f.read(), own = await f.read({}, f.child)
  await Promise.all(Array.from({ length: 128 }, (_, i) => f.read({ runId: 'absent-' + i })))
  assert.equal((await f.invoke({ after: first.cursor })).isError, true)
  assert.deepEqual(await f.read({ after: own.cursor }, f.child), { ...own, rows: [] })
  assert.deepEqual((await f.read()).rows, first.rows)
})

test('a bounded page and an unchanged delta do not grow with the remaining history', async t => {
  const f = await setup(t)
  const run = i => String(i).padEnd(256, '界')
  for (let i = 0; i < 129; i++) f.edge(run(i))
  const first = await f.read()
  assert.equal(first.rows.length, 16); assert.equal(first.more, true)
  assert.equal(first.status, 'gap'); assert.ok(first.gaps.includes('retention'))
  const exact = await f.read({ runId: run(128) })
  const again = await f.read({ runId: run(128), after: exact.cursor })
  assert.deepEqual(again, { ...exact, rows: [] })
  const sizes = [first, exact, again].map(item => Buffer.byteLength(JSON.stringify(item)))
  assert.ok(sizes[0] < 65536 && sizes[2] < 256)
  t.diagnostic('reader JSON bytes: page of 16 / exact / quiet = ' + sizes.join(' / '))
})

test('the only alternative selectors are managed self and an exact local child name with a unique matching birth', async t => {
  const f = await setup(t)
  f.edge('retained')
  const call = (agent, request) => f.execute(name, { request: { ...request, wait: true } }, agent)
  const local = { id: 'child', name: 'bench', mode: 'continuable', label: 'work', createdAt: 0 }
  let snapshot = { values: { subagentCatalog: [local] } }
  f.ctx.provide('sessionProjections', { getProjections(subject, keys) {
    assert.equal(subject, f.root.session)
    assert.deepEqual(keys, ['subagentCatalog'])
    return snapshot
  } })
  const exact = await f.read()
  assert.deepEqual((await call(f.root, { childName: 'bench' })).value, exact)
  assert.deepEqual((await call(f.child, { self: true })).value, await f.read({}, f.child))
  for (const bad of [{}, { self: true }, { self: false }, { childName: 'child' }, { childName: 'other/bench' },
    { childName: 'bench', sessionId: 'child' }, { sessionId: 'child', self: true }]) {
    assert.equal((await call(f.root, bad)).isError, true)
  }
  for (snapshot of [
    { values: { subagentCatalog: [local, { ...local, id: 'duplicate' }] } },
    { values: { subagentCatalog: [{ ...local, createdAt: 42 }] } },
    { values: { subagentCatalog: [{ ...local, mode: 'external' }] } },
    { values: { subagentCatalog: [local] }, error: true },
    { values: {} },
  ]) assert.equal((await call(f.root, { childName: 'bench' })).isError, true)
})

test('a renamed or reallocated child cannot collect a page that was in flight under the old address', async t => {
  const f = await setup(t)
  f.edge('same-id')
  await f.read()
  const local = { id: 'child', name: 'before', mode: 'continuable', label: 'work', createdAt: 0 }
  f.ctx.provide('sessionProjections', { getProjections: () => ({ values: { subagentCatalog: [{ ...local }] } }) })
  const open = f.mounted.ports.openUnitStorage
  f.mounted.ports.openUnitStorage = async (...args) => {
    const store = await open(...args)
    if (args[0].startsWith('run_receipts_')) local.name = 'after'
    return store
  }
  const readNamed = childName => f.execute(name, { request: { childName, wait: true } })
  const result = await readNamed('before')
  assert.equal(local.name, 'after')
  assert.equal(result.isError, true)
  assert.doesNotMatch(JSON.stringify(result), /same-id/)
  assert.deepEqual((await readNamed('after')).value.rows, (await f.read()).rows)
})

test('a changed identity source before an end settles leaves a visible gap, not an invented terminal outcome', async t => {
  const f = await setup(t)
  f.edge('unstable')
  const open = await f.read()
  // The same birth can legitimately become live again. Source continuity for
  // an already captured edge is a different question: it must fail closed.
  f.edge('unstable', 'completed')
  f.agents.set('child', actualAgent('child', { managed: true, parent: 'root' }))
  const page = await f.read()
  assert.equal(page.status, 'gap'); assert.ok(page.gaps.includes('observation-unavailable'))
  assert.deepEqual(page.rows, open.rows)
  assert.equal(page.rows[0].ended, false)
  const delta = await f.read({ after: open.cursor })
  assert.deepEqual(delta, { ...page, rows: [] })
})

test('a native fallback id is not a proven path prefix for a historic unnamed parent', async t => {
  const f = await setup(t)
  const leaf = actualAgent('leaf', { parent: 'child', managed: true })
  f.agents.set(leaf.id, leaf)
  await f.ctx.serial('agent/created', { agent: leaf, signal: signal(), source: 'startup' })
  f.ctx.emit('subagent/start', { id: 'leaf', parentSessionId: 'child', provider: 'spawn', local: true, runId: 'specific' })
  f.ctx.provide('sessionProjections', { getProjections: () => ({ values: { subagentCatalog: [
    { id: 'leaf', name: 'bench', mode: 'continuable', createdAt: 0, label: 'work' },
  ] } }) })
  assert.equal(f.ctx.subagents.namesOf(f.child).self, f.child.id)
  const synthetic = await f.execute(name, { request: { childName: 'child/bench', wait: true } }, f.child)
  assert.equal(synthetic.isError, true)
  assert.deepEqual((await f.read({ sessionId: leaf.id }, f.child)).rows.map(r => r.runId), ['specific'])
})
