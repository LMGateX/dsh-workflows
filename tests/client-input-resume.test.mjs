import assert from 'node:assert/strict'
import { after, test } from 'node:test'

const host = process.env.DSH_RECOVERY_HOST_ROOT ?? process.env.DSH_CONTROLS_HOST_ROOT
if (!host && process.env.DSH_RECOVERY_NATIVE_REQUIRED === '1') throw new Error('Native input resume requires an explicit DSH host')
const native = { skip: !host ? 'Set DSH_RECOVERY_HOST_ROOT to exercise the native input slot' : false }
const { activation, React, window, snapshot, summary, ok, closeFixture } = host ? await import('./fixtures/client-recovery-native.mjs') : {}
if (closeFixture) after(closeFixture)

const sectionSelector = '[aria-label="协作进度摘要"]'
const regionSelector = '[role="region"]:not([hidden])'
const entry = '[aria-label="查看待你裁决事项"]'
const turn = () => new Promise(resolve => setImmediate(resolve))
const act = async action => React.act(async () => { action?.(); await turn() })

async function fixture(t, initial = snapshot()) {
  const { createRoot } = await import('react-dom/client')
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 0 })
  const instance = await activation(initial)
  instance.summaryMode = 'pending'
  const container = window.document.createElement('div')
  window.document.body.append(container)
  const root = createRoot(container), sessions = [instance]
  const summarySection = () => container.querySelector(sectionSelector)
  const region = () => summarySection()?.querySelector(regionSelector) ?? null
  const advance = at => act(() => { t.mock.timers.setTime(at); t.mock.timers.tick(0) })
  const render = (registry = instance, id = registry.view.sessionId, visible = true) => act(() => {
    if (!sessions.includes(registry)) sessions.push(registry)
    const seat = registry.seats[0]
    root.render(React.createElement(React.Fragment, null,
      visible && React.createElement(seat.component, { sessionId: id, ...seat.inject(id), key: 'summary' }),
      React.createElement('textarea', { key: 'composer' })))
  })
  const reply = (registry = instance, row) => {
    const call = registry.pendingSummaries.at(-1)
    assert.ok(call, 'the input dispatched a lightweight request')
    return act(() => call.resolve(ok({ rows: [row ?? { sessionId: registry.view.sessionId, status: 'current',
      version: 'a'.repeat(64), summary: summary(registry.view) }] })))
  }
  t.after(async () => {
    try {
      await act(() => root.unmount())
      for (const registry of sessions) { await registry.dispose(); assert.deepEqual(registry.openedTabs, []) }
      container.remove()
    } finally { t.mock.timers.reset() }
  })
  await render()
  const composer = container.querySelector('textarea')
  composer.value = 'Unsent draft remains untouched'; composer.focus(); composer.setSelectionRange(2, 7)
  const checkComposer = () => {
    assert.strictEqual(container.querySelector('textarea'), composer)
    assert.strictEqual(window.document.activeElement, composer)
    assert.equal(composer.value, 'Unsent draft remains untouched')
    assert.deepEqual([composer.selectionStart, composer.selectionEnd], [2, 7])
  }
  await advance(0); await reply()
  return { instance, advance, render, reply, checkComposer, summarySection, region }
}

test('the native input resumes the selected decision, scroll and latest text after three brief policy proof failures', native, async t => {
  const f = await fixture(t), { instance } = f
  await act(() => f.summarySection().querySelector(entry).click())
  const initialItem = f.region().querySelector('[data-decision-item]')
  await act(() => initialItem.querySelector('summary').click())
  assert.equal(initialItem.open, true)
  await act(() => { f.region().scrollTop = 71; f.region().dispatchEvent(new window.Event('scroll')) })
  f.checkComposer()

  for (let i = 1; i <= 3; i++) {
    await f.advance(i * 10_000 - 5_000)
    await f.reply(instance, { sessionId: instance.view.sessionId, status: 'unavailable', reason: 'summary-policy-unavailable' })
    assert.equal(f.summarySection(), null, 'no body, action, or shell without lightweight display proof')
    f.checkComposer()

    const view = structuredClone(instance.view), [decision] = view.records.decisions
    decision.value.question = 'Fresh authorized text ' + i
    decision.revision++
    view.records.businessRevision++
    instance.view = view
    await f.advance(i * 10_000)
    await f.reply()
    const region = f.region()
    assert.equal(region?.getAttribute('aria-label'), '待你裁决详情', 'the original category reopens automatically')
    assert.equal(region.querySelector('[data-decision-item]').open, true, 'the same matter reopens automatically')
    assert.match(region.textContent, new RegExp('Fresh authorized text ' + i))
    assert.doesNotMatch(region.textContent, i === 1 ? /Native fixture decision/ : new RegExp('Fresh authorized text ' + (i - 1)))
    assert.equal(region.scrollTop, 71, 'restore internal scroll, not the composer position')
    f.checkComposer()
  }
})
test('a ready lightweight result never recovers shared old full bytes while the authorization cut is unproved', native, async t => {
  const f = await fixture(t), { instance } = f
  // A different native seat may retain the old full baseline while input is absent.
  const independentlyHeld = instance.seats[3].inject(instance.view.sessionId).observe()
  const release = independentlyHeld.retain()
  t.after(release)
  await act(() => f.summarySection().querySelector(entry).click())
  assert.match(f.region().textContent, /Native fixture decision/)
  instance.mode = 'pending'
  await f.advance(5_000)
  const startedUnderOldGate = instance.pending.at(-1)
  assert.ok(startedUnderOldGate, 'the independent observer has a full read in flight')
  await f.reply(instance, { sessionId: instance.view.sessionId, status: 'unavailable', reason: 'summary-policy-unavailable' })
  assert.equal(f.summarySection(), null)

  const next = structuredClone(instance.view)
  // Same workspace, caller, counting scope, and summary bytes; only exact grant proof differs.
  next.policyGrants.revision++
  next.records.decisions[0].value.question = 'Only the new grant sees this text'
  await f.advance(10_000); await f.reply()
  const currentRead = instance.pending.at(-1)
  assert.notStrictEqual(currentRead, startedUnderOldGate)
  assert.equal(startedUnderOldGate.signal.aborted, true)
  assert.ok(f.summarySection()?.querySelector('[role="status"]'), 'an authorized neutral shell is permitted')
  assert.equal(f.summarySection().querySelector(entry), null)
  assert.equal(f.region(), null)
  assert.doesNotMatch(f.summarySection().textContent, /Native fixture decision|待你裁决 1/)
  await act(() => startedUnderOldGate.resolve(ok(instance.view)))
  assert.equal(f.summarySection().querySelector(entry), null, 'a superseded full result cannot authorize old actions')
  await act(() => currentRead.resolve(ok(next)))
  assert.ok(f.summarySection()?.querySelector(entry))
  assert.equal(f.region(), null, 'grant change discards selection, even when the summary stayed byte-identical')
  assert.doesNotMatch(f.summarySection().textContent, /Native fixture decision/)
  f.checkComposer()
})
for (const transition of ['explicit OFF', 'denied', 'offline', 'different reader', 'different assigned tickets', 'closed by the user', 'new registry', 'different Session', 'unmounted']) {
  test('the native input does not reopen a previous disclosure after ' + transition, native, async t => {
    const initial = snapshot()
    if (transition === 'different assigned tickets') {
      initial.records.scope = { kind: 'assigned', workflowId: 'fixture', ticketIds: ['prior'] }
      initial.records.summary.countingScope = 'assignment'
    }
    const f = await fixture(t, initial), { instance } = f
    await act(() => f.summarySection().querySelector(entry).click())
    assert.ok(f.region())
    if (transition === 'closed by the user') await act(() => f.region().querySelector('[aria-label="关闭详情"]').click())
    if (transition === 'offline') instance.summaryFailure = true
    await f.advance(5_000)
    if (transition === 'explicit OFF') {
      const off = structuredClone(initial)
      off.policy.display.inputSummary = false
      await f.reply(instance, { sessionId: initial.sessionId, status: 'current', version: 'b'.repeat(64), summary: summary(off) })
    } else if (transition !== 'offline') {
      await f.reply(instance, { sessionId: initial.sessionId, status: 'unavailable',
        reason: transition === 'denied' ? 'permission-denied' : 'summary-policy-unavailable' })
    }
    assert.equal(f.summarySection(), null)
    f.checkComposer()
    instance.summaryFailure = false
    let current = instance
    if (transition === 'different reader') {
      const view = structuredClone(initial); view.caller.principalId = 'different-user'; instance.view = view
    } else if (transition === 'different assigned tickets') {
      const view = structuredClone(initial); view.records.scope.ticketIds = ['new']; instance.view = view
    } else if (transition === 'new registry') {
      current = await activation(initial); current.summaryMode = 'pending'; await f.render(current)
    } else if (transition === 'different Session') {
      instance.view = snapshot('different-session'); await f.render(instance, instance.view.sessionId)
    } else if (transition === 'unmounted') {
      await f.render(instance, instance.view.sessionId, false); await f.render()
    }
    await f.advance(10_000); await f.reply(current)
    assert.ok(f.summarySection()?.querySelector(entry), 'authorized collapsed summary returns')
    assert.equal(f.region(), null)
    assert.doesNotMatch(f.summarySection().textContent, /Native fixture decision/)
    f.checkComposer()
  })
}

test('an unavailable decision is removed from the resumed position and does not reopen if it later returns', native, async t => {
  const f = await fixture(t), { instance } = f
  await act(() => f.summarySection().querySelector(entry).click())
  await act(() => f.region().querySelector('[data-decision-item] summary').click())
  const original = instance.view
  const missing = structuredClone(original); missing.records.decisions = []
  for (const [i, next] of [missing, original].entries()) {
    await f.advance(5_000 + i * 10_000)
    await f.reply(instance, { sessionId: original.sessionId, status: 'unavailable', reason: 'summary-policy-unavailable' })
    instance.view = next
    await f.advance(10_000 + i * 10_000); await f.reply()
    assert.equal(f.region()?.getAttribute('aria-label'), '待你裁决详情')
    const current = f.region().querySelector('[data-decision-item]')
    assert.equal(current?.open, i === 0 ? undefined : false, 'returning questions are discoverable but never auto-expanded')
    f.checkComposer()
  }
})
