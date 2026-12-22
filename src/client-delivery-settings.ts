import { createElement as h, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { ChangeEvent, CSSProperties, ReactElement } from 'react'
import type { ControlsRemote, DeliveryConnection, WorkflowLocale, WorkspaceChoice } from './client.js'
import type { InboxSettings } from './controls/remote-contract.js'
import { waitForAbort } from './controls/read-wait.js'

type Text = (zh: string, en: string) => string
type Props = DeliveryConnection & {
  remote: ControlsRemote; locale: WorkflowLocale | undefined; workspaces: readonly WorkspaceChoice[]
  ready: boolean; revision: number | undefined; style: CSSProperties; select: CSSProperties; hint: CSSProperties
}
type Scope = Props & { t: Text; workspaceId: string | null; refresh: number; invalidatePeer(): void }
const line: CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', minWidth: 0 }

export function InboxSettingsCard(props: Props): ReactElement {
  const { locale, workspaces, ready } = props
  useSyncExternalStore(cb => locale?.subscribe?.(cb) ?? (() => {}), () => locale?.getSnapshot?.().active, () => undefined)
  const t: Text = (zh, en) => locale?.resolveText({ zh, en }) ?? zh
  const [id, choose] = useState<string>()
  const connection = props.deliveryGeneration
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
  // The two scopes share a CAS revision. A confirmed change makes the other view stale.
  const [globalTick, reloadGlobal] = useState(0)
  const [workspaceTick, reloadWorkspace] = useState(0)
  const selected = id === undefined ? workspaces.find(row => row.verified) : workspaces.find(row => row.workspaceId === id)
  // Native option labels collapse whitespace. Keep the ID visible for ambiguous names.
  const labelKey = (row: WorkspaceChoice) => row.label.trim().replace(/\s+/g, ' ')
  const counts = new Map<string, number>()
  for (const row of workspaces) counts.set(labelKey(row), (counts.get(labelKey(row)) ?? 0) + 1)
  const title = t('收件箱', 'Inbox')
  return h('section', { 'aria-label': title, 'data-inbox-settings': '', style: props.style },
    h('h3', { style: { margin: '0 0 8px', fontSize: 18 } }, title),
    h('strong', null, t('由 Workflows 接管收件箱', 'Let Workflows manage the inbox')),
    h('p', { style: props.hint }, t('开启后，普通模式的主协调者默认可读取和处置本会话的直属回件。原有拒绝或撤权优先，操作员权限需单独授予。',
      'In ordinary mode, leads can read and update direct replies to their own session by default. Prior denials and revocations take precedence. Operator access requires a separate grant.')),
    h('p', { style: props.hint }, t('新主会话沿用此设置。已有会话从下一安全边界起对新件使用短通知，关闭后新件回到原生投递。在途消息不改道。',
      'New main sessions inherit this choice. Existing sessions switch at the next safe boundary. New arrivals use short notices when enabled and native delivery when off. In-flight messages keep their route.')),
    h('label', { style: line }, t('工作区', 'Workspace'),
      h('select', { 'data-inbox-workspace': '', style: props.select, value: selected?.workspaceId ?? '', disabled: !ready || !workspaces.length,
        onChange: (event: ChangeEvent<HTMLSelectElement>) => choose(event.target.value) },
        !selected && h('option', { value: '' }, t('请选择工作区', 'Choose a workspace')),
        workspaces.map(row => h('option', { key: row.workspaceId, value: row.workspaceId },
          counts.get(labelKey(row)) === 1 ? row.label : row.label + ' · ' + row.workspaceId)))),
    !online ? h('div', { role: 'alert' }, t('连接已断开，重连后请核对设置。', 'Disconnected. Check settings after reconnecting.'))
      : ready && selected?.verified ? h(InboxScope, { ...props, t, key: JSON.stringify([epoch, selected.workspaceId]), workspaceId: selected.workspaceId,
      refresh: workspaceTick, invalidatePeer: () => reloadGlobal(n => n + 1) })
      : h('p', { style: props.hint }, t('工作区未核实，请检查工作区列表。', 'Workspace not verified. Check the workspace list.')),
    online && h(InboxScope, { ...props, t, key: epoch, workspaceId: null, refresh: globalTick, invalidatePeer: () => reloadWorkspace(n => n + 1) }))
}

function InboxScope(props: Scope): ReactElement {
  const { t, workspaceId, remote } = props
  const global = workspaceId === null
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
  return h('div', { 'data-inbox-scope': global ? 'global' : 'workspace', style: { marginTop: 12 } },
    !global && h('div', { style: { overflowWrap: 'anywhere' } }, t('目标工作区 ID：', 'Target workspace ID: '), h('bdi', null, workspaceId)),
    h('div', { style: line }, h('strong', null, label),
      saved && h('select', { 'aria-label': label, style: props.select, disabled: locked, value: draft === null ? 'inherit' : draft ? 'on' : 'off',
        onChange: (e: ChangeEvent<HTMLSelectElement>) => { setDraft(e.target.value === 'inherit' ? null : e.target.value === 'on'); setStatus('ready') } },
        !global && h('option', { value: 'inherit' }, t('继承全局', 'Inherit')), h('option', { value: 'on' }, on), h('option', { value: 'off' }, off)),
      h('button', { type: 'button', 'data-inbox-save': '', style, disabled: !saved || locked || draft === saved.enabled, onClick: save },
        global ? t('保存全局默认', 'Save global default') : t('保存工作区设置', 'Save workspace setting')),
      h('button', { type: 'button', 'data-inbox-reload': '', style, disabled: busy, onClick: () => reload(n => n + 1) }, t('重读', 'Reload'))),
    busy && h('progress'),
    saved && readOnly && h('div', null, t('只读。请检查工作区及插件版本后重读。', 'Read only. Check the workspace and plugin version, then reload.')),
    status === 'failed' && h('div', { role: 'alert' }, t('收件箱设置不可用。请检查连接和插件版本后重读。', 'Inbox settings unavailable. Check the connection and plugin version, then reload.')),
    status === 'unknown' ? h('div', { role: 'alert' }, t('保存未确认，配置可能已变更，请重读核对。', 'Save unconfirmed. Settings may have changed. Reload to verify.'))
      : saved && h('div', { role: 'status' }, status === 'saved' && t('已保存。', 'Saved. '), t('配置：', 'Configured: '), saved.configured ? on : off,
        saved.source === 'global' ? t(' · 来源：全局默认', ' · Source: global default') : t(' · 来源：工作区', ' · Source: workspace'),
        saved.reason === null ? t(' · 合格主会话使用短通知，仍须逐会话核权', ' · Short notices for eligible main sessions, subject to session access checks')
          : [t(' · 原生投递', ' · Native delivery'), reasons[saved.reason]].join(' · ')))
}
