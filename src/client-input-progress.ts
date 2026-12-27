import { createElement as h, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, ReactElement } from 'react'
import type { DecisionText } from './client-recommendation-policy.js'
import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol'
import { workflowReferenceSummaryLine } from './client-task-progress.js'
import { decisionSettings, InputOverview, inputWindow, recordCounts, type WindowLabel } from './client-input-overview.js'
import type { DeliveryFilter } from './client-delivery-map.js'
import type { DeliveryNavigation } from './client.js'
import { parseInputProgress } from './controls/remote-contract.js'
import type { InputProgress, TeamSummary } from './controls/remote-contract.js'

type StandardChoice = 'T' | 'S' | 'M' | 'pending' | 'awaiting'
export type InputProgressChoice = StandardChoice | DeliveryFilter | 'settings'
export const teamMemberCountText = (team: Extract<TeamSummary, { role: 'lead' }>): string => '成员 ' + (team.used ?? '未知')
export function teamDeliveryText(team: Extract<TeamSummary, { role: 'lead' }>, t: DecisionText = zh => zh): string {
  const d = team.delivery
  const count = (label: string, n: number | null) => n === 0 ? '' : label + ' ' + (n ?? t('未知', 'Unknown'))
  const values = !d ? [count(t('成员', 'Members'), team.used)] : [
    count(t('关联负责人', 'Owners'), d.owners), count(t('待核', 'Review'), d.review),
    count(t('等待', 'Waiting'), d.waiting), count(t('候选报告', 'Candidates'), d.candidates),
  ]
  return values.filter(Boolean).join(' · ') || t('团队成员', 'Team members')
}
export function teamInputHint(team: TeamSummary | undefined, decisionOnly = false, t: DecisionText = zh => zh): string | null {
  if (team?.role !== 'member' && team?.role !== 'unknown') return null
  if (decisionOnly) return t('当前会话无法查看裁决。请切换至主会话或刷新重试。', 'Decisions are unavailable here. Switch to the main session or refresh to try again.')
  return team.role === 'member'
    ? t('团队成员：请使用原生共享任务和消息，任务占位与裁决在主会话处理。', 'Team member: use shared tasks and messages. Switch to the main session for task occupancy and decisions.')
    : t('团队角色未知；不显示旧窗口或裁决。请核对主会话并刷新重试。', 'Team role unknown. Previous windows and decisions are hidden. Check the main session and refresh to try again.')
}
export type ReadInputProgress = (sessionId: string, signal: AbortSignal) => Promise<RemoteResult<InputProgress>>
type ProgressStatus = { state: 'ready'; value: InputProgress } | { state: 'loading' | 'unavailable' | 'unsupported' }
const LOADING: ProgressStatus = { state: 'loading' }
const INTERVAL = 15_000
const DEADLINE = 10_000

/** Keep one physical read. Only a Host-proved instance scope can outlive a business version.
 * A revoked cut may not publish; repeated invalidations replace, never append, the waiter. */
export function useInputProgress(read: ReadInputProgress | undefined, sessionId: string, proof: string | null, active: boolean, scope?: string): ProgressStatus {
  const key = !active || proof === null ? null : scope === undefined ? 'version:' + proof : 'instance:' + scope
  const cut = useMemo(() => ({ sessionId, key, read }), [sessionId, key, read])
  const [sample, setSample] = useState<{ cut: typeof cut; status: ProgressStatus }>()
  const [unsupported, setUnsupported] = useState<{ read: ReadInputProgress }>()
  type Flight = { expires: number; next?: () => void }
  const pending = useRef<Flight | undefined>(undefined)
  const refresh = useRef<(() => void) | undefined>(undefined)
  useEffect(() => {
    if (read === undefined || unsupported?.read === read || cut.key === null) return
    let live = true, timer: ReturnType<typeof setTimeout> | undefined, request: AbortController | undefined
    let deadline: ReturnType<typeof setTimeout> | undefined
    const fail = (): void => { if (live) setSample({ cut, status: { state: 'unavailable' } }) }
    function start(): void {
      if (!live) return
      clearTimeout(timer)
      const occupied = pending.current
      if (occupied !== undefined) {
        occupied.next = start
        // A prior scope can ignore abort. Do not strand the new reader in loading.
        if (!request) timer = setTimeout(fail, Math.max(0, occupied.expires - Date.now()))
        return
      }
      const current = new AbortController()
      request = current
      const expires = Date.now() + DEADLINE
      const flight: Flight = { expires }
      pending.current = flight
      deadline = setTimeout(() => { current.abort(); fail() }, DEADLINE)
      void Promise.resolve().then(() => {
        current.signal.throwIfAborted()
        return read!(sessionId, current.signal)
      }).then(result => {
        if (!live || current.signal.aborted) return
        if (Date.now() >= expires) { fail(); return }
        if (!result.ok) {
          if (result.error.code === 'gateway/invocation-unavailable' || result.error.code === 'gateway/method-unavailable') setUnsupported({ read: read! })
          else fail()
          return
        }
        const value = parseInputProgress(result.value)
        if (Date.now() >= expires || value.sessionId !== sessionId) { fail(); return }
        setSample({ cut, status: { state: 'ready', value } })
      }).catch(fail).finally(() => {
        clearTimeout(deadline); deadline = undefined
        pending.current = undefined
        request = undefined
        if (flight.next !== undefined) flight.next()
        else if (live) timer = setTimeout(start, typeof document !== 'undefined' && document.visibilityState === 'hidden' ? INTERVAL * 2 : INTERVAL)
      })
    }
    refresh.current = start
    return () => {
      live = false; refresh.current = undefined
      clearTimeout(timer); clearTimeout(deadline); request?.abort()
      if (pending.current?.next === start) delete pending.current.next
    }
  }, [read, sessionId, cut, unsupported])
  // A newer business version schedules one trailing refresh instead of aborting this one.
  useEffect(() => { refresh.current?.() }, [proof, cut, unsupported])
  if (unsupported !== undefined && unsupported.read === read) return { state: 'unsupported' }
  return sample?.cut === cut ? sample.status : LOADING
}

type ChoiceLabels = Record<StandardChoice, { readonly entrance: string; readonly color: string }>
interface CompactProps extends DeliveryNavigation {
  readonly t: DecisionText
  readonly decisionCount: number | null | undefined
  readonly status: ProgressStatus
  readonly authorized: (view: InputProgress) => boolean
  readonly select: (choice: InputProgressChoice, returnFocus: boolean) => void
  readonly showFull: () => void
  readonly restoreFocus: (section: HTMLElement) => void
  readonly openDetails: () => void
  readonly rightPanel: boolean
  readonly regionId: string
  readonly labels: ChoiceLabels
  readonly style: CSSProperties
  readonly buttonStyle: CSSProperties
}

export function CompactInputProgress(props: CompactProps): ReactElement {
  const { t } = props
  const element = useRef<HTMLElement | null>(null)
  useLayoutEffect(() => { if (element.current !== null) props.restoreFocus(element.current) })
  const section = (children: ReactElement): ReactElement => h('section', { ref: element, 'aria-label': '协作进度摘要', style: props.style }, children)
  if (props.status.state !== 'ready' || !props.authorized(props.status.value)) {
    const count = props.decisionCount
    const waiting = count != null && count > 0
    return section(h('div', null,
      waiting ? h('strong', { role: 'status', style: { color: props.labels.pending.color } }, '待你裁决 ' + count) : null,
      h('p', { role: 'status' }, props.status.state === 'loading' ? '正在加载协作进度…' : '协作进度暂不可用，正在恢复。'),
      waiting || props.status.state === 'unavailable' ? h('button', { type: 'button', style: props.buttonStyle, onClick: props.showFull, 'aria-label': '查看完整协作摘要' }, '查看完整协作摘要') : null))
  }
  const { value } = props.status
  const hint = teamInputHint(value.team, value.policy.decisionOnly, t)
  if (hint !== null) return section(h('p', { role: 'status' }, hint))
  const decisionOnly = value.policy.decisionOnly === true
  const data = value.records, summary = data?.summary, windows = value.windows
  const count = (n: number | undefined): string => n === undefined ? '未知' : String(n)
  const pick = (choice: StandardChoice, text: string | WindowLabel, label = props.labels[choice].entrance): ReactElement =>
    h('button', { key: choice, type: 'button', 'aria-label': label, 'aria-expanded': false, 'data-input-entrance': choice,
      ...(typeof text === 'string' ? { children: text } : text),
      'aria-controls': props.regionId, style: { color: props.labels[choice].color },
      onClick: (event: React.MouseEvent<HTMLButtonElement>) => {
        if (props.authorized(value)) props.select(choice, event.currentTarget.ownerDocument.activeElement === event.currentTarget)
      } })
  const windowEntry = (choice: 'T' | 'S') => inputWindow(choice, windows, value.deliveryMap, t, pick, windows?.S.countKnown !== false)
  const rows = data?.workflows ?? [], visible = props.rightPanel ? rows.slice(0, 2) : rows
  const policy = value.ownerDecisionPolicy
  const pending = props.decisionCount === undefined ? summary?.pendingUserDecisionCount : props.decisionCount
  const settings = value.deliveryMap ? 'settings' : 'pending'
  return section(h('div', { style: { width: '100%' } },
    h(InputOverview, { t, map: decisionOnly ? undefined : value.deliveryMap, regionId: props.regionId,
      onStatus: (status, focused) => { if (props.authorized(value)) props.select(status, focused) },
      openSource: source => props.authorized(value) && props.openDocument?.(value.instance.controlWorkspaceId, source) === true,
      ticketWindow: decisionOnly ? null : windowEntry('T'),
      settings: pending !== null && (value.deliveryMap || pending === 0) ? decisionSettings(t, props.regionId, false, focused => {
        if (props.authorized(value)) props.select(settings, focused)
      }, settings) : null,
      decision: pending === null || pending === 0 ? null : pick('pending', '待你裁决 ' + count(pending)),
      running: decisionOnly ? null : value.team?.role === 'lead' ? pick('M', teamDeliveryText(value.team, t)) : windowEntry('S'),
      fallback: decisionOnly ? null : !summary ? h('p', { role: 'status' }, t('节点进度未知', 'Node progress unknown'))
        : recordCounts(t, summary.totalTaskReferences, summary.totalTickets, summary.countingScope === 'assignment') },
        policy?.status === 'active' ? h('span', { 'data-recommendation-policy': 'active',
          title: t('推荐支持预授权已启用', 'Recommendation preauthorization enabled') + (policy.expiresAt === null ? t(' · 持续生效', ' · Until turned off') : ''),
          'aria-label': t('推荐支持预授权已启用', 'Recommendation preauthorization enabled') + (policy.expiresAt === null ? t('（持续生效）', ' (until turned off)') : ''),
          style: { color: 'var(--dsw-alias-state-success-primary)' } }, t('推荐支持 启用', 'Recommendation support on')) : null,
        !decisionOnly && pending === 0 && data?.needsRecordCheck ? pick('awaiting', '记录核对', '直接查看记录核对') : null),
    decisionOnly || value.deliveryMap ? null : h('div', { 'aria-label': '工作流进度', style: { maxHeight: '96px', overflowY: 'auto', width: '100%' } },
      ...visible.flatMap(row => {
        const lines = row.axes.map(axis => {
          const counts = axis.statuses.filter(item => item.count !== 0).map(item => item.label + ' ' + item.count)
          return h('div', { key: row.workflowId + ':' + axis.axisKey }, row.workflowId + ' / ' + axis.label + (axis.counting === 'exclusive' ? '（互斥统计）' : '（可重叠统计）') + ' · ' + (counts.join(' · ') || '当前无非零状态计数'))
        })
        if (row.referenceCount > 0) return [workflowReferenceSummaryLine(row.workflowId, row.referenceCount, String(row.ticketCount), row.progressCounts), ...lines]
        if (row.ticketCount === 0) return [h('div', { key: row.workflowId + ':no-tickets' }, row.workflowId + ' / ' + row.axes.map(axis => axis.label).join(' / ') + ' · 暂无节点')]
        return lines
      }),
      visible.length === rows.length ? null : h('button', { type: 'button', style: props.buttonStyle,
        'aria-label': '查看其余 ' + (rows.length - visible.length) + ' 个工作流的完整详情',
        onClick: () => { if (props.authorized(value)) props.openDetails() } }, '其余 ' + (rows.length - visible.length) + ' 个工作流 · 查看详情')),
    h('div', { id: props.regionId, hidden: true })))
}
