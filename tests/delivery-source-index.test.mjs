import assert from 'node:assert/strict'
import test from 'node:test'
import { ComputePool, roomy } from './fixtures/compiled-compute.mjs'
import { setImmediate } from 'node:timers/promises'
import './fixtures/runtime-host.mjs'
const { project, InboxCache } = await import('../src/controls/delivery-inbox-source.ts')

function fixture(end, extra = {}) {
  const events = Array.from({ length: end }, (_, seq) => ({ seq, type: 'step/end' }))
  const source = { identity: 'owner', stamp: 'grant', startSeq: 0, inheritedEventCount: 0, end,
    members: new Set(['child']), cache: new InboxCache(), readEvents: (from, to) => events.slice(from, to), ...extra }
  return { source, events }
}

test('a large scan without a worker yields to revocation and leaves the cache cold', async () => {
  let valid = true
  const { source, events } = fixture(65536, { valid: () => valid })
  const revoke = setImmediate().then(() => { valid = false })
  await assert.rejects(project(source), /source-unavailable/)
  await revoke
  valid = true
  events[0] = null
  await assert.rejects(project(source), /source-unavailable/)
})

test('cold indexing only visits mailbox payloads, keeping gaps across unrelated events', async () => {
  const { source, events } = fixture(32768, { closed: true, intervals: [{ from: 0, end: 2 }, { from: 3, end: 32768 }] })
  const message = { id: 'msg', role: 'user', content: [{ type: 'text', text: 'message' }],
    source: { kind: 'agent-message', form: 'relay', senderSessionId: 'child' } }
  events[0] = { seq: 0, type: 'subagent/catalog', data: { childId: 'child', childCreatedAt: 1, mode: 'continuable' } }
  events[1] = { seq: 1, type: 'agent/inbox/spliced', data: { target: 'next-step', start: 0, inserted: [message] } }
  for (let i = 2; i < source.end; i++) {
    events[i] = { seq: i, type: 'step/end', get data() { assert.fail('unrelated payload') } }
  }
  events[32767] = { seq: 32767, type: 'user/message', surfaceOp: 'append', data: message }
  const cut = await project(source)
  assert.deepEqual([cut.gap, cut.phases.uncommitted, cut.rows.map(row => row.messageId)], [true, 0, ['msg']])
})

test('parallel cold scans preserve queue, interruption and version evidence across batch cuts', async t => {
  const pool = new ComputePool({ probe: roomy })
  t.after(() => pool.dispose())
  const { source, events } = fixture(131072, { takeover: [{ from: 0, end: null }] })
  const message = { id: 'a', role: 'user', content: [{ type: 'text', text: 'handoff' }],
    source: { kind: 'agent-message', form: 'relay', senderSessionId: 'child' } }
  const splice = (seq, inserted, removedCount = 0) => ({ seq, type: 'agent/inbox/spliced',
    data: { target: 'next-step', start: 0, inserted, removedCount } })
  events[0] = { seq: 0, type: 'subagent/catalog', data: { childId: 'child', childCreatedAt: 1, mode: 'continuable' } }
  events[1] = splice(1, [message])
  events[65534] = splice(65534, [], 1)
  events[65535] = { seq: 65535, type: 'step/start' }
  events[65536] = { seq: 65536, type: 'turn/end', data: { reason: { kind: 'interrupted' } } }
  events[65537] = { seq: 65537, type: 'turn/end' }
  events[65538] = { seq: 65538, type: 'turn/end' }
  const lanes = Array.from({ length: 8 }, (_, i) => ({ ...source, identity: `owner-${i}` }))
  async function measure(compute) {
    const cpu = process.threadCpuUsage(), total = process.cpuUsage(), start = performance.now()
    let tick = start, maxLate = 0
    const sample = () => { const now = performance.now(); maxLate = Math.max(maxLate, now - tick - 4); tick = now }
    const timer = setInterval(sample, 4)
    try {
      const cuts = await Promise.all(lanes.map(lane => project({ ...lane, compute, cache: new InboxCache() })))
      sample()
      const elapsed = performance.now() - start, main = process.threadCpuUsage(cpu), all = process.cpuUsage(total)
      t.diagnostic(JSON.stringify({ mode: compute ? 'pool' : 'local', elapsed, maxLate, mainUs: main.user + main.system,
        totalUs: all.user + all.system, stats: compute?.stats() }))
      return cuts
    } finally { clearInterval(timer) }
  }
  const local = await measure()
  for (const { rows, phases, gap } of local) {
    assert.deepEqual([rows.map(r => [r.messageId, r.arrivalSeq, r.delivery]), phases.entered, phases.uncommitted, gap],
      [[['a', 1, 'uncertain']], 1, 0, false])
  }
  assert.deepEqual(await measure(pool), local)
  const { completed, workerCpuUs, bytesIn, bytesOut } = pool.stats()
  assert.ok(completed > 0 && workerCpuUs > 0 && bytesIn === source.end * lanes.length && bytesOut < 1024)
  assert.deepEqual(await measure(pool), local)
  assert.deepEqual(await measure(), local)
  if (process.env.WORKFLOWS_COMPUTE_BENCH === '1') {
    await pool.dispose()
    const adaptive = new ComputePool()
    t.after(() => adaptive.dispose())
    t.diagnostic('production headroom; local fallback permitted')
    assert.deepEqual(await measure(adaptive), local)
  }
})

test('low headroom falls back to bounded replay, but disposal never authorizes a replay', async t => {
  const compute = new ComputePool({ probe: () => ({ parallelism: 2, idle: 1, quota: 2, bytes: 0 }) })
  t.after(() => compute.dispose())
  const { source, events } = fixture(32768, { compute })
  events[0] = { seq: 0, type: 'subagent/catalog', data: { childId: 'child', childCreatedAt: 1, mode: 'continuable' } }
  events[1] = { seq: 1, type: 'user/message', surfaceOp: 'append', data: { id: 'ok', role: 'user',
    source: { kind: 'agent-message', form: 'relay', senderSessionId: 'child' } } }
  const { rows, gap } = await project(source)
  assert.deepEqual([compute.stats().workers, gap, rows.map(row => row.messageId)], [0, false, ['ok']])
  await compute.dispose()
  await assert.rejects(project({ ...source, cache: new InboxCache() }), /source-unavailable/)
})
