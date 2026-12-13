import { createElement as h, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { ChangeEvent, ReactElement, ReactNode } from 'react'
import type { ControlsRemote, WorkflowLocale, WorkspaceChoice } from './client.js'
import type { Binding, Info, Source, WorkflowRequest, WorkflowSettings, WorkflowView } from './workflows/types.js'

const border = '1px solid var(--dsw-alias-border-l2)'
const stack = { display: 'grid', gap: '12px', minWidth: 0 }
const row = { display: 'flex', alignItems: 'center', flexWrap: 'wrap' as const, gap: '8px 12px', minWidth: 0 }
const box = { ...stack, padding: '14px 16px', border, borderRadius: 12, margin: 0 }
const control = { font: 'inherit', color: 'var(--dsw-alias-label-primary)', background: 'var(--dsw-alias-bg-base)', border, borderRadius: 8, minHeight: 36, padding: '6px 10px', maxWidth: '100%', minWidth: 0, boxSizing: 'border-box' as const }
const muted = { color: 'var(--dsw-alias-label-secondary)', fontSize: 13, margin: 0 }
const summary = { cursor: 'pointer', fontWeight: 600, padding: '6px 0' }
const action = (label: string, onClick: () => void, disabled = false, primary = false) => h('button', { type: 'button', disabled, style: { ...control, ...(primary ? { fontWeight: 600, borderColor: 'var(--dsw-alias-state-business-primary)' } : {}), cursor: disabled ? 'default' : 'pointer', opacity: disabled ? .55 : 1 }, onClick }, label)
const hint = (text: string) => h('p', { style: muted }, text)
const problem = (text: string) => h('div', { role: 'alert', style: { borderLeft: '3px solid var(--dsw-alias-state-warn-label)', paddingLeft: 10, whiteSpace: 'pre-wrap' } }, text)
const group = (title: string, ...children: ReactNode[]) => h('section', { 'aria-label': title, style: box }, h('strong', null, title), ...children)
const choose = (label: string, value: string, items: [string, string][], change: (id: string) => void, disabled = false) =>
  h('label', { style: row }, label, h('select', { 'aria-label': label, value, disabled, style: control, onChange: (e: ChangeEvent<HTMLSelectElement>) => change(e.target.value) },
    items.map(([id, text]) => h('option', { key: id, value: id }, text))))

type Text = (zh: string, en: string) => string
type PanelProps = { remote: ControlsRemote; workspaces: readonly WorkspaceChoice[]; locale: WorkflowLocale | undefined }
const empty = (): Binding => ({ primary: null, extras: [], winners: {} })
const location = (source: Source, t: Text) => [source.path, source.branch ? 'Git: ' + source.branch : t('工作目录', 'Working tree'), source.subdir].filter(Boolean).join(' · ')
function infoDetails(info: Info, t: Text) {
  return h('details', null, h('summary', { style: summary }, info.name, ' · ', info.skills.length, ' Skills', info.version ? ' · ' + info.version : ''),
    hint(info.revision), info.description && h('p', null, info.description), info.entry && h('div', null, t('入口：', 'Entry: '), info.entry),
    info.stages?.length ? h('ol', null, info.stages.map(stage => h('li', { key: stage.id }, stage.name, ' → ', stage.skill))) : null,
    h('ul', { style: { maxHeight: '35vh', overflowY: 'auto', paddingLeft: 20 } }, info.skills.map(skill => h('li', { key: skill.name }, h('strong', null, skill.name), ' · ', skill.description))))
}

function sourceFields(source: Source, set: (value: Source) => void, t: Text) {
  const input = (label: string, key: 'name' | 'path' | 'branch' | 'subdir') => h('label', { style: stack }, label,
    h('input', { style: control, 'aria-label': label, value: source[key] ?? '', onChange: (event: ChangeEvent<HTMLInputElement>) => {
      const value = event.target.value
      const next = { ...source, [key]: value }
      if (key === 'subdir' && !value) delete next.subdir
      set(next)
    } }))
  return h('div', { style: stack }, input(t('显示名称', 'Display name'), 'name'), input(t('Host 目录或仓库根路径', 'Host directory or repository root'), 'path'),
    choose(t('读取模式', 'Read mode'), source.branch === undefined ? 'disk' : 'git', [['disk', t('工作目录（含未提交修改）', 'Working tree (includes uncommitted changes)')], ['git', t('指定本地分支', 'Local branch')]], mode => {
      const next = { ...source }
      if (mode === 'git') next.branch = ''; else delete next.branch
      set(next)
    }), source.branch !== undefined ? input(t('本地分支（不会拉取远端）', 'Local branch (no remote fetch)'), 'branch') : null,
    input(t('子目录（可选）', 'Subdirectory (optional)'), 'subdir'))
}

export function WorkflowSettingsPanel({ workspaces, remote, locale }: PanelProps): ReactElement {
  useSyncExternalStore(fn => locale?.subscribe(fn) ?? (() => {}), () => locale?.getSnapshot().active)
  const t: Text = (zh, en) => locale?.resolveText({ zh, en }) ?? zh
  const [id, select] = useState('')
  const [unsaved, mark] = useState(false)
  const workspace = workspaces.find(item => item.workspaceId === id) ?? workspaces.find(item => item.verified) ?? workspaces[0]
  return h('details', { style: box, 'aria-label': t('工作流与 Skills', 'Workflows & Skills') },
    h('summary', { style: { ...summary, fontSize: 18 } }, t('工作流与 Skills', 'Workflows & Skills'),
      workspace && h('span', { style: muted }, ' · ', workspace.label, workspace.verified ? '' : t('（未核验）', ' (unverified)'), unsaved ? t(' · 未保存', ' · Unsaved') : t(' · 单独保存', ' · Separate save'))),
    workspace ? h(Editor, { key: workspace.workspaceId, workspace, workspaces, select, remote, mark, t }) : hint(t('需要可用的工作区。', 'A workspace is required.')))
}

function Editor({ workspace, workspaces, remote, select, mark, t }: Pick<PanelProps, 'workspaces' | 'remote'> & { workspace: WorkspaceChoice; select: (id: string) => void; mark: (dirty: boolean) => void; t: Text }) {
  const [saved, setSaved] = useState<WorkflowView>()
  const [draft, setDraft] = useState<WorkflowSettings>()
  const [preview, setPreview] = useState<WorkflowView>()
  const [globalPreview, setGlobalPreview] = useState(false)
  const [choosing, setChoosing] = useState(false)
  const [session, setSession] = useState('')
  const [editing, setEditing] = useState<Source>()
  const [sample, setSample] = useState<Info>()
  const [remove, setRemove] = useState<string>()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const serial = useRef(0)
  const { workspaceId } = workspace
  const target = workspace.sessionIds?.includes(session) ? session : ''
  const update = (value: WorkflowSettings) => { setDraft(value); setPreview(undefined); setChoosing(false); setError(''); setNotice(''); setRemove(undefined) }
  const edit = (source?: Source) => { setEditing(source); setSample(undefined); setError(''); setNotice(''); setRemove(undefined) }
  // Opening revisions belong to the saved draft. Neither preview nor a failed CAS advances them.
  async function request(action: WorkflowRequest['action'], options: { source?: Source; global?: boolean; target?: string } = {}) {
    const generation = ++serial.current
    const sessionId = options.target ?? target
    const { source, global } = options
    const input: WorkflowRequest = { workspaceId, action, ...(sessionId ? { sessionId } : {}) }
    if (source) input.source = source
    else if (action === 'preview' && draft) input.settings = global ? { library: draft.library, binding: null } : draft
    else if (action === 'save' && draft && saved) { input.settings = draft; input.revision = saved.revision }
    if (action === 'switch' && saved) input.revision = saved.revision
    setPending(true); setError(''); setNotice(''); setRemove(undefined)
    if (action === 'preview') { if (source) setSample(undefined); else { setPreview(undefined); setChoosing(false) } }
    try {
      const result = await remote.workflows(input)
      if (generation !== serial.current) return
      if (!result.ok) throw result.error
      const view = result.value
      if (action === 'preview') {
        if (source) {
          if (!view.preview) throw new Error(view.errors.join(' · ') || t('无法预览来源', 'Source preview unavailable'))
          setSample(view.preview)
        } else { setPreview(view); setGlobalPreview(!!global) }
      } else {
        setSaved(view); update({ library: view.library, binding: view.binding }); setSession(sessionId)
        if (action !== 'read' && !view.errors.length) setNotice(action === 'save' ? t('工作流设置已保存。', 'Workflow settings saved.') : action === 'switch' ? t('已更新会话绑定。', 'Session binding updated.') : t('已刷新。', 'Refreshed.'))
      }
    } catch (reason) {
      if (generation === serial.current) setError((action === 'save' ? t('未确认保存，草稿已保留。', 'Save not confirmed. Draft retained. ') : '') + (reason instanceof Error ? reason.message : String(reason)))
    } finally { if (generation === serial.current) setPending(false) }
  }
  useEffect(() => { void request('read'); return () => { serial.current++ } }, [remote, workspaceId])
  const dirty = !!draft && !!saved && (saved.library !== draft.library || saved.binding !== draft.binding)
  const lock = dirty || !!editing || !!remove
  useEffect(() => { mark(dirty || !!editing); return () => mark(false) }, [dirty, editing, mark])
  const heading = choose(t('目标工作区', 'Workspace'), workspaceId, workspaces.map(item => [item.workspaceId, item.label + ' · ' + item.workspaceId + (item.verified ? '' : t('（未核验）', ' (unverified)'))]), select, lock)
  const feedback = () => h('div', { role: 'status' }, pending ? h('progress', { 'aria-label': t('处理中', 'Working') }) : error ? problem(error) : notice)
  if (!draft || !saved) return h('div', { style: stack }, heading, feedback(), action(t('重新读取', 'Retry'), () => request('read'), pending))
  const { library, binding } = draft
  const primary = binding ?? library.fallback
  const options: [string, string][] = [['matt', 'Matt Pocock · ' + t('内置', 'Built-in')], ...library.sources.map((s): [string, string] => [s.id, s.name + ' · ' + s.id])]
  const name = (id: string) => options.find(([key]) => key === id)?.[1] ?? id
  const describe = (value: Binding) => !value.primary ? t('关闭', 'Off') : [value.primary === 'local' && value.local ? location(value.local, t) : name(value.primary), ...value.extras.map(name)].join(' + ')
  const setBinding = (global: boolean, value: Binding) => update(global ? { ...draft, library: { ...library, fallback: value } } : { ...draft, binding: value })
  const changeSources = (sources: Source[]) => update({ ...draft, library: { ...library, sources } })
  const existing = library.sources.some(source => source.id === editing?.id)
  const accept = (source: Source) => {
    changeSources(existing ? library.sources.map(item => item.id === source.id ? source : item) : [...library.sources, source]); edit()
  }
  function bindingFields(global: boolean, value: Binding) {
    const label = global ? t('全局默认', 'Global default') : t('主工作流', 'Primary workflow')
    const choices: [string, string][] = [['', t('关闭', 'Off')], ...options]
    if (!global) choices.push(['local', t('直接绑定目录', 'Bind a directory')])
    const change = (next: Binding) => setBinding(global, next)
    return h('div', { style: stack }, choose(label, value.primary ?? '', choices, id => {
      if (!id) return change(empty())
      change({ primary: id, extras: value.extras.filter(item => item !== id), winners: {},
        ...(id === 'local' ? { local: { id, name: workspace.label, path: '' } } : {}) })
    }),
    value.local && value.primary === 'local' ? h('div', { style: stack }, hint(t('使用 Host 绝对路径或相对于本工作区的路径。不会登记到全局库。', 'Use a Host absolute path or a path relative to this workspace. Not added to the library.')),
      sourceFields(value.local, local => change({ ...value, local }), t)) : null,
    value.primary && options.some(([id]) => id !== value.primary) ? h('fieldset', { style: box }, h('legend', null, t('附加包 · 仅补充 Skills', 'Additional packs · Skills only')),
      options.filter(([id]) => id !== value.primary).map(([id, title]) => h('label', { key: id, style: row },
        h('input', { type: 'checkbox', checked: value.extras.includes(id), onChange: (event: ChangeEvent<HTMLInputElement>) => change({ ...value, winners: {},
          extras: event.target.checked ? [...value.extras, id] : value.extras.filter(item => item !== id) }) }), title))) : null)
  }
  const libraryRows = options.map(([id, title]) => {
    const item = library.sources.find(source => source.id === id)
    const info = saved.sources.find(source => source.id === id)
    const usage = saved.usage && Object.hasOwn(saved.usage, id) ? saved.usage[id] ?? [] : []
    const referenced = [binding, library.fallback].some(value => value?.primary === id || value?.extras.includes(id)) || usage.some(key => key.startsWith('workspace:') && key !== 'workspace:' + workspaceId)
    return h('div', { key: id, style: { ...stack, borderTop: border, paddingTop: 10 } }, h('div', { style: row }, h('strong', null, title),
      item && action(t('预览 / 编辑', 'Preview / edit'), () => edit(item), !!editing),
      item && action(t('移除', 'Remove'), () => setRemove(id), !!editing)),
      item && hint(t('本地 · ', 'Local · ') + location(item, t)),
      info && (!item || saved.library.sources.includes(item)) ? infoDetails(info, t) : hint(t('未载入此来源', 'Not loaded')),
      remove === id ? h('div', { style: stack }, hint(t('已保存的关联：', 'Saved bindings: ') + (usage.join(' · ') || '—')),
        problem(referenced ? t('请先更改引用它的默认或工作区绑定。', 'Change the default or workspace bindings that reference this source first.') : t('保存后将停用引用它的会话绑定，不删除用户目录。', 'Saving disables affected session bindings without deleting files.')),
        h('div', { style: row }, action(t('确认移除', 'Confirm removal'), () => changeSources(library.sources.filter(source => source.id !== id)), referenced || !saved.usage), action(t('取消', 'Cancel'), () => setRemove(undefined)))) : null)
  })
  const editor = editing ? h('div', { style: box },
    hint(t('仅限 Host 绝对路径。若其他加载器也在加载该路径，Skills 可能重复。', 'Use an absolute Host path. Other loaders may already expose the same Skills.')),
    existing && problem(t('改动路径也会更新引用此来源的旧会话。', 'Changing this path also updates existing sessions using this source.')),
    sourceFields(editing, edit, t), sample && infoDetails(sample, t),
    h('div', { style: row }, action(t('预览来源', 'Preview source'), () => request('preview', { source: editing }), !editing.path.trim() || !editing.name.trim()),
      action(existing ? t('更新草稿', 'Update draft') : t('添加到草稿', 'Add to draft'), () => accept(editing), !sample), action(t('取消', 'Cancel'), () => edit())), feedback()) : null
  const shown = preview ?? saved
  const fallback = !!preview && globalPreview || !binding
  const resolving = fallback ? library.fallback : primary
  const conflicts = Object.entries(shown.conflicts)
  const unresolved = conflicts.filter(([skill, ids]) => {
    const winner = resolving.winners[skill]
    return winner !== '@host' && (!winner || ids.includes('@host') || !ids.includes(winner))
  }).length
  const resolve = (skill: string, winner: string) => {
    const winners = { ...resolving.winners }
    if (winner) Object.defineProperty(winners, skill, { value: winner, enumerable: true }); else delete winners[skill]
    setBinding(fallback, { ...resolving, winners })
    // Keep every selector available, but hide stale validation and merged output until rechecked.
    setPreview(shown); setGlobalPreview(fallback); setChoosing(true)
  }
  const effective = group(preview ? (globalPreview ? t('全局默认预览', 'Global default preview') : t('工作区预览', 'Workspace preview')) : t('已保存的工作区配置', 'Saved workspace configuration'),
    hint(describe(shown.effective) + ' · ' + new Date(shown.refreshedAt).toLocaleString()),
    !choosing && shown.errors.length ? problem(t('校验未通过：', 'Validation failed: ') + shown.errors.join(' · ')) : null,
    shown.sources.map(info => h('div', { key: info.id }, infoDetails(info, t))),
    !choosing && h('details', null, h('summary', { style: summary }, t('合并清单', 'Merged list'), ' · ', shown.skills.length, ' Skills'),
      h('ul', { style: { maxHeight: '35vh', overflowY: 'auto', paddingLeft: 20 } }, shown.skills.map(skill => h('li', { key: skill.name }, h('strong', null, skill.name), ' · ', name(skill.source), ' — ', skill.description)))),
    dirty && !preview ? hint(t('草稿已更改，重新预览以查看冲突。', 'Draft changed. Preview again to check conflicts.')) : h('div', { style: stack },
      conflicts.length > 0 && hint(fallback ? t('选择保留的来源。正在修改全局默认。', 'Choose which source to keep. Changes affect the global default.') : t('选择保留的来源。', 'Choose which source to keep.')),
      conflicts.length > 0 && hint(t('待解决：', 'Unresolved: ') + unresolved + ' / ' + conflicts.length),
      conflicts.map(([skill, ids]) => h('div', { key: skill }, ids.includes('@host') && hint(t('宿主优先，需排除插件项：', 'Host owns this name. Exclude: ') + ids.filter(id => id !== '@host').map(name).join(', ')), choose(skill, resolving.winners[skill] ?? '', [
        ['', t('选择来源', 'Choose source')], ...(ids.includes('@host') ? [] : ids).map((id): [string, string] => [id, name(id)]), ['@host', t('排除此 Skill', 'Exclude this Skill')],
      ], id => resolve(skill, id)))),
      choosing && action(t('重新校验组合', 'Recheck selection'), () => request('preview', { global: fallback }), !!editing),
      Object.entries(resolving.winners).filter(([skill]) => !Object.hasOwn(shown.conflicts, skill)).map(([skill, winner]) => h('div', { key: skill, style: row }, skill, ' → ', winner === '@host' ? t('排除此 Skill', 'Exclude this Skill') : name(winner), action(t('重置选择', 'Reset choice'), () => resolve(skill, ''))))))
  const savedSession = target ? saved.session : undefined
  return h('fieldset', { disabled: pending, style: { ...stack, padding: '12px 0', border: 0, margin: 0 } },
    heading, hint(t('工作流独立保存；新会话使用新绑定。切换工作区或会话前请先保存或放弃草稿。', 'Workflows save separately. New sessions use the new binding. Save or discard drafts before switching workspace or session.')),
    hint(t('仅绑定可信目录。工作流可能向模型提供指令及文件；只有宿主可访问所选会话的代理时，才能检查宿主同名项。', 'Bind only trusted directories. Workflows may supply instructions and files to the model. Host name conflicts can only be checked when the selected session’s agent is available.')),
    h('details', { style: box }, h('summary', { style: summary }, t('全局工作流库', 'Global library'), ' · ', options.length),
      hint(t('登记不等于启用。全局默认影响继承它的工作区。', 'Registration does not enable a source. Defaults affect inheriting workspaces.')),
      ...libraryRows, editor ?? action(t('添加本地来源', 'Add local source'), () => edit({ id: 'source-' + Date.now(), name: '', path: '' })),
      bindingFields(true, library.fallback), action(t('预览全局默认', 'Preview global default'), () => request('preview', { global: true }), !!editing)),
    group(t('工作区绑定', 'Workspace binding'), choose(t('绑定方式', 'Binding mode'), binding ? 'override' : 'inherit', [['inherit', t('继承全局', 'Inherit global default')], ['override', t('本工作区自定义', 'Customize workspace')]], mode => update({ library, binding: mode === 'inherit' ? null : library.fallback })),
      binding ? bindingFields(false, binding) : hint(describe(primary)),
      hint(t('关闭工作流同时移除附加包，不关闭协作。启用仍受插件总开关控制。', 'Off clears extra packs without disabling collaboration. The plugin master switch still applies.')),
      h('div', { style: row }, action(t('预览组合', 'Preview selection'), () => request('preview'), !!editing), action(t('手动刷新', 'Refresh sources'), () => request('refresh'), lock))),
    effective,
    h('div', { style: row }, action(t('保存工作流设置', 'Save workflows'), () => request('save'), !dirty || !!editing || !!remove || choosing || !!preview?.errors.length, true),
      action(dirty ? t('放弃草稿并重读', 'Discard and reload') : t('重新读取', 'Reload'), () => request('read'), !!editing),
      hint(t('修订 ', 'Revision ') + saved.revision + (dirty ? t(' · 未保存', ' · Unsaved') : ''))),
    !editing && feedback(),
    group(t('会话绑定', 'Session binding'), choose(t('目标会话', 'Target session'), target, [['', t('选择会话', 'Choose session')], ...(workspace.sessionIds ?? []).map((id): [string, string] => [id, id])], id => request('read', { target: id }), lock || !workspace.sessionIds?.length),
      workspace.sessionIds === null ? hint(t('会话列表不完整，请重新打开设置。', 'Session list unavailable. Reopen settings to retry.')) : !workspace.sessionIds.length && hint(t('该工作区暂无会话。', 'No sessions in this workspace.')),
      target && (savedSession ? hint(describe(savedSession) + (JSON.stringify(savedSession) === JSON.stringify(saved.effective) ? t(' · 与工作区一致', ' · Matches workspace') : t(' · 与工作区不同', ' · Differs from workspace'))) : hint(t('尚无会话绑定', 'No session binding yet'))),
      hint(t('仅空闲时可切换，会影响所属主会话及共享绑定的子代理。斜杠菜单可能需要刷新页面。', 'Switch only when idle. This affects the owning session and agents sharing its binding. Reload the page if the slash menu is stale.')),
      target && action(t('退出会话查看（保留草稿）', 'Exit session view (keep draft)'), () => { setSession(''); setPreview(undefined); setChoosing(false); setError(''); setNotice('') }),
      target && action(t('切换到工作区配置', 'Adopt workspace settings'), () => request('switch'), lock)))
}
