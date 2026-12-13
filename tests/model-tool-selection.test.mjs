import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { actualAgent, caller, core, mountedFixture, operator, policy, sdk, signal, teamFixture, ticket, workflow } from './fixtures/runtime-host.mjs'

const selected = tools => ({ ...policy(), workspaceOverrides: { W: { tools } } })
const sha = text => createHash('sha256').update(text).digest('hex')
async function run(f, name, request) {
  const result = await f.execute(name, { request })
  assert.notEqual(result.isError, true, result.error?.message)
  const text = result.content.find(row => row.type === 'text').text
  assert.deepEqual(JSON.parse(text), result.value)
  assert.ok(Buffer.byteLength(text) <= (result.value.kind === 'receipt' ? 8192 : 65536))
  return result.value
}
async function body(f, tool, detail, multiple = false) {
  assert.equal(detail.tool, tool)
  assert.equal(detail.action, 'content')
  const { locator } = detail
  let request = { action: 'content', locator }, data = ''
  for (let i = 0; i < 10; i++) {
    const page = await run(f, tool, request)
    assert.equal(page.kind, 'content')
    assert.equal(page.offset, Buffer.byteLength(data))
    data += page.data
    assert.equal(page.nextOffset, Buffer.byteLength(data))
    if (page.done) {
      assert.ok(!multiple || i > 0)
      assert.equal(page.next, null)
      assert.equal(sha(data), page.contentHash)
      return JSON.parse(data)
    }
    assert.deepEqual(page.next, { tool, request: { action: 'content', locator, offset: page.nextOffset } })
    request = page.next.request
  }
  assert.fail('content did not terminate')
}

test('controls and history independently recover bounded bodies; old and cross-tool locators fail', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const title = '四🧭'.repeat(14000)
  await f.runtime.applyInstrument(operator, 'root', { action: 'put-workflow', workflowId: 'flow', value: { ...workflow, title }, operationId: 'flow', expectedRevision: 0 }, signal())
  const query = { action: 'query', query: { kind: 'workflow' } }
  const prior = (await run(f, 'mattpocock_history', query)).rows[0].detail
  assert.equal(prior.tool, 'mattpocock_record')
  assert.equal(prior.action, 'detail')
  assert.match(f.ctx.tools.get('mattpocock_controls', f.root).description, /team\?: boolean/)
  assert.match(f.ctx.tools.get('mattpocock_controls', f.root).description, /tools \{record\?: boolean\|"decisions"/u)
  const next = selected({ record: false })
  await f.runtime.savePolicy(operator, next, 1, signal())
  assert.equal(f.ctx.tools.get('mattpocock_record', f.root), undefined)
  const controls = await run(f, 'mattpocock_controls', { action: 'read', query: { kind: 'workspace' } })
  assert.doesNotMatch(JSON.stringify(controls), /mattpocock_record|record\.detail/)
  assert.deepEqual(await body(f, 'mattpocock_controls', controls.rows[0].detail), next.workspaceOverrides.W)
  const row = (await run(f, 'mattpocock_history', query)).rows[0]
  assert.equal((await body(f, 'mattpocock_history', row.detail, true)).snapshot.title, title)
  const detail = await run(f, 'mattpocock_history', { action: 'detail', historyIds: [row.historyId] })
  assert.equal(detail.rows[0].detail.action, 'content')
  for (const locator of [prior.locator, controls.rows[0].detail.locator]) {
    const denied = await f.execute('mattpocock_history', { request: { action: 'content', locator } })
    assert.equal(denied.isError, true)
    assert.match(denied.error.message, /locator/i)
  }
  await f.runtime.savePolicy(operator, policy(), 2, signal())
  const stale = await f.execute('mattpocock_record', { request: { action: 'detail', locator: row.detail.locator } })
  assert.equal(stale.isError, true)
})

test('decision reader can coexist with worktree, resource and audit body readers', async t => {
  const audit = await import('../src/controls/supervision-audit.ts')
  const now = Date.now()
  const episode = { episodeId: 'event', ownerSessionId: 'root', ticketId: null, research: false, at: now, trigger: 'scheduled',
    verdict: 'uncertain', severity: 'info', observed: 'first', possibleIssue: 'second', confidence: 0.2, delivery: 'none',
    evidence: { events: 0, productWrites: 0, supportWrites: 0, productFiles: [], supportFiles: [], noProductHours: null, rootsConfigured: false } }
  const state = audit.parseSupervisionDocument({ ...audit.initialSupervisionDocument('root', 'W', now), revision: 1, episodes: [episode] })
  const config = { schemaVersion: 1, revision: 0, defaults: { enabled: true, dryRun: true }, workspaceOverrides: {} }
  const f = await mountedFixture(t, { seedUnits: new Map([
    ['mattpocock_supervision_config', new Map([['state', config]])],
    ['mattpocock_supervision_state_' + sha('root').slice(0, 32), new Map([['state', state]])],
  ]) })
  await f.saveEnabledFixturePolicy(selected({ record: 'decisions', controls: false }))
  assert.ok(f.ctx.tools.get('mattpocock_decision', f.root))
  assert.equal(f.ctx.tools.get('mattpocock_record', f.root), undefined)
  for (const name of ['audit', 'worktree', 'resource', 'history']) {
    assert.match(f.ctx.tools.get('mattpocock_' + name, f.root).description, /action:"content"/u)
  }
  const page = await run(f, 'mattpocock_audit', { action: 'read', query: { kind: 'episode' } })
  assert.deepEqual(await body(f, 'mattpocock_audit', page.rows[0].detail), episode)
  const denied = await f.execute('mattpocock_decision', { request: { action: 'detail', locator: page.rows[0].detail.locator } })
  assert.equal(denied.isError, true)

  const author = caller('root')
  const { instance } = await f.runtime.readModelIdentity(author, 'root', signal())
  const { parseResourceDocument } = await import('../src/controls/resources.ts')
  const resource = { resourceId: 'R', controlWorkspaceId: 'W', ownerInstanceId: instance.instrumentInstanceId,
    identity: { repositoryPath: '/fixture/repo', root: '/fixture', path: '/fixture/tree', gitCommonDir: '/fixture/repo/.git',
      gitCommonDirIdentity: 'common', gitDir: '/fixture/repo/.git/worktrees/tree', gitDirIdentity: 'private', pathIdentity: 'tree',
      rootIdentity: 'root', branchRef: 'refs/heads/tree', branchOwned: true, ownership: 'owned', baseOid: 'a'.repeat(40) },
    status: 'retained', business: { status: 'unknown physical state' }, businessAuthorId: author.principalId, references: [],
    retireRequest: null, entrancesClosed: false, nativeColdResumeClosed: false, diagnostic: null }
  await f.mounted.ports.resourceStorage.compareAndSwap(0, parseResourceDocument({ schemaVersion: 1, revision: 1, resources: [resource], leases: [] }))
  const read = await run(f, 'mattpocock_resource', { action: 'read', resourceId: 'R' })
  assert.deepEqual(await body(f, 'mattpocock_resource', read.detail), resource)

  const module = await import('../src/controls/worktree-bindings.ts')
  const store = await f.mounted.ports.openUnitStorage('worktrees_' + sha(instance.instrumentInstanceId).slice(0, 48), module.parseWorktreeBindingsDocument)
  const bindings = module.createWorktreeBindings(() => store)
  const initial = await bindings.registerIntent(instance, author, { operationId: 'bind', parentSessionId: 'root', plannedChildSessionId: 'child', requestedCwd: '/fixture' })
  const confirmed = await bindings.confirm(instance, 'bind', { sessionId: 'child', parentSessionId: 'root', cwd: '/fixture' }, author)
  const notes = '中🧭'.repeat(15000)
  const receipt = await run(f, 'mattpocock_worktree', { action: 'update', command: { operationId: 'discard', bindingId: initial.row.bindingId, expectedRevision: confirmed.revision, state: 'discarded', notes } })
  const updated = await body(f, 'mattpocock_worktree', receipt.detail, true)
  assert.equal(updated.value.business.notes, notes)
  const rows = await run(f, 'mattpocock_worktree', { action: 'read', query: { kind: 'binding' } })
  assert.deepEqual(await body(f, 'mattpocock_worktree', rows.rows[0].detail), updated)
})

test('receipt-only tools omit links to disabled tools without losing committed facts', async t => {
  const f = await mountedFixture(t, { delegate: true })
  await f.saveEnabledFixturePolicy(selected({ record: false, worktree: false }))
  const apply = command => f.runtime.applyInstrument(operator, 'root', { workflowId: 'flow', ...command }, signal())
  await apply({ action: 'put-workflow', operationId: 'flow', expectedRevision: 0, value: workflow })
  await apply({ action: 'put-ticket', operationId: 'ticket', localTicketId: 'A', expectedRevision: 1, value: ticket() })
  const reserved = await run(f, 'mattpocock_window', { action: 'reserve', operationId: 'T', workflowId: 'flow', localTicketId: 'A' })
  assert.equal(reserved.read, undefined)
  assert.equal(reserved.generation, 1)
  const assigned = await run(f, 'mattpocock_assign', { sessionId: 'child', workflowId: 'flow', ticketIds: ['A'] })
  assert.equal(assigned.detail, undefined)
  assert.equal(assigned.assignment, 'granted')
  f.mounted.ports.flushSession = async () => true
  f.mounted.ports.createContinuable = async (_, request) => {
    f.agents.set(request.childId, actualAgent(request.childId, { parent: 'root', managed: true }))
    return { childId: request.childId, messageId: 'accepted' }
  }
  const delegated = await run(f, 'mattpocock_delegate', { operationId: 'child-op', description: 'One lane', prompt: 'One task' })
  assert.equal(delegated.read, undefined)
  assert.equal(delegated.accepted, true)
})

test('team preference never bypasses native Team roles, all-off or decision-only mode', async t => {
  let board, helper
  const f = await mountedFixture(t, { configureBeforeMount(host) {
    helper = actualAgent('helper', { parent: 'child', managed: true })
    host.agents.set(helper.id, helper)
    board = teamFixture(host, { enabled: false })
  } })
  const owned = agent => sdk.ToolStep.capture(f.ctx.tools, agent).declarations.map(row => row.name).filter(name => name.startsWith('mattpocock_'))
  const off = Object.fromEntries(core.TOOL_NAMES.map(key => [key, false]))
  const teamOnly = selected({ ...off, team: true })
  await f.saveEnabledFixturePolicy(teamOnly)
  assert.deepEqual(owned(f.root), [], 'no native Team')
  board.setMode(true)
  assert.deepEqual(owned(f.root), ['mattpocock_team'])
  assert.deepEqual(owned(f.child), ['mattpocock_team'])
  assert.deepEqual(owned(helper), [])
  await f.runtime.savePolicy(operator, selected(off), 1, signal())
  assert.deepEqual(owned(f.root), [])
  assert.deepEqual(owned(f.child), [])
  const decisions = selected({ team: true })
  decisions.workspaceOverrides.W.workspace = { decisionOnly: true }
  await f.runtime.savePolicy(operator, decisions, 2, signal())
  assert.deepEqual(owned(f.root), ['mattpocock_decision'])
  assert.deepEqual(owned(f.child), [])
  const agent = f.child
  const prompt = await f.ctx.systemPrompt.assemble({ scope: agent, agent, toolStep: sdk.ToolStep.capture(f.ctx.tools, agent), signal: signal(), modelSelection: { provider: 'test', model: 'test' } })
  assert.ok(!prompt.contexts.some(section => section.name === 'mattpocock-team-role' && section.text))
  assert.doesNotMatch(JSON.stringify(prompt), /mattpocock_team|Team direct member/)
})

test('decision-only input omits delivery progress and old follow-up flags without erasing them', async t => {
  const f = await mountedFixture(t)
  const full = policy(undefined, { display: { inputSummary: true } })
  await f.saveEnabledFixturePolicy(full)
  const commands = [
    { action: 'put-workflow', value: workflow },
    { action: 'put-task-reference', localTicketId: 'R', value: { source: { kind: 'unverified' }, locator: 'ref:R' } },
    { action: 'set-task-progress', localTicketId: 'R', value: { status: 'in-progress' } },
    { action: 'put-decision', decisionId: 'D', value: { question: 'Proceed?', status: 'open', pending: true, addressee: { kind: 'user' }, awaitingImplementation: true } },
  ]
  for (const [i, command] of commands.entries()) {
    await f.runtime.applyInstrument(operator, 'root', { ...command, workflowId: 'flow', expectedRevision: i, operationId: 'seed-' + i }, signal())
  }
  const progress = async () => (await f.runtime.readInputProgress(operator, 'root', signal())).records
  const original = await progress()
  assert.equal(original.workflows[0].progressCounts['in-progress'], 1)
  assert.equal(original.summary.awaitingImplementationCount, 1)
  const simple = { ...full, workspaceOverrides: { W: { workspace: { decisionOnly: true } } } }
  await f.runtime.savePolicy(operator, simple, 1, signal())
  assert.deepEqual(await progress(), { workflows: [], needsRecordCheck: false, summary: { countingScope: 'instance',
    totalTickets: 0, totalTaskReferences: 0, pendingUserDecisionCount: 1, awaitingImplementationCount: 0 } })
  await f.runtime.savePolicy(operator, full, 2, signal())
  assert.deepEqual(await progress(), original)
})
