import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bindTasks, fixture, mountedFixture, caller, operator, policy, signal } from './fixtures/runtime-host.mjs'

const facts = messages => {
  assert.equal(messages.length, 1)
  return JSON.parse(messages[0].content[0].text.split('Current runtime facts (null means unavailable/unknown, not zero):\n')[1])
}
const value = result => {
  assert.notEqual(result.isError, true, result.error?.message)
  assert.deepEqual(result.value, JSON.parse(result.content.find(part => part.type === 'text').text))
  return result.value
}

for (const [storage, category] of [['instrumentStorage', 'records'], ['windowStorage', 'windows']]) {
  test('runtime ' + category + ' source failure cannot publish derived obligations as known-empty', async t => {
    const f = await fixture(t, { initialPolicy: policy(), known: true })
    await f.read() // establish real identity, authorization and healthy source before the read failure
    t.mock.method(f[storage], 'read', async () => { throw new Error('synthetic-' + category + '-source-failure') })
    const [notice] = await f.runtime.preStep(caller('root'), signal(), [], 'source-failed:' + category)
    assert.match(notice.content[0].text, /^Instrument state unknown: snapshot-read-failed/)
    assert.doesNotMatch(notice.content[0].text, /synthetic-|Current runtime facts/)
    await f.runtime.serializePolicyPermission(async () => {})
    const view = await f.read()
    assert.equal(view[category], null)
    assert.ok(view.health.some(row => row.scope === category && row.status === 'unknown'))
    assert.equal(view.pendingRelease, undefined)
  })
}

test('cold decision binding open shares the consumption budget and cannot publish a late read', async t => {
  const f = await fixture(t, { initialPolicy: policy(), known: true, consumptionTimeoutMs: 100 })
  const open = f.ports.openUnitStorage.bind(f.ports)
  const blocked = Promise.withResolvers(), samples = []
  let openings = 0
  f.ports.reportConsumptionTiming = sample => samples.push(sample)
  f.ports.readDeliverySource = async () => assert.fail('an unbound workspace has no document to read')
  f.ports.openUnitStorage = async (name, parse) => {
    if (name.startsWith('decision_map_') && ++openings === 1) await blocked.promise
    return open(name, parse)
  }
  // The independent watchdog releases the test resource on regression; it is not the product timeout.
  const watchdog = setTimeout(() => blocked.resolve(), 1500)
  try {
    const messages = await f.runtime.preStep(caller('root'), signal(), [], '1:1')
    assert.equal(openings, 1)
    assert.equal(samples[0]?.outcome, 'timeout')
    assert.deepEqual(messages, [], 'pure timeouts are silent')
  } finally { clearTimeout(watchdog); blocked.resolve() }
  await f.runtime.serializePolicyPermission(async () => {})
  const restored = facts(await f.runtime.preStep(caller('root'), signal(), [], '1:2'))
  assert.equal(restored.records.summary.decisionSource, 'unbound')
  assert.equal(restored.records.summary.pendingUserDecisionCount, null)
})

async function boundOwner(t) {
  const f = await fixture(t, { initialPolicy: policy(), known: true, consumptionTimeoutMs: 200 })
  const question = { id: 'Q', questionRevision: 1, addressee: 'user', question: 'Private question',
    events: [{ kind: 'proposed', ref: 'p1' }] }
  const document = { revision: 1, decisions: [question] }
  f.ports.readDeliverySource = async () => ({ root: '/fixture', text: JSON.stringify(document) })
  await f.read()
  await f.runtime.deliveryMap(caller('root'), 'root', { kind: 'decisions', action: 'map', operationId: 'bind',
    expectedRevision: 0, mapping: { workflowId: 'flow', source: 'decisions.md' } }, signal())
  await f.reopen() // A new runtime cannot rely on the previous writer's in-memory state.
  const step = n => f.runtime.preStep(caller('root'), signal(), [], '1:' + n)
  const initial = facts(await step(1)).records.summary
  assert.equal(initial.decisionSource, 'current')
  assert.equal(initial.pendingUserDecisionCount, 1)
  const binding = [...f.units].find(([name]) => name.startsWith('decision_map_'))[1]
  return { f, step, binding, resolve() {
    document.revision++
    question.events.push({ kind: 'resolved', target: 'p1', sourceRef: 'reply-1', answer: 'Private reply' })
  } }
}

test('a corrupted decision binding produces only a redacted warning; the next healthy cut rereads the original', async t => {
  const { step, binding, resolve } = await boundOwner(t)
  const fault = t.mock.method(binding, 'read', async () => ({ schemaVersion: -1, key: 'private-diagnostic' }))
  const failed = await step(2)
  assert.equal(failed.length, 1)
  assert.match(failed[0].content[0].text, /^Instrument state stale: snapshot-read-failed/)
  assert.doesNotMatch(failed[0].content[0].text, /private-diagnostic|Current runtime facts|pendingUserDecisionCount|unbound/)
  fault.mock.restore()
  resolve()
  const recovered = facts(await step(3)).records.summary
  assert.equal(recovered.decisionSource, 'current')
  assert.equal(recovered.pendingUserDecisionCount, 0)
})

test('an already-open binding read can time out without holding the next document refresh behind it', async t => {
  const { f, step, binding, resolve } = await boundOwner(t)
  const blocked = Promise.withResolvers(), samples = []
  f.ports.reportConsumptionTiming = sample => samples.push(sample)
  const stall = t.mock.method(binding, 'read', () => blocked.promise)
  const watchdog = setTimeout(() => blocked.resolve(), 2000)
  try {
    assert.deepEqual(await step(2), [])
    assert.equal(samples[0]?.outcome, 'timeout')
    assert.equal(stall.mock.callCount(), 1)
    stall.mock.restore()
    resolve()
    const recovered = facts(await step(3)).records.summary
    assert.equal(recovered.decisionSource, 'current')
    assert.equal(recovered.pendingUserDecisionCount, 0)
    assert.equal(samples[1]?.outcome, 'current')
  } finally { clearTimeout(watchdog); blocked.resolve() }
})

test('document assignment admits recovery without exposing matching historical references or the retired decision reader', async t => {
  const f = await mountedFixture(t, { futureNativeActivityKnown: true })
  await f.saveEnabledFixturePolicy(policy())
  await f.runtime.seedLegacyIdentity(caller('root'), 'root', { operationId: 'flow', expectedRevision: 0, workflowId: 'flow',
    action: 'put-workflow', value: { title: 'Recovery task', axes: [] } }, signal())
  await f.runtime.seedLegacyIdentity(caller('root'), 'root', { operationId: 'task', expectedRevision: 1, workflowId: 'flow',
    action: 'put-task-reference', localTicketId: 'A', value: { source: { kind: 'unverified' }, locator: 'task:A' } }, signal())
  await bindTasks(f, 'flow', ['A'])
  await f.runtime.assign(caller('root'), { sessionId: 'child', workflowId: 'flow', ticketIds: ['A'] }, signal())
  // A scoped child is not an unbound owner: even checking the owner's binding is off limits.
  const open = f.runtimePorts.openUnitStorage.bind(f.runtimePorts)
  let probes = 0
  f.runtimePorts.openUnitStorage = (name, parse) => {
    if (name.startsWith('decision_map_')) probes++
    return open(name, parse)
  }
  const [message] = await f.runtime.preStep(caller('child'), signal(), [], 'recovery:1')
  const text = message.content[0].text
  assert.ok(Buffer.byteLength(text) <= 4096)
  const { assignment, records } = JSON.parse(text.split('\n')[1])
  assert.equal(assignment.workflowId, 'flow')
  assert.deepEqual(assignment.ticketIds, ['A'])
  assert.equal(records.decisionSource, 'unknown')
  assert.equal(records.pendingUserDecisionCount, null)
  const observed = await f.runtime.readSession(caller('child'), 'child', signal())
  assert.equal(observed.records.summary.decisionSource, 'unknown')
  assert.deepEqual(observed.records.decisions, [])
  assert.deepEqual(observed.records.workflows, [])
  assert.deepEqual(observed.records.taskReferences, [])
  assert.equal(observed.records.scope.workflowId, 'flow')
  assert.deepEqual(observed.records.scope.ticketIds, ['A'])
  assert.doesNotMatch(text, /task:A|Recovery task/)
  const request = { action: 'read', query: { kind: 'task-reference' } }
  const recovered = value(await f.execute('workflows_record', { request }, f.child))
  assert.deepEqual(recovered.rows, [])
  assert.equal(probes, 0)
  const denied = await f.execute('workflows_record', { request: { action: 'read', query: { kind: 'decision' } } }, f.child)
  assert.equal(denied.isError, true)
  await f.runtime.assign(caller('root'), { sessionId: 'child', workflowId: null, ticketIds: [] }, signal())
  assert.deepEqual(await f.runtime.preStep(caller('child'), signal(), [], 'recovery:2'), [])
  const revoked = value(await f.execute('workflows_record', { request }, f.child))
  assert.deepEqual(revoked.rows, [])
  assert.equal(revoked.scope.ticketCount, 0)
})

test('an expired collection census resumes across natural model steps without exposing a partial answer', async t => {
  const f = await fixture(t, { initialPolicy: policy(), known: true })
  const manifest = Array.from({length:1025}, (_,i) => `2026-12/DEC-20261228-${String(i+1).padStart(4, "0")}.yaml`)
  const at = '2026-12-28T14:30:25Z'
  const lifetime = new AbortController()
  let reads = 0, full = 0, pauses = 0, version = "initial"
  const directory = async (_instance, _mapping, _signal, previous) => {
    const token = version
    if (!previous) full++
    return {root:"/fixture",identity:"main",lifetime:lifetime.signal,token,verify:async()=>token===version,
      ...(previous ? { changed: previous === version ? [] : [manifest[0]] } : { files:manifest }) }
  }
  f.ports.readDecisionDirectory = directory
  f.ports.readDeliverySource = async (_instance, path) => {
    reads++
    const id = path.split("/").at(-1).slice(0,-5)
    const pending = path.endsWith("-1025.yaml") || path.endsWith("-0001.yaml") && version !== "initial"
    const events = [{kind:"proposed",at,ref:"p1"}]
    if (!pending) events.push({kind:"resolved",at,target:"p1",sourceRef:"r1",answer:"Yes"})
    if (path.endsWith("-0001.yaml") && version !== "initial") {
      events.push({kind:"resolved",at,target:"p1",sourceRef:"r1",answer:"Yes"}, {kind:"reopened",ref:"p2",at,target:"p1",sourceRef:"r2"})
    }
    return {root:"/fixture",text:JSON.stringify({id,createdAt:at,schema:1,revision:events.length,questionRevision:1,events,question:"Private?",addressee:"user"})}
  }
  await f.read()
  await f.runtime.deliveryMap(caller('root'),'root',{ action:'map',kind:'decisions',operationId:'bind',expectedRevision:0,
    mapping:{ workflowId:'project', source:'docs/decisions', collection:{id:'pilot',branch:'main'} } },signal())
  await f.reopen()
  f.ports.readDecisionDirectory = (...args) => directory(...args) // cold reader over the same durable evidence
  // Advance the observed clock as if each batch took 4 ms. The 200 ms fixture deadline
  // is real; a cooperative slice must leave time for the rest of the model request.
  const start = performance.now()
  t.mock.method(performance, "now", () => start + reads * 0.5)
  reads = full = 0
  let current
  for (let step=1;step<=12;step++) {
    const response = await f.runtime.preStep(caller('root'),signal(),[],`1:${step}`)
    if (step===1) {
      assert.ok(reads > 0 && reads < manifest.length, 'do not traverse the full backlog on one model request')
      assert.ok(reads <= 168, 'yield within 40% of this consumer budget plus at most one 8-member batch')
      version = 'reopen'
    }
    if (!response.length) continue
    assert.doesNotMatch(JSON.stringify(response), /Private?/u)
    const row = facts(response).records.summary
    if (row.decisionSource === 'current') { current = row; break }
    assert.equal(row.decisionSource, 'unknown')
    assert.equal(row.pendingUserDecisionCount, null)
    pauses++
  }
  assert.ok(pauses > 0)
  assert.equal(current?.pendingUserDecisionCount, 2)
  assert.equal(full, 1)
  assert.equal(reads, manifest.length + 1)
})
