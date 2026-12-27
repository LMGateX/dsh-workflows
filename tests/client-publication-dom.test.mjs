import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFile } from 'node:fs/promises'
import * as React from 'react'
import { Window } from 'happy-dom'
import { buildClient } from '../scripts/build-client.mjs'
import { PRIMITIVES_ID, clientPrimitives } from './fixtures/client-primitives.mjs'

// Real React and DOM integration, not a graphical-browser or live-profile probe.
// Only the public built exports, DOM interactions and controlled Remote contract are observed.
const built = process.env.DSH_CONTROLS_CLIENT_BUNDLE ? { code: await readFile(process.env.DSH_CONTROLS_CLIENT_BUNDLE, 'utf8') } : await buildClient()
let registration
vm.runInThisContext('(function(window){' + built.code + '\n})')({ __ModuleLoader__: { load: value => { registration = value } } })
const primitives = clientPrimitives(React)
const client = registration.factory(name => { if (name === 'react') return React; if (name === PRIMITIVES_ID) return primitives; throw new Error('Unexpected request ' + name) })
const ok = value => ({ ok: true, value })
async function mount(t, component, props) {
  const window = new Window({ url: 'http://localhost/', settings: { disableCSSFileLoading: true, disableJavaScriptFileLoading: true } })
  const globals = { window, document: window.document, navigator: window.navigator, HTMLElement: window.HTMLElement,
    HTMLInputElement: window.HTMLInputElement, Node: window.Node, Event: window.Event, MouseEvent: window.MouseEvent,
    IS_REACT_ACT_ENVIRONMENT: true }
  const previous = new Map(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]))
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
  const errors = [], originalError = console.error, originalWarn = console.warn
  console.error = console.warn = (...args) => { errors.push(args.map(String).join(' ')) }
  const { createRoot } = await import('react-dom/client')
  const container = window.document.createElement('div'); window.document.body.append(container)
  const root = createRoot(container)
  t.after(async () => {
    try { await React.act(async () => root.unmount()); await window.happyDOM.close() }
    finally {
      console.error = originalError; console.warn = originalWarn
      for (const [key, descriptor] of previous) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key] }
    }
    assert.deepEqual(errors, [], 'real React rendering must not warn or error')
  })
  await React.act(async () => root.render(React.createElement(component, props)))
  return { container, window, root }
}
function named(container, label) {
  const found = container.querySelector('[aria-label="' + label + '"]')
  assert(found, 'missing accessible element: ' + label)
  return found
}
function button(container, label) {
  const found = [...container.querySelectorAll('button')].find(row => row.textContent === label)
  assert(found, 'missing button: ' + label)
  return found
}
async function click(element) { await React.act(async () => element.click()) }
async function select(element, value) { await React.act(async () => { element.value = value; element.dispatchEvent(new element.ownerDocument.defaultView.Event('change', { bubbles: true })) }) }

async function setup(t, en = false) {
  const calls = []
  const effective = { primary: 'tools', extras: ['matt'], winners: {} }
  const library = { sources: [{ id: 'tools', name: 'Tools', path: '/tools' }], fallback: effective }
  let owner = 'owner'
  const publication = { mode: 'auto', state: 'pending', revision: 'stable' }
  const remote = {
    readPolicy: async () => ok({ revision: 1, extensionEnabled: false, defaults: {}, workspaceOverrides: {} }),
    readSupervisionConfig: async () => ok({ schemaVersion: 1, revision: 0, defaults: {}, workspaceOverrides: {} }),
    listWorkspaces: async () => ok([{ id: 'alpha', title: 'Alpha', status: 'ok', sessionIds: ['owner', 'other'] }]),
    workflows: async request => {
      calls.push(request)
      const { operation, sessionId } = request
      if (operation === 'manual' || operation === 'auto') publication.mode = operation
      if (operation === 'begin' || operation === 'takeover') {
        owner = sessionId
        publication.state = 'editing'
      }
      if (operation === 'hold' || operation === 'cancel') publication.state = 'held'
      if (operation === 'apply' || operation === 'finish') publication.state = 'active'
      const tools = { ...publication }
      if (tools.state === 'editing') {
        tools.startedAt = 1700000000000
        tools.baseRevision = 'original-1'
        if (sessionId === owner) tools.editId = owner === 'owner' ? 'private-handle' : 'new-handle'
        else tools.takeoverToken = 'confirmation-key'
      }
      const preview = operation === 'preview' ? { id: 'tools', name: 'Tools', revision: 'candidate-2', skills: [] } : undefined
      return ok({ effective, library, binding: null, publications: { tools }, preview, revision: 42, sources: [], skills: [], conflicts: {}, errors: [], refreshedAt: 1 })
    },
  }
  const workflowLocale = en ? { getSnapshot: () => ({ active: 'en' }), subscribe: () => () => {}, resolveText: ({ en }) => en } : undefined
  const { container } = await mount(t, client.SettingsPage, { view: 'page', remote, workflowLocale, refreshAll() {} })
  await click(container.querySelector('[data-settings-category=workflows]'))
  const panel = named(container, en ? 'Workflows & Skills' : '工作流与 Skills')
  assert.ok(!panel.closest('details, [hidden]'))
  assert.equal(panel.querySelector('[data-workflow-scopes] [aria-pressed=true]').textContent, en ? 'Workspace settings' : '工作区配置')
  return { panel, calls, publication }
}

test('saved source updates: mode, isolated candidate, explicit apply, errors and draft protection', async t => {
  const { panel, calls, publication } = await setup(t, true)
  assert.equal(panel.querySelectorAll('[aria-label="Update mode"]').length, 1)
  assert.match(panel.textContent, /Changes pending/)
  assert.doesNotMatch(panel.textContent, /Begin edit/)
  await select(named(panel, 'Update mode'), 'manual')
  assert.deepEqual(calls.at(-1), { action: 'publication', workspaceId: 'alpha', revision: 42, sourceId: 'tools', operation: 'manual' })
  await click(button(panel, 'Preview candidate'))
  assert.equal(calls.at(-1).operation, 'preview')
  assert.match(panel.textContent, /Active revision: stable.*candidate-2/)
  await click(button(panel, 'Validate and apply'))
  assert.equal(calls.at(-1).operation, 'apply')
  assert.doesNotMatch(panel.textContent, /candidate-2/)
  publication.state = 'failed'; publication.error = 'invalid source'
  await click(button(panel, 'Check status'))
  assert.equal(calls.at(-1).operation, 'status')
  assert.match(panel.textContent, /Validation failed.*Active revision: stable.*invalid source/)
  await select(named(panel, 'Binding mode'), 'override')
  assert.doesNotMatch(panel.textContent, /Validate and apply/)
})

test('only a selected non-owner can confirm takeover; session changes clear confirmation and use the new edit ID', async t => {
  const { panel, calls, publication } = await setup(t, true)
  publication.state = 'editing'
  await click(button(panel, 'Check status'))
  assert.match(panel.textContent, /Edit started: .*Base revision: original-1/)
  assert.doesNotMatch(panel.textContent, /Take over edit|confirmation-key|lease expires/)
  await select(named(panel, 'Target session'), 'other')
  const count = calls.length
  await click(button(panel, 'Take over edit'))
  assert.match(panel.textContent, /Transfer this edit to session other.*old transaction becomes invalid/)
  assert.doesNotMatch(panel.textContent, /private-handle|confirmation-key|Finish and apply/)
  await click(button(panel, 'Back'))
  assert.doesNotMatch(panel.textContent, /Confirm takeover/)
  await click(button(panel, 'Take over edit'))
  assert.equal(calls.length, count)
  await select(named(panel, 'Target session'), 'owner')
  assert.doesNotMatch(panel.textContent, /Confirm takeover|Take over edit/)
  await select(named(panel, 'Target session'), 'other')
  assert.doesNotMatch(panel.textContent, /Confirm takeover/)
  await click(button(panel, 'Take over edit'))
  await click(button(panel, 'Confirm takeover'))
  const command = { action: 'publication', workspaceId: 'alpha', sessionId: 'other', revision: 42, sourceId: 'tools' }
  assert.deepEqual(calls.at(-1), { ...command, operation: 'takeover', takeoverToken: 'confirmation-key' })
  assert.doesNotMatch(panel.textContent, /Take over edit|new-handle|private-handle|confirmation-key/)
  await click(button(panel, 'Finish and apply'))
  assert.deepEqual(calls.at(-1), { ...command, operation: 'finish', editId: 'new-handle' })
})

test('edit controls follow the selected session; interruption needs explicit confirmation', async t => {
  const { panel, calls } = await setup(t)
  await select(named(panel, '目标会话'), 'owner')
  const command = { action: 'publication', workspaceId: 'alpha', sessionId: 'owner', revision: 42, sourceId: 'tools' }
  await click(button(panel, '开始编辑'))
  assert.deepEqual(calls.at(-1), { ...command, operation: 'begin' })
  assert.doesNotMatch(panel.textContent, /private-handle|确认接管|接管编辑|校验并应用|租约|到期/)
  assert.ok(panel.textContent.includes('开始编辑时间：' + new Date(1700000000000).toLocaleString()))
  assert.match(panel.textContent, /编辑基准版本：original-1/)
  await click(button(panel, '中断编辑'))
  await click(button(panel, '确认暂停'))
  assert.deepEqual(calls.at(-1), { ...command, operation: 'hold', editId: 'private-handle' })
  await click(button(panel, '开始编辑'))
  await click(button(panel, '完成编辑并应用'))
  assert.deepEqual(calls.at(-1), { ...command, operation: 'finish', editId: 'private-handle' })
  await click(button(panel, '开始编辑'))
  await click(button(panel, '取消编辑并保持暂停'))
  assert.deepEqual(calls.at(-1), { ...command, operation: 'cancel', editId: 'private-handle' })
  await click(button(panel, '开始编辑'))
  await select(named(panel, '目标会话'), 'other')
  assert.doesNotMatch(panel.textContent, /完成编辑并应用|取消编辑并保持暂停|校验并应用/)
  const count = calls.length
  await click(button(panel, '中断编辑'))
  await click(button(panel, '返回'))
  await click(button(panel, '中断编辑'))
  assert.equal(calls.length, count)
  await click(button(panel, '确认暂停'))
  assert.deepEqual(calls.at(-1), { ...command, sessionId: 'other', operation: 'hold', takeoverToken: 'confirmation-key' })
  assert.match(panel.textContent, /已暂停，等待确认/)
})
