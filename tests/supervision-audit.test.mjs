import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseSupervisionDocument } from '../lib/controls/supervision-audit.js'

const at = Date.UTC(2026, 0, 2)
const retained = { schemaVersion: 1, revision: 2, ownerSessionId: 'root', workspaceId: 'W', createdAt: at,
  lastScheduledAt: at, lastSuspicionAt: null, consecutiveOnTrack: 0, backoffUntil: null,
  hourKey: '2026-01-02T00', hourCalls: 1, dailyKey: '2026-01-02', dailyCalls: 1, dailyTokens: 321,
  episodes: [{ episodeId: 'legacy', ownerSessionId: 'root', ticketId: 'T1', research: true, at, trigger: 'scheduled',
    verdict: 'uncertain', severity: 'concern', observed: 'retained observation', possibleIssue: 'check', confidence: 0.6,
    delivery: 'card', evidence: { events: 1, productWrites: 1, supportWrites: 0, productFiles: ['src/old.ts'],
      supportFiles: [], noProductHours: 0, rootsConfigured: true } }],
}


test('retained supervision episodes preserve evidence and tolerate legacy missing ticket attribution', () => {
  assert.deepEqual(parseSupervisionDocument(retained), retained)
  const { ticketId, research, ...legacy } = retained.episodes[0]
  const parsed = parseSupervisionDocument({ ...retained, episodes: [legacy] })
  assert.deepEqual(parsed.episodes, [{ ...legacy, ticketId: null, research: false }])
})

test('retained evidence rejects malformed fields, duplicate paths and unsupported versions', () => {
  const [episode] = retained.episodes
  for (const invalid of [{ ...episode, confidence: 2 }, { ...episode, trigger: 'unknown' },
    { ...episode, evidence: { ...episode.evidence, productFiles: ['a', 'a'] } }]) {
    assert.throws(() => parseSupervisionDocument({ ...retained, episodes: [invalid] }))
  }
  assert.throws(() => parseSupervisionDocument({ ...retained, schemaVersion: 2 }))
})
