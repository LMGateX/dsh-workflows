import assert from 'node:assert/strict'
import test from 'node:test'
import { isolatedWeb } from '../scripts/skill-loader-web.mjs'
import { archive } from './fixtures/skill-loader-web/switch.mjs'

const worker = new URL('./fixtures/skill-loader-web/consumption.mjs', import.meta.url)
const skip = !process.env.DSH_CONTROLS_TARBALL && !process.env.DSH_CONTROLS_TARBALL_SHA256 && 'requires pinned Workflows archive'

test('installed Web loader delivers methods to actual Standard and PTC requests', { skip }, async t => {
  const { home, cold } = await isolatedWeb(t)
  const ids = await cold(worker, { install: await archive(t, home) })
  const verify = (name, phase) => t.test(name, async () => {
    assert.equal(await cold(worker, { phase, ids }), phase)
  })
  await verify('resumed stock history gets one updated catalog, mode enforcement and ordinary reads', 'adopt')
  await verify('short receipts, required warnings and one body until the last exit', 'lifecycle')
  await verify('a tighter route refuses the same large method without displacing the active one', 'capacity')
  await verify('only user gestures inject permitted methods, without opening a use', 'direct')
  await verify('guard and scoped SDK denials cannot borrow ordinary access or a parent use', 'permissions')
  await verify('a virtual namesake remains readable but cannot replace a local source', 'shadow')
  await verify('operator policy changes the live SDK and retires uses without revival', 'policy')
  await t.test('rollback replaces instructions but keeps each original use and its body', async () => {
    const retained = await cold(worker, { phase: 'return', ids })
    assert.deepEqual(await cold(worker, { phase: 'stock', ids, retained }), ids)
  })
})
