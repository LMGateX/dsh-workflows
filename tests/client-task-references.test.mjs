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

test('T distinguishes identical titles and external ids by group, full local handle and generation', async t => {
  const view = snapshot()
  const ids = ['B07/D20', 'B08/D20', 'B07/D21']
  view.records.taskReferences = ids.map((id, index) => reference(id, { kind: 'external', instance: 'tracker.example', project: 'catalog-' + index, taskId: '42' }))
  view.records.summary.totalTaskReferences = 3
  view.windows.tickets = ids.map((localTicketId, i) => ({ workflowId: 'work', localTicketId, generation: i + 1, held: true }))
  view.windows.T.used = 3
  const { container } = await mount(t, 'ObservedInputSummary', view)
  await click(named(container, '查看 T 任务占位'))
  const rows = named(container, 'T 任务占位详情').querySelectorAll('article')
  assert.deepEqual([...rows].map(row => row.querySelector('strong').textContent), [
    '组 work · 本地句柄 B07/D20 · T 第 1 代',
    '组 work · 本地句柄 B08/D20 · T 第 2 代',
    '组 work · 本地句柄 B07/D21 · T 第 3 代',
  ])
  for (const row of rows) assert.match(row.querySelector('p').textContent, /External task reference.*外部任务：42/)
})

test('English task occupancy labels expose the same handle with an unverified source', async t => {
  const view = snapshot()
  view.records.taskReferences[0].value.source = { kind: 'unverified' }
  const locale = { resolveText: ({ en }) => en, subscribe: () => () => {}, getSnapshot: () => ({ active: 'en' }) }
  const { container } = await mount(t, 'ObservedInputSummary', view, locale)
  await click(named(container, 'View T task occupancy'))
  const row = named(container, 'T task occupancy details').querySelector('article')
  assert.equal(row.querySelector('strong').textContent, 'Group work · Local handle source-ref · T generation 1')
  assert.match(row.textContent, /Source: authored, unverified.*Unverified source/)
})

test('settings reads task reference source identity, locator and authored provenance without business status', async t => {
  const { container } = await mount(t, 'SettingsInspection')
  const references = named(container, '任务引用')
  assert.match(references.textContent, /任务引用 1/)
  assert.match(references.textContent, /旧票 0/)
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

test('input summary separates reference counts and legacy reports while T and decisions resolve both handle kinds', async t => {
  const view = snapshot()
  view.records.summary.totalTickets = 1
  view.records.summary.pendingDecisionCount = view.records.summary.pendingUserDecisionCount = 1
  view.records.tickets = [{ workflowId: 'work', localTicketId: 'legacy', revision: 2, value: { title: 'Legacy delivery report', statuses: { phase: ['review'] }, disposition: 'authored delivery' }, history: [] }]
  view.records.workflows[0].value.axes = [{ axisKey: 'phase', label: 'Legacy phase', counting: 'exclusive', statuses: [{ statusKey: 'review', label: 'Under review' }] }]
  view.records.summary.statusCounts = [{ workflowId: 'work', axisKey: 'phase', label: 'Legacy phase', counting: 'exclusive', unreported: 0, statuses: [{ statusKey: 'review', label: 'Under review', count: 1 }] }]
  view.records.decisions = [{ workflowId: 'work', decisionId: 'choice', revision: 3, value: { question: 'Choose next scope', status: 'question', pending: true, addressee: { kind: 'user' }, ticketIds: ['source-ref', 'legacy'] }, history: [] }]
  view.windows.T.used = 2
  view.windows.tickets.push({ workflowId: 'work', localTicketId: 'legacy', held: true, generation: 1 })
  const { container } = await mount(t, 'ObservedInputSummary', view)
  const summary = named(container, '常驻协作提醒')
  assert.match(summary.textContent, /任务引用 1.*独立记录 1/)
  await click(named(container, '查看 T 任务占位'))
  const T = named(container, 'T 任务占位详情')
  const rows = [...T.querySelectorAll('article')]
  const ref = rows.find(row => row.textContent.includes('组 work · 本地句柄 source-ref'))
  const legacy = rows.find(row => row.textContent.includes('组 work · 本地句柄 legacy'))
  assert(ref && legacy)
  assert.match(ref.textContent, /External task reference/)
  assert.match(ref.textContent, /作者报告.*未核验.*未观察源状态/)
  assert.doesNotMatch(ref.textContent, /未报告|票标题\/状态|Under review|authored delivery/)
  assert.match(legacy.textContent, /Legacy delivery report/)
  assert.match(legacy.textContent, /Legacy phase：Under review/)
  await click(named(container, '查看待你裁决事项'))
  const pending = named(container, '待你裁决详情')
  await expand(pending.querySelector('[data-decision-item]'))
  assert.match(pending.textContent, /关联任务.*组 work · 本地句柄 source-ref.*External task reference.*组 work · 本地句柄 legacy.*Legacy delivery report/)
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
  const references = named(container, '任务引用')
  assert.match(references.textContent, /任务引用 3.*旧票 1/)
  assert.match(references.textContent, /Repository scope/)
  assert.match(references.textContent, /authored-repository.*tasks\/plan.md.*scope/)
  assert.match(references.textContent, /未核验来源（unverified）/)
  assert(references.textContent.includes('javascript:never-execute()'))
  assert.doesNotMatch(references.textContent, /Historical authored body|delivered|未报告状态/)
  assert.match(container.textContent, /Preserved legacy/)
  assert.match(container.textContent, /Historical authored body/)
  assert.equal(references.querySelectorAll('a,input,textarea,select').length, 0)
})

test('header shows separately counted task references without inventing a reference business status', async t => {
  const { container } = await mount(t, 'ObservedHeaderEntry')
  assert.match(container.textContent, /任务引用 1.*旧票 0/)
  assert.doesNotMatch(container.textContent, /未报告状态|完成率/)
})

test('old endpoint lacking explicit capability is unknown, still reads legacy T, and never guesses a reference as a business ticket', async t => {
  const view = snapshot()
  delete view.records.capabilities
  view.records.summary.totalTaskReferences = 0 // An unnegotiated zero is not authoritative.
  view.records.tickets = [{ workflowId: 'work', localTicketId: 'old', revision: 2, value: { title: 'Old endpoint report', statuses: {} }, history: [] }]
  view.records.summary.totalTickets = 1
  view.windows.tickets.push({ workflowId: 'work', localTicketId: 'old', held: true, generation: 1 })
  const { container } = await mount(t, 'ObservedInputSummary', view)
  assert.match(named(container, '常驻协作提醒').textContent, /任务引用 未知.*独立记录 1/)
  await click(named(container, '查看 T 任务占位'))
  const T = named(container, 'T 任务占位详情')
  assert.match(T.textContent, /任务引用读取能力未知或不支持/)
  assert.match(T.textContent, /Old endpoint report/)
  assert.match(T.textContent, /组 work · 本地句柄 source-ref/)
  assert.doesNotMatch(T.textContent, /External task reference|任务引用 0/)
})

test('reference-only group with empty axes appears without demanding legacy status definitions', async t => {
  const { container } = await mount(t, 'ObservedInputSummary')
  const workflows = named(container, '工作流进度')
  assert.match(workflows.textContent, /work · 任务引用 1/)
  assert.doesNotMatch(workflows.textContent, /独立记录 0|旧票|业务报告/)
  assert.doesNotMatch(workflows.textContent, /未报告|暂无票|状态/)
})

test('current reference provenance is read directly without guessing from a missing retained history', async t => {
  const view = snapshot(), row = view.records.taskReferences[0]
  delete row.history
  row.provenance = { author: { ...author, principalId: 'current-reference-author' }, recordedAt: 1234, references: ['current proof'] }
  const { container } = await mount(t, 'SettingsInspection', view)
  const item = named(container, '任务引用').querySelector('details')
  await expand(item)
  assert.match(item.textContent, /current-reference-author/)
  assert.equal(item.querySelector('time').dateTime, '1970-01-01T00:00:01.234Z')
  assert.doesNotMatch(item.textContent, /作者与报告时间未知|首次登记|创建时间/)
})

test('long authored label and locator remain complete selectable text in native keyboard disclosures', async t => {
  const view = snapshot(), row = view.records.taskReferences[0]
  row.value.label = '长任务标签'.repeat(220)
  row.value.locator = 'data:text/html,<img src=https://do-not-fetch.invalid onerror=alert(1)>' + '很长位置'.repeat(220)
  const f = await mount(t, 'ObservedInputSummary', view)
  const button = named(f.container, '查看 T 任务占位')
  assert.equal(button.tagName, 'BUTTON')
  assert.equal(button.tabIndex, 0, 'native Tab/Enter/Space semantics, not a simulated clickable div')
  button.focus()
  assert.equal(f.window.document.activeElement, button)
  await click(button)
  const T = named(f.container, 'T 任务占位详情')
  assert.equal(T.id, button.getAttribute('aria-controls'))
  const item = T.querySelector('article details'), summary = item.querySelector('summary')
  assert.equal(summary.textContent, '组 work · 本地句柄 source-ref · ' + row.value.label, 'no loss in long labels')
  await expand(item)
  assert(item.textContent.includes(row.value.locator), 'complete locator remains selectable')
  assert.equal(item.style.overflowWrap, 'anywhere')
  assert.equal(Number.parseFloat(item.style.minWidth), 0)
  assert.equal(item.querySelectorAll('img,iframe,script,a,input,textarea').length, 0, 'untrusted HTML and schemes remain inert text')
  const next = structuredClone(view); next.records.businessRevision++
  await f.refresh(next)
  assert.equal(f.window.document.activeElement, button, 'refresh never steals native keyboard focus')
  assert.equal(button.getAttribute('aria-expanded'), 'true')
  assert.equal(T.querySelector('article details').open, true)
  await click(named(f.container, '关闭详情'))
  assert.equal(button.getAttribute('aria-expanded'), 'false')
})

test('known zero and recovery refresh retain local selection without using list length as an authoritative count', async t => {
  const f = await mount(t, 'ObservedInputSummary')
  await click(named(f.container, '查看 T 任务占位'))
  const zero = snapshot()
  zero.records.taskReferences = []
  zero.records.summary.totalTaskReferences = 0
  zero.windows.tickets = []; zero.windows.T.used = 0
  await f.refresh(zero)
  assert.doesNotMatch(named(f.container, '常驻协作提醒').textContent, /任务引用 0|独立记录 0/)
  assert.equal(named(f.container, '查看 T 任务占位').textContent, 'T 0/4')
  assert.doesNotMatch(f.container.textContent, /External task reference/)
  assert.equal(named(f.container, '查看 T 任务占位').getAttribute('aria-expanded'), 'true')
  const recovered = snapshot()
  recovered.records.summary.totalTaskReferences = 9 // Counts come from summary, not the one returned row.
  await f.refresh(recovered)
  assert.match(named(f.container, '常驻协作提醒').textContent, /任务引用 9/)
  assert.match(named(f.container, 'T 任务占位详情').textContent, /External task reference/)
  const unavailable = snapshot(); unavailable.records = null; unavailable.health = [{ scope: 'records', status: 'unknown', reason: 'controlled read gap' }]
  await f.refresh(unavailable)
  assert.match(f.container.textContent, /节点进度未知/)
  assert.doesNotMatch(f.container.textContent, /External task reference/)
  await f.refresh(snapshot())
  assert.match(named(f.container, '常驻协作提醒').textContent, /任务引用 1/)
  assert.equal(named(f.container, '查看 T 任务占位').getAttribute('aria-expanded'), 'false', 'read recovery does not resurrect an invalidated selection')
})

test('header treats reference totals as unknown when records coverage is restricted despite a stale body', async t => {
  const view = snapshot()
  view.records.summary.totalTaskReferences = 99
  view.health.push({ scope: 'records', status: 'restricted', reason: 'scope revoked' })
  const { container } = await mount(t, 'ObservedHeaderEntry', view)
  assert.match(container.textContent, /任务引用 未知/)
  assert.doesNotMatch(container.textContent, /任务引用 99/)
})

for (const entry of ['SettingsInspection', 'Details', 'ObservedHeaderEntry']) {
  test(entry + ' distinguishes unsupported/absent read capability from a definite zero reference inventory', async t => {
    const old = snapshot(); delete old.records.capabilities; old.records.summary.totalTaskReferences = 0
    const f = await mount(t, entry, old)
    assert.match(f.container.textContent, /任务引用 未知/)
    assert.doesNotMatch(f.container.textContent, /External task reference|任务引用 0/)
    const unsupported = snapshot(); unsupported.records.capabilities.taskReferences = false
    await f.refresh(unsupported)
    assert.match(f.container.textContent, /任务引用 未知/)
    assert.doesNotMatch(f.container.textContent, /External task reference/)
    const zero = snapshot(); zero.records.taskReferences = []; zero.records.summary.totalTaskReferences = 0
    await f.refresh(zero)
    assert.match(f.container.textContent, /任务引用 0/)
    assert.doesNotMatch(f.container.textContent, /任务引用 未知|External task reference/)
  })
}

test('inline reference disclosure and body are dropped on live task authorization narrowing', async t => {
  const f = await mount(t, 'ObservedInputSummary')
  await click(named(f.container, '查看 T 任务占位'))
  await expand(named(f.container, 'T 任务占位详情').querySelector('article details'))
  const restricted = snapshot()
  restricted.records.scope = { kind: 'assigned', workflowId: 'work', ticketIds: [] }
  restricted.records.taskReferences = []; restricted.records.summary.totalTaskReferences = 0
  restricted.windows.tickets = []
  await f.refresh(restricted)
  assert.doesNotMatch(f.container.textContent, /External task reference|tracker.example/)
  assert.equal(named(f.container, '查看 T 任务占位').getAttribute('aria-expanded'), 'false')
  await click(named(f.container, '查看 T 任务占位'))
  assert.doesNotMatch(named(f.container, 'T 任务占位详情').textContent, /External task reference|tracker.example/)
})

for (const entry of ['SettingsInspection', 'Details']) {
  test(entry + ' window T region resolves held reference and legacy handles without borrowing labels elsewhere on the page', async t => {
    const view = snapshot()
    view.records.tickets = [{ workflowId: 'work', localTicketId: 'legacy-window', revision: 2,
      value: { title: 'Legacy window report', statuses: { phase: ['review'] } }, history: [] }]
    view.records.summary.totalTickets = 1
    view.records.workflows[0].value.axes = [{ axisKey: 'phase', label: 'Legacy phase', counting: 'exclusive', statuses: [{ statusKey: 'review', label: 'Under review' }] }]
    const released = reference('released-ref'); released.value.label = 'Released reference label'
    view.records.taskReferences.push(released); view.records.summary.totalTaskReferences = 2
    view.windows.T.used = 2
    view.windows.scope = { kind: 'assigned', workflowId: 'work', ticketIds: ['source-ref', 'legacy-window'] }
    view.windows.tickets.push({ workflowId: 'work', localTicketId: 'legacy-window', held: true, generation: 1 },
      { workflowId: 'work', localTicketId: 'released-ref', held: false, generation: 1 })
    const f = await mount(t, entry, view)
    const windowRegion = named(f.container, '窗口观测')
    const T = named(windowRegion, 'T 占位明细')
    assert.match(T.textContent, /实例总占用 T 2/)
    assert.match(T.textContent, /明细只是子集，不能从子集重算实例总数/)
    assert(T.textContent.includes('组 work · 本地句柄 source-ref'))
    assert.match(T.textContent, /任务引用.*External task reference/)
    assert(T.textContent.includes('组 work · 本地句柄 legacy-window'))
    assert.match(T.textContent, /旧票报告.*Legacy window report/)
    assert.doesNotMatch(T.textContent, /Released reference label|released-ref/)
    const ref = [...T.querySelectorAll('article')].find(row => row.textContent.includes('组 work · 本地句柄 source-ref'))
    const legacy = [...T.querySelectorAll('article')].find(row => row.textContent.includes('组 work · 本地句柄 legacy-window'))
    assert.match(ref.textContent, /作者报告.*未核验.*未观察源状态/)
    assert.doesNotMatch(ref.textContent, /未报告状态|Under review/)
    assert.match(legacy.textContent, /Legacy phase：Under review/)
    assert.match(windowRegion.textContent, /S 0.*直接 0.*更深 0/)
    assert([...windowRegion.querySelectorAll('pre')].some(node => node.textContent.includes('"runtimeKnowledge"')), 'original technical window facts remain available')
    const old = structuredClone(view); delete old.records.capabilities
    await f.refresh(old)
    const oldT = named(named(f.container, '窗口观测'), 'T 占位明细')
    assert.match(oldT.textContent, /任务引用读取能力未知或不支持/)
    assert.match(oldT.textContent, /Legacy window report/)
    assert.doesNotMatch(oldT.textContent, /External task reference/)
    const revoked = structuredClone(view)
    revoked.health.push({ scope: 'records', status: 'restricted', reason: 'controlled authorization narrowing' })
    await f.refresh(revoked)
    const restrictedT = named(named(f.container, '窗口观测'), 'T 占位明细')
    assert(restrictedT.textContent.includes('组 work · 本地句柄 source-ref'))
    assert.doesNotMatch(restrictedT.textContent, /External task reference|Legacy window report|Under review/)
  })
}

test('settings shared T owns long handle text wrapping instead of relying on sidebar or input ancestors', async t => {
  // The independent real browser measured T.scrollWidth=3120 at both 1440px and 390px.
  // Happy DOM does not measure layout: this regression checks the missing local CSS
  // inheritance and lossless text, not a counterfeit scrollWidth/viewport assertion.
  const view = snapshot(), row = view.records.taskReferences[0]
  const handle = 'unbroken-task-handle-'.repeat(6)
  row.localTicketId = handle
  row.value.label = 'UnbrokenReferenceLabel'.repeat(24)
  row.value.locator = 'https://tracker.invalid/' + 'longnavigation'.repeat(80)
  view.windows.tickets[0].localTicketId = handle
  view.records.tickets = [{ workflowId: 'work', localTicketId: 'legacy-' + handle, revision: 2,
    value: { title: 'UnbrokenLegacyTitle'.repeat(24), statuses: {} }, history: [] }]
  view.windows.tickets.push({ workflowId: 'work', localTicketId: 'legacy-' + handle, held: true, generation: 1 })
  const f = await mount(t, 'SettingsInspection', view)
  const T = named(named(f.container, '窗口观测'), 'T 占位明细')
  const body = T.querySelector(':scope > div')
  assert(body, 'shared T text body is mounted under its native heading')
  assert.equal(body.style.overflowWrap, 'anywhere', 'shared module itself owns wrapping without parent layout assumptions')
  assert.equal(Number.parseFloat(body.style.minWidth), 0)
  const articles = [...body.querySelectorAll('article')]
  assert.equal(articles.length, 2)
  assert(articles[0].textContent.includes(handle), 'full local handle remains visible alongside the external task id')
  assert(articles[0].querySelector('p').textContent.includes(row.value.source.taskId))
  assert(articles[0].querySelector('p').textContent.includes(row.value.label))
  assert(articles[1].querySelector('p').textContent.includes(view.records.tickets[0].value.title))
  await expand(articles[0].querySelector('details'))
  assert(articles[0].textContent.includes(row.value.locator), 'full navigation is still readable, never truncated')
  for (const node of [body, ...body.querySelectorAll('article, p')]) {
    assert.notEqual(node.style.overflow, 'hidden')
    assert.notEqual(node.style.overflowX, 'auto')
    assert.notEqual(node.style.overflowX, 'scroll')
    assert.notEqual(node.style.textOverflow, 'ellipsis')
    assert.notEqual(node.style.whiteSpace, 'nowrap')
  }
})

for (const change of ['instance', 'caller', 'scope', 'grant', 'session']) {
  test('settings reference reading fences old bodies and disclosure state after ' + change, async t => {
    const f = await mount(t, 'SettingsInspection')
    await expand(named(f.container, '任务引用').querySelector('details'))
    const next = snapshot()
    next.records.taskReferences[0].value.label = 'New authorized body'
    if (change === 'instance') { next.instance.instrumentInstanceId = 'next-instance'; next.records.instance = next.windows.instance = next.instance }
    if (change === 'caller') next.caller.principalId = 'new-operator'
    if (change === 'scope') next.records.scope = { kind: 'assigned', workflowId: 'work', ticketIds: ['source-ref'] }
    if (change === 'grant') next.policyGrants.revision++
    if (change === 'session') { next.sessionId = 'new-session'; await f.switchSession(next) } else await f.refresh(next)
    const references = named(f.container, '任务引用')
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
    rows: known ? [{ batch: 'Fall', node: 'K', localTicketId: 'T9', workflowId: 'lab', title: 'Design', status: 'inProgress', stage: 'accepted', held: true, owner: 'Ari', reason: null },
      { batch: 'Fall', node: 'N', localTicketId: 'Fall/N', workflowId: 'lab', title: 'Write', status: 'completed', stage: 'returned', held: false, owner: 'Lee', reason: null }] : [] }
  return view
}

test('colored progress labels open just the matching nodes and explain a block separately from T', async t => {
  const view = mappedView()
  const map = view.deliveryMap
  map.progress.blocked = 1; map.used = 2
  map.rows.push({ ...map.rows[0], node: 'B', title: 'Print', localTicketId: 'T10', owner: 'Kai',
    status: 'blocked', stage: 'superseded', reason: 'Waiting for paper' })
  const { container, refresh } = await mount(t, 'ObservedInputSummary', view)
  const overview = named(container, '常驻协作提醒')
  const button = label => [...overview.querySelectorAll('button')].find(b => b.textContent === label)
  assert.deepEqual([...overview.querySelectorAll('[data-node-status]')].map(b => b.textContent), ['进行中 1/2', '阻塞 1', '完成 1'])
  for (const [label, title, expected] of [['完成 1', '已完成节点', 'Write'], ['进行中 1/2', '进行中节点', 'Design'], ['阻塞 1', '阻塞节点', 'Print']]) {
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
  assert(!overview.querySelector('[data-input-entrance=T]'), 'no duplicate T')
  await click(overview.querySelector('[data-wf-source]'))
  assert.equal(named(overview, '查看 T 任务占位').textContent, 'T 2/2')
  assert.match(overview.textContent, /含 1 个阻塞保位/)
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

test('the visible T count shares the progress entry; document details retain the original occupancy', async t => {
  const { container } = await mount(t, 'ObservedInputSummary', mappedView())
  const overview = named(container, '常驻协作提醒')
  assert(!overview.querySelector('[data-input-entrance=T]'), 'no duplicate T')
  assert.match(overview.textContent, /S 0\/4.*进行中 1\/2.*完成 1.*共 2 个节点/)
  assert.deepEqual([...overview.querySelectorAll('button')].map(b => b.textContent || b.getAttribute('aria-label')),
    ['裁决设置', '交付文档：Fall / delivery.md', 'S 0/4', '进行中 1/2', '完成 1'])
  assert.doesNotMatch(overview.textContent, /Fall|delivery[.]md|阻塞 0|文档节点|其他引用|旧票|业务报告|直接 0|更深 0/)
  assert.equal(overview.querySelectorAll('progress, [role=progressbar], [data-wf-track]').length, 0, 'no separate progress bar')
  assert.equal(named(overview, '查看 S 在跑子代理').textContent, 'S 0/4')
  const source = overview.querySelector('[data-wf-source]')
  assert.equal(source.textContent, '')
  assert(source.querySelector('svg'))
  assert.match(source.getAttribute('aria-label'), /Fall.*delivery[.]md/)
  await click(source)
  const toggle = named(container, '查看 T 任务占位')
  assert.equal(toggle.textContent, 'T 1/2')
  assert.equal(toggle.getAttribute('aria-description'), 'T 1/2')
  assert.doesNotMatch(overview.textContent, /阻塞保位/)
  assert.equal(overview.querySelector('[data-node-status=inProgress]').style.color, toggle.style.color)
  await click(toggle)
  const details = named(container, 'T 任务占位详情')
  assert.match(details.textContent, /plans\/Fall\/delivery.md/)
  const node = details.querySelector('article')
  assert.match(node.querySelector('h5').textContent, /Fall\/K.*Design/)
  assert.match(node.textContent, /负责人 Ari.*accepted/s)
  assert.match(node.querySelector('details').textContent, /lab · T9.*未见宿主占位/s)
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
  const toggle = named(container, '查看 T 任务占位')
  assert.match(container.textContent, /进度未知/)
  assert.equal(container.querySelector('[data-node-status]'), null)
  assert.match(toggle.textContent, /T 未知/)
  assert.equal(toggle.getAttribute('aria-description'), 'T 未知')
  await click(toggle)
  assert.match(named(container, 'T 任务占位详情').textContent, /过期/)
})

test('task references show all document rows and identify every missing host receipt, without conflating the totals', async t => {
  const view = mappedView()
  const [example, returned] = view.deliveryMap.rows
  view.deliveryMap.rows = [...Array.from({ length: 8 }, (_, i) => ({ ...example, node: `D0${i + 1}`, localTicketId: `H${i + 1}` })), returned]
  view.deliveryMap.used = 8
  const { container } = await mount(t, 'SettingsInspection', view)
  const task = named(container, '映射的任务引用')
  assert.match(task.textContent, /文档任务引用.*全部 9 个节点/)
  assert.match(task.textContent, /Fall\/N.*Write.*returned/s)
  assert.equal(task.querySelectorAll('[data-host-match="missing"]').length, 8)
  assert.match(task.textContent, /8 项未对上宿主占位/)
  assert.doesNotMatch(task.textContent, /空位|可派 8/)
})

test('a partial migration lists other active handles for checking, without inflating T', async t => {
  const view = mappedView()
  view.records.taskReferences[0].value.progress = { status: 'in-progress', author, recordedAt: 2 }
  const [sample] = view.deliveryMap.rows
  view.deliveryMap.rows = Array.from({ length: 7 }, (_, i) => ({ ...sample, node: `D${i}`, localTicketId: `H${i}` }))
  view.deliveryMap.used = 7
  const { container } = await mount(t, 'SettingsInspection', view)
  for (const name of ['映射的任务引用', '文档占位']) {
    const section = named(container, name)
    assert.match(section.textContent, /T 7\/2/)
    assert.match(section.textContent, /7 项未对上宿主占位/)
    assert.match(section.textContent, /未映射.*work.*source-ref/s)
  }
})

test('return recorded but original lease still held is visible on T with host observation time', async t => {
  const view = mappedView()
  view.windows.tickets = [{ workflowId: 'lab', localTicketId: 'Fall/N', generation: 3, held: true }]
  view.windowReadAt = 1700000005000
  const { container } = await mount(t, 'ObservedInputSummary', view)
  await click(container.querySelector('[data-wf-source]'))
  await click(named(container, '查看 T 任务占位'))
  const region = named(container, '文档占位')
  assert.match(region.textContent, /T 1\/2/)
  assert.match(region.textContent, /Fall\/N.*待放位.*3 代/s)
  assert.equal(region.querySelector('[data-host-read-at]').getAttribute('datetime'), new Date(view.windowReadAt).toISOString())
})
