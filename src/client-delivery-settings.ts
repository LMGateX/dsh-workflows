import { createElement as h, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { ChangeEvent, CSSProperties, ReactElement } from 'react'
import type { ControlsRemote, DeliveryConnection, WorkflowLocale, WorkspaceChoice } from './client.js'
import type { InboxSettings } from './controls/remote-contract.js'
import { workspaceTitles } from './client-settings-navigation.js'
import { waitForAbort } from './controls/read-wait.js'

type Text = (zh: string, en: string) => string
type Props = DeliveryConnection & {
  remote: ControlsRemote; locale: WorkflowLocale | undefined; workspaces: readonly WorkspaceChoice[]
  renderSession(id: string, target: { workspaceId: string; blocked: string | null }): ReactElement
  ready: boolean; revision: number | undefined; style: CSSProperties; select: CSSProperties; hint: CSSProperties
}
type Scope = Props & { t: Text; workspace?: WorkspaceChoice; workspaceId: string | null; refresh: number; invalidatePeer(): void }
const line: CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', minWidth: 0 }

export function useSettingsConnection(connection: DeliveryConnection['deliveryGeneration']) {
  const [online, setOnline] = useState(() => !connection || !!connection.getSnapshot())
  const [epoch, advance] = useState(0)
  useLayoutEffect(() => {
    const offline = () => setOnline(false)
    const refresh = () => { setOnline(!connection || !!connection.getSnapshot()); advance(n => n + 1) }
    const unsubscribe = connection?.subscribe(refresh)
    const browser = globalThis.window
    browser?.addEventListener('offline', offline); browser?.addEventListener('online', refresh)
    return () => {
      unsubscribe?.()
      browser?.removeEventListener('offline', offline); browser?.removeEventListener('online', refresh)
    }
  }, [connection])
  return { online, epoch }
}

export function InboxSettingsCard(props: Props): ReactElement {
  const { locale, workspaces, ready } = props
  useSyncExternalStore(cb => locale?.subscribe?.(cb) ?? (() => {}), () => locale?.getSnapshot?.().active, () => undefined)
  const t: Text = (zh, en) => locale?.resolveText({ zh, en }) ?? zh
  const [id, choose] = useState<string>()
  const { online, epoch } = useSettingsConnection(props.deliveryGeneration)
  // The two scopes share a CAS revision. A confirmed change makes the other view stale.
  const [globalTick, reloadGlobal] = useState(0)
  const [workspaceTick, reloadWorkspace] = useState(0)
  const selected = id === undefined ? workspaces.find(row => row.verified) : workspaces.find(row => row.workspaceId === id)
  const scopeTitle = workspaceTitles(workspaces)
  const title = t('收件箱', 'Inbox')
  return h('section', { 'aria-label': title, 'data-inbox-settings': '', style: props.style },
    h('h4', null, title),
    h('label', { style: line }, t('工作区', 'Workspace'),
      h('select', { 'data-inbox-workspace': '', style: props.select, value: selected?.workspaceId ?? '', disabled: !ready || !workspaces.length,
        onChange: (event: ChangeEvent<HTMLSelectElement>) => choose(event.target.value) },
        !selected && h('option', { value: '' }, t('请选择工作区', 'Choose a workspace')),
        workspaces.map(row => h('option', { key: row.workspaceId, value: row.workspaceId },
          scopeTitle(row))))),
    !online ? h('div', { role: 'alert' }, t('连接已断开，重连后请核对设置。', 'Disconnected. Check settings after reconnecting.'))
      : ready && selected?.verified ? h(InboxScope, { ...props, t, key: JSON.stringify([epoch, selected.workspaceId]), workspaceId: selected.workspaceId,
      workspace: selected, refresh: workspaceTick, invalidatePeer: () => reloadGlobal(n => n + 1) })
      : h('p', { style: props.hint }, t('工作区未核实，请检查工作区列表。', 'Workspace not verified. Check the workspace list.')),
    online && h(InboxScope, { ...props, t, key: epoch, workspaceId: null, refresh: globalTick, invalidatePeer: () => reloadWorkspace(n => n + 1) }),
    h('h5', { style: { margin: '16px 0 0', fontSize: 14 } }, t('查阅与处理回件', 'Review and handle replies')),
    h('p', { style: props.hint }, t(
      '在普通主会话的右栏「协作」中，进「未结回件」查看原件，进「在办与例外」查看申请和处置。若入口不可用，请到「责任与交付」核对本人查看原文、处置回件和查看事实的权限，以及申请相关角色授权。',
      'In the main session’s right sidebar, choose Collaboration → Open inbox for replies or Work & exceptions for proposals and decisions. If unavailable, check Responsibility & delivery for operator access to originals, inbox updates and facts, and review role permissions for proposals.')),
    h('p', { style: props.hint }, t('在「未结回件」中按发送者查看，或进「归档管理」预览、恢复。自动归档按主会话单独设置，默认关闭；须先确认圈定普通待办。',
      'In Open inbox, browse senders or choose Manage archives to preview and restore. Auto-archive is off by default per main session. Confirm ordinary pending items first.')),
    h('h5', { style: { margin: '16px 0 0', fontSize: 14 } }, t('接管权限与投递方式', 'Takeover permissions and routing')),
    h('p', { style: props.hint }, t('开启后，普通模式的主协调者默认可读取和处置本会话的直属回件。原有拒绝或撤权优先，操作员权限需单独授予。接管不授予责任权限，已办不代表例外已解决。',
      'In ordinary mode, leads can read and update direct replies to their own session by default. Prior denials and revocations take precedence. Operator access requires a separate grant. Takeover grants no responsibility rights. Done does not resolve exceptions.')),
    h('p', { style: props.hint }, t('新主会话沿用此设置。已有会话从下一安全边界起对新件使用短通知，关闭后新件回到原生投递。在途消息不改道。',
      'New main sessions inherit this choice. Existing sessions switch at the next safe boundary. New arrivals use short notices when enabled and native delivery when off. In-flight messages keep their route.')))
}

function InboxScope(props: Scope): ReactElement {
  const { t, workspaceId, remote } = props
  const global = workspaceId === null
  const [session, choose] = useState('')
  const selected = props.workspace?.sessionIds?.includes(session) ? session : ''
  const [saved, setSaved] = useState<InboxSettings>()
  const [draft, setDraft] = useState<boolean | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'saving' | 'saved' | 'failed' | 'unknown'>('loading')
  const [tick, reload] = useState(0)
  const active = useRef<AbortSignal | null>(null)
  // Timeout ends the UI wait only. A timed out write requires a fresh read.
  function request<T>(signal: AbortSignal, run: () => Promise<T>) {
    return waitForAbort(AbortSignal.any([signal, AbortSignal.timeout(10_000)]), run)
  }
  function confirm(value: InboxSettings) {
    if (value.workspaceId !== workspaceId || !Number.isSafeInteger(value.revision) || value.revision < 0
      || typeof value.enabled !== 'boolean' && (global || value.enabled !== null)
      || value.source !== (global || value.enabled === null ? 'global' : 'workspace')
      || typeof value.configured !== 'boolean' || value.enabled !== null && value.enabled !== value.configured
      || value.effective !== (value.reason === null)
      || value.reason !== null && !Object.hasOwn(reasons, value.reason)
      || value.reason !== 'unverified' && value.configured !== (value.reason !== 'off')) throw new Error()
    setSaved(value); setDraft(value.enabled)
  }
  useLayoutEffect(() => {
    const scope = new AbortController()
    active.current = scope.signal
    setSaved(undefined); setStatus('loading')
    void request(scope.signal, () => remote.readInboxSettings({ workspaceId })).then(result => {
      if (scope.signal.aborted) return
      if (!result.ok) throw result.error
      confirm(result.value); setStatus('ready')
    }).catch(() => { if (!scope.signal.aborted) setStatus('failed') })
    return () => scope.abort()
  }, [remote, workspaceId, props.revision, props.refresh, tick])
  const busy = status === 'loading' || status === 'saving'
  const unverified = !saved || status === 'unknown' || saved.reason === 'unverified'
  const readOnly = typeof remote.saveInboxSettings !== 'function' || saved?.reason === 'unverified'
  const locked = busy || readOnly || status === 'unknown'
  async function save() {
    const signal = active.current
    if (!signal || signal.aborted || !saved || locked || draft === saved.enabled) return
    setStatus('saving')
    try {
      const result = await request(signal, () => remote.saveInboxSettings({ workspaceId, enabled: draft, expectedRevision: saved.revision }))
      if (signal.aborted) return
      if (!result.ok || result.value.enabled !== draft || result.value.revision <= saved.revision) throw new Error()
      confirm(result.value); setStatus('saved'); props.invalidatePeer()
    } catch { if (!signal.aborted) setStatus('unknown') }
  }
  const reasons = {
    off: t('接管已关闭', 'Takeover off'),
    'workspace-disabled': t('请开启协作管理', 'Enable collaboration'),
    'decision-only': t('仅待你裁决模式，请改为完整协作', 'Decision-only mode. Enable full collaboration'),
    'record-disabled': t('请允许完整记录工具', 'Allow full record tool access'),
    unverified: t('工作区未核实', 'Workspace not verified'),
  }
  const label = global ? t('全局默认', 'Global default') : t('工作区设置', 'Workspace override')
  const on = t('开', 'On'), off = t('关', 'Off')
  const style = { ...props.select, padding: '6px 10px' }
  const dirty = status === 'ready' && saved && draft !== saved.enabled
  const target = props.workspace ? workspaceTitles(props.workspaces)(props.workspace) : label
  return h('div', { 'data-inbox-scope': global ? 'global' : 'workspace', style: { borderTop: '1px solid var(--dsw-alias-border-l2)', marginTop: 16, paddingTop: 16 } },
    props.workspace && h('div', { 'aria-label': t('当前收件箱', 'Current inbox'), role: 'group', style: { marginBottom: 12, overflowWrap: 'anywhere' } },
      h('strong', null, t('当前收件箱', 'Current inbox')), t(' · 动态生效，无需重启', ' · Applies without a restart'),
      h('div', { role: 'status' }, h('bdi', null, props.workspace.label), ' · ',
        status === 'saving' || status === 'loading' ? t('核实中…', 'Checking…')
          : unverified ? t('工作区接管未核实', 'Workspace takeover unverified')
          : [status === 'saved' ? t('已保存。', 'Saved. ') : '', t('工作区接管：', 'Workspace takeover: '),
            saved.configured ? t('已开启', 'On') : t('已关闭', 'Off'),
            saved.source === 'global' ? t('（继承全局）', ' (inherited)') : t('（工作区独立设置）', ' (workspace override)'),
            saved.reason === null ? t(' · 合格主会话使用短通知', ' · Short notices for eligible main sessions')
              : t(' · 原生投递', ' · Native delivery') + (saved.reason === 'off' ? '' : ' · ' + reasons[saved.reason])].join('')),
      !!props.workspace.sessionIds?.length && h('label', { style: line }, t('查看主会话', 'Inspect main session'),
        h('select', { 'aria-label': t('查看主会话', 'Inspect main session'), style: { ...props.select, maxWidth: '100%', minWidth: 0 },
          value: selected, onChange: (event: ChangeEvent<HTMLSelectElement>) => choose(event.target.value) },
          h('option', { value: '' }, t('仅看工作区', 'Workspace only')),
          props.workspace.sessionIds.map(id => {
            const titles = props.workspace?.sessionTitles
            const name = titles && Object.hasOwn(titles, id) ? titles[id] : undefined
            return h('option', { key: id, value: id }, name ? name + ' · ' + id : id)
          }))),
      selected && h('div', { 'aria-live': 'polite' }, t('所选会话新件：', 'New arrivals: '),
        busy ? t('核实中…', 'Checking…')
          : unverified ? t('接管状态未核实', 'Route unverified')
          : props.renderSession(selected, { workspaceId: props.workspace.workspaceId, blocked: saved.reason && reasons[saved.reason] })),
      h('small', { style: props.hint }, t('目标工作区 ID：', 'Target workspace ID: '), h('bdi', null, workspaceId))),
    h('div', { style: line }, h('h5', { style: { fontSize: 14, margin: 0 } }, label),
      saved && h('select', { 'data-inbox-setting': '', 'aria-label': label, style: props.select, disabled: locked, value: draft === null ? 'inherit' : draft ? 'on' : 'off',
        onChange: (e: ChangeEvent<HTMLSelectElement>) => { setDraft(e.target.value === 'inherit' ? null : e.target.value === 'on'); setStatus('ready') } },
        !global && h('option', { value: 'inherit' }, t('继承全局', 'Inherit')), h('option', { value: 'on' }, on), h('option', { value: 'off' }, off)),
      h('button', { type: 'button', 'data-inbox-save': '', style, disabled: !saved || locked || draft === saved.enabled, onClick: save },
        global ? t('保存全局默认', 'Save global default') : t('保存工作区设置', 'Save workspace setting')),
      h('button', { type: 'button', 'data-inbox-reload': '', style, disabled: busy, onClick: () => reload(n => n + 1) }, t('重读', 'Reload'))),
    dirty && h('p', { style: props.hint, 'aria-live': 'polite' },
      t('未保存 · ', 'Unsaved · '), h('bdi', null, target), ' · ', draft === null ? t('继承全局', 'Inherit') : draft ? on : off,
      t('。切换工作区、重读、保存普通策略或另一范围的设置，都会重置此草稿。', '. Switching workspaces, reloading, or saving general policy or another scope resets this draft.')),
    busy && h('progress'),
    saved && readOnly && h('div', null, t('只读。请检查工作区及插件版本后重读。', 'Read only. Check the workspace and plugin version, then reload.')),
    status === 'failed' && h('div', { role: 'alert' }, t('收件箱设置不可用。请检查连接和插件版本后重读。', 'Inbox settings unavailable. Check the connection and plugin version, then reload.')),
    status === 'unknown' ? h('div', { role: 'alert' }, t('保存未确认，配置可能已变更，请重读核对。', 'Save unconfirmed. Settings may have changed. Reload to verify.'))
      : global && saved && h('div', { role: 'status' }, status === 'saved' && t('已保存。', 'Saved. '), t('配置：', 'Configured: '), saved.configured ? on : off,
        t(' · 来源：全局默认', ' · Source: global default'),
        saved.reason === null ? t(' · 合格主会话使用短通知，仍须逐会话核权', ' · Short notices for eligible main sessions, subject to session access checks')
          : [t(' · 原生投递', ' · Native delivery'), reasons[saved.reason]].join(' · ')))
}
