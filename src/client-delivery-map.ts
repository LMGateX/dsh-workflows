import { createElement as h, useState, type ReactElement } from 'react'
import type { Context } from '@deepseek-ai/cordis'
import type { DeliveryMapView } from './controls/delivery-map.js'
import type { TicketLease } from './controls/windows.js'
import type { DecisionText } from './client-recommendation-policy.js'

export function mappedCounts(map: DeliveryMapView, t: DecisionText): string {
  const batch = map.sources.map(item => item.batch).join(' / ')
  return batch + ' · ' + (map.used === null ? t('进度未知', 'Progress unknown') : t(`共 ${map.rows.length} 个节点`, `${map.rows.length} nodes`))
}

export function mappedLabel(map: Pick<DeliveryMapView, 'used' | 'capacity'>, t: DecisionText): string {
  return 'T ' + (map.used === null ? t('未知', 'unknown') : map.used + (map.capacity === null ? '' : '/' + map.capacity))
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
    case 'blocked': return { label: t('阻塞', 'Blocked'), title: t('阻塞节点', 'Blocked nodes'), color: warning,
      hint: t('暂停或遇到阻碍的节点。暂停不自动释放 T。', 'Paused or blocked work. A pause does not release T.') }
    case 'inProgress': return { label: t('进行中', 'In progress'), title: t('进行中节点', 'Nodes in progress'), color: deliveryBlue,
      hint: t('正在办理或已签收待归还的节点，不含阻塞项。', 'Active work, including accepted nodes awaiting return. Blocked nodes are separate.') }
    case 'completed': return { label: t('完成', 'Done'), title: t('已完成节点', 'Completed nodes'), color: 'var(--wf-completed, var(--dsw-alias-state-success-primary, inherit))',
      hint: t('交付文档已记录归还，这些节点不再占用文档 T。', 'The document records these nodes as returned. They no longer occupy document T.') }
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
    const workspaces: WorkspaceList | undefined = ctx.get('workspaces', false)
    const workspace = workspaces?.list.getSnapshot().items.find(row => row.workspaceId === workspaceId)
    if (!workspace?.sessionIds.some(id => id === sessionId) || !workspace.path) return false
    const parts = source.split('/')
    if (parts.at(-1) !== 'delivery.md' || parts.some(part => !part || part === '.' || part === '..' || part.includes('\\'))) return false
    const root = workspace.path.replaceAll('\\', '/').replace(/\/+$/, '')
    const encode = (segment: string) => encodeURIComponent(segment).replace(/%3A/gi, ':')
    const path = [...root.split('/'), ...parts].map(encode).join('/')
    ctx.sidebarRight.openResource(`dsh-resource://file/session/${encode(sessionId)}/${path}`, { destination: 'sidebar' })
    return true
  } catch { return false }
}

export function DeliveryPath({ source, open, t }: { source: string; open: OpenSource | undefined; t: DecisionText }) {
  const [failed, setFailed] = useState(false)
  if (!open) return h('code', { style: meta }, source)
  return h('span', null, h('button', { type: 'button', 'data-wf-path': '',
    title: t('在右侧栏打开文档', 'Open document in the right sidebar'), onClick: () => setFailed(!open(source)),
  }, h('code', null, source)),
  failed ? h('span', { role: 'status' }, t('无法打开文档，请检查当前会话和工作区。', 'Cannot open document. Check the session and workspace.')) : null)
}

function NodeCard({ row, t, receipt }: { row: NodeRow; t: DecisionText; receipt: ReactElement | null }): ReactElement {
  const state = isDeliveryFilter(row.status) ? deliveryStatus(row.status, t) : { label: t('未开始', 'Not started'), color: muted }
  const blocked = row.status === 'blocked'
  return h('article', { style: card },
    h('div', { style: { ...wrap, justifyContent: 'space-between' } },
      h('h5', { style: { ...wrap, margin: 0, fontWeight: 650, fontSize: '14px', lineHeight: 1.5 } },
        h('span', { style: row.title ? labelStyle : undefined }, row.batch + '/' + row.node), row.title),
      h('span', { style: { ...labelStyle, color: state.color } }, state.label)),
    h('div', { style: { ...wrap, ...meta, marginTop: 3 } },
      row.owner ? h('span', null, t('负责人 ', 'Owner ') + row.owner) : null,
      h('span', null, row.held ? t('占用 T', 'Holds T') : t('未占用', 'Not held')),
      h('span', null, t('阶段 ', 'Stage '), h('code', { style: { fontSize: 'inherit' } }, row.stage))),
    row.reason || blocked ? h('p', { style: { margin: '7px 0 0', fontSize: '13px', lineHeight: 1.6 } },
      h('strong', { style: { color: blocked ? warning : muted, marginInlineEnd: 8 } }, blocked ? t('阻塞原因', 'Blocker') : t('说明', 'Note')),
      h('span', null, row.reason || t('文档未注明', 'Not recorded in the document'))) : null,
    h('details', { style: { marginTop: 5 } }, h('summary', { style: summary }, t('标识与回执', 'Identifiers and receipt')),
      h('div', { style: { ...wrap, ...meta } }, h('code', null, row.workflowId + ' · ' + row.localTicketId), receipt)))
}

function deliveryNodes(map: DeliveryMapView, t: DecisionText, filter: DeliveryFilter | 'T' | 'all', host: (row: NodeRow) => ReactElement | null, openSource?: OpenSource) {
  return map.sources.map(source => {
    const rows = map.rows.filter(row => row.batch === source.batch && (filter === 'all' || (filter === 'T' ? row.held : row.status === filter)))
    if (isDeliveryFilter(filter) && !rows.length && source.status === 'current') return null
    return h('section', { key: source.batch, style: grid },
      h('div', { style: wrap },
        h('h4', { style: { margin: 0, fontWeight: 650, fontSize: '14px' } }, source.batch),
        source.revision !== null ? h('span', { style: meta }, t('修订 ', 'Rev. ') + source.revision) : null,
        h('details', { style: { minWidth: 0 } }, h('summary', { style: summary }, t('文档来源', 'Document source')),
          h(DeliveryPath, { key: source.source, source: source.source, open: source.status === 'current' ? openSource : undefined, t }),
          source.readAt !== null ? h('div', { style: meta }, h('time', { dateTime: new Date(source.readAt).toISOString() },
            t('读取于 ', 'Read at ') + new Date(source.readAt).toLocaleString())) : null)),
      source.status !== 'current' ? h('p', { role: 'status' }, source.status === 'stale'
        ? t('版本过期或节点清单变化，占位未知。请核对文档和绑定。', 'Stale revision or a changed roster. Occupancy unknown; check the binding.')
        : t('未能读取有效记录，占位未知。请检查路径、格式与权限。', 'Occupancy unknown. Check the file, format and permissions.'))
        : rows.length === 0 ? h('p', { style: meta }, t('这一版没有在办节点。', 'No held nodes in this revision.'))
        : rows.map(row => h(NodeCard, { key: row.node, row, t, receipt: host(row) })))
  })
}

function heading(title: string, hint: string, color: string) {
  return h('header', { style: { borderInlineStart: '3px solid ' + color, paddingInlineStart: 10 } },
    h('h3', { style: { margin: 0, fontSize: '16px', fontWeight: 650, lineHeight: 1.45 } }, title),
    h('p', { style: { ...meta, margin: '3px 0 0' } }, hint))
}

/** All seats read the same authorized revision. Status views never substitute host counts. */
type OtherReferences = NonNullable<import('./controls/remote-contract.js').RuntimeSnapshot['records']>['taskReferences']
interface DeliveryProps {
  readonly openSource?: OpenSource | undefined
  readonly leases: readonly TicketLease[] | undefined; readonly windowReadAt: number | undefined
  readonly other: OtherReferences | null; readonly map: DeliveryMapView; readonly t: DecisionText; readonly filter: DeliveryFilter | 'T' | 'all'
}
export function DeliveryRows({ map, t, filter, openSource, leases, windowReadAt, other }: DeliveryProps): ReactElement {
  const key = (row: { workflowId: string; localTicketId: string }) => JSON.stringify([row.workflowId, row.localTicketId])
  const byHandle = leases && new Map(leases.map(row => [key(row), row]))
  const missing = byHandle ? map.rows.filter(row => row.held && !byHandle.get(key(row))?.held).length : 0
  const unmapped = other?.filter(row => row.value.progress?.status === 'in-progress' || row.value.progress?.status === 'blocked') ?? []
  const pending = map.rows.filter(row => !row.held && byHandle?.get(key(row))?.held)
  const host = (row: DeliveryMapView['rows'][number]) => {
    if (!byHandle) return h('span', null, t('宿主回执未知', 'Host receipt unknown'))
    const match = byHandle.get(key(row))
    if (row.held && !match?.held) return h('span', { 'data-host-match': 'missing' }, t('未见宿主占位', 'No matching host lease'))
    if (!match?.held) return null
    return h('span', null, (row.held ? t('宿主第 ', 'Host generation ') : t('待放位 · 宿主第 ', 'Check release · host generation '))
      + match.generation + t(' 代', ''))
  }
  if (isDeliveryFilter(filter)) {
    const { hint, title } = deliveryStatus(filter, t)
    const count = map.progress?.[filter]
    return h('div', { style: grid }, h('p', { style: { ...meta, margin: 0 } }, hint),
      count === undefined ? h('p', { role: 'status' }, t('进度未知，请核对交付文档及绑定。', 'Progress unknown. Check the document and binding.'))
        : count === 0 ? h('p', { role: 'status' }, t(`当前没有${title}。`, 'No matching nodes in the current revision.'))
        : deliveryNodes(map, t, filter, host, openSource))
  }
  const heldOnly = filter === 'T'
  return h('section', { 'aria-label': heldOnly ? t('文档占位', 'Document occupancy') : t('映射的任务引用', 'Mapped references'), style: grid },
    heading(heldOnly ? t('文档占位 · 仅在办', 'Document occupancy · held only')
      : t('文档任务引用', 'Document references') + (map.used === null ? t(' · 覆盖未知', ' · coverage unknown')
        : t(' · 全部 ' + map.rows.length + ' 个节点', ' · all ' + map.rows.length + ' nodes')),
      t('只读快照 · 可能滞后；以最新交付文档为准。', 'Read-only snapshot · may lag. Check the current delivery document.'), deliveryBlue),
    h('div', { style: wrap }, h('strong', { style: { color: deliveryBlue } }, mappedLabel(map, t)),
      byHandle ? h('span', { style: meta }, t('宿主回执 · ', 'Host leases · '),
        windowReadAt === undefined ? t('读取时间未知', 'read time unknown') : h('time', { 'data-host-read-at': '', dateTime: new Date(windowReadAt).toISOString() },
          t('读取于 ', 'read at ') + new Date(windowReadAt).toLocaleString())) : null),
    missing ? h('div', { role: 'status', style: { fontSize: '12px', color: warning } }, missing + t(' 项未对上宿主占位。两边不相加，不能据此补派。', ' without matching host leases. Do not add these counts or infer capacity.')) : null,
    unmapped.length ? h('div', { 'data-unmapped': '' },
      h('strong', null, t('未映射的在办报告 · 待核，不计入文档 T', 'Unmapped active reports · check separately, excluded from document T')),
      unmapped.map(row => h('div', { key: key(row) }, row.workflowId + ' · ' + row.localTicketId,
        byHandle?.get(key(row))?.held ? t(' · 宿主持有', ' · host lease held') : byHandle ? t(' · 未见宿主占位', ' · no matching lease') : t(' · 宿主未知', ' · host unknown')))) : null,
    heldOnly && pending.length ? h('div', { 'data-pending-release': '' },
      h('strong', null, t('文档未占用 · 宿主仍持有', 'Not held in document · still held on host')),
      pending.map(row => h('div', { key: key(row) }, row.batch + '/' + row.node + ' · ' + row.workflowId + ' · ' + row.localTicketId + ' · ', host(row)))) : null,
    deliveryNodes(map, t, filter, host, openSource))
}
