import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const bundle = '@fixture/skill-loader-web'
const target = 'include:skill-loader-probe'
const presets = ['standard', 'ptc', 'chat', 'minimal']

export function skillBindings(prompt) {
  const section = /Available `run_code` tool `skill`:\n\n([^\n]+)\n```ts\ntools\.skill: \(args: [{]\n([\s\S]*?)\n[}]\) => Promise<([\s\S]*?)>\n```/g
  return Array.from(prompt.matchAll(section), ([, description, parameters, output]) => ({ description, parameters, output }))
}

export async function prepare({ overrides }, load, sdk) {
  if (!overrides) return []
  const { loadOverlayPatches } = await load('app-boot')
  const preset = id => {
    const path = sdk.resolve(`@deepseek-ai/dsh-web-app/presets/${id}.patch.yml`)
    return loadOverlayPatches('web-test', path)[0].insert[0]
  }
  const standard = preset('standard')
  if (overrides === 'identical') return [standard]
  if (overrides === 'removed') standard.config.plugins = standard.config.plugins.filter(row => row.id !== 'tool-skill')
  else standard.config.name = 'My Standard'
  return [standard]
}

async function composition(ctx) {
  const roster = await ctx.agentPresets.list()
  assert.deepEqual(roster.map(row => row.id), ['ptc', 'chat', 'standard', 'minimal'])
  assert.equal((await ctx.agentPresets.resolve()).id, 'ptc')
  assert.equal((await ctx.agentPresets.resolve('cordis')).id, 'standard')
  for (const row of roster) assert.equal(row.broken, undefined, row.broken)
  for (const id of presets) {
    const entry = ctx.loader.resolve('include:preset-' + id)
    const original = entry.options.config
    assert(!JSON.stringify(original).includes(bundle), 'never write the runtime selector into the declaration')
    const effective = entry.fiber.effectiveConfig
    const normalized = { ...effective, plugins: effective.plugins.map(row => row.name === bundle + '/skill'
      ? { ...row, name: '@deepseek-ai/dsh-tool-skill' } : row) }
    assert.deepEqual(normalized, original)
  }
  const modules = ctx.agentPresets.inspectCompositions()
  assert.equal(modules.length, presets.length)
  return Object.fromEntries(modules.map(({ id, modules, leakedServices }) => {
    assert.deepEqual(leakedServices, [])
    return [id, modules.map(m => m.moduleName).sort()]
  }))
}

async function consume(ctx, load) {
  const { LlmAdapter, createUserMessage } = await load('llm')
  const requests = []
  let call
  ctx.llm.registerAdapter(['fixture'], new class extends LlmAdapter {
    async resolveModel(provider, id) { return { provider, id, name: id, toolUpdate: 'in-history' } }
    async *stream(request) {
      requests.push(request)
      if (call && requests.length === 1) {
        yield { type: 'block-start', index: 0, blockType: 'tool-call' }
        yield { type: 'block-end', index: 0, block: { type: 'tool-call', id: 'load',
          name: call.name, arguments: JSON.stringify(call.args) } }
        yield { type: 'finish', reason: { kind: 'tool-calls' } }
        return
      }
      yield { type: 'block-end', index: 0, block: { type: 'text', text: 'done' } }
      yield { type: 'finish', reason: { kind: 'stop' } }
    }
  }())
  // Register a user-invocable namesake on both stock readers.
  for (const name of ['probe', 'official-plugins']) {
    ctx.skills.register({ name, provider: 'probe', source: 'runtime', description: 'Read ' + name, content: 'BODY ' + name })
  }
  const observations = {}
  for (const id of presets) {
    requests.length = 0
    const handle = await ctx.agents.create({ sessionId: randomUUID(), meta: { cwd: process.cwd(), agentPreset: id },
      agentOptions: { provider: 'fixture', model: 'fixture' },
      setup: async scope => { await ctx.agentPresets.mount(scope, id) } })
    try {
      const { agent } = handle
      assert.equal(ctx.agentPresets.composedPreset(agent.ctx), id)
      call = id === 'ptc' ? { name: 'run_code', args: {
        code: "inspect(await tools.skill({ name: 'probe' }))", description: 'Read the local fixture Skill' } }
        : ctx.tools.get('skill', agent) && { name: 'skill', args: { name: 'probe' } }
      agent.followup(createUserMessage({ content: [{ type: 'text', text: '/probe /probe /official-plugins' }],
        source: { kind: 'user' } }))
      await agent.whenIdle()
      assert.equal(requests.length, call ? 2 : 1, id)
      const { messages, tools } = requests[0]
      const sources = kind => messages.filter(m => m.source?.kind === kind)
      const results = requests.at(-1).messages.filter(m => m.role === 'tool')
      assert.equal(results.length, call ? 1 : 0)
      for (const result of results) assert.equal(result.isError, false, JSON.stringify(result.content))
      const text = m => m.content.map(block => block.text).join('')
      observations[id] = {
        definition: tools.filter(t => t.name === 'skill'),
        sdk: skillBindings(text(messages[0])),
        catalogText: sources('skill-catalog').map(text),
        catalogs: sources('skill-catalog').map(m => m.source.entries),
        invocations: sources('skill-invocation').map(m => m.source.name),
        direct: sources('skill-invocation').filter(m => m.source.name === 'probe').map(text),
        results: results.map(text),
      }
    } finally { await handle.dispose() }
  }
  return observations
}

export async function exercise(ctx, { install, save, toggle, remove, cancel, overrides }, load) {
  const before = await composition(ctx)
  assert.equal(ctx.profileContext.name, 'web')
  if (overrides === true) assert.equal((await ctx.agentPresets.readDocument('standard')).name, 'My Standard')
  if (install) {
    const result = await ctx.pluginManager.installBundle(install)
    assert.equal(result.application, 'applied', JSON.stringify(result))
  }
  if (save !== undefined) {
    const entry = ctx.loader.resolve(target)
    const persist = async next => {
      await ctx.configEditor.edit(entry, current => ({ ...current, next }))
      assert.equal(entry.fiber.effectiveConfig.next.get(), next)
    }
    await persist(save)
    assert.deepEqual(await composition(ctx), before)
    if (cancel) await persist(!save)
    // A real manager-driven HMR cycle. Then force fresh preset resolution,
    // not just a read of an Agent retained from before the setting changed.
    const plugin = (await ctx.pluginManager.listPlugins()).find(row => row.moduleName === bundle)
    const previous = entry.fiber
    for (const enabled of [false, true]) {
      const result = await ctx.pluginManager.setPluginEnabled(plugin.entryId, enabled)
      assert.equal(result.application, 'applied', JSON.stringify(result))
      assert.equal(!!ctx.loader.resolve(target).fiber?.isReady, enabled)
    }
    assert.notEqual(ctx.loader.resolve(target).fiber, previous)
    await ctx.loader.resolve('include:preset-standard').fiber.restart()
    assert.deepEqual(await composition(ctx), before)
  }
  if (toggle !== undefined || remove) {
    for (const id of ['standard', 'ptc']) assert.equal(before[id].includes(bundle + '/skill'), !toggle)
    const result = remove ? await ctx.pluginManager.removeBundle(bundle) : await ctx.pluginManager.setBundleEnabled(bundle, toggle)
    assert.equal(result.application, 'applied', JSON.stringify(result))
    const item = (await ctx.pluginManager.listBundles()).find(row => row.name === bundle)
    if (remove) assert.equal(item, undefined)
    else assert.equal(item.enabled, toggle)
  }
  const status = ctx.get('loaderProbe')
  const mounted = {}
  if (status) for (const id of presets) {
    const lease = await ctx.agentPresets.acquireScope(id)
    try { mounted[id] = status.mounted.get(lease.key) }
    finally { await lease[Symbol.asyncDispose]() }
  }
  return { modules: await composition(ctx), agents: await consume(ctx, load), mounted,
    reasons: Object.fromEntries(status?.reasons ?? []) }
}
