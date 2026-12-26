import assert from 'node:assert/strict'
import { test } from 'node:test'
import { actualAgent, fixture, mountedFixture, loadSDK, caller, operator, signal, policy, workflow, ticket } from './fixtures/runtime-host.mjs'
import { createTestSession, createTestSessionStore, mountTestSession } from './fixtures/session-sdk.mjs'

const { createUserMessage } = await loadSDK('@deepseek-ai/dsh-llm')
async function ready(t, configure = () => {}, runtimeCreated) {
  const f = await mountedFixture(t, { futureNativeActivityKnown: true, runtimeCreated,
    async configureBeforeMount(state) {
      state.root.session = createTestSession(state.root.id, [], state.root.session.header)
      await configure(state)
    },
  })
  await f.saveEnabledFixturePolicy(policy())
  return f
}
const propose = (f, control = signal(), messages = [], step = 1) => f.ctx.waterfall('agent/pre-step', {
  agent: f.root, messages, turn: 1, step, signal: control,
}, async () => ({ kind: 'enter', messages }))
const snapshots = decision => decision.messages.filter(message => message.source.kind === 'workflows-controls')
const body = message => message.content[0].text
// Deliberately wrap the Host's own prepended listener so we can observe a
// prepared snapshot before rejecting, rewriting or cancelling the native step.
function outerPreStep(t, f, listener) {
  t.after(f.ctx.on('agent/pre-step', listener, { prepend: true }))
}

// Public Cordis Host/Runtime seam plus the actual installed native Session surface.
// No private loop calls, native reflection, SDK writes, provider/model requests, or profile boot.
test('an outer pre-step rejection does not consume unchanged instrument state on retry', async t => {
  let reject = true, prepared
  const f = await ready(t)
  outerPreStep(t, f, async (_payload, next) => {
    const decision = await next()
    if (!reject) return decision
    prepared = snapshots(decision)[0]
    return { kind: 'reject' }
  })
  assert.equal((await propose(f)).kind, 'reject')
  assert.ok(prepared, 'the inner Host prepared a real snapshot before outer rejection')
  assert.deepEqual(f.root.session.deriveMessages(), [])
  reject = false
  assert.equal(snapshots(await propose(f)).length, 0, 'one admitted step installs one identical snapshot')
  const retry = snapshots(await propose(f, signal(), [], 2))
  assert.equal(retry.length, 1, 'unchanged state must retry at the next admitted step until it reaches the effective input')
  assert.equal(body(retry[0]), body(prepared))
  assert.notEqual(retry[0].id, prepared.id, 'a retry is a newly attributed native message')
})

test('confirmed append deduplicates unchanged state only on the actual native model surface', async t => {
  const f = await ready(t)
  const first = snapshots(await propose(f))
  assert.equal(first.length, 1)
  f.root.session.append('user/message', first[0], { surfaceOp: 'append' })
  assert.equal(f.root.session.deriveMessages()[0].id, first[0].id)
  assert.equal(snapshots(await propose(f)).length, 0, 'visible unchanged state is not appended every step')
})

test('changed facts omit only visible guidance and restore it when the original is compacted', async t => {
  const f = await ready(t)
  const [first] = snapshots(await propose(f))
  const original = f.root.session.append('user/message', first, { surfaceOp: 'append' })
  const write = (expectedRevision, command) => f.runtime.applyInstrument(caller('root'), 'root', { expectedRevision, workflowId: 'flow', ...command }, signal())
  await write(0, { action: 'put-workflow', operationId: 'add-flow', value: workflow })
  const [second] = snapshots(await propose(f, signal(), [], 2))
  assert.ok(body(second).startsWith('Current runtime notices:'))
  f.root.session.append('user/message', second, { surfaceOp: 'append' })
  await write(1, { action: 'put-ticket', operationId: 'add-row', localTicketId: 'A', value: ticket('repair', 'updated-fact') })
  const [third] = snapshots(await propose(f, signal(), [], 3))
  assert.ok(body(third).startsWith('Current runtime notices:'))
  assert.match(body(third), /updated-fact/)
  f.root.session.append('user/message', third, { surfaceOp: 'append' })
  assert.equal(snapshots(await propose(f, signal(), [], 4)).length, 0)
  const summary = createUserMessage({ content: [{ type: 'text', text: body(first) }], source: { kind: 'user' } })
  f.root.session.append('user/message', summary, { surfaceOp: { op: 'replace', startSeq: original.seq, endSeq: original.seq }, sourceEventSeqs: [original.seq] })
  const [restored] = snapshots(await propose(f, signal(), [], 5))
  assert.equal(body(restored), body(first).split('Current runtime notices:')[0] + body(third))
})

test('decision-only updates retain current questions without repeating a visible decision protocol', async t => {
  const f = await ready(t)
  await f.runtime.savePolicy(operator, { ...policy(), workspaceOverrides: { W: { workspace: { decisionOnly: true } } } }, 1, signal())
  const [first] = snapshots(await propose(f))
  assert.match(body(first), /workflows_decision/)
  f.root.session.append('user/message', first, { surfaceOp: 'append' })
  const result = await f.execute('workflows_decision', { request: { action: 'apply', command: { action: 'put-decision',
    workflowId: 'decisions', decisionId: 'colour', operationId: 'ask', expectedRevision: 0,
    value: { question: 'Which colour?', status: 'open', pending: true, addressee: { kind: 'user' } } } } })
  assert.notEqual(result.isError, true)
  const [changed] = snapshots(await propose(f, signal(), [], 2))
  assert.match(body(changed), /Which colour/)
  assert.ok(body(changed).startsWith('Current runtime facts'))
})

test('handoff restores full current facts if the visible protocol disappears after preparation', async t => {
  const f = await ready(t)
  const [first] = snapshots(await propose(f))
  const original = f.root.session.append('user/message', first, { surfaceOp: 'append' })
  await f.runtime.applyInstrument(caller('root'), 'root', { expectedRevision: 0, workflowId: 'flow',
    action: 'put-workflow', operationId: 'add-flow', value: workflow }, signal())
  const prepared = (await propose(f, signal(), [], 2)).messages
  const [short] = prepared
  assert.ok(body(short).startsWith('Current runtime notices:'))
  const summary = createUserMessage({ content: [{ type: 'text', text: 'compacted' }], source: { kind: 'user' } })
  f.root.session.append('user/message', summary, { surfaceOp: { op: 'replace', startSeq: original.seq, endSeq: original.seq }, sourceEventSeqs: [original.seq] })
  const [full] = [...prepared]
  assert.ok(body(full) === body(first).split('Current runtime notices:')[0] + body(short))
  assert.equal(f.runtime.snapshotAdmissible(f.root, '1:2', full), true)
  f.root.session.append('user/message', full, { surfaceOp: 'append' })
  assert.equal(snapshots(await propose(f, signal(), [], 3)).length, 0)
})

test('a native tool batch leaves snapshot publication to the next admitted model step', async t => {
  const f = await ready(t)
  const { ToolStep } = await loadSDK('@deepseek-ai/dsh-tools/pipeline')
  const batch = await f.ctx.tools.execute({ agent: f.root, signal: signal(), toolStep: ToolStep.capture(f.ctx.tools, f.root),
    calls: [1, 2, 3].map(n => ({ type: 'tool-call', id: `batch-${n}`, name: 'workflows_controls', arguments: '{"request":{"action":"read"}}' })),
  })
  assert.equal(batch.results.length, 3)
  assert.ok(batch.results.every(row => !row.result.isError))
  assert.equal(batch.additionalContexts.filter(message => message.source.kind === 'workflows-controls').length, 0)
  assert.deepEqual(f.root.session.deriveMessages(), [])
  const native = createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'ordinary native input' }] })
  const accepted = await propose(f, signal(), [native], 2)
  assert.equal(accepted.messages[0], native)
  assert.equal(snapshots(accepted).length, 1)
  f.root.session.append('user/message', snapshots(accepted)[0], { surfaceOp: 'append' })
  assert.equal(snapshots(await propose(f, signal(), [], 3)).length, 0)
})

test('legacy queued snapshots are replaced once without disturbing original peer contexts', async t => {
  let reject = true, prepared
  const f = await ready(t)
  outerPreStep(t, f, async (_payload, next) => {
    const decision = await next()
    if (!reject) return decision
    prepared = snapshots(decision)
    return { kind: 'reject' }
  })
  const legacy = () => f.mounted.ports.makeSnapshotMessage('obsolete legacy tool-deferred snapshot')
  const peerContext = createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'keep the peer context' }] })
  const contexts = [legacy(), peerContext, legacy()]
  assert.equal((await propose(f, signal(), contexts)).kind, 'reject')
  assert.equal(prepared.length, 1)
  assert.doesNotMatch(body(prepared[0]), /obsolete legacy tool-deferred snapshot/)
  assert.deepEqual(f.root.session.deriveMessages(), [])
  reject = false
  const resumed = await propose(f, signal(), contexts, 2)
  assert.equal(resumed.messages[0], peerContext)
  const retry = snapshots(resumed)
  assert.equal(retry.length, 1)
  assert.equal(body(retry[0]), body(prepared[0]))
  f.root.session.append('user/message', retry[0], { surfaceOp: 'append' })
  assert.equal(snapshots(await propose(f, signal(), [], 2)).length, 0)
})

test('a revalidated exact snapshot in the same admitted batch keeps its original object', async t => {
  const f = await ready(t)
  const [candidate] = snapshots(await propose(f))
  const peer = createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'peer input' }] })
  const accepted = await propose(f, signal(), [candidate, peer, candidate])
  assert.equal(accepted.messages.length, 2)
  assert.equal(accepted.messages[0], candidate)
  assert.equal(accepted.messages[1], peer)
})

test('a child whose assignment is revoked after prepare cannot receive its former task at native admission', async t => {
  const f = await ready(t)
  const create = async command => {
    const current = await f.runtime.readSession(caller('root'), 'root', signal())
    await f.runtime.applyInstrument(caller('root'), 'root', { expectedRevision: current.records.businessRevision, workflowId: 'flow', ...command }, signal())
  }
  await create({ action: 'put-workflow', operationId: 'revoke-flow', value: workflow })
  await create({ action: 'put-ticket', operationId: 'revoke-ticket', localTicketId: 'A', value: ticket('repair', 'FORMER-SCOPE-ONLY') })
  await f.runtime.assign(caller('root'), { sessionId: 'child', workflowId: 'flow', ticketIds: ['A'] }, signal())
  const pre = f.runtime.preStep.bind(f.runtime)
  f.runtime.preStep = async (...args) => {
    const candidates = await pre(...args)
    assert.match(body(candidates[0]), /FORMER-SCOPE-ONLY/)
    await f.runtime.assign(caller('root'), { sessionId: 'child', workflowId: null, ticketIds: [] }, signal())
    return candidates
  }
  const native = createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'keep this request' }] })
  const accepted = await propose({ ...f, root: f.child }, signal(), [native])
  assert.deepEqual(accepted.messages, [native])
})

test('revocation outside the plugin waterfall also fences the exact native message iteration', async t => {
  const f = await ready(t)
  const write = (expectedRevision, command) => f.runtime.applyInstrument(caller('root'), 'root', { expectedRevision, workflowId: 'flow', ...command }, signal())
  await write(0, { action: 'put-workflow', operationId: 'outer-revoke-flow', value: workflow })
  await write(1, { action: 'put-ticket', operationId: 'outer-revoke-ticket', localTicketId: 'A', value: ticket('repair', 'outer scope fixture') })
  await f.runtime.assign(caller('root'), { sessionId: 'child', workflowId: 'flow', ticketIds: ['A'] }, signal())
  const peer = createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'unrelated peer input' }] })
  let messagesBeforeRevocation
  outerPreStep(t, f, async (_payload, next) => {
    const decision = await next()
    assert.match(body(snapshots(decision)[0]), /outer scope fixture/)
    messagesBeforeRevocation = decision.messages // what native copies during proposal
    await f.runtime.assign(caller('root'), { sessionId: 'child', workflowId: null, ticketIds: [] }, signal())
    return decision
  })
  const accepted = await propose({ ...f, root: f.child }, signal(), [peer])
  assert.equal(accepted.kind, 'enter', 'never cancel the unrelated native input')
  assert.deepEqual(accepted.messages, [peer], 'the outer decision carries no revoked candidate')
  assert.deepEqual([...messagesBeforeRevocation], [peer], 'native for-of is fenced even after a previously prepared decision')
})

test('an outer rewrite with the prepared id but a different body cannot consume the exact baseline', async t => {
  let rewrite = true, prepared
  const f = await ready(t)
  outerPreStep(t, f, async (_payload, next) => {
    const decision = await next()
    if (!rewrite) return decision
    prepared = snapshots(decision)[0]
    return { ...decision, messages: decision.messages.map(message => message === prepared
      ? { ...message, content: [{ type: 'text', text: 'synthetic rewritten unrelated body' }] } : message) }
  })
  const altered = await propose(f)
  for (const message of altered.messages) f.root.session.append('user/message', message, { surfaceOp: 'append' })
  assert.equal(f.root.session.deriveMessages()[0].id, prepared.id)
  assert.notEqual(body(f.root.session.deriveMessages()[0]), body(prepared))
  rewrite = false
  const retry = snapshots(await propose(f, signal(), [], 2))
  assert.equal(retry.length, 1)
  assert.equal(body(retry[0]), body(prepared))
})

test('a source-spoofed message with the prepared id and body is not the owned baseline', async t => {
  const f = await ready(t)
  const first = snapshots(await propose(f))[0]
  f.root.session.append('user/message', { ...first, source: { kind: 'user' } }, { surfaceOp: 'append' })
  assert.equal(f.root.session.deriveMessages()[0].id, first.id)
  assert.equal(body(f.root.session.deriveMessages()[0]), body(first))
  const retry = snapshots(await propose(f, signal(), [], 2))
  assert.equal(retry.length, 1)
  assert.equal(retry[0].source.kind, 'workflows-controls')
})

test('Agent replacement and native Session replacement reinstall even when copied old input remains visible', async t => {
  const f = await ready(t)
  const first = snapshots(await propose(f))[0]
  f.root.session.append('user/message', first, { surfaceOp: 'append' })
  assert.equal(snapshots(await propose(f)).length, 0)
  const formerAgent = f.root
  f.root = { ...formerAgent }
  f.agents.set(f.root.id, f.root)
  const replacement = snapshots(await propose(f, signal(), [], 2))
  assert.equal(replacement.length, 1, 'another live Agent does not inherit preparation identity')
  f.root.session.append('user/message', replacement[0], { surfaceOp: 'append' })
  assert.equal(snapshots(await propose(f, signal(), [], 2)).length, 0)
  const formerSession = f.root.session
  f.root.session = createTestSession(f.root.id, formerSession.ownEvents(), formerSession.header)
  assert.ok(f.root.session.deriveMessages().some(message => message.id === replacement[0].id))
  const restored = snapshots(await propose(f, signal(), [], 3))
  assert.equal(restored.length, 1, 'a replacement Session cannot reuse the old live-session proof')
  assert.equal(body(restored[0]), body(replacement[0]))
  assert.equal(f.mounted.ports.snapshotVisible(caller('child'), f.root, restored[0]), false)
})

test('a source read failure retries a short redacted warning after preparation is discarded', async t => {
  let reject = true, prepared
  const f = await ready(t)
  outerPreStep(t, f, async (_payload, next) => {
    const decision = await next()
    if (!reject) return decision
    prepared = snapshots(decision)[0]
    return { kind: 'reject' }
  })
  f.mounted.ports.instrumentStorage.read = async () => { throw new Error('synthetic records temporarily unavailable') }
  assert.equal((await propose(f)).kind, 'reject')
  assert.match(body(prepared), /Instrument state unknown: snapshot-read-failed/)
  reject = false
  const retry = snapshots(await propose(f, signal(), [], 2))
  assert.equal(retry.length, 1)
  assert.equal(body(retry[0]), body(prepared))
  assert.doesNotMatch(body(retry[0]), /synthetic records temporarily unavailable|Current runtime facts/)
  assert.ok(Buffer.byteLength(body(retry[0])) <= 512)
})

test('missing or failing trustworthy visibility conservatively reinstalls freshly consumed state', async t => {
  const f = await fixture(t, { initialPolicy: policy(), known: true })
  const agent = f.agents.get('root')
  agent.session = createTestSession(agent.id, [], agent.session.header)
  const first = await f.runtime.preStep(caller('root'), signal())
  agent.session.append('user/message', first[0], { surfaceOp: 'append' })
  assert.equal(f.ports.snapshotVisible, undefined)
  const retry = await f.runtime.preStep(caller('root'), signal())
  assert.equal(retry.length, 1)
  assert.equal(body(retry[0]), body(first[0]))
  f.ports.snapshotVisible = () => { throw new Error('synthetic unavailable projection') }
  const again = await f.runtime.preStep(caller('root'), signal())
  assert.equal(again.length, 1)
  assert.equal(body(again[0]), body(first[0]))
})

test('fresh child snapshots never reuse owner payload and assignment changes replace the child baseline', async t => {
  const f = await ready(t)
  const descriptor = f.child.session.ownEvents()[0]
  f.child.session = createTestSession(f.child.id, [], f.child.session.header)
  f.child.session.append(descriptor.type, descriptor.data)
  let operation = 0
  const apply = async fields => {
    const view = await f.runtime.readSession(caller('root'), 'root', signal())
    return f.runtime.applyInstrument(caller('root'), 'root', { operationId: 'synthetic-business-' + ++operation,
      expectedRevision: view.records.businessRevision, workflowId: 'flow', ...fields }, signal())
  }
  await apply({ action: 'put-workflow', value: workflow })
  await apply({ action: 'put-ticket', localTicketId: 'A', value: ticket('partial', 'synthetic-alpha-details') })
  await apply({ action: 'put-ticket', localTicketId: 'B', value: ticket('repair', 'synthetic-beta-owner-details') })
  await f.runtime.assign(caller('root'), { sessionId: 'child', workflowId: 'flow', ticketIds: ['A'] }, signal())
  const owner = snapshots(await propose(f))[0]
  f.root.session.append('user/message', owner, { surfaceOp: 'append' })
  const child = snapshots(await propose({ ...f, root: f.child }))
  assert.equal(child.length, 1)
  assert.match(body(child[0]), /synthetic-alpha-details/)
  assert.doesNotMatch(body(child[0]), /synthetic-beta-owner-details/)
  assert.notEqual(child[0].id, owner.id)
  assert.equal(f.mounted.ports.snapshotVisible(caller('child'), f.child, owner), false)
  f.child.session.append('user/message', child[0], { surfaceOp: 'append' })
  assert.equal(snapshots(await propose({ ...f, root: f.child })).length, 0)
  await apply({ action: 'put-ticket', localTicketId: 'A', value: ticket('repair', 'same-scope-update') })
  const [updated] = snapshots(await propose({ ...f, root: f.child }, signal(), [], 3))
  assert.match(body(updated), /same-scope-update/)
  assert.ok(body(updated).startsWith('{"assignment":'))
  f.child.session.append('user/message', updated, { surfaceOp: 'append' })
  await f.runtime.assign(caller('root'), { sessionId: 'child', workflowId: 'flow', ticketIds: ['B'] }, signal())
  const changed = snapshots(await propose({ ...f, root: f.child }, signal(), [], 4))
  assert.equal(changed.length, 1)
  assert.match(body(changed[0]), /^Assigned worker instrument state:/)
  assert.match(body(changed[0]), /synthetic-beta-owner-details/)
  assert.doesNotMatch(body(changed[0]), /synthetic-alpha-details/)
  assert.ok(body(changed[0]).length <= 24000)
})

test('a committed native message projection keeping the id but changing content invalidates the baseline', async t => {
  const projection = { type: 'synthetic/baseline-projection', project(event, context) {
    const original = context.events.find(item => item.seq === event.data.seq).data
    return new Map([[event.data.seq, { ...original, content: [{ type: 'text', text: 'synthetic projected body' }] }]])
  } }
  const f = await ready(t, ({ root }) => { root.session = createTestSession(root.id, [], root.session.header, 0, [projection]) })
  const first = snapshots(await propose(f))[0]
  const event = f.root.session.append('user/message', first, { surfaceOp: 'append' })
  assert.equal(snapshots(await propose(f)).length, 0)
  f.root.session.append(projection.type, { seq: event.seq })
  assert.equal(f.root.session.deriveMessages()[0].id, first.id)
  assert.equal(body(f.root.session.deriveMessages()[0]), 'synthetic projected body')
  assert.equal(body(f.root.session.ownEvents()[event.seq].data), body(first), 'event log content itself remains unchanged')
  const retry = snapshots(await propose(f, signal(), [], 2))
  assert.equal(retry.length, 1)
  assert.equal(body(retry[0]), body(first))
})

test('late Host abort after snapshot preparation retains unchanged state for a new attempt', async t => {
  const stop = new AbortController(), reason = new Error('synthetic late cancellation')
  let abort = true, prepared
  const f = await ready(t)
  outerPreStep(t, f, async (_payload, next) => {
    const decision = await next()
    if (abort) { prepared = snapshots(decision)[0]; stop.abort(reason); _payload.signal.throwIfAborted() }
    return decision
  })
  await assert.rejects(propose(f, stop.signal), error => error === reason)
  assert.ok(prepared)
  assert.deepEqual(f.root.session.deriveMessages(), [])
  abort = false
  const retry = snapshots(await propose(f, signal(), [], 2))
  assert.equal(retry.length, 1)
  assert.equal(body(retry[0]), body(prepared))
})

test('native compaction replacing a visible snapshot reinstalls fresh bounded state despite retained event history', async t => {
  const f = await ready(t)
  const first = snapshots(await propose(f))[0]
  const appended = f.root.session.append('user/message', first, { surfaceOp: 'append' })
  assert.equal(snapshots(await propose(f)).length, 0)
  const summary = createUserMessage({ content: [{ type: 'text', text: 'Compacted unrelated conversation.' }], source: { kind: 'user' } })
  f.root.session.append('user/message', summary, { surfaceOp: { op: 'replace', startSeq: appended.seq, endSeq: appended.seq }, sourceEventSeqs: [appended.seq] })
  assert.ok(f.root.session.ownEvents().some(event => event.type === 'user/message' && event.data.id === first.id))
  assert.ok(!f.root.session.deriveMessages().some(message => message.id === first.id))
  const retry = snapshots(await propose(f, signal(), [], 2))
  assert.equal(retry.length, 1)
  assert.equal(body(retry[0]), body(first))
  assert.ok(body(retry[0]).length <= 24000)
  f.root.session.append('user/message', retry[0], { surfaceOp: 'append' })
  assert.equal(snapshots(await propose(f, signal(), [], 2)).length, 0)
})

test('only a committed recovery can supersede the latest effective warning', async t => {
  const f = await ready(t)
  const storage = f.mounted.ports.instrumentStorage, original = storage.read.bind(storage)
  const fail = async () => { storage.read = async () => { throw new Error('synthetic read outage') }; await f.runtime.serializePolicyPermission(async () => {}) }
  const recover = async () => { storage.read = original; await f.runtime.serializePolicyPermission(async () => {}) }
  const append = message => f.root.session.append('user/message', message, { surfaceOp: 'append' })
  const step = async n => snapshots(await propose(f, signal(), [], n))
  let rejected
  outerPreStep(t, f, async ({ step: n }, next) => {
    const decision = await next()
    if (n !== 3) return decision
    rejected = snapshots(decision)[0]
    return { kind: 'reject' }
  })
  const [initial] = await step(1)
  append(initial)
  await fail()
  const [warning] = await step(2)
  assert.match(body(warning), /^Instrument state stale: snapshot-read-failed/)
  append(warning)
  await recover()
  assert.equal((await propose(f, signal(), [], 3)).kind, 'reject')
  assert.equal(body(rejected), body(initial))
  assert.equal(f.root.session.deriveMessages().at(-1).id, warning.id)
  await fail()
  assert.deepEqual(await step(4), [], 'an aborted recovery did not supersede the still-effective warning')
  await recover()
  const [current] = await step(5)
  assert.equal(body(current), body(initial))
  append(current)
  await fail()
  const [newWarning] = await step(6)
  assert.equal(body(newWarning), body(warning))
  assert.notEqual(newWarning.id, warning.id, 'a real new failure must supersede the committed recovery')
})

async function timeoutFixture(t) {
  let online = true, reads = 0, onBlocked = () => {}
  const f = await ready(t, undefined, (_runtime, ports) => {
    const read = ports.readPolicyGrants.bind(ports)
    ports.readPolicyGrants = () => {
      reads++
      if (online) return read()
      onBlocked()
      return new Promise(() => {})
    }
  })
  const session = f.root.session
  const peer = createUserMessage({ content: [{ type: 'text', text: 'Keep this native business input.' }], source: { kind: 'user' } })
  const source = async available => { online = available; await f.runtime.serializePolicyPermission(async () => {}) }
  const step = async (n, control = signal()) => {
    const decision = await propose(f, control, [peer], n)
    assert.equal(decision.messages[0], peer)
    return snapshots(decision)
  }
  const append = message => session.append('user/message', message, { surfaceOp: 'append' })
  return { f, session, step, source, append, readCount: () => reads, entered: () => new Promise(resolve => { onBlocked = resolve }) }
}

test('a pure timeout and same-action recovery each append zero native snapshots', async t => {
  const { session, step, source, append, readCount, entered } = await timeoutFixture(t)
  const [initial] = await step(1)
  assert.match(body(initial), /Current runtime facts/)
  append(initial)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const beforeTimeout = readCount()
  for (let n = 2; n < 22; n++) {
    await source(false) // invalidate the negative cache to exercise a real read each time
    const blocked = entered(), proposal = step(n)
    await Promise.race([blocked, proposal.then(() => assert.fail('the source did not reach its gate'))])
    t.mock.timers.tick(1000)
    for (const message of await proposal) append(message)
    assert.equal(session.deriveMessages().length, 1, 'healthy append followed by a real silent timeout')
  }
  assert.equal(readCount(), beforeTimeout + 20, 'twenty independent real source reads attempted')
  await source(true)
  for (const message of await step(22)) append(message)
  assert.deepEqual(session.deriveMessages().map(message => message.id), [initial.id])
  const observed = readCount()
  assert.deepEqual(await step(23), [])
  assert.equal(readCount(), observed, 'no second read just to confirm silent recovery')
})

test('cold or compacted visibility does not turn a timeout into a model message', async t => {
  const { f, session, step, source, append } = await timeoutFixture(t)
  await source(false)
  assert.deepEqual(await step(1), [], 'cold first read')
  await source(true)
  const [initial] = await step(2)
  const event = append(initial)
  const summary = createUserMessage({ content: [{ type: 'text', text: 'Compacted.' }], source: { kind: 'user' } })
  session.append('user/message', summary, { surfaceOp: { op: 'replace', startSeq: event.seq, endSeq: event.seq }, sourceEventSeqs: [event.seq] })
  await source(false)
  assert.deepEqual(await step(3), [], 'compacted baseline')
  f.root.session = createTestSession(f.root.id, session.ownEvents(), session.header)
  await source(false)
  assert.deepEqual(await step(4), [], 'replacement native session')
  await source(true)
  const [restored] = await step(5)
  assert.equal(body(restored), body(initial), 'reconstruct only from a verified read')
})

test('a new obligation is sent on the first successful read after timeout', async t => {
  const { f, step, source, append } = await timeoutFixture(t)
  const [initial] = await step(1)
  append(initial)
  const root = caller('root')
  await f.runtime.applyInstrument(root, 'root', { action: 'put-workflow', expectedRevision: 0, operationId: 'timeout-flow', workflowId: 'flow', value: workflow }, signal())
  await f.runtime.applyInstrument(root, 'root', { action: 'put-decision', expectedRevision: 1, operationId: 'timeout-obligation', workflowId: 'flow', decisionId: 'D',
    value: { question: 'NEW-OBLIGATION-AFTER-TIMEOUT', status: 'undecided', pending: true } }, signal())
  await source(false)
  assert.deepEqual(await step(2), [], 'a timeout neither asserts unknown obligations nor clears the pending item')
  await source(true)
  const [changed] = await step(3)
  assert.match(body(changed), /NEW-OBLIGATION-AFTER-TIMEOUT/, 'the first successful changed body is delivered immediately')
  assert.doesNotMatch(body(changed), /consumption-timeout/)
  append(changed)
  assert.deepEqual(await step(4), [])
})

test('a transport ACK does not supersede the visible actionable decision snapshot', async t => {
  const notices = []
  const f = await ready(t, async ({ ctx, root }) => {
    const sessions = createTestSessionStore(ctx)
    root.session = await mountTestSession(ctx, sessions, root.id, { cwd: '/fixture' })
    t.mock.method(sessions, 'flush', async session => { assert.equal(session, root.session); return true })
    root.steer = message => notices.push(message)
  })
  const fence = async () => { await new Promise(setImmediate); await f.runtime.serializePolicyPermission(async () => {}) }
  const append = message => f.root.session.append('user/message', message, { surfaceOp: 'append' })
  const write = (who, expectedRevision, command) => f.runtime.applyInstrument(who, 'root', { expectedRevision, workflowId: 'flow', ...command }, signal())
  await write(caller('root'), 0, { action: 'put-workflow', operationId: 'ack-flow', value: workflow })
  await write(operator, 1, { action: 'put-decision', operationId: 'ack-D', decisionId: 'D',
    value: { question: 'Distinct actionable detail', status: 'undecided', pending: true } })
  await fence()
  const [notice] = notices
  assert.equal(notice.source.kind, 'workflows-controls-notification')
  assert.equal((await f.runtimeStorage.read()).notifications[0].state, 'accepted')
  const [first] = snapshots(await propose(f, signal(), [notice]))
  assert.match(body(first), /Distinct actionable detail/, 'a generic notice cannot stand in for verified decision detail')
  append(first)
  append(notice)
  await fence()
  assert.equal((await f.runtimeStorage.read()).notifications[0].state, 'consumed')
  const explicit = await f.runtime.readSession(caller('root'), 'root', signal())
  assert.equal(explicit.records.decisions[0].value.pending, true)
  assert.deepEqual(explicit.health.find(row => row.scope === 'notifications'), { scope: 'notifications', status: 'current', reason: null })
  for (const message of snapshots(await propose(f, signal(), [], 2))) append(message)
  assert.deepEqual(f.root.session.deriveMessages().map(message => message.id), [first.id, notice.id])
})

test('T opt-out withdraws old model surface on admission, not the events, active holds or explicit reads', async t => {
  const f = await ready(t)
  const { createMessage } = await loadSDK('@deepseek-ai/dsh-llm')
  const { session } = f.root
  const owner = caller('root')
  const write = (expectedRevision, command) => f.runtime.applyInstrument(owner, 'root', { expectedRevision, workflowId: 'flow', ...command }, signal())
  await write(0, { action: 'put-workflow', operationId: 'add-flow', value: workflow })
  await write(1, { action: 'put-ticket', operationId: 'add-row', localTicketId: 'A', value: ticket() })
  const act = (action, generation) => f.runtime.applyTicketWindow(owner, 'root', { operationId: action, workflowId: 'flow',
    localTicketId: 'A', action, ...(generation === undefined ? {} : { generation }) }, signal())
  await act('reserve')
  const save = (injectT, revision) => f.runtime.savePolicy(operator, { ...policy(), policyVersion: 2,
    workspaceOverrides: { W: { windows: { injectT } } } }, revision, signal())
  session.append('turn/start', { turn: 1 })
  const boundary = (type, step) => f.ctx.emit('session/event', session, session.append(type, { turn: 1, step }))
  const admit = async step => {
    const [message] = snapshots(await propose(f, signal(), [], step))
    boundary('step/start', step)
    await Promise.resolve()
    if (step === 1) {
      session.append('system/message', { turn: 1, step, message: createMessage({ role: 'system', content: [],
        source: { kind: 'system-prompt', sections: [] } }) }, { surfaceOp: 'append' })
    }
    session.append('user/message', message, { surfaceOp: 'append' })
    boundary('step/end', step)
    return JSON.parse(body(message).split('Current runtime facts (null means unavailable/unknown, not zero):\n')[1])
  }
  const initial = await admit(1)
  assert.equal(initial.windows.T, undefined)
  await save(true, 1)
  const shown = await admit(2)
  assert.equal(shown.windows.T.used, 1)
  assert.equal(shown.windows.tickets.rows[0].generation, 1)
  assert.equal(shown.tSource.used, 'host window snapshot')
  assert.ok(Number.isSafeInteger(shown.tSource.readAtMs))
  assert.deepEqual(shown.windows.S, initial.windows.S)
  await save(false, 2)
  assert.equal((await admit(3)).windows.T, undefined)
  assert.doesNotMatch(JSON.stringify(session.deriveMessages()), /host window snapshot|ticketWindowSize/)
  assert.match(JSON.stringify([...session.ownEvents()]), /host window snapshot/)
  assert.equal((await f.runtime.readSession(owner, 'root', signal())).windows.T.used, 1)
  await act('release', 1)
  await act('reacquire', 1)
  await save(true, 3)
  assert.equal((await admit(4)).windows.tickets.rows[0].generation, 2)
  session.append('turn/end', { turn: 1, reason: { kind: 'completed' } })
})

test('a visible mapped T refreshes on document revision or loss, not merely a new read time', async t => {
  const owner = caller('root')
  const source = 'plans/B12/delivery.md'
  const document = (revision, stage) => ['## delivery', '```json', JSON.stringify({ batch: 'B12', revision,
    nodes: [{ node: 'D01', stage }] }), '```'].join('\n')
  let text = document(1, 'claimed')
  const f = await ready(t, undefined, (_, ports) => {
    ports.readDeliverySource = async () => ({ root: '/fixture', text })
  })
  await f.runtime.deliveryMap(owner, 'root', { action: 'map', operationId: 'bind', expectedRevision: 0,
    mapping: { workflowId: 'flow', batch: 'B12', source, section: 'delivery', key: ['batch', 'node'], rows: 'nodes',
      display: { stage: 'stage' }, occupancy: { acquire: ['claimed'], release: ['returned'] } } }, signal())
  const read = async step => {
    const [message] = snapshots(await propose(f, signal(), [], step))
    f.root.session.append('user/message', message, { surfaceOp: 'append' })
    return JSON.parse(body(message).split('Current runtime facts (null means unavailable/unknown, not zero):\n')[1])
  }
  assert.equal((await read(1)).tSource, undefined)
  await f.runtime.savePolicy(operator, { ...policy(), policyVersion: 2, workspaceOverrides: { W: { windows: { injectT: true } } } }, 1, signal())
  const first = await read(2)
  assert.equal(first.windows.T.used, 1)
  assert.equal(first.tSource.sources[0].source, source)
  assert.deepEqual(snapshots(await propose(f, signal(), [], 3)), [])
  text = document(2, 'claimed')
  assert.equal((await read(4)).tSource.sources[0].revision, 2)
  text = ''
  const missing = await read(5)
  assert.equal(missing.windows.T, undefined)
  assert.equal(missing.tSource.status, 'unknown')
  text = document(3, 'returned')
  const restored = await read(6)
  assert.equal(restored.windows.T.used, 0)
  assert.equal(restored.tSource.sources[0].revision, 3)
})

test('only an effective policy change in this workspace supersedes its visible snapshot', async t => {
  const f = await ready(t, ({ ctx, agents }) => {
    const other = actualAgent('other', { cwd: '/fixture-B' })
    ctx.workspaceRegistry.add({ id: 'B', path: '/fixture-B', title: 'Fixture B', sessionIds: [other.id] })
    agents.set(other.id, other)
  })
  const overrides = { W: { windows: { injectT: true } } }
  await f.runtime.savePolicy(operator, { ...policy(), policyVersion: 2, workspaceOverrides: overrides }, 1, signal())
  const append = message => f.root.session.append('user/message', message, { surfaceOp: 'append' })
  const [initial] = snapshots(await propose(f))
  append(initial)
  const revisions = async () => (await f.runtime.readPolicy(operator, signal())).revision
  const save = async workspaceOverrides => f.runtime.savePolicy(operator, { ...policy(), policyVersion: 2, workspaceOverrides }, await revisions(), signal())
  const unrelated = await save({ ...overrides, B: { windows: { ticketWindowSize: 23 } } })
  const explicit = await f.runtime.readSession(caller('root'), 'root', signal())
  assert.equal(explicit.policy.configurationRevision, unrelated.revision, 'explicit reads still expose the exact CAS revision')
  assert.equal(explicit.policy.windows.ticketWindowSize, 2)
  const other = f.agents.get('other')
  const [otherSnapshot] = snapshots(await propose({ ...f, root: other }))
  assert.doesNotMatch(body(otherSnapshot), /ticketWindowSize|tSource|"T":/)
  assert.match(body(otherSnapshot), /"S":/)
  assert.equal((await f.runtime.readSession(caller('other'), 'other', signal())).policy.windows.ticketWindowSize, 23)
  assert.deepEqual(snapshots(await propose(f, signal(), [], 2)), [])
  await save({ B: { windows: { ticketWindowSize: 23 } }, W: { windows: { ticketWindowSize: 3, injectT: true } } })
  const [updated] = snapshots(await propose(f, signal(), [], 3))
  assert.match(body(updated), /"ticketWindowSize":3/)
  assert.ok(body(updated).startsWith('Instrument state:'))
  append(updated)
  assert.deepEqual(snapshots(await propose(f, signal(), [], 4)), [])
})

test('role-specific guidance never asks an unassigned child to recover a missing snapshot', async t => {
  const f = await ready(t)
  const child = { ...f, root: f.child }
  const rootCaller = caller('root'), childCaller = caller('child')
  assert.deepEqual(snapshots(await propose(child)), [])
  assert.equal(f.runtime.context(childCaller), '')
  const write = (expectedRevision, command) => f.runtime.applyInstrument(rootCaller, 'root', { expectedRevision, workflowId: 'flow', ...command }, signal())
  await write(0, { action: 'put-workflow', operationId: 'pointer-flow', value: workflow })
  await write(1, { action: 'put-ticket', operationId: 'pointer-ticket', localTicketId: 'A', value: ticket() })
  await f.runtime.assign(rootCaller, { sessionId: 'child', workflowId: 'flow', ticketIds: ['A'] }, signal())
  const [assigned] = snapshots(await propose(child, signal(), [], 2))
  assert.match(body(assigned), /workflows_record/)
  assert.doesNotMatch(body(assigned), /workflows_history|workflows_worktree/)
  assert.match(f.runtime.context(childCaller), /workflows_record/)
  assert.doesNotMatch(f.runtime.context(childCaller), /workflows_history|workflows_worktree|missing or stale/)
  await propose(f)
  assert.match(f.runtime.context(rootCaller), /workflows_history/)
  await f.runtime.assign(rootCaller, { sessionId: 'child', workflowId: null, ticketIds: [] }, signal())
  assert.equal(f.runtime.context(childCaller), '', 'authoritative assignment changes invalidate the pointer')
  const read = await f.runtime.readSession(childCaller, 'child', signal())
  assert.equal(read.records.scope.kind, 'assigned', 'normal explicit reads retain their legal scope')
})

test('a restored assigned child is silent on its first timed-out read', async t => {
  const { f, source, entered } = await timeoutFixture(t)
  const root = caller('root')
  const write = (expectedRevision, command) => f.runtime.applyInstrument(root, 'root', { expectedRevision, workflowId: 'flow', ...command }, signal())
  await write(0, { action: 'put-workflow', operationId: 'cold-child-flow', value: workflow })
  await write(1, { action: 'put-ticket', operationId: 'cold-child-A', localTicketId: 'A', value: ticket('partial', 'COLD-ASSIGNED-DETAIL') })
  await f.runtime.assign(root, { sessionId: 'child', workflowId: 'flow', ticketIds: ['A'] }, signal())
  const descriptor = f.child.session.ownEvents()[0]
  const former = createTestSession(f.child.id, [], f.child.session.header)
  former.append(descriptor.type, descriptor.data)
  f.child.session = createTestSession(f.child.id, former.ownEvents(), former.header)
  const target = { ...f, root: f.child }
  t.mock.timers.enable({ apis: ['setTimeout'] })
  await source(false)
  const blocked = entered(), first = propose(target)
  await Promise.race([blocked, first.then(() => assert.fail('cold assigned read did not reach its gate'))])
  t.mock.timers.tick(1000)
  for (const message of snapshots(await first)) f.child.session.append('user/message', message, { surfaceOp: 'append' })
  assert.deepEqual(f.child.session.deriveMessages(), [])
  await source(true)
  const [recovered] = snapshots(await propose(target, signal(), [], 2))
  assert.match(body(recovered), /COLD-ASSIGNED-DETAIL/)
  assert.doesNotMatch(body(recovered), /Current runtime facts/)
})

test('inherited visible history never replaces a fresh assigned-child baseline', async t => {
  const f = await ready(t)
  const root = caller('root')
  const write = (expectedRevision, command) => f.runtime.applyInstrument(root, 'root', { expectedRevision, workflowId: 'flow', ...command }, signal())
  await write(0, { action: 'put-workflow', operationId: 'inherited-flow', value: workflow })
  await write(1, { action: 'put-ticket', operationId: 'inherited-ticket', localTicketId: 'A', value: ticket('partial', 'Assigned now') })
  const [parent] = snapshots(await propose(f))
  const inherited = f.root.session.append('user/message', parent, { surfaceOp: 'append' })
  const descriptor = f.child.session.ownEvents()[0]
  const parentEvents = f.root.session.ownEvents()
  f.child.session = createTestSession(f.child.id, parentEvents, { ...f.child.session.header, isSeeded: true }, parentEvents.length)
  f.child.session.append(descriptor.type, descriptor.data)
  assert.equal(f.child.session.isOwnSeq(inherited.seq), false)
  assert.equal(f.child.session.deriveMessages()[0].id, parent.id)
  await f.runtime.assign(root, { sessionId: 'child', workflowId: 'flow', ticketIds: ['A'] }, signal())
  const child = { ...f, root: f.child }
  const [assigned] = snapshots(await propose(child))
  assert.match(body(assigned), /Assigned now/)
  assert.doesNotMatch(body(assigned), /Current runtime facts/)
  f.child.session.append('user/message', assigned, { surfaceOp: 'append' })
  assert.deepEqual(snapshots(await propose(child, signal(), [], 2)), [])
})

test('same-author ticket re-observation is silent for both owner and assigned child', async t => {
  const f = await ready(t)
  const root = caller('root'), child = { ...f, root: f.child }
  const descriptor = f.child.session.ownEvents()[0]
  f.child.session = createTestSession(f.child.id, [], f.child.session.header)
  f.child.session.append(descriptor.type, descriptor.data)
  const write = (who, expectedRevision, command) => f.runtime.applyInstrument(who, 'root', { expectedRevision, workflowId: 'flow', ...command }, signal())
  const report = (who, previous, operationId, value) => write(who, previous, { action: 'put-ticket', localTicketId: 'A', operationId, value })
  const both = async step => Promise.all([propose(f, signal(), [], step), propose(child, signal(), [], step)].map(async decision => snapshots(await decision)))
  const append = ([owner, assigned]) => {
    for (const message of owner) f.root.session.append('user/message', message, { surfaceOp: 'append' })
    for (const message of assigned) f.child.session.append('user/message', message, { surfaceOp: 'append' })
  }
  const sharedPrefix = 'x'.repeat(500)
  const same = ticket('partial', sharedPrefix + 'visible only through detail A')
  await write(root, 0, { action: 'put-workflow', operationId: 'semantic-flow', value: workflow })
  await report(root, 1, 'semantic-original', same)
  await f.runtime.assign(root, { sessionId: 'child', workflowId: 'flow', ticketIds: ['A'] }, signal())
  const first = await both(1)
  assert.deepEqual(first.map(messages => messages.length), [1, 1])
  append(first)
  const repeated = await report(root, 2, 'semantic-repeat', same)
  assert.equal(repeated.snapshot.businessRevision, 3, 'audit/CAS revision still advances on a legal new observation')
  assert.deepEqual((await both(2)).map(messages => messages.length), [0, 0], 'the same authored claim is not a new action')
  const changed = ticket('partial', sharedPrefix + 'visible only through detail B')
  await report(root, 3, 'semantic-tail-change', changed)
  const newValue = await both(3)
  assert.deepEqual(newValue.map(messages => messages.length), [1, 1], 'preserve a change beyond each display limit')
  append(newValue)
  await report(operator, 4, 'semantic-new-author', changed)
  const newAuthor = await both(4)
  assert.deepEqual(newAuthor.map(messages => messages.length), [1, 1], 'a different actual source of the claim is meaningful')
  append(newAuthor)
  assert.deepEqual((await both(5)).map(messages => messages.length), [0, 0])
  const decision = operationId => ({ action: 'put-decision', operationId, decisionId: 'D',
    value: { question: 'Authorized follow-through?', status: 'awaiting', awaitingImplementation: true, ticketIds: ['A'] } })
  await write(root, 5, decision('semantic-decision-initial'))
  const obligation = await both(6)
  assert.deepEqual(obligation.map(messages => messages.length), [1, 1])
  append(obligation)
  await write(root, 6, decision('semantic-decision-version'))
  assert.deepEqual((await both(7)).map(messages => messages.length), [1, 1], 'the exact outstanding decision version changes the action')
})

test('a different pending decision is actionable even when the count stays at one', async t => {
  const f = await ready(t), root = caller('root')
  const write = (expectedRevision, command) => f.runtime.applyInstrument(root, 'root', { expectedRevision, workflowId: 'flow', ...command }, signal())
  await write(0, { action: 'put-workflow', operationId: 'swap-flow', value: workflow })
  const decision = (id, question, pending) => ({ action: 'put-decision', operationId: `swap-${id}-${pending}`, decisionId: id,
    value: { question, status: pending ? 'undecided' : 'closed', pending } })
  await write(1, decision('A', 'OLD-PENDING-ITEM', true))
  const [first] = snapshots(await propose(f))
  f.root.session.append('user/message', first, { surfaceOp: 'append' })
  await write(2, decision('A', 'OLD-PENDING-ITEM', false))
  await write(3, decision('B', 'NEW-PENDING-ITEM', true))
  const [second] = snapshots(await propose(f, signal(), [], 2))
  assert.match(body(first), /"pendingDecisionCount":1/)
  assert.match(body(second), /"pendingDecisionCount":1/)
  assert.match(body(second), /NEW-PENDING-ITEM/)
  assert.doesNotMatch(body(second), /OLD-PENDING-ITEM/)
})

test('a rejected recovery in another presentation scope retains the admitted fact-free owner warning', async t => {
  const f = await fixture(t, { initialPolicy: policy(), known: true })
  const root = caller('root'), agent = f.agents.get('root')
  agent.session = createTestSession(agent.id, [], agent.session.header)
  const trusted = (await f.read()).policy
  f.ports.readSessionPolicy = async () => trusted
  f.ports.snapshotVisible = (_caller, exact, message) => exact.session.deriveMessages().some(row => row.id === message.id)
  const read = f.controlsStorage.read.bind(f.controlsStorage)
  const readOffline = async () => { throw new Error('synthetic early policy source outage') }
  const step = n => f.runtime.preStep(root, signal(), [], `2:${n}`)
  f.controlsStorage.read = readOffline
  const [unavailable] = await step(1)
  assert.match(body(unavailable), /^Instrument context unavailable: internal-error/)
  agent.session.append('user/message', unavailable, { surfaceOp: 'append' })
  f.controlsStorage.read = read
  const [recovery] = await step(2) // prepared, never appended by the outer listener
  assert.match(body(recovery), /Current runtime facts/)
  f.controlsStorage.read = readOffline
  try { assert.deepEqual(await step(3), []) } finally { f.controlsStorage.read = read }
})

test('append-only growth preserves a proven immutable native surface without walking it again', async t => {
  const f = await ready(t)
  const [first] = snapshots(await propose(f))
  const session = f.root.session, nativeDerive = session.deriveMessages.bind(session)
  let materializations = 0
  session.deriveMessages = () => { materializations++; return nativeDerive() }
  session.append('user/message', first, { surfaceOp: 'append' })
  const visible = () => f.mounted.ports.snapshotVisible(caller('root'), f.root, first)
  assert.equal(visible(), true)
  assert.equal(materializations, 1)
  for (let i = 0; i < 100; i++) {
    session.append('user/message', createUserMessage({ content: [{ type: 'text', text: 'other native message' }], source: { kind: 'user' } }), { surfaceOp: 'append' })
    assert.equal(visible(), true)
  }
  assert.equal(materializations, 1, 'positive proof survives pure append, not replacements or projections')
})

test('a prepared-cache hit is counted separately and does not report a second timed refresh', async t => {
  const samples = []
  const f = await ready(t, undefined, (_runtime, ports) => { ports.reportConsumptionTiming = sample => samples.push(sample) })
  const [initial] = snapshots(await propose(f))
  f.root.session.append('user/message', initial, { surfaceOp: 'append' })
  assert.deepEqual(snapshots(await propose(f, signal(), [], 2)), [])
  assert.deepEqual(samples.map(({ mode, outcome }) => [mode, outcome]), [['refresh', 'current'], ['prepared-cache', 'current']])
  const [refresh] = samples
  for (const value of [refresh.frontierWaitMs, refresh.queueWaitMs, refresh.projectionMs, refresh.readMs, refresh.verifyMs, refresh.renderMs]) assert.ok(typeof value === 'number' && value >= 0)
  assert.equal(refresh.budgetTimerLatenessMs, null, 'no firing is not a zero-latency timer measurement')
})
