import assert from 'node:assert/strict'
import test from 'node:test'
import { core } from './fixtures/runtime-host.mjs'

const method = 'authoringSession'
const descriptors = core.REMOTE_CONTRIBUTION.descriptors.filter(row => row.method === method)

test('authoring uses one direct Remote with a strict request and view', () => {
  assert.deepEqual(core.REMOTE_METHODS.filter(name => name === method), [method])
  assert.equal(descriptors.length, 1)
  const [endpoint] = descriptors
  assert.equal(endpoint.namespace, 'workflowsControls')
  assert.equal(endpoint.invocation.kind, 'direct')
  assert.equal(endpoint.cancellation, undefined)
  assert.deepEqual(endpoint.parameters.map(row => [row.wire, row.source, row.codec.mode]), [['request', 'json', 'strict']])
  assert.equal(endpoint.result.mode, 'strict')
})

test('authoring separates workspace CAS changes from read-only session status and rejects caller claims', () => {
  const parse = descriptors[0].parameters[0].codec.create().parse
  const read = { action: 'read', workspaceId: 'W' }
  const arm = { action: 'arm', workspaceId: 'W', revision: 0 }
  const cancel = { action: 'cancel', workspaceId: 'W', revision: 1 }
  const status = { action: 'status', sessionId: 'S' }
  for (const request of [read, arm, cancel, status]) {
    const result = parse(request)
    assert.deepEqual(result, request)
    assert.notEqual(result, request)
    assert.ok(Object.isFrozen(result))
    assert.throws(() => parse({ ...request, principalId: 'user:operator' }), { code: 'invalid-input' })
  }
  for (const bad of [
    null, [], {}, { ...arm, action: 'activate' }, { ...read, workspaceId: null }, { ...read, revision: 0 },
    { ...read, sessionId: 'S' }, { ...status, sessionId: ' ' }, { ...status, workspaceId: 'W' },
    { ...status, revision: 0 }, { ...status, active: true }, { ...arm, sessionId: 'S' }, { ...cancel, pending: false },
    { action: 'arm', workspaceId: 'W' }, { action: 'cancel', workspaceId: 'W' }, { ...arm, workspaceId: ' W' },
    ...[-0, -1, 1.5, '1', Number.MAX_SAFE_INTEGER + 1].map(revision => ({ ...arm, revision })),
  ]) assert.throws(() => parse(bad), { code: 'invalid-input' })
})

test('authoring views never infer session activity from a reservation or a previous response', () => {
  const parse = descriptors[0].result.create().parse
  const view = { revision: 1, pending: false }
  for (const response of [
    { ...view, active: true }, { ...view, active: false }, view,
    { ...view, lastSessionId: 'S' }, { ...view, pending: true, lastSessionId: 'S' },
    { ...view, pending: true, uncertain: true },
  ]) {
    const result = parse(response)
    assert.deepEqual(result, response)
    assert.notEqual(result, response)
    assert.ok(Object.isFrozen(result))
  }
  for (const bad of [
    { active: true }, { revision: 0 }, { ...view, revision: -1 }, { ...view, pending: 1 }, { ...view, active: 'true' },
    { ...view, uncertain: true }, { ...view, pending: true, uncertain: 'true' }, { ...view, pending: true, active: true },
    { ...view, active: true, lastSessionId: 'S' },
    { ...view, lastSessionId: null }, { ...view, lastSessionId: '' }, { ...view, sessionId: 'S' }, { ...view, active: undefined },
  ]) assert.throws(() => parse(bad), { code: 'invalid-input' })
})
