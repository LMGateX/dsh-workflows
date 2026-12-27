import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import * as React from 'react'
import { Window } from 'happy-dom'
import { buildClient } from '../scripts/build-client.mjs'
import { PRIMITIVES_ID, clientPrimitives } from './fixtures/client-primitives.mjs'

// Agreed seam: public built ObservedInputSummary + SessionObserver, real React/Happy DOM.
// No formatter-only proof, private state probes, live Profile or graphical-browser claims.
const built = process.env.DSH_CONTROLS_CLIENT_BUNDLE ? { code: await (await import('node:fs/promises')).readFile(process.env.DSH_CONTROLS_CLIENT_BUNDLE, 'utf8') } : await buildClient()
let registration
vm.runInThisContext('(function(window){' + built.code + '\n})')({ __ModuleLoader__: { load: value => { registration = value } } })
const primitives = clientPrimitives(React)
const client = registration.factory(name => {
  if (name === 'react') return React
  if (name === PRIMITIVES_ID) return primitives
  throw new Error('Unexpected runtime dependency ' + name)
})
const labels = { T: '查看 T 任务占位', S: '查看 S 在跑子代理', pending: '查看待你裁决事项', awaiting: '查看记录核对' }
const regions = { T: 'T 任务占位详情', S: 'S 在跑详情', pending: '待你裁决详情', awaiting: '记录核对详情' }
const author = { kind: 'user', principalId: 'user:test', sessionId: null }
function snapshot() {
  const instance = { instrumentInstanceId: 'inline-instance', ownerSessionId: 'inline-owner', controlWorkspaceId: 'inline-workspace' }
  return { sessionId: 'inline-session', instance, caller: author, policyGrants: { schemaVersion: 1, revision: 0, grants: [] },
    policy: { controlWorkspaceId: instance.controlWorkspaceId, extensionEnabled: true, workspaceEnabled: true, collaborationEnabled: true, features: {},
      windows: { ticketWindowSize: 8, runningSubagentLimit: 100 },
      display: { header: true, inputSummary: true, rightPanel: true, sessionList: false, timeline: true } },
    records: { instance, scope: { kind: 'coordinator' }, businessRevision: 7, viewerRevision: 0, workflows: [], tickets: [], decisions: [], decisionViews: [],
      summary: { countingScope: 'instance', totalTickets: 0, statusCounts: [], pendingDecisionCount: 5,
        pendingUserDecisionCount: 3, pendingForPrincipalCount: 3, awaitingImplementationCount: 2 } },
    windows: { instance, revision: 3, configurationRevision: 1, capability: 'cooperative', scope: { kind: 'coordinator' }, status: 'ready', reason: null,
      runtimeKnowledge: { known: true, reason: null, runtimeId: 'inline-runtime' },
      T: { capacity: 8, used: 2, available: 6, gap: 6, overage: 0, overcommitted: false },
      S: { capacity: 100, used: 70, available: 30, gap: 30, overage: 0, overcommitted: false, countKnown: true, countReason: null,
        byState: { reserved: 0, accepted: 0, scheduled: 0, running: 1, stopping: 0, unknown: 0 },
        depth: { direct: 2, deeper: 68, unknown: 0, levels: { '1': 2, '2': 68 } } }, tickets: [], executions: [] },
    nativeExecutions: [], resources: [], capabilities: [], health: [] }
}
async function mount(t, initial = snapshot(), workflowLocale) {
  const window = new Window({ url: 'http://localhost/', settings: { disableCSSFileLoading: true, disableJavaScriptFileLoading: true } })
  const globals = { window, document: window.document, navigator: window.navigator, HTMLElement: window.HTMLElement,
    HTMLInputElement: window.HTMLInputElement, Node: window.Node, Event: window.Event, MouseEvent: window.MouseEvent, IS_REACT_ACT_ENVIRONMENT: true }
  const previous = new Map(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]))
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
  const warnings = [], originalError = console.error, originalWarn = console.warn
  console.error = console.warn = (...args) => warnings.push(args.map(String).join(' '))
  let current = initial, fail = false
  const observers = []
  const observe = sessionId => {
    const observer = new client.SessionObserver(sessionId, async () => {
      if (fail) throw new Error('controlled unreadable snapshot')
      return { ok: true, value: structuredClone(current) }
    }, 0)
    observers.push(observer)
    return observer
  }
  let observer = observe(initial.sessionId)
  const sideEffects = []
  const remote = new Proxy({}, { get: (_target, method) => (...args) => { sideEffects.push({ method, args }); assert.fail('inline viewing must not invoke Remote writes/history/model wake: ' + String(method)) } })
  const openDetails = () => { sideEffects.push('openDetails'); assert.fail('inline viewing must not open the sidebar') }
  const { createRoot } = await import('react-dom/client')
  const container = window.document.createElement('div'); window.document.body.append(container)
  const root = createRoot(container)
  const render = async (sessionId = current.sessionId) => React.act(async () => root.render(React.createElement(client.ObservedInputSummary, { sessionId, observer, openDetails, remote, workflowLocale })))
  t.after(async () => {
    try { await React.act(async () => root.unmount()); for (const row of observers) row.dispose(); await window.happyDOM.close() }
    finally {
      console.error = originalError; console.warn = originalWarn
      for (const [key, descriptor] of previous) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key] }
    }
    assert.deepEqual(warnings, [], 'real React must render without warnings/errors')
    assert.deepEqual(sideEffects, [], 'read-only inspection has no writes, history requests, model wake or automatic sidebar effects')
  })
  await render()
  return { container, window, root, render,
    refresh: async next => { current = next; fail = false; await React.act(async () => observer.refresh()) },
    unreadable: async () => { fail = true; await React.act(async () => observer.refresh()) },
    switchSession: async next => { current = next; observer = observe(next.sessionId); await render() },
  }
}
function named(container, name) {
  const found = container.querySelector('[aria-label="' + name + '"]')
  assert(found, 'missing accessible element: ' + name)
  return found
}
function entry(container, kind) { return named(container, labels[kind]) }
function region(container, kind) { return named(container, regions[kind]) }
async function click(node) { await React.act(async () => node.click()) }
function visibleText(container) {
  const clone = container.cloneNode(true)
  for (const details of clone.querySelectorAll('details:not([open])')) {
    const summary = details.querySelector('summary')?.cloneNode(true)
    details.replaceChildren(...(summary ? [summary] : []))
  }
  return clone.textContent
}

test('record check is secondary and keeps raw markers with a unique non-user pending union', async t => {
  const view = snapshot(); view.policy.display.rightPanel = false
  view.records.decisions = [decision('both', { pending: true, awaitingImplementation: true, addressee: { kind: 'agent' } }), decision('await-only', { awaitingImplementation: true }), decision('agent', { pending: true, addressee: { kind: 'agent' } }), decision('user', { pending: true, addressee: { kind: 'user' } })]
  view.records.decisions.push(structuredClone(view.records.decisions[0]))
  const f = await mount(t, view), main = named(f.container, '常驻协作提醒')
  assert.match(main.textContent, /待你裁决\s*3/)
  assert.doesNotMatch(main.textContent, /裁决 ·/)
  assert.doesNotMatch(main.textContent, /待落实|记录核对\s*\d/)
  await click(entry(f.container, 'pending'))
  const check = named(f.container, '查看记录核对')
  assert.equal(check.textContent, '记录核对')
  await click(check)
  const detail = named(f.container, '记录核对详情')
  assert.match(detail.textContent, /原待落实标记 2.*不等于未完成任务/)
  assert.match(detail.textContent, /非用户 pending.*2/)
  assert.equal(detail.querySelectorAll('details[data-decision-item]').length, 3, 'union excludes user-only and deduplicates overlap and repeated rows')
  assert.doesNotMatch(detail.textContent, /事项-user/)
  const refreshed = structuredClone(view); refreshed.records.summary.awaitingImplementationCount = 9
  await f.refresh(refreshed)
  assert.match(detail.textContent, /摘要计数 9.*列表 2.*不一致/)
})

function assertClosed(container) {
  for (const name of Object.values(regions)) assert.equal(container.querySelector('[aria-label="' + name + '"]') === null, true, 'no stale ' + name)
}
function workflow(view, statuses = [{ statusKey: 'doing', label: '工作进行', count: 1 }]) {
  const definitions = statuses.map(({ count: _count, ...value }) => value)
  view.records.workflows = [{ workflowId: 'flow-inline', revision: 3, value: { title: '可读工作流', axes: [{ axisKey: 'delivery', label: '自定义交付', counting: 'exclusive', statuses: definitions }] }, history: [] }]
  view.records.tickets = [{ workflowId: 'flow-inline', localTicketId: 'held-ticket', revision: 4,
    value: { title: '真实占位票标题', statuses: { delivery: ['doing'] } }, history: [] }]
  view.records.summary.totalTickets = 1
  view.records.summary.statusCounts = [{ workflowId: 'flow-inline', axisKey: 'delivery', label: '自定义交付', counting: 'exclusive', unreported: 0, statuses }]
  return view
}
function decision(id, value = {}, workflowId = 'decision-flow') {
  return { decisionId: id, workflowId, revision: 3, creator: author, view: { read: false, hidden: false }, history: [{ revision: 3, recordedAt: 1234, author, references: ['evidence-ref'], value }],
    value: { question: '事项-' + id, status: '任务自定状态', ...value } }
}
test('decision-only dock replaces full disclosures, hides legacy queues and preserves closing focus', async t => {
  const view = snapshot(); view.records.summary.pendingUserDecisionCount = 1
  view.records.decisions = [decision('user', { pending: true, addressee: { kind: 'user' }, ticketIds: ['old-ticket'], awaitingImplementation: true }),
    decision('legacy', { awaitingImplementation: true }), decision('agent', { pending: true, addressee: { kind: 'agent' } })]
  const f = await mount(t, view)
  await click(entry(f.container, 'S')); region(f.container, 'S')
  view.policy.decisionOnly = true; await f.refresh(view)
  const noManagement = () => {
    assert.equal(f.container.querySelector('[aria-label="协作详情导航"], [aria-label="工作流进度"]'), null)
    assert.doesNotMatch(f.container.textContent, /任务引用|旧票|关联任务|old-ticket|待落实|记录核对|事项-legacy|事项-agent|T 2|S 70/)
  }
  noManagement(); assert.equal(f.container.querySelector('[role="region"]').hidden, true)
  const trigger = entry(f.container, 'pending'); await click(trigger)
  assert.match(region(f.container, 'pending').textContent, /事项-user/)
  named(f.container, '推荐支持预授权'); noManagement()
  assert.match(f.container.textContent, /在右栏查看并答复/)
  trigger.focus(); view.records.summary.pendingUserDecisionCount = 0; view.records.decisions[0].value.pending = false
  await f.refresh(view); noManagement()
  assert.doesNotMatch(f.container.textContent, /在右栏查看并答复/)
  assert.equal(f.window.document.activeElement === named(f.container, '裁决设置'), true)
  const close = named(f.container, '关闭详情'); close.focus(); await click(close)
  assert.equal(f.window.document.activeElement === named(f.container, '裁决设置'), true)
  delete view.policy.decisionOnly; await f.refresh(view)
  entry(f.container, 'T'); entry(f.container, 'S'); named(f.container, '直接查看记录核对')
})

test('decision raw technical history is materialized only on explicit disclosure and stays lossless', async t => {
  const view = snapshot(), row = decision('technical', { pending: true, addressee: { kind: 'user' } })
  row.history[0].references = ['long-history-source-marker']
  view.records.decisions = [row]
  const f = await mount(t, view); await click(entry(f.container, 'pending'))
  const item = region(f.container, 'pending').querySelector('details[data-decision-item]')
  assert(!item.querySelector('pre'), 'collapsed technical section does not allocate full history JSON DOM')
  await React.act(async () => { item.open = true; item.dispatchEvent(new f.window.Event('toggle')) })
  const technical = [...item.querySelectorAll('details')].find(node => node.firstElementChild.textContent === '技术详情')
  assert(technical); assert.equal(technical.querySelector('pre'), null)
  await React.act(async () => { technical.open = true; technical.dispatchEvent(new f.window.Event('toggle')) })
  assert.deepEqual(JSON.parse(technical.querySelector('pre').textContent), row)
  await React.act(async () => { technical.open = false; technical.dispatchEvent(new f.window.Event('toggle')) })
  assert.equal(technical.querySelector('pre'), null)
})

test('decision timestamps use optional authorized READ metadata with visible absolute timezone and no history fallback', async t => {
  const view = snapshot(), created = Date.UTC(2026, 10, 6, 8, 9, 10), updated = Date.UTC(2026, 10, 7, 8, 9, 10)
  const row = decision('timed', { pending: true, addressee: { kind: 'user' } }); row.registration = { recordedAt: created, revision: 1 }; row.updatedAt = updated
  view.records.decisions = [row]
  const f = await mount(t, view); await click(entry(f.container, 'pending'))
  const item = region(f.container, 'pending').querySelector('details[data-decision-item]')
  const times = [...item.querySelectorAll('summary time')]
  assert.equal(times.length, 2)
  assert.equal(times[0].dateTime, '2026-11-06T08:09:10.000Z')
  assert.equal(times[1].dateTime, '2026-11-07T08:09:10.000Z')
  assert.match(visibleText(item), /首次登记.*2026.*业务更新.*2026/)
  assert.match(times[0].textContent, /UTC|GMT|协调世界时/, 'timezone is visible to keyboard and touch, not tooltip-only')
  const next = structuredClone(view); delete next.records.decisions[0].registration; delete next.records.decisions[0].updatedAt
  await f.refresh(next)
  assert.match(visibleText(item), /创建时间未知.*业务更新时间未知/)
  assert.equal(item.querySelector('time'), null)
  assert.doesNotMatch(visibleText(item), /1970/, 'retained history time is never inferred to be registration')
})

test('decision reading follows language changes without translating the authored text or closing the item', async t => {
  const view = snapshot(), listeners = new Set()
  let active = 'en'
  const locale = { getSnapshot: () => ({ active }), resolveText: text => text[active],
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) } }
  view.records.decisions = [decision('locale', { question: '是否执行？', pending: true, addressee: { kind: 'user' },
    context: '保留原文', options: [{ key: 'a', label: '执行' }], recommendation: 'a', impact: '一天', result: '旧答复' })]
  const f = await mount(t, view, locale)
  await click(entry(f.container, 'pending'))
  const item = region(f.container, 'pending').querySelector('details[data-decision-item]')
  await React.act(async () => { item.open = true; item.dispatchEvent(new f.window.Event('toggle')) })
  assert.match(visibleText(item), /Question: 是否执行？.*Background: 保留原文.*Recommended · a: 执行.*Recommendation: a.*Impact and trade-offs: 一天/)
  assert.match(visibleText(item), /Reply templates unavailable.*Recorded result/)
  assert.doesNotMatch(visibleText(item), /旧答复/)
  await React.act(async () => { active = 'zh'; for (const listener of [...listeners]) listener() })
  assert(item.open)
  assert.match(visibleText(item), /问题：是否执行？.*背景：保留原文.*推荐 · a：执行.*建议：a.*影响与代价：一天.*文字模板不可用/)
})

test('expanding a decision shows the full question and background before choices, advice and impact', async t => {
  const view = snapshot(), question = '需要用户明确选择的完整问题'.repeat(24)
  const context = '背景长文'.repeat(80) + '\n\nhttps://example.test/' + 'a'.repeat(400) + '\n背景末行'
  view.records.workflows = [{ workflowId: 'decision-flow', value: { title: '可读决策工作流', axes: [] }, revision: 1, history: [] }]
  view.records.decisions = [decision('long', { question, pending: true, addressee: { kind: 'user' }, options: [{ key: 'a', label: '原始选项甲' }], recommendation: '推荐保留甲，因为可以回退', impact: '影响完整说明', context, result: '原始结果'.repeat(80) })]
  const f = await mount(t, view)
  await click(entry(f.container, 'pending'))
  const detail = region(f.container, 'pending'), item = detail.querySelector('details[data-decision-item]')
  assert(item, 'each item has a native collapsed disclosure')
  assert.equal(item.open, false)
  assert.match(visibleText(detail), /可读决策工作流.*任务自定状态/)
  assert.match(visibleText(detail), /创建时间未知/)
  assert(!visibleText(detail).includes(question), 'preview does not flood the first screen')
  assert.doesNotMatch(visibleText(detail), /背景长文|推荐保留甲|原始结果|evidence-ref/)
  await React.act(async () => { item.open = true; item.dispatchEvent(new f.window.Event('toggle')) })
  const text = visibleText(item)
  assert(text.includes(question), 'full question remains selectable beyond preview')
  assert([...item.querySelectorAll('h1,h2,h3,h4,h5,h6')].some(node => node.textContent.includes(question)), 'the complete question is a heading')
  assert(text.includes(context), 'one disclosure shows the entire multiline background')
  const background = [...item.querySelectorAll('p')].find(node => node.textContent.includes(context))
  assert.equal(f.window.getComputedStyle(background).whiteSpace, 'pre-wrap')
  assert.equal(f.window.getComputedStyle(background).overflowWrap, 'anywhere', 'unbroken text can wrap in narrow panels')
  const options = named(item, '裁决文字模板')
  assert(options.textContent.includes('原始选项甲'))
  assert(!options.textContent.includes(context), 'background is not part of a reply template')
  assert(text.indexOf(question) < text.indexOf(context) && text.indexOf(context) < text.indexOf('原始选项甲'))
  assert.match(text, /原始选项甲.*推荐保留甲，因为可以回退.*影响完整说明/)
  assert.doesNotMatch(text, /原始结果|evidence-ref/)
  assert.deepEqual([...item.querySelectorAll('details')].map(row => row.firstElementChild.textContent), ['已记录结果', '标识与来源', '技术详情'])
  const next = structuredClone(view); next.records.decisions[0].value.pending = false; next.records.summary.pendingUserDecisionCount = 0
  next.records.decisions[0].revision++
  await f.refresh(next)
  assert.equal(region(f.container, 'pending').querySelector('details[data-decision-item]'), item)
  assert(item.contains(background), 'a status revision does not replace unchanged reading text')
  assert.equal(item.open, true)
  assert.match(visibleText(item), /已更新/)
})

function nativeRow(sessionId, activity, state = 'running') {
  return { executionId: sessionId, sessionId, parentSessionId: 'inline-owner', instrumentInstanceId: 'inline-instance', provider: 'spawn', runId: sessionId + '-run',
    headerCwd: '/source/header-only', state, activity, outcome: null, observed: 'subagent/start', startedAt: 12, endedAt: null, recordedAt: 13,
    lane: { workflowId: 'flow-observed', ticketIds: ['ticket-observed'], task: '可观测任务', source: 'inferred' } }
}

test('three native main entries and secondary record check switch one local region with stable ARIA relations', async t => {
  const { container, window } = await mount(t)
  assertClosed(container)
  assert.equal(container.querySelectorAll('button').length, 3, 'three fixed main entries; record check lives in the decision title')
  for (const kind of ['pending', 'T', 'S']) {
    const node = entry(container, kind)
    assert.equal(node.tagName, 'BUTTON')
    assert.equal(node.type, 'button')
    assert.equal(node.disabled, false)
    assert.equal(node.tabIndex, 0, 'native button participates in Tab order and browser Enter/Space activation')
    assert.equal(node.getAttribute('role'), null, 'native semantics, not a simulated clickable div')
    assert.equal(node.getAttribute('aria-expanded'), 'false')
    assert(node.getAttribute('aria-controls'), 'stable region relation is present while collapsed')
    const css = window.getComputedStyle(node)
    assert(node.closest('[data-wf-controls]'), 'summary controls use the shared touch and keyboard styles')
    assert(['none', ''].includes(css.backgroundImage))
    assert(!node.style.outline.includes('none'), 'visible native focus must not be disabled')
  }
  for (const kind of ['T', 'S', 'pending', 'awaiting']) {
    await click(entry(container, kind))
    const detail = region(container, kind)
    assert.equal(detail.id, entry(container, kind).getAttribute('aria-controls'))
    assert.equal(entry(container, kind).getAttribute('aria-expanded'), 'true')
    assert.equal(Object.values(regions).filter(name => container.querySelector('[aria-label="' + name + '"]')).length, 1)
    for (const other of Object.keys(labels).filter(other => other !== kind)) {
      const node = container.querySelector('[aria-label="' + labels[other] + '"]')
      if (node) assert.equal(node.getAttribute('aria-expanded'), 'false')
    }
  }
  await click(entry(container, 'awaiting'))
  assertClosed(container)
})

test('sticky reminders, 96px workflow progress and independently scrolling details occupy separate regions', async t => {
  const { container } = await mount(t, workflow(snapshot()))
  await click(entry(container, 'T'))
  const root = named(container, '协作进度摘要'), reminders = named(container, '常驻协作提醒'), progress = named(container, '工作流进度'), detail = region(container, 'T')
  assert.notEqual(root.style.maxHeight, '96px')
  assert.equal(progress.style.maxHeight, '96px')
  assert.equal(progress.style.overflowY, 'auto')
  assert(!progress.contains(reminders) && !progress.contains(detail), '96px scrolling never swallows obligations/details')
  assert(!detail.contains(reminders) && !reminders.contains(progress))
  assert(root.contains(reminders) && root.contains(progress) && root.contains(detail))
  assert(detail.style.maxHeight && detail.style.maxHeight !== '96px', 'details have their own bounded height')
  assert.equal(detail.style.overflowY, 'auto')
  assert.match(reminders.textContent, /待你裁决\s*3/)
  assert.doesNotMatch(reminders.textContent, /待落实|记录核对/)
  await click(entry(container, 'pending')); assert.match(region(container, 'pending').textContent, /记录核对/)
  assert.match(progress.textContent, /工作进行\s*1/)
})

test('T S pending and record checks retain distinct colors without spare capacity arithmetic', async t => {
  const view = snapshot(); view.windows.T.gap = -2; view.windows.S.gap = 30
  const { container, window } = await mount(t, view)
  await click(entry(container, 'pending'))
  // Resolve author CSS in the DOM, rather than accepting four unequal helper strings.
  for (const neutral of ['rgb(23, 24, 25)', 'rgb(230, 231, 232)']) {
    container.style.color = neutral
    const colors = Object.keys(labels).map(kind => {
      const node = entry(container, kind)
      const colored = [node, ...node.querySelectorAll('*')].filter(row => row.style.color && row.style.color !== 'inherit')
      assert(colored.length > 0, kind + ' has a theme-aware emphasis element')
      assert(colored.some(row => /var\(/.test(row.getAttribute('style'))), kind + ' prefers theme variables with fallback')
      return window.getComputedStyle(colored[0]).color
    })
    assert.equal(new Set(colors).size, 4, 'T blue, S purple, pending red and neutral record check cannot share a color')
    assert.doesNotMatch(named(container, '常驻协作提醒').textContent, /差额|Gap/)
  }
})

test('only definite zero overage disappears; positive advisory and unknown overage survive', async t => {
  const view = snapshot(), f = await mount(t, view)
  assert.doesNotMatch(named(f.container, '常驻协作提醒').textContent, /超出\s*0/)
  const positive = structuredClone(view); positive.windows.T.overage = 2; positive.windows.T.gap = -2
  await f.refresh(positive)
  assert.match(named(f.container, '常驻协作提醒').textContent, /超出\s*2/)
  const unknown = structuredClone(view); unknown.windows.T.overage = null; unknown.windows.S.overage = null
  await f.refresh(unknown)
  assert.match(named(f.container, '常驻协作提醒').textContent, /超出\s*未知/)
  assert.doesNotMatch(f.container.textContent, /超出\s*0|禁止派发|必须批准/)
})

test('arbitrary custom zero states are hidden in progress, unknown/nonzero retained, and full zero definitions survive in T detail', async t => {
  const view = workflow(snapshot(), [
    { statusKey: 'arbitrary', label: '自定义零状态', count: 0 }, { statusKey: 'partial', label: '部分交付', count: 0 },
    { statusKey: 'blocked', label: '被阻塞', count: 0 }, { statusKey: 'doing', label: '工作进行', count: 1 },
    { statusKey: 'unknown', label: '未来计数', count: null },
  ])
  view.windows.tickets = [{ workflowId: 'flow-inline', localTicketId: 'held-ticket', generation: 3, held: true }]
  const { container } = await mount(t, view)
  const progress = named(container, '工作流进度')
  assert.doesNotMatch(progress.textContent, /自定义零状态|部分交付|被阻塞/)
  assert.match(progress.textContent, /工作进行\s*1/)
  assert.match(progress.textContent, /未来计数.*未知/)
  await click(entry(container, 'T'))
  assert.match(region(container, 'T').textContent, /自定义零状态/)
  assert.match(region(container, 'T').textContent, /部分交付/)
  assert.match(region(container, 'T').textContent, /被阻塞/)
})

test('ticketless and all-zero-with-tickets workflows have honest readable empty states', async t => {
  const view = workflow(snapshot(), [{ statusKey: 'unclassified', label: '尚未分类', count: 0 }])
  const f = await mount(t, view)
  assert.match(named(f.container, '工作流进度').textContent, /暂无.*状态|无.*状态|尚无.*状态|状态.*(?:未|零|0)/)
  assert.doesNotMatch(named(f.container, '工作流进度').textContent, /尚未分类\s*0|实施中\s*1/)
  const empty = structuredClone(view); empty.records.tickets = []; empty.records.summary.totalTickets = 0
  await f.refresh(empty)
  assert.match(named(f.container, '工作流进度').textContent, /暂无节点/)
})

test('only definite zero hides the pending entrance while unreadable ledgers and malformed counts remain explicitly unknown', async t => {
  const view = snapshot(); view.records.summary.pendingDecisionCount = 0; view.records.summary.pendingUserDecisionCount = 0; view.records.summary.awaitingImplementationCount = 0
  const f = await mount(t, view)
  assert.equal(f.container.querySelector('[aria-label="' + labels.pending + '"]') === null, true)
  assert.equal(f.container.querySelector('[aria-label="' + labels.awaiting + '"]'), null)
  assert.equal(f.container.querySelectorAll('button').length, 3, 'T/S plus neutral policy configuration, not a zero pending reminder')
  const unreadable = structuredClone(view); unreadable.records = null; unreadable.health = [{ scope: 'records', status: 'unknown', reason: 'ledger-read-denied' }]
  await f.refresh(unreadable)
  assert.match(f.container.textContent, /裁决.*未知/)
  await click(entry(f.container, 'pending'))
  assert.match(entry(f.container, 'awaiting').textContent, /记录核对/)
  assert.match(region(f.container, 'pending').textContent, /未知|不可读|不可用/)
  const malformed = structuredClone(view); malformed.records.summary.pendingUserDecisionCount = null; malformed.records.summary.awaitingImplementationCount = 'bad-count'
  await f.refresh(malformed)
  assert.match(entry(f.container, 'pending').textContent, /未知/)
  await click(entry(f.container, 'pending'))
  await click(entry(f.container, 'awaiting')); assert.match(region(f.container, 'awaiting').textContent, /原待落实标记 未知/)
  assert.doesNotMatch(entry(f.container, 'pending').textContent, /裁决\s*0/)
})

test('zero pending keeps a grey direct record-check entrance and the existing three detail tabs', async t => {
  const view = snapshot(); view.records.summary.pendingUserDecisionCount = 0
  view.records.decisions = [decision('legacy', { awaitingImplementation: true }), decision('agent', { pending: true, addressee: { kind: 'agent' } })]
  const f = await mount(t, view), main = named(f.container, '常驻协作提醒')
  assert.equal(main.querySelector('[aria-label="' + labels.pending + '"]') === null, true)
  const direct = named(main, '直接查看记录核对')
  assert.equal(direct.textContent, '记录核对')
  assert.match(direct.style.color, /label-secondary/)
  await click(direct)
  assert.equal(region(f.container, 'awaiting').querySelectorAll('[data-decision-item]').length, 2)
  assert.deepEqual([...named(f.container, '协作详情导航').querySelectorAll('button')].map(node => node.getAttribute('aria-label')), ['切换到裁决', '切换到T', '切换到S'])
  assert.equal(new Set([...f.container.querySelectorAll('[id]')].map(node => node.id)).size, f.container.querySelectorAll('[id]').length)
})

test('zero summary with contradictory authorized pending rows remains reachable for record checking without recomputing the reminder', async t => {
  const view = snapshot(); view.records.summary.pendingUserDecisionCount = 0; view.records.summary.pendingDecisionCount = 0; view.records.summary.awaitingImplementationCount = 0
  view.records.decisions = [decision('mismatch', { pending: true, addressee: { kind: 'user' } })]
  const f = await mount(t, view)
  assert.equal(f.container.querySelector('[aria-label="' + labels.pending + '"]') === null, true)
  await click(named(f.container, '直接查看记录核对'))
  assert.match(region(f.container, 'awaiting').textContent, /待你裁决.*摘要计数 0.*列表 1.*不一致/)
})

test('closing decision settings returns keyboard focus to the gear in the full summary', async t => {
  const view = snapshot(); view.records.summary.pendingUserDecisionCount = 0
  const { container, window } = await mount(t, view)
  const gear = named(container, '裁决设置')
  gear.focus(); await click(gear)
  const close = named(container, '关闭详情'); close.focus(); await click(close)
  assert(window.document.activeElement === gear)
})

for (const opened of [false, true]) test('1 to 0 repairs only the removed focused pending trigger with reading ' + opened, async t => {
  const view = snapshot(); view.records.summary.pendingUserDecisionCount = 1
  view.records.decisions = [decision('kept', { pending: true, addressee: { kind: 'user' } })]
  const f = await mount(t, view), trigger = entry(f.container, 'pending')
  if (opened) await click(trigger)
  const reader = opened ? region(f.container, 'pending') : null
  trigger.focus()
  const next = structuredClone(view); next.records.summary.pendingUserDecisionCount = 0; next.records.decisions[0].value.pending = false
  await f.refresh(next)
  assert.equal(trigger.isConnected, false)
  const target = named(f.container, opened ? '切换到裁决' : labels.T)
  assert.equal(f.window.document.activeElement === target, true, 'focus moves to the closest surviving control only')
  if (opened) {
    assert.equal(region(f.container, 'pending') === reader, true)
    assert.match(reader.textContent, /事项-kept.*已更新/)
    const close = named(f.container, '关闭详情'); close.focus(); await click(close)
    assert.equal(f.window.document.activeElement === named(f.container, '裁决设置'), true, 'closing returns to the replacement gear')
  }
})

for (const focus of ['composer', 'reader']) test('1 to 0 preserves existing ' + focus + ' focus and current authorized reading', async t => {
  const view = snapshot(); view.records.summary.pendingUserDecisionCount = 1
  view.records.decisions = [decision('kept', { pending: true, addressee: { kind: 'user' } })]
  const f = await mount(t, view); await click(entry(f.container, 'pending'))
  const reader = region(f.container, 'pending'), composer = f.window.document.createElement('textarea'); f.window.document.body.append(composer)
  const focused = focus === 'composer' ? composer : named(f.container, '切换到裁决'); focused.focus()
  const next = structuredClone(view); next.records.summary.pendingUserDecisionCount = 0; next.records.decisions[0].value.pending = false
  await f.refresh(next)
  assert.equal(f.window.document.activeElement === focused, true)
  assert.equal(region(f.container, 'pending') === reader, true)
  assert.match(reader.textContent, /事项-kept.*已更新/)
  composer.remove()
})

test('pending is strictly user-addressed, awaiting independent, and inline decision facts are readable and write-free', async t => {
  const view = snapshot()
  view.records.focusedWorkflowId = 'different-focused-workflow'
  view.records.decisions = [
    decision('both', { pending: true, awaitingImplementation: true, addressee: { kind: 'user' }, ticketIds: ['linked-ticket'],
      context: '背景事实', options: [{ key: 'a', label: '选项甲' }], recommendation: '建议甲', impact: '影响说明', result: '已有结果不清旗标' }),
    decision('user-only', { pending: true, awaitingImplementation: false, addressee: { kind: 'user' } }),
    decision('agent-pending', { pending: true, awaitingImplementation: false, addressee: { kind: 'agent' } }),
    decision('unspecified', { pending: true, addressee: { kind: 'unspecified' } }),
    decision('no-addressee', { pending: true }),
    decision('await-only', { pending: false, awaitingImplementation: true, addressee: { kind: 'agent' } }),
    decision('status-is-not-flag', { status: 'pending', result: 'please implement' }),
  ]
  view.records.decisions[0].view = { read: true, hidden: true }
  const { container } = await mount(t, view)
  await click(entry(container, 'pending'))
  const pending = region(container, 'pending')
  assert.match(visibleText(pending), /事项-both|事项-user-only/, 'first screen is readable, not raw JSON')
  for (const expected of ['事项-both', '事项-user-only', 'decision-flow', 'linked-ticket', '任务自定状态', '背景事实', '选项甲', '建议甲', '影响说明', '已有结果不清旗标']) assert(pending.textContent.includes(expected), expected)
  assert.doesNotMatch(pending.textContent, /事项-agent-pending|事项-unspecified|事项-no-addressee|事项-await-only|事项-status-is-not-flag/)
  assert.equal(pending.querySelectorAll('input,textarea,select').length, 0, 'no editor, save, mark-read or hidden writes')
  assert.deepEqual([...pending.querySelectorAll('button')].filter(row => !row.disabled).map(row => row.getAttribute('aria-label')), ['切换到裁决', '切换到T', '切换到S', '查看记录核对', '关闭详情'])
  for (const details of pending.querySelectorAll('details')) await React.act(async () => { details.open = true; details.dispatchEvent(new details.ownerDocument.defaultView.Event('toggle')) })
  await click(entry(container, 'awaiting'))
  const awaiting = region(container, 'awaiting')
  assert.match(awaiting.textContent, /事项-both/)
  assert.match(awaiting.textContent, /事项-await-only/)
  assert.doesNotMatch(awaiting.textContent, /事项-user-only|事项-status-is-not-flag/); assert.match(awaiting.textContent, /事项-agent-pending|事项-unspecified|事项-no-addressee/)
  assert.equal(awaiting.querySelectorAll('input,textarea,select').length, 0)
  assert.deepEqual([...awaiting.querySelectorAll('button')].filter(row => !row.disabled).map(row => row.getAttribute('aria-label')), ['切换到裁决', '切换到T', '切换到S', '查看记录核对', '关闭详情'])
})

test('T uses only held leases, keeps unmatched identity and instance total while assigned details remain a subset', async t => {
  const view = workflow(snapshot())
  view.records.summary.countingScope = 'assignment'
  const scope = { kind: 'assigned', workflowId: 'flow-inline', ticketIds: ['held-ticket', 'unmatched-ticket'] }
  view.records.scope = scope; view.windows.scope = scope
  view.windows.T.used = 7
  view.windows.tickets = [
    { workflowId: 'flow-inline', localTicketId: 'held-ticket', generation: 3, held: true },
    { workflowId: 'flow-inline', localTicketId: 'unmatched-ticket', generation: 9, held: true },
    { workflowId: 'flow-inline', localTicketId: 'not-held', generation: 4, held: false },
  ]
  view.records.tickets.push({ workflowId: 'flow-inline', localTicketId: 'not-held', revision: 5, value: { title: '实施中但未占位', statuses: { delivery: ['doing'] } }, history: [] })
  const { container } = await mount(t, view)
  assert.match(container.textContent, /当前分配范围统计/)
  await click(entry(container, 'T'))
  const detail = region(container, 'T')
  assert.match(detail.textContent, /真实占位票标题/)
  assert.match(detail.textContent, /flow-inline/)
  assert.match(detail.textContent, /unmatched-ticket/, 'a held lease does not disappear if its ticket body is unavailable')
  assert.doesNotMatch(detail.textContent, /实施中但未占位|not-held/)
  assert.match(detail.textContent, /分配|assigned/)
  assert.match(detail.textContent, /子集|不完整|非完整/)
  assert.match(entry(container, 'T').textContent, /T\s*7/)
  assert.match(detail.textContent, /(?:总占用|实例|T).*7/)
  assert.doesNotMatch(visibleText(detail), /"generation"\s*:/, 'technical JSON is secondary, not the first screen')
})

test('S uses activity rather than durable state or lease byState, preserves host >64 total and labels bounded observations incomplete', async t => {
  const view = snapshot()
  view.nativeExecutions = [nativeRow('active-created', 'running', 'created'), nativeRow('active-running', 'running'),
    ...Array.from({ length: 62 }, (_, i) => nativeRow('idle-or-gone-' + i, i % 2 ? 'idle' : 'gone'))]
  view.windows.executions = [{ executionId: 'audit-only-running', state: 'running' }]
  view.windows.S.byState.running = 999
  const { container } = await mount(t, view)
  await click(entry(container, 'S'))
  const detail = region(container, 'S')
  assert.equal(entry(container, 'S').textContent, 'S 2+68/100')
  assert.equal(entry(container, 'S').title, 'S 70/100 · 直接 2 · 更深 68 · 深度未知 0')
  assert.match(detail.textContent, /70/)
  assert.match(detail.textContent, /(?:可展示|可观测|本次|明细).*2|2.*(?:可展示|可观测|明细)/)
  assert.match(detail.textContent, /可能不完整|不保证完整|不完整/)
  assert.match(detail.textContent, /active-created/)
  assert.match(detail.textContent, /active-running/)
  assert.match(detail.textContent, /running/)
  assert.match(detail.textContent, /inferred/)
  assert.match(detail.textContent, /subagent\/start|native-observed/)
  assert.match(detail.textContent, /\/source\/header-only/)
  assert.match(detail.textContent, /来源值|不证明|不是.*目录证明/)
  assert.doesNotMatch(detail.textContent, /idle-or-gone-|audit-only-running|999|全部在跑|完整名册|业务失败/)
})

test('S shows direct, deeper and unknown depth inside one control without understating the total', async t => {
  const view = snapshot()
  view.windows.S.depth = { direct: 2, deeper: 65, unknown: 3, levels: { 1: 2, 2: 65 } }
  const f = await mount(t, view)
  const s = () => entry(f.container, 'S')
  assert.equal(s().textContent, 'S 2+65+?3/100')
  assert.equal(s().parentElement.textContent, s().textContent)
  assert.equal(s().getAttribute('aria-description'), 'S 70/100 · 直接 2 · 更深 65 · 深度未知 3')
  assert.equal(s().title, s().getAttribute('aria-description'))
  assert.deepEqual([...s().querySelectorAll('small')].map(part => part.textContent), ['+65', '+?3'])
  const parts = [...s().querySelectorAll('small')]
  assert(parts.every(n => n.style.fontSize === '0.85em' && n.style.opacity === '0.82'))
  await click(s())
  assert.match(region(f.container, 'S').textContent, /直接 2 · 更深 65 · 深度未知 3/)
  for (const [depth, label] of [
    [{ direct: 0, deeper: 70, unknown: 0 }, 'S 0+70/100'],
    [{ direct: 67, deeper: 0, unknown: 3 }, 'S 67+?3/100'],
    [{ direct: 70, deeper: 0, unknown: 0 }, 'S 70/100'],
    [null, 'S 70/100'],
  ]) {
    const next = structuredClone(view)
    next.windows.S.depth = depth && { ...depth, levels: { 1: depth.direct, 2: depth.deeper } }
    await f.refresh(next)
    assert.equal(s().textContent, label)
    if (depth) assert.equal(s().title, `S 70/100 · 直接 ${depth.direct} · 更深 ${depth.deeper} · 深度未知 ${depth.unknown}`)
    else assert.equal(s().title, 'S 70/100 · 深度不可用')
  }
})

for (const status of ['restricted', 'unknown', 'absent']) {
  test('S sparse/absent native facts stay honest under ' + status + ' coverage and lower-bound host count', async t => {
    const view = snapshot(); view.windows.S.used = 5; view.windows.S.countKnown = false; view.windows.S.countReason = 'native-listing-incomplete'
    view.windows.S.depth = null
    if (status === 'absent') delete view.nativeExecutions
    else { view.nativeExecutions = []; view.health = [{ scope: 'native-executions', status, reason: 'coordinator-only-read' }] }
    const { container } = await mount(t, view)
    await click(entry(container, 'S'))
    const detail = region(container, 'S')
    assert.match(detail.textContent, /下界/)
    assert.match(detail.textContent, /总数未知/)
    assert.match(detail.textContent, /5/)
    assert.match(detail.textContent, /可能不完整|不完整|不保证完整/)
    assert.match(detail.textContent, status === 'restricted' ? /受限|restricted/ : /未知|不可用|未返回/)
    assert.doesNotMatch(detail.textContent, /没有在跑|无在跑|全部在跑|完整清单/)
    assert.match(entry(container, 'S').textContent, /5/)
  })
}

test('equal observed and host S counts still never certify a complete roster', async t => {
  const view = snapshot(); view.windows.S.used = 1; view.nativeExecutions = [nativeRow('one-returned-run', 'running')]
  const { container } = await mount(t, view)
  await click(entry(container, 'S'))
  assert.match(region(container, 'S').textContent, /可能不完整|不完整|不保证完整/)
  assert.doesNotMatch(region(container, 'S').textContent, /明细完整|完整名册|全部在跑/)
})

test('opened decisions coexist with native composer focus, copying and resolution without following new items', async t => {
  const view = snapshot(); view.records.decisions = [decision('reading', { pending: true, addressee: { kind: 'user' }, context: '可复制背景' })]
  const f = await mount(t, view)
  await click(entry(f.container, 'pending'))
  const detail = region(f.container, 'pending'); detail.scrollTop = 17
  const nativeInput = f.window.document.createElement('input'); f.window.document.body.append(nativeInput)
  nativeInput.focus(); nativeInput.value = '原生输入'
  nativeInput.dispatchEvent(new f.window.Event('input', { bubbles: true }))
  assert.equal(region(f.container, 'pending'), detail)
  const composer = f.window.document.createElement('textarea'); f.window.document.body.append(composer)
  composer.focus(); composer.value = '原生消息答复'
  composer.dispatchEvent(new f.window.Event('input', { bubbles: true }))
  const range = f.window.document.createRange(); range.selectNodeContents(detail.querySelector('summary'))
  f.window.document.getSelection().addRange(range)
  detail.dispatchEvent(new f.window.Event('copy', { bubbles: true }))
  const next = structuredClone(view); next.records.businessRevision++
  next.records.summary.pendingUserDecisionCount = 1
  next.records.decisions[0].value.pending = false; next.records.decisions[0].value.status = '已解决'
  next.records.decisions.push(decision('new-arrival', { pending: true, addressee: { kind: 'user' } }))
  await f.refresh(next)
  assert.equal(region(f.container, 'pending'), detail)
  assert.equal(f.window.document.activeElement, composer)
  assert.equal(detail.scrollTop, 17)
  assert.match(detail.textContent, /事项-reading/)
  assert.match(detail.textContent, /已更新|已解决/)
  assert.doesNotMatch(detail.textContent, /事项-new-arrival/)
  next.records.summary.pendingUserDecisionCount = 0; next.records.decisions[1].value.pending = false
  await f.refresh(next)
  assert.equal(region(f.container, 'pending'), detail, 'zero pending never dismisses deliberate reading')
  await click(named(detail, '关闭详情'))
  assertClosed(f.container)
})

test('same-instance refresh preserves selected category and focused entry without auto-opening anything', async t => {
  const view = snapshot(); view.records.decisions = [decision('before', { pending: true, addressee: { kind: 'user' } })]
  const f = await mount(t, view)
  entry(f.container, 'pending').focus()
  await click(entry(f.container, 'pending'))
  const focused = f.window.document.activeElement
  const next = structuredClone(view); next.records.businessRevision++; next.records.summary.pendingUserDecisionCount = 4
  next.records.decisions = [decision('after', { pending: true, addressee: { kind: 'user' } })]
  await f.refresh(next)
  assert.equal(f.window.document.activeElement, focused)
  assert.equal(focused, entry(f.container, 'pending'))
  assert.doesNotMatch(region(f.container, 'pending').textContent, /事项-after|事项-before/, 'a removed identity is neither retained without authorization nor replaced with a new item')
  assert.match(region(f.container, 'pending').textContent, /未返回/)
  assert.equal(entry(f.container, 'pending').getAttribute('aria-expanded'), 'true')
  await click(entry(f.container, 'pending'))
  await f.refresh(view)
  assertClosed(f.container)
})

for (const change of ['session', 'instance', 'caller', 'scope', 'grant-revision', 'unreadable', 'display-off', 'records-unknown', 'windows-unknown']) {
  test('local selection is immediately fenced and never restored after ' + change, async t => {
    const view = snapshot(); view.records.decisions = [decision('old-private-body', { pending: true, addressee: { kind: 'user' } })]
    const f = await mount(t, view)
    await click(entry(f.container, 'pending'))
    assert.match(region(f.container, 'pending').textContent, /old-private-body/)
    const next = structuredClone(view)
    if (change === 'session') { next.sessionId = 'other-session'; next.records.decisions = []; await f.switchSession(next) }
    if (change === 'instance') { next.instance.instrumentInstanceId = 'other-instance'; next.records.decisions = []; await f.refresh(next) }
    if (change === 'unreadable') await f.unreadable()
    if (change === 'display-off') { next.policy.display.inputSummary = false; await f.refresh(next) }
    if (change === 'caller') { next.caller.principalId = 'different-user'; next.records.decisions = []; await f.refresh(next) }
    if (change === 'grant-revision') { next.policyGrants.revision++; await f.refresh(next) }
    if (change === 'scope') { next.records.scope = { kind: 'assigned', workflowId: 'restricted', ticketIds: [] }; next.records.decisions = []; await f.refresh(next) }
    if (change === 'records-unknown') { next.records = null; next.health.push({ scope: 'records', status: 'unknown', reason: 'revoked' }); await f.refresh(next) }
    if (change === 'windows-unknown') { next.windows = null; next.health.push({ scope: 'windows', status: 'unknown', reason: 'unavailable' }); await f.refresh(next) }
    assertClosed(f.container)
    assert.doesNotMatch(f.container.textContent, /old-private-body/)
    if (change === 'session') await f.switchSession(view)
    else await f.refresh(view)
    assertClosed(f.container)
    assert.equal(entry(f.container, 'pending').getAttribute('aria-expanded'), 'false', 'recovery never resurrects an old selection')
  })
}

test('session prop and observer mismatch cannot expose the old selected snapshot', async t => {
  const view = snapshot(); view.records.decisions = [decision('sensitive-old-session', { pending: true, addressee: { kind: 'user' } })]
  const f = await mount(t, view)
  await click(entry(f.container, 'pending'))
  await f.render('different-session-with-old-observer')
  assertClosed(f.container)
  assert.doesNotMatch(f.container.textContent, /sensitive-old-session/)
})

test('rightPanel=false still permits all four local disclosures while collaboration is eligible', async t => {
  const view = snapshot(); view.policy.display.rightPanel = false
  const { container } = await mount(t, view)
  for (const kind of Object.keys(labels)) {
    await click(entry(container, kind))
    assert(region(container, kind))
  }
})

test('active recommendation policy adds one compact status marker and non-active states stay silent', async t => {
  const view = snapshot()
  view.ownerDecisionPolicy = { revision: 1, status: 'active', epochId: 'epoch', expiresAt: null, scope: 'new-decisions', reason: null }
  const f = await mount(t, view)
  const badge = f.container.querySelector('[data-recommendation-policy="active"]')
  assert(badge, 'active policy is visible in the decision/T/S row')
  assert.equal(badge.textContent, '推荐支持 启用')
  assert.match(badge.getAttribute('title'), /持续生效/)
  assert.match(badge.getAttribute('style'), /--dsw-alias-state-success-primary/)
  assert.equal(badge.getAttribute('aria-label'), '推荐支持预授权已启用（持续生效）')
  assert.equal(f.container.querySelectorAll('[data-recommendation-policy]').length, 1)
  const finite = structuredClone(view); finite.ownerDecisionPolicy.expiresAt = 5000
  await f.refresh(finite)
  const finiteBadge = f.container.querySelector('[data-recommendation-policy]')
  assert.equal(finiteBadge.textContent, '推荐支持 启用')
  assert.doesNotMatch(finiteBadge.getAttribute('title'), /持续生效/)
  assert.equal(finiteBadge.getAttribute('aria-label'), '推荐支持预授权已启用')
  for (const status of ['disabled', 'expired', 'feature-disabled', 'unknown']) {
    const next = structuredClone(view); next.ownerDecisionPolicy.status = status
    await f.refresh(next)
    assert.equal(f.container.querySelector('[data-recommendation-policy]'), null, status + ' is not portrayed as active')
  }
})
