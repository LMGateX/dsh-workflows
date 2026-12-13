import assert from 'node:assert/strict'
import { after, test } from 'node:test'

const hostRoot = process.env.DSH_RECOVERY_HOST_ROOT ?? process.env.DSH_CONTROLS_HOST_ROOT
if (!hostRoot && process.env.DSH_RECOVERY_NATIVE_REQUIRED === '1') throw new Error('Native input recovery requires an explicit isolated DSH host')
const native = { skip: !hostRoot ? 'Set DSH_RECOVERY_HOST_ROOT for actual native SlotCore input recovery; no substitute ran' : false }
const { activation, React, window, snapshot, summary, ok, closeFixture } = hostRoot ? await import('./fixtures/client-recovery-native.mjs') : {}
if (closeFixture) after(closeFixture)

const sectionSelector = '[aria-label="协作进度摘要"]'
const entrySelector = '[aria-label="查看待你裁决事项"]'
const draft = 'Unsent composer fixture draft'
const version = 'a'.repeat(64)
const turn = () => new Promise(resolve => setImmediate(resolve))

// Native apply/inject supplies the real InputSummary and its app-wide observer.
// Drive only public time, DOM events, and transport requests/replies.
async function inputFixture(t, view, options) {
  const { createRoot } = await import('react-dom/client')
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 0 })
  const instance = await activation(view, options)
  instance.summaryMode = 'pending'
  const container = window.document.createElement('div')
  window.document.body.append(container)
  const root = createRoot(container)
  t.after(async () => {
    try {
      await React.act(async () => root.unmount())
      await instance.dispose()
      container.remove()
      assert.deepEqual(instance.openedTabs, [], 'recovery must not navigate')
    } finally { t.mock.timers.reset() }
  })
  const seat = instance.seats[0], sessionId = instance.view.sessionId
  const advance = async (at, deliver = true) => {
    await React.act(async () => {
      t.mock.timers.setTime(at)
      if (deliver) t.mock.timers.tick(0)
      await turn()
    })
  }
  async function mount() {
    await React.act(async () => root.render(React.createElement(React.Fragment, null,
      React.createElement(seat.component, { sessionId, ...seat.inject(sessionId), key: 'summary' }),
      React.createElement('textarea', { key: 'composer', 'aria-label': 'composer fixture' }))))
    const composer = container.querySelector('textarea')
    composer.value = draft; composer.focus()
    return () => {
      assert.strictEqual(container.querySelector('textarea'), composer, 'same composer node')
      assert.equal(composer.value, draft)
      assert.strictEqual(window.document.activeElement, composer, 'same focus')
    }
  }
  return { instance, sessionId, advance, mount, section: () => container.querySelector(sectionSelector) }
}

async function reply(call) {
  assert.ok(call, 'a real summary request must precede its simulated transport reply')
  const rows = call.request.sessions.map(({ sessionId, version: known }) => known === version
    ? { sessionId, status: 'unchanged', version }
    : { sessionId, status: 'current', version, summary: summary(snapshot(sessionId)) })
  await React.act(async () => { call.resolve(ok({ rows })); await turn() })
  return rows
}

test('native warm input drops an expired confirmation and recovers at the delayed healthy reply', native, async t => {
  const f = await inputFixture(t), pending = f.instance.pendingSummaries
  const checkComposer = await f.mount()
  await f.advance(0)
  assert.deepEqual(pending.map(call => call.request.sessions), [[{ sessionId: f.sessionId }]])
  await reply(pending[0])
  const oldSection = f.section()
  assert.ok(oldSection?.querySelector(entrySelector), 'authorized content was already shown at 0s')
  checkComposer()

  // The foreground poll is due at 5s, but the event loop cannot dispatch it until 8s.
  await f.advance(5_000, false)
  assert.equal(pending.length, 1)
  await f.advance(8_000)
  assert.equal(pending.length, 2)
  const sent = pending[1]
  assert.deepEqual(sent.request.sessions.map(row => row.sessionId), [f.sessionId])
  assert.strictEqual(f.section(), oldSection)
  checkComposer()

  await f.advance(15_000)
  assert.equal(f.section(), null, 'no shell, old data or action without the current lightweight proof')
  assert.equal(oldSection.isConnected, false)
  assert.equal(sent.signal.aborted, false, 'the physical read is still before its 18s deadline')
  checkComposer()

  await f.advance(15_200)
  const [row] = await reply(sent)
  await f.advance(15_200)
  checkComposer()
  assert.ok(f.section()?.querySelector(entrySelector), `healthy ${row.status} at 15.2s must not leave the input blank for five more seconds`)
  assert.equal(row.status, 'current', 'a late dispatch must omit the version and request fresh bytes')
  assert.deepEqual(sent.request.sessions, [{ sessionId: f.sessionId }])
  assert.equal(pending.length, 2, 'fresh bytes need no extra lightweight RPC')
})

test('native input joining an in-flight conditional read shares one immediate recovery after its base expires', native, async t => {
  const f = await inputFixture(t), pending = f.instance.pendingSummaries
  const ordinary = f.instance.seats[3].inject(f.sessionId).summary
  t.after(ordinary.retain())
  await f.advance(0); await reply(pending[0])
  await f.advance(5_000, false); await f.advance(8_000)
  const conditional = pending[1]
  assert.deepEqual(conditional?.request.sessions, [{ sessionId: f.sessionId, version }])

  const checkComposer = await f.mount()
  const section = f.section()
  assert.ok(section?.querySelector(entrySelector), 'the newly mounted input can share the still-verified proof')
  await f.advance(8_000)
  assert.equal(pending.length, 2, 'a priority holder cannot restart an already dispatched flight')
  assert.equal(conditional.signal.aborted, false)
  await f.advance(15_000)
  assert.equal(f.section(), null, 'confirmation expiry still withdraws the section')
  assert.equal(section.isConnected, false)
  checkComposer()

  await f.advance(15_200)
  assert.equal((await reply(conditional))[0].status, 'unchanged')
  await f.advance(15_200)
  assert.equal(f.section(), null, 'unchanged never revives data once the base has expired')
  assert.equal(pending.length, 3, 'both holders share one versionless retry immediately, not five seconds later')
  assert.deepEqual(pending[2].request.sessions, [{ sessionId: f.sessionId }])
  assert.equal((await reply(pending[2]))[0].status, 'current')
  assert.ok(f.section()?.querySelector(entrySelector), 'fresh bytes restore authorized input actions')
  assert.equal(pending.length, 3)
  checkComposer()
})

test('native warm input keeps exactly the same DOM on unchanged before confirmation expiry', native, async t => {
  const f = await inputFixture(t), pending = f.instance.pendingSummaries
  const checkComposer = await f.mount()
  await f.advance(0); await reply(pending[0])
  const section = f.section(), action = section?.querySelector(entrySelector)
  assert.ok(action, 'warm authorized content is interactive')
  await f.advance(5_000)
  assert.deepEqual(pending[1]?.request.sessions, [{ sessionId: f.sessionId, version }])
  await f.advance(14_900)
  assert.equal((await reply(pending[1]))[0].status, 'unchanged')
  await f.advance(15_000)
  assert.strictEqual(f.section(), section, 'healthy unchanged is not a remount')
  assert.strictEqual(section.querySelector(entrySelector), action)
  assert.equal(pending.length, 2, 'matching unchanged needs no extra RPC')
  checkComposer()
})

test('the mounted native input goes first when a physical slot opens ahead of overdue background rows', native, async t => {
  const f = await inputFixture(t), { instance } = f, pending = instance.pendingSummaries
  const ordinarySeat = instance.seats[3]
  // Hold rows through normal native injections; no InputSummary is mounted for them.
  const rows = Array.from({ length: 64 }, (_, i) => ordinarySeat.inject('background-' + i).summary)
  for (const row of rows) t.after(row.retain())
  await f.advance(0)
  assert.equal(pending.length, 2)
  assert.deepEqual(pending.map(call => call.request.sessions.length), [32, 32])
  await reply(pending[0]); await reply(pending[1])

  await f.advance(500)
  const checkComposer = await f.mount()
  await f.advance(500)
  assert.deepEqual(pending[2]?.request.sessions, [{ sessionId: f.sessionId }])
  await reply(pending[2])
  assert.ok(f.section()?.querySelector(entrySelector))

  await f.advance(5_000)
  assert.equal(pending.length, 5, 'both physical slots contain already-sent background polls')
  const first = pending[3], other = pending[4]
  assert.equal(other.signal.aborted, false)
  await f.advance(5_250)
  // An explicit, ordinary refresh makes the first batch obsolete. Its transport is
  // intentionally noncooperative, leaving its now-overdue members ahead of input by age.
  const firstIds = new Set(first.request.sessions.map(row => row.sessionId))
  for (const row of rows) if (firstIds.has(row.sessionId)) row.refresh()
  await f.advance(5_500)
  assert.equal(first.signal.aborted, true)
  assert.equal(pending.length, 5, 'neither a priority claim nor an abort releases a physical slot')
  await f.advance(8_000)
  await reply(first); await f.advance(8_000)
  assert.equal(pending.length, 6, 'one settlement releases just one slot')
  const selected = pending[5]
  const selectedIds = selected.request.sessions.map(row => row.sessionId)
  assert.ok(selectedIds.includes(f.sessionId), 'the real mounted InputSummary must beat older ordinary waiters')
  assert.deepEqual(selectedIds, [f.sessionId], 'the active input need not wait for a slow unrelated batch member')
  await reply(selected); await f.advance(8_000)
  const next = pending[6]
  assert.ok(next?.request.sessions.some(row => firstIds.has(row.sessionId)), 'ordinary rows receive the slot after input recovery')
  assert.ok(f.section()?.querySelector(entrySelector))
  assert.equal(other.signal.aborted, false, 'priority never preempts an already-sent read')
  checkComposer()
})

test('native input recovers exact full reading after full confirmation expires but lightweight permission stays fresh', native, async t => {
  const observed = [], initial = snapshot()
  const f = await inputFixture(t, initial, { readObservedSession: (request, signal) => new Promise(resolve => observed.push({ request, signal, resolve })) })
  const checkComposer = await f.mount()
  const result = (view, token) => ok({ status: 'current', sessionId: view.sessionId, token, snapshot: view })
  await f.advance(0); await reply(f.instance.pendingSummaries[0])
  const fullToken = 'a'.repeat(32)
  await React.act(async () => observed[0].resolve(result(initial, fullToken)))
  await React.act(async () => f.section().querySelector(entrySelector).click())
  const region = () => f.section()?.querySelector('[aria-label="待你裁决详情"]')
  assert.match(region()?.textContent ?? '', /Native fixture decision/)
  const item = region().querySelector('[data-decision-item]')
  await React.act(async () => { item.open = true; item.dispatchEvent(new window.Event('toggle')) })
  region().scrollTop = 37
  await React.act(async () => region().dispatchEvent(new window.Event('scroll')))
  // The light renewal at 8s is timely for its 15s confirmation, but the full
  // renewal sent at the same time is still pending when its own base expires.
  await f.advance(5000, false); await f.advance(8000); await reply(f.instance.pendingSummaries[1])
  assert.deepEqual(observed[1].request, { sessionId: f.sessionId, token: fullToken })
  await f.advance(15000)
  assert.equal(observed[1].signal.aborted, false, 'only the old full confirmation has expired')
  assert.equal(region(), null)
  assert.match(f.section()?.textContent ?? '', /正在恢复/)
  assert.equal(f.section().querySelector('button,a,[data-decision-item]'), null)
  checkComposer()
  const next = snapshot(); next.records.businessRevision++; next.records.decisions[0].value.question = 'Latest after full expiry'
  await f.advance(15200)
  await React.act(async () => observed[1].resolve(result(next, 'b'.repeat(32))))
  assert.match(region()?.textContent ?? '', /Latest after full expiry/)
  assert.equal(region().querySelector('[data-decision-item]').open, true)
  assert.equal(region().scrollTop, 37)
  assert.equal(f.instance.fullCalls.length, 0, 'the legacy full route never substituted for the conditionally authorized route')
  checkComposer()
})

const withMountedHost = {
  skip: !process.env.DSH_CONTROLS_HOST_ROOT && 'Set DSH_CONTROLS_HOST_ROOT to test the mounted SDK Remote FIFO',
  timeout: 5_000,
}

async function mountedInputFixture(t) {
  const { mountedFixture, loadSDK, operator, policy, signal, deferred } = await import('./fixtures/runtime-host.mjs')
  const host = await mountedFixture(t)
  const enabled = policy(undefined, { display: { inputSummary: true } })
  const saved = await host.saveEnabledFixturePolicy(enabled)
  const { TypertGatewayService } = await loadSDK('@deepseek-ai/dsh-api-gateway')
  const gateway = new TypertGatewayService(host.ctx, {})
  const remote = (method, args, readSignal = signal()) => gateway.invoke({ namespace: 'mattpocockControls', method, args, peer: host.peer, signal: readSignal })
  const sessionId = host.root.id
  await remote('applyInstrument', { sessionId, command: { operationId: 'flow', expectedRevision: 0, workflowId: 'flow',
    action: 'put-workflow', value: { title: 'Fixture workflow', axes: [] } } })
  await remote('applyInstrument', { sessionId, command: { operationId: 'matter', expectedRevision: 1, workflowId: 'flow', decisionId: 'D',
    action: 'put-decision', value: { question: 'Fixture decision', status: 'pending', pending: true, addressee: { kind: 'user' } } } })
  const f = await inputFixture(t, await remote('readSession', { sessionId }))
  const query = call => remote('readSummaries', { request: call.request }, call.signal)
  function queueOff() {
    const admitted = deferred(), permit = deferred(), storage = host.mounted.ports.controlsStorage
    const swap = storage.compareAndSwap.bind(storage)
    storage.compareAndSwap = async (...args) => { admitted.resolve(); await permit.promise; return swap(...args) }
    const write = host.runtime.savePolicy(operator, { ...enabled, extensionEnabled: false }, saved.revision, signal())
    const entered = Promise.race([admitted.promise, write.then(() => assert.fail('policy write must enter the CAS'))])
    return { entered, write, release: permit.resolve }
  }
  return { ...f, pending: f.instance.pendingSummaries, query, remote, queueOff }
}

test('native input renewal and a versionless read both honor a policy write queued at the mounted Remote', withMountedHost, async t => {
  const f = await mountedInputFixture(t), { sessionId, pending, query, remote } = f
  const checkComposer = await f.mount()
  await f.advance(0)
  const initial = await query(pending[0]), [{ version: known }] = initial.rows
  await React.act(async () => pending[0].resolve(ok(initial)))
  const section = f.section()
  assert.ok(section?.querySelector(entrySelector))
  assert.deepEqual((await remote('readSummaries', { request: { sessions: [{ sessionId, version: known }] } })).rows,
    [{ sessionId, status: 'unchanged', version: known }], 'a healthy known version would ordinarily be unchanged')

  const off = f.queueOff()
  let conditional, fresh
  try {
    await off.entered
    await f.advance(5_000)
    assert.deepEqual(pending[1]?.request.sessions, [{ sessionId, version: known }])
    const completions = []
    conditional = query(pending[1]).then(value => { completions.push('known'); return value })
    fresh = remote('readSummaries', { request: pending[0].request }).then(value => { completions.push('fresh'); return value })
    await turn()
    assert.deepEqual(completions, [], 'neither version form can pass a previously admitted policy write')
    assert.strictEqual(f.section(), section)
  } finally { off.release(); await Promise.allSettled([off.write, conditional, fresh]) }
  await off.write
  const [knownResult, freshResult] = await Promise.all([conditional, fresh])
  assert.deepEqual(knownResult, freshResult, 'both request forms get the same revoked policy, not an unchanged allow')
  assert.equal(knownResult.rows[0].status, 'current')
  assert.equal(knownResult.rows[0].summary.policy.collaborationEnabled, false)
  assert.equal(knownResult.rows[0].summary.records, null)
  await React.act(async () => pending[1].resolve(ok(knownResult)))
  assert.equal(f.section(), null, 'no body or loading shell after display authorization is withdrawn')
  assert.equal(section.isConnected, false)
  checkComposer()
})

test('the mounted input’s actual no-version recovery waits behind a policy CAS and cannot restore old actions', withMountedHost, async t => {
  const f = await mountedInputFixture(t), { sessionId, pending, query } = f
  t.after(f.instance.seats[3].inject(sessionId).summary.retain())
  await f.advance(0)
  const initial = await query(pending[0]), [{ version: known }] = initial.rows
  await React.act(async () => pending[0].resolve(ok(initial)))
  await f.advance(5_000, false); await f.advance(8_000)
  const conditional = pending[1]
  assert.deepEqual(conditional?.request.sessions, [{ sessionId, version: known }])
  // The mounted Host completed this read under the old policy, but delivery is delayed.
  const unchanged = await query(conditional)
  assert.deepEqual(unchanged.rows, [{ sessionId, status: 'unchanged', version: known }])
  const checkComposer = await f.mount()
  const section = f.section(), action = section?.querySelector(entrySelector)
  assert.ok(action, 'the mounted input shared the verified lightweight result')
  await React.act(async () => action.click())
  assert.match(section.textContent, /Fixture decision/, 'the old action opened an authorized decision')
  await f.advance(15_000)
  assert.equal(f.section(), null, 'expired confirmation withdraws both old body and actions')
  assert.equal(action.isConnected, false)

  const off = f.queueOff()
  let recovery, request, completed = false
  try {
    await off.entered
    await f.advance(15_200)
    assert.equal(conditional.signal.aborted, false, 'only confirmation expired, not the conditional transport deadline')
    await React.act(async () => conditional.resolve(ok(unchanged)))
    await f.advance(15_200)
    assert.equal(pending.length, 3, 'the native scheduler sent exactly one immediate recovery')
    request = pending[2]
    assert.deepEqual(request.request.sessions, [{ sessionId }], 'do not synthesize or copy a gateway request for this assertion')
    recovery = query(request).then(value => { completed = true; return value })
    await turn()
    assert.equal(completed, false, 'the actual recovery cannot bypass the earlier policy write')
    assert.equal(f.section(), null, 'no shell while fresh permission is unknown')
  } finally { off.release(); await Promise.allSettled([off.write, recovery]) }
  await off.write
  const revoked = await recovery, [row] = revoked.rows
  assert.equal(row.status, 'current')
  assert.equal(row.summary.policy.collaborationEnabled, false)
  assert.equal(row.summary.records, null)
  await React.act(async () => request.resolve(ok(revoked)))
  assert.equal(f.section(), null, 'delivery of verified OFF cannot open a neutral shell or old content')
  assert.equal(section.isConnected, false)
  assert.equal(action.isConnected, false)
  assert.equal(pending.length, 3)
  checkComposer()
})
