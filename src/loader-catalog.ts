// Adapted from @deepseek-ai/dsh-tool-skill 0.3.0-rc.4 (MIT). See THIRD_PARTY_NOTICES.md.
import type { Agent, PreStepDecision } from '@deepseek-ai/dsh-agent'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { SessionSeq, type UserMessage } from '@deepseek-ai/dsh-session'
import { escapeText, type SkillSummary } from '@deepseek-ai/dsh-skill'

export interface SkillCatalogSource {
  readonly kind: 'skill-catalog'
  readonly form: 'catalog'
  /** Marks a replacement catalog rather than this session's first publication. */
  readonly update?: true
  /** Some discovery failed; entries contain only skills found in this observation. Absence means complete. */
  readonly incomplete?: true
  /** Exactly the entries this message published, in catalog order. */
  readonly entries: readonly { readonly name: string; readonly description: string }[]
}

declare module '@deepseek-ai/dsh-llm/types' {
  interface MessageSourceMap {
    'skill-catalog': SkillCatalogSource
  }
}

type Entries = SkillCatalogSource['entries']

const marker = '[mode=persistent]'
export function requiresPersistent(description: string) {
  return description.trim().startsWith(marker + ' ')
}

// Recognize before whitespace normalization or clipping. Keep an exact marker
// even at the minimum configured length; a tab or newline is not its delimiter.
function descriptionFor(value: string, max: number, enabled: boolean) {
  const raw = value.trim()
  if (requiresPersistent(raw)) {
    const body = raw.slice(marker.length).trimStart()
    if (!enabled) return catalogDescription(body, max)
    return catalogDescription(raw, Math.max(max, marker.length + 4))
  }
  return catalogDescription(raw.startsWith(marker) ? `“${marker}”${raw.slice(marker.length)}` : raw, max)
}

export function withCatalog(agent: Agent, decision: Exclude<PreStepDecision, { kind: 'reject' }>,
  skills: SkillSummary[], incomplete: boolean, max: number, enabled: boolean): PreStepDecision {
  const entries = skills.map(({ name, description }) => ({ name, description: descriptionFor(description, max, enabled) }))
  // Stock rc.4 only compares entries and completeness on resume. Make the
  // loader annotation an actual visible line of the last entry, outside the
  // clipped provider prose. Stock normalization never emits a newline, so a
  // rollback republishes stock guidance even when no provider changed.
  const last = entries.at(-1)
  if (enabled && last) last.description += '\nLoader: Workflows (normal / persistent).'
  const { visible, published } = catalogHistory(agent)
  const pending = decision.messages.filter(m => m.source.kind === 'skill-catalog')
  const messages = pending.length ? decision.messages.filter(m => m.source.kind !== 'skill-catalog') : decision.messages
  if (!published && !entries.length && !incomplete || (visible && visible.incomplete === incomplete
    && visible.entries.length === entries.length && entries.every(({ name, description }, i) =>
      name === visible.entries[i]!.name && description === visible.entries[i]!.description))) {
    return messages === decision.messages ? decision : { ...decision, messages }
  }
  const catalog = renderCatalog(entries, incomplete, published, enabled && entries.length > 0)
  return { ...decision, messages: [...messages, catalog] }
}

function renderCatalog(entries: Entries, incomplete: boolean, update: boolean, enabled: boolean): UserMessage {
  const intro = update
    ? (incomplete ? 'Skill discovery is incomplete.' : 'The available skill catalog changed.')
      + ' This catalog replaces all earlier Skill lists and loading instructions.'
    : entries.length ? 'A skill is a reusable set of task-specific instructions. The following skills are available in this session:'
      : 'No skills could be confirmed in this discovery attempt.'
  const guidance = enabled
    ? 'Use the current catalog. For a named or clearly matching Skill, obtain its complete instructions by exact name before acting. '
      + '`[mode=persistent]` means you MUST load with `mode="persistent"` if missing. Reuse a complete active method without reloading only when the effective workflow allows it. '
      + 'Honor mandatory calls. Apply each required check to current facts; never reuse a past decision.'
    : entries.length
      ? 'For a named or clearly matching Skill, call the `skill` tool by exact name before acting. Follow the full instructions, not the summary.'
      : 'Do not use names from earlier catalogs. Wait for an updated catalog before calling the `skill` tool.'
  return createUserMessage({
    content: [{ type: 'text', text: [
      '<system-reminder>', intro, '', '<available_skills>',
      ...entries.map(entry => '- `' + entry.name + '`: ' + escapeText(entry.description)),
      '</available_skills>', '',
      ...incomplete ? [incompleteCatalogNotice(), ''] : [],
      guidance,
      'Follow a complete direct user invocation (<skill_content>) without another ordinary read.',
      '</system-reminder>',
    ].join('\n') }],
    source: { kind: 'skill-catalog', form: 'catalog', entries, ...update && { update: true }, ...incomplete && { incomplete: true } },
  })
}

function incompleteCatalogNotice(): string {
  return 'Some skills could not be checked. Only confirmed skills are listed; a lower-priority definition of the same name may be selected when a preferred source is unavailable. Discovery will be retried on the next request.'
}

// Persisted/forked message sources are not validated by kind. Ignore malformed records.
function readCatalogEntries(source: unknown): SkillCatalogSource['entries'] | undefined {
  const entries = (source as { entries?: unknown }).entries
  if (!Array.isArray(entries)) return undefined
  const readable: { name: string; description: string }[] = []
  for (const entry of entries as readonly unknown[]) {
    if (typeof entry !== 'object' || entry === null) return undefined
    const { name, description } = entry as { name?: unknown; description?: unknown }
    if (typeof name !== 'string' || name === '' || typeof description !== 'string') return undefined
    readable.push({ name, description })
  }
  return readable
}

function catalogHistory({ session }: Agent) {
  const nodes = new Set(session.surface.nodes)
  let published = false
  for (let i = session.seq - 1; i >= 0; i--) {
    const event = session.eventAt(SessionSeq(i))
    if (event?.type !== 'user/message' || event.data.source.kind !== 'skill-catalog') continue
    const entries = readCatalogEntries(event.data.source)
    if (!entries) continue
    published = true
    if (nodes.has(event.seq)) return { published, visible: { entries, incomplete: event.data.source.incomplete === true } }
  }
  return { published }
}

function catalogDescription(value: string, maxLength: number): string {
  const normalized = value.replaceAll(/\s+/g, ' ').trim()
  return normalized.length <= maxLength ? normalized : `${normalized.slice(0, maxLength - 3)}...`
}

const SKILL_GESTURE = /(^|\s)\/([a-z0-9]+(?:-[a-z0-9]+)*)(?=\s|$)/g

/**
 * `/name` gesture tokens from the claimed user messages, deduplicated in
 * first-seen order. Every text block of direct user input is scanned; no
 * other source can forge a gesture.
 * @param messages - the step's claimed batch.
 * @returns candidate skill names, unvalidated against the registry.
 */
export function invokedSkillNames(messages: readonly UserMessage[]): string[] {
  const names: string[] = []
  for (const message of messages) {
    if ((message.source as { kind?: unknown }).kind !== 'user') continue
    for (const block of message.content) {
      if (block.type !== 'text') continue
      for (const match of block.text.matchAll(SKILL_GESTURE)) {
        const name = match[2]
        if (name !== undefined && !names.includes(name)) names.push(name)
      }
    }
  }
  return names
}
