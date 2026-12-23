export const categories = {
  overview: ['概览', 'Overview'],
  workflows: ['工作流管理', 'Workflow management'],
  skills: ['Skill 加载', 'Skill loading'],
  collaboration: ['协作与资源', 'Collaboration & resources'],
  delivery: ['责任与交付', 'Responsibility & delivery'],
  inbox: ['收件与回流', 'Inbox & follow-up'],
  decisions: ['裁决与授权', 'Decisions & authorization'],
  display: ['界面与通知', 'Interface & notifications'],
  history: ['数据与历史', 'Data & history'],
  advanced: ['高级与诊断', 'Advanced & diagnostics'],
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
[data-workflows-settings] { container-type:inline-size }
[data-workflows-settings] :where(select,input,button,fieldset,pre,details) { min-width:0; max-width:100%; box-sizing:border-box }
[data-workflows-settings] button { white-space:normal; overflow-wrap:anywhere; height:auto; min-height:36px }
[data-workflows-settings] :focus-visible { outline:2px solid currentColor; outline-offset:2px }
[data-workflows-settings] [hidden] { display:none!important }
[data-settings-layout] { display:grid; grid-template-columns: 12rem minmax(0,1fr); gap:16px; align-items:start }
[data-settings-nav] { display:grid; gap:4px; position:sticky; top:4px }
[data-settings-nav] button, [data-settings-preset], [data-settings-apply] { font:inherit; color:inherit; background:transparent; border:1px solid var(--dsw-alias-border-l2); border-radius:8px; padding:7px 10px; cursor:pointer; text-align:start }
[data-settings-nav] [aria-current], [data-settings-preset][aria-pressed=true], [data-settings-apply] { font-weight:650; border-inline-start:4px solid var(--dsw-alias-state-business-primary,currentColor); background:color-mix(in srgb,var(--dsw-alias-state-business-primary,currentColor) 11%,transparent) }
[data-settings-nav] button:hover, [data-settings-preset]:hover { text-decoration:underline }
[data-workflows-settings] button:disabled { cursor:not-allowed; opacity:.65 }
@container (max-width: 700px) {
  [data-settings-layout] { grid-template-columns:minmax(0,1fr); gap:10px }
  [data-settings-nav] { grid-template-columns:repeat(auto-fit,minmax(min(100%,110px),1fr)); position:static }
  [data-settings-nav] button { text-align:center; font-size:13px; padding:4px; min-height:40px }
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
