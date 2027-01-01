import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mountedFixture, operator, policy, signal } from './fixtures/runtime-host.mjs'

test('an authorized ordinary owner can map documents and prepare recommendations but cannot manage policy', async t => {
  const f = await mountedFixture(t)
  await f.runtime.savePolicy(operator, policy(), 0, signal())
  const names = f.ctx.tools.getAll(f.root).map(tool => tool.name)
  for (const name of ['record', 'assign', 'delegate', 'responsibility', 'team', 'audit', 'controls', 'history']) {
    assert.equal(names.includes(`workflows_${name}`), false, name)
  }
  for (const name of ['workflows_mapping', 'workflows_recommendation']) {
    assert.ok(names.includes(name))
    assert.equal(f.ctx.tools.get(name, f.child), undefined)
  }
})
