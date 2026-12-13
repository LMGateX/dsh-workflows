import assert from 'node:assert/strict'
import { test, after } from 'node:test'

const hostRoot = process.env.DSH_RECOVERY_HOST_ROOT ?? process.env.DSH_CONTROLS_HOST_ROOT
if (!hostRoot && process.env.DSH_RECOVERY_NATIVE_REQUIRED === '1') throw new Error('Native recovery validation requires an explicit isolated DSH host')
const native = { skip: !hostRoot ? 'Set DSH_RECOVERY_HOST_ROOT for native input/Header registration; no substitute ran' : false }
const { mount, React, window, settle, snapshot, ok, client, closeFixture } = hostRoot ? await import('./fixtures/client-recovery-native.mjs') : {}
if (closeFixture) after(closeFixture)

const detailSection = '[aria-label="协作详情"]'
const editor = '[aria-label="裁决阅读与编辑"]'
const draftField = 'textarea[aria-label="用户答复"]'
const inputSection = '[aria-label="协作进度摘要"]'
const headerEntry = '[aria-label^="实例 "]'
const draftText = 'Unsent decision answer'

function button(container, label) {
  const node = [...container.querySelectorAll('button')].find(item => item.textContent.startsWith(label))
  assert.ok(node, 'Missing button: ' + label)
  return node
}

async function mountAlongsideDetails(t, displayInput) {
  const view = snapshot()
  view.policy.display.inputSummary = displayInput
  view.records.decisions[0].value.options = [{ key: 'draft', label: draftText }]
  const f = await mount(t, { components: [0, 3], view })
  const { createRoot } = await import('react-dom/client')
  const details = window.document.createElement('div'); window.document.body.append(details)
  const root = createRoot(details)
  t.after(async () => { await React.act(async () => root.unmount()); details.remove() })
  // Input and Header come through native registration. Mount the compiled Details
  // body on another root with a lazy handle from that same mounted registry.
  await React.act(async () => root.render(React.createElement(client.Details, {
    sessionId: view.sessionId, observer: f.props()[3].observe(), remote: {},
    useTabInfo: () => ({ tab: { visible: true } }),
  })))
  assert.equal(f.initial.fullCalls.length, 1, 'the seats share one complete read')
  await React.act(async () => button(details, '阅读 / 编辑：').click())
  const reading = details.querySelector(editor)
  assert.ok(reading)
  await React.act(async () => button(reading, draftText).click())
  const draft = reading.querySelector(draftField)
  draft.focus()
  assert.equal(draft.value, draftText)
  return { f, view, details, reading, draft }
}

test('input-only enablement preserves the open same-reader Details draft while a full read is pending', native, async t => {
  const { f, view, details, reading, draft } = await mountAlongsideDetails(t, false)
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
    assert.equal(details.querySelector(editor) === reading, true, 'the existing editor remains open')
    assert.equal(reading.querySelector(draftField) === draft, true, 'the existing editor field remains mounted')
    assert.equal(draft.value, draftText)
    assert.equal(window.document.activeElement === draft, true, 'the editor keeps focus')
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

test('a verified new reader clears the prior Details draft, even if the decision key matches', native, async t => {
  const { f, view, details } = await mountAlongsideDetails(t, true)
  const next = structuredClone(view)
  next.caller.principalId = 'new-native-reader'
  next.policy.configurationRevision++
  next.records.decisions[0].value.question = 'Current reader decision'
  f.initial.view = next; f.initial.mode = 'pending'
  await f.refreshSummary()
  const [pending] = f.initial.pending
  assert.ok(pending && !pending.signal.aborted)
  assert.equal(f.initial.fullCalls.length, 2)
  assert.equal(details.querySelector(editor), null, 'a real reader handoff clears the previous editor while waiting')
  assert.equal(f.container.querySelector(headerEntry), null)
  await React.act(async () => { pending.resolve(ok(next)); await settle() })
  assert.ok(details.querySelector(detailSection))
  assert.equal(details.querySelector(editor), null)
  await React.act(async () => button(details, '阅读 / 编辑：').click())
  const reading = details.querySelector(editor)
  assert.match(reading.textContent, /Current reader decision/)
  assert.doesNotMatch(reading.textContent, /Native fixture decision/)
  assert.equal(reading.querySelector(draftField).value, '', 'a new reader cannot inherit the old draft')
})
