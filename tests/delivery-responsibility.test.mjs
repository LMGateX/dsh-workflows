import assert from 'node:assert/strict'
import test from 'node:test'
import legacy from './delivery-store-legacy.json' with { type: 'json' }
import './fixtures/runtime-host.mjs'

const { validateResponsibilities: valid } = await import('../src/controls/delivery-responsibility.ts')

// Untrusted prior records are still validated before any inbox read or update.
function evidence() {
  const state = structuredClone(legacy.responsibility)
  const [link] = state.links
  link.epoch = 'delegation'
  link.taskSource = 'a'.repeat(64)
  const data = { exceptionId: 'e', exceptionRevision: 1, scopeRef: 'a', basisRef: 'b', at: 100 }
  link.proposals = [
    { ...data, revision: 1, action: 'propose', authorRef: 'worker', proposalRef: 'ref', roleNeed: 'reviewer',
      returnWhen: { kind: 'result', ref: 'r' }, recheckRef: 'check' },
    { ...data, revision: 2, action: 'decide', authorRef: 'lead', decision: 'approve', conditionRef: 'ok' },
  ]
  return state
}

test('reopening accepts real revisions only, not injected fields, getters, holes or orphan handoffs', () => {
  const state = evidence()
  const [row] = state.links
  row.closed.action = 'supersede'
  state.links.push({ ...structuredClone(row), revision: 2, closed: { action: 'end', authorRef: 'lead', at: 101 } })
  const copy = () => JSON.parse(JSON.stringify(state))
  assert.equal(valid(copy()), true)
  for (const corrupt of [s => s.links[1].revision++, s => s.links.pop(), s => delete s.links[0],
    s => { s.links[0].payload = 'injected' }, s => { s.links[1].role = 'reviewer' },
    s => Object.defineProperty(s.links[0], 'slot', { get() { throw Error('read') } })]) {
    const bad = copy(); corrupt(bad); assert.equal(valid(bad), false)
  }
})

test('persisted data rejects invented duplicate revisions and unmarked contradictory run times', () => {
  const state = evidence()
  state.runs.push({ memberRef: 'worker', runId: 'r1', start: { at: 105, observedAt: 106, linkIndex: 0 }, end: { at: 110, observedAt: 120 } })
  assert.equal(valid(state), true)
  const copy = structuredClone(state)
  copy.links[0].reports.push({ ...copy.links[0].reports[0], revision: 2, at: 200 })
  assert.equal(valid(copy), false)
  state.runs[0].end.at = 103
  assert.equal(valid(state), false)
})

test('reopen rejects forged lead evidence, unsupported schemas and broken proposal chains', () => {
  const state = evidence()
  assert.equal(valid(state, 2, 'lead'), true)
  assert.equal(valid(state, 3, 'lead'), false)
  for (const corrupt of [events => { events[0].authorRef = 'lead' }, events => { events[1].scopeRef = 'more' },
    events => { events[1].revision++ }, events => { events[1].exceptionRevision++ }, events => events.shift(),
    events => { events[1].authorRef = 'worker' }, events => { events[0].visible = true }]) {
    const copy = structuredClone(state); corrupt(copy.links[0].proposals); assert.equal(valid(copy, 2, 'lead'), false)
  }
  const row = state.links[0].reports[0]
  row.producerRef = 'supplier'
  row.returnWhen = { kind: 'result', ref: 'proof' }
  row.start = { slot: 'build', revision: 1, runId: 'p', eventRef: 'started' }
  assert.equal(valid(state, 2, 'lead'), true)
  row.authorRef = 'worker'
  assert.equal(valid(state, 2, 'lead'), false)
})
