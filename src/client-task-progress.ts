import { createElement as h } from 'react'
import type { ReactElement } from 'react'
import type { InstrumentAuthor } from './controls/instrument-state.js'
import type { InputTaskProgressCounts } from './controls/remote-contract.js'

type TaskText = (zh: string, en: string) => string
export function taskHandle(t: TaskText, workflowId: string, localTicketId: string): string {
  return t('组 ', 'Group ') + workflowId + t(' · 本地句柄 ', ' · Local handle ') + localTicketId
}
export function taskGeneration(t: TaskText, generation: number | null | undefined): string {
  return generation == null ? t('T 代次未知', 'T generation unknown') : t(`T 第 ${generation} 代`, `T generation ${generation}`)
}

const markerLabels = { 'not-started': '未开始', 'in-progress': '进行中', blocked: '阻塞', delivered: '已交付', unmarked: '未标记' } as const
type MarkerStatus = Exclude<keyof typeof markerLabels, 'unmarked'>
const englishMarkerLabels = { 'not-started': 'Not started', 'in-progress': 'In progress', blocked: 'Blocked', delivered: 'Delivered', unmarked: 'Unmarked' } as const
export function taskMarkerLabel(status: keyof typeof markerLabels, t: (zh: string, en: string) => string = zh => zh): string {
  return t(markerLabels[status], englishMarkerLabels[status])
}
interface MarkerProvenance {
  readonly author: InstrumentAuthor
  readonly recordedAt: number
}
type TaskProgress = MarkerProvenance & (
  | { readonly status: Exclude<MarkerStatus, 'blocked'> }
  | { readonly status: 'blocked'; readonly blocker: { readonly reason: string; readonly owner: string; readonly resumeWhen: string } })
function object(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
}
function text(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && !value.includes('\0')
}

/** An absent marker is meaningful only after the caller proves current marker support. */
export function readTaskMarker(value: unknown): TaskProgress | 'unmarked' | null {
  const reference = object(value)
  if (reference === null) return null
  if (!Object.hasOwn(reference, 'progress')) return 'unmarked'
  const marker = object(reference.progress)
  const author = object(marker?.author)
  if (marker === null || author === null) return null
  const { status, recordedAt } = marker
  if (status !== 'not-started' && status !== 'in-progress' && status !== 'blocked' && status !== 'delivered') return null
  if (typeof recordedAt !== 'number' || !Number.isSafeInteger(recordedAt) || recordedAt < 0 || !Number.isFinite(new Date(recordedAt).getTime())) return null
  const { kind, principalId, sessionId } = author
  if (!text(principalId) || !(kind === 'agent' && text(sessionId) || kind === 'user' && sessionId === null)) return null
  const provenance = { recordedAt, author: { kind, principalId, sessionId } } satisfies MarkerProvenance
  if (status !== 'blocked') return Object.hasOwn(marker, 'blocker') ? null : { ...provenance, status }
  const blocker = object(marker.blocker)
  if (blocker === null) return null
  const { reason, owner, resumeWhen } = blocker
  if (!text(reason) || !text(owner) || !text(resumeWhen) || reason.length > 256 || owner.length > 256 || resumeWhen.length > 256) return null
  return { ...provenance, status, blocker: { reason, owner, resumeWhen } }
}

export function countTaskMarkers(rows: readonly { readonly value: unknown }[]): InputTaskProgressCounts | null {
  const counts = { 'not-started': 0, 'in-progress': 0, blocked: 0, delivered: 0, unmarked: 0 }
  for (const { value } of rows) {
    const marker = readTaskMarker(value)
    if (marker === null) return null
    counts[marker === 'unmarked' ? marker : marker.status]++
  }
  return counts
}

export function workflowReferenceSummaryLine(workflowId: string, referenceCount: number | null, legacyCount: string, counts: InputTaskProgressCounts | null | undefined): ReactElement {
  const statuses = Object.keys(markerLabels) as (keyof typeof markerLabels)[]
  return h('div', { key: workflowId + ':references' }, workflowId + ' · 任务引用 ' + (referenceCount ?? '未知'),
    counts === undefined ? null : h('span', null, ' · 任务标记：', h('span', { role: 'group', 'aria-label': workflowId + ' 任务标记' },
      counts === null ? '标记未知' : statuses.filter(status => counts[status] > 0).map(status => markerLabels[status] + ' ' + counts[status]).join(' · '))),
    legacyCount === '0' ? null : ' · 独立记录 ' + legacyCount)
}
