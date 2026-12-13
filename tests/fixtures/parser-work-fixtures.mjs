import { createHash } from 'node:crypto'

export const instance = i => ({ instrumentInstanceId: 'instance-' + i, ownerSessionId: 'owner-' + i, controlWorkspaceId: 'synthetic-workspace' })
export const author = i => ({ kind: 'agent', principalId: 'owner-' + i, sessionId: 'owner-' + i })
export const body = i => String(i).repeat(3) + '-' + 'x'.repeat(640)

export function windowTickets(i, count) {
  const tickets = Array.from({ length: count }, (_, j) => ({ workflowId: 'flow', localTicketId: 'ticket-' + j, generation: 1, held: true }))
  return { schemaVersion: 1, ...instance(i), revision: count,
    knowledge: { runtimeId: null, known: false, reason: 'runtime-not-reconciled' }, tickets, executions: [],
    operations: tickets.map((row, j) => {
      const operationId = 'reserve-' + j
      return { operationId, kind: 'ticket', caller: JSON.stringify(['owner-' + i, 'owner-' + i]),
        fingerprint: JSON.stringify({ operationId, workflowId: row.workflowId, localTicketId: row.localTicketId, action: 'reserve' }),
        runtimeId: null, revision: j + 1, generation: 1, leaseId: null, ignored: false }
    }),
  }
}

const sha256 = value => createHash('sha256').update(JSON.stringify(value)).digest('hex')
export function windowCheckpoint(count) {
  const { knowledge, tickets, executions, operations, revision, ...base } = windowTickets(0, count)
  const checkpointState = { knowledge, tickets, executions, reservationOrigins: [] }
  const dedup = operations.map(({ fingerprint, ...operation }, i) => ({
    ...operation, digest: sha256([operation.kind, operation.caller, JSON.parse(fingerprint)]),
    target: { kind: 'ticket', workflowId: tickets[i].workflowId, localTicketId: tickets[i].localTicketId },
  }))
  return { ...base, schemaVersion: 2, revision: revision + 1, knowledge, tickets, executions, operations: [],
    checkpoint: { throughRevision: revision, ...checkpointState, stateDigest: sha256(checkpointState) },
    dedup, retainedOperations: operations, historyActions: [{
      operationId: 'compact', kind: 'compact', caller: operations[0].caller, runtimeId: 'runtime', digest: sha256(['compact']),
      revision: revision + 1, compactedThroughRevision: revision, purgedOperationIds: [],
    }],
  }
}

export function runtimeBindings(count) {
  return { schemaVersion: 1, revision: 1,
    assignments: Array.from({ length: count }, (_, i) => ({
      sessionId: 'session-' + i, parentSessionId: 'owner-' + i % 32, instrumentInstanceId: 'instance-' + i % 32,
      workflowId: 'flow', ticketIds: ['ticket-' + i],
    })),
    bindings: Array.from({ length: count }, (_, i) => ({
      sessionId: 'session-' + i, parentSessionId: 'owner-' + i % 32, instrumentInstanceId: 'instance-' + i % 32,
      executionId: 'execution-' + i, generation: 1, leaseId: 'lease-' + i, runtimeId: 'runtime', released: true,
    })),
    notifications: [], nativeExecutions: [],
  }
}

export function historyRows(count, { contexts = false, purged = false } = {}) {
  const rows = Array.from({ length: count }, (_, j) => ({
    historyId: 'h:' + (j + 1), sequence: j + 1, capturedAt: 1, kind: 'decision',
    recordId: 'decision-' + (contexts || purged ? j : j % 32), recordKey: 'decision-' + j % 32, version: j + 1,
    snapshot: purged ? null : { question: body(j), pending: true },
    source: purged ? null : { kind: 'authored', domain: 'instruments', author: author(0), recordedAt: 1, coverage: 'recorded-history' },
    sourceDomain: 'instruments', purged,
  }))
  return { schemaVersion: 1, ...instance(0), revision: 1, rows, actions: [],
    contexts: contexts ? rows.map(({ kind, recordId }) => ({ kind, recordId, included: true })) : [],
    suppression: purged ? rows.map(({ kind, recordId, version, sourceDomain }) => ({ kind, recordId, sourceDomain, throughVersion: version })) : [],
  }
}
