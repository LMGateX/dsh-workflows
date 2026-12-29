import { createElement as h, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { ChangeEvent, CSSProperties, ReactElement } from 'react'
import type { ClientSessionSnapshot, ControlsRemote, DeliveryConnection, WorkflowLocale } from './client.js'
import { waitForAbort } from './controls/read-wait.js'
import { INBOX_RIGHTS as capabilities, parseDeliveryPolicy, type DeliveryPolicy, type DeliveryPolicyView } from './controls/remote-contract.js'
import { useSettingsConnection } from './client-delivery-settings.js'
import { DeliveryInbox } from './client-delivery-inbox.js'

type Props = DeliveryConnection & { workspaceId: string; sessionId: string; remote: ControlsRemote; locale: WorkflowLocale | undefined }
type Method = 'deliverySettings' | 'configureDelivery' | 'inbox'
type Text = (zh: string, en: string) => string
const actors = ['lead', 'operator'] as const
type Actor = typeof actors[number]
type Grant = typeof capabilities[number]
type Access = DeliveryPolicy & {
  workspaceId: string; policyRevision: number; source: 'session' | DeliveryPolicyView['source']; supportedRights?: readonly Grant[]; canReadEvidence?: boolean
  leadRef: string; grantRevision: number; startSeq: number | null; eligible?: boolean; takeover?: boolean
}
const field: CSSProperties = { color: 'inherit', font: 'inherit', background: 'var(--dsw-alias-bg-base, Canvas)', border: '1px solid var(--dsw-alias-border-primary, ButtonBorder)', borderRadius: 6, padding: '5px 8px', maxWidth: '100%', boxSizing: 'border-box' }
const group: CSSProperties = { display: 'grid', gap: 10, paddingBlock: 12, minWidth: 0, overflowWrap: 'anywhere' }
const line: CSSProperties = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }
const tag = (name: string) => ({ 'data-delivery': name })
const button = (name: string, label: string, onClick: () => void, disabled = false) => {
  const tab = name === 'evidence' || name === 'inbox'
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
function checkRights(rights: readonly string[] | undefined, policy: DeliveryPolicy | null) {
  if (!Array.isArray(rights) || rights.length !== capabilities.length || !capabilities.every(k => rights.includes(k))
    || policy && (policy.grants.member.length || actors.some(role => policy.grants[role].some(k => !rights.includes(k))))) throw new Error()
}
function checkAccess(a: Access, workspaceId: string) {
  if (!valid(a.policyRevision) || typeof a.workspaceId !== 'string' || !a.workspaceId.trim()
    || a.workspaceId !== workspaceId || !['session', 'global', 'workspace', 'none'].includes(a.source)) throw new Error()
  parseDeliveryPolicy({ enabled: a.enabled, level: a.level, grants: a.grants })
  checkRights(a.supportedRights ?? capabilities, a)
  if (typeof a.leadRef !== 'string' || !a.leadRef
    || !valid(a.grantRevision) || !(valid(a.startSeq) || (!a.enabled && a.startSeq === null))
    || a.eligible !== undefined && typeof a.eligible !== 'boolean'
    || a.takeover !== undefined && typeof a.takeover !== 'boolean'
    || a.canReadEvidence !== undefined && typeof a.canReadEvidence !== 'boolean') throw new Error()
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
  return h('div', { role: 'alert', ...tag('policy-unavailable') }, t('收件策略不可用，请检查连接、工作区和插件版本后重读。',
    'Inbox policy unavailable. Check the connection, workspace and plugin version, then reload.'))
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
      : t('适用于本工作区内未单独设置授权的普通主会话。', 'Applies to ordinary main sessions without overrides in this workspace.'),
    h('strong', null, t('整组覆盖，包括关闭。权限仅限各自会话，不复制身份或历史；收件接管另设，撤销协调者原文或处置权将阻止接管。',
      'Replaces the entire group, including Off. Original access and updates apply per session. No identity or history is copied. Inbox takeover is separate and requires lead access to originals and updates.')),
    dirty && h('strong', null, evidenceWarning(t)),
    local && button('policy-inherit', inherit ? t('取消恢复', 'Cancel restore')
      : global ? t('清除全局默认', 'Clear global default') : t('恢复继承', 'Restore inheritance'), restore, locked),
    inherit ? h(Preview, { t, view: inherit, global }) : grantFields(t, draft, value => { set(value); change('ready') }, 'policy-'),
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
  return { session: t('会话覆盖', 'Session override'), workspace: t('工作区覆盖', 'Workspace override'),
    global: t('全局默认', 'Global default'), none: t('未配置', 'Not configured') }[source]
}
function evidenceWarning(t: Text) {
  return t('重新保存可能撤销旧交付证据的查阅权限，且不能重新授予。请先取回所需证据。',
    'Saving may revoke access to legacy delivery evidence. This access cannot be granted again. Retrieve any evidence you need first.')
}
function vocabulary(t: Text) {
  const roles = { lead: t('协调者', 'Lead'), operator: t('本人（操作员）', 'Me (operator)') }
  const labels = { inboxBody: t('查看原文', 'Read originals'), inboxUpdate: t('处置回件', 'Update inbox') }
  return { roles, labels }
}
function grantFields(t: Text, draft: DeliveryPolicy, set: (value: DeliveryPolicy) => void, prefix: string, blocked = false) {
  const { roles, labels } = vocabulary(t)
  const toggle = (role: Actor, grant: Grant) => {
    const old = draft.grants[role]
    const next = old.includes(grant) ? old.filter(k => k !== grant && grant !== 'inboxBody') : [...old, grant]
    set({ ...draft, grants: { ...draft.grants, [role]: next } })
  }
  return h('div', { style: group },
    h('label', null, h('input', { ...tag(prefix + 'enabled'), type: 'checkbox', disabled: blocked, checked: draft.enabled, onChange: () => set({ ...draft, enabled: !draft.enabled }) }),
      prefix ? t('开启收件授权', 'Enable inbox access') : t('开启本会话收件授权', 'Enable inbox access for this session')),
    h('label', null, t('收件提示 ', 'Inbox reminders '), h('select', { ...tag(prefix + 'level'), style: field, value: draft.level, onChange: (e: ChangeEvent<HTMLSelectElement>) => set({ ...draft, level: e.target.value === 'L1' ? 'L1' : 'L0' }) },
      h('option', { value: 'L0' }, t('L0 不提示', 'L0 Off')), h('option', { value: 'L1' }, t('L1 仅在无新件的续步中提示', 'L1 Only on continuation steps without new mail')))),
    draft.enabled && draft.level === 'L1' && !draft.grants.lead.includes('inboxUpdate')
      && note(t('L1 未生效：需接管收件箱并允许协调者查看原文和处置回件。', 'L1 inactive: takeover and lead access to read and update originals are required.')),
    actors.map(role => h('div', { key: role, style: line, role: 'group', 'aria-label': roles[role] }, h('strong', null, roles[role]), capabilities.map(k => {
      return h('label', { key: k }, h('input', { ...tag(prefix + role + '-' + k), type: 'checkbox', checked: draft.grants[role].includes(k),
        disabled: k === 'inboxUpdate' && !draft.grants[role].includes('inboxBody'), onChange: () => toggle(role, k) }), labels[k])
    }))),
    h('small', null, t('处置回件须先允许查看原文。L1 仅在收件箱接管生效时可用，不会唤醒会话。',
      'Updates require access to originals. L1 requires active inbox takeover and never wakes a session.')))
}
function Preview({ t, view, global }: { t: Text; global?: boolean; view: Pick<DeliveryPolicyView, 'policy' | 'source'> }) {
  const { roles, labels } = vocabulary(t), { policy } = view
  return h('div', { role: 'status', style: group },
    h('strong', null, global ? t('确认后清除 · ', 'After clearing · ') : t('确认后跟随上级 · ', 'After confirmation, inherit · '), sourceName(t, view.source)),
    policy ? h('div', null, policy.enabled ? t('已开启', 'Enabled') : t('已关闭', 'Disabled'), ' · ', policy.level,
      actors.map(role => h('div', { key: role }, roles[role], ': ', capabilities.filter(k => policy.grants[role].includes(k)).map(k => labels[k]).join(' · ') || '—'))) : null,
    !policy && h('strong', null, t('未配置不等于关闭。工作区接管生效时，主协调者可能恢复查看原文与处置回件权限。',
      'Not configured is not Off. When workspace takeover applies, the lead may read and update originals.')),
    t('收件接管另行核权，不补授历史。', 'Inbox takeover is checked separately. No retroactive access.'))
}
function checkedPolicy(view: DeliveryPolicyView, workspaceId: string | null) {
  if (view.workspaceId !== workspaceId || !valid(view.revision)
    || !(workspaceId === null ? ['global', 'none'] : ['workspace', 'global', 'none']).includes(view.source)
    || (view.policy === null) !== (view.source === 'none')) throw new Error()
  const policy = view.policy === null ? null : parseDeliveryPolicy(view.policy)
  checkRights(view.supportedRights, policy)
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
    inherit ? h(Preview, { t, view: inherit }) : grantFields(t, draft, set, '', saved.eligible === false && !saved.enabled),
    !inherit && (canCarry ? h('label', { style: group }, t('仅接回已核未办原件（可选，本会话原生 messageId，每行一个）', 'Carry verified open originals only (optional, one native messageId from this session per line)'),
      h('textarea', { ...tag('carryRefs'), style: field, value: carry, onChange: (e: ChangeEvent<HTMLTextAreaElement>) => setCarry(e.target.value) }))
      : h('small', null, t('先保存启用和操作员原文权限，再按原生消息 ID 接回旧件。', 'Enable and save operator access to originals before carrying earlier messages by native message ID.'))),
    dirty && saved.canReadEvidence && h('strong', null, evidenceWarning(t)),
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
  if (!access?.enabled || access.eligible === false || !access.grants.operator.includes('inboxBody') && !access.canReadEvidence) return null
  const key = JSON.stringify([generation, props.sessionId, access.workspaceId, access.policyRevision, access.source, access.leadRef,
    access.grantRevision, access.grants.operator, access.canReadEvidence])
  return h(DeliveryView, { ...props, key, access, t })
}
type ViewProps = Props & { access: Access; t: Text }
function DeliveryView(props: ViewProps) {
  const { t, access } = props, grants = access.grants.operator
  const [view, open] = useState<'inbox' | 'evidence'>()
  const inbox = view === 'inbox'
  const [revision, reload] = useState(0)
  return h('section', { ...tag('panel'), style: group },
    h('div', { style: line },
      grants.includes('inboxBody') && button('inbox', t('未结回件', 'Open inbox'), () => open('inbox'), inbox),
      access.canReadEvidence && button('evidence', t('旧交付证据', 'Legacy delivery evidence'), () => open('evidence'), view === 'evidence'),
      inbox && button('refresh', t('刷新', 'Refresh'), () => reload(n => n + 1))),
    inbox && h('small', null, access.level + t(' · 当前读取覆盖起点 ', ' · Current read coverage starts at ') + access.startSeq),
    inbox ? h(DeliveryInbox, { key: revision, t, writable: grants.includes('inboxUpdate'), operationId, field, group, line, button,
      request: (request, signal) => call(props, 'inbox', request, signal) }) : view === 'evidence' && h(LegacyEvidence, props))
}

type Handle = { workflowId: string; localTicketId: string }
type HistoryRow = { handle: Handle; historyId: string; slot: string; memberRef: string; revision: number; delegationRef: string;
  delegationVersion: string; scopeRef: string; role: string; authorRef: string; linkedAt: number; reports: unknown[]; proposals: unknown[] }
type EvidencePage = { grantRevision: number; history: HistoryRow[]; next: string | null }

// An exact historical link may span pages. Never display a prefix as a complete record.
async function readEvidence(props: ViewProps, handle: Handle, signal: AbortSignal) {
  const history: HistoryRow[] = [], seen = new Set<string>()
  let cursor: string | undefined, previous: string | undefined
  for (;;) {
    const page = await call<EvidencePage>(props, 'deliverySettings', { action: 'evidence', handle, ...(cursor && { cursor }) }, signal)
    if (page.grantRevision !== props.access.grantRevision || !Array.isArray(page.history)) throw new Error()
    for (const { reports, proposals, ...row } of page.history) {
      if (row.handle.workflowId !== handle.workflowId || row.handle.localTicketId !== handle.localTicketId
        || !Array.isArray(reports) || !Array.isArray(proposals) || !valid(row.revision) || !valid(row.linkedAt)
        || [row.slot, row.memberRef, row.delegationRef, row.delegationVersion, row.scopeRef, row.role, row.authorRef]
          .some(value => typeof value !== 'string' || !value)) throw new Error()
      const last = history.at(-1)
      if (last && row.historyId === last.historyId) {
        if (previous !== JSON.stringify(row)) throw new Error()
        last.reports.push(...reports); last.proposals.push(...proposals)
      } else {
        if (row.historyId !== String(history.length)) throw new Error()
        previous = JSON.stringify(row)
        history.push({ ...row, reports: [...reports], proposals: [...proposals] })
      }
    }
    if (page.next === null) return history
    if (!page.history.length || typeof page.next !== 'string' || !page.next || seen.has(page.next)) throw new Error()
    seen.add(page.next); cursor = page.next
  }
}

function LegacyEvidence(props: ViewProps) {
  const { t } = props, lifetime = useLifetime()
  const [draft, set] = useState({ workflowId: '', localTicketId: '' })
  const [history, display] = useState<HistoryRow[] | null>()
  const [busy, loading] = useState(false)
  const handle = { workflowId: draft.workflowId.trim(), localTicketId: draft.localTicketId.trim() }
  async function lookup() {
    const signal = lifetime.current!.signal
    display(undefined); loading(true)
    try {
      const rows = await readEvidence(props, handle, signal)
      if (!signal.aborted) display(rows)
    } catch { if (!signal.aborted) display(null) }
    finally { if (!signal.aborted) loading(false) }
  }
  const input = (name: keyof Handle, label: string) => h('label', { style: line }, label,
    h('input', { ...tag(name), value: draft[name], style: field, disabled: busy, onChange: (event: ChangeEvent<HTMLInputElement>) => {
      display(undefined); set({ ...draft, [name]: event.target.value })
    } }))
  return h('div', { style: group },
    h('small', null, t('仅按原标识查阅历史，不表示当前任务状态或授权。', 'Read-only history by original identifiers, not current task status or authorization.')),
    input('workflowId', t('工作流 ID', 'Workflow ID')), input('localTicketId', t('任务标识', 'Task identifier')),
    button('history', t('查阅旧证据', 'Read legacy evidence'), lookup, busy || !handle.workflowId || !handle.localTicketId),
    busy && h('progress'),
    history === null && h('div', { role: 'alert' }, t('未取得完整证据，请核对权限和标识后重读。', 'Evidence incomplete. Check access and identifiers before retrying.')),
    history?.length === 0 && note(t('未找到该标识的留存证据。', 'No retained evidence for these identifiers.')),
    history?.map(row => h('details', { key: row.historyId, ...tag('timeline') },
      h('summary', null, row.slot, ' · ', row.memberRef, ' · r', row.revision, ' · ', new Date(row.linkedAt).toLocaleString()),
      h('pre', { style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', font: 'inherit' } }, JSON.stringify(row, null, 2)))))
}
