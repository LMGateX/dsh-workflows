import assert from 'node:assert/strict'
import test from 'node:test'
import { sdk } from './fixtures/runtime-host.mjs'
import { createTestSession } from './fixtures/session-sdk.mjs'

const { planDeliverySurface, applyDeliverySurface, deliverySurfaceWitness } = await import('../src/controls/delivery-surface.ts')
const { createDeliveryService } = await import('../src/controls/delivery-service.ts')

const text = text => ({ type: 'text', text })
const item = { itemId: 'letter', version: 'v1', messageId: 'original', seq: 1, sender: 'helper', kind: 'agent-message',
  state: 'pending', stateRevision: 0, blocks: [text('private first'), text('second')] }
const append = { surfaceOp: 'append' }

test('a fresh group read lost to compaction cannot resupply a subsequently archived version', async () => {
  const session = createTestSession('lead', [])
  const callId = 'read-group'
  session.append('tool/call', { callId, name: 'workflows_inbox', arguments: '{}', turn: 1, step: 1 })
  const page = { schemaVersion: 2, representationVersion: 2, action: 'list', items: [item] }
  const message = sdk.createToolResultMessage({ callId, content: [text(JSON.stringify(page))], isError: false })
  const { seq } = session.append('tool/result', { turn: 1, step: 1, message }, append)
  const summary = sdk.createUserMessage({ source: { kind: 'user' }, content: [text('summary')] })
  session.append('user/message', summary, { surfaceOp: { op: 'replace', startSeq: seq, endSeq: seq }, sourceEventSeqs: [seq] })
  const plan = await planDeliverySurface(session, [], undefined, false, { turn: 1, step: 2,
    reload: async () => [{ ...item, archived: true }] })
  assert.deepEqual([plan.append, plan.missing], [[], [item.itemId]])
})

test('a focus restores only its open originals alongside independent current items after cold reopen', async () => {
  const session = createTestSession('lead', [])
  const selected = [{ ...item, focused: true }, { ...item, itemId: 'other', messageId: 'b', state: 'current' },
    { ...item, itemId: 'unknown' }, { ...item, itemId: 'closed', focused: true, archived: true },
    { ...item, itemId: 'done', focused: true, state: 'done' }]
  const plan = await planDeliverySurface(session, selected)
  assert.equal(applyDeliverySurface(session, plan), true)
  const cold = createTestSession(session.id, await session.readEvents(), session.header)
  const next = await planDeliverySurface(cold, selected)
  assert.deepEqual([next.append, next.remove, deliverySurfaceWitness(cold.deriveMessages(), selected, cold)],
    [[], [], ['letter', 'other']])
  assert.equal(applyDeliverySurface(cold, await planDeliverySurface(cold, selected.slice(1))), true)
  assert.deepEqual(cold.deriveMessages().map(m => m.source.itemId), ['other'])
})

async function receiver(level = 'L1') {
  const id = 'lead', session = createTestSession(id, [], { version: 4, id, createdAt: 11, isSeeded: false })
  const agent = { id, session }, child = { id: 'helper', createdAt: 12, mode: 'continuable', name: 'assistant' }
  session.append('subagent/catalog', { version: 3, childId: child.id, childCreatedAt: 12, mode: child.mode, name: child.name, label: 'Work' })
  const ctx = { get(key) { return this[key] }, logger: () => ({ info() {} }),
    agents: { get: key => key === id ? agent : undefined }, sessions: { get: key => key === id ? session : undefined, flush: async () => true },
    sessionPersistence: { stat: async key => key === id ? { header: session.header, eventCount: session.seq, revision: 'ok' }
      : { header: { ...child, origin: 'subagent', parentSession: id } } },
    sessionQuery: { observeSession: async () => ({ source: 'live', cursor: session.seq - 1, header: session.header, inheritedEventCount: 0,
      projections: { values: { subagentCatalog: [child] } }, [Symbol.dispose]() {} }) } }
  const cut = { modelInboxAllowed: true, instance: { ownerSessionId: id, instrumentInstanceId: 'I', controlWorkspaceId: 'W' },
    coordinator: true, ownerCreatedAt: 11, leadRef: 'lead', actorRef: 'lead', proof: 'test',
    facts: async () => ({ context: { coordinator: true, handles: [], members: [], known: true, running: 0, now: Date.now() }, members: new Map() }),
    current: () => true, verify: async () => {}, commit: async fn => fn() }
  let row
  const table = { get: () => row, put: async (_, value) => { row = value }, update: async (_, fn) => { row = fn(row) } }
  const policy = { enabled: true, level, grants: { lead: ['facts', 'inboxBody', 'inboxUpdate'], member: [], operator: [] } }
  const delivery = { workspaceId: 'W', revision: 1, source: 'workspace', stamp: 'policy:1', policy, lastDenied: { lead: 0, operator: 0, routeLead: 0 } }
  const service = createDeliveryService(ctx, { withDeliveryContext: (c, id, s, w, fn) => fn(cut) }, async () => table,
    async () => ({ forWorkspace: () => ({ revision: 1, configured: true, epoch: 'test', delivery, valid: () => true }) }), async () => {})
  const caller = { kind: 'agent', principalId: 'agent:lead', sessionId: id }, signal = new AbortController().signal
  await service.ready(); await service.synchronize(caller, 'W', signal)
  const receive = (settled = false) => {
    const source = settled ? { kind: 'subagent-settled', form: 'notice', stopReason: 'completed', summary: 'private' }
      : { kind: 'agent-message', form: 'relay' }
    const message = sdk.createUserMessage({ source: { ...source, senderSessionId: child.id }, content: item.blocks })
    session.append('user/message', message, append)
  }
  return { receive, session, cut, service, step: (turn, quiet = true) => service.propose(caller, signal, turn, true, false, [], quiet),
    invoke: request => service.invoke('inbox', caller, id, request, signal) }
}

test('passive L1 counts all outstanding mail, not read history; only a witnessed change can consume the turn', async () => {
  const { step, receive, session, invoke } = await receiver()
  receive(); receive(true)
  assert.equal((await invoke({ action: 'list' })).total, 2)
  const before = session.seq
  assert.ok(!(await step(1, false)).reminder?.text)
  const first = await step(1)
  assert.match(first.reminder?.text ?? '', /Inbox facts coverage=complete open=2 settlements=1 oldest=#\d+ focus=none .*groups/)
  assert.doesNotMatch(first.reminder.text, /private|helper|assistant/)
  assert.equal((await step(1)).reminder.text, first.reminder.text)
  await first.witnessed()
  assert.equal(session.seq, before)
  assert.ok(!(await step(2)).reminder?.text)
  receive()
  assert.ok(!(await step(1)).reminder?.text)
  assert.match((await step(2)).reminder.text, /open=3/)
})

test('focus pulls pending mail on an ordinary step even with L1 off and a warm current coordinate', async () => {
  const { receive, invoke, step } = await receiver('L0')
  receive(); receive(true)
  const [{ groupId }] = (await invoke({ action: 'groups' })).groups
  await invoke({ action: 'focus', groupId, operationId: 'focus' })
  const first = await step(2)
  assert.deepEqual(first.current.map(row => row.state), ['pending', 'pending'])
  assert.ok(!first.reminder)
  const { itemId, version } = first.current[0]
  await invoke({ action: 'update', operationId: 'pick', changes: [{ itemId, version, to: 'current', expectedStateRevision: 0 }] })
  assert.deepEqual((await step(3)).current.map(row => row.state), ['current', 'pending'])
  await invoke({ action: 'unfocus', operationId: 'leave' })
  assert.deepEqual((await step(4)).current.map(row => row.state), ['current'])
})

test('only an existing quiet continuation may carry an inbox summary, not a retry or new input', async t => {
  const { deliverySteps } = await import('../src/controls/delivery-step.ts')
  const { mountRoles } = await import('../src/workflows/role.ts')
  const { setup } = await import('./fixtures/delivery-mounted.mjs')
  const f = await setup(t), disposers = [], offered = []
  t.after(() => { for (const dispose of disposers.reverse()) dispose() })
  const signal = new AbortController().signal
  const roles = mountRoles(f.ctx, { workspace: () => undefined, lifetime: signal }, disposers)
  const steps = deliverySteps(roles, async (_, hints, claimed, quiet) => { offered.push(quiet) }, () => false, assert.fail, false, () => {})
  const position = { agent: f.root, signal, turn: 1, step: 2 }
  const user = sdk.createUserMessage({ source: { kind: 'user' }, content: item.blocks })
  await steps.prepare({ ...position, step: 1 }, [], [])
  await steps.prepare(position, [user], [])
  await steps.prepare(position, [], [user])
  const continuation = await steps.prepare(position, [], [])
  continuation.publish()
  await steps.retry(position)
  assert.deepEqual(offered, [false, false, false, true, false])
})

test('renewing a runtime proof or changing the session tail does not replay an unchanged inbox fact', async () => {
  const { step, receive, session, cut } = await receiver()
  receive()
  const first = await step(1)
  assert.ok(first.reminder.text)
  await first.witnessed()
  session.append('step/end', { turn: 1, step: 1 })
  cut.proof = 'reopened'
  assert.ok(!(await step(2)).reminder?.text)
})

test('quiet steps after an empty projection check only the native tail, not the entire sender directory', async () => {
  const { service, session, step, receive } = await receiver()
  assert.ok(!(await step(1)).reminder)
  const before = service.metrics().propose
  for (let i = 0; i < 8; i++) {
    session.append('step/end', { step: i + 1, turn: 1 })
    assert.ok(!(await step(1)).reminder)
  }
  const after = service.metrics().propose
  assert.deepEqual([after.directoryCount - before.directoryCount, after.statCount - before.statCount], [0, 0])
  receive()
  assert.match((await step(1)).reminder.text, /open=1/)
})

test('a native copy with the same id and blocks but a different source coordinate is not proof of this version', async () => {
  const session = createTestSession('lead', [])
  const native = sdk.createUserMessage({ source: { kind: item.kind, senderSessionId: item.sender, form: 'relay' }, content: item.blocks })
  const { seq } = session.append('user/message', native, append)
  const selection = [{ ...item, state: 'current', seq: seq + 1, messageId: native.id }]
  const plan = await planDeliverySurface(session, selection)
  assert.deepEqual([plan.present, deliverySurfaceWitness(session.deriveMessages(), selection, session)], [[], []])
})

test('a metadata-only page and an isolated reference cannot stand in for focused blocks; gap guidance names exact recovery', async () => {
  const session = createTestSession('lead', [])
  const { blocks, ...header } = item
  for (const part of [{ bodyRef: 'same-message' }, { metadataChunk: { text: 'summary', complete: true } }]) {
    const callId = `part-${session.seq}`
    session.append('tool/call', { callId, name: 'workflows_inbox', arguments: '{}', turn: 1, step: 1 })
    const page = { schemaVersion: 2, representationVersion: 2, action: 'list', items: [{ ...header, ...part }] }
    const message = sdk.createToolResultMessage({ callId, content: [text(JSON.stringify(page))], isError: false })
    session.append('tool/result', { turn: 1, step: 1, message }, append)
  }
  const plan = await planDeliverySurface(session, [{ ...item, focused: true }], undefined, false, { turn: 1, step: 2 })
  assert.deepEqual(plan.append[0].content.slice(1), blocks)
  assert.match(plan.gap.content[0].text, /versions.*next/)
  plan.append = [plan.gap]
  assert.ok(applyDeliverySurface(session, plan))
  assert.doesNotMatch(JSON.stringify(session.deriveMessages().at(-1)), /private|helper/)
})

test('a verified focus reuses its complete coordinates until new mail or disposition invalidates the selection', async () => {
  const { service, session, step, receive, invoke } = await receiver('L0')
  receive()
  const [{ groupId }] = (await invoke({ action: 'groups' })).groups
  await invoke({ action: 'focus', operationId: 'choose', groupId })
  const [first] = (await step(1)).current
  session.append('step/end', { turn: 1, step: 1 })
  const warm = (await step(1)).current
  assert.deepEqual(warm.map(x => [x.itemId, x.focused, x.blocks]), [[first.itemId, true, item.blocks]])
  assert.equal(service.metrics().precise, 1)
  receive(true)
  assert.equal((await step(1)).current.length, 2)
  await invoke({ action: 'update', operationId: 'done', changes: [{ itemId: first.itemId, version: first.version, expectedStateRevision: 0, to: 'done' }] })
  assert.deepEqual((await step(1)).current.map(x => x.kind), ['subagent-settled'])
})

test('a repeated overflow retry preserves surviving focus and current originals without refilling a lost group again', async () => {
  const session = createTestSession('lead', [])
  const selected = [{ ...item, focused: true }, { ...item, messageId: 'b', itemId: 'surviving', focused: true },
    { ...item, messageId: 'c', itemId: 'priority', state: 'current' }]
  const step = { turn: 2, step: 3 }
  const initial = await planDeliverySurface(session, selected, undefined, false, step)
  assert.ok(applyDeliverySurface(session, initial))
  const [lost, surviving, priority] = session.surface.nodes
  for (const seq of [lost, priority]) {
    const summary = sdk.createUserMessage({ source: { kind: 'user' }, content: [text('summary')] })
    session.append('user/message', summary, { surfaceOp: { op: 'replace', startSeq: seq, endSeq: seq }, sourceEventSeqs: [seq] })
  }
  const retry = await planDeliverySurface(session, selected, undefined, false, step, true)
  assert.deepEqual([retry.present, retry.missing, retry.append.map(m => m.source.itemId)], [['surviving'], ['letter'], ['priority']])
  assert.ok(retry.gap && session.surface.nodes.includes(surviving))
  const next = await planDeliverySurface(session, selected, undefined, false, { ...step, step: 4 })
  assert.deepEqual(next.append.map(m => m.source.itemId), ['letter', 'priority'])
})
