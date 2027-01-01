import { createHash } from 'node:crypto'
import { parseDocument } from 'yaml'
import { boundedArray, id, invalid, record, revision } from './validation.js'

interface Source {
  readonly workflowId: string; readonly batch: string; readonly source: string; readonly section: string
}
interface ControlMapping extends Source { readonly mode: 'control' }
export type DeliveryMapping = NodeMapping | ControlMapping

/** Selectors are literal keys, optionally the last matching field of one flat event stream. */
interface NodeMapping extends Source {
  readonly mode?: never
  readonly key: readonly [string, string]; readonly rows: string; readonly revision: string
  readonly handles: Readonly<Record<string, string>>
  readonly display: { readonly stage: string; readonly title?: string; readonly owner?: string; readonly reason?: string }
  readonly occupancy: Readonly<Record<'acquire' | 'retain' | 'release' | 'idle' | 'overlay', readonly string[]>>
  readonly pause?: { readonly start: readonly string[]; readonly end: readonly string[]; readonly ref: string; readonly target: string }
}
export interface DeliveryRow {
  readonly batch: string; readonly node: string; readonly workflowId: string; readonly localTicketId: string
  readonly status: keyof DeliveryProgress | 'idle' | 'reference'
  readonly stage: string; readonly owner: string | null; readonly title: string | null; readonly reason: string | null
}
export interface DeliveryProgress { readonly completed: number; readonly inProgress: number; readonly blocked: number }
export const MAX_SOURCE_BYTES = 1024 * 1024
export const digest = (text: string): string => createHash('sha256').update(text).digest('hex')
const simple = (x: unknown, name: string) => {
  const key = id(x, name)
  if (!/^[A-Za-z_][A-Za-z0-9_-]{0,63}$/u.test(key) || ['__proto__', 'constructor', 'prototype'].includes(key)) invalid('invalid delivery field name')
  return key
}
const segment = (x: unknown): string => {
  const key = id(x, 'delivery identity')
  if (key.length > 96 || !/^[\p{L}\p{N}_][\p{L}\p{N}_.-]*$/u.test(key)) invalid('invalid delivery identity')
  return key
}
function selector(value: unknown) {
  const parts = id(value, 'display selector').split('[].')
  if (parts.length > 2) invalid('invalid delivery selector')
  return parts.map(field => simple(field, 'display key')).join('[].')
}
export function pauseRules(mapping: NodeMapping, legacy = false): NonNullable<NodeMapping['pause']> {
  if (mapping.pause) return mapping.pause
  const fields = { ref: 'ref', target: 'event_ref' }
  if (legacy) return { ...fields, start: ['hold', 'blocked'], end: ['lifted'] }
  const { overlay } = mapping.occupancy
  return mapping.display.stage.includes('[].') && overlay.includes('hold') && overlay.includes('lifted')
    ? { ...fields, start: ['hold'], end: ['lifted'] } : { ...fields, start: [], end: [] }
}
function parsePause(value: unknown, occupancy: NodeMapping['occupancy'], stage: string) {
  const input = record(value, 'pause', ['start', 'end', 'ref', 'target'])
  const start = boundedArray(input.start, 'pause.start', 48).map(segment)
  const end = boundedArray(input.end, 'pause.end', 48).map(segment)
  const ref = simple(input.ref === undefined ? 'ref' : input.ref, 'pause.ref')
  const target = simple(input.target === undefined ? 'event_ref' : input.target, 'pause.target')
  const eventStream = stage.includes('[].')
  const allowed = eventStream ? occupancy.overlay : [...occupancy.idle, ...occupancy.retain]
  if (ref === target || new Set([...start, ...end]).size !== start.length + end.length
      || start.some(term => !allowed.includes(term)) || end.some(term => !eventStream || !occupancy.overlay.includes(term)))
    invalid('invalid delivery pause mapping')
  return { start, end, ref, target }
}
export function parseDeliveryMapping(value: unknown): DeliveryMapping {
  const control = record(value, 'delivery mapping').mode === 'control'
  const raw = record(value, 'delivery mapping', control ? ['mode', 'workflowId', 'batch', 'source', 'section']
    : ['workflowId', 'batch', 'source', 'section', 'revision', 'key', 'rows', 'handles', 'display', 'occupancy', 'pause'])
  const source = id(raw.source, 'source'), parts = source.split('/')
  // The only hidden directory allowed is the leading worktree container.
  const worktree = parts[0] === '.agents' && parts[1] === 'worktrees' && parts.length >= 4
  const segments = worktree ? parts.slice(2) : parts
  const markdown = source.endsWith('.md')
  if (parts.length > 24 || !markdown && !/\.ya?ml$/u.test(source)
      || segments.some(p => !/^[\p{L}\p{N}_-][\p{L}\p{N}_.-]*$/u.test(p))) invalid('expected a workspace-relative Markdown or YAML file')
  if (!markdown && raw.section !== undefined && raw.section !== 'root') invalid('bare YAML has no sections')
  const section = markdown ? segment(raw.section) : 'root'
  const base = { workflowId: id(raw.workflowId, 'workflowId'), batch: segment(raw.batch), source, section }
  if (control) {
    if (markdown) invalid('expected a bare YAML control journal')
    return { mode: 'control', ...base }
  }
  const key = boundedArray(raw.key, 'key', 2)
  if (key.length !== 2 || key[0] === key[1]) invalid('expected distinct batch and node keys')
  const display = record(raw.display, 'display', ['stage', 'title', 'owner', 'reason'])
  const names = ['acquire', 'retain', 'release', 'idle', 'overlay'] as const
  const occupancy = record(raw.occupancy, 'occupancy', names)
  const states = (name: typeof names[number]) => boundedArray(occupancy[name] === undefined ? [] : occupancy[name], name, 48).map(segment)
  const phases = { acquire: states('acquire'), retain: states('retain'), release: states('release'), idle: states('idle'), overlay: states('overlay') }
  const all = Object.values(phases).flat()
  if (!all.length || new Set(all).size !== all.length) invalid('delivery stages must be nonempty and disjoint')
  const handles = Object.entries(record(raw.handles === undefined ? {} : raw.handles, 'delivery handles'))
  if (handles.length > 512) invalid('too many legacy handles')
  const stage = selector(display.stage)
  return { ...base,
    rows: simple(raw.rows, 'rows'), key: [simple(key[0], 'batch key'), simple(key[1], 'node key')],
    revision: simple(raw.revision === undefined ? 'revision' : raw.revision, 'revision key'),
    handles: Object.fromEntries(handles.map(([node, handle]) => [segment(node), id(handle, 'localTicketId')])),
    display: { stage,
      ...(display.title === undefined ? {} : { title: selector(display.title) }),
      ...(display.owner === undefined ? {} : { owner: selector(display.owner) }),
      ...(display.reason === undefined ? {} : { reason: selector(display.reason) }) }, occupancy: phases,
    ...(raw.pause === undefined ? {} : { pause: parsePause(raw.pause, phases, stage) }) }
}

function sectionBody(text: string, name: string): string {
  const lines = text.replaceAll('\r\n', '\n').split('\n')
  const heading = '## ' + name
  if (lines.filter(line => line.trimEnd() === heading).length !== 1) invalid('expected one delivery section')
  const start = lines.findIndex(line => line.trimEnd() === heading) + 1
  const body = lines.slice(start), next = body.findIndex(line => /^#{1,2}\s/u.test(line))
  const block = body.slice(0, next < 0 ? body.length : next).join('\n').trim()
  const match = /^```(?:yaml|json)\n([\s\S]+)\n```$/u.exec(block)
  if (!match || match[1]!.includes('```')) invalid('expected one fenced YAML or JSON block')
  return match[1]!
}

function selected(row: Record<string, unknown>, path: string | undefined): unknown[] {
  if (path === undefined) return []
  const [field, leaf] = path.split('[].')
  const data = row[field!]
  if (leaf === undefined) return data === undefined ? [] : [data]
  return boundedArray(data, 'delivery events', 4096).map(event => record(event, 'delivery event')[leaf])
}
function label(row: Record<string, unknown>, path: string | undefined, lastOnly = false): string | null {
  const values = selected(row, path)
  const value = lastOnly ? values.at(-1) : values.reverse().find(item => item !== undefined)
  if (value === undefined || value === null) return null
  if (typeof value !== 'string' || value.length > 512 || /[\u0000-\u001f\u007f]/u.test(value)) invalid('invalid display value')
  return value
}
export const handleFor = (map: DeliveryMapping, node: string) => map.mode !== 'control' && Object.hasOwn(map.handles, node)
  ? map.handles[node]! : map.batch + '/' + node

// The coordinator journal publishes newest groups first, but items in ascending sequence.
// Do not interpret coordinator activity as a task grant, a delivery or a window observation.
function controlView(doc: Record<string, unknown>, map: ControlMapping, body: string) {
  if (doc.schema !== 'delivery-reference/1' || doc.source !== 'P' || doc.role !== 'P' || doc.plan !== map.batch)
    invalid('expected the selected plan control journal')
  const groups = boundedArray(doc.events, 'control groups', 4096)
  if (!groups.length) invalid('empty control journal')
  const nodes = new Map<string, { stage: string | null; last: string; title: string | null; holds: Map<string, string> }>()
  let seq = 0
  for (let i = groups.length; i > 0; i--) {
    const group = record(groups[i - 1], 'control group')
    const items = boundedArray(group.items, 'control items', 4096)
    if (group.published_in !== groups.length - i + 1 || !items.length) invalid('invalid control publication')
    for (const value of items) {
      const item = record(value, 'control event'), node = segment(item.node), kind = segment(item.kind)
      if (item.seq !== ++seq || item.id !== 'P:' + seq) invalid('invalid control sequence')
      const row = nodes.get(node) ?? { stage: null, last: kind, title: null, holds: new Map<string, string>() }
      row.last = kind
      if (kind === 'claimed' || kind === 'dispatched' || kind === 'received') row.stage = kind
      else if (kind === 'display') row.title = label(item, 'label')
      else if (kind === 'hold') row.holds.set(item.id, label(item, 'reason') || '—')
      else if (kind === 'lifted') {
        if (!row.holds.delete(id(item.for, 'hold reference'))) invalid('unknown control hold')
      } else if (!['amend', 'permit_correction', 'review_route'].includes(kind)) invalid('unknown control event')
      nodes.set(node, row)
      if (nodes.size > 512) invalid('too many control nodes')
    }
  }
  const rows = Array.from(nodes, ([node, row]): DeliveryRow => ({ workflowId: map.workflowId, batch: map.batch, node,
    localTicketId: handleFor(map, node), stage: row.stage ?? (row.holds.size ? 'hold' : row.last), title: row.title,
    status: 'reference', owner: null, reason: [...row.holds].map(([ref, why]) => `[${ref}] ${why}`).join(' · ') || null }))
  return { rows, progress: null, revision: groups.length, hash: digest(body) }
}

export function extractDelivery(text: string, map: DeliveryMapping, legacy = false) {
  if (Buffer.byteLength(text) > MAX_SOURCE_BYTES) invalid('delivery source too large')
  const body = map.source.endsWith('.md') ? sectionBody(text, map.section) : text
  const yaml = parseDocument(body, { schema: 'core', uniqueKeys: true, prettyErrors: false, logLevel: 'error' })
  if (yaml.errors.length || yaml.warnings.length) invalid('invalid delivery data')
  const doc = record(yaml.toJS({ maxAliasCount: 0 }), 'delivery document')
  if (map.mode === 'control') return controlView(doc, map, body)
  if (doc[map.key[0]] !== map.batch) invalid('delivery batch mismatch')
  const version = revision(doc[map.revision], 'delivery revision')
  if (!version) invalid('expected positive delivery revision')
  const { workflowId, batch, display, occupancy } = map
  const pause = pauseRules(map, legacy)
  const progress = { completed: 0, inProgress: 0, blocked: 0 }
  const rows = boundedArray(doc[map.rows], 'delivery rows', 512).map((value): DeliveryRow => {
    const row = record(value, 'delivery row'), node = segment(row[map.key[1]])
    if (Object.hasOwn(row, map.key[0]) && row[map.key[0]] !== batch) invalid('mixed delivery batches')
    const [stream, kind] = display.stage.split('[].')
    const events = kind === undefined ? [row] : boundedArray(row[stream!], 'delivery events', 4096).map(e => record(e, 'delivery event'))
    const stages = events.map(event => segment(event[kind ?? stream!]))
    let phase: 'idle' | 'inProgress' | 'completed' | undefined
    const active = new Map<string, string | null>(), seen = new Set<string>()
    for (const [index, stage] of stages.entries()) {
      if (occupancy.acquire.includes(stage) || occupancy.retain.includes(stage)) phase = 'inProgress'
      else if (occupancy.release.includes(stage)) phase = 'completed'
      else if (occupancy.idle.includes(stage) && phase !== 'inProgress') phase = 'idle'
      else if (!occupancy.overlay.includes(stage)) invalid('unknown or inconsistent occupancy')

      if (!pause.start.length && !pause.end.length) continue
      const event = events[index]!
      const ref = kind === undefined || event[pause.ref] === undefined ? '' : id(event[pause.ref], 'event reference')
      if (ref && seen.has(ref)) invalid('duplicate event reference')
      if (ref) seen.add(ref)
      if (pause.start.includes(stage)) {
        // Old single-pause documents used no references. Never guess which pause to lift.
        if (kind && !legacy && !ref) invalid('missing pause reference')
        if (active.size && (!ref || active.has(''))) invalid('ambiguous delivery pauses')
        const [field, leaf] = display.reason?.split('[].') ?? []
        if (leaf && field !== stream) invalid('pause reason must use the stage stream')
        active.set(ref, leaf ? label(event, leaf) : label(row, field))
      } else if (pause.end.includes(stage)) {
        const target = event[pause.target] === undefined ? '' : id(event[pause.target], 'pause target')
        if ((!legacy && !target) || !active.delete(target)) invalid('unknown pause target')
      }
    }
    if (phase === undefined) invalid('missing occupancy')
    const stage = stages.at(-1)!
    const status = phase !== 'completed' && active.size ? 'blocked' : phase
    const reason = status === 'blocked'
      ? [...active].map(([ref, why]) => ref ? `[${ref}] ${why || '—'}` : why).filter(Boolean).join(' · ') || null
      : label(row, display.reason, true)
    if (status !== 'idle') progress[status]++
    return { workflowId, batch, node, localTicketId: handleFor(map, node), stage, status,
      owner: label(row, display.owner), title: label(row, display.title), reason }
  })
  const nodes = new Set(rows.map(row => row.node))
  if (!rows.length || nodes.size !== rows.length || new Set(rows.map(row => row.localTicketId)).size !== rows.length
      || Object.keys(map.handles).some(node => !nodes.has(node))) invalid('empty, duplicate or unresolved delivery identity')
  return { rows, progress, revision: version, hash: digest(body) }
}
