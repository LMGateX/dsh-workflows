import { isAgentLoopRequest } from '@deepseek-ai/dsh-llm'
import type { GenerateOptions, RequestMessage, ToolHistory, ToolSchema } from '@deepseek-ai/dsh-llm'
import { isCollaborationToolName } from './silent-ptc-sdk.js'
import { isOwnedCollaborationReplayMessage, stripPersonalContext, stripPtcSystemMessage, stripRuntimeContext } from './silent-replay.js'
import { projectDecisionSnapshotForCompaction } from './controls/consumption.js'

type InputProjection = Partial<Pick<GenerateOptions<string>, 'tools' | 'toolHistory' | 'messages'>>

const keepTool = (tool: ToolSchema): boolean => !isCollaborationToolName(tool.name)

function filterChanged<T>(values: readonly T[], keep: (value: T) => boolean): T[] | undefined {
  const first = values.findIndex(value => !keep(value))
  if (first < 0) return undefined
  return [...values.slice(0, first), ...values.slice(first + 1).filter(keep)]
}

function projectHistory(history: ToolHistory): ToolHistory | undefined {
  const tools = filterChanged(history.tools, keepTool)
  let changed = tools !== undefined
  const updates = history.updates.map(update => {
    const additions = filterChanged(update.additions, keepTool)
    if (additions === undefined) return update
    changed = true
    return { ...update, additions }
  })
  return changed ? { tools: tools ?? history.tools, updates } : undefined
}

function projectMessage(message: RequestMessage, personalOnly: boolean): RequestMessage | null {
  // Guidance is reconstructible from the current reference, never from a summary.
  if (message.role === 'user' && message.source !== undefined) {
    if (message.source.kind === 'workflows-skill-use' && message.source.form === 'snapshot'
      && Number.isSafeInteger(message.source.revision) && message.content.length === 1 && message.content[0]?.type === 'text') return null
    const kept = stripPersonalContext(message)
    if (kept === null) return null
    if (kept !== undefined && kept !== 'unsupported') message = { ...message, source: kept.source, content: kept.content }
  }
  if (personalOnly) {
    // Full mode keeps decision history and other business facts, but transient
    // candidate authorization is re-projected from its source after compaction.
    if (message.role !== 'user' || message.source?.kind !== 'workflows-controls' || message.source.form !== 'snapshot'
      || message.content.length !== 1 || !Array.isArray(message.source.sections) || message.source.sections.length !== 1) return message
    const part = message.content[0], section = message.source.sections[0]
    if (part?.type !== 'text' || section?.text !== part.text
      || (section.name !== 'collaboration-instrument' && section.name !== 'decision-instrument')) return message
    const text = projectDecisionSnapshotForCompaction(part.text)
    return text === undefined ? message : { ...message, content: [{ ...part, text }],
      source: { ...message.source, sections: [{ ...section, text }] } }
  }
  if (message.role === 'system' && message.source.kind === 'system-prompt') {
    const stripped = stripPtcSystemMessage(message)
    return stripped === undefined || stripped === 'unsupported' ? message : { ...message, content: stripped.content }
  }
  if (message.role === 'user' && message.source !== undefined) {
    if (isOwnedCollaborationReplayMessage(message)) return null
    const stripped = stripRuntimeContext(message)
    if (stripped === null) return null
    if (stripped !== undefined && stripped !== 'unsupported') {
      return { ...message, source: stripped.source, content: stripped.content }
    }
    return message
  }
  if (message.role !== 'developer') return message
  const content = filterChanged(message.content, block => (block.type !== 'tool-addition' && block.type !== 'tool-removal')
    || !isCollaborationToolName(block.toolName))
  // Keep even empty developer occurrences: the SDK checks historical update IDs
  // before projecting route-specific declarations, then drops empty content.
  return content === undefined ? message : { ...message, content }
}

/**
 * Request-only replacements for an exact DSH 0.2.3-alpha.2 auxiliary call.
 * The Host must first verify Session ownership and current silent policy. Only
 * apply replacements to the mutable one-shot envelope before calling next().
 * Ordinary loop requests and borrowed Session data are never changed.
 */
export function projectSilentCompactionInput(options: Readonly<GenerateOptions<string>>, personalOnly = false): InputProjection | null {
  if (options.purpose !== 'compaction' || Object.isFrozen(options)) return null
  // The producer owns purpose types. The SDK checks WeakSet identity only; a
  // string-parameterized auxiliary envelope is safe to check without importing
  // the compaction package or re-declaring its purpose.
  if (isAgentLoopRequest(options as GenerateOptions)) return null
  const tools = personalOnly || options.tools === undefined ? undefined : filterChanged(options.tools, keepTool)
  const toolHistory = personalOnly || options.toolHistory === undefined ? undefined : projectHistory(options.toolHistory)
  const projected = options.messages.map(message => projectMessage(message, personalOnly))
  const messages = projected.some((message, index) => message !== options.messages[index])
    ? projected.filter(message => message !== null) : undefined
  if (tools === undefined && toolHistory === undefined && messages === undefined) return null
  return {
    ...(tools === undefined ? {} : { tools }),
    ...(toolHistory === undefined ? {} : { toolHistory }),
    ...(messages === undefined ? {} : { messages }),
  }
}
