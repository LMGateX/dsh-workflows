import assert from 'node:assert/strict'
import { test, after } from 'node:test'

const hostRoot = process.env.DSH_RECOVERY_HOST_ROOT ?? process.env.DSH_CONTROLS_HOST_ROOT
if (!hostRoot && process.env.DSH_RECOVERY_NATIVE_REQUIRED === '1') throw new Error('Native recovery validation requires an explicit isolated DSH host')
const native = { skip: !hostRoot ? 'Set DSH_RECOVERY_HOST_ROOT for native input/Header registration; no substitute ran' : false }
const { mount, React, window, settle, snapshot, ok, client, closeFixture } = hostRoot ? await import('./fixtures/client-recovery-native.mjs') : {}
if (closeFixture) after(closeFixture)

const detailSection = '[aria-label="协作详情"]'
const item = 'details[data-decision-item]'
const template = '[aria-label="插入选项：Option A"]'
const inputSection = '[aria-label="协作进度摘要"]'
const headerEntry = '[aria-label^="实例 "]'

async function mountAlongsideDetails(t, displayInput) {
  const view = snapshot()
  view.policy.display.inputSummary = displayInput
  view.records.summary.decisionSource = 'current'
  Object.assign(view.records.decisions[0], { source: 'plan/questions.md', documentRevision: 5 })
  view.records.decisions[0].value.options = [{ key: 'a', label: 'Option A' }]
  const inserts = []
  const inputActions = { captureInsertion: () => ({ start: 0, end: 0, draftRev: 1 }), insertText: text => { inserts.push(text); return true } }
  const f = await mount(t, { components: [0, 3], view })
  const { createRoot } = await import('react-dom/client')
  const details = window.document.createElement('div'); window.document.body.append(details)
  const root = createRoot(details)
  t.after(async () => { await React.act(async () => root.unmount()); details.remove() })
  // Input and Header come through native registration. Mount the compiled Details
  // body on another root with a lazy handle from that same mounted registry.
  await React.act(async () => root.render(React.createElement(client.Details, {
    sessionId: view.sessionId, observer: f.props()[3].observe(), remote: {}, inputActions,
    useTabInfo: () => ({ tab: { visible: true } }),
  })))
  assert.equal(f.initial.fullCalls.length, 1, 'the seats share one complete read')
  const reading = details.querySelector(item)
  assert.ok(reading)
  await React.act(async () => reading.querySelector('summary').click())
  assert.equal(reading.open, true)
  const option = reading.querySelector(template)
  option.focus()
  assert.equal(option.disabled, false)
  return { f, view, details, reading, option, inserts }
}

test('input-only enablement preserves the open Details projection while a full read is pending', native, async t => {
  const { f, view, details, reading, option, inserts } = await mountAlongsideDetails(t, false)
  const panel = details.querySelector(detailSection), header = f.container.querySelector(headerEntry)
  assert.ok(panel && header)
  assert.equal(f.container.querySelector(inputSection), null)

  const enabled = structuredClone(view)
  enabled.policy.display.inputSummary = true; enabled.policy.configurationRevision++
  f.initial.view = enabled; f.initial.mode = 'pending'
  await f.refreshSummary()
  const [pending] = f.initial.pending
  assert.ok(pending && !pending.signal.aborted, 'the newly enabled input is waiting for one complete read')
  assert.equal(f.initial.fullCalls.length, 2)
  const section = f.container.querySelector(inputSection)
  assert.match(section?.textContent ?? '', /正在加载/)
  assert.equal(section.querySelector('button,a'), null)
  const assertUnchanged = () => {
    assert.equal(details.querySelector(detailSection) === panel, true, 'the independently authorized panel remains mounted')
    assert.equal(details.querySelector(item) === reading && reading.open, true)
    assert.equal(reading.querySelector(template) === option, true)
    assert.equal(window.document.activeElement === option, true, 'the same template retains focus')
    assert.deepEqual(inserts, [], 'refresh never inserts an answer')
    assert.equal(f.container.querySelector(headerEntry) === header, true, 'the independently authorized Header remains mounted')
  }
  try { assertUnchanged() } finally {
    await React.act(async () => { pending.resolve(ok(enabled)); await settle() })
  }
  assert.ok(f.container.querySelector(inputSection)?.querySelector('[aria-label="查看待你裁决事项"]'))
  assertUnchanged()

  f.initial.view = { ...view, policy: { ...view.policy, configurationRevision: enabled.policy.configurationRevision + 1 } }
  await f.refreshSummary()
  assert.equal(f.container.querySelector(inputSection), null, 'explicit input-only OFF hides only the input')
  assert.equal(f.initial.fullCalls.length, 2, 'input-only OFF needs no additional complete read for co-holders')
  assertUnchanged()
})

test('a verified new reader clears the prior Details disclosure even if the decision key matches', native, async t => {
  const { f, view, details, reading: old, option, inserts } = await mountAlongsideDetails(t, true)
  const next = structuredClone(view)
  next.caller.principalId = 'new-native-reader'
  next.policy.configurationRevision++
  next.records.decisions[0].value.question = 'Current reader decision'
  f.initial.view = next; f.initial.mode = 'pending'
  await f.refreshSummary()
  const [pending] = f.initial.pending
  assert.ok(pending && !pending.signal.aborted)
  assert.equal(f.initial.fullCalls.length, 2)
  assert.equal(details.querySelector(item), null, 'reader handoff hides the old projection during loading')
  await React.act(async () => option.click())
  assert.deepEqual(inserts, [])
  assert.equal(f.container.querySelector(headerEntry), null)
  await React.act(async () => { pending.resolve(ok(next)); await settle() })
  assert.ok(details.querySelector(detailSection))
  const reading = details.querySelector(item)
  assert.equal(reading === old, false)
  assert.equal(reading.open, false, 'reader B does not inherit reader A’s disclosure')
  await React.act(async () => reading.querySelector('summary').click())
  assert.match(reading.textContent, /Current reader decision/)
  assert.doesNotMatch(reading.textContent, /Native fixture decision/)
  assert.equal(reading.querySelector('textarea'), null)
  await React.act(async () => reading.querySelector(template).click())
  assert.equal(inserts.length, 1)
  assert.match(inserts[0], /Current reader decision/)
})
