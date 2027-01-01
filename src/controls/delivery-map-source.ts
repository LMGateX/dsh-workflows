import { createHash } from 'node:crypto'
import { parseDocument } from 'yaml'
import { boundedArray, id, invalid, parseCheckout, record, revision } from './validation.js'
import { displayValue, parseProjection, projectDelivery, simple, segment, type DeliveryProjection } from './delivery-projection.js'

export { parseCheckout }
export type DeliveryCheckout = Readonly<ReturnType<typeof parseCheckout>>
interface Source {
  readonly checkout?: DeliveryCheckout
  readonly workflowId: string; readonly batch: string; readonly source: string; readonly section: string
}
interface ControlMapping extends Source { readonly mode: 'control' }
interface GroupedMapping extends Source { readonly mode?: never; readonly projection: DeliveryProjection }
export type DeliveryMapping = NodeMapping | ControlMapping | GroupedMapping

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

export function parseSourcePath(value: unknown): string {
  const source = id(value, 'source'), parts = source.split('/')
  // The only hidden directory allowed is the leading worktree container.
  const worktree = parts[0] === '.agents' && parts[1] === 'worktrees' && parts.length >= 4
  const segments = worktree ? parts.slice(2) : parts
  if (parts.length > 24 || !/\.(?:md|ya?ml|json)$/u.test(source)
      || segments.some(p => !/^[\p{L}\p{N}_-][\p{L}\p{N}_.-]*$/u.test(p))) invalid('expected a workspace-relative Markdown, JSON or YAML file')
  return source
}

export function parseDeliveryMapping(value: unknown): DeliveryMapping {
  const raw = record(value, 'delivery mapping')
  const control = raw.mode === 'control', grouped = raw.projection !== undefined
  const keys = control ? ['mode'] : grouped ? ['projection'] : ['revision', 'key', 'rows', 'handles', 'display', 'occupancy', 'pause']
  record(raw, 'delivery mapping', ['workflowId', 'batch', 'source', 'section', 'checkout', ...keys])
  const source = parseSourcePath(raw.source), markdown = source.endsWith('.md')
  if (!markdown && raw.section !== undefined && raw.section !== 'root') invalid('bare file has no sections')
  const section = markdown ? segment(raw.section) : 'root'
  const base = { workflowId: id(raw.workflowId, 'workflowId'), batch: segment(raw.batch), source, section,
    ...(raw.checkout === undefined ? {} : { checkout: parseCheckout(raw.checkout) }) }
  if (control) {
    if (!/\.ya?ml$/u.test(source) || raw.checkout !== undefined) invalid('expected a bare YAML control journal without checkout')
    return { mode: 'control', ...base }
  }
  if (grouped) return { ...base, projection: parseProjection(raw.projection) }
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
  return displayValue(value)
}
export const handleFor = (map: DeliveryMapping, node: string) => 'handles' in map && Object.hasOwn(map.handles, node)
  ? map.handles[node]! : map.batch + '/' + node

// Compatibility is an input declaration plus wire constraints, never a second replay.
export const legacyProjection = parseProjection({
  batch: 'plan', groups: 'events', items: 'items', publication: 'published_in', sequence: 'seq', node: 'node',
  stage: 'kind', id: 'id', target: 'for', title: 'label', reason: 'reason',
  states: { inProgress: ['claimed', 'dispatched', 'received'], label: ['display'], hold: ['hold'], lift: ['lifted'],
    ignore: ['amend', 'permit_correction', 'review_route'] },
})

function groupedView(doc: Record<string, unknown>, map: ControlMapping | GroupedMapping, body: string) {
  const referenceOnly = map.mode === 'control'
  if (referenceOnly && (doc.schema !== 'delivery-reference/1' || doc.source !== 'P' || doc.role !== 'P'))
    invalid('expected the selected plan control journal')
  const result = referenceOnly
    ? projectDelivery(doc, map.batch, legacyProjection, { newestFirst: true, idPrefix: 'P:' })
    : projectDelivery(doc, map.batch, map.projection)
  if (referenceOnly && !result.revision) invalid('empty control journal')
  const rows = result.rows.map(({ node, stage, title, owner, status, reason }): DeliveryRow => ({
    workflowId: map.workflowId, batch: map.batch, node, localTicketId: handleFor(map, node), stage, title,
    status: referenceOnly ? 'reference' : status, owner, reason,
  }))
  return { rows, progress: referenceOnly ? null : result.progress, revision: result.revision, hash: digest(body) }
}

function tableField<T>(read: () => T, field: string, location: string): T {
  try { return read() } catch { return invalid(`invalid ${field} ${location}`) }
}

export function extractDelivery(text: string, map: DeliveryMapping, legacy = false) {
  if (Buffer.byteLength(text) > MAX_SOURCE_BYTES) invalid('delivery source too large')
  const body = map.source.endsWith('.md') ? sectionBody(text, map.section) : text
  // JSON.parse enforces JSON syntax, but alone would silently keep the last duplicate key.
  if (map.source.endsWith('.json')) {
    try { JSON.parse(body) } catch { invalid('invalid delivery JSON') }
  }
  const yaml = parseDocument(body, { schema: 'core', uniqueKeys: true, prettyErrors: false, logLevel: 'error' })
  if (yaml.errors.length || yaml.warnings.length) invalid('invalid delivery data')
  let data: unknown
  try { data = yaml.toJS({ maxAliasCount: 0 }) } catch { invalid('invalid delivery data') }
  const doc = record(data, 'delivery document')
  if (map.mode === 'control' || 'projection' in map) return groupedView(doc, map, body)
  if (doc[map.key[0]] !== map.batch) invalid('delivery batch mismatch')
  const version = revision(doc[map.revision], 'delivery revision')
  if (!version) invalid('expected positive delivery revision')
  const { workflowId, batch, display, occupancy } = map
  const pause = pauseRules(map, legacy)
  const progress = { completed: 0, inProgress: 0, blocked: 0 }
  const nodes = new Set<string>(), handles = new Set<string>()
  const rows = boundedArray(doc[map.rows], 'delivery rows', 512).map((value, offset): DeliveryRow => {
    const at = `at row ${offset + 1}`
    const row = tableField(() => record(value, 'delivery row'), 'row', at)
    const node = tableField(() => segment(row[map.key[1]]), 'node', at)
    const localTicketId = handleFor(map, node)
    if (nodes.has(node)) invalid(`duplicate node ${at}`)
    if (handles.has(localTicketId)) invalid(`duplicate handle ${at}`)
    nodes.add(node); handles.add(localTicketId)
    if (Object.hasOwn(row, map.key[0]) && row[map.key[0]] !== batch) invalid(`mixed delivery batches ${at}`)
    const [stream, kind] = display.stage.split('[].')
    const events = kind === undefined ? [row] : tableField(() => boundedArray(row[stream!], 'delivery events', 4096), 'events', at)
    let stage: string | undefined
    let phase: 'idle' | 'inProgress' | 'completed' | undefined
    const active = new Map<string, string | null>(), seen = new Set<string>()
    for (const [index, value] of events.entries()) {
      const location = `${at} event ${index + 1}`
      const event = tableField(() => record(value, 'delivery event'), 'event', location)
      stage = tableField(() => segment(event[kind ?? stream!]), 'stage', location)
      if (occupancy.acquire.includes(stage) || occupancy.retain.includes(stage)) phase = 'inProgress'
      else if (occupancy.release.includes(stage)) phase = 'completed'
      else if (occupancy.idle.includes(stage) && phase !== 'inProgress') phase = 'idle'
      else if (!occupancy.overlay.includes(stage)) invalid(`unknown or inconsistent occupancy ${location}`)

      if (!pause.start.length && !pause.end.length) continue
      const ref = kind === undefined || event[pause.ref] === undefined ? '' : tableField(() => id(event[pause.ref], 'event reference'), 'reference', location)
      if (ref && seen.has(ref)) invalid(`duplicate event reference ${location}`)
      if (ref) seen.add(ref)
      if (pause.start.includes(stage)) {
        // Old single-pause documents used no references. Never guess which pause to lift.
        if (kind && !legacy && !ref) invalid(`missing pause reference ${location}`)
        if (active.size && (!ref || active.has(''))) invalid(`ambiguous delivery pauses ${location}`)
        const [field, leaf] = display.reason?.split('[].') ?? []
        if (leaf && field !== stream) invalid(`pause reason must use the stage stream ${location}`)
        active.set(ref, tableField(() => leaf ? label(event, leaf) : label(row, field), 'reason', location))
      } else if (pause.end.includes(stage)) {
        const target = event[pause.target] === undefined ? '' : tableField(() => id(event[pause.target], 'pause target'), 'target', location)
        if ((!legacy && !target) || !active.delete(target)) invalid(`unknown pause target ${location}`)
      }
    }
    if (phase === undefined || !stage) invalid(`missing occupancy ${at}`)
    const status = phase !== 'completed' && active.size ? 'blocked' : phase
    const reason = status === 'blocked'
      ? [...active].map(([ref, why]) => ref ? `[${ref}] ${why || '—'}` : why).filter(Boolean).join(' · ') || null
      : tableField(() => label(row, display.reason, true), 'reason', at)
    if (status !== 'idle') progress[status]++
    return { workflowId, batch, node, localTicketId, stage, status,
      owner: tableField(() => label(row, display.owner), 'owner', at),
      title: tableField(() => label(row, display.title), 'title', at), reason }
  })
  if (!rows.length) invalid('empty delivery table')
  const missing = Object.keys(map.handles).findIndex(node => !nodes.has(node))
  if (missing >= 0) invalid(`unresolved handle at position ${missing + 1}`)
  return { rows, progress, revision: version, hash: digest(body) }
}
