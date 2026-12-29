import assert from 'node:assert/strict'
import { test } from 'node:test'
import { registerHooks } from 'node:module'
import { readFileSync } from 'node:fs'
import ts from 'typescript'

// Public plugin output interface tests, not a substitute for Host execute/render integration.
const sourceURL = new URL('../src/controls/model-output.ts', import.meta.url)
registerHooks({ load(url, context, nextLoad) {
  if (url === sourceURL.href) return { format: 'module', shortCircuit: true, source: ts.transpileModule(readFileSync(sourceURL, 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText }
  return nextLoad(url, context)
} })
const output = await import(sourceURL.href)

test('explicit previews, receipts and diagnostics never embed unbounded input', () => {
  assert.deepEqual(output.previewText('A😀B', 5), { text: 'A😀', totalBytes: 6, shownBytes: 5, truncated: true })
  assert.deepEqual(output.previewText('é', 1), { text: 'e', totalBytes: 3, shownBytes: 1, truncated: true })
  const error = output.modelError('fault', '\n'.repeat(100000), 'unavailable')
  assert.equal(error.code, 'fault')
  assert.ok(output.jsonBytes(error) <= 8192)
  const receipt = output.modelReceipt({ instance: 'a' }, { committed: true, ignored: false, generation: 7 }, { diagnostics: 'x'.repeat(20000) })
  assert.equal(receipt.committed, true)
  assert.equal(receipt.generation, 7)
  assert.equal(receipt.ignored, false)
  assert.equal(receipt.omittedOptional, true)
  assert.ok(output.jsonBytes(receipt) <= 8192)
})

test('selected domain bodies have stable canonical JSON without invoking foreign serializers', () => {
  assert.equal(output.canonicalJson({ z: ['漢😀', -0, true, null], a: { b: 2, a: 1 }, optional: undefined }), '{"a":{"a":1,"b":2},"z":["漢😀",0,true,null]}')
  assert.equal(output.canonicalJson({ '10': 10, '2': 2 }), '{"10":10,"2":2}')
  assert.equal(output.canonicalJson({ b: 2, a: 1 }), output.canonicalJson({ a: 1, b: 2 }))
  const cyclic = {}; cyclic.self = cyclic
  for (const value of [cyclic, { toJSON() { throw new Error('not called') } }, { value: Infinity }, new Date()]) assert.throws(() => output.canonicalJson(value), { code: 'invalid-content' })
})

const binding = { instanceId: 'instance', workspaceId: 'workspace', callerSessionId: 'caller', principal: 'principal', scopeFingerprint: 'inbox:owner' }

test('page cursors bind scope, query, current source revision and actual delivered sort key', () => {
  const model = output.createModelOutput()
  const query = { action: 'group', groupId: 'sender' }
  const version = { revision: 9, inbox: 12, live: 'fingerprint' }
  const key = '漢😀'.repeat(60)
  const cursor = model.pageCursor(binding, query, version, key)
  assert.ok(cursor.length < 4096)
  assert.equal(model.readPageCursor(binding, { groupId: 'sender', action: 'group' }, version, cursor), key)
  assert.throws(() => model.readPageCursor(binding, query, { ...version, inbox: 13 }, cursor), { code: 'revision-conflict', reason: 'current-view-changed' })
  assert.throws(() => model.readPageCursor({ ...binding, scopeFingerprint: 'revoked' }, query, version, cursor), { code: 'revision-conflict', reason: 'current-view-changed' })
  assert.throws(() => model.readPageCursor(binding, { ...query, groupId: 'another-sender' }, version, cursor), { code: 'invalid-cursor' })
})

test('only page cursors remain; mounts, representations, identities and malformed tokens cannot cross', () => {
  const secret = new Uint8Array(32).fill(7)
  const options = { secret, mountEpoch: 'mount-a' }
  const model = output.createModelOutput(options)
  for (const key of ['locator', 'locatorPlaceholder', 'readContent']) assert.equal(model[key], undefined)
  const query = { action: 'list' }
  const cursor = model.pageCursor(binding, query, 2, 'first')
  assert.equal(output.createModelOutput(options).readPageCursor(binding, query, 2, cursor), 'first')
  for (const field of Object.keys(binding))
    assert.throws(() => model.readPageCursor({ ...binding, [field]: 'other' }, query, 2, cursor), { code: 'revision-conflict' })
  for (const token of [cursor.slice(0, -1), cursor + '=', cursor.slice(0, 25) + (cursor[25] === 'A' ? 'B' : 'A') + cursor.slice(26), 'x'.repeat(100000), '', null])
    assert.throws(() => model.readPageCursor(binding, query, 2, token), { code: 'invalid-cursor' })
  for (const changed of [{ secret, mountEpoch: 'mount-b' }, { ...options, representationVersion: 1 }, {}])
    assert.throws(() => output.createModelOutput(changed).readPageCursor(binding, query, 2, cursor), { code: 'invalid-cursor' })
})

test('final budget edges cannot be relaxed above the fixed read or receipt maximum', () => {
  const base = output.jsonBytes(output.modelEnvelope('current', {}, { data: '' }))
  assert.equal(output.jsonBytes(output.modelEnvelope('current', {}, { data: 'x'.repeat(65536 - base) })), 65536)
  assert.throws(() => output.modelEnvelope('current', {}, { data: 'x'.repeat(65537 - base) }), { code: 'output-budget-exceeded' })
  assert.throws(() => output.modelEnvelope('current', {}, { data: 'x'.repeat(70000) }, 100000), { code: 'invalid-budget' })
  assert.throws(() => output.modelEnvelope('receipt', {}, {}, 8193), { code: 'invalid-budget' })
  const receiptBase = output.jsonBytes(output.modelReceipt({}, { data: '' }))
  assert.equal(output.jsonBytes(output.modelReceipt({}, { data: 'x'.repeat(8192 - receiptBase) })), 8192)
  const longId = '\u0000'.repeat(256)
  const receipt = output.modelReceipt({ instanceId: longId }, { operationId: longId, targetId: longId, generation: 4, ignored: false, committed: true, replayed: true }, { diagnostics: 'too large'.repeat(5000) })
  assert.equal(receipt.targetId, longId)
  assert.equal(receipt.operationId, longId)
  assert.equal(receipt.committed, true)
  assert.equal(receipt.replayed, true)
  assert.equal(receipt.ignored, false)
  assert.ok(output.jsonBytes(receipt) <= 8192)
})

test('legal long escaped identifiers fit inbox cursors', () => {
  const model = output.createModelOutput()
  const longId = '\u0000'.repeat(256)
  const longBinding = Object.fromEntries(Object.keys(binding).map(key => [key, longId]))
  const cursor = model.pageCursor(longBinding, { kind: longId }, longId, longId)
  assert.ok(Buffer.byteLength(cursor) <= 4096)
  assert.equal(model.readPageCursor(longBinding, { kind: longId }, longId, cursor), longId)
})

test('empty selected values and surrogate pairs crossing encoder chunks reconstruct exactly', () => {
  for (const value of [null, '', [], {}, { text: 'x'.repeat(16383) + '😀' + '\ud800' + '\udc00' + '\ud800' }, [undefined, false, 0]]) {
    assert.equal(output.canonicalJson(value), JSON.stringify(value))
  }
})

test('receipt optional overflow uses domain supplied minimal commit facts, never relabeling the mutation as failed', () => {
  const minimal = { operationId: 'operation', committed: null, outcome: 'storage-uncertain', ignored: true, generation: 8, replayed: false }
  const receipt = output.modelReceipt({ instanceId: 'a' }, { ...minimal, targetDetails: 'x'.repeat(10000) }, {}, minimal)
  assert.equal(receipt.committed, null)
  assert.equal(receipt.outcome, 'storage-uncertain')
  assert.equal(receipt.ignored, true)
  assert.equal(receipt.generation, 8)
  assert.equal(receipt.projected, true)
  assert.equal('targetDetails' in receipt, false)
  assert.ok(output.jsonBytes(receipt) <= 8192)
})

test('final envelope budget measures UTF-8 JSON including escapes', () => {
  const value = output.modelEnvelope('current', { instance: 'a' }, { data: '\n漢😀\"' })
  assert.equal(output.jsonBytes(value), Buffer.byteLength(JSON.stringify(value)))
  assert.equal(value.schemaVersion, 2)
  assert.equal(value.kind, 'current')
  assert.throws(() => output.modelEnvelope('current', {}, { data: '\n'.repeat(40000) }), { code: 'output-budget-exceeded' })
})
