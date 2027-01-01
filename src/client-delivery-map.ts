import { createElement as h, useState, type ReactElement } from 'react'
import type { Context } from '@deepseek-ai/cordis'
import type { DeliveryMapView } from './controls/delivery-map.js'
import type { InputProgress } from './controls/remote-contract.js'
import type { DecisionText } from './client-recommendation-policy.js'
import { checkoutLabel, completionRate, workspacePath } from './client-document-mapping.js'

function partialCounts(p: NonNullable<DeliveryMapView['partial']>, t: DecisionText) {
  return [t('仅供参考', 'For reference only'), t(`共 ${p.total} 个节点`, `${p.total} nodes`),
    p.blocked && t(`已知阻塞 ${p.blocked}`, `Known blocked ${p.blocked}`),
    p.inProgress && t(`已知进行中 ${p.inProgress}`, `Known in progress ${p.inProgress}`),
    p.completed && t(`已知完成 ${p.completed}`, `Known completed ${p.completed}`),
    p.idle && t(`已知未开始 ${p.idle}`, `Known not started ${p.idle}`),
    t(`状态未知 ${p.unknown}`, `Status unknown ${p.unknown}`)].filter(Boolean).join(' · ')
}

export function mappedCounts(map: DeliveryMapView, t: DecisionText): string {
  const batch = map.sources.map(item => item.batch).join(' / ')
  if (map.mode === 'control') return batch + ' · ' + referenceStatus(map.sources[0]!, t)
  if (map.partial) return batch + ' · ' + partialCounts(map.partial, t)
  return batch + ' · ' + (map.used === null ? t('进度未知', 'Progress unknown') : t(`共 ${map.rows.length} 个任务`, `${map.rows.length} tasks`))
}

export function mappedLabel(map: Pick<DeliveryMapView, 'used' | 'capacity' | 'mode'>, t: DecisionText): string {
  if (map.mode === 'control') return t('调度参考', 'Dispatch reference')
  return 'T ' + (map.used === null ? t('未知', 'unknown') : map.used + (map.capacity === null ? '' : '/' + map.capacity))
}

function rateSuffix(completed: number, total: number, t: DecisionText) {
  const rate = completionRate(completed, total, t)
  return rate ? ' · ' + rate : ''
}

type DeliverySummary = DeliveryMapView | NonNullable<InputProgress['deliveryMap']>

// A failed sibling source suppresses aggregate counts, not current nodes without a stage.
export function hasUnknownNodes(map: DeliverySummary): boolean {
  if (map.mode === 'control' || map.progress) return false
  if (map.partial) return true
  return 'rows' in map && map.rows.some(row => row.status === 'reference'
    && map.sources.some(source => source.batch === row.batch && source.status === 'current'))
}

export function mappedDescription(map: DeliverySummary, t: DecisionText): string {
  if (map.mode === 'control') return t('只读控制册，可能滞后。不代表当前工作状态或签收结果。',
    'Read-only control log. It may lag and does not establish current work or acceptance.')
  if (map.partial) return partialCounts(map.partial, t) + t(
    '。T 未知，完成总数、未开始总数和完成率未知。只统计所读原件能确认的状态。',
    '. T unknown. Totals for completed and not started, and the completion rate, are unknown. Only documented states are counted.')
  const reference = map.capacity ?? t('未配置', 'not set')
  if (hasUnknownNodes(map)) return t(
    `仅供参考。T 未知 / 参考值 ${reference}。部分来源不可用，仅列出可核实的节点。`,
    `For reference only. T unknown / target ${reference}. Some sources are unavailable; only verified nodes are shown.`)
  const total = 'total' in map ? map.total : map.rows.length
  if (map.used === null || !map.progress || total === null) return t(
    `T 占用未知 / 参考值 ${reference}。请核对交付文档和绑定。`,
    `T usage unknown / target ${reference}. Check the delivery document and binding.`)
  const { inProgress, blocked, completed } = map.progress
  const idle = total - inProgress - blocked - completed
  return t(`T 仅统计进行中任务（含已签收待归还）：占用 ${inProgress} / 参考值 ${reference}。阻塞 ${blocked}、未开始 ${idle}、已完成 ${completed}，均不计入 T。快照可能滞后，以最新交付文档为准。`,
    `T counts only tasks in progress, including accepted tasks awaiting return: ${inProgress} in use / target ${reference}. Blocked ${blocked}, Not started ${idle}, Completed ${completed} do not count. This snapshot may lag. Check the latest delivery document.`) + rateSuffix(completed, total, t)
}

export type DeliveryFilter = keyof NonNullable<DeliveryMapView['progress']>
export function isDeliveryFilter(key: string | null): key is DeliveryFilter {
  return key === 'completed' || key === 'inProgress' || key === 'blocked'
}
export const deliveryBlue = 'var(--wf-active, var(--dsw-alias-state-business-primary, #2563eb))'
const muted = 'var(--dsw-alias-label-secondary, inherit)'
const warning = 'var(--wf-blocked, var(--dsw-alias-state-warn-label, inherit))'
const border = '1px solid var(--dsw-alias-border-l2)'
export function deliveryStatus(status: DeliveryFilter, t: DecisionText) {
  switch (status) {
    case 'blocked': return { label: t('阻塞', 'Blocked'), title: t('阻塞任务', 'Blocked tasks'), color: warning,
      hint: t('所有暂停或受阻的任务，均不计入 T。', 'All paused or blocked tasks are excluded from T.') }
    case 'inProgress': return { label: t('进行中', 'In progress'), title: t('进行中任务', 'Tasks in progress'), color: deliveryBlue,
      hint: t('正在办理或已签收待归还的任务，不含阻塞项。', 'Active work, including accepted tasks awaiting return. Blocked tasks are separate.') }
    case 'completed': return { label: t('完成', 'Done'), title: t('已完成任务', 'Completed tasks'), color: 'var(--wf-completed, var(--dsw-alias-state-success-primary, inherit))',
      hint: t('交付文档已记录归还，这些任务不再占用文档 T。', 'The document records these tasks as returned. They no longer occupy document T.') }
  }
}

const meta = { color: muted, fontSize: '12px', lineHeight: 1.6 }
const wrap = { display: 'flex', flexWrap: 'wrap' as const, gap: '3px 10px', alignItems: 'baseline', minWidth: 0 }
const labelStyle = { fontSize: '12px', fontWeight: 600, color: muted }
const card = { border, borderRadius: 10, padding: '10px 12px', minWidth: 0, background: 'var(--dsw-alias-bg-base, transparent)' }
const grid = { display: 'grid', gap: 8, minWidth: 0, overflowWrap: 'anywhere' as const }
const summary = { ...meta, cursor: 'pointer', width: 'fit-content', maxWidth: '100%' }
type NodeRow = DeliveryMapView['rows'][number]

export type OpenSource = (source: string) => boolean

interface WorkspaceList {
  readonly list: { getSnapshot(): { items: readonly { workspaceId: string; path: string; sessionIds: readonly string[] }[] } }
}

// Mappings are relative to the workspace's main folder, not a session's moving cwd.
// Use DSH's session file address grammar: the native viewer authorizes the read.
export function openDeliveryDocument(ctx: Context, sessionId: string, workspaceId: string, source: string): boolean {
  try {
    if (ctx.sidebarRight.mounted.getSnapshot() !== sessionId) return false
    const workspaces: WorkspaceList | undefined = ctx.get('workspaces')
    const workspace = workspaces?.list.getSnapshot().items.find(row => row.workspaceId === workspaceId)
    if (!workspace?.sessionIds.some(id => id === sessionId) || !workspace.path) return false
    const parts = source.split('/')
    if (!workspacePath(source) || !/[.](md|ya?ml|json)$/u.test(source)) return false
    const root = workspace.path.replaceAll('\\', '/').replace(/\/+$/, '')
    const encode = (segment: string) => encodeURIComponent(segment).replace(/%3A/gi, ':')
    const path = [...root.split('/'), ...parts].map(encode).join('/')
    ctx.sidebarRight.openResource(`dsh-resource://file/session/${encode(sessionId)}/${path}`, { destination: 'sidebar' })
    return true
  } catch { return false }
}

export function DeliveryPath({ item, open, t }: { item: ReferenceSource; open: OpenSource | undefined; t: DecisionText }) {
  const { source } = item
  const checkout = checkoutLabel(item, t)
  const [failed, setFailed] = useState(false)
  if (!open || item.checkout?.read === 'git') return h('code', { style: meta }, source + checkout)
  return h('span', null, h('button', { type: 'button', 'data-wf-path': '',
    title: t('在右侧栏打开文档', 'Open document in the right sidebar'), onClick: () => setFailed(!open(source)),
  }, h('code', null, source)), checkout,
  failed ? h('span', { role: 'status' }, t('无法打开文档，请检查当前会话和工作区。', 'Cannot open document. Check the session and workspace.')) : null)
}

function NodeCard({ row, t }: { row: NodeRow; t: DecisionText }): ReactElement {
  const state = isDeliveryFilter(row.status) ? deliveryStatus(row.status, t)
    : { label: row.status === 'idle' ? t('未开始', 'Not started') : t('状态未知', 'Status unknown'), color: muted }
  const blocked = row.status === 'blocked'
  return h('article', { style: card },
    h('div', { style: { ...wrap, justifyContent: 'space-between' } },
      h('h5', { style: { ...wrap, margin: 0, fontWeight: 650, fontSize: '14px', lineHeight: 1.5 } },
        h('span', { style: row.title ? labelStyle : undefined }, row.batch + '/' + row.node), row.title),
      h('span', { style: { ...labelStyle, color: state.color } }, state.label)),
    h('div', { style: { ...wrap, ...meta, marginTop: 3 } },
      row.owner ? h('span', null, t('负责人 ', 'Owner ') + row.owner) : null,
      h('span', null, t('阶段 ', 'Stage '), h('code', { style: { fontSize: 'inherit' } }, row.stage))),
    row.reason || blocked ? h('p', { style: { margin: '7px 0 0', fontSize: '13px', lineHeight: 1.6 } },
      h('strong', { style: { color: blocked ? warning : muted, marginInlineEnd: 8 } }, blocked ? t('阻塞原因', 'Blocker') : t('说明', 'Note')),
      h('span', null, row.reason || t('文档未注明', 'Not recorded in the document'))) : null,
    h('details', { style: { marginTop: 5 } }, h('summary', { style: summary }, t('任务标识', 'Task identifiers')),
      h('div', { style: { ...wrap, ...meta } }, h('code', null, row.workflowId + ' · ' + row.localTicketId))))
}

function sourceIssue(source: DeliveryMapView['sources'][number], t: DecisionText) {
  if (source.status === 'current' || !('issue' in source) || typeof source.issue !== 'string' || !source.issue) return null
  return h('span', { key: source.batch, style: { display: 'block', color: warning } },
    source.batch + t(' · 诊断：', ' · Diagnostic: '), source.issue)
}

function deliveryNodes(map: DeliveryMapView, t: DecisionText, filter: DeliveryFilter | 'all', openSource?: OpenSource) {
  const observed = hasUnknownNodes(map)
  return map.sources.map(source => {
    const rows = map.rows.filter(row => row.batch === source.batch && (filter === 'all' || row.status === filter))
    if (filter !== 'all' && (observed || filter !== 'inProgress') && !rows.length && source.status === 'current') return null
    return h('section', { key: source.batch, style: grid },
      h('div', { style: wrap },
        h('h4', { style: { margin: 0, fontWeight: 650, fontSize: '14px' } }, source.batch),
        source.revision !== null ? h('span', { style: meta }, (observed ? t('观察修订 ', 'Observed revision ') : t('修订 ', 'Rev. ')) + source.revision) : null,
        h('details', { style: { minWidth: 0 } }, h('summary', { style: summary }, t('文档来源', 'Document source')),
          h(DeliveryPath, { key: source.source, item: source, open: source.status === 'current' ? openSource : undefined, t }),
          source.readAt !== null ? h('div', { style: meta }, h('time', { dateTime: new Date(source.readAt).toISOString() },
            t('读取于 ', 'Read at ') + new Date(source.readAt).toLocaleString())) : null)),
      source.status !== 'current' ? h('p', { role: 'status' }, source.status === 'stale'
        ? t('版本过期或任务清单变化，进度未知。请核对文档和绑定。', 'Stale revision or a changed task list. Progress unknown; check the binding.')
        : t('未能读取有效记录，进度未知。请检查路径、格式与权限。', 'Progress unknown. Check the file, format and permissions.'), sourceIssue(source, t))
        : rows.length === 0 ? h('p', { style: meta }, filter === 'inProgress'
          ? t('当前没有进行中任务。', 'No tasks in progress.') : t('这一版没有任务。', 'No tasks in this revision.'))
        : rows.map(row => h(NodeCard, { key: row.node, row, t })))
  })
}

function heading(title: string, hint: string, color: string) {
  return h('header', { style: { borderInlineStart: '3px solid ' + color, paddingInlineStart: 10 } },
    h('h3', { style: { margin: 0, fontSize: '16px', fontWeight: 650, lineHeight: 1.45 } }, title),
    h('p', { style: { ...meta, margin: '3px 0 0' } }, hint))
}

/** All seats read the same authorized revision. Status views never substitute host counts. */
interface DeliveryProps {
  readonly openSource?: OpenSource | undefined
  readonly map: DeliveryMapView; readonly t: DecisionText; readonly filter: DeliveryFilter | 'all'
}
type ReferenceSource = NonNullable<InputProgress['deliveryMap']>['sources'][number]
export function referenceStatus(source: ReferenceSource, t: DecisionText) {
  if (source.status === 'stale') return t('版本过期，请核对原件。', 'Stale revision. Check the source.')
  if (source.status !== 'current') return t('无法读取，请核对路径、格式和权限。', 'Unavailable. Check the path, format and permissions.')
  return t('可读取', 'Current')
}
export function referenceTime(source: ReferenceSource, t: DecisionText) {
  if (source.readAt == null) return null
  const date = new Date(source.readAt)
  return h('time', { dateTime: date.toISOString(), style: meta }, t('读取于 ', 'Read at ') + date.toLocaleString())
}
function ReferenceCard({ row, t }: { row: NodeRow; t: DecisionText }) {
  const stage = row.stage === 'claimed' ? t('已认领', 'Claimed') : row.stage === 'dispatched' ? t('已派发', 'Dispatched')
    : row.stage === 'received' ? t('已实收', 'Received') : null
  return h('article', { style: card },
    h('strong', null, row.batch + '/' + row.node, row.title && ' · ' + row.title),
    stage ? h('div', null, t('最近调度：', 'Last dispatch event: ') + stage)
      : row.stage !== 'hold' && h('div', null, t('记录活动：', 'Recorded activity: ') + row.stage),
    row.reason && h('div', { style: { color: warning } }, t('暂停：', 'On hold: ') + row.reason))
}
function DispatchReference({ map, t, openSource }: DeliveryProps) {
  const source = map.sources[0]!
  return h('section', { style: grid },
    heading(mappedLabel(map, t), mappedDescription(map, t), deliveryBlue),
    h('div', { style: wrap }, h('strong', null, source.batch),
      h(DeliveryPath, { item: source, open: source.status === 'current' ? openSource : undefined, t }),
      h('span', { role: 'status' }, referenceStatus(source, t)), referenceTime(source, t)),
    source.status !== 'current' ? sourceIssue(source, t) : map.rows.length === 0
      ? h('p', { style: meta }, t('本次未读到调度记录。', 'No dispatch events in this reading.'))
      : map.rows.map(row => h(ReferenceCard, { key: row.node, row, t })))
}

export function DeliveryRows({ map, t, filter, openSource }: DeliveryProps): ReactElement {
  if (map.mode === 'control') return h(DispatchReference, { map, t, filter, openSource })
  if (map.partial && filter !== 'all') return h('div', { style: grid },
    h('p', { style: meta }, mappedDescription(map, t)),
    map.partial[filter] ? deliveryNodes(map, t, filter, openSource)
      : h('p', { role: 'status' }, t('未观察到此状态的节点。', 'No nodes observed in this state.')))
  if (filter === 'all' && hasUnknownNodes(map)) return h('section', { style: grid },
    heading(t('节点状态', 'Node status'), mappedDescription(map, t), deliveryBlue),
    deliveryNodes(map, t, filter, openSource))
  const rate = map.progress && map.used !== null ? rateSuffix(map.progress.completed, map.rows.length, t) : ''
  if (filter === 'blocked' || filter === 'completed') {
    const { hint, title } = deliveryStatus(filter, t)
    const count = map.progress?.[filter]
    return h('div', { style: grid }, h('p', { style: { ...meta, margin: 0 } }, hint + rate),
      count === undefined ? h('p', { role: 'status' }, t('进度未知，请核对交付文档及绑定。', 'Progress unknown. Check the document and binding.'),
        map.sources.map(source => sourceIssue(source, t)))
        : count === 0 ? h('p', { role: 'status' }, t(`当前没有${title}。`, 'No matching tasks in the current revision.'))
        : deliveryNodes(map, t, filter, openSource))
  }
  const active = filter === 'inProgress'
  return h(active ? 'div' : 'section', { 'aria-label': active ? undefined : t('映射的任务引用', 'Mapped references'), style: grid },
    heading(active ? deliveryStatus(filter, t).title + (map.used === null ? '' : ' · ' + map.used)
      : t('文档任务引用', 'Document references') + (map.used === null ? t(' · 覆盖未知', ' · coverage unknown')
        : t(' · 全部 ' + map.rows.length + ' 个任务', ' · all ' + map.rows.length + ' tasks')),
      active ? mappedDescription(map, t) : t('只读快照 · 可能滞后；以最新交付文档为准。', 'Read-only snapshot · may lag. Check the current delivery document.') + rate, deliveryBlue),
    h('strong', { style: { color: deliveryBlue } }, mappedLabel(map, t)),
    deliveryNodes(map, t, filter, openSource))
}
