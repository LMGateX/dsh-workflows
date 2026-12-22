import assert from 'node:assert/strict'
import test from 'node:test'
import { children, checkCounts, exercise, receiver } from './fixtures/inbox-perf.mjs'
import { summarize } from './fixtures/inbox-stats.mjs'

test('P95 is nearest rank; median averages the two middle observations', () => {
  assert.deepEqual(summarize(Array.from({ length: 30 }, (_, i) => 30 - i)), { median: 15.5, p95: 29, max: 30 })
})

for (const mail of [false, true]) {
  test(mail ? 'current reads one cold sender, sharing full checks with arrivals only'
    : 'empty hot steps do not enumerate historical children or rescan the parent', async t => {
    const kids = children(245)
    const headers = new Map(kids.map(header => [header.id, { header }]))
    const f = await receiver(kids, async id => headers.get(id))
    const groups = []
    await exercise(f, 3, (...args) => groups.push(args), mail)
    t.diagnostic(JSON.stringify(Object.fromEntries(groups.map(([name, samples]) => [name, samples[0].stat]))))
    for (const [name, samples, first] of groups) checkCounts(name, samples, first, f.cold)
  })
}
