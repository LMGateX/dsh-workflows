import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFile } from 'node:fs/promises'
import * as React from 'react'
import { Window } from 'happy-dom'
import { buildClient } from '../scripts/build-client.mjs'
import { MemoryControlsStorage, WorkspaceControls, resolvePolicy } from '../lib/controls/index.js'
import { parseInstrumentCommand } from '../lib/controls/instrument-state.js'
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
function fixture(extra = {}) {
  const calls = { policy: [], supervision: [], refresh: 0, observe: [] }
  let policy = { revision: 42, extensionEnabled: false, defaults: {}, workspaceOverrides: {} }
  let supervision = { schemaVersion: 1, revision: 0, defaults: {}, workspaceOverrides: {} }
  const remote = {
    readPolicy: async () => ok(copy(policy)),
    listWorkspaces: async () => ok([{ id: 'work-one', title: '审计工作区', status: 'ok', sessionIds: [] }]),
    savePolicy: async (intent, revision) => {
      calls.policy.push({ intent: copy(intent), revision })
      const { policyVersion, ...saved } = copy(intent)
      assert.equal(policyVersion, 2)
      policy = { ...saved, revision: revision + 1 }
      return ok(copy(policy))
    },
    readSupervisionConfig: async () => ok(copy(supervision)),
    saveSupervisionConfig: async (intent, revision) => { calls.supervision.push({ intent: copy(intent), revision }); supervision = { schemaVersion: 1, revision: revision + 1, ...copy(intent) }; return ok(copy(supervision)) },
    readSupervision: async () => ok(null),
    ...extra,
  }
  return { calls, remote, props: { view: 'page', remote, refreshAll: () => { calls.refresh++ }, observe: id => { calls.observe.push(id); throw new Error('unexpected Session observation') } } }
}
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
function normalText(container) {
  const clone = container.cloneNode(true)
  for (const details of clone.querySelectorAll('details:not([open])')) {
    const summary = details.querySelector('summary')?.cloneNode(true)
    details.replaceChildren(...(summary ? [summary] : []))
  }
  return clone.textContent
}
async function click(element) { await React.act(async () => element.click()) }
async function select(element, value) { await React.act(async () => { element.value = value; element.dispatchEvent(new element.ownerDocument.defaultView.Event('change', { bubbles: true })) }) }

test('workflow settings preview a Git library source, fence stale drafts, and adopt a saved binding explicitly', async t => {
  const calls = []
  const fallback = { primary: 'matt', extras: [], winners: {} }
  let state = { library: { sources: [], fallback }, binding: null, revision: 7 }
  let stale = true
  const f = fixture({
    listWorkspaces: async () => ok([{ id: 'alpha', title: 'Alpha', status: 'ok', sessionIds: ['session-A'] }]),
    workflows: async request => {
      calls.push(copy(request))
      if (request.action === 'save') {
        if (stale) return { ok: false, error: new Error('revision conflict') }
        state = { ...request.settings, revision: state.revision + 1 }
      }
      const preview = request.source && { ...request.source, skills: [{ name: 'review', description: 'Review changes' }], sourceCommit: 'commit-42', revision: 'digest-42' }
      const effective = state.binding ?? fallback
      return ok(copy({ ...state, effective, sources: [], preview, usage: {}, conflicts: {}, skills: [], errors: [], refreshedAt: 1,
        canSwitch: true, session: request.action === 'switch' ? effective : fallback }))
    },
  })
  const workflowLocale = { getSnapshot: () => ({ active: 'en' }), subscribe: () => () => {}, resolveText: ({ en }) => en }
  const { container, window } = await mount(t, client.SettingsPage, { ...f.props, workflowLocale })
  await click(button(container, 'Workflow management'))
  const panel = named(container, 'Workflows & Skills')
  assert.equal(panel.closest('[data-settings-panel]').hidden, false)
  assert.equal(named(panel, 'Workspace').value, 'alpha')
  assert.ok(!named(panel, 'Workspace').closest('details, [hidden]'), 'entering workflow management exposes the workspace directly')
  const scopes = named(panel, 'Configuration scope')
  assert.equal(scopes.closest('details, [hidden]'), null)
  assert.deepEqual([...scopes.querySelectorAll('button')].map(option => option.textContent), ['Workspace settings', 'Workflow library', 'Global default'])
  assert.equal(button(scopes, 'Workspace settings').getAttribute('aria-pressed'), 'true')
  assert.equal(named(panel, 'Binding mode').closest('details, [hidden]'), null)
  await click(button(scopes, 'Workflow library'))
  assert.match(normalText(panel), /Bilingual reference.*bilingual\/mattpocock\/.*bilingual\/superpowers\/.*Chinese translations are excluded from execution snapshots/)
  await click(button(panel, 'Add workflow'))
  await select(named(panel, 'Import type'), 'ordinary')
  await typeText(window, named(panel, 'Display name'), 'Tools')
  await typeText(window, named(panel, 'Host directory or repository root'), '/repo')
  await select(named(panel, 'Read mode'), 'git')
  await typeText(window, named(panel, 'Local branch (no remote fetch)'), 'main')
  assert.equal(button(panel, 'Confirm addition').disabled, true)
  await click(button(panel, 'Preview source'))
  assert.match(panel.textContent, /commit-42.*digest-42.*review · Review changes/)
  await typeText(window, named(panel, 'Subdirectory (optional)'), 'process')
  assert.equal(button(panel, 'Confirm addition').disabled, true, 'editing invalidates preview')
  const hide = panel.querySelector('input[type=checkbox]')
  assert.equal(hide.checked, true)
  await click(button(panel, 'Preview source'))
  const source = calls.at(-1).source
  assert.equal(calls.at(-1).scope, 'library')
  assert.deepEqual(source, { id: source.id, name: 'Tools', path: '/repo', branch: 'main', subdir: 'process', hideCompanions: true })
  await click(button(panel, 'Confirm addition'))
  assert.match(panel.textContent, /Draft retained.*revision conflict/)
  stale = false
  assert.equal(calls.at(-1).settings.binding, null)
  await click(button(panel, 'Workspace settings'))
  assert.match(panel.textContent, /Cancel navigation and confirm/)
  await click(button(panel, 'Cancel'))
  await click(button(panel, 'Confirm addition'))
  assert.equal(calls.at(-1).revision, 7)
  assert.equal(calls.at(-1).workspaceId, 'alpha')
  assert.deepEqual(state.library, { sources: [source], fallback })
  assert.equal(calls.at(-1).scope, 'library')
  await click(button(panel, 'Workspace settings'))
  await select(named(panel, 'Binding mode'), 'override')
  await select(named(panel, 'Primary workflow'), source.id)
  assert.equal(named(panel, 'Target session').disabled, true)
  await click(button(panel, 'Save workspace settings'))
  assert.equal(calls.at(-1).scope, 'workspace')
  assert.equal(calls.at(-1).revision, 8)
  assert.equal(state.binding.primary, source.id)
  await select(named(panel, 'Target session'), 'session-A')
  assert.equal(calls.at(-1).action, 'read')
  assert.match(panel.textContent, /Differs from workspace/)
  await click(button(panel, 'Unpin and follow workspace'))
  assert.deepEqual(calls.at(-1), { workspaceId: 'alpha', sessionId: 'session-A', action: 'switch', mode: 'follow', revision: 9 })
  assert.match(panel.textContent, /Matches workspace/)
  assert.deepEqual(f.calls.policy, [])
})

test('workspace authoring is an independent CAS even without a binding, and preserves dirty drafts', async t => {
  const calls = []
  const fallback = { primary: null, extras: [], winners: {} }
  const library = { sources: [{ id: 'tools', name: 'Tools', path: '/tools' }], fallback }
  let revision = 8, authoringEnabled = false
  const f = fixture({ workflows: async request => {
    calls.push(copy(request))
    if (request.action === 'authoring') {
      authoringEnabled = request.enabled
      revision++
    }
    const binding = request.settings?.binding ?? null
    return ok(copy({ revision, library, binding, effective: binding ?? fallback, sources: [], skills: [], conflicts: {}, errors: [], refreshedAt: 1,
      authoringEnabled, authoringConflicts: binding?.primary === 'tools' ? ['tools'] : [] }))
  } })
  const { container } = await mount(t, client.SettingsPage, f.props)
  await click(button(container, '工作流管理'))
  const panel = named(container, '工作流与 Skills')
  assert.equal(panel.closest('[data-settings-panel]').hidden, false)
  assert.ok(!named(panel, '目标工作区').closest('details, [hidden]'))
  assert.match(normalText(panel), /首次绑定前.*预览.*生效快照.*解除绑定不会删除文件/)
  assert.match(named(panel, '工作流创作助手').textContent, /无需启用主工作流.*不写入项目文件.*不授予.*已停用/)
  await click(button(panel, '启用创作助手'))
  assert.deepEqual(calls.at(-1), { action: 'authoring', workspaceId: 'work-one', revision: 8, enabled: true })
  assert.equal(named(panel, '绑定方式').value, 'inherit')
  await select(named(panel, '绑定方式'), 'override')
  await select(named(panel, '主工作流'), 'tools')
  assert.equal(button(panel, '停用创作助手').disabled, true)
  await click(button(panel, '预览组合'))
  assert.match(named(panel, '工作区预览').textContent, /workflow-authoring 同名冲突.*Tools · tools/)
  assert.equal(button(panel, '保存工作区配置').disabled, false)
  await click(button(panel, '放弃草稿并重读'))
  await click(button(panel, '停用创作助手'))
  assert.deepEqual(calls.at(-1), { action: 'authoring', workspaceId: 'work-one', revision: 9, enabled: false })
  assert.deepEqual(calls.map(row => row.action), ['read', 'authoring', 'preview', 'read', 'authoring'])
  assert.deepEqual(f.calls.policy, [])
})

test('authoring reports host conflicts and failed writes without claiming a new state', async t => {
  const effective = { primary: null, extras: [], winners: {} }
  const f = fixture({ workflows: async request => request.action === 'authoring'
    ? { ok: false, error: new Error('revision conflict') }
    : ok({ revision: 3, library: { sources: [], fallback: effective }, binding: null, effective, sources: [], skills: [], conflicts: {},
      errors: [], refreshedAt: 1, authoringEnabled: true, authoringConflicts: ['@host'] }) })
  const workflowLocale = { getSnapshot: () => ({ active: 'en' }), subscribe: () => () => {}, resolveText: ({ en }) => en }
  const { container } = await mount(t, client.SettingsPage, { ...f.props, workflowLocale })
  await click(container.querySelector('[data-settings-category=workflows]'))
  const panel = named(container, 'Workflows & Skills')
  assert.ok(!panel.closest('details, [hidden]'))
  assert.match(normalText(panel), /first binding.*active snapshot/)
  assert.match(named(panel, 'Workflow authoring assistant').textContent, /workflow-authoring name conflict.*Host/)
  await click(button(panel, 'Disable authoring assistant'))
  assert.match(normalText(panel), /not confirmed.*Reload to verify.*revision conflict/)
  assert.equal(button(panel, 'Disable authoring assistant').disabled, false)
  await click(button(panel, 'Global default'))
  assert.doesNotMatch(normalText(panel), /Disable authoring assistant/)
})

async function authoringPage(t, authoringSession, props = {}) {
  const workflows = []
  const fallback = { primary: 'matt', extras: [], winners: {} }
  const f = fixture({ authoringSession,
    listWorkspaces: async () => ok([
      { id: 'A', title: 'Alpha', status: 'ok', sessionIds: ['used'] },
      { id: 'B', title: 'Beta', status: 'ok', sessionIds: [] },
      { id: 'C', title: 'Unknown', status: 'missing-dir' },
      { id: 'D', title: ' Alpha  ', status: 'ok', sessionIds: [] },
    ]),
    workflows: async request => {
      workflows.push(copy(request))
      const restricted = request.sessionId === 'used'
      return ok({ revision: 72, authoringEnabled: false, library: { fallback, sources: [] }, binding: null,
        effective: restricted ? { ...fallback, primary: null } : fallback, canSwitch: !restricted,
        sources: [], skills: [], conflicts: {}, errors: [], refreshedAt: 1 })
    },
  })
  const { container } = await mount(t, client.SettingsPage, { ...f.props, ...props })
  await click(container.querySelector('[data-settings-category=workflows]'))
  const panel = container.querySelector('[data-workflow-editor]')
  assert.ok(!panel.closest('details, [hidden]'))
  const section = () => panel.querySelector('[data-workflow-authoring-session]')
  const action = name => section()?.querySelector(`[data-authoring-action=${name}]`)
  return { panel, section, action, workflows, calls: f.calls, remote: f.remote }
}

test('one-shot authoring uses its workspace revision, not the binding draft or assistant switch', async t => {
  const calls = []
  let view = { revision: 0, pending: false }
  const f = await authoringPage(t, async request => {
    calls.push(request)
    if (request.action !== 'read') view = { ...view, pending: request.action === 'arm', revision: view.revision + 1 }
    return ok(view)
  })
  assert.match(f.section().textContent, /Alpha · A.*未指定/)
  assert.match(f.section().textContent, /创作助手.*复用空白旧会话/)
  assert.equal(f.action('arm').textContent, '下一个新顶级会话用于创作（仅一次）')
  await select(named(f.panel, '绑定方式'), 'override')
  await click(f.action('arm'))
  assert.match(f.section().textContent, /等待下一个新顶级会话/)
  assert.equal(f.action('arm'), null)
  assert.equal(f.action('cancel').textContent, '取消指定')
  view = { revision: 2, pending: false, lastSessionId: 'used' }
  await click(f.action('read'))
  assert.match(f.section().textContent, /后续新会话为普通模式/)
  assert.match(f.section().querySelector('[data-authoring-last]').textContent, /used/)
  await click(f.action('arm'))
  assert.match(f.section().textContent, /等待下一个新顶级会话/)
  assert.doesNotMatch(f.section().textContent, /后续新会话为普通模式/)
  await click(f.action('cancel'))
  assert.match(f.section().textContent, /未指定/)
  assert.match(f.section().querySelector('[data-authoring-last]').textContent, /used/)
  assert.deepEqual(calls, [
    { action: 'read', workspaceId: 'A' }, { action: 'arm', workspaceId: 'A', revision: 0 },
    { action: 'read', workspaceId: 'A' }, { action: 'arm', workspaceId: 'A', revision: 2 },
    { action: 'cancel', workspaceId: 'A', revision: 3 },
  ])
  assert.equal(named(f.panel, '绑定方式').value, 'override')
  assert.equal(button(f.panel, '启用创作助手').disabled, true)
  assert.deepEqual(f.workflows, [{ action: 'read', workspaceId: 'A' }])
  assert.deepEqual(f.calls.policy, [])
  await select(named(f.panel, '目标工作区'), 'B')
  assert.equal(f.section(), null, 'no ambiguous writes during a dirty-workspace handoff')
})

test('one-shot authoring rejects unverified and stale scopes, reconnects by read and never repeats a write', async t => {
  const calls = [], listeners = new Set(), late = Promise.withResolvers(), write = Promise.withResolvers()
  let generation = { id: 1 }
  const f = await authoringPage(t, async request => {
    calls.push(request)
    if (request.workspaceId === 'A') return late.promise
    if (request.action === 'arm') return write.promise
    return ok({ revision: 5, pending: false })
  }, { deliveryGeneration: { getSnapshot: () => generation, subscribe: fn => { listeners.add(fn); return () => listeners.delete(fn) } } })
  const connect = value => React.act(async () => { generation = value; for (const fn of listeners) fn() })
  await select(named(f.panel, '目标工作区'), 'B')
  await React.act(async () => late.resolve(ok({ revision: 9, pending: true, lastSessionId: 'old-A' })))
  assert.match(f.section().textContent, /Beta.*未指定/)
  await click(f.action('arm'))
  assert.equal(f.section().querySelector('button:enabled'), null)
  await connect(undefined)
  assert.match(f.section().textContent, /连接已断开/)
  await connect({ id: 2 })
  await React.act(async () => write.resolve(ok({ revision: 6, pending: true, lastSessionId: 'old-B' })))
  assert.doesNotMatch(f.section().textContent, /old-A|old-B|等待下一个新顶级会话/)
  assert.ok(f.action('arm'))
  await select(named(f.panel, '目标工作区'), 'C')
  assert.equal(f.action('arm') ?? null, null)
  assert.deepEqual(calls, [{ action: 'read', workspaceId: 'A' }, { action: 'read', workspaceId: 'B' },
    { action: 'arm', workspaceId: 'B', revision: 5 }, { action: 'read', workspaceId: 'B' }])
})

for (const english of [false, true]) test(`one-shot authoring pauses on uncertain order until explicit cancellation (${english ? 'en' : 'zh'})`, async t => {
  const calls = []
  const f = await authoringPage(t, async request => {
    calls.push(request)
    return request.action === 'read' ? ok({ revision: 15, pending: true, uncertain: true, lastSessionId: 'earlier' })
      : ok({ revision: 16, pending: false, lastSessionId: 'earlier' })
  }, english ? { workflowLocale: inspectionEnglish } : {})
  const status = () => f.section().querySelector('[role=status]').textContent
  assert.match(status(), english ? /order could not be verified.*paused.*cancel/ : /无法核实新建顺序；本次指定暂停。请核对后取消，再重新指定。/)
  assert.doesNotMatch(status(), /等待下一个|Waiting for|后续新会话|will start normally/)
  assert.equal(f.action('arm'), null)
  assert.equal(f.action('cancel').disabled, false)
  assert.deepEqual(calls, [{ action: 'read', workspaceId: 'A' }])
  await click(f.action('cancel'))
  assert.deepEqual(calls[1], { action: 'cancel', workspaceId: 'A', revision: 15 })
  assert.equal(calls.length, 2)
  assert.ok(f.action('arm'))
  assert.doesNotMatch(status(), /暂停|paused/)
})

test('one-shot authoring checks uncertain receipts explicitly and separates an existing authoring session from the workspace', async t => {
  const calls = []
  const replies = [ok({ revision: 3, pending: true, lastSessionId: 'was-visible' }),
    { ok: false, error: { code: 'gateway/internal', message: 'reread the current authoring selection' } }, ok({ pending: false }),
    ok({ revision: 0, pending: false, active: true }),
    ok({ revision: 4, pending: false }), { ok: false, error: { code: 'gateway/internal', message: 'enable Workflows in this workspace before arming' } },
    ok({ revision: 4, pending: false }), ok({ revision: 6, pending: false, lastSessionId: 'used' })]
  const f = await authoringPage(t, async request => {
    calls.push(request)
    return request.action === 'status' ? ok({ active: true }) : replies.shift()
  }, { workflowLocale: inspectionEnglish })
  assert.equal(f.action('cancel').textContent, 'Cancel designation')
  await click(f.action('cancel'))
  assert.match(f.section().textContent, /changed/i)
  assert.doesNotMatch(f.section().textContent, /was-visible/)
  assert.equal(f.action('cancel'), null)
  await click(f.action('read'))
  assert.equal(f.action('arm'), null, 'missing revision is not zero')
  await click(f.action('read'))
  assert.equal(f.action('arm'), null, 'a Session response is not a workspace revision')
  await click(f.action('read'))
  assert.equal(f.action('arm').textContent, 'Use the next new top-level session for authoring (once)')
  await click(f.action('arm'))
  assert.match(f.section().textContent, /workspace plugin switch/i)
  await click(f.action('read'))
  await click(f.action('arm'))
  assert.match(f.section().querySelector('[data-authoring-last]').textContent, /used/)
  assert.equal(f.action('cancel'), null, 'an immediate consumption must not leave a cancel button')
  await select(named(f.panel, 'Target session'), 'used')
  assert.match(named(f.panel, 'Existing session workflows').textContent, /Workflow Skill authoring mode/)
  assert.doesNotMatch(named(f.panel, 'Existing session workflows').textContent, /Following workspace|Pin current release/)
  assert.match(f.panel.querySelector('[data-settings-scope]').textContent, /Matt Pocock/)
  assert.deepEqual(calls.at(-1), { action: 'status', sessionId: 'used' })
  await click(button(f.panel, 'Check edit protection'))
  assert.match(f.panel.textContent, /Edit protection checked. Sources were not refreshed./)
  await click(button(f.panel, 'Global default'))
  assert.equal(f.section(), null)
})

test('one-shot authoring withdraws a target identity during reload and after lost access, then checks the same ID anew', async t => {
  const denied = Promise.withResolvers(), recheck = Promise.withResolvers()
  const checks = []
  const f = await authoringPage(t, async request => {
    checks.push(request)
    if (request.action === 'read') return ok({ revision: 8, pending: true })
    return checks.length === 2 ? ok({ active: true }) : recheck.promise
  })
  const mode = () => named(f.panel, '已有会话的工作流').textContent
  const reload = () => click(button(f.panel, '重新读取'))
  await select(named(f.panel, '目标会话'), 'used')
  assert.match(mode(), /工作流 Skill 创作模式/)
  const read = f.remote.workflows
  f.remote.workflows = () => denied.promise
  await reload()
  assert.doesNotMatch(mode(), /创作模式/)
  await React.act(async () => denied.resolve({ ok: false, error: new Error('access denied') }))
  assert.doesNotMatch(mode(), /创作模式/)
  assert.match(f.section().textContent, /等待下一个新顶级会话/)
  assert.equal(checks.length, 2, 'no status lookup based on a failed read')
  f.remote.workflows = read
  await reload()
  assert.doesNotMatch(mode(), /创作模式/)
  await React.act(async () => recheck.resolve(ok({ active: true })))
  assert.match(mode(), /工作流 Skill 创作模式/)
  await click(button(f.panel, '核对编辑保护'))
  assert.match(f.panel.textContent, /已核对编辑保护，未刷新来源/)
  assert.doesNotMatch(f.panel.textContent, /已刷新。/)
  assert.deepEqual(checks, [{ action: 'read', workspaceId: 'A' }, ...Array(3).fill({ action: 'status', sessionId: 'used' })])
  await select(named(f.panel, '目标会话'), '')
  await click(button(f.panel, '手动刷新'))
  assert.match(f.panel.textContent, /已刷新。/)
})

test('one-shot authoring identifies a local takeover by its saved binding even when the target skips workflows', async t => {
  const f = await authoringPage(t, async request => request.action === 'status' ? ok({ active: true }) : ok({ revision: 1, pending: false }))
  const read = f.remote.workflows
  f.remote.workflows = async request => {
    const { value } = await read(request)
    const local = { id: 'local', name: 'Saved local source', path: 'process/review' }
    return ok({ ...value, binding: { primary: 'local', local, extras: [], winners: {} },
      publications: { local: { mode: 'auto', state: 'editing', takeoverToken: 'confirmation' } } })
  }
  await select(named(f.panel, '目标会话'), 'used')
  const updates = named(f.panel, '来源更新')
  assert.match(updates.textContent, /Saved local source.*process\/review/)
  assert.doesNotMatch(updates.textContent, /手动刷新会立即检查/)
  await click(updates.querySelector('summary'))
  await click(button(updates, '接管编辑'))
  assert.match(updates.textContent, /由会话 used 接管编辑/)
  await click(button(updates, '确认接管'))
  assert.deepEqual(f.workflows.at(-1), { action: 'publication', workspaceId: 'A', sessionId: 'used', revision: 72,
    sourceId: 'local', operation: 'takeover', takeoverToken: 'confirmation' })
  f.remote.workflows = async () => ({ ok: false, error: new Error('access denied') })
  await click(button(f.panel, '重新读取'))
  assert.equal(f.panel.querySelector('[aria-label=来源更新]'), null, 'lost access cannot retain the previous takeover control')
})

test('workflow settings offer Superpowers as an extra or primary without changing Matt defaults', async t => {
  const id = '@dsh/superpowers'
  const fallback = { primary: 'matt', extras: [], winners: {} }
  const library = { fallback, sources: [] }
  const requests = []
  const f = fixture({ workflows: async request => {
    requests.push(copy(request))
    const binding = request.settings?.binding ?? null
    return ok(copy({ revision: 1, library, binding, effective: binding ?? fallback, sources: [], skills: [], conflicts: {}, errors: [], refreshedAt: 1 }))
  } })
  const { container } = await mount(t, client.SettingsPage, f.props)
  await click(container.querySelector('[data-settings-category=workflows]'))
  const panel = named(container, '工作流与 Skills')
  assert.ok(!panel.closest('details, [hidden]'))
  await click(button(panel, '工作流库'))
  assert.match(normalText(panel), /双语资料.*bilingual\/mattpocock\/.*bilingual\/superpowers\/.*中文译稿不进入执行快照/)
  await click(button(panel, '工作区配置'))
  await select(named(panel, '绑定方式'), 'override')
  const primary = named(panel, '主工作流')
  assert.equal(primary.value, 'matt')
  assert.equal(primary.querySelector(`option[value="${id}"]`).textContent, 'Superpowers · 内置')
  const extra = () => named(panel, '工作区绑定').querySelector('input[type=checkbox]')
  assert.equal(extra().checked, false)
  await click(extra())
  await click(button(panel, '预览组合'))
  assert.deepEqual(requests.at(-1).settings, { library, binding: { ...fallback, extras: [id] } })
  await select(primary, id)
  assert.equal(extra().closest('label').textContent, 'Matt Pocock · 内置')
  await click(button(panel, '保存工作区配置'))
  assert.deepEqual(requests.at(-1).settings, { library, binding: { primary: id, extras: [], winners: {} } })
})

test('a pre-existing library ID hides only the conflicting built-in Superpowers', async t => {
  const id = '@dsh/superpowers'
  const fallback = { primary: 'matt', extras: [], winners: {} }
  const library = { fallback, sources: [{ id, name: 'Legacy', path: '/legacy' }] }
  const f = fixture({ workflows: async () => ok(copy({ revision: 1, library, binding: null, effective: fallback, sources: [], skills: [], conflicts: {}, errors: [], refreshedAt: 1 })) })
  const { container } = await mount(t, client.SettingsPage, f.props)
  await click(container.querySelector('[data-settings-category=workflows]'))
  const panel = named(container, '工作流与 Skills')
  assert.ok(!panel.closest('details, [hidden]'))
  await click(button(panel, '查看全局默认'))
  assert.deepEqual([...named(panel, '全局默认').options].map(option => option.textContent), ['关闭', 'Matt Pocock · 内置', 'Legacy · ' + id])
  assert.equal(panel.querySelector('input[type=checkbox]').closest('label').textContent, 'Legacy · ' + id)
  await click(button(panel, '工作流库'))
  assert.match(normalText(panel), /Legacy.*本地 · \/legacy/)
  assert.doesNotMatch(panel.textContent, /Superpowers · 内置|bilingual\/superpowers/)
})

test('workflow settings resolve pack conflicts, clear extras when off, and require removal confirmation', async t => {
  const requests = []
  const fallback = { primary: 'matt', extras: [], winners: {} }
  const library = { fallback, sources: [{ id: 'tools', name: 'Tools', path: '/repo' }] }
  const f = fixture({ workflows: async request => {
    requests.push(copy(request))
    const binding = request.settings?.binding ?? null
    const conflicts = binding?.extras.length ? { design: ['matt', 'tools'], review: ['tools', '@host'] } : {}
    return ok(copy({ revision: 11, library, binding, effective: binding ?? fallback, usage: { tools: ['session:previous'] },
      sources: [], skills: [], conflicts, errors: conflicts.design && !binding.winners.design ? ['Unresolved Skill conflict: design'] : [], refreshedAt: 1 }))
  } })
  const { container } = await mount(t, client.SettingsPage, f.props)
  await click(container.querySelector('[data-settings-category=workflows]'))
  const panel = named(container, '工作流与 Skills')
  assert.ok(!panel.closest('details, [hidden]'))
  await select(named(panel, '绑定方式'), 'override')
  const tools = [...named(panel, '工作区绑定').querySelectorAll('label')].find(label => label.textContent === 'Tools · tools')
  await click(tools.querySelector('input[type=checkbox]'))
  await click(button(panel, '预览组合'))
  assert.equal(button(panel, '保存工作区配置').disabled, true)
  await select(named(panel, 'design'), 'tools')
  assert.deepEqual([...named(panel, 'review').options].map(item => item.value), ['', '@host'])
  await select(named(panel, 'review'), '@host')
  await click(button(panel, '预览组合'))
  assert.deepEqual(requests.at(-1).settings.binding, { primary: 'matt', extras: ['tools'], winners: { design: 'tools', review: '@host' } })
  await click(button(panel, '工作流库'))
  await click(button(panel, '取消'))
  assert.equal(named(panel, 'design').value, 'tools')
  await select(named(panel, '主工作流'), '')
  await click(button(panel, '保存工作区配置'))
  const off = { primary: null, extras: [], winners: {} }
  assert.deepEqual(requests.at(-1).settings, { library, binding: off })
  await click(button(panel, '工作流库'))
  assert.doesNotMatch(panel.textContent, /previous/)
  await click(button(panel, '移除'))
  await click(button(panel, '确认移除'))
  assert.doesNotMatch(panel.textContent, /保存工作流库/)
  assert.equal(requests.at(-1).scope, 'library')
  assert.deepEqual(requests.at(-1).settings, { library: { fallback, sources: [] }, binding: off })
  await click(button(panel, '工作区配置'))
  await click(button(panel, '手动刷新'))
  assert.equal(requests.at(-1).action, 'refresh')
})

test('workflow globals preserve overrides, gate navigation and show only verified impact', async t => {
  const calls = []
  const fallback = { primary: 'matt', extras: [], winners: {} }
  const binding = { primary: 'tools', extras: [], winners: {} }
  const library = { fallback, sources: [{ id: 'tools', name: 'Tools', path: '/repo' }] }
  const f = fixture({
    listWorkspaces: async () => ok([
      { id: 'alpha', title: 'Demo', status: 'ok', sessionIds: ['a', 'b', 'fallback-id'] },
      { id: 'other', title: 'Demo', status: 'ok', sessionIds: [] },
      { id: 'opaque', title: 'Hidden', status: 'unknown', sessionIds: [] },
    ]),
    workflows: async request => {
      calls.push(copy(request))
      const draft = request.settings?.library ?? library
      return ok(copy({ revision: 3, library: draft, binding, effective: request.action === 'preview' ? draft.fallback : binding,
        inheritingWorkspaceIds: ['other', 'opaque'], usage: { tools: ['workspace:alpha', 'session:a', 'session:?', 'workspace:private'] },
        canSwitch: false, session: binding, sources: [], skills: [], conflicts: {}, refreshedAt: 1,
        errors: request.action === 'preview' ? [] : ['missing path'], lastGood: [{ id: 'tools', name: 'Tools', revision: 'retained-42', skills: [] }] }))
    },
  })
  const workflowTitles = () => ({ a: { displayTitle: '设计' }, b: { title: '设计' }, unseen: { title: 'private' } })
  const { container } = await mount(t, client.SettingsPage, { ...f.props, workflowTitles })
  await click(container.querySelector('[data-settings-category=workflows]'))
  const panel = named(container, '工作流与 Skills')
  assert.ok(!panel.closest('details, [hidden]'))
  assert.match(normalText(panel), /missing path.*仍在使用上次有效快照.*retained-42/)
  assert.deepEqual([...named(panel, '目标工作区').options].map(o => o.textContent), ['Demo · alpha', 'Demo · other', 'Hidden（未核验）'])
  const session = named(panel, '目标会话')
  assert.ok(!session.closest('details, [hidden]'))
  assert.deepEqual([...session.options].map(o => o.textContent), ['选择会话', '设计 · a', '设计 · b', 'fallback-id'])
  await select(session, 'a')
  assert.equal(button(panel, '解除固定，跟随工作区').disabled, true)
  await select(named(panel, '主工作流'), 'local')
  const companions = named(panel, '工作区绑定').querySelector('input[type=checkbox]')
  assert.equal(companions.checked, true)
  await click(companions)
  await click(button(panel, '预览组合'))
  assert.equal(calls.at(-1).settings.binding.local.hideCompanions, false)
  await click(companions)
  await click(button(panel, '预览组合'))
  assert.equal(calls.at(-1).settings.binding.local.hideCompanions, true)
  await click(button(panel, '查看全局默认'))
  await click(button(panel, '放弃并继续'))
  assert.match(panel.textContent, /可核验的继承工作区 .*1.*Demo · other/)
  assert.doesNotMatch(panel.textContent, /Hidden|private/)
  await select(named(panel, '全局默认'), '')
  await click(button(panel, '预览全局默认'))
  assert.equal(calls.at(-1).scope, 'global')
  assert.deepEqual(calls.at(-1).settings.binding, binding)
  await click(button(panel, '保存全局默认'))
  assert.equal(calls.at(-1).scope, 'global')
  assert.deepEqual(calls.at(-1).settings, { library: { ...library, fallback: { ...fallback, primary: null } }, binding })
  assert.match(panel.textContent, /工作流设置已保存/)
  await click(button(panel, '工作流库'))
  assert.match(panel.textContent, /工作区直接引用：Demo · alpha.*已有会话引用：Demo · alpha . 设计/)
  assert.doesNotMatch(panel.textContent, /private/)
  await click(button(panel, '移除'))
  assert.equal(button(panel, '确认移除').disabled, true)
})

const inspectionEnglish = { getSnapshot: () => ({ active: 'en' }), subscribe: () => () => {}, resolveText: text => text.en }
for (const english of [false, true]) test('session status language before selection: ' + (english ? 'English' : 'Chinese'), async t => {
  const f = fixture()
  const { container } = await mount(t, client.SettingsPage, { ...f.props, workflowLocale: english ? inspectionEnglish : undefined })
  await click(container.querySelector('[data-settings-category=history]'))
  const panel = named(container, english ? 'Session status' : '会话状态查看')
  assert.ok(!named(panel, english ? 'Session to inspect' : '选择查看会话').closest('details, [hidden]'))
  assert.ok(named(container, english ? 'Save preview' : '保存前预览').closest('[hidden]'))
  const history = named(panel, english ? 'Delivery supervision history' : '交付监督记录')
  assert.match(history.textContent, english ? /Read-only.*main session.*Select a session/ : /只读.*主会话.*先选择一个会话/)
  assert.doesNotMatch(history.textContent, english ? /[一-龥]/ : /owner|episode/)
  assert.deepEqual(f.calls.observe, [])
})

for (const english of [false, true]) test('session status language through failure and reload: ' + (english ? 'English' : 'Chinese'), async t => {
  const pending = Promise.withResolvers(), supervision = Promise.withResolvers()
  const sessionId = 'owner-X'
  const view = { sessionId, instance: { instrumentInstanceId: 'i', ownerSessionId: sessionId, controlWorkspaceId: 'work-one' },
    caller: { kind: 'user', principalId: 'operator', sessionId: null }, policyGrants: { schemaVersion: 1, revision: 0, grants: [] },
    policy: resolvePolicy({ revision: 2, extensionEnabled: true, defaults: {}, workspaceOverrides: {} }, 'work-one', true),
    records: null, windows: null, resources: [], capabilities: [], health: [] }
  let first = true, firstHistory = true
  const f = fixture({ listWorkspaces: async () => ok([{ id: 'work-one', title: 'Synthetic', status: 'ok', sessionIds: [sessionId] }]),
    readSupervision: async () => firstHistory ? supervision.promise : ok(null) })
  const observer = new client.SessionObserver(sessionId, async () => first ? pending.promise : ok(view), 0)
  t.after(() => observer.dispose())
  const { container } = await mount(t, client.SettingsPage, { ...f.props, observe: () => observer, workflowLocale: english ? inspectionEnglish : undefined })
  const panel = named(container, english ? 'Session status' : '会话状态查看')
  await click(container.querySelector('[data-settings-category=history]'))
  assert.ok(!panel.closest('details, [hidden]'))
  await select(named(panel, english ? 'Session to inspect' : '选择查看会话'), sessionId)
  assert.match(panel.textContent, english ? /Loading session/ : /读取中/)
  await React.act(async () => pending.reject(new Error('offline')))
  assert.match(panel.textContent, english ? /Session status unknown.*Loading supervision history/ : /仪器状态未知.*读取监督记录/)
  await React.act(async () => supervision.reject(new Error('offline')))
  assert.match(panel.textContent, english ? /Supervision history unavailable/ : /监督记录不可用/)
  firstHistory = false
  await click(button(panel, english ? 'Reload supervision history' : '重新读取监督记录'))
  assert.match(panel.textContent, english ? /No supervision records/ : /暂无监督记录/)
  first = false
  await click(button(panel, english ? 'Reload selected session' : '重新读取所选会话'))
  assert.match(panel.textContent, english ? /Selected session owner-X.*Refresh selected session.*Task references.*Worktree bindings.*Session history.*Capabilities/ : /所选会话 owner-X.*刷新所选会话.*任务引用.*工作树绑定.*会话历史.*能力、健康观测/)
  if (english) assert.doesNotMatch(normalText(panel), /[一-龥]/)
  const scope = { kind: 'coordinator' }
  const usage = { used: 0, capacity: 3, available: 3, overcommitted: false, overage: 0, gap: 3 }
  view.windows = { instance: view.instance, scope, capability: 'cooperative', tickets: [{ workflowId: 'wf', localTicketId: 'T1', held: true }],
    T: { ...usage, used: 1, available: 2, gap: 2 }, S: { ...usage, countKnown: false, byState: { unknown: 0 } } }
  view.worktreeBindings = [{ bindingId: 'tree', revision: 1, source: 'program', recordedAt: 123, author: view.caller,
    value: { operationId: 'create-tree', parentSessionId: sessionId, plannedChildSessionId: 'child', requestedCwd: '/synthetic', actualChildSessionId: null,
      actualCwd: null, acceptance: 'unknown', outcome: 'pending', diagnostic: null, business: { state: 'active', notes: '' } } }]
  view.records = { instance: view.instance, scope, businessRevision: 1, workflows: [], tickets: [], decisions: [],
    summary: { countingScope: 'instance', totalTickets: 0, statusCounts: [], pendingDecisionCount: 0, pendingUserDecisionCount: 0, awaitingImplementationCount: 0 } }
  view.records.capabilities = { taskReferences: true, taskReferenceProgress: true }
  view.records.summary.totalTaskReferences = 1
  view.records.taskReferences = [{ workflowId: 'wf', localTicketId: 'T1', revision: 1, value: { source: { kind: 'unverified' }, locator: 'sample',
    progress: { status: 'blocked', author: view.caller, recordedAt: 123, blocker: { reason: 'pending', owner: 'ops', resumeWhen: 'ready' } } } }]
  view.nativeStops = [{ itemId: 'child:3', sessionId: 'child', turn: 3, outcome: 'aborted', cancelCause: null, diagnostic: null, evidence: null, observed: 'turn/end', lane: null }]
  view.nativeExecutions = [{ executionId: 'child', sessionId: 'child', parentSessionId: sessionId, instrumentInstanceId: 'i', provider: null, runId: null,
    state: 'ended', outcome: 'aborted', activity: 'idle', headerCwd: '/synthetic', lane: null, observed: 'subagent/end', startedAt: 100, endedAt: 120, recordedAt: 123 }]
  await click(button(panel, english ? 'Refresh selected session' : '刷新所选会话'))
  const references = [...panel.querySelectorAll('summary')].filter(row => row.textContent === (english ? 'Group wf · Local handle T1' : '组 wf · 本地句柄 T1'))
  assert.equal(references.length, 2)
  for (const summary of references) await click(summary)
  assert.match(normalText(panel), english ? /Pending your decision 0.*T occupancy details.*total unknown/ : /待你裁决 0.*T 占位明细.*总数未知/)
  assert.match(normalText(panel), english ? /Blocked.*Resume when: ready.*turn 3.*cancelled.*activity idle/ : /阻塞.*恢复条件：ready.*第3回合.*被取消.*活动 idle/)
  if (english) assert.doesNotMatch(normalText(panel), /[一-龥]/)
  for (const role of ['member', 'unknown']) for (const decisionOnly of [true, false]) {
    view.instance = { ...view.instance, ownerSessionId: 'team-main' }
    view.records = null; view.windows = null; view.worktreeBindings = []; view.nativeStops = []; view.nativeExecutions = []
    view.team = { role }; view.policy = { ...view.policy, decisionOnly }
    await click(button(panel, english ? 'Refresh selected session' : '刷新所选会话'))
    assert.match(normalText(panel), decisionOnly ? (english ? /Decisions are unavailable.*main session/ : /无法查看裁决.*主会话/)
      : role === 'member' ? (english ? /Team member.*main session/ : /团队成员.*主会话/) : (english ? /role unknown.*refresh/i : /角色未知.*刷新/))
    assert.doesNotMatch(normalText(panel), /T occupancy details|T 占位明细|create-tree/)
    if (english) assert.doesNotMatch(normalText(panel), /[一-龥]/)
  }
})

test('English history distinguishes source cleanup from deleting a single copy before acting', async t => {
  const instance = { instrumentInstanceId: 'instance', ownerSessionId: 'owner', controlWorkspaceId: 'work-one' }
  const calls = []
  const f = fixture({ historyAction: async (_, request) => {
    calls.push(request.action)
    return ok({ revision: 1, instance, total: 1, cut: 1, nextCursor: null, notRecorded: false, sourceRevisions: { records: 2 },
      coverage: { purged: false, notRecorded: false, sources: [] },
      rows: [{ historyId: 'row', kind: 'workflow', recordId: 'sample', sourceDomain: 'instruments', version: 1, sequence: 1, purged: false }] })
  } })
  const { container } = await mount(t, client.HistoryPanel, { sessionId: 'owner', instance, remote: f.remote, t: (_, en) => en })
  await click(button(container, 'Query history'))
  assert.match(normalText(container), /Permanently delete this history copy.*Source revision 2.*through version 1.*Delete older source history/)
  assert.deepEqual(calls, ['query'])
  assert.doesNotMatch(normalText(container), /[\p{Script=Han}]/u)
})

test('settings switches the committed supervision body and cancels an obsolete read', async t => {
  const next = Promise.withResolvers()
  const calls = [], commits = []
  const seen = 'Only the first owner observed this'
  const a = { schemaVersion: 1, revision: 1, ownerSessionId: 'owner-A', workspaceId: 'work-one', createdAt: 123,
    lastScheduledAt: 123, lastSuspicionAt: null, consecutiveOnTrack: 0, backoffUntil: null, hourKey: '', hourCalls: 0, dailyKey: '', dailyCalls: 0, dailyTokens: 0,
    episodes: [{ episodeId: 'episode-A', ownerSessionId: 'owner-A', ticketId: null, research: false, at: 123, trigger: 'suspicion', verdict: 'suspicion',
      severity: 'alert', observed: seen, possibleIssue: 'Synthetic issue', confidence: 0.4, delivery: 'none',
      evidence: { events: 0, productWrites: 0, supportWrites: 0, productFiles: [], supportFiles: [], noProductHours: null, rootsConfigured: false } }] }
  const f = fixture({
    listWorkspaces: async () => ok([{ id: 'work-one', title: 'Synthetic workspace', status: 'ok', sessionIds: ['owner-A', 'owner-B'] }]),
    readSupervision(id, signal) { calls.push({ id, signal }); return id === 'owner-A' ? Promise.resolve(ok(a)) : next.promise },
  })
  const full = new client.SessionObserverCache(async () => { throw new Error('Controlled full read unavailable') }, 0)
  t.after(() => full.dispose())
  function SettingsWithCommitProbe(props) {
    const ref = React.useRef(null)
    return React.createElement('div', { ref }, React.createElement(React.Profiler, { id: 'settings', onRender() {
      const selected = ref.current?.querySelector('[aria-label="选择查看会话"]')?.value
      const history = ref.current?.querySelector('[aria-label="交付监督记录"]')?.textContent ?? ''
      if (selected) commits.push({ selected, history })
    } }, React.createElement(client.SettingsPage, props)))
  }
  const { container } = await mount(t, SettingsWithCommitProbe, { ...f.props, observe: id => full.observe(id) })
  await click(container.querySelector('[data-settings-category=history]'))
  const panel = named(container, '会话状态查看')
  assert.ok(!panel.closest('details, [hidden]'))
  const chooser = named(panel, '选择查看会话')
  await select(chooser, 'owner-A')
  assert.match(named(panel, '交付监督记录').textContent, /Only the first owner/)
  await select(chooser, 'owner-B')
  const b = commits.filter(row => row.selected === 'owner-B')
  assert(b.length > 0, 'observe committed DOM before passive effects')
  assert(!b.some(({ history }) => history.includes(seen)), 'owner A must not commit under owner B selection')
  await select(chooser, 'owner-A')
  assert.deepEqual(calls.map(({ id }) => id), ['owner-A', 'owner-B', 'owner-A'])
  assert(calls[1].signal instanceof AbortSignal && calls[1].signal.aborted, 'pending B read is cancelled on switch')
  await React.act(async () => next.resolve(ok(null)))
  assert.match(named(panel, '交付监督记录').textContent, /Only the first owner/, 'late B cannot replace A')
})

async function closeoutFixture(t, apply = async () => ok({}), configure = value => value, workflowLocale) {
  const instance = { instrumentInstanceId: 'closeout-i', ownerSessionId: 'closeout-owner', controlWorkspaceId: 'work-one' }
  const author = { kind: 'agent', principalId: 'agent:original', sessionId: 'original-session' }
  let view = { sessionId: 'closeout-session', instance, caller: { kind: 'user', principalId: 'user:operator', sessionId: null }, policyGrants: { schemaVersion: 1, revision: 0, grants: [] },
    policy: { controlWorkspaceId: 'work-one', extensionEnabled: true, collaborationEnabled: true, features: {}, windows: { ticketWindowSize: null, runningSubagentLimit: null }, display: { header: true, inputSummary: true, rightPanel: true, sessionList: false, timeline: false } },
    records: { instance, scope: { kind: 'coordinator' }, businessRevision: 7, workflows: [], tickets: [], decisions: [{ workflowId: 'wf', decisionId: 'legacy', revision: 3,
      history: [{ revision: 1, recordedAt: 1000, author, references: ['https://example.test/original-answer'], value: {} }, { revision: 3, recordedAt: 3000, author, references: ['https://example.test/task-link'], value: {} }],
      value: { question: '需要保留原答复的旧事项', status: '任务原自定义状态', pending: true, awaitingImplementation: true, addressee: { kind: 'user' }, ticketIds: ['original-ticket'], context: '原背景与任务指针 https://example.test/task/42', result: '原用户明确答复：仅批准甲', recommendation: '旧建议', impact: '旧影响', options: [{ key: 'a', label: '原选项' }] } }],
      summary: { countingScope: 'instance', totalTickets: 0, statusCounts: [], pendingDecisionCount: 1, pendingUserDecisionCount: 1, awaitingImplementationCount: 1 } }, windows: null, resources: [], capabilities: [], health: [] }
  view = configure(view)
  const calls = [], remote = { readSupervision: async () => ok(null), applyInstrument: async (sessionId, command) => { calls.push({ sessionId, command: copy(command) }); return apply(command) } }
  const observer = new client.SessionObserver(view.sessionId, async () => ok(copy(view)), 0); t.after(() => observer.dispose())
  const mounted = await mount(t, client.Details, { sessionId: view.sessionId, observer, remote, workflowLocale, useTabInfo: () => ({ tab: { visible: true } }) })
  const open = workflowLocale ? 'Read / edit: 需要保留原答复的旧事项' : view.policy.decisionOnly ? '答复此项' : '阅读 / 编辑：需要保留原答复的旧事项'
  await click(button(named(mounted.container, '待你裁决'), open))
  return { ...mounted, calls, get view() { return view }, refresh: async next => { view = next; await React.act(async () => observer.refresh()) } }
}
async function typeText(window, node, value) {
  await React.act(async () => { Object.getOwnPropertyDescriptor(node.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype, 'value').set.call(node, value); node.dispatchEvent(new window.Event('input', { bubbles: true })) })
}

test('English decision sidebar keeps the original answer and reports a successful save in English', async t => {
  const locale = { getSnapshot: () => ({ active: 'en' }), subscribe: () => () => {}, resolveText: text => text.en }
  const f = await closeoutFixture(t, undefined, undefined, locale)
  const editor = named(f.container, '裁决阅读与编辑')
  assert.match(normalText(editor), /Question: 需要保留原答复的旧事项.*Background: 原背景.*Recommendation: 旧建议.*No single option.*Impact and trade-offs: 旧影响/)
  await click(button(editor, '原选项'))
  await click(button(editor, 'Save decision'))
  assert.equal(f.calls.length, 1)
  assert.equal(f.calls[0].command.value.result, '原选项')
  assert.match(editor.textContent, /Decision saved/)
})

test('HTTP sidebar submits the selected answer and a separate closeout without secure-context UUIDs', async t => {
  const f = await closeoutFixture(t)
  f.window.happyDOM.setURL('http://decisions.test/')
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'crypto')
  const httpCrypto = { getRandomValues: crypto.getRandomValues.bind(crypto) }
  Object.defineProperty(globalThis, 'crypto', { configurable: true, value: httpCrypto })
  t.after(() => Object.defineProperty(globalThis, 'crypto', previous))
  const editor = named(f.container, '裁决阅读与编辑')
  await click(button(editor, '原选项'))
  await click(button(editor, '按明确选择记录裁决'))
  assert.equal(f.calls.length, 1, editor.textContent)
  const answer = parseInstrumentCommand(f.calls[0].command)
  assert.equal(answer.value.result, '原选项')
  assert.match(editor.textContent, /已记录你的裁决/)
  await select(named(editor, '保存意图'), 'closeout')
  await typeText(f.window, named(editor, '核账说明与任务去向'), '保留原任务')
  await click(button(editor, '登记核账处置'))
  assert.equal(f.calls.length, 2, editor.textContent)
  const closeout = parseInstrumentCommand(f.calls[1].command)
  assert.match(closeout.value.context, /保留原任务/)
  assert.notEqual(closeout.operationId, answer.operationId)
  assert.match(editor.textContent, /已登记核账处置/)
})

test('decision-only sidebar limits the queue and reply, retaining recommendation controls and CAS', async t => {
  const f = await closeoutFixture(t, undefined, view => {
    view.policy.decisionOnly = true
    view.records.decisions.push({ ...view.records.decisions[0], decisionId: 'hidden', value: { question: '非用户裁决', pending: true, addressee: { kind: 'agent' } } })
    return view
  })
  named(f.container, '推荐支持预授权')
  assert.doesNotMatch(f.container.textContent, /工作树|任务引用|旧票|待落实|核账|记录核对|其他裁决记录|交付监督|非用户裁决|双窗口|original-ticket/)
  const editor = named(f.container, '裁决阅读与编辑')
  assert.equal(f.window.document.activeElement === named(editor, '用户答复'), true)
  await typeText(f.window, named(editor, '用户答复'), '采用甲')
  await click(button(editor, '按明确选择记录裁决'))
  assert.equal(f.calls.length, 1)
  const { command } = f.calls[0]; assert.doesNotThrow(() => parseInstrumentCommand(command))
  assert.equal(command.expectedRevision, 7); assert.equal(command.decisionId, 'legacy')
  assert.deepEqual(command.value, { question: '需要保留原答复的旧事项', status: '任务原自定义状态', result: '采用甲', pending: false })
  const resolved = copy(f.view); resolved.records.decisions[0].value.pending = false; await f.refresh(resolved)
  assert.equal(button(editor, '按明确选择记录裁决').disabled, true)
  const full = copy(f.view); delete full.policy.decisionOnly; await f.refresh(full)
  named(f.container, '记录核对')
  assert.equal(f.container.querySelector('[aria-label="用户答复"]'), null, 'no draft survives a mode change')
})

test('closeout can retain one necessary historical source from a lawful long reference inventory', async t => {
  const refs = Array.from({ length: 100 }, (_, index) => 'https://example.test/old-source-' + index + '/' + 'x'.repeat(1000))
  const f = await closeoutFixture(t, async command => { assert.doesNotThrow(() => parseInstrumentCommand(command), 'actual UI command must satisfy the unchanged wire parser'); return ok({}) }, view => {
    view.records.decisions[0].history[1].references = refs
    assert.doesNotThrow(() => parseInstrumentCommand({ operationId: 'lawful-long-sources', expectedRevision: 6, workflowId: 'wf', decisionId: 'legacy', action: 'put-decision', references: refs, value: view.records.decisions[0].value }), 'the original long-reference decision is lawful under the real existing wire parser')
    return view
  })
  const editor = named(f.container, '裁决阅读与编辑')
  await select(named(editor, '保存意图'), 'closeout')
  const sources = named(editor, '必要旧来源转录（authored，可编辑）')
  assert(sources.value.length > 100000, 'prefill is complete, not silently truncated to the context budget')
  assert(sources.value.includes(refs[99])); assert.match(sources.value, /修订 3.*agent:original/)
  await typeText(f.window, named(editor, '核账说明与任务去向'), '本次需要精简旧来源转录')
  assert.equal(button(editor, '登记核账处置').disabled, true, 'the oversized full prefill must be diagnosed before Remote')
  assert.match(named(editor, '核账背景长度').textContent, /65536.*超过/)
  await click(button(editor, '登记核账处置')); assert.deepEqual(f.calls, [])
  await typeText(f.window, sources, '修订 3 · 原作者 agent / agent:original\n' + refs[0])
  await typeText(f.window, named(editor, '核账说明与任务去向'), '只转录本次核账必须保留的一条答复来源，责任已移交原任务，尚未完成。')
  await typeText(f.window, named(editor, '本次来源引用（每行一条）'), 'https://example.test/current-handoff')
  await click(button(editor, '登记核账处置'))
  assert.equal(f.calls.length, 1)
  const { command } = f.calls[0]
  assert.equal(command.expectedRevision, 7)
  assert(command.value.context.startsWith('原背景与任务指针 https://example.test/task/42\n\n'))
  assert(command.value.context.includes(refs[0])); assert(!command.value.context.includes(refs[99]))
  assert.match(command.value.context, /authored.*转录/); assert.match(command.value.context, /修订 3.*agent:original/)
  assert.deepEqual(command.references, ['https://example.test/current-handoff'])
  assert.deepEqual(Object.keys(command.value).sort(), ['context', 'question', 'status'])
  assert.equal(f.view.records.decisions[0].value.result, '原用户明确答复：仅批准甲')
  assert.match(editor.textContent, /已登记核账处置/)
})

test('closeout diagnoses near-limit original context without truncation Remote writes or losing the source draft', async t => {
  const original = '长'.repeat(65520)
  const f = await closeoutFixture(t, async command => { parseInstrumentCommand(command); return ok({}) }, view => { view.records.decisions[0].value.context = original; return view })
  const editor = named(f.container, '裁决阅读与编辑')
  await select(named(editor, '保存意图'), 'closeout')
  await typeText(f.window, named(editor, '必要旧来源转录（authored，可编辑）'), '修订 1 · 原作者 agent / agent:original\nhttps://example.test/necessary-source')
  await typeText(f.window, named(editor, '核账说明与任务去向'), '不能丢失的核账说明与任务去向')
  const sources = named(editor, '必要旧来源转录（authored，可编辑）'), note = named(editor, '核账说明与任务去向')
  const diagnostic = named(editor, '核账背景长度')
  assert.match(diagnostic.textContent, /拼接后背景.*65536/)
  assert.match(diagnostic.textContent, /原背景 65520.*原样保留/)
  assert.match(diagnostic.textContent, /必要旧来源|精简核账说明/)
  assert.match(diagnostic.textContent, /原有授权编辑.*重新读取/)
  assert.equal(button(editor, '登记核账处置').disabled, true)
  await click(button(editor, '登记核账处置'))
  assert.deepEqual(f.calls, [])
  assert.equal(f.view.records.decisions[0].value.context, original)
  assert.equal(note.value, '不能丢失的核账说明与任务去向')
  assert.match(sources.value, /necessary-source/)
  const refreshed = copy(f.view); refreshed.records.businessRevision++
  await f.refresh(refreshed)
  assert.equal(named(editor, '必要旧来源转录（authored，可编辑）'), sources)
  assert.match(sources.value, /necessary-source/)
  await click(button(editor, '重新读取事项（丢弃草稿）'))
  await select(named(editor, '保存意图'), 'closeout')
  assert(!named(editor, '必要旧来源转录（authored，可编辑）').value.includes('necessary-source'))
  assert.equal(named(editor, '核账说明与任务去向').value, '')
})

test('explicit closeout saves authored context and sources without inventing an answer or clearing old flags', async t => {
  const f = await closeoutFixture(t), editor = named(f.container, '裁决阅读与编辑')
  await select(named(editor, '保存意图'), 'closeout')
  assert(!editor.querySelector('[aria-label="用户答复"]'), 'closeout is not a second answer or chat composer')
  await typeText(f.window, named(editor, '核账说明与任务去向'), '落实责任已移交任务 https://example.test/task/42；尚未完成，不是完成声明。')
  await typeText(f.window, named(editor, '本次来源引用（每行一条）'), 'https://example.test/handoff\nhttps://example.test/handoff')
  await click(button(editor, '登记核账处置'))
  assert.equal(f.calls.length, 1)
  const { sessionId, command } = f.calls[0]
  assert.equal(sessionId, 'closeout-session'); assert.equal(command.action, 'put-decision'); assert.equal(command.expectedRevision, 7)
  assert.equal(command.value.question, '需要保留原答复的旧事项'); assert.equal(command.value.status, '任务原自定义状态')
  assert(command.value.context.startsWith('原背景与任务指针 https://example.test/task/42\n\n'))
  assert.match(command.value.context, /authored.*转录/)
  for (const text of ['落实责任已移交任务', '尚未完成', 'https://example.test/original-answer', 'https://example.test/task-link', 'agent:original', '修订 1', '修订 3']) assert(command.value.context.includes(text), text)
  assert.deepEqual(command.references, ['https://example.test/handoff'])
  assert.deepEqual(Object.keys(command.value).sort(), ['context', 'question', 'status'])
  assert(!Object.hasOwn(command, 'author')); assert(!Object.hasOwn(command, 'caller'))
  assert.equal(f.view.records.decisions[0].value.result, '原用户明确答复：仅批准甲')
  assert.equal(f.view.records.decisions[0].value.awaitingImplementation, true)
})

test('closeout changes only explicit flags and retains original CAS and draft through conflict until explicit reload', async t => {
  let actualRevision = 7
  const f = await closeoutFixture(t, async command => command.expectedRevision === actualRevision ? ok({}) : { ok: false, error: new Error('business-revision-conflict') })
  let editor = named(f.container, '裁决阅读与编辑')
  await select(named(editor, '保存意图'), 'closeout')
  await typeText(f.window, named(editor, '核账说明与任务去向'), '明确移交任务，保留原答复，不宣称完成。')
  await typeText(f.window, named(editor, '本次来源引用（每行一条）'), 'https://example.test/closeout-source')
  await select(named(editor, '核账 pending'), 'keep')
  await select(named(editor, '核账原待落实标记'), 'false')
  const note = named(editor, '核账说明与任务去向'); note.focus()
  const next = copy(f.view); next.records.businessRevision = actualRevision = 8
  next.records.decisions[0].value.status = '并发更新状态'; next.records.decisions[0].value.context = '并发更新背景'; next.records.decisions[0].value.result = '并发更新的真实答复'
  await f.refresh(next)
  assert.equal(named(editor, '核账说明与任务去向'), note); assert.equal(f.window.document.activeElement, note)
  await click(button(editor, '登记核账处置'))
  assert.equal(f.calls[0].command.expectedRevision, 7)
  assert.equal(f.calls[0].command.value.awaitingImplementation, false)
  assert(!Object.hasOwn(f.calls[0].command.value, 'pending')); assert(!Object.hasOwn(f.calls[0].command.value, 'result'))
  assert.equal(f.calls[0].command.value.status, '任务原自定义状态')
  assert.match(editor.textContent, /business-revision-conflict/)
  assert.equal(note.value, '明确移交任务，保留原答复，不宣称完成。')
  assert.equal(named(editor, '核账原待落实标记').value, 'false')
  assert.match(editor.textContent, /草稿业务修订 7/)
  await click(button(editor, '重新读取事项（丢弃草稿）'))
  assert.equal(named(editor, '保存意图').value, 'answer')
  await select(named(editor, '保存意图'), 'closeout')
  assert.equal(named(editor, '核账说明与任务去向').value, '')
  assert.equal(named(editor, '本次来源引用（每行一条）').value, '')
  assert.equal(named(editor, '核账原待落实标记').value, 'keep')
  await typeText(f.window, named(editor, '核账说明与任务去向'), '显式重读后基于现状登记，任务仍未完成。')
  await typeText(f.window, named(editor, '核账状态（留空保留原状态）'), '明确移交状态')
  await select(named(editor, '核账 pending'), 'false')
  await click(button(editor, '登记核账处置'))
  assert.equal(f.calls[1].command.expectedRevision, 8)
  assert.equal(f.calls[1].command.value.pending, false)
  assert(!Object.hasOwn(f.calls[1].command.value, 'awaitingImplementation'))
  assert(!Object.hasOwn(f.calls[1].command.value, 'result'))
  assert.equal(f.calls[1].command.value.status, '明确移交状态')
  assert(f.calls[1].command.value.context.startsWith('并发更新背景'))
})

test('ordinary user answer preserves legacy await and cannot accidentally save a closeout draft', async t => {
  const f = await closeoutFixture(t), editor = named(f.container, '裁决阅读与编辑')
  await select(named(editor, '保存意图'), 'closeout')
  await typeText(f.window, named(editor, '核账说明与任务去向'), '未提交的核账草稿，不应进入用户答复')
  await select(named(editor, '核账原待落实标记'), 'false')
  await select(named(editor, '保存意图'), 'answer')
  await typeText(f.window, named(editor, '用户答复'), '用户本次明确答复：仍采用甲')
  await click(button(editor, '按明确选择记录裁决'))
  assert.equal(f.calls.length, 1)
  assert.equal(f.calls[0].command.expectedRevision, 7)
  assert.equal(f.calls[0].command.value.result, '用户本次明确答复：仍采用甲')
  assert.equal(f.calls[0].command.value.awaitingImplementation, true, 'ordinary answer does not default-clear legacy await')
  assert(!Object.hasOwn(f.calls[0].command.value, 'context'))
  assert(!JSON.stringify(f.calls[0].command).includes('未提交的核账草稿'))
})

test('closeout draft and selection are cleared on caller scope grants and record revocation without writes', async t => {
  const f = await closeoutFixture(t), authorized = copy(f.view)
  for (const change of ['caller', 'scope', 'grants', 'revoked']) {
    let editor = named(f.container, '裁决阅读与编辑')
    await select(named(editor, '保存意图'), 'closeout')
    await typeText(f.window, named(editor, '核账说明与任务去向'), '只属于原授权范围的核账草稿')
    await typeText(f.window, named(editor, '必要旧来源转录（authored，可编辑）'), '只属于原授权范围的来源转录草稿')
    const next = copy(authorized)
    if (change === 'caller') next.caller.principalId = 'user:other'
    if (change === 'scope') next.records.scope = { kind: 'assigned', workflowId: 'wf', ticketIds: [] }
    if (change === 'grants') next.policyGrants.revision++
    if (change === 'revoked') { next.records = null; next.health = [{ scope: 'records', status: 'restricted', reason: 'revoked' }] }
    await f.refresh(next)
    assert(!f.container.querySelector('[aria-label="核账说明与任务去向"]'), change)
    assert(!f.container.textContent.includes('只属于原授权范围的核账草稿'))
    assert(!f.container.textContent.includes('只属于原授权范围的来源转录草稿'))
    await f.refresh(copy(authorized))
    assert(!f.container.querySelector('[aria-label="裁决阅读与编辑"]'), 'recovery does not revive the old selection')
    await click(button(named(f.container, '待你裁决'), '阅读 / 编辑：需要保留原答复的旧事项'))
    editor = named(f.container, '裁决阅读与编辑')
    assert.equal(named(editor, '保存意图').value, 'answer')
    await select(named(editor, '保存意图'), 'closeout')
    assert.equal(named(editor, '核账说明与任务去向').value, '')
    assert(!named(editor, '必要旧来源转录（authored，可编辑）').value.includes('只属于原授权范围'))
  }
  assert.deepEqual(f.calls, [])
})

test('recovery observation distinguishes configured preferences from the last session decision', async t => {
  const sessionId = 'read-cleanup'
  const policy = resolvePolicy({ revision: 2, extensionEnabled: false, defaults: { recovery: { preference: 'cache' } }, workspaceOverrides: {} }, 'W', true)
  const view = { sessionId, instance: { instrumentInstanceId: 'i', ownerSessionId: sessionId, controlWorkspaceId: 'W' },
    caller: { kind: 'user', principalId: 'operator', sessionId: null }, policyGrants: { schemaVersion: 1, revision: 0, grants: [] },
    policy, recoveryReason: 'cooldown', records: null, windows: null, resources: [], capabilities: [], health: [] }
  const observer = new client.SessionObserver(sessionId, async () => ok(copy(view)), 0)
  t.after(() => observer.dispose())
  const { container } = await mount(t, client.SettingsInspection, { sessionId, observer, workflowLocale: { resolveText: ({ en }) => en } })
  const status = () => named(container, 'Skill cleanup status').textContent
  assert.match(status(), /Smart cleanup .*Preserve cache .*Last step: retained .*not yet stable/)
  delete view.recoveryReason
  await React.act(async () => observer.refresh())
  assert.match(status(), /No step observation/)
  assert.doesNotMatch(status(), /not yet stable/)
})

test('Settings selected session decisions use structured readonly hierarchy with authorization isolation', async t => {
  const instance = { instrumentInstanceId: 'inspect-i', ownerSessionId: 'inspect-owner', controlWorkspaceId: 'work-one' }
  let view = { sessionId: 'inspect-session', instance, caller: { kind: 'user', principalId: 'user:test', sessionId: null }, policyGrants: { schemaVersion: 1, revision: 0, grants: [] },
    policy: { controlWorkspaceId: 'work-one', extensionEnabled: false, features: {}, windows: { ticketWindowSize: null, runningSubagentLimit: null }, display: { header: false, inputSummary: false, rightPanel: false, sessionList: false, timeline: false } },
    records: { instance, scope: { kind: 'coordinator' }, businessRevision: 7, workflows: [{ workflowId: 'wf', revision: 1, history: [], value: { title: '设置裁决工作流', axes: [] } }], tickets: [],
      decisions: [{ workflowId: 'wf', decisionId: 'd', revision: 1, history: [], value: { question: '设置待答问题'.repeat(40), status: '待确认', pending: true, addressee: { kind: 'user' }, options: [{ key: 'a', label: '设置原选项' }], context: '设置长背景'.repeat(80) } }],
      summary: { countingScope: 'instance', totalTickets: 0, statusCounts: [], pendingDecisionCount: 1, pendingUserDecisionCount: 1, awaitingImplementationCount: 0 } }, windows: null, resources: [], capabilities: [], health: [] }
  const observer = new client.SessionObserver(view.sessionId, async () => ok(copy(view)), 0); t.after(() => observer.dispose())
  const { container, window } = await mount(t, client.SettingsInspection, { sessionId: view.sessionId, observer })
  const section = named(container, '设置页裁决记录'), item = section.querySelector('details[data-decision-item]')
  assert(item); assert.equal(item.open, false)
  assert.match(normalText(section), /设置裁决工作流.*待确认/)
  assert.doesNotMatch(normalText(section), /设置长背景|设置原选项|"decisions"/)
  await React.act(async () => { item.open = true; item.dispatchEvent(new window.Event('toggle')) })
  assert.match(normalText(item), /(?:设置待答问题){40}.*(?:设置长背景){80}.*设置原选项/)
  assert.equal(section.querySelector('input,textarea,button'), null, 'Settings reading never mounts authored editor')
  view = copy(view); view.policyGrants.revision = 1
  await React.act(async () => observer.refresh())
  const fresh = named(container, '设置页裁决记录').querySelector('details[data-decision-item]')
  assert.notEqual(fresh, item, 'authorization revision resets reading without reviving old disclosure')
  assert.equal(fresh.open, false)
})

test('sidebar mixed authorized decisions keep user queue strict and compatibility union deduplicated', async t => {
  const instance = { instrumentInstanceId: 'mixed-i', ownerSessionId: 'mixed-owner', controlWorkspaceId: 'work-one' }
  const make = (id, value) => ({ workflowId: 'wf', decisionId: id, revision: 1, history: [], value: { question: '原问题-' + id, status: '自定义状态', ...value } })
  let view = { sessionId: 'mixed-session', instance, caller: { kind: 'user', principalId: 'user:test', sessionId: null }, policyGrants: { schemaVersion: 1, revision: 0, grants: [] },
    policy: { controlWorkspaceId: 'work-one', extensionEnabled: true, collaborationEnabled: true, features: {}, windows: { ticketWindowSize: null, runningSubagentLimit: null }, display: { header: true, inputSummary: true, rightPanel: true, sessionList: false, timeline: false } },
    records: { instance, scope: { kind: 'coordinator' }, businessRevision: 4, workflows: [], tickets: [], decisions: [make('user', { pending: true, addressee: { kind: 'user' } }), make('both', { pending: true, awaitingImplementation: true, addressee: { kind: 'user' } }), make('agent', { pending: true, addressee: { kind: 'agent' } }), make('none', { pending: true }), make('unspecified', { pending: true, addressee: { kind: 'unspecified' } }), make('await', { awaitingImplementation: true, addressee: { kind: 'agent' } }), make('resolved-user', { addressee: { kind: 'user' }, result: '原答复' }), make('resolved-agent', { addressee: { kind: 'agent' } })],
      summary: { countingScope: 'instance', totalTickets: 0, statusCounts: [], pendingDecisionCount: 5, pendingUserDecisionCount: 2, awaitingImplementationCount: 2 } }, windows: null, resources: [], capabilities: [], health: [] }
  view.records.decisions.push(copy(view.records.decisions[2]))
  const calls = [], remote = { readSupervision: async () => ok(null), applyInstrument: async (...args) => { calls.push(args); return ok({}) } }
  const observer = new client.SessionObserver(view.sessionId, async () => ok(copy(view)), 0); t.after(() => observer.dispose())
  const { container } = await mount(t, client.Details, { sessionId: view.sessionId, observer, remote, useTabInfo: () => ({ tab: { visible: true } }) })
  const keys = section => [...section.querySelectorAll('[data-decision-key]')].map(row => row.getAttribute('data-decision-key'))
  assert.deepEqual(keys(named(container, '待你裁决')), ['mixed-session:wf:user', 'mixed-session:wf:both'])
  const checks = named(container, '记录核对')
  assert.deepEqual(keys(checks), ['mixed-session:wf:both', 'mixed-session:wf:agent', 'mixed-session:wf:none', 'mixed-session:wf:unspecified', 'mixed-session:wf:await'])
  assert.match(checks.textContent, /原待落实标记 2.*不等于未完成任务/)
  const other = named(container, '其他裁决记录'); assert.equal(other.open, false)
  assert.deepEqual(keys(other), ['mixed-session:wf:resolved-user', 'mixed-session:wf:resolved-agent'])
  const first = checks.querySelector('details[data-decision-item]')
  await React.act(async () => { first.open = true; first.dispatchEvent(new first.ownerDocument.defaultView.Event('toggle')) })
  assert.equal(container.querySelector('textarea'), null)
  await click(button(first, '阅读 / 编辑：原问题-both'))
  assert(named(container, '裁决阅读与编辑').querySelector('textarea'))
  assert.deepEqual(calls, [])
  view = copy(view); view.records.scope = { kind: 'assigned', workflowId: 'wf', ticketIds: [] }; view.records.decisions = []; view.records.summary.pendingUserDecisionCount = 9
  await React.act(async () => observer.refresh())
  assert.equal(container.querySelectorAll('[data-decision-key]').length, 0)
  assert.match(named(container, '待你裁决').textContent, /摘要计数 9.*列表 0.*不一致/)
  assert(!container.querySelector('textarea'))
})

test('DOM saves management policy under revision forty-two and preserves the saved state', async t => {
  const f = fixture(), { container } = await mount(t, client.SettingsPage, f.props)
  await click(named(container, '协作管理总闸（全局）'))
  await click(button(container, '保存并启用协作管理'))
  assert.equal(f.calls.policy.length, 1)
  assert.equal(f.calls.policy[0].revision, 42)
  assert.equal(f.calls.policy[0].intent.extensionEnabled, true)
  assert.equal(f.calls.refresh, 1)
  assert.match(named(container, '保存前预览').textContent, /已保存配置（修订/)
  await click(named(container, '协作管理总闸（全局）'))
  await click(button(container, '保存并关闭协作管理'))
  assert.equal(f.calls.policy[1].revision, 43)
  assert.equal(f.calls.policy[1].intent.extensionEnabled, false)
})

test('sidebar collapsed decision reading survives classification and never claims awaiting means adjudicated', async t => {
  const instance = { instrumentInstanceId: 'native-i', ownerSessionId: 'native-owner', controlWorkspaceId: 'work-one' }
  let view = { sessionId: 'native-session', instance, caller: { kind: 'user', principalId: 'user:test', sessionId: null }, policyGrants: { schemaVersion: 1, revision: 0, grants: [] },
    policy: { controlWorkspaceId: 'work-one', extensionEnabled: true, collaborationEnabled: true, features: {}, windows: { ticketWindowSize: null, runningSubagentLimit: null }, display: { header: true, inputSummary: true, rightPanel: true, sessionList: false, timeline: false } },
    records: { instance, scope: { kind: 'coordinator' }, businessRevision: 4, workflows: [], tickets: [], decisions: [{ workflowId: 'wf', decisionId: 'd', revision: 1, history: [], value: { question: '双旗标原生阅读问题', status: '仍需确认', pending: true, awaitingImplementation: true, addressee: { kind: 'user' }, options: [{ key: 'a', label: '选项真实甲' }] } }], summary: { countingScope: 'instance', totalTickets: 0, statusCounts: [], pendingDecisionCount: 1, pendingUserDecisionCount: 1, awaitingImplementationCount: 1 } }, windows: null, resources: [], capabilities: [], health: [] }
  Object.assign(view.records.decisions[0].value, { context: '历史背景\n保留换行', recommendation: '建议保留甲，因为可回退', impact: '需多等一天', result: { answer: '原有答复' } })
  const calls = [], remote = { readSupervision: async () => ok(null), applyInstrument: async (...args) => { calls.push(args); return ok({}) } }
  const observer = new client.SessionObserver(view.sessionId, async () => ok(copy(view)), 0); t.after(() => observer.dispose())
  const { container, window } = await mount(t, client.Details, { sessionId: view.sessionId, observer, remote, useTabInfo: () => ({ tab: { visible: true } }) })
  const pending = named(container, '待你裁决'), item = pending.querySelector('details[data-decision-item]')
  assert(item, 'sidebar uses same native collapsed item hierarchy'); assert.equal(item.open, false)
  assert.doesNotMatch(normalText(pending), /选项真实甲/)
  await React.act(async () => { item.open = true; item.dispatchEvent(new window.Event('toggle')) })
  const order = /双旗标原生阅读问题.*历史背景\n保留换行.*选项真实甲.*建议保留甲，因为可回退.*需多等一天/s
  assert.match(normalText(item), order)
  await click(button(item, '阅读 / 编辑：双旗标原生阅读问题'))
  const editor = named(container, '裁决阅读与编辑')
  assert.match(normalText(editor), order)
  assert.doesNotMatch(normalText(editor), /原有答复/)
  assert.match(editor.textContent, /原有答复/)
  assert.doesNotMatch(editor.textContent, /已裁决待落实|已裁决，仍待落实/)
  await click(button(editor, '选项真实甲'))
  assert.equal(named(editor, '用户答复').value, '选项真实甲', 'only the original label enters the unsaved answer')
  view = copy(view); view.records.decisions[0].value.pending = false; view.records.summary.pendingUserDecisionCount = 0
  await React.act(async () => observer.refresh())
  assert.equal(named(container, '待你裁决').querySelector('details[data-decision-item]'), item)
  assert.equal(item.open, true); assert.match(normalText(item), /已更新/)
  assert.deepEqual(calls, [])
  view = copy(view); view.policyGrants.revision = 2
  await React.act(async () => observer.refresh())
  assert.equal(container.contains(item), false)
  assert.equal(container.querySelector('textarea'), null, 'authorization revision clears editor draft')
})

test('sidebar deliberate reading keeps the same editor, draft CAS and focus when an item changes category', async t => {
  const instance = { instrumentInstanceId: 'reading-instance', ownerSessionId: 'reading-owner', controlWorkspaceId: 'work-one' }
  let view = { sessionId: 'reading-session', instance, caller: { kind: 'user', principalId: 'user:test', sessionId: null },
    policyGrants: { schemaVersion: 1, revision: 0, grants: [] }, policy: { controlWorkspaceId: 'work-one', extensionEnabled: true, collaborationEnabled: true,
      features: {}, windows: { ticketWindowSize: null, runningSubagentLimit: null }, display: { header: true, inputSummary: true, rightPanel: true, sessionList: false, timeline: true } },
    records: { instance, scope: { kind: 'coordinator' }, businessRevision: 7, workflows: [], tickets: [], decisions: [{ workflowId: 'wf', decisionId: 'd', revision: 1, history: [], value: { question: '保持阅读的事项', status: '待确认', pending: true, addressee: { kind: 'user' } } }], summary: { countingScope: 'instance', totalTickets: 0, statusCounts: [], pendingUserDecisionCount: 1, awaitingImplementationCount: 0 } }, windows: null, resources: [], capabilities: [], health: [] }
  const calls = [], remote = { readSupervision: async () => ok(null), applyInstrument: async (...args) => { calls.push(args); return ok({}) } }
  const observer = new client.SessionObserver(view.sessionId, async () => ok(copy(view)), 0); t.after(() => observer.dispose())
  const props = { sessionId: view.sessionId, observer, remote, useTabInfo: () => ({ tab: { visible: true } }) }
  const { container, window, root } = await mount(t, client.Details, props)
  await click(button(container, '阅读 / 编辑：保持阅读的事项'))
  const reading = named(container, '裁决阅读与编辑'), textarea = reading.querySelector('textarea')
  await React.act(async () => { Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(textarea, '还没发送的草稿'); textarea.dispatchEvent(new window.Event('input', { bubbles: true })) })
  textarea.focus()
  view = copy(view); view.records.businessRevision = 8; view.records.decisions[0].value.pending = false; view.records.decisions[0].value.awaitingImplementation = true
  view.records.summary.pendingUserDecisionCount = 0; view.records.summary.awaitingImplementationCount = 1
  await React.act(async () => observer.refresh())
  assert.equal(named(container, '裁决阅读与编辑').querySelector('textarea'), textarea)
  assert.equal(textarea.value, '还没发送的草稿')
  assert.equal(window.document.activeElement, textarea)
  assert.match(reading.textContent, /草稿业务修订 7/)
  assert.match(reading.textContent, /已更新|待落实/)
  assert.doesNotMatch(named(container, '待你裁决').textContent, /保持阅读的事项/)
  await click(button(reading, '按明确选择记录裁决'))
  assert.equal(calls[0][1].expectedRevision, 7, 'background update never upgrades the editor draft CAS')
  await click(button(reading, '关闭阅读'))
  assert.equal(container.querySelector('[aria-label="裁决阅读与编辑"]'), null)
  const authorized = copy(view)
  for (const change of ['instance', 'caller', 'scope', 'grant-revision', 'display', 'revoked', 'unknown', 'session']) {
    await click(button(container, '阅读 / 编辑：保持阅读的事项'))
    assert(named(container, '裁决阅读与编辑').querySelector('textarea'))
    view = copy(authorized)
    if (change === 'instance') view.instance.instrumentInstanceId = 'new-reading-instance'
    if (change === 'caller') view.caller.principalId = 'other-principal'
    if (change === 'scope') view.records.scope = { kind: 'assigned', workflowId: 'other', ticketIds: [] }
    if (change === 'grant-revision') view.policyGrants.revision++
    if (change === 'display') view.policy.display.rightPanel = false
    if (change === 'revoked') { view.records = null; view.health = [{ scope: 'records', status: 'restricted', reason: 'revoked' }] }
    if (change === 'unknown') view = null
    if (change === 'session') await React.act(async () => root.render(React.createElement(client.Details, { ...props, sessionId: 'unrelated' })))
    else await React.act(async () => observer.refresh())
    assert.equal(container.querySelector('[aria-label="裁决阅读与编辑"]'), null, change + ' clears the reader synchronously')
    assert.equal(container.querySelector('textarea'), null, change + ' clears all editor drafts')
    view = copy(authorized)
    await React.act(async () => { await observer.refresh(); root.render(React.createElement(client.Details, props)) })
    assert.equal(container.querySelector('[aria-label="裁决阅读与编辑"]'), null, change + ' recovery never resurrects selection or draft')
  }
})

test('DOM saves supervision route and switch under its own revision, leaving policy untouched', async t => {
  const f = fixture(), { container, window } = await mount(t, client.SettingsPage, f.props)
  await React.act(async () => {})
  await select(named(container, '配置编辑范围'), '')
  await select(named(container, '请求启用交付监督'), 'on')
  await select(named(container, '模型路由'), 'explicit')
  for (const [label, value] of [['显式 provider', 'fixture-provider'], ['显式 model', 'fixture-model']]) {
    const input = named(container, label)
    await React.act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, value)
      input.dispatchEvent(new window.Event('input', { bubbles: true }))
    })
  }
  assert.match(named(container, '交付监督配置').textContent, /配置修订 0/)
  await click(button(container, '保存监督配置'))
  assert.equal(f.calls.supervision.length, 1)
  assert.equal(f.calls.supervision[0].revision, 0)
  assert.deepEqual(f.calls.supervision[0].intent, { defaults: { enabled: true, reviewer: { routeMode: 'explicit', provider: 'fixture-provider', model: 'fixture-model' } }, workspaceOverrides: {} })
  assert.equal(f.calls.policy.length, 0)
})

test('supervision lists all pending scopes before saving another workspace’s edits', async t => {
  const f = fixture({ listWorkspaces: async () => ok(['甲', '乙'].map(title => ({ id: 'work-' + title, title, status: 'ok', sessionIds: [] }))) })
  const { container } = await mount(t, client.SettingsPage, f.props)
  await click(button(named(container, '设置分类'), '责任与交付'))
  await click(button(container, '交付监督'))
  assert.ok(!named(container, '请求启用交付监督').closest('details, [hidden]'))
  const panel = named(container, '交付监督配置')
  const scope = title => select(named(container, '配置编辑范围'), title ? 'work-' + title : '')
  const toggle = value => select(named(panel, '请求启用交付监督'), value)
  await scope('甲'); await toggle('on')
  await scope('乙')
  const pending = () => [...named(panel, '待保存的监督范围').querySelectorAll('li')].map(row => row.textContent)
  assert.deepEqual(pending(), ['甲'])
  await scope(''); await toggle('off')
  await scope('乙'); await toggle('off')
  assert.deepEqual(pending().sort(), ['全局默认', '甲', '乙'].sort())
  assert.match(normalText(panel), /放弃或成功重读会清除所有范围的监督草稿/)
  await click(button(panel, '保存监督配置'))
  assert.deepEqual(f.calls.supervision, [{ revision: 0, intent: { defaults: { enabled: false }, workspaceOverrides: { 'work-甲': { enabled: true }, 'work-乙': { enabled: false } } } }])
  assert.deepEqual(f.calls.policy, [])
  assert.match(normalText(panel), /配置修订 1/)
  await scope('甲'); await toggle('inherit'); await scope('乙')
  assert.deepEqual(pending(), ['甲'])
  await click(button(panel, '放弃未保存更改'))
  assert.equal(button(panel, '保存监督配置').disabled, true)
  await scope('甲')
  assert.equal(named(panel, '请求启用交付监督').value, 'on')
})

test('English supervision exposes the effective route and its separate save', async t => {
  const f = fixture()
  const { container } = await mount(t, client.SupervisionSettingsPanel, { remote: f.remote, workspace: 'work-one', text: (_, en) => en })
  const route = named(container, 'Model route')
  await select(route, 'inherit')
  assert.match(route.closest('label').textContent, /Effective: Inherit primary route/)
  assert.equal(named(container, 'Pending supervision scopes').textContent, 'work-one')
  assert.match(normalText(container), /Revision 0.*saved separately.*every scope/)
  await click(button(container, 'Save supervision settings'))
  assert.equal(f.calls.supervision.length, 1)
  assert.equal(f.calls.policy.length, 0)
})

test('supervision route supports unset, explicit main-route inheritance, and explicit provider override independently', async t => {
  const original = { schemaVersion: 1, revision: 9, defaults: { reviewer: { routeMode: 'explicit', provider: 'global-provider', model: 'global-model' } }, workspaceOverrides: {} }
  const f = fixture({ readSupervisionConfig: async () => ok(copy(original)) })
  const { container } = await mount(t, client.SupervisionSettingsPanel, { remote: f.remote, workspace: 'work-one' })
  const route = named(container, '模型路由')
  assert.equal(route.value, '__unset__')
  assert.match(route.closest('label').textContent, /有效值：显式/)
  await select(route, 'inherit')
  assert.equal(route.value, 'inherit', 'wire inherit is a real override, not delete')
  assert.match(route.closest('label').textContent, /有效值：继承主路由/)
  await click(button(container, '保存监督配置'))
  assert.deepEqual(f.calls.supervision.at(-1).intent.workspaceOverrides, { 'work-one': { reviewer: { routeMode: 'inherit' } } })
  await select(route, 'explicit'); await click(button(container, '保存监督配置'))
  assert.deepEqual(f.calls.supervision.at(-1).intent.workspaceOverrides, { 'work-one': { reviewer: { routeMode: 'explicit' } } })
  await select(route, '__unset__'); await click(button(container, '保存监督配置'))
  assert.deepEqual(f.calls.supervision.at(-1).intent.workspaceOverrides, {})
  assert.equal(f.calls.policy.length, 0)
})

const toolKeys = ['record', 'window', 'assign', 'delegate', 'worktree', 'resource', 'history', 'controls', 'audit', 'team']
const allTools = value => Object.fromEntries(toolKeys.map(key => [key, value]))
test('model tool overrides select record scope independently of display, features and workspace mode', async t => {
  const policy = { revision: 42, extensionEnabled: true, defaults: { workspace: { enabled: true }, tools: { window: false } },
    workspaceOverrides: { 'work-one': { tools: { audit: false }, pendingDecisions: { enabled: false }, display: { header: true } } } }
  const f = fixture({ readPolicy: async () => ok(copy(policy)) })
  const { container } = await mount(t, client.SettingsPage, f.props)
  await click(button(container, '协作与资源'))
  await click(button(container, '模型工具'))
  const panel = named(container, '模型工具'), summary = panel.querySelector('[role=status]')
  assert.ok(!panel.closest('details, [hidden]'))
  await click(named(panel, '任务与委派').querySelector('summary'))
  assert.ok(!named(panel, '模型工具：团队协作').closest('details:not([open]), [hidden]'))
  assert.match(summary.textContent, /已选 8 \/ 10 · 完整记录/)
  assert.equal(panel.querySelectorAll('select').length, toolKeys.length)
  assert.deepEqual([...panel.querySelectorAll('code')].map(row => row.textContent).sort(), toolKeys.map(key => 'workflows_' + key).sort())
  assert.match(named(panel, '模型工具：团队协作').closest('label').textContent, /原生 Team.*角色权限/)
  await select(named(panel, '模型工具：团队协作'), 'off')
  assert.match(summary.textContent, /已选 7 \/ 10/)
  await select(named(panel, '模型工具：团队协作'), 'inherit')
  assert.equal(panel.querySelectorAll('option[value="decisions"]').length, 1)
  const record = named(panel, '模型工具：协作记录'), window = named(panel, '模型工具：任务窗口')
  assert.match(window.closest('label').textContent, /全局默认 · 禁用/)
  await select(record, 'decisions'); await select(window, 'on')
  assert.match(summary.textContent, /已选 9 \/ 10 · 裁决专用/)
  assert.match(record.closest('label').textContent, /workflows_decision.*工作区覆盖 · 裁决专用/)
  assert.match(panel.textContent, /不阻止其他工具读取关联数据/)
  assert.match(panel.textContent, /新增裁决.*待裁决事项/)
  assert.match(named(container, '保存前预览').textContent, /模型工具 · 协作记录：完整记录.*裁决专用/)
  assert.equal(named(container, '协作管理模式').value, 'inherit')
  assert.equal(named(container, '待裁决事项').value, 'off')
  assert.equal(named(container, '会话标题栏').value, 'on')
  assert.equal(f.calls.policy.length, 0)
  await click(button(container, '保存并应用配置'))
  assert.deepEqual(f.calls.policy[0], { revision: 42, intent: { policyVersion: 2, extensionEnabled: true, defaults: policy.defaults, workspaceOverrides: {
    'work-one': { ...policy.workspaceOverrides['work-one'], tools: { record: 'decisions', window: true, audit: false } } } } })
  assert.equal(f.calls.refresh, 1); assert.deepEqual(f.calls.supervision, [])
})

test('bulk tool edits are scoped, preserve sparse inheritance and do not become a mode change', async t => {
  const policy = { revision: 42, extensionEnabled: true, defaults: { workspace: { enabled: true }, tools: { record: 'decisions', resource: false } },
    workspaceOverrides: { 'work-one': { windows: { ticketWindowSize: 3 } }, other: { tools: { assign: false } } } }
  const f = fixture({ readPolicy: async () => ok(copy(policy)) })
  const { container } = await mount(t, client.SettingsPage, f.props)
  await click(button(container, '协作与资源'))
  await click(button(container, '模型工具'))
  const panel = () => named(container, '模型工具'), summary = () => panel().querySelector('[role=status]')
  const bulk = label => click(button(panel(), label)), save = () => click(button(container, '保存并应用配置'))
  assert.ok(!summary().closest('details, [hidden]'))
  assert.match(summary().textContent, /已选 9 \/ 10 · 裁决专用/)
  await bulk('全部清空'); assert.match(summary().textContent, /已选 0 \/ 10 · 无记录工具/)
  assert([...panel().querySelectorAll('select')].every(row => row.value === 'off'))
  await save(); assert.deepEqual(f.calls.policy[0].intent.workspaceOverrides['work-one'].tools, allTools(false))
  await bulk('全部启用（含完整记录）'); assert.match(summary().textContent, /已选 10 \/ 10 · 完整记录/)
  await save(); assert.deepEqual(f.calls.policy[1].intent.workspaceOverrides['work-one'].tools, allTools(true))
  await bulk('恢复继承'); assert.match(summary().textContent, /已选 9 \/ 10 · 裁决专用/)
  await save(); assert.deepEqual(f.calls.policy[2].intent.workspaceOverrides, policy.workspaceOverrides)
  await select(named(container, '配置编辑范围'), '')
  await bulk('恢复默认'); assert.match(summary().textContent, /已选 10 \/ 10 · 完整记录/)
  await select(named(container, '配置编辑范围'), 'work-one')
  assert.match(named(container, '保存前预览').textContent, /另有 1 个范围/)
  await select(named(panel(), '模型工具：协作记录'), 'off')
  await select(named(container, '协作管理模式'), 'on')
  assert.equal(container.querySelector('[aria-label="模型工具"]'), null)
  assert.match(named(container, '保存前预览').textContent, /隐藏的完整协作设置/)
  await save()
  assert.deepEqual(f.calls.policy[3], { revision: 45, intent: { policyVersion: 2, extensionEnabled: true, defaults: { workspace: { enabled: true } },
    workspaceOverrides: { ...policy.workspaceOverrides, 'work-one': { windows: { ticketWindowSize: 3 }, tools: { record: false }, workspace: { decisionOnly: true } } } } })
  await select(named(container, '协作管理模式'), 'inherit')
  assert.equal(named(panel(), '模型工具：协作记录').value, 'off')
  assert.match(summary().textContent, /已选 9 \/ 10 · 无记录工具/)
})

test('workspace decision-only mode saves one inherited override and preserves full-mode choices', async t => {
  const policy = { revision: 42, extensionEnabled: true, defaults: { workspace: { enabled: true }, pendingDecisions: { enabled: false } },
    workspaceOverrides: { 'work-one': { binding: { enabled: true }, windows: { ticketWindowSize: 4 } } } }
  const f = fixture({ readPolicy: async () => ok(copy(policy)) })
  const { container } = await mount(t, client.SettingsPage, f.props)
  const mode = () => named(container, '协作管理模式')
  assert.equal(mode().value, 'inherit')
  await select(named(container, '请求启用交付监督'), 'on')
  await select(mode(), 'on')
  assert.match(named(container, '生效状态').textContent, /已启用待你裁决/)
  assert.match(named(container, '裁决交互偏好').closest('label').textContent, /异步裁决优先.*已配置/)
  assert.match(named(container, '输入区摘要').closest('label').textContent, /显示 · 安全初始值/)
  assert.match(named(container, '保存前预览').textContent, /协作管理模式：完整协作.*仅待你裁决/)
  assert.doesNotMatch(container.textContent, /工作树绑定|任务票进度|参考上限|子代理|交付监督/)
  assert.doesNotMatch(container.textContent, /还有隐藏的完整协作设置/)
  await select(mode(), 'off'); await select(named(container, '工作树绑定'), 'off'); await select(mode(), 'on')
  assert.match(container.textContent, /还有隐藏的完整协作设置/)
  await select(mode(), 'inherit'); await select(named(container, '工作树绑定'), 'on'); await select(mode(), 'on')
  named(container, '会话推荐支持预授权'); named(container, '本浏览器提醒')
  await click(button(container, '保存并应用配置'))
  assert.deepEqual(f.calls.policy, [{ revision: 42, intent: { policyVersion: 2, extensionEnabled: true, defaults: policy.defaults, workspaceOverrides: { 'work-one': { ...policy.workspaceOverrides['work-one'], workspace: { decisionOnly: true } } } } }])
  assert.equal(f.calls.refresh, 1); assert.deepEqual(f.calls.supervision, [])
  await select(mode(), 'inherit')
  assert.equal(named(container, '工作树绑定').value, 'on')
  assert.equal(named(container, '请求启用交付监督').value, 'on', 'independent unsaved supervision draft survives')
  await click(button(container, '保存并应用配置'))
  assert.deepEqual(f.calls.policy[1].intent.workspaceOverrides, policy.workspaceOverrides)
})

test('settings wait for a confirmed scope and never silently save global after a workspace list failure', async t => {
  const first = Promise.withResolvers(); let reads = 0
  const f = fixture({ listWorkspaces: async () => { if (++reads === 1) return first.promise; throw new Error('offline') } })
  const { container } = await mount(t, client.SettingsPage, f.props)
  assert.equal(container.querySelector('[aria-label="模型工具"]'), null)
  assert.equal(container.querySelector('[aria-label="配置编辑范围"]'), null)
  await React.act(async () => first.resolve(ok([{ id: 'work-one', title: '工作区', status: 'ok', sessionIds: [] }])))
  assert.equal(named(container, '配置编辑范围').value, 'work-one')
  await click(button(container, '重新读取协作配置（丢弃草稿）'))
  assert.match(container.textContent, /无法读取工作区列表/)
  assert.equal(container.querySelector('[aria-label="模型工具"]'), null)
  await click(button(container, '只编辑全局默认'))
  assert.equal(named(container, '配置编辑范围').value, '')
  await click(button(container, '全部清空')); await click(button(container, '保存并应用配置'))
  assert.deepEqual(f.calls.policy[0].intent, { policyVersion: 2, extensionEnabled: false, defaults: { tools: allTools(false) }, workspaceOverrides: {} })
})

test('a delayed workspace list must not start supervision for a decision-only workspace', async t => {
  const list = Promise.withResolvers(); let reads = 0
  const f = fixture({ listWorkspaces: () => list.promise, readSupervisionConfig: async () => { reads++; return ok(null) },
    readPolicy: async () => ok({ revision: 4, extensionEnabled: true, defaults: { workspace: { enabled: true } },
      workspaceOverrides: { 'work-one': { workspace: { decisionOnly: true } } } }) })
  const { container } = await mount(t, client.SettingsPage, f.props)
  await React.act(async () => list.resolve(ok([{ id: 'work-one', title: '工作区', status: 'ok', sessionIds: [] }])))
  assert.equal(named(container, '协作管理模式').value, 'on')
  assert.equal(reads, 0)
})

test('decision interaction enum preserves sparse inheritance, scope drafts, sources, and original save revision', async t => {
  const policy = { revision: 42, extensionEnabled: true, defaults: { workspace: { enabled: true }, pendingDecisions: { enabled: true, interactionMode: 'async-decision' } }, workspaceOverrides: {} }
  const f = fixture({ readPolicy: async () => ok(copy(policy)) })
  const { container } = await mount(t, client.SettingsPage, f.props)
  const mode = () => named(container, '裁决交互偏好')
  assert.equal(mode().value, '__unset__')
  assert.match(mode().closest('label').textContent, /草稿有效值：异步裁决优先.*来源：全局默认/)
  await select(mode(), 'native-question')
  assert.match(mode().closest('label').textContent, /来源：工作区覆盖/)
  await select(named(container, '配置编辑范围'), '')
  assert.equal(mode().value, 'async-decision')
  await select(mode(), 'native-question')
  await select(named(container, '配置编辑范围'), 'work-one')
  assert.equal(mode().value, 'native-question', 'scope change retains unsaved workspace draft')
  await click(button(container, '保存并应用配置'))
  assert.equal(f.calls.policy[0].revision, 42)
  assert.deepEqual(f.calls.policy[0].intent.workspaceOverrides, { 'work-one': { pendingDecisions: { interactionMode: 'native-question' } } })
  assert.equal(f.calls.policy[0].intent.defaults.pendingDecisions.interactionMode, 'native-question')
  await select(mode(), '__unset__')
  await click(button(container, '保存并应用配置'))
  assert.equal(f.calls.policy[1].revision, 43)
  assert.deepEqual(f.calls.policy[1].intent.workspaceOverrides, {})
  assert.equal(f.calls.supervision.length, 0)
})

test('Workspace settings show three effective modes and require a later save to re-enable collaboration', async t => {
  const policy = { revision: 42, extensionEnabled: true, defaults: { workspace: { enabled: true } },
    workspaceOverrides: { 'work-one': { skills: { enabled: false }, windows: { ticketWindowSize: 3 }, display: { inputSummary: true } } } }
  const f = fixture({ readPolicy: async () => ok(copy(policy)) })
  const { container } = await mount(t, client.SettingsPage, f.props)
  const collaboration = () => named(container, '本工作区协作管理')
  const state = () => named(container, '生效状态').textContent
  assert.match(state(), /插件已停用/)
  assert.equal(collaboration().disabled, true)
  await select(named(container, '本工作区插件总开关'), 'inherit')
  assert.match(state(), /插件已启用，协作关闭/)
  assert.equal(collaboration().disabled, true, 'Plugin must first be saved as its own transition')
  await click(button(container, '保存并应用配置'))
  assert.equal(f.calls.policy[0].revision, 42)
  assert.deepEqual(f.calls.policy[0].intent.workspaceOverrides['work-one'], { workspace: { enabled: false }, windows: { ticketWindowSize: 3 }, display: { inputSummary: true } })
  assert.match(state(), /插件已启用，协作关闭/)
  assert.equal(collaboration().disabled, false)
  await select(collaboration(), 'on')
  assert.match(state(), /已启用完整协作/)
  await click(button(container, '保存并应用配置'))
  assert.equal(f.calls.policy[1].revision, 43)
  assert.equal(f.calls.policy[1].intent.workspaceOverrides['work-one'].workspace.enabled, true)
})

test('Chinese field controls preserve raw wire names, explicit false and sparse inheritance', async t => {
  const policy = { revision: 42, extensionEnabled: true, defaults: { workspace: { enabled: true }, binding: { enabled: true } }, workspaceOverrides: { 'work-one': { binding: { enabled: false } } } }
  const f = fixture({ readPolicy: async () => ok(copy(policy)) }), { container, window } = await mount(t, client.SettingsPage, f.props)
  const binding = named(container, '工作树绑定')
  assert.equal(binding.value, 'off')
  assert.match(binding.closest('label').textContent, /工作区覆盖/)
  await select(binding, 'inherit')
  assert.match(binding.closest('label').textContent, /全局默认/)
  await select(named(container, '子代理生命周期观测'), 'off')
  await select(named(container, '输入区摘要'), 'on')
  const capacity = [...container.querySelectorAll('input[type="number"]')].find(row => row.getAttribute('aria-label').includes('任务票'))
  assert(capacity, 'task reference input has Chinese accessible label')
  await React.act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(capacity, '3')
    capacity.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
  assert.equal(capacity.value, '3')
  await click(button(container, '保存并应用配置'))
  assert.equal(f.calls.policy[0].revision, 42)
  assert.deepEqual(f.calls.policy[0].intent, { policyVersion: 2, extensionEnabled: true, defaults: { workspace: { enabled: true }, binding: { enabled: true } }, workspaceOverrides: {
    'work-one': { lifecycle: { enabled: false }, windows: { ticketWindowSize: 3 }, display: { inputSummary: true } },
  } })
})

test('input summary DOM centers its bounded box and column text without turning unknown usage into zero', async t => {
  const instance = { instrumentInstanceId: 'dom-instance', ownerSessionId: 'dom-owner', controlWorkspaceId: 'work-one' }
  const view = { sessionId: 'dom-session', instance, caller: { kind: 'user', principalId: 'user:test', sessionId: null },
    policyGrants: { schemaVersion: 1, revision: 0, grants: [] }, policy: { controlWorkspaceId: 'work-one', extensionEnabled: true, collaborationEnabled: true,
      features: {}, windows: { ticketWindowSize: null, runningSubagentLimit: null },
      display: { header: true, inputSummary: true, rightPanel: true, sessionList: false, timeline: true } },
    records: null, windows: null, resources: [], capabilities: [], health: [] }
  const observer = new client.SessionObserver('dom-session', async () => ok(view), 0)
  t.after(() => observer.dispose())
  const { container } = await mount(t, client.ObservedInputSummary, { sessionId: 'dom-session', observer, openDetails: () => { throw new Error('automatic panel opening') } })
  const summary = named(container, '协作进度摘要')
  assert.equal(summary.style.display, 'flex')
  assert.equal(summary.style.flexDirection, 'column')
  assert.equal(summary.style.alignItems, 'center')
  assert.equal(summary.style.textAlign, 'center')
  assert.equal(summary.style.boxSizing, 'border-box')
  assert.equal(summary.style.width, '100%')
  assert.equal(Number.parseFloat(summary.style.minWidth), 0)
  assert.equal(summary.style.overflowWrap, 'anywhere')
  // Only progress scrolls at 96px; reminder text and inline disclosures remain outside it.
  const progress = named(container, '工作流进度')
  const reminders = named(container, '常驻协作提醒')
  assert.notEqual(summary.style.maxHeight, '96px')
  assert.equal(progress.style.maxHeight, '96px')
  assert.equal(progress.style.overflowY, 'auto')
  assert.equal(progress.contains(reminders), false)
  assert.match(reminders.textContent, /T 未知/)
  assert.match(reminders.textContent, /S 未知/)
  assert.match(summary.textContent, /T 未知/)
  assert.match(summary.textContent, /S 未知/)
  assert.doesNotMatch(summary.textContent, /S 0|T 0/)
})

test('management rejected save retains DOM draft without claiming it is applied', async t => {
  const f = fixture({ savePolicy: async (_intent, revision) => { assert.equal(revision, 42); throw new Error('controlled revision conflict') } })
  const { container } = await mount(t, client.SettingsPage, f.props)
  await click(named(container, '协作管理总闸（全局）'))
  await click(button(container, '保存并启用协作管理'))
  assert.equal(named(container, '协作管理总闸（全局）').checked, true)
  const preview = named(container, '保存前预览')
  assert.match(preview.textContent, /保存结果未确认/)
  assert.match(preview.textContent, /有未保存更改/)
  assert.doesNotMatch(preview.textContent, /已保存配置（修订/)
  assert.equal(f.calls.refresh, 0)
  await click(button(preview, '放弃未保存更改'))
  assert.equal(named(container, '协作管理总闸（全局）').checked, false)
  assert.equal(button(container, '保存并应用配置').disabled, true)
})

test('DOM session selection cancels old reads and does not upgrade policy draft revision', async t => {
  const reads = [], observers = new Map()
  let finishA
  const instance = { instrumentInstanceId: 'dom-instance', ownerSessionId: 'dom-owner', controlWorkspaceId: 'work-one' }
  const view = sessionId => ({ sessionId, instance, caller: { kind: 'user', principalId: 'user:test', sessionId: null },
    policyGrants: { schemaVersion: 1, revision: 0, grants: [] }, policy: { controlWorkspaceId: 'work-one', configurationRevision: 99, extensionEnabled: true, collaborationEnabled: true,
      features: {}, windows: { ticketWindowSize: null, runningSubagentLimit: null },
      display: { header: true, inputSummary: false, rightPanel: true, sessionList: false, timeline: true } },
    records: null, windows: null, resources: [], capabilities: [], health: [] })
  const f = fixture({ listWorkspaces: async () => ok([{ id: 'work-one', title: '审计工作区', status: 'ok', sessionIds: ['A', 'B'] }]),
    readSession: (id, signal) => { reads.push({ id, signal }); return id === 'A' ? new Promise(resolve => { finishA = resolve }) : Promise.resolve(ok(view(id))) } })
  f.props.observe = id => {
    if (!observers.has(id)) observers.set(id, new client.SessionObserver(id, f.remote.readSession, 0))
    return observers.get(id)
  }
  const { container } = await mount(t, client.SettingsPage, f.props)
  t.after(() => { for (const observer of observers.values()) observer.dispose() })
  assert.deepEqual(reads, [], 'mount alone does not observe sessions')
  await click(container.querySelector('[data-settings-category=history]'))
  assert.ok(!named(container, '选择查看会话').closest('details, [hidden]'))
  assert.deepEqual(reads, [], 'opening history alone does not observe sessions')
  await select(named(container, '选择查看会话'), 'A')
  assert.equal(reads[0].id, 'A')
  await select(named(container, '选择查看会话'), 'B')
  assert.equal(reads[0].signal.aborted, true)
  await React.act(async () => finishA(ok(view('A'))))
  const inspection = named(container, '会话状态查看')
  assert.match(inspection.textContent, /所选会话 B/)
  assert.doesNotMatch(inspection.textContent, /所选会话 A/)
  assert.deepEqual(reads.map(row => row.id), ['A', 'B'])
  await click(button(container, '概览'))
  await click(named(container, '协作管理总闸（全局）'))
  await click(button(container, '保存并启用协作管理'))
  assert.equal(f.calls.policy[0].revision, 42, 'inspection revision ninety-nine never upgrades opening policy CAS')
  await select(named(container, '配置编辑范围'), '')
  await click(container.querySelector('[data-settings-category=history]'))
  assert.equal(named(container, '选择查看会话').value, '')
})

for (const [countingScope, label, otherLabel] of [
  ['instance', '当前实例统计', '当前分配范围统计'],
  ['assignment', '当前分配范围统计', '当前实例统计'],
]) {
  test('input summary DOM preserves actual ' + countingScope + ' counting scope and business counts', async t => {
    const instance = { instrumentInstanceId: 'dom-instance', ownerSessionId: 'dom-owner', controlWorkspaceId: 'work-one' }
    const view = { sessionId: 'dom-session', instance, caller: { kind: 'user', principalId: 'user:test', sessionId: null },
      policyGrants: { schemaVersion: 1, revision: 0, grants: [] }, policy: { controlWorkspaceId: 'work-one', extensionEnabled: true, collaborationEnabled: true,
        features: {}, windows: { ticketWindowSize: null, runningSubagentLimit: null },
        display: { header: true, inputSummary: true, rightPanel: true, sessionList: false, timeline: true } },
      records: { instance, summary: { countingScope, totalTickets: 7, statusCounts: [{ workflowId: 'workflow-test', axisKey: 'review', label: '任务自定义验收', counting: 'exclusive',
        statuses: [{ statusKey: 'custom-ready', label: '部分接口可评审', count: 3 }] }] } },
      windows: null, resources: [], capabilities: [], health: [] }
    const observer = new client.SessionObserver('dom-session', async () => ok(view), 0)
    t.after(() => observer.dispose())
    const { container } = await mount(t, client.ObservedInputSummary, { sessionId: 'dom-session', observer, openDetails: () => { throw new Error('automatic panel opening') } })
    const summary = named(container, '协作进度摘要')
    assert(summary.textContent.includes(label))
    assert(!summary.textContent.includes(otherLabel), 'scope is translated from actual facts, not hardcoded')
    assert.match(summary.textContent, /独立记录 7/)
    assert.match(summary.textContent, /部分接口可评审 3/)
    assert.match(summary.textContent, /任务自定义验收/)
    assert.match(summary.textContent, /T 未知/)
    assert.match(summary.textContent, /S 未知/)
  })
}

test('input summary orders workflows by latest activity and collapses older work behind explicit details', async t => {
  const instance = { instrumentInstanceId: 'dom-instance', ownerSessionId: 'dom-owner', controlWorkspaceId: 'work-one' }
  const axis = (workflowId, label, statuses) => ({ workflowId, axisKey: 'state', label, counting: 'exclusive', unreported: 0, statuses })
  const workflows = [
    { workflowId: 'old-flow', revision: 1 },
    { workflowId: 'empty-flow', revision: 20 },
    { workflowId: 'mid-flow', revision: 5 },
    { workflowId: 'new-flow', revision: 6 },
  ]
  const tickets = [
    { workflowId: 'old-flow', localTicketId: 'T1', revision: 1 },
    { workflowId: 'old-flow', localTicketId: 'T2', revision: 2 },
    { workflowId: 'old-flow', localTicketId: 'T3', revision: 3 },
    { workflowId: 'old-flow', localTicketId: 'T4', revision: 4 },
    { workflowId: 'mid-flow', localTicketId: 'T5', revision: 30 },
    { workflowId: 'new-flow', localTicketId: 'T6', revision: 40 },
  ]
  const statusCounts = [
    axis('old-flow', '交付', [{ statusKey: 'done', label: '已交付', count: 4 }]),
    axis('empty-flow', '设计阶段', [{ statusKey: 'research', label: '研究中', count: 0 }, { statusKey: 'discussion', label: '待讨论', count: 0 }]),
    axis('mid-flow', '交付', [{ statusKey: 'todo', label: '未开始', count: 7 }, { statusKey: 'doing', label: '实施中', count: 1 }]),
    axis('new-flow', '交付', [{ statusKey: 'todo', label: '未开始', count: 8 }, { statusKey: 'doing', label: '实施中', count: 1 }]),
  ]
  const view = { sessionId: 'dom-session', instance, caller: { kind: 'user', principalId: 'user:test', sessionId: null },
    policyGrants: { schemaVersion: 1, revision: 0, grants: [] },
    policy: { controlWorkspaceId: 'work-one', extensionEnabled: true, workspaceEnabled: true, collaborationEnabled: true,
      features: {}, windows: { ticketWindowSize: null, runningSubagentLimit: null },
      display: { header: true, inputSummary: true, rightPanel: true, sessionList: false, timeline: true } },
    records: { instance, workflows, tickets, summary: { countingScope: 'instance', totalTickets: 6, statusCounts } },
    windows: null, resources: [], capabilities: [], health: [] }
  const observer = new client.SessionObserver('dom-session', async () => ok(view), 0)
  t.after(() => observer.dispose())
  let details = 0
  const { container } = await mount(t, client.ObservedInputSummary, { sessionId: 'dom-session', observer, openDetails: () => { details += 1 } })
  const summary = named(container, '协作进度摘要')
  const text = summary.textContent
  assert(text.indexOf('T 未知') < text.indexOf('new-flow'), 'global T/S stays above the current workflow')
  assert(text.indexOf('new-flow') < text.indexOf('mid-flow'), 'a newer ticket lifts its older workflow above mere definition order')
  assert(!text.includes('old-flow') && !text.includes('empty-flow'), 'only the two most recently active workflows are expanded')
  assert.match(text, /其余 2 个工作流 · 查看详情/)
  assert.equal(details, 0, 'rendering never opens the details panel by itself')
  await click(button(container, '其余 2 个工作流 · 查看详情'))
  assert.equal(details, 1, 'the folded workflows have an explicit details entrance')
})

test('input summary shows a ticketless workflow compactly and never hides rows without a details entrance', async t => {
  const instance = { instrumentInstanceId: 'dom-instance', ownerSessionId: 'dom-owner', controlWorkspaceId: 'work-one' }
  const axis = (workflowId, label, statuses) => ({ workflowId, axisKey: 'state', label, counting: 'exclusive', unreported: 0, statuses })
  const workflows = [
    { workflowId: 'old-flow', revision: 1 },
    { workflowId: 'active-flow', revision: 8 },
    { workflowId: 'design-flow', revision: 7 },
  ]
  const tickets = [
    { workflowId: 'old-flow', localTicketId: 'T1', revision: 2 },
    { workflowId: 'active-flow', localTicketId: 'T2', revision: 10 },
  ]
  const statusCounts = [
    axis('old-flow', '交付', [{ statusKey: 'done', label: '已交付', count: 1 }]),
    axis('active-flow', '交付', [{ statusKey: 'doing', label: '实施中', count: 1 }]),
    axis('design-flow', '设计阶段', [{ statusKey: 'research', label: '研究中', count: 0 }, { statusKey: 'discussion', label: '待讨论', count: 0 }]),
  ]
  const view = { sessionId: 'dom-session', instance, caller: { kind: 'user', principalId: 'user:test', sessionId: null },
    policyGrants: { schemaVersion: 1, revision: 0, grants: [] },
    policy: { controlWorkspaceId: 'work-one', extensionEnabled: true, workspaceEnabled: true, collaborationEnabled: true,
      features: {}, windows: { ticketWindowSize: null, runningSubagentLimit: null },
      display: { header: true, inputSummary: true, rightPanel: false, sessionList: false, timeline: true } },
    records: { instance, workflows, tickets, summary: { countingScope: 'instance', totalTickets: 2, statusCounts } },
    windows: null, resources: [], capabilities: [], health: [] }
  const observer = new client.SessionObserver('dom-session', async () => ok(view), 0)
  t.after(() => observer.dispose())
  const { container } = await mount(t, client.ObservedInputSummary, { sessionId: 'dom-session', observer, openDetails: () => assert.fail('disabled details entrance must not be advertised') })
  const summary = named(container, '协作进度摘要')
  const text = summary.textContent
  assert.match(text, /design-flow \/ 设计阶段 · 暂无节点/)
  assert.doesNotMatch(text, /研究中 0|待讨论 0/)
  assert.match(text, /old-flow/)
  assert.match(text, /active-flow/)
  assert.doesNotMatch(text, /其余 \d+ 个工作流|查看详情/)
})

test('settings expose the active editor directly while retaining keyboard access to advanced tuning', async t => {
  const f = fixture(), { container } = await mount(t, client.SettingsPage, f.props)
  await click(button(container, '责任与交付'))
  await click(button(container, '交付监督'))
  const advanced = named(container, '交付监督配置')
  assert.ok(!advanced.closest('details, [hidden]'))
  const tuning = named(advanced, '定期审计')
  assert.equal(tuning.open, false)
  assert.equal(tuning.querySelector('summary').tabIndex, 0)
  await click(tuning.querySelector('summary'))
  assert.equal(tuning.open, true)
  await click(container.querySelector('[data-settings-category=history]'))
  assert.ok(!named(container, '会话状态查看').closest('details, [hidden]'))
  assert(container.querySelector('[data-native-primitive="Checkbox"]'))
  assert(container.querySelector('[data-native-primitive="Input"]'))
  assert(container.querySelector('[data-native-primitive="Button"]'))
  assert.doesNotMatch(container.textContent, /运行时尚需后续阶段接入|本阶段只保存配置|不启动审计、不注册工具、不产生模型调用/)
  assert.match(container.textContent, /保存不代表.*模型|不保证.*模型/)
  assert.equal(named(container, '协作管理总闸（全局）').closest('label').style.background, '')
})

test('settings DOM separates Chinese configuration groups and collapsed technical diagnostics', async t => {
  const f = fixture(), { container } = await mount(t, client.SettingsPage, f.props)
  const management = named(container, '工作区协作管理')
  const preview = named(container, '保存前预览')
  const inspection = named(container, '会话状态查看')
  assert(management.compareDocumentPosition(preview) & 4)
  assert.equal(inspection.closest('[data-settings-panel]').dataset.settingsPanel, 'history')
  assert.equal(preview.closest('[data-settings-panel]'), null, 'ordinary save remains available across panels')
  for (const label of ['工作树绑定', '子代理生命周期观测', '任务与子代理参考窗口', '任务票进度', '待裁决事项', '会话标题栏', '输入区摘要', '右侧协作面板', '会话列表提醒', '工具记录标注']) {
    assert([...container.querySelectorAll('label')].some(row => row.textContent.includes(label)), 'missing Chinese field: ' + label)
  }
  assert.match(normalText(container), /安全初始值/)
  assert.doesNotMatch(normalText(container), /Profile|epoch|Session|ticketWindowSize|runningSubagentLimit|safe-initial|unsupported|pending-restart/)
  await click(button(container, '高级与诊断'))
  const diagnostics = container.querySelector('[data-settings-panel=advanced]')
  assert.match(normalText(diagnostics), /显示限制.*第二行会话标题.*会话列表常驻徽标.*后台打开协作面板/)
  assert.match(normalText(diagnostics), /修订 42/)
  assert.doesNotMatch(normalText(diagnostics), /ticketWindowSize|runningSubagentLimit/)
  const raw = [...container.querySelectorAll('pre')]
  assert(raw.length > 0, 'technical originals remain accessible')
  for (const node of raw) { const details = node.closest('details'); assert(details, 'technical data must be in details'); assert.equal(details.open, false) }
  assert.deepEqual(f.calls.observe, [])
})

const inboxState = (workspaceId, extra = {}) => ({ workspaceId, revision: 7, enabled: workspaceId === null ? false : null,
  source: 'global', configured: false, effective: false, reason: 'off', ...extra })

test('inbox settings work before any session exists and keep policy blocks distinct from a saved choice', async t => {
  const saves = []
  const f = fixture({ readPolicy: async () => ({ ok: false }),
    readInboxSettings: async ({ workspaceId }) => ok(inboxState(workspaceId)),
    saveInboxSettings: async input => { saves.push(input); return ok(inboxState('work-one', {
      enabled: true, source: 'workspace', configured: true, revision: 8, reason: 'decision-only' })) } })
  const { container } = await mount(t, client.SettingsPage, f.props)
  const card = named(container, '收件箱')
  assert.equal(named(container, 'Skill 加载器').closest('[data-settings-panel]').dataset.settingsPanel, 'skills')
  assert.equal(card.closest('[data-settings-panel]').dataset.settingsPanel, 'inbox')
  await click(button(named(container, '设置分类'), '收件与回流'))
  assert.equal(card.closest('[data-settings-panel]').hidden, false)
  const guidance = [...card.querySelectorAll('p')].find(p => p.textContent.includes('未结回件'))
  assert.ok(guidance && (card.querySelector('[data-inbox-workspace]').compareDocumentPosition(guidance) & 4), 'the inbox target comes before reading guidance')
  const current = named(card, '当前收件箱')
  assert.match(current.textContent, /审计工作区.*已关闭.*继承全局/)
  assert.match(current.textContent, /动态生效，无需重启/)
  assert.doesNotMatch(current.textContent, /新件：/)
  const scope = card.querySelector('[data-inbox-scope=workspace]')
  assert.equal(card.querySelector('[data-inbox-scope=global] select').value, 'off')
  assert.equal(scope.querySelector('select').value, 'inherit')
  assert.match(scope.textContent, /继承全局.*原生/)
  await select(scope.querySelector('select'), 'on')
  assert.match(current.textContent, /已关闭/)
  await click(scope.querySelector('[data-inbox-save]'))
  assert.deepEqual(saves, [{ workspaceId: 'work-one', expectedRevision: 7, enabled: true }])
  assert.match(current.textContent, /已开启.*工作区独立设置.*原生投递.*仅待你裁决/)
  assert.match(scope.textContent, /工作区独立设置.*原生.*仅待你裁决/)
  assert.match(card.textContent, /主协调者.*读取.*处置.*直属.*操作员/)
  assert.deepEqual(f.calls.observe, [])
  assert.deepEqual(f.calls.policy, [])
})

test('inbox settings verify only the selected main session and discard late or misbound routes', async t => {
  const slow = Promise.withResolvers()
  let enabled = true
  const rights = ['inboxBody', 'inboxUpdate']
  const f = fixture({
    listWorkspaces: async () => ok([{ id: 'west', title: 'West', status: 'ok', sessionIds: ['slow', 'main', 'revoked', 'other', 'team', 'cold', 'loading'] },
      { id: 'east', title: 'East', status: 'ok', sessionIds: [] }]),
    readInboxSettings: async ({ workspaceId }) => ok(inboxState(workspaceId, workspaceId && enabled ? { configured: true, effective: true, reason: null } : {})),
    deliverySettings: async ({ sessionId }) => {
      const denied = sessionId === 'revoked'
      const result = ok({ workspaceId: 'west', source: 'session', policyRevision: 1, enabled: true, leadRef: 'lead', level: 'L0', grantRevision: 1, startSeq: 3, eligible: true, takeover: !denied,
        grants: { lead: denied ? ['inboxBody'] : rights, member: [], operator: [] } })
      if (sessionId === 'slow') await slow.promise
      return sessionId === 'cold' ? { ok: false } : result
    },
  })
  const observe = sessionId => {
    f.calls.observe.push(sessionId)
    const snapshot = sessionId === 'loading' ? { status: 'unknown', value: null, error: null }
      : { status: 'ready', value: { sessionId, caller: { kind: 'user', sessionId: null }, team: sessionId === 'team' ? { role: 'lead' } : null,
      instance: { ownerSessionId: sessionId, controlWorkspaceId: sessionId === 'other' ? 'east' : 'west' }, policyGrants: { revision: 0 },
      policy: { workspaceVerified: true, collaborationEnabled: true, tools: { record: true } } } }
    return { sessionId, retain: () => () => {}, subscribe: () => () => {}, getSnapshot: () => snapshot }
  }
  const { container, root } = await mount(t, client.SettingsPage, { ...f.props, observe })
  const panel = named(container, '当前收件箱')
  const picker = named(panel, '查看主会话')
  assert.deepEqual(f.calls.observe, [])
  assert.doesNotMatch(panel.textContent, /新件：/)
  await select(picker, 'loading')
  assert.match(panel.textContent, /新件：核实中/)
  await select(picker, 'main')
  assert.match(panel.textContent, /新件：Workflows 短通知.*投递时核权/)
  await select(picker, 'slow')
  assert.doesNotMatch(panel.textContent, /Workflows 短通知/)
  await select(picker, 'revoked')
  await React.act(async () => slow.resolve())
  assert.match(panel.textContent, /新件：原生投递.*缺少处置回件权限/)
  await select(picker, 'team')
  assert.match(panel.textContent, /原生投递.*Team/)
  for (const id of ['other', 'cold']) {
    await select(picker, id)
    assert.match(panel.textContent, /新件：.*未核实/)
    assert.doesNotMatch(panel.textContent, /Workflows 短通知/)
  }
  const workflowLocale = { getSnapshot: () => ({ active: 'en' }), subscribe: () => () => {}, resolveText: ({ en }) => en }
  const render = locale => React.act(async () => root.render(React.createElement(client.SettingsPage, { ...f.props, observe, workflowLocale: locale })))
  await render(workflowLocale)
  await select(named(panel, 'Inspect main session'), 'main')
  assert.match(named(container, 'Current inbox').textContent, /New arrivals: Workflows short notices/)
  await select(picker, 'revoked')
  assert.match(panel.textContent, /Native delivery.*Lead cannot update the inbox/)
  await render(undefined)
  enabled = false
  await click(container.querySelector('[data-inbox-scope=workspace] [data-inbox-reload]'))
  await select(picker, 'other')
  assert.match(panel.textContent, /新件：.*未核实/)
  await select(picker, 'main')
  assert.match(panel.textContent, /新件：原生投递.*接管已关闭/)
  await select(container.querySelector('[data-inbox-workspace]'), 'east')
  assert.doesNotMatch(named(container, '当前收件箱').textContent, /新件：|West/)
})

test('duplicate workspace titles after whitespace collapse retain their IDs in both scope pickers', async t => {
  const f = fixture({ listWorkspaces: async () => ok(['Team A', 'Team  A', '全局默认', 'Global default', 'Global  defaults'].map((title, i) => ({
    id: 'W' + i, title, status: 'ok', sessionIds: [] }))) })
  const { container } = await mount(t, client.SettingsPage, f.props)
  for (const select of [named(container, '配置编辑范围'), container.querySelector('[data-inbox-workspace]')]) {
    assert.deepEqual([...select.options].slice(0, 5).map(item => item.textContent.trim().replace(/\s+/g, ' ')), ['Team A · W0', 'Team A · W1', '全局默认 · W2', 'Global default · W3', 'Global defaults · W4'])
  }
  await click(button(named(container, '设置分类'), '责任与交付'))
  await click(button(container, '交付监督'))
  assert.ok(!named(container, '请求启用交付监督').closest('details, [hidden]'))
  const scope = named(container, '配置编辑范围')
  await select(scope, 'W2')
  await select(named(container, '请求启用交付监督'), 'on')
  await select(scope, '')
  await select(named(container, '请求启用交付监督'), 'off')
  assert.deepEqual([...named(container, '待保存的监督范围').querySelectorAll('li')].map(row => row.textContent).sort(), ['全局默认', '全局默认 · W2'])
})

test('inbox settings disambiguate duplicate workspace names and identify the save target outside the picker', async t => {
  const saves = []
  const f = fixture({ listWorkspaces: async () => ok(['west', 'east'].map(id => ({ id, title: '同名', status: 'ok', sessionIds: [] }))),
    readInboxSettings: async ({ workspaceId }) => ok(inboxState(workspaceId)),
    saveInboxSettings: async input => { saves.push(input); return ok(inboxState('east', {
      enabled: false, source: 'workspace', revision: 8 })) } })
  const { container } = await mount(t, client.SettingsPage, f.props)
  const card = named(container, '收件箱'), picker = card.querySelector('[data-inbox-workspace]')
  assert.deepEqual([...picker.options].map(option => option.textContent), ['同名 · west', '同名 · east'])
  assert.deepEqual([...named(container, '配置编辑范围').options].slice(0, 2).map(option => option.textContent), ['同名 · west', '同名 · east'])
  await select(picker, 'east')
  const scope = card.querySelector('[data-inbox-scope=workspace]')
  await select(scope.querySelector('select'), 'off')
  assert.match(scope.textContent, /east/)
  assert.doesNotMatch(scope.textContent, /west/)
  await click(scope.querySelector('[data-inbox-save]'))
  assert.deepEqual(saves, [{ workspaceId: 'east', enabled: false, expectedRevision: 7 }])
  assert.match(scope.textContent, /已保存.*east/)
})

test('inbox settings update inherited state and use the shared revision when removing a workspace override', async t => {
  const saves = []
  const enabled = { configured: true, effective: true, reason: null }
  const f = fixture({ readInboxSettings: async ({ workspaceId }) => ok(inboxState(workspaceId,
    saves.length ? { ...enabled, enabled: workspaceId ? null : true, revision: 7 + saves.length } : {})),
    saveInboxSettings: async input => {
      saves.push(input)
      return ok(inboxState(input.workspaceId, { ...(input.enabled === false ? { source: 'workspace' } : enabled),
        enabled: input.enabled, revision: 7 + saves.length }))
    } })
  const { container } = await mount(t, client.SettingsPage, f.props)
  const workspace = container.querySelector('[data-inbox-scope=workspace]')
  const global = container.querySelector('[data-inbox-scope=global]')
  await select(global.querySelector('select'), 'on')
  await click(global.querySelector('[data-inbox-save]'))
  assert.match(workspace.textContent, /已开启.*继承全局.*短通知/)
  await select(workspace.querySelector('select'), 'off')
  await click(workspace.querySelector('[data-inbox-save]'))
  assert.match(workspace.textContent, /工作区独立设置.*原生/)
  await select(workspace.querySelector('select'), 'inherit')
  await click(workspace.querySelector('[data-inbox-save]'))
  assert.match(workspace.textContent, /继承全局.*短通知/)
  assert.deepEqual(saves, [{ workspaceId: null, expectedRevision: 7, enabled: true },
    { workspaceId: 'work-one', expectedRevision: 8, enabled: false }, { workspaceId: 'work-one', expectedRevision: 9, enabled: null }])
})

test('inbox settings drop stale replies on workspace change and disconnect, then re-read after conflict', async t => {
  const a = Promise.withResolvers(), pending = Promise.withResolvers(), saves = []
  let revision = 8, notify, generation = {}
  const f = fixture({ listWorkspaces: async () => ok(['A', 'B'].map(id => ({ id, title: id, status: 'ok', sessionIds: [] }))),
    readInboxSettings: async ({ workspaceId }) => workspaceId === 'A' ? a.promise : ok(inboxState(workspaceId, { revision })),
    saveInboxSettings: async input => { saves.push(input); return saves.length === 1 ? pending.promise : { ok: false } } })
  const { container } = await mount(t, client.SettingsPage, { ...f.props,
    deliveryGeneration: { getSnapshot: () => generation, subscribe: fn => { notify = fn; return () => {} } } })
  const scope = () => container.querySelector('[data-inbox-scope=workspace]')
  await select(container.querySelector('[data-inbox-workspace]'), 'B')
  await select(scope().querySelector('select'), 'on')
  await React.act(async () => a.resolve(ok(inboxState('A'))))
  await click(scope().querySelector('[data-inbox-save]'))
  assert.deepEqual(saves, [{ workspaceId: 'B', expectedRevision: 8, enabled: true }])
  await React.act(async () => { generation = undefined; notify?.() })
  assert.match(container.querySelector('[data-inbox-settings]').textContent, /连接已断开/)
  revision = 10
  await React.act(async () => { generation = {}; notify() })
  await React.act(async () => pending.resolve(ok(inboxState('B', { enabled: true, source: 'workspace', revision: 9, configured: true, effective: true, reason: null }))))
  assert.equal(scope().querySelector('select').value, 'inherit')
  await select(scope().querySelector('select'), 'off')
  await click(scope().querySelector('[data-inbox-save]'))
  assert.deepEqual(saves[1], { workspaceId: 'B', enabled: false, expectedRevision: 10 })
  assert.match(scope().textContent, /保存未确认/)
  assert.ok(scope().querySelector('[data-inbox-save]').disabled)
  await click(scope().querySelector('[data-inbox-reload]'))
  assert.equal(scope().querySelector('select').value, 'inherit')
  assert.equal(saves.length, 2)
})

test('inbox settings keep guidance in English with missing Remote methods and do not offer unsupported writes', async t => {
  const f = fixture({ readPolicy: async () => ({ ok: false }) })
  const { container } = await mount(t, client.SettingsPage, { ...f.props, workflowLocale: { resolveText: ({ en }) => en } })
  const card = named(container, 'Inbox')
  assert.match(card.textContent, /Operator access requires a separate grant/)
  assert.match(card.textContent, /right sidebar.*Open inbox.*Work & exceptions.*proposals/i)
  assert.match(card.textContent, /Responsibility & delivery.*originals.*facts/)
  const scope = card.querySelector('[data-inbox-scope=workspace]')
  assert.match(scope.textContent, /Inbox settings unavailable/)
  f.remote.readInboxSettings = async ({ workspaceId }) => ok(inboxState(workspaceId))
  await click(scope.querySelector('[data-inbox-reload]'))
  assert.match(scope.textContent, /Native delivery/)
  assert.match(scope.textContent, /Read only/)
  assert.ok(scope.querySelector('select').disabled)
  assert.ok(scope.querySelector('[data-inbox-save]').disabled)
})

test('loader preview distinguishes preset evidence, retained revisions and partial rollback impact', async t => {
  const presets = { standard: { current: 'workflows', retained: ['native'] }, ptc: { current: 'native', reason: 'modified' },
    cordis: { current: 'unknown', reason: 'unverified' } }
  const initial = { next: true, startup: true, pending: false, presets }
  const saves = []
  const f = fixture({ readLoader: async () => ok(initial),
    readLoaderImpact: async () => ok({ revision: 42, cleanup: 'none', incomplete: true, uses: [{ workspaceId: 'work-one', skill: 'audit', count: 2 }] }),
    saveLoader: async next => { saves.push(next); return ok({ ...initial, next, pending: true }) } })
  const { container } = await mount(t, client.SettingsPage, f.props)
  const card = named(container, 'Skill 加载器')
  assert.match(card.textContent, /Standard · Workflows.*旧修订.*原生.*PTC · 原生.*其他声明.*Creator · 未能确认/)
  await click(named(card, '由 Workflows 接管 Skill 加载器（重启生效）'))
  assert.match(card.textContent, /活动用途.*审计工作区.*audit.*2.*其他范围未知/)
  assert.equal(button(card, '保存加载器选择').disabled, true)
  await click(named(card, '已了解退回影响'))
  await click(button(card, '保存加载器选择'))
  assert.deepEqual(saves, [false])
  assert.match(card.textContent, /本次启动：Workflows.*下次启动：原生.*待重启/)
  assert.match(card.textContent, /已保存加载器选择/)
  assert.deepEqual(f.calls.policy, [])
})

test('an older cleanup confirmation is never appended to a failed save for another scope', async t => {
  const f = fixture({
    readPolicy: async () => ok({ revision: 3, extensionEnabled: false, defaults: { skills: { persistentUse: false } },
      workspaceOverrides: { 'work-one': { skills: { persistentUse: true } } } }),
    readLoaderImpact: async () => ok({ revision: 3, cleanup: 'confirmed', incomplete: false, uses: [] }),
    savePolicy: async () => ({ ok: false, error: new Error('conflict') }),
  })
  const { container } = await mount(t, client.SettingsPage, f.props)
  assert.match(normalText(container), /已确认禁用范围内的用途清退/)
  await select(named(container, '允许持久化加载'), 'off')
  await click(button(container, '保存并应用配置'))
  const preview = named(container, '保存前预览')
  assert.match(preview.textContent, /保存结果未确认.*草稿已保留/)
  assert.doesNotMatch(preview.textContent, /已确认禁用范围内的用途清退/)
  assert.match(normalText(container), /已保存修订 3：已确认禁用范围内的用途清退/)
})

test('unverified coverage and a conflicting loader save never imply no active uses or success', async t => {
  const initial = { next: true, startup: true, pending: false, presets: { standard: { current: 'native', reason: 'fallback' },
    ptc: { current: 'unknown' }, cordis: { current: 'absent', reason: 'modified' } } }
  const f = fixture({ readLoader: async () => ok(initial), readLoaderImpact: async () => ({ ok: false }),
    saveLoader: async () => ({ ok: false }) })
  const { container } = await mount(t, client.SettingsPage, { ...f.props, workflowLocale: { resolveText: ({ en }) => en } })
  const card = named(container, 'Skill loader')
  assert.match(card.textContent, /Native restored.*PTC · Unverified.*Creator · Not configured/)
  await click(named(card, 'Use the Workflows Skill loader after restart'))
  assert.match(card.textContent, /Partial list; other scopes unknown/)
  await click(named(card, 'I understand the effect of reverting'))
  await click(button(card, 'Save loader choice'))
  assert.match(card.textContent, /Loader choice unconfirmed/)
  assert.doesNotMatch(card.textContent, /Loader choice saved|None found/)
  assert.ok(button(card, 'Save loader choice').disabled)
})

test('persistent loading shows the saved source separately from a blocking master switch', async t => {
  const f = fixture({ readPolicy: async () => ok({ revision: 1, extensionEnabled: false, defaults: { skills: { enabled: false } },
    workspaceOverrides: { 'work-one': { skills: { persistentUse: true } } } }) })
  const { container } = await mount(t, client.SettingsPage, { ...f.props, workflowLocale: { resolveText: ({ en }) => en } })
  assert.equal(named(container, 'Allow persistent loading').value, 'on')
  assert.match(normalText(container), /Saved policy: On · workspace · Plugin disabled/)
  assert.match(normalText(container), /Ordinary reads and personal reminders are unchanged/)
})

test('English recovery preview keeps a conflicting draft separate and asks to reload before saving', async t => {
  const f = fixture({ savePolicy: async () => ({ ok: false, error: new Error('revision-conflict') }) })
  const { container } = await mount(t, client.SettingsPage, { ...f.props, workflowLocale: { resolveText: ({ en }) => en } })
  await select(named(container, 'Cleanup preference'), 'space')
  await select(named(container, 'Cleanup mode'), 'compression')
  const card = named(container, 'Skill context cleanup')
  assert.match(normalText(card), /Saved: Smart cleanup .*after saving: Only on compaction/)
  assert.equal(card.querySelector('[aria-label="Cleanup preference"]'), null)
  await click(named(container, 'Save preview').querySelector('summary'))
  assert.match(normalText(named(container, 'Save preview')), /Cleanup mode: Smart cleanup \(initial\) → Only on compaction \(workspace override\)/)
  await click(button(container, 'Save and apply settings'))
  assert.match(normalText(container), /Save not confirmed.*Reload/)
  assert.equal(named(container, 'Cleanup mode').value, 'compression')
})

test('recovery controls follow effective mode and restore individual defaults without reopening persistence', async t => {
  const core = new WorkspaceControls(new MemoryControlsStorage(), {
    async authorizePolicy(actor) { assert.equal(actor, 'operator') },
    async verifyWorkspace(id) { return id === 'B' || id === 'A' },
  })
  const read = () => core.readPolicy('operator')
  const f = fixture({
    readPolicy: async () => ok(await read()),
    savePolicy: async (draft, revision) => ok(await core.savePolicy('operator', draft, revision)),
    listWorkspaces: async () => ok(['A', 'B', 'missing'].map(id => ({ id, title: id, status: id === 'missing' ? 'missing' : 'ok', sessionIds: [] }))),
  })
  const { container } = await mount(t, client.SettingsPage, f.props)
  const scope = id => select(named(container, '配置编辑范围'), id)
  const mode = () => named(container, '回收模式')
  const pref = () => named(container, '回收偏好')
  const save = () => click(button(container, '保存并应用配置'))
  assert.equal(mode().value, 'inherit')
  assert.equal(pref().value, 'inherit')
  assert.match(normalText(container), /智能回收（安全初始值） · 均衡（安全初始值）/)
  await select(pref(), 'cache')
  await select(mode(), 'compression')
  assert.equal(container.querySelector('[aria-label=回收偏好]'), null)
  await scope('')
  await select(named(container, '允许持久化加载'), 'off')
  await select(pref(), 'space')
  await scope('B')
  assert.match(normalText(container), /优先腾空间（全局默认）/)
  await save()
  assert.deepEqual(await read(), { revision: 1, extensionEnabled: false, defaults: { skills: { persistentUse: false }, recovery: { preference: 'space' } },
    workspaceOverrides: { A: { recovery: { mode: 'compression', preference: 'cache' } } } })
  await scope('missing')
  assert.ok(mode().disabled && pref().disabled)
  await scope('A')
  await select(mode(), 'inherit')
  assert.equal(pref().value, 'cache')
  await select(pref(), 'inherit')
  await save()
  assert.deepEqual((await read()).workspaceOverrides, {})
  assert.equal((await read()).defaults.skills.persistentUse, false)
})

test('persistent loading drafts survive scope changes, preview source-only changes and save with collaboration off', async t => {
  const core = new WorkspaceControls(new MemoryControlsStorage(), {
    async authorizePolicy(actor) { assert.equal(actor, 'operator') },
    async verifyWorkspace(id) { return id === 'B' || id === 'A' },
  })
  const read = () => core.readPolicy('operator')
  const f = fixture({
    readPolicy: async () => ok(await read()),
    savePolicy: async (draft, revision) => ok(await core.savePolicy('operator', draft, revision)),
    listWorkspaces: async () => ok(['A', 'B', 'missing'].map(id => ({ id, title: id, status: id === 'missing' ? 'missing' : 'ok', sessionIds: [] }))),
  })
  const { container } = await mount(t, client.SettingsPage, f.props)
  const scope = id => select(named(container, '配置编辑范围'), id)
  const field = () => named(container, '允许持久化加载')
  const preview = () => named(container, '保存前预览').textContent
  const save = () => click(button(container, '保存并应用配置'))
  await scope('B')
  await select(field(), 'on')
  assert.match(preview(), /允许持久化加载：启用（安全初始值） → 启用（工作区覆盖）/)
  await scope('')
  await select(field(), 'off')
  await scope('A')
  assert.equal(field().value, 'inherit')
  assert.match(preview(), /允许持久化加载：启用（安全初始值） → 禁用（全局默认）/)
  assert.equal((await read()).revision, 0)
  await save()
  assert.deepEqual(await read(), { revision: 1, extensionEnabled: false, defaults: { skills: { persistentUse: false } },
    workspaceOverrides: { B: { skills: { persistentUse: true } } } })
  assert.match(preview(), /已保存配置.*未确认用途清退/)
  await scope('missing')
  assert.equal(field().disabled, true)
  await scope('B')
  assert.equal(field().value, 'on')
  await select(field(), 'inherit')
  await save()
  assert.deepEqual((await read()).workspaceOverrides, {})
  await scope('')
  await select(field(), 'on')
  await core.savePolicy('operator', { policyVersion: 2, extensionEnabled: true, defaults: { skills: { persistentUse: false } }, workspaceOverrides: {} }, 2)
  await save()
  assert.match(preview(), /保存结果未确认/)
  assert.equal(field().value, 'on')
  assert.equal((await read()).defaults.skills.persistentUse, false)
})

test('real DOM exposes the workspace gate and skill switch as explicit per-workspace leaves', async t => {
  const f = fixture()
  const { container } = await mount(t, client.SettingsPage, f.props)
  const gate = named(container, '本工作区协作管理')
  const skills = named(container, '本工作区插件总开关')
  assert.equal(gate.value, 'inherit')
  assert.equal(skills.value, 'inherit')
  assert.match(normalText(container), /本工作区协作管理继承全局启用禁用未生效/)
  assert.match(normalText(container), /本工作区插件总开关继承全局启用禁用启用/)
  await select(named(container, '配置编辑范围'), 'work-one')
  await select(gate, 'on')
  await select(skills, 'off')
  await click(button(container, '保存并应用配置'))
  const saved = f.calls.policy.at(-1)
  assert.deepEqual(saved.intent.workspaceOverrides['work-one'], { workspace: { enabled: false }, skills: { enabled: false } })
  assert.deepEqual(saved.intent.defaults, {})
})

test('input summary is absent when the global gate is closed', async t => {
  const instance = { instrumentInstanceId: 'dom-instance', ownerSessionId: 'dom-owner', controlWorkspaceId: 'work-one' }
  const view = { sessionId: 'dom-session', instance, caller: { kind: 'user', principalId: 'user:test', sessionId: null },
    policyGrants: { schemaVersion: 1, revision: 0, grants: [] },
    policy: { controlWorkspaceId: 'work-one', extensionEnabled: false, workspaceEnabled: true, collaborationEnabled: false,
      features: {}, windows: { ticketWindowSize: null, runningSubagentLimit: null },
      display: { header: true, inputSummary: true, rightPanel: true, sessionList: false, timeline: true } },
    records: { instance, summary: { countingScope: 'instance', totalTickets: 7, statusCounts: [] } },
    windows: null, resources: [], capabilities: [], health: [] }
  const observer = new client.SessionObserver('dom-session', async () => ok(view), 0)
  t.after(() => observer.dispose())
  const { container } = await mount(t, client.ObservedInputSummary, { sessionId: 'dom-session', observer, openDetails: () => { throw new Error('automatic panel opening') } })
  assert.equal(container.textContent, '')
})

test('input summary is absent when the workspace gate is closed', async t => {
  const instance = { instrumentInstanceId: 'dom-instance', ownerSessionId: 'dom-owner', controlWorkspaceId: 'work-one' }
  const view = { sessionId: 'dom-session', instance, caller: { kind: 'user', principalId: 'user:test', sessionId: null },
    policyGrants: { schemaVersion: 1, revision: 0, grants: [] },
    policy: { controlWorkspaceId: 'work-one', extensionEnabled: true, workspaceEnabled: false, collaborationEnabled: false,
      features: {}, windows: { ticketWindowSize: null, runningSubagentLimit: null },
      display: { header: true, inputSummary: true, rightPanel: true, sessionList: false, timeline: true } },
    records: { instance, summary: { countingScope: 'instance', totalTickets: 7, statusCounts: [] } },
    windows: null, resources: [], capabilities: [], health: [] }
  const observer = new client.SessionObserver('dom-session', async () => ok(view), 0)
  t.after(() => observer.dispose())
  const { container } = await mount(t, client.ObservedInputSummary, { sessionId: 'dom-session', observer, openDetails: () => { throw new Error('automatic panel opening') } })
  assert.equal(container.textContent, '')
})

test('input summary displays live counts only when collaboration is eligible', async t => {
  const instance = { instrumentInstanceId: 'dom-instance', ownerSessionId: 'dom-owner', controlWorkspaceId: 'work-one' }
  const view = { sessionId: 'dom-session', instance, caller: { kind: 'user', principalId: 'user:test', sessionId: null },
    policyGrants: { schemaVersion: 1, revision: 0, grants: [] },
    policy: { controlWorkspaceId: 'work-one', extensionEnabled: true, workspaceEnabled: true, collaborationEnabled: true,
      features: {}, windows: { ticketWindowSize: null, runningSubagentLimit: null },
      display: { header: true, inputSummary: true, rightPanel: true, sessionList: false, timeline: true } },
    records: { instance, summary: { countingScope: 'instance', totalTickets: 7, statusCounts: [] } },
    windows: null, resources: [], capabilities: [], health: [] }
  const observer = new client.SessionObserver('dom-session', async () => ok(view), 0)
  t.after(() => observer.dispose())
  const { container } = await mount(t, client.ObservedInputSummary, { sessionId: 'dom-session', observer, openDetails: () => { throw new Error('automatic panel opening') } })
  const summary = named(container, '协作进度摘要')
  assert.match(summary.textContent, /独立记录 7/)
  assert.doesNotMatch(summary.textContent, /协作管理未生效/)
})

test('live collaboration seats disappear on explicit silence while historical tool output remains', async t => {
  const instance = { instrumentInstanceId: 'quiet-instance', ownerSessionId: 'quiet', controlWorkspaceId: 'work-one' }
  const display = { header: true, inputSummary: true, rightPanel: true, sessionList: true, timeline: true }
  let enabled = true
  const policy = () => ({ configurationRevision: enabled ? 1 : 2, controlWorkspaceId: 'work-one', workspaceVerified: true,
    extensionEnabled: true, workspaceEnabled: true, collaborationEnabled: enabled, display })
  const caller = { kind: 'user', principalId: 'user:test', sessionId: null }
  const scheduler = new client.SummaryScheduler(async request => ok({ rows: request.sessions.map(({ sessionId }) => ({ sessionId, status: 'current', version: (enabled ? 'a' : 'b').repeat(64),
    summary: { sessionId, caller, instance, policy: policy(), records: enabled ? { businessRevision: 0, viewerRevision: 0, summary: { countingScope: 'instance', pendingUserDecisionCount: 0 } } : null, health: [] } })) }))
  const observer = new client.SessionObserver('quiet', async () => ok({ sessionId: 'quiet', caller, instance,
    policyGrants: { schemaVersion: 1, revision: 0, grants: [] }, policy: { ...policy(), features: {}, windows: { ticketWindowSize: null, runningSubagentLimit: null } },
    records: null, windows: null, resources: [], capabilities: [], health: [] }), 0)
  t.after(() => { scheduler.dispose(); observer.dispose() })
  const face = { sessionId: 'quiet', summary: scheduler.observe('quiet'), observe: () => observer, openDetails: () => assert.fail('must not auto-open') }
  const block = { kind: 'tool-result', time: 1, seq: 2, call: null, content: [{ type: 'text', text: 'retained historical tool output' }], isError: false }
  function Seats() { return React.createElement(React.Fragment, null,
    React.createElement(client.HeaderEntry, face), React.createElement(client.InputSummary, face),
    React.createElement(client.Details, { ...face, observer, remote: { readSupervision: async () => ok(null) }, useTabInfo: () => ({ tab: { visible: true } }) }),
    React.createElement(client.SourceCard, { ...face, phase: 'result', callId: 'c', toolName: 'workflows_record', block, useDisclosure: () => ({ expanded: true, toggle: () => {} }) })) }
  const { container } = await mount(t, Seats, {})
  const flush = async () => React.act(async () => { await new Promise(resolve => setTimeout(resolve, 20)) })
  await flush()
  named(container, '协作进度摘要'); named(container, '协作详情'); button(container, '打开当前实例')
  enabled = false; await React.act(async () => { scheduler.refresh(); await observer.refresh() }); await flush()
  assert.equal(container.querySelector('[aria-label="协作进度摘要"]'), null)
  assert.equal(container.querySelector('[aria-label="协作详情"]'), null)
  assert.doesNotMatch(container.textContent, /协作 · 状态未知|打开当前实例|协作管理未生效/)
  assert.match(container.textContent, /retained historical tool output/)
})

test('a restored native collaboration tab closes only after explicit silence is confirmed', async t => {
  let enabled = true, available = true, closed = 0
  const instance = { instrumentInstanceId: 'tab-i', ownerSessionId: 'tab', controlWorkspaceId: 'work-one' }
  const controller = new AbortController()
  const scheduler = new client.SummaryScheduler(async ({ sessions }) => ok({ rows: sessions.map(({ sessionId }) => available ? ({
    sessionId, status: 'current', version: (enabled ? 'a' : 'b').repeat(64), summary: { sessionId, instance, caller: { kind: 'user', principalId: 'user:operator', sessionId: null },
      policy: { configurationRevision: enabled ? 1 : 2, controlWorkspaceId: 'work-one', workspaceVerified: true, extensionEnabled: true, workspaceEnabled: true, collaborationEnabled: enabled,
        display: { header: true, inputSummary: true, rightPanel: true, sessionList: true, timeline: true } },
      records: enabled ? { businessRevision: 0, viewerRevision: 0, summary: { countingScope: 'instance', pendingUserDecisionCount: 0 } } : null, health: [] }
  }) : ({ sessionId, status: 'unavailable', reason: 'no-current-policy' })) }))
  t.after(() => scheduler.dispose())
  const props = { sessionId: 'tab', summary: scheduler.observe('tab'), useTabInfo: () => ({ tab: { signal: controller.signal, actions: { close: () => { closed++; controller.abort() } } } }) }
  const { container, root } = await mount(t, client.CollaborationTabTitle, props)
  const flush = () => React.act(async () => { await new Promise(resolve => setTimeout(resolve, 20)) })
  await flush(); assert.equal(container.textContent, '协作')
  await React.act(async () => root.render(React.createElement(client.CollaborationTabTitle, { ...props, workflowLocale: { resolveText: ({ en }) => en } })))
  assert.equal(container.textContent, 'Collaboration')
  available = false; scheduler.refresh(); await flush()
  assert.equal(container.textContent, ''); assert.equal(closed, 0, 'a read outage does not erase layout')
  enabled = false; available = true; scheduler.refresh(); await flush()
  assert.equal(container.textContent, ''); assert.equal(closed, 1)
})

test('hidden header input and source cards use summary policy without retaining a full snapshot', async t => {
  const display = { header: false, inputSummary: false, rightPanel: true, sessionList: false, timeline: false }
  const instance = { instrumentInstanceId: 'gate-instance', ownerSessionId: 'gate', controlWorkspaceId: 'work-one' }
  let fullReads = 0
  const scheduler = new client.SummaryScheduler(async request => ok({ rows: request.sessions.map(({ sessionId }) => ({ sessionId, status: 'current', version: 'a'.repeat(64),
    summary: { sessionId, caller: { kind: 'user', principalId: 'user:test', sessionId: null }, instance,
      policy: { configurationRevision: 1, controlWorkspaceId: 'work-one', workspaceVerified: true, extensionEnabled: true, workspaceEnabled: true, collaborationEnabled: true, display: { ...display } },
      records: { businessRevision: 0, viewerRevision: 0, summary: { countingScope: 'instance', pendingUserDecisionCount: 0 } }, health: [] } })) }))
  const cache = new client.SessionObserverCache(async sessionId => { fullReads++; return ok({ sessionId, instance, caller: { kind: 'user', principalId: 'user:test', sessionId: null }, policyGrants: { schemaVersion: 1, revision: 0, grants: [] },
    policy: { controlWorkspaceId: 'work-one', configurationRevision: 1, collaborationEnabled: true, display: { ...display }, features: {}, windows: { ticketWindowSize: null, runningSubagentLimit: null } }, records: null, windows: null, resources: [], capabilities: [], health: [] }) }, 0)
  t.after(() => { scheduler.dispose(); cache.dispose() })
  const face = { summary: scheduler.observe('gate'), observe: () => cache.observe('gate'), openDetails: () => assert.fail('must never auto-open') }
  const block = { kind: 'tool-result', time: 1, seq: 2, call: null, content: [{ type: 'text', text: 'historical source survives display hiding' }], isError: false }
  function useDisclosureStub() {
    const [expanded, setExpanded] = React.useState(false)
    return { expanded, toggle: () => setExpanded(value => !value) }
  }
  function Gates() { return React.createElement(React.Fragment, null,
    React.createElement(client.HeaderEntry, { sessionId: 'gate', ...face }), React.createElement(client.InputSummary, { sessionId: 'gate', ...face }),
    React.createElement(client.SourceCard, { phase: 'result', callId: 'c', toolName: 'workflows_record', block, useDisclosure: useDisclosureStub, ...face })) }
  const { container } = await mount(t, Gates, {})
  const flush = async () => React.act(async () => { await new Promise(resolve => setTimeout(resolve, 20)) })
  await flush()
  assert.equal(fullReads, 0); assert.equal(cache.size, 0)
  assert.doesNotMatch(container.textContent, /historical source survives/, 'the source card starts collapsed')
  await click(container.querySelector('[data-disclosure-row]'))
  assert.match(container.textContent, /historical source survives/)
  display.header = true; display.inputSummary = true; scheduler.refresh(); await flush()
  assert.equal(fullReads, 1, 'visible header and input share one full observer')
  assert.equal(cache.size, 1)
  display.header = false; display.inputSummary = false; scheduler.refresh(); await flush()
  assert.equal(cache.observe('gate').getSnapshot().status, 'unknown', 'hiding both surfaces releases the last full holder')
  assert.equal(fullReads, 1); assert.match(container.textContent, /historical source survives/)
})

test('expanded source card uses readable code blocks, preserves raw details, and gates its action', async t => {
  const summary = { sessionId: 'source', caller: { kind: 'user', principalId: 'user:test', sessionId: null },
    instance: { instrumentInstanceId: 'source-instance', ownerSessionId: 'source', controlWorkspaceId: 'work-one' },
    policy: { configurationRevision: 1, controlWorkspaceId: 'work-one', workspaceVerified: true, extensionEnabled: true, workspaceEnabled: true, collaborationEnabled: true,
      display: { header: false, inputSummary: false, rightPanel: true, sessionList: false, timeline: true } },
    records: { businessRevision: 0, viewerRevision: 0, summary: { countingScope: 'instance', pendingUserDecisionCount: 0 } }, health: [] }
  const observation = { status: 'ready', value: summary, error: null }
  const summaryObserver = { getSnapshot: () => observation, subscribe: () => () => {}, retain: () => () => {}, refresh: () => {} }
  let opened = 0
  const block = { kind: 'tool-result', time: 1, seq: 2, call: { argsRaw: JSON.stringify({ request: { action: 'read', workflowId: 'W' } }) },
    content: [{ type: 'text', text: JSON.stringify({ ok: true, rows: [1, 2] }) }], isError: false }
  function Card() { return React.createElement(client.SourceCard, { phase: 'result', callId: 'c', toolName: 'workflows_record', block,
    summary: summaryObserver, observe: () => {}, openDetails: () => { opened++ }, useDisclosure: () => ({ expanded: true, toggle: () => {} }) }) }
  const { container, root } = await mount(t, Card, {})
  assert.equal(container.querySelectorAll('pre[data-code-block="json"]').length, 2)
  assert.match(container.textContent, /"ok": true/)
  assert.match(container.textContent, /历史快照/)
  const raw = container.querySelector('details[data-json-block]')
  assert(raw, 'raw source disclosure must exist'); assert.equal(raw.open, false)
  await click(raw.querySelector('summary')); assert.equal(raw.open, true)
  assert.match(container.textContent, /original historical source|workflows_record/)
  await click(button(container, '打开当前实例')); assert.equal(opened, 1)
  summary.policy.display.timeline = false
  await React.act(async () => root.render(React.createElement(Card)))
  assert.doesNotMatch(container.textContent, /历史快照/)
  assert.equal([...container.querySelectorAll('button')].some(row => row.textContent === '打开当前实例'), false)
  summary.policy.display.timeline = true; summary.policy.display.rightPanel = false
  await React.act(async () => root.render(React.createElement(Card)))
  assert.match(container.textContent, /历史快照/)
  assert.equal([...container.querySelectorAll('button')].some(row => row.textContent === '打开当前实例'), false)
})

test('expanded source card distinguishes unknown input, empty output, plain text, and JSON', async t => {
  const summary = { sessionId: 'source', caller: { kind: 'user', principalId: 'user:test', sessionId: null },
    instance: { instrumentInstanceId: 'source-instance', ownerSessionId: 'source', controlWorkspaceId: 'work-one' },
    policy: { configurationRevision: 1, controlWorkspaceId: 'work-one', workspaceVerified: true, extensionEnabled: true, workspaceEnabled: true, collaborationEnabled: true,
      display: { header: false, inputSummary: false, rightPanel: true, sessionList: false, timeline: false } },
    records: { businessRevision: 0, viewerRevision: 0, summary: { countingScope: 'instance', pendingUserDecisionCount: 0 } }, health: [] }
  const observation = { status: 'ready', value: summary, error: null }
  const summaryObserver = { getSnapshot: () => observation, subscribe: () => () => {}, retain: () => () => {}, refresh: () => {} }
  const empty = { kind: 'tool-result', time: 1, seq: 2, call: null, content: [], isError: false }
  function Card({ value }) { return React.createElement(client.SourceCard, { phase: 'result', callId: 'c', toolName: 'workflows_record', block: value,
    summary: summaryObserver, observe: () => {}, openDetails: () => assert.fail('timeline is closed'), useDisclosure: () => ({ expanded: true, toggle: () => {} }) }) }
  const { container, root } = await mount(t, Card, { value: empty })
  assert.match(container.textContent, /输入未知（调用头不在当前窗口）/)
  assert.match(container.textContent, /无输出/)
  await React.act(async () => root.render(React.createElement(Card, { value: { ...empty, content: [{ type: 'text', text: 'line one\nline two' }] } })))
  assert.match(container.textContent, /line one/)
  assert.match(container.textContent, /line two/)
  assert.equal(container.querySelectorAll('pre[data-code-block="json"]').length, 0)
  await React.act(async () => root.render(React.createElement(Card, { value: { ...empty, content: [{ type: 'text', text: '{"ok":true}' }] } })))
  assert.equal(container.querySelectorAll('pre[data-code-block="json"]').length, 1)
  assert.match(container.textContent, /"ok": true/)
})

test('badge policy gate stays idle at the same committed revision and resumes on root policy revision', async t => {
  let revision = 1, reads = 0, fullReads = 0, enabled = false, unknown = false
  const visibility = new client.PolicyObserver(async () => ok({ revision, extensionEnabled: true, defaults: { workspace: { enabled: true }, display: { sessionList: true } }, workspaceOverrides: {} }))
  const scheduler = new client.SummaryScheduler(async request => { reads++; return ok({ rows: request.sessions.map(({ sessionId }) => ({ sessionId, status: 'current', version: 'b'.repeat(64),
    summary: { sessionId, caller: { kind: 'user', principalId: 'user:test', sessionId: null }, instance: { instrumentInstanceId: 'i', ownerSessionId: sessionId, controlWorkspaceId: 'W' },
      policy: { configurationRevision: revision, controlWorkspaceId: 'W', workspaceVerified: true, extensionEnabled: true, workspaceEnabled: true, collaborationEnabled: true, decisionOnly: true,
        display: { header: false, inputSummary: false, rightPanel: false, sessionList: enabled, timeline: false } },
      records: unknown ? null : { businessRevision: 1, viewerRevision: 0, summary: { countingScope: 'instance', pendingUserDecisionCount: 1 } },
      health: unknown ? [{ scope: 'records', status: 'unknown', reason: 'read failed' }] : [] } })) }) })
  t.after(() => { scheduler.dispose(); visibility.dispose() })
  await visibility.refresh()
  const props = { sessionId: 'badge', visibility, observeSummary: id => scheduler.observe(id), observe: () => { fullReads++; throw new Error('badge must not use full read') } }
  const { container } = await mount(t, client.WorkspaceBadge, props)
  const flush = async () => React.act(async () => { await new Promise(resolve => setTimeout(resolve, 20)) })
  await flush(); assert.equal(reads, 1); assert.equal(container.textContent, '')
  await React.act(async () => visibility.refresh()); await flush()
  assert.equal(reads, 1, 'false per-session display does not resume merely because root policy rerendered')
  revision = 2; enabled = true
  await React.act(async () => visibility.refresh()); await flush()
  assert.equal(reads, 2); assert.equal(container.textContent, '1')
  named(container, '待你裁决 1')
  unknown = true; scheduler.refresh(); await flush()
  assert.equal(container.textContent, '?', 'missing records are unknown, never a fabricated zero')
  assert.equal(fullReads, 0)
})

test('settings categories expose one panel at a time without abandoning the ordinary draft', async t => {
  const f = fixture(), { container } = await mount(t, client.SettingsPage, f.props)
  const nav = named(container, '设置分类')
  const names = ['概览', '工作流管理', 'Skill 加载', '协作与资源', '责任与交付', '收件与回流', '裁决与授权', '界面与通知', '数据与历史', '高级与诊断']
  await select(named(container, '本工作区协作管理'), 'on')
  for (const name of names) {
    await click(button(nav, name))
    assert.equal(nav.querySelector('[aria-current=page]').textContent, name)
    assert.deepEqual([...container.querySelectorAll('[data-settings-panel]:not([hidden])')].map(panel => panel.querySelector('h3').textContent), [name])
  }
  await click(button(nav, '概览'))
  assert.equal(named(container, '本工作区协作管理').value, 'on')
  assert.deepEqual(f.calls.policy, [])
})

test('ordinary presets preview, confirm and save scoped edits without authorizing other transactions', async t => {
  const f = fixture(), { container } = await mount(t, client.SettingsPage, f.props)
  const pick = label => click(button(container, label))
  const mode = () => named(container, '协作管理模式').value
  await select(named(container, '允许持久化加载'), 'off')
  for (const label of ['仅工作流', '轻量协作', '完整协作（推荐）', '仅待裁决']) {
    await pick(label)
    assert.match(named(container, '预设差异').textContent, /协作/)
    assert.equal(mode(), 'inherit')
  }
  await pick('自定义')
  assert.equal(container.querySelector('[data-settings-apply]'), null)
  await pick('仅待裁决'); await pick('确认加入草稿')
  await select(named(container, '配置编辑范围'), '')
  assert.equal(mode(), 'inherit')
  await select(named(container, '配置编辑范围'), 'work-one')
  assert.equal(mode(), 'on')
  assert.deepEqual(f.calls.policy, [])
  await pick('保存并应用配置')
  assert.deepEqual(f.calls.policy, [{ revision: 42, intent: { policyVersion: 2, extensionEnabled: false, defaults: {},
    workspaceOverrides: { 'work-one': { skills: { persistentUse: false }, workspace: { enabled: true, decisionOnly: true } } } } }])
  assert.deepEqual(f.calls.supervision, [])
})

test('scope reset removes only the selected ordinary overrides and counts outstanding edits across scopes', async t => {
  const f = fixture({ readPolicy: async () => ok({ revision: 42, extensionEnabled: true, defaults: {},
    workspaceOverrides: { 'work-one': { skills: { persistentUse: false }, display: { header: false } }, other: { workspace: { enabled: false } } } }) })
  const { container } = await mount(t, client.SettingsPage, f.props)
  await select(named(container, '配置编辑范围'), '')
  await select(named(container, '允许持久化加载'), 'off')
  await select(named(container, '配置编辑范围'), 'work-one')
  await click(button(container, '恢复本工作区全部普通策略继承'))
  assert.equal(named(container, '允许持久化加载').value, 'inherit')
  assert.match(named(container, '保存前预览').textContent, /共 3 项/)
  assert.equal(f.calls.policy.length, 0)
  await click(button(container, '保存并应用配置'))
  assert.deepEqual(f.calls.policy[0].intent.workspaceOverrides, { other: { workspace: { enabled: false } } })
  assert.deepEqual(f.calls.policy[0].intent.defaults, { skills: { persistentUse: false } })
})

test('English ordinary policy shows saved status and readable preset tools, changes and actions', async t => {
  const f = fixture({ listWorkspaces: async () => ok([{ id: 'alpha', title: 'Alpha', status: 'ok', sessionIds: [] }]) })
  const { container } = await mount(t, client.SettingsPage, { ...f.props, workflowLocale: { resolveText: ({ en }) => en } })
  await click(button(container, 'Full collaboration (recommended)'))
  const overview = container.querySelector('[data-settings-panel=overview]')
  assert.match(overview.textContent, /Model tools .*History/)
  assert.doesNotMatch(overview.textContent, /[\p{Script=Han}]/u)
  await click(button(container, 'Apply to draft'))
  await click(button(container, 'Collaboration & resources'))
  const panel = container.querySelector('[data-settings-panel=collaboration]')
  assert.equal(named(panel, 'Collaboration mode').value, 'off')
  assert.doesNotMatch(panel.textContent, /[\p{Script=Han}]/u)
  assert.match(named(container, 'Effective status').textContent, /Saved.*After saving/)
  await click(button(named(container, 'Save preview'), 'Discard unsaved changes'))
  assert.equal(button(container, 'Save and apply settings').disabled, true)
})

test('a failed ordinary reload cannot reopen a discarded draft for a different first workspace', async t => {
  const f = fixture(), { container } = await mount(t, client.SettingsPage, f.props)
  await select(named(container, '本工作区协作管理'), 'on')
  f.remote.readPolicy = async () => ({ ok: false, error: new Error('offline') })
  f.remote.listWorkspaces = async () => ok([{ id: 'second', title: 'Second', status: 'ok', sessionIds: [] }])
  await click(button(container, '重新读取协作配置（丢弃草稿）'))
  assert.match(container.textContent, /协作配置不可用/)
  assert.equal(container.querySelectorAll('[aria-label=保存前预览]').length, 0)
  assert.deepEqual(f.calls.policy, [])
})

test('settings visual hierarchy distinguishes scope, draft, grouped controls and primary policy save', async t => {
  const f = fixture(), { container } = await mount(t, client.SettingsPage, f.props)
  assert.equal(container.querySelector('h2')?.textContent, 'Workflows 设置')
  const scope = named(container, '范围与总闸')
  assert(scope.contains(named(container, '配置编辑范围')))
  assert.equal(named(container, '协作管理总闸（全局）').closest('[data-settings-panel]').dataset.settingsPanel, 'overview')
  assert.match(normalText(container), /切换范围保留草稿，保存会提交全部策略更改/)
  for (const [category, section, label] of [
    ['协作与资源', '功能与上限', '功能与上限'], ['协作与资源', '模型工具', '模型工具'],
    ['界面与通知', '界面显示', '界面显示'], ['界面与通知', '本浏览器提醒', '本浏览器提醒'],
    ['裁决与授权', '推荐支持预授权', '会话推荐支持预授权'], ['责任与交付', '交付监督', '交付监督配置'],
  ]) {
    await click(button(container, category))
    const control = button(container, section)
    assert.equal(control.tabIndex, 0)
    await click(control)
    assert.equal(control.getAttribute('aria-pressed'), 'true')
    const panel = named(container, label)
    assert.ok(container.ownerDocument.getElementById(control.getAttribute('aria-controls')).contains(panel))
    assert.ok(!panel.closest('details, [hidden]'), label)
  }
  await click(button(container, '概览'))
  assert.doesNotMatch(normalText(container.querySelector('[data-settings-panel=overview]')), /workflows_|工作树绑定|参考上限|本浏览器提醒|原始接口诊断/)
  assert.match(normalText(named(container, '模型工具')), /已选 10 \/ 10 · 完整记录 · 协作未生效/)
  assert.ok(!named(container, '保存前预览').closest('details, [hidden]'), 'primary save is directly reachable')
  for (const title of ['协作功能', '参考上限', '界面显示位置']) {
    const legend = [...container.querySelectorAll('legend')].find(node => node.textContent === title)
    assert(legend, title)
    assert.equal(legend.parentElement.tagName, 'FIELDSET')
    assert(legend.style.fontWeight >= '600')
  }
  const preview = named(container, '保存前预览')
  assert.match(preview.textContent, /与已保存配置一致/)
  await click(named(container, '协作管理总闸（全局）'))
  assert.match(preview.textContent, /有未保存更改/)
  const save = button(container, '保存并启用协作管理')
  assert.equal(save.dataset.nativeVariant, 'primary')
  assert.equal(button(preview, '放弃未保存更改').dataset.nativeVariant, 'ghost')
  assert.match(named(container, '工作区协作管理').textContent, /草稿有效值/)
  assert.equal(f.calls.policy.length, 0, 'visual changes never auto-save')
  await click(save)
  assert.match(preview.textContent, /与已保存配置一致/)
  assert.equal(f.calls.policy[0].revision, 42)
})


test('browser reminders group native controls by channel and retain a separate primary save area', async t => {
  const f = fixture(), { container } = await mount(t, client.SettingsPage, f.props)
  await click(button(container, '界面与通知'))
  await click(button(container, '本浏览器提醒'))
  const reminders = named(container, '本浏览器提醒')
  assert.ok(!reminders.closest('details, [hidden]'))
  assert.ok(named(container, '保存前预览').closest('[hidden]'))
  for (const [legendText, checkbox] of [['声音提醒', '声音通知'], ['页面内提醒', '页面内通知'], ['桌面提醒', '桌面通知']]) {
    const legend = [...reminders.querySelectorAll('legend')].find(node => node.textContent === legendText)
    assert(legend, legendText)
    assert(legend.closest('fieldset').contains(named(reminders, checkbox)))
  }
  assert.equal(button(reminders, '保存本浏览器提醒').dataset.nativeVariant, 'primary')
  assert.equal(button(reminders, '恢复当前提醒设置').dataset.nativeVariant, 'outline')
  assert(button(reminders, '保存本浏览器提醒').closest('footer'))
  assert.equal(reminders.querySelectorAll('[role="status"]').length, 3)
  assert(reminders.querySelector('[aria-label="声音状态"]'), 'sound delivery status remains visible outside collapsed diagnostics')
  assert.match(reminders.textContent, /开启开关不代表已获权限或通知已送达/)
  assert.equal(f.calls.policy.length, 0)
  assert.equal(f.calls.supervision.length, 0)
})
