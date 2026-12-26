import { createElement as h, type ReactElement } from 'react'
import type { DeliveryMapView } from './controls/delivery-map.js'
import type { TicketLease } from './controls/windows.js'
import type { DecisionText } from './client-recommendation-policy.js'

export function mappedCounts(total: number | null, other: string | number, legacy: string | number, t: DecisionText): string {
  return t('文档节点 ', 'Mapped tasks ') + (total ?? t('未知', 'unknown')) + t(' · 其他引用 ', ' · Other references ') + other
    + t(' · 旧票 ', ' · Legacy tickets ') + legacy + t('（业务报告）', ' (reported)')
}

export function mappedLabel(map: Pick<DeliveryMapView, 'used' | 'capacity'>, t: DecisionText): string {
  return 'T ' + (map.used === null ? t('未知', 'unknown') : map.used + (map.capacity === null ? '' : '/' + map.capacity)) + t(' · 文档', ' · document')
}

/** The two seats only differ by their filter. No separate UI state or writable markers. */
export function DeliveryRows({ map, t, heldOnly, leases }: { leases: readonly TicketLease[] | undefined; map: DeliveryMapView; t: DecisionText; heldOnly: boolean }): ReactElement {
  const key = (row: { workflowId: string; localTicketId: string }) => JSON.stringify([row.workflowId, row.localTicketId])
  const byHandle = leases && new Map(leases.map(row => [key(row), row]))
  const missing = byHandle ? map.rows.filter(row => row.held && !byHandle.get(key(row))?.held).length : 0
  const host = (row: DeliveryMapView['rows'][number]) => {
    if (!byHandle) return h('span', null, t('宿主回执未知', 'Host receipt unknown'))
    const match = byHandle.get(key(row))
    if (row.held && !match?.held) return h('span', { 'data-host-match': 'missing' }, t('未见宿主占位', 'No matching host lease'))
    if (!match?.held) return null
    return h('span', null, (row.held ? t('宿主第 ', 'Host generation ') : t('待核放位 · 宿主第 ', 'Check release · host generation '))
      + match.generation + t(' 代', ''))
  }
  const muted = { color: 'var(--dsw-alias-label-secondary, inherit)', fontSize: '0.92em' }
  const wrap = { display: 'flex', flexWrap: 'wrap' as const, gap: '4px 12px', alignItems: 'baseline' }
  return h('section', { 'aria-label': heldOnly ? t('文档占位', 'Document occupancy') : t('映射的任务引用', 'Mapped references'),
    style: { display: 'grid', gap: 8, minWidth: 0, overflowWrap: 'anywhere' } },
    h('h4', { style: { margin: 0, fontSize: '1em' } }, heldOnly ? t('文档占位 · 仅在办', 'Document occupancy · held only')
      : t('文档任务引用', 'Document references') + (map.used === null ? t(' · 覆盖未知', ' · coverage unknown')
        : t(' · 全部 ' + map.rows.length + ' 个节点', ' · all ' + map.rows.length + ' nodes'))),
    h('div', { style: wrap }, h('strong', null, mappedLabel(map, t)),
      h('span', { style: muted }, t('只读快照 · 可能滞后；以最新交付文档为准。', 'Read-only snapshot · may lag. Check the current delivery document.'))),
    missing ? h('div', { role: 'status' }, missing + t(' 项未对上宿主占位。两边不相加，不能据此补派。', ' without matching host leases. Do not add these counts or infer capacity.')) : null,
    map.sources.map(source => {
      const rows = map.rows.filter(row => row.batch === source.batch && (!heldOnly || row.held))
      return h('section', { key: source.batch, style: { minWidth: 0 } },
        h('div', { style: wrap }, h('strong', null, source.batch), h('code', { style: { fontSize: 'inherit' } }, source.source),
          source.revision !== null ? h('span', { style: muted }, t('修订 ', 'Rev. ') + source.revision) : null,
          source.readAt !== null ? h('time', { style: muted, dateTime: new Date(source.readAt).toISOString() },
            t('读取于 ', 'Read at ') + new Date(source.readAt).toLocaleString()) : null),
        source.status !== 'current' ? h('p', { role: 'status' }, source.status === 'stale'
          ? t('版本过期或节点清单变化，占位未知。请核对文档和绑定。', 'Stale revision or a changed roster. Occupancy unknown; check the binding.')
          : t('未能读取有效记录，占位未知。请检查路径、格式与权限。', 'Occupancy unknown. Check the file, format and permissions.'))
          : rows.length === 0 ? h('p', { style: muted }, t('这一版没有在办节点。', 'No held nodes in this revision.'))
          : h('div', null,
            rows.map(row => h('article', { key: row.node, style: { padding: '8px 0', borderBlockStart: '1px solid var(--dsw-alias-border-l2)' } },
              h('div', { style: wrap }, h('strong', null, row.batch + '/' + row.node),
                h('span', { style: muted }, row.workflowId + ' · ' + row.localTicketId), row.title ? h('span', null, row.title) : null),
              h('div', { style: wrap }, h('b', null, row.stage), h('span', null, row.held ? t('占用 T', 'Holds T') : t('未占用', 'Not held')),
                row.owner ? h('span', null, t('负责人 ', 'Owner ') + row.owner) : null, host(row)),
              row.reason ? h('div', { style: muted }, row.reason) : null))))
    }))
}
