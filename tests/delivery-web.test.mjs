import assert from 'node:assert/strict'
import test from 'node:test'
import { isolatedWeb } from '../scripts/skill-loader-web.mjs'
import { archive, archiveOptions } from './fixtures/skill-loader-web/switch.mjs'

const worker = new URL('./fixtures/skill-loader-web/delivery.mjs', import.meta.url)

test('native child sends progress before an independent settlement; no extra lead request', archiveOptions, async t => {
  const { cold } = await isolatedWeb(t)
  assert.deepEqual(await cold(worker, { phase: 'native' }), [2, 2])
})

test('a bound lead receives only committed direct mail after the grant boundary', archiveOptions, async t => {
  const { cold, home } = await isolatedWeb(t)
  const install = await archive(t, home)
  const sessions = await cold(worker, { phase: 'delivery', install })
  assert.deepEqual(Object.keys(sessions), ['standard', 'ptc'])
  for (const [preset, { measurement }] of Object.entries(sessions)) {
    assert.equal(measurement.taskActions, 1)
    assert.equal(measurement.originals, 9)
    assert.equal(measurement.extraRequests, 0)
    assert.equal(measurement.uncachedInput, null)
    t.diagnostic(`${preset}: ${JSON.stringify(measurement)}`)
  }
  for (const phase of ['restore', 'revoke']) {
    assert.equal(await cold(worker, { phase, sessions }), phase)
  }
})

test('eleven child settlements enter one existing step; only L1 adds a single merged fact', archiveOptions, async t => {
  for (const level of ['L0', 'L1']) {
    const { home, cold } = await isolatedWeb(t)
    const install = await archive(t, home)
    const result = await cold(worker, { phase: 'burst', level, install })
    assert.deepEqual(result, { originals: 22, attempts: 2, summaries: 0, hints: level === 'L1' ? 1 : 0 })
  }
})
