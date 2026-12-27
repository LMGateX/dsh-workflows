import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

const mapping = { workflowId: 'flow', source: '.agents/worktrees/integration/plans/B07/delivery.md', batch: 'B07', section: 'delivery',
  key: ['batch', 'node'], rows: 'nodes', revision: 'revision', handles: { D01: 'legacy' },
  display: { title: 'title', stage: 'events[].kind', owner: 'events[].owner', reason: 'events[].reason' },
  occupancy: { acquire: ['claimed'], retain: ['dispatched', 'transferred', 'accepted'], release: ['return_verified'],
    idle: ['unassigned'], overlay: ['hold', 'lifted'] } }

// Write only the project input. The live tool binds it once; no host reservations,
// authored progress or model calls accompany subsequent document updates.
export async function bindDocument(root, call) {
  const file = join(root, mapping.source)
  await mkdir(dirname(file), { recursive: true })
  const events = [{ kind: 'claimed' }, { kind: 'dispatched', owner: 'Mina' },
    { kind: 'hold', reason: 'Awaiting figures' }]
  const peers = Array.from({ length: 8 }, (_, index) => ({
    node: 'D' + String(index + 3).padStart(2, '0'), title: 'Chapter ' + index,
    events: [{ kind: 'dispatched', owner: 'Editor' }, { kind: 'transferred', owner: 'Reader ' + index }],
  }))
  const nodes = [{ node: 'D01', title: 'Layout review', events },
    { node: 'D02', title: 'Index', events: [{ kind: 'unassigned' }] }, ...peers]
  const document = revision => ['## delivery', '```json', JSON.stringify({ batch: 'B07', revision, nodes }), '```'].join('\n')
  const first = document(1)
  await writeFile(file, first, { flag: 'wx' })
  const receipt = await call('workflows_window', { action: 'map', operationId: 'bind', expectedRevision: 0, mapping })
  assert.equal(receipt.appliedRevision, 1)
  assert.equal(receipt.replayed, false)
  return async change => {
    if (change === 'stale') return writeFile(file, first)
    if (change === 'accept') events.push({ kind: 'lifted' }, { kind: 'accepted' })
    else if (change === 'return') events.push({ kind: 'return_verified' })
    else assert.fail('Unknown document change')
    for (const peer of peers) peer.events.push({ kind: change === 'accept' ? 'accepted' : 'return_verified' })
    await writeFile(file, document(change === 'accept' ? 2 : 3))
  }
}
