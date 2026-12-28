import assert from 'node:assert/strict'
import { setImmediate as nextImmediate } from 'node:timers/promises'
import { test } from 'node:test'
import { fixture, mountedFixture, loadSDK, host, sdk, core, caller, operator, actualAgent, signal, deferred, policy } from './fixtures/runtime-host.mjs'
import { executeRegistryTool } from './fixtures/nested-tool.mjs'
const rejectsCode = (promise, code) => assert.rejects(promise, error => error.code === code)

const workflow = { title: 'Cooperation', axes: [] }
const ref = (label = 'Source task') => ({ source: { kind: 'unverified' }, locator: 'fixture', label })

async function ready(t, options = {}) {
  const f = await fixture(t, { initialPolicy: policy(), ...options })
  await f.apply('put-workflow', { value: workflow })
  return f
}
async function nativeChild(f, id = 'new-child', parent = 'root') {
  const child = actualAgent(id, { parent, managed: true, cwd: '/native-original-cwd' })
  await f.created(child)
  return child
}

test('runtime default-off is non-destructive; trusted metadata isolates owners/forks and original workspace', async t => {
  const f = await fixture(t)
  assert.deepEqual(await f.runtime.readPolicy(operator, signal()), { revision: 0, extensionEnabled: false, defaults: {}, workspaceOverrides: {} })
  const root = await f.read(), child = await f.read('old-child'), other = await f.read('other'), fork = await f.read('fork')
  assert.equal(child.instance.instrumentInstanceId, root.instance.instrumentInstanceId)
  assert.equal(child.instance.controlWorkspaceId, 'W')
  assert.notEqual(other.instance.instrumentInstanceId, root.instance.instrumentInstanceId)
  assert.notEqual(fork.instance.instrumentInstanceId, root.instance.instrumentInstanceId)
  assert.deepEqual(child.records.scope, { kind: 'assigned', workflowId: null, ticketIds: [] })
  assert.deepEqual(f.guards, [], 'advisory instruments install no native veto')
  await rejectsCode(f.read('other', caller('root')), 'access-denied')
  await rejectsCode(f.read('root', caller('old-child')), 'access-denied')
  f.ctx.workspaceRegistry.resolveBySession = () => { throw new Error('must retain original WorkspaceId') }
  assert.equal((await f.read()).instance.controlWorkspaceId, 'W')
})

test('actual agent and operator author business updates; old child assignment narrows scope without owner leakage', async t => {
  const f = await ready(t)
  await f.apply('put-task-reference', { localTicketId: 'A', value: ref() })
  await f.apply('put-task-reference', { localTicketId: 'B', value: ref() })
  await f.assign('old-child', 'flow', ['A'])
  await f.apply('put-task-reference', { localTicketId: 'A', value: ref('repair') }, 'old-child')
  const c = await f.read('old-child')
  assert.deepEqual(c.records.scope, { kind: 'assigned', workflowId: 'flow', ticketIds: ['A'] })
  assert.deepEqual(c.records.taskReferences.map(row => row.localTicketId), ['A'])
  assert.deepEqual(c.records.taskReferences[0].history.at(-1).author, caller('old-child'))
  await rejectsCode(f.apply('put-task-reference', { localTicketId: 'B', value: ref('repair') }, 'old-child'), 'access-denied')
  await rejectsCode(f.assign('fork', 'flow', ['A']), 'access-denied')
  await f.apply('put-task-reference', { localTicketId: 'B', value: ref('用户业务判定') }, 'root', operator)
  const root = await f.read()
  assert.deepEqual(root.records.taskReferences.find(row => row.localTicketId === 'B').history.at(-1).author, operator)
  assert.deepEqual((await f.read('other')).records.taskReferences, [])
  await rejectsCode(f.runtime.savePolicy(caller('root'), policy(), 1, signal()), 'access-denied')
})

test('native subagent plus assign: ticketless research shares root S without T accounting and never creates a second child', async t => {
  const f = await fixture(t, { known: true, initialPolicy: policy({ enabled: true, ticketWindowSize: 2, runningSubagentLimit: 2 }) })
  const before = [...f.agents.keys()]
  const first = await nativeChild(f, 'research-child')
  await f.assign(first.id, null, [])
  assert.deepEqual([...f.agents.keys()], [...before, first.id], 'native creation plus assign creates exactly the one child')
  let child = await f.read(first.id)
  assert.deepEqual(child.records.scope, { kind: 'assigned', workflowId: null, ticketIds: [] })
  assert.deepEqual(child.records.workflows, [])
  assert.deepEqual(child.records.taskReferences, [])
  assert.equal(child.windows.T, undefined)
  const second = await nativeChild(f, 'research-grandchild', first.id)
  await f.assign(second.id, null, [], first.id)
  const root = await f.read()
  assert.equal(root.windows.S.used, 2)
  assert.equal(root.windows.T, undefined)
  assert.equal((await f.read(second.id)).instance.instrumentInstanceId, root.instance.instrumentInstanceId)
  await nativeChild(f, 'research-over-reference')
  await f.assign('research-over-reference', null, [])
  assert.equal(f.agents.size, before.length + 3, 'assign never dispatches an additional child')
  assert.equal((await f.read()).windows.S.overcommitted, true)
  assert.equal((await f.read()).worktreeBindings, undefined)
})

test('native subagent plus assign narrows new child permissions without a second child', async t => {
  const f = await ready(t, { known: true })
  await f.apply('put-task-reference', { localTicketId: 'A', value: ref() })
  await f.apply('put-task-reference', { localTicketId: 'B', value: ref() })
  const child = await nativeChild(f)
  const afterNative = [...f.agents.keys()]
  await f.assign(child.id, 'flow', ['A'])
  assert.deepEqual([...f.agents.keys()], afterNative, 'assign reuses the actual direct child')
  const childView = await f.read(child.id)
  assert.deepEqual(childView.records.scope, { kind: 'assigned', workflowId: 'flow', ticketIds: ['A'] })
  assert.deepEqual(childView.records.taskReferences.map(t => t.localTicketId), ['A'])
  await f.apply('put-task-reference', { localTicketId: 'A', value: ref('repair') }, child.id)
  await rejectsCode(f.apply('put-task-reference', { localTicketId: 'B', value: ref('repair') }, child.id), 'access-denied')
})


test('only a disposed resident session releases S; idle/end/business text do not', async t => {
  const f = await ready(t, { known: true })
  for (const id of ['A', 'B', 'C']) await f.apply('put-task-reference', { localTicketId: id, value: ref() })
  const first = await nativeChild(f, 'same-session')
  await f.assign(first.id, 'flow', ['A'])
  await f.event(first, 'agent-status', { status: 'running' })
  await f.event(first, 'agent-status', { status: 'idle' })
  await f.event(first, 'subagent-end', { runId: 'ended', provider: 'spawn', local: true, stopReason: 'completed' })
  let root = await f.read()
  assert.equal(root.windows.S.used, 1, 'Idle, end and business text never release a resident native session')
  await f.apply('put-task-reference', { localTicketId: 'C', value: ref('completed') })
  root = await f.read()
  assert.equal(root.windows.S.used, 1)
  const replacement = await nativeChild(f, first.id)
  await f.assign(replacement.id, 'flow', ['B'])
  assert.notEqual(first, replacement)
  // The host counts the one resident session, not plugin bookkeeping for its runs.
  assert.equal((await f.read()).windows.S.used, 1)
  await f.event(first)
  root = await f.read()
  assert.equal(root.windows.S.used, 1, 'a superseded run of a still-resident session is not a release')
  await f.event(replacement)
  root = await f.read()
  assert.equal(root.windows.S.used, 0)
  assert.equal(root.records.taskReferences.length, 3)
  await nativeChild(f, 'refill')
  await f.assign('refill', 'flow', ['B'])
  assert.equal((await f.read()).windows.S.used, 1)
  assert.equal((await f.read()).windows.S.countKnown, true)
})

test('unmanaged exact native object observations make knowledge unknown while native creation and assign still work', async t => {
  const f = await fixture(t, { known: true, initialPolicy: policy() })
  await f.event(f.agents.get('old-child'), 'agent-status', { status: 'running' })
  let snap = await f.read()
  assert.equal(snap.windows.runtimeKnowledge.known, false)
  assert.equal(snap.windows.runtimeKnowledge.reason, 'unmanaged-native-execution-observed')
  const child = await nativeChild(f)
  await f.assign(child.id, null, [])
  snap = await f.read()
  assert.equal(snap.windows.S.used, 1, 'the host live count remains authoritative')
  assert.equal(snap.windows.runtimeKnowledge.known, false)
})

test('actual installed host runs the native subagent directly; no execute wrapper reserves or duplicates it', async t => {
  const f = await mountedFixture(t)
  assert.deepEqual(await f.mounted.ports.nativeActivity('root'), {
    known: false, reason: 'native-subagent-collaboration-unavailable', liveAgents: [],
  }, 'OFF exposes no collaboration observation even when native Agents are resident')
  await f.saveEnabledFixturePolicy(policy())
  const actual = await f.mounted.ports.nativeActivity('root')
  assert.equal(actual.known, false)
  assert.equal(actual.reason, 'native-subagent-service-unavailable')
  assert(actual.liveAgents.includes(f.root)); assert(actual.liveAgents.includes(f.child))
  const activity = await f.mounted.ports.nativeSubagentActivity('root')
  assert.equal(activity.known, false)
  assert.equal(activity.reason, 'native-subagent-service-unavailable')
  assert.equal(activity.running, 0); assert.equal(activity.total, 0)
  await f.runtime.applyInstrument(caller('root'), 'root', { operationId: 'installed-wf', expectedRevision: 0, action: 'put-workflow', workflowId: 'flow', value: workflow }, signal())
  await f.runtime.applyInstrument(caller('root'), 'root', { operationId: 'installed-tk-A', expectedRevision: 1, action: 'put-task-reference', workflowId: 'flow', localTicketId: 'A', value: ref() }, signal())
  assert.equal(f.ctx.tools.get('workflows_window'), undefined)
  let nativeCalls = 0
  f.ctx.tools.register(sdk.defineTool({ name: 'subagent', description: 'mechanical native', parameters: {},
    output: { schema: { type: 'null' }, render: () => [] }, async execute() { nativeCalls++; return null } }))
  assert.equal((await f.execute('subagent')).isError, false)
  assert.equal(nativeCalls, 1, 'the host tool body ran once')
  assert.equal(f.ctx.tools.get('workflows_execute'), undefined)
  const snap = await f.runtime.readSession(caller('root'), 'root', signal())
  assert.equal(snap.windows.T, undefined)
  assert.equal(snap.windows.runtimeKnowledge.known, false)
})

test('synthetic nested native subagent dispatch is observed once; the next step injects current state', async t => {
  const f = await mountedFixture(t, { futureNativeActivityKnown: true })
  await f.runtime.savePolicy(operator, policy(), 0, signal())
  let parent, nestedParent, created = 0
  f.ctx.tools.register(sdk.defineTool({ name: 'subagent', description: 'mechanical nested native target', parameters: {},
    output: { schema: { type: 'null' }, render: () => [] }, async execute(_, exec) {
      nestedParent = exec.parent
      created += 1
      const child = actualAgent('ptc-native-child', { parent: 'root', managed: true }); child.status = 'running'
      f.agents.set(child.id, child)
      await f.runtime.created(caller(child.id), exec.signal, child)
      return null
    } }))
  f.ctx.tools.register(sdk.defineTool({ name: 'ptc_outer', description: 'mechanical outer tool for a synthetic nested call', parameters: {},
    output: { schema: { type: 'json' }, render: () => [] }, async execute(_, exec) {
      parent = { token: exec.token, host: exec.host }
      return executeRegistryTool(f.ctx, { name: 'subagent', arguments: {}, callId: 'ptc-nested-native',
        rootCallId: exec.rootCallId, parent, agent: exec.agent, signal: exec.signal }, loadSDK)
    } }))
  const result = await f.execute('ptc_outer')
  assert.equal(result.isError, false)
  assert.equal(nestedParent?.token, parent.token, 'the nested call keeps the outer execution token')
  assert.equal(nestedParent.host, parent.host, 'the nested call carries the outer target')
  assert.equal(created, 1, 'one nested native dispatch creates one child')
  const snap = await f.runtime.readSession(caller('root'), 'root', signal())
  assert.equal(snap.windows.S.used, 1)
  assert.equal(f.agents.has('ptc-native-child'), true)
  const injected = [...(result.additionalContexts ?? []), ...(result.value?.additionalContexts ?? [])]
  assert(!injected.some(context => context.source.kind === 'workflows-controls'), 'nested native results never publish owned snapshots')
  const next = await f.ctx.waterfall('agent/pre-step', { agent: f.root, turn: 1, step: 2, signal: signal(), messages: [] }, async () => ({ kind: 'enter', messages: [] }))
  const contexts = next.messages.filter(context => context.source.kind === 'workflows-controls')
  assert.equal(contexts.length, 1)
  assert.match(contexts[0].content[0].text, /ptc-native-child/)
})

test('the native running count reads live Agent status, never catalog residency', async t => {
  const rows = [
    { kind: 'child', id: 'child-running', mode: 'continuable', label: 'one', activity: 'running', hasChildren: false, parentId: 'root', depth: 1 },
    { kind: 'child', id: 'child-idle', mode: 'one-shot', activity: 'running', hasChildren: false, parentId: 'root', depth: 1 },
  ]
  const f = await mountedFixture(t, { configureBeforeMount: ({ ctx, agents }) => {
    // The fixture's own live child is dropped so the listing under test is the only membership
    // source: resident live agents are added by the live index, never by a subtree walk.
    agents.delete('child')
    const running = actualAgent('child-running', { parent: 'root', managed: true }); running.status = 'running'
    const idle = actualAgent('child-idle', { parent: 'root', managed: true }); idle.status = 'idle'
    agents.set(running.id, running); agents.set(idle.id, idle)
    ctx.provide('subagents', { listDescendants: async () => rows })
  } })
  await f.saveEnabledFixturePolicy(policy())
  assert.equal(f.mounted.ports.capabilities.allNativeWakeAdmission, 'supported')
  const activity = () => f.mounted.ports.nativeSubagentActivity('root')
  await activity()
  await nextImmediate()
  // The idle row has catalog activity 'running' (resident) but Agent.status 'idle': not counted.
  assert.deepEqual(await activity(), { known: true, running: 1, total: 2, reason: null, depth: { direct: 1, deeper: 0, unknown: 0, levels: { '1': 1 } } })
  const snap = await f.runtime.readSession(caller('root'), 'root', signal())
  assert.equal(snap.windows.S.used, 1); assert.equal(snap.windows.S.countKnown, true); assert.equal(snap.windows.S.countReason, null)
  assert.equal(snap.health.find(row => row.scope === 'execution-admission').status, 'current')
  assert.equal(snap.capabilities.find(row => row.key === 'allNativeWakeAdmission').status, 'supported')
})

test('a diagnostic row or a rejected listing is a stated lower bound, never a known zero', async t => {
  let listing = async () => [
    { kind: 'child', id: 'readable-running', mode: 'one-shot', activity: 'running', hasChildren: false, parentId: 'root', depth: 1 },
    { kind: 'diagnostic', id: 'unreadable-branch', parentId: 'root', depth: 1, reason: 'corrupt' },
  ]
  const f = await mountedFixture(t, { configureBeforeMount: ({ ctx, agents }) => {
    agents.delete('child')
    const readable = actualAgent('readable-running', { parent: 'root', managed: true }); readable.status = 'running'
    agents.set(readable.id, readable)
    ctx.provide('subagents', { listDescendants: async () => await listing() })
  } })
  await f.saveEnabledFixturePolicy(policy())
  const activity = () => f.mounted.ports.nativeSubagentActivity('root')
  await activity() // Admit the owner and schedule the initial background catalog read.
  await nextImmediate() // The in-memory catalog and authorization fixture can now settle.
  assert.deepEqual(await activity(), { known: false, running: 1, total: 1, reason: 'native-subagent-diagnostic-corrupt', depth: { direct: 1, deeper: 0, unknown: 0, levels: { '1': 1 } } })
  const snap = await f.runtime.readSession(caller('root'), 'root', signal())
  assert.equal(snap.windows.S.used, 1, 'the readable running row is a stated lower bound')
  assert.equal(snap.windows.S.countKnown, false)
  assert.equal(snap.windows.S.countReason, 'native-subagent-diagnostic-corrupt')
  assert.equal(snap.windows.S.available, 1, 'headroom is computed against the stated lower bound, never a fabricated total')
  const health = snap.health.find(row => row.scope === 'execution-admission')
  assert.equal(health.status, 'unsupported'); assert.equal(health.reason, 'native-subagent-diagnostic-corrupt')
  listing = async () => { throw new Error('session query unavailable') }
  // A membership-change node retries the walk; a failed walk keeps the retained readable row as
  // a stated lower bound and never certifies a known total.
  f.ctx.emit('session/event', { id: 'root' }, { type: 'subagent/catalog', data: { childId: 'readable-running' } })
  await nextImmediate()
  assert.deepEqual(await activity(), { known: false, running: 1, total: 1, reason: 'native-subagent-listing-rejected', depth: { direct: 1, deeper: 0, unknown: 0, levels: { '1': 1 } } })
})

test('a host exposing only direct children resolves the resident subtree without recursing', async t => {
  const children = {
    root: [{ id: 'branch-a', createdAt: 0, mode: 'continuable', label: 'branch-a' }],
    'branch-a': [{ id: 'leaf-b', createdAt: 0, mode: 'one-shot' }],
    'leaf-b': [],
  }
  const calls = []
  const listing = async id => {
    calls.push(String(id))
    const rows = children[id]
    if (rows === undefined) throw new Error('unreadable child catalog')
    return rows
  }
  const f = await mountedFixture(t, { configureBeforeMount: ({ ctx, agents }) => {
    agents.delete('child')
    for (const [childId, parent] of [['branch-a', 'root'], ['leaf-b', 'branch-a']]) {
      const running = actualAgent(childId, { parent, managed: true }); running.status = 'running'; agents.set(childId, running)
    }
    ctx.provide('subagents', { listChildren: listing })
  } })
  await f.saveEnabledFixturePolicy(policy())
  // One catalog read for the owner; the deeper resident members come from the live index, whose
  // parent chains already describe them. Reading every descendant's own session log is what made
  // a baseline walk unbounded on a large workspace, so no deeper catalog is consulted.
  assert.deepEqual(await f.mounted.ports.nativeSubagentActivity('root'), { known: true, running: 2, total: 2, reason: null, depth: { direct: 1, deeper: 1, unknown: 0, levels: { '1': 1, '2': 1 } } })
  await nextImmediate()
  assert.deepEqual(calls, ['root'], 'only the owner catalog is read, never a deeper branch')
  // A branch whose own catalog is unreadable can no longer hide a running member: the live index
  // still reports it, and the stated total stays the known resident subtree.
  children['branch-a'] = undefined
  f.ctx.emit('session/event', { id: 'root' }, { type: 'subagent/catalog', data: { childId: 'branch-a' } })
  await nextImmediate()
  assert.deepEqual(await f.mounted.ports.nativeSubagentActivity('root'), { known: true, running: 2, total: 2, reason: null, depth: { direct: 1, deeper: 1, unknown: 0, levels: { '1': 1, '2': 1 } } })
  assert.deepEqual(calls, ['root', 'root'], 'the retry reads the owner catalog again, never the unreadable branch')
  assert.deepEqual(f.sessionReads, [], 'neither catalog walk reads descendant logs')
})

test('fresh pre-step snapshots retain source authors; disabled/hide does not erase obligations', async t => {
  const f = await ready(t, { known: true })
  await f.apply('put-task-reference', { localTicketId: 'A', value: ref() })
  const child = await nativeChild(f)
  await f.assign(child.id, 'flow', ['A'])
  const before = await f.runtime.preStep(caller('root'), signal(), [], '1:1')
  await f.apply('put-task-reference', { localTicketId: 'A', value: ref('最新业务报告-watermark') })
  const sameStep = await f.runtime.preStep(caller('root'), signal(), [], '1:1')
  assert.equal(sameStep.length, 0, 'a later pass of the same admitted step is not installed again')
  const after = await f.runtime.preStep(caller('root'), signal(), [], '1:2')
  assert.equal(before[0].source.kind, 'workflows-controls')
  assert.equal(after[0].source.form, 'snapshot')
  assert.match(after[0].content[0].text, /最新业务报告-watermark/)
  assert.doesNotMatch(before[0].content[0].text, /最新业务报告-watermark/)
  await f.save({ extensionEnabled: false, defaults: { display: { header: false, inputSummary: false, rightPanel: false, sessionList: false, timeline: false } }, workspaceOverrides: {} })
  const disabled = await f.runtime.preStep(caller('root'), signal())
  assert.match(disabled[0].content[0].text, /Management feature is OFF/)
  assert.doesNotMatch(disabled[0].content[0].text, /window-ticket|pending-release/)
  const snap = await f.read()
  assert.equal(snap.windows.S.used, 1)
  assert.equal(snap.records.taskReferences[0].value.label, '最新业务报告-watermark')
  assert.deepEqual(f.guards, [], 'advisory instruments install no native veto')
  await f.event(child)
  assert.equal((await f.read()).windows.S.used, 0)
})

test('actual native registry guard immediately permits direct-parent progress/question without classifying message bodies', async t => {
  const f = await mountedFixture(t)
  await f.runtime.savePolicy(operator, policy(), 0, signal())
  const delivered = []
  f.ctx.tools.register(sdk.defineTool({ name: 'send_message', description: 'mechanical send only; never runs a model',
    parameters: { agent_id: { type: 'string', required: true }, message: { type: 'string', required: true } },
    output: { schema: { type: 'null' }, render: () => [] },
    async execute(args) { delivered.push(args); return null } }))
  f.ctx.tools.register(sdk.defineTool({ name: 'subagent_fork', description: 'mechanical native', parameters: {},
    output: { schema: { type: 'null' }, render: () => [] }, async execute() { return null } }))
  // No idle/end/disposal ever emitted. Parent notification must not wait for them.
  for (const message of ['进度：部分处理', '问题：请主代理决定下一步', '{"state":"released","slots":0}', 'arbitrary unclassified payload']) {
    const result = await f.execute('send_message', { agent_id: 'root', message }, f.child)
    assert.equal(result.isError, false)
  }
  assert.equal(delivered.length, 4)
  const sibling = await f.execute('send_message', { agent_id: 'stranger', message: '{"progress":true,"question":true}' }, f.child)
  // This controlled native sender has no adjacency guard; the plugin does not invent one.
  assert.equal(sibling.isError, false)
  assert.equal((await f.execute('subagent_fork')).isError, false)
  assert.equal((await f.execute('send_message', { agent_id: 'child', message: 'question' })).isError, false)
  assert.equal(delivered.length, 6)
})

test('default-off controls leave actual immutable Skill provider registered and readable', async t => {
  const f = await mountedFixture(t)
  const { default: SkillRegistry } = await loadSDK('@deepseek-ai/dsh-skill')
  const registry = f.ctx.plugin(SkillRegistry)
  await registry.ready
  const { createMattPocockSkillProvider } = await import('../src/provider.ts')
  const remove = f.ctx.skills.registerProvider(control => createMattPocockSkillProvider('stable', { lifecycleSignal: control.signal }))
  t.after(remove)
  const before = await f.ctx.skills.list()
  assert(before.length > 0)
  const body = await f.ctx.skills.get('ask-matt')
  assert.match(body.content, /Ask Matt/)
  await f.runtime.savePolicy(operator, { extensionEnabled: false, defaults: {}, workspaceOverrides: {} }, 0, signal())
  assert.deepEqual(await f.ctx.skills.list(), before)
  assert.equal((await f.ctx.skills.get('ask-matt')).content, body.content)
})

test('T-only configured capacity remains usable with S unset and does not invent an S limit', async t => {
  const f = await fixture(t, { known: true, initialPolicy: policy({ enabled: true, ticketWindowSize: 1 }) })
  await f.apply('put-workflow', { value: workflow })
  await f.apply('put-task-reference', { localTicketId: 'A', value: ref() })
  const snap = await f.read()
  assert.equal(snap.policy.windows.ticketWindowSize, 1)
  assert.equal(snap.windows.T, undefined)
  assert.equal(snap.windows.S.capacity, null)
  const child = await nativeChild(f)
  await f.assign(child.id, null, [])
  assert.equal((await f.read()).windows.S.used, 1)
})

test('S-only configured capacity permits ticketless native work with T unset and does not fabricate a ticket', async t => {
  const f = await fixture(t, { known: true, initialPolicy: policy({ enabled: true, runningSubagentLimit: 1 }) })
  const child = await nativeChild(f)
  await f.assign(child.id, null, [])
  const snap = await f.read()
  assert.equal(snap.windows.S.used, 1); assert.equal(snap.windows.S.capacity, 1)
  assert.equal(snap.policy.windows.ticketWindowSize, null)
  assert.equal(snap.windows.T, undefined)
  await f.apply('put-workflow', { value: workflow })
  await f.apply('put-task-reference', { localTicketId: 'A', value: ref() })
  assert.equal((await f.read()).policy.windows.ticketWindowSize, null)
})

test('assignment grant must recheck the direct parent permission after a queued assignment revocation', async t => {
  const f = await ready(t)
  for (const localTicketId of ['A', 'B']) await f.apply('put-task-reference', { localTicketId, value: ref() })
  await f.assign('old-child', 'flow', ['A'])
  const grandchild = actualAgent('old-grandchild', { parent: 'old-child', managed: true })
  await f.created(grandchild)
  const runtimeStorage = f.units.get('runtime_bindings')
  const entered = deferred(), permit = deferred(), preparedTarget = deferred()
  const realCas = runtimeStorage.compareAndSwap.bind(runtimeStorage)
  const realFacts = f.ports.sessionFacts.bind(f.ports)
  t.after(() => permit.resolve())
  runtimeStorage.compareAndSwap = async (revision, next) => {
    if (next.assignments.find(row => row.sessionId === 'old-child')?.ticketIds[0] === 'B') { entered.resolve(); await permit.promise }
    return realCas(revision, next)
  }
  const revoke = f.assign('old-child', 'flow', ['B'])
  await entered.promise
  f.ports.sessionFacts = async (...args) => { const value = await realFacts(...args); if (args[0] === grandchild.id) preparedTarget.resolve(); return value }
  const delegate = f.assign(grandchild.id, 'flow', ['A'], 'old-child')
  const result = delegate.then(value => ({ value }), error => ({ error }))
  await preparedTarget.promise
  // Drain promise-only preparation; no wall-clock sleeps or polling a job.
  await new Promise(setImmediate)
  permit.resolve(); await revoke
  const outcome = await result
  assert.equal(outcome.error?.code, 'access-denied', 'queued revocation must not leave an A grant after parent scope becomes B')
})

test('unknown pre-descriptor observations never install advisory native guards', async t => {
  const f = await fixture(t)
  const pending = actualAgent('pre-descriptor-child', { parent: 'root', managed: true })
  pending.session.ownEvents = () => []
  f.agents.set(pending.id, pending)
  await f.save(policy())
  assert.deepEqual(f.guards, [])
  await f.save({ extensionEnabled: false, defaults: {}, workspaceOverrides: {} })
  assert.deepEqual(f.guards, [])
})

const retainedIdentity = { repositoryPath: '/fixture/repo', root: '/fixture', path: '/fixture/tree',
  gitCommonDir: '/fixture/repo/.git', gitCommonDirIdentity: 'fixture-common', gitDir: '/fixture/repo/.git/worktrees/tree',
  gitDirIdentity: 'fixture-private', pathIdentity: 'fixture-tree', rootIdentity: 'fixture-root',
  branchRef: 'refs/heads/tree', branchOwned: true, ownership: 'owned', baseOid: 'a'.repeat(40) }

test('cold reads leave retained tree metadata untouched and neither publish nor probe it', async t => {
  const f = await fixture(t, { initialPolicy: policy(undefined, { binding: { enabled: true }, lifecycle: { enabled: true } }) })
  const root = await f.read()
  await f.resourceStorage.compareAndSwap(0, core.parseResourceDocument({ schemaVersion: 1, revision: 1, leases: [], resources: [{
    resourceId: 'retained-tree', controlWorkspaceId: 'W', ownerInstanceId: root.instance.instrumentInstanceId,
    identity: retainedIdentity, status: 'retained', business: { status: '待补修；不是物理空闲' }, businessAuthorId: 'agent:root',
    references: [{ bindingId: 'historical-binding', instrumentInstanceId: root.instance.instrumentInstanceId,
      sessionId: 'old-child', state: 'cold', reusable: true, entryOpen: true }],
    retireRequest: null, entrancesClosed: false, nativeColdResumeClosed: false, diagnostic: null,
  }] }))
  f.cold.set('root', f.agents.get('root')); f.agents.delete('root')
  const before = await f.resourceStorage.read()
  const cold = await f.read('root', operator)
  assert.doesNotMatch(JSON.stringify(cold), /retained-tree|historical-binding|待补修|fixture-private/)
  assert.equal(f.gitCalls.length, 0)
  assert.equal(f.agents.has('root'), false)
  assert.equal(f.observations.filter(id => id === 'root').length, f.observations.filter(id => id === 'released:root').length)
  assert.deepEqual(await f.resourceStorage.read(), before)
})

test('retired runtime actions cannot expose or mutate resource metadata', async t => {
  const f = await ready(t)
  for (const method of ['resourceAction', 'worktreeAction', 'applyTicketWindow']) assert.equal(f.runtime[method], undefined, method)
  assert.equal(f.gitCalls.length, 0)
  assert.equal(await f.resourceStorage.read(), undefined)
})

test('public read of never-registered cold root does not silently create an instrument instance', async t => {
  const f = await fixture(t)
  f.cold.set('unseen-owner', actualAgent('unseen-owner'))
  const before = await f.controlsStorage.read()
  await rejectsCode(f.read('unseen-owner', operator), 'unknown-session')
  assert.deepEqual(await f.controlsStorage.read(), before)
  assert.equal(f.agents.has('unseen-owner'), false)
})

test('bounded snapshot representation degrades to sourced short unknown rather than rejecting accepted business input', async t => {
  const f = await ready(t)
  await f.apply('put-task-reference', { localTicketId: 'A', value: ref('fresh business is still retained') })
  const actualMake = f.ports.makeSnapshotMessage
  const attempted = []
  // Small boundary injection exercises the exact actual Host source formatter,
  // without hundreds of large business fixture records or a fabricated renderer.
  f.ports.makeSnapshotMessage = text => {
    attempted.push(text)
    if (text.length > 512) throw new core.ControlsError('invalid-input', 'controlled representation bound')
    return actualMake(text)
  }
  for (const messages of [await f.runtime.preStep(caller('root'), signal())]) {
    assert.equal(messages.length, 1)
    assert.equal(messages[0].source.kind, 'workflows-controls')
    assert.match(messages[0].content[0].text, /Current detail is unknown/)
    assert.match(messages[0].content[0].text, /Accepted business input is retained/)
    assert(messages[0].content[0].text.length <= 512)
  }
  const nextStep = await f.runtime.preStep(caller('root'), signal())
  assert.equal(nextStep.length, 1, 'formatting failure and unconfirmed delivery never consume the baseline')
  assert.match(nextStep[0].content[0].text, /Current detail is unknown/)
  assert(attempted.some(text => text.length > 512))
  assert.equal((await f.read()).records.taskReferences[0].value.label, 'fresh business is still retained')
})

test('public snapshot policy and window configuration reflect the same committed Host policy revision', async t => {
  const f = await fixture(t, { known: true, initialPolicy: policy() })
  await f.save(policy({ enabled: true, ticketWindowSize: 3, runningSubagentLimit: 1 }))
  const snap = await f.read()
  assert.equal(snap.policy.configurationRevision, 2)
  assert.equal(snap.windows.configurationRevision, 2)
  assert.equal(snap.policy.windows.ticketWindowSize, 3)
  assert.equal(snap.windows.T, undefined)
  assert.equal(snap.windows.S.capacity, 1)
  assert.deepEqual(f.guards, [], 'policy changes do not install native vetoes')
})

test('oversized source snapshot produces bounded locators while preserving full current detail', async t => {
  const f = await ready(t)
  await f.apply('put-task-reference', { localTicketId: 'large-source-detail', value: ref('q'.repeat(65536)) })
  const messages = await f.runtime.preStep(caller('root'), signal())
  assert.equal(messages.length, 1)
  assert(messages[0].content[0].text.length < 24000)
  const facts = JSON.parse(messages[0].content[0].text.split('Current runtime facts (null means unavailable/unknown, not zero):\n')[1])
  const locator = facts.records.taskReferences.query
  assert.deepEqual(locator, { tool: 'workflows_record', action: 'read', query: { kind: 'task-reference', limit: 20 } })
  const { createModelTools } = await import('../src/model-tools.ts')
  const page = await createModelTools(f.runtime).current(caller('root'), locator.query, signal())
  assert.deepEqual(page.rows.map(row => row.recordId), [JSON.stringify(['flow', 'large-source-detail'])])
  assert.equal(typeof page.rows[0].detail.locator, 'string')
  assert.equal(messages[0].source.kind, 'workflows-controls')
  assert(f.runtime.context(caller('root')).length < 512)
  const retained = await f.read()
  assert.equal(retained.records.taskReferences[0].value.label, 'q'.repeat(65536))
})

test('late identity read from an older policy revision cannot overwrite a newly enabled native guard cache', async t => {
  const f = await fixture(t)
  const captured = deferred(), permit = deferred()
  const realRead = f.controlsStorage.read.bind(f.controlsStorage)
  const realVerify = f.ports.authority.verifyWorkspace.bind(f.ports.authority)
  let nextRead = false, armed = true
  f.ports.authority.verifyWorkspace = async (...args) => {
    const verified = await realVerify(...args)
    if (armed) { armed = false; nextRead = true }
    return verified
  }
  f.controlsStorage.read = async () => {
    const old = await realRead()
    if (nextRead) { nextRead = false; captured.resolve(); await permit.promise }
    return old
  }
  const prepared = f.runtime.created(caller('root'), signal(), f.agents.get('root'))
  await captured.promise
  try { await f.runtime.savePolicy(operator, policy(), 0, signal()) }
  finally { permit.resolve() }
  await prepared
  assert.deepEqual(f.guards, [], 'policy changes do not install native vetoes')
})

test('native child-to-parent send_message runs once at full advisory S and never creates another child', async t => {
  const f = await mountedFixture(t, { futureNativeActivityKnown: true })
  await f.runtime.savePolicy(operator, policy({ enabled: true, ticketWindowSize: 1, runningSubagentLimit: 1 }), 0, signal())
  const worker = actualAgent('managed-notifier', { parent: 'root', managed: true }); worker.status = 'running'
  f.agents.set(worker.id, worker)
  await f.runtime.created(caller(worker.id), signal(), worker)
  const before = await f.runtime.readSession(caller('root'), 'root', signal())
  assert.equal(before.windows.S.used, 1); assert.equal(before.windows.S.available, 0)
  assert.deepEqual(before.windows.executions, [], 'the native-only path writes no managed execution lease')
  const nativeContext = sdk.createUserMessage({ content: [{ type: 'text', text: 'ordinary native parent context' }], source: { kind: 'user' } })
  let delivered = 0, permissionChecks = 0
  f.ctx.tools.guard(exec => {
    if (exec.name === 'send_message') { permissionChecks++; assert.equal(exec.agent, worker) }
  })
  f.ctx.tools.register(sdk.defineTool({ name: 'send_message', description: 'native parent notification fixture',
    parameters: { agent_id: { type: 'string', required: true }, message: { type: 'string', required: true } },
    output: { schema: { type: 'null' }, render: () => [] }, async execute(args, exec) {
      assert.equal(args.agent_id, 'root'); delivered++
      exec.deferContext(nativeContext); exec.concludeTurn(); return null
    } }))
  const outcome = await f.execute('send_message', { agent_id: 'root', message: 'ordinary progress' }, worker)
  assert.equal(outcome.isError, false)
  assert.equal(outcome.concludesTurn, true)
  assert.deepEqual(outcome.additionalContexts.find(context => context.id === nativeContext.id), nativeContext)
  assert.equal(delivered, 1, 'one native send is exactly one host dispatch')
  assert.equal(permissionChecks, 1)
  const after = await f.runtime.readSession(caller('root'), 'root', signal())
  assert.deepEqual(after.windows.executions, before.windows.executions)
  assert.equal(after.windows.S.used, 1)
  assert.equal(f.agents.get(worker.id), worker)
  assert.equal(f.agents.size, 3, 'sending a message never creates a second child')
})

test('native windows-off send_message keeps original Host semantics without claiming managed resident epoch admission', async t => {
  const f = await mountedFixture(t)
  let sent = 0
  f.ctx.tools.register(sdk.defineTool({ name: 'send_message', description: 'ordinary native sender',
    parameters: { agent_id: { type: 'string', required: true }, message: { type: 'string', required: true } },
    output: { schema: { type: 'null' }, render: () => [] }, async execute() { sent++; return null } }))
  assert.equal((await f.execute('send_message', { agent_id: 'child', message: 'original windows-off continuation' })).isError, false)
  await f.runtime.savePolicy(operator, policy(), 0, signal())
  assert.equal((await f.execute('send_message', { agent_id: 'child', message: 'enabled unmanaged child wake' })).isError, false)
  await f.runtime.savePolicy(operator, { extensionEnabled: false, defaults: {}, workspaceOverrides: {} }, 1, signal())
  assert.equal((await f.execute('send_message', { agent_id: 'child', message: 'off again; native Host owns admission' })).isError, false)
  assert.equal(sent, 3)
})

test('uncertain policy stays silent without altering native messages or settled tool results', async t => {
  const f = await mountedFixture(t)
  await f.runtime.savePolicy(operator, { extensionEnabled: true, defaults: {}, workspaceOverrides: { W: { workspace: { enabled: true } } } }, 0, signal())
  const native = sdk.createUserMessage({ content: [{ type: 'text', text: 'accepted native business input remains original' }], source: { kind: 'user' } })
  const storage = f.mounted.ports.controlsStorage, realRead = storage.read
  storage.read = async () => { throw new core.ControlsError('storage-uncertain', 'controlled uncertain policy storage') }
  t.after(() => { storage.read = realRead })
  const original = { kind: 'enter', messages: [native], startsRequestSeries: true }
  const decision = await f.ctx.waterfall('agent/pre-step', { agent: f.root, messages: [native], turn: 1, step: 1, signal: signal() }, async () => original)
  assert.equal(decision.kind, 'enter')
  assert.equal(decision.startsRequestSeries, true)
  assert.equal(decision.messages[0], native)
  assert.equal(decision.messages[0].id, native.id)
  assert.equal(decision.messages[0].source, native.source)
  assert.equal(decision, original, 'without policy proof the plugin does not append even an unavailable notice')
  assert.equal(decision.messages.length, 1)
  const hidden = await f.execute('workflows_record', { request: { action: 'read' } })
  assert.equal(hidden.isError, true)
  assert.equal(hidden.error.info.code, 'UNKNOWN_TOOL')
  f.ctx.tools.register(sdk.defineTool({ name: 'fault_native', description: 'settled ordinary native result', parameters: {},
    output: { schema: { type: 'json' }, render: () => [{ type: 'text', text: 'unchanged ordinary native output' }] },
    async execute(_, exec) { exec.deferContext(native); exec.concludeTurn(); return { business: 'original settled value' } } }))
  const result = await f.execute('fault_native')
  assert.equal(result.isError, false)
  assert.deepEqual(result.value, { business: 'original settled value' })
  assert.equal(result.concludesTurn, true)
  assert(result.content.some(block => block.text === 'unchanged ordinary native output'))
  assert.deepEqual(result.additionalContexts[0], native)
  assert.equal(result.additionalContexts[0].id, native.id)
  // Fail-closed collaboration leaves only the ordinary tool's own context.
  assert.equal(result.additionalContexts.length, 1)
  assert.equal(result.additionalContexts.some(context => context.source.kind === 'workflows-controls'), false)
})

test('caller cancellation during an uncertain pre-step policy read retains the exact SDK reason', async t => {
  const f = await mountedFixture(t)
  await f.runtime.savePolicy(operator, { extensionEnabled: true, defaults: {}, workspaceOverrides: { W: { workspace: { enabled: true } } } }, 0, signal())
  const storage = f.mounted.ports.controlsStorage, realRead = storage.read
  const entered = deferred(), release = deferred()
  storage.read = async () => {
    entered.resolve()
    await release.promise
    throw new core.ControlsError('storage-uncertain', 'controlled uncertain policy storage')
  }
  t.after(() => { storage.read = realRead })
  const controller = new AbortController(), reason = new Error('exact caller cancellation reason')
  const resolving = f.ctx.waterfall('agent/pre-step', { agent: f.root, messages: [], turn: 1, step: 1, signal: controller.signal }, async () => ({ kind: 'enter', messages: [] }))
  try {
    await Promise.race([entered.promise, resolving.then(() => { assert.fail('pre-step did not read policy') })])
    controller.abort(reason)
  } finally { release.resolve() }
  await assert.rejects(resolving, error => error === reason)
})

test('uncertain window evidence remains explicitly unknown when collaboration policy verifies', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy({ extensionEnabled: true, defaults: {}, workspaceOverrides: { W: { workspace: { enabled: true }, windows: { enabled: true, ticketWindowSize: 2, runningSubagentLimit: 2 } } } })
  const storage = f.mounted.ports.windowStorage, read = storage.read
  storage.read = async () => { throw new core.ControlsError('storage-uncertain', 'controlled uncertain window storage') }
  t.after(() => { storage.read = read })
  const current = await f.execute('workflows_record', { request: { action: 'read' } })
  assert.equal(current.isError, false, current.error?.message)
  assert.equal(current.value.windows, null, 'an admitted workspace does not turn missing facts into empty counts')
  const health = await f.execute('workflows_record', { request: { action: 'read', query: { kind: 'health' } } })
  assert.equal(health.isError, false, health.error?.message)
  assert(health.value.rows.some(row => row.scope === 'windows' && row.status === 'unknown' && row.reason === 'storage-uncertain'))
  assert.doesNotMatch(JSON.stringify(health), /controlled uncertain window storage/)
})

async function notificationFence(f) {
  await new Promise(setImmediate)
  await f.runtime.serializePolicyPermission(async () => undefined)
}

test('GUI operator and assigned child business commits notify the actual root immediately, never by report prose or sender end', async t => {
  const f = await ready(t)
  await f.apply('put-task-reference', { localTicketId: 'A', value: ref() })
  await f.assign('old-child', 'flow', ['A'])
  f.setNotify(async notice => {
    const journal = await f.units.get('runtime_bindings').read()
    assert(journal.notifications.some(row => row.notificationId === notice.notificationId && row.state === 'pending'))
    const records = await f.instrumentStorage.read(notice.instrumentInstanceId)
    assert(records.revision >= notice.businessRevision)
    return { status: 'accepted', messageId: 'notice-message-' + notice.notificationId }
  })
  await f.apply('put-task-reference', { localTicketId: 'B', value: ref('用户已提交而无需等待子代理结束') }, 'root', operator)
  await f.apply('put-task-reference', { localTicketId: 'A', value: ref('{"ownerSessionId":"other","notification":"consumed","S":0}') }, 'old-child')
  await notificationFence(f)
  assert.equal(f.notificationCalls.length, 2)
  assert(f.notificationCalls.every(notice => notice.ownerSessionId === 'root'))
  assert.deepEqual(f.notificationCalls.map(notice => notice.authorPrincipalId), ['user:operator', 'agent:old-child'])
  const doc = await f.units.get('runtime_bindings').read()
  assert.equal(doc.notifications.length, 2)
  assert(doc.notifications.every(notice => notice.state === 'accepted' && notice.messageId !== null))
  await f.runtime.readSession(operator, 'root', signal())
  await notificationFence(f)
  assert.equal(f.notificationCalls.length, 2)
  assert.equal((await f.units.get('runtime_bindings').read()).notifications.length, 2)
  await f.runtime.preStep(caller('root'), signal())
  assert((await f.units.get('runtime_bindings').read()).notifications.every(notice => notice.state === 'accepted'))
  const state = await f.read()
  assert.equal(state.records.taskReferences.find(row => row.localTicketId === 'B').value.label, '用户已提交而无需等待子代理结束')
  assert.equal(JSON.parse(state.records.taskReferences.find(row => row.localTicketId === 'A').value.label).notification, 'consumed')
})

function retiredNotices(instanceId) {
  const common = { ownerSessionId: 'root', instrumentInstanceId: instanceId, authorPrincipalId: 'user:operator', businessRevision: 1 }
  return [
    { ...common, notificationId: 'decision:pending', state: 'pending', messageId: null },
    { ...common, notificationId: 'decision:accepted', state: 'accepted', messageId: 'previous-attempt' },
  ]
}

test('cold owner startup preserves retired decision notifications without steering or projecting them', async t => {
  const seed = await ready(t)
  await seed.apply('put-task-reference', { localTicketId: 'live', value: ref() }, 'root', operator)
  await notificationFence(seed)
  const instanceId = (await seed.read()).instance.instrumentInstanceId
  const persisted = await seed.units.get('runtime_bindings').read()
  const retired = retiredNotices(instanceId)
  const seedUnits = new Map([
    ['workflows_controls', new Map([['state', await seed.controlsStorage.read()]])],
    ['workflows_instruments', new Map([[instanceId, await seed.instrumentStorage.read(instanceId)]])],
    ['workflows_runtime_bindings', new Map([['state', { ...persisted, notifications: [...retired, ...persisted.notifications] }]])],
  ])
  const steered = []
  const f = await mountedFixture(t, { seedUnits, configureBeforeMount({ root }) { root.steer = message => steered.push(message) } })
  await notificationFence(f)
  assert.deepEqual(steered.map(message => message.source.notificationId), [persisted.notifications[0].notificationId])
  await f.runtime.notificationCommitted('root', retired[1].notificationId, retired[1].messageId)
  const view = await f.runtime.readSession(operator, 'root', signal())
  assert.deepEqual(view.health.find(row => row.scope === 'notifications'), { scope: 'notifications', status: 'accepted', reason: 'pending=0, accepted-not-consumed=1' })
  const health = await f.execute('workflows_record', { request: { action: 'read', query: { kind: 'health' } } })
  assert.equal(health.isError, false, health.error?.message)
  assert.ok(health.value.rows.some(row => row.scope === 'notifications' && row.reason === 'pending=0, accepted-not-consumed=1'))
  const history = await f.execute('workflows_history', { request: { action: 'query', query: { kind: 'notification' } } })
  assert.equal(history.isError, false, history.error?.message)
  assert.ok(history.value.rows.some(row => row.recordId === persisted.notifications[0].notificationId))
  assert.doesNotMatch(JSON.stringify(history.value), /decision:(pending|accepted)/)
  assert.deepEqual((await f.runtimeStorage.read()).notifications.slice(0, 2), retired)
})

test('offline owner recovery retries identity notices but leaves legacy decision attempts untouched', async t => {
  const f = await ready(t)
  const owner = f.agents.get('root')
  f.cold.set('root', owner); f.agents.delete('root')
  await f.apply('put-task-reference', { localTicketId: 'offline', value: ref() }, 'root', operator)
  await notificationFence(f)
  const unit = f.units.get('runtime_bindings'), old = await unit.read()
  const retired = retiredNotices(old.notifications[0].instrumentInstanceId)
  assert.equal(await unit.compareAndSwap(old.revision, { ...old, revision: old.revision + 1, notifications: [...retired, ...old.notifications] }), true)
  const before = f.notificationCalls.length
  await f.reopen()
  await notificationFence(f)
  assert.equal(f.notificationCalls.length, before, 'no cold activation')
  f.setNotify(async () => ({ status: 'accepted', messageId: 'current-identity' }))
  await f.created(owner)
  await notificationFence(f)
  assert.deepEqual(f.notificationCalls.slice(before).map(row => row.notificationId), [old.notifications[0].notificationId])
  assert.deepEqual((await unit.read()).notifications, [...retired, { ...old.notifications[0], state: 'accepted', messageId: 'current-identity' }])
})

test('Host refuses retired decision steering even through a direct program call', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const notices = []
  f.root.steer = message => notices.push(message)
  const { instrumentInstanceId } = (await f.runtime.readSession(operator, 'root', signal())).instance
  const input = { notificationId: 'decision:legacy', ownerSessionId: 'root', instrumentInstanceId, businessRevision: 1, authorPrincipalId: 'user:operator' }
  assert.deepEqual(await f.mounted.ports.notifyOwner(input, signal()), { status: 'unavailable', messageId: null })
  assert.deepEqual(notices, [])
  assert.equal((await f.mounted.ports.notifyOwner({ ...input, notificationId: 'native-stop:decision:1' }, signal())).status, 'accepted')
  assert.equal(notices.length, 1)
})

function recoveredNotices() {
  const summary = 'A user decision changed. Review the current answer.'
  const content = [{ type: 'text', text: summary }]
  const notice = notificationId => sdk.createUserMessage({ content, source: { kind: 'workflows-controls-notification', form: 'notice', summary,
    notificationId, ownerSessionId: 'root', instrumentInstanceId: 'old-instance', businessRevision: 1, authorPrincipalId: 'user:operator' } })
  const quote = sdk.createUserMessage({ content, source: { kind: 'user' } })
  const retired = notice('decision:accepted'), stop = notice('native-stop:worker:1')
  return { quote, retired, stop, messages: [retired, quote, stop] }
}

test('owner preStep removes only retired decision notices, not quoted user text or a native stop', async t => {
  const f = await mountedFixture(t)
  await f.saveEnabledFixturePolicy(policy())
  const { quote, retired, stop, messages } = recoveredNotices()
  const result = await f.ctx.waterfall('agent/pre-step', { agent: f.root, messages, turn: 1, step: 1, signal: signal() },
    async () => ({ kind: 'enter', messages }))
  assert.equal(result.kind, 'enter')
  assert.deepEqual(result.messages.filter(message => messages.includes(message)), [quote, stop])
  assert.deepEqual(messages, [retired, quote, stop], 'admission must not rewrite the original input')
})

test('owner compaction does not feed a retired notice back to the model', async t => {
  const f = await mountedFixture(t, { configureBeforeMount({ ctx }) { new sdk.LlmRuntime(ctx, {}) } })
  await f.saveEnabledFixturePolicy(policy())
  const received = []
  f.ctx.llm.registerAdapter(['offline'], new class extends sdk.LlmAdapter {
    async resolveModel(provider, id) { return { provider, id, name: id, toolUpdate: 'in-history' } }
    async *stream(request) { received.push(request.messages); yield { type: 'finish', reason: { kind: 'stop' } } }
  }())
  const { quote, retired, stop, messages } = recoveredNotices()
  await Array.fromAsync(f.ctx.llm.stream({ provider: 'offline', model: 'offline', purpose: 'compaction', sessionId: f.root.id, messages }))
  assert.deepEqual(received, [[quote, stop]])
  assert.deepEqual(messages, [retired, quote, stop])
})

test('offline owner notifications persist pending across actual source-memory reopen and retry on live owner created', async t => {
  const f = await ready(t)
  const owner = f.agents.get('root')
  f.cold.set('root', owner); f.agents.delete('root')
  f.setNotify(async () => ({ status: 'offline', messageId: null }))
  await f.apply('put-task-reference', { localTicketId: 'offline-D', value: ref('离线仍需保留') }, 'root', operator)
  await notificationFence(f)
  let doc = await f.units.get('runtime_bindings').read()
  assert.equal(doc.notifications.length, 1)
  assert.equal(doc.notifications[0].state, 'pending')
  assert.equal(doc.notifications[0].messageId, null)
  const id = doc.notifications[0].notificationId
  assert.equal(f.agents.has('root'), false)
  await f.reopen()
  assert.equal((await f.units.get('runtime_bindings').read()).notifications[0].notificationId, id)
  f.setNotify(async () => ({ status: 'accepted', messageId: 'program-message-offline-D' }))
  await f.created(owner)
  await notificationFence(f)
  doc = await f.units.get('runtime_bindings').read()
  assert.equal(doc.notifications[0].notificationId, id)
  assert.equal(doc.notifications[0].state, 'accepted')
  assert.equal(doc.notifications[0].messageId, 'program-message-offline-D')
  const state = await f.read()
  assert.equal(state.records.taskReferences[0].value.label, '离线仍需保留')
})

test('notification consumption requires exact owner/message program receipt, never preStep or model business claims', async t => {
  const f = await ready(t)
  f.setNotify(async () => ({ status: 'accepted', messageId: 'exact-program-message' }))
  await f.apply('put-task-reference', { localTicketId: 'D', value: ref('待裁决') }, 'root', operator)
  await notificationFence(f)
  const notice = (await f.units.get('runtime_bindings').read()).notifications[0]
  assert.equal(notice.state, 'accepted')
  await f.runtime.preStep(caller('root'), signal())
  assert.equal((await f.units.get('runtime_bindings').read()).notifications[0].state, 'accepted')
  // This is the trusted native program facade, not a model/wire command.
  // Mismatching metadata must not consume another owner's accepted notice.
  await Promise.allSettled([f.runtime.notificationCommitted('other', notice.notificationId, notice.messageId),
    f.runtime.notificationCommitted('root', notice.notificationId, 'wrong-message')])
  assert.equal((await f.units.get('runtime_bindings').read()).notifications[0].state, 'accepted')
  await f.runtime.notificationCommitted('root', notice.notificationId, notice.messageId)
  assert.equal((await f.units.get('runtime_bindings').read()).notifications[0].state, 'consumed')
  const state = await f.read()
  assert.equal(state.records.taskReferences[0].localTicketId, 'D')
})

test('actual Host steering notice is accepted immediately but consumed only by owned native user-message commit and flush', async t => {
  const f = await mountedFixture(t)
  await f.runtime.savePolicy(operator, policy(), 0, signal())
  const notices = [], ownedEvents = []
  const flushEntered = deferred(), flushPermit = deferred()
  let flushCalls = 0
  f.ctx.provide('sessions', { async flush(session) { assert.equal(session, f.root.session); flushCalls++; flushEntered.resolve(); await flushPermit.promise; return true } })
  t.after(() => flushPermit.resolve())
  f.root.steer = message => { notices.push(message) }
  f.root.session.ownEvents = () => [...ownedEvents]
  await f.runtime.applyInstrument(caller('root'), 'root', { action: 'put-workflow', operationId: 'host-notification-flow', expectedRevision: 0, workflowId: 'flow', value: workflow }, signal())
  await f.runtime.applyInstrument(operator, 'root', { action: 'put-task-reference', operationId: 'host-notification-D', expectedRevision: 1, workflowId: 'flow', localTicketId: 'D', value: ref('GUI 所属 root 通知') }, signal())
  await notificationFence(f)
  assert.equal(notices.length, 1)
  const unit = f.runtimeStorage
  let notice = (await unit.read()).notifications[0]
  assert.equal(notice.ownerSessionId, 'root')
  assert.equal(notice.authorPrincipalId, 'user:operator')
  assert.equal(notice.state, 'accepted')
  assert.equal(notice.messageId, notices[0].id)
  const wireAck = await f.execute('workflows_record', { request: { action: 'notificationCommitted', notificationId: notice.notificationId, messageId: notice.messageId } })
  assert.equal(wireAck.isError, true)
  assert.equal((await unit.read()).notifications[0].state, 'accepted')
  // Identical prose/id with ordinary user provenance is NOT program notice proof.
  const ordinary = sdk.createUserMessage({ content: notices[0].content, source: { kind: 'user' } })
  const forged = { ...ordinary, id: notices[0].id }
  const fakeEvent = { type: 'user/message', seq: 1, time: 1, data: forged }
  ownedEvents.push(fakeEvent)
  f.ctx.emit('session/event', f.root.session, fakeEvent)
  await notificationFence(f)
  assert.equal(flushCalls, 0)
  assert.equal((await unit.read()).notifications[0].state, 'accepted')
  const nativeEvent = { type: 'user/message', seq: 2, time: 2, data: notices[0] }
  ownedEvents.push(nativeEvent)
  f.ctx.emit('session/event', f.root.session, nativeEvent)
  await flushEntered.promise
  try {
    assert.equal((await unit.read()).notifications[0].state, 'accepted')
    assert.equal(flushCalls, 1)
  } finally { flushPermit.resolve() }
  await notificationFence(f)
  notice = (await unit.read()).notifications[0]
  assert.equal(notice.state, 'consumed')
  assert.equal(notice.messageId, notices[0].id)
  const state = await f.runtime.readSession(caller('root'), 'root', signal())
  assert.equal(state.records.taskReferences[0].value.label, 'GUI 所属 root 通知')
})

test('actual runtime notification journal accepts legacy absence but refuses accepted rows without program message identity', () => {
  const legacy = { schemaVersion: 1, revision: 0, assignments: [], bindings: [] }
  assert.deepEqual(core.parseRuntimeDocument(legacy).notifications, [])
  const notice = { notificationId: 'N', instrumentInstanceId: 'I', ownerSessionId: 'root', businessRevision: 2,
    authorPrincipalId: 'user:operator', state: 'pending', messageId: null }
  assert.equal(core.parseRuntimeDocument({ ...legacy, notifications: [notice] }).notifications[0].state, 'pending')
  assert.throws(() => core.parseRuntimeDocument({ ...legacy, notifications: [{ ...notice, state: 'accepted' }] }), error => error.code === 'invalid-state')
  assert.throws(() => core.parseRuntimeDocument({ ...legacy, notifications: [notice, notice] }), error => error.code === 'invalid-state')
})

test('trusted notification receipt arriving before notifyOwner returns cannot be lost behind later accepted-state persistence', async t => {
  const f = await ready(t)
  f.setNotify(async notice => {
    // Controlled native program callback: the receiver has committed/flushed
    // this exact message before its steer acceptance callback returns.
    await f.runtime.notificationCommitted(notice.ownerSessionId, notice.notificationId, 'early-program-message')
    return { status: 'accepted', messageId: 'early-program-message' }
  })
  await f.apply('put-task-reference', { localTicketId: 'early-D', value: ref('不能丢接收端已提交通知') }, 'root', operator)
  await notificationFence(f)
  const doc = await f.units.get('runtime_bindings').read()
  assert.equal(f.notificationCalls.length, 1)
  assert.equal(doc.notifications[0].state, 'consumed')
  assert.equal(doc.notifications[0].messageId, 'early-program-message')
  assert.equal((await f.read()).records.taskReferences[0].localTicketId, 'early-D')
})

test('already-live root constructor retries persisted outbox without another created event or cold activation', async t => {
  const f = await ready(t)
  f.setNotify(async () => ({ status: 'offline', messageId: null }))
  await f.apply('put-task-reference', { localTicketId: 'startup-D', value: ref('重启前保留的通知') }, 'root', operator)
  await notificationFence(f)
  const before = (await f.units.get('runtime_bindings').read()).notifications[0]
  assert.equal(before.state, 'pending')
  const root = f.agents.get('root'), count = f.notificationCalls.length
  f.setNotify(async () => ({ status: 'accepted', messageId: 'startup-already-live-message' }))
  await f.reopen()
  await notificationFence(f)
  const after = (await f.units.get('runtime_bindings').read()).notifications[0]
  assert.equal(f.notificationCalls.length, count + 1)
  assert.equal(after.notificationId, before.notificationId)
  assert.equal(after.state, 'accepted')
  assert.equal(after.messageId, 'startup-already-live-message')
  assert.equal(f.agents.get('root'), root)
  assert.equal((await f.read()).records.taskReferences[0].value.label, '重启前保留的通知')
})

test('actual Host startup outbox waits for factory receipt observers before steering an already-live owner', async t => {
  const seed = await ready(t)
  seed.setNotify(async () => ({ status: 'offline', messageId: null }))
  await seed.apply('put-task-reference', { localTicketId: 'factory-ready-D', value: ref('启动通知必须可核验消费') }, 'root', operator)
  await notificationFence(seed)
  const instanceId = (await seed.read()).instance.instrumentInstanceId
  const persisted = await seed.units.get('runtime_bindings').read()
  assert.equal(persisted.notifications[0].state, 'pending')
  const seedUnits = new Map([
    ['workflows_controls', new Map([['state', await seed.controlsStorage.read()]])],
    ['workflows_instruments', new Map([[instanceId, await seed.instrumentStorage.read(instanceId)]])],
    ['workflows_runtime_bindings', new Map([['state', persisted]])],
  ])
  let factoryReturned = false, flushCalls = 0
  const steered = []
  const f = await mountedFixture(t, { seedUnits,
    runtimeCreated() { factoryReturned = true },
    configureBeforeMount({ ctx, root }) {
      const ownedEvents = []
      root.session.ownEvents = () => [...ownedEvents]
      ctx.provide('sessions', { async flush(session) { assert.equal(session, root.session); flushCalls++; return true } })
      root.steer = message => {
        assert.equal(factoryReturned, true, 'startup delivery must wait until Runtime factory has returned so Host can attach receipt observers')
        steered.push(message)
        const event = { type: 'user/message', seq: ownedEvents.length + 1, time: 1, data: message }
        ownedEvents.push(event)
        ctx.emit('session/event', root.session, event)
      }
    },
  })
  await notificationFence(f)
  assert.equal(steered.length, 1)
  assert.equal(flushCalls, 1)
  const notice = (await f.runtimeStorage.read()).notifications[0]
  assert.equal(notice.notificationId, persisted.notifications[0].notificationId)
  assert.equal(notice.state, 'consumed')
  assert.equal(notice.messageId, steered[0].id)
  assert.equal((await f.runtime.readSession(caller('root'), 'root', signal())).records.taskReferences[0].localTicketId, 'factory-ready-D')
})

test('exact native ACK after accepted return but before blocked accepted CAS persists must still consume the notification', async t => {
  const f = await ready(t)
  await notificationFence(f)
  const entered = deferred(), permit = deferred(), portReturned = deferred()
  let intent, blocker
  f.setNotify(async notice => {
    intent = notice
    blocker = f.runtime.serializePolicyPermission(async () => { entered.resolve(); await permit.promise })
    await entered.promise
    portReturned.resolve()
    return { status: 'accepted', messageId: 'queued-program-message' }
  })
  await f.apply('put-task-reference', { localTicketId: 'queued-receipt-D', value: ref('真实回执不能卡在accepted落盘窗口中丢失') }, 'root', operator)
  await portReturned.promise
  try {
    // One event-loop handoff lets the accepted receipt return and enqueue its
    // journal write behind the already-running permission-effect blocker.
    await new Promise(setImmediate)
    assert.equal((await f.units.get('runtime_bindings').read()).notifications[0].state, 'pending')
    const committed = f.runtime.notificationCommitted(intent.ownerSessionId, intent.notificationId, 'queued-program-message')
    permit.resolve()
    await blocker; await committed; await notificationFence(f)
    const notice = (await f.units.get('runtime_bindings').read()).notifications[0]
    assert.equal(notice.state, 'consumed')
    assert.equal(notice.messageId, 'queued-program-message')
    assert.equal((await f.read()).records.taskReferences[0].localTicketId, 'queued-receipt-D')
  } finally { permit.resolve() }
})

test('a rejected authored command never turns the next snapshot into unknown durability', async t => {
  const f = await ready(t)
  assert.equal((await f.runtime.preStep(caller('root'), signal())).length, 1)
  await rejectsCode(f.runtime.applyInstrument(caller('root'), 'root', { operationId: 'stale-authored-command',
    expectedRevision: 99, action: 'put-task-reference', workflowId: 'flow', localTicketId: 'A', value: ref() }, signal()), 'revision-conflict')
  const messages = await f.runtime.preStep(caller('root'), signal())
  assert.equal(messages.length, 1)
  const text = messages[0].content.map(part => part.text).join('')
  assert.doesNotMatch(text, /durability-commit-failed/)
  assert.doesNotMatch(text, /state unknown/)
  assert.match(text, /Instrument state/)
})

test('a real storage write rejection still reports unknown durability', async t => {
  const f = await ready(t)
  const realCas = f.instrumentStorage.compareAndSwap.bind(f.instrumentStorage)
  f.instrumentStorage.compareAndSwap = async () => { throw new Error('backend write rejected after rename') }
  const revision = (await f.read()).records.businessRevision
  await assert.rejects(f.runtime.applyInstrument(caller('root'), 'root', { operationId: 'uncertain-write',
    expectedRevision: revision, action: 'put-task-reference', workflowId: 'flow', localTicketId: 'A', value: ref() }, signal()))
  f.instrumentStorage.compareAndSwap = realCas
  const messages = await f.runtime.preStep(caller('root'), signal())
  assert.equal(messages.length, 1)
  assert.match(messages[0].content.map(part => part.text).join(''), /durability-commit-failed/)
})
test('a failing refresh installs the stale notice once while it stays visible', async t => {
  const f = await ready(t)
  assert.equal((await f.runtime.preStep(caller('root'), signal())).length, 1)
  await f.apply('put-task-reference', { localTicketId: 'A', value: ref() })
  f.ports.snapshotVisible = () => true
  f.ports.readPolicyGrants = async () => { throw new Error('synthetic ledger outage') }
  const first = await f.runtime.preStep(caller('root'), signal())
  assert.equal(first.length, 1)
  assert.match(first[0].content.map(part => part.text).join(''), /Instrument state stale:/)
  const repeated = await f.runtime.preStep(caller('root'), signal())
  assert.equal(repeated.length, 0, 'an identical stale notice already in context is not repeated')
})
test('timeout freshness remains observable to programs without superseding visible state', async t => {
  const f = await ready(t, { known: true, consumptionTimeoutMs: 150 })
  const root = caller('root'), visible = new Set(), timings = []
  const read = f.ports.readPolicyGrants.bind(f.ports)
  f.ports.reportConsumptionTiming = sample => timings.push(sample)
  f.ports.snapshotVisible = (_caller, _agent, message) => visible.has(message.id)
  await f.apply('put-task-reference', { localTicketId: 'A', value: ref('previous-facts-must-not-be-retransmitted') })
  const [first] = await f.runtime.preStep(root, signal(), [], '10:1')
  assert.match(first.content[0].text, /previous-facts-must-not-be-retransmitted/)
  visible.add(first.id)
  const gate = deferred()
  t.after(() => gate.resolve())
  f.ports.readPolicyGrants = async () => { await gate.promise; return read() }
  await f.runtime.serializePolicyPermission(async () => {})
  assert.deepEqual(await f.runtime.preStep(root, signal(), [], '10:2'), [])
  assert.equal(timings.at(-1)?.outcome, 'timeout')
  assert.equal(timings.at(-1)?.stage, 'projection')
  assert.deepEqual(await f.runtime.preStep(root, signal(), [], '10:3'), [])
  f.ports.readPolicyGrants = read
  gate.resolve()
  await f.runtime.serializePolicyPermission(async () => {})
  assert.deepEqual(await f.runtime.preStep(root, signal(), [], '10:4'), [], 'no new action on successful recovery')
  assert.deepEqual(await f.runtime.preStep(root, signal(), [], '10:5'), [])
})
test('cache hits do not perpetually extend a failed refresh', async t => {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const f = await ready(t, { known: true })
  const root = caller('root'), read = f.ports.readPolicyGrants.bind(f.ports)
  const [initial] = await f.runtime.preStep(root, signal(), [], '20:1')
  now = 2500
  f.ports.readPolicyGrants = async () => { throw new Error('synthetic failure') }
  const [warning] = await f.runtime.preStep(root, signal(), [], '20:2')
  assert.match(warning.content[0].text, /^Instrument state stale/)
  f.ports.snapshotVisible = (_caller, _agent, message) => message.id === warning.id
  f.ports.readPolicyGrants = read
  now = 3500
  assert.deepEqual(await f.runtime.preStep(root, signal(), [], '20:3'), [])
  now = 4600
  const [recovered] = await f.runtime.preStep(root, signal(), [], '20:4')
  assert.equal(recovered.content[0].text, initial.content[0].text)
})

test('a timed-out already-open grants read cannot keep unrelated permission work parked', async t => {
  const f = await ready(t, { known: true, consumptionTimeoutMs: 100 })
  const timings = []
  f.ports.reportConsumptionTiming = sample => timings.push(sample)
  const entered = deferred(), release = deferred()
  const read = f.ports.readPolicyGrants.bind(f.ports)
  f.ports.readPolicyGrants = async () => { entered.resolve(); await release.promise; return read() }
  const consuming = f.runtime.preStep(caller('root'), signal(), [], '21:1')
  let effect
  try {
    await entered.promise
    effect = f.runtime.serializePolicyPermission(async () => 'permission-effect-settled')
    assert.deepEqual(await consuming, [])
    assert.equal(timings.at(-1)?.outcome, 'timeout')
    assert.equal(timings.at(-1)?.stage, 'projection')
    const result = await Promise.race([effect, new Promise(resolve => { const timer = setTimeout(() => resolve('blocked'), 100); timer.unref() })])
    assert.equal(result, 'permission-effect-settled', 'only the read wait was abandoned; no accepted write was bypassed')
  } finally { release.resolve(); await effect }
})

test('an admitted owner silently reaches its read deadline while an unrelated commit holds the write FIFO', async t => {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const f = await ready(t, { known: true, consumptionTimeoutMs: 150 })
  const other = caller('other'), root = caller('root'), timings = []
  f.ports.reportConsumptionTiming = sample => timings.push(sample)
  await f.apply('put-workflow', { value: workflow }, 'other', other)
  assert.equal((await f.runtime.preStep(root, signal(), [], '30:1')).length, 1)
  const cas = f.instrumentStorage.compareAndSwap.bind(f.instrumentStorage)
  const entered = deferred(), release = deferred()
  f.instrumentStorage.compareAndSwap = async (...args) => { entered.resolve(); await release.promise; return cas(...args) }
  const write = f.apply('put-task-reference', { localTicketId: 'B', value: ref() }, 'other', other)
  await entered.promise
  now = 2500 // Force an actual refresh rather than reuse the formerly verified read.
  const abort = AbortSignal.timeout(3000)
  try {
    assert.deepEqual(await f.runtime.preStep(root, abort, [], '30:2'), [])
    assert.equal(timings.at(-1)?.outcome, 'timeout')
    assert.equal(timings.at(-1)?.stage, 'queue')
  } finally { release.resolve(); await write }
})
test('a rejected history read never turns the next snapshot into unknown durability', async t => {
  const f = await ready(t)
  assert.equal((await f.runtime.preStep(caller('root'), signal())).length, 1)
  await assert.rejects(f.runtime.historyAction(caller('root'), 'root', { action: 'query', query: { kind: 'viewer' } }, signal()), /personal|viewer|unsupported/)
  const messages = await f.runtime.preStep(caller('root'), signal())
  assert.equal(messages.length, 1)
  const text = messages[0].content.map(part => part.text).join('')
  assert.doesNotMatch(text, /durability-commit-failed/)
  assert.match(text, /Instrument state/)
})

test('a persistent context failure installs one notice with a stable reason', async t => {
  const f = await ready(t)
  assert.equal((await f.runtime.preStep(caller('root'), signal())).length, 1)
  f.ports.snapshotVisible = () => true
  f.controlsStorage.read = async () => { throw new Error('backend /srv/secret/controls.json exploded') }
  const first = await f.runtime.preStep(caller('root'), signal())
  assert.equal(first.length, 1)
  const text = first[0].content.map(part => part.text).join('')
  assert.doesNotMatch(text, /srv\/secret/, 'internal exception text is not injected')
  assert.match(text, /Instrument context unavailable: internal-error/ )
  assert.doesNotMatch(text, /Current runtime facts/, 'unproved current identity must not reuse a held body')
  const second = await f.runtime.preStep(caller('root'), signal())
  assert.equal(second.length, 0, 'an identical notice already in context is not repeated')
})

test('an unretained session reports one stable unavailable notice', async t => {
  const f = await fixture(t, { initialPolicy: policy() })
  f.controlsStorage.read = async () => { throw new Error('backend /srv/secret/controls.json exploded') }
  const first = await f.runtime.preStep(caller('root'), signal())
  assert.equal(first.length, 1)
  const text = first[0].content.map(part => part.text).join('')
  assert.doesNotMatch(text, /srv\/secret/)
  assert.match(text, /Instrument context unavailable: internal-error/)
})
test('one admitted step installs an identical snapshot once even while the host cannot see it yet', async t => {
  const f = await ready(t)
  // The host may assemble one admitted request several times and a PTC step may complete several
  // nested dispatches; every pass shares the same turn:step identity, and a message queued during
  // that step is not yet visible to the host visibility oracle.
  f.ports.snapshotVisible = () => false
  const opened = await f.runtime.preStep(caller('root'), signal(), [], '93:4')
  assert.equal(opened.length, 1)
  const reassembled = await f.runtime.preStep(caller('root'), signal(), [], '93:4')
  assert.equal(reassembled.length, 0, 'the identical snapshot is not queued again for the same admitted step')
  await f.read()
  assert.deepEqual(await f.runtime.preStep(caller('root'), signal(), [], '93:4'), [])
  const nextStep = await f.runtime.preStep(caller('root'), signal(), [], '94:1')
  assert.equal(nextStep.length, 1, 'a later admitted step may re-offer it while the host still reports it as not visible')
})

test('overlapping agents cannot spend a second publication slot in the same admitted step', async t => {
  const f = await ready(t, { known: true, consumptionTimeoutMs: 5000 })
  f.ports.snapshotVisible = () => false
  const root = caller('root'), other = caller('other')
  assert.equal((await f.runtime.preStep(root, signal(), [], '4:2')).length, 1)
  assert.equal((await f.runtime.preStep(root, signal(), [], '4:2')).length, 0)
  const [rootRepeat, otherSnapshot] = await Promise.all([
    f.runtime.preStep(root, signal(), [], '4:2'),
    f.runtime.preStep(other, signal(), [], '1:9'),
  ])
  assert.equal(otherSnapshot.length, 1, 'another real session retains its own publication slot')
  assert.equal(rootRepeat.length, 0, 'other Agent step must not overwrite the root publication slot')
  assert.equal((await f.runtime.preStep(root, signal(), [], '4:3')).length, 1)
  assert.deepEqual(await f.runtime.preStep(root, signal(), [], '4:2'), [], 'a retired step cannot regain a publication slot')
})

test('ordinary child without concrete assigned tasks receives no automatic snapshot', async t => {
  const f = await ready(t, { known: true })
  const child = caller('old-child')
  assert.deepEqual(await f.runtime.preStep(child, signal(), [], '4:1'), [])
  await f.assign('old-child', 'flow', [])
  assert.deepEqual(await f.runtime.preStep(child, signal(), [], '4:2'), [], 'a workflow alone is not a task assignment')
  const [coordinator] = await f.runtime.preStep(caller('root'), signal(), [], '4:2')
  assert.match(coordinator.content[0].text, /Current runtime facts/)
})

test('one bounded current view per admitted step, newest facts at the next step', async t => {
  const f = await ready(t)
  f.ports.snapshotVisible = () => false
  assert.equal((await f.runtime.preStep(caller('root'), signal(), [], '95:1')).length, 1)
  await f.apply('put-task-reference', { localTicketId: 'T9', value: ref() })
  const sameStep = await f.runtime.preStep(caller('root'), signal(), [], '95:1')
  assert.equal(sameStep.length, 0, 'a later pass of the same admitted step is not installed again')
  const changed = await f.runtime.preStep(caller('root'), signal(), [], '96:1')
  assert.equal(changed.length, 1)
  assert.match(changed[0].content[0].text, /T9/)
  const repeat = await f.runtime.preStep(caller('root'), signal(), [], '96:1')
  assert.equal(repeat.length, 0)
})

test('a ticket id is only valid inside the workflow that registered it', async t => {
  const f = await fixture(t, { known: true, initialPolicy: policy({ enabled: true, ticketWindowSize: 2 }) })
  await f.apply('put-workflow', { value: workflow })
  await f.apply('put-workflow', { workflowId: 'other', value: { ...workflow, title: 'other' } })
  await f.apply('put-task-reference', { workflowId: 'other', localTicketId: 'X', value: ref() })
  await assert.rejects(f.assign('old-child', 'flow', ['X']), /not registered in workflow "flow"/)
  assert.deepEqual((await f.read('old-child')).records.scope.ticketIds, [])
  await f.apply('put-task-reference', { localTicketId: 'X', value: ref() })
  await f.assign('old-child', 'flow', ['X'])
  assert.deepEqual((await f.read('old-child')).records.taskReferences.map(row => row.workflowId), ['flow'])
})

test('a delivered snapshot message is appended and never rewritten in place', async t => {
  const f = await ready(t, { known: true })
  await f.apply('put-task-reference', { localTicketId: 'A', value: ref() })
  const first = await f.runtime.preStep(caller('root'), signal(), [], '1:1')
  assert.equal(first.length, 1)
  const message = first[0]
  const recorded = JSON.stringify({ source: message.source, content: message.content })
  await f.apply('put-task-reference', { localTicketId: 'A', value: ref('repair') })
  const second = await f.runtime.preStep(caller('root'), signal(), [message], '2:1')
  assert.equal(second.length, 1)
  assert.notEqual(second[0], message, 'the next delivery is a new message object')
  assert.equal(JSON.stringify({ source: message.source, content: message.content }), recorded, 'the previously delivered message is never rewritten')
})

test('terminal axes and manual status cannot create a second progress or release ledger', async t => {
  const f = await fixture(t, { known: true, initialPolicy: policy({ enabled: true, ticketWindowSize: 2 }) })
  const terminalWorkflow = { title: '任务自定义', axes: [{ axisKey: 'delivery', label: '业务交付', counting: 'exclusive',
    statuses: [{ statusKey: 'partial', label: '部分交付' }, { statusKey: 'delivered', label: '已交付', terminal: true }] }] }
  const terminalTicket = status => ({ title: '任务票', statuses: { delivery: [status] }, summary: '原样业务报告' })
  await rejectsCode(f.apply('put-workflow', { value: terminalWorkflow }), 'invalid-input')
  assert.equal((await f.read()).records.businessRevision, 0)
  await f.apply('put-workflow', { value: workflow })
  await rejectsCode(f.apply('put-ticket', { localTicketId: 'A', value: terminalTicket('delivered') }), 'invalid-input')
  const snap = await f.read()
  assert.equal(snap.records.businessRevision, 1)
  assert.equal(snap.windows.T, undefined)
  assert.equal(snap.pendingRelease, undefined)
})
