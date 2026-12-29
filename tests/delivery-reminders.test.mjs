import assert from 'node:assert/strict'
import test from 'node:test'
import './fixtures/runtime-host.mjs'

const { emptyReminders, planReminder, witnessReminder, validateReminders } = await import('../src/controls/delivery-reminders.ts')

function input(n = 7, assigned = true) {
  const rows = Array.from({ length: n }, (_, i) => ({
    handle: { workflowId: 'flow', localTicketId: `T${i + 1}` }, held: true, generation: 1,
    links: assigned ? [owner(i, false)] : [], exceptions: [], pending: true, l0: { reason: assigned ? 'not-running' : 'unlinked' },
  }))
  return { recipient: 'root', role: 'lead', level: 'L1', turn: '1', eligible: true, injectT: true,
    facts: { rows, asOf: 1, coverage: 'complete', next: null } }
}

test('L1 shows only independent ownership and exceptions even when the T reference is enabled', () => {
  const request = input(4, false), state = emptyReminders()
  delete request.injectT
  assert.equal(planReminder(state, request).text, null)
  const [owned, gap] = request.facts.rows
  owned.links.push(owner(1, true))
  owned.l0.reason = 'running'
  gap.exceptions.push({ slot: 'owner', exceptionId: 'e', causeRef: 'condition', revision: 1, status: 'review-wait' })
  gap.l0.reason = 'review-wait'
  const first = planReminder(state, request)
  assert.match(first.text, /flow[/]T1:running/)
  assert.match(first.text, /flow[/]T2:review-wait/)
  assert.doesNotMatch(first.text, /@|T3|T4|total=4|active=4|host window/)
  const seen = witnessReminder(state, first)
  owned.generation++
  request.turn = '2'
  assert.equal(planReminder(seen, request).text, null)
  request.injectT = true
  assert.equal(planReminder(seen, request).text, null)
  assert.deepEqual(planReminder(state, request), planReminder(state, { ...request, injectT: false }))
})

test('a new source at the same handle does not inherit the prior reminder receipt', () => {
  const request = { ...input(1), taskSource: () => 'a'.repeat(64) }
  const state = emptyReminders()
  const seen = witnessReminder(state, planReminder(state, request))
  request.turn = '2'
  assert.equal(planReminder(seen, request).text, null)
  const next = planReminder(seen, { ...request, taskSource: () => 'b'.repeat(64) })
  assert.match(next.text, /flow[/]T1:not-running/)
  assert.doesNotMatch(next.text, /b{64}/)
})

test('withdrawing T does not report that the previously held table has become empty', () => {
  const request = input(3, false), state = emptyReminders()
  const seen = witnessReminder(state, planReminder(state, request))
  const after = planReminder(seen, { ...request, turn: '2', injectT: false })
  assert.equal(after.text, null)
  assert.equal(witnessReminder(seen, after), seen)
})

test('a changed seventh delegation leads the four-row summary only after a real witness', () => {
  const state = emptyReminders(), request = input()
  const first = planReminder(state, request)
  assert.match(first.text, /T1.*T2.*T3.*T4/)
  assert.doesNotMatch(first.text, /T[567]/)
  assert.match(first.text, /total=7 omitted=3.*workflows_responsibility.*list/)
  assert.deepEqual(planReminder(state, request), first)
  const seen = witnessReminder(state, first)
  assert.deepEqual(state, emptyReminders())
  request.turn = '2'
  assert.match(planReminder(seen, request).text, /T5.*T6.*T7/)
  request.facts.rows[6].links[0].revision++
  assert.match(planReminder(seen, request).text, /T7.*T5.*T6/)
})

test('observation, ineligible requests, competing reminders and incomplete pages never consume a turn', () => {
  const state = emptyReminders(), request = input()
  for (const [override, reason] of [
    [{ level: 'L0' }, 'observe'], [{ eligible: false }, 'ineligible'], [{ existing: true }, 'existing'],
    [{ recipient: '' }, 'identity'], [{ role: '' }, 'identity'], [{ turn: '' }, 'identity'],
    [{ limit: 0 }, 'capacity'], [{ facts: { ...request.facts, next: 'more' } }, 'paged'],
  ]) {
    const plan = planReminder(state, { ...request, ...override })
    assert.equal(plan.reason, reason)
    assert.equal(plan.text, null)
    assert.equal(witnessReminder(state, plan), state)
  }
  const first = planReminder(state, request)
  request.facts.rows[0].links[0].revision++
  const raced = planReminder(state, request)
  const sent = JSON.parse(JSON.stringify(witnessReminder(state, first)))
  assert.equal(witnessReminder(sent, first), sent)
  assert.equal(witnessReminder(sent, raced), sent)
  assert.equal(planReminder(sent, request).reason, 'turn-used')
  assert.match(planReminder(sent, { ...request, recipient: 'other' }).text, /T1/)
  const second = planReminder(sent, { ...request, turn: '2' })
  assert.match(second.text, /T1/)
  const twice = witnessReminder(sent, second)
  request.facts.rows[1].links[0].revision++
  assert.equal(planReminder(twice, request).reason, 'turn-used')
  assert.equal(witnessReminder(twice, raced), twice)
})

test('the fifth unseen version survives restart, retry and skipped opportunities without a new change', () => {
  const req = input(5), state = emptyReminders()
  const first = planReminder(state, req)
  assert.match(first.text, /total=5 omitted=1 .*T1.*T2.*T3.*T4/)
  const seen = JSON.parse(JSON.stringify(witnessReminder(state, first)))
  assert.equal(planReminder(seen, req).reason, 'turn-used')
  req.turn = '2'
  for (const gate of [{ level: 'L0' }, { eligible: false }, { existing: true }, { limit: 0 }]) {
    const skipped = planReminder(seen, { ...req, ...gate })
    assert.equal(skipped.text, null)
    assert.equal(witnessReminder(seen, skipped), seen)
  }
  const next = planReminder(seen, req)
  assert.match(next.text, /total=5 omitted=4 flow\/T5:not-running .*workflows_responsibility.*list/)
  assert.doesNotMatch(next.text, /T[1-4]/)
  assert.deepEqual(planReminder(seen, req), next)
  const done = witnessReminder(seen, next)
  assert.equal(planReminder(done, { ...req, turn: '3' }).text, null)
  assert.equal(req.facts.rows.filter(row => row.pending).length, 5)
})

test('urgent churn and new first-page arrivals cannot starve an older unseen delegation', () => {
  const req = input(6)
  let state = witnessReminder(emptyReminders(), planReminder(emptyReminders(), req))
  for (const overdue of [5, 6]) {
    req.turn = String(overdue)
    const fresh = input(4).facts.rows
    for (const row of fresh) {
      row.handle.localTicketId += `new${overdue}`
      row.l0.reason = 'review-receipt'
    }
    req.facts.rows.unshift(...fresh)
    const plan = planReminder(state, req)
    assert.match(plan.text, new RegExp(`flow/T${overdue}:`))
    assert.equal(plan.total - plan.omitted, 4)
    state = JSON.parse(JSON.stringify(witnessReminder(state, plan)))
    assert.equal(validateReminders(state), true)
  }
})

test('old receipts retain their debt but cannot smuggle new or invalid omission ordinals', () => {
  const req = input(5)
  const state = witnessReminder(emptyReminders(), planReminder(emptyReminders(), req))
  const rows = Object.values(Object.values(state.recipients)[0].rows)
  const missed = rows.find(row => row.missed)
  assert.equal(validateReminders(state, 1), false)
  for (const ordinal of [0, -1, 2, null]) {
    missed.missedSince = ordinal
    assert.equal(validateReminders(state), false)
  }
  delete missed.missedSince
  assert.equal(validateReminders(state, 1), true)
  assert.match(planReminder(state, { ...req, turn: 'next' }).text, /T5/)
  rows.find(row => !row.missed).missedSince = 1
  assert.equal(validateReminders(state), false)
})

test('a new handoff revision is visible once even while the same answer is still due', () => {
  const req = input(1), row = req.facts.rows[0]
  const exception = { slot: 'owner', exceptionId: 'e', revision: 1, causeRef: 'internal-cause',
    status: 'no-return', followup: 'return-due', proposalRevision: 2 }
  row.exceptions.push(exception)
  row.l0.reason = 'return-due'
  const first = planReminder(emptyReminders(), req)
  const seen = witnessReminder(emptyReminders(), first)
  req.turn = '2'
  exception.proposalRevision++
  exception.delivery = { stage: 'decision', state: 'sent', eventRef: 'internal-event' }
  const next = planReminder(seen, req)
  assert.match(next.text, /T1:return-due/)
  assert.notEqual(next.text, first.text)
  assert.doesNotMatch(next.text, /internal-/)
  assert.equal(planReminder(witnessReminder(seen, next), { ...req, turn: '3' }).text, null)
})

function owner(id, running) {
  return { role: 'owner', slot: 'owner', memberRef: `owner-${id}`, revision: 1, running, runId: `run-${id}` }
}

test('a complete comparison sees a supplier at the tail, equal-count swaps, coverage, not stale progress, clocks or sorting', () => {
  const req = input(7, false)
  const rows = req.facts.rows
  rows.forEach((r, i) => {
    r.links.push(owner(i, i % 2 === 0))
    r.l0.reason = 'unverified'
    r.exceptions.push({ slot: 'owner', exceptionId: `x${i}`, revision: 1, causeRef: `supply-${i}`, status: 'unverified' })
  })
  rows[0].progress = { status: 'in-progress', recordedAt: 1 }
  let state = emptyReminders()
  function send(pattern) {
    const p = planReminder(state, req)
    assert.match(p.text, pattern)
    state = witnessReminder(state, p)
    req.turn = String(Number(req.turn) + 1)
  }
  send(/T1/)
  req.facts.asOf++
  rows[0].progress.recordedAt++
  rows[6].exceptions[0].updatedAt = 10
  rows.reverse()
  send(/omitted=4 flow\/T7.*T6.*T5/)
  assert.equal(planReminder(state, req).text, null)
  rows.reverse()
  rows[6].exceptions[0].revision++
  send(/omitted=6 flow\/T7/)
  rows[0].links[0].running = false
  rows[1].links[0].running = true
  send(/omitted=5 flow\/T1.*T2/)
  rows[0].progress.status = 'delivered'
  assert.equal(planReminder(state, req).text, null)
  req.facts.coverage = 'partial'
  send(/partial/)
  req.facts.rows = []
  req.facts.coverage = 'complete'
  assert.equal(planReminder(state, req).text, null)
  assert.equal(planReminder(emptyReminders(), req).text, null)
})

test('one slot alternates fresh and overdue rows on eligible turns, across restarts', () => {
  const req = { ...input(), limit: 1 }
  let state = emptyReminders()
  for (let turn = 1; turn <= 12; turn++) {
    req.turn = String(turn)
    req.facts.rows[0].links[0].revision++
    const plan = planReminder(state, req)
    assert.match(plan.text, /total=7 omitted=6/)
    assert.deepEqual(plan.text.match(/T\d/g), [turn % 2 ? 'T1' : `T${1 + turn / 2}`])
    assert.deepEqual(planReminder(state, req), plan)
    state = JSON.parse(JSON.stringify(witnessReminder(state, plan)))
    assert.equal(planReminder(state, { ...req, turn: 'idle', eligible: false }).text, null)
  }
})

test('four continuously changing rows cannot hide the fifth through seventh indefinitely', () => {
  const request = input()
  let state = witnessReminder(emptyReminders(), planReminder(emptyReminders(), request))
  for (const overdue of [5, 6, 7]) {
    request.turn = String(overdue)
    for (const row of request.facts.rows.slice(0, 4)) row.links[0].revision++
    const plan = planReminder(state, request)
    assert.match(plan.text, new RegExp(`T${overdue}`))
    assert.equal(plan.omitted, 3)
    state = witnessReminder(state, plan)
  }
})

test('only valid JSON receipts survive storage, without identifiers, message bodies or progress text', () => {
  const state = emptyReminders(), req = input()
  req.recipient = 'private-session'
  req.facts.rows[0].progress = { status: 'blocked', blocker: { reason: 'private-progress' } }
  const plan = planReminder(state, req)
  const sent = JSON.parse(JSON.stringify(witnessReminder(state, plan)))
  assert.equal(validateReminders(state), true)
  assert.equal(validateReminders(sent), true)
  assert.doesNotMatch(JSON.stringify(sent), /private-|T1|flow|unlinked/)
  assert.doesNotMatch(plan.text, /private-/)
  for (const invalid of [null, [], {}, { ...sent, body: 'message' }, { recipients: { bad: {} } }])
    assert.equal(validateReminders(invalid), false)
  for (const damage of [
    l => l.turns.push(l.turns[0]), l => { l.turns = Array(1) }, l => { l.coverage = null },
    l => { l.rows.extra = {} }, l => { Object.values(l.rows)[0].lastShown = 2 },
    l => { Object.values(l.rows)[0].version = 'text' }, l => { Object.values(l.rows)[6].missed = false },
  ]) {
    const broken = structuredClone(sent)
    damage(Object.values(broken.recipients)[0])
    assert.equal(validateReminders(broken), false)
  }
})

test('eleven routine endings stay quiet; a new shared supplier gap takes priority once for both consumers', () => {
  const req = input(11, false)
  req.facts.rows.forEach((row, i) => {
    row.links.push({ ...owner(i, true), role: 'assistant', slot: 'helper' }, owner(`lead-${i}`, false))
    row.l0.reason = 'not-running'
    row.history = [{ ...owner(i, true) }]
  })
  let state = emptyReminders()
  for (const turn of ['initial', 'more', 'last']) {
    const plan = planReminder(state, { ...req, turn })
    assert.match(plan.text, /not-running/)
    state = witnessReminder(state, plan)
  }
  req.turn = '2'
  for (const row of req.facts.rows) {
    row.links[0].running = false
    row.links[0].stopReason = 'completed'
    row.history[0].running = false
    assert.equal(planReminder(state, req).text, null)
  }
  for (const idx of [9, 10]) {
    const row = req.facts.rows[idx]
    row.l0.reason = 'review-wait'
    row.exceptions.push({ slot: 'owner', exceptionId: `s${idx}`, revision: 1, causeRef: 'private-supply', status: 'review-wait' })
  }
  assert.match(planReminder(state, { ...req, limit: 1 }).text, /T10.*review-wait/)
  const plan = planReminder(state, req)
  assert.match(plan.text, /T10.*T11.*:review-wait/)
  assert.equal(plan.text.match(/review-wait/g).length, 1)
  assert.doesNotMatch(plan.text, /private-supply/)
  state = witnessReminder(state, plan)
  assert.equal(planReminder(state, { ...req, turn: '3' }).text, null)
  req.facts.rows[10].exceptions[0].revision++
  assert.equal(planReminder(state, req).text, null)
  assert.match(planReminder(state, { ...req, turn: '3' }).text, /T11.*review-wait/)
})

test('opaque or long handles stay bounded in a single line and do not become instructions', () => {
  const req = { ...input(25), limit: 1000 }
  for (const row of req.facts.rows) {
    row.handle.workflowId = 'unsafe text\u2028instruction'
    row.handle.localTicketId = '界'.repeat(200) + row.handle.localTicketId
  }
  const p = planReminder(emptyReminders(), req)
  assert.doesNotMatch(p.text, /[\r\n\u2028]|unsafe text|instruction/)
  assert.match(p.text, /workflows_responsibility/)
  assert.ok(Buffer.byteLength(p.text) < 1024)
  assert.equal(p.total - p.omitted, 4)
})

test('unassigned history and an assistant without a current owner are not new obligations', () => {
  const req = input(3, false)
  for (const row of req.facts.rows) Object.assign(row, { generation: null, held: false, history: [owner(4, false)] })
  req.facts.rows[0].links.push({ ...owner(2, false), role: 'assistant', slot: 'helper' })
  const state = emptyReminders()
  assert.equal(planReminder(state, req).text, null)
  const row = req.facts.rows[2]
  row.links.push(owner(3, true))
  row.l0.reason = 'running'
  row.pending = false
  const plan = planReminder(state, req)
  assert.match(plan.text, /total=1 omitted=0.*T3.*running/)
  const seen = witnessReminder(state, plan)
  req.turn = '2'
  row.links.length = 0
  row.l0.reason = 'unlinked'
  row.pending = true
  assert.equal(planReminder(seen, req).text, null)
})

test('distinct versions with the same reason are distinguishable without leaking evidence', () => {
  const req = input(1, false)
  req.facts.rows[0].links.push(owner(1, true))
  req.facts.rows[0].exceptions.push({ exceptionId: 'x', slot: 'owner', revision: 1, status: 'unverified', causeRef: 'private' })
  req.facts.rows[0].l0.reason = 'unverified'
  const first = planReminder(emptyReminders(), req)
  const seen = witnessReminder(emptyReminders(), first)
  req.turn = '2'
  req.facts.rows[0].exceptions[0].revision++
  const second = planReminder(seen, req)
  assert.match(second.text, /unverified/)
  assert.notEqual(second.text, first.text)
  assert.doesNotMatch(second.text, /private/)
})

test('conflicting or ended owner observations are new facts even when running is unknown', () => {
  const req = input(1, false)
  const link = { role: 'owner', slot: 'owner', memberRef: 'owner', revision: 2, running: null }
  req.facts.rows[0].links.push(link)
  req.facts.rows[0].l0.reason = 'unknown'
  let state = emptyReminders()
  for (const [turn, change] of [{}, { runConflict: true }, { runConflict: false, runId: 'new' }, { endedAt: 30 }].entries()) {
    req.turn = String(turn)
    Object.assign(link, change)
    const p = planReminder(state, req)
    assert.match(p.text, /unknown/)
    state = witnessReminder(state, p)
  }
  link.endedAt = 31
  assert.equal(planReminder(state, { ...req, turn: 'later' }).text, null)
})

test('a legacy release cannot trigger a new owner reminder', () => {
  const req = input(1, false), state = emptyReminders()
  const row = req.facts.rows[0]
  Object.assign(row, { generation: null, lastGeneration: 1, held: false, pending: false, l0: { reason: 'running' } })
  row.links.push(owner(1, true))
  const seen = witnessReminder(state, planReminder(state, req))
  req.turn = '2'
  row.lastGeneration++
  assert.equal(planReminder(seen, req).text, null)
})

test('delivered references with no holding, owner or exception remain inactive', () => {
  const req = input(1, false)
  Object.assign(req.facts.rows[0], { held: false, generation: null, lastGeneration: 1,
    progress: { status: 'delivered', recordedAt: 1 }, pending: false, l0: { reason: 'inactive' } })
  const plan = planReminder(emptyReminders(), req)
  assert.equal(plan.text, null)
  assert.equal(plan.reason, 'unchanged')
})

test('manual legacy review is not a new lost return on each owner run', () => {
  const request = input(1, false), row = request.facts.rows[0]
  row.l0.reason = 'legacy-review'
  row.links.push({ slot: 's', role: 'owner', memberRef: 'worker', revision: 1, running: true, runId: 'first' })
  row.exceptions.push({ slot: 's', exceptionId: 'gap', causeRef: 'missing', revision: 1, status: 'legacy-review' })
  const state = emptyReminders(), first = planReminder(state, request)
  assert.match(first.text, /legacy-review/)
  const seen = witnessReminder(state, first)
  request.turn = '2'
  row.links[0].runId = 'second'
  assert.equal(planReminder(seen, request).reason, 'unchanged')
  row.links[0].revision++
  assert.match(planReminder(seen, request).text, /legacy-review/)
})

test('batch handles remain distinct in a witnessed L1 fact', () => {
  const req = input(2)
  req.facts.rows[0].handle.localTicketId = 'B07/D20'
  req.facts.rows[1].handle.localTicketId = 'B08/D20'
  const state = emptyReminders()
  const first = planReminder(state, req)
  assert.ok(first.text.includes('flow/B07/D20:not-running'))
  assert.ok(first.text.includes('flow/B08/D20:not-running'))
  assert.ok(Buffer.byteLength(first.text) < 1024)
  const seen = witnessReminder(state, first)
  assert.equal(planReminder(seen, { ...req, turn: '2' }).text, null)
})

test('short codes are display-only and never relax the group or path boundary', () => {
  for (const localTicketId of ['B/D20', 'b07/D20', 'B07/', '/D20', 'B07//D20', 'B07/D20/X1',
    'B07/D20\n', '../D20', 'docs/D20', 'B07/D' + '1'.repeat(44)]) {
    const req = input(1)
    req.facts.rows[0].handle.localTicketId = localTicketId
    assert.match(planReminder(emptyReminders(), req).text, /ref#[a-f0-9]{12}:not-running/u)
  }
  const req = input(1)
  req.facts.rows[0].handle = { workflowId: 'B07/D20', localTicketId: 'B08/D20' }
  assert.match(planReminder(emptyReminders(), req).text, /ref#[a-f0-9]{12}:not-running/u)
})
