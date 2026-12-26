import { createElement as h, useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import type { Button, Checkbox } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ControlsRemote, WorkflowLocale, WorkspaceChoice } from './client.js'
import type { LoaderImpact } from './controls/remote-contract.js'
import type { LoaderState, Preset } from './loader-state.js'

const presets = { standard: 'Standard', ptc: 'PTC', cordis: 'Creator' } as const
const keys = Object.keys(presets) as Preset[]
const known = (value: unknown) => value === null || typeof value === 'boolean'
const readers = new Set(['native', 'workflows', 'unknown', 'absent'])

function checked(state: LoaderState) {
  if (!known(state.next) || !known(state.startup) || state.pending !== (state.next === null || state.startup === null ? null : state.next !== state.startup)) throw new Error()
  for (const key of keys) {
    const row = state.presets[key]
    if (!readers.has(row.current) || row.reason !== undefined && typeof row.reason !== 'string'
      || row.retained !== undefined && (!Array.isArray(row.retained) || !row.retained.every(value => readers.has(value)))) throw new Error()
  }
  return state
}

// Keep the saved policy revision separate from the proof of sidecar cleanup.
export async function impactOf(remote: ControlsRemote): Promise<LoaderImpact | null> {
  try {
    const result = await remote.readLoaderImpact()
    if (result.ok) {
      const { value } = result
      if (typeof value.incomplete === 'boolean' && Array.isArray(value.uses) && value.uses.every(item =>
        typeof item.workspaceId === 'string' && typeof item.skill === 'string' && Number.isSafeInteger(item.count) && item.count > 0)) return value
    }
  } catch { /* Unreachable is not zero uses or proof of withdrawal. */ }
  return null
}

type Props = {
  remote: ControlsRemote; locale: WorkflowLocale | undefined; workspaces: readonly WorkspaceChoice[]
  ui: { Button: typeof Button; Checkbox: typeof Checkbox; group: CSSProperties; hint: CSSProperties; actions: CSSProperties }
}

export function LoaderSettings({ remote, locale, workspaces, ui: { Button, Checkbox, group, hint, actions } }: Props) {
  const t = (zh: string, en: string) => locale?.resolveText({ zh, en }) ?? zh
  const [state, setState] = useState<LoaderState | null>(null)
  const [draft, setDraft] = useState(false)
  const [busy, setBusy] = useState(true)
  const [confirmed, setConfirmed] = useState(false)
  const [impact, setImpact] = useState<LoaderImpact | null>(null)
  const [reload, setReload] = useState(0)
  const [notice, setNotice] = useState<'saved' | 'failed' | null>(null)
  const generation = useRef(0)
  useEffect(() => {
    const current = ++generation.current
    setBusy(true); setState(null); setConfirmed(false); setNotice(null)
    void (async () => {
      try {
        const result = await remote.readLoader()
        if (!result.ok || current !== generation.current) return
        setState(checked(result.value)); setDraft(result.value.next === true)
      } catch { /* Show unknown, never assume off. */ }
      finally { if (current === generation.current) setBusy(false) }
    })()
    return () => { generation.current++ }
  }, [remote, reload])
  const reverting = state?.next === true && !draft && state.startup !== false
  const editable = !busy && typeof state?.next === 'boolean' && notice !== 'failed'
  async function change(next: boolean) {
    setDraft(next); setConfirmed(false); setNotice(null); setImpact(null)
    if (next || state?.startup === false) return
    const current = generation.current
    setBusy(true)
    const result = await impactOf(remote)
    if (current === generation.current) { setImpact(result); setBusy(false) }
  }
  async function save() {
    const current = generation.current
    setBusy(true); setNotice(null)
    try {
      const result = await remote.saveLoader(draft)
      if (!result.ok || checked(result.value).next !== draft) throw new Error()
      if (current !== generation.current) return
      setState(result.value); setNotice('saved'); setConfirmed(false); setImpact(null)
    } catch { if (current === generation.current) setNotice('failed') }
    finally { if (current === generation.current) setBusy(false) }
  }
  const unknown = t('未能确认', 'Unverified')
  const native = t('原生', 'Native')
  const choice = (value?: boolean | null) => value === true ? 'Workflows' : value === false ? native : unknown
  const reader = (name: string) => name === 'absent' ? t('未配置', 'Not configured')
    : name === 'native' ? native : name === 'workflows' ? 'Workflows' : unknown
  function explain(reason: string) {
    switch (reason) {
      case 'overridden': case 'modified': return t('此预设采用其他声明，未接管；请检查实际来源。', 'Another declaration controls this preset. Check its source.')
      case 'version': return t('宿主版本不匹配，请核对兼容版本。', 'Check the supported DSH version.')
      case 'missing': return t('缺少适配模块，请检查安装包。', 'Adapter missing. Check the installed bundle.')
      case 'fallback': return t('接管失败，已恢复原生。请检查安装包。', 'Loader failed. Native restored. Check the bundle.')
      case 'provider-disabled': return t('工作流插件未启用。', 'Workflows is disabled.')
      case 'not-configured': return t('请检查预设是否包含 Skill 工具。', 'Check whether the preset includes the Skill tool.')
      case 'not-adopted': return t('未接管，请检查预设与插件状态。', 'Not adopted. Check the preset and plugin.')
      default: return t('请检查插件状态后重新读取。', 'Check plugin status and reload.')
    }
  }
  const visible = new Map(workspaces.filter(row => row.verified).map(row => [row.workspaceId, row.label]))
  const items = impact?.uses.filter(item => visible.has(item.workspaceId)) ?? []
  const title = t('Skill 加载器', 'Skill loader')
  const dirty = state?.next != null && draft !== state.next
  return h('section', { 'aria-label': title, style: group },
    h('header', { 'data-settings-subhead': '' }, h('h4', { style: { margin: 0 } }, title),
      h('span', { style: { ...hint, margin: 0 } }, t('当前配置档 · 单独保存', 'Current profile · Save separately'))),
    h('p', { style: { margin: '8px 0' } }, t('本次启动：', 'Startup choice: '), choice(state?.startup), t(' · 下次启动：', ' · Next startup: '), choice(state?.next), ' · ',
      state?.pending === true ? t('待重启', 'Restart required') : state?.pending === false ? t('无待重启变更', 'No pending change') : unknown),
    h('ul', { 'aria-label': t('当前加载器', 'Current loader'), 'data-settings-startup': '' }, keys.map(key => {
      const row = state?.presets[key]
      return h('li', { key }, h('strong', null, presets[key]), ' · ', row ? reader(row.current) : unknown,
        row?.reason ? ' — ' + explain(row.reason) : null,
        row?.retained?.length ? t('；旧修订会话：', '; sessions on earlier revisions: ') + row.retained.map(reader).join(', ') : null)
    })),
    state?.next == null ? busy ? null : h('p', { style: hint }, t('选择不可用。请检查 Web 配置档与加载器插件后重新读取。', 'Selection unavailable. Check the Web profile and loader plugin, then reload.'))
      : h(Checkbox, { checked: draft, disabled: !editable, onChange: change, label: t('由 Workflows 接管 Skill 加载器（重启生效）', 'Use the Workflows Skill loader after restart') }),
    h('p', { style: hint }, t('仅更改下次启动的加载器，不会重启 DSH。关闭后重启将恢复原生加载器。',
      'Changes the next startup only. Saving does not restart DSH. Turn off and restart to restore the native loader.')),
    reverting ? h('div', { style: { ...hint, color: 'inherit' } },
      h('strong', null, t('退回后，活动用途不会自动结束。', 'Returning to native does not end active uses.')),
      h('p', null, t('在原会话用 workflows_skill_use 查询、选用或结束，仍需核权；原生 skill 仅普通读取。',
        'Use workflows_skill_use in the original session to list, select or end uses where authorized. Native skill reads only.')),
      busy && !confirmed ? null : h('div', null, t('活动用途（读取时，非正文投递证明）：', 'Active uses at last read, not delivery proof: '),
        items.map(({ workspaceId, skill, count }) => h('div', { key: JSON.stringify([workspaceId, skill]) }, visible.get(workspaceId), ' · ', skill, ' × ', count)),
        !impact || impact.incomplete || items.length !== impact.uses.length ? t('清单不完整，其他范围未知。', 'Partial list; other scopes unknown.')
          : items.length ? null : t('未发现。', 'None found.')),
      h(Checkbox, { checked: confirmed, disabled: !editable, onChange: setConfirmed, label: t('已了解退回影响', 'I understand the effect of reverting') })) : null,
    h('div', { style: actions },
      h(Button, { type: 'button', variant: 'primary', disabled: !editable || draft === state?.next || reverting && !confirmed, onClick: save }, t('保存加载器选择', 'Save loader choice')),
      h(Button, { type: 'button', disabled: busy, onClick: () => setReload(n => n + 1) }, t('重新读取加载器', 'Reload loader status'))),
    h('div', { role: 'status' }, busy ? t('正在核实…', 'Checking…') : notice === 'saved' ? t('已保存加载器选择。', 'Loader choice saved.')
      : notice === 'failed' ? t('加载器选择未确认。设置可能已变更，请重新读取并核对。', 'Loader choice unconfirmed. Settings may have changed. Reload to verify.')
      : dirty ? t('未保存 · 下次启动：', 'Unsaved · Next startup: ') + choice(draft) : null))
}
