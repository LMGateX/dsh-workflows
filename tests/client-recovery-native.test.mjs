import assert from 'node:assert/strict'
import { test, after } from 'node:test'
const hostRoot = process.env.DSH_RECOVERY_HOST_ROOT ?? process.env.DSH_CONTROLS_HOST_ROOT
if (!hostRoot && process.env.DSH_RECOVERY_NATIVE_REQUIRED === '1') throw new Error('Native recovery validation requires an explicit isolated DSH host')
const native = { skip: !hostRoot ? 'Set DSH_RECOVERY_HOST_ROOT for actual native seeded SlotCore recovery validation; no substitute ran' : false }
const { mount, activation, React, window, settle, snapshot, summary, ok, closeFixture } = hostRoot ? await import('./fixtures/client-recovery-native.mjs') : {}
const nativeTest = (name, run) => test(name, native, run)
if (closeFixture) after(closeFixture)

const regionSelector = '[role="region"][aria-label="待你裁决详情"]'
const entrySelector = '[aria-label="查看待你裁决事项"]'
const sectionSelector = '[aria-label="协作进度摘要"]'
const headerSelector = '[aria-label^="实例 "]'
const notificationSelector = '[aria-label="待用户裁决提醒"]'
const notificationReader = '[aria-label="通知裁决阅读"]'
async function open(f) {
  const entry = f.container.querySelector(entrySelector)
  assert.ok(entry, f.container.textContent + JSON.stringify(f.props()[0].summary.getSnapshot()))
  await React.act(async () => entry.click())
  const region = f.container.querySelector(regionSelector)
  assert.ok(region, f.container.textContent)
  const focus = region.querySelector('button'); focus.focus()
  return { region, focus }
}

nativeTest('native cold input gives immediate authorized feedback while the first complete read is pending', async t => {
  const f = await mount(t, { components: [0], fullMode: 'pending', summaryMode: 'pending' })
  const textarea = f.container.querySelector('textarea')
  textarea.value = 'unsent fixture draft'; textarea.focus()
  assert.equal(f.container.querySelector(sectionSelector), null, 'no seat before current permission is verified')
  assert.equal(f.initial.fullCalls.length, 0, 'full read starts only after verified eligibility')
  assert.equal(f.initial.pendingSummaries.length, 1)
  const view = f.initial.view
  await React.act(async () => {
    f.initial.pendingSummaries[0].resolve(ok({ rows: [{ sessionId: view.sessionId, status: 'current', version: 'b'.repeat(64), summary: summary(view) }] }))
    await settle()
  })
  assert.equal(f.initial.pending.length, 1, 'full transport is still blocked at the assertion')
  const section = f.container.querySelector(sectionSelector)
  assert.ok(section, 'fresh summary permission should show the seat without waiting for the full read')
  assert.match(section.textContent, /正在加载/)
  assert.doesNotMatch(section.textContent, /待你裁决 1|Native fixture decision/)
  assert.equal(section.querySelector('button,a'), null)
  await React.act(async () => { f.initial.pending[0].resolve(ok(view)); await settle() })
  assert.strictEqual(f.container.querySelector(sectionSelector), section, 'loading and current content use the same section')
  assert.ok(section.querySelector(entrySelector))
  assert.strictEqual(f.container.querySelector('textarea'), textarea)
  assert.equal(textarea.value, 'unsent fixture draft')
  assert.strictEqual(window.document.activeElement, textarea)
})

for (const change of ['toggle-off', 'summary-failure']) nativeTest('native pending input does not preserve the loading state after ' + change, async t => {
  const f = await mount(t, { components: [0], fullMode: 'pending' })
  assert.match(f.container.querySelector(sectionSelector)?.textContent ?? '', /正在加载/)
  const pending = f.initial.pending[0], old = f.initial.view
  if (change === 'summary-failure') f.initial.summaryFailure = true
  else { const hidden = snapshot(); hidden.policy.display.inputSummary = false; f.initial.view = hidden }
  await f.refreshSummary()
  assert.equal(f.container.querySelector(sectionSelector), null)
  assert.equal(pending.signal.aborted, true)
  await React.act(async () => { pending.resolve(ok(old)); await settle() })
  assert.equal(f.container.querySelector(sectionSelector), null, 'old full success cannot reopen the seat')
})

nativeTest('native input shows neutral loading when fresh permission follows a previous hidden display lease', async t => {
  const view = snapshot(); view.policy.display.inputSummary = false
  const f = await mount(t, { components: [0, 3], view })
  assert.equal(f.initial.fullCalls.length, 1, 'the header warmed the old full observation')
  assert.equal(f.container.querySelector(sectionSelector), null, 'a genuinely OFF input does not paint or read more')
  const textarea = f.container.querySelector('textarea')
  textarea.value = 'unsent fixture draft'; textarea.focus()
  await f.render(f.initial, view.sessionId, [])
  const next = snapshot(); next.policy.configurationRevision++
  f.initial.view = next; f.initial.mode = 'pending'
  await f.render(f.initial, view.sessionId, [0])
  assert.equal(f.initial.pending.length, 1, 'a newly authorized full read is still pending')
  assert.equal(f.initial.summaryCalls.length, 2)
  const section = f.container.querySelector(sectionSelector)
  assert.match(section?.textContent ?? '', /正在加载/, 'old display denial cannot veto neutral loading under fresh permission')
  assert.equal(section.querySelector('button,a'), null)
  assert.doesNotMatch(section.textContent, /待你裁决 1|Native fixture decision/)
  await React.act(async () => { f.initial.pending[0].resolve(ok(next)); await settle() })
  assert.strictEqual(f.container.querySelector(sectionSelector), section)
  assert.ok(section.querySelector(entrySelector))
  assert.strictEqual(f.container.querySelector('textarea'), textarea)
  assert.equal(textarea.value, 'unsent fixture draft')
  assert.strictEqual(window.document.activeElement, textarea)
})

nativeTest('native full response for a different instrument cannot populate the authorized loading state', async t => {
  const f = await mount(t, { components: [0], fullMode: 'pending' })
  const different = snapshot(); different.instance.instrumentInstanceId = 'different-native-instance'
  assert.match(f.container.querySelector(sectionSelector)?.textContent ?? '', /正在加载/)
  await React.act(async () => { f.initial.pending[0].resolve(ok(different)); await settle() })
  assert.equal(f.container.querySelector(sectionSelector), null)
})
for (const components of [[0], [0, 1, 2, 3]]) for (const outcome of ['pending', 'success']) {
  nativeTest('native same-session reinjection keeps mounted reading with ' + components.length + ' actual seats and controlled ' + outcome + ' transport', async t => {
    const f = await mount(t, { components }); const { region, focus } = await open(f)
    const reads = f.initial.fullCalls.length, summaryReads = f.initial.summaryCalls.length
    assert.equal(summaryReads, 1, 'actual seats share one batched summary channel')
    assert.equal(reads, 1, 'actual seats share one full channel')
    f.initial.mode = outcome; f.initial.summaryMode = outcome
    await f.render()
    assert.equal(f.initial.fullCalls.length, reads, 'callback/lazy handle reinjection must not cause an extra full RPC')
    assert.equal(f.initial.summaryCalls.length, summaryReads, 'cold summary handle handoff must not cause an extra summary RPC')
    assert.equal(f.container.querySelector(regionSelector) === region, true, 'same native mounted reading DOM survives')
    assert.equal(window.document.activeElement === focus, true, 'reading focus survives')
    assert.doesNotMatch(f.container.textContent, /暂不可用|正在恢复|当前状态未知/)
  })
}
nativeTest('native stable-holder control does not hide reinjection regression', async t => {
  const f = await mount(t); const { region } = await open(f)
  const release = f.props()[1].observer.retain(); t.after(release)
  f.initial.mode = 'pending'; await f.render()
  assert.equal(f.initial.fullCalls.length, 1)
  assert.equal(f.props()[1].observer.getSnapshot().status, 'ready', 'stable external lease masks the full-channel release, not a valid continuity proof')
})

for (const change of ['principal', 'instance', 'workspace']) nativeTest('native header withdraws a shared full reading after changing the ' + change, async t => {
  const f = await mount(t, { components: [0, 3], allowNavigation: true })
  const previous = f.container.querySelector(headerSelector)
  assert.ok(previous); assert.match(previous.getAttribute('aria-label'), /native-instance.*待用户裁决 1/)
  await React.act(async () => previous.click())
  assert.equal(f.initial.openedTabs.length, 1, 'matching native button opens on explicit click only')

  const next = snapshot()
  if (change === 'principal') next.caller.principalId = 'next-native-operator'
  if (change === 'instance') next.instance.instrumentInstanceId = 'next-native-instance'
  if (change === 'workspace') next.policy.controlWorkspaceId = next.instance.controlWorkspaceId = 'next-native-workspace'
  next.policy.configurationRevision++
  next.records.summary.pendingUserDecisionCount = 9
  f.initial.view = next
  f.initial.mode = 'pending'
  await React.act(async () => {
    f.props()[3].summary.refresh()
    await settle()
    assert.equal(f.props()[3].summary.getSnapshot().value.policy.configurationRevision, next.policy.configurationRevision)
    previous.click()
    assert.equal(f.initial.openedTabs.length, 1, 'even the old render cannot use the newly verified summary to open')
  })
  assert.equal(f.initial.pending.length, 1, 'new lightweight permission starts exactly one replacement full read')
  assert.equal(f.initial.fullCalls.length, 2, 'mounted input and header share that read')
  assert.equal(f.container.querySelector(headerSelector), null, 'withdraw the previous identity and count before a new complete read')
  assert.equal(f.container.querySelector(entrySelector), null, 'the input does not reuse the previous reading either')
  const neutral = f.container.querySelector(sectionSelector)
  assert.match(neutral?.textContent ?? '', /正在加载/, 'current permission can display a neutral shell while the new reader waits')
  assert.equal(neutral.querySelector('button,a'), null)

  await React.act(async () => { f.initial.pending[0].resolve(ok(next)); await settle() })
  assert.strictEqual(f.container.querySelector(sectionSelector), neutral, 'the verified shell becomes current in place')
  const current = f.container.querySelector(headerSelector)
  assert.ok(current); assert.match(current.getAttribute('aria-label'), /待用户裁决 9/)
  const hidden = structuredClone(next)
  hidden.policy.display.rightPanel = false; hidden.policy.configurationRevision++
  f.initial.view = hidden; await f.refreshSummary()
  assert.equal(f.container.querySelector(headerSelector)?.tagName, 'SPAN', 'a currently closed panel is represented as noninteractive')
  assert.equal(f.initial.fullCalls.length, 2, 'a smaller policy result suffices to remove the action')
})
function nativeReader(name) {
  const view = snapshot()
  view.caller.principalId = name
  view.policy.configurationRevision++
  view.records.decisions[0].value.question = 'Question for ' + name
  view.records.decisions[0].value.options = [{ key: 'continue', label: 'Continue' }]
  return view
}

nativeTest('native full handoff coalesces two inputs and fences parked A and B when C is verified', async t => {
  let captures = 0
  const f = await mount(t, { components: [0, 3, 0], view: nativeReader('reader A'), inputActions: {
    captureInsertion() { captures++; return { start: 0, end: 0, draftRev: 1 } }, insertText() { assert.fail('old draft action') },
  } })
  await open(f)
  const sectionNodes = [...f.container.querySelectorAll(sectionSelector)]
  assert.equal(sectionNodes.length, 2)
  const composer = f.container.querySelector('textarea')
  const staleInsert = f.container.querySelector('[aria-label="插入选项：Continue"]')
  assert.ok(staleInsert && !staleInsert.disabled)
  composer.value = 'unsent native draft'; composer.focus()
  f.initial.mode = 'pending'
  await React.act(async () => { void f.props()[3].observe().refresh(); await settle() })
  const [old] = f.initial.pending
  assert.equal(old.signal.aborted, false)
  f.initial.view = nativeReader('reader B')
  await React.act(async () => {
    f.props()[3].summary.refresh(); await settle()
    staleInsert.click()
    assert.equal(captures, 0, 'old draft callback is fenced even before committing B')
  })
  assert.equal(old.signal.aborted, true, 'a known A attempt must not delay the replacement until its deadline')
  const [, pendingB] = f.initial.pending
  assert.ok(pendingB && !pendingB.signal.aborted)
  assert.equal(f.initial.fullCalls.length, 3, 'initial, parked A, and one shared B')
  const assertNeutral = () => {
    const now = f.container.querySelectorAll(sectionSelector)
    assert.equal(now.length, sectionNodes.length)
    sectionNodes.forEach((section, i) => {
      assert.ok(now[i] === section, 'the native section survives a pending handoff')
      assert.match(section.textContent, /正在加载/)
      assert.equal(section.querySelector('button,a'), null)
      assert.doesNotMatch(section.textContent, /待你裁决 1|Question for /)
    })
    assert.equal(f.container.querySelector(regionSelector), null)
    assert.strictEqual(f.container.querySelector('textarea'), composer)
    assert.equal(composer.value, 'unsent native draft'); assert.strictEqual(window.document.activeElement, composer)
  }
  assertNeutral()
  await f.render(); assertNeutral()
  assert.equal(f.initial.fullCalls.length, 3, 'same-registry handles must not repeat a B flight')
  const readerC = nativeReader('reader C'); readerC.policy.configurationRevision++
  f.initial.view = readerC; await f.refreshSummary()
  assert.equal(pendingB.signal.aborted, true)
  assert.equal(f.initial.fullCalls.length, 3, 'two parked physical calls still fill the local budget')
  assertNeutral()
  await React.act(async () => { old.reject(new Error('old A transport failed')); await settle() })
  const pendingC = f.initial.pending[2]
  assert.ok(pendingC && !pendingC.signal.aborted, 'one C starts right when the parked A slot settles')
  assertNeutral()
  await React.act(async () => { pendingC.resolve(ok(readerC)); await settle() })
  assert.ok(f.container.querySelector(sectionSelector) === sectionNodes[0], 'C content arrives in the original section')
  assert.equal(f.container.querySelector(regionSelector), null, 'selection cannot cross an identity boundary')
  await React.act(async () => { pendingB.resolve(ok(nativeReader('reader B'))); await settle() })
  assert.equal(f.initial.fullCalls.length, 4)
  assert.strictEqual(window.document.activeElement, composer)
  await open(f)
  assert.match(f.container.querySelector(regionSelector).textContent, /Question for reader C/)
  assert.doesNotMatch(f.container.textContent, /Question for reader [AB]/)
})

nativeTest('native full-first identity and same-reader revisions do not request a replacement', async t => {
  const f = await mount(t, { components: [0, 3] })
  await open(f)
  const next = nativeReader('reader B'); f.initial.view = next
  await f.refresh()
  assert.equal(f.props()[1].observer.getSnapshot().value.caller.principalId, 'reader B')
  assert.equal(f.container.querySelector(sectionSelector), null, 'B full cannot borrow the previous small A display proof')
  await f.refreshSummary()
  assert.equal(f.initial.fullCalls.length, 2, 'an already available B needs no supplementary full read')
  const { region } = await open(f), section = f.container.querySelector(sectionSelector)
  const revision = structuredClone(next); revision.records.businessRevision++; revision.records.summary.pendingUserDecisionCount++
  revision.policy.configurationRevision++; f.initial.view = revision
  await f.refreshSummary(); await f.render()
  assert.equal(f.initial.fullCalls.length, 2, 'same-reader business and policy revisions/reinjection are not identity changes')
  assert.strictEqual(f.container.querySelector(sectionSelector), section)
  assert.strictEqual(f.container.querySelector(regionSelector), region)
})

nativeTest('native light input enablement retains the current Header while full same-reader policy catches up', async t => {
  const hidden = nativeReader('same reader'); hidden.policy.display.inputSummary = false
  const f = await mount(t, { components: [0, 3], view: hidden })
  const previousHeader = f.container.querySelector(headerSelector)
  assert.ok(previousHeader); assert.equal(f.container.querySelector(sectionSelector), null)
  const composer = f.container.querySelector('textarea')
  composer.value = 'draft through input-only enablement'; composer.focus()
  const enabled = structuredClone(hidden); enabled.policy.display.inputSummary = true; enabled.policy.configurationRevision++
  f.initial.view = enabled; f.initial.mode = 'pending'; await f.refreshSummary()
  assert.equal(f.initial.fullCalls.length, 2)
  assert.equal(f.container.querySelector(headerSelector) === previousHeader, true, 'do not withdraw a still eligible same-reader Header')
  const shared = f.props()[3].observe().getSnapshot()
  assert.equal(shared.status, 'ready', 'an independently subscribed detail reader still holds authorized full data')
  assert.equal(shared.value.policy.display.inputSummary, false)
  const neutral = f.container.querySelector(sectionSelector)
  assert.match(neutral?.textContent ?? '', /正在加载/)
  assert.equal(neutral.querySelector('button,a'), null)
  assert.doesNotMatch(neutral.textContent, /待你裁决 1|Question for same reader/)
  await React.act(async () => { f.initial.pending[0].resolve(ok(enabled)); await settle() })
  assert.strictEqual(f.container.querySelector(headerSelector), previousHeader)
  assert.strictEqual(f.container.querySelector(sectionSelector), neutral)
  assert.ok(neutral.querySelector(entrySelector))
  assert.strictEqual(f.container.querySelector('textarea'), composer)
  assert.equal(composer.value, 'draft through input-only enablement'); assert.strictEqual(window.document.activeElement, composer)
})

nativeTest('native light B protects an existing matching full B against a still pending ordinary A read', async t => {
  const initial = nativeReader('reader A'), next = nativeReader('reader B'); next.policy.configurationRevision++
  const f = await mount(t, { components: [0, 3], view: initial })
  f.initial.view = next; await f.refresh()
  assert.equal(f.props()[3].observe().getSnapshot().value.caller.principalId, 'reader B', 'ordinary full can independently observe B first')
  assert.equal(f.container.querySelector(sectionSelector), null, 'light A cannot display B')
  f.initial.mode = 'pending'
  await React.act(async () => { void f.props()[3].observe().refresh(); await settle() })
  const [pendingA] = f.initial.pending
  assert.ok(pendingA && !pendingA.signal.aborted)
  await f.refreshSummary()
  assert.equal(pendingA.signal.aborted, true, 'the older A flight cannot overwrite the already available verified B')
  assert.equal(f.initial.fullCalls.length, 3, 'B is current; no supplemental transport is needed')
  const section = f.container.querySelector(sectionSelector)
  assert.ok(section?.querySelector(entrySelector))
  const { region } = await open(f)
  await React.act(async () => { pendingA.resolve(ok(initial)); await settle() })
  assert.strictEqual(f.container.querySelector(sectionSelector), section)
  assert.strictEqual(f.container.querySelector(regionSelector), region)
  assert.match(region.textContent, /Question for reader B/)
  assert.doesNotMatch(f.container.textContent, /Question for reader A/)
  assert.equal(f.initial.fullCalls.length, 3)
})

nativeTest('native first Header read for A is not a matching B flight when input becomes enabled', async t => {
  const initial = nativeReader('reader A')
  initial.policy.display.inputSummary = false
  const f = await mount(t, { components: [3], view: initial, fullMode: 'pending' })
  assert.equal(f.initial.fullCalls.length, 1, 'the independently authorized Header has started its cold A read')
  const [pendingA] = f.initial.pending
  assert.equal(pendingA.signal.aborted, false)
  assert.equal(f.container.querySelector(sectionSelector), null)
  const composer = f.container.querySelector('textarea')
  composer.value = 'draft while Header loads'; composer.focus()
  const next = nativeReader('reader B'); next.policy.configurationRevision++
  f.initial.view = next; await f.refreshSummary()
  assert.equal(f.initial.fullCalls.length, 1, 'input has not mounted; summary B alone does not turn every Header refresh into recovery')
  await f.render(f.initial, next.sessionId, [0, 3])
  assert.equal(f.initial.fullCalls.length, 2, 'one B starts immediately even though Header has never completed any full read')
  const [, pendingB] = f.initial.pending
  assert.equal(pendingA.signal.aborted, true)
  assert.ok(pendingB && !pendingB.signal.aborted)
  const neutral = f.container.querySelector(sectionSelector)
  assert.match(neutral?.textContent ?? '', /正在加载/)
  assert.equal(neutral.querySelector('button,a'), null)
  await React.act(async () => { pendingA.resolve(ok(initial)); await settle() })
  assert.equal(f.container.querySelector(headerSelector), null, 'old A never appears on either seat')
  assert.strictEqual(f.container.querySelector(sectionSelector), neutral)
  await React.act(async () => { pendingB.resolve(ok(next)); await settle() })
  assert.strictEqual(f.container.querySelector(sectionSelector), neutral)
  assert.ok(neutral.querySelector(entrySelector))
  assert.equal(f.initial.fullCalls.length, 2)
  assert.strictEqual(f.container.querySelector('textarea'), composer)
  assert.equal(composer.value, 'draft while Header loads'); assert.strictEqual(window.document.activeElement, composer)
})

nativeTest('native verified B coalesces with an already started matching full read', async t => {
  const f = await mount(t, { components: [3] })
  const { summary, observe } = f.props()[3]
  const next = nativeReader('reader B')
  let started = false
  t.after(summary.subscribe(() => {
    if (!started && summary.getSnapshot().value?.caller.principalId === next.caller.principalId) { started = true; void observe().refresh() }
  }))
  f.initial.mode = 'pending'; f.initial.view = next; await f.refreshSummary()
  assert.equal(started, true, 'another seat already dispatched a full request under the B light proof')
  assert.equal(f.initial.fullCalls.length, 2)
  await f.render(f.initial, next.sessionId, [0, 3])
  assert.equal(f.initial.fullCalls.length, 2, 'proof captured outside a mounted input also coalesces')
  assert.equal(f.initial.pending[0].signal.aborted, false, 'join, do not supersede a matching B flight')
  const neutral = f.container.querySelector(sectionSelector)
  assert.match(neutral?.textContent ?? '', /正在加载/)
  await React.act(async () => { f.initial.pending[0].resolve(ok(next)); await settle() })
  assert.strictEqual(f.container.querySelector(sectionSelector), neutral)
  assert.ok(neutral.querySelector(entrySelector))
})

for (const lost of ['light input OFF', 'full input OFF']) nativeTest('native input-only denial does not withhold B from a still permitted header: ' + lost, async t => {
  const f = await mount(t, { components: [0, 3] })
  const next = nativeReader('reader B')
  f.initial.view = next; f.initial.mode = 'pending'; await f.refreshSummary()
  const pending = f.initial.pending[0]
  assert.ok(pending && !pending.signal.aborted)
  assert.match(f.container.querySelector(sectionSelector)?.textContent ?? '', /正在加载/)
  const off = structuredClone(next); off.policy.display.inputSummary = false; off.policy.configurationRevision++
  if (lost === 'light input OFF') {
    f.initial.view = off; await f.refreshSummary()
    assert.equal(f.container.querySelector(sectionSelector), null, 'lightweight OFF clears even the loading section')
    assert.equal(pending.signal.aborted, false, 'the still authorized header shares the matching B transport')
  }
  await React.act(async () => { pending.resolve(ok(off)); await settle() })
  assert.equal(f.container.querySelector(sectionSelector), null, 'full OFF cannot show input content or restore a shell')
  assert.equal(f.props()[3].observe().getSnapshot().value.caller.principalId, 'reader B')
  assert.ok(f.container.querySelector(headerSelector), 'an independently enabled native header can show authorized B')
  assert.equal(f.initial.fullCalls.length, 2)
})

for (const lost of ['unavailable', 'stopped', 'scope mismatch', 'full error']) nativeTest('native targeted B cannot restore content after ' + lost, async t => {
  const f = await mount(t, { components: [0, 3] })
  const next = nativeReader('reader B')
  f.initial.view = next; f.initial.mode = 'pending'; await f.refreshSummary()
  const pending = f.initial.pending[0]
  assert.ok(pending && !pending.signal.aborted)
  assert.match(f.container.querySelector(sectionSelector)?.textContent ?? '', /正在加载/)
  if (lost === 'unavailable') { f.initial.summaryFailure = true; await f.refreshSummary() }
  else if (lost === 'stopped') await f.unmount()
  const superseded = ['unavailable', 'stopped'].includes(lost)
  if (superseded) {
    assert.equal(pending.signal.aborted, true)
    assert.equal(f.container.querySelector(sectionSelector), null, 'a lost gate never leaves a loading shell')
  }
  const response = structuredClone(next)
  if (lost === 'scope mismatch') response.records.summary.countingScope = 'assignment'
  await React.act(async () => {
    if (lost === 'full error') pending.reject(new Error('new B full error')); else pending.resolve(ok(response))
    await settle()
  })
  assert.equal(f.container.querySelector(sectionSelector), null, 'a failed first read for B cannot inherit A permission or body')
  assert.equal(f.container.querySelector(headerSelector), null, 'no late/unmatched B is published to co-holders')
  assert.equal(f.initial.fullCalls.length, 2, 'failure or permit loss does not loop in the immediate recovery path')
})

 nativeTest('a genuinely different native registry with the same Session fences old reading and performs a fresh read', async t => {
  const f = await mount(t); const { region } = await open(f)
  const next = snapshot(); next.records.decisions[0].value.question = 'New registry decision'
  const registry = await f.switchRegistry(next)
  assert.equal(registry.fullCalls.length, 1, 'new activation is not mistaken for old callback churn')
  assert.equal(f.container.querySelector(regionSelector) !== region, true)
  assert.doesNotMatch(f.container.textContent, /Native fixture decision/)
  await open(f); assert.match(f.container.textContent, /New registry decision/)
})
nativeTest('native full failure withdraws old content into neutral shell and cannot restore explicitly hidden display', async t => {
  const f = await mount(t); await open(f)
  f.initial.mode = 'error'; await f.refresh()
  assert.equal(f.container.querySelector(regionSelector), null)
  assert.doesNotMatch(f.container.textContent, /Native fixture decision/)
  assert.match(f.container.textContent, /暂不可用|恢复|未知/)
  f.initial.mode = 'success'; const hidden = snapshot(); hidden.policy.display.inputSummary = false; f.initial.view = hidden
  await f.refresh(); await f.refreshSummary()
  assert.equal(f.container.querySelector(entrySelector), null)
  f.initial.mode = 'error'; await f.refresh()
  assert.equal(f.container.querySelector(entrySelector), null, 'failure cannot regrant display')
})
nativeTest('native full transport failures recover opened decision, body and scroll from fresh data only', async t => {
  const f = await mount(t, { components: [0] }); const { region } = await open(f)
  const detail = region.querySelector('[data-decision-item]')
  await React.act(async () => { detail.open = true; detail.dispatchEvent(new window.Event('toggle')) })
  region.scrollTop = 73
  await React.act(async () => region.dispatchEvent(new window.Event('scroll')))
  const composer = f.container.querySelector('textarea'); composer.value = 'unsent native draft'; composer.focus()
  let previousQuestion = 'Native fixture decision'
  for (let attempt = 1; attempt <= 3; attempt++) {
    f.initial.mode = 'pending'
    await React.act(async () => { void f.props()[1].observer.refresh(); await settle() })
    const request = f.initial.pending.at(-1)
    await React.act(async () => request.resolve({ ok: false, error: Object.assign(new Error(
      'client api: mattpocockControls/readSession failed: transport failure for /api/mattpocockControls/readSession: HTTP 503'), { code: 'gateway/internal' }) }))
    assert.equal(f.props()[0].summary.getSnapshot().status, 'ready', 'lightweight authorization remains ready throughout')
    const shell = f.container.querySelector(sectionSelector)
    assert.match(shell?.textContent ?? '', /暂不可用|正在恢复/)
    assert.equal(shell.querySelector('button,a,[data-decision-item]'), null, 'nothing from the old reading is actionable or visible')
    assert.ok(!shell.textContent.includes(previousQuestion))
    assert.equal(f.container.querySelector(regionSelector), null)
    const next = snapshot(), question = 'New authorized question ' + attempt
    next.records.decisions[0].value.question = question; next.records.revision += attempt; next.records.businessRevision += attempt
    f.initial.view = next; f.initial.mode = 'success'; await f.refresh()
    const restored = f.container.querySelector(regionSelector)
    assert.ok(restored, 'the same current full authority restores the opened category')
    assert.equal(restored.querySelector('[data-decision-item]').open, true, 'opened item is restored')
    assert.equal(restored.scrollTop, 73, 'scroll position is restored')
    assert.match(restored.textContent, new RegExp(question))
    assert.ok(!restored.textContent.includes(previousQuestion))
    assert.strictEqual(f.container.querySelector('textarea'), composer)
    assert.equal(composer.value, 'unsent native draft'); assert.strictEqual(window.document.activeElement, composer)
    previousQuestion = question
  }
})
for (const failure of [
  { code: 'controls/access-denied', message: 'access denied' },
  { code: 'controls/association-conflict', message: 'scope conflict' },
  { code: 'gateway/internal', message: 'client api: mattpocockControls/readSession failed: transport failure for /api/mattpocockControls/readSession: HTTP 401' },
  { code: 'gateway/internal', message: 'unclassified gateway failure' },
]) nativeTest('native full hard loss discards reading even before a batched ready: ' + failure.message, async t => {
  const f = await mount(t, { components: [0] }); await open(f)
  f.initial.mode = 'pending'
  await React.act(async () => { void f.props()[1].observer.refresh(); await settle() })
  const next = snapshot(); next.records.decisions[0].value.question = 'Newly authorized decision'
  const observer = f.props()[1].observer
  // A co-holder re-reads from the failure publication before React can commit it.
  await React.act(async () => {
    let recovery
    const stop = observer.subscribe(() => {
      if (observer.getSnapshot().status !== 'unknown') return
      stop(); f.initial.view = next; f.initial.mode = 'success'; recovery = observer.refresh()
    })
    f.initial.pending.at(-1).resolve({ ok: false, error: Object.assign(new Error(failure.message), { code: failure.code }) })
    await settle(); assert.ok(recovery, 'co-holder observed the failure'); await recovery
  })
  assert.equal(f.container.querySelector(regionSelector), null, 'hard loss cannot restore old reading intent')
  assert.equal(f.container.querySelector(entrySelector)?.getAttribute('aria-expanded'), 'false')
  await open(f); assert.match(f.container.textContent, /Newly authorized decision/)
})
nativeTest('native transport recovery cannot inherit reading across a same-bucket exact assignment change', async t => {
  const initial = snapshot()
  initial.records.scope = { kind: 'assigned', workflowId: 'fixture', ticketIds: ['old-lane'] }
  initial.records.summary.countingScope = 'assignment'
  const f = await mount(t, { components: [0], view: initial }); await open(f)
  f.initial.mode = 'pending'
  await React.act(async () => { void f.props()[1].observer.refresh(); await settle() })
  await React.act(async () => f.initial.pending.at(-1).resolve({ ok: false, error: Object.assign(new Error(
    'client api: mattpocockControls/readSession failed: transport failure for /api/mattpocockControls/readSession: HTTP 503'), { code: 'gateway/internal' }) }))
  assert.match(f.container.querySelector(sectionSelector)?.textContent ?? '', /正在恢复/)
  const next = structuredClone(initial)
  next.records.scope.ticketIds = ['new-lane']; next.records.businessRevision++
  next.records.decisions[0].value.question = 'Decision in the freshly checked lane'
  f.initial.view = next; f.initial.mode = 'success'; await f.refresh()
  assert.equal(f.container.querySelector(regionSelector), null, 'same coarse assignment scope did not grant the exact old scope')
  assert.equal(f.container.querySelector(entrySelector)?.getAttribute('aria-expanded'), 'false')
  await open(f); assert.match(f.container.textContent, /Decision in the freshly checked lane/)
})
nativeTest('native partial S coverage does not close a still-authorized decision', async t => {
  const f = await mount(t, { components: [0] }); const { region } = await open(f)
  const next = snapshot(); next.records.decisions[0].value.question = 'Latest decision despite degraded S'
  next.health = [{ scope: 'native-executions', status: 'unknown', reason: 'native running rows unavailable' }]
  f.initial.view = next; await f.refresh()
  assert.strictEqual(f.container.querySelector(regionSelector), region)
  assert.match(region.textContent, /Latest decision despite degraded S/)
})
nativeTest('native last unmount immediately aborts pending read and cold remount revalidates', async t => {
  const f = await mount(t); await open(f)
  f.initial.mode = 'pending'
  await React.act(async () => { void f.props()[1].observer.refresh(); await settle() })
  assert.equal(f.initial.pending.length, 1)
  const held = f.initial.pending[0], oldObserver = f.props()[1].observer
  assert.equal(held.signal.aborted, false)
  await f.unmount()
  assert.equal(held.signal.aborted, true, 'last actual seat cancels without delayed release')
  assert.equal(oldObserver.getSnapshot().status, 'unknown')
  const container = window.document.createElement('div'); window.document.body.append(container)
  const { createRoot } = await import('react-dom/client'); const root = createRoot(container)
  t.after(async () => { await React.act(async () => root.unmount()); container.remove() })
  const entry = f.initial.seats[0]
  await React.act(async () => { root.render(React.createElement(entry.component, { sessionId: 'native-session', ...entry.inject('native-session') })); await settle() })
  await React.act(settle)
  assert.equal(f.initial.pending.length, 2, 'cold mounting revalidates rather than resurrecting cached current')
  assert.doesNotMatch(container.textContent, /Native fixture decision/)
  held.resolve(ok(snapshot())); await React.act(settle)
  assert.doesNotMatch(container.textContent, /Native fixture decision/, 'late old flight cannot populate cold lease')
})

function notificationView() {
  const view = snapshot()
  view.policy.display = Object.fromEntries(Object.keys(view.policy.display).map(key => [key, false]))
  view.records.decisions = []
  view.records.summary.pendingDecisionCount = view.records.summary.pendingUserDecisionCount = view.records.summary.pendingForPrincipalCount = 0
  return view
}
function addNotice(previous, decisionId, question) {
  const next = structuredClone(previous), records = next.records, revision = ++records.revision
  const value = { question, pending: true, status: 'open', addressee: { kind: 'user' }, options: [{ key: 'continue', label: 'Continue' }] }
  records.decisions.push({ decisionId, workflowId: 'fixture', value, revision, creator: next.caller, history: [{ value, revision, author: next.caller, references: [] }] })
  records.summary.pendingDecisionCount = records.summary.pendingUserDecisionCount = records.summary.pendingForPrincipalCount = records.decisions.length
  records.businessRevision++; next.policy.configurationRevision++
  return next
}

for (const opened of [false, true]) nativeTest('native notification identity replacement fences ' + (opened ? 'the reading and draft' : 'the reminder and open action'), async t => {
  let composer, captures = 0
  const inputActions = {
    captureInsertion() { captures++; return { start: composer.value.length, end: composer.value.length, draftRev: captures } },
    insertText(text) { composer.value += text; return true },
  }
  const baseline = notificationView()
  baseline.caller.principalId += opened ? '-draft' : '-toast'
  const f = await mount(t, { components: [1, 2], view: baseline, inputActions })
  const toast = () => [...f.container.querySelectorAll('[aria-label="新待用户裁决"] button')].find(button => button.textContent === '打开裁决详情')
  assert.ok(f.container.querySelector(notificationSelector), 'reminders are independent of the ordinary display flags')
  f.initial.view = addNotice(baseline, 'shared-notice-key', 'Old identity decision'); await f.refresh()
  const staleOpen = toast(); assert.ok(staleOpen, f.container.textContent)
  composer = f.container.querySelector('textarea'); composer.value = 'unsent native draft '; composer.focus()
  if (opened) { await React.act(async () => staleOpen.click()); assert.match(f.container.querySelector(notificationReader)?.textContent ?? '', /Old identity decision/) }
  const staleInsert = f.container.querySelector('[aria-label="插入选项：Continue"]')
  if (opened) assert.ok(staleInsert && !staleInsert.disabled)

  const replacement = addNotice(baseline, 'shared-notice-key', 'Replacement backlog')
  replacement.caller.principalId += '-replacement'
  replacement.instance.instrumentInstanceId = 'replacement-instance'
  replacement.policy.configurationRevision++
  f.initial.view = replacement
  await React.act(async () => {
    f.props()[1].summary.refresh(); await settle()
    assert.equal(f.props()[1].summary.getSnapshot().value.instance.instrumentInstanceId, 'replacement-instance')
    assert.equal(f.props()[1].observer.getSnapshot().value.instance.instrumentInstanceId, 'native-instance')
    if (opened) { staleInsert.click(); assert.equal(captures, 0, 'draft action must recheck the new summary before touching the composer') }
    else { staleOpen.click(); assert.equal(f.props()[1].reading.getSnapshot().key, null, 'old toast callback must not select an old notice under a new summary') }
  })
  assert.equal(f.container.querySelector(notificationReader), null)
  assert.equal(f.props()[1].reading.getSnapshot().key, null, 'identity replacement clears the selection, not just its rendered section')
  assert.equal(f.container.querySelector(notificationSelector), null, 'withdraw the mismatched full reminder before the replacement full read')
  assert.doesNotMatch(f.container.textContent, /Old identity decision/)
  assert.equal(composer.value, 'unsent native draft '); assert.strictEqual(window.document.activeElement, composer)

  await f.refresh()
  assert.ok(f.container.querySelector(notificationSelector), 'matching replacement restores reminder observation')
  assert.equal(f.container.querySelector(notificationReader), null, 'even the same decision key cannot inherit the old reading')
  assert.equal(toast(), undefined, 'the replacement backlog is not a new episode')
  f.initial.view = addNotice(replacement, 'new-notice', 'Current identity decision'); await f.refresh()
  await React.act(async () => { const open = toast(); assert.ok(open); open.click() })
  assert.match(f.container.querySelector(notificationReader)?.textContent ?? '', /Current identity decision/)
  await React.act(async () => f.container.querySelector('[aria-label="插入选项：Continue"]').click())
  assert.match(composer.value, /^unsent native draft .*Current identity decision/s)
  assert.equal(captures, 1); assert.strictEqual(window.document.activeElement, composer)
})

nativeTest('a warm different native registry with identical wire identity still resets reading lifetime', async t => {
  const f = await mount(t); const { region } = await open(f)
  const registry = await activation(snapshot()); t.after(() => registry.dispose())
  const observer = registry.seats[1].inject('native-session').observer
  const release = observer.retain(); t.after(release)
  await React.act(settle)
  assert.equal(observer.getSnapshot().status, 'ready', 'new registry is already warm before handoff')
  await f.render(registry)
  assert.equal(registry.fullCalls.length, 1, 'warm registry does not require a second full read')
  assert.equal(f.container.querySelector(regionSelector) === region, false, 'wire identity alone cannot reuse old registry reading')
  assert.equal(f.container.querySelector(regionSelector), null, 'new registry must not inherit selected detail')
  await open(f)
})

nativeTest('native A to B with late uncooperative A full result cannot populate B', async t => {
  const f = await mount(t); await open(f)
  assert.match(f.container.querySelector(headerSelector)?.getAttribute('aria-label') ?? '', /native-instance.*待用户裁决 1/)
  f.initial.mode = 'pending'
  await React.act(async () => { void f.props()[1].observer.refresh(); await settle() })
  const old = f.initial.pending[0]
  const next = snapshot('native-session-B'); next.instance.instrumentInstanceId = 'native-instance-B'; f.initial.view = next
  await f.render(f.initial, next.sessionId)
  assert.equal(old.signal.aborted, true)
  assert.equal(f.initial.pending.at(-1).id, next.sessionId)
  assert.doesNotMatch(f.container.textContent, /Native fixture decision/)
  assert.equal(f.container.querySelector(headerSelector), null)
  old.resolve(ok(snapshot())); await React.act(settle)
  assert.doesNotMatch(f.container.textContent, /Native fixture decision/, 'old A cannot fill pending B')
  assert.equal(f.container.querySelector(headerSelector), null, 'the header cannot borrow a late A reply')
  await React.act(async () => { f.initial.pending.at(-1).resolve(ok(next)); await settle() })
  assert.equal(f.props()[1].observer.getSnapshot().status, 'ready')
  assert.match(f.container.querySelector(headerSelector)?.getAttribute('aria-label') ?? '', /native-instance-B.*待用户裁决 1/)
  await open(f)
})

nativeTest('native actual summary error withdraws selected business details without pretending zero', async t => {
  const f = await mount(t); await open(f)
  f.initial.summaryFailure = true; await f.refreshSummary()
  assert.equal(f.container.querySelector(regionSelector), null)
  assert.doesNotMatch(f.container.textContent, /Native fixture decision/)
  assert.equal(f.container.querySelector('[aria-label="协作进度摘要"]'), null)
})

for (const change of ['scope', 'grant']) nativeTest('native real ' + change + ' change fences previously selected reading', async t => {
  const f = await mount(t); await open(f)
  const next = snapshot(); next.records.decisions[0].value.question = 'New authorized decision'
  if (change === 'scope') next.records.scope = { kind: 'assigned', workflowId: 'fixture', ticketIds: [] }
  else next.policyGrants.revision++
  f.initial.view = next; await f.refresh()
  assert.equal(f.container.querySelector(regionSelector), null, 'changed authorization clears old selection before another click')
  assert.doesNotMatch(f.container.textContent, /Native fixture decision/)
  await open(f); assert.match(f.container.textContent, /New authorized decision/)
})
