import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

const mapping = { workflowId: 'flow', source: '.agents/worktrees/integration/plans/B07/delivery.md', batch: 'B07', section: 'delivery',
  key: ['batch', 'node'], rows: 'nodes', revision: 'revision', handles: { D01: 'legacy' },
  display: { title: 'title', stage: 'events[].kind', owner: 'events[].owner', reason: 'events[].reason' },
  pause: { start: ['hold'], end: ['lifted'], target: 'target' },
  occupancy: { acquire: ['claimed'], retain: ['dispatched', 'transferred', 'accepted'], release: ['return_verified'],
    idle: ['unassigned'], overlay: ['hold', 'lifted'] } }

// Write only the project input. The live tool binds it once; no host reservations,
// authored progress or model calls accompany subsequent document updates.
export async function bindDocument(root, call) {
  const file = join(root, mapping.source)
  await mkdir(dirname(file), { recursive: true })
  const events = [{ kind: 'claimed' }, { kind: 'dispatched', owner: 'Mina' },
    { kind: 'hold', ref: 'A', reason: 'Awaiting cover' }, { kind: 'hold', ref: 'B', reason: 'Awaiting figures' },
    { kind: 'lifted', target: 'A' }]
  const peers = Array.from({ length: 8 }, (_, index) => ({
    node: 'D' + String(index + 3).padStart(2, '0'), title: 'Chapter ' + index,
    events: [{ kind: 'claimed' }, { kind: 'dispatched', owner: 'Editor' }, { kind: 'transferred', owner: 'Reader ' + index }],
  }))
  const nodes = [{ node: 'D01', title: 'Layout review', events },
    { node: 'D02', title: 'Index', events: [{ kind: 'unassigned' }] }, ...peers]
  const document = revision => ['## delivery', '```json', JSON.stringify({ batch: 'B07', revision, nodes }), '```'].join('\n')
  const first = document(1)
  await writeFile(file, first, { flag: 'wx' })
  await bind(call, mapping)
  let revision = 1
  return async change => {
    assert.equal(await readFile(file, 'utf8'), document(revision))
    if (change === 'stale') return writeFile(file, first)
    if (change === 'extend') {
      nodes[0].title = 'Final layout'
      nodes.push({ node: 'D11', title: 'Addendum', events: [{ kind: 'claimed' }] })
      return writeFile(file, document(++revision))
    }
    if (change === 'accept') events.push({ kind: 'lifted', target: 'B' }, { kind: 'accepted' })
    else if (change === 'return') events.push({ kind: 'return_verified' })
    else assert.fail('Unknown document change')
    for (const peer of peers) peer.events.push({ kind: change === 'accept' ? 'accepted' : 'return_verified' })
    await writeFile(file, document(++revision))
  }
}

// The same project may be bound by two independent leads (Standard and PTC).
// Supply the original once and reject changes instead of silently resetting it.
export async function bindArticles(agent, call, { workflowId = 'articles', crossBatch = false, count = 7 } = {}) {
  const root = agent.session.header.cwd
  assert.equal(root, join(process.cwd(), 'project'))
  const batches = []
  if (crossBatch) {
    for (const batch of ['B07', 'B08']) batches.push({ batch, nodes: ['D20'] })
  }
  const first = crossBatch ? 3 : 1
  const nodes = Array.from({ length: count - first + 1 }, (_, i) => 'D0' + (first + i))
  // Default batch/node identities and selected explicit aliases share the same source.
  const handles = crossBatch ? { D03: workflowId === 'flow' ? 'X91/../private' : 'chapter-3',
    D04: 'chapter-4', D07: 'chapter-7' } : undefined
  const chapters = { batch: 'C09', nodes, handles }
  batches.push(chapters)
  async function map({ batch, nodes, handles }, expectedRevision, source, operationId) {
    const file = join(root, source)
    const document = { batch, revision: 1, nodes: nodes.map(node => ({ node, title: 'Chapter ' + node, stage: 'claimed' })) }
    const original = ['## delivery', '```json', JSON.stringify(document), '```'].join('\n')
    await mkdir(dirname(file), { recursive: true })
    try { await writeFile(file, original, { flag: 'wx' }) } catch (error) {
      if (error.code !== 'EEXIST') throw error
      assert.equal(await readFile(file, 'utf8'), original)
    }
    const receipt = await call('workflows_mapping', { action: 'map', operationId, expectedRevision,
      mapping: { workflowId, source, batch, section: 'delivery', key: ['batch', 'node'], rows: 'nodes',
        display: { stage: 'stage', title: 'title' }, occupancy: { acquire: ['claimed'] }, ...(handles && { handles }) } })
    assert.equal(receipt.appliedRevision, expectedRevision + 1)
    assert.equal(receipt.replayed, false)
    assert.equal(await readFile(file, 'utf8'), original)
  }
  for (const [index, entry] of batches.entries()) {
    await map(entry, index, `plans/${entry.batch}/delivery.md`, 'bind-' + entry.batch)
  }
  // Keep the document, batch, aliases and revision identical; only the source path changes.
  return async () => {
    const removed = await call('workflows_mapping', { action: 'unmap', operationId: 'detach-chapters',
      batch: chapters.batch, expectedRevision: batches.length })
    assert.equal(removed.appliedRevision, batches.length + 1)
    await map(chapters, removed.appliedRevision, 'replacement/C09/delivery.md', 'replace-chapters')
  }
}

async function bind(call, mapping, kind = {}) {
  const receipt = await call('workflows_mapping', { ...kind, action: 'map', operationId: 'bind', expectedRevision: 0, mapping })
  assert.equal(receipt.appliedRevision, 1)
  assert.equal(receipt.replayed, false)
  const page = await call('workflows_mapping', { ...kind, action: 'mapped' })
  assert.equal(page.configuration, 1)
  assert.equal(page.sources.length, 1)
  assert.equal(page.sources[0].source, mapping.source)
  assert.equal(page.sources[0].status, 'current')
  assert.equal(page.next, null)
  for (const result of [receipt, page]) {
    assert.doesNotMatch(JSON.stringify(result), /"(?:rows|nodes|used|capacity|available|progress|counts|pending|stage|question|answer|events)":/)
  }
}

// JSON is a YAML flow document. Keep the exact text to detect any write by the panel.
export async function bindDecisions(root, call, question) {
  const mapping = { workflowId: 'articles', source: 'plans/editorial.md', section: 'decisions', rows: 'decisions' }
  const file = join(root, mapping.source)
  await mkdir(dirname(file), { recursive: true })
  const proposed = (id, value) => ({ id, questionRevision: 1, addressee: 'user', ...value,
    events: [{ kind: 'proposed', ref: 'p-' + id }] })
  const first = proposed('publication', question)
  const decisions = [first]
  let revision = 1
  const document = () => ['## decisions', '```yaml', JSON.stringify({ revision, decisions }), '```'].join('\n')
  await writeFile(file, document(), { flag: 'wx' })
  await bind(call, mapping, { kind: 'decisions' })
  return async change => {
    assert.equal(await readFile(file, 'utf8'), document())
    if (change === 'check') return
    if (change === 'add') decisions.push(proposed('index', { question: '是否重排索引？', context: '索引已过期。',
      options: [{ key: 'A', label: '重排' }, { key: 'B', label: '保留' }], impact: '增加一页' }))
    else if (change === 'partial') first.events.push({ kind: 'partial', target: 'p-publication',
      sourceRef: 'reply-17', answer: '目录已确认', remaining: '还需确认正文吗？' })
    else if (change === 'resolve') first.events.push({ kind: 'resolved', target: 'p-publication',
      sourceRef: 'reply-18', answer: '正文也已确认' })
    else if (change === 'duplicate') decisions.push(decisions[1])
    else assert.fail('Unknown decisions change')
    revision++
    await writeFile(file, document())
  }
}
