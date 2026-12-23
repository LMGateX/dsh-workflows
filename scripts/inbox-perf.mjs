// Run alone with TMPDIR on a private disk and DSH_CONTROLS_HOST_ROOT set to
// the stock Web CLI root. Optional DSH_MATTPOCOCK_BUNDLE_ROOT selects an
// extracted package instead of source. No profile, model or network is used.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, statfs } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { loadSDK } from '../tests/fixtures/session-sdk.mjs'
import { children, checkCounts, exercise, receiver } from '../tests/fixtures/inbox-perf.mjs'
import { summarize } from '../tests/fixtures/inbox-stats.mjs'

const { TMPDIR, DSH_CONTROLS_HOST_ROOT: host } = process.env
assert(TMPDIR && isAbsolute(TMPDIR) && host && isAbsolute(host))
const parent = await realpath(TMPDIR)
assert(parent !== '/tmp' && !parent.startsWith('/tmp/') && (await statfs(parent)).type !== 0x01021994)
const cli = JSON.parse(await readFile(join(host, 'package.json'), 'utf8'))
assert.equal(cli.name, '@deepseek-ai/dsh')
assert.equal(cli.version, '0.4.0-alpha.1')
const { Context } = await loadSDK('@deepseek-ai/cordis')
const { JsonlSessionPersistence } = await loadSDK('@deepseek-ai/dsh-session-persistence-jsonl')

const ctx = new Context()
const root = await mkdtemp(join(parent, 'inbox-perf-'))
try {
  const db = new JsonlSessionPersistence(ctx, { root, compression: 'zstd' })
  const kids = children(245)
  for (const header of kids) {
    const file = await db.create(header)
    try { await file.flush() } finally { await file.close() }
  }
  const stat = (id, options) => db.stat(id, options)
  for (const projects of [1, 194]) {
    if (projects > 1) for (let i = 1; i < projects; i++) await mkdir(join(root, `--project-${i}--`))
    assert.equal((await readdir(root, { withFileTypes: true })).filter(e => e.isDirectory()).length, projects)
    assert.equal((await stat(kids[0].id)).header.parentSession, kids[0].parentSession)
    for (const [members, mixed, mail] of [[0], [8], [245], [245, true], [245, false, true]]) {
      const f = await receiver(kids.slice(0, members), stat, mixed)
      await exercise(f, 30, (state, samples, first) => {
        const wallMs = summarize(samples.map(s => s.wall)), mainMs = summarize(samples.map(s => s.cpu))
        const sum = name => samples.reduce((total, s) => total + s[name], 0)
        console.log(JSON.stringify({ node: process.version, cli: cli.version, projects, members, coldMembers: f.cold, state,
          first: first && { wallMs: first.wall, mainMs: first.cpu, stat: first.stat, events: first.events, catalog: first.catalog },
          requests: samples.length, wallMs, mainMs, stat: sum('stat'), catalog: sum('catalog'), events: sum('events'),
          observations: sum('observations') }))
        checkCounts(state, samples, first, f.cold)
        if (first && !state.startsWith('current-')) assert(wallMs.p95 <= 50, `${state} P95 exceeded 50 ms`)
      }, mail)
    }
  }
} finally {
  await ctx.fiber.dispose()
  assert.equal(await realpath(root), root)
  await rm(root, { recursive: true })
}
