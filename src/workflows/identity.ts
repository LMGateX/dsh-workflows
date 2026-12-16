import type { Context } from '@deepseek-ai/cordis'
import type { Agent, PreStepDecision } from '@deepseek-ai/dsh-agent'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { UserMessage } from '@deepseek-ai/dsh-session'
import type { SkillSummary } from '@deepseek-ai/dsh-skill'
import { PROVIDER_NAME } from '../provider.js'
import type { WorkflowManager } from './manager.js'
import type { WorkflowHost } from './host.js'

declare module '@deepseek-ai/dsh-llm' {
  interface MessageSourceMap {
    'workflows-identity': { readonly kind: 'workflows-identity'; readonly form: 'snapshot' }
  }
}

type Pin = NonNullable<ReturnType<WorkflowManager['membership']>>
const clear = 'Previous workflow memberships no longer apply. Use only the available Skill catalog.'
const maxLength = 4096

// Labels are user data, not markup or additional lines of instructions.
function label(name: string): string {
  return JSON.stringify(name).replace(/[<>&\u007f-\u009f\u2028-\u202e\u2066-\u2069]/g,
    c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'))
}

export function renderMembership(pin: Pin, registry: readonly SkillSummary[], visible: Set<string>): string {
  const candidates = new Map(pin.candidates.map(c => [c.name, c]))
  const owners = new Map(pin.skills.map(s => [s.name, s.source]))
  const groups = new Map<string, string[]>()
  for (const row of registry) {
    const candidate = candidates.get(row.name), owner = owners.get(row.name)
    if (!owner || !candidate || !visible.has(row.name) || !row.invocation.modelInvocable
      || row.provider !== PROVIDER_NAME || row.source !== candidate.source || !row.path
      || row.path !== candidate.path || row.description !== candidate.description) continue
    const names = groups.get(owner) ?? []
    names.push(row.name)
    groups.set(owner, names)
  }
  const header = '<active_workflows>\nThis replaces earlier workflow memberships. Workflow names identify collections. Call Skills by individual catalog names.'
  const footer = '\n</active_workflows>'
  const partial = '\nPartial index: further members or collections omitted.'
  const budget = maxLength - footer.length - partial.length
  let text = header
  for (const source of pin.sources) {
    const names = groups.get(source.id)
    if (!names?.length) continue
    let prefix = `\n${source.id === pin.primary ? 'Primary' : 'Additional'}: ${label(source.name)}\nSkills: `
    for (const name of names.sort()) {
      if (text.length + prefix.length + name.length > budget) return text + partial + footer
      text += prefix + name
      prefix = ', '
    }
  }
  return text === header ? '' : text + footer
}

// The SDK owns filtering (including per-preset exclusions). Its catalog source
// records exactly the names rendered; do not infer availability from disk.
export function visibleState(agent: Agent, pending: readonly UserMessage[]) {
  let visible: Set<string> | undefined, previous: string | undefined
  function observe(source: unknown, content: UserMessage['content']) {
    const meta = source as { kind?: string; entries?: unknown; incomplete?: boolean }
    if (!visible && meta?.kind === 'skill-catalog') {
      visible = new Set()
      if (!meta.incomplete && Array.isArray(meta.entries)) {
        for (const entry of meta.entries) if (typeof entry?.name === 'string') visible.add(entry.name)
      }
    }
    if (previous === undefined && meta?.kind === 'workflows-identity') {
      previous = content[0]?.type === 'text' ? content[0].text : ''
    }
  }
  for (let i = pending.length - 1; i >= 0; i--) observe(pending[i]!.source, pending[i]!.content)
  const { session } = agent
  const nodes = session.surface.nodes
  for (let i = nodes.length - 1; i >= 0 && (!visible || previous === undefined); i--) {
    const event = session.eventAt(nodes[i]!)
    if (event?.type === 'user/message') observe(event.data.source, event.data.content)
  }
  return { visible, previous }
}

async function membership(ctx: Context, manager: WorkflowManager, host: WorkflowHost, agent: Agent, signal: AbortSignal, visible: Set<string>) {
  const directories = ctx.get('workingDirectory')
  if (!directories || !visible.size) return ''
  const session = agent.session
  const remote = directories.host(session)
  const location = remote ? { cwd: remote.cwd, host: remote.id } : { cwd: await directories.ensure(agent, signal) }
  const result = await ctx.skills.snapshot({ ...location, scope: agent, signal })
  if (!result.complete) return ''
  const current = await host.scope(agent, signal)
  if (!current?.running || !current.sessionId || session !== agent.session) return ''
  const pin = manager.membership(agent.id, current.sessionId)
  return pin ? renderMembership(pin, result.skills, visible) : ''
}

export async function withWorkflowIdentity(ctx: Context, manager: WorkflowManager, host: WorkflowHost,
  agent: Agent, signal: AbortSignal, decision: Exclude<PreStepDecision, { kind: 'reject' }>): Promise<PreStepDecision> {
  const { visible, previous } = visibleState(agent, decision.messages)
  let text = ''
  try {
    if (visible) text = await membership(ctx, manager, host, agent, signal, visible)
  } catch {
    // Never block a native turn or continue to assert an unverified old map.
    signal.throwIfAborted()
  }
  signal.throwIfAborted()
  if (!text && previous) text = clear
  if (!text || text === previous) return decision
  const message = createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'workflows-identity', form: 'snapshot' } })
  return { ...decision, messages: [...decision.messages, message] }
}
