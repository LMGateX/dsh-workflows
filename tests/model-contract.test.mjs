import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mountedFixture, operator, policy, sdk, signal } from './fixtures/runtime-host.mjs'

const retired = ['record', 'assign', 'delegate', 'responsibility', 'team', 'audit', 'controls', 'history']
const recommendation = 'workflows_recommendation'

async function modelSchemas(f) {
  const toolStep = sdk.ToolStep.capture(f.ctx.tools, f.root)
  return (await f.ctx.systemPrompt.assemble({ scope: f.root, toolStep })).tools
}
const collaborationNames = schemas => schemas.map(row => row.name).filter(name => name.startsWith('workflows_')).sort()

test('old preferences cannot restore retired registrations or stale requests', async t => {
  const f = await mountedFixture(t, { seedUnits: new Map([['workflows_supervision_config', new Map([['state',
    { schemaVersion: 1, revision: 0, defaults: { enabled: true, dryRun: true }, workspaceOverrides: {} }]])]]) })
  assert.deepEqual(collaborationNames(await modelSchemas(f)), [])
  await f.saveEnabledFixturePolicy(policy(undefined, { tools: { record: true, window: true, assign: true,
    delegate: true, team: true, audit: true, controls: true, history: true } }))
  assert.deepEqual(collaborationNames(await modelSchemas(f)), ['workflows_mapping', recommendation])
  const before = f.snapshotUnits()
  for (const suffix of [...retired, 'execute', 'window', 'decision', 'resource', 'worktree']) {
    const name = 'workflows_' + suffix
    for (const scope of [undefined, f.root, f.child]) assert.equal(f.ctx.tools.get(name, scope), undefined, name)
    const result = await f.execute(name, { request: { action: 'help' } })
    assert.equal(result.isError, true, name)
  }
  assert.deepEqual(f.snapshotUnits(), before)
})

test('recommendation guidance and schema stay fixed across active and withdrawn owner policy', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const surface = async () => (await modelSchemas(f)).find(row => row.name === recommendation)
  const baseline = await surface()
  assert.ok(baseline, 'an enabled workspace advertises the recommendation schema')
  const before = JSON.stringify(baseline)
  const description = f.ctx.tools.get(recommendation).description
  assert.doesNotMatch(description, /ownerDecisionPolicy|current active owner authorization/)
  assert.match(description, /personal confirmation/)
  assert.match(description, /Never self-enable or renew recommendation authorization/)
  assert.match(description, /not a user reply/)
  const initial = await f.runtime.readOwnerDecisionPolicy(operator, 'root', signal())
  const enabled = await f.runtime.saveOwnerDecisionPolicy(operator, 'root', { operationId: 'enable', expectedRevision: 0, expectedScope: initial.instance, action: 'enable', durationMs: null }, signal())
  assert.equal(enabled.snapshot.effective.status, 'active')
  assert.equal(JSON.stringify(await surface()), before, 'authorization affects outcomes, never tool schema or fixed guidance')
  const disabled = await f.runtime.saveOwnerDecisionPolicy(operator, 'root', { operationId: 'disable', expectedRevision: 1, expectedScope: initial.instance, action: 'disable' }, signal())
  assert.equal(disabled.snapshot.effective.status, 'disabled')
  assert.equal(JSON.stringify(await surface()), before)
  assert.equal(f.ctx.tools.get(recommendation).description, description)
})

test('retired lease actions never mutate a mapping or echo input', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const before = f.snapshotUnits()
  for (const action of ['reserve', 'reacquire', 'release', 'sync', 'map', 'unmap', 'mapped', 'read', 'content', 'save']) {
    const result = await f.execute(recommendation, { request: { action, operationId: 'fixture-private-key' } })
    assert.equal(result.isError, true)
    assert.match(result.error.message, /published request schema.*request.action=help/)
    assert.doesNotMatch(result.error.message, /fixture-private-key/)
  }
  assert.deepEqual(f.snapshotUnits(), before)
})
