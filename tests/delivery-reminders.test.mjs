import assert from 'node:assert/strict'
import test from 'node:test'
import './fixtures/runtime-host.mjs'
import { createHash } from 'node:crypto'

const { reminded, validateReminders } = await import('../src/controls/delivery-reminders.ts')
const key = x => createHash('sha256').update(JSON.stringify(x)).digest('hex')

function legacyState() {
  const recipient = key('private-session')
  const rows = { [key('first')]: { version: key(1), missed: false, lastShown: 1 },
    [key('second')]: { version: key(2), missed: true, missedSince: 1, lastShown: 0 } }
  return { recipients: { [recipient]: { coverage: 'partial', turns: [key(['lead', '1'])], supplement: true, rows } } }
}

test('prior reminder witnesses still consume the same lead turn without replaying responsibility hints', () => {
  const state = legacyState()
  const prior = structuredClone(state)
  assert.equal(reminded(state, 'private-session', '1'), true)
  assert.equal(reminded(state, 'private-session', '2'), false)
  assert.equal(reminded(state, 'other', '1'), false)
  assert.deepEqual(state, prior)
})

test('old receipts retain their debt but cannot smuggle new or invalid omission ordinals', () => {
  const state = legacyState()
  const rows = Object.values(Object.values(state.recipients)[0].rows)
  const missed = rows.find(row => row.missed)
  assert.equal(validateReminders(state, 1), false)
  for (const ordinal of [0, -1, 2, null]) {
    missed.missedSince = ordinal
    assert.equal(validateReminders(state), false)
  }
  delete missed.missedSince
  assert.equal(validateReminders(state, 1), true)
  rows.find(row => !row.missed).missedSince = 1
  assert.equal(validateReminders(state), false)
})

test('only valid JSON receipts survive storage, without identifiers, message bodies or progress text', () => {
  const sent = legacyState()
  assert.equal(validateReminders(sent), true)
  assert.doesNotMatch(JSON.stringify(sent), /private-|T1|flow|unlinked/)
  for (const invalid of [null, [], {}, { ...sent, body: 'message' }, { recipients: { bad: {} } }])
    assert.equal(validateReminders(invalid), false)
  for (const damage of [
    l => l.turns.push(l.turns[0]), l => { l.turns = Array(1) }, l => { l.coverage = null },
    l => { l.rows.extra = {} }, l => { Object.values(l.rows)[0].lastShown = 2 },
    l => { Object.values(l.rows)[0].version = 'text' }, l => { Object.values(l.rows)[1].missed = false },
  ]) {
    const broken = structuredClone(sent)
    damage(Object.values(broken.recipients)[0])
    assert.equal(validateReminders(broken), false)
  }
})
