import { boundedArray, id, invalid, record, revision } from './validation.js'

export const simple = (x: unknown, name: string) => {
  const key = id(x, name)
  if (!/^[A-Za-z_][A-Za-z0-9_-]{0,63}$/u.test(key) || ['__proto__', 'constructor', 'prototype'].includes(key)) invalid('invalid delivery field name')
  return key
}
export const segment = (x: unknown): string => {
  const key = id(x, 'delivery identity')
  if (key.length > 96 || !/^[\p{L}\p{N}_][\p{L}\p{N}_.-]*$/u.test(key)) invalid('invalid delivery identity')
  return key
}

const required = ['batch', 'groups', 'items', 'publication', 'sequence', 'node', 'stage', 'id'] as const
const optional = ['target', 'title', 'owner', 'reason'] as const
const names = ['idle', 'inProgress', 'completed', 'transfer', 'hold', 'lift', 'label', 'ignore'] as const
type States = Readonly<Record<typeof names[number], readonly string[]>>
export type DeliveryProjection = Readonly<Record<typeof required[number], string>>
  & Readonly<Partial<Record<typeof optional[number], string>>> & { readonly states: States }

function field(value: unknown): string {
  const parts = id(value, 'projection selector').split('.')
  if (parts.length > 8) invalid('projection selector too deep')
  return parts.map(part => simple(part, 'projection field')).join('.')
}

export function parseProjection(value: unknown): DeliveryProjection {
  const raw = record(value, 'projection', [...required, ...optional, 'states'])
  const input = record(raw.states, 'projection.states', names)
  const termsFor = (key: typeof names[number]): readonly string[] =>
    boundedArray(input[key] === undefined ? [] : input[key], key, 48).map(segment)
  const states = Object.fromEntries(names.map(key => [key, termsFor(key)])) as States
  const terms = Object.values(states).flat()
  if (!terms.length || new Set(terms).size !== terms.length) invalid('projection states must be nonempty and disjoint')
  if (states.lift.length && (!states.hold.length || !raw.target)) invalid('projection lift requires hold and target')
  const keys = [...required, ...optional.filter(key => raw[key] !== undefined)]
  const fields = Object.fromEntries(keys.map(key => [key, field(raw[key])])) as Omit<DeliveryProjection, 'states'>
  // Selectors share a namespace only within the same level of the document.
  distinct([fields.batch, fields.groups])
  distinct([fields.publication, fields.items])
  distinct([fields.sequence, fields.node, fields.stage, fields.id, ...optional.flatMap(key => fields[key] ?? [])])
  return { ...fields, states }
}

function distinct(paths: string[]) {
  if (paths.some((path, i) => paths.some((other, j) => i !== j && (path === other || path.startsWith(other + '.')))))
    invalid('overlapping projection fields')
}

type ObjectData = Record<string, unknown>
function get(row: ObjectData, path: string): unknown {
  // Collection entries are already validated records with no inherited fields.
  const [first, ...nested] = path.split('.')
  let value = row[first!]
  for (const key of nested) {
    if (value === undefined) return undefined
    value = record(value, 'projection field')[key]
  }
  return value
}

export function displayValue(value: unknown): string | null {
  if (value === undefined || value === null) return null
  if (typeof value !== 'string' || value.length > 512 || /[\u0000-\u001f\u007f]/u.test(value)) invalid('invalid display value')
  return value
}

function text(row: ObjectData, path?: string): string | null {
  return displayValue(path && get(row, path))
}

// Keep diagnostics at the first failed coordinate, never include document values.
function checked<T>(read: () => T, field: string, at: number): T {
  try { return read() } catch { return invalid(`invalid ${field} at sequence ${at}`) }
}
function ordered(value: unknown, path: string, wire?: 'descending' | 'ascending', group?: number) {
  if (!Array.isArray(value) || value.length > 4096) invalid(group ? `invalid items in publication ${group}` : 'invalid publication list')
  const entries = value.map((item, index) => {
    try {
      const data = record(item, 'projection entry')
      return { data, order: revision(get(data, path), 'projection order') }
    } catch {
      return invalid(group ? `invalid sequence in publication ${group} at position ${index + 1}`
        : `invalid publication at position ${index + 1}`)
    }
  })
  // Prescribed wire order must already be valid; sorting would hide violations.
  if (wire) return wire === 'descending' ? entries.reverse() : entries
  return entries.sort((a, b) => a.order - b.order)
}

interface Entry {
  node: string; stage: string | null; last: string
  title: string | null; owner: string | null
  holds: Map<string, { stage: string; reason: string }>
  status: 'idle' | 'inProgress' | 'completed' | 'reference'
}

export function projectDelivery(doc: ObjectData, batch: string, rule: DeliveryProjection,
  wire?: { newestFirst: boolean; idPrefix: string }) {
  if (get(doc, rule.batch) !== batch) invalid('delivery batch mismatch')
  const groups = ordered(get(doc, rule.groups), rule.publication, wire && (wire.newestFirst ? 'descending' : 'ascending'))
  const nodes = new Map<string, Entry>()
  const actions = new Map(names.flatMap(key => rule.states[key].map(term => [term, key] as const)))
  const seen = new Set<string>()
  for (const [index, { data, order: publication }] of groups.entries()) {
    if (publication !== index + 1) invalid(`expected publication ${index + 1}`)
    const items = ordered(get(data, rule.items), rule.sequence, wire && 'ascending', publication)
    if (!items.length) invalid(`empty publication ${publication}`)
    for (const { data: item, order } of items) {
      if (order !== seen.size + 1) invalid(`expected sequence ${seen.size + 1} in publication ${publication}`)
      const node = checked(() => segment(get(item, rule.node)), 'node', order)
      const stage = checked(() => segment(get(item, rule.stage)), 'stage', order)
      const action = actions.get(stage)
      const ref = checked(() => id(get(item, rule.id), 'event reference'), 'event reference', order)
      if (wire && ref !== wire.idPrefix + order) invalid(`invalid event reference at sequence ${order}`)
      if (seen.has(ref)) invalid(`duplicate event reference at sequence ${order}`)
      seen.add(ref)
      const row: Entry = nodes.get(node) ?? { node, stage: null, last: stage, title: null, owner: null,
        status: 'reference', holds: new Map() }
      row.last = stage
      if (action === 'label') row.title = checked(() => text(item, rule.title), 'title', order)
      else if (action === 'hold') row.holds.set(ref, { stage, reason: checked(() => text(item, rule.reason), 'reason', order) || '—' })
      else if (action === 'lift') {
        const target = checked(() => id(get(item, rule.target!), 'pause reference'), 'pause target', order)
        if (!row.holds.delete(target)) invalid(`unknown pause at sequence ${order}`)
      } else if (action === 'idle' || action === 'inProgress' || action === 'completed' || action === 'transfer') {
        if (action !== 'transfer') { row.status = action; row.stage = stage }
        row.owner = checked(() => text(item, rule.owner), 'owner', order) ?? row.owner
      } else if (action !== 'ignore') invalid(`unknown projection event at sequence ${order}`)
      if (row.status === 'completed' && row.holds.size) invalid(`completion conflicts with a pause at sequence ${order}`)
      nodes.set(node, row)
      if (nodes.size > 512) invalid(`too many nodes at sequence ${order}`)
    }
  }
  const progress = { completed: 0, inProgress: 0, blocked: 0 }
  const rows = Array.from(nodes.values(), ({ node, stage, last, title, owner, status: base, holds }) => {
    const status = holds.size ? 'blocked' as const : base
    if (status !== 'reference' && status !== 'idle') progress[status]++
    const reason = [...holds].map(([ref, hold]) => `[${ref}] ${hold.reason}`).join(' · ') || null
    return { node, title, owner, stage: stage ?? holds.values().next().value?.stage ?? last, status, reason }
  })
  return { rows, progress: rows.some(row => row.status === 'reference') ? null : progress, revision: groups.length }
}
