import { createElement as h, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { taskGeneration, taskHandle } from './client-task-progress.js'
import type { ChangeEvent, CSSProperties, ReactElement } from 'react'
import type { ClientSessionSnapshot, ControlsRemote, DeliveryConnection, WorkflowLocale } from './client.js'
import { waitForAbort } from './controls/read-wait.js'
import { DELIVERY_RIGHTS as capabilities, DELIVERY_LEGACY_RIGHTS as originalRights, DELIVERY_SUBJECT_RIGHTS as subjectRights,
  DELIVERY_PREREQUISITES as dependency } from './controls/remote-contract.js'
import { parseDeliveryPolicy, type DeliveryPolicy, type DeliveryPolicyView } from './controls/remote-contract.js'
import { useSettingsConnection } from './client-delivery-settings.js'
import { DeliveryInbox } from './client-delivery-inbox.js'

type Props = DeliveryConnection & { workspaceId: string; sessionId: string; remote: ControlsRemote; locale: WorkflowLocale | undefined }
type Method = 'deliverySettings' | 'configureDelivery' | 'responsibility' | 'inbox'
type Text = (zh: string, en: string) => string
const actors = ['lead', 'operator', 'member'] as const
type Actor = typeof actors[number]
type Grant = typeof capabilities[number]
type Access = DeliveryPolicy & {
  workspaceId: string; policyRevision: number; source: 'session' | DeliveryPolicyView['source']; supportedRights?: readonly Grant[]
  leadRef: string; grantRevision: number; startSeq: number | null; eligible?: boolean; takeover?: boolean
}
const field: CSSProperties = { color: 'inherit', font: 'inherit', background: 'var(--dsw-alias-bg-base, Canvas)', border: '1px solid var(--dsw-alias-border-primary, ButtonBorder)', borderRadius: 6, padding: '5px 8px', maxWidth: '100%', boxSizing: 'border-box' }
const group: CSSProperties = { display: 'grid', gap: 10, paddingBlock: 12, minWidth: 0, overflowWrap: 'anywhere' }
const line: CSSProperties = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }
const tag = (name: string) => ({ 'data-delivery': name })
const button = (name: string, label: string, onClick: () => void, disabled = false) => {
  const tab = name === 'facts' || name === 'inbox'
  const style = { ...field, cursor: disabled ? 'default' : 'pointer', opacity: disabled && !tab ? 0.55 : 1,
    ...(tab && disabled && { border: '1px solid var(--dsw-alias-state-business-primary, currentColor)' }) }
  return h('button', { ...tag(name), style, type: 'button', disabled, onClick, ...(tab && { 'aria-pressed': disabled }) }, label)
}
const note = (text: string) => h('span', { role: 'status' }, text)
function useText(locale: WorkflowLocale | undefined): Text {
  useSyncExternalStore(cb => locale?.subscribe(cb) ?? (() => {}), () => locale?.getSnapshot().active, () => undefined)
  return (zh, en) => locale?.resolveText({ zh, en }) ?? zh
}
export function deliveryEligible(view: ClientSessionSnapshot, id: string) {
  const { instance, caller, policy } = view
  return view.sessionId === id && instance.ownerSessionId === id && caller.kind === 'user' && caller.sessionId === null
    && !view.team && policy.workspaceVerified && policy.collaborationEnabled && !policy.decisionOnly
}
export function hasDelivery(remote: ControlsRemote) { return typeof remote.deliverySettings === 'function' }

// Only Typert supplies the transport result. The service payload has no model-tool envelope.
async function call<T>({ remote, sessionId }: Props, method: Method, request: object, lifetime: AbortSignal): Promise<T> {
  lifetime.throwIfAborted()
  const timeout = new AbortController()
  const timer = setTimeout(() => timeout.abort(), 10_000)
  const stop = () => timeout.abort()
  lifetime.addEventListener('abort', stop)
  try {
    const result = await waitForAbort(timeout.signal, () => remote[method]({ sessionId, request }, timeout.signal))
    if (!result.ok) throw result.error
    return result.value as T
  } finally { clearTimeout(timer); lifetime.removeEventListener('abort', stop) }
}
export function operationId(): string {
  // getRandomValues also works on the original Web client's HTTP origin.
  return 'ui-' + Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('')
}
function valid(n: unknown): n is number { return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 }
function checkAccess(a: Access, workspaceId: string) {
  if (!valid(a.policyRevision) || typeof a.workspaceId !== 'string' || !a.workspaceId.trim()
    || a.workspaceId !== workspaceId || !['session', 'global', 'workspace', 'none'].includes(a.source)) throw new Error()
  const rights = a.supportedRights ?? originalRights
  if (!Array.isArray(rights) || !originalRights.every(k => rights.includes(k))) throw new Error()
  parseDeliveryPolicy({ enabled: a.enabled, level: a.level, grants: a.grants })
  if (typeof a.leadRef !== 'string' || !a.leadRef
    || !valid(a.grantRevision) || !(valid(a.startSeq) || (!a.enabled && a.startSeq === null))
    || a.eligible !== undefined && typeof a.eligible !== 'boolean'
    || a.takeover !== undefined && typeof a.takeover !== 'boolean'
    || actors.some(role => a.grants[role].some(k => !rights.includes(k)))) throw new Error()
  return a
}
function useLifetime() {
  const current = useRef<AbortController | null>(null)
  useLayoutEffect(() => {
    const scope = new AbortController(); current.current = scope
    return () => scope.abort()
  }, [])
  return current
}
type PolicyProps = DeliveryConnection & Pick<Props, 'remote' | 'locale'> & { workspaceId: string | null; verified: boolean }
export function DeliveryPolicySettings(props: PolicyProps): ReactElement {
  const { locale, workspaceId, verified, remote } = props
  const { online, epoch } = useSettingsConnection(props.deliveryGeneration)
  const t = useText(locale)
  const [tick, reload] = useState(0)
  return h('section', { style: group },
    h('small', null, workspaceId ?? t('全局默认', 'Global default'), ' · ', t('独立确认并保存。切换范围、断线或退出会丢弃草稿。',
      'Save separately. Changing scope, disconnecting or leaving discards the draft.')),
    online && verified && typeof remote.readDeliveryPolicy === 'function' && typeof remote.saveDeliveryPolicy === 'function'
      ? h(PolicyEditor, { ...props, t, key: JSON.stringify([workspaceId, tick, epoch]) }) : unavailable(t),
    button('policy-reload', t('重读策略并放弃草稿', 'Reload policy and discard draft'), () => reload(n => n + 1)))
}
export function DeliverySelector(props: PolicyProps & { ids: readonly string[]; label: (id: string) => string; render: (id: string) => ReactElement }): ReactElement {
  const { ids, label, render, locale, workspaceId, verified } = props
  const { online, epoch } = useSettingsConnection(props.deliveryGeneration)
  const t = useText(locale)
  const [id, choose] = useState('')
  const selected = ids.includes(id) ? id : ''
  return h('section', { ...tag('settings'), style: group, key: JSON.stringify([workspaceId, epoch]) },
    h('small', null, t('按主会话单独保存。切换范围或会话、断线或退出会丢弃草稿。',
      'Save per main session. Changing scope or session, disconnecting or leaving discards the draft.')),
    h('label', null, t('主会话 ', 'Main session '), h('select', { ...tag('session'), style: field, value: selected, onChange: (event: ChangeEvent<HTMLSelectElement>) => choose(event.target.value) },
      h('option', { value: '' }, t('请选择…', 'Select…')), ids.map(key => h('option', { key, value: key }, label(key))))),
    !online || !verified ? unavailable(t) : selected && render(selected))
}
function unavailable(t: Text) {
  return h('div', { role: 'alert', ...tag('policy-unavailable') }, t('交付策略不可用，请检查连接、工作区和插件版本后重读。',
    'Delivery policy unavailable. Check the connection, workspace and plugin version, then reload.'))
}
function pinChoice(t: Text, prefix: string, pin: boolean, setPin: (pin: boolean) => void, global = false) {
  return h('label', null, h('input', { ...tag(prefix + 'override'), type: 'checkbox', checked: pin, onChange: () => setPin(!pin) }),
    global ? t('将关闭明确保存为全局默认', 'Explicitly save Off as the global default') : t('即使值相同，也单独保存整组，不跟随上级', 'Save the entire group independently even if unchanged. Stop inheriting.'))
}
function differs(a: DeliveryPolicy, b: DeliveryPolicy) {
  return a.enabled !== b.enabled || a.level !== b.level
    || actors.some(role => capabilities.some(k => a.grants[role].includes(k) !== b.grants[role].includes(k)))
}
const emptyPolicy: DeliveryPolicy = { enabled: false, level: 'L0', grants: { lead: [], operator: [], member: [] } }
function PolicyEditor({ remote, workspaceId, t }: PolicyProps & { t: Text }) {
  const [saved, accept] = useState<DeliveryPolicyView | null>()
  const [draft, set] = useState(emptyPolicy)
  const [pin, setPin] = useState(false)
  const [inherit, preview] = useState<Pick<DeliveryPolicyView, 'policy' | 'source'>>()
  const [status, change] = useState<'ready' | 'busy' | 'saved' | 'unknown'>('ready')
  const lifetime = useLifetime()
  useLayoutEffect(() => {
    const scope = new AbortController()
    accept(undefined); change('ready'); setPin(false); preview(undefined)
    void readPolicy(remote, workspaceId, scope.signal).then(view => {
      if (!scope.signal.aborted) { accept(view); set(view.policy ?? emptyPolicy) }
    }).catch(() => { if (!scope.signal.aborted) accept(null) })
    return () => scope.abort()
  }, [remote, workspaceId])
  if (!saved) return saved === null ? unavailable(t) : h('progress')
  const global = workspaceId === null
  const local = saved.source === (global ? 'global' : 'workspace')
  const changed = differs(draft, saved.policy ?? emptyPolicy)
  const dirty = pin || !!inherit || changed
  const locked = status === 'busy' || status === 'unknown'
  async function restore() {
    if (!saved || locked) return
    if (inherit) { preview(undefined); change('ready'); return }
    const signal = lifetime.current!.signal
    change('busy')
    try {
      const parent = global ? { source: 'none' as const, policy: null } : await readPolicy(remote, null, signal, saved.revision)
      if (!signal.aborted) { preview(parent); change('ready') }
    } catch { if (!signal.aborted) change('unknown') }
  }
  async function save() {
    if (!saved || locked || !dirty) return
    const signal = lifetime.current!.signal
    change('busy')
    try {
      const result = await waitForAbort(AbortSignal.any([signal, AbortSignal.timeout(10_000)]), () => remote.saveDeliveryPolicy({
        workspaceId, expectedRevision: saved.revision, policy: inherit ? null : draft, confirmed: true,
      }))
      if (signal.aborted || !result.ok) throw new Error()
      const view = checkedPolicy(result.value, workspaceId)
      const expected = inherit ? inherit.policy : draft
      if (view.revision <= saved.revision || view.source !== (inherit?.source ?? (global ? 'global' : 'workspace'))
        || (expected === null ? view.policy !== null : !view.policy || differs(expected, view.policy))) throw new Error()
      accept(view); set(view.policy ?? emptyPolicy); setPin(false); preview(undefined); change('saved')
      for (const invalidate of invalidations) invalidate(null)
    } catch { if (!signal.aborted) change('unknown') }
  }
  return h('fieldset', { disabled: locked, style: { ...group, margin: 0, border: 0, padding: 0 } },
    h('legend', { ...tag('policy-source'), style: { fontWeight: 600 } },
      status === 'unknown' ? t('未核实 · 上次来源：', 'Unverified · Last source: ') : t('来源：', 'Source: '), sourceName(t, saved.source),
      saved.policy && [' · ', saved.policy.enabled ? t('已开启', 'Enabled') : t('已关闭', 'Disabled'), ' · ', saved.policy.level], ' · r', saved.revision),
    global ? t('适用于未覆盖的工作区及其继承策略的普通主会话。', 'Applies to inheriting main sessions in ordinary mode across workspaces without overrides.')
      : t('适用于本工作区内无会话例外的普通主会话。', 'Applies to ordinary main sessions without exceptions in this workspace.'),
    h('strong', null, t('整组覆盖，包括关闭。权限仅限各自会话，不复制身份或历史；收件接管另设，撤销协调者原文或处置权将阻止接管。',
      'Replaces the entire group, including Off. Original access and updates apply per session. No identity or history is copied. Inbox takeover is separate and requires lead access to originals and updates.')),
    local && button('policy-inherit', inherit ? t('取消恢复', 'Cancel restore')
      : global ? t('清除全局默认', 'Clear global default') : t('恢复继承', 'Restore inheritance'), restore, locked),
    inherit ? h(Preview, { t, view: inherit, global }) : grantFields(t, draft, value => { set(value); change('ready') }, saved.supportedRights, 'policy-'),
    !local && !changed && pinChoice(t, 'policy-', pin, value => { setPin(value); change('ready') }, global),
    dirty && !locked && note(t('草稿 · 尚未授权', 'Draft · not applied')),
    button('policy-save', t('确认并保存策略', 'Confirm and save policy'), save, !dirty || locked),
    status === 'busy' ? h('progress') : status === 'saved' ? note(t('策略已保存。', 'Policy saved.'))
      : status === 'unknown' ? h('div', { role: 'alert' }, t('冲突或保存未确认，请重读核对。', 'Conflict or save unconfirmed. Reload to verify.')) : null)
}
export function DeliverySettings(props: Props) {
  const t = useText(props.locale)
  const { access: saved, reload, generation } = useAccess(props)
  const [confirmed, set] = useState<Pick<Access, 'grantRevision' | 'policyRevision' | 'leadRef'>>()
  return h('div', { style: group },
    saved ? h(DeliveryDraft, { ...props, key: JSON.stringify([generation, saved.workspaceId, saved.policyRevision, saved.source, saved.leadRef, saved.grantRevision, saved.enabled, saved.takeover, saved.supportedRights]), saved,
      onSave: ({ grantRevision, policyRevision, leadRef }: Access) => set({ grantRevision, policyRevision, leadRef }),
      confirmed: confirmed?.grantRevision === saved.grantRevision && confirmed.policyRevision === saved.policyRevision && confirmed.leadRef === saved.leadRef })
      : saved === null ? note(t('暂时无法确认授权。', 'Authorization unavailable.')) : h('progress'),
    button('reload', t('重读并放弃草稿', 'Reload and discard draft'), () => { set(undefined); reload(n => n + 1) }))
}
function sourceName(t: Text, source: Access['source']) {
  return { session: t('会话例外', 'Session exception'), workspace: t('工作区覆盖', 'Workspace override'),
    global: t('全局默认', 'Global default'), none: t('未配置', 'Not configured') }[source]
}
function vocabulary(t: Text) {
  const roles = { lead: t('协调者', 'Lead'), operator: t('本人（操作员）', 'Me (operator)'), member: t('成员（限所派范围）', 'Member (assigned scope)') }
  const labels = { facts: t('查看事实', 'Read facts'), link: t('关联、换手和结束', 'Link, transfer & end'), report: t('报告例外', 'Report exceptions'), inboxBody: t('查看原文', 'Read originals'), inboxUpdate: t('处置回件', 'Update inbox'),
    propose: t('提交申请（限负责人）', 'Propose as owner'), decide: t('记录申请处置', 'Record proposal decision'),
    delivery: t('申报本人收发', 'Report own delivery or receipt'), inquire: t('定向询证（只读，不授权）', 'Scoped inquiry (read-only, grants no authority)') }
  return { roles, labels }
}
function grantFields(t: Text, draft: DeliveryPolicy, set: (value: DeliveryPolicy) => void, rights: readonly Grant[], prefix: string, blocked = false) {
  const { roles, labels } = vocabulary(t)
  const toggle = (role: Actor, grant: Grant) => {
    const old = draft.grants[role]
    const next = old.includes(grant) ? old.filter(k => k !== grant && dependency[k] !== grant) : [...old, grant]
    set({ ...draft, grants: { ...draft.grants, [role]: next } })
  }
  return h('div', { style: group },
    h('label', null, h('input', { ...tag(prefix + 'enabled'), type: 'checkbox', disabled: blocked, checked: draft.enabled, onChange: () => set({ ...draft, enabled: !draft.enabled }) }),
      prefix ? t('开启交付跟踪', 'Enable delivery tracking') : t('确认本会话已受托，开启交付跟踪', 'Confirm this session is entrusted and enable delivery')),
    h('label', null, t('提示级别 ', 'Reminder level '), h('select', { ...tag(prefix + 'level'), style: field, value: draft.level, onChange: (e: ChangeEvent<HTMLSelectElement>) => set({ ...draft, level: e.target.value === 'L1' ? 'L1' : 'L0' }) },
      h('option', { value: 'L0' }, t('L0 仅观察', 'L0 Observe only')), h('option', { value: 'L1' }, t('L1 仅随已有工作请求', 'L1 Existing work requests only')))),
    draft.enabled && draft.level === 'L1' && !draft.grants.lead.includes('facts')
      && note(t('L1 未生效：协调者未获查看事实权。', 'L1 inactive: the lead cannot read facts.')),
    actors.map(role => h('div', { key: role, style: line, role: 'group', 'aria-label': roles[role] }, h('strong', null, roles[role]), capabilities.map(k => {
      if (!rights.includes(k)) return null
      if (!subjectRights[role].includes(k)) return null
      const prerequisite = dependency[k]
      return h('label', { key: k }, h('input', { ...tag(prefix + role + '-' + k), type: 'checkbox', checked: draft.grants[role].includes(k),
        disabled: prerequisite !== undefined && !draft.grants[role].includes(prerequisite), onChange: () => toggle(role, k) }), labels[k])
    }))),
    h('span', null, t('处置回件须先允许查看原文；关联、报告和申请相关权限须先允许查看事实。收件不授责任权限。', 'Inbox updates require originals. Links, reports and follow-up permissions require facts. Inbox access grants no responsibility rights.')),
    h('small', null, t('授权不代表工具可用或已有委派。申请和处置只读展示，不授执行权；无可用工具时请通过原渠道核实。', 'Grants do not prove tool availability or delegation. Proposals and decisions are read-only here and grant no execution rights. Verify through the original channel if tools are unavailable.')))
}
function Preview({ t, view, global }: { t: Text; global?: boolean; view: Pick<DeliveryPolicyView, 'policy' | 'source'> }) {
  const { roles, labels } = vocabulary(t), { policy } = view
  return h('div', { role: 'status', style: group },
    h('strong', null, global ? t('确认后清除 · ', 'After clearing · ') : t('确认后跟随上级 · ', 'After confirmation, inherit · '), sourceName(t, view.source)),
    policy ? h('div', null, policy.enabled ? t('已开启', 'Enabled') : t('已关闭', 'Disabled'), ' · ', policy.level,
      actors.map(role => h('div', { key: role }, roles[role], ': ', policy.grants[role].map(k => labels[k]).join(' · ') || '—'))) : null,
    !policy && h('strong', null, t('未配置不等于关闭。工作区接管生效时，主协调者可能恢复查看原文与处置回件权限。',
      'Not configured is not Off. When workspace takeover applies, the lead may read and update originals.')),
    t('收件接管另行核权，不补授历史。', 'Inbox takeover is checked separately. No retroactive access.'))
}
function checkedPolicy(view: DeliveryPolicyView, workspaceId: string | null) {
  const rights = view.supportedRights
  if (view.workspaceId !== workspaceId || !valid(view.revision) || !Array.isArray(rights) || !originalRights.every(k => rights.includes(k))
    || !(workspaceId === null ? ['global', 'none'] : ['workspace', 'global', 'none']).includes(view.source)
    || (view.policy === null) !== (view.source === 'none')) throw new Error()
  const policy = view.policy === null ? null : parseDeliveryPolicy(view.policy)
  if (policy && actors.some(role => policy.grants[role].some(k => !rights.includes(k)))) throw new Error()
  return { ...view, policy }
}
async function readPolicy(remote: ControlsRemote, workspaceId: string | null, signal: AbortSignal, revision?: number) {
  const result = await waitForAbort(AbortSignal.any([signal, AbortSignal.timeout(10_000)]), () => remote.readDeliveryPolicy({ workspaceId }))
  if (!result.ok) throw result.error
  const view = checkedPolicy(result.value, workspaceId)
  if (revision !== undefined && view.revision !== revision) throw new Error()
  return view
}
function DeliveryDraft(props: Props & { saved: Access; confirmed: boolean; onSave: (value: Access) => void }) {
  const { saved } = props, t = useText(props.locale)
  const [draft, set] = useState<DeliveryPolicy>(saved)
  const [inherit, preview] = useState<DeliveryPolicyView>()
  async function restore() {
    if (inherit) { preview(undefined); return }
    const signal = lifetime.current!.signal
    change('busy')
    try {
      const parent = await readPolicy(props.remote, saved.workspaceId, signal, saved.policyRevision)
      if (!signal.aborted) { preview(parent); change('ready') }
    } catch { if (!signal.aborted) change('unknown') }
  }
  const [pin, setPin] = useState(false)
  const [carry, setCarry] = useState('')
  const canCarry = saved.enabled && saved.grants.operator.includes('inboxBody') && draft.enabled && draft.grants.operator.includes('inboxBody')
  const dirty = pin || !!inherit || differs(saved, draft) || canCarry && !!carry.trim()
  const [status, change] = useState<'ready' | 'busy' | 'unknown'>('ready')
  const lifetime = useLifetime()
  const save = async () => {
    if (!dirty || status !== 'ready') return
    const signal = lifetime.current!.signal
    change('busy')
    const { enabled, level, grants } = draft
    const carryRefs = carry.split('\n').map(ref => ref.trim()).filter(Boolean)
    try {
      const value = await call<Access>(props, 'configureDelivery', { ...(inherit ? { inherit: true } : { enabled, level, grants }), expectedGrantRevision: saved.grantRevision,
        workspaceId: saved.workspaceId, expectedPolicyRevision: saved.policyRevision, confirmed: true,
        leadRef: saved.leadRef, operationId: operationId(), ...(!inherit && canCarry && carryRefs.length ? { carryRefs } : {}) }, signal)
      // Only a confirmed save invalidates matching views in the current client.
      checkAccess(value, saved.workspaceId)
      if (value.grantRevision <= saved.grantRevision || value.policyRevision !== saved.policyRevision || value.leadRef !== saved.leadRef
        || value.source !== (inherit?.source ?? 'session') || (inherit ? inherit.policy && differs(inherit.policy, value) : differs(draft, value))) throw new Error()
      if (!signal.aborted) props.onSave(value)
      for (const invalidate of invalidations) invalidate(props.sessionId)
    } catch { if (!signal.aborted) change('unknown') }
  }
  return h('fieldset', { style: { ...group, border: 0, margin: 0, padding: 0 }, disabled: status !== 'ready' },
    h('legend', null, status === 'unknown' ? t('未核实 · 上次修订 ', 'Unverified · Last revision ') + saved.grantRevision : t('当前授权修订 ', 'Saved grant revision ') + saved.grantRevision + ' · ' + (saved.enabled ? t('已开启', 'Enabled') : t('已关闭', 'Disabled'))),
    h('strong', { ...tag('session-source') }, t('来源：', 'Source: '), sourceName(t, saved.source), ' · ', saved.workspaceId, ' / ', props.sessionId, ' · ', saved.level),
    h('div', { ...tag('takeover') },
      saved.source === 'none' && saved.enabled ? t('工作区默认授权 · ', 'Workspace default · ') : null,
      t('本会话新件：', 'New arrivals in this session: '), saved.takeover === undefined ? t('接管状态未核实', 'Route unverified')
        : saved.takeover ? t('短通知（以投递时核权为准）', 'Short notices, subject to access at delivery') : t('原生投递', 'Native delivery')),
    !inherit && h('small', null, t('保存后以本会话授权为准。此处关闭或撤销主协调者的原文、处置权限将阻止接管。提醒级别不控制收件。',
      'Saving overrides default grants for this session. Disabling or revoking lead access to originals or updates blocks takeover. Reminders do not control the inbox.')),
    h('div', { ...tag('leadRef') }, t('已核主协调者：', 'Verified lead: '), saved.leadRef),
    saved.enabled ? h('span', null, t('当前读取覆盖起点：', 'Current read coverage starts at: '), saved.startSeq ?? '—',
      t('（并非会话授权起点）。接回的旧件可能更早。', ' (not the start of the session grant). Carried items may be earlier.'))
      : h('span', null, t('历史起点：', 'Historical boundary: '), saved.startSeq ?? '—', t('（读取已关闭）', ' (access disabled)')),
    saved.source !== 'session' && !differs(saved, draft) && pinChoice(t, '', pin, setPin),
    dirty && !inherit && status === 'ready' && note(t('草稿 · 确认后整组覆盖，仅限此会话', 'Draft · confirmation replaces the entire group for this session only')),
    saved.source === 'session' && button('inherit', inherit ? t('取消恢复', 'Cancel restore') : t('恢复继承', 'Restore inheritance'), restore),
    inherit ? h(Preview, { t, view: inherit }) : grantFields(t, draft, set, saved.supportedRights ?? originalRights, '', saved.eligible === false && !saved.enabled),
    !inherit && (canCarry ? h('label', { style: group }, t('仅接回已核未办原件（可选，本会话原生 messageId，每行一个）', 'Carry verified open originals only (optional, one native messageId from this session per line)'),
      h('textarea', { ...tag('carryRefs'), style: field, value: carry, onChange: (e: ChangeEvent<HTMLTextAreaElement>) => setCarry(e.target.value) }))
      : h('small', null, t('先保存启用和操作员原文权限，再按原生消息 ID 接回旧件。', 'Enable and save operator access to originals before carrying earlier messages by native message ID.'))),
    props.confirmed && !dirty && status === 'ready' && note(t('已保存。', 'Saved.')),
    button('save', inherit ? t('确认恢复本会话继承', 'Confirm session inheritance') : t('确认并保存本会话授权', 'Confirm and save session grants'), () => void save(), !dirty || status !== 'ready' || saved.eligible === false && draft.enabled),
    status === 'busy' ? h('progress') : status === 'unknown' ? note(t('冲突或保存未确认，请重读核对，不要重复提交。', 'Conflict or save unconfirmed. Reload and verify before resubmitting.')) : null)
}

// Mounted forms and panels observe the same grant changes without caching any payload.
const invalidations = new Set<(id: string | null) => void>()
function useAccess(props: Props) {
  const [access, set] = useState<Access | null>()
  const [generation, advance] = useState(0)
  const [tick, reload] = useState(0)
  useLayoutEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined, flight: AbortController | undefined
    function clear() { clearTimeout(timer); flight?.abort() }
    function offline() { clear(); set(null) }
    function invalidate(id: string | null) { if (id === null || id === props.sessionId) restart() }
    function restart() {
      advance(n => n + 1)
      if (props.deliveryGeneration && !props.deliveryGeneration.getSnapshot()) { offline(); return }
      clear(); set(undefined); void read()
    }
    async function read() {
      const scope = flight = new AbortController()
      try {
        const current = checkAccess(await call<Access>(props, 'deliverySettings', {}, scope.signal), props.workspaceId)
        if (!scope.signal.aborted) set(current)
      } catch { if (!scope.signal.aborted) set(null) }
      if (!scope.signal.aborted) timer = setTimeout(read, 5000)
    }
    invalidations.add(invalidate)
    const unsubscribe = props.deliveryGeneration?.subscribe(restart)
    const browser = globalThis.window
    browser?.addEventListener('offline', offline); browser?.addEventListener('online', restart)
    restart()
    return () => {
      clear(); unsubscribe?.(); invalidations.delete(invalidate)
      browser?.removeEventListener('offline', offline); browser?.removeEventListener('online', restart)
    }
  }, [props.sessionId, props.workspaceId, props.remote, props.deliveryGeneration, tick])
  return { access, reload, generation }
}
/** A positive route always requires the Host's current delivery decision, never the draft. */
export function InboxRoute(props: Props) {
  const { access } = useAccess(props)
  const t = useText(props.locale)
  if (access === undefined) return h('span', null, t('核实中…', 'Checking…'))
  if (!access || access.eligible !== true || access.takeover === undefined)
    return h('span', null, t('接管状态未核实，请检查会话授权或重读。', 'Route unverified. Check session access or reload.'))
  if (access.takeover) return h('strong', null, t('Workflows 短通知（以投递时核权为准）', 'Workflows short notices (subject to access at delivery)'))
  const configured = access.source !== 'none'
  const reason = configured && !access.enabled ? t('本会话已关闭授权', 'Session access disabled')
    : configured && !access.grants.lead.includes('inboxBody') ? t('主协调者缺少查看原文权限', 'Lead cannot read originals')
    : configured && !access.grants.lead.includes('inboxUpdate') ? t('主协调者缺少处置回件权限', 'Lead cannot update the inbox')
    : t('接管尚未生效，请在下一步后重读工作区设置', 'Takeover not active. Reload workspace settings after the next step.')
  return h('span', null, t('原生投递', 'Native delivery'), ' · ', reason)
}

export function DeliveryPanel(props: Props): ReactElement | null {
  const t = useText(props.locale)
  const { access, reload, generation } = useAccess(props)
  if (access === null) return button('retry', t('授权未确认，重读', 'Access unconfirmed. Reload'), () => reload(n => n + 1))
  if (!access?.enabled || access.eligible === false || !access.grants.operator.some(k => k === 'facts' || k === 'inboxBody')) return null
  return h(DeliveryView, { ...props, key: JSON.stringify([generation, access.workspaceId, access.policyRevision, access.source, access.leadRef, access.grantRevision, access.grants.operator]), access, t })
}
function DeliveryView(props: Props & { access: Access; t: Text }) {
  const { t, access } = props, grants = access.grants.operator
  const [inbox, showInbox] = useState(!grants.includes('facts'))
  const [revision, reload] = useState(0)
  return h('section', { ...tag('panel'), style: group },
    h('div', { style: line }, grants.includes('facts') && button('facts', t('在办与例外', 'Work & exceptions'), () => showInbox(false), !inbox),
      grants.includes('inboxBody') && button('inbox', t('未结回件', 'Open inbox'), () => showInbox(true), inbox),
      button('refresh', t('刷新', 'Refresh'), () => reload(n => n + 1))),
    h('small', null, access.level + t(' · 当前读取覆盖起点 ', ' · Current read coverage starts at ') + access.startSeq),
    inbox ? h(DeliveryInbox, { key: revision, t, canReadFacts: grants.includes('facts'), writable: grants.includes('inboxUpdate'), operationId, field, group, line, button,
      request: (request, signal) => call(props, 'inbox', request, signal) }) : h(DeliveryFacts, { ...props, key: revision }))
}

type Fact = { handle: { workflowId: string; localTicketId: string }; generation: number | null; lastGeneration?: number; held: boolean; partialRow?: true; pending: boolean;
  progress?: { status: string; recordedAt: number; blocker?: { owner: string; reason: string; resumeWhen: string } };
  links: Link[]; history: Link[]; exceptions: ExceptionFact[]; l0: { targetRef?: string; reason: string } }
type Link = { slot: string; revision: number; role: string; memberRef: string; delegationVersion: string; delegationRef: string; scopeRef: string;
  epoch: number; partialLink?: true; exceptions?: ExceptionFact[]; closed?: { action: 'end' | 'supersede' };
  running?: boolean | null; runId?: string; startedAt?: number; endedAt?: number; observedAt?: number; stopReason?: string; runConflict?: boolean }
type HistoryEvent = { action: 'report' | 'propose' | 'decide' | 'delivery'; revision: number; at: number; authorRef?: string
  review?: { comparisonRef: string; axisRef: string; causeRef: string; impactRef: string; dispositionRef: string } }
type ExceptionFact = { slot: string; revision: number; exceptionId: string; status: string; causeRef: string; actionRef: string; producerRef?: string; consumerRef: string;
  recheckRoute?: 'lead' | 'manual'
  responsibleOwner?: string; nextActor?: 'owner' | 'coordinator' | 'producer' | 'consumer'; startEvidence?: 'reported' | 'matched' | 'unknown'
  timeline?: HistoryEvent[]; partialException?: true
  followup?: 'await-decision' | 'return-due' | 'owner-action' | 'referred'; proposalRevision?: number
  proposalStale?: true
  proposal?: { exceptionRevision: number; proposalRef: string; roleNeed: string; scopeRef: string; basisRef: string; returnWhen: { kind: string; ref: string }; recheckRef: string }
  decision?: { decision: 'approve' | 'return' | 'refer'; scopeRef: string; basisRef: string; conditionRef: string }
  delivery?: { stage: 'proposal' | 'decision'; state: 'sent' | 'received' | 'unknown'; eventRef: string; at: number; exceptionRevision: number }
  assertionRef: string; evidenceRef: string; nextRef?: string; firstAt: number; updatedAt: number; returnWhen?: { kind: string; ref: string } }
type Facts = { rows: Fact[]; asOf: number; coverage: 'complete' | 'partial'; next: string | null; members: { name: string; memberRef: string; running: boolean | null }[];
  counts: { held: number; running: number; runningOwners: number; unlinked: number; noReturn: number; pending: number } }
function joinTimeline(parts: ExceptionFact[]) {
  const joined: ExceptionFact[] = []
  for (const part of parts) {
    const prior = joined.at(-1)
    if (prior?.partialException && part.partialException && prior.slot === part.slot && prior.exceptionId === part.exceptionId) {
      if (prior.revision !== part.revision || prior.proposalRevision !== part.proposalRevision || !prior.timeline || !part.timeline) throw new Error()
      prior.timeline.push(...part.timeline)
    } else joined.push(part)
  }
  return joined
}
async function readFacts(props: Props, signal: AbortSignal, handle?: Fact['handle']) {
  const request = handle ? { action: 'get', handle } : { action: 'list' }
  const first = await call<Facts>(props, 'responsibility', request, signal)
  const rows = [...first.rows], members = [...first.members], seen = new Set<string>()
  let cursor = first.next
  while (cursor !== null) {
    if (!cursor || seen.has(cursor)) throw new Error()
    seen.add(cursor)
    const page = await call<Facts>(props, 'responsibility', { ...request, cursor }, signal)
    if (page.asOf !== first.asOf || page.coverage !== first.coverage) throw new Error()
    rows.push(...page.rows); members.push(...page.members); cursor = page.next
  }
  if (!first.counts || !Array.isArray(first.members) || !valid(first.asOf) || !['complete', 'partial'].includes(first.coverage)
    || rows.some(row => !row.handle || !row.l0 || !Array.isArray(row.links) || !Array.isArray(row.history) || !Array.isArray(row.exceptions))) throw new Error()
  const joined: Fact[] = []
  for (const part of rows) {
    const last = joined.at(-1)
    if (!last || !part.partialRow || !last.partialRow || part.handle.workflowId !== last.handle.workflowId || part.handle.localTicketId !== last.handle.localTicketId) {
      joined.push({ ...part, links: [...part.links], exceptions: [...part.exceptions], history: [...part.history] }); continue
    }
    if (last.generation !== part.generation || last.lastGeneration !== part.lastGeneration) throw new Error()
    last.links.push(...part.links); last.exceptions.push(...part.exceptions)
    for (const link of part.history) {
      const prior = last.history.at(-1)
      if (link.partialLink && prior?.partialLink && link.slot === prior.slot && link.revision === prior.revision && link.epoch === prior.epoch) {
        prior.exceptions = [...prior.exceptions!, ...link.exceptions!]
      } else last.history.push(link)
    }
  }
  if (handle) {
    const [row] = joined
    if (joined.length !== 1 || !row || row.handle.workflowId !== handle.workflowId || row.handle.localTicketId !== handle.localTicketId) throw new Error()
    row.exceptions = joinTimeline(row.exceptions)
    for (const link of row.history) link.exceptions = joinTimeline(link.exceptions ?? [])
  }
  return { ...first, rows: joined, members }
}
const when = (stamp: number | undefined) => valid(stamp) ? new Date(stamp).toLocaleString() : '—'
const evidence = (t: Text, data: unknown) => h('details', null, h('summary', null, t('来源与修订', 'Source & revision')),
  h('pre', { style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', font: 'inherit' } }, JSON.stringify(data, null, 2)))
type FactsProps = Props & { t: Text; access: Access }
type FactReceipt = { revision: number; exceptionRevision?: number; changed: boolean }
const manualLabel = (t: Text) => t('旧例外待人工核对', 'Legacy exception needs manual review')
function manualReview(e: ExceptionFact, t: Text) {
  return e.recheckRoute === 'manual' && note(t('旧例外的消费方与此责任人不同。请按原复验点在原任务记录正式处置依据。若仍需处理，在消费方本人的有效责任下另报并复验；旧记录保留待核。',
    'Legacy exception: record the disposition and original check on the source task. If still needed, verify the consumer’s delegation and report separately under their own link. The old record stays open.'))
}

function occupancy(t: Text, generation: number | null, lastGeneration?: number) {
  if (generation !== null) return taskGeneration(t, generation)
  const none = t('无 T', 'No T')
  return lastGeneration === undefined ? none : none + t('（已释放 ', ' (released ') + taskGeneration(t, lastGeneration) + t('）', ')')
}
function historicalOccupancy(t: Text, epoch: number) {
  return occupancy(t, epoch > 0 ? epoch : null, epoch < 0 ? -epoch : undefined)
}
function roleName(t: Text, role: string) {
  const names: Record<string, string> = { owner: t('任务主责', 'Task owner'), consumer: t('消费方', 'Consumer'),
    coordinator: t('协调者', 'Coordinator'), producer: t('供方', 'Producer'), reviewer: t('审查者', 'Reviewer'),
    integrator: t('集成人', 'Integrator'), assistant: t('助手', 'Assistant') }
  return names[role] ?? role
}
function versions(t: Text, revision: number, delegation?: string) {
  return t('委派版本 ', 'Delegation version ') + (delegation ?? '—') + t(' · 槽修订 ', ' · Slot revision ') + revision
}
function ReviewHistory(props: FactsProps & { handle: Fact['handle']; onFailure(): void }) {
  const { t, handle } = props, lifetime = useLifetime()
  const [history, set] = useState<Facts | 'loading'>()
  async function open() {
    const signal = lifetime.current!.signal
    set('loading')
    try {
      const value = await readFacts(props, signal, handle)
      if (!signal.aborted) set(value)
    } catch { if (!signal.aborted) props.onFailure() }
  }
  const action = { report: t('报告', 'Report'), propose: t('申请', 'Proposal'), decide: t('处置', 'Decision'), delivery: t('收发申报', 'Delivery report') }
  function events(e: ExceptionFact, historical: boolean) {
    return h('details', { ...tag('timeline'), key: JSON.stringify([e.slot, e.exceptionId]) },
      h('summary', null, historical ? t('历史关联 · ', 'Historical link · ') : t('当前关联 · ', 'Current link · '),
        e.slot, ' / ', e.exceptionId, ' · r', e.revision, e.recheckRoute === 'manual' && ' · ' + manualLabel(t)),
      manualReview(e, t),
      h('div', null, t('原复验点与依据：', 'Original check & evidence: '), e.assertionRef, ' · ', e.evidenceRef),
      e.timeline?.length ? e.timeline.map((item, i) => h('div', { ...tag('event'), key: i },
        action[item.action], ' · r', item.revision, ' · ', when(item.at), ' · ', item.authorRef ?? '—',
        item.review && h('div', null, t('比较 / 轴：', 'Comparison / axis: '), item.review.comparisonRef, ' / ', item.review.axisRef,
          t(' · 归因 / 影响 / 处置：', ' · Cause / impact / disposition: '), item.review.causeRef, ' / ', item.review.impactRef, ' / ', item.review.dispositionRef),
        evidence(t, item))) : note(t('历史未提供', 'History unavailable')))
  }
  if (history === 'loading') return h('progress')
  if (!history) return button('history', t('核对例外历史', 'Check exception history'), () => void open())

  const row = history.rows[0]!
  return h('div', { style: group },
    h('small', null, t('历史单独读取于 ', 'History read separately at '), when(history.asOf), history.coverage === 'partial' && t(' · 部分覆盖', ' · Partial coverage'),
      t('。报告条数不代表复审轮次。', '. Report count is not a review round count.')),
    row.exceptions.map(e => events(e, false)),
    row.history.map((link, i) => h('div', { key: i }, historicalOccupancy(t, link.epoch), ' · ', link.slot, ' · ', versions(t, link.revision, link.delegationVersion),
      link.exceptions?.map(e => events(e, true)))),
    button('closeHistory', t('收起历史', 'Close history'), () => set(undefined)))
}

function Followup({ e, t, name }: { e: ExceptionFact; t: Text; name(ref?: string): string }) {
  const { proposal, decision, delivery } = e
  const outcomes = { approve: t('批准', 'Approved'), return: t('退回', 'Returned'), refer: t('转呈', 'Referred') }
  const states = { sent: t('已发，未证实收到', 'Sent, receipt unverified'), received: t('已收', 'Received'), unknown: t('未知', 'Unknown') }
  return h('div', null,
    h('div', tag('owner'), t('任务主责：', 'Task owner: '), name(e.responsibleOwner)),
    h('div', tag('nextActor'), t('下一行动者：', 'Next actor: '), e.nextActor && roleName(t, e.nextActor), ' · ', name(e.nextRef)),
    e.recheckRoute === 'lead' && note(t('旧例外由协调者本人在原记录复验，操作员不能代验。',
      'Legacy exception: only the lead may recheck this original record, not the operator.')),
    manualReview(e, t),
    proposal && h('div', tag('followup'),
      h('strong', null, e.followup ? followupLabels(t)[e.followup] : t('申请历史（当前无申请动作）', 'Proposal history (no current proposal action)')), ' · r', e.proposalRevision ?? '?',
      h('div', null, t('申请：', 'Proposal: '), proposal.proposalRef, ' · ', proposal.roleNeed, t(' · 范围：', ' · Scope: '), proposal.scopeRef, t(' · 依据：', ' · Basis: '), proposal.basisRef),
      h('div', null, t('拟回流：', 'Proposed return: '), proposal.returnWhen.kind, ' / ', proposal.returnWhen.ref, t(' · 复验：', ' · Recheck: '), proposal.recheckRef),
      e.proposalStale && h('strong', { role: 'status' }, t('例外 r', 'Exception r'), proposal.exceptionRevision,
        t(' 的申请已过时，旧批准不适用于当前例外 r', ' proposal is outdated. Prior approval does not apply to current exception r'), e.revision),
      decision && h('div', null, e.proposalStale && t('旧答复：', 'Prior decision: '), outcomes[decision.decision], t(' · 范围：', ' · Scope: '), decision.scopeRef, t(' · 依据：', ' · Basis: '), decision.basisRef, t(' · 条件：', ' · Conditions: '), decision.conditionRef),
      delivery && h('div', null, t('最近收发申报：', 'Latest reported delivery: '), delivery.stage === 'proposal' ? t('申请', 'Proposal') : t('处置', 'Decision'), ' · ', states[delivery.state], ' · ', delivery.eventRef,
        t(' · 收发申报时间：', ' · Reported at: '), when(delivery.at), t(' · 例外 r', ' · Exception r'), delivery.exceptionRevision),
      h('small', null, t('处置不授执行权，收发申报不是送达见证。', 'A decision grants no execution rights. A report is not verified delivery.'))))
}
const followupLabels = (t: Text) => ({ 'await-decision': t('待审批', 'Pending decision'), 'return-due': t('处置待回传', 'Decision return due'),
  'owner-action': t('任务主责待办', 'Task owner action'), referred: t('已转呈', 'Referred') })

const verifiedWait = (e: ExceptionFact) => e.status === 'waiting' && e.startEvidence === 'matched'
const statusKey = (e: ExceptionFact) => e.status === 'waiting' && !verifiedWait(e) ? 'unverified' : e.status
function DeliveryFacts(props: FactsProps) {
  const { t } = props
  const [reload, refresh] = useState(0)
  const [receipt, saveReceipt] = useState<FactReceipt>()
  const [facts, set] = useState<Facts | null>()
  useLayoutEffect(() => {
    const scope = new AbortController()
    void readFacts(props, scope.signal).then(value => { if (!scope.signal.aborted) set(value) }, () => { if (!scope.signal.aborted) set(null) })
    return () => scope.abort()
  }, [props.remote, props.sessionId, reload])
  if (!facts) return facts === null ? note(receipt === undefined ? t('截面已变或取数失败，请刷新。', 'View changed or unavailable. Refresh.')
    : t('已收到回执，刷新失败。请只刷新，不重做。', 'Receipt received, refresh failed. Refresh only.')) : h('progress')
  const { counts, rows, coverage, members } = facts
  const labels: Record<string, string> = { ...followupLabels(t), 'check-next': t('核下一动作', 'Check next action'),
    'legacy-review': manualLabel(t),
    'review-wait': t('原等待需复核', 'Review prior wait'), 'review-receipt': t('到件待复验或未通过', 'Received; recheck needed or failed'),
    waiting: t('已见启动及回流条件', 'Started with return path'), 'no-return': t('无回流', 'No return path'), unverified: t('启动待核', 'Start unverified'),
    rechecked: t('已报复验', 'Recheck reported'), running: t('任务主责运行中', 'Task owner running'), 'not-running': t('未见任务主责运行', 'Task owner not observed running'),
    inactive: t('已报交付，当前无待核', 'Reported delivered; no review pending'), unknown: t('运行未知', 'Run unknown'), unlinked: t('未关联任务主责', 'No task owner link') }
  const name = (ref?: string) => members.find(m => m.memberRef === ref)?.name ?? ref ?? '—'
  const running = (value?: boolean | null) => value === true ? t('在跑', 'Running') : value === false ? t('未在跑', 'Not running') : t('未知', 'Unknown')
  const count = (n: number) => valid(n) ? (coverage === 'partial' ? '≥' : '') + n : '?'
  const exceptions = rows.flatMap(row => row.exceptions)
  const waits = exceptions.some(e => e.status === 'waiting' && !e.startEvidence) && !exceptions.some(verifiedWait)
    ? '?' : count(exceptions.filter(verifiedWait).length)
  const causes = new Map<string, string[]>()
  for (const row of rows) for (const e of row.exceptions) {
    const key = e.causeRef, ids = causes.get(key) ?? []
    ids.push(taskHandle(t, row.handle.workflowId, row.handle.localTicketId)); causes.set(key, ids)
  }
  return h('div', { style: group },
    receipt && note((receipt.changed ? t('已保存，', 'Saved, ') : t('未变化，', 'Unchanged, '))
      + (receipt.exceptionRevision === undefined ? t('责任修订 ', 'responsibility revision ') + receipt.revision
        : t('例外修订 ', 'exception revision ') + receipt.exceptionRevision)),
    h('strong', tag('counts'), ['T ' + count(counts.held), 'S ' + count(counts.running), t('已关联运行主责 ', 'Linked running task owners ') + count(counts.runningOwners),
      t('未关联 ', 'Unlinked ') + count(counts.unlinked), t('无回流 ', 'No return ') + count(counts.noReturn), t('已核等待 ', 'Verified waits ') + waits, t('待核 ', 'Review ') + count(counts.pending)].join(' · ')),
    h('small', null, coverage === 'complete' ? t('完整覆盖', 'Complete') : t('部分覆盖，仅列所见', 'Partial; visible only'), t(' · 取数 ', ' · Read at '), when(facts.asOf),
      t('。等待按例外计，待核按当前任务计，主责按人去重；各列可重叠，运行不代表正在做每项任务。使用节点计划时，任务主责就是该节点主责。',
        '. Waits count exceptions. Reviews count current tasks. Owners counted once. Columns overlap. A run does not prove work on each task. In a node plan, the task owner is the node owner.')),
    h('details', null, h('summary', null, t('成员与运行观察', 'Members & runs')), members.map(m => h('div', { key: m.memberRef }, m.name, ' · ', running(m.running), ' · ', m.memberRef, evidence(t, m)))),
    [...causes].filter(([, ids]) => ids.length > 1).map(([cause, ids]) => h('div', { key: cause }, t('共因 ', 'Shared cause '), cause, ': ', ids.join(', '))),
    !rows.length && note(coverage === 'complete' ? t('当前无在办行。', 'No active rows.') : t('覆盖不足，未见可核行。', 'No verified rows in partial coverage.')),
    rows.map(row => h('details', { ...tag('row'), key: JSON.stringify([row.handle.workflowId, row.handle.localTicketId]), style: { borderTop: field.border, paddingTop: 8 } },
      h('summary', { style: { cursor: 'pointer' } }, h('strong', null, taskHandle(t, row.handle.workflowId, row.handle.localTicketId)), ' · ',
        row.held ? taskGeneration(t, row.generation) : occupancy(t, null, row.lastGeneration),
        t(' · 任务主责：', ' · Task owner: '), name(row.links.find(link => link.role === 'owner')?.memberRef),
        ' · ', labels[row.l0.reason === 'waiting' && !row.exceptions.some(verifiedWait) ? 'unverified' : row.l0.reason] ?? row.l0.reason, row.pending && t(' · 待核', ' · Review')),
      h('div', { style: group },
        h('div', null, t('来源报告：', 'Reported: '), row.progress?.status ?? '—', ' · ', when(row.progress?.recordedAt), row.progress?.blocker && evidence(t, row.progress.blocker)),
        h('div', null, t('观察对象：', 'Observation target: '), name(row.l0.targetRef)),
        (props.access.grants.operator.includes('link') || props.access.grants.operator.includes('report') && row.links.length > 0)
          && h(ResponsibilityEdit, { ...props, row, members, onSave: result => { saveReceipt(result); set(undefined); refresh(n => n + 1) } }),
        row.links.map(link => h('div', { key: link.slot }, roleName(t, link.role), ' · ', name(link.memberRef), ' · ', running(link.running), ' · ', versions(t, link.revision, link.delegationVersion),
          h('div', null, t('委派范围：', 'Delegated scope: '), link.scopeRef, ' · ', link.delegationRef),
          h('div', null, link.runConflict ? t('运行证据冲突', 'Run conflict') : [link.runId ?? '—', when(link.startedAt), when(link.endedAt), link.stopReason ?? '—'].join(' · ')),
          h('small', null, t('观察于 ', 'Observed '), when(link.observedAt)), evidence(t, link))),
        row.exceptions.map(e => h('div', { ...tag('exception'), key: JSON.stringify([e.slot, e.exceptionId]) }, h('strong', null, labels[statusKey(e)] ?? e.status), ' · ', e.actionRef, ' / ', e.causeRef,
          h(Followup, { e, t, name }),
          e.startEvidence === 'reported' && h('small', null, t('仅有启动申报，尚未匹配运行。', 'Start reported, run not matched.')),
          h('div', null, t('供方 → 原消费方：', 'Producer → original consumer: '), name(e.producerRef), ' → ', name(e.consumerRef)),
          h('div', null, t('回流：', 'Return: '), e.returnWhen ? e.returnWhen.kind + ' / ' + e.returnWhen.ref : '—'),
          h('div', null, t('原复验点与依据：', 'Original check & evidence: '), e.assertionRef, ' · ', e.evidenceRef),
          h('small', null, t('首报 ', 'First reported '), when(e.firstAt), t(' · 例外报告更新 ', ' · Exception report updated '), when(e.updatedAt)), evidence(t, e))),
        props.access.supportedRights?.includes('propose') && (row.exceptions.length > 0 || row.history.length > 0)
          && h(ReviewHistory, { ...props, handle: row.handle, onFailure: () => set(null) }),
        row.history.length > 0 && h('details', null, h('summary', null, t('旧代关联与运行', 'Previous links & runs')), row.history.map((link, i) => h('div', { key: i }, historicalOccupancy(t, link.epoch), ' · ', roleName(t, link.role), ' · ', name(link.memberRef), ' · ', versions(t, link.revision, link.delegationVersion), evidence(t, link))))))))
}

type EditorProps = FactsProps & { row: Fact; members: Facts['members']; onSave(receipt: FactReceipt): void }
function ResponsibilityEdit(props: EditorProps) {
  const { t, row, members, access } = props, grants = access.grants.operator
  const canLink = grants.includes('link'), canReport = grants.includes('report')
  const [fields, set] = useState<Record<string, string>>({})
  const [state, change] = useState<'ready' | 'busy' | 'unknown'>('ready')
  const scope = useLifetime()
  const get = (k: string) => fields[k]?.trim() ?? ''
  const action = get('action'), role = get('role')
  const slot = action === 'link' && ['owner', 'coordinator'].includes(role) ? role : get('slot')
  const current = row.links.find(link => link.slot === slot)
  const exceptions = row.exceptions.filter(e => e.slot === slot)
  const original = exceptions.find(e => e.exceptionId === get('existing'))
  const epoch = row.held ? row.generation : -(row.lastGeneration ?? 0)
  const prior = row.history.filter(link => link.epoch === epoch && link.slot === slot && link.closed?.action === 'end').at(-1)
  const expectedRevision = current?.revision ?? (prior ? prior.revision + 1 : 0)
  const expectedDelegationVersion = current?.delegationVersion
  const onChange = (key: string) => (event: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const value = event.target.value
    if (key === 'action') set({ action: value })
    else if (key === 'slot' && action !== 'link') set({ action, slot: value })
    else if (key === 'existing') {
      const found = exceptions.find(e => e.exceptionId === value)
      set({ action, slot, existing: value, producerRef: found?.producerRef ?? '', kind: found?.returnWhen?.kind ?? '', ref: found?.returnWhen?.ref ?? '' })
    }
    else if (key === 'role' && action === 'link') set({ action, role: value })
    else set({ ...fields, [key]: value })
  }
  const select = (key: string, label: string, choices: string[][]) => h('label', null, label, ' ',
    h('select', { ...tag(key), style: field, value: fields[key] ?? '', onChange: onChange(key) }, h('option', { value: '' }, t('请选择…', 'Select…')),
      choices.map(([value, caption]) => h('option', { key: value, value }, caption))))
  const input = (key: string, label: string) => h('label', { style: { display: 'grid' } }, label,
    h('input', { ...tag(key), style: field, maxLength: 256, value: fields[key] ?? '', onChange: onChange(key) }))
  const actions = canLink ? [['link', t('关联', 'Link')], ...(row.links.length ? [['supersede', t('换手', 'Transfer')], ['end', t('结束关联', 'End link')]] : [])] : []
  if (canReport && row.links.length) actions.push(['report', t('报告例外', 'Report exception')])
  const roles = ['owner', 'coordinator', 'producer', 'reviewer', 'integrator', 'assistant'].map(id => [id, roleName(t, id)])
  const reserved = ['owner', 'coordinator']
  const chosenRole = action === 'supersede' && reserved.includes(slot) ? slot : role
  const has = (...keys: string[]) => keys.every(k => !!get(k))

  const mismatch = !!original && original.consumerRef !== current?.memberRef
  const canReportNow = !mismatch && !!current?.memberRef && ['gap', 'supply', 'received'].includes(get('observation')) && has('evidenceRef') && !!get('kind') === !!get('ref')
    && (original || has('exceptionId', 'actionRef', 'causeRef', 'assertionRef') && !exceptions.some(e => e.exceptionId === get('exceptionId')))

  const canSave = !!action && !!slot && (action === 'link' ? !current && reserved.includes(role) === reserved.includes(slot) : !!current)
    && (action === 'report' ? canReportNow : action === 'end' || !!chosenRole && has('memberRef', 'delegationRef', 'delegationVersion', 'scopeRef'))
  const save = async () => {
    if (!canSave || state !== 'ready') return
    const signal = scope.current!.signal
    const value = { role: chosenRole, memberRef: get('memberRef'), delegationRef: get('delegationRef'), delegationVersion: get('delegationVersion'), scopeRef: get('scopeRef') }
    const report = { exceptionId: original?.exceptionId ?? get('exceptionId'), expectedExceptionRevision: original?.revision ?? 0,
      actionRef: original?.actionRef ?? get('actionRef'), causeRef: original?.causeRef ?? get('causeRef'), consumerRef: current?.memberRef,
      assertionRef: original?.assertionRef ?? get('assertionRef'), evidenceRef: get('evidenceRef'), observation: get('observation'),
      ...(get('producerRef') && { producerRef: get('producerRef') }), ...(get('kind') && { returnWhen: { kind: get('kind'), ref: get('ref') } }) }

    const command = { action, operationId: operationId(), handle: row.handle, generation: row.generation, slot, expectedRevision,
      ...(row.lastGeneration === undefined ? {} : { lastGeneration: row.lastGeneration }),
      ...(action === 'report' ? report : { ...(action === 'link' ? {} : { expectedDelegationVersion }), ...(action === 'end' ? {} : { value }) }) }
    change('busy')
    try {
      const result = await call<FactReceipt>(props, 'responsibility', command, signal)
      if (!valid(result.revision) || typeof result.changed !== 'boolean' || action === 'report' && !valid(result.exceptionRevision)) throw new Error()
      if (!signal.aborted) props.onSave(result)
    } catch { if (!signal.aborted) change('unknown') }
  }
  return h('details', null, h('summary', null, t('记录责任与例外', 'Record responsibility & exceptions')),
    h('fieldset', { style: { ...group, border: 0, padding: 0, margin: 0 }, disabled: state !== 'ready' },
      h('small', null, t('仅记录已有事实，不发信、不转授权、不放位。', 'Records existing facts only. No message, permission transfer or slot release.')),
      select('action', t('操作', 'Action'), actions),
      action && action !== 'link' && select('slot', t('已有责任', 'Current link'), row.links.map(l => [l.slot, l.slot + ' · ' + versions(t, l.revision, l.delegationVersion) + ' · ' + l.memberRef])),
      (action === 'link' || action === 'supersede' && !!current) && h('div', { style: group },
        !(action === 'supersede' && reserved.includes(slot)) && select('role', t('角色', 'Role'), action === 'link' ? roles : roles.slice(2)),
        action === 'link' && role && !reserved.includes(role) && input('slot', t('具名交件', 'Named deliverable')),
        select('memberRef', t('已核成员', 'Verified member'), members.map(m => [m.memberRef, m.name + ' · ' + m.memberRef])),
        input('delegationRef', t('委派依据引用', 'Delegation reference')), input('delegationVersion', t('委派版本', 'Delegation version')), input('scopeRef', t('范围引用', 'Scope reference'))),
      action === 'report' && current && h('div', { style: group },
        select('existing', t('已有效例外（留空则新建）', 'Existing exception (blank for new)'), exceptions.map(e => [e.exceptionId, e.exceptionId + ' · r' + e.revision])),
        mismatch ? note(t('旧例外：此处只读，请核对上方消费方的复验路径。', 'Legacy exception: read only. Check the consumer’s recheck route.'))
          : h('div', { style: group },
            h('small', tag('reportConsumer'), t('消费方（所选责任人）：', 'Consumer (selected assignee): '), current.memberRef),
            original ? evidence(t, original) : h('div', { style: group }, input('exceptionId', t('新例外编号', 'New exception ID')),
              input('actionRef', t('受限动作', 'Affected action')), input('causeRef', t('原因引用', 'Cause reference')),
              input('assertionRef', t('原复验点', 'Original check'))),
            input('producerRef', t('供方引用（可选）', 'Producer reference (optional)')),
            input('kind', t('回流事件（可选）', 'Return event (optional)')), input('ref', t('回流对象（有事件时必填）', 'Return target (required with event)')),
            select('observation', t('报告内容', 'Report'), [['gap', t('缺口', 'Gap')], ['supply', t('已供件', 'Supply')], ['received', t('已收件', 'Receipt')]]),
            input('evidenceRef', t('证据引用', 'Evidence reference')),
            h('small', null, t('复验由消费方本人报告，操作员不能代验。', 'The consumer must report their own recheck.')))),

      slot && h('small', null, slot, ' · ', versions(t, expectedRevision, expectedDelegationVersion)),
      button('submit', t('确认记录此项', 'Confirm this record'), () => void save(), !canSave),
      state === 'busy' ? h('progress') : state === 'unknown' ? note(t('未确认，先刷新核对，不要重复提交。', 'Unconfirmed. Refresh and verify before resubmitting.')) : null))
}
