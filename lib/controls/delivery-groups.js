import { jsonBytes, MODEL_READ_LIMIT, MODEL_RECEIPT_LIMIT } from './model-output.js';
import { only, pagination, textRef, token, view } from './delivery-inbox.js';
import { digest, groupRef, record, senderKey } from './delivery-inbox-source.js';
export { groupRef, senderKey };
export async function groupsInbox(state, source, raw) {
    if (!record(raw) || raw.action !== 'groups' || !only(raw, 'action', 'cursor'))
        throw new Error('invalid-request');
    const page = pagination(state, source, { action: 'groups' }, raw.cursor);
    const { end, from } = page;
    const { items, gap: sourceGap, newer, phases } = await view(state, source, end);
    const gap = sourceGap || items.some(i => i.senderCreatedAt === undefined || i.unavailable);
    const openGroups = new Map();
    let open = 0, current = 0;
    for (const item of items) {
        const key = senderKey(item);
        const arrival = item.arrivalSeq ?? item.seq;
        let group = openGroups.get(key);
        if (group)
            group.latest = arrival;
        if (item.archived || item.state === 'done')
            continue;
        if (!group) {
            // The directory uses the raw session id when a display name is missing.
            const { agentName } = item;
            group = { groupId: groupRef(source, item),
                ...(textRef(agentName) && agentName !== item.senderSessionId && { agentName }),
                pending: 0, current: 0, messages: 0, settlements: 0, uncertain: 0,
                oldest: arrival, latest: arrival, focused: state.focus === key };
            openGroups.set(key, group);
        }
        open++;
        group[item.state]++;
        if (item.state === 'current')
            current++;
        if (item.kind === 'agent-message')
            group.messages++;
        else
            group.settlements++;
        if (item.delivery === 'uncertain' || item.unavailable || item.senderCreatedAt === undefined)
            group.uncertain++;
    }
    const rows = [...openGroups.values()];
    const total = rows.length;
    let snapshot;
    const cut = () => snapshot ??= digest([gap, phases, rows, items.map(i => i.version)]);
    if (page.expected && (from >= total || page.expected !== cut()))
        throw new Error('invalid-cursor');
    const pack = (through) => ({
        schemaVersion: 2, representationVersion: 2, kind: 'page', action: 'groups', groups: rows.slice(from, through),
        total, open, current, next: through === total ? null : page.next(cut(), through, 0), complete: through === total,
        coverage: { startSeq: source.startSeq, end, gap, newer, phases, from, through }
    });
    const fits = (v) => jsonBytes(source.envelope ? source.envelope(v) : v) <= MODEL_READ_LIMIT;
    // Try the terminal page separately: omitting the cursor may save a whole row.
    let high = from, size = 0;
    while (high < total && (size += jsonBytes(rows[high])) <= MODEL_READ_LIMIT)
        high++;
    if (high === total) {
        const last = pack(total);
        if (fits(last))
            return last;
        high--;
    }
    let low = from + 1, best;
    while (low <= high) {
        const mid = Math.floor((low + high) / 2);
        const candidate = pack(mid);
        if (fits(candidate)) {
            best = candidate;
            low = mid + 1;
        }
        else
            high = mid - 1;
    }
    if (!best)
        throw new Error('output-budget-exceeded');
    return best;
}
export async function focusInbox(state, source, raw) {
    if (!record(raw) || !textRef(raw.operationId) || (raw.action !== 'focus' && raw.action !== 'unfocus')
        || (raw.action === 'focus' ? !only(raw, 'action', 'operationId', 'groupId') || !token(raw.groupId)
            : !only(raw, 'action', 'operationId')))
        throw new Error('invalid-request');
    let focus;
    if (raw.action === 'focus') {
        const { items } = await view(state, source);
        const item = items.find(i => !i.archived && i.state !== 'done' && groupRef(source, i) === raw.groupId);
        if (!item)
            throw new Error('invalid-reference');
        focus = senderKey(item);
    }
    const receipt = { schemaVersion: 2, representationVersion: 2, kind: 'receipt', action: raw.action,
        operationId: raw.operationId, changed: focus !== state.focus, ...(focus && { focusKey: focus }) };
    if (jsonBytes(source.envelope ? source.envelope(receipt) : receipt) > MODEL_RECEIPT_LIMIT)
        throw new Error('output-budget-exceeded');
    if (focus)
        state.focus = focus;
    else
        delete state.focus;
    return receipt;
}
