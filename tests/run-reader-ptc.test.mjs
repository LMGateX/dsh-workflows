import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadSDK, mountedFixture, operator, policy, sdk, signal, teamFixture } from './fixtures/runtime-host.mjs'
import { createTestSessionStore, mountTestSession } from './fixtures/session-sdk.mjs'

const installed = { skip: !process.env.DSH_CONTROLS_HOST_ROOT && 'requires the installed PTC registry' }
const reader = 'workflows_run_receipts', recommendation = 'workflows_recommendation'
const request = { sessionId: 'child', wait: true }
const run = { id: 'child', parentSessionId: 'root', provider: 'spawn', local: true, runId: 'retained-run' }

async function setup(t, { runReceipts = true, readerEnabled = true } = {}) {
  const grants = new WeakMap()
  const fixture = await mountedFixture(t, {
    runReceipts, runReceiptReader: readerEnabled ? agent => grants.get(agent)?.signal : undefined,
    async configureBeforeMount(env) {
      teamFixture(env, { native: true })
      const { ctx, root, child } = env, sessions = createTestSessionStore(ctx)
      ctx.provide('workingDirectory', { host: () => undefined, ensure: async agent => agent.session.header.cwd })
      root.session = await mountTestSession(ctx, sessions, root.id, { cwd: '/fixture', createdAt: 1 })
      child.session = await mountTestSession(ctx, sessions, child.id, { cwd: '/fixture', createdAt: 2, origin: 'subagent', parentSession: root.id })
      child.session.append('subagent/descriptor', { version: 3, mode: 'continuable', provider: 'spawn', label: 'work' })
    },
  })
  await fixture.saveEnabledFixturePolicy(policy(undefined, { tools: { record: true } }))
  fixture.ctx.emit('subagent/start', run)
  fixture.ctx.emit('subagent/end', { ...run, stopReason: 'completed', lastAssistantMessage: [{ type: 'text', text: 'PRIVATE_REPORT' }] })
  if (runReceipts) {
    const page = await fixture.mounted.readRunReceipts(operator, fixture.root.id, request, signal())
    assert.deepEqual(page.rows.map(row => row.runId), [run.runId], 'the operator observed the run before any model grant')
  }
  return { ...fixture,
    grant(agent) { grants.set(agent, new AbortController()) },
    revoke(agent) { grants.get(agent).abort(); grants.delete(agent) },
  }
}

// Only the interpreter is scripted. The scoped root receives the live registrations,
// pins its own SDK during assembly and dispatches each binding under the outer call.
async function mountProgram(ctx, agent) {
  const [{ createScope }, { PtcToolRegistry }, { PtcInspectableValue }] = await Promise.all(
    ['scope', 'tool-registry-ptc', 'ptc-runtime'].map(name => loadSDK('@deepseek-ai/dsh-' + name)))
  agent.ctx = createScope(ctx, agent).ctx
  const programs = new Map()
  const runtime = { language: 'typescript', programFormat: 'function-body',
    resolve: input => ({ ...input, timeoutMs: 60000 }),
    async run({ bindings, program }) {
      const tools = bindings.find(binding => binding.global === 'tools').functions
      const probe = programs.get(program)
      probe.names = Object.keys(tools).sort()
      try { probe.result = await tools[probe.name]({ request: probe.request }) }
      catch (error) { probe.error = error }
      return { output: [] }
    },
  }
  new PtcToolRegistry(agent.ctx, { name: 'run_code', host: 'bound', runtime }).mountRoot()
  return async function capture() {
    const toolStep = sdk.ToolStep.capture(ctx.tools, agent), control = signal()
    const prompt = await ctx.systemPrompt.assemble({ scope: agent, agent, toolStep, signal: control, modelSelection: { provider: 'none', model: 'none' } })
    assert.deepEqual(prompt.tools.map(tool => tool.name), ['run_code'])
    const text = prompt.sections.find(section => section.name === 'tools:sdk').text
    const names = [...text.matchAll(/^tools[.]([a-z0-9_]+): /gmu)].map(match => match[1]).sort()
    return { text, names, async invoke(name, query, denied = false) {
      const id = 'program-' + programs.size, code = `/* ${id} */`, probe = { name, request: query }
      programs.set(code, probe)
      const batch = await ctx.tools.execute({ agent, toolStep, signal: control, calls: [{ type: 'tool-call', id, name: 'run_code',
        arguments: JSON.stringify({ code, description: 'Exercise the captured tool binding' }) }] })
      const outer = batch.results[0].result
      assert.equal(outer.isError, false, outer.error?.message)
      assert.deepEqual(probe.names, names, 'program bindings match the actual SDK for this step')
      const dispatches = agent.session.ownEvents().filter(event => event.type === 'tool/ptc-dispatch' && event.data.rootCallId === id)
      assert.deepEqual(dispatches.map(({ data }) => [data.parentCallId, data.name, data.isError]), [[id, name, denied]])
      assert.equal(!!probe.error, denied, probe.error?.message)
      if (denied) {
        assert.doesNotMatch(JSON.stringify([probe.error.message, dispatches[0].data.content]), /retained-run|PRIVATE_REPORT|observed-only/)
        return
      }
      assert.ok(probe.result instanceof PtcInspectableValue)
      assert.deepEqual(JSON.parse(probe.result.text), probe.result.value)
      return probe.result.value
    } }
  }
}

function checkPage(page, rows = [{ runId: run.runId, started: true, ended: true, outcome: 'completed', conflict: false }]) {
  assert.ok(typeof page.cursor === 'string' && page.cursor.length > 0)
  assert.deepEqual(page, { sessionId: 'child', coverage: 'observed-only', status: 'observed', gaps: [], more: false, cursor: page.cursor, rows })
}

test('the owner gets the same minimal direct-child receipt natively and inside run_code', installed, async t => {
  const fixture = await setup(t), { ctx, root } = fixture
  fixture.grant(root)
  const direct = await fixture.execute(reader, { request }, root)
  const capture = await mountProgram(ctx, root), step = await capture()
  assert.deepEqual(step.names, ['workflows_mapping', recommendation, reader])
  const args = step.text.match(/^tools[.]workflows_run_receipts: [(]args: ([^]*?)[)] => Promise</mu)?.[1]
  assert.ok(args?.includes('request:') && args.includes('sessionId:'))
  for (const key of ['runId', 'after', 'wait']) assert.ok(args.includes(key + '?:'), key)
  assert.equal(direct.isError, false, direct.error?.message)
  checkPage(direct.value)
  checkPage(await step.invoke(reader, request))
  const unchanged = await step.invoke(reader, { ...request, after: direct.value.cursor })
  checkPage(unchanged, [])
  assert.match(JSON.stringify(await step.invoke(recommendation, { action: 'help' })), /prepare/)
  await step.invoke(recommendation, request, true)
})

test('a managed reader gains no owner tools and a pinned program cannot reuse a withdrawn grant', installed, async t => {
  const fixture = await setup(t), { ctx, child } = fixture
  const capture = await mountProgram(ctx, child)
  assert.deepEqual((await capture()).names, [])
  fixture.grant(child)
  const prior = await capture()
  assert.deepEqual(prior.names, [reader])
  const page = await prior.invoke(reader, request)
  checkPage(page)
  fixture.revoke(child)
  assert.deepEqual((await capture()).names, [])
  await prior.invoke(reader, request, true)
  fixture.grant(child)
  await prior.invoke(reader, request, true)
  const fresh = await capture()
  assert.deepEqual(fresh.names, [reader])
  await fresh.invoke(reader, { ...request, after: page.cursor }, true)
  checkPage(await fresh.invoke(reader, { ...request, runId: run.runId }))
})

test('neither opt-in alone grants the reader or changes existing program bindings', installed, async t => {
  for (const options of [{ readerEnabled: false }, { runReceipts: false }]) {
    const fixture = await setup(t, options)
    fixture.grant(fixture.root)
    const capture = await mountProgram(fixture.ctx, fixture.root), step = await capture()
    assert.deepEqual(step.names, ['workflows_mapping', recommendation])
    assert.match(JSON.stringify(await step.invoke(recommendation, { action: 'help' })), /prepare/)
  }
})
