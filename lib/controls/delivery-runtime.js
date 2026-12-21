import { createHash } from 'node:crypto';
import { ControlsError, revision } from './validation.js';
export function deliveryMemberRef(instanceId, sessionId, createdAt) {
    revision(createdAt, 'delivery member creation time');
    return createHash('sha256').update(JSON.stringify([instanceId, sessionId, createdAt])).digest('hex');
}
const handleKey = (row) => JSON.stringify([row.workflowId, row.localTicketId]);
/** The window program sees all leases. Never use that collection as authority for a row. */
export function deliveryHandles(records, leases) {
    const byHandle = new Map(leases.map(row => [handleKey(row), row]));
    return [...records.tickets, ...records.taskReferences].map(row => {
        const { workflowId, localTicketId } = row, lease = byHandle.get(handleKey(row));
        const marker = 'progress' in row.value ? row.value.progress : undefined;
        return { workflowId, localTicketId, held: lease?.held ?? false, generation: lease?.held ? lease.generation : null,
            ...(lease && !lease.held ? { lastGeneration: lease.generation } : {}),
            ...(marker && { progress: { status: marker.status, recordedAt: marker.recordedAt,
                    ...(marker.blocker && { blocker: marker.blocker }) } }),
        };
    });
}
async function directory(ports, owner, signal) {
    const rows = await ports.deliveryDirectory?.(owner, signal).catch(() => undefined);
    signal.throwIfAborted();
    return { rows, token: JSON.stringify([rows?.known ?? !!rows, rows]) };
}
export async function deliveryRoster(reader, ports, sessionId, signal, executions, starts) {
    const { ownerSessionId: owner, instrumentInstanceId: key } = reader.instance;
    const members = new Map();
    const rows = [];
    const activity = (id) => ports.liveAgent(id)?.status === 'running';
    if (!reader.coordinator) {
        const running = activity(sessionId);
        members.set(sessionId, reader.actorRef);
        rows.push({ memberRef: reader.actorRef, name: 'self', running });
        return { members, rows, running: Number(running), known: false, recheck: async () => running === activity(sessionId) };
    }
    const { rows: roster, token } = await directory(ports, owner, signal);
    const native = await ports.nativeSubagentActivity(owner, signal).catch(() => undefined);
    signal.throwIfAborted();
    const nativeRows = new Map(executions.filter(row => row.instrumentInstanceId === key && row.parentSessionId === owner)
        .map(row => [row.sessionId, row]));
    let known = !!native?.known && !!roster && roster.known !== false;
    rows.push({ memberRef: reader.leadRef, name: 'lead', running: activity(owner) });
    for (const { id, createdAt, name } of roster ?? []) {
        const session = ports.liveAgent(id)?.session, header = session?.header;
        if (members.has(id) || id === owner)
            throw new ControlsError('association-conflict', 'ambiguous delivery candidate');
        if (session && (session.id !== id || header?.id !== id || header.origin !== 'subagent' || header.parentSession !== owner
            || header.createdAt !== createdAt)) {
            known = false;
            continue;
        }
        const memberRef = deliveryMemberRef(key, id, createdAt);
        members.set(id, memberRef);
        const row = { memberRef, name, running: activity(id) };
        const nativeRow = nativeRows.get(id), start = starts.get(id);
        if (nativeRow && start && nativeRow.runId === start.runId && start.createdAt === createdAt && start.ownerCreatedAt === reader.ownerCreatedAt) {
            row.runId = start.runId;
            row.startedAt = start.observedAt;
            if (nativeRow.state === 'ended' && nativeRow.endedAt !== null && nativeRow.outcome !== null) {
                row.endedAt = nativeRow.endedAt;
                row.stopReason = nativeRow.outcome;
            }
        }
        rows.push(row);
    }
    const recheck = async () => (await directory(ports, owner, signal)).token === token;
    // Direct positives overlap the descendant counter: take a lower bound, never sum.
    const positives = rows.filter(row => row.memberRef !== reader.leadRef && row.running).length;
    const running = Math.max(native?.running ?? 0, positives);
    return { members, rows, running, known: known && native?.running === running, recheck };
}
