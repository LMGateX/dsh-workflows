import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseWindowDocument } from '../lib/controls/windows.js'
import { parseRuntimeDocument } from '../lib/controls/runtime-state.js'
import { parseHistoryDocument } from '../lib/controls/history.js'
import { historyRows, runtimeBindings, windowCheckpoint, windowTickets } from './fixtures/parser-work-fixtures.mjs'

// Same deterministic scan counter and dimensions as the released-storage audit.
// Patch only during the synchronous public parser call, never across an await.
function countWork(parse, fixture) {
  const methods = ['find', 'some', 'findIndex', 'filter'].map(key => [key, Array.prototype[key]])
  const jsonParse = JSON.parse
  const fingerprints = new Set([...(fixture.operations ?? []), ...(fixture.retainedOperations ?? [])].map(op => op.fingerprint))
  let visited = 0, bodies = 0
  try {
    for (const [key, method] of methods) Array.prototype[key] = function (visit, receiver) {
      return method.call(this, (...args) => { visited++; return visit.apply(receiver, args) })
    }
    JSON.parse = function (text, ...args) {
      if (fingerprints.has(text)) bodies++
      return jsonParse(text, ...args)
    }
    const result = parse(fixture)
    assert.equal(result.revision, fixture.revision)
    return { visited, bodies }
  } finally {
    for (const [key, method] of methods) Array.prototype[key] = method
    JSON.parse = jsonParse
  }
}

const sizes = [256, 512, 1024]
function assertLinear(counts) {
  assert(counts.slice(1).every((count, i) => count <= 2.6 * Math.max(1, counts[i])),
    `candidate checks must grow at most 2.6× per doubling; got ${counts.join(" → ")}`)
}

for (const [version, make] of [[1, n => windowTickets(0, n)], [2, windowCheckpoint]]) {
  test(`window V${version} parser scales across the audited ticket sizes`, t => {
    const results = sizes.map(n => countWork(parseWindowDocument, make(n)))
    t.diagnostic(`candidate checks: ${results.map(r => r.visited).join(" → ")}; fingerprint decodes: ${results.map(r => r.bodies).join(" → ")}`)
    assertLinear(results.map(r => r.visited))
    assert.deepEqual(results.map(r => r.bodies), sizes)
  })
}

test('runtime binding parser scales and accepts an independent execution without relaxing the exact identity join', t => {
  const counts = sizes.map(n => countWork(parseRuntimeDocument, runtimeBindings(n)).visited)
  t.diagnostic(`candidate checks: ${counts.join(" → ")}`)
  assertLinear(counts)
  const independent = runtimeBindings(2)
  independent.assignments.pop()
  assert.equal(parseRuntimeDocument(independent).bindings.length, 2)
  for (const field of ['parentSessionId', 'instrumentInstanceId']) {
    const bad = runtimeBindings(2)
    bad.bindings[1][field] = 'other'
    assert.throws(() => parseRuntimeDocument(bad), { code: 'invalid-state' })
  }
  const duplicate = runtimeBindings(2)
  duplicate.assignments[1].sessionId = duplicate.assignments[0].sessionId
  assert.throws(() => parseRuntimeDocument(duplicate), { code: 'invalid-state' })
})

test('history context join scales without accepting dangling metadata', t => {
  const counts = sizes.map(n => countWork(parseHistoryDocument, historyRows(n, { contexts: true })).visited)
  t.diagnostic(`candidate checks: ${counts.join(" → ")}`)
  assertLinear(counts)
  const missingContext = historyRows(2, { contexts: true })
  missingContext.contexts[1].recordId = 'unrecorded'
  assert.throws(() => parseHistoryDocument(missingContext), { code: 'invalid-state' })
})

test('history suppression join scales without accepting dangling or inaccurate cutoffs', t => {
  const counts = sizes.map(n => countWork(parseHistoryDocument, historyRows(n, { purged: true })).visited)
  t.diagnostic(`candidate checks: ${counts.join(" → ")}`)
  assertLinear(counts)
  for (const change of [
    d => d.suppression.pop(),
    d => d.suppression[0].throughVersion++,
    d => d.suppression[0].throughVersion--,
    d => d.suppression[0].sourceDomain = 'wrong-domain',
    d => d.suppression.push(d.suppression[0]),
  ]) {
    const bad = historyRows(2, { purged: true })
    change(bad)
    assert.throws(() => parseHistoryDocument(bad), { code: 'invalid-state' })
  }
})
