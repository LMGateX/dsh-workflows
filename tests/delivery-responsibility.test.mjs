import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'

const root = process.env.DSH_MATTPOCOCK_BUNDLE_ROOT
const url = root ? pathToFileURL(root + '/lib/controls/delivery-responsibility.js') : new URL('../lib/controls/delivery-responsibility.js', import.meta.url)
const { emptyResponsibilities, changeResponsibility: change, readResponsibilities: read, responsibilityFacts: facts,
  observeResponsibilityRuns: observe, assertReportScope, validateResponsibilities: valid } = await import(url)
const handle = { workflowId: 'flow', localTicketId: 'A' }
const context = () => ({ actorRef: 'lead', coordinator: true, now: 100, known: true, running: 1,
  handles: [{ ...handle, generation: 1, held: true }],
  members: ['lead', 'worker', 'supplier', 'reviewer'].map(memberRef => ({ memberRef, name: memberRef, running: memberRef === 'supplier' })) })
const value = { role: 'owner', memberRef: 'worker', delegationRef: 'd1', delegationVersion: 'v1', scopeRef: 'scope-A' }
const link = { action: 'link', operationId: 'link', handle, slot: 'owner', generation: 1, expectedRevision: 0, value }
const list = { action: 'list' }

test('assignment candidates are not owners; explicit link is local, versioned and does not change T or S', () => {
  const ctx = context(), state = emptyResponsibilities(), before = structuredClone(ctx)
  const view = read(state, ctx, list)
  assert.deepEqual(view.rows[0].links, [])
  assert.equal(view.members[1].memberRef, 'worker')
  assert.deepEqual(change(state, ctx, link), { revision: 1, changed: true })
  const after = read(state, ctx, { action: 'get', handle })
  assert.deepEqual(after.rows[0].links.map(({ role, memberRef, revision }) => [role, memberRef, revision]), [['owner', 'worker', 1]])
  assert.deepEqual(ctx, before)
})

const replace = { ...link, action: 'supersede', operationId: 'switch', expectedRevision: 1, expectedDelegationVersion: 'v1',
  value: { ...value, memberRef: 'reviewer', delegationVersion: 'v2' } }
const end = { action: 'end', operationId: 'end', slot: 'owner', expectedRevision: 2, handle, generation: 1, expectedDelegationVersion: 'v2' }
test('slot CAS compares the exact delegation and never changes another person or generation', () => {
  const ctx = context(), state = emptyResponsibilities()
  change(state, ctx, link)
  for (const command of [link, { ...replace, expectedDelegationVersion: 'wrong' }, { ...link, slot: 'second' },
    { ...link, value: { ...value, memberRef: 'not-in-directory' } }, { ...end, value }, { ...replace, owner: true }]) {
    const before = structuredClone(state)
    assert.throws(() => change(state, ctx, command))
    assert.deepEqual(state, before)
  }
  change(state, ctx, replace)
  assert.deepEqual(facts(state, ctx).rows[0].links.map(l => l.memberRef), ['reviewer'])
  assert.throws(() => change(state, ctx, { ...end, expectedDelegationVersion: 'v1' }))
  assert.equal(change(state, ctx, end).revision, 3)
  assert.equal(change(state, ctx, { ...link, operationId: 'relink', expectedRevision: 3 }).revision, 4)
  ctx.handles[0].generation = 2
  assert.throws(() => change(state, ctx, { ...end, expectedRevision: 4, expectedDelegationVersion: 'v1' }))
  assert.equal(change(state, ctx, { ...link, operationId: 'new', generation: 2 }).revision, 1)
  const row = facts(state, ctx).rows[0]
  assert.equal(row.links.length, 1)
  assert.deepEqual(row.history.map(l => [l.revision, l.generation]), [[1, 1], [2, 1], [4, 1]])
})

test('a release does not resurrect a previous no-T slot', () => {
  const ctx = context(), state = emptyResponsibilities()
  ctx.handles[0] = { ...handle, generation: null, held: false }
  change(state, ctx, { ...link, generation: null })
  ctx.handles[0].lastGeneration = 1
  assert.deepEqual(read(state, ctx, list).rows[0].links, [])
})


test('reopening accepts real revisions only, not injected fields, getters, holes or orphan handoffs', () => {
  const ctx = context(), state = emptyResponsibilities()
  change(state, ctx, link); change(state, ctx, replace); change(state, ctx, end)
  const copy = () => JSON.parse(JSON.stringify(state))
  assert.equal(valid(copy()), true)
  for (const corrupt of [s => s.links[1].revision++, s => s.links.pop(), s => delete s.links[0],
    s => { s.links[0].payload = 'injected' }, s => { s.links[1].role = 'reviewer' },
    s => Object.defineProperty(s.links[0], 'slot', { get() { throw Error('read') } })]) {
    const bad = copy(); corrupt(bad); assert.equal(valid(bad), false)
  }
})


test('the new generation never inherits a late outcome; duplicate edges coalesce, conflicting ones are quarantined', () => {
  const ctx = context(), state = emptyResponsibilities()
  const worker = ctx.members[1]
  change(state, ctx, link)
  Object.assign(worker, { running: true, runId: 'old', startedAt: 110 })
  ctx.now = 130
  assert.equal(observe(state, ctx), true)
  assert.equal(observe(state, ctx), false)
  assert.equal(facts(state, ctx).rows[0].links[0].startedAt, 110)
  ctx.handles[0].generation = 2
  change(state, ctx, { ...link, operationId: 'new', generation: 2 })
  Object.assign(worker, { running: false, endedAt: 140, stopReason: 'completed' })
  ctx.now = 150
  observe(state, ctx)
  const row = () => facts(state, ctx).rows[0]
  assert.equal(row().history[0].endedAt, 140)
  assert.equal(row().links[0].endedAt, undefined)
  Object.assign(worker, { runId: 'new', startedAt: 160, endedAt: 170 })
  ctx.now = 200; observe(state, ctx)
  assert.equal(row().links[0].endedAt, 170)
  assert.equal(row().links[0].observedAt, 200)
  worker.stopReason = 'error'
  assert.equal(observe(state, ctx), true)
  assert.equal(row().links[0].endedAt, undefined)
  assert.equal(row().links[0].runConflict, true)
  assert.equal(valid(state), true)
})


function add(ctx, state, role, memberRef, slot = role, h = handle) {
  change(state, ctx, { ...link, slot, operationId: slot + h.localTicketId, handle: h, value: { ...value, role, memberRef } })
}
test('seven rows remain visible; running assistants do not count as owners and partial coverage is not zero', () => {
  const ctx = context(), state = emptyResponsibilities()
  ctx.handles = Array.from('ABCDEFG', localTicketId => ({ ...ctx.handles[0], localTicketId }))
  change(state, ctx, link)
  add(ctx, state, 'assistant', 'supplier')
  const last = { ...handle, localTicketId: 'G' }
  add(ctx, state, 'owner', 'worker', 'owner', last)
  const view = () => read(state, ctx, list)
  assert.equal(view().rows.length, 7)
  assert.deepEqual(view().counts, { held: 7, running: 1, runningOwners: 0, unlinked: 5, noReturn: 0, pending: 7 })
  assert.deepEqual(view().rows[6].l0, { targetRef: 'lead', reason: 'not-running' })
  ctx.members[1].running = true; ctx.members[2].running = false
  assert.equal(view().counts.runningOwners, 1)
  assert.equal(view().rows[6].l0.reason, 'running')
  ctx.known = false
  assert.equal(view().coverage, 'partial')
  assert.equal(view().counts.runningOwners, 1)
  ctx.members[1].running = false
  assert.equal(view().rows[0].links[0].running, null)
  assert.equal(view().rows[0].l0.reason, 'unknown')
  assert.equal(view().rows[0].pending, true)
})


const report = { action: 'report', operationId: 'gap', handle, slot: 'owner', generation: 1, expectedRevision: 1,
  exceptionId: 'missing', expectedExceptionRevision: 0, actionRef: 'test', causeRef: 'supply', consumerRef: 'worker',
  assertionRef: 'a1', evidenceRef: 'gap-ref', observation: 'gap' }
test('an unsupported gap has no return; repeat reports keep the initial evidence time and cannot forge observations', () => {
  const ctx = context(), state = emptyResponsibilities()
  change(state, ctx, link)
  assert.deepEqual(change(state, ctx, report), { revision: 1, changed: true, exceptionRevision: 1 })
  const again = { ...report, operationId: 'again', expectedExceptionRevision: 1 }
  const before = structuredClone(state)
  ctx.now += 999
  assert.deepEqual(change(state, ctx, again), { revision: 1, changed: false, exceptionRevision: 1 })
  const view = facts(state, ctx)
  assert.equal(view.rows[0].exceptions[0].firstAt, 100)
  assert.equal(view.rows[0].exceptions[0].status, 'no-return')
  assert.equal(view.counts.noReturn, 1)
  for (const cmd of [report, { ...again, assertionRef: 'other' }, { ...again, seen: true }, { ...again, result: 'passed' },
    { ...again, observation: 'rechecked' }, { ...again, returnWhen: { kind: 'sent' } }, { ...again, causeRef: 'other' }]) {
    assert.throws(() => change(state, ctx, cmd))
  }
  assert.deepEqual(state, before)
  assert.equal(valid(state), true)
})


test('one producer, two consumers: a restart is not receipt; receipt is not a passed recheck', () => {
  const ctx = context(), state = emptyResponsibilities()
  const b = { ...handle, localTicketId: 'B' }
  ctx.handles.push({ ...b, held: true, generation: 1 })
  const supply = { ...report, producerRef: 'supplier', returnWhen: { kind: 'delivery', ref: 'shared-result' } }
  ctx.members[2].running = false
  for (const h of [handle, b]) {
    add(ctx, state, 'owner', 'worker', 'owner', h)
    change(state, ctx, { ...supply, handle: h, operationId: 'gap' + h.localTicketId })
  }
  const status = () => facts(state, ctx).rows.map(r => r.exceptions[0].status)
  assert.deepEqual(status(), ['unverified', 'unverified'])
  Object.assign(ctx.members[2], { running: true, runId: 'p', startedAt: 102 })
  ctx.now = 105; observe(state, ctx)
  assert.deepEqual(status(), ['waiting', 'waiting'])
  Object.assign(ctx.members[2], { running: false, endedAt: 110 })
  ctx.now = 112; observe(state, ctx)
  assert.deepEqual(status(), ['review-wait', 'review-wait'])
  assert.equal(facts(state, ctx).rows[1].l0.reason, 'review-wait')
  ctx.members[2].running = true
  assert.deepEqual(status(), ['review-wait', 'review-wait'])
  for (const h of [handle, b]) {
    change(state, ctx, { ...supply, operationId: 'receive' + h.localTicketId, handle: h, observation: 'received',
      evidenceRef: 'delivery-ref', expectedExceptionRevision: 1 })
  }
  assert.deepEqual(status(), ['review-receipt', 'review-receipt'])
  const retest = { ...supply, operationId: 'retest', observation: 'rechecked', result: 'failed', versionRef: 'v1',
    evidenceRef: 'retest-1', expectedExceptionRevision: 2 }
  change(state, ctx, retest)
  assert.deepEqual(status(), ['review-receipt', 'review-receipt'])
  const pass = { ...retest, operationId: 'pass', result: 'passed', expectedExceptionRevision: 3 }
  assert.throws(() => change(state, ctx, pass))
  change(state, ctx, { ...pass, evidenceRef: 'retest-2', versionRef: 'v2' })
  assert.deepEqual(status(), ['rechecked', 'review-receipt'])
  assert.deepEqual(facts(state, ctx).rows.map(r => r.exceptions[0].firstAt), [100, 100])
  assert.equal(valid(state), true)
})


test('authorization precedes slot conflicts and row visibility; a contributor cannot read or revise another slot', () => {
  const state = emptyResponsibilities(), ctx = context()
  const other = { ...handle, localTicketId: 'B' }
  ctx.handles.push({ ...other, generation: 1, held: true })
  change(state, ctx, link); add(ctx, state, 'reviewer', 'reviewer', 'review'); add(ctx, state, 'owner', 'supplier', 'owner', other)
  const child = { ...ctx, actorRef: 'worker', coordinator: false }
  change(state, child, report)
  const before = structuredClone(state)
  for (const cmd of [replace, link, end, { ...report, slot: 'review' }, { ...report, slot: 'review', generation: 2 }]) {
    assert.throws(() => change(state, child, cmd), /access-denied/)
  }
  assert.deepEqual(state, before)
  const rows = read(state, child, list)
  assert.equal(rows.rows.length, 1)
  assert.equal(rows.counts.running, 0)
  assert.equal(rows.counts.held, 1)
  assert.doesNotMatch(JSON.stringify(rows), /reviewer|supplier/)
  assert.throws(() => read(state, child, { action: 'get', handle: other }), /access-denied/)
  change(state, ctx, replace)
  assert.deepEqual(read(state, child, list).rows, [])
  assert.throws(() => change(state, child, report), /access-denied/)
  assert.equal(facts(state, ctx).rows[0].history[0].exceptions[0].exceptionId, 'missing')
})


test('UTF-8 pages cover the entire directory and tail, bind the scope and preserve the read cut', () => {
  const state = emptyResponsibilities(), ctx = context()
  ctx.scopeToken = 'grant'
  ctx.members = Array.from({ length: 200 }, (_, i) => ({ memberRef: 'm' + i, name: '成员'.repeat(60), running: false }))
  ctx.handles = Array.from({ length: 350 }, (_, i) => ({ ...ctx.handles[0], localTicketId: '任务' + i }))
  const first = read(state, ctx, list)
  assert.equal(typeof first.next, 'string')
  const follow = { ...list, cursor: first.next }
  for (const mutated of [{ scopeToken: 'changed' }, { actorRef: 'other' }, { running: 12 }]) {
    assert.throws(() => read(state, { ...ctx, ...mutated }, follow), /view-changed/)
  }
  const rows = [], members = []
  let page = first
  for (;;) {
    assert.equal(page.asOf, 100)
    assert(Buffer.byteLength(JSON.stringify(page)) <= 55 * 1024)
    rows.push(...page.rows); members.push(...page.members)
    if (!page.next) break
    ctx.now++
    assert(ctx.now < 150)
    page = read(state, ctx, { ...list, cursor: page.next })
  }
  const full = facts(state, ctx)
  assert.deepEqual(rows, full.rows)
  assert.deepEqual(members, full.members)
  ctx.handles.at(-1).generation++
  assert.throws(() => read(state, ctx, follow), /view-changed/)
})


test('one very large slot list can be reassembled without losing the last current or historical exception', () => {
  const state = emptyResponsibilities(), ctx = context()
  change(state, ctx, link)
  for (let i = 0; i < 100; i++) change(state, ctx, { ...report, operationId: 'gap-' + i, exceptionId: String(i),
    evidenceRef: '文'.repeat(180), causeRef: 'cause-' + i })
  const query = { action: 'get', handle }
  const collect = () => {
    let page = read(state, ctx, query)
    const parts = []
    for (;;) {
      assert(Buffer.byteLength(JSON.stringify(page)) <= 55 * 1024)
      parts.push(...page.rows)
      if (!page.next) break
      page = read(state, ctx, { ...query, cursor: page.next })
    }
    assert(parts.length > 1 && parts.every(p => p.partialRow))
    return parts
  }
  const current = collect()
  assert.equal(current.flatMap(r => r.links).length, 1)
  assert.equal(current.flatMap(r => r.exceptions).length, 100)
  change(state, ctx, replace)
  assert.equal(collect().flatMap(r => r.history).flatMap(l => l.exceptions).length, 100)
})


test('a member gap during a supplier run remains due for review after its end, reopen and restart', () => {
  const ctx = context()
  let state = emptyResponsibilities()
  change(state, ctx, link)
  const producer = ctx.members[2]
  Object.assign(producer, { runId: 'in-flight', startedAt: 105 })
  ctx.now = 106; observe(state, ctx)
  const child = { ...ctx, actorRef: 'worker', coordinator: false, now: 110, known: false, running: 0, members: [ctx.members[1]] }
  change(state, child, { ...report, producerRef: 'supplier', returnWhen: { kind: 'supply', ref: 'a1' } })
  const status = () => read(state, ctx, list).rows[0].exceptions[0].status
  ctx.now = 111; assert.equal(status(), 'waiting')
  const limited = read(state, child, list)
  assert.equal(limited.rows[0].exceptions[0].status, 'unverified')
  Object.assign(producer, { running: false, endedAt: 120, stopReason: 'completed' })
  ctx.now = 121; observe(state, ctx)
  const ended = status()
  state = JSON.parse(JSON.stringify(state))
  assert.equal(valid(state), true)
  ctx.members[2] = { memberRef: 'supplier', name: 'supplier', running: true, runId: 'new', startedAt: 130 }
  ctx.now = 131; observe(state, ctx)
  assert.deepEqual([ended, status()], ['review-wait', 'review-wait'])
  assert.deepEqual(read(state, child, list), limited)
  assert.doesNotMatch(JSON.stringify(limited), /supplier|in-flight/)
})

test('late observations require paired, consistent supplier edges overlapping the member gap', () => {
  const ctx = context(), state = emptyResponsibilities()
  change(state, ctx, link)
  const child = { ...ctx, actorRef: 'worker', coordinator: false, known: false, running: 0, members: [ctx.members[1]] }
  change(state, child, { ...report, producerRef: 'supplier', returnWhen: { kind: 'supply', ref: 'a1' } })
  const producer = ctx.members[2]
  const status = () => facts(state, ctx).rows[0].exceptions[0].status
  ctx.now = 120
  Object.assign(producer, { running: false, runId: 'old', startedAt: 70, endedAt: 90 })
  observe(state, ctx)
  assert.equal(status(), 'unverified', 'ending before report is not a return, even if observed later')
  Object.assign(ctx.members[3], { runId: 'other', startedAt: 95, endedAt: 105 })
  observe(state, ctx)
  assert.equal(status(), 'unverified', 'an unrelated member cannot invalidate this wait')
  delete producer.startedAt
  Object.assign(producer, { runId: 'unpaired', endedAt: 110 })
  observe(state, ctx)
  assert.equal(status(), 'unverified')
  Object.assign(producer, { runId: 'bad', startedAt: 112, endedAt: 109 })
  assert.equal(status(), 'unverified', 'reversed live edges are not evidence')
  observe(state, ctx)
  assert.equal(status(), 'unverified')
  Object.assign(producer, { runId: 'matching', startedAt: 99, endedAt: 107 })
  assert.equal(status(), 'review-wait', 'live pair before persistence')
  observe(state, ctx)
  ctx.members = [ctx.members[0]]; ctx.known = false
  assert.equal(status(), 'review-wait', 'stored pair after the supplier left the live directory')
})

test('a contradictory old end cannot invalidate the coordinator’s witnessed in-flight activation', () => {
  const ctx = context(), state = emptyResponsibilities()
  change(state, ctx, link)
  Object.assign(ctx.members[2], { runId: 'witnessed', startedAt: 80 })
  observe(state, ctx)
  change(state, ctx, { ...report, producerRef: 'supplier', returnWhen: { kind: 'supply', ref: 'a1' } })
  ctx.now = 110
  Object.assign(ctx.members[2], { running: false, endedAt: 90 })
  observe(state, ctx)
  assert.equal(facts(state, ctx).rows[0].exceptions[0].status, 'unverified')
})

test('a confirmed in-flight producer can end after the gap; a stale run or unrelated claim cannot resolve it', () => {
  const ctx = context(), state = emptyResponsibilities()
  change(state, ctx, link)
  const producer = ctx.members[2]
  Object.assign(producer, { runId: 'already-active', startedAt: 95 })
  observe(state, ctx)
  const gap = { ...report, producerRef: 'supplier', returnWhen: { kind: 'supply', ref: 'a1' } }
  change(state, ctx, gap)
  const view = () => facts(state, ctx)
  assert.equal(view().rows[0].exceptions[0].status, 'waiting')
  Object.assign(producer, { running: false, endedAt: 105, stopReason: 'completed' })
  ctx.now = 110; observe(state, ctx)
  assert.equal(view().rows[0].exceptions[0].status, 'review-wait')
  assert.equal(view().members[2].startedAt, 95)
  assert.equal(view().members[2].endedAt, 105)
  const claim = { ...gap, operationId: 'claim', exceptionId: 'other', consumerRef: 'reviewer', observation: 'rechecked',
    result: 'passed', versionRef: 'x' }
  assert.throws(() => change(state, ctx, claim), /access-denied/)
  assert.equal(view().rows[0].exceptions.length, 1)
})


test('old no-T commands cannot collide with an equal-revision no-T slot after release', () => {
  const ctx = context(), state = emptyResponsibilities()
  ctx.handles[0] = { ...handle, generation: null, held: false }
  const unheld = { ...link, generation: null }
  change(state, ctx, unheld)
  ctx.handles[0].lastGeneration = 1
  const row = read(state, ctx, list).rows[0]
  assert.equal(row.lastGeneration, 1)
  assert.throws(() => change(state, ctx, unheld), /revision-conflict/)
  change(state, ctx, { ...unheld, lastGeneration: 1, operationId: 'after-release' })
  const stale = { ...report, generation: null }
  assert.throws(() => change(state, ctx, stale), /revision-conflict/)
  change(state, ctx, { ...stale, lastGeneration: 1 })
  const member = { ...ctx, coordinator: false, actorRef: 'worker' }
  const check = () => assertReportScope(state, member, { ...stale, lastGeneration: 1 })
  check()
  change(state, ctx, { ...replace, generation: null, lastGeneration: 1 })
  assert.throws(check, /access-denied/)
})


test('a verbatim handoff is not a new delegation and cannot erase uncovered work', () => {
  const state = emptyResponsibilities(), ctx = context()
  change(state, ctx, link); change(state, ctx, report)
  const before = structuredClone(state)
  ctx.now++
  const duplicate = change(state, ctx, { ...replace, value })
  assert.deepEqual(duplicate, { revision: 1, changed: false })
  assert.deepEqual(state, before)
  assert.equal(read(state, ctx, list).rows[0].exceptions.length, 1)
})


test('no-T creation uses a JSON-stable zero epoch; corruption cannot mask a negative zero', () => {
  const state = emptyResponsibilities(), ctx = context()
  ctx.handles[0] = { ...handle, generation: null, held: false }
  change(state, ctx, { ...link, generation: null })
  assert.deepEqual(state, JSON.parse(JSON.stringify(state)))
  state.links[0].epoch = -0
  assert.equal(valid(state), false)
})

test('delivered inactive references remain candidates without inventing pending work; a real hold still matters', () => {
  const state = emptyResponsibilities(), ctx = context()
  ctx.handles[0] = { ...handle, generation: null, held: false, progress: { status: 'delivered' } }
  const view = () => read(state, ctx, list)
  assert.equal(view().rows[0].l0.reason, 'inactive')
  assert.equal(view().counts.unlinked, 0)
  assert.equal(view().counts.pending, 0)
  Object.assign(ctx.handles[0], { held: true, generation: 1 })
  assert.equal(view().rows[0].l0.reason, 'unlinked')
})


test('a missing live directory does not retract a proven end or disclose another member to the consumer', () => {
  const state = emptyResponsibilities(), ctx = context()
  change(state, ctx, link)
  change(state, ctx, { ...report, producerRef: 'supplier', returnWhen: { kind: 'delivered', ref: 'part-a' } })
  Object.assign(ctx.members[2], { runId: 'supplier-run', startedAt: 101, endedAt: 105, stopReason: 'completed', running: false })
  ctx.now = 110; observe(state, ctx)
  const child = { ...ctx, actorRef: 'worker', coordinator: false, known: false, members: [ctx.members[1]] }
  const limited = read(state, child, list)
  assert.equal(limited.rows[0].exceptions[0].status, 'unverified')
  assert.doesNotMatch(JSON.stringify(limited), /supplier/)
  const missing = { ...ctx, known: false, members: [ctx.members[0]] }
  const view = read(state, missing, list)
  assert.equal(view.coverage, 'partial')
  assert.equal(view.rows[0].exceptions[0].status, 'review-wait')
  assert.equal(view.rows[0].links[0].running, null)
})


test('persisted data rejects invented duplicate revisions and unmarked contradictory run times', () => {
  const ctx = context(), state = emptyResponsibilities()
  change(state, ctx, link); change(state, ctx, report)
  Object.assign(ctx.members[1], { runId: 'r1', startedAt: 105, endedAt: 110 })
  ctx.now = 120; observe(state, ctx)
  const copy = structuredClone(state)
  copy.links[0].reports.push({ ...copy.links[0].reports[0], revision: 2, at: 200 })
  assert.equal(valid(copy), false)
  state.runs[0].end.at = 103
  assert.equal(valid(state), false)
})


test('reviewer completions and 150 duplicate edges do not replace an owner or produce extra L0 actions', () => {
  const state = emptyResponsibilities(), ctx = context()
  change(state, ctx, link)
  ctx.members[1].running = true
  add(ctx, state, 'reviewer', 'reviewer', 'verify')
  const initial = facts(state, ctx).rows[0].l0
  for (let i = 0; i < 11; i++) {
    ctx.now = 200 + 2 * i
    Object.assign(ctx.members[3], { runId: 'r-' + i, startedAt: ctx.now - 1, endedAt: ctx.now, stopReason: 'completed' })
    assert.equal(observe(state, ctx), true)
  }
  const before = structuredClone(state)
  for (let i = 0; i < 150; i++) { ctx.now++; assert.equal(observe(state, ctx), false) }
  const row = read(state, ctx, list).rows[0]
  assert.deepEqual(row.l0, initial)
  assert.equal(row.links.find(l => l.role === 'reviewer').runId, 'r-10')
  assert.equal(row.pending, false)
  assert.deepEqual(state, before)
})

test('invalid request fields and forged program sources fail without writes or diagnostic text', () => {
  const state = emptyResponsibilities(), ctx = context()
  const before = structuredClone(state)
  for (const cmd of [{ ...link, generation: undefined }, { ...link, privateKey: 'hidden' }, { ...link, value: { ...value, running: true } },
    { ...link, handle: { ...handle, instanceId: 'elsewhere' } }, { ...link, value: { ...value, delegationVersion: 2 } },
    { ...link, slot: 'assistant' }, { ...link, value: { ...value, role: 'owner-other' } }]) {
    assert.throws(() => change(state, ctx, cmd), { message: 'invalid-input' })
  }
  for (const q of [{ ...list, handle }, { ...list, owner: true }, { ...list, cursor: null }]) {
    assert.throws(() => read(state, ctx, q), { message: 'invalid-input' })
  }
  assert.deepEqual(state, before)
})
