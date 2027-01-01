import assert from 'node:assert/strict'
import { AsyncLocalStorage } from 'node:async_hooks'
import { test } from 'node:test'
import { executeRegistryTool } from './fixtures/nested-tool.mjs'
import { actualAgent, caller, deferred, loadSDK, mountedFixture, operator, policy, sdk, signal, teamFixture } from './fixtures/runtime-host.mjs'
import { createTestSessionStore, mountTestSession } from './fixtures/session-sdk.mjs'

const name = 'workflows_run_receipts'
const recommendation = 'workflows_recommendation'
const enabled = () => policy(undefined, { tools: { record: true } })
const capture = (host, reader) => sdk.ToolStep.capture(host.ctx.tools, reader)
const query = (host, reader, target, fields = {}) =>
  host.execute(name, { request: { sessionId: target.id, ...fields } }, reader)

// 只替换外部授权来源，读面始终走已装配的 SDK 工具注册表。
async function setup(t, { observe = true, readers = true, intent = enabled(), configure } = {}) {
  const grants = new WeakMap()
  let team
  const host = await mountedFixture(t, {
    ...(observe && { runReceipts: true }),
    ...(readers && { runReceiptReader: agent => grants.get(agent)?.signal }),
    configureBeforeMount(env) {
      team = teamFixture(env, { enabled: false })
      configure?.(env)
    },
  })
  const saved = await host.saveEnabledFixturePolicy(intent)
  return Object.assign(host, {
    team, revision: saved.revision,
    grant(agent) {
      assert.ok(!grants.has(agent))
      grants.set(agent, new AbortController())
    },
    revoke(agent) {
      grants.get(agent).abort()
      grants.delete(agent)
    },
  })
}

async function register(host, agent) {
  host.agents.set(agent.id, agent)
  await host.ctx.serial('agent/created', { agent, source: 'startup', signal: signal() })
  return agent
}
const childOf = (host, parent, id) => register(host, actualAgent(id, { parent: parent.id, managed: true }))

// 先让操作员按目标核实输入已落定，不能拿未采集或不存在的行做越权反例。
async function record(host, target = host.child, owner = host.root, runId = 'retained-run-' + target.id) {
  const run = { id: target.id, parentSessionId: target.session.header.parentSession, runId, local: true, provider: 'spawn' }
  host.ctx.emit('subagent/start', run)
  host.ctx.emit('subagent/end', { ...run, stopReason: 'completed', lastAssistantMessage: [{ type: 'text', text: 'PRIVATE_REPORT' }] })
  const page = await host.mounted.readRunReceipts(operator, owner.id, { sessionId: target.id, runId, wait: true }, signal())
  assert.equal(page.scope.parentSessionId, run.parentSessionId)
  assert.deepEqual(page.rows.map(row => [row.runId, row.outcome]), [[runId, 'completed']])
  return runId
}

async function visible(host, reader, target, runId, fields) {
  const result = await query(host, reader, target, fields)
  assert.equal(result.isError, false, `${reader.id} → ${target.id}: ${result.error?.message}`)
  const page = result.value
  assert.deepEqual(page, { sessionId: target.id, coverage: 'observed-only', status: 'observed', gaps: [],
    rows: [{ runId, started: true, ended: true, outcome: 'completed', conflict: false }], cursor: page.cursor, more: false })
  assert.equal(typeof page.cursor, 'string')
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE_REPORT|lastAssistantMessage|parentSessionId|ownerSessionId|[/]fixture/)
}

function denied(result, reason) {
  assert.equal(result.isError, true, reason)
  assert.equal(result.value, undefined)
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE_REPORT|retained-run-|lastAssistantMessage/)
}

async function hidden(host, reader, target = host.child) {
  assert.equal(host.ctx.tools.get(name, reader), undefined)
  assert.ok(!capture(host, reader).declarations.some(tool => tool.name === name))
  denied(await query(host, reader, target), reader.id)
}

const dispatch = (host, agent, toolStep) => executeRegistryTool(host.ctx, {
  name, arguments: { request: { sessionId: host.child.id } }, callId: 'captured', agent, toolStep, signal: signal(),
}, loadSDK)

test('普通根获授后按号查直属子会话已落定的旧运行，只得到最小投影', async t => {
  const host = await setup(t)
  const runId = await record(host)
  host.grant(host.root)
  await visible(host, host.root, host.child, runId, { runId, wait: true })
  assert.ok(capture(host, host.root).declares(host.ctx.tools.get(name, host.root)))
  await assert.rejects(host.mounted.readRunReceipts(caller(host.root.id), host.root.id, { sessionId: host.child.id }, signal()))
  await hidden(host, host.child)
})

for (const [title, observe, readers] of [['默认装配', false, false], ['仅开观察', true, false], ['仅给读取许可', false, true]]) {
  test(`${title}不注册模型读面，操作员只依原观察开关`, async t => {
    const host = await setup(t, { observe, readers })
    assert.equal('readRunReceipts' in host.mounted, observe)
    if (observe) await record(host)
    assert.equal(host.ctx.tools.get(name), undefined)
    for (const reader of [host.root, host.child]) {
      host.grant(reader)
      await hidden(host, reader)
    }
  })
}

test('双选择仅为获授对象增添独立工具，原有模型声明和推荐帮助不变', async t => {
  const ordinary = await setup(t, { observe: false, readers: false })
  const host = await setup(t)
  async function schemas(env, agent) {
    const toolStep = capture(env, agent)
    return (await env.ctx.systemPrompt.assemble({ scope: agent, agent, toolStep, signal: signal() })).tools
  }
  for (const role of ['root', 'child']) {
    const reader = host[role], before = await schemas(ordinary, ordinary[role])
    await hidden(host, reader)
    assert.deepEqual(await schemas(host, reader), before)
    host.grant(reader)
    const after = await schemas(host, reader)
    assert.equal(after.filter(tool => tool.name === name).length, 1)
    assert.deepEqual(after.filter(tool => tool.name !== name), before)
    const help = await host.execute(recommendation, { request: { action: 'help' } }, reader)
    assert.equal(help.isError, reader !== host.root)
  }
  const independent = await setup(t, { intent: policy(undefined, { tools: { record: true, window: false } }) })
  assert.equal(independent.ctx.tools.get(recommendation, independent.root), undefined)
  independent.grant(independent.root)
  await visible(independent, independent.root, independent.child, await record(independent))
})

test('工具步必须属于确切调用者：未授时捕获、他人步骤、缺步、缺调用者均不授权', async t => {
  const host = await setup(t)
  const runId = await record(host)
  const ungranted = capture(host, host.root)
  for (const reader of [host.root, host.child]) {
    host.grant(reader)
    await visible(host, reader, host.child, runId)
  }
  denied(await dispatch(host, host.root, ungranted))
  denied(await dispatch(host, host.child, capture(host, host.root)))
  denied(await dispatch(host, host.root, capture(host, host.child)))
  denied(await dispatch(host, host.root, undefined))
  denied(await dispatch(host, undefined, undefined))
})

test('换成同号同创建时间的另一个 Agent 后，旧对象失去资格，新对象须独立授权', async t => {
  const host = await setup(t)
  const runId = await record(host)
  const previous = host.child
  host.grant(previous)
  await visible(host, previous, previous, runId)
  const step = capture(host, previous)
  const current = await childOf(host, host.root, previous.id)
  await hidden(host, previous)
  await hidden(host, current)
  host.grant(current)
  await visible(host, current, current, runId)
  denied(await dispatch(host, previous, step))
  denied(await dispatch(host, current, step))
})

test('受管子会话只能查本人和直接受托者，普通分叉也有自己的树', async t => {
  const host = await setup(t)
  const { root, child } = host
  const sibling = await childOf(host, root, 'sibling')
  const leaf = await childOf(host, child, 'leaf')
  const junior = await childOf(host, leaf, 'junior')
  const fork = await register(host, actualAgent('fork', { parent: root.id }))
  const foreign = await childOf(host, fork, 'foreign')
  const runs = new Map()
  for (const target of [child, sibling, leaf, junior, foreign]) {
    runs.set(target, await record(host, target, target === foreign ? fork : root))
  }
  for (const reader of [root, child, leaf, fork]) host.grant(reader)
  for (const [reader, target] of [[root, child], [root, sibling], [child, child], [child, leaf],
    [leaf, leaf], [leaf, junior], [fork, foreign]]) {
    await visible(host, reader, target, runs.get(target))
  }
  for (const [reader, forbidden] of [
    [root, [root, leaf, junior, fork, foreign]],
    [child, [root, sibling, junior, foreign]],
    [leaf, [child, root, sibling, foreign]],
    [fork, [child, leaf]],
  ]) {
    for (const target of forbidden) denied(await query(host, reader, target), `${reader.id} → ${target.id}`)
  }
  denied(await query(host, child, sibling, { ownerSessionId: root.id, parentSessionId: child.id, role: 'root' }))
  denied(await query(host, root, child, { caller: operator }))
})

test('查询不能补登记看似直属的会话，登记后仍须以宿主实际活根为准', async t => {
  const host = await setup(t)
  const other = await register(host, actualAgent('other'))
  const candidate = actualAgent('candidate', { parent: host.root.id, managed: true })
  host.agents.set(candidate.id, candidate)
  host.grant(host.root)
  const before = host.snapshotUnits().get('workflows_controls')
  denied(await query(host, host.root, candidate))
  assert.deepEqual(host.snapshotUnits().get('workflows_controls'), before)
  await register(host, candidate)
  const runId = await record(host, candidate)
  await visible(host, host.root, candidate, runId)
  const native = host.ctx.subagents, rootOf = native.rootOf.bind(native)
  native.rootOf = agent => agent === candidate ? other : rootOf(agent)
  denied(await query(host, host.root, candidate))
  host.grant(candidate)
  denied(await query(host, candidate, candidate))
})

// 保留冷会话的完整创建头。原生观察可独立续跑，只对本笔工具调用的冷查计数。
function detach(host, ...agents) {
  const headers = new Map()
  const reading = new AsyncLocalStorage()
  for (const agent of agents) {
    headers.set(agent.id, agent.session.header)
    host.sessionLogs.set(agent.id, agent.session.ownEvents())
    host.agents.delete(agent.id)
  }
  const queryService = host.ctx.sessionQuery, observe = queryService.observeSession.bind(queryService)
  queryService.observeSession = async (id, options) => {
    reading.getStore()?.push(id)
    const lease = await observe(id, options)
    if (headers.has(id)) lease.header = headers.get(id)
    return lease
  }
  return async callback => {
    const reads = []
    await reading.run(reads, callback)
    return reads
  }
}

test('先核既有直属关系再打开冷目标：同级、隔代、别树、无登记均不冷查', async t => {
  const host = await setup(t)
  const { root, child } = host
  const sibling = await childOf(host, root, 'sibling')
  const leaf = await childOf(host, child, 'leaf')
  const other = await register(host, actualAgent('other'))
  const foreign = await childOf(host, other, 'foreign')
  const siblingRun = await record(host, sibling), leafRun = await record(host, leaf)
  await record(host, foreign, other)
  const unknown = actualAgent('unknown', { parent: root.id, managed: true })
  const readsDuring = detach(host, sibling, leaf, foreign, unknown)
  host.grant(root); host.grant(child)
  const deniedReads = await readsDuring(async () => {
    for (const [reader, target] of [[root, leaf], [child, sibling], [root, foreign], [child, foreign], [root, unknown]]) {
      denied(await query(host, reader, target), `${reader.id} → ${target.id}`)
    }
  })
  assert.deepEqual(deniedReads, [])
  const allowedReads = await readsDuring(async () => {
    await visible(host, root, sibling, siblingRun)
    await visible(host, child, leaf, leafRun)
  })
  assert.deepEqual(new Set(allowedReads), new Set([sibling.id, leaf.id]))
  assert.ok(!host.agents.has(sibling.id) && !host.agents.has(leaf.id))
})

test('宿主不能证明实际活根时，已获授子会话不能靠自己或冷根续读', async t => {
  const host = await setup(t)
  const { child, root, team } = host
  const runId = await record(host)
  host.grant(child)
  await visible(host, child, child, runId)
  const step = capture(host, child)
  team.rootUnavailable = true
  await hidden(host, child)
  team.rootUnavailable = false
  await visible(host, child, child, runId)
  detach(host, root)
  await hidden(host, child)
  denied(await dispatch(host, child, step))
  assert.ok(!host.agents.has(root.id))
})

test('撤回立即隐藏并拒绝旧步骤，不冷查目标，不影响其他对象或操作员', async t => {
  const host = await setup(t)
  const runId = await record(host)
  const sibling = await childOf(host, host.root, 'sibling')
  await record(host, sibling)
  host.grant(host.root); host.grant(host.child)
  await visible(host, host.root, host.child, runId)
  const step = capture(host, host.root)
  const readsDuring = detach(host, sibling)
  host.revoke(host.root)
  const deniedReads = await readsDuring(async () => {
    await hidden(host, host.root, sibling)
    denied(await dispatch(host, host.root, step))
  })
  assert.deepEqual(deniedReads, [])
  await visible(host, host.child, host.child, runId)
  const page = await host.mounted.readRunReceipts(operator, host.root.id, { sessionId: sibling.id }, signal())
  assert.equal(page.rows.length, 1)
  host.grant(host.root)
  await visible(host, host.root, host.child, runId)
})

test('协作关闭、仅裁决或记录权限不完整时根和子都不可见，重开不串旧修订', async t => {
  const host = await setup(t)
  const { root, child } = host
  const first = await record(host)
  host.grant(root); host.grant(child)
  await visible(host, root, child, first)
  await visible(host, child, child, first)
  const previous = capture(host, root)
  let revision = host.revision
  for (const intent of [
    { ...enabled(), extensionEnabled: false },
    { ...enabled(), workspaceOverrides: { W: { workspace: { enabled: false } } } },
    { ...enabled(), workspaceOverrides: { W: { workspace: { decisionOnly: true } } } },
    { ...enabled(), workspaceOverrides: { W: { tools: { record: false } } } },
    policy(undefined, { tools: { record: 'decisions' } }),
  ]) {
    const saved = await host.runtime.savePolicy(operator, intent, revision, signal())
    revision = saved.revision
    await hidden(host, root)
    await hidden(host, child)
    denied(await dispatch(host, root, previous))
  }
  await host.saveEnabledFixturePolicy(enabled(), revision)
  const second = await record(host, child, root, 'retained-run-new-policy')
  await visible(host, root, child, second)
  await visible(host, child, child, second)
})

function teamRun(host) {
  host.team.setMode(true)
  host.ctx.emit('subagent/start', { id: host.child.id, parentSessionId: host.root.id, local: true, provider: 'spawn', runId: 'team-only' })
}

test('切换 Team 后操作员与 5C 基线一致，根和子都只能读切回后的普通模式观察', async t => {
  const baseline = await setup(t, { readers: false })
  await record(baseline)
  teamRun(baseline)
  baseline.team.setMode(false)
  const readOperator = env => env.mounted.readRunReceipts(operator, env.root.id, { sessionId: env.child.id, wait: true }, signal())
  const expected = await readOperator(baseline)
  assert.deepEqual(expected.rows, [], '5C 模式变化隔离旧观察')

  const host = await setup(t)
  const runId = await record(host)
  const { root, child, team } = host
  host.grant(root); host.grant(child)
  await visible(host, root, child, runId)
  await visible(host, child, child, runId)
  const step = capture(host, root)
  teamRun(host)
  await hidden(host, root)
  await hidden(host, child)
  denied(await dispatch(host, root, step))
  team.setMode(false)
  const after = await readOperator(host)
  assert.deepEqual(after.rows, expected.rows)
  for (const reader of [root, child]) {
    const result = await query(host, reader, child, { wait: true })
    assert.equal(result.isError, false)
    assert.deepEqual(result.value.rows, expected.rows)
    assert.deepEqual(result.value.gaps, expected.gaps)
    assert.equal(result.value.status, expected.status)
  }
  const fresh = await record(host, child, root, 'retained-run-after-team')
  await visible(host, root, child, fresh)
  await visible(host, child, child, fresh)
  assert.equal(team.reads, 0)
})

test('已确认的创作会话与它的子会话即使获授也看不到读面', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const host = await setup(t, { configure({ ctx, agents }) {
    createTestSessionStore(ctx)
    const workspace = ctx.workspaceRegistry.get('W')
    workspace.getSessionHeaders = () => workspace.sessionIds.map(id => (ctx.sessions.get(id) ?? agents.get(id).session).header)
  } })
  const { ctx } = host
  const { TypertGatewayService } = await loadSDK('@deepseek-ai/dsh-api-gateway')
  const gateway = new TypertGatewayService(ctx, {})
  const authoring = request => gateway.invoke({ namespace: 'workflowsControls', method: 'authoringSession',
    args: { request }, peer: host.peer, signal: signal() })
  const workspace = ctx.workspaceRegistry.get('W')
  const { revision } = await authoring({ action: 'read', workspaceId: workspace.id })
  await authoring({ action: 'arm', workspaceId: workspace.id, revision })
  t.mock.timers.tick(1)
  const author = actualAgent('author')
  author.session = await mountTestSession(ctx, ctx.sessions, author.id, { cwd: '/fixture' })
  const now = new Date().toISOString()
  const value = { sessionIds: [author.id, ...workspace.sessionIds], defaultEnvironmentId: workspace.defaultEnvironmentId,
    title: workspace.title, createdAt: now, updatedAt: now }
  ctx.emit('domain/changed', { domain: 'workspace', table: 'workspaces', operation: 'put', key: workspace.id, value })
  workspace.sessionIds = value.sessionIds
  await register(host, author)
  assert.equal((await authoring({ action: 'status', sessionId: author.id })).active, true)
  const assistant = await childOf(host, author, 'author-child')
  host.grant(author); host.grant(assistant)
  await hidden(host, author, assistant)
  await hidden(host, assistant, assistant)
  host.grant(host.root)
  await visible(host, host.root, host.child, await record(host))
})

// 在 SDK 已开始读取后停住工作区核验。只挡这一笔调用，不拦截事件或后续重查。
async function duringRead(host, change) {
  const context = new AsyncLocalStorage()
  const entered = deferred(), release = deferred()
  const env = host.ctx.workspaceRegistry.environments, check = env.unavailable
  env.unavailable = async resources => {
    if (context.getStore()) {
      entered.resolve(true)
      await release.promise
    }
    return check.call(env, resources)
  }
  const pending = context.run(true, () => query(host, host.root, host.child, { wait: true }))
  try {
    assert.ok(await Promise.race([entered.promise, pending.then(() => false)]), '查询未进入工作区核验')
    await change()
  } finally {
    env.unavailable = check
    release.resolve()
  }
  denied(await pending)
}

test('读取中撤回后立即给同一对象新许可，旧调用不能借新许可返回', { timeout: 5000 }, async t => {
  const host = await setup(t)
  const runId = await record(host)
  host.grant(host.root)
  await visible(host, host.root, host.child, runId)
  await duringRead(host, () => { host.revoke(host.root); host.grant(host.root) })
  await visible(host, host.root, host.child, runId)
})

test('读取中进入 Team，即便原许可仍有效也不能交出回执', { timeout: 5000 }, async t => {
  const host = await setup(t)
  const runId = await record(host)
  host.grant(host.root)
  await visible(host, host.root, host.child, runId)
  await duringRead(host, () => host.team.setMode(true))
  await hidden(host, host.root)
})

test('读取中仅改变显示策略也隔离旧修订，新读取只见新修订的运行', { timeout: 5000 }, async t => {
  const host = await setup(t)
  const { root, child } = host
  const runId = await record(host)
  host.grant(root)
  await visible(host, root, child, runId)
  const changed = { ...enabled(), workspaceOverrides: { W: { display: { header: false } } } }
  await duringRead(host, () => host.runtime.savePolicy(operator, changed, host.revision, signal()))
  const fresh = await record(host, child, root, 'retained-run-new-revision')
  await visible(host, root, child, fresh)
})
