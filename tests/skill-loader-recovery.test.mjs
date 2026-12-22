import assert from 'node:assert/strict'
import { join } from 'node:path'
import test from 'node:test'
import { isolatedWeb } from '../scripts/skill-loader-web.mjs'
import { archive, archiveOptions } from './fixtures/skill-loader-web/switch.mjs'

const worker = new URL('./fixtures/skill-loader-web/recovery.mjs', import.meta.url)

test('Both Web recovery modes withdraw active and retired bodies immediately without reviving them on reopen', archiveOptions, async t => {
  const { home, cold } = await isolatedWeb(t)
  await archive(t, home)
  await cold(worker, { install: join(home, 'workflows.tgz') })
  assert.equal(await cold(worker, { phase: 'revoke' }), 'revoked')
})

test('Web retires retained-tail instructions only at a committed summary, never at prune or abort', archiveOptions, async t => {
  const { home, cold } = await isolatedWeb(t)
  await archive(t, home)
  await cold(worker, { install: join(home, 'workflows.tgz') })
  const result = await cold(worker, { phase: 'compact' })
  assert.deepEqual(result, { pruned: 1, interrupted: 1, committed: 1 })
})

test('Web appends only meaningful changes across reselection, idle turns and seven simultaneous exits', archiveOptions, async t => {
  const { home, cold } = await isolatedWeb(t)
  await archive(t, home)
  await cold(worker, { install: join(home, 'workflows.tgz') })
  const appended = await cold(worker, { phase: 'prefix' })
  t.diagnostic(JSON.stringify({ appended }))
  assert.equal(appended.length, 30)
  assert.equal(appended.flat().filter(form => form === 'method').length, 7)
  assert.equal(appended.flat().filter(form => form === 'uses').length, 14)
})

test('Web without a model window rejects a new use, reports uncertainty and still permits release', archiveOptions, async t => {
  const { home, cold } = await isolatedWeb(t)
  await archive(t, home)
  await cold(worker, { install: join(home, 'workflows.tgz') })
  assert.equal(await cold(worker, { phase: 'unknown' }), 'released')
})
