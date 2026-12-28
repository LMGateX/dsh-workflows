import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import * as React from 'react'
import { Window } from 'happy-dom'
import { buildClient } from '../scripts/build-client.mjs'
import { PRIMITIVES_ID, clientPrimitives } from './fixtures/client-primitives.mjs'
import { mountedFixture, caller, operator, policy, signal, core } from './fixtures/runtime-host.mjs'

// Agreed seam: closed client bundle, Remote decode and actual React reading; no live Profile.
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
async function mount(t, initial) {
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
  const render = async (sessionId = current.sessionId) => React.act(async () => root.render(React.createElement(client.ObservedInputSummary, { sessionId, observer, openDetails, remote })))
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

test('partial document answers survive Remote decode and render the remaining scope without writes', async t => {
  const host = await mountedFixture(t)
  await host.saveEnabledFixturePolicy(policy(undefined, { display: { inputSummary: true } }))
  await host.runtime.applyInstrument(caller('root'), 'root', { operationId: 'flow', expectedRevision: 0,
    action: 'put-workflow', workflowId: 'flow', value: { title: 'Scoped runtime', axes: [] } }, signal())
  const document = { revision: 1, decisions: [{ id: 'D', questionRevision: 1, addressee: 'user',
    question: 'Choose runtime input', context: 'Choose the rollout scope', impact: 'Pilot limits risk',
    options: [{ key: 'A', label: 'Pilot' }, { key: 'B', label: 'Everyone' }], recommendation: 'A',
    events: [{ kind: 'proposed', ref: 'p1' }, { kind: 'partial', target: 'p1', sourceRef: 'message-42',
      answer: 'Pilot approved', remaining: 'Verify other users' }],
  }] }
  host.mounted.ports.readDeliverySource = async () => ({ root: '/fixture', text: JSON.stringify(document) })
  const bound = await host.execute('workflows_mapping', { request: { action: 'map', kind: 'decisions', operationId: 'bind',
    expectedRevision: 0, mapping: { workflowId: 'flow', source: 'decisions.yaml' } } })
  assert.notEqual(bound.isError, true, bound.error?.message)
  assert.equal(bound.value.kind, 'receipt')
  const endpoint = core.REMOTE_CONTRIBUTION.descriptors.find(row => row.method === 'readSession')
  const initial = endpoint.result.create().parse(await host.runtime.readSession(operator, 'root', signal()))
  const structured = { answer: 'Pilot approved', source: { kind: 'document', position: 'message-42' }, excluded: 'Verify other users' }
  assert.deepEqual(initial.records.decisions[0].value.result, structured)
  assert.deepEqual(client.decodeSession(initial, initial.sessionId).records.decisions[0].value.result, structured)
  const f = await mount(t, initial)
  const button = f.container.querySelector('[data-input-entrance=pending]')
  assert(button, f.container.textContent)
  await React.act(async () => button.click())
  const text = f.container.textContent
  for (const literal of ['Choose runtime input', 'Pilot approved', 'Verify other users', 'decisions.yaml'])
    assert.ok(text.includes(literal), 'missing document field: ' + literal)
  assert.equal(f.container.querySelector('textarea'), null)
  assert.doesNotMatch(text, /\[object Object\]/)
})
