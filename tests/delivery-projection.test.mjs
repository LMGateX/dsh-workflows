import assert from 'node:assert/strict'
import test from 'node:test'
import './fixtures/runtime-host.mjs'
const { extractDelivery, handleFor, parseDeliveryMapping } = await import('../src/controls/delivery-map-source.ts')

const states = { idle: ['waiting'], inProgress: ['drafted', 'approved'], completed: ['archived'], transfer: ['reassigned'],
  hold: ['stop'], lift: ['resume'], label: ['rename'], ignore: ['note'] }
const projection = { batch: 'catalog.name', groups: 'log.releases', publication: 'version', items: 'body.changes',
  sequence: 'index', node: 'book.key', stage: 'action', id: 'ref', target: 'undo', title: 'book.title', owner: 'editor', reason: 'why', states }
const mapping = { workflowId: 'books', batch: 'spring', source: 'books/log.yaml', projection }
const checkout = { branch: 'feature/目录-2', read: 'working-tree' }
const invalid = { code: 'invalid-input' }

test('a grouped declaration round-trips without a mode or a separate handle table', () => {
  const parsed = parseDeliveryMapping({ ...mapping, checkout })
  assert.deepEqual(parseDeliveryMapping(parsed), { ...mapping, section: 'root', checkout })
  assert.equal(handleFor(parsed, 'A'), 'spring/A')
})

test('a grouped declaration rejects ambiguous selectors, vocabulary and mixed formats', () => {
  for (const patch of [{ groups: 'list[].entries' }, { node: 'book.__proto__.id' }, { stage: 'book..phase' },
    { id: 'action' }, { target: 'ref' }, { publication: 'body.changes' }, { node: 'book' },
    { states: {} }, { states: { ...states, transfer: ['drafted'] } }, { states: { ...states, hold: [] } },
    { states: { ...states, allowed: ['other'] } }, { states: { lift: ['resume'] } }, { script: 'ignored' }]) {
    assert.throws(() => parseDeliveryMapping({ ...mapping, projection: { ...projection, ...patch } }), invalid, JSON.stringify(patch))
  }
  for (const patch of [{ mode: 'control' }, { mode: 'projection' }, { rows: 'events' }, { handles: {} },
    { source: 'log.md' }, { section: 'progress' }]) assert.throws(() => parseDeliveryMapping({ ...mapping, ...patch }), invalid)
})

test('checkout validates a local branch for ordinary and grouped mappings only', () => {
  const source = '.agents/worktrees/release/books.json'
  const rows = { ...mapping, source, rows: 'books', key: ['set', 'index'], display: { stage: 'phase' }, occupancy: { idle: ['draft'] } }
  delete rows.projection
  const control = { mode: 'control', workflowId: 'books', batch: 'spring', source: 'books.yaml' }
  for (const input of [rows, { ...mapping, source }]) {
    for (const read of ['git', 'working-tree']) {
      const at = { ...checkout, read }
      assert.deepEqual(parseDeliveryMapping({ ...input, checkout: at }).checkout, at)
    }
    for (const branch of ['HEAD', '@', '-f', 'a..b', 'refs/heads/x', 'a//b', 'two words', 'x\\y', 'x^', 'x.', 'a/.b', 'a.lock/b'])
      assert.throws(() => parseDeliveryMapping({ ...input, checkout: { ...checkout, branch } }), invalid, branch)
    for (const at of [null, { branch: 'main' }, { ...checkout, read: 'head' }, { ...checkout, path: 'x' }])
      assert.throws(() => parseDeliveryMapping({ ...input, checkout: at }), invalid)
  }
  assert.throws(() => parseDeliveryMapping({ ...control, source }), invalid)
  assert.throws(() => parseDeliveryMapping({ ...control, checkout }), invalid)
})

const event = (index, key, action, other = {}) => ({ index, book: { key }, ref: 'log:' + index, action, ...other })
const group = (version, ...changes) => ({ version, body: { changes } })
const journal = (...releases) => ({ catalog: { name: 'spring' }, log: { releases } })
const view = (...releases) => extractDelivery(JSON.stringify(journal(...releases)), parseDeliveryMapping(mapping))
const rename = (index, key, title) => event(index, key, 'rename', { book: { key, title } })

test('replay orders publications and their items before folding titles, stages and transfers by stable key', () => {
  const result = view(
    group(2, event(6, 'A', 'reassigned', { editor: 'Sam' }), event(5, 'B', 'archived'), event(7, 'A', 'note', { editor: 'not an owner' })),
    group(1, event(2, 'B', 'waiting'), event(3, 'A', 'approved'), event(1, 'A', 'drafted', { editor: 'Alex' }), event(4, 'C', 'waiting')),
    group(3, rename(9, 'A', 'Second'), rename(8, 'A', 'First'), event(10, 'A', 'reassigned', { by: 'Clerk' })),
  )
  assert.equal(result.revision, 3)
  assert.deepEqual(result.rows.map(row => [row.localTicketId, row.stage, row.status, row.title, row.owner]), [
    ['spring/A', 'approved', 'inProgress', 'Second', 'Sam'], ['spring/B', 'archived', 'completed', null, null],
    ['spring/C', 'waiting', 'idle', null, null],
  ])
  assert.deepEqual(result.progress, { inProgress: 1, blocked: 0, completed: 1 })
})

test('lifting one pause preserves another, then restores only the last known base stage', () => {
  const initial = group(1, rename(1, 'A', 'Reference'), event(2, 'B', 'drafted'),
    event(3, 'A', 'stop', { why: 'Wait' }), event(4, 'A', 'stop', { why: 'Frozen' }), event(5, 'B', 'stop'))
  const lift = group(2, event(6, 'A', 'resume', { undo: 'log:3' }), event(7, 'B', 'resume', { undo: 'log:5' }))
  const partial = view(initial, lift)
  assert.deepEqual(partial.rows.map(row => [row.status, row.reason]), [['blocked', '[log:4] Frozen'], ['inProgress', null]])
  assert.deepEqual(partial.progress, { completed: 0, inProgress: 1, blocked: 1 })
  const restored = view(initial, lift, group(3, event(8, 'A', 'resume', { undo: 'log:4' })))
  assert.deepEqual(restored.rows.map(row => [row.status, row.title, row.stage, row.reason]), [
    ['reference', 'Reference', 'resume', null], ['inProgress', null, 'drafted', null],
  ])
  assert.equal(restored.progress, null)
})

test('a missing publication, event, identity or pause target invalidates the entire observation', () => {
  const first = event(1, 'A', 'stop'), second = event(2, 'B', 'note')
  for (const groups of [
    [group(2, first)], [group(1)], [group(1, first), group(1, second)], [group(1, second), group(2, first)],
    [group(1, first), group(2, event(3, 'B', 'note'))], [group(1, first, { ...second, index: 1 })],
    [group(1, first), group(2, { ...second, ref: 'log:1' })], [group(1, first, { ...second, ref: null })],
    [group(1, first, { ...second, action: 'unknown' })], [group(1, first, { ...second, book: {} })],
    [group(1, first, event(2, 'B', 'resume', { undo: 'log:1' }))], [group(1, first, event(2, 'A', 'resume'))],
    [group(1, first, event(2, 'A', 'resume', { undo: 'log:1' }), event(3, 'A', 'resume', { undo: 'log:1' }))],
    [group(1, first, event(2, 'A', 'archived'))], [group(1, event(1, 'A', 'archived'), event(2, 'A', 'stop'))],
    [group(1, rename(1, 'A', 'line\nbreak'))], [group(1, rename(1, 'A', 'x'.repeat(513)))],
  ]) assert.throws(() => view(...groups), invalid, JSON.stringify(groups))
})

test('legacy bindings keep the stricter publication order, exact ids and reference-only interpretation', () => {
  const old = parseDeliveryMapping({ mode: 'control', workflowId: 'books', batch: 'spring', source: 'journal.yaml' })
  const start = { published_in: 1, items: [
    { seq: 1, id: 'P:1', node: 'a', kind: 'claimed', owner: 'Not projected' },
    { seq: 2, id: 'P:2', node: 'b', kind: 'hold' },
  ] }
  const next = { published_in: 2, items: [
    { seq: 3, id: 'P:3', node: 'a', kind: 'hold', reason: 'Check' },
    { seq: 4, id: 'P:4', node: 'b', kind: 'display', label: 'Book' },
  ] }
  const legacy = events => extractDelivery(JSON.stringify({ schema: 'delivery-reference/1', source: 'P', role: 'P', plan: 'spring', events }), old)
  const result = legacy([next, start])
  assert.deepEqual([result.progress, result.revision], [null, 2])
  assert.deepEqual(result.rows.map(row => [row.status, row.stage, row.title, row.owner, row.reason]), [
    ['reference', 'claimed', null, null, '[P:3] Check'], ['reference', 'hold', 'Book', null, '[P:2] —'],
  ])
  for (const events of [[], [start, next], [{ ...start, items: start.items.toReversed() }],
    [{ ...start, items: [{ ...start.items[0], id: 'custom' }] }], [{ ...start, items: [{ ...start.items[0], kind: 'accepted' }] }]])
    assert.throws(() => legacy(events), invalid)
})

test('an explicitly empty stream is readable; JSON rejects YAML syntax and duplicate keys', () => {
  const json = parseDeliveryMapping({ ...mapping, source: 'books.json' })
  const body = JSON.stringify(journal())
  const empty = extractDelivery(body, json)
  assert.deepEqual([empty.rows, empty.progress, empty.revision], [[], { completed: 0, inProgress: 0, blocked: 0 }, 0])
  for (const text of [body + '\n# comment', body.replace('[]', '[],"releases":[]'), '{}', body.replace('spring', 'winter')])
    assert.throws(() => extractDelivery(text, json), invalid, text)
  const markdown = parseDeliveryMapping({ ...mapping, source: 'books.md', section: 'log' })
  const block = ['## log', '```json', body, '```'].join('\n')
  assert.deepEqual(extractDelivery(block, markdown), empty)
  assert.throws(() => extractDelivery(block + '\n' + block, markdown), invalid)
})

test('a single log distinguishes visible holds from unknown titles; only explicit stages give full coverage', () => {
  const titles = Array.from({ length: 112 }, (_, i) => rename(i + 1, 'book-' + i, 'Draft'))
  const references = group(1, ...titles, event(113, 'book-0', 'stop'), event(114, 'book-1', 'stop'),
    event(115, 'book-2', 'stop', { why: 'A' }), event(116, 'book-2', 'stop', { why: 'B' }))
  const only = view(references)
  assert.equal(only.progress, null)
  assert.equal(only.rows.length, 112)
  assert.equal(only.rows.filter(row => row.status === 'reference').length, 109)
  assert.deepEqual(only.rows.filter(row => row.status === 'blocked').map(row => row.node), ['book-0', 'book-1', 'book-2'])
  assert.equal(only.rows[2].reason, '[log:115] A · [log:116] B')
  const phases = [...Array(3).fill('drafted'), ...Array(65).fill('archived'), ...Array(41).fill('waiting'), 'approved', 'approved', 'drafted']
  const full = view(references, group(2, ...phases.map((action, i) => event(i + 117, 'book-' + i, action))))
  assert.deepEqual(full.progress, { completed: 65, inProgress: 3, blocked: 3 })
  assert.equal(full.rows.filter(row => row.status === 'idle').length, 41)
  assert.equal(full.rows.at(-1).status, 'inProgress')
})

test('a transfer by itself does not invent a base stage or infer an owner from an actor', () => {
  const result = view(group(1, event(1, 'A', 'reassigned', { actor: 'desk' }), event(2, 'B', 'reassigned', { editor: 'Lin' })))
  assert.deepEqual(result.rows.map(row => [row.status, row.owner]), [['reference', null], ['reference', 'Lin']])
  assert.equal(result.progress, null)
})

test('an invalid or excessively large grouped source cannot produce a partial projection', () => {
  const parsed = parseDeliveryMapping(mapping)
  const yaml = 'catalog: { name: spring }\nlog: { releases: [] }\n'
  assert.equal(extractDelivery(yaml, parsed).rows.length, 0)
  for (const suffix of ['---\n{}', 'extra: &a A\nother: *a', '#' + 'x'.repeat(1024 * 1024)])
    assert.throws(() => extractDelivery(yaml + suffix, parsed), invalid)
  const items = Array.from({ length: 513 }, (_, i) => event(i + 1, 'book-' + i, 'waiting'))
  assert.throws(() => view(group(1, ...items)), invalid)
})
