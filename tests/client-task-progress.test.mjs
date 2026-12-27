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

test('native full input groups current reference markers separately from legacy reports and T/S', native, async t => {
  const view = withReferences([row('Primary', 'blank-a', 1), row('Primary', 'blank-b', 2),
    row('Primary', 'explicit-new', 3, 'not-started'), row('Primary', 'doing', 4, 'in-progress'),
    row('Primary', 'waiting', 5, 'blocked'), row('Primary', 'accepted', 6, 'delivered'),
    row('Secondary', 'side-a', 1, 'delivered'), row('Secondary', 'side-b', 2, 'delivered')])
  view.records.tickets = [{ workflowId: 'Primary', localTicketId: 'legacy-only', revision: 1, value: { title: 'Legacy report', statuses: { stage: ['waiting'] } }, history: [] }]
  view.records.summary.totalTickets = 1
  view.records.summary.statusCounts = [{ workflowId: 'Primary', axisKey: 'stage', label: 'Legacy phase', counting: 'exclusive', unreported: 0,
    statuses: [{ statusKey: 'waiting', label: '阻塞', count: 1 }] }]
  const f = await mount(t, { view, components: [0] })
  assert.match(workflowMarkers(f, 'Primary')?.textContent ?? '', /未开始 1 · 进行中 1 · 阻塞 1 · 已交付 1 · 未标记 2/)
  assert.match(workflowMarkers(f, 'Secondary')?.textContent ?? '', /^已交付 2$/)
  assert.match(f.container.querySelector('[aria-label="工作流进度"]').textContent, /独立记录 1.*Legacy phase（互斥统计） · 阻塞 1/)
  assert.match(f.container.querySelector('[aria-label="查看 T 任务占位"]').textContent, /T 未知/)
  assert.match(f.container.querySelector('[aria-label="查看 S 在跑子代理"]').textContent, /S 未知/)
  assert.equal(f.initial.fullCalls.length, 1, 'only the established full seat read was used')
})

test('native full input exposes incomplete authorized reference coverage without calling missing rows unmarked', native, async t => {
  const incomplete = withReferences([])
  incomplete.records.summary.totalTaskReferences = 2
  const f = await mount(t, { view: incomplete, components: [0] })
  const workflows = () => f.container.querySelector('[aria-label="工作流进度"]')?.textContent ?? ''
  assert.match(workflows(), /任务标记未知.*覆盖不完整/)
  assert.doesNotMatch(workflows(), /暂无票|未标记|未开始/)

  const one = withReferences([row('Primary', 'only-visible', 2)])
  one.records.summary.totalTaskReferences = 2
  f.initial.view = one; await f.refresh()
  assert.match(workflowMarkers(f, 'Primary')?.textContent ?? '', /标记未知/)
  assert.doesNotMatch(workflows(), /未标记|未开始/)

  const old = withReferences([row('Primary', 'only-visible', 2)])
  delete old.records.capabilities.taskReferenceProgress
  f.initial.view = old; await f.refresh()
  assert.match(workflows(), /Primary · 任务引用 1/)
  assert.doesNotMatch(workflows(), /旧票|业务报告|独立记录 0/)
  assert.doesNotMatch(workflows(), /任务标记|未标记|未开始/)
})

test('native T reference disclosure reads the exact current marker and names the blocker without changing source provenance', native, async t => {
  const blocked = row('Primary', 'same-id', 7, 'blocked')
  blocked.value.progress.blocker = { reason: 'Waiting for signed fixtures', owner: 'Release engineering', resumeWhen: 'Fixture signature is published' }
  blocked.provenance = { recordedAt: 50, author: { kind: 'agent', principalId: 'locator-author', sessionId: 'locator-session' } }
  blocked.history.push({ revision: 7, recordedAt, author, value: blocked.value, references: [] })
  const secondary = row('Secondary', 'same-id', 5, 'delivered')
  const blank = row('Primary', 'blank', 4)
  const view = withReferences([secondary, blocked, blank])
  const T = { capacity: null, used: 3, available: null, gap: null, overage: null, overcommitted: false }
  view.windows = { instance: view.instance, scope: { kind: 'coordinator' }, T, S: { ...T, used: 0, countKnown: true },
    tickets: [secondary, blocked, blank].map(({ workflowId, localTicketId }) => ({ workflowId, localTicketId, held: true, generation: 1 })), executions: [] }
  const f = await mount(t, { view, components: [0] })
  await React.act(async () => f.container.querySelector('[aria-label="查看 T 任务占位"]').click())
  const held = [...f.container.querySelectorAll('[aria-label="T 任务占位详情"] article')]
  async function openReference(handle) {
    const details = held.find(item => item.textContent.includes(handle + ' · T 第 1 代'))?.querySelector('details')
    assert.ok(details, handle)
    await React.act(async () => { details.querySelector('summary').click() })
    return details
  }
  const current = await openReference('组 Primary · 本地句柄 same-id')
  const marker = current.querySelector('[aria-label="任务标记详情"]')
  assert.match(marker?.textContent ?? '', /任务标记：阻塞.*阻塞原因：Waiting for signed fixtures.*阻塞负责人：Release engineering.*恢复条件：Fixture signature is published/)
  assert.match(marker.textContent, /标记作者：agent \/ marker-author/)
  assert.equal(marker.querySelector('time')?.dateTime, new Date(recordedAt).toISOString())
  assert.doesNotMatch(marker.textContent, /locator-author|已交付/)
  assert.match(current.textContent, /作者报告（authored），未核验；未观察源状态.*报告作者：agent \/ locator-author/)
  assert.equal(current.querySelectorAll('a,button,input,textarea,select').length, 0, 'marker remains in a read-only existing disclosure')
  assert.doesNotMatch((await openReference('组 Secondary · 本地句柄 same-id')).textContent, /Waiting for signed fixtures/)
  assert.match((await openReference('组 Primary · 本地句柄 blank')).textContent, /任务标记：未标记/)
  assert.doesNotMatch((await openReference('组 Primary · 本地句柄 blank')).textContent, /任务标记：未开始/)
  assert.equal(f.initial.fullCalls.length, 1)
  const denied = structuredClone(view)
  denied.health.push({ scope: 'records', status: 'restricted', reason: 'fixture authorization withdrawn' })
  f.initial.view = denied; await f.refresh()
  assert.equal(f.container.querySelector('[aria-label="任务标记详情"]'), null)
  assert.doesNotMatch(f.container.textContent, /Waiting for signed fixtures|marker-author|未标记 1/)
})

test('native blocked marker without required named explanation is unknown in summary and detail', native, async t => {
  const incomplete = row('Primary', 'waiting', 5, 'blocked')
  delete incomplete.value.progress.blocker
  const view = withReferences([incomplete])
  const T = { capacity: null, used: 1, available: null, gap: null, overage: null, overcommitted: false }
  view.windows = { instance: view.instance, scope: { kind: 'coordinator' }, T, S: { ...T, used: 0, countKnown: true },
    tickets: [{ workflowId: 'Primary', localTicketId: 'waiting', held: true, generation: 1 }], executions: [] }
  const f = await mount(t, { view, components: [0] })
  assert.equal(workflowMarkers(f, 'Primary')?.textContent, '标记未知')
  await React.act(async () => f.container.querySelector('[aria-label="查看 T 任务占位"]').click())
  const reference = f.container.querySelector('[aria-label="T 任务占位详情"] article details')
  await React.act(async () => reference.querySelector('summary').click())
  assert.equal(reference.querySelector('[aria-label="任务标记详情"]')?.textContent, '任务标记未知')
})

function narrowProgress(view) {
  const small = summary(view)
  return { sessionId: view.sessionId, instance: view.instance, caller: view.caller, policy: small.policy,
    policyGrants: { revision: view.policyGrants.revision }, scope: view.records.scope,
    records: { summary: { countingScope: view.records.summary.countingScope, totalTickets: 1, totalTaskReferences: 4,
      pendingUserDecisionCount: 1, awaitingImplementationCount: 0 }, workflows: [{ workflowId: 'Assignment', lastActivity: 5,
      referenceCount: 4, ticketCount: 1, progressCounts: { unmarked: 2, 'not-started': 0, 'in-progress': 0, blocked: 1, delivered: 1 },
      axes: [{ axisKey: 'stage', label: 'Legacy phase', counting: 'exclusive', unreported: 0,
        statuses: [{ statusKey: 'completed', label: '旧报告已交付', count: 1 }] }] }], needsRecordCheck: false },
    windows: null, health: [{ scope: 'windows', status: 'unknown', reason: 'fixture-windows-unavailable' }] }
}

test('native compact input shows assigned-scope markers without loading full details', native, async t => {
  const view = snapshot(), calls = []
  view.records.scope = { kind: 'assigned', workflowId: 'Assignment', ticketIds: ['a', 'b', 'c', 'd', 'old'] }
  view.records.summary.countingScope = 'assignment'
  const progress = narrowProgress(view)
  const f = await mount(t, { view, components: [0], readInputProgress: async (sessionId, signal) => {
    calls.push({ sessionId, signal }); return ok(progress)
  } })
  assert.match(workflowMarkers(f, 'Assignment')?.textContent ?? '', /^阻塞 1 · 已交付 1 · 未标记 2$/)
  const reminders = f.container.querySelector('[aria-label="常驻协作提醒"]')
  assert.match(reminders.textContent, /任务引用 4 · 独立记录 1 · 当前分配范围统计/)
  const workflow = f.container.querySelector('[aria-label="工作流进度"]')
  assert.match(workflow.textContent, /旧报告已交付 1/)
  assert.equal(workflow.querySelector('button,a'), null, 'no extra workflow action')
  assert.deepEqual(calls.map(row => row.sessionId), [view.sessionId])
  assert.deepEqual(f.initial.fullCalls, [], 'collapsed progress never starts a full read')
})

test('native compact input preserves old workflow reports when marker fields are absent', native, async t => {
  const view = snapshot()
  const progress = narrowProgress(view)
  delete progress.records.workflows[0].progressCounts
  const f = await mount(t, { view, components: [0], readInputProgress: async () => ok(progress) })
  const workflow = f.container.querySelector('[aria-label="工作流进度"]')
  assert.match(workflow?.textContent ?? '', /Assignment · 任务引用 4 · 独立记录 1.*旧报告已交付 1/)
  assert.doesNotMatch(workflow.textContent, /任务标记|未标记|未开始/)
  assert.deepEqual(f.initial.fullCalls, [])
})
