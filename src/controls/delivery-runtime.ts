import { createHash } from 'node:crypto'
import type { RuntimeSnapshot } from './remote-contract.js'
import { revision } from './validation.js'

export interface DeliveryRuntimeCut {
  readonly instance: RuntimeSnapshot['instance']
  readonly ownerCreatedAt: number
  readonly coordinator: boolean
  readonly modelInboxAllowed: boolean
  readonly actorRef: string
  readonly leadRef: string
  readonly proof: string
  /** A synchronous final fence, never a replacement for verify(). */
  current(): boolean
  verify(): Promise<void>
  commit<V>(write: () => Promise<V>): Promise<V>
}

export function deliveryMemberRef(instanceId: string, sessionId: string, createdAt: number): string {
  revision(createdAt, 'delivery member creation time')
  return createHash('sha256').update(JSON.stringify([instanceId, sessionId, createdAt])).digest('hex')
}
