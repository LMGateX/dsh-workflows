import { isAlias, isMap, isScalar, parseDocument, visit } from 'yaml'
import { digest, MAX_SOURCE_BYTES } from './delivery-map-source.js'
import type { DecisionValue } from './instrument-state.js'
import { boundedArray, capacity, id, invalid, record } from './validation.js'

const names = ['id', 'questionRevision', 'addressee', 'question', 'context', 'impact', 'options', 'key', 'label',
  'recommendation', 'events', 'kind', 'ref', 'target', 'answer', 'remaining', 'sourceRef', 'selectedOptionKey', 'history',
  'challenge', 'personalConfirmation'] as const
type Field = typeof names[number]
export interface DecisionMapping {
  readonly workflowId: string; readonly source: string; readonly section?: string
  readonly rows: string; readonly revision: string; readonly fields: Readonly<Record<Field, string>>
}
export interface DecisionMapRow {
  readonly workflowId: string; readonly decisionId: string; readonly source: string; readonly revision: number
  readonly episode: string
  readonly value: DecisionValue & { readonly pending: boolean }; readonly proposal: { readonly ref: string; readonly hash: string }
  readonly challenge?: string; readonly personalConfirmation?: boolean; readonly recommendedEligible: boolean
}
function field(key: unknown) {
  const value = id(key, 'field')
  if (!/^[\p{L}_][\p{L}\p{N}_-]{0,63}$/u.test(value) || ['__proto__', 'constructor', 'prototype'].includes(value)) invalid('invalid decision field')
  return value
}
export function parseMapping(input: unknown): DecisionMapping {
  const raw = record(input, 'decision mapping', ['workflowId', 'source', 'section', 'rows', 'revision', 'fields'])
  const source = id(raw.source, 'source'), parts = source.split('/')
  const worktree = parts[0] === '.agents' && parts[1] === 'worktrees' && parts.length >= 4
  if (parts.length > 24 || !/\.(?:md|ya?ml)$/u.test(source)
      || parts.slice(worktree ? 2 : 0).some(p => !/^[\p{L}\p{N}_-][\p{L}\p{N}_.-]*$/u.test(p))) invalid('expected a workspace-relative decision document')
  const overrides = record(raw.fields === undefined ? {} : raw.fields, 'decision fields', names)
  const fields = Object.fromEntries(names.map(k => [k, field(overrides[k] === undefined ? k : overrides[k])])) as Record<Field, string>
  const rows = field(raw.rows === undefined ? 'decisions' : raw.rows), revision = field(raw.revision === undefined ? 'revision' : raw.revision)
  if (rows === revision || new Set(Object.values(fields)).size !== names.length) invalid('ambiguous decision selectors')
  return { source, workflowId: id(raw.workflowId, 'workflowId'), rows, revision, fields,
    ...(raw.section === undefined ? {} : { section: id(raw.section, 'section') }) }
}

function bodyOf(text: string, section?: string) {
  if (Buffer.byteLength(text) > MAX_SOURCE_BYTES) invalid('decision source too large')
  const lines = text.replaceAll('\r\n', '\n').split('\n')
  if (section !== undefined) {
    const heading = '## ' + section
    if (lines.filter(l => l.trimEnd() === heading).length !== 1) invalid('expected one decision section')
    lines.splice(0, lines.findIndex(l => l.trimEnd() === heading) + 1)
    const next = lines.findIndex(l => /^#{1,2}\s/u.test(l))
    if (next >= 0) lines.splice(next)
  }
  const body = lines.join('\n').trim()
  if (section === undefined && !body.includes('```')) return body
  const match = /^```(?:yaml|yml|json)\n([\s\S]+)\n```$/u.exec(body)
  if (!match || match[1]!.includes('```')) invalid('expected a single fenced decision document')
  return match[1]!
}
function parseBody(body: string) {
  try {
    const yaml = parseDocument(body, { schema: 'core', uniqueKeys: false, prettyErrors: false, logLevel: 'error', stringKeys: true })
    if (yaml.errors.length || yaml.warnings.length) invalid('invalid YAML')
    let budget = 30000
    visit(yaml, (_, node, path) => {
      if (--budget < 0 || path.length > 24 || isAlias(node) || node && typeof node === 'object' && ('tag' in node && node.tag || 'anchor' in node && node.anchor)) invalid('unsupported YAML structure')
      if (isMap(node)) {
        // Check once in linear time before toJS can collapse duplicate keys.
        const seen = new Set<string>()
        for (const pair of node.items) {
          if (!isScalar(pair.key)) invalid('expected a literal key')
          const key = field(pair.key.value)
          if (seen.has(key) || seen.size >= 64) invalid('duplicate or excessive decision keys')
          seen.add(key)
        }
      }
    })
    return record(yaml.toJS({ maxAliasCount: 0 }), 'decision document')
  } catch { return invalid('invalid or excessive decision YAML') }
}
function text(value: unknown) {
  if (typeof value !== 'string' || !value.trim() || value.length > 4096 || /[\u0000-\u0008\u000b-\u001f\u007f]/u.test(value)) invalid('expected bounded decision text')
  return value
}
function project(raw: Record<string, unknown>, mapping: DecisionMapping): DecisionMapRow {
  const { fields: f, workflowId, source } = mapping
  const decisionId = id(raw[f.id], 'decisionId'), revision = capacity(raw[f.questionRevision], 'questionRevision')
  if (raw[f.addressee] !== 'user') invalid('expected user question')
  const options = boundedArray(raw[f.options] === undefined ? [] : raw[f.options], 'options', 32).map(value => {
    const option = record(value, 'option', [f.key, f.label])
    return { key: id(option[f.key], 'option key'), label: text(option[f.label]) }
  })
  const keys = new Set(options.map(x => x.key))
  const recommendation = raw[f.recommendation] === undefined ? undefined : id(raw[f.recommendation], 'recommendation')
  if (keys.size !== options.length || recommendation !== undefined && !keys.has(recommendation)) invalid('invalid decision options')
  const face = { question: text(raw[f.question]), addressee: { kind: 'user' as const }, options,
    ...(raw[f.context] === undefined ? {} : { context: text(raw[f.context]) }),
    ...(raw[f.impact] === undefined ? {} : { impact: text(raw[f.impact]) }),
    ...(recommendation === undefined ? {} : { recommendation }) }
  const events = boundedArray(raw[f.events], 'decision events', 128)
  const first = record(events[0], 'proposal', [f.kind, f.ref, f.challenge])
  if (first[f.kind] !== 'proposed') invalid('missing proposal')
  let ref = id(first[f.ref], 'proposal ref')
  const challenge = first[f.challenge] === undefined ? undefined : id(first[f.challenge], 'challenge')
  const personalConfirmation = raw[f.personalConfirmation]
  if (challenge !== undefined && !/^[a-f0-9]{32}$/u.test(challenge) || personalConfirmation !== undefined && typeof personalConfirmation !== 'boolean') invalid('invalid proposal metadata')
  const refs = new Set([ref]), evidence = new Set<string>()
  let value: DecisionMapRow['value'] = { ...face, status: 'proposed', pending: true }
  for (const item of events.slice(1)) {
    const event = record(item, 'event'), kind = event[f.kind]
    const position = id(event[f.sourceRef], 'sourceRef')
    if (event[f.target] !== ref || evidence.has(position)) invalid('duplicate or unrelated evidence')
    evidence.add(position)
    const common = [f.kind, f.target, f.sourceRef]
    if (kind === 'reopened') {
      record(item, 'reopen', [...common, f.ref])
      ref = id(event[f.ref], 'reopened ref')
      if (value.pending || refs.has(ref)) invalid('expected a closed decision and fresh ref')
      refs.add(ref)
      value = { ...face, status: kind, pending: true }
      continue
    }
    if (!value.pending) invalid('already closed decision')
    if (kind === 'withdrawn') {
      record(item, 'withdrawal', common)
      value = { ...face, status: kind, pending: false }
      continue
    }
    if (kind !== 'resolved' && kind !== 'partial') invalid('unknown decision event')
    record(item, 'answer', [...common, f.answer, kind === 'resolved' ? f.selectedOptionKey : f.remaining])
    const selected = event[f.selectedOptionKey] === undefined ? undefined : id(event[f.selectedOptionKey], 'selected option')
    if (selected !== undefined && !keys.has(selected)) invalid('unknown selected option')
    value = { ...face, status: kind, pending: kind === 'partial', result: { answer: text(event[f.answer]), source: { kind: 'document', position },
      ...(selected === undefined ? {} : { selectedOptionKey: selected }), ...(kind === 'partial' ? { excluded: text(event[f.remaining]) } : {}) } }
  }
  const proposal = { ref, hash: digest(JSON.stringify([decisionId, revision, face, ref, challenge, personalConfirmation])) }
  return { workflowId, source, decisionId, revision, proposal, value,
    episode: digest(JSON.stringify([source, mapping.section, decisionId, revision, ref])),
    ...(challenge === undefined ? {} : { challenge }), ...(personalConfirmation === undefined ? {} : { personalConfirmation }),
    recommendedEligible: revision === 1 && events.length === 1 && !!recommendation && !!challenge && !personalConfirmation }
}
// A watermark commits to a prefix of the complete history, including every answer.
// No question, addressee, reply or credential is stored in the mapping domain.
export interface Mark { key: string; hash: string; length: number }
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a === b ? 0 : 1).map(([k, v]) => [k, canonical(v)]))
}
export function extractDecisions(text: string, mapping: DecisionMapping, previous: readonly Mark[]) {
  const body = bodyOf(text, mapping.section), doc = parseBody(body), f = mapping.fields
  const revision = capacity(doc[mapping.revision], 'document revision')
  const unseen = new Map(previous.map(m => [m.key, m])), marks: Mark[] = []
  const rows = boundedArray(doc[mapping.rows], 'decisions', 256).map(item => {
    const raw = record(item, 'decision'), key = digest(id(raw[f.id], 'decision id'))
    const history = boundedArray(raw[f.history] === undefined ? [] : raw[f.history], 'history', 64)
    delete raw[f.history]
    const refs = new Set<string>()
    let version = 0, hash = key, length = 0
    const chain = [...history, raw].map(entry => {
      const fields = record(entry, 'question version', [f.id, f.questionRevision, f.question, f.context, f.impact, f.options,
        f.recommendation, f.personalConfirmation, f.addressee, f.events])
      const row = project(fields, mapping)
      if (row.decisionId !== raw[f.id] || row.revision <= version) invalid('inconsistent question history')
      version = row.revision
      const events = fields[f.events] as Record<string, unknown>[]
      delete fields[f.events]
      for (const part of [fields, ...events]) {
        if (part[f.ref] !== undefined) {
          const ref = id(part[f.ref], 'reference')
          if (refs.has(ref)) invalid('reused proposal ref')
          refs.add(ref)
        }
        hash = digest(hash + JSON.stringify(canonical(part)))
        const old = unseen.get(key)
        if (++length === old?.length && hash === old.hash) unseen.delete(key)
      }
      return row
    })
    marks.push({ key, hash, length })
    return chain.at(-1)!
  })
  if (new Set(rows.map(row => row.decisionId)).size !== rows.length) invalid('duplicate decision id')
  return { revision, hash: digest(body), rows, marks, diverged: unseen.size !== 0 }
}
