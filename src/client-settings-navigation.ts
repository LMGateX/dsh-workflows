export const categories = {
  overview: { scope: 'policy', title: ['概览', 'Overview'],
    note: ['先核对插件与协作开关，再按需试用预设。', 'Check plugin and collaboration switches before trying a preset.'] },
  workflows: { scope: 'own', title: ['工作流管理', 'Workflow management'],
    note: ['展开下方设置，为工作区指定一次创作会话、选择工作流，或管理全局来源与默认组合。这里的更改单独保存。', 'Expand the settings below to designate one authoring session, choose workspace workflows or manage the global library and defaults. Save changes here separately.'] },
  skills: { scope: 'policy', title: ['Skill 加载', 'Skill loading'],
    note: ['加载器按配置档单独保存。持久化和回收按普通策略保存。', 'Save the loader per profile. Persistence and cleanup use the ordinary policy.'] },
  collaboration: { scope: 'policy', title: ['协作与资源', 'Collaboration & resources'],
    note: ['选择协作模式，再配置上下文、功能和可用工具。', 'Choose a mode, then configure context, features and tools.'] },
  delivery: { scope: 'filter', title: ['责任与交付', 'Responsibility & delivery'],
    note: ['按范围筛选会话。会话授权和监督设置分别保存。', 'Filter sessions by scope. Save session permissions and supervision separately.'] },
  inbox: { scope: 'own', title: ['收件与回流', 'Inbox & follow-up'],
    note: ['在这里选择接管对象。工作区设置和全局默认分别保存。', 'Choose the inbox below. Save workspace and global routing separately.'] },
  decisions: { scope: 'policy', title: ['裁决与授权', 'Decisions & authorization'],
    note: ['推荐支持按会话单独授权。交互偏好按普通策略保存。', 'Authorize recommendations per session. Interaction preferences use the ordinary policy.'] },
  display: { scope: 'policy', title: ['界面与通知', 'Interface & notifications'],
    note: ['个人提醒仅保存在本浏览器。显示位置按普通策略保存。', 'Personal alerts apply to this browser. Interface placements use the ordinary policy.'] },
  history: { scope: 'filter', title: ['数据与历史', 'Data & history'],
    note: ['按范围筛选会话，选择后才读取详情。', 'Filter sessions by scope. Select one to load its details.'] },
  advanced: { scope: 'filter', title: ['高级与诊断', 'Advanced & diagnostics'],
    note: ['核对界面限制和当前范围的策略草稿。', 'Inspect interface limits and the policy draft for this scope.'] },
} as const
export type Category = keyof typeof categories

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
:where([data-workflows-settings]) [data-settings-layout] { display:grid; grid-template-columns:11rem minmax(0,1fr); gap:24px; align-items:start }
:where([data-workflows-settings]) [data-settings-nav] { display:grid; min-width:0; gap:3px; position:sticky; top:60px; border-inline-end:var(--wf-line); padding-inline-end:12px }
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
:where([data-workflows-settings]) [data-workflow-editor] > summary { border-block:var(--wf-line) }
:where([data-workflows-settings]) [data-workflow-editor][open] > summary { border-bottom:0 }
:where([data-workflows-settings]) [data-workflow-scopes] { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,126px),1fr)); gap:4px; padding:4px; border-radius:10px; background:var(--dsw-alias-bg-module-platform) }
:where([data-workflows-settings]) [data-workflow-scopes] button { border:1px solid transparent; background:transparent; border-radius:7px; cursor:pointer; color:inherit; font:inherit; padding:5px }
:where([data-workflows-settings]) [data-workflow-scopes] [aria-pressed=true] { font-weight:650; border:var(--wf-line); background:var(--dsw-alias-bg-base); box-shadow:inset 0 -2px var(--wf-accent) }
:where([data-workflows-settings]) [data-workflow-feedback]:empty { display:none }
:where([data-workflows-settings]) [data-workflow-feedback]:not(:empty) { background:var(--wf-tint); padding:8px 12px; border-radius:8px }
[data-workflows-settings] [data-inbox-save]:enabled { box-shadow:inset 0 0 0 1px var(--wf-accent); cursor:pointer }
@media (hover:hover) {
  :where([data-workflows-settings]) :is([data-settings-nav] button:hover, [data-settings-preset]:hover, [data-settings-draft]:hover) { background:var(--wf-tint); text-decoration:underline }
}
@container (max-width: 700px) {
  :where([data-workflows-settings]) [data-settings-layout] { grid-template-columns:minmax(0,1fr); gap:16px }
  :where([data-workflows-settings]) [data-settings-nav] { grid-template-columns:repeat(auto-fit,minmax(min(100%,110px),1fr)); position:static; padding:0 0 10px; border:0; border-bottom:var(--wf-line) }
  :where([data-workflows-settings]) [data-settings-nav] button { text-align:center; padding:5px 4px }
  :where([data-workflows-settings]) [data-settings-nav] [aria-current] { box-shadow:inset 0 -2px var(--wf-accent) }
}
@container (max-width: 440px) {
  :where([data-workflows-settings]) :is([data-settings-scope] label, [data-settings-scope] select) { width:100% }
  :where([data-workflows-settings]) :is([data-settings-preset], [data-settings-apply]) { flex:1 1 120px; text-align:center }
}
@media (pointer:coarse) {
  [data-workflows-settings] button, [data-workflows-settings] summary { min-height:44px }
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
