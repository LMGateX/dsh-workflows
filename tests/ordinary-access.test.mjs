import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mountedFixture, operator, policy, signal } from './fixtures/runtime-host.mjs'

test('ordinary collaboration offers recommendation support without granting any document or policy management tool', async t => {
  const f = await mountedFixture(t)
  await f.runtime.savePolicy(operator, policy(), 0, signal())
  const names = f.ctx.tools.getAll(f.root).map(tool => tool.name)
  for (const name of ['record', 'mapping', 'assign', 'delegate', 'responsibility', 'team', 'audit', 'controls', 'history']) {
    assert.equal(names.includes(`workflows_${name}`), false, name)
  }
  assert.ok(names.includes('workflows_recommendation'))
  assert.equal(f.ctx.tools.get('workflows_recommendation', f.child), undefined)
})
