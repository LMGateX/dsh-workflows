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

function verifyResponsibilityHints(shown) {
  assert(shown.length === 2 || shown.length === 3)
  const batches = shown.map(message => {
    assert(Buffer.byteLength(message) < 1024)
    assert.doesNotMatch(message, /C09|private/)
    const match = /^Responsibility facts coverage=(?:complete|partial) total=7 omitted=(\d+) (.+) active=7 ref=[a-f0-9]{12} workflows_responsibility\(\{request:\{action:"list"\}\}\) T: host window snapshot; non-authoritative, not real-time, may lag[.].*latest delivery document.*host denials[.]$/.exec(message)
    assert(match, message)
    const rows = match[2].split(' ')
    assert.equal(Number(match[1]), 7 - rows.length)
    return rows
  })
  const [first, supplement] = batches
  assert.deepEqual(first.slice(0, 2), ['flow/B07/D20@1:unlinked', 'flow/B08/D20@1:unlinked'])
  assert.match(first[2], /^ref#[a-f0-9]{12}@1:unlinked$/)
  assert.deepEqual(first.slice(3), ['flow/chapter-4@1:unlinked'])
  // If the second native return lacked the tool, the next eligible request
  // must carry the changed seventh row together with the two unseen rows.
  const unseen = ['flow/chapter-5@1:unlinked', 'flow/chapter-6@1:unlinked']
  if (batches.length === 3) {
    assert.deepEqual(supplement, [...unseen, 'flow/chapter-7@1:unlinked'])
    assert.equal(batches[2].length, 1)
  } else {
    assert.deepEqual(supplement.slice(1), unseen)
  }
  assert.match(batches.at(-1)[0], /^flow\/chapter-7@1:(?:check-next|not-running|unknown)$/)
}

test('a bound lead receives only committed direct mail after the grant boundary', archiveOptions, async t => {
  const { cold, home } = await isolatedWeb(t)
  const install = await archive(t, home)
  const sessions = await cold(worker, { phase: 'delivery', install })
  assert.deepEqual(Object.keys(sessions), ['standard', 'ptc'])
  for (const [preset, { measurement }] of Object.entries(sessions)) {
    verifyResponsibilityHints(measurement.shown)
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

// This measurement creates eleven actual subagents in one live turn. Other
// cold installs must not compete with the in-flight delivery proof.
const burst = 'eleven child settlements enter one existing step; only L1 adds a single merged fact'
export const isolatedTitles = new Set([burst])
test(burst, archiveOptions, async t => {
  for (const phase of ['burst', 'takeover-burst']) for (const level of ['L0', 'L1']) {
    const { home, cold } = await isolatedWeb(t)
    const install = await archive(t, home)
    const result = await cold(worker, { phase, level, install })
    assert.deepEqual(result, { originals: 22, attempts: 2, summaries: 0, hints: level === 'L1' ? 1 : 0 })
  }
})

test('archived returns leave five open exceptions; the next eligible request carries the unseen fifth', archiveOptions, async t => {
  const { cold, home } = await isolatedWeb(t)
  const install = await archive(t, home)
  const worker = new URL('./fixtures/skill-loader-web/delivery-backlog.mjs', import.meta.url)
  const results = await cold(worker, { install })
  t.diagnostic(JSON.stringify(results))
  for (const preset of ['standard', 'ptc']) {
    const { batches, offered } = results[preset]
    // A pending storage proof can withdraw a declaration for one turn on rc.4.
    // Observe the actual Standard/active PTC surface, not the saved grant.
    const verify = (rows, availability) => {
      const eligible = rows.filter((_, i) => availability[i])
      assert(eligible.length >= 2, preset + ' requires two eligible requests')
      assert.deepEqual(rows.filter((_, i) => !availability[i]).flat(), [], preset)
      assert.deepEqual(eligible.map(batch => batch.length), [4, 1, ...Array(eligible.length - 2).fill(0)], preset)
      assert.deepEqual(eligible.flat().sort(), [1, 2, 3, 4, 5], preset)
    }
    verify(batches, offered)
    const [first, second] = batches.filter((_, i) => offered[i])
    const gap = [true, false, true]
    verify([first, [], second], gap)
    for (const wrong of [[first, second, []], [first, [], [first[0]]], [first, [], []]]) {
      assert.throws(() => verify(wrong, gap), assert.AssertionError)
    }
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

test('rc.4 control: cold resume cannot distinguish clear from keep after claiming the sole input', archiveOptions, async t => {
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
    // Characterize rc.4. Neither branch establishes reliable handoff.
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
