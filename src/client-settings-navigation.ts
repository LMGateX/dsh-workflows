import { createElement as h, type ChangeEvent, type KeyboardEvent } from 'react'

export const categories = {
  overview: { scope: 'policy', title: ['概览', 'Overview'] },
  workflows: { scope: 'own', title: ['工作流管理', 'Workflow management'] },
  skills: { scope: 'policy', title: ['Skill 加载', 'Skill loading'] },
  collaboration: { scope: 'policy', title: ['协作与资源', 'Collaboration & resources'] },
  delivery: { scope: 'filter', title: ['责任与交付', 'Responsibility & delivery'] },
  inbox: { scope: 'own', title: ['收件与回流', 'Inbox & follow-up'] },
  decisions: { scope: 'policy', title: ['裁决与授权', 'Decisions & authorization'] },
  display: { scope: 'policy', title: ['界面与通知', 'Interface & notifications'] },
  history: { scope: 'filter', title: ['数据与历史', 'Data & history'] },
  advanced: { scope: 'filter', title: ['高级与诊断', 'Advanced & diagnostics'] },
} as const
export type Category = keyof typeof categories

export const categoryHints: Partial<Record<Category, readonly [string, string]>> = {
  workflows: ['工作流设置单独保存。', 'Save workflow changes separately.'],
  skills: ['持久化和回收按普通策略保存。', 'Persistence and cleanup use the ordinary policy.'],
  inbox: ['工作区和全局默认分别保存。', 'Save workspace and global routing separately.'],
  history: ['按范围筛选会话，选择后才读取详情。', 'Filter sessions by scope. Select one to load details.'],
}

const categoryGroups = [
  { title: ['常规与工作流', 'General & workflows'], pages: ['overview', 'workflows', 'skills'] },
  { title: ['协作管理', 'Collaboration'], pages: ['collaboration', 'delivery', 'inbox', 'decisions'] },
  { title: ['偏好与维护', 'Preferences & maintenance'], pages: ['display', 'history', 'advanced'] },
] as const

// Keep one tab stop on the rail. Arrow keys follow reading order across group boundaries.
export function moveInNavigation(event: KeyboardEvent<HTMLElement>): void {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
  const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
  const index = buttons.findIndex(button => button === event.target)
  if (index < 0) return
  const next = event.key === 'Home' ? buttons[0] : event.key === 'End' ? buttons.at(-1)
    : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? buttons.at(index - 1)
    : event.key === 'ArrowRight' || event.key === 'ArrowDown' ? buttons[(index + 1) % buttons.length] : undefined
  if (!next) return
  event.preventDefault()
  next.focus()
  next.click()
}

export function SettingsNavigation({ active, choose, panelId, t }: {
  active: Category; choose: (page: Category) => void; panelId: (page: Category) => string; t: (zh: string, en: string) => string
}) {
  const localized = ([zh, en]: readonly [string, string]) => t(zh, en)
  const title = (page: Category) => localized(categories[page].title)
  return h('nav', { 'aria-label': t('设置分类', 'Settings categories'), 'data-settings-nav': '' },
    h('div', { 'data-settings-rail': '', onKeyDown: moveInNavigation }, categoryGroups.map(group =>
      h('div', { key: group.title[1], role: 'group', 'aria-label': localized(group.title) },
        h('span', { 'aria-hidden': true }, localized(group.title)),
        group.pages.map(page => h('button', { key: page, type: 'button', tabIndex: active === page ? 0 : -1,
          'aria-current': active === page ? 'page' : undefined, 'aria-controls': panelId(page),
          'data-settings-category': page, onClick: () => choose(page) }, title(page)))))),
    h('select', { 'aria-label': t('切换设置分类', 'Switch settings category'), 'data-settings-picker': '',
      'aria-controls': panelId(active), value: active, onChange: (event: ChangeEvent<HTMLSelectElement>) => choose(event.currentTarget.value as Category) },
      categoryGroups.map(group => h('optgroup', { key: group.title[1], label: localized(group.title) },
        group.pages.map(page => h('option', { key: page, value: page }, title(page)))))))
}

type ScopeName = { readonly label: string; readonly workspaceId: string }
// Native options collapse whitespace. Reserve both global labels even when the locale changes.
export function workspaceTitles(rows: readonly ScopeName[]): (row: ScopeName) => string {
  const key = (row: ScopeName) => row.label.trim().replace(/\s+/g, ' ')
  const seen = new Set<string>()
  const ambiguous = new Set(['全局默认', 'Global default', 'Global defaults'])
  for (const row of rows) {
    const title = key(row)
    if (seen.has(title)) ambiguous.add(title)
    seen.add(title)
  }
  return row => ambiguous.has(key(row)) ? row.label + ' · ' + row.workspaceId : row.label
}

export const settingsStyles = `
[data-workflows-settings] { container-type:inline-size; --wf-line:1px solid var(--dsw-alias-border-l2); --wf-accent:var(--dsw-alias-state-business-primary,currentColor); --wf-tint:color-mix(in srgb,var(--wf-accent) 9%,transparent) }
[data-workflows-settings] :where(select,input,button,fieldset,legend,pre,details,summary,section,label) { min-width:0; max-width:100%; box-sizing:border-box }
[data-workflows-settings] :where(section,fieldset,details,header) { overflow-wrap:anywhere }
[data-workflows-settings] button { white-space:normal; overflow-wrap:anywhere; height:auto; min-height:36px }
[data-workflows-settings] :focus-visible { outline:2px solid var(--wf-accent); outline-offset:2px }
[data-workflows-settings] [hidden] { display:none!important }
[data-workflows-settings] :where(h4,h5) { font-size:15px; font-weight:650; line-height:1.5; margin:0 0 8px }
[data-workflows-settings] summary { cursor:pointer; min-height:32px }
:where([data-workflows-settings]) :is([data-settings-heading], [data-settings-scope], [data-settings-subhead]) { display:flex; flex-wrap:wrap; gap:6px 16px; align-items:center; justify-content:space-between }
:where([data-workflows-settings]) [data-settings-heading] { padding-bottom:12px; border-bottom:var(--wf-line) }
:where([data-workflows-settings]) [data-settings-layout] { display:grid; grid-template-columns:11rem minmax(0,1fr); gap:24px; align-items:start; scroll-margin-top:64px }
:where([data-workflows-settings]) [data-settings-nav] { min-width:0; position:sticky; top:60px }
:where([data-workflows-settings]) [data-settings-rail] { display:grid; gap:16px; padding:3px 12px 3px 3px; border-inline-end:var(--wf-line); max-height:calc(100dvh - 76px); overflow:auto }
:where([data-workflows-settings]) [data-settings-rail] [role=group] { display:grid; gap:2px; min-width:0 }
:where([data-workflows-settings]) [data-settings-rail] span { color:var(--dsw-alias-label-secondary); font-size:12px; font-weight:600; padding:0 10px 2px }
:where([data-workflows-settings]) [data-settings-picker] { display:none; width:100%; font:inherit; font-weight:600; color:inherit; background:var(--dsw-alias-bg-base); border:var(--wf-line); border-radius:8px; padding:6px 10px; min-height:40px }
:where([data-workflows-settings]) :is([data-settings-nav] button, [data-settings-preset], [data-settings-apply], [data-settings-draft]) { font:inherit; color:inherit; background:transparent; border:var(--wf-line); border-radius:8px; padding:6px 10px; cursor:pointer; text-align:start }
:where([data-workflows-settings]) [data-settings-nav] button { border:0; color:var(--dsw-alias-label-secondary); font-size:13px }
:where([data-workflows-settings]) :is([data-settings-nav] [aria-current], [data-settings-preset][aria-pressed=true], [data-settings-apply]) { color:var(--dsw-alias-label-primary); font-weight:650; background:var(--wf-tint); box-shadow:inset 3px 0 var(--wf-accent) }
:where([data-workflows-settings]) button[data-settings-draft] { color:var(--dsw-alias-state-warn-label); font-size:13px }
:where([data-workflows-settings]) [data-settings-scope] { background:var(--dsw-alias-bg-module-platform); border-radius:8px; padding:10px 12px }
:where([data-workflows-settings]) [data-settings-segment] { padding:4px 0; min-width:0 }
:where([data-workflows-settings]) [data-settings-segment] + [data-settings-segment] { border-top:var(--wf-line); padding-top:16px }
:where([data-workflows-settings]) [data-settings-startup] { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,144px),1fr)); padding:0; margin:6px 0 14px; gap:8px; list-style:none; font-size:13px }
:where([data-workflows-settings]) [data-settings-startup] li { min-width:0; border-inline-start:var(--wf-line); padding-inline-start:10px }
:where([data-workflows-settings]) [data-settings-diff] { padding:12px 0 0 }
:where([data-workflows-settings]) [data-settings-diff] p { margin:4px 0 }
[data-workflows-settings] button:disabled { cursor:not-allowed; opacity:.65 }
:where([data-workflows-settings]) :is([data-workflow-scopes], [data-settings-sections]) { display:grid; grid-auto-flow:column; grid-auto-columns:minmax(0,1fr); gap:4px; padding:4px; border-radius:10px; background:var(--dsw-alias-bg-module-platform) }
:where([data-workflows-settings]) :is([data-workflow-scopes], [data-settings-sections]) button { border:1px solid transparent; background:transparent; border-radius:7px; cursor:pointer; color:inherit; font:inherit; padding:5px }
:where([data-workflows-settings]) :is([data-workflow-scopes], [data-settings-sections]) [aria-pressed=true] { font-weight:650; border:var(--wf-line); background:var(--dsw-alias-bg-base); box-shadow:inset 0 -2px var(--wf-accent) }
:where([data-workflows-settings]) [data-workflow-feedback]:empty { display:none }
:where([data-workflows-settings]) [data-workflow-feedback]:not(:empty) { background:var(--wf-tint); padding:8px 12px; border-radius:8px }
[data-workflows-settings] [data-inbox-save]:enabled { box-shadow:inset 0 0 0 1px var(--wf-accent); cursor:pointer }
@media (hover:hover) {
  :where([data-workflows-settings]) :is([data-settings-nav] button:hover, [data-settings-sections] button:hover, [data-workflow-scopes] button:hover, [data-settings-preset]:hover, [data-settings-draft]:hover) { background:var(--wf-tint); text-decoration:underline }
}
@container (max-width: 600px) {
  :where([data-workflows-settings]) [data-settings-layout] { grid-template-columns:minmax(0,1fr); gap:12px }
  :where([data-workflows-settings]) [data-settings-nav] { position:static }
  :where([data-workflows-settings]) [data-settings-rail] { display:none }
  :where([data-workflows-settings]) [data-settings-picker] { display:block }
}
@container (max-width: 440px) {
  :where([data-workflows-settings]) :is([data-settings-scope] label, [data-settings-scope] select) { width:100% }
  :where([data-workflows-settings]) :is([data-settings-preset], [data-settings-apply]) { flex:1 1 120px; text-align:center }
}
@media (pointer:coarse) {
  /* Touch targets must also override compact inline sizes from shared controls. */
  [data-workflows-settings] :is(button, summary, select) { min-height:44px !important }
}
`

const english: Readonly<Record<string, string>> = {
  '协作记录': 'Records',
  '任务窗口': 'Task window',
  '任务分配': 'Assignment',
  '托管委派': 'Managed delegation',
  '工作树登记': 'Worktree registry',
  '资源查询': 'Resources',
  '历史记录': 'History',
  '协作配置': 'Policy',
  '监督记录': 'Audit records',
  '团队协作': 'Team',
  '读写任务与裁决，提供完整协作摘要。': 'Read and write tasks and decisions with full summaries.',
  '为任务占用、释放或重新申请参考名额。': 'Reserve, release or reacquire task slots.',
  '指定子代理可以查看和处理的任务。': 'Specify tasks available to subagents.',
  '创建受管子代理，需在插件中另行开启。': 'Create managed subagents. Requires separate enablement.',
  '查看或更新绑定和观测记录。': 'View or update bindings and observations.',
  '只读查询指定的旧资源。': 'Read specific legacy resources.',
  '查询或按权限清理协作历史。': 'View or clear collaboration history within your permissions.',
  '按已有权限读取或保存协作设置。': 'Read or save settings with existing permissions.',
  '读取监督结果，需另外开启交付监督。': 'Read audit results. Requires delivery supervision.',
  '查询关联任务、建立关联或报告进展。需启用原生 Team，仍受角色权限限制。': 'Find or link tasks and report progress. Requires native Team and appropriate role.',
  '工作树绑定': 'Worktree binding',
  '子代理生命周期观测': 'Subagent lifecycle',
  '任务与子代理参考窗口': 'Task and subagent windows',
  '向 Agent 上下文注入 T 占位摘要': 'Inject T occupancy summary into Agent context',
  '任务票进度': 'Task progress',
  '待裁决事项': 'Pending decisions',
  '会话标题栏': 'Session header',
  '输入区摘要': 'Input summary',
  '右侧协作面板': 'Right panel',
  '会话列表提醒': 'Session list alerts',
  '工具记录标注': 'Tool annotations',
  '任务票参考上限（T）': 'Task limit (T)',
  '运行中子代理参考上限（S）': 'Running subagent limit (S)',
  '工作区覆盖': 'Workspace override',
  '全局默认': 'Global defaults',
  '安全初始值': 'Initial value',
  '协作管理总闸（全局）': 'Global collaboration switch',
  '实际生效的协作管理': 'Effective collaboration',
  '本工作区协作管理': 'Workspace collaboration',
  '协作管理模式': 'Collaboration mode',
  '本工作区插件总开关': 'Workspace plugin switch',
  '允许持久化加载': 'Allow persistent loading',
  '回收模式': 'Cleanup mode',
  '回收偏好': 'Cleanup preference',
  '裁决交互偏好': 'Decision interaction',
  '记录与查阅': 'Records & lookup',
  '任务与委派': 'Tasks & delegation',
  '工作区与监督': 'Workspace & supervision',
}
export function settingLabel(t: (zh: string, en: string) => string, label: string): string {
  return t(label, english[label] ?? label)
}
