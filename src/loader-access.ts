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
import { nativeReaderIn } from './loader-state.js'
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
      const root = owners.get(this)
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
export function projectedLoader(ctx: Context, step: ToolStep) {
  const definitions = presented.get(step)
  return definitions && [...definitions].some(tool => ownsLoader(ctx, tool))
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
interface Position { turn: number; step: number; name: string }
const access = new WeakMap<Context, {
  tool: ToolDefinition; allowed(scope: object): boolean; refresh(scope: object): void
  calls: WeakMap<Session, Map<string, Position>>
  admits(exec: ToolRunContext): boolean
}>()

export function registerLoader(ctx: Context, tool: ToolDefinition) {
  owners.set(tool, ctx[Context.root])
  return () => { owners.delete(tool) }
}

export function registerAccess(ctx: Context, tool: ToolDefinition, allowed: (scope: object) => boolean) {
  const root = ctx[Context.root]
  owners.set(tool, root)
  const stopProjection = ctx.get('systemPrompt')?.tools(({ agent, toolStep }) => {
    if (agent && toolStep?.agent === agent && !presented.has(toolStep)
      && toolStep.declarations.some(t => t.name === 'run_code')) {
      const definitions = new Set<ToolDefinition>()
      collecting.set(root, definitions)
      presented.set(toolStep, definitions)
      queueMicrotask(() => { if (collecting.get(root) === definitions) collecting.delete(root) })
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
    else if (event.type === 'step/end' || event.type === 'turn/end') calls.delete(session)
  })
  let epoch = 0
  // rc.4 pins bindings on the first SDK render. Reassembling that same
  // ToolStep cannot reauthorize old bindings after a tools/change.
  const pinned = new WeakMap<ToolStep, number>()
  const declarations = new WeakMap<object, { step: ToolStep; issued: number }>()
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
    const issued = (toolStep && pinned.get(toolStep)) ?? epoch
    if (toolStep) pinned.set(toolStep, issued)
    const prompt = await next()
    if (agent && toolStep?.agent === agent) {
      declarations.delete(agent)
      if (toolStep.declarations.some(tool => tool.name === 'run_code')) {
        const sdk = prompt.sections.find(section => section.name === 'tools:sdk' && !section.retire)
        const names = sdk && declaredBindings(sdk.text)
        if (names?.has('skill') && names.has(name) && projectedBinding(toolStep, tool)) declarations.set(agent, { step: toolStep, issued })
      }
    }
    return prompt
  }, { prepend: true })
  const declared = (step: ToolStep) => {
    const proof = declarations.get(step.agent)
    return proof?.step === step && proof.issued === epoch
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
  const entry = { tool, calls, refresh, allowed: (scope: object) => allowed(scope) && !nativeBlocked.has(scope), admits(exec: ToolRunContext) {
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

export function refreshLoaderAccess(ctx: Context, scope: object) {
  access.get(ctx[Context.root])?.refresh(scope)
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
