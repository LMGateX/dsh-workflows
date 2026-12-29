import assert from 'node:assert/strict'
import test from 'node:test'
import * as windows from '../lib/controls/windows.js'
import { parseInstrumentCommand } from '../lib/controls/instrument-state.js'

test('compiled window core exposes no ticket command parser or writer', () => {
  assert.equal('parseTicketWindowCommand' in windows, false)
  assert.deepEqual(Object.getOwnPropertyNames(windows.SessionWindows.prototype).sort(), ['constructor', 'read'])
})

test('archived journal parsing never suggests live lease actions as a recovery path', () => {
  const instance = { instrumentInstanceId: 'instance', ownerSessionId: 'root', controlWorkspaceId: 'W' }
  const blank = windows.initialWindowDocument(instance)
  const operation = { operationId: 'legacy', kind: 'ticket', caller: JSON.stringify(['owner', 'root']),
    fingerprint: JSON.stringify({ operationId: 'legacy', workflowId: 'flow', localTicketId: 'A' }),
    runtimeId: null, revision: 1, generation: 1, leaseId: null, ignored: false }
  assert.throws(() => windows.parseWindowDocument({ ...blank, revision: 1, operations: [operation] }), error => {
    assert.equal(error.code, 'invalid-state')
    assert.doesNotMatch(error.message, /workflows_window|workflows_history|read T\/S|must declare action/)
    return true
  })
})

test('archived instrument event errors list the accepted command keys', () => {
  assert.throws(() => parseInstrumentCommand({ operationId: 'op-1', expectedRevision: 1, action: 'put-workflow', workflowId: 'wf-1', references: [], localTicketId: 'T1' }),
    /unknown key .*accepted keys: operationId, expectedRevision, action, workflowId, references, value/)
})
test('archived authored value arrays carry an element budget', () => {
  const base = { operationId: 'op-1', expectedRevision: 0, action: 'put-workflow', workflowId: 'wf-1', references: [] }
  const axes = Array.from({ length: 65 }, (_value, index) => ({ axisKey: 'a' + index, label: 'A', counting: 'exclusive', statuses: [] }))
  assert.throws(() => parseInstrumentCommand({ ...base, value: { title: 'x', axes } }), /axes accepts at most 64 entries/)
  assert.throws(() => parseInstrumentCommand({ ...base, references: Array.from({ length: 257 }, () => 'r'), value: { title: 'x', axes: [] } }),
    /references accepts at most 256 entries/)
})

test('rejected archived values name the expected shape and enum literals', () => {
  const base = { operationId: 'op-1', expectedRevision: 0, workflowId: 'wf-1', references: [] }
  assert.throws(() => parseInstrumentCommand({ ...base, action: 'put-workflow',
    value: { title: 'x', axes: [{ axisKey: 's', label: 'S', statuses: [] }] } }),
    /axis\.counting must be "exclusive" or "overlapping"; workflow value shape: \{title, axes:\[\{axisKey, label, counting:/)
  assert.throws(() => parseInstrumentCommand({ ...base, action: 'put-ticket', localTicketId: 'T1', value: { title: 'x' } }),
    /ticket statuses must be a plain object; ticket value shape: \{title, statuses:\{<axisKey>:\[<statusKey>, \.\.\.\]\}/)
  assert.throws(() => parseInstrumentCommand({ ...base, action: 'put-ticket', localTicketId: 'T1',
    value: { title: 'x', statuses: { s: 'open' } } }),
    /status selections must be an array; ticket value shape:/)
  assert.throws(() => parseInstrumentCommand({ ...base, action: 'put-decision', decisionId: 'D1', value: { question: 'q' } }),
    /decision status must be non-empty text.*; decision value shape: \{question, status, pending\?/)
})
