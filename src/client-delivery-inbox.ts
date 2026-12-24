import { createElement as h, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, ChangeEvent, ReactElement } from 'react'

import { DeliveryArchive } from './client-delivery-archive.js'

export type Props = {
  t(zh: string, en: string): string; writable: boolean; canReadFacts: boolean; operationId(): string
  field: CSSProperties; line: CSSProperties; group: CSSProperties
  button(name: string, label: string, click: () => void, disabled: boolean): ReactElement
  request<T>(command: object, signal: AbortSignal): Promise<T>
}
type Chunk = { text: string; offset: number; totalBytes: number; digest: string; complete: boolean }
type Exact = { itemId: string; version: string }
// Keep the client projection local. The service type also pulls in Host-only declarations.
type Item = Exact & {
  state: 'pending' | 'current' | 'done'; archived?: true; stateRevision: number; seq: number; messageId: string; kind: 'agent-message' | 'subagent-settled'
  blocks?: { type: 'text'; text: string }[]; unavailable?: string; returnRef?: string; basisRef?: string
  chunk?: Chunk
  metadataDigest?: string
  metadataChunk?: Chunk
  arrivalSeq?: number; arrivalIndex?: number
  form: 'relay' | 'notice'; sender: string; senderSessionId: string; senderCreatedAt?: number; agentName?: string; continuable?: boolean; replyTo?: { agent: string }
  stopReason?: string; summary?: string; delivery?: 'uncertain' | 'notice'; enqueuedAt?: number; receivedAt?: number
  previousBySender?: { basis: 'same-sender'; seq: number; arrivalIndex?: number; messageId: string }
  responsibilities?: { workflowId: string; localTicketId: string; generation: number | null; lastGeneration?: number
    role: string; slot: string; delegationVersion: string; revision: number }[]
}
type Page = { action: 'list'; items: Item[]; total: number; next: string | null; complete: boolean;
  coverage: { startSeq: number; end: number; gap: boolean; newer: boolean; from?: number; through?: number;
    phases?: { uncommitted: number; entered: number; returned: number; canceled: number; duplicates: number } } }
type Result = Exact & { stateRevision: number; status: 'applied' | 'unchanged' | 'conflict' }
type Receipt = { action: 'update'; operationId: string; results: Result[]; refresh?: Page; refreshFailed?: true }
const exact = (item: Exact) => item.itemId + '@' + item.version
const valid = (v: unknown) => Number.isSafeInteger(v) && Number(v) >= 0
type Query = { action: 'list' } | { action: 'group'; groupId: string; includeHistory: boolean }
type Sender = { groupId: string; agentName?: string; pending: number; current: number; messages: number; settlements: number; uncertain: number; oldest: number; latest: number; focused: boolean }
type Overview = Omit<Page, 'action' | 'items'> & { action: 'groups'; groups: Sender[]; open: number; current: number }

async function overview(request: Props['request'], signal: AbortSignal) {
  const rows = new Map<string, Sender>(), seen = new Set<string>()
  const first = await request<Overview>({ action: 'groups' }, signal)
  const coverage = { ...first.coverage }
  let page = first
  for (;;) {
    signal.throwIfAborted()
    if (page.action !== 'groups' || !Array.isArray(page.groups) || page.complete !== (page.next === null)
      || page.total !== first.total || page.open !== first.open || page.current !== first.current
      || !valid(coverage.startSeq) || !valid(coverage.end) || coverage.startSeq !== page.coverage.startSeq || coverage.end !== page.coverage.end
      || typeof page.coverage.gap !== 'boolean' || typeof page.coverage.newer !== 'boolean'
      || (page.coverage.from !== undefined && (page.coverage.from !== rows.size || page.coverage.through !== rows.size + page.groups.length))) throw new Error()
    coverage.gap ||= page.coverage.gap; coverage.newer ||= page.coverage.newer
    for (const row of page.groups) {
      if (typeof row.groupId !== 'string' || !row.groupId || rows.has(row.groupId) || typeof row.focused !== 'boolean'
        || row.agentName !== undefined && typeof row.agentName !== 'string'
        || ![row.pending, row.current, row.messages, row.settlements, row.uncertain, row.oldest, row.latest].every(valid)) throw new Error()
      rows.set(row.groupId, row)
    }
    if (page.next === null) break
    if (!page.groups.length || !page.next || typeof page.next !== 'string' || seen.has(page.next)) throw new Error()
    seen.add(page.next)
    page = await request<Overview>({ action: 'groups', cursor: page.next }, signal)
  }
  const groups = [...rows.values()]
  if (rows.size !== first.total || groups.reduce((n, r) => n + r.pending + r.current, 0) !== first.open
    || groups.reduce((n, r) => n + r.current, 0) !== first.current) throw new Error()
  return { ...first, coverage, groups }
}

function check(page: Page, history: boolean) {
  if (page.action !== 'list' || !page.complete || page.next !== null || !Array.isArray(page.items) || page.total !== page.items.length
    || !valid(page.coverage.startSeq) || !valid(page.coverage.end) || typeof page.coverage.gap !== 'boolean'
    || new Set(page.items.map(row => row.itemId)).size !== page.items.length) throw new Error()
  for (const item of page.items) {
    if (!item.itemId || !item.version || !item.sender || !item.messageId || !valid(item.seq) || !valid(item.stateRevision)
      || item.arrivalSeq !== undefined && !valid(item.arrivalSeq) || item.arrivalIndex !== undefined && !valid(item.arrivalIndex)
      || !(history ? ['current', 'pending', 'done'] : ['current', 'pending']).includes(item.state)
      || item.archived !== undefined && (!history || item.archived !== true) || !['agent-message', 'subagent-settled'].includes(item.kind)) throw new Error()
    if (item.senderSessionId !== item.sender || item.form !== (item.kind === 'agent-message' ? 'relay' : 'notice')
      || item.delivery !== undefined && !['notice', 'uncertain'].includes(item.delivery)
      || item.replyTo !== undefined && (item.continuable !== true || !valid(item.senderCreatedAt) || typeof item.replyTo.agent !== 'string' || !item.replyTo.agent)
      || item.previousBySender !== undefined && (!valid(item.senderCreatedAt) || !valid(item.previousBySender.seq)
        || item.previousBySender.arrivalIndex !== undefined && !valid(item.previousBySender.arrivalIndex) || typeof item.previousBySender.messageId !== 'string')
      || [item.agentName, item.summary, item.stopReason].some(text => text !== undefined && typeof text !== 'string')
      || item.responsibilities !== undefined && (!Array.isArray(item.responsibilities) || item.responsibilities.some(link =>
        !(link.generation === null || valid(link.generation)) || !valid(link.revision)
        || [link.workflowId, link.localTicketId, link.role, link.slot, link.delegationVersion].some(v => typeof v !== 'string')))) throw new Error()
    if (item.unavailable) continue
    if (!Array.isArray(item.blocks) || !item.blocks.length || item.blocks.some(block => block.type !== 'text' || typeof block.text !== 'string')) throw new Error()
  }
  return page
}

// Keep the entire cut private until its last complete original. Never combine
// a failed read with a new cut, or expose a prefix as an actionable item.
async function assemble(first: Page, request: Props['request'], signal: AbortSignal, query: Query = { action: 'list' }) {
  const items: Item[] = [], seen = new Set<string>(), encoder = new TextEncoder()
  const coverage = { ...first.coverage }
  let waiting: { header: string; digest: string; body: Item } | undefined
  let part: { key: string; bytes: number; text: string[] } | undefined, page = first
  for (;;) {
    signal.throwIfAborted()
    const { startSeq, end, from, through } = page.coverage
    if (page.action !== 'list' || page.total !== first.total || startSeq !== coverage.startSeq || end !== coverage.end
      || page.complete !== (page.next === null) || !Array.isArray(page.items) || (page.next && !page.items.length)
      || (from !== undefined && (from !== items.length || through !== from + page.items.length))) throw new Error()
    coverage.gap ||= page.coverage.gap; coverage.newer ||= page.coverage.newer
    for (const { chunk, metadataChunk, metadataDigest, ...item } of page.items) {
      const piece = metadataChunk ?? chunk
      if (waiting) {
        if (!metadataChunk || chunk || metadataDigest !== undefined || metadataChunk.digest !== waiting.digest
          || JSON.stringify(item) !== waiting.header) throw new Error()
      } else if (metadataChunk || (chunk && (item.unavailable || item.blocks))) throw new Error()
      if (metadataDigest !== undefined && (!/^[a-f0-9]{64}$/.test(metadataDigest)
        || item.summary !== undefined || item.responsibilities !== undefined)) throw new Error()
      let body = item
      if (piece) {
        if (!valid(piece.totalBytes) || typeof piece.text !== 'string' || !piece.text || !/^[a-f0-9]{64}$/.test(piece.digest)) throw new Error()
        const key = JSON.stringify([item, metadataDigest, !!metadataChunk, piece.totalBytes, piece.digest])
        part ??= { key, bytes: 0, text: [] }
        if (part.key !== key || part.bytes !== piece.offset) throw new Error()
        part.text.push(piece.text); part.bytes += encoder.encode(piece.text).byteLength
        if (part.bytes > piece.totalBytes || piece.complete !== (part.bytes === piece.totalBytes)) throw new Error()
        if (!piece.complete) continue
        const content = part.text.join('')
        part = undefined
        // HTTP may lack SubtleCrypto. The host rechecks both hashes on every cursor;
        // in secure contexts verify the assembled encoding independently as well.
        if (crypto.subtle) {
          const hash = await crypto.subtle.digest('SHA-256', encoder.encode(content))
          if (Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('') !== piece.digest) throw new Error()
        }
        const value = JSON.parse(content)
        if (waiting) {
          if (!value || typeof value !== 'object' || Array.isArray(value) || !Object.keys(value).length
            || Object.keys(value).some(key => key !== 'summary' && key !== 'responsibilities')) throw new Error()
          items.push({ ...waiting.body, ...value })
          waiting = undefined
          continue
        }
        body = { ...item, blocks: value }
      } else if (part) throw new Error()
      if (metadataDigest) {
        const { blocks, ...header } = body
        waiting = { header: JSON.stringify(header), digest: metadataDigest, body }
      } else items.push(body)
    }
    if (page.next === null) break
    if (typeof page.next !== 'string' || !page.next || seen.has(page.next)) throw new Error()
    seen.add(page.next)
    page = await request<Page>({ ...query, cursor: page.next }, signal)
  }
  signal.throwIfAborted()
  if (part || waiting) throw new Error()
  return check({ ...first, coverage, items, next: null, complete: true }, query.action === 'group' && query.includeHistory)
}
function verified(receipt: Receipt, op: string, items: Item[]) {
  if (receipt.action !== 'update' || op !== receipt.operationId || !Array.isArray(receipt.results) || receipt.results.length !== items.length) throw new Error()
  const remaining = new Set(items.map(exact))
  for (const row of receipt.results) if (!remaining.delete(exact(row)) || !valid(row.stateRevision) || !['applied', 'unchanged', 'conflict'].includes(row.status)) throw new Error()
  return receipt.results
}
// Reserve the largest possible successful per-item receipt and the optional
// refresh failure flag. Never split a single user confirmation into multiple writes.
function fitsReceipt(items: Item[]) {
  const receipt = { schemaVersion: 2, representationVersion: 2, kind: 'receipt', action: 'update', operationId: 'ui-' + '0'.repeat(32),
    results: items.map(({ itemId, version, stateRevision }) => ({ itemId, version, stateRevision: stateRevision + 1, status: 'unchanged' })),
    appliedRevision: Number.MAX_SAFE_INTEGER, replayed: false, refreshFailed: true }
  return new TextEncoder().encode(JSON.stringify(receipt)).length <= 8192
}
function sequenceLabel(item: { seq: number; arrivalSeq?: number; arrivalIndex?: number }) {
  return String(item.arrivalSeq ?? item.seq) + (item.arrivalIndex ? '.' + item.arrivalIndex : '')
}
function ordered(items: Item[], bySender: boolean) {
  const sequence = [...items].sort((a, b) => (a.arrivalSeq ?? a.seq) - (b.arrivalSeq ?? b.seq) || (a.arrivalIndex ?? 0) - (b.arrivalIndex ?? 0))
  if (!bySender) return sequence
  const groups = new Map<string, Item[]>()
  for (const item of sequence) {
    // A display name or a session ID alone is not a creation identity.
    const key = !item.unavailable && item.senderSessionId && valid(item.senderCreatedAt)
      ? JSON.stringify([item.senderSessionId, item.senderCreatedAt]) : JSON.stringify([item.itemId])
    const group = groups.get(key)
    if (group) group.push(item)
    else groups.set(key, [item])
  }
  return [...groups.values()].flat()
}

export function DeliveryInbox(props: Props) {
  const { t, canReadFacts, writable, operationId, field, line, group, button, request } = props
  const [archive, manage] = useState<{ selected: Exact[]; groupIds: string[] }>()
  const [checked, mark] = useState<string[]>([])
  const active = useRef<AbortController | null>(null)
  const [page, display] = useState<Page>()
  const [picked, choose] = useState<string[]>([])
  const [bySender, groupSenders] = useState(true)
  const [returnRef, setReturn] = useState('')
  const [results, report] = useState<Result[]>()
  const [state, set] = useState<'loading' | 'ready' | 'failed' | 'writing' | 'uncertain' | 'refreshFailed'>('loading')
  const [query, setQuery] = useState<Query>({ action: 'list' })
  const [summary, show] = useState<Overview>()
  const load = async (next: Query | { action: 'groups' }) => {
    const signal = active.current!.signal
    manage(undefined); mark([]); display(undefined); show(undefined); report(undefined); set('loading'); choose([]); setReturn('')
    try {
      if (next.action === 'groups') show(await overview(request, signal))
      else {
        setQuery(next)
        display(await assemble(await request<Page>(next, signal), request, signal, next))
      }
      if (!signal.aborted) set('ready')
    } catch { if (!signal.aborted) set('failed') }
  }
  useLayoutEffect(() => {
    const scope = new AbortController(); active.current = scope
    void load({ action: 'list' })
    return () => scope.abort()
  }, [])
  const selected = page?.items.filter(item => !item.unavailable && picked.includes(exact(item))) ?? []
  const tooLarge = !fitsReceipt(selected)
  const phases = page?.coverage.phases
  const update = async (to: 'pending' | 'current' | 'done') => {
    const signal = active.current!.signal
    if (!writable || tooLarge || signal.aborted || !selected.length || state !== 'ready') return
    const changes = selected.map(({ itemId, version, stateRevision, returnRef: prior, basisRef }) => {
      const ref = returnRef.trim() || prior
      return { itemId, version, expectedStateRevision: stateRevision, to, ...(to !== 'done' && ref ? { returnRef: ref } : {}), ...(basisRef ? { basisRef } : {}) }
    })
    const op = operationId()
    report(undefined); set('writing'); display(undefined); choose([]); setReturn('')
    try {
      const receipt = await request<Receipt>({ action: 'update', operationId: op, changes, refresh: true }, signal)
      if (signal.aborted) return
      report(verified(receipt, op, selected))
      setQuery({ action: 'list' })
      if (!receipt.refresh || receipt.refreshFailed) { set('refreshFailed'); return }
      try { display(await assemble(receipt.refresh, request, signal)); set('ready') } catch { if (!signal.aborted) set('refreshFailed') }
    } catch { if (!signal.aborted) set('uncertain') }
  }
  const [bookmark, notice] = useState<'saved' | 'unchanged'>()
  const focus = async (groupId?: string) => {
    const signal = active.current!.signal
    if (!writable || signal.aborted || state !== 'ready') return
    const op = operationId(), action = groupId ? 'focus' : 'unfocus'
    set('writing'); show(undefined); notice(undefined)
    try {
      const value = await request<{ action: string; operationId: string; changed: boolean }>({ action, operationId: op, ...(groupId && { groupId }) }, signal)
      if (signal.aborted) return
      if (value.action !== action || value.operationId !== op || typeof value.changed !== 'boolean') throw new Error()
      notice(value.changed ? 'saved' : 'unchanged')
      await load({ action: 'groups' })
    } catch { if (!signal.aborted) set('uncertain') }
  }
  const resultLabel = { applied: t('已保存', 'Saved'), unchanged: t('未变化', 'Unchanged'), conflict: t('冲突，版本已变，请重读', 'Conflict: version changed. Reload.') }
  if (archive) return h(DeliveryArchive, { ...props, ...archive, back: () => void load({ action: 'list' }),
    open: groupId => void load({ action: 'group', groupId, includeHistory: true }) })
  const disabled = tooLarge || !selected.length || state !== 'ready'
  return h('div', { style: group },
    (state === 'ready' || state === 'failed') && h('div', { style: line },
      button('all', t('全部未结', 'All open'), () => void load({ action: 'list' }), !!page && query.action === 'list'),
      button('archive', t('归档管理', 'Manage archives'), () => {
        manage({ selected: selected.map(({ itemId, version }) => ({ itemId, version })),
          groupIds: page && query.action === 'group' ? [query.groupId] : checked })
        display(undefined); show(undefined); report(undefined); choose([]); setReturn('')
      }, false),
      button('groups', t('按发送者查看', 'Browse senders'), () => void load({ action: 'groups' }), !!summary)),
    bookmark && h('span', { role: 'status' }, bookmark === 'saved' ? t('书签已保存', 'Bookmark saved') : t('书签未变化', 'Bookmark unchanged')),
    summary && h('div', { style: group },
      h('strong', null, t('发送者 ', 'Senders '), summary.total, t(' · 未结 ', ' · Open '), summary.open, t(' · 当前 ', ' · Current '), summary.current),
      summary.coverage.gap && h('span', { role: 'alert' }, t('覆盖有缺口，勿按空箱处理。', 'Coverage gaps. Do not assume the inbox is empty.')),
      summary.coverage.newer && h('span', null, t('有新件，请刷新', 'New arrivals; refresh')),
      writable && h('div', { style: line }, button('unfocus', t('取消组聚焦', 'Clear group focus'), () => void focus(), false),
        h('small', null, t('组书签不改变逐件状态。', 'Group bookmarks do not change item states.'))),
      summary.groups.map(row => h('section', { key: row.groupId, style: { ...group, borderTop: field.border } },
        h('strong', { title: row.groupId }, row.agentName, ' · ', row.groupId.slice(-8), row.focused && t(' · 聚焦中', ' · Focused')),
        h('small', null, t('稍后 ', 'Pending '), row.pending, t(' · 当前 ', ' · Current '), row.current, t(' · 消息 ', ' · Messages '), row.messages,
          t(' · 结算 ', ' · Settlements '), row.settlements, t(' · 存疑 ', ' · Uncertain '), row.uncertain),
        h('small', null, t('最早未结 #', 'Oldest open #'), row.oldest, t(' · 最新入队 #', ' · Latest arrival #'), row.latest),
        writable && h('label', null, h('input', { type: 'checkbox', 'data-delivery': 'archive-group', checked: checked.includes(row.groupId),
          onChange: () => mark(ids => ids.includes(row.groupId) ? ids.filter(id => id !== row.groupId) : [...ids, row.groupId]) }),
          t('选择此组后打开归档管理', 'Select group for Manage archives')),
        h('div', { style: line },
          writable && !row.focused && button('focus', t('聚焦此组', 'Focus group'), () => void focus(row.groupId), false),
          button('group', t('本组未结', 'Open in group'), () => void load({ action: 'group', groupId: row.groupId, includeHistory: false }), false),
          button('group-history', t('含已办与归档', 'Include done & archived'), () => void load({ action: 'group', groupId: row.groupId, includeHistory: true }), false))))),
    results && h('div', { 'data-delivery': 'receipt', role: 'status' }, results.map(r => h('div', { key: exact(r) }, exact(r), ' · ', resultLabel[r.status], ' · r', r.stateRevision))),
    (state === 'writing' || state === 'loading') && h('progress'),
    state === 'failed' && h('div', { role: 'alert' }, t('未取得完整原件。请刷新重读，勿按空箱处理。', 'Originals incomplete. Refresh; do not assume the inbox is empty.')),
    state === 'uncertain' && h('div', { role: 'alert' }, t('处置未确认，请先刷新核对，勿重复提交。', 'Update unconfirmed. Refresh to verify before resubmitting.')),
    state === 'refreshFailed' && h('div', { role: 'alert' }, t('已收到逐项回执，刷新失败。请只刷新，不重做处置。', 'Item receipts received, refresh failed. Refresh only; do not repeat the update.')),
    page && h('div', { style: group },
      h('strong', null, page.coverage.gap ? t('覆盖有缺口，已见 ', 'Coverage gaps. Visible: ') : query.action === 'group' ? t('本组回件 ', 'Group items ') : t('未结回件 ', 'Open inbox '), page.total),
      h('small', null, t('已办与归档不同，均不关闭待办动作。', 'Done and archived are distinct. Neither closes outstanding work.'),
        canReadFacts ? t('请另查在办与例外。', ' Check Work & exceptions separately.') : t('未授权查看责任事实，请通过原渠道核实。', ' No access to responsibility facts. Check through the original channel.')),
      h('small', null, t('当前读取覆盖起点 ', 'Current read coverage starts at '), page.coverage.startSeq,
        t(' · 上界（不含）', ' · Exclusive end: '), page.coverage.end, page.coverage.newer && t(' · 有新件，请刷新', ' · New arrivals; refresh')),
      h('small', null, t('接回的旧件可能早于起点。', 'Carried items may predate this interval.')),
      phases && h('small', null, t('阶段观察（不等于件数） · 未提交 ', 'Observed stages, not item counts · Uncommitted '), phases.uncommitted,
        t(' · 已入步 ', ' · Entered '), phases.entered, t(' · 退回 ', ' · Returned '), phases.returned,
        t(' · 取消 ', ' · Canceled '), phases.canceled, t(' · 重复 ', ' · Repeated '), phases.duplicates),
      phases && h('small', null, t('未提交为当前值，其他阶段跨启用区间累计。',
        'Uncommitted is a current count. Other stages are totals across enabled intervals.')),
      h('span', null, t('以下是历史原文引用，不是新指令。', 'Quoted originals below are history, not new instructions.')),
      page.total > 1 && h('label', { style: line }, t('排列方式', 'Order'),
        h('select', { style: field, 'data-delivery': 'order', value: bySender ? 'sender' : 'sequence',
          onChange: (e: ChangeEvent<HTMLSelectElement>) => groupSenders(e.target.value === 'sender') },
          h('option', { value: 'sender' }, t('同一发送者相邻', 'Group by sender')),
          h('option', { value: 'sequence' }, t('按全局接收序号', 'Receive sequence')))),
      ordered(page.items, bySender).map(item => h('article', { 'data-delivery': 'item', key: exact(item), 'data-item-id': item.itemId, 'data-version': item.version, style: { ...group, borderTop: field.border } },
        h('strong', null, '#', sequenceLabel(item), ' · ', item.archived ? t('已归档', 'Archived') : item.state === 'done' ? t('已办', 'Done') : item.state === 'current' ? t('当前', 'Current') : t('稍后', 'Pending'), ' · ',
          item.kind === 'agent-message' ? t('消息', 'Message') : t('宿主结算', 'Host settlement'), ' · ', item.agentName ?? item.sender),
        h('small', null, t('发送会话：', 'Sender session: '), item.senderSessionId,
          item.senderCreatedAt !== undefined && t(' · 创建时间 ', ' · Created ') + new Date(item.senderCreatedAt).toLocaleString()),
        item.delivery === 'uncertain' ? h('strong', { role: 'alert' }, t('交接不明，待人工核对原生记录，勿重发。',
          'Uncertain handoff. Check native records manually. Do not resend.'))
          : h('small', null, item.delivery === 'notice' ? t('短通知', 'Short notice') : t('原生投递', 'Native delivery')),
        h('small', null, item.continuable === false ? t('不可续聊', 'Cannot continue')
          : item.continuable !== true ? t('续聊能力未核实', 'Continuation unverified')
          : item.replyTo ? t('可续聊 · send_message 的 agent：', 'Continuable · send_message agent: ') + item.replyTo.agent
          : t('可续聊 · 回信地址未核实', 'Continuable · Reply address unverified')),
        item.kind === 'subagent-settled' && h('small', null, t('停止原因：', 'Stop reason: '), item.stopReason || t('未核实', 'Unverified')),
        item.summary && h('div', { style: { whiteSpace: 'pre-wrap' } }, t('结算摘要：', 'Settlement summary: '), item.summary),
        h('details', null, h('summary', null, t('原件与版本', 'Original & version')),
          h('div', null, item.messageId, ' · ', exact(item), ' · r', item.stateRevision),
          item.enqueuedAt !== undefined && h('div', null, t('入队：', 'Queued: '), new Date(item.enqueuedAt).toLocaleString()),
          item.receivedAt !== undefined && h('div', null, t('接收：', 'Received: '), new Date(item.receivedAt).toLocaleString())),
        canReadFacts && !!item.responsibilities?.length && h('div', null, h('strong', null, t('入队时责任', 'At arrival')),
          item.responsibilities.map((link, index) => h('div', { key: index }, link.workflowId, ' / ', link.localTicketId, ' · ',
            link.generation !== null ? 'T ' + link.generation : t('无 T', 'No T'),
            link.lastGeneration !== undefined && t('（上次代次 ', ' (last generation ') + link.lastGeneration + t('）', ')'),
            ' · ', link.role, link.slot !== link.role && ' / ' + link.slot, t(' · 委派版本 ', ' · Delegation '), link.delegationVersion, ' · r', link.revision))),
        item.previousBySender?.basis === 'same-sender' && h('small', null, t('同一发送者的上一件：#', 'Previous from same sender: #'),
          sequenceLabel(item.previousBySender), ' · ', item.previousBySender.messageId,
          t('。仅同一发送者，不证明同次运行或回复关系。', '. Same sender only; not proof of the same run or a reply.')),
        item.returnRef && h('div', null, t('回流条件：', 'Return condition: '), item.returnRef),
        item.basisRef && h('div', null, t('依据：', 'Basis: '), item.basisRef),
        item.unavailable ? h('span', null, t('原件不可取，请查原渠道后刷新：', 'Original unavailable. Check source and refresh: '), item.unavailable)
          : item.blocks!.map(({ text }, i) => h('pre', { key: i, 'data-delivery': 'block', style: { margin: 0, borderInlineStart: field.border, paddingInlineStart: 8, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', font: 'inherit' } }, text)),
        writable && !item.archived && item.state !== 'done' && !item.unavailable && h('label', null, h('input', { type: 'checkbox', 'data-delivery': 'select', checked: picked.includes(exact(item)),
          onChange: () => choose(before => before.includes(exact(item)) ? before.filter(k => k !== exact(item)) : [...before, exact(item)]) }), t('选择此版本', 'Select this version')))),
      writable && page.total > 0 && h('div', { style: group },
        h('label', null, t('回流条件引用（可选） ', 'Return reference (optional) '), h('input', { 'data-delivery': 'returnRef', style: field, maxLength: 256, value: returnRef, onChange: (e: ChangeEvent<HTMLInputElement>) => setReturn(e.target.value) })),
        h('span', null, t('已选 ', 'Selected '), selected.length, t(' 项。当前处理仅作书签；仅看全、已全部办完或明确无需处理才确认。', '. Current is a bookmark. Confirm only fully reviewed versions with all issues resolved or no action needed.')),
        tooLarge && h('span', { role: 'alert' }, t('本批回执可能超过 8 KiB，请减少选择，分批确认。尚未提交。',
          'This receipt could exceed 8 KiB. Select fewer items per batch. Nothing submitted.')),
        h('div', { style: line }, button('current', t('当前处理', 'Current'), () => void update('current'), disabled),
          button('pending', t('稍后处理', 'Pending'), () => void update('pending'), disabled),
          button('done', t('确认已办', 'Confirm done'), () => void update('done'), disabled)))))
}
