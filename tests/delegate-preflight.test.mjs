import assert from 'node:assert/strict'
import {test} from 'node:test'
import { mountedFixture, policy } from './fixtures/runtime-host.mjs'

test('retired delegation cannot preflight, persist intents or start native work', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  assert.equal(f.runtime.delegate, undefined)
  assert.equal(f.runtime.setDelegateRegistered, undefined)
  const before = f.snapshotUnits(), agents = [...f.agents.keys()]
  for (const extra of [{}, { worktree: '/outside' }, { cwd: '/outside' }]) {
    const request = { description: 'task', prompt: 'work', operationId: 'preflight-denied', ...extra }
    const result = await f.execute('workflows_delegate', { request })
    assert.equal(result.error.info.code, 'UNKNOWN_TOOL')
  }
  assert.deepEqual([...f.agents.keys()], agents)
  assert.deepEqual(f.snapshotUnits(), before)
})
