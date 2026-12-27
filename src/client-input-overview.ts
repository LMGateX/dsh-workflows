import { createElement as h, type ReactElement, type ReactNode } from 'react'
import type { DecisionText } from './client-recommendation-policy.js'
import type { DeliveryMapView } from './controls/delivery-map.js'
import type { InputProgress } from './controls/remote-contract.js'
import type { WindowUsageProjection } from './controls/windows.js'
import { deliveryStatus, mappedLabel, type DeliveryFilter } from './client-delivery-map.js'

type MapSummary = NonNullable<InputProgress['deliveryMap']> | DeliveryMapView
const secondary = 'var(--dsw-alias-label-secondary, inherit)'
const warning = 'var(--dsw-alias-state-warn-label, inherit)'

interface ProgressControls {
  readonly t: DecisionText
  readonly regionId: string
  readonly selected?: DeliveryFilter | null
  readonly onStatus: (status: DeliveryFilter, focused: boolean) => void
}

// Keep the composition identical when a disclosure switches the dock to its full read.
export function InputOverview({ map, fallback, children, ...controls }: ProgressControls & {
  map: MapSummary | undefined; fallback: ReactNode; children?: ReactNode
}): ReactElement {
  return h('div', { 'aria-label': '常驻协作提醒', 'data-wf-mapped': map ? '' : undefined,
    style: { flexShrink: 0, width: '100%', minWidth: 0 } },
    map ? h(DocumentProgress, { map, ...controls }) : fallback,
    h('div', { 'data-wf-controls': '' }, children))
}

function DocumentProgress({ map, t, regionId, selected, onStatus }: ProgressControls & { map: MapSummary }): ReactElement {
  const total = 'total' in map ? map.total : map.used === null ? null : map.rows.length
  const counts = map.progress
  const parts: DeliveryFilter[] = ['completed', 'inProgress', 'blocked']
  const first = map.sources[0]!
  const source = map.sources.length === 1 ? first.batch + ' / delivery.md'
    : t(`${map.sources.length} 份交付文档`, `${map.sources.length} delivery files`)
  const idle = counts && total !== null ? total - counts.completed - counts.inProgress - counts.blocked : null
  return h('div', { 'data-wf-document': '' },
    h('details', null,
      h('summary', { title: map.sources.map(item => item.source).join('\n') },
        h('span', { 'data-wf-source': '' },
          h('svg', { viewBox: '0 0 16 16', width: 15, height: 15, fill: 'none', stroke: 'currentColor', strokeWidth: 1.3, strokeLinejoin: 'round', 'aria-hidden': true },
            h('path', { d: 'M3 2.5Q3 1.5 4 1.5H9.5L13 5V13.5Q13 14.5 12 14.5H4Q3 14.5 3 13.5Z M9 1.5V5.5H13 M5.5 8.5H10.5 M5.5 11H9' })),
          h('span', null, source), h('span', { 'aria-hidden': true, 'data-wf-chevron': '' }))),
      h('div', { 'data-wf-sources': '' }, map.sources.map(item => h('div', { key: item.batch },
        h('strong', null, item.batch), ' · ', h('code', null, item.source))),
        idle ? h('div', null, t(`未开始 ${idle}`, `Not started ${idle}`)) : null)),
    h('div', { 'data-wf-counts': '' },
      counts && total !== null ? parts.map(key => {
        const value = counts[key]
        if (!value) return null
        const { color, label } = deliveryStatus(key, t)
        return h('button', { key, type: 'button', 'data-input-entrance': key, 'data-node-status': key, style: { color },
          'aria-expanded': selected === key, 'aria-controls': regionId,
          onClick: (event: React.MouseEvent<HTMLButtonElement>) => onStatus(key, event.currentTarget.ownerDocument.activeElement === event.currentTarget),
        }, label + ' ' + value)
      }) : null,
      total === null ? h('span', { role: 'status', style: { color: warning } }, t('进度未知', 'Progress unknown'))
        : h('span', null, t(`共 ${total} 个节点`, `${total} nodes`))))
}

/** Independent records never contribute to a mapped document's progress. */
export function recordCounts(t: DecisionText, references: string | number, tasks: string | number, assignment: boolean): string {
  const counts = [String(references) !== '0' && t('任务引用 ', 'References ') + references,
    String(tasks) !== '0' && t('独立记录 ', 'Separate records ') + tasks].filter(Boolean)
  if (counts.length) counts.push(assignment ? t('当前分配范围统计', 'Assignment scope') : t('当前实例统计', 'Instance scope'))
  return counts.join(' · ')
}

export function inputWindow(kind: 'T' | 'S', windows: WindowUsageProjection | null, map: MapSummary | undefined,
  t: DecisionText, button: (kind: 'T' | 'S', text: string) => ReactElement, known: boolean): ReactElement {
  if (kind === 'T' && map) return button(kind, mappedLabel(map, t))
  const usage = windows?.[kind]
  const unknown = t('未知', 'Unknown')
  const depth = kind === 'S' ? windows?.S.depth : null
  const breakdown = depth ? [depth.direct !== 0 && t('直接 ', 'Direct ') + depth.direct,
    depth.deeper !== 0 && t('更深 ', 'Deeper ') + depth.deeper,
    depth.unknown !== 0 && t('深度未知 ', 'Unknown depth ') + depth.unknown].filter(Boolean) : []
  return h('span', { 'data-wf-window': kind },
    button(kind, kind + ' ' + (usage ? usage.used + '/' + (usage.capacity ?? t('未配置', 'Not set')) : unknown)),
    kind === 'S' && !known ? h('span', null, t('下界；总数未知', 'Lower bound; total unknown')) : null,
    breakdown.length ? h('span', null, breakdown.join(' · ')) : null,
    usage && usage.overage !== 0 ? h('span', { style: { color: warning } }, t('超出 ', 'Over by ') + (usage.overage ?? unknown)) : null,
    usage && usage.gap !== 0 ? h('span', { style: { color: 'inherit', fontWeight: 'normal' } }, t('差额 ', 'Gap ') + (usage.gap ?? unknown)) : null)
}

export const overviewStyle = `
[data-workflows-input-summary] {
  container-type: inline-size; box-sizing: border-box; font-variant-numeric: tabular-nums;
  /* Mix in the host foreground for small text, especially green on a light surface. */
  --wf-active: color-mix(in srgb, var(--dsw-alias-state-business-primary) 88%, var(--dsw-alias-label-primary));
  --wf-blocked: color-mix(in srgb, var(--dsw-alias-state-warn-label) 70%, var(--dsw-alias-label-primary));
  --wf-completed: color-mix(in srgb, var(--dsw-alias-state-success-primary) 64%, var(--dsw-alias-label-primary));
}
[data-workflows-input-summary]:has(> button[aria-expanded=true]) {
  margin-block-end: 6px; box-shadow: inset 0 0 0 1px var(--dsw-alias-border-l2); border-radius: 14px;
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 3%, transparent);
}
[data-workflows-input-toggle]:hover { background: color-mix(in srgb, currentColor 7%, transparent) !important; }
[data-wf-mapped] { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 4px 16px; }
[data-wf-document] { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 12px; text-align: start; min-width: 0; max-width: 100%; }
[data-wf-document] details { min-width: 0; max-width: 100%; }
[data-wf-document]:has(details[open]), [data-wf-document] details[open] { flex-basis: 100%; }
[data-wf-document] summary { display: flex; align-items: center; width: fit-content; max-width: 100%; cursor: pointer; list-style: none; min-height: 28px; }
[data-wf-document] summary::-webkit-details-marker { display: none; }
[data-wf-source], [data-wf-counts], [data-wf-window], [data-wf-controls] { display: flex; flex-wrap: wrap; align-items: center; min-width: 0; }
[data-wf-source] { gap: 6px; flex-wrap: nowrap; max-width: 100%; font-weight: 600; }
[data-wf-source] span:first-of-type { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
[data-wf-source] svg, [data-wf-chevron] { flex: none; color: ${secondary}; }
[data-wf-chevron] { width: 5px; height: 5px; border-inline-end: 1.5px solid; border-block-end: 1.5px solid; transform: translateY(-1px) rotate(45deg); margin-inline: 2px; }
[data-wf-document] details[open] [data-wf-chevron] { transform: translateY(1px) rotate(225deg); }
:is([data-wf-controls], [data-wf-counts]) button { display: inline-flex; justify-content: center; align-items: center; min-height: 28px; padding: 3px 10px; border: 0; border-radius: 8px; font: inherit; font-weight: 600; cursor: pointer; }
[data-wf-document] summary:hover [data-wf-source] { color: var(--dsw-alias-state-business-primary); }
[data-wf-counts] { gap: 4px 8px; font-size: 13px; color: ${secondary}; }
[data-wf-counts] > span { white-space: nowrap; }
[data-wf-counts] button { background: none; padding-inline: 4px; white-space: nowrap; text-underline-offset: 3px; text-decoration: underline; text-decoration-color: color-mix(in srgb, currentColor 45%, transparent); }
[data-wf-counts] button:is(:hover,:focus-visible,[aria-expanded=true]) { text-decoration-color: currentColor; background: color-mix(in srgb, currentColor 9%, transparent); }
[data-wf-sources] { padding-block: 6px; color: ${secondary}; overflow-wrap: anywhere; font-size: 12px; }
[data-wf-controls] { gap: 6px 10px; font-size: 13px; }
[data-wf-controls] button { background: color-mix(in srgb, currentColor 9%, transparent); }
[data-wf-controls] button:is(:hover,[aria-expanded=true]) { background: color-mix(in srgb, currentColor 16%, transparent); }
[data-wf-controls] button[aria-expanded=true] { box-shadow: inset 0 0 0 1px currentColor; }
:is([data-wf-controls], [data-wf-counts]) button:focus-visible, [data-wf-document] summary:focus-visible, [data-workflows-input-toggle]:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: 1px; }
[data-wf-window] { gap: 4px 8px; }
[data-wf-window] > span { color: ${secondary}; }
[data-wf-panel] { min-width: 0; border-block-start: 1px solid var(--dsw-alias-border-l2); color: var(--dsw-alias-label-primary); padding: 0 5px 6px; line-height: 1.6; }
[data-wf-panel] h3 { margin: 0; font-size: 16px; font-weight: 650; line-height: 1.45; padding-inline-start: 10px; }
[data-wf-panel] > h3 { border-inline-start: 3px solid var(--dsw-alias-state-business-primary); margin-block: 6px 10px; }
[data-wf-toolbar], [data-wf-toolbar] nav { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
[data-wf-toolbar] { padding-block: 6px; position: sticky; top: 0; z-index: 1; background: var(--dsw-alias-bg-base); margin-bottom: 4px; }
[data-wf-toolbar] nav { padding: 2px; border-radius: 10px; background: color-mix(in srgb, var(--dsw-alias-label-primary) 5%, transparent); }
[data-wf-toolbar] button { border: 0; border-radius: 8px; min-width: 30px; min-height: 28px; padding-inline: 9px; font: inherit; cursor: pointer; background: none; color: inherit; }
[data-wf-toolbar] button:hover, [data-wf-toolbar] button[aria-pressed=true] { background: color-mix(in srgb, currentColor 10%, transparent); }
[data-wf-toolbar] button[aria-pressed=true] { font-weight: 650; }
[data-wf-panel] [role=status] { margin-block: 5px; }
[data-wf-panel] [data-decision-item] > summary { font-size: 14px; }
[data-wf-panel] [data-decision-item][open] { padding-inline: 10px; background: var(--dsw-alias-bg-base); border-radius: 10px; }
[data-wf-receipts] { margin-block-start: 10px; padding: 8px 0; border-top: 1px solid var(--dsw-alias-border-l2); }
[data-wf-panel] :is(button,summary):focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: 1px; }
@container (max-width: 520px) { [data-wf-counts], [data-wf-controls] { gap: 4px 8px; } [data-wf-controls] button { padding-inline: 7px; } }
@media (pointer: coarse) { :is([data-wf-toolbar], [data-wf-controls], [data-wf-counts]) button, [data-wf-document] summary { min-height: 44px; } }
`
