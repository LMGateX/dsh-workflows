import { createHash } from 'node:crypto'
import type { Message } from '@deepseek-ai/dsh-llm'
import type { Session, SessionLogOffset } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-tool-registry-ptc/types'
import type { InboxItem } from './delivery-inbox.js'

// A ToolResultMessage carries only a call id. Bind it to the actual invocation
// in the same Session. Do not retain tool text or trust a guessed tool name.
interface Call { callId: string; dispatches?: Set<string> }
interface Index {
  end: SessionLogOffset
  pending: Map<string, Call>
  results: Map<string, Call>
}
const indexes = new WeakMap<Session, Index>()
const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex')

export async function indexInboxResults(session: Session) {
  const index: Index = indexes.get(session) ?? { end: session.inheritedEventCount, pending: new Map(), results: new Map() }
  const end = session.seq
  if (index.end === end) return
  const events = await session.readEvents(index.end, end)
  if (session.seq !== end) throw new Error('view-changed')
  for (const event of events) {
    if (event.type === 'tool/call') {
      const { callId, name } = event.data
      if (name === 'workflows_inbox') index.pending.set(callId, { callId })
      else if (name === 'run_code') index.pending.set(callId, { callId, dispatches: new Set() })
      else index.pending.delete(callId)
    } else if (event.type === 'tool/ptc-dispatch') {
      const { name, parentCallId, rootCallId, content, isError } = event.data
      if (name === 'workflows_inbox' && !isError && parentCallId === rootCallId && content.length === 1 && content[0]?.type === 'text')
        index.pending.get(parentCallId)?.dispatches?.add(hash(content[0].text))
    } else if (event.type === 'tool/result') {
      const { message } = event.data
      const call = index.pending.get(message.toolCallId)
      index.pending.delete(message.toolCallId)
      if (!call || message.isError || call.dispatches?.size === 0) continue
      const dispatches = new Set<string>()
      for (const block of message.content) {
        if (block.type !== 'text') continue
        if (!call.dispatches) dispatches.add(hash(block.text))
        else for (const line of block.text.split('\n')) {
          const id = hash(line)
          if (call.dispatches.has(id)) dispatches.add(id)
        }
      }
      if (dispatches.size) index.results.set(message.id, { callId: call.callId, dispatches })
    }
  }
  index.end = end
  indexes.set(session, index)
}

// Cache only coordinates and fingerprints for unchanged, immutable nodes.
// A projection or a pruned replacement creates a different message object.
interface Row {
  itemId: string
  origin: string
  digest: string
  piece?: { cut: string; offset: number; bytes: number; totalBytes: number; complete: boolean; hash: string }
}
const parsed = new WeakMap<Message, { call: Call; rows: Row[] }>()
const origin = (row: InboxItem) => JSON.stringify([row.version, row.sender, row.kind, row.seq, row.messageId])

function rows(line: string): Row[] {
  try {
    const value = JSON.parse(line)
    const page = value?.action === 'update' ? value.refresh : value
    if (page?.schemaVersion !== 2 || page.representationVersion !== 2 || page.action !== 'list' || !Array.isArray(page.items)) return []
    const found: Row[] = []
    for (const row of page.items) {
      if (!row || typeof row.itemId !== 'string' || row.unavailable) continue
      const { itemId, chunk } = row
      if (!chunk && Array.isArray(row.blocks)) {
        found.push({ itemId, origin: origin(row), digest: hash(JSON.stringify(row.blocks)) })
      } else if (chunk && typeof chunk.text === 'string' && chunk.text.length) {
        const { startSeq, end, from } = page.coverage ?? {}
        const { offset, totalBytes, digest, complete, text } = chunk
        if (![startSeq, end, from, offset, totalBytes].every(Number.isSafeInteger)) continue
        const cut = JSON.stringify([startSeq, end, from, row.stateRevision])
        found.push({ itemId, origin: origin(row), digest, piece: { cut, offset, bytes: Buffer.byteLength(text), totalBytes, complete, hash: hash(text) } })
      }
    }
    return found
  } catch { return [] } // A pruned or partial representation does not attest the item.
}

function visibleRows(session: Session, message: Message): Row[] {
  if (message.role !== 'tool' || message.isError || message.source.callId !== message.toolCallId) return []
  const call = indexes.get(session)?.results.get(message.id)
  if (!call?.dispatches || call.callId !== message.toolCallId) return []
  const prior = parsed.get(message)
  if (prior?.call === call) return prior.rows
  // PTC may concatenate several inspections. Only an entire rendered JSON
  // line from this call's successful inner dispatch can attest a body.
  const { dispatches } = call
  const visible = message.content.flatMap(block => {
    if (block.type !== 'text') return []
    return block.text.split('\n').flatMap(line => dispatches.has(hash(line)) ? rows(line) : [])
  })
  if (Object.isFrozen(message)) parsed.set(message, { call, rows: visible })
  return visible
}

// One pass per actual request. Neither a previous attempt nor a cached result
// proves that the visible subsequence still covers the authorized original.
export function inboxResultWitness(session: Session, selected: Map<string, InboxItem>) {
  const bodies = new Map<string, { bytes: Buffer; digest: string }>()
  const next = new Map<string, { cut: string; offset: number }>()
  return (message: Message, seen: Map<string, Message>) => {
    for (const { itemId, origin: key, digest, piece } of visibleRows(session, message)) {
      const item = selected.get(itemId)
      if (!item?.blocks || origin(item) !== key) continue
      let body = bodies.get(itemId)
      if (!body) {
        const bytes = Buffer.from(JSON.stringify(item.blocks))
        body = { bytes, digest: hash(bytes) }
        bodies.set(itemId, body)
      }
      if (digest !== body.digest) continue
      if (piece) {
        const prior = next.get(itemId)
        const { cut, offset, bytes, totalBytes, complete } = piece
        if (offset && (prior?.cut !== cut || prior.offset !== offset)) continue
        const end = offset + bytes
        if (offset < 0 || totalBytes !== body.bytes.length || end > totalBytes || complete !== (end === totalBytes)
          || piece.hash !== hash(body.bytes.subarray(offset, end))) continue
        next.set(itemId, { cut, offset: end })
        if (!complete) continue
      }
      seen.set(itemId, message)
    }
  }
}
