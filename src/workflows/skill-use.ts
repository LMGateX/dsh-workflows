import { randomUUID } from 'node:crypto'
import { isAbsolute } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { createMessage, createUserMessage, type RequestMessage } from '@deepseek-ai/dsh-llm'
import { type Session, type SessionEventInput, type UserMessage } from '@deepseek-ai/dsh-session'
import { defineTool, type ToolRunContext } from '@deepseek-ai/dsh-tools'
import { ControlsError, invalid, record, revision } from '../controls/validation.js'
import { PROVIDER_NAME } from '../provider.js'
import { SKILL_USE_SECTION as section, skillUseSnapshot } from '../silent-replay.js'
import { isWorkflowScope } from '../loader-state.js'
import { loaderBinding, loaderRequest, offeredTool, managementPosition, observeNativeReader, ownsReader, publicError, registerAccess } from '../loader-access.js'
import { filesystemOrigin, mappingOrigin, mountSkillResults } from './skill-results.js'
import { authoringOrigin } from './edit-access.js'
import { AUTHORING } from './settings.js'
import { visibleState } from './identity.js'
import type { WorkflowManager } from './manager.js'
import { conflict, selectionKey } from './personal-storage.js'
import { mountRecovery, type RecoveryDecision } from './recovery.js'
import { useHistory, type Witnessed } from './use-history.js'
import { admitUse, projectUses, type UseMethod as Method } from './use-budget.js'
import { managedNodes, mountUsePressure, type UseExtras } from './use-pressure.js'
import { ownerToken } from './cache.js'
import { methodName, project, retiredAt, reason, reference, requiredMethods, sameOrigin, useOperation, usePage, UseStorageLimit,
  type Invalidation, type RefreshMove, type Loss, type Opening, type Origin, type Use, type UseDocument, type UseStore } from './use-storage.js'

type ResolvedMethod = Method & { refreshFrom?: Origin }
function originOnly({ source, version, kind }: Origin): Origin { return { source, version, kind } }

class CapacityError extends Error {}
const name = 'workflows_skill_use'

function parse(args: unknown, automatic: boolean) {
  const { request } = record(args, 'arguments', ['request'])
  const { action } = record(request, 'request')
  if (action === 'check') {
    const { required } = record(request, 'check', ['action', 'required'])
    return { action: 'check' as const, required: requiredMethods(required) }
  }
  if (action === 'list') {
    const { state = 'active', offset = 0 } = record(request, 'list', ['action', 'state', 'offset'])
    if (state !== 'active' && state !== 'closed') invalid('invalid state')
    return { action: 'list', state, offset: revision(offset, 'offset') } as const
  }
  if (action === 'operation') return { action: 'operation' as const, operationId: reference(record(request, 'operation', ['action', 'operationId']).operationId) }
  if (action === 'reread') return { action: 'reread' as const, useId: reference(record(request, 'reread', ['action', 'useId']).useId) }
  const fields = action === 'end' ? ['useId'] : ['reason', 'required', action === 'add' ? 'useId' : 'skill']
  const row = record(request, 'write', ['action', 'operationId', 'expectedRevision', ...fields])
  const common = { operationId: reference(row.operationId), expectedRevision: automatic ? 0 : revision(row.expectedRevision, 'expectedRevision') }
  if (action === 'end') return { ...common, action: 'end' as const, useId: reference(row.useId) }
  const opening = { ...common, reason: reason(row.reason), ...(row.required !== undefined && { required: requiredMethods(row.required) }) }
  if (action === 'select') return { ...opening, action: 'select' as const, skill: methodName(row.skill) }
  if (action === 'add') return { ...opening, action: 'add' as const, useId: reference(row.useId) }
  invalid('invalid action')
}

function shortReceipt(receipt: ReturnType<typeof useOperation>, method?: Method, reused?: Use) {
  if (receipt.status === 'not-found' || receipt.status === 'ended') invalid('missing opening')
  const { operationId, appliedRevision, revision, current, cause } = receipt
  const use = reused ?? receipt.use
  const { skill, useId, version } = use
  // Never label a historical opening from a different current winner.
  const releaseVersion = method && sameOrigin(method, use) ? method.releaseVersion : undefined
  return { status: reused ? 'reused' : 'selected', operationId, appliedRevision, revision, current,
    use: { skill, useId, version, ...(releaseVersion && { releaseVersion }) }, ...(cause && { cause }) }
}

// Respect the short result budget even with six long required sets. The next
// offset always advances by the actual number of complete entries returned.
function page(row: UseDocument, state: 'active' | 'closed', offset: number) {
  const result = usePage(row, state, offset)
  while (result.uses.length > 1 && Buffer.byteLength(JSON.stringify(result)) > 7800) {
    result.uses.pop()
    result.nextOffset = offset + result.uses.length
  }
  return result
}

type Plan = ReturnType<typeof projectUses>
type Gap = 'not-provided' | 'not-visible' | 'capacity' | 'unavailable'
function bodyReceipt(state: 'unknown' | 'verified' | Gap) {
  const scope = 'this_request'
  if (state === 'verified') return { scope, state, hint: 'Full matching Skill block in this request; it may appear earlier. Not reprinted here.' }
  if (state === 'unknown') return { scope, state, hint: 'Cannot verify this request. Check the original use and full managed block.' }
  return { scope, state: 'incomplete', reason: state, hint: 'Check again after request assembly. This receipt does not supply the body.' }
}

type Prepared = {
  prior?: Witnessed['prior']; decision?: RecoveryDecision; generation: number; scope: string; checkpoint: number
  signal: AbortSignal; plan: Plan; uses: readonly Use[]; retryCatalog?: ReadonlySet<string>; current(): boolean
}

// Reconcile each standalone envelope independently. Never rewrite one body
// to change another method or a use ID. A legacy snapshot only qualifies for removal.
function replace(session: Session, turn: number, step: number, proof?: Prepared) {
  const plan = proof?.plan
  const writes: SessionEventInput[] = []
  const pending = new Map(plan?.blocks.map(block => [block.key, block]))
  let unsupported = false
  for (const seq of managedNodes(session)) {
    const event = session.eventAt(seq)
    if (event?.type !== 'user/message' || event.data.source.kind !== section) continue
    const message = session.deriveEventMessage(event)
    const snapshot = message?.role === 'user' && skillUseSnapshot(message)
    if (!snapshot) { unsupported = true; continue }
    const block = pending.get(snapshot.key)
    if (proof && snapshot.source?.scope === proof.scope && block?.text === snapshot.text
      && (!block.priorId || message && message.id === block.priorId)) { pending.delete(snapshot.key); continue }
    writes.push(['system/message', { turn, step, message: createMessage({ role: 'system', content: [],
      source: { kind: 'system-prompt', sections: [] } }) }, { surfaceOp: { op: 'replace', startSeq: seq, endSeq: seq }, sourceEventSeqs: [seq] }])
  }
  if (proof && (unsupported || [...pending.values()].some(b => b.priorId))) {
    replace(session, turn, step)
    return false
  }
  if (plan?.budget.mode === 'unknown' && pending.size) unsupported = true
  if (!unsupported && proof) for (const { key, text, useIds, skill } of pending.values()) {
    const { scope } = proof
    const source = useIds ? { kind: section, form: 'uses', formatVersion: 2, revision: proof.plan.revision,
      eventKey: key.slice(6), scope, useIds } as const
      : { kind: section, form: 'method', formatVersion: 2, methodKey: key, scope, useId: proof.uses.find(u => u.skill === skill)!.useId } as const
    writes.push(['user/message', createUserMessage({ source, content: [{ type: 'text', text }] }), { surfaceOp: 'append' }])
  }
  if (writes.length) session.append(writes)
  return !unsupported
}

interface SkillUsePorts {
  readonly useStore: () => Promise<UseStore>
  readonly manager: WorkflowManager
  readonly lifetime: AbortSignal
  authoring?(agent: Agent): (() => void) | undefined
  mapping?(agent: Agent): (() => void) | undefined
  workspace(scope: object): string | undefined
  persistent(scope: object): boolean
  authorize(agent: Agent, signal: AbortSignal): Promise<{ workspace: string; current(): boolean; persistent: boolean; recovery?: { mode: 'smart' | 'compression'; preference: 'cache' | 'balanced' | 'space' } } | undefined>
  track<T>(work: () => Promise<T>): Promise<T>
}

export function mountSkillUses(ctx: Context, ports: SkillUsePorts, disposers: (() => unknown)[],
  offered: (agent: Agent, key: string, admission?: AbortSignal, loading?: boolean, affected?: () => number) => boolean | undefined
    = (agent, key, ...options) => offeredTool(ctx, agent, key, ...options)) {
  let epoch = 0
  disposers.push(ctx.on('skills/change', () => { epoch++ }))
  disposers.push(ctx.on('tools/change', () => { epoch++ }))
  const recovery = mountRecovery(ctx, disposers)
  const pressure = mountUsePressure(ctx, disposers)
  const nativeReader = observeNativeReader(ctx, disposers)
  const reuse = mountSkillResults(ctx, disposers, ({ agent, definition }) => {
    if (!agent || !definition || !ports.workspace(agent)) return false
    return ownsReader(ctx, definition) || nativeReader(agent, definition) === true
  }, () => ports.manager.idleInvalidation, ports.authoring, ports.mapping)
  const prepared = new WeakMap<Agent, Prepared>()
  type Attempt = { session: Session; signal: AbortSignal; turn: number; step: number; proof?: Prepared
    witnessed?: Map<string, string>; verified?: { generation: number; length: number; present: Set<string> } }
  const delivered = new WeakMap<Agent, Attempt>()
  const projected = new WeakMap<Session, { generation: number; text: string }>()
  const watermark = new WeakMap<Session, Witnessed>()
  const gaps = new WeakSet<Session>()
  const warning = 'Could not verify removal from the Workflows section.'
  disposers.push(ctx.on('session/event', (session, event) => {
    if (event.type === 'user/message' && event.data.source.kind === section) projected.delete(session)
    if (event.type === 'step/end' || event.type === 'turn/end') {
      const agent = ctx.agents.get(session.id)
      if (agent?.session === session) { delivered.delete(agent); prepared.delete(agent) }
    }
  }))
  const visible = (scope?: object) => scope === undefined || !!ports.workspace(scope)
  const unavailable = () => new ControlsError('access-denied', 'Cannot verify this Skill, source or session.')
  async function directoryFor(agent: Agent, signal: AbortSignal) {
    const directory = ctx.get('workingDirectory')
    if (!directory || directory.host(agent.session)) return
    const lookup = { scope: agent, cwd: await directory.ensure(agent, signal), signal }
    const snapshot = await ctx.skills.snapshot(lookup)
    return snapshot.complete ? { snapshot, lookup } : undefined
  }

  async function resolve(agent: Agent, skill: string, signal: AbortSignal, pending: readonly UserMessage[], prior?: Origin,
    observed?: Awaited<ReturnType<typeof directoryFor>>, retryCatalog?: ReadonlySet<string>): Promise<ResolvedMethod | Loss> {
    const declared = offered(agent, 'skill')
    if (!declared) return declared === false ? 'access-revoked' : 'unverified'
    const directory = observed ?? await directoryFor(agent, signal)
    if (!directory) return 'unverified'
    const { snapshot, lookup } = directory
    const winner = snapshot.skills.find(item => item.name === skill)
    if (!winner) return 'source-unavailable'
    if (!winner.invocation.modelInvocable) return 'access-revoked'
    if (!(visibleState(agent, pending).visible ?? retryCatalog)?.has(skill)) return 'unverified'
    if (prior && winner.provider !== (prior.kind === 'workflow' ? PROVIDER_NAME : 'filesystem')) return 'source-changed'
    const def = await ctx.skills.get(skill, lookup)
    if (!def || def.provider !== winner.provider || def.path !== winner.path || def.source !== winner.source
      || def.name !== skill || def.description !== winner.description || !def.content.trim()
      || !isDeepStrictEqual(def.resourceBase, winner.resourceBase)) return 'unverified'
    if (!def.invocation.modelInvocable) return 'access-revoked'
    const base = def.resourceBase
    if (base?.kind !== 'directory' || base.host !== undefined || !isAbsolute(base.path)) return 'unverified'
    const resources = `\nResource base: ${JSON.stringify(base)}`
    const origin = ports.manager.originOf(def)
    if (def.provider === PROVIDER_NAME) {
      if (!origin) return 'unverified'
      if (origin.source === mappingOrigin) return 'source-unavailable' // Built-in setup is ordinary-only.
      const method = { ...origin, kind: 'workflow' as const, content: def.content, resources }
      // Proof belongs to this lookup only; only admission may persist a move.
      if (prior?.kind === 'workflow' && !sameOrigin(method, prior) && ports.manager.canRefresh(def, prior))
        return { ...method, refreshFrom: originOnly(prior) }
      return method
    }
    // Stock rc.4 toSummary borrows the candidate’s objects. A runtime registration
    // can label itself filesystem, but get returns those very objects. The native
    // filesystem provider reparses the winner and creates a new directoryBase and
    // invocation. Never open a path from a summary or guess third-party provenance.
    if (base === winner.resourceBase || def.invocation === winner.invocation) return 'source-changed'
    if (def.provider !== 'filesystem' || !def.path || !isAbsolute(def.path)
      || !isDeepStrictEqual(def.invocation, winner.invocation)) return 'unverified'
    const local = filesystemOrigin(def)
    return local ? { ...local, resources, content: def.content } : 'unverified'
  }

  // Called only for the exact frozen AgentLoop request by the live Host hook.
  // Replace (never merge) the previous attempt. An append alone proves nothing.
  function witness(agent: Agent, signal: AbortSignal, turn: number, step: number, messages: readonly RequestMessage[]) {
    const attempt = delivered.get(agent)
    if (!attempt) return
    delete attempt.witnessed
    delete attempt.verified
    if (signal.aborted || attempt.signal !== signal || attempt.turn !== turn || attempt.step !== step
      || attempt.session !== agent.session || gaps.has(agent.session)) return
    const { proof } = attempt
    const expected = new Map(proof?.plan.blocks.map(block => [block.key, block]))
    const found = new Map<string, string>()
    for (const message of messages) {
      if (message.role !== 'user' || message.source?.kind !== section) continue
      if (message.id === undefined) return
      const snapshot = skillUseSnapshot(message)
      if (!snapshot?.source || snapshot.source.scope !== proof?.scope || expected.get(snapshot.key)?.text !== snapshot.text || found.has(snapshot.key)) return
      const block = expected.get(snapshot.key)!
      if (block.priorId && block.priorId !== message.id || block.useIds && (snapshot.source.form !== 'uses'
        || snapshot.revision !== proof.plan.revision || !isDeepStrictEqual(snapshot.source.useIds, block.useIds))) return
      found.set(snapshot.key, message.id)
    }
    if ([...expected.keys()].some(key => key.startsWith('event:') && !found.has(key))) return
    attempt.witnessed = found
    if (proof && proof.plan.actual.fits && found.size === expected.size && proof.current()) {
      // A persistent receipt is not the body. Wait for actual, exact-version
      // delivery, just as an ordinary read waits for the committed result.
      if (proof.plan.blocks.some(block => block.skill === AUTHORING) && proof.uses.some(use =>
        use.skill === AUTHORING && use.kind === 'workflow' && use.source === authoringOrigin)) ports.authoring?.(agent)?.()
      if (proof.decision) recovery.witness(attempt.session, proof.decision)
      const events = new Map([...found].filter(([key]) => key.startsWith('event:')))
      // Stable index identity is a shortcut only after the frozen request
      // proved every unchanged event. Never adopt a newly appended delta here.
      const prior = proof.plan.blocks.some(b => b.useIds) ? undefined : proof.prior
      watermark.set(attempt.session, { state: proof.plan.state, events, checkpoint: proof.checkpoint, prior })
    }
  }

  function delivery(agent: Agent, turn: number, step: number) {
    const event = delivered.get(agent)
    if (!event?.witnessed || event.turn !== turn || event.step !== step || event.session !== agent.session
      || event.signal.aborted || gaps.has(event.session)) return
    const { contentGeneration } = event.session.surface
    const nodes = managedNodes(event.session)
    const prior = event.verified?.generation === contentGeneration ? event.verified : undefined
    const start = prior && prior.length <= nodes.length ? prior.length : 0
    const present = start && prior ? new Set(prior.present) : new Set<string>()
    const { plan, uses = [] } = event.proof ?? {}
    const expected = new Map(plan?.blocks.map(block => [block.key, block]))
    // A rewrite invalidates the surface proof, not the historical request. On
    // append-only PTC activity check only new nodes since the last observation.
    for (let i = start; i < nodes.length; i++) {
      const row = event.session.eventAt(nodes[i]!)
      if (row?.type !== 'user/message' || row.data.source.kind !== section) continue
      const message = event.session.deriveEventMessage(row)
      if (message?.role !== 'user') return
      const snapshot = skillUseSnapshot(message)
      if (!snapshot?.source || snapshot.source.scope !== event.proof?.scope || expected.get(snapshot.key)?.text !== snapshot.text || present.has(snapshot.key)) return
      if (event.witnessed.get(snapshot.key) === message.id) present.add(snapshot.key)
    }
    // A block absent from the request was not visible. A witnessed block that
    // later disappeared from the surface instead invalidates the observation.
    if (present.size !== event.witnessed.size) return
    event.verified = { generation: contentGeneration, length: nodes.length, present }
    const provided = new Set(plan?.blocks.filter(block => present.has(block.key)).map(block => block.skill))
    return { budget: plan?.budget, actual: plan?.actual, omitted: plan?.omitted, uses,
      provided: uses.filter(use => provided.has(use.skill)) }
  }

  // A set check accepts any matching active use. A receipt supplies a singleton.
  function evidence(proof: ReturnType<typeof delivery>, skill: string, uses: Use[]) {
    if (!uses.length) return 'unavailable'
    if (!proof) return 'unknown'
    const same = (item: Use) => item.skill === skill && uses.some(use => use.useId === item.useId && sameOrigin(item, use))
    if (proof.provided.some(same)) return 'verified'
    if (!proof.uses.some(same)) return 'not-provided'
    if (proof.budget?.mode === 'unknown') return 'unknown'
    return proof.omitted?.includes(skill) ? 'capacity' : 'not-visible'
  }

  type AccessOptions =
    | { request: ReturnType<typeof parse>; exec: ToolRunContext; automatic?: () => boolean }
    | { pending: readonly UserMessage[]; extras: UseExtras; retryCatalog?: ReadonlySet<string> }
  async function access(agent: Agent, signal: AbortSignal, options: AccessOptions) {
    const { request, exec, automatic } = 'request' in options ? options : {}
    const position = exec && managementPosition(ctx, exec)
    const attempt = position && delivered.get(agent)
    const witness = attempt?.witnessed
    const { pending = [], extras, retryCatalog } = 'pending' in options ? options : {}
    const session = agent.session
    const permit = await ports.authorize(agent, signal)
    if (!permit || !visible(agent)) throw unavailable()
    const loading = !request || request.action === 'select' || request.action === 'add' || request.action === 'reread'
    if (loading && (!permit.persistent || !ports.persistent(agent))) {
      if (!request) return
      throw unavailable()
    }
    const storageKey = selectionKey(agent, permit.workspace)
    const store = await ports.useStore()
    const saved = await store.read(storageKey)
    const barrier = retiredAt(saved.value)
    const key = barrier ? ownerToken(`${storageKey}:${barrier}`) : storageKey
    function currentDelivery() {
      if (!exec || !position || managementPosition(ctx, exec) !== position || !attempt || attempt !== delivered.get(agent)
        || !witness || attempt.witnessed !== witness || attempt.proof && attempt.proof.scope !== key) return
      return delivery(agent, position.turn, position.step)
    }
    function body(use: Use) {
      const proof = currentDelivery()
      // A retained method may still satisfy the set check without a new price.
      // Do not issue a per-use positive receipt under measurement uncertainty.
      return bodyReceipt(proof?.budget?.mode === 'unknown' ? 'unknown' : evidence(proof, use.skill, [use]))
    }
    const { value } = saved
    if (value.revision && value.workspace !== permit.workspace) throw unavailable()
    const start = epoch
    const needsLoader = loading || request?.action === 'check' && permit.persistent && ports.persistent(agent)
    const eligible = (affected?: () => number) => {
      const manager = offered(agent, name, request ? undefined : signal, needsLoader, affected)
      if (!manager || !needsLoader || isWorkflowScope(agent)) return manager
      return nativeReader(agent)
    }
    let admission: ReturnType<typeof project> | undefined
    const entitled = eligible(request ? undefined : () => (admission ??= project(value)).active.size)
    if (entitled === undefined || !entitled && request) throw unavailable()
    const allowed = () => !signal.aborted && !ports.lifetime.aborted && session === agent.session && permit.current()
      && (!automatic || automatic()) && (!loading || ports.persistent(agent)) && ports.workspace(agent) === permit.workspace && epoch === start && eligible() === entitled
    const check = () => { if (!allowed()) throw unavailable() }
    check()
    if (!saved.current()) conflict()
    if (request?.action === 'list') return page(value, request.state, request.offset)
    if (request?.action === 'check') {
      const unknown = { status: 'unknown', reason: 'unverified' }
      if (!exec || !position || !offered(agent, 'skill')) return unknown
      const directory = await directoryFor(agent, signal).catch(() => undefined)
      if (!directory) { check(); return unknown }
      const retained = attempt?.witnessed && attempt.session === session && attempt.turn === position.turn && attempt.step === position.step
        ? attempt.proof?.retryCatalog : undefined
      const catalog = visibleState(agent, pending).visible ?? retained
      const uses = [...project(value).active.values()]
      const matches = new Map<string, Use[]>()
      const missing: { skill: string; reason: string }[] = []
      let uncertain = false
      for (const skill of request.required) {
        const winner = directory.snapshot.skills.find(item => item.name === skill)
        if (!catalog?.has(skill) || !winner?.invocation.modelInvocable) { uncertain = true; continue }
        const active = uses.filter(use => use.skill === skill)
        if (!permit.persistent || !ports.persistent(agent)) {
          missing.push({ skill, reason: 'unavailable' })
        } else if (!active.length) {
          // Never load the body of a missing method on a read-only check.
          if (winner.provider === PROVIDER_NAME || winner.provider === 'filesystem') missing.push({ skill, reason: 'not-selected' })
          else uncertain = true
        } else {
          const method = await resolve(agent, skill, signal, pending, active[0], directory, retained).catch(() => 'unverified' as const)
          if (typeof method !== 'string') matches.set(skill, active.filter(use => sameOrigin(method, use)))
          else if (method === 'source-changed') missing.push({ skill, reason: 'unavailable' })
          else uncertain = true
        }
      }
      // Delivery is a single surface check for the set. A later use of the same
      // version cannot inherit an ended use's evidence, even within one program.
      check()
      if (!saved.current() || managementPosition(ctx, exec) !== position) return unknown
      const proof = currentDelivery()
      for (const [skill, uses] of matches) {
        const reason = evidence(proof, skill, uses)
        if (reason === 'unknown') uncertain = true
        else if (reason !== 'verified') missing.push({ skill, reason })
      }
      if (uncertain) return missing.length ? { ...unknown, missing } : unknown
      return missing.length ? { status: 'incomplete', missing } : { status: 'complete' }
    }
    if (request && request.action !== 'reread') {
      if (request.action === 'operation') return useOperation(value, request.operationId)
      const found = automatic ? useOperation(value, request.operationId) : undefined
      const replay = found && found.status !== 'not-found' ? { ...request, expectedRevision: found.appliedRevision - 1 } : request
      const prior = useOperation(value, request.operationId, replay)
      if (prior.status !== 'not-found') {
        const receipt = automatic ? shortReceipt(prior) : prior
        if (prior.current !== 'active' || prior.status === 'ended') return receipt
        // Idempotency preserves the opening, never a previous request's proof.
        const use = prior.use
        const method = await resolve(agent, use.skill, signal, pending, use).catch(() => 'unverified' as const)
        check()
        if (!saved.current() || method === 'unverified') return { ...receipt, body: bodyReceipt('unknown') }
        const matches = typeof method !== 'string' && sameOrigin(method, use)
        return { ...(automatic && matches ? shortReceipt(prior, method) : receipt), body: matches ? body(use) : bodyReceipt('unavailable') }
      }
      if (!automatic && request.expectedRevision !== value.revision) conflict()
    }
    const methods = new Map<string, Method>()
    const { active, closed, opening, remainingMoves } = admission ?? project(value)
    if (!request) {
      if (!value.revision) return
      const losses: Invalidation[] = []
      const moves: RefreshMove[] = []
      const checked = new Map<string, ResolvedMethod | Loss>()
      for (const use of active.values()) {
        const method = checked.get(use.skill) ?? (entitled ? await resolve(agent, use.skill, signal, pending, use, undefined, retryCatalog) : 'access-revoked')
        checked.set(use.skill, method)
        // A partial catalog or failed lookup suspends only this step. Revocation
        // and a confirmed replacement still retire the original reference.
        if (method === 'unverified') continue
        if (typeof method !== 'string' && method.refreshFrom && sameOrigin(method.refreshFrom, use)) {
          moves.push({ useId: use.useId, from: method.refreshFrom, to: originOnly(method) })
          methods.set(use.skill, method)
        } else if (typeof method === 'string' || !sameOrigin(method, use)) {
          losses.push({ useId: use.useId, cause: typeof method === 'string' ? method : 'source-changed' })
        } else methods.set(use.skill, method)
      }
      check()
      let proof = saved
      // Never spend closure space on renewal. Even when a whole batch will not
      // fit, retire confirmed losses and still admit unaffected exact matches.
      if (moves.length > remainingMoves) {
        moves.length = 0
        for (const [skill, method] of checked) {
          if (typeof method !== 'string' && method.refreshFrom) methods.delete(skill)
        }
      }
      if (moves.length || losses.length) {
        const change = moves.length ? { action: 'refresh' as const, moves, losses } : { action: 'invalidate' as const, losses }
        const next = await saved.write({ workspace: permit.workspace, changes: [...value.changes, change] })
        check()
        proof = await store.read(storageKey)
        if (proof.value.revision !== next.revision) conflict()
      }
      if (!entitled) return
      const previous = watermark.get(session)
      // After compaction there may be nothing left to reauthorize or price.
      // Do not bypass a new exit or a withdrawal, even on a closed ledger.
      if (!active.size && !losses.length && (!previous || previous.state.revision === value.revision)
        && !managedNodes(session).length) return
      await pressure.prepare(agent, signal)
      const sample = pressure(agent, pending, extras)
      sample.history = await useHistory(proof.value, key, sample, previous, async use => {
        const method = checked.get(use.skill) ?? await resolve(agent, use.skill, signal, pending, use, undefined, retryCatalog)
        return typeof method === 'string' ? undefined : method
      })
      check()
      const checkpoint = sample.checkpoint ?? 0
      if (checkpoint > (previous?.checkpoint ?? 0)) recovery.reset(session)
      // Reopen from current ledger state; do not replay an unbounded log of
      // old exits or infer presentation from historical appends.
      if (sample.logRevision !== undefined && session.seq !== sample.logRevision) throw unavailable()
      const plan = projectUses(proof.value, methods, previous?.state.revision ?? value.revision, sample)
      const budget = plan.actual
      const generation = session.surface.contentGeneration
      // Only exact, still authorized inactive bodies can be optional. Keep the
      // event chain intact until a replacement baseline is actually required.
      const retained = new Set<number>(), candidates = new Set<number>()
      let refetched = false
      for (const block of plan.blocks) {
        const prior = sample.prior?.get(block.key)
        if (prior?.source?.scope !== key || prior.text !== block.text) {
          if (block.skill) refetched = true
          continue
        }
        retained.add(prior.seq)
        if (block.priorId && prior.source.form === 'method') candidates.add(prior.seq)
      }
      const optional: { seq: number; tokens: number }[] = [], forced: typeof optional = []
      for (const node of sample.priced ?? []) {
        if (candidates.has(node.seq)) optional.push(node)
        else if (!retained.has(node.seq)) forced.push(node)
      }
      const decision = recovery.plan(session, { recovery: permit.recovery, refetched,
        ...(!plan.state.active.length && { remaining: 0 }),
        candidates: optional, forced,
        pressure: { ...sample, pendingTokens: budget.mode === 'metered' && budget.fits
          ? budget.pendingTokens + budget.candidateTokens : NaN } })
      prepared.set(agent, { signal, plan, scope: key, checkpoint, decision, generation, prior: sample.prior, ...(retryCatalog && { retryCatalog }),
        uses: [...project(proof.value).active.values()], current: () => allowed() && proof.current() })
      return
    }
    if (request.action === 'end') {
      if (!active.has(request.useId)) return alreadyClosed(request.useId)
      const { operationId, useId } = request
      const next = await saved.write({ workspace: permit.workspace, changes: [...value.changes, { action: 'end', operationId, useId, endSeq: session.seq }] })
      if (!allowed()) throw new ControlsError('storage-uncertain', 'Receipt unavailable')
      return useOperation(next, operationId)
    }
    function alreadyClosed(useId: string) {
      const end = closed.get(useId)
      if (!end) throw unavailable()
      return { status: end.state, revision: value.revision, useId, changed: false,
        ...(end.state === 'invalidated' && { cause: end.cause }) }
    }
    async function verified(skill: string, prior?: Use) {
      const method = methods.get(skill) ?? await resolve(agent, skill, signal, pending, prior)
      if (typeof method === 'string' || prior && !sameOrigin(method, prior)) throw unavailable()
      methods.set(skill, method)
      return method
    }
    let change: Opening
    if (request.action === 'select') {
      const { skill, reason, operationId, required } = request
      const matches = [...active.values()].filter(use => use.skill === skill)
      if (matches.length) {
        const existing = matches.find(use => !required || isDeepStrictEqual(required, use.required))
        if (!automatic || !existing) {
          throw new ControlsError('association-conflict', 'already selected')
        }
        const method = await verified(skill, existing)
        check()
        if (!saved.current()) conflict()
        const entry = opening(existing.useId)
        if (!entry) throw unavailable()
        return { ...shortReceipt(useOperation(value, entry.operationId), method, existing), body: body(existing) }
      }
      const { source, version, kind } = await verified(skill)
      change = { action: 'select', operationId, use: { skill, reason, source, version, kind, useId: randomUUID(), ...(required && { required }) } }
    } else {
      const prior = active.get(request.useId)
      if (!prior) return alreadyClosed(request.useId)
      await verified(prior.skill, prior)
      check()
      if (!saved.current()) conflict()
      if (request.action === 'reread') return { status: 'reused', revision: value.revision, use: prior, body: body(prior) }
      const { required, reason, operationId, useId } = request
      const { skill, source, version, kind } = prior
      change = { action: 'add', operationId, useId, use: { skill, source, version, kind, reason, useId: randomUUID(), ...(required && { required }) } }
    }
    // Include all accepted uses, even an earlier child call not yet delivered.
    for (const use of active.values()) await verified(use.skill, use)
    const sample = pressure(agent)
    const previous = watermark.get(session)
    // Admission must not take credit for retained nodes, even when their
    // entitlement cannot be checked until the next assembly.
    sample.history = { scope: key, blocks: [...sample.prior ?? []].flatMap(([id, prior]) =>
      prior.source?.scope === key ? [{ key: id, text: prior.text }] : []), ...(previous && { state: previous.state }) }
    check()
    const result = await admitUse(saved, permit.workspace, change, methods, previous?.state.revision ?? value.revision, sample)
    if (result.status === 'unverified') throw unavailable()
    if (result.status === 'capacity') throw new CapacityError()
    if (!allowed()) throw new ControlsError('storage-uncertain', 'Receipt unavailable')
    const receipt = useOperation(result.value, change.operationId)
    return { ...(automatic ? shortReceipt(receipt, methods.get(change.use.skill)) : receipt), body: body(change.use) }
  }

  const tool = loaderBinding(defineTool({ name, host: 'independent',
    description: 'Check required Skill bodies, inspect current uses or end by useId. check is read-only: name the required methods, not the business intent. '
      + 'complete describes this check only, not the next step or a business verdict. Add a use only when it must end independently. '
      + 'reread checks one use; it does not reprint the body. Look anywhere in this request’s managed blocks, not just Changes.',
    parameters: { request: { type: 'json', required: true,
      description: '{action:check,required}, {action:list,state?:active|closed,offset?}, {action:reread,useId}, {action:operation,operationId}. '
        + 'Writes: select(skill,reason,required?), add(useId,reason,required?) for a separate use, end(useId); put action, fields, operationId and expectedRevision together. '
        + 'required: 1–32 distinct Skill names (JSON ≤4096 chars). On select/add optional, for that use only; does not load them. List: follow nextOffset until null. '
        + 'Use a unique ID (1-64 ASCII letters, digits, _ or -) per change, a short non-sensitive reason (≤120), and revision from list. If unsure check operation; never retry with a new ID.',
    } },
    output: { schema: { type: 'json' }, render: (_, value) => [{ type: 'text', text: JSON.stringify(value) }] },
    async execute(args, exec) {
      const { agent, toolStep } = exec
      if (!agent || toolStep && toolStep.agent !== agent) throw unavailable()
      if (toolStep && !ctx.tools.get('run_code', agent)) {
        const native = ctx.tools.get('skill', agent)
        if (!toolStep.declares(tool) || native && !toolStep.declares(native)) throw unavailable()
      }
      const signal = AbortSignal.any([exec.signal, ports.lifetime])
      try {
        const automatic = loaderRequest(exec, args)
        const result = await ports.track(() => access(agent, signal, { request: parse(args, automatic), exec,
          ...(automatic && { automatic: () => loaderRequest(exec, args) }) }))
        if (!result) throw unavailable()
        return gaps.has(agent.session) ? { ...result, warning } : result
      } catch (error) {
        signal.throwIfAborted()
        if (error instanceof CapacityError) throw publicError('Not added: insufficient headroom. Existing methods were not displaced. List and end unneeded uses by ID.')
        if (error instanceof UseStorageLimit) throw publicError('Use storage limit reached. List or end existing uses by ID.')
        if (error instanceof ControlsError) switch (error.code) {
          case 'access-denied': throw publicError('Cannot verify this Skill, source or session.')
          case 'revision-conflict': throw publicError('State changed. List current uses again.')
          case 'association-conflict': throw publicError('Already selected. List uses and reread or add by useId.')
          case 'operation-conflict': throw publicError('Operation ID already used for a different request.')
          case 'invalid-input': throw publicError('Invalid Skill use request. Check fields and lengths.')
        }
        throw publicError('Outcome unknown. Check the original operation before submitting again.')
      }
    },
  }))
  disposers.push(registerAccess(ctx, tool, scope => !ports.lifetime.aborted && ports.persistent(scope), scope => ports.workspace(scope)))
  disposers.push(ctx.tools.include({ get: (key, scope) => key === name && visible(scope) ? tool : undefined,
    getAll: scope => visible(scope) ? [tool] : [] }))
  return {
    delivery, witness,
    // rc.4 prices a model switch before allowing step/start. A large snapshot
    // in the retained suffix can otherwise make even list/end unreachable.
    // Withdraw only recognized prior copies; the ledger and old events remain.
    beforeRouteChange(session: Session, turn: number, step: number) {
      projected.delete(session)
      recovery.reset(session)
      try { if (replace(session, turn, step)) return }
      catch { /* Do not block a native model change on an unknown surface. */ }
      gaps.add(session)
    },
    needsReplay: (session: Session) => {
      if (!session.surface.nodes.length) return false
      const prior = projected.get(session)
      // Cold sessions may contain a previous publication even without an open use.
      return gaps.has(session) || !!prior?.text || prior?.generation !== session.surface.contentGeneration
    },
    async prepare(agent: Agent, signal: AbortSignal, pending: readonly UserMessage[], extras: UseExtras = {},
      retry?: { turn: number; step: number }) {
      const prior = delivered.get(agent)
      prepared.delete(agent)
      delivered.delete(agent)
      const workspace = ports.workspace(agent)
      try {
        // Overflow can summarize away the catalog without a new ToolStep.
        // Only this exact step may reuse its own still-authorized eligibility.
        // Never use that evidence for select/add or to override a new catalog.
        const retained = retry && prior?.witnessed && prior.session === agent.session && prior.signal === signal
          && retry.turn === prior.turn && retry.step === prior.step && prior.proof?.current()
          ? new Set(prior.proof.uses.map(use => use.skill).filter(skill => !prior.proof!.plan.unverified.includes(skill))) : undefined
        if (workspace && (await ports.useStore()).hasContext(selectionKey(agent, workspace)))
          await ports.track(() => access(agent, signal, { pending, extras, ...(retained && { retryCatalog: retained }) }))
      } catch {
        signal.throwIfAborted()
        ctx.logger('workflows-skill-use').warn('Could not verify current uses.')
      }
      // Inbox delivery and Skill permissions are independent. Even with no use row
      // the Host needs a price for the exact earlier batch it proposes to append.
      let plan = prepared.get(agent)?.plan
      if (!plan && (extras.current?.length || extras.hint || extras.missing)) {
        await pressure.prepare(agent, signal)
        plan = projectUses({ revision: 0, workspace: '', changes: [] }, new Map(), 0, pressure(agent, pending, extras))
      }
      return { current: plan?.current.map(i => extras.current![i]!) ?? [], shed: plan?.shed === true,
        ...(plan?.hint && extras.hint && { hint: extras.hint }), ...(plan?.gap && extras.gap && { gap: extras.gap }) }
    },
    reconcile(agent: Agent, signal: AbortSignal, turn: number, step: number, ok = true) {
      delivered.delete(agent)
      const proof = prepared.get(agent)
      const { session } = agent
      let valid: Prepared | undefined
      try { if (ok && proof?.signal === signal && proof.current()) valid = proof } catch { /* withdraw if unavailable */ }
      if (valid?.decision?.prune) {
        if (session.surface.contentGeneration === valid.generation) {
          const blocks = valid.plan.blocks.filter(b => !b.priorId || b.key.startsWith('event:'))
          const { actual } = valid.plan
          const saved = valid.decision.saved
          const net = actual.mode === 'metered' ? { ...actual, replacedTokens: actual.replacedTokens + saved,
            bytes: blocks.reduce((n, b) => n + Buffer.byteLength(b.text), 0), totalTokens: actual.totalTokens - saved } : actual
          valid = { ...valid, plan: { ...valid.plan, actual: net, budget: net, blocks, text: blocks.map(b => b.text).join('\n\n') } }
        } else {
          recovery.reset(session)
          delete valid.decision
        }
      }
      const text = valid?.plan.text ?? ''
      try {
        const prior = projected.get(session)
        if (prior?.generation === session.surface.contentGeneration && prior.text === text
          || replace(session, turn, step, valid)) {
          if (ok && !signal.aborted) {
            try { reuse(session, valid?.plan.blocks) } catch { /* No evidence: leave the original results intact. */ }
          }
          const generation = session.surface.contentGeneration
          projected.set(session, { generation, text })
          if (ok && (!proof || valid)) delivered.set(agent, { session, signal, turn, step, ...(valid && { proof: valid }) })
          gaps.delete(session)
          return
        }
      } catch { /* Preserve unknown histories without failing native work. */ }
      projected.delete(session)
      if (!gaps.has(session)) ctx.logger('workflows-skill-use').warn(warning)
      gaps.add(session)
    },
  }
}
