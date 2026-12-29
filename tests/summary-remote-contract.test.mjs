import test from 'node:test'
import assert from 'node:assert/strict'
import './fixtures/runtime-host.mjs'
const contract = await import('../src/controls/remote-contract.ts')

test('summary batches have a strict bounded request and real cancellation channel', () => {
  assert.ok(contract.REMOTE_METHODS.includes('readSummaries'))
  const endpoint = contract.REMOTE_CONTRIBUTION.descriptors.find(row => row.method === 'readSummaries')
  assert.deepEqual(endpoint.parameters.map(row => row.wire), ['request'])
  assert.equal(endpoint.cancellation.parameter, 'signal')
  const parse = value => endpoint.parameters[0].codec.create().parse(value)
  const request = { sessions: [{ sessionId: 'root' }, { sessionId: 'child', version: 'a'.repeat(64) }] }
  assert.deepEqual(parse(request), request)
  assert.ok(Object.isFrozen(parse(request).sessions))
  for (const invalid of [
    { sessions: [] }, { sessions: Array.from({ length: 33 }, (_, i) => ({ sessionId: 's' + i })) },
    { sessions: [{ sessionId: 'root' }, { sessionId: 'root' }] },
    { sessions: [{ sessionId: 'root', principalId: 'user:operator' }] },
    { sessions: [{ sessionId: 'root', version: 'untrusted-version' }] },
    { sessions: [{ sessionId: 'root' }], ownerSessionId: 'foreign' },
  ]) assert.throws(() => parse(invalid))
})

test('document mappings use a separate cancellable session channel', () => {
  const endpoint = contract.REMOTE_CONTRIBUTION.descriptors.find(row => row.method === 'documentMapping')
  assert.deepEqual(endpoint.parameters.map(row => row.wire), ['sessionId', 'request'])
  assert.equal(endpoint.cancellation.parameter, 'signal')
  assert.throws(() => endpoint.parameters[0].codec.create().parse(''))
  const parse = endpoint.parameters[1].codec.create().parse
  assert.deepEqual(parse({ kind: 'delivery', action: 'mapped' }), { kind: 'delivery', action: 'mapped' })
  assert.throws(() => parse({ action: 'map', expectedRevision: NaN }))
  assert.equal(contract.REMOTE_METHODS.includes('responsibility'), false)
})

test('delivery methods take one strict session request and a separate cancellation channel', () => {
  for (const method of ['deliverySettings', 'configureDelivery', 'inbox']) {
    const endpoint = contract.REMOTE_CONTRIBUTION.descriptors.find(row => row.method === method)
    assert.ok(endpoint, method)
    assert.deepEqual(endpoint.parameters.map(row => row.wire), ['input'])
    assert.equal(endpoint.cancellation.parameter, 'signal')
    const parse = endpoint.parameters[0].codec.create().parse
    const input = { sessionId: 'root', request: { action: 'list' } }
    assert.deepEqual(parse(input), input)
    assert.ok(Object.isFrozen(parse(input).request))
    for (const bad of [{ sessionId: 'root' }, { ...input, sessionId: '' }, { ...input, owner: true },
      { ...input, signal: {} }, { ...input, request: { bad: NaN } }]) assert.throws(() => parse(bad))
    const body = { version: 'V', blocks: ['😀\n中文'] }
    assert.deepEqual(endpoint.result.create().parse(body), body)
    assert.throws(() => endpoint.result.create().parse({ value: undefined }))
  }
})

const summary = () => ({ sessionId: 'root', caller: { kind: 'user', principalId: 'user:operator', sessionId: null },
  instance: { instrumentInstanceId: 'I', ownerSessionId: 'root', controlWorkspaceId: 'W' },
  policy: { configurationRevision: 2, controlWorkspaceId: 'W', workspaceVerified: true, extensionEnabled: true, workspaceEnabled: true, collaborationEnabled: true,
    display: { header: false, inputSummary: false, rightPanel: true, sessionList: true, timeline: true } },
  records: { businessRevision: 7, viewerRevision: 1, summary: { countingScope: 'instance', pendingUserDecisionCount: 3 } }, health: [] })
const batch = (value = summary()) => ({ rows: [{ sessionId: 'root', status: 'current', version: 'a'.repeat(64), summary: value }] })

test('independent input counts and scope keys require explicit compatible summary coverage', () => {
  const s = summary(); s.inputDecisionVisible = true
  assert.throws(() => contract.parseSessionSummaryBatch(batch(s)))
  s.policy.display.inputSummary = true; s.inputProgressScope = 'x'
  assert.throws(() => contract.parseSessionSummaryBatch(batch(s)))
  s.inputProgressScope = 'b'.repeat(64)
  assert.deepEqual(contract.parseSessionSummaryBatch(batch(s)), batch(s))
  s.records.summary.countingScope = 'assignment'
  assert.throws(() => contract.parseSessionSummaryBatch(batch(s)))
  s.records.summary.countingScope = 'instance'; s.inputDecisionVisible = false
  assert.throws(() => contract.parseSessionSummaryBatch(batch(s)))
})

test('summary results reject unbounded, foreign or full-detail fields and contradictory health', () => {
  const valid = batch(), parsed = contract.parseSessionSummaryBatch(valid)
  assert.deepEqual(parsed, valid)
  assert.ok(Object.isFrozen(parsed.rows[0].summary.records.summary))
  for (const mutate of [
    value => { value.rows.push(value.rows[0]) },
    value => { value.rows[0].summary.sessionId = 'foreign' },
    value => { value.rows[0].summary.caller = { kind: 'agent', principalId: 'agent:foreign', sessionId: 'foreign' } },
    value => { value.rows[0].summary.policy.controlWorkspaceId = 'foreign' },
    value => { value.rows[0].summary.records.history = [] },
    value => { value.rows[0].summary.records.summary.pendingUserDecisionCount = -1 },
    value => { value.rows[0].summary.records = null },
    value => { value.rows[0].summary.health = [{ scope: 'records', status: 'unknown', reason: 'failed' }] },
    value => { value.rows[0].summary.health = [{ scope: 'windows', status: 'unknown', reason: 'failed' }] },
    value => { value.rows[0].reason = 'unexpected-field' },
  ]) { const bad = structuredClone(valid); mutate(bad); assert.throws(() => contract.parseSessionSummaryBatch(bad)) }
  const unknown = summary(); unknown.records = null; unknown.health = [{ scope: 'records', status: 'unknown', reason: 'records-unavailable' }]
  assert.deepEqual(contract.parseSessionSummaryBatch(batch(unknown)), batch(unknown))
  const statuses = { rows: [{ sessionId: 'root', status: 'unchanged', version: 'b'.repeat(64) }, { sessionId: 'child', status: 'unavailable', reason: 'access-denied' }] }
  assert.deepEqual(contract.parseSessionSummaryBatch(statuses), statuses)
  assert.throws(() => contract.parseSessionSummaryBatch({ rows: Array(33).fill(statuses.rows[0]) }))
})

test('summary eligibility is explicit and silent rows have no collaboration records', () => {
  const silent = summary(); silent.policy.collaborationEnabled = false; silent.records = null
  assert.deepEqual(contract.parseSessionSummaryBatch(batch(silent)), batch(silent))
  const stale = summary(); stale.policy.collaborationEnabled = false
  assert.throws(() => contract.parseSessionSummaryBatch(batch(stale)), /coverage/)
  const legacy = summary(); delete legacy.policy.collaborationEnabled
  assert.throws(() => contract.parseSessionSummaryBatch(batch(legacy)), /collaboration enabled/)
  for (const gate of ['workspaceVerified', 'extensionEnabled', 'workspaceEnabled']) {
    const invalid = summary(); invalid.policy[gate] = false
    assert.throws(() => contract.parseSessionSummaryBatch(batch(invalid)), /collaboration and workspace policy disagree/)
  }
})

test('maximum-length legal Unicode identities fit the bounded UTF-8 summary batch', () => {
  const longest = '界'.repeat(256)
  const rows = Array.from({ length: contract.SUMMARY_BATCH_LIMIT }, (_, i) => {
    const value = summary(), sessionId = '行'.repeat(252) + String(i).padStart(4, '0')
    value.sessionId = sessionId; value.caller.principalId = longest
    value.instance = { instrumentInstanceId: longest, ownerSessionId: longest, controlWorkspaceId: longest }
    value.policy.controlWorkspaceId = longest
    value.records = null; value.health = [{ scope: 'records', status: 'unknown', reason: 'records-unavailable' }]
    return { sessionId, status: 'current', version: 'f'.repeat(64), summary: value }
  })
  const parsed = contract.parseSessionSummaryBatch({ rows })
  assert.equal(parsed.rows.length, 32)
  assert.ok(Buffer.byteLength(JSON.stringify(parsed), 'utf8') <= contract.SUMMARY_RESPONSE_LIMIT)
  assert.deepEqual(contract.parseSessionSummaryRequest({ sessions: rows.map(row => ({ sessionId: row.sessionId })) }).sessions.map(row => row.sessionId), rows.map(row => row.sessionId))
})

test('an over-budget summary array is rejected before traversing its elements', () => {
  const sessions = new Proxy(Array(33), { ownKeys() { throw new Error('must not traverse over-budget input') } })
  assert.throws(() => contract.parseSessionSummaryRequest({ sessions }), error => error.code === 'invalid-input')
})
