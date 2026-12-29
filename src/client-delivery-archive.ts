import { createElement as h, useLayoutEffect, useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import type { Props } from './client-delivery-inbox.js'

type Mode = 'archive' | 'restore' | 'allow' | 'auto'
type Batch = { batchId: string; mode: Mode; reason: string; total: number; protected: number; applied: number; conflicts: number; remaining: number }
type Exact = { itemId: string; version: string }
type Row = Exact & { groupId: string; agentName?: string; seq: number; status: 'ready' | 'protected' | 'applied' | 'conflict'; reason?: string }
type Envelope = { schemaVersion: number; representationVersion: number; kind: string; action: string }
type History = Envelope & { canEnable?: boolean; enabled: boolean; batches: Batch[]; items: Row[]; next: string | null; complete: boolean }
type Write = Envelope & { operationId: string }
type Receipt = Batch & Write
const matches = (v: Write, action: string, op: string) => v.schemaVersion === 2 && v.representationVersion === 2
  && v.kind === 'receipt' && v.action === action && v.operationId === op
type ArchiveProps = Props & { selected: Exact[]; groupIds: string[]; back(): void; open(groupId: string): void }
const tag = (name: string) => ({ 'data-delivery': name })
const number = (n: number) => Number.isSafeInteger(n) && n >= 0
const id = (s: string) => typeof s === 'string' && !!s
function valid(b: Batch) {
  return id(b.batchId) && id(b.reason) && ['archive', 'restore', 'allow', 'auto'].includes(b.mode)
    && [b.total, b.protected, b.applied, b.conflicts, b.remaining].every(number)
    && b.total === b.protected + b.applied + b.conflicts + b.remaining
}

// No partial batch becomes actionable. Each cursor rechecks authority and the frozen cut.
async function readHistory(request: Props['request'], signal: AbortSignal, batchId?: string, start?: string) {
  const seen = new Set<string>(), items = new Map<string, Row>()
  let cursor: string | null = start ?? null, first: History | undefined
  do {
    signal.throwIfAborted()
    const page: History = await request<History>({ action: 'archiveHistory', ...(batchId && { batchId }), ...(cursor && { cursor }) }, signal)
    signal.throwIfAborted()
    first ??= page
    if (page.schemaVersion !== 2 || page.representationVersion !== 2 || page.kind !== 'page'
      || page.action !== 'archiveHistory' || typeof page.enabled !== 'boolean' || page.enabled !== first.enabled || page.canEnable !== first.canEnable
      || !Array.isArray(page.batches) || !page.batches.every(valid) || !Array.isArray(page.items)
      || page.complete !== (page.next === null) || (page.next !== null && (!id(page.next) || seen.has(page.next)))) throw new Error()
    if (!batchId) {
      if (page.items.length || page.next && !page.batches.length) throw new Error()
      return page
    }
    if (page.next && !page.items.length || page.batches.length !== 1 || page.batches[0]?.batchId !== batchId
      || JSON.stringify(page.batches) !== JSON.stringify(first.batches)) throw new Error()
    for (const row of page.items) {
      if (!id(row.itemId) || !id(row.version) || items.has(row.itemId) || !id(row.groupId) || !number(row.seq)
        || !['ready', 'protected', 'applied', 'conflict'].includes(row.status)
        || row.reason !== undefined && !id(row.reason) || row.agentName !== undefined && typeof row.agentName !== 'string') throw new Error()
      items.set(row.itemId, row)
    }
    cursor = page.next
    if (cursor) seen.add(cursor)
  } while (cursor)
  const rows = [...items.values()], b = first.batches[0]
  if (!b || rows.length !== b.total || rows.filter(r => r.status === 'ready').length !== b.remaining
    || rows.filter(r => r.status === 'protected').length !== b.protected || rows.filter(r => r.status === 'conflict').length !== b.conflicts) throw new Error()
  return { ...first, items: rows, next: null, complete: true }
}

export function DeliveryArchive({ t, writable, field, line, group, button, request, operationId, selected, groupIds, back, open }: ArchiveProps) {
  const active = useRef<AbortController | null>(null)
  const [reason, explain] = useState('')
  const [through, limit] = useState('')
  const [kind, pick] = useState('')
  const [history, display] = useState<History>()
  const [batch, detail] = useState<Batch>()
  const [state, set] = useState<'busy' | 'ready' | 'failed' | 'unknown' | 'saved'>('busy')
  const browse = async (batchId?: string, cursor?: string) => {
    const signal = active.current!.signal
    display(undefined); detail(undefined); set('busy')
    try {
      const value = await readHistory(request, signal, batchId, cursor)
      if (signal.aborted) return
      explain(''); display(value); detail(batchId ? value.batches[0] : undefined); set('ready')
    } catch { if (!signal.aborted) set('failed') }
  }
  useLayoutEffect(() => {
    const scope = new AbortController(); active.current = scope
    void browse()
    return () => scope.abort()
  }, [])
  const [from, start] = useState(''), [to, end] = useState('')
  const fromTime = new Date(from + 'T00:00:00').getTime()
  const toTime = new Date(to + 'T23:59:59.999').getTime()
  const invalid = !!through && !number(Number(through)) || !!from && !number(fromTime) || !!to && !number(toTime) || fromTime > toTime
  const disabled = !reason.trim() || invalid
  const filter = { ...(groupIds.length && { groupIds }), ...(kind && { kind }), ...(from && { fromTime }), ...(to && { toTime }), ...(through && { through: Number(through) }) }
  const preview = async (mode: Mode, scope: object) => {
    const signal = active.current!.signal
    if (signal.aborted || !writable || !reason.trim() || state !== 'ready') return
    const op = operationId(), action = 'archivePreview'
    display(undefined); detail(undefined); set('busy')
    let saved = false
    try {
      const b = await request<Receipt>({ action, operationId: op, reason: reason.trim(), mode, filter: scope }, signal)
      if (signal.aborted) return
      if (!valid(b) || !matches(b, action, op) || b.mode !== mode || b.reason !== reason.trim()) throw new Error()
      saved = true
      const value = await readHistory(request, signal, b.batchId)
      if (signal.aborted) return
      const current = value.batches[0]
      if (!current || current.mode !== b.mode || current.reason !== b.reason || current.total !== b.total) throw new Error()
      display(value); detail(current); set('ready')
    } catch { if (!signal.aborted) set(saved ? 'saved' : 'unknown') }
  }
  const [progress, advance] = useState<Batch>()
  const commit = async (initial: Batch) => {
    const signal = active.current!.signal
    if (signal.aborted || !writable || state !== 'ready' || !initial.remaining || initial.mode === 'auto') return
    display(undefined); detail(undefined); advance(initial); set('busy')
    let b = initial
    try {
      while (b.remaining) {
        signal.throwIfAborted()
        // Progress is monotonic. Reopen the same segment with the original command,
        // including after a lost response. No browser storage of drafts or receipts.
        const op = `ui-archive-${b.batchId}-${b.remaining}`, action = 'archiveCommit'
        const next = await request<Receipt>({ action, batchId: b.batchId, operationId: op }, signal)
        if (signal.aborted) return
        if (!valid(next) || !matches(next, action, op) || next.batchId !== b.batchId
          || next.mode !== b.mode || next.total !== b.total || next.reason !== b.reason || next.remaining >= b.remaining
          || next.conflicts < b.conflicts || next.applied < b.applied || next.protected < b.protected) throw new Error()
        b = next; advance(b)
      }
      const value = await readHistory(request, signal, b.batchId)
      if (signal.aborted) return
      const current = value.batches[0]
      if (!current || current.remaining || current.total !== b.total || current.mode !== b.mode || current.reason !== b.reason
        || current.applied !== b.applied || current.conflicts !== b.conflicts) throw new Error()
      explain(''); display(value); detail(current); set('ready')
    } catch { if (!signal.aborted) set(b.remaining ? 'unknown' : 'saved') }
    finally { if (!signal.aborted) advance(undefined) }
  }
  const counts = (b: Batch) => h('div', tag('archive-counts'), t('总计 ', 'Total '), b.total, t(' · 保护 ', ' · Protected '), b.protected,
    t(' · 成功 ', ' · Applied '), b.applied, t(' · 冲突 ', ' · Conflicts '), b.conflicts, t(' · 剩余 ', ' · Remaining '), b.remaining)
  const mayEnable = history?.canEnable === true && batch?.mode === 'allow' && batch.remaining === 0 && batch.applied > 0
  const toggle = async (enabled: boolean) => {
    const signal = active.current!.signal
    if (!writable || signal.aborted || state !== 'ready' || (enabled && !mayEnable)) return
    const op = operationId(), action = 'archiveAuto'
    display(undefined); detail(undefined); set('busy')
    let saved = false
    try {
      const result = await request<Write & { enabled: boolean }>({ action, operationId: op, enabled }, signal)
      if (signal.aborted) return
      if (!matches(result, action, op) || result.enabled !== enabled) throw new Error()
      saved = true
      const value = await readHistory(request, signal)
      if (signal.aborted) return
      if (value.enabled !== enabled) throw new Error()
      display(value); set('ready')
    } catch { if (!signal.aborted) set(saved ? 'saved' : 'unknown') }
  }
  const canRestore = writable && batch && batch.applied > 0 && (batch.mode === 'archive' || batch.mode === 'auto')
  const byGroup = new Map<string, Row[]>()
  for (const row of history?.items ?? []) {
    const rows = byGroup.get(row.groupId)
    if (rows) rows.push(row)
    else byGroup.set(row.groupId, [row])
  }
  const reasons = new Map([
    ['current', t('当前处理', 'Current')], ['revision-limit', t('已达修订上限', 'Revision limit')],
    ['uncertain', t('交接存疑', 'Uncertain handoff')], ['return', t('有回流条件', 'Return condition')],
    ['abnormal', t('异常结束', 'Abnormal stop')], ['unavailable', t('原件不可取', 'Original unavailable')],
    ['changed', t('状态或版本已变', 'State or version changed')], ['focused', t('已聚焦', 'Focused')],
    ['retained', t('已保留', 'Retained')], ['ineligible', t('不符合条件', 'Ineligible')], ['allowed', t('已圈定', 'Allowed')],
  ])
  const modes = { archive: t('归档', 'Archive'), restore: t('恢复', 'Restore'), auto: t('自动归档', 'Auto-archive'), allow: t('圈定普通待办', 'Allow for auto-archive') }
  const status = { ready: t('待确认', 'Ready'), applied: t('成功', 'Applied'), conflict: t('冲突', 'Conflict'), protected: t('保护', 'Protected') }
  const input = (name: string, label: string, value: string, onChange: (v: string) => void, type = 'text') => h('label', null, label, ' ',
    h('input', { ...tag(name), style: field, value, type, maxLength: 256, onChange: (e: ChangeEvent<HTMLInputElement>) => onChange(e.target.value) }))
  return h('div', { style: group },
    h('div', { style: line }, button('all', t('返回全部未结', 'Back to all open'), back, false),
      button('archive-history', t('重读批次历史', 'Reload batch history'), () => void browse(), state === 'busy'), h('strong', null, t('本会话归档', 'Session archives'))),
    h('small', null, t('归档不等于已办，不关闭待办任务，不删除原文。', 'Archiving does not mark done, close outstanding tasks or delete originals.')),
    state === 'busy' && (progress ? h('div', { role: 'status' }, counts(progress),
      h('progress', { value: progress.total - progress.remaining, max: progress.total })) : h('progress')),
    state === 'failed' && h('div', { role: 'alert' }, t('无法核实批次，请刷新重开。', 'Cannot verify batches. Refresh and reopen.')),
    state === 'saved' && h('div', { role: 'alert' }, t('已保存，刷新失败。只重读历史，不重复提交。', 'Saved; refresh failed. Reload history only.')),
    state === 'unknown' && h('div', { role: 'alert' }, t('提交未确认，先重读历史核对进度，勿重复提交。来源不全时不能预览全部匹配。', 'Unconfirmed; check history before retrying. Incomplete coverage blocks all-match previews.')),
    history && h('div', { style: group },
      h('strong', { role: 'status' }, history.enabled ? t('自动归档设置：开', 'Auto-archive setting: on') : t('自动归档设置：关', 'Auto-archive setting: off')),
      h('small', null, t('仅限已确认圈定的普通待办，同一发送者后续至少办完 5 件、跨 3 轮。还需工作区接管及权限有效。',
        'Only confirmed ordinary pending items qualify after 5 later completions over 3 rounds from the same sender. Requires workspace takeover and access.')),
      writable && history.canEnable !== true && h('small', null, t('自动归档未获授权。请核对工作区接管及本人和协调者的可见范围。',
        'Auto-archive not authorized. Check workspace takeover and matching operator and lead access.')),
      writable && history.canEnable === true && !history.enabled && !mayEnable && h('small', null, t('开启前请先预览并确认圈定，或打开已确认的圈定批次。',
        'Preview and confirm an allow list, or open a confirmed allow batch, before enabling.')),
      writable && (history.enabled || mayEnable) && button('archive-auto', history.enabled ? t('关闭自动归档', 'Disable auto-archive')
        : t('对全部已圈定件开启自动归档', 'Enable auto-archive for all allowed items'), () => void toggle(!history.enabled), false)),
    history && !batch && writable && h('div', { style: group },
      input('archive-reason', t('操作理由（必填）', 'Reason (required)'), reason, explain),
      selected.length > 0 && button('archive-picked', t('仅预览归档本页已选版本：', 'Preview archive: selected versions only: ') + selected.length,
        () => void preview('archive', { versions: selected }), !reason.trim()),
      h('strong', null, t('跨页筛选', 'Filter across pages')),
      h('small', null, t('按本地入队日期（缺失时用接收日期），含起止日。可先在发送者列表勾选一个或多个组。',
        'Local queue dates, inclusive (received date if missing). Select one or more groups in Browse senders first.')),
      h('div', { style: line }, input('archive-from', t('从', 'From'), from, start, 'date'), input('archive-to', t('至', 'To'), to, end, 'date')),
      h('label', null, t('种类 ', 'Kind '), h('select', { style: field, ...tag('archive-kind'), value: kind, onChange: (e: ChangeEvent<HTMLSelectElement>) => pick(e.target.value) },
        h('option', { value: '' }, t('全部', 'All')), h('option', { value: 'agent-message' }, t('消息', 'Messages')),
        h('option', { value: 'subagent-settled' }, t('宿主结算', 'Host settlements')))),
      input('archive-through', t('截至入队序号（含）', 'Through arrival # (inclusive)'), through, limit, 'number'),
      invalid && h('small', { role: 'alert' }, t('请检查日期范围及非负整数序号。', 'Check date range and non-negative integer sequence.')),
      h('span', null, groupIds.length ? t('已选发送者 ', 'Selected senders ') + groupIds.length : t('全部发送者', 'All senders')),
      h('div', { style: line }, button('archive-preview', t('预览归档全部匹配（跨页）', 'Preview archive: all matches across pages'), () => void preview('archive', filter), disabled),
        button('restore-matches', t('预览恢复全部匹配的可见归档', 'Preview restoring all matching visible archives'), () => void preview('restore', filter), disabled),
        history.canEnable === true && button('allow-preview', t('预览圈定全部匹配的普通待办', 'Preview allowing all matching ordinary pending items'), () => void preview('allow', filter), disabled),
        history.canEnable === true && selected.length > 0 && button('allow-picked', t('仅预览圈定已选版本', 'Preview allowing selected versions only'),
          () => void preview('allow', { versions: selected }), !reason.trim()))),
    history && !batch && h('div', { style: group },
      h('strong', null, t('批次历史', 'Batch history')),
      !history.batches.length && h('span', null, t('暂无批次', 'No batches')),
      history.batches.map(b => h('section', { key: b.batchId, style: { ...group, borderTop: field.border } },
        h('strong', null, modes[b.mode], ' · ', b.batchId), h('span', null, b.reason), counts(b),
        button('archive-detail', t('查看批次', 'View batch'), () => void browse(b.batchId), false))),
      history.next && button('archive-next', t('下一页批次', 'Next batches'), () => void browse(undefined, history.next!), false)),
    history && batch && h('div', { style: group },
      h('strong', null, modes[batch.mode], ' · ', batch.batchId, ' · ', batch.reason), counts(batch),
      writable && batch.remaining > 0 && batch.mode !== 'auto' && (batch.mode !== 'allow' || history.canEnable === true) && h('div', { style: line },
        h('small', null, t('将分段提交此固定批次，可能部分成功。新到件不入批。', 'This fixed batch commits in segments. Partial success is possible. New arrivals are excluded.')),
        button('archive-commit', t('确认：', 'Confirm: ') + modes[batch.mode], () => void commit(batch), false)),
      canRestore && h('div', { style: group },
        input('archive-reason', t('恢复理由（必填）', 'Restore reason (required)'), reason, explain),
        h('small', null, t('只恢复仍匹配的归档版本为待办，并保护其不被自动重归档。不会恢复旧委派或执行权。',
          'Only matching archived versions return to pending, protected from automatic re-archiving. Prior assignments and authority are not restored.')),
        button('restore-batch', t('预览恢复此批次', 'Preview restoring this batch'), () => void preview('restore', { batchId: batch.batchId }), !reason.trim())),
      [...byGroup].map(([groupId, rows]) => h('section', { key: groupId, style: { ...group, borderTop: field.border } },
        h('strong', { title: groupId }, rows[0]?.agentName, ' · ', groupId.slice(-8), ' · ', rows.length),
        h('div', { style: line },
          button('archive-open', t('查看本组原文与历史', 'View group originals & history'), () => open(groupId), false),
          canRestore && rows.some(r => r.status === 'applied') && button('restore-group', t('预览恢复整组（跨批次）', 'Preview restoring group across batches'),
            () => void preview('restore', { groupIds: [groupId] }), !reason.trim())))),
      history.items.map(row => h('div', { ...tag('archive-item'), 'data-status': row.status, key: row.itemId, style: line },
        h('span', null, '#', row.seq, ' · ', row.agentName, ' · ', row.groupId.slice(-8), ' · ', status[row.status],
          row.reason && ' · ' + (reasons.get(row.reason) ?? row.reason)),
        h('details', null, h('summary', null, t('版本', 'Version')), row.itemId, '@', row.version),
        canRestore && row.status === 'applied' && button('restore-item', t('预览恢复此版本', 'Preview restoring version'),
          () => void preview('restore', { versions: [{ itemId: row.itemId, version: row.version }] }), !reason.trim())))))
}
