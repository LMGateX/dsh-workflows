import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { createRequire, registerHooks } from 'node:module'
import { isAbsolute, join } from 'node:path'
import { pathToFileURL } from 'node:url'

// Default suite uses the locked real Registry. Set the same explicit host-root
// seam as host.test.mjs to run the native loader suite. No skip is counted as a
// native-loader result; the release command must set REQUIRED=1 as well.
const hostRoot = process.env.DSH_CONTROLS_HOST_ROOT
if (process.env.DSH_SKILL_LOADER_REQUIRED === '1') assert(hostRoot, 'native loader requires DSH_CONTROLS_HOST_ROOT')
const localRequire = createRequire(import.meta.url)
const hostRequire = hostRoot ? createRequire(pathToFileURL(join(hostRoot, 'package.json'))) : localRequire
if (hostRoot) {
  assert(isAbsolute(hostRoot))
  const treeURL = new URL('../', import.meta.url).href
  registerHooks({ resolve(specifier, context, next) {
    if (context.parentURL?.startsWith(treeURL) && specifier.startsWith('@deepseek-ai/')) {
      return { url: pathToFileURL(hostRequire.resolve(specifier)).href, shortCircuit: true }
    }
    return next(specifier, context)
  } })
}
const load = name => import(pathToFileURL(hostRequire.resolve(name)).href)
const { Context } = await load('@deepseek-ai/cordis')
const { default: SkillRegistry, isModelInvocable, renderSkillContent } = await load('@deepseek-ai/dsh-skill')
const plugin = await import('../lib/index.js')

// Agreed seams: public provider -> real Registry; native loader execution is
// added through an explicit isolated host below, never a mocked invocation gate.
async function mount(channel, { withPolicy = false } = {}) {
  const ctx = new Context()
  const registry = ctx.plugin(SkillRegistry)
  await registry
  const delivery = withPolicy ? ctx.plugin(plugin, { channel }) : ctx.plugin({ inject: ['skills'], apply(scope) {
    scope.skills.registerProvider(control => plugin.createMattPocockSkillProvider(channel, { lifecycleSignal: control.signal }))
  } })
  await delivery
  return { ctx, async dispose() { await delivery.dispose(); await registry.dispose() } }
}

test('default plugin mount cannot serve unverified lookups before its optional policy host is ready', async () => {
  const mounted = await mount('stable', { withPolicy: true })
  try {
    const fake = { scope: { id: 'untrusted' }, cwd: '/claims/to/be/a/workspace' }
    assert.equal((await mounted.ctx.skills.list(fake)).length, 0)
    assert.equal(Boolean(await mounted.ctx.skills.get('tdd', fake)), false)
    assert.equal((await mounted.ctx.skills.list()).length, 0)
  } finally { await mounted.dispose() }
})

for (const channel of ['stable', 'beta']) {
  test(channel + ': real Registry makes all 27 source Skills model-readable, preserving 11/16 source policy', async () => {
    const sourceRows = plugin.CATALOG.skills.filter(row => row.channels.includes(channel))
    assert.equal(sourceRows.length, 27)
    assert.equal(sourceRows.filter(row => row.invocation.modelInvocable).length, 11)
    assert.equal(sourceRows.filter(row => !row.invocation.modelInvocable && row.invocation.userInvocable).length, 16)
    const mounted = await mount(channel)
    try {
      const summaries = await mounted.ctx.skills.list()
      assert.deepEqual(summaries.filter(isModelInvocable).map(row => row.name), plugin.CATALOG.channels[channel])
      for (const row of sourceRows) {
        const summary = summaries.find(value => value.name === row.name)
        const definition = await mounted.ctx.skills.get(row.name)
        assert(definition, row.name)
        assert.deepEqual(definition.invocation, summary.invocation)
        assert.equal(definition.description, summary.description)
        const bytes = await readFile(definition.path)
        const body = bytes.subarray(row.bodyByteOffset).toString('utf8')
        assert(definition.content.endsWith(body), row.name + ': exact contiguous source suffix')
        assert.equal(definition.content.split(body).length - 1, 1, row.name + ': source appears once')
        const preface = definition.content.slice(0, -body.length)
        assert(preface.length > 0, row.name + ': typed content carries adapter preface')
        assert(preface.includes(JSON.stringify(definition.path)), row.name + ': safely encoded source file')
        const line = bytes.subarray(0, row.bodyByteOffset).toString('utf8').split('\n').length
        assert.match(preface, new RegExp('sourceBodyStartLine[^0-9]*' + line + '(?![0-9])'))
        assert.match(preface, /resourceBase/)
        if (!row.invocation.modelInvocable) {
          assert.match(summary.description, /user-only/i)
          assert(summary.description.endsWith(row.description))
          assert.match(preface, /user-only/i)
        }
        const rendered = renderSkillContent(definition)
        assert(rendered.includes(definition.content))
        assert(rendered.includes(definition.resourceBase.path))
      }
      assert.equal(summaries.filter(row => /user-only/i.test(row.description)).length, 16)
    } finally { await mounted.dispose() }
  })
}


// These tests are mechanical public-interface coverage, not live child/model
// behavior. Only the working-directory boundary is a side-effect-free fixture;
// SkillRegistry, scoped layers, tool definition, invocation checks and render
// are the actual installed host implementations.
if (hostRoot) {
  const { ToolsService } = await load('@deepseek-ai/dsh-tools')
  const { default: SystemPrompt } = await load('@deepseek-ai/dsh-system-prompt')
  const { SessionProjectionRegistry } = await load('@deepseek-ai/dsh-session-projection')
  const { TestSessionDataService } = await import('./fixtures/session-sdk.mjs')
  const { AgentRegistry } = await load('@deepseek-ai/dsh-agent')
  const { scopeTarget } = await load('@deepseek-ai/dsh-scope')
  const { createUserMessage } = await load('@deepseek-ai/dsh-llm')
  const nativeSkill = await load('@deepseek-ai/dsh-tool-skill')
  const { createScope } = await load('@deepseek-ai/dsh-scope')

  async function nativeMount(channel, providerOptions) {
    const ctx = new Context()
    const fibers = []
    for (const service of [TestSessionDataService, SessionProjectionRegistry, SystemPrompt, ToolsService, SkillRegistry, AgentRegistry]) {
      const fiber = ctx.plugin(service)
      await fiber
      fibers.push(fiber)
    }
    const toolRoot = ctx.plugin(await load('@deepseek-ai/dsh-tool-registry-native'))
    await toolRoot
    fibers.push(toolRoot)
    const parent = { id: 'content-parent', cwd: '/synthetic/parent' }
    const child = { id: 'content-child', cwd: '/synthetic/child' }
    const stranger = { id: 'unrelated', cwd: '/synthetic/unrelated' }
    const ownerScope = createScope(ctx, parent)
    const childScope = createScope(ctx, child, { parent })
    const unrelatedScope = createScope(ctx, stranger)
    let deliveryControl
    const delivery = ownerScope.ctx.plugin({ name: 'content-test-delivery', inject: ['skills'], apply(scope) {
      scope.skills.registerProvider(control => {
        deliveryControl = control
        return plugin.createMattPocockSkillProvider(channel, { ...providerOptions, lifecycleSignal: control.signal })
      })
    } })
    await delivery
    fibers.push(delivery)
    // Mount the public loader with its own dependency declaration; no agent
    // factory, live AgentLoop, model or working-directory effects are needed.
    ctx.provide('workingDirectory', {
      async ensure(agent, signal) { signal?.throwIfAborted(); return agent.cwd },
      host() { return undefined }, // This fixture models a local checkout only.
    })
    const loader = ctx.plugin(nativeSkill)
    await loader
    fibers.push(loader)
    assert(ctx.get('tools')?.get('skill', parent), 'actual native Skill loader must mount')
    return { ctx, parent, child, stranger, ownerScope, childScope, unrelatedScope, invalidate: () => deliveryControl.invalidate(),
      async dispose() {
        for (const fiber of fibers.reverse()) await fiber.dispose()
        await unrelatedScope.dispose(); await childScope.dispose(); await ownerScope.dispose()
      },
    }
  }

  for (const channel of ['stable', 'beta']) {
    test(channel + ': native skill.execute returns printable complete typed content and rendered resources in parent/child-like scope', async () => {
      const f = await nativeMount(channel)
      try {
        const scopeFailures = []
        for (const agent of [f.parent, f.child]) {
          const tool = f.ctx.tools.get('skill', agent)
          assert(tool && tool.output.schema && tool.output.render)
          const summaries = await f.ctx.skills.list({ scope: agent, cwd: agent.cwd })
          assert.equal(summaries.length, 27)
          // allSettled ensures every one of 27 actually executes even on RED.
          const results = await Promise.allSettled(summaries.map(async summary => {
            const args = { name: summary.name }
            const value = await tool.execute(args, { agent, signal: new AbortController().signal })
            const definition = await f.ctx.skills.get(summary.name, { scope: agent, cwd: agent.cwd })
            assert.deepEqual(Object.keys(value).sort(), ['content', 'name', 'provider', 'resourceBase'])
            const printed = JSON.stringify(value) // full PTC-style printing, no preview/truncation
            const recovered = JSON.parse(printed)
            assert.equal(recovered.content, definition.content)
            assert.deepEqual(recovered.resourceBase, definition.resourceBase)
            assert.match(recovered.content, /sourceFile:/)
            assert.match(recovered.content, /sourceBodyStartLine:/)
            assert.match(recovered.content, /resourceBase:/)
            const row = plugin.CATALOG.skills.find(row => row.name === summary.name)
            const bytes = await readFile(definition.path)
            const body = bytes.subarray(row.bodyByteOffset).toString('utf8')
            assert(recovered.content.endsWith(body))
            assert.equal(recovered.content.split(body).length - 1, 1)
            if (!row.invocation.modelInvocable) assert.match(recovered.content, /user-only/i)
            const rendered = await tool.output.render(args, value)
            const text = rendered.filter(block => block.type === 'text').map(block => block.text).join('\n')
            assert(text.includes(recovered.content))
            assert(text.includes(value.resourceBase.path))
            return value.name
          }))
          results.forEach((result, index) => {
            if (result.status === 'rejected') scopeFailures.push(agent.id + '/' + summaries[index].name + ': ' + result.reason.message.split('\n')[0])
          })
        }
        assert.deepEqual(await f.ctx.skills.list({ scope: f.stranger }), [])
        const tool = f.ctx.tools.get('skill', f.stranger)
        await assert.rejects(tool.execute({ name: 'ask-matt' }, { agent: f.stranger }), /unknown|available/)
        assert.deepEqual(scopeFailures, [])
      } finally { await f.dispose() }
    })
  }


  test('native loader retains false/false source disablement without falling back to bundled policy', async () => {
    const input = structuredClone(plugin.CATALOG)
    input.skills.find(row => row.name === 'ask-matt').invocation = { modelInvocable: false, userInvocable: false }
    const catalog = plugin.parseCatalog(JSON.stringify(input))
    const f = await nativeMount('stable', { catalog })
    try {
      for (const agent of [f.parent, f.child]) {
        const summary = (await f.ctx.skills.list({ scope: agent })).find(row => row.name === 'ask-matt')
        assert.deepEqual(summary.invocation, { modelInvocable: false, userInvocable: false })
        const tool = f.ctx.tools.get('skill', agent)
        await assert.rejects(tool.execute({ name: 'ask-matt' }, { agent }), /not available for model invocation/)
      }
    } finally { await f.dispose() }
  })

  test('native loader gates the actual scope, not the working directory or a cached candidate', async () => {
    const allowed = new Set()
    const f = await nativeMount('stable', { scopeAllowed: async scope => allowed.has(scope) })
    const childLookup = { scope: f.child, cwd: f.parent.cwd }
    const ownerLookup = { scope: f.parent, cwd: f.parent.cwd }
    try {
      allowed.add(f.parent); allowed.add(f.child)
      assert.equal((await f.ctx.skills.list(ownerLookup)).length, 27)
      assert.equal((await f.ctx.skills.list(childLookup)).length, 27)
      assert.equal((await f.ctx.tools.get('skill', f.child).execute({ name: 'tdd' }, { agent: f.child })).name, 'tdd')

      allowed.delete(f.child)
      assert.equal(await f.ctx.skills.get('tdd', childLookup), undefined, 'a retained registry candidate cannot authorize a load')
      f.invalidate()
      assert.deepEqual(await f.ctx.skills.list(childLookup), [])
      assert.equal((await f.ctx.skills.list(ownerLookup)).length, 27, 'same cwd in another scope keeps its own decision')
      await assert.rejects(f.ctx.tools.get('skill', f.child).execute({ name: 'tdd' }, { agent: f.child }), /unknown|available/)
    } finally { await f.dispose() }
  })

  test('revoking the workspace gate during a held body read discards the result', async () => {
    let enabled = true
    const started = Promise.withResolvers()
    const release = Promise.withResolvers()
    const f = await nativeMount('stable', {
      scopeAllowed: async () => enabled,
      async readSkillFile(handle, signal) {
        started.resolve()
        await release.promise
        return handle.readFile({ signal })
      },
    })
    try {
      const lookup = { scope: f.child, cwd: f.child.cwd }
      assert.equal((await f.ctx.skills.list(lookup)).length, 27)
      const loading = f.ctx.skills.get('tdd', lookup)
      await started.promise
      enabled = false
      f.invalidate()
      release.resolve()
      assert.equal(Boolean(await loading), false, 'no body from an open accepted candidate may survive revocation')
    } finally { release.resolve(); await f.dispose() }
  })

  test('native model catalog and slash loading exclude only the disabled provider', async () => {
    let enabled = true
    const f = await nativeMount('stable', { scopeAllowed: async () => enabled })
    const remove = f.ctx.skills.register({ name: 'other-skill', description: 'Other provider', content: 'elsewhere', source: 'runtime' })
    // The real catalog listener reads prior publications from the session. This
    // use case models a first pending request before the user message is committed.
    f.child.session = { seq: 0, surface: { nodes: [] } }
    const propose = async () => {
      const messages = [createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: '/tdd' }] })]
      const signal = new AbortController().signal
      return f.ctx.waterfall(scopeTarget(f.child, f.child), 'agent/pre-step', { agent: f.child, messages, signal },
        async () => ({ kind: 'enter', messages }))
    }
    const currentCatalog = decision => decision.messages.find(message => message.source.kind === 'skill-catalog')?.source.entries.map(entry => entry.name)
    try {
      const open = await propose()
      assert(currentCatalog(open).includes('tdd'))
      assert(open.messages.some(message => message.source.kind === 'skill-invocation' && message.source.name === 'tdd'))
      enabled = false
      f.invalidate()
      const shut = await propose()
      assert.deepEqual(currentCatalog(shut), ['other-skill'])
      assert.equal(shut.messages.some(message => message.source.kind === 'skill-invocation'), false)
    } finally { remove(); await f.dispose() }
  })

  test('native catalog and pinned source publish membership on the first step, not the next turn', async () => {
    const { WorkflowManager } = await import('../lib/workflows/manager.js')
    const { withWorkflowIdentity } = await import('../lib/workflows/identity.js')
    const f = await nativeMount('stable', { scopeAllowed: async () => false })
    const agent = f.child, events = []
    agent.session = { seq: 0, surface: { nodes: [] }, eventAt: i => events[i] }
    const manager = new WorkflowManager('stable', () => {}, assert.fail)
    const binding = { primary: 'matt', extras: [], winners: {} }
    const host = { scope: async () => ({ sessionId: agent.id, workspaceId: 'W', root: agent.cwd, running: true }),
      read: async () => ({ library: { sources: [], fallback: binding }, authoringEnabled: true }), session: async () => binding }
    f.ctx.skills.registerProvider(() => manager.provider(async () => host))
    f.ctx.on('agent/pre-step', async ({ agent, signal }, next) => {
      await manager.begin(host, agent, signal)
      return withWorkflowIdentity(f.ctx, manager, host, agent, signal, await next())
    }, { prepend: true })
    const propose = async () => {
      const messages = [createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: '检查一下 Matt Pocock 的skill 能否被加载' }] })]
      return f.ctx.waterfall(scopeTarget(agent, agent), 'agent/pre-step', { agent, messages, signal: new AbortController().signal },
        async () => ({ kind: 'enter', messages }))
    }
    try {
      const first = await propose()
      const identity = decision => decision.messages.find(m => m.source.kind === 'workflows-identity')?.content[0].text
      assert.match(identity(first), /Primary: "Matt Pocock"/)
      assert.match(identity(first), /\btdd\b/)
      assert.doesNotMatch(identity(first), /workflow-authoring|Additional|Release:|Entry:/)
      for (const data of first.messages) {
        const seq = events.length
        events.push({ seq, type: 'user/message', data })
        agent.session.surface.nodes.push(seq)
      }
      agent.session.seq = events.length
      assert.equal(identity(await propose()), undefined)
      agent.session.surface.nodes = []
      assert.equal(identity(await propose()), identity(first))
    } finally { await manager.close(); await f.dispose() }
  })

  test('native loader observes delivery closure and re-opening in both inherited scopes', async () => {
    let enabled = true
    const f = await nativeMount('stable', { scopeAllowed: async () => enabled })
    try {
      for (const agent of [f.parent, f.child]) {
        const tool = f.ctx.tools.get('skill', agent)
        assert.equal((await tool.execute({ name: 'tdd' }, { agent })).name, 'tdd')
      }
      enabled = false
      f.invalidate()
      for (const agent of [f.parent, f.child]) {
        assert.deepEqual(await f.ctx.skills.list({ scope: agent }), [])
        const tool = f.ctx.tools.get('skill', agent)
        await assert.rejects(tool.execute({ name: 'tdd' }, { agent }), /unknown|available/)
      }
      enabled = true
      f.invalidate()
      for (const agent of [f.parent, f.child]) {
        const tool = f.ctx.tools.get('skill', agent)
        assert.equal((await tool.execute({ name: 'tdd' }, { agent })).name, 'tdd')
      }
    } finally { await f.dispose() }
  })

  test('native loader respects same-name provider precedence, child shadow and actual tool restriction', async () => {
    const f = await nativeMount('stable')
    const additions = []
    function override(context, providerName, content, modelInvocable) {
      const candidate = Object.freeze({ name: 'ask-matt', description: 'Synthetic override',
        source: 'project-dsh', provider: providerName, rank: 100, locator: providerName,
        invocation: Object.freeze({ modelInvocable, userInvocable: true }) })
      const fiber = context.plugin({ name: providerName, inject: ['skills'], apply(scope) {
        scope.skills.registerProvider(() => ({ name: providerName, list: async () => [candidate],
          get: async selected => selected === candidate ? { ...candidate, content } : undefined }))
      } })
      additions.push(fiber)
      return fiber
    }
    try {
      await override(f.ownerScope.ctx, 'content-project-override', 'Parent project body only.', true)
      for (const agent of [f.parent, f.child]) {
        const tool = f.ctx.tools.get('skill', agent)
        const value = await tool.execute({ name: 'ask-matt' }, { agent })
        assert.equal(value.content, 'Parent project body only.')
        assert.equal(value.provider, 'content-project-override')
      }
      await override(f.childScope.ctx, 'content-child-override', 'Child-only body.', false)
      const childTool = f.ctx.tools.get('skill', f.child)
      await assert.rejects(childTool.execute({ name: 'ask-matt' }, { agent: f.child }), /not available for model invocation/)
      assert.equal((await f.ctx.tools.get('skill', f.parent).execute({ name: 'ask-matt' }, { agent: f.parent })).content, 'Parent project body only.')
      const mask = f.childScope.ctx.plugin({ name: 'content-child-tool-mask', inject: ['tools'], apply(scope) {
        scope.tools.restrict({ deny: ['skill'] })
      } })
      await mask
      additions.push(mask)
      assert.equal(f.ctx.tools.get('skill', f.child), undefined)
      assert(f.ctx.tools.get('skill', f.parent))
      assert(f.ctx.tools.get('skill', f.stranger))
      const execute = agent => f.ctx.tools.execute({ agent, signal: new AbortController().signal,
        calls: [{ type: 'tool-call', id: 'native-skill-mask', name: 'skill', arguments: JSON.stringify({ name: 'ask-matt' }) }],
      }).then(batch => batch.results[0].result)
      const denied = await execute(f.child)
      assert.equal(denied.isError, true)
      assert.match(denied.error.message, /unknown tool/i)
      const allowed = await execute(f.parent)
      assert.equal(allowed.isError, false)
      assert.equal(allowed.value.content, 'Parent project body only.')
    } finally {
      for (const fiber of additions.reverse()) await fiber.dispose()
      await f.dispose()
    }
  })

}
