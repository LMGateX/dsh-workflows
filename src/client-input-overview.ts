import { createElement as h, useRef, useState, type ReactElement, type ReactNode } from 'react'
import type { DecisionText } from './client-recommendation-policy.js'
import type { DeliveryMapView } from './controls/delivery-map.js'
import type { InputProgress } from './controls/remote-contract.js'
import type { WindowUsageProjection } from './controls/windows.js'
import { DeliveryPath, deliveryStatus, mappedLabel, type DeliveryFilter, type OpenSource } from './client-delivery-map.js'

type MapSummary = NonNullable<InputProgress['deliveryMap']> | DeliveryMapView
const secondary = 'var(--dsw-alias-label-secondary, inherit)'
const warning = 'var(--dsw-alias-state-warn-label, inherit)'

interface ProgressControls {
  readonly t: DecisionText
  readonly regionId: string
  readonly ticketWindow: ReactElement | null
  readonly settings: ReactNode
  readonly openSource: OpenSource
  readonly selected?: DeliveryFilter | null
  readonly onStatus: (status: DeliveryFilter, focused: boolean) => void
}

// Keep the composition identical when a disclosure switches the dock to its full read.
export function InputOverview({ map, fallback, children, decision, running, ...controls }: ProgressControls & {
  map: MapSummary | undefined; fallback: ReactNode; decision: ReactNode; running: ReactNode; children?: ReactNode
}): ReactElement {
  const actions = h('div', { 'data-wf-controls': '' }, map ? null : controls.settings, decision,
    map ? null : controls.ticketWindow, running, map ? null : children)
  return h('div', { 'aria-label': '常驻协作提醒', 'data-wf-mapped': map ? '' : undefined,
    style: { flexShrink: 0, width: '100%', minWidth: 0 } },
    map ? h(DocumentProgress, { map, ...controls, actions }, children) : fallback, map ? null : actions)
}

function DocumentProgress({ map, t, regionId, selected, onStatus, ticketWindow, openSource, settings, actions, children }: ProgressControls & {
  map: MapSummary; actions: ReactNode; children?: ReactNode
}): ReactElement {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const total = 'total' in map ? map.total : map.used === null ? null : map.rows.length
  const counts = map.progress
  const parts: DeliveryFilter[] = ['inProgress', 'blocked', 'completed']
  const source = map.sources.length === 1 ? map.sources[0]!.batch + ' / delivery.md'
    : t(`${map.sources.length} 份交付文档`, `${map.sources.length} delivery files`)
  const label = t('交付文档：', 'Delivery: ') + source
  const idle = counts && total !== null ? total - counts.completed - counts.inProgress - counts.blocked : null
  // Only an explicit hold can account for the difference; not every block holds T.
  const reserved = counts && map.used !== null ? map.used - counts.inProgress : 0
  return h('div', { 'data-wf-document': '' },
    settings && h('div', { 'data-wf-controls': '' }, settings),
    h('button', { type: 'button', ref: trigger, 'data-wf-source': '', title: label, 'aria-label': label, 'aria-expanded': open,
      'aria-controls': open ? regionId + '-sources' : undefined, onClick: () => setOpen(!open) },
      h('svg', { viewBox: '0 0 16 16', width: 15, height: 15, fill: 'none', stroke: 'currentColor', strokeWidth: 1.3, strokeLinejoin: 'round', 'aria-hidden': true },
        h('path', { d: 'M3 2.5Q3 1.5 4 1.5H9.5L13 5V13.5Q13 14.5 12 14.5H4Q3 14.5 3 13.5Z M9 1.5V5.5H13 M5.5 8.5H10.5 M5.5 11H9' }))),
    open ? h('div', { id: regionId + '-sources', 'data-wf-sources': '', onKeyDown(event: React.KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault(); event.stopPropagation(); setOpen(false); trigger.current?.focus()
    } }, map.sources.map(item => h('div', { key: item.batch },
      h('strong', null, item.batch), ' · ', h(DeliveryPath, { key: item.source, source: item.source, t,
        open: total !== null || item.status === 'current' ? openSource : undefined }))),
      h('div', { 'data-wf-occupancy': '' }, ticketWindow,
        reserved > 0 ? h('span', null, t(`含 ${reserved} 个阻塞保位`, `Includes ${reserved} blocked with T held`)) : null,
        idle ? h('span', null, t(`未开始 ${idle}`, `Not started ${idle}`)) : null)) : null,
    actions,
    h('div', { 'data-wf-counts': '' },
      counts && total !== null ? parts.map(key => {
        const value = counts[key]
        const withCapacity = key === 'inProgress' && map.capacity !== null
        if (!value && !withCapacity) return null
        const { color, label } = deliveryStatus(key, t)
        return h('button', { key, type: 'button', 'data-input-entrance': key, 'data-node-status': key, style: { color },
          title: withCapacity ? t('进行中节点数 / T 参考值（不含阻塞）', 'In progress / T target, excluding blocked nodes') : undefined,
          'aria-expanded': selected === key, 'aria-controls': regionId,
          onClick: (event: React.MouseEvent<HTMLButtonElement>) => onStatus(key, event.currentTarget.ownerDocument.activeElement === event.currentTarget),
        }, label + ' ' + value + (withCapacity ? '/' + map.capacity : ''))
      }) : null,
      total === null ? h('span', { role: 'status', style: { color: warning } }, t('进度未知', 'Progress unknown'))
        : h('span', null, t(`共 ${total} 个节点`, `${total} nodes`))),
    h('div', { 'data-wf-controls': '' }, children))
}

export function decisionSettings(t: DecisionText, regionId: string, expanded: boolean, select: (focused: boolean) => void, category: 'pending' | 'settings') {
  const label = t('裁决设置', 'Decision settings')
  return h('button', { type: 'button', title: label, 'aria-label': label, 'data-wf-settings': '', 'data-input-entrance': category,
    'aria-expanded': expanded, 'aria-controls': regionId, style: { color: secondary },
    onClick: (event: React.MouseEvent<HTMLButtonElement>) => select(event.currentTarget.ownerDocument.activeElement === event.currentTarget),
  }, h('svg', { viewBox: '0 0 24 24', width: 17, height: 17, fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinejoin: 'round', 'aria-hidden': true },
    h('path', { d: 'M10 2h4l.5 2.4 1.3.6 2.1-1.3 2.4 2.4L19 8.2l.6 1.3L22 10v4l-2.4.5-.6 1.3 1.3 2.1-2.4 2.4-2.1-1.3-1.3.6L14 22h-4l-.5-2.4-1.3-.6-2.1 1.3-2.4-2.4L5 15.8l-.6-1.3L2 14v-4l2.4-.5L5 8.2 3.7 6.1l2.4-2.4L8.2 5l1.3-.6Z' }),
    h('circle', { cx: 12, cy: 12, r: 3.5 })))
}

/** Independent records never contribute to a mapped document's progress. */
export function recordCounts(t: DecisionText, references: string | number, tasks: string | number, assignment: boolean): string {
  const counts = [String(references) !== '0' && t('任务引用 ', 'References ') + references,
    String(tasks) !== '0' && t('独立记录 ', 'Separate records ') + tasks].filter(Boolean)
  if (counts.length) counts.push(assignment ? t('当前分配范围统计', 'Assignment scope') : t('当前实例统计', 'Instance scope'))
  return counts.join(' · ')
}

export interface WindowLabel {
  readonly children: ReactNode
  readonly 'aria-description': string
  readonly title?: string
}

const secondaryCount = { fontSize: '0.85em', opacity: 0.82 }

export function inputWindow(kind: 'T' | 'S', windows: WindowUsageProjection | null, map: MapSummary | undefined,
  t: DecisionText, button: (kind: 'T' | 'S', label: WindowLabel) => ReactElement, known: boolean): ReactElement {
  if (kind === 'T' && map) {
    const text = mappedLabel(map, t)
    return button(kind, { children: text, 'aria-description': text })
  }
  const usage = windows?.[kind]
  const unknown = t('未知', 'Unknown')
  const depth = kind === 'S' ? windows?.S.depth : null
  const capacity = usage?.capacity ?? t('未配置', 'Not set')
  const total = kind + ' ' + (usage ? usage.used + '/' + capacity : unknown)
  const lowerBound = kind === 'S' && !known ? t('下界；总数未知', 'Lower bound; total unknown') : null
  const detail = depth ? t(`直接 ${depth.direct} · 更深 ${depth.deeper} · 深度未知 ${depth.unknown}`,
    `Direct ${depth.direct} · Deeper ${depth.deeper} · Unknown depth ${depth.unknown}`) : t('深度不可用', 'Depth unavailable')
  const description = kind === 'S' ? [total, detail, lowerBound].filter(Boolean).join(' · ') : total
  const children = depth ? h('span', { style: { whiteSpace: 'nowrap' } }, 'S ' + depth.direct,
    depth.deeper ? h('small', { style: secondaryCount }, '+' + depth.deeper) : null,
    depth.unknown ? h('small', { style: secondaryCount }, '+?' + depth.unknown) : null,
    '/' + capacity) : total
  return h('span', { 'data-wf-window': kind },
    button(kind, { children, 'aria-description': description, ...(kind === 'S' ? { title: description } : {}) }),
    lowerBound && h('span', null, lowerBound),
    usage && usage.overage !== 0 ? h('span', { style: { color: warning } }, t('超出 ', 'Over by ') + (usage.overage ?? unknown)) : null)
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
[data-wf-document], [data-wf-occupancy], [data-wf-counts], [data-wf-window], [data-wf-controls] { display: flex; flex-wrap: wrap; align-items: center; min-width: 0; }
[data-wf-document] { gap: 4px 10px; text-align: start; }
[data-wf-document] [data-wf-controls]:empty { display: none; }
[data-wf-source] { display: inline-grid; place-items: center; flex: none; width: 28px; height: 28px; border: 0; border-radius: 8px; padding: 0; cursor: pointer; background: none; color: ${secondary}; }
[data-wf-source]:is(:hover,:focus-visible,[aria-expanded=true]) { color: var(--dsw-alias-state-business-primary); background: color-mix(in srgb, currentColor 9%, transparent); }
[data-wf-occupancy] { gap: 4px 12px; margin-block-start: 4px; }
:is([data-wf-occupancy], [data-wf-controls], [data-wf-counts]) button { display: inline-flex; justify-content: center; align-items: center; min-height: 28px; padding: 3px 10px; border: 0; border-radius: 8px; font: inherit; font-weight: 600; cursor: pointer; }
[data-wf-counts] { gap: 4px 8px; font-size: 13px; color: ${secondary}; }
[data-wf-counts] > span { white-space: nowrap; }
[data-wf-counts] button { background: none; padding-inline: 4px; white-space: nowrap; text-underline-offset: 3px; text-decoration: underline; text-decoration-color: color-mix(in srgb, currentColor 45%, transparent); }
[data-wf-counts] button:is(:hover,:focus-visible,[aria-expanded=true]) { text-decoration-color: currentColor; background: color-mix(in srgb, currentColor 9%, transparent); }
[data-wf-sources] { order: 1; flex: 1 0 100%; min-width: 0; box-sizing: border-box; padding: 6px 4px; border-block-start: 1px solid var(--dsw-alias-border-l2); color: ${secondary}; overflow-wrap: anywhere; font-size: 12px; }
[data-wf-path] { padding: 2px 0; min-height: 26px; border: none; background: none; text-align: start; font: inherit; color: var(--wf-active); cursor: pointer; text-decoration: underline; text-underline-offset: 3px; max-width: 100%; overflow-wrap: anywhere; }
[data-wf-path] code { font-size: 12px; white-space: normal; overflow-wrap: anywhere; }
[data-wf-path]:hover { text-decoration-thickness: 2px; }
[data-wf-controls] { gap: 6px 10px; font-size: 13px; }
:is([data-wf-controls], [data-wf-occupancy]) button { background: color-mix(in srgb, currentColor 9%, transparent); }
[data-wf-controls] button[data-wf-settings] { padding: 0; width: 28px; background: none; }
:is([data-wf-controls], [data-wf-occupancy]) button:is(:hover,[aria-expanded=true]) { background: color-mix(in srgb, currentColor 16%, transparent); }
[data-wf-controls] button[aria-expanded=true] { box-shadow: inset 0 0 0 1px currentColor; }
:is([data-wf-occupancy], [data-wf-controls], [data-wf-counts]) button:focus-visible, [data-wf-source]:focus-visible, [data-wf-path]:focus-visible, [data-workflows-input-toggle]:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: 1px; }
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
@media (pointer: coarse) { :is([data-wf-occupancy], [data-wf-toolbar], [data-wf-controls], [data-wf-counts]) button, [data-wf-source], [data-wf-path] { min-height: 44px; } [data-wf-source], [data-wf-controls] button[data-wf-settings] { width: 44px; } }
`
