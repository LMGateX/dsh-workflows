import { AsyncLocalStorage } from 'node:async_hooks'
import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { createScope, scopeParentOf } from '@deepseek-ai/dsh-scope'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import type { Session } from '@deepseek-ai/dsh-session'
import { projectToolSchema, type ToolDefinition, type ToolRunContext, type ToolStep } from '@deepseek-ai/dsh-tools'
import { NativeToolRegistry, ToolExecutionPipeline } from '@deepseek-ai/dsh-tools/pipeline'
import { isWorkflowScope, nativeReaderIn } from './loader-state.js'
import { freeze } from './controls/validation.js'
import { declaredBindings } from './silent-ptc-sdk.js'

class PublicError extends Error {}
export function publicError(message: string): Error { return new PublicError(message) }

interface Program {
  step: ToolStep
  open: boolean
  batch?: Set<ToolDefinition>
  projected?: Set<ToolDefinition>
}
const projecting = new AsyncLocalStorage<Program>()

// rc.4 PTC roots expose only run_code via tools.get. Creating the program’s
// bindings projects all pinned schemas synchronously, after resolving cwd
// and before any nested call. Require both exact plugin definitions in the
// same batch. A same-name copy or isolated schema read is not a grant.
export function loaderBinding(tool: ToolDefinition): ToolDefinition {
  return { ...tool,
    get parameters() {
      const root = owners.get(this) ?? readers.get(this)
      if (root) collecting.get(root)?.add(this)
      const program = projecting.getStore()
      if (program?.open) {
        if (!program.batch) {
          const batch = program.batch = new Set<ToolDefinition>()
          queueMicrotask(() => { delete program.batch })
          program.projected = batch
        }
        program.batch.add(this)
      }
      return tool.parameters
    },
    async execute(args, exec) {
      try { return await tool.execute(args, exec) }
      catch (error) {
        const issued = requests.get(exec)
        if (issued && error instanceof PublicError) issued.message = error.message
        throw error
      }
    },
  }
}

// rc.4 evaluates tool providers, projects this ToolStep's pinned PTC bindings,
// then enters the presentation waterfall synchronously. Capture only our own
// getters during that interval. A name or byte-identical copy is not evidence.
const owners = new WeakMap<ToolDefinition, Context>()
const collecting = new WeakMap<Context, Set<ToolDefinition>>()
const presented = new WeakMap<ToolStep, Set<ToolDefinition>>()
export function projectedBinding(step: ToolStep, tool: ToolDefinition) {
  return presented.get(step)?.has(tool)
}
export function projectedManagement(ctx: Context, step: ToolStep) {
  const entry = access.get(ctx[Context.root])
  return entry && projectedBinding(step, entry.tool)
}

// A read-only declaration is evidence for ordinary presentation only. Never
// put it in owners: that table also proves enhanced loading authority.
const readers = new WeakMap<ToolDefinition, Context>()
export function registerReader(ctx: Context, tool: ToolDefinition) {
  readers.set(tool, ctx[Context.root])
  return () => { readers.delete(tool) }
}
export function ownsReader(ctx: Context, tool: ToolDefinition) {
  return readers.get(tool) === ctx[Context.root] || ownsLoader(ctx, tool)
}
export function ownsLoader(ctx: Context, tool?: ToolDefinition) {
  return !!tool && tool.name === 'skill' && owners.get(tool) === ctx[Context.root]
}
const name = 'workflows_skill_use'
const role = 'workflows_role'
interface Position { turn: number; step: number; name: string }
interface Capture {
  step: ToolStep
  session: Session
  signal: AbortSignal | undefined
  workspace: string | undefined
  issued: number
  ptc: boolean
  registrations: Map<string, ToolDefinition | undefined>
  names?: ReadonlySet<string>
  position?: Pick<Position, 'turn' | 'step'>
  ordinaryOnly?: () => boolean
}
const access = new WeakMap<Context, {
  tool: ToolDefinition; allowed(scope: object): boolean; refresh(scope: object): void
  calls: WeakMap<Session, Map<string, Position>>
  captures: WeakMap<object, Capture>
  workspace(scope: object): string | undefined
  persistent(scope: object): boolean
  epoch(): number
  admits(exec: ToolRunContext): boolean
}>()

// Only hold back an upgrade to the enhanced definition. Never hold an old
// grant across a policy change or restore a registration that was removed.
export function pinnedReader(ctx: Context, scope: object | undefined, reader: ToolDefinition) {
  const proof = scope && access.get(ctx[Context.root])?.captures.get(scope)
  return proof?.registrations.get('skill') === reader && proof.session === proof.step.agent.session
    && (proof.ptc ? projectedBinding(proof.step, reader) : proof.step.declares(reader))
}

// A pending upgrade keeps unmarked ordinary reads usable. Do not turn a
// missing management declaration into permission to read a marked method.
export function loaderMode(ctx: Context, agent: Agent, reader: ToolDefinition, enhanced: ToolDefinition, signal?: AbortSignal) {
  const current = ctx.tools.getRegistration('skill', agent)
  if (current !== reader && current !== enhanced) return 'missing'
  const entry = access.get(ctx[Context.root])
  if (!entry) return 'ordinary'
  const proof = entry.captures.get(agent)
  if (proof && (proof.session !== agent.session || signal && proof.signal !== signal
    || proof.registrations.get('skill') !== current || (proof.ptc
      ? !proof.names?.has('skill') || !projectedBinding(proof.step, current)
      : !proof.step.declares(current)))) return 'missing'
  // A verified distribution opt-out (including authoring) deliberately has no
  // Skill scope. It does not turn off ordinary reads from other providers.
  if (current === reader && proof?.ordinaryOnly?.()) return 'ordinary'
  if (proof && (!proof.workspace || proof.workspace !== entry.workspace(agent))) {
    if (signal) {
      ctx.logger('workflows-skill-use').info('Skill access: %s', JSON.stringify({ ...proof.position,
        binding: 'skill', declared: true, registered: true, registrationMatches: true,
        readyAtCapture: !!proof.workspace, ready: !!entry.workspace(agent), decision: 'suspend',
        reason: 'workspace-unverified', affected: null }))
    }
    return 'pending'
  }
  if (!entry.persistent(agent)) return 'ordinary'
  const result = offeredTool(ctx, agent, name, undefined, signal, true)
  return result === false ? 'ordinary' : result ? 'enhanced' : 'pending'
}

// false means independent evidence of withdrawal. Missing declarations,
// stale observations and a registration gap are not such evidence.
export function offeredTool(ctx: Context, agent: Agent, key: string, roleTool?: ToolDefinition,
  admission?: AbortSignal, loading = false, countAffected?: () => number): boolean | undefined {
  const entry = access.get(ctx[Context.root])
  if (!entry) return
  const proof = entry.captures.get(agent)
  const ready = entry.workspace(agent)
  const program = ctx.tools.get('run_code', agent)
  const ptc = !!program
  const inherited = () => ctx.tools.getRegistration('skill', scopeParentOf(agent))
  const inspect = (binding: string) => {
    const current = ctx.tools.getRegistration(binding, agent)
    const expected = binding === name ? entry.tool : binding === role ? roleTool : undefined
    const same = !proof || proof.registrations.has(binding) && proof.registrations.get(binding) === current
    const declared = proof ? proof.ptc ? proof.names?.has(binding) === true
      : !!current && proof.step.declares(current) : !ptc
    const decision = (reason: string, result?: boolean) => ({ binding, reason, result, same, declared, registered: !!current })
    if (proof ? proof.session !== agent.session || proof.ptc !== ptc || admission && proof.signal !== admission : ptc)
      return decision('step-unverified')
    // The global Workflows inclusions are unconditional for a verified scope.
    // A loader, however, may belong to the Agent's exact preset or to the
    // global layer. Absence in both views can simply be an unload in progress.
    if (!current) {
      const masked = expected ? !!ready && ctx.tools.getRegistration(binding) === expected : !!inherited()
      return masked ? decision('scope-restricted', false) : decision('registration-missing')
    }
    if (!same) return decision('registration-changed')
    if (expected && current !== expected) return ctx.tools.getRegistration(binding) === expected
      ? decision('shadowed', false) : decision('registration-changed')
    if (binding === 'skill' && !ownsReader(ctx, current)) {
      const parent = inherited()
      if (parent && ownsReader(ctx, parent)) return decision('shadowed', false)
      if (isWorkflowScope(agent)) return decision('loader-unverified')
    }
    if (!declared || !ptc && ctx.tools.get(binding, agent) !== current) return decision('not-declared')
    if (proof) {
      if (!ready || proof.workspace !== ready) return decision('workspace-unverified')
      if (program && (proof.issued !== entry.epoch() || !proof.step.declares(program)))
        return decision('assembly-changed')
      if (ptc && (expected || ownsReader(ctx, current)) && !projectedBinding(proof.step, current))
        return decision('projection-unverified')
    }
    if (loading && binding === 'skill' && ownsReader(ctx, current) && !ownsLoader(ctx, current))
      return decision('ordinary-only')
    return decision('verified', true)
  }
  const target = inspect(key)
  const skill = key !== 'skill' && (admission || loading) ? inspect('skill') : undefined
  const verdict = skill && (skill.result === false || target.result === true) ? skill : target
  const affected = !verdict.result && countAffected?.()
  if (affected) {
    const { binding, reason, same, declared } = verdict
    ctx.logger('workflows-skill-use').info('Skill access: %s', JSON.stringify({ ...proof?.position, binding,
      declared, registered: verdict.registered, registrationMatches: same, readyAtCapture: !!proof?.workspace, ready: !!ready,
      decision: verdict.result === false ? 'withdraw' : 'suspend', reason, affected }))
  }
  return verdict.result
}

export function registerLoader(ctx: Context, tool: ToolDefinition) {
  owners.set(tool, ctx[Context.root])
  return () => { owners.delete(tool) }
}

export function registerAccess(ctx: Context, tool: ToolDefinition, allowed: (scope: object) => boolean,
  workspace: (scope: object) => string | undefined = () => undefined) {
  const root = ctx[Context.root]
  owners.set(tool, root)
  let epoch = 0
  const captures = new WeakMap<object, Capture>()
  const pinned = new WeakMap<ToolStep, Capture>()
  const sessions = new WeakMap<Session, Agent>()
  // 0.4.1-alpha.1 renders the PTC SDK synchronously after the tool providers.
  // Record the registrations before that projection and keep the first cut
  // across retries, even if no tools/change was emitted.
  const stopProjection = ctx.get('systemPrompt')?.tools(({ agent, toolStep, signal }) => {
    if (agent && toolStep?.agent === agent && !pinned.has(toolStep)) {
      const ptc = toolStep.declarations.some(t => t.name === 'run_code')
      const registrations = new Map<string, ToolDefinition | undefined>()
      for (const key of ['skill', name, role]) registrations.set(key, ctx.tools.getRegistration(key, agent))
      const proof = { session: agent.session, step: toolStep, signal, ptc, issued: epoch, workspace: workspace(agent), registrations }
      pinned.set(toolStep, proof)
      captures.set(agent, proof)
      sessions.set(agent.session, agent)
      if (ptc) {
        const definitions = new Set<ToolDefinition>()
        collecting.set(root, definitions)
        presented.set(toolStep, definitions)
        queueMicrotask(() => { if (collecting.get(root) === definitions) collecting.delete(root) })
      }
    }
    return { schemas: [] } // No added tool; the registry owns the actual declaration.
  })
  // BatchSettlement publishes the model call before prepare. Retain only the
  // open root coordinates, never its arguments or a moving Session offset.
  const calls = new WeakMap<Session, Map<string, Position>>()
  const unsubscribe = ctx.on('session/event', (session, event) => {
    if (event.type === 'tool/call') {
      const { callId, name, turn, step } = event.data
      if (name !== 'skill' && name !== 'run_code' && name !== 'workflows_skill_use') return
      const active = calls.get(session) ?? new Map()
      active.set(callId, { name, turn, step })
      calls.set(session, active)
    } else if (event.type === 'tool/result') calls.get(session)?.delete(event.data.message.toolCallId)
    else if (event.type === 'step/end' || event.type === 'turn/end') {
      calls.delete(session)
      const agent = sessions.get(session)
      if (agent && captures.get(agent)?.session === session) captures.delete(agent)
      sessions.delete(session)
    }
  })
  const running = new Map<symbol, Program>()
  // A tools.include resolver cannot re-enter ctx.tools. Record native
  // restrictions outside the registry read; dispatch still checks both winners.
  const nativeBlocked = new WeakSet<object>()
  function refresh(scope: object) {
    try {
      if (!allowed(scope)) { nativeBlocked.delete(scope); return }
      if (!ctx.tools.get('run_code', scope) && ctx.tools.get(name, scope) !== tool) nativeBlocked.add(scope)
      else nativeBlocked.delete(scope)
    } catch { nativeBlocked.add(scope) }
  }
  const change = ctx.on('tools/change', () => {
    epoch++
    for (const agent of ctx.get('agents')?.list() ?? []) refresh(agent)
  })
  const assemble = ctx.on('system-prompt/assemble', async (_, { agent, toolStep }, next) => {
    collecting.delete(root)
    const proof = toolStep && pinned.get(toolStep)
    const prompt = await next()
    if (agent && proof?.ptc && captures.get(agent) === proof) {
      const sdk = prompt.sections.find(section => section.name === 'tools:sdk' && !section.retire)
      const names = sdk && declaredBindings(sdk.text)
      // A retry can remove but cannot introduce a declaration.
      const kept = new Set<string>()
      for (const key of ['skill', name, role]) {
        if (names?.has(key) && (!proof.names || proof.names.has(key))) kept.add(key)
      }
      proof.names = kept
    }
    return prompt
  }, { prepend: true })
  const declared = (step: ToolStep) => {
    const proof = captures.get(step.agent)
    return proof?.step === step && proof.session === step.agent.session && proof.issued === epoch
      && proof.names?.has('skill') === true && proof.names.has(name) && projectedBinding(step, tool) === true
      && ctx.tools.getRegistration(name, step.agent) === tool
      && ctx.tools.getRegistration('skill', step.agent) === proof.registrations.get('skill')
  }
  const observe = ctx.on('tools/execute', async (exec, next) => {
    const { agent, toolStep, token } = exec
    if (exec.name !== 'run_code' || exec.parent || !agent || !toolStep || !declared(toolStep)) return next()
    const program: Program = { step: toolStep, open: false }
    running.set(token, program)
    try {
      const dispatched = projecting.run(program, () => next())
      program.open = true
      return await dispatched
    }
    finally {
      program.open = false
      delete program.projected
      running.delete(token)
    }
  })
  const seal = ctx.on('tools/pre-execute', (exec, next) => {
    const parent = exec.parent && running.get(exec.parent.token)
    if (parent) parent.open = false
    return next()
  }, { prepend: true })
  const entry = { tool, calls, refresh, captures, workspace, persistent: allowed, epoch: () => epoch,
    allowed: (scope: object) => allowed(scope) && !nativeBlocked.has(scope), admits(exec: ToolRunContext) {
    const { agent, toolStep, parent } = exec
    if (!agent || !toolStep || !parent || !exec.schema) return false
    const program = running.get(parent.token)
    const root = ctx.tools.get('run_code', agent)
    return !!root && toolStep.declares(root) && program?.step === toolStep && declared(toolStep)
      && !!exec.definition && !!program.projected?.has(exec.definition) && program.projected.has(tool)
  } }
  access.set(root, entry)
  return () => {
    stopProjection?.()
    owners.delete(tool)
    unsubscribe()
    change()
    assemble()
    observe()
    seal()
    running.clear()
    if (access.get(root) === entry) access.delete(root)
  }
}

// The root chosen by a PTC Agent exposes only run_code. rc.4 setRoot gives
// its registry the live, restriction-filtered registrations. Observe those
// through ONE private scope per Web Host. No Agent joins it and no call is
// dispatched there. Mounting per check would itself invalidate pinned SDKs.
export function observeNativeReader(ctx: Context, disposers: (() => unknown)[]) {
  if (ctx.get('profileContext')?.name !== 'web') return () => true
  let view: NativeToolRegistry | undefined
  try {
    const scope = createScope(ctx, {})
    disposers.push(() => { view = undefined; return scope.dispose() })
    const registry = new NativeToolRegistry('Workflows registration observer')
    scope.ctx.tools.setRoot(registry)
    view = registry
  } catch { /* Missing evidence suspends use, never ordinary reading. */ }
  return (agent: Agent, actual?: ToolDefinition) => {
    const parent = scopeParentOf(agent)
    if (!view || !parent || !nativeReaderIn(agent.ctx, parent)) return undefined
    const stock = view.get('skill', parent)
    if (!stock) return undefined
    return (!actual || stock === actual) && view.get('skill', agent) === stock && (!!ctx.tools.get('run_code', agent) || ctx.tools.get('skill', agent) === stock)
  }
}

// Identify the model step that actually dispatched this management call.
// A name in history or an independently captured declaration is not a call.
export function managementPosition(ctx: Context, exec: ToolRunContext) {
  const entry = access.get(ctx[Context.root])
  const { agent, toolStep, parent, callId, rootCallId } = exec
  if (!entry || !agent || toolStep?.agent !== agent || exec.definition !== entry.tool) return
  const position = entry.calls.get(agent.session)?.get(rootCallId)
  // A persistent skill load dispatches a private child, not a direct model
  // call or a PTC binding. Only its live outer dispatch can attest position.
  const issued = requests.get(exec)
  if (issued) return issued.entered && issued.position === position && issued.current() ? position : undefined
  if (!position || (parent ? position.name !== 'run_code' || !entry.admits(exec)
    : position.name !== name || callId !== rootCallId || !toolStep.declares(entry.tool))) return
  return position
}

export function refreshLoaderAccess(ctx: Context, scope: object, position?: Pick<Position, 'turn' | 'step'>,
  ordinaryOnly?: () => boolean) {
  const entry = access.get(ctx[Context.root])
  const proof = entry?.captures.get(scope)
  if (proof && position) {
    proof.position = position
    if (ordinaryOnly) proof.ordinaryOnly = ordinaryOnly
    else delete proof.ordinaryOnly
  }
  entry?.refresh(scope)
}

// Called inside tools.include: querying the registry here would recurse.
export function persistentAllowed(ctx: Context, scope?: object) {
  try { return scope !== undefined && access.get(ctx[Context.root])?.allowed(scope) === true }
  catch { return false }
}

const unavailable = () => new Error('Persistent loading unavailable. Check current tool permissions and session.')
// A serialized request alone cannot carry this one-dispatch authorization.
interface RequestProof { args: unknown; position: Position; current(): boolean; entered: boolean; message?: string }
const requests = new WeakMap<ToolRunContext, RequestProof>()
export function loaderRequest(exec: ToolRunContext, args: unknown) {
  const issued = requests.get(exec)
  if (!issued) return false
  if (exec.signal.aborted || exec.arguments !== args || !isDeepStrictEqual(issued.args, args) || !issued.current()) throw unavailable()
  issued.entered = true
  return true
}

export async function persist(ctx: Context, exec: ToolRunContext, skill: string, required: unknown): Promise<unknown> {
  const root = ctx[Context.root], entry = access.get(root)
  const { agent, toolStep, definition, rootCallId, callId, signal } = exec
  signal.throwIfAborted()
  if (!entry || !agent || !toolStep || toolStep.agent !== agent || !definition || exec.name !== 'skill'
    || !rootCallId || !callId || !exec.token || exec.host) throw unavailable()
  const session = agent.session
  const position = entry.calls.get(session)?.get(rootCallId)
  if (!position || (exec.parent ? position.name !== 'run_code' : position.name !== 'skill' || callId !== rootCallId))
    throw unavailable()
  const current = () => !signal.aborted && session === agent.session && access.get(root) === entry
    && entry.calls.get(session)?.get(rootCallId) === position && ownsLoader(ctx, definition)
    && persistentAllowed(ctx, agent) && (exec.parent ? entry.admits(exec)
      : toolStep.declares(definition) && toolStep.declares(entry.tool)
        && ctx.tools.get('skill', agent) === definition && ctx.tools.get(name, agent) === entry.tool)
  if (!current()) throw unavailable()
  const operationId = 'load-' + createHash('sha256')
    .update(JSON.stringify([position.turn, position.step, rootCallId, callId])).digest('base64url')
  const args = { request: { action: 'select', operationId, skill, reason: 'Persistent Skill load',
    ...(required !== undefined && { required }) } }
  const proof: RequestProof = { args: freeze(structuredClone(args)), position, current, entered: false }
  const pipeline = new ToolExecutionPipeline(ctx, { get: (key, scope, step) =>
    key === name && scope === agent && step === toolStep && current() ? entry.tool : undefined })
  const prepared = await pipeline.prepare({ agent, toolStep, name, rootCallId, callId: ToolCallId(operationId),
    ...(exec.parent && { schema: freeze(projectToolSchema(entry.tool, true)) }),
    arguments: args, signal, parent: { token: exec.token, host: exec.host } })
  const inner = prepared.exec
  let outcome
  if (prepared.kind === 'dispatch') {
    requests.set(inner, proof)
    try { outcome = await pipeline.dispatch(inner) }
    finally { requests.delete(inner) }
  } else outcome = prepared
  const result = await pipeline.complete(inner, outcome)
  signal.throwIfAborted()
  if (!proof.entered) throw unavailable()
  if (result.isError) {
    const message = proof.message === result.error.message ? proof.message
      : 'Outcome unknown. Check the original operation before submitting again.'
    throw new Error(`${message} Operation: ${operationId}.`)
  }
  for (const context of result.additionalContexts ?? []) exec.deferContext(context)
  if (result.concludesTurn) exec.concludeTurn()
  return result.value
}
