import assert from 'node:assert/strict'
import test from 'node:test'
import { isolatedWeb } from '../scripts/skill-loader-web.mjs'
import { archive, archiveOptions } from './fixtures/skill-loader-web/switch.mjs'

const worker = new URL('./fixtures/skill-loader-web/consumption.mjs', import.meta.url)


test('installed Web loader delivers methods to actual Standard and PTC requests', archiveOptions, async t => {
  const { home, cold } = await isolatedWeb(t)
  const ids = await cold(worker, { install: await archive(t, home) })
  const verify = (name, phase) => t.test(name, async () => {
    assert.equal(await cold(worker, { phase, ids }), phase)
  })
  await verify('resumed stock history gets one updated catalog, mode enforcement and ordinary reads', 'adopt')
  await verify('short receipts, scoped warnings and one stable body across last exit and reselection', 'lifecycle')
  await verify('crossing the compression trigger admits a fitting body; a real excess cannot evict it', 'capacity')
  await verify('only user gestures inject permitted methods; late URL resources allow ordinary reads, not persistence', 'direct')
  await verify('guard and scoped SDK denials cannot borrow ordinary access or a parent use', 'permissions')
  await verify('a virtual namesake remains readable but cannot replace a local source', 'shadow')
  await verify('operator policy changes the live SDK and retires uses without revival', 'policy')
  await t.test('rollback replaces instructions but keeps each original use and its body', async () => {
    const retained = await cold(worker, { phase: 'return', ids })
    assert.deepEqual(await cold(worker, { phase: 'stock', ids, retained }), ids)
  })
})
