import { createElement as h, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { ChangeEvent, ReactElement, ReactNode } from 'react'
import type { ControlsRemote, WorkflowLocale, WorkspaceChoice } from './client.js'
import { SUPERPOWERS_ID } from './workflows/types.js'
import { compareVersions } from './workflows/versions.js'
import type { Binding, Info, Operation, Source, WorkflowRequest, WorkflowSettings, WorkflowView } from './workflows/types.js'

const border = '1px solid var(--dsw-alias-border-l2)'
const stack = { display: 'grid', gap: '12px', minWidth: 0 }
const row = { display: 'flex', alignItems: 'center', flexWrap: 'wrap' as const, gap: '8px 12px', minWidth: 0 }
const box = { ...stack, padding: '14px 16px', border, borderRadius: 12, margin: 0 }
const control = { fontFamily: 'inherit', fontSize: 'inherit', lineHeight: 'inherit', color: 'var(--dsw-alias-label-primary)', background: 'var(--dsw-alias-bg-base)', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--dsw-alias-border-l2)', borderRadius: 8, minHeight: 36, padding: '6px 10px', maxWidth: '100%', minWidth: 0, boxSizing: 'border-box' as const }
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
const location = (source: Source, t: Text) => [source.path, source.branch ? 'Git: ' + source.branch : t('工作目录', 'Working tree'), source.subdir, source.hideCompanions && t('隐藏中文伴生稿', 'Chinese companions hidden')].filter(Boolean).join(' · ')
function infoDetails(info: Info) {
  return h('details', null, h('summary', { style: summary }, info.name, ' · ', info.skills.length, ' Skills'),
    info.sourceCommit && hint('Git: ' + info.sourceCommit), hint(info.revision),
    h('ul', { style: { maxHeight: '35vh', overflowY: 'auto', paddingLeft: 20 } }, info.skills.map(skill => h('li', { key: skill.name }, h('strong', null, skill.name), ' · ', skill.description))))
}

function releaseComparison(saved: WorkflowView, source: Source, preview: Info, t: Text) {
  const active = saved.sources.find(item => saved.library.sources.some(row =>
    row.id === item.id && row.versioned && row.path === source.path && row.subdir !== source.subdir))
  if (!active) return null
  const old = new Map(active.skills.map(skill => [skill.name, skill.description]))
  const next = new Map(preview.skills.map(skill => [skill.name, skill.description]))
  const added = [...next.keys()].filter(key => !old.has(key))
  const removed = [...old.keys()].filter(key => !next.has(key))
  const changed = [...old.keys()].filter(key => next.has(key) && old.get(key) !== next.get(key))
  return h('div', { style: stack },
    hint(t('与已加载的工作区版本比较（只比较名称和描述，不含正文或资源）', 'Compared with the loaded workspace release (names and descriptions only, not instructions or resources)')),
    hint(t('新增：', 'Added: ') + (added.join(', ') || '—')),
    hint(t('移除：', 'Removed: ') + (removed.join(', ') || '—')),
    hint(t('描述变化：', 'Changed descriptions: ') + (changed.join(', ') || '—')))
}

type PublicationCommand = { sourceId: string; operation: Operation; editId?: string; takeoverToken?: string }
type PublicationConfirmation = { sourceId: string; target: string; operation: 'takeover' | 'hold' }
function publicationControls(saved: WorkflowView, target: string, t: Text, send: (command: PublicationCommand) => void,
  confirming: PublicationConfirmation | undefined, confirm: (next?: PublicationConfirmation) => void) {
  const entries = Object.entries(saved.publications ?? {})
  if (!entries.length) return null
  const states = { active: t('已生效', 'Active'), pending: t('有待应用的变更', 'Changes pending'),
    editing: t('编辑中，已暂停更新', 'Editing · updates paused'), held: t('已暂停，等待确认', 'Held for confirmation'), failed: t('校验失败', 'Validation failed') }
  return group(t('来源更新', 'Source updates'),
    hint(t('自动模式等待变更稳定；手动刷新会立即检查并应用未暂停的自动来源。手动模式需单独应用。运行中的任务保留原快照。', 'Automatic updates wait for changes to settle. Refresh sources can apply unpaused automatic sources immediately. Apply manual sources individually. Running tasks keep their snapshot.')),
    !target && hint(t('如要开始或接管编辑，请先在下方「已有会话的工作流」选择目标会话。', 'To begin or take over an edit, select a target session under Existing session workflows below.')),
    ...entries.map(([sourceId, publication]) => {
      const source = sourceId === 'local' ? saved.effective.local : saved.library.sources.find(item => item.id === sourceId)
      const { state, mode, revision, error, editId, takeoverToken, startedAt, baseRevision } = publication
      const editing = state === 'editing'
      const canTakeOver = editing && target && !editId && takeoverToken
      const canHold = state !== 'held' && (!editing || takeoverToken || (target && editId))
      const pending = confirming?.sourceId === sourceId && confirming.target === target ? confirming.operation : undefined
      const run = (operation: Operation) => {
        const command: PublicationCommand = { sourceId, operation }
        if (editing && (operation === 'takeover' || operation === 'hold' || operation === 'finish' || operation === 'cancel')) {
          if (editId && target && operation !== 'takeover') command.editId = editId
          else if (takeoverToken && (operation === 'hold' || operation === 'takeover')) command.takeoverToken = takeoverToken
          else return
        }
        send(command)
      }
      return h('div', { key: sourceId, style: { ...stack, borderTop: border, paddingTop: 12, overflowWrap: 'anywhere' } },
        h('div', { style: row }, h('strong', null, source?.name ?? sourceId, ' · ', states[state]),
          choose(t('更新方式', 'Update mode'), mode, [['auto', t('自动', 'Automatic')], ['manual', t('手动', 'Manual')]], value => run(value === 'manual' ? 'manual' : 'auto'), editing)),
        source && hint(location(source, t)),
        hint(revision ? t('生效版本：', 'Active revision: ') + revision : t('暂无生效版本', 'No active revision')),
        editing && startedAt !== undefined && hint(t('开始编辑时间：', 'Edit started: ') + new Date(startedAt).toLocaleString()),
        editing && baseRevision && hint(t('编辑基准版本：', 'Base revision: ') + baseRevision),
        error && problem(error),
        h('div', { style: row },
          action(t('检查状态', 'Check status'), () => run('status')),
          action(t('预览候选版本', 'Preview candidate'), () => run('preview')),
          !editing && action(t('校验并应用', 'Validate and apply'), () => run('apply'), false, true),
          !editing && target && action(t('开始编辑', 'Begin edit'), () => run('begin')),
          editing && target && editId && action(t('完成编辑并应用', 'Finish and apply'), () => run('finish'), false, true),
          editing && target && editId && action(t('取消编辑并保持暂停', 'Cancel edit and hold'), () => run('cancel')),
          canTakeOver && action(t('接管编辑', 'Take over edit'), () => confirm({ sourceId, target, operation: 'takeover' })),
          canHold && action(editing ? t('中断编辑', 'Interrupt edit') : t('暂停更新', 'Hold updates'), () => confirm({ sourceId, target, operation: 'hold' }))),
        pending === 'takeover' && canTakeOver && h('div', { style: row },
          hint(t(`由会话 ${target} 接管编辑？原事务将失效，不会发布或还原磁盘文件。`, `Transfer this edit to session ${target}? The old transaction becomes invalid. Files are not published or reverted.`)),
          action(t('确认接管', 'Confirm takeover'), () => run('takeover')), action(t('返回', 'Back'), () => confirm())),
        pending === 'hold' && canHold && h('div', { style: row },
          hint(t('这会中断该来源的编辑并暂停应用变更，不会还原磁盘文件。', 'This interrupts any edit for this source and holds updates. Files on disk are not reverted.')),
          action(t('确认暂停', 'Confirm hold'), () => run('hold')), action(t('返回', 'Back'), () => confirm())),
        saved.preview?.id === sourceId && group(t('候选版本（仅预览）', 'Candidate (preview only)'), infoDetails(saved.preview)))
    }))
}

function companionFields(source: Source, set: (value: Source) => void, t: Text) {
  return h('div', { style: stack },
    h('label', { style: row }, h('input', { type: 'checkbox', checked: !!source.hideCompanions, onChange: (event: ChangeEvent<HTMLInputElement>) => {
      const next = { ...source }
      if (event.target.checked) next.hideCompanions = true; else delete next.hideCompanions
      set(next)
    } }), t('识别中文伴生文件', 'Hide Chinese companions')),
    hint(t('不将有同目录原稿的 *.zh-CN.md 放入执行资源。不会限制宿主的文件访问。', 'Exclude paired *.zh-CN.md files from execution resources. Host file permissions are unchanged.')))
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
    input(t('子目录（可选）', 'Subdirectory (optional)'), 'subdir'),
    companionFields(source, set, t))
}

function releaseDraft(name = '', path = ''): Source {
  const id = 'source-' + crypto.getRandomValues(new Uint32Array(4)).join('-')
  return { id, name, path, versioned: true }
}

function releaseFields(source: Source, releases: string[] | undefined, registered: Source[],
    edit: (source: Source, releases?: string[]) => void, discover: () => void, t: Text) {
  const input = (label: string, key: 'name' | 'path') => h('label', { style: stack }, label,
    h('input', { style: control, 'aria-label': label, value: source[key], onChange: (event: ChangeEvent<HTMLInputElement>) => {
      const next = { ...source, [key]: event.target.value }
      delete next.subdir
      edit(next)
    } }))
  const stable = releases?.find(version => !version.includes('-'))
  const known = new Set(registered.map(item => item.subdir))
  return h('div', { style: stack }, input(t('家族名称', 'Family name'), 'name'), input(t('发行父目录', 'Release parent directory'), 'path'),
    hint(t('仅查找直属版本目录，例如 v1.2.0 或 v2.0.0-rc.1。不会自动登记或升级。', 'Only direct release directories such as v1.2.0 or v2.0.0-rc.1 are listed. Nothing is registered or upgraded automatically.')),
    action(t('发现版本', 'Discover releases'), discover, !source.name.trim() || !source.path.trim()),
    releases && hint(stable ? t('最新稳定版：', 'Latest stable release: ') + stable : t('未发现稳定版。', 'No stable release found.')),
    releases && choose(t('发行版本', 'Release version'), source.subdir ?? '', [[ '', t('请选择版本', 'Choose a version') ],
      ...releases.map((version): [string, string] => [version, version + (known.has(version) ? t(' · 已在库或草稿中', ' · Already listed') : '')])], version => {
        const next = { ...source }
        if (version) next.subdir = version; else delete next.subdir
        edit(next, releases)
      }),
    companionFields(source, next => edit(next, releases), t))
}

type Scope = 'library' | 'global' | 'workspace'
type Destination = { scope: Scope; id?: string }
// A prepared source or conflict resolution can only change its own slice of the opening revision.
function scopedSettings(scope: Scope, saved: WorkflowSettings, draft: WorkflowSettings): WorkflowSettings {
  const { library, binding } = saved
  if (scope === 'workspace') return { library, binding: draft.binding }
  if (scope === 'global') return { library: { ...library, fallback: draft.library.fallback }, binding }
  return { library: { ...library, sources: draft.library.sources }, binding }
}

function disambiguate(rows: [string, string][]): Map<string, string> {
  const counts = new Map<string, number>()
  for (const [, label] of rows) counts.set(label, (counts.get(label) ?? 0) + 1)
  const labels = new Map<string, string>(), seen = new Set<string>()
  for (const [id, label] of rows) {
    let text = label
    if (counts.get(label)! > 1) {
      text += ' · ' + (id.length > 12 ? id.slice(0, 4) + '…' + id.slice(-6) : id)
      if (seen.has(text)) text = label + ' · ' + id
    }
    seen.add(text); labels.set(id, text)
  }
  return labels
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
  const [scope, setScope] = useState<Scope>('workspace')
  const [destination, setDestination] = useState<Destination>()
  const [choosing, setChoosing] = useState(false)
  const [session, setSession] = useState('')
  const [editing, setEditing] = useState<Source>()
  const [releases, setReleases] = useState<string[]>()
  const [sample, setSample] = useState<Info>()
  const [confirming, confirm] = useState<PublicationConfirmation>()
  const [remove, setRemove] = useState<string>()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const serial = useRef(0)
  const { workspaceId } = workspace
  const target = workspace.sessionIds?.includes(session) ? session : ''
  const update = (value: WorkflowSettings) => { confirm(undefined); setDraft(value); setPreview(undefined); setChoosing(false); setError(''); setNotice(''); setRemove(undefined) }
  const edit = (source?: Source, candidates?: string[]) => {
    serial.current++; setPending(false); setReleases(candidates)
    setEditing(source); setSample(undefined); setError(''); setNotice(''); setRemove(undefined)
  }
  // Opening revisions belong to the saved draft. Neither preview nor a failed CAS advances them.
  async function request(action: WorkflowRequest['action'], options: { source?: Source; target?: string; next?: Destination; publication?: PublicationCommand } = {}) {
    const generation = ++serial.current
    const sessionId = options.target ?? target
    const { source } = options
    const input: WorkflowRequest = { workspaceId, action, ...(sessionId ? { sessionId } : {}) }
    if (action === 'discover' && source) input.source = { id: 'discover', name: source.name, path: source.path }
    if (action === 'preview' || action === 'save') {
      input.scope = scope
      if (source) input.source = source
      else if (draft && saved) input.settings = scopedSettings(scope, saved, draft)
    }
    if (action === 'publication' && saved) Object.assign(input, options.publication, { revision: saved.revision })
    if (action === 'authoring' && saved) { input.revision = saved.revision; input.enabled = !saved.authoringEnabled }
    confirm(undefined)
    if (action === 'save' && saved) input.revision = saved.revision
    if (action === 'switch' && saved) input.revision = saved.revision
    if (saved?.preview) { const { preview: _, ...withoutCandidate } = saved; setSaved(withoutCandidate) }
    setPending(true); setError(''); setNotice(''); setRemove(undefined)
    if (action === 'preview') { if (source) setSample(undefined); else { setPreview(undefined); setChoosing(false) } }
    try {
      const result = await remote.workflows(input)
      if (generation !== serial.current) return
      if (!result.ok) throw result.error
      const view = result.value
      if (action === 'discover') {
        if (view.errors.length || !view.releases?.length) throw new Error(view.errors.join(' · ') || t('未发现版本，请核对父目录。', 'No releases found. Check the parent directory.'))
        setReleases(view.releases)
        return
      }
      if (action === 'preview') {
        if (source) {
          if (!view.preview) throw new Error(view.errors.join(' · ') || t('无法预览来源', 'Source preview unavailable'))
          if (source.versioned && (view.errors.length || view.preview.id !== source.id)) throw new Error(view.errors.join(' · ') || t('版本预览不匹配，请重试。', 'Release preview mismatch. Try again.'))
          setSample(view.preview)
        } else setPreview(view)
      } else {
        setSaved(view); update({ library: view.library, binding: view.binding }); setSession(sessionId)
        if (action === 'publication' && options.publication?.operation === 'preview' && !view.preview && !view.errors.length) setError(t('无法预览来源', 'Source preview unavailable'))
        if (action === 'authoring') setNotice(t('已保存本工作区的创作助手设置。', 'Authoring assistant setting saved for this workspace.'))
        else if (action === 'save' || (action !== 'publication' && action !== 'read' && !view.errors.length)) setNotice(action === 'save' ? t('工作流设置已保存。', 'Workflow settings saved.') : action === 'switch' ? t('已更新会话绑定。', 'Session binding updated.') : t('已刷新。', 'Refreshed.'))
        if (options.next) move(options.next)
      }
    } catch (reason) {
      const prefix = action === 'save' ? t('未确认保存，草稿已保留。', 'Save not confirmed. Draft retained. ') :
        action === 'authoring' ? t('未确认保存创作助手设置，请重新读取核对。', 'Authoring setting not confirmed. Reload to verify. ') : ''
      if (generation === serial.current) setError(prefix + (reason instanceof Error ? reason.message : String(reason)))
    } finally { if (generation === serial.current) setPending(false) }
  }
  useEffect(() => { edit(); void request('read'); return () => { serial.current++ } }, [remote, workspaceId])
  const dirty = !!draft && !!saved && (saved.library !== draft.library || saved.binding !== draft.binding)
  const lock = dirty || !!editing || !!remove
  useEffect(() => { mark(dirty || !!editing); return () => mark(false) }, [dirty, editing, mark])
  const scopes = { library: t('工作流库', 'Workflow library'), global: t('全局默认', 'Global default'), workspace: t('工作区配置', 'Workspace settings') }
  const labels = disambiguate(workspaces.map(item => [item.workspaceId, item.label]))
  const sessions = disambiguate((workspace.sessionIds ?? []).map(id => [id, workspace.sessionTitles && Object.hasOwn(workspace.sessionTitles, id) ? workspace.sessionTitles[id]?.trim() || id : id]))
  const global = scope === 'global'
  function move(next: Destination) {
    confirm(undefined); setDestination(undefined); setScope(next.scope); setPreview(undefined); setChoosing(false)
    if (next.id) select(next.id)
  }
  function navigate(next: Destination) {
    if (lock) setDestination(next)
    else { setError(''); setNotice(''); move(next) }
  }
  const heading = h('div', { style: stack },
    h('div', { role: 'group', 'aria-label': t('配置范围', 'Configuration scope'), style: row },
      h('strong', null, t('配置范围', 'Configuration scope')),
      (['library', 'global', 'workspace'] as const).map(key => h('button', { key, type: 'button', 'aria-pressed': key === scope,
        disabled: !saved || pending || !!destination, onClick: () => { if (scope !== key) navigate({ scope: key }) },
        style: { ...control, cursor: 'pointer', ...(key === scope ? { fontWeight: 600, borderColor: 'var(--dsw-alias-state-business-primary)', boxShadow: 'inset 0 -2px var(--dsw-alias-state-business-primary)' } : {}) } }, scopes[key]))),
    scope === 'workspace' && choose(t('目标工作区', 'Workspace'), workspaceId, workspaces.map(item => [item.workspaceId, labels.get(item.workspaceId)! + (item.verified ? '' : t('（未核验）', ' (unverified)'))]), id => navigate({ scope, id }), !!destination),
    h('details', null, h('summary', { style: summary }, t('核验工作区：', 'Verification workspace: '), labels.get(workspaceId), workspace.verified ? t(' · 已核验', ' · Verified') : t(' · 未核验', ' · Unverified')), hint(workspaceId), target && hint(t('用于检查宿主同名项的会话：', 'Session for host name checks: ') + target)))
  const feedback = () => h('div', { role: 'status' }, pending ? h('progress', { 'aria-label': t('处理中', 'Working') }) : error ? problem(error) : notice)
  if (!draft || !saved) return h('div', { style: stack }, heading, feedback(), action(t('重新读取', 'Retry'), () => request('read'), pending))
  const { library, binding } = draft
  const primary = binding ?? library.fallback
  const builtIn = t('内置', 'Built-in')
  const options: [string, string][] = [['matt', 'Matt Pocock · ' + builtIn]]
  if (!library.sources.some(source => source.id === SUPERPOWERS_ID)) options.push([SUPERPOWERS_ID, 'Superpowers · ' + builtIn])
  const families = new Map<string, Source[]>()
  for (const source of library.sources) {
    if (!source.versioned) { options.push([source.id, source.name + ' · ' + source.id]); continue }
    const versions = families.get(source.path) ?? []
    versions.push(source); families.set(source.path, versions)
  }
  const ordinary = options.slice()
  for (const versions of families.values()) {
    versions.sort((a, b) => compareVersions(b.subdir!, a.subdir!))
    for (const source of versions) options.push([source.id, source.name + ' · ' + source.subdir + ' · ' + source.path])
  }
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
      const family = [...families.values()].find(versions => versions.some(source => source.id === id))
      change({ primary: id, extras: value.extras.filter(item => item !== id && !family?.some(source => source.id === item)), winners: {},
        ...(id === 'local' ? { local: { id, name: workspace.label, path: '' } } : {}) })
    }),
    value.local && value.primary === 'local' ? h('div', { style: stack }, hint(t('使用 Host 绝对路径或相对于本工作区的路径。不会登记到全局库。', 'Use a Host absolute path or a path relative to this workspace. Not added to the library.')),
      sourceFields(value.local, local => change({ ...value, local }), t)) : null,
    value.primary && options.some(([id]) => id !== value.primary) ? h('fieldset', { style: box }, h('legend', null, t('附加包 · 仅补充 Skills', 'Additional packs · Skills only')),
      ordinary.filter(([id]) => id !== value.primary).map(([id, title]) => h('label', { key: id, style: row },
        h('input', { type: 'checkbox', checked: value.extras.includes(id), onChange: (event: ChangeEvent<HTMLInputElement>) => change({ ...value, winners: {},
          extras: event.target.checked ? [...value.extras, id] : value.extras.filter(item => item !== id) }) }), title)),
      [...families].map(([path, versions]) => {
        if (versions.some(source => source.id === value.primary)) return null
        const selected = versions.find(source => value.extras.includes(source.id))?.id ?? ''
        const label = t('附加包版本：', 'Additional pack version: ') + versions[0]!.name + ' · ' + path
        return h('div', { key: 'release:' + path }, choose(label, selected, [['', t('不启用', 'Off')],
          ...versions.map((source): [string, string] => [source.id, name(source.id)])], id => {
          const extras = value.extras.filter(item => item !== selected)
          if (id) extras.splice(selected ? value.extras.indexOf(selected) : extras.length, 0, id)
          change({ ...value, extras, winners: {} })
        }))
      })) : null)
  }
  const visible = new Set(workspaces.filter(item => item.verified).map(item => item.workspaceId))
  const inherited = (saved.inheritingWorkspaceIds ?? []).filter(id => visible.has(id))
  const showNames = (ids: string[]) => ids.map(id => labels.get(id)).join(' · ') || '—'
  const inheritedText = t('可核验的继承工作区', 'Verified inheriting workspaces') + (saved.inheritingWorkspaceIds ? ` (${inherited.length}): ${showNames(inherited)}` : t('：未知', ': unknown'))
  const sessionNames = new Map<string, string>()
  for (const item of workspaces) if (item.verified) for (const id of item.sessionIds ?? []) {
    const title = item.sessionTitles && Object.hasOwn(item.sessionTitles, id) ? item.sessionTitles[id]?.trim() : ''
    sessionNames.set(id, labels.get(item.workspaceId) + ' / ' + (title || id))
  }
  const discover = (source: Source) => {
    const parent = { ...source }
    delete parent.subdir
    edit(parent)
    void request('discover', { source: parent })
  }
  const libraryRow = ([id, title]: [string, string]) => {
    const item = library.sources.find(source => source.id === id)
    const info = saved.sources.find(source => source.id === id)
    const usage = saved.usage && Object.hasOwn(saved.usage, id) ? saved.usage[id] ?? [] : []
    const direct = usage.filter(key => key.startsWith('workspace:')).map(key => key.slice(10))
    const owners = usage.filter(key => key.startsWith('session:')).map(key => key.slice(8))
    const viaDefault = library.fallback.primary === id || library.fallback.extras.includes(id)
    const sessionReference = item?.versioned && !!owners.length
    const referenced = viaDefault || binding?.primary === id || binding?.extras.includes(id) || !!direct.length || sessionReference
    const impact = h('div', { style: stack },
      hint(viaDefault ? t('用于全局默认 · ', 'Global default · ') + inheritedText : t('未用于全局默认', 'Not in global default')),
      hint(t('工作区直接引用：', 'Direct workspace references: ') + showNames(direct.filter(id => visible.has(id)))),
      hint(t('已有会话引用：', 'Existing session references: ') + (owners.map(id => sessionNames.get(id)).filter(Boolean).join(' · ') || '—')),
      (!saved.usage || direct.some(id => !visible.has(id)) || owners.some(id => !sessionNames.has(id))) && hint(t('部分关联无法核验，未显示标识。', 'Some bindings could not be verified. Identifiers are hidden.')))
    return h('div', { key: id, style: { ...stack, borderTop: border, paddingTop: 10 } }, h('div', { style: row }, h('strong', null, title),
      item?.versioned ? action(t('预览版本', 'Preview release'), () => { edit(item); void request('preview', { source: item }) }, !!editing || !!remove) :
        item && action(t('预览 / 编辑', 'Preview / edit'), () => edit(item), !!editing || !!remove),
      item && action(t('移除', 'Remove'), () => setRemove(id), !!editing || !!remove)),
      item && hint(t('本地 · ', 'Local · ') + location(item, t)),
      !item && hint(t('双语资料（相对插件目录）：', 'Bilingual reference (relative to the plugin directory): ')
        + (id === SUPERPOWERS_ID ? 'bilingual/superpowers/' : 'bilingual/mattpocock/')
        + t('。中文译稿不进入执行快照。', '. Chinese translations are excluded from execution snapshots.')),
      info && (!item || saved.library.sources.includes(item)) ? infoDetails(info) : hint(t('未载入此来源', 'Not loaded')),
      impact,
      remove === id ? h('div', { style: stack },
        problem(sessionReference ? t('已有会话仍引用该版本，不能移除。', 'This release is still bound to an existing session and cannot be removed.') :
          referenced ? t('请先更改引用它的默认或工作区绑定。', 'Change the default or workspace bindings that reference this source first.') :
          item?.versioned ? t('仅从库移除，不删除发行目录。', 'Remove from the library only. Release files are kept.') :
          t('保存后将停用引用它的会话绑定，不删除用户目录。', 'Saving disables affected session bindings without deleting files.')),
        h('div', { style: row }, action(t('确认移除', 'Confirm removal'), () => changeSources(library.sources.filter(source => source.id !== id)), referenced || !saved.usage), action(t('取消', 'Cancel'), () => setRemove(undefined)))) : null)
  }
  const libraryRows: ReactElement[] = ordinary.map(libraryRow)
  for (const [path, versions] of families) {
    const first = versions[0]!
    const stable = versions.find(source => !source.subdir!.includes('-'))
    libraryRows.push(h('section', { key: 'family:' + path, style: box, 'aria-label': first.name + ' · ' + path },
      h('strong', null, first.name + ' · ' + path),
      hint(stable ? t('已列出的最新稳定版：', 'Latest listed stable release: ') + stable.subdir : t('仅列出预发布版。', 'Only prereleases listed.')),
      action(t('重新发现版本', 'Rediscover releases'), () => discover(releaseDraft(first.name, path)), !!editing || !!remove),
      versions.map(source => libraryRow([source.id, name(source.id)]))))
  }
  const registered = editing?.versioned ? families.get(editing.path) ?? [] : []
  const duplicate = !existing && registered.some(source => source.subdir === editing?.subdir)
  const details = sample && editing && h('div', { style: stack }, infoDetails(sample),
    editing.versioned && releaseComparison(saved, editing, sample, t))
  const editor = editing?.versioned && existing ? h('div', { style: box },
    h('strong', null, name(editing.id)), hint(location(editing, t)), details, feedback(),
    action(t('关闭预览', 'Close preview'), () => edit())) : editing ? h('div', { style: box },
    hint(t('仅限 Host 绝对路径。若其他加载器也在加载该路径，Skills 可能重复。', 'Use an absolute Host path. Other loaders may already expose the same Skills.')),
    existing && problem(t('修改来源会影响上方列出的工作区和已绑定会话。', 'Changing this source affects workspaces and bound sessions listed above.')),
    !editing.versioned ? sourceFields(editing, edit, t) :
      releaseFields(editing, releases, registered, edit, () => discover(editing), t),
    duplicate && hint(t('此版本已列出，请从库中预览。', 'This release is already listed. Preview it from the library.')),
    details,
    h('div', { style: row }, action(t('预览来源', 'Preview source'), () => request('preview', { source: editing }), !editing.path.trim() || !editing.name.trim() || !!editing.versioned && (!editing.subdir || duplicate)),
      action(existing ? t('更新草稿', 'Update draft') : t('添加到草稿', 'Add to draft'), () => accept(editing), !sample), action(t('取消', 'Cancel'), () => edit())), feedback()) : null
  const shown = preview ?? saved
  const resolving = global ? library.fallback : primary
  const conflicts = Object.entries(shown.conflicts)
  const unresolved = conflicts.filter(([skill, ids]) => {
    const winner = resolving.winners[skill]
    return winner !== '@host' && (!winner || ids.includes('@host') || !ids.includes(winner))
  }).length
  const resolve = (skill: string, winner: string) => {
    const winners = { ...resolving.winners }
    if (winner) Object.defineProperty(winners, skill, { value: winner, enumerable: true }); else delete winners[skill]
    setBinding(global, { ...resolving, winners })
    // Keep every selector available, but hide stale validation and merged output until rechecked.
    setPreview(shown); setChoosing(true)
  }
  const savedBinding = global ? saved.library.fallback : saved.effective
  const resultTitle = preview ? (global ? t('全局默认预览', 'Global default preview') : t('工作区预览', 'Workspace preview')) : t('已保存的工作区配置', 'Saved workspace configuration')
  const authoringWarning = (view: WorkflowView) => view.authoringConflicts?.length
    ? problem(t('workflow-authoring 同名冲突，内置助手不会替换已有选择：', 'workflow-authoring name conflict. The built-in assistant will not override: ') +
      view.authoringConflicts.map(id => id === '@host' ? t('宿主或已排除项', 'Host or excluded Skill') : id === 'local' ? t('直接绑定目录', 'Bound directory') : name(id)).join(', '))
    : null
  const effective = group(resultTitle,
    preview && !choosing && authoringWarning(preview),
    hint(describe(shown.effective) + ' · ' + new Date(shown.refreshedAt).toLocaleString()),
    !choosing && shown.errors.length ? problem(t('校验未通过：', 'Validation failed: ') + shown.errors.join(' · ')) : null,
    !choosing && !!shown.lastGood?.length && h('div', { style: box }, h('strong', null, t('仍在使用上次有效快照', 'Still using last valid snapshot')),
      shown.lastGood.map(info => h('div', { key: info.id }, hint(info.name + ' · ' + info.revision), infoDetails(info)))),
    shown.sources.map(info => h('div', { key: info.id }, infoDetails(info))),
    !choosing && h('details', null, h('summary', { style: summary }, t('合并清单', 'Merged list'), ' · ', shown.skills.length, ' Skills'),
      h('ul', { style: { maxHeight: '35vh', overflowY: 'auto', paddingLeft: 20 } }, shown.skills.map(skill => h('li', { key: skill.name }, h('strong', null, skill.name), ' · ', name(skill.source), ' — ', skill.description)))),
    !global && !binding && (conflicts.length || Object.keys(resolving.winners).length) ? hint(t('继承的冲突选择仅可在全局默认中调整，或先改为独立配置。', 'Resolve inherited conflicts in Global default or customize this workspace first.')) :
    dirty && !preview ? hint(t('草稿已更改，重新预览以查看冲突。', 'Draft changed. Preview again to check conflicts.')) : h('div', { style: stack },
      conflicts.length > 0 && hint(global ? t('选择保留的来源。正在修改全局默认。', 'Choose which source to keep. Changes affect the global default.') : t('选择保留的来源。', 'Choose which source to keep.')),
      conflicts.length > 0 && hint(t('待解决：', 'Unresolved: ') + unresolved + ' / ' + conflicts.length),
      conflicts.map(([skill, ids]) => h('div', { key: skill }, ids.includes('@host') && hint(t('宿主优先，需排除插件项：', 'Host owns this name. Exclude: ') + ids.filter(id => id !== '@host').map(name).join(', ')), choose(skill, resolving.winners[skill] ?? '', [
        ['', t('选择来源', 'Choose source')], ...(ids.includes('@host') ? [] : ids).map((id): [string, string] => [id, name(id)]), ['@host', t('排除此 Skill', 'Exclude this Skill')],
      ], id => resolve(skill, id)))),
      choosing && action(t('重新校验组合', 'Recheck selection'), () => request('preview'), !!editing),
      Object.entries(resolving.winners).filter(([skill]) => !Object.hasOwn(shown.conflicts, skill)).map(([skill, winner]) => h('div', { key: skill, style: row }, skill, ' → ', winner === '@host' ? t('排除此 Skill', 'Exclude this Skill') : name(winner), action(t('重置选择', 'Reset choice'), () => resolve(skill, ''))))))
  const canSave = dirty && !editing && !remove && !choosing && !preview?.errors.length && !(preview && unresolved)
  const saveLabel = global ? t('保存全局默认', 'Save global default') : scope === 'library' ? t('保存工作流库', 'Save library') : t('保存工作区配置', 'Save workspace settings')
  const authoring = group(t('工作流创作助手', 'Workflow authoring assistant'),
    hint(t('内置 workflow-authoring 提供编写、检查和更新工作流的指导。无需启用主工作流，也无需绑定目录。', 'The built-in workflow-authoring Skill guides writing, checking and updating workflows. No primary workflow or directory binding is required.')),
    hint(t('开关仅在本工作区单独保存，不写入项目文件，也不授予写入、应用、推送或发版权限。', 'Saved separately for this workspace. This does not write project files or grant permission to write, apply, push or release.')),
    h('div', { style: row }, hint(saved.authoringEnabled ? t('已启用', 'Enabled') : t('已停用（默认）', 'Disabled (default)')),
      action(saved.authoringEnabled ? t('停用创作助手', 'Disable authoring assistant') : t('启用创作助手', 'Enable authoring assistant'), () => request('authoring'), lock)),
    lock && hint(t('请先保存或放弃绑定草稿，再切换创作助手。', 'Save or discard the binding draft before changing the assistant.')),
    authoringWarning(saved))
  const workspaceSection = group(t('工作区绑定', 'Workspace binding'),
    choose(t('绑定方式', 'Binding mode'), binding ? 'override' : 'inherit', [['inherit', t('继承全局', 'Inherit global default')], ['override', t('本工作区自定义', 'Customize workspace')]], mode => update({ library, binding: mode === 'inherit' ? null : library.fallback })),
    h('div', { style: row }, action(t('查看全局默认', 'View global default'), () => navigate({ scope: 'global' })),
      binding ? action(t('恢复继承', 'Restore inheritance'), () => update({ library, binding: null })) : action(t('改为独立配置', 'Customize workspace'), () => update({ library, binding: library.fallback }))),
      binding ? bindingFields(false, binding) : hint(describe(primary)),
      hint(t('关闭主工作流会移除附加包，不关闭创作助手或协作。启用仍受插件总开关控制。', 'Turning off the primary workflow clears extra packs, not the assistant or collaboration. The plugin master switch still applies.')),
      h('div', { style: row }, action(t('预览组合', 'Preview selection'), () => request('preview'), !!editing), action(t('手动刷新', 'Refresh sources'), () => request('refresh'), lock)))
  const librarySection = group(t('全局工作流库', 'Global library') + ' · ' + options.length,
    hint(t('登记不等于启用。请先保存来源，再到全局默认或工作区配置选择。仅展示可核验的关联。', 'Registration does not enable a source. Save it first, then choose it in Global default or Workspace settings. Only verified references are shown.')),
    ...libraryRows, editor ?? h('div', { style: row },
      action(t('添加本地来源', 'Add local source'), () => edit({ id: 'source-' + Date.now(), name: '', path: '' }), !!remove),
      action(t('添加版本目录', 'Add release directory'), () => edit(releaseDraft()), !!remove)))
  const globalSection = group(t('全局默认组合', 'Global selection'), hint(inheritedText),
    hint(t('保存后，继承全局的工作区将对新会话使用此组合；已有绑定不自动切换。', 'Inheriting workspaces use this selection for new sessions. Existing bindings stay unchanged.')),
    bindingFields(true, library.fallback), h('div', { style: row }, action(t('预览全局默认', 'Preview global default'), () => request('preview'))))
  const savedSession = target ? saved.session : undefined
  const sessionBlock = h('details', { style: box },
    h('summary', { style: summary }, t('已有会话的工作流', 'Existing session workflows'), target && ' · ' + sessions.get(target)),
    hint(t('已有会话保留原绑定，可在下方切换到工作区已保存的配置。', 'Existing sessions keep their binding. You can switch to the saved workspace settings below.')),
    choose(t('目标会话', 'Target session'), target, [['', t('选择会话', 'Choose session')], ...sessions], id => request('read', { target: id }), lock || !sessions.size),
      workspace.sessionIds === null ? hint(t('会话列表不完整，请重新打开设置。', 'Session list unavailable. Reopen settings to retry.')) : !workspace.sessionIds.length && hint(t('该工作区暂无会话。', 'No sessions in this workspace.')),
    target && hint(target), target && hint(t('工作区已保存：', 'Saved workspace: ') + describe(saved.effective)),
      target && (savedSession ? hint(describe(savedSession) + (JSON.stringify(savedSession) === JSON.stringify(saved.effective) ? t(' · 与工作区一致', ' · Matches workspace') : t(' · 与工作区不同', ' · Differs from workspace'))) : hint(t('尚无会话绑定', 'No session binding yet'))),
      hint(t('仅空闲时可切换，会影响所属主会话及共享绑定的子代理。斜杠菜单可能需要刷新页面。', 'Switch only when idle. This affects the owning session and agents sharing its binding. Reload the page if the slash menu is stale.')),
    target && saved.canSwitch === false && hint(t('暂时不可切换，请在空闲后重新读取。', 'Cannot switch yet. Reload when idle.')),
    target && action(t('切换到工作区配置', 'Adopt workspace settings'), () => request('switch'), lock || saved.canSwitch !== true))
  const scopeHint = global ? '' : saved.binding ? t('本工作区自定义 · ', 'Workspace override · ') : t('继承全局 · ', 'Inherited · ')
  const next = destination
  return h('fieldset', { disabled: pending, style: { ...stack, padding: '12px 0', border: 0, margin: 0 } },
    heading,
    next && group(t('有未保存的更改', 'Unsaved changes'),
      hint(t('即将前往：', 'Switching to: ') + (next.id ? labels.get(next.id) : scopes[next.scope])),
      scope === 'library' && hint(t('请先保存工作流库，再在组合中选择新来源。若仍在编辑，请取消切换后先预览并加入草稿。', 'Save the library before using a new source. If still editing, cancel navigation and preview the source before adding it to the draft.')),
      h('div', { style: row },
        action(t('保存并继续', 'Save and continue'), () => { setDestination(undefined); void request('save', { next }) }, !canSave, true),
        action(t('放弃并继续', 'Discard and continue'), () => { edit(); update({ library: saved.library, binding: saved.binding }); move(next) }),
        action(t('取消', 'Cancel'), () => setDestination(undefined)))),
    h('fieldset', { disabled: !!next, style: { ...stack, border: 0, padding: 0, margin: 0 } },
    hint(t('仅绑定可信目录。工作流可能向模型提供指令及文件；只有宿主可访问所选会话的代理时，才能检查宿主同名项。', 'Bind only trusted directories. Workflows may supply instructions and files to the model. Host name conflicts can only be checked when the selected session’s agent is available.')),
      scope !== 'library' && hint(t('首次绑定前，请先预览并核对内容。首次绑定会建立生效快照，之后仍可继续创作；解除绑定不会删除文件。', 'Check the preview before binding. The first binding creates the active snapshot. You can keep editing, and unbinding does not delete files.')),
      scope !== 'library' && hint(t('已保存：', 'Saved: ') + scopeHint + describe(savedBinding)),
      dirty && scope !== 'library' && hint(t('未保存的草稿：', 'Unsaved draft: ') + describe(resolving)),
      scope === 'workspace' && authoring,
      scope === 'library' ? librarySection : global ? globalSection : workspaceSection,
      scope === 'workspace' && !lock && publicationControls(saved, target, t, publication => request('publication', { publication }), confirming, confirm),
      (scope === 'workspace' || (global && !!preview)) && effective,
      h('div', { style: row }, action(saveLabel, () => request('save'), !canSave, true),
        action(dirty ? t('放弃草稿并重读', 'Discard and reload') : t('重新读取', 'Reload'), () => request('read'), !!editing || !!remove),
        hint(t('修订 ', 'Revision ') + saved.revision + (dirty ? t(' · 未保存', ' · Unsaved') : ''))),
      !editing && feedback(),
      scope === 'workspace' && sessionBlock))
}
