import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import * as React from 'react'
import { Window } from 'happy-dom'
import { buildClient } from '../scripts/build-client.mjs'
import { clientRegistration } from './fixtures/client-sdk.mjs'
import { PRIMITIVES_ID, clientPrimitives } from './fixtures/client-primitives.mjs'

const code = process.env.DSH_CONTROLS_CLIENT_BUNDLE ? await readFile(process.env.DSH_CONTROLS_CLIENT_BUNDLE, 'utf8') : (await buildClient()).code
const client = clientRegistration(code, 'authoring-client.js').factory(name => {
  if (name === 'react') return React
  if (name === PRIMITIVES_ID) return clientPrimitives(React)
  throw new Error('Unexpected dependency ' + name)
})
const ok = value => ({ ok: true, value })
const marker = '[data-workflow-authoring-mode]'

// Mount the registered input seat, including its real injection closure. Keep the
// collaboration path independent: it may be hidden, unavailable or collapsed.
async function dock(t, status, collaboration = false) {
  const window = new Window({ url: 'http://localhost/' })
  const previous = new Map()
  for (const [name, value] of Object.entries({ window, document: window.document, navigator: window.navigator, IS_REACT_ACT_ENVIRONMENT: true })) {
    previous.set(name, Object.getOwnPropertyDescriptor(globalThis, name))
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
  }
  const { createRoot } = await import('react-dom/client')
  const container = window.document.createElement('div')
  window.document.body.append(container)
  const root = createRoot(container)
  let current = { id: 1 }, language = 'zh', seat
  const listeners = new Set(), effects = [], requests = [], full = []
  const generation = { getSnapshot: () => current, subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) } }
  const locale = { getSnapshot: () => ({ active: language }), subscribe: () => () => {}, resolveText: text => text[language] }
  const remote = {
    readPolicy: async () => ok({ revision: 1, extensionEnabled: false, defaults: {}, workspaceOverrides: {} }),
    readSession: async id => { full.push(id); throw new Error('No business details') },
    readInputProgress: async () => new Promise(() => {}),
    readSummaries: async request => ok({ rows: request.sessions.map(({ sessionId }) => ({
      sessionId, status: 'current', version: 'a'.repeat(64), summary: { sessionId,
        caller: { kind: 'user', principalId: 'operator', sessionId: null },
        instance: { instrumentInstanceId: 'instance', ownerSessionId: sessionId, controlWorkspaceId: 'ws' },
        policy: { configurationRevision: 1, controlWorkspaceId: 'ws', workspaceVerified: true, extensionEnabled: true,
          workspaceEnabled: true, collaborationEnabled: collaboration, display: { inputSummary: collaboration, header: false, rightPanel: false, sessionList: false, timeline: false } },
        records: null, health: collaboration ? [{ scope: 'records', status: 'unknown', reason: 'unavailable' }] : [],
      },
    })) }),
    ...(status && { authoringSession: async request => { requests.push(request); return status(request) } }),
  }
  const ctx = { remote: { $mount: async () => {}, workflowsControls: remote },
    get: key => key === 'connection' ? { generation } : key === 'locale' ? locale : undefined,
    inject: (deps, callback) => { if (deps.includes('remote:workflowsControls')) return callback(ctx) },
    effect: callback => { const cleanup = callback(); effects.push(cleanup); return cleanup },
    slots: { inject: (_, callback) => callback(), register: (options, component) => {
      if (options.name === 'conversation.input.dock' && component === client.InputSummary) seat = options
      return () => {}
    } },
    sidebarRightTabs: { register: () => () => {} },
  }
  t.after(async () => {
    try {
      await React.act(async () => root.unmount())
      for (const cleanup of effects.reverse()) cleanup?.()
      await window.happyDOM.close()
      assert.equal(listeners.size, 0)
      assert.deepEqual(full, [], 'the badge must not acquire a full business observer')
    } finally {
      for (const [name, descriptor] of previous) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor)
        else delete globalThis[name]
      }
    }
  })
  await client.apply(ctx)
  assert.ok(seat)
  const render = (id, extra = {}) => React.act(async () => {
    root.render(id === null ? null : React.createElement(client.InputSummary, { sessionId: id, ...seat.inject(id),
      session: { sessionId: id, blank: true }, ...extra }))
  })
  const connect = next => React.act(async () => { current = next; for (const fn of listeners) fn() })
  return { container, render, connect, requests, badge: () => container.querySelector(marker), english() { language = 'en' } }
}

test('the dock marks a verified blank authoring session without collaboration; draft updates never probe status', async t => {
  const f = await dock(t, async () => ok({ active: true }))
  await f.render('A')
  assert.match(f.badge().textContent, /工作流 Skill 创作模式/)
  assert.match(f.badge().querySelector('[data-authoring-explanation]').textContent, /本会话不加载主工作流和附加包/)
  assert.equal(f.container.querySelector('button'), null)
  for (const text of ['a', 'ab', 'abc']) await f.render('A', { input: { text } })
  f.english()
  await f.render('A', { session: { sessionId: 'A', blank: false } })
  assert.match(f.badge().textContent, /Workflow Skill authoring mode/)
  assert.deepEqual(f.requests, [{ action: 'status', sessionId: 'A' }])
  await f.render('A', { session: { sessionId: 'B' } })
  assert.equal(f.badge(), null)
  await f.render('A', { session: { sessionId: 'A', removed: true } })
  assert.equal(f.badge(), null)
  assert.equal(f.requests.length, 1)
})

test('a transient check can recover on the same seat without polling or leaking a late retry', async t => {
  let attempts = 0
  const f = await dock(t, async ({ sessionId }) => sessionId === 'A' && ++attempts > 1 ? ok({ active: true }) : { ok: false })
  t.mock.timers.enable({ apis: ['setTimeout'] })
  await f.render('A'); assert.equal(f.badge(), null)
  await React.act(async () => t.mock.timers.tick(500))
  assert.ok(f.badge())
  await React.act(async () => t.mock.timers.tick(60_000))
  assert.equal(f.requests.length, 2)
  await f.render('B'); assert.equal(f.badge(), null)
  await f.render('C')
  for (let i = 0; i < 4; i++) await React.act(async () => t.mock.timers.tick(10_000))
  assert.deepEqual(f.requests.map(row => row.sessionId), ['A', 'A', 'B', 'C', 'C', 'C'])
  assert.equal(f.badge(), null)
})

test('only an active status on this mount counts, never pending, the last ID, failure, or a late response', async t => {
  const late = Promise.withResolvers()
  const f = await dock(t, async ({ sessionId }) => {
    if (sessionId === 'B') return late.promise
    if (sessionId === 'C') return ok({ pending: true, lastSessionId: 'C' })
    if (sessionId === 'D') throw new Error('unavailable')
    return ok({ active: sessionId === 'A' })
  })
  await f.render('A'); assert.ok(f.badge())
  await f.render('B'); assert.equal(f.badge(), null)
  await f.render('C'); assert.equal(f.badge(), null)
  await React.act(async () => late.resolve(ok({ active: true })))
  assert.equal(f.badge(), null)
  await f.render('A'); assert.ok(f.badge())
  await f.render('D'); assert.equal(f.badge(), null)
  await f.render('E'); assert.equal(f.badge(), null)
  await f.render(null); await f.render('A'); assert.ok(f.badge())
  assert.deepEqual(f.requests.map(row => row.sessionId), ['A', 'B', 'C', 'A', 'D', 'E', 'A'])
})

test('collapsing the summary leaves the mode visible and reconnect starts a fresh check', async t => {
  const reconnect = Promise.withResolvers()
  const replies = [ok({ active: true }), reconnect.promise, { ok: false, value: { active: true } }, ok({ active: true })]
  const f = await dock(t, async () => replies.shift(), true)
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() })
  await f.render('A')
  await React.act(async () => t.mock.timers.tick(0))
  const toggle = f.container.querySelector('[data-workflows-input-toggle]')
  assert.ok(toggle)
  if (toggle.getAttribute('aria-expanded') === 'true') await React.act(async () => toggle.click())
  assert.equal(toggle.getAttribute('aria-expanded'), 'false')
  assert.equal(f.badge().closest('[data-workflows-input-summary]'), null)
  await React.act(async () => t.mock.timers.tick(60_000))
  t.mock.timers.reset()
  assert.equal(f.requests.length, 1, 'business refreshes and timers do not poll session mode')
  await f.connect(undefined); assert.equal(f.badge(), null)
  await f.connect({ id: 2 }); assert.equal(f.badge(), null)
  await f.connect({ id: 3 }); assert.equal(f.badge(), null)
  await React.act(async () => reconnect.resolve(ok({ active: true })))
  assert.equal(f.badge(), null)
  await f.connect({ id: 4 }); assert.ok(f.badge())
  assert.equal(f.requests.length, 4)
})

test('legacy Remote without authoring support keeps the input quiet', async t => {
  const f = await dock(t)
  await f.render('ordinary')
  assert.equal(f.badge(), null)
})
