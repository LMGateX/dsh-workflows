import { createElement as h, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, ReactElement } from 'react'
import type { DecisionText } from './client-recommendation-policy.js'
import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol'
import { decisionSettings, InputOverview, inputWindow, sourceNotice, type WindowLabel } from './client-input-overview.js'
import type { DeliveryFilter } from './client-delivery-map.js'
import type { DeliveryNavigation } from './client.js'
import { parseInputProgress } from './controls/remote-contract.js'
import type { InputProgress, TeamSummary } from './controls/remote-contract.js'

type StandardChoice = 'T' | 'S' | 'pending'
export type InputProgressChoice = StandardChoice | DeliveryFilter | 'settings'
export function teamInputHint(team: TeamSummary | undefined, t: DecisionText = zh => zh): string | null {
  return team === undefined ? null : t('协作摘要仅适用于普通会话。', 'Collaboration summaries are available only in ordinary sessions.')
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
  readonly regionId: string
  readonly labels: ChoiceLabels
  readonly style: CSSProperties
  readonly buttonStyle: CSSProperties
}

export function CompactInputProgress(props: CompactProps): ReactElement {
  const { t } = props
  const element = useRef<HTMLElement | null>(null)
  useLayoutEffect(() => { if (element.current !== null) props.restoreFocus(element.current) })
  const section = (children: ReactElement): ReactElement => h('section', { ref: element, 'aria-label': t('协作进度摘要', 'Collaboration progress'), style: props.style }, children)
  if (props.status.state !== 'ready' || !props.authorized(props.status.value)) {
    const count = props.decisionCount
    const waiting = count != null && count > 0
    return section(h('div', null,
      waiting ? h('strong', { role: 'status', style: { color: props.labels.pending.color } }, t('待你裁决 ', 'Pending your decision ') + count) : null,
      h('p', { role: 'status' }, props.status.state === 'loading' ? t('正在加载协作进度…', 'Loading collaboration progress…') : t('协作进度暂不可用，正在恢复。', 'Recovering collaboration progress.')),
      waiting || props.status.state === 'unavailable' ? h('button', { type: 'button', style: props.buttonStyle, onClick: props.showFull, 'aria-label': t('查看完整协作摘要', 'View full collaboration summary') }, t('查看完整协作摘要', 'View full collaboration summary')) : null))
  }
  const { value } = props.status
  const hint = teamInputHint(value.team, t)
  if (hint !== null) return section(h('p', { role: 'status' }, hint))
  const data = value.records, summary = data?.summary, windows = value.windows
  const count = (n: number | undefined): string => n === undefined ? t('未知', 'Unknown') : String(n)
  const pick = (choice: StandardChoice, text: string | WindowLabel, label = props.labels[choice].entrance) =>
    h('button', { key: choice, type: 'button', 'aria-label': label, 'aria-expanded': false, 'data-input-entrance': choice,
      ...(typeof text === 'string' ? { children: text } : text),
      'aria-controls': props.regionId, style: { color: props.labels[choice].color },
      onClick: (event: React.MouseEvent<HTMLButtonElement>) => {
        if (props.authorized(value)) props.select(choice, event.currentTarget.ownerDocument.activeElement === event.currentTarget)
      } })
  const windowEntry = (choice: 'T' | 'S') => inputWindow(choice, windows, value.deliveryMap, t, pick, windows?.S.countKnown !== false)
  const policy = value.ownerDecisionPolicy
  const notice = sourceNotice(summary, t)
  const pending = notice ? null : props.decisionCount === undefined ? summary?.pendingUserDecisionCount : props.decisionCount
  const settings = value.deliveryMap ? 'settings' : 'pending'
  return section(h('div', { style: { width: '100%' } },
    h(InputOverview, { t, map: value.deliveryMap, regionId: props.regionId,
      onStatus: (status, focused) => { if (props.authorized(value)) props.select(status, focused) },
      openSource: source => props.authorized(value) && props.openDocument?.(value.instance.controlWorkspaceId, source) === true,
      ticketWindow: windowEntry('T'),
      settings: value.deliveryMap || !pending ? decisionSettings(t, props.regionId, false, focused => {
        if (props.authorized(value)) props.select(settings, focused)
      }, settings) : null,
      decision: pending === null || pending === 0 ? null : pick('pending', t('待你裁决 ', 'Pending your decision ') + count(pending)),
      running: windowEntry('S'),
      fallback: notice && h('span', { role: 'status' }, notice) },
        value.deliveryMap && notice ? h('span', { role: 'status' }, notice) : null,
        policy?.status === 'active' ? h('span', { 'data-recommendation-policy': 'active',
          title: t('推荐支持预授权已启用', 'Recommendation preauthorization enabled') + (policy.expiresAt === null ? t(' · 持续生效', ' · Until turned off') : ''),
          'aria-label': t('推荐支持预授权已启用', 'Recommendation preauthorization enabled') + (policy.expiresAt === null ? t('（持续生效）', ' (until turned off)') : ''),
          style: { color: 'var(--dsw-alias-state-success-primary)' } }, t('推荐支持 启用', 'Recommendation support on')) : null),
    h('div', { id: props.regionId, hidden: true })))
}
