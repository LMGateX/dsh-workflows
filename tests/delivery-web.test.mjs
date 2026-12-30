import assert from 'node:assert/strict'
import { webCases } from '../scripts/lib/web-cases.mjs'
import { isolatedWeb } from '../scripts/skill-loader-web.mjs'
import { archive, archiveOptions } from './fixtures/skill-loader-web/switch.mjs'

export const { test, titles } = webCases(import.meta.url)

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
    assert.deepEqual(measurement.shown, [])
    assert.equal(measurement.originals, 9)
    assert.equal(measurement.extraRequests, 0)
    assert.equal(measurement.uncachedInput, null)
    t.diagnostic(`${preset}: ${JSON.stringify(measurement)}`)
  }
  for (const phase of ['restore', 'revoke']) {
    assert.equal(await cold(worker, { phase, sessions }), phase)
  }
})

// This measurement creates eleven actual subagents in one live turn. Other
// cold installs must not compete with the in-flight delivery proof.
const burst = 'eleven child settlements enter one existing step without reminders over new mail'
export const isolatedTitles = new Set([burst])
test(burst, archiveOptions, async t => {
  for (const phase of ['burst', 'takeover-burst']) for (const level of ['L0', 'L1']) {
    const { home, cold } = await isolatedWeb(t)
    const install = await archive(t, home)
    const result = await cold(worker, { phase, level, install })
    assert.deepEqual(result, { originals: 22, attempts: 2, summaries: 0, hints: 0 })
  }
})

const observer = new URL('./fixtures/skill-loader-web/delivery-observe.mjs', import.meta.url)

test('I1 control: repeated inbox reads accumulate full originals in the same work request', archiveOptions, async t => {
  const { cold, home } = await isolatedWeb(t)
  const install = await archive(t, home)
  const observations = await cold(observer, { phase: 'copies', install })
  for (const preset of ['standard', 'ptc']) {
    t.diagnostic(`${preset}: ${JSON.stringify(observations[preset])}`)
    const { counts } = observations[preset]
    const verify = samples => assert.deepEqual(samples, [1, 2, 3])
    verify(counts)
    assert.throws(() => assert.deepEqual(counts, [1, 1, 1]), assert.AssertionError)
    assert.throws(() => verify(counts.slice(1)), assert.AssertionError)
    assert.throws(() => verify(counts.with(2, 2)), assert.AssertionError)
    if (preset === 'ptc') {
      assert.equal(observations.ptc.inOneProgram, 5)
      assert.equal(observations.ptc.retained, 7)
    }
  }
})

test('stock DSH control: cold resume cannot distinguish clear from keep after claiming the sole input', archiveOptions, async t => {
  for (const preset of ['standard', 'ptc']) {
    const results = {}
    for (const stage of ['claimed', 'entered', 'cancel', 'clear', 'keep']) {
      const { interrupt, cold } = await isolatedWeb(t)
      const hit = await interrupt(observer, { phase: 'interrupt', preset, stage })
      results[stage] = await cold(observer, { phase: 'reopen', hit })
      t.diagnostic(`${preset} ${stage}: ${JSON.stringify(results[stage])}`)
    }
    assert.deepEqual(results.claimed, { queued: 1, committed: 0, requests: 0,
      transitions: ['insert', 'claim', 'turn/end', 'insert'] })
    // Characterize the installed host. Neither branch establishes reliable handoff.
    assert.deepEqual(results.entered, { queued: 0, committed: 0, requests: 0,
      transitions: ['insert', 'claim', 'step/start', 'step/end', 'turn/end'] })
    assert.deepEqual(results.cancel, results.entered)
    assert.deepEqual(results.clear, results.keep)
    assert.deepEqual(results.clear, results.claimed)
  }
})

test('workspace takeover delivers notices, reuses full originals and restores only current after cold compaction', archiveOptions, async t => {
  const worker = new URL('./fixtures/skill-loader-web/delivery-takeover.mjs', import.meta.url)
  const { cold, home } = await isolatedWeb(t)
  const install = await archive(t, home)
  const sessions = await cold(worker, { install })
  assert.deepEqual(await cold(worker, { sessions }), { standard: true, ptc: true })
})

test('interrupted takeover reconciles the original ID on the next native request without a second wake', archiveOptions, async t => {
  for (const preset of ['standard', 'ptc']) {
    for (const stage of ['committed', 'queued', 'claimed', 'entered', 'clear', 'keep', 'cancel']) {
      const { interrupt, cold, home } = await isolatedWeb(t)
      const install = await archive(t, home)
      const hit = await interrupt(observer, { phase: 'interrupt', preset, stage, install })
      assert.equal(await cold(observer, { phase: 'recover', hit }), stage)
    }
  }
})

test('a rejected handoff does not block later mail and removal leaves native delivery', archiveOptions, async t => {
  const worker = new URL('./fixtures/skill-loader-web/delivery-takeover.mjs', import.meta.url)
  for (const preset of ['standard', 'ptc']) {
    const { cold, home } = await isolatedWeb(t)
    const install = await archive(t, home)
    const id = await cold(worker, { install, preset, mode: 'reject' })
    assert.equal(await cold(worker, { id, preset, mode: 'removed' }), 'native')
  }
})
