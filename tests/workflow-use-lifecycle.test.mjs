import { fakeWorkspaceRegistry } from './fixtures/workspace-registry.mjs'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { createRequire, registerHooks } from 'node:module'
import { pathToFileURL } from 'node:url'
import { join } from 'node:path'
import test from 'node:test'
import { loadStorageSdk } from './fixtures/storage-sdk.mjs'
import { operatorPeer } from './fixtures/peer.mjs'
import { createRuntime, host, loadSDK, mountedFixture, operator, policy, sdk, signal, teamFixture } from './fixtures/runtime-host.mjs'
import { createTestSession } from './fixtures/session-sdk.mjs'
const { WorkflowManager } = await import('../src/workflows/manager.ts')

const installed = { skip: !process.env.DSH_CONTROLS_HOST_ROOT && 'requires installed DSH tool-skill' }
const useTool = 'workflows_skill_use'
const useDomain = 'workflows_skill_uses'

async function skills(t, { cleanup = true, persistent } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'skill-uses-'))
  const sessions = []
  if (cleanup) t.after(async () => {
    // Node runs after hooks FIFO: drain the actual JSONL writer before removing its root.
    for (const close of sessions) await close()
    await rm(root, { recursive: true, force: true })
  })
  const path = join(root, 'source')
  for (const name of ['review', 'plan', 'notes']) {
    await mkdir(join(path, name), { recursive: true })
    const description = name === persistent ? '"[mode=persistent] Required method"' : `Use ${name}`
    await writeFile(join(path, name, 'SKILL.md'), `---\nname: ${name}\ndescription: ${description}\n---\n${name} body`)
  }
  return { root, path, sessions }
}

async function mount(t, { root, path }, seedUnits, storage) {
  let invalidate = () => {}, board
  const manager = new WorkflowManager('stable', () => invalidate(), assert.fail)
  t.after(() => manager.close())
  const f = await mountedFixture(t, { workspacePath: root, seedUnits, workflowManager: manager, async configureBeforeMount(input) {
    const { ctx } = input
    if (storage) {
      const { kv } = ctx.storage.backend.get('fixture')
      const open = kv.open.bind(kv)
      kv.open = async descriptor => {
        const unit = await open(descriptor)
        if (descriptor.name === useDomain) storage(unit)
        return unit
      }
    }
    board = teamFixture(input, { enabled: false })
    const route = { provider: 'fixture', model: 'fixture' }
    ctx.provide('tokenMeter', { measure(session) { return { logRevision: session.seq, totalTokens: session.surface.nodes.length * 100,
      nodes: session.surface.nodes.map(seq => ({ seq, tokens: 100 })) } }, estimateMessage: () => 100 })
    for (const a of [input.root, input.child]) {
      a.status = 'running'
      const events = a.session.ownEvents()
      a.session = createTestSession(a.id, [], a.session.header)
      for (const e of events) a.session.append(e.type, e.data)
      a.model = { current: () => route }
      a.session.append('request/header', { header: { config: route }, reason: 'initial' })
      a.session.append('request/context', { ...route, contextWindow: 128000 })
    }
    ctx.provide('workingDirectory', { ensure: async () => root, host: () => undefined })
    await ctx.plugin((await loadSDK('@deepseek-ai/dsh-skill')).default)
    await ctx.plugin(await loadSDK('@deepseek-ai/dsh-tool-skill'))
  } })
  f.ctx.skills.registerProvider(control => {
    invalidate = control.invalidate
    return manager.provider(async () => f.mounted.workflows)
  })
  const binding = { primary: 'local', local: { id: 'inline', name: 'Reference', path }, extras: [], winners: {} }
  if (!seedUnits) await f.mounted.workflows.save('W', { library: { sources: [], fallback: { primary: null, extras: [], winners: {} } }, binding }, 0)
  let step = 0
  const prepare = async (agent = f.root) => {
    const control = signal()
    const position = { turn: 1, step: ++step }
    const decision = await f.ctx.waterfall('agent/pre-step', { agent, signal: control, ...position, messages: [] }, async () => ({ kind: 'enter', messages: [] }))
    for (const message of decision.messages) agent.session.append('user/message', message, { surfaceOp: 'append' })
    await f.ctx.systemPrompt.assemble({ agent, scope: agent, signal: control })
  }
  return { ...f, board, prepare }
}

test('Skill management is registered without the retired personal role tool', installed, async t => {
  const f = await mount(t, await skills(t))
  await f.prepare()
  const { renderToolsSdk } = await loadSDK('@deepseek-ai/dsh-tool-registry-ptc')
  const step = sdk.ToolStep.capture(f.ctx.tools, f.root)
  const schemas = (await f.ctx.systemPrompt.assemble({ scope: f.root, toolStep: step })).tools
  const use = schemas.find(tool => tool.name === useTool)
  assert.ok(use)
  assert.equal(schemas.some(tool => tool.name === 'workflows_role'), false)
  assert.equal(f.ctx.tools.get('workflows_role'), undefined)
  assert.equal(f.ctx.tools.get('workflows_role', f.root), undefined)
  assert.doesNotMatch(renderToolsSdk(schemas), /tools\.workflows_role:/)
  const { estimateToolsTokens, estimateSystemMessage } = await loadSDK('@deepseek-ai/dsh-token-meter/estimate')
  const estimate = tools => estimateSystemMessage({ content: [{ type: 'text', text: renderToolsSdk(tools) }] })
  const rules = use.parameters.properties.request.description
  assert.doesNotMatch(use.description, /expectedRevision|operationId/)
  for (const action of ['list', 'select', 'reread', 'add', 'end', 'operation', 'expectedRevision', 'operationId']) {
    assert.ok(rules.includes(action))
    assert.ok(renderToolsSdk([use]).includes(action))
  }
  const withoutUse = schemas.filter(tool => tool !== use)
  t.diagnostic(`Temporary use: first-step DSH estimate native ${estimateToolsTokens({ tools: withoutUse })} → ${estimateToolsTokens({ tools: schemas })}; `
    + `PTC ${estimate(withoutUse)} → ${estimate(schemas)} tokens`)
})

test('a restored child can use Skills without inheriting collaboration tools from legacy settings', installed, async t => {
  const source = await skills(t)
  const first = await mount(t, source)
  await first.prepare(first.child)
  const read = await first.execute('skill', { name: 'review' }, first.child)
  assert.equal(read.value.content, 'review body')
  const picked = await first.execute(useTool, { request: pickUse('review', 'Check the draft') }, first.child)
  assert.equal(picked.value.status, 'selected')
  const units = first.snapshotUnits()
  const second = await mount(t, source, units)
  const { child, board } = second
  const list = async () => (await second.execute(useTool, { request: { action: 'list' } }, child)).value.uses
  await second.prepare(child)
  const restored = await list()
  assert.deepEqual(restored.map(use => use.useId), [picked.value.use.useId])
  const full = policy()
  const decisions = policy(undefined, { workspace: { enabled: true, decisionOnly: true } })
  await second.saveEnabledFixturePolicy(full)
  board.setMode(true)
  assert.deepEqual(await list(), restored)
  assert.equal(second.ctx.tools.get('workflows_controls', child), undefined)
  await second.runtime.savePolicy(operator, decisions, 1, signal())
  assert.deepEqual(await list(), restored)
  for (const agent of [second.root, child]) {
    for (const name of ['workflows_decision', 'workflows_window', 'workflows_mapping', 'workflows_record', 'workflows_recommendation']) {
      assert.equal(second.ctx.tools.get(name, agent), undefined, 'legacy decision-only settings must not grant ' + name)
    }
  }
  await second.runtime.savePolicy(operator, { ...full, extensionEnabled: false }, 2, signal())
  assert.deepEqual(await list(), restored)
})

const useCall = request => [useTool, { request }]
const pickUse = (skill, reason, operationId = 'first', expectedRevision = 0) =>
  ({ action: 'select', operationId, expectedRevision, skill, reason })
const section = messages => messages.filter(m => m.source?.kind === 'workflows-skill-use').map(m => m.content[0].text).join('\n')
function lastReceipt(run) {
  const result = run.session.ownEvents().findLast(e => e.type === 'tool/result').data.message
  assert.ok(!result.isError, JSON.stringify(result.content))
  return JSON.parse(result.content[0].text)
}

const persistence = persistentUse => ({ ...policy(undefined, { skills: { persistentUse } }), policyVersion: 2 })

const pair = ['alpha', 'beta']
const releaseBody = (skill, id) => `${id}-${skill}-start\n${id}-${skill}-middle\n${id}-${skill}-end`
async function releases(t, { omit, identical = false } = {}) {
  const source = await skills(t)
  const sources = []
  for (const [id, subdir] of [['one', 'v1.0.0'], ['two', 'v1.0.1']]) {
    const marker = identical ? 'one' : id
    sources.push({ id, subdir, versioned: true, name: 'Articles', path: source.path })
    for (const name of pair) {
      if (id === 'two' && omit === name) continue
      const dir = join(source.path, subdir, name)
      await mkdir(dir, { recursive: true })
      await writeFile(join(dir, 'SKILL.md'), `---\nname: ${name}\ndescription: Use ${name}\n---\n${releaseBody(name, marker)}`)
      await writeFile(join(dir, 'resource.txt'), `${marker}-${name}`)
    }
  }
  const library = { sources, fallback: { primary: null, extras: [], winners: {} } }
  const choose = (run, primary, revision) => run.workflows.save('W', { library, binding: { primary, extras: [], winners: {} } }, revision)
  return { source, choose, library }
}

const childReader = 'child-reader'
async function startReader(run, childId, ...calls) {
  run.childCalls.push(...calls)
  const child = await run.ctx.subagents.startActivation({ provider: 'controlled', label: 'Read', childId,
    parent: run.agent, prompt: [{ type: 'text', text: 'Begin.' }], maxDepth: 2, signal: signal(), delivery: 'caller' })
  try {
    assert.equal((await child.result).stopReason, 'completed')
  } finally { await child.dispose() }
}

async function resumeReader(run, ...calls) {
  return resumeChild(run, childReader, ...calls)
}

async function resumeChild(run, childId, ...calls) {
  const before = run.requests.length
  run.childCalls.push(...calls)
  const end = Promise.withResolvers()
  const remove = run.ctx.on('subagent/end', event => { if (event.id === childId) end.resolve(event) })
  try {
    await run.ctx.subagents.sendMessage(run.agent, childId, [{ type: 'text', text: 'Continue.' }], { signal: signal() })
    assert.equal((await end.promise).stopReason, 'completed')
  } finally { remove() }
  // The caller may deliberately be holding its own turn open during a child wake.
  const requests = run.requests.slice(before).filter(r => r.sessionId === childId)
  assert.equal(requests.length, calls.length + 1)
  return requests
}

const receipts = messages => messages.filter(m => m.role === 'tool').map(m => JSON.parse(m.content[0].text))
async function checkRelease(messages, id, names = pair) {
  const methods = messages.filter(m => m.source?.kind === 'workflows-skill-use' && m.source.form === 'method')
  assert.equal(methods.length, names.length, section(messages))
  for (const name of names) {
    const text = methods.find(m => m.content[0].text.startsWith(`Skill: ${name} `))?.content[0].text
    assert.ok(text, section(messages))
    const [, resources, ...body] = text.split('\n')
    assert.equal(body.join('\n'), releaseBody(name, id))
    const base = JSON.parse(resources.slice('Resource base: '.length))
    assert.equal(await readFile(join(base.path, 'resource.txt'), 'utf8'), `${id}-${name}`)
  }
}

const openAlpha = { ...pickUse('alpha', 'first'), required: pair }
const openBeta = { ...pickUse('beta', 'second', 'second', 1), required: pair }
const checkPair = useCall({ action: 'check', required: pair })
const listActive = useCall({ action: 'list' })

for (const cold of [false, true]) test(`first resumed child request refreshes both persistent methods before tools (${cold ? 'cold' : 'warm'})`, { ...installed, timeout: 20000 }, async t => {
  const { source, choose } = await releases(t)
  const options = { continuable: true, managed: true }
  let run = await loop(t, source, options)
  await choose(run, 'one', 1)
  await run.enableChildren()
  await startReader(run, 'unselected-reader')
  await startReader(run, childReader, useCall(openAlpha), useCall(openBeta))
  const [first, second] = receipts(run.requests.at(-1).messages)
  assert.equal(second.status, 'selected')
  const prepared = await resumeReader(run,
    useCall({ action: 'add', useId: first.use.useId, operationId: 'extra', reason: 'third', expectedRevision: 2 }), listActive)
  const prior = prepared.at(-1).messages
  const original = receipts(prior).at(-1)
  assert.equal(original.revision, 3)
  assert.equal(original.uses.length, 3)
  await checkRelease(prior, 'one')
  const previousStep = run.childSteps.at(-1)
  assert.ok(previousStep.createdAt)
  await choose(run, 'two', 2)
  if (cold) {
    await run.close()
    run = await loop(t, source, { ...options, resume: true })
    await run.enableChildren()
  }
  const offset = run.childSteps.length
  const [next, checked, listed] = await resumeReader(run, checkPair, listActive)
  assert.equal((await run.workflows.session(run.agent.id, 'W')).primary, 'two')
  const [before, after] = run.childSteps.slice(offset)
  assert.deepEqual(before, { id: childReader, createdAt: previousStep.createdAt, turn: previousStep.turn + 1, step: 1, tools: [] })
  assert.deepEqual(after, { ...before, step: 2, tools: [useTool] })
  await checkRelease(next.messages, 'two')
  assert.deepEqual(receipts(checked.messages).at(-1), { status: 'complete' })
  const moved = receipts(listed.messages).at(-1)
  assert.equal(moved.revision, 4)
  assert.equal(moved.uses.length, original.uses.length)
  const { version, source: origin } = moved.uses[0]
  assert.notEqual(version, first.use.version)
  assert.notEqual(origin, first.use.source)
  assert.deepEqual(moved.uses, original.uses.map(use => ({ ...use, version, source: origin })))
  for (const use of moved.uses) assert.ok(section(next.messages).includes(use.useId))
  const [steady, reread, replay, reused, stable] = await resumeReader(run,
    useCall({ action: 'reread', useId: first.use.useId }), useCall(openAlpha),
    ['skill', { name: 'alpha', mode: 'persistent', required: pair }], listActive)
  await checkRelease(steady.messages, 'two')
  const currentRead = receipts(reread.messages).at(-1)
  assert.deepEqual(currentRead.use, { ...first.use, version, source: origin })
  assert.equal(currentRead.body.state, 'verified')
  const historical = receipts(replay.messages).at(-1)
  assert.deepEqual(historical.use, first.use)
  assert.equal(historical.appliedRevision, 1)
  assert.notEqual(historical.body.state, 'verified')
  const compact = receipts(reused.messages).at(-1)
  assert.equal(compact.status, 'reused')
  assert.deepEqual(compact.use, { skill: first.use.skill, useId: first.use.useId, version, releaseVersion: 'v1.0.1' })
  assert.equal(compact.body.state, 'verified')
  assert.deepEqual(receipts(stable.messages).at(-1), moved)
  const [other] = await resumeChild(run, 'unselected-reader')
  assert.equal(section(other.messages), '')

  const end = (useId, expectedRevision) => useCall({ action: 'end', useId, operationId: `end${expectedRevision}`, expectedRevision })
  const [, partial, confirmed, closed, missing] = await resumeReader(run, end(first.use.useId, 4), checkPair,
    end(moved.uses[2].useId, 5), checkPair)
  await checkRelease(partial.messages, 'two')
  assert.equal(receipts(partial.messages).at(-1).remainingCount, 1)
  assert.deepEqual(receipts(confirmed.messages).at(-1), { status: 'complete' })
  assert.equal(receipts(closed.messages).at(-1).remainingCount, 0)
  assert.deepEqual(receipts(missing.messages).at(-1), { status: 'incomplete', missing: [{ skill: 'alpha', reason: 'not-selected' }] })
  await choose(run, 'one', 3)
  const [rollback, listing] = await resumeReader(run, listActive)
  await checkRelease(rollback.messages, 'one', ['beta'])
  assert.doesNotMatch(section(rollback.messages), /Skill: alpha|two-beta/)
  assert.deepEqual(receipts(listing.messages).at(-1).uses, [original.uses[1]])
})

async function choosePair(run, choose) {
  await choose(run, 'one', 1)
  const initial = await run.follow('Begin.', [useCall(openAlpha), useCall(openBeta), listActive])
  await checkRelease(initial, 'one')
  return lastReceipt(run).uses
}

for (const committed of [false, true]) {
  test(`persistent Skill refresh loses ${committed ? 'acknowledgement' : 'write'}: no mixed request or duplicate renewal on reopen`, installed, async t => {
    const { source, choose } = await releases(t)
    let armed = false, injected = false
    const run = await loop(t, source, { async interceptPut(name, put) {
      if (!armed || name !== useDomain) return put()
      armed = false
      if (committed) await put()
      injected = true
      throw new Error('Simulated storage interruption')
    } })
    const original = await choosePair(run, choose)
    await choose(run, 'two', 2)
    armed = true
    const partial = await run.follow('Continue.')
    assert.ok(injected)
    await checkRelease(partial, 'two', [])
    // I/O rejection latches the affected table until it is reopened.
    await run.close()
    const cold = await loop(t, source, { resume: true })
    await cold.follow('Continue.', [checkPair, listActive])
    await checkRelease(cold.requests[0].messages, 'two')
    const [check, active] = receipts(cold.requests.at(-1).messages).slice(-2)
    assert.deepEqual(check, { status: 'complete' })
    assert.equal(active.revision, 3)
    assert.deepEqual(active.uses.map(u => u.useId), original.map(u => u.useId))
    assert.notEqual(active.uses[0].source, original[0].source)
    const steady = await cold.follow('Continue.', [listActive])
    await checkRelease(steady, 'two')
    assert.deepEqual(lastReceipt(cold), active)
  })
}

for (const race of ['revoke', 'shadow']) test(`${race} after the new definition is read cancels the pending refresh before CAS`, installed, async t => {
  const { source, choose } = await releases(t)
  const writes = []
  const run = await loop(t, source, { interceptPut(name, put) {
    if (name === useDomain) writes.push(name)
    return put()
  } })
  await choose(run, 'one', 1)
  const before = await run.follow('Begin.', [useCall(openAlpha), useCall(openBeta), listActive])
  await checkRelease(before, 'one')
  const original = lastReceipt(run).uses
  assert.equal(writes.length, 2)
  await choose(run, 'two', 2)
  // At the native registry boundary, return the real lookup, but invalidate
  // its authorization or winner while the lookup is still in flight.
  const registry = run.ctx.skills
  const get = registry.get.bind(registry)
  let changed, remove
  registry.get = async (name, ...args) => {
    const definition = await get(name, ...args)
    if (name === 'beta' && !changed) {
      changed = definition.content
      if (race === 'revoke') run.deny('skill')
      else remove = run.shadow('alpha')
    }
    return definition
  }
  const interrupted = await run.follow('Continue.')
  registry.get = get
  assert.equal(changed, releaseBody('beta', 'two'))
  assert.equal(writes.length, 2)
  await checkRelease(interrupted, 'two', [])
  const next = await run.follow('Continue.', [useCall({ action: 'list', state: 'closed' })])
  await checkRelease(next, 'two', race === 'revoke' ? [] : ['beta'])
  const cause = race === 'revoke' ? 'access-revoked' : 'source-changed'
  assert.deepEqual(lastReceipt(run).uses, original.slice(0, race === 'revoke' ? 2 : 1).map(use => ({
    ...use, state: 'invalidated', cause, closedRevision: 3,
  })))
  remove?.()
})

test('a child follows the new stable release only on its first request after the parent becomes idle', { ...installed, timeout: 20000 }, async t => {
  const { source, library } = await releases(t)
  const run = await loop(t, source, { continuable: true })
  const binding = { primary: 'one', follow: ['one'], extras: [], winners: {} }
  await run.workflows.save('W', { library: { ...library, sources: library.sources.slice(0, 1) }, binding }, 1)
  await run.enableChildren()
  await startReader(run, childReader, useCall(openAlpha), useCall(openBeta), listActive)
  const initial = run.requests.at(-1).messages
  await checkRelease(initial, 'one')
  const original = receipts(initial).at(-1)
  const entered = Promise.withResolvers(), release = Promise.withResolvers()
  run.ctx.once('agent/request-finish', async () => { entered.resolve(); await release.promise })
  run.agent.followup(sdk.createUserMessage({ content: [{ type: 'text', text: 'Work.' }], source: { kind: 'user' } }))
  await entered.promise
  try {
    await run.workflows.save('W', { library, binding }, 2)
    const [busy, listed] = await resumeReader(run, listActive)
    assert.equal(run.agent.status, 'running')
    assert.equal((await run.workflows.session(run.agent.id, 'W')).primary, 'one')
    await checkRelease(busy.messages, 'one')
    assert.deepEqual(receipts(listed.messages).at(-1), original)
  } finally {
    release.resolve()
    await run.agent.whenIdle()
  }
  const [next, checked, listed] = await resumeReader(run, checkPair, listActive)
  assert.equal((await run.workflows.session(run.agent.id, 'W')).primary, 'two')
  await checkRelease(next.messages, 'two')
  assert.deepEqual(receipts(checked.messages).at(-1), { status: 'complete' })
  const active = receipts(listed.messages).at(-1)
  assert.equal(active.revision, original.revision + 1)
  assert.deepEqual(active.uses.map(u => u.useId), original.uses.map(u => u.useId))
})

test('persistent receipts and method headers follow the selected release without changing stored identities', installed, async t => {
  const { source, choose } = await releases(t)
  const run = await loop(t, source, { managed: true })
  await choose(run, 'one', 1)
  const messages = await run.follow('Keep alpha.', [['skill', { name: 'alpha', mode: 'persistent' }], listActive])
  const [opened, listed] = receipts(messages)
  const { useId, version } = listed.uses[0]
  assert.match(version, /^[a-f0-9]{64}$/)
  assert.deepEqual(opened.use, { skill: 'alpha', useId, version, releaseVersion: 'v1.0.0' })
  assert.ok(!('releaseVersion' in listed.uses[0]))
  assert.match(section(messages), /Skill: alpha \(workflow, v1\.0\.0\)\./)
})

for (const change of ['model', 'provider']) test(`${change} switch replaces Skill snapshots only inside the new step and survives cold resume`, installed, async t => {
  const source = await skills(t)
  const run = await loop(t, source)
  assert.match(section(await run.follow('Keep plan.', [useCall(pickUse('plan', 'Plan work'))])), /plan body/)
  const { session, agent } = run
  agent.model.select({ provider: 'fixture', model: 'fixture', [change]: 'other' })
  const start = session.ownEvents().length
  const messages = await run.follow('Continue on the new model.')
  const { assertReleasedV4Relationships } = await loadSDK('@deepseek-ai/dsh-session-format-v3-to-v4')
  const { KNOWN_SESSION_EVENT_TYPES } = await loadSDK('@deepseek-ai/dsh-session')
  const log = session.ownEvents()
  assertReleasedV4Relationships({ header: session.header, inheritedEventCount: 0, events: log }, KNOWN_SESSION_EVENT_TYPES)
  const events = log.slice(start)
  const opened = events.find(e => e.type === 'step/start')
  const closed = events.find(e => e.type === 'step/end')
  const replacements = events.filter(e => e.type === 'system/message' && e.sourceEventSeqs?.some(seq =>
    session.eventAt(seq).data.source?.kind === 'workflows-skill-use'))
  assert.equal(replacements.length, 2, 'withdraw both the method and its use baseline')
  for (const e of replacements) {
    assert.ok(e.seq > opened.seq, `system/message ${e.seq} preceded step/start ${opened.seq}`)
    assert.ok(e.seq < closed.seq)
    assert.equal(e.data.turn, opened.data.turn)
    assert.equal(e.data.step, opened.data.step)
  }
  assert.equal(session.requestHeader().config[change], 'other')
  assert.equal(section(messages).split('plan body').length, 2)
  await run.close()
  const cold = await loop(t, source, { resume: true })
  assert.match(section(await cold.follow('Continue after reopening.')), /plan body/)
})

test('a rejected model switch leaves the Skill snapshots untouched', installed, async t => {
  const run = await loop(t, await skills(t))
  assert.match(section(await run.follow('Keep plan.', [useCall(pickUse('plan', 'Plan work'))])), /plan body/)
  const { session, agent } = run
  agent.model.select({ provider: 'fixture', model: 'other' })
  const start = session.ownEvents().length
  run.beforeCommit(() => ({ kind: 'reject' }))
  agent.followup(sdk.createUserMessage({ content: [{ type: 'text', text: 'Blocked.' }], source: { kind: 'user' } }))
  await agent.whenIdle()
  const events = session.ownEvents().slice(start)
  assert.ok(events.some(e => e.type === 'turn/end' && e.data.reason.kind === 'blocked'))
  assert.ok(!events.some(e => e.type === 'step/start' || e.surfaceOp))
})

test('byte-identical releases still renew the origin and verify the reopened resource root', installed, async t => {
  const { source, choose } = await releases(t, { identical: true })
  const run = await loop(t, source)
  const original = await choosePair(run, choose)
  const oldRoot = (await run.ctx.skills.get('alpha', { scope: run.agent, cwd: source.root })).resourceBase.path
  await choose(run, 'two', 2)
  await run.close()
  const cold = await loop(t, source, { resume: true })
  await cold.follow('Continue.', [checkPair, listActive])
  const [next, checked] = cold.requests
  assert.equal((await cold.workflows.session(cold.agent.id, 'W')).primary, 'two')
  await checkRelease(next.messages, 'one') // Both releases have exactly the same bytes.
  assert.match(section(next.messages), /Skill: alpha \(workflow, v1\.0\.1\)\./)
  assert.ok(!section(next.messages).includes(oldRoot))
  const winner = await cold.ctx.skills.get('alpha', { scope: cold.agent, cwd: source.root })
  assert.ok(section(next.messages).includes(`Resource base: ${JSON.stringify(winner.resourceBase)}`))
  assert.deepEqual(receipts(checked.messages).at(-1), { status: 'complete' })
  const active = lastReceipt(cold)
  assert.equal(active.revision, 3)
  const origin = active.uses[0].source
  assert.notEqual(origin, original[0].source)
  assert.deepEqual(active.uses, original.map(use => ({ ...use, source: origin })))
})

test('removing beta in the next release retires only that reference, even after rollback', installed, async t => {
  const { source, choose } = await releases(t, { omit: 'beta' })
  const run = await loop(t, source)
  const original = await choosePair(run, choose)
  await choose(run, 'two', 2)
  const offset = run.requests.length
  await run.follow('Continue.', [checkPair, listActive, useCall({ action: 'list', state: 'closed' })])
  const [next, checked, listed] = run.requests.slice(offset)
  await checkRelease(next.messages, 'two', ['alpha'])
  const active = receipts(listed.messages).at(-1)
  assert.equal(active.revision, 3)
  assert.deepEqual(active.uses.map(use => use.useId), [original[0].useId])
  assert.deepEqual(active.uses[0].required, pair)
  assert.equal(receipts(checked.messages).at(-1).status, 'unknown')
  assert.deepEqual(lastReceipt(run).uses, [{ ...original[1], state: 'invalidated', cause: 'source-unavailable', closedRevision: 3 }])
  await choose(run, 'one', 3)
  const back = await run.follow('Continue.', [listActive])
  await checkRelease(back, 'one', ['alpha'])
  assert.deepEqual(lastReceipt(run).uses, [original[0]])
})

test('real PTC verifies only the new release after compaction and a first-step retry', installed, async t => {
  const { source, choose } = await releases(t)
  const run = await loop(t, source, { realPtc: true, managed: true })
  const program = (...calls) => [['run_code', { description: 'Check active methods',
    code: calls.map(([name, input]) => `await tools.${name}(${JSON.stringify(input)})`).join('\n') }]]
  const dispatch = () => run.session.ownEvents().filter(e => e.type === 'tool/ptc-dispatch' && e.data.name === useTool)
    .map(e => JSON.parse(e.data.content[0].text))
  await choose(run, 'one', 1)
  const first = await run.follow('Prepare.', program(useCall(openAlpha), useCall(openBeta), listActive))
  await checkRelease(first, 'one')
  const original = dispatch().at(-1)
  await run.follow('Keep working.')
  assert.ok(await run.compact())
  assert.equal(section(run.compactions.at(-1).messages), '')
  await choose(run, 'two', 2)
  const offset = run.requests.length
  run.retryNext()
  await run.follow('Continue.', program(checkPair, useCall({ action: 'reread', useId: original.uses[0].useId }), listActive))
  const [attempt, retry] = run.requests.slice(offset)
  await checkRelease(attempt.messages, 'two')
  // A changed peer section reissues the full native runtime-context on retry.
  const contexts = retry.messages.filter(m => m.source?.kind === 'runtime-context'
    && /Retain unrelated context|Changed on retry/.test(JSON.stringify(m.content)))
  assert.equal(contexts.length, 2)
  assert.match(JSON.stringify(contexts[0].content), /Retain unrelated context/)
  assert.match(JSON.stringify(contexts[1].content), /Changed on retry/)
  await checkRelease(retry.messages, 'two')
  const [checked, read, active] = dispatch().slice(-3)
  assert.deepEqual(checked, { status: 'complete' })
  assert.equal(read.body.state, 'verified')
  assert.equal(read.use.version, active.uses[0].version)
  assert.notEqual(read.use.version, original.uses[0].version)
  assert.equal(active.revision, 3)
  assert.deepEqual(active.uses.map(u => u.useId), original.uses.map(u => u.useId))
})

test('only current delivery can confirm a required set; checks do not change references', installed, async t => {
  const run = await loop(t, await skills(t))
  const check = required => useCall({ action: 'check', required })
  await run.follow('Choose.', [useCall(pickUse('notes', 'first'))])
  const { use } = lastReceipt(run)
  await run.follow('Mixed.', [check(['notes', 'review', 'missing'])])
  assert.deepEqual(lastReceipt(run), { status: 'unknown', reason: 'unverified', missing: [{ skill: 'review', reason: 'not-selected' }] })
  await run.follow('Current.', [check(['notes'])])
  assert.deepEqual(lastReceipt(run), { status: 'complete' })
  await run.follow('End.', [useCall({ action: 'end', operationId: 'done', expectedRevision: 1, useId: use.useId })])
  assert.equal(lastReceipt(run).revision, 2)
  await run.follow('No historical proof.', [check(['notes'])])
  assert.deepEqual(lastReceipt(run), { status: 'incomplete', missing: [{ skill: 'notes', reason: 'not-selected' }] })
})

test('a persistence toggle with no intervening model call retires closed history without changing the original exit', installed, async t => {
  const run = await loop(t, await skills(t))
  await run.follow('Choose.', [useCall(pickUse('notes', 'old use'))])
  const { useId } = lastReceipt(run).use
  const end = { action: 'end', operationId: 'done', expectedRevision: 1, useId }
  const retained = await run.follow('Finish.', [useCall(end)])
  assert.match(section(retained), /notes body[\s\S]*last use ended/)
  await run.runtime.savePolicy(operator, persistence(false), 0, signal())
  await run.runtime.savePolicy(operator, persistence(true), 1, signal())
  const after = await run.follow('Verify.', [useCall(end)])
  assert.doesNotMatch(section(after), /notes body|old use|last use ended/)
  assert.equal(lastReceipt(run).appliedRevision, 2)
  assert.equal(lastReceipt(run).current, 'ended')
  const active = await run.follow('Select again.', [useCall(pickUse('notes', 'new use', 'again', lastReceipt(run).revision))])
  assert.match(section(active), /notes body[\s\S]*new use/)
  assert.doesNotMatch(section(active), /old use/)
})

test('persistence off withdraws uses, not ordinary reads or history, and a quick reopen cannot revive them', installed, async t => {
  const run = await loop(t, await skills(t))
  await run.follow('Select.', [useCall(pickUse('notes', 'first'))])
  const { use: { useId } } = lastReceipt(run)
  await run.runtime.savePolicy(operator, persistence(false), 0, signal())
  const off = await run.follow('Verify.', [['skill', { name: 'review' }], useCall({ action: 'operation', operationId: 'first' })])
  assert.match(JSON.stringify(off), /review body/)
  assert.doesNotMatch(section(off), /notes body/)
  assert.equal(lastReceipt(run).cause, 'persistent-use-disabled')
  for (const request of [pickUse('notes', 'again', 'new', 2), { action: 'reread', useId }]) {
    await run.follow('No renewal.', [useCall(request)])
    assert.equal(run.session.ownEvents().findLast(e => e.type === 'tool/result').data.message.isError, true)
  }
  await run.follow('Close.', [useCall({ action: 'end', useId, operationId: 'close', expectedRevision: 2 })])
  assert.equal(lastReceipt(run).status, 'invalidated')
  await run.runtime.savePolicy(operator, persistence(true), 1, signal())
  const on = await run.follow('Verify again.', [useCall({ action: 'list' })])
  assert.deepEqual(lastReceipt(run).uses, [])
  assert.doesNotMatch(section(on), /notes body/)
})

test('unconfirmed use revocation prevents reopening after disabling persistence alone', installed, async t => {
  const source = await skills(t)
  const live = await mount(t, source)
  await live.prepare()
  assert.equal((await live.execute(useTool, { request: pickUse('notes', 'first') })).value.status, 'selected')
  const off = await mount(t, source, live.snapshotUnits(), unit => {
    unit.putRecord = async () => { throw new Error('injected revoke failure') }
  })
  const { TypertGatewayService } = await loadSDK('@deepseek-ai/dsh-api-gateway')
  const impactOf = f => {
    const gateway = new TypertGatewayService(f.ctx, {})
    return () => gateway.invoke({ namespace: 'workflowsControls', method: 'readLoaderImpact', args: {}, peer: f.peer, signal: signal() })
  }
  const impact = impactOf(off)
  assert.deepEqual(await impact(), { revision: 0, cleanup: 'none', incomplete: false, uses: [{ workspaceId: 'W', skill: 'notes', count: 1 }] })
  const { environments } = off.ctx.workspaceRegistry
  const valid = environments.unavailable
  environments.unavailable = async resources => resources
  try { assert.deepEqual(await impact(), { revision: 0, cleanup: 'none', incomplete: true, uses: [] }) }
  finally { environments.unavailable = valid }
  await off.runtime.savePolicy(operator, persistence(false), 0, signal())
  assert.deepEqual(await impact(), { revision: 1, cleanup: 'unknown', incomplete: true, uses: [] })
  await assert.rejects(off.runtime.savePolicy(operator, persistence(true), 1, signal()), /cleanup is unconfirmed/)
  const state = off.snapshotUnits()
  assert.deepEqual([...state.get(useDomain).values()].map(row => row.changes.map(r => r.action)), [['select']])
  const reopened = await mount(t, source, state)
  const again = impactOf(reopened)
  assert.deepEqual(await again(), { revision: 1, cleanup: 'confirmed', incomplete: false, uses: [] })
  await reopened.runtime.savePolicy(operator, persistence(true), 1, signal())
  assert.deepEqual(await again(), { revision: 2, cleanup: 'none', incomplete: false, uses: [] })
  await reopened.prepare()
  const previous = await reopened.execute(useTool, { request: { action: 'operation', operationId: 'first' } })
  assert.equal(previous.value.cause, 'persistent-use-disabled')
})

test('temporary dependencies last only through their declaring use, even when a second use remains', installed, async t => {
  const run = await loop(t, await skills(t))
  const first = { ...pickUse('review', 'Check'), required: ['review', 'notes'] }
  const before = await run.follow('Choose.', [useCall(first)])
  const { use: { useId } } = lastReceipt(run)
  assert.match(section(before), /notes: not selected/)
  await run.follow('Retry.', [useCall(first)])
  assert.equal(lastReceipt(run).revision, 1)
  await run.follow('Wrong retry.', [useCall({ ...first, required: ['plan'] })])
  assert.ok(run.session.ownEvents().findLast(e => e.type === 'tool/result').data.message.isError)
  await run.follow('Keep independently.', [useCall({ action: 'add', useId, reason: 'second', expectedRevision: 1, operationId: 'extra' })])
  assert.equal(lastReceipt(run).use.required, undefined)
  const after = await run.follow('Release pair.', [useCall({ action: 'end', useId, expectedRevision: 2, operationId: 'end' })])
  assert.match(section(after), /not selected[\s\S]*notes: previous dependency gap cleared/)
  assert.match(section(after), /review body/)
})

test('a lost compact loader receipt can be queried and replayed after reopening without changing the reference', installed, async t => {
  const source = await skills(t)
  const start = await loop(t, source, { managed: true })
  const args = { name: 'plan', mode: 'persistent', required: ['plan', 'review'] }
  const lose = start.ctx.on('tools/post-execute', async (exec, result, next) => {
    if (exec.name === useTool && !result.isError) throw new Error('lost acknowledgement fixture')
    return next()
  })
  const after = await start.follow('Keep the method.', [['skill', args]])
  lose()
  const events = start.session.ownEvents()
  const call = events.findLast(e => e.type === 'tool/call' && e.data.name === 'skill').data
  const message = events.findLast(e => e.type === 'tool/result').data.message
  assert.equal(message.isError, true)
  const failure = message.content[0].text
  assert.match(failure, /Outcome unknown/)
  assert.doesNotMatch(failure, /lost acknowledgement fixture|plan body/)
  const operationId = failure.match(/Operation: (load-[a-zA-Z0-9_-]{43})/)[1]
  assert.match(section(after), /plan body/)
  await start.close()
  const cold = await loop(t, source, { managed: true, resume: true })
  await cold.follow('Verify.', [useCall({ action: 'operation', operationId })])
  const receipt = lastReceipt(cold)
  assert.equal(receipt.status, 'selected')
  assert.equal(receipt.revision, 1)
  assert.deepEqual(receipt.use.required, ['plan', 'review'])
  // Replay the original model call identity via the official native pipeline.
  const { agent, ctx } = cold
  const repeat = async input => (await ctx.tools.execute({ agent, signal: signal(), toolStep: sdk.ToolStep.capture(ctx.tools, agent),
    log: { turn: call.turn, step: call.step },
    calls: [{ type: 'tool-call', name: 'skill', id: call.callId, arguments: JSON.stringify(input) }],
  })).results[0].result
  const same = await repeat(args)
  assert.equal(same.value?.operationId, operationId, same.error?.message)
  assert.equal(same.value.use.useId, receipt.use.useId)
  const conflict = await repeat({ ...args, name: 'review' })
  assert.match(conflict.error.message, /Operation ID already used/)
  await cold.follow('Check references.', [useCall({ action: 'list' })])
  assert.equal(lastReceipt(cold).revision, 1)
  assert.deepEqual(lastReceipt(cold).uses.map(u => u.useId), [receipt.use.useId])
})

const previousRoot = process.env.DSH_WORKFLOWS_PREVIOUS_ROOT
test('the 0.15 loader can displace an active body and register an invisible one; current admission preserves the row', {
  skip: installed.skip || (!previousRoot && 'set DSH_WORKFLOWS_PREVIOUS_ROOT to the exact 0.15.0 package'),
}, async t => {
  // Both the bundle and its AgentLoop must use the CLI declared by the old package.
  const hostRoot = process.env.DSH_CONTROLS_OLD_HOST_ROOT
  assert.ok(hostRoot, 'set DSH_CONTROLS_OLD_HOST_ROOT to the CLI for 0.15.0')
  const old = pathToFileURL(join(previousRoot, 'lib') + '/')
  const local = createRequire(import.meta.url)
  const manifest = local(join(previousRoot, 'package.json'))
  assert.equal(manifest.version, '0.15.0')
  const cli = createRequire(join(hostRoot, 'package.json'))
  assert.equal(cli('./package.json').version, manifest.engines.dsh)
  assert.equal(local('yaml/package.json').version, manifest.dependencies.yaml)
  const loadOld = name => import(pathToFileURL(cli.resolve(name)).href)
  const hook = registerHooks({ resolve(name, context, next) {
    if (context.parentURL?.startsWith(old.href) && (name.startsWith('@deepseek-ai/') || name === 'zod' || name === 'yaml')) {
      return { url: pathToFileURL((name === 'yaml' ? local : cli).resolve(name)).href, shortCircuit: true }
    }
    return next(name, context)
  } })
  t.after(() => hook.deregister())
  const version = { host: await import(new URL('host.js', old)), ...await import(new URL('runtime.js', old)),
    ...await import(new URL('workflows/manager.js', old)), hostRoot, loadSDK: loadOld,
    sdk: Object.assign({}, ...await Promise.all([
      'cordis', 'dsh-storage-domain', 'dsh-tools', 'dsh-tools/pipeline', 'dsh-system-prompt',
      'dsh-typert-registry', 'dsh-llm', 'dsh-session-projection',
    ].map(name => loadOld('@deepseek-ai/' + name)))),
    workspaceRegistry(workspace) {
      const row = { ...workspace, title: workspace.id, status: async () => 'ok' }
      return { list: () => [row], get: id => id === row.id ? row : undefined,
        resolveByPath: async path => path === row.path ? row : undefined }
    },
  }
  const source = await skills(t)
  for (const [name, length] of [['notes', 65537], ['plan', 31000], ['review', 36000]]) {
    await writeFile(join(source.path, name, 'SKILL.md'), `---\nname: ${name}\ndescription: Read.\n---\nBEGIN-${name}${'x'.repeat(length)}END-${name}`)
  }
  const legacy = await loop(t, source, { version })
  const initial = await legacy.follow('Start.', [useCall(pickUse('review', 'First'))])
  const { use: { useId } } = lastReceipt(legacy)
  assert.match(section(initial), /END-review/)
  const displaced = await legacy.follow('Add.', [useCall(pickUse('plan', 'Second', 'second', 1))])
  assert.match(section(displaced), /END-plan/)
  assert.doesNotMatch(section(displaced), /BEGIN-review/)
  const oversized = await legacy.follow('Again.', [useCall(pickUse('notes', 'Third', 'third', 2))])
  assert.equal(lastReceipt(legacy).status, 'selected')
  assert.doesNotMatch(section(oversized), /BEGIN-notes/)
  await legacy.close()
  const upgraded = await loop(t, source, { resume: true })
  const after = await upgraded.follow('Audit.', [useCall({ action: 'list' })])
  assert.deepEqual(lastReceipt(upgraded).uses.map(r => r.operationId), ['first', 'second', 'third'])
  assert.equal(lastReceipt(upgraded).revision, 3)
  for (const name of ['review', 'plan', 'notes']) assert.match(section(after), new RegExp(`BEGIN-${name}x+END-${name}`))
  await upgraded.follow('Release.', [useCall({ action: 'end', operationId: 'close', expectedRevision: 3, useId })])
  assert.equal(lastReceipt(upgraded).status, 'ended')
  await upgraded.close()
  const cold = await loop(t, source, { resume: true })
  await cold.follow('Query.', [useCall({ action: 'operation', operationId: 'first' })])
  assert.equal(lastReceipt(cold).current, 'ended')
  assert.equal(lastReceipt(cold).revision, 4)
  assert.equal(lastReceipt(cold).use.useId, useId)
})

test('PTC list advances by complete long declarations; operations, exits and errors stay bounded', installed, async t => {
  const run = await loop(t, await skills(t), { realPtc: true })
  const code = [
    "const uses = request => tools.workflows_skill_use({ request })",
    "const required = Array.from({length: 32}, (_, i) => 'item-' + i + '-' + 'x'.repeat(115))",
    "const seed = await uses({action:'select', skill:'plan', reason:'first', required, operationId:'seed', expectedRevision:0})",
    "const useId = seed.use.useId",
    "for (let i = 1; i < 7; i++) await uses({action:'add', useId, required, operationId:'op'+i, reason:'keep', expectedRevision:i})",
    "let offset = 0",
    "while (offset !== null) { const page = await uses({action:'list', offset}); offset = page.nextOffset }",
    "await uses({action:'operation', operationId:'seed'})",
    "await uses({action:'end', operationId:'exit', expectedRevision:7, useId})",
    "try { await uses({action:'select', operationId:'bad', skill:'private', reason:'x'.repeat(121), expectedRevision:8}) } catch {}",
  ].join('\n')
  await run.follow('Large declarations.', [['run_code', { code, description: 'List complete declarations' }]])
  const events = run.session.ownEvents().filter(e => e.type === 'tool/ptc-dispatch' && e.data.name === useTool)
  assert.equal(events.length, 17)
  for (const event of events) assert.ok(Buffer.byteLength(JSON.stringify(event.data.content)) <= 8192)
  const error = events.pop().data
  assert.equal(error.isError, true)
  assert.doesNotMatch(JSON.stringify(error.content), /private|item-0/)
  const receipts = events.map(e => JSON.parse(e.data.content[0].text))
  const pages = receipts.filter(r => r.status === 'ok')
  assert.deepEqual(pages.map(r => r.nextOffset), [1, 2, 3, 4, 5, 6, null])
  assert.deepEqual(pages.flatMap(p => p.uses.map(u => u.operationId)), ['seed', 'op1', 'op2', 'op3', 'op4', 'op5', 'op6'])
  for (const page of pages) assert.equal(page.uses[0].required.length, 32)
  assert.deepEqual(receipts.at(-2).use, receipts[0].use)
  assert.equal(receipts.at(-1).remainingCount, 6)
})

test('compacted histories cross both loader modes without changing the active reference or replaying stale directions', installed, async t => {
  for (const realPtc of [false, true]) {
    const source = await skills(t)
    const start = await loop(t, source, { realPtc, managed: true })
    const args = { name: 'plan', mode: 'persistent' }
    const first = await start.follow('Keep the method.', [realPtc
      ? ['run_code', { description: 'Keep the method across resumes', code: `await tools.skill(${JSON.stringify(args)})` }]
      : ['skill', args]])
    assert.match(section(first), /plan body/)
    const receipt = realPtc ? JSON.parse(start.session.ownEvents().findLast(e => e.type === 'tool/ptc-dispatch').data.content[0].text)
      : lastReceipt(start)
    const catalog = messages => messages.findLast(m => m.source?.kind === 'skill-catalog')?.content[0].text
    assert.match(catalog(first), /MUST load with/)
    let prior = start
    for (const managed of [false, true]) {
      await prior.follow('Retain this turn.')
      assert.ok(await prior.compact())
      assert.equal(section(prior.compactions.at(-1).messages), '')
      await prior.close()
      const cold = await loop(t, source, { resume: true, realPtc, managed })
      prior = cold
      const args = { request: { action: 'operation', operationId: receipt.operationId } }
      const messages = await cold.follow('Verify.', [realPtc
        ? ['run_code', { description: 'Check the reference', code: `await tools.workflows_skill_use(${JSON.stringify(args)})` }]
        : [useTool, args]])
      const now = realPtc ? JSON.parse(cold.session.ownEvents().findLast(e => e.type === 'tool/ptc-dispatch').data.content[0].text)
        : lastReceipt(cold)
      assert.equal(now.use.useId, receipt.use.useId)
      assert.equal(now.revision, 1)
      assert.equal(now.current, 'active')
      assert.equal(section(messages).split('plan body').length, 2)
      assert.equal(catalog(messages).includes('MUST load with'), managed)
    }
  }
})

test('last exit leaves the original body as inactive history without rewriting it or the exit notice', installed, async t => {
  const run = await loop(t, await skills(t))
  const messages = await run.follow('Audit references.', [useCall(pickUse('notes', 'Audit references'))])
  const first = lastReceipt(run)
  assert.equal(first.status, 'selected')
  assert.doesNotMatch(JSON.stringify(first), /notes body|skill-uses-/)
  assert.equal(section(messages).split('notes body').length, 2)
  assert.match(section(messages), /Audit references/)
  const end = await run.follow('Finish.', [useCall({ action: 'end', operationId: 'finish', expectedRevision: 1, useId: first.use.useId })])
  assert.equal(lastReceipt(run).status, 'ended')
  assert.match(section(end), /notes.*last use ended/i)
  const all = JSON.stringify(end.map(m => m.content))
  assert.match(all, /notes body/)
  const managed = list => list.filter(m => m.source?.kind === 'workflows-skill-use')
  assert.deepEqual(managed(end).slice(0, -1), managed(messages))
  assert.deepEqual(managed(await run.follow('No change.')), managed(end))
  await run.follow('Check.', [useCall({ action: 'check', required: ['notes'] })])
  assert.equal(lastReceipt(run).status, 'incomplete')
  assert.match(all, /Retain unrelated context/)
})

test('temporary uses share one body, reread without debt and cannot close a later selection', installed, async t => {
  const run = await loop(t, await skills(t))
  const counts = []
  async function step(request) {
    const messages = await run.follow('Next decision.', [useCall(request)])
    const receipt = lastReceipt(run)
    counts.push(section(messages).split('notes body').length - 1)
    const methods = messages.filter(m => m.source?.kind === 'workflows-skill-use' && m.source.form === 'method')
    return { ...receipt, text: section(messages), methods }
  }
  const first = await step(pickUse('notes', 'First reason'))
  const useId = first.use.useId
  const again = await step({ action: 'reread', useId })
  assert.deepEqual(again.use, first.use)
  assert.equal(again.revision, 1)
  const add = { action: 'add', operationId: 'second', expectedRevision: 1, useId, reason: 'Second reason' }
  const second = await step(add)
  assert.notEqual(second.use.useId, useId)
  assert.equal(first.methods.length, 1)
  assert.equal(first.methods[0].source.formatVersion, 2)
  assert.deepEqual(second.methods, first.methods)
  assert.doesNotMatch(JSON.stringify(first.methods), /First reason|Second reason/)
  assert.match(second.text, /First reason[\s\S]*Second reason/)
  const end = (useId, expectedRevision) => ({ action: 'end', operationId: `end-${expectedRevision}`, expectedRevision, useId })
  const partial = await step(end(useId, 2))
  assert.deepEqual(partial.remaining, [second.use])
  assert.deepEqual(partial.methods, first.methods)
  assert.ok(partial.text.includes(`${useId}: inactive.`))
  assert.match(partial.text, /Second reason/)
  const finish = end(second.use.useId, 3)
  assert.deepEqual((await step(finish)).remaining, [])
  assert.deepEqual(counts, [1, 1, 1, 1, 1])
  const third = await step(pickUse('notes', 'New reason', 'third', 4))
  const replay = await step(finish)
  assert.equal(replay.appliedRevision, 4)
  assert.equal(replay.revision, 5)
  assert.deepEqual(replay.remaining, [third.use])
  assert.deepEqual(third.methods, first.methods)
  assert.match(replay.text, /last use ended[\s\S]*Changes r5[\s\S]*New reason/)
  assert.equal(replay.text, third.text)
  assert.match(replay.text, /New reason/)
  const original = await step({ action: 'operation', operationId: 'second' })
  assert.equal(original.appliedRevision, 2)
  assert.equal(original.current, 'ended')
  const list = await step({ action: 'list' })
  assert.deepEqual(list.uses.map(u => u.useId), [third.use.useId])
  const closed = await step({ action: 'list', state: 'closed' })
  assert.deepEqual(closed.uses.map(u => u.state), ['ended', 'ended'])
})

test('AgentLoop persistent authoring activates only after the managed body is actually supplied', installed, async t => {
  const run = await loop(t, await skills(t), { managed: true, editing: true })
  const name = 'workflow-authoring', edit = 'workflows_edit'
  await run.workflows.setAuthoring('W', true, 1)
  const seen = []
  run.ctx.on('system-prompt/assemble', async (_, { agent, toolStep }, next) => {
    if (agent === run.agent && toolStep) seen.push(toolStep.declarations.some(d => d.name === edit))
    return next()
  })
  const messages = await run.follow('Keep authoring.', [['skill', { name, mode: 'persistent' }], ['fixture_action', {}],
    [edit, { operation: 'resolve', path: 'draft' }]])
  assert.ok(messages.some(m => m.source?.kind === 'workflows-skill-use' && m.source.form === 'method'
    && m.content.some(b => b.text?.includes(edit))))
  assert.deepEqual(seen, [false, false, true, true])
  assert.match(messages.findLast(m => m.role === 'tool').content[0].text, /not_required/)
})

for (const managed of [false, true]) for (const realPtc of [false, true]) {
  test(`AgentLoop ${realPtc ? 'PTC' : 'standard'} ${managed ? 'enhanced' : 'native'} offers editing only after showing the built-in authoring Skill`, installed, async t => {
    const source = await skills(t)
    const run = await loop(t, source, { realPtc, managed, editing: true })
    const name = 'workflow-authoring', edit = 'workflows_edit'
    await run.workflows.setAuthoring('W', true, 1)
    const seen = []
    run.ctx.on('system-prompt/assemble', async (_, { agent, toolStep }, next) => {
      const prompt = await next()
      if (agent === run.agent && toolStep) seen.push(realPtc
        ? prompt.sections.some(s => s.name === 'tools:sdk' && s.text.includes('tools.workflows_edit'))
        : toolStep.declarations.some(tool => tool.name === edit))
      return prompt
    })
    const call = (tool, args) => realPtc ? ['run_code', { description: 'Inspect the authoring result',
      code: `inspect(await tools.${tool}(${JSON.stringify(args)}))` }] : [tool, args]
    const first = await run.follow('Check the catalog only.')
    assert.ok(first.some(m => m.source?.kind === 'skill-catalog' && m.source.entries.some(e => e.name === name)))
    assert.deepEqual(seen, [false])
    if (realPtc) await run.follow('Store without showing.', [['run_code', { description: 'Load without displaying the result',
      code: `await tools.skill({ name: "${name}" })` }]])
    const messages = await run.follow('Read the authoring Skill and check the draft.', [call('skill', { name }),
      call(edit, { operation: 'resolve', path: 'draft' })])
    const results = messages.filter(m => m.role === 'tool').slice(-2)
    assert.match(results[0].content[0].text, /workflows_edit/)
    assert.deepEqual(seen, realPtc ? [false, false, false, false, true, true] : [false, false, true, true])
    assert.match(results[1].content[0].text, /not_required/)
    // The next request can be in a later turn. Releasing our own pinned
    // workflow at idle is not evidence of a different authoring provider.
    const next = await run.follow('Check again after idle.', [call(edit, { operation: 'resolve', path: 'draft' })])
    assert.deepEqual(seen.slice(-2), [true, true])
    assert.match(next.findLast(m => m.role === 'tool').content[0].text, /not_required/)
  })
}

for (const realPtc of [false, true]) test(`AgentLoop ${realPtc ? 'PTC' : 'standard'} retains only verified Skill outputs, never replaying a revoked source`, installed, async t => {
  const source = await skills(t)
  const ordinary = join(source.root, 'ordinary')
  const directory = join(ordinary, 'audit')
  await mkdir(directory, { recursive: true })
  const body = 'Begin the ledger audit.\nUse the local checklist.\nFinish the ledger audit.'
  await writeFile(join(directory, 'SKILL.md'), `---\nname: audit\ndescription: Audit a ledger\n---\n${body}`)
  const run = await loop(t, source, { realPtc, ordinary })
  const call = (name, args) => realPtc ? ['run_code', { description: 'Inspect the exact skill read',
    code: name === 'skill' ? `inspect((await tools.skill(${JSON.stringify(args)})).content); inspect(42)`
      : `inspect(await tools.${name}(${JSON.stringify(args)}))` }] : [name, args]
  const count = (messages, body) => messages.flatMap(m => m.content.map(b => b.text)).join('\n').split(body).length - 1
  for (const [name, content] of [['review', 'review body'], ['audit', body]]) {
    const read = call('skill', { name })
    const twice = await run.follow('Load two copies.', [read, read])
    assert.equal(count(twice, content), 1, JSON.stringify(twice.filter(m => m.role === 'tool')))
    const original = run.session.ownEvents().filter(e => e.type === 'tool/result' && e.surfaceOp === 'append')
    assert.equal(count(original.map(e => e.data.message), content), 2)
  }
  const shadow = await run.shadowFile('audit')
  const unverified = await run.follow('Read the runtime winner.', [call('skill', { name: 'audit' })])
  assert.equal(count(unverified, body), 2, 'matching a directory and content cannot prove filesystem provenance')
  shadow()
  await run.compact()
  const restored = await run.follow('After compaction.', [call('skill', { name: 'audit' })])
  assert.equal(count(restored, body), 1)
  const selected = await run.follow('Use the audit method.', [call(useTool, { request: pickUse('audit', 'Check receipts') })])
  const index = restored.findIndex(m => m.role === 'tool' && count([m], body) === 1)
  assert.ok(index >= 0)
  const managed = messages => messages.filter(m => m.source?.kind === 'workflows-skill-use' && m.source.form === 'method')
  const reopened = await run.follow('Read during persistent use.', [call('skill', { name: 'audit' })])
  for (const batch of [selected, reopened]) {
    assert.equal(count(batch, body), 2)
    assert.deepEqual(batch[index], restored[index])
    assert.equal(count(managed(batch), body), 1)
  }
  assert.deepEqual(managed(reopened), managed(selected))
  const release = run.deny('skill')
  const denied = await run.follow('No more Skills.')
  assert.deepEqual(denied[index], restored[index])
  assert.equal(count(denied, body), 1)
  assert.deepEqual(managed(denied), [])
  release()
  const reread = await run.follow('Read anew.', [call('skill', { name: 'audit' })])
  assert.deepEqual(reread[index], restored[index])
  assert.deepEqual(managed(reread), [])
})

test('temporary use from ordinary filesystem through real PTC works without inspect and stops on version change', installed, async t => {
  const source = await skills(t)
  const ordinary = join(source.root, 'ordinary')
  const directory = join(ordinary, 'audit')
  await mkdir(directory, { recursive: true })
  const write = body => writeFile(join(directory, 'SKILL.md'), `---\nname: audit\ndescription: Audit a ledger\n---\n${body}`)
  const body = 'Begin the ledger audit.\nUse the local checklist.\nFinish the ledger audit.'
  await write(body)
  const run = await loop(t, source, { realPtc: true, ordinary })
  const request = pickUse('audit', 'Check receipts')
  const code = `await tools.workflows_skill_use(${JSON.stringify({ request })})`
  const after = await run.follow('Check.', [['run_code', { code, description: 'Select audit for local checks' }]])
  const events = run.session.ownEvents()
  const inner = events.find(e => e.type === 'tool/ptc-dispatch' && e.data.name === useTool)?.data
  assert.ok(inner && !inner.isError, JSON.stringify(inner?.content))
  assert.equal(JSON.parse(inner.content[0].text).use.kind, 'ordinary')
  assert.doesNotMatch(JSON.stringify(events.find(e => e.type === 'tool/result').data.message.content), /Check receipts|ledger audit|selected/)
  assert.equal(section(after).split(body).length, 2)
  assert.ok(section(after).includes(directory))
  await write('Changed method.')
  const changed = await run.follow('Continue.')
  assert.match(section(changed), /invalidated.*source-changed/)
  assert.doesNotMatch(section(changed), /ledger audit|Changed method/)
  await write(body)
  assert.doesNotMatch(section(await run.follow('Check again.')), /ledger audit/)
  await run.close()
  const cold = await loop(t, source, { resume: true, ordinary, realPtc: true })
  const check = `await tools.workflows_skill_use({request: {action: 'operation', operationId: 'first'}})`
  const result = await cold.follow('Check the original use.', [['run_code', { code: check, description: 'Look up original selection after reopen' }]])
  const query = cold.session.ownEvents().findLast(e => e.type === 'tool/ptc-dispatch' && e.data.name === useTool).data
  assert.equal(JSON.parse(query.content[0].text).cause, 'source-changed')
  assert.equal(section(result), section(changed), 'reopening does not append another invalidation')
  assert.doesNotMatch(section(result), /ledger audit|Changed method/)
})

test('only a committed summary clears the inactive tail; a retained active body keeps its identity', installed, async t => {
  const source = await skills(t)
  // Keep the expired message outside the summary range, even after the <14k pressure filler.
  const options = { nativePressure: true, retainTokens: 24000, window: 110000, ordinary: await localSkill(source, 'invoice') }
  const run = await loop(t, source, options)
  for (let i = 0; i < 5; i++) await run.follow('Earlier work. '.repeat(3800))
  await run.follow('Start.', [useCall(pickUse('notes', 'First'))])
  const { useId } = lastReceipt(run).use
  const before = await run.follow('Change.', [useCall(pickUse('invoice', 'Second', 'second', 1)),
    useCall({ action: 'end', useId, operationId: 'stop', expectedRevision: 2 })])
  assert.match(section(before), /notes body[\s\S]*last use ended/)
  const body = list => list.find(m => m.source?.form === 'method' && m.content[0].text.includes('Invoice checklist'))
  assert.ok(body(before))
  const { tokenMeter, compaction } = run.ctx
  const room = 110000 - compaction.config.headroomTokens - tokenMeter.measure(run.session).totalTokens
  assert.ok(room > 8 && room < 14000, String(room))
  run.session.append('user/message', sdk.createUserMessage({ source: { kind: 'user' },
    content: [{ type: 'text', text: 'P'.repeat(4 * (room - 8)) }] }), { surfaceOp: 'append' })
  assert.equal(tokenMeter.measure(run.session).totalTokens, 110000 - compaction.config.headroomTokens)
  const after = await run.follow('Continue.', [useCall({ action: 'check', required: ['invoice'] })])
  assert.equal(lastReceipt(run).status, 'complete')
  assert.equal(run.compactions.length, 1)
  assert.equal(section(run.compactions[0].messages), '')
  const expired = before.find(m => m.source?.form === 'method' && m.content[0].text.includes('notes body'))
  const events = run.session.ownEvents()
  const summary = events.findLast(e => e.type === 'compaction/summary')
  const seq = events.find(e => e.type === 'user/message' && e.data.id === expired.id).seq
  assert.ok(!summary.data.shadowedSeqs.includes(seq))
  assert.deepEqual(body(after), body(before))
  assert.doesNotMatch(section(after), /notes body|last use ended/)
  assert.equal(section(await run.follow('No change.')), section(after))
  await run.follow('Active.', [useCall({ action: 'list' })])
  const later = await run.follow('End later.', [useCall({ action: 'end', operationId: 'later', expectedRevision: 3,
    useId: lastReceipt(run).uses[0].useId })])
  assert.deepEqual(body(later), body(before))
  await run.close()
  const cold = await loop(t, source, { ...options, resume: true })
  const inactive = await cold.follow('Reopen.', [useCall({ action: 'check', required: ['invoice'] })])
  assert.equal(lastReceipt(cold).status, 'incomplete')
  assert.deepEqual(body(inactive), body(before))
  await cold.close()
})

test('temporary use survives real compaction and cold resume, never a fork or revocation', installed, async t => {
  const source = await skills(t)
  const run = await loop(t, source)
  const native = await run.follow('/notes for this decision', [['skill', { name: 'review' }], useCall({ action: 'list' })])
  assert.ok(native.some(m => m.source?.kind === 'skill-invocation' && JSON.stringify(m.content).includes('notes body')))
  assert.match(JSON.stringify(native), /review body/)
  assert.deepEqual(lastReceipt(run).uses, [])
  assert.equal(section(native), '')
  const active = await run.follow('Plan work.', [useCall(pickUse('plan', 'Plan the audit'))])
  assert.match(section(active), /plan body/)
  await run.follow('Ordinary input to retain.')
  assert.ok(await run.compact())
  assert.equal(run.compactions.length, 1)
  assert.equal(section(run.compactions[0].messages), '')
  assert.match(section(await run.follow('After compaction.')), /plan body/)
  await run.close()
  const cold = await loop(t, source, { resume: true })
  assert.equal(section(await cold.follow('Cold resume.')).split('plan body').length, 2)
  const fork = await cold.fork()
  assert.equal(section(await cold.follow('Other session.', [], fork)), '')
  const restore = cold.deny('skill')
  assert.doesNotMatch(section(await cold.follow('No native Skill.')), /plan body/)
  restore()
  assert.doesNotMatch(section(await cold.follow('Restore permission.', [useCall({ action: 'list', state: 'closed' })])), /plan body/)
  assert.equal(lastReceipt(cold).uses[0].state, 'invalidated')
  assert.equal(lastReceipt(cold).uses[0].cause, 'access-revoked')
  await cold.follow('New work.', [useCall(pickUse('plan', 'Review methods', 'pick2', 2))])
  assert.equal(lastReceipt(cold).status, 'selected')
  await cold.runtime.savePolicy(operator, policy(undefined, { skills: { enabled: false } }), 0, signal())
  assert.equal(section(await cold.follow('Skills disabled.')), '')
  await cold.runtime.savePolicy(operator, policy(), 1, signal())
  const on = section(await cold.follow('Skills restored.'))
  assert.doesNotMatch(on, /plan body/)
  assert.match(on, /invalidated.*skills-disabled/)
  await cold.close()
  const reopened = await loop(t, source, { resume: true })
  await reopened.follow('Read closed uses.', [useCall({ action: 'list', state: 'closed' })])
  assert.deepEqual(lastReceipt(reopened).uses.map(use => use.cause), ['access-revoked', 'skills-disabled'])
  await reopened.follow('Check the original operation.', [useCall({ action: 'operation', operationId: 'pick2' })])
  assert.equal(lastReceipt(reopened).cause, 'skills-disabled')
  assert.equal(lastReceipt(reopened).current, 'invalidated')
})

test('temporary use isolates CAS writers and resolves lost acknowledgements by operation ID after reopen', installed, async t => {
  const source = await skills(t)
  let fail = false
  const f = await mount(t, source, undefined, unit => {
    const write = unit.putRecord.bind(unit)
    unit.putRecord = async (...args) => {
      await write(...args)
      if (fail) throw new Error('Simulated loss of commit acknowledgement')
    }
  })
  await f.prepare()
  const call = (request, agent) => f.execute(useTool, { request }, agent)
  const list = { action: 'list' }
  const read = await call(list)
  assert.deepEqual(read.value.uses, [])
  const attempts = ['review', 'plan'].map(skill => pickUse(skill, 'Check references', skill))
  const competing = await Promise.all(attempts.map(request => call(request)))
  assert.equal(competing.filter(result => !result.isError).length, 1)
  const first = competing.find(result => !result.isError).value
  const useId = first.use.useId
  assert.equal(first.revision, 1)
  assert.equal((await call({ ...list, sessionId: f.root.id })).isError, true)
  assert.deepEqual((await call(list, f.child)).value.uses, [])
  const end = { action: 'end', operationId: 'close', useId, expectedRevision: 1 }
  assert.equal((await call(end, f.child)).isError, true)
  assert.equal((await call({ ...end, operationId: first.operationId })).isError, true)
  assert.equal((await call({ ...end, expectedRevision: 0 })).isError, true)
  assert.equal((await call(list)).value.uses.length, 1)
  fail = true
  const lost = await call(end)
  assert.match(lost.error.message, /unknown.*original operation/i)
  assert.doesNotMatch(lost.error.message, /Simulated/)
  const lookup = { action: 'operation', operationId: 'close' }
  assert.equal((await call(lookup)).isError, true)
  const fresh = await mount(t, source, f.snapshotUnits())
  await fresh.prepare()
  const recovered = await fresh.execute(useTool, { request: lookup })
  assert.equal(recovered.value.status, 'ended')
  assert.equal(recovered.value.appliedRevision, 2)
  assert.equal(recovered.value.use.useId, useId)
  assert.equal((await fresh.execute(useTool, { request: end })).value.revision, 2)
})

test('batched exits append one change, keep the prefix, and cannot lend evidence to a same-program selection', installed, async t => {
  const run = await loop(t, await skills(t), { realPtc: true })
  const invoke = (text, code) => run.follow(text, [['run_code', { code, description: 'Manage independent uses' }]])
  const managed = list => list.filter(m => m.source?.kind === 'workflows-skill-use')
  const first = await invoke('Start.', [
    `const picked = await tools.workflows_skill_use({ request: ${JSON.stringify(pickUse('notes', 'Initial'))} })`,
    'for (let i = 1; i < 7; i++) await tools.workflows_skill_use({ request: { action: "add", useId: picked.use.useId, reason: "More", expectedRevision: i, operationId: "add"+i } })',
  ].join('\n'))
  const ended = await invoke('Close seven.', [
    'for (let i = 0; i < 7; i++) {',
    '  const active = await tools.workflows_skill_use({request:{action:"list"}})',
    '  await tools.workflows_skill_use({request:{action:"end", useId:active.uses[0].useId, expectedRevision:7+i, operationId:"end"+i}})',
    '}',
  ].join('\n'))
  assert.deepEqual(managed(ended).slice(0, -1), managed(first))
  assert.match(managed(ended).at(-1).content[0].text, /Changes r14[\s\S]*last use ended/)
  assert.equal(section(ended).split(': inactive.').length, 8)
  assert.deepEqual(managed(await run.follow('No change.')), managed(ended))
  const check = 'inspect(await tools.workflows_skill_use({request:{action:"check",required:["notes"]}}))'
  const again = await invoke('Reopen.', `await tools.workflows_skill_use({request:${JSON.stringify(pickUse('notes', 'Renewed', 'again', 14))}});${check}`)
  const receipt = () => JSON.parse(run.session.ownEvents().findLast(e => e.type === 'tool/ptc-dispatch').data.content[0].text)
  assert.equal(receipt().missing[0].reason, 'not-provided')
  assert.deepEqual(managed(again).slice(0, -1), managed(ended))
  assert.match(managed(again).at(-1).content[0].text, /Changes r15[\s\S]*Renewed/)
  await invoke('Recheck.', check)
  assert.equal(receipt().status, 'complete')
})

test('temporary use exits are per method, current and shown once even when PTC combines changes', installed, async t => {
  const source = await skills(t)
  const run = await loop(t, source, { realPtc: true })
  const call = request => `await tools.workflows_skill_use(${JSON.stringify({ request })});`
  const script = code => [['run_code', { code, description: 'Manage two independent temporary methods' }]]
  const first = await run.follow('Start', script(call(pickUse('notes', 'Prior work'))))
  assert.match(section(first), /notes body/)
  const code = ["const prior = await tools.workflows_skill_use({ request: { action: 'list' } });",
    "await tools.workflows_skill_use({ request: { action: 'end', operationId: 'stop', expectedRevision: 1, useId: prior.uses[0].useId } });",
    call(pickUse('plan', 'Current work', 'new', 2))].join('\n')
  const after = await run.follow('Next', script(code))
  assert.match(section(after), /plan body/)
  assert.match(section(after), /notes.*last use ended/i)
  assert.match(section(after), /notes body/)
  const later = await run.follow('Unrelated.')
  assert.equal(section(later), section(after))
  assert.equal(section(later).split('plan body').length, 2)
})

test('oversized selection is refused before commit without clipping or displacing a prior use', installed, async t => {
  const source = await skills(t)
  await writeFile(join(source.path, 'notes', 'SKILL.md'), '---\nname: notes\ndescription: Notes\n---\nLONG_BEGIN' + 'x'.repeat(4_000_000) + 'LONG_END')
  const run = await loop(t, source)
  await run.follow('Prior.', [useCall(pickUse('review', 'First'))])
  const { use: { useId } } = lastReceipt(run)
  const after = await run.follow('Use notes.', [useCall(pickUse('notes', 'Review', 'second', 1))])
  const result = run.session.ownEvents().findLast(e => e.type === 'tool/result').data.message
  assert.equal(result.isError, true)
  assert.match(JSON.stringify(result.content), /insufficient headroom/i)
  assert.doesNotMatch(section(after), /LONG_BEGIN/)
  assert.match(section(after), /review body/)
  await run.follow('Status.', [useCall({ action: 'list' })])
  assert.equal(lastReceipt(run).revision, 1)
  await run.follow('End.', [useCall({ action: 'end', useId, operationId: 'end', expectedRevision: 1 })])
  assert.equal(lastReceipt(run).status, 'ended')
})

test('a retired copy is reauthorized on reopen and withdrawn immediately on shadowing', installed, async t => {
  const source = await skills(t)
  const ordinary = await localSkill(source, 'invoice')
  const run = await loop(t, source, { ordinary })
  await run.follow('Start.', [useCall(pickUse('invoice', 'Retired reason'))])
  const { useId } = lastReceipt(run).use
  const end = await run.follow('End.', [useCall({ action: 'end', useId, operationId: 'stop', expectedRevision: 1 })])
  assert.match(section(end), /Invoice checklist[\s\S]*last use ended/)
  await run.close()
  const cold = await loop(t, source, { resume: true, ordinary })
  const resumed = await cold.follow('History only.', [useCall({ action: 'check', required: ['invoice'] })])
  assert.match(section(resumed), /Invoice checklist/)
  assert.equal(lastReceipt(cold).status, 'incomplete')
  const unmask = await cold.shadowFile('invoice')
  const changed = await cold.follow('New winner.')
  assert.doesNotMatch(section(changed), /Invoice checklist|Retired reason/)
  unmask()
  const restored = await cold.follow('Unmask.', [useCall({ action: 'list' })])
  assert.doesNotMatch(section(restored), /Invoice checklist|Retired reason/)
  assert.deepEqual(lastReceipt(cold).uses, [])
  await cold.close()
})

test('temporary uses invalidate shadowed winners independently and require both scoped tools', installed, async t => {
  const run = await loop(t, await skills(t))
  const before = await run.follow('Read.', [useCall(pickUse('review', 'Review records')), useCall(pickUse('notes', 'Retain notes', 'next', 1))])
  assert.match(section(before), /review body[\s\S]*notes body/)
  const remove = run.shadow('review')
  const changed = await run.follow('Check changed winner.', [useCall(pickUse('review', 'Cannot select a virtual source', 'shadow', 3))])
  const last = () => run.session.ownEvents().findLast(e => e.type === 'tool/result').data.message
  assert.ok(last().isError)
  remove()
  assert.match(section(changed), /notes body/)
  assert.doesNotMatch(section(changed), /review body|Another provider/)
  const unmask = run.deny(useTool)
  assert.equal(section(await run.follow('Restricted preset.')), '')
  unmask()
  const empty = await run.follow('Check closed uses.', [useCall({ action: 'list', state: 'closed' })])
  assert.doesNotMatch(section(empty), /notes body|review body/)
  assert.deepEqual(lastReceipt(run).uses.map(u => u.state), ['invalidated', 'invalidated'])
  assert.deepEqual(lastReceipt(run).uses.map(u => u.cause), ['source-changed', 'access-revoked'])
  const unmaskSkill = run.deny('skill')
  await run.follow('Skill restricted.', [useCall(pickUse('notes', 'No read access', 'denied', 4))])
  assert.ok(last().isError)
  unmaskSkill()
  const allowUse = run.refuseUse()
  const refused = await run.follow('Refuse the new tool itself.', [useCall(pickUse('notes', 'Cannot add', 'refusal', 4))])
  assert.match(JSON.stringify(last().content), /Refused temporary use/)
  assert.doesNotMatch(section(refused), /notes body/)
  allowUse()
  await run.follow('Check active uses.', [useCall({ action: 'list' })])
  assert.equal(lastReceipt(run).revision, 4)
  assert.deepEqual(lastReceipt(run).uses, [])
})

test('temporary use withdraws a known snapshot but reports unverifiable projections without erasing them', installed, async t => {
  const run = await loop(t, await skills(t))
  await run.follow('Read.', [useCall(pickUse('notes', 'My notes'))])
  const { useId } = lastReceipt(run).use
  run.session.append('user/message', sdk.createUserMessage({ source: { kind: 'workflows-skill-use', form: 'unknown' },
    content: [{ type: 'text', text: 'Unsupported representation.' }] }), { surfaceOp: 'append' })
  await run.follow('Proof unavailable.', [useCall({ action: 'check', required: ['notes'] })])
  assert.deepEqual(lastReceipt(run), { status: 'unknown', reason: 'unverified', warning: 'Could not verify removal from the Workflows section.' })
  const end = await run.follow('End.', [useCall({ action: 'end', useId, expectedRevision: 1, operationId: 'remove' })])
  assert.match(section(end), /Unsupported representation/)
  assert.doesNotMatch(section(end), /notes body/)
  await run.follow('Read status.', [useCall({ action: 'list' })])
  assert.match(lastReceipt(run).warning, /Could not verify removal/)
})

async function localSkill(source, name) {
  const ordinary = join(source.root, 'ordinary')
  const dir = join(ordinary, name)
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'SKILL.md'), `---\nname: ${name}\ndescription: Check an invoice\n---\nInvoice checklist.`)
  return ordinary
}

test('temporary use refuses a runtime registration copying the exact filesystem fields and path', installed, async t => {
  const source = await skills(t)
  const run = await loop(t, source, { ordinary: await localSkill(source, 'invoice') })
  const remove = await run.shadowFile('invoice')
  const refused = await run.follow('Check.', [useCall(pickUse('invoice', 'Read invoice'))])
  assert.equal(section(refused), '')
  assert.ok(run.session.ownEvents().findLast(e => e.type === 'tool/result').data.message.isError)
  remove()
  const actual = await run.follow('Check the file.', [useCall(pickUse('invoice', 'Read invoice', 'real'))])
  assert.equal(lastReceipt(run).revision, 1)
  assert.match(section(actual), /Invoice checklist/)
  const unmask = await run.shadowFile('invoice')
  const changed = section(await run.follow('Read again.'))
  assert.doesNotMatch(changed, /Invoice checklist/)
  assert.match(changed, /invalidated.*source-changed/)
  unmask()
  assert.doesNotMatch(section(await run.follow('No renewal.')), /Invoice checklist/)
})

test('temporary use accepts a native 65-character filesystem name through cold reopen and end', installed, async t => {
  const source = await skills(t)
  const name = 'a'.repeat(65)
  const ordinary = await localSkill(source, name)
  const run = await loop(t, source, { ordinary })
  const active = await run.follow('Read.', [useCall(pickUse(name, 'Long Skill name'))])
  const { use } = lastReceipt(run)
  assert.equal(use.skill, name)
  assert.match(section(active), /Invoice checklist/)
  await run.close()
  const cold = await loop(t, source, { resume: true, ordinary })
  const restored = await cold.follow('Reopen.', [useCall({ action: 'list' })])
  assert.match(section(restored), /Invoice checklist/)
  assert.equal(lastReceipt(cold).uses[0].skill, name)
  const ended = await cold.follow('End.', [useCall({ action: 'end', operationId: 'end', useId: use.useId, expectedRevision: 1 })])
  assert.equal(lastReceipt(cold).status, 'ended')
  assert.match(section(ended), /Invoice checklist[\s\S]*last use ended/)
  assert.ok(section(ended).includes(name))
})

test('seven simultaneous uses remain available for paging, reread and exact end', installed, async t => {
  const f = await mount(t, await skills(t))
  await f.prepare()
  const call = request => f.execute(useTool, { request })
  const { useId } = (await call(pickUse('review', 'First'))).value.use
  const add = expectedRevision => call({ action: 'add', operationId: `extra-${expectedRevision}`, useId, expectedRevision, reason: 'Review' })
  for (let revision = 1; revision < 6; revision++) assert.equal((await add(revision)).value.revision, revision + 1)
  assert.equal((await add(6)).value.revision, 7)
  assert.equal((await call({ action: 'reread', useId })).value.revision, 7)
  const { uses, nextOffset } = (await call({ action: 'list' })).value
  assert.equal(uses.length, 6)
  assert.equal((await call({ action: 'list', offset: nextOffset })).value.uses[0].operationId, 'extra-6')
  const end = await call({ action: 'end', operationId: 'stop', useId, expectedRevision: 7 })
  assert.equal(end.value.remaining.length, 6)
})

// Actual AgentLoop, native tool pipeline, session JSONL and JSON domain. Only
// the workspace, interaction script and application work are local fixtures.
const currentVersion = { WorkflowManager, host, createRuntime, sdk, loadSDK, hostRoot: process.env.DSH_CONTROLS_HOST_ROOT,
  workspaceRegistry: (workspace, ctx) => fakeWorkspaceRegistry([workspace], id => !!ctx.agents.get(id)) }

async function loop(t, { root, path, sessions }, { resume = false, continuable = false, interceptPut, realPtc = false, ordinary, managed = false,
  window = 4_000_000, nativePressure = false, retainTokens, priced = false, outputs = [], version = currentVersion, editing = false } = {}) {
  const { sdk, loadSDK } = version
  const childId = childReader, childCalls = [], childSteps = []
  const ctx = new sdk.Context(), requests = [], calls = [], actions = [], compactions = []
  let failOnce = false, retry = false, failure = 'UNKNOWN'
  const jsonl = await loadSDK('@deepseek-ai/dsh-session-persistence-jsonl')
  await ctx.plugin(typeof jsonl.apply === 'function' ? jsonl : jsonl.default, { root: join(root, 'sessions') })
  await ctx.plugin(sdk.TypertRegistry)
  for (const service of ['session-data-persisted', 'session-store']) await ctx.plugin((await loadSDK('@deepseek-ai/dsh-' + service)).default)
  await ctx.plugin(sdk.SessionProjectionRegistry)
  await ctx.plugin((await loadSDK('@deepseek-ai/dsh-agent')).AgentRegistry)
  await ctx.plugin(sdk.SystemPrompt, {})
  await ctx.plugin(sdk.ToolRuntime, {})
  ctx.provide('workingDirectory', { get: () => root, ensure: async () => root, host: () => undefined,
    set: async (_agent, path) => assert.equal(path, root) })
  if (realPtc) {
    for (const name of ['fs-local', 'subprocess-local', 'sandbox-local']) await ctx.plugin((await loadSDK('@deepseek-ai/dsh-' + name)).default, {})
    await ctx.plugin((await loadSDK('@deepseek-ai/dsh-sandbox-policy')).default, { mode: 'danger-full-access', workspaceRoot: root })
    await ctx.plugin((await loadSDK('@deepseek-ai/dsh-ptc-runtime-node')).default, { timeoutMs: 5000 })
  }
  await ctx.plugin(await loadSDK('@deepseek-ai/dsh-tool-registry-' + (realPtc ? 'ptc' : 'native')))
  await ctx.plugin((await loadSDK('@deepseek-ai/dsh-skill')).default)
  const loader = ctx.plugin(managed ? await import('../src/loader.ts') : await loadSDK('@deepseek-ai/dsh-tool-skill'))
  await loader
  if (ordinary) await ctx.plugin(await loadSDK('@deepseek-ai/dsh-skill-filesystem'), {
    includeDefaultRoots: false, customSkillDirs: [ordinary], watch: false, dshHome: root, agentsHome: root,
  })
  ctx.tools.register(sdk.defineTool({ name: 'fixture_action', description: 'Perform local fixture work.', parameters: {},
    output: { schema: { type: 'string' }, render: (_, text) => [{ type: 'text', text }] },
    execute() { actions.push(requests.length); return outputs.shift() ?? 'Fixture result' },
  }))
  ctx.tools.register(sdk.defineTool({ name: 'fixture_return', description: 'Return local findings.', parameters: {},
    output: { schema: { type: 'string' }, render: (_, text) => [{ type: 'text', text }] },
    execute(_, { agent, signal }) {
      return ctx.subagents.sendMessage(agent, agent.session.header.parentSession, [{ type: 'text', text: 'Verified bibliography item.' }], { signal })
    },
  }))
  await ctx.plugin(sdk.LlmRuntime)
  ctx.llm.registerAdapter(['fixture', 'other'], new class extends sdk.LlmAdapter {
    async resolveModel(provider, id) { return { provider, id, name: id, toolUpdate: 'in-history', context: { contextWindow: window } } }
    async *stream(request) {
      if (request.purpose === 'compaction') {
        compactions.push(request)
        yield { type: 'block-end', index: 0, block: { type: 'text', text: 'Conversation summary' } }
        yield { type: 'usage', usage: { inputTokens: 100, outputTokens: 5 } }
        yield { type: 'finish', reason: { kind: 'stop' } }
        return
      }
      if (continuable && request.sessionId === childId) {
        const session = ctx.agents.get(childId).session
        const events = session.ownEvents()
        const { turn, step } = events.findLast(e => e.type === 'step/start').data
        childSteps.push({ id: session.id, createdAt: session.header.createdAt, turn, step,
          tools: events.filter(e => e.type === 'tool/call' && e.data.turn === turn).map(e => e.data.name) })
      }
      requests.push(request)
      // Synthetic cached route at the external adapter boundary.
      if (priced) yield { type: 'usage', usage: { inputTokens: 150, outputTokens: 5,
        cacheReadTokens: 56000 + requests.length * 150 } }
      if (failOnce) {
        failOnce = false
        if (failure === 'max-tokens') yield { type: 'finish', reason: { kind: 'max-tokens' } }
        else yield { type: 'finish', reason: { kind: 'error', failure: { code: failure, message: 'retry fixture' } } }
        return
      }
      const script = request.sessionId === childId ? childCalls : calls
      if (!script.length) {
        // An empty finish is not an answer in 0.4: the preceding tool pair
        // would stay unread and outside the requested compaction range.
        yield { type: 'block-end', index: 0, block: { type: 'text', text: 'Done.' } }
        yield { type: 'finish', reason: { kind: 'stop' } }
        return
      }
      const [name, args] = script.shift()
      yield { type: 'block-start', index: 0, blockType: 'tool-call' }
      yield { type: 'block-end', index: 0, block: { type: 'tool-call', id: `probe-${resume}-${requests.length}`, name, arguments: JSON.stringify(args) } }
      yield { type: 'finish', reason: { kind: 'tool-calls' } }
    }
  }())
  await ctx.plugin((await loadSDK('@deepseek-ai/dsh-agent-loop')).AgentLoop, { maxParallelToolCalls: 1 })
  ctx.provide('connection', { operator: operatorPeer(ctx), rpc: { intercept() { return async () => {} } } })
  const workspace = { id: 'W', path: root, sessionIds: ['reviewer'] }
  ctx.provide('workspaceRegistry', version.workspaceRegistry(workspace, ctx))
  if (continuable) await ctx.plugin((await loadSDK('@deepseek-ai/dsh-session-query')).SessionQueryEngine)
  else ctx.provide('sessionQuery', { async observeSession() { throw new Error('no other sessions') } })
  const { DomainFacility, JsonStorageBackend } = await loadStorageSdk(version.hostRoot)
  const backend = new JsonStorageBackend(join(root, 'state'))
  if (interceptPut) {
    const open = backend.kv.open.bind(backend.kv)
    backend.kv.open = async descriptor => {
      const unit = await open(descriptor)
      const put = unit.putRecord.bind(unit)
      unit.putRecord = (...args) => interceptPut(descriptor.name, () => put(...args))
      return unit
    }
  }
  ctx.provide('storage', { backend: { get: () => backend } })
  const domain = new DomainFacility(ctx, { backend: 'json' })
  ctx.provide('storageDomain', domain)
  await ctx.fiber.await()
  let invalidate = () => {}, runtime, mounted
  const manager = new version.WorkflowManager('stable', () => invalidate(), assert.fail)
  const handles = []
  let closed = false
  const close = async () => {
    if (closed) return
    closed = true
    for (const handle of handles.reverse()) await handle.dispose()
    await mounted?.dispose(); await manager.close(); await domain.closeAll(); await backend.close(); await ctx.fiber.dispose()
  }
  sessions.push(close)
  t.after(close)
  mounted = await version.host.mountHost(ctx, { workflowManager: manager,
    ...(editing && { onWorkflows: manager.request.bind(manager) }), async createRuntime(ports) { return runtime = await version.createRuntime(ports) } })
  ctx.skills.registerProvider(control => { invalidate = control.invalidate; return manager.provider(async () => mounted.workflows) })
  const binding = { primary: 'local', local: { id: 'inline', name: 'Articles', path }, extras: [], winners: {} }
  if (!resume) await mounted.workflows.save('W', { library: { sources: [], fallback: { primary: null, extras: [], winners: {} } }, binding }, 0)
  if (nativePressure) {
    await ctx.plugin((await loadSDK('@deepseek-ai/dsh-token-meter')).TokenMeter)
    await ctx.plugin((await loadSDK('@deepseek-ai/dsh-compaction-tool-result-pruner')).ToolResultPruner)
  } else ctx.provide('tokenMeter', {
    // Compaction scales the summary input against the heuristic surface, separately from request pricing.
    measure(session) { return { logRevision: session.seq, totalTokens: session.surface.nodes.length * 10000,
      surfaceTokens: session.surface.nodes.length * 10000,
      nodes: session.surface.nodes.map(seq => ({ seq, tokens: 10000, heuristicTokens: 10000 })) } },
    estimateMessage(message) { return 100 + message.content.reduce((sum, block) => sum + (block.text?.length ?? 0), 0) },
  })
  await ctx.plugin((await loadSDK('@deepseek-ai/dsh-compaction-basic')).BasicCompactionEngine, {
    auto: nativePressure, ...(version === currentVersion ? { quoteTokens: 0 } : {}), ...(retainTokens === undefined ? {} : { retainTail: true, retainTokens }),
  })
  const agentOptions = { provider: 'fixture', model: 'fixture' }
  const sessionId = 'reviewer'
  const parent = resume ? await ctx.agents.resume({ resumeSessionId: sessionId, agentOptions }) : await ctx.agents.create({ sessionId, meta: { cwd: root }, agentOptions })
  handles.push(parent)
  ctx.systemPrompt.context({ name: 'peer-context', order: 100, text: () => retry ? 'Changed on retry.' : 'Retain unrelated context.' })
  const retryNext = work => {
    failOnce = true
    ctx.once('agent/request-finish', async () => { await work?.(); retry = true; return { kind: 'retry' } })
  }
  async function follow(text, script = [], handle = parent) {
    calls.push(...script)
    const before = requests.length
    const attempts = failOnce ? 2 : 1
    handle.agent.followup(sdk.createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } }))
    await handle.agent.whenIdle()
    assert.equal(requests.length - before, script.length + attempts, JSON.stringify(handle.agent.session.ownEvents().slice(-6)))
    return requests.at(-1).messages
  }
  const session = parent.agent.session
  const enableChildren = async () => {
    await ctx.plugin((await loadSDK('@deepseek-ai/dsh-subagent')).default, { maxDepth: 2, maxActiveSubagents: 2 })
    ctx.subagents.registerProvider({ name: 'controlled', continuable: true, inheritsParentContext: false,
      capabilities: { agentOptions: false, agentPreset: false, depthLimit: true } })
  }
  const delegate = async (delivery = 'caller') => {
    await enableChildren()
    childCalls.push(['skill', { name: 'review' }], useCall(pickUse('review', 'Check one item')))
    if (delivery === 'caller') {
      childCalls.push(['fixture_return', {}])
      calls.push(['fixture_action', {}])
    }
    const child = await ctx.subagents.startActivation({ provider: 'controlled', label: 'Read one item', childId,
      parent: parent.agent, prompt: [{ type: 'text', text: 'Review the one item using review and return findings here.' }],
      maxDepth: 2, signal: signal(), delivery })
    try {
      const result = await child.result
      assert.equal(result.stopReason, 'completed', JSON.stringify(result))
      await parent.agent.whenIdle()
      return requests.filter(request => request.sessionId === childId)
    } finally { await child.dispose() }
  }
  const fork = async () => {
    const data = await session.readonlyView().fork(`fork-reader-${handles.length}`, { at: session.seq - 1 })
    const child = await ctx.agents.createFromData(data, { agentOptions })
    handles.push(child)
    return child
  }
  const changeSiblingToolsAtAdmission = async () => {
    const sibling = await fork()
    const remove = ctx.on('agent/pre-step', async ({ agent }, next) => {
      if (agent === parent.agent) {
        remove()
        sibling.agent.ctx.tools.restrict({ deny: ['fixture_action'] })
      }
      return next()
    }, { prepend: true })
  }
  const deny = tool => parent.agent.ctx.tools.restrict({ deny: [tool] })
  const beforeCommit = work => {
    const remove = ctx.on('agent/pre-step', async ({ agent }, next) => {
      const decision = await next()
      if (agent === parent.agent) {
        remove()
        return await work(decision) ?? decision
      }
      return decision
    }, { prepend: true })
  }
  const shadow = skill => ctx.skills.register({ name: skill, source: 'runtime', description: 'Other', content: 'Another provider' })
  const shadowFile = async name => {
    const lookup = { scope: parent.agent, cwd: root }
    const file = await ctx.skills.get(name, lookup)
    assert.equal(file.provider, 'filesystem')
    const remove = ctx.skills.register({ ...file })
    const runtime = await ctx.skills.get(name, lookup)
    assert.deepEqual(runtime, file, 'the winning fields including the real path and body are identical')
    assert.equal(runtime, await ctx.skills.get(name, lookup), 'actual registration dispatch, not filesystem')
    return remove
  }
  const refuseUse = () => ctx.tools.guard(exec => exec.name === useTool ? 'Refused temporary use' : undefined)
  return { ctx, loader, enableChildren, childCalls, childSteps, workflows: mounted.workflows, agent: parent.agent, session, actions,
    follow, fork, close, requests, runtime, compactions, delegate, deny, beforeCommit, retryNext, changeSiblingToolsAtAdmission, shadow, shadowFile, refuseUse,
    overflow: () => { failOnce = true; failure = 'CONTEXT_WINDOW_EXCEEDED' },
    cut: () => { failOnce = true; failure = 'max-tokens' },
    compact: () => ctx.compaction.compactNow(parent.agent, signal()) }
}

test('real PTC adopts an exact user-bound recommendation without copying the question or grant into context', installed, async t => {
  const source = await skills(t, { cleanup: false })
  let run
  t.after(async () => {
    // Flush the native session and process results before removing their temporary root.
    try { await run?.close() } finally { await rm(source.root, { recursive: true, force: true }) }
  })
  run = await loop(t, source, { realPtc: true })
  const sessionId = run.session.id
  await run.runtime.savePolicy(operator, policy(), 0, signal())
  await run.follow('Start this fixture session.')
  const { instance, revision } = await run.runtime.readOwnerDecisionPolicy(operator, sessionId, signal())
  await run.runtime.saveOwnerDecisionPolicy(operator, sessionId, { operationId: 'fixture-enable', expectedRevision: revision,
    expectedScope: instance, action: 'enable', durationMs: null }, signal())
  const file = join(source.root, 'decisions.md')
  const document = (revision, decisions) => ['## Questions', '```yaml', JSON.stringify({ revision, decisions }), '```'].join('\n')
  await writeFile(file, document(1, []))
  const bind = { action: 'map', kind: 'decisions', operationId: 'bind', expectedRevision: 0,
    mapping: { workflowId: 'flow', source: 'decisions.md', section: 'Questions' } }
  const { TypertGatewayService } = await loadSDK('@deepseek-ai/dsh-api-gateway')
  const gateway = new TypertGatewayService(run.ctx, {})
  const manage = request => gateway.invoke({ namespace: 'workflowsControls', method: 'documentMapping',
    args: { sessionId, request }, peer: run.ctx.connection.operator, signal: signal() })
  const bound = await manage(bind)
  assert.equal(bound.appliedRevision, 1)
  const inspectSource = () => manage({ action: 'mapped', kind: 'decisions' })
  const initial = await inspectSource()
  assert.equal(initial.configuration, 1)
  assert.equal(initial.sources[0].status, 'current')
  assert.equal(initial.recommendations, undefined)
  const step = (description, ...lines) => ['run_code', { description, code: lines.join('\n') }]
  const call = (description, ...lines) => run.follow(description, [step(description, ...lines)])
  const dispatches = () => run.session.ownEvents().filter(row => row.type === 'tool/ptc-dispatch' && row.data.name === 'workflows_recommendation')
    .map(({ data }) => {
      assert.ok(!data.isError, JSON.stringify(data.content))
      return JSON.parse(data.content.find(part => part.type === 'text').text)
    })
  // A second follow() would itself be a new human input. Publish the proposal between
  // two real PTC steps of one turn, after the first dispatch returned its actual challenge.
  let proposal
  const remove = run.ctx.on('agent/pre-step', async ({ agent, step }, next) => {
    if (agent === run.agent && step === 2) {
      remove()
      const grant = dispatches()[0].recommendations[0]
      proposal = document(2, [{ id: 'format', questionRevision: 1, addressee: 'user', question: 'Which format?',
        context: 'Choose an export format.', impact: 'Markdown preserves headings.', recommendation: 'md',
        options: [{ key: 'md', label: 'Markdown' }, { key: 'text', label: 'Plain text' }],
        events: [{ kind: 'proposed', ref: 'p1', challenge: grant.challenge }] }])
      await writeFile(file, proposal)
    }
    return next()
  }, { prepend: true })
  const messages = await run.follow('Adopt the new recommendation if eligible.', [
    step('Check preauthorization for the user-bound question source.',
      'const page = await tools.workflows_recommendation({ request: { action: "prepare" } })',
      'const grant = page.recommendations[0]',
      'inspect({ eligible: !!grant })'),
    step('Adopt the exact recommendation and print only its status.',
      'const result = await tools.workflows_recommendation({ request: { ...grant, action: "adopt",',
      '  operationId: "adopt-format", decisionId: "format", questionRevision: 1, documentRevision: 2, optionKey: "md" } })',
      'inspect({ status: result.status })'),
  ])
  const [page] = dispatches()
  assert.equal(page.next, null)
  assert.doesNotMatch(JSON.stringify(page), /sources|configuration|decisions[.]md|Which format/)
  const [grant] = page.recommendations
  assert.equal(grant.workflowId, 'flow')
  assert.match(grant.challenge, /^[a-f0-9]{32}$/)
  const adopted = dispatches().at(-1)
  assert.equal(adopted.status, 'adopted')
  assert.equal(adopted.receipt.optionKey, 'md')
  assert.equal(adopted.receipt.policyEpochId, grant.policyEpochId)
  assert.equal(adopted.receipt.documentRevision, 2)
  assert.equal(await readFile(file, 'utf8'), proposal, 'adoption is not a write to the source')
  const outer = run.session.ownEvents().findLast(row => row.type === 'tool/result')?.data.message
  assert.ok(outer && !outer.isError, JSON.stringify(outer))
  assert.match(JSON.stringify(outer.content), /adopted/)
  const marker = 'Current runtime facts (null means unavailable/unknown, not zero):\n'
  const snapshots = messages.filter(m => m.source?.kind === 'workflows-controls').flatMap(m => m.content.map(part => part.text))
  const recovery = snapshots.findLast(text => text.includes(marker))
  assert.ok(recovery)
  const { records } = JSON.parse(recovery.split(marker)[1])
  assert.equal(records.summary.decisionSource, 'current')
  assert.equal(records.summary.pendingUserDecisionCount, 1, 'only the writer closes the original question')
  assert.equal(records.decisions, undefined)
  assert.doesNotMatch(recovery, /Which format|policyEpochId|recommendationSupport/)
  await run.runtime.saveOwnerDecisionPolicy(operator, sessionId, { operationId: 'fixture-disable', expectedRevision: revision + 1,
    expectedScope: instance, action: 'disable' }, signal())
  await call('Check eligibility after revocation.',
    'const current = await tools.workflows_recommendation({ request: { action: "prepare" } })',
    'inspect({ eligible: current.recommendations.length })')
  const revoked = dispatches().at(-1)
  assert.deepEqual(revoked.recommendations, [])
  const sourceAfter = await inspectSource()
  assert.equal(sourceAfter.sources[0].status, 'current')
  assert.equal(sourceAfter.sources[0].revision, 2)
  assert.doesNotMatch(JSON.stringify(revoked), /Which format|policyEpochId|"(?:rows|question|options|pending|counts|challenge)":/)
  await run.follow('Keep the question pending until recorded in the original.')
  assert.ok(await run.compact())
  assert.equal(run.compactions.length, 1)
  for (const input of [messages, run.compactions[0].messages]) {
    const text = JSON.stringify(input)
    for (const opaque of [grant.challenge, grant.policyEpochId, adopted.receipt.proposalHash]) assert.ok(!text.includes(opaque))
    assert.doesNotMatch(text, /Which format[?]/)
  }
  assert.deepEqual(dispatches(), [page, adopted, revoked], 'compaction must not rewrite the durable dispatches')
})

test('AgentLoop supplies a persistent method before scripted work and preserves the original history on withdrawal', installed, async t => {
  const source = await skills(t)
  const run = await loop(t, source)
  const script = [['skill', { name: 'plan' }], useCall(pickUse('review', 'Check references')), ['fixture_action', {}]]
  const after = await run.follow('Review this bibliography; return the findings here.', script)
  assert.equal(section(run.requests[1].messages), '')
  const firstWork = run.requests[2].messages
  assert.match(JSON.stringify(firstWork), /plan body/)
  assert.match(section(firstWork), /review body/)
  assert.deepEqual(run.actions, [3])
  assert.equal(section(after).split('review body').length, 2)
  const returned = await run.follow('Assistant findings received.', [['fixture_action', {}]])
  assert.deepEqual(run.actions, [3, 5])
  assert.equal(section(returned), section(after))
  const marker = run.session.ownEvents().find(e => e.type === 'user/message' && e.data.source?.form === 'method')
  const seq = marker.seq
  const summary = sdk.createUserMessage({ content: [{ type: 'text', text: 'Compact summary without the method.' }], source: { kind: 'user' } })
  run.session.append('user/message', summary, { surfaceOp: { op: 'replace', startSeq: seq, endSeq: seq }, sourceEventSeqs: [seq] })
  assert.match(section(await run.follow('Continue the original review.')), /review body/)
  await run.close()
  const cold = await loop(t, source, { resume: true })
  assert.match(section(await cold.follow('Cold resume.')), /review body/)
  const child = await cold.fork()
  const fork = await cold.follow('Read history as a new member.', [], child)
  assert.match(JSON.stringify(fork), /Retain unrelated context/)
  assert.equal(section(fork), '')
  await cold.runtime.savePolicy(operator, persistence(false), 0, signal())
  const end = JSON.stringify(await cold.follow('Suspend persistence.'))
  assert.doesNotMatch(end, /review body/)
  assert.match(end, /Retain unrelated context/)
  assert.match(end, /Review this bibliography/)
  assert.match(end, /Fixture result/)
  assert.deepEqual(cold.session.ownEvents()[seq], marker)
  await cold.close()
})

for (const delivery of ['caller', 'parent']) {
  test(`native ${delivery} delivery resumes the original caller with only its own persistent method`, { ...installed, timeout: 15000 }, async t => {
    const run = await loop(t, await skills(t))
    await run.follow('Organize the bibliography.', [['skill', { name: 'plan' }], useCall(pickUse('plan', 'Organize'))])
    const before = run.requests.length
    const child = await run.delegate(delivery)
    assert.equal(child.length, delivery === 'caller' ? 4 : 3)
    assert.ok(child[0].messages.some(m => m.source?.kind === 'agent-message'))
    assert.equal(section(child[0].messages), '')
    assert.match(section(child[2].messages), /review body/)
    assert.doesNotMatch(section(child[2].messages), /plan body/)
    const replies = run.requests.slice(before).filter(request => request.sessionId === run.session.id)
    assert.equal(replies.length, delivery === 'caller' ? 2 : 1, 'no extra wake or model step')
    const received = replies[0].messages
    const kind = delivery === 'caller' ? 'agent-message' : 'subagent-settled'
    const message = received.find(m => m.source?.kind === kind && m.source.senderSessionId === childReader)
    assert.ok(message)
    if (delivery === 'caller') {
      assert.match(JSON.stringify(message.content), /Verified bibliography item/)
      assert.deepEqual(run.actions, [run.requests.indexOf(replies[0]) + 1])
    }
    assert.match(section(received), /plan body/)
    assert.doesNotMatch(section(received), /review body/)
  })
}

test('transiently unavailable catalog withdraws but does not retire a validated use', installed, async t => {
  const run = await loop(t, await skills(t))
  const initial = await run.follow('Choose.', [useCall(pickUse('notes', 'review'))])
  const ref = lastReceipt(run).use.useId
  const catalog = initial.findLast(m => m.source.kind === 'skill-catalog')
  run.beforeCommit(decision => ({ ...decision, messages: [...decision.messages, sdk.createUserMessage({
    content: [{ type: 'text', text: 'Catalog unavailable.' }], source: { ...catalog.source, incomplete: true, entries: [] },
  })] }))
  const unavailable = await run.follow('No current proof.')
  assert.doesNotMatch(section(unavailable), /notes body/)
  const restored = await run.follow('Verify.', [useCall({ action: 'list' })])
  assert.deepEqual(lastReceipt(run).uses.map(u => u.useId), [ref])
  assert.match(section(restored), /notes body/)
})

for (const mode of ['pressure', 'overflow', 'pruning only']) test(`native ${mode}: distinguish 8193-point tools, the 8192 edge and a 10001-point method`, installed, async t => {
  const source = await skills(t)
  const body = '原'.repeat(10001)
  await writeFile(join(source.path, 'notes', 'SKILL.md'), `---\nname: notes\ndescription: Proof\n---\n${body}`)
  const early = '🐈'.repeat(4096) + 'A'.repeat(3073) + 'a'.repeat(1024)
  const late = 'b'.repeat(4096) + 'B'.repeat(3073) + '🐕'.repeat(1024)
  const edge = 'E'.repeat(8192)
  const run = await loop(t, source, { nativePressure: true, window: 110000, outputs: [early, edge, late] })
  const action = ['fixture_action', {}]
  const first = await run.follow('Methods and tools.', [action, useCall(pickUse('notes', 'audit')), action, action])
  const tools = messages => messages.filter(m => m.role === 'tool').map(m => m.content[0]?.text)
  for (const value of [early, edge, late]) assert.ok(tools(first).includes(value))
  assert.equal(section(first).split(body).length, 2)
  // alpha.2 trims oversized tool results on overflow, not at the pressure
  // threshold. Exercise standalone pruning too, before any summary hides it.
  if (mode === 'pressure') {
    const { tokenMeter, compaction } = run.ctx
    const trigger = 110000 - compaction.config.headroomTokens
    const room = trigger - tokenMeter.measure(run.session).totalTokens
    assert.ok(room > 8)
    const padding = sdk.createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'P'.repeat(4 * (room - 8)) }] })
    run.session.append('user/message', padding, { surfaceOp: 'append' })
    assert.equal(tokenMeter.measure(run.session).totalTokens, trigger)
  } else if (mode === 'overflow') run.overflow()
  else run.ctx.toolResultPruner.pruneSession(run.session)
  const next = await run.follow('Check the method.', [useCall({ action: 'check', required: ['notes'] })])
  const prunes = run.session.ownEvents().filter(e => e.type === 'compaction/prune')
  assert.equal(prunes.length, mode === 'pressure' ? 0 : 2)
  assert.equal(run.compactions.length, mode === 'pruning only' ? 0 : 1)
  const results = tools(run.compactions[0]?.messages ?? next)
  if (mode === 'pressure') {
    assert.ok(results.includes(early))
    assert.ok(results.includes(late))
  } else {
    const marker = '\n\n[... tool result middle pruned ...]\n\n'
    assert.ok(results.includes('🐈'.repeat(4096) + marker + 'a'.repeat(1024)))
    assert.ok(results.includes('b'.repeat(4096) + marker + '🐕'.repeat(1024)))
  }
  assert.ok(results.includes(edge))
  assert.equal(section(next).split(body).length, 2)
  assert.deepEqual(lastReceipt(run), { status: 'complete' })
})

for (const ongoing of [true, false]) test(`a priced large exit ${ongoing ? 'can recover during continuing work' : 'cannot borrow future requests after final close'}`, installed, async t => {
  const { recoveryObservation } = await import('../src/workflows/recovery.ts')
  const source = await skills(t)
  const body = 'x'.repeat(200000)
  await writeFile(join(source.path, 'notes', 'SKILL.md'), `---\nname: notes\ndescription: Proof\n---\n${body}`)
  const run = await loop(t, source, { nativePressure: true, priced: true })
  await run.follow('Start.', [useCall(pickUse('notes', 'First'))])
  const { useId } = lastReceipt(run).use
  if (ongoing) await run.follow('Keep going.', [useCall(pickUse('plan', 'Keep', 'keep', 1))])
  const after = await run.follow('Price.', [...Array.from({ length: 16 }, () => ['fixture_action', {}]),
    useCall({ action: 'end', useId, operationId: 'stop', expectedRevision: ongoing ? 2 : 1 })])
  const quote = recoveryObservation(run.session)
  if (ongoing) assert.ok(quote?.saved >= 50000, JSON.stringify(quote))
  else assert.deepEqual(quote, { prune: false, reason: 'cost', steps: 0, saved: 0, risk: null, debt: 0 })
  assert.equal(quote.prune, ongoing, JSON.stringify(quote))
  assert.equal(section(after).includes(body), !ongoing)
  if (!ongoing) assert.equal(quote.steps, 0)
})

for (const cut of [false, true]) test(`native ${cut ? 'lowered-cap' : 'overflow'} recovery rechecks the method after a real summary and retries without replaying input`, installed, async t => {
  const run = await loop(t, await skills(t), { nativePressure: true, ...(cut && { window: 128_000 }) })
  // Let the real runtime lower the cap. The adapter reports only the finish kind.
  if (cut) run.ctx.on('agent/request', async (_, next) => ({ ...await next(), maxTokens: 60_000 }))
  await run.follow('Start.', [useCall(pickUse('notes', 'read'))])
  await run.follow('Prior exchanges. '.repeat(cut ? 12_000 : 3000))
  const before = run.requests.length
  if (cut) run.cut()
  else run.overflow()
  await run.follow('Try the check.', [useCall({ action: 'check', required: ['notes'] })])
  if (cut) {
    assert.ok(run.requests[before].maxTokens < 60_000)
    assert.equal(run.requests[before + 1].maxTokens, 60_000)
  }
  assert.equal(run.compactions.length, 1)
  assert.ok(run.session.ownEvents().some(e => e.type === 'compaction/summary'))
  assert.equal(section(run.compactions[0].messages), '')
  assert.ok(run.requests[before].messages.some(m => m.source.kind === 'skill-catalog'))
  assert.ok(!run.requests[before + 1].messages.some(m => m.source.kind === 'skill-catalog'))
  for (const attempt of run.requests.slice(before, before + 2)) {
    assert.equal(section(attempt.messages).split('notes body').length, 2, `method on ${attempt === run.requests[before] ? 'first request' : 'retry'}`)
    assert.equal(attempt.messages.filter(m => m.content[0]?.text === 'Try the check.').length, 1)
  }
  assert.deepEqual(lastReceipt(run), { status: 'complete' })
})

test('a retry after method removal reassembles one body before the real check, without replaying native input', installed, async t => {
  const run = await loop(t, await skills(t))
  await run.follow('Start.', [useCall(pickUse('notes', 'read'))])
  const before = run.requests.length
  let removed
  run.retryNext(async () => {
    const events = await run.session.readEvents()
    const old = events.findLast(e => e.type === 'user/message' && e.data.source.form === 'method')
    removed = old.data.id
    run.session.append('system/message', { turn: 2, step: 1, message: sdk.createMessage({
      role: 'system', content: [], source: { kind: 'system-prompt', sections: [] },
    }) }, { surfaceOp: { op: 'replace', startSeq: old.seq, endSeq: old.seq }, sourceEventSeqs: [old.seq] })
  })
  await run.follow('Single input.', [useCall({ action: 'check', required: ['notes'] })])
  assert.ok(removed)
  for (const attempt of run.requests.slice(before, before + 2)) {
    assert.equal(section(attempt.messages).split('notes body').length, 2)
    assert.equal(attempt.messages.filter(m => m.content[0]?.text === 'Single input.').length, 1)
  }
  assert.ok(!run.requests[before + 1].messages.some(m => m.id === removed))
  assert.deepEqual(lastReceipt(run), { status: 'complete' })
})

// ADR-0007: trust the SDK pinned for this ToolStep, not a later registry lookup.
const accessLoop = { managed: true, realPtc: true }
const program = code => [['run_code', { description: 'Check Skill access in the current request', code }]]
async function ptcReceipts(run, ...calls) {
  const start = run.session.seq
  const messages = await run.follow('Check the current selections.', program(calls.map(([tool, args]) =>
    `await tools.${tool}(${JSON.stringify(args)})`).join('\n')))
  const result = messages.findLast(m => m.role === 'tool')
  assert.ok(!result.isError, JSON.stringify(result.content))
  const events = run.session.ownEvents().filter(e => e.seq >= start && e.type === 'tool/ptc-dispatch')
  assert.deepEqual(events.map(e => e.data.name), calls.map(([tool]) => tool))
  return events.map(e => JSON.parse(e.data.content[0].text))
}

function assertSupplied(messages, expected) {
  for (const name of ['review', 'plan']) assert.equal(section(messages).includes(`${name} body`), expected, name)
}

async function openAccess(run) {
  const [,, active] = await ptcReceipts(run, useCall(pickUse('review', 'Check')),
    useCall(pickUse('plan', 'Prepare', 'second', 1)), listActive)
  assert.deepEqual(active.uses.map(u => u.skill), ['review', 'plan'])
  assert.equal(active.revision, 2)
  assertSupplied(run.requests.at(-1).messages, true)
  return active
}

async function verifyAccess(run, original, { revoked = false } = {}) {
  const [active, closed, check] = await ptcReceipts(run, listActive, useCall({ action: 'list', state: 'closed' }),
    useCall({ action: 'check', required: ['review', 'plan'] }))
  if (revoked) {
    assert.equal(active.revision, 3)
    assert.deepEqual(active.uses, [])
    assert.deepEqual(closed.uses.map(u => [u.useId, u.state, u.cause]),
      original.uses.map(u => [u.useId, 'invalidated', 'access-revoked']))
    assert.equal(check.status, 'incomplete')
  } else {
    assert.deepEqual(active, original)
    assert.deepEqual(closed.uses, [])
    assert.deepEqual(check, { status: 'complete' })
  }
  // The proof must come from the first request, not the follow-up after the calls.
  assertSupplied(run.requests.at(-2).messages, !revoked)
}

async function resumeAccess(t, source, ready = false) {
  const version = { ...currentVersion, workspaceRegistry(workspace, ctx) {
    const registry = currentVersion.workspaceRegistry(workspace, ctx)
    return { ...registry, resolveBySession: id => ready ? registry.resolveBySession(id) : undefined }
  } }
  const run = await loop(t, source, { ...accessLoop, resume: true, version })
  ready = true
  return run
}

for (const scenario of ['ready', 'late', 'late without calls']) {
  test(`real PTC access on resume: ${scenario}`, installed, async t => {
    const source = await skills(t, { persistent: 'plan' })
    const first = await loop(t, source, accessLoop)
    const original = await openAccess(first)
    await first.close()

    const run = await resumeAccess(t, source, scenario === 'ready')
    let sdk
    run.ctx.on('system-prompt/assemble', async (_, { agent, toolStep }, next) => {
      const prompt = await next()
      if (agent === run.agent && toolStep) sdk ??= prompt.sections.find(s => s.name === 'tools:sdk')?.text
      return prompt
    })
    const read = scenario !== 'late without calls'
    const messages = await run.follow('Resume.', read ? program([
      'inspect((await tools.skill({ name: "notes" })).content)',
      'try { inspect((await tools.skill({ name: "plan" })).content) } catch (error) { inspect(error.message) }',
    ].join('\n')) : [])
    await verifyAccess(run, original)
    assert.match(sdk, /tools[.]skill:/)
    const enhanced = sdk.includes('tools.workflows_skill_use:')
    assert.doesNotMatch(sdk, /tools[.]workflows_role:/)
    if (scenario === 'ready') assert.ok(enhanced)
    const request = run.requests[0].messages
    assertSupplied(request, enhanced)
    const catalog = request.findLast(m => m.source?.kind === 'skill-catalog')
    assert.equal(catalog.content[0].text.includes('Loader: Workflows (normal / persistent).'), enhanced)
    assert.ok(catalog.source.entries.some(entry => entry.name === 'notes'))
    const plan = catalog.source.entries.find(entry => entry.name === 'plan')
    assert.equal(plan?.description, enhanced ? '[mode=persistent] Required method' : undefined)
    if (read) {
      assertSupplied(run.requests[1].messages, true)
      const result = messages.findLast(m => m.role === 'tool')
      assert.ok(!result.isError, JSON.stringify(result.content))
      assert.match(JSON.stringify(result.content), /notes body.*Requires mode=/)
    }
  })
}

for (const gap of [false, true]) {
  test(`real PTC access survives loader replacement ${gap ? 'across a missing step' : 'before dispatch'}`, installed, async t => {
    const run = await loop(t, await skills(t), accessLoop)
    const original = await openAccess(run)
    const remount = async () => { await run.ctx.plugin(await import('../src/loader.ts')) }
    run.beforeCommit(async () => {
      await run.loader.dispose()
      if (!gap) await remount()
    })
    const changed = await run.follow('Loader changes after capture.', program('inspect(await tools.skill({ name: "notes" }))'))
    const dispatch = run.session.ownEvents().findLast(e => e.type === 'tool/ptc-dispatch').data
    assert.equal(dispatch.name, 'skill')
    assert.equal(dispatch.error?.code, 'UNKNOWN_TOOL')
    assertSupplied(run.requests.at(-2).messages, false)
    assertSupplied(changed, !gap)
    if (gap) await remount()
    await verifyAccess(run, original)
  })
}

test('real PTC access survives a sibling change but a local restriction still closes both uses', installed, async t => {
  const source = await skills(t)
  const run = await loop(t, source, accessLoop)
  const original = await openAccess(run)
  await run.changeSiblingToolsAtAdmission()
  await run.follow('Only the sibling changed.')
  await verifyAccess(run, original)
  const restore = run.deny('skill')
  await run.changeSiblingToolsAtAdmission()
  try { assertSupplied(await run.follow('Skill restricted locally.'), false) }
  finally { restore() }
  await run.close()
  const cold = await loop(t, source, { ...accessLoop, resume: true })
  await verifyAccess(cold, original, { revoked: true })
})

test('real PTC revokes both uses when Skill management is restricted', installed, async t => {
  const run = await loop(t, await skills(t), accessLoop)
  const original = await openAccess(run)
  const restore = run.deny(useTool)
  try { assertSupplied(await run.follow('Skill management restricted.'), false) }
  finally { restore() }
  await verifyAccess(run, original, { revoked: true })
})

function assertMethodBodies(text) {
  for (const name of ['review', 'notes']) assert.equal(text.split(`${name} body`).length, 2, `one intact ${name} method`)
}

for (const managed of [false, true]) {
  test(`ordinary and direct reads supply both methods without persisting them (${managed ? 'enhanced' : 'native'})`, installed, async t => {
    const run = await loop(t, await skills(t), { managed })
    const messages = await run.follow('/review /notes', [['skill', { name: 'review' }], ['skill', { name: 'notes' }], listActive])
    const direct = messages.filter(m => m.source?.kind === 'skill-invocation')
    assertMethodBodies(direct.map(m => m.content[0].text).join('\n'))
    // Inspect the original results even when the request surface folded a duplicate body.
    const [review, notes, active] = run.session.ownEvents().filter(e => e.type === 'tool/result' && e.surfaceOp === 'append')
      .map(e => e.data.message.content[0].text)
    assertMethodBodies(`${review}\n${notes}`)
    assert.equal(JSON.parse(active).revision, 0)
  })
}

for (const realPtc of [false, true]) {
  test(`ordinary external Skill survives disabled workflow distribution (${realPtc ? 'PTC' : 'standard'})`, installed, async t => {
    const run = await loop(t, await skills(t), { managed: true, realPtc })
    run.ctx.skills.register({ name: 'outside', source: 'runtime', description: '[mode=persistent] External', content: 'Outside body' })
    await run.runtime.savePolicy(operator, policy(undefined, { skills: { enabled: false } }), 0, signal())
    const calls = realPtc ? program('inspect((await tools.skill({ name: "outside" })).content)') : [['skill', { name: 'outside' }]]
    const messages = await run.follow('Read the external method.', calls)
    const catalog = messages.findLast(m => m.source?.kind === 'skill-catalog').source.entries
    assert.ok(catalog.some(e => e.name === 'outside' && e.description === 'External'))
    assert.ok(!catalog.some(e => e.name === 'review'))
    assert.match(JSON.stringify(messages.findLast(m => m.role === 'tool').content), /Outside body/)
  })
}

test('direct reads use the current catalog after an incomplete first request', installed, async t => {
  const source = await skills(t, { persistent: 'plan' })
  const first = await loop(t, source, accessLoop)
  await first.follow('Read the catalog.')
  await first.close()
  const run = await resumeAccess(t, source)
  const gap = await run.follow('Resume before the first verified workspace cut.')
  assert.ok(gap.findLast(m => m.source?.kind === 'skill-catalog').source.incomplete)
  const restored = await run.follow('/review /notes')
  assertMethodBodies(restored.filter(m => m.source?.kind === 'skill-invocation').map(m => m.content[0].text).join('\n'))
})

test('real PTC returns both typed ordinary reads in one program', installed, async t => {
  const run = await loop(t, await skills(t), accessLoop)
  await run.follow('Load the two methods.', program([
    'inspect((await tools.skill({ name: "review" })).content)',
    'inspect((await tools.skill({ name: "notes" })).content)',
  ].join('\n')))
  const result = run.session.ownEvents().findLast(e => e.type === 'tool/result' && e.surfaceOp === 'append').data.message
  assert.ok(!result.isError, JSON.stringify(result.content))
  assertMethodBodies(result.content.map(b => b.text).join('\n'))
})

test('real PTC retains the same methods and evidence across a cold resume until exact end', installed, async t => {
  const source = await skills(t)
  const first = await loop(t, source, accessLoop)
  const [,, original] = await ptcReceipts(first, ['skill', { name: 'review', mode: 'persistent' }],
    useCall(pickUse('notes', 'Also needed', 'extra', 1)), listActive)
  assert.equal(original.revision, 2)
  const check = useCall({ action: 'check', required: ['review', 'notes'] })
  assertMethodBodies(section(first.requests.at(-1).messages))
  await first.close()
  const run = await loop(t, source, { ...accessLoop, resume: true })
  const [proof, active] = await ptcReceipts(run, check, listActive)
  assertMethodBodies(section(run.requests[0].messages))
  assert.deepEqual(proof, { status: 'complete' })
  assert.deepEqual(active, original)
  const useId = original.uses.find(u => u.skill === 'review').useId
  await ptcReceipts(run, useCall({ action: 'end', useId, expectedRevision: 2, operationId: 'done' }))
  const [ended] = await ptcReceipts(run, check)
  assert.deepEqual(ended, { status: 'incomplete', missing: [{ skill: 'review', reason: 'not-selected' }] })
})

test('AgentLoop cannot keep the built-in setup guide persistent or revive it by lifting a scope restriction', installed, async t => {
  const source = await skills(t)
  const run = await loop(t, source, { managed: true })
  await run.runtime.savePolicy(operator, policy(), 0, signal())
  const name = 'workflows-mapping', tool = 'workflows_mapping'
  await run.follow('Request a persistent use.', [['skill', { name, mode: 'persistent' }], listActive])
  const results = run.session.ownEvents().filter(e => e.type === 'tool/result').map(e => e.data.message)
  assert.equal(results[0].isError, true)
  assert.deepEqual(JSON.parse(results[1].content[0].text).uses, [])
  const restore = run.deny('skill')
  const seen = []
  run.ctx.on('system-prompt/assemble', async (_, { toolStep }, next) => {
    if (toolStep) seen.push(toolStep.declarations.some(d => d.name === tool))
    return next()
  })
  await run.follow('/workflows-mapping', [['fixture_action', {}]])
  assert.deepEqual(seen, [false, false])
  restore()
  await run.follow('No additional setup requested.')
  assert.equal(seen.at(-1), false)
  const admit = run.deny(tool)
  await run.follow('/workflows-mapping', [['fixture_action', {}]])
  assert.deepEqual(seen.slice(-2), [false, false])
  admit()
  await run.follow('/workflows-mapping', [['fixture_action', {}]])
  assert.deepEqual(seen.slice(-2), [false, true])
  await run.close()
  const next = await loop(t, source, { managed: true, resume: true })
  await next.follow('Continue unrelated work.')
  assert.ok(next.requests[0].tools.some(row => row.name === 'workflows_recommendation'))
  assert.ok(!next.requests[0].tools.some(row => row.name === tool))
  assert.equal(next.ctx.tools.getRegistration(tool, next.agent), undefined)
})

for (const realPtc of [false, true]) for (const managed of [false, true]) {
  test(`AgentLoop ${realPtc ? 'PTC' : 'standard'} ${managed ? 'enhanced' : 'native'} mapping lasts for one explicit setup only`, installed, async t => {
    const run = await loop(t, await skills(t), { realPtc, managed })
    await run.runtime.savePolicy(operator, policy(), 0, signal())
    const name = 'workflows-mapping', tool = 'workflows_mapping'
    const seen = []
    run.ctx.on('system-prompt/assemble', async (_, { agent, toolStep }, next) => {
      const prompt = await next()
      if (agent === run.agent && toolStep) seen.push(realPtc
        ? prompt.sections.some(s => s.name === 'tools:sdk' && s.text.includes('tools.workflows_mapping:'))
        : toolStep.declarations.some(d => d.name === tool))
      return prompt
    })
    const call = (key, args) => realPtc ? ['run_code', { description: 'Inspect setup',
      code: `inspect(await tools.${key}(${JSON.stringify(args)}))` }] : [key, args]
    const action = action => call(tool, { request: { action } })
    const first = await run.follow('Read the catalog.')
    assert.ok(first.some(m => m.source?.kind === 'skill-catalog' && m.source.entries.some(e => e.name === name)))
    assert.doesNotMatch(JSON.stringify(first), /tools[.]workflows_mapping:|<skill_content name="workflows-mapping">/)
    if (realPtc) await run.follow('Do not inspect.', program(`await tools.skill({ name: "${name}" })`))
    assert.ok(seen.every(flag => !flag))
    seen.length = 0
    const read = await run.follow('Inspect this binding.', [call('skill', { name }), action('help'), action('mapped'), action('end')])
    assert.deepEqual(seen, [false, true, true, true, false])
    const output = read.filter(m => m.role === 'tool').slice(-4).map(m => m.content[0].text)
    assert.match(output[0], /workflows_mapping/)
    assert.equal(JSON.parse(output[1]).action, 'help')
    assert.equal(JSON.parse(output[2]).configuration, 0)
    assert.equal(JSON.parse(output[3]).action, 'end')
    if (realPtc && managed) {
      seen.length = 0
      await run.follow('Finish even with a pending reread.', [call('skill', { name }), ...program(
        'inspect(await tools.skill({name:"workflows-mapping"})); inspect(await tools.workflows_mapping({request:{action:"end"}}))')])
      assert.deepEqual(seen, [false, true, false])
    }
    seen.length = 0
    const slash = await run.follow('/workflows-mapping', [call('fixture_action', {}), action('mapped')])
    assert.ok(slash.some(m => m.source?.kind === 'skill-invocation' && m.source.name === name))
    assert.deepEqual(seen, [false, true, true])
    assert.equal(JSON.parse(slash.findLast(m => m.role === 'tool').content[0].text).configuration, 0)
    const idle = await run.follow('Unrelated work.')
    assert.equal(seen.at(-1), false)
    if (realPtc) assert.doesNotMatch(JSON.stringify(idle), /tools[.]workflows_mapping: [(]args:/)
    assert.equal(run.ctx.tools.getRegistration(tool, run.agent), undefined)
  })
}

test('real PTC keeps recommendation independent of temporary mapping and Skill use', installed, async t => {
  const run = await loop(t, await skills(t), accessLoop)
  const original = await openAccess(run)
  await run.runtime.savePolicy(operator, policy(), 0, signal())
  const full = JSON.stringify(await run.follow('Full collaboration.'))
  assert.match(full, /tools\.workflows_recommendation: \(args: /)
  assert.doesNotMatch(full, /tools\.workflows_mapping: \(args: /)
  assert.doesNotMatch(full, /tools\.workflows_(?:record|controls|history|assign|delegate|responsibility|audit|team|window|decision|resource|worktree):/)
  await run.runtime.savePolicy(operator, { ...policy(), extensionEnabled: false }, 1, signal())
  const silent = JSON.stringify(await run.follow('Skills only.'))
  assert.match(silent, /tools[.]workflows_skill_use:/)
  assert.match(silent, /Retain unrelated context/)
  assert.doesNotMatch(silent, /workflows_(?:record|mapping|recommendation):|workflows-controls/)
  await verifyAccess(run, original)
})

test('an interrupted Skills shutdown cannot silently restore a persistent use on re-enable', installed, async t => {
  const source = await skills(t)
  const live = await mount(t, source)
  await live.prepare()
  const picked = await live.execute(useTool, { request: pickUse('review', 'Check the draft') })
  assert.equal(picked.value.status, 'selected')
  const off = await mount(t, source, live.snapshotUnits(), unit => {
    unit.putRecord = async () => { throw new Error('injected sidecar persistence failure') }
  })
  const disabled = policy(undefined, { skills: { enabled: false } })
  await off.runtime.savePolicy(operator, disabled, 0, signal())
  assert.equal(off.ctx.tools.get(useTool, off.root), undefined)
  await assert.rejects(off.runtime.savePolicy(operator, policy(), 1, signal()), /cleanup is unconfirmed/)
  assert.equal((await off.mounted.ports.readSessionPolicy('root', signal())).skillsEnabled, false)
  const resumed = await mount(t, source, off.snapshotUnits())
  await resumed.runtime.savePolicy(operator, policy(), 1, signal())
  await resumed.prepare()
  const closed = (await resumed.execute(useTool, { request: { action: 'list', state: 'closed' } })).value
  assert.equal(closed.revision, 2)
  assert.deepEqual(closed.uses.map(u => [u.useId, u.state, u.cause]), [[picked.value.use.useId, 'invalidated', 'skills-disabled']])
  const renew = revision => resumed.execute(useTool, { request: pickUse('review', 'Resume', 'renew', revision) })
  assert.equal((await renew(1)).isError, true)
  assert.equal((await renew(2)).value.status, 'selected')
})

test('a missing initial write acknowledgement cannot hide a durable use from shutdown cleanup', installed, async t => {
  const source = await skills(t)
  const first = await mount(t, source, undefined, unit => {
    const write = unit.putRecord.bind(unit)
    unit.putRecord = async (...args) => { await write(...args); throw new Error('after first durable write') }
  })
  await first.prepare()
  const lost = await first.execute(useTool, { request: pickUse('plan', 'Plan work') })
  assert.match(lost.error.message, /unknown.*original operation/i)
  await first.runtime.savePolicy(operator, policy(undefined, { skills: { enabled: false } }), 0, signal())
  await assert.rejects(first.runtime.savePolicy(operator, policy(), 1, signal()), /cleanup is unconfirmed/)
  const resumed = await mount(t, source, first.snapshotUnits())
  await resumed.runtime.savePolicy(operator, policy(), 1, signal())
  await resumed.prepare()
  const original = await resumed.execute(useTool, { request: { action: 'operation', operationId: 'first' } })
  assert.equal(original.value.revision, 2)
  assert.equal(original.value.current, 'invalidated')
  assert.equal(original.value.cause, 'skills-disabled')
})

for (const phase of ['before provider read', 'before root append']) for (const change of ['sibling Team', 'owner Team', 'same-name replacement']) {
  test(`real PTC: ${change} ${phase} of the mapping guide`, installed, async t => {
    const run = await loop(t, await skills(t), accessLoop)
    await run.runtime.savePolicy(operator, policy(), 0, signal())
    await run.follow('Check available methods.')
    const sibling = await run.fork()
    const { ctx, agent, session } = run
    const target = change === 'owner Team' ? agent : sibling.agent
    const board = teamFixture({ ctx, agents: ctx.agents, root: target }, { enabled: false })
    const tool = 'workflows_mapping', name = 'workflows-mapping'
    let interrupted = false, early
    const disrupt = () => {
      early = ctx.tools.getRegistration(tool, agent)
      if (change !== 'same-name replacement') {
        board.enabled = true
        target.session.append('team/mode', { enabled: true })
        board.enabled = false
        target.session.append('team/mode', { enabled: false })
      } else run.shadow(name)()
      interrupted = true
    }
    if (phase === 'before provider read') ctx.on('tools/execute', (exec, next) => {
      if (!interrupted && exec.agent === agent && exec.name === 'skill') disrupt()
      return next()
    })
    else ctx.on('tools/result', (exec, result) => {
      if (interrupted || exec.agent !== agent || exec.name !== 'run_code' || result.isError) return
      if (!session.ownEvents().some(e => e.type === 'tool/ptc-dispatch' && e.data.rootCallId === exec.callId
        && e.data.name === 'skill' && !e.data.isError)) return
      disrupt()
    })
    const messages = await run.follow('Check the binding.', [
      ...program(`inspect(await tools.skill({ name: "${name}" }))`),
      ...program('inspect(typeof tools.workflows_mapping)'),
    ])
    assert.ok(interrupted)
    assert.equal(early, undefined)
    const output = messages.filter(m => m.role === 'tool').slice(-2).map(m => m.content[0].text)
    assert.match(output[0], /workflows_mapping/)
    assert.equal(output[1].trim(), change === 'sibling Team' ? 'function' : 'undefined')
  })
}
