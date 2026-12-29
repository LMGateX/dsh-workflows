import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import * as React from 'react'
import { Window } from 'happy-dom'
import { buildClient } from '../scripts/build-client.mjs'
import { PRIMITIVES_ID, clientPrimitives } from './fixtures/client-primitives.mjs'

// Frozen §11.5 seam: actual exported React views + SessionObserver + controlled Remote.
// No live Profile, provider, SDK writes, source reads or formatter-only substitute.
const built = await buildClient()
let registration
vm.runInThisContext('(function(window){' + built.code + '\n})')({ __ModuleLoader__: { load: value => { registration = value } } })
const primitives = clientPrimitives(React)
const client = registration.factory(name => {
  if (name === 'react') return React
  if (name === PRIMITIVES_ID) return primitives
  throw new Error('Unexpected browser import ' + name)
})
const author = { kind: 'agent', principalId: 'reference-author', sessionId: 'author-session' }
function reference(localTicketId = 'source-ref', source = { kind: 'external', instance: 'tracker.example', project: 'demo', taskId: '42' }) {
  const value = { source, locator: 'https://tracker.example/demo/42', label: 'External task reference' }
  return { workflowId: 'work', localTicketId, revision: 3, value,
    history: [{ revision: 3, author, recordedAt: 1234, references: ['authored source pointer'], value }] }
}
function snapshot() {
  const instance = { instrumentInstanceId: 'reference-instance', ownerSessionId: 'reference-owner', controlWorkspaceId: 'reference-workspace' }
  return { sessionId: 'reference-session', instance, caller: { kind: 'user', principalId: 'operator', sessionId: null },
    policyGrants: { schemaVersion: 1, revision: 0, grants: [] },
    policy: { controlWorkspaceId: instance.controlWorkspaceId, extensionEnabled: true, workspaceEnabled: true, collaborationEnabled: true, features: {},
      windows: { ticketWindowSize: 4, runningSubagentLimit: 4 }, display: { header: true, inputSummary: true, rightPanel: true, sessionList: true, timeline: true } },
    records: { instance, revision: 3, businessRevision: 3, viewerRevision: 0, scope: { kind: 'coordinator' }, focusedWorkflowId: 'work',
      capabilities: { taskReferences: true, storageVersions: [1, 2, 3] }, taskReferences: [reference()],
      workflows: [{ workflowId: 'work', revision: 1, value: { title: 'Collaboration group', axes: [] }, history: [] }],
      tickets: [], decisions: [], decisionViews: [], changes: [], summary: { countingScope: 'instance', totalTaskReferences: 1, totalTickets: 0, statusCounts: [],
        pendingDecisionCount: 0, pendingUserDecisionCount: 0, pendingForPrincipalCount: 0, awaitingImplementationCount: 0 } },
    windows: { instance, revision: 0, configurationRevision: 1, capability: 'cooperative', scope: { kind: 'coordinator' }, status: 'ready', reason: null,
      runtimeKnowledge: { known: true, reason: null, runtimeId: 'reference-runtime' },
      T: { capacity: 4, used: 1, available: 3, gap: 3, overage: 0, overcommitted: false },
      S: { capacity: 4, used: 0, available: 4, gap: 4, overage: 0, overcommitted: false, countKnown: true, countReason: null,
        byState: { reserved: 0, accepted: 0, scheduled: 0, running: 0, stopping: 0, unknown: 0 }, depth: { direct: 0, deeper: 0, unknown: 0, levels: {} } },
      tickets: [{ workflowId: 'work', localTicketId: 'source-ref', held: true, generation: 1 }], executions: [] },
    resources: [], worktreeBindings: [], worktreeObservations: [], capabilities: [], health: [] }
}
async function mount(t, entry, initial = snapshot(), workflowLocale) {
  const window = new Window({ url: 'http://localhost/', settings: { disableCSSFileLoading: true, disableJavaScriptFileLoading: true } })
  const globals = { window, document: window.document, navigator: window.navigator, HTMLElement: window.HTMLElement,
    Node: window.Node, Event: window.Event, MouseEvent: window.MouseEvent, KeyboardEvent: window.KeyboardEvent, IS_REACT_ACT_ENVIRONMENT: true }
  const previous = new Map(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]))
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
  const warnings = [], originalError = console.error, originalWarn = console.warn
  console.error = console.warn = (...args) => warnings.push(args.map(String).join(' '))
  let current = initial
  const calls = [], observers = []
  const remote = new Proxy({}, { get: (_target, method) => async (...args) => {
    // A verified ordinary owner also opens the sidebar's independent read-only settings probe.
    if (method === 'deliverySettings' && args[0].sessionId === current.sessionId && Object.keys(args[0].request).length === 0) {
      return { ok: false, error: new Error('No delivery settings in this fixture') }
    }
    calls.push({ method, args })
    if (method === 'readSession') return { ok: true, value: structuredClone(current) }
    if (method === 'readSupervision') return { ok: true, value: null }
    assert.fail('Read-only reference interaction invoked ' + String(method))
  } })
  const observe = sessionId => { const observer = new client.SessionObserver(sessionId, () => remote.readSession(sessionId), 0); observers.push(observer); return observer }
  let observer = observe(current.sessionId)
  const { createRoot } = await import('react-dom/client')
  const container = window.document.createElement('div'); window.document.body.append(container)
  const root = createRoot(container)
  const render = async () => React.act(async () => root.render(React.createElement(client[entry], { sessionId: current.sessionId, observer, remote, workflowLocale,
    openDetails: () => assert.fail('Read-only disclosure must not navigate'), useTabInfo: () => ({ tab: { visible: true } }) })))
  t.after(async () => {
    try { await React.act(async () => root.unmount()); for (const row of observers) row.dispose(); await window.happyDOM.close() }
    finally { console.error = originalError; console.warn = originalWarn; for (const [key, descriptor] of previous) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key] } }
    assert.deepEqual(warnings, [], 'real React rendering is warning-free')
    assert(calls.every(call => ['readSession', 'readSupervision'].includes(call.method)), 'no writes, history requests, source reads or model wake')
  })
  await render()
  return { container, window, calls,
    refresh: async next => { current = next; await React.act(async () => observer.refresh()) },
    switchSession: async next => { current = next; observer = observe(next.sessionId); await render() },
  }
}
const named = (container, label) => { const node = container.querySelector('[aria-label="' + label + '"]'); assert(node, 'Missing ' + label); return node }
async function click(node) { await React.act(async () => node.click()) }
async function expand(node) { await React.act(async () => { node.open = true; node.dispatchEvent(new Event('toggle')) }) }

for (const seat of ['ObservedInputSummary', 'ObservedHeaderEntry', 'SettingsInspection', 'Details']) test(seat + ' has no lease or hand-reported progress fallback when unbound', async t => {
  const view = snapshot()
  view.records.taskReferences[0].value.progress = { status: 'blocked', blocker: { reason: 'obsolete reason' }, author, recordedAt: 3 }
  view.windows.T.used = 19
  const { container } = await mount(t, seat, view)
  assert.equal(container.querySelector('[data-input-entrance=T]'), null)
  assert.doesNotMatch(container.textContent, /T 19|obsolete reason|任务标记|待放位|宿主回执/)
})

const english = { getSnapshot: () => ({ active: 'en' }), subscribe: () => () => {}, resolveText: text => text.en }
for (const en of [false, true]) test(`Team Lead sees the tool-only delivery route, not an unbound GUI (${en ? 'en' : 'zh'})`, async t => {
  const view = snapshot()
  view.instance.ownerSessionId = view.sessionId
  view.team = { role: 'lead', used: 0, members: [], omittedMembers: 0 }
  view.records.summary.decisionSource = 'unbound'
  const { container } = await mount(t, 'Details', view, en ? english : undefined)
  assert.match(container.textContent, en
    ? /Team Lead.*enable “Team”.*workflows_mapping tool.*delivery only.*GUI.*ordinary main sessions/
    : /Team Lead.*开启「团队协作」.*workflows_mapping 工具绑定交付文档.*界面.*仅普通主会话/)
  assert.doesNotMatch(container.textContent, /交付文档未绑定|No delivery document bound/)
})

for (const seat of ['SettingsInspection', 'Details']) for (const en of [false, true]) {
  test(`${seat} explains why zero visible references need not mean no history (${en ? 'en' : 'zh'})`, async t => {
    const view = mappedView()
    // The host omits old references with a handle reserved by the delivery mapping.
    view.records.taskReferences = []
    view.records.summary.totalTaskReferences = 0
    const f = await mount(t, seat, view, en ? english : undefined)
    const history = named(f.container, en ? 'Historical task references' : '历史任务引用')
    assert.match(history.textContent, en
      ? /Historical task references 0.*currently visible.*delivery mapping.*same group and local handle.*may still exist.*authorized coordinator.*Session history.*task-reference/i
      : /历史任务引用 0.*当前可见.*交付映射.*同组同句柄.*未展示不等于不存在.*获权协调者.*会话历史.*task-reference/)
    assert.equal(history.querySelector('details'), null)

    delete view.deliveryMap
    view.policy.workspaceVerified = true
    view.policy.features = { windows: { requested: true }, ticketProgress: { status: 'configured' } }
    view.records.taskReferences = [{ ...reference('T9'), workflowId: 'lab' }]
    view.records.summary.totalTaskReferences = 1
    await f.refresh(view)
    assert.match(f.container.textContent, en ? /No delivery document bound/ : /交付文档未绑定/)
    const unbound = named(f.container, en ? 'Historical task references' : '历史任务引用')
    assert.match(unbound.textContent, en
      ? /Historical task references 1.*currently visible.*Session history.*task-reference.*Instance scope.*External task reference/
      : /历史任务引用 1.*当前可见.*会话历史.*task-reference.*当前实例统计.*External task reference/)
    assert.doesNotMatch(unbound.textContent, /交付映射|delivery mapping/i)
  })
}

for (const seat of ['SettingsInspection', 'Details']) test(seat + ' separates read-only history from the document without assuming an unknown binding is absent', async t => {
  const view = mappedView()
  const f = await mount(t, seat, view)
  const current = named(f.container, '映射的任务引用')
  assert.match(current.textContent, /Fall\/K.*Design/)
  assert.doesNotMatch(current.textContent, /External task reference/)
  const history = named(f.container, '历史任务引用')
  assert.match(history.textContent, /历史任务引用 1.*只读.*External task reference/)
  assert.doesNotMatch(history.textContent, /Design|T 1\/2/)
  delete view.deliveryMap
  await f.refresh(view)
  assert.doesNotMatch(f.container.textContent, /显式登记|Design|T 1\/2/)
  assert.match(f.container.textContent, /无法确认交付文档绑定.*历史任务引用 1.*只读.*External task reference/)
})

test('settings reads task reference source identity, locator and authored provenance without business status', async t => {
  const { container } = await mount(t, 'SettingsInspection')
  const references = named(container, '历史任务引用')
  assert.match(references.textContent, /任务引用 1/)
  assert.doesNotMatch(references.textContent, /旧票/)
  assert.match(references.textContent, /External task reference/)
  const item = references.querySelector('details')
  assert(item && !item.open, 'reference body uses native collapsed details')
  await expand(item)
  assert.match(item.textContent, /tracker.example.*demo.*42/)
  assert(item.textContent.includes('https://tracker.example/demo/42'))
  assert.match(item.textContent, /作者报告.*未核验/)
  assert.match(item.textContent, /未观察源状态/)
  assert.match(item.textContent, /reference-author/)
  assert.doesNotMatch(item.textContent, /未报告状态|disposition|statuses|源当前/)
  assert.equal(references.querySelectorAll('input,textarea,select,a').length, 0, 'source locator is text, not an automatic navigation/fetch or editing form')
})

test('sidebar preserves all declared source kinds and separates legacy business reports from references', async t => {
  const view = snapshot()
  const repository = reference('repository-ref', { kind: 'repository', repositoryAnchor: 'authored-repository', relativePath: 'tasks/plan.md', anchor: 'scope' })
  repository.value.label = 'Repository scope'
  repository.value.locator = 'tasks/plan.md#scope'
  const unverified = reference('unverified-ref', { kind: 'unverified' })
  delete unverified.value.label
  unverified.value.locator = 'javascript:never-execute()'
  view.records.taskReferences.push(repository, unverified)
  view.records.summary.totalTaskReferences = 3
  view.records.summary.totalTickets = 1
  view.records.tickets.push({ workflowId: 'work', localTicketId: 'old', revision: 2, value: { title: 'Preserved legacy', statuses: {}, summary: 'Historical authored body', disposition: 'delivered' }, history: [] })
  const { container } = await mount(t, 'Details', view)
  const references = named(container, '历史任务引用')
  assert.match(references.textContent, /任务引用 3/)
  assert.match(references.textContent, /Repository scope/)
  assert.match(references.textContent, /authored-repository.*tasks\/plan.md.*scope/)
  assert.match(references.textContent, /未核验来源（unverified）/)
  assert(references.textContent.includes('javascript:never-execute()'))
  assert.doesNotMatch(references.textContent, /Historical authored body|delivered|未报告状态/)
  assert.doesNotMatch(container.textContent, /Preserved legacy|Historical authored body/)
  assert.equal(references.querySelectorAll('a,input,textarea,select').length, 0)
})

test('current reference provenance is read directly without guessing from a missing retained history', async t => {
  const view = snapshot(), row = view.records.taskReferences[0]
  delete row.history
  row.provenance = { author: { ...author, principalId: 'current-reference-author' }, recordedAt: 1234, references: ['current proof'] }
  const { container } = await mount(t, 'SettingsInspection', view)
  const item = named(container, '历史任务引用').querySelector('details')
  await expand(item)
  assert.match(item.textContent, /current-reference-author/)
  assert.equal(item.querySelector('time').dateTime, '1970-01-01T00:00:01.234Z')
  assert.doesNotMatch(item.textContent, /作者与报告时间未知|首次登记|创建时间/)
})

test('long authored label and locator remain complete selectable text in native keyboard disclosures', async t => {
  const view = snapshot(), row = view.records.taskReferences[0]
  row.value.label = '长任务标签'.repeat(220)
  row.value.locator = 'data:text/html,<img src=https://do-not-fetch.invalid onerror=alert(1)>' + '很长位置'.repeat(220)
  const f = await mount(t, 'SettingsInspection', view)
  const item = named(f.container, '历史任务引用').querySelector('details'), summary = item.querySelector('summary')
  summary.focus()
  assert.equal(summary.textContent, '组 work · 本地句柄 source-ref · ' + row.value.label, 'no loss in long labels')
  await expand(item)
  assert(item.textContent.includes(row.value.locator), 'complete locator remains selectable')
  assert.equal(item.style.overflowWrap, 'anywhere')
  assert.equal(Number.parseFloat(item.style.minWidth), 0)
  assert.equal(item.querySelectorAll('img,iframe,script,a,input,textarea').length, 0, 'untrusted HTML and schemes remain inert text')
  const next = structuredClone(view); next.records.businessRevision++
  await f.refresh(next)
  assert.equal(f.window.document.activeElement, summary, 'refresh never steals native keyboard focus')
  assert.equal(item.open, true)
})

test('header treats reference totals as unknown when records coverage is restricted despite a stale body', async t => {
  const view = snapshot()
  view.records.summary.totalTaskReferences = 99
  view.health.push({ scope: 'records', status: 'restricted', reason: 'scope revoked' })
  const { container } = await mount(t, 'ObservedHeaderEntry', view)
  assert.match(container.textContent, /裁决来源未知/)
  assert.doesNotMatch(container.textContent, /任务引用 99/)
})

for (const entry of ['SettingsInspection', 'Details']) {
  test(entry + ' distinguishes unsupported/absent read capability from a definite zero reference inventory', async t => {
    const old = snapshot(); delete old.records.capabilities; old.records.summary.totalTaskReferences = 0
    const f = await mount(t, entry, old)
    assert.match(f.container.textContent, /任务引用 未知/)
    assert.doesNotMatch(f.container.textContent, /External task reference|任务引用 0/)
    const unsupported = snapshot(); unsupported.records.capabilities.taskReferences = false
    await f.refresh(unsupported)
    assert.match(f.container.textContent, /任务引用 未知/)
    assert.doesNotMatch(f.container.textContent, /External task reference/)
    const incomplete = mappedView(); delete incomplete.records.taskReferences; incomplete.records.summary.totalTaskReferences = 0
    await f.refresh(incomplete)
    assert.match(named(f.container, '映射的任务引用').textContent, /T 1\/2.*Fall\/K.*Design/)
    assert.match(named(f.container, '历史任务引用').textContent, /历史任务引用 未知/)
    const zero = snapshot(); zero.records.taskReferences = []; zero.records.summary.totalTaskReferences = 0
    await f.refresh(zero)
    assert.match(f.container.textContent, /任务引用 0/)
    assert.doesNotMatch(f.container.textContent, /任务引用 未知|External task reference/)
  })
}

test('unmapping a delivery document closes T immediately and never revives a stale body', async t => {
  const f = await mount(t, 'ObservedInputSummary', mappedView())
  await click(named(f.container, '查看 T 进行中节点'))
  assert.match(f.container.textContent, /Design/)
  await f.refresh(snapshot())
  assert.doesNotMatch(f.container.textContent, /Design|T 1|待放位/)
  assert.equal(f.container.querySelector('[data-input-entrance=T]'), null)
})

for (const change of ['instance', 'caller', 'scope', 'grant', 'session']) {
  test('settings reference reading fences old bodies and disclosure state after ' + change, async t => {
    const f = await mount(t, 'SettingsInspection')
    await expand(named(f.container, '历史任务引用').querySelector('details'))
    const next = snapshot()
    next.records.taskReferences[0].value.label = 'New authorized body'
    if (change === 'instance') { next.instance.instrumentInstanceId = 'next-instance'; next.records.instance = next.windows.instance = next.instance }
    if (change === 'caller') next.caller.principalId = 'new-operator'
    if (change === 'scope') next.records.scope = { kind: 'assigned', workflowId: 'work', ticketIds: ['source-ref'] }
    if (change === 'grant') next.policyGrants.revision++
    if (change === 'session') { next.sessionId = 'new-session'; await f.switchSession(next) } else await f.refresh(next)
    const references = named(f.container, '历史任务引用')
    assert.doesNotMatch(references.textContent, /External task reference/)
    assert.match(references.textContent, /New authorized body/)
    assert.equal(references.querySelector('details').open, false, 'identity change resets prior disclosure')
  })
}

function mappedView(known = true) {
  const view = snapshot()
  view.instance.ownerSessionId = view.sessionId
  view.windows.T.used = 0
  view.windows.tickets = []
  view.deliveryMap = { configuration: 1, used: known ? 1 : null, capacity: 2,
    progress: known ? { completed: 1, inProgress: 1, blocked: 0 } : null,
    sources: [{ source: 'plans/Fall/delivery.md', batch: 'Fall', revision: 4, status: known ? 'current' : 'stale', readAt: 1700000000000 }],
    rows: known ? [{ batch: 'Fall', node: 'K', localTicketId: 'T9', workflowId: 'lab', title: 'Design', status: 'inProgress', stage: 'accepted', owner: 'Ari', reason: null },
      { batch: 'Fall', node: 'N', localTicketId: 'Fall/N', workflowId: 'lab', title: 'Write', status: 'completed', stage: 'returned', owner: 'Lee', reason: null }] : [] }
  return view
}

test('colored progress labels open just the matching nodes and explain a block separately from T', async t => {
  const view = mappedView()
  const map = view.deliveryMap
  map.progress.blocked = 1
  map.rows.push({ ...map.rows[0], node: 'B', title: 'Print', localTicketId: 'T10', owner: 'Kai',
    status: 'blocked', stage: 'superseded', reason: 'Waiting for paper' })
  const { container, refresh } = await mount(t, 'ObservedInputSummary', view)
  const overview = named(container, '常驻协作提醒')
  const button = label => [...overview.querySelectorAll('button')].find(b => b.textContent === label)
  assert.deepEqual([...overview.querySelectorAll('[data-node-status]')].map(b => b.textContent), ['阻塞 1', '完成 1'])
  for (const [label, title, expected] of [['完成 1', '已完成节点', 'Write'], ['T 1/2', '进行中节点', 'Design'], ['阻塞 1', '阻塞节点', 'Print']]) {
    const entry = button(label)
    assert(entry, 'expected the text itself to be actionable: ' + label)
    assert(!entry.closest('summary'), 'opening a status must not toggle source details')
    await click(entry)
    const region = named(container, title)
    assert.equal(entry.getAttribute('aria-expanded'), 'true')
    assert.equal(entry.getAttribute('aria-controls'), region.id)
    assert.match(region.querySelector('h3').textContent, new RegExp(title + '.*1'))
    assert.equal(region.querySelectorAll('article').length, 1)
    assert.match(region.querySelector('article h5').textContent, new RegExp(expected))
    assert(!overview.querySelector('[data-wf-sources]'), 'status does not expand document details')
  }
  const blocked = named(container, '阻塞节点')
  assert.match(blocked.textContent, /Fall\/B.*负责人 Kai.*阻塞原因.*Waiting for paper/s)
  assert.doesNotMatch(blocked.textContent, /Fall\/N|Fall\/K|未映射/)
  assert.equal(overview.querySelectorAll('[data-input-entrance=T]').length, 1)
  await click(overview.querySelector('[data-wf-source]'))
  assert.equal(named(overview, '查看 T 进行中节点').textContent, 'T 1/2')
  assert.doesNotMatch(overview.textContent, /含 1 个阻塞保位/)
  await click(overview.querySelector('[data-wf-source]'))
  await refresh(mappedView())
  assert.match(named(container, '阻塞节点').textContent, /当前没有阻塞节点/)
  assert(!button('阻塞 0'))
  await refresh(mappedView(false))
  assert.match(named(container, '阻塞节点').textContent, /进度未知/)
  assert.doesNotMatch(container.textContent, /Waiting for paper|当前没有阻塞节点/)
  const close = named(container, '关闭详情'); close.focus(); await click(close)
  assert(container.ownerDocument.activeElement === overview.querySelector('[data-wf-source]'))
})

test('T is the only active work entry and retains source and node details', async t => {
  const { container } = await mount(t, 'ObservedInputSummary', mappedView())
  const overview = named(container, '常驻协作提醒')
  assert.equal(overview.querySelectorAll('[data-input-entrance=T]').length, 1)
  assert.match(overview.textContent, /S 0\/4.*T 1\/2.*完成 1.*共 2 个节点/)
  assert.deepEqual([...overview.querySelectorAll('button')].map(b => b.textContent || b.getAttribute('aria-label')),
    ['裁决设置', '交付文档：Fall / delivery.md', 'S 0/4', 'T 1/2', '完成 1'])
  assert.doesNotMatch(overview.textContent, /Fall|delivery[.]md|阻塞 0|文档节点|其他引用|旧票|业务报告|直接 0|更深 0/)
  assert.equal(overview.querySelectorAll('progress, [role=progressbar], [data-wf-track]').length, 0, 'no separate progress bar')
  assert.equal(named(overview, '查看 S 在跑子代理').textContent, 'S 0/4')
  const source = overview.querySelector('[data-wf-source]')
  assert.equal(source.textContent, '')
  assert(source.querySelector('svg'))
  assert.match(source.getAttribute('aria-label'), /Fall.*delivery[.]md/)
  await click(source)
  const toggle = named(container, '查看 T 进行中节点')
  assert.equal(toggle.textContent, 'T 1/2')
  const description = toggle.getAttribute('aria-description')
  assert.match(description, /仅统计进行中节点.*占用 1.*参考值 2.*阻塞 0.*未开始 0.*已完成 1.*不计入 T.*交付文档/)
  assert.doesNotMatch(overview.textContent, /阻塞保位/)
  assert(!overview.querySelector('[data-node-status=inProgress]'))
  await click(toggle)
  const details = named(container, '进行中节点')
  assert(details.textContent.includes(description))
  assert.match(details.textContent, /plans\/Fall\/delivery.md/)
  const node = details.querySelector('article')
  assert.match(node.querySelector('h5').textContent, /Fall\/K.*Design/)
  assert.match(node.textContent, /负责人 Ari.*accepted/s)
  assert.match(node.querySelector('details').textContent, /lab · T9/)
  assert.doesNotMatch(details.textContent, /Fall\/N/)
})

test('unknown progress does not disable a current document when another source is stale', async t => {
  const view = mappedView(false)
  view.deliveryMap.sources.push({ batch: 'Winter', source: 'plans/Winter/delivery.md', revision: 7, readAt: 1700000000000, status: 'current' })
  const { container } = await mount(t, 'ObservedInputSummary', view)
  await click(container.querySelector('[data-wf-source]'))
  assert.match(container.textContent, /进度未知/)
  assert.deepEqual([...container.querySelectorAll('[data-wf-path]')].map(node => node.textContent), ['plans/Winter/delivery.md'])
})

test('unknown delivery coverage cannot show an empty host window as unused', async t => {
  const { container } = await mount(t, 'ObservedInputSummary', mappedView(false))
  await click(container.querySelector('[data-wf-source]'))
  const toggle = named(container, '查看 T 进行中节点')
  assert.match(container.textContent, /进度未知/)
  assert.equal(container.querySelector('[data-node-status]'), null)
  assert.match(toggle.textContent, /T 未知/)
  assert.match(toggle.getAttribute('aria-description'), /占用未知.*参考值 2/)
  await click(toggle)
  assert.match(named(container, '进行中节点').textContent, /过期/)
})

test('a blank session reads mapped nodes without identities and loses progress when the source expires', async t => {
  const view = mappedView()
  Object.assign(view.records, { workflows: [], taskReferences: [], focusedWorkflowId: null })
  view.records.summary.totalTaskReferences = 0
  const f = await mount(t, 'Details', view)
  const tasks = () => named(f.container, '映射的任务引用')
  assert.match(tasks().textContent, /全部 2 个节点.*T 1\/2.*Fall\/K.*Design.*Fall\/N.*Write/)
  view.deliveryMap = mappedView(false).deliveryMap
  await f.refresh(view)
  assert.match(tasks().textContent, /覆盖未知.*T 未知.*进度未知/)
  assert.doesNotMatch(tasks().textContent, /Design|Write|T 0|全部 0 个节点/)
})

test('task references show all document rows and ignore obsolete host receipts, without conflating the totals', async t => {
  const view = mappedView()
  const [example, returned] = view.deliveryMap.rows
  view.deliveryMap.rows = [...Array.from({ length: 8 }, (_, i) => ({ ...example, node: `D0${i + 1}`, localTicketId: `H${i + 1}` })), returned]
  view.deliveryMap.used = 8; view.deliveryMap.progress.inProgress = 8
  const { container } = await mount(t, 'SettingsInspection', view)
  const task = named(container, '映射的任务引用')
  assert.match(task.textContent, /文档任务引用.*全部 9 个节点/)
  assert.match(task.textContent, /Fall\/N.*Write.*returned/s)
  assert.equal(task.querySelectorAll('article').length, 9)
  assert.doesNotMatch(task.textContent, /宿主占位|回执/)
  assert.doesNotMatch(task.textContent, /空位|可派 8/)
})

test('a partial migration ignores manual progress, without inflating T', async t => {
  const view = mappedView()
  view.records.taskReferences[0].value.progress = { status: 'in-progress', author, recordedAt: 2 }
  const [sample] = view.deliveryMap.rows
  view.deliveryMap.rows = Array.from({ length: 7 }, (_, i) => ({ ...sample, node: `D${i}`, localTicketId: `H${i}` }))
  view.deliveryMap.used = 7; view.deliveryMap.progress = { inProgress: 7, completed: 0, blocked: 0 }
  const { container } = await mount(t, 'SettingsInspection', view)
  assert.match(named(container, '映射的任务引用').textContent, /T 7\/2/)
  assert.doesNotMatch(container.textContent, /任务标记|未对上宿主占位|未映射的在办报告/)
})

test('verified return excludes the node despite a historical host lease', async t => {
  const view = mappedView()
  view.windows.tickets = [{ workflowId: 'lab', localTicketId: 'Fall/N', generation: 3, held: true }]
  view.windowReadAt = 1700000005000
  const { container } = await mount(t, 'ObservedInputSummary', view)
  await click(container.querySelector('[data-wf-source]'))
  await click(named(container, '查看 T 进行中节点'))
  const region = named(container, '进行中节点')
  assert.match(region.textContent, /T 1\/2/)
  assert.doesNotMatch(region.textContent, /Fall\/N|待放位|宿主|3 代/)
  assert.equal(region.querySelector('[data-host-read-at]'), null)
})
