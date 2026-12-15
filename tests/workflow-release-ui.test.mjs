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
const copy = value => structuredClone(value)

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
async function typeText(window, node, value) {
  await React.act(async () => { Object.getOwnPropertyDescriptor(node.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype, 'value').set.call(node, value); node.dispatchEvent(new window.Event('input', { bubbles: true })) })
}

const fallback = { primary: 'matt', extras: [], winners: {} }
const versions = ['v2.0.0-rc.1', 'v1.10.0', 'v1.9.0']
const family = { name: 'Tools', path: '/tools' }
async function open(t, sources = [], discover = () => versions) {
  const calls = []
  let state = { library: { fallback, sources }, binding: null, revision: 3 }
  const remote = {
    readPolicy: async () => ok({ revision: 42, extensionEnabled: false, defaults: {}, workspaceOverrides: {} }),
    readSupervisionConfig: async () => ok({ schemaVersion: 1, revision: 0, defaults: {}, workspaceOverrides: {} }),
    listWorkspaces: async () => ok([{ id: 'alpha', title: 'Alpha', status: 'ok', sessionIds: ['A'] }]),
    workflows: async input => {
      calls.push(copy(input))
      if (input.action === 'save') state = { ...input.settings, revision: state.revision + 1 }
      const effective = state.binding ?? fallback
      const result = { ...state, effective, session: input.action === 'switch' ? effective : fallback, canSwitch: true,
        sources: [], usage: { old: ['session:anonymous'] }, skills: [], conflicts: {}, errors: [], refreshedAt: 1 }
      if (input.action === 'discover') result.releases = await discover()
      if (input.action === 'read' && sources.length) result.sources = [{ ...sources[0], revision: 'active',
        skills: [{ name: 'before', description: 'old' }, { name: 'same', description: 'old' }] }]
      if (input.action === 'preview' && input.source) result.preview = { ...input.source, revision: 'checked',
        skills: [{ name: 'after', description: 'new' }, { name: 'same', description: 'new' }] }
      return ok(copy(result))
    },
  }
  const workflowLocale = { getSnapshot: () => ({ active: 'en' }), subscribe: () => () => {}, resolveText: ({ en }) => en }
  const { container, window } = await mount(t, client.SettingsPage, { view: 'page', remote, workflowLocale, refreshAll() {} })
  const panel = named(container, 'Workflows & Skills')
  await click(panel.querySelector('summary'))
  const press = label => click(button(panel, label))
  await press('Workflow library')
  return { panel, calls, press, pick: (label, value) => select(named(panel, label), value),
    fill: (label, value) => typeText(window, named(panel, label), value) }
}

test('release discovery previews explicit versions before library save; primary and extra rollback use distinct IDs', async t => {
  const { panel, calls, press, pick, fill } = await open(t)
  await press('Add release directory')
  await fill('Family name', family.name)
  await fill('Release parent directory', family.path)
  await press('Discover releases')
  assert.deepEqual(calls.at(-1), { action: 'discover', workspaceId: 'alpha', source: { id: 'discover', ...family } })
  assert.match(panel.textContent, /Latest stable release: v1.10.0/)
  assert.equal(named(panel, 'Release version').value, '')
  assert.equal(button(panel, 'Preview source').disabled, true)
  await pick('Release version', versions[0])
  await press('Preview source')
  await pick('Release version', versions[2])
  assert.equal(button(panel, 'Add to draft').disabled, true)
  await press('Preview source')
  const old = calls.at(-1).source
  assert.deepEqual(old, { ...family, id: old.id, subdir: versions[2], versioned: true })
  await press('Add to draft')
  await press('Rediscover releases')
  assert.equal(named(panel, 'Release version').value, '')
  await pick('Release version', versions[2])
  assert.equal(button(panel, 'Preview source').disabled, true)
  await pick('Release version', versions[1])
  await press('Preview source')
  const current = calls.at(-1).source
  assert.notEqual(current.id, old.id)
  await press('Add to draft')
  assert.equal(calls.some(c => c.action === 'save'), false)
  await press('Save library')
  assert.deepEqual(calls.at(-1).settings, { library: { sources: [old, current], fallback }, binding: null })
  assert.match(named(panel, 'Tools · /tools').textContent, /Latest listed stable release: v1.10.0/)
  await press('Workspace settings')
  await pick('Binding mode', 'override')
  const pack = 'Additional pack version: Tools · /tools'
  await pick(pack, current.id)
  await press('Save workspace settings')
  assert.deepEqual(calls.at(-1).settings.binding.extras, [current.id])
  await pick(pack, old.id)
  await press('Save workspace settings')
  assert.deepEqual(calls.at(-1).settings.binding.extras, [old.id])
  await pick('Primary workflow', current.id)
  await press('Save workspace settings')
  assert.deepEqual(calls.at(-1).settings.binding, { primary: current.id, extras: [], winners: {} })
  await pick('Primary workflow', old.id)
  await press('Save workspace settings')
  assert.equal(calls.at(-1).settings.binding.primary, old.id)
  await pick('Target session', 'A')
  assert.equal(calls.some(c => c.action === 'switch'), false)
  await press('Adopt workspace settings')
  assert.equal(calls.at(-1).action, 'switch')
})

test('rediscovery clears old candidates on empty/error and protects session references', async t => {
  let count = 0
  const { panel, press, pick, fill } = await open(t, [{ ...family, versioned: true, id: 'old', subdir: versions[2] }], () => {
    if (++count === 1) return versions
    if (count === 2) return []
    throw new Error('Unavailable release directory')
  })
  await press('Preview release')
  assert.match(panel.textContent, /checked/)
  assert.equal(panel.querySelector('input[type=checkbox]'), null)
  assert.doesNotMatch(panel.textContent, /Update draft/)
  await press('Close preview')
  await press('Remove')
  assert.equal(button(panel, 'Confirm removal').disabled, true)
  assert.doesNotMatch(panel.textContent, /anonymous/)
  await press('Cancel')
  await press('Rediscover releases')
  await pick('Release version', versions[0])
  await press('Preview source')
  assert.match(panel.textContent, /Added: after/)
  assert.match(panel.textContent, /Removed: before/)
  assert.match(panel.textContent, /Changed descriptions: same/)
  await fill('Release parent directory', '/another')
  assert.equal(button(panel, 'Add to draft').disabled, true)
  assert.equal(panel.querySelector('[aria-label="Release version"]'), null)
  await press('Discover releases')
  assert.match(panel.textContent, /No releases found/)
  await press('Discover releases')
  assert.match(panel.textContent, /Unavailable release directory/)
  assert.equal(button(panel, 'Preview source').disabled, true)
  assert.equal(button(panel, 'Add to draft').disabled, true)
})
