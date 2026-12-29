import assert from 'node:assert/strict'
import { after, test } from 'node:test'

const hostRoot = process.env.DSH_RECOVERY_HOST_ROOT ?? process.env.DSH_CONTROLS_HOST_ROOT
if (!hostRoot && process.env.DSH_RECOVERY_NATIVE_REQUIRED === '1') throw new Error('Native task progress requires an explicit DSH host')
const { React, mount, snapshot, summary, ok, closeFixture } = hostRoot ? await import('./fixtures/client-recovery-native.mjs') : {}
if (closeFixture) after(closeFixture)
const native = { skip: !hostRoot ? 'No native SDK root; no substitute ran' : false }
const author = { kind: 'agent', principalId: 'marker-author', sessionId: 'marker-session' }
const recordedAt = 1_800_000_000_000
function row(workflowId, localTicketId, revision, status) {
  const blocker = status === 'blocked' ? { reason: 'Waiting for input', owner: 'Fixture operator', resumeWhen: 'Input becomes available' } : undefined
  return { workflowId, localTicketId, revision, value: {
    label: 'Reference ' + localTicketId, source: { kind: 'unverified' }, locator: 'fixture/' + localTicketId,
    ...(status === undefined ? {} : { progress: { status, author, recordedAt, ...(blocker === undefined ? {} : { blocker }) } }),
  }, history: [] }
}
function withReferences(rows) {
  const view = snapshot()
  view.records.capabilities = { taskReferences: true, taskReferenceProgress: true, storageVersions: [1, 2, 3, 4, 5, 6] }
  view.records.taskReferences = rows
  view.records.summary.totalTaskReferences = rows.length
  return view
}
const workflowMarkers = (f, workflowId) => f.container.querySelector('[aria-label="' + workflowId + ' 任务标记"]')

test('legacy reports and markers cannot supply an unbound dock with progress or T', native, async t => {
  const view = withReferences([row('Primary', 'blank-a', 1), row('Primary', 'blank-b', 2),
    row('Primary', 'explicit-new', 3, 'not-started'), row('Primary', 'doing', 4, 'in-progress'),
    row('Primary', 'waiting', 5, 'blocked'), row('Primary', 'accepted', 6, 'delivered'),
    row('Secondary', 'side-a', 1, 'delivered'), row('Secondary', 'side-b', 2, 'delivered')])
  view.records.tickets = [{ workflowId: 'Primary', localTicketId: 'legacy-only', revision: 1, value: { title: 'Legacy report', statuses: { stage: ['waiting'] } }, history: [] }]
  view.records.summary.totalTickets = 1
  view.records.summary.statusCounts = [{ workflowId: 'Primary', axisKey: 'stage', label: 'Legacy phase', counting: 'exclusive', unreported: 0,
    statuses: [{ statusKey: 'waiting', label: '阻塞', count: 1 }] }]
  const f = await mount(t, { view, components: [0] })
  assert.equal(workflowMarkers(f, 'Primary'), null)
  assert.equal(f.container.querySelector('[data-input-entrance=T]'), null)
  assert.doesNotMatch(f.container.textContent, /Legacy phase|未标记|Waiting for input|任务标记/)
  assert.match(f.container.querySelector('[aria-label="查看 S 在跑子代理"]').textContent, /S 未知/)
  assert.equal(f.initial.fullCalls.length, 1, 'only the established full seat read was used')
})

test('native T excludes all blocked tasks despite conflicting historical references and old windows', native, async t => {
  const view = withReferences([row('Primary', 'doing', 4, 'delivered')])
  view.deliveryMap = { configuration: 1, used: 0, capacity: null, progress: { inProgress: 0, blocked: 2, completed: 0 },
    sources: [{ source: 'Fall/delivery.md', batch: 'Fall', revision: 2, status: 'current', readAt: 100 }],
    rows: ['doing', 'idle'].map((node, i) => ({ workflowId: 'Primary', batch: 'Fall', node, localTicketId: node,
      status: 'blocked', stage: 'paused', reason: i ? 'External dependency' : 'Waiting for paper', owner: null })) }
  const f = await mount(t, { view, components: [0] })
  const entry = f.container.querySelector('[data-input-entrance=T]')
  assert.equal(entry?.textContent, 'T 0')
  assert(!f.container.querySelector('[data-node-status=inProgress]'))
  await React.act(async () => f.container.querySelector('[data-wf-source]').click())
  assert.doesNotMatch(f.container.textContent, /含 1 个阻塞保位/)
  await React.act(async () => entry.click())
  assert.match(f.container.textContent, /当前没有进行中任务/)
  assert.doesNotMatch(f.container.textContent, /Waiting for paper|External dependency|任务标记|已交付|宿主占位/)
  await React.act(async () => f.container.querySelector('[data-node-status=blocked]').click())
  assert.match(f.container.textContent, /Waiting for paper.*External dependency/)
})

function narrowProgress(view) {
  const small = summary(view)
  return { sessionId: view.sessionId, instance: view.instance, caller: view.caller, policy: small.policy,
    policyGrants: { revision: view.policyGrants.revision }, scope: view.records.scope,
    records: { summary: { countingScope: view.records.summary.countingScope, totalTickets: 0, totalTaskReferences: 4,
      pendingUserDecisionCount: 1, awaitingImplementationCount: 0 }, workflows: [{ workflowId: 'Assignment', lastActivity: 5,
      referenceCount: 4, ticketCount: 0, axes: [] }], needsRecordCheck: false },
    windows: null, health: [{ scope: 'windows', status: 'unknown', reason: 'fixture-windows-unavailable' }] }
}

test('native compact input hides assigned-scope manual markers without loading full details', native, async t => {
  const view = snapshot(), calls = []
  view.records.scope = { kind: 'assigned', workflowId: 'Assignment', ticketIds: ['a', 'b', 'c', 'd', 'old'] }
  view.records.summary.countingScope = 'assignment'
  const progress = narrowProgress(view)
  const f = await mount(t, { view, components: [0], readInputProgress: async (sessionId, signal) => {
    calls.push({ sessionId, signal }); return ok(progress)
  } })
  assert.equal(f.container.querySelector('[data-input-entrance=S]')?.textContent, 'S 未知')
  assert.equal(workflowMarkers(f, 'Assignment'), null)
  assert.doesNotMatch(f.container.textContent, /任务引用 4|旧报告已交付|任务标记|未标记|Assignment/)
  assert.equal(f.container.querySelector('[data-input-entrance=T]'), null)
  assert.deepEqual(calls.map(row => row.sessionId), [view.sessionId])
  assert.deepEqual(f.initial.fullCalls, [], 'collapsed progress never starts a full read')
})

test('native compact input rejects old workflow reports rather than displaying stale progress', native, async t => {
  const view = snapshot()
  const progress = narrowProgress(view)
  progress.records.workflows[0].axes = [{ axisKey: 'stage', label: 'Legacy phase', counting: 'exclusive', unreported: 0,
    statuses: [{ statusKey: 'completed', label: '旧报告已交付', count: 1 }] }]
  const f = await mount(t, { view, components: [0], readInputProgress: async () => ok(progress) })
  assert.match(f.container.textContent, /协作进度暂不可用/)
  assert.equal(f.container.querySelector('[aria-label=工作流进度]'), null)
  assert.doesNotMatch(f.container.textContent, /Assignment|旧报告已交付|任务标记|未标记|未开始/)
  assert.deepEqual(f.initial.fullCalls, [])
})
