import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Window } from 'happy-dom'
import * as React from 'react'
import { buildClient } from '../scripts/build-client.mjs'
import { clientRegistration } from './fixtures/client-sdk.mjs'
import { clientPrimitives, PRIMITIVES_ID } from './fixtures/client-primitives.mjs'

// Exercise the shipped React surfaces against controlled Remote protocol inputs.
const bundle = process.env.DSH_CONTROLS_CLIENT_BUNDLE
const code = bundle ? await readFile(bundle, 'utf8') : (await buildClient()).code
const ok = value => ({ ok: true, value: structuredClone(value) })
function snapshot(id) {
  return { sessionId: id, instance: { instrumentInstanceId: 'instance-' + id, ownerSessionId: id, controlWorkspaceId: 'w' },
    caller: { kind: 'user', principalId: 'operator', sessionId: null }, policyGrants: { schemaVersion: 1, revision: 0, grants: [] },
    policy: { controlWorkspaceId: 'w', workspaceVerified: true, extensionEnabled: true, workspaceEnabled: true, configurationRevision: 1, collaborationEnabled: true,
      decisionOnly: false, features: {}, windows: { ticketWindowSize: null, runningSubagentLimit: null },
      display: { header: true, inputSummary: true, rightPanel: true, sessionList: false, timeline: false } },
    records: null, windows: null, resources: [], capabilities: [], health: [] }
}
async function mount(t, options = {}) {
  const window = new Window({ url: 'http://localhost/' })
  const { document } = window
  const globals = { window, document, IS_REACT_ACT_ENVIRONMENT: true }
  const old = Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)])
  Object.assign(globalThis, globals)
  const client = clientRegistration(code, 'delivery.js').factory(name => {
    if (name === 'react') return React
    if (name === PRIMITIVES_ID) return clientPrimitives(React)
    throw new Error(name)
  })
  const { createRoot } = await import('react-dom/client')
  const root = createRoot(document.body.appendChild(document.createElement('div')))
  const access = { source: 'session', workspaceId: 'w', policyRevision: 7, enabled: true, level: 'L0', grantRevision: 3, leadRef: 'verified', startSeq: 12, eligible: true,
    supportedRights: ['inboxBody', 'inboxUpdate'], canReadEvidence: false,
    grants: { lead: [], operator: ['inboxBody', 'inboxUpdate'], member: [] }, ...options.access }
  const reads = [], writes = [], views = { a: snapshot('a'), b: snapshot('b'), child: snapshot('child') }
  views.child.instance = views.a.instance
  const remote = { readPolicy: async () => ok({ revision: 1, extensionEnabled: true, defaults: {}, workspaceOverrides: {} }),
    listWorkspaces: async () => ok([{ id: 'w', title: 'Workspace', status: 'ok', sessionIds: Object.keys(views) }]),
    readSupervision: async () => ok(null),
    deliverySettings: async arg => { reads.push(arg); return ok(access) },
    configureDelivery: async arg => {
      writes.push(arg)
      Object.assign(access, arg.request.inherit ? options.inherited : { ...arg.request, source: 'session' }, { grantRevision: access.grantRevision + 1 })
      return ok(access)
    }, ...options.remote }
  const observers = new client.SessionObserverCache(async id => ok(views[id]), 0)
  const observe = id => observers.observe(id)
  t.after(async () => {
    await React.act(async () => root.unmount()); observers.dispose(); await window.happyDOM.close()
    for (const [key, descriptor] of old) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key] }
  })
  const props = { remote, deliveryGeneration: options.generation, workflowLocale: { resolveText: pair => pair[options.lang ?? 'zh'], getSnapshot: () => ({ active: options.lang ?? 'zh' }), subscribe: () => () => {} } }
  const render = id => React.act(async () => root.render(options.settings
    ? React.createElement(client.SettingsPage, { ...props, view: 'page', observe, refreshAll() {} })
    : React.createElement(client.Details, { ...props, sessionId: id, observer: observe(id), useTabInfo: () => ({ tab: { visible: true } }) })))
  await render('a')
  const category = document.querySelector('[data-settings-category="inbox"]')
  if (options.settings) {
    assert.equal(category?.textContent, options.lang === 'en' ? 'Inbox & follow-up' : '收件与回流')
    await React.act(async () => category.click())
    const panel = document.querySelector('[data-settings-panel=inbox]')
    assert.equal(panel.hidden, false)
    assert.equal(panel.querySelector('[aria-pressed=true][data-settings-view]').dataset.settingsView, 'routing')
    await React.act(async () => panel.querySelector('[data-settings-view=policy]').click())
    assert.equal(panel.querySelector('[aria-pressed=true][data-settings-view]').dataset.settingsView, 'policy')
  }
  const all = name => [...document.querySelectorAll('[data-delivery="' + name + '"]')]
  const get = name => all(name)[0]
  const click = (name, index = 0) => React.act(async () => all(name)[index].click())
  const select = async (name, value) => {
    if (options.settings && name === 'session') {
      await React.act(async () => document.querySelector('[data-settings-view=grants]').click())
      assert.ok(!get(name).closest('details, [hidden]'))
    }
    await React.act(async () => { const node = get(name); node.value = value; node.dispatchEvent(new window.Event('change', { bubbles: true })) })
  }
  return { get, all, reads, writes, access, views, render, click, select, window, observe }
}
async function openInbox(t, options) {
  const f = await mount(t, options)
  assert.equal(f.get('item'), undefined)
  await f.click('inbox')
  return f
}
function original(itemId, version, stateRevision = 0) {
  return { itemId, version, stateRevision, sender: 'agent-' + itemId, senderSessionId: 'agent-' + itemId,
    messageId: 'message-' + version, seq: 15, kind: 'agent-message', form: 'relay',
    state: 'pending', blocks: [{ type: 'text', text: '原件 ' + itemId + String.fromCharCode(10) + '末行' }, { type: 'text', text: '<b>not markup</b>' }] }
}
function page(items, extra = {}) {
  return { schemaVersion: 2, representationVersion: 2, kind: 'page', action: 'list', items, total: items.length, next: null, complete: true,
    coverage: { startSeq: 12, end: 19, gap: false, newer: false }, ...extra }
}
export { ok, mount, openInbox, page, original }
