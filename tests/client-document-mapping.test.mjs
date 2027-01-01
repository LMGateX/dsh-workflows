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
