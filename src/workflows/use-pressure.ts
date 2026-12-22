import type { Context } from '@deepseek-ai/cordis'
import type { Agent, ModelSelection } from '@deepseek-ai/dsh-agent'
import { createUserMessage, type LlmResolvedModelInfo, type Message, type ToolSchema } from '@deepseek-ai/dsh-llm'
import { projectToolSchema } from '@deepseek-ai/dsh-tools'
import type { EpochHeader, Session, UserMessage } from '@deepseek-ai/dsh-session'
import { SKILL_USE_SECTION, skillUseSnapshot } from '../silent-replay.js'
import type { PriorBlock, UsePressure } from './use-budget.js'
import { isDeliverySurfaceMessage } from '../controls/delivery-surface.js'

export interface UseExtras {
  current?: readonly UserMessage[]
  hint?: UserMessage
  optional?: readonly UserMessage[]
  remove?: readonly number[]
  gap?: UserMessage
  missing?: boolean
}

// These services are optional in rc.4. Read the live registration, never a private copy.
interface Meter {
  measure(session: Session, header: EpochHeader): NonNullable<UsePressure['measurement']>
  estimateMessage(message: Message): number
}

type Policy = { thresholdRatio: number; headroomTokens: number }
type Compaction = { config?: Policy & { auto: boolean; modelPolicies: (Partial<Policy> & { provider: string; model: string })[] } }

// rc.4 BasicCompactionEngine triggers at >= this price. Its policy.maxTokens is
// for generating summaries, not the conversation's output reservation.
function compression(ctx: Context, agent: Agent, header: EpochHeader, window: number) {
  // Web isolates compaction in a preset subgroup: neither the Host nor agent.ctx
  // sees its service directly. serviceFor follows this Agent's retained revision.
  const presets = ctx.get('agentPresets') as { serviceFor(agent: Agent, key: 'compaction'): Compaction | undefined } | undefined
  const engine = presets?.serviceFor(agent, 'compaction') ?? ctx.get('compaction') as Compaction | undefined
  const policy = engine?.config
  if (policy?.auto !== true || !Array.isArray(policy.modelPolicies)) return
  const { provider, model, maxTokens = 0 } = header.config
  const override = policy.modelPolicies.find(p => p.provider === provider && p.model === model)
  const ratio = override?.thresholdRatio ?? policy.thresholdRatio
  const headroom = override?.headroomTokens ?? policy.headroomTokens
  if (!(ratio > 0 && ratio <= 1) || !Number.isSafeInteger(headroom) || headroom < 0) return
  return Math.max(0, Math.floor(Math.min(window * ratio, window - maxTokens - headroom)))
}

// measure() prices only logged nodes. For the final pre-step batch, project
// attachments just as rc.4's route-pricing does before pricing the message.
function pendingPrice(ctx: Context, route: ModelSelection, meter: Meter | undefined, pending: readonly UserMessage[]) {
  const llm = ctx.get('llm')
  const images = pending.flatMap(message => message.content.filter(block => block.type === 'image'))
  const prices = images.length ? llm?.imageRequestPricing(route.provider, route.model)?.priceImages(images) : undefined
  if (prices && prices.length !== images.length) return NaN
  let total = 0, index = 0
  for (const message of pending) {
    const content = message.content.map(block => {
      if (block.type === 'file' && llm) return { type: 'text' as const, text: llm.fileRequestText(block.attachment) }
      if (block.type !== 'image' || !prices) return block
      const { text, visualTokens } = prices[index++]!
      total += visualTokens
      return { type: 'text' as const, text }
    })
    total += meter ? meter.estimateMessage({ ...message, content }) : Buffer.byteLength(JSON.stringify(content)) + 8
  }
  return total
}

interface Step {
  session: Session
  signal: AbortSignal
  selection: Readonly<ModelSelection>
  generation: number
  tools: () => ToolSchema[]
  info?: LlmResolvedModelInfo
}

function proposedHeader(agent: Agent, step: Step, prior: EpochHeader | undefined, logged: boolean): EpochHeader {
  // AgentLoop seeds controls from options until this loop logs its first header.
  const config = { ...(logged && prior?.config), ...step.selection }
  const cap = logged ? (prior?.adapterDefaults?.maxTokens ? undefined : prior?.config.maxTokens) : agent.options.maxTokens
  const effort = step.selection.reasoningEffort
  const maxTokens = cap ?? step.info?.defaultMaxTokens
  const reasoningEffort = effort ?? step.info?.reasoning?.defaultEffort
  if (maxTokens === undefined) delete config.maxTokens
  else config.maxTokens = maxTokens
  if (reasoningEffort === undefined) delete config.reasoningEffort
  else config.reasoningEffort = reasoningEffort
  // ToolStep is in declaration order, not the presentation order used in the
  // journal. Keep that order for known names without reusing any old schemas.
  const tools = step.tools()
  if (prior?.tools) {
    const order = new Map(prior.tools.map((tool, index) => [tool.name, index]))
    tools.sort((a, b) => (order.get(a.name) ?? order.size) - (order.get(b.name) ?? order.size))
  }
  return { config, ...(tools?.length && { tools }), adapterDefaults: {
    ...(cap === undefined && maxTokens !== undefined && { maxTokens: true }),
    ...(effort === undefined && reasoningEffort !== undefined && { reasoningEffort: true }),
  } }
}

function measure(session: Session, meter: Meter, header: EpochHeader, remove?: readonly number[]) {
  let checkpoint = 0
  const peers = new Set(remove)
  const logRevision = session.seq
  const measurement = meter.measure(session, header)
  const replaced = new Set<number>()
  const prior = new Map<string, PriorBlock>()
  const nodes = session.surface.nodes
  if (session.seq !== logRevision || measurement.logRevision !== logRevision || nodes.length !== measurement.nodes.length)
    return { pendingTokens: NaN }
  for (const [index, seq] of nodes.entries()) {
    if (measurement.nodes[index]?.seq !== seq) return { pendingTokens: NaN }
    const event = session.eventAt(seq)
    if (event?.type !== 'user/message') continue
    if (typeof event.surfaceOp === 'object' && event.surfaceOp.op === 'replace' && event.sourceEventSeqs?.[1] !== undefined) {
      const summary = session.eventAt(event.sourceEventSeqs[1])
      // rc.4 commits these synchronously. A bare summary, a prune, or a
      // start/end notification is not proof of a changed surface.
      const source: { kind: string; compactionId?: unknown } = event.data.source
      const data = summary?.data as { compactionId?: unknown; shadowedRange?: { start: number; end: number } }
      if (summary && String(summary.type) === 'compaction/summary' && summary.seq + 1 === seq
        && source.kind === 'compact-checkpoint' && source.compactionId !== undefined && source.compactionId === data.compactionId
        && data.shadowedRange?.start === event.surfaceOp.startSeq && data.shadowedRange.end === event.surfaceOp.endSeq)
        checkpoint = Math.max(checkpoint, seq)
    }
    if (peers.has(seq)) {
      const peer = session.deriveEventMessage(event)
      if (peer && isDeliverySurfaceMessage(peer)) replaced.add(seq)
      continue
    }
    if (event.data.source.kind !== SKILL_USE_SECTION) continue
    const message = session.deriveEventMessage(event)
    const snapshot = message?.role === 'user' && skillUseSnapshot(message)
    if (!snapshot) continue
    replaced.add(seq)
    if (snapshot.source && seq >= session.inheritedEventCount && message && event.data.id === message.id
      && event.data.content[0]?.type === 'text' && event.data.content[0].text === snapshot.text)
      prior.set(snapshot.key, { seq, text: snapshot.text, source: snapshot.source, id: message.id })
    else if (!snapshot.source && !prior.has(snapshot.key)) prior.set(snapshot.key, { seq, text: snapshot.text })
  }
  return { logRevision, measurement, replaced, prior, checkpoint }
}

// A failed meter is not evidence that the surface disappeared. This read
// can only preserve an existing exact block; it never supplies credit.
function unpriced(session: Session, result: UsePressure) {
  if (result.sameRoute && session.deriveMessages) {
    const prior = new Map<string, PriorBlock>()
    for (const message of session.deriveMessages()) {
      const block = message.role === 'user' && skillUseSnapshot(message)
      if (block) prior.set(block.key, { seq: -1, text: block.text, ...(block.source && { source: block.source, id: message.id }) })
    }
    result.prior = prior
  }
  return result
}

export function mountUsePressure(ctx: Context, disposers: (() => unknown)[]) {
  // AgentLoop fixes the route and captures tools before pre-step; agent.model.current()
  // can already refer to a subsequent selection. Do no lookups for unrelated steps.
  const steps = new WeakMap<Agent, Step>()
  const logged = new WeakSet<Session>()
  // Only rc.4’s two audit records leave both the TokenMeter anchor and the
  // surface untouched. Roll forward a compact price projection on a contiguous
  // feed; any gap, change of header or surface operation forces a fresh sample.
  const readings = new WeakMap<Session, { header: EpochHeader; generation: number;
    value: Pick<UsePressure, 'logRevision' | 'measurement' | 'replaced' | 'prior'> }>()
  disposers.push(ctx.on('session/event', (session, event) => {
    if (event.type === 'request/header') logged.add(session)
    const cached = readings.get(session)
    if (!cached) return
    const { measurement, replaced } = cached.value
    if (!measurement || measurement.logRevision !== event.seq || event.surfaceOp !== undefined
      || String(event.type) !== 'tool/ptc-dispatch' && String(event.type) !== 'tool/ptc-dispatch-start') {
      readings.delete(session)
      return
    }
    const logRevision = event.seq + 1
    cached.value = { ...cached.value, logRevision, measurement: { logRevision, totalTokens: measurement.totalTokens,
      nodes: measurement.nodes.filter(node => replaced?.has(node.seq)) } }
  }))
  let generation = 0
  const invalidate = () => { generation++ }
  // ctx.get returns a fresh tracing proxy; watch the actual service binding.
  disposers.push(ctx.on('internal/service', key => { if (key === 'tokenMeter' || key === 'llm') invalidate() }),
    ctx.on('llm/adapters-updated', invalidate), ctx.on('llm/models-updated', invalidate))
  disposers.push(ctx.on('system-prompt/assemble', async (_, { agent, signal, modelSelection, toolStep }, next) => {
    if (agent && signal && modelSelection && toolStep?.agent === agent) {
      steps.set(agent, { session: agent.session, signal, selection: modelSelection, generation,
        tools: () => toolStep.declarations.map(tool => projectToolSchema(tool, false)) })
    }
    return next()
  }))
  disposers.push(ctx.on('agent/status', ({ agent, status }) => {
    if (status === 'idle') { steps.delete(agent); readings.delete(agent.session) }
  }))

  async function prepare(agent: Agent, signal: AbortSignal) {
    const step = steps.get(agent)
    if (!step || step.signal !== signal || step.session !== agent.session) return
    step.generation = generation
    delete step.info
    const { provider, model } = step.selection
    try {
      const info = await ctx.get('llm')?.resolveModelInfo(provider, model, signal)
      if (info?.provider === provider && info.id === model && !signal.aborted) step.info = info
    } catch { signal.throwIfAborted() }
  }
  function sample(agent: Agent, pending?: readonly UserMessage[], extras?: UseExtras): UsePressure {
    const { session } = agent
    const step = pending && steps.get(agent)
    if (step && (step.session !== session || step.signal.aborted || step.generation !== generation)) return { pendingTokens: NaN }
    const route = step?.selection ?? agent.model?.current()
    const prior = session.requestHeader?.()
    const header = step ? proposedHeader(agent, step, prior, logged.has(session)) : prior
    const result: UsePressure = {}
    if (!route || !header || route.provider !== header.config.provider || route.model !== header.config.model) return result
    const context = session.requestContext?.()
    const window = step ? step.info?.context?.contextWindow
      : context?.provider === route.provider && context.model === route.model ? context.contextWindow : undefined
    if (window !== undefined) result.windowTokens = window
    if (header.config.maxTokens !== undefined) result.answerTokens = header.config.maxTokens
    if (result.windowTokens !== undefined) {
      const threshold = compression(ctx, agent, header, result.windowTokens)
      if (threshold !== undefined) result.compressionTokens = threshold
    }
    const meter = ctx.get('tokenMeter') as Meter | undefined
    result.pendingTokens = pendingPrice(ctx, route, meter, pending ?? [])
    result.sameRoute = context?.provider === route.provider && context.model === route.model
    if (!meter) return unpriced(session, result)
    if (extras) {
      const optional = new Set(extras.optional)
      const price = (message: UserMessage) => pendingPrice(ctx, route, meter, [message])
      result.optionalTokens = pendingPrice(ctx, route, meter, pending?.filter(m => optional.has(m)) ?? [])
      result.currentTokens = extras.current?.map(price) ?? []
      if (extras.hint) result.hintTokens = price(extras.hint)
      if (extras.gap) result.gapTokens = price(extras.gap)
      result.missing = !!extras.missing
    }
    const cached = !step && readings.get(session)
    let value
    try { value = cached && cached.header === header
      && cached.generation === generation && cached.value.logRevision === session.seq
      ? cached.value : measure(session, meter, header, extras?.remove) }
    catch { return unpriced(session, result) }
    if (!step && value.measurement) readings.set(session, { header, generation, value })
    Object.assign(result, value)
    result.estimate = text => meter.estimateMessage(createUserMessage({
      source: { kind: SKILL_USE_SECTION, form: 'snapshot', revision: 1 }, content: [{ type: 'text', text }],
    }))
    return result
  }

  function pressure(agent: Agent, pending?: readonly UserMessage[], extras?: UseExtras): UsePressure {
    try { return sample(agent, pending, extras) }
    catch { return { pendingTokens: NaN } }
  }
  return Object.assign(pressure, { prepare })
}
