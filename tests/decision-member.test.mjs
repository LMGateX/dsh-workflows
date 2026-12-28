import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import * as decisions from '../lib/controls/decision-map-source.js'

const options = { workflowId: 'team', source: '.agents/worktrees/lead/docs/decisions',
  collection: { id: 'project', branch: 'coordination/main' } }
const invalid = { code: 'invalid-input' }

test('a collection binds a directory and expected branch with stable, distinct member selectors', () => {
  const mapping = decisions.parseMapping(options)
  assert.deepEqual(mapping.collection, { ...options.collection, layout: 'monthly', prefix: 'DEC', extension: 'yaml' })
  assert.deepEqual(decisions.parseMapping(mapping), mapping)
  for (const bad of [{ section: 'Decisions' }, { rows: 'history' }, { revision: 'updated' }, { source: '../docs' },
    { source: 'docs/one.yaml' }, { fields: { question: 'createdAt' } }, { fields: { target: 'at' } },
    { collection: { id: 'project' } }, { collection: null }]) {
    assert.throws(() => decisions.parseMapping({ ...options, ...bad }), invalid)
  }
  for (const bad of [{ layout: 'recursive' }, { extension: 'json' }, { prefix: '../D' }, { branch: 'a//b' },
    { branch: '../main' }, { branch: 'main.lock' }, { branch: 'HEAD' }, { branch: 'main~1' }, { root: '/' }]) {
    assert.throws(() => decisions.parseMapping({ ...options, collection: { ...options.collection, ...bad } }), invalid)
  }
})

const path = '2026-12/DEC-20261228-0001.yaml'
const sample = `schema: 1
id: DEC-20261228-0001
revision: 3
questionRevision: 1
createdAt: "2026-12-28T14:30:25Z"
intake:
  - {ref: "B07/D20@a2/request-1", sourceRef: "message-17"}
  - {ref: "B08/D03@a1/request-2", sourceRef: "message-23"}
addressee: user
question: 首批向哪些试点组开放报表导出？
context: 甲组已完成培训，乙组尚未完成。
options:
  - {key: A, label: 仅甲组}
  - {key: B, label: 甲组和乙组}
recommendation: A
recommendationReason: 避免尚未培训的人员误操作。
impact: 乙组可能推迟一周取得报表。
topics: [reports, pilot]
relatesTo: [B07/D20, B08/D03]
dependsOn: []
supersedes: []
events:
  - {kind: proposed, ref: p1, at: "2026-12-28T14:30:25Z"}
  - kind: partial
    target: p1
    at: "2027-01-03T10:00:00Z"
    sourceRef: reply-27
    answer: 甲组可以，乙组待定。
    remaining: 是否同时开放乙组？`
const member = (text, previous, relative = path, mapping = options) => decisions.extractDecisionMember(
  typeof text === 'string' ? text : JSON.stringify(text), decisions.parseMapping(mapping), relative, previous)

test('a cross-month partial answer preserves the original path, exact file proof, intake and remaining question', () => {
  const { row, links, diverged } = member(sample)
  assert.equal(diverged, false)
  assert.deepEqual(links, { id: 'DEC-20261228-0001', intake: ['B07/D20@a2/request-1', 'B08/D03@a1/request-2'], dependsOn: [], supersedes: [] })
  assert.equal(row.source, options.source + '/' + path)
  assert.equal(row.revision, 1)
  assert.equal(row.documentRevision, 3)
  assert.equal(row.documentHash, createHash('sha256').update(sample).digest('hex'))
  assert.ok(!Object.hasOwn(row, 'firstSeen'))
  assert.equal(row.value.status, 'partial')
  assert.equal(row.value.pending, true)
  assert.equal(row.value.result.excluded, '是否同时开放乙组？')
  assert.match(row.value.context, /甲组已完成培训，乙组尚未完成。.*避免尚未培训的人员误操作。/s)
})

test('intake has one owner and each directed relation resolves independently even for a deep chain', () => {
  const a = { id: 'A', intake: ['i'], dependsOn: ['B'], supersedes: [] }
  const b = { id: 'B', intake: [], dependsOn: [], supersedes: ['A'] }
  decisions.validateDecisionLinks([a, b])
  for (const change of [{ id: 'A' }, { intake: ['i'] }, { dependsOn: ['missing'] }, { supersedes: ['missing'] },
    { dependsOn: ['A'] }, { supersedes: ['B'] }]) {
    assert.throws(() => decisions.validateDecisionLinks([a, { ...b, ...change }]), invalid)
  }
  const chain = Array.from({ length: 10000 }, (_, i) => ({ ...b, id: String(i), supersedes: i ? [String(i - 1)] : [] }))
  decisions.validateDecisionLinks(chain.reverse())
  chain.at(-1).supersedes = ['9999']
  assert.throws(() => decisions.validateDecisionLinks(chain), invalid)
})

const at = '2026-12-28T14:30:25Z'
const proposal = { kind: 'proposed', ref: 'p1', at }
const question = { id: 'DEC-20261228-0001', questionRevision: 1, question: 'Launch?', addressee: 'user', events: [proposal] }
const file = { ...question, schema: 1, revision: 1, createdAt: at }

test('single documents cannot stand in for a collection or rebind a member as a list selector', () => {
  const legacy = decisions.parseMapping({ workflowId: 'old', source: 'docs/questions.yaml' })
  const list = JSON.stringify({ revision: 1, decisions: [] })
  assert.throws(() => decisions.extractDecisions(list, decisions.parseMapping(options), []), invalid)
  assert.throws(() => decisions.extractDecisionMember(JSON.stringify(file), legacy, path), invalid)
  assert.throws(() => member(list), invalid)
  const misbound = decisions.parseMapping({ ...legacy, source: path, rows: 'history' })
  assert.throws(() => decisions.extractDecisions(JSON.stringify({ ...file, history: [] }), misbound, []), invalid)
  assert.throws(() => decisions.extractDecisions(JSON.stringify({ revision: 1, decisions: [question] }), legacy, []), invalid)
  const old = { ...question, events: [{ kind: 'proposed', ref: 'p1' }] }
  const original = decisions.extractDecisions(JSON.stringify({ revision: 1, decisions: [old] }), legacy, [])
  assert.deepEqual(Object.keys(original.marks[0]).sort(), ['hash', 'key', 'length'])
  assert.equal(original.rows[0].value.pending, true)
  assert.throws(() => decisions.extractDecisions(JSON.stringify({ revision: 1, decisions: [{ ...old, recommendationReason: 'why' }] }), legacy, []), invalid)
})

test('intake and events may grow independently while a revised question must preserve each old face and answer', () => {
  const intake = [{ ref: 'origin', sourceRef: 'submitted' }]
  const start = member({ ...file, intake })
  const partial = { kind: 'partial', target: 'p1', at, sourceRef: 'reply', answer: 'Now for A', remaining: 'B?' }
  const old = { ...question, events: [proposal, partial] }
  const amended = { ...file, ...old, revision: 3, intake: [...intake, { ref: 'another', sourceRef: 'forward' }] }
  const updated = member(amended, start.mark)
  assert.equal(updated.diverged, false)
  assert.equal(updated.row.episode, start.row.episode)
  const next = { ...amended, revision: 4, history: [old], question: 'Launch B next year?', questionRevision: 2,
    events: [{ ...proposal, ref: 'p2' }] }
  const changed = member(next, updated.mark)
  assert.equal(changed.diverged, false)
  assert.notEqual(changed.row.episode, start.row.episode)
  assert.equal(changed.row.proposal.ref, 'p2')
  for (const edit of [{ intake }, { intake: amended.intake.toReversed() },
    { intake: [{ ref: 'origin', sourceRef: 'different' }, amended.intake[1]] },
    { createdAt: '2026-12-28T14:30:26Z' }, { history: [question] }, { history: [{ ...old, question: 'Other?' }] },
    { history: [{ ...old, events: [proposal, { ...partial, answer: 'Never' }] }] },
    { history: [{ ...old, events: [proposal, { ...partial, at: '2026-12-28T14:30:26Z' }] }] }]) {
    assert.equal(member({ ...next, ...edit }, updated.mark).diverged, true)
  }
  assert.equal(member(amended, changed.mark).diverged, true)
  assert.equal(member({ ...next, revision: 5, recommendationReason: 'new reason' }, changed.mark).diverged, true)
  for (const edit of [{ history: [] }, { history: [file] }, { history: [{ ...old, topics: [] }] },
    { history: [{ ...old, id: 'other' }] }, { events: [proposal] }, { questionRevision: 3 }, { revision: 1 },
    { events: [...next.events, partial] }]) assert.throws(() => member({ ...next, ...edit }), invalid)
})

test('untrusted YAML cannot hide structure, timestamps or extra fields in member data', () => {
  const raw = JSON.stringify(file)
  for (const bad of [raw + '\n---\n' + raw, '&file ' + raw, '!!map ' + raw,
    sample.replace('schema: 1', 'schema: 1\nschema: 1'), sample.replace('schema: 1', 'schema: !!int 1'),
    sample.replace('kind: proposed', 'kind: proposed, kind: proposed'), sample.replace('ref: p1', 'ref: *p1'),
    sample.replace('ref: p1', 'ref: &a p1'), sample.replace('ref: p1', 'ref: ! p1'), '```yaml\n' + sample + '\n```',
    raw + '\n#' + '界'.repeat(350000)]) assert.throws(() => member(bad), invalid, bad.slice(0, 80))
  for (const edit of [{ schema: 2 }, { pending: true }, { question: null }, { recommendationReason: 1 },
    { personalConfirmation: 'yes' }, { intake: [{ ref: 'a' }] }, { topics: [1] }, { relatesTo: [''] },
    { dependsOn: ['A', 'A'] }, { supersedes: null }, { recommendation: 'unknown' },
    { intake: [{ ref: 'a', sourceRef: 'b' }, { ref: 'a', sourceRef: 'c' }] }]) {
    assert.throws(() => member({ ...file, ...edit }), invalid)
  }
  for (const bad of [undefined, '2026-12-28T24:00:00Z', '2026-12-28T00:00:00.000Z', '2026-12-28T00:00:00+00:00',
    '2025-02-29T00:00:00Z', '2026-12-28T00:00:60Z', '0000-01-01T00:00:00Z']) {
    assert.throws(() => member({ ...file, events: [{ ...proposal, at: bad }] }), invalid)
    assert.throws(() => member({ ...file, events: [proposal, { kind: 'withdrawn', at: bad, target: 'p1', sourceRef: 'w' }] }), invalid)
  }
})

test('flat YML uses its configured aliases and the episode follows the collection rather than path or workflow', () => {
  const mapping = { ...options, collection: { ...options.collection, layout: 'flat', extension: 'yml', prefix: 'Choice' },
    fields: { id: 'number', question: 'prompt', ref: 'proposal', sourceRef: 'evidence' } }
  const number = 'Choice-20240229-9999', name = number + '.yml'
  const fixture = { schema: 1, number, createdAt: '2024-02-29T00:00:00Z', revision: 1, questionRevision: 1,
    prompt: 'Choose', addressee: 'user', events: [{ kind: 'proposed', proposal: 'p1', at }],
    intake: [{ proposal: 'intake', evidence: 'request' }], relatesTo: ['A/B @2'] }
  const result = member(fixture, undefined, name, mapping)
  assert.equal(result.row.decisionId, number)
  assert.deepEqual(result.links.intake, ['intake'])
  const changed = { ...mapping, workflowId: 'handoff', source: 'new/docs', collection: { ...mapping.collection, layout: 'monthly' } }
  assert.equal(member(fixture, result.mark, '2024-02/' + name, changed).row.episode, result.row.episode)
  const other = { ...mapping, collection: { ...mapping.collection, id: 'other' } }
  assert.notEqual(member(fixture, undefined, name, other).row.episode, result.row.episode)
  for (const wrong of ['2024-02/' + name, '../' + name, name + '.yaml', name.toLowerCase()]) {
    assert.throws(() => member(fixture, undefined, wrong, mapping), invalid)
  }
  for (const id of ['DEC-20261228-0000', 'DEC-20261228-001', 'DEC-20261228-10000', 'DEC-20261229-0001', 'D-20261228-0001']) {
    assert.throws(() => member({ ...file, id }, undefined, `2026-12/${id}.yaml`), invalid)
  }
  assert.throws(() => member(file, undefined, path.replace('2026-12/', '2027-01/')), invalid)
})

test('only an evidenced close followed by a fresh proposal reopens a member, never restoring original eligibility', () => {
  const original = { ...file, options: [{ key: 'yes', label: 'Yes' }], recommendation: 'yes',
    events: [{ ...proposal, challenge: 'a'.repeat(32) }] }
  const initial = member(original)
  assert.equal(initial.row.recommendedEligible, true)
  assert.equal(member({ ...original, personalConfirmation: true }).row.recommendedEligible, false)
  const withdraw = { kind: 'withdrawn', sourceRef: 'cancel', target: 'p1', at }
  const resolve = { kind: 'resolved', target: 'p1', at, sourceRef: 'respond', answer: 'Yes', selectedOptionKey: 'yes' }
  const reopen = { kind: 'reopened', target: 'p1', ref: 'p2', sourceRef: 'again', at }
  const update = (...events) => ({ ...original, revision: 1 + events.length, events: [...original.events, ...events] })
  for (const close of [withdraw, resolve]) {
    const closed = member(update(close), initial.mark)
    assert.equal(closed.row.value.pending, false)
    assert.equal(closed.diverged, false)
    const fresh = member(update(close, reopen), closed.mark)
    assert.equal(fresh.diverged, false)
    assert.equal(fresh.row.value.status, 'reopened')
    assert.equal(fresh.row.value.pending, true)
    assert.notEqual(fresh.row.episode, initial.row.episode)
    assert.equal(fresh.row.recommendedEligible, false)
  }
  for (const bad of [update(reopen), update(withdraw, resolve), update(resolve, { ...reopen, ref: 'p1' }),
    update(resolve, { ...reopen, sourceRef: 'respond' }), update({ ...resolve, selectedOptionKey: 'no' }),
    update({ ...withdraw, answer: 'Yes' }), update({ ...resolve, kind: 'partial', selectedOptionKey: undefined }),
    update(resolve, reopen, { ...withdraw, target: 'p1' })]) assert.throws(() => member(bad), invalid)
})

test('legacy row documents may still have ordinary schema and date metadata', () => {
  const mapping = decisions.parseMapping({ workflowId: 'legacy', source: 'docs/archive.yaml', rows: 'requests', revision: 'version' })
  const row = { ...question, events: [{ kind: 'proposed', ref: 'first' }] }
  const archive = JSON.stringify({ schema: 1, createdAt: at, version: 3, requests: [row] })
  const result = decisions.extractDecisions(archive, mapping, [])
  assert.deepEqual(result.rows.map(r => r.decisionId), [question.id])
  assert.equal(decisions.extractDecisions(archive, mapping, result.marks).diverged, false)
})

test('schema and revisions use plain positive decimal integers, not version-dependent YAML coercions', () => {
  for (const bad of [sample.replace('schema: 1', 'schema: 1.0'), sample.replace('revision: 3', 'revision: 03'),
    sample.replace('revision: 3', 'revision: 0x3'), sample.replace('questionRevision: 1', 'questionRevision: +1'),
    sample.replace('revision: 3', 'revision: 3e0'), '%YAML 1.2\n---\n' + sample,
    '%TAG !x! tag:example.org,2000:app/\n---\n' + sample]) assert.throws(() => member(bad), invalid)
})

test('a new question revision needs a new reply source even if target and text changed', () => {
  const mapping = decisions.parseMapping(options)
  const id = 'DEC-20261228-0001', at = '2026-12-28T14:30:25Z'
  const face = v => ({ id, addressee:'user', questionRevision:v, question:'Question ' + v,
    events:[{kind:'proposed', ref:'p' + v, at}, {kind:'resolved', target:'p' + v, at, answer:'Answer ' + v, sourceRef:'reply'}] })
  const member = { schema:1, revision:4, createdAt:at, history:[face(1)], ...face(2) }
  const read = () => decisions.extractDecisionMember(JSON.stringify(member), mapping, path)
  assert.throws(read, invalid)
  member.events[1].sourceRef = 'reply-2'
  assert.equal(read().row.value.pending, false)
})

test('legacy selectors ignore unrelated user and proposal metadata, even under matching field names', () => {
  const metadata = { schema: 1, createdAt: at, audience: 'user', audit: [{ kind: 'proposed' }] }
  const row = { ...question, events: [{ kind: 'proposed', ref: 'p' }] }
  const legacy = { workflowId: 'old', source: 'docs/archive.yaml' }
  const read = (doc, keys = {}) => decisions.extractDecisions(JSON.stringify(doc), decisions.parseMapping({ ...legacy, ...keys }), [])
  const archive = { ...metadata, revision: 7, decisions: [row] }
  assert.deepEqual(read(archive).rows.map(r => r.decisionId), [row.id])
  assert.deepEqual(read({ ...archive, decisions: [] }).rows, [])
  const renamed = { revision: 'version', rows: 'history', fields: { addressee: 'audience', events: 'audit' } }
  const { addressee, events, ...rest } = row
  const doc = { ...metadata, version: 8, history: [{ ...rest, audience: addressee, audit: events }] }
  assert.deepEqual(read(doc, renamed).rows.map(r => r.proposal.ref), ['p'])
  assert.deepEqual(read({ ...doc, history: [] }, renamed).rows, [])
})

test('member history cannot supply legacy rows even under renamed, colliding field selectors', () => {
  const fields = { id: 'ticket', questionRevision: 'version', question: 'prompt', addressee: 'audience',
    events: 'audit', kind: 'type', ref: 'code', history: 'previous' }
  const face = { ticket: question.id, version: 1, prompt: 'Launch?', audience: 'user',
    audit: [{ type: 'proposed', code: 'a'.repeat(32), at }] }
  const initial = { schema: 1, revision: 1, createdAt: at, ...face, previous: [], relatesTo: [] }
  const revised = { ...initial, revision: 2, version: 2, prompt: 'Change?', previous: [face],
    audit: [{ type: 'proposed', code: 'p2', at }] }
  const read = (doc, rows, aliases) => decisions.extractDecisions(JSON.stringify(doc), decisions.parseMapping({
    source: path, workflowId: 'legacy', rows, fields: aliases }), [])
  const mapping = { ...options, fields }
  const start = member(initial, undefined, path, mapping)
  assert.equal(member(revised, start.mark, path, mapping).diverged, false)
  assert.throws(() => read(initial, 'previous', {}), invalid)
  assert.throws(() => read(initial, 'relatesTo', fields), invalid)
  assert.throws(() => read(revised, 'previous', { ...fields, ref: 'at', challenge: 'code' }), invalid)
})

test('a UTF-8 BOM preserves the proposal but remains part of the exact member proof', () => {
  const plain = member(sample), withBom = member('\uFEFF' + sample, plain.mark)
  assert.deepEqual(withBom.row.value, plain.row.value)
  assert.equal(withBom.row.episode, plain.row.episode)
  assert.equal(withBom.diverged, false)
  assert.notEqual(withBom.row.documentHash, plain.row.documentHash)
  const proof = createHash('sha256').update(Buffer.from([0xef, 0xbb, 0xbf])).update(sample).digest('hex')
  assert.equal(withBom.row.documentHash, proof)
})

test('a populated legacy question list is not member history solely because of top-level metadata', () => {
  const row = { ...question, events: [{ kind: 'proposed', ref: 'first' }] }
  const archive = { ...file, decisions: [row] }
  const mapping = decisions.parseMapping({ workflowId: 'old', source: 'docs/archive.yaml' })
  const result = decisions.extractDecisions(JSON.stringify(archive), mapping, [])
  assert.deepEqual(result.rows.map(r => r.proposal.ref), ['first'])
})

test('a legacy empty list remains valid with unrelated decision metadata, including within a Markdown section', () => {
  const body = JSON.stringify({ ...file, decisions: [] })
  for (const [source,section] of [['plans/archive.yaml'],['plans/DEC-20261228-0001.md','decisions'],['plans/weekly.yml','decisions']]) {
    const legacy = decisions.parseMapping({workflowId:'old',source,...(section && { section })})
    const text = section ? ['## decisions','```yaml', body,'```'].join('\n') : body
    assert.deepEqual(decisions.extractDecisions(text,legacy,[]).rows,[])
  }
})
