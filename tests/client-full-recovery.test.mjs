import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import vm from 'node:vm'
import { buildClient } from '../scripts/build-client.mjs'
import { PRIMITIVES_ID, clientPrimitives } from './fixtures/client-primitives.mjs'

const code = process.env.DSH_CONTROLS_CLIENT_BUNDLE ? await readFile(process.env.DSH_CONTROLS_CLIENT_BUNDLE, 'utf8') : (await buildClient()).code
const settle = () => new Promise(resolve => setImmediate(resolve))
function snapshot(sessionId) {
  return { sessionId, caller: { kind: 'user', principalId: 'fixture', sessionId: null },
    instance: { instrumentInstanceId: 'instrument', ownerSessionId: sessionId, controlWorkspaceId: 'W' },
    policy: { controlWorkspaceId: 'W', collaborationEnabled: true, features: {}, windows: { ticketWindowSize: null, runningSubagentLimit: null },
      display: { header: true, inputSummary: true, rightPanel: true, sessionList: false, timeline: true } },
    policyGrants: { schemaVersion: 1, revision: 0, grants: [] }, records: null, windows: null, resources: [], capabilities: [], health: [] }
}

test('full visibility catchup only serves held hidden polls past their normal due time', async t => {
  let now = 0, registration, timerId = 0
  const timers = new Map(), visibility = new EventTarget(), calls = []
  let listeners = 0
  const document = { visibilityState: 'visible', addEventListener(name, fn) { listeners++; visibility.addEventListener(name, fn) },
    removeEventListener(name, fn) { listeners--; visibility.removeEventListener(name, fn) } }
  const context = vm.createContext({ document, AbortController,
    window: { __ModuleLoader__: { load(row) { registration = row } } },
    Date: class extends Date { static now() { return now } },
    setTimeout(fn, delay) { const id = ++timerId; timers.set(id, { fn, due: now + delay }); return id },
    clearTimeout(id) { timers.delete(id) },
  })
  vm.runInContext(code, context)
  const client = registration.factory(name => {
    if (name === 'react') return {}
    if (name === PRIMITIVES_ID) return clientPrimitives({ createElement: () => ({}) })
    throw new Error('Unexpected Client dependency ' + name)
  })
  const cache = new client.SessionObserverCache((id, signal) => new Promise(resolve => calls.push({ id, signal, resolve })))
  t.after(() => cache.dispose())
  const show = state => { document.visibilityState = state; visibility.dispatchEvent(new Event('visibilitychange')) }
  const holds = id => cache.observe(id).retain()
  const resolve = id => calls.find(call => call.id === id).resolve(vm.runInContext('JSON.parse(' + JSON.stringify(JSON.stringify({ ok: true, value: snapshot(id) })) + ')', context))
  holds('old-visible-timer'); resolve('old-visible-timer'); await settle()
  show('hidden')
  holds('hidden-due'); holds('request-already-running')
  const idle = cache.observe('released'), unsubscribe = idle.subscribe(() => {}), release = idle.retain()
  t.after(unsubscribe)
  resolve('hidden-due'); resolve('released'); await settle(); release()
  now = 4_000; show('visible')
  assert.equal(calls.length, 4, 'not due yet')
  show('hidden'); holds('hidden-not-due'); resolve('hidden-not-due'); await settle()
  const baseline = calls.length, active = calls.find(row => row.id === 'request-already-running')
  now = 6_000; show('visible'); await settle()
  assert.deepEqual(calls.slice(baseline).map(row => row.id), ['hidden-due'], 'only the overdue poll delayed by a hidden timer catches up')
  show('visible'); assert.equal(calls.length, baseline + 1, 'one catchup even if event repeats')
  assert.equal(active.signal.aborted, false, 'do not replace an active request')
  assert.equal(listeners, 1, 'one visibility listener per cache')
  cache.dispose(); await settle()
  assert.equal(active.signal.aborted, true)
  assert.equal(listeners, 0, 'plugin teardown removes its visibility listener')
  assert.equal(timers.size, 0, 'teardown clears every full deadline and polling timer')
  show('visible'); assert.equal(calls.length, baseline + 1)
})
