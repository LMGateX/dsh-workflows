import { addAbortListener } from 'node:events'
import type { Context, Fiber } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'

import { CATALOG } from './catalog.js'
import { WorkflowManager } from './workflows/manager.js'
import type { WorkflowHost } from './workflows/host.js'

export { CATALOG, parseCatalog } from './catalog.js'
export type { CatalogInvocation, CatalogSkill, SkillCatalog } from './catalog.js'
export { PACKAGE_ROOT, PROVIDER_NAME, createMattPocockSkillProvider } from './provider.js'
export type { ProviderDiagnostic, ProviderOptions, SkillFileReader } from './provider.js'

export const name = 'dsh-workflows'
export const inject = ['skills'] as const

/**
 * Channels declared by the vendored distribution. Sorting is stable and the set is
 * closed for one mount: an unknown channel name is rejected rather than silently empty.
 */
export const CHANNELS: readonly string[] = Object.freeze(Object.keys(CATALOG.channels).sort())

/** Channel names are data-driven, so the type is a string validated against {@link CHANNELS}. */
export type Channel = string

/** Channel used when a profile selects none: `stable` when declared, otherwise the first channel. */
export const DEFAULT_CHANNEL: Channel = CHANNELS.includes('stable') ? 'stable' : CHANNELS[0]!

export interface Config {
  channel: Channel
  /** Opt in to the binding-first delegate creation tool. Default false. */
  delegate?: boolean
}

export const Config: Schema<Config> = Schema.object({
  channel: Schema.union([...CHANNELS]).default(DEFAULT_CHANNEL),
  delegate: Schema.boolean().default(false).description('注册绑定式 workflows_delegate（默认关闭；普通派发用宿主原生 subagent）'),
}).description('选择 Matt Pocock 技能分发渠道')

/** Settle only this bundle's policy Host activation, not the surrounding loader or profile. */
async function settleHostMount(fiber: Fiber, signal?: AbortSignal): Promise<void> {
  signal?.throwIfAborted()
  if (signal === undefined) { await fiber.await(); return }
  let subscription: Disposable | undefined
  const cancelled = new Promise<never>((_, reject) => {
    subscription = addAbortListener(signal, () => reject(signal.reason))
  })
  try { await Promise.race([fiber.await(), cancelled]) }
  finally { subscription?.[Symbol.dispose]() }
}

/** Mount one provider; use only the verified Host scope to choose its contents. */
export function apply(ctx: Context, config: Config = { channel: DEFAULT_CHANNEL }): void {
  const logger = ctx.logger(name)
  let workflows: WorkflowHost | undefined
  let hostMount: Fiber | undefined
  let invalidate = () => {}
  const manager = new WorkflowManager(config.channel, () => invalidate(), text => logger.warn(text), async (scope, signal) => {
    const { skills } = await ctx.skills.snapshot({ scope: scope.agent, cwd: scope.root, signal })
    return new Set(skills.filter(skill => skill.provider !== name).map(skill => skill.name))
  })
  ctx.skills.registerProvider(control => {
    invalidate = control.invalidate
    control.signal.addEventListener('abort', () => { void manager.close().catch(error => logger.warn(String(error))) }, { once: true })
    return manager.provider(async signal => {
      if (!workflows && hostMount) await settleHostMount(hostMount, signal)
      control.signal.throwIfAborted()
      return workflows
    })
  })
  if (typeof ctx.inject === 'function') hostMount = ctx.inject(['storageDomain', 'tools', 'agents', 'workspaceRegistry', 'sessionQuery', 'systemPrompt', 'typert', 'connection'], async (scope) => {
    let active = true
    scope.effect(() => () => {
      active = false
      workflows = undefined
      invalidate()
    })
    try {
      const [{ mountHost }, { createRuntime }] = await Promise.all([import('./host.js'), import('./runtime.js')])
      if (!active) return
      const host = await mountHost(scope, { createRuntime, onPolicyChanged: () => invalidate(),
        onWorkflows: manager.request.bind(manager), delegate: config.delegate === true })
      if (!active) return
      workflows = host.workflows
      const { withWorkflowIdentity } = await import('./workflows/identity.js')
      if (!active) return
      scope.on('agent/pre-step', async ({ agent, signal }, next) => {
        await manager.begin(host.workflows, agent, signal)
        const decision = await next()
        if (!active || decision.kind === 'reject') return decision
        return withWorkflowIdentity(scope, manager, host.workflows, agent, signal, decision)
      }, { prepend: true })
      scope.on('agent/status', ({ agent, status }) => { if (status === 'idle') manager.idle(agent.id) })
      scope.on('agent/disposed', ({ agent }) => manager.idle(agent.id))
      invalidate()
    } catch (error) {
      if (active) logger.warn('Workspace controls unavailable; Skills require verified workspace policy: %s', error)
    }
  })
}
