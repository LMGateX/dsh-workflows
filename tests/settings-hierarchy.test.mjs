import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { Window } from 'happy-dom'
import * as React from 'react'
import { MemoryControlsStorage, WorkspaceControls } from '../lib/controls/index.js'
import { buildClient } from '../scripts/build-client.mjs'
import { clientPrimitives, PRIMITIVES_ID } from './fixtures/client-primitives.mjs'
import { clientRegistration } from './fixtures/client-sdk.mjs'

const code = process.env.DSH_CONTROLS_CLIENT_BUNDLE ? await readFile(process.env.DSH_CONTROLS_CLIENT_BUNDLE, 'utf8') : (await buildClient()).code
const ui = clientPrimitives(React)
const { SettingsPage } = clientRegistration(code, 'workflows-client.js').factory(name => {
  if (name === 'react') return React
  if (name === PRIMITIVES_ID) return ui
  assert.fail('Unexpected client module: ' + name)
})
const ok = value => ({ ok: true, value })
const workspaces = ['Alpha', 'Beta'].map(id => ({ id, title: id, status: 'ok', sessionIds: [] }))
const authority = { async authorizePolicy() {}, async verifyWorkspace(id) { return workspaces.some(row => row.id === id) } }
const click = node => React.act(async () => node.click())
const choose = (el, value) => React.act(async () => {
  el.value = value
  el.dispatchEvent(new el.ownerDocument.defaultView.Event('change', { bubbles: true }))
})

// Exercise the shipped SettingsPage and the policy core. Only the host transport and UI primitives stand in.
async function settings(t, extra = {}) {
  const window = new Window({ url: 'http://localhost/' })
  const previous = new Map()
  for (const key of ['window', 'document', 'HTMLElement', 'Node', 'IS_REACT_ACT_ENVIRONMENT']) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key))
    Object.defineProperty(globalThis, key, { configurable: true, value: key === 'IS_REACT_ACT_ENVIRONMENT' ? true : window[key] })
  }
  const { createRoot } = await import('react-dom/client')
  const page = window.document.createElement('div')
  window.document.body.append(page)
  const root = createRoot(page)
  t.after(async () => {
    try { await React.act(async () => root.unmount()); await window.happyDOM.close() } finally {
      for (const [key, old] of previous) { if (old) Object.defineProperty(globalThis, key, old); else delete globalThis[key] }
    }
  })
  const storage = new MemoryControlsStorage()
  const open = () => new WorkspaceControls(storage, authority)
  const read = () => open().readPolicy('operator')
  const render = async (lang = 'zh') => {
    const core = open()
    const remote = { listWorkspaces: async () => ok(workspaces), readPolicy: async () => ok(await core.readPolicy('operator')),
      savePolicy: async (intent, revision) => ok(await core.savePolicy('operator', intent, revision)),
      readSupervisionConfig: async () => ok({ schemaVersion: 1, revision: 0, defaults: {}, workspaceOverrides: {} }), ...extra }
    const workflowLocale = { resolveText: value => value[lang], getSnapshot: () => ({ active: lang }), subscribe: () => () => {} }
    await React.act(async () => root.render(React.createElement(SettingsPage, { key: lang, view: 'page', remote, workflowLocale,
      refreshAll() {}, observe() { assert.fail('No session selected') } })))
  }
  const named = label => {
    const node = page.querySelector(`[aria-label="${label}"]`)
    assert.ok(node, `Missing control: ${label}`)
    return node
  }
  const button = label => {
    const node = [...page.querySelectorAll('button')].find(item => item.textContent === label)
    assert.ok(node, `Missing action: ${label}`)
    return node
  }
  const category = id => click(page.querySelector(`[data-settings-category="${id}"]`))
  await render()
  return { page, read, render, named, button, category }
}

test('T context is off by default, saved only for the chosen workspace and reversible after reopening', async t => {
  const { page, read, render, named, button, category } = await settings(t)
  const label = '向 Agent 上下文注入 T 占位摘要'
  const scope = () => named('配置编辑范围')
  await category('collaboration')
  assert.equal(named(label).checked, false)
  await click(named(label))
  assert.match(named('Agent 上下文').textContent, /来源.*交付文档映射.*宿主窗口快照.*上限.*非权威、非实时，可能滞后/)
  assert.match(named('保存前预览').textContent, /向 Agent 上下文注入 T 占位摘要.*禁用.*启用/)
  await choose(scope(), 'Beta')
  assert.equal(named(label).checked, false)
  await choose(scope(), '')
  assert.equal(page.querySelector(`[aria-label="${label}"]`), null)
  assert.equal((await read()).revision, 0)
  await click(button('保存并应用配置'))
  assert.deepEqual(await read(), { revision: 1, extensionEnabled: false, defaults: {}, workspaceOverrides: { Alpha: { windows: { injectT: true } } } })
  await render('en')
  await category('collaboration')
  const toggle = named('Inject T occupancy summary into Agent context')
  assert.equal(toggle.checked, true)
  assert.match(named('Agent context').textContent, /Source.*delivery document.*host window snapshot.*limits.*not real-time.*may lag/)
  await click(toggle)
  await click(button('Save and apply settings'))
  assert.deepEqual((await read()).workspaceOverrides, { Alpha: { windows: { injectT: false } } })
})

test('category navigation identifies the active panel and keeps unrelated policy actions out of the inbox', async t => {
  const { page, named, category, read } = await settings(t)
  const nav = named('设置分类')
  const current = () => nav.querySelector('[aria-current=page]')
  const active = () => page.querySelector('[data-settings-panel]:not([hidden])')
  const move = key => React.act(async () => {
    const event = new page.ownerDocument.defaultView.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
    current().dispatchEvent(event)
  })
  current().focus()
  await move('ArrowDown')
  assert.equal(current().textContent, '工作流管理')
  assert.equal(page.ownerDocument.activeElement, current())
  assert.equal(page.ownerDocument.getElementById(current().getAttribute('aria-controls')), active())
  assert.equal(page.ownerDocument.getElementById(active().getAttribute('aria-labelledby')).textContent, '工作流管理')
  await move('End')
  assert.equal(current().textContent, '高级与诊断')
  await move('Home')
  assert.equal(current().textContent, '概览')
  // The layout engine supplies offsets; emulate a three-column narrow navigation grid.
  const buttons = [...nav.querySelectorAll('button')]
  buttons.forEach((button, i) => Object.defineProperty(button, 'offsetTop', { value: Math.floor(i / 3) * 40 }))
  await move('ArrowDown')
  assert.equal(buttons.indexOf(current()), 3)
  await move('ArrowUp')
  assert.equal(buttons.indexOf(current()), 0)
  await choose(named('本工作区协作管理'), 'on')
  await category('inbox')
  assert.ok(active().contains(named('收件箱')))
  assert.equal(page.querySelector('[aria-label="配置编辑范围"]'), null)
  assert.ok(named('保存前预览').closest('[hidden]'))
  assert.match(named('普通策略草稿').textContent, /1 项未保存/)
  await click(named('普通策略草稿'))
  assert.equal(active().dataset.settingsPanel, 'overview')
  assert.equal(named('本工作区协作管理').value, 'on')
  assert.equal((await read()).revision, 0)
})

test('switches precede presets and profile loader drafts stay separate from scoped policy edits', async t => {
  const presets = Object.fromEntries(['standard', 'ptc', 'cordis'].map(id => [id, { current: 'native' }]))
  const { page, category, named, button, read } = await settings(t, {
    readLoader: async () => ok({ next: false, startup: false, pending: false, presets }),
    saveLoader: async next => ok({ next, startup: false, pending: true, presets }),
  })
  const headings = () => [...page.querySelectorAll('[data-settings-panel]:not([hidden]) h4')].map(el => el.textContent)
  assert.deepEqual(headings().slice(0, 2), ['插件与协作开关', '普通策略预设'])
  await category('skills')
  assert.deepEqual(headings(), ['Skill 加载器', '持久化加载', '上下文回收'])
  const loader = named('Skill 加载器')
  assert.ok(loader.compareDocumentPosition(named('配置编辑范围')) & 4, 'policy scope starts after the profile controls')
  await click(named('由 Workflows 接管 Skill 加载器（重启生效）'))
  assert.match(loader.querySelector('[role=status]').textContent, /未保存.*Workflows/)
  await choose(named('允许持久化加载'), 'off')
  await click(button('保存加载器选择'))
  assert.match(loader.querySelector('[role=status]').textContent, /已保存加载器选择/)
  assert.equal((await read()).revision, 0)
  assert.match(named('保存前预览').textContent, /允许持久化加载/)
  assert.equal(button('保存并应用配置').disabled, false)
})

function workflowReader(sources = []) {
  const fallback = { primary: 'matt', extras: [], winners: {} }
  return async request => ok({ revision: 7, library: { sources, fallback }, binding: null,
    effective: request.settings?.binding ?? fallback, sources: [], skills: [], usage: {}, conflicts: {}, errors: [], refreshedAt: 1 })
}

test('binding review and action precede independent session and authoring controls', async t => {
  const { page, named, button, category } = await settings(t, { workflows: workflowReader() })
  await category('workflows')
  assert.equal(page.querySelector('[aria-label="配置编辑范围"]'), null)
  const workflows = named('工作流与 Skills')
  await click(workflows.querySelector('summary'))
  await choose(named('绑定方式'), 'override')
  await click(button('预览组合'))
  const review = named('工作区预览')
  const save = button('保存工作区配置')
  assert.ok(review.compareDocumentPosition(save) & 4, 'check the preview before saving')
  assert.ok(save.compareDocumentPosition(named('目标会话')) & 4, 'the draft has its own action area')
  const assistant = named('工作流创作助手')
  assert.equal(assistant.open, false)
  assert.match(assistant.querySelector('summary').textContent, /单独保存/)
  assert.match(workflows.querySelector('summary').textContent, /Alpha.*未保存/)
  await category('overview')
  await category('workflows')
  assert.equal(named('绑定方式').value, 'override')
  assert.equal(workflows.open, true)
})

test('a large workflow library can be narrowed by path without editing or losing the rest of the catalog', async t => {
  const items = Array.from({ length: 18 }, (_, i) => ({ name: `Tools-${i}`, id: `tools:${i}`, path: `/srv/team/${i}` }))
  const { named, button, category, read } = await settings(t, { workflows: workflowReader(items) })
  await category('workflows')
  const workflows = named('工作流与 Skills')
  await click(workflows.querySelector('summary'))
  await click(button('工作流库'))
  assert.doesNotMatch(workflows.textContent, /Tools-17/)
  const filter = named('筛选工作流')
  const query = value => React.act(async () => {
    const { HTMLInputElement, Event } = filter.ownerDocument.defaultView
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(filter, value)
    filter.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await query('team/17')
  assert.match(workflows.textContent, /Tools-17/)
  assert.doesNotMatch(workflows.textContent, /Tools-16/)
  await query('no matches')
  assert.match(workflows.textContent, /没有匹配的工作流/)
  await query('')
  await click(button('显示更多工作流'))
  assert.match(workflows.textContent, /Tools-17/)
  assert.match(workflows.textContent, /Tools-0/)
  assert.equal((await read()).revision, 0)
})

test('collaboration shows per-group selections and identifies every other edited scope before saving', async t => {
  const { named, category, read } = await settings(t)
  await category('collaboration')
  await click(named('模型工具').querySelector('summary'))
  const group = named('任务与委派')
  assert.equal(group.open, false)
  const summary = group.querySelector('summary')
  assert.match(summary.textContent, /4 \/ 4/)
  await click(summary)
  await choose(named('模型工具：任务分配'), 'off')
  assert.match(summary.textContent, /3 \/ 4/)
  await choose(named('配置编辑范围'), 'Beta')
  await click(named('向 Agent 上下文注入 T 占位摘要'))
  await choose(named('配置编辑范围'), '')
  assert.match(named('同时保存的范围').textContent, /Alpha.*1.*Beta.*1/)
  assert.equal((await read()).revision, 0)
})

test('an unsaved workspace inbox choice does not look like the saved route or a global edit', async t => {
  const { named, category, page } = await settings(t, {
    readInboxSettings: async ({ workspaceId }) => ok({ workspaceId, revision: 5, enabled: workspaceId ? null : false,
      source: 'global', configured: false, effective: false, reason: 'off' }),
    saveInboxSettings: async () => assert.fail('Selection is not a save'),
  })
  await category('inbox')
  const inbox = named('收件箱')
  const local = inbox.querySelector('[data-inbox-scope=workspace]')
  const global = inbox.querySelector('[data-inbox-scope=global]')
  const picker = local.querySelector('[data-inbox-setting]')
  await choose(picker, 'on')
  assert.match(local.textContent, /未保存.*Alpha.*开.*切换工作区.*保存普通策略/)
  assert.match(named('当前收件箱').textContent, /已关闭.*继承全局/)
  assert.doesNotMatch(global.textContent, /未保存/)
  assert.equal(page.querySelector('[data-settings-panel=inbox] h4').textContent, '收件箱')
  await choose(picker, 'inherit')
  assert.doesNotMatch(local.textContent, /未保存/)
})

test('the workflow summary identifies a saved library binding even if the built-in uses the same ID', async t => {
  const source = { name: 'Legacy tools', id: '@dsh/superpowers', path: '/srv/playbooks' }
  const fallback = { primary: source.id, extras: [], winners: {} }
  const { named, category } = await settings(t, { workflows: async () => ok({ revision: 4, effective: fallback, binding: null,
    library: { fallback, sources: [source] }, sources: [], skills: [], usage: {}, conflicts: {}, errors: [], refreshedAt: 1 }) })
  await category('workflows')
  assert.match(named('工作流与 Skills').querySelector('summary').textContent, /Alpha.*Legacy tools/)
})

test('supervision keeps its switch and save reachable above and below compact tuning groups', async t => {
  const { named, category, button } = await settings(t)
  await category('delivery')
  const panel = named('进阶交付监督')
  await click(panel.querySelector('summary'))
  assert.equal(named('请求启用交付监督').closest('details'), panel)
  const schedule = named('定期审计')
  assert.equal(schedule.open, false)
  assert.match(schedule.querySelector('summary').textContent, /60 分钟/)
  await click(schedule.querySelector('summary'))
  const input = named('间隔（分钟）')
  const { HTMLInputElement, Event } = input.ownerDocument.defaultView
  await React.act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '45')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await click(schedule.querySelector('summary'))
  assert.match(schedule.querySelector('summary').textContent, /45 分钟/)
  assert.equal(button('保存监督配置').closest('details'), panel)
  assert.equal(button('保存监督配置').disabled, false)
})
