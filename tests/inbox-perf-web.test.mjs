import assert from 'node:assert/strict'
import test from 'node:test'
import { isolatedWeb } from '../scripts/skill-loader-web.mjs'
import { archive, archiveOptions } from './fixtures/skill-loader-web/switch.mjs'

const worker = new URL('./fixtures/skill-loader-web/inbox-perf.mjs', import.meta.url)
const states = ['never', 'open', 'closed']

const large = process.env.DSH_INBOX_PERF_LARGE_WEB === '1'
const wide = process.env.DSH_INBOX_PERF_WIDE_WEB === '1'
const matrix = large ? [[1, 8], [194, 8]] : [[1, 8]]
if (wide) matrix.push([194, 245])
for (const [projects, members] of matrix) {
  test(`Web: warm step gaps stay within 250 ms of never-enabled P95 (${projects} projects, ${members} members)`, large || wide ? {} : archiveOptions, async t => {
    const report = {}
    // Split the large case across equally isolated workers (90 s per cold boot).
    for (const group of projects === 1 ? [states] : states.map(state => [state])) {
      const { cold, home } = await isolatedWeb(t)
      const install = await archive(t, home)
      Object.assign(report, await cold(worker, { install, projects, members, states: group }))
    }
    t.diagnostic(JSON.stringify({ projects, members, ...report }))
    for (const state of ['open', 'closed']) {
      const delta = report[state].gapMs.p95 - report.never.gapMs.p95
      assert(delta <= 250, `${state} P95 increased by ${delta} ms`)
    }
  })
}
