import assert from 'node:assert/strict'
import { test } from 'node:test'
import { actualAgent, caller, mountedFixture, policy, sdk, signal, teamFixture } from './fixtures/runtime-host.mjs'
import { createTestSession } from './fixtures/session-sdk.mjs'

const factsMarker = 'Current runtime facts (null means unavailable/unknown, not zero):\n'
const owned = decision => decision.messages.filter(message => message.source.kind === 'workflows-controls')
const body = message => message.content[0].text
const facts = message => JSON.parse(body(message).split(factsMarker)[1])
const propose = (f, step, messages = [], agent = f.root) => f.ctx.waterfall('agent/pre-step',
  { agent, messages, turn: 1, step, signal: signal() }, async () => ({ kind: 'enter', messages }))
const confirm = (f, message) => f.root.session.append('user/message', message, { surfaceOp: 'append' })

async function seedLegacyReferences(f, titles) {
  const root = caller('root')
  const write = (expectedRevision, command) => f.runtime.seedLegacyIdentity(root, 'root', { workflowId: 'flow', expectedRevision, ...command }, signal())
  await write(0, { action: 'put-workflow', operationId: 'flow', value: { title: 'Assignments', axes: [] } })
  for (const [index, localTicketId] of ['A', 'B'].entries()) {
    await write(index + 1, { action: 'put-task-reference', operationId: 'ref-' + localTicketId, localTicketId,
      value: { source: { kind: 'unverified' }, locator: 'task#' + localTicketId, ...(titles && { label: titles[index] }) } })
  }
}

async function host(t, lister = { async listDescendants() { return [] } }, configureTeam, seedUnits) {
  const f = await mountedFixture(t, { seedUnits, async configureBeforeMount({ ctx, agents, root, child }) {
    const sibling = actualAgent('sibling', { parent: 'root', managed: true })
    const spare = actualAgent('spare', { parent: 'root', managed: true })
    agents.set(sibling.id, sibling); agents.set(spare.id, spare)
    for (const agent of [root, child, sibling, spare]) {
      const descriptor = agent.session.ownEvents()[0]
      agent.session = createTestSession(agent.id, [], agent.session.header)
      if (descriptor !== undefined) agent.session.append(descriptor.type, descriptor.data)
      agent.status = agent === child ? 'running' : 'idle'
    }
    if (lister !== null) ctx.provide('subagents', lister)
    configureTeam?.({ ctx, agents, root, child })
  } })
  if (seedUnits) return f
  const initial = configureTeam === undefined ? policy() : policy(undefined, { display: { inputSummary: true } })
  await f.saveEnabledFixturePolicy({ ...initial, policyVersion: 2, workspaceOverrides: { W: { windows: { injectT: true } } } })
  return f
}

async function ready(t, lister, configureTeam, seed) {
  const f = await host(t, lister, configureTeam)
  await seed?.(f)
  return f
}

function assertNoOccupancy(message) {
  const view = facts(message)
  assert.equal(view.references.T, 2, 'the configured T reference remains independent of task and run counts')
  assert.equal(view.windows.T, undefined)
  assert.equal(view.windows.tickets, undefined)
  assert.equal(view.ticketCloseout, undefined)
  assert.doesNotMatch(body(message), /pendingDispatches|runningCoverage|window-ticket|workflows_window|pendingRelease/)
}

test('running engineering and bibliography tasks do not turn a status question into dispatch in either mode', async t => {
  let board
  const titles = ['Engineering: verify a build', 'Bibliography: check citations']
  const f = await ready(t, null, host => {
    host.agents.get('sibling').status = 'running'
    board = teamFixture(host, { enabled: false })
  }, f => seedLegacyReferences(f, titles))
  const question = sdk.createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'Status only. Do not resume or delegate the whole ticket.' }] })
  for (const step of [1, 2]) {
    if (step === 2) board.setMode(true)
    const decision = await propose(f, step, [question])
    assert.equal(decision.messages[0], question)
    if (step === 2) {
      assert.deepEqual(owned(decision), [])
      assert.equal(board.reads, 0)
      continue
    }
    const [message] = owned(decision)
    assert.ok(message, 'expected a current snapshot at step ' + step)
    const view = facts(message)
    assert.equal(view.team, undefined)
    assertNoOccupancy(message)
    assert.equal(view.records.taskReferences, undefined)
    assert.equal(view.windows.S.used, 2)
    assert.doesNotMatch(body(message).split(factsMarker)[0], /Root closeout|take it yourself|dispatch one|delegate the whole ticket|helper slots|require commit|after integration|ready successors/i)
    confirm(f, message)
  }
})

test('native settlement retains message order without deriving dispatch from a same-count roster change', async t => {
  const f = await ready(t)
  const [first] = owned(await propose(f, 1))
  assert.equal(facts(first).windows.S.used, 1)
  assertNoOccupancy(first)
  assert.doesNotMatch(body(first), /Root closeout:|dispatch[/]resume|take it yourself|finish held tickets before|Whole-ticket stop|delegate the whole ticket/i)
  confirm(f, first)

  f.child.status = 'idle'
  f.agents.get('sibling').status = 'running'
  const settled = sdk.createUserMessage({ source: { kind: 'subagent-settled', form: 'notice', senderSessionId: 'child', stopReason: 'completed', summary: 'Settled' },
    content: [{ type: 'text', text: 'A validation slice returned.' }] })
  const peer = sdk.createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'Keep native order.' }] })
  const decision = await propose(f, 2, [settled, peer])
  assert.equal(decision.messages[0], settled)
  assert.equal(decision.messages[1], peer)
  assert.deepEqual(owned(decision), [], 'an assignment is not a per-task run or occupancy signal')
  assert.ok(f.root.session.deriveMessages().some(m => m.id === first.id && body(m) === body(first)))
  f.agents.get('sibling').status = 'idle'
  const [changed] = owned(await propose(f, 3))
  assert.equal(facts(changed).windows.S.used, 0)
  assertNoOccupancy(changed)
  assert.ok(body(changed).startsWith('Current runtime notices:'))
  confirm(f, changed)
  assert.equal(owned(await propose(f, 4)).length, 0, 'the equivalent effective snapshot is visible')
})

test('a legal outer copy retains the publication check when the live roster changes', async t => {
  const f = await ready(t)
  const [first] = owned(await propose(f, 1))
  confirm(f, first)
  const sibling = f.agents.get('sibling')
  sibling.status = 'running'
  const settled = sdk.createUserMessage({ source: { kind: 'subagent-settled', form: 'notice', senderSessionId: 'child', stopReason: 'completed', summary: 'Settled' },
    content: [{ type: 'text', text: 'A settlement must still reach root.' }] })
  t.after(f.ctx.on('agent/pre-step', async ({ step }, next) => {
    const decision = await next()
    if (step !== 2) return decision
    const messages = decision.messages.slice()
    assert.equal(messages.length, 2, 'candidate is initially admissible')
    f.child.status = 'running'; sibling.status = 'idle'
    return { ...decision, messages }
  }, { prepend: true }))
  const accepted = []
  for (const message of (await propose(f, 2, [settled])).messages) { confirm(f, message); accepted.push(message) }
  assert.deepEqual(accepted, [settled], 'only the native message remains eligible at append')
  assert.equal(owned(await propose(f, 3)).length, 0, 'the fresh equivalent baseline needs no replacement')
})

test('unassigned runs count toward S but do not widen task reference access', async t => {
  const f = await ready(t, undefined, undefined, seedLegacyReferences)
  f.agents.get('spare').status = 'running'
  const [partial] = owned(await propose(f, 1))
  assert.equal(facts(partial).windows.S.countKnown, true)
  assert.equal(facts(partial).windows.S.used, 2)
  assertNoOccupancy(partial)
  assert.equal(facts(partial).records.taskReferences, undefined)
  for (const agent of [f.root, f.child]) assert.equal(f.ctx.tools.get('workflows_record', agent), undefined)
  assert.deepEqual(await f.runtime.preStep(caller('child'), signal(), [], 'direct:1'), [])
  confirm(f, partial)
  f.child.status = f.agents.get('spare').status = 'idle'
  const [zero] = owned(await propose(f, 2))
  assert.equal(facts(zero).windows.S.used, 0)
  assert.equal(facts(zero).windows.S.countKnown, true)
  assertNoOccupancy(zero)
})

test('an unproved zero remains a lower bound; there is no ticket lease continuation', async t => {
  const f = await ready(t, null)
  f.child.status = 'idle'
  const [initial] = owned(await propose(f, 1))
  assert.equal(facts(initial).windows.S.used, 0)
  assert.equal(facts(initial).windows.S.countKnown, false)
  assertNoOccupancy(initial)
  assert.equal(f.ctx.tools.get('workflows_window', f.root), undefined)
  assert.equal(f.ctx.tools.get('workflows_record', f.root), undefined)
})

test('a cold reopen does not project archived task identities or changes to long labels', async t => {
  const f = await host(t)
  await seedLegacyReferences(f)
  const who = caller('root')
  const ids = Array.from({ length: 8 }, (_, index) => String(index) + '-extra-ticket'.repeat(16))
  const declare = (target, localTicketId, expectedRevision, label) => target.runtime.seedLegacyIdentity(who, 'root', {
    action: 'put-task-reference', workflowId: 'flow', localTicketId, expectedRevision, operationId: 'extra-ref-' + expectedRevision,
    value: { source: { kind: 'unverified' }, locator: 'task#extra', label },
  }, signal())
  for (const [index, id] of ids.entries()) await declare(f, id, index + 3, 'Initial')
  const [initial] = owned(await propose(f, 1))
  confirm(f, initial)
  assert.equal(facts(initial).records.taskReferences, undefined)
  assert.doesNotMatch(body(initial), /task#|Initial|extra-ticket|workflows_record/)
  // The second input is a separate historical snapshot, not a write to the live session.
  const reopened = await host(t, undefined, undefined, f.snapshotUnits())
  await declare(reopened, ids.at(-1), ids.length + 3, 'Updated')
  const [changed] = owned(await propose(reopened, 2))
  assert.equal(facts(changed).records.taskReferences, undefined)
  assert.doesNotMatch(body(changed), /Updated|task#|extra-ticket|workflows_record/)
  assertNoOccupancy(changed)
})
