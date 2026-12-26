import assert from 'node:assert/strict'
import { test } from 'node:test'
import { actualAgent, caller, loadSDK, mountedFixture, operator, policy, sdk, signal, teamFixture, ticket, workflow } from './fixtures/runtime-host.mjs'
import { executeRegistryTool } from './fixtures/nested-tool.mjs'
import { createTestSession } from './fixtures/session-sdk.mjs'

const factsMarker = 'Current runtime facts (null means unavailable/unknown, not zero):\n'
const owned = decision => decision.messages.filter(message => message.source.kind === 'workflows-controls')
const body = message => message.content[0].text
const facts = message => JSON.parse(body(message).split(factsMarker)[1])
const propose = (f, step, messages = [], agent = f.root) => f.ctx.waterfall('agent/pre-step',
  { agent, messages, turn: 1, step, signal: signal() }, async () => ({ kind: 'enter', messages }))
const confirm = (f, message) => f.root.session.append('user/message', message, { surfaceOp: 'append' })

async function ready(t, lister = { async listDescendants() { return [] } }, configureTeam) {
  const f = await mountedFixture(t, { delegate: true, async configureBeforeMount({ ctx, agents, root, child }) {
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
  const initial = configureTeam === undefined ? policy() : policy(undefined, { display: { inputSummary: true } })
  await f.saveEnabledFixturePolicy({ ...initial, policyVersion: 2, workspaceOverrides: { W: { windows: { injectT: true } } } })
  const root = caller('root')
  const write = (expectedRevision, command) => f.runtime.applyInstrument(root, 'root', { workflowId: 'flow', expectedRevision, ...command }, signal())
  await write(0, { action: 'put-workflow', operationId: 'flow', value: workflow })
  for (const [index, localTicketId] of ['A', 'B'].entries()) {
    await write(index + 1, { action: 'put-ticket', operationId: 'ticket-' + localTicketId, localTicketId, value: ticket() })
    await f.runtime.applyTicketWindow(root, 'root', { operationId: 'hold-' + localTicketId, workflowId: 'flow', action: 'reserve', localTicketId }, signal())
  }
  await f.runtime.assign(root, { sessionId: 'child', workflowId: 'flow', ticketIds: ['A'] }, signal())
  await f.runtime.assign(root, { sessionId: 'sibling', workflowId: 'flow', ticketIds: ['B'] }, signal())
  return f
}

const dispatchRows = message => facts(message).ticketCloseout.rows.map(row => [row.workflowId, row.localTicketId, row.generation, row.runningCoverage])

test('Team v1 counts distinct responsible members and refreshes same-count reassignments', async t => {
  const task = (id, ownerId, status = 'in_progress') => ({ id, ownerId, status, revision: 1, description: 'do not copy this task body' })
  let board
  const firstTasks = [task('task-1', 'child'), task('task-2', 'child'), task('task-3', 'sibling'), task('task-4', 'root'), task('task-5', 'spare', 'completed')]
  const f = await ready(t, null, host => { board = teamFixture(host, { tasks: firstTasks }) })
  const read = () => f.runtime.readInputProgress(operator, 'root', signal())
  const [first] = owned(await propose(f, 1))
  assert.equal(facts(first).team.used, 2)
  assert.equal(facts(first).team.delivery.review, 2)
  assert.equal(facts(first).windows.runningDiagnostic.count, 1)
  assert.deepEqual(dispatchRows(first).find(row => row[1] === 'B'), ['flow', 'B', 1, 'unknown'])
  assert.doesNotMatch(body(first), /do not copy this task body|Root closeout:/)
  assert.equal((await read()).team.used, 2)
  const detail = await f.runtime.readSession(operator, 'root', signal())
  assert.deepEqual(detail.team.members.map(row => [row.ownerId, row.taskIds]), [['child', ['task-1', 'task-2']], ['sibling', ['task-3']]])
  confirm(f, first)
  const sameCount = firstTasks.map(row => row.id === 'task-3' ? { ...row, ownerId: 'spare', revision: 2 } : row)
  board.setTasks(sameCount)
  const [changed] = owned(await propose(f, 2))
  assert.notEqual(changed?.id, undefined, 'the same M with a different assignee delivers once')
  assert.equal(facts(changed).team.used, 2)
  confirm(f, changed)
  board.setTasks(sameCount.map(row => ({ ...row, revision: row.revision + 1 })))
  assert.deepEqual(owned(await propose(f, 3)), [], 'revision-only changes do not redeliver')
  board.setTasks([])
  assert.equal((await read()).team.used, 0)
  const [empty] = owned(await propose(f, 4))
  assert.equal(facts(empty).team.used, 0); confirm(f, empty)
  board.unavailable = true
  board.setTasks([])
  const [unknown] = owned(await propose(f, 5))
  assert.equal(facts(unknown).team.used, null)
  assert.equal(facts(unknown).team.delivery.owners, null)
  const unavailable = await read()
  assert.equal(unavailable.team.used, null)
  assert.equal(unavailable.windows.T.used, 2)
  confirm(f, unknown)
  board.unavailable = false; board.setTasks(firstTasks)
  const peer = sdk.createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'Preserve this message.' }] })
  t.after(f.ctx.on('agent/pre-step', async ({ step }, next) => {
    const decision = await next()
    if (step !== 6) return decision
    const messages = decision.messages.slice()
    assert.equal(messages.length, 2)
    board.setTasks(sameCount)
    return { ...decision, messages }
  }, { prepend: true }))
  assert.deepEqual([...((await propose(f, 6, [peer])).messages)], [peer], 'late same-count reassignment fences the candidate, not native input')
  assert.equal(owned(await propose(f, 7)).length, 1, 'the next request can publish the new board')
})


test('Team v2 fences linked reports by role, task revision, mode and held T generation', async t => {
  let board, helper
  const first = { id: 'task-a', status: 'pending', ready: true, revision: 1 }
  const f = await ready(t, null, host => {
    helper = actualAgent('helper', { parent: 'child', managed: true })
    helper.status = 'idle'; host.agents.set(helper.id, helper)
    board = teamFixture(host, { tasks: [first] })
  })
  const { runtime, child, root, agents, ctx } = f
  const cmd = (agent, request) => f.execute('workflows_team', { request }, agent)
  const ok = async (agent, request) => {
    const result = await cmd(agent, request); assert.notEqual(result.isError, true, JSON.stringify(result)); return result.value
  }
  const base = { action: 'link', workflowId: 'flow', localTicketId: 'A', generation: 1, taskId: first.id, taskRevision: 1 }
  const status = { action: 'status', taskId: first.id }
  const link = await ok(root, base)
  assert.deepEqual(await ok(root, base), link)
  assert.equal((await cmd(root, { ...base, localTicketId: 'B' })).isError, true)
  assert.equal((await cmd(child, status)).isError, true)
  const task = { ...first, status: 'in_progress', ready: false, ownerId: child.id, revision: 2 }
  const helperTask = { id: 'task-helper', status: 'in_progress', ownerId: helper.id, revision: 1 }
  board.setTasks([task, helperTask])
  const receipt = await ok(child, status)
  assert.deepEqual(Object.keys(receipt).sort(), ['generation','linkId','modeToken','report','reportRevision','taskId','taskRevision'])
  assert.equal((await cmd(helper, status)).isError, true)
  assert.equal((await cmd(root, status)).isError, true)
  const report = { action: 'report', linkId: receipt.linkId, modeToken: receipt.modeToken, generation: 1, taskId: task.id, taskRevision: 2, expectedReportRevision: 0,
    report: { state: 'waiting', condition: 'fixture input', notifier: 'peer', resume: 'review and retest' } }
  assert.equal((await cmd(child, { ...report, authorSessionId: root.id })).isError, true)
  const saved = await ok(child, report)
  assert.deepEqual(await ok(child, report), saved)
  const prompt = agent => ctx.systemPrompt.assemble({ scope: agent, agent, toolStep: sdk.ToolStep.capture(ctx.tools, agent), signal: signal(), modelSelection: { provider: 'test', model: 'test' } }).then(value => JSON.stringify(value))
  const memberPrompt = await prompt(child)
  assert.match(memberPrompt, /Current verified linked Team tasks.*task-a.*waiting/)
  assert.doesNotMatch(memberPrompt, /report only significant progress|keep sending essential handoffs/)
  assert.match(memberPrompt, /workflows_team status.*reportRevision/)
  assert.doesNotMatch(memberPrompt, /fixture input|review and retest|task-helper/)
  assert.doesNotMatch(await prompt(helper), /Current verified linked Team tasks/)
  const show = async () => (await runtime.readSession(operator, root.id, signal())).team.delivery
  let delivery = await show()
  assert.equal(delivery.owners, 1); assert.equal(delivery.waiting, 1); assert.equal(delivery.review, 1)
  assert.equal(delivery.rows.find(row => row.localTicketId === 'A').activity, 'owner-running')
  assert.equal((await runtime.readInputProgress(operator, root.id, signal())).team.used, 2)
  const [notice] = owned(await propose(f, 1)); assert.ok(notice); confirm(f, notice)
  board.setTasks([task, { ...helperTask, revision: 2, status: 'completed' }])
  assert.deepEqual(owned(await propose(f, 2)), [], 'routine helper task completion does not repeat a Lead snapshot')
  const captured = sdk.ToolStep.capture(ctx.tools, child)
  board.setTasks([{ ...task, ownerId: 'sibling', revision: 3 }, helperTask])
  assert.equal((await cmd(child, report)).isError, true)
  assert.equal((await executeRegistryTool(ctx, { name: 'workflows_team', arguments: { request: report }, callId: 'stale-Team', agent: child, signal: signal(), toolStep: captured }, loadSDK)).isError, true)
  assert.equal((await ok(agents.get('sibling'), status)).report, null)
  assert.doesNotMatch(await prompt(child), /Current verified linked Team tasks/)
  const [moved] = owned(await propose(f, 3)); assert.ok(moved); confirm(f, moved)
  assert.equal(facts(moved).team.delivery.rows.find(row => row.taskId === task.id).ownerId, 'sibling')
  board.setTasks([{ ...task, revision: 4 }, helperTask])
  assert.equal((await ok(child, status)).report, null, 'A→B→A does not revive a previous report')
  const newReport = { ...report, taskRevision: 4 }
  await ok(child, newReport)
  board.setMode(false); board.setMode(true)
  const fresh = await ok(child, status)
  assert.equal(fresh.report, null, 'reenabling Team does not revive prior reports')
  assert.notEqual(fresh.modeToken, receipt.modeToken)
  assert.equal((await cmd(child, newReport)).isError, true, 'old request cannot restore the report')
  assert.equal((await cmd(child, { ...newReport, report: { state: 'candidate', evidence: 'late' } })).isError, true)
  assert.equal((await ok(child, status)).report, null)
  await ok(child, { ...newReport, modeToken: fresh.modeToken })
  assert.equal((await cmd(child, newReport)).isError, true, 'check mode even on identical content')
  board.unavailable = true; board.setTasks([{ ...task, revision: 4 }, helperTask])
  delivery = await show()
  assert.equal(delivery.owners, null); assert.equal(delivery.waiting, null); assert.ok(delivery.rows.every(row => row.activity === 'unknown' && row.report === null))
  assert.equal((await cmd(child, status)).isError, true)
  board.unavailable = false; board.setTasks([{ ...task, revision: 4 }, helperTask])
  for (const action of ['release', 'reacquire']) await runtime.applyTicketWindow(caller(root.id), root.id, { action, operationId: action + '-a', workflowId: 'flow', localTicketId: 'A', generation: 1 }, signal())
  assert.equal((await cmd(child, newReport)).isError, true)
  assert.equal((await show()).rows.find(row => row.localTicketId === 'A').activity, 'unlinked')
  const next = await ok(root, { ...base, generation: 2, taskRevision: 4 })
  assert.notEqual(next.linkId, link.linkId)
  const unlink = { action: 'unlink', taskId: task.id, generation: 2, linkId: next.linkId, taskRevision: 4 }
  assert.equal((await cmd(root, { ...unlink, linkId: link.linkId })).isError, true)
  assert.deepEqual(await ok(root, unlink), await ok(root, unlink))
  assert.equal((await cmd(child, status)).isError, true)
})

test('Team keeps unlinked and incomplete run coverage visible without declaring an idle owner stopped', async t => {
  const task = { id: 'reading-list', status: 'in_progress', ownerId: 'child', revision: 1 }
  const f = await ready(t, null, host => {
    teamFixture(host, { tasks: [task] })
    host.child.status = 'idle'
    host.ctx.get('subagents').listChildren = async () => { throw new Error('incomplete roster') }
  })
  await f.runtime.teamAction(caller('root'), { action: 'link', workflowId: 'flow', localTicketId: 'A', generation: 1, taskId: task.id, taskRevision: task.revision }, signal())
  const [message] = owned(await propose(f, 1))
  const { team, windows } = facts(message)
  assert.equal(windows.runningDiagnostic.countKnown, false)
  assert.deepEqual(team.delivery.rows.map(row => [row.localTicketId, row.ownerId, row.activity]),
    [['A', 'child', 'unknown'], ['B', null, 'unlinked']])
  assert.equal(team.delivery.review, 2)
  assert.match(body(message), /Team review:.*unknown/i)
  assert.doesNotMatch(body(message), /no visible run|no current waiting|before resuming/i)
})

test('running engineering and bibliography tasks do not turn a status question into dispatch in either mode', async t => {
  let board
  const f = await ready(t, null, host => {
    host.agents.get('sibling').status = 'running'
    board = teamFixture(host, { enabled: false })
  })
  const titles = ['Engineering: verify a build', 'Bibliography: check citations']
  for (const [i, localTicketId] of ['A', 'B'].entries()) {
    await f.runtime.applyInstrument(caller('root'), 'root', { action: 'put-ticket', workflowId: 'flow', localTicketId,
      operationId: 'title-' + localTicketId, expectedRevision: 3 + i, value: { ...ticket(), title: titles[i] } }, signal())
  }
  const question = sdk.createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'Status only. Do not resume or delegate the whole ticket.' }] })
  for (const step of [1, 2]) {
    if (step === 2) {
      board.setMode(true)
      // Mode changes refresh tool visibility asynchronously. Observe the effective role before admission.
      assert.equal((await f.runtime.readInputProgress(operator, 'root', signal())).team.role, 'lead')
    }
    const decision = await propose(f, step, [question])
    assert.equal(decision.messages[0], question)
    const [message] = owned(decision)
    assert.ok(message, 'expected a current snapshot at step ' + step)
    const view = facts(message)
    assert.equal(view.team?.role, step === 1 ? undefined : 'lead')
    assert.equal(view.windows.T.used, 2)
    assert.deepEqual(view.records.tickets.rows.map(row => row.value.title), titles)
    assert.deepEqual(dispatchRows(message), [['flow', 'A', 1, 'running'], ['flow', 'B', 1, 'running']])
    assert.doesNotMatch(body(message).split(factsMarker)[0], /Root closeout|take it yourself|dispatch one|delegate the whole ticket|helper slots|require commit|after integration|ready successors/i)
    confirm(f, message)
  }
})

test('the admitted native settlement prioritizes a same-count change in per-ticket running coverage', async t => {
  const f = await ready(t)
  const first = owned(await propose(f, 1))
  assert.equal(first.length, 1)
  assert.equal(facts(first[0]).windows.S.used, 1)
  assert.deepEqual(dispatchRows(first[0]), [['flow', 'B', 1, 'none'], ['flow', 'A', 1, 'running']])
  confirm(f, first[0])

  f.child.status = 'idle'
  f.agents.get('sibling').status = 'running'
  const settled = sdk.createUserMessage({ source: { kind: 'subagent-settled', form: 'notice', senderSessionId: 'child', stopReason: 'completed', summary: 'Settled' },
    content: [{ type: 'text', text: 'A validation slice returned.' }] })
  const peer = sdk.createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'Keep native order.' }] })
  const decision = await propose(f, 2, [settled, peer])
  assert.equal(decision.messages[0], settled)
  assert.equal(decision.messages[1], peer)
  const changed = owned(decision)
  assert.equal(changed.length, 1)
  assert.equal(facts(changed[0]).windows.S.used, 1)
  assert.deepEqual(dispatchRows(changed[0]), [['flow', 'A', 1, 'none'], ['flow', 'B', 1, 'running']])
  assert.equal(facts(changed[0]).ticketCloseout.nativePendingCoverage, 'unknown')
  assert.deepEqual(facts(changed[0]).ticketCloseout.rows.map(row => row.pendingDispatches), [0, 0])
  const guidance = body(first[0]).split(factsMarker)[0]
  assert.ok(f.root.session.deriveMessages().some(m => m.id === first[0].id && body(m) === body(first[0])))
  assert.ok(body(changed[0]).startsWith('Current runtime notices:'))
  assert.doesNotMatch(body(changed[0]).split(factsMarker)[0], /runningCoverage|pendingDispatches/)
  assert.doesNotMatch(guidance, /Root closeout:|dispatch[/]resume|take it yourself|finish held tickets before|Whole-ticket stop|delegate the whole ticket/i)
  assert.match(guidance, /runningCoverage.*none.*unknown/)
  assert.match(guidance, /pendingDispatches.*managed.*native inbox.*unknown/i)
  confirm(f, changed[0])
  assert.equal(owned(await propose(f, 3)).length, 0, 'the equivalent effective snapshot is visible')
})

test('a legal outer copy retains the publication check when the live roster changes', async t => {
  const f = await ready(t)
  const [first] = owned(await propose(f, 1))
  confirm(f, first)
  const sibling = f.agents.get('sibling')
  f.child.status = 'idle'; sibling.status = 'running'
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

test('known running members without an association preserve unknown; authorized continuation shares that cut', async t => {
  const f = await ready(t)
  f.agents.get('spare').status = 'running'
  const [partial] = owned(await propose(f, 1))
  assert.equal(facts(partial).windows.S.countKnown, true)
  assert.equal(facts(partial).windows.S.used, 2)
  assert.deepEqual(dispatchRows(partial), [['flow', 'B', 1, 'unknown'], ['flow', 'A', 1, 'running']])
  const locator = facts(partial).ticketCloseout.query
  const read = agent => f.execute(locator.tool, { request: { action: locator.action, query: locator.query } }, agent)
  const rootRead = await read(f.root)
  assert.notEqual(rootRead.isError, true, rootRead.error?.message)
  assert.deepEqual(rootRead.value.rows.map(row => [row.localTicketId, row.runningCoverage]).sort(), [['A', 'running'], ['B', 'unknown']])
  const workerRead = await read(f.child)
  assert.notEqual(workerRead.isError, true, workerRead.error?.message)
  assert.deepEqual(workerRead.value.rows.map(row => [row.localTicketId, row.runningCoverage]), [['A', undefined]])
  const [worker] = await f.runtime.preStep(caller('child'), signal(), [], 'direct:1')
  assert.doesNotMatch(body(worker), /Root closeout|ticketCloseout|runningCoverage/)

  confirm(f, partial)
  f.child.status = f.agents.get('spare').status = 'idle'
  const [zero] = owned(await propose(f, 2))
  assert.equal(facts(zero).windows.S.used, 0)
  assert.equal(facts(zero).windows.S.countKnown, true)
  assert.deepEqual(dispatchRows(zero), [['flow', 'A', 1, 'none'], ['flow', 'B', 1, 'none']])
})

test('unproved zero is unknown, and release/reacquire changes the held generation', async t => {
  const f = await ready(t, null)
  f.child.status = 'idle'
  const [initial] = owned(await propose(f, 1))
  assert.equal(facts(initial).windows.S.used, 0)
  assert.equal(facts(initial).windows.S.countKnown, false)
  assert.deepEqual(dispatchRows(initial), [['flow', 'A', 1, 'unknown'], ['flow', 'B', 1, 'unknown']])
  confirm(f, initial)
  for (const action of ['release', 'reacquire']) await f.runtime.applyTicketWindow(caller('root'), 'root',
    { action, workflowId: 'flow', localTicketId: 'A', generation: 1, operationId: 'A-' + action }, signal())
  const [reacquired] = owned(await propose(f, 2))
  assert.equal(facts(reacquired).windows.T.used, 2)
  assert.deepEqual(dispatchRows(reacquired), [['flow', 'A', 2, 'unknown'], ['flow', 'B', 1, 'unknown']])
})

test('budget omissions retain a real owner continuation and full per-ticket refresh semantics', async t => {
  const f = await ready(t)
  const who = caller('root')
  // Ensure enough exact opaque handles to exceed only the closeout page, not the native message budget.
  const ids = Array.from({ length: 8 }, (_, index) => String(index) + '-extra-ticket'.repeat(16))
  for (const [index, localTicketId] of ids.entries()) {
    await f.runtime.applyInstrument(who, 'root', { action: 'put-ticket', workflowId: 'flow', localTicketId, expectedRevision: index + 3,
      operationId: 'extra-ref-' + index, value: ticket() }, signal())
    await f.runtime.applyTicketWindow(who, 'root', { action: 'reserve', workflowId: 'flow', localTicketId, operationId: 'extra-hold-' + index }, signal())
  }
  const [initial] = owned(await propose(f, 1))
  confirm(f, initial)
  const page = facts(initial).ticketCloseout
  assert.equal(page.total, 10)
  assert.equal(page.more, true)
  const omitted = ids.find(id => !page.rows.some(row => row.localTicketId === id))
  assert.ok(omitted)
  const loc = page.query
  const recovered = await f.execute(loc.tool, { request: { action: loc.action, query: { ...loc.query, target: { workflowId: 'flow', localTicketId: omitted } } } })
  assert.notEqual(recovered.isError, true, recovered.error?.message)
  assert.deepEqual(recovered.value.rows.map(row => [row.recordId, row.generation, row.runningCoverage]), [[JSON.stringify(['flow', omitted]), 1, 'none']])
  for (const action of ['release', 'reacquire']) await f.runtime.applyTicketWindow(who, 'root',
    { action, workflowId: 'flow', localTicketId: omitted, generation: 1, operationId: 'omitted-' + action }, signal())
  const [changed] = owned(await propose(f, 2))
  assert.deepEqual(facts(changed).ticketCloseout.rows, page.rows, 'same visible prefix after the hidden generation advances')
  assert.notEqual(facts(changed).ticketCloseout.currentFactsSignature, page.currentFactsSignature)
})

async function delegateBeforeRun(f, ticketIds) {
  f.child.status = 'idle'
  f.mounted.ports.flushSession = async () => true
  f.mounted.ports.createContinuable = async (_, request) => {
    const child = actualAgent(request.childId, { parent: 'root', managed: true })
    const descriptor = child.session.ownEvents()[0]
    child.session = createTestSession(child.id, [], child.session.header)
    child.session.append(descriptor.type, descriptor.data)
    child.status = 'idle'
    f.agents.set(child.id, child)
    await f.runtime.created(caller(child.id), signal(), child)
    return { childId: child.id, messageId: 'accepted-for-later' }
  }
  const dispatched = await f.execute('workflows_delegate', { request: { description: 'Two ticket slice', prompt: 'Work across both assigned tasks.',
    operationId: 'multi-closeout', workflowId: 'flow', ticketIds } })
  assert.notEqual(dispatched.isError, true, dispatched.error?.message)
  assert.equal(dispatched.value.assignment, 'granted')
  return f.agents.get(dispatched.value.childId)
}

test('one accepted multi-ticket delegate covers both current held handles before its first run', async t => {
  const f = await ready(t)
  const live = await delegateBeforeRun(f, ['A', 'B'])
  const [beforeRun] = owned(await propose(f, 1))
  assert.equal(facts(beforeRun).windows.S.used, 0)
  assert.equal(facts(beforeRun).windows.S.byState.accepted, 1)
  assert.equal(facts(beforeRun).ticketCloseout.nativePendingCoverage, 'unknown')
  assert.deepEqual(facts(beforeRun).ticketCloseout.rows.map(row => [row.localTicketId, row.runningCoverage, row.pendingDispatches]), [['A', 'none', 1], ['B', 'none', 1]])
  confirm(f, beforeRun)
  for (const action of ['release', 'reacquire']) await f.runtime.applyTicketWindow(caller('root'), 'root',
    { action, workflowId: 'flow', localTicketId: 'A', generation: 1, operationId: 'pending-' + action }, signal())
  const [reacquired] = owned(await propose(f, 2))
  assert.deepEqual(facts(reacquired).ticketCloseout.rows.map(row => [row.localTicketId, row.generation, row.pendingDispatches]), [['A', 2, 1], ['B', 1, 1]])
  confirm(f, reacquired)
  await f.runtime.assign(caller('root'), { sessionId: live.id, workflowId: 'flow', ticketIds: ['B'] }, signal())
  const [changedGrant] = owned(await propose(f, 3))
  assert.deepEqual(facts(changedGrant).ticketCloseout.rows.map(row => [row.localTicketId, row.generation, row.pendingDispatches]), [['A', 2, null], ['B', 1, null]])
})

test('a regrant cannot relabel the same exact running managed dispatch', async t => {
  const f = await ready(t)
  const live = await delegateBeforeRun(f, ['A'])
  live.status = 'running'
  await f.runtime.observe({ kind: 'agent-status', status: 'running', actualAgent: live, sessionId: live.id })
  await f.runtime.assign(caller('root'), { sessionId: live.id, workflowId: 'flow', ticketIds: ['B'] }, signal())
  const [snapshot] = owned(await propose(f, 1))
  assert.equal(facts(snapshot).windows.S.used, 1)
  assert.equal(facts(snapshot).windows.S.byState.running, 1)
  assert.deepEqual(dispatchRows(snapshot), [['flow', 'A', 1, 'unknown'], ['flow', 'B', 1, 'unknown']])
})
test('a complete roster with an unattributed running helper does not prove no run for its direct owner', async t => {
  const task = { id: 'research', status: 'in_progress', ownerId: 'child', revision: 1 }
  const f = await ready(t, null, host => {
    host.child.status = 'idle'
    const helper = actualAgent('unassigned', { parent: host.child.id, managed: true })
    helper.status = 'running'
    host.agents.set(helper.id, helper)
    teamFixture(host, { tasks: [task] })
    host.ctx.get('subagents').listChildren = async () => []
  })
  await f.runtime.teamAction(caller('root'), { action: 'link', workflowId: 'flow', localTicketId: 'A', generation: 1, taskId: task.id, taskRevision: 1 }, signal())
  const [message] = owned(await propose(f, 1))
  assert.equal(facts(message).windows.runningDiagnostic.countKnown, true)
  const linked = view => facts(view).team.delivery.rows.find(row => row.localTicketId === 'A')
  assert.equal(linked(message).activity, 'unknown')
  assert.equal(linked(message).ownerId, 'child')
  assert.doesNotMatch(body(message), /no visible run|no current waiting/i)
  confirm(f, message)
  await f.runtime.assign(caller('child'), { sessionId: 'unassigned', workflowId: 'flow', ticketIds: ['A'] }, signal())
  assert.equal(linked(owned(await propose(f, 2))[0]).activity, 'helper-running')
})
