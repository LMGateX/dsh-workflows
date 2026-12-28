import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import * as React from 'react'
import { Window } from 'happy-dom'
import { buildClient } from '../scripts/build-client.mjs'
import { PRIMITIVES_ID, clientPrimitives } from './fixtures/client-primitives.mjs'

// Accepted seams: built Client apply/native registration and real React rendering.
// No candidate installation, cold-Session scan or real OS/audio effects.
const built = await buildClient()
let registration
vm.runInThisContext('(function(window){' + built.code + '\n})')({ __ModuleLoader__: { load: value => { registration = value } } })
const client = registration.factory(name => {
  if (name === 'react') return React
  if (name === PRIMITIVES_ID) return clientPrimitives(React)
  throw new Error('Unexpected runtime dependency ' + name)
})
async function activation(t, readSession, plugin = client, readSummaries) {
  const entries = [], cleanups = []
  const remote = { readPolicy: async () => ({ ok: true, value: { revision: 1, extensionEnabled: false, defaults: {}, workspaceOverrides: {} } }), readSession, readSummaries }
  const ctx = { remote: { $mount: async () => {}, workflowsControls: remote },
    inject: (_dependencies, callback) => callback(ctx),
    effect: callback => { const cleanup = callback(); cleanups.push(cleanup); return cleanup },
    slots: { inject: (_name, callback) => callback(), register: (options, component) => { entries.push({ options, component }); return () => {} } },
    sidebarRightTabs: { register: () => () => {} },
    sidebarRight: { mounted: { getSnapshot: () => 'front-session' }, openTab: () => assert.fail('reading must not navigate') } }
  t.after(() => { for (const cleanup of cleanups.reverse()) if (typeof cleanup === 'function') cleanup() })
  await plugin.apply(ctx)
  return entries
}
test('native mounted Sessions get a separate notification seat sharing the existing full observer', async t => {
  const reads = []
  const entries = await activation(t, async id => { reads.push(id); throw new Error('controlled unavailable snapshot') })
  const header = entries.filter(row => row.options.name === 'conversation.session.header.utilities')
  assert.equal(header.length, 2, 'notification observation has its own native lifetime, independent of display flags')
  const seat = header.find(row => row.component === client.DecisionNotificationSeat)
  assert.ok(seat, 'native notification seat uses the public built component')
  const input = entries.find(row => row.component === client.InputSummary)
  const one = seat.options.inject('front-session').observer, two = input.options.inject('front-session').observe()
  assert.deepEqual(reads, [], 'native lazy handles do not poll until retained')
  const releaseOne = one.retain(), releaseTwo = two.retain()
  try {
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(reads, ['front-session'], 'native faces share one full snapshot polling channel')
    assert.equal(one.getSnapshot(), two.getSnapshot(), 'shared current observation, not facade object identity')
  } finally { releaseTwo(); releaseOne() }
  assert.notEqual(one, seat.options.inject('background-session').observer, 'strict per-Session identity')
  assert.deepEqual(reads, ['front-session'], 'background handle lookup does not scan cold Sessions')
  assert.ok(entries.every(row => !row.options.name.startsWith('conversation.input.') || row.options.name === 'conversation.input.dock'), 'no composer/queue/steer interception')
})

const author = { kind: 'user', principalId: 'operator', sessionId: null }
function snapshot() {
  const instance = { instrumentInstanceId: 'notice-instance', ownerSessionId: 'notice-owner', controlWorkspaceId: 'notice-workspace' }
  return { sessionId: 'front-session', instance, caller: author, policyGrants: { schemaVersion: 1, revision: 0, grants: [] },
    policy: { controlWorkspaceId: instance.controlWorkspaceId, extensionEnabled: true, workspaceEnabled: true, collaborationEnabled: true, features: {},
      windows: { ticketWindowSize: null, runningSubagentLimit: null }, display: { header: false, inputSummary: false, rightPanel: false, sessionList: false, timeline: false } },
    records: { instance, scope: { kind: 'coordinator' }, revision: 0, businessRevision: 0, viewerRevision: 0, workflows: [], tickets: [], decisions: [], decisionViews: [], changes: [],
      summary: { decisionSource: 'current', countingScope: 'instance', pendingDecisionCount: 0, pendingUserDecisionCount: 0, awaitingImplementationCount: 0 } },
    windows: null, nativeExecutions: [], resources: [], capabilities: [], health: [] }
}
function put(view, id, patch = {}) {
  const next = structuredClone(view), records = next.records, old = records.decisions.find(row => row.decisionId === id)
  const value = { question: 'Question ' + id, status: 'open', pending: true, addressee: { kind: 'user' }, ...old?.value, ...patch }
  const revision = ++records.revision; records.businessRevision++
  records.decisions = [...records.decisions.filter(row => row.decisionId !== id), { workflowId: 'workflow', decisionId: id, value, revision: old?.revision ?? revision, documentRevision: revision, source: 'questions.md', history: [] }]
  records.summary.pendingUserDecisionCount = records.decisions.filter(row => row.value.pending === true).length
  return next
}
async function mountNotifications(t) {
  const window = new Window({ url: 'http://localhost/' })
  const globals = { window, document: window.document, navigator: window.navigator, HTMLElement: window.HTMLElement, Node: window.Node, Event: window.Event, MouseEvent: window.MouseEvent, IS_REACT_ACT_ENVIRONMENT: true }
  const previous = new Map(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]))
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
  const warnings = [], originalError = console.error
  console.error = (...args) => warnings.push(args.map(String).join(' '))
  let realRegistration
  window.__ModuleLoader__ = { load: value => { realRegistration = value } }
  vm.runInThisContext('(function(window){' + built.code + '\n})')(window)
  const client = realRegistration.factory(name => { if (name === 'react') return React; if (name === PRIMITIVES_ID) return clientPrimitives(React); throw new Error(name) })
  let root, current = snapshot(), unavailable = false
  t.after(async () => {
    try { if (root) await React.act(async () => root.unmount()); await window.happyDOM.close() } finally {
      console.error = originalError
      for (const [key, descriptor] of previous) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key] }
    }
    assert.deepEqual(warnings, [], 'real React integration must not warn')
  })
  const entries = await activation(t, async id => { assert.equal(id, current.sessionId); if (unavailable) throw new Error('controlled read outage'); return { ok: true, value: structuredClone(current) } }, client,
    async ({ sessions }) => ({ ok: true, value: { rows: sessions.map(({ sessionId }) => {
      const enabled = current.policy.collaborationEnabled
      return { sessionId, status: 'current', version: (enabled ? 'a' : 'b').repeat(64), summary: { sessionId, caller: current.caller, instance: current.instance,
        policy: { configurationRevision: enabled ? 1 : 2, controlWorkspaceId: current.instance.controlWorkspaceId, workspaceVerified: true,
          extensionEnabled: true, workspaceEnabled: true, collaborationEnabled: enabled, display: current.policy.display },
        records: enabled ? { businessRevision: 0, viewerRevision: 0, summary: { countingScope: 'instance', pendingUserDecisionCount: 0 } } : null, health: [] } }
    }) } }))
  const seat = entries.find(row => row.component === client.DecisionNotificationSeat), reader = entries.find(row => row.component === client.DecisionNotificationReader)
  assert.ok(seat && reader, 'both contributions use native declared seats')
  const seatProps = { sessionId: current.sessionId, ...seat.options.inject(current.sessionId) }
  const readerProps = { sessionId: current.sessionId, ...reader.options.inject(current.sessionId) }
  const { createRoot } = await import('react-dom/client')
  const container = window.document.createElement('div'); window.document.body.append(container); root = createRoot(container)
  await React.act(async () => { root.render(React.createElement('div', null, React.createElement(seat.component, seatProps), React.createElement(reader.component, readerProps), React.createElement('textarea', { 'aria-label': 'native composer stand-in' }))); await new Promise(resolve => setImmediate(resolve)) })
  const flush = () => React.act(async () => { await new Promise(resolve => setTimeout(resolve, 20)) })
  await flush()
  const refresh = async next => { current = next; await React.act(async () => { await seatProps.observer.refresh(); await new Promise(resolve => setImmediate(resolve)) }) }
  const click = async text => { const node = [...container.querySelectorAll('button')].find(row => row.textContent === text); assert.ok(node, 'missing button ' + text); await React.act(async () => node.click()) }
  const region = () => container.querySelector('[aria-label="通知裁决阅读"]')
  const composer = container.querySelector('textarea'); composer.focus(); composer.value = 'native answer draft'
  return { window, container, seatProps, refresh, region, click, composer, flush,
    get current() { return current }, set current(value) { current = value }, set unavailable(value) { unavailable = value } }
}

for (const change of ['episode', 'source', 'revision']) test('notification reading requires a fresh open after a different ' + change, async t => {
  const { refresh, region, click, composer } = await mountNotifications(t)
  const original = put(snapshot(), 'A', { question: 'Original text' })
  Object.assign(original.records.decisions[0], { source: 'docs/decisions/A.yaml', episode: 'p1' })
  await refresh(original)
  await click('打开裁决详情')
  const item = region().querySelector('details[data-decision-item]')
  await React.act(async () => item.querySelector('summary').click())
  await refresh(structuredClone(original))
  assert.ok(item.open && item.isConnected, 'the same projection keeps the reading open')
  const updated = structuredClone(original), [row] = updated.records.decisions
  row.documentRevision++
  row.value.status = 'partial'
  row.value.result = { answer: 'Answered part', excluded: ['Remaining part'] }
  await refresh(updated)
  assert.ok(item.open && item.isConnected, 'a reply advances the file without replacing the question')
  assert.match(item.textContent, /Remaining part/)
  await click('关闭提醒')
  const next = structuredClone(updated), [replacement] = next.records.decisions
  replacement[change] = { episode: 'p2', source: 'another/A.yaml', revision: 2 }[change]
  replacement.documentRevision++
  replacement.value.question = 'Replacement text'
  await refresh(next)
  assert.ok(!region(), 'same workflow and number must not keep the previous notification open')
  assert.equal(item.isConnected, false)
  assert.equal(composer.value, 'native answer draft')
  if (change === 'episode') {
    await click('打开裁决详情')
    const fresh = region().querySelector('details[data-decision-item]')
    assert.equal(fresh.open, false)
    assert.match(fresh.textContent, /Replacement text/)
  } else {
    await refresh(updated)
    assert.ok(!region(), 'returning to the original never resurrects an old selection')
  }
})

test('a legacy notification without source metadata cannot follow a new question revision', async t => {
  const { refresh, region, click } = await mountNotifications(t)
  const original = put(snapshot(), 'A')
  delete original.records.decisions[0].source
  await refresh(original)
  await click('打开裁决详情')
  assert.ok(region())
  const revised = structuredClone(original)
  revised.records.decisions[0].revision++
  await refresh(revised)
  assert.ok(!region())
})

test('notification opens persistent native-dock reading even with every display flag off, without replacing composer focus', async t => {
  const f = await mountNotifications(t)
  const { window, container, seatProps, refresh, region, click, composer, flush } = f
  await refresh(put(f.current, 'A', { ticketIds: ['legacy'], awaitingImplementation: true, context: '通知的完整背景',
    options: [{ key: 'A', label: '稍后处理' }, { key: 'B', label: '本次处理' }], recommendation: 'B', impact: '延迟一天' }))
  await click('打开裁决详情')
  assert.ok(region()); assert.match(region().textContent, /Question A/)
  const item = region().querySelector('details[data-decision-item]')
  await React.act(async () => { item.open = true; item.dispatchEvent(new window.Event('toggle')) })
  const visible = item.cloneNode(true)
  for (const closed of visible.querySelectorAll('details:not([open])')) closed.remove()
  assert.match(visible.textContent, /Question A.*通知的完整背景.*推荐 · B：本次处理.*A：稍后处理.*建议：B.*延迟一天/)
  assert.doesNotMatch(region().textContent, /待落实|记录核对|旧票/)
  assert.match(region().textContent, /关联任务/)
  assert.equal(window.document.activeElement, composer); assert.equal(composer.value, 'native answer draft')
  await click('关闭提醒'); assert.ok(region(), 'transient dismissal never closes deliberate reading')
  await refresh(put(f.current, 'B')); assert.match(region().textContent, /Question A/); assert(!region().textContent.includes('Question B'))
  await refresh(put(f.current, 'A', { pending: false, status: 'resolved', result: 'confirmed A' }))
  assert.ok(item.open && item.isConnected, 'the same question remains readable through resolution')
  assert.ok(region()); assert.match(region().textContent, /confirmed A|已解决/)
  assert.equal(container.querySelector('textarea'), composer); assert.equal(window.document.activeElement, composer)
  f.unavailable = true; await refresh(f.current)
  assert.ok(region(), 'temporary unknown keeps explicit reading metadata and a diagnostic')
  assert.match(region().textContent, /未知/); assert(!region().textContent.includes('Question A')); assert(!region().textContent.includes('confirmed A'))
  f.unavailable = false; await refresh(f.current)
  assert.ok(region()); assert.match(region().textContent, /confirmed A/)
  assert.equal(window.document.activeElement, composer); assert.equal(composer.value, 'native answer draft')
  const verified = structuredClone(f.current), recordsUnknown = { ...structuredClone(f.current), records: null }
  await refresh(recordsUnknown); assert.ok(region()); assert.match(region().textContent, /未知/); assert(!region().textContent.includes('confirmed A'))
  await refresh(verified); assert.match(region().textContent, /confirmed A/)
  const changedPrincipal = { ...recordsUnknown, caller: { ...recordsUnknown.caller, principalId: 'different-operator' } }
  await refresh(changedPrincipal); assert.equal(region(), null, 'proven principal change discards even while records are unknown')
  await refresh(verified); assert.equal(region(), null, 'identity recovery cannot resurrect discarded selection')
  await refresh(put(f.current, 'A', { pending: true, status: 'open' })); await click('打开裁决详情')
  assert.ok(region())
  const revoked = structuredClone(f.current); revoked.policyGrants.revision++; await refresh(revoked)
  assert.equal(region(), null, 'authorization change synchronously fences old content')
  const restored = structuredClone(f.current); restored.policyGrants.revision--; await refresh(restored)
  assert.equal(region(), null, 'recovery does not resurrect a discarded old selection')
  f.current = put(f.current, 'after-silence'); f.current.policy.collaborationEnabled = false
  await React.act(async () => seatProps.summary.refresh()); await flush()
  assert.equal(container.querySelector('[aria-label="待用户裁决提醒"]'), null, 'no reminder seat or toast while silent')
  assert.equal(region(), null)
  assert.equal(composer.value, 'native answer draft')
})
