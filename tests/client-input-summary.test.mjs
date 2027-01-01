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
const labels = { T: '查看 T 进行中任务', S: '查看 S 在跑子代理', pending: '查看待你裁决事项', awaiting: '查看记录核对' }
const regions = { T: '进行中任务', S: 'S 在跑详情', pending: '待你裁决详情', awaiting: '记录核对详情' }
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

function assertClosed(container) {
  for (const name of Object.values(regions)) assert.equal(container.querySelector('[aria-label="' + name + '"]') === null, true, 'no stale ' + name)
}
function decision(id, value = {}, workflowId = 'decision-flow') {
  return { decisionId: id, workflowId, revision: 3, creator: author, view: { read: false, hidden: false }, history: [{ revision: 3, recordedAt: 1234, author, references: ['evidence-ref'], value }],
    value: { question: '事项-' + id, status: '任务自定状态', ...value } }
}
for (const source of ['unknown', 'unbound']) test('stale pending decisions are hidden when the document is ' + source, async t => {
  const view = snapshot()
  view.instance.ownerSessionId = view.sessionId
  view.records.summary.decisionSource = 'current'
  view.records.summary.pendingUserDecisionCount = 1
  view.records.decisions = [decision('private', { status: 'partial', pending: true, addressee: { kind: 'user' }, result: { answer: 'Alpha approved', excluded: 'Beta open' } })]
  Object.assign(view.records.decisions[0], { source: 'decisions.md', documentRevision: 18, history: [] })
  const f = await mount(t, view)
  await click(entry(f.container, 'pending'))
  assert.match(region(f.container, 'pending').textContent, /待答范围.*Beta open.*decisions.md.*文档修订 18/s)
  const lost = structuredClone(view); lost.records.summary.decisionSource = source
  await f.refresh(lost)
  assert.doesNotMatch(f.container.textContent, /private|Beta open|待你裁决 1|记录核对/)
  assert.match(f.container.textContent, source === 'unbound' ? /未绑定.*原生提问/ : /裁决来源未知/)
})

test('decision reading follows language changes without translating the authored text or closing the item', async t => {
  const view = snapshot(), listeners = new Set()
  let active = 'en'
  const locale = { getSnapshot: () => ({ active }), resolveText: text => text[active],
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) } }
  view.records.decisions = [decision('locale', { question: '是否执行？', pending: true, addressee: { kind: 'user' },
    context: '保留原文', options: [{ key: 'a', label: '执行' }], recommendation: 'a', impact: '一天', result: '旧答复' })]
  const f = await mount(t, view, locale)
  await click(named(f.container, 'View pending decisions'))
  const item = named(f.container, 'Pending decisions').querySelector('details[data-decision-item]')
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
  assert.match(visibleText(detail), /decision-flow · long · 任务自定状态/)
  assert.doesNotMatch(visibleText(detail), /可读决策工作流/)
  assert.match(visibleText(detail), /题面版本 3/)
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
  assert.deepEqual([...item.querySelectorAll('details')].map(row => row.firstElementChild.textContent), ['已记录结果', '标识与来源'])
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

test('only definite zero overage disappears; positive advisory and unknown overage survive', async t => {
  const view = snapshot(), f = await mount(t, view)
  assert.doesNotMatch(named(f.container, '常驻协作提醒').textContent, /超出\s*0/)
  const positive = structuredClone(view); positive.windows.S.overage = 2; positive.windows.S.gap = -2
  await f.refresh(positive)
  assert.match(named(f.container, '常驻协作提醒').textContent, /超出\s*2/)
  const unknown = structuredClone(view); unknown.windows.T.overage = null; unknown.windows.S.overage = null
  await f.refresh(unknown)
  assert.match(named(f.container, '常驻协作提醒').textContent, /超出\s*未知/)
  assert.doesNotMatch(f.container.textContent, /超出\s*0|禁止派发|必须批准/)
})

function partialLog() {
  const view = snapshot()
  view.instance.ownerSessionId = view.sessionId
  view.deliveryMap = { configuration: 3, used: null, progress: null, capacity: 8,
    partial: { total: 4, unknown: 2, blocked: 1, inProgress: 1, idle: 0, completed: 0 },
    sources: [{ batch: 'B', source: 'plans/work.yaml', status: 'current', revision: 7, readAt: 300 }],
    rows: ['reference', 'inProgress', 'blocked', 'reference'].map((status, i) => ({
      batch: 'B', node: String(i), workflowId: 'flow', localTicketId: `B/${i}`, title: `Title ${i}`,
      stage: ['display', 'accepted', 'hold', 'lifted'][i], status, reason: i === 2 ? 'Wait for review' : null, owner: null,
    })),
  }
  return view
}
test('The T hint and details show completion for all nodes and discard the rate on an empty or partial reading', async t => {
  const view = partialLog()
  const map = view.deliveryMap
  delete map.partial
  map.used = 3
  map.progress = { completed: 65, inProgress: 3, blocked: 3 }
  map.rows = Array.from({ length: 112 }, (_, i) => ({ batch: 'B', node: String(i), workflowId: 'flow', localTicketId: `B/${i}`,
    stage: i < 65 ? 'returned' : i < 68 ? 'started' : i < 71 ? 'hold' : 'queued',
    status: i < 65 ? 'completed' : i < 68 ? 'inProgress' : i < 71 ? 'blocked' : 'idle', owner: null, title: null, reason: null }))
  const { container, refresh } = await mount(t, view)
  const hint = () => container.querySelector('[data-input-entrance=T]').getAttribute('aria-description')
  assert.match(hint(), /完成率 58\.04%/)
  await click(entry(container, 'T'))
  assert.match(visibleText(region(container, 'T')), /完成率 58\.04%/)
  map.rows = []; map.used = 0; map.progress = { completed: 0, inProgress: 0, blocked: 0 }
  await refresh(view)
  assert.doesNotMatch(hint() + visibleText(container), /%|NaN/)
  await refresh(partialLog())
  assert.match(hint(), /完成率未知/)
  assert.doesNotMatch(hint() + visibleText(container), /%/)
})

test('Partial T opens all node references with observed revision, without treating missing stages as idle', async t => {
  const { container } = await mount(t, partialLog())
  const trigger = container.querySelector('[data-input-entrance=T]')
  assert.equal(trigger.textContent, 'T 未知')
  assert.match(trigger.getAttribute('aria-description'), /仅供参考.*已知进行中 1.*状态未知 2/)
  await click(trigger)
  const panel = named(container, '节点状态（仅供参考）')
  assert.match(visibleText(panel), /T 未知.*完成率未知.*观察修订 7/)
  const cards = [...panel.querySelectorAll('article')].map(node => visibleText(node))
  assert.equal(cards.length, 4)
  assert.match(cards[0], /Title 0.*状态未知/)
  assert.match(cards[1], /Title 1.*进行中/)
  assert.match(cards[2], /Title 2.*阻塞.*Wait for review/)
  assert.match(cards[3], /Title 3.*状态未知/)
  assert.doesNotMatch(container.textContent, /T [01]|完成 0|未开始 0|当前没有进行中/)
})

test('T keeps current display-only nodes visible when a second source fails or conflicts', async t => {
  const view = partialLog()
  const map = view.deliveryMap
  delete map.partial
  map.rows = [map.rows[0]]
  const other = { batch: 'C', source: 'plans/other.yaml', status: 'unavailable', revision: null, readAt: null, issue: 'invalid event sequence' }
  map.sources.push(other)
  const { container, refresh } = await mount(t, view)
  await click(container.querySelector('[data-input-entrance=T]'))
  function check(issue) {
    const text = visibleText(named(container, '节点状态（仅供参考）'))
    assert.match(text, /仅供参考.*T 未知.*参考值 8.*观察修订 7.*B\/0.*Title 0.*状态未知/)
    assert.ok(text.includes('诊断：' + issue))
    assert.doesNotMatch(text, /当前没有进行中|共 \d+ 个|全部 \d+ 个|T \d|%/)
  }
  check(other.issue)
  Object.assign(other, { status: 'stale', revision: 9, readAt: 310, issue: 'content changed at revision 9' })
  await refresh(view)
  check(other.issue)
})

test('T still filters ordinary current rows when another source is stale', async t => {
  const view = partialLog()
  const map = view.deliveryMap
  delete map.partial
  map.rows = map.rows.filter(row => row.status !== 'reference')
  map.sources.push({ batch: 'C', source: 'plans/other.yaml', status: 'stale', revision: 9, readAt: 310 })
  const { container } = await mount(t, view)
  await click(entry(container, 'T'))
  const text = visibleText(region(container, 'T'))
  assert.match(text, /T 未知.*Title 1.*进行中.*进度未知/)
  assert.doesNotMatch(text, /Title 2|共 \d+ 个|T \d|%/)
})

test('Partial status details show known blockers only and drop the count after loss of coverage', async t => {
  const view = partialLog()
  const { container, refresh } = await mount(t, view)
  await click(container.querySelector('[data-node-status=blocked]'))
  const panel = named(container, '已知阻塞任务')
  assert.match(visibleText(panel), /已知阻塞任务1.*仅供参考.*观察修订 7.*Title 2.*Wait for review/)
  assert.equal(panel.querySelectorAll('article').length, 1)
  delete view.deliveryMap.partial
  view.deliveryMap.sources[0].status = 'stale'
  view.deliveryMap.sources[0].issue = 'revision-conflict'
  view.deliveryMap.rows = []
  await refresh(view)
  assert.doesNotMatch(container.textContent, /已知阻塞|Title 2|Wait for review/)
  assert.match(container.textContent, /进度未知/)
  assert.match(visibleText(panel), /诊断：revision-conflict/)
})

test('Only failed delivery details show the host diagnostic, never the raw source or stale node text', async t => {
  const view = partialLog()
  const map = view.deliveryMap
  delete map.partial
  Object.assign(map.sources[0], { status: 'unavailable', issue: 'invalid event sequence', revision: null, readAt: null, raw: 'PRIVATE DOCUMENT' })
  const { container, refresh } = await mount(t, view)
  assert.doesNotMatch(container.textContent, /invalid event sequence/)
  await click(entry(container, 'T'))
  const panel = container.querySelector('[data-wf-panel]')
  assert.match(visibleText(panel), /进度未知.*诊断：invalid event sequence/)
  assert.doesNotMatch(panel.textContent, /PRIVATE DOCUMENT|Title 2|Wait for review/)
  const recovered = partialLog()
  recovered.deliveryMap.sources[0].issue = 'outdated failure'
  await refresh(recovered)
  assert.doesNotMatch(container.textContent, /invalid event sequence|outdated failure/)
})

test('Git source details name the observed commit but never offer the working file instead', async t => {
  const view = partialLog()
  const commit = 'bea25b4d'.repeat(5)
  Object.assign(view.deliveryMap.sources[0], { source: 'work.json', checkout: { branch: 'release/team', read: 'git' }, commit })
  const { container } = await mount(t, view)
  await click(container.querySelector('[data-wf-source]'))
  const sources = container.querySelector('[data-wf-sources]')
  assert.match(sources.textContent, /work.json.*release\/team.*Git/)
  assert.ok(sources.textContent.includes(commit))
  assert.equal(sources.querySelector('[data-wf-path]'), null)
  await click(container.querySelector('[data-input-entrance=T]'))
  const panel = container.querySelector('[data-wf-panel]')
  assert.ok(panel.textContent.includes(commit))
  assert.equal(panel.querySelector('[data-wf-path]'), null)
})

test('unbound delivery never exposes legacy occupancy, progress, or fallback navigation', async t => {
  const view = snapshot()
  view.records.summary.statusCounts = [{ workflowId: 'old', label: 'Obsolete', statuses: [{ label: 'legacy', count: 5 }] }]
  const { container } = await mount(t, view)
  assert.equal(container.querySelector('[data-input-entrance=T]'), null)
  await click(entry(container, 'pending'))
  assert.equal(container.querySelector('[aria-label=切换到T]'), null)
  assert.doesNotMatch(container.textContent, /Obsolete|legacy|记录核对|T 2/)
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
  const target = named(f.container, '裁决设置')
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
  assert.match(entry(container, 'S').getAttribute('aria-description'), /宿主在跑数：70.*参考值 100.*直属 2.*更深 68.*深度未知 0/)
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
  const description = s().getAttribute('aria-description')
  assert.match(description, /宿主在跑数：70.*参考值 100.*直属 2.*更深 65.*深度未知 3/)
  assert.deepEqual([...s().querySelectorAll('small')].map(part => part.textContent), ['+65', '+?3'])
  const parts = [...s().querySelectorAll('small')]
  assert(parts.every(n => n.style.fontSize === '0.85em'))
  assert.equal(parts[0].style.opacity, '0.82')
  const mark = parts[1].querySelector('span')
  assert.equal(mark?.textContent, '?')
  assert.equal(mark.style.color, 'var(--dsw-alias-label-primary, CanvasText)')
  assert.equal(mark.style.marginInlineEnd, '2px')
  assert.equal(parts[1].style.opacity, '')
  assert.equal(mark.style.fontSize, mark.nextElementSibling.style.fontSize)
  assert.equal(mark.nextElementSibling.textContent, '3')
  await click(s())
  assert(region(f.container, 'S').textContent.includes(description))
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
    if (depth) assert(s().getAttribute('aria-description').includes(`直属 ${depth.direct} · 更深 ${depth.deeper} · 深度未知 ${depth.unknown}`))
    else assert.match(s().getAttribute('aria-description'), /宿主在跑数：70.*参考值 100.*深度不可用/)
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
  assert.match(detail.textContent, /事项-new-arrival/)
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
  assert.doesNotMatch(region(f.container, 'pending').textContent, /事项-before/)
  assert.match(region(f.container, 'pending').textContent, /事项-after/)
  assert.equal(region(f.container, 'pending').querySelector('[data-decision-item]').open, false)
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

test('rightPanel=false still permits authorized local disclosures while collaboration is eligible', async t => {
  const view = snapshot(); view.policy.display.rightPanel = false
  const { container } = await mount(t, view)
  for (const kind of ['pending', 'S']) {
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
