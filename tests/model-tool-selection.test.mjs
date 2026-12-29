import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { actualAgent, caller, core, loadSDK, mountedFixture, operator, policy, sdk, signal, teamFixture, workflow } from './fixtures/runtime-host.mjs'
import { executeRegistryTool } from './fixtures/nested-tool.mjs'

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

test('help cannot create its own session association before admission', async t => {
  const f = await mountedFixture(t)
  // Publish tools, but do not simulate the first admitted step or seed an association.
  await f.runtime.savePolicy(operator, policy(), 0, signal())
  const before = f.snapshotUnits()
  for (const name of ['workflows_record', 'workflows_mapping', 'workflows_history', 'workflows_controls']) {
    assert.ok(f.ctx.tools.get(name, f.root), name)
    const result = await f.execute(name, { request: { action: 'help' } })
    assert.equal(result.isError, true, name)
    assert.doesNotMatch(JSON.stringify(result.content), /Action contract:/u)
  }
  assert.deepEqual(f.snapshotUnits(), before)
})

test('help cannot bypass coordination or stale tool grants, and legacy decision-only access stays closed', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const args = { request: { action: 'help' } }
  const step = sdk.ToolStep.capture(f.ctx.tools, f.root)
  const tools = ['workflows_record', 'workflows_mapping', 'workflows_history', 'workflows_controls']
  for (const name of tools) assert.ok(f.ctx.tools.get(name, f.root))
  const member = await f.execute('workflows_history', args, f.child)
  assert.equal(member.isError, true, 'the history contract requires a coordinator')
  assert.doesNotMatch(JSON.stringify(member.content), /purge-source|throughRevision/u)
  const records = await f.execute('workflows_record', args, f.child)
  assert.deepEqual(records.value, await run(f, 'workflows_record', args.request), 'same static instructions, no session or task data')
  await f.runtime.savePolicy(operator, { ...policy(), workspaceOverrides: { W: { workspace: { decisionOnly: true } } } }, 1, signal())
  const before = f.snapshotUnits()
  for (const name of tools) {
    const stale = await executeRegistryTool(f.ctx, { name, toolStep: step, arguments: args, callId: 'stale-' + name, agent: f.root, signal: signal() }, loadSDK)
    assert.equal(stale.isError, true, name)
    assert.doesNotMatch(JSON.stringify(stale.content), /Action contract:/u)
  }
  for (const name of ['workflows_decision', 'workflows_mapping', 'workflows_record']) {
    assert.equal(f.ctx.tools.get(name, f.root), undefined)
    assert.equal(f.ctx.tools.get(name, f.child), undefined)
  }
  assert.deepEqual(f.snapshotUnits(), before)
})

test('delegated controls save persistent-use overrides, expose exact policy and refuse legacy replacement', async t => {
  const f = await mountedFixture(t)
  const old = policy()
  await f.saveEnabledFixturePolicy(old)
  const name = 'workflows_controls'
  const intent = { ...old, policyVersion: 2, workspaceOverrides: { W: { skills: { persistentUse: false } } } }
  const request = { action: 'save', intent, expectedRevision: 1 }
  assert.equal((await f.execute(name, { request })).isError, true)
  assert.deepEqual(await f.runtime.readPolicy(operator, signal()), { ...old, revision: 1 })
  const { TypertGatewayService } = await loadSDK('@deepseek-ai/dsh-api-gateway')
  const gateway = new TypertGatewayService(f.ctx, {})
  const invoke = (method, args) => gateway.invoke({ namespace: 'workflowsControls', method, args, peer: f.peer, signal: signal() })
  const grant = await f.mounted.ports.readPolicyGrants()
  await invoke('grantPolicy', { sessionId: 'root', enabled: true, expectedRevision: grant.revision })
  assert.equal((await run(f, name, request)).configurationRevision, 2)
  const page = await run(f, name, { action: 'read', query: { kind: 'workspace' } })
  assert.equal(page.completeIntent, false)
  const detail = async locator => JSON.parse((await run(f, 'workflows_record', { action: 'detail', locator })).data)
  assert.deepEqual(await detail(page.rows[0].detail.locator), intent.workspaceOverrides.W)
  const current = await run(f, 'workflows_record', { action: 'read' })
  assert.equal(current.policy.sources['skills.persistentUse'], 'workspace')
  assert.equal((await detail(current.policy.detail.locator)).persistentUse.reason, 'persistent-use-disabled')
  const legacy = { action: 'save', intent: old, expectedRevision: 2 }
  assert.equal((await f.execute(name, { request: legacy })).isError, true)
  await assert.rejects(invoke('savePolicy', { intent: old, expectedRevision: 2 }), { code: 'invalid-input' })
  assert.equal((await f.mounted.ports.readSessionPolicy('root', signal())).persistentUse.allowed, false)
  const restored = await invoke('savePolicy', { intent: { ...old, policyVersion: 2 }, expectedRevision: 2 })
  assert.equal(restored.revision, 3)
  assert.equal((await f.mounted.ports.readSessionPolicy('root', signal())).persistentUse.allowed, true)
  const description = f.ctx.tools.get(name, f.root).description
  assert.match(description, /complete sparse intent replacement, not a patch/)
  const { contract } = await run(f, name, { action: 'help' })
  assert.match(contract, /policyVersion: 2/)
  assert.match(contract, /persistentUse\?: boolean/)
})

test('controls and history independently recover bounded bodies; old and cross-tool locators fail', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const title = '四🧭'.repeat(14000)
  await f.runtime.seedLegacyIdentity(operator, 'root', { action: 'put-workflow', workflowId: 'flow', value: { ...workflow, axes: [], title }, operationId: 'flow', expectedRevision: 0 }, signal())
  const query = { action: 'query', query: { kind: 'workflow' } }
  const prior = (await run(f, 'workflows_history', query)).rows[0].detail
  assert.equal(prior.tool, 'workflows_record')
  assert.equal(prior.action, 'detail')
  const next = selected({ record: false })
  await f.runtime.savePolicy(operator, next, 1, signal())
  assert.equal(f.ctx.tools.get('workflows_record', f.root), undefined)
  const { contract } = await run(f, 'workflows_controls', { action: 'help' })
  assert.match(contract, /team\?: boolean/)
  assert.match(contract, /tools \{record\?: boolean\|"decisions"/u)
  const controls = await run(f, 'workflows_controls', { action: 'read', query: { kind: 'workspace' } })
  assert.doesNotMatch(JSON.stringify(controls), /workflows_record|record\.detail/)
  assert.deepEqual(await body(f, 'workflows_controls', controls.rows[0].detail), next.workspaceOverrides.W)
  const row = (await run(f, 'workflows_history', query)).rows[0]
  assert.equal((await body(f, 'workflows_history', row.detail, true)).snapshot.title, title)
  const detail = await run(f, 'workflows_history', { action: 'detail', historyIds: [row.historyId] })
  assert.equal(detail.rows[0].detail.action, 'content')
  for (const locator of [prior.locator, controls.rows[0].detail.locator]) {
    const denied = await f.execute('workflows_history', { request: { action: 'content', locator } })
    assert.equal(denied.isError, true)
    assert.match(denied.error.message, /locator/i)
  }
  await f.runtime.savePolicy(operator, policy(), 2, signal())
  const stale = await f.execute('workflows_record', { request: { action: 'detail', locator: row.detail.locator } })
  assert.equal(stale.isError, true)
})

test('legacy decisions selection cannot reopen retired tools or disable the independent audit reader', async t => {
  const audit = await import('../src/controls/supervision-audit.ts')
  const now = Date.now()
  const episode = { episodeId: 'event', ownerSessionId: 'root', ticketId: null, research: false, at: now, trigger: 'scheduled',
    verdict: 'uncertain', severity: 'info', observed: 'first', possibleIssue: 'second', confidence: 0.2, delivery: 'none',
    evidence: { events: 0, productWrites: 0, supportWrites: 0, productFiles: [], supportFiles: [], noProductHours: null, rootsConfigured: false } }
  const state = audit.parseSupervisionDocument({ ...audit.initialSupervisionDocument('root', 'W', now), revision: 1, episodes: [episode] })
  const config = { schemaVersion: 1, revision: 0, defaults: { enabled: true, dryRun: true }, workspaceOverrides: {} }
  const f = await mountedFixture(t, { seedUnits: new Map([
    ['workflows_supervision_config', new Map([['state', config]])],
    ['workflows_supervision_state_' + sha('root').slice(0, 32), new Map([['state', state]])],
  ]) })
  await f.saveEnabledFixturePolicy(selected({ record: 'decisions', controls: false }))
  for (const name of ['decision', 'worktree', 'resource', 'record', 'mapping']) assert.equal(f.ctx.tools.get('workflows_' + name, f.root), undefined)
  for (const name of ['audit', 'history']) {
    assert.match(f.ctx.tools.get('workflows_' + name, f.root).description, /action:"content"/u)
  }
  const page = await run(f, 'workflows_audit', { action: 'read', query: { kind: 'episode' } })
  assert.deepEqual(await body(f, 'workflows_audit', page.rows[0].detail), episode)
  const denied = await f.execute('workflows_history', { request: { action: 'content', locator: page.rows[0].detail.locator } })
  assert.equal(denied.isError, true)
})

test('receipt-only tools omit links to disabled tools without losing committed facts', async t => {
  const f = await mountedFixture(t, { delegate: true })
  await f.saveEnabledFixturePolicy(selected({ record: false, worktree: false }))
  assert.equal(f.ctx.tools.get('workflows_mapping', f.root), undefined)
  const assigned = await run(f, 'workflows_assign', { sessionId: 'child' })
  assert.equal(assigned.ticketCount, 0)
  assert.equal(assigned.detail, undefined)
  assert.equal(assigned.assignment, 'granted')
  f.mounted.ports.flushSession = async () => true
  f.mounted.ports.createContinuable = async (_, request) => {
    f.agents.set(request.childId, actualAgent(request.childId, { parent: 'root', managed: true }))
    return { childId: request.childId, messageId: 'accepted' }
  }
  const delegated = await run(f, 'workflows_delegate', { operationId: 'child-op', description: 'One lane', prompt: 'One task' })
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
  const owned = agent => sdk.ToolStep.capture(f.ctx.tools, agent).declarations.map(row => row.name).filter(name => name.startsWith('workflows_'))
  const off = Object.fromEntries(core.TOOL_NAMES.map(key => [key, false]))
  const teamOnly = selected({ ...off, team: true })
  await f.saveEnabledFixturePolicy(teamOnly)
  assert.deepEqual(owned(f.root), [], 'no native Team')
  board.setMode(true)
  assert.deepEqual(owned(f.root), ['workflows_team'])
  assert.deepEqual(owned(f.child), ['workflows_team'])
  assert.deepEqual(owned(helper), [])
  await f.runtime.savePolicy(operator, selected(off), 1, signal())
  assert.deepEqual(owned(f.root), [])
  assert.deepEqual(owned(f.child), [])
  const decisions = selected({ team: true })
  decisions.workspaceOverrides.W.workspace = { decisionOnly: true }
  await f.runtime.savePolicy(operator, decisions, 2, signal())
  assert.deepEqual(owned(f.root), [])
  assert.deepEqual(owned(f.child), [])
  const agent = f.child
  const prompt = await f.ctx.systemPrompt.assemble({ scope: agent, agent, toolStep: sdk.ToolStep.capture(f.ctx.tools, agent), signal: signal(), modelSelection: { provider: 'test', model: 'test' } })
  assert.ok(!prompt.contexts.some(section => section.name === 'workflows-team-role' && section.text))
  assert.doesNotMatch(JSON.stringify(prompt), /workflows_team|Team direct member/)
})

test('only an authorized Team lead sees delivery mapping; decisions and members stay excluded', async t => {
  let board
  const f = await mountedFixture(t, { configureBeforeMount(host) { board = teamFixture(host, { enabled: true }) } })
  await f.saveEnabledFixturePolicy(policy())
  assert.ok(f.ctx.tools.get('workflows_team', f.root))
  assert.match(f.ctx.tools.get('workflows_mapping', f.root).description, /Team Lead.*delivery only/)
  assert.equal(f.ctx.tools.get('workflows_mapping', f.child), undefined)
  for (const name of ['workflows_team', 'workflows_assign']) {
    const { description } = f.ctx.tools.get(name, f.root)
    assert.match(description, /authorized.*current.*delivery.*workflowId.*localTicketId.*batch\/node/i)
    assert.doesNotMatch(description, /taskReferences|legacy tickets/)
  }
  const request = { action: 'mapped', kind: 'decisions' }
  assert.equal((await f.execute('workflows_mapping', { request })).isError, true)
  for (const [index, key] of ['team', 'record', 'window'].entries()) {
    await f.runtime.savePolicy(operator, selected({ [key]: false }), index + 1, signal())
    assert.equal(f.ctx.tools.get('workflows_mapping', f.root), undefined, key)
  }
  board.setMode(false)
  await f.runtime.savePolicy(operator, policy(undefined, { ticketProgress: { enabled: false } }), 4, signal())
  assert.ok(f.ctx.tools.get('workflows_mapping', f.root), 'ordinary owners can still map decisions')
  board.setMode(true)
  assert.equal(f.ctx.tools.get('workflows_mapping', f.root), undefined, 'a Team lead cannot use decisions-only mapping')
})
