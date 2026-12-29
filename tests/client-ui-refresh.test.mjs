import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import * as React from 'react'
import { Window } from 'happy-dom'
import { buildClient } from '../scripts/build-client.mjs'
import { PRIMITIVES_ID, clientPrimitives } from './fixtures/client-primitives.mjs'

// Frozen §6 seam: actual InputSummary → InputSnapshot → ObservedInputSummary and public input facade.
// No formatter-only proof, private state probes, live Profile or graphical-browser claims.
const built = await buildClient()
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
async function mount(t, initial = snapshot(), actions, component = 'InputSummary', initialFailure = null, workflowLocale) {
  const window = new Window({ url: 'http://localhost/', settings: { disableCSSFileLoading: true, disableJavaScriptFileLoading: true } })
  const globals = { window, document: window.document, navigator: window.navigator, HTMLElement: window.HTMLElement,
    HTMLInputElement: window.HTMLInputElement, Node: window.Node, Event: window.Event, MouseEvent: window.MouseEvent, IS_REACT_ACT_ENVIRONMENT: true }
  const previous = new Map(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]))
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
  const warnings = [], originalError = console.error, originalWarn = console.warn
  console.error = console.warn = (...args) => warnings.push(args.map(String).join(' '))
  let current = initial, fail = initialFailure === 'full', failSummary = initialFailure === 'summary', version = 0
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
  const scheduler = new client.SummaryScheduler(async request => {
    if (failSummary === 'deadline') return new Promise(() => {})
    if (failSummary) throw new Error('controlled summary transport failure')
    return { ok: true, value: { rows: request.sessions.map(({sessionId}) => ({ sessionId, status: 'current', version: (++version).toString(16).padStart(64, '0'), summary: {
      sessionId, instance: current.instance, caller: current.caller,
      policy: { configurationRevision: version, controlWorkspaceId: current.instance.controlWorkspaceId, workspaceVerified: true,
        extensionEnabled: true, workspaceEnabled: true, collaborationEnabled: true, display: current.policy.display },
      records: { businessRevision: 7, viewerRevision: 0, summary: { countingScope: 'instance', pendingUserDecisionCount: current.records.summary.pendingUserDecisionCount, decisionSource: current.records.summary.decisionSource ?? 'current' } }, health: [],
    } })) } }
  }, 600000)
  const summary = scheduler.observe(initial.sessionId)
  const settle = async () => React.act(async () => { await new Promise(resolve => setTimeout(resolve, 20)) })
  const sideEffects = []
  const remote = new Proxy({}, { get: (_target, method) => (...args) => {
    if (method === 'deliverySettings' && args[0].sessionId === current.sessionId && Object.keys(args[0].request).length === 0) return Promise.resolve({ ok: false, error: new Error('No delivery settings in this fixture') })
    if (method === 'readSupervision') return Promise.resolve({ok: true, value: null}); sideEffects.push({ method, args }); assert.fail('inline viewing must not invoke Remote writes/history/model wake: ' + String(method)) } })
  const openDetails = () => { sideEffects.push('openDetails'); assert.fail('inline viewing must not open the sidebar') }
  const { createRoot } = await import('react-dom/client')
  const container = window.document.createElement('div'); window.document.body.append(container)
  const root = createRoot(container)
  const render = async (sessionId = current.sessionId) => React.act(async () => root.render(React.createElement(client[component], { sessionId, summary, observer, workflowLocale, observe: () => observer, openDetails, remote, inputActions: actions, useTabInfo: () => ({tab: {visible: true}}) })))
  t.after(async () => {
    try { await React.act(async () => root.unmount()); for (const row of observers) row.dispose(); scheduler.dispose(); await window.happyDOM.close() }
    finally {
      console.error = originalError; console.warn = originalWarn
      for (const [key, descriptor] of previous) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key] }
    }
    assert.deepEqual(warnings, [], 'real React must render without warnings/errors')
    assert.deepEqual(sideEffects, [], 'read-only inspection has no writes, history requests, model wake or automatic sidebar effects')
  })
  await render(); await settle()
  return { container, window, root, render,
    refresh: async next => { current = next; fail = false; await React.act(async () => observer.refresh()) },
    summaryDeadline: async advance => { failSummary = 'deadline'; await React.act(async () => { summary.refresh(); advance(0); await Promise.resolve(); advance(10000) }) },
    summaryFailure: async () => { failSummary = true; await React.act(async () => summary.refresh()); await settle() },
    summaryRefresh: async next => { current = next; failSummary = false; await React.act(async () => summary.refresh()); await settle() },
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


function decisionView(recommendation = 'B') {
  const view = snapshot()
  view.records.decisions = [{ workflowId: 'work', decisionId: 'choice-1', revision: 7, history: [],
    value: { question: '选择发布方向', status: 'open', pending: true, addressee: {kind: 'user'},
      options: [{key: 'A', label: '保持现状\n完整的第二行'}, {key: 'B', label: '隔离发布'}, {key: 'C', label: '稍后决定'}], recommendation } }]
  return view
}
function collectionView(count) {
  const view = decisionView(), [example] = view.records.decisions
  view.instance.ownerSessionId = view.sessionId
  view.policy.workspaceVerified = true
  Object.assign(view.records.summary, { decisionSource: 'current', pendingUserDecisionCount: count, pendingDecisionCount: count })
  view.records.decisions = Array.from({ length: count }, (_, index) => {
    const decisionId = 'DEC-20261228-' + String(index + 1).padStart(4, '0')
    return { ...example, decisionId, revision: 2, documentRevision: 70 + index, episode: decisionId + ':p2',
      source: 'docs/decisions/2026-12/' + decisionId + '.yaml', value: { ...example.value, question: '范围 ' + (index + 1) + '？' } }
  })
  return view
}
for (const seat of ['InputSummary', 'Details']) test('pending decision pages render a bounded list and draft only the chosen file: ' + seat, async t => {
  const view = collectionView(21), inserts = []
  const ui = await mount(t, view, { captureInsertion: () => ({ start: 2, end: 2, draftRev: 3 }),
    insertText: text => { inserts.push(text); return true } }, seat)
  if (seat === 'InputSummary') await click(entry(ui.container, 'pending'))
  const queue = seat === 'InputSummary' ? region(ui.container, 'pending') : named(ui.container, '待你裁决')
  const items = () => [...queue.querySelectorAll('[data-decision-item]')]
  assert.equal(items().length, 10)
  assert.equal(queue.querySelectorAll('[data-decision-option]').length, 0, 'collapsed page does not mount reply bodies')
  assert.match(visibleText(ui.container), /待你裁决 21/)
  assert.equal(named(queue, '上一页').disabled, true)
  assert.doesNotMatch(queue.textContent, /DEC-20261228-0011|不一致/)
  await click(named(queue, '下一页'))
  assert.equal(items().length, 10)
  assert.match(visibleText(items()[0]), /DEC-20261228-0011.*题面版本 2.*文档修订 80.*来源：docs\/decisions\/2026-12\/DEC-20261228-0011.yaml/s)
  assert.doesNotMatch(queue.textContent, /范围 1？|范围 21？/)
  await click(items()[0].querySelector('summary'))
  assert.equal(queue.querySelectorAll('[data-decision-option]').length, 3, 'only the selected body mounts')
  await click(named(items()[0], '插入选项：隔离发布'))
  assert.deepEqual(inserts, ['关于待裁决项：docs/decisions/2026-12/DEC-20261228-0011.yaml · work/DEC-20261228-0011 @2 “范围 11？”\n我认可 “隔离发布”'])
  await click(named(queue, '下一页'))
  assert.equal(items().length, 1)
  assert.match(visibleText(queue), /范围 21？/)
  assert.equal(named(queue, '下一页').disabled, true)
  await click(named(queue, '上一页'))
  assert.match(visibleText(queue), /范围 11？/)
})

for (const seat of ['InputSummary', 'Details']) test('a new decision snapshot restarts paging without reusing an old question or draft: ' + seat, async t => {
  const view = collectionView(12), inserts = []
  const ui = await mount(t, view, { captureInsertion: () => ({ start: 0, end: 0, draftRev: 1 }),
    insertText: text => { inserts.push(text); return true } }, seat)
  if (seat === 'InputSummary') await click(entry(ui.container, 'pending'))
  const queue = () => seat === 'InputSummary' ? region(ui.container, 'pending') : named(ui.container, '待你裁决')
  const first = () => queue().querySelector('[data-decision-item]')
  await click(named(queue(), '下一页'))
  await click(first().querySelector('summary'))
  const stale = named(first(), '插入选项：隔离发布')
  await ui.refresh(structuredClone(view))
  assert.match(visibleText(first()), /范围 11？.*隔离发布/s, 'unchanged refresh preserves the open question')
  const changed = structuredClone(view)
  changed.records.decisions[0].documentRevision++
  await ui.refresh(changed)
  assert.match(visibleText(first()), /范围 1？.*文档修订 71/s, 'even an off-page file revision invalidates the cut')
  await click(stale)
  assert.deepEqual(inserts, [])
  await click(named(queue(), '下一页'))
  const reordered = structuredClone(changed)
  reordered.records.decisions.reverse()
  await ui.refresh(reordered)
  assert.match(visibleText(first()), /范围 12？/)
  await click(first().querySelector('summary'))
  const replaced = structuredClone(reordered)
  const row = replaced.records.decisions[0]
  row.source = 'moved/' + row.source
  row.value.question = '改用新来源？'
  await ui.refresh(replaced)
  assert.equal(first().open, false, 'same number in a different source must not inherit a disclosure')
  assert.match(visibleText(first()), /改用新来源？.*来源：moved\//s)
  await click(first().querySelector('summary'))
  const reopened = structuredClone(replaced)
  reopened.records.decisions[0].episode = 'reopened'
  await ui.refresh(reopened)
  assert.equal(first().open, false, 'a new proposal is not the previous open question')
  assert.deepEqual(inserts, [])
})

for (const seat of ['InputSummary', 'Details']) test('missing or unknown decision results never claim an empty queue: ' + seat, async t => {
  const view = collectionView(11)
  const locale = { subscribe: () => () => {}, getSnapshot: () => ({ active: 'en' }), resolveText: text => text.en }
  const ui = await mount(t, view, undefined, seat, null, locale)
  if (seat === 'InputSummary') await click(named(ui.container, 'View pending decisions'))
  await click(named(ui.container, 'Next page'))
  const pages = named(ui.container, 'Decision pages')
  assert.equal(pages.style.flexWrap, 'wrap')
  assert.equal(named(pages, 'Previous page').disabled, false)
  assert.match(visibleText(ui.container), /Page 2 of 2.*Question revision 2.*Document revision 80.*Source: docs\/decisions/s)
  const missing = structuredClone(view)
  missing.records.decisions = []
  await ui.refresh(missing)
  assert.match(ui.container.textContent, /summary.*11.*list.*0/i)
  assert.doesNotMatch(ui.container.textContent, /No pending|范围 11？|Next page/)
  const unknown = structuredClone(view)
  Object.assign(unknown.records.summary, { decisionSource: 'unknown', pendingUserDecisionCount: 0 })
  if (seat === 'InputSummary') await ui.summaryRefresh(unknown)
  await ui.refresh(unknown)
  assert.match(ui.container.textContent, /Decision source unknown/)
  assert.doesNotMatch(ui.container.textContent, /No pending|Pending your decision 0|DEC-20261228|范围 11？/)
  assert.equal(ui.container.querySelector('[data-decision-item], [aria-label="Decision pages"]'), null)
})

for (const seat of ['InputSummary', 'Details']) test('a removed question never reopens on its own when the same number returns: ' + seat, async t => {
  const view = collectionView(11)
  const ui = await mount(t, view, undefined, seat)
  if (seat === 'InputSummary') await click(entry(ui.container, 'pending'))
  const first = () => ui.container.querySelector('[data-decision-item]')
  await click(first().querySelector('summary'))
  assert.equal(first().open, true)
  const missing = structuredClone(view)
  missing.records.decisions.shift()
  missing.records.summary.pendingUserDecisionCount--
  await ui.refresh(missing)
  assert.doesNotMatch(ui.container.textContent, /范围 1？/)
  await ui.refresh(view)
  assert.match(visibleText(first()), /范围 1？/)
  assert.equal(first().open, false)
})

for (const seat of ['Details', 'SettingsInspection']) test('pending-only snapshots make no claim about history and still group returned closed records: ' + seat, async t => {
  const view = collectionView(1)
  const ui = await mount(t, view, undefined, seat)
  assert.match(named(ui.container, '待你裁决').textContent, /范围 1？/)
  assert.ok(!ui.container.querySelector('[aria-label="其他裁决记录"]'))
  await ui.refresh(collectionView(0))
  assert.ok(!ui.container.querySelector('[aria-label="其他裁决记录"]'))
  const next = collectionView(1)
  next.records.decisions.push({ workflowId: 'old', decisionId: 'Q3', source: 'questions.md', revision: 1, documentRevision: 2,
    value: { question: '已答题', status: 'resolved', pending: false, addressee: { kind: 'user' } } })
  await ui.refresh(next)
  const other = named(ui.container, '其他裁决记录')
  assert.match(other.textContent, /1 条.*已答题/s)
  assert.doesNotMatch(named(ui.container, '待你裁决').textContent, /已答题/)
})

for (const seat of ['InputSummary', 'Details', 'SettingsInspection']) test('Chinese document summaries explain decision events but preserve authored status: ' + seat, async t => {
  const view = collectionView(4)
  const states = ['proposed', 'partial', 'reopened', '自定待校验']
  view.records.decisions.forEach((row, index) => { row.value.status = states[index] })
  const ui = await mount(t, view, undefined, seat)
  if (seat === 'InputSummary') await click(entry(ui.container, 'pending'))
  const summaries = [...ui.container.querySelectorAll('[data-decision-item] > summary')].map(item => item.textContent)
  assert.equal(summaries.length, 4)
  assert.match(summaries.join(' '), /待答.*部分答复.*已重开.*自定待校验/s)
  assert.doesNotMatch(summaries.join(' '), /proposed|partial|reopened/)
})

test('decision options uniquely recommend first and insert exactly two plain-text lines without submitting', async t => {
  const calls = [], span = { start: 4, end: 4, draftRev: 8 }
  const actions = { captureInsertion: () => span, insertText: (text, captured) => { calls.push({text, captured}); return true },
    setDraft: () => assert.fail('must not replace the whole draft'), submit: () => assert.fail('must not submit') }
  const ui = await mount(t, decisionView(), actions)
  await click(entry(ui.container, 'pending'))
  const options = [...region(ui.container, 'pending').querySelectorAll('[data-decision-option]')]
  assert.deepEqual(options.map(node => node.dataset.decisionOption), ['B', 'A', 'C'])
  assert.match(options[0].textContent, /推荐/)
  assert.match(options[1].textContent, /保持现状\n完整的第二行/)
  await click(named(ui.container, '插入选项：隔离发布'))
  assert.deepEqual(calls, [{text: '关于待裁决项：work/choice-1 @7 “选择发布方向”\n我认可 “隔离发布”', captured: span}])
  await click(named(ui.container, '我有自己的看法……'))
  assert.equal(calls[1].text, '关于待裁决项：work/choice-1 @7 “选择发布方向”\n我认为：')
  assert.match(ui.container.textContent, /仅插入|尚未发送/)
})

for (const seat of ['InputSummary', 'Details']) test('multiline dynamic text stays exactly two template lines without changing reading text: ' + seat, async t => {
  const view = decisionView()
  const question = '发布方向\r\n保留原文\r下一段\u2028段落\u2029末段\u0085结尾'
  view.records.decisions[0].value.question = question
  const calls = []
  const span = {start: 0, end: 0, draftRev: 1}
  const actions = {captureInsertion: () => span, insertText: (text, captured) => {calls.push({text, captured}); return true},
    setDraft: () => assert.fail('must not replace draft'), submit: () => assert.fail('must not send')}
  const ui = await mount(t, view, actions, seat)
  if (seat === 'InputSummary') await click(entry(ui.container, 'pending'))
  const option = ui.container.querySelector('[data-decision-option="A"]')
  assert.match(option.textContent, /保持现状\n完整的第二行/)
  assert(ui.container.textContent.includes(question), 'reading keeps the original authored question')
  await click(option.querySelector('button'))
  assert.deepEqual(calls[0], {text: '关于待裁决项：work/choice-1 @7 “发布方向 保留原文 下一段 段落 末段 结尾”\n我认可 “保持现状 完整的第二行”', captured: span})
  await click(named(ui.container, '我有自己的看法……'))
  assert.equal(calls[1].text, '关于待裁决项：work/choice-1 @7 “发布方向 保留原文 下一段 段落 末段 结尾”\n我认为：')
  for (const {text} of calls) { assert.equal(text.split('\n').length, 2); assert.doesNotMatch(text, /[\r\u0085\u2028\u2029]/) }
})

test('native session details reading connects the same safe input template actions', async t => {
  const calls = []
  const actions = {captureInsertion: () => ({start: 0, end: 0, draftRev: 1}), insertText: text => {calls.push(text); return true}}
  const ui = await mount(t, decisionView(), actions, 'Details')
  await click(named(ui.container, '插入选项：隔离发布'))
  assert.deepEqual(calls, ['关于待裁决项：work/choice-1 @7 “选择发布方向”\n我认可 “隔离发布”'])
})

test('nonempty selections are not replaced and insertText false reports failure without retries', async t => {
  let span = {start: 2, end: 7, draftRev: 3}, calls = 0
  const actions = {captureInsertion: () => span, insertText: () => {calls++; return false}, setDraft: () => assert.fail('no full draft overwrite')}
  const ui = await mount(t, decisionView(), actions)
  await click(entry(ui.container, 'pending'))
  await click(named(ui.container, '插入选项：隔离发布'))
  assert.equal(calls, 0)
  assert.match(ui.container.textContent, /取消.*非空选区/)
  span = {start: 7, end: 7, draftRev: 4}
  await click(named(ui.container, '插入选项：隔离发布'))
  assert.equal(calls, 1)
  assert.match(ui.container.textContent, /未插入：草稿已变更或输入框已锁定/)
})

test('old hosts retain complete decision reading but disable templates without the public capability', async t => {
  const ui = await mount(t, decisionView(), {setDraft: () => assert.fail('old host must not use destructive fallback')})
  await click(entry(ui.container, 'pending'))
  assert.equal(named(ui.container, '插入选项：隔离发布').disabled, true)
  assert.equal(named(ui.container, '我有自己的看法……').disabled, true)
  assert.match(ui.container.textContent, /宿主缺少公开输入 API/)
})

for (const [first, second] of [['相同', '相同'], ['相同\r\n文案', '相同 文案']]) test('ambiguous option drafts and accessible names identify the exact key: ' + JSON.stringify(first), async t => {
  const view = decisionView('B'), calls = []
  view.records.decisions[0].value.options = [{ key: 'A', label: first }, { key: 'B', label: second }, { key: 'C', label: '其他' }]
  const ui = await mount(t, view, { captureInsertion: () => ({ start: 0, end: 0, draftRev: 1 }),
    insertText: text => { calls.push(text); return true }, submit: () => assert.fail('must not submit') })
  await click(entry(ui.container, 'pending'))
  const labels = [...ui.container.querySelectorAll('[data-decision-option] button')].map(node => node.getAttribute('aria-label'))
  assert.deepEqual(labels, ['插入选项：B：' + second, '插入选项：A：' + second, '插入选项：C：其他'])
  for (const label of labels) await click(named(ui.container, label))
  assert.deepEqual(calls.map(text => text.split('\n').slice(1)), [['我认可 “B：' + second + '”'], ['我认可 “A：' + second + '”'], ['我认可 “C：其他”']])
})

test('option labels cannot impersonate the keyed draft of a different choice', async t => {
  const view = decisionView('B'), calls = []
  view.records.decisions[0].value.options = [{ key: 'A', label: '同意' }, { key: 'B', label: '同意' }, { key: 'C', label: 'A：同意' }]
  const ui = await mount(t, view, { captureInsertion: () => ({ start: 0, end: 0, draftRev: 1 }),
    insertText: text => { calls.push(text); return true }, submit: () => assert.fail('must not submit') })
  await click(entry(ui.container, 'pending'))
  const buttons = [...ui.container.querySelectorAll('[data-decision-option] button')]
  assert.equal(buttons.length, 3)
  for (const button of buttons) await click(button)
  assert.equal(new Set(calls).size, 3)
  assert.equal(new Set(buttons.map(button => button.getAttribute('aria-label'))).size, 3)
})

test('recommendation keys take precedence over a different option with the same label', async t => {
  const view = decisionView('B')
  view.records.decisions[0].value.options = [{ key: 'A', label: 'B' }, { key: 'B', label: 'choose this' }]
  const ui = await mount(t, view)
  await click(entry(ui.container, 'pending'))
  const options = [...ui.container.querySelectorAll('[data-decision-option]')]
  assert.deepEqual(options.map(node => node.dataset.decisionOption), ['B', 'A'])
  assert.match(options[0].textContent, /推荐 · B：choose this/)
  assert.doesNotMatch(options[1].textContent, /推荐 ·/)
})

for (const recommendation of ['建议选择 B，因为更安全', 'duplicate', 'last', ' B ']) test('ambiguous/free-text recommendation preserves original option order: ' + recommendation, async t => {
  const view = decisionView(recommendation)
  view.records.decisions[0].value.options = [{key: 'A', label: 'duplicate'}, {key: 'B', label: 'duplicate'}, {key: 'C', label: 'last'}]
  const ui = await mount(t, view)
  await click(entry(ui.container, 'pending'))
  assert.deepEqual([...region(ui.container, 'pending').querySelectorAll('[data-decision-option]')].map(node => node.dataset.decisionOption), ['A', 'B', 'C'])
  assert.match(ui.container.textContent, new RegExp('建议：' + recommendation))
  assert.doesNotMatch([...ui.container.querySelectorAll('[data-decision-option]')].map(node => node.textContent).join(''), /推荐 ·/)
  assert.match(region(ui.container, 'pending').textContent, /未指向唯一选项.*未标记推荐/)
})

test('a choice without a recorded recommendation says so without marking any option', async t => {
  const view = decisionView()
  delete view.records.decisions[0].value.recommendation
  const ui = await mount(t, view)
  await click(entry(ui.container, 'pending'))
  const choices = region(ui.container, 'pending')
  assert.match(choices.textContent, /未记录推荐选项/)
  assert.deepEqual([...choices.querySelectorAll('[data-decision-option]')].map(node => node.dataset.decisionOption), ['A', 'B', 'C'])
  assert.doesNotMatch(choices.textContent, /推荐 ·/)
})

for (const seat of ['Details', 'SettingsInspection']) test('only a verified ordinary owner sees unbound delivery, not disabled or inaccessible sources: ' + seat, async t => {
  const view = snapshot()
  view.instance.ownerSessionId = view.sessionId
  view.policy.workspaceVerified = true
  view.policy.tools = { record: true, window: true }
  view.policy.features.windows = { requested: true, status: 'configured', reason: null }
  view.policy.features.ticketProgress = { requested: true, status: 'configured', reason: null }
  view.records.summary.decisionSource = 'unbound'
  const f = await mount(t, view, undefined, seat)
  assert.match(f.container.textContent, /交付文档未绑定/)
  for (const permission of ['record', 'window']) {
    const revoked = structuredClone(view)
    revoked.policy.tools[permission] = false
    await f.refresh(revoked)
    assert.match(f.container.textContent, /无法确认交付文档绑定/)
    assert.doesNotMatch(f.container.textContent, /交付文档未绑定/)
  }
  for (const [feature, label] of [['windows', /参考窗口已关闭/], ['ticketProgress', /交付文档进度已关闭/]]) {
    const off = structuredClone(view)
    off.policy.features[feature] = { requested: false, status: 'disabled', reason: 'feature-disabled' }
    await f.refresh(off)
    assert.match(f.container.textContent, label)
    assert.doesNotMatch(f.container.textContent, /交付文档未绑定/)
  }
  const unknown = structuredClone(view); unknown.health.push({ scope: 'records', status: 'restricted', reason: 'denied' })
  await f.refresh(unknown)
  assert.doesNotMatch(f.container.textContent, /交付文档未绑定/)
  for (const mode of ['child', 'team']) {
    const outside = structuredClone(view)
    if (mode === 'child') outside.instance.ownerSessionId = 'another-session'
    else outside.team = { role: 'lead', used: null }
    await f.refresh(outside)
    assert.match(f.container.textContent, mode === 'team' ? /仅适用于普通会话/ : /仅普通主会话/)
    assert.doesNotMatch(f.container.textContent, /交付文档未绑定|裁决文档未绑定/)
    outside.records.summary.decisionSource = 'unknown'
    outside.records.summary.decisionIssues = ['private/questions.md']
    await f.refresh(outside)
    assert.doesNotMatch(f.container.textContent, /private\/questions.md/)
  }
})

for (const seat of ['Details', 'SettingsInspection', 'InputSummary']) test('unknown decision documents identify only currently authorized sources: ' + seat, async t => {
  const view = decisionView()
  view.instance.ownerSessionId = view.sessionId
  view.records.summary.decisionSource = 'unknown'
  view.records.summary.decisionIssues = ['plan/one.md', 'plan/two.md']
  view.policy.features.pendingDecisions = { status: 'configured', requested: true, reason: null }
  const ui = await mount(t, view, undefined, seat)
  if (seat === 'InputSummary') {
    assert.doesNotMatch(ui.container.textContent, /plan\//)
    await click(named(ui.container, '裁决设置'))
  }
  assert.match(ui.container.textContent, /plan\/one.md.*plan\/two.md/s)
  assert.doesNotMatch(ui.container.textContent, /选择发布方向/)
  const disabled = structuredClone(view)
  disabled.policy.features.pendingDecisions = { status: 'disabled', requested: false, reason: 'feature-disabled' }
  await ui.refresh(disabled)
  assert.doesNotMatch(ui.container.textContent, /plan\//)
  const revoked = structuredClone(view)
  revoked.health = [{ scope: 'records', status: 'restricted', reason: 'revoked' }]
  await ui.refresh(revoked)
  assert.doesNotMatch(ui.container.textContent, /plan\/|选择发布方向/)
})

test('summary deadline withdraws the collaboration section without verified eligibility', async t => {
  const ui = await mount(t)
  const section = named(ui.container, '协作进度摘要')
  // Preserve cancellation of pre-existing real scheduler timers while advancing only new deadlines.
  const realSetTimeout = globalThis.setTimeout, realClearTimeout = globalThis.clearTimeout, realNow = Date.now
  let now = realNow()
  Date.now = () => now
  const timers = new Map()
  globalThis.setTimeout = (fn, ms) => { const token = {}; timers.set(token, {fn, due: now + ms}); return token }
  globalThis.clearTimeout = token => { if (!timers.delete(token)) realClearTimeout(token) }
  try { await ui.summaryDeadline(ms => { now += ms; for (const [token, timer] of [...timers]) if (timer.due <= now) { timers.delete(token); timer.fn() } }) }
  finally { globalThis.setTimeout = realSetTimeout; globalThis.clearTimeout = realClearTimeout; Date.now = realNow }
  assert.equal(section.isConnected, false)
  assert.equal(ui.container.querySelector('[aria-label="协作进度摘要"]'), null)
  assert.doesNotMatch(ui.container.textContent, /T 2|S 70|待你裁决 3/)
})

for (const failure of ['full', 'summary']) test('initial ' + failure + ' read failure cannot invent a display shell', async t => {
  const ui = await mount(t, snapshot(), undefined, 'InputSummary', failure)
  assert.equal(ui.container.querySelector('[aria-label="协作进度摘要"]') === null, true)
})

test('actual input chain clears selected body and actions on summary caller identity changes', async t => {
  const ui = await mount(t, decisionView(), {captureInsertion: () => ({start: 0, end: 0, draftRev: 1}), insertText: () => assert.fail('identity changes cannot insert')})
  await click(entry(ui.container, 'pending'))
  assert.match(region(ui.container, 'pending').textContent, /选择发布方向/)
  const next = snapshot(); next.caller.principalId = 'another-user'
  await ui.summaryRefresh(next)
  assert.doesNotMatch(ui.container.textContent, /选择发布方向/)
  assert.equal(ui.container.querySelector('[aria-label="待你裁决详情"]') === null, true)
  await ui.summaryFailure()
  assert.equal(ui.container.querySelector('[aria-label="协作进度摘要"]'), null)
})

test('T stays hidden without a document even with old leases and reference handles', async t => {
  const view = snapshot()
  view.records.capabilities = {taskReferences: true}; view.records.summary.totalTaskReferences = 1
  view.records.taskReferences = [{ workflowId: 'work', localTicketId: 'local-handle', revision: 1,
    value: { label: 'Ship readable controls', source: {kind: 'external', instance: 'tracker', project: 'UI', taskId: 'UI-42'}, locator: 'https://tracker/99999' }, history: [] }]
  view.windows.tickets = [{ workflowId: 'work', localTicketId: 'local-handle', held: true, generation: 1 }, { workflowId: 'work', localTicketId: 'unresolved', held: true, generation: 2 }]
  view.windows.T.used = 9
  const ui = await mount(t, view)
  assert.equal(ui.container.querySelector('[data-input-entrance=T]'), null)
  assert.doesNotMatch(ui.container.textContent, /UI-42|Ship readable controls|local-handle|T 9/)
})

test('detail title uses the same decision and S navigation without retired record checks', async t => {
  const ui = await mount(t)
  const reminders = named(ui.container, '常驻协作提醒')
  const topButtons = [...reminders.querySelectorAll('button')]
  assert.deepEqual(topButtons.map(node => node.getAttribute('aria-label')), [labels.pending, labels.S])
  await click(entry(ui.container, 'S'))
  const navigation = named(ui.container, '协作详情导航')
  assert.deepEqual([...navigation.querySelectorAll('button')].map(node => node.textContent), ['裁决', '✓ S'])
  await click(named(navigation, '切换到裁决'))
  const decision = region(ui.container, 'pending')
  assert.equal(decision.querySelector('[aria-label=查看记录核对]'), null)
  assert.equal(named(ui.container, '切换到裁决').getAttribute('aria-pressed'), 'true')
  await click(named(ui.container, '切换到S'))
  assert(region(ui.container, 'S'))
  await click(named(ui.container, '关闭详情'))
  assert.equal(named(ui.container, '查看 S 在跑子代理').getAttribute('aria-expanded'), 'false')
})

test('actual input chain distinguishes full-read recovery from loss of summary eligibility', async t => {
  const ui = await mount(t)
  const section = named(ui.container, '协作进度摘要')
  await click(entry(ui.container, 'S'))
  assert.match(ui.container.textContent, /宿主在跑数：70/)
  await ui.unreadable()
  assert.equal(named(ui.container, '协作进度摘要'), section, 'section survives the full observer failure')
  assert.match(section.textContent, /暂不可用|恢复/)
  assert.doesNotMatch(section.textContent, /T 2|S 70|待你裁决 3|实例总占用/)
  assert.equal(section.querySelectorAll('button,a').length, 0)
  await ui.refresh(snapshot())
  assert.match(section.textContent, /S 2\+68/)
  await ui.summaryFailure()
  assert.equal(section.isConnected, false, 'summary eligibility is no longer proven')
  assert.doesNotMatch(ui.container.textContent, /T 2|S 70|待你裁决 3/)
  await ui.summaryRefresh(snapshot())
  assert.match(named(ui.container, '协作进度摘要').textContent, /S 2\+68/)
  const disabled = snapshot(); disabled.policy.display.inputSummary = false
  await ui.summaryRefresh(disabled)
  assert.equal(ui.container.querySelector('[aria-label="协作进度摘要"]'), null)
  await ui.summaryFailure()
  assert.equal(ui.container.querySelector('[aria-label="协作进度摘要"]'), null, 'an unknown read cannot restore explicitly withdrawn display')
})
