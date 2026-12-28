import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFile } from 'node:fs/promises'
import * as React from 'react'
import { Window } from 'happy-dom'
import { buildClient } from '../scripts/build-client.mjs'
import { PRIMITIVES_ID, clientPrimitives } from './fixtures/client-primitives.mjs'

// Accepted recovery seam: unchanged closed browser bundle, real mounted React and public observation ports.
// No formatter-only proof, private state probes, live Profile or graphical-browser claims.
const code = process.env.DSH_CONTROLS_CLIENT_BUNDLE
  ? await readFile(process.env.DSH_CONTROLS_CLIENT_BUNDLE, 'utf8')
  : (await buildClient()).code
let registration
vm.runInThisContext('(function(window){' + code + '\n})')({ __ModuleLoader__: { load: value => { registration = value } } })
const primitives = clientPrimitives(React)
const client = registration.factory(name => {
  if (name === 'react') return React
  if (name === PRIMITIVES_ID) return primitives
  throw new Error('Unexpected runtime dependency ' + name)
})
const labels = { T: '查看 T 进行中节点', S: '查看 S 在跑子代理', pending: '查看待你裁决事项', awaiting: '查看记录核对' }
const regions = { T: '进行中节点', S: 'S 在跑详情', pending: '待你裁决详情', awaiting: '记录核对详情' }
const author = { kind: 'user', principalId: 'user:test', sessionId: null }
function snapshot() {
  const instance = { instrumentInstanceId: 'inline-instance', ownerSessionId: 'inline-owner', controlWorkspaceId: 'inline-workspace' }
  return { sessionId: 'inline-session', instance, caller: author, policyGrants: { schemaVersion: 1, revision: 0, grants: [] },
    policy: { controlWorkspaceId: instance.controlWorkspaceId, extensionEnabled: true, workspaceEnabled: true, collaborationEnabled: true, features: {},
      windows: { ticketWindowSize: 8, runningSubagentLimit: 100 },
      display: { header: true, inputSummary: true, rightPanel: true, sessionList: false, timeline: true } },
    deliveryMap: { used: 1, capacity: 8, progress: { inProgress: 1, blocked: 1, completed: 0 },
      sources: [{ batch: 'batch', source: 'plan/delivery.md', status: 'current', revision: 3, readAt: 1000 }],
      rows: ['inProgress', 'blocked'].map((status, index) => ({ batch: 'batch', workflowId: 'work', node: 'node-' + index,
        localTicketId: 'node-' + index, status, stage: index ? 'paused' : 'claimed' })) },
    records: { instance, scope: { kind: 'coordinator' }, businessRevision: 7, viewerRevision: 0, workflows: [], tickets: [], decisions: [], decisionViews: [],
      summary: { countingScope: 'instance', totalTickets: 0, statusCounts: [], pendingDecisionCount: 5,
        pendingUserDecisionCount: 3, pendingForPrincipalCount: 3, awaitingImplementationCount: 2 } },
    windows: { instance, revision: 3, configurationRevision: 1, capability: 'cooperative', scope: { kind: 'coordinator' }, status: 'ready', reason: null,
      runtimeKnowledge: { known: true, reason: null, runtimeId: 'inline-runtime' },
      S: { capacity: 100, used: 70, available: 30, gap: 30, overage: 0, overcommitted: false, countKnown: true, countReason: null,
        byState: { reserved: 0, accepted: 0, scheduled: 0, running: 1, stopping: 0, unknown: 0 },
        depth: { direct: 2, deeper: 68, unknown: 0, levels: { '1': 2, '2': 68 } } }, tickets: [], executions: [] },
    nativeExecutions: [], resources: [], capabilities: [], health: [] }
}

async function mount(t, { multipleSeats = false, stableHolder = false } = {}) {
  const window = new Window({ url: 'http://localhost/' })
  const globals = { window, document: window.document, navigator: window.navigator, HTMLElement: window.HTMLElement,
    Node: window.Node, Event: window.Event, MouseEvent: window.MouseEvent, IS_REACT_ACT_ENVIRONMENT: true }
  const previous = new Map(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]))
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
  let current = snapshot(), calls = 0, version = 0, pending = false
  const requests = [], caches = [], readings = [], warmHolders = [], summaryRequests = []
  const makeCache = () => {
    const cache = new client.SessionObserverCache((sessionId, signal) => {
      calls++
      if (pending) return new Promise(resolve => requests.push({ sessionId, signal, resolve }))
      return Promise.resolve({ ok: true, value: structuredClone(current) })
    }, 0)
    caches.push(cache); return cache
  }
  let cache = makeCache()
  const scheduler = new client.SummaryScheduler(async request => { summaryRequests.push(request); return ({ ok: true, value: { rows: request.sessions.map(({sessionId}) => ({
    sessionId, status: 'current', version: (++version).toString(16).padStart(64, '0'), summary: {
      sessionId, instance: current.instance, caller: current.caller,
      policy: { configurationRevision: version, controlWorkspaceId: current.instance.controlWorkspaceId, workspaceVerified: true,
        extensionEnabled: true, workspaceEnabled: true, collaborationEnabled: true, display: current.policy.display },
      records: { businessRevision: 7, viewerRevision: 0, summary: { countingScope: 'instance', pendingUserDecisionCount: 3 } }, health: [],
    }
  })) } }) }, 600000)
  const summary = scheduler.observe(current.sessionId)
  const reading = { getSnapshot: () => reading.value, subscribe: listener => { readings.push(listener); return () => readings.splice(readings.indexOf(listener), 1) },
    select: () => {}, value: { sessionId: null, scope: null, key: null, identity: null } }
  const { createRoot } = await import('react-dom/client')
  const container = window.document.createElement('div'); window.document.body.append(container)
  const root = createRoot(container)
  let held = stableHolder ? cache.observe(current.sessionId).retain() : null
  const render = async (mounted = true) => React.act(async () => {
    // A fresh real lazy handle and callback on every render, like native slot injection.
    root.render(mounted ? React.createElement(React.Fragment, null,
      React.createElement(client.InputSummary, { sessionId: current.sessionId, summary: scheduler.observe(current.sessionId), observe: () => cache.observe(current.sessionId), openDetails: () => assert.fail('no navigation') }),
      multipleSeats ? React.createElement(client.DecisionNotificationReader, { sessionId: current.sessionId, summary: scheduler.observe(current.sessionId), observer: cache.observe(current.sessionId), reading }) : null) : null)
  })
  const settle = () => React.act(async () => { await new Promise(resolve => setTimeout(resolve, 20)) })
  t.after(async () => {
    try { await React.act(async () => root.unmount()); held?.(); for (const release of warmHolders) release(); scheduler.dispose(); for (const row of caches) row.dispose(); await window.happyDOM.close() }
    finally { for (const [key, descriptor] of previous) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key] } }
  })
  await render(); await settle()
  return { container, window, render, settle, requests,
    get calls() { return calls },
    get summaryCalls() { return summaryRequests.length },
    setPending(value = true) { pending = value },
    async full(next = current) { current = next; await React.act(async () => cache.observe(current.sessionId).refresh()) },
    async beginFull() { await React.act(async () => { void cache.observe(current.sessionId).refresh() }) },
    async summary(next = current) { current = next; await React.act(async () => summary.refresh()); await settle() },
    async replaceCache(warm = false) { cache = makeCache(); if (warm) { warmHolders.push(cache.observe(current.sessionId).retain()); await settle() } await render() },
    async finishRequests() { await React.act(async () => { for (const request of requests.splice(0)) request.resolve({ok: true, value: structuredClone(current)}) }) },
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

for (const fields of [['instance'], ['caller'], ['instance', 'caller']]) {
  for (const category of ['T', 'S', 'pending']) test('semantic identity field order keeps open ' + category + ': ' + fields.join('+'), async t => {
    const ui = await mount(t)
    await click(entry(ui.container, category))
    const button = entry(ui.container, category), details = region(ui.container, category)
    button.focus()
    const next = snapshot()
    for (const field of fields) next[field] = Object.fromEntries(Object.entries(next[field]).reverse())
    await ui.full(next)
    assert.strictEqual(entry(ui.container, category), button, 'healthy identity-preserving refresh keeps button DOM')
    assert.strictEqual(region(ui.container, category), details, 'opened reading survives key reordering')
    assert.strictEqual(ui.window.document.activeElement, button, 'refresh does not lose focus')
    assert.doesNotMatch(ui.container.textContent, /正在恢复/)
    await ui.summary(next)
    assert.strictEqual(region(ui.container, category), details)
  })
}

for (const multipleSeats of [false, true]) for (const stableHolder of [false, true]) for (const pending of [false, true]) {
  test('same cache reinjection keeps reading without extra RPC: ' + JSON.stringify({multipleSeats, stableHolder, pending}), async t => {
    const ui = await mount(t, {multipleSeats, stableHolder})
    await click(entry(ui.container, 'T'))
    const button = entry(ui.container, 'T'), details = region(ui.container, 'T'), before = ui.calls, summariesBefore = ui.summaryCalls
    button.focus(); ui.setPending(pending)
    await ui.render(); await ui.settle()
    assert.equal(ui.summaryCalls, summariesBefore, 'cold summary alias handoff must not restart the shared summary channel')
    assert.equal(ui.calls, before, 'callback/handle reinjection must not restart a healthy full read')
    assert.strictEqual(region(ui.container, 'T'), details)
    assert.strictEqual(ui.window.document.activeElement, button)
    assert.doesNotMatch(ui.container.textContent, /正在恢复/)
  })
}

test('a different cache with the same Session revalidates and clears old reading', async t => {
  const ui = await mount(t, {multipleSeats: true})
  await click(entry(ui.container, 'T'))
  const before = ui.calls
  ui.setPending()
  await ui.replaceCache()
  assert.equal(ui.calls, before + 1, 'new registry is a genuine read boundary')
  assert.equal(ui.container.querySelector('[aria-label="进行中节点"]'), null)
  assert.doesNotMatch(ui.container.textContent, /T 1[/]8|宿主在跑数：70/)
  await ui.finishRequests()
  assert.equal(entry(ui.container, 'T').getAttribute('aria-expanded'), 'false')
})

test('last real unmount aborts in-flight work and a remount is cold', async t => {
  const ui = await mount(t, {multipleSeats: true})
  ui.setPending()
  await ui.beginFull()
  assert.equal(ui.requests.length, 1)
  const request = ui.requests[0], before = ui.calls
  await ui.render(false)
  assert.equal(request.signal.aborted, true, 'last release cancels immediately')
  await ui.render(); await ui.settle()
  assert.equal(ui.calls, before + 1, 'remount rechecks eligibility before reading a fresh full snapshot')
  assert.doesNotMatch(ui.container.textContent, /T 1[/]8/)
  await ui.finishRequests(); await ui.settle()
  assert.equal(entry(ui.container, 'T').getAttribute('aria-expanded'), 'false')
})

test('a prewarmed replacement registry cannot inherit an open reading', async t => {
  const ui = await mount(t)
  await click(entry(ui.container, 'T'))
  const before = ui.calls
  await ui.replaceCache(true)
  assert.equal(ui.calls, before + 1, 'new registry has independently read its current value')
  assert.equal(entry(ui.container, 'T').getAttribute('aria-expanded'), 'false', 'equal ready identity is not equal observer authority')
})

// Public warm-registry seam: both domains are independently ready before handing
// the SAME mounted component to B. Controlled RPCs never persist business records.
async function mountWarmInspection(t, component = 'Details', sharedRemote = false) {
  const window = new Window({url: 'http://localhost/'})
  const globals = {window, document: window.document, navigator: window.navigator, HTMLElement: window.HTMLElement,
    HTMLInputElement: window.HTMLInputElement, Node: window.Node, Event: window.Event, MouseEvent: window.MouseEvent, IS_REACT_ACT_ENVIRONMENT: true}
  const previous = new Map(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]))
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, {configurable: true, writable: true, value})
  const calls = [], historyPending = [], registries = []
  function registry(question, option) {
    const view = snapshot()
    view.records.decisions = [{workflowId: 'work', decisionId: 'decision', revision: 7, history: [],
      value: {question, status: 'open', pending: true, addressee: {kind: 'user'}, options: [{key: 'choice', label: option}]}}]
    view.records.summary.decisionSource = 'current'
    view.records.summary.pendingUserDecisionCount = 1
    const row = {view, reads: 0, inserts: []}
    row.inputActions = { captureInsertion: () => ({ start: 0, end: 0, draftRev: 1 }),
      insertText: text => { row.inserts.push(text); return true } }
    row.remote = {readSupervision: async () => ({ok: true, value: null}),
      applyInstrument: async (sessionId, command) => { calls.push({question, sessionId, command: structuredClone(command)}); return {ok: true, value: {}} },
      historyAction: (sessionId, request, signal) => new Promise(resolve => historyPending.push({sessionId, request, signal, resolve}))}
    row.cache = new client.SessionObserverCache(async () => {row.reads++; return {ok: true, value: structuredClone(row.view)}}, 0)
    row.release = row.cache.observe(view.sessionId).retain()
    registries.push(row); return row
  }
  const A = registry('OLD QUESTION', 'OLD DRAFT'), B = registry('NEW QUESTION', 'NEW ANSWER')
  if (sharedRemote) B.remote = A.remote
  let active = A
  const {createRoot} = await import('react-dom/client')
  const container = window.document.createElement('div'); window.document.body.append(container)
  const root = createRoot(container)
  const render = async () => React.act(async () => root.render(React.createElement(client[component], {
    sessionId: active.view.sessionId, observer: active.cache.observe(active.view.sessionId), remote: active.remote, inputActions: active.inputActions,
    useTabInfo: () => ({tab: {visible: true}}), openDetails: () => assert.fail('no navigation')})))
  t.after(async () => {
    try { await React.act(async () => root.unmount()); for (const row of registries) {row.release(); row.cache.dispose()} await window.happyDOM.close() }
    finally {for (const [key, descriptor] of previous) {if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key]}}
  })
  await React.act(async () => {await Promise.resolve()}); await render()
  return {container, window, calls, historyPending, A, B, render,
    async switchRegistry() {active = B; await render()},
    async refresh() {await React.act(async () => active.cache.observe(active.view.sessionId).refresh())}}
}
function textButton(container, text) {
  const node = [...container.querySelectorAll('button')].find(node => node.textContent === text)
  assert(node, 'missing button: ' + text); return node
}
async function openQuestion(ui) {
  const question = ui.container.querySelector('details[data-decision-item]')
  assert.ok(question)
  assert.equal(question.open, false)
  await click(question.querySelector('summary'))
  assert.equal(question.open, true)
  assert.equal(question.querySelector('textarea'), null)
  return question
}

test('Details warm registry handoff closes the old disclosure and fences template insertion', async t => {
  const ui = await mountWarmInspection(t)
  const oldReader = await openQuestion(ui)
  const old = named(oldReader, '插入选项：OLD DRAFT')
  await ui.switchRegistry()
  assert.equal(oldReader.isConnected, false)
  await click(old)
  const newReader = await openQuestion(ui)
  assert.match(newReader.textContent, /NEW QUESTION/)
  assert.doesNotMatch(newReader.textContent, /OLD QUESTION/)
  await click(named(newReader, '插入选项：NEW ANSWER'))
  assert.deepEqual(ui.A.inserts, [])
  assert.deepEqual(ui.B.inserts, ['关于待裁决项：work/decision @7 “NEW QUESTION”\n我认可 “NEW ANSWER”'])
  assert.deepEqual(ui.calls, [])
})

test('Details same-domain reinjection preserves focus and inserts the refreshed question revision', async t => {
  const ui = await mountWarmInspection(t)
  const reader = await openQuestion(ui)
  const option = named(reader, '插入选项：OLD DRAFT'); option.focus()
  const reads = ui.A.reads
  await ui.render()
  assert.equal(ui.A.reads, reads, 'same-domain reinjection does not read again')
  ui.A.view.records.businessRevision = 8
  ui.A.view.records.viewerRevision = 1
  await ui.refresh()
  assert.equal(ui.window.document.activeElement === option, true, 'same question keeps focus')
  ui.A.view.records.decisions[0].revision = 8
  ui.A.view.records.decisions[0].value.question = 'EDITED QUESTION'
  await ui.refresh()
  assert.equal(reader.isConnected && reader.open, true)
  assert.equal(option.isConnected, false, 'old template is withdrawn when the question changes')
  await click(option)
  assert.deepEqual(ui.A.inserts, [])
  await click(named(reader, '插入选项：OLD DRAFT'))
  assert.deepEqual(ui.A.inserts, ['关于待裁决项：work/decision @8 “EDITED QUESTION”\n我认可 “OLD DRAFT”'])
  assert.deepEqual(ui.calls, [])
})

for (const component of ['Details', 'SettingsInspection']) test(component + ' fences pending history by registry domain even when the Remote object is reused', async t => {
  const ui = await mountWarmInspection(t, component, true)
  await click(textButton(ui.container, '查询历史'))
  assert.equal(ui.historyPending.length, 1, 'history reads are explicit')
  const request = ui.historyPending[0]
  assert.equal(request.signal.aborted, false)
  await ui.render()
  ui.A.view.records.businessRevision++
  ui.A.view.records.viewerRevision++
  ui.A.view.instance = Object.fromEntries(Object.entries(ui.A.view.instance).reverse())
  ui.A.view.caller = Object.fromEntries(Object.entries(ui.A.view.caller).reverse())
  await ui.refresh()
  assert.equal(request.signal.aborted, false, 'same-domain handles and current refresh preserve the actual pending inspection')
  assert.equal(ui.historyPending.length, 1)
  await ui.switchRegistry()
  assert.equal(request.signal.aborted, true, 'different authority cancels the old history lifetime synchronously')
  assert.equal(ui.historyPending.length, 1, 'changing domain does not automatically query history')
  await React.act(async () => request.resolve({ok: true, value: {instance: ui.A.view.instance, revision: 7, notRecorded: false,
    rows: [{historyId: 'old-history', kind: 'decision', recordId: 'decision', sequence: 1, purged: false, summary: 'OLD HISTORY'}],
    total: 1, cut: 1, nextCursor: null, coverage: {purged: false, notRecorded: false, sources: []}}}))
  assert.doesNotMatch(ui.container.textContent, /OLD HISTORY|old-history/)
})

const authorityChanges = {
  caller(view) { view.caller = {...view.caller, principalId: 'another-operator'} },
  grant(view) { view.policyGrants = {...view.policyGrants, revision: 1} },
  scope(view) { view.records.scope = {kind: 'assigned', workflowId: 'work', ticketIds: []} },
}
for (const component of ['Details', 'SettingsInspection']) for (const [change, update] of Object.entries(authorityChanges)) {
  test(component + ' cancels old history when current authorization changes: ' + change, async t => {
    const ui = await mountWarmInspection(t, component)
    await click(textButton(ui.container, '查询历史'))
    const request = ui.historyPending[0]
    assert.equal(request.signal.aborted, false)
    update(ui.A.view)
    await ui.refresh()
    assert.equal(request.signal.aborted, true, 'authorization metadata invalidates every descendant action lifetime, not only selected decisions')
    assert.equal(ui.historyPending.length, 1, 'authorization change never auto-queries history')
    await React.act(async () => request.resolve({ok: true, value: {instance: ui.A.view.instance, revision: 7, notRecorded: false,
      rows: [{historyId: 'old-auth-history', kind: 'decision', recordId: 'decision', sequence: 1, purged: false, summary: 'OLD-AUTH-HISTORY'}],
      total: 1, cut: 1, nextCursor: null, coverage: {purged: false, notRecorded: false, sources: []}}}))
    assert.doesNotMatch(ui.container.textContent, /OLD-AUTH-HISTORY|old-auth-history/)
    assert.equal(ui.calls.length, 0, 'authorization fencing itself does not write any business record')
  })
}
