import { createHash } from 'node:crypto'
import type { CurrentHandle, DeliveryContext, Member } from './delivery-responsibility.js'
import type { InstrumentCurrentSnapshot } from './instruments.js'
import type { TicketLease } from './windows.js'
import type { RuntimeSnapshot } from './remote-contract.js'
import type { HostPorts } from '../host.js'
import type { NativeExecutionFact } from './native-executions.js'
import { ControlsError, revision } from './validation.js'

export interface DeliveryRuntimeFacts {
  readonly context: DeliveryContext
  /** Private lookup only. Session ids do not travel on responsibility rows. */
  readonly members: ReadonlyMap<string, string>
}

export interface DeliveryRuntimeCut {
  readonly instance: RuntimeSnapshot['instance']
  readonly ownerCreatedAt: number
  readonly coordinator: boolean
  readonly modelInboxAllowed: boolean
  /** Verified workspace opt-in for host holds only; no document mapping in effect. */
  readonly injectT?: boolean
  readonly actorRef: string
  readonly leadRef: string
  readonly proof: string
  facts(purpose?: 'mail'): Promise<DeliveryRuntimeFacts>
  /** A synchronous final fence, never a replacement for verify(). */
  current(): boolean
  verify(): Promise<void>
  commit<V>(write: () => Promise<V>): Promise<V>
}

export function deliveryMemberRef(instanceId: string, sessionId: string, createdAt: number): string {
  revision(createdAt, 'delivery member creation time')
  return createHash('sha256').update(JSON.stringify([instanceId, sessionId, createdAt])).digest('hex')
}

const handleKey = (row: Pick<CurrentHandle, 'workflowId' | 'localTicketId'>) => JSON.stringify([row.workflowId, row.localTicketId])

/** The window program sees all leases. Never use that collection as authority for a row. */
export function deliveryHandles(records: InstrumentCurrentSnapshot, leases: readonly TicketLease[]): CurrentHandle[] {
  const byHandle = new Map(leases.map(row => [handleKey(row), row]))
  return [...records.tickets, ...records.taskReferences].map(row => {
    const { workflowId, localTicketId } = row, lease = byHandle.get(handleKey(row))
    const marker = 'progress' in row.value ? row.value.progress : undefined
    return { workflowId, localTicketId, held: lease?.held ?? false, generation: lease?.held ? lease.generation : null,
      ...(lease && !lease.held ? { lastGeneration: lease.generation } : {}),
      ...(marker && { progress: { status: marker.status, recordedAt: marker.recordedAt,
        ...(marker.blocker && { blocker: marker.blocker }) } }),
    }
  })
}

/** The old native table has no creation identity. Never graft a pre-restart or
 * unpaired native row onto a reused id. Confirmed associations are separately
 * persisted by the delivery service, not rebuilt here from the latest 64 rows. */
export interface DeliveryStart {
  readonly createdAt: number
  readonly ownerCreatedAt: number
  readonly observedAt: number
  readonly runId: string
}

type Reader = Pick<DeliveryRuntimeCut, 'instance' | 'ownerCreatedAt' | 'leadRef' | 'actorRef' | 'coordinator'>

async function directory(ports: HostPorts, owner: string, signal: AbortSignal) {
  const rows = await ports.deliveryDirectory?.(owner, signal).catch(() => undefined)
  signal.throwIfAborted()
  return { rows, token: JSON.stringify([rows?.known ?? !!rows, rows]) }
}

export async function deliveryRoster(reader: Reader, ports: HostPorts, sessionId: string, signal: AbortSignal,
  executions: readonly NativeExecutionFact[], starts: ReadonlyMap<string, DeliveryStart>) {
  const { ownerSessionId: owner, instrumentInstanceId: key } = reader.instance
  const members = new Map<string, string>()
  const rows: Member[] = []
  const activity = (id: string) => ports.liveAgent(id)?.status === 'running'
  if (!reader.coordinator) {
    const running = activity(sessionId)
    members.set(sessionId, reader.actorRef)
    rows.push({ memberRef: reader.actorRef, name: 'self', running })
    return { members, rows, running: Number(running), known: false, recheck: async () => running === activity(sessionId) }
  }
  const { rows: roster, token } = await directory(ports, owner, signal)
  const native = await ports.nativeSubagentActivity(owner, signal).catch(() => undefined)
  signal.throwIfAborted()
  const nativeRows = new Map(executions.filter(row => row.instrumentInstanceId === key && row.parentSessionId === owner)
    .map(row => [row.sessionId, row]))
  let known = !!native?.known && !!roster && roster.known !== false
  rows.push({ memberRef: reader.leadRef, name: 'lead', running: activity(owner) })
  for (const { id, createdAt, name } of roster ?? []) {
    const session = ports.liveAgent(id)?.session, header = session?.header
    if (members.has(id) || id === owner) throw new ControlsError('association-conflict', 'ambiguous delivery candidate')
    if (session && (session.id !== id || header?.id !== id || header.origin !== 'subagent' || header.parentSession !== owner
      || header.createdAt !== createdAt)) { known = false; continue }
    const memberRef = deliveryMemberRef(key, id, createdAt)
    members.set(id, memberRef)
    const row: Member = { memberRef, name, running: activity(id) }
    const nativeRow = nativeRows.get(id), start = starts.get(id)
    if (nativeRow && start && nativeRow.runId === start.runId && start.createdAt === createdAt && start.ownerCreatedAt === reader.ownerCreatedAt) {
      row.runId = start.runId
      row.startedAt = start.observedAt
      if (nativeRow.state === 'ended' && nativeRow.endedAt !== null && nativeRow.outcome !== null) {
        row.endedAt = nativeRow.endedAt
        row.stopReason = nativeRow.outcome
      }
    }
    rows.push(row)
  }
  const recheck = async () => (await directory(ports, owner, signal)).token === token
  // Direct positives overlap the descendant counter: take a lower bound, never sum.
  const positives = rows.filter(row => row.memberRef !== reader.leadRef && row.running).length
  const running = Math.max(native?.running ?? 0, positives)
  return { members, rows, running, known: known && native?.running === running, recheck }
}
