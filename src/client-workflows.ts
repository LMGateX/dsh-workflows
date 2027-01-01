import { createElement as h, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { ChangeEvent, ReactElement, ReactNode } from 'react'
import type { ControlsRemote, DeliveryConnection, WorkflowLocale, WorkspaceChoice } from './client.js'
import { useSettingsConnection } from './client-delivery-settings.js'
import { moveInNavigation, workspaceTitles } from './client-settings-navigation.js'
import { waitForAbort } from './controls/read-wait.js'
import { parseAuthoringView, type AuthoringRequest, type AuthoringView } from './controls/remote-contract.js'
import { SUPERPOWERS_ID } from './workflows/types.js'
import { compareVersions, isVersion } from './workflows/versions.js'
import type { Binding, Info, SessionRelease, Operation, Source, WorkflowRequest, WorkflowSettings, WorkflowView } from './workflows/types.js'

const border = '1px solid var(--dsw-alias-border-l2)'
const stack = { display: 'grid', gap: '12px', minWidth: 0 }
const row = { display: 'flex', alignItems: 'center', flexWrap: 'wrap' as const, gap: '8px 12px', minWidth: 0 }
const box = { ...stack, padding: '14px 16px', border, borderRadius: 12, margin: 0 }
const control = { fontFamily: 'inherit', fontSize: 'inherit', lineHeight: 'inherit', color: 'var(--dsw-alias-label-primary)', background: 'var(--dsw-alias-bg-base)', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--dsw-alias-border-l2)', borderRadius: 8, minHeight: 36, padding: '6px 10px', maxWidth: '100%', minWidth: 0, boxSizing: 'border-box' as const }
const muted = { color: 'var(--dsw-alias-label-secondary)', fontSize: 13, margin: 0 }
const summary = { cursor: 'pointer', fontWeight: 600, padding: '6px 0' }
const action = (label: string, onClick: () => void, disabled = false, primary = false) => h('button', { type: 'button', disabled, style: { ...control, ...(primary ? { fontWeight: 600, borderColor: 'var(--dsw-alias-state-business-primary)', background: 'color-mix(in srgb, var(--dsw-alias-state-business-primary) 22%, var(--dsw-alias-bg-base))' } : {}), cursor: disabled ? 'default' : 'pointer', opacity: disabled ? .55 : 1 }, onClick }, label)
const hint = (text: string) => h('p', { style: muted }, text)
const problem = (text: string) => h('div', { role: 'alert', style: { borderLeft: '3px solid var(--dsw-alias-state-warn-label)', paddingLeft: 10, whiteSpace: 'pre-wrap' } }, text)
const segment = { ...stack, gap: '8px', borderTop: border, padding: '14px 0 0' }
const group = (title: string, ...children: ReactNode[]) => h('section', { 'aria-label': title, style: segment },
  h('h4', { style: { margin: 0 } }, title), ...children)
const secondary = (title: string, caption: string, ...children: ReactNode[]) => h('details', { 'aria-label': title, style: { borderTop: border } },
  h('summary', { style: summary }, title, h('span', { style: { ...muted, fontWeight: 400 } }, ' · ', caption)),
  h('div', { style: stack }, ...children))
const choose = (label: string, value: string, items: [string, string][], change: (id: string) => void, disabled = false) =>
  h('label', { style: row }, label, h('select', { 'aria-label': label, value, disabled, style: control, onChange: (e: ChangeEvent<HTMLSelectElement>) => change(e.target.value) },
    items.map(([id, text]) => h('option', { key: id, value: id }, text))))

type Text = (zh: string, en: string) => string
type PanelProps = DeliveryConnection & { visible: boolean; remote: ControlsRemote; workspaces: readonly WorkspaceChoice[]; locale: WorkflowLocale | undefined }
const empty = (): Binding => ({ primary: null, extras: [], winners: {} })
const location = (source: Source, t: Text) => [source.path, source.git ? 'Git: ' + source.git.branch : source.branch ? 'Git: ' + source.branch : t('工作目录', 'Working tree'), source.subdir, companionPolicy(!!source.hideCompanions, t)].filter(Boolean).join(' · ')
function companionPolicy(hide: boolean, t: Text) {
  return hide ? t('中文伴生稿：排除配对稿', 'Chinese companions: exclude paired drafts') : t('中文伴生稿：保留配对稿', 'Chinese companions: keep paired drafts')
}
function companionChanges(versions: Source[], target: boolean, t: Text) {
  const label = (hide: boolean) => hide ? t('排除配对稿', 'Exclude paired drafts') : t('保留配对稿', 'Keep paired drafts')
  const count = versions.filter(item => !!item.hideCompanions !== target).length
  return h('div', { style: stack },
    h('strong', { 'aria-live': 'polite' }, t(`共 ${versions.length} 个版本，实际修改 ${count} 个`, `${count} of ${versions.length} registered releases will change`)),
    h('ul', { 'aria-label': t('伴生稿策略变更清单', 'Companion policy changes'),
      style: { ...stack, maxHeight: '30vh', overflowY: 'auto', listStyle: 'none', padding: 0, margin: 0 } },
      versions.map(item => {
        const current = !!item.hideCompanions
        const changed = current !== target
        return h('li', { key: item.id, style: { ...row, overflowWrap: 'anywhere', ...(changed ? {} : muted) } },
          h('strong', null, item.subdir), h('span', null, changed ? `${label(current)} → ${label(target)}` : label(current)),
          h('span', null, changed ? t('将修改', 'Will change') : t('无需修改', 'No change')))
      })),
    hint(t('仅修改标为「将修改」的版本。引用这些版本的工作区和会话（包括固定版本的会话）将使用新策略，运行中的任务不会中途切换。后续版本继承此策略。',
      'Only releases marked “Will change” are updated. Linked workspaces and sessions, including pinned sessions, use the new policy. Running tasks keep their snapshot. Future releases inherit this policy.')))
}

// Remote failures can arrive as wrapped strings or serialized { message } objects.
function companionFailure(message: string, t: Text) {
  const match = /CompanionPolicy:([a-z]+):([A-Za-z0-9.-]*)/.exec(message)
  const legacy = /(v[0-9A-Za-z.-]+): (resolve active edits, holds or manual publication|pending changes)/.exec(message)
  const version = match?.[2] ?? legacy?.[1]
  const prefix = isVersion(version) ? version + t('：', ': ') : ''
  const legacyCode = legacy?.[2] === 'pending changes' ? 'pending' : legacy && 'protected'
  const code = match?.[1] ?? legacyCode
  switch (code) {
    case 'edit': return prefix + t('正在编辑。请先与编辑者确认，完成编辑并应用后再重试。', 'This release is being edited. Coordinate with the editor to finish and apply the edit, then retry.')
    case 'hold': return prefix + t('更新已暂停。请先核对暂停原因，确认可以发布并应用后再重试。', 'Updates are on hold. Review the hold and apply only when publication is approved, then retry.')
    case 'manual': return prefix + t('当前手动发布状态下无法安全调整策略。请先核对发布方式和已发布快照，再重试。', 'Manual publication prevents a safe change. Check the publication mode and published snapshot before retrying.')
    case 'pending': return prefix + t('存在未发布的变更。请先核对并处理这些变更，再重试。', 'There are unpublished changes. Review and resolve them before retrying.')
    case 'restore': return prefix + t('无法核对含译稿的已发布完整快照。请先确认该版本的已发布资源完整，再重试保留配对稿。', 'Cannot verify a complete published snapshot with translations. Check the published resources before retrying this change.')
    case 'invalid': return prefix
      ? prefix + t('执行资源校验失败。请取消后预览该版本，核对资源及正文引用。', 'Execution resources failed validation. Cancel and preview the release to check its resources and links.')
      : t('无法校验工作流。请取消后重新读取，核对所选版本。', 'Cannot validate this workflow. Cancel, reload and check the selected release.')
    case 'conflict': return prefix + t('发布状态已变更或目标策略存在不同的发布记录。请取消后重新读取，核对发布状态再重试。', 'Publication state changed or the target policy has a different publication record. Cancel, reload and check publication status before retrying.')
    case 'protected': return prefix + t('发布保护阻止了变更。请检查是否正在编辑、已暂停更新或使用手动发布。', 'Publication protection blocked this change. Check for an active edit, hold or manual publication.')
  }
  if (code === 'stale' || /Workflow settings changed|reload workflow settings/i.test(message)) {
    return prefix + t('工作流设置已变更。请取消后点「重新读取」，核对版本后再重试。', 'Workflow settings changed. Cancel and select Reload, then review the releases before retrying.')
  }
  return t('请取消后重新读取，核对策略是否已保存。', 'Cancel and reload to verify whether the policy was saved.')
}
function companionStats(info: Pick<Info, 'companions'>, t: Text) {
  if (!info.companions) return hint(t('中文伴生稿：暂无统计，请重新预览来源。', 'Chinese companion counts unavailable. Preview the source again.'))
  const { paired, excluded } = info.companions
  return hint(t(`中文伴生稿：检测到 ${paired} 个配对稿 · 排除 ${excluded} 个 · 保留 ${paired - excluded} 个`,
    `Chinese companions: ${paired} paired · ${excluded} excluded · ${paired - excluded} kept`))
}
function infoDetails(info: Info | SessionRelease, t: Text) {
  const evidence = info.releaseEvidence
  return h('details', null, h('summary', { style: summary }, info.name, info.releaseVersion && ' · ' + info.releaseVersion, ' · ', info.skills.length, ' Skills'),
    evidence && hint(evidence.sourceKind === 'git' ? t('发行来源：Git', 'Release source: Git')
      : t('发行来源：本地目录', 'Release source: Local directory')),
    info.releaseVersion && (evidence?.status === 'verified' && evidence.manifestSha256
      ? hint(t('发行清单匹配（不代表已签名）', 'Release manifest matches (not proof of signature)'))
      : hint(t('发行清单未核实', 'Release manifest not verified'))),
    evidence?.status === 'verified' && evidence.manifestSha256 && hint('SHA256SUMS · SHA-256: ' + evidence.manifestSha256),
    info.sourceCommit && hint('Git: ' + info.sourceCommit), hint(t('执行快照：', 'Execution revision: ') + info.revision),
    h('ul', { style: { maxHeight: '35vh', overflowY: 'auto', paddingLeft: 20 } }, info.skills.map(skill =>
      typeof skill === 'string' ? h('li', { key: skill }, skill)
        : h('li', { key: skill.name }, h('strong', null, skill.name), ' · ', skill.description))))
}

function releaseComparison(saved: WorkflowView, source: Source, preview: Info, t: Text) {
  const active = saved.sources.find(item => saved.library.sources.some(row =>
    row.id === item.id && row.versioned && familyKey(row) === familyKey(source) && row.subdir !== source.subdir))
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
  confirming: PublicationConfirmation | undefined, confirm: (next?: PublicationConfirmation) => void, limited: boolean) {
  const entries = Object.entries(saved.publications ?? {})
  if (!entries.length) return null
  const states = { active: t('已生效', 'Active'), pending: t('有待应用的变更', 'Changes pending'),
    editing: t('编辑中，已暂停更新', 'Editing · updates paused'), held: t('已暂停，等待确认', 'Held for confirmation'), failed: t('校验失败', 'Validation failed') }
  const changes = entries.filter(([, item]) => item.state !== 'active').length
  return secondary(t('来源更新', 'Source updates'), t(`${entries.length} 个来源 · ${changes} 个非生效状态`, `${entries.length} sources · ${changes} not active`),
    limited ? hint(t('这里只列出已有的编辑保护。要刷新工作区来源，请先清空目标会话。', 'Only existing edit protections are listed here. Clear the target session to refresh workspace sources.'))
      : hint(t('自动模式等待变更稳定；手动刷新会立即检查并应用未暂停的自动来源。手动模式需单独应用。运行中的任务保留原快照。', 'Automatic updates wait for changes to settle. Refresh sources can apply unpaused automatic sources immediately. Apply manual sources individually. Running tasks keep their snapshot.')),
    !target && hint(t('如要开始或接管编辑，请先在「已有会话的工作流」选择目标会话。', 'To begin or take over an edit, select a target session under Existing session workflows.')),
    ...entries.map(([sourceId, publication]) => {
      const source = sourceId === 'local' ? saved.effective.local ?? (saved.binding ?? saved.library.fallback).local
        : saved.library.sources.find(item => item.id === sourceId)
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
        saved.preview?.id === sourceId && group(t('候选版本（仅预览）', 'Candidate (preview only)'), companionStats(saved.preview, t), infoDetails(saved.preview, t)))
    }))
}

function companionFields(source: Source, set: (value: Source) => void, t: Text) {
  return h('div', { style: stack },
    h('label', { style: row }, h('input', { type: 'checkbox', checked: !!source.hideCompanions,
      onChange: (event: ChangeEvent<HTMLInputElement>) => set({ ...source, hideCompanions: event.target.checked })
    }), t('从执行资源中排除中文伴生稿（推荐）', 'Exclude Chinese companions from execution resources (recommended)')),
    hint(t('只排除同目录有对应原稿的 *.zh-CN.md。未配对文件保留，不删除原文件，不限制宿主访问。',
      'Only *.zh-CN.md files paired with an original in the same folder are excluded. Unpaired files stay. Files and host access are unchanged.')),
    !source.hideCompanions && hint(t('配对稿将保留在执行资源中，不会注册为额外的 Skill。', 'Paired drafts remain available as resources, not additional Skills.')))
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

type Inspection = NonNullable<WorkflowView['inspection']>
const libraryPageSize = 10
const familyKey = (source: Source) => JSON.stringify([source.path, source.git?.branch])
const newestStable = (versions: Source[]) => versions.find(item => !item.subdir!.includes('-'))
const byRelease = (a: Source, b: Source) => compareVersions(b.subdir!, a.subdir!)
const draftSource = (): Source => ({ id: 'source-' + crypto.getRandomValues(new Uint32Array(4)).join('-'), name: '', path: '', versioned: true, hideCompanions: true })
const branchLabel = (source: Source, t: Text) => source.git ? 'Git · ' + source.git.branch : t('本地目录', 'Local directory')

function releaseFields(source: Source, edit: (value: Source) => void, t: Text) {
  const input = (label: string, key: 'name' | 'path' | 'branch') => h('label', { style: stack }, label,
    h('input', { style: control, 'aria-label': label, value: source[key] ?? '', onChange: (event: ChangeEvent<HTMLInputElement>) => edit({ ...source, [key]: event.target.value }) }))
  const mode = source.branch === undefined ? 'auto' : source.branch === '-' ? 'disk' : 'git'
  return h('div', { style: stack },
    hint(t('输入工作流根目录、发行父目录或某个版本目录。只在本机读取，不拉取远端。', 'Enter the workflow root, release parent or a version directory. Local reads only; no remote fetch.')),
    input(t('工作流目录', 'Workflow directory'), 'path'), input(t('显示名称（可选）', 'Display name (optional)'), 'name'),
    choose(t('版本来源', 'Release source'), mode, [['auto', t('自动识别 Git', 'Detect Git')], ['git', t('指定本地分支', 'Local branch')], ['disk', t('仅本地目录', 'Local directory only')]], value => {
      const next = { ...source }
      if (value === 'auto') delete next.branch; else next.branch = value === 'disk' ? '-' : ''
      edit(next)
    }), mode === 'git' && input(t('发行分支', 'Release branch'), 'branch'))
}

// Following is attached to selected IDs, never to a detached version or another family.
function selectRelease(value: Binding, previous: string, id: string, follow: boolean): Binding {
  const next = { ...value }
  if (previous !== id) {
    next.winners = {}
    if (previous && previous === value.primary) next.primary = id
    else {
      next.extras = value.extras.filter(item => item !== previous)
      if (id) next.extras.splice(previous ? value.extras.indexOf(previous) : next.extras.length, 0, id)
    }
  }
  const ids = value.follow?.filter(item => item !== previous) ?? []
  if (follow) ids.push(id)
  if (ids.length) next.follow = ids; else delete next.follow
  return next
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

// An exact Session status is not a workspace reservation. In particular a positive
// check must not survive an A → B → A switch, a reconnect or a replacement Host.
export function useAuthoringStatus(remote: ControlsRemote, sessionId: string, epoch: number, targetRead?: number) {
  const query = useMemo(() => ({ sessionId, remote }), [sessionId, remote, epoch, targetRead])
  const [answer, setAnswer] = useState<{ query: typeof query; active: boolean }>()
  useEffect(() => {
    if (!query.sessionId || typeof query.remote.authoringSession !== 'function') return
    const lifetime = new AbortController()
    // Workspace registration can lag the first dock render. Retry only an
    // unconfirmed read; never poll a verified seat or replay a write.
    const delays = [500, 2_000]
    let retry: ReturnType<typeof setTimeout> | undefined
    async function check(attempt: number) {
      const signal = AbortSignal.any([lifetime.signal, AbortSignal.timeout(10_000)])
      try {
        const result = await waitForAbort(signal, () => query.remote.authoringSession({ action: 'status', sessionId: query.sessionId }))
        if (!signal.aborted && result.ok === true && typeof result.value?.active === 'boolean') {
          setAnswer({ query, active: result.value.active })
          return
        }
      } catch { /* Unverified means no badge. */ }
      if (!lifetime.signal.aborted && attempt < delays.length) retry = setTimeout(() => void check(attempt + 1), delays[attempt])
    }
    void check(0)
    return () => { lifetime.abort(); clearTimeout(retry) }
  }, [query])
  return answer?.query === query ? answer.active : undefined
}

type Designation = { view: AuthoringView } | 'checking' | 'saving' | 'failed' | 'changed' | 'disabled'
type DesignationRequest = Exclude<AuthoringRequest, { action: 'status' }>
function AuthoringDesignation({ remote, workspace, label, t }: { remote: ControlsRemote; workspace: WorkspaceChoice; label: string; t: Text }) {
  const { workspaceId } = workspace
  const [state, setState] = useState<Designation>('checking')
  const active = useRef<AbortController | null>(null)
  // A lost acknowledgement is not permission to replay. Only a new read can
  // restore the buttons; retain neither a stale reservation nor the last ID.
  async function send(request: DesignationRequest) {
    if (active.current) return
    const lifetime = new AbortController()
    active.current = lifetime
    setState(request.action === 'read' ? 'checking' : 'saving')
    try {
      const signal = AbortSignal.any([lifetime.signal, AbortSignal.timeout(10_000)])
      const result = await waitForAbort(signal, () => remote.authoringSession(request))
      if (result.ok !== true) throw result.error
      const view = parseAuthoringView(result.value)
      if (view.active !== undefined || request.action !== 'read' && view.revision <= request.revision) throw new Error('Unconfirmed workspace designation')
      if (!lifetime.signal.aborted) setState({ view })
    } catch (error) {
      if (lifetime.signal.aborted) return
      // DSH wraps ordinary Host errors as gateway/internal and preserves only the message.
      const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined
      const message = error && typeof error === 'object' && 'message' in error ? error.message : undefined
      if (code === 'revision-conflict' || message === 'authoring selection changed' || message === 'reread the current authoring selection') setState('changed')
      else if (code === 'feature-disabled' || message === 'enable Workflows in this workspace before arming') setState('disabled')
      else setState('failed')
    } finally { if (active.current === lifetime) active.current = null }
  }
  useLayoutEffect(() => {
    void send({ action: 'read', workspaceId })
    return () => { active.current?.abort(); active.current = null }
  }, [remote, workspaceId])
  const view = typeof state === 'object' ? state.view : null
  const busy = state === 'checking' || state === 'saving'
  const last = view?.lastSessionId
  const title = last && workspace.sessionTitles && Object.hasOwn(workspace.sessionTitles, last) ? workspace.sessionTitles[last] : undefined
  const button = (label: string, request: DesignationRequest) => h('button', { type: 'button', style: { ...control, cursor: busy ? 'default' : 'pointer' },
    disabled: busy, 'data-authoring-action': request.action, onClick: () => send(request) }, label)
  function status() {
    if (busy) return h('progress', { 'aria-label': state === 'saving' ? t('正在保存指定', 'Saving designation') : t('正在核对指定', 'Checking designation') })
    if (state === 'changed') return t('指定状态已变更，请重新核对。', 'The designation changed. Check again.')
    if (state === 'disabled') return t('创作会话不可用，请检查本工作区插件总开关后重新核对。', 'Authoring is unavailable. Check the workspace plugin switch, then check again.')
    if (!view) return t('结果待核。请检查连接和权限，重新核对指定状态。', 'Result unconfirmed. Check your connection and access, then check the designation again.')
    if (view.uncertain) return h('strong', null, t('无法核实新建顺序；本次指定暂停。请核对后取消，再重新指定。',
      'Creation order could not be verified. This designation is paused. Check the sessions, cancel, then designate again.'))
    return h('strong', null, view.pending
      ? t('等待下一个新顶级会话（仅一次）', 'Waiting for the next new top-level session (once)')
      : t('未指定 · 后续新会话为普通模式', 'Not designated · New sessions will start normally'))
  }
  return h('div', { style: { ...stack, gap: 8 } },
    h('div', { role: 'status' }, h('bdi', null, label), ' · ', status(),
      last && h('div', { 'data-authoring-last': '' }, t('上一次已确认的创作会话：', 'Last confirmed authoring session: '),
        title && h('bdi', null, title, ' · '), h('bdi', null, last))),
    h('div', { style: row },
      view && (view.pending ? button(t('取消指定', 'Cancel designation'), { action: 'cancel', workspaceId, revision: view.revision })
        : button(t('下一个新顶级会话用于创作（仅一次）', 'Use the next new top-level session for authoring (once)'), { action: 'arm', workspaceId, revision: view.revision })),
      button(t('核对指定状态', 'Check designation'), { action: 'read', workspaceId })))
}

export function WorkflowSettingsPanel({ workspaces, remote, locale, visible, deliveryGeneration }: PanelProps): ReactElement {
  useSyncExternalStore(fn => locale?.subscribe(fn) ?? (() => {}), () => locale?.getSnapshot().active)
  const t: Text = (zh, en) => locale?.resolveText({ zh, en }) ?? zh
  const [id, select] = useState('')
  const workspace = workspaces.find(item => item.workspaceId === id) ?? workspaces.find(item => item.verified) ?? workspaces[0]
  return h('section', { 'data-workflow-editor': '', 'aria-label': t('工作流与 Skills', 'Workflows & Skills') },
    workspace ? h(Editor, { key: workspace.workspaceId, workspace, workspaces, select, remote, visible, deliveryGeneration, t }) : hint(t('需要可用的工作区。', 'A workspace is required.')))
}

function Editor({ workspace, workspaces, remote, visible: panelVisible, deliveryGeneration, select, t }: Omit<PanelProps, 'locale'> & { workspace: WorkspaceChoice; select: (id: string) => void; t: Text }) {
  const [saved, setSaved] = useState<WorkflowView>()
  const [draft, setDraft] = useState<WorkflowSettings>()
  const [preview, setPreview] = useState<WorkflowView>()
  const [scope, setScope] = useState<Scope>('workspace')
  const [destination, setDestination] = useState<Destination>()
  const [choosing, setChoosing] = useState(false)
  const [session, setSession] = useState('')
  const [targetRead, setTargetRead] = useState<number>()
  const [filter, setFilter] = useState('')
  const [limit, setLimit] = useState(libraryPageSize)
  const [editing, setEditing] = useState<Source>()
  const [policyDraft, setPolicyDraft] = useState<Source>()
  const [inspection, setInspection] = useState<Inspection>()
  const [candidate, setCandidate] = useState('')
  const [sessionVersion, setSessionVersion] = useState('')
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
  const edit = (source?: Source) => {
    serial.current++; setPending(false); setInspection(undefined); setCandidate('')
    setPolicyDraft(undefined); setEditing(source); setSample(undefined); setError(''); setNotice(''); setRemove(undefined)
  }
  // Opening revisions belong to the saved draft. Neither preview nor a failed CAS advances them.
  async function request(action: WorkflowRequest['action'], options: { source?: Source; target?: string; next?: Destination; publication?: PublicationCommand; sources?: Source[]; mode?: 'pin' | 'follow'; versionId?: string } = {}) {
    const generation = ++serial.current
    const sessionId = options.target ?? target
    const { source } = options
    const input: WorkflowRequest = { workspaceId, action, ...(sessionId ? { sessionId } : {}) }
    if ((action === 'inspect' || action === 'subscribe') && source) {
      input.source = source
      if (action === 'inspect') { setInspection(undefined); setSample(undefined); setCandidate('') }
      else if (inspection && saved) { input.inspection = inspection; input.revision = saved.revision }
    }
    if (action === 'preview' || action === 'save') {
      input.scope = scope
      if (source) input.source = source
      else if (draft && saved) input.settings = scopedSettings(scope, saved, options.sources ? { ...draft, library: { ...draft.library, sources: options.sources } } : draft)
    }
    if (action === 'companions' && saved && policyDraft) {
      input.sourceId = policyDraft.id
      input.hideCompanions = !!policyDraft.hideCompanions
      input.revision = saved.revision
    }
    if (action === 'publication' && saved) Object.assign(input, options.publication, { revision: saved.revision })
    if (action === 'authoring' && saved) { input.revision = saved.revision; input.enabled = !saved.authoringEnabled }
    confirm(undefined)
    if (action === 'save' && saved) input.revision = saved.revision
    if (action === 'switch' && saved) {
      input.revision = saved.revision
      if (options.mode) input.mode = options.mode
      if (options.versionId) input.versionId = options.versionId
    }
    if (saved?.preview) { const { preview: _, ...withoutCandidate } = saved; setSaved(withoutCandidate) }
    // Keep the draft on a failed reload, but not its proof of Session access.
    if (action === 'read' || action === 'refresh') setTargetRead(undefined)
    setPending(true); setError(''); setNotice(''); setRemove(undefined)
    if (action === 'preview') { if (source) setSample(undefined); else { setPreview(undefined); setChoosing(false) } }
    try {
      const result = await remote.workflows(input)
      if (generation !== serial.current) return
      if (!result.ok) throw result.error
      const view = result.value
      if (action === 'inspect') {
        if (!view.inspection) throw new Error(view.errors.join(' · ') || t('未识别发行目录。', 'No release directory identified.'))
        setInspection(view.inspection)
        setCandidate((newestStable([...view.inspection.releases].sort(byRelease)) ?? view.inspection.releases[0])?.id ?? '')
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
        if (action === 'read' || action === 'refresh') setTargetRead(generation)
        setSessionVersion('')
        if (action === 'subscribe' || action === 'companions' || options.sources) edit()
        if (action === 'publication' && options.publication?.operation === 'preview' && !view.preview && !view.errors.length) setError(t('无法预览来源', 'Source preview unavailable'))
        if (action === 'authoring') setNotice(t('已保存本工作区的创作助手设置。', 'Authoring assistant setting saved for this workspace.'))
        else if (action === 'companions') setNotice(t('已保存整个工作流的伴生稿策略。', 'Companion policy saved for the whole workflow.'))
        else if (action === 'subscribe') setNotice(t('工作流已登记。请在工作区配置或全局默认中选择。', 'Workflow registered. Choose it in Workspace settings or Global default.'))
        else if (action === 'refresh' && limited && !view.errors.length) setNotice(t('已核对编辑保护，未刷新来源。', 'Edit protection checked. Sources were not refreshed.'))
        else if (action === 'save' || (action !== 'publication' && action !== 'read' && !view.errors.length)) setNotice(action === 'save' ? t('工作流设置已保存。', 'Workflow settings saved.') : action === 'switch' ? t('已更新会话绑定。', 'Session binding updated.') : t('已刷新。', 'Refreshed.'))
        if (options.next) move(options.next)
      }
    } catch (reason) {
      const message = reason && typeof reason === 'object' && 'message' in reason && typeof reason.message === 'string'
        ? reason.message : String(reason)
      const prefix = action === 'companions' ? t('未确认伴生稿策略变更。', 'Policy change not confirmed. ') :
        action === 'subscribe' ? t('未确认导入，请重新识别并核对。', 'Import not confirmed. Inspect again. ') : action === 'save' ? t('未确认保存，草稿已保留。', 'Save not confirmed. Draft retained. ') :
        action === 'authoring' ? t('未确认保存创作助手设置，请重新读取核对。', 'Authoring setting not confirmed. Reload to verify. ') : ''
      if (generation === serial.current) setError(prefix + (action === 'companions' ? companionFailure(message, t) : message))
    } finally { if (generation === serial.current) setPending(false) }
  }
  useEffect(() => { edit(); void request('read'); return () => { serial.current++ } }, [remote, workspaceId])
  const dirty = !!draft && !!saved && (saved.library !== draft.library || saved.binding !== draft.binding)
  const unsaved = dirty || !!editing || !!policyDraft
  const lock = unsaved || !!remove
  const scopes = { library: t('工作流库', 'Workflow library'), global: t('全局默认', 'Global default'), workspace: t('工作区配置', 'Workspace settings') }
  const title = workspaceTitles(workspaces)
  const labels = new Map(workspaces.map(item => [item.workspaceId, title(item)]))
  const sessions = disambiguate((workspace.sessionIds ?? []).map(id => [id, workspace.sessionTitles && Object.hasOwn(workspace.sessionTitles, id) ? workspace.sessionTitles[id]?.trim() || id : id]))
  const global = scope === 'global'
  const { online, epoch } = useSettingsConnection(deliveryGeneration)
  const showDesignation = panelVisible && scope === 'workspace' && !destination
  // A read for an isolated target can omit the effective selection while still
  // returning the saved workspace binding. Never infer its mode from that omission.
  const emptyTarget = !!target && saved?.canSwitch === false && !saved.session && saved.effective.primary === null && typeof remote.authoringSession === 'function'
  const checkTarget = showDesignation && online && workspace.verified && emptyTarget && targetRead !== undefined
  const targetMode = useAuthoringStatus(remote, checkTarget ? target : '', epoch, targetRead)
  const limited = emptyTarget && targetMode !== false
  const selection = limited && saved ? saved.binding ?? saved.library.fallback : saved?.effective
  function move(next: Destination) {
    confirm(undefined); setDestination(undefined); setScope(next.scope); setPreview(undefined); setChoosing(false)
    if (next.id) select(next.id)
  }
  function navigate(next: Destination) {
    if (lock) setDestination(next)
    else { setError(''); setNotice(''); move(next) }
  }
  const heading = (status?: ReactNode) => h('div', { style: { ...stack, gap: '8px' } },
    h('div', { role: 'group', 'aria-label': t('配置范围', 'Configuration scope'), 'data-workflow-scopes': '', onKeyDown: moveInNavigation },
      (['workspace', 'library', 'global'] as const).map(key => h('button', { key, type: 'button', 'aria-pressed': key === scope,
        disabled: !saved || pending || !!destination, onClick: () => { if (scope !== key) navigate({ scope: key }) } }, scopes[key]))),
    scope === 'workspace' && choose(t('目标工作区', 'Workspace'), workspaceId, workspaces.map(item => [item.workspaceId, labels.get(item.workspaceId)! + (item.verified ? '' : t('（未核验）', ' (unverified)'))]), id => navigate({ scope, id }), !!destination),
    h('div', { style: { ...row, justifyContent: 'space-between' } },
      h('details', null, h('summary', { style: summary }, t('核验工作区：', 'Verification workspace: '), labels.get(workspaceId), workspace.verified ? t(' · 已核验', ' · Verified') : t(' · 未核验', ' · Unverified')), hint(workspaceId), target && hint(t('用于检查宿主同名项的会话：', 'Session for host name checks: ') + target)),
      saved && !lock && action(t('重新读取', 'Reload'), () => request('read'))),
    status,
    showDesignation && h('section', { 'data-workflow-authoring-session': '', 'aria-label': t('工作流创作会话', 'Workflow authoring session'), style: segment },
      h('h4', null, t('工作流创作会话', 'Workflow authoring session')),
      hint(t('新顶级会话创建即用完这次指定。它及其子代理不加载主工作流和附加包。已有会话、分叉和子代理不消耗指定。',
        'The designation is used at creation. That session and its subagents skip the primary workflow and extra packs. Existing sessions, forks and subagents do not consume it.')),
      hint(t('指定立即保存，不改绑定，无需另启创作助手。「新建」可能复用空白旧会话。若输入框上方没有创作标记，请先回此处核对。',
        'Saves immediately without changing bindings or requiring the assistant switch. New session may reuse a blank session. If there is no authoring label above the input, check here first.')),
      !workspace.verified ? hint(t('请先选择已核验的工作区。', 'Choose a verified workspace first.'))
        : !online ? problem(t('连接已断开，重连后请核对指定状态。', 'Disconnected. Check the designation after reconnecting.'))
        : typeof remote.authoringSession !== 'function' ? hint(t('当前宿主不支持创作会话。', 'This host does not support authoring sessions.'))
        : h(AuthoringDesignation, { key: epoch, remote, workspace, label: labels.get(workspaceId)!, t })))
  const feedback = () => h('div', { role: 'status', 'data-workflow-feedback': '' }, pending ? h('progress', { 'aria-label': t('处理中', 'Working') }) : error ? problem(error) : notice)
  if (!draft || !saved) return h('fieldset', { style: { ...stack, border: 0, padding: 0, margin: 0 } }, heading(), feedback(), action(t('重新读取', 'Retry'), () => request('read'), pending))
  const { library, binding } = draft
  const primary = binding ?? library.fallback
  const builtIn = t('内置', 'Built-in')
  const options: [string, string][] = [['matt', 'Matt Pocock · ' + builtIn]]
  if (!library.sources.some(source => source.id === SUPERPOWERS_ID)) options.push([SUPERPOWERS_ID, 'Superpowers · ' + builtIn])
  const families = new Map<string, Source[]>()
  const sources = new Map(library.sources.map(source => [source.id, source]))
  for (const source of library.sources) {
    if (!source.versioned) { options.push([source.id, source.name + ' · ' + source.id]); continue }
    const key = familyKey(source)
    const versions = families.get(key) ?? []
    versions.push(source); families.set(key, versions)
  }
  const ordinary = options.slice()
  const modeName = (source: Source) => source.name + ' · ' + branchLabel(source, t)
  const titleCounts = new Map<string, number>()
  for (const group of families.values()) {
    const title = modeName(group[0]!)
    titleCounts.set(title, (titleCounts.get(title) ?? 0) + 1)
  }
  const familyTitle = (source: Source) => modeName(source) + ((titleCounts.get(modeName(source)) ?? 0) > 1 ? ' · ' + source.path : '')
  for (const versions of families.values()) {
    versions.sort(byRelease)
    const preferred = newestStable(versions) ?? versions[0]!
    options.push([preferred.id, familyTitle(preferred)])
  }
  const familyOf = (id: string | null) => {
    const source = id ? sources.get(id) : undefined
    return source?.versioned ? families.get(familyKey(source)) : undefined
  }
  const name = (id: string) => {
    const source = sources.get(id)
    return source?.versioned ? familyTitle(source) + ' · ' + source.subdir : ordinary.find(([key]) => key === id)?.[1] ?? id
  }
  const describe = (value: Binding) => !value.primary ? t('关闭', 'Off') : [value.primary === 'local' && value.local ? location(value.local, t) : name(value.primary), ...value.extras.map(name)].join(' + ')
  const setBinding = (global: boolean, value: Binding) => update(global ? { ...draft, library: { ...library, fallback: value } } : { ...draft, binding: value })
  const changeSources = (sources: Source[]) => request('save', { sources })
  const existing = library.sources.some(source => source.id === editing?.id)
  const accept = (source: Source) => {
    changeSources(existing ? library.sources.map(item => item.id === source.id ? source : item) : [...library.sources, source])
  }
  function bindingFields(global: boolean, value: Binding) {
    const label = global ? t('全局默认', 'Global default') : t('主工作流', 'Primary workflow')
    const choices: [string, string][] = [['', t('关闭', 'Off')], ...options]
    if (!global) choices.push(['local', t('直接绑定目录', 'Bind a directory')])
    const change = (next: Binding) => setBinding(global, next)
    const active = familyOf(value.primary)
    const stable = active && newestStable(active)
    const following = !!value.primary && !!value.follow?.includes(value.primary)
    const followLabel = t('跟随最新稳定版', 'Follow latest stable')
    const pinLabel = t('固定指定版本', 'Pin a release')
    const selected = (stable ?? active?.[0])?.id ?? value.primary ?? ''
    const adopted = following && !global && !dirty && familyOf(saved?.effective.primary ?? null) === active
      ? saved?.effective.primary : undefined
    return h('div', { style: stack }, choose(label, selected, choices, id => {
      if (!id) return change(empty())
      const family = familyOf(id)
      const extras = value.extras.filter(item => item !== id && (!family || familyOf(item)?.[0]?.path !== family[0]!.path))
      const follow = value.follow?.filter(item => extras.includes(item)) ?? []
      if (family && newestStable(family)) follow.push(id)
      change({ primary: id, extras, winners: {}, ...(follow.length ? { follow } : {}),
        ...(id === 'local' ? { local: { id, name: workspace.label, path: '', hideCompanions: true } } : {}) })
    }),
    active && value.primary && h('div', { style: box },
      hint((following ? t('跟随基线：', 'Following from: ') : t('已选版本：', 'Selected release: ')) + sources.get(value.primary)?.subdir + (adopted ? t(' · 当前采用：', ' · Currently using: ') + sources.get(adopted)?.subdir : '') + (stable ? t(' · 最新稳定版：', ' · Latest stable release: ') + stable.subdir : t(' · 仅预发布版', ' · Prereleases only'))),
      stable && choose(t('版本策略', 'Version policy'), following ? 'follow' : 'pin', [['follow', followLabel], ['pin', pinLabel]], mode =>
        change(selectRelease(value, value.primary!, mode === 'follow' ? stable.id : adopted ?? value.primary!, mode === 'follow'))),
      !following && choose(t('固定版本', 'Pinned release'), value.primary, active.map(source => [source.id, source.subdir!]), id => change(selectRelease(value, value.primary!, id, false))),
      !following && stable && stable.id !== value.primary && action(t('选择最新稳定版', 'Select latest stable'), () => change(selectRelease(value, value.primary!, stable.id, false)))),
    value.local && value.primary === 'local' ? h('div', { style: stack }, hint(t('使用 Host 绝对路径或相对于本工作区的路径。不会登记到全局库。', 'Use a Host absolute path or a path relative to this workspace. Not added to the library.')),
      sourceFields(value.local, local => change({ ...value, local }), t)) : null,
    value.primary && options.some(([id]) => id !== value.primary) ? h('fieldset', { style: box }, h('legend', null, t('附加包 · 仅补充 Skills', 'Additional packs · Skills only')),
      ordinary.filter(([id]) => id !== value.primary).map(([id, title]) => h('label', { key: id, style: row },
        h('input', { type: 'checkbox', checked: value.extras.includes(id), onChange: (event: ChangeEvent<HTMLInputElement>) => change({ ...value, winners: {},
          extras: event.target.checked ? [...value.extras, id] : value.extras.filter(item => item !== id) }) }), title)),
      [...families].map(([key, versions]) => {
        const first = versions[0]!
        if (active?.[0]?.path === first.path) return null
        const pack = versions.find(source => value.extras.includes(source.id))?.id ?? ''
        const latest = newestStable(versions)
        const policy = latest && pack && value.follow?.includes(pack) ? 'follow' : pack && 'pin:' + pack
        const options: [string, string][] = [['', t('不启用', 'Off')]]
        if (latest) options.push(['follow', followLabel + ' · ' + latest.subdir])
        for (const item of versions) options.push(['pin:' + item.id, t('固定 ', 'Pin ') + item.subdir])
        return h('div', { key }, choose(t('附加包版本：', 'Additional pack version: ') + familyTitle(first), policy, options, id => {
          change(selectRelease(value, pack, id === 'follow' ? latest!.id : id.slice(4), id === 'follow'))
        }, !pack && value.extras.some(id => familyOf(id)?.[0]?.path === first.path)))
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
  const inspect = (source: Source) => {
    edit(source)
    const parts = source.path.trim().split(/[\\/]/).filter(Boolean)
    if (/^v\d+\./.test(parts.at(-1) ?? '')) parts.pop()
    if (parts.at(-1) === 'releases') parts.pop()
    const { versioned: _, ...input } = source
    void request('inspect', { source: { ...input, name: source.name.trim() || parts.at(-1) || 'Workflow', path: source.path.trim() } })
  }
  const removeControls = (items: Source[], key: string, blocked: boolean) => {
    const ids = new Set(items.map(item => item.id))
    return remove === key ? h('div', { style: stack },
      problem(blocked || !saved.usage ? t('仍有绑定引用或无法核验。请先检查默认、工作区和已有会话绑定。', 'Still in use or unverified. Check default, workspace and session bindings first.') :
        items[0]?.versioned ? t('仅从库移除，不删除发行目录。', 'Remove from the library only. Release files are kept.') :
        t('将停用引用它的会话绑定，不删除用户目录。', 'Affected session bindings will be disabled. Files are kept.')),
      h('div', { style: row }, action(t('确认移除', 'Confirm removal'), () => changeSources(library.sources.filter(source => !ids.has(source.id))), blocked || !saved.usage), action(t('取消', 'Cancel'), () => setRemove(undefined)))) :
      h('details', null, h('summary', { style: { ...summary, ...muted } }, t('更多操作', 'More actions')),
        action(items[0]?.git ? t('移除整个订阅', 'Remove subscription') : t('移除', 'Remove'), () => setRemove(key), lock))
  }
  const used = (id: string) => saved.usage && Object.hasOwn(saved.usage, id) ? saved.usage[id] ?? [] : []
  const inBinding = (id: string, value: Binding | null) => value?.primary === id || !!value?.extras.includes(id)
  const libraryRow = ([id, title]: [string, string]) => {
    const item = library.sources.find(source => source.id === id)
    const info = saved.sources.find(source => source.id === id)
    const usage = used(id)
    const direct = usage.filter(key => key.startsWith('workspace:')).map(key => key.slice(10))
    const owners = usage.filter(key => key.startsWith('session:')).map(key => key.slice(8))
    const viaDefault = library.fallback.primary === id || library.fallback.extras.includes(id)
    const sessionReference = item?.versioned && !!owners.length
    const referenced = viaDefault || binding?.primary === id || binding?.extras.includes(id) || !!direct.length || sessionReference
    const impact = h('div', { style: stack },
      viaDefault && hint(t('用于全局默认 · ', 'Global default · ') + inheritedText),
      direct.some(id => visible.has(id)) && hint(t('工作区直接引用：', 'Direct workspace references: ') + showNames(direct.filter(id => visible.has(id)))),
      owners.some(id => sessionNames.has(id)) && hint(t('已有会话引用：', 'Existing session references: ') + owners.map(id => sessionNames.get(id)).filter(Boolean).join(' · ')),
      (!saved.usage || direct.some(id => !visible.has(id)) || owners.some(id => !sessionNames.has(id))) && hint(t('部分关联无法核验，未显示标识。', 'Some bindings could not be verified. Identifiers are hidden.')))
    return h('div', { key: id, style: { ...stack, borderTop: border, paddingTop: 10 } }, h('div', { style: row }, h('strong', null, title),
      item?.versioned ? action(t('预览版本', 'Preview release'), () => { edit(item); void request('preview', { source: item }) }, lock) :
        item && action(t('预览 / 编辑', 'Preview / edit'), () => edit(item), lock)),
      item?.versioned && hint(companionPolicy(!!item.hideCompanions, t)),
      item && !item.versioned && hint(t('本地 · ', 'Local · ') + location(item, t)),
      !item && hint(t('双语资料（相对插件目录）：', 'Bilingual reference (relative to the plugin directory): ')
        + (id === SUPERPOWERS_ID ? 'bilingual/superpowers/' : 'bilingual/mattpocock/')
        + t('。中文译稿不进入执行快照。', '. Chinese translations are excluded from execution snapshots.')),
      info && item && companionStats(info, t), info && infoDetails(info, t), impact,
      item && !item.git && removeControls([item], id, !!referenced))
  }
  // Limit the presentation only. Binding choices, impact checks and mutations always use the whole catalog.
  const needle = filter.trim().toLowerCase()
  const matches = (value: string) => value.toLowerCase().includes(needle)
  const matchingFamilies = [...families].filter(([, versions]) => !needle || versions.some(source => matches(source.name) || matches(source.path)
    || matches(source.git?.branch ?? '') || matches(source.subdir ?? '')))
  const matchingOrdinary = ordinary.filter(([id, title]) => !needle || matches(title) || matches(sources.get(id)?.path ?? ''))
  const matchCount = matchingFamilies.length + matchingOrdinary.length
  const libraryRows: ReactElement[] = []
  for (const [key, versions] of matchingFamilies.slice(0, limit)) {
    const first = versions[0]!
    const stable = newestStable(versions)
    const direct = [...new Set(versions.flatMap(item => used(item.id)).filter(key => key.startsWith('workspace:')).map(key => key.slice(10)).filter(id => visible.has(id)))]
    const blocked = versions.some(item => inBinding(item.id, binding) || inBinding(item.id, library.fallback) || used(item.id).length)
    const mixed = versions.some(item => !!item.hideCompanions !== !!first.hideCompanions)
    const changing = policyDraft?.id === first.id
    const check = (branch?: string) => inspect({ ...draftSource(), name: first.name, path: first.path,
      ...(branch ? { branch, hideCompanions: !!first.hideCompanions } : {}) })
    libraryRows.push(h('section', { key, style: box, 'aria-label': first.name + ' · ' + branchLabel(first, t) + ' · ' + first.path },
      h('div', { style: row }, h('strong', null, first.name), hint(branchLabel(first, t))),
      hint(stable ? t('最新稳定版：', 'Latest stable release: ') + stable.subdir : t('仅预发布版', 'Prereleases only')),
      !!direct.length && hint(t('工作区直接引用：', 'Direct workspace references: ') + showNames(direct)),
      hint(first.path),
      mixed ? problem(t('各版本的中文伴生稿策略不一致，已暂停新增版本。请先统一策略。',
        'Chinese companion policies differ across releases. Unify them before adding releases.')) : hint(companionPolicy(!!first.hideCompanions, t)),
      changing && policyDraft && h('div', { style: box },
        companionFields(policyDraft, next => { setPolicyDraft(next); setError('') }, t),
        companionChanges(versions, !!policyDraft.hideCompanions, t),
        h('div', { style: row },
          action(t('确认应用到整个工作流', 'Apply to entire workflow'), () => request('companions'), !mixed && !!first.hideCompanions === policyDraft.hideCompanions, true),
          action(t('取消', 'Cancel'), () => edit())), feedback()),
      h('div', { style: row },
        !changing && action(mixed ? t('统一伴生稿策略', 'Unify companion policy') : t('调整伴生稿策略', 'Change companion policy'),
          () => { edit(); setPolicyDraft({ ...first, hideCompanions: mixed || !!first.hideCompanions }) }, lock),
        action(t('检查更新', 'Check for updates'), () => check(first.git?.branch ?? '-'), lock || mixed),
        !first.git && action(t('另加 Git 订阅', 'Add Git subscription'), () => check(), lock)),
      h('details', { key: 'versions' }, h('summary', { style: summary }, t('管理版本', 'Manage releases') + ' · ' + versions.length),
        versions.map(source => libraryRow([source.id, source.subdir! + (source.git ? ' · ' + source.git.commit.slice(0, 10) : '')]))),
      first.git && removeControls(versions, key, blocked)))
  }
  const candidates = [...inspection?.releases ?? []].sort(byRelease)
  const stable = newestStable(candidates)
  const registered = candidates.length ? families.get(familyKey(candidates[0]!)) : undefined
  const known = new Set(registered?.map(source => source.subdir))
  const mixedPolicy = registered?.some(item => !!item.hideCompanions !== !!registered[0]!.hideCompanions)
  const appliedPolicy = registered ? !!registered[0]!.hideCompanions : !!editing?.hideCompanions
  const additions = candidates.filter(item => !known.has(item.subdir))
  const selected = candidates.find(item => item.id === candidate)
  const details = (source: Source) => sample && h('div', { style: stack }, companionStats(sample, t), infoDetails(sample, t),
    source.versioned && releaseComparison(saved, source, sample, t))
  const editor = editing?.versioned && existing ? h('div', { style: box },
    h('strong', null, name(editing.id)), hint(location(editing, t)), details(editing), feedback(),
    action(t('关闭预览', 'Close preview'), () => edit())) : editing ? h('div', { style: box },
    !existing && choose(t('导入方式', 'Import type'), editing.versioned ? 'releases' : 'ordinary', [
      ['releases', t('版本化工作流（推荐）', 'Versioned workflow (recommended)')], ['ordinary', t('普通 Skills 目录', 'Ordinary Skills directory')]], mode => {
      const next = { id: editing.id, name: editing.name, path: editing.path, hideCompanions: editing.hideCompanions ?? true }
      edit(mode === 'ordinary' ? next : { ...next, versioned: true })
    }),
    hint(t('仅限 Host 绝对路径。若其他加载器也在加载该路径，Skills 可能重复。', 'Use an absolute Host path. Other loaders may already expose the same Skills.')),
    existing && problem(t('修改来源会影响已引用的工作区和会话。', 'Changes affect workspaces and sessions using this source.')),
    editing.versioned ? h('div', { style: stack }, releaseFields(editing, edit, t),
      registered ? mixedPolicy ? problem(t('各版本的中文伴生稿策略不一致，取消后请先统一策略。', 'Companion policies differ. Cancel and unify the policy first.')) :
        hint(companionPolicy(appliedPolicy, t) + t('。此工作流已登记，沿用已保存的策略。如需更改，请取消后在工作流卡片选择「调整伴生稿策略」。',
          '. This workflow uses its saved policy. Cancel and select Change companion policy on the workflow card to change it.')) :
        companionFields(editing, edit, t),
      h('div', { style: row }, action(t('识别工作流', 'Inspect workflow'), () => inspect(editing), !editing.path.trim() || editing.branch?.trim() === '', !inspection)),
      inspection && h('div', { style: box },
        h('strong', null, inspection.name, ' · ', inspection.branch ? 'Git · ' + inspection.branch : t('本地目录', 'Local directory')),
        hint(inspection.path), inspection.head && hint('Git: ' + inspection.head),
        !!inspection.warnings.length && problem(inspection.warnings.join('\n')),
        !candidates.length ? problem(t('未发现可导入版本。', 'No releases found.')) : h('div', { style: stack },
          hint(stable ? t('最新稳定版：', 'Latest stable release: ') + stable.subdir : t('仅预发布版', 'Prereleases only')),
          choose(t('发行版本', 'Release version'), candidate, candidates.map(item => [item.id, item.subdir!]), id => { setCandidate(id); setSample(undefined); setError('') }),
          selected && h('div', { style: row }, action(t('预览版本', 'Preview release'), () => request('preview', { source: selected }))),
          selected && details(selected),
          hint(additions.length ? t('将一并登记：', 'Register together: ') + additions.map(item => item.subdir).join(', ') : t('没有待登记的新版本。', 'No new releases to register.')),
          !!additions.length && hint(t('不只登记预览版本。请核对所有待登记版本，跟随稳定版的绑定可能更新。', 'Not just the preview. Review all new releases; bindings following stable may update.')),
          !!additions.length && inspection.branch && problem(t('手动确认会将以上版本作为受信历史导入，即使缺少合规的 Workflow-Release 声明。', 'Manual confirmation trusts all releases listed above, even without a valid Workflow-Release declaration.')),
          inspection.branch && hint(t('后续自动检查本地分支的发行提交。', 'Future releases are checked automatically on this local branch.')),
          !mixedPolicy && !!additions.length && action(t('确认导入', 'Confirm import'), () => request('subscribe', { source: { id: editing.id, name: inspection.name, path: inspection.path, branch: inspection.branch ?? '-', hideCompanions: appliedPolicy } }), false, true)))) :
    h('div', { style: stack }, sourceFields(editing, edit, t), details(editing),
      h('div', { style: row }, action(t('预览来源', 'Preview source'), () => request('preview', { source: editing }), !editing.path.trim() || !editing.name.trim()),
        action(existing ? t('保存修改', 'Save changes') : t('确认添加', 'Confirm addition'), () => accept(editing), !sample, true))),
    feedback(), h('div', { style: row }, action(t('取消', 'Cancel'), () => edit()))) : null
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
  const savedBinding = global ? saved.library.fallback : selection ?? saved.effective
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
      shown.lastGood.map(info => h('div', { key: info.id }, hint(info.releaseVersion ?? info.revision), infoDetails(info, t)))),
    shown.sources.map(info => h('div', { key: info.id }, (info.id === 'local' || sources.has(info.id)) && companionStats(info, t), infoDetails(info, t))),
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
  const saveLabel = global ? t('保存全局默认', 'Save global default') : t('保存工作区配置', 'Save workspace settings')
  const authoring = secondary(t('工作流创作助手', 'Workflow authoring assistant'),
    (saved.authoringEnabled ? t('已启用', 'Enabled') : t('已停用', 'Disabled')) + t(' · 单独保存', ' · Save separately')
      + (saved.authoringConflicts?.length ? t(' · 同名冲突', ' · Name conflict') : ''),
    hint(t('内置 workflow-authoring 提供编写、检查和更新工作流的指导。无需启用主工作流，也无需绑定目录。', 'The built-in workflow-authoring Skill guides writing, checking and updating workflows. No primary workflow or directory binding is required.')),
    hint(t('单独启用助手不会指定创作会话，也不会隔离普通会话的工作流。', 'Enabling the assistant alone neither designates a session nor isolates ordinary sessions from workflows.')),
    hint(t('开关仅在本工作区单独保存，不写入项目文件，也不授予写入、应用、推送或发版权限。', 'Saved separately for this workspace. This does not write project files or grant permission to write, apply, push or release.')),
    h('div', { style: row }, hint(saved.authoringEnabled ? t('已启用', 'Enabled') : t('已停用（默认）', 'Disabled (default)')),
      action(saved.authoringEnabled ? t('停用创作助手', 'Disable authoring assistant') : t('启用创作助手', 'Enable authoring assistant'), () => request('authoring'), lock)),
    lock && hint(t('请先保存或放弃绑定草稿，再切换创作助手。', 'Save or discard the binding draft before changing the assistant.')),
    authoringWarning(saved))
  const workspaceSection = group(t('工作区绑定', 'Workspace binding'),
    choose(t('绑定方式', 'Binding mode'), binding ? 'override' : 'inherit', [['inherit', t('继承全局', 'Inherit global default')], ['override', t('本工作区自定义', 'Customize workspace')]], mode => update({ library, binding: mode === 'inherit' ? null : library.fallback })),
    h('div', { style: row }, action(t('查看全局默认', 'View global default'), () => navigate({ scope: 'global' })),
      binding ? action(t('恢复继承', 'Restore inheritance'), () => update({ library, binding: null })) : action(t('改为独立配置', 'Customize workspace'), () => update({ library, binding: library.fallback }))),
      binding ? bindingFields(false, binding) : hint(t('继承基线：', 'Inherited baseline: ') + describe(primary)),
      hint(t('关闭主工作流会移除附加包，不关闭创作助手或协作。启用仍受插件总开关控制。', 'Turning off the primary workflow clears extra packs, not the assistant or collaboration. The plugin master switch still applies.')),
      h('div', { style: row }, action(t('预览组合', 'Preview selection'), () => request('preview'), !!editing),
        action(limited ? t('核对编辑保护', 'Check edit protection') : t('手动刷新', 'Refresh sources'), () => request('refresh'), lock || limited && targetMode !== true)))
  const librarySection = group(t('全局工作流库', 'Global library') + ' · ' + (families.size + ordinary.length),
    hint(t('按工作流登记。添加和移除直接保存；登记后请到工作区配置或全局默认选择。引用按保存的基线统计，只列可核验的关联。当前采用的版本请看工作区配置。', 'Register each workflow once. Changes save immediately. Assign it in Workspace settings or Global default. Verified references refer to saved baselines. See Workspace settings for the version in use.')),
    editor ?? h('div', { style: row }, action(t('添加工作流', 'Add workflow'), () => edit(draftSource()), lock, true)),
    (families.size + ordinary.length > libraryPageSize || filter) && h('div', { style: row },
      h('label', { style: row }, t('筛选工作流', 'Filter workflows'),
        h('input', { type: 'search', 'aria-label': t('筛选工作流', 'Filter workflows'), style: control, value: filter, disabled: lock,
          placeholder: t('名称或路径', 'Name or path'), onChange: (event: ChangeEvent<HTMLInputElement>) => {
            setFilter(event.target.value); setLimit(libraryPageSize)
          } })),
      h('span', { style: muted, 'aria-live': 'polite' }, matchCount ? t(`已显示 ${Math.min(limit, matchCount)} / ${matchCount}`, `Showing ${Math.min(limit, matchCount)} / ${matchCount}`)
        : t('没有匹配的工作流', 'No matching workflows'))),
    ...libraryRows, ...matchingOrdinary.slice(0, Math.max(0, limit - libraryRows.length)).map(libraryRow),
    matchCount > limit && action(t('显示更多工作流', 'Show more workflows'), () => setLimit(limit + libraryPageSize), lock))
  const globalSection = group(t('全局默认组合', 'Global selection'), hint(inheritedText),
    hint(t('保存后，继承全局的工作区将对新会话和跟随工作区的会话使用此组合，固定会话不变。', 'Inheriting workspaces apply this to new and following sessions. Pinned sessions do not change.')),
    bindingFields(true, library.fallback), h('div', { style: row }, action(t('预览全局默认', 'Preview global default'), () => request('preview'))))
  const savedSession = target ? saved.session : undefined
  const sessionBinding = savedSession ?? saved.effective
  const sessionFamily = familyOf(sessionBinding.primary)
  const follows = !savedSession || savedSession.sessionMode === 'follow'
  const switchLocked = lock || saved.canSwitch !== true
  const ordinaryTarget = target && !limited
  const sameSelection = sessionBinding.primary === saved.effective.primary && JSON.stringify([sessionBinding.local, sessionBinding.extras, sessionBinding.winners]) === JSON.stringify([saved.effective.local, saved.effective.extras, saved.effective.winners])
  const sessionBlock = group(t('已有会话的工作流', 'Existing session workflows'),
    hint(t('新会话默认跟随工作区，历史绑定保持固定。切换仅影响目标主会话及共享绑定的子代理，不修改工作区。', 'New sessions follow the workspace. Legacy bindings remain pinned. Changes affect only the owning session and agents sharing its binding.')),
    choose(t('目标会话', 'Target session'), target, [['', t('选择会话', 'Choose session')], ...sessions], id => request('read', { target: id }), lock || !sessions.size),
      workspace.sessionIds === null ? hint(t('会话列表不完整，请重新打开设置。', 'Session list unavailable. Reopen settings to retry.')) : !workspace.sessionIds.length && hint(t('该工作区暂无会话。', 'No sessions in this workspace.')),
    limited && (targetMode === true ? h('strong', null, t('工作流 Skill 创作模式 · 如需执行工作流，请另开普通会话。', 'Workflow Skill authoring mode · Open a separate ordinary session to run workflows.'))
      : hint(t('目标会话的模式尚未核实。可重新选择会话核对。', 'Target session mode not verified. Reselect the session to check again.'))),
    ordinaryTarget && hint(t('工作区当前采用：', 'Current workspace selection: ') + describe(saved.effective)),
    ordinaryTarget && h('strong', null, follows ? t('跟随工作区', 'Following workspace') : t('已固定', 'Pinned'), ' · ', describe(sessionBinding)),
    ordinaryTarget && hint(savedSession ? (sameSelection ? t('与工作区一致', 'Matches workspace') : follows ? t('等待更新', 'Update pending') : t('与工作区不同', 'Differs from workspace')) : t('尚无会话绑定', 'No session binding yet')),
    ordinaryTarget && (saved.sessionReleases?.length
      ? h('details', { 'data-session-releases': '' }, h('summary', { style: summary }, t('本会话已加载的工作流', 'Workflows loaded by this session')),
        hint(t('仅列出可核实的已加载来源，不是当前磁盘状态。', 'Verified load observations only, not the current disk state.')),
        saved.sessionReleases.map(info => h('div', { key: info.id }, info.companions && companionStats(info, t), infoDetails(info, t))))
      : hint(t('尚无可核实的会话加载记录。', 'No verified session load available.'))),
    ordinaryTarget && switchLocked && hint(t('请先处理草稿，待会话空闲后重新读取。', 'Resolve drafts and reload when idle.')),
    ordinaryTarget && h('div', { style: row }, follows ? action(t('固定当前版本', 'Pin current release'), () => request('switch', { mode: 'pin' }), switchLocked) :
      action(t('解除固定，跟随工作区', 'Unpin and follow workspace'), () => request('switch', { mode: 'follow' }), switchLocked, true)),
    ordinaryTarget && sessionFamily && h('div', { style: row },
      choose(t('指定主版本', 'Choose primary release'), sessionVersion, [['', t('选择版本', 'Choose release')], ...sessionFamily.map((item): [string, string] => [item.id, item.subdir!])], setSessionVersion, switchLocked),
      action(t('切换并固定此版本', 'Switch and pin release'), () => request('switch', { mode: 'pin', versionId: sessionVersion }), switchLocked || !sessionFamily.some(item => item.id === sessionVersion))))
  const scopeHint = global ? '' : saved.binding ? t('本工作区自定义 · ', 'Workspace override · ') : t('继承全局 · ', 'Inherited · ')
  const next = destination
  return h('fieldset', { disabled: pending, style: { ...stack, padding: 0, border: 0, margin: 0 } },
    heading(scope === 'library' ? unsaved && hint(t('有未保存的工作流库更改', 'Unsaved library changes')) :
      h('div', { 'data-settings-scope': '' },
        h('strong', null, !global && h('bdi', null, labels.get(workspaceId), ' · '),
          (global || limited ? t('已保存基线：', 'Saved baseline: ') : t('当前采用：', 'Currently using: ')) + scopeHint + describe(savedBinding)),
        h('span', { style: muted }, t('修订 ', 'Revision '), saved.revision),
        !global && !!saved.errors.length && problem(t('请检查配置', 'Check settings')),
        dirty && h('div', { style: { width: '100%' } }, t('未保存的草稿：', 'Unsaved draft: '), describe(resolving)))),
    next && group(t('有未保存的更改', 'Unsaved changes'),
      hint(t('即将前往：', 'Switching to: ') + (next.id ? labels.get(next.id) : scopes[next.scope])),
      scope === 'library' && hint(t('要保留修改，请取消切换并在编辑区完成确认。', 'Cancel navigation and confirm the operation to keep your changes.')),
      h('div', { style: row },
        scope !== 'library' && action(t('保存并继续', 'Save and continue'), () => { setDestination(undefined); void request('save', { next }) }, !canSave, true),
        action(t('放弃并继续', 'Discard and continue'), () => { edit(); update({ library: saved.library, binding: saved.binding }); move(next) }),
        action(t('取消', 'Cancel'), () => setDestination(undefined)))),
    h('fieldset', { disabled: !!next, style: { ...stack, border: 0, padding: 0, margin: 0 } },
      !!saved.warnings?.length && problem(saved.warnings.join('\n')),
      scope === 'library' ? librarySection : global ? globalSection : workspaceSection,
      hint(t('仅绑定可信目录。工作流可向模型提供指令和文件。检查宿主同名项需能访问所选会话的 Agent。',
        'Only bind trusted directories. Workflows can supply instructions and files. Checking host name conflicts requires access to the selected session’s agent.')),
      scope !== 'library' && hint(t('首次绑定前，请先预览并核对内容。首次绑定会建立生效快照，之后仍可继续创作；解除绑定不会删除文件。', 'Check the preview before binding. The first binding creates the active snapshot. You can keep editing, and unbinding does not delete files.')),
      (scope === 'workspace' || (global && !!preview)) && (limited && !preview ? (saved.errors.length ? problem(saved.errors.join(' · ')) : null) : effective),
      dirty && scope !== 'library' && h('div', { style: { ...row, paddingBlock: '6px' } },
        action(saveLabel, () => request('save'), !canSave, true),
        action(t('放弃草稿并重读', 'Discard and reload'), () => request('read'))),
      !editing && !policyDraft && feedback(),
      scope === 'workspace' && sessionBlock,
      scope === 'workspace' && !lock && (!limited || targetMode === true) && publicationControls(saved, target, t, publication => request('publication', { publication }), confirming, confirm, limited),
      scope === 'workspace' && authoring))
}
