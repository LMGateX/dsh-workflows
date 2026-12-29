import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'

const root = process.env.DSH_MATTPOCOCK_BUNDLE_ROOT
const url = root ? pathToFileURL(root + '/lib/controls/delivery-responsibility.js') : new URL('../lib/controls/delivery-responsibility.js', import.meta.url)
const { emptyResponsibilities, changeResponsibility: change, readResponsibilities: read, responsibilityFacts: facts,
  observeResponsibilityRuns: observe, assertReportScope, validateResponsibilities: valid } = await import(url)
const handle = { workflowId: 'flow', localTicketId: 'A' }
const taskSource = () => 'a'.repeat(64)
const context = () => ({ actorRef: 'lead', coordinator: true, now: 100, known: true, running: 1,
  handles: [{ ...handle }], taskSource,
  members: ['lead', 'worker', 'supplier', 'reviewer'].map(memberRef => ({ memberRef, name: memberRef, running: memberRef === 'supplier' })) })
const value = { role: 'owner', memberRef: 'worker', delegationRef: 'd1', delegationVersion: 'v1', scopeRef: 'scope-A' }
const link = { action: 'link', operationId: 'link', handle, slot: 'owner', expectedRevision: 0, value }
const list = { action: 'list' }
// Schema 1 stored numeric partitions, never the new delegation discriminator.
const legacyState = state => ({ ...state, links: state.links.map(({ taskSource, ...l }) => ({ ...l, epoch: 1 })) })

test('assignment candidates are not owners; explicit link is local, versioned and does not change T or S', () => {
  const ctx = context(), state = emptyResponsibilities(), before = context()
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
const end = { action: 'end', operationId: 'end', slot: 'owner', expectedRevision: 2, handle, expectedDelegationVersion: 'v2' }
test('slot CAS compares the exact delegation and never resets after an end', () => {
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
  assert.throws(() => change(state, ctx, { ...end, expectedDelegationVersion: 'v1' }), /revision-conflict/)
  assert.throws(() => change(state, ctx, { ...link, generation: 2 }), /invalid-input/)
  const row = facts(state, ctx).rows[0]
  assert.equal(row.links[0].revision, 4)
  assert.deepEqual(row.history.map(l => l.revision), [1, 2])
})

test('numeric legacy slots retain open evidence without granting current membership or resetting a new delegation', () => {
  const ctx = context(), state = emptyResponsibilities()
  const child = { ...ctx, coordinator: false, actorRef: 'worker' }
  for (const epoch of [1, -1, 0]) {
    change(state, ctx, link); change(state, ctx, report)
    delete state.links.at(-1).taskSource
    state.links.at(-1).epoch = epoch
  }
  const prior = structuredClone(state)
  assert.equal(valid(prior, 1), true); assert.equal(valid(prior, 2), true)
  const row = read(state, { ...ctx, inspectHistory: true }, { action: 'get', handle }).rows[0]
  assert.deepEqual(row.links, []); assert.deepEqual(row.exceptions, [])
  assert.deepEqual(row.history.map(l => [l.legacy, l.historyId, l.exceptions[0].timeline[0].evidenceRef]),
    ['0', '1', '2'].map(id => [true, id, 'gap-ref']))
  assert.doesNotMatch(JSON.stringify(row), /epoch|generation|held/iu)
  assert.deepEqual(read(state, child, list).rows, [])
  assert.throws(() => assertReportScope(state, child, report), /access-denied/)
  assert.deepEqual(state, prior)
  change(state, ctx, link)
  assert.deepEqual(read(state, child, list).rows[0].history, [])
  assert.deepEqual(state.links.slice(0, 3), prior.links)
  assert.equal(valid(state), true)
})


test('unbound delegations are retained for explicit operator inspection but do not authorize a new map', () => {
  const ctx = context(), state = emptyResponsibilities(), get = { action: 'get', handle }
  change(state, ctx, link); change(state, ctx, report)
  delete state.links[0].taskSource // schema 2 before mapped authorizations
  const prior = structuredClone(state)
  assert.equal(valid(prior, 2), true)
  const operator = { ...ctx, inspectHistory: true, handles: [], taskSource: () => undefined }
  assert.deepEqual(read(state, operator, list).rows, [])
  const row = read(state, operator, get).rows[0]
  assert.deepEqual(row.links, [])
  assert.equal(row.history[0].legacy, true)
  assert.equal(row.history[0].exceptions[0].timeline[0].evidenceRef, 'gap-ref')
  assert.deepEqual(read(state, ctx, get).rows[0].history, [])
  assert.throws(() => change(state, ctx, report), /access-denied/)
  assert.deepEqual(state, prior)
  change(state, ctx, link)
  assert.equal(valid(state), true)
  assert.equal(read(state, ctx, get).rows[0].links[0].revision, 1)
  assert.deepEqual(state.links[0], prior.links[0])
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


test('the new delegation never inherits a late outcome; duplicate edges coalesce, conflicting ones are quarantined', () => {
  const ctx = context(), state = emptyResponsibilities()
  const worker = ctx.members[1]
  change(state, ctx, link)
  Object.assign(worker, { running: true, runId: 'old', startedAt: 110 })
  ctx.now = 130
  assert.equal(observe(state, ctx), true)
  assert.equal(observe(state, ctx), false)
  assert.equal(facts(state, ctx).rows[0].links[0].startedAt, 110)
  change(state, ctx, { ...replace, value: { ...value, delegationVersion: 'v2' } })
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
  assert.deepEqual(view().counts, { running: 1, runningOwners: 0, unlinked: 5, noReturn: 0, pending: 7 })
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


const report = { action: 'report', operationId: 'gap', handle, slot: 'owner', expectedRevision: 1,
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
  ctx.handles.push({ ...b })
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
  assert.deepEqual(status(), ['unverified', 'unverified'], 'one live supplier is not two commissioned starts')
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
  const consumer = { ...ctx, actorRef: 'worker', coordinator: false }
  assert.throws(() => change(state, ctx, retest), /access-denied/, 'lead cannot recheck on behalf of the consumer')
  change(state, consumer, retest)
  assert.deepEqual(status(), ['review-receipt', 'review-receipt'])
  const pass = { ...retest, operationId: 'pass', result: 'passed', expectedExceptionRevision: 3 }
  assert.throws(() => change(state, consumer, pass), /revision-conflict/)
  change(state, consumer, { ...pass, evidenceRef: 'retest-2', versionRef: 'v2' })
  assert.deepEqual(status(), ['rechecked', 'review-receipt'])
  assert.deepEqual(facts(state, ctx).rows.map(r => r.exceptions[0].firstAt), [100, 100])
  assert.equal(valid(state), true)
})


const preview = { ...handle, localTicketId: 'B07/D20' }
test('the same node number in another batch inherits neither ownership nor a passed recheck', () => {
  const ctx = context(), state = emptyResponsibilities()
  const next = { ...handle, localTicketId: 'B08/D20' }
  ctx.handles = [preview, next].map(h => ({ ...h }))
  add(ctx, state, 'owner', 'worker', 'owner', preview)
  const owner = { ...ctx, coordinator: false, actorRef: 'worker' }
  const gap = { ...report, handle: preview }
  change(state, owner, gap)
  assert.deepEqual(read(state, ctx, list).rows.map(r => r.l0.reason), ['no-return', 'unlinked'])
  change(state, owner, { ...gap, operationId: 'pass', expectedExceptionRevision: 1, observation: 'rechecked',
    result: 'passed', versionRef: 'build-7', evidenceRef: 'proof-7' })
  const { rows, counts } = read(state, ctx, list)
  assert.deepEqual(rows.map(r => [r.handle, r.l0.reason, r.exceptions.map(e => e.status)]), [
    [preview, 'not-running', ['rechecked']], [next, 'unlinked', []],
  ])
  assert.ok(!('held' in counts)); assert.equal(counts.pending, 2)
  assert.throws(() => read(state, owner, { action: 'get', handle: next }), /access-denied/)
})

test('shared supply leaves the second node due across a restart, a new delegation and a handoff', () => {
  const ctx = context(), state = emptyResponsibilities()
  const stock = { ...handle, localTicketId: 'B07/D30' }
  ctx.handles = [preview, stock].map(h => ({ ...h }))
  const worker = { ...ctx, coordinator: false, actorRef: 'worker' }
  const receipt = { ...report, observation: 'received', producerRef: 'supplier', evidenceRef: 'shared-D10' }
  for (const h of [preview, stock]) {
    add(ctx, state, 'owner', 'worker', 'owner', h)
    change(state, worker, { ...receipt, handle: h, operationId: 'receive-' + h.localTicketId })
  }
  const pass = { ...receipt, handle: preview, operationId: 'pass-preview', expectedExceptionRevision: 1,
    observation: 'rechecked', result: 'passed', versionRef: 'build-7', evidenceRef: 'proof-preview' }
  change(state, worker, pass)
  const due = member => {
    const row = read(state, ctx, { action: 'get', handle: stock }).rows[0]
    assert.deepEqual(row.exceptions.map(e => [e.status, e.nextRef, e.revision]), [['review-receipt', member, 1]])
    assert.equal(row.pending, true)
    assert.equal(read(state, ctx, { action: 'get', handle: preview }).rows[0].exceptions[0].status, 'rechecked')
  }
  due('worker')
  for (const [runId, startedAt] of [['original', 101], ['restart', 110]]) {
    Object.assign(ctx.members[2], { runId, startedAt }); ctx.now = startedAt + 1; observe(state, ctx)
    due('worker')
  }
  change(state, ctx, { ...replace, handle: stock, value: { ...value, delegationVersion: 'renewed' } })
  change(state, ctx, { ...receipt, handle: stock, expectedRevision: 2, operationId: 'carry' })
  const late = { ...pass, handle: stock, operationId: 'late', evidenceRef: 'proof-stock' }
  assert.throws(() => change(state, worker, late), /revision-conflict/)
  due('worker')
  change(state, ctx, { ...replace, handle: stock, expectedRevision: 2, expectedDelegationVersion: 'renewed' })
  const current = { handle: stock, expectedRevision: 3, consumerRef: 'reviewer' }
  change(state, ctx, { ...receipt, ...current, operationId: 'handoff' })
  const before = structuredClone(state)
  assert.throws(() => change(state, worker, late), /access-denied/)
  for (const actor of [worker, ctx]) assert.throws(() => change(state, actor, { ...late, ...current }), /access-denied/)
  assert.deepEqual(state, before)
  due('reviewer')
  const row = read(state, ctx, { action: 'get', handle: stock }).rows[0]
  assert.deepEqual(row.history.map(l => [l.revision, l.exceptions[0].status]),
    [[1, 'review-receipt'], [2, 'review-receipt']])
  assert.equal(valid(state), true)
})

test('task owner and the next consumer are distinct across slots without disclosing another member', () => {
  const ctx = context(), state = emptyResponsibilities()
  change(state, ctx, link)
  add(ctx, state, 'reviewer', 'reviewer', 'review')
  const child = actorRef => read(state, { ...ctx, actorRef, coordinator: false }, { action: 'get', handle })
  assert.throws(() => change(state, ctx, { ...report, consumerRef: 'reviewer' }), /access-denied/)
  // Pre-upgrade reports may name a consumer outside the slot. Never grant that
  // consumer the original link, or let a check in another slot erase it.
  change(state, ctx, report)
  state.links[0].reports[0].consumerRef = 'reviewer'
  assert.equal(valid(legacyState(state), 1, 'lead'), true)
  change(state, ctx, { ...report, operationId: 'review', slot: 'review', consumerRef: 'reviewer' })
  const [old, active] = facts(state, ctx).rows[0].exceptions
  assert.equal(old.responsibleOwner, 'worker')
  assert.equal(old.nextActor, undefined)
  assert.equal(old.nextRef, undefined)
  assert.equal(active.responsibleOwner, 'worker')
  assert.equal(active.nextActor, 'consumer')
  assert.equal(active.nextRef, 'reviewer')
  const reviewer = child('reviewer'), worker = child('worker')
  assert.equal(reviewer.rows[0].exceptions[0].nextActor, 'consumer')
  assert.equal(reviewer.rows[0].exceptions[0].responsibleOwner, undefined)
  assert.doesNotMatch(JSON.stringify(reviewer), /worker/)
  assert.equal(worker.rows[0].exceptions[0].nextRef, undefined)
  assert.doesNotMatch(JSON.stringify(worker), /reviewer/)
  const check = { ...report, observation: 'rechecked', result: 'passed', consumerRef: 'reviewer',
    versionRef: 'v2', evidenceRef: 'checked', operationId: 'checked', expectedExceptionRevision: 1 }
  const consumer = { ...ctx, actorRef: 'reviewer', coordinator: false }
  assert.throws(() => change(state, consumer, check), /access-denied/)
  assert.throws(() => change(state, ctx, check), /access-denied/)
  change(state, consumer, { ...check, slot: 'review' })
  const [legacy, own] = facts(state, ctx).rows[0].exceptions
  assert.equal(legacy.recheckRoute, 'manual')
  assert.equal(legacy.status, 'legacy-review')
  assert.equal(own.status, 'rechecked')
})

test('authorization precedes slot conflicts and row visibility; a contributor cannot read or revise another slot', () => {
  const state = emptyResponsibilities(), ctx = context()
  const other = { ...handle, localTicketId: 'B' }
  ctx.handles.push({ ...other })
  change(state, ctx, link); add(ctx, state, 'reviewer', 'reviewer', 'review'); add(ctx, state, 'owner', 'supplier', 'owner', other)
  const child = { ...ctx, actorRef: 'worker', coordinator: false }
  change(state, child, report)
  const before = structuredClone(state)
  for (const cmd of [replace, link, end, { ...report, slot: 'review' }]) {
    assert.throws(() => change(state, child, cmd), /access-denied/)
  }
  assert.deepEqual(state, before)
  const rows = read(state, child, list)
  assert.equal(rows.rows.length, 1)
  assert.equal(rows.counts.running, 0)
  assert.ok(!('held' in rows.counts))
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
  ctx.handles.pop()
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
  ctx.now = 111; assert.equal(status(), 'unverified', 'a member cannot infer action from activity')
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
  assert.equal(view().rows[0].exceptions[0].status, 'unverified', 'the coordinator also needs evidence for this action')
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


test('old command shapes cannot replay against an equally revised new slot', () => {
  const ctx = context(), state = emptyResponsibilities()
  change(state, ctx, link)
  const member = { ...ctx, coordinator: false, actorRef: 'worker' }
  const before = structuredClone(state)
  for (const fields of [{ generation: null }, { generation: 1 }, { lastGeneration: 1 }]) {
    assert.throws(() => change(state, ctx, { ...report, ...fields }), /invalid-input/)
    assert.throws(() => assertReportScope(state, member, { ...report, ...fields }), /invalid-input/)
  }
  assert.deepEqual(state, before)
  const check = () => assertReportScope(state, member, report)
  check()
  change(state, ctx, replace)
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


test('a new slot is JSON stable and invalid legacy epochs fail closed', () => {
  const state = emptyResponsibilities(), ctx = context()
  change(state, ctx, link)
  assert.deepEqual(state, JSON.parse(JSON.stringify(state)))
  state.links[0].epoch = -0
  assert.equal(valid(state), false)
})

test('legacy progress and lease data do not alter responsibility candidates', () => {
  const state = emptyResponsibilities(), ctx = context()
  const before = read(state, ctx, list)
  ctx.handles[0] = { ...handle, generation: null, held: false, progress: { status: 'delivered' } }
  assert.deepEqual(read(state, ctx, list), before)
  Object.assign(ctx.handles[0], { held: true, generation: 1 })
  assert.deepEqual(read(state, ctx, list), before)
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

test('a reported supply start waits only on this active producer delegation, witnessed run and reachable return', () => {
  const ctx = context(), state = emptyResponsibilities()
  change(state, ctx, link); add(ctx, state, 'producer', 'supplier', 'build')
  Object.assign(ctx.members[2], { runId: 'p', startedAt: 101 }); ctx.now = 102; observe(state, ctx)
  const gap = { ...report, producerRef: 'supplier', returnWhen: { kind: 'result', ref: 'proof' },
    start: { slot: 'build', revision: 1, runId: 'p', eventRef: 'started' } }
  const child = { ...ctx, coordinator: false, actorRef: 'worker' }
  assert.throws(() => change(state, child, gap), /access-denied/)
  change(state, ctx, gap)
  const view = () => facts(state, ctx).rows[0].exceptions[0]
  assert.equal(view().status, 'waiting'); assert.equal(view().startEvidence, 'matched')
  assert.doesNotMatch(JSON.stringify(read(state, child, { action: 'get', handle })), /supplier|started|build/)
  assert.equal(valid(legacyState(state), 1), false); assert.equal(valid(state, 2), true)
  ctx.known = false; assert.equal(view().status, 'unverified'); ctx.known = true
  ctx.members[2].runId = 'elsewhere'; assert.equal(view().status, 'unverified'); ctx.members[2].runId = 'p'
  change(state, ctx, { ...end, slot: 'build', expectedRevision: 1, expectedDelegationVersion: 'v1' })
  assert.equal(view().status, 'unverified'); assert.equal(view().startEvidence, 'reported')
})

test('only a current completed owner with no known follow-up invites a manual next-action check', () => {
  const ctx = context(), state = emptyResponsibilities()
  change(state, ctx, link); add(ctx, state, 'assistant', 'supplier')
  Object.assign(ctx.members[1], { runId: 'owner', startedAt: 101, endedAt: 103, stopReason: 'completed' })
  ctx.now = 110; observe(state, ctx)
  const check = () => facts(state, ctx).rows[0].l0.reason === 'check-next'
  assert.equal(check(), false, 'assistant still active')
  ctx.members[2].running = false; assert.equal(check(), true)
  ctx.known = false; assert.equal(check(), false); ctx.known = true
  ctx.handles[0].progress = { status: 'delivered' }; assert.equal(check(), true); delete ctx.handles[0].progress
  ctx.members[1].stopReason = 'cancelled'; observe(state, ctx); assert.equal(check(), false)
})

const target = { handle, slot: 'owner', expectedRevision: 1, exceptionId: 'missing', expectedExceptionRevision: 1 }
const proposal = { ...target, action: 'propose', operationId: 'ask', expectedProposalRevision: 0, proposalRef: 'P',
  scopeRef: 'scope', basisRef: 'proof', roleNeed: 'producer', returnWhen: { kind: 'reply', ref: 'R' }, recheckRef: 'test' }
function setup() {
  const lead = { ...context(), leadRef: 'lead' }, owner = { ...lead, coordinator: false, actorRef: 'worker' }
  const state = emptyResponsibilities()
  change(state, lead, link); change(state, owner, report)
  const current = () => read(state, owner, list).rows[0].exceptions[0]
  return { state, owner, lead, current }
}
test('only the assigned owner can propose against an open, current exception and replay within its delegation', () => {
  const { state, owner, lead, current } = setup()
  assert.deepEqual(change(state, owner, proposal), { revision: 1, exceptionRevision: 1, proposalRevision: 1, changed: true })
  assertReportScope(state, owner, proposal)
  assert.equal(current().proposal.proposalRef, 'P'); assert.equal(current().followup, 'await-decision')
  assert.equal(current().nextActor, 'coordinator'); assert.equal(current().responsibleOwner, 'worker')
  assert.equal(current().proposalRevision, 1); assert.equal(current().nextRef, undefined)
  assert.equal(valid(legacyState(state), 1), false); assert.equal(valid(JSON.parse(JSON.stringify(state))), true)
  const before = structuredClone(state)
  assert.throws(() => change(state, lead, proposal), /access-denied/)
  for (const bad of [{}, { expectedProposalRevision: 1, expectedExceptionRevision: 0 }, { roleNeed: '' }, { source: 'host' }]) {
    assert.throws(() => change(state, owner, { ...proposal, ...bad }))
  }
  assert.deepEqual(state, before)
  change(state, lead, replace); assert.throws(() => assertReportScope(state, owner, proposal), /access-denied/)
  assert.equal(facts(state, lead).rows[0].history[0].exceptions[0].proposal.proposalRef, 'P')
})

const approve = { ...target, action: 'decide', operationId: 'approve', expectedProposalRevision: 1, decision: 'approve',
  scopeRef: 'scope', basisRef: 'basis', conditionRef: 'condition' }
test('only the independent lead can answer this exact proposal; approval is neither receipt nor inherited', () => {
  const { state, owner, lead, current } = setup()
  change(state, owner, proposal)
  const before = structuredClone(state)
  assert.throws(() => change(state, owner, approve), /access-denied/)
  for (const bad of [{ scopeRef: 'more' }, { decision: 'passed' }, { expectedProposalRevision: 0 }, { conditionRef: '' }]) {
    assert.throws(() => change(state, lead, { ...approve, ...bad }))
  }
  assert.deepEqual(state, before)
  change(state, lead, approve); assertReportScope(state, lead, approve)
  assert.equal(current().decision.decision, 'approve'); assert.equal(current().followup, 'return-due')
  assert.equal(current().nextActor, 'coordinator'); assert.equal(current().revision, 1)
  assert.equal(valid(state, 2, 'lead'), true); assert.equal(valid(state, 2, 'other'), false)
  assert.throws(() => change(state, lead, { ...approve, expectedProposalRevision: 2 }), /revision-conflict/)
  change(state, owner, { ...proposal, proposalRef: 'v2', expectedProposalRevision: 2 })
  assert.equal(current().proposalRevision, 3); assert.equal(current().decision, undefined)
  assert.equal(current().followup, 'await-decision')
  change(state, lead, { ...approve, decision: 'return', expectedProposalRevision: 3 })
  assert.equal(current().decision.decision, 'return')
  change(state, lead, replace); assert.throws(() => assertReportScope(state, lead, approve))
})

test('sender cannot acknowledge receipt; a returned decision remains reported until the owner rechecks', () => {
  const { state, lead, owner, current } = setup()
  change(state, owner, proposal)
  const sent = { ...target, action: 'delivery', operationId: 'send', stage: 'proposal', state: 'sent',
    eventRef: 'q-sent', expectedProposalRevision: 1 }
  change(state, owner, sent)
  assert.equal(current().delivery.source, 'report'); assert.equal(current().followup, 'await-decision')
  const ack = { ...sent, operationId: 'ack', eventRef: 'q-ack', state: 'received', expectedProposalRevision: 2 }
  assert.throws(() => change(state, owner, ack), /access-denied/)
  change(state, lead, ack); change(state, lead, { ...approve, expectedProposalRevision: 3 })
  const reply = { ...sent, stage: 'decision', expectedProposalRevision: 4, eventRef: 'a-sent' }
  assert.throws(() => change(state, owner, reply), /access-denied/)
  change(state, lead, reply); assert.equal(current().followup, 'return-due')
  const receive = { ...reply, state: 'received', expectedProposalRevision: 5, eventRef: 'a-ack' }
  assert.throws(() => change(state, lead, receive), /access-denied/)
  change(state, owner, receive)
  assert.equal(current().followup, 'owner-action'); assert.equal(current().nextActor, 'owner')
  assert.equal(current().decision.decision, 'approve'); assert.equal(current().delivery.state, 'received')
  assert.notEqual(current().status, 'rechecked'); assert.equal(valid(state, 2, 'lead'), true)
  assert.throws(() => change(state, lead, { ...reply, expectedProposalRevision: 6 }), /revision-conflict/)
  change(state, owner, { ...report, observation: 'rechecked', result: 'passed', versionRef: 'new',
    expectedExceptionRevision: 1, evidenceRef: 'passed-new', operationId: 'checked' })
  assert.equal(current().followup, undefined); assert.equal(current().nextActor, undefined)
  assert.throws(() => change(state, owner, { ...proposal, expectedExceptionRevision: 2, expectedProposalRevision: 6 }))
})

test('a partial directory on another current link withholds recovery even after a trusted completion', () => {
  const { state, lead } = setup()
  const b = { ...handle, localTicketId: 'B' }; lead.handles.push({ ...b })
  add(lead, state, 'owner', 'reviewer', 'owner', b)
  Object.assign(lead.members[3], { runId: 'review', startedAt: 101, endedAt: 102, stopReason: 'completed' })
  lead.now = 103; observe(state, lead); lead.members.splice(1, 1)
  const view = facts(state, lead)
  assert.equal(view.coverage, 'partial'); assert.notEqual(view.rows[1].l0.reason, 'check-next')
  const focused = read(state, lead, { action: 'get', handle: b })
  assert.equal(focused.coverage, 'partial')
  assert.equal(focused.rows.length, 1)
  assert.ok(!('held' in focused.counts))
  assert.equal(focused.rows[0].l0.reason, view.rows[1].l0.reason)
  lead.members.push({ memberRef: 'worker', name: 'worker', running: false })
  const complete = read(state, lead, { action: 'get', handle: b })
  assert.equal(complete.coverage, 'complete')
  assert.equal(complete.rows[0].l0.reason, 'check-next')
})

test('two review axes and a corrected cause keep the original comparison and verdicts without automatic sign-off', () => {
  const { state, lead, owner, current } = setup()
  change(state, owner, proposal); change(state, lead, approve)
  const review = { comparisonRef: 'build-a', axisRef: 'spec', causeRef: 'old', impactRef: 'area', dispositionRef: 'note' }
  for (const [index, axisRef] of ['spec', 'standards', 'spec', 'spec', 'standards', 'spec'].entries()) {
    const duplicate = index === 2
    const receipt = change(state, owner, { ...report, operationId: `review-${index}`,
      expectedExceptionRevision: index > 2 ? index : index + 1, evidenceRef: `proof-${duplicate ? 0 : index}`,
      review: { ...review, axisRef, ...(index >= 3 && { comparisonRef: 'build-b', causeRef: 'corrected' }) } })
    assert.equal(receipt.changed, !duplicate)
  }
  assert.equal(current().causeRef, 'supply'); assert.equal(current().review.causeRef, 'corrected')
  assert.equal(current().revision, 6); assert.equal(current().status, 'no-return')
  assert.equal(current().timeline, undefined); assert.equal(valid(legacyState(state), 1), false); assert.equal(valid(state), true)
  const detail = read(state, owner, { action: 'get', handle }).rows[0].exceptions[0]
  assert.deepEqual(detail.timeline.map(e => e.action), ['report', 'propose', 'decide', ...Array(5).fill('report')])
  const reviews = detail.timeline.filter(e => e.review).map(e => e.review)
  assert.equal(reviews[0].causeRef, 'old'); assert.equal(reviews[1].axisRef, 'standards')
  assert.equal(new Set(reviews.map(e => e.comparisonRef)).size, 2)
})

test('historyId keeps equally revised legacy links and their same-ID exception timelines separate across pages', () => {
  const ctx = context(), state = emptyResponsibilities()
  ctx.inspectHistory = true
  const series = ['first', 'second'].map(label => Array.from({ length: 80 }, (_, i) => `${label}-${i}-${'证'.repeat(210)}`))
  for (const [index, evidence] of series.entries()) {
    change(state, ctx, link)
    for (const [i, evidenceRef] of evidence.entries()) change(state, ctx, { ...report,
      operationId: `gap-${index}-${i}`, expectedExceptionRevision: i, evidenceRef })
    delete state.links.at(-1).taskSource
    state.links.at(-1).epoch = index + 1 // Pre-upgrade partitions each had revision 1.
  }
  assert.equal(valid(state, 1), true)
  const query = { action: 'get', handle }
  const histories = new Map(), oldKeys = new Set()
  let page = read(state, ctx, query)
  const cursor = page.next
  assert.ok(cursor)
  for (;;) {
    assert.ok(Buffer.byteLength(JSON.stringify(page)) <= 55 * 1024)
    for (const row of page.rows) for (const part of row.history) {
      assert.ok(row.partialRow && part.partialLink && part.legacy)
      assert.equal(typeof part.historyId, 'string')
      const key = [row.handle, part.slot, part.revision]
      oldKeys.add(JSON.stringify(key))
      for (const e of part.exceptions) {
        assert.ok(e.partialException)
        assert.equal(e.exceptionId, report.exceptionId)
        const id = JSON.stringify([...key, part.historyId, e.exceptionId])
        const chunks = histories.get(id) ?? []
        chunks.push(e.timeline.map(event => event.evidenceRef))
        histories.set(id, chunks)
      }
    }
    if (!page.next) break
    page = read(state, ctx, { ...query, cursor: page.next })
  }
  assert.equal(oldKeys.size, 1, 'handle, slot and revision alone would merge both histories')
  assert.equal(histories.size, 2)
  assert.ok([...histories.values()].every(chunks => chunks.length > 1))
  assert.deepEqual([...histories.values()].map(chunks => chunks.flat()), series)
  change(state, ctx, link)
  assert.throws(() => read(state, ctx, { ...query, cursor }), /view-changed/)
})

test('a single long timeline pages through switches, preserving UTF-8 events and invalidating a changed cut', () => {
  const { state, lead, owner } = setup()
  for (let i = 0; i < 130; i++) change(state, owner, { ...proposal, operationId: 'p' + i,
    proposalRef: '文'.repeat(200) + i, expectedProposalRevision: i })
  const get = { action: 'get', handle }
  const collect = closed => {
    let page = read(state, lead, get)
    const next = page.next, entries = []
    assert.ok(next)
    for (;;) {
      assert.ok(Buffer.byteLength(JSON.stringify(page)) <= 55 * 1024)
      for (const row of page.rows) {
        const parts = closed ? row.history.flatMap(l => l.exceptions) : row.exceptions
        for (const e of parts) { assert.equal(e.partialException, true); entries.push(...e.timeline) }
      }
      if (!page.next) break
      page = read(state, lead, { ...get, cursor: page.next })
    }
    assert.equal(entries.length, 131); assert.equal(entries.at(-1).proposalRef, '文'.repeat(200) + 129)
    return next
  }
  const cursor = collect(false); change(state, lead, replace)
  assert.throws(() => read(state, lead, { ...get, cursor }), /view-changed/)
  collect(true)
})

test('an ambiguous old lead pass remains open for a proposal until the lead personally rechecks', () => {
  const lead = { ...context(), leadRef: 'lead' }, state = emptyResponsibilities()
  add(lead, state, 'owner', 'lead')
  const pass = { ...report, consumerRef: 'lead', observation: 'rechecked', result: 'passed', versionRef: 'old' }
  change(state, lead, pass)
  const item = state.links[0].reports[0]
  assert.equal(item.leadRecheck, true)
  assert.equal(valid(legacyState(state), 1, 'lead'), false)
  delete item.leadRecheck // schema 1 could be authored by the operator or the agent
  assert.equal(valid(legacyState(state), 1, 'lead'), true)
  const current = () => read(state, lead, { action: 'get', handle }).rows[0].exceptions[0]
  assert.equal(current().status, 'review-receipt')
  assert.equal(current().timeline[0].result, 'passed')
  assert.equal(change(state, lead, proposal).proposalRevision, 1)
  assert.equal(current().followup, 'await-decision')
  assert.equal(valid(state, 2, 'lead'), true)
  const again = { ...pass, expectedExceptionRevision: 1, evidenceRef: 'direct', versionRef: 'v2', operationId: 'direct' }
  assert.throws(() => change(state, lead, { ...again, leadRecheck: true }))
  change(state, lead, again)
  assert.equal(valid(state, 2, 'lead'), true)
  assert.equal(current().status, 'rechecked')
  assert.equal(current().followup, undefined)
  assert.equal(valid(state, 2, 'other'), false)
})

test('replay checks the current reporter identity; old proxy rechecks stay readable but cannot clear a gap', () => {
  const { state, owner, lead, current } = setup()
  const pass = { ...report, operationId: 'passed', expectedExceptionRevision: 1, observation: 'rechecked',
    versionRef: 'v', result: 'passed', evidenceRef: 'checked' }
  change(state, owner, pass)
  assert.equal(valid(legacyState(state), 1, 'lead'), true)
  assert.equal(current().status, 'rechecked', 'legacy member self-recheck remains unambiguous')
  assert.throws(() => assertReportScope(state, lead, pass), /access-denied/)
  state.links[0].reports[1].authorRef = 'lead'
  assert.equal(valid(legacyState(state), 1, 'lead'), true)
  assert.equal(current().status, 'review-receipt')
})

test('reopen rejects forged lead evidence, unsupported schemas and broken proposal chains', () => {
  const { state, owner, lead } = setup()
  change(state, owner, proposal); change(state, lead, approve)
  assert.equal(valid(state, 3, 'lead'), false)
  for (const corrupt of [events => { events[0].authorRef = 'lead' }, events => { events[1].scopeRef = 'more' },
    events => { events[1].revision++ }, events => { events[1].exceptionRevision++ }, events => events.shift(),
    events => { events[1].authorRef = 'worker' }, events => { events[0].visible = true }]) {
    const copy = structuredClone(state); corrupt(copy.links[0].proposals); assert.equal(valid(copy, 2, 'lead'), false)
  }
  const fresh = setup()
  change(fresh.state, fresh.lead, { ...report, expectedExceptionRevision: 1, producerRef: 'supplier',
    returnWhen: { kind: 'result', ref: 'proof' }, start: { slot: 'build', revision: 1, runId: 'p', eventRef: 'started' } })
  const row = fresh.state.links[0].reports[1]; row.authorRef = 'worker'
  assert.equal(valid(fresh.state, 2, 'lead'), false)
})

test('a changed report keeps a due return but never carries approval past a recheck or revives it on recurrence', () => {
  const { state, lead, owner, current } = setup()
  change(state, owner, proposal); change(state, lead, approve)
  const supply = { ...report, operationId: 'result', observation: 'supply', expectedExceptionRevision: 1, evidenceRef: 'result' }
  change(state, lead, supply)
  assert.equal(current().followup, 'return-due'); assert.equal(current().proposalStale, true)
  const reply = { ...target, action: 'delivery', operationId: 'reply', stage: 'decision', state: 'sent',
    eventRef: 'new-reply', expectedProposalRevision: 2 }
  assert.throws(() => change(state, lead, reply), /revision-conflict/)
  change(state, lead, { ...reply, expectedExceptionRevision: 2 })
  assert.equal(current().followup, 'return-due'); assert.equal(current().proposalStale, true)
  assert.equal(valid(state, 2, 'lead'), true)
  change(state, owner, { ...supply, operationId: 'pass', observation: 'rechecked', result: 'passed',
    versionRef: '1', expectedExceptionRevision: 2, evidenceRef: 'passed' })
  change(state, owner, { ...report, operationId: 'again', expectedExceptionRevision: 3, evidenceRef: 'reopened' })
  assert.equal(current().followup, undefined)
  assert.throws(() => change(state, owner, { ...reply, expectedExceptionRevision: 4, expectedProposalRevision: 3, state: 'received' }))
  change(state, owner, { ...proposal, expectedProposalRevision: 3, expectedExceptionRevision: 4 })
  change(state, owner, { ...report, operationId: 'update', expectedExceptionRevision: 4, evidenceRef: 'new' })
  assert.throws(() => change(state, lead, { ...approve, expectedProposalRevision: 4, expectedExceptionRevision: 5 }))
  assert.equal(valid(state, 2, 'lead'), true)
})

test('one authorized cut separates pending approval, unrelated work, receipt, matched waiting and stopped ownership', () => {
  const lead = { ...context(), leadRef: 'lead' }, state = emptyResponsibilities()
  const owner = { ...lead, actorRef: 'worker', coordinator: false }
  const handles = Array.from('ABCDE', localTicketId => ({ ...handle, localTicketId }))
  lead.handles.splice(0, 1, ...handles.map(h => ({ ...h })))
  for (const h of handles) add(lead, state, 'owner', h.localTicketId === 'E' ? 'reviewer' : 'worker', 'owner', h)
  add(lead, state, 'producer', 'supplier', 'build', handles[3])
  Object.assign(lead.members[2], { runId: 'p', startedAt: 101 })
  Object.assign(lead.members[3], { runId: 'stop', startedAt: 101, endedAt: 102, stopReason: 'cancelled' })
  lead.now = owner.now = 103; observe(state, lead)
  change(state, owner, report); change(state, owner, proposal)
  const gap = { ...report, producerRef: 'supplier', returnWhen: { kind: 'reply', ref: 'delivery' } }
  change(state, lead, { ...gap, operationId: 'B', handle: handles[1] })
  change(state, owner, { ...report, operationId: 'C', handle: handles[2], observation: 'received' })
  change(state, lead, { ...gap, operationId: 'D', handle: handles[3],
    start: { slot: 'build', revision: 1, runId: 'p', eventRef: 'started' } })
  change(state, lead, { ...report, operationId: 'E', handle: handles[4], consumerRef: 'reviewer' })
  const reopened = JSON.parse(JSON.stringify(state)); assert.equal(valid(reopened, 2, 'lead'), true)
  const view = read(reopened, lead, list)
  assert.deepEqual(view.rows.map(r => r.l0.reason), ['await-decision', 'unverified', 'review-receipt', 'waiting', 'no-return'])
  assert.deepEqual(view.rows.map(r => r.pending), [true, true, true, false, true])
  assert.equal(view.rows[4].links[0].stopReason, 'cancelled')
  assert.equal(view.rows[3].exceptions[0].startEvidence, 'matched')
  assert.equal(view.counts.pending, 4); assert.equal(view.coverage, 'complete')
  assert.deepEqual(reopened, state)
})

test('legacy lead recheck is personal, stays in its original slot and never follows a replacement', () => {
  const ctx = { ...context(), leadRef: 'lead' }, state = emptyResponsibilities()
  change(state, ctx, link)
  change(state, ctx, report)
  const original = state.links[0].reports[0]
  original.consumerRef = 'lead' // permitted when the legacy record was written
  const readOne = () => read(state, ctx, { action: 'get', handle }).rows[0]
  assert.equal(readOne().exceptions[0].recheckRoute, 'lead')
  const pass = { ...report, consumerRef: 'lead', observation: 'rechecked', result: 'passed', versionRef: 'v2',
    evidenceRef: 'fresh', operationId: 'recheck', expectedExceptionRevision: 1 }
  assert.throws(() => change(state, ctx, { ...pass, lastGeneration: 2 }), /invalid-input/)
  assert.throws(() => change(state, ctx, { ...pass, consumerRef: 'worker' }), /access-denied/)
  const previous = structuredClone(state)
  change(state, ctx, pass)
  assert.equal(readOne().exceptions[0].status, 'rechecked')
  assert.equal(valid(state, 2, 'lead'), true)
  change(previous, ctx, replace)
  const old = read(previous, ctx, { action: 'get', handle }).rows[0].history[0].exceptions[0]
  assert.equal(old.recheckRoute, 'manual')
  assert.equal(old.nextActor, undefined)
  assert.throws(() => change(previous, ctx, pass), /revision-conflict/)
  assert.throws(() => change(previous, ctx, { ...pass, expectedRevision: 2, expectedExceptionRevision: 0 }), /access-denied/)
})

function withMatchedWait(last = false) {
  const ctx = { ...context(), leadRef: 'lead' }, state = emptyResponsibilities()
  if (!last) change(state, ctx, link)
  add(ctx, state, 'reviewer', 'reviewer', 'review')
  if (last) change(state, ctx, link)
  add(ctx, state, 'producer', 'supplier', 'build')
  Object.assign(ctx.members[2], { runId: 'p', startedAt: 101 }); ctx.now = 102; observe(state, ctx)
  change(state, ctx, { ...report, slot: 'review', operationId: 'new', consumerRef: 'reviewer', producerRef: 'supplier',
    returnWhen: { kind: 'reply', ref: 'delivery' }, start: { slot: 'build', revision: 1, runId: 'p', eventRef: 'started' } })
  return { ctx, state }
}

for (const [last, legacyConsumer] of [[false, 'reviewer'], [true, 'supplier']]) {
  test(`a matched wait never hides another slot needing manual review (owner last: ${last}, prior consumer: ${legacyConsumer})`, async () => {
    const { emptyReminders, planReminder, witnessReminder } = await import(new URL('delivery-reminders.js', url))
    const { ctx, state } = withMatchedWait(last)
    change(state, ctx, report)
    state.links.find(l => l.slot === 'owner').reports[0].consumerRef = legacyConsumer // pre-upgrade mismatch
    assert.equal(valid(state, 2, 'lead'), true)
    for (const request of [list, { action: 'get', handle }]) {
      const { rows: [row], counts } = read(state, ctx, request)
      assert.deepEqual(row.exceptions.map(e => e.status).sort(), ['legacy-review', 'waiting'])
      assert.equal(row.l0.reason, 'legacy-review')
      assert.equal(row.pending, true); assert.equal(counts.pending, 1); assert.equal(counts.noReturn, 0)
    }
    const input = { recipient: 'lead', role: 'lead', level: 'L1', turn: '1', eligible: true, injectT: true, facts: facts(state, ctx) }
    const ledger = emptyReminders(), first = planReminder(ledger, input)
    assert.match(first.text, /flow\/A:legacy-review/)
    const seen = witnessReminder(ledger, first)
    input.turn = '2'
    assert.equal(planReminder(seen, input).reason, 'unchanged')
    change(state, ctx, replace)
    const after = read(state, ctx, { action: 'get', handle })
    assert.equal(after.rows[0].history[0].exceptions[0].recheckRoute, 'manual')
    assert.equal(after.rows[0].l0.reason, 'waiting'); assert.equal(after.counts.pending, 0)
    assert.match(planReminder(seen, { ...input, facts: after }).text, /flow\/A:waiting/)
  })
}

test('a matched reviewer wait does not replace a missing whole-task owner', () => {
  const { ctx, state } = withMatchedWait()
  change(state, ctx, { ...end, expectedRevision: 1, expectedDelegationVersion: 'v1' })
  const { rows: [row], counts } = read(state, ctx, list)
  assert.equal(row.exceptions[0].status, 'waiting')
  assert.equal(counts.unlinked, 1); assert.equal(row.l0.reason, 'unlinked')
  assert.equal(row.pending, true); assert.equal(counts.pending, 1)
})

for (const [reason, detail] of [
  ['review-receipt', { observation: 'received' }], ['no-return', {}],
  ['unverified', { producerRef: 'supplier', returnWhen: { kind: 'reply', ref: 'unconfirmed' } }],
  ['review-wait', { producerRef: 'lead', returnWhen: { kind: 'reply', ref: 'overdue' } }],
  ['await-decision', {}], ['waiting', { observation: 'rechecked', versionRef: 'v2', result: 'passed' }],
]) test(`matched waiting alongside ${detail.observation ?? reason} retains the correct ${reason} summary`, () => {
  const { ctx, state } = withMatchedWait(true)
  const owner = { ...ctx, actorRef: 'worker', coordinator: false }
  change(state, owner, { ...report, ...detail })
  if (reason === 'await-decision') change(state, owner, proposal)
  if (reason === 'review-wait') {
    Object.assign(ctx.members[0], { runId: 'done', startedAt: 101, endedAt: 103 })
    ctx.now = 104; observe(state, ctx)
  }
  const { rows: [row], counts } = read(state, ctx, list)
  assert.equal(row.exceptions.find(e => e.slot === 'review').startEvidence, 'matched')
  assert.equal(row.l0.reason, reason)
  assert.equal(counts.pending, reason === 'waiting' ? 0 : 1)
  assert.equal(counts.noReturn, ['no-return', 'await-decision'].includes(reason) ? 1 : 0)
})
