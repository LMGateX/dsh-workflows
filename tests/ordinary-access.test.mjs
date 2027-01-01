import assert from 'node:assert/strict'
import { test } from 'node:test'
import { policy } from './fixtures/runtime-host.mjs'
import { mappingFixture } from './fixtures/mapping.mjs'

test('an authorized ordinary owner can map documents and prepare recommendations but cannot manage policy', async t => {
  const f = await mappingFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  await f.openMapping()
  const names = f.ctx.tools.getAll(f.root).map(tool => tool.name)
  for (const name of ['record', 'assign', 'delegate', 'responsibility', 'team', 'audit', 'controls', 'history']) {
    assert.equal(names.includes(`workflows_${name}`), false, name)
  }
  for (const name of ['workflows_mapping', 'workflows_recommendation']) {
    assert.ok(names.includes(name))
    assert.equal(f.ctx.tools.get(name, f.child), undefined)
  }
})
