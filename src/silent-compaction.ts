import { isAgentLoopRequest } from '@deepseek-ai/dsh-llm'
import { isDeliverySurfaceMessage } from './controls/delivery-surface.js'
import type { GenerateOptions, RequestMessage, ToolHistory, ToolSchema } from '@deepseek-ai/dsh-llm'
import { staleCollaborationTool, type DeclarationScope } from './silent-ptc-sdk.js'
import { isNativeStopNotice, isOwnedCollaborationReplayMessage, skillUseSnapshot, stripPersonalContext, stripPtcSystemMessage, stripRuntimeContext } from './silent-replay.js'

type InputProjection = Partial<Pick<GenerateOptions<string>, 'tools' | 'toolHistory' | 'messages'>>

function filterChanged<T>(values: readonly T[], keep: (value: T) => boolean): T[] | undefined {
  const first = values.findIndex(value => !keep(value))
  if (first < 0) return undefined
  return [...values.slice(0, first), ...values.slice(first + 1).filter(keep)]
}

function projectHistory(history: ToolHistory, keepTool: (tool: ToolSchema) => boolean): ToolHistory | undefined {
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

function projectMessage(message: RequestMessage, scope: DeclarationScope): RequestMessage | null {
  // Guidance is reconstructible from the current reference, never from a summary.
  if (message.role === 'user' && message.source !== undefined) {
    if (skillUseSnapshot(message) || isDeliverySurfaceMessage(message)) return null
    const kept = stripPersonalContext(message)
    if (kept === null) return null
    if (kept !== undefined && kept !== 'unsupported') message = { ...message, source: kept.source, content: kept.content }
  }
  // Owned snapshots and notices are reconstructed from current authority, not summaries.
  if (message.role === 'system' && message.source.kind === 'system-prompt') {
    const stripped = stripPtcSystemMessage(message, scope)
    return stripped === undefined || stripped === 'unsupported' ? message : { ...message, content: stripped.content }
  }
  if (message.role === 'user' && message.source !== undefined) {
    if (isOwnedCollaborationReplayMessage(message)) return scope !== 'silent' && isNativeStopNotice(message) ? message : null
    const stripped = stripRuntimeContext(message)
    if (stripped === null) return null
    if (stripped !== undefined && stripped !== 'unsupported') {
      return { ...message, source: stripped.source, content: stripped.content }
    }
    return message
  }
  if (message.role !== 'developer') return message
  const content = filterChanged(message.content, block => (block.type !== 'tool-addition' && block.type !== 'tool-removal')
    || !staleCollaborationTool(block.toolName, scope))
  // Keep even empty developer occurrences: the SDK checks historical update IDs
  // before projecting route-specific declarations, then drops empty content.
  return content === undefined ? message : { ...message, content }
}

/**
 * Request-only replacements for a verified auxiliary compaction call.
 * The Host must first verify Session ownership and current policy. Only
 * apply replacements to the mutable one-shot envelope before calling next().
 * Ordinary loop requests and borrowed Session data are never changed.
 */
export function projectSilentCompactionInput(options: Readonly<GenerateOptions<string>>, active: false | readonly string[] = false): InputProjection | null {
  if (options.purpose !== 'compaction' || Object.isFrozen(options)) return null
  // The producer owns purpose types. The SDK checks WeakSet identity only; a
  // string-parameterized auxiliary envelope is safe to check without importing
  // the compaction package or re-declaring its purpose.
  if (isAgentLoopRequest(options as GenerateOptions)) return null
  const scope: DeclarationScope = active ? { names: active, auxiliary: true } : 'silent'
  const keepTool = (tool: ToolSchema) => !staleCollaborationTool(tool.name, scope)
  const tools = options.tools === undefined ? undefined : filterChanged(options.tools, keepTool)
  const toolHistory = options.toolHistory === undefined ? undefined : projectHistory(options.toolHistory, keepTool)
  const projected = options.messages.map(message => projectMessage(message, scope))
  const messages = projected.some((message, index) => message !== options.messages[index])
    ? projected.filter(message => message !== null) : undefined
  if (tools === undefined && toolHistory === undefined && messages === undefined) return null
  return {
    ...(tools === undefined ? {} : { tools }),
    ...(toolHistory === undefined ? {} : { toolHistory }),
    ...(messages === undefined ? {} : { messages }),
  }
}
