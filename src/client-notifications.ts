import { createElement as h, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import type { ChangeEvent, CSSProperties, ReactElement } from 'react'
import { Button, Checkbox, Input } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ClientSessionSnapshot, SessionObservation } from './client.js'
import type { DecisionValue } from './controls/instrument-state.js'
import { localNotificationSoundFactory } from './client-notification-sounds.js'

/** Browser-only private module. No imports of Host/runtime and no work at module load. */
export const NOTIFICATION_PREFS_KEY = '@lmgatex/workflows:browser-notifications:v1'
export const NOTIFICATION_LEDGER_KEY = '@lmgatex/workflows:notification-attempts:v1'
const LOCK_NAME = '@lmgatex/workflows:notification-claim:v1'
export const NOTIFICATION_LEDGER_LIMIT = 256
const LEDGER_TTL = 24 * 60 * 60 * 1000
export interface BrowserNotificationPreferences {
  readonly sound: boolean
  readonly soundChoice: 'toast' | 'modal' | 'popup' | 'bubble'
  readonly soundSeconds: number
  readonly volume: number
  readonly toast: boolean
  readonly toastSeconds: number
  readonly desktop: boolean
}
export const DEFAULT_BROWSER_NOTIFICATION_PREFERENCES: BrowserNotificationPreferences = Object.freeze({ sound: false, soundChoice: 'toast', soundSeconds: 5, volume: 50, toast: true, toastSeconds: 8, desktop: false })
function integer(value: unknown, min: number, max: number): value is number { return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max }
export function parseBrowserNotificationPreferences(raw: unknown): BrowserNotificationPreferences {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('提醒设置格式无效')
  const p = raw as Record<string, unknown>
  if (Object.keys(p).some(key => !['sound', 'soundChoice', 'soundSeconds', 'volume', 'toast', 'toastSeconds', 'desktop'].includes(key)) || ('soundChoice' in p && !['toast', 'modal', 'popup', 'bubble'].includes(p.soundChoice as string)) || typeof p.sound !== 'boolean' || typeof p.toast !== 'boolean' || typeof p.desktop !== 'boolean' || !integer(p.soundSeconds, 1, 60) || !integer(p.volume, 0, 100) || !integer(p.toastSeconds, 0, 60)) throw new Error('声长须为 1–60 秒，音量 0–100，页面通知时长 0–60 秒（整数）')
  return Object.freeze({ sound: p.sound, soundChoice: (p.soundChoice ?? 'toast') as BrowserNotificationPreferences['soundChoice'], soundSeconds: p.soundSeconds, volume: p.volume, toast: p.toast, toastSeconds: p.toastSeconds, desktop: p.desktop })
}
const pendingUser = (value: DecisionValue): boolean => value.pending === true && value.addressee?.kind === 'user'
const rowKey = (row: { workflowId: string; decisionId: string }): string => JSON.stringify([row.workflowId, row.decisionId])
const notificationIdentity = (view: ClientSessionSnapshot): string => JSON.stringify([view.caller.kind, view.caller.principalId, view.caller.sessionId, view.instance.instrumentInstanceId, view.instance.ownerSessionId, view.instance.controlWorkspaceId])
/** Actual authenticated caller/instance only; neither policy display nor business text is identity. */
export function notificationScope(view: ClientSessionSnapshot): string | null {
  if (view.policy?.collaborationEnabled !== true) return null
  const r = view.records, i = view.instance, c = view.caller
  if (!r || !Array.isArray(r.decisions) || !Array.isArray(r.changes) || !r.scope || (r.scope.kind !== 'coordinator' && (r.scope.kind !== 'assigned' || !Array.isArray(r.scope.ticketIds))) || !view.policyGrants || !integer(view.policyGrants.revision, 0, Number.MAX_SAFE_INTEGER)) return null
  if (!i || !r.instance || !c || (c.kind === 'user' ? c.sessionId !== null : c.kind !== 'agent' || c.sessionId !== view.sessionId) || !c.principalId || !i.instrumentInstanceId || !i.ownerSessionId || !i.controlWorkspaceId || r.instance.instrumentInstanceId !== i.instrumentInstanceId || r.instance.ownerSessionId !== i.ownerSessionId || r.instance.controlWorkspaceId !== i.controlWorkspaceId || !integer(r.revision, 0, Number.MAX_SAFE_INTEGER)) return null
  return JSON.stringify([view.sessionId, c.kind, c.principalId, c.sessionId, i.instrumentInstanceId, i.ownerSessionId, i.controlWorkspaceId,
    r.scope.kind === 'coordinator' ? ['coordinator'] : ['assigned', r.scope.workflowId, [...r.scope.ticketIds].sort()],
    view.policyGrants.revision])
}
export interface DecisionNotificationEpisode {
  readonly id: string
  readonly scope: string
  readonly workflowId: string
  readonly decisionId: string
  readonly entryRevision: number
  readonly pendingCount: number
}
interface RowBaseline { readonly pending: boolean; readonly version: number; readonly entry: number | null }
export interface DecisionEpisodeUpdate { readonly episodes: readonly DecisionNotificationEpisode[]; readonly pendingCount: number | null; readonly diagnostic: string }
/** Fold from the last confirmed source DOCUMENT revision, never businessRevision or current row revision.
 * Unknown does not become an empty set. Rebaseline when continuity cannot be established. */
export class DecisionEpisodeTracker {
  private scope: string | null = null
  private revision = 0
  private rows = new Map<string, RowBaseline>()
  private current = false
  isCurrent(episode: DecisionNotificationEpisode): boolean { const row = this.rows.get(rowKey(episode)); return this.current && episode.scope === this.scope && row?.pending === true && row.entry === episode.entryRevision }
  update(view: ClientSessionSnapshot | null): DecisionEpisodeUpdate {
    const scope = view && notificationScope(view), r = view?.records
    if (!scope || !r || !r.decisions.every(row => row && typeof row.workflowId === 'string' && typeof row.decisionId === 'string' && row.value && integer(row.revision, 0, r.revision) && Array.isArray(row.history) && row.history.every(change => change && change.value && integer(change.revision, 0, row.revision))) || new Set(r.decisions.map(rowKey)).size !== r.decisions.length) { this.current = false; return { episodes: [], pendingCount: null, diagnostic: '读取或授权未知；未当作零项，暂停提醒' } }
    const pendingCount = r.decisions.filter(row => pendingUser(row.value)).length
    const baseline = (diagnostic: string): DecisionEpisodeUpdate => {
      this.scope = scope; this.revision = r.revision; this.current = true
      this.rows = new Map(r.decisions.map(row => [rowKey(row), { pending: pendingUser(row.value), version: row.revision, entry: null }]))
      return { episodes: [], pendingCount, diagnostic }
    }
    if (this.scope !== scope) return baseline(this.scope === null ? '初见积压 ' + pendingCount + ' 项；仅建立基线，不逐条补响' : 'Session、实例或授权范围已变化；重新建立基线，不补响旧事项')
    if (r.revision < this.revision) return baseline('源修订回退；连续性未知，重新建立基线')
    if (r.historyCoverage?.purged && r.historyCoverage.checkpointRevision > this.revision) return baseline('历史已清理且 checkpoint 跨过观察基线；无法证明阶段连续，重新建立基线')
    // Assigned snapshots filter EVERY historical version by authorization. A gap in the
    // document event sequence could hide an unauthorized transition, not just an idle tick.
    if (r.scope.kind === 'assigned' && r.revision > this.revision) {
      const revisions = new Set(r.changes.filter(e => e.revision > this.revision).map(e => e.revision))
      if (revisions.size !== r.revision - this.revision) return baseline('授权历史可能缺版本；无法证明连续，重新建立基线')
    }
    const episodes: DecisionNotificationEpisode[] = [], next = new Map<string, RowBaseline>()
    let incomplete = false
    for (const row of r.decisions) {
      const key = rowKey(row), old = this.rows.get(key), changes = row.history.filter(change => change.revision > this.revision).sort((a, b) => a.revision - b.revision)
      // A newly visible assigned row is NOT proof of creation; its first true may
      // be a ticket-scope update to a previously unauthorized pending decision.
      let pending: boolean | null = old?.pending ?? (r.scope.kind === 'coordinator' && !row.history.some(change => change.revision <= this.revision) ? false : null)
      let entry = old?.entry ?? null
      const anchor = row.history.find(change => change.revision === old?.version)
      const valid = row.revision <= this.revision ? !!old && old.version === row.revision :
        changes.length > 0 && changes[changes.length - 1]!.revision === row.revision && (!old || !!anchor && pendingUser(anchor.value) === old.pending || !!r.historyCoverage && r.historyCoverage.checkpointRevision <= this.revision)
      if (!valid) { incomplete = true; next.set(key, { pending: pendingUser(row.value), version: row.revision, entry: null }); continue }
      for (const change of changes) { const p = pendingUser(change.value); if (pending === null && p) incomplete = true; if (p && pending === false) entry = change.revision; if (!p) entry = null; pending = p }
      if (pending !== pendingUser(row.value)) { incomplete = true; entry = null }
      next.set(key, { pending: pendingUser(row.value), version: row.revision, entry })
      if (pendingUser(row.value) && entry !== null && entry > this.revision) episodes.push({ id: JSON.stringify([notificationIdentity(view!), row.workflowId, row.decisionId, entry]), scope, workflowId: row.workflowId, decisionId: row.decisionId, entryRevision: entry, pendingCount })
    }
    this.rows = next; this.revision = r.revision; this.current = true
    return { episodes, pendingCount, diagnostic: incomplete ? '部分事项历史不足；仅对可证明的新阶段提醒，其余重新建立基线' : '仅覆盖已挂载会话；当前授权历史已核验，后台可能节流' }
  }
}

/** All browser effects are injectable; tests must pass fake ports. Timer handles are opaque. */
export interface NotificationSound { state(): string; start(seconds: number, volume: number): Promise<void>; stop(): void }
export interface NotificationCapabilities { readonly secure: boolean; readonly audio: boolean; readonly desktop: 'unsupported' | NotificationPermission; readonly hidden: boolean }
export interface BrowserNotificationPorts {
  readonly storage?: Pick<Storage, 'getItem' | 'setItem'>
  readonly withLock?: (name: string, operation: () => Promise<boolean>) => Promise<boolean>
  readonly onStorage?: (listener: () => void) => () => void
  readonly capabilities: () => NotificationCapabilities
  readonly createSound?: (choice?: BrowserNotificationPreferences['soundChoice'], gesture?: boolean) => NotificationSound
  readonly requestDesktopPermission?: () => Promise<NotificationPermission>
  readonly showDesktop?: (title: string, body: string, onClick: () => void) => { close(): void }
  readonly now: () => number
  readonly later: (callback: () => void, milliseconds: number) => unknown
  readonly cancel: (handle: unknown) => void
}
/** Called lazily on mounting, not during module evaluation. No permission prompts here. */
export function createBrowserNotificationPorts(): BrowserNotificationPorts {
  const w = typeof window === 'undefined' ? undefined : window
  let storage: BrowserNotificationPorts['storage']
  try { storage = w?.localStorage } catch { /* denied storage is diagnosed below */ }
  const notification = w?.Notification, audio = w?.AudioContext
  const locks = w?.navigator?.locks
  return {
    ...(storage ? { storage } : {}),
    ...(locks ? { withLock: async (name: string, operation: () => Promise<boolean>) => await locks.request(name, operation) } : {}),
    ...(w && typeof w.addEventListener === 'function' && typeof w.removeEventListener === 'function' ? { onStorage: (listener: () => void) => { const handler = (event: StorageEvent) => { if (event.key === NOTIFICATION_PREFS_KEY || event.key === null) listener() }; w.addEventListener('storage', handler); return () => w.removeEventListener('storage', handler) } } : {}),
    capabilities: () => ({ secure: w?.isSecureContext === true, audio: !!audio, desktop: notification ? notification.permission : 'unsupported', hidden: w?.document?.visibilityState === 'hidden' }),
    ...(audio ? { createSound: localNotificationSoundFactory(audio) } : {}),
    ...(notification ? { requestDesktopPermission: () => notification.requestPermission(), showDesktop: (title: string, body: string, onClick: () => void) => { const notice = new notification(title, { body }); notice.onclick = onClick; return { close: () => { notice.onclick = null; notice.close() } } } } : {}),
    now: () => Date.now(), later: (callback, ms) => setTimeout(callback, ms), cancel: handle => clearTimeout(handle as ReturnType<typeof setTimeout>),
  }
}
// The shared center keeps bilingual entries; only the panel selects a locale.
const preferenceStatus = {
  stopped: ['已停止本浏览器当前铃声；未改变业务或已读状态', 'Sound stopped here. Read status and business data were not changed.'],
  browserOnly: ['仅本浏览器同源环境；不跨设备同步', 'This browser and origin only. Not synced.'],
  unconfirmed: ['开关不是送达证明', 'A switch does not confirm delivery.'],
  coordinated: ['Web Locks + 有界本地去重；仅协调尝试，不承诺送达 exactly-once', 'Web Locks and limited local deduplication coordinate attempts but cannot guarantee exactly-once delivery.'],
  bestEffort: ['跨标签 best-effort：缺少 Web Locks 或持久存储，可能重复', 'Web Locks or persistent storage unavailable. Other tabs may repeat notifications.'],
  loaded: ['设置仅保存在本浏览器同源环境；不跨设备同步', 'Settings apply to this browser and origin only, not other devices.'],
  readFailed: ['存储损坏或不可用；使用非持久安全初值，尚未保存', 'Storage damaged or unavailable. Using safe defaults in memory.'],
  saved: ['已保存到本浏览器同源环境（不跨设备同步）', 'Saved for this browser and origin only, not synced.'],
  writeFailed: ['保存失败；当前设置仅内存生效，刷新可能丢失', 'Storage write failed. Refreshing may discard changes.'],
  memoryOnly: ['持久存储不可用；跨标签 best-effort，可能重复', 'No persistent storage. Other tabs may repeat notifications.'],
  desktopUnavailable: ['桌面通知不可用：需安全环境与浏览器支持', 'Desktop alerts require a secure context and browser support.'],
  permissionFailed: ['桌面通知权限请求失败或被拒绝', 'Desktop permission request failed or was denied.'],
  ledgerReadFailed: ['去重存储损坏或不可用；仅内存 best-effort，跨标签可能重复', 'Deduplication storage unavailable. Other tabs may repeat notifications.'],
  ledgerWriteFailed: ['去重保存失败；仅内存 best-effort，跨标签可能重复', 'Deduplication write failed. Other tabs may repeat notifications.'],
  lockFailed: ['Web Locks 失败；退化为 best-effort，跨标签可能重复', 'Web Locks failed. Other tabs may repeat notifications.'],
  audioUnavailable: ['声音不可用：浏览器不支持 AudioContext', 'AudioContext unsupported.'],
  muted: ['音量为 0；本次静音，不解锁或播放声音', 'Volume is zero. Sound remains locked and silent.'],
  starting: ['声音已启动；浏览器/操作系统 静音仍可能阻止听见', 'Playback started but your browser or OS may be muted.'],
  blocked: ['声音被挂起或自动播放受限；请显式试听，后台也可能节流', 'Playback suspended or blocked. Preview to enable sound. Background activity may be throttled.'],
  started: ['声音已启动；不代表用户已听见', 'Playback started. Audibility is not confirmed.'],
  suspended: ['声音仍被挂起或不可用', 'Sound suspended or unavailable.'],
  autoplayFailed: ['声音启动失败或自动播放被拒绝', 'Playback failed or autoplay blocked.'],
  playbackFailed: ['声音启动失败或浏览器拒绝', 'Playback failed or the browser blocked it.'],
  desktopSkipped: ['桌面通知未发送：需显式授权、安全环境与浏览器支持', 'Desktop alerts require permission, a secure context and browser support.'],
  desktopAttempted: ['已尝试桌面通知；实际呈现/时长由浏览器和 OS 控制', 'Attempted desktop notification. The browser and OS control visibility and duration.'],
  desktopFailed: ['桌面通知构造失败；未确认送达', 'Desktop notification creation failed. Delivery unconfirmed.'],
  default: ['桌面通知权限：default；权限不代表已送达', 'Desktop permission: default. Delivery unconfirmed.'],
  denied: ['桌面通知权限：denied；权限不代表已送达', 'Desktop permission: denied. Delivery unconfirmed.'],
  granted: ['桌面通知权限：granted；权限不代表已送达', 'Desktop permission: granted. Delivery unconfirmed.'],
} as const
type StatusText = readonly [zh: string, en: string]
interface CenterState<T = string> { readonly preferences: BrowserNotificationPreferences; readonly storage: T; readonly delivery: T; readonly coordination: T; readonly capabilities: NotificationCapabilities }
interface Attempt { readonly id: string; readonly at: number }
/** Shared preferences/BOUNDED attempt ledger only. It owns no Session observers or polling. */
export class BrowserNotificationCenter {
  private state: CenterState
  private panelState: CenterState<StatusText>
  private readonly listeners = new Set<() => void>()
  private stopStorage: (() => void) | undefined
  private memory: Attempt[] = []
  private readonly soundStops = new Set<() => void>()
  registerSoundStop(stop: () => void): () => void { this.soundStops.add(stop); return () => { this.soundStops.delete(stop) } }
  stopAllSounds(): void { for (const stop of this.soundStops) stop(); this.report(preferenceStatus.stopped) }
  constructor(readonly ports: BrowserNotificationPorts) {
    this.panelState = { preferences: DEFAULT_BROWSER_NOTIFICATION_PREFERENCES, storage: preferenceStatus.browserOnly, delivery: preferenceStatus.unconfirmed, coordination: ports.withLock && ports.storage ? preferenceStatus.coordinated : preferenceStatus.bestEffort, capabilities: ports.capabilities() }
    this.state = this.snapshot()
    this.load()
  }
  private snapshot(): CenterState {
    const { storage, delivery, coordination } = this.panelState
    return { ...this.panelState, storage: storage[0], delivery: delivery[0], coordination: coordination[0] }
  }
  getPanelSnapshot = (): CenterState<StatusText> => this.panelState
  getSnapshot = (): CenterState => this.state
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    if (this.listeners.size === 1) this.stopStorage = this.ports.onStorage?.(() => this.load())
    return () => { this.listeners.delete(listener); if (!this.listeners.size) { this.stopStorage?.(); this.stopStorage = undefined } }
  }
  private patch(patch: Partial<CenterState<StatusText>>): void {
    this.panelState = { ...this.panelState, ...patch }
    this.state = this.snapshot()
    for (const listener of this.listeners) listener()
  }
  report(delivery: string | StatusText): void {
    this.patch({ delivery: typeof delivery === 'string' ? [delivery, delivery] : delivery, capabilities: this.ports.capabilities() })
  }
  private load(): void {
    try {
      if (!this.ports.storage) throw new Error('不可用')
      const raw = this.ports.storage.getItem(NOTIFICATION_PREFS_KEY)
      this.patch({ preferences: raw === null ? DEFAULT_BROWSER_NOTIFICATION_PREFERENCES : parseBrowserNotificationPreferences(JSON.parse(raw)), storage: preferenceStatus.loaded })
    } catch { this.patch({ preferences: DEFAULT_BROWSER_NOTIFICATION_PREFERENCES, storage: preferenceStatus.readFailed }) }
  }
  save(raw: unknown): boolean {
    const preferences = parseBrowserNotificationPreferences(raw)
    try { if (!this.ports.storage) throw new Error('不可用'); this.ports.storage.setItem(NOTIFICATION_PREFS_KEY, JSON.stringify(preferences)); this.patch({ preferences, storage: preferenceStatus.saved }); return true }
    catch { this.patch({ preferences, storage: preferenceStatus.writeFailed, coordination: preferenceStatus.memoryOnly }); return false }
  }
  /** Call ONLY in the explicit permission button handler; mount/save/delivery never call it. */
  async requestDesktopPermission(): Promise<void> {
    if (!this.ports.capabilities().secure || !this.ports.requestDesktopPermission) { this.report(preferenceStatus.desktopUnavailable); return }
    try { const permission = await this.ports.requestDesktopPermission(); this.report(preferenceStatus[permission]) }
    catch { this.report(preferenceStatus.permissionFailed) }
  }
  async claim(id: string, current: () => boolean): Promise<boolean> {
    const operation = async (): Promise<boolean> => {
      if (!current()) return false
      const now = this.ports.now(), fresh = (rows: Attempt[]): Attempt[] => rows.filter(row => row.at <= now && now - row.at < LEDGER_TTL).slice(-NOTIFICATION_LEDGER_LIMIT)
      this.memory = fresh(this.memory)
      let persisted: Attempt[] = []
      try {
        if (!this.ports.storage) throw new Error('storage unavailable')
        const raw = this.ports.storage.getItem(NOTIFICATION_LEDGER_KEY)
        if (raw !== null) {
          const parsed: unknown = JSON.parse(raw)
          if (!Array.isArray(parsed) || parsed.length > NOTIFICATION_LEDGER_LIMIT || !parsed.every(row => row && typeof row.id === 'string' && row.id.length <= 4096 && integer(row.at, 0, Number.MAX_SAFE_INTEGER))) throw new Error('invalid attempt ledger')
          persisted = fresh(parsed as Attempt[])
        }
      } catch { this.patch({ coordination: preferenceStatus.ledgerReadFailed }) }
      if (this.memory.some(row => row.id === id) || persisted.some(row => row.id === id)) return false
      const entry = { id, at: now }; this.memory = [...this.memory, entry].slice(-NOTIFICATION_LEDGER_LIMIT)
      try {
        if (!this.ports.storage || id.length > 4096) throw new Error('storage unavailable')
        this.ports.storage.setItem(NOTIFICATION_LEDGER_KEY, JSON.stringify([...persisted, entry].slice(-NOTIFICATION_LEDGER_LIMIT)))
      } catch { this.patch({ coordination: preferenceStatus.ledgerWriteFailed }) }
      return true
    }
    if (this.ports.withLock) {
      try { return await this.ports.withLock(LOCK_NAME, operation) }
      catch { this.patch({ coordination: preferenceStatus.lockFailed }) }
    }
    return operation()
  }
}
let browserCenter: BrowserNotificationCenter | undefined
function defaultCenter(): BrowserNotificationCenter { return browserCenter ??= new BrowserNotificationCenter(createBrowserNotificationPorts()) }

/** One mounted owner of transient audio/OS notices. Nothing writes business/read/hidden state. */
export class MountedNotificationDelivery {
  private sound: NotificationSound | undefined
  private soundTimer: unknown
  private readonly desktops = new Map<{ close(): void }, () => boolean>()
  private soundCurrent: (() => boolean) | undefined
  private disposed = false
  constructor(readonly center: BrowserNotificationCenter) {}
  private releaseSoundStop: (() => void) | undefined
  isActive(): boolean { return !this.disposed }
  mount(): void { this.disposed = false; this.releaseSoundStop ??= this.center.registerSoundStop(this.stopSound) }
  reconcile(): void {
    if (this.soundCurrent && !this.soundCurrent()) this.stopSound()
    for (const [notice, current] of this.desktops) if (!current()) { notice.close(); this.desktops.delete(notice) }
  }
  applyPreferences(): void { const p = this.center.getSnapshot().preferences; if (!p.sound) this.stopSound(); if (!p.desktop) this.closeDesktops() }
  stopSound = (): void => { if (this.soundTimer !== undefined) this.center.ports.cancel(this.soundTimer); this.soundTimer = undefined; this.sound?.stop(); this.sound = undefined; this.soundCurrent = undefined }
  private closeDesktops(): void { for (const notice of this.desktops.keys()) notice.close(); this.desktops.clear() }
  clear(): void { this.stopSound(); this.closeDesktops() }
  preview(preferences = this.center.getSnapshot().preferences, gesture = true): void {
    this.stopSound()
    if (this.disposed) return
    this.releaseSoundStop ??= this.center.registerSoundStop(this.stopSound)
    const ports = this.center.ports
    if (!ports.createSound) { this.center.report(preferenceStatus.audioUnavailable); return }
    try {
      const sound = ports.createSound(preferences.soundChoice, gesture); this.sound = sound
      this.soundTimer = ports.later(() => this.stopSound(), preferences.soundSeconds * 1000)
      const playing = sound.start(preferences.soundSeconds, preferences.volume)
      this.center.report(preferences.volume === 0 ? preferenceStatus.muted : sound.state() === 'running' ? preferenceStatus.starting : preferenceStatus.blocked)
      void playing.then(() => { if (this.sound === sound && !this.disposed) this.center.report(preferences.volume === 0 ? preferenceStatus.muted : sound.state() === 'running' ? preferenceStatus.started : preferenceStatus.suspended) }, () => { if (this.sound === sound) { this.stopSound(); this.center.report(preferenceStatus.autoplayFailed) } })
    } catch { this.stopSound(); this.center.report(preferenceStatus.playbackFailed) }
  }
  async deliver(episode: DecisionNotificationEpisode, current: () => boolean, onOpen: () => void): Promise<boolean> {
    const valid = (): boolean => !this.disposed && current()
    const p = this.center.getSnapshot().preferences
    if (!valid() || !p.sound && !p.toast && !p.desktop || !await this.center.claim(episode.id, valid) || !valid()) return false
    const preferences = this.center.getSnapshot().preferences
    if (preferences.sound) { this.preview(preferences, false); this.soundCurrent = valid }
    if (preferences.desktop) {
      const ports = this.center.ports, capabilities = ports.capabilities()
      if (!capabilities.secure || capabilities.desktop !== 'granted' || !ports.showDesktop) this.center.report(preferenceStatus.desktopSkipped)
      else try {
        const notice = ports.showDesktop('DSH 待你裁决', '检测时授权会话有 ' + episode.pendingCount + ' 项待用户裁决。请回到页面查看。', () => { if (valid()) onOpen() })
        this.desktops.set(notice, valid)
        // Bound browser handles even when the OS retains the visible notification longer.
        if (this.desktops.size > 8) { const first = this.desktops.keys().next().value!; first.close(); this.desktops.delete(first) }
        this.center.report(preferenceStatus.desktopAttempted)
      } catch { this.center.report(preferenceStatus.desktopFailed) }
    }
    return preferences.toast
  }
  dispose(): void { if (this.disposed) return; this.disposed = true; this.releaseSoundStop?.(); this.releaseSoundStop = undefined; this.clear() }
}

export function BrowserNotificationPreferencesPanel(props: { readonly center?: BrowserNotificationCenter; readonly text?: (zh: string, en: string) => string }): ReactElement {
  const t = props.text ?? ((zh: string) => zh)
  const status = (message: StatusText) => t(...message)
  const center = useMemo(() => props.center ?? defaultCenter(), [props.center])
  const saved = useSyncExternalStore(center.subscribe, center.getPanelSnapshot, center.getPanelSnapshot)
  const [draft, setDraft] = useState(saved.preferences)
  const [message, setMessage] = useState<'initial' | 'saved' | 'restored' | 'failed' | 'invalid'>('initial')
  const preview = useMemo(() => new MountedNotificationDelivery(center), [center])
  useEffect(() => { preview.mount(); return () => preview.dispose() }, [preview])
  const accent = 'var(--dsw-alias-state-business-primary, #4176e6)'
  const accentText = 'color-mix(in srgb, ' + accent + ' 85%, var(--dsw-alias-label-primary, CanvasText))'
  const description: CSSProperties = { margin: 0, color: 'var(--dsw-alias-label-secondary)', fontSize: 13, lineHeight: 1.6 }
  const channel: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0, margin: 0, padding: '16px 20px', border: '1px solid var(--dsw-alias-border-l2)', borderRadius: 12, background: 'var(--dsw-alias-bg-layer-1)' }
  const legend: CSSProperties = { padding: '0 6px', fontSize: 15, fontWeight: 650, color: accentText }
  const actions: CSSProperties = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, minWidth: 0 }
  const number = (key: 'soundSeconds' | 'volume' | 'toastSeconds', label: string, min: number, max: number): ReactElement => h('label', { style: { display: 'grid', gap: 6, width: '16rem', maxWidth: '100%', minWidth: 0, fontSize: 13 } }, label,
    h(Input, { 'aria-label': label, type: 'number', min, max, step: 1, value: Number.isNaN(draft[key]) ? '' : draft[key], onChange: (event: ChangeEvent<HTMLInputElement>) => setDraft({ ...draft, [key]: event.target.value === '' ? NaN : Number(event.target.value) }) }))
  const caps = saved.capabilities
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved.preferences)
  const draftColor = 'color-mix(in srgb, var(--dsw-alias-state-warn-label, #dd8629) 65%, var(--dsw-alias-label-primary, CanvasText))'
  // A later edit supersedes old success feedback, but never hides an error.
  const feedback = dirty && (message === 'saved' || message === 'restored') ? t('提醒草稿尚未保存', 'Notification draft not saved')
    : message === 'saved' ? t('本浏览器提醒已独立保存', 'Preferences saved in this browser')
    : message === 'restored' ? t('已恢复当前本浏览器设置', 'Browser preferences restored')
    : message === 'failed' ? t('保存失败；仅本页内存生效', 'Save failed; in memory only')
    : message === 'invalid' ? t('Error: 声长须为 1–60 秒，音量 0–100，页面通知时长 0–60 秒（整数）', 'Use whole numbers: duration 1–60 seconds, volume 0–100, in-page alerts 0–60 seconds.')
    : t('个人提醒独立保存，不修改协作策略或所有者通知配置', 'Saved separately from collaboration policy and owner notifications')
  return h('section', { 'aria-label': t('本浏览器提醒', 'Browser preferences'), style: { display: 'grid', gap: 16, minWidth: 0, color: 'var(--dsw-alias-label-primary)', overflowWrap: 'anywhere' } },
    h('header', { style: { display: 'grid', gap: 8 } },
      h('h3', { style: { margin: 0, paddingLeft: 10, borderLeft: '3px solid ' + accent, color: accentText, fontSize: 18, fontWeight: 650 } }, t('本浏览器提醒', 'Browser preferences')),
      h('p', { style: description }, t('仅当前同源浏览器环境保存，不承诺账号隔离、跨设备同步。只覆盖宿主仍挂载的会话（包括保留挂载的后台标签）；未打开、取消挂载或关闭网页不覆盖。与所有显示位置开关无关。', 'Saved for this origin in this browser, not per account or across devices. Only mounted sessions are covered, including mounted background tabs. Display switches do not control notifications.'))),
    h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))', alignItems: 'start', gap: 16, minWidth: 0 } },
      h('fieldset', { style: channel },
        h('legend', { style: legend }, t('声音提醒', 'Sound')),
        h(Checkbox, { label: t('声音通知', 'Sound notifications'), checked: draft.sound, onChange: sound => setDraft({ ...draft, sound }) }),
        h('p', { style: description }, t('本地 CC0 作者音频；时长是含静音间隔的提醒预算，不拉伸或叠音。请显式试听解锁声音，浏览器/OS 仍可能静音或节流。', 'Local CC0 audio. Duration includes pauses; sounds are not stretched or layered. Preview to enable sound. Browser and OS limits still apply.')),
        h('label', { style: { display: 'grid', gap: 6, maxWidth: '100%', fontSize: 13 } }, t('铃声选择', 'Notification tone'),
          h('select', { 'aria-label': t('铃声选择', 'Notification tone'), value: draft.soundChoice, style: { maxWidth: '100%', color: 'var(--dsw-alias-label-primary)', background: 'var(--dsw-alias-bg-layer-1)', border: '1px solid var(--dsw-alias-border-l2)', borderRadius: 6, padding: 8 }, onChange: (event: ChangeEvent<HTMLSelectElement>) => { preview.stopSound(); setDraft({ ...draft, soundChoice: event.target.value as BrowserNotificationPreferences['soundChoice'] }) } },
            ...[['toast', t('三音上行 · Toast（默认）', 'Rising triad · Toast (default)')], ['modal', t('五度双音 · Modal', 'Fifth · Modal')], ['popup', t('上滑音 · Pop-up', 'Glide · Pop-up')], ['bubble', t('八度上滑 · Bubble', 'Octave · Bubble')]].map(([key, label]) => h('option', { key, value: key }, label)))),
        h('div', { style: { ...actions, alignItems: 'flex-start', gap: 16 } },
          h('div', { style: { display: 'grid', gap: 8, minWidth: 0, maxWidth: '100%' } },
            number('soundSeconds', t('铃声持续秒数', 'Duration in seconds'), 1, 60),
            h('div', { style: actions }, ...[3, 5, 10, 30].map(soundSeconds => h(Button, { key: soundSeconds, type: 'button', variant: 'outline', size: 'sm', onClick: () => setDraft({ ...draft, soundSeconds }) }, soundSeconds + t(' 秒', ' s'))))),
          number('volume', t('音量百分比', 'Volume (%)'), 0, 100)),
        h('p', { role: 'status', 'aria-label': t('声音状态', 'Sound status'), style: description }, status(saved.delivery)),
        h('div', { style: actions },
          h(Button, { type: 'button', variant: 'outline', onClick: () => { try { preview.preview(parseBrowserNotificationPreferences(draft)) } catch { setMessage('invalid') } } }, t('试听', 'Preview')),
          h(Button, { type: 'button', variant: 'ghost', onClick: () => center.stopAllSounds() }, t('停止当前铃声', 'Stop sound')))),
      h('fieldset', { style: channel },
        h('legend', { style: legend }, t('页面内提醒', 'In-page alerts')),
        h(Checkbox, { label: t('页面内通知', 'In-page notifications'), checked: draft.toast, onChange: toast => setDraft({ ...draft, toast }) }),
        h('p', { style: description }, t('页面内显示非模态提醒，不抢焦点；0 秒表示手动关闭。', 'Alerts do not take focus. Use zero for manual dismissal.')),
        number('toastSeconds', t('页面通知关闭秒数（0 为手动）', 'Dismiss after seconds (0 for manual)'), 0, 60)),
      h('fieldset', { style: channel },
        h('legend', { style: legend }, t('桌面提醒', 'Desktop alerts')),
        h(Checkbox, { label: t('桌面通知', 'Desktop notifications'), checked: draft.desktop, onChange: desktop => setDraft({ ...draft, desktop }) }),
        h('p', { style: description }, t('需显式请求浏览器权限；开启开关不代表已获权限或通知已送达。', 'Request browser permission separately. This switch does not grant permission or confirm delivery.')),
        h('div', { style: actions }, h(Button, { type: 'button', variant: 'outline', onClick: () => { void center.requestDesktopPermission() } }, t('请求桌面通知权限', 'Request desktop permission'))))),
    h('footer', { style: { display: 'grid', gap: 8, paddingTop: 16, borderTop: '1px solid var(--dsw-alias-border-l2)' } },
      h('p', { style: description }, t('个人提醒独立保存，仅影响本浏览器，不修改协作策略或所有者通知配置。', 'These settings affect only this browser, not collaboration policy or owner notifications.')),
      h('div', { style: actions },
        h(Button, { type: 'button', variant: 'primary', onClick: () => { try { setMessage(center.save(draft) ? 'saved' : 'failed') } catch { setMessage('invalid') } } }, t('保存本浏览器提醒', 'Save browser preferences')),
        h(Button, { type: 'button', variant: 'outline', onClick: () => { setDraft(saved.preferences); setMessage('restored') } }, t('恢复当前提醒设置', 'Restore browser preferences'))),
      h('p', { role: 'status', style: { ...description, color: dirty ? draftColor : 'var(--dsw-alias-label-primary)' } },
        dirty ? h('strong', null, t('有未保存的提醒更改 · ', 'Unsaved notification changes · ')) : null, feedback),
      h('p', { role: 'status', style: description }, status(saved.storage))),
    h('details', { style: { fontSize: 13, lineHeight: 1.6 } }, h('summary', { style: { cursor: 'pointer', color: 'var(--dsw-alias-label-secondary)' } }, t('提醒能力与限制', 'Capabilities and limits')),
      h('div', { style: { display: 'grid', gap: 12, minWidth: 0, paddingTop: 12 } },
        h('div', { style: actions }, h(Button, { type: 'button', variant: 'outline', size: 'sm', onClick: () => center.report(saved.delivery) }, t('重新检查提醒能力', 'Check again'))),
        h('p', { style: description }, t('上次检查：安全环境：', 'Last check: secure context: ') + caps.secure + t('；AudioContext：', '; AudioContext: ') + caps.audio + t('；桌面权限：', '; desktop permission: ') + caps.desktop + t('；后台：', '; background: ') + caps.hidden + t('（隐藏页面/OS 可能节流）', ' (background activity may be throttled)')),
        h('p', { style: description }, status(saved.delivery)), h('p', { style: description }, status(saved.coordination)),
        h('p', { style: description }, t('桌面通知只发送泛化标题与数量，不含裁决正文；时长由浏览器/操作系统控制。不提供关闭浏览器后的后台推送。', 'Desktop alerts show a generic title and count only. The browser or OS controls duration. No push notifications after closing the browser.')),
        h('p', { style: description }, t('有界去重保存最近 256 个尝试身份，最长 24 小时，不存业务正文；过期、清存储、崩溃或能力降级都不承诺 exactly-once。', 'The last 256 attempts are retained for up to 24 hours without business content. Expiry, storage loss, crashes or reduced capabilities may cause duplicates.')))))
}

/** Mount in an independent strict Session utility seat; never under display-policy gates. */
interface DecisionNotificationsProps { readonly sessionId: string; readonly observer: SessionObservation; readonly onOpenDecision: (workflowId: string, decisionId: string) => void; readonly center?: BrowserNotificationCenter; readonly isEligible?: (view: ClientSessionSnapshot) => boolean }
export function DecisionNotifications(props: DecisionNotificationsProps): ReactElement | null {
  // A keyed child makes a Session/observer replacement a hard lifetime boundary.
  return h(MountedDecisionNotifications, { ...props, key: props.sessionId })
}
function MountedDecisionNotifications(props: DecisionNotificationsProps): ReactElement | null {
  const center = useMemo(() => props.center ?? defaultCenter(), [props.center])
  const observation = useSyncExternalStore(props.observer.subscribe, props.observer.getSnapshot, props.observer.getSnapshot)
  const settings = useSyncExternalStore(center.subscribe, center.getSnapshot, center.getSnapshot)
  const tracker = useMemo(() => new DecisionEpisodeTracker(), [props.observer, props.sessionId])
  const delivery = useMemo(() => new MountedNotificationDelivery(center), [center, props.observer, props.sessionId])
  const timers = useMemo(() => new Map<string, { readonly episode: DecisionNotificationEpisode; readonly handle: unknown }>(), [delivery])
  const [toasts, setToasts] = useState<readonly DecisionNotificationEpisode[]>([])
  const [diagnostic, setDiagnostic] = useState('读取中；提醒仅覆盖已挂载会话')
  useEffect(() => props.observer.retain(), [props.observer])
  useEffect(() => { delivery.mount(); return () => { delivery.dispose(); for (const timer of timers.values()) center.ports.cancel(timer.handle); timers.clear() } }, [delivery, timers, center])
  useEffect(() => { delivery.applyPreferences() }, [delivery, settings.preferences])
  const candidate = observation.status === 'ready' && props.observer.sessionId === props.sessionId && observation.value.sessionId === props.sessionId ? observation.value : null
  const ready = candidate !== null && props.isEligible?.(candidate) !== false ? candidate : null
  const scope = ready && notificationScope(ready)
  const current = (episode: DecisionNotificationEpisode): boolean => {
    const latest = props.observer.getSnapshot()
    return latest.status === 'ready' && latest.value.sessionId === props.sessionId && props.isEligible?.(latest.value) !== false && notificationScope(latest.value) === episode.scope && tracker.isCurrent(episode) && latest.value.records?.decisions.some(row => row && row.value && rowKey(row) === rowKey(episode) && pendingUser(row.value)) === true
  }
  const dismiss = (id: string): void => { const timer = timers.get(id); if (timer !== undefined) center.ports.cancel(timer.handle); timers.delete(id); setToasts(rows => rows.filter(row => row.id !== id)) }
  useEffect(() => {
    const update = tracker.update(ready); setDiagnostic(update.diagnostic)
    // Reading failure/revocation and scope changes stop all old transient effects.
    delivery.reconcile()
    setToasts(rows => rows.filter(current))
    for (const [id, timer] of timers) { if (!current(timer.episode)) { center.ports.cancel(timer.handle); timers.delete(id) } }
    for (const episode of update.episodes) void delivery.deliver(episode, () => current(episode), () => props.onOpenDecision(episode.workflowId, episode.decisionId)).then(show => {
      if (!show || !delivery.isActive() || !current(episode)) return
      setToasts(rows => [...rows.filter(row => row.id !== episode.id), episode].slice(-3))
      const seconds = center.getSnapshot().preferences.toastSeconds
      if (seconds > 0) {
        timers.set(episode.id, { episode, handle: center.ports.later(() => dismiss(episode.id), seconds * 1000) })
        while (timers.size > 3) { const oldest = timers.keys().next().value!; center.ports.cancel(timers.get(oldest)!.handle); timers.delete(oldest) }
      }
    })
  }, [observation, ready, props.observer, tracker, delivery])
  useEffect(() => { if (!settings.preferences.toast) { setToasts([]); for (const timer of timers.values()) center.ports.cancel(timer.handle); timers.clear() } }, [settings.preferences.toast, center, timers])
  if (candidate !== null && (ready === null || ready.policy.collaborationEnabled !== true)) return null
  return h('div', { 'aria-label': '待用户裁决提醒', style: { minWidth: 0 } },
    h('details', null, h('summary', null, '提醒状态'), h('p', { role: 'status' }, diagnostic), h('p', null, settings.delivery), h('p', null, settings.coordination)),
    scope && settings.preferences.toast ? toasts.filter(row => row.scope === scope && current(row)).map(episode => h('div', { key: episode.id, role: 'status', 'aria-label': '新待用户裁决', style: { overflowWrap: 'anywhere', maxWidth: '28rem' } },
      h('span', null, '新待你裁决事项（检测时 ' + episode.pendingCount + ' 项）'),
      h(Button, { type: 'button', onClick: () => { if (current(episode)) props.onOpenDecision(episode.workflowId, episode.decisionId) } }, '打开裁决详情'),
      h(Button, { type: 'button', onClick: () => dismiss(episode.id) }, '关闭提醒'),
      h(Button, { type: 'button', onClick: delivery.stopSound }, '停止铃声'))) : null)
}
