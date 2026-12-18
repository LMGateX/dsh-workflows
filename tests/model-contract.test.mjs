import assert from 'node:assert/strict'
import { test } from 'node:test'

import { caller, mountedFixture, operator, policy, sdk, signal } from './fixtures/runtime-host.mjs'

// Model-facing contract: publish usable request shapes and safe rejections. An omitted
// optional field and explicit null are equivalent only where the request contract says so.

const FIXED_TOOLS = ['workflows_controls', 'workflows_record', 'workflows_window',
  'workflows_resource', 'workflows_assign', 'workflows_history', 'workflows_worktree']
const OPT_IN_TOOLS = ['workflows_delegate']

async function readyMounted(t, options) {
  const f = await mountedFixture(t, options)
  await f.saveEnabledFixturePolicy(policy())
  f.ctx.tools.register(sdk.defineTool({ name: 'send_message', description: 'mechanical native fixture',
    parameters: { agent_id: { type: 'string', required: true }, message: { type: 'string', required: true } },
    output: { schema: { type: 'null' }, render: () => [] },
    async execute() { return null } }))
  return f
}

const text = result => JSON.stringify([result.error?.message ?? null, result.content ?? null])

async function modelSchemas(f) {
  const toolStep = sdk.ToolStep.capture(f.ctx.tools, f.root)
  return (await f.ctx.systemPrompt.assemble({ scope: f.root, toolStep })).tools
}
const collaborationNames = schemas => schemas.map(row => row.name).filter(name => name.startsWith('workflows_')).sort()

test('only active collaboration advertises the seven fixed tools; delegate and audit remain conditional', async t => {
  const f = await mountedFixture(t)
  for (const name of FIXED_TOOLS) assert.ok(f.ctx.tools.get(name), name + ' must be registered')
  assert.equal(FIXED_TOOLS.length, 7)
  for (const name of OPT_IN_TOOLS) assert.equal(f.ctx.tools.get(name), undefined, name + ' is opt-in and must stay unregistered by default')
  assert.equal(f.ctx.tools.get('workflows_execute'), undefined, 'execute is retired and must not be a model tool')
  assert.equal(f.ctx.tools.get('workflows_audit'), undefined, 'audit is conditional and stays off by default')
  assert.equal(f.ctx.tools.get('workflows_execute', f.root), undefined)
  assert.deepEqual(collaborationNames(await modelSchemas(f)), [], 'registry definitions are not model exposure while collaboration is OFF')
  await f.saveEnabledFixturePolicy(policy())
  assert.deepEqual(collaborationNames(await modelSchemas(f)), [...FIXED_TOOLS].sort())

  const opted = await mountedFixture(t, { delegate: true })
  for (const name of OPT_IN_TOOLS) assert.ok(opted.ctx.tools.get(name), name + ' must be registered when opted in')
  assert.deepEqual(collaborationNames(await modelSchemas(opted)), [], 'delegate opt-in is not workspace collaboration permission')
  await opted.saveEnabledFixturePolicy(policy())
  assert.deepEqual(collaborationNames(await modelSchemas(opted)), [...FIXED_TOOLS, ...OPT_IN_TOOLS].sort())
})

test('delegate config is opt-in and defaults off', async () => {
  const { Config } = await import('../src/index.ts')
  assert.equal(Config({}).delegate, false)
  assert.equal(Config({ delegate: true }).delegate, true)
})

test('delegate documents explicit binding refusal and ordinary native dispatch', async t => {
  const f = await mountedFixture(t, { delegate: true })
  const description = f.ctx.tools.get('workflows_delegate').description
  assert.match(description, /Opt-in creation/)
  assert.doesNotMatch(description, /Ordinary lanes should|DSH 0[.]2[.]3/)
  assert.match(description, /explicit worktree argument is unsupported/)
  assert.match(description, /native subagent\/subagent_fork and workflows_assign/)
  assert.match(description, /enter_worktree/)
  assert.match(description, /operationId/)
  assert.match(description, /ticketIds/)
  assert.match(description, /header records the original project, not the effective checkout/, 'the header is a source value, not proof of the actual initial directory')
  assert.match(description, /not a completed binding or assignment/, 'native acceptance is not binding or assignment completion')
  assert.match(description, /use that existing child/, 'an accepted or uncertain creation reuses its existing child')
  assert.match(description, /never create it again/, 'metadata failure is never a reason for a second creation')
  assert.match(description, /grant it explicitly to the same child with workflows_assign/, 'a missing or failed grant is completed explicitly, not reparsed as creation')
  assert.doesNotMatch(description, /child starts there/, 'the absolute directory claim is removed')
  assert.doesNotMatch(description, /Preferred flow/)
  assert.doesNotMatch(description, /let the lane create its own tree/)
})

test('the runtime snapshot reports trusted delegate registration instead of inferring it from cwd capability', async t => {
  const withoutDelegate = await readyMounted(t)
  assert.equal(withoutDelegate.ctx.tools.get('workflows_delegate'), undefined)
  const defaultSnapshot = await withoutDelegate.runtime.readSession(caller('root'), 'root', signal())
  assert.equal(defaultSnapshot.delegateRegistered, false)
  const opted = await readyMounted(t, { delegate: true })
  assert.ok(opted.ctx.tools.get('workflows_delegate'))
  const optedSnapshot = await opted.runtime.readSession(caller('root'), 'root', signal())
  assert.equal(optedSnapshot.delegateRegistered, true, 'registration comes from the trusted Host option')
  assert.ok(optedSnapshot.capabilities.some(row => row.key === 'nativeInitialChildCwd'),
    'the cwd capability remains a separate report, never the source of the delegate flag')
})

test('recommendation guidance and schema stay fixed across active and withdrawn owner policy', async t => {
  const f = await readyMounted(t)
  const surface = async () => (await modelSchemas(f)).find(row => row.name === 'workflows_record')
  const baseline = await surface()
  assert.ok(baseline, 'an enabled workspace advertises the record schema')
  const before = JSON.stringify(baseline)
  const description = f.ctx.tools.get('workflows_record').description
  assert.doesNotMatch(description, /ownerDecisionPolicy|current active owner authorization/)
  assert.match(description, /current candidate with exact fields marks one option as preauthorized for this decision/)
  assert.match(description, /without a current candidate, use the ordinary user-question flow/)
  assert.match(description, /After replay, conflict or a non-current receipt, reread the same decision/)
  assert.match(description, /Never self-enable or renew recommendation authorization/)
  assert.match(description, /Preserve existing results, references, follow-up obligations and task constraints/)
  const initial = await f.runtime.readOwnerDecisionPolicy(operator, 'root', signal())
  const enabled = await f.runtime.saveOwnerDecisionPolicy(operator, 'root', { operationId: 'enable', expectedRevision: 0, expectedScope: initial.instance, action: 'enable', durationMs: null }, signal())
  assert.equal(enabled.snapshot.effective.status, 'active')
  assert.equal(JSON.stringify(await surface()), before, 'authorization affects outcomes, never tool schema or fixed guidance')
  const disabled = await f.runtime.saveOwnerDecisionPolicy(operator, 'root', { operationId: 'disable', expectedRevision: 1, expectedScope: initial.instance, action: 'disable' }, signal())
  assert.equal(disabled.snapshot.effective.status, 'disabled')
  assert.equal(JSON.stringify(await surface()), before)
  assert.equal(f.ctx.tools.get('workflows_record').description, description)
})

test('an assignment grant accepts an omitted workflowId and omitted ticketIds', async t => {
  const f = await readyMounted(t)
  // The rejection is the real session check, never the ticket parser: the omitted fields parsed.
  const outcome = await f.runtime.assign(caller('root'), { sessionId: 'ghost' }, signal()).then(() => null, error => error)
  assert.notEqual(outcome, null, 'a ghost child must still be rejected')
  assert.doesNotMatch(String(outcome.message), /workflowId|ticketIds/)
})

test('model-facing rejections name the accepted values', async t => {
  const f = await readyMounted(t, { delegate: true })
  const provider = await f.execute('workflows_delegate', { request: { description: 'x', prompt: 'y', provider: 'bogus' } })
  assert.equal(provider.isError, true)
  assert.match(text(provider), /accepted provider values: spawn, fork/)
  const worktree = await f.execute('workflows_worktree', { request: { action: 'bogus' } })
  assert.equal(worktree.isError, true)
  const worktreeMessage = worktree.error?.message ?? ''
  assert.match(worktreeMessage, /worktree action required at request\.action/u)
  assert.doesNotMatch(worktreeMessage, /bogus/u)
  assert.match(worktreeMessage, /expected one of .*"action":"update-observation","command"/)
  const history = await f.execute('workflows_history', { request: { action: 'bogus' } })
  assert.equal(history.isError, true)
  assert.match(text(history), /accepted actions: query, detail, set-context, purge/)
})

test('a nested worktree action names the expected shape without echoing the input', async t => {
  const f = await readyMounted(t)
  const result = await f.execute('workflows_worktree', {
    request: { 'update-observation': { action: 'update-observation', command: {} }, 'fixture-private-key': true },
  })
  assert.equal(result.isError, true)
  const message = result.error?.message ?? ''
  assert.match(message, /worktree action required at request\.action/u)
  assert.doesNotMatch(message, /fixture-private-key/u)
  assert.match(message, /expected one of .*"action":"update-observation","command"/)
})

test('model tool descriptions publish the top-level action requests they accept', async t => {
  const f = await mountedFixture(t)
  const description = name => f.ctx.tools.get(name).description
  for (const name of FIXED_TOOLS) {
    assert.doesNotMatch(description(name), /\b(?:read|save|apply)=\{/u,
      name + ' must not describe a nested request-key envelope')
  }
  assert.match(description('workflows_controls'), /\{action:"read"/u)
  assert.match(description('workflows_controls'), /\{action:"save"/u)
  assert.match(description('workflows_record'), /\{action:"read"/u)
  assert.match(description('workflows_record'), /\{action:"detail"/u)
  assert.match(description('workflows_record'), /\{action:"apply"/u)
  assert.match(description('workflows_history'), /\{action:"query"/u)
  assert.match(description('workflows_history'), /\{action:"detail"/u)
  assert.match(description('workflows_history'), /\{action:"purge-source"/u)
})
