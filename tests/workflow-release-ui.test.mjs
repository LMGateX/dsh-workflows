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
const release = (subdir, index) => ({ ...family, versioned: true, id: 'git-' + index, subdir, git: { branch: 'main', commit: 'a'.repeat(40), tree: 'b'.repeat(40) } })
const inspection = { ...family, branch: 'main', head: 'c'.repeat(40), releases: versions.map(release), warnings: ['Verify manually'] }
async function open(t, sources = [], inspect = () => inspection, initial = {}) {
  const calls = []
  let state = { library: { fallback, sources }, binding: null, revision: 3, ...initial }
  let session = fallback
  const remote = {
    readPolicy: async () => ok({ revision: 42, extensionEnabled: false, defaults: {}, workspaceOverrides: {} }),
    readSupervisionConfig: async () => ok({ schemaVersion: 1, revision: 0, defaults: {}, workspaceOverrides: {} }),
    listWorkspaces: async () => ok([{ id: 'alpha', title: 'Alpha', status: 'ok', sessionIds: ['A'] }]),
    workflows: async input => {
      calls.push(copy(input))
      if (input.action === 'save') state = { ...input.settings, revision: state.revision + 1 }
      if (input.action === 'subscribe') state = { ...state, revision: state.revision + 1, library: { fallback, sources: input.inspection.releases } }
      const effective = state.effective ?? state.binding ?? fallback
      if (input.action === 'switch') session = input.mode === 'follow' ? { ...effective, sessionMode: 'follow' } : { ...session, primary: input.versionId ?? session.primary, sessionMode: 'pin' }
      const result = { ...state, effective, session, canSwitch: true,
        sources: [], usage: { old: ['session:anonymous'] }, skills: [], conflicts: {}, errors: [], refreshedAt: 1 }
      if (input.action === 'inspect') result.inspection = await inspect(input.source)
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

test('inspect a workflow root, confirm the full baseline, follow stable and pin a rollback', async t => {
  const { panel, calls, press, pick, fill } = await open(t)
  await press('Add workflow')
  assert.equal(named(panel, 'Import type').value, 'releases')
  await fill('Workflow directory', '/Tools')
  await press('Inspect workflow')
  const source = calls.at(-1).source
  assert.deepEqual(calls.at(-1), { action: 'inspect', workspaceId: 'alpha', source: { ...family, path: '/Tools', id: source.id } })
  assert.match(panel.textContent, /Verify manually.*Latest stable release: v1.10.0/)
  assert.match(panel.textContent, /Register together: v2.0.0-rc.1, v1.10.0, v1.9.0.*Workflow-Release/)
  const [, current, old] = inspection.releases
  assert.equal(named(panel, 'Release version').value, current.id)
  await pick('Release version', old.id)
  await press('Preview release')
  assert.deepEqual(calls.at(-1).source, old)
  assert.match(panel.textContent, /checked/)
  await pick('Release version', current.id)
  assert.doesNotMatch(panel.textContent, /after · new/)
  await press('Confirm import')
  assert.deepEqual(calls.at(-1), { action: 'subscribe', workspaceId: 'alpha', source: { ...family, id: source.id, branch: 'main' }, revision: 3, inspection })
  assert.equal(calls.some(c => c.action === 'save'), false)
  assert.match(named(panel, 'Tools · Git · main · /tools').textContent, /Manage releases · 3/)
  assert.doesNotMatch(panel.textContent, /Save library|Not loaded|Add to draft/)
  await press('Workspace settings')
  await pick('Binding mode', 'override')
  const pack = 'Additional pack version: Tools · Git · main'
  await pick(pack, 'follow')
  await press('Save workspace settings')
  assert.deepEqual(calls.at(-1).settings.binding, { ...fallback, extras: [current.id], follow: [current.id] })
  await pick(pack, 'pin:' + old.id)
  await press('Save workspace settings')
  assert.deepEqual(calls.at(-1).settings.binding, { ...fallback, extras: [old.id] })
  await pick('Primary workflow', current.id)
  assert.equal(named(panel, 'Version policy').value, 'follow')
  await press('Save workspace settings')
  assert.deepEqual(calls.at(-1).settings.binding, { primary: current.id, extras: [], winners: {}, follow: [current.id] })
  await pick('Version policy', 'pin')
  await pick('Pinned release', old.id)
  await press('Save workspace settings')
  assert.deepEqual(calls.at(-1).settings.binding, { primary: old.id, extras: [], winners: {} })
  await pick('Target session', 'A')
  assert.equal(calls.some(c => c.action === 'switch'), false)
  await press('Unpin and follow workspace')
  assert.equal(calls.at(-1).mode, 'follow')
  assert.match(panel.textContent, /Following workspace.*Matches workspace/)
  await press('Pin current release')
  assert.equal(calls.at(-1).mode, 'pin')
  assert.equal(calls.at(-1).versionId, undefined)
  await pick('Choose primary release', current.id)
  await press('Switch and pin release')
  assert.deepEqual(calls.at(-1), { action: 'switch', mode: 'pin', versionId: current.id, workspaceId: 'alpha', revision: 8, sessionId: 'A' })
})

test('rediscovery invalidates stale results and preserves references without leaking session IDs', async t => {
  let count = 0
  const old = { ...inspection.releases[2], id: 'old' }
  const { panel, calls, press, fill } = await open(t, [old], () => {
    if (++count === 1) return inspection
    if (count === 2) return { ...inspection, releases: [] }
    throw new Error('Unavailable release directory')
  })
  await press('Preview release')
  assert.match(panel.textContent, /checked/)
  assert.equal(panel.querySelector('input[type=checkbox]'), null)
  await press('Close preview')
  await press('Remove subscription')
  assert.equal(button(panel, 'Confirm removal').disabled, true)
  assert.doesNotMatch(panel.textContent, /anonymous/)
  await press('Cancel')
  await press('Check for updates')
  assert.equal(calls.at(-1).source.branch, 'main')
  assert.match(panel.textContent, /Register together: v2.0.0-rc.1, v1.10.0Not just the preview/)
  await press('Preview release')
  assert.match(panel.textContent, /Added: after/)
  assert.match(panel.textContent, /Removed: before/)
  assert.match(panel.textContent, /Changed descriptions: same/)
  await fill('Workflow directory', '/another')
  assert.equal(panel.querySelector('[aria-label="Release version"]'), null)
  await press('Inspect workflow')
  assert.match(panel.textContent, /No releases found/)
  await press('Inspect workflow')
  assert.match(panel.textContent, /Unavailable release directory/)
  assert.doesNotMatch(panel.textContent, /Confirm import/)
})

test('Git and local sources can coexist without selecting the same directory twice', async t => {
  const local = { ...family, id: 'local-1', versioned: true, subdir: versions[2] }
  const { panel, calls, press, pick } = await open(t, [local, ...inspection.releases])
  assert.ok(named(panel, 'Tools · Local directory · /tools'))
  assert.ok(named(panel, 'Tools · Git · main · /tools'))
  await press('Check for updates')
  assert.equal(calls.at(-1).source.branch, '-')
  await press('Cancel')
  await press('Workspace settings')
  await pick('Binding mode', 'override')
  await pick('Additional pack version: Tools · Local directory', 'pin:' + local.id)
  assert.equal(named(panel, 'Additional pack version: Tools · Git · main').disabled, true)
  await pick('Primary workflow', inspection.releases[1].id)
  await press('Save workspace settings')
  assert.deepEqual(calls.at(-1).settings.binding.extras, [])
})

test('workspace distinguishes the saved baseline from the adopted release and pins the latter', async t => {
  const [, latest, baseline] = inspection.releases
  const { panel, calls, press, pick } = await open(t, inspection.releases, undefined, {
    binding: { ...fallback, primary: baseline.id, follow: [baseline.id] },
    effective: { ...fallback, primary: latest.id, follow: [latest.id] },
    warnings: ['Skipped ambiguous release']
  })
  assert.match(panel.textContent, /Skipped ambiguous release/)
  await press('Workspace settings')
  assert.match(panel.textContent, /Following from: v1.9.0 · Currently using: v1.10.0/)
  await pick('Version policy', 'pin')
  assert.equal(named(panel, 'Pinned release').value, latest.id)
  await press('Save workspace settings')
  assert.deepEqual(calls.at(-1).settings.binding, { ...fallback, primary: latest.id })
})
