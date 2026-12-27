import assert from 'node:assert/strict'
import { after, test } from 'node:test'

const hostRoot = process.env.DSH_RECOVERY_HOST_ROOT ?? process.env.DSH_CONTROLS_HOST_ROOT
if (!hostRoot && process.env.DSH_RECOVERY_NATIVE_REQUIRED === '1') throw new Error('Native input progress requires an explicit DSH host')
const { React, activation, mount, snapshot, summary, ok, window, closeFixture } = hostRoot ? await import('./fixtures/client-recovery-native.mjs') : {}
if (closeFixture) after(closeFixture)

function progress(view) {
  const small = summary(view)
  return { sessionId: view.sessionId, instance: view.instance, caller: view.caller, policy: small.policy,
    policyGrants: { revision: view.policyGrants.revision }, scope: { kind: 'coordinator' },
    records: { summary: { countingScope: 'instance', totalTickets: 4, totalTaskReferences: 2,
      pendingUserDecisionCount: 1, awaitingImplementationCount: 0 }, workflows: [{ workflowId: 'Fixture flow', lastActivity: 2,
      referenceCount: 2, ticketCount: 4, axes: [{ axisKey: 'stage', label: '阶段', counting: 'exclusive', unreported: 0,
        statuses: [{ statusKey: 'progress', label: '进行中', count: 4 }] }] }], needsRecordCheck: false },
    windows: null, health: [{ scope: 'windows', status: 'unknown', reason: 'fixture-windows-unavailable' }] }
}

test('the native compact dock names T in the active language before expansion', { skip: !hostRoot }, async t => {
  const view = snapshot('native-owner')
  const locale = { resolveText: ({ en }) => en, subscribe: () => () => {}, getSnapshot: () => ({ active: 'en' }) }
  const f = await mount(t, { view, locale, components: [0], readInputProgress: async () => ok(progress(view)) })
  assert.equal(f.container.querySelector('[data-input-entrance="T"]')?.getAttribute('aria-label'), 'View T task occupancy')
})

test('narrow dock folds all progress but keeps the authorized count and an accessible toggle', { skip: !hostRoot }, async t => {
  window.localStorage.clear()
  t.after(() => window.localStorage.clear())
  window.happyDOM.setViewport({ width: 320, height: 640 })
  t.after(() => window.happyDOM.setViewport({ width: 1024, height: 768 }))
  const view = snapshot('native-owner')
  const f = await mount(t, { view, components: [0], readInputProgress: async () => ok(progress(view)) })
  const button = f.container.querySelector('[data-workflows-input-toggle]')
  assert.equal(button?.getAttribute('aria-expanded'), 'false')
  assert.match(button.textContent, /待你裁决 1/)
  assert.doesNotMatch(f.container.textContent, /Fixture flow/)
  button.focus()
  await React.act(async () => button.click())
  assert.equal(button.getAttribute('aria-expanded'), 'true')
  const frame = button.closest('[data-workflows-input-summary]')
  assert.equal(frame.style.display, 'grid')
  assert.equal(frame.style.width, 'calc(100% - 2 * var(--dsh-composer-side-clearance, 16px))')
  assert.equal(frame.style.maxWidth, 'var(--dsh-composer-card-max-width, 952px)')
  assert.equal(frame.style.marginInline, 'auto')
  assert.equal(window.document.activeElement, button)
  assert.equal(button.textContent.includes('Workflows'), false, 'expanded summary needs only the corner icon, not a second title')
  assert.equal(button.getAttribute('aria-label'), '收起 Workflows 摘要')
  assert.match(f.container.textContent, /Fixture flow/)
  await React.act(async () => button.click())
  assert.equal(button.getAttribute('aria-expanded'), 'false')
  assert.equal(f.initial.fullCalls.length, 0)
})

test('wide and narrow dock remember only explicit choices across resize and remount', { skip: !hostRoot }, async t => {
  window.localStorage.clear()
  const resize = width => React.act(async () => window.happyDOM.setViewport({ width, height: 768 }))
  await resize(1024)
  t.after(async () => { await resize(1024); window.localStorage.clear() })
  const view = snapshot('native-owner')
  const f = await mount(t, { view, components: [0], readInputProgress: async () => ok(progress(view)) })
  const toggle = () => f.container.querySelector('[data-workflows-input-toggle]')
  const state = () => toggle().getAttribute('aria-expanded')
  const click = () => React.act(async () => toggle().click())
  assert.equal(state(), 'true')
  assert.equal(window.localStorage.length, 0)
  await resize(390)
  assert.equal(state(), 'false')
  await click()
  await resize(1024)
  assert.equal(state(), 'true')
  await click()
  await resize(320)
  assert.equal(state(), 'true')
  assert.equal(window.localStorage.getItem('dsh-workflows.input-summary.wide'), 'collapsed')
  await resize(1024)
  assert.equal(state(), 'false')
  // Mount wide: Happy DOM initializes the change listener's previous match to false.
  await f.render(f.initial, view.sessionId, [])
  await f.render()
  assert.equal(state(), 'false')
  await resize(390)
  assert.equal(state(), 'true')
  assert.deepEqual(Object.values(window.localStorage).sort(), ['collapsed', 'expanded'])
})

test('full dock remains foldable with unavailable storage and restores decision controls', { skip: !hostRoot }, async t => {
  const storage = Object.getOwnPropertyDescriptor(window, 'localStorage')
  Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new Error('storage unavailable') } })
  t.after(() => { if (storage) Object.defineProperty(window, 'localStorage', storage); else delete window.localStorage })
  const f = await mount(t, { view: snapshot('native-owner'), components: [0] })
  const button = f.container.querySelector('[data-workflows-input-toggle]')
  assert.equal(button?.getAttribute('aria-expanded'), 'true')
  await React.act(async () => button.click())
  assert.match(button.textContent, /待你裁决 1/)
  assert.equal(f.container.querySelector('[data-input-entrance]'), null)
  await React.act(async () => button.click())
  await React.act(async () => f.container.querySelector('[data-input-entrance="pending"]').click())
  assert.match(f.container.textContent, /Native fixture decision/)
  await React.act(async () => button.click())
  assert.doesNotMatch(f.container.textContent, /Native fixture decision/)
  await React.act(async () => button.click())
  assert.match(f.container.textContent, /Native fixture decision/)
})

test('folded count follows live summary authority during a blocked progress read and disappears on display OFF', { skip: !hostRoot }, async t => {
  window.localStorage.clear()
  t.after(() => window.localStorage.clear())
  const view = snapshot('native-owner')
  const blocked = Promise.withResolvers()
  const f = await mount(t, { view, components: [0], summaryMode: 'pending', readInputProgress: () => blocked.promise })
  const publish = async (count, visible = true, display = true) => {
    if (view.records.businessRevision > 1) await f.refreshSummary()
    view.records.summary.pendingUserDecisionCount = count
    const value = summary(view)
    value.inputDecisionVisible = visible
    value.policy.display = { ...value.policy.display, inputSummary: display }
    const version = String(view.records.businessRevision++).padStart(64, '0')
    await React.act(async () => f.initial.pendingSummaries.at(-1).resolve(ok({ rows: [{ sessionId: view.sessionId, status: 'current', version, summary: value }] })))
  }
  await publish(1)
  const button = f.container.querySelector('[data-workflows-input-toggle]')
  await React.act(async () => button.click())
  await publish(Number.MAX_SAFE_INTEGER)
  assert.match(button.textContent, /待你裁决 9007199254740991/)
  await publish(2, false)
  assert.doesNotMatch(f.container.textContent, /待你裁决/)
  await publish(3)
  assert.match(button.textContent, /待你裁决 3/)
  await publish(0)
  assert.doesNotMatch(f.container.textContent, /待你裁决/)
  await publish(4, true, false)
  await React.act(async () => blocked.resolve(ok(progress(view))))
  assert.equal(f.container.querySelector('[data-workflows-input-summary]'), null)
  assert.equal(f.initial.fullCalls.length, 0)
})

test('a cancelled old scope cannot trap the next reader in loading or release a physical slot early', { skip: !hostRoot }, async t => {
  const view = snapshot('native-owner'), calls = []
  const f = await mount(t, { view, components: [0], summaryMode: 'pending',
    readInputProgress: (_, signal) => new Promise(resolve => calls.push({ resolve, signal })) })
  const answer = async key => React.act(async () => f.initial.pendingSummaries.at(-1).resolve(ok({ rows: [{
    sessionId: view.sessionId, status: 'current', version: key.repeat(64),
    summary: { ...summary(view), inputDecisionVisible: true, inputProgressScope: key.repeat(64) },
  }] })))
  await answer('a')
  await f.refreshSummary()
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() })
  await answer('b')
  assert.equal(calls[0].signal.aborted, true)
  await React.act(async () => { t.mock.timers.tick(10001) })
  assert.equal(calls.length, 1)
  assert.match(f.container.textContent, /待你裁决 1.*暂不可用/)
  assert.equal(f.initial.fullCalls.length, 0)
  await React.act(async () => calls[0].resolve(ok(progress(view))))
  assert.equal(calls.length, 2)
  assert.doesNotMatch(f.container.textContent, /Fixture flow/)
  await React.act(async () => calls[1].resolve(ok(progress(view))))
  assert.match(f.container.textContent, /Fixture flow/)
})

test('same-scope churn keeps one narrow read, coalesces catch-up and retains warm progress until authority changes', { skip: !hostRoot }, async t => {
  const view = snapshot('native-owner'), calls = []
  const f = await mount(t, { view, components: [0], summaryMode: 'pending',
    readInputProgress: (_, signal) => new Promise(resolve => calls.push({ resolve, signal })) })
  let seq = 0
  const push = async (scope, n) => {
    if (seq) await f.refreshSummary()
    view.records.summary.pendingUserDecisionCount = n
    const value = { ...summary(view), inputDecisionVisible: true, inputProgressScope: scope.repeat(64) }
    const version = String(++seq).padStart(64, '0')
    await React.act(async () => f.initial.pendingSummaries.at(-1).resolve(ok({ rows: [{ sessionId: view.sessionId, status: 'current', version, summary: value }] })))
  }
  await push('a', 0); await push('a', 1); await push('a', 2)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].signal.aborted, false)
  await React.act(async () => calls[0].resolve(ok(progress(view))))
  assert.equal(calls.length, 2, 'one trailing read for two changes')
  assert.match(f.container.textContent, /待你裁决 2.*Fixture flow/)
  await push('a', 0)
  assert.match(f.container.textContent, /Fixture flow/)
  assert(f.container.querySelector('button[aria-label=裁决设置]')?.querySelector('svg'))
  await push('b', 1)
  assert.equal(calls[1].signal.aborted, true)
  assert.doesNotMatch(f.container.textContent, /Fixture flow/)
  assert.match(f.container.textContent, /待你裁决 1/)
  await React.act(async () => calls[1].resolve(ok(progress(view))))
  assert.equal(calls.length, 3)
  assert.doesNotMatch(f.container.textContent, /Fixture flow/)
  await React.act(async () => calls[2].resolve(ok(progress(view))))
  assert.match(f.container.textContent, /Fixture flow/)
  assert.equal(f.initial.fullCalls.length, 0)
})

test('failed progress leaves the authorized decision visible without automatically reading history', { skip: !hostRoot }, async t => {
  const view = snapshot('native-owner')
  const f = await mount(t, { view, components: [0], summaryMode: 'pending', readInputProgress: async () => { throw new Error('unavailable') } })
  await React.act(async () => f.initial.pendingSummaries[0].resolve(ok({ rows: [{ sessionId: view.sessionId, status: 'current',
    version: 'c'.repeat(64), summary: { ...summary(view), inputDecisionVisible: true } }] })))
  assert.match(f.container.textContent, /待你裁决 1/)
  assert.equal(f.initial.fullCalls.length, 0)
  await React.act(async () => f.container.querySelector('[aria-label=查看完整协作摘要]').click())
  assert.equal(f.initial.fullCalls.length, 1)
  await f.render(f.initial, 'other-session')
  assert.doesNotMatch(f.container.textContent, /待你裁决 1/)
})

test('independent decision count follows authorized summary while progress is blocked across versions', { skip: !hostRoot }, async t => {
  const view = snapshot('native-owner'), requests = []
  const f = await mount(t, { view, components: [0], summaryMode: 'pending',
    readInputProgress: () => new Promise(resolve => requests.push(resolve)) })
  const publish = async (n, visible = true, display = true) => {
    if (f.initial.pendingSummaries.length > 0 && view.records.businessRevision > 1) await f.refreshSummary()
    view.records.summary.pendingUserDecisionCount = n
    const value = summary(view)
    value.inputDecisionVisible = visible
    value.policy.display = { ...value.policy.display, inputSummary: display }
    const version = String(view.records.businessRevision++).padStart(64, '0')
    await React.act(async () => f.initial.pendingSummaries.at(-1).resolve(ok({ rows: [{ sessionId: view.sessionId, status: 'current', version, summary: value }] })))
  }
  await publish(0)
  assert.equal(requests.length, 1)
  await publish(1)
  assert.match(f.container.textContent, /待你裁决 1/)
  await publish(2)
  assert.match(f.container.textContent, /待你裁决 2/)
  assert.equal(requests.length, 1, 'no extra physical request')
  await publish(0)
  assert.doesNotMatch(f.container.textContent, /待你裁决/)
  await publish(1, false)
  assert.doesNotMatch(f.container.textContent, /待你裁决/)
  await publish(1)
  await React.act(async () => requests[0](ok(progress(view))))
  assert.equal(requests.length, 2)
  const stale = progress(view); stale.records.summary.pendingUserDecisionCount = 0
  await React.act(async () => requests[1](ok(stale)))
  assert.match(f.container.textContent, /待你裁决 1/)
  await publish(1, false, false)
  assert.doesNotMatch(f.container.textContent, /待你裁决/)
  assert.equal(f.initial.fullCalls.length, 0)
})

test('decision-only compact and full projections hide task, Team and legacy controls across mode changes', { skip: !hostRoot }, async t => {
  const view = snapshot('native-owner')
  view.policy.decisionOnly = true
  const narrow = progress(view)
  narrow.policy.decisionOnly = true; narrow.health = []
  narrow.ownerDecisionPolicy = { status: 'active', expiresAt: null }
  narrow.records.workflows = []
  narrow.records.needsRecordCheck = true
  const f = await mount(t, { view, components: [0], summaryMode: 'pending', readInputProgress: async () => ok(narrow) })
  const authorize = async (token, decisionOnly) => {
    const value = summary(view)
    if (decisionOnly) value.policy.decisionOnly = true
    await React.act(async () => f.initial.pendingSummaries.at(-1).resolve(ok({ rows: [{ sessionId: view.sessionId, status: 'current', version: token.repeat(64), summary: value }] })))
  }
  const noManagement = () => {
    assert.doesNotMatch(f.container.textContent, /任务引用|旧票|Fixture flow|待落实|记录核对|团队成员|关联负责人|在跑/)
    assert.equal(f.container.querySelector('[data-input-entrance="T"], [data-input-entrance="S"], [data-input-entrance="M"], [aria-label="工作流进度"], [aria-label="协作详情导航"]'), null)
  }
  await authorize('a', true)
  assert.match(f.container.textContent, /待你裁决 1.*推荐支持 启用/); noManagement()
  assert.equal(f.initial.fullCalls.length, 0)
  await React.act(async () => f.container.querySelector('[data-input-entrance="pending"]').click())
  assert.match(f.container.textContent, /Native fixture decision/); noManagement()
  await React.act(async () => f.container.querySelector('[aria-label="关闭详情"]').click())
  narrow.records.summary.pendingUserDecisionCount = 0; view.records.summary.pendingUserDecisionCount = 0
  await f.refreshSummary(); await authorize('b', true)
  assert(f.container.querySelector('button[aria-label=裁决设置]')?.querySelector('svg')); noManagement()
  delete view.policy.decisionOnly; delete narrow.policy.decisionOnly
  narrow.health = progress(view).health
  narrow.records.workflows = progress(view).records.workflows
  await f.refreshSummary(); await authorize('c', false)
  assert.match(f.container.textContent, /Fixture flow/)
  assert.ok(f.container.querySelector('[data-input-entrance="T"]'))
})

test('compact S groups both secondary counts without fetching the roster', { skip: !hostRoot }, async t => {
  const view = snapshot('native-owner')
  const T = { used: 0, capacity: 8, available: 8, overcommitted: false, overage: 0, gap: 8 }
  const S = { ...T, used: 6, capacity: 20, available: 14, gap: 14, countKnown: false, depth: { direct: 2, deeper: 3, unknown: 1 } }
  const f = await mount(t, { view, components: [0], readInputProgress: async () => ok({ ...progress(view), windows: { T, S }, health: [] }) })
  const s = f.container.querySelector('[data-input-entrance=S]')
  assert.equal(s?.textContent, 'S 2+3+?1/20')
  assert.deepEqual([...s.querySelectorAll('small')].map(n => n.textContent), ['+3', '+?1'])
  assert.equal(s.title, 'S 6/20 · 直接 2 · 更深 3 · 深度未知 1 · 下界；总数未知')
  assert.match(s.parentElement.textContent, /下界；总数未知/)
  assert.equal(f.initial.fullCalls.length, 0)
})

test('Team v2 compact and expanded views agree, then return to S without stale delivery details', { skip: !hostRoot }, async t => {
  const view = snapshot('native-owner')
  const usage = (used, capacity) => ({ used, capacity, available: capacity - used, overcommitted: false, overage: 0, gap: capacity - used })
  view.windows = { instance: view.instance, scope: { kind: 'coordinator' }, T: usage(2, 3), S: { ...usage(1, 3), countKnown: true, depth: null }, tickets: [], executions: [] }
  view.team = { role: 'lead', used: 2, members: [{ ownerId: 'alpha', name: '甲', taskIds: ['task-1', 'task-2'], omittedTasks: 0 }, { ownerId: 'beta', name: '乙', taskIds: ['task-3'], omittedTasks: 0 }], omittedMembers: 0 }
  const deliveryCounts = { owners: 1, review: 1, waiting: 1, candidates: 0 }
  view.team.delivery = { ...deliveryCounts, omitted: 0, rows: [
    { workflowId: 'flow', localTicketId: 'A', generation: 1, taskId: 'task-1', ownerId: 'alpha', activity: 'helper-running', report: { authorSessionId: 'alpha', value: { state: 'waiting', condition: '独立输入', notifier: '乙', resume: '复验' } } },
    { workflowId: 'flow', localTicketId: 'B', generation: 1, taskId: null, ownerId: null, activity: 'unlinked', report: null },
  ] }
  let current = view
  const f = await mount(t, { view, components: [0, 3], readInputProgress: async () => ok({ ...progress(current), windows: { T: current.windows.T, S: current.windows.S }, health: [],
    ...(current.team === undefined ? {} : { team: { role: 'lead', used: current.team.used, delivery: deliveryCounts } }) }) })
  const composer = f.container.querySelector('textarea'); composer.value = '未发送草稿'; composer.focus()
  const section = () => f.container.querySelector('[aria-label="协作进度摘要"]')
  const member = () => section().querySelector('[data-input-entrance="M"]')
  const detail = () => section().querySelector('[aria-label="团队成员详情"]')
  const count = () => [section().querySelector('[data-input-entrance="T"]').textContent, member().textContent]
  assert.deepEqual(count(), ['T 2/3', '关联负责人 1 · 待核 1 · 等待 1'])
  assert.equal(section().querySelector('[data-input-entrance="S"]'), null)
  await React.act(async () => member().click())
  assert.deepEqual(count(), ['T 2/3', '关联负责人 1 · 待核 1 · 等待 1'])
  const rows = detail().querySelectorAll('[aria-label="逐票交付状态"] li')
  assert.match(detail()?.textContent ?? '', /甲：task-1、task-2/)
  assert.match(rows[0].textContent, /flow \/ A · task-1 · 已核实助手在跑.*负责人报告：等待 独立输入/)
  assert.equal(rows[1].textContent, 'flow / B · 无关联 · 未关联')
  assert.match(detail().querySelector('details > summary').textContent, /S 在跑诊断/)
  const { team: _, ...ordinary } = view
  current = f.initial.view = ordinary
  await f.refresh()
  assert.equal(detail(), null)
  assert.equal(member(), null)
  assert.equal(section().querySelector('[data-input-entrance="S"]')?.textContent, 'S 1/3')
  assert.doesNotMatch(section().textContent, /甲|task-1|逐票交付状态|候选报告/)
  assert.equal(composer.value, '未发送草稿')
  assert.strictEqual(composer.ownerDocument.activeElement, composer)
})

test('mapped reminders keep settings first and put pending before S in compact and full views', { skip: !hostRoot }, async t => {
  const view = snapshot('native-owner')
  const source = { batch: 'Fall', source: 'Fall/delivery.md' }
  const counts = { progress: { inProgress: 1, blocked: 1, completed: 1 }, used: 1, capacity: 8 }
  const rows = ['inProgress', 'blocked', 'completed'].map((status, index) => ({ batch: 'Fall', node: String(index),
    workflowId: 'book', localTicketId: String(index), stage: ['claimed', 'blocked', 'returned'][index], held: index === 0, status }))
  view.deliveryMap = { ...counts, configuration: 1, sources: [{ ...source, status: 'current', revision: 1, readAt: 300 }], rows }
  const deliveryMap = { ...counts, total: 3, sources: [source] }
  const f = await mount(t, { view, components: [0], readInputProgress: async () => ok({ ...progress(view), deliveryMap }) })
  const strip = () => f.container.querySelector('[data-wf-document]')
  const buttons = () => [...strip().querySelectorAll('button')]
  const order = () => assert.deepEqual(buttons().map(b => b.textContent || b.getAttribute('aria-label')),
    ['裁决设置', '交付文档：Fall / delivery.md', '待你裁决 1', 'S 未知', '进行中 1/8', '阻塞 1', '完成 1'])
  order()
  await React.act(async () => buttons()[0].click())
  order()
  assert.match(f.container.textContent, /推荐支持预授权/)
  await React.act(async () => buttons()[2].click())
  order()
  assert.match(f.container.textContent, /Native fixture decision/)
})

test('the document icon opens each bound file in this session’s right sidebar, never another workspace or session', { skip: !hostRoot }, async t => {
  const view = snapshot('native-owner')
  const sources = [{ batch: 'Fall', source: '.agents/worktrees/秋/Fall/delivery.md' }, { batch: 'Winter', source: 'Winter/delivery.md' }]
  const deliveryMap = { sources, used: 0, total: 1, capacity: 8, progress: { completed: 0, inProgress: 0, blocked: 1 } }
  const workspace = { workspaceId: view.instance.controlWorkspaceId, path: '/project #1', sessionIds: [view.sessionId] }
  let mounted = view.sessionId
  const opened = []
  const f = await mount(t, { view, components: [0], readInputProgress: async () => ok({ ...progress(view), deliveryMap }),
    workspaces: { list: { getSnapshot: () => ({ items: [workspace] }) } },
    sidebarRight: { mounted: { getSnapshot: () => mounted }, openResource: (...args) => opened.push(args) } })
  const icon = f.container.querySelector('[data-wf-source]')
  assert.equal(icon?.getAttribute('aria-expanded'), 'false')
  assert.equal(f.container.querySelector('[data-node-status=inProgress]')?.textContent, '进行中 0/8')
  await React.act(async () => icon.click())
  assert.doesNotMatch(f.container.textContent, /阻塞保位/)
  const path = source => [...f.container.querySelectorAll('button')].find(n => n.textContent === source)
  for (const { source } of sources) {
    assert(path(source), 'each source path is actionable')
    await React.act(async () => path(source).click())
  }
  assert.deepEqual(opened, [
    ['dsh-resource://file/session/native-owner//project%20%231/.agents/worktrees/%E7%A7%8B/Fall/delivery.md', { destination: 'sidebar' }],
    ['dsh-resource://file/session/native-owner//project%20%231/Winter/delivery.md', { destination: 'sidebar' }],
  ])
  mounted = 'another-session'
  await React.act(async () => path(sources[0].source).click())
  assert.match(f.container.textContent, /无法打开文档/)
  mounted = view.sessionId; workspace.sessionIds = ['other-owner']
  await React.act(async () => path(sources[1].source).click())
  assert.equal(opened.length, 2)
  assert.equal(f.initial.fullCalls.length, 0)
})

test('the compact dock links only current sources while aggregate progress is unknown', { skip: !hostRoot }, async t => {
  const view = snapshot('native-owner')
  const sources = [{ batch: 'Fall', source: 'Fall/delivery.md', status: 'current' },
    { batch: 'Winter', source: 'Winter/delivery.md', status: 'stale' }]
  const deliveryMap = { sources, used: null, total: null, capacity: 8, progress: null }
  const f = await mount(t, { view, components: [0], readInputProgress: async () => ok({ ...progress(view), deliveryMap }) })
  const icon = f.container.querySelector('[data-wf-source]')
  assert(icon, 'per-document status must survive a partial read')
  await React.act(async () => icon.click())
  assert.match(f.container.textContent, /进度未知/)
  assert.deepEqual([...f.container.querySelectorAll('[data-wf-path]')].map(node => node.textContent), ['Fall/delivery.md'])
  assert.equal(f.initial.fullCalls.length, 0)
})

test('a status opens one full read only on request and cannot show a late block after scope changes', { skip: !hostRoot }, async t => {
  const view = snapshot('native-owner')
  const source = { batch: 'Fall', source: 'Fall/delivery.md' }
  const counts = { progress: { completed: 0, inProgress: 0, blocked: 1 }, used: 1, capacity: 8 }
  view.deliveryMap = { ...counts, configuration: 1, sources: [{ ...source, status: 'current', revision: 2, readAt: 300 }],
    rows: [{ batch: 'Fall', node: 'K', workflowId: 'book', localTicketId: 'K', stage: 'hold', held: true,
      status: 'blocked', owner: 'Pat', title: 'Private title', reason: 'Earlier private reason' }] }
  let compact = { ...progress(view), deliveryMap: { ...counts, total: 1, sources: [source] } }
  const f = await mount(t, { view, components: [0], fullMode: 'pending', readInputProgress: async () => ok(compact) })
  const entry = f.container.querySelector('[data-node-status=blocked]')
  assert.equal(entry?.textContent, '阻塞 1')
  assert.equal(f.initial.fullCalls.length, 0)
  await React.act(async () => entry.click())
  assert.equal(f.initial.fullCalls.length, 1)
  const next = snapshot('native-owner')
  next.policy.configurationRevision++
  next.policy.decisionOnly = true
  compact = progress(next); compact.policy.decisionOnly = true; compact.records.workflows = []; compact.health = []
  f.initial.view = next; f.initial.summaryMode = 'pending'
  await f.refreshSummary()
  const current = summary(next); current.policy.decisionOnly = true
  await React.act(async () => f.initial.pendingSummaries.at(-1).resolve(ok({ rows: [{ sessionId: next.sessionId,
    version: 'b'.repeat(64), status: 'current', summary: current }] })))
  await React.act(async () => f.initial.pending[0].resolve(ok(view)))
  assert.match(f.container.textContent, /待你裁决 1/)
  assert.doesNotMatch(f.container.textContent, /阻塞|Fall|Private title|Earlier private reason/)
  assert.equal(f.container.querySelectorAll('[data-node-status], article, [aria-label=阻塞节点]').length, 0)
})

test('native collapsed progress uses only the bounded current projection; explicit open and close control the full read', { skip: !hostRoot }, async t => {
  const view = snapshot(), calls = []
  const f = await mount(t, { view, components: [0], fullMode: 'pending', readInputProgress: async (id, signal) => {
    calls.push({ id, signal }); return ok(progress(view))
  } })
  const composer = f.container.querySelector('textarea')
  composer.value = 'not sent'; composer.focus()
  const section = () => f.container.querySelector('[aria-label="协作进度摘要"]')
  assert.match(section()?.textContent ?? '', /Fixture flow/)
  assert.match(section().textContent, /任务引用 2/)
  assert.doesNotMatch(section().textContent, /Native fixture decision/)
  assert.equal(calls.length, 1)
  assert.deepEqual(f.initial.fullCalls, [], 'folded input never requests complete history')
  await React.act(async () => section().querySelector('[aria-label="查看待你裁决事项"]').click())
  assert.equal(f.initial.fullCalls.length, 1, 'user disclosure starts the full observation')
  await React.act(async () => f.initial.pending[0].resolve(ok(view)))
  assert.match(f.container.querySelector('[aria-label="待你裁决详情"]')?.textContent ?? '', /Native fixture decision/)
  await React.act(async () => section().querySelector('[aria-label="关闭详情"]').click())
  assert.doesNotMatch(section()?.textContent ?? '', /Native fixture decision/)
  assert.equal(f.initial.fullCalls.length, 1)
  assert.equal(composer.value, 'not sent')
  assert.strictEqual(f.container.querySelector('textarea'), composer)
  assert.strictEqual(composer.ownerDocument.activeElement, composer)
})

for (const recover of ['retry', 'cancel']) test('native explicit opening can ' + recover + ' after a transient full read failure', { skip: !hostRoot }, async t => {
  const view = snapshot(), f = await mount(t, { view, components: [0], fullMode: 'pending', readInputProgress: async () => ok(progress(view)) })
  const section = () => f.container.querySelector('[aria-label="协作进度摘要"]')
  const detail = () => f.container.querySelector('[aria-label="待你裁决详情"]')
  const composer = f.container.querySelector('textarea'); composer.value = 'unsent'; composer.focus()
  await React.act(async () => section().querySelector('[aria-label="查看待你裁决事项"]').click())
  await React.act(async () => f.initial.pending[0].resolve({ ok: false, error: Object.assign(new Error(
    'client api: workflowsControls/readSession failed: transport failure for /api/workflowsControls/readSession: HTTP 503'), { code: 'gateway/internal' }) }))
  assert.match(section()?.textContent ?? '', /正在恢复/)
  assert.equal(detail(), null)
  assert.doesNotMatch(section().textContent, /Native fixture decision|Fixture flow/)
  const action = [...section().querySelectorAll('button')].find(button => button.textContent === (recover === 'retry' ? '重试读取详情' : '取消打开详情'))
  assert.ok(action, 'the explicit pending choice offers an authorized recovery action')
  if (recover === 'retry') {
    await React.act(async () => { action.click(); action.click() })
    assert.equal(f.initial.fullCalls.length, 2, 'double click joins one retry')
    const next = snapshot(); next.records.decisions[0].value.question = 'Fresh after retry'
    await React.act(async () => f.initial.pending[1].resolve(ok(next)))
    assert.match(detail()?.textContent ?? '', /Fresh after retry/)
  } else {
    await React.act(async () => action.click())
    assert.equal(f.initial.fullCalls.length, 1, 'cancellation performs no more full reads')
    assert.match(section()?.textContent ?? '', /Fixture flow/)
    assert.equal(detail(), null)
  }
  assert.strictEqual(f.container.querySelector('textarea'), composer)
  assert.equal(composer.value, 'unsent'); assert.strictEqual(window.document.activeElement, composer)
})

test('input opened from the compact projection survives three verified outages without replaying old detail', { skip: !hostRoot }, async t => {
  const { createRoot } = await import('react-dom/client')
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 0 })
  const current = snapshot(), compactCalls = []
  const app = await activation(current, { readInputProgress: async id => { compactCalls.push(id); return ok(progress(current)) } })
  app.summaryMode = 'pending'
  const box = window.document.createElement('div'); window.document.body.append(box)
  const root = createRoot(box), seat = app.seats[0], sessionId = current.sessionId
  t.after(async () => { await React.act(async () => root.unmount()); await app.dispose(); box.remove(); t.mock.timers.reset() })
  const act = fn => React.act(async () => { fn(); await new Promise(resolve => setImmediate(resolve)) })
  const advance = at => act(() => { t.mock.timers.setTime(at); t.mock.timers.tick(0) })
  const answer = row => act(() => app.pendingSummaries.at(-1).resolve(ok({ rows: [row ?? { sessionId, status: 'current',
    version: app.view.records.businessRevision.toString(16).padStart(64, '0'), summary: summary(app.view) }] })))
  const section = () => box.querySelector('[aria-label="协作进度摘要"]')
  const detail = () => box.querySelector('[aria-label="待你裁决详情"]')
  await act(() => root.render(React.createElement(React.Fragment, null, React.createElement(seat.component, { sessionId, ...seat.inject(sessionId) }), React.createElement('textarea'))))
  const composer = box.querySelector('textarea'); composer.value = 'draft'; composer.focus()
  await advance(0); await answer()
  assert.deepEqual(compactCalls, [sessionId]); assert.equal(app.fullCalls.length, 0)
  await act(() => section().querySelector('[aria-label="查看待你裁决事项"]').click())
  assert.match(detail()?.textContent ?? '', /Native fixture decision/)
  await act(() => detail().querySelector('[data-decision-item] summary').click())
  await act(() => { detail().scrollTop = 87; detail().dispatchEvent(new window.Event('scroll')) })
  for (let i = 1; i <= 3; i++) {
    await advance(i * 10_000 - 5_000); await answer({ sessionId, status: 'unavailable', reason: 'summary-policy-unavailable' })
    assert.equal(section(), null)
    const next = structuredClone(app.view)
    next.records.businessRevision++; next.records.decisions[0].value.question = 'Latest detail ' + i
    app.view = next
    await advance(i * 10_000); await answer()
    assert.match(detail()?.textContent ?? '', new RegExp('Latest detail ' + i))
    assert.equal(detail().querySelector('[data-decision-item]').open, true)
    assert.equal(detail().scrollTop, 87)
    assert.strictEqual(window.document.activeElement, composer)
    assert.equal(composer.value, 'draft')
  }
  assert.deepEqual(compactCalls, [sessionId], 'open details do not add a competing compact poll')
})

test('unavailable compact progress offers only an explicit full read while the input display is authorized', { skip: !hostRoot }, async t => {
  const f = await mount(t, { components: [0], readInputProgress: async () => { throw new Error('fixture narrow budget exceeded') } })
  const full = () => f.container.querySelector('[aria-label="查看完整协作摘要"]')
  assert.equal(f.initial.fullCalls.length, 0, 'errors never automatically fall back to full history')
  assert.ok(full(), 'authorized users can still explicitly request full detail')
  await React.act(async () => full().click())
  assert.equal(f.initial.fullCalls.length, 1)
  assert.ok(f.container.querySelector('[aria-label="查看待你裁决事项"]'))
  const next = structuredClone(f.initial.view); next.caller.principalId = 'new fixture reader'; next.policy.configurationRevision++
  f.initial.view = next; await f.refreshSummary()
  assert.equal(f.initial.fullCalls.length, 1, 'an explicit full read never carries over to a different reader')
  assert.ok(full(), 'the new reader can make their own explicit choice')
  const off = structuredClone(next); off.policy.display.inputSummary = false; off.policy.configurationRevision++
  f.initial.view = off; await f.refreshSummary()
  assert.equal(full(), null, 'OFF exposes no fallback or old reading')
  assert.equal(f.container.querySelector('[aria-label="协作进度摘要"]'), null)
})

for (const code of ['gateway/invocation-unavailable', 'gateway/method-unavailable']) test('a client proxy for a missing narrow Host method falls back: ' + code, { skip: !hostRoot }, async t => {
  let reads = 0
  const f = await mount(t, { components: [0], readInputProgress: async () => { reads++; return { ok: false,
    error: { code, message: 'fixture endpoint unavailable' } } } })
  assert.equal(reads, 1)
  assert.equal(f.initial.fullCalls.length, 1)
  assert.ok(f.container.querySelector('[aria-label="查看待你裁决事项"]'))
})

test('a narrow missing-method reply delivered after its deadline cannot start a full poll', { skip: !hostRoot }, async t => {
  const pending = Promise.withResolvers()
  let wall = Date.now()
  t.mock.method(Date, 'now', () => wall)
  const f = await mount(t, { components: [0], readInputProgress: () => pending.promise })
  assert.equal(f.initial.fullCalls.length, 0)
  wall += 10_100 // The suspended browser has not delivered the timeout callback yet.
  await React.act(async () => pending.resolve({ ok: false, error: { code: 'gateway/invocation-unavailable', message: 'fixture late' } }))
  assert.equal(f.initial.fullCalls.length, 0)
})

test('keyboard focus follows explicit input-detail open and returns to the compact entrance on close', { skip: !hostRoot }, async t => {
  const view = snapshot()
  const f = await mount(t, { view, components: [0], readInputProgress: async () => ok(progress(view)) })
  const entrance = () => f.container.querySelector('[aria-label="查看待你裁决事项"]')
  const controls = entrance().getAttribute('aria-controls')
  assert.ok(controls && window.document.getElementById(controls)?.hidden)
  entrance().focus()
  await React.act(async () => entrance().click())
  const region = f.container.querySelector('[aria-label="待你裁决详情"]')
  assert.equal(region.id, controls)
  assert.strictEqual(window.document.activeElement, region)
  const close = region.querySelector('[aria-label="关闭详情"]')
  close.focus(); await React.act(async () => close.click())
  assert.strictEqual(window.document.activeElement, entrance())
  await React.act(async () => entrance().click())
  const toggle = entrance(); toggle.focus()
  await React.act(async () => toggle.click())
  assert.strictEqual(window.document.activeElement, entrance(), 'same-category keyboard toggle returns to its compact entrance')
})

test('a continuously ready assigned summary fences the prior assignment before the full reply', { skip: !hostRoot }, async t => {
  const view = snapshot()
  const scope = { kind: 'assigned', workflowId: 'Fixture flow', ticketIds: ['A'] }
  view.records.scope = scope; view.records.summary.countingScope = 'assignment'
  const narrow = progress(view); narrow.scope = scope; narrow.records.summary.countingScope = 'assignment'
  const f = await mount(t, { view, components: [0], readInputProgress: async () => ok(narrow) })
  await React.act(async () => f.container.querySelector('[aria-label="查看待你裁决事项"]').click())
  const detail = () => f.container.querySelector('[aria-label="待你裁决详情"]')
  assert.match(detail()?.textContent ?? '', /Native fixture decision/)
  f.initial.mode = 'pending'; f.initial.summaryMode = 'pending'
  const next = structuredClone(view); next.records.scope.ticketIds = ['B']
  next.records.decisions[0].value.question = 'Current B body'
  await f.refreshSummary()
  await React.act(async () => f.initial.pendingSummaries.at(-1).resolve(ok({ rows: [{ sessionId: view.sessionId,
    status: 'current', version: 'b'.repeat(64), summary: summary(next) }] })))
  assert.equal(detail(), null, 'coarse assignment scope is not proof that the old body is still authorized')
  assert.doesNotMatch(f.container.textContent, /Native fixture decision/)
  assert.ok(f.initial.pending.length > 0, 'wait for a full read for the new lightweight cut')
  await React.act(async () => f.initial.pending.at(-1).resolve(ok(next)))
  assert.equal(detail(), null, 'same caller and coarse scope do not revive a different assignment selection')
})
