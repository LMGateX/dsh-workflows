import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

export const mapping = { workflowId: 'flow', source: '.agents/worktrees/integration/plans/B07/delivery.md', batch: 'B07', section: 'delivery',
  key: ['batch', 'node'], rows: 'nodes', revision: 'revision', handles: { D01: 'legacy' },
  display: { title: 'title', stage: 'events[].kind', owner: 'events[].owner', reason: 'events[].reason' },
  pause: { start: ['hold'], end: ['lifted'], target: 'target' },
  occupancy: { acquire: ['claimed'], retain: ['dispatched', 'transferred', 'accepted'], release: ['return_verified'],
    idle: ['unassigned'], overlay: ['hold', 'lifted'] } }

// A real linked checkout, not a directory named after a branch. The journal
// is untracked; falling back to HEAD or following its links cannot succeed.
const checkout = '.agents/worktrees/editorial'
function groupedSource() {
  const items = []
  function event(node, kind, attrs) {
    const seq = items.length + 1
    items.push({ seq, id: `P:${seq}`, node: `D${node}`, kind, ...attrs })
  }
  for (let n = 1; n <= 112; n++) event(n, 'display', { label: `Chapter ${n}` })
  event(15, 'hold', { reason: 'Missing title' })
  event(36, 'hold', { reason: 'Missing index' })
  event(61, 'hold', { reason: 'Missing figures' })
  event(61, 'hold', { reason: 'Missing captions' })
  return JSON.stringify({ schema: 'delivery-reference/1', source: 'P', role: 'P', plan: 'B08',
    legacy: 'unavailable.md', locations: ['unavailable.yaml'], events: [{ published_in: 1, items }] })
}

export async function writeGroupedLog(root) {
  await mkdir(root)
  const git = (...args) => execFileSync('git', args, { cwd: root, timeout: 5000 })
  git('init', '--quiet', '-b', 'main')
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--quiet', '--allow-empty', '-m', 'Start')
  git('worktree', 'add', '--quiet', '-b', 'editorial', checkout, 'HEAD')
  await writeFile(join(root, checkout, 'control.yaml'), groupedSource(), { flag: 'wx' })
}

export async function checkGroupedLog(root) {
  const dir = join(root, checkout)
  assert.deepEqual((await readdir(dir)).sort(), ['.git', 'control.yaml'])
  assert.equal(await readFile(join(dir, 'control.yaml'), 'utf8'), groupedSource())
  return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, timeout: 5000, encoding: 'utf8' }).trim()
}

// The project writer supplies only the original. Binding is a separate user action.
export async function writeDocument(root, source = mapping.source) {
  const file = join(root, source)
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
export async function bindArticles(agent, map, { workflowId = 'articles', crossBatch = false, count = 7 } = {}) {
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
  batches.push({ batch: 'C09', nodes, handles })
  for (const [expectedRevision, { batch, nodes, handles }] of batches.entries()) {
    const source = `plans/${batch}/delivery.md`
    const file = join(root, source)
    const document = { batch, revision: 1, nodes: nodes.map(node => ({ node, title: 'Chapter ' + node, stage: 'claimed' })) }
    const original = ['## delivery', '```json', JSON.stringify(document), '```'].join('\n')
    await mkdir(dirname(file), { recursive: true })
    try { await writeFile(file, original, { flag: 'wx' }) } catch (error) {
      if (error.code !== 'EEXIST') throw error
      assert.equal(await readFile(file, 'utf8'), original)
    }
    const receipt = await map({ kind: 'delivery', action: 'map', operationId: 'bind-' + batch, expectedRevision,
      mapping: { workflowId, source, batch, section: 'delivery', key: ['batch', 'node'], rows: 'nodes',
        display: { stage: 'stage', title: 'title' }, occupancy: { acquire: ['claimed'] }, ...(handles && { handles }) } })
    assert.equal(receipt.appliedRevision, expectedRevision + 1)
    assert.equal(receipt.replayed, false)
    assert.equal(await readFile(file, 'utf8'), original)
  }
}

export const decisionMapping = { workflowId: 'articles', source: 'plans/editorial.md', section: 'decisions', rows: 'decisions' }

// JSON is a YAML flow document. Keep the exact text to detect any write by the panel.
export async function writeDecisions(root, question) {
  const file = join(root, decisionMapping.source)
  await mkdir(dirname(file), { recursive: true })
  const proposed = (id, value) => ({ id, questionRevision: 1, addressee: 'user', ...value,
    events: [{ kind: 'proposed', ref: 'p-' + id }] })
  const first = proposed('publication', question)
  const decisions = [first]
  let revision = 1
  const document = () => ['## decisions', '```yaml', JSON.stringify({ revision, decisions }), '```'].join('\n')
  await writeFile(file, document(), { flag: 'wx' })
  return async change => {
    assert.equal(await readFile(file, 'utf8'), document())
    if (change === 'check') return
    if (change.challenge) decisions.push({ ...proposed('index', { question: '是否重排索引？', context: '索引已过期。',
      options: [{ key: 'A', label: '重排' }, { key: 'B', label: '保留' }], recommendation: 'A', impact: '增加一页' }),
      events: [{ kind: 'proposed', ref: 'p-index', challenge: change.challenge }] })
    else if (change === 'add') decisions.push(proposed('index', { question: '是否重排索引？', context: '索引已过期。',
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
