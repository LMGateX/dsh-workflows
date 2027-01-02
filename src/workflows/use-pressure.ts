import type { Context } from '@deepseek-ai/cordis'
import type { Agent, ModelSelection } from '@deepseek-ai/dsh-agent'
import { createUserMessage, type LlmResolvedModelInfo, type Message, type ToolSchema } from '@deepseek-ai/dsh-llm'
import { projectToolSchema } from '@deepseek-ai/dsh-tools'
import type { EpochHeader, Session, SessionSeq, UserMessage } from '@deepseek-ai/dsh-session'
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

// These services are optional. Read the live registration, never a private copy.
interface Meter {
  measure(session: Session, header: EpochHeader): NonNullable<UsePressure['measurement']>
  estimateMessage(message: Message): number
}

interface Policy {
  thresholdRatio: number
  headroomTokens: number
  minSummaryTokens: number
  summarizationProvider: string
  retainTail: boolean
  retainTokens?: number
  retainRatio?: number
}
type Compaction = { config?: Policy & { auto: boolean; modelPolicies: (Partial<Policy> & { provider: string; model: string })[] } }

// BasicCompactionEngine (0.4.1-alpha.2) triggers at this input pressure.
// The output cap still reserves space in our independent admission budget.
function compression(ctx: Context, agent: Agent, header: EpochHeader, window: number) {
  // Web isolates compaction in a preset subgroup: neither the Host nor agent.ctx
  // sees its service directly. serviceFor follows this Agent's retained revision.
  const presets = ctx.get('agentPresets') as { serviceFor(agent: Agent, key: 'compaction'): Compaction | undefined } | undefined
  const engine = presets?.serviceFor(agent, 'compaction') ?? ctx.get('compaction') as Compaction | undefined
  const policy = engine?.config
  if (policy?.auto !== true || !Array.isArray(policy.modelPolicies)) return
  const { provider, model } = header.config
  const override = policy.modelPolicies.find(p => p.provider === provider && p.model === model)
  const ratio = override?.thresholdRatio ?? policy.thresholdRatio
  const headroom = override?.headroomTokens ?? policy.headroomTokens
  if (!Number.isSafeInteger(window) || !Number.isSafeInteger(headroom) || headroom < 0 || headroom >= window
    || !(ratio > 0 && ratio <= 1)) return
  const threshold = Math.floor(Math.min(window * ratio, window - headroom))
  // The native engine skips invalid routes. Its resolved minimum already fits
  // the summary cap, but must also fit the room after the estimation margin.
  if (!(override?.summarizationProvider ?? policy.summarizationProvider)) {
    const room = window - threshold
    const available = Math.floor(room - Math.min(32_768, room / 4))
    if (available < (override?.minSummaryTokens ?? policy.minSummaryTokens)) return
  }
  // Only a proportional retained tail still uses the request output cap.
  if (override?.retainTail ?? policy.retainTail) {
    const tail = override?.retainTokens !== undefined || override?.retainRatio !== undefined ? override : policy
    let retained = tail.retainTokens
    if (retained === undefined) {
      const budget = window - (header.config.maxTokens ?? 0)
      if (budget <= 0 || tail.retainRatio === undefined) return
      retained = Math.floor(budget * tail.retainRatio)
    }
    if (retained >= threshold) return
  }
  return threshold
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

// Generation is the Host fence for replacements and projection changes.
// Never cache permission, current prices or the list of requested peer removals.
interface SurfaceIndex {
  generation: number; length: number; checkpoint: number
  managed: SessionSeq[]; positions: Map<number, number>; peers: Map<number, number>
  prior: Map<string, PriorBlock>
}
const surfaces = new WeakMap<Session, SurfaceIndex>()
function indexed(session: Session) {
  const { nodes, contentGeneration: generation } = session.surface
  let state = surfaces.get(session)
  if (!state || state.generation !== generation || state.length > nodes.length) {
    state = { generation, length: 0, checkpoint: 0, managed: [], positions: new Map(), peers: new Map(), prior: new Map() }
  }
  if (state.length === nodes.length) return state
  // Do not publish a partially scanned tail if a native read fails.
  surfaces.delete(session)
  let prior = state.prior
  for (let index = state.length; index < nodes.length; index++) {
    const seq = nodes[index]!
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
        state.checkpoint = Math.max(state.checkpoint, seq)
    }
    if (event.data.source.kind === 'workflows-delivery') {
      const peer = session.deriveEventMessage(event)
      if (peer && isDeliverySurfaceMessage(peer)) state.peers.set(seq, index)
      continue
    }
    if (event.data.source.kind !== SKILL_USE_SECTION) continue
    state.managed.push(seq)
    const message = session.deriveEventMessage(event)
    const snapshot = message?.role === 'user' && skillUseSnapshot(message)
    if (!snapshot) continue
    state.positions.set(seq, index)
    if (state.prior === prior) prior = new Map(prior)
    if (snapshot.source && seq >= session.inheritedEventCount && message && event.data.id === message.id
      && event.data.content[0]?.type === 'text' && event.data.content[0].text === snapshot.text)
      prior.set(snapshot.key, { seq, text: snapshot.text, source: snapshot.source, id: message.id })
    else if (!snapshot.source && !prior.has(snapshot.key)) prior.set(snapshot.key, { seq, text: snapshot.text })
  }
  state.prior = prior
  state.length = nodes.length
  surfaces.set(session, state)
  return state
}

export function managedNodes(session: Session): readonly SessionSeq[] { return indexed(session).managed }

function measure(session: Session, meter: Meter, header: EpochHeader, remove?: readonly number[]) {
  const logRevision = session.seq
  const measurement = meter.measure(session, header)
  const { length, prior, positions, peers, checkpoint } = indexed(session)
  if (session.seq !== logRevision || measurement.logRevision !== logRevision || length !== measurement.nodes.length)
    return { pendingTokens: NaN }
  const replaced = new Set<number>()
  const priced: { seq: number; tokens: number }[] = []
  // Only the exact live positions eligible for credit need a fresh price.
  const credit = (seq: number, index: number) => {
    const node = measurement.nodes[index]
    if (node?.seq !== seq) return false
    replaced.add(seq)
    priced.push(node)
    return true
  }
  for (const [seq, index] of positions) if (!credit(seq, index)) return { pendingTokens: NaN }
  for (const seq of new Set(remove)) {
    const index = peers.get(seq)
    if (index !== undefined && !credit(seq, index)) return { pendingTokens: NaN }
  }
  return { logRevision, measurement, replaced, priced, prior, checkpoint }
}

function unpriced(session: Session, result: UsePressure) {
  if (result.sameRoute && session.surface) {
    const { prior, checkpoint } = indexed(session)
    result.prior = prior
    result.checkpoint = checkpoint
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
    value: Pick<UsePressure, 'logRevision' | 'measurement' | 'replaced' | 'priced' | 'prior' | 'checkpoint'> }>()
  disposers.push(ctx.on('session/event', (session, event) => {
    if (event.type === 'request/header') logged.add(session)
    const cached = readings.get(session)
    if (!cached) return
    const { measurement, priced } = cached.value
    if (!measurement || measurement.logRevision !== event.seq || event.surfaceOp !== undefined
      || String(event.type) !== 'tool/ptc-dispatch' && String(event.type) !== 'tool/ptc-dispatch-start') {
      readings.delete(session)
      return
    }
    const logRevision = event.seq + 1
    cached.value = { ...cached.value, logRevision, measurement: { logRevision, totalTokens: measurement.totalTokens,
      nodes: priced ?? [] } }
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
  function routeChanged(agent: Agent, signal: AbortSignal) {
    const step = steps.get(agent)
    if (!step || step.signal !== signal || step.session !== agent.session) return false
    const previous = agent.session.requestHeader()?.config
    return !!previous && (previous.model !== step.selection.model || previous.provider !== step.selection.provider)
  }
  return Object.assign(pressure, { prepare, routeChanged })
}
