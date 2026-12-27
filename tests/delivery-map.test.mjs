import assert from 'node:assert/strict'
import test from 'node:test'
import { fixture, mountedFixture, caller, operator, policy, signal, workflow } from './fixtures/runtime-host.mjs'

const mapping = { workflowId: 'flow', batch: 'B07', source: 'plans/B07/delivery.md', section: 'delivery',
  rows: 'nodes', key: ['batch', 'node'], revision: 'revision', handles: { D01: 'legacy' },
  display: { title: 'title', stage: 'events[].kind', owner: 'events[].owner', reason: 'events[].reason' },
  occupancy: { acquire: ['claimed'], retain: ['dispatched', 'transferred', 'received', 'submitted', 'accepted'],
    release: ['return_verified'], idle: ['unassigned'], overlay: ['hold', 'lifted', 'superseded'] } }
const bind = { action: 'map', operationId: 'bind', expectedRevision: 0, mapping }
const original = "## delivery\n```yaml\nrecord_schema: 3\nbatch: \"B07\"\nplan_rev: \"r4\"\ntarget: \"integration\"\nrevision: 1\nnodes: [{\"node\":\"D01\",\"title\":\"Example\",\"events\":[{\"kind\":\"unassigned\",\"by\":\"lead\",\"ref\":\"D01:1\"},{\"kind\":\"claimed\",\"by\":\"lead\",\"assignment_rev\":\"a1\",\"ref\":\"D01:2\"},{\"kind\":\"dispatched\",\"owner\":\"alice\",\"session\":\"s1\",\"workspace_ref\":\"tree1\",\"assignment_rev\":\"a1\",\"ref\":\"D01:3\"},{\"kind\":\"received\",\"assignment_rev\":\"a1\",\"ref\":\"D01:4\"},{\"kind\":\"transferred\",\"assignment_rev\":\"a2\",\"previous_rev\":\"a1\",\"by\":\"lead\",\"handoff_ref\":\"handoff1\",\"owner\":\"bob\",\"session\":\"s2\",\"workspace_ref\":\"tree2\",\"ref\":\"D01:5\"},{\"kind\":\"hold\",\"assignment_rev\":\"a2\",\"by\":\"lead\",\"scope\":\"all\",\"event_ref\":\"D01:5\",\"reason\":\"Pending decision\",\"ref\":\"D01:6\"}]},{\"node\":\"D02\",\"title\":\"Peer\",\"events\":[{\"kind\":\"unassigned\",\"by\":\"lead\",\"ref\":\"D02:1\"}]}]\n```"

async function ready(t) {
  const f = await fixture(t, { initialPolicy: policy(), known: true })
  await f.apply('put-workflow', { value: workflow })
  await f.apply('put-task-reference', { localTicketId: 'legacy', value: { locator: 'D01', source: { kind: 'unverified' } } })
  await f.apply('set-task-progress', { localTicketId: 'legacy', value: { status: 'in-progress' } })
  f.text = original
  f.ports.readDeliverySource = async (instance, path) => {
    assert.equal(instance.controlWorkspaceId, 'W')
    assert.equal(path, mapping.source)
    return { root: '/test', text: f.text }
  }
  f.map = (request = bind, id = 'root') => f.runtime.deliveryMap(caller(id), id, request, signal())
  return f
}

test('single-field paused nodes are blocked even when retained, not active or completed', async t => {
  const f = await ready(t)
  const phases = { ...mapping, display: { stage: 'phase' },
    occupancy: { retain: ['hold', 'editing'], release: ['published'], idle: ['queued'] } }
  f.text = ['## delivery', '```json', JSON.stringify({ batch: 'B07', revision: 1,
    nodes: [{ node: 'D01', phase: 'hold' }, { node: 'D02', phase: 'editing' },
      { node: 'D03', phase: 'published' }, { node: 'D04', phase: 'queued' }] }), '```'].join('\n')
  await f.map({ ...bind, mapping: phases })
  const { deliveryMap } = await f.read()
  assert.equal(deliveryMap.used, 2)
  assert.deepEqual(deliveryMap.progress, { completed: 1, inProgress: 1, blocked: 1 })
  assert.deepEqual(deliveryMap.rows.map(r => r.status), ['blocked', 'inProgress', 'completed', 'idle'])
  assert.equal('status' in (await f.map({ action: 'mapped' })).rows[0], false, 'UI grouping is not a new tool field')
})

test('owner binds a batch once; task rows and T read the same fresh revision without reserving host tickets', async t => {
  const f = await ready(t)
  const saved = await f.map()
  assert.equal(saved.appliedRevision, 1)
  const view = await f.read('root', operator)
  assert.equal(view.windows.T.used, 0)
  assert.equal(view.deliveryMap.used, 1)
  assert.deepEqual(view.deliveryMap.rows.map(r => [r.node, r.localTicketId, r.stage, r.owner, r.reason, r.held]), [
    ['D01', 'legacy', 'hold', 'bob', 'Pending decision', true],
    ['D02', 'B07/D02', 'unassigned', null, null, false],
  ])
  f.text = original.replace('revision: 1', 'revision: 2').replace('{"kind":"hold"', '{"kind":"hold"},{"kind":"superseded"')
  const paused = (await f.read()).deliveryMap
  assert.equal(paused.rows[0].stage, 'superseded')
  assert.equal(paused.rows[0].status, 'blocked', 'the last event alone does not determine the group')
  f.text = original.replace('revision: 1', 'revision: 3').replace('hold', 'accepted')
  assert.equal((await f.read()).deliveryMap.used, 1)
  assert.equal((await f.read()).deliveryMap.rows[0].status, 'inProgress')
  f.text = original.replace('revision: 1', 'revision: 4').replace('hold', 'return_verified')
  assert.equal((await f.read()).deliveryMap.used, 0)
  await f.reopen()
  const page = await f.map({ action: 'mapped' })
  assert.equal(page.sources[0].revision, 4)
  assert.equal(page.rows[0].held, false)
})

test('mounted window tool returns a bounded live map, denies child access and never mistakes a release for document proof', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  f.mounted.ports.readDeliverySource = async () => ({ root: '/fixture', text: original })
  const run = (request, agent) => f.execute('workflows_window', { request }, agent)
  const result = await run(bind)
  assert.notEqual(result.isError, true, result.error?.message)
  assert.equal(result.value.appliedRevision, 1)
  assert.equal((await run(bind)).value.replayed, true)
  assert.equal((await run({ ...bind, action: 'unmap' })).isError, true)
  const page = (await run({ action: 'mapped' })).value
  assert.equal(page.kind, 'page')
  assert.equal(page.rows[0].owner, 'bob')
  assert.equal(page.configuration, 1)
  assert.equal(page.used, 1)
  assert.ok(!JSON.stringify(page).includes('handoff1'))
  assert.equal((await run({ action: 'mapped' }, f.child)).isError, true)
  const removed = await run({ action: 'unmap', operationId: 'stop', batch: 'B07', expectedRevision: 1 })
  assert.equal(removed.value.appliedRevision, 2)
  assert.deepEqual((await run({ action: 'mapped' })).value.sources, [])
  assert.equal((await run(bind)).value.replayed, true)
  assert.deepEqual((await run({ action: 'mapped' })).value.sources, [])
})

test('a local .agents worktree file feeds the same compact and detailed T; moved, stale and missing data are unknown', {
  skip: !process.env.DSH_CONTROLS_HOST_ROOT && 'requires the real SDK filesystem',
}, async t => {
  const { createRequire } = await import('node:module')
  const { pathToFileURL } = await import('node:url')
  const { mkdtemp, mkdir, writeFile, symlink, rm } = await import('node:fs/promises')
  const { dirname, join } = await import('node:path')
  const { tmpdir } = await import('node:os')
  const load = createRequire(join(process.env.DSH_CONTROLS_HOST_ROOT, 'package.json'))
  const { default: LocalFs } = await import(pathToFileURL(load.resolve('@deepseek-ai/dsh-fs-local')).href)
  const root = await mkdtemp(join(tmpdir(), 'delivery-map-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const source = '.agents/worktrees/integration/docs/' + mapping.source
  const file = join(root, source)
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, original)
  const f = await mountedFixture(t, { workspacePath: root, async configureBeforeMount({ ctx }) {
    await ctx.plugin(LocalFs, { cwd: root, diffBasisMaxBytes: 10485760 })
    ctx.provide('sandboxPolicy', { resolve: () => ({ mode: 'workspace-write', workspaceRoot: root }) })
  } })
  await f.saveEnabledFixturePolicy(policy(undefined, { display: { inputSummary: true } }))
  const run = request => f.execute('workflows_window', { request })
  const full = () => f.runtime.readObservedSession(operator, 'root', signal())
  const compact = () => f.runtime.readInputProgress(operator, 'root', signal())
  const result = await run({ ...bind, mapping: { ...mapping, source } })
  assert.notEqual(result.isError, true, result.error?.message)
  assert.equal((await full()).deliveryMap.used, 1)
  assert.equal((await full()).deliveryMap.sources[0].source, source)
  assert.deepEqual((await compact()).deliveryMap, { used: 1, capacity: 2, total: 2,
    sources: [{ batch: 'B07', source }], progress: { completed: 0, inProgress: 0, blocked: 1 } })
  await writeFile(file, original.replace('revision: 1', 'revision: 2').replace('hold', 'return_verified'))
  assert.equal((await compact()).deliveryMap.used, 0)
  assert.deepEqual((await compact()).deliveryMap.progress, { completed: 1, inProgress: 0, blocked: 0 })
  await writeFile(file, original)
  assert.equal((await full()).deliveryMap.sources[0].status, 'stale')
  assert.equal((await compact()).deliveryMap.used, null)
  assert.equal((await compact()).deliveryMap.progress, null)
  await rm(file)
  assert.equal((await full()).deliveryMap.sources[0].status, 'unavailable')
  await writeFile(join(root, 'other.md'), original.replace('revision: 1', 'revision: 3'))
  await symlink(join(root, 'other.md'), file)
  assert.equal((await full()).deliveryMap.used, null)
})

test('one explicit mapped claim uses the original registered host handle; release needs the verified stage and exact generation', async t => {
  const f = await ready(t)
  f.text = original.replace('hold', 'claimed')
  await f.map()
  const command = { action: 'sync', operationId: 'start', expectedRevision: 1, batch: 'B07', node: 'D01', revision: 1 }
  const claimed = await f.map(command)
  assert.equal(claimed.localTicketId, 'legacy')
  assert.equal(claimed.generation, 1)
  assert.equal((await f.map(command)).replayed, true)
  assert.equal((await f.read()).windows.T.used, 1)
  await assert.rejects(f.apply('set-task-progress', { localTicketId: 'legacy', value: { status: 'delivered' } }), { code: 'access-denied' })
  const close = { ...command, operationId: 'end', revision: 2, generation: 1 }
  f.text = original.replace('revision: 1', 'revision: 2').replace('hold', 'accepted')
  await assert.rejects(f.map(close), { code: 'invalid-input' })
  f.text = original.replace('revision: 1', 'revision: 3').replace('hold', 'return_verified')
  await assert.rejects(f.map(close), { code: 'revision-conflict' })
  assert.equal((await f.read()).windows.T.used, 1)
  await assert.rejects(f.map({ ...command, revision: 3 }), { code: 'invalid-input' })
  await f.map({ ...close, revision: 3 })
  assert.equal((await f.read()).windows.T.used, 0)
  await f.window('reacquire', 'legacy', { generation: 1 })
  await assert.rejects(f.map({ ...close, revision: 3, operationId: 'late' }), { code: 'revision-conflict' })
  assert.equal((await f.read()).windows.T.used, 1)
})

test('the worktree prefix does not admit other hidden directories or ambiguous paths', async t => {
  const f = await ready(t)
  let reads = 0
  f.ports.readDeliverySource = async () => { reads++; return { root: '/test', text: original } }
  for (const source of [
    '.agents/delivery.md', '.agents/worktrees/delivery.md', 'other/.agents/worktrees/name/delivery.md',
    '.agents/worktrees/.hidden/delivery.md', '.agents/worktrees/name/.git/delivery.md',
    '.agents/worktrees/../delivery.md', '.agents/worktrees/name/./delivery.md',
    '.agents/worktrees//delivery.md', '.agents/worktrees/name/other.md',
    '.agents/worktrees/' + 'd/'.repeat(22) + 'delivery.md',
  ]) await assert.rejects(f.map({ ...bind, mapping: { ...mapping, source } }), { code: 'invalid-input' })
  assert.equal(reads, 0)
  assert.equal((await f.map({ action: 'mapped' })).configuration, 0)
})

test('invalid selectors, alias data, ambiguous rows or missing versions fail closed without replacing the prior map', async t => {
  const f = await ready(t)
  for (const fields of [
    { source: '/tmp/delivery.md' }, { source: 'plans/../delivery.md' }, { source: 'notes.md' },
    { display: { stage: 'events[].kind.toString' } }, { key: ['node', 'node'] }, { script: 'command' },
    { occupancy: { acquire: ['claimed'], release: ['claimed'] } }, { handles: { D01: 'same', D02: 'same' } },
    { handles: { D99: 'missing' } }, { batch: 'wrong' },
  ]) await assert.rejects(f.map({ ...bind, mapping: { ...mapping, ...fields } }))
  assert.equal((await f.map({ action: 'mapped' })).configuration, 0)
  await f.map()
  for (const text of [
    original + '\n' + original, original.replace('revision: 1', 'revision: 1\nrevision: 2'),
    original.replace('D02', 'D01'), original.replace('hold', 'completed'), original.replace('D02', 'D03'),
    original.replace('batch: "B07"', 'batch: &batch "B07"\nfoo: *batch'),
    original.replace('revision: 1', 'revision: 0'), original.replace('bob', 'someone else'),
    original.replace('nodes:', 'tasks:'), '',
  ]) {
    f.text = text
    const result = await f.map({ action: 'mapped' })
    assert.equal(result.used, null)
    assert.deepEqual(result.rows, [])
    assert.equal(result.configuration, 1)
  }
  f.text = original
  assert.equal((await f.read()).deliveryMap.used, 1)
  await assert.rejects(f.map({ ...bind, operationId: 'replace' }), { code: 'revision-conflict' })
  await assert.rejects(f.map({ ...bind, expectedRevision: 1 }), { code: 'operation-conflict' })
})

test('custom vocabulary distinguishes batches, leaves idle rows visible and refuses torn pagination', async t => {
  const f = await ready(t)
  await f.save(policy(undefined, { display: { inputSummary: true } }))
  await f.map()
  const extra = { workflowId: 'flow', batch: 'B08', source: 'B08/delivery.md', section: 'progress',
    revision: 'sequence', key: ['group', 'ref'], rows: 'essays', display: { stage: 'phase' },
    occupancy: { idle: ['pending'], retain: ['editing'], release: ['published'] } }
  let sequence = 1
  f.ports.readDeliverySource = async (_, source) => ({ root: '/test', text: source === mapping.source ? f.text :
    ['## progress', '```json', JSON.stringify({ group: 'B08', sequence, essays: Array.from({ length: 10 }, (_, index) =>
      ({ ref: 'D0' + index, phase: index === 1 ? 'editing' : 'pending' })) }), '```'].join('\n') })
  await f.map({ ...bind, operationId: 'second', expectedRevision: 1, mapping: extra })
  const first = await f.map({ action: 'mapped' })
  assert.equal(first.used, 2)
  assert.equal(first.total, 12)
  assert.deepEqual((await f.read()).deliveryMap.progress, { completed: 0, inProgress: 1, blocked: 1 })
  assert.deepEqual(first.rows.filter(r => r.held).map(row => row.localTicketId), ['legacy', 'B08/D01'])
  assert.equal((await f.map(first.next)).next, null)
  sequence++
  await assert.rejects(f.map(first.next), { code: 'revision-conflict' })
  f.text = original.replace('D02', 'other')
  assert.equal((await f.read()).deliveryMap.used, null)
  assert.equal((await f.read()).deliveryMap.progress, null, 'never show partial counts as the whole batch')
  const compact = (await f.runtime.readInputProgress(operator, 'root', signal())).deliveryMap
  assert.equal(compact.total, null)
  assert.deepEqual(compact.sources.map(({ batch, status }) => [batch, status]), [['B07', 'stale'], ['B08', 'current']])
})

test('a mapped legacy handle stays discoverable without offering its former progress as current', async t => {
  const f = await ready(t)
  const refs = async () => (await f.runtime.readModelCurrent(caller('root'), 'root', signal(), 'task-reference')).collections['task-reference']
  const before = await refs()
  assert.equal(before.rows[0].preview.progressStatus, 'in-progress')
  await f.map()
  const current = await refs()
  assert.notEqual(current.version, before.version)
  assert.equal(current.rows[0].preview.progressStatus, undefined)
  assert.equal(current.rows[0].preview.progressSource, 'delivery-map')
  assert.equal(current.rows[0].preview.localTicketId, 'legacy')
  assert.equal(current.rows[0].value.value.progress, undefined)
  await f.map({ action: 'unmap', operationId: 'detach', expectedRevision: 1, batch: 'B07' })
  assert.equal((await refs()).rows[0].preview.progressStatus, 'in-progress')
})

test('an explicit mapped claim may exceed the T reference even when S is over its reference', async t => {
  const f = await ready(t)
  f.text = original.replace('hold', 'claimed')
  await f.map()
  const command = { action: 'sync', operationId: 'claim', expectedRevision: 1, batch: 'B07', node: 'D01', revision: 1 }
  f.nativeLive.add('one'); f.nativeLive.add('two')
  await f.save(policy({ enabled: true, ticketWindowSize: 1, runningSubagentLimit: 1 }))
  await f.apply('put-task-reference', { localTicketId: 'other', value: { locator: 'other', source: { kind: 'unverified' } } })
  await f.window('reserve', 'other')
  const before = (await f.read()).windows
  assert.equal(before.S.overcommitted, true)
  assert.equal(before.T.available, 0)
  assert.equal((await f.map(command)).generation, 1)
  assert.equal((await f.map(command)).replayed, true)
  const after = (await f.read()).windows
  assert.deepEqual(after.T, { capacity: 1, used: 2, available: 0, overcommitted: true, overage: 1, gap: -1 })
  assert.equal(after.S.used, 2)
  assert.equal((await f.map({ action: 'mapped' })).used, 1, 'host-only claims do not add to document T')
  await f.window('release', 'other', { generation: 1 })
  assert.equal((await f.read()).windows.T.used, 1)
})

test('shrinking the T reference preserves claims and never authorizes an unregistered mapped handle', async t => {
  const f = await ready(t)
  f.text = ['## delivery', '```json', JSON.stringify({ batch: 'B07', revision: 1,
    nodes: ['D01', 'D02'].map(node => ({ node, events: [{ kind: 'claimed' }] })) }), '```'].join('\n')
  await f.map()
  const sync = { action: 'sync', operationId: 'sync-original', expectedRevision: 1, batch: 'B07', node: 'D01', revision: 1 }
  await f.apply('put-task-reference', { localTicketId: 'other', value: { locator: 'other', source: { kind: 'unverified' } } })
  await f.window('reserve', 'other')
  assert.equal((await f.map(sync)).generation, 1)
  await f.save(policy({ enabled: true, ticketWindowSize: 1 }))
  const state = await f.map({ action: 'mapped' })
  assert.deepEqual([state.used, state.capacity], [2, 1])
  await assert.rejects(f.map({ ...sync, node: 'D02', operationId: 'unregistered' }), /B07\/D02.*not registered/)
  const after = (await f.read()).windows
  assert.equal(after.T.used, 2)
  assert.equal(after.T.gap, -1)
  assert.equal((await f.map(sync)).replayed, true)
})

test('mapped progress cannot close a responsibility or reach assigned history as a current marker', async t => {
  const f = await ready(t)
  await f.save(policy(undefined, { display: { inputSummary: true } }))
  await f.apply('set-task-progress', { localTicketId: 'legacy', value: { status: 'delivered' } })
  await f.assign('old-child', 'flow', ['legacy'])
  const facts = () => f.runtime.withDeliveryContext(caller('root'), 'root', signal(), false, async cut => (await cut.facts()).context.handles)
  assert.equal((await facts())[0].progress.status, 'delivered')
  await f.map()
  let reads = 0
  f.ports.readDeliverySource = async () => { reads++; return { root: '/test', text: original } }
  const handles = await facts()
  assert.equal(handles[0].localTicketId, 'legacy')
  assert.equal(handles[0].progress, undefined)
  const child = await f.read('old-child')
  assert.equal(child.deliveryMap, undefined)
  assert.equal(child.records.taskReferences[0].value.progress, undefined)
  assert.equal(child.records.taskReferences[0].localTicketId, 'legacy')
  const compact = await f.runtime.readInputProgress(caller('old-child'), 'old-child', signal())
  assert.equal(compact.deliveryMap, undefined)
  assert.equal(compact.records.summary.totalTaskReferences, 1)
  assert.equal(compact.records.workflows[0].referenceCount, 1)
  assert.equal(compact.records.workflows[0].progressCounts.unmarked, 1)
  assert.equal(compact.records.workflows[0].progressCounts.delivered, 0)
  assert.equal(reads, 0)
})

test('an unchanged observed delivery cut stays immutable and reusable even across a fresh file read', async t => {
  const f = await ready(t)
  await f.map()
  const observe = () => f.runtime.readObservedSession(operator, 'root', signal())
  const first = await observe()
  assert.ok(Object.isFrozen(first.records) && Object.isFrozen(first.records.summary) && Object.isFrozen(first.records.taskReferences))
  const same = await observe()
  assert.ok(first === same, 'unchanged document and host data should retain the observation token')
  f.text = ''
  const missing = await observe()
  assert.notEqual(missing.deliveryMap.used, first.deliveryMap.used)
  assert.ok(missing === await observe(), 'same unavailable data retains the token')
  f.text = original
  assert.equal((await observe()).deliveryMap.used, 1)
})

test('T-only configuration permits binding, refresh, claim and detach with no invented S limit', async t => {
  const f = await ready(t)
  await f.save(policy({ enabled: true, ticketWindowSize: 1 }))
  f.text = original.replace('hold', 'claimed')
  await f.map()
  const page = await f.map({ action: 'mapped' })
  assert.equal(page.capacity, 1)
  const receipt = await f.map({ action: 'sync', operationId: 'T-only', expectedRevision: 1, batch: 'B07', node: 'D01', revision: 1 })
  assert.equal(receipt.generation, 1)
  await f.map({ action: 'unmap', expectedRevision: 1, operationId: 'detach', batch: 'B07' })
  const view = await f.read()
  assert.equal(view.deliveryMap, undefined)
  assert.equal(view.windows.T.used, 1)
  assert.equal(view.windows.S.capacity, null)
})
