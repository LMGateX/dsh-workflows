import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mountedFixture, actualAgent, caller, operator, policy, signal } from './fixtures/runtime-host.mjs'

const workflow = { title: 'Flow', axes: [] }
const facts = messages => {
  assert.equal(messages.length, 1)
  return JSON.parse(messages[0].content[0].text.split('Current runtime facts (null means unavailable/unknown, not zero):\n')[1])
}
const value = result => {
  assert.notEqual(result.isError, true, result.error?.message)
  return result.value
}

const overviewCall = /workflows_record\((\{"request":\{"action":"read"\}\})\)/

test('the owner prompt makes effective-policy recovery an overview read followed by authorized detail', async t => {
  const f = await mountedFixture(t, { futureNativeActivityKnown: true })
  await f.runtime.savePolicy(operator, policy(), 0, signal())
  const messages = await f.runtime.preStep(caller('root'), signal(), [], 'policy-recovery')
  const text = messages[0].content[0].text.split('Current runtime notices:')[0]
  const call = text.match(overviewCall)
  assert.ok(call, 'policy recovery starts with an executable request envelope without query')
  assert.match(text, /returned policy\.detail\.locator, if present, in workflows_record\(\{request:\{action:"detail",locator\}\}\)/)
  assert.match(text, /policy\.detail is a response field, not a query kind/)
  assert.doesNotMatch(text, /policy\.query:/, 'do not present an injected field as a tool action')
  const overview = value(await f.execute('workflows_record', JSON.parse(call[1])))
  assert.equal(overview.scope.kind, 'coordinator')
  assert.ok(Object.keys(overview.policy.sources).length > 0)
  const locator = overview.policy.detail.locator
  const body = value(await f.execute('workflows_record', { request: { action: 'detail', locator } }))
  assert.equal(body.done, true)
  assert.deepEqual(JSON.parse(body.data).sources, overview.policy.sources)
})

test('the owner prompt separates live S from supported window detail pages', async t => {
  const f = await mountedFixture(t, { futureNativeActivityKnown: true })
  await f.runtime.savePolicy(operator, policy(), 0, signal())
  const messages = await f.runtime.preStep(caller('root'), signal(), [], 'window-recovery')
  const text = messages[0].content[0].text.split('Current runtime notices:')[0]
  const overviewArgs = text.match(overviewCall)?.[1]
  assert.match(text, /window-execution/)
  assert.doesNotMatch(text, /window-ticket|pending-release|workflows_window/)
  const args = JSON.parse(overviewArgs)
  const overview = value(await f.execute('workflows_record', args))
  assert.equal(overview.windows.T, undefined)
  assert.equal(overview.policy.windows.ticketWindowSize, undefined)
  assert.equal((await content(f, overview.policy.detail)).windows.ticketWindowSize, undefined)
  assert.equal(overview.windows.S.countKnown, true)
  const rowArgs = kind => ({ request: { ...args.request, query: { kind } } })
  const executions = value(await f.execute('workflows_record', rowArgs('window-execution')))
  assert.equal(executions.query.kind, 'window-execution')
  assert.equal(executions.coverage, 'current')
})

// Agreed public seam: real Runtime injection -> mounted current-read tool under assigned ACL.
// Synthetic records only; this does not grant history access or prove source-current business data.
test('a worker reference pointer and explicit current reads recover authorized workflows, references and policy', async t => {
  const f = await mountedFixture(t, { futureNativeActivityKnown: true })
  await f.runtime.savePolicy(operator, policy(), 0, signal())
  await f.runtime.applyInstrument(caller('root'), 'root', { operationId: 'flow', expectedRevision: 0,
    workflowId: 'flow', action: 'put-workflow', value: workflow }, signal())
  await f.runtime.applyInstrument(caller('root'), 'root', { operationId: 'A', expectedRevision: 1,
    workflowId: 'flow', localTicketId: 'A', action: 'put-task-reference', value: { source: { kind: 'unverified' }, locator: 'task' } }, signal())
  await f.runtime.applyInstrument(caller('root'), 'root', { operationId: 'B', expectedRevision: 2,
    workflowId: 'flow', localTicketId: 'B', action: 'put-task-reference', value: { source: { kind: 'unverified' }, locator: 'task' } }, signal())
  await f.runtime.assign(caller('root'), { sessionId: 'child', workflowId: 'flow', ticketIds: ['A'] }, signal())
  const messages = await f.runtime.preStep(caller('child'), signal(), [], 'locator:1')
  assert.equal(messages.length, 1)
  const text = messages[0].content[0].text
  assert.match(text, /^Assigned worker instrument state:/)
  assert.doesNotMatch(text.slice(0, text.indexOf('\n')), /policy\.detail|policy\.query|T\/S summary|workflows_history/,
    'the worker brief must not advertise owner-wide policy, window or history recovery')
  const current = JSON.parse(text.slice(text.indexOf('\n') + 1))
  assert.equal(current.windows, undefined, 'held windows are not in the automatic worker brief')
  assert.equal(current.records.summary, undefined, 'global counts are not in the automatic worker brief')
  assert.equal(current.policy, undefined, 'full policy is not in the automatic worker brief')
  assert.deepEqual(current.records.taskReferences.rows.map(row => row.localTicketId), ['A'])
  const pointer = current.records.taskReferences.query
  assert.equal(pointer.tool, 'workflows_record', 'assigned readers must not be directed to owner history')
  assert.equal(pointer.action, 'read')
  assert.equal(pointer.query.kind, 'task-reference')
  const workflowId = current.assignment.workflowId
  const localTicketId = current.records.taskReferences.rows[0].localTicketId
  for (const [kind, target, id] of [
    ['workflow', { workflowId }, 'flow'],
    ['task-reference', { workflowId, localTicketId }, '["flow","A"]'],
  ]) {
    const query = { ...pointer.query, kind }
    const listed = value(await f.execute(pointer.tool, { request: { action: pointer.action, query } }, f.child))
    assert.equal(listed.rows.length, 1, kind + ' respects the assigned scope')
    const recovered = value(await f.execute(pointer.tool, { request: { action: pointer.action, query: { ...query, target } } }, f.child))
    assert.equal(recovered.rows.length, 1)
    assert.equal(recovered.rows[0].recordId, id)
  }
  const overview = value(await f.execute(pointer.tool, { request: { action: pointer.action } }, f.child))
  assert.equal(overview.scope.kind, 'assigned')
  assert.ok(Object.keys(overview.policy.sources).length > 0)
  const detail = overview.policy.detail
  const policyBody = value(await f.execute(detail.tool, { request: { action: detail.action, locator: detail.locator } }, f.child))
  assert.equal(policyBody.done, true)
  assert.deepEqual(JSON.parse(policyBody.data).sources, overview.policy.sources)
  const ownerOverview = value(await f.execute(pointer.tool, { request: { action: pointer.action } }))
  const ownerDetail = ownerOverview.policy.detail
  const crossCaller = await f.execute(ownerDetail.tool, { request: { action: ownerDetail.action, locator: ownerDetail.locator } }, f.child)
  assert.equal(crossCaller.isError, true, 'a locator issued to the owner is not a worker access credential')
  await assert.rejects(f.runtime.historyAction(caller('child'), 'child', { action: 'query', query: { kind: 'task-reference' } }, signal()), e => e.code === 'access-denied')
  const retained = { action: pointer.action, query: { ...pointer.query, target: { workflowId, localTicketId } } }
  await f.runtime.assign(caller('root'), { sessionId: 'child', workflowId: null, ticketIds: [] }, signal())
  assert.equal(value(await f.execute(pointer.tool, { request: retained }, f.child)).rows.length, 0,
    'navigation never retains revoked authorization')
})

test('a worker can recover long omitted assignment handles without receiving unassigned scope', async t => {
  const f = await mountedFixture(t, { futureNativeActivityKnown: true })
  await f.runtime.savePolicy(operator, policy(), 0, signal())
  const workflowId = '合成长工作流'.repeat(32)
  const localTicketId = 'assigned-ticket-'.repeat(12)
  await f.runtime.applyInstrument(caller('root'), 'root', { operationId: 'long-flow', expectedRevision: 0,
    workflowId, action: 'put-workflow', value: workflow }, signal())
  for (const [index, id] of [localTicketId, 'unassigned-ticket'].entries()) {
    await f.runtime.applyInstrument(caller('root'), 'root', { operationId: 'ticket-' + index, expectedRevision: index + 1,
      workflowId, localTicketId: id, action: 'put-task-reference', value: { source: { kind: 'unverified' }, locator: 'task' } }, signal())
  }
  await f.runtime.assign(caller('root'), { sessionId: 'child', workflowId, ticketIds: [localTicketId] }, signal())
  const messages = await f.runtime.preStep(caller('child'), signal(), [], 'omitted-assignment')
  assert.equal(messages.length, 1)
  const text = messages[0].content[0].text
  const endOfGuidance = text.indexOf('\n')
  const current = JSON.parse(text.slice(endOfGuidance + 1))
  assert.equal(current.assignment.workflowIdOmitted, true)
  assert.equal(current.assignment.omitted, 1)
  assert.ok(Buffer.byteLength(text) <= 4096)
  assert.doesNotMatch(text, /unassigned-ticket|workflows_history/)
  const guidance = text.slice(0, endOfGuidance)
  const call = guidance.match(overviewCall)
  assert.ok(call, 'omitted assignment recovery uses a valid read without query')
  assert.match(guidance, /scopeDetail\.locator.*workflows_record\(\{request:\{action:"detail",locator\}\}\)/)
  const overview = value(await f.execute('workflows_record', JSON.parse(call[1]), f.child))
  assert.equal(overview.scope.kind, 'assigned')
  assert.equal(overview.scope.workflowId, workflowId)
  assert.equal(overview.scope.ticketCount, 1)
  const exact = await content(f, overview.scopeDetail, f.child)
  assert.equal(exact.workflowId, workflowId)
  assert.deepEqual(exact.ticketIds, [localTicketId])
})

async function content(f, detail, agent = f.root) {
  const chunks = []
  let request = { action: detail.action, locator: detail.locator }
  for (;;) {
    const part = value(await f.execute(detail.tool, { request }, agent))
    chunks.push(part.data)
    if (part.done) return JSON.parse(chunks.join(''))
    assert.equal(part.next.tool, 'workflows_record')
    request = part.next.request
  }
}

test('coordinator reads recover summarized completed executions without tree tracking', async t => {
  const f = await mountedFixture(t, { futureNativeActivityKnown: true })
  await f.runtime.savePolicy(operator, policy(), 0, signal())
  const child = actualAgent('ordinary-end', { parent: 'root', managed: true, cwd: '/fixture' })
  f.agents.set(child.id, child)
  await f.runtime.created(caller(child.id), signal(), child)
  await f.runtime.observe({ kind: 'subagent-start', sessionId: child.id, actualAgent: child, runId: 'run-1', provider: 'spawn', local: true })
  await f.runtime.observe({ kind: 'subagent-end', sessionId: child.id, actualAgent: child, runId: 'run-1', provider: 'spawn', local: true, stopReason: 'completed' })
  const messages = await f.runtime.preStep(caller('root'), signal(), [], 'normal-end')
  const current = facts(messages)
  assert.equal(current.nativeExecutions.ordinaryEnded, 1)
  assert.deepEqual(current.nativeExecutions.rows, [])
  const query = current.nativeExecutions.query
  const page = value(await f.execute(query.tool, { request: { action: query.action, query: query.query } }))
  assert.equal(page.total, 1)
  const execution = page.rows[0] // native rows are live-current-only, not durable detail locators
  assert.match(execution.observation.coverage, /live-current-only/)
  assert.equal(execution.sessionId, child.id)
  assert.equal(execution.headerCwd, '/fixture')
  assert.equal(execution.outcome, 'completed')
  assert.match(current.nativeExecutions.detailsCoverage, /live-current-only/)
  const historyQuery = current.nativeExecutions.historyQuery
  const recorded = value(await f.execute(historyQuery.tool, { request: { action: historyQuery.action, query: historyQuery.query } }))
  assert.ok(recorded.rows.some(row => row.recordId === child.id))
  const historical = await content(f, recorded.rows.find(row => row.recordId === child.id).detail)
  assert.ok(JSON.stringify(historical).includes(child.id), 'separate recorded version, not a fake live detail locator')
  const exec = { name: 'create_worktree', arguments: { name: 'recovery' }, callId: 'tree', rootCallId: 'tree',
    token: {}, agent: f.root, signal: signal(), deferContext() {}, concludeTurn() {} }
  await f.ctx.waterfall('tools/post-execute', exec, { isError: false, value: {
    path: '/trees/recovery', branch: 'recovery', baseCommit: 'a'.repeat(40), repositoryRoot: '/repo',
  } }, async () => ({ kind: 'accept' }))
  assert.equal((await f.runtime.readModelCurrent(caller('root'), 'root', signal())).collections['worktree-observation'], undefined)
  t.diagnostic(JSON.stringify({ case: 'ordinary-end-with-required-current-read', summaryBytes: Buffer.byteLength(messages[0].content[0].text),
    readBytes: Buffer.byteLength(JSON.stringify(page)), totalBytes: Buffer.byteLength(messages[0].content[0].text) + Buffer.byteLength(JSON.stringify(page)), calls: 1 }))
})
