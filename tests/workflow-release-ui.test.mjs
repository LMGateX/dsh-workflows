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
const release = (subdir, index) => ({ ...family, versioned: true, hideCompanions: true, id: 'git-' + index, subdir, git: { branch: 'main', commit: 'a'.repeat(40), tree: 'b'.repeat(40) } })
const inspection = { ...family, branch: 'main', head: 'c'.repeat(40), releases: versions.map(release), warnings: ['Verify manually'] }
async function open(t, sources = [], inspect = () => inspection, initial = {}, rejectPolicy = false, language = 'en') {
  const calls = []
  let state = { library: { fallback, sources }, binding: null, revision: 3, ...initial }
  let session = initial.session ?? fallback
  const remote = {
    readPolicy: async () => ok({ revision: 42, extensionEnabled: false, defaults: {}, workspaceOverrides: {} }),
    readSupervisionConfig: async () => ok({ schemaVersion: 1, revision: 0, defaults: {}, workspaceOverrides: {} }),
    listWorkspaces: async () => ok([{ id: 'alpha', title: 'Alpha', status: 'ok', sessionIds: ['A'] }]),
    workflows: async input => {
      calls.push(copy(input))
      if (input.action === 'save') state = { ...input.settings, revision: state.revision + 1 }
      if (input.action === 'subscribe') state = { ...state, revision: state.revision + 1, library: { fallback, sources: input.inspection.releases } }
      if (input.action === 'companions') {
        if (typeof rejectPolicy === 'function') return rejectPolicy()
        if (rejectPolicy) throw new Error('Workflow settings changed')
        const target = state.library.sources.find(item => item.id === input.sourceId)
        const updated = state.library.sources.map(item => item.path === target.path && item.git?.branch === target.git?.branch
          ? { ...item, hideCompanions: input.hideCompanions } : item)
        state = { ...state, revision: state.revision + 1, library: { fallback, sources: updated } }
      }
      const effective = state.effective ?? state.binding ?? fallback
      if (input.action === 'switch') session = input.mode === 'follow' ? { ...effective, sessionMode: 'follow' } : { ...session, primary: input.versionId ?? session.primary, sessionMode: 'pin' }
      const result = { ...state, effective, session, canSwitch: true,
        sources: [], usage: { old: ['session:anonymous'] }, skills: [], conflicts: {}, errors: [], refreshedAt: 1 }
      if (input.action === 'inspect') result.inspection = await inspect(input.source)
      if (input.action === 'read' && sources.length) result.sources = [{ ...sources[0], revision: 'active',
        ...(initial.loadedDetails ?? {}),
        skills: [{ name: 'before', description: 'old' }, { name: 'same', description: 'old' }] }]
      if (input.action === 'preview' && input.source) result.preview = { ...input.source, revision: 'checked',
        skills: [{ name: 'after', description: 'new' }, { name: 'same', description: 'new' }] }
      return ok(copy(result))
    },
  }
  const workflowLocale = { getSnapshot: () => ({ active: language }), subscribe: () => () => {}, resolveText: messages => messages[language] }
  const { container, window } = await mount(t, client.SettingsPage, { view: 'page', remote, workflowLocale, refreshAll() {} })
  await click(container.querySelector('[data-settings-category=workflows]'))
  const panel = named(container, language === 'zh' ? '工作流与 Skills' : 'Workflows & Skills')
  assert.ok(!panel.closest('details, [hidden]'))
  assert.equal(panel.querySelector('[data-workflow-scopes] [aria-pressed=true]').textContent, language === 'zh' ? '工作区配置' : 'Workspace settings')
  const press = label => click(button(panel, label))
  await press(language === 'zh' ? '工作流库' : 'Workflow library')
  return { panel, calls, press, pick: (label, value) => select(named(panel, label), value),
    fill: (label, value) => typeText(window, named(panel, label), value) }
}

test('release evidence distinguishes the active version from its snapshot and a missing manifest', async t => {
  const source = release('v1.9.0', 2)
  const loadedDetails = { releaseVersion: 'v1.9.0', releaseEvidence: { status: 'verified', sourceKind: 'git',
    hideCompanions: true, workflowId: source.id, revision: 'active', manifestSha256: 'd'.repeat(64) } }
  const { panel, press } = await open(t, [source], undefined, { loadedDetails })
  await press('Workspace settings')
  assert.match(panel.textContent, /Release manifest matches/)
  assert.match(panel.textContent, /Execution revision: active/)
  assert.ok(panel.textContent.includes('d'.repeat(64)))
})


test('a directory release without provenance never claims a verified manifest', async t => {
  const local = { ...family, id: 'disk', versioned: true, subdir: 'v1.9.0' }
  const loadedDetails = { releaseVersion: 'v1.9.0', releaseEvidence: { status: 'unverified', sourceKind: 'directory',
    hideCompanions: false, workflowId: local.id, revision: 'active' } }
  const { panel, press } = await open(t, [local], undefined, { loadedDetails })
  await press('Workspace settings')
  assert.match(panel.textContent, /Release source: Local directory/)
  assert.match(panel.textContent, /Release manifest not verified/)
  assert.doesNotMatch(panel.textContent, /Release manifest matches/)
})

test('session evidence separates the pinned winner from workspace defaults and disappears on retarget', async t => {
  const [, latest, baseline] = inspection.releases
  const winner = { id: baseline.id, name: 'Tools', releaseVersion: baseline.subdir, revision: 'pinned-snapshot',
    skills: ['selected-method'], releaseEvidence: { status: 'verified', revision: 'pinned-snapshot', sourceKind: 'git',
      hideCompanions: true, workflowId: baseline.id, manifestSha256: 'e'.repeat(64) } }
  const { panel, press, pick } = await open(t, [latest, baseline], undefined, {
    effective: { ...fallback, primary: latest.id }, session: { ...fallback, primary: baseline.id, sessionMode: 'pin' }, sessionReleases: [winner],
  })
  await press('Workspace settings')
  await pick('Target session', 'A')
  assert.match(panel.textContent, /Current workspace selection:.*v1[.]10[.]0/)
  assert.match(panel.textContent, /Pinned · Tools.*v1[.]9[.]0/)
  const details = panel.querySelector('[data-session-releases]')
  assert.ok(details)
  assert.match(details.textContent, /v1[.]9[.]0/)
  assert.match(details.textContent, /selected-method/)
  assert.match(details.textContent, /pinned-snapshot/)
  assert.doesNotMatch(details.textContent, /v1[.]10[.]0/)
  await pick('Target session', '')
  assert.equal(panel.querySelector('[data-session-releases]'), null)
})

test('inspect a workflow root, confirm the full baseline, follow stable and pin a rollback', async t => {
  const { panel, calls, press, pick, fill } = await open(t)
  await press('Add workflow')
  assert.equal(named(panel, 'Import type').value, 'releases')
  await fill('Workflow directory', '/Tools')
  await press('Inspect workflow')
  const source = calls.at(-1).source
  assert.deepEqual(calls.at(-1), { action: 'inspect', workspaceId: 'alpha', source: { ...family, path: '/Tools', id: source.id, hideCompanions: true } })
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
  assert.deepEqual(calls.at(-1), { action: 'subscribe', workspaceId: 'alpha', source: { ...family, id: source.id, branch: 'main', hideCompanions: true }, revision: 3, inspection })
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
  assert.equal(calls.at(-1).source.hideCompanions, false)
  await press('Cancel')
  await press('Add Git subscription')
  assert.equal(calls.at(-1).source.hideCompanions, true)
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

test('explicitly keeping companions survives inspection, confirmation and import mode changes', async t => {
  const { panel, calls, press, fill, pick } = await open(t, [], source => ({ ...inspection,
    releases: inspection.releases.map(item => ({ ...item, hideCompanions: source.hideCompanions })) }))
  await press('Add workflow')
  const checkbox = () => panel.querySelector('input[type=checkbox]')
  assert.equal(checkbox().checked, true)
  await click(checkbox())
  assert.match(panel.textContent, /not additional Skills/)
  await pick('Import type', 'ordinary')
  assert.equal(checkbox().checked, false)
  await pick('Import type', 'releases')
  await fill('Workflow directory', '/tools')
  await press('Inspect workflow')
  assert.equal(calls.at(-1).source.hideCompanions, false)
  await press('Confirm import')
  assert.equal(calls.at(-1).source.hideCompanions, false)
  assert.match(panel.textContent, /keep paired drafts/)
})

test('mixed releases require explicit family-wide confirmation and keep local and Git separate', async t => {
  const local = { ...family, versioned: true, id: 'old-local', subdir: 'v1.9.0' }
  const latest = { ...local, id: 'latest-local', subdir: 'v1.10.0', hideCompanions: true }
  const { panel, calls, press } = await open(t, [local, latest, ...inspection.releases])
  const card = named(panel, 'Tools · Local directory · /tools')
  assert.match(card.textContent, /policies differ/)
  assert.match(card.textContent, /exclude paired drafts.*keep paired drafts/)
  assert.equal(button(card, 'Check for updates').disabled, true)
  assert.equal(button(card, 'Add Git subscription').disabled, false)
  await press('Unify companion policy')
  assert.match(card.textContent, /1 of 2 registered releases will change/)
  assert.match(card.textContent, /including pinned sessions/)
  const changes = named(card, 'Companion policy changes')
  assert.match(changes.textContent, /v1.10.0.*Exclude paired drafts.*No change/)
  assert.match(changes.textContent, /v1.9.0.*Keep paired drafts → Exclude paired drafts.*Will change/)
  await click(card.querySelector('input[type=checkbox]'))
  assert.match(changes.textContent, /v1.10.0.*Exclude paired drafts → Keep paired drafts.*Will change/)
  assert.match(changes.textContent, /v1.9.0.*Keep paired drafts.*No change/)
  assert.equal(calls.at(-1).action, 'read')
  await press('Cancel')
  assert.equal(calls.at(-1).action, 'read')
  await press('Unify companion policy')
  assert.equal(card.querySelector('input[type=checkbox]').checked, true)
  await press('Apply to entire workflow')
  assert.deepEqual(calls.at(-1), { action: 'companions', sourceId: latest.id, workspaceId: 'alpha', hideCompanions: true, revision: 3 })
  assert.equal(button(card, 'Check for updates').disabled, false)
  await click(button(card, 'Change companion policy'))
  assert.equal(button(card, 'Apply to entire workflow').disabled, true)
  assert.match(card.textContent, /0 of 2 registered releases will change/)
  await click(card.querySelector('input[type=checkbox]'))
  assert.match(card.textContent, /2 of 2 registered releases will change/)
  await press('Apply to entire workflow')
  assert.equal(calls.at(-1).revision, 4)
  assert.equal(calls.at(-1).hideCompanions, false)
  assert.match(card.textContent, /keep paired drafts/)
  assert.match(named(panel, 'Tools · Git · main · /tools').textContent, /exclude paired drafts/)
})

test('legacy policy wins on rediscovery; preview counts reflect actual results, not configuration', async t => {
  const releases = inspection.releases.map(({ hideCompanions, ...item }) => item)
  const old = { ...releases[2], companions: { paired: 46, excluded: 0 } }
  const { panel, calls, press, fill } = await open(t, [old], () => ({ ...inspection, releases }))
  assert.match(panel.textContent, /46 paired · 0 excluded · 46 kept/)
  await press('Preview release')
  assert.match(panel.textContent, /46 paired · 0 excluded · 46 kept.*checked/)
  await press('Close preview')
  await press('Add workflow')
  await fill('Workflow directory', '/tools')
  await press('Inspect workflow')
  assert.equal(calls.at(-1).source.hideCompanions, true)
  assert.match(panel.textContent, /keep paired drafts.*uses its saved policy/)
  await press('Preview release')
  assert.match(panel.textContent, /counts unavailable/)
  assert.doesNotMatch(panel.textContent, /: 0 paired/)
  await press('Confirm import')
  assert.equal(calls.at(-1).source.hideCompanions, false)
})

test('policy conflict retains the confirmed draft and never relabels an active release', async t => {
  const source = { ...inspection.releases[1], companions: { paired: 46, excluded: 46 } }
  const { panel, press, calls } = await open(t, [source], undefined, {}, true)
  await press('Preview release')
  assert.match(panel.textContent, /46 paired · 46 excluded · 0 kept.*checked/)
  await press('Close preview')
  await press('Change companion policy')
  await click(panel.querySelector('input[type=checkbox]'))
  await press('Apply to entire workflow')
  assert.match(panel.textContent, /Policy change not confirmed.*Workflow settings changed/)
  assert.equal(panel.querySelector('input[type=checkbox]').checked, false)
  assert.equal(calls.at(-1).revision, 3)
  await press('Cancel')
  assert.match(panel.textContent, /exclude paired drafts/)
  assert.doesNotMatch(panel.textContent, /keep paired drafts/)
  assert.equal(button(panel, 'Reload').disabled, false)
})

test('policy preview and wrapped host failures in Chinese identify the release and clear on retargeting', async t => {
  const old = { ...family, versioned: true, id: 'old', subdir: 'v0.1.1', hideCompanions: true }
  const current = { ...family, versioned: true, id: 'current', subdir: 'v0.1.2' }
  let message
  const { panel, calls, press } = await open(t, [old, current], undefined, {}, () => ({ ok: false, error: { message } }), 'zh')
  await press('统一伴生稿策略')
  assert.match(panel.textContent, /共 2 个版本，实际修改 1 个/)
  const list = named(panel, '伴生稿策略变更清单')
  assert.match(list.textContent, /v0.1.2.*保留配对稿 → 排除配对稿.*将修改/)
  assert.match(list.textContent, /v0.1.1.*排除配对稿.*无需修改/)
  for (const [code, expected] of Object.entries({ edit: '正在编辑', hold: '已暂停', pending: '未发布', manual: '手动发布',
    restore: '保留配对稿', conflict: '发布状态', invalid: '校验', stale: '重新读取' })) {
    message = 'Typert: CompanionPolicy:' + code + ':' + (code === 'stale' ? '' : 'v0.1.2')
    await press('确认应用到整个工作流')
    const feedback = panel.querySelector('[role=status]').textContent
    assert(feedback.includes(expected), feedback)
    if (code !== 'stale') assert.match(feedback, /v0.1.2/)
    assert.doesNotMatch(feedback, /CompanionPolicy|object Object|Typert/)
    assert.equal(calls.at(-1).revision, 3)
  }
  message = 'Tools v0.1.2: resolve active edits, holds or manual publication before changing companion policy'
  await press('确认应用到整个工作流')
  assert.match(panel.textContent, /v0.1.2.*发布保护/)
  assert.doesNotMatch(panel.textContent, /resolve active edits/)
  await click(panel.querySelector('input[type=checkbox]'))
  assert.doesNotMatch(panel.textContent, /发布保护/)
  assert.match(list.textContent, /v0.1.1.*排除配对稿 → 保留配对稿.*将修改/)
  assert.equal(calls.filter(row => row.action !== 'read' && row.action !== 'companions').length, 0)
})

test('English policy rejection shows specific version and action instead of raw host diagnostics', async t => {
  const { panel, press } = await open(t, inspection.releases, undefined, {}, () => { throw new Error('rpc: CompanionPolicy:edit:v2.0.0-rc.1') })
  await press('Change companion policy')
  await click(panel.querySelector('input[type=checkbox]'))
  await press('Apply to entire workflow')
  assert.match(panel.textContent, /v2.0.0-rc.1.*being edited.*retry/)
  assert.doesNotMatch(panel.textContent, /CompanionPolicy/)
})
