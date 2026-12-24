import assert from 'node:assert/strict'
import test from 'node:test'
import { isolatedWeb } from '../scripts/skill-loader-web.mjs'
import { archive, archiveOptions } from './fixtures/skill-loader-web/switch.mjs'

const worker = new URL('./fixtures/skill-loader-web/delivery-groups.mjs', import.meta.url)

test('a zero inbox delta preserves sender history and only the focused pending originals return after compaction', archiveOptions, async t => {
  const { cold, home } = await isolatedWeb(t)
  const install = await archive(t, home)
  const sessions = await cold(worker, { install })
  assert.deepEqual(Object.keys(sessions), ['standard', 'ptc'])
  assert.deepEqual(await cold(worker, { sessions }), { standard: true, ptc: true })
})
