import test from 'node:test'
import assert from 'node:assert/strict'
import { act, createElement } from 'react'
import { Window } from 'happy-dom'
import { DocumentMappingPanel } from '../src/client-document-mapping.ts'

const ok = value => ({ ok: true, value })
const page = (sources = [], configuration = 6, next = null) => ok({ configuration, version: 'v1', sources, next })
function session(id) {
  return {
    sessionId: id, caller: { kind: 'user', principalId: 'operator', sessionId: null },
    instance: { controlWorkspaceId: 'workspace', instrumentInstanceId: 'i-' + id, ownerSessionId: id },
    records: { scope: { kind: 'coordinator' } },
    policy: { controlWorkspaceId: 'workspace', configurationRevision: 1, workspaceVerified: true, collaborationEnabled: true, decisionOnly: false,
      tools: { record: true, window: true }, features: { windows: { requested: true }, ticketProgress: { status: 'configured' }, pendingDecisions: { status: 'configured' } } },
  }
}

function acknowledged(newSource) {
  let saved = false
  return request => {
    if (request.action === 'mapped') return saved ? page([newSource], 7) : page()
    saved = true
    return ok({ action: 'map', operationId: request.operationId, appliedRevision: 7, configuration: 7, replayed: false })
  }
}

// Exercise the actual React panel against a controlled Remote peer, not a live host.
async function mount(t, response = () => page(), language = 'en', view = session('main')) {
  const window = new Window({ settings: { disableCSSFileLoading: true, disableJavaScriptFileLoading: true } })
  const globals = { window, document: window.document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true }
  const previous = new Map(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]))
  Object.assign(globalThis, globals)
  const { createRoot } = await import('react-dom/client')
  const body = window.document.body, root = createRoot(body), requests = []
  t.after(async () => {
    await act(async () => root.unmount())
    await window.happyDOM.close()
    for (const [key, before] of previous) {
      if (before) Object.defineProperty(globalThis, key, before)
      else delete globalThis[key]
    }
  })
  const observer = { sessionId: view.sessionId, getSnapshot: () => ({ status: 'ready', value: view }), refresh: async () => {} }
  const remote = { async documentMapping(sessionId, request, signal) {
    requests.push({ sessionId, request, signal })
    return response(request)
  } }
  const props = { t: (zh, en) => language === 'en' ? en : zh, view, observer, remote }
  const render = async changes => act(async () => root.render(createElement(DocumentMappingPanel, { ...props, ...changes })))
  await render({})
  const field = label => { const node = body.querySelector(`[aria-label="${label}"]`); assert(node, label + ': ' + body.textContent); return node }
  async function fill(label, value) {
    const node = field(label)
    const select = node.tagName === 'SELECT'
    await act(async () => {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node), 'value').set.call(node, value)
      node.dispatchEvent(new window.Event(select ? 'change' : 'input', { bubbles: true }))
    })
  }
  async function click(label) {
    const button = [...body.querySelectorAll('button')].find(item => item.textContent === label)
    assert(button && !button.disabled, label + ': ' + body.textContent)
    await act(async () => button.click())
  }
  return { body, field, requests, fill, click, render, observer, view }
}

test('Delivery shows the verified local source and submits only on confirmation, using the configuration revision', async t => {
  const { body, requests, fill, click } = await mount(t, acknowledged({ batch: 'B42', source: 'plans/B42/delivery.md', revision: 42, status: 'current' }))
  await fill('Workflow ID', 'project')
  await fill('Batch', 'B42')
  await fill('Relative path', 'plans/B42/delivery.md')
  await fill('Format JSON', JSON.stringify({ section: 'export', rows: 'work', key: ['batch', 'id'], display: { stage: 'state' }, occupancy: { acquire: ['running'] } }))
  await click('Review binding')
  assert.ok(body.textContent.includes('plans/B42/delivery.md'))
  assert.deepEqual(requests.map(r => r.request), [{ action: 'mapped', kind: 'delivery' }])
  await click('Confirm binding')
  const { request, sessionId } = requests[1]
  assert.equal(sessionId, 'main')
  assert.match(body.textContent, /Source revision 42/)
  assert.equal(body.querySelector('[role=alert]'), null)
  assert.ok(request.operationId)
  assert.deepEqual(request, { action: 'map', kind: 'delivery', operationId: request.operationId, expectedRevision: 6, mapping: {
    workflowId: 'project', batch: 'B42', source: 'plans/B42/delivery.md', section: 'export', rows: 'work', key: ['batch', 'id'],
    display: { stage: 'state' }, occupancy: { acquire: ['running'] },
  } })
})

for (const source of ['docs/progress.md', 'docs/进度.yaml', '.agents/worktrees/next/activity.yml']) {
  test(`Delivery binds ${source} without changing field selectors`, async t => {
    const { requests, fill, click } = await mount(t, acknowledged({ batch: 'B42', source, revision: 1, status: 'current' }))
    await fill('Workflow ID', 'project')
    await fill('Batch', 'B42')
    await fill('Relative path', source)
    const rules = { rows: 'work', key: ['batch', 'id'], display: { stage: 'state' }, occupancy: { acquire: ['running'] },
      ...(source.endsWith('.md') ? { section: 'export' } : {}) }
    await fill('Format JSON', JSON.stringify(rules))
    await click('Review binding')
    await click('Confirm binding')
    assert.deepEqual(requests[1].request.mapping, { workflowId: 'project', batch: 'B42', source, ...rules })
  })
}

test('The grouped log example fills only the format draft, never a source or a confirmed binding', async t => {
  const { body, requests, field, fill, click } = await mount(t)
  await fill('Workflow ID', 'my-project')
  await fill('Batch', 'Autumn')
  await fill('Relative path', 'project/events.yaml')
  await click('Use grouped log example')
  assert.match(body.textContent, /display.*title.*unknown/i)
  assert.deepEqual(JSON.parse(field('Format JSON').value), { projection: {
    batch: 'plan', groups: 'events', items: 'items', publication: 'published_in', sequence: 'seq', node: 'node', stage: 'kind',
    id: 'id', target: 'for', title: 'label', owner: 'owner', reason: 'reason',
    states: { idle: ['unassigned'], inProgress: ['claimed', 'adopted', 'dispatched', 'received', 'submitted', 'integrated', 'rejected', 'accepted'],
      transfer: ['transferred'], completed: ['return_verified'], hold: ['hold'], lift: ['lifted'], label: ['display'], ignore: ['amend', 'permit_correction', 'review_route'] },
  } })
  assert.deepEqual(['Workflow ID', 'Batch', 'Relative path'].map(name => field(name).value), ['my-project', 'Autumn', 'project/events.yaml'])
  assert.deepEqual(requests.map(r => r.request), [{ action: 'mapped', kind: 'delivery' }])
})

test('The grouped log example preserves an unfinished format until the user clears it', async t => {
  const { body, requests, field, fill, click } = await mount(t)
  const unfinished = '{"rows": "mine",'
  await fill('Format JSON', unfinished)
  const example = [...body.querySelectorAll('button')].find(node => node.textContent === 'Use grouped log example')
  await act(async () => example.click())
  assert.equal(field('Format JSON').value, unfinished)
  assert.match(body.textContent, /clear.*format/i)
  await fill('Format JSON', '')
  await click('Use grouped log example')
  assert.equal(JSON.parse(field('Format JSON').value).projection.node, 'node')
  assert.equal(requests.length, 1)
})

for (const read of ['working-tree', 'git']) test(`Grouped log review separates ${read} scope from format and does not claim a reading`, async t => {
  const source = read === 'git' ? 'plans/log.json' : '.agents/worktrees/next/plans/log.yml'
  const checkout = { read, branch: 'delivery/autumn' }
  const { body, requests, field, fill, click } = await mount(t, acknowledged({ batch: 'Autumn', source, revision: 1, status: 'current', checkout, commit: 'a'.repeat(40) }))
  await fill('Workflow ID', 'my-project')
  await fill('Batch', 'Autumn')
  await fill('Relative path', source)
  await fill('Branch', checkout.branch)
  await fill('Read from', read)
  await click('Use grouped log example')
  const { projection } = JSON.parse(field('Format JSON').value)
  await click('Review binding')
  const preview = body.cloneNode(true)
  preview.querySelector('pre').remove()
  assert.match(preview.textContent, /events\[\]\.items\[\].*node.*published_in.*seq/s)
  assert.match(preview.textContent, /delivery\/autumn/)
  assert.match(preview.textContent, /display.*title only.*return_verified.*completed/i)
  assert.match(body.textContent, /only this file.*not read/i)
  assert.match(body.textContent, read === 'git' ? /excludes uncommitted/i : /includes uncommitted/i)
  assert.deepEqual(requests.map(r => r.request.action), ['mapped'])
  await click('Confirm binding')
  assert.deepEqual(requests[1].request.mapping, { workflowId: 'my-project', batch: 'Autumn', source, checkout, projection })
  assert.match(body.textContent, /delivery\/autumn.*aaaaaaaa/)
})

test('Grouped log review refuses mixed rules, embedded authority, ambiguous stages and incomplete checkouts', async t => {
  const { body, requests, field, fill, click } = await mount(t)
  await fill('Workflow ID', 'custom')
  await fill('Batch', 'B')
  await fill('Relative path', 'team/log.md')
  await click('Use grouped log example')
  const { projection } = JSON.parse(field('Format JSON').value)
  for (const format of [{ projection, rows: 'nodes' }, { projection, checkout: { read: 'git', branch: 'main' } },
    { projection: { ...projection, source: 'other.yaml' } }, { projection: { ...projection, groups: undefined } },
    { projection: { ...projection, states: { idle: ['queued'], completed: ['queued'] } } },
    { projection: { ...projection, states: { script: ['run'] } } }, { projection: { ...projection, target: undefined } }]) {
    await fill('Format JSON', JSON.stringify({ section: 'work', ...format }))
    await click('Review binding')
    assert.match(body.querySelector('[role=alert]')?.textContent ?? '', /Format JSON|projection/)
  }
  await fill('Format JSON', JSON.stringify({ section: 'work', projection: { ...projection, groups: 'log', items: 'changes', node: 'unit.key', states: { label: ['title'] } } }))
  await fill('Read from', 'git')
  await click('Review binding')
  assert.match(body.querySelector('[role=alert]')?.textContent ?? '', /branch/i)
  await fill('Branch', 'main')
  await click('Review binding')
  assert.match(body.textContent, /log\[\]\.changes\[\].*unit.key/)
  assert.equal(requests.length, 1)
})

const reading = { action: 'preview', configuration: 6, revision: 1, pin: 'f'.repeat(64), ruleVersion: 'abc123def456' + '1'.repeat(52),
  counts: { total: 112, blocked: 3, unknown: 109, inProgress: 0, completed: 0, idle: 0 } }
async function reviewDelivery(t, preview, grouped = false) {
  const source = grouped ? 'plans/events.yaml' : 'work.md'
  const reply = acknowledged({ batch: 'B', source, revision: 1, status: 'current' })
  const panel = await mount(t, request => request.action === 'preview' ? preview() : reply(request))
  await panel.fill('Workflow ID', 'user')
  await panel.fill('Batch', 'B')
  await panel.fill('Relative path', source)
  if (grouped) await panel.click('Use grouped log example')
  await panel.click('Review binding')
  return panel
}
test('Optional source preview reads just the proposed grouped mapping and pins only its confirmation', async t => {
  const { body, requests, click } = await reviewDelivery(t, () => ok(reading), true)
  const mapping = JSON.parse(body.querySelector('pre').textContent).mapping
  assert.deepEqual(requests.map(r => r.request.action), ['mapped'])
  await click('Preview source')
  assert.deepEqual(requests[1].request, { kind: 'delivery', action: 'preview', mapping, expectedRevision: 6 })
  const result = body.querySelector('[data-wf-source-preview]').textContent
  assert.match(result, /Observed revision 1.*For reference only.*112 nodes.*Known blocked 3.*Status unknown 109.*T unknown/)
  assert.match(result, /Rule version abc123def456/)
  assert.doesNotMatch(result, /%/)
  assert.doesNotMatch(body.textContent, /does not read|T 0|[Cc]ompleted 0|[Nn]ot started 0|fff{20}/)
  assert.equal(requests.length, 2)
  await click('Confirm binding')
  assert.deepEqual(requests.map(r => r.request.action), ['mapped', 'preview', 'map', 'mapped'])
  assert.deepEqual(requests[2].request, { kind: 'delivery', action: 'map', expectedRevision: 6, mapping,
    operationId: requests[2].request.operationId, previewPin: reading.pin })
  assert.ok(requests[2].request.operationId)
})

test('Ordinary row preview shows full coverage and its commit; cancelling discards its pin', async t => {
  const commit = 'ac'.repeat(20)
  const counts = { total: 6, blocked: 1, unknown: 0, inProgress: 2, completed: 3, idle: 0 }
  const { body, fill, click, requests } = await reviewDelivery(t, () => ok({ ...reading, counts, commit }))
  await click('Cancel')
  await fill('Read from', 'git')
  await fill('Branch', 'branch-a')
  await click('Review binding')
  await click('Preview source')
  assert.equal(requests[1].request.mapping.rows, 'nodes')
  const result = body.querySelector('[data-wf-source-preview]').textContent
  assert.ok(result.includes(commit))
  assert.match(result, /Full coverage.*6 nodes.*Blocked 1.*In progress 2.*Completed 3.*Not started 0.*T 2/)
  await click('Cancel')
  await fill('Branch', 'branch-b')
  await click('Review binding')
  assert.ok(!body.querySelector('[data-wf-source-preview]'))
  await click('Confirm binding')
  assert.equal('previewPin' in requests[2].request, false)
  assert.equal(requests[2].request.mapping.checkout.branch, 'branch-b')
})

test('Preview calculates completion against all nodes only for nonempty, complete coverage', async t => {
  let counts = { total: 112, unknown: 0, completed: 65, inProgress: 3, blocked: 3, idle: 41 }
  const { body, click } = await reviewDelivery(t, () => ok({ ...reading, counts }), true)
  const result = () => body.querySelector('[data-wf-source-preview]').textContent
  await click('Preview source')
  assert.match(result(), /Completion rate 58\.04%/)
  counts = { ...counts, unknown: 41, idle: 0 }
  await click('Preview source')
  assert.doesNotMatch(result(), /%/)
  counts = { total: 0, unknown: 0, completed: 0, inProgress: 0, blocked: 0, idle: 0 }
  await click('Preview source')
  assert.match(result(), /0 nodes/)
  assert.doesNotMatch(result(), /%|NaN/)
})

test('An in-flight preview blocks writes but can be cancelled without its late result overwriting another review', async t => {
  const pending = Promise.withResolvers()
  const { body, requests, click, fill } = await reviewDelivery(t, () => pending.promise, true)
  await click('Preview source')
  assert.match(body.querySelector('[role=status]')?.textContent ?? '', /Reading source/)
  for (const label of ['Reload sources', 'Preview source', 'Confirm binding']) {
    const button = [...body.querySelectorAll('button')].find(n => n.textContent === label)
    assert.ok(button.disabled, label)
    await act(async () => button.click())
  }
  await click('Cancel')
  assert.ok(requests[1].signal.aborted)
  await fill('Relative path', 'other.yaml')
  await click('Review binding')
  await act(async () => pending.resolve(ok(reading)))
  assert.ok(!body.querySelector('[data-wf-source-preview]'))
  assert.match(body.textContent, /other.yaml/)
  assert.equal(requests.length, 2)
})

test('A failed or malformed re-preview clears earlier counts and prevents unpinned confirmation until retry', async t => {
  let reply = ok(reading)
  const { body, click, requests } = await reviewDelivery(t, () => reply, true)
  await click('Preview source')
  assert.ok(body.querySelector('[data-wf-source-preview]'))
  for (const bad of [{ ok: false, error: 'source changed' }, ok({ ...reading, configuration: 8 }), ok({ ...reading, pin: 'bad' }),
    ok({ ...reading, ruleVersion: 'abc123def456' }), ok({ ...reading, ruleVersion: undefined }),
    ok({ ...reading, counts: { ...reading.counts, completed: 1 } }), ok({ ...reading, commit: 'invalid' })]) {
    reply = bad
    await click('Preview source')
    assert.ok(!body.querySelector('[data-wf-source-preview]'))
    assert.match(body.querySelector('[role=alert]').textContent, /Preview failed/)
    assert.ok([...body.querySelectorAll('button')].find(n => n.textContent === 'Confirm binding').disabled)
  }
  reply = ok({ ...reading, pin: 'b'.repeat(64), revision: 2 })
  await click('Preview source')
  assert.equal(body.querySelector('[role=alert]'), null)
  assert.match(body.textContent, /Observed revision 2/)
  await click('Confirm binding')
  assert.deepEqual(requests.filter(r => r.request.action === 'map').map(r => r.request.previewPin), ['b'.repeat(64)])
})

test('Loss of permission while previewing cannot disclose the reply or keep the confirmation live', async t => {
  const pending = Promise.withResolvers()
  const { body, requests, click, observer, view } = await reviewDelivery(t, () => pending.promise, true)
  await click('Preview source')
  observer.getSnapshot = () => ({ status: 'ready', value: { ...view, policy: { ...view.policy, collaborationEnabled: false } } })
  await act(async () => pending.resolve(ok(reading)))
  assert.match(body.textContent, /permissions changed/)
  assert.doesNotMatch(body.textContent, /112 nodes|Confirm binding|Preview source/)
  assert.equal(requests.length, 2)
})

test('Conversion preview verifies the old revision and carries its upgrade through confirmation', async t => {
  const old = { batch: 'B', source: 'team.yaml', status: 'current', revision: 4, mapping: { mode: 'control', workflowId: 'team' } }
  let revision = 5
  const { click, requests, body } = await mount(t, request => request.action === 'mapped' ? page([old])
    : request.action === 'preview' ? ok({ ...reading, revision }) : { ok: false, error: 'revision-conflict' })
  await click('Prepare conversion to grouped log')
  await click('Review binding')
  await click('Preview source')
  const upgrade = { source: old.source, revision: old.revision }
  assert.deepEqual(requests[1].request.upgrade, upgrade)
  assert.equal('operationId' in requests[1].request, false)
  assert.ok(!body.querySelector('[data-wf-source-preview]'))
  revision = 4
  await click('Preview source')
  await click('Confirm binding')
  assert.deepEqual(requests[3].request.upgrade, upgrade)
  assert.equal(requests[3].request.previewPin, reading.pin)
  assert.match(body.textContent, /Version conflict/)
  assert.equal(requests.length, 4)
})

test('A current legacy reference can switch rules explicitly at the same source revision without an unbind', async t => {
  const source = 'plans/log.yaml'
  const old = { batch: 'A', source, status: 'current', revision: 7, mapping: { workflowId: 'team', mode: 'control' } }
  const { body, requests, field, fill, click } = await mount(t, request => request.action === 'mapped' ? page([old])
    : request.action === 'preview' ? ok({ ...reading, revision: 7, commit: 'a'.repeat(40) }) : { ok: false, error: 'revision-conflict' })
  await click('Prepare conversion to grouped log')
  assert.deepEqual(['Workflow ID', 'Batch', 'Relative path'].map(name => field(name).value), ['team', 'A', source])
  assert.equal(JSON.parse(field('Format JSON').value).projection.node, 'node')
  await fill('Branch', 'topic')
  await fill('Read from', 'git')
  await click('Review binding')
  assert.match(body.querySelector('[role=alert]')?.textContent ?? '', /working tree/i)
  await fill('Read from', 'working-tree')
  await click('Review binding')
  assert.match(body.textContent, /dispatch reference.*grouped log.*revision 7/i)
  await click('Cancel')
  await click('Review binding')
  assert.deepEqual(requests.map(r => r.request.action), ['mapped'])
  assert.ok([...body.querySelectorAll('button')].find(el => el.textContent === 'Confirm binding').disabled)
  await click('Preview source')
  await click('Confirm binding')
  const { mapping, upgrade, action, expectedRevision } = requests[2].request
  assert.deepEqual({ action, upgrade, expectedRevision }, { action: 'map', upgrade: { source, revision: 7 }, expectedRevision: 6 })
  assert.deepEqual(mapping.checkout, { branch: 'topic', read: 'working-tree' })
  assert.equal(mapping.mode, undefined)
  assert.equal(mapping.projection.node, 'node')
  assert.match(body.textContent, /Version conflict/)
  assert.equal(requests.length, 3)
})

test('Legacy dispatch stays branch-free until explicitly converted to a grouped log', async t => {
  const { body, requests, fill, click } = await mount(t)
  await fill('Workflow ID', 'team')
  await fill('Batch', 'Spring')
  await fill('Relative path', 'plan/events.yaml')
  await fill('Branch', 'book/next')
  await fill('Read from', 'working-tree')
  await fill('Format JSON', JSON.stringify({ mode: 'control' }))
  await click('Review binding')
  assert.match(body.querySelector('[role=alert]')?.textContent ?? '', /Legacy dispatch/i)
  assert.equal(requests.length, 1)
})

test('A legacy source stays exclusive and cannot replace an unrelated draft or convert a stale reading', async t => {
  const old = { batch: 'A', source: 'old.yaml', status: 'current', revision: 0, mapping: { workflowId: 'team', mode: 'control' } }
  const { body, field, requests, fill, click } = await mount(t, () => page([old]))
  await fill('Workflow ID', 'other')
  await fill('Batch', 'B')
  await fill('Relative path', 'another.yaml')
  await click('Use grouped log example')
  const conversion = () => [...body.querySelectorAll('button')].find(node => node.textContent === 'Prepare conversion to grouped log')
  assert.ok(conversion().disabled)
  await click('Review binding')
  assert.match(body.querySelector('[role=alert]')?.textContent ?? '', /single source/)
  old.status = 'stale'
  await click('Reload sources')
  assert.equal(conversion(), undefined)
  assert.equal(field('Relative path').value, 'another.yaml')
  assert.deepEqual(requests.map(r => r.request.action), ['mapped', 'mapped'])
})

test('Dispatch reference binds only the selected YAML plan and never submits progress rules', async t => {
  const source = 'plans/team-control.yml'
  const { requests, fill, click, body } = await mount(t, acknowledged({ batch: 'Fall', source, revision: 2, status: 'current' }))
  await fill('Workflow ID', 'project')
  await fill('Batch', 'Fall')
  await fill('Relative path', 'plans/team-control.md')
  await fill('Format JSON', JSON.stringify({ mode: 'control' }))
  await click('Review binding')
  assert.match(body.querySelector('[role=alert]')?.textContent ?? '', /YAML/)
  await fill('Relative path', source)
  await fill('Format JSON', JSON.stringify({ mode: 'control', rows: 'extra' }))
  await click('Review binding')
  assert.match(body.querySelector('[role=alert]')?.textContent ?? '', /Format JSON/)
  await fill('Format JSON', JSON.stringify({ mode: 'control' }))
  await click('Review binding')
  assert.match(body.textContent, /Dispatch reference/)
  assert.doesNotMatch(body.textContent, /Preview source/)
  await click('Confirm binding')
  assert.deepEqual(requests[1].request.mapping, { workflowId: 'project', batch: 'Fall', source, mode: 'control' })
})

test('confirmation identifies a newly bound second batch even when the first page still shows only the first batch', async t => {
  let saved = false
  const { body, fill, click } = await mount(t, request => {
    if (request.action === 'map') {
      saved = true
      return ok({ action: 'map', operationId: request.operationId, appliedRevision: 7, configuration: 7, replayed: false })
    }
    return page([{ batch: 'B01', source: 'a/delivery.md', revision: 1, status: 'current' }], saved ? 7 : 6,
      saved ? { action: 'mapped', offset: 1, version: 'v1' } : null)
  })
  await fill('Workflow ID', 'project')
  await fill('Batch', 'B02')
  await fill('Relative path', 'b/delivery.md')
  await click('Review binding')
  await click('Confirm binding')
  assert.match(body.textContent, /a[/]delivery[.]md/)
  assert.match(body.querySelector('[role=status]')?.textContent ?? '', /Bound.*B02.*b[/]delivery[.]md/)
  assert.match(body.textContent, /Load more sources/)
})

test('分页带原版本，界面区分失效与未绑定，解绑只提交被核对的批次', async t => {
  const next = { action: 'mapped', offset: 1, version: 'v1' }
  let detached = false
  const { body, requests, click } = await mount(t, request => {
    if (request.action === 'unmap') {
      detached = true
      return ok({ action: 'unmap', operationId: request.operationId, appliedRevision: 7, configuration: 7, replayed: false })
    }
    return request.offset || detached ? page([{ batch: 'B02', source: 'b/delivery.md', revision: 9, status: 'stale' }], detached ? 7 : 6)
      : page([{ batch: 'B01', source: 'a/delivery.md', revision: null, status: 'unavailable' }], 6, next)
  }, 'zh')
  assert.match(body.textContent, /无法读取/)
  assert.doesNotMatch(body.textContent, /尚未绑定来源|核对绑定/)
  await click('加载更多来源')
  assert.deepEqual(requests[1].request, { ...next, kind: 'delivery' })
  assert.match(body.textContent, /版本冲突/)
  await click('解绑')
  assert.doesNotMatch(body.textContent, /预览原件/)
  assert.equal(requests.length, 2)
  assert.ok(body.textContent.includes('a/delivery.md'))
  await click('确认解绑')
  const { request } = requests[2]
  assert.deepEqual(request, { action: 'unmap', kind: 'delivery', batch: 'B01', operationId: request.operationId, expectedRevision: 6 })
  assert.match(body.textContent, /已解绑/)
  assert.equal(body.querySelector('[role=alert]'), null)
  assert.match(body.textContent, /B02/)
})

test('Decision collection handoff keeps the observed revision distinct from configuration and confirms both directories', async t => {
  const { body, field, requests, fill, click } = await mount(t, acknowledged({ workflowId: 'reports',
    source: '.agents/worktrees/next/questions', revision: 42, collectionId: 'intake', status: 'current' }))
  await fill('Document type', 'collection')
  await fill('Workflow ID', 'reports')
  await fill('Relative path', '.agents/worktrees/next/questions')
  await fill('Collection ID', 'intake')
  await fill('Checked-out branch', 'handoff/next')
  await fill('Format JSON', JSON.stringify({ collection: { layout: 'flat', prefix: 'CASE', extension: 'yml' }, fields: { id: 'issue' } }))
  await act(async () => field('Transfer collection').click())
  await fill('Previous directory', 'reports/old')
  await fill('Previous collection revision', '42')
  await click('Review binding')
  assert.ok(body.textContent.includes('reports/old'))
  assert.ok(body.textContent.includes('handoff/next'))
  assert.doesNotMatch(body.textContent, /Preview source/)
  await click('Confirm binding')
  const { request } = requests[2]
  assert.match(body.textContent, /Collection intake · Observed revision 42/)
  assert.deepEqual(request, { action: 'map', kind: 'decisions', expectedRevision: 6, operationId: request.operationId,
    handoff: { source: 'reports/old', revision: 42 }, mapping: { workflowId: 'reports', source: '.agents/worktrees/next/questions',
      collection: { id: 'intake', branch: 'handoff/next', layout: 'flat', prefix: 'CASE', extension: 'yml' }, fields: { id: 'issue' } },
  })
})

test('Templates cannot set locations, branch, identity, actions or executable fields; user fields remain separate', async t => {
  const { body, fill, click, field, requests } = await mount(t)
  await fill('Document type', 'collection')
  await fill('Relative path', 'plans/questions')
  await fill('Collection ID', 'review')
  await fill('Checked-out branch', 'main')
  await fill('Workflow ID', 'work')
  for (const template of [{ source: 'different' }, { branch: 'next' }, { collection: { branch: 'next' } }, { collection: { id: 'other' } },
    { workflowId: 'different' }, { handoff: { source: 'different' } }, { action: 'unmap' }, { fields: { id: { source: 'nested' } } }, { script: 'run()' }]) {
    await fill('Format JSON', JSON.stringify(template))
    await click('Review binding')
    assert.ok(body.querySelector('[role=alert]')?.textContent.includes('Format JSON'), JSON.stringify(template))
    assert.equal(field('Checked-out branch').value, 'main')
    assert.equal(field('Relative path').value, 'plans/questions')
  }
  assert.equal(requests.length, 2)
})

test('Conflicting decision writes do not retry or overwrite; reload keeps the draft but requires a fresh review', async t => {
  let changed = false
  const { body, field, fill, click, requests } = await mount(t, request => {
    if (request.action === 'mapped') return page([], changed ? 8 : 6)
    changed = true
    return { ok: false, error: { code: 'revision-conflict', message: 'configuration changed' } }
  })
  await fill('Document type', 'decisions')
  await fill('Workflow ID', 'pilot')
  await fill('Relative path', 'docs/queue.md')
  await fill('Format JSON', JSON.stringify({ section: 'decisions', fields: { id: 'issue' } }))
  await click('Review binding')
  await click('Confirm binding')
  assert.match(body.textContent, /[Cc]onflict/)
  assert.doesNotMatch(body.textContent, /Confirm binding|Review binding/)
  assert.equal(requests.length, 3)
  await click('Reload sources')
  assert.equal(field('Relative path').value, 'docs/queue.md')
  assert.doesNotMatch(body.textContent, /Confirm binding/)
  await click('Review binding')
  await click('Confirm binding')
  const { request } = requests[4]
  assert.notEqual(request.operationId, requests[2].request.operationId)
  assert.deepEqual(request, { action: 'map', kind: 'decisions', expectedRevision: 8, operationId: request.operationId,
    mapping: { workflowId: 'pilot', source: 'docs/queue.md', section: 'decisions', fields: { id: 'issue' } } })
})

test('A late source page from a previous main session cannot expose its paths or controls after a switch', async t => {
  const old = Promise.withResolvers()
  let first = true
  const { body, render, requests } = await mount(t, () => {
    if (!first) return page()
    first = false
    return old.promise
  })
  const view = session('other')
  await render({ view, observer: { sessionId: 'other', getSnapshot: () => ({ status: 'ready', value: view }) } })
  assert.ok(requests[0].signal.aborted)
  await act(async () => old.resolve(page([{ batch: 'B01', source: 'old/delivery.md', revision: 1, status: 'current' }])))
  assert.equal(body.textContent.includes('old/delivery.md'), false)
  assert.equal([...body.querySelectorAll('button')].some(item => item.textContent === 'Unbind'), false)
  assert.equal(requests.at(-1).sessionId, 'other')
})

test('When the user loses access during review, even an already rendered confirmation cannot write', async t => {
  const { body, fill, click, requests, observer, view, render } = await mount(t)
  await fill('Workflow ID', 'project')
  await fill('Batch', 'B07')
  await fill('Relative path', 'docs/delivery.md')
  await click('Review binding')
  const revoked = { ...view, policy: { ...view.policy, tools: { window: true, record: false } } }
  observer.getSnapshot = () => ({ status: 'ready', value: revoked })
  await click('Confirm binding')
  assert.equal(requests.length, 1)
  assert.doesNotMatch(body.textContent, /Confirm binding/)
  await render({ view: revoked })
  assert.match(body.textContent, /Access/)
})

test('Only explicit workspace-relative sources can reach confirmation, including the old directory on handoff', async t => {
  const { body, fill, click, requests, field } = await mount(t)
  await fill('Workflow ID', 'pilot')
  await fill('Batch', 'B01')
  for (const path of ['/etc/delivery.md', '../delivery.md', 'docs/other.txt', 'private/.tree/delivery.md', 'docs/../p.yml']) {
    await fill('Relative path', path)
    await click('Review binding')
    assert.match(body.querySelector('[role=alert]')?.textContent ?? '', /[.]md/)
  }
  await fill('Document type', 'collection')
  await fill('Workflow ID', 'pilot')
  await fill('Relative path', 'new')
  await fill('Collection ID', 'questions')
  await fill('Checked-out branch', 'main')
  await act(async () => field('Transfer collection').click())
  await fill('Previous directory', '/outside')
  await fill('Previous collection revision', '2')
  await click('Review binding')
  assert.match(body.querySelector('[role=alert]')?.textContent ?? '', /directory/)
  assert.equal(requests.length, 2)
})

test('A changed decision cut with no observed revision can be detached and explicitly rebound to a different file', async t => {
  let detached = false, rebound = false
  const { requests, body, fill, click } = await mount(t, request => {
    if (request.action === 'mapped' && rebound) return page([{ workflowId: 'pilot', source: 'docs/new.yaml', revision: 1, status: 'current' }], 8)
    if (request.action === 'mapped') return request.kind === 'delivery' || detached ? page([], 7)
      : page([{ workflowId: 'pilot', source: 'docs/old.md', status: 'stale', revision: null }])
    if (request.action === 'unmap') detached = true
    if (request.action === 'map') rebound = true
    return ok({ action: request.action, operationId: request.operationId, appliedRevision: request.expectedRevision + 1, configuration: request.expectedRevision + 1, replayed: false })
  })
  await fill('Document type', 'decisions')
  assert.match(body.textContent, /Version conflict/)
  await click('Unbind')
  await click('Confirm unbind')
  assert.deepEqual(requests[2].request, { action: 'unmap', kind: 'decisions', workflowId: 'pilot', expectedRevision: 6, operationId: requests[2].request.operationId })
  await fill('Workflow ID', 'pilot')
  await fill('Relative path', 'docs/new.yaml')
  await click('Review binding')
  await click('Confirm binding')
  assert.ok(body.textContent.includes('docs/new.yaml'))
  assert.deepEqual(requests[4].request, { action: 'map', kind: 'decisions', expectedRevision: 7, operationId: requests[4].request.operationId,
    mapping: { workflowId: 'pilot', source: 'docs/new.yaml' } })
})

test('Two source versions never combine into an editable mapping list', async t => {
  const { body, click } = await mount(t, req => req.offset ? ok({ configuration: 6, version: 'v2', next: null,
    sources: [{ batch: 'B02', source: 'b/delivery.md', revision: 7, status: 'current' }] })
    : page([{ batch: 'B01', source: 'a/delivery.md', revision: 5, status: 'current' }], 6, { action: 'mapped', offset: 1, version: 'v1' }))
  await click('Load more sources')
  assert.match(body.textContent, /Not confirmed/)
  assert.doesNotMatch(body.textContent, /delivery[.]md|Review binding|Unbind|No sources bound/)
})

test('No user mapping reads for Team, child or agent principals and hidden settings pages', async t => {
  const main = session('root')
  const { render, requests, observer, body } = await mount(t, () => page(), 'en', { ...main, team: { role: 'lead' } })
  for (const view of [{ ...main, caller: { kind: 'agent', sessionId: 'root', principalId: 'root' } },
    { ...main, instance: { ...main.instance, ownerSessionId: 'parent' } },
    { ...main, records: { scope: { kind: 'assigned' } } }]) {
    observer.getSnapshot = () => ({ status: 'ready', value: view })
    await render({ view })
    assert.match(body.textContent, /ordinary main session/)
  }
  observer.getSnapshot = () => ({ status: 'ready', value: main })
  await render({ view: main, active: false })
  assert.equal(requests.length, 0)
  await render({ view: main, active: true })
  assert.equal(requests.length, 1)
})

test('An acknowledged write followed by a failed reread remains distinguishable from an unconfirmed write', async t => {
  let saved = false
  const { body, fill, click, requests } = await mount(t, request => {
    if (request.action === 'mapped') return saved ? { ok: false, error: { message: 'offline' } } : page()
    saved = true
    return ok({ action: request.action, operationId: request.operationId, appliedRevision: 7, configuration: 7, replayed: false })
  })
  await fill('Workflow ID', 'project')
  await fill('Batch', 'B07')
  await fill('Relative path', 'plans/delivery.md')
  await click('Review binding')
  await click('Confirm binding')
  assert.match(body.textContent, /Bound/)
  assert.match(body.textContent, /Current sources unknown/)
  assert.doesNotMatch(body.textContent, /No sources bound|Not confirmed/)
  assert.equal(requests.filter(item => item.request.action === 'map').length, 1)
})
