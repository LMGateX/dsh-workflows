import { view } from './delivery-inbox.js';
import { digest, groupRef, natural, record, resolve, senderKey } from './delivery-inbox-source.js';
import { createModelOutput, jsonBytes, MODEL_READ_LIMIT, MODEL_RECEIPT_LIMIT } from './model-output.js';
import { freezeBatch, key, only, progressAt, summary, text, threshold, token } from './delivery-archive-state.js';
export { validateArchive, parseArchiveReceipt, archiveRevisions } from './delivery-archive-state.js';
function scopeOf(source) {
    if (!source.archiveScope)
        throw new Error('invalid-reference');
    return digest([source.identity, source.archiveScope]);
}
function selection(raw, source, items) {
    if (!record(raw) || !only(raw, 'groupIds', 'versions', 'through', 'fromTime', 'toTime', 'batchId', 'kind')
        || 'kind' in raw && raw.kind !== 'agent-message' && raw.kind !== 'subagent-settled'
        || 'through' in raw && !natural(raw.through) || 'fromTime' in raw && !natural(raw.fromTime)
        || 'toTime' in raw && !natural(raw.toTime) || 'batchId' in raw && !token(raw.batchId)
        || 'groupIds' in raw && (!Array.isArray(raw.groupIds) || !raw.groupIds.length || !raw.groupIds.every(token))
        || 'versions' in raw && (!Array.isArray(raw.versions) || !raw.versions.length || !raw.versions.every(v => record(v) && only(v, 'itemId', 'version') && token(v.itemId) && token(v.version))))
        throw new Error('invalid-request');
    const { kind, through, fromTime, toTime, versions, groupIds } = raw;
    if (fromTime !== undefined && toTime !== undefined && fromTime > toTime)
        throw new Error('invalid-request');
    const chosen = versions && new Set(versions.map(key));
    const groups = groupIds && new Set(groupIds);
    if (chosen && chosen.size !== versions?.length || groups && groups.size !== groupIds?.length)
        throw new Error('invalid-request');
    const matches = items.filter(i => (!chosen || chosen.has(key(i))) && (!groups || groups.has(groupRef(source, i))));
    if (chosen && matches.length !== chosen.size || groups && new Set(matches.map(i => groupRef(source, i))).size !== groups.size)
        throw new Error('invalid-reference');
    return matches.filter(i => {
        const at = i.enqueuedAt ?? i.receivedAt;
        return (!kind || i.kind === kind) && (through === undefined || (i.arrivalSeq ?? i.seq) <= through)
            && (fromTime === undefined || at !== undefined && at >= fromTime)
            && (toTime === undefined || at !== undefined && at <= toTime);
    });
}
function activeSenders(state, items) {
    const busy = new Set(items.filter(i => i.state === 'current').map(senderKey));
    if (state.focus)
        busy.add(state.focus);
    return busy;
}
function automaticBlock(item, busy) {
    if (item.stateRevision !== 0 || item.archived)
        return 'retained';
    if (item.kind !== 'agent-message' || item.responsibilities?.length)
        return 'ineligible';
    if (busy.has(senderKey(item)))
        return 'focused';
}
async function protection(source, item) {
    if (item.state !== 'pending')
        return item.state;
    if (item.stateRevision >= Number.MAX_SAFE_INTEGER - 1)
        return 'revision-limit';
    if (item.delivery === 'uncertain' || !natural(item.senderCreatedAt))
        return 'uncertain';
    if (item.returnRef || item.basisRef)
        return 'return';
    if (item.kind === 'subagent-settled' && item.stopReason !== 'completed')
        return 'abnormal';
    if (!(await resolve(source, item)).blocks)
        return 'unavailable';
}
const receipt = { schemaVersion: 2, representationVersion: 2, kind: 'receipt' };
/** Only modify the caller's private CAS draft. The service owns operation replay. */
export async function archiveWrite(state, source, raw) {
    if (!record(raw) || !text(raw.operationId))
        throw new Error('invalid-request');
    const { operationId, action, mode, reason } = raw;
    const scope = scopeOf(source);
    const archive = state.archive ?? { batches: [] };
    const authorized = !source.closed && source.archiveAuthority === source.archiveScope;
    if (action === 'archiveAuto') {
        if (!only(raw, 'action', 'operationId', 'enabled') || typeof raw.enabled !== 'boolean')
            throw new Error('invalid-request');
        if (raw.enabled) {
            if (!authorized)
                throw new Error('invalid-reference');
            const { items, gap, newer } = await view(state, source);
            if (gap || newer)
                throw new Error('source-unavailable');
            const marks = latest(archive), busy = activeSenders(state, items);
            let eligible = false;
            for (const item of items) {
                const mark = marks.get(key(item));
                if (mark?.batch.mode !== 'allow' || mark.batch.scope !== scope || automaticBlock(item, busy))
                    continue;
                if (!await protection(source, item)) {
                    eligible = true;
                    break;
                }
            }
            if (!eligible)
                throw new Error('invalid-reference');
            archive.enabledFor = scope;
        }
        else
            delete archive.enabledFor;
        state.archive = archive;
        return { ...receipt, operationId, action, enabled: raw.enabled, scope };
    }
    if (action === 'archiveCommit') {
        if (!only(raw, 'action', 'operationId', 'batchId') || !token(raw.batchId))
            throw new Error('invalid-request');
        const batch = archive.batches.find(b => b.scope === scope && b.batchId === raw.batchId);
        if (!batch || batch.mode === 'auto' || source.end < batch.end || batch.mode === 'allow' && !authorized)
            throw new Error('invalid-reference');
        const { items } = await view(state, source);
        const current = new Map(items.map(i => [key(i), i]));
        const busy = activeSenders(state, items);
        const marks = latest(archive);
        let bytes = 2;
        for (const row of batch.rows) {
            if (row.status !== 'ready')
                continue;
            const item = current.get(key(row));
            const blocked = !item || item.stateRevision !== row.revision ? 'changed' : await protection(source, item)
                ?? (batch.mode === 'allow' ? eligibility(item, busy, scope, marks) : undefined);
            const change = { ...row, operationId, status: blocked ? 'conflict' : 'applied', ...(blocked && { reason: blocked }) };
            const size = jsonBytes(change) + 1;
            if (bytes + size > MODEL_RECEIPT_LIMIT)
                break;
            Object.assign(row, change);
            bytes += size;
        }
        return { ...receipt, operationId, action, ...summary(batch) };
    }
    if (action !== 'archivePreview' || !only(raw, 'action', 'operationId', 'mode', 'reason', 'filter')
        || mode !== 'archive' && mode !== 'restore' && mode !== 'allow' || !text(reason))
        throw new Error('invalid-request');
    if (mode === 'allow' && !authorized)
        throw new Error('invalid-reference');
    const target = record(raw.filter) && raw.filter.batchId;
    if (target && (mode !== 'restore' || !archive.batches.some(b => b.batchId === target && b.scope === scope)))
        throw new Error('invalid-reference');
    const marks = latest(archive);
    const { items } = await view(state, source);
    const busy = activeSenders(state, items);
    const rows = [];
    for (const item of selection(raw.filter, source, items)) {
        if (!!item.archived !== (mode === 'restore') || item.state === 'done')
            continue;
        if (target && marks.get(key(item))?.batch.batchId !== target)
            continue;
        const blocked = await protection(source, item) ?? (mode === 'allow' ? eligibility(item, busy, scope, marks) : undefined);
        rows.push({ itemId: item.itemId, version: item.version, revision: item.stateRevision, seq: item.seq,
            status: blocked ? 'protected' : 'ready', ...(blocked && { reason: blocked }) });
    }
    const batch = freezeBatch({ requestHash: digest(raw), scope, operationId, mode, reason, end: source.end, rows });
    archive.batches.push(batch);
    state.archive = archive;
    return { ...receipt, operationId, action, ...summary(batch) };
}
const cursors = createModelOutput();
export async function archiveRead(state, source, raw) {
    if (!record(raw) || raw.action !== 'archiveHistory' || !only(raw, 'action', 'batchId', 'cursor')
        || 'batchId' in raw && !token(raw.batchId))
        throw new Error('invalid-request');
    const scope = scopeOf(source);
    const visible = (state.archive?.batches ?? []).filter(b => b.scope === scope).reverse();
    const batch = visible.find(b => b.batchId === raw.batchId);
    if (raw.batchId && !batch)
        throw new Error('invalid-reference');
    const binding = { instanceId: source.identity, workspaceId: source.identity, callerSessionId: source.identity,
        principal: source.stamp, scopeFingerprint: scope };
    const query = { action: raw.action, batchId: raw.batchId ?? null };
    let revision;
    const cut = () => revision ??= digest([source.end, state]);
    const length = batch ? batch.rows.length : visible.length;
    let start = 0;
    if ('cursor' in raw) {
        try {
            if (typeof raw.cursor !== 'string')
                throw new Error();
            start = Number(cursors.readPageCursor(binding, query, cut(), raw.cursor));
            if (!natural(start) || start >= length)
                throw new Error();
        }
        catch {
            throw new Error('invalid-cursor');
        }
    }
    const current = new Map(batch ? (await view(state, source)).items.map(i => [key(i), i]) : []);
    const detail = ({ itemId, version, seq, status, reason }) => {
        const item = current.get(key({ itemId, version }));
        const groupId = item ? groupRef(source, item) : digest([source.stamp, itemId, version]);
        return { itemId, version, seq, status, groupId, ...(reason && { reason }),
            ...(item?.agentName && item.agentName.length <= 256 && { agentName: item.agentName }) };
    };
    const batches = batch ? [summary(batch)] : [];
    const items = [];
    const canEnable = !source.closed && source.archiveAuthority === source.archiveScope;
    const enabled = canEnable && state.archive?.enabledFor === scope;
    const page = (next) => ({ schemaVersion: 2, representationVersion: 2, kind: 'page',
        action: 'archiveHistory', enabled, canEnable, batches, items, next, complete: next === null });
    const rows = batch ? items : batches;
    let bytes = 0;
    for (let i = start; i < length && bytes < MODEL_READ_LIMIT; i++) {
        if (batch)
            items.push(detail(batch.rows[i]));
        else
            batches.push(summary(visible[i]));
        bytes += jsonBytes(rows.at(-1)) + 1;
    }
    do {
        const end = start + rows.length;
        const result = page(end < length ? cursors.pageCursor(binding, query, cut(), String(end)) : null);
        if (jsonBytes(source.envelope ? source.envelope(result) : result) <= MODEL_READ_LIMIT)
            return result;
        rows.pop();
    } while (rows.length);
    throw new Error('output-budget-exceeded');
}
function latest(archive) {
    const marks = new Map();
    for (const batch of archive?.batches ?? [])
        for (const row of batch.rows) {
            if (row.status !== 'applied')
                continue;
            const prior = marks.get(key(row));
            if (!prior || prior.row.revision < row.revision || prior.row.revision === row.revision && prior.batch.mode === 'allow')
                marks.set(key(row), { batch, row });
        }
    return marks;
}
function eligibility(item, busy, scope, marks) {
    const mark = marks.get(key(item));
    return mark?.batch.mode === 'allow' && mark.batch.scope === scope ? 'allowed' : automaticBlock(item, busy);
}
export function archiveProjection(state) {
    const marks = latest(state.archive);
    return (item) => {
        const mark = marks.get(key(item));
        if (!mark || mark.batch.mode === 'allow' || mark.row.revision < item.stateRevision)
            return;
        item.stateRevision = mark.row.revision + 1;
        if (mark.batch.mode !== 'restore')
            item.archived = true;
    };
}
/** Called once per non-replayed update, in its CAS. Applied done is terminal for an exact version.
 * The view is in arrival order, so a reverse scan accumulates only later same-sender changes. */
export async function autoArchive(state, source, items, receipt, gap) {
    const archive = state.archive;
    if (gap || !archive?.enabledFor || !source.archiveAuthority || source.archiveAuthority !== source.archiveScope
        || source.closed || archive.enabledFor !== scopeOf(source))
        return;
    const scope = archive.enabledFor;
    const applied = new Set(receipt.results.filter(r => r.status === 'applied').map(key));
    if (!applied.size)
        return;
    const changed = new Map(state.entries.filter(e => applied.has(key(e))).map(e => [key(e), e.state]));
    if (![...changed.values()].includes('done'))
        return;
    const busy = activeSenders(state, items);
    for (const item of items)
        if (changed.get(key(item)) === 'current')
            busy.add(senderKey(item));
    const marks = latest(archive);
    const later = new Map();
    const rows = [];
    const { operationId } = receipt;
    for (let i = items.length - 1; i >= 0; i--) {
        const item = items[i];
        if (!natural(item.senderCreatedAt) || item.delivery === 'uncertain' || item.unavailable)
            continue;
        const sender = senderKey(item), id = key(item);
        const d = later.get(sender);
        if (changed.get(id) === 'done') {
            if (d)
                d.count++;
            else
                later.set(sender, { count: 1, newest: item.arrivalSeq ?? item.seq });
            continue;
        }
        const mark = marks.get(id);
        if (!d || changed.has(id) || mark?.batch.mode !== 'allow' || mark.batch.scope !== scope
            || item.state !== 'pending' || item.stateRevision !== mark.row.revision || item.archived)
            continue;
        const prior = mark.row.progress;
        // end is exclusive and covers the entire proven receipt cut, not the largest selected seq.
        const round = !prior || d.newest >= prior.end;
        mark.row.progress = progressAt(mark.batch.batchId, item, (prior?.count ?? 0) + d.count, (prior?.rounds ?? 0) + Number(round), round ? source.end : prior.end);
        if (!threshold(mark.row.progress) || automaticBlock(item, busy) || await protection(source, item))
            continue;
        rows.push({ itemId: item.itemId, version: item.version, seq: item.seq, revision: item.stateRevision, operationId, status: 'applied' });
    }
    if (rows.length)
        archive.batches.push(freezeBatch({ requestHash: digest(receipt), scope, operationId,
            mode: 'auto', reason: 'N>=5, R>=3', end: source.end, rows: rows.reverse() }));
}
