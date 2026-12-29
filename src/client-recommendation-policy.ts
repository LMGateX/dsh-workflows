import { createElement as h, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { ReactElement, ChangeEvent } from 'react'
import type { Context } from '@deepseek-ai/cordis'
import type { DecisionRecord } from './controls/instrument-state.js'
import type { InstrumentDecisionTime } from './controls/instruments.js'
import { operationId } from './client-delivery.js'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ClientSessionSnapshot, SessionObservation, RecommendationPolicySource, RecommendationPolicyPort } from './client.js'
import { RECOMMENDATION_REMOTE_CONTRIBUTION, parseOwnerDecisionPolicySnapshot, parseOwnerDecisionPolicySaveResult, parseDecisionPolicySelection } from './controls/recommendation-contract.js'
import type { OwnerDecisionPolicySnapshot, OwnerDecisionPolicySaveRequest, OwnerDecisionPolicySaveResult } from './controls/recommendation-contract.js'

/** Mounting registers a client codec, NOT proof that the server implements a method. */
export function installRecommendationPolicy(ctx: Context): RecommendationPolicySource {
  let current: RecommendationPolicyPort | null = null
  const listeners = new Set<() => void>()
  const publish = (value: RecommendationPolicyPort | null): void => { current = value; for (const listener of listeners) listener() }
  const source: RecommendationPolicySource = { subscribe: listener => { listeners.add(listener); return () => { listeners.delete(listener) } }, getSnapshot: () => current }
  ctx.effect(() => {
    let alive = true, unmount: (() => unknown) | undefined
    void Promise.resolve().then(() => ctx.remote.$mount(RECOMMENDATION_REMOTE_CONTRIBUTION)).then(async dispose => {
      if (!alive) { if (typeof dispose === 'function') await dispose(); return }
      if (typeof dispose === 'function') unmount = dispose
      await ctx.inject(['remote:workflowsRecommendationSupport'], scoped => {
        scoped.effect(() => {
          const remote = (scoped.remote as typeof scoped.remote & { readonly workflowsRecommendationSupport: RecommendationPolicyPort }).workflowsRecommendationSupport
          const port: RecommendationPolicyPort = {
            isCurrent: () => alive && current === port,
            readOwnerDecisionPolicy: (id, signal) => { if (!port.isCurrent()) return Promise.reject(new Error('策略服务已撤回')); return remote.readOwnerDecisionPolicy(id, signal) },
            saveOwnerDecisionPolicy: (id, request) => { if (!port.isCurrent()) return Promise.reject(new Error('策略服务已撤回')); return remote.saveOwnerDecisionPolicy(id, request) },
          }
          publish(port)
          return () => { if (current === port) publish(null) }
        }, 'collaboration: optional recommendation namespace')
      })
    }).catch(() => { /* optional scope remains unavailable; base registration stays active */ })
    return () => { alive = false; publish(null); if (unmount) void Promise.resolve(unmount()).catch(() => {}) }
  }, 'collaboration: optional recommendation mount')
  return source
}
const unavailable: RecommendationPolicySource = { subscribe: () => () => {}, getSnapshot: () => null }
const secondary = 'var(--dsw-alias-label-secondary, #61666b)'
const box = { minWidth: 0, overflowWrap: 'anywhere' as const, textAlign: 'left' as const, padding: '10px 0', borderBottom: '1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.2))' }
function status(text: string): ReactElement { return h('p', { role: 'status' }, text) }
export type DecisionText = (zh: string, en: string) => string
function serverTime(value: number | null, t: DecisionText = zh => zh): ReactElement {
  if (value === null) return h('span', null, t('无固定到期', 'No fixed expiry'))
  const date = new Date(value)
  return Number.isFinite(date.getTime()) ? h('time', { dateTime: date.toISOString() }, date.toISOString() + t('（UTC）', ' (UTC)')) : h('span', null, t('时间不可表示 · server epoch ms ', 'Invalid date · server epoch ms ') + value)
}
export function policyAuthority(view: ClientSessionSnapshot): string {
  const i = view.instance, c = view.caller
  return JSON.stringify([view.sessionId, i.instrumentInstanceId, i.ownerSessionId, i.controlWorkspaceId, c.kind, c.principalId, c.sessionId, view.team?.role, view.policyGrants.revision, view.records?.scope, view.windows?.scope])
}
// The Host independently verifies that the owner is live and still in ordinary mode.
function ordinaryOwner(view: ClientSessionSnapshot): boolean {
  return view.sessionId === view.instance.ownerSessionId && !view.team
}
function policySourceIdentity(view: ClientSessionSnapshot): string {
  const hint = view.ownerDecisionPolicy
  return JSON.stringify([hint?.revision, hint?.status, hint?.epochId, hint?.expiresAt, hint?.reason, view.policy.features.pendingDecisions?.status])
}
function sameInstance(a: OwnerDecisionPolicySnapshot['instance'], b: OwnerDecisionPolicySnapshot['instance']): boolean {
  return a.instrumentInstanceId === b.instrumentInstanceId && a.ownerSessionId === b.ownerSessionId && a.controlWorkspaceId === b.controlWorkspaceId
}
function failure(error: unknown, t: DecisionText): string {
  const code = error !== null && typeof error === 'object' && 'code' in error ? error.code : null
  return code === 'gateway/invocation-unavailable' || code === 'gateway/service-unavailable' || code === 'gateway/method-unavailable'
    ? t('不支持或服务不可用（', 'Unsupported or unavailable (') + String(code) + t('）', ')') : t('状态未知：', 'Unknown status: ') + (error instanceof Error ? error.message : String(error))
}
interface PanelProps { readonly t: DecisionText; readonly view: ClientSessionSnapshot; readonly observer: SessionObservation; readonly source?: RecommendationPolicySource | undefined; readonly display?: 'inputSummary' | 'rightPanel' }
/** Key only by true authority changes. Healthy projection refreshes cannot rewrite a CAS draft. */
export function OwnerDecisionPolicyPanel(props: PanelProps): ReactElement {
  return h(PolicyControl, { ...props, key: policyAuthority(props.view) })
}
function PolicyControl(props: PanelProps): ReactElement {
  const { t } = props
  const source = props.source ?? unavailable
  const port = useSyncExternalStore(source.subscribe, source.getSnapshot, source.getSnapshot)
  const authority = policyAuthority(props.view)
  const policySource = policySourceIdentity(props.view)
  const [snapshot, setSnapshot] = useState<OwnerDecisionPolicySnapshot | null>(null)
  const [duration, setDuration] = useState<number | 'persistent'>(12)
  const [reading, setReading] = useState(true)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [receipt, setReceipt] = useState<OwnerDecisionPolicySaveResult | null>(null)
  const [reload, setReload] = useState(0)
  const lifetime = useRef(0), saving = useRef<number | null>(null)
  const base = useRef<OwnerDecisionPolicySnapshot | null>(null), basePort = useRef(port)
  const current = (): boolean => {
    const latest = props.observer.getSnapshot()
    return port !== null && port.isCurrent() && source.getSnapshot() === port && props.observer.sessionId === props.view.sessionId && latest.status === 'ready' && policyAuthority(latest.value) === authority && policySourceIdentity(latest.value) === policySource
      && (props.display === undefined || latest.value.policy.display[props.display] && props.observer.getDisplay()?.[props.display] !== false)
  }
  useEffect(() => {
    const generation = ++lifetime.current, abort = new AbortController()
    saving.current = null; setBusy(false); setConfirming(false)
    if (basePort.current !== port) { base.current = null; basePort.current = port; setDuration(12) }
    setSnapshot(null); setReading(true); setMessage(null); setReceipt(null)
    if (port !== null && props.view.caller.kind === 'user') void Promise.resolve().then(() => port.readOwnerDecisionPolicy(props.view.sessionId, abort.signal)).then(result => {
      if (!result.ok) throw result.error
      const value = parseOwnerDecisionPolicySnapshot(result.value)
      if (!sameInstance(value.instance, props.view.instance)) throw new Error(t('策略与当前实例不一致', 'Policy belongs to a different instance'))
      if (!abort.signal.aborted && generation === lifetime.current && current()) { if (base.current === null) base.current = value; setSnapshot(value); setReading(false) }
    }).catch(error => { if (!abort.signal.aborted && generation === lifetime.current && current()) { setReading(false); setMessage(failure(error, t)) } })
    return () => { abort.abort(); ++lifetime.current }
  }, [port, props.observer, authority, policySource, reload])
  const save = async (action: 'enable' | 'disable'): Promise<void> => {
    if (snapshot === null || base.current === null || basePort.current !== port || !current() || saving.current !== null || props.view.caller.kind !== 'user') return
    const latest = props.observer.getSnapshot()
    if (action === 'enable' && (latest.status !== 'ready' || !ordinaryOwner(latest.value) || latest.value.policy.features.pendingDecisions?.status !== 'configured')) return
    const generation = lifetime.current
    setConfirming(false)
    let id: string
    try { id = 'owner-policy:' + operationId() } catch {
      setMessage(t('无法生成操作编号，未提交更改。请检查浏览器是否支持安全随机数。', 'Could not generate an operation ID. No changes were submitted. Check whether your browser supports secure random numbers.'))
      return
    }
    const request: OwnerDecisionPolicySaveRequest = { operationId: id, expectedRevision: base.current!.revision, expectedScope: base.current!.instance, ...(action === 'enable' ? { action, durationMs: duration === 'persistent' ? null : duration * 3600000 } : { action }) }
    saving.current = generation; setBusy(true); setMessage(null)
    try {
      const result = await port!.saveOwnerDecisionPolicy(props.view.sessionId, request)
      if (!result.ok) throw result.error
      const value = parseOwnerDecisionPolicySaveResult(result.value)
      if (!sameInstance(value.snapshot.instance, props.view.instance)) throw new Error(t('保存回执与当前实例不一致', 'Save receipt belongs to a different instance'))
      if (generation === lifetime.current && current()) { base.current = value.snapshot; setSnapshot(value.snapshot); setReceipt(value); setMessage(t('已保存历史操作；当前有效状态以服务端快照为准。', 'Operation recorded. Check the current server status above.')) }
    } catch (error) {
      if (generation === lifetime.current && current()) { setSnapshot(null); setMessage(t('保存未确认 · ', 'Save not confirmed · ') + failure(error, t) + t(' · 操作 ', ' · Operation ') + request.operationId + t('；不会自动重试或续期，请重新读取核对。', '. No automatic retry or renewal. Reload to verify.')) }
    } finally { if (saving.current === generation) saving.current = null; if (generation === lifetime.current && current()) setBusy(false) }
  }
  const owner = ordinaryOwner(props.view)
  const cannotEnable = !snapshot?.saved.enabled && (!owner || props.view.policy.features.pendingDecisions?.status !== 'configured')
  const { policy } = props.view
  const canUseMappings = policy.collaborationEnabled && !policy.decisionOnly && policy.workspaceVerified
    && policy.features.windows?.requested && policy.tools?.record === true && policy.tools.window
  const body = props.view.caller.kind !== 'user' ? status(t('仅真实 operator 用户可配置；agent 不能自行开启或延长。', 'Only the operator can change this setting. Agents cannot enable or extend it.'))
    : port === null ? status(t('当前推荐支持控制不可用或不支持；不是已确认关闭。', 'Recommendation support is unavailable or unsupported. This does not mean it is off.'))
    : snapshot === null || basePort.current !== port ? status(message ?? (reading ? t('正在读取服务端策略…', 'Loading policy…') : t('策略状态未知；不是关闭。', 'Policy status unknown. This does not mean it is off.')))
    : h('div', null,
      status(t('已保存：', 'Saved: ') + (snapshot.saved.enabled ? t('开启意图', 'enabled (saved preference)') : t('关闭', 'off')) + t(' · 策略修订 ', ' · Policy revision ') + snapshot.revision + t('；服务端当前有效状态：', ' · Current server status: ') + ({ active: t('生效', 'active'), disabled: t('关闭', 'off'), expired: t('已到期', 'expired'), 'feature-disabled': t('功能关闭，策略未生效', 'feature disabled, policy inactive'), unknown: t('未知', 'unknown') }[snapshot.effective.status])),
      status(t('草稿依据策略修订 ', 'Draft based on policy revision ') + base.current?.revision + t('；后台事实刷新不会升级保存 CAS。', '. A background refresh does not change this version.')),
      snapshot.effective.reason === null ? null : status(t('原因：', 'Reason: ') + snapshot.effective.reason),
      owner && !canUseMappings ? status(t(
        '当前无法采用推荐项。请在「协作与资源」开启协作观测、文档映射和任务与子代理参考窗口，再绑定裁决来源。预授权不会自动续期。',
        'Recommendations cannot be adopted right now. Under Collaboration & resources, enable Collaboration observations, Document mapping and Task and subagent windows, then bind a decision source. Preauthorization does not renew automatically.')) : null,
      h('p', null, t('范围：仅普通主会话 ', 'Scope: ordinary main session only · ') + snapshot.instance.ownerSessionId + t(' / 实例 ', ' / instance ') + snapshot.instance.instrumentInstanceId + t('。仅限开启后新建的事项，不适用于已有事项、子会话、其他会话或分叉。', '. Only new decisions are covered, not existing items, child sessions, other sessions or forks.')),
      snapshot.saved.epoch === null ? null : h('p', null, t('服务端期限：', 'Server expiry: '), snapshot.saved.epoch.expiresAt === null ? t('持续生效（无固定到期）', 'Until you turn it off (no fixed expiry)') : serverTime(snapshot.saved.epoch.expiresAt, t), ' · epoch ' + snapshot.saved.epoch.epochId + t(' · 授权者 user / ', ' · Authorized by user / ') + snapshot.saved.epoch.authorizedBy.principalId),
      h('label', null, t('新期限 ', 'New duration '), h('select', { 'aria-label': t('预授权时长', 'Preauthorization duration'), value: String(duration), disabled: busy || !owner, onChange: (event: ChangeEvent<HTMLSelectElement>) => { const value = event.target.value; setConfirming(false); setDuration(value === 'persistent' ? 'persistent' : Number(value)) } },
        h('optgroup', { label: t('限时', 'Fixed duration') }, ...[1, 2, 4, 8, 12, 24].map(hours => h('option', { key: hours, value: String(hours) }, hours + t(' 小时', hours === 1 ? ' hour' : ' hours')))),
        h('optgroup', { label: t('不限时', 'No time limit') }, h('option', { key: 'persistent', value: 'persistent' }, t('持续生效（不自动到期）', 'Until turned off (no automatic expiry)'))))),
      duration === 'persistent' ? h('p', { style: { color: secondary, fontSize: '12px' } }, t('持续生效会一直保留，直到你关闭；不自动到期。', 'Stays active until you turn it off. There is no automatic expiry.')) : null,
      snapshot.effective.status === 'unknown' ? status(t('有效状态未知；请重新读取后配置。', 'Current status unknown. Reload before editing.')) : h(Button, { type: 'button', role: 'switch', 'aria-label': t('推荐支持预授权（已保存意图，不代表当前生效）', 'Recommendation preauthorization (saved setting, not current status)'), 'aria-checked': snapshot.saved.enabled, disabled: busy || confirming || cannotEnable, onClick: () => {
        if (snapshot.saved.enabled) void save('disable')
        else if (current()) { setMessage(null); setConfirming(true) }
        else setMessage(t('会话状态已变化，请重新读取预授权策略。', 'Session changed. Reload the preauthorization policy.'))
      } }, busy ? t('保存中…', 'Saving…') : snapshot.saved.enabled ? t('关闭推荐支持预授权', 'Turn off recommendation support') : t('显式开启推荐支持', 'Enable recommendation support')),
      !owner ? status(t('仅可查看或关闭所属主会话已有的预授权。请在已打开的普通主会话开启新授权。', 'You can view or turn off the main session’s existing policy. Open an ordinary main session to enable a new policy.'))
        : cannotEnable ? status(t('暂时无法开启推荐支持。请检查工作区和裁决功能是否已启用。', 'Recommendation support is unavailable. Check that the workspace and decisions are enabled.')) : null,
      confirming ? h('div', { role: 'group', 'aria-label': t('确认推荐支持预授权', 'Confirm recommendation preauthorization') },
        status(t('仅为普通主会话 ', 'Enable recommendation support only for ordinary main session ') + snapshot.instance.ownerSessionId + t(' 开启推荐支持？', '? ')
          + (duration === 'persistent' ? t('持续生效，直到你关闭。', 'Stays active until you turn it off. ') : t('有效期 ', 'Valid for ') + duration + t(' 小时。', duration === 1 ? ' hour. ' : ' hours. '))
          + t('仅限新建且推荐明确的事项。主会话须核验授权依据后才能采用推荐。此授权不授予执行权限。', 'The main session must verify authorization before adopting an explicit recommendation on a new decision. This does not grant permission to execute actions.')),
        h(Button, { type: 'button', autoFocus: true, onClick: () => setConfirming(false) }, t('取消', 'Cancel')),
        h(Button, { type: 'button', onClick: () => { void save('enable') } }, t('确认开启', 'Confirm and enable'))) : null,
      receipt === null ? null : h('p', { role: 'status' }, t('历史保存结果：', 'Recorded operation: ') + receipt.operation.action + ' · appliedRevision ' + receipt.appliedRevision + (receipt.replayed ? t(' · 重放（不续期）', ' · Replay (no renewal)') : '') + t(' · 历史epoch ', ' · Original epoch ') + (receipt.operation.epochId ?? t('无', 'none')) + t(' · 原期限：', ' · Original expiry: '), serverTime(receipt.operation.expiresAt, t), t('；当前 snapshot 修订 ', ' · Snapshot revision ') + receipt.snapshot.revision),
      message === null ? null : status(message))
  return h('section', { 'aria-label': t('推荐支持预授权', 'Recommendation preauthorization'), style: box }, h('h4', null, t('推荐支持预授权', 'Recommendation preauthorization')), body,
    h('p', { style: { color: secondary, fontSize: '12px' } }, t('默认 12 小时但必须显式开启；可选 1/2/4/8/12/24 小时或持续生效。限时到点失效，持续生效直至关闭；刷新不续期。仅对范围内新建且推荐精确对应唯一选项 key 的待用户项提供支持；agent 仍须显式记录采用同一事项后继续，不是用户逐项人工答复。界面不代替 agent 采用，不新增执行或发布权限。关闭/到期阻止尚未采用候选的新采用，不撤回已执行副作用。', 'The default is 12 hours. Choose 1, 2, 4, 8, 12 or 24 hours, or until turned off. You must explicitly enable support. Refreshing never renews it. Only new pending user decisions with an exact recommendation matching a unique option key qualify. The agent must explicitly record adoption on that decision. This is not a personal user reply and grants no execution or publishing rights. Turning support off or letting it expire prevents new adoptions without undoing earlier actions.')),
    port === null || props.view.caller.kind !== 'user' ? null : h(Button, { type: 'button', disabled: busy, onClick: () => { base.current = null; setDuration(12); setReload(value => value + 1) } }, t('重新读取预授权策略（丢弃草稿）', 'Reload preauthorization policy (discard draft)')))
}

/** Render only durable current-version selection metadata. Never manufacture a user reply or adopt. */
export function DecisionRecommendationProvenance(props: { readonly row: DecisionRecord & InstrumentDecisionTime }): ReactElement | null {
  if (props.row.policySelection === undefined) {
    const support = props.row.recommendationSupport
    if (support?.status === 'adopted') return status('持久采用来源未知：临时结果不能代替当前版本的 policySelection，不冒充用户答复。')
    if (support?.status !== 'candidate') return null
    const candidate = support.candidate, row = props.row
    if (candidate === undefined || candidate === null || typeof candidate !== 'object') return status('推荐支持候选未知：未返回完整候选，不当作支持或采用。')
    if (row.value.pending !== true || row.value.addressee?.kind !== 'user' || candidate.decisionRevision !== row.revision
      || typeof candidate.optionKey !== 'string' || row.value.recommendation !== candidate.optionKey || row.value.options?.filter(option => option.key === candidate.optionKey).length !== 1
      || typeof candidate.policyEpochId !== 'string' || !candidate.policyEpochId.trim() || !Number.isSafeInteger(candidate.policyRevision) || candidate.policyRevision < 1
      || candidate.expiresAt !== null && (!Number.isSafeInteger(candidate.expiresAt) || candidate.expiresAt < 0)) return status('推荐支持候选未知：当前事项或来源已变化，请重新读取。')
    return h('section', { 'aria-label': '推荐支持候选', style: box }, h('strong', null, '支持候选（尚未采用）'),
      h('p', null, '精确 key：' + candidate.optionKey + ' · 源事项修订 ' + candidate.decisionRevision + ' · policyRef / epoch ' + candidate.policyEpochId + ' · 策略修订 ' + candidate.policyRevision),
      candidate.expiresAt === null
        ? h('p', null, '服务端候选：持续有效（无固定截止）；采用时仍须重验。界面不自动采用，也不修改 pending/await。')
        : h('p', null, '服务端候选固定截止：', serverTime(candidate.expiresAt), '；采用时仍须重验。界面不自动采用，也不修改 pending/await。'))
  }
  try {
    const selection = parseDecisionPolicySelection(props.row.policySelection)
    const source = props.row.history?.find(change => change.revision === props.row.revision)
    const author = source?.author
    return h('section', { 'aria-label': '预授权采用来源', style: box },
      h('strong', null, '按预授权策略选择'),
      h('p', null, '精确选项 key：' + selection.selectedOptionKey + ' · 源事项修订 ' + selection.decisionSourceRevision + ' · 策略修订 ' + selection.policy.policyRevision),
      h('p', null, 'policyRef / epoch：' + selection.policy.epochId + ' · 授权者 user / ' + selection.policy.authorizedBy.principalId),
      h('p', null, author?.kind === 'agent' ? '真实采用作者：agent / ' + author.principalId + ' / Session ' + author.sessionId : '真实采用作者未知；当前版本未提供受权 agent 来源。'),
      h('p', null, '这是 agent 依据预授权作出的持久选择，不是用户逐项答复，不代表任务已落实；原 awaiting、答复和任务约束不自动清除。'))
  } catch { return status('预授权采用来源未知：元数据不完整或不合法，不冒充用户答复。') }
}
