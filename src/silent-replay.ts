import { createMessage, createUserMessage } from '@deepseek-ai/dsh-llm'
import type { ContextSnapshotSection, Message, SystemMessage, SystemPromptSectionState, UserMessage } from '@deepseek-ai/dsh-llm'
import type { Session, SessionEventInput, SessionSeq } from '@deepseek-ai/dsh-session'
import { staleCollaborationTool, stripSilentPtcSdk, type ReplayScope, type DeclarationScope } from './silent-ptc-sdk.js'

export function hasCollaborationToolHistory(session: Session, scope: ReplayScope = 'silent'): boolean {
  const { tools, updates } = session.toolHistory()
  const stale = ({ name }: { name: string }) => staleCollaborationTool(name, scope)
  return tools.some(stale) || updates.some(update => update.additions.some(stale))
}

/** True only for a standalone generated collaboration message, never an ordinary chat mention. */
export function isOwnedCollaborationReplayMessage(message: Message): boolean {
  if (message.role !== 'user' || message.content.length !== 1 || message.content[0]?.type !== 'text') return false
  const expected = standaloneKind(message.source.kind)
  return expected !== undefined && sourceFields(message.source).form === expected
}

/** Native outcomes are still delivered in ordinary mode; retired notices are not. */
export function isNativeStopNotice(message: Message): boolean {
  return message.role === 'user' && message.source.kind === 'workflows-controls-notification'
    && message.source.form === 'notice' && typeof message.source.notificationId === 'string'
    && message.source.notificationId.startsWith('native-stop:') && message.content.length === 1 && message.content[0]?.type === 'text'
}

function standaloneKind(kind: string): 'snapshot' | 'notice' | undefined {
  switch (kind) {
    case 'workflows-controls': return 'snapshot'
    case 'workflows-controls-notification':
    case 'workflows-controls-supervision': return 'notice'
    default: return undefined
  }
}

// MessageSource is extensible; the current package's type graph need not declare
// every historical producer, nor do types certify shapes loaded from a log.
function sourceFields(source: Message['source']): { readonly kind: string; readonly form?: unknown; readonly sections?: unknown } {
  return source
}

export const SKILL_USE_SECTION = 'workflows-skill-use'
export type SkillSource = { kind: typeof SKILL_USE_SECTION } & (
  { form: 'snapshot'; revision: number } | { form: 'uses'; formatVersion: 1; revision: number }
  | { form: 'method'; formatVersion: 1; methodKey: string }
  | ({ formatVersion: 2; scope: string } & (
    { form: 'method'; methodKey: string; useId: string }
    | { form: 'uses'; revision: number; eventKey: string; useIds: string[] })))
declare module '@deepseek-ai/dsh-llm/types' {
  interface MessageSourceMap { 'workflows-skill-use': SkillSource }
}

// Recognize only complete, versioned standalone messages. Legacy snapshots
// may be withdrawn, never reused as evidence of a current method.
export function skillUseSnapshot({ source, content }: UserMessage) {
  if (source.kind !== SKILL_USE_SECTION || content.length !== 1 || content[0]?.type !== 'text') return
  const text = content[0].text
  if (source.form !== 'snapshot' && source.formatVersion === 2) {
    const token = (s: unknown) => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s)
    const reference = (s: unknown) => typeof s === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(s)
    if (!token(source.scope)) return
    if (source.form === 'method' && token(source.methodKey) && reference(source.useId))
      return { key: source.methodKey, text, revision: 0, source }
    if (source.form === 'uses' && token(source.eventKey) && Number.isSafeInteger(source.revision) && source.revision > 0
      && Array.isArray(source.useIds) && source.useIds.every(reference))
      return { key: 'event:' + source.eventKey, text, revision: source.revision, source }
    return
  }
  if (source.form === 'method') {
    if (source.formatVersion === 1 && typeof source.methodKey === 'string' && /^[a-f0-9]{64}$/.test(source.methodKey))
      return { key: source.methodKey, text, revision: 0 }
    return
  }
  if (source.form !== 'snapshot' && !(source.form === 'uses' && source.formatVersion === 1)) return
  if (!Number.isSafeInteger(source.revision) || source.revision < 1) return
  return { key: source.form === 'uses' ? 'uses' : 'legacy', revision: source.revision, text }
}

const RUNTIME_CONTEXT_SECTION = 'workflows-controls'
const TEAM_ROLE_SECTION = 'workflows-team-role'
export const PERSONAL_ROLE_SECTION = 'workflows-personal-role'
export const ROLE_EVENT_SECTION = 'workflows-role-event'
const RUNTIME_CONTEXT_INTROS = [
  'The following information describes your current session:',
  'The following information describes your current session. It replaces earlier versions of this context, including any retained in conversation summaries.',
]

function isContextSection(value: unknown): value is ContextSnapshotSection {
  return value !== null && typeof value === 'object' && 'name' in value && typeof value.name === 'string'
    && 'text' in value && typeof value.text === 'string'
}

function runtimeContextText(intro: string, sections: readonly ContextSnapshotSection[]): string {
  const body = sections.map(section => section.text).join('\n\n')
    .replace(/<\/system-reminder\s*>/gi, tag => `<\\${tag.slice(1)}`)
  return `<system-reminder>\n${intro}\n\n${body}\n</system-reminder>`
}

export function stripRuntimeContext(message: UserMessage) {
  return filterRuntimeContext(message, section => section.name !== TEAM_ROLE_SECTION && section.name !== RUNTIME_CONTEXT_SECTION)
}

export function hasRoleEvent(message: UserMessage): boolean {
  const { kind, form, sections } = sourceFields(message.source)
  return kind === 'runtime-context' && form === 'snapshot' && Array.isArray(sections)
    && sections.some(section => isContextSection(section) && section.name === ROLE_EVENT_SECTION)
}

export function stripPersonalContext(message: UserMessage, current = '') {
  // Event guidance belongs to one admitted batch, never a later step or summary.
  return filterRuntimeContext(message, section => section.name !== ROLE_EVENT_SECTION
    && (section.name !== PERSONAL_ROLE_SECTION || current !== '' && section.text === current))
}

function filterRuntimeContext(message: UserMessage, keep: (section: ContextSnapshotSection) => boolean): UserMessage | null | 'unsupported' | undefined {
  const { kind, form, sections } = sourceFields(message.source)
  if (kind !== 'runtime-context') return undefined
  if (form !== 'snapshot' || !Array.isArray(sections) || !sections.every(isContextSection)) return 'unsupported'
  const kept = sections.filter(keep)
  if (kept.length === sections.length) return undefined
  const [content] = message.content
  if (message.content.length !== 1 || content?.type !== 'text') return 'unsupported'
  const intro = RUNTIME_CONTEXT_INTROS.find(candidate => runtimeContextText(candidate, sections) === content.text)
  if (intro === undefined) return 'unsupported'
  if (kept.length === 0) return null
  // The loop's runtime-context registration is not exported in this SDK type graph.
  // The producer, snapshot form and complete ordered sections were verified above.
  const source: unknown = { ...message.source, sections: kept }
  return createUserMessage({ source: source as Message['source'], content: [{ type: 'text', text: runtimeContextText(intro, kept) }] })
}

function isStructuredSystemSection(value: unknown): value is SystemPromptSectionState {
  if (value === null || typeof value !== 'object' || !('name' in value) || typeof value.name !== 'string'
    || !('state' in value)) return false
  if ('noticeIndex' in value && (!Array.isArray(value.noticeIndex) || !value.noticeIndex.every(Number.isInteger))) return false
  return value.state === 'retired' || value.state === 'active'
    && 'contentIndex' in value && Number.isInteger(value.contentIndex)
}

export function stripPtcSystemMessage(message: SystemMessage, scope: DeclarationScope = 'silent'): SystemMessage | 'unsupported' | undefined {
  const sections: readonly unknown[] | undefined = message.source.sections
  if (!Array.isArray(sections) || !sections.some(section => section !== null && typeof section === 'object'
    && 'name' in section && section.name === 'tools:sdk')) return undefined
  if (!sections.every(isStructuredSystemSection)) return 'unsupported'
  const matches = sections.filter(section => section.name === 'tools:sdk' && section.state === 'active')
  if (matches.length === 0) return undefined
  if (matches.length !== 1) return 'unsupported'
  const [target] = matches
  if (target?.state !== 'active') return 'unsupported'
  const index = target.contentIndex
  if (!Number.isInteger(index) || index < 0 || sections.some(section => section.noticeIndex?.includes(index)
    || (section !== target && section.state === 'active' && section.contentIndex === index))) return 'unsupported'
  const original = message.content[index]
  if (original?.type !== 'text') return 'unsupported'
  const stripped = stripSilentPtcSdk(original.text, scope)
  if (stripped.status === 'unsupported') return 'unsupported'
  if (stripped.status !== 'stripped') return undefined
  const content = message.content.map((block, i) => i === index ? { ...original, text: stripped.text } : block)
  // The SystemPrompt admission fold consumes events in append order, not
  // surface order. Replaying the original reset/delta would undo later native
  // admissions. Empty named contributions are its no-op; the original source
  // metadata and all other blocks remain retained in the raw event.
  return createMessage({ role: 'system', content, source: { kind: 'system-prompt', sections: [] } })
}

interface Position { readonly turn: number; readonly step: number }
export type CollaborationReplayGap = 'standalone-format' | 'runtime-context-format' | 'ptc-sdk-format' | 'missing-system-head'
export interface CollaborationReplayResult {
  readonly startsRequestSeries: boolean
  readonly unsupported: readonly CollaborationReplayGap[]
}

function shadow(seq: SessionSeq) {
  return { surfaceOp: { op: 'replace' as const, startSeq: seq, endSeq: seq }, sourceEventSeqs: [seq] }
}

/**
 * Reconcile the current model surface only. The original events and every prior
 * request boundary remain intact. An empty native system node shadows exactly
 * one historical node and contributes no model message, text, or tool change.
 */
export function stripOwnedCollaborationReplay(
  session: Session, position: Position, scope: ReplayScope = 'silent',
): CollaborationReplayResult {
  return reconcileReplay(session, position, scope, '')
}

export function stripPersonalReplay(session: Session, position: Position, current: string) {
  return reconcileReplay(session, position, undefined, current)
}

function reconcileReplay(session: Session, position: Position, scope: ReplayScope | undefined, role: string): CollaborationReplayResult {
  const roleOnly = scope === undefined
  const writes: SessionEventInput[] = []
  const unsupported = new Set<CollaborationReplayGap>()
  let systemHead = false
  const nodes = session.surface.nodes
  for (const seq of nodes) {
    // Active mode changes only withdraw the previous surface, never the newly admitted step.
    if (typeof scope === 'object' && !scope.prior.has(seq)) continue
    // Exact-version compatibility: Session has no non-deprecated synchronous
    // event reader for its own positional surface. Do not scan the raw log.
    const event = session.eventAt(seq)
    if (seq === nodes[0]) systemHead = event?.type === 'system/message'
    if (event?.type !== 'system/message' && event?.type !== 'user/message') continue
    // Other producers may already have projected this node (e.g. redacted a
    // different block). A replacement must preserve the current view, not
    // resurrect raw text just because an older event still stores it.
    const message = session.deriveEventMessage(event)
    if (event.type === 'system/message' && message?.role === 'system') {
      if (scope === undefined) continue
      const replacement = stripPtcSystemMessage(message, scope)
      if (replacement === 'unsupported') unsupported.add('ptc-sdk-format')
      else if (replacement !== undefined) writes.push(['system/message', { ...position, message: replacement }, shadow(seq)])
      continue
    }
    if (event.type !== 'user/message' || message?.role !== 'user') continue
    if (typeof scope === 'object' && scope.passive && isNativeStopNotice(message)) continue
    const standalone = !roleOnly && isOwnedCollaborationReplayMessage(message)
    if (!roleOnly && !standalone && standaloneKind(message.source.kind) !== undefined) {
      unsupported.add('standalone-format')
      continue
    }
    const replacement = scope === undefined ? stripPersonalContext(message, role)
      : standalone ? null : stripRuntimeContext(message)
    if (replacement === 'unsupported') {
      unsupported.add('runtime-context-format')
    } else if (replacement === null && !systemHead) {
      // V4 forbids introducing a system node on a legacy user-first surface.
      unsupported.add('missing-system-head')
    } else if (replacement === null) {
      writes.push(['system/message', { ...position, message: createMessage({
        role: 'system', content: [], source: { kind: 'system-prompt', sections: [] },
      }) }, shadow(seq)])
    } else if (replacement !== undefined) {
      writes.push(['user/message', replacement, shadow(seq)])
    }
  }
  if (writes.length > 0) session.append(writes)
  return { startsRequestSeries: writes.length > 0 || scope !== undefined && hasCollaborationToolHistory(session, scope), unsupported: [...unsupported] }
}
