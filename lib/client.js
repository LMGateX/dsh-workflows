window.__ModuleLoader__.load({id:"@lmgatex/dsh-workflows",factory:function(require){
"use strict";const modules={"src/client-delivery-archive.ts":function(require,module,exports){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DeliveryArchive = DeliveryArchive;
const react_1 = require("react");
const matches = (v, action, op) => v.schemaVersion === 2 && v.representationVersion === 2
    && v.kind === 'receipt' && v.action === action && v.operationId === op;
const tag = (name) => ({ 'data-delivery': name });
const number = (n) => Number.isSafeInteger(n) && n >= 0;
const id = (s) => typeof s === 'string' && !!s;
function valid(b) {
    return id(b.batchId) && id(b.reason) && ['archive', 'restore', 'allow', 'auto'].includes(b.mode)
        && [b.total, b.protected, b.applied, b.conflicts, b.remaining].every(number)
        && b.total === b.protected + b.applied + b.conflicts + b.remaining;
}
// No partial batch becomes actionable. Each cursor rechecks authority and the frozen cut.
async function readHistory(request, signal, batchId, start) {
    const seen = new Set(), items = new Map();
    let cursor = start ?? null, first;
    do {
        signal.throwIfAborted();
        const page = await request({ action: 'archiveHistory', ...(batchId && { batchId }), ...(cursor && { cursor }) }, signal);
        signal.throwIfAborted();
        first ??= page;
        if (page.schemaVersion !== 2 || page.representationVersion !== 2 || page.kind !== 'page'
            || page.action !== 'archiveHistory' || typeof page.enabled !== 'boolean' || page.enabled !== first.enabled || page.canEnable !== first.canEnable
            || !Array.isArray(page.batches) || !page.batches.every(valid) || !Array.isArray(page.items)
            || page.complete !== (page.next === null) || (page.next !== null && (!id(page.next) || seen.has(page.next))))
            throw new Error();
        if (!batchId) {
            if (page.items.length || page.next && !page.batches.length)
                throw new Error();
            return page;
        }
        if (page.next && !page.items.length || page.batches.length !== 1 || page.batches[0]?.batchId !== batchId
            || JSON.stringify(page.batches) !== JSON.stringify(first.batches))
            throw new Error();
        for (const row of page.items) {
            if (!id(row.itemId) || !id(row.version) || items.has(row.itemId) || !id(row.groupId) || !number(row.seq)
                || !['ready', 'protected', 'applied', 'conflict'].includes(row.status)
                || row.reason !== undefined && !id(row.reason) || row.agentName !== undefined && typeof row.agentName !== 'string')
                throw new Error();
            items.set(row.itemId, row);
        }
        cursor = page.next;
        if (cursor)
            seen.add(cursor);
    } while (cursor);
    const rows = [...items.values()], b = first.batches[0];
    if (!b || rows.length !== b.total || rows.filter(r => r.status === 'ready').length !== b.remaining
        || rows.filter(r => r.status === 'protected').length !== b.protected || rows.filter(r => r.status === 'conflict').length !== b.conflicts)
        throw new Error();
    return { ...first, items: rows, next: null, complete: true };
}
function DeliveryArchive({ t, writable, field, line, group, button, request, operationId, selected, groupIds, back, open }) {
    const active = (0, react_1.useRef)(null);
    const [reason, explain] = (0, react_1.useState)('');
    const [through, limit] = (0, react_1.useState)('');
    const [kind, pick] = (0, react_1.useState)('');
    const [history, display] = (0, react_1.useState)();
    const [batch, detail] = (0, react_1.useState)();
    const [state, set] = (0, react_1.useState)('busy');
    const browse = async (batchId, cursor) => {
        const signal = active.current.signal;
        display(undefined);
        detail(undefined);
        set('busy');
        try {
            const value = await readHistory(request, signal, batchId, cursor);
            if (signal.aborted)
                return;
            explain('');
            display(value);
            detail(batchId ? value.batches[0] : undefined);
            set('ready');
        }
        catch {
            if (!signal.aborted)
                set('failed');
        }
    };
    (0, react_1.useLayoutEffect)(() => {
        const scope = new AbortController();
        active.current = scope;
        void browse();
        return () => scope.abort();
    }, []);
    const [from, start] = (0, react_1.useState)(''), [to, end] = (0, react_1.useState)('');
    const fromTime = new Date(from + 'T00:00:00').getTime();
    const toTime = new Date(to + 'T23:59:59.999').getTime();
    const invalid = !!through && !number(Number(through)) || !!from && !number(fromTime) || !!to && !number(toTime) || fromTime > toTime;
    const disabled = !reason.trim() || invalid;
    const filter = { ...(groupIds.length && { groupIds }), ...(kind && { kind }), ...(from && { fromTime }), ...(to && { toTime }), ...(through && { through: Number(through) }) };
    const preview = async (mode, scope) => {
        const signal = active.current.signal;
        if (signal.aborted || !writable || !reason.trim() || state !== 'ready')
            return;
        const op = operationId(), action = 'archivePreview';
        display(undefined);
        detail(undefined);
        set('busy');
        let saved = false;
        try {
            const b = await request({ action, operationId: op, reason: reason.trim(), mode, filter: scope }, signal);
            if (signal.aborted)
                return;
            if (!valid(b) || !matches(b, action, op) || b.mode !== mode || b.reason !== reason.trim())
                throw new Error();
            saved = true;
            const value = await readHistory(request, signal, b.batchId);
            if (signal.aborted)
                return;
            const current = value.batches[0];
            if (!current || current.mode !== b.mode || current.reason !== b.reason || current.total !== b.total)
                throw new Error();
            display(value);
            detail(current);
            set('ready');
        }
        catch {
            if (!signal.aborted)
                set(saved ? 'saved' : 'unknown');
        }
    };
    const [progress, advance] = (0, react_1.useState)();
    const commit = async (initial) => {
        const signal = active.current.signal;
        if (signal.aborted || !writable || state !== 'ready' || !initial.remaining || initial.mode === 'auto')
            return;
        display(undefined);
        detail(undefined);
        advance(initial);
        set('busy');
        let b = initial;
        try {
            while (b.remaining) {
                signal.throwIfAborted();
                // Progress is monotonic. Reopen the same segment with the original command,
                // including after a lost response. No browser storage of drafts or receipts.
                const op = `ui-archive-${b.batchId}-${b.remaining}`, action = 'archiveCommit';
                const next = await request({ action, batchId: b.batchId, operationId: op }, signal);
                if (signal.aborted)
                    return;
                if (!valid(next) || !matches(next, action, op) || next.batchId !== b.batchId
                    || next.mode !== b.mode || next.total !== b.total || next.reason !== b.reason || next.remaining >= b.remaining
                    || next.conflicts < b.conflicts || next.applied < b.applied || next.protected < b.protected)
                    throw new Error();
                b = next;
                advance(b);
            }
            const value = await readHistory(request, signal, b.batchId);
            if (signal.aborted)
                return;
            const current = value.batches[0];
            if (!current || current.remaining || current.total !== b.total || current.mode !== b.mode || current.reason !== b.reason
                || current.applied !== b.applied || current.conflicts !== b.conflicts)
                throw new Error();
            explain('');
            display(value);
            detail(current);
            set('ready');
        }
        catch {
            if (!signal.aborted)
                set(b.remaining ? 'unknown' : 'saved');
        }
        finally {
            if (!signal.aborted)
                advance(undefined);
        }
    };
    const counts = (b) => (0, react_1.createElement)('div', tag('archive-counts'), t('总计 ', 'Total '), b.total, t(' · 保护 ', ' · Protected '), b.protected, t(' · 成功 ', ' · Applied '), b.applied, t(' · 冲突 ', ' · Conflicts '), b.conflicts, t(' · 剩余 ', ' · Remaining '), b.remaining);
    const mayEnable = history?.canEnable === true && batch?.mode === 'allow' && batch.remaining === 0 && batch.applied > 0;
    const toggle = async (enabled) => {
        const signal = active.current.signal;
        if (!writable || signal.aborted || state !== 'ready' || (enabled && !mayEnable))
            return;
        const op = operationId(), action = 'archiveAuto';
        display(undefined);
        detail(undefined);
        set('busy');
        let saved = false;
        try {
            const result = await request({ action, operationId: op, enabled }, signal);
            if (signal.aborted)
                return;
            if (!matches(result, action, op) || result.enabled !== enabled)
                throw new Error();
            saved = true;
            const value = await readHistory(request, signal);
            if (signal.aborted)
                return;
            if (value.enabled !== enabled)
                throw new Error();
            display(value);
            set('ready');
        }
        catch {
            if (!signal.aborted)
                set(saved ? 'saved' : 'unknown');
        }
    };
    const canRestore = writable && batch && batch.applied > 0 && (batch.mode === 'archive' || batch.mode === 'auto');
    const byGroup = new Map();
    for (const row of history?.items ?? []) {
        const rows = byGroup.get(row.groupId);
        if (rows)
            rows.push(row);
        else
            byGroup.set(row.groupId, [row]);
    }
    const reasons = new Map([
        ['current', t('当前处理', 'Current')], ['revision-limit', t('已达修订上限', 'Revision limit')],
        ['uncertain', t('交接存疑', 'Uncertain handoff')], ['return', t('有回流条件', 'Return condition')],
        ['abnormal', t('异常结束', 'Abnormal stop')], ['unavailable', t('原件不可取', 'Original unavailable')],
        ['changed', t('状态或版本已变', 'State or version changed')], ['focused', t('已聚焦', 'Focused')],
        ['retained', t('已保留', 'Retained')], ['ineligible', t('不符合条件', 'Ineligible')], ['allowed', t('已圈定', 'Allowed')],
    ]);
    const modes = { archive: t('归档', 'Archive'), restore: t('恢复', 'Restore'), auto: t('自动归档', 'Auto-archive'), allow: t('圈定普通待办', 'Allow for auto-archive') };
    const status = { ready: t('待确认', 'Ready'), applied: t('成功', 'Applied'), conflict: t('冲突', 'Conflict'), protected: t('保护', 'Protected') };
    const input = (name, label, value, onChange, type = 'text') => (0, react_1.createElement)('label', null, label, ' ', (0, react_1.createElement)('input', { ...tag(name), style: field, value, type, maxLength: 256, onChange: (e) => onChange(e.target.value) }));
    return (0, react_1.createElement)('div', { style: group }, (0, react_1.createElement)('div', { style: line }, button('all', t('返回全部未结', 'Back to all open'), back, false), button('archive-history', t('重读批次历史', 'Reload batch history'), () => void browse(), state === 'busy'), (0, react_1.createElement)('strong', null, t('本会话归档', 'Session archives'))), (0, react_1.createElement)('small', null, t('归档不等于已办，不解除责任，不删除原文。', 'Archiving does not mark done, release responsibility or delete originals.')), state === 'busy' && (progress ? (0, react_1.createElement)('div', { role: 'status' }, counts(progress), (0, react_1.createElement)('progress', { value: progress.total - progress.remaining, max: progress.total })) : (0, react_1.createElement)('progress')), state === 'failed' && (0, react_1.createElement)('div', { role: 'alert' }, t('无法核实批次，请刷新重开。', 'Cannot verify batches. Refresh and reopen.')), state === 'saved' && (0, react_1.createElement)('div', { role: 'alert' }, t('已保存，刷新失败。只重读历史，不重复提交。', 'Saved; refresh failed. Reload history only.')), state === 'unknown' && (0, react_1.createElement)('div', { role: 'alert' }, t('提交未确认，先重读历史核对进度，勿重复提交。来源不全时不能预览全部匹配。', 'Unconfirmed; check history before retrying. Incomplete coverage blocks all-match previews.')), history && (0, react_1.createElement)('div', { style: group }, (0, react_1.createElement)('strong', { role: 'status' }, history.enabled ? t('自动归档设置：开', 'Auto-archive setting: on') : t('自动归档设置：关', 'Auto-archive setting: off')), (0, react_1.createElement)('small', null, t('仅限已确认圈定的普通待办，同一发送者后续至少办完 5 件、跨 3 轮。还需工作区接管及权限有效。', 'Only confirmed ordinary pending items qualify after 5 later completions over 3 rounds from the same sender. Requires workspace takeover and access.')), writable && history.canEnable !== true && (0, react_1.createElement)('small', null, t('自动归档未获授权。请核对工作区接管及本人和协调者的可见范围。', 'Auto-archive not authorized. Check workspace takeover and matching operator and lead access.')), writable && history.canEnable === true && !history.enabled && !mayEnable && (0, react_1.createElement)('small', null, t('开启前请先预览并确认圈定，或打开已确认的圈定批次。', 'Preview and confirm an allow list, or open a confirmed allow batch, before enabling.')), writable && (history.enabled || mayEnable) && button('archive-auto', history.enabled ? t('关闭自动归档', 'Disable auto-archive')
        : t('对全部已圈定件开启自动归档', 'Enable auto-archive for all allowed items'), () => void toggle(!history.enabled), false)), history && !batch && writable && (0, react_1.createElement)('div', { style: group }, input('archive-reason', t('操作理由（必填）', 'Reason (required)'), reason, explain), selected.length > 0 && button('archive-picked', t('仅预览归档本页已选版本：', 'Preview archive: selected versions only: ') + selected.length, () => void preview('archive', { versions: selected }), !reason.trim()), (0, react_1.createElement)('strong', null, t('跨页筛选', 'Filter across pages')), (0, react_1.createElement)('small', null, t('按本地入队日期（缺失时用接收日期），含起止日。可先在发送者列表勾选一个或多个组。', 'Local queue dates, inclusive (received date if missing). Select one or more groups in Browse senders first.')), (0, react_1.createElement)('div', { style: line }, input('archive-from', t('从', 'From'), from, start, 'date'), input('archive-to', t('至', 'To'), to, end, 'date')), (0, react_1.createElement)('label', null, t('种类 ', 'Kind '), (0, react_1.createElement)('select', { style: field, ...tag('archive-kind'), value: kind, onChange: (e) => pick(e.target.value) }, (0, react_1.createElement)('option', { value: '' }, t('全部', 'All')), (0, react_1.createElement)('option', { value: 'agent-message' }, t('消息', 'Messages')), (0, react_1.createElement)('option', { value: 'subagent-settled' }, t('宿主结算', 'Host settlements')))), input('archive-through', t('截至入队序号（含）', 'Through arrival # (inclusive)'), through, limit, 'number'), invalid && (0, react_1.createElement)('small', { role: 'alert' }, t('请检查日期范围及非负整数序号。', 'Check date range and non-negative integer sequence.')), (0, react_1.createElement)('span', null, groupIds.length ? t('已选发送者 ', 'Selected senders ') + groupIds.length : t('全部发送者', 'All senders')), (0, react_1.createElement)('div', { style: line }, button('archive-preview', t('预览归档全部匹配（跨页）', 'Preview archive: all matches across pages'), () => void preview('archive', filter), disabled), button('restore-matches', t('预览恢复全部匹配的可见归档', 'Preview restoring all matching visible archives'), () => void preview('restore', filter), disabled), history.canEnable === true && button('allow-preview', t('预览圈定全部匹配的普通待办', 'Preview allowing all matching ordinary pending items'), () => void preview('allow', filter), disabled), history.canEnable === true && selected.length > 0 && button('allow-picked', t('仅预览圈定已选版本', 'Preview allowing selected versions only'), () => void preview('allow', { versions: selected }), !reason.trim()))), history && !batch && (0, react_1.createElement)('div', { style: group }, (0, react_1.createElement)('strong', null, t('批次历史', 'Batch history')), !history.batches.length && (0, react_1.createElement)('span', null, t('暂无批次', 'No batches')), history.batches.map(b => (0, react_1.createElement)('section', { key: b.batchId, style: { ...group, borderTop: field.border } }, (0, react_1.createElement)('strong', null, modes[b.mode], ' · ', b.batchId), (0, react_1.createElement)('span', null, b.reason), counts(b), button('archive-detail', t('查看批次', 'View batch'), () => void browse(b.batchId), false))), history.next && button('archive-next', t('下一页批次', 'Next batches'), () => void browse(undefined, history.next), false)), history && batch && (0, react_1.createElement)('div', { style: group }, (0, react_1.createElement)('strong', null, modes[batch.mode], ' · ', batch.batchId, ' · ', batch.reason), counts(batch), writable && batch.remaining > 0 && batch.mode !== 'auto' && (batch.mode !== 'allow' || history.canEnable === true) && (0, react_1.createElement)('div', { style: line }, (0, react_1.createElement)('small', null, t('将分段提交此固定批次，可能部分成功。新到件不入批。', 'This fixed batch commits in segments. Partial success is possible. New arrivals are excluded.')), button('archive-commit', t('确认：', 'Confirm: ') + modes[batch.mode], () => void commit(batch), false)), canRestore && (0, react_1.createElement)('div', { style: group }, input('archive-reason', t('恢复理由（必填）', 'Restore reason (required)'), reason, explain), (0, react_1.createElement)('small', null, t('只恢复仍匹配的归档版本为待办，并保护其不被自动重归档。不会恢复旧委派或执行权。', 'Only matching archived versions return to pending, protected from automatic re-archiving. Prior assignments and authority are not restored.')), button('restore-batch', t('预览恢复此批次', 'Preview restoring this batch'), () => void preview('restore', { batchId: batch.batchId }), !reason.trim())), [...byGroup].map(([groupId, rows]) => (0, react_1.createElement)('section', { key: groupId, style: { ...group, borderTop: field.border } }, (0, react_1.createElement)('strong', { title: groupId }, rows[0]?.agentName, ' · ', groupId.slice(-8), ' · ', rows.length), (0, react_1.createElement)('div', { style: line }, button('archive-open', t('查看本组原文与历史', 'View group originals & history'), () => open(groupId), false), canRestore && rows.some(r => r.status === 'applied') && button('restore-group', t('预览恢复整组（跨批次）', 'Preview restoring group across batches'), () => void preview('restore', { groupIds: [groupId] }), !reason.trim())))), history.items.map(row => (0, react_1.createElement)('div', { ...tag('archive-item'), 'data-status': row.status, key: row.itemId, style: line }, (0, react_1.createElement)('span', null, '#', row.seq, ' · ', row.agentName, ' · ', row.groupId.slice(-8), ' · ', status[row.status], row.reason && ' · ' + (reasons.get(row.reason) ?? row.reason)), (0, react_1.createElement)('details', null, (0, react_1.createElement)('summary', null, t('版本', 'Version')), row.itemId, '@', row.version), canRestore && row.status === 'applied' && button('restore-item', t('预览恢复此版本', 'Preview restoring version'), () => void preview('restore', { versions: [{ itemId: row.itemId, version: row.version }] }), !reason.trim())))));
}

},
"src/client-delivery-inbox.ts":function(require,module,exports){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DeliveryInbox = DeliveryInbox;
const react_1 = require("react");
const client_delivery_archive_js_1 = require("./client-delivery-archive.js");
const exact = (item) => item.itemId + '@' + item.version;
const valid = (v) => Number.isSafeInteger(v) && Number(v) >= 0;
async function overview(request, signal) {
    const rows = new Map(), seen = new Set();
    const first = await request({ action: 'groups' }, signal);
    const coverage = { ...first.coverage };
    let page = first;
    for (;;) {
        signal.throwIfAborted();
        if (page.action !== 'groups' || !Array.isArray(page.groups) || page.complete !== (page.next === null)
            || page.total !== first.total || page.open !== first.open || page.current !== first.current
            || !valid(coverage.startSeq) || !valid(coverage.end) || coverage.startSeq !== page.coverage.startSeq || coverage.end !== page.coverage.end
            || typeof page.coverage.gap !== 'boolean' || typeof page.coverage.newer !== 'boolean'
            || (page.coverage.from !== undefined && (page.coverage.from !== rows.size || page.coverage.through !== rows.size + page.groups.length)))
            throw new Error();
        coverage.gap ||= page.coverage.gap;
        coverage.newer ||= page.coverage.newer;
        for (const row of page.groups) {
            if (typeof row.groupId !== 'string' || !row.groupId || rows.has(row.groupId) || typeof row.focused !== 'boolean'
                || row.agentName !== undefined && typeof row.agentName !== 'string'
                || ![row.pending, row.current, row.messages, row.settlements, row.uncertain, row.oldest, row.latest].every(valid))
                throw new Error();
            rows.set(row.groupId, row);
        }
        if (page.next === null)
            break;
        if (!page.groups.length || !page.next || typeof page.next !== 'string' || seen.has(page.next))
            throw new Error();
        seen.add(page.next);
        page = await request({ action: 'groups', cursor: page.next }, signal);
    }
    const groups = [...rows.values()];
    if (rows.size !== first.total || groups.reduce((n, r) => n + r.pending + r.current, 0) !== first.open
        || groups.reduce((n, r) => n + r.current, 0) !== first.current)
        throw new Error();
    return { ...first, coverage, groups };
}
function check(page, history) {
    if (page.action !== 'list' || !page.complete || page.next !== null || !Array.isArray(page.items) || page.total !== page.items.length
        || !valid(page.coverage.startSeq) || !valid(page.coverage.end) || typeof page.coverage.gap !== 'boolean'
        || new Set(page.items.map(row => row.itemId)).size !== page.items.length)
        throw new Error();
    for (const item of page.items) {
        if (!item.itemId || !item.version || !item.sender || !item.messageId || !valid(item.seq) || !valid(item.stateRevision)
            || item.arrivalSeq !== undefined && !valid(item.arrivalSeq) || item.arrivalIndex !== undefined && !valid(item.arrivalIndex)
            || !(history ? ['current', 'pending', 'done'] : ['current', 'pending']).includes(item.state)
            || item.archived !== undefined && (!history || item.archived !== true) || !['agent-message', 'subagent-settled'].includes(item.kind))
            throw new Error();
        if (item.senderSessionId !== item.sender || item.form !== (item.kind === 'agent-message' ? 'relay' : 'notice')
            || item.delivery !== undefined && !['notice', 'uncertain'].includes(item.delivery)
            || item.replyTo !== undefined && (item.continuable !== true || !valid(item.senderCreatedAt) || typeof item.replyTo.agent !== 'string' || !item.replyTo.agent)
            || item.previousBySender !== undefined && (!valid(item.senderCreatedAt) || !valid(item.previousBySender.seq)
                || item.previousBySender.arrivalIndex !== undefined && !valid(item.previousBySender.arrivalIndex) || typeof item.previousBySender.messageId !== 'string')
            || [item.agentName, item.summary, item.stopReason].some(text => text !== undefined && typeof text !== 'string')
            || item.responsibilities !== undefined && (!Array.isArray(item.responsibilities) || item.responsibilities.some(link => !(link.generation === null || valid(link.generation)) || !valid(link.revision)
                || [link.workflowId, link.localTicketId, link.role, link.slot, link.delegationVersion].some(v => typeof v !== 'string'))))
            throw new Error();
        if (item.unavailable)
            continue;
        if (!Array.isArray(item.blocks) || !item.blocks.length || item.blocks.some(block => block.type !== 'text' || typeof block.text !== 'string'))
            throw new Error();
    }
    return page;
}
// Keep the entire cut private until its last complete original. Never combine
// a failed read with a new cut, or expose a prefix as an actionable item.
async function assemble(first, request, signal, query = { action: 'list' }) {
    const items = [], seen = new Set(), encoder = new TextEncoder();
    const coverage = { ...first.coverage };
    let waiting;
    let part, page = first;
    for (;;) {
        signal.throwIfAborted();
        const { startSeq, end, from, through } = page.coverage;
        if (page.action !== 'list' || page.total !== first.total || startSeq !== coverage.startSeq || end !== coverage.end
            || page.complete !== (page.next === null) || !Array.isArray(page.items) || (page.next && !page.items.length)
            || (from !== undefined && (from !== items.length || through !== from + page.items.length)))
            throw new Error();
        coverage.gap ||= page.coverage.gap;
        coverage.newer ||= page.coverage.newer;
        for (const { chunk, metadataChunk, metadataDigest, ...item } of page.items) {
            const piece = metadataChunk ?? chunk;
            if (waiting) {
                if (!metadataChunk || chunk || metadataDigest !== undefined || metadataChunk.digest !== waiting.digest
                    || JSON.stringify(item) !== waiting.header)
                    throw new Error();
            }
            else if (metadataChunk || (chunk && (item.unavailable || item.blocks)))
                throw new Error();
            if (metadataDigest !== undefined && (!/^[a-f0-9]{64}$/.test(metadataDigest)
                || item.summary !== undefined || item.responsibilities !== undefined))
                throw new Error();
            let body = item;
            if (piece) {
                if (!valid(piece.totalBytes) || typeof piece.text !== 'string' || !piece.text || !/^[a-f0-9]{64}$/.test(piece.digest))
                    throw new Error();
                const key = JSON.stringify([item, metadataDigest, !!metadataChunk, piece.totalBytes, piece.digest]);
                part ??= { key, bytes: 0, text: [] };
                if (part.key !== key || part.bytes !== piece.offset)
                    throw new Error();
                part.text.push(piece.text);
                part.bytes += encoder.encode(piece.text).byteLength;
                if (part.bytes > piece.totalBytes || piece.complete !== (part.bytes === piece.totalBytes))
                    throw new Error();
                if (!piece.complete)
                    continue;
                const content = part.text.join('');
                part = undefined;
                // HTTP may lack SubtleCrypto. The host rechecks both hashes on every cursor;
                // in secure contexts verify the assembled encoding independently as well.
                if (crypto.subtle) {
                    const hash = await crypto.subtle.digest('SHA-256', encoder.encode(content));
                    if (Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('') !== piece.digest)
                        throw new Error();
                }
                const value = JSON.parse(content);
                if (waiting) {
                    if (!value || typeof value !== 'object' || Array.isArray(value) || !Object.keys(value).length
                        || Object.keys(value).some(key => key !== 'summary' && key !== 'responsibilities'))
                        throw new Error();
                    items.push({ ...waiting.body, ...value });
                    waiting = undefined;
                    continue;
                }
                body = { ...item, blocks: value };
            }
            else if (part)
                throw new Error();
            if (metadataDigest) {
                const { blocks, ...header } = body;
                waiting = { header: JSON.stringify(header), digest: metadataDigest, body };
            }
            else
                items.push(body);
        }
        if (page.next === null)
            break;
        if (typeof page.next !== 'string' || !page.next || seen.has(page.next))
            throw new Error();
        seen.add(page.next);
        page = await request({ ...query, cursor: page.next }, signal);
    }
    signal.throwIfAborted();
    if (part || waiting)
        throw new Error();
    return check({ ...first, coverage, items, next: null, complete: true }, query.action === 'group' && query.includeHistory);
}
function verified(receipt, op, items) {
    if (receipt.action !== 'update' || op !== receipt.operationId || !Array.isArray(receipt.results) || receipt.results.length !== items.length)
        throw new Error();
    const remaining = new Set(items.map(exact));
    for (const row of receipt.results)
        if (!remaining.delete(exact(row)) || !valid(row.stateRevision) || !['applied', 'unchanged', 'conflict'].includes(row.status))
            throw new Error();
    return receipt.results;
}
// Reserve the largest possible successful per-item receipt and the optional
// refresh failure flag. Never split a single user confirmation into multiple writes.
function fitsReceipt(items) {
    const receipt = { schemaVersion: 2, representationVersion: 2, kind: 'receipt', action: 'update', operationId: 'ui-' + '0'.repeat(32),
        results: items.map(({ itemId, version, stateRevision }) => ({ itemId, version, stateRevision: stateRevision + 1, status: 'unchanged' })),
        appliedRevision: Number.MAX_SAFE_INTEGER, replayed: false, refreshFailed: true };
    return new TextEncoder().encode(JSON.stringify(receipt)).length <= 8192;
}
function sequenceLabel(item) {
    return String(item.arrivalSeq ?? item.seq) + (item.arrivalIndex ? '.' + item.arrivalIndex : '');
}
function ordered(items, bySender) {
    const sequence = [...items].sort((a, b) => (a.arrivalSeq ?? a.seq) - (b.arrivalSeq ?? b.seq) || (a.arrivalIndex ?? 0) - (b.arrivalIndex ?? 0));
    if (!bySender)
        return sequence;
    const groups = new Map();
    for (const item of sequence) {
        // A display name or a session ID alone is not a creation identity.
        const key = !item.unavailable && item.senderSessionId && valid(item.senderCreatedAt)
            ? JSON.stringify([item.senderSessionId, item.senderCreatedAt]) : JSON.stringify([item.itemId]);
        const group = groups.get(key);
        if (group)
            group.push(item);
        else
            groups.set(key, [item]);
    }
    return [...groups.values()].flat();
}
function DeliveryInbox(props) {
    const { t, canReadFacts, writable, operationId, field, line, group, button, request } = props;
    const [archive, manage] = (0, react_1.useState)();
    const [checked, mark] = (0, react_1.useState)([]);
    const active = (0, react_1.useRef)(null);
    const [page, display] = (0, react_1.useState)();
    const [picked, choose] = (0, react_1.useState)([]);
    const [bySender, groupSenders] = (0, react_1.useState)(true);
    const [returnRef, setReturn] = (0, react_1.useState)('');
    const [results, report] = (0, react_1.useState)();
    const [state, set] = (0, react_1.useState)('loading');
    const [query, setQuery] = (0, react_1.useState)({ action: 'list' });
    const [summary, show] = (0, react_1.useState)();
    const load = async (next) => {
        const signal = active.current.signal;
        manage(undefined);
        mark([]);
        display(undefined);
        show(undefined);
        report(undefined);
        set('loading');
        choose([]);
        setReturn('');
        try {
            if (next.action === 'groups')
                show(await overview(request, signal));
            else {
                setQuery(next);
                display(await assemble(await request(next, signal), request, signal, next));
            }
            if (!signal.aborted)
                set('ready');
        }
        catch {
            if (!signal.aborted)
                set('failed');
        }
    };
    (0, react_1.useLayoutEffect)(() => {
        const scope = new AbortController();
        active.current = scope;
        void load({ action: 'list' });
        return () => scope.abort();
    }, []);
    const selected = page?.items.filter(item => !item.unavailable && picked.includes(exact(item))) ?? [];
    const tooLarge = !fitsReceipt(selected);
    const phases = page?.coverage.phases;
    const update = async (to) => {
        const signal = active.current.signal;
        if (!writable || tooLarge || signal.aborted || !selected.length || state !== 'ready')
            return;
        const changes = selected.map(({ itemId, version, stateRevision, returnRef: prior, basisRef }) => {
            const ref = returnRef.trim() || prior;
            return { itemId, version, expectedStateRevision: stateRevision, to, ...(to !== 'done' && ref ? { returnRef: ref } : {}), ...(basisRef ? { basisRef } : {}) };
        });
        const op = operationId();
        report(undefined);
        set('writing');
        display(undefined);
        choose([]);
        setReturn('');
        try {
            const receipt = await request({ action: 'update', operationId: op, changes, refresh: true }, signal);
            if (signal.aborted)
                return;
            report(verified(receipt, op, selected));
            setQuery({ action: 'list' });
            if (!receipt.refresh || receipt.refreshFailed) {
                set('refreshFailed');
                return;
            }
            try {
                display(await assemble(receipt.refresh, request, signal));
                set('ready');
            }
            catch {
                if (!signal.aborted)
                    set('refreshFailed');
            }
        }
        catch {
            if (!signal.aborted)
                set('uncertain');
        }
    };
    const [bookmark, notice] = (0, react_1.useState)();
    const focus = async (groupId) => {
        const signal = active.current.signal;
        if (!writable || signal.aborted || state !== 'ready')
            return;
        const op = operationId(), action = groupId ? 'focus' : 'unfocus';
        set('writing');
        show(undefined);
        notice(undefined);
        try {
            const value = await request({ action, operationId: op, ...(groupId && { groupId }) }, signal);
            if (signal.aborted)
                return;
            if (value.action !== action || value.operationId !== op || typeof value.changed !== 'boolean')
                throw new Error();
            notice(value.changed ? 'saved' : 'unchanged');
            await load({ action: 'groups' });
        }
        catch {
            if (!signal.aborted)
                set('uncertain');
        }
    };
    const resultLabel = { applied: t('已保存', 'Saved'), unchanged: t('未变化', 'Unchanged'), conflict: t('冲突，版本已变，请重读', 'Conflict: version changed. Reload.') };
    if (archive)
        return (0, react_1.createElement)(client_delivery_archive_js_1.DeliveryArchive, { ...props, ...archive, back: () => void load({ action: 'list' }),
            open: groupId => void load({ action: 'group', groupId, includeHistory: true }) });
    const disabled = tooLarge || !selected.length || state !== 'ready';
    return (0, react_1.createElement)('div', { style: group }, (state === 'ready' || state === 'failed') && (0, react_1.createElement)('div', { style: line }, button('all', t('全部未结', 'All open'), () => void load({ action: 'list' }), !!page && query.action === 'list'), button('archive', t('归档管理', 'Manage archives'), () => {
        manage({ selected: selected.map(({ itemId, version }) => ({ itemId, version })),
            groupIds: page && query.action === 'group' ? [query.groupId] : checked });
        display(undefined);
        show(undefined);
        report(undefined);
        choose([]);
        setReturn('');
    }, false), button('groups', t('按发送者查看', 'Browse senders'), () => void load({ action: 'groups' }), !!summary)), bookmark && (0, react_1.createElement)('span', { role: 'status' }, bookmark === 'saved' ? t('书签已保存', 'Bookmark saved') : t('书签未变化', 'Bookmark unchanged')), summary && (0, react_1.createElement)('div', { style: group }, (0, react_1.createElement)('strong', null, t('发送者 ', 'Senders '), summary.total, t(' · 未结 ', ' · Open '), summary.open, t(' · 当前 ', ' · Current '), summary.current), summary.coverage.gap && (0, react_1.createElement)('span', { role: 'alert' }, t('覆盖有缺口，勿按空箱处理。', 'Coverage gaps. Do not assume the inbox is empty.')), summary.coverage.newer && (0, react_1.createElement)('span', null, t('有新件，请刷新', 'New arrivals; refresh')), writable && (0, react_1.createElement)('div', { style: line }, button('unfocus', t('取消组聚焦', 'Clear group focus'), () => void focus(), false), (0, react_1.createElement)('small', null, t('组书签不改变逐件状态。', 'Group bookmarks do not change item states.'))), summary.groups.map(row => (0, react_1.createElement)('section', { key: row.groupId, style: { ...group, borderTop: field.border } }, (0, react_1.createElement)('strong', { title: row.groupId }, row.agentName, ' · ', row.groupId.slice(-8), row.focused && t(' · 聚焦中', ' · Focused')), (0, react_1.createElement)('small', null, t('稍后 ', 'Pending '), row.pending, t(' · 当前 ', ' · Current '), row.current, t(' · 消息 ', ' · Messages '), row.messages, t(' · 结算 ', ' · Settlements '), row.settlements, t(' · 存疑 ', ' · Uncertain '), row.uncertain), (0, react_1.createElement)('small', null, t('最早未结 #', 'Oldest open #'), row.oldest, t(' · 最新入队 #', ' · Latest arrival #'), row.latest), writable && (0, react_1.createElement)('label', null, (0, react_1.createElement)('input', { type: 'checkbox', 'data-delivery': 'archive-group', checked: checked.includes(row.groupId),
        onChange: () => mark(ids => ids.includes(row.groupId) ? ids.filter(id => id !== row.groupId) : [...ids, row.groupId]) }), t('选择此组后打开归档管理', 'Select group for Manage archives')), (0, react_1.createElement)('div', { style: line }, writable && !row.focused && button('focus', t('聚焦此组', 'Focus group'), () => void focus(row.groupId), false), button('group', t('本组未结', 'Open in group'), () => void load({ action: 'group', groupId: row.groupId, includeHistory: false }), false), button('group-history', t('含已办与归档', 'Include done & archived'), () => void load({ action: 'group', groupId: row.groupId, includeHistory: true }), false))))), results && (0, react_1.createElement)('div', { 'data-delivery': 'receipt', role: 'status' }, results.map(r => (0, react_1.createElement)('div', { key: exact(r) }, exact(r), ' · ', resultLabel[r.status], ' · r', r.stateRevision))), (state === 'writing' || state === 'loading') && (0, react_1.createElement)('progress'), state === 'failed' && (0, react_1.createElement)('div', { role: 'alert' }, t('未取得完整原件。请刷新重读，勿按空箱处理。', 'Originals incomplete. Refresh; do not assume the inbox is empty.')), state === 'uncertain' && (0, react_1.createElement)('div', { role: 'alert' }, t('处置未确认，请先刷新核对，勿重复提交。', 'Update unconfirmed. Refresh to verify before resubmitting.')), state === 'refreshFailed' && (0, react_1.createElement)('div', { role: 'alert' }, t('已收到逐项回执，刷新失败。请只刷新，不重做处置。', 'Item receipts received, refresh failed. Refresh only; do not repeat the update.')), page && (0, react_1.createElement)('div', { style: group }, (0, react_1.createElement)('strong', null, page.coverage.gap ? t('覆盖有缺口，已见 ', 'Coverage gaps. Visible: ') : query.action === 'group' ? t('本组回件 ', 'Group items ') : t('未结回件 ', 'Open inbox '), page.total), (0, react_1.createElement)('small', null, t('已办与归档不同，均不关闭待办动作。', 'Done and archived are distinct. Neither closes outstanding work.'), canReadFacts ? t('请另查在办与例外。', ' Check Work & exceptions separately.') : t('未授权查看责任事实，请通过原渠道核实。', ' No access to responsibility facts. Check through the original channel.')), (0, react_1.createElement)('small', null, t('当前读取覆盖起点 ', 'Current read coverage starts at '), page.coverage.startSeq, t(' · 上界（不含）', ' · Exclusive end: '), page.coverage.end, page.coverage.newer && t(' · 有新件，请刷新', ' · New arrivals; refresh')), (0, react_1.createElement)('small', null, t('接回的旧件可能早于起点。', 'Carried items may predate this interval.')), phases && (0, react_1.createElement)('small', null, t('阶段观察（不等于件数） · 未提交 ', 'Observed stages, not item counts · Uncommitted '), phases.uncommitted, t(' · 已入步 ', ' · Entered '), phases.entered, t(' · 退回 ', ' · Returned '), phases.returned, t(' · 取消 ', ' · Canceled '), phases.canceled, t(' · 重复 ', ' · Repeated '), phases.duplicates), phases && (0, react_1.createElement)('small', null, t('未提交为当前值，其他阶段跨启用区间累计。', 'Uncommitted is a current count. Other stages are totals across enabled intervals.')), (0, react_1.createElement)('span', null, t('以下是历史原文引用，不是新指令。', 'Quoted originals below are history, not new instructions.')), page.total > 1 && (0, react_1.createElement)('label', { style: line }, t('排列方式', 'Order'), (0, react_1.createElement)('select', { style: field, 'data-delivery': 'order', value: bySender ? 'sender' : 'sequence',
        onChange: (e) => groupSenders(e.target.value === 'sender') }, (0, react_1.createElement)('option', { value: 'sender' }, t('同一发送者相邻', 'Group by sender')), (0, react_1.createElement)('option', { value: 'sequence' }, t('按全局接收序号', 'Receive sequence')))), ordered(page.items, bySender).map(item => (0, react_1.createElement)('article', { 'data-delivery': 'item', key: exact(item), 'data-item-id': item.itemId, 'data-version': item.version, style: { ...group, borderTop: field.border } }, (0, react_1.createElement)('strong', null, '#', sequenceLabel(item), ' · ', item.archived ? t('已归档', 'Archived') : item.state === 'done' ? t('已办', 'Done') : item.state === 'current' ? t('当前', 'Current') : t('稍后', 'Pending'), ' · ', item.kind === 'agent-message' ? t('消息', 'Message') : t('宿主结算', 'Host settlement'), ' · ', item.agentName ?? item.sender), (0, react_1.createElement)('small', null, t('发送会话：', 'Sender session: '), item.senderSessionId, item.senderCreatedAt !== undefined && t(' · 创建时间 ', ' · Created ') + new Date(item.senderCreatedAt).toLocaleString()), item.delivery === 'uncertain' ? (0, react_1.createElement)('strong', { role: 'alert' }, t('交接不明，待人工核对原生记录，勿重发。', 'Uncertain handoff. Check native records manually. Do not resend.'))
        : (0, react_1.createElement)('small', null, item.delivery === 'notice' ? t('短通知', 'Short notice') : t('原生投递', 'Native delivery')), (0, react_1.createElement)('small', null, item.continuable === false ? t('不可续聊', 'Cannot continue')
        : item.continuable !== true ? t('续聊能力未核实', 'Continuation unverified')
            : item.replyTo ? t('可续聊 · send_message 的 agent：', 'Continuable · send_message agent: ') + item.replyTo.agent
                : t('可续聊 · 回信地址未核实', 'Continuable · Reply address unverified')), item.kind === 'subagent-settled' && (0, react_1.createElement)('small', null, t('停止原因：', 'Stop reason: '), item.stopReason || t('未核实', 'Unverified')), item.summary && (0, react_1.createElement)('div', { style: { whiteSpace: 'pre-wrap' } }, t('结算摘要：', 'Settlement summary: '), item.summary), (0, react_1.createElement)('details', null, (0, react_1.createElement)('summary', null, t('原件与版本', 'Original & version')), (0, react_1.createElement)('div', null, item.messageId, ' · ', exact(item), ' · r', item.stateRevision), item.enqueuedAt !== undefined && (0, react_1.createElement)('div', null, t('入队：', 'Queued: '), new Date(item.enqueuedAt).toLocaleString()), item.receivedAt !== undefined && (0, react_1.createElement)('div', null, t('接收：', 'Received: '), new Date(item.receivedAt).toLocaleString())), canReadFacts && !!item.responsibilities?.length && (0, react_1.createElement)('div', null, (0, react_1.createElement)('strong', null, t('入队时责任', 'At arrival')), item.responsibilities.map((link, index) => (0, react_1.createElement)('div', { key: index }, link.workflowId, ' / ', link.localTicketId, ' · ', link.generation !== null ? 'T ' + link.generation : t('无 T', 'No T'), link.lastGeneration !== undefined && t('（上次代次 ', ' (last generation ') + link.lastGeneration + t('）', ')'), ' · ', link.role, link.slot !== link.role && ' / ' + link.slot, t(' · 委派版本 ', ' · Delegation '), link.delegationVersion, ' · r', link.revision))), item.previousBySender?.basis === 'same-sender' && (0, react_1.createElement)('small', null, t('同一发送者的上一件：#', 'Previous from same sender: #'), sequenceLabel(item.previousBySender), ' · ', item.previousBySender.messageId, t('。仅同一发送者，不证明同次运行或回复关系。', '. Same sender only; not proof of the same run or a reply.')), item.returnRef && (0, react_1.createElement)('div', null, t('回流条件：', 'Return condition: '), item.returnRef), item.basisRef && (0, react_1.createElement)('div', null, t('依据：', 'Basis: '), item.basisRef), item.unavailable ? (0, react_1.createElement)('span', null, t('原件不可取，请查原渠道后刷新：', 'Original unavailable. Check source and refresh: '), item.unavailable)
        : item.blocks.map(({ text }, i) => (0, react_1.createElement)('pre', { key: i, 'data-delivery': 'block', style: { margin: 0, borderInlineStart: field.border, paddingInlineStart: 8, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', font: 'inherit' } }, text)), writable && !item.archived && item.state !== 'done' && !item.unavailable && (0, react_1.createElement)('label', null, (0, react_1.createElement)('input', { type: 'checkbox', 'data-delivery': 'select', checked: picked.includes(exact(item)),
        onChange: () => choose(before => before.includes(exact(item)) ? before.filter(k => k !== exact(item)) : [...before, exact(item)]) }), t('选择此版本', 'Select this version')))), writable && page.total > 0 && (0, react_1.createElement)('div', { style: group }, (0, react_1.createElement)('label', null, t('回流条件引用（可选） ', 'Return reference (optional) '), (0, react_1.createElement)('input', { 'data-delivery': 'returnRef', style: field, maxLength: 256, value: returnRef, onChange: (e) => setReturn(e.target.value) })), (0, react_1.createElement)('span', null, t('已选 ', 'Selected '), selected.length, t(' 项。当前处理仅作书签；仅看全、已全部办完或明确无需处理才确认。', '. Current is a bookmark. Confirm only fully reviewed versions with all issues resolved or no action needed.')), tooLarge && (0, react_1.createElement)('span', { role: 'alert' }, t('本批回执可能超过 8 KiB，请减少选择，分批确认。尚未提交。', 'This receipt could exceed 8 KiB. Select fewer items per batch. Nothing submitted.')), (0, react_1.createElement)('div', { style: line }, button('current', t('当前处理', 'Current'), () => void update('current'), disabled), button('pending', t('稍后处理', 'Pending'), () => void update('pending'), disabled), button('done', t('确认已办', 'Confirm done'), () => void update('done'), disabled)))));
}

},
"src/client-delivery-map.ts":function(require,module,exports){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.deliveryBlue = void 0;
exports.mappedCounts = mappedCounts;
exports.mappedLabel = mappedLabel;
exports.isDeliveryFilter = isDeliveryFilter;
exports.deliveryStatus = deliveryStatus;
exports.openDeliveryDocument = openDeliveryDocument;
exports.DeliveryPath = DeliveryPath;
exports.DeliveryRows = DeliveryRows;
const react_1 = require("react");
function mappedCounts(map, t) {
    const batch = map.sources.map(item => item.batch).join(' / ');
    return batch + ' · ' + (map.used === null ? t('进度未知', 'Progress unknown') : t(`共 ${map.rows.length} 个节点`, `${map.rows.length} nodes`));
}
function mappedLabel(map, t) {
    return 'T ' + (map.used === null ? t('未知', 'unknown') : map.used + (map.capacity === null ? '' : '/' + map.capacity));
}
function isDeliveryFilter(key) {
    return key === 'completed' || key === 'inProgress' || key === 'blocked';
}
exports.deliveryBlue = 'var(--wf-active, var(--dsw-alias-state-business-primary, #2563eb))';
const muted = 'var(--dsw-alias-label-secondary, inherit)';
const warning = 'var(--wf-blocked, var(--dsw-alias-state-warn-label, inherit))';
const border = '1px solid var(--dsw-alias-border-l2)';
function deliveryStatus(status, t) {
    switch (status) {
        case 'blocked': return { label: t('阻塞', 'Blocked'), title: t('阻塞节点', 'Blocked nodes'), color: warning,
            hint: t('暂停或遇到阻碍的节点。暂停不自动释放 T。', 'Paused or blocked work. A pause does not release T.') };
        case 'inProgress': return { label: t('进行中', 'In progress'), title: t('进行中节点', 'Nodes in progress'), color: exports.deliveryBlue,
            hint: t('正在办理或已签收待归还的节点，不含阻塞项。', 'Active work, including accepted nodes awaiting return. Blocked nodes are separate.') };
        case 'completed': return { label: t('完成', 'Done'), title: t('已完成节点', 'Completed nodes'), color: 'var(--wf-completed, var(--dsw-alias-state-success-primary, inherit))',
            hint: t('交付文档已记录归还，这些节点不再占用文档 T。', 'The document records these nodes as returned. They no longer occupy document T.') };
    }
}
const meta = { color: muted, fontSize: '12px', lineHeight: 1.6 };
const wrap = { display: 'flex', flexWrap: 'wrap', gap: '3px 10px', alignItems: 'baseline', minWidth: 0 };
const labelStyle = { fontSize: '12px', fontWeight: 600, color: muted };
const card = { border, borderRadius: 10, padding: '10px 12px', minWidth: 0, background: 'var(--dsw-alias-bg-base, transparent)' };
const grid = { display: 'grid', gap: 8, minWidth: 0, overflowWrap: 'anywhere' };
const summary = { ...meta, cursor: 'pointer', width: 'fit-content', maxWidth: '100%' };
// Mappings are relative to the workspace's main folder, not a session's moving cwd.
// Use DSH's session file address grammar: the native viewer authorizes the read.
function openDeliveryDocument(ctx, sessionId, workspaceId, source) {
    try {
        if (ctx.sidebarRight.mounted.getSnapshot() !== sessionId)
            return false;
        const workspaces = ctx.get('workspaces', false);
        const workspace = workspaces?.list.getSnapshot().items.find(row => row.workspaceId === workspaceId);
        if (!workspace?.sessionIds.some(id => id === sessionId) || !workspace.path)
            return false;
        const parts = source.split('/');
        if (parts.at(-1) !== 'delivery.md' || parts.some(part => !part || part === '.' || part === '..' || part.includes('\\')))
            return false;
        const root = workspace.path.replaceAll('\\', '/').replace(/\/+$/, '');
        const encode = (segment) => encodeURIComponent(segment).replace(/%3A/gi, ':');
        const path = [...root.split('/'), ...parts].map(encode).join('/');
        ctx.sidebarRight.openResource(`dsh-resource://file/session/${encode(sessionId)}/${path}`, { destination: 'sidebar' });
        return true;
    }
    catch {
        return false;
    }
}
function DeliveryPath({ source, open, t }) {
    const [failed, setFailed] = (0, react_1.useState)(false);
    if (!open)
        return (0, react_1.createElement)('code', { style: meta }, source);
    return (0, react_1.createElement)('span', null, (0, react_1.createElement)('button', { type: 'button', 'data-wf-path': '',
        title: t('在右侧栏打开文档', 'Open document in the right sidebar'), onClick: () => setFailed(!open(source)),
    }, (0, react_1.createElement)('code', null, source)), failed ? (0, react_1.createElement)('span', { role: 'status' }, t('无法打开文档，请检查当前会话和工作区。', 'Cannot open document. Check the session and workspace.')) : null);
}
function NodeCard({ row, t, receipt }) {
    const state = isDeliveryFilter(row.status) ? deliveryStatus(row.status, t) : { label: t('未开始', 'Not started'), color: muted };
    const blocked = row.status === 'blocked';
    return (0, react_1.createElement)('article', { style: card }, (0, react_1.createElement)('div', { style: { ...wrap, justifyContent: 'space-between' } }, (0, react_1.createElement)('h5', { style: { ...wrap, margin: 0, fontWeight: 650, fontSize: '14px', lineHeight: 1.5 } }, (0, react_1.createElement)('span', { style: row.title ? labelStyle : undefined }, row.batch + '/' + row.node), row.title), (0, react_1.createElement)('span', { style: { ...labelStyle, color: state.color } }, state.label)), (0, react_1.createElement)('div', { style: { ...wrap, ...meta, marginTop: 3 } }, row.owner ? (0, react_1.createElement)('span', null, t('负责人 ', 'Owner ') + row.owner) : null, (0, react_1.createElement)('span', null, row.held ? t('占用 T', 'Holds T') : t('未占用', 'Not held')), (0, react_1.createElement)('span', null, t('阶段 ', 'Stage '), (0, react_1.createElement)('code', { style: { fontSize: 'inherit' } }, row.stage))), row.reason || blocked ? (0, react_1.createElement)('p', { style: { margin: '7px 0 0', fontSize: '13px', lineHeight: 1.6 } }, (0, react_1.createElement)('strong', { style: { color: blocked ? warning : muted, marginInlineEnd: 8 } }, blocked ? t('阻塞原因', 'Blocker') : t('说明', 'Note')), (0, react_1.createElement)('span', null, row.reason || t('文档未注明', 'Not recorded in the document'))) : null, (0, react_1.createElement)('details', { style: { marginTop: 5 } }, (0, react_1.createElement)('summary', { style: summary }, t('标识与回执', 'Identifiers and receipt')), (0, react_1.createElement)('div', { style: { ...wrap, ...meta } }, (0, react_1.createElement)('code', null, row.workflowId + ' · ' + row.localTicketId), receipt)));
}
function deliveryNodes(map, t, filter, host, openSource) {
    return map.sources.map(source => {
        const rows = map.rows.filter(row => row.batch === source.batch && (filter === 'all' || (filter === 'T' ? row.held : row.status === filter)));
        if (isDeliveryFilter(filter) && !rows.length && source.status === 'current')
            return null;
        return (0, react_1.createElement)('section', { key: source.batch, style: grid }, (0, react_1.createElement)('div', { style: wrap }, (0, react_1.createElement)('h4', { style: { margin: 0, fontWeight: 650, fontSize: '14px' } }, source.batch), source.revision !== null ? (0, react_1.createElement)('span', { style: meta }, t('修订 ', 'Rev. ') + source.revision) : null, (0, react_1.createElement)('details', { style: { minWidth: 0 } }, (0, react_1.createElement)('summary', { style: summary }, t('文档来源', 'Document source')), (0, react_1.createElement)(DeliveryPath, { key: source.source, source: source.source, open: source.status === 'current' ? openSource : undefined, t }), source.readAt !== null ? (0, react_1.createElement)('div', { style: meta }, (0, react_1.createElement)('time', { dateTime: new Date(source.readAt).toISOString() }, t('读取于 ', 'Read at ') + new Date(source.readAt).toLocaleString())) : null)), source.status !== 'current' ? (0, react_1.createElement)('p', { role: 'status' }, source.status === 'stale'
            ? t('版本过期或节点清单变化，占位未知。请核对文档和绑定。', 'Stale revision or a changed roster. Occupancy unknown; check the binding.')
            : t('未能读取有效记录，占位未知。请检查路径、格式与权限。', 'Occupancy unknown. Check the file, format and permissions.'))
            : rows.length === 0 ? (0, react_1.createElement)('p', { style: meta }, t('这一版没有在办节点。', 'No held nodes in this revision.'))
                : rows.map(row => (0, react_1.createElement)(NodeCard, { key: row.node, row, t, receipt: host(row) })));
    });
}
function heading(title, hint, color) {
    return (0, react_1.createElement)('header', { style: { borderInlineStart: '3px solid ' + color, paddingInlineStart: 10 } }, (0, react_1.createElement)('h3', { style: { margin: 0, fontSize: '16px', fontWeight: 650, lineHeight: 1.45 } }, title), (0, react_1.createElement)('p', { style: { ...meta, margin: '3px 0 0' } }, hint));
}
function DeliveryRows({ map, t, filter, openSource, leases, windowReadAt, other }) {
    const key = (row) => JSON.stringify([row.workflowId, row.localTicketId]);
    const byHandle = leases && new Map(leases.map(row => [key(row), row]));
    const missing = byHandle ? map.rows.filter(row => row.held && !byHandle.get(key(row))?.held).length : 0;
    const unmapped = other?.filter(row => row.value.progress?.status === 'in-progress' || row.value.progress?.status === 'blocked') ?? [];
    const pending = map.rows.filter(row => !row.held && byHandle?.get(key(row))?.held);
    const host = (row) => {
        if (!byHandle)
            return (0, react_1.createElement)('span', null, t('宿主回执未知', 'Host receipt unknown'));
        const match = byHandle.get(key(row));
        if (row.held && !match?.held)
            return (0, react_1.createElement)('span', { 'data-host-match': 'missing' }, t('未见宿主占位', 'No matching host lease'));
        if (!match?.held)
            return null;
        return (0, react_1.createElement)('span', null, (row.held ? t('宿主第 ', 'Host generation ') : t('待放位 · 宿主第 ', 'Check release · host generation '))
            + match.generation + t(' 代', ''));
    };
    if (isDeliveryFilter(filter)) {
        const { hint, title } = deliveryStatus(filter, t);
        const count = map.progress?.[filter];
        return (0, react_1.createElement)('div', { style: grid }, (0, react_1.createElement)('p', { style: { ...meta, margin: 0 } }, hint), count === undefined ? (0, react_1.createElement)('p', { role: 'status' }, t('进度未知，请核对交付文档及绑定。', 'Progress unknown. Check the document and binding.'))
            : count === 0 ? (0, react_1.createElement)('p', { role: 'status' }, t(`当前没有${title}。`, 'No matching nodes in the current revision.'))
                : deliveryNodes(map, t, filter, host, openSource));
    }
    const heldOnly = filter === 'T';
    return (0, react_1.createElement)('section', { 'aria-label': heldOnly ? t('文档占位', 'Document occupancy') : t('映射的任务引用', 'Mapped references'), style: grid }, heading(heldOnly ? t('文档占位 · 仅在办', 'Document occupancy · held only')
        : t('文档任务引用', 'Document references') + (map.used === null ? t(' · 覆盖未知', ' · coverage unknown')
            : t(' · 全部 ' + map.rows.length + ' 个节点', ' · all ' + map.rows.length + ' nodes')), t('只读快照 · 可能滞后；以最新交付文档为准。', 'Read-only snapshot · may lag. Check the current delivery document.'), exports.deliveryBlue), (0, react_1.createElement)('div', { style: wrap }, (0, react_1.createElement)('strong', { style: { color: exports.deliveryBlue } }, mappedLabel(map, t)), byHandle ? (0, react_1.createElement)('span', { style: meta }, t('宿主回执 · ', 'Host leases · '), windowReadAt === undefined ? t('读取时间未知', 'read time unknown') : (0, react_1.createElement)('time', { 'data-host-read-at': '', dateTime: new Date(windowReadAt).toISOString() }, t('读取于 ', 'read at ') + new Date(windowReadAt).toLocaleString())) : null), missing ? (0, react_1.createElement)('div', { role: 'status', style: { fontSize: '12px', color: warning } }, missing + t(' 项未对上宿主占位。两边不相加，不能据此补派。', ' without matching host leases. Do not add these counts or infer capacity.')) : null, unmapped.length ? (0, react_1.createElement)('div', { 'data-unmapped': '' }, (0, react_1.createElement)('strong', null, t('未映射的在办报告 · 待核，不计入文档 T', 'Unmapped active reports · check separately, excluded from document T')), unmapped.map(row => (0, react_1.createElement)('div', { key: key(row) }, row.workflowId + ' · ' + row.localTicketId, byHandle?.get(key(row))?.held ? t(' · 宿主持有', ' · host lease held') : byHandle ? t(' · 未见宿主占位', ' · no matching lease') : t(' · 宿主未知', ' · host unknown')))) : null, heldOnly && pending.length ? (0, react_1.createElement)('div', { 'data-pending-release': '' }, (0, react_1.createElement)('strong', null, t('文档未占用 · 宿主仍持有', 'Not held in document · still held on host')), pending.map(row => (0, react_1.createElement)('div', { key: key(row) }, row.batch + '/' + row.node + ' · ' + row.workflowId + ' · ' + row.localTicketId + ' · ', host(row)))) : null, deliveryNodes(map, t, filter, host, openSource));
}

},
"src/client-delivery-settings.ts":function(require,module,exports){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.useSettingsConnection = useSettingsConnection;
exports.InboxSettingsCard = InboxSettingsCard;
const react_1 = require("react");
const client_settings_navigation_js_1 = require("./client-settings-navigation.js");
const read_wait_js_1 = require("./controls/read-wait.js");
const line = { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', minWidth: 0 };
function useSettingsConnection(connection) {
    const [online, setOnline] = (0, react_1.useState)(() => !connection || !!connection.getSnapshot());
    const [epoch, advance] = (0, react_1.useState)(0);
    (0, react_1.useLayoutEffect)(() => {
        const offline = () => setOnline(false);
        const refresh = () => { setOnline(!connection || !!connection.getSnapshot()); advance(n => n + 1); };
        const unsubscribe = connection?.subscribe(refresh);
        const browser = globalThis.window;
        browser?.addEventListener('offline', offline);
        browser?.addEventListener('online', refresh);
        return () => {
            unsubscribe?.();
            browser?.removeEventListener('offline', offline);
            browser?.removeEventListener('online', refresh);
        };
    }, [connection]);
    return { online, epoch };
}
function InboxSettingsCard(props) {
    const { locale, workspaces, ready } = props;
    (0, react_1.useSyncExternalStore)(cb => locale?.subscribe?.(cb) ?? (() => { }), () => locale?.getSnapshot?.().active, () => undefined);
    const t = (zh, en) => locale?.resolveText({ zh, en }) ?? zh;
    const [id, choose] = (0, react_1.useState)();
    const { online, epoch } = useSettingsConnection(props.deliveryGeneration);
    // The two scopes share a CAS revision. A confirmed change makes the other view stale.
    const [globalTick, reloadGlobal] = (0, react_1.useState)(0);
    const [workspaceTick, reloadWorkspace] = (0, react_1.useState)(0);
    const selected = id === undefined ? workspaces.find(row => row.verified) : workspaces.find(row => row.workspaceId === id);
    const scopeTitle = (0, client_settings_navigation_js_1.workspaceTitles)(workspaces);
    const title = t('收件箱', 'Inbox');
    return (0, react_1.createElement)('section', { 'aria-label': title, 'data-inbox-settings': '', style: props.style }, (0, react_1.createElement)('h4', null, title), (0, react_1.createElement)('label', { style: line }, t('工作区', 'Workspace'), (0, react_1.createElement)('select', { 'data-inbox-workspace': '', style: props.select, value: selected?.workspaceId ?? '', disabled: !ready || !workspaces.length,
        onChange: (event) => choose(event.target.value) }, !selected && (0, react_1.createElement)('option', { value: '' }, t('请选择工作区', 'Choose a workspace')), workspaces.map(row => (0, react_1.createElement)('option', { key: row.workspaceId, value: row.workspaceId }, scopeTitle(row))))), !online ? (0, react_1.createElement)('div', { role: 'alert' }, t('连接已断开，重连后请核对设置。', 'Disconnected. Check settings after reconnecting.'))
        : ready && selected?.verified ? (0, react_1.createElement)(InboxScope, { ...props, t, key: JSON.stringify([epoch, selected.workspaceId]), workspaceId: selected.workspaceId,
            workspace: selected, refresh: workspaceTick, invalidatePeer: () => reloadGlobal(n => n + 1) })
            : (0, react_1.createElement)('p', { style: props.hint }, t('工作区未核实，请检查工作区列表。', 'Workspace not verified. Check the workspace list.')), online && (0, react_1.createElement)(InboxScope, { ...props, t, key: epoch, workspaceId: null, refresh: globalTick, invalidatePeer: () => reloadWorkspace(n => n + 1) }), (0, react_1.createElement)('h5', { style: { margin: '16px 0 0', fontSize: 14 } }, t('查阅与处理回件', 'Review and handle replies')), (0, react_1.createElement)('p', { style: props.hint }, t('在普通主会话的右栏「协作」中，进「未结回件」查看原件，进「在办与例外」查看申请和处置。若入口不可用，请到「责任与交付」核对本人查看原文、处置回件和查看事实的权限，以及申请相关角色授权。', 'In the main session’s right sidebar, choose Collaboration → Open inbox for replies or Work & exceptions for proposals and decisions. If unavailable, check Responsibility & delivery for operator access to originals, inbox updates and facts, and review role permissions for proposals.')), (0, react_1.createElement)('p', { style: props.hint }, t('在「未结回件」中按发送者查看，或进「归档管理」预览、恢复。自动归档按主会话单独设置，默认关闭；须先确认圈定普通待办。', 'In Open inbox, browse senders or choose Manage archives to preview and restore. Auto-archive is off by default per main session. Confirm ordinary pending items first.')), (0, react_1.createElement)('h5', { style: { margin: '16px 0 0', fontSize: 14 } }, t('接管权限与投递方式', 'Takeover permissions and routing')), (0, react_1.createElement)('p', { style: props.hint }, t('开启后，普通模式的主协调者默认可读取和处置本会话的直属回件。原有拒绝或撤权优先，操作员权限需单独授予。接管不授予责任权限，已办不代表例外已解决。', 'In ordinary mode, leads can read and update direct replies to their own session by default. Prior denials and revocations take precedence. Operator access requires a separate grant. Takeover grants no responsibility rights. Done does not resolve exceptions.')), (0, react_1.createElement)('p', { style: props.hint }, t('新主会话沿用此设置。已有会话从下一安全边界起对新件使用短通知，关闭后新件回到原生投递。在途消息不改道。', 'New main sessions inherit this choice. Existing sessions switch at the next safe boundary. New arrivals use short notices when enabled and native delivery when off. In-flight messages keep their route.')));
}
function InboxScope(props) {
    const { t, workspaceId, remote } = props;
    const global = workspaceId === null;
    const [session, choose] = (0, react_1.useState)('');
    const selected = props.workspace?.sessionIds?.includes(session) ? session : '';
    const [saved, setSaved] = (0, react_1.useState)();
    const [draft, setDraft] = (0, react_1.useState)(null);
    const [status, setStatus] = (0, react_1.useState)('loading');
    const [tick, reload] = (0, react_1.useState)(0);
    const active = (0, react_1.useRef)(null);
    // Timeout ends the UI wait only. A timed out write requires a fresh read.
    function request(signal, run) {
        return (0, read_wait_js_1.waitForAbort)(AbortSignal.any([signal, AbortSignal.timeout(10_000)]), run);
    }
    function confirm(value) {
        if (value.workspaceId !== workspaceId || !Number.isSafeInteger(value.revision) || value.revision < 0
            || typeof value.enabled !== 'boolean' && (global || value.enabled !== null)
            || value.source !== (global || value.enabled === null ? 'global' : 'workspace')
            || typeof value.configured !== 'boolean' || value.enabled !== null && value.enabled !== value.configured
            || value.effective !== (value.reason === null)
            || value.reason !== null && !Object.hasOwn(reasons, value.reason)
            || value.reason !== 'unverified' && value.configured !== (value.reason !== 'off'))
            throw new Error();
        setSaved(value);
        setDraft(value.enabled);
    }
    (0, react_1.useLayoutEffect)(() => {
        const scope = new AbortController();
        active.current = scope.signal;
        setSaved(undefined);
        setStatus('loading');
        void request(scope.signal, () => remote.readInboxSettings({ workspaceId })).then(result => {
            if (scope.signal.aborted)
                return;
            if (!result.ok)
                throw result.error;
            confirm(result.value);
            setStatus('ready');
        }).catch(() => { if (!scope.signal.aborted)
            setStatus('failed'); });
        return () => scope.abort();
    }, [remote, workspaceId, props.revision, props.refresh, tick]);
    const busy = status === 'loading' || status === 'saving';
    const unverified = !saved || status === 'unknown' || saved.reason === 'unverified';
    const readOnly = typeof remote.saveInboxSettings !== 'function' || saved?.reason === 'unverified';
    const locked = busy || readOnly || status === 'unknown';
    async function save() {
        const signal = active.current;
        if (!signal || signal.aborted || !saved || locked || draft === saved.enabled)
            return;
        setStatus('saving');
        try {
            const result = await request(signal, () => remote.saveInboxSettings({ workspaceId, enabled: draft, expectedRevision: saved.revision }));
            if (signal.aborted)
                return;
            if (!result.ok || result.value.enabled !== draft || result.value.revision <= saved.revision)
                throw new Error();
            confirm(result.value);
            setStatus('saved');
            props.invalidatePeer();
        }
        catch {
            if (!signal.aborted)
                setStatus('unknown');
        }
    }
    const reasons = {
        off: t('接管已关闭', 'Takeover off'),
        'workspace-disabled': t('请开启协作管理', 'Enable collaboration'),
        'decision-only': t('仅待你裁决模式，请改为完整协作', 'Decision-only mode. Enable full collaboration'),
        'record-disabled': t('请允许完整记录工具', 'Allow full record tool access'),
        unverified: t('工作区未核实', 'Workspace not verified'),
    };
    const label = global ? t('全局默认', 'Global default') : t('工作区设置', 'Workspace override');
    const on = t('开', 'On'), off = t('关', 'Off');
    const style = { ...props.select, padding: '6px 10px' };
    const dirty = status === 'ready' && saved && draft !== saved.enabled;
    const target = props.workspace ? (0, client_settings_navigation_js_1.workspaceTitles)(props.workspaces)(props.workspace) : label;
    return (0, react_1.createElement)('div', { 'data-inbox-scope': global ? 'global' : 'workspace', style: { borderTop: '1px solid var(--dsw-alias-border-l2)', marginTop: 16, paddingTop: 16 } }, props.workspace && (0, react_1.createElement)('div', { 'aria-label': t('当前收件箱', 'Current inbox'), role: 'group', style: { marginBottom: 12, overflowWrap: 'anywhere' } }, (0, react_1.createElement)('strong', null, t('当前收件箱', 'Current inbox')), t(' · 动态生效，无需重启', ' · Applies without a restart'), (0, react_1.createElement)('div', { role: 'status' }, (0, react_1.createElement)('bdi', null, props.workspace.label), ' · ', status === 'saving' || status === 'loading' ? t('核实中…', 'Checking…')
        : unverified ? t('工作区接管未核实', 'Workspace takeover unverified')
            : [status === 'saved' ? t('已保存。', 'Saved. ') : '', t('工作区接管：', 'Workspace takeover: '),
                saved.configured ? t('已开启', 'On') : t('已关闭', 'Off'),
                saved.source === 'global' ? t('（继承全局）', ' (inherited)') : t('（工作区独立设置）', ' (workspace override)'),
                saved.reason === null ? t(' · 合格主会话使用短通知', ' · Short notices for eligible main sessions')
                    : t(' · 原生投递', ' · Native delivery') + (saved.reason === 'off' ? '' : ' · ' + reasons[saved.reason])].join('')), !!props.workspace.sessionIds?.length && (0, react_1.createElement)('label', { style: line }, t('查看主会话', 'Inspect main session'), (0, react_1.createElement)('select', { 'aria-label': t('查看主会话', 'Inspect main session'), style: { ...props.select, maxWidth: '100%', minWidth: 0 },
        value: selected, onChange: (event) => choose(event.target.value) }, (0, react_1.createElement)('option', { value: '' }, t('仅看工作区', 'Workspace only')), props.workspace.sessionIds.map(id => {
        const titles = props.workspace?.sessionTitles;
        const name = titles && Object.hasOwn(titles, id) ? titles[id] : undefined;
        return (0, react_1.createElement)('option', { key: id, value: id }, name ? name + ' · ' + id : id);
    }))), selected && (0, react_1.createElement)('div', { 'aria-live': 'polite' }, t('所选会话新件：', 'New arrivals: '), busy ? t('核实中…', 'Checking…')
        : unverified ? t('接管状态未核实', 'Route unverified')
            : props.renderSession(selected, { workspaceId: props.workspace.workspaceId, blocked: saved.reason && reasons[saved.reason] })), (0, react_1.createElement)('small', { style: props.hint }, t('目标工作区 ID：', 'Target workspace ID: '), (0, react_1.createElement)('bdi', null, workspaceId))), (0, react_1.createElement)('div', { style: line }, (0, react_1.createElement)('h5', { style: { fontSize: 14, margin: 0 } }, label), saved && (0, react_1.createElement)('select', { 'data-inbox-setting': '', 'aria-label': label, style: props.select, disabled: locked, value: draft === null ? 'inherit' : draft ? 'on' : 'off',
        onChange: (e) => { setDraft(e.target.value === 'inherit' ? null : e.target.value === 'on'); setStatus('ready'); } }, !global && (0, react_1.createElement)('option', { value: 'inherit' }, t('继承全局', 'Inherit')), (0, react_1.createElement)('option', { value: 'on' }, on), (0, react_1.createElement)('option', { value: 'off' }, off)), (0, react_1.createElement)('button', { type: 'button', 'data-inbox-save': '', style, disabled: !saved || locked || draft === saved.enabled, onClick: save }, global ? t('保存全局默认', 'Save global default') : t('保存工作区设置', 'Save workspace setting')), (0, react_1.createElement)('button', { type: 'button', 'data-inbox-reload': '', style, disabled: busy, onClick: () => reload(n => n + 1) }, t('重读', 'Reload'))), dirty && (0, react_1.createElement)('p', { style: props.hint, 'aria-live': 'polite' }, t('未保存 · ', 'Unsaved · '), (0, react_1.createElement)('bdi', null, target), ' · ', draft === null ? t('继承全局', 'Inherit') : draft ? on : off, t('。切换工作区、重读、保存普通策略或另一范围的设置，都会重置此草稿。', '. Switching workspaces, reloading, or saving general policy or another scope resets this draft.')), busy && (0, react_1.createElement)('progress'), saved && readOnly && (0, react_1.createElement)('div', null, t('只读。请检查工作区及插件版本后重读。', 'Read only. Check the workspace and plugin version, then reload.')), status === 'failed' && (0, react_1.createElement)('div', { role: 'alert' }, t('收件箱设置不可用。请检查连接和插件版本后重读。', 'Inbox settings unavailable. Check the connection and plugin version, then reload.')), status === 'unknown' ? (0, react_1.createElement)('div', { role: 'alert' }, t('保存未确认，配置可能已变更，请重读核对。', 'Save unconfirmed. Settings may have changed. Reload to verify.'))
        : global && saved && (0, react_1.createElement)('div', { role: 'status' }, status === 'saved' && t('已保存。', 'Saved. '), t('配置：', 'Configured: '), saved.configured ? on : off, t(' · 来源：全局默认', ' · Source: global default'), saved.reason === null ? t(' · 合格主会话使用短通知，仍须逐会话核权', ' · Short notices for eligible main sessions, subject to session access checks')
            : [t(' · 原生投递', ' · Native delivery'), reasons[saved.reason]].join(' · ')));
}

},
"src/client-delivery.ts":function(require,module,exports){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.deliveryEligible = deliveryEligible;
exports.hasDelivery = hasDelivery;
exports.operationId = operationId;
exports.DeliveryPolicySettings = DeliveryPolicySettings;
exports.DeliverySelector = DeliverySelector;
exports.DeliverySettings = DeliverySettings;
exports.InboxRoute = InboxRoute;
exports.DeliveryPanel = DeliveryPanel;
const react_1 = require("react");
const client_task_progress_js_1 = require("./client-task-progress.js");
const read_wait_js_1 = require("./controls/read-wait.js");
const remote_contract_js_1 = require("./controls/remote-contract.js");
const remote_contract_js_2 = require("./controls/remote-contract.js");
const client_delivery_settings_js_1 = require("./client-delivery-settings.js");
const client_delivery_inbox_js_1 = require("./client-delivery-inbox.js");
const actors = ['lead', 'operator', 'member'];
const field = { color: 'inherit', font: 'inherit', background: 'var(--dsw-alias-bg-base, Canvas)', border: '1px solid var(--dsw-alias-border-primary, ButtonBorder)', borderRadius: 6, padding: '5px 8px', maxWidth: '100%', boxSizing: 'border-box' };
const group = { display: 'grid', gap: 10, paddingBlock: 12, minWidth: 0, overflowWrap: 'anywhere' };
const line = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 };
const tag = (name) => ({ 'data-delivery': name });
const button = (name, label, onClick, disabled = false) => {
    const tab = name === 'facts' || name === 'inbox';
    const style = { ...field, cursor: disabled ? 'default' : 'pointer', opacity: disabled && !tab ? 0.55 : 1,
        ...(tab && disabled && { border: '1px solid var(--dsw-alias-state-business-primary, currentColor)' }) };
    return (0, react_1.createElement)('button', { ...tag(name), style, type: 'button', disabled, onClick, ...(tab && { 'aria-pressed': disabled }) }, label);
};
const note = (text) => (0, react_1.createElement)('span', { role: 'status' }, text);
function useText(locale) {
    (0, react_1.useSyncExternalStore)(cb => locale?.subscribe(cb) ?? (() => { }), () => locale?.getSnapshot().active, () => undefined);
    return (zh, en) => locale?.resolveText({ zh, en }) ?? zh;
}
function deliveryEligible(view, id) {
    const { instance, caller, policy } = view;
    return view.sessionId === id && instance.ownerSessionId === id && caller.kind === 'user' && caller.sessionId === null
        && !view.team && policy.workspaceVerified && policy.collaborationEnabled && !policy.decisionOnly;
}
function hasDelivery(remote) { return typeof remote.deliverySettings === 'function'; }
// Only Typert supplies the transport result. The service payload has no model-tool envelope.
async function call({ remote, sessionId }, method, request, lifetime) {
    lifetime.throwIfAborted();
    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(), 10_000);
    const stop = () => timeout.abort();
    lifetime.addEventListener('abort', stop);
    try {
        const result = await (0, read_wait_js_1.waitForAbort)(timeout.signal, () => remote[method]({ sessionId, request }, timeout.signal));
        if (!result.ok)
            throw result.error;
        return result.value;
    }
    finally {
        clearTimeout(timer);
        lifetime.removeEventListener('abort', stop);
    }
}
function operationId() {
    // getRandomValues also works on the original Web client's HTTP origin.
    return 'ui-' + Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
}
function valid(n) { return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0; }
function checkAccess(a, workspaceId) {
    if (!valid(a.policyRevision) || typeof a.workspaceId !== 'string' || !a.workspaceId.trim()
        || a.workspaceId !== workspaceId || !['session', 'global', 'workspace', 'none'].includes(a.source))
        throw new Error();
    const rights = a.supportedRights ?? remote_contract_js_1.DELIVERY_LEGACY_RIGHTS;
    if (!Array.isArray(rights) || !remote_contract_js_1.DELIVERY_LEGACY_RIGHTS.every(k => rights.includes(k)))
        throw new Error();
    (0, remote_contract_js_2.parseDeliveryPolicy)({ enabled: a.enabled, level: a.level, grants: a.grants });
    if (typeof a.leadRef !== 'string' || !a.leadRef
        || !valid(a.grantRevision) || !(valid(a.startSeq) || (!a.enabled && a.startSeq === null))
        || a.eligible !== undefined && typeof a.eligible !== 'boolean'
        || a.takeover !== undefined && typeof a.takeover !== 'boolean'
        || actors.some(role => a.grants[role].some(k => !rights.includes(k))))
        throw new Error();
    return a;
}
function useLifetime() {
    const current = (0, react_1.useRef)(null);
    (0, react_1.useLayoutEffect)(() => {
        const scope = new AbortController();
        current.current = scope;
        return () => scope.abort();
    }, []);
    return current;
}
function DeliveryPolicySettings(props) {
    const { locale, workspaceId, verified, remote } = props;
    const { online, epoch } = (0, client_delivery_settings_js_1.useSettingsConnection)(props.deliveryGeneration);
    const t = useText(locale);
    const [tick, reload] = (0, react_1.useState)(0);
    return (0, react_1.createElement)('section', { style: group }, (0, react_1.createElement)('small', null, workspaceId ?? t('全局默认', 'Global default'), ' · ', t('独立确认并保存。切换范围、断线或退出会丢弃草稿。', 'Save separately. Changing scope, disconnecting or leaving discards the draft.')), online && verified && typeof remote.readDeliveryPolicy === 'function' && typeof remote.saveDeliveryPolicy === 'function'
        ? (0, react_1.createElement)(PolicyEditor, { ...props, t, key: JSON.stringify([workspaceId, tick, epoch]) }) : unavailable(t), button('policy-reload', t('重读策略并放弃草稿', 'Reload policy and discard draft'), () => reload(n => n + 1)));
}
function DeliverySelector(props) {
    const { ids, label, render, locale, workspaceId, verified } = props;
    const { online, epoch } = (0, client_delivery_settings_js_1.useSettingsConnection)(props.deliveryGeneration);
    const t = useText(locale);
    const [id, choose] = (0, react_1.useState)('');
    const selected = ids.includes(id) ? id : '';
    return (0, react_1.createElement)('section', { ...tag('settings'), style: group, key: JSON.stringify([workspaceId, epoch]) }, (0, react_1.createElement)('small', null, t('按主会话单独保存。切换范围或会话、断线或退出会丢弃草稿。', 'Save per main session. Changing scope or session, disconnecting or leaving discards the draft.')), (0, react_1.createElement)('label', null, t('主会话 ', 'Main session '), (0, react_1.createElement)('select', { ...tag('session'), style: field, value: selected, onChange: (event) => choose(event.target.value) }, (0, react_1.createElement)('option', { value: '' }, t('请选择…', 'Select…')), ids.map(key => (0, react_1.createElement)('option', { key, value: key }, label(key))))), !online || !verified ? unavailable(t) : selected && render(selected));
}
function unavailable(t) {
    return (0, react_1.createElement)('div', { role: 'alert', ...tag('policy-unavailable') }, t('交付策略不可用，请检查连接、工作区和插件版本后重读。', 'Delivery policy unavailable. Check the connection, workspace and plugin version, then reload.'));
}
function pinChoice(t, prefix, pin, setPin, global = false) {
    return (0, react_1.createElement)('label', null, (0, react_1.createElement)('input', { ...tag(prefix + 'override'), type: 'checkbox', checked: pin, onChange: () => setPin(!pin) }), global ? t('将关闭明确保存为全局默认', 'Explicitly save Off as the global default') : t('即使值相同，也单独保存整组，不跟随上级', 'Save the entire group independently even if unchanged. Stop inheriting.'));
}
function differs(a, b) {
    return a.enabled !== b.enabled || a.level !== b.level
        || actors.some(role => remote_contract_js_1.DELIVERY_RIGHTS.some(k => a.grants[role].includes(k) !== b.grants[role].includes(k)));
}
const emptyPolicy = { enabled: false, level: 'L0', grants: { lead: [], operator: [], member: [] } };
function PolicyEditor({ remote, workspaceId, t }) {
    const [saved, accept] = (0, react_1.useState)();
    const [draft, set] = (0, react_1.useState)(emptyPolicy);
    const [pin, setPin] = (0, react_1.useState)(false);
    const [inherit, preview] = (0, react_1.useState)();
    const [status, change] = (0, react_1.useState)('ready');
    const lifetime = useLifetime();
    (0, react_1.useLayoutEffect)(() => {
        const scope = new AbortController();
        accept(undefined);
        change('ready');
        setPin(false);
        preview(undefined);
        void readPolicy(remote, workspaceId, scope.signal).then(view => {
            if (!scope.signal.aborted) {
                accept(view);
                set(view.policy ?? emptyPolicy);
            }
        }).catch(() => { if (!scope.signal.aborted)
            accept(null); });
        return () => scope.abort();
    }, [remote, workspaceId]);
    if (!saved)
        return saved === null ? unavailable(t) : (0, react_1.createElement)('progress');
    const global = workspaceId === null;
    const local = saved.source === (global ? 'global' : 'workspace');
    const changed = differs(draft, saved.policy ?? emptyPolicy);
    const dirty = pin || !!inherit || changed;
    const locked = status === 'busy' || status === 'unknown';
    async function restore() {
        if (!saved || locked)
            return;
        if (inherit) {
            preview(undefined);
            change('ready');
            return;
        }
        const signal = lifetime.current.signal;
        change('busy');
        try {
            const parent = global ? { source: 'none', policy: null } : await readPolicy(remote, null, signal, saved.revision);
            if (!signal.aborted) {
                preview(parent);
                change('ready');
            }
        }
        catch {
            if (!signal.aborted)
                change('unknown');
        }
    }
    async function save() {
        if (!saved || locked || !dirty)
            return;
        const signal = lifetime.current.signal;
        change('busy');
        try {
            const result = await (0, read_wait_js_1.waitForAbort)(AbortSignal.any([signal, AbortSignal.timeout(10_000)]), () => remote.saveDeliveryPolicy({
                workspaceId, expectedRevision: saved.revision, policy: inherit ? null : draft, confirmed: true,
            }));
            if (signal.aborted || !result.ok)
                throw new Error();
            const view = checkedPolicy(result.value, workspaceId);
            const expected = inherit ? inherit.policy : draft;
            if (view.revision <= saved.revision || view.source !== (inherit?.source ?? (global ? 'global' : 'workspace'))
                || (expected === null ? view.policy !== null : !view.policy || differs(expected, view.policy)))
                throw new Error();
            accept(view);
            set(view.policy ?? emptyPolicy);
            setPin(false);
            preview(undefined);
            change('saved');
            for (const invalidate of invalidations)
                invalidate(null);
        }
        catch {
            if (!signal.aborted)
                change('unknown');
        }
    }
    return (0, react_1.createElement)('fieldset', { disabled: locked, style: { ...group, margin: 0, border: 0, padding: 0 } }, (0, react_1.createElement)('legend', { ...tag('policy-source'), style: { fontWeight: 600 } }, status === 'unknown' ? t('未核实 · 上次来源：', 'Unverified · Last source: ') : t('来源：', 'Source: '), sourceName(t, saved.source), saved.policy && [' · ', saved.policy.enabled ? t('已开启', 'Enabled') : t('已关闭', 'Disabled'), ' · ', saved.policy.level], ' · r', saved.revision), global ? t('适用于未覆盖的工作区及其继承策略的普通主会话。', 'Applies to inheriting main sessions in ordinary mode across workspaces without overrides.')
        : t('适用于本工作区内无会话例外的普通主会话。', 'Applies to ordinary main sessions without exceptions in this workspace.'), (0, react_1.createElement)('strong', null, t('整组覆盖，包括关闭。权限仅限各自会话，不复制身份或历史；收件接管另设，撤销协调者原文或处置权将阻止接管。', 'Replaces the entire group, including Off. Original access and updates apply per session. No identity or history is copied. Inbox takeover is separate and requires lead access to originals and updates.')), local && button('policy-inherit', inherit ? t('取消恢复', 'Cancel restore')
        : global ? t('清除全局默认', 'Clear global default') : t('恢复继承', 'Restore inheritance'), restore, locked), inherit ? (0, react_1.createElement)(Preview, { t, view: inherit, global }) : grantFields(t, draft, value => { set(value); change('ready'); }, saved.supportedRights, 'policy-'), !local && !changed && pinChoice(t, 'policy-', pin, value => { setPin(value); change('ready'); }, global), dirty && !locked && note(t('草稿 · 尚未授权', 'Draft · not applied')), button('policy-save', t('确认并保存策略', 'Confirm and save policy'), save, !dirty || locked), status === 'busy' ? (0, react_1.createElement)('progress') : status === 'saved' ? note(t('策略已保存。', 'Policy saved.'))
        : status === 'unknown' ? (0, react_1.createElement)('div', { role: 'alert' }, t('冲突或保存未确认，请重读核对。', 'Conflict or save unconfirmed. Reload to verify.')) : null);
}
function DeliverySettings(props) {
    const t = useText(props.locale);
    const { access: saved, reload, generation } = useAccess(props);
    const [confirmed, set] = (0, react_1.useState)();
    return (0, react_1.createElement)('div', { style: group }, saved ? (0, react_1.createElement)(DeliveryDraft, { ...props, key: JSON.stringify([generation, saved.workspaceId, saved.policyRevision, saved.source, saved.leadRef, saved.grantRevision, saved.enabled, saved.takeover, saved.supportedRights]), saved,
        onSave: ({ grantRevision, policyRevision, leadRef }) => set({ grantRevision, policyRevision, leadRef }),
        confirmed: confirmed?.grantRevision === saved.grantRevision && confirmed.policyRevision === saved.policyRevision && confirmed.leadRef === saved.leadRef })
        : saved === null ? note(t('暂时无法确认授权。', 'Authorization unavailable.')) : (0, react_1.createElement)('progress'), button('reload', t('重读并放弃草稿', 'Reload and discard draft'), () => { set(undefined); reload(n => n + 1); }));
}
function sourceName(t, source) {
    return { session: t('会话例外', 'Session exception'), workspace: t('工作区覆盖', 'Workspace override'),
        global: t('全局默认', 'Global default'), none: t('未配置', 'Not configured') }[source];
}
function vocabulary(t) {
    const roles = { lead: t('协调者', 'Lead'), operator: t('本人（操作员）', 'Me (operator)'), member: t('成员（限所派范围）', 'Member (assigned scope)') };
    const labels = { facts: t('查看事实', 'Read facts'), link: t('关联、换手和结束', 'Link, transfer & end'), report: t('报告例外', 'Report exceptions'), inboxBody: t('查看原文', 'Read originals'), inboxUpdate: t('处置回件', 'Update inbox'),
        propose: t('提交申请（限负责人）', 'Propose as owner'), decide: t('记录申请处置', 'Record proposal decision'),
        delivery: t('申报本人收发', 'Report own delivery or receipt'), inquire: t('定向询证（只读，不授权）', 'Scoped inquiry (read-only, grants no authority)') };
    return { roles, labels };
}
function grantFields(t, draft, set, rights, prefix, blocked = false) {
    const { roles, labels } = vocabulary(t);
    const toggle = (role, grant) => {
        const old = draft.grants[role];
        const next = old.includes(grant) ? old.filter(k => k !== grant && remote_contract_js_1.DELIVERY_PREREQUISITES[k] !== grant) : [...old, grant];
        set({ ...draft, grants: { ...draft.grants, [role]: next } });
    };
    return (0, react_1.createElement)('div', { style: group }, (0, react_1.createElement)('label', null, (0, react_1.createElement)('input', { ...tag(prefix + 'enabled'), type: 'checkbox', disabled: blocked, checked: draft.enabled, onChange: () => set({ ...draft, enabled: !draft.enabled }) }), prefix ? t('开启交付跟踪', 'Enable delivery tracking') : t('确认本会话已受托，开启交付跟踪', 'Confirm this session is entrusted and enable delivery')), (0, react_1.createElement)('label', null, t('提示级别 ', 'Reminder level '), (0, react_1.createElement)('select', { ...tag(prefix + 'level'), style: field, value: draft.level, onChange: (e) => set({ ...draft, level: e.target.value === 'L1' ? 'L1' : 'L0' }) }, (0, react_1.createElement)('option', { value: 'L0' }, t('L0 仅观察', 'L0 Observe only')), (0, react_1.createElement)('option', { value: 'L1' }, t('L1 仅随已有工作请求', 'L1 Existing work requests only')))), draft.enabled && draft.level === 'L1' && !draft.grants.lead.includes('facts')
        && note(t('L1 未生效：协调者未获查看事实权。', 'L1 inactive: the lead cannot read facts.')), actors.map(role => (0, react_1.createElement)('div', { key: role, style: line, role: 'group', 'aria-label': roles[role] }, (0, react_1.createElement)('strong', null, roles[role]), remote_contract_js_1.DELIVERY_RIGHTS.map(k => {
        if (!rights.includes(k))
            return null;
        if (!remote_contract_js_1.DELIVERY_SUBJECT_RIGHTS[role].includes(k))
            return null;
        const prerequisite = remote_contract_js_1.DELIVERY_PREREQUISITES[k];
        return (0, react_1.createElement)('label', { key: k }, (0, react_1.createElement)('input', { ...tag(prefix + role + '-' + k), type: 'checkbox', checked: draft.grants[role].includes(k),
            disabled: prerequisite !== undefined && !draft.grants[role].includes(prerequisite), onChange: () => toggle(role, k) }), labels[k]);
    }))), (0, react_1.createElement)('span', null, t('处置回件须先允许查看原文；关联、报告和申请相关权限须先允许查看事实。收件不授责任权限。', 'Inbox updates require originals. Links, reports and follow-up permissions require facts. Inbox access grants no responsibility rights.')), (0, react_1.createElement)('small', null, t('授权不代表工具可用或已有委派。申请和处置只读展示，不授执行权；无可用工具时请通过原渠道核实。', 'Grants do not prove tool availability or delegation. Proposals and decisions are read-only here and grant no execution rights. Verify through the original channel if tools are unavailable.')));
}
function Preview({ t, view, global }) {
    const { roles, labels } = vocabulary(t), { policy } = view;
    return (0, react_1.createElement)('div', { role: 'status', style: group }, (0, react_1.createElement)('strong', null, global ? t('确认后清除 · ', 'After clearing · ') : t('确认后跟随上级 · ', 'After confirmation, inherit · '), sourceName(t, view.source)), policy ? (0, react_1.createElement)('div', null, policy.enabled ? t('已开启', 'Enabled') : t('已关闭', 'Disabled'), ' · ', policy.level, actors.map(role => (0, react_1.createElement)('div', { key: role }, roles[role], ': ', policy.grants[role].map(k => labels[k]).join(' · ') || '—'))) : null, !policy && (0, react_1.createElement)('strong', null, t('未配置不等于关闭。工作区接管生效时，主协调者可能恢复查看原文与处置回件权限。', 'Not configured is not Off. When workspace takeover applies, the lead may read and update originals.')), t('收件接管另行核权，不补授历史。', 'Inbox takeover is checked separately. No retroactive access.'));
}
function checkedPolicy(view, workspaceId) {
    const rights = view.supportedRights;
    if (view.workspaceId !== workspaceId || !valid(view.revision) || !Array.isArray(rights) || !remote_contract_js_1.DELIVERY_LEGACY_RIGHTS.every(k => rights.includes(k))
        || !(workspaceId === null ? ['global', 'none'] : ['workspace', 'global', 'none']).includes(view.source)
        || (view.policy === null) !== (view.source === 'none'))
        throw new Error();
    const policy = view.policy === null ? null : (0, remote_contract_js_2.parseDeliveryPolicy)(view.policy);
    if (policy && actors.some(role => policy.grants[role].some(k => !rights.includes(k))))
        throw new Error();
    return { ...view, policy };
}
async function readPolicy(remote, workspaceId, signal, revision) {
    const result = await (0, read_wait_js_1.waitForAbort)(AbortSignal.any([signal, AbortSignal.timeout(10_000)]), () => remote.readDeliveryPolicy({ workspaceId }));
    if (!result.ok)
        throw result.error;
    const view = checkedPolicy(result.value, workspaceId);
    if (revision !== undefined && view.revision !== revision)
        throw new Error();
    return view;
}
function DeliveryDraft(props) {
    const { saved } = props, t = useText(props.locale);
    const [draft, set] = (0, react_1.useState)(saved);
    const [inherit, preview] = (0, react_1.useState)();
    async function restore() {
        if (inherit) {
            preview(undefined);
            return;
        }
        const signal = lifetime.current.signal;
        change('busy');
        try {
            const parent = await readPolicy(props.remote, saved.workspaceId, signal, saved.policyRevision);
            if (!signal.aborted) {
                preview(parent);
                change('ready');
            }
        }
        catch {
            if (!signal.aborted)
                change('unknown');
        }
    }
    const [pin, setPin] = (0, react_1.useState)(false);
    const [carry, setCarry] = (0, react_1.useState)('');
    const canCarry = saved.enabled && saved.grants.operator.includes('inboxBody') && draft.enabled && draft.grants.operator.includes('inboxBody');
    const dirty = pin || !!inherit || differs(saved, draft) || canCarry && !!carry.trim();
    const [status, change] = (0, react_1.useState)('ready');
    const lifetime = useLifetime();
    const save = async () => {
        if (!dirty || status !== 'ready')
            return;
        const signal = lifetime.current.signal;
        change('busy');
        const { enabled, level, grants } = draft;
        const carryRefs = carry.split('\n').map(ref => ref.trim()).filter(Boolean);
        try {
            const value = await call(props, 'configureDelivery', { ...(inherit ? { inherit: true } : { enabled, level, grants }), expectedGrantRevision: saved.grantRevision,
                workspaceId: saved.workspaceId, expectedPolicyRevision: saved.policyRevision, confirmed: true,
                leadRef: saved.leadRef, operationId: operationId(), ...(!inherit && canCarry && carryRefs.length ? { carryRefs } : {}) }, signal);
            // Only a confirmed save invalidates matching views in the current client.
            checkAccess(value, saved.workspaceId);
            if (value.grantRevision <= saved.grantRevision || value.policyRevision !== saved.policyRevision || value.leadRef !== saved.leadRef
                || value.source !== (inherit?.source ?? 'session') || (inherit ? inherit.policy && differs(inherit.policy, value) : differs(draft, value)))
                throw new Error();
            if (!signal.aborted)
                props.onSave(value);
            for (const invalidate of invalidations)
                invalidate(props.sessionId);
        }
        catch {
            if (!signal.aborted)
                change('unknown');
        }
    };
    return (0, react_1.createElement)('fieldset', { style: { ...group, border: 0, margin: 0, padding: 0 }, disabled: status !== 'ready' }, (0, react_1.createElement)('legend', null, status === 'unknown' ? t('未核实 · 上次修订 ', 'Unverified · Last revision ') + saved.grantRevision : t('当前授权修订 ', 'Saved grant revision ') + saved.grantRevision + ' · ' + (saved.enabled ? t('已开启', 'Enabled') : t('已关闭', 'Disabled'))), (0, react_1.createElement)('strong', { ...tag('session-source') }, t('来源：', 'Source: '), sourceName(t, saved.source), ' · ', saved.workspaceId, ' / ', props.sessionId, ' · ', saved.level), (0, react_1.createElement)('div', { ...tag('takeover') }, saved.source === 'none' && saved.enabled ? t('工作区默认授权 · ', 'Workspace default · ') : null, t('本会话新件：', 'New arrivals in this session: '), saved.takeover === undefined ? t('接管状态未核实', 'Route unverified')
        : saved.takeover ? t('短通知（以投递时核权为准）', 'Short notices, subject to access at delivery') : t('原生投递', 'Native delivery')), !inherit && (0, react_1.createElement)('small', null, t('保存后以本会话授权为准。此处关闭或撤销主协调者的原文、处置权限将阻止接管。提醒级别不控制收件。', 'Saving overrides default grants for this session. Disabling or revoking lead access to originals or updates blocks takeover. Reminders do not control the inbox.')), (0, react_1.createElement)('div', { ...tag('leadRef') }, t('已核主协调者：', 'Verified lead: '), saved.leadRef), saved.enabled ? (0, react_1.createElement)('span', null, t('当前读取覆盖起点：', 'Current read coverage starts at: '), saved.startSeq ?? '—', t('（并非会话授权起点）。接回的旧件可能更早。', ' (not the start of the session grant). Carried items may be earlier.'))
        : (0, react_1.createElement)('span', null, t('历史起点：', 'Historical boundary: '), saved.startSeq ?? '—', t('（读取已关闭）', ' (access disabled)')), saved.source !== 'session' && !differs(saved, draft) && pinChoice(t, '', pin, setPin), dirty && !inherit && status === 'ready' && note(t('草稿 · 确认后整组覆盖，仅限此会话', 'Draft · confirmation replaces the entire group for this session only')), saved.source === 'session' && button('inherit', inherit ? t('取消恢复', 'Cancel restore') : t('恢复继承', 'Restore inheritance'), restore), inherit ? (0, react_1.createElement)(Preview, { t, view: inherit }) : grantFields(t, draft, set, saved.supportedRights ?? remote_contract_js_1.DELIVERY_LEGACY_RIGHTS, '', saved.eligible === false && !saved.enabled), !inherit && (canCarry ? (0, react_1.createElement)('label', { style: group }, t('仅接回已核未办原件（可选，本会话原生 messageId，每行一个）', 'Carry verified open originals only (optional, one native messageId from this session per line)'), (0, react_1.createElement)('textarea', { ...tag('carryRefs'), style: field, value: carry, onChange: (e) => setCarry(e.target.value) }))
        : (0, react_1.createElement)('small', null, t('先保存启用和操作员原文权限，再按原生消息 ID 接回旧件。', 'Enable and save operator access to originals before carrying earlier messages by native message ID.'))), props.confirmed && !dirty && status === 'ready' && note(t('已保存。', 'Saved.')), button('save', inherit ? t('确认恢复本会话继承', 'Confirm session inheritance') : t('确认并保存本会话授权', 'Confirm and save session grants'), () => void save(), !dirty || status !== 'ready' || saved.eligible === false && draft.enabled), status === 'busy' ? (0, react_1.createElement)('progress') : status === 'unknown' ? note(t('冲突或保存未确认，请重读核对，不要重复提交。', 'Conflict or save unconfirmed. Reload and verify before resubmitting.')) : null);
}
// Mounted forms and panels observe the same grant changes without caching any payload.
const invalidations = new Set();
function useAccess(props) {
    const [access, set] = (0, react_1.useState)();
    const [generation, advance] = (0, react_1.useState)(0);
    const [tick, reload] = (0, react_1.useState)(0);
    (0, react_1.useLayoutEffect)(() => {
        let timer, flight;
        function clear() { clearTimeout(timer); flight?.abort(); }
        function offline() { clear(); set(null); }
        function invalidate(id) { if (id === null || id === props.sessionId)
            restart(); }
        function restart() {
            advance(n => n + 1);
            if (props.deliveryGeneration && !props.deliveryGeneration.getSnapshot()) {
                offline();
                return;
            }
            clear();
            set(undefined);
            void read();
        }
        async function read() {
            const scope = flight = new AbortController();
            try {
                const current = checkAccess(await call(props, 'deliverySettings', {}, scope.signal), props.workspaceId);
                if (!scope.signal.aborted)
                    set(current);
            }
            catch {
                if (!scope.signal.aborted)
                    set(null);
            }
            if (!scope.signal.aborted)
                timer = setTimeout(read, 5000);
        }
        invalidations.add(invalidate);
        const unsubscribe = props.deliveryGeneration?.subscribe(restart);
        const browser = globalThis.window;
        browser?.addEventListener('offline', offline);
        browser?.addEventListener('online', restart);
        restart();
        return () => {
            clear();
            unsubscribe?.();
            invalidations.delete(invalidate);
            browser?.removeEventListener('offline', offline);
            browser?.removeEventListener('online', restart);
        };
    }, [props.sessionId, props.workspaceId, props.remote, props.deliveryGeneration, tick]);
    return { access, reload, generation };
}
/** A positive route always requires the Host's current delivery decision, never the draft. */
function InboxRoute(props) {
    const { access } = useAccess(props);
    const t = useText(props.locale);
    if (access === undefined)
        return (0, react_1.createElement)('span', null, t('核实中…', 'Checking…'));
    if (!access || access.eligible !== true || access.takeover === undefined)
        return (0, react_1.createElement)('span', null, t('接管状态未核实，请检查会话授权或重读。', 'Route unverified. Check session access or reload.'));
    if (access.takeover)
        return (0, react_1.createElement)('strong', null, t('Workflows 短通知（以投递时核权为准）', 'Workflows short notices (subject to access at delivery)'));
    const configured = access.source !== 'none';
    const reason = configured && !access.enabled ? t('本会话已关闭授权', 'Session access disabled')
        : configured && !access.grants.lead.includes('inboxBody') ? t('主协调者缺少查看原文权限', 'Lead cannot read originals')
            : configured && !access.grants.lead.includes('inboxUpdate') ? t('主协调者缺少处置回件权限', 'Lead cannot update the inbox')
                : t('接管尚未生效，请在下一步后重读工作区设置', 'Takeover not active. Reload workspace settings after the next step.');
    return (0, react_1.createElement)('span', null, t('原生投递', 'Native delivery'), ' · ', reason);
}
function DeliveryPanel(props) {
    const t = useText(props.locale);
    const { access, reload, generation } = useAccess(props);
    if (access === null)
        return button('retry', t('授权未确认，重读', 'Access unconfirmed. Reload'), () => reload(n => n + 1));
    if (!access?.enabled || access.eligible === false || !access.grants.operator.some(k => k === 'facts' || k === 'inboxBody'))
        return null;
    return (0, react_1.createElement)(DeliveryView, { ...props, key: JSON.stringify([generation, access.workspaceId, access.policyRevision, access.source, access.leadRef, access.grantRevision, access.grants.operator]), access, t });
}
function DeliveryView(props) {
    const { t, access } = props, grants = access.grants.operator;
    const [inbox, showInbox] = (0, react_1.useState)(!grants.includes('facts'));
    const [revision, reload] = (0, react_1.useState)(0);
    return (0, react_1.createElement)('section', { ...tag('panel'), style: group }, (0, react_1.createElement)('div', { style: line }, grants.includes('facts') && button('facts', t('在办与例外', 'Work & exceptions'), () => showInbox(false), !inbox), grants.includes('inboxBody') && button('inbox', t('未结回件', 'Open inbox'), () => showInbox(true), inbox), button('refresh', t('刷新', 'Refresh'), () => reload(n => n + 1))), (0, react_1.createElement)('small', null, access.level + t(' · 当前读取覆盖起点 ', ' · Current read coverage starts at ') + access.startSeq), inbox ? (0, react_1.createElement)(client_delivery_inbox_js_1.DeliveryInbox, { key: revision, t, canReadFacts: grants.includes('facts'), writable: grants.includes('inboxUpdate'), operationId, field, group, line, button,
        request: (request, signal) => call(props, 'inbox', request, signal) }) : (0, react_1.createElement)(DeliveryFacts, { ...props, key: revision }));
}
function joinTimeline(parts) {
    const joined = [];
    for (const part of parts) {
        const prior = joined.at(-1);
        if (prior?.partialException && part.partialException && prior.slot === part.slot && prior.exceptionId === part.exceptionId) {
            if (prior.revision !== part.revision || prior.proposalRevision !== part.proposalRevision || !prior.timeline || !part.timeline)
                throw new Error();
            prior.timeline.push(...part.timeline);
        }
        else
            joined.push(part);
    }
    return joined;
}
async function readFacts(props, signal, handle) {
    const request = handle ? { action: 'get', handle } : { action: 'list' };
    const first = await call(props, 'responsibility', request, signal);
    const rows = [...first.rows], members = [...first.members], seen = new Set();
    let cursor = first.next;
    while (cursor !== null) {
        if (!cursor || seen.has(cursor))
            throw new Error();
        seen.add(cursor);
        const page = await call(props, 'responsibility', { ...request, cursor }, signal);
        if (page.asOf !== first.asOf || page.coverage !== first.coverage)
            throw new Error();
        rows.push(...page.rows);
        members.push(...page.members);
        cursor = page.next;
    }
    if (!first.counts || !Array.isArray(first.members) || !valid(first.asOf) || !['complete', 'partial'].includes(first.coverage)
        || rows.some(row => !row.handle || !row.l0 || !Array.isArray(row.links) || !Array.isArray(row.history) || !Array.isArray(row.exceptions)))
        throw new Error();
    const joined = [];
    for (const part of rows) {
        const last = joined.at(-1);
        if (!last || !part.partialRow || !last.partialRow || part.handle.workflowId !== last.handle.workflowId || part.handle.localTicketId !== last.handle.localTicketId) {
            joined.push({ ...part, links: [...part.links], exceptions: [...part.exceptions], history: [...part.history] });
            continue;
        }
        if (last.generation !== part.generation || last.lastGeneration !== part.lastGeneration)
            throw new Error();
        last.links.push(...part.links);
        last.exceptions.push(...part.exceptions);
        for (const link of part.history) {
            const prior = last.history.at(-1);
            if (link.partialLink && prior?.partialLink && link.slot === prior.slot && link.revision === prior.revision && link.epoch === prior.epoch) {
                prior.exceptions = [...prior.exceptions, ...link.exceptions];
            }
            else
                last.history.push(link);
        }
    }
    if (handle) {
        const [row] = joined;
        if (joined.length !== 1 || !row || row.handle.workflowId !== handle.workflowId || row.handle.localTicketId !== handle.localTicketId)
            throw new Error();
        row.exceptions = joinTimeline(row.exceptions);
        for (const link of row.history)
            link.exceptions = joinTimeline(link.exceptions ?? []);
    }
    return { ...first, rows: joined, members };
}
const when = (stamp) => valid(stamp) ? new Date(stamp).toLocaleString() : '—';
const evidence = (t, data) => (0, react_1.createElement)('details', null, (0, react_1.createElement)('summary', null, t('来源与修订', 'Source & revision')), (0, react_1.createElement)('pre', { style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', font: 'inherit' } }, JSON.stringify(data, null, 2)));
const manualLabel = (t) => t('旧例外待人工核对', 'Legacy exception needs manual review');
function manualReview(e, t) {
    return e.recheckRoute === 'manual' && note(t('旧例外的消费方与此责任人不同。请按原复验点在原任务记录正式处置依据。若仍需处理，在消费方本人的有效责任下另报并复验；旧记录保留待核。', 'Legacy exception: record the disposition and original check on the source task. If still needed, verify the consumer’s delegation and report separately under their own link. The old record stays open.'));
}
function occupancy(t, generation, lastGeneration) {
    if (generation !== null)
        return (0, client_task_progress_js_1.taskGeneration)(t, generation);
    const none = t('无 T', 'No T');
    return lastGeneration === undefined ? none : none + t('（已释放 ', ' (released ') + (0, client_task_progress_js_1.taskGeneration)(t, lastGeneration) + t('）', ')');
}
function historicalOccupancy(t, epoch) {
    return occupancy(t, epoch > 0 ? epoch : null, epoch < 0 ? -epoch : undefined);
}
function roleName(t, role) {
    const names = { owner: t('任务主责', 'Task owner'), consumer: t('消费方', 'Consumer'),
        coordinator: t('协调者', 'Coordinator'), producer: t('供方', 'Producer'), reviewer: t('审查者', 'Reviewer'),
        integrator: t('集成人', 'Integrator'), assistant: t('助手', 'Assistant') };
    return names[role] ?? role;
}
function versions(t, revision, delegation) {
    return t('委派版本 ', 'Delegation version ') + (delegation ?? '—') + t(' · 槽修订 ', ' · Slot revision ') + revision;
}
function ReviewHistory(props) {
    const { t, handle } = props, lifetime = useLifetime();
    const [history, set] = (0, react_1.useState)();
    async function open() {
        const signal = lifetime.current.signal;
        set('loading');
        try {
            const value = await readFacts(props, signal, handle);
            if (!signal.aborted)
                set(value);
        }
        catch {
            if (!signal.aborted)
                props.onFailure();
        }
    }
    const action = { report: t('报告', 'Report'), propose: t('申请', 'Proposal'), decide: t('处置', 'Decision'), delivery: t('收发申报', 'Delivery report') };
    function events(e, historical) {
        return (0, react_1.createElement)('details', { ...tag('timeline'), key: JSON.stringify([e.slot, e.exceptionId]) }, (0, react_1.createElement)('summary', null, historical ? t('历史关联 · ', 'Historical link · ') : t('当前关联 · ', 'Current link · '), e.slot, ' / ', e.exceptionId, ' · r', e.revision, e.recheckRoute === 'manual' && ' · ' + manualLabel(t)), manualReview(e, t), (0, react_1.createElement)('div', null, t('原复验点与依据：', 'Original check & evidence: '), e.assertionRef, ' · ', e.evidenceRef), e.timeline?.length ? e.timeline.map((item, i) => (0, react_1.createElement)('div', { ...tag('event'), key: i }, action[item.action], ' · r', item.revision, ' · ', when(item.at), ' · ', item.authorRef ?? '—', item.review && (0, react_1.createElement)('div', null, t('比较 / 轴：', 'Comparison / axis: '), item.review.comparisonRef, ' / ', item.review.axisRef, t(' · 归因 / 影响 / 处置：', ' · Cause / impact / disposition: '), item.review.causeRef, ' / ', item.review.impactRef, ' / ', item.review.dispositionRef), evidence(t, item))) : note(t('历史未提供', 'History unavailable')));
    }
    if (history === 'loading')
        return (0, react_1.createElement)('progress');
    if (!history)
        return button('history', t('核对例外历史', 'Check exception history'), () => void open());
    const row = history.rows[0];
    return (0, react_1.createElement)('div', { style: group }, (0, react_1.createElement)('small', null, t('历史单独读取于 ', 'History read separately at '), when(history.asOf), history.coverage === 'partial' && t(' · 部分覆盖', ' · Partial coverage'), t('。报告条数不代表复审轮次。', '. Report count is not a review round count.')), row.exceptions.map(e => events(e, false)), row.history.map((link, i) => (0, react_1.createElement)('div', { key: i }, historicalOccupancy(t, link.epoch), ' · ', link.slot, ' · ', versions(t, link.revision, link.delegationVersion), link.exceptions?.map(e => events(e, true)))), button('closeHistory', t('收起历史', 'Close history'), () => set(undefined)));
}
function Followup({ e, t, name }) {
    const { proposal, decision, delivery } = e;
    const outcomes = { approve: t('批准', 'Approved'), return: t('退回', 'Returned'), refer: t('转呈', 'Referred') };
    const states = { sent: t('已发，未证实收到', 'Sent, receipt unverified'), received: t('已收', 'Received'), unknown: t('未知', 'Unknown') };
    return (0, react_1.createElement)('div', null, (0, react_1.createElement)('div', tag('owner'), t('任务主责：', 'Task owner: '), name(e.responsibleOwner)), (0, react_1.createElement)('div', tag('nextActor'), t('下一行动者：', 'Next actor: '), e.nextActor && roleName(t, e.nextActor), ' · ', name(e.nextRef)), e.recheckRoute === 'lead' && note(t('旧例外由协调者本人在原记录复验，操作员不能代验。', 'Legacy exception: only the lead may recheck this original record, not the operator.')), manualReview(e, t), proposal && (0, react_1.createElement)('div', tag('followup'), (0, react_1.createElement)('strong', null, e.followup ? followupLabels(t)[e.followup] : t('申请历史（当前无申请动作）', 'Proposal history (no current proposal action)')), ' · r', e.proposalRevision ?? '?', (0, react_1.createElement)('div', null, t('申请：', 'Proposal: '), proposal.proposalRef, ' · ', proposal.roleNeed, t(' · 范围：', ' · Scope: '), proposal.scopeRef, t(' · 依据：', ' · Basis: '), proposal.basisRef), (0, react_1.createElement)('div', null, t('拟回流：', 'Proposed return: '), proposal.returnWhen.kind, ' / ', proposal.returnWhen.ref, t(' · 复验：', ' · Recheck: '), proposal.recheckRef), e.proposalStale && (0, react_1.createElement)('strong', { role: 'status' }, t('例外 r', 'Exception r'), proposal.exceptionRevision, t(' 的申请已过时，旧批准不适用于当前例外 r', ' proposal is outdated. Prior approval does not apply to current exception r'), e.revision), decision && (0, react_1.createElement)('div', null, e.proposalStale && t('旧答复：', 'Prior decision: '), outcomes[decision.decision], t(' · 范围：', ' · Scope: '), decision.scopeRef, t(' · 依据：', ' · Basis: '), decision.basisRef, t(' · 条件：', ' · Conditions: '), decision.conditionRef), delivery && (0, react_1.createElement)('div', null, t('最近收发申报：', 'Latest reported delivery: '), delivery.stage === 'proposal' ? t('申请', 'Proposal') : t('处置', 'Decision'), ' · ', states[delivery.state], ' · ', delivery.eventRef, t(' · 收发申报时间：', ' · Reported at: '), when(delivery.at), t(' · 例外 r', ' · Exception r'), delivery.exceptionRevision), (0, react_1.createElement)('small', null, t('处置不授执行权，收发申报不是送达见证。', 'A decision grants no execution rights. A report is not verified delivery.'))));
}
const followupLabels = (t) => ({ 'await-decision': t('待审批', 'Pending decision'), 'return-due': t('处置待回传', 'Decision return due'),
    'owner-action': t('任务主责待办', 'Task owner action'), referred: t('已转呈', 'Referred') });
const verifiedWait = (e) => e.status === 'waiting' && e.startEvidence === 'matched';
const statusKey = (e) => e.status === 'waiting' && !verifiedWait(e) ? 'unverified' : e.status;
function DeliveryFacts(props) {
    const { t } = props;
    const [reload, refresh] = (0, react_1.useState)(0);
    const [receipt, saveReceipt] = (0, react_1.useState)();
    const [facts, set] = (0, react_1.useState)();
    (0, react_1.useLayoutEffect)(() => {
        const scope = new AbortController();
        void readFacts(props, scope.signal).then(value => { if (!scope.signal.aborted)
            set(value); }, () => { if (!scope.signal.aborted)
            set(null); });
        return () => scope.abort();
    }, [props.remote, props.sessionId, reload]);
    if (!facts)
        return facts === null ? note(receipt === undefined ? t('截面已变或取数失败，请刷新。', 'View changed or unavailable. Refresh.')
            : t('已收到回执，刷新失败。请只刷新，不重做。', 'Receipt received, refresh failed. Refresh only.')) : (0, react_1.createElement)('progress');
    const { counts, rows, coverage, members } = facts;
    const labels = { ...followupLabels(t), 'check-next': t('核下一动作', 'Check next action'),
        'legacy-review': manualLabel(t),
        'review-wait': t('原等待需复核', 'Review prior wait'), 'review-receipt': t('到件待复验或未通过', 'Received; recheck needed or failed'),
        waiting: t('已见启动及回流条件', 'Started with return path'), 'no-return': t('无回流', 'No return path'), unverified: t('启动待核', 'Start unverified'),
        rechecked: t('已报复验', 'Recheck reported'), running: t('任务主责运行中', 'Task owner running'), 'not-running': t('未见任务主责运行', 'Task owner not observed running'),
        inactive: t('已报交付，当前无待核', 'Reported delivered; no review pending'), unknown: t('运行未知', 'Run unknown'), unlinked: t('未关联任务主责', 'No task owner link') };
    const name = (ref) => members.find(m => m.memberRef === ref)?.name ?? ref ?? '—';
    const running = (value) => value === true ? t('在跑', 'Running') : value === false ? t('未在跑', 'Not running') : t('未知', 'Unknown');
    const count = (n) => valid(n) ? (coverage === 'partial' ? '≥' : '') + n : '?';
    const exceptions = rows.flatMap(row => row.exceptions);
    const waits = exceptions.some(e => e.status === 'waiting' && !e.startEvidence) && !exceptions.some(verifiedWait)
        ? '?' : count(exceptions.filter(verifiedWait).length);
    const causes = new Map();
    for (const row of rows)
        for (const e of row.exceptions) {
            const key = e.causeRef, ids = causes.get(key) ?? [];
            ids.push((0, client_task_progress_js_1.taskHandle)(t, row.handle.workflowId, row.handle.localTicketId));
            causes.set(key, ids);
        }
    return (0, react_1.createElement)('div', { style: group }, receipt && note((receipt.changed ? t('已保存，', 'Saved, ') : t('未变化，', 'Unchanged, '))
        + (receipt.exceptionRevision === undefined ? t('责任修订 ', 'responsibility revision ') + receipt.revision
            : t('例外修订 ', 'exception revision ') + receipt.exceptionRevision)), (0, react_1.createElement)('strong', tag('counts'), ['T ' + count(counts.held), 'S ' + count(counts.running), t('已关联运行主责 ', 'Linked running task owners ') + count(counts.runningOwners),
        t('未关联 ', 'Unlinked ') + count(counts.unlinked), t('无回流 ', 'No return ') + count(counts.noReturn), t('已核等待 ', 'Verified waits ') + waits, t('待核 ', 'Review ') + count(counts.pending)].join(' · ')), (0, react_1.createElement)('small', null, coverage === 'complete' ? t('完整覆盖', 'Complete') : t('部分覆盖，仅列所见', 'Partial; visible only'), t(' · 取数 ', ' · Read at '), when(facts.asOf), t('。等待按例外计，待核按当前任务计，主责按人去重；各列可重叠，运行不代表正在做每项任务。使用节点计划时，任务主责就是该节点主责。', '. Waits count exceptions. Reviews count current tasks. Owners counted once. Columns overlap. A run does not prove work on each task. In a node plan, the task owner is the node owner.')), (0, react_1.createElement)('details', null, (0, react_1.createElement)('summary', null, t('成员与运行观察', 'Members & runs')), members.map(m => (0, react_1.createElement)('div', { key: m.memberRef }, m.name, ' · ', running(m.running), ' · ', m.memberRef, evidence(t, m)))), [...causes].filter(([, ids]) => ids.length > 1).map(([cause, ids]) => (0, react_1.createElement)('div', { key: cause }, t('共因 ', 'Shared cause '), cause, ': ', ids.join(', '))), !rows.length && note(coverage === 'complete' ? t('当前无在办行。', 'No active rows.') : t('覆盖不足，未见可核行。', 'No verified rows in partial coverage.')), rows.map(row => (0, react_1.createElement)('details', { ...tag('row'), key: JSON.stringify([row.handle.workflowId, row.handle.localTicketId]), style: { borderTop: field.border, paddingTop: 8 } }, (0, react_1.createElement)('summary', { style: { cursor: 'pointer' } }, (0, react_1.createElement)('strong', null, (0, client_task_progress_js_1.taskHandle)(t, row.handle.workflowId, row.handle.localTicketId)), ' · ', row.held ? (0, client_task_progress_js_1.taskGeneration)(t, row.generation) : occupancy(t, null, row.lastGeneration), t(' · 任务主责：', ' · Task owner: '), name(row.links.find(link => link.role === 'owner')?.memberRef), ' · ', labels[row.l0.reason === 'waiting' && !row.exceptions.some(verifiedWait) ? 'unverified' : row.l0.reason] ?? row.l0.reason, row.pending && t(' · 待核', ' · Review')), (0, react_1.createElement)('div', { style: group }, (0, react_1.createElement)('div', null, t('来源报告：', 'Reported: '), row.progress?.status ?? '—', ' · ', when(row.progress?.recordedAt), row.progress?.blocker && evidence(t, row.progress.blocker)), (0, react_1.createElement)('div', null, t('观察对象：', 'Observation target: '), name(row.l0.targetRef)), (props.access.grants.operator.includes('link') || props.access.grants.operator.includes('report') && row.links.length > 0)
        && (0, react_1.createElement)(ResponsibilityEdit, { ...props, row, members, onSave: result => { saveReceipt(result); set(undefined); refresh(n => n + 1); } }), row.links.map(link => (0, react_1.createElement)('div', { key: link.slot }, roleName(t, link.role), ' · ', name(link.memberRef), ' · ', running(link.running), ' · ', versions(t, link.revision, link.delegationVersion), (0, react_1.createElement)('div', null, t('委派范围：', 'Delegated scope: '), link.scopeRef, ' · ', link.delegationRef), (0, react_1.createElement)('div', null, link.runConflict ? t('运行证据冲突', 'Run conflict') : [link.runId ?? '—', when(link.startedAt), when(link.endedAt), link.stopReason ?? '—'].join(' · ')), (0, react_1.createElement)('small', null, t('观察于 ', 'Observed '), when(link.observedAt)), evidence(t, link))), row.exceptions.map(e => (0, react_1.createElement)('div', { ...tag('exception'), key: JSON.stringify([e.slot, e.exceptionId]) }, (0, react_1.createElement)('strong', null, labels[statusKey(e)] ?? e.status), ' · ', e.actionRef, ' / ', e.causeRef, (0, react_1.createElement)(Followup, { e, t, name }), e.startEvidence === 'reported' && (0, react_1.createElement)('small', null, t('仅有启动申报，尚未匹配运行。', 'Start reported, run not matched.')), (0, react_1.createElement)('div', null, t('供方 → 原消费方：', 'Producer → original consumer: '), name(e.producerRef), ' → ', name(e.consumerRef)), (0, react_1.createElement)('div', null, t('回流：', 'Return: '), e.returnWhen ? e.returnWhen.kind + ' / ' + e.returnWhen.ref : '—'), (0, react_1.createElement)('div', null, t('原复验点与依据：', 'Original check & evidence: '), e.assertionRef, ' · ', e.evidenceRef), (0, react_1.createElement)('small', null, t('首报 ', 'First reported '), when(e.firstAt), t(' · 例外报告更新 ', ' · Exception report updated '), when(e.updatedAt)), evidence(t, e))), props.access.supportedRights?.includes('propose') && (row.exceptions.length > 0 || row.history.length > 0)
        && (0, react_1.createElement)(ReviewHistory, { ...props, handle: row.handle, onFailure: () => set(null) }), row.history.length > 0 && (0, react_1.createElement)('details', null, (0, react_1.createElement)('summary', null, t('旧代关联与运行', 'Previous links & runs')), row.history.map((link, i) => (0, react_1.createElement)('div', { key: i }, historicalOccupancy(t, link.epoch), ' · ', roleName(t, link.role), ' · ', name(link.memberRef), ' · ', versions(t, link.revision, link.delegationVersion), evidence(t, link))))))));
}
function ResponsibilityEdit(props) {
    const { t, row, members, access } = props, grants = access.grants.operator;
    const canLink = grants.includes('link'), canReport = grants.includes('report');
    const [fields, set] = (0, react_1.useState)({});
    const [state, change] = (0, react_1.useState)('ready');
    const scope = useLifetime();
    const get = (k) => fields[k]?.trim() ?? '';
    const action = get('action'), role = get('role');
    const slot = action === 'link' && ['owner', 'coordinator'].includes(role) ? role : get('slot');
    const current = row.links.find(link => link.slot === slot);
    const exceptions = row.exceptions.filter(e => e.slot === slot);
    const original = exceptions.find(e => e.exceptionId === get('existing'));
    const epoch = row.held ? row.generation : -(row.lastGeneration ?? 0);
    const prior = row.history.filter(link => link.epoch === epoch && link.slot === slot && link.closed?.action === 'end').at(-1);
    const expectedRevision = current?.revision ?? (prior ? prior.revision + 1 : 0);
    const expectedDelegationVersion = current?.delegationVersion;
    const onChange = (key) => (event) => {
        const value = event.target.value;
        if (key === 'action')
            set({ action: value });
        else if (key === 'slot' && action !== 'link')
            set({ action, slot: value });
        else if (key === 'existing') {
            const found = exceptions.find(e => e.exceptionId === value);
            set({ action, slot, existing: value, producerRef: found?.producerRef ?? '', kind: found?.returnWhen?.kind ?? '', ref: found?.returnWhen?.ref ?? '' });
        }
        else if (key === 'role' && action === 'link')
            set({ action, role: value });
        else
            set({ ...fields, [key]: value });
    };
    const select = (key, label, choices) => (0, react_1.createElement)('label', null, label, ' ', (0, react_1.createElement)('select', { ...tag(key), style: field, value: fields[key] ?? '', onChange: onChange(key) }, (0, react_1.createElement)('option', { value: '' }, t('请选择…', 'Select…')), choices.map(([value, caption]) => (0, react_1.createElement)('option', { key: value, value }, caption))));
    const input = (key, label) => (0, react_1.createElement)('label', { style: { display: 'grid' } }, label, (0, react_1.createElement)('input', { ...tag(key), style: field, maxLength: 256, value: fields[key] ?? '', onChange: onChange(key) }));
    const actions = canLink ? [['link', t('关联', 'Link')], ...(row.links.length ? [['supersede', t('换手', 'Transfer')], ['end', t('结束关联', 'End link')]] : [])] : [];
    if (canReport && row.links.length)
        actions.push(['report', t('报告例外', 'Report exception')]);
    const roles = ['owner', 'coordinator', 'producer', 'reviewer', 'integrator', 'assistant'].map(id => [id, roleName(t, id)]);
    const reserved = ['owner', 'coordinator'];
    const chosenRole = action === 'supersede' && reserved.includes(slot) ? slot : role;
    const has = (...keys) => keys.every(k => !!get(k));
    const mismatch = !!original && original.consumerRef !== current?.memberRef;
    const canReportNow = !mismatch && !!current?.memberRef && ['gap', 'supply', 'received'].includes(get('observation')) && has('evidenceRef') && !!get('kind') === !!get('ref')
        && (original || has('exceptionId', 'actionRef', 'causeRef', 'assertionRef') && !exceptions.some(e => e.exceptionId === get('exceptionId')));
    const canSave = !!action && !!slot && (action === 'link' ? !current && reserved.includes(role) === reserved.includes(slot) : !!current)
        && (action === 'report' ? canReportNow : action === 'end' || !!chosenRole && has('memberRef', 'delegationRef', 'delegationVersion', 'scopeRef'));
    const save = async () => {
        if (!canSave || state !== 'ready')
            return;
        const signal = scope.current.signal;
        const value = { role: chosenRole, memberRef: get('memberRef'), delegationRef: get('delegationRef'), delegationVersion: get('delegationVersion'), scopeRef: get('scopeRef') };
        const report = { exceptionId: original?.exceptionId ?? get('exceptionId'), expectedExceptionRevision: original?.revision ?? 0,
            actionRef: original?.actionRef ?? get('actionRef'), causeRef: original?.causeRef ?? get('causeRef'), consumerRef: current?.memberRef,
            assertionRef: original?.assertionRef ?? get('assertionRef'), evidenceRef: get('evidenceRef'), observation: get('observation'),
            ...(get('producerRef') && { producerRef: get('producerRef') }), ...(get('kind') && { returnWhen: { kind: get('kind'), ref: get('ref') } }) };
        const command = { action, operationId: operationId(), handle: row.handle, generation: row.generation, slot, expectedRevision,
            ...(row.lastGeneration === undefined ? {} : { lastGeneration: row.lastGeneration }),
            ...(action === 'report' ? report : { ...(action === 'link' ? {} : { expectedDelegationVersion }), ...(action === 'end' ? {} : { value }) }) };
        change('busy');
        try {
            const result = await call(props, 'responsibility', command, signal);
            if (!valid(result.revision) || typeof result.changed !== 'boolean' || action === 'report' && !valid(result.exceptionRevision))
                throw new Error();
            if (!signal.aborted)
                props.onSave(result);
        }
        catch {
            if (!signal.aborted)
                change('unknown');
        }
    };
    return (0, react_1.createElement)('details', null, (0, react_1.createElement)('summary', null, t('记录责任与例外', 'Record responsibility & exceptions')), (0, react_1.createElement)('fieldset', { style: { ...group, border: 0, padding: 0, margin: 0 }, disabled: state !== 'ready' }, (0, react_1.createElement)('small', null, t('仅记录已有事实，不发信、不转授权、不放位。', 'Records existing facts only. No message, permission transfer or slot release.')), select('action', t('操作', 'Action'), actions), action && action !== 'link' && select('slot', t('已有责任', 'Current link'), row.links.map(l => [l.slot, l.slot + ' · ' + versions(t, l.revision, l.delegationVersion) + ' · ' + l.memberRef])), (action === 'link' || action === 'supersede' && !!current) && (0, react_1.createElement)('div', { style: group }, !(action === 'supersede' && reserved.includes(slot)) && select('role', t('角色', 'Role'), action === 'link' ? roles : roles.slice(2)), action === 'link' && role && !reserved.includes(role) && input('slot', t('具名交件', 'Named deliverable')), select('memberRef', t('已核成员', 'Verified member'), members.map(m => [m.memberRef, m.name + ' · ' + m.memberRef])), input('delegationRef', t('委派依据引用', 'Delegation reference')), input('delegationVersion', t('委派版本', 'Delegation version')), input('scopeRef', t('范围引用', 'Scope reference'))), action === 'report' && current && (0, react_1.createElement)('div', { style: group }, select('existing', t('已有效例外（留空则新建）', 'Existing exception (blank for new)'), exceptions.map(e => [e.exceptionId, e.exceptionId + ' · r' + e.revision])), mismatch ? note(t('旧例外：此处只读，请核对上方消费方的复验路径。', 'Legacy exception: read only. Check the consumer’s recheck route.'))
        : (0, react_1.createElement)('div', { style: group }, (0, react_1.createElement)('small', tag('reportConsumer'), t('消费方（所选责任人）：', 'Consumer (selected assignee): '), current.memberRef), original ? evidence(t, original) : (0, react_1.createElement)('div', { style: group }, input('exceptionId', t('新例外编号', 'New exception ID')), input('actionRef', t('受限动作', 'Affected action')), input('causeRef', t('原因引用', 'Cause reference')), input('assertionRef', t('原复验点', 'Original check'))), input('producerRef', t('供方引用（可选）', 'Producer reference (optional)')), input('kind', t('回流事件（可选）', 'Return event (optional)')), input('ref', t('回流对象（有事件时必填）', 'Return target (required with event)')), select('observation', t('报告内容', 'Report'), [['gap', t('缺口', 'Gap')], ['supply', t('已供件', 'Supply')], ['received', t('已收件', 'Receipt')]]), input('evidenceRef', t('证据引用', 'Evidence reference')), (0, react_1.createElement)('small', null, t('复验由消费方本人报告，操作员不能代验。', 'The consumer must report their own recheck.')))), slot && (0, react_1.createElement)('small', null, slot, ' · ', versions(t, expectedRevision, expectedDelegationVersion)), button('submit', t('确认记录此项', 'Confirm this record'), () => void save(), !canSave), state === 'busy' ? (0, react_1.createElement)('progress') : state === 'unknown' ? note(t('未确认，先刷新核对，不要重复提交。', 'Unconfirmed. Refresh and verify before resubmitting.')) : null));
}

},
"src/client-input-overview.ts":function(require,module,exports){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.overviewStyle = void 0;
exports.InputOverview = InputOverview;
exports.decisionSettings = decisionSettings;
exports.recordCounts = recordCounts;
exports.inputWindow = inputWindow;
const react_1 = require("react");
const client_delivery_map_js_1 = require("./client-delivery-map.js");
const secondary = 'var(--dsw-alias-label-secondary, inherit)';
const warning = 'var(--dsw-alias-state-warn-label, inherit)';
// Keep the composition identical when a disclosure switches the dock to its full read.
function InputOverview({ map, fallback, children, decision, running, ...controls }) {
    const actions = (0, react_1.createElement)('div', { 'data-wf-controls': '' }, map ? null : controls.settings, decision, map ? null : controls.ticketWindow, running, map ? null : children);
    return (0, react_1.createElement)('div', { 'aria-label': '常驻协作提醒', 'data-wf-mapped': map ? '' : undefined,
        style: { flexShrink: 0, width: '100%', minWidth: 0 } }, map ? (0, react_1.createElement)(DocumentProgress, { map, ...controls, actions }, children) : fallback, map ? null : actions);
}
function DocumentProgress({ map, t, regionId, selected, onStatus, ticketWindow, openSource, settings, actions, children }) {
    const [open, setOpen] = (0, react_1.useState)(false);
    const trigger = (0, react_1.useRef)(null);
    const total = 'total' in map ? map.total : map.used === null ? null : map.rows.length;
    const counts = map.progress;
    const parts = ['inProgress', 'blocked', 'completed'];
    const source = map.sources.length === 1 ? map.sources[0].batch + ' / delivery.md'
        : t(`${map.sources.length} 份交付文档`, `${map.sources.length} delivery files`);
    const label = t('交付文档：', 'Delivery: ') + source;
    const idle = counts && total !== null ? total - counts.completed - counts.inProgress - counts.blocked : null;
    // Only an explicit hold can account for the difference; not every block holds T.
    const reserved = counts && map.used !== null ? map.used - counts.inProgress : 0;
    return (0, react_1.createElement)('div', { 'data-wf-document': '' }, settings && (0, react_1.createElement)('div', { 'data-wf-controls': '' }, settings), (0, react_1.createElement)('button', { type: 'button', ref: trigger, 'data-wf-source': '', title: label, 'aria-label': label, 'aria-expanded': open,
        'aria-controls': open ? regionId + '-sources' : undefined, onClick: () => setOpen(!open) }, (0, react_1.createElement)('svg', { viewBox: '0 0 16 16', width: 15, height: 15, fill: 'none', stroke: 'currentColor', strokeWidth: 1.3, strokeLinejoin: 'round', 'aria-hidden': true }, (0, react_1.createElement)('path', { d: 'M3 2.5Q3 1.5 4 1.5H9.5L13 5V13.5Q13 14.5 12 14.5H4Q3 14.5 3 13.5Z M9 1.5V5.5H13 M5.5 8.5H10.5 M5.5 11H9' }))), open ? (0, react_1.createElement)('div', { id: regionId + '-sources', 'data-wf-sources': '', onKeyDown(event) {
            if (event.key !== 'Escape' || event.defaultPrevented)
                return;
            event.preventDefault();
            event.stopPropagation();
            setOpen(false);
            trigger.current?.focus();
        } }, map.sources.map(item => (0, react_1.createElement)('div', { key: item.batch }, (0, react_1.createElement)('strong', null, item.batch), ' · ', (0, react_1.createElement)(client_delivery_map_js_1.DeliveryPath, { key: item.source, source: item.source, t,
        open: total !== null || item.status === 'current' ? openSource : undefined }))), (0, react_1.createElement)('div', { 'data-wf-occupancy': '' }, ticketWindow, reserved > 0 ? (0, react_1.createElement)('span', null, t(`含 ${reserved} 个阻塞保位`, `Includes ${reserved} blocked with T held`)) : null, idle ? (0, react_1.createElement)('span', null, t(`未开始 ${idle}`, `Not started ${idle}`)) : null)) : null, actions, (0, react_1.createElement)('div', { 'data-wf-counts': '' }, counts && total !== null ? parts.map(key => {
        const value = counts[key];
        const withCapacity = key === 'inProgress' && map.capacity !== null;
        if (!value && !withCapacity)
            return null;
        const { color, label } = (0, client_delivery_map_js_1.deliveryStatus)(key, t);
        return (0, react_1.createElement)('button', { key, type: 'button', 'data-input-entrance': key, 'data-node-status': key, style: { color },
            title: withCapacity ? t('进行中节点数 / T 参考值（不含阻塞）', 'In progress / T target, excluding blocked nodes') : undefined,
            'aria-expanded': selected === key, 'aria-controls': regionId,
            onClick: (event) => onStatus(key, event.currentTarget.ownerDocument.activeElement === event.currentTarget),
        }, label + ' ' + value + (withCapacity ? '/' + map.capacity : ''));
    }) : null, total === null ? (0, react_1.createElement)('span', { role: 'status', style: { color: warning } }, t('进度未知', 'Progress unknown'))
        : (0, react_1.createElement)('span', null, t(`共 ${total} 个节点`, `${total} nodes`))), (0, react_1.createElement)('div', { 'data-wf-controls': '' }, children));
}
function decisionSettings(t, regionId, expanded, select, category) {
    const label = t('裁决设置', 'Decision settings');
    return (0, react_1.createElement)('button', { type: 'button', title: label, 'aria-label': label, 'data-wf-settings': '', 'data-input-entrance': category,
        'aria-expanded': expanded, 'aria-controls': regionId, style: { color: secondary },
        onClick: (event) => select(event.currentTarget.ownerDocument.activeElement === event.currentTarget),
    }, (0, react_1.createElement)('svg', { viewBox: '0 0 24 24', width: 17, height: 17, fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinejoin: 'round', 'aria-hidden': true }, (0, react_1.createElement)('path', { d: 'M10 2h4l.5 2.4 1.3.6 2.1-1.3 2.4 2.4L19 8.2l.6 1.3L22 10v4l-2.4.5-.6 1.3 1.3 2.1-2.4 2.4-2.1-1.3-1.3.6L14 22h-4l-.5-2.4-1.3-.6-2.1 1.3-2.4-2.4L5 15.8l-.6-1.3L2 14v-4l2.4-.5L5 8.2 3.7 6.1l2.4-2.4L8.2 5l1.3-.6Z' }), (0, react_1.createElement)('circle', { cx: 12, cy: 12, r: 3.5 })));
}
/** Independent records never contribute to a mapped document's progress. */
function recordCounts(t, references, tasks, assignment) {
    const counts = [String(references) !== '0' && t('任务引用 ', 'References ') + references,
        String(tasks) !== '0' && t('独立记录 ', 'Separate records ') + tasks].filter(Boolean);
    if (counts.length)
        counts.push(assignment ? t('当前分配范围统计', 'Assignment scope') : t('当前实例统计', 'Instance scope'));
    return counts.join(' · ');
}
const secondaryCount = { fontSize: '0.85em', opacity: 0.82 };
function inputWindow(kind, windows, map, t, button, known) {
    if (kind === 'T' && map) {
        const text = (0, client_delivery_map_js_1.mappedLabel)(map, t);
        return button(kind, { children: text, 'aria-description': text });
    }
    const usage = windows?.[kind];
    const unknown = t('未知', 'Unknown');
    const depth = kind === 'S' ? windows?.S.depth : null;
    const capacity = usage?.capacity ?? t('未配置', 'Not set');
    const total = kind + ' ' + (usage ? usage.used + '/' + capacity : unknown);
    const lowerBound = kind === 'S' && !known ? t('下界；总数未知', 'Lower bound; total unknown') : null;
    const detail = depth ? t(`直接 ${depth.direct} · 更深 ${depth.deeper} · 深度未知 ${depth.unknown}`, `Direct ${depth.direct} · Deeper ${depth.deeper} · Unknown depth ${depth.unknown}`) : t('深度不可用', 'Depth unavailable');
    const description = kind === 'S' ? [total, detail, lowerBound].filter(Boolean).join(' · ') : total;
    const children = depth ? (0, react_1.createElement)('span', { style: { whiteSpace: 'nowrap' } }, 'S ' + depth.direct, depth.deeper ? (0, react_1.createElement)('small', { style: secondaryCount }, '+' + depth.deeper) : null, depth.unknown ? (0, react_1.createElement)('small', { style: secondaryCount }, '+?' + depth.unknown) : null, '/' + capacity) : total;
    return (0, react_1.createElement)('span', { 'data-wf-window': kind }, button(kind, { children, 'aria-description': description, ...(kind === 'S' ? { title: description } : {}) }), lowerBound && (0, react_1.createElement)('span', null, lowerBound), usage && usage.overage !== 0 ? (0, react_1.createElement)('span', { style: { color: warning } }, t('超出 ', 'Over by ') + (usage.overage ?? unknown)) : null);
}
exports.overviewStyle = `
[data-workflows-input-summary] {
  container-type: inline-size; box-sizing: border-box; font-variant-numeric: tabular-nums;
  /* Mix in the host foreground for small text, especially green on a light surface. */
  --wf-active: color-mix(in srgb, var(--dsw-alias-state-business-primary) 88%, var(--dsw-alias-label-primary));
  --wf-blocked: color-mix(in srgb, var(--dsw-alias-state-warn-label) 70%, var(--dsw-alias-label-primary));
  --wf-completed: color-mix(in srgb, var(--dsw-alias-state-success-primary) 64%, var(--dsw-alias-label-primary));
}
[data-workflows-input-summary]:has(> button[aria-expanded=true]) {
  margin-block-end: 6px; box-shadow: inset 0 0 0 1px var(--dsw-alias-border-l2); border-radius: 14px;
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 3%, transparent);
}
[data-workflows-input-toggle]:hover { background: color-mix(in srgb, currentColor 7%, transparent) !important; }
[data-wf-document], [data-wf-occupancy], [data-wf-counts], [data-wf-window], [data-wf-controls] { display: flex; flex-wrap: wrap; align-items: center; min-width: 0; }
[data-wf-document] { gap: 4px 10px; text-align: start; }
[data-wf-document] [data-wf-controls]:empty { display: none; }
[data-wf-source] { display: inline-grid; place-items: center; flex: none; width: 28px; height: 28px; border: 0; border-radius: 8px; padding: 0; cursor: pointer; background: none; color: ${secondary}; }
[data-wf-source]:is(:hover,:focus-visible,[aria-expanded=true]) { color: var(--dsw-alias-state-business-primary); background: color-mix(in srgb, currentColor 9%, transparent); }
[data-wf-occupancy] { gap: 4px 12px; margin-block-start: 4px; }
:is([data-wf-occupancy], [data-wf-controls], [data-wf-counts]) button { display: inline-flex; justify-content: center; align-items: center; min-height: 28px; padding: 3px 10px; border: 0; border-radius: 8px; font: inherit; font-weight: 600; cursor: pointer; }
[data-wf-counts] { gap: 4px 8px; font-size: 13px; color: ${secondary}; }
[data-wf-counts] > span { white-space: nowrap; }
[data-wf-counts] button { background: none; padding-inline: 4px; white-space: nowrap; text-underline-offset: 3px; text-decoration: underline; text-decoration-color: color-mix(in srgb, currentColor 45%, transparent); }
[data-wf-counts] button:is(:hover,:focus-visible,[aria-expanded=true]) { text-decoration-color: currentColor; background: color-mix(in srgb, currentColor 9%, transparent); }
[data-wf-sources] { order: 1; flex: 1 0 100%; min-width: 0; box-sizing: border-box; padding: 6px 4px; border-block-start: 1px solid var(--dsw-alias-border-l2); color: ${secondary}; overflow-wrap: anywhere; font-size: 12px; }
[data-wf-path] { padding: 2px 0; min-height: 26px; border: none; background: none; text-align: start; font: inherit; color: var(--wf-active); cursor: pointer; text-decoration: underline; text-underline-offset: 3px; max-width: 100%; overflow-wrap: anywhere; }
[data-wf-path] code { font-size: 12px; white-space: normal; overflow-wrap: anywhere; }
[data-wf-path]:hover { text-decoration-thickness: 2px; }
[data-wf-controls] { gap: 6px 10px; font-size: 13px; }
:is([data-wf-controls], [data-wf-occupancy]) button { background: color-mix(in srgb, currentColor 9%, transparent); }
[data-wf-controls] button[data-wf-settings] { padding: 0; width: 28px; background: none; }
:is([data-wf-controls], [data-wf-occupancy]) button:is(:hover,[aria-expanded=true]) { background: color-mix(in srgb, currentColor 16%, transparent); }
[data-wf-controls] button[aria-expanded=true] { box-shadow: inset 0 0 0 1px currentColor; }
:is([data-wf-occupancy], [data-wf-controls], [data-wf-counts]) button:focus-visible, [data-wf-source]:focus-visible, [data-wf-path]:focus-visible, [data-workflows-input-toggle]:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: 1px; }
[data-wf-window] { gap: 4px 8px; }
[data-wf-window] > span { color: ${secondary}; }
[data-wf-panel] { min-width: 0; border-block-start: 1px solid var(--dsw-alias-border-l2); color: var(--dsw-alias-label-primary); padding: 0 5px 6px; line-height: 1.6; }
[data-wf-panel] h3 { margin: 0; font-size: 16px; font-weight: 650; line-height: 1.45; padding-inline-start: 10px; }
[data-wf-panel] > h3 { border-inline-start: 3px solid var(--dsw-alias-state-business-primary); margin-block: 6px 10px; }
[data-wf-toolbar], [data-wf-toolbar] nav { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
[data-wf-toolbar] { padding-block: 6px; position: sticky; top: 0; z-index: 1; background: var(--dsw-alias-bg-base); margin-bottom: 4px; }
[data-wf-toolbar] nav { padding: 2px; border-radius: 10px; background: color-mix(in srgb, var(--dsw-alias-label-primary) 5%, transparent); }
[data-wf-toolbar] button { border: 0; border-radius: 8px; min-width: 30px; min-height: 28px; padding-inline: 9px; font: inherit; cursor: pointer; background: none; color: inherit; }
[data-wf-toolbar] button:hover, [data-wf-toolbar] button[aria-pressed=true] { background: color-mix(in srgb, currentColor 10%, transparent); }
[data-wf-toolbar] button[aria-pressed=true] { font-weight: 650; }
[data-wf-panel] [role=status] { margin-block: 5px; }
[data-wf-panel] [data-decision-item] > summary { font-size: 14px; }
[data-wf-panel] [data-decision-item][open] { padding-inline: 10px; background: var(--dsw-alias-bg-base); border-radius: 10px; }
[data-wf-receipts] { margin-block-start: 10px; padding: 8px 0; border-top: 1px solid var(--dsw-alias-border-l2); }
[data-wf-panel] :is(button,summary):focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: 1px; }
@container (max-width: 520px) { [data-wf-counts], [data-wf-controls] { gap: 4px 8px; } [data-wf-controls] button { padding-inline: 7px; } }
@media (pointer: coarse) { :is([data-wf-occupancy], [data-wf-toolbar], [data-wf-controls], [data-wf-counts]) button, [data-wf-source], [data-wf-path] { min-height: 44px; } [data-wf-source], [data-wf-controls] button[data-wf-settings] { width: 44px; } }
`;

},
"src/client-input-progress.ts":function(require,module,exports){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.teamMemberCountText = void 0;
exports.teamDeliveryText = teamDeliveryText;
exports.teamInputHint = teamInputHint;
exports.useInputProgress = useInputProgress;
exports.CompactInputProgress = CompactInputProgress;
const react_1 = require("react");
const client_task_progress_js_1 = require("./client-task-progress.js");
const client_input_overview_js_1 = require("./client-input-overview.js");
const remote_contract_js_1 = require("./controls/remote-contract.js");
const teamMemberCountText = (team) => '成员 ' + (team.used ?? '未知');
exports.teamMemberCountText = teamMemberCountText;
function teamDeliveryText(team, t = zh => zh) {
    const d = team.delivery;
    const count = (label, n) => n === 0 ? '' : label + ' ' + (n ?? t('未知', 'Unknown'));
    const values = !d ? [count(t('成员', 'Members'), team.used)] : [
        count(t('关联负责人', 'Owners'), d.owners), count(t('待核', 'Review'), d.review),
        count(t('等待', 'Waiting'), d.waiting), count(t('候选报告', 'Candidates'), d.candidates),
    ];
    return values.filter(Boolean).join(' · ') || t('团队成员', 'Team members');
}
function teamInputHint(team, decisionOnly = false, t = zh => zh) {
    if (team?.role !== 'member' && team?.role !== 'unknown')
        return null;
    if (decisionOnly)
        return t('当前会话无法查看裁决。请切换至主会话或刷新重试。', 'Decisions are unavailable here. Switch to the main session or refresh to try again.');
    return team.role === 'member'
        ? t('团队成员：请使用原生共享任务和消息，任务占位与裁决在主会话处理。', 'Team member: use shared tasks and messages. Switch to the main session for task occupancy and decisions.')
        : t('团队角色未知；不显示旧窗口或裁决。请核对主会话并刷新重试。', 'Team role unknown. Previous windows and decisions are hidden. Check the main session and refresh to try again.');
}
const LOADING = { state: 'loading' };
const INTERVAL = 15_000;
const DEADLINE = 10_000;
/** Keep one physical read. Only a Host-proved instance scope can outlive a business version.
 * A revoked cut may not publish; repeated invalidations replace, never append, the waiter. */
function useInputProgress(read, sessionId, proof, active, scope) {
    const key = !active || proof === null ? null : scope === undefined ? 'version:' + proof : 'instance:' + scope;
    const cut = (0, react_1.useMemo)(() => ({ sessionId, key, read }), [sessionId, key, read]);
    const [sample, setSample] = (0, react_1.useState)();
    const [unsupported, setUnsupported] = (0, react_1.useState)();
    const pending = (0, react_1.useRef)(undefined);
    const refresh = (0, react_1.useRef)(undefined);
    (0, react_1.useEffect)(() => {
        if (read === undefined || unsupported?.read === read || cut.key === null)
            return;
        let live = true, timer, request;
        let deadline;
        const fail = () => { if (live)
            setSample({ cut, status: { state: 'unavailable' } }); };
        function start() {
            if (!live)
                return;
            clearTimeout(timer);
            const occupied = pending.current;
            if (occupied !== undefined) {
                occupied.next = start;
                // A prior scope can ignore abort. Do not strand the new reader in loading.
                if (!request)
                    timer = setTimeout(fail, Math.max(0, occupied.expires - Date.now()));
                return;
            }
            const current = new AbortController();
            request = current;
            const expires = Date.now() + DEADLINE;
            const flight = { expires };
            pending.current = flight;
            deadline = setTimeout(() => { current.abort(); fail(); }, DEADLINE);
            void Promise.resolve().then(() => {
                current.signal.throwIfAborted();
                return read(sessionId, current.signal);
            }).then(result => {
                if (!live || current.signal.aborted)
                    return;
                if (Date.now() >= expires) {
                    fail();
                    return;
                }
                if (!result.ok) {
                    if (result.error.code === 'gateway/invocation-unavailable' || result.error.code === 'gateway/method-unavailable')
                        setUnsupported({ read: read });
                    else
                        fail();
                    return;
                }
                const value = (0, remote_contract_js_1.parseInputProgress)(result.value);
                if (Date.now() >= expires || value.sessionId !== sessionId) {
                    fail();
                    return;
                }
                setSample({ cut, status: { state: 'ready', value } });
            }).catch(fail).finally(() => {
                clearTimeout(deadline);
                deadline = undefined;
                pending.current = undefined;
                request = undefined;
                if (flight.next !== undefined)
                    flight.next();
                else if (live)
                    timer = setTimeout(start, typeof document !== 'undefined' && document.visibilityState === 'hidden' ? INTERVAL * 2 : INTERVAL);
            });
        }
        refresh.current = start;
        return () => {
            live = false;
            refresh.current = undefined;
            clearTimeout(timer);
            clearTimeout(deadline);
            request?.abort();
            if (pending.current?.next === start)
                delete pending.current.next;
        };
    }, [read, sessionId, cut, unsupported]);
    // A newer business version schedules one trailing refresh instead of aborting this one.
    (0, react_1.useEffect)(() => { refresh.current?.(); }, [proof, cut, unsupported]);
    if (unsupported !== undefined && unsupported.read === read)
        return { state: 'unsupported' };
    return sample?.cut === cut ? sample.status : LOADING;
}
function CompactInputProgress(props) {
    const { t } = props;
    const element = (0, react_1.useRef)(null);
    (0, react_1.useLayoutEffect)(() => { if (element.current !== null)
        props.restoreFocus(element.current); });
    const section = (children) => (0, react_1.createElement)('section', { ref: element, 'aria-label': '协作进度摘要', style: props.style }, children);
    if (props.status.state !== 'ready' || !props.authorized(props.status.value)) {
        const count = props.decisionCount;
        const waiting = count != null && count > 0;
        return section((0, react_1.createElement)('div', null, waiting ? (0, react_1.createElement)('strong', { role: 'status', style: { color: props.labels.pending.color } }, '待你裁决 ' + count) : null, (0, react_1.createElement)('p', { role: 'status' }, props.status.state === 'loading' ? '正在加载协作进度…' : '协作进度暂不可用，正在恢复。'), waiting || props.status.state === 'unavailable' ? (0, react_1.createElement)('button', { type: 'button', style: props.buttonStyle, onClick: props.showFull, 'aria-label': '查看完整协作摘要' }, '查看完整协作摘要') : null));
    }
    const { value } = props.status;
    const hint = teamInputHint(value.team, value.policy.decisionOnly, t);
    if (hint !== null)
        return section((0, react_1.createElement)('p', { role: 'status' }, hint));
    const decisionOnly = value.policy.decisionOnly === true;
    const data = value.records, summary = data?.summary, windows = value.windows;
    const count = (n) => n === undefined ? '未知' : String(n);
    const pick = (choice, text, label = props.labels[choice].entrance) => (0, react_1.createElement)('button', { key: choice, type: 'button', 'aria-label': label, 'aria-expanded': false, 'data-input-entrance': choice,
        ...(typeof text === 'string' ? { children: text } : text),
        'aria-controls': props.regionId, style: { color: props.labels[choice].color },
        onClick: (event) => {
            if (props.authorized(value))
                props.select(choice, event.currentTarget.ownerDocument.activeElement === event.currentTarget);
        } });
    const windowEntry = (choice) => (0, client_input_overview_js_1.inputWindow)(choice, windows, value.deliveryMap, t, pick, windows?.S.countKnown !== false);
    const rows = data?.workflows ?? [], visible = props.rightPanel ? rows.slice(0, 2) : rows;
    const policy = value.ownerDecisionPolicy;
    const pending = props.decisionCount === undefined ? summary?.pendingUserDecisionCount : props.decisionCount;
    const settings = value.deliveryMap ? 'settings' : 'pending';
    return section((0, react_1.createElement)('div', { style: { width: '100%' } }, (0, react_1.createElement)(client_input_overview_js_1.InputOverview, { t, map: decisionOnly ? undefined : value.deliveryMap, regionId: props.regionId,
        onStatus: (status, focused) => { if (props.authorized(value))
            props.select(status, focused); },
        openSource: source => props.authorized(value) && props.openDocument?.(value.instance.controlWorkspaceId, source) === true,
        ticketWindow: decisionOnly ? null : windowEntry('T'),
        settings: pending !== null && (value.deliveryMap || pending === 0) ? (0, client_input_overview_js_1.decisionSettings)(t, props.regionId, false, focused => {
            if (props.authorized(value))
                props.select(settings, focused);
        }, settings) : null,
        decision: pending === null || pending === 0 ? null : pick('pending', '待你裁决 ' + count(pending)),
        running: decisionOnly ? null : value.team?.role === 'lead' ? pick('M', teamDeliveryText(value.team, t)) : windowEntry('S'),
        fallback: decisionOnly ? null : !summary ? (0, react_1.createElement)('p', { role: 'status' }, t('节点进度未知', 'Node progress unknown'))
            : (0, client_input_overview_js_1.recordCounts)(t, summary.totalTaskReferences, summary.totalTickets, summary.countingScope === 'assignment') }, policy?.status === 'active' ? (0, react_1.createElement)('span', { 'data-recommendation-policy': 'active',
        title: t('推荐支持预授权已启用', 'Recommendation preauthorization enabled') + (policy.expiresAt === null ? t(' · 持续生效', ' · Until turned off') : ''),
        'aria-label': t('推荐支持预授权已启用', 'Recommendation preauthorization enabled') + (policy.expiresAt === null ? t('（持续生效）', ' (until turned off)') : ''),
        style: { color: 'var(--dsw-alias-state-success-primary)' } }, t('推荐支持 启用', 'Recommendation support on')) : null, !decisionOnly && pending === 0 && data?.needsRecordCheck ? pick('awaiting', '记录核对', '直接查看记录核对') : null), decisionOnly || value.deliveryMap ? null : (0, react_1.createElement)('div', { 'aria-label': '工作流进度', style: { maxHeight: '96px', overflowY: 'auto', width: '100%' } }, ...visible.flatMap(row => {
        const lines = row.axes.map(axis => {
            const counts = axis.statuses.filter(item => item.count !== 0).map(item => item.label + ' ' + item.count);
            return (0, react_1.createElement)('div', { key: row.workflowId + ':' + axis.axisKey }, row.workflowId + ' / ' + axis.label + (axis.counting === 'exclusive' ? '（互斥统计）' : '（可重叠统计）') + ' · ' + (counts.join(' · ') || '当前无非零状态计数'));
        });
        if (row.referenceCount > 0)
            return [(0, client_task_progress_js_1.workflowReferenceSummaryLine)(row.workflowId, row.referenceCount, String(row.ticketCount), row.progressCounts), ...lines];
        if (row.ticketCount === 0)
            return [(0, react_1.createElement)('div', { key: row.workflowId + ':no-tickets' }, row.workflowId + ' / ' + row.axes.map(axis => axis.label).join(' / ') + ' · 暂无节点')];
        return lines;
    }), visible.length === rows.length ? null : (0, react_1.createElement)('button', { type: 'button', style: props.buttonStyle,
        'aria-label': '查看其余 ' + (rows.length - visible.length) + ' 个工作流的完整详情',
        onClick: () => { if (props.authorized(value))
            props.openDetails(); } }, '其余 ' + (rows.length - visible.length) + ' 个工作流 · 查看详情')), (0, react_1.createElement)('div', { id: props.regionId, hidden: true })));
}

},
"src/client-loader.ts":function(require,module,exports){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.impactOf = impactOf;
exports.LoaderSettings = LoaderSettings;
const react_1 = require("react");
const presets = { standard: 'Standard', ptc: 'PTC', cordis: 'Creator' };
const keys = Object.keys(presets);
const known = (value) => value === null || typeof value === 'boolean';
const readers = new Set(['native', 'workflows', 'unknown', 'absent']);
function checked(state) {
    if (!known(state.next) || !known(state.startup) || state.pending !== (state.next === null || state.startup === null ? null : state.next !== state.startup))
        throw new Error();
    for (const key of keys) {
        const row = state.presets[key];
        if (!readers.has(row.current) || row.reason !== undefined && typeof row.reason !== 'string'
            || row.retained !== undefined && (!Array.isArray(row.retained) || !row.retained.every(value => readers.has(value))))
            throw new Error();
    }
    return state;
}
// Keep the saved policy revision separate from the proof of sidecar cleanup.
async function impactOf(remote) {
    try {
        const result = await remote.readLoaderImpact();
        if (result.ok) {
            const { value } = result;
            if (typeof value.incomplete === 'boolean' && Array.isArray(value.uses) && value.uses.every(item => typeof item.workspaceId === 'string' && typeof item.skill === 'string' && Number.isSafeInteger(item.count) && item.count > 0))
                return value;
        }
    }
    catch { /* Unreachable is not zero uses or proof of withdrawal. */ }
    return null;
}
function LoaderSettings({ remote, locale, workspaces, ui: { Button, Checkbox, group, hint, actions } }) {
    const t = (zh, en) => locale?.resolveText({ zh, en }) ?? zh;
    const [state, setState] = (0, react_1.useState)(null);
    const [draft, setDraft] = (0, react_1.useState)(false);
    const [busy, setBusy] = (0, react_1.useState)(true);
    const [confirmed, setConfirmed] = (0, react_1.useState)(false);
    const [impact, setImpact] = (0, react_1.useState)(null);
    const [reload, setReload] = (0, react_1.useState)(0);
    const [notice, setNotice] = (0, react_1.useState)(null);
    const generation = (0, react_1.useRef)(0);
    (0, react_1.useEffect)(() => {
        const current = ++generation.current;
        setBusy(true);
        setState(null);
        setConfirmed(false);
        setNotice(null);
        void (async () => {
            try {
                const result = await remote.readLoader();
                if (!result.ok || current !== generation.current)
                    return;
                setState(checked(result.value));
                setDraft(result.value.next === true);
            }
            catch { /* Show unknown, never assume off. */ }
            finally {
                if (current === generation.current)
                    setBusy(false);
            }
        })();
        return () => { generation.current++; };
    }, [remote, reload]);
    const reverting = state?.next === true && !draft && state.startup !== false;
    const editable = !busy && typeof state?.next === 'boolean' && notice !== 'failed';
    async function change(next) {
        setDraft(next);
        setConfirmed(false);
        setNotice(null);
        setImpact(null);
        if (next || state?.startup === false)
            return;
        const current = generation.current;
        setBusy(true);
        const result = await impactOf(remote);
        if (current === generation.current) {
            setImpact(result);
            setBusy(false);
        }
    }
    async function save() {
        const current = generation.current;
        setBusy(true);
        setNotice(null);
        try {
            const result = await remote.saveLoader(draft);
            if (!result.ok || checked(result.value).next !== draft)
                throw new Error();
            if (current !== generation.current)
                return;
            setState(result.value);
            setNotice('saved');
            setConfirmed(false);
            setImpact(null);
        }
        catch {
            if (current === generation.current)
                setNotice('failed');
        }
        finally {
            if (current === generation.current)
                setBusy(false);
        }
    }
    const unknown = t('未能确认', 'Unverified');
    const native = t('原生', 'Native');
    const choice = (value) => value === true ? 'Workflows' : value === false ? native : unknown;
    const reader = (name) => name === 'absent' ? t('未配置', 'Not configured')
        : name === 'native' ? native : name === 'workflows' ? 'Workflows' : unknown;
    function explain(reason) {
        switch (reason) {
            case 'overridden':
            case 'modified': return t('此预设采用其他声明，未接管；请检查实际来源。', 'Another declaration controls this preset. Check its source.');
            case 'version': return t('宿主版本不匹配，请核对兼容版本。', 'Check the supported DSH version.');
            case 'missing': return t('缺少适配模块，请检查安装包。', 'Adapter missing. Check the installed bundle.');
            case 'fallback': return t('接管失败，已恢复原生。请检查安装包。', 'Loader failed. Native restored. Check the bundle.');
            case 'provider-disabled': return t('工作流插件未启用。', 'Workflows is disabled.');
            case 'not-configured': return t('请检查预设是否包含 Skill 工具。', 'Check whether the preset includes the Skill tool.');
            case 'not-adopted': return t('未接管，请检查预设与插件状态。', 'Not adopted. Check the preset and plugin.');
            default: return t('请检查插件状态后重新读取。', 'Check plugin status and reload.');
        }
    }
    const visible = new Map(workspaces.filter(row => row.verified).map(row => [row.workspaceId, row.label]));
    const items = impact?.uses.filter(item => visible.has(item.workspaceId)) ?? [];
    const title = t('Skill 加载器', 'Skill loader');
    const dirty = state?.next != null && draft !== state.next;
    return (0, react_1.createElement)('section', { 'aria-label': title, style: group }, (0, react_1.createElement)('header', { 'data-settings-subhead': '' }, (0, react_1.createElement)('h4', { style: { margin: 0 } }, title), (0, react_1.createElement)('span', { style: { ...hint, margin: 0 } }, t('当前配置档 · 单独保存', 'Current profile · Save separately'))), (0, react_1.createElement)('p', { style: { margin: '8px 0' } }, t('本次启动：', 'Startup choice: '), choice(state?.startup), t(' · 下次启动：', ' · Next startup: '), choice(state?.next), ' · ', state?.pending === true ? t('待重启', 'Restart required') : state?.pending === false ? t('无待重启变更', 'No pending change') : unknown), (0, react_1.createElement)('ul', { 'aria-label': t('当前加载器', 'Current loader'), 'data-settings-startup': '' }, keys.map(key => {
        const row = state?.presets[key];
        return (0, react_1.createElement)('li', { key }, (0, react_1.createElement)('strong', null, presets[key]), ' · ', row ? reader(row.current) : unknown, row?.reason ? ' — ' + explain(row.reason) : null, row?.retained?.length ? t('；旧修订会话：', '; sessions on earlier revisions: ') + row.retained.map(reader).join(', ') : null);
    })), state?.next == null ? busy ? null : (0, react_1.createElement)('p', { style: hint }, t('选择不可用。请检查 Web 配置档与加载器插件后重新读取。', 'Selection unavailable. Check the Web profile and loader plugin, then reload.'))
        : (0, react_1.createElement)(Checkbox, { checked: draft, disabled: !editable, onChange: change, label: t('由 Workflows 接管 Skill 加载器（重启生效）', 'Use the Workflows Skill loader after restart') }), (0, react_1.createElement)('p', { style: hint }, t('仅更改下次启动的加载器，不会重启 DSH。关闭后重启将恢复原生加载器。', 'Changes the next startup only. Saving does not restart DSH. Turn off and restart to restore the native loader.')), reverting ? (0, react_1.createElement)('div', { style: { ...hint, color: 'inherit' } }, (0, react_1.createElement)('strong', null, t('退回后，活动用途不会自动结束。', 'Returning to native does not end active uses.')), (0, react_1.createElement)('p', null, t('在原会话用 workflows_skill_use 查询、选用或结束，仍需核权；原生 skill 仅普通读取。', 'Use workflows_skill_use in the original session to list, select or end uses where authorized. Native skill reads only.')), busy && !confirmed ? null : (0, react_1.createElement)('div', null, t('活动用途（读取时，非正文投递证明）：', 'Active uses at last read, not delivery proof: '), items.map(({ workspaceId, skill, count }) => (0, react_1.createElement)('div', { key: JSON.stringify([workspaceId, skill]) }, visible.get(workspaceId), ' · ', skill, ' × ', count)), !impact || impact.incomplete || items.length !== impact.uses.length ? t('清单不完整，其他范围未知。', 'Partial list; other scopes unknown.')
        : items.length ? null : t('未发现。', 'None found.')), (0, react_1.createElement)(Checkbox, { checked: confirmed, disabled: !editable, onChange: setConfirmed, label: t('已了解退回影响', 'I understand the effect of reverting') })) : null, (0, react_1.createElement)('div', { style: actions }, (0, react_1.createElement)(Button, { type: 'button', variant: 'primary', disabled: !editable || draft === state?.next || reverting && !confirmed, onClick: save }, t('保存加载器选择', 'Save loader choice')), (0, react_1.createElement)(Button, { type: 'button', disabled: busy, onClick: () => setReload(n => n + 1) }, t('重新读取加载器', 'Reload loader status'))), (0, react_1.createElement)('div', { role: 'status' }, busy ? t('正在核实…', 'Checking…') : notice === 'saved' ? t('已保存加载器选择。', 'Loader choice saved.')
        : notice === 'failed' ? t('加载器选择未确认。设置可能已变更，请重新读取并核对。', 'Loader choice unconfirmed. Settings may have changed. Reload to verify.')
            : dirty ? t('未保存 · 下次启动：', 'Unsaved · Next startup: ') + choice(draft) : null));
}

},
"src/client-notification-sound-data.ts":function(require,module,exports){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.LOCAL_NOTIFICATION_SOUNDS = void 0;
/** Unmodified Freesound CC0 MP3 preview bytes, embedded for the closed browser bundle.
 * Source/license/hash and measured signal details: assets/notification-sounds/SOURCE.json.
 * Do not replace these author samples with synthesized approximations. */
exports.LOCAL_NOTIFICATION_SOUNDS = {
    "toast": {
        "base64": "//OEZAAAAAAAAAAAAAAAAAAAAAAAWGluZwAAAA8AAAAdAAAbqAAHBwcVFRUlJSUlMzMzQkJCQlNTU15eXl5kZGR0dHR0f39/hoaGjY2NjZSUlJycnJyjo6OpqampsLCwt7e3t76+vsbGxszMzMzT09Pa2tra4+Pj7Ozs7PX19fv7+/v///////8AAAA5TEFNRTMuMTAwAm4AAAAALA0AABRGJAO5jgAARgAAG6i7ZqjUAAAAAAAAAAAAAAAAAAAA//OEZAAMHQFXBKMgAA5JkgwBRUABzZIFC9/aM7xEZ//cODgMLogQkOAaCgolb3/6JyiJXL3////L///pX/+iJligoZJYdg3PIAXBeH8CgoKUWDQPDN3e/lxcXe4QXPPggc4IRBygY/lz///l3/wcOFwfeD5/L//0IQjSEIoDgGBxAAcF48UDwzd/T3d93///////hPRP//l70FEkUMl7QUFKIERx+Ae93//AAiAZj4i2mjSABdk8HQEAAEFAEuhD//PEZBEcXdNZf8fkACWkBr5fiFADsNXRRBRbhumEQ6GLKMB8TU/QcyWpeA+7ailZ0qWlUSdUKFGsysRiJqpR1vKEqRuDK5E4TSZtlsPYy7kEX6aRYtlxyzpJTHo3VpdVce67frb0/2N69Gmiw/z8v3zHDuf63oviIwC1TfLCrReyXMprynWEa1zHVndbmHP/rgKja1F5ykl0z3Gbt9s4487+Ost7rzXcv/9/+vluqtmmuWqu+fv/q3uYfruXcd//75/4f+97z/v/++f2mrW7EoicslM7Ern1ql/n/3//f/qta9R7+u4eP5e1QACVKpAmCi2JBJ8Ew+ig8LAglJQLgAa2QwENReLZ75hzxoa/vEYiESKg8FsBYTAazfV2Kj4wLkfMxKYJA3/ZG2F4toaklGgmGM37iWNDlJDsoIUUDIuhY9dv+F6FceGHqeapzE4ihSfea9f//yzHRgppjrupSSzZc9TL9f///y5xjkRGWKD4oNJ7/5z2IjiZC6XTChaN//PUZAIb7f9pL8fEAaZ7ox8fkItDdokaxm81kYhSKjWv740pv3SiYxhPHY9BWM5AXFoCAk4XwGc45IgADYMEmIqVhZ4doLYB8geyCYFaumOwujtJsdizQ+4baOAWaRxBmMEDUji2RMmCoTlhli2RUgpgZlskjZMmCDCylITQzNy+bIorLpSZEfRblhM+syNqk3L5+TyS02eo3HKHJKhYTPGSbMpCTi1m8+hmCBOD7FkEFKRPkWMWpEytdlLSPf1OWSfL72TdN607qFtIcaGx4xQSWk6ziaTrXWiXmRpq1/6FBi4tN/vpqbrUkYrNVK/KdQEgAM4NMmsGwNAbi0SCYXiYfpFBnyLCzSiAUsgYjRAvDYJALRY3Bti5Shcc8kzz+OQSYs4aJeJMZ1ITsTfy2cIMNZEUzOlBMs/nDeaF4lBuqd1KYsfxCIWUKRJQeiDlVyocWZKqV/8mhlSqWl1GamcxJUxPG66KKFS//1Hzk1MXRT9bnXUkgiUFOr9D//2rqQSSTR1f9VlTc9p/KohLtOkgA5du5EkCnLG/B+P64v57A3ksdOC5YjKqwjF6ZmYs//PEZCMcibdRL8foACVjCr5fh2ADJm8Y0lZIfK2nBMjIA6ah1qZuJsiMM+31a28sqgGcxrU8OxSklnrnjDK0KXcgOCHhhlPHlBIIMaOvV2ovVwu8rQ/HpZlf7nMTdX9fuMxmZlu6beq007cajt23nzCYd3C1Zs43+XJuWLDRqBpFANm7rKpEYcbjhKc49v/+pVf6ekuEjv7y/6amjNE/0DTVT/+hiMzO41sYEmdYdy//yrWMMdcgO1eta3l+v/HDLWX5Vr8zLca1N39440ouCvHU9fjg8kAOSSNEASSSNxpFJuMD+k+rhEXESPuB0CXioDGsDusE9z6iM7vBLMsnh8bDwTIGlLD8uTZKvLC1DxAk7pR9qrk2pjs0eaUU76tPqtjrq193e5nPaMOp9t7caQsPf7pyzzyF92O2Z6fJKJNh7FnzScuVo7wd8zaYRaybTD2fNZrbNkdaRTSbTP9LuTKY3Ouj+pjB7H8xyr0Nzum6ViACI/JpqogGl7tMaJIT//PEZBQcneVnj8fIAKZj6sr/jaAD+dYasJcjSfF9EPP8vxY2FSjJg2gBzI6i3WUgbHSKBjId4gmmIKhsgAaJDnDjC58miCFxCF7hNqZRKhemWRAgZFxZZPFQck0IEgM0Zq2dZXMENnH0maLOJk0ShrRZR00KpFDUv03TPmKiZMEarKTZFJ2W6Ros3MyflYnJoktRRKBRIwiYs4a5cO+2hddM3L6RoyaZEzA0LiFCakodHKKJ41IsQIiRBVIoosiy1KUklq/SLjFw0WXGc0TTpum/kTIMYmKRdZM1YunkkZwGf8XhpLgADK0AtlQNB4dUibBodF/ZbOo1LALOdMTAdYG9IKETDVJGjPhiZIP2NmWY00yHFYdhLGpoXTN/Jp2rJ4Ucg5QHef/ZBNJFykmXjpRUtX5QRWpUwK5WJ9MxTQOGS00K3dWZFpaF1IFIwLaji26R3/+hUi5g6Zg9MwJtFS1srnV3//9kTZI3dRuyBvR+hp9f/////nzYwBxbfb+V//PkRAAcZbs88OxsALPq/nnl2dAAEkI///88cca0ix3a7VzpKaMPvfVIguXTBMUNJSyVdoqDmUFqKpggCBAcDBoFDTIpwy8eQOeOSPs/UaiLu4TVe7WuZ2K+dTWe7FvsulViXxqpXyoZJBkM2cLdq9vWFrtjO3GH+gR9YW0h+WXsohh8FPQHFpiN5NpTxSNwqBIZn6nLdqMS66+Epc6PWmgRGxHJ7b0S6bno3OymXaqxpys7jKWUzz8tNsYZYROl7ymnM8fuZxGdwpbOub7S/Tc3Lc5VlXmpVnj3WNrLm+frv87reWWXMf1z/1vVzlsID1gcQWQb//1J+SA/9/9blstkNe/W+5Ww5Yramc8llGDAgNj0FM5VhS9BxlJEBAQARAxExhk8Hg0Jouk1SFVKOlllNjqrju9f7S87fzrX8cpdTU17uOGW+Vozy5lr/5zf28se2MqWYszWPIZjOdFQ41ZdT352tlLbtbPU1G6lNcjjuV37lEZhc1LoKp4OsP5M0MVlsheKGmlRumaM7z+Pq2k9czp903KTda3Vwms7cRs7pr97vNXbNXU9KZzK5Lu08ppa18DnXLOlgbMEj7+aAs13AVzBjvSlAtIgAAKfyvHFKUjkgec1Z3WO9fWHaV7x//OkZBgUbcU9ExdJZBW56qL+AwRYIKIiijL1JjQask09kWOPYgIyJpAxnhuoaTVff8oapVKpWrkrzCx/arP699Zq8vrQgUBdkFoihuLU5wUUNp+W3XgNyXLhgFWRkqRmz0FTCsmlmS0BE+crYHNFM0kC05CZTfNSN/7Tdf5/vltVqdetlX/vffyG/I+snlZ7/3+8xbcrem4wIxgCQ2Kq/WABUNUAm4QC53OXN3Z+t27VWrlwNA/tk6XAPKlC+I5AjaxSsreuSikVqu6WS7GUqhh+36bNTtRHfs6dv0kBidREEpzPSQHIgN7addatZqOj/p/9L/qLe5UD6SEBf8k7v3nlJLQ5Co7bhNkMBF5wrJ26eWR6O0/Wvff9N5K2M6JS//N0RCgKxQNjK6EUARUiTqr/QjgAn/9blVjCKOxlHjjIBtIjcLViYCkQkkWNM9H1/yA8BEr8VAIjcgej96TWqEgKxQBdRNIBuzgUw/LLFox4cMMzBwVRJh3njcSjHNQdAoKyJFbm9FNW6JKoa6T6ndDlcmSZE/3pRXXNKFnHjWzcx9/VV+r/f9XSkqTEx6W8tfoCoqcV/1oAB1imolkAJVW6u9JwjtgT//PURBAaNY9Lj8bgAC+bEo7/jcAA9jKyyTIYLySkQINu4HBsRtCpKg1PO3qRBtmSttRQyYcCFiFsgYugTdZ5J+VDwp+dpJ8MOgumA5D8X8aHsuxrv9S2orSQO/crhh+Jyr/fu4XLuFzl3txkcjv286Z3MpfbvW8/5T/Is99xx3rWEbr0Ur5YtUzLpDUlHbEJblH6WauU+VSvc1lj3udbeeduUTlitEJy28tPPz9D+UTkff5et71R/3GzzeWqmf///T238jEswqUmeVwcn///0HwIGA+UdLgAKDREOMIWOWvVsoCNgD++oyH0liKFIMQcGDZHfjklBwq0efKASYLspxVEKoAEJZUu16GAEUGQxWn2ja0N+Llpf12lpLUX3KaKNZySCH/ld+rjczsSOk5jlu5nKXRv2MK1l+JTjnWuapqTkss5VrdBLK0Fzlq9zL79e9cz/fPmYYidWva+SRjlavMVo93C/3Omr3td7lnlf1vC7Xw1UpbnZZ+qmNyk5l/OT/a1m9vdDf5z+95+Est6jO8KcgVqAABwiIiIEjdG2+/uslt2A/67iKAMo9qEIArs//OkRBsRtVFxj8K8ASQCtrpfh3gDJ1gIx3nKFx4GGXw5WnEkBkP1CD9XEFb1/4z3/MkZiy9e2xfddPpqRrW8bd8RtsE/1LnUCPjf8ObUj6N/4N2uDB3vGYWNXzn/O7W/heKrWJVRc63ve//iv/gY/vq29U/rS7L7ML5ijZBUUVcjxReDfEw7WAKBNomyNpLLHG23ZAB/b3UTGIC2pGCe5yY3yLg9H09Bv7YdMnpK5hZoWkkORQQ41T+itzcjYtId91xfMKK2s0erVbHtVxia9ImpdaxS2fn/5zRuxSuZ7b9YVt21a0m6Xxb4riPT03ea7LneMxfLjWcT77VFg4n1e+M47jDbWps3amcu/vf890Ph0L/68TxNNQBrNCbiSTo///OEZAgKxS1VH+KcARQ4qp43xUgC7MhCC5XEZBA9xoAt1B2as6PJYxTjmsmbq81vsiseaynMhOZb/tnscqHEGRU1U1v2VaISnTT30f7Mq2TMNLzzE78a/6a1/3IU3xIaFcyLACyaDWpLg/6EOXUisUCiKlChr7c1ifwqjgSJZqNCYpTOJcohIpOlDJsCsZpsMiwkLOBQec+BTbg2KUW1FA6BwWCxH+EG6jYxxot+2Vu+KpVvAAh1gBSJATin7uz+//OEZAwLdMNDbwGCLBLZCp7+AgxU1t96XLhLHT3u8xxfTyyE5XGD4kjM7b6Ii1uUhyQQSVQTwZHHIyW/JZ2d2IOJQuUAR0PPCutZNQbD4uJQBDz1DYNBB9DugIletqhN+pVH6UgAVMYAS/ON4CVSK7HkdEC/YTvfru98omJUvBuVL/v/OeGqNf4fbFkQKHiSV/wASUEhMtpNrsWCQQBwGzgAUocg4RaWMkCNH0jOnSsAb6sByRtOYeqXKh+AhRo8//OEZBALJStTLwEiLxR5Cn40AwZYgNSLI5M/9JFs/apLnQJeMVpwtOWY5jpSRx2cyqjtBvK/0S9PuVEUxjdnv6OZeeYM/pMj/KZ11BmHrBoKfLAXTa15H4huDSN7NIA21A1AOFJn3s1x/b9HrASh8qOpsOYxacfO3x2SXAh0d1XUIc1ardaVKhQVTEIb9rckhIdfX6BMDSACJQ+CpIrWokUgqDo4aCoKPi7lt+46tuwAAJjsg7ZRzAPYxp+Mnmya//OERBAKSS9HfwFjOhVa3pY2AMR3hgA6P1+dGr3PNAlSyz5/WB1GmTlLYqoTUGWRiTv///3+yrGEtTtUqNl//+5TP+5/Idv7okc1FBMcIuW9HMldlbGFwALMBrol0MNRDxVrcBi/5Qo7xyAQ7sJOSTo9rKhL9VRHdnOpCXT/NfofY5nNPrIjf/pYrbVbbrJOU6EKf//3Iyv6uSeLQDSb9l/iSLTIceRf/563+9IAW2Af5AeH/3NRtRtSxdxLHyl9//OEZBMLeSM5GwXiShNZknY0A8R4QMysLe2RHB0YINpBte3d9xM+oUWSTOQSZVMagtjZFWBMf+lNDPCnILHPMStxLV7FTRWsllfqz7Zljg0ICIA/yrvgshIKM/kULAAmgFuRw/xb1xXMmIqlgRKwZI468NVp0QGCjXjaw21W2e+mrJunmsxjOZgHMv1opLORWdVFjEHuez0nDIcH1NdQRJAAiZN/yJj1AoPLVQALoBvEmgZ332q6risCG7aVrEjI//N0ZBQKqSk3GwHjOhOhBm4+E8bIXZV5TrYeqdAgsOgAMzdKL8PiLHyTprIdfUHC1//y//lyIhGdk2RvL/n3quDJxReRscJ2h5GRQURwjv9QmZj4YUVAEsgBqEgQD/2nMjmFOoRM5KlW4riEeqAjYbleXYLI23YYXMlnCp2hQOkd/g7QSA0DHmo7FLOhcFxEKiFNCtowRmHnIsVQ8CtGID6f8x+hAAcg//OEZAMLlVUxGwMFOhK5CpJeAwZyBcQYBv9drfnupXrbWDzrY6y6LGvRZ/pI0sBC7eDqsl6lRtfrdynZmOKI5zTvcj+zKt9yuYw9TMVqK6nfKi1zIHYyKlYtD/h1kFilnCKku1ZF/6ixW8IjCLDYAFsaLkjadA+ev1OXfaqwEB3W9fTICXiFoAC4AOREiy5NEWlxGDIThREPOCcF136SqQmkCBliFBYX8UU4w7birzIIhosj/PHeqhClAAugIEtT//OEZAYKwSc3LwHjOhTZrmo+E8bIU4GMZe41ukLeqHKlPf3Nlmf0nbMklVMwyZ5/zhamiQuDKoJQW8yCUdyOn/l3L/9CDODnyev8hQ9JkVh5/ypkT661EHQRAdNyWcwHGUoQlI4AR3AU4kVgP/d7oFdXYBe0jM1P/uCuRXW1vg5ThXy2IKMKqNr2ZNSPBSSsZspg10Zs8/+dPMzu7Z2qaUkFtbvKraZNF4Z2B4RPg08U/lT7NShyxCoA+Aq2SgGz//OEZAcKfWs6ywElPZTKnnY+AsSX+SyVV70bM18wRnWq6a5pSRIfTYju8tWRcR6md2KZRVCKZxQf//95UIcwUY5nR/v7OZ3nHItsyGZsxWeyoYrG/b/mOxl9WdWEYQoq7jYAAkBJxIqAEpzo3neCBZe1FUBgumspHpdrDyJke+XV21UqO4UiIDcUcSRFDQp0sdv81m7lc4ZtzGbX/97S/t0KxmYGiKJdb//ww4r/JmwGFMVd/QYMRnWKUp9YrVyD//OEZAsKpR8kZQHlOpM6WkwQBgaQNLw9jYuDlEWSMFOqEAlExXORV1cQK9mMp3dHKMESMhVdBjo7lZx//ysrKhSnFKCYDsdnen9VKYSERUTLURXOw5UsqIRR6hxu/e1OHefvdevjIpvKQWttLdlYZdErtQpBkFlpIGEgx2M+xHQXNi+bkZ1nlIGGISspLf/48klITsgQyENp2kfc/SxGDBytcvZ6uu3l57HAS4E9ff/Tyd7uQgCOVjg5qNRh9w1O//N0ZBQKsS0gFAHlPBPSVl2eAsp1cxA1aBKkuZm9UzsTc113dysQZFHqpElPI8jlLNej8qaFoYTYaLoH0IqLKrX3Weww5IRGhwhEKzqRBYr7JRdGMM6QD4BkjbgA52xG1sSYqIkmGtgMTVI2esVGZswEYaZiyEPOjqZd1MyMU5yLuszem9ytsZqCrlCLTIjOxLmpMlksIEErq0qHMpFV3MPLeCsLWiY3//OEZAIK4P8cBAHmPJQ6VkQ0C8bNvO/XLfBesAH4xlbHU6IJ2qoYsBfDWEuA+hqHC/N+Pvd96lmv5eaz+qrJyrRR7s61ecfe3Lzvu/9cWzGGFaGdVU/z1+2TcaymLpZwpTHRJHXXjYUFogtgQH/97mzV2s7SHwpmJaFeNE3y5Q2olACgRpXP2CFSrhP6Knaqsl1jOjFw5xxM1+/z42cMexxNUH+TJMp/5nUaKGD9P5zn3mFiqpAZJBTjt6f38Md5//OEZAUKIPscBAMDPJS6VjgIA8p442rO4i01sc3TVppdij7Q4Dv5oczY9lrU38oJfNWft5krMz1IVM5+oOqRM/nPP7/2txTjixTHsucJ9y//gPPICO5XzULeR/zIDna++yZ18a+NQu3nyOAsWnzCjDMAdDSSbecYngHsJ1mTr2NDVssXi5Bx6IpSur8hFRyKyOMe6/Lsz1KHVEEIER40x70sX/a55hhn1YzmM9iMiJOfGtdU/5dNjzd+rWfpmjM0//OUZAwNgS8SAAcoWBWSWjAIBgaWaHDi8feYvEFFg4qma2FAUGAXktqMNJjNSMzmU1kznxZ4g4mMGPO7C78D5p8YUP64+u06kPRgwbjtrOB8HhMNqhDY41O5pnlHDoULEsCe1N+pZQ9i2HIMZm4qaJXS92wUJd3r/r3KaVDpCIT/1olDrYVsM+dyGGftxQll2HaeqpQ0FrLOyb+3RKDG5WkWdFDBDehJb384eZ+VJlEgtgzOfqXt7a01IchAkMoZpl+1LpRVCtSYeKrqkaADuUteVRGLV2gvwFOMPCBXdpYQ2ZtQKIiqqmxRNN3xFFFI//OUZCQOGS0S8gcmWBqSWhwADkyx28MNTl34znUp5bbW5Ff+uc491Z/mtpaL/O2f1NaRbsYQxcWiKyG9O2tv7+3SZzY6e9EnctVRHRvM5zbsbiLFjf6rdrpKz6a+n9P/r6v11k41XuSaEPo/U0lc2z/w67imBszstZIzCBQISIoxbVRZmq/ngd2DYtL73YNqNoM8nEIREzsllAva2lkWxszdeLSiLjucSzkCOhcI0U1M5XyL1i8Q9NiqKxduW5hzVNlzsfbco9UwbF3algPHXszy40vMbcpyfZpzhCyrj1JSwhASW5awqF1WFiIY2pyb//OUZCQP1SkKoQcmShV5di32E8rIGyyBQ2Wu7nGqf2FVBJPFHLcxOmYJI1pGftWiv+c+98hbeKRZcjzCQLYUMDxZTvv7efDsUQAulYc8/JZ8v7bnFzlL1IzEhABjwmfTj9PW5c3V37dD9zNqulaPQ7IgUgDc3VCb5NdUjvC0daqhx4iRUQSI/apKO1uJkKoFYFioxkZW5m5hMpjoV0Srm9e2kjq9BpsGjAaDTmN9IaIhcJB0uveuWaR/63f7P67//uc4r/6aGwCtezcS5qJeCnTpewtUjNaGqGjM+LcBaFxOkCD2ZGR/97XpM5Zvm/+p//N0ZCoKVMsMogXlZBi6HgwALhDIfe6lmKHTtL0YiKknh0q721AUsSI/4sRDvjNG7hYZq2MmtN1Tp+t8xKU2NaqJyqlwFHbiUNRaratR1cpb2Ny23MwWbGtBjQjAFKONIviRzQ1KtLPtaNNbNWqTXP/9NcPcFHOSHNfA2oaepWpa/rpYa1UOl+v6KGHg0CsFb89vuUtWpVdad3o0//vV/urQCAQk+T8w//NERAcAAAEYAAACABLQrfVqCN7AzD8gwpmaurSoa6fLk0VOISYsbWYoV4iBkFQVqqeIqzvlgaDnWeEURLd+o9/8RFv0cRA0e1HlYNVB2WPf/ryMS2CU74iqTEFNRTMu//MUZAYAAAGkAAAAAAAAA0gAAAAAMTAw",
        "calibrationGain": 0.9363325323920169
    },
    "modal": {
        "base64": "//OEZAAAAAAAAAAAAAAAAAAAAAAAWGluZwAAAA8AAAAsAAAk2AAFBRERGhojIyMuLjk5QkJKSkpRUVZWW1thYWFmZmtrcHBwdXV7e4CAhYWFjIyRkZaWnJycoaGmpqysrLGxtra8vMHBwcbGzMzQ0NbW1tvb4ODl5eXq6u/v9PT4+Pj9/f////8AAAA5TEFNRTMuMTAwAm4AAAAALCIAABRGJAO4jgAARgAAJNiRxMPtAAAAAAAAAAAAAAAAAAAA//OEZAAMuQtTRqGgAA2JEnS3QzACiaUSYBD/Ey7967/7uHFvAAG4NwXg3HkA0BoOIFDERE/RESv0T//+Xf/d3v/R3e/4QXPtBQUMpxQURP5dEr5d3RKkXBuDc8OAAYAMF58ECgIB+IAxlAxBAEBoPvic/////4f//KBiMD4AA78QIAI4AAJvxP4iIhOQQc8nfiLsmTJp7BABhemECBCM/7QQIIOQIEEIckEHfwfP6f8o+9U3R3LQAdLV/4IAmVMK//PUZA8cWhNZfsxQACay9p4/mGgCk6/q/HqSM3Pgyjst0j7KVluKMyWhHRPqF6bONcMCgPMA2JJoogELzNjgIFhsxDxcJeL5FTAP1IaVmkGn7kgMwBIgZE9H0RYEQnRSCEWFAJelIQmEpEcFngbuHIQaouGgY3SnDxkbg1CAMAxgkyXWMS6gTIGEDjTQ/BqKMP1izQECgIAhkimTRsdMkiiTRQBMgFIBq/6RcFuAkpMv6gFyYcsTJoXkVJVJD0ijWFoAxW/mCHgJDDIf5kSP+sqH1JVOtSRHkDRJj/I5/81ItN/9Jv8yKqNak0m0AoSEzAIBiAQDTGu3N/pVdWFP17Swl+VoQK3JrkbWgWuM4+GhBBEGkKILEfjRESkIMeaAXEQQcyBqBLwCQLpRYCQCLCIcyEvFmUXYIALiN5KssRsRA9dYfTEe2ij9BBAwLhcHPU9EyPJVP60zdttQ7TJJWgkpq9v0GHOm7frHACydCrqZTaC6Wkv2T/7+NZt/f///p+3xSgwVoABwgQ6//r/hict+DFBui1MKIGS6UUHfbS4guRkRQIxwGAwYBqeBgZYH//O0ZCwbMg8/LufUABjDfrY/z2gCYAwlE4ivDhNCLFY3WagwEF1IhockLoaQ6iFNygWyDEGmJTICK1AcBwMXgsLeDVJdaVelfbp1GS2NS6MsFlwGKQeBmgFgHAEUU+aF42dkVOlWpJ0X00VGRuthCUDBg5A1mAQMPAcVRHC5jcxNaVFFPU+vo5iUSdHUIRAZGAYN4Rw1pGyknMV7otfq+oyKYXyFtPV+r//+izB6JOmrf///UpzMMXDLnknSLw2iqZHRnrPBwAQWa/+PXNSBgcmXdYJU1iKUvyBrXW6SnQUczJdBJX9E4kiYkALkVIok1SCR2iXH5r////8fNT//+//OCQNv////YWIyq28oI5k6SkHRRZ7I3SUZOElm1Lb///80//6qAgAIgAAaf/7/uxu/m+wvgICGEIRNY8+obtSD0iNRlgMCCADEgyA5EAQM//O0ZCoasgs5TqfUAJjb/sL/UFAC2i0GwWJOOYQAiJfTZYdQMnJM0MAMAAEQnFxk+TRcOkyXx0GihvFwZcG8gGFxYAMBRzzdjNJrLXMDRNNVk3QWbEwswHLFqD5AMFJ8FHQMyIJlhRoZn2WfVWtI0QdJVBMwcoF83Efg3UA00NQCQKSRRLxIGiJlZl11WoNUpN3rEJwHggDBQJHKIhQdBqCCaa7O6mv1dI2D8xFu3b///UkK2f////oJDcGkpuTvIGWFWMV8AVS7fXMwaYKAyhBMoJEwQwUmNhSHMBTG2E08dEASEY8KHbBS6D8gH5izTzy2vR/////kTSSxxxp6d+iHr+tio/T/9v7fs4GROMRv///6qWf////5AKp7////88aEjwUIdVVZKAABGP2iIICP/L8ZTIyidA+4UtIz5sgSjEXQMSAEAJwDGgEDQhoG//PEZCwcsglZfsTQACZKouL/mHkCCEuTJSANGGFZWOjJlwZ04AsdAkuIuREqAAFgUNFUPXIcI4J5TB6QpYpGpszLSJ10C+movpmA0hwE0TxgMsLIEAV+OonxoKQX6gbxoIo1th6p/+sVkW9JhzCGi4xZZXl9ZRGEmXUhPIWAHcXj6pDCe0yGABASCvmbJpy+X3HPGbNxRxQBaIIaO+kiomi6RwowUnDkkFRMb/0w2QBgMa+h9SDFQzTTf+TqKKOYpJjOhyYcoQakl//4powQcGmFVpaJWVG7JI8po2B/5U3/DpQhWY6AVkSgjDCGV1lAI+VnHsfrkejOlD4s577sxY0KIQqI3vGeJP7/O/J5J/AEgTxODnVfkwrZ2z5mTG1OHO+iUa0LG+jrZ9TkaXn/6HyAE+X89PjEZUOeN//+FT///nGAOAPSbVTNXD/c7V5Nf////7df/N6f8M1Pw9Y//7XHfPf2+U9SATNwAYAg///9VzSrLBWkkDmN962ZoMM8//PEZBgcqeNFC+fsASarwqWX0IACawbjIiruzkWKruCANS2K5dtUzxMvrQQvpxh0AMREgXNNeUCfqHs6XKve3jKMr9VrIoBSLLL9wQs/ff////////3uf7Wlz7DJddVgYdNxGIxS5K+SWK4UFirdz7ay/H//86as3ICAL52cec/nMaW9lDS5gaUB0GmE7s3LrVNl/N5a/KrJ+///////////+svx3j/aB/mBAkANCQ0+qtWW5ZfG1gWg50tiYcbGe3jWt2aWly3jyrSwXKqaghqGI1qrk6KwuPKr6oIVCZTZ4oPuBEDIWf+OQNFFRHB85Ol1aRqVlJekTRfmAvS8aLZCsuDtRRUZLMQzQxTOkZVs2a62mqOiTJeRb/+iPk0ZkZqXiZJ0zSpJqX2qfo+uvKZdM0d9frPGKtX/rMDf/9bb1MtJE8YrKKhyiQALhRCfMaRlEdE6LMGoLeOEgbsaDpNTymYvOm9TjqOoUy6ZjmrOKJVS0i8RUcSBsHfVASEA//O0ZAMbJd9C+26PvRibfsb+asp/MAUf////uzhl3d6hkEmcam5mz23/bzdpqn1BpkBMLE0O00dyyvU6UVZkLav87QiBTjD4SAYP3It53MuWIqgblMT+HWGg+xHBcYxr/X7KWQrmJfHSFAwDQwTyGNCBj5JQZsoD7LCZBCyTZoT5gXyoRMoukeSY2RLxdFCAChBniiYGZgs4tc3cvlAMhAa0IROO0woMyGikdLw5Biktv//uuyEvF8RyBkXA4iWUgli4i/YUuLjBft5esub53S7a/gxoEV82tgjDGuILHIz3jxEI/9x7jVifzgAkIkZQxAiJ6/xqByjyJArAOt1YhHrb1dJ2vybW2JmJUf9fJMAqBghoNCfbzPfVzt///6/GXFlVKLt3vdv1RnGCCp/6Hb//Mn////3EW/IouRCuLs5mQna6oImAgmROLkrftQGz//OkZAIXAd9FG2pYvRSzer5eAs4yJAgIAY/////qAIO7c+rSXKWApRRde2Fb7po1uXWpQZscvy3zfc9Qa7mMPT9mmGSBo8bePbEqSUYzcmpajaxMEOGmMTeZiTI//1KOkKtEuk6G5DeRkiGmrGyBsp0qSOkm1LrXsgS4C1k6ikpSuz1EOIMQ0Zk2WyX75FCb////2uLmBKxkSSRtq1Kvjyy3+lESfZwsoYiMpjMt5M8uY0tLbpAaZ5pTDtyOZwU+zzvH/40L+xnga+gCd2AIQIUg5+QQNtJSIwq2ZBVKHqvK3f0f6D4ZFwycaUPHH2/8ov//r88szGm276szK7r/yoEV//zf//////+prt8pSJaPZWX/WrBE9cgHagT/tQL5//OUZAIQof1XL0VLrxEDvs5eAkoy3BAwRAV7/UPoTEpmKRYHsusTamQF0SbHTQvPnQ/E6WS+Ylw2K47CrZlLOgG4AGFwTlSU5G7aEpC3qTf/+r+QkpYenGoy0/RKt/yEKD//cq3/84m////ucWUVQGCYhOP46iwlj44jGxNOoltqcTUN47kg2tmuM8s91pGooyhVzw7//UoDa3RMAkYJW/oj/s4CMtrmzFoucUKOwIDO/r+gv//5fo////q0e6M7PXuidf/N//kA///f////6gx/2L//////ER7flQB3WKzBGziX//iMT0lyw3J1OYwQ//OEZBQN2ellfyjor47DHs5eAcoqXlbUBcLs6sp4lP9ACIFQLzBorGLvZzxC/r//+/o0fLmsc3tpZ0O/54j//5V3//r////zEUVgSEhlP+DQRSz7DhJH1N6VP/G06JpUvKClCgNACFBUXPsh4HT/WA3njIARMBWmJw0jHA2xWVq+JdA9//zP/6dr/f///xtz////+v/+ga///////85xQn8UMnyC/+q9kIBhAUU8gkiACP/U6hUgfYrUSy1zjzlq//OERBUKyd1VHyong5Vi+rJeW06yA2WPIG16ZtVWpIC+AtU1H+2pwWf5f//1+KLljT7epq35//U0RDv/5UUf/6P////6QmLfjY055rf//83zdGQIg2NA3mwDCKNKOf//AVD+4xME0nsMRqSKxG/Xaw5jRb0azM2qddIBJAkbX+mru/oR//+X0aRciWIPs8+m6Mn/lQ9//1PCU7/+Y/////0FLeEhUYXb/7VYiQJXaIUMgWf3S+s0WXrDAc8/KZr8//OEZBQNod1LGwHzHw9a+p46Ao445lp6QwBax1ntEtQ9SpMTVJxaQFaCCJ86tXumX8poj8r03//9fUtM0NSoeTu7prTWpSv/8dAhMi//1lweW//oIf////UWU/3U6mpqUpG3/qr291apwUYPO+gBS/QACOHVtgOmaLq/U86oYEzfQ3V0cifX/fQsY3qn//q3YVNOtMpT5+q/7Hh7f/0BFv//////6wqd///9KgJZrBBCjCnr/mRhkV8+rTZn2W1p//OEZBQNPd1TLwXtPw+DAqpeAU44r6qD79iNWTsSbGYysi/Hz24NWIpHc2d8/pH+hnUU28rNv//X8zc2PmCNv+rU/+onBuv/+gLIeLXf/yo3////+wOAbkFdkTKp1J6l2/+Xf9fUkVmT/yoH/9AIzB4EGxEdhQHvkeIeq6hAi/R9+GBEF5inmv7ZRx4t9v///UsYqo6f///MEP/+q///////9hUXb///1QJ98yxCzi7r/qHO6LCRMK3EmU9HwnEb//OEZBcNVY1VLx3qPxAK/rpeOktC6669vUn6zHmxv9e3/v+UwBbXK8C2K6prmk6/Ekkt//r8qew+QkMPc+RlESVmFrf9Rgn/1gPDpi//nHf/6zKXs59CouBcAjCAakNZaIV/9X7w879IAs1pZyAaTF/5bcNXRRUWgcyqwQ2xuaumj/QVqCQMGmychjHfscd////7bf///84U//8lv//////6DBIjv//+VQLdtjBEnylZ/mlUoI6Di/TrnFA7I5iv//N0ZBcMMQFRLwXqPxGS/ppaUM/CEUWdYlOXTS/fSXljT//O6D0k0VcyttCpBtnaFiV/Klv//kmqAoC0ThcCKJhgOiuOyRDixg/JDBiTEX/Iwof4SX+s7//hw7o///kwFHIkggBUf6NQqLDPMJxNPG5bOMLFlH4EIf7VVUo088GBVHq2RbfWVb////qXLOAJDjtKx8tSof/jb//Cc1v/5j/////kWQKJ//OERAIKHX9RLh0nPxVzvrJeUFWmoxDE11w/wt1BLFHNlXMG896g/9FqfLK22XfzuyjwUNtFOvGd5urDpfx3//6N1BwZNA0iYhgrIk2GhQuOmSbjT/Uwi//8iQ///////0YHygS3KJhyjFTX/VuFpbmpp1I7XFVmddCHtQjAuFkfHzltdjFZCACsZziBf///LBO4mc3js3/5F//U4///T///9bmoXEkTQ6SoeaklNRzUdk////9kF5MqAltwQhL///OERAYKzXs7HDXqdhVjAno6blUg6T5UG+k1E7UXfMn0+MK48XuPbOpIdPV7AZgBWTbe81x/6HZU6X6FRpb//OHERCUKclKEIhjyNTx4eUW7sa23+whwChi//uLtP/VDv////QfABayQQBk/9srJRNqZk041pWqgsJsao0mW5PvY0NLbrL5F8QaTz3Sl8+k1i3lH//9Wo8fhYYgHaKy7mrqhyt/zwbS7//YQohnt/8m/////PCUTf///JQHdayxH//OERAUKuX9LLjRH0xWjAp5eaxqSDWw/10VDHAbQ/1oifmaxUbcv3rDumZMii1J/mIgwQIwQ/npo7poKNMxLSc/cTcRKX//X4sc4IBkHYi3tKmcn/EUBxb/+EAit//Q3////zYUYCXWRQNw5KB/5w9mIZCjme3Fran2v7vvcHftDHF2ututZwFmFkanmZNXdLqH1vJJSv//bytnKBcpzFmUedaldlf6aJmf//m5cb/+p/////jGLpq////oVAk2t//OEZAMKiYFPLwWKNxV6+p5ealXDMEbeZoH+S2BakiZw5j4rosZZOaTwXC44xAln16iYLZo/Hp7H2efyx/45//6lkmoPXGgX8iOITJipfRqm/5xMAcp3/5jf/////10ZFQUBTkhyAKLrCxXFwaB/j70REGhuZqND8YyFaR3yQUuq7L+tQVoU6ymZrWZGqNS1WNCQbx/GQpv/9b61D+6jQgows1OC0YdvEpJTZ/81v/55n//////0zwYCir2qAFzs//OURAMKwX83HAFzLBlrCopeE9R/goDvhojEkr+VHZidmZKnMtQAoDDTh/nWKtFzqJeA1yFLJqTWi3csWMCZJy3MSW//9D0CPNVEoVzY1Ukm7rUnotUr/uLWW//1lcm2//r/////c6oCSyxQRE0ygf4Z+UnTbr7VOYxfVVvFF6SDBemBEY1hyvSCit//4oHCJohrW/q/l24bZGOlif0f//0bqVPc4dKokxJ9Wqp03/QnC8//QYAfCnHSrP/xkcNX//++vOmCsPwAAmmkasUAOWQsUt4sP+/DZkRRKqMTzMjxfwSZxXt41fVq/+viUqRG//OERCIKxYFHLinndxgS/oZeO9q3CCD1qI7JurWvbuOfQCqf/9TloaKyYnGoqHxwePJOjqyohyOQ/7En//KoQf/+av////okswDckigZRqlA/1fNDjlq1WyejvUDrq0/ZBYjaNJkl3Fba2+P+xibDjQliextRvbS0T8/6kv//t1pn5vWtFkUu13f/6CAOo87f+gMGCdJ6m++o6n///1qWyNZfGsCjDk2K4oAqVUQYQcMP9X1IrocE0Nfzrdofo9X//OEZBYMBYEzLgsKaBbC/opea9qukDa8Tp7HcN1u8xu5zLMQWBV7fxWehmxKOT2fnlxs/UKgrq9f/yDmxZFgoF+cg4ahdzjtpLed/oIogJP/zxCCyn/9v////oRAySsAxhaoEosZAP9XEKB0Hr13WCrHf2xpGl8vRsbVV4evde/JwcoStA/T+gnrLyJ7x2J3//311mxQQFuZssuMbI2RovSZav+oXEP/qJoLEbWt/1pmh7////zhsJqa1Qj4wgiV//OERAULFX883jUt4RVq+m28O86zrg/1+SrVTI8w1IOszNb0ROkjZe7P61D8E1C0KNT6K3U2qqsvN5kl//7+mPYgswBKJciSWZbnC29k/ZT+uyQ+AnRdt/1sJ8MGs3U//WtP////7Ei4FjgYIRhYf9tQDvhOF2GA1QIRf9/tw+tsrk46gUX/i1r3dC1Ago8dNWm+a5R/EgX//+cX5QSiJNxSUaiGMp+yMxyf84bH//PGgOARIL/+x/////zyYlUA//OERAEKpX1FLwFqLZU6/oJcAs5+Oiw0Nx9SgV8NP/2tZPOc5h1CIEJmGlGyD4Q/ODoLZIUdjmtQ/KE4oM5po0//9e7gvD5AsC2LQ+I1N2I6lS009v+MgJRt//C4KHnL/6zn////6itigASSJipLPgqcionLcwtWzpAvdSoUkk12bnG/9clABoE4NJDplYqmszHCRVvOM//8zowGkxxi41OIGFzjjmK1HDTjjP+oPm/+o8F3Np/6Tv////jpRwAI//OERAIKrX0/LwFtP5S6/nG8A8p+JBEk3m4BK7fyk/kmnds/eLF4SPxmhtej1BLAwJlF4iq+p90C96kTVv/+jsw0h1mpdNzGgqtkzNBUzdJSf9SBKnBvPP/rnR7F7b/1rb////0TAyFgHuGBkmlhp1XX+YvXVM7hxc221Dcwo7KiM1vlxr43ntwCMU66hOc973rnxgq472L//6eJCosUOh4a6sPo0rlR5Rb/oIDv/0CQFb/9HK3////oNdVAB/6P//OEZAQKvR8gGBcKdBT6QnGcKlquo6caYwUOyiUvt7cA0gX5IrefbmqCf1KJTTO0ShLJgZHgsO0xTjiIWqEISSIe+LYhG//5i3PEcjhej8WHNRzbv9/10wnADh4i/+Mw4Lzn4T//1hGeZC1rw/06gTyjdKb9mtX6rmxDDcy1VVXsCdAcBkkwxMHYpE6pHRNScf8yr//7a1HQ5JagHljJNio3XNEE3UZmlT/8kzURTf+omhyB7XfFf/9QTfAgIxP///OEZAULaYEkLQcnWhM6/oZeAs5+6P0nc4nO91qG86OgvtJilNzHXM8NZRu3crt0I5QuAzh1I9PTNPO2LrigbD5Z9QIiO3//l3WKRJCceDyY/VDzi82t2Q1P3mISPv/zSsaG///////5ql2AAglUEdfLgEIx+p0lfqpQ61Q/PN11pfs//gdIEpTbmzdtyWdHviIEn//nNV46JRMBguH0PLDrxww85ipFL/6qS//VSJJ///////9yRqpA/+2UPHHw//OEZAcNVXsaCB9tao/qOnm8AhR2pPA3fM83xxhdW8CBxFiXxXm7F2mjNZ4pXnHRUUOBH2TNQeaLbtc+zjjfy1Svy1/mvXLo9rf/fOO9RMCbBKGQyC+Y0HZBJJfU10fqsaAnwWYtkb29dIrC5GBmz/+pNX////zKEAZIYImteGc/9prxUlR8gpZTz7Qn+ouEEGg/LsPmOR/lZG3Qo3///QmJpILpNUxaPq9a/88fin/8wmCn6P/9RWpACI/7ce/F//OEZAcL7R8cDRdNdhKaQkzck89Amjh72CMpoMmfgFO/u+Wfv4bsWYNf6adxZRykzTHRjE/VynO30VFuPhQHIj1DvLH//6jrrQGoLqF8JMeKRobKY0ZBJOvt/tHeTCQByur/qRHkUhzPlv/8WWEKGDUh/r60G6/6KjdaA4yXLp9F2ncynmIkBvoSPMWNetK4cxNiJMzZBLFiJ//m/G5MwfHmQ6pu1q/+7FSACQLMn/lB8av+pn/+PhQH/r1IXhGg//OERAgKKSEcGBcNdhQSQjw8PpTslLhDCesRw0ManR29678limqCKzlxoprgqx8qW3T67lgtRg6ye44yh49V//9BE3XWRCXNiQdqNun//86J6FcORv/xsLzo/O//5DRBEwD/Tx7xWqCY49XCnJmroYCSnDWOXdbs4QVWmNRk6Z1WjcZu2N812x1CorGJ3NJP//YmZIkCBIxNJkYv9lbVvo045BIOBaBUPr07eE1SWo/99gDUrGoea9Fnji9UvfrF//OEZBEMASMUBB9taBMyQkA8AKRQjRjY+nxKu2r/1arFMoLvuFJo8cEKrbYJDbyWLGFS0gcLjqJhJA1kbqGg3//5kWqUpY/AhQP5NTW/1dv/bkgFeAlCVZt/qoDDoHzb///sFFEI0gG479G8xC2WTANrESJ9O7ueKrlIn2MRPAVoNBJcul9Jafo6KReN+cNDn//slZA0E6Fxi0bGS1de7s7//OmRWHC3/qWZmKKf//+iEH/toDLwoWjVoUbL4tLN//OEZA8KpR0WFBctdhTKQiwIFprsmAJKX4uzuPasTiuc1L60sSWMu5X1DSTNLZw71CbLYkycJ4PdXKZc//86ymYniZDqOE+r62///UGMFfCwZD/0hzkEfv//yMf8E2pC6OypzGmKsNS9uakItbv/+Pae/UhMqrINlWmkPUj9Weu2tdpmbrH5AiF5PUfJ7f/6jE1WpRLJGROTavf//1tdxhBSJdL/qUsYdE//d//kqg/9tRHt1LQbXztffvF+CCnV//N0ZBEJ+SEWBAnxVhQ6OigILpTs8DMuPVtPoGZWJIrBogHAKgM2iZMTbPVRTciqJOl7rKKL//9Bq0CGigBpk8b9f/9/8yKI7RH7f/M3Iqh///5YP+j8M2rnZSlE6lyJWQsbltbs7cyzuzV6UzMmvMrOZIHgTq0lfHVNlaYjIqkBKJRL5GJzf/5zk1jjQowXR6TU0///54TgCYPFv+srCr///+C1/5Uo//OEZAMLKSMQABdNdhMSOigIFlTsNSiGIYQWQ4ZXprEBqER2Zl2XP1ei9ePTE6yFMY8+OpBkep977b6s3JSoqIYlRm2s1Hi3/2qYljRBJMngqRzGTv//9qq1UzAScEs5T/9ZqVFhu/7f/+Sh/qmgG3Bo13NA5i92JISR4Op3DHPfHyvU3xSbaOeqK4If5S3s/53QyTCIElE5ANP//IxpRR+OCuLDr////cKwSgKJY7/yAmC/6P/+9f9XzwmdrCt0//OERAgKWR0QAB8tdhRSPiAAFlTsKcq2NHLIILlJxV+UnOVs6t2cc2ljQw6APl3vRR26lXefKK6A7R8JZXmSLf/8zKLuocoTkcRCV6n//9dlqWA7wuD/+gSYyTP7P/+n/TxemVwYytNK8rj7hWNEmLfqd3Uxh7OYgeWxtpaDYs3CJNl9neWlID6hXBtBgm80YG//fmj5nNFsJ4bEqMmi///opEDaAKArE3/zRbHwLkfp/00BgDaiR56iXPVztxYY//N0RA8KQSEOAAtNeBOaPhwALpTtOPx3dFh3C5RYTUCyh3yACLyHBkb+T9LXv65utYzymobllF+2mBh//1lF0VqDlC4UjRbN///9E6JeAlg4jzt/xpNDRv9OoazSDWcjUicNymcpjAIUS5ZM3v1+EO5yukq0qIBtLUFQzbvUmGuY2FoyLILoqCh+QDv2/1s7MYE0BYMBkW////qeIAEEGkz/0cejYqqs//OERAEJuR0U9gsqdBT6PhgAPhrsAIof606NxKXgnqvJdpOTqjMgwzy3+Gvs08u99WkAWUAkKqM/1XKmCwR9SYTf/+l6IYHhESv////VSwNwXZ//zyrv/1fTzXp/ub/+/6f9OpBeqxQzFB4IY7ORlqgMARjlNNW5l8pga5DUKp42jYHvDSWKktvYY2OpLJREzGoQpdHj1LLz//9E0Snz4E4LYdL7f//9Nh2BagkCOtX9i0wAX0X/9Cr3aMKYqhGr//OEZAoJ8R0MABcqdBPCQhgALo7sZzdgwBlRVuWv/6T7NJahqAFng/YDwKBLFkmY6sjG2Mx4DUH9pUQI9f/9sjHtGIxFjZzPv/t/O5AF+CkkKL/8dMp9X+j+n+6tmDT7izOUfuncdPGiyREa+XPuWfpO081LJIrYaHYhVnrPLOm1jHVdxXBwUXUiSb/9aEzKnCOE4LT2v//r/1BUCoQE/+iqKnLDfqf//qX/XoP7KyhNmsKWZy5QAEzcLuscefQT//N0ZBYJBSEMABcNdJPqPiXsDI7QuqWBb00lOFMAuoHjNF96ZqtAuByS6c7IF1v/9SR98ojzOmu7////iwCKjtNbf8yWasqqiCIP7pLVzEsjW9U4mmZFMCNi2m9J6qSR8nUS2IkDuDgXMXZfqz2KD5bqXM//7qfmDUExKVv///88waA4//Zyf/60sR1dql6tHlO77OjrocEgST31rUPKjz5e4Q5N0nkJ//N0ZBEKPR8MohcqdBEB+iX0hgsgL82bW+Zb7Z3STs5KniEHoNo3NIKI6oivLk4mhZ8elG//0S+KwUpAqf//9/kgKz2tp9BoQE//0/v7Xd7f//cm+1UYIYBA/Xt1Nz1vb5kt0S6AIi3Mi1HtbpKmdM3IKlDoo/fqHqC40VbqIm///7uPDVRv7/2/4CA1+Iv///q9tvZ9Vd3VNvYjsldqaRPYL3Rabv1Z//N0RA4JMRsMoQsFdhMiOhQAFg7sU1Jj9nL/3uZpsq3aGhh4HxRjpcrOOH/yXcqAL9xX//+6KAJx7f///84UX/6Cxr7f/9lG5fSqz/3L+z6/3lbUQmqbqlAVTuERTaahTa3r9b193HkoZgaVpJY8xx5j+SnDx0qNhAR6Cp3/7X1NZFgcDRaLTfT//+blRGHRlP/OEoK//2///9n/7IAjNteVFDrq9CUQ//N0ZAsHwL8KVgcNkBJB/gyiDETs4VLhxx1au5vEZWAvGKr/trWz76/9/9LmRsS+e/xDt4q0tX+53sJB3m/I9extfb9p6R/tgDOT7rbo8zIOb0TcL9CHJG37FItmpKhl0Aci5k0LI1d7JqlFASU/6f9BRif9fTb9XlYBe/1Hnf7b/UlPs1fr97WXorLU0t6jqFQsw+RhxPLif+mBjwDjtj5XtK9unkWO//M0RBcAAAEQAAAAABGgye1ACZ7kFMI4yusYDTwafWHSXhrJRFdrd0cRaj3LDwVet1xLOgq6z+HZ13/IypU7PHSWW/6qTEFN//MUZAMAAAGkAAAAAAAAA0gAAAAARaqq",
        "calibrationGain": 1.1427772514289667
    },
    "popup": {
        "base64": "//OEZAAAAAAAAAAAAAAAAAAAAAAAWGluZwAAAA8AAAAWAAAQyAAKCgoKHx8fHx8uLi4uOjo6OjpGRkZGWFhYWFhiYmJibm5ubm56enp6hoaGhoaSkpKSnZ2dnZ2pqampqbOzs7O/v7+/v8rKysrU1NTU1ODg4ODr6+vr6/f39/f+/v7+/v////8AAAA5TEFNRTMuMTAwAm4AAAAALhYAABRGJAJJjgAARgAAEMjI/ETVAAAAAAAAAAAAAAAAAAAA//N0ZAAKPEE+H6wkAA3YhfABWxgBDQKnLNnnTw25bD13wenIYwpJqGAAAKAzRaaRcHsPYm/d+IOQ5EOXQAAADCCGCAIBjggCAIA+fy4PnwQCIIO0//4n1O///E5/w+t///l3///8P3GkKALoglBOXzCw8aUuHNyZwrOZ6EmDFRnyMaIeGXDgCGGSWoxLMKljeegN4AAAgzP8AAAD/8AVy4AAAAEwkg6I//O0ZAkcqhNdj81QAJPxHsJ/jzgCj0h1W093/BQYec1ywC/TRguqlSCL4yClrcjOxk0U3jQoCZDZg0ADFjxCwGBKAi3kSQAxRcDGiyCGQBAsLqhoE4YiEIWsEiL0UCIWJ8+Qj8UOXvqRKRA/r+sfyaIgM2fQZZdLpkOUOeRf61+pE4XzYdA7CJofRMSkT5cJ9PKhFy6Rc3JwuGiCNalpLMTI2KJsTp8t/+taDl4xSNi4suNVmiJcNC+bpp0qSS0WWiyRigTRSKZXW6H3SWgpbpqQdBk1vT8yOGZgbFw8m08it6SNL+uZIl01RNUi8eTLgibgIAEIKIxDfcSDAbD0D++Gvtvl+aHwr9sZJ4Anh7xZPAu899+OI12vXab/U/1cv4tbzKqoaT/iP/44yJ0VCps8Hxc7/hhSnSmj////0oIIERAFAL8QEJH//5flqvTf//OUZA8PjQFPL+1MARDhOqY/2RACa27qnZd1L1EVQw3egyL0BRyYYZIOj4pu4LstlIk0K2DLwY1AEGFioBogHVA9tAUGPbVuh/9J1MYmqSqkul1H2/+rpf/oo0i8bGJqYmBfNC+cNFpmi//RyW1n4Kg0DQNB0TDwkBRGBQ4BBOCbxOIwASHtYFAH///rUalX7mpdTVnwmGFF/RZ04z0B6ectrzkvMYGjLChziHnP+7f/+jtqrM4YcqdfaVnf///ryO68qlYoDAGjQrQtzsd7dpqaVQ2/sWuM1AIYYubHihUH01m3yYpThkpNjFApkMD5//OEZCoNwatErwNzGxQhapIeBpQygQfAooeks83/6StabpM9bpFxaKqP2QQ2qVVfvX+iy6vVRMi8bCVv/9a+9vdS6WkqnX///+v+r1LQNjEnTEipARNo+jYCAAgtiNiGVmf1yG6OC43FY8/VRdQAxjI4NjH3QqQmmMj1j0jGoU////uqEjHGlSg9PGZEeYqUPShIQoGmHdMjnfb/QQITjdrkPJf89VWr+Qo8BaRjZD///5hHYfj2M6ztIxr7SYcf//OEZBYNJas+r2hKqBVhPq4+BgQ2dXKqS0zuomUyi7MSybt2I5SUsgu73f1etiAGHkXMt53Mi//97BGqcQEIAEIREVCMiq8yTo50+i1sYsv/1NAqClv/1up/2tp/3/Pr+n/6r//GIJMBSQVG1tm4FifhvD5VHcYxjav4+SHHwN7Tc1SHDsQUGVzRzpivt//qdyBCVORCIQIQEIAOJEZgCICdr2C7WEDjHpNrd9K1n4fuKEaU6wuF2ngtGQy4hQKi//OkZAIOVatdHzUKyxu7Eq4+mEdKg7n2z/w/OHydUkbDyPk0chfRdjzexeJxmUC8XUkDhoxgiGAClOLs7//+tmhmv7u2a5YWbk3axaFg40YfRh448UcZQ8k+DEuX///wHR///6rTRteu0rNM+01bTEo9PETdOk3DJvp1MQiIiV7t9FGACKCtAFXtbR/B9ajhxSRME0TxeRPEqdcWkFQjQPqTY0QPrNSeLp9EoGiTEoPkijev/+YURCE9xN8DMdAUDGxqgoKGBoMaOjwg9dBE6////////qpMGKNVjGtJjJrDZQTkHR0lYnQK6ME3ODFZERBk/pUClEud/rP8P6zBSBudLw8kTh1JQ9iXVqdjBI0SQdlOkZEssiB6f0v/+9bx//N0ZCsMHatXHzRqxRSjUqo+A8Q2u0KrjSt6d8y6rerWZk30q3dozIpqHKjmOFGKH//v6+qf//96azprUOa86aaa5rJY5UsoVgVuBECeg+0n2Hf4o9xBcvlvnbrLwK0/IckOAQoq70shgIrDf///ZbUoZTLaQ7FHNzlIpSv9df0dEQpUQ7OQ5P/+6f0/RFv/69/+Y39SyskplQzHcUoCoA2v7bOKP/0S//OERAoKialNHywlqRZTVppeA9Q+SXKFxU9pPLmoolIUAngaLLNR54lGrld2qfebj0DX/gf//Z6GyCNDk4mqIASUKI2GFht1NOb6I9jspA6K//V1an/f6f///////4GAjIEZU+tmFFGbFW2CpJosryJHh8mxCVMbrIelKx9xYtM6javRAxALL2b//ais6kLGnuacQIT6ZzOuaaahy3NmnvoaprnOhvru2Elf//6f/tf///////5wKnoCJAW7bZcG//OEZAcKzQNHHzwooxSKAl38yFdQP///dyw1KVUFHNDiO4L40kKz70pqfclMvcxJ4FoRxEzErX/9f//I3hFRNj+oQ8Y9vbvaUPHMqXt7X/7xrxy710Kn3RIJ/xQALt9Fav///WBAAMm4A///91n2cOPNJfuH3UYA4zB0OSnCg5iFj9znWa3J6zY1K7EvkDo3olPQ9WoX0Iir/////6YAs5zG4FjdElIoaQ/g6MkeK+uKfbqhwpnaIIAa3UADe7tV//OERAkKNQMwfwMHHBUiAo5eeJD6y3Ah5rqhqlKlMSUALfA4A3+a1HJ6F4zvZbLcBk6KCxIBQSAtAYb///1T22U2h7KYzmmVspZ3Sx6mSM0x1NIWMoPPmpOQ2DkGsBEQISRZJcAP//8R4krgztxatN74VEVWHivMbMcqpMhjIFKLGIDA2WI///+j8zG2KqtYte5Wo6li2mrplaatFeE5GJFOLcjQDHN/FxEDUFZ0RFVJElUga14B+dAtJBr+OGJC//OEZA0KNQEqXgsFLhRqAlD8yFdQAB1AWWLEJCKcHUhPqXY6lNicm4y6F6GbMriva0AymXv8kze/////3V8xxAw2IC7rEUMzIjOaU7kOnP7/MtDVy0FyuJhpBgARuAP///XaTVO5lPHVQiQ6LJVHXIo2wlbQTE5btPtLn0q3O2btNHar+zjuyp/n+Xey/L/////+Rmzc4SL48iITqKbyMLpuQoW8Oc5rXNFTFQ6gD///7h8bkTpF7y+ItyLClGqY//N0ZBQLEQEgCmQHohJ6AmGeeBFEiORiKDKqfI/090osNen4Ph6My+WO26MNPrpyqaAH3WGHga3//TGnWVV2aiTD7Jmsui1TNZJqa2R7JaprAcLv//////lQwDCA//AA///1GrWBM2mYey2nS7EDuJckzPSCuYtdxM11bOM3vBkP00v//VXVxdUystRMqbKKtfd1I6Hr9Zqf4N7iLW0bYoPwrWoL4A////OEZAQKDQEeCmgDohSaAkheyBdE/+44yuOcfBniIhIHHhENu6BiKwgFgmHCQHLKZ94/YiEmXhHIHdeZjr3vq6sQiKylX9///hlOeX4yvElFXuz4pZJDz2tvuR2XvYxMAsYAFdgAH///+rvK1qAGWI4rUTpvJOpukAoNlCJJTNRqlcbUpmp6vWpakAyexH4jWdVjnP//tl9PY25nWdXw7f/M8/baZFOdTpc+HRW75Z904Dp2CSGqau/S2k0S2w4G//N0RAwKKFcWCQM7FhKh/jgaBhQ8XXQkkwI+uZSGgwQMkVyNIY5EpO6G36fG830Zb9brDWsqd5MxWM4Sb7QT3/7wgdDTAFljSwZQCq4aLFThEMjQTWBAgZEzwI3DWdl/mfWU1UroIbMnyq4KhITB8gy1eXSeIOtIqedk2c/LPiMelkOSwQR4GD22///6qPqm2nKUu6TlajmtRqulzWaa81ZiU/5SP/////OEZAMKVQESBGgCohNyAiwIyAdG/qim1pqlektGY00KgzFARGLHQakjUIwDnAdlSxgbitjZJEn4k0mpYs41Oh1a1LXES/SIBo9mtF3/+t7UdnkNfUtKk6tYnWy5kbNeqllZAbH///96mqkddBYwAKKCklQqIKgMJQcEBhi4HMLIL8utPpDkofd9Ja/0AxJ4Xz1I3ceF2n27///mxZQqsc2MoqZla3nf0/e+qRvP/yXWDFXACkSrvnYuSqVRJFQE//N0ZA0KtFcSqgcaFhFCAigQDoRcHRQEVzskVKZvGWDGbFGPyGMFxCYpHlhl3m1hiNUTtzT1pTvQ/cOsaU1TXdUzR2p/OPMzaqPpaiB6lM7Yh/6b//6/9//9H6f/eDPyjLN53SUkTDmUToYUU8AiBKQMjMHhkKndy18opDWMJf2rBcRlkZmqd9owrwWIXv/Wv///q2u9dEmJNpo5vszf3//DMvRSqfiU//N0ZAUKDFcKAAc6FhGorjX+Dh5MNv2h6KcAvQS/Nx8LxmeabokZMUZOEEAnulcTZs82mLRJebQE32cTYoDdqBmyMzXMmKpM8af/954K7Eg0PUY3W1qaZ02kQRf9v//9lgADqbFtpT3Ssy2Uuozp8XZfdRpsTdgatq0/hekTc9FTplfRHCWClFccw4XTf513T772df3f63fltVb//qWjNO9P+cR/T+v7//OEZAEKGFkKAAcZFhKIshQAAnQgwieDsJ6oIgugDjEzDRQzTsARYCRDHgOPxnH6aysWJsMilA1B/2DvqVA3FYHJb9EsGhtYo/5++wqWpIyiT52gwL0nX37URJ///f/0f/9//6Vw2el7hqwJJgosaMQWgQ5qYjwcRLzQ4Ub4xjEngiHyyLYT2bxTTKnldNWFQJuCcwsitDEfo6xHAPt79qlPX1lFbzH///TtR/3/12ACQFZtKrA0ef6neEyhd1AQ//N0ZBEJxFcMqhcPJhPgrhAADl4wmOGKIhhyW+FzKqHESBM6rDCh6zHZmNErMF65qIJYLOdn+1vPk1eihHV1O/9bv1e2///kLFa6Ova1v/9nDFcs5DXdFNpdyeJe8BKEq6jiQhnjgh8kgKd3tWBFK09DSW0OUyZUL5lduSwriEgTgRBK7r9V0vnXXVctc6wuqu2bAi6P0/p//+hDb/667WdSsFSx9lZ0//OEZAYK5FkGAAB5EBGYshFADhgw9UnDFAFjRGGpqnklsAahYa7jGYjGeyqncWll8kl0AySNxKXcT+Bx1GcJPfZ1m6ekch8w5r6PpSizU0z0tHyH++ru3IdO8+22g5t+nXo670XUyAZm+pVVtS1/nXQWe42qWBhpg4EqLpSIbrqzGILOJTFxUfDia1AqTQsEv1O7rV/3e2iEE0/+39tP+1v0a/7tnF+f/0fRRrrSgAvNrNLr9TmnxqqqpBQEBEzx//NURBMF1C8bHwQjAhCIrhVUCkxM6eR6q7v+wi/+d/wl0/+j/7v+z9Z3//OlcWf8lgAyCzi/ekSILNnA0mgMkxKRX22dzZ7Ph0vJHDQl3TSu87ALmLR0P1/JfeyrlWUI23qtrdpocn9Efa3/0fULu9X0qkxBTUUz//MUZAUAAAD6AAAAAAAAAewAAAAALjEw",
        "calibrationGain": 0.6999694199268901
    },
    "bubble": {
        "base64": "//OEZAAAAAAAAAAAAAAAAAAAAAAAWGluZwAAAA8AAAANAAAKCAAUFBQUFBQUPj4+Pj4+Pj5XV1dXV1dXV2xsbGxsbGyGhoaGhoaGhpiYmJiYmJiYra2tra2trcHBwcHBwcHB1tbW1tbW1tbr6+vr6+vr+vr6+vr6+vr9/f39/f39/f////////8AAAA5TEFNRTMuMTAwAm4AAAAALgMAABRGJARJjgAARgAACggcAaVrAAAAAAAAAAAAAAAAAAAA//OEZAANbF9KV6fgAQ4gwgQBT3gAgIU5b7/99+l36vQ9D0PZ5FYW8W8I+BnAhhIxxooAsNqwE9qSGBaQvAwSzG3Ich3H8jEspObqUgIAgCAJg/BAMLB+CDhACCwfcXB8+IwfD+D/+Q5c//lwfPqB8/8QZT1YgBDKHOD78B/+J8P///FNemr3xAeRMsCcUEx/jfDVjjXQhY43xyIRBOc624nZc3OA8iZviHH2IAxDHKO4IROHy5+XeD5QAEAEBAUD//PEZAcbAadE981UAKXKanH/mKAAACQcvsiCHBf8wwwZAJpYbpibYJtiyys8E2QCCOBi4wAa5IA8gJBABoBH4QWEBAOL9wDaS9A06eQMrjsBwaAzavgN/34DTiIAqAAGAWAuNAMPlwFAGBIKioCxiUANbqcDLINACDYyRwDN5+A32CgNHg8MLEgLMDpiIiyRAYVuXnOJOdXqdhBYTaMoI5GQEpGS6df9o5Q7xlisYlItk6Y0f//NC8Q4iRMrNThMmBPGX///5FisTRBiVLxiXTJMmUjpqi3////+kZF5MyLyzoMLdwUPB0AAAFhV/jAAf/1tvT+L8MLWAb1937ZmNGeVzSoJvFjFbgmEBJgkFogWniSBq8sEmBivoGpGgBQwBjgGjCgHIwQDwAVCkEkGC9jufPASkj2MgipadaaZw+fc0ZTqoOab6aZcL0qmyBTMisXScWlpv86gdfNWoGRWW0vO2+/5gTRsanzlEoFZFaRwxNlI2QMjv+HQoFH1VS0Q//OUZAIPnMsyr+fsAA6gxqYfwkgCFL+AP//lhew6bgq5CmaDPDYn1S6rRbgIQF4K+MJhQApAAghiIRD7nIVo3mHjhEJpSMjMCFzJDk2CHOQbTVWw5fCPp5ji1E6QOM7H2qOJU3veO///////5vev3+stf9zDP8e5VrmOf6/u98sYmPgqEyZbFQ0cWCr+qLwMBWzAS3cAD9zyluCMZ+hnVWIqqgajioVdBYiFRtScYxZbt/o2C5gcEB5MiYUDW5thl6NYaUsU0n4KtUovEJOWAD/+PQ4eBE0JMOpzEr+ljahMZmPcFmX5jDTOEfW0LO1J//OEZCUMuQ04ryXjaRlaBmH+Tka1BDQ5FOzs85YjhJJDWVMLCOQYxdUrff2pPcs1dz/OijhQoGoUEEkp1Dq+wYHQ7t/oy4clQEtz32KGEtWjG/YwSbwlAAWrwAP/V+OrHUxlHMAxx57DKo1lhCuVOkgIYMocRoiOZCAEoLoaisRoTxqqruLiAJhkjwRiTTjcUTVBVysFs///zl/+woJBDhlD+PHqEUhVPb98UiK1p/+eRLoXtSp7gXjXvVUACUAD//OUZAQMZMsmDxciPhf5llleLlBc7yuLgEA0Wyhh/5BC5mxK1PPqyFZI8yFTWWo2DQRtFgsAx1ASQTBiAsTLMZAsAcNe5XxaKJLGEgyzimCAmVupnjrfLDxI1u5bbmNrUlMZSdE5QQkOGLHWIhc65j4q8fWFgCncAB9nHAZnMYy/sBMjiPbmo9BTWoCVvFUiMp0TcGGFjLpiqKKsbwQ4VAHQh5yhwBNh9mARtgbO17kgJh4ntHzTJ+q1tkqM3xmtbdzbRjOKmrQchR5ORaga6qTgJJIIEOTf/+6aTWjszIiInGqOgdJ/bK/WbXBwBzU///N0ZBwLAM0orCcIZpVhjky4LlR4xvMykyCDpFAyhaXGJIIOXYNbkOSHBmjyv2/oExAJT/iB18VsqKkYwfsdDwiDkNGOv3/EtjHk1TSin3kVMBKv5zCwkCY9EppKqe5epGdUE+56nRctFYuYKXrsF5kulcjIyKi2EPRUYtMWVQFIrqLKrLXL7ioxEGCEUAnV9PWlJuiEV0VF6HPdGpq1JxMCx4ijYdUG//OEZAEKkMccCAcjPhWBjkS4FkZ8/lIp6V1X8imE5lXXjC1koGLrLsCAiB0U7aAM4DSYAGcthR1NQcKHl7AQTExAuxE1yG8RlS8KEyoOuCVWef/5kd8v0pNA1Y1/+uhFL0NltfHjKNrBApJ+rGCCg+V98XZllnGZXa/VDYZisKmGLJHS4mOmCGMD0wiLkyCMtvXqoAHpKB1fvsqssRmpa5ncHy6x///vi9S+odCLggYaKSuxFaMyDpnOt41H3tUW//OEZAEKeLUWCBcjPhUxXjAQFkp9PoyiwU4LAUbnmWymzTQEnNMq2tYVKYIAVKWyI5RAGcSLB2mwGiMZeyFgWCDhgQ004OxBA4tawxviw6SCISyY2Qz3//arqxfl+e9+Q0KZ3I2cMyAs/QMw5gkblMzFp7tmtBzTo40oRCLrLwNfPYlEYQGqos7DgxUMUFA1RYFholIZqaQimCAVOsGGlQsSFUrXBAsm1//7JauqyCV5DMr+xRUClC2NBh3VJ9TC//OEZAMKVJ0QBAsiPhRpWiAIFkR9TiQPNNCjL5RGW5OzC8mjLeUCQ5oTCEUQLCU4KWSgIRxAuPEtsjESmCQZjxJ1AV4wzH3WajGvVeKxE+WxSPX5d97p8ph74Y1g7Gaez////1G+mIEjK+MmcFmlWjr6TSjagKIqhZDMk6mUYKACSEThGeJFDCYhRRrUBEB6EgrFBohgGslEprhgjKjUFWyDiXZlOH6x0xu+aj0CFKpTWblQcXBVyAACSkjkieKR//OEZAkJaGsY/wTPNBWA1hQACzBMyFsMOzO5kQpVgpiCo4sAsoZoXJlmCJQbrofwhqPJbiESJTp1DbsnjT/flp7ZyX/yHf6r3d+ru9iP/a///7V8X+1qPnGb/QjjEgByYDdKOIpFlEtkDRIhI7AqoKOXNNVSYyKJMwzmEcSodIlDwwLT4DjR1prF3OSSXS1lVkAS7IRCUYDj1EWEKfUeWAa/+Tr//+6mr/////oVkYAO5qOKeWfMMKzNOwMkSwka//NkZBIH7GUU+wTMYg74yi32CwysjQGAkKVq5s9HERRJOWBKMYtofP0xz3d32Pr7X//jfK6//7tyvILd/6dH29R9FigB/xyQUsp3I1ITnWXcsuMWVxkmAkjQhG+58uenu1FlyaChJn+tn5Pan/f6u/9XR+n+jb39fJeln3f6FUxBTUUzLjEwMFVVVVVVVVVV//MURBEAAAEUAAAAAAAAAiAAAAAAVVVV//MUZBQAAAGkAAAAAAAAA0gAAAAAVVVV",
        "calibrationGain": 0.5864024482883345
    }
};

},
"src/client-notification-sounds.ts":function(require,module,exports){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.localNotificationSoundFactory = localNotificationSoundFactory;
const client_notification_sound_data_js_1 = require("./client-notification-sound-data.js");
/** One browser port owns unlock state and serializes samples across mounted sessions.
 * No network, timers, DOM, or AudioContext construction at module evaluation. */
function localNotificationSoundFactory(Audio) {
    let unlocked = false;
    let activeStop;
    return (choice = 'toast', gesture = false) => {
        activeStop?.();
        const context = new Audio();
        const nodes = new Set();
        let stopped = false, started = false;
        const stop = () => {
            if (stopped)
                return;
            stopped = true;
            for (const { source, gain } of nodes) {
                source.onended = null;
                try {
                    source.stop();
                }
                catch { /* already ended */ }
                source.disconnect();
                gain.disconnect();
            }
            nodes.clear();
            if (activeStop === stop)
                activeStop = undefined;
            void context.close().catch(() => { });
        };
        activeStop = stop;
        return { state: () => context.state, stop,
            start: async (seconds, volume) => {
                if (started || stopped)
                    return;
                started = true;
                try {
                    if (!Number.isFinite(seconds) || seconds < 1 || seconds > 60 || !Number.isFinite(volume) || volume < 0 || volume > 100)
                        throw new Error('无效声音预算或音量');
                    if (volume === 0) {
                        stop();
                        return;
                    }
                    if (!gesture && !unlocked)
                        throw new Error('请显式试听以解锁声音');
                    // resume() must be invoked synchronously in the explicit gesture, before decoding.
                    if (gesture && context.state === 'suspended')
                        await context.resume();
                    if (stopped)
                        return;
                    if (context.state !== 'running')
                        throw new Error('声音被浏览器挂起，请显式试听');
                    if (gesture)
                        unlocked = true;
                    const sample = client_notification_sound_data_js_1.LOCAL_NOTIFICATION_SOUNDS[choice];
                    if (!sample)
                        throw new Error('未知铃声');
                    const bytes = Uint8Array.from(atob(sample.base64), char => char.charCodeAt(0));
                    const buffer = await context.decodeAudioData(bytes.buffer);
                    // Stops during resume/decode are terminal, including scope loss and a newer preview.
                    if (stopped)
                        return;
                    if (context.state !== 'running' || !Number.isFinite(buffer.duration) || buffer.duration <= 0 || buffer.duration > 2)
                        throw new Error('声音解码或浏览器状态无效');
                    const begin = context.currentTime, end = begin + seconds;
                    const level = volume / 100 * sample.calibrationGain;
                    // Fixed half-second silence between motifs. No loop/time-stretch/overlap.
                    for (let at = begin, count = 0; at < end && count < 128; at += buffer.duration + 0.5, count++) {
                        const until = Math.min(at + buffer.duration, end);
                        if (until - at < 0.03)
                            break;
                        const source = context.createBufferSource(), gain = context.createGain();
                        const node = { source, gain };
                        nodes.add(node);
                        source.buffer = buffer;
                        source.connect(gain);
                        gain.connect(context.destination);
                        gain.gain.setValueAtTime(0, at);
                        gain.gain.linearRampToValueAtTime(level, at + 0.008);
                        gain.gain.setValueAtTime(level, Math.max(at + 0.008, until - 0.02));
                        gain.gain.linearRampToValueAtTime(0, until);
                        source.onended = () => { source.disconnect(); gain.disconnect(); nodes.delete(node); if (!nodes.size)
                            stop(); };
                        source.start(at);
                        source.stop(until);
                    }
                    if (!nodes.size)
                        stop();
                }
                catch (error) {
                    stop();
                    throw error;
                }
            },
        };
    };
}

},
"src/client-notifications.ts":function(require,module,exports){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MountedNotificationDelivery = exports.BrowserNotificationCenter = exports.DecisionEpisodeTracker = exports.DEFAULT_BROWSER_NOTIFICATION_PREFERENCES = exports.NOTIFICATION_LEDGER_LIMIT = exports.NOTIFICATION_LEDGER_KEY = exports.NOTIFICATION_PREFS_KEY = void 0;
exports.parseBrowserNotificationPreferences = parseBrowserNotificationPreferences;
exports.notificationScope = notificationScope;
exports.createBrowserNotificationPorts = createBrowserNotificationPorts;
exports.BrowserNotificationPreferencesPanel = BrowserNotificationPreferencesPanel;
exports.DecisionNotifications = DecisionNotifications;
const react_1 = require("react");
const dsh_client_ui_primitives_1 = require("@deepseek-ai/dsh-client-ui-primitives");
const client_notification_sounds_js_1 = require("./client-notification-sounds.js");
/** Browser-only private module. No imports of Host/runtime and no work at module load. */
exports.NOTIFICATION_PREFS_KEY = '@lmgatex/workflows:browser-notifications:v1';
exports.NOTIFICATION_LEDGER_KEY = '@lmgatex/workflows:notification-attempts:v1';
const LOCK_NAME = '@lmgatex/workflows:notification-claim:v1';
exports.NOTIFICATION_LEDGER_LIMIT = 256;
const LEDGER_TTL = 24 * 60 * 60 * 1000;
exports.DEFAULT_BROWSER_NOTIFICATION_PREFERENCES = Object.freeze({ sound: false, soundChoice: 'toast', soundSeconds: 5, volume: 50, toast: true, toastSeconds: 8, desktop: false });
function integer(value, min, max) { return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max; }
function parseBrowserNotificationPreferences(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw))
        throw new Error('提醒设置格式无效');
    const p = raw;
    if (Object.keys(p).some(key => !['sound', 'soundChoice', 'soundSeconds', 'volume', 'toast', 'toastSeconds', 'desktop'].includes(key)) || ('soundChoice' in p && !['toast', 'modal', 'popup', 'bubble'].includes(p.soundChoice)) || typeof p.sound !== 'boolean' || typeof p.toast !== 'boolean' || typeof p.desktop !== 'boolean' || !integer(p.soundSeconds, 1, 60) || !integer(p.volume, 0, 100) || !integer(p.toastSeconds, 0, 60))
        throw new Error('声长须为 1–60 秒，音量 0–100，页面通知时长 0–60 秒（整数）');
    return Object.freeze({ sound: p.sound, soundChoice: (p.soundChoice ?? 'toast'), soundSeconds: p.soundSeconds, volume: p.volume, toast: p.toast, toastSeconds: p.toastSeconds, desktop: p.desktop });
}
const pendingUser = (value) => value.pending === true && value.addressee?.kind === 'user';
const rowKey = (row) => JSON.stringify([row.workflowId, row.decisionId]);
const notificationIdentity = (view) => JSON.stringify([view.caller.kind, view.caller.principalId, view.caller.sessionId, view.instance.instrumentInstanceId, view.instance.ownerSessionId, view.instance.controlWorkspaceId]);
/** Actual authenticated caller/instance only; neither policy display nor business text is identity. */
function notificationScope(view) {
    if (view.policy?.collaborationEnabled !== true)
        return null;
    const r = view.records, i = view.instance, c = view.caller;
    if (!r || !Array.isArray(r.decisions) || !Array.isArray(r.changes) || !r.scope || (r.scope.kind !== 'coordinator' && (r.scope.kind !== 'assigned' || !Array.isArray(r.scope.ticketIds))) || !view.policyGrants || !integer(view.policyGrants.revision, 0, Number.MAX_SAFE_INTEGER))
        return null;
    if (!i || !r.instance || !c || (c.kind === 'user' ? c.sessionId !== null : c.kind !== 'agent' || c.sessionId !== view.sessionId) || !c.principalId || !i.instrumentInstanceId || !i.ownerSessionId || !i.controlWorkspaceId || r.instance.instrumentInstanceId !== i.instrumentInstanceId || r.instance.ownerSessionId !== i.ownerSessionId || r.instance.controlWorkspaceId !== i.controlWorkspaceId || !integer(r.revision, 0, Number.MAX_SAFE_INTEGER))
        return null;
    return JSON.stringify([view.sessionId, c.kind, c.principalId, c.sessionId, i.instrumentInstanceId, i.ownerSessionId, i.controlWorkspaceId,
        r.scope.kind === 'coordinator' ? ['coordinator'] : ['assigned', r.scope.workflowId, [...r.scope.ticketIds].sort()],
        view.policyGrants.revision]);
}
/** Fold from the last confirmed source DOCUMENT revision, never businessRevision or current row revision.
 * Unknown does not become an empty set. Rebaseline when continuity cannot be established. */
class DecisionEpisodeTracker {
    scope = null;
    revision = 0;
    rows = new Map();
    current = false;
    isCurrent(episode) { const row = this.rows.get(rowKey(episode)); return this.current && episode.scope === this.scope && row?.pending === true && row.entry === episode.entryRevision; }
    update(view) {
        const scope = view && notificationScope(view), r = view?.records;
        if (!scope || !r || !r.decisions.every(row => row && typeof row.workflowId === 'string' && typeof row.decisionId === 'string' && row.value && integer(row.revision, 0, r.revision) && Array.isArray(row.history) && row.history.every(change => change && change.value && integer(change.revision, 0, row.revision))) || new Set(r.decisions.map(rowKey)).size !== r.decisions.length) {
            this.current = false;
            return { episodes: [], pendingCount: null, diagnostic: '读取或授权未知；未当作零项，暂停提醒' };
        }
        const pendingCount = r.decisions.filter(row => pendingUser(row.value)).length;
        const baseline = (diagnostic) => {
            this.scope = scope;
            this.revision = r.revision;
            this.current = true;
            this.rows = new Map(r.decisions.map(row => [rowKey(row), { pending: pendingUser(row.value), version: row.revision, entry: null }]));
            return { episodes: [], pendingCount, diagnostic };
        };
        if (this.scope !== scope)
            return baseline(this.scope === null ? '初见积压 ' + pendingCount + ' 项；仅建立基线，不逐条补响' : 'Session、实例或授权范围已变化；重新建立基线，不补响旧事项');
        if (r.revision < this.revision)
            return baseline('源修订回退；连续性未知，重新建立基线');
        if (r.historyCoverage?.purged && r.historyCoverage.checkpointRevision > this.revision)
            return baseline('历史已清理且 checkpoint 跨过观察基线；无法证明阶段连续，重新建立基线');
        // Assigned snapshots filter EVERY historical version by authorization. A gap in the
        // document event sequence could hide an unauthorized transition, not just an idle tick.
        if (r.scope.kind === 'assigned' && r.revision > this.revision) {
            const revisions = new Set(r.changes.filter(e => e.revision > this.revision).map(e => e.revision));
            if (revisions.size !== r.revision - this.revision)
                return baseline('授权历史可能缺版本；无法证明连续，重新建立基线');
        }
        const episodes = [], next = new Map();
        let incomplete = false;
        for (const row of r.decisions) {
            const key = rowKey(row), old = this.rows.get(key), changes = row.history.filter(change => change.revision > this.revision).sort((a, b) => a.revision - b.revision);
            // A newly visible assigned row is NOT proof of creation; its first true may
            // be a ticket-scope update to a previously unauthorized pending decision.
            let pending = old?.pending ?? (r.scope.kind === 'coordinator' && !row.history.some(change => change.revision <= this.revision) ? false : null);
            let entry = old?.entry ?? null;
            const anchor = row.history.find(change => change.revision === old?.version);
            const valid = row.revision <= this.revision ? !!old && old.version === row.revision :
                changes.length > 0 && changes[changes.length - 1].revision === row.revision && (!old || !!anchor && pendingUser(anchor.value) === old.pending || !!r.historyCoverage && r.historyCoverage.checkpointRevision <= this.revision);
            if (!valid) {
                incomplete = true;
                next.set(key, { pending: pendingUser(row.value), version: row.revision, entry: null });
                continue;
            }
            for (const change of changes) {
                const p = pendingUser(change.value);
                if (pending === null && p)
                    incomplete = true;
                if (p && pending === false)
                    entry = change.revision;
                if (!p)
                    entry = null;
                pending = p;
            }
            if (pending !== pendingUser(row.value)) {
                incomplete = true;
                entry = null;
            }
            next.set(key, { pending: pendingUser(row.value), version: row.revision, entry });
            if (pendingUser(row.value) && entry !== null && entry > this.revision)
                episodes.push({ id: JSON.stringify([notificationIdentity(view), row.workflowId, row.decisionId, entry]), scope, workflowId: row.workflowId, decisionId: row.decisionId, entryRevision: entry, pendingCount });
        }
        this.rows = next;
        this.revision = r.revision;
        this.current = true;
        return { episodes, pendingCount, diagnostic: incomplete ? '部分事项历史不足；仅对可证明的新阶段提醒，其余重新建立基线' : '仅覆盖已挂载会话；当前授权历史已核验，后台可能节流' };
    }
}
exports.DecisionEpisodeTracker = DecisionEpisodeTracker;
/** Called lazily on mounting, not during module evaluation. No permission prompts here. */
function createBrowserNotificationPorts() {
    const w = typeof window === 'undefined' ? undefined : window;
    let storage;
    try {
        storage = w?.localStorage;
    }
    catch { /* denied storage is diagnosed below */ }
    const notification = w?.Notification, audio = w?.AudioContext;
    const locks = w?.navigator?.locks;
    return {
        ...(storage ? { storage } : {}),
        ...(locks ? { withLock: async (name, operation) => await locks.request(name, operation) } : {}),
        ...(w && typeof w.addEventListener === 'function' && typeof w.removeEventListener === 'function' ? { onStorage: (listener) => { const handler = (event) => { if (event.key === exports.NOTIFICATION_PREFS_KEY || event.key === null)
                listener(); }; w.addEventListener('storage', handler); return () => w.removeEventListener('storage', handler); } } : {}),
        capabilities: () => ({ secure: w?.isSecureContext === true, audio: !!audio, desktop: notification ? notification.permission : 'unsupported', hidden: w?.document?.visibilityState === 'hidden' }),
        ...(audio ? { createSound: (0, client_notification_sounds_js_1.localNotificationSoundFactory)(audio) } : {}),
        ...(notification ? { requestDesktopPermission: () => notification.requestPermission(), showDesktop: (title, body, onClick) => { const notice = new notification(title, { body }); notice.onclick = onClick; return { close: () => { notice.onclick = null; notice.close(); } }; } } : {}),
        now: () => Date.now(), later: (callback, ms) => setTimeout(callback, ms), cancel: handle => clearTimeout(handle),
    };
}
// The shared center keeps bilingual entries; only the panel selects a locale.
const preferenceStatus = {
    stopped: ['已停止本浏览器当前铃声；未改变业务或已读状态', 'Sound stopped here. Read status and business data were not changed.'],
    browserOnly: ['仅本浏览器同源环境；不跨设备同步', 'This browser and origin only. Not synced.'],
    unconfirmed: ['开关不是送达证明', 'A switch does not confirm delivery.'],
    coordinated: ['Web Locks + 有界本地去重；仅协调尝试，不承诺送达 exactly-once', 'Web Locks and limited local deduplication coordinate attempts but cannot guarantee exactly-once delivery.'],
    bestEffort: ['跨标签 best-effort：缺少 Web Locks 或持久存储，可能重复', 'Web Locks or persistent storage unavailable. Other tabs may repeat notifications.'],
    loaded: ['设置仅保存在本浏览器同源环境；不跨设备同步', 'Settings apply to this browser and origin only, not other devices.'],
    readFailed: ['存储损坏或不可用；使用非持久安全初值，尚未保存', 'Storage damaged or unavailable. Using safe defaults in memory.'],
    saved: ['已保存到本浏览器同源环境（不跨设备同步）', 'Saved for this browser and origin only, not synced.'],
    writeFailed: ['保存失败；当前设置仅内存生效，刷新可能丢失', 'Storage write failed. Refreshing may discard changes.'],
    memoryOnly: ['持久存储不可用；跨标签 best-effort，可能重复', 'No persistent storage. Other tabs may repeat notifications.'],
    desktopUnavailable: ['桌面通知不可用：需安全环境与浏览器支持', 'Desktop alerts require a secure context and browser support.'],
    permissionFailed: ['桌面通知权限请求失败或被拒绝', 'Desktop permission request failed or was denied.'],
    ledgerReadFailed: ['去重存储损坏或不可用；仅内存 best-effort，跨标签可能重复', 'Deduplication storage unavailable. Other tabs may repeat notifications.'],
    ledgerWriteFailed: ['去重保存失败；仅内存 best-effort，跨标签可能重复', 'Deduplication write failed. Other tabs may repeat notifications.'],
    lockFailed: ['Web Locks 失败；退化为 best-effort，跨标签可能重复', 'Web Locks failed. Other tabs may repeat notifications.'],
    audioUnavailable: ['声音不可用：浏览器不支持 AudioContext', 'AudioContext unsupported.'],
    muted: ['音量为 0；本次静音，不解锁或播放声音', 'Volume is zero. Sound remains locked and silent.'],
    starting: ['声音已启动；浏览器/操作系统 静音仍可能阻止听见', 'Playback started but your browser or OS may be muted.'],
    blocked: ['声音被挂起或自动播放受限；请显式试听，后台也可能节流', 'Playback suspended or blocked. Preview to enable sound. Background activity may be throttled.'],
    started: ['声音已启动；不代表用户已听见', 'Playback started. Audibility is not confirmed.'],
    suspended: ['声音仍被挂起或不可用', 'Sound suspended or unavailable.'],
    autoplayFailed: ['声音启动失败或自动播放被拒绝', 'Playback failed or autoplay blocked.'],
    playbackFailed: ['声音启动失败或浏览器拒绝', 'Playback failed or the browser blocked it.'],
    desktopSkipped: ['桌面通知未发送：需显式授权、安全环境与浏览器支持', 'Desktop alerts require permission, a secure context and browser support.'],
    desktopAttempted: ['已尝试桌面通知；实际呈现/时长由浏览器和 OS 控制', 'Attempted desktop notification. The browser and OS control visibility and duration.'],
    desktopFailed: ['桌面通知构造失败；未确认送达', 'Desktop notification creation failed. Delivery unconfirmed.'],
    default: ['桌面通知权限：default；权限不代表已送达', 'Desktop permission: default. Delivery unconfirmed.'],
    denied: ['桌面通知权限：denied；权限不代表已送达', 'Desktop permission: denied. Delivery unconfirmed.'],
    granted: ['桌面通知权限：granted；权限不代表已送达', 'Desktop permission: granted. Delivery unconfirmed.'],
};
/** Shared preferences/BOUNDED attempt ledger only. It owns no Session observers or polling. */
class BrowserNotificationCenter {
    ports;
    state;
    panelState;
    listeners = new Set();
    stopStorage;
    memory = [];
    soundStops = new Set();
    registerSoundStop(stop) { this.soundStops.add(stop); return () => { this.soundStops.delete(stop); }; }
    stopAllSounds() { for (const stop of this.soundStops)
        stop(); this.report(preferenceStatus.stopped); }
    constructor(ports) {
        this.ports = ports;
        this.panelState = { preferences: exports.DEFAULT_BROWSER_NOTIFICATION_PREFERENCES, storage: preferenceStatus.browserOnly, delivery: preferenceStatus.unconfirmed, coordination: ports.withLock && ports.storage ? preferenceStatus.coordinated : preferenceStatus.bestEffort, capabilities: ports.capabilities() };
        this.state = this.snapshot();
        this.load();
    }
    snapshot() {
        const { storage, delivery, coordination } = this.panelState;
        return { ...this.panelState, storage: storage[0], delivery: delivery[0], coordination: coordination[0] };
    }
    getPanelSnapshot = () => this.panelState;
    getSnapshot = () => this.state;
    subscribe = (listener) => {
        this.listeners.add(listener);
        if (this.listeners.size === 1)
            this.stopStorage = this.ports.onStorage?.(() => this.load());
        return () => { this.listeners.delete(listener); if (!this.listeners.size) {
            this.stopStorage?.();
            this.stopStorage = undefined;
        } };
    };
    patch(patch) {
        this.panelState = { ...this.panelState, ...patch };
        this.state = this.snapshot();
        for (const listener of this.listeners)
            listener();
    }
    report(delivery) {
        this.patch({ delivery: typeof delivery === 'string' ? [delivery, delivery] : delivery, capabilities: this.ports.capabilities() });
    }
    load() {
        try {
            if (!this.ports.storage)
                throw new Error('不可用');
            const raw = this.ports.storage.getItem(exports.NOTIFICATION_PREFS_KEY);
            this.patch({ preferences: raw === null ? exports.DEFAULT_BROWSER_NOTIFICATION_PREFERENCES : parseBrowserNotificationPreferences(JSON.parse(raw)), storage: preferenceStatus.loaded });
        }
        catch {
            this.patch({ preferences: exports.DEFAULT_BROWSER_NOTIFICATION_PREFERENCES, storage: preferenceStatus.readFailed });
        }
    }
    save(raw) {
        const preferences = parseBrowserNotificationPreferences(raw);
        try {
            if (!this.ports.storage)
                throw new Error('不可用');
            this.ports.storage.setItem(exports.NOTIFICATION_PREFS_KEY, JSON.stringify(preferences));
            this.patch({ preferences, storage: preferenceStatus.saved });
            return true;
        }
        catch {
            this.patch({ preferences, storage: preferenceStatus.writeFailed, coordination: preferenceStatus.memoryOnly });
            return false;
        }
    }
    /** Call ONLY in the explicit permission button handler; mount/save/delivery never call it. */
    async requestDesktopPermission() {
        if (!this.ports.capabilities().secure || !this.ports.requestDesktopPermission) {
            this.report(preferenceStatus.desktopUnavailable);
            return;
        }
        try {
            const permission = await this.ports.requestDesktopPermission();
            this.report(preferenceStatus[permission]);
        }
        catch {
            this.report(preferenceStatus.permissionFailed);
        }
    }
    async claim(id, current) {
        const operation = async () => {
            if (!current())
                return false;
            const now = this.ports.now(), fresh = (rows) => rows.filter(row => row.at <= now && now - row.at < LEDGER_TTL).slice(-exports.NOTIFICATION_LEDGER_LIMIT);
            this.memory = fresh(this.memory);
            let persisted = [];
            try {
                if (!this.ports.storage)
                    throw new Error('storage unavailable');
                const raw = this.ports.storage.getItem(exports.NOTIFICATION_LEDGER_KEY);
                if (raw !== null) {
                    const parsed = JSON.parse(raw);
                    if (!Array.isArray(parsed) || parsed.length > exports.NOTIFICATION_LEDGER_LIMIT || !parsed.every(row => row && typeof row.id === 'string' && row.id.length <= 4096 && integer(row.at, 0, Number.MAX_SAFE_INTEGER)))
                        throw new Error('invalid attempt ledger');
                    persisted = fresh(parsed);
                }
            }
            catch {
                this.patch({ coordination: preferenceStatus.ledgerReadFailed });
            }
            if (this.memory.some(row => row.id === id) || persisted.some(row => row.id === id))
                return false;
            const entry = { id, at: now };
            this.memory = [...this.memory, entry].slice(-exports.NOTIFICATION_LEDGER_LIMIT);
            try {
                if (!this.ports.storage || id.length > 4096)
                    throw new Error('storage unavailable');
                this.ports.storage.setItem(exports.NOTIFICATION_LEDGER_KEY, JSON.stringify([...persisted, entry].slice(-exports.NOTIFICATION_LEDGER_LIMIT)));
            }
            catch {
                this.patch({ coordination: preferenceStatus.ledgerWriteFailed });
            }
            return true;
        };
        if (this.ports.withLock) {
            try {
                return await this.ports.withLock(LOCK_NAME, operation);
            }
            catch {
                this.patch({ coordination: preferenceStatus.lockFailed });
            }
        }
        return operation();
    }
}
exports.BrowserNotificationCenter = BrowserNotificationCenter;
let browserCenter;
function defaultCenter() { return browserCenter ??= new BrowserNotificationCenter(createBrowserNotificationPorts()); }
/** One mounted owner of transient audio/OS notices. Nothing writes business/read/hidden state. */
class MountedNotificationDelivery {
    center;
    sound;
    soundTimer;
    desktops = new Map();
    soundCurrent;
    disposed = false;
    constructor(center) {
        this.center = center;
    }
    releaseSoundStop;
    isActive() { return !this.disposed; }
    mount() { this.disposed = false; this.releaseSoundStop ??= this.center.registerSoundStop(this.stopSound); }
    reconcile() {
        if (this.soundCurrent && !this.soundCurrent())
            this.stopSound();
        for (const [notice, current] of this.desktops)
            if (!current()) {
                notice.close();
                this.desktops.delete(notice);
            }
    }
    applyPreferences() { const p = this.center.getSnapshot().preferences; if (!p.sound)
        this.stopSound(); if (!p.desktop)
        this.closeDesktops(); }
    stopSound = () => { if (this.soundTimer !== undefined)
        this.center.ports.cancel(this.soundTimer); this.soundTimer = undefined; this.sound?.stop(); this.sound = undefined; this.soundCurrent = undefined; };
    closeDesktops() { for (const notice of this.desktops.keys())
        notice.close(); this.desktops.clear(); }
    clear() { this.stopSound(); this.closeDesktops(); }
    preview(preferences = this.center.getSnapshot().preferences, gesture = true) {
        this.stopSound();
        if (this.disposed)
            return;
        this.releaseSoundStop ??= this.center.registerSoundStop(this.stopSound);
        const ports = this.center.ports;
        if (!ports.createSound) {
            this.center.report(preferenceStatus.audioUnavailable);
            return;
        }
        try {
            const sound = ports.createSound(preferences.soundChoice, gesture);
            this.sound = sound;
            this.soundTimer = ports.later(() => this.stopSound(), preferences.soundSeconds * 1000);
            const playing = sound.start(preferences.soundSeconds, preferences.volume);
            this.center.report(preferences.volume === 0 ? preferenceStatus.muted : sound.state() === 'running' ? preferenceStatus.starting : preferenceStatus.blocked);
            void playing.then(() => { if (this.sound === sound && !this.disposed)
                this.center.report(preferences.volume === 0 ? preferenceStatus.muted : sound.state() === 'running' ? preferenceStatus.started : preferenceStatus.suspended); }, () => { if (this.sound === sound) {
                this.stopSound();
                this.center.report(preferenceStatus.autoplayFailed);
            } });
        }
        catch {
            this.stopSound();
            this.center.report(preferenceStatus.playbackFailed);
        }
    }
    async deliver(episode, current, onOpen) {
        const valid = () => !this.disposed && current();
        const p = this.center.getSnapshot().preferences;
        if (!valid() || !p.sound && !p.toast && !p.desktop || !await this.center.claim(episode.id, valid) || !valid())
            return false;
        const preferences = this.center.getSnapshot().preferences;
        if (preferences.sound) {
            this.preview(preferences, false);
            this.soundCurrent = valid;
        }
        if (preferences.desktop) {
            const ports = this.center.ports, capabilities = ports.capabilities();
            if (!capabilities.secure || capabilities.desktop !== 'granted' || !ports.showDesktop)
                this.center.report(preferenceStatus.desktopSkipped);
            else
                try {
                    const notice = ports.showDesktop('DSH 待你裁决', '检测时授权会话有 ' + episode.pendingCount + ' 项待用户裁决。请回到页面查看。', () => { if (valid())
                        onOpen(); });
                    this.desktops.set(notice, valid);
                    // Bound browser handles even when the OS retains the visible notification longer.
                    if (this.desktops.size > 8) {
                        const first = this.desktops.keys().next().value;
                        first.close();
                        this.desktops.delete(first);
                    }
                    this.center.report(preferenceStatus.desktopAttempted);
                }
                catch {
                    this.center.report(preferenceStatus.desktopFailed);
                }
        }
        return preferences.toast;
    }
    dispose() { if (this.disposed)
        return; this.disposed = true; this.releaseSoundStop?.(); this.releaseSoundStop = undefined; this.clear(); }
}
exports.MountedNotificationDelivery = MountedNotificationDelivery;
function BrowserNotificationPreferencesPanel(props) {
    const t = props.text ?? ((zh) => zh);
    const status = (message) => t(...message);
    const center = (0, react_1.useMemo)(() => props.center ?? defaultCenter(), [props.center]);
    const saved = (0, react_1.useSyncExternalStore)(center.subscribe, center.getPanelSnapshot, center.getPanelSnapshot);
    const [draft, setDraft] = (0, react_1.useState)(saved.preferences);
    const [message, setMessage] = (0, react_1.useState)('initial');
    const preview = (0, react_1.useMemo)(() => new MountedNotificationDelivery(center), [center]);
    (0, react_1.useEffect)(() => { preview.mount(); return () => preview.dispose(); }, [preview]);
    const accent = 'var(--dsw-alias-state-business-primary, #4176e6)';
    const accentText = 'color-mix(in srgb, ' + accent + ' 85%, var(--dsw-alias-label-primary, CanvasText))';
    const description = { margin: 0, color: 'var(--dsw-alias-label-secondary)', fontSize: 13, lineHeight: 1.6 };
    const channel = { display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0, margin: 0, padding: '16px 20px', border: '1px solid var(--dsw-alias-border-l2)', borderRadius: 12, background: 'var(--dsw-alias-bg-layer-1)' };
    const legend = { padding: '0 6px', fontSize: 15, fontWeight: 650, color: accentText };
    const actions = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, minWidth: 0 };
    const number = (key, label, min, max) => (0, react_1.createElement)('label', { style: { display: 'grid', gap: 6, width: '16rem', maxWidth: '100%', minWidth: 0, fontSize: 13 } }, label, (0, react_1.createElement)(dsh_client_ui_primitives_1.Input, { 'aria-label': label, type: 'number', min, max, step: 1, value: Number.isNaN(draft[key]) ? '' : draft[key], onChange: (event) => setDraft({ ...draft, [key]: event.target.value === '' ? NaN : Number(event.target.value) }) }));
    const caps = saved.capabilities;
    const dirty = JSON.stringify(draft) !== JSON.stringify(saved.preferences);
    const draftColor = 'color-mix(in srgb, var(--dsw-alias-state-warn-label, #dd8629) 65%, var(--dsw-alias-label-primary, CanvasText))';
    // A later edit supersedes old success feedback, but never hides an error.
    const feedback = dirty && (message === 'saved' || message === 'restored') ? t('提醒草稿尚未保存', 'Notification draft not saved')
        : message === 'saved' ? t('本浏览器提醒已独立保存', 'Preferences saved in this browser')
            : message === 'restored' ? t('已恢复当前本浏览器设置', 'Browser preferences restored')
                : message === 'failed' ? t('保存失败；仅本页内存生效', 'Save failed; in memory only')
                    : message === 'invalid' ? t('Error: 声长须为 1–60 秒，音量 0–100，页面通知时长 0–60 秒（整数）', 'Use whole numbers: duration 1–60 seconds, volume 0–100, in-page alerts 0–60 seconds.')
                        : t('个人提醒独立保存，不修改协作策略或所有者通知配置', 'Saved separately from collaboration policy and owner notifications');
    return (0, react_1.createElement)('section', { 'aria-label': t('本浏览器提醒', 'Browser preferences'), style: { display: 'grid', gap: 16, minWidth: 0, color: 'var(--dsw-alias-label-primary)', overflowWrap: 'anywhere' } }, (0, react_1.createElement)('header', { style: { display: 'grid', gap: 8 } }, (0, react_1.createElement)('h3', { style: { margin: 0, paddingLeft: 10, borderLeft: '3px solid ' + accent, color: accentText, fontSize: 18, fontWeight: 650 } }, t('本浏览器提醒', 'Browser preferences')), (0, react_1.createElement)('p', { style: description }, t('仅当前同源浏览器环境保存，不承诺账号隔离、跨设备同步。只覆盖宿主仍挂载的会话（包括保留挂载的后台标签）；未打开、取消挂载或关闭网页不覆盖。与所有显示位置开关无关。', 'Saved for this origin in this browser, not per account or across devices. Only mounted sessions are covered, including mounted background tabs. Display switches do not control notifications.'))), (0, react_1.createElement)('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))', alignItems: 'start', gap: 16, minWidth: 0 } }, (0, react_1.createElement)('fieldset', { style: channel }, (0, react_1.createElement)('legend', { style: legend }, t('声音提醒', 'Sound')), (0, react_1.createElement)(dsh_client_ui_primitives_1.Checkbox, { label: t('声音通知', 'Sound notifications'), checked: draft.sound, onChange: sound => setDraft({ ...draft, sound }) }), (0, react_1.createElement)('p', { style: description }, t('本地 CC0 作者音频；时长是含静音间隔的提醒预算，不拉伸或叠音。请显式试听解锁声音，浏览器/OS 仍可能静音或节流。', 'Local CC0 audio. Duration includes pauses; sounds are not stretched or layered. Preview to enable sound. Browser and OS limits still apply.')), (0, react_1.createElement)('label', { style: { display: 'grid', gap: 6, maxWidth: '100%', fontSize: 13 } }, t('铃声选择', 'Notification tone'), (0, react_1.createElement)('select', { 'aria-label': t('铃声选择', 'Notification tone'), value: draft.soundChoice, style: { maxWidth: '100%', color: 'var(--dsw-alias-label-primary)', background: 'var(--dsw-alias-bg-layer-1)', border: '1px solid var(--dsw-alias-border-l2)', borderRadius: 6, padding: 8 }, onChange: (event) => { preview.stopSound(); setDraft({ ...draft, soundChoice: event.target.value }); } }, ...[['toast', t('三音上行 · Toast（默认）', 'Rising triad · Toast (default)')], ['modal', t('五度双音 · Modal', 'Fifth · Modal')], ['popup', t('上滑音 · Pop-up', 'Glide · Pop-up')], ['bubble', t('八度上滑 · Bubble', 'Octave · Bubble')]].map(([key, label]) => (0, react_1.createElement)('option', { key, value: key }, label)))), (0, react_1.createElement)('div', { style: { ...actions, alignItems: 'flex-start', gap: 16 } }, (0, react_1.createElement)('div', { style: { display: 'grid', gap: 8, minWidth: 0, maxWidth: '100%' } }, number('soundSeconds', t('铃声持续秒数', 'Duration in seconds'), 1, 60), (0, react_1.createElement)('div', { style: actions }, ...[3, 5, 10, 30].map(soundSeconds => (0, react_1.createElement)(dsh_client_ui_primitives_1.Button, { key: soundSeconds, type: 'button', variant: 'outline', size: 'sm', onClick: () => setDraft({ ...draft, soundSeconds }) }, soundSeconds + t(' 秒', ' s'))))), number('volume', t('音量百分比', 'Volume (%)'), 0, 100)), (0, react_1.createElement)('p', { role: 'status', 'aria-label': t('声音状态', 'Sound status'), style: description }, status(saved.delivery)), (0, react_1.createElement)('div', { style: actions }, (0, react_1.createElement)(dsh_client_ui_primitives_1.Button, { type: 'button', variant: 'outline', onClick: () => { try {
            preview.preview(parseBrowserNotificationPreferences(draft));
        }
        catch {
            setMessage('invalid');
        } } }, t('试听', 'Preview')), (0, react_1.createElement)(dsh_client_ui_primitives_1.Button, { type: 'button', variant: 'ghost', onClick: () => center.stopAllSounds() }, t('停止当前铃声', 'Stop sound')))), (0, react_1.createElement)('fieldset', { style: channel }, (0, react_1.createElement)('legend', { style: legend }, t('页面内提醒', 'In-page alerts')), (0, react_1.createElement)(dsh_client_ui_primitives_1.Checkbox, { label: t('页面内通知', 'In-page notifications'), checked: draft.toast, onChange: toast => setDraft({ ...draft, toast }) }), (0, react_1.createElement)('p', { style: description }, t('页面内显示非模态提醒，不抢焦点；0 秒表示手动关闭。', 'Alerts do not take focus. Use zero for manual dismissal.')), number('toastSeconds', t('页面通知关闭秒数（0 为手动）', 'Dismiss after seconds (0 for manual)'), 0, 60)), (0, react_1.createElement)('fieldset', { style: channel }, (0, react_1.createElement)('legend', { style: legend }, t('桌面提醒', 'Desktop alerts')), (0, react_1.createElement)(dsh_client_ui_primitives_1.Checkbox, { label: t('桌面通知', 'Desktop notifications'), checked: draft.desktop, onChange: desktop => setDraft({ ...draft, desktop }) }), (0, react_1.createElement)('p', { style: description }, t('需显式请求浏览器权限；开启开关不代表已获权限或通知已送达。', 'Request browser permission separately. This switch does not grant permission or confirm delivery.')), (0, react_1.createElement)('div', { style: actions }, (0, react_1.createElement)(dsh_client_ui_primitives_1.Button, { type: 'button', variant: 'outline', onClick: () => { void center.requestDesktopPermission(); } }, t('请求桌面通知权限', 'Request desktop permission'))))), (0, react_1.createElement)('footer', { style: { display: 'grid', gap: 8, paddingTop: 16, borderTop: '1px solid var(--dsw-alias-border-l2)' } }, (0, react_1.createElement)('p', { style: description }, t('个人提醒独立保存，仅影响本浏览器，不修改协作策略或所有者通知配置。', 'These settings affect only this browser, not collaboration policy or owner notifications.')), (0, react_1.createElement)('div', { style: actions }, (0, react_1.createElement)(dsh_client_ui_primitives_1.Button, { type: 'button', variant: 'primary', onClick: () => { try {
            setMessage(center.save(draft) ? 'saved' : 'failed');
        }
        catch {
            setMessage('invalid');
        } } }, t('保存本浏览器提醒', 'Save browser preferences')), (0, react_1.createElement)(dsh_client_ui_primitives_1.Button, { type: 'button', variant: 'outline', onClick: () => { setDraft(saved.preferences); setMessage('restored'); } }, t('恢复当前提醒设置', 'Restore browser preferences'))), (0, react_1.createElement)('p', { role: 'status', style: { ...description, color: dirty ? draftColor : 'var(--dsw-alias-label-primary)' } }, dirty ? (0, react_1.createElement)('strong', null, t('有未保存的提醒更改 · ', 'Unsaved notification changes · ')) : null, feedback), (0, react_1.createElement)('p', { role: 'status', style: description }, status(saved.storage))), (0, react_1.createElement)('details', { style: { fontSize: 13, lineHeight: 1.6 } }, (0, react_1.createElement)('summary', { style: { cursor: 'pointer', color: 'var(--dsw-alias-label-secondary)' } }, t('提醒能力与限制', 'Capabilities and limits')), (0, react_1.createElement)('div', { style: { display: 'grid', gap: 12, minWidth: 0, paddingTop: 12 } }, (0, react_1.createElement)('div', { style: actions }, (0, react_1.createElement)(dsh_client_ui_primitives_1.Button, { type: 'button', variant: 'outline', size: 'sm', onClick: () => center.report(saved.delivery) }, t('重新检查提醒能力', 'Check again'))), (0, react_1.createElement)('p', { style: description }, t('上次检查：安全环境：', 'Last check: secure context: ') + caps.secure + t('；AudioContext：', '; AudioContext: ') + caps.audio + t('；桌面权限：', '; desktop permission: ') + caps.desktop + t('；后台：', '; background: ') + caps.hidden + t('（隐藏页面/OS 可能节流）', ' (background activity may be throttled)')), (0, react_1.createElement)('p', { style: description }, status(saved.delivery)), (0, react_1.createElement)('p', { style: description }, status(saved.coordination)), (0, react_1.createElement)('p', { style: description }, t('桌面通知只发送泛化标题与数量，不含裁决正文；时长由浏览器/操作系统控制。不提供关闭浏览器后的后台推送。', 'Desktop alerts show a generic title and count only. The browser or OS controls duration. No push notifications after closing the browser.')), (0, react_1.createElement)('p', { style: description }, t('有界去重保存最近 256 个尝试身份，最长 24 小时，不存业务正文；过期、清存储、崩溃或能力降级都不承诺 exactly-once。', 'The last 256 attempts are retained for up to 24 hours without business content. Expiry, storage loss, crashes or reduced capabilities may cause duplicates.')))));
}
function DecisionNotifications(props) {
    // A keyed child makes a Session/observer replacement a hard lifetime boundary.
    return (0, react_1.createElement)(MountedDecisionNotifications, { ...props, key: props.sessionId });
}
function MountedDecisionNotifications(props) {
    const center = (0, react_1.useMemo)(() => props.center ?? defaultCenter(), [props.center]);
    const observation = (0, react_1.useSyncExternalStore)(props.observer.subscribe, props.observer.getSnapshot, props.observer.getSnapshot);
    const settings = (0, react_1.useSyncExternalStore)(center.subscribe, center.getSnapshot, center.getSnapshot);
    const tracker = (0, react_1.useMemo)(() => new DecisionEpisodeTracker(), [props.observer, props.sessionId]);
    const delivery = (0, react_1.useMemo)(() => new MountedNotificationDelivery(center), [center, props.observer, props.sessionId]);
    const timers = (0, react_1.useMemo)(() => new Map(), [delivery]);
    const [toasts, setToasts] = (0, react_1.useState)([]);
    const [diagnostic, setDiagnostic] = (0, react_1.useState)('读取中；提醒仅覆盖已挂载会话');
    (0, react_1.useEffect)(() => props.observer.retain(), [props.observer]);
    (0, react_1.useEffect)(() => { delivery.mount(); return () => { delivery.dispose(); for (const timer of timers.values())
        center.ports.cancel(timer.handle); timers.clear(); }; }, [delivery, timers, center]);
    (0, react_1.useEffect)(() => { delivery.applyPreferences(); }, [delivery, settings.preferences]);
    const candidate = observation.status === 'ready' && props.observer.sessionId === props.sessionId && observation.value.sessionId === props.sessionId ? observation.value : null;
    const ready = candidate !== null && props.isEligible?.(candidate) !== false ? candidate : null;
    const scope = ready && notificationScope(ready);
    const current = (episode) => {
        const latest = props.observer.getSnapshot();
        return latest.status === 'ready' && latest.value.sessionId === props.sessionId && props.isEligible?.(latest.value) !== false && notificationScope(latest.value) === episode.scope && tracker.isCurrent(episode) && latest.value.records?.decisions.some(row => row && row.value && rowKey(row) === rowKey(episode) && pendingUser(row.value)) === true;
    };
    const dismiss = (id) => { const timer = timers.get(id); if (timer !== undefined)
        center.ports.cancel(timer.handle); timers.delete(id); setToasts(rows => rows.filter(row => row.id !== id)); };
    (0, react_1.useEffect)(() => {
        const update = tracker.update(ready);
        setDiagnostic(update.diagnostic);
        // Reading failure/revocation and scope changes stop all old transient effects.
        delivery.reconcile();
        setToasts(rows => rows.filter(current));
        for (const [id, timer] of timers) {
            if (!current(timer.episode)) {
                center.ports.cancel(timer.handle);
                timers.delete(id);
            }
        }
        for (const episode of update.episodes)
            void delivery.deliver(episode, () => current(episode), () => props.onOpenDecision(episode.workflowId, episode.decisionId)).then(show => {
                if (!show || !delivery.isActive() || !current(episode))
                    return;
                setToasts(rows => [...rows.filter(row => row.id !== episode.id), episode].slice(-3));
                const seconds = center.getSnapshot().preferences.toastSeconds;
                if (seconds > 0) {
                    timers.set(episode.id, { episode, handle: center.ports.later(() => dismiss(episode.id), seconds * 1000) });
                    while (timers.size > 3) {
                        const oldest = timers.keys().next().value;
                        center.ports.cancel(timers.get(oldest).handle);
                        timers.delete(oldest);
                    }
                }
            });
    }, [observation, ready, props.observer, tracker, delivery]);
    (0, react_1.useEffect)(() => { if (!settings.preferences.toast) {
        setToasts([]);
        for (const timer of timers.values())
            center.ports.cancel(timer.handle);
        timers.clear();
    } }, [settings.preferences.toast, center, timers]);
    if (candidate !== null && (ready === null || ready.policy.collaborationEnabled !== true))
        return null;
    return (0, react_1.createElement)('div', { 'aria-label': '待用户裁决提醒', style: { minWidth: 0 } }, (0, react_1.createElement)('details', null, (0, react_1.createElement)('summary', null, '提醒状态'), (0, react_1.createElement)('p', { role: 'status' }, diagnostic), (0, react_1.createElement)('p', null, settings.delivery), (0, react_1.createElement)('p', null, settings.coordination)), scope && settings.preferences.toast ? toasts.filter(row => row.scope === scope && current(row)).map(episode => (0, react_1.createElement)('div', { key: episode.id, role: 'status', 'aria-label': '新待用户裁决', style: { overflowWrap: 'anywhere', maxWidth: '28rem' } }, (0, react_1.createElement)('span', null, '新待你裁决事项（检测时 ' + episode.pendingCount + ' 项）'), (0, react_1.createElement)(dsh_client_ui_primitives_1.Button, { type: 'button', onClick: () => { if (current(episode))
            props.onOpenDecision(episode.workflowId, episode.decisionId); } }, '打开裁决详情'), (0, react_1.createElement)(dsh_client_ui_primitives_1.Button, { type: 'button', onClick: () => dismiss(episode.id) }, '关闭提醒'), (0, react_1.createElement)(dsh_client_ui_primitives_1.Button, { type: 'button', onClick: delivery.stopSound }, '停止铃声'))) : null);
}

},
"src/client-recommendation-policy.ts":function(require,module,exports){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.installRecommendationPolicy = installRecommendationPolicy;
exports.policyAuthority = policyAuthority;
exports.OwnerDecisionPolicyPanel = OwnerDecisionPolicyPanel;
exports.DecisionRecommendationProvenance = DecisionRecommendationProvenance;
const react_1 = require("react");
const client_delivery_js_1 = require("./client-delivery.js");
const dsh_client_ui_primitives_1 = require("@deepseek-ai/dsh-client-ui-primitives");
const recommendation_contract_js_1 = require("./controls/recommendation-contract.js");
/** Mounting registers a client codec, NOT proof that the server implements a method. */
function installRecommendationPolicy(ctx) {
    let current = null;
    const listeners = new Set();
    const publish = (value) => { current = value; for (const listener of listeners)
        listener(); };
    const source = { subscribe: listener => { listeners.add(listener); return () => { listeners.delete(listener); }; }, getSnapshot: () => current };
    ctx.effect(() => {
        let alive = true, unmount;
        void Promise.resolve().then(() => ctx.remote.$mount(recommendation_contract_js_1.RECOMMENDATION_REMOTE_CONTRIBUTION)).then(async (dispose) => {
            if (!alive) {
                if (typeof dispose === 'function')
                    await dispose();
                return;
            }
            if (typeof dispose === 'function')
                unmount = dispose;
            await ctx.inject(['remote:workflowsRecommendationSupport'], scoped => {
                scoped.effect(() => {
                    const remote = scoped.remote.workflowsRecommendationSupport;
                    const port = {
                        isCurrent: () => alive && current === port,
                        readOwnerDecisionPolicy: (id, signal) => { if (!port.isCurrent())
                            return Promise.reject(new Error('策略服务已撤回')); return remote.readOwnerDecisionPolicy(id, signal); },
                        saveOwnerDecisionPolicy: (id, request) => { if (!port.isCurrent())
                            return Promise.reject(new Error('策略服务已撤回')); return remote.saveOwnerDecisionPolicy(id, request); },
                    };
                    publish(port);
                    return () => { if (current === port)
                        publish(null); };
                }, 'collaboration: optional recommendation namespace');
            });
        }).catch(() => { });
        return () => { alive = false; publish(null); if (unmount)
            void Promise.resolve(unmount()).catch(() => { }); };
    }, 'collaboration: optional recommendation mount');
    return source;
}
const unavailable = { subscribe: () => () => { }, getSnapshot: () => null };
const secondary = 'var(--dsw-alias-label-secondary, #61666b)';
const box = { minWidth: 0, overflowWrap: 'anywhere', textAlign: 'left', padding: '10px 0', borderBottom: '1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.2))' };
function status(text) { return (0, react_1.createElement)('p', { role: 'status' }, text); }
function serverTime(value, t = zh => zh) {
    if (value === null)
        return (0, react_1.createElement)('span', null, t('无固定到期', 'No fixed expiry'));
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? (0, react_1.createElement)('time', { dateTime: date.toISOString() }, date.toISOString() + t('（UTC）', ' (UTC)')) : (0, react_1.createElement)('span', null, t('时间不可表示 · server epoch ms ', 'Invalid date · server epoch ms ') + value);
}
function policyAuthority(view) {
    const i = view.instance, c = view.caller;
    return JSON.stringify([view.sessionId, i.instrumentInstanceId, i.ownerSessionId, i.controlWorkspaceId, c.kind, c.principalId, c.sessionId, view.policyGrants.revision, view.records?.scope, view.windows?.scope]);
}
function policySourceIdentity(view) {
    const hint = view.ownerDecisionPolicy;
    return JSON.stringify([hint?.revision, hint?.status, hint?.epochId, hint?.expiresAt, hint?.reason, view.policy.features.pendingDecisions?.status]);
}
function sameInstance(a, b) {
    return a.instrumentInstanceId === b.instrumentInstanceId && a.ownerSessionId === b.ownerSessionId && a.controlWorkspaceId === b.controlWorkspaceId;
}
function failure(error, t) {
    const code = error !== null && typeof error === 'object' && 'code' in error ? error.code : null;
    return code === 'gateway/invocation-unavailable' || code === 'gateway/service-unavailable' || code === 'gateway/method-unavailable'
        ? t('不支持或服务不可用（', 'Unsupported or unavailable (') + String(code) + t('）', ')') : t('状态未知：', 'Unknown status: ') + (error instanceof Error ? error.message : String(error));
}
/** Key only by true authority changes. Healthy projection refreshes cannot rewrite a CAS draft. */
function OwnerDecisionPolicyPanel(props) {
    return (0, react_1.createElement)(PolicyControl, { ...props, key: policyAuthority(props.view) });
}
function PolicyControl(props) {
    const { t } = props;
    const source = props.source ?? unavailable;
    const port = (0, react_1.useSyncExternalStore)(source.subscribe, source.getSnapshot, source.getSnapshot);
    const authority = policyAuthority(props.view);
    const policySource = policySourceIdentity(props.view);
    const [snapshot, setSnapshot] = (0, react_1.useState)(null);
    const [duration, setDuration] = (0, react_1.useState)(12);
    const [reading, setReading] = (0, react_1.useState)(true);
    const [confirming, setConfirming] = (0, react_1.useState)(false);
    const [busy, setBusy] = (0, react_1.useState)(false);
    const [message, setMessage] = (0, react_1.useState)(null);
    const [receipt, setReceipt] = (0, react_1.useState)(null);
    const [reload, setReload] = (0, react_1.useState)(0);
    const lifetime = (0, react_1.useRef)(0), saving = (0, react_1.useRef)(null);
    const base = (0, react_1.useRef)(null), basePort = (0, react_1.useRef)(port);
    const current = () => {
        const latest = props.observer.getSnapshot();
        return port !== null && port.isCurrent() && source.getSnapshot() === port && props.observer.sessionId === props.view.sessionId && latest.status === 'ready' && policyAuthority(latest.value) === authority && policySourceIdentity(latest.value) === policySource
            && (props.display === undefined || latest.value.policy.display[props.display] && props.observer.getDisplay()?.[props.display] !== false);
    };
    (0, react_1.useEffect)(() => {
        const generation = ++lifetime.current, abort = new AbortController();
        saving.current = null;
        setBusy(false);
        setConfirming(false);
        if (basePort.current !== port) {
            base.current = null;
            basePort.current = port;
            setDuration(12);
        }
        setSnapshot(null);
        setReading(true);
        setMessage(null);
        setReceipt(null);
        if (port !== null && props.view.caller.kind === 'user')
            void Promise.resolve().then(() => port.readOwnerDecisionPolicy(props.view.sessionId, abort.signal)).then(result => {
                if (!result.ok)
                    throw result.error;
                const value = (0, recommendation_contract_js_1.parseOwnerDecisionPolicySnapshot)(result.value);
                if (!sameInstance(value.instance, props.view.instance))
                    throw new Error(t('策略与当前实例不一致', 'Policy belongs to a different instance'));
                if (!abort.signal.aborted && generation === lifetime.current && current()) {
                    if (base.current === null)
                        base.current = value;
                    setSnapshot(value);
                    setReading(false);
                }
            }).catch(error => { if (!abort.signal.aborted && generation === lifetime.current && current()) {
                setReading(false);
                setMessage(failure(error, t));
            } });
        return () => { abort.abort(); ++lifetime.current; };
    }, [port, props.observer, authority, policySource, reload]);
    const save = async (action) => {
        if (snapshot === null || base.current === null || basePort.current !== port || !current() || saving.current !== null || props.view.caller.kind !== 'user')
            return;
        const latest = props.observer.getSnapshot();
        if (action === 'enable' && (latest.status !== 'ready' || latest.value.policy.features.pendingDecisions?.status !== 'configured'))
            return;
        const generation = lifetime.current;
        setConfirming(false);
        let id;
        try {
            id = 'owner-policy:' + (0, client_delivery_js_1.operationId)();
        }
        catch {
            setMessage(t('无法生成操作编号，未提交更改。请检查浏览器是否支持安全随机数。', 'Could not generate an operation ID. No changes were submitted. Check whether your browser supports secure random numbers.'));
            return;
        }
        const request = { operationId: id, expectedRevision: base.current.revision, expectedScope: base.current.instance, ...(action === 'enable' ? { action, durationMs: duration === 'persistent' ? null : duration * 3600000 } : { action }) };
        saving.current = generation;
        setBusy(true);
        setMessage(null);
        try {
            const result = await port.saveOwnerDecisionPolicy(props.view.sessionId, request);
            if (!result.ok)
                throw result.error;
            const value = (0, recommendation_contract_js_1.parseOwnerDecisionPolicySaveResult)(result.value);
            if (!sameInstance(value.snapshot.instance, props.view.instance))
                throw new Error(t('保存回执与当前实例不一致', 'Save receipt belongs to a different instance'));
            if (generation === lifetime.current && current()) {
                base.current = value.snapshot;
                setSnapshot(value.snapshot);
                setReceipt(value);
                setMessage(t('已保存历史操作；当前有效状态以服务端快照为准。', 'Operation recorded. Check the current server status above.'));
            }
        }
        catch (error) {
            if (generation === lifetime.current && current()) {
                setSnapshot(null);
                setMessage(t('保存未确认 · ', 'Save not confirmed · ') + failure(error, t) + t(' · 操作 ', ' · Operation ') + request.operationId + t('；不会自动重试或续期，请重新读取核对。', '. No automatic retry or renewal. Reload to verify.'));
            }
        }
        finally {
            if (saving.current === generation)
                saving.current = null;
            if (generation === lifetime.current && current())
                setBusy(false);
        }
    };
    const cannotEnable = !snapshot?.saved.enabled && props.view.policy.features.pendingDecisions?.status !== 'configured';
    const body = props.view.caller.kind !== 'user' ? status(t('仅真实 operator 用户可配置；agent 不能自行开启或延长。', 'Only the operator can change this setting. Agents cannot enable or extend it.'))
        : port === null ? status(t('当前推荐支持控制不可用或不支持；不是已确认关闭。', 'Recommendation support is unavailable or unsupported. This does not mean it is off.'))
            : snapshot === null || basePort.current !== port ? status(message ?? (reading ? t('正在读取服务端策略…', 'Loading policy…') : t('策略状态未知；不是关闭。', 'Policy status unknown. This does not mean it is off.')))
                : (0, react_1.createElement)('div', null, status(t('已保存：', 'Saved: ') + (snapshot.saved.enabled ? t('开启意图', 'enabled (saved preference)') : t('关闭', 'off')) + t(' · 策略修订 ', ' · Policy revision ') + snapshot.revision + t('；服务端当前有效状态：', ' · Current server status: ') + ({ active: t('生效', 'active'), disabled: t('关闭', 'off'), expired: t('已到期', 'expired'), 'feature-disabled': t('功能关闭，策略未生效', 'feature disabled, policy inactive'), unknown: t('未知', 'unknown') }[snapshot.effective.status])), status(t('草稿依据策略修订 ', 'Draft based on policy revision ') + base.current?.revision + t('；后台事实刷新不会升级保存 CAS。', '. A background refresh does not change this version.')), snapshot.effective.reason === null ? null : status(t('原因：', 'Reason: ') + snapshot.effective.reason), (0, react_1.createElement)('p', null, t('范围：主会话 ', 'Scope: main session ') + snapshot.instance.ownerSessionId + t(' / 实例 ', ' / instance ') + snapshot.instance.instrumentInstanceId + t(' 与当前受权后代；仅开启后新建事项，不扫描旧 backlog，不复制到独立会话或 fork。', ' and currently authorized descendants. Only new decisions are covered, not existing items, separate sessions or forks.')), snapshot.saved.epoch === null ? null : (0, react_1.createElement)('p', null, t('服务端期限：', 'Server expiry: '), snapshot.saved.epoch.expiresAt === null ? t('持续生效（无固定到期）', 'Until you turn it off (no fixed expiry)') : serverTime(snapshot.saved.epoch.expiresAt, t), ' · epoch ' + snapshot.saved.epoch.epochId + t(' · 授权者 user / ', ' · Authorized by user / ') + snapshot.saved.epoch.authorizedBy.principalId), (0, react_1.createElement)('label', null, t('新期限 ', 'New duration '), (0, react_1.createElement)('select', { 'aria-label': t('预授权时长', 'Preauthorization duration'), value: String(duration), disabled: busy, onChange: (event) => { const value = event.target.value; setConfirming(false); setDuration(value === 'persistent' ? 'persistent' : Number(value)); } }, (0, react_1.createElement)('optgroup', { label: t('限时', 'Fixed duration') }, ...[1, 2, 4, 8, 12, 24].map(hours => (0, react_1.createElement)('option', { key: hours, value: String(hours) }, hours + t(' 小时', hours === 1 ? ' hour' : ' hours')))), (0, react_1.createElement)('optgroup', { label: t('不限时', 'No time limit') }, (0, react_1.createElement)('option', { key: 'persistent', value: 'persistent' }, t('持续生效（不自动到期）', 'Until turned off (no automatic expiry)'))))), duration === 'persistent' ? (0, react_1.createElement)('p', { style: { color: secondary, fontSize: '12px' } }, t('持续生效会一直保留，直到你关闭；不自动到期。', 'Stays active until you turn it off. There is no automatic expiry.')) : null, snapshot.effective.status === 'unknown' ? status(t('有效状态未知；请重新读取后配置。', 'Current status unknown. Reload before editing.')) : (0, react_1.createElement)(dsh_client_ui_primitives_1.Button, { type: 'button', role: 'switch', 'aria-label': t('推荐支持预授权（已保存意图，不代表当前生效）', 'Recommendation preauthorization (saved setting, not current status)'), 'aria-checked': snapshot.saved.enabled, disabled: busy || confirming || cannotEnable, onClick: () => {
                        if (snapshot.saved.enabled)
                            void save('disable');
                        else if (current()) {
                            setMessage(null);
                            setConfirming(true);
                        }
                        else
                            setMessage(t('会话状态已变化，请重新读取预授权策略。', 'Session changed. Reload the preauthorization policy.'));
                    } }, busy ? t('保存中…', 'Saving…') : snapshot.saved.enabled ? t('关闭推荐支持预授权', 'Turn off recommendation support') : t('显式开启推荐支持', 'Enable recommendation support')), cannotEnable ? status(t('暂时无法开启推荐支持。请检查工作区和裁决功能是否已启用。', 'Recommendation support is unavailable. Check that the workspace and decisions are enabled.')) : null, confirming ? (0, react_1.createElement)('div', { role: 'group', 'aria-label': t('确认推荐支持预授权', 'Confirm recommendation preauthorization') }, status(t('为主会话 ', 'Enable recommendation support for main session ') + snapshot.instance.ownerSessionId + t(' 和当前受权后代开启推荐支持？', ' and its currently authorized descendants? ')
                    + (duration === 'persistent' ? t('持续生效，直到你关闭。', 'Stays active until you turn it off. ') : t('有效期 ', 'Valid for ') + duration + t(' 小时。', duration === 1 ? ' hour. ' : ' hours. '))
                    + t('仅限新建且推荐明确的事项，代理可直接采纳推荐。此授权不授予执行权限。', 'Agents may adopt explicit recommendations on new decisions only. This does not grant permission to execute actions.')), (0, react_1.createElement)(dsh_client_ui_primitives_1.Button, { type: 'button', autoFocus: true, onClick: () => setConfirming(false) }, t('取消', 'Cancel')), (0, react_1.createElement)(dsh_client_ui_primitives_1.Button, { type: 'button', onClick: () => { void save('enable'); } }, t('确认开启', 'Confirm and enable'))) : null, receipt === null ? null : (0, react_1.createElement)('p', { role: 'status' }, t('历史保存结果：', 'Recorded operation: ') + receipt.operation.action + ' · appliedRevision ' + receipt.appliedRevision + (receipt.replayed ? t(' · 重放（不续期）', ' · Replay (no renewal)') : '') + t(' · 历史epoch ', ' · Original epoch ') + (receipt.operation.epochId ?? t('无', 'none')) + t(' · 原期限：', ' · Original expiry: '), serverTime(receipt.operation.expiresAt, t), t('；当前 snapshot 修订 ', ' · Snapshot revision ') + receipt.snapshot.revision), message === null ? null : status(message));
    return (0, react_1.createElement)('section', { 'aria-label': t('推荐支持预授权', 'Recommendation preauthorization'), style: box }, (0, react_1.createElement)('h4', null, t('推荐支持预授权', 'Recommendation preauthorization')), body, (0, react_1.createElement)('p', { style: { color: secondary, fontSize: '12px' } }, t('默认 12 小时但必须显式开启；可选 1/2/4/8/12/24 小时或持续生效。限时到点失效，持续生效直至关闭；刷新不续期。仅对范围内新建且推荐精确对应唯一选项 key 的待用户项提供支持；agent 仍须显式记录采用同一事项后继续，不是用户逐项人工答复。界面不代替 agent 采用，不新增执行或发布权限。关闭/到期阻止尚未采用候选的新采用，不撤回已执行副作用。', 'The default is 12 hours. Choose 1, 2, 4, 8, 12 or 24 hours, or until turned off. You must explicitly enable support. Refreshing never renews it. Only new pending user decisions with an exact recommendation matching a unique option key qualify. The agent must explicitly record adoption on that decision. This is not a personal user reply and grants no execution or publishing rights. Turning support off or letting it expire prevents new adoptions without undoing earlier actions.')), port === null || props.view.caller.kind !== 'user' ? null : (0, react_1.createElement)(dsh_client_ui_primitives_1.Button, { type: 'button', disabled: busy, onClick: () => { base.current = null; setDuration(12); setReload(value => value + 1); } }, t('重新读取预授权策略（丢弃草稿）', 'Reload preauthorization policy (discard draft)')));
}
/** Render only durable current-version selection metadata. Never manufacture a user reply or adopt. */
function DecisionRecommendationProvenance(props) {
    if (props.row.policySelection === undefined) {
        const support = props.row.recommendationSupport;
        if (support?.status === 'adopted')
            return status('持久采用来源未知：临时结果不能代替当前版本的 policySelection，不冒充用户答复。');
        if (support?.status !== 'candidate')
            return null;
        const candidate = support.candidate, row = props.row;
        if (candidate === undefined || candidate === null || typeof candidate !== 'object')
            return status('推荐支持候选未知：未返回完整候选，不当作支持或采用。');
        if (row.value.pending !== true || row.value.addressee?.kind !== 'user' || candidate.decisionRevision !== row.revision
            || typeof candidate.optionKey !== 'string' || row.value.recommendation !== candidate.optionKey || row.value.options?.filter(option => option.key === candidate.optionKey).length !== 1
            || typeof candidate.policyEpochId !== 'string' || !candidate.policyEpochId.trim() || !Number.isSafeInteger(candidate.policyRevision) || candidate.policyRevision < 1
            || candidate.expiresAt !== null && (!Number.isSafeInteger(candidate.expiresAt) || candidate.expiresAt < 0))
            return status('推荐支持候选未知：当前事项或来源已变化，请重新读取。');
        return (0, react_1.createElement)('section', { 'aria-label': '推荐支持候选', style: box }, (0, react_1.createElement)('strong', null, '支持候选（尚未采用）'), (0, react_1.createElement)('p', null, '精确 key：' + candidate.optionKey + ' · 源事项修订 ' + candidate.decisionRevision + ' · policyRef / epoch ' + candidate.policyEpochId + ' · 策略修订 ' + candidate.policyRevision), candidate.expiresAt === null
            ? (0, react_1.createElement)('p', null, '服务端候选：持续有效（无固定截止）；采用时仍须重验。界面不自动采用，也不修改 pending/await。')
            : (0, react_1.createElement)('p', null, '服务端候选固定截止：', serverTime(candidate.expiresAt), '；采用时仍须重验。界面不自动采用，也不修改 pending/await。'));
    }
    try {
        const selection = (0, recommendation_contract_js_1.parseDecisionPolicySelection)(props.row.policySelection);
        const source = props.row.history?.find(change => change.revision === props.row.revision);
        const author = source?.author;
        return (0, react_1.createElement)('section', { 'aria-label': '预授权采用来源', style: box }, (0, react_1.createElement)('strong', null, '按预授权策略选择'), (0, react_1.createElement)('p', null, '精确选项 key：' + selection.selectedOptionKey + ' · 源事项修订 ' + selection.decisionSourceRevision + ' · 策略修订 ' + selection.policy.policyRevision), (0, react_1.createElement)('p', null, 'policyRef / epoch：' + selection.policy.epochId + ' · 授权者 user / ' + selection.policy.authorizedBy.principalId), (0, react_1.createElement)('p', null, author?.kind === 'agent' ? '真实采用作者：agent / ' + author.principalId + ' / Session ' + author.sessionId : '真实采用作者未知；当前版本未提供受权 agent 来源。'), (0, react_1.createElement)('p', null, '这是 agent 依据预授权作出的持久选择，不是用户逐项答复，不代表任务已落实；原 awaiting、答复和任务约束不自动清除。'));
    }
    catch {
        return status('预授权采用来源未知：元数据不完整或不合法，不冒充用户答复。');
    }
}

},
"src/client-settings-navigation.ts":function(require,module,exports){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.settingsStyles = exports.categoryHints = exports.categories = void 0;
exports.moveInNavigation = moveInNavigation;
exports.SettingsNavigation = SettingsNavigation;
exports.workspaceTitles = workspaceTitles;
exports.settingLabel = settingLabel;
const react_1 = require("react");
exports.categories = {
    overview: { scope: 'policy', title: ['概览', 'Overview'] },
    workflows: { scope: 'own', title: ['工作流管理', 'Workflow management'] },
    skills: { scope: 'policy', title: ['Skill 加载', 'Skill loading'] },
    collaboration: { scope: 'policy', title: ['协作与资源', 'Collaboration & resources'] },
    delivery: { scope: 'filter', title: ['责任与交付', 'Responsibility & delivery'] },
    inbox: { scope: 'own', title: ['收件与回流', 'Inbox & follow-up'] },
    decisions: { scope: 'policy', title: ['裁决与授权', 'Decisions & authorization'] },
    display: { scope: 'policy', title: ['界面与通知', 'Interface & notifications'] },
    history: { scope: 'filter', title: ['数据与历史', 'Data & history'] },
    advanced: { scope: 'filter', title: ['高级与诊断', 'Advanced & diagnostics'] },
};
exports.categoryHints = {
    workflows: ['工作流设置单独保存。', 'Save workflow changes separately.'],
    skills: ['持久化和回收按普通策略保存。', 'Persistence and cleanup use the ordinary policy.'],
    inbox: ['工作区和全局默认分别保存。', 'Save workspace and global routing separately.'],
    history: ['按范围筛选会话，选择后才读取详情。', 'Filter sessions by scope. Select one to load details.'],
};
const categoryGroups = [
    { title: ['常规与工作流', 'General & workflows'], pages: ['overview', 'workflows', 'skills'] },
    { title: ['协作管理', 'Collaboration'], pages: ['collaboration', 'delivery', 'inbox', 'decisions'] },
    { title: ['偏好与维护', 'Preferences & maintenance'], pages: ['display', 'history', 'advanced'] },
];
// Keep one tab stop on the rail. Arrow keys follow reading order across group boundaries.
function moveInNavigation(event) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
        return;
    const buttons = Array.from(event.currentTarget.querySelectorAll('button:not(:disabled)'));
    const index = buttons.findIndex(button => button === event.target);
    if (index < 0)
        return;
    const next = event.key === 'Home' ? buttons[0] : event.key === 'End' ? buttons.at(-1)
        : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? buttons.at(index - 1)
            : event.key === 'ArrowRight' || event.key === 'ArrowDown' ? buttons[(index + 1) % buttons.length] : undefined;
    if (!next)
        return;
    event.preventDefault();
    next.focus();
    next.click();
}
function SettingsNavigation({ active, choose, panelId, t }) {
    const localized = ([zh, en]) => t(zh, en);
    const title = (page) => localized(exports.categories[page].title);
    return (0, react_1.createElement)('nav', { 'aria-label': t('设置分类', 'Settings categories'), 'data-settings-nav': '' }, (0, react_1.createElement)('div', { 'data-settings-rail': '', onKeyDown: moveInNavigation }, categoryGroups.map(group => (0, react_1.createElement)('div', { key: group.title[1], role: 'group', 'aria-label': localized(group.title) }, (0, react_1.createElement)('span', { 'aria-hidden': true }, localized(group.title)), group.pages.map(page => (0, react_1.createElement)('button', { key: page, type: 'button', tabIndex: active === page ? 0 : -1,
        'aria-current': active === page ? 'page' : undefined, 'aria-controls': panelId(page),
        'data-settings-category': page, onClick: () => choose(page) }, title(page)))))), (0, react_1.createElement)('select', { 'aria-label': t('切换设置分类', 'Switch settings category'), 'data-settings-picker': '',
        'aria-controls': panelId(active), value: active, onChange: (event) => choose(event.currentTarget.value) }, categoryGroups.map(group => (0, react_1.createElement)('optgroup', { key: group.title[1], label: localized(group.title) }, group.pages.map(page => (0, react_1.createElement)('option', { key: page, value: page }, title(page)))))));
}
// Native options collapse whitespace. Reserve both global labels even when the locale changes.
function workspaceTitles(rows) {
    const key = (row) => row.label.trim().replace(/\s+/g, ' ');
    const seen = new Set();
    const ambiguous = new Set(['全局默认', 'Global default', 'Global defaults']);
    for (const row of rows) {
        const title = key(row);
        if (seen.has(title))
            ambiguous.add(title);
        seen.add(title);
    }
    return row => ambiguous.has(key(row)) ? row.label + ' · ' + row.workspaceId : row.label;
}
exports.settingsStyles = `
[data-workflows-settings] { container-type:inline-size; --wf-line:1px solid var(--dsw-alias-border-l2); --wf-accent:var(--dsw-alias-state-business-primary,currentColor); --wf-tint:color-mix(in srgb,var(--wf-accent) 9%,transparent) }
[data-workflows-settings] :where(select,input,button,fieldset,legend,pre,details,summary,section,label) { min-width:0; max-width:100%; box-sizing:border-box }
[data-workflows-settings] :where(section,fieldset,details,header) { overflow-wrap:anywhere }
[data-workflows-settings] button { white-space:normal; overflow-wrap:anywhere; height:auto; min-height:36px }
[data-workflows-settings] :focus-visible { outline:2px solid var(--wf-accent); outline-offset:2px }
[data-workflows-settings] [hidden] { display:none!important }
[data-workflows-settings] :where(h4,h5) { font-size:15px; font-weight:650; line-height:1.5; margin:0 0 8px }
[data-workflows-settings] summary { cursor:pointer; min-height:32px }
:where([data-workflows-settings]) :is([data-settings-heading], [data-settings-scope], [data-settings-subhead]) { display:flex; flex-wrap:wrap; gap:6px 16px; align-items:center; justify-content:space-between }
:where([data-workflows-settings]) [data-settings-heading] { padding-bottom:12px; border-bottom:var(--wf-line) }
:where([data-workflows-settings]) [data-settings-layout] { display:grid; grid-template-columns:11rem minmax(0,1fr); gap:24px; align-items:start; scroll-margin-top:64px }
:where([data-workflows-settings]) [data-settings-nav] { min-width:0; position:sticky; top:60px }
:where([data-workflows-settings]) [data-settings-rail] { display:grid; gap:16px; padding:3px 12px 3px 3px; border-inline-end:var(--wf-line); max-height:calc(100dvh - 76px); overflow:auto }
:where([data-workflows-settings]) [data-settings-rail] [role=group] { display:grid; gap:2px; min-width:0 }
:where([data-workflows-settings]) [data-settings-rail] span { color:var(--dsw-alias-label-secondary); font-size:12px; font-weight:600; padding:0 10px 2px }
:where([data-workflows-settings]) [data-settings-picker] { display:none; width:100%; font:inherit; font-weight:600; color:inherit; background:var(--dsw-alias-bg-base); border:var(--wf-line); border-radius:8px; padding:6px 10px; min-height:40px }
:where([data-workflows-settings]) :is([data-settings-nav] button, [data-settings-preset], [data-settings-apply], [data-settings-draft]) { font:inherit; color:inherit; background:transparent; border:var(--wf-line); border-radius:8px; padding:6px 10px; cursor:pointer; text-align:start }
:where([data-workflows-settings]) [data-settings-nav] button { border:0; color:var(--dsw-alias-label-secondary); font-size:13px }
:where([data-workflows-settings]) :is([data-settings-nav] [aria-current], [data-settings-preset][aria-pressed=true], [data-settings-apply]) { color:var(--dsw-alias-label-primary); font-weight:650; background:var(--wf-tint); box-shadow:inset 3px 0 var(--wf-accent) }
:where([data-workflows-settings]) button[data-settings-draft] { color:var(--dsw-alias-state-warn-label); font-size:13px }
:where([data-workflows-settings]) [data-settings-scope] { background:var(--dsw-alias-bg-module-platform); border-radius:8px; padding:10px 12px }
:where([data-workflows-settings]) [data-settings-segment] { padding:4px 0; min-width:0 }
:where([data-workflows-settings]) [data-settings-segment] + [data-settings-segment] { border-top:var(--wf-line); padding-top:16px }
:where([data-workflows-settings]) [data-settings-startup] { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,144px),1fr)); padding:0; margin:6px 0 14px; gap:8px; list-style:none; font-size:13px }
:where([data-workflows-settings]) [data-settings-startup] li { min-width:0; border-inline-start:var(--wf-line); padding-inline-start:10px }
:where([data-workflows-settings]) [data-settings-diff] { padding:12px 0 0 }
:where([data-workflows-settings]) [data-settings-diff] p { margin:4px 0 }
[data-workflows-settings] button:disabled { cursor:not-allowed; opacity:.65 }
:where([data-workflows-settings]) :is([data-workflow-scopes], [data-settings-sections]) { display:grid; grid-auto-flow:column; grid-auto-columns:minmax(0,1fr); gap:4px; padding:4px; border-radius:10px; background:var(--dsw-alias-bg-module-platform) }
:where([data-workflows-settings]) :is([data-workflow-scopes], [data-settings-sections]) button { border:1px solid transparent; background:transparent; border-radius:7px; cursor:pointer; color:inherit; font:inherit; padding:5px }
:where([data-workflows-settings]) :is([data-workflow-scopes], [data-settings-sections]) [aria-pressed=true] { font-weight:650; border:var(--wf-line); background:var(--dsw-alias-bg-base); box-shadow:inset 0 -2px var(--wf-accent) }
:where([data-workflows-settings]) [data-workflow-feedback]:empty { display:none }
:where([data-workflows-settings]) [data-workflow-feedback]:not(:empty) { background:var(--wf-tint); padding:8px 12px; border-radius:8px }
[data-workflows-settings] [data-inbox-save]:enabled { box-shadow:inset 0 0 0 1px var(--wf-accent); cursor:pointer }
@media (hover:hover) {
  :where([data-workflows-settings]) :is([data-settings-nav] button:hover, [data-settings-sections] button:hover, [data-workflow-scopes] button:hover, [data-settings-preset]:hover, [data-settings-draft]:hover) { background:var(--wf-tint); text-decoration:underline }
}
@container (max-width: 600px) {
  :where([data-workflows-settings]) [data-settings-layout] { grid-template-columns:minmax(0,1fr); gap:12px }
  :where([data-workflows-settings]) [data-settings-nav] { position:static }
  :where([data-workflows-settings]) [data-settings-rail] { display:none }
  :where([data-workflows-settings]) [data-settings-picker] { display:block }
}
@container (max-width: 440px) {
  :where([data-workflows-settings]) :is([data-settings-scope] label, [data-settings-scope] select) { width:100% }
  :where([data-workflows-settings]) :is([data-settings-preset], [data-settings-apply]) { flex:1 1 120px; text-align:center }
}
@media (pointer:coarse) {
  /* Touch targets must also override compact inline sizes from shared controls. */
  [data-workflows-settings] :is(button, summary, select) { min-height:44px !important }
}
`;
const english = {
    '协作记录': 'Records',
    '任务窗口': 'Task window',
    '任务分配': 'Assignment',
    '托管委派': 'Managed delegation',
    '工作树登记': 'Worktree registry',
    '资源查询': 'Resources',
    '历史记录': 'History',
    '协作配置': 'Policy',
    '监督记录': 'Audit records',
    '团队协作': 'Team',
    '读写任务与裁决，提供完整协作摘要。': 'Read and write tasks and decisions with full summaries.',
    '为任务占用、释放或重新申请参考名额。': 'Reserve, release or reacquire task slots.',
    '指定子代理可以查看和处理的任务。': 'Specify tasks available to subagents.',
    '创建受管子代理，需在插件中另行开启。': 'Create managed subagents. Requires separate enablement.',
    '查看或更新绑定和观测记录。': 'View or update bindings and observations.',
    '只读查询指定的旧资源。': 'Read specific legacy resources.',
    '查询或按权限清理协作历史。': 'View or clear collaboration history within your permissions.',
    '按已有权限读取或保存协作设置。': 'Read or save settings with existing permissions.',
    '读取监督结果，需另外开启交付监督。': 'Read audit results. Requires delivery supervision.',
    '查询关联任务、建立关联或报告进展。需启用原生 Team，仍受角色权限限制。': 'Find or link tasks and report progress. Requires native Team and appropriate role.',
    '工作树绑定': 'Worktree binding',
    '子代理生命周期观测': 'Subagent lifecycle',
    '任务与子代理参考窗口': 'Task and subagent windows',
    '向 Agent 上下文注入 T 占位摘要': 'Inject T occupancy summary into Agent context',
    '任务票进度': 'Task progress',
    '待裁决事项': 'Pending decisions',
    '会话标题栏': 'Session header',
    '输入区摘要': 'Input summary',
    '右侧协作面板': 'Right panel',
    '会话列表提醒': 'Session list alerts',
    '工具记录标注': 'Tool annotations',
    '任务票参考上限（T）': 'Task limit (T)',
    '运行中子代理参考上限（S）': 'Running subagent limit (S)',
    '工作区覆盖': 'Workspace override',
    '全局默认': 'Global defaults',
    '安全初始值': 'Initial value',
    '协作管理总闸（全局）': 'Global collaboration switch',
    '实际生效的协作管理': 'Effective collaboration',
    '本工作区协作管理': 'Workspace collaboration',
    '协作管理模式': 'Collaboration mode',
    '本工作区插件总开关': 'Workspace plugin switch',
    '允许持久化加载': 'Allow persistent loading',
    '回收模式': 'Cleanup mode',
    '回收偏好': 'Cleanup preference',
    '裁决交互偏好': 'Decision interaction',
    '记录与查阅': 'Records & lookup',
    '任务与委派': 'Tasks & delegation',
    '工作区与监督': 'Workspace & supervision',
};
function settingLabel(t, label) {
    return t(label, english[label] ?? label);
}

},
"src/client-subagents.ts":function(require,module,exports){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createSubagentNavigationSource = createSubagentNavigationSource;
exports.NativeSubagentTree = NativeSubagentTree;
const react_1 = require("react");
const SUBAGENT_CHAT_KIND = 'subagentchat';
function identity(view) {
    return JSON.stringify([view.sessionId, view.instance, view.caller, view.policyGrants.revision, view.records?.scope, view.windows?.scope,
        view.policy.display.inputSummary, view.policy.extensionEnabled, view.policy.workspaceEnabled, view.health]);
}
function allowed(view) {
    return view.policy.display.inputSummary && view.caller.kind === 'user' && view.records?.scope.kind !== 'assigned' && view.windows?.scope.kind !== 'assigned'
        && !view.health.some(row => row.scope === 'native-executions' && row.status !== 'current');
}
/** One activation, one publication; no per-session maps, retain or business data. */
function createSubagentNavigationSource(observe) {
    let current = null;
    const listeners = new Set();
    const source = {
        subscribe: listener => { listeners.add(listener); return () => { listeners.delete(listener); }; },
        getSnapshot: () => current,
    };
    return { source, publish: host => {
            const port = createSubagentNavigation(host, observe, () => current === port);
            current = port;
            for (const listener of listeners)
                listener();
            return () => {
                if (current !== port)
                    return;
                current = null;
                for (const listener of listeners)
                    listener();
            };
        } };
}
/** Only serialize a real public subagentAddress result, never synthesize routing from the owner. */
function createSubagentNavigation(host, observe, currentToken) {
    const resource = (id, parent) => {
        if (typeof host.sessions?.subagentAddress !== 'function' || typeof host.sidebarRight?.openResource !== 'function')
            return null;
        const address = host.sessions.subagentAddress(id);
        if (!address || address.childSessionId !== id || address.parentSessionId !== parent || !['one-shot', 'continuable', 'unknown'].includes(String(address.mode)))
            return null;
        return 'dsh-resource://' + SUBAGENT_CHAT_KIND + '/session/' + encodeURIComponent(id) + '?' + new URLSearchParams({ parent, mode: String(address.mode) });
    };
    return {
        available: (id, parent) => { if (!currentToken())
            return false; try {
            return resource(id, parent) !== null;
        }
        catch {
            return false;
        } },
        open: (id, parent, expected) => {
            if (!currentToken())
                return false;
            const sessionId = expected.sessionId, observer = observe(sessionId), current = observer.getSnapshot();
            if (host.sidebarRight?.mounted?.getSnapshot() !== sessionId || observer.sessionId !== sessionId || current.status !== 'ready'
                || current.value.sessionId !== sessionId || observer.getDisplay()?.inputSummary === false || !allowed(current.value) || identity(current.value) !== identity(expected))
                return false;
            try {
                const view = current.value;
                const forest = topology(view, (view.nativeExecutions ?? []).filter(row => row.activity === 'running'), host.sessions?.list?.getSnapshot());
                if (forest.nodes.get(id)?.parent !== parent)
                    return false;
                const address = resource(id, parent);
                if (address === null)
                    return false;
                // Match the native subagent entry: do not let an unrelated tab kind win URI ranking.
                host.sidebarRight.openResource(address, { kind: SUBAGENT_CHAT_KIND, preferNewPane: true });
                return true;
            }
            catch {
                return false;
            }
        },
    };
}
function title(id, row) {
    const label = row?.projectionValues?.subagent?.label;
    if (label?.trim())
        return { text: label, source: 'catalog.projectionValues.subagent.label' };
    return { text: id.length > 16 ? id.slice(0, 12) + '…' : id, source: 'short-id（原生 label 缺失或空白）' };
}
/** Read-only bounded observation. Host catalog subscriptions do not retain sessions or dispatch work. */
function NativeSubagentTree(props) {
    return props.useSessions ? (0, react_1.createElement)(CatalogSubagents, { ...props, useSessions: props.useSessions }) : (0, react_1.createElement)(SubagentRows, { ...props, catalog: undefined });
}
function CatalogSubagents(props) {
    const catalog = props.useSessions(value => value);
    return (0, react_1.createElement)(SubagentRows, { ...props, catalog });
}
/** Only running observations seed the tree. Catalog ancestors supply structure, never usage. */
function topology(view, rows, catalog) {
    const facts = new Map();
    const conflicts = new Set();
    for (const row of view.nativeExecutions ?? []) {
        if (facts.has(row.sessionId) && facts.get(row.sessionId).parentSessionId !== row.parentSessionId)
            conflicts.add(row.sessionId);
        facts.set(row.sessionId, row);
    }
    const nodes = new Map(), unknown = [];
    for (const row of rows) {
        const path = [], seen = new Set();
        let id = row.sessionId, valid = true;
        while (id !== view.instance.ownerSessionId) {
            const fact = facts.get(id), listed = catalog?.byId[id];
            const parent = fact?.parentSessionId ?? listed?.parentId;
            if (!parent || seen.has(id) || seen.size >= 128 || conflicts.has(id) || (fact && listed?.parentId && fact.parentSessionId !== listed.parentId)) {
                valid = false;
                break;
            }
            seen.add(id);
            path.push({ id, parent, row: fact });
            id = parent;
        }
        if (valid)
            for (const node of path)
                nodes.set(node.id, node);
        else
            unknown.push({ id: row.sessionId, parent: row.parentSessionId, row });
    }
    return { nodes, unknown };
}
const noNavigation = { subscribe: () => () => { }, getSnapshot: () => null };
const nativeTextButtonStyle = { background: 'none', border: 0, padding: 0, font: 'inherit', textAlign: 'left', textUnderlineOffset: '2px', overflowWrap: 'anywhere' };
function SubagentRows(props) {
    const source = props.subagentNavigation ?? noNavigation;
    const navigation = (0, react_1.useSyncExternalStore)(source.subscribe, source.getSnapshot, source.getSnapshot);
    const [message, setMessage] = (0, react_1.useState)(null);
    const scope = identity(props.view);
    const [folds, setFolds] = (0, react_1.useState)(() => ({ scope, ids: new Set() }));
    const collapsed = folds.scope === scope ? folds.ids : new Set();
    const forest = topology(props.view, props.rows, props.catalog);
    const childrenByParent = new Map();
    for (const node of forest.nodes.values()) {
        const siblings = childrenByParent.get(node.parent) ?? [];
        siblings.push(node);
        childrenByParent.set(node.parent, siblings);
    }
    const render = (node, unknown = false) => {
        const catalogRow = props.catalog?.byId[node.id], name = title(node.id, catalogRow), label = name.text;
        const enabled = !unknown && navigation?.available(node.id, node.parent) === true;
        const children = childrenByParent.get(node.id) ?? [];
        const folded = collapsed.has(node.id);
        return (0, react_1.createElement)('article', { key: node.id, style: { minWidth: 0, overflowWrap: 'anywhere' } }, (0, react_1.createElement)('button', { type: 'button', disabled: !enabled, style: { ...nativeTextButtonStyle, color: enabled ? 'var(--dsw-alias-state-done-primary, #7460c8)' : 'var(--dsw-alias-label-secondary)', fontWeight: 600, cursor: enabled ? 'pointer' : 'default', textDecoration: enabled ? 'underline' : undefined },
            onClick: () => { if (!navigation?.open(node.id, node.parent, props.view))
                setMessage('原生侧栏暂不可用：会话、显示权限或地址已变化。'); } }, label), children.length === 0 ? null : (0, react_1.createElement)('button', { type: 'button', style: { ...nativeTextButtonStyle, color: 'var(--dsw-alias-label-secondary)', marginInlineStart: '12px', cursor: 'pointer' }, 'aria-expanded': !folded, 'aria-label': (folded ? '展开 ' : '折叠 ') + label + ' 的子代理',
            onClick: () => { const ids = new Set(collapsed); if (folded)
                ids.delete(node.id);
            else
                ids.add(node.id); setFolds({ scope, ids }); } }, folded ? '展开子代理' : '折叠子代理'), (0, react_1.createElement)('p', null, node.row?.activity === 'running' ? '在跑 · 来源：native-observed · ' + node.row.observed : '结构节点（不计入在跑）'), !enabled ? (0, react_1.createElement)('p', { role: 'status' }, unknown ? '父链未知、冲突或循环；不猜测归属，不打开错误会话。' : '原生子代理导航暂不可用，或真实地址尚未确认；保留 ID 供核对。') : null, (0, react_1.createElement)('details', null, (0, react_1.createElement)('summary', null, '技术详情'), (0, react_1.createElement)('p', null, '名称来源：' + name.source), node.row === undefined ? null : (0, react_1.createElement)('p', null, props.describeRow(node.row)), (0, react_1.createElement)('pre', { style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } }, JSON.stringify({
            ...(node.row ?? { sessionId: node.id, parentSessionId: node.parent, source: 'host-catalog' }),
            nativeLabel: catalogRow?.projectionValues?.subagent?.label ?? null, sessionTitle: catalogRow?.title ?? null, sessionDisplayTitle: catalogRow?.displayTitle ?? null,
        }, null, 2))), folded || children.length === 0 ? null : (0, react_1.createElement)('div', { style: { marginInlineStart: '12px', borderInlineStart: '1px solid var(--dsw-alias-border-default, currentColor)', paddingInlineStart: '8px' } }, children.map(child => render(child))));
    };
    return (0, react_1.createElement)('div', null, [...forest.nodes.values()].filter(node => node.parent === props.view.instance.ownerSessionId).map(node => render(node)), forest.unknown.length === 0 ? null : (0, react_1.createElement)('section', { 'aria-label': '父链未知的子代理' }, (0, react_1.createElement)('h4', null, '父链未知'), forest.unknown.map(node => render(node, true))), message === null ? null : (0, react_1.createElement)('p', { role: 'status' }, message));
}

},
"src/client-task-progress.ts":function(require,module,exports){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.taskHandle = taskHandle;
exports.taskGeneration = taskGeneration;
exports.taskMarkerLabel = taskMarkerLabel;
exports.readTaskMarker = readTaskMarker;
exports.countTaskMarkers = countTaskMarkers;
exports.workflowReferenceSummaryLine = workflowReferenceSummaryLine;
const react_1 = require("react");
function taskHandle(t, workflowId, localTicketId) {
    return t('组 ', 'Group ') + workflowId + t(' · 本地句柄 ', ' · Local handle ') + localTicketId;
}
function taskGeneration(t, generation) {
    return generation == null ? t('T 代次未知', 'T generation unknown') : t(`T 第 ${generation} 代`, `T generation ${generation}`);
}
const markerLabels = { 'not-started': '未开始', 'in-progress': '进行中', blocked: '阻塞', delivered: '已交付', unmarked: '未标记' };
const englishMarkerLabels = { 'not-started': 'Not started', 'in-progress': 'In progress', blocked: 'Blocked', delivered: 'Delivered', unmarked: 'Unmarked' };
function taskMarkerLabel(status, t = zh => zh) {
    return t(markerLabels[status], englishMarkerLabels[status]);
}
function object(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : null;
}
function text(value) {
    return typeof value === 'string' && value.trim().length > 0 && !value.includes('\0');
}
/** An absent marker is meaningful only after the caller proves current marker support. */
function readTaskMarker(value) {
    const reference = object(value);
    if (reference === null)
        return null;
    if (!Object.hasOwn(reference, 'progress'))
        return 'unmarked';
    const marker = object(reference.progress);
    const author = object(marker?.author);
    if (marker === null || author === null)
        return null;
    const { status, recordedAt } = marker;
    if (status !== 'not-started' && status !== 'in-progress' && status !== 'blocked' && status !== 'delivered')
        return null;
    if (typeof recordedAt !== 'number' || !Number.isSafeInteger(recordedAt) || recordedAt < 0 || !Number.isFinite(new Date(recordedAt).getTime()))
        return null;
    const { kind, principalId, sessionId } = author;
    if (!text(principalId) || !(kind === 'agent' && text(sessionId) || kind === 'user' && sessionId === null))
        return null;
    const provenance = { recordedAt, author: { kind, principalId, sessionId } };
    if (status !== 'blocked')
        return Object.hasOwn(marker, 'blocker') ? null : { ...provenance, status };
    const blocker = object(marker.blocker);
    if (blocker === null)
        return null;
    const { reason, owner, resumeWhen } = blocker;
    if (!text(reason) || !text(owner) || !text(resumeWhen) || reason.length > 256 || owner.length > 256 || resumeWhen.length > 256)
        return null;
    return { ...provenance, status, blocker: { reason, owner, resumeWhen } };
}
function countTaskMarkers(rows) {
    const counts = { 'not-started': 0, 'in-progress': 0, blocked: 0, delivered: 0, unmarked: 0 };
    for (const { value } of rows) {
        const marker = readTaskMarker(value);
        if (marker === null)
            return null;
        counts[marker === 'unmarked' ? marker : marker.status]++;
    }
    return counts;
}
function workflowReferenceSummaryLine(workflowId, referenceCount, legacyCount, counts) {
    const statuses = Object.keys(markerLabels);
    return (0, react_1.createElement)('div', { key: workflowId + ':references' }, workflowId + ' · 任务引用 ' + (referenceCount ?? '未知'), counts === undefined ? null : (0, react_1.createElement)('span', null, ' · 任务标记：', (0, react_1.createElement)('span', { role: 'group', 'aria-label': workflowId + ' 任务标记' }, counts === null ? '标记未知' : statuses.filter(status => counts[status] > 0).map(status => markerLabels[status] + ' ' + counts[status]).join(' · '))), legacyCount === '0' ? null : ' · 独立记录 ' + legacyCount);
}

},
"src/client-workflows.ts":function(require,module,exports){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.useAuthoringStatus = useAuthoringStatus;
exports.WorkflowSettingsPanel = WorkflowSettingsPanel;
const react_1 = require("react");
const client_delivery_settings_js_1 = require("./client-delivery-settings.js");
const client_settings_navigation_js_1 = require("./client-settings-navigation.js");
const read_wait_js_1 = require("./controls/read-wait.js");
const remote_contract_js_1 = require("./controls/remote-contract.js");
const types_js_1 = require("./workflows/types.js");
const versions_js_1 = require("./workflows/versions.js");
const border = '1px solid var(--dsw-alias-border-l2)';
const stack = { display: 'grid', gap: '12px', minWidth: 0 };
const row = { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px 12px', minWidth: 0 };
const box = { ...stack, padding: '14px 16px', border, borderRadius: 12, margin: 0 };
const control = { fontFamily: 'inherit', fontSize: 'inherit', lineHeight: 'inherit', color: 'var(--dsw-alias-label-primary)', background: 'var(--dsw-alias-bg-base)', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--dsw-alias-border-l2)', borderRadius: 8, minHeight: 36, padding: '6px 10px', maxWidth: '100%', minWidth: 0, boxSizing: 'border-box' };
const muted = { color: 'var(--dsw-alias-label-secondary)', fontSize: 13, margin: 0 };
const summary = { cursor: 'pointer', fontWeight: 600, padding: '6px 0' };
const action = (label, onClick, disabled = false, primary = false) => (0, react_1.createElement)('button', { type: 'button', disabled, style: { ...control, ...(primary ? { fontWeight: 600, borderColor: 'var(--dsw-alias-state-business-primary)', background: 'color-mix(in srgb, var(--dsw-alias-state-business-primary) 22%, var(--dsw-alias-bg-base))' } : {}), cursor: disabled ? 'default' : 'pointer', opacity: disabled ? .55 : 1 }, onClick }, label);
const hint = (text) => (0, react_1.createElement)('p', { style: muted }, text);
const problem = (text) => (0, react_1.createElement)('div', { role: 'alert', style: { borderLeft: '3px solid var(--dsw-alias-state-warn-label)', paddingLeft: 10, whiteSpace: 'pre-wrap' } }, text);
const segment = { ...stack, gap: '8px', borderTop: border, padding: '14px 0 0' };
const group = (title, ...children) => (0, react_1.createElement)('section', { 'aria-label': title, style: segment }, (0, react_1.createElement)('h4', { style: { margin: 0 } }, title), ...children);
const secondary = (title, caption, ...children) => (0, react_1.createElement)('details', { 'aria-label': title, style: { borderTop: border } }, (0, react_1.createElement)('summary', { style: summary }, title, (0, react_1.createElement)('span', { style: { ...muted, fontWeight: 400 } }, ' · ', caption)), (0, react_1.createElement)('div', { style: stack }, ...children));
const choose = (label, value, items, change, disabled = false) => (0, react_1.createElement)('label', { style: row }, label, (0, react_1.createElement)('select', { 'aria-label': label, value, disabled, style: control, onChange: (e) => change(e.target.value) }, items.map(([id, text]) => (0, react_1.createElement)('option', { key: id, value: id }, text))));
const empty = () => ({ primary: null, extras: [], winners: {} });
const location = (source, t) => [source.path, source.git ? 'Git: ' + source.git.branch : source.branch ? 'Git: ' + source.branch : t('工作目录', 'Working tree'), source.subdir, companionPolicy(!!source.hideCompanions, t)].filter(Boolean).join(' · ');
function companionPolicy(hide, t) {
    return hide ? t('中文伴生稿：排除配对稿', 'Chinese companions: exclude paired drafts') : t('中文伴生稿：保留配对稿', 'Chinese companions: keep paired drafts');
}
function companionChanges(versions, target, t) {
    const label = (hide) => hide ? t('排除配对稿', 'Exclude paired drafts') : t('保留配对稿', 'Keep paired drafts');
    const count = versions.filter(item => !!item.hideCompanions !== target).length;
    return (0, react_1.createElement)('div', { style: stack }, (0, react_1.createElement)('strong', { 'aria-live': 'polite' }, t(`共 ${versions.length} 个版本，实际修改 ${count} 个`, `${count} of ${versions.length} registered releases will change`)), (0, react_1.createElement)('ul', { 'aria-label': t('伴生稿策略变更清单', 'Companion policy changes'),
        style: { ...stack, maxHeight: '30vh', overflowY: 'auto', listStyle: 'none', padding: 0, margin: 0 } }, versions.map(item => {
        const current = !!item.hideCompanions;
        const changed = current !== target;
        return (0, react_1.createElement)('li', { key: item.id, style: { ...row, overflowWrap: 'anywhere', ...(changed ? {} : muted) } }, (0, react_1.createElement)('strong', null, item.subdir), (0, react_1.createElement)('span', null, changed ? `${label(current)} → ${label(target)}` : label(current)), (0, react_1.createElement)('span', null, changed ? t('将修改', 'Will change') : t('无需修改', 'No change')));
    })), hint(t('仅修改标为「将修改」的版本。引用这些版本的工作区和会话（包括固定版本的会话）将使用新策略，运行中的任务不会中途切换。后续版本继承此策略。', 'Only releases marked “Will change” are updated. Linked workspaces and sessions, including pinned sessions, use the new policy. Running tasks keep their snapshot. Future releases inherit this policy.')));
}
// Remote failures can arrive as wrapped strings or serialized { message } objects.
function companionFailure(message, t) {
    const match = /CompanionPolicy:([a-z]+):([A-Za-z0-9.-]*)/.exec(message);
    const legacy = /(v[0-9A-Za-z.-]+): (resolve active edits, holds or manual publication|pending changes)/.exec(message);
    const version = match?.[2] ?? legacy?.[1];
    const prefix = (0, versions_js_1.isVersion)(version) ? version + t('：', ': ') : '';
    const legacyCode = legacy?.[2] === 'pending changes' ? 'pending' : legacy && 'protected';
    const code = match?.[1] ?? legacyCode;
    switch (code) {
        case 'edit': return prefix + t('正在编辑。请先与编辑者确认，完成编辑并应用后再重试。', 'This release is being edited. Coordinate with the editor to finish and apply the edit, then retry.');
        case 'hold': return prefix + t('更新已暂停。请先核对暂停原因，确认可以发布并应用后再重试。', 'Updates are on hold. Review the hold and apply only when publication is approved, then retry.');
        case 'manual': return prefix + t('当前手动发布状态下无法安全调整策略。请先核对发布方式和已发布快照，再重试。', 'Manual publication prevents a safe change. Check the publication mode and published snapshot before retrying.');
        case 'pending': return prefix + t('存在未发布的变更。请先核对并处理这些变更，再重试。', 'There are unpublished changes. Review and resolve them before retrying.');
        case 'restore': return prefix + t('无法核对含译稿的已发布完整快照。请先确认该版本的已发布资源完整，再重试保留配对稿。', 'Cannot verify a complete published snapshot with translations. Check the published resources before retrying this change.');
        case 'invalid': return prefix
            ? prefix + t('执行资源校验失败。请取消后预览该版本，核对资源及正文引用。', 'Execution resources failed validation. Cancel and preview the release to check its resources and links.')
            : t('无法校验工作流。请取消后重新读取，核对所选版本。', 'Cannot validate this workflow. Cancel, reload and check the selected release.');
        case 'conflict': return prefix + t('发布状态已变更或目标策略存在不同的发布记录。请取消后重新读取，核对发布状态再重试。', 'Publication state changed or the target policy has a different publication record. Cancel, reload and check publication status before retrying.');
        case 'protected': return prefix + t('发布保护阻止了变更。请检查是否正在编辑、已暂停更新或使用手动发布。', 'Publication protection blocked this change. Check for an active edit, hold or manual publication.');
    }
    if (code === 'stale' || /Workflow settings changed|reload workflow settings/i.test(message)) {
        return prefix + t('工作流设置已变更。请取消后点「重新读取」，核对版本后再重试。', 'Workflow settings changed. Cancel and select Reload, then review the releases before retrying.');
    }
    return t('请取消后重新读取，核对策略是否已保存。', 'Cancel and reload to verify whether the policy was saved.');
}
function companionStats(info, t) {
    if (!info.companions)
        return hint(t('中文伴生稿：暂无统计，请重新预览来源。', 'Chinese companion counts unavailable. Preview the source again.'));
    const { paired, excluded } = info.companions;
    return hint(t(`中文伴生稿：检测到 ${paired} 个配对稿 · 排除 ${excluded} 个 · 保留 ${paired - excluded} 个`, `Chinese companions: ${paired} paired · ${excluded} excluded · ${paired - excluded} kept`));
}
function infoDetails(info) {
    return (0, react_1.createElement)('details', null, (0, react_1.createElement)('summary', { style: summary }, info.name, ' · ', info.skills.length, ' Skills'), info.sourceCommit && hint('Git: ' + info.sourceCommit), hint(info.revision), (0, react_1.createElement)('ul', { style: { maxHeight: '35vh', overflowY: 'auto', paddingLeft: 20 } }, info.skills.map(skill => (0, react_1.createElement)('li', { key: skill.name }, (0, react_1.createElement)('strong', null, skill.name), ' · ', skill.description))));
}
function releaseComparison(saved, source, preview, t) {
    const active = saved.sources.find(item => saved.library.sources.some(row => row.id === item.id && row.versioned && familyKey(row) === familyKey(source) && row.subdir !== source.subdir));
    if (!active)
        return null;
    const old = new Map(active.skills.map(skill => [skill.name, skill.description]));
    const next = new Map(preview.skills.map(skill => [skill.name, skill.description]));
    const added = [...next.keys()].filter(key => !old.has(key));
    const removed = [...old.keys()].filter(key => !next.has(key));
    const changed = [...old.keys()].filter(key => next.has(key) && old.get(key) !== next.get(key));
    return (0, react_1.createElement)('div', { style: stack }, hint(t('与已加载的工作区版本比较（只比较名称和描述，不含正文或资源）', 'Compared with the loaded workspace release (names and descriptions only, not instructions or resources)')), hint(t('新增：', 'Added: ') + (added.join(', ') || '—')), hint(t('移除：', 'Removed: ') + (removed.join(', ') || '—')), hint(t('描述变化：', 'Changed descriptions: ') + (changed.join(', ') || '—')));
}
function publicationControls(saved, target, t, send, confirming, confirm, limited) {
    const entries = Object.entries(saved.publications ?? {});
    if (!entries.length)
        return null;
    const states = { active: t('已生效', 'Active'), pending: t('有待应用的变更', 'Changes pending'),
        editing: t('编辑中，已暂停更新', 'Editing · updates paused'), held: t('已暂停，等待确认', 'Held for confirmation'), failed: t('校验失败', 'Validation failed') };
    const changes = entries.filter(([, item]) => item.state !== 'active').length;
    return secondary(t('来源更新', 'Source updates'), t(`${entries.length} 个来源 · ${changes} 个非生效状态`, `${entries.length} sources · ${changes} not active`), limited ? hint(t('这里只列出已有的编辑保护。要刷新工作区来源，请先清空目标会话。', 'Only existing edit protections are listed here. Clear the target session to refresh workspace sources.'))
        : hint(t('自动模式等待变更稳定；手动刷新会立即检查并应用未暂停的自动来源。手动模式需单独应用。运行中的任务保留原快照。', 'Automatic updates wait for changes to settle. Refresh sources can apply unpaused automatic sources immediately. Apply manual sources individually. Running tasks keep their snapshot.')), !target && hint(t('如要开始或接管编辑，请先在「已有会话的工作流」选择目标会话。', 'To begin or take over an edit, select a target session under Existing session workflows.')), ...entries.map(([sourceId, publication]) => {
        const source = sourceId === 'local' ? saved.effective.local ?? (saved.binding ?? saved.library.fallback).local
            : saved.library.sources.find(item => item.id === sourceId);
        const { state, mode, revision, error, editId, takeoverToken, startedAt, baseRevision } = publication;
        const editing = state === 'editing';
        const canTakeOver = editing && target && !editId && takeoverToken;
        const canHold = state !== 'held' && (!editing || takeoverToken || (target && editId));
        const pending = confirming?.sourceId === sourceId && confirming.target === target ? confirming.operation : undefined;
        const run = (operation) => {
            const command = { sourceId, operation };
            if (editing && (operation === 'takeover' || operation === 'hold' || operation === 'finish' || operation === 'cancel')) {
                if (editId && target && operation !== 'takeover')
                    command.editId = editId;
                else if (takeoverToken && (operation === 'hold' || operation === 'takeover'))
                    command.takeoverToken = takeoverToken;
                else
                    return;
            }
            send(command);
        };
        return (0, react_1.createElement)('div', { key: sourceId, style: { ...stack, borderTop: border, paddingTop: 12, overflowWrap: 'anywhere' } }, (0, react_1.createElement)('div', { style: row }, (0, react_1.createElement)('strong', null, source?.name ?? sourceId, ' · ', states[state]), choose(t('更新方式', 'Update mode'), mode, [['auto', t('自动', 'Automatic')], ['manual', t('手动', 'Manual')]], value => run(value === 'manual' ? 'manual' : 'auto'), editing)), source && hint(location(source, t)), hint(revision ? t('生效版本：', 'Active revision: ') + revision : t('暂无生效版本', 'No active revision')), editing && startedAt !== undefined && hint(t('开始编辑时间：', 'Edit started: ') + new Date(startedAt).toLocaleString()), editing && baseRevision && hint(t('编辑基准版本：', 'Base revision: ') + baseRevision), error && problem(error), (0, react_1.createElement)('div', { style: row }, action(t('检查状态', 'Check status'), () => run('status')), action(t('预览候选版本', 'Preview candidate'), () => run('preview')), !editing && action(t('校验并应用', 'Validate and apply'), () => run('apply'), false, true), !editing && target && action(t('开始编辑', 'Begin edit'), () => run('begin')), editing && target && editId && action(t('完成编辑并应用', 'Finish and apply'), () => run('finish'), false, true), editing && target && editId && action(t('取消编辑并保持暂停', 'Cancel edit and hold'), () => run('cancel')), canTakeOver && action(t('接管编辑', 'Take over edit'), () => confirm({ sourceId, target, operation: 'takeover' })), canHold && action(editing ? t('中断编辑', 'Interrupt edit') : t('暂停更新', 'Hold updates'), () => confirm({ sourceId, target, operation: 'hold' }))), pending === 'takeover' && canTakeOver && (0, react_1.createElement)('div', { style: row }, hint(t(`由会话 ${target} 接管编辑？原事务将失效，不会发布或还原磁盘文件。`, `Transfer this edit to session ${target}? The old transaction becomes invalid. Files are not published or reverted.`)), action(t('确认接管', 'Confirm takeover'), () => run('takeover')), action(t('返回', 'Back'), () => confirm())), pending === 'hold' && canHold && (0, react_1.createElement)('div', { style: row }, hint(t('这会中断该来源的编辑并暂停应用变更，不会还原磁盘文件。', 'This interrupts any edit for this source and holds updates. Files on disk are not reverted.')), action(t('确认暂停', 'Confirm hold'), () => run('hold')), action(t('返回', 'Back'), () => confirm())), saved.preview?.id === sourceId && group(t('候选版本（仅预览）', 'Candidate (preview only)'), companionStats(saved.preview, t), infoDetails(saved.preview)));
    }));
}
function companionFields(source, set, t) {
    return (0, react_1.createElement)('div', { style: stack }, (0, react_1.createElement)('label', { style: row }, (0, react_1.createElement)('input', { type: 'checkbox', checked: !!source.hideCompanions,
        onChange: (event) => set({ ...source, hideCompanions: event.target.checked })
    }), t('从执行资源中排除中文伴生稿（推荐）', 'Exclude Chinese companions from execution resources (recommended)')), hint(t('只排除同目录有对应原稿的 *.zh-CN.md。未配对文件保留，不删除原文件，不限制宿主访问。', 'Only *.zh-CN.md files paired with an original in the same folder are excluded. Unpaired files stay. Files and host access are unchanged.')), !source.hideCompanions && hint(t('配对稿将保留在执行资源中，不会注册为额外的 Skill。', 'Paired drafts remain available as resources, not additional Skills.')));
}
function sourceFields(source, set, t) {
    const input = (label, key) => (0, react_1.createElement)('label', { style: stack }, label, (0, react_1.createElement)('input', { style: control, 'aria-label': label, value: source[key] ?? '', onChange: (event) => {
            const value = event.target.value;
            const next = { ...source, [key]: value };
            if (key === 'subdir' && !value)
                delete next.subdir;
            set(next);
        } }));
    return (0, react_1.createElement)('div', { style: stack }, input(t('显示名称', 'Display name'), 'name'), input(t('Host 目录或仓库根路径', 'Host directory or repository root'), 'path'), choose(t('读取模式', 'Read mode'), source.branch === undefined ? 'disk' : 'git', [['disk', t('工作目录（含未提交修改）', 'Working tree (includes uncommitted changes)')], ['git', t('指定本地分支', 'Local branch')]], mode => {
        const next = { ...source };
        if (mode === 'git')
            next.branch = '';
        else
            delete next.branch;
        set(next);
    }), source.branch !== undefined ? input(t('本地分支（不会拉取远端）', 'Local branch (no remote fetch)'), 'branch') : null, input(t('子目录（可选）', 'Subdirectory (optional)'), 'subdir'), companionFields(source, set, t));
}
const libraryPageSize = 10;
const familyKey = (source) => JSON.stringify([source.path, source.git?.branch]);
const newestStable = (versions) => versions.find(item => !item.subdir.includes('-'));
const byRelease = (a, b) => (0, versions_js_1.compareVersions)(b.subdir, a.subdir);
const draftSource = () => ({ id: 'source-' + crypto.getRandomValues(new Uint32Array(4)).join('-'), name: '', path: '', versioned: true, hideCompanions: true });
const branchLabel = (source, t) => source.git ? 'Git · ' + source.git.branch : t('本地目录', 'Local directory');
function releaseFields(source, edit, t) {
    const input = (label, key) => (0, react_1.createElement)('label', { style: stack }, label, (0, react_1.createElement)('input', { style: control, 'aria-label': label, value: source[key] ?? '', onChange: (event) => edit({ ...source, [key]: event.target.value }) }));
    const mode = source.branch === undefined ? 'auto' : source.branch === '-' ? 'disk' : 'git';
    return (0, react_1.createElement)('div', { style: stack }, hint(t('输入工作流根目录、发行父目录或某个版本目录。只在本机读取，不拉取远端。', 'Enter the workflow root, release parent or a version directory. Local reads only; no remote fetch.')), input(t('工作流目录', 'Workflow directory'), 'path'), input(t('显示名称（可选）', 'Display name (optional)'), 'name'), choose(t('版本来源', 'Release source'), mode, [['auto', t('自动识别 Git', 'Detect Git')], ['git', t('指定本地分支', 'Local branch')], ['disk', t('仅本地目录', 'Local directory only')]], value => {
        const next = { ...source };
        if (value === 'auto')
            delete next.branch;
        else
            next.branch = value === 'disk' ? '-' : '';
        edit(next);
    }), mode === 'git' && input(t('发行分支', 'Release branch'), 'branch'));
}
// Following is attached to selected IDs, never to a detached version or another family.
function selectRelease(value, previous, id, follow) {
    const next = { ...value };
    if (previous !== id) {
        next.winners = {};
        if (previous && previous === value.primary)
            next.primary = id;
        else {
            next.extras = value.extras.filter(item => item !== previous);
            if (id)
                next.extras.splice(previous ? value.extras.indexOf(previous) : next.extras.length, 0, id);
        }
    }
    const ids = value.follow?.filter(item => item !== previous) ?? [];
    if (follow)
        ids.push(id);
    if (ids.length)
        next.follow = ids;
    else
        delete next.follow;
    return next;
}
// A prepared source or conflict resolution can only change its own slice of the opening revision.
function scopedSettings(scope, saved, draft) {
    const { library, binding } = saved;
    if (scope === 'workspace')
        return { library, binding: draft.binding };
    if (scope === 'global')
        return { library: { ...library, fallback: draft.library.fallback }, binding };
    return { library: { ...library, sources: draft.library.sources }, binding };
}
function disambiguate(rows) {
    const counts = new Map();
    for (const [, label] of rows)
        counts.set(label, (counts.get(label) ?? 0) + 1);
    const labels = new Map(), seen = new Set();
    for (const [id, label] of rows) {
        let text = label;
        if (counts.get(label) > 1) {
            text += ' · ' + (id.length > 12 ? id.slice(0, 4) + '…' + id.slice(-6) : id);
            if (seen.has(text))
                text = label + ' · ' + id;
        }
        seen.add(text);
        labels.set(id, text);
    }
    return labels;
}
// An exact Session status is not a workspace reservation. In particular a positive
// check must not survive an A → B → A switch, a reconnect or a replacement Host.
function useAuthoringStatus(remote, sessionId, epoch, targetRead) {
    const query = (0, react_1.useMemo)(() => ({ sessionId, remote }), [sessionId, remote, epoch, targetRead]);
    const [answer, setAnswer] = (0, react_1.useState)();
    (0, react_1.useEffect)(() => {
        if (!query.sessionId || typeof query.remote.authoringSession !== 'function')
            return;
        const lifetime = new AbortController();
        // Workspace registration can lag the first dock render. Retry only an
        // unconfirmed read; never poll a verified seat or replay a write.
        const delays = [500, 2_000];
        let retry;
        async function check(attempt) {
            const signal = AbortSignal.any([lifetime.signal, AbortSignal.timeout(10_000)]);
            try {
                const result = await (0, read_wait_js_1.waitForAbort)(signal, () => query.remote.authoringSession({ action: 'status', sessionId: query.sessionId }));
                if (!signal.aborted && result.ok === true && typeof result.value?.active === 'boolean') {
                    setAnswer({ query, active: result.value.active });
                    return;
                }
            }
            catch { /* Unverified means no badge. */ }
            if (!lifetime.signal.aborted && attempt < delays.length)
                retry = setTimeout(() => void check(attempt + 1), delays[attempt]);
        }
        void check(0);
        return () => { lifetime.abort(); clearTimeout(retry); };
    }, [query]);
    return answer?.query === query ? answer.active : undefined;
}
function AuthoringDesignation({ remote, workspace, label, t }) {
    const { workspaceId } = workspace;
    const [state, setState] = (0, react_1.useState)('checking');
    const active = (0, react_1.useRef)(null);
    // A lost acknowledgement is not permission to replay. Only a new read can
    // restore the buttons; retain neither a stale reservation nor the last ID.
    async function send(request) {
        if (active.current)
            return;
        const lifetime = new AbortController();
        active.current = lifetime;
        setState(request.action === 'read' ? 'checking' : 'saving');
        try {
            const signal = AbortSignal.any([lifetime.signal, AbortSignal.timeout(10_000)]);
            const result = await (0, read_wait_js_1.waitForAbort)(signal, () => remote.authoringSession(request));
            if (result.ok !== true)
                throw result.error;
            const view = (0, remote_contract_js_1.parseAuthoringView)(result.value);
            if (view.active !== undefined || request.action !== 'read' && view.revision <= request.revision)
                throw new Error('Unconfirmed workspace designation');
            if (!lifetime.signal.aborted)
                setState({ view });
        }
        catch (error) {
            if (lifetime.signal.aborted)
                return;
            // DSH wraps ordinary Host errors as gateway/internal and preserves only the message.
            const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
            const message = error && typeof error === 'object' && 'message' in error ? error.message : undefined;
            if (code === 'revision-conflict' || message === 'authoring selection changed' || message === 'reread the current authoring selection')
                setState('changed');
            else if (code === 'feature-disabled' || message === 'enable Workflows in this workspace before arming')
                setState('disabled');
            else
                setState('failed');
        }
        finally {
            if (active.current === lifetime)
                active.current = null;
        }
    }
    (0, react_1.useLayoutEffect)(() => {
        void send({ action: 'read', workspaceId });
        return () => { active.current?.abort(); active.current = null; };
    }, [remote, workspaceId]);
    const view = typeof state === 'object' ? state.view : null;
    const busy = state === 'checking' || state === 'saving';
    const last = view?.lastSessionId;
    const title = last && workspace.sessionTitles && Object.hasOwn(workspace.sessionTitles, last) ? workspace.sessionTitles[last] : undefined;
    const button = (label, request) => (0, react_1.createElement)('button', { type: 'button', style: { ...control, cursor: busy ? 'default' : 'pointer' },
        disabled: busy, 'data-authoring-action': request.action, onClick: () => send(request) }, label);
    function status() {
        if (busy)
            return (0, react_1.createElement)('progress', { 'aria-label': state === 'saving' ? t('正在保存指定', 'Saving designation') : t('正在核对指定', 'Checking designation') });
        if (state === 'changed')
            return t('指定状态已变更，请重新核对。', 'The designation changed. Check again.');
        if (state === 'disabled')
            return t('创作会话不可用，请检查本工作区插件总开关后重新核对。', 'Authoring is unavailable. Check the workspace plugin switch, then check again.');
        if (!view)
            return t('结果待核。请检查连接和权限，重新核对指定状态。', 'Result unconfirmed. Check your connection and access, then check the designation again.');
        if (view.uncertain)
            return (0, react_1.createElement)('strong', null, t('无法核实新建顺序；本次指定暂停。请核对后取消，再重新指定。', 'Creation order could not be verified. This designation is paused. Check the sessions, cancel, then designate again.'));
        return (0, react_1.createElement)('strong', null, view.pending
            ? t('等待下一个新顶级会话（仅一次）', 'Waiting for the next new top-level session (once)')
            : t('未指定 · 后续新会话为普通模式', 'Not designated · New sessions will start normally'));
    }
    return (0, react_1.createElement)('div', { style: { ...stack, gap: 8 } }, (0, react_1.createElement)('div', { role: 'status' }, (0, react_1.createElement)('bdi', null, label), ' · ', status(), last && (0, react_1.createElement)('div', { 'data-authoring-last': '' }, t('上一次已确认的创作会话：', 'Last confirmed authoring session: '), title && (0, react_1.createElement)('bdi', null, title, ' · '), (0, react_1.createElement)('bdi', null, last))), (0, react_1.createElement)('div', { style: row }, view && (view.pending ? button(t('取消指定', 'Cancel designation'), { action: 'cancel', workspaceId, revision: view.revision })
        : button(t('下一个新顶级会话用于创作（仅一次）', 'Use the next new top-level session for authoring (once)'), { action: 'arm', workspaceId, revision: view.revision })), button(t('核对指定状态', 'Check designation'), { action: 'read', workspaceId })));
}
function WorkflowSettingsPanel({ workspaces, remote, locale, visible, deliveryGeneration }) {
    (0, react_1.useSyncExternalStore)(fn => locale?.subscribe(fn) ?? (() => { }), () => locale?.getSnapshot().active);
    const t = (zh, en) => locale?.resolveText({ zh, en }) ?? zh;
    const [id, select] = (0, react_1.useState)('');
    const workspace = workspaces.find(item => item.workspaceId === id) ?? workspaces.find(item => item.verified) ?? workspaces[0];
    return (0, react_1.createElement)('section', { 'data-workflow-editor': '', 'aria-label': t('工作流与 Skills', 'Workflows & Skills') }, workspace ? (0, react_1.createElement)(Editor, { key: workspace.workspaceId, workspace, workspaces, select, remote, visible, deliveryGeneration, t }) : hint(t('需要可用的工作区。', 'A workspace is required.')));
}
function Editor({ workspace, workspaces, remote, visible: panelVisible, deliveryGeneration, select, t }) {
    const [saved, setSaved] = (0, react_1.useState)();
    const [draft, setDraft] = (0, react_1.useState)();
    const [preview, setPreview] = (0, react_1.useState)();
    const [scope, setScope] = (0, react_1.useState)('workspace');
    const [destination, setDestination] = (0, react_1.useState)();
    const [choosing, setChoosing] = (0, react_1.useState)(false);
    const [session, setSession] = (0, react_1.useState)('');
    const [targetRead, setTargetRead] = (0, react_1.useState)();
    const [filter, setFilter] = (0, react_1.useState)('');
    const [limit, setLimit] = (0, react_1.useState)(libraryPageSize);
    const [editing, setEditing] = (0, react_1.useState)();
    const [policyDraft, setPolicyDraft] = (0, react_1.useState)();
    const [inspection, setInspection] = (0, react_1.useState)();
    const [candidate, setCandidate] = (0, react_1.useState)('');
    const [sessionVersion, setSessionVersion] = (0, react_1.useState)('');
    const [sample, setSample] = (0, react_1.useState)();
    const [confirming, confirm] = (0, react_1.useState)();
    const [remove, setRemove] = (0, react_1.useState)();
    const [pending, setPending] = (0, react_1.useState)(false);
    const [error, setError] = (0, react_1.useState)('');
    const [notice, setNotice] = (0, react_1.useState)('');
    const serial = (0, react_1.useRef)(0);
    const { workspaceId } = workspace;
    const target = workspace.sessionIds?.includes(session) ? session : '';
    const update = (value) => { confirm(undefined); setDraft(value); setPreview(undefined); setChoosing(false); setError(''); setNotice(''); setRemove(undefined); };
    const edit = (source) => {
        serial.current++;
        setPending(false);
        setInspection(undefined);
        setCandidate('');
        setPolicyDraft(undefined);
        setEditing(source);
        setSample(undefined);
        setError('');
        setNotice('');
        setRemove(undefined);
    };
    // Opening revisions belong to the saved draft. Neither preview nor a failed CAS advances them.
    async function request(action, options = {}) {
        const generation = ++serial.current;
        const sessionId = options.target ?? target;
        const { source } = options;
        const input = { workspaceId, action, ...(sessionId ? { sessionId } : {}) };
        if ((action === 'inspect' || action === 'subscribe') && source) {
            input.source = source;
            if (action === 'inspect') {
                setInspection(undefined);
                setSample(undefined);
                setCandidate('');
            }
            else if (inspection && saved) {
                input.inspection = inspection;
                input.revision = saved.revision;
            }
        }
        if (action === 'preview' || action === 'save') {
            input.scope = scope;
            if (source)
                input.source = source;
            else if (draft && saved)
                input.settings = scopedSettings(scope, saved, options.sources ? { ...draft, library: { ...draft.library, sources: options.sources } } : draft);
        }
        if (action === 'companions' && saved && policyDraft) {
            input.sourceId = policyDraft.id;
            input.hideCompanions = !!policyDraft.hideCompanions;
            input.revision = saved.revision;
        }
        if (action === 'publication' && saved)
            Object.assign(input, options.publication, { revision: saved.revision });
        if (action === 'authoring' && saved) {
            input.revision = saved.revision;
            input.enabled = !saved.authoringEnabled;
        }
        confirm(undefined);
        if (action === 'save' && saved)
            input.revision = saved.revision;
        if (action === 'switch' && saved) {
            input.revision = saved.revision;
            if (options.mode)
                input.mode = options.mode;
            if (options.versionId)
                input.versionId = options.versionId;
        }
        if (saved?.preview) {
            const { preview: _, ...withoutCandidate } = saved;
            setSaved(withoutCandidate);
        }
        // Keep the draft on a failed reload, but not its proof of Session access.
        if (action === 'read' || action === 'refresh')
            setTargetRead(undefined);
        setPending(true);
        setError('');
        setNotice('');
        setRemove(undefined);
        if (action === 'preview') {
            if (source)
                setSample(undefined);
            else {
                setPreview(undefined);
                setChoosing(false);
            }
        }
        try {
            const result = await remote.workflows(input);
            if (generation !== serial.current)
                return;
            if (!result.ok)
                throw result.error;
            const view = result.value;
            if (action === 'inspect') {
                if (!view.inspection)
                    throw new Error(view.errors.join(' · ') || t('未识别发行目录。', 'No release directory identified.'));
                setInspection(view.inspection);
                setCandidate((newestStable([...view.inspection.releases].sort(byRelease)) ?? view.inspection.releases[0])?.id ?? '');
                return;
            }
            if (action === 'preview') {
                if (source) {
                    if (!view.preview)
                        throw new Error(view.errors.join(' · ') || t('无法预览来源', 'Source preview unavailable'));
                    if (source.versioned && (view.errors.length || view.preview.id !== source.id))
                        throw new Error(view.errors.join(' · ') || t('版本预览不匹配，请重试。', 'Release preview mismatch. Try again.'));
                    setSample(view.preview);
                }
                else
                    setPreview(view);
            }
            else {
                setSaved(view);
                update({ library: view.library, binding: view.binding });
                setSession(sessionId);
                if (action === 'read' || action === 'refresh')
                    setTargetRead(generation);
                setSessionVersion('');
                if (action === 'subscribe' || action === 'companions' || options.sources)
                    edit();
                if (action === 'publication' && options.publication?.operation === 'preview' && !view.preview && !view.errors.length)
                    setError(t('无法预览来源', 'Source preview unavailable'));
                if (action === 'authoring')
                    setNotice(t('已保存本工作区的创作助手设置。', 'Authoring assistant setting saved for this workspace.'));
                else if (action === 'companions')
                    setNotice(t('已保存整个工作流的伴生稿策略。', 'Companion policy saved for the whole workflow.'));
                else if (action === 'subscribe')
                    setNotice(t('工作流已登记。请在工作区配置或全局默认中选择。', 'Workflow registered. Choose it in Workspace settings or Global default.'));
                else if (action === 'refresh' && limited && !view.errors.length)
                    setNotice(t('已核对编辑保护，未刷新来源。', 'Edit protection checked. Sources were not refreshed.'));
                else if (action === 'save' || (action !== 'publication' && action !== 'read' && !view.errors.length))
                    setNotice(action === 'save' ? t('工作流设置已保存。', 'Workflow settings saved.') : action === 'switch' ? t('已更新会话绑定。', 'Session binding updated.') : t('已刷新。', 'Refreshed.'));
                if (options.next)
                    move(options.next);
            }
        }
        catch (reason) {
            const message = reason && typeof reason === 'object' && 'message' in reason && typeof reason.message === 'string'
                ? reason.message : String(reason);
            const prefix = action === 'companions' ? t('未确认伴生稿策略变更。', 'Policy change not confirmed. ') :
                action === 'subscribe' ? t('未确认导入，请重新识别并核对。', 'Import not confirmed. Inspect again. ') : action === 'save' ? t('未确认保存，草稿已保留。', 'Save not confirmed. Draft retained. ') :
                    action === 'authoring' ? t('未确认保存创作助手设置，请重新读取核对。', 'Authoring setting not confirmed. Reload to verify. ') : '';
            if (generation === serial.current)
                setError(prefix + (action === 'companions' ? companionFailure(message, t) : message));
        }
        finally {
            if (generation === serial.current)
                setPending(false);
        }
    }
    (0, react_1.useEffect)(() => { edit(); void request('read'); return () => { serial.current++; }; }, [remote, workspaceId]);
    const dirty = !!draft && !!saved && (saved.library !== draft.library || saved.binding !== draft.binding);
    const unsaved = dirty || !!editing || !!policyDraft;
    const lock = unsaved || !!remove;
    const scopes = { library: t('工作流库', 'Workflow library'), global: t('全局默认', 'Global default'), workspace: t('工作区配置', 'Workspace settings') };
    const title = (0, client_settings_navigation_js_1.workspaceTitles)(workspaces);
    const labels = new Map(workspaces.map(item => [item.workspaceId, title(item)]));
    const sessions = disambiguate((workspace.sessionIds ?? []).map(id => [id, workspace.sessionTitles && Object.hasOwn(workspace.sessionTitles, id) ? workspace.sessionTitles[id]?.trim() || id : id]));
    const global = scope === 'global';
    const { online, epoch } = (0, client_delivery_settings_js_1.useSettingsConnection)(deliveryGeneration);
    const showDesignation = panelVisible && scope === 'workspace' && !destination;
    // A read for an isolated target can omit the effective selection while still
    // returning the saved workspace binding. Never infer its mode from that omission.
    const emptyTarget = !!target && saved?.canSwitch === false && !saved.session && saved.effective.primary === null && typeof remote.authoringSession === 'function';
    const checkTarget = showDesignation && online && workspace.verified && emptyTarget && targetRead !== undefined;
    const targetMode = useAuthoringStatus(remote, checkTarget ? target : '', epoch, targetRead);
    const limited = emptyTarget && targetMode !== false;
    const selection = limited && saved ? saved.binding ?? saved.library.fallback : saved?.effective;
    function move(next) {
        confirm(undefined);
        setDestination(undefined);
        setScope(next.scope);
        setPreview(undefined);
        setChoosing(false);
        if (next.id)
            select(next.id);
    }
    function navigate(next) {
        if (lock)
            setDestination(next);
        else {
            setError('');
            setNotice('');
            move(next);
        }
    }
    const heading = (status) => (0, react_1.createElement)('div', { style: { ...stack, gap: '8px' } }, (0, react_1.createElement)('div', { role: 'group', 'aria-label': t('配置范围', 'Configuration scope'), 'data-workflow-scopes': '', onKeyDown: client_settings_navigation_js_1.moveInNavigation }, ['workspace', 'library', 'global'].map(key => (0, react_1.createElement)('button', { key, type: 'button', 'aria-pressed': key === scope,
        disabled: !saved || pending || !!destination, onClick: () => { if (scope !== key)
            navigate({ scope: key }); } }, scopes[key]))), scope === 'workspace' && choose(t('目标工作区', 'Workspace'), workspaceId, workspaces.map(item => [item.workspaceId, labels.get(item.workspaceId) + (item.verified ? '' : t('（未核验）', ' (unverified)'))]), id => navigate({ scope, id }), !!destination), (0, react_1.createElement)('div', { style: { ...row, justifyContent: 'space-between' } }, (0, react_1.createElement)('details', null, (0, react_1.createElement)('summary', { style: summary }, t('核验工作区：', 'Verification workspace: '), labels.get(workspaceId), workspace.verified ? t(' · 已核验', ' · Verified') : t(' · 未核验', ' · Unverified')), hint(workspaceId), target && hint(t('用于检查宿主同名项的会话：', 'Session for host name checks: ') + target)), saved && !lock && action(t('重新读取', 'Reload'), () => request('read'))), status, showDesignation && (0, react_1.createElement)('section', { 'data-workflow-authoring-session': '', 'aria-label': t('工作流创作会话', 'Workflow authoring session'), style: segment }, (0, react_1.createElement)('h4', null, t('工作流创作会话', 'Workflow authoring session')), hint(t('新顶级会话创建即用完这次指定。它及其子代理不加载主工作流和附加包。已有会话、分叉和子代理不消耗指定。', 'The designation is used at creation. That session and its subagents skip the primary workflow and extra packs. Existing sessions, forks and subagents do not consume it.')), hint(t('指定立即保存，不改绑定，无需另启创作助手。「新建」可能复用空白旧会话。若输入框上方没有创作标记，请先回此处核对。', 'Saves immediately without changing bindings or requiring the assistant switch. New session may reuse a blank session. If there is no authoring label above the input, check here first.')), !workspace.verified ? hint(t('请先选择已核验的工作区。', 'Choose a verified workspace first.'))
        : !online ? problem(t('连接已断开，重连后请核对指定状态。', 'Disconnected. Check the designation after reconnecting.'))
            : typeof remote.authoringSession !== 'function' ? hint(t('当前宿主不支持创作会话。', 'This host does not support authoring sessions.'))
                : (0, react_1.createElement)(AuthoringDesignation, { key: epoch, remote, workspace, label: labels.get(workspaceId), t })));
    const feedback = () => (0, react_1.createElement)('div', { role: 'status', 'data-workflow-feedback': '' }, pending ? (0, react_1.createElement)('progress', { 'aria-label': t('处理中', 'Working') }) : error ? problem(error) : notice);
    if (!draft || !saved)
        return (0, react_1.createElement)('fieldset', { style: { ...stack, border: 0, padding: 0, margin: 0 } }, heading(), feedback(), action(t('重新读取', 'Retry'), () => request('read'), pending));
    const { library, binding } = draft;
    const primary = binding ?? library.fallback;
    const builtIn = t('内置', 'Built-in');
    const options = [['matt', 'Matt Pocock · ' + builtIn]];
    if (!library.sources.some(source => source.id === types_js_1.SUPERPOWERS_ID))
        options.push([types_js_1.SUPERPOWERS_ID, 'Superpowers · ' + builtIn]);
    const families = new Map();
    const sources = new Map(library.sources.map(source => [source.id, source]));
    for (const source of library.sources) {
        if (!source.versioned) {
            options.push([source.id, source.name + ' · ' + source.id]);
            continue;
        }
        const key = familyKey(source);
        const versions = families.get(key) ?? [];
        versions.push(source);
        families.set(key, versions);
    }
    const ordinary = options.slice();
    const modeName = (source) => source.name + ' · ' + branchLabel(source, t);
    const titleCounts = new Map();
    for (const group of families.values()) {
        const title = modeName(group[0]);
        titleCounts.set(title, (titleCounts.get(title) ?? 0) + 1);
    }
    const familyTitle = (source) => modeName(source) + ((titleCounts.get(modeName(source)) ?? 0) > 1 ? ' · ' + source.path : '');
    for (const versions of families.values()) {
        versions.sort(byRelease);
        const preferred = newestStable(versions) ?? versions[0];
        options.push([preferred.id, familyTitle(preferred)]);
    }
    const familyOf = (id) => {
        const source = id ? sources.get(id) : undefined;
        return source?.versioned ? families.get(familyKey(source)) : undefined;
    };
    const name = (id) => {
        const source = sources.get(id);
        return source?.versioned ? familyTitle(source) + ' · ' + source.subdir : ordinary.find(([key]) => key === id)?.[1] ?? id;
    };
    const describe = (value) => !value.primary ? t('关闭', 'Off') : [value.primary === 'local' && value.local ? location(value.local, t) : name(value.primary), ...value.extras.map(name)].join(' + ');
    const setBinding = (global, value) => update(global ? { ...draft, library: { ...library, fallback: value } } : { ...draft, binding: value });
    const changeSources = (sources) => request('save', { sources });
    const existing = library.sources.some(source => source.id === editing?.id);
    const accept = (source) => {
        changeSources(existing ? library.sources.map(item => item.id === source.id ? source : item) : [...library.sources, source]);
    };
    function bindingFields(global, value) {
        const label = global ? t('全局默认', 'Global default') : t('主工作流', 'Primary workflow');
        const choices = [['', t('关闭', 'Off')], ...options];
        if (!global)
            choices.push(['local', t('直接绑定目录', 'Bind a directory')]);
        const change = (next) => setBinding(global, next);
        const active = familyOf(value.primary);
        const stable = active && newestStable(active);
        const following = !!value.primary && !!value.follow?.includes(value.primary);
        const followLabel = t('跟随最新稳定版', 'Follow latest stable');
        const pinLabel = t('固定指定版本', 'Pin a release');
        const selected = (stable ?? active?.[0])?.id ?? value.primary ?? '';
        const adopted = following && !global && !dirty && familyOf(saved?.effective.primary ?? null) === active
            ? saved?.effective.primary : undefined;
        return (0, react_1.createElement)('div', { style: stack }, choose(label, selected, choices, id => {
            if (!id)
                return change(empty());
            const family = familyOf(id);
            const extras = value.extras.filter(item => item !== id && (!family || familyOf(item)?.[0]?.path !== family[0].path));
            const follow = value.follow?.filter(item => extras.includes(item)) ?? [];
            if (family && newestStable(family))
                follow.push(id);
            change({ primary: id, extras, winners: {}, ...(follow.length ? { follow } : {}),
                ...(id === 'local' ? { local: { id, name: workspace.label, path: '', hideCompanions: true } } : {}) });
        }), active && value.primary && (0, react_1.createElement)('div', { style: box }, hint((following ? t('跟随基线：', 'Following from: ') : t('已选版本：', 'Selected release: ')) + sources.get(value.primary)?.subdir + (adopted ? t(' · 当前采用：', ' · Currently using: ') + sources.get(adopted)?.subdir : '') + (stable ? t(' · 最新稳定版：', ' · Latest stable release: ') + stable.subdir : t(' · 仅预发布版', ' · Prereleases only'))), stable && choose(t('版本策略', 'Version policy'), following ? 'follow' : 'pin', [['follow', followLabel], ['pin', pinLabel]], mode => change(selectRelease(value, value.primary, mode === 'follow' ? stable.id : adopted ?? value.primary, mode === 'follow'))), !following && choose(t('固定版本', 'Pinned release'), value.primary, active.map(source => [source.id, source.subdir]), id => change(selectRelease(value, value.primary, id, false))), !following && stable && stable.id !== value.primary && action(t('选择最新稳定版', 'Select latest stable'), () => change(selectRelease(value, value.primary, stable.id, false)))), value.local && value.primary === 'local' ? (0, react_1.createElement)('div', { style: stack }, hint(t('使用 Host 绝对路径或相对于本工作区的路径。不会登记到全局库。', 'Use a Host absolute path or a path relative to this workspace. Not added to the library.')), sourceFields(value.local, local => change({ ...value, local }), t)) : null, value.primary && options.some(([id]) => id !== value.primary) ? (0, react_1.createElement)('fieldset', { style: box }, (0, react_1.createElement)('legend', null, t('附加包 · 仅补充 Skills', 'Additional packs · Skills only')), ordinary.filter(([id]) => id !== value.primary).map(([id, title]) => (0, react_1.createElement)('label', { key: id, style: row }, (0, react_1.createElement)('input', { type: 'checkbox', checked: value.extras.includes(id), onChange: (event) => change({ ...value, winners: {},
                extras: event.target.checked ? [...value.extras, id] : value.extras.filter(item => item !== id) }) }), title)), [...families].map(([key, versions]) => {
            const first = versions[0];
            if (active?.[0]?.path === first.path)
                return null;
            const pack = versions.find(source => value.extras.includes(source.id))?.id ?? '';
            const latest = newestStable(versions);
            const policy = latest && pack && value.follow?.includes(pack) ? 'follow' : pack && 'pin:' + pack;
            const options = [['', t('不启用', 'Off')]];
            if (latest)
                options.push(['follow', followLabel + ' · ' + latest.subdir]);
            for (const item of versions)
                options.push(['pin:' + item.id, t('固定 ', 'Pin ') + item.subdir]);
            return (0, react_1.createElement)('div', { key }, choose(t('附加包版本：', 'Additional pack version: ') + familyTitle(first), policy, options, id => {
                change(selectRelease(value, pack, id === 'follow' ? latest.id : id.slice(4), id === 'follow'));
            }, !pack && value.extras.some(id => familyOf(id)?.[0]?.path === first.path)));
        })) : null);
    }
    const visible = new Set(workspaces.filter(item => item.verified).map(item => item.workspaceId));
    const inherited = (saved.inheritingWorkspaceIds ?? []).filter(id => visible.has(id));
    const showNames = (ids) => ids.map(id => labels.get(id)).join(' · ') || '—';
    const inheritedText = t('可核验的继承工作区', 'Verified inheriting workspaces') + (saved.inheritingWorkspaceIds ? ` (${inherited.length}): ${showNames(inherited)}` : t('：未知', ': unknown'));
    const sessionNames = new Map();
    for (const item of workspaces)
        if (item.verified)
            for (const id of item.sessionIds ?? []) {
                const title = item.sessionTitles && Object.hasOwn(item.sessionTitles, id) ? item.sessionTitles[id]?.trim() : '';
                sessionNames.set(id, labels.get(item.workspaceId) + ' / ' + (title || id));
            }
    const inspect = (source) => {
        edit(source);
        const parts = source.path.trim().split(/[\\/]/).filter(Boolean);
        if (/^v\d+\./.test(parts.at(-1) ?? ''))
            parts.pop();
        if (parts.at(-1) === 'releases')
            parts.pop();
        const { versioned: _, ...input } = source;
        void request('inspect', { source: { ...input, name: source.name.trim() || parts.at(-1) || 'Workflow', path: source.path.trim() } });
    };
    const removeControls = (items, key, blocked) => {
        const ids = new Set(items.map(item => item.id));
        return remove === key ? (0, react_1.createElement)('div', { style: stack }, problem(blocked || !saved.usage ? t('仍有绑定引用或无法核验。请先检查默认、工作区和已有会话绑定。', 'Still in use or unverified. Check default, workspace and session bindings first.') :
            items[0]?.versioned ? t('仅从库移除，不删除发行目录。', 'Remove from the library only. Release files are kept.') :
                t('将停用引用它的会话绑定，不删除用户目录。', 'Affected session bindings will be disabled. Files are kept.')), (0, react_1.createElement)('div', { style: row }, action(t('确认移除', 'Confirm removal'), () => changeSources(library.sources.filter(source => !ids.has(source.id))), blocked || !saved.usage), action(t('取消', 'Cancel'), () => setRemove(undefined)))) :
            (0, react_1.createElement)('details', null, (0, react_1.createElement)('summary', { style: { ...summary, ...muted } }, t('更多操作', 'More actions')), action(items[0]?.git ? t('移除整个订阅', 'Remove subscription') : t('移除', 'Remove'), () => setRemove(key), lock));
    };
    const used = (id) => saved.usage && Object.hasOwn(saved.usage, id) ? saved.usage[id] ?? [] : [];
    const inBinding = (id, value) => value?.primary === id || !!value?.extras.includes(id);
    const libraryRow = ([id, title]) => {
        const item = library.sources.find(source => source.id === id);
        const info = saved.sources.find(source => source.id === id);
        const usage = used(id);
        const direct = usage.filter(key => key.startsWith('workspace:')).map(key => key.slice(10));
        const owners = usage.filter(key => key.startsWith('session:')).map(key => key.slice(8));
        const viaDefault = library.fallback.primary === id || library.fallback.extras.includes(id);
        const sessionReference = item?.versioned && !!owners.length;
        const referenced = viaDefault || binding?.primary === id || binding?.extras.includes(id) || !!direct.length || sessionReference;
        const impact = (0, react_1.createElement)('div', { style: stack }, viaDefault && hint(t('用于全局默认 · ', 'Global default · ') + inheritedText), direct.some(id => visible.has(id)) && hint(t('工作区直接引用：', 'Direct workspace references: ') + showNames(direct.filter(id => visible.has(id)))), owners.some(id => sessionNames.has(id)) && hint(t('已有会话引用：', 'Existing session references: ') + owners.map(id => sessionNames.get(id)).filter(Boolean).join(' · ')), (!saved.usage || direct.some(id => !visible.has(id)) || owners.some(id => !sessionNames.has(id))) && hint(t('部分关联无法核验，未显示标识。', 'Some bindings could not be verified. Identifiers are hidden.')));
        return (0, react_1.createElement)('div', { key: id, style: { ...stack, borderTop: border, paddingTop: 10 } }, (0, react_1.createElement)('div', { style: row }, (0, react_1.createElement)('strong', null, title), item?.versioned ? action(t('预览版本', 'Preview release'), () => { edit(item); void request('preview', { source: item }); }, lock) :
            item && action(t('预览 / 编辑', 'Preview / edit'), () => edit(item), lock)), item?.versioned && hint(companionPolicy(!!item.hideCompanions, t)), item && !item.versioned && hint(t('本地 · ', 'Local · ') + location(item, t)), !item && hint(t('双语资料（相对插件目录）：', 'Bilingual reference (relative to the plugin directory): ')
            + (id === types_js_1.SUPERPOWERS_ID ? 'bilingual/superpowers/' : 'bilingual/mattpocock/')
            + t('。中文译稿不进入执行快照。', '. Chinese translations are excluded from execution snapshots.')), info && item && companionStats(info, t), info && infoDetails(info), impact, item && !item.git && removeControls([item], id, !!referenced));
    };
    // Limit the presentation only. Binding choices, impact checks and mutations always use the whole catalog.
    const needle = filter.trim().toLowerCase();
    const matches = (value) => value.toLowerCase().includes(needle);
    const matchingFamilies = [...families].filter(([, versions]) => !needle || versions.some(source => matches(source.name) || matches(source.path)
        || matches(source.git?.branch ?? '') || matches(source.subdir ?? '')));
    const matchingOrdinary = ordinary.filter(([id, title]) => !needle || matches(title) || matches(sources.get(id)?.path ?? ''));
    const matchCount = matchingFamilies.length + matchingOrdinary.length;
    const libraryRows = [];
    for (const [key, versions] of matchingFamilies.slice(0, limit)) {
        const first = versions[0];
        const stable = newestStable(versions);
        const direct = [...new Set(versions.flatMap(item => used(item.id)).filter(key => key.startsWith('workspace:')).map(key => key.slice(10)).filter(id => visible.has(id)))];
        const blocked = versions.some(item => inBinding(item.id, binding) || inBinding(item.id, library.fallback) || used(item.id).length);
        const mixed = versions.some(item => !!item.hideCompanions !== !!first.hideCompanions);
        const changing = policyDraft?.id === first.id;
        const check = (branch) => inspect({ ...draftSource(), name: first.name, path: first.path,
            ...(branch ? { branch, hideCompanions: !!first.hideCompanions } : {}) });
        libraryRows.push((0, react_1.createElement)('section', { key, style: box, 'aria-label': first.name + ' · ' + branchLabel(first, t) + ' · ' + first.path }, (0, react_1.createElement)('div', { style: row }, (0, react_1.createElement)('strong', null, first.name), hint(branchLabel(first, t))), hint(stable ? t('最新稳定版：', 'Latest stable release: ') + stable.subdir : t('仅预发布版', 'Prereleases only')), !!direct.length && hint(t('工作区直接引用：', 'Direct workspace references: ') + showNames(direct)), hint(first.path), mixed ? problem(t('各版本的中文伴生稿策略不一致，已暂停新增版本。请先统一策略。', 'Chinese companion policies differ across releases. Unify them before adding releases.')) : hint(companionPolicy(!!first.hideCompanions, t)), changing && policyDraft && (0, react_1.createElement)('div', { style: box }, companionFields(policyDraft, next => { setPolicyDraft(next); setError(''); }, t), companionChanges(versions, !!policyDraft.hideCompanions, t), (0, react_1.createElement)('div', { style: row }, action(t('确认应用到整个工作流', 'Apply to entire workflow'), () => request('companions'), !mixed && !!first.hideCompanions === policyDraft.hideCompanions, true), action(t('取消', 'Cancel'), () => edit())), feedback()), (0, react_1.createElement)('div', { style: row }, !changing && action(mixed ? t('统一伴生稿策略', 'Unify companion policy') : t('调整伴生稿策略', 'Change companion policy'), () => { edit(); setPolicyDraft({ ...first, hideCompanions: mixed || !!first.hideCompanions }); }, lock), action(t('检查更新', 'Check for updates'), () => check(first.git?.branch ?? '-'), lock || mixed), !first.git && action(t('另加 Git 订阅', 'Add Git subscription'), () => check(), lock)), (0, react_1.createElement)('details', { key: 'versions' }, (0, react_1.createElement)('summary', { style: summary }, t('管理版本', 'Manage releases') + ' · ' + versions.length), versions.map(source => libraryRow([source.id, source.subdir + (source.git ? ' · ' + source.git.commit.slice(0, 10) : '')]))), first.git && removeControls(versions, key, blocked)));
    }
    const candidates = [...inspection?.releases ?? []].sort(byRelease);
    const stable = newestStable(candidates);
    const registered = candidates.length ? families.get(familyKey(candidates[0])) : undefined;
    const known = new Set(registered?.map(source => source.subdir));
    const mixedPolicy = registered?.some(item => !!item.hideCompanions !== !!registered[0].hideCompanions);
    const appliedPolicy = registered ? !!registered[0].hideCompanions : !!editing?.hideCompanions;
    const additions = candidates.filter(item => !known.has(item.subdir));
    const selected = candidates.find(item => item.id === candidate);
    const details = (source) => sample && (0, react_1.createElement)('div', { style: stack }, companionStats(sample, t), infoDetails(sample), source.versioned && releaseComparison(saved, source, sample, t));
    const editor = editing?.versioned && existing ? (0, react_1.createElement)('div', { style: box }, (0, react_1.createElement)('strong', null, name(editing.id)), hint(location(editing, t)), details(editing), feedback(), action(t('关闭预览', 'Close preview'), () => edit())) : editing ? (0, react_1.createElement)('div', { style: box }, !existing && choose(t('导入方式', 'Import type'), editing.versioned ? 'releases' : 'ordinary', [
        ['releases', t('版本化工作流（推荐）', 'Versioned workflow (recommended)')], ['ordinary', t('普通 Skills 目录', 'Ordinary Skills directory')]
    ], mode => {
        const next = { id: editing.id, name: editing.name, path: editing.path, hideCompanions: editing.hideCompanions ?? true };
        edit(mode === 'ordinary' ? next : { ...next, versioned: true });
    }), hint(t('仅限 Host 绝对路径。若其他加载器也在加载该路径，Skills 可能重复。', 'Use an absolute Host path. Other loaders may already expose the same Skills.')), existing && problem(t('修改来源会影响已引用的工作区和会话。', 'Changes affect workspaces and sessions using this source.')), editing.versioned ? (0, react_1.createElement)('div', { style: stack }, releaseFields(editing, edit, t), registered ? mixedPolicy ? problem(t('各版本的中文伴生稿策略不一致，取消后请先统一策略。', 'Companion policies differ. Cancel and unify the policy first.')) :
        hint(companionPolicy(appliedPolicy, t) + t('。此工作流已登记，沿用已保存的策略。如需更改，请取消后在工作流卡片选择「调整伴生稿策略」。', '. This workflow uses its saved policy. Cancel and select Change companion policy on the workflow card to change it.')) :
        companionFields(editing, edit, t), (0, react_1.createElement)('div', { style: row }, action(t('识别工作流', 'Inspect workflow'), () => inspect(editing), !editing.path.trim() || editing.branch?.trim() === '', !inspection)), inspection && (0, react_1.createElement)('div', { style: box }, (0, react_1.createElement)('strong', null, inspection.name, ' · ', inspection.branch ? 'Git · ' + inspection.branch : t('本地目录', 'Local directory')), hint(inspection.path), inspection.head && hint('Git: ' + inspection.head), !!inspection.warnings.length && problem(inspection.warnings.join('\n')), !candidates.length ? problem(t('未发现可导入版本。', 'No releases found.')) : (0, react_1.createElement)('div', { style: stack }, hint(stable ? t('最新稳定版：', 'Latest stable release: ') + stable.subdir : t('仅预发布版', 'Prereleases only')), choose(t('发行版本', 'Release version'), candidate, candidates.map(item => [item.id, item.subdir]), id => { setCandidate(id); setSample(undefined); setError(''); }), selected && (0, react_1.createElement)('div', { style: row }, action(t('预览版本', 'Preview release'), () => request('preview', { source: selected }))), selected && details(selected), hint(additions.length ? t('将一并登记：', 'Register together: ') + additions.map(item => item.subdir).join(', ') : t('没有待登记的新版本。', 'No new releases to register.')), !!additions.length && hint(t('不只登记预览版本。请核对所有待登记版本，跟随稳定版的绑定可能更新。', 'Not just the preview. Review all new releases; bindings following stable may update.')), !!additions.length && inspection.branch && problem(t('手动确认会将以上版本作为受信历史导入，即使缺少合规的 Workflow-Release 声明。', 'Manual confirmation trusts all releases listed above, even without a valid Workflow-Release declaration.')), inspection.branch && hint(t('后续自动检查本地分支的发行提交。', 'Future releases are checked automatically on this local branch.')), !mixedPolicy && !!additions.length && action(t('确认导入', 'Confirm import'), () => request('subscribe', { source: { id: editing.id, name: inspection.name, path: inspection.path, branch: inspection.branch ?? '-', hideCompanions: appliedPolicy } }), false, true)))) :
        (0, react_1.createElement)('div', { style: stack }, sourceFields(editing, edit, t), details(editing), (0, react_1.createElement)('div', { style: row }, action(t('预览来源', 'Preview source'), () => request('preview', { source: editing }), !editing.path.trim() || !editing.name.trim()), action(existing ? t('保存修改', 'Save changes') : t('确认添加', 'Confirm addition'), () => accept(editing), !sample, true))), feedback(), (0, react_1.createElement)('div', { style: row }, action(t('取消', 'Cancel'), () => edit()))) : null;
    const shown = preview ?? saved;
    const resolving = global ? library.fallback : primary;
    const conflicts = Object.entries(shown.conflicts);
    const unresolved = conflicts.filter(([skill, ids]) => {
        const winner = resolving.winners[skill];
        return winner !== '@host' && (!winner || ids.includes('@host') || !ids.includes(winner));
    }).length;
    const resolve = (skill, winner) => {
        const winners = { ...resolving.winners };
        if (winner)
            Object.defineProperty(winners, skill, { value: winner, enumerable: true });
        else
            delete winners[skill];
        setBinding(global, { ...resolving, winners });
        // Keep every selector available, but hide stale validation and merged output until rechecked.
        setPreview(shown);
        setChoosing(true);
    };
    const savedBinding = global ? saved.library.fallback : selection ?? saved.effective;
    const resultTitle = preview ? (global ? t('全局默认预览', 'Global default preview') : t('工作区预览', 'Workspace preview')) : t('已保存的工作区配置', 'Saved workspace configuration');
    const authoringWarning = (view) => view.authoringConflicts?.length
        ? problem(t('workflow-authoring 同名冲突，内置助手不会替换已有选择：', 'workflow-authoring name conflict. The built-in assistant will not override: ') +
            view.authoringConflicts.map(id => id === '@host' ? t('宿主或已排除项', 'Host or excluded Skill') : id === 'local' ? t('直接绑定目录', 'Bound directory') : name(id)).join(', '))
        : null;
    const effective = group(resultTitle, preview && !choosing && authoringWarning(preview), hint(describe(shown.effective) + ' · ' + new Date(shown.refreshedAt).toLocaleString()), !choosing && shown.errors.length ? problem(t('校验未通过：', 'Validation failed: ') + shown.errors.join(' · ')) : null, !choosing && !!shown.lastGood?.length && (0, react_1.createElement)('div', { style: box }, (0, react_1.createElement)('strong', null, t('仍在使用上次有效快照', 'Still using last valid snapshot')), shown.lastGood.map(info => (0, react_1.createElement)('div', { key: info.id }, hint(info.name + ' · ' + info.revision), infoDetails(info)))), shown.sources.map(info => (0, react_1.createElement)('div', { key: info.id }, (info.id === 'local' || sources.has(info.id)) && companionStats(info, t), infoDetails(info))), !choosing && (0, react_1.createElement)('details', null, (0, react_1.createElement)('summary', { style: summary }, t('合并清单', 'Merged list'), ' · ', shown.skills.length, ' Skills'), (0, react_1.createElement)('ul', { style: { maxHeight: '35vh', overflowY: 'auto', paddingLeft: 20 } }, shown.skills.map(skill => (0, react_1.createElement)('li', { key: skill.name }, (0, react_1.createElement)('strong', null, skill.name), ' · ', name(skill.source), ' — ', skill.description)))), !global && !binding && (conflicts.length || Object.keys(resolving.winners).length) ? hint(t('继承的冲突选择仅可在全局默认中调整，或先改为独立配置。', 'Resolve inherited conflicts in Global default or customize this workspace first.')) :
        dirty && !preview ? hint(t('草稿已更改，重新预览以查看冲突。', 'Draft changed. Preview again to check conflicts.')) : (0, react_1.createElement)('div', { style: stack }, conflicts.length > 0 && hint(global ? t('选择保留的来源。正在修改全局默认。', 'Choose which source to keep. Changes affect the global default.') : t('选择保留的来源。', 'Choose which source to keep.')), conflicts.length > 0 && hint(t('待解决：', 'Unresolved: ') + unresolved + ' / ' + conflicts.length), conflicts.map(([skill, ids]) => (0, react_1.createElement)('div', { key: skill }, ids.includes('@host') && hint(t('宿主优先，需排除插件项：', 'Host owns this name. Exclude: ') + ids.filter(id => id !== '@host').map(name).join(', ')), choose(skill, resolving.winners[skill] ?? '', [
            ['', t('选择来源', 'Choose source')], ...(ids.includes('@host') ? [] : ids).map((id) => [id, name(id)]), ['@host', t('排除此 Skill', 'Exclude this Skill')],
        ], id => resolve(skill, id)))), choosing && action(t('重新校验组合', 'Recheck selection'), () => request('preview'), !!editing), Object.entries(resolving.winners).filter(([skill]) => !Object.hasOwn(shown.conflicts, skill)).map(([skill, winner]) => (0, react_1.createElement)('div', { key: skill, style: row }, skill, ' → ', winner === '@host' ? t('排除此 Skill', 'Exclude this Skill') : name(winner), action(t('重置选择', 'Reset choice'), () => resolve(skill, ''))))));
    const canSave = dirty && !editing && !remove && !choosing && !preview?.errors.length && !(preview && unresolved);
    const saveLabel = global ? t('保存全局默认', 'Save global default') : t('保存工作区配置', 'Save workspace settings');
    const authoring = secondary(t('工作流创作助手', 'Workflow authoring assistant'), (saved.authoringEnabled ? t('已启用', 'Enabled') : t('已停用', 'Disabled')) + t(' · 单独保存', ' · Save separately')
        + (saved.authoringConflicts?.length ? t(' · 同名冲突', ' · Name conflict') : ''), hint(t('内置 workflow-authoring 提供编写、检查和更新工作流的指导。无需启用主工作流，也无需绑定目录。', 'The built-in workflow-authoring Skill guides writing, checking and updating workflows. No primary workflow or directory binding is required.')), hint(t('单独启用助手不会指定创作会话，也不会隔离普通会话的工作流。', 'Enabling the assistant alone neither designates a session nor isolates ordinary sessions from workflows.')), hint(t('开关仅在本工作区单独保存，不写入项目文件，也不授予写入、应用、推送或发版权限。', 'Saved separately for this workspace. This does not write project files or grant permission to write, apply, push or release.')), (0, react_1.createElement)('div', { style: row }, hint(saved.authoringEnabled ? t('已启用', 'Enabled') : t('已停用（默认）', 'Disabled (default)')), action(saved.authoringEnabled ? t('停用创作助手', 'Disable authoring assistant') : t('启用创作助手', 'Enable authoring assistant'), () => request('authoring'), lock)), lock && hint(t('请先保存或放弃绑定草稿，再切换创作助手。', 'Save or discard the binding draft before changing the assistant.')), authoringWarning(saved));
    const workspaceSection = group(t('工作区绑定', 'Workspace binding'), choose(t('绑定方式', 'Binding mode'), binding ? 'override' : 'inherit', [['inherit', t('继承全局', 'Inherit global default')], ['override', t('本工作区自定义', 'Customize workspace')]], mode => update({ library, binding: mode === 'inherit' ? null : library.fallback })), (0, react_1.createElement)('div', { style: row }, action(t('查看全局默认', 'View global default'), () => navigate({ scope: 'global' })), binding ? action(t('恢复继承', 'Restore inheritance'), () => update({ library, binding: null })) : action(t('改为独立配置', 'Customize workspace'), () => update({ library, binding: library.fallback }))), binding ? bindingFields(false, binding) : hint(t('继承基线：', 'Inherited baseline: ') + describe(primary)), hint(t('关闭主工作流会移除附加包，不关闭创作助手或协作。启用仍受插件总开关控制。', 'Turning off the primary workflow clears extra packs, not the assistant or collaboration. The plugin master switch still applies.')), (0, react_1.createElement)('div', { style: row }, action(t('预览组合', 'Preview selection'), () => request('preview'), !!editing), action(limited ? t('核对编辑保护', 'Check edit protection') : t('手动刷新', 'Refresh sources'), () => request('refresh'), lock || limited && targetMode !== true)));
    const librarySection = group(t('全局工作流库', 'Global library') + ' · ' + (families.size + ordinary.length), hint(t('按工作流登记。添加和移除直接保存；登记后请到工作区配置或全局默认选择。引用按保存的基线统计，只列可核验的关联。当前采用的版本请看工作区配置。', 'Register each workflow once. Changes save immediately. Assign it in Workspace settings or Global default. Verified references refer to saved baselines. See Workspace settings for the version in use.')), editor ?? (0, react_1.createElement)('div', { style: row }, action(t('添加工作流', 'Add workflow'), () => edit(draftSource()), lock, true)), (families.size + ordinary.length > libraryPageSize || filter) && (0, react_1.createElement)('div', { style: row }, (0, react_1.createElement)('label', { style: row }, t('筛选工作流', 'Filter workflows'), (0, react_1.createElement)('input', { type: 'search', 'aria-label': t('筛选工作流', 'Filter workflows'), style: control, value: filter, disabled: lock,
        placeholder: t('名称或路径', 'Name or path'), onChange: (event) => {
            setFilter(event.target.value);
            setLimit(libraryPageSize);
        } })), (0, react_1.createElement)('span', { style: muted, 'aria-live': 'polite' }, matchCount ? t(`已显示 ${Math.min(limit, matchCount)} / ${matchCount}`, `Showing ${Math.min(limit, matchCount)} / ${matchCount}`)
        : t('没有匹配的工作流', 'No matching workflows'))), ...libraryRows, ...matchingOrdinary.slice(0, Math.max(0, limit - libraryRows.length)).map(libraryRow), matchCount > limit && action(t('显示更多工作流', 'Show more workflows'), () => setLimit(limit + libraryPageSize), lock));
    const globalSection = group(t('全局默认组合', 'Global selection'), hint(inheritedText), hint(t('保存后，继承全局的工作区将对新会话和跟随工作区的会话使用此组合，固定会话不变。', 'Inheriting workspaces apply this to new and following sessions. Pinned sessions do not change.')), bindingFields(true, library.fallback), (0, react_1.createElement)('div', { style: row }, action(t('预览全局默认', 'Preview global default'), () => request('preview'))));
    const savedSession = target ? saved.session : undefined;
    const sessionBinding = savedSession ?? saved.effective;
    const sessionFamily = familyOf(sessionBinding.primary);
    const follows = !savedSession || savedSession.sessionMode === 'follow';
    const switchLocked = lock || saved.canSwitch !== true;
    const ordinaryTarget = target && !limited;
    const sameSelection = sessionBinding.primary === saved.effective.primary && JSON.stringify([sessionBinding.local, sessionBinding.extras, sessionBinding.winners]) === JSON.stringify([saved.effective.local, saved.effective.extras, saved.effective.winners]);
    const sessionBlock = group(t('已有会话的工作流', 'Existing session workflows'), hint(t('新会话默认跟随工作区，历史绑定保持固定。切换仅影响目标主会话及共享绑定的子代理，不修改工作区。', 'New sessions follow the workspace. Legacy bindings remain pinned. Changes affect only the owning session and agents sharing its binding.')), choose(t('目标会话', 'Target session'), target, [['', t('选择会话', 'Choose session')], ...sessions], id => request('read', { target: id }), lock || !sessions.size), workspace.sessionIds === null ? hint(t('会话列表不完整，请重新打开设置。', 'Session list unavailable. Reopen settings to retry.')) : !workspace.sessionIds.length && hint(t('该工作区暂无会话。', 'No sessions in this workspace.')), limited && (targetMode === true ? (0, react_1.createElement)('strong', null, t('工作流 Skill 创作模式 · 如需执行工作流，请另开普通会话。', 'Workflow Skill authoring mode · Open a separate ordinary session to run workflows.'))
        : hint(t('目标会话的模式尚未核实。可重新选择会话核对。', 'Target session mode not verified. Reselect the session to check again.'))), ordinaryTarget && hint(t('工作区当前采用：', 'Current workspace selection: ') + describe(saved.effective)), ordinaryTarget && (0, react_1.createElement)('strong', null, follows ? t('跟随工作区', 'Following workspace') : t('已固定', 'Pinned'), ' · ', describe(sessionBinding)), ordinaryTarget && hint(savedSession ? (sameSelection ? t('与工作区一致', 'Matches workspace') : follows ? t('等待更新', 'Update pending') : t('与工作区不同', 'Differs from workspace')) : t('尚无会话绑定', 'No session binding yet')), ordinaryTarget && switchLocked && hint(t('请先处理草稿，待会话空闲后重新读取。', 'Resolve drafts and reload when idle.')), ordinaryTarget && (0, react_1.createElement)('div', { style: row }, follows ? action(t('固定当前版本', 'Pin current release'), () => request('switch', { mode: 'pin' }), switchLocked) :
        action(t('解除固定，跟随工作区', 'Unpin and follow workspace'), () => request('switch', { mode: 'follow' }), switchLocked, true)), ordinaryTarget && sessionFamily && (0, react_1.createElement)('div', { style: row }, choose(t('指定主版本', 'Choose primary release'), sessionVersion, [['', t('选择版本', 'Choose release')], ...sessionFamily.map((item) => [item.id, item.subdir])], setSessionVersion, switchLocked), action(t('切换并固定此版本', 'Switch and pin release'), () => request('switch', { mode: 'pin', versionId: sessionVersion }), switchLocked || !sessionFamily.some(item => item.id === sessionVersion))));
    const scopeHint = global ? '' : saved.binding ? t('本工作区自定义 · ', 'Workspace override · ') : t('继承全局 · ', 'Inherited · ');
    const next = destination;
    return (0, react_1.createElement)('fieldset', { disabled: pending, style: { ...stack, padding: 0, border: 0, margin: 0 } }, heading(scope === 'library' ? unsaved && hint(t('有未保存的工作流库更改', 'Unsaved library changes')) :
        (0, react_1.createElement)('div', { 'data-settings-scope': '' }, (0, react_1.createElement)('strong', null, !global && (0, react_1.createElement)('bdi', null, labels.get(workspaceId), ' · '), (global || limited ? t('已保存基线：', 'Saved baseline: ') : t('当前采用：', 'Currently using: ')) + scopeHint + describe(savedBinding)), (0, react_1.createElement)('span', { style: muted }, t('修订 ', 'Revision '), saved.revision), !global && !!saved.errors.length && problem(t('请检查配置', 'Check settings')), dirty && (0, react_1.createElement)('div', { style: { width: '100%' } }, t('未保存的草稿：', 'Unsaved draft: '), describe(resolving)))), next && group(t('有未保存的更改', 'Unsaved changes'), hint(t('即将前往：', 'Switching to: ') + (next.id ? labels.get(next.id) : scopes[next.scope])), scope === 'library' && hint(t('要保留修改，请取消切换并在编辑区完成确认。', 'Cancel navigation and confirm the operation to keep your changes.')), (0, react_1.createElement)('div', { style: row }, scope !== 'library' && action(t('保存并继续', 'Save and continue'), () => { setDestination(undefined); void request('save', { next }); }, !canSave, true), action(t('放弃并继续', 'Discard and continue'), () => { edit(); update({ library: saved.library, binding: saved.binding }); move(next); }), action(t('取消', 'Cancel'), () => setDestination(undefined)))), (0, react_1.createElement)('fieldset', { disabled: !!next, style: { ...stack, border: 0, padding: 0, margin: 0 } }, !!saved.warnings?.length && problem(saved.warnings.join('\n')), scope === 'library' ? librarySection : global ? globalSection : workspaceSection, hint(t('仅绑定可信目录。工作流可向模型提供指令和文件。检查宿主同名项需能访问所选会话的 Agent。', 'Only bind trusted directories. Workflows can supply instructions and files. Checking host name conflicts requires access to the selected session’s agent.')), scope !== 'library' && hint(t('首次绑定前，请先预览并核对内容。首次绑定会建立生效快照，之后仍可继续创作；解除绑定不会删除文件。', 'Check the preview before binding. The first binding creates the active snapshot. You can keep editing, and unbinding does not delete files.')), (scope === 'workspace' || (global && !!preview)) && (limited && !preview ? (saved.errors.length ? problem(saved.errors.join(' · ')) : null) : effective), dirty && scope !== 'library' && (0, react_1.createElement)('div', { style: { ...row, paddingBlock: '6px' } }, action(saveLabel, () => request('save'), !canSave, true), action(t('放弃草稿并重读', 'Discard and reload'), () => request('read'))), !editing && !policyDraft && feedback(), scope === 'workspace' && sessionBlock, scope === 'workspace' && !lock && (!limited || targetMode === true) && publicationControls(saved, target, t, publication => request('publication', { publication }), confirming, confirm, limited), scope === 'workspace' && authoring));
}

},
"src/client.ts":function(require,module,exports){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.inject = exports.PolicyObserver = exports.SummaryScheduler = exports.SummaryObserver = exports.SessionObserverCache = exports.SessionObserver = exports.UNSUPPORTED_SEATS = exports.OWN_TOOL_NAMES = exports.ROW_KEY = exports.TAB_ID = exports.TAB_KIND = exports.PACKAGE_NAME = void 0;
exports.decodeSession = decodeSession;
exports.setPolicyLeaf = setPolicyLeaf;
exports.savePolicyDraft = savePolicyDraft;
exports.policyDraftImpact = policyDraftImpact;
exports.nativeStopText = nativeStopText;
exports.nativeExecutionText = nativeExecutionText;
exports.windowSummary = windowSummary;
exports.WindowProjection = WindowProjection;
exports.resourceSummary = resourceSummary;
exports.ResourceProjection = ResourceProjection;
exports.compactInstrumentSummary = compactInstrumentSummary;
exports.HeaderEntry = HeaderEntry;
exports.ObservedHeaderEntry = ObservedHeaderEntry;
exports.InputSummary = InputSummary;
exports.DecisionNotificationSeat = DecisionNotificationSeat;
exports.DecisionNotificationReader = DecisionNotificationReader;
exports.ObservedInputSummary = ObservedInputSummary;
exports.decisionAnswerCommand = decisionAnswerCommand;
exports.Details = Details;
exports.CollaborationTabTitle = CollaborationTabTitle;
exports.bindingSummary = bindingSummary;
exports.WorktreeBindingsPanel = WorktreeBindingsPanel;
exports.observationSummary = observationSummary;
exports.WorktreeObservationsPanel = WorktreeObservationsPanel;
exports.WorktreeObservationEditor = WorktreeObservationEditor;
exports.WorktreeBindingEditor = WorktreeBindingEditor;
exports.HistoryPanel = HistoryPanel;
exports.sessionListRequested = sessionListRequested;
exports.WorkspaceBadge = WorkspaceBadge;
exports.decodeWorkspaces = decodeWorkspaces;
exports.settingsSessionChoices = settingsSessionChoices;
exports.SettingsInspection = SettingsInspection;
exports.ObservedSettingsInspection = ObservedSettingsInspection;
exports.SupervisionSettingsPanel = SupervisionSettingsPanel;
exports.SupervisionHistory = SupervisionHistory;
exports.SettingsPage = SettingsPage;
exports.sourceAction = sourceAction;
exports.sourceTarget = sourceTarget;
exports.sourceView = sourceView;
exports.sourceRecord = sourceRecord;
exports.SourceCard = SourceCard;
exports.apply = apply;
exports.grantPolicyFromSnapshot = grantPolicyFromSnapshot;
const react_1 = require("react");
const dsh_client_ui_primitives_1 = require("@deepseek-ai/dsh-client-ui-primitives");
const client_workflows_js_1 = require("./client-workflows.js");
const client_settings_navigation_js_1 = require("./client-settings-navigation.js");
const client_delivery_js_1 = require("./client-delivery.js");
const client_delivery_settings_js_1 = require("./client-delivery-settings.js");
const client_loader_js_1 = require("./client-loader.js");
const client_subagents_js_1 = require("./client-subagents.js");
const client_input_progress_js_1 = require("./client-input-progress.js");
const client_delivery_map_js_1 = require("./client-delivery-map.js");
const client_input_overview_js_1 = require("./client-input-overview.js");
const client_task_progress_js_1 = require("./client-task-progress.js");
const client_recommendation_policy_js_1 = require("./client-recommendation-policy.js");
const client_notifications_js_1 = require("./client-notifications.js");
const policy_js_1 = require("./controls/policy.js");
const supervision_config_js_1 = require("./controls/supervision-config.js");
const supervision_audit_js_1 = require("./controls/supervision-audit.js");
const read_wait_js_1 = require("./controls/read-wait.js");
const decision_result_js_1 = require("./controls/decision-result.js");
const remote_contract_js_1 = require("./controls/remote-contract.js");
exports.PACKAGE_NAME = '@lmgatex/dsh-workflows';
exports.TAB_KIND = 'workflows-collaboration';
exports.TAB_ID = exports.PACKAGE_NAME + ':collaboration';
exports.ROW_KEY = exports.PACKAGE_NAME + '#dsh-workflows';
exports.OWN_TOOL_NAMES = ['workflows_record', 'workflows_window', 'workflows_resource', 'workflows_controls', 'workflows_assign', 'workflows_history', 'workflows_worktree', 'workflows_delegate', 'workflows_audit', 'workflows_decision', 'workflows_team'];
exports.UNSUPPORTED_SEATS = Object.freeze([
    { key: 'secondary-header', reason: 'No additive full-width secondary session header slot.' },
    { key: 'persistent-session-list-badge', reason: 'Native leading decoration is idle-only; hover detail is hover-only.' },
    { key: 'background-tab-open', reason: 'Native openTab selects and expands; no background/no-focus option.' },
]);
function object(value) {
    if (value === null || typeof value !== 'object' || Array.isArray(value))
        throw new Error('Expected a record from the Host');
    return value;
}
function nonempty(value) { if (typeof value !== 'string' || !value.trim())
    throw new Error('Host identity is unavailable'); return value; }
function remoteValue(result) { if (!result.ok)
    throw result.error; return result.value; }
function errorText(error) { return error instanceof Error ? error.message : String(error); }
/** Additional UI boundary check: an arriving result must belong to the requested Session. */
function decodeSession(value, sessionId) {
    const parsed = (0, remote_contract_js_1.parseHostJson)(value);
    const raw = object(parsed);
    if (raw.sessionId !== sessionId)
        throw new Error('Session snapshot belongs to a different caller Session');
    const caller = object(raw.caller);
    nonempty(caller.principalId);
    if ((caller.kind !== 'user' && caller.kind !== 'agent') || (caller.kind === 'user' ? caller.sessionId !== null : caller.sessionId !== sessionId))
        throw new Error('Host caller identity is inconsistent');
    (0, remote_contract_js_1.parsePolicyGrants)(raw.policyGrants);
    const instance = object(raw.instance);
    nonempty(instance.instrumentInstanceId);
    nonempty(instance.ownerSessionId);
    nonempty(instance.controlWorkspaceId);
    const team = (0, remote_contract_js_1.parseTeamSummary)(raw.team, true);
    if (team?.role === 'lead' && sessionId !== instance.ownerSessionId || team?.role === 'member' && sessionId === instance.ownerSessionId)
        throw new Error('Team role and session identity disagree');
    const policy = object(raw.policy);
    if (policy.controlWorkspaceId !== instance.controlWorkspaceId)
        throw new Error('Policy and instance workspace disagree');
    if (policy.decisionOnly !== undefined && typeof policy.decisionOnly !== 'boolean')
        throw new Error('Collaboration mode is unavailable');
    const display = object(policy.display);
    object(policy.features);
    const capacities = object(policy.windows);
    for (const key of policy_js_1.DISPLAY_NAMES)
        if (typeof display[key] !== 'boolean')
            throw new Error('Display policy is unavailable');
    for (const key of ['ticketWindowSize', 'runningSubagentLimit']) {
        const value = capacities[key];
        if (value !== null && (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1))
            throw new Error('Window capacity is unavailable');
    }
    for (const key of ['records', 'windows']) {
        if (raw[key] === null)
            continue;
        const child = object(raw[key]);
        const bound = object(child.instance);
        if (bound.instrumentInstanceId !== instance.instrumentInstanceId || bound.ownerSessionId !== instance.ownerSessionId)
            throw new Error('Instrument snapshot belongs to a different instance');
    }
    if (!Array.isArray(raw.resources) || !Array.isArray(raw.capabilities) || !Array.isArray(raw.health))
        throw new Error('Host snapshot sections are unavailable');
    return parsed;
}
/** Document visibility is a polling hint, not a claim about row viewport visibility. */
function documentHidden() { return typeof document !== 'undefined' && document.visibilityState === 'hidden'; }
const FULL_READ_DEADLINE_MS = 10_000;
const FULL_READ_TIMEOUT = Object.freeze({ status: 'unknown', value: null, error: 'Session read timed out' });
const FULL_READ_PENDING = Object.freeze({ status: 'unknown', value: null, error: 'Session read transport is still pending' });
const FULL_CONFIRMATION_EXPIRED = Object.freeze({ status: 'unknown', value: null, error: 'Session confirmation expired' });
const FULL_READ_INVALIDATED = Object.freeze({ status: 'unknown', value: null, error: null });
const FULL_READ_TEMPORARY = Object.freeze({ status: 'unknown', value: null, error: 'Session transport is temporarily unavailable' });
function isTemporaryFullRead(observation) {
    return observation === FULL_READ_TEMPORARY || observation === FULL_READ_TIMEOUT || observation === FULL_READ_PENDING || observation === FULL_CONFIRMATION_EXPIRED;
}
function isTemporaryFullTransport(error, observed) {
    // DSH Web folds carrier failures and unrelated failures into gateway/internal.
    // Match only its known per-endpoint HTTP unavailability, never raw errors,
    // HTTP authentication failures, protocol faults, or Host error text.
    const endpoint = 'workflowsControls/' + (observed ? 'readObservedSession' : 'readSession');
    return error !== null && typeof error === 'object' && 'code' in error && error.code === 'gateway/internal' && 'message' in error
        && [502, 503, 504].some(status => error.message === `client api: ${endpoint} failed: transport failure for /api/${endpoint}: HTTP ${status}`);
}
const MAX_FULL_FLIGHTS = 64;
function sameInputTarget(a, b) {
    return a?.identity === b?.identity && (a?.scope == null || b?.scope == null || a.scope === b.scope);
}
function fullInputTarget(view) {
    return { identity: summaryReadingIdentity(view), scope: inputRecords(view)?.summary.countingScope ?? null };
}
function summaryInputIdentity(summary) {
    return { identity: summaryReadingIdentity(summary), scope: summary.records?.summary.countingScope ?? null };
}
function provesInputTarget(proof, target) {
    return proof?.identity === target.identity && (target.scope === null || proof.scope === target.scope);
}
function matchesInputRead(view, target) {
    return sameInputTarget(fullInputTarget(view), target) && view.policy.collaborationEnabled === true && view.policy.display.inputSummary;
}
/** Per-Session, mounted-only observation. It never creates an instance or wakes a model. */
class SessionObserver {
    sessionId;
    read;
    intervalMs;
    takeReadSlot;
    waitForReadSlot;
    getSummary;
    readObserved;
    state = { status: 'unknown', value: null, error: null };
    listeners = new Set();
    holds = 0;
    generation = 0;
    timer;
    closed = false;
    controller;
    lastPolicy = null;
    deadline;
    confirmation;
    expirationTimer;
    observedUnavailable = false;
    inFlight = 0;
    cancelSlotRetry;
    retryOnSettlement = false;
    hiddenPollDue;
    inputWitnesses = new Map();
    inputProof;
    inputGoal;
    requestTarget;
    get pending() { return this.inFlight; }
    getDisplay = () => this.lastPolicy?.display;
    constructor(sessionId, read, intervalMs = 5000, takeReadSlot = () => () => { }, waitForReadSlot, getSummary, readObserved) {
        this.sessionId = sessionId;
        this.read = read;
        this.intervalMs = intervalMs;
        this.takeReadSlot = takeReadSlot;
        this.waitForReadSlot = waitForReadSlot;
        this.getSummary = getSummary;
        this.readObserved = readObserved;
    }
    // Wall time also catches suspension, before the browser has delivered delayed timer callbacks.
    getSnapshot = () => {
        const now = Date.now();
        if (this.deadline !== undefined && now >= this.deadline)
            return FULL_READ_TIMEOUT;
        return this.confirmation !== undefined && now >= this.confirmation.until ? FULL_CONFIRMATION_EXPIRED : this.state;
    };
    pendingInput = () => this.deadline === undefined || Date.now() < this.deadline ? this.inputGoal : undefined;
    subscribe = (listener) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
    retain = () => {
        if (this.closed)
            throw new Error('Session observer has been disposed');
        if (this.holds++ === 0) {
            this.inputGoal = this.currentInputTarget();
            this.publish(SESSION_UNKNOWN);
            void this.refresh();
        }
        let released = false;
        return () => {
            if (released || this.closed)
                return;
            released = true;
            if (--this.holds !== 0)
                return;
            this.cancelRead();
            this.clearTimer();
            this.clearConfirmation();
            this.inputGoal = this.requestTarget = undefined;
            this.state = SESSION_UNKNOWN;
        };
    };
    /** Joined by authorized input seats; all lazy handles for this Session share the target. */
    watchInput(summary, identity, version) {
        const witness = () => {
            const target = verifiedInputTarget(summary, this.sessionId);
            // Only a still-mounted seat for this precise presentation can request
            // a full read. An old reader must not start one for its replacement.
            return target?.identity === identity && (version === undefined || summary.getCurrentVersion() === version) ? target : undefined;
        };
        const update = () => this.reconcileInput();
        const unsubscribe = summary.subscribe(update);
        this.inputWitnesses.set(witness, unsubscribe);
        update();
        return () => { if (this.inputWitnesses.delete(witness)) {
            unsubscribe();
            update();
        } };
    }
    currentInputTarget() {
        for (const witness of this.inputWitnesses.keys()) {
            const target = witness();
            if (target !== undefined)
                return target;
        }
        return undefined;
    }
    reconcileInput() {
        const target = this.currentInputTarget(), previous = this.inputProof;
        this.inputProof = target;
        if (this.closed || this.holds === 0 || sameInputTarget(previous, target) && !(previous?.scope == null && target?.scope != null))
            return;
        if (target === undefined) {
            // Losing only input display does not revoke an otherwise authorized
            // reading already shared by independently gated seats such as Header.
            if (this.inputGoal !== undefined && !this.currentGoal(this.inputGoal)) {
                // This call was superseded before a new seat bound its witness; it is
                // not a rejected response for the newly verified reader.
                this.inputGoal = undefined;
                this.cancelRead();
                this.publish(SESSION_UNKNOWN);
                this.arm();
            }
            return;
        }
        const state = this.getSnapshot();
        const sameReader = state.status === 'ready' && sameInputTarget(fullInputTarget(state.value), target);
        if (sameReader && matchesInputRead(state.value, target)) {
            // A matching full-first result is already usable. Fence a still-running
            // older/unproved observation without discarding B or starting another read.
            if (this.controller !== undefined && !provesInputTarget(this.requestTarget, target)) {
                this.inputGoal = undefined;
                this.cancelRead();
                this.arm();
                this.notify();
            }
            return;
        }
        // An empty full cache proves nothing about the caller of its first flight.
        // Join only when the summary at dispatch proved the requested reader/scope.
        if (this.controller !== undefined && !this.controller.signal.aborted && Date.now() < (this.deadline ?? 0)
            && provesInputTarget(this.requestTarget, target)) {
            this.inputGoal = target;
            if (sameReader)
                this.notify();
            else
                this.publish(SESSION_UNKNOWN);
            return;
        }
        if (provesInputTarget(this.inputGoal, target))
            return;
        this.inputGoal = target;
        // Input-only policy lag does not revoke an authorized same-reader snapshot
        // from Header/Details. The input seat independently observes its pending read.
        void this.refresh(!sameReader);
    }
    currentGoal(goal) {
        return sameInputTarget(goal, verifiedInputTarget(goal.summary, this.sessionId, false));
    }
    catchUpVisible = () => {
        if (this.holds > 0 && this.hiddenPollDue !== undefined && Date.now() >= this.hiddenPollDue
            && this.controller === undefined && this.cancelSlotRetry === undefined && !this.retryOnSettlement)
            void this.refresh(false, true);
    };
    refresh = async (invalidate = false, renewOnly = false) => {
        if (this.closed || this.holds === 0)
            return;
        if (invalidate)
            this.publish(FULL_READ_INVALIDATED);
        else if (this.deadline !== undefined && Date.now() >= this.deadline)
            this.publish(FULL_READ_TIMEOUT);
        else if (this.confirmation !== undefined && Date.now() >= this.confirmation.until)
            this.publish(FULL_CONFIRMATION_EXPIRED);
        this.clearTimer();
        this.cancelRead();
        const generation = this.generation;
        if (this.inputGoal !== undefined && !this.currentGoal(this.inputGoal))
            this.inputGoal = undefined;
        // A superseding read can recover from one parked call, but abort/deadline is not
        // physical settlement. Retain that slot until the underlying transport finishes.
        const localSlot = this.inFlight < 2;
        const releaseSlot = localSlot ? this.takeReadSlot() : undefined;
        if (releaseSlot === undefined) {
            if (localSlot)
                this.cancelSlotRetry = this.waitForReadSlot?.(() => { void this.refresh(invalidate, renewOnly); });
            this.retryOnSettlement = !localSlot && this.inputGoal !== undefined;
            // Routine capacity wait is not loss of the current cut. Its original
            // expiry timer stays armed; invalidation or an unproved read still fails closed.
            const waitingOnCurrent = renewOnly && !invalidate && this.confirmation !== undefined && this.state.status === 'ready';
            if (this.inputGoal === undefined && !waitingOnCurrent)
                this.publish(FULL_READ_PENDING);
            else
                this.notify();
            if (this.cancelSlotRetry === undefined && !this.retryOnSettlement)
                this.arm();
            return;
        }
        this.inFlight++;
        const complete = () => { this.inFlight--; releaseSlot(); if (this.retryOnSettlement)
            void this.refresh(); };
        const request = new AbortController();
        this.controller = request;
        const summary = this.getSummary?.();
        this.requestTarget = summary !== undefined && permitsCollaboration(summary, this.sessionId) ? summaryInputIdentity(summary.value) : this.currentInputTarget();
        const deadline = Date.now() + FULL_READ_DEADLINE_MS, timeout = new Error('Session read timed out');
        this.deadline = deadline;
        const timer = setTimeout(() => request.abort(timeout), FULL_READ_DEADLINE_MS);
        const current = () => generation === this.generation && !this.closed && this.holds > 0;
        const observe = this.observedUnavailable ? undefined : this.readObserved;
        const baseline = this.state.status === 'ready' && (this.requestTarget === undefined || sameInputTarget(fullInputTarget(this.state.value), this.requestTarget))
            ? this.confirmation : undefined;
        const known = baseline?.token ?? undefined;
        let conditional = observe !== undefined, retryWithoutBaseline = false;
        try {
            const flight = (async () => {
                if (observe !== undefined) {
                    const result = await observe({ sessionId: this.sessionId, ...(known === undefined ? {} : { token: known }) }, request.signal);
                    if (result.ok || !['gateway/invocation-unavailable', 'gateway/method-unavailable'].includes(result.error.code))
                        return result;
                    // Only an unavailable endpoint (not denial, malformed data or carrier
                    // failure) means old Remote. Never dispatch after cancellation/deadline.
                    request.signal.throwIfAborted();
                    if (!current() || Date.now() >= deadline)
                        throw timeout;
                    conditional = false;
                    this.observedUnavailable = true;
                }
                return this.read(this.sessionId, request.signal);
            })();
            void flight.then(complete, complete);
            if (this.inputGoal !== undefined)
                this.notify();
            const result = await (0, read_wait_js_1.waitForAbort)(request.signal, () => flight);
            if (!current())
                return;
            if (Date.now() >= deadline)
                throw timeout;
            let value, token = null, unchanged = false;
            if (conditional) {
                const receipt = (0, remote_contract_js_1.parseObservedSessionEnvelope)(remoteValue(result));
                if (receipt.sessionId !== this.sessionId)
                    throw new Error('Full observation belongs to a different Session');
                token = receipt.token;
                if (receipt.status === 'unchanged') {
                    if (known === undefined || receipt.token !== known || baseline === undefined)
                        throw new Error('Full observation has no matching baseline');
                    if (Date.now() >= baseline.until) {
                        this.publish(FULL_CONFIRMATION_EXPIRED);
                        retryWithoutBaseline = true;
                        return;
                    }
                    if (this.confirmation !== baseline || this.state.status !== 'ready')
                        throw new Error('Full observation has no current baseline');
                    value = this.state.value;
                    unchanged = true;
                }
                else
                    value = decodeSession(receipt.snapshot, this.sessionId);
            }
            else
                value = decodeSession(remoteValue(result), this.sessionId);
            if (Date.now() >= deadline)
                throw timeout;
            this.deadline = undefined;
            if (this.inputGoal !== undefined && (!this.currentGoal(this.inputGoal) || !sameInputTarget(fullInputTarget(value), this.inputGoal))) {
                this.publish(FULL_INPUT_UNVERIFIED);
                return;
            }
            this.lastPolicy = value.policy;
            if (conditional)
                this.confirm(token);
            else
                this.clearConfirmation();
            if (!unchanged || !renewOnly)
                this.publish({ status: 'ready', value, error: null });
        }
        catch (error) {
            if (!current())
                return;
            this.deadline = undefined;
            this.publish(this.inputGoal !== undefined && !this.currentGoal(this.inputGoal) ? FULL_INPUT_UNVERIFIED
                : error === timeout || request.signal.reason === timeout ? FULL_READ_TIMEOUT
                    : isTemporaryFullTransport(error, conditional) ? FULL_READ_TEMPORARY : { status: 'unknown', value: null, error: errorText(error) });
        }
        finally {
            clearTimeout(timer);
            if (current() && retryWithoutBaseline) {
                this.controller = undefined;
                this.deadline = undefined;
                void this.refresh();
            }
            else if (current()) {
                const finishedInput = this.inputGoal !== undefined;
                this.inputGoal = this.requestTarget = undefined;
                this.controller = undefined;
                this.arm();
                if (finishedInput)
                    this.notify();
            }
        }
    };
    dispose() {
        this.closed = true;
        this.cancelRead();
        this.holds = 0;
        this.clearTimer();
        this.clearConfirmation();
        for (const unsubscribe of this.inputWitnesses.values())
            unsubscribe();
        this.inputWitnesses.clear();
        this.state = { status: 'unknown', value: null, error: 'Observer disposed' };
        this.listeners.clear();
    }
    cancelRead() {
        this.generation++;
        this.controller?.abort();
        this.controller = undefined;
        this.deadline = undefined;
        this.cancelSlotRetry?.();
        this.cancelSlotRetry = undefined;
        this.retryOnSettlement = false;
    }
    clearConfirmation() {
        if (this.expirationTimer !== undefined)
            clearTimeout(this.expirationTimer);
        this.expirationTimer = undefined;
        this.confirmation = undefined;
    }
    pollDelay() { return documentHidden() ? Math.max(this.intervalMs * 4, 30_000) : this.intervalMs; }
    confirm(token) {
        this.clearConfirmation();
        const confirmation = { token, until: Date.now() + Math.max(0, this.pollDelay()) + FULL_READ_DEADLINE_MS };
        this.confirmation = confirmation;
        const expire = () => {
            if (this.confirmation !== confirmation)
                return;
            const remaining = confirmation.until - Date.now();
            if (remaining > 0) {
                this.expirationTimer = setTimeout(expire, remaining);
                return;
            }
            this.publish(FULL_CONFIRMATION_EXPIRED);
        };
        this.expirationTimer = setTimeout(expire, confirmation.until - Date.now());
    }
    arm() {
        if (this.closed || this.holds === 0 || this.intervalMs <= 0)
            return;
        // Tab visibility is a polling hint, never a claim about viewport visibility.
        const delay = this.pollDelay();
        this.hiddenPollDue = delay > this.intervalMs ? Date.now() + this.intervalMs : undefined;
        this.timer = setTimeout(() => { void this.refresh(false, true); }, delay);
    }
    clearTimer() { if (this.timer !== undefined)
        clearTimeout(this.timer); this.timer = undefined; this.hiddenPollDue = undefined; }
    notify() { for (const listener of this.listeners)
        listener(); }
    publish(state) { if (state.status !== 'ready')
        this.clearConfirmation(); this.state = state; this.notify(); }
}
exports.SessionObserver = SessionObserver;
const SESSION_UNKNOWN = Object.freeze({ status: 'unknown', value: null, error: null });
const FULL_INPUT_UNVERIFIED = Object.freeze({ status: 'unknown', value: null, error: 'Input reading proof no longer matches' });
// Only registry-created lazy handles may share a lifetime. Weak keys neither retain
// Sessions nor add a second handle cache; each handle still reacquires the live entry.
const observationDomains = new WeakMap();
const inputNotPending = () => undefined;
const inputObservationPorts = new WeakMap();
/** Faces carry lazy handles, never bare evictable observers. A render-to-effect gap and
 * even a previously evicted native face can reacquire the single current Session entry.
 * TTL is checked on registry activity; the last full holder already clears its snapshot.
 * Only transient UI metadata is evicted, never durable records or model consumption. */
class SessionObserverCache {
    read;
    intervalMs;
    idleTtlMs;
    maxIdle;
    getSummary;
    readObserved;
    entries = new Map();
    closed = false;
    pending = 0;
    waiting = new Set();
    visibilityDocument = typeof document === 'undefined' ? undefined : document;
    onVisibility = () => {
        if (!documentHidden())
            for (const entry of this.entries.values())
                entry.observer.catchUpVisible();
    };
    takeReadSlot = () => {
        if (this.pending >= MAX_FULL_FLIGHTS)
            return undefined;
        this.pending++;
        return () => {
            this.pending--;
            const next = this.waiting.values().next().value;
            if (next !== undefined) {
                this.waiting.delete(next);
                next();
            }
        };
    };
    waitForReadSlot = (retry) => {
        this.waiting.add(retry);
        return () => { this.waiting.delete(retry); };
    };
    constructor(read, intervalMs = 5000, idleTtlMs = 60_000, maxIdle = 64, getSummary, readObserved) {
        this.read = read;
        this.intervalMs = intervalMs;
        this.idleTtlMs = idleTtlMs;
        this.maxIdle = maxIdle;
        this.getSummary = getSummary;
        this.readObserved = readObserved;
        this.visibilityDocument?.addEventListener('visibilitychange', this.onVisibility);
    }
    get size() { return this.entries.size; }
    observe(sessionId) {
        nonempty(sessionId);
        const acquire = (action) => {
            if (this.closed)
                throw new Error('Session observer cache has been disposed');
            this.prune();
            let entry = this.entries.get(sessionId);
            if (entry === undefined) {
                const observer = new SessionObserver(sessionId, this.read, this.intervalMs, this.takeReadSlot, this.waitForReadSlot, () => this.getSummary?.(sessionId), this.readObserved);
                entry = { observer, active: 0, idleSince: Date.now() };
                this.entries.set(sessionId, entry);
            }
            entry.active++;
            const cleanup = action(entry.observer), held = entry;
            let released = false;
            return () => { if (released)
                return; released = true; cleanup(); if (--held.active === 0)
                held.idleSince = Date.now(); this.prune(); };
        };
        const handle = { sessionId,
            getSnapshot: () => this.entries.get(sessionId)?.observer.getSnapshot() ?? SESSION_UNKNOWN,
            getDisplay: () => this.entries.get(sessionId)?.observer.getDisplay(),
            subscribe: listener => acquire(observer => observer.subscribe(listener)), retain: () => acquire(observer => observer.retain()),
            refresh: async () => { await this.entries.get(sessionId)?.observer.refresh(); },
        };
        observationDomains.set(handle, this);
        inputObservationPorts.set(handle, { watch: (summary, identity, version) => acquire(observer => observer.watchInput(summary, identity, version)),
            pending: () => this.entries.get(sessionId)?.observer.pendingInput() });
        return handle;
    }
    refreshAll(invalidate = false) { for (const entry of this.entries.values())
        if (entry.active > 0)
            void entry.observer.refresh(invalidate); }
    dispose() {
        if (this.closed)
            return;
        this.closed = true;
        this.visibilityDocument?.removeEventListener('visibilitychange', this.onVisibility);
        this.waiting.clear();
        for (const entry of this.entries.values())
            entry.observer.dispose();
        this.entries.clear();
    }
    prune() {
        // A noncooperative transport keeps the entry pinned within the mount-wide budget.
        const idle = [...this.entries].filter(([, entry]) => entry.active === 0 && entry.observer.pending === 0).sort((a, b) => a[1].idleSince - b[1].idleSince);
        for (let i = 0; i < idle.length; i++) {
            const [id, entry] = idle[i];
            if (Date.now() - entry.idleSince >= this.idleTtlMs || idle.length - i > this.maxIdle) {
                entry.observer.dispose();
                this.entries.delete(id);
            }
        }
    }
}
exports.SessionObserverCache = SessionObserverCache;
const SUMMARY_UNKNOWN = Object.freeze({ status: 'unknown', value: null, error: null });
const SUMMARY_READ_DEADLINE_MS = 10_000;
const SUMMARY_TIMEOUT = Object.freeze({ status: 'unknown', value: null, error: 'Summary read timed out' });
const SUMMARY_EXPIRED = Object.freeze({ status: 'unknown', value: null, error: 'Summary confirmation expired' });
function boundedSummaryBytes(value) {
    const text = JSON.stringify(value);
    if (typeof text !== 'string' || new TextEncoder().encode(text).byteLength > remote_contract_js_1.SUMMARY_RESPONSE_LIMIT)
        throw new Error('Summary batch exceeds its byte budget');
}
/** A lightweight handle, not a second per-Session timer. Old handles route back through the
 * shared registry after idle eviction, so a native injected face cannot retain a dead observer. */
class SummaryObserver {
    sessionId;
    scheduler;
    constructor(sessionId, scheduler) {
        this.sessionId = sessionId;
        this.scheduler = scheduler;
        observationDomains.set(this, scheduler);
    }
    getSnapshot = () => this.scheduler.snapshot(this.sessionId);
    getCurrentVersion = () => this.scheduler.currentVersion(this.sessionId);
    getDisplay = () => this.scheduler.display(this.sessionId);
    getConfigurationRevision = () => this.scheduler.configurationRevision(this.sessionId);
    subscribe = (listener) => this.scheduler.subscribe(this.sessionId, listener);
    retain = (priority) => this.scheduler.retain(this.sessionId, priority);
    refresh = () => this.scheduler.refresh(this.sessionId);
}
exports.SummaryObserver = SummaryObserver;
/** One scheduler per mounted plugin namespace: 32 identities per batch, two requests in flight,
 * one timer, and no host Session activation. Only mounted holders become query work. */
class SummaryScheduler {
    read;
    intervalMs;
    idleTtlMs;
    maxIdle;
    entries = new Map();
    flights = new Set();
    sequence = 0;
    timer;
    closed = false;
    hidden = documentHidden();
    foregroundSeats = 0;
    contestedTurn = 'input';
    onVisibility = () => {
        const hidden = documentHidden();
        if (hidden === this.hidden)
            return;
        this.hidden = hidden;
        const now = Date.now();
        if (!hidden) {
            // Timers can have been suspended while hidden. Honor each existing deadline
            // before deciding which requests are still useful on return.
            for (const flight of this.flights)
                this.expireFlight(flight, now);
            for (const entry of this.entries.values())
                if (entry.holds > 0) {
                    // The hidden cadence must not extend a confirmation once it is visible.
                    if (entry.state.status === 'ready')
                        entry.readyUntil = Math.min(entry.readyUntil, entry.confirmedAt + this.delay(entry) + SUMMARY_READ_DEADLINE_MS);
                    this.expireConfirmation(entry, now);
                    if (entry.holds === 0)
                        continue;
                    const flight = entry.flight;
                    if (flight !== undefined) {
                        const sharesBatch = this.isForeground(entry) && flight.members.length > 1;
                        if (!sharesBatch && !flight.controller.signal.aborted)
                            continue;
                        // Only detach the logical result. The original transport may still
                        // serve list members and occupies its physical slot until settlement.
                        entry.flight = undefined;
                        if (!flight.members.some(member => this.current(member, flight)))
                            flight.controller.abort();
                    }
                    entry.due = now;
                }
            this.arm();
            return;
        }
        for (const entry of this.entries.values())
            if (entry.holds > 0) {
                this.expireConfirmation(entry, now);
                // A hidden document may use the slower cadence, but visibility toggling
                // cannot keep extending a confirmation from the same original receipt.
                if (entry.state.status === 'ready')
                    entry.readyUntil = entry.confirmedAt + this.delay(entry) + SUMMARY_READ_DEADLINE_MS;
                if (entry.flight === undefined)
                    entry.due = Math.max(entry.due, now + 30_000);
            }
        this.arm();
    };
    constructor(read, intervalMs = 5000, idleTtlMs = 60_000, maxIdle = 64) {
        this.read = read;
        this.intervalMs = intervalMs;
        this.idleTtlMs = idleTtlMs;
        this.maxIdle = maxIdle;
        if (typeof document !== 'undefined')
            document.addEventListener('visibilitychange', this.onVisibility);
    }
    get size() { return this.entries.size; }
    observe(sessionId) { nonempty(sessionId); return this.entries.get(sessionId)?.handle ?? new SummaryObserver(sessionId, this); }
    snapshot(sessionId) {
        const entry = this.entries.get(sessionId), flight = entry?.flight;
        // Promise continuations and renders can run before a suspended timer. Do not
        // mutate or notify from the external-store getter; the deadline pump does that.
        if (entry === undefined)
            return SUMMARY_UNKNOWN;
        const now = Date.now();
        if (entry.state !== SUMMARY_EXPIRED && flight !== undefined && !flight.expired && now >= flight.deadline
            && flight.members.some(member => member.entry === entry && this.attached(member, flight)))
            return SUMMARY_TIMEOUT;
        return now >= entry.readyUntil ? SUMMARY_EXPIRED : entry.state;
    }
    display(sessionId) { return this.entries.get(sessionId)?.display; }
    currentVersion(sessionId) { return this.snapshot(sessionId).status === 'ready' ? this.entries.get(sessionId)?.version : undefined; }
    configurationRevision(sessionId) { return this.entries.get(sessionId)?.policyRevision; }
    subscribe(sessionId, listener) {
        const entry = this.entry(sessionId);
        entry.listeners.add(listener);
        return () => { entry.listeners.delete(listener); this.prune(); };
    }
    retain(sessionId, priority = 'background') {
        if (this.closed)
            throw new Error('Summary scheduler has been disposed');
        const entry = this.entry(sessionId);
        if (priority === 'foreground') {
            entry.foregroundHolds++;
            this.foregroundSeats++;
        }
        if (entry.holds++ === 0) {
            entry.lifetime++;
            entry.generation++;
            entry.due = Date.now();
            this.publish(entry, SUMMARY_UNKNOWN);
            this.arm();
        }
        let released = false;
        return () => {
            if (released || this.closed)
                return;
            released = true;
            if (priority === 'foreground') {
                entry.foregroundHolds--;
                // A new foreground cohort can take one extra turn, never erase a turn it already bypassed.
                if (--this.foregroundSeats === 0 && this.contestedTurn === 'list')
                    this.contestedTurn = 'input-handoff';
            }
            if (--entry.holds === 0) {
                entry.generation++;
                entry.state = SUMMARY_UNKNOWN;
                this.clearConfirmation(entry);
                entry.failures = 0;
                entry.idleSince = Date.now();
                // End the logical attachment, not the physical transport. The next holder
                // can use another slot, and old members cannot fail or detach the new read.
                const flight = entry.flight;
                entry.flight = undefined;
                if (flight !== undefined && !flight.members.some(member => this.current(member, flight)))
                    flight.controller.abort();
                this.prune();
                this.arm();
            }
        };
    }
    refresh(sessionId, invalidate = false) {
        if (this.closed)
            return;
        for (const entry of this.entries.values())
            if (entry.holds > 0 && (sessionId === undefined || entry.sessionId === sessionId)) {
                entry.generation++;
                entry.due = Date.now();
                if (invalidate) {
                    this.clearConfirmation(entry);
                    this.publish(entry, SUMMARY_UNKNOWN);
                }
            }
        for (const flight of this.flights)
            if (!flight.members.some(member => this.current(member, flight)))
                flight.controller.abort();
        this.arm();
    }
    dispose() {
        this.closed = true;
        this.clearTimer();
        if (typeof document !== 'undefined')
            document.removeEventListener('visibilitychange', this.onVisibility);
        for (const flight of this.flights)
            flight.controller.abort();
        for (const entry of this.entries.values()) {
            entry.generation++;
            entry.state = SUMMARY_UNKNOWN;
            entry.listeners.clear();
            entry.holds = 0;
        }
        this.entries.clear();
    }
    entry(sessionId) {
        let entry = this.entries.get(sessionId);
        if (entry === undefined) {
            this.prune();
            entry = { sessionId, handle: new SummaryObserver(sessionId, this), listeners: new Set(), state: SUMMARY_UNKNOWN, display: undefined, policyRevision: undefined, version: undefined,
                holds: 0, foregroundHolds: 0, lifetime: 0, generation: 0, failures: 0, served: 0, due: Infinity, confirmedAt: 0, readyUntil: Infinity, idleSince: Date.now(), flight: undefined };
            this.entries.set(sessionId, entry);
        }
        return entry;
    }
    prune() {
        const idle = [...this.entries.values()].filter(entry => entry.holds === 0 && entry.listeners.size === 0 && entry.flight === undefined).sort((a, b) => a.idleSince - b.idleSince);
        for (let i = 0; i < idle.length; i++) {
            const entry = idle[i];
            if (Date.now() - entry.idleSince >= this.idleTtlMs || idle.length - i > this.maxIdle)
                this.entries.delete(entry.sessionId);
        }
    }
    clearTimer() { if (this.timer !== undefined)
        clearTimeout(this.timer); this.timer = undefined; }
    arm() {
        this.clearTimer();
        if (this.closed)
            return;
        let next = Infinity;
        for (const flight of this.flights)
            if (!flight.expired && flight.members.some(member => this.attached(member, flight)))
                next = Math.min(next, flight.deadline);
        for (const entry of this.entries.values())
            if (entry.holds > 0) {
                next = Math.min(next, entry.readyUntil);
                if (this.flights.size < 2 && entry.flight === undefined)
                    next = Math.min(next, entry.due);
            }
        if (Number.isFinite(next))
            this.timer = setTimeout(() => this.pump(), Math.max(0, next - Date.now()));
    }
    isForeground(entry) { return !this.hidden && entry.foregroundHolds > 0; }
    dueBatch(now) {
        const due = [...this.entries.values()].filter(entry => entry.holds > 0 && entry.flight === undefined && entry.due <= now).sort((a, b) => a.due - b.due || a.served - b.served);
        const foreground = due.find(entry => this.isForeground(entry));
        if (foreground === undefined) {
            this.contestedTurn = 'input';
            return due.slice(0, remote_contract_js_1.SUMMARY_BATCH_LIMIT);
        }
        // Isolate the input from slow list members. Give the list the next contested
        // slot, except for one genuine handoff; two input polls always exhaust the round.
        const background = due.filter(entry => !this.isForeground(entry));
        if (background.length === 0) {
            this.contestedTurn = 'input';
            return [foreground];
        }
        if (this.contestedTurn === 'input' || this.contestedTurn === 'input-handoff') {
            this.contestedTurn = this.contestedTurn === 'input' ? 'list' : 'list-mandatory';
            return [foreground];
        }
        this.contestedTurn = 'input';
        return background.slice(0, remote_contract_js_1.SUMMARY_BATCH_LIMIT);
    }
    pump() {
        this.clearTimer();
        if (this.closed)
            return;
        for (const flight of this.flights)
            this.expireFlight(flight);
        const now = Date.now();
        for (const entry of this.entries.values())
            if (entry.holds > 0)
                this.expireConfirmation(entry, now);
        while (this.flights.size < 2) {
            const startedAt = Date.now(), deadline = startedAt + SUMMARY_READ_DEADLINE_MS;
            const entries = this.dueBatch(startedAt);
            if (entries.length === 0)
                break;
            const members = entries.map(entry => ({ entry, lifetime: entry.lifetime, generation: entry.generation,
                version: entry.readyUntil <= startedAt || (this.isForeground(entry) && entry.readyUntil < deadline) ? undefined : entry.version }));
            const flight = { controller: new AbortController(), members, deadline, expired: false };
            for (const entry of entries) {
                entry.flight = flight;
                entry.due = Infinity;
                entry.served = ++this.sequence;
            }
            this.flights.add(flight);
            void this.run(flight);
        }
        this.prune();
        this.arm();
    }
    attached(member, flight) {
        return !this.closed && this.entries.get(member.entry.sessionId) === member.entry && member.entry.holds > 0 && member.entry.lifetime === member.lifetime && member.entry.flight === flight;
    }
    current(member, flight) {
        return this.attached(member, flight) && member.entry.generation === member.generation;
    }
    clearConfirmation(entry) { entry.version = undefined; entry.readyUntil = Infinity; }
    expireConfirmation(entry, now) {
        if (now < entry.readyUntil)
            return;
        this.clearConfirmation(entry);
        // Expiry is not a transport failure. Preserve the waiting row's original
        // refresh priority so it can recover as soon as a physical slot is free.
        this.publish(entry, SUMMARY_EXPIRED);
    }
    expireFlight(flight, now = Date.now()) {
        if (!flight.expired && now >= flight.deadline) {
            flight.expired = true;
            flight.controller.abort();
            // The physical transport remains tracked until run() settles. A new hold
            // lifetime is not attached to the old transport for timeout/backoff.
            for (const member of flight.members)
                if (this.attached(member, flight))
                    this.fail(member.entry, SUMMARY_TIMEOUT);
        }
        return flight.expired;
    }
    delay(entry) { return Math.max(this.hidden ? 30_000 : 0, entry.failures === 0 ? this.intervalMs : Math.min(60_000, this.intervalMs * 2 ** Math.min(entry.failures - 1, 10))); }
    fail(entry, state) {
        entry.failures++;
        this.clearConfirmation(entry);
        entry.due = Date.now() + this.delay(entry);
        if (state !== SUMMARY_TIMEOUT || entry.state !== SUMMARY_EXPIRED)
            this.publish(entry, state);
    }
    failWith(entry, error) { this.fail(entry, { status: 'unknown', value: null, error: errorText(error) }); }
    publish(entry, state) { entry.state = state; for (const listener of entry.listeners)
        listener(); }
    async run(flight) {
        try {
            const request = (0, remote_contract_js_1.parseSessionSummaryRequest)({ sessions: flight.members.map(member => ({ sessionId: member.entry.sessionId, ...(member.version === undefined ? {} : { version: member.version }) })) });
            boundedSummaryBytes(request);
            const value = remoteValue(await this.read(request, flight.controller.signal));
            if (this.closed || this.expireFlight(flight))
                return;
            boundedSummaryBytes(value);
            const batch = (0, remote_contract_js_1.parseSessionSummaryBatch)(value), expected = new Set(flight.members.map(member => member.entry.sessionId));
            if (batch.rows.length !== expected.size || batch.rows.some(row => !expected.has(row.sessionId)))
                throw new Error('Summary batch does not match requested Sessions');
            const confirmedAt = Date.now();
            if (this.expireFlight(flight, confirmedAt))
                return;
            for (const member of flight.members) {
                if (!this.current(member, flight))
                    continue;
                const row = batch.rows.find(row => row.sessionId === member.entry.sessionId), entry = member.entry;
                this.expireConfirmation(entry, confirmedAt);
                if (!this.current(member, flight))
                    continue;
                if (row.status === 'unavailable') {
                    this.failWith(entry, row.reason);
                    continue;
                }
                if (row.status === 'unchanged' && (member.version !== row.version || entry.version !== row.version || entry.state.status !== 'ready')) {
                    // A timely, matching conditional receipt cannot reconstruct an expired base.
                    // The original version is gone, so this schedules exactly one unconditional read.
                    if (member.version === row.version && entry.state === SUMMARY_EXPIRED)
                        entry.due = confirmedAt;
                    else
                        this.failWith(entry, new Error('Unchanged summary has no matching current base'));
                    continue;
                }
                entry.failures = 0;
                entry.confirmedAt = confirmedAt;
                entry.due = confirmedAt + this.delay(entry);
                entry.readyUntil = entry.due + SUMMARY_READ_DEADLINE_MS;
                if (row.status === 'current') {
                    entry.version = row.version;
                    entry.display = row.summary.policy.display;
                    entry.policyRevision = row.summary.policy.configurationRevision;
                    this.publish(entry, { status: 'ready', value: row.summary, error: null });
                }
            }
        }
        catch (error) {
            const cancelled = flight.controller.signal.aborted && typeof error === 'object' && error !== null
                && (('code' in error && error.code === 'gateway/cancelled') || ('name' in error && error.name === 'AbortError'));
            // Real failures invalidate attached holders even after supersession; intentional
            // cancellation and an already-published timeout must not become another UI error.
            if (!this.closed && !this.expireFlight(flight) && !cancelled)
                for (const member of flight.members)
                    if (this.attached(member, flight))
                        this.failWith(member.entry, error);
        }
        finally {
            this.flights.delete(flight);
            for (const member of flight.members)
                if (member.entry.flight === flight)
                    member.entry.flight = undefined;
            this.prune();
            this.arm();
        }
    }
}
exports.SummaryScheduler = SummaryScheduler;
/** Changes a draft only. undefined deletes a leaf and restores inheritance. */
function setPolicyLeaf(intent, workspaceId, field, value) {
    return setPolicyLeaves(intent, workspaceId, [[field, value]]);
}
/** Apply a shortcut to one scope atomically, without rebuilding unrelated overrides per tool. */
function setPolicyLeaves(intent, workspaceId, changes) {
    const patch = object(structuredClone((0, policy_js_1.policyPatch)(intent, workspaceId)));
    for (const [field, value] of changes) {
        const [group, key] = field.split('.');
        if (group === undefined || key === undefined)
            throw new Error('Invalid policy field');
        const leaf = { ...(patch[group] === undefined ? {} : object(patch[group])) };
        if (value === undefined)
            delete leaf[key];
        else
            leaf[key] = value;
        if (Object.keys(leaf).length)
            patch[group] = leaf;
        else
            delete patch[group];
    }
    const overrides = { ...intent.workspaceOverrides };
    if (workspaceId !== null) {
        if (Object.keys(patch).length)
            Object.defineProperty(overrides, workspaceId, { value: patch, enumerable: true, configurable: true });
        else
            delete overrides[workspaceId];
    }
    return (0, policy_js_1.parsePolicyIntent)({ extensionEnabled: intent.extensionEnabled, defaults: workspaceId === null ? patch : intent.defaults, workspaceOverrides: overrides });
}
function ownLeaf(intent, workspaceId, field) {
    const [group, key] = field.split('.');
    const patch = (0, policy_js_1.policyPatch)(intent, workspaceId);
    if (group === undefined || key === undefined)
        return undefined;
    const row = object(patch)[group];
    return row === undefined ? undefined : object(row)[key];
}
async function savePolicyDraft(remote, draft, expectedRevision) {
    const intent = { ...(0, policy_js_1.parsePolicyIntent)(draft), policyVersion: 2 };
    return (0, policy_js_1.parsePolicySnapshot)(remoteValue(await remote.savePolicy(intent, expectedRevision)));
}
/** Policy-only impact snapshot: never an invented execution or convergence receipt. */
function policyDraftImpact(saved, draft, workspaceId, verified) {
    const scope = workspaceId ?? 'global-preview';
    const old = (0, policy_js_1.resolvePolicy)({ ...saved, workspaceOverrides: workspaceId === null ? {} : saved.workspaceOverrides }, scope, verified);
    const { policyVersion: _wire, ...protectedDraft } = (0, policy_js_1.protectSkillsTransition)(saved, draft);
    const next = (0, policy_js_1.resolvePolicy)({ ...protectedDraft, revision: saved.revision, workspaceOverrides: workspaceId === null ? {} : protectedDraft.workspaceOverrides }, scope, verified);
    const changes = [];
    const add = (field, before, after) => { if (JSON.stringify(before) !== JSON.stringify(after))
        changes.push({ field, before, after }); };
    add('extensionEnabled', old.extensionEnabled, next.extensionEnabled);
    add('skills.enabled', { value: old.skillsEnabled, source: old.sources['skills.enabled'] }, { value: next.skillsEnabled, source: next.sources['skills.enabled'] });
    add('skills.persistentUse', { value: old.persistentUse.requested, source: old.sources['skills.persistentUse'] }, { value: next.persistentUse.requested, source: next.sources['skills.persistentUse'] });
    for (const key of ['mode', 'preference']) {
        const field = `recovery.${key}`;
        add(field, { value: old.recovery[key], source: old.sources[field] }, { value: next.recovery[key], source: next.sources[field] });
    }
    add('workspace.enabled', { value: old.workspaceEnabled, source: old.sources['workspace.enabled'] }, { value: next.workspaceEnabled, source: next.sources['workspace.enabled'] });
    add('workspace.decisionOnly', { value: old.decisionOnly, source: old.sources['workspace.decisionOnly'] }, { value: next.decisionOnly, source: next.sources['workspace.decisionOnly'] });
    add('collaborationEnabled', old.collaborationEnabled, next.collaborationEnabled);
    for (const name of policy_js_1.TOOL_NAMES) {
        const field = toolField(name);
        add(field, { value: old.tools[name], source: old.sources[field] }, { value: next.tools[name], source: next.sources[field] });
    }
    for (const feature of policy_js_1.FEATURE_NAMES)
        add(feature + '.enabled', { value: old.features[feature], source: old.sources[(feature + '.enabled')] }, { value: next.features[feature], source: next.sources[(feature + '.enabled')] });
    for (const key of ['ticketWindowSize', 'runningSubagentLimit'])
        add('windows.' + key, { value: old.windows[key], source: old.sources[('windows.' + key)] }, { value: next.windows[key], source: next.sources[('windows.' + key)] });
    if (workspaceId !== null)
        add('windows.injectT', { value: old.windows.injectT, source: old.sources['windows.injectT'] }, { value: next.windows.injectT, source: next.sources['windows.injectT'] });
    add('pendingDecisions.interactionMode', { value: old.pendingDecisions.interactionMode, source: old.sources['pendingDecisions.interactionMode'] }, { value: next.pendingDecisions.interactionMode, source: next.sources['pendingDecisions.interactionMode'] });
    for (const key of policy_js_1.DISPLAY_NAMES)
        add('display.' + key, { value: old.display[key], source: old.sources[('display.' + key)] }, { value: next.display[key], source: next.sources[('display.' + key)] });
    return { readRevision: saved.revision, scope: workspaceId ?? 'global-defaults', changes, executionEffects: 'Intent only. Existing obligations/executions remain; inspect the authorized Session snapshot for actual usage/convergence.' };
}
function intentOf(snapshot) { return (0, policy_js_1.parsePolicyIntent)({ extensionEnabled: snapshot.extensionEnabled, defaults: snapshot.defaults, workspaceOverrides: snapshot.workspaceOverrides }); }
/** Preserve mounted lifetimes across injection closures, never across registries or Sessions.
 * The incoming port is evaluated every render, so a replacement callback is not frozen. */
function useStableObservation(incoming) {
    const domain = observationDomains.get(incoming) ?? incoming;
    const [held, setHeld] = (0, react_1.useState)(() => ({ domain, observer: incoming, key: 0 }));
    if (held.domain !== domain || held.observer.sessionId !== incoming.sessionId) {
        const next = { domain, observer: incoming, key: held.key + 1 };
        setHeld(next);
        return next;
    }
    return held;
}
function useObservation(incoming) {
    const { observer } = useStableObservation(incoming);
    (0, react_1.useEffect)(() => observer.retain(), [observer]);
    return (0, react_1.useSyncExternalStore)(observer.subscribe, observer.getSnapshot, observer.getSnapshot);
}
const panelStyle = { boxSizing: 'border-box', padding: '16px', height: '100%', width: '100%', maxWidth: '100%', minWidth: 0, overflow: 'auto', minHeight: 0, overflowWrap: 'anywhere', textAlign: 'left' };
function diagnostic(message) { return (0, react_1.createElement)('p', { role: 'status' }, message); }
function pretty(value) { return (0, react_1.createElement)('pre', { style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } }, JSON.stringify(value, null, 2)); }
/** Structural capability check: older hosts keep reading without an InputActions dependency. */
function decisionInputActions(value) {
    if (value === null || typeof value !== 'object')
        return null;
    const actions = value;
    return typeof actions.captureInsertion === 'function' && typeof actions.insertText === 'function' ? actions : null;
}
function decisionTemplateAccess(props, view, display, extra = () => true) {
    const identity = decisionReadingIdentity(view);
    return { actions: decisionInputActions(props.inputActions), current: row => {
            const latest = props.observer.getSnapshot();
            if (!extra() || latest.status !== 'ready' || props.sessionId !== props.observer.sessionId || latest.value.sessionId !== props.sessionId || latest.value.policy.collaborationEnabled !== true
                || display !== null && (!latest.value.policy.display[display] || props.observer.getDisplay()?.[display] === false) || decisionReadingIdentity(latest.value) !== identity)
                return false;
            const current = inputRecords(latest.value)?.decisions.find(item => decisionRecordKey(item) === decisionRecordKey(row));
            return current !== undefined && current.revision === row.revision && isPendingUserDecision(current);
        } };
}
function useSummaryObservation(incoming, priority = 'background') {
    const { observer } = useStableObservation(incoming);
    (0, react_1.useEffect)(() => observer.retain(priority), [observer, priority]);
    return (0, react_1.useSyncExternalStore)(observer.subscribe, observer.getSnapshot, observer.getSnapshot);
}
function permitsCollaboration(observation, sessionId) {
    return observation.status === 'ready' && observation.value.sessionId === sessionId && observation.value.policy.collaborationEnabled === true;
}
function permitsSummaryDisplay(observation, sessionId, display, identity) {
    return observation.status === 'ready' && permitsCollaboration(observation, sessionId) && observation.value.policy.display[display]
        && (identity === undefined || summaryReadingIdentity(observation.value) === identity);
}
function verifiedInputTarget(summary, sessionId, requireInputDisplay = true) {
    const proof = summary.getSnapshot();
    if (summary.sessionId !== sessionId || !permitsCollaboration(proof, sessionId) || requireInputDisplay && !proof.value.policy.display.inputSummary)
        return undefined;
    return { ...summaryInputIdentity(proof.value), summary };
}
function countText(value) { return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? String(value) : '未知'; }
function capacityText(value) { return value === null ? '未配置' : typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? String(value) : '未知'; }
/** T is explicit bookkeeping; S tracking is not proof that all runtime work is known. */
/** State the published outcome; 'unobservable' reads as unobservable, never as a cause. */
function nativeStopText(row, t = zh => zh) {
    const where = row.sessionId + (row.turn === null ? '' : t(' 第', ' turn ') + row.turn + t('回合', ''));
    const outcome = row.outcome === 'unobservable'
        ? t('结局不可观测（无可读 turn/end', 'Outcome unobservable (no readable turn/end') + (row.evidence !== null && row.evidence.seq !== null ? t('；最后观测 seq ', '; last observed seq ') + row.evidence.seq : '') + t('）', ')')
        : row.outcome === 'error' ? t('回合失败', 'Turn failed') + (row.diagnostic === null ? '' : t('（', ' (') + row.diagnostic + t('）', ')'))
            : row.outcome === 'interrupted' ? t('回合从未正常结束（崩溃或强制停止）', 'Turn ended abnormally (crash or force stop)')
                : row.outcome === 'aborted' ? t('回合被取消', 'Turn cancelled') + (row.cancelCause === null ? t('（取消原因不可观测）', ' (cause unobservable)') : t('（原因 ', ' (cause ') + row.cancelCause + t('）', ')'))
                    : t('结局 ', 'Outcome ') + row.outcome;
    const lane = row.lane !== null && row.lane.workflowId !== null ? t('（lane ', ' (lane ') + row.lane.workflowId + (row.lane.localTicketId === null ? '' : '/' + row.lane.localTicketId) + t('）', ')') : '';
    return where + t('：', ': ') + outcome + lane;
}
/** One native execution row; observed/inferred labels never become completion proof. */
function nativeExecutionText(row, t = zh => zh) {
    const outcome = row.outcome === null ? '' : t(' · 结局 ', ' · outcome ') + row.outcome;
    // The header is a recorded source value. It does not prove the effective initial directory.
    const headerCwd = row.headerCwd === null ? '' : t(' · header cwd（来源值，不证明实际初始目录）', ' · header cwd (reported, not proof of initial directory) ') + row.headerCwd;
    const lane = row.lane === null ? '' : t(' · lane（inferred）', ' · lane (inferred) ') + String(row.lane.workflowId ?? t('无工作流', 'No workflow'))
        + (row.lane.ticketIds.length === 0 ? '' : '/' + row.lane.ticketIds.join(','));
    return row.sessionId + ' · ' + row.state + outcome + t(' · 活动 ', ' · activity ') + row.activity + headerCwd + lane;
}
function hasKnownNativeRunningTotal(windows) {
    return windows.S.countKnown === true && windows.capability === 'cooperative';
}
function windowSummary(windows, health = [], t = zh => zh) {
    if (windows === null || health.some(row => row.scope === 'windows' && row.status === 'unknown'))
        return [t('T 未知', 'T unknown'), t('S 未知', 'S unknown')];
    const signed = (value) => typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : t('未知', 'Unknown');
    const reference = (usage) => '/' + (usage.capacity === null ? t('未配置', 'Not configured') : capacityText(usage.capacity)) + t(' · 超出 ', ' · Over by ') + countText(usage.overage) + t(' · 差额 ', ' · Gap ') + signed(usage.gap);
    const T = 'T ' + countText(windows.T.used) + reference(windows.T);
    // Depth is a structural fact of the native count, so it rides with the number it decomposes;
    // a source that cannot measure depth prints nothing rather than a fabricated 0.
    const depthText = (usage) => {
        const depth = usage.depth;
        if (depth === null || depth === undefined)
            return '';
        return t('（直接 ', ' (direct ') + countText(depth.direct) + t(' · 更深 ', ' · deeper ') + countText(depth.deeper)
            + (depth.unknown === 0 ? '' : t(' · 深度未知 ', ' · unknown depth ') + countText(depth.unknown)) + t('）', ')');
    };
    const knownS = hasKnownNativeRunningTotal(windows);
    const S = knownS ? 'S ' + countText(windows.S.used) + depthText(windows.S) + reference(windows.S)
        : t('S 在跑 ', 'S running ') + countText(windows.S.used) + depthText(windows.S) + reference(windows.S) + t('（下界） · 总数未知', ' (lower bound) · total unknown');
    return [T, S];
}
function WindowProjection(props) {
    const t = props.t ?? (zh => zh);
    const failed = props.view.health.find(row => row.scope === 'windows' && row.status === 'unknown');
    const windows = props.view.windows;
    if (failed || windows === null)
        return diagnostic(t('窗口观测未知：', 'Window status unknown: ') + (failed?.reason ?? t('未返回 T/S；不是 0 或默认容量', 'No T/S data; neither zero nor default capacity')));
    const stops = props.view.nativeStops ?? [];
    const executions = props.view.nativeExecutions ?? [];
    const executionHealth = props.view.health.find(row => row.scope === 'native-executions');
    return (0, react_1.createElement)('section', { 'aria-label': t('窗口观测', 'Window observations') }, diagnostic(t('T/S 是参考值，不是硬名额；超出或统计未知不拒绝派发，也不要求额外审批。', 'T/S are references, not hard limits. Exceeding them or missing counts does not block dispatch or require extra approval.')), (0, react_1.createElement)('div', { key: decisionReadingIdentity(props.view), 'aria-label': t('T 占位明细', 'T occupancy details') }, (0, react_1.createElement)('h4', null, t('T 占位明细', 'T occupancy details')), inputTicketDetails(props.view, t)), diagnostic(t('S 是宿主的实时运行状态（当前 Agent.status 为 running 的后代子代理；idle 常驻子代理不算在跑）；countKnown 为 false 时它是明示下界（总数未知），available 只是参考余量，不是全机可派发数量。S.depth 按到本会话的边距分解：direct（1 级）、deeper（2 级及更深）、unknown（父链不可测量），三者恒等于 S.used；depth.levels 给出各层精确计数，depth 为 null 表示来源无法测量深度。宿主的活动子代理名额按 continuable 血缘共用一个池，孙代与直接子代消耗同一个名额。', 'S counts running descendants, not idle agents. If countKnown is false, this is a lower bound. Available capacity is a reference, not host-wide free slots. Direct, deeper and unknown depths sum to S.used. Levels gives counts by depth; null depth means unavailable. All generations share the same pool.')), ...(props.view.nativeCount?.reestablished === true ? [diagnostic(t('S 计数已由新 runtime 依据实时事实重建（前一个 ', 'S was rebuilt from live observations (previous runtime ') + String(props.view.nativeCount.previousRuntimeId) + t('），不是未归因的消失。', '), not an unexplained loss.'))] : []), ...(stops.length > 0 ? [diagnostic(t('原生子代理结局待处理：', 'Native subagent outcomes pending: ') + stops.map(row => nativeStopText(row, t)).join(t('；', '; ')) + t('。每项对应一个子代理回合的宿主公开结局或明示不可观测；子代理重新运行或其结束回执到达后清除。', '. Each outcome is host-reported or explicitly unobservable. Cleared on rerun or receipt of the end event.'))] : []), ...(executionHealth?.status === 'unknown' ? [diagnostic(t('原生执行事实未知：', 'Native execution data unknown: ') + (executionHealth.reason ?? t('宿主未返回该类别', 'Not returned by the host')))] : []), ...(executionHealth?.status === 'restricted' ? [diagnostic(t('原生执行事实受限：', 'Native execution data restricted: ') + (executionHealth.reason ?? t('仅协调者可读取', 'Coordinator only')))] : []), ...(executions.length > 0 ? [(0, react_1.createElement)('div', { 'aria-label': t('原生执行事实', 'Native execution data') }, diagnostic(t('原生执行事实 ', 'Native executions: ') + executions.length + t(' 行（native-observed；lane=inferred；header cwd 是来源值，不证明实际初始目录；不是任务完成证明）', ' rows (native-observed; inferred lane; header cwd does not prove initial directory or task completion)')), executions.map(row => (0, react_1.createElement)('p', { key: row.sessionId, role: 'status' }, nativeExecutionText(row, t))))] : []), diagnostic((props.view.deliveryMap ? t('单独的宿主回执：', 'Separate host receipts: ') : '') + windowSummary(windows, props.view.health, t).join(' · ')), pretty(windows));
}
/** Aggregate read health controls the count; per-resource physical inspection never erases metadata. */
function resourceSummary(view, t = zh => zh) {
    const failedRoot = view.health.find(row => row.scope === 'resources' && row.status === 'unknown');
    if (failedRoot !== undefined)
        return { label: '资源未知 · 程序读取提醒', count: null, reason: failedRoot.reason ?? 'Resource domain read is unavailable' };
    const reminders = view.resources.filter(resource => ['cleanup-failed', 'quarantined', 'retire-requested'].includes(resource.status)).length;
    return { label: t('资源 ', 'Resources ') + view.resources.length + (reminders > 0 ? t(' · 提醒 ', ' · Alerts ') + reminders : ''), count: view.resources.length, reason: null };
}
function ResourceProjection(props) {
    const t = props.t ?? (zh => zh);
    const summary = resourceSummary(props.view, t);
    if (summary.count === null)
        return (0, react_1.createElement)('section', { 'aria-label': t('资源读取未知', 'Resource status unknown') }, diagnostic(t('资源未知：', 'Resources unknown: ') + summary.reason), props.view.resources.length > 0 ? (0, react_1.createElement)('div', null, diagnostic(t('仅展示已返回元数据；整体资源数量未知。', 'Only returned metadata is shown. Total resource count unknown.')), pretty(props.view.resources)) : null);
    return (0, react_1.createElement)('section', { 'aria-label': t('资源授权投影', 'Authorized resources') }, diagnostic(summary.label), pretty(props.view.resources));
}
function compactInstrumentSummary(view) {
    return headerSummary(view, zh => zh);
}
function headerSummary(view, t) {
    const hint = (0, client_input_progress_js_1.teamInputHint)(view.team, view.policy.decisionOnly, t);
    if (hint !== null)
        return { parts: [hint], detail: hint };
    const records = inputRecords(view);
    if (view.policy.decisionOnly) {
        const detail = '待你裁决 ' + countText(records?.summary.pendingUserDecisionCount);
        return { parts: [detail], detail };
    }
    const statuses = records?.summary.statusCounts.flatMap(axis => axis.statuses.map(status => ({
        key: axis.workflowId + '/' + axis.axisKey + '/' + status.statusKey,
        priority: status.summaryPriority ?? Number.MAX_SAFE_INTEGER,
        text: axis.workflowId + '/' + axis.label + ':' + status.label + ' ' + countText(status.count) + ' (' + axis.counting + ')',
    }))).sort((a, b) => a.priority - b.priority || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)) ?? [];
    const custom = statuses.slice(0, 2).map(row => row.text).join(' · ');
    const oldTickets = records === null ? t('未知', 'unknown') : countText(records.summary.totalTickets);
    const counts = view.deliveryMap ? (0, client_delivery_map_js_1.mappedCounts)(view.deliveryMap, t)
        : t('任务引用 ', 'Task references ') + taskReferenceCount(records, t) + t(' · 旧票 ', ' · Legacy tickets ') + oldTickets + t('（业务报告）', ' (reported)');
    const ticket = counts + (custom ? ' · ' + custom : '') + (statuses.length > 2 ? t(' · 更多 ', ' · More ') + (statuses.length - 2) : '');
    const [hostT = 'T 未知', S = 'S 未知'] = windowSummary(view.windows, view.health);
    const T = view.deliveryMap ? (0, client_delivery_map_js_1.mappedLabel)(view.deliveryMap, t) : hostT;
    const resource = resourceSummary(view);
    const parts = ['待用户裁决 ' + (records === null ? '未知' : countText(records.summary.pendingUserDecisionCount)), ticket, T, view.team?.role === 'lead' ? (0, client_input_progress_js_1.teamDeliveryText)(view.team) : S,
        bindingSummary(view), observationSummary(view), resource.label];
    const detail = '实例 ' + view.instance.instrumentInstanceId + ' · ' + (records?.summary.countingScope ?? '统计未知') + ' · ' + parts.join(' · ') + (needsRecordCheck(inputRecords(view)) ? ' · 记录核对' : '')
        + (statuses.length ? ' · 完整状态：' + statuses.map(row => row.text).join(' · ') : '') + (resource.reason === null ? '' : ' · 资源读取原因：' + resource.reason);
    return { parts, detail };
}
function HeaderEntry(props) {
    const { observer: summary, key } = useStableObservation(props.summary);
    const observation = useSummaryObservation(summary);
    if (summary.sessionId !== props.sessionId || !permitsSummaryDisplay(observation, props.sessionId, 'header'))
        return null;
    return (0, react_1.createElement)(HeaderSnapshot, { ...props, summary, key, summaryIdentity: summaryReadingIdentity(observation.value) });
}
function HeaderSnapshot(props) {
    const { observer, key } = useStableObservation(props.observe());
    return (0, react_1.createElement)(ObservedHeaderEntry, { ...props, observer, summaryGate: props.summary, key });
}
function ObservedHeaderEntry(props) {
    const t = useDecisionText(props.workflowLocale);
    const observation = useObservation(props.observer);
    if (observation.status !== 'ready' || props.observer.sessionId !== props.sessionId || observation.value.sessionId !== props.sessionId)
        return null;
    const view = observation.value, identity = summaryReadingIdentity(view);
    const permits = (display) => props.summaryGate === undefined ||
        props.summaryGate.sessionId === props.sessionId && permitsSummaryDisplay(props.summaryGate.getSnapshot(), props.sessionId, display, identity);
    if (view.policy.collaborationEnabled !== true || !view.policy.display.header
        || (props.summaryIdentity !== undefined && identity !== props.summaryIdentity) || !permits('header'))
        return null;
    const open = () => {
        const latest = props.observer.getSnapshot();
        if (latest.status === 'ready' && summaryReadingIdentity(latest.value) === identity && latest.value.policy.collaborationEnabled === true
            && latest.value.policy.display.header && latest.value.policy.display.rightPanel && permits('header') && permits('rightPanel'))
            props.openDetails();
    };
    const summary = headerSummary(view, t);
    const style = { display: 'inline-flex', alignItems: 'center', gap: '6px', maxWidth: 'min(36vw, 320px)', minWidth: 0, overflow: 'hidden', fontSize: '11px' };
    const hint = (0, client_input_progress_js_1.teamInputHint)(view.team, view.policy.decisionOnly, t);
    const content = [view.policy.decisionOnly ? null : (0, react_1.createElement)('span', { key: 'identity', style: { flexShrink: 0 } }, '协作'), ...summary.parts.map((part, index) => (0, react_1.createElement)('span', { key: index, style: { minWidth: 0, maxWidth: index === 1 ? '220px' : '180px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, part)), hint === null && !view.policy.decisionOnly && needsRecordCheck(inputRecords(view)) ? (0, react_1.createElement)('span', { key: 'record-check', style: { color: 'var(--dsw-alias-label-secondary, #61666b)', fontWeight: 400, flexShrink: 0 } }, '记录核对') : null];
    if (hint !== null)
        return (0, react_1.createElement)('span', { title: hint, style }, ...content);
    return view.policy.display.rightPanel && permits('rightPanel') ? (0, react_1.createElement)('button', { type: 'button', onClick: open, title: summary.detail, 'aria-label': summary.detail, style }, ...content)
        : (0, react_1.createElement)('span', { title: summary.detail + ' · 右侧详情入口已关闭', 'aria-label': summary.detail, style }, ...content);
}
function countingScopeText(scope) {
    return { instance: '当前实例统计', assignment: '当前分配范围统计' }[scope] ?? '统计范围未知';
}
const INPUT_SUMMARY_WORKFLOW_LIMIT = 2;
function completeMarkerInventory(records, references) {
    if (references === null || references.length !== records.summary.totalTaskReferences)
        return false;
    const scope = records.scope;
    if (scope?.kind === 'assigned') {
        if (records.summary.countingScope !== 'assignment' || !Array.isArray(scope.ticketIds))
            return false;
        const assigned = new Set(scope.ticketIds);
        if (!references.every(row => row.workflowId === scope.workflowId && assigned.has(row.localTicketId)))
            return false;
    }
    else if (scope?.kind !== 'coordinator' || records.summary.countingScope !== 'instance')
        return false;
    return new Set(references.map(row => JSON.stringify([row.workflowId, row.localTicketId]))).size === references.length;
}
/** Order the compact summary by real activity, not by the order workflows first appeared.
 * The revision is a program fact; a newer ticket can lift an older long-lived workflow. */
function inputSummaryWorkflows(records) {
    const axesByWorkflow = new Map();
    for (const axis of records.summary.statusCounts) {
        const axes = axesByWorkflow.get(axis.workflowId);
        if (axes === undefined)
            axesByWorkflow.set(axis.workflowId, [axis]);
        else
            axes.push(axis);
    }
    const workflowRows = Array.isArray(records.workflows) ? records.workflows : [];
    const ticketRows = Array.isArray(records.tickets) ? records.tickets : [];
    const ticketInventoryKnown = Array.isArray(records.tickets);
    const workflowById = new Map(workflowRows.map(row => [row.workflowId, row]));
    const ticketsByWorkflow = new Map();
    for (const ticket of ticketRows) {
        const rows = ticketsByWorkflow.get(ticket.workflowId);
        if (rows === undefined)
            ticketsByWorkflow.set(ticket.workflowId, [ticket]);
        else
            rows.push(ticket);
    }
    const references = taskReferenceRows(records);
    const markerSupport = taskReferenceMarkersSupported(records);
    const markerCoverageIncomplete = markerSupport && !completeMarkerInventory(records, references);
    const referencesByWorkflow = new Map();
    for (const reference of references ?? []) {
        if (!axesByWorkflow.has(reference.workflowId))
            axesByWorkflow.set(reference.workflowId, []);
        const rows = referencesByWorkflow.get(reference.workflowId);
        if (rows === undefined)
            referencesByWorkflow.set(reference.workflowId, [reference]);
        else
            rows.push(reference);
    }
    const workflows = [...axesByWorkflow].map(([workflowId, axes], order) => {
        const scopedReferences = referencesByWorkflow.get(workflowId) ?? [];
        const scopedTickets = ticketsByWorkflow.get(workflowId) ?? [];
        const revisions = [...scopedTickets, ...scopedReferences].map(row => row.revision);
        const workflow = workflowById.get(workflowId);
        if (workflow !== undefined)
            revisions.push(workflow.revision);
        const lastActivity = revisions.reduce((latest, revision) => revision > latest ? revision : latest, 0);
        const markerCounts = !markerSupport ? undefined : markerCoverageIncomplete ? null : (0, client_task_progress_js_1.countTaskMarkers)(scopedReferences);
        return { workflowId, axes, lastActivity, ticketCount: ticketInventoryKnown ? scopedTickets.length : null,
            referenceCount: references === null || markerCoverageIncomplete ? null : scopedReferences.length, markerCounts, order };
    }).sort((left, right) => right.lastActivity - left.lastActivity || left.order - right.order);
    return { workflows, markerCoverageIncomplete };
}
function workflowSummaryLine(workflowId, axis) {
    const statuses = axis.statuses.filter(status => status.count !== 0);
    return (0, react_1.createElement)('div', { key: workflowId + ':' + axis.axisKey }, workflowId + ' / ' + axis.label + '（' + (axis.counting === 'exclusive' ? '互斥统计' : '可重叠统计') + '） · ' + (statuses.length === 0 ? '当前无非零状态计数' : statuses.map(status => status.label + ' ' + countText(status.count)).join(' · ')));
}
const composerWidth = { width: 'calc(100% - 2 * var(--dsh-composer-side-clearance, 16px))', maxWidth: 'var(--dsh-composer-card-max-width, 952px)', marginInline: 'auto', minWidth: 0 };
function AuthoringBadge(props) {
    const { online, epoch } = (0, client_delivery_settings_js_1.useSettingsConnection)(props.deliveryGeneration);
    const active = (0, client_workflows_js_1.useAuthoringStatus)(props.remote, online ? props.sessionId : '', epoch);
    const t = useDecisionText(props.locale);
    if (active !== true)
        return null;
    return (0, react_1.createElement)(react_1.Fragment, null, (0, react_1.createElement)('style', null, '@container (max-width: 560px) { [data-workflow-authoring-mode] [data-authoring-explanation] { display: none } }'), (0, react_1.createElement)('div', { 'data-workflow-authoring-mode': '', role: 'note', style: { ...composerWidth, containerType: 'inline-size',
            textAlign: 'center', overflowWrap: 'anywhere', paddingBlock: 4, fontSize: 13, lineHeight: 1.5, color: 'var(--dsw-alias-label-primary)' } }, (0, react_1.createElement)('strong', null, t('工作流 Skill 创作模式', 'Workflow Skill authoring mode')), (0, react_1.createElement)('span', { 'data-authoring-explanation': '', style: { color: 'var(--dsw-alias-label-secondary)' } }, t(' · 本会话不加载主工作流和附加包', ' · This session skips the primary workflow and extra packs'))));
}
function InputSummary(props) {
    const { observer: summary, key: summaryKey } = useStableObservation(props.summary);
    const { observer, key: fullKey } = useStableObservation(props.observe());
    const observation = useSummaryObservation(summary, 'foreground');
    const { sessionId, session, authoringRemote } = props;
    const key = JSON.stringify([sessionId, summaryKey, fullKey]);
    // The mode is a sibling, not content in the collapsible or permission-gated summary.
    // Use the strict seat identity, including on the blank-session composer; ignore draft updates.
    const current = sessionId && sessionId === summary.sessionId && sessionId === observer.sessionId
        && (!session || session.sessionId === sessionId && !session.removed && session.openState !== 'error');
    return (0, react_1.createElement)(react_1.Fragment, null, (0, react_1.createElement)(InputReadingSeat, { ...props, summary, observer, observation, key }), current && authoringRemote && (0, react_1.createElement)(AuthoringBadge, { key: 'mode:' + key, remote: authoringRemote, sessionId,
        deliveryGeneration: props.deliveryGeneration, locale: props.workflowLocale }));
}
function useInputDisclosure() {
    const [media] = (0, react_1.useState)(() => typeof window === 'undefined' ? undefined : window.matchMedia?.('(max-width: 767px)'));
    const [narrow, setNarrow] = (0, react_1.useState)(!!media?.matches);
    (0, react_1.useLayoutEffect)(() => {
        if (!media)
            return;
        const update = () => setNarrow(media.matches);
        media.addEventListener('change', update);
        update();
        return () => media.removeEventListener('change', update);
    }, [media]);
    const mode = narrow ? 'narrow' : 'wide';
    const [choices, setChoices] = (0, react_1.useState)(() => {
        const read = (size, fallback) => {
            try {
                const saved = window.localStorage.getItem('dsh-workflows.input-summary.' + size);
                if (saved === 'expanded' || saved === 'collapsed')
                    return saved === 'expanded';
            }
            catch { /* Storage may be unavailable in this browser. */ }
            return fallback;
        };
        return { narrow: read('narrow', false), wide: read('wide', true) };
    });
    const expanded = choices[mode];
    const toggle = () => {
        setChoices(previous => ({ ...previous, [mode]: !expanded }));
        try {
            window.localStorage.setItem('dsh-workflows.input-summary.' + mode, expanded ? 'collapsed' : 'expanded');
        }
        catch { /* Keep the choice for this mount. */ }
    };
    return { expanded, toggle };
}
function inputFrame(t, disclosure, id, count, content) {
    const { expanded, toggle } = disclosure;
    const label = expanded ? t('收起 Workflows 摘要', 'Collapse Workflows summary') : t('展开 Workflows 摘要', 'Expand Workflows summary');
    const badge = !expanded && count != null && Number.isSafeInteger(count) && count > 0 ? t('待你裁决 ', 'Pending ') + count : null;
    return (0, react_1.createElement)('div', { 'data-workflows-input-summary': '', style: {
            ...composerWidth, display: 'grid', gridTemplateColumns: expanded ? 'minmax(0, 1fr) 36px' : 'minmax(0, 1fr)', alignItems: 'start'
        } }, (0, react_1.createElement)('style', null, client_input_overview_js_1.overviewStyle), (0, react_1.createElement)('button', { type: 'button', 'data-workflows-input-toggle': '', 'aria-label': label, 'aria-expanded': expanded, 'aria-controls': id,
        'aria-describedby': badge ? id + '-count' : undefined, onClick: toggle,
        title: label, style: { ...inputSummaryStyle, gridColumn: expanded ? 2 : 1, gridRow: 1, height: '36px', padding: '0 4px', background: 'none', border: 0, borderRadius: 6, color: 'inherit',
            cursor: 'pointer', flexDirection: 'row', justifyContent: 'center', gap: 8, whiteSpace: 'nowrap', fontFamily: 'inherit', fontSize: '13px', outlineOffset: '-2px' } }, expanded ? null : (0, react_1.createElement)('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 } }, 'Workflows'), badge ? (0, react_1.createElement)('strong', { id: id + '-count', title: badge, style: { color: INPUT_DISCLOSURES.pending.color, overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0, maxWidth: 'calc(100% - 88px)', flexShrink: 0 } }, badge) : null, (0, react_1.createElement)('span', { style: { flexShrink: 0 } }, expanded ? '▴' : t('展开', 'Expand') + ' ▾')), (0, react_1.createElement)('div', { id, hidden: !expanded, style: { gridColumn: 1, gridRow: 1, minWidth: 0, maxHeight: 'min(440px, 40dvh)', overflow: 'auto', overflowWrap: 'anywhere' } }, expanded ? content : null));
}
function inputOpeningCut(value) {
    const scope = 'scope' in value ? value.scope : inputRecords(value)?.scope ?? inputWindows(value)?.scope;
    return JSON.stringify([summaryReadingIdentity(value), value.policy.configurationRevision, value.policyGrants.revision,
        scope?.kind === 'assigned' ? [scope.kind, scope.workflowId, [...scope.ticketIds].sort()] : scope?.kind ?? null, value.team?.role ?? null]);
}
function isTemporaryInputSummaryLoss(observation) {
    return observation === SUMMARY_EXPIRED || observation === SUMMARY_TIMEOUT
        || observation.status === 'unknown' && observation.error === 'summary-policy-unavailable';
}
function fullInputDisplayKey(value, version) {
    return JSON.stringify([summaryReadingIdentity(value), value.records?.summary.countingScope === 'instance' ? null : version]);
}
function InputReadingSeat(props) {
    const t = useDecisionText(props.workflowLocale);
    const disclosure = useInputDisclosure();
    const { summary, observer, sessionId, observation } = props;
    const [reading, setReading] = (0, react_1.useState)(null);
    const [opening, setOpening] = (0, react_1.useState)(null);
    const clearOpening = (0, react_1.useCallback)(() => setOpening(null), []);
    const [explicitFullKey, setExplicitFullKey] = (0, react_1.useState)(null);
    const [regionId] = (0, react_1.useState)(() => 'workflows-input-details-' + ++nextInputDisclosureId);
    const compactFocus = (0, react_1.useRef)(null);
    const [recheck, setRecheck] = (0, react_1.useState)(0);
    const eligible = summary.sessionId === sessionId && observer.sessionId === sessionId && permitsSummaryDisplay(observation, sessionId, 'inputSummary');
    const wasAuthorized = (0, react_1.useRef)(eligible);
    const progressProof = eligible ? summary.getCurrentVersion() ?? null : null;
    const displayKey = eligible ? fullInputDisplayKey(observation.value, progressProof ?? undefined) : null;
    const explicitFull = explicitFullKey !== null && explicitFullKey === displayKey;
    const compact = props.readProgress !== undefined && reading === null && opening === null && !explicitFull;
    const progress = (0, client_input_progress_js_1.useInputProgress)(props.readProgress, sessionId, progressProof, compact, eligible ? observation.value.inputProgressScope : undefined);
    // Subscribe to the gate itself: an explicit invalidation followed quickly by
    // ready can be batched out of React rendering but must still discard intent.
    (0, react_1.useLayoutEffect)(() => summary.subscribe(() => {
        const evidence = summary.getSnapshot();
        if (!permitsSummaryDisplay(evidence, sessionId, 'inputSummary')) {
            if (wasAuthorized.current)
                setRecheck(epoch => epoch + 1);
            wasAuthorized.current = false;
            clearOpening();
            setExplicitFullKey(null);
            compactFocus.current = null;
            setReading(position => isTemporaryInputSummaryLoss(evidence) && position?.cut != null ? position : null);
        }
        else {
            wasAuthorized.current = true;
            const reader = summaryReadingIdentity(evidence.value);
            const currentKey = fullInputDisplayKey(evidence.value, summary.getCurrentVersion());
            setExplicitFullKey(previous => previous === currentKey ? previous : null);
            setOpening(request => request?.reader === reader ? request : null);
            setReading(position => position?.reader === reader ? position : null);
        }
    }), [summary, sessionId, clearOpening]);
    if (!eligible)
        return null;
    const identity = summaryReadingIdentity(observation.value);
    // The legacy small projection exposes only the coarse counting scope. A new
    // version from an assigned (or unproved) cut might mean different ticket IDs,
    // even when caller, instance and countingScope did not change. Require a new
    // authorized full result before showing the previous detail again.
    const assignedProof = observation.value.records?.summary.countingScope === 'instance' ? undefined : progressProof ?? undefined;
    // An absent flag is a legacy Host; a negative proof must not fall back to stale counts.
    const visible = observation.value.inputDecisionVisible;
    const stillPermits = () => permitsSummaryDisplay(summary.getSnapshot(), sessionId, 'inputSummary', identity)
        && progressProof !== null && summary.getCurrentVersion() === progressProof;
    const decisionCount = visible === undefined ? undefined : visible && stillPermits()
        ? observation.value.records?.summary.pendingUserDecisionCount ?? null : null;
    if (compact && progress.state !== 'unsupported') {
        const authorized = (value) => {
            const latest = summary.getSnapshot();
            return permitsSummaryDisplay(latest, sessionId, 'inputSummary', identity) && progressProof !== null && summary.getCurrentVersion() === progressProof
                && summaryReadingIdentity(value) === identity && value.policy.configurationRevision === latest.value.policy.configurationRevision
                && (latest.value.records === null || latest.value.records.summary.countingScope === (value.scope.kind === 'assigned' ? 'assignment' : 'instance'));
        };
        const fallback = decisionCount === undefined && progress.state === 'ready' && authorized(progress.value)
            && (0, client_input_progress_js_1.teamInputHint)(progress.value.team, progress.value.policy.decisionOnly) === null ? progress.value.records?.summary.pendingUserDecisionCount : undefined;
        const content = (0, react_1.createElement)(client_input_progress_js_1.CompactInputProgress, { t, openDocument: props.openDocument, status: progress, decisionCount, authorized, labels: { ...INPUT_DISCLOSURES, T: { ...INPUT_DISCLOSURES.T, entrance: t(INPUT_DISCLOSURES.T.entrance, 'View T task occupancy') } }, style: inputSummaryStyle,
            buttonStyle: inputTextButtonStyle, regionId, openDetails: props.openDetails,
            rightPanel: observation.value.policy.display.rightPanel && progress.state === 'ready' && progress.value.policy.display.rightPanel,
            showFull: () => { if (stillPermits())
                setExplicitFullKey(displayKey); },
            restoreFocus: section => {
                const category = compactFocus.current;
                if (category === null)
                    return;
                const target = section.querySelector('[data-input-entrance="' + category + '"]')
                    ?? (category === 'pending' ? section.querySelector('[data-wf-settings]') : null)
                    ?? section.querySelector('[data-wf-source]')
                    ?? section.querySelector('[data-input-entrance="pending"], [data-input-entrance="T"]');
                if (target === null)
                    return;
                compactFocus.current = null;
                if (section.ownerDocument.activeElement === section.ownerDocument.body)
                    target.focus({ preventScroll: true });
            },
            select: (category, returnFocus) => {
                if (progress.state === 'ready' && authorized(progress.value))
                    setOpening({ category, reader: identity, cut: inputOpeningCut(progress.value), returnFocus });
            } });
        return inputFrame(t, disclosure, regionId + '-summary', decisionCount === undefined ? fallback : decisionCount, content);
    }
    return (0, react_1.createElement)(InputSnapshot, { ...props, key: JSON.stringify([recheck, assignedProof]), recheck: recheck > 0 || opening !== null || explicitFull || assignedProof !== undefined,
        summaryAvailable: true, summaryIdentity: identity, assignedProof,
        readingControl: { disclosure, decisionCount, reading, setReading, regionId, opening, clearOpening,
            ...(explicitFull ? { returnToCompact: () => { setReading(null); setExplicitFullKey(null); } } : {}),
            ...(props.readProgress !== undefined && progress.state !== 'unsupported' && !explicitFull ? { saveCompactFocus: (category) => { compactFocus.current = category; } } : {}) } });
}
function InputSnapshot(props) {
    const { observer, recheck } = props;
    const port = inputObservationPorts.get(observer);
    // A different holder may keep the previous full snapshot alive. Fence it on
    // recovery even if coarse lightweight identity/scope still match. Refresh
    // an existing holder; with none, the subsequent retain starts its own read.
    const [prior] = (0, react_1.useState)(() => recheck ? new WeakSet([observer.getSnapshot()]) : undefined);
    const previousIdentity = (0, react_1.useRef)(props.summaryIdentity);
    const awaitingHandoff = previousIdentity.current !== props.summaryIdentity;
    (0, react_1.useLayoutEffect)(() => {
        previousIdentity.current = props.summaryIdentity;
        if (recheck)
            void observer.refresh();
        return port?.watch(props.summary, props.summaryIdentity, props.assignedProof);
    }, [observer, port, props.summary, props.summaryIdentity, props.assignedProof, recheck]);
    const pending = (0, react_1.useSyncExternalStore)(observer.subscribe, port?.pending ?? inputNotPending, inputNotPending);
    const proof = pending === undefined ? undefined : verifiedInputTarget(props.summary, props.sessionId);
    return (0, react_1.createElement)(ObservedInputSummary, { ...props, prior, awaitingHandoff, inputPending: proof !== undefined && provesInputTarget(pending, proof) });
}
const INPUT_DISCLOSURES = {
    T: { entrance: '查看 T 任务占位', region: 'T 任务占位详情', color: client_delivery_map_js_1.deliveryBlue },
    S: { entrance: '查看 S 在跑子代理', region: 'S 在跑详情', color: 'var(--dsw-alias-state-done-primary, #7460c8)' },
    M: { entrance: '查看负责中成员', region: '团队成员详情', color: 'var(--dsw-alias-state-done-primary, #7460c8)' },
    pending: { entrance: '查看待你裁决事项', region: '待你裁决详情', color: 'var(--dsw-alias-state-error-primary, #dc4444)' },
    awaiting: { entrance: '查看记录核对', region: '记录核对详情', color: 'var(--dsw-alias-label-secondary, #61666b)' },
};
const inputSummaryStyle = { boxSizing: 'border-box', display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', width: '100%', fontSize: '13px', padding: '8px 4px 8px 12px', minWidth: 0, overflowWrap: 'anywhere', gap: '4px', lineHeight: 1.5 };
const inputTextButtonStyle = { background: 'none', border: 0, padding: 0, color: 'inherit', font: 'inherit', cursor: 'pointer', textDecoration: 'underline', textUnderlineOffset: '2px' };
let nextInputDisclosureId = 0;
function inputReadFailure(view, scope) {
    const row = view.health.find(row => row.scope === scope && (row.status === 'unknown' || row.status === 'restricted'));
    return row === undefined ? null : (row.status === 'restricted' ? '受限：' : '未知：') + (row.reason ?? '未返回可读数据');
}
function inputRecords(view) { return inputReadFailure(view, 'records') === null ? view.records : null; }
function inputWindows(view) { return inputReadFailure(view, 'windows') === null ? view.windows : null; }
/** Strict decision membership: pending-user and business awaiting are independent flags. */
function isPendingUserDecision(row) { return row.value.pending === true && row.value.addressee?.kind === 'user'; }
function isAwaitingImplementation(row) { return row.value.awaitingImplementation === true; }
function isNonUserPending(row) { return row.value.pending === true && row.value.addressee?.kind !== 'user'; }
function needsRecordCheck(records) {
    if (records === null || !Array.isArray(records.decisions))
        return true;
    const s = records.summary;
    return s.awaitingImplementationCount !== 0 || records.decisions.some(row => isAwaitingImplementation(row) || isNonUserPending(row))
        || s.pendingUserDecisionCount !== uniqueDecisionRecords(records.decisions).filter(isPendingUserDecision).length
        || typeof s.pendingDecisionCount !== 'number' || typeof s.pendingUserDecisionCount !== 'number' || s.pendingDecisionCount !== s.pendingUserDecisionCount;
}
function decisionRecordKey(row) { return row.workflowId + '\u0000' + row.decisionId; }
/** Duplicate projection rows never become a second editor or a second queue item. */
function uniqueDecisionRecords(rows) {
    const seen = new Set();
    const result = [];
    for (const row of rows) {
        const key = decisionRecordKey(row);
        if (seen.has(key))
            continue;
        seen.add(key);
        result.push(row);
    }
    return result;
}
function decisionAddresseeText(row) {
    const addressee = row.value.addressee;
    if (addressee === undefined)
        return '缺省（未指定）';
    return addressee.kind + (addressee.principalId ? ' · ' + addressee.principalId : '') + (addressee.label ? ' · ' + addressee.label : '');
}
/** The authorized summary count stays authoritative; a disagreement is diagnosed, never recomputed. */
function decisionSummaryMismatch(label, summary, listLength) {
    if (typeof summary !== 'number' || !Number.isSafeInteger(summary) || summary < 0 || summary === listLength)
        return null;
    return diagnostic(label + '摘要计数 ' + summary + ' 与当前可显示列表 ' + listLength + ' 条不一致；不从列表重算计数，请刷新后核实授权快照。');
}
function technicalDetails(value, t = zh => zh) { return (0, react_1.createElement)('details', null, (0, react_1.createElement)('summary', null, t('技术详情', 'Technical details')), pretty(value)); }
function workflowIdentity(records, workflowId) {
    const workflow = records?.workflows?.find(row => row.workflowId === workflowId);
    return workflow === undefined ? workflowId : workflow.value.title + '（' + workflowId + '）';
}
/** Capability absence is an old endpoint, never evidence of zero references. */
function taskReferenceRows(records) {
    return records?.capabilities?.taskReferences === true && Array.isArray(records.taskReferences) ? records.taskReferences : null;
}
function taskReferenceMarkersSupported(records) {
    // Older endpoints do not guarantee that the absence of a marker means unmarked.
    const capabilities = records?.capabilities;
    return capabilities?.taskReferences === true && capabilities.taskReferenceProgress === true;
}
function taskReferenceCount(records, t = zh => zh) {
    return records?.capabilities?.taskReferences === true ? countText(records.summary.totalTaskReferences) : t('未知', 'Unknown');
}
function TaskReferenceMarker(props) {
    const { t } = props;
    const marker = (0, client_task_progress_js_1.readTaskMarker)(props.value);
    return (0, react_1.createElement)('div', { role: 'group', 'aria-label': t('任务标记详情', 'Task marker details') }, (0, react_1.createElement)('p', { style: decisionBodyStyle }, marker === null ? t('任务标记未知', 'Task marker unknown') : t('任务标记：', 'Task marker: ') + (0, client_task_progress_js_1.taskMarkerLabel)(marker === 'unmarked' ? marker : marker.status, t) + t('（本地报告，不代表源状态）', ' (local report, not source status)')), marker === null || marker === 'unmarked' ? null : (0, react_1.createElement)('p', { style: decisionBodyStyle }, t('标记作者：', 'Marker author: ') + marker.author.kind + ' / ' + marker.author.principalId + ' · ', decisionTime(t('标记时间', 'Marked at'), marker.recordedAt, t('标记时间未知', 'Marker time unknown'))), marker !== null && marker !== 'unmarked' && marker.status === 'blocked'
        ? (0, react_1.createElement)('div', null, (0, react_1.createElement)('p', { style: decisionBodyStyle }, t('阻塞原因：', 'Blocked because: ') + marker.blocker.reason), (0, react_1.createElement)('p', { style: decisionBodyStyle }, t('阻塞负责人：', 'Blocker owner: ') + marker.blocker.owner), (0, react_1.createElement)('p', { style: decisionBodyStyle }, t('恢复条件：', 'Resume when: ') + marker.blocker.resumeWhen)) : null);
}
function TaskReferenceItem(props) {
    const { t } = props;
    const row = props.row, value = row.value;
    const source = value.source;
    const provenance = row.provenance ?? (value.progress === undefined && 'history' in row ? row.history?.find(change => change.revision === row.revision) : undefined);
    return (0, react_1.createElement)('details', { style: { borderTop: decisionBorder, padding: '8px 0', minWidth: 0, overflowWrap: 'anywhere' } }, (0, react_1.createElement)('summary', { style: { cursor: 'pointer', whiteSpace: 'normal', lineHeight: 1.6 } }, (0, client_task_progress_js_1.taskHandle)(t, row.workflowId, row.localTicketId), value.label && ' · ' + value.label), (0, react_1.createElement)('div', { style: { paddingInlineStart: '12px', minWidth: 0 } }, (0, react_1.createElement)('p', { style: decisionBodyStyle }, t('引用修订 ', 'Reference revision ') + row.revision), props.showMarker ? (0, react_1.createElement)(TaskReferenceMarker, { t, value }) : null, (0, react_1.createElement)('p', { style: decisionBodyStyle }, t('来源：作者报告（authored），未核验；未观察源状态。', 'Source: authored, unverified. Source status not observed.')), (0, react_1.createElement)('p', { style: decisionBodyStyle }, source.kind === 'external' ? t('外部任务：', 'External task: ') + source.instance + ' / ' + source.project + ' / ' + source.taskId
        : source.kind === 'repository' ? t('仓内任务：', 'Repository task: ') + source.repositoryAnchor + ' / ' + source.relativePath + (source.anchor ? ' # ' + source.anchor : '') : t('未核验来源（unverified）', 'Unverified source')), (0, react_1.createElement)('p', { style: decisionBodyStyle }, t('导航位置（仅文本）：', 'Location (text only): ') + value.locator), provenance === undefined ? (0, react_1.createElement)('p', null, t('来源报告作者与时间未知', 'Report author and time unknown')) : (0, react_1.createElement)('p', { style: decisionBodyStyle }, t('报告作者：', 'Report author: ') + provenance.author.kind + ' / ' + provenance.author.principalId + ' · ', decisionTime(t('本地报告时间', 'Reported at'), provenance.recordedAt, t('报告时间未知', 'Report time unknown'))), (0, react_1.createElement)(DecisionTechnicalDetails, { label: t('引用技术详情与历史（不证明来源时效）', 'Reference details and history (not proof of source freshness)'), value: row })));
}
function TaskReferences(props) {
    const t = props.t ?? (zh => zh);
    const records = inputRecords(props.view), rows = taskReferenceRows(records);
    const showMarker = taskReferenceMarkersSupported(records);
    return (0, react_1.createElement)('section', { 'aria-label': t('任务引用', 'Task references'), style: { minWidth: 0, overflowWrap: 'anywhere' } }, props.view.deliveryMap ? (0, react_1.createElement)(client_delivery_map_js_1.DeliveryRows, { map: props.view.deliveryMap, t, other: rows, windowReadAt: props.view.windowReadAt, leases: inputWindows(props.view)?.tickets, filter: 'all' }) : null, (0, react_1.createElement)('h4', null, (props.view.deliveryMap ? t('其他引用 ', 'Other references ') : t('任务引用 ', 'Task references ')) + taskReferenceCount(records, t) + t(' · 旧票 ', ' · Legacy tickets ') + (records === null ? t('未知', 'Unknown') : countText(records.summary.totalTickets)) + t('（业务报告）', ' (reported)')), rows === null ? diagnostic(t('任务引用读取能力未知或不支持（旧端可能缺少能力标记）；不是 0，不创建替代业务票。', 'Task reference support is unknown or unavailable. This does not mean zero; no substitute tickets are created.'))
        : (0, react_1.createElement)('div', null, diagnostic(t(countingScopeText(records.summary.countingScope), records.summary.countingScope === 'assignment' ? 'Assignment scope' : records.summary.countingScope === 'instance' ? 'Instance scope' : 'Unknown scope') + t('；仅本地引用，不是外部任务总数或完成率。', '; local references only, not an external task count or completion rate.')), rows.length === 0 ? props.view.deliveryMap ? null : diagnostic(t('本次授权投影没有任务引用。', 'No task references in the authorized view.')) : rows.map(row => (0, react_1.createElement)(TaskReferenceItem, { t, key: JSON.stringify([row.workflowId, row.localTicketId]), row, showMarker }))));
}
function resolveTask(records, workflowId, ticketId, t) {
    const reference = taskReferenceRows(records)?.find(row => row.workflowId === workflowId && row.localTicketId === ticketId);
    const ticket = records?.tickets?.find(row => row.workflowId === workflowId && row.localTicketId === ticketId);
    const title = reference !== undefined ? t(' · 任务引用 · ', ' · Task reference · ') + (reference.value.label ?? reference.value.locator) : ticket === undefined ? '' : t(' · 旧票报告 · ', ' · Legacy ticket · ') + ticket.value.title;
    return { reference, ticket, title };
}
function ticketStatusText(records, ticket, t = zh => zh) {
    const workflow = records.workflows.find(row => row.workflowId === ticket.workflowId);
    return Object.entries(ticket.value.statuses).map(([axisKey, keys]) => {
        const axis = workflow?.value.axes.find(row => row.axisKey === axisKey);
        return (axis?.label ?? axisKey) + t('：', ': ') + (keys.length === 0 ? t('未报告', 'Not reported') : keys.map(key => axis?.statuses.find(row => row.statusKey === key)?.label ?? key).join(t('、', ', ')));
    }).join(' · ') || t('未报告状态', 'Status not reported');
}
function inputTicketDetails(view, t = zh => zh, openSource) {
    if (view.deliveryMap)
        return (0, react_1.createElement)('div', null, (0, react_1.createElement)(client_delivery_map_js_1.DeliveryRows, { map: view.deliveryMap, t, other: taskReferenceRows(inputRecords(view)), windowReadAt: view.windowReadAt, leases: inputWindows(view)?.tickets, filter: 'T', openSource }), (0, react_1.createElement)('details', { 'data-wf-receipts': '' }, (0, react_1.createElement)('summary', { style: { cursor: 'pointer' } }, t('单独查看宿主占位回执', 'Inspect separate host leases')), hostTicketDetails(view, t)));
    return hostTicketDetails(view, t);
}
function hostTicketDetails(view, t) {
    const windows = inputWindows(view), records = inputRecords(view);
    const showMarker = taskReferenceMarkersSupported(records);
    if (windows === null)
        return diagnostic(t('任务占位未知：', 'Task occupancy unknown: ') + (inputReadFailure(view, 'windows') ?? t('未返回窗口；不是空清单或 0', 'No window returned; not an empty list or zero')));
    const held = Array.isArray(windows.tickets) ? windows.tickets.filter(row => row.held === true) : null;
    return (0, react_1.createElement)('div', { style: { minWidth: 0, overflowWrap: 'anywhere' } }, diagnostic(t('实例总占用 T ', 'Instance T usage ') + countText(windows.T.used) + t(' / 参考 ', ' / Reference ') + (windows.T.capacity === null ? t('未配置', 'Not configured') : capacityText(windows.T.capacity)) + t('；仅作规模提示，不是硬名额。', '; for scale only, not a hard limit.')), diagnostic(windows.scope?.kind === 'assigned' ? t('当前可见 scope：分配范围，明细只是子集，不能从子集重算实例总数。', 'Assignment scope: details are a subset, not an instance total.') : windows.scope?.kind === 'coordinator' ? t('当前可见 scope：协调者实例范围。', 'Scope: coordinator instance.') : t('当前可见 scope 未知，不从明细重算实例总数。', 'Scope unknown; do not infer instance totals.')), records === null ? diagnostic(t('票账本未知：', 'Ticket ledger unknown: ') + (inputReadFailure(view, 'records') ?? t('未返回账本', 'Ledger not returned')) + t('；保留显式占位身份。', '; explicit occupancy IDs retained.')) : null, taskReferenceRows(records) === null ? diagnostic(t('任务引用读取能力未知或不支持；未解析 handle 不视为业务票或空清单。', 'Task reference support unknown or unavailable. Unresolved handles do not imply tickets or an empty list.')) : null, held === null ? diagnostic(t('占位明细未知：未返回占位记录。', 'Occupancy unknown: no records returned.')) : (0, react_1.createElement)('div', null, diagnostic(t('本次可展示 held=true 占位 ', 'Visible held entries: ') + held.length + t(' 条。', '.')), held.map(row => {
        const { reference, ticket, title } = resolveTask(records, row.workflowId, row.localTicketId, t);
        return (0, react_1.createElement)('article', { key: JSON.stringify([row.workflowId, row.localTicketId]) }, (0, react_1.createElement)('p', { style: { margin: '8px 0 4px' } }, (0, react_1.createElement)('strong', null, (0, client_task_progress_js_1.taskHandle)(t, row.workflowId, row.localTicketId), ' · ', (0, client_task_progress_js_1.taskGeneration)(t, row.generation)), title, reference?.value.source.kind === 'external' && t(' · 外部任务：', ' · External task: ') + reference.value.source.taskId), (0, react_1.createElement)('p', { style: { color: decisionSecondary, fontSize: '12px' } }, t('工作流：', 'Workflow: ') + workflowIdentity(records, row.workflowId), t(' · held=true 占位', ' · held=true')), reference === undefined ? (0, react_1.createElement)('p', null, ticket === undefined || records === null ? t('票标题/状态未在当前授权账本返回。', 'No ticket title or status returned in the authorized ledger.') : ticketStatusText(records, ticket, t)) : (0, react_1.createElement)(TaskReferenceItem, { t, row: reference, showMarker }), technicalDetails(row, t));
    })), records === null ? null : (0, react_1.createElement)('details', null, (0, react_1.createElement)('summary', null, t('全部状态定义与计数（含零值）', 'All status definitions and counts (including zero)')), records.summary.statusCounts.map(axis => (0, react_1.createElement)('div', { key: axis.workflowId + ':' + axis.axisKey }, (0, react_1.createElement)('p', null, axis.workflowId + ' / ' + axis.label + '（' + axis.counting + t('） · 未报告 ', '） · Unreported ') + countText(axis.unreported)), axis.statuses.map(status => (0, react_1.createElement)('p', { key: status.statusKey }, status.label + ' [' + status.statusKey + '] ' + countText(status.count) + (status.meaning ? ' · ' + status.meaning : '')))))));
}
const decisionBorder = '1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.22))';
const decisionSecondary = 'var(--dsw-alias-label-secondary, #61666b)';
const decisionBodyStyle = { margin: '8px 0', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' };
function DecisionTechnicalDetails(props) {
    const [open, setOpen] = (0, react_1.useState)(false);
    return (0, react_1.createElement)('details', { onToggle: (event) => { if (event.target === event.currentTarget)
            setOpen(event.currentTarget.open); }, style: { borderTop: decisionBorder, padding: '8px 0', minWidth: 0 } }, (0, react_1.createElement)('summary', { style: { cursor: 'pointer' } }, props.label ?? '技术详情'), open ? pretty(props.value) : null);
}
function decisionLongText(label, text) {
    return text ? (0, react_1.createElement)('details', { style: { borderTop: decisionBorder, padding: '8px 0' } }, (0, react_1.createElement)('summary', { style: { cursor: 'pointer' } }, label), (0, react_1.createElement)('p', { style: decisionBodyStyle }, text)) : null;
}
function decisionTime(label, value, unknown) {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || !Number.isFinite(new Date(value).getTime()))
        return (0, react_1.createElement)('span', null, unknown);
    return (0, react_1.createElement)('span', null, label + ' ', (0, react_1.createElement)('time', { dateTime: new Date(value).toISOString() }, new Intl.DateTimeFormat(undefined, {
        year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, timeZoneName: 'longOffset',
    }).format(value)));
}
/** Template placeholders are one line; authored reading text remains untouched. */
function templateLine(value) { return value.replace(/\r\n|[\n\r\u0085\u2028\u2029]/g, ' '); }
function markedDecisionOption(value) {
    const recommendation = value.recommendation?.trim();
    const matches = recommendation ? (value.options ?? []).filter(option => option.key === recommendation || option.label === recommendation) : [];
    return matches.length === 1 ? matches[0] : undefined;
}
function useDecisionText(locale) {
    const subscribe = (0, react_1.useCallback)((listener) => locale?.subscribe?.(listener) ?? (() => { }), [locale]);
    (0, react_1.useSyncExternalStore)(subscribe, () => locale?.getSnapshot?.().active, () => undefined);
    return (zh, en) => locale?.resolveText({ zh, en }) ?? zh;
}
function DecisionBody(props) {
    const { value, revision } = props.decision, { t } = props;
    return (0, react_1.createElement)('div', { style: { minWidth: 0, lineHeight: 1.65, overflowWrap: 'anywhere' } }, (0, react_1.createElement)('h4', { style: { ...decisionBodyStyle, fontSize: '1em', fontWeight: 600 } }, t('问题：', 'Question: '), value.question), value.context ? (0, react_1.createElement)('p', { style: decisionBodyStyle }, (0, react_1.createElement)('strong', null, t('背景：', 'Background: ')), value.context) : null, (0, react_1.createElement)(DecisionOptions, { ...props, key: revision }), (0, react_1.createElement)(client_recommendation_policy_js_1.DecisionRecommendationProvenance, { row: props.decision }));
}
function DecisionOptions(props) {
    const { decision: row, access, answer, t } = props, value = row.value;
    const [message, setMessage] = (0, react_1.useState)(null);
    const options = value.options ?? [], recommended = markedDecisionOption(value);
    const ordered = recommended === undefined ? options : [recommended, ...options.filter(option => option !== recommended)];
    const recommendationNote = recommended !== undefined || options.length === 0 ? null
        : value.recommendation?.trim() ? t('这条建议未指向唯一选项，未标记推荐。', 'No single option matches the recommendation.')
            : options.length > 1 && isPendingUserDecision(row) ? t('未记录推荐选项。', 'No recommended option was recorded.') : null;
    const available = access?.actions !== null && access?.actions !== undefined && isPendingUserDecision(row);
    const insert = (label) => {
        if (!access?.actions || !access.current(row)) {
            setMessage(t('未插入：会话、显示许可或事项已变更，请重新读取。', 'Not inserted. The session, display permission or decision changed. Reload and try again.'));
            return;
        }
        try {
            const span = access.actions.captureInsertion();
            if (!span || !Number.isSafeInteger(span.start) || !Number.isSafeInteger(span.end) || !Number.isSafeInteger(span.draftRev) || span.start < 0 || span.end < 0 || span.draftRev < 0) {
                setMessage(t('未插入：无法确认当前输入位置，请重新读取。', 'Not inserted. The insertion point is unknown. Reload and try again.'));
                return;
            }
            if (span.start !== span.end) {
                setMessage(t('未插入：请取消输入框中的非空选区后重试，不会覆盖已有选择。', 'Not inserted. Clear the selection and try again. Selected text was not replaced.'));
                return;
            }
            if (!access.current(row)) {
                setMessage(t('未插入：会话或事项已变更，请重新读取。', 'Not inserted. The session or decision changed. Reload and try again.'));
                return;
            }
            const text = '关于待裁决项: ”' + templateLine(value.question) + '”\n' + (label === null ? '我认为：' : '我认可 “' + templateLine(label) + '”');
            setMessage(access.actions.insertText(text, span) === true ? t('仅插入输入框，尚未发送或记录裁决。', 'Inserted into the composer. Nothing has been sent or recorded.') : t('未插入：草稿已变更或输入框已锁定，请重试。', 'Not inserted. The draft changed or is locked. Try again.'));
        }
        catch (error) {
            setMessage(t('未插入：', 'Not inserted: ') + errorText(error));
        }
    };
    const ownAnswer = t('我有自己的看法……', 'Write my own answer…');
    const optionText = (option) => {
        const prefix = (option === recommended ? t('推荐 · ', 'Recommended · ') : '') + option.key + t('：', ': ');
        if (answer)
            return (0, react_1.createElement)('span', null, prefix, (0, react_1.createElement)(dsh_client_ui_primitives_1.Button, { type: 'button', disabled: answer.busy, onClick: () => answer.choose(option.label),
                style: { textAlign: 'left', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxWidth: '100%', height: 'auto' } }, option.label));
        const label = prefix + option.label;
        if (access === undefined)
            return label;
        return (0, react_1.createElement)('button', { type: 'button', 'aria-label': t('插入选项：', 'Insert option: ') + option.label, disabled: !available, onClick: () => insert(option.label),
            style: { ...inputTextButtonStyle, textAlign: 'left', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxWidth: '100%' } }, label);
    };
    return (0, react_1.createElement)('div', access === undefined ? null : { role: 'group', 'aria-label': t('裁决文字模板', 'Reply templates') }, ordered.map(option => (0, react_1.createElement)('p', { key: option.key, 'data-decision-option': option.key, style: { ...decisionBodyStyle,
            padding: option === recommended ? '8px' : '4px 0', border: option === recommended ? '1px solid var(--dsw-alias-state-done-primary, #7460c8)' : undefined,
            color: option === recommended ? 'var(--dsw-alias-state-done-primary, #7460c8)' : 'var(--dsw-alias-state-business-primary, #2563eb)' } }, optionText(option))), value.recommendation ? (0, react_1.createElement)('p', { style: decisionBodyStyle }, (0, react_1.createElement)('strong', null, t('建议：', 'Recommendation: ')), value.recommendation) : null, recommendationNote === null ? null : (0, react_1.createElement)('small', { style: { color: decisionSecondary } }, recommendationNote), value.impact ? (0, react_1.createElement)('p', { style: decisionBodyStyle }, (0, react_1.createElement)('strong', null, t('影响与代价：', 'Impact and trade-offs: ')), value.impact) : null, access === undefined ? null : (0, react_1.createElement)('button', { type: 'button', 'aria-label': ownAnswer, disabled: !available, onClick: () => insert(null), style: inputTextButtonStyle }, ownAnswer), access === undefined || available ? null : (0, react_1.createElement)('p', { style: { color: decisionSecondary, fontSize: '12px' } }, t('文字模板不可用：宿主缺少公开输入 API 或此事项已不属于待你裁决；仍可阅读并在原聊天中答复。', 'Reply templates unavailable: the host lacks input support or this question is no longer pending. You can still reply in the original chat.')), message === null ? null : diagnostic(message));
}
/** Semantic details supports multi-line previews and native keyboard/touch disclosure without truncating the full question. */
function DecisionReadingItem(props) {
    const row = props.decision, value = row.value, { t } = props;
    const source = row.history?.find(change => change.revision === row.revision);
    const workflow = props.records.workflows?.find(item => item.workflowId === row.workflowId)?.value.title ?? row.workflowId;
    const preview = Array.from(value.question).slice(0, 96).join('') + (Array.from(value.question).length > 96 ? '…' : '');
    return (0, react_1.createElement)('details', { 'data-decision-item': decisionRecordKey(row), open: props.open, onToggle: (event) => { if (event.target === event.currentTarget)
            props.onOpen?.(event.currentTarget.open); }, style: { borderTop: decisionBorder, padding: '10px 0', minWidth: 0, color: 'var(--dsw-alias-label-primary, CanvasText)', overflowWrap: 'anywhere' } }, (0, react_1.createElement)('summary', { style: { cursor: 'pointer', lineHeight: 1.6 } }, (0, react_1.createElement)('span', { style: { fontWeight: 600 } }, preview), (0, react_1.createElement)('span', { style: { display: 'block', color: decisionSecondary, fontSize: '12px' } }, (props.decisionOnly ? '' : workflow + ' · ') + value.status + ' · ', decisionTime(t('首次登记', 'Registered'), row.registration?.recordedAt, t('创建时间未知', 'Registration time unknown')), ' · ', decisionTime(t('业务更新', 'Updated'), row.updatedAt, t('业务更新时间未知', 'Update time unknown')), props.updated ? t(' · 已更新 / 已解决：此事项已不在原分类', ' · Updated or resolved: no longer in this category') : null)), (0, react_1.createElement)('div', { style: { padding: '4px 0 0 12px', lineHeight: 1.65, minWidth: 0 } }, (0, react_1.createElement)(DecisionBody, { t, decision: row, access: props.template }), !props.decisionOnly && value.ticketIds?.length ? (0, react_1.createElement)('p', { style: decisionBodyStyle }, t('关联任务（引用 / 旧票报告）：', 'Related tasks (references / legacy reports): ') + value.ticketIds.map(id => (0, client_task_progress_js_1.taskHandle)(t, row.workflowId, id) + resolveTask(props.records, row.workflowId, id, t).title).join(t('；', '; '))) : null, decisionLongText(t('已记录结果', 'Recorded result'), (0, decision_result_js_1.decisionResultText)(value.result)), (0, react_1.createElement)('details', { style: { borderTop: decisionBorder, padding: '8px 0' } }, (0, react_1.createElement)('summary', null, t('标识与来源', 'Identifiers and sources')), (0, react_1.createElement)('p', { style: decisionBodyStyle }, '工作流：' + row.workflowId + ' · 事项：' + row.decisionId + ' · 裁决者：' + decisionAddresseeText(row)), source === undefined ? (0, react_1.createElement)('p', null, '当前版本来源未知') : (0, react_1.createElement)('p', { style: decisionBodyStyle }, '来源（authored）：' + source.author.kind + ' / ' + source.author.principalId + ' · 修订 ' + source.revision + (source.references.length ? ' · 引用：' + source.references.join('；') : ''))), props.decisionOnly ? null : (0, react_1.createElement)(DecisionTechnicalDetails, { label: t('技术详情', 'Technical details'), value: row }), props.edit && !(props.decisionOnly && props.updated) ? (0, react_1.createElement)(dsh_client_ui_primitives_1.Button, { variant: 'ghost', onClick: props.edit, size: 'sm', style: { marginTop: '8px', maxWidth: '100%', height: 'auto', whiteSpace: 'normal', overflowWrap: 'anywhere', textAlign: 'left' } }, props.decisionOnly ? t('答复此项', 'Reply') : t('阅读 / 编辑：', 'Read / edit: ') + preview) : null));
}
/** Mount with an authorization identity key. Open items retain their original region on classification changes. */
function DecisionQueues(props) {
    const t = props.labels ?? (zh => zh);
    const records = inputRecords(props.view);
    const [opened, setOpened] = (0, react_1.useState)({ pending: [], check: [], other: [] });
    if (records === null || !Array.isArray(records.decisions))
        return diagnostic(t('裁决账本未知：未返回授权事项列表，不作空清单或 0。', 'Decision ledger unknown: no authorized list returned. Do not infer an empty list or zero.'));
    const all = uniqueDecisionRecords(records.decisions);
    const matches = { pending: isPendingUserDecision, check: (row) => isAwaitingImplementation(row) || isNonUserPending(row), other: (row) => !isPendingUserDecision(row) && !isAwaitingImplementation(row) && !isNonUserPending(row) };
    const rows = (group) => all.filter(row => matches[group](row) || opened[group].includes(decisionRecordKey(row)));
    const items = (group) => rows(group).map(row => (0, react_1.createElement)('article', { key: decisionRecordKey(row), 'data-decision-key': props.view.sessionId + ':' + row.workflowId + ':' + row.decisionId }, (0, react_1.createElement)(DecisionReadingItem, { t: props.t, decision: row, records, decisionOnly: props.view.policy.decisionOnly, template: props.template, updated: !matches[group](row), edit: props.edit === undefined ? undefined : () => props.edit(row),
        onOpen: (open) => setOpened(current => { const key = decisionRecordKey(row), keys = current[group]; return { ...current, [group]: open ? [...new Set([...keys, key])] : keys.filter(item => item !== key) }; }) })));
    return (0, react_1.createElement)('div', { style: { minWidth: 0, textAlign: 'left' } }, (0, react_1.createElement)('section', { 'aria-label': t('待你裁决', 'Pending your decision') }, (0, react_1.createElement)('h4', { style: { fontSize: '14px', margin: '12px 0 6px' } }, t('待你裁决 ', 'Pending your decision ') + countText(records.summary.pendingUserDecisionCount)), decisionSummaryMismatch(t('待你裁决', 'Pending your decision'), records.summary.pendingUserDecisionCount, all.filter(isPendingUserDecision).length), rows('pending').length ? items('pending') : (0, react_1.createElement)('p', { style: { fontSize: '12px', color: decisionSecondary } }, t('本次授权账本未返回待你裁决事项；不从空明细重算摘要计数。', 'No pending decisions returned in this authorized view. The summary count remains authoritative.'))), props.view.policy.decisionOnly ? null : (0, react_1.createElement)('section', { 'aria-label': t('记录核对', 'Record checks') }, (0, react_1.createElement)('h4', { style: { fontSize: '14px', margin: '12px 0 6px' } }, t('记录核对', 'Record checks')), recordCheckFacts(records, t), items('check')), props.view.policy.decisionOnly ? null : (0, react_1.createElement)('details', { 'aria-label': t('其他裁决记录', 'Other decisions') }, (0, react_1.createElement)('summary', { style: { fontSize: '13px', color: decisionSecondary, cursor: 'pointer' } }, t('其他裁决记录（不是待你裁决） · ', 'Other decisions (not awaiting you) · ') + all.filter(matches.other).length + t(' 条', '')), items('other')));
}
function decisionReadingIdentity(view) {
    const scope = view.records?.scope;
    const scopeIdentity = scope?.kind === 'assigned' ? [scope.kind, scope.workflowId, Array.isArray(scope.ticketIds) ? [...scope.ticketIds].sort() : null] : scope?.kind ?? null;
    return JSON.stringify([summaryReadingIdentity(view), view.policyGrants.revision, scopeIdentity, inputRecords(view) !== null]);
}
function recordCheckFacts(records, t = zh => zh) {
    const rows = Array.isArray(records.decisions) ? uniqueDecisionRecords(records.decisions) : null;
    return (0, react_1.createElement)('div', { style: { fontSize: '12px', color: decisionSecondary, lineHeight: 1.6 } }, (0, react_1.createElement)('p', { style: { margin: '6px 0' } }, t('原待落实标记 ', 'Legacy implementation flags: ') + countText(records.summary.awaitingImplementationCount) + t('，不等于未完成任务；保留原始兼容标记，需按任务依据核对。', '. These are not unfinished task counts. Check the underlying tasks.')), (0, react_1.createElement)('p', { style: { margin: '6px 0' } }, t('非用户 pending 记录：', 'Pending for others: ') + (rows === null ? t('未知', 'Unknown') : rows.filter(isNonUserPending).length) + t('（当前授权列表）；与原待落实标记可重叠，不能相加。', ' (authorized list). May overlap with legacy flags; do not add them.')), rows === null ? diagnostic(t('核对清单未知：未返回授权事项列表，不作空清单或 0。', 'No authorized list returned. Count unknown, not zero.')) : (0, react_1.createElement)('div', null, decisionSummaryMismatch(t('原待落实标记', 'Legacy flags'), records.summary.awaitingImplementationCount, rows.filter(isAwaitingImplementation).length), decisionSummaryMismatch(t('待你裁决', 'Pending your decision'), records.summary.pendingUserDecisionCount, rows.filter(isPendingUserDecision).length)));
}
function inputDecisionDetails(view, category, openedKeys, t, template, disclosure) {
    const records = inputRecords(view);
    if (records === null || !Array.isArray(records.decisions))
        return diagnostic('裁决账本未知：' + (inputReadFailure(view, 'records') ?? '未返回可读事项'));
    // Keep deliberately opened identities; bodies always come from the current authorized projection.
    const decisions = openedKeys.flatMap(key => { const row = records.decisions.find(row => decisionRecordKey(row) === key); return row === undefined ? [] : [row]; });
    return (0, react_1.createElement)('div', null, (0, react_1.createElement)('p', { style: { color: decisionSecondary, margin: '6px 0', fontSize: '12px' } }, countingScopeText(records.summary.countingScope) + '；只读查看，不标记已读或解决事项。可在原聊天中回答。'), decisions.length === 0 ? diagnostic('本次授权账本未返回此类事项；不从空明细重算摘要计数。') : null, category === 'awaiting' ? recordCheckFacts(records) : decisionSummaryMismatch('待你裁决', records.summary.pendingUserDecisionCount, uniqueDecisionRecords(records.decisions).filter(isPendingUserDecision).length), decisions.map(decision => {
        const key = decisionRecordKey(decision);
        return (0, react_1.createElement)(DecisionReadingItem, { key, t, decision, records, decisionOnly: view.policy.decisionOnly, template, open: disclosure?.expanded.includes(key),
            ...(disclosure === undefined ? {} : { onOpen: (open) => disclosure.toggle(key, open) }),
            updated: category === 'pending' ? !isPendingUserDecision(decision) : !(isAwaitingImplementation(decision) || isNonUserPending(decision)) });
    }));
}
function summaryReadingIdentity(view) {
    const i = view.instance, c = view.caller;
    // A lightweight mode change invalidates older full views, open panels and draft actions.
    return JSON.stringify([view.sessionId, i.instrumentInstanceId, i.ownerSessionId, i.controlWorkspaceId, c.kind, c.principalId, c.sessionId, view.policy.decisionOnly === true]);
}
function notificationReadingIdentity(view) {
    return JSON.stringify([summaryReadingIdentity(view), view.policyGrants.revision]);
}
function createNotificationReading() {
    const empty = { sessionId: null, scope: null, key: null, identity: null, summaryIdentity: null };
    let value = empty;
    const listeners = new Set();
    return { getSnapshot: () => value, subscribe: listener => { listeners.add(listener); return () => { listeners.delete(listener); }; },
        select: (view, key) => {
            const scope = view !== null && key !== null ? (0, client_notifications_js_1.notificationScope)(view) : null;
            const next = view !== null && scope !== null ? { sessionId: view.sessionId, scope, key, identity: notificationReadingIdentity(view), summaryIdentity: summaryReadingIdentity(view) } : empty;
            if (value.sessionId === next.sessionId && value.scope === next.scope && value.key === next.key && value.identity === next.identity)
                return;
            value = next;
            for (const listener of listeners)
                listener();
        } };
}
function notificationSummaryIdentity(summary, sessionId, observation = summary.getSnapshot()) {
    return summary.sessionId === sessionId && permitsCollaboration(observation, sessionId) ? summaryReadingIdentity(observation.value) : null;
}
function DecisionNotificationSeat(props) {
    const { observer: summary } = useStableObservation(props.summary);
    const observation = useSummaryObservation(summary);
    const { observer, key } = useStableObservation(props.observer);
    const identity = notificationSummaryIdentity(summary, props.sessionId, observation);
    if (identity === null)
        return null;
    const isEligible = (view) => view.policy.collaborationEnabled === true && (0, client_input_progress_js_1.teamInputHint)(view.team) === null && summaryReadingIdentity(view) === identity
        && notificationSummaryIdentity(summary, props.sessionId) === identity;
    return (0, react_1.createElement)(client_notifications_js_1.DecisionNotifications, { key, sessionId: props.sessionId, observer, isEligible, onOpenDecision: (workflowId, decisionId) => {
            const latest = observer.getSnapshot();
            if (latest.status !== 'ready' || observer.sessionId !== props.sessionId || !isEligible(latest.value) || inputRecords(latest.value) === null)
                return;
            const scope = (0, client_notifications_js_1.notificationScope)(latest.value), row = latest.value.records?.decisions.find(row => row.workflowId === workflowId && row.decisionId === decisionId);
            if (scope !== null && row !== undefined && isPendingUserDecision(row))
                props.reading.select(latest.value, decisionRecordKey(row));
        } });
}
function DecisionNotificationReader(props) {
    const { observer: summary, key } = useStableObservation(props.summary);
    const observation = useSummaryObservation(summary);
    const summaryIdentity = notificationSummaryIdentity(summary, props.sessionId, observation);
    return summaryIdentity === null ? null : (0, react_1.createElement)(ObservedDecisionNotificationReader, { ...props, summary, summaryIdentity, key });
}
function ObservedDecisionNotificationReader(props) {
    const t = useDecisionText(props.workflowLocale);
    const observation = useObservation(props.observer), store = props.reading;
    const selection = (0, react_1.useSyncExternalStore)(store.subscribe, store.getSnapshot, store.getSnapshot);
    const view = observation.status === 'ready' ? observation.value : null;
    const scope = view === null ? null : (0, client_notifications_js_1.notificationScope)(view);
    const identityMatches = props.observer.sessionId === props.sessionId && (view === null || (view.sessionId === props.sessionId && notificationReadingIdentity(view) === selection.identity));
    const unknown = view === null || scope === null || inputRecords(view) === null;
    const present = view?.records?.decisions.some(row => decisionRecordKey(row) === selection.key) === true;
    const summaryMatches = () => selection.summaryIdentity === props.summaryIdentity && notificationSummaryIdentity(props.summary, props.sessionId) === props.summaryIdentity;
    const valid = selection.sessionId === props.sessionId && selection.key !== null && identityMatches && (view === null || view.policy.collaborationEnabled === true && (0, client_input_progress_js_1.teamInputHint)(view.team) === null)
        && summaryMatches() && (scope === null || scope === selection.scope) && (unknown || present);
    const close = () => { if (store.getSnapshot() === selection)
        store.select(null, null); };
    (0, react_1.useEffect)(() => { if (selection.sessionId === props.sessionId && !valid && selection.key !== null && store.getSnapshot() === selection)
        store.select(null, null); }, [store, valid, selection, props.sessionId]);
    (0, react_1.useEffect)(() => () => { if (store.getSnapshot().sessionId === props.sessionId)
        store.select(null, null); }, [store, props.sessionId]);
    if (!valid)
        return null;
    const draftIsCurrent = () => {
        const latest = props.observer.getSnapshot();
        return store.getSnapshot() === selection && summaryMatches() && latest.status === 'ready' && (0, client_input_progress_js_1.teamInputHint)(latest.value.team) === null
            && notificationReadingIdentity(latest.value) === selection.identity && (0, client_notifications_js_1.notificationScope)(latest.value) === selection.scope;
    };
    return (0, react_1.createElement)('section', { 'aria-label': '通知裁决阅读', style: { boxSizing: 'border-box', width: 'calc(100% - 2 * var(--dsh-composer-side-clearance, 16px))', maxWidth: 'var(--dsh-composer-card-max-width, 952px)', marginInline: 'auto', padding: '8px 12px', maxHeight: '50vh', overflow: 'auto', overflowWrap: 'anywhere' } }, (0, react_1.createElement)(dsh_client_ui_primitives_1.Button, { type: 'button', onClick: close }, '关闭通知阅读'), unknown || view === null ? diagnostic('裁决读取未知；暂停显示正文，待相同授权范围恢复后继续阅读。') : inputDecisionDetails(view, 'pending', [selection.key], t, decisionTemplateAccess(props, view, null, draftIsCurrent)));
}
function inputRunningDetails(view, props) {
    const windows = inputWindows(view);
    const failure = inputReadFailure(view, 'native-executions');
    const assigned = inputRecords(view)?.scope?.kind === 'assigned' || windows?.scope?.kind === 'assigned' || view.caller.kind === 'agent';
    // Neither a persisted state nor execution leases prove live activity. This is a bounded observation, never a roster.
    const rows = failure !== null || assigned || !Array.isArray(view.nativeExecutions) ? null : view.nativeExecutions.filter(row => row.activity === 'running');
    return (0, react_1.createElement)('div', null, windows === null ? diagnostic('宿主在跑数未知：' + (inputReadFailure(view, 'windows') ?? '未返回窗口'))
        : diagnostic('宿主在跑数：' + countText(windows.S.used) + (hasKnownNativeRunningTotal(windows) ? '' : '（已知下界；总数未知）') + (windows.S.countReason ? ' · ' + windows.S.countReason : '')), diagnostic('本次可观测在跑明细：' + (rows === null ? '未知/受限' : rows.length + ' 条') + '；最近原生观测快照默认最多 64 行，明细可能不完整，即使条数相等也不代表完整在跑名册。租约仅作审计，不是实时名册。'), rows === null ? diagnostic('原生明细' + (failure ?? (assigned ? '受限：仅 owner 协调者可读取，不展示 sibling。' : '未知：未返回 nativeExecutions。')))
        : rows.length === 0 ? diagnostic('本次未返回 activity=running 的可观测记录，不代表没有在跑子代理。')
            : (0, react_1.createElement)(client_subagents_js_1.NativeSubagentTree, { ...props, view, rows, describeRow: nativeExecutionText }), windows?.S.depth == null ? diagnostic('深度结构未知/不可测量。') : (0, react_1.createElement)('div', null, diagnostic('深度结构：直接 ' + countText(windows.S.depth.direct) + ' · 更深 ' + countText(windows.S.depth.deeper) + ' · 深度未知 ' + countText(windows.S.depth.unknown)), Object.entries(windows.S.depth.levels).map(([level, count]) => (0, react_1.createElement)('p', { key: level }, '距离 ' + level + '：' + countText(count)))));
}
/** Exact scope comes only from a freshly authorized full result, not countingScope. */
function inputResumeCut(view, category) {
    const scope = inputRecords(view)?.scope;
    if (view.policy.workspaceVerified !== true || scope == null || scope.kind !== 'coordinator'
        && (scope.kind !== 'assigned' || !Array.isArray(scope.ticketIds)))
        return null;
    const windows = inputWindows(view), windowScope = windows?.scope;
    if (windows !== null && (windowScope == null || windowScope.kind !== 'coordinator'
        && (windowScope.kind !== 'assigned' || !Array.isArray(windowScope.ticketIds))))
        return null;
    return JSON.stringify([decisionReadingIdentity(view), windowScope?.kind === 'assigned'
            ? [windowScope.kind, windowScope.workflowId, [...windowScope.ticketIds].sort()] : windowScope?.kind ?? null,
        category === 'S' && inputReadFailure(view, 'native-executions') !== null, view.team?.role ?? null]);
}
function ObservedInputSummary(props) {
    const { observer, key } = useStableObservation(props.observer);
    const observation = useObservation(observer);
    const t = useDecisionText(props.workflowLocale);
    const { summary, sessionId, assignedProof } = props;
    const summaryCut = () => assignedProof === undefined || summary?.getCurrentVersion() === assignedProof;
    const target = summary === undefined || !summaryCut() ? undefined : verifiedInputTarget(summary, sessionId);
    const superseded = props.prior?.has(observation) === true;
    const view = !superseded && observation.status === 'ready' && props.sessionId === observer.sessionId && observation.value.sessionId === props.sessionId
        && (props.summaryIdentity === undefined || summaryReadingIdentity(observation.value) === props.summaryIdentity)
        && (summary === undefined || target !== undefined && sameInputTarget(fullInputTarget(observation.value), target)) ? observation.value : null;
    const currentSummaryPermits = (display, identity = props.summaryIdentity) => props.summary?.sessionId === props.sessionId
        && summaryCut() && permitsSummaryDisplay(props.summary.getSnapshot(), props.sessionId, display, identity);
    const shown = view?.policy.collaborationEnabled === true && view.policy.display.inputSummary && observer.getDisplay()?.inputSummary !== false
        && (props.summary === undefined || currentSummaryPermits('inputSummary', summaryReadingIdentity(view)));
    const permitKey = target === undefined ? null : JSON.stringify([target.identity, target.scope]);
    const [permit, setPermit] = (0, react_1.useState)(() => ({ observer, sessionId, key: permitKey, allowed: false }));
    const same = permit.observer === observer && permit.sessionId === sessionId && permit.key === permitKey;
    const allowed = view !== null ? shown : observation.status === 'unknown' && same && permit.allowed && currentSummaryPermits('inputSummary');
    if (!same || view !== null && permit.allowed !== shown)
        setPermit({ observer, sessionId, key: permitKey, allowed: shown });
    // The verified current lightweight result can show a noninteractive loading
    // shell while the authorized new input witness takes over from an old full
    // result. Keep the same DOM through the render-to-layout-effect handoff.
    const handingOff = props.awaitingHandoff === true && view === null && target !== undefined && observation.status === 'ready';
    const loading = (handingOff || superseded || props.inputPending === true || observation.status === 'unknown' && observation.error === null) && props.summaryAvailable === true
        && observer.sessionId === props.sessionId && currentSummaryPermits('inputSummary');
    const currentInput = (0, react_1.useCallback)((expected) => {
        if (summary === undefined)
            return true;
        if (assignedProof !== undefined && summary.getCurrentVersion() !== assignedProof)
            return false;
        const proof = verifiedInputTarget(summary, sessionId), latest = observer.getSnapshot();
        return proof !== undefined && latest.status === 'ready' && matchesInputRead(latest.value, proof)
            && decisionReadingIdentity(latest.value) === decisionReadingIdentity(expected) && latest.value.team?.role === expected.team?.role;
    }, [summary, sessionId, observer, assignedProof]);
    const policyObserver = (0, react_1.useMemo)(() => summary === undefined ? observer : { ...observer, getSnapshot: () => {
            const state = observer.getSnapshot();
            if (state.status !== 'ready')
                return state;
            if (assignedProof !== undefined && summary.getCurrentVersion() !== assignedProof)
                return SESSION_UNKNOWN;
            const proof = verifiedInputTarget(summary, sessionId);
            return proof !== undefined && matchesInputRead(state.value, proof) ? state : SESSION_UNKNOWN;
        } }, [observer, summary, sessionId, assignedProof]);
    const navigation = (0, react_1.useMemo)(() => {
        const source = props.subagentNavigation;
        if (source === undefined || summary === undefined)
            return source;
        const wrapped = new WeakMap();
        return { subscribe: source.subscribe, getSnapshot: () => {
                const port = source.getSnapshot();
                if (port === null)
                    return null;
                let guarded = wrapped.get(port);
                if (guarded === undefined) {
                    guarded = { available: (id, parent) => port.available(id, parent), open: (id, parent, expected) => currentInput(expected) && port.open(id, parent, expected) };
                    wrapped.set(port, guarded);
                }
                return guarded;
            } };
    }, [props.subagentNavigation, summary, currentInput]);
    // Render-time fencing prevents even one stale frame on a new Session/instance or an unreadable/gated view.
    // Healthy refresh keeps selection/DOM. Only removal of a focused trigger or explicit close repairs focus.
    const identity = JSON.stringify([key, props.sessionId, observer.sessionId, shown, view === null ? null : decisionReadingIdentity(view), view?.policy.extensionEnabled, view?.policy.workspaceEnabled,
        view !== null && !view.policy.decisionOnly && inputWindows(view) !== null, view?.team?.role ?? null]);
    const [localReading, setLocalReading] = (0, react_1.useState)(null);
    const { reading, setReading } = props.readingControl ?? { reading: localReading, setReading: setLocalReading };
    const [regionPrefix] = (0, react_1.useState)(() => props.readingControl?.regionId ?? 'workflows-input-details-' + ++nextInputDisclosureId);
    const records = view === null ? null : inputRecords(view);
    const decisionOnly = view?.policy.decisionOnly === true;
    const pending = records?.summary.pendingUserDecisionCount;
    const policy = view?.ownerDecisionPolicy;
    const policyActive = policy?.status === 'active';
    const canShow = (category) => !(0, client_delivery_map_js_1.isDeliveryFilter)(category) && category !== 'settings' || !!view?.deliveryMap && !decisionOnly && !view.team;
    const selection = reading !== null && shown && view !== null && canShow(reading.category) && reading.identity === identity
        && reading.cut === inputResumeCut(view, reading.category) ? reading : null;
    const selected = selection?.category ?? null;
    const team = view?.team?.role === 'lead' ? view.team : undefined;
    const temporary = isTemporaryFullRead(observation);
    const hardFullLoss = (snapshot) => snapshot === FULL_READ_INVALIDATED
        || snapshot.status === 'unknown' && snapshot.error !== null && !isTemporaryFullRead(snapshot);
    const fullReadFailed = hardFullLoss(observation);
    const mayResume = reading?.cut != null && currentSummaryPermits('inputSummary', reading.reader);
    const select = (category) => {
        if (view !== null && canShow(category) && currentInput(view))
            setReading({ identity, cut: inputResumeCut(view, category), reader: summaryReadingIdentity(view), category, expandedKeys: [], scrollTop: 0,
                decisionKeys: uniqueDecisionRecords(records?.decisions ?? []).filter(row => category === 'pending' ? isPendingUserDecision(row) : category === 'awaiting' && (isAwaitingImplementation(row) || isNonUserPending(row))).map(decisionRecordKey) });
    };
    const { opening, clearOpening } = props.readingControl ?? {};
    // A hard rejection and a succeeding fetch may be batched into a single render.
    // Revoke inert intent at the publication seam rather than relying on that render.
    (0, react_1.useLayoutEffect)(() => observer.subscribe(() => {
        if (!hardFullLoss(observer.getSnapshot()))
            return;
        setReading(null);
        clearOpening?.();
    }), [observer, setReading, clearOpening]);
    const recoveringOpening = temporary && opening != null && currentSummaryPermits('inputSummary', opening.reader);
    const retryingOpening = (0, react_1.useRef)(false);
    const [retrying, setRetrying] = (0, react_1.useState)(false);
    const mayActOnOpening = () => opening != null && recoveringOpening && props.summaryAvailable !== false
        && observer.getSnapshot() === observation && currentSummaryPermits('inputSummary', opening.reader);
    const retryOpening = () => {
        if (retryingOpening.current || props.inputPending === true || !mayActOnOpening())
            return;
        retryingOpening.current = true;
        setRetrying(true);
        void observer.refresh().finally(() => { retryingOpening.current = false; setRetrying(false); });
    };
    (0, react_1.useLayoutEffect)(() => {
        if (opening == null || superseded)
            return;
        if (observation.status === 'ready' || fullReadFailed) {
            if (shown && view !== null && (0, client_input_progress_js_1.teamInputHint)(view.team) === null && inputOpeningCut(view) === opening.cut)
                select(opening.category);
            clearOpening?.();
        }
    });
    (0, react_1.useLayoutEffect)(() => {
        if (reading === null || superseded)
            return;
        if (observation.status === 'ready' && selection === null || fullReadFailed || temporary && !mayResume) {
            setReading(previous => previous === reading ? null : previous);
        }
        else if (selection !== null && records !== null && Array.isArray(records.decisions)) {
            const available = new Set(records.decisions.map(decisionRecordKey));
            const keys = selection.decisionKeys.filter(key => available.has(key));
            if (keys.length !== selection.decisionKeys.length)
                setReading(previous => previous === selection
                    ? { ...selection, decisionKeys: keys, expandedKeys: selection.expandedKeys.filter(key => available.has(key)) } : previous);
        }
    }, [reading, superseded, observation, selection, fullReadFailed, temporary, mayResume, records, setReading]);
    const root = (0, react_1.useRef)(null);
    const region = (0, react_1.useRef)(null);
    const focusOnOpening = (0, react_1.useRef)(false);
    (0, react_1.useLayoutEffect)(() => {
        if (opening?.returnFocus)
            focusOnOpening.current = true;
        const section = root.current;
        if (!focusOnOpening.current || section === null)
            return;
        const { activeElement, body } = section.ownerDocument;
        if (selected !== null) {
            focusOnOpening.current = false;
            const fromStatus = ((0, client_delivery_map_js_1.isDeliveryFilter)(selected) || selected === 'settings') && section.contains(activeElement)
                && activeElement?.getAttribute('data-input-entrance') === selected;
            if (fromStatus || activeElement === body || activeElement === section)
                region.current?.focus({ preventScroll: true });
        }
        else if (opening && activeElement === body)
            section.focus({ preventScroll: true });
    });
    (0, react_1.useLayoutEffect)(() => {
        if (selected !== null && region.current !== null)
            region.current.scrollTop = selection?.scrollTop ?? 0;
    }, [selected]);
    const pendingTrigger = (0, react_1.useRef)(null);
    const removedFocus = (0, react_1.useRef)(null);
    const closeFocus = (0, react_1.useRef)(null);
    const pendingRef = (0, react_1.useCallback)((node) => {
        const previous = pendingTrigger.current;
        if (node === null && previous !== null && previous.ownerDocument.activeElement === previous)
            removedFocus.current = identity;
        pendingTrigger.current = node;
    }, [identity]);
    (0, react_1.useLayoutEffect)(() => {
        const removed = removedFocus.current, closing = closeFocus.current;
        removedFocus.current = null;
        closeFocus.current = null;
        if (!shown || view === null || props.summaryAvailable === false)
            return;
        const category = closing?.identity === identity ? closing.category : null;
        const target = decisionOnly && (category !== null || removed === identity && pending === 0) ? '[data-input-entrance="pending"]' : category === null
            ? removed === identity && pending === 0 ? selected === 'pending' || selected === 'awaiting' ? '[aria-label="切换到裁决"]' : '[data-input-entrance="T"]' : null
            : '[data-input-entrance="' + (category === 'awaiting' ? 'T' : category) + '"]';
        if (target !== null)
            (root.current?.querySelector(target)
                ?? (category === 'pending' ? root.current?.querySelector('[data-wf-settings]') : null)
                ?? root.current?.querySelector('[data-wf-source]')
                ?? root.current?.querySelector('[data-input-entrance="T"]'))?.focus({ preventScroll: true });
    });
    const close = () => {
        if (view !== null && !currentInput(view))
            return;
        const region = root.current?.querySelector('[role="region"]');
        const activeElement = root.current?.ownerDocument.activeElement ?? null;
        if (selected !== null) {
            const inside = region?.contains(activeElement) === true;
            const toggle = root.current?.contains(activeElement) === true && activeElement?.getAttribute('data-input-entrance') === selected;
            if ((inside || toggle) && props.readingControl?.saveCompactFocus)
                props.readingControl.saveCompactFocus(selected);
            else if (inside)
                closeFocus.current = { identity, category: selected };
        }
        setReading(null);
    };
    if (!allowed && !loading && !recoveringOpening)
        return null;
    const frame = (content, fallback) => {
        const control = props.readingControl;
        if (!control)
            return content;
        return inputFrame(t, control.disclosure, regionPrefix + '-summary', control.decisionCount === undefined ? fallback : control.decisionCount, content);
    };
    if (!shown || view === null || props.summaryAvailable === false)
        return frame((0, react_1.createElement)('section', { ref: root, tabIndex: -1, 'aria-label': '协作进度摘要', style: inputSummaryStyle }, diagnostic(retrying || !allowed && loading && !recoveringOpening ? '正在加载协作进度…' : '协作状态暂不可用，正在恢复；不显示旧正文或计数。'), recoveringOpening ? (0, react_1.createElement)('div', { style: { display: 'flex', gap: 12 } }, (0, react_1.createElement)('button', { type: 'button', style: inputTextButtonStyle, disabled: retrying || props.inputPending === true, onClick: retryOpening }, '重试读取详情'), (0, react_1.createElement)('button', { type: 'button', style: inputTextButtonStyle, onClick: () => { if (mayActOnOpening())
                clearOpening?.(); } }, '取消打开详情')) : null));
    const teamHint = (0, client_input_progress_js_1.teamInputHint)(view.team, decisionOnly, t);
    if (teamHint !== null)
        return frame((0, react_1.createElement)('section', { ref: root, tabIndex: -1, 'aria-label': '协作进度摘要', style: inputSummaryStyle }, (0, react_1.createElement)('p', { role: 'status' }, teamHint), props.readingControl?.returnToCompact ? (0, react_1.createElement)('button', { type: 'button', onClick: props.readingControl.returnToCompact, style: inputTextButtonStyle }, '返回轻量摘要') : null));
    const workflowProjection = decisionOnly || view.deliveryMap || records === null ? null : inputSummaryWorkflows(records);
    const workflows = workflowProjection?.workflows ?? [];
    // Collapsing without an enabled details entrance would make the omitted rows unreachable.
    const identityOfView = summaryReadingIdentity(view);
    const rightPanel = view.policy.display.rightPanel && (props.summary === undefined || currentSummaryPermits('rightPanel', identityOfView));
    const visible = rightPanel ? workflows.slice(0, INPUT_SUMMARY_WORKFLOW_LIMIT) : workflows;
    const hidden = rightPanel ? workflows.slice(INPUT_SUMMARY_WORKFLOW_LIMIT) : [];
    const openDetails = () => {
        const latest = observer.getSnapshot();
        if (currentInput(view) && latest.status === 'ready' && summaryReadingIdentity(latest.value) === identityOfView && latest.value.policy.collaborationEnabled === true
            && latest.value.policy.display.inputSummary && latest.value.policy.display.rightPanel
            && (props.summary === undefined || currentSummaryPermits('inputSummary', identityOfView) && currentSummaryPermits('rightPanel', identityOfView)))
            props.openDetails();
    };
    const entrance = (category, text, direct = false) => (0, react_1.createElement)('button', {
        key: category, type: 'button', ref: category === 'pending' ? pendingRef : undefined, 'data-input-entrance': category, 'aria-label': direct ? '直接查看记录核对' : category === 'T' ? t(INPUT_DISCLOSURES.T.entrance, 'View T task occupancy') : INPUT_DISCLOSURES[category].entrance, 'aria-expanded': selected === category,
        ...(typeof text === 'string' ? { children: text } : text),
        'aria-controls': regionPrefix, style: { color: INPUT_DISCLOSURES[category].color },
        onClick: () => selected === category ? close() : select(category),
    });
    const windows = inputWindows(view);
    const windowEntrance = (category) => (0, client_input_overview_js_1.inputWindow)(category, windows, view.deliveryMap, t, entrance, windows === null || hasKnownNativeRunningTotal(windows));
    const status = (0, client_delivery_map_js_1.isDeliveryFilter)(selected) ? { ...(0, client_delivery_map_js_1.deliveryStatus)(selected, t), count: view.deliveryMap?.progress?.[selected] } : null;
    const regionLabel = selected === null ? undefined : (0, client_delivery_map_js_1.isDeliveryFilter)(selected) ? status?.title
        : selected === 'settings' ? t('裁决设置', 'Decision settings')
            : selected === 'T' ? t(INPUT_DISCLOSURES.T.region, 'T task occupancy details') : INPUT_DISCLOSURES[selected].region;
    const settings = view.deliveryMap ? 'settings' : 'pending';
    const closeLabel = t('关闭详情', 'Close details');
    const openSource = source => currentInput(view) && observer.getSnapshot() === observation
        && props.openDocument?.(view.instance.controlWorkspaceId, source) === true;
    return frame((0, react_1.createElement)('section', { ref: root, tabIndex: -1, 'aria-label': '协作进度摘要', style: inputSummaryStyle }, (0, react_1.createElement)(client_input_overview_js_1.InputOverview, { t, openSource, map: decisionOnly ? undefined : view.deliveryMap, regionId: regionPrefix,
        ticketWindow: decisionOnly ? null : windowEntrance('T'),
        settings: view.deliveryMap || pending === 0 ? (0, client_input_overview_js_1.decisionSettings)(t, regionPrefix, selected === settings, focused => {
            if (selected === settings)
                return close();
            focusOnOpening.current = focused;
            select(settings);
        }, settings) : null,
        decision: pending === 0 ? null : entrance('pending', '待你裁决 ' + countText(pending)),
        running: decisionOnly ? null : team === undefined ? windowEntrance('S') : entrance('M', (0, client_input_progress_js_1.teamDeliveryText)(team, t)),
        selected: (0, client_delivery_map_js_1.isDeliveryFilter)(selected) ? selected : null, onStatus: (key, focused) => {
            if (selected === key)
                return close();
            if (!currentInput(view))
                return;
            focusOnOpening.current = focused;
            select(key);
        },
        fallback: decisionOnly ? null : records === null ? diagnostic(t('节点进度未知', 'Node progress unknown'))
            : (0, client_input_overview_js_1.recordCounts)(t, taskReferenceCount(records, t), countText(records.summary.totalTickets), records.summary.countingScope === 'assignment') }, policyActive ? (0, react_1.createElement)('span', { key: 'recommendation-policy', 'data-recommendation-policy': 'active', title: t('推荐支持预授权已启用', 'Recommendation preauthorization enabled') + (policy?.expiresAt === null ? t(' · 持续生效', ' · Until turned off') : ''), 'aria-label': t('推荐支持预授权已启用', 'Recommendation preauthorization enabled') + (policy?.expiresAt === null ? t('（持续生效）', ' (until turned off)') : ''), style: { color: 'var(--dsw-alias-state-success-primary, #2f855a)', fontWeight: 600, whiteSpace: 'nowrap' } }, t('推荐支持 启用', 'Recommendation support on')) : null, !decisionOnly && pending === 0 && needsRecordCheck(records) ? entrance('awaiting', '记录核对', true) : null, props.readingControl?.returnToCompact ? (0, react_1.createElement)('button', { type: 'button', onClick: props.readingControl.returnToCompact }, '返回轻量摘要') : null), decisionOnly || view.deliveryMap ? null : (0, react_1.createElement)('div', { 'aria-label': '工作流进度', style: { maxHeight: '96px', overflowY: 'auto', width: '100%', minHeight: 0 } }, workflowProjection?.markerCoverageIncomplete ? diagnostic('任务标记未知：当前授权引用覆盖不完整。') : null, ...visible.flatMap(workflow => workflow.markerCounts === null || workflow.referenceCount !== null && workflow.referenceCount > 0
        ? [(0, client_task_progress_js_1.workflowReferenceSummaryLine)(workflow.workflowId, workflow.referenceCount, countText(workflow.ticketCount), workflow.markerCounts),
            ...workflow.axes.map(axis => workflowSummaryLine(workflow.workflowId, axis))]
        : workflow.ticketCount === 0
            ? [(0, react_1.createElement)('div', { key: workflow.workflowId + ':no-tickets' }, workflow.workflowId + ' / ' + workflow.axes.map(axis => axis.label).join(' / ') + ' · 暂无节点')]
            : workflow.axes.map(axis => workflowSummaryLine(workflow.workflowId, axis))), hidden.length === 0 ? null : (0, react_1.createElement)('button', { key: 'workflow-rest', type: 'button', onClick: openDetails,
        'aria-label': '查看其余 ' + hidden.length + ' 个工作流的完整详情', style: inputTextButtonStyle }, '其余 ' + hidden.length + ' 个工作流 · 查看详情')), (0, react_1.createElement)('section', {
        ref: region, id: regionPrefix, role: 'region', tabIndex: -1, 'aria-label': regionLabel,
        onKeyDown: (event) => {
            if (event.key === 'Escape' && !event.defaultPrevented) {
                event.preventDefault();
                event.stopPropagation();
                close();
            }
        },
        onScroll: (event) => {
            if (event.target !== event.currentTarget || selection === null || !currentInput(view))
                return;
            const scrollTop = event.currentTarget.scrollTop;
            setReading(previous => previous?.identity === identity && previous.category === selected && previous.scrollTop !== scrollTop
                ? { ...previous, scrollTop } : previous);
        },
        hidden: selected === null, style: { width: '100%', minWidth: 0, maxHeight: 'min(320px, 35vh)', overflowY: 'auto', textAlign: 'left' },
    }, selected === null ? null : (0, react_1.createElement)('div', { 'data-wf-panel': '' }, (0, react_1.createElement)('div', { 'data-wf-toolbar': '' }, status ? (0, react_1.createElement)('h3', { style: { borderInlineStart: '3px solid ' + status.color } }, regionLabel, (0, react_1.createElement)('span', { style: { color: status.color, marginInlineStart: 8 } }, status.count)) : null, decisionOnly && rightPanel && typeof pending === 'number' && pending > 0 ? (0, react_1.createElement)(dsh_client_ui_primitives_1.Button, { variant: 'ghost', size: 'sm', onClick: openDetails }, '在右栏查看并答复') : null, decisionOnly || status ? null : (0, react_1.createElement)('nav', { 'aria-label': '协作详情导航' }, ['pending', 'T', team === undefined ? 'S' : 'M'].map(category => {
        const active = selected === category || category === 'pending' && selected === 'awaiting';
        const label = category === 'pending' ? t('裁决', 'Decisions') : category === 'M' ? t('成员', 'Members') : category;
        return (0, react_1.createElement)(dsh_client_ui_primitives_1.Button, { key: category, variant: 'ghost', size: 'sm', 'aria-label': t('切换到', 'Switch to ') + label, 'aria-pressed': active,
            style: { color: active ? INPUT_DISCLOSURES[category].color : decisionSecondary }, onClick: () => select(category) }, (active ? '✓ ' : '') + label);
    })), !decisionOnly && (selected === 'pending' || selected === 'awaiting') && needsRecordCheck(records) ? entrance('awaiting', '记录核对') : null, (0, react_1.createElement)(dsh_client_ui_primitives_1.Button, { variant: 'ghost', size: 'sm', 'aria-label': closeLabel, style: { marginInlineStart: 'auto' }, onClick: close }, closeLabel)), status || selected === 'T' && view.deliveryMap ? null : (0, react_1.createElement)('h3', null, regionLabel), (0, client_delivery_map_js_1.isDeliveryFilter)(selected) ? view.deliveryMap && (0, react_1.createElement)(client_delivery_map_js_1.DeliveryRows, { map: view.deliveryMap, t, filter: selected, openSource,
        other: null, windowReadAt: view.windowReadAt, leases: windows?.tickets })
        : selected === 'T' ? inputTicketDetails(view, t, openSource) : selected === 'S' || selected === 'M' ? (0, react_1.createElement)('div', null, selected === 'M' && team !== undefined ? (0, react_1.createElement)(TeamMembers, { team }) : null, selected === 'M' ? (0, react_1.createElement)('details', null, (0, react_1.createElement)('summary', null, 'S 在跑诊断'), inputRunningDetails(view, { ...props, observer, ...(navigation === undefined ? {} : { subagentNavigation: navigation }) }))
            : inputRunningDetails(view, { ...props, observer, ...(navigation === undefined ? {} : { subagentNavigation: navigation }) }))
            : (0, react_1.createElement)('div', null, (0, react_1.createElement)(client_recommendation_policy_js_1.OwnerDecisionPolicyPanel, { t, view, observer: policyObserver, source: props.recommendationPolicy, display: 'inputSummary' }), selected === 'settings' ? null : inputDecisionDetails(view, selected, selection.decisionKeys, t, decisionTemplateAccess({ ...props, observer }, view, 'inputSummary', () => currentInput(view)), { expanded: selection.expandedKeys, toggle: (decisionKey, open) => {
                    if (!currentInput(view))
                        return;
                    setReading(previous => previous?.identity === identity && previous.category === selected && previous.expandedKeys.includes(decisionKey) !== open
                        ? { ...previous, expandedKeys: open ? [...previous.expandedKeys, decisionKey] : previous.expandedKeys.filter(key => key !== decisionKey) } : previous);
                } }))))), pending);
}
function TeamMembers({ team }) {
    const delivery = team.delivery;
    const activity = { unknown: '运行未知', unlinked: '未关联', ready: '就绪待领', blocked: '原生依赖未就绪', 'assigned-unconfirmed': '已在办，待核运行',
        'owner-running': '负责人在跑', 'helper-running': '已核实助手在跑', 'no-visible-run': '无可见运行', 'native-completed': '原生任务已完成；仍占 T' };
    return (0, react_1.createElement)('div', { 'aria-label': '负责中成员与共享任务' }, delivery === undefined ? null : (0, react_1.createElement)('div', { 'aria-label': '逐票交付状态' }, diagnostic((0, client_input_progress_js_1.teamDeliveryText)(team) + ' · 运行证据与负责人报告分别显示；不以运行状态判断验收。'), delivery.rows === undefined ? diagnostic('逐票详情未知。') : (0, react_1.createElement)('ul', null, ...delivery.rows.map(row => {
        const report = row.report?.value;
        return (0, react_1.createElement)('li', { key: JSON.stringify([row.workflowId, row.localTicketId]) }, row.workflowId + ' / ' + row.localTicketId + ' · ' + (row.taskId ?? '无关联') + ' · ' + activity[row.activity]
            + (row.ownerId === null ? '' : ' · ' + (team.members?.find(member => member.ownerId === row.ownerId)?.name ?? row.ownerId)), report === undefined ? null : (0, react_1.createElement)('p', null, '负责人报告：' + (report.state === 'waiting'
            ? '等待 ' + report.condition + '；通知人 ' + report.notifier + '；恢复 ' + report.resume
            : report.state === 'candidate' ? '候选报告 · ' + report.evidence : report.summary)));
    })), delivery.omitted ? diagnostic('另有 ' + delivery.omitted + ' 张票。') : null), diagnostic((0, client_input_progress_js_1.teamMemberCountText)(team) + ' · 按进行中任务的非 Lead 负责人去重，不是在线人数或配额。'), team.members === undefined ? diagnostic('成员详情未知。') :
        (0, react_1.createElement)('ul', null, ...team.members.map(row => (0, react_1.createElement)('li', { key: row.ownerId, title: row.ownerId }, (row.name ?? row.ownerId) + '：' + row.taskIds.join('、') + (row.omittedTasks ? ' · 另有 ' + row.omittedTasks + ' 项' : '')))), team.omittedMembers ? diagnostic('另有 ' + team.omittedMembers + ' 位负责人；完整分工请看原生任务板。') : null);
}
/** Explicit user answer; the Host RPC derives the real author, never the command. */
function decisionAnswerCommand(records, decision, answer, status, pending, awaitingImplementation, operationId) {
    if (!answer.trim() || !status.trim())
        throw new Error('Answer and user-selected status are required');
    return { operationId, expectedRevision: records.businessRevision, workflowId: decision.workflowId,
        action: 'put-decision', decisionId: decision.decisionId,
        value: { question: decision.value.question, status, result: answer, pending, ...(awaitingImplementation === undefined ? {} : { awaitingImplementation }) } };
}
function decisionSourceTranscription(decision) {
    return decision.history?.filter(change => change.references.length > 0).map(change => '修订 ' + change.revision + ' · 原作者 ' + change.author.kind + ' / ' + change.author.principalId + '\n' + change.references.join('\n')).join('\n\n') ?? '';
}
// Mirrors the unchanged DecisionValue text wire bound; no source or context is truncated to fit it.
const DECISION_CONTEXT_TEXT_LIMIT = 65536;
function decisionCloseoutContext(decision, note, sources) {
    return [decision.value.context ?? '', '【核账处置（authored 声明，不是用户答复或完成证明）】\n' + note.trim(),
        sources.trim() ? '【本次 authored 转录：所选必要旧来源；不认证引用内容】\n' + sources.trim() : '本次未转录旧来源；不代表历史不存在，未知来源未补造。'].filter(Boolean).join('\n\n');
}
function decisionCloseoutContextError(context) {
    if (context.length <= DECISION_CONTEXT_TEXT_LIMIT)
        return null;
    return '超过现有背景字段 ' + DECISION_CONTEXT_TEXT_LIMIT + ' 字符上限，不能提交。请精简核账说明或仅保留必要旧来源转录；不会自动截断原背景或来源。若原背景本身无法容纳追加内容，请先通过原有授权编辑流程整理背景并保留必要指针，再显式重新读取。';
}
function decisionCloseoutCommand(records, decision, note, references, sources, changes, operationId) {
    if (!note.trim())
        throw new Error('请填写核账说明与任务去向；这不是用户答复或完成证明。');
    const context = decisionCloseoutContext(decision, note, sources);
    const contextError = decisionCloseoutContextError(context);
    if (contextError !== null)
        throw new Error(contextError);
    return { operationId, expectedRevision: records.businessRevision, workflowId: decision.workflowId, action: 'put-decision', decisionId: decision.decisionId,
        references: [...new Set(references.split(/\r?\n/).map(value => value.trim()).filter(Boolean))],
        value: { question: decision.value.question, status: changes.status.trim() || decision.value.status, context,
            ...(changes.pending === 'keep' ? {} : { pending: changes.pending === 'true' }),
            ...(changes.awaiting === 'keep' ? {} : { awaitingImplementation: changes.awaiting === 'true' }) } };
}
function DecisionEditor(props) {
    const { t } = props;
    const [base, setBase] = (0, react_1.useState)({ records: props.records, decision: props.decision });
    const [answer, setAnswer] = (0, react_1.useState)('');
    const [intent, setIntent] = (0, react_1.useState)('answer');
    const [closeoutNote, setCloseoutNote] = (0, react_1.useState)('');
    const [closeoutReferences, setCloseoutReferences] = (0, react_1.useState)('');
    const [closeoutSources, setCloseoutSources] = (0, react_1.useState)(() => decisionSourceTranscription(props.decision));
    const [closeoutStatus, setCloseoutStatus] = (0, react_1.useState)('');
    const [closeoutPending, setCloseoutPending] = (0, react_1.useState)('keep');
    const [closeoutAwaiting, setCloseoutAwaiting] = (0, react_1.useState)('keep');
    const [status, setStatus] = (0, react_1.useState)(props.decision.value.status);
    const [pending, setPending] = (0, react_1.useState)(props.decisionOnly ? false : props.decision.value.pending ?? false);
    const [awaiting, setAwaiting] = (0, react_1.useState)(props.decision.value.awaitingImplementation ?? false);
    const [busy, setBusy] = (0, react_1.useState)(false);
    const [message, setMessage] = (0, react_1.useState)(null);
    const closeoutContext = decisionCloseoutContext(base.decision, closeoutNote, closeoutSources);
    const closeoutContextError = decisionCloseoutContextError(closeoutContext);
    const noLongerPending = props.decisionOnly && !isPendingUserDecision(props.decision);
    const save = async () => {
        if (noLongerPending)
            return;
        setBusy(true);
        setMessage(null);
        try {
            const command = intent === 'closeout' ? decisionCloseoutCommand(base.records, base.decision, closeoutNote, closeoutReferences, closeoutSources, { status: closeoutStatus, pending: closeoutPending, awaiting: closeoutAwaiting }, (0, client_delivery_js_1.operationId)())
                : decisionAnswerCommand(base.records, base.decision, answer, status, pending, props.decisionOnly ? undefined : awaiting, (0, client_delivery_js_1.operationId)());
            remoteValue(await props.remote.applyInstrument(props.sessionId, command));
            setMessage(intent === 'closeout' ? t('已登记核账处置（作者声明）；未替代用户答复或证明任务完成。', 'Reconciliation recorded as an author statement, not a user answer or proof of completion.') : props.decisionOnly ? t('已记录你的裁决。', 'Decision saved.') : t('已记录你的裁决；待落实标记按你的明确选择保存。', 'Decision saved. The implementation flag reflects your selection.'));
            await props.refresh();
        }
        catch (error) {
            setMessage(errorText(error));
        }
        finally {
            setBusy(false);
        }
    };
    const flagChoice = (label, value, setValue) => (0, react_1.createElement)('label', { style: { display: 'block', margin: '8px 0' } }, label, (0, react_1.createElement)('select', { 'aria-label': label, value, disabled: busy, onChange: (event) => setValue(event.target.value) }, (0, react_1.createElement)('option', { value: 'keep' }, '保持原值（本次不修改）'), (0, react_1.createElement)('option', { value: 'true' }, '明确设为 true'), (0, react_1.createElement)('option', { value: 'false' }, '明确设为 false')));
    return (0, react_1.createElement)('article', { style: { borderBottom: '1px solid currentColor', padding: '12px 0' } }, (0, react_1.createElement)(DecisionBody, { t, decision: props.decision, answer: intent === 'answer' ? { busy, choose: setAnswer } : undefined }), props.decisionOnly ? null : (0, react_1.createElement)('p', null, props.decision.workflowId + ' · ' + props.decision.value.status + (props.decision.value.pending ? t(' · 未解决', ' · Unresolved') : '') + (props.decision.value.awaitingImplementation ? t(' · 原待落实标记', ' · Implementation flagged') : '')), props.decisionOnly ? null : (0, react_1.createElement)('label', { style: { display: 'block', margin: '10px 0' } }, t('保存意图', 'Action'), (0, react_1.createElement)('select', { 'aria-label': t('保存意图', 'Action'), value: intent, disabled: busy, onChange: (event) => { setIntent(event.target.value); setMessage(null); } }, (0, react_1.createElement)('option', { value: 'answer' }, t('记录用户答复', 'Record an answer')), (0, react_1.createElement)('option', { value: 'closeout' }, t('登记核账处置', 'Reconcile a record')))), decisionLongText(t('已记录结果', 'Recorded result'), (0, decision_result_js_1.decisionResultText)(props.decision.value.result)), intent === 'closeout' ? (0, react_1.createElement)('fieldset', { style: { border: decisionBorder, padding: '10px', minWidth: 0 } }, (0, react_1.createElement)('legend', null, '登记核账处置'), (0, react_1.createElement)('p', { style: { color: decisionSecondary, fontSize: '12px', lineHeight: 1.6 } }, '在原背景后追加作者声明与任务去向，不改原用户答复；必要旧来源须由你在下方明确保留，所选内容以 authored 转录写入持久背景，不认证引用内容。这不是完成证明，不自动清除标记。'), (0, react_1.createElement)('label', { style: { display: 'block' } }, '核账说明与任务去向', (0, react_1.createElement)('textarea', { 'aria-label': '核账说明与任务去向', value: closeoutNote, disabled: busy, style: { width: '100%', boxSizing: 'border-box' }, onChange: (event) => setCloseoutNote(event.target.value) })), (0, react_1.createElement)('label', { style: { display: 'block', margin: '8px 0' } }, '必要旧来源转录（authored，可编辑）', (0, react_1.createElement)('textarea', { 'aria-label': '必要旧来源转录（authored，可编辑）', rows: 5, value: closeoutSources, disabled: busy, style: { width: '100%', boxSizing: 'border-box' }, onChange: (event) => setCloseoutSources(event.target.value) })), (0, react_1.createElement)('p', { style: { color: decisionSecondary, fontSize: '12px', lineHeight: 1.6 } }, '预填当前授权可见引用，可删减为本次必要来源并编辑；请连同原修订与原作者保留。不会静默截断或替你判断哪些来源可以丢弃。本次来源引用是另一个字段，不代替持久背景中的必要旧来源。'), (0, react_1.createElement)('label', { style: { display: 'block' } }, '本次来源引用（每行一条）', (0, react_1.createElement)('textarea', { 'aria-label': '本次来源引用（每行一条）', value: closeoutReferences, disabled: busy, style: { width: '100%', boxSizing: 'border-box' }, onChange: (event) => setCloseoutReferences(event.target.value) })), (0, react_1.createElement)('label', { style: { display: 'block', margin: '8px 0' } }, '核账状态（留空保留原状态）', (0, react_1.createElement)(dsh_client_ui_primitives_1.Input, { 'aria-label': '核账状态（留空保留原状态）', value: closeoutStatus, disabled: busy, placeholder: base.decision.value.status, onChange: (event) => setCloseoutStatus(event.target.value) })), flagChoice('核账 pending', closeoutPending, setCloseoutPending), flagChoice('核账原待落实标记', closeoutAwaiting, setCloseoutAwaiting), (0, react_1.createElement)('p', { 'aria-label': '核账背景长度', role: closeoutContextError === null ? undefined : 'status', style: { color: closeoutContextError === null ? decisionSecondary : 'var(--dsw-alias-state-error-primary, #dc4444)', fontSize: '12px', lineHeight: 1.6 } }, '拼接后背景 ' + closeoutContext.length + ' / ' + DECISION_CONTEXT_TEXT_LIMIT + ' 字符；原背景 ' + (base.decision.value.context?.length ?? 0) + ' 字符原样保留。' + (closeoutContextError ?? '')), (0, react_1.createElement)(dsh_client_ui_primitives_1.Button, { disabled: busy || !closeoutNote.trim() || closeoutContextError !== null, onClick: () => { void save(); } }, '登记核账处置'))
        : (0, react_1.createElement)('div', null, (0, react_1.createElement)('label', null, t('你的裁决', 'Your decision'), (0, react_1.createElement)('textarea', { 'aria-label': t('用户答复', 'Your answer'), autoFocus: props.decisionOnly, value: answer, disabled: busy, onChange: (event) => setAnswer(event.target.value) })), (0, react_1.createElement)('label', null, props.decisionOnly ? t('裁决状态', 'Decision status') : t('保存状态（任务自定义）', 'Status (task-defined)'), (0, react_1.createElement)('input', { value: status, disabled: busy, onChange: (event) => setStatus(event.target.value) })), (0, react_1.createElement)('label', null, (0, react_1.createElement)('input', { type: 'checkbox', checked: pending, disabled: busy, onChange: (event) => setPending(event.target.checked) }), props.decisionOnly ? t('保存后仍待你裁决', 'Keep this decision pending') : t('仍 pending', 'Keep pending')), props.decisionOnly ? null : (0, react_1.createElement)('label', null, (0, react_1.createElement)('input', { type: 'checkbox', checked: awaiting, disabled: busy, onChange: (event) => setAwaiting(event.target.checked) }), t('保留原待落实标记（不代表已经用户裁决）', 'Keep the implementation flag (not proof of a user decision)')), (0, react_1.createElement)(dsh_client_ui_primitives_1.Button, { disabled: busy || noLongerPending || !answer.trim() || !status.trim(), onClick: () => { void save(); } }, t('按明确选择记录裁决', 'Save decision'))), (0, react_1.createElement)('button', { type: 'button', disabled: busy, onClick: () => { setBase({ records: props.records, decision: props.decision }); setAnswer(''); setIntent('answer'); setCloseoutNote(''); setCloseoutReferences(''); setCloseoutSources(decisionSourceTranscription(props.decision)); setCloseoutStatus(''); setCloseoutPending('keep'); setCloseoutAwaiting('keep'); setStatus(props.decision.value.status); setPending(props.decisionOnly ? false : props.decision.value.pending ?? false); setAwaiting(props.decision.value.awaitingImplementation ?? false); setMessage(null); } }, t('重新读取事项（丢弃草稿）', 'Reload decision (discard draft)')), diagnostic(t('草稿业务修订 ', 'Draft revision ') + base.records.businessRevision + t('；背景刷新不会升级保存修订。', '. Background refreshes do not update the revision used to save.')), message === null ? null : diagnostic(message), props.decisionOnly ? null : (0, react_1.createElement)(DecisionTechnicalDetails, { label: t('来源历史（不是当前状态）', 'Source history (not current status)'), value: props.decision.history }));
}
function SummaryGatedDetails(props) {
    const observation = useSummaryObservation(props.summary);
    if (observation.status !== 'ready' || !permitsCollaboration(observation, props.sessionId) || !observation.value.policy.display.rightPanel)
        return null;
    return (0, react_1.createElement)(Details, { ...props, summaryIdentity: summaryReadingIdentity(observation.value) });
}
function Details(props) {
    const t = useDecisionText(props.workflowLocale);
    const { observer, key } = useStableObservation(props.observer);
    const observation = useObservation(observer);
    const tab = props.useTabInfo();
    const current = observation.status === 'ready' && observation.value.sessionId === props.sessionId && observer.sessionId === props.sessionId
        && (props.summaryIdentity === undefined || summaryReadingIdentity(observation.value) === props.summaryIdentity) ? observation.value : null;
    const readIdentity = JSON.stringify([key, props.sessionId, observer.sessionId, current === null ? null : summaryReadingIdentity(current), current?.policyGrants.revision, current?.records?.scope,
        current?.policy.display.rightPanel, current !== null && inputRecords(current) !== null, current?.team?.role ?? null]);
    const [reading, setReading] = (0, react_1.useState)({ identity: readIdentity, key: null });
    if (reading.identity !== readIdentity)
        setReading({ identity: readIdentity, key: null });
    if (current?.policy.collaborationEnabled !== true)
        return null;
    const view = current;
    if (!view.policy.display.rightPanel)
        return (0, react_1.createElement)('section', { style: panelStyle }, diagnostic('右侧显示已关闭；账本和模型消费不受影响。'));
    const hint = (0, client_input_progress_js_1.teamInputHint)(view.team, view.policy.decisionOnly, t);
    if (hint !== null)
        return (0, react_1.createElement)('section', { style: panelStyle, 'aria-label': '协作详情' }, diagnostic(hint));
    const records = inputRecords(view);
    const decisions = records === null || !Array.isArray(records.decisions) ? [] : uniqueDecisionRecords(records.decisions);
    const selectedDecision = reading.identity === readIdentity ? decisions.find(row => decisionRecordKey(row) === reading.key) : undefined;
    if (reading.identity === readIdentity && reading.key !== null && selectedDecision === undefined)
        setReading({ identity: readIdentity, key: null });
    // The editor is mounted at one stable location, never moved between queue parents.
    // Current authorized rows supply the body; scope/identity/read failures unmount all draft content.
    const reader = selectedDecision === undefined || records === null ? null : (0, react_1.createElement)('section', { key: 'decision-reader', 'aria-label': '裁决阅读与编辑' }, (0, react_1.createElement)('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' } }, (0, react_1.createElement)('h4', { style: { fontSize: '14px', margin: 0 } }, '裁决阅读与编辑'), (0, react_1.createElement)(dsh_client_ui_primitives_1.Button, { variant: 'ghost', size: 'sm', onClick: () => setReading({ identity: readIdentity, key: null }) }, '关闭阅读')), view.policy.decisionOnly ? isPendingUserDecision(selectedDecision) ? null : diagnostic('此事项已不再待你裁决。') : diagnostic('当前分类：' + (isPendingUserDecision(selectedDecision) ? '待你裁决' : isAwaitingImplementation(selectedDecision) || isNonUserPending(selectedDecision) ? '记录核对（已更新）' : '其他 / 已解决（已更新）') + '；分类变化不关闭阅读。'), (0, react_1.createElement)(DecisionEditor, { t, key: readIdentity + ':' + decisionRecordKey(selectedDecision), decision: selectedDecision, decisionOnly: view.policy.decisionOnly, records, sessionId: props.sessionId, remote: props.remote, refresh: observer.refresh }));
    const queue = (0, react_1.createElement)(DecisionQueues, { t, key: readIdentity, view, template: decisionTemplateAccess({ ...props, observer }, view, 'rightPanel'), edit: (decision) => setReading({ identity: readIdentity, key: decisionRecordKey(decision) }) });
    if (view.policy.decisionOnly)
        return (0, react_1.createElement)('section', { key: readIdentity, style: panelStyle, 'aria-label': '裁决详情' }, (0, react_1.createElement)(dsh_client_ui_primitives_1.Button, { type: 'button', variant: 'ghost', onClick: () => { void observer.refresh(); } }, '刷新裁决'), queue, reader, (0, react_1.createElement)(client_recommendation_policy_js_1.OwnerDecisionPolicyPanel, { t, view, observer, source: props.recommendationPolicy, display: 'rightPanel' }));
    return (0, react_1.createElement)('section', { key: readIdentity, style: panelStyle, 'aria-label': '协作详情' }, (0, react_1.createElement)('h3', null, '协作 · ' + view.instance.ownerSessionId), tab.tab.visible && (0, client_delivery_js_1.deliveryEligible)(view, props.sessionId) && (0, client_delivery_js_1.hasDelivery)(props.remote)
        ? (0, react_1.createElement)(client_delivery_js_1.DeliveryPanel, { key: JSON.stringify([view.policy.configurationRevision, view.instance.instrumentInstanceId, view.instance.controlWorkspaceId]),
            workspaceId: view.instance.controlWorkspaceId, sessionId: props.sessionId, remote: props.remote, locale: props.workflowLocale, deliveryGeneration: props.deliveryGeneration }) : null, (0, react_1.createElement)(client_recommendation_policy_js_1.OwnerDecisionPolicyPanel, { t, view, observer, source: props.recommendationPolicy, display: 'rightPanel' }), diagnostic('实例 ' + view.instance.instrumentInstanceId + ' · Session ' + props.sessionId + (tab.tab.visible ? '' : ' · 非前台')), (0, react_1.createElement)('button', { type: 'button', onClick: () => { void observer.refresh(); } }, '刷新已提交投影'), (0, react_1.createElement)(TaskReferences, { t, key: readIdentity + ':references', view }), (0, react_1.createElement)('h4', null, '旧票业务报告'), records === null ? diagnostic('票/事项账本未知或不可用') : (0, react_1.createElement)('div', null, diagnostic('统计范围：' + records.summary.countingScope + ' · 业务修订 ' + records.businessRevision), records.workflows.map(workflow => (0, react_1.createElement)('section', { key: workflow.workflowId }, (0, react_1.createElement)('h4', null, workflow.value.title), workflow.value.axes.map(axis => (0, react_1.createElement)('div', { key: axis.axisKey }, (0, react_1.createElement)('p', null, axis.label + ' · ' + axis.counting), axis.statuses.map(status => (0, react_1.createElement)('span', { key: status.statusKey, title: status.meaning ?? undefined }, status.label + ' ')))), records.tickets.filter(ticket => ticket.workflowId === workflow.workflowId).map(ticket => (0, react_1.createElement)('article', { key: ticket.localTicketId }, (0, react_1.createElement)('strong', null, ticket.value.title), pretty(ticket.value))))), queue), reader, view.team?.role === 'lead' ? (0, react_1.createElement)('div', null, (0, react_1.createElement)('h4', null, t('T 任务占位与负责中成员', 'T task occupancy and assigned members')), inputTicketDetails(view, t), (0, react_1.createElement)(TeamMembers, { team: view.team }), (0, react_1.createElement)('details', null, (0, react_1.createElement)('summary', null, 'S 在跑诊断与窗口技术数据'), (0, react_1.createElement)(WindowProjection, { t, view })))
        : (0, react_1.createElement)('div', null, (0, react_1.createElement)('h4', null, '双窗口（实例范围，观测）'), (0, react_1.createElement)(WindowProjection, { t, view })), (0, react_1.createElement)(WorktreeBindingsPanel, { key: props.sessionId + ':bindings', view, remote: props.remote, refresh: observer.refresh }), (0, react_1.createElement)(WorktreeObservationsPanel, { key: props.sessionId + ':observations', view, remote: props.remote, refresh: observer.refresh }), (0, react_1.createElement)('details', null, (0, react_1.createElement)('summary', null, '旧资源记录（仅只读，不提供创建/实际退役入口）'), ResourceProjection({ view })), (0, react_1.createElement)('h4', null, '能力与健康（观测标签）'), diagnostic('能力与健康标签是宿主观测，不是操作许可或业务裁决。'), pretty({ capabilities: view.capabilities, health: view.health }), (0, react_1.createElement)(HistoryPanel, { key: props.sessionId + ':history', sessionId: props.sessionId, instance: view.instance, remote: props.remote, refresh: observer.refresh }), (0, react_1.createElement)(SupervisionHistory, { remote: props.remote, sessionId: props.sessionId }), (0, react_1.createElement)(PolicyDelegation, { key: props.sessionId + ':policy-grants', view, remote: props.remote, refresh: observer.refresh }), (0, react_1.createElement)('details', null, (0, react_1.createElement)('summary', null, '有效策略及来源'), pretty(view.policy)));
}
/** The host owns layout; retire only our own tab occurrence after confirmed silence. */
function CollaborationTabTitle(props) {
    const t = useDecisionText(props.workflowLocale);
    const observation = useSummaryObservation(props.summary);
    const tab = props.useTabInfo().tab;
    const silent = observation.status === 'ready' && observation.value.sessionId === props.sessionId && observation.value.policy.collaborationEnabled === false;
    (0, react_1.useEffect)(() => { if (silent && !tab.signal.aborted)
        tab.actions.close(); }, [silent, tab.actions, tab.signal]);
    return permitsCollaboration(observation, props.sessionId) ? (0, react_1.createElement)('span', null, observation.value.policy.decisionOnly ? t('待你裁决', 'Pending decisions') : t('协作', 'Collaboration')) : null;
}
function bindingRows(view) {
    const failure = view.health.find(row => ['worktree-bindings', 'worktrees'].includes(row.scope) && row.status === 'unknown');
    if (failure !== undefined || view.worktreeBindings === undefined)
        return null;
    if (!Array.isArray(view.worktreeBindings))
        throw new Error('工作树绑定列表未知');
    return view.worktreeBindings.map(value => {
        const row = object(value);
        nonempty(row.bindingId);
        safeCount(row.revision);
        const binding = object(row.value);
        const business = object(binding.business);
        if (!['active', 'discarded', 'cleaned'].includes(String(business.state)))
            throw new Error('工作树业务状态未知');
        if (!['intent', 'program', 'agent'].includes(String(row.source)))
            throw new Error('工作树来源未知');
        nonempty(binding.parentSessionId);
        nonempty(binding.plannedChildSessionId);
        nonempty(binding.requestedCwd);
        if (binding.actualChildSessionId !== null)
            nonempty(binding.actualChildSessionId);
        if (binding.actualCwd !== null)
            nonempty(binding.actualCwd);
        if (!['unknown', 'accepted', 'rejected'].includes(String(binding.acceptance)) || !['pending', 'confirmed', 'failed', 'cancelled', 'accepted-unknown'].includes(String(binding.outcome)))
            throw new Error('原生绑定观测状态未知');
        if (Object.hasOwn(row, 'history'))
            throw new Error('当前工作树投影不能夹带完整历史');
        return value;
    }).filter(row => row.value.business.state !== 'cleaned');
}
function bindingSummary(view) {
    try {
        const rows = bindingRows(view);
        if (rows === null)
            return '工作树绑定未知';
        const reminders = rows.filter(row => row.value.business.state === 'discarded').length;
        return '工作树绑定 ' + rows.length + (reminders ? ' · 待处置 ' + reminders : '');
    }
    catch {
        return '工作树绑定未知';
    }
}
function WorktreeBindingsPanel(props) {
    const t = props.t ?? (zh => zh);
    let rows;
    try {
        rows = bindingRows(props.view);
    }
    catch (error) {
        return diagnostic(t('工作树绑定未知：', 'Worktree bindings unknown: ') + errorText(error));
    }
    const reason = props.view.health.find(row => ['worktree-bindings', 'worktrees'].includes(row.scope) && row.status === 'unknown')?.reason;
    return (0, react_1.createElement)('section', { 'aria-label': t('工作树绑定仪器', 'Worktree binding status') }, (0, react_1.createElement)('h4', null, t('工作树绑定（当前注入视图）', 'Worktree bindings (current context)')), diagnostic(t('这里只登记业务状态，不创建、合并或删除工作树/分支，不证明已执行 Git。已清理树退出当前视图，历史需主动查询。', 'Records status only. It does not create, merge or delete worktrees or branches, or prove Git ran. Query history for cleaned worktrees.')), rows === null ? diagnostic(t('工作树绑定数量未知：', 'Worktree binding count unknown: ') + (reason ?? t('宿主未返回绑定投影', 'No bindings view returned by the host'))) : (0, react_1.createElement)('div', null, diagnostic(t('当前绑定 ', 'Current bindings: ') + rows.length + t('（不是完整历史或执行总数）', ' (not full history or execution count)')), rows.map(row => (0, react_1.createElement)(WorktreeBindingEditor, { t, key: props.view.sessionId + ':' + row.bindingId, sessionId: props.view.sessionId, row, remote: props.remote, refresh: props.refresh })), rows.some(row => row.value.business.state === 'discarded') ? diagnostic(t('废弃但未清理的工作树仍待处置，不自动隐藏或删除。', 'Discarded worktrees still need cleanup. They are not hidden or deleted automatically.')) : null));
}
function observationRows(view) {
    const failure = view.health.find(row => row.scope === 'worktree-observations' && row.status === 'unknown');
    if (failure !== undefined || view.worktreeObservations === undefined)
        return null;
    if (!Array.isArray(view.worktreeObservations))
        throw new Error('工作树观测列表未知');
    return view.worktreeObservations.map(value => {
        const row = object(value);
        nonempty(row.observationId);
        safeCount(row.revision);
        const observed = object(row.value);
        nonempty(observed.creatorSessionId);
        nonempty(observed.path);
        nonempty(observed.branch);
        nonempty(observed.baseCommit);
        nonempty(observed.repositoryRoot);
        if (!['running', 'idle', 'gone'].includes(String(row.creatorActivity)))
            throw new Error('创建者活动性未知');
        if (!['program', 'replay', 'agent'].includes(String(row.source)))
            throw new Error('工作树观测来源未知');
        const check = object(observed.check);
        if (!['unverified', 'verified', 'failed', 'absent'].includes(String(check.state)))
            throw new Error('工作树核验状态未知');
        const business = object(observed.business);
        if (!['open', 'cleaned'].includes(String(business.state)))
            throw new Error('工作树观测业务状态未知');
        if (!Array.isArray(row.nativeChildren))
            throw new Error('工作树观测的原生子会话关联未知');
        for (const child of row.nativeChildren) {
            const linked = object(child);
            nonempty(linked.sessionId);
            if (Object.hasOwn(linked, 'initialCwd'))
                throw new Error('原生子会话关联不再接受初始 cwd 字段');
            if (linked.headerCwd !== null && (typeof linked.headerCwd !== 'string' || !linked.headerCwd.trim()))
                throw new Error('原生子会话 header cwd 未知');
            if (linked.relation !== 'created-tree' || linked.source !== 'observed')
                throw new Error('原生子会话关联来源未知');
        }
        if (row.lane !== null && row.lane !== undefined) {
            const lane = object(row.lane);
            if (lane.source !== 'inferred')
                throw new Error('工作树观测 lane 来源未知');
        }
        if (Object.hasOwn(row, 'history'))
            throw new Error('当前工作树观测不能夹带完整历史');
        return value;
    }).filter(row => row.value.business.state !== 'cleaned');
}
function observationSummary(view) {
    try {
        const rows = observationRows(view);
        return rows === null ? '原生建树未知' : '原生建树 ' + rows.length;
    }
    catch {
        return '原生建树未知';
    }
}
function WorktreeObservationsPanel(props) {
    let rows;
    try {
        rows = observationRows(props.view);
    }
    catch (error) {
        return diagnostic('工作树观测未知：' + errorText(error));
    }
    const reason = props.view.health.find(row => row.scope === 'worktree-observations' && row.status === 'unknown')?.reason;
    const linked = rows?.reduce((total, row) => total + row.nativeChildren.length, 0) ?? 0;
    return (0, react_1.createElement)('section', { 'aria-label': '工作树观测仪器' }, (0, react_1.createElement)('h4', null, '原生建树观测'), diagnostic('只登记 DSH 工具管线确认的原生创建（enter_worktree 的 created 为 true，或历史 create_worktree）；进入已有树与退出不算创建。创建者活动性是读取时的宿主事实，树是否存在以受权 Git 核验为准。不记录、不推测目录被谁使用，也不创建或删除任何树。'), rows === null ? diagnostic('工作树观测数量未知：' + (reason ?? '宿主未返回观测投影')) : (0, react_1.createElement)('div', null, diagnostic('当前观测 ' + rows.length + (linked === 0 ? '' : ' · 原生子会话关联 ' + linked + ' 条（created-tree；observed）') + '（已登记清理的行退出当前视图，记录与历史保留）'), rows.map(row => (0, react_1.createElement)(WorktreeObservationEditor, { key: props.view.sessionId + ':' + row.observationId, sessionId: props.view.sessionId, row, remote: props.remote, refresh: props.refresh }))));
}
function WorktreeObservationEditor(props) {
    const [base, setBase] = (0, react_1.useState)(props.row);
    const [state, setState] = (0, react_1.useState)(props.row.value.business.state);
    const [notes, setNotes] = (0, react_1.useState)(props.row.value.business.notes ?? '');
    const [busy, setBusy] = (0, react_1.useState)(false);
    const [message, setMessage] = (0, react_1.useState)(null);
    const [lifetime] = (0, react_1.useState)(() => ({ active: false, generation: 0, sessionId: props.sessionId, observationId: props.row.observationId }));
    (0, react_1.useEffect)(() => {
        lifetime.active = true;
        lifetime.sessionId = props.sessionId;
        lifetime.observationId = props.row.observationId;
        lifetime.generation++;
        setBase(props.row);
        setState(props.row.value.business.state);
        setNotes(props.row.value.business.notes ?? '');
        setBusy(false);
        setMessage(null);
        return () => { lifetime.active = false; lifetime.generation++; };
    }, [props.sessionId, props.row.observationId, props.remote, lifetime]);
    const save = async () => {
        if (!lifetime.active || lifetime.sessionId !== props.sessionId || lifetime.observationId !== props.row.observationId)
            return;
        const generation = ++lifetime.generation;
        setBusy(true);
        setMessage(null);
        try {
            const request = (0, remote_contract_js_1.parseHostJson)({ action: 'update-observation', command: { operationId: crypto.randomUUID(), observationId: base.observationId, expectedRevision: base.revision, state, notes } });
            const response = object((0, remote_contract_js_1.parseHostJson)(remoteValue(await props.remote.worktreeAction(props.sessionId, request))));
            if (!lifetime.active || generation !== lifetime.generation)
                return;
            if (response.observationId !== base.observationId)
                throw new Error('工作树观测更新回执归属不一致');
            safeCount(response.revision);
            const saved = object(object(response.value).business);
            if (saved.state !== state || (saved.notes ?? '') !== notes)
                throw new Error('工作树观测业务回执缺失或与登记不一致');
            setMessage('已保存作者登记；未执行 Git，程序核验事实不变。');
            await props.refresh();
        }
        catch (error) {
            if (lifetime.active && generation === lifetime.generation)
                setMessage('登记结果未知/冲突：' + errorText(error));
        }
        finally {
            if (lifetime.active && generation === lifetime.generation)
                setBusy(false);
        }
    };
    if (lifetime.sessionId !== props.sessionId || lifetime.observationId !== props.row.observationId)
        return diagnostic('工作树观测归属变化；登记草稿未知，等待重新读取。');
    const check = props.row.value.check;
    return (0, react_1.createElement)('article', { 'aria-label': '工作树观测 ' + props.row.observationId }, (0, react_1.createElement)('strong', null, props.row.value.branch + ' · ' + check.state), diagnostic('目录 ' + props.row.value.path + ' · 仓库 ' + props.row.value.repositoryRoot), diagnostic('创建者 ' + props.row.value.creatorSessionId + '（当前 ' + props.row.creatorActivity + '） · 观测来源 ' + props.row.source + ' · 调用 ' + props.row.value.callId), diagnostic('核验时间 ' + (check.checkedAt ?? '尚未核验') + ' · Git 身份 ' + (check.facts === null ? '未知（未留下已证事实）' : check.facts.gitCommonDir + ' · ' + (check.facts.branchRef ?? '无本地分支') + ' @ ' + (check.facts.branchOid ?? '未知'))), check.diagnostic === null ? null : diagnostic('核验失败原因（未知即未知）：' + check.diagnostic), props.row.lane === null ? diagnostic('票信息未知：该创建者没有可核对的 lane 绑定。') : diagnostic('lane（inferred）' + (props.row.lane.workflowId ?? '无工作流') + ' · 票 ' + (props.row.lane.ticketIds.join(', ') || '无') + (props.row.lane.task === null ? '' : ' · ' + props.row.lane.task)), (0, react_1.createElement)('div', { 'aria-label': '原生子会话关联' }, diagnostic('原生子会话关联（created-tree；observed；只证明创建，不是强绑定，也不表示目录正在被使用）'), props.row.nativeChildren.length === 0 ? diagnostic('没有可观测的 created-tree 创建者关联；空关联不等于没人使用该目录。')
        : props.row.nativeChildren.map(child => diagnostic(child.sessionId + ' · 创建此树（created-tree） · header cwd '
            + (child.headerCwd === null ? '未知' : child.headerCwd + '（来源值，不证明实际初始目录）')))), (0, react_1.createElement)('label', null, '业务状态 ', (0, react_1.createElement)('select', { disabled: busy, value: state, onChange: (event) => { const next = event.target.value; if (next === 'open' || next === 'cleaned')
            setState(next); } }, (0, react_1.createElement)('option', { value: 'open' }, '未处理'), (0, react_1.createElement)('option', { value: 'cleaned' }, '登记已处理'))), (0, react_1.createElement)('label', null, '业务说明 ', (0, react_1.createElement)('textarea', { disabled: busy, value: notes, onChange: (event) => setNotes(event.target.value) })), diagnostic('草稿观测修订 ' + base.revision + '；背景刷新不会升级保存修订。已处理只是作者登记，不是此界面执行 Git 的回执。'), (0, react_1.createElement)('button', { type: 'button', disabled: busy, onClick: () => { void save(); } }, '保存作者登记（不执行 Git）'), (0, react_1.createElement)('button', { type: 'button', disabled: busy, onClick: () => { setBase(props.row); setState(props.row.value.business.state); setNotes(props.row.value.business.notes ?? ''); setMessage(null); } }, '重新读取观测（丢弃草稿）'), message === null ? null : diagnostic(message));
}
function WorktreeBindingEditor(props) {
    const t = props.t ?? (zh => zh);
    const [base, setBase] = (0, react_1.useState)(props.row);
    const [state, setState] = (0, react_1.useState)(props.row.value.business.state);
    const [notes, setNotes] = (0, react_1.useState)(props.row.value.business.notes ?? '');
    const [busy, setBusy] = (0, react_1.useState)(false);
    const [message, setMessage] = (0, react_1.useState)(null);
    const [lifetime] = (0, react_1.useState)(() => ({ active: false, generation: 0, sessionId: props.sessionId, bindingId: props.row.bindingId }));
    (0, react_1.useEffect)(() => {
        lifetime.active = true;
        lifetime.sessionId = props.sessionId;
        lifetime.bindingId = props.row.bindingId;
        lifetime.generation++;
        setBase(props.row);
        setState(props.row.value.business.state);
        setNotes(props.row.value.business.notes ?? '');
        setBusy(false);
        setMessage(null);
        return () => { lifetime.active = false; lifetime.generation++; };
    }, [props.sessionId, props.row.bindingId, props.remote, lifetime]);
    const save = async () => {
        if (!lifetime.active || lifetime.sessionId !== props.sessionId || lifetime.bindingId !== props.row.bindingId)
            return;
        const generation = ++lifetime.generation;
        setBusy(true);
        setMessage(null);
        try {
            const request = (0, remote_contract_js_1.parseHostJson)({ action: 'update', command: { operationId: crypto.randomUUID(), bindingId: base.bindingId, expectedRevision: base.revision, state, notes } });
            const response = object((0, remote_contract_js_1.parseHostJson)(remoteValue(await props.remote.worktreeAction(props.sessionId, request))));
            if (!lifetime.active || generation !== lifetime.generation)
                return;
            if (response.bindingId !== base.bindingId)
                throw new Error(t('工作树更新回执归属不一致', 'Binding receipt mismatch'));
            safeCount(response.revision);
            const saved = object(object(response.value).business);
            if (saved.state !== state || (saved.notes ?? '') !== notes)
                throw new Error(t('工作树业务回执缺失或与登记不一致', 'Missing or inconsistent binding receipt'));
            setMessage(t('已保存业务登记；未执行 Git 或物理删除，事实观测与业务登记分别标来源。', 'Record saved. No Git or physical deletion performed. Observations and reports have separate sources.'));
            await props.refresh();
        }
        catch (error) {
            if (lifetime.active && generation === lifetime.generation)
                setMessage(t('登记结果未知/冲突：', 'Record unknown or conflicting: ') + errorText(error));
        }
        finally {
            if (lifetime.active && generation === lifetime.generation)
                setBusy(false);
        }
    };
    if (lifetime.sessionId !== props.sessionId || lifetime.bindingId !== props.row.bindingId)
        return diagnostic(t('工作树归属变化；登记草稿未知，等待重新读取。', 'Worktree ownership changed. Draft unknown; awaiting reload.'));
    return (0, react_1.createElement)('article', { 'aria-label': t('工作树绑定 ', 'Worktree binding ') + props.row.bindingId }, (0, react_1.createElement)('strong', null, props.row.bindingId + ' · ' + props.row.value.business.state), diagnostic(t('计划子会话 ', 'Planned child session ') + props.row.value.plannedChildSessionId + t(' · 实际子会话 ', ' · Actual child session ') + (props.row.value.actualChildSessionId ?? t('未知', 'Unknown')) + t(' · 实际目录 ', ' · Actual directory ') + (props.row.value.actualCwd ?? t('未知', 'Unknown'))), diagnostic(t('原生接收观测 ', 'Native acceptance ') + props.row.value.acceptance + ' / ' + props.row.value.outcome + t('（程序字段） · 当前登记来源 ', ' (program data) · Record source ') + props.row.source + t(' · 当前登记时间 ', ' · Recorded at ') + props.row.recordedAt), pretty({ requestedCwd: props.row.value.requestedCwd, task: props.row.value.task ?? null, author: props.row.author, diagnostic: props.row.value.diagnostic }), props.row.value.business.state === 'discarded' ? diagnostic(t('废弃但未清理：待处置提醒仍保留。', 'Discarded but not cleaned: reminder retained.')) : null, (0, react_1.createElement)('label', null, t('业务状态 ', 'Reported status '), (0, react_1.createElement)('select', { disabled: busy, value: state, onChange: (event) => { const next = event.target.value; if (next === 'active' || next === 'discarded' || next === 'cleaned')
            setState(next); } }, (0, react_1.createElement)('option', { value: 'active' }, t('使用中', 'Active')), (0, react_1.createElement)('option', { value: 'discarded' }, t('废弃但未清理', 'Discarded, not cleaned')), (0, react_1.createElement)('option', { value: 'cleaned' }, t('登记已清理', 'Reported cleaned')))), (0, react_1.createElement)('label', null, t('业务说明 ', 'Notes '), (0, react_1.createElement)('textarea', { disabled: busy, value: notes, onChange: (event) => setNotes(event.target.value) })), diagnostic(t('草稿绑定修订 ', 'Draft binding revision ') + base.revision + t('；背景刷新不会升级保存修订。已清理是业务登记，不是此界面执行 Git 的回执。', '. Background refresh does not update the save revision. Cleaned is a report, not evidence of Git operations.')), (0, react_1.createElement)('button', { type: 'button', disabled: busy, onClick: () => { void save(); } }, t('保存业务登记（不执行 Git）', 'Save record (no Git operations)')), (0, react_1.createElement)('button', { type: 'button', disabled: busy, onClick: () => { setBase(props.row); setState(props.row.value.business.state); setNotes(props.row.value.business.notes ?? ''); setMessage(null); } }, t('重新读取绑定（丢弃草稿）', 'Reload binding (discard draft)')), message === null ? null : diagnostic(message));
}
function knownRevision(value) { return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null; }
function sourceCleanupPlan(row, page, instanceId, t) {
    const domain = row.sourceDomain === 'worktree-bindings' && row.kind === 'worktree' ? 'worktrees'
        : row.sourceDomain === 'instruments' && ['workflow', 'ticket', 'decision'].includes(row.kind) ? 'records'
            : row.sourceDomain === 'windows' && ['ticket-window', 'execution', 'runtime-knowledge'].includes(row.kind) ? 'windows' : null;
    if (domain === null)
        return null;
    let selector;
    try {
        if (domain === 'worktrees')
            selector = { bindingIds: [row.recordId] };
        else if (domain === 'records' && row.kind === 'workflow')
            selector = { targets: [{ kind: 'workflow', workflowId: row.recordId }] };
        else if (row.kind === 'runtime-knowledge') {
            if (row.recordId !== instanceId)
                throw new Error('knowledge belongs to another instance');
            selector = { targets: [{ kind: 'knowledge' }] };
        }
        else {
            const pair = JSON.parse(row.recordId);
            if (!Array.isArray(pair) || pair.length !== 2)
                throw new Error('source identity must be a pair');
            const first = nonempty(pair[0]);
            if (row.kind === 'execution') {
                const generation = knownRevision(pair[1]);
                if (generation === null || generation < 1)
                    throw new Error('execution generation is unknown');
                selector = { targets: [{ kind: 'execution', executionId: first }] };
            }
            else {
                const second = nonempty(pair[1]);
                selector = { targets: [row.kind === 'decision' ? { kind: 'decision', workflowId: first, decisionId: second } : { kind: 'ticket', workflowId: first, localTicketId: second }] };
            }
        }
    }
    catch {
        return { domain, request: null, reason: t('源对象选择器未知或不一致，删除不可用；不猜测工作流/票/执行身份。', 'Deletion unavailable: the source selector is unknown or inconsistent. Verify the workflow, ticket or execution.') };
    }
    const expectedRevision = page.sourceRevisions[domain];
    const throughRevision = knownRevision(row.version);
    if (expectedRevision === null || throughRevision === null)
        return { domain, request: null, reason: t('源修订或本版本未知，源旧历史删除不可用；请重新查询，不补零。', 'Deletion unavailable: source revision or record version unknown. Query again.') };
    if (throughRevision > expectedRevision)
        return { domain, request: null, reason: t('本版本超出已读取源修订，删除不可用；请重新查询。', 'Deletion unavailable: version newer than the source revision. Query again.') };
    return { domain, request: { expectedRevision, throughRevision, ...object(selector) }, reason: t('源修订 ', 'Source revision ') + expectedRevision + t(' · 截至版本 ', ' · through version ') + throughRevision + t('；仅此对象的源旧历史，保留最新/当前记录。', '; older source history for this object only. Current record retained.') };
}
function safeCount(value) { if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
    throw new Error('Host count is unavailable'); return value; }
function sameInstance(value, expected) {
    const bound = object(value);
    for (const key of ['instrumentInstanceId', 'ownerSessionId', 'controlWorkspaceId'])
        if (bound[key] !== expected[key])
            throw new Error('历史查询属于不同实例');
}
function historySummary(value) {
    const row = object(value);
    nonempty(row.historyId);
    nonempty(row.kind);
    nonempty(row.recordId);
    safeCount(row.sequence);
    if (typeof row.purged !== 'boolean')
        throw new Error('历史保留状态未知');
    if (Object.hasOwn(row, 'snapshot'))
        throw new Error('历史摘要不应夹带详情正文');
    return row;
}
function historyPage(value, expected) {
    const raw = object((0, remote_contract_js_1.parseHostJson)(value));
    sameInstance(raw.instance, expected);
    safeCount(raw.revision);
    if (typeof raw.notRecorded !== 'boolean')
        throw new Error('历史记录覆盖状态未知');
    if (!Array.isArray(raw.rows))
        throw new Error('历史摘要页未知');
    const rows = raw.rows.map(historySummary);
    const total = safeCount(raw.total);
    const cut = safeCount(raw.cut);
    const coverage = (0, remote_contract_js_1.parseHostJson)(raw.coverage);
    const covered = object(coverage);
    if (typeof covered.purged !== 'boolean' || typeof covered.notRecorded !== 'boolean' || !Array.isArray(covered.sources))
        throw new Error('历史覆盖范围未知');
    const nextCursor = (0, remote_contract_js_1.parseHostJson)(raw.nextCursor);
    if (nextCursor !== null) {
        const cursor = object(nextCursor);
        sameInstance(cursor, expected);
        if (safeCount(cursor.cut) !== cut)
            throw new Error('历史游标截点不一致');
        safeCount(cursor.after);
    }
    const sourceData = raw.sourceRevisions !== null && typeof raw.sourceRevisions === 'object' && !Array.isArray(raw.sourceRevisions) ? object(raw.sourceRevisions) : {};
    const sourceRevisions = { records: knownRevision(sourceData.records), windows: knownRevision(sourceData.windows), worktrees: knownRevision(sourceData.worktrees) };
    return { rows, total, cut, nextCursor, coverage, sourceRevisions };
}
/** Effects only fence lifetime; all history reads are initiated by explicit clicks. */
function HistoryPanel(props) {
    const t = props.t ?? (zh => zh);
    const [kind, setKind] = (0, react_1.useState)('');
    const [recordId, setRecordId] = (0, react_1.useState)('');
    const [page, setPage] = (0, react_1.useState)(null);
    const [details, setDetails] = (0, react_1.useState)({});
    const [busy, setBusy] = (0, react_1.useState)(false);
    const [message, setMessage] = (0, react_1.useState)(null);
    const [lifetime] = (0, react_1.useState)(() => ({ generation: 0, active: false, sessionId: props.sessionId, instanceId: props.instance.instrumentInstanceId, controller: undefined }));
    (0, react_1.useEffect)(() => {
        lifetime.active = true;
        lifetime.sessionId = props.sessionId;
        lifetime.instanceId = props.instance.instrumentInstanceId;
        lifetime.generation++;
        setPage(null);
        setDetails({});
        setBusy(false);
        setMessage(null);
        return () => { lifetime.active = false; lifetime.generation++; lifetime.controller?.abort(); };
    }, [props.sessionId, props.remote, props.instance.instrumentInstanceId, lifetime]);
    const run = async (request, receive) => {
        if (!lifetime.active || lifetime.sessionId !== props.sessionId || lifetime.instanceId !== props.instance.instrumentInstanceId)
            return;
        const generation = ++lifetime.generation;
        lifetime.controller?.abort();
        const controller = new AbortController();
        lifetime.controller = controller;
        setBusy(true);
        setMessage(null);
        try {
            const value = (0, remote_contract_js_1.parseHostJson)(remoteValue(await props.remote.historyAction(props.sessionId, (0, remote_contract_js_1.parseHostJson)(request), controller.signal)));
            if (lifetime.active && generation === lifetime.generation)
                receive(value);
        }
        catch (error) {
            if (lifetime.active && generation === lifetime.generation) {
                const action = object(request);
                const operation = action.action === 'purge-source' ? t(' · 操作 ', ' · operation ') + String(object(action.request).operationId) : '';
                setPage(null);
                setDetails({});
                setMessage(t('历史状态未知：', 'History status unknown: ') + errorText(error) + operation);
            }
        }
        finally {
            if (lifetime.active && generation === lifetime.generation)
                setBusy(false);
        }
    };
    const query = (cursor) => {
        setPage(null);
        setDetails({});
        void run({ action: 'query', query: { ...(kind.trim() ? { kind: kind.trim() } : {}), ...(recordId.trim() ? { recordId: recordId.trim() } : {}), limit: 20, ...(cursor === undefined ? {} : { cursor }) } }, value => setPage(historyPage(value, props.instance)));
    };
    const expand = (row) => {
        void run({ action: 'detail', historyIds: [row.historyId] }, value => {
            const detail = object(value);
            safeCount(detail.revision);
            const coverage = object(detail.coverage);
            if (typeof coverage.purged !== 'boolean' || typeof coverage.notRecorded !== 'boolean' || !Array.isArray(coverage.sources) || typeof detail.notRecorded !== 'boolean')
                throw new Error(t('历史详情覆盖范围未知', 'History detail coverage unknown'));
            if (!Array.isArray(detail.rows) || !Array.isArray(detail.missingHistoryIds))
                throw new Error(t('历史详情未知', 'History details unavailable'));
            for (const item of detail.rows) {
                const found = object(item);
                if (found.historyId !== row.historyId || !Object.hasOwn(found, 'snapshot'))
                    throw new Error(t('历史详情身份不一致', 'History detail identity mismatch'));
            }
            setDetails(previous => ({ ...previous, [row.historyId]: value }));
        });
    };
    const mutate = (request) => {
        void run(request, value => {
            safeCount(object(value).revision);
            setPage(null);
            setDetails({});
            setMessage(t('已提交历史副本/注入操作；未执行 Git 删除或磁盘清理，未声称删除源事件或原生会话。可重新查询核对结果。', 'History copy or context change submitted. Query again to verify. No Git or disk cleanup; this does not confirm deletion of source events or native sessions.'));
            void props.refresh();
        });
    };
    const sourceControls = (row, page) => {
        const plan = sourceCleanupPlan(row, page, props.instance.instrumentInstanceId, t);
        if (plan === null)
            return null;
        const purgeSource = () => {
            if (plan.request === null)
                return;
            const operationId = crypto.randomUUID();
            void run({ action: 'purge-source', domain: plan.domain, request: { ...object(plan.request), operationId } }, value => {
                const receipt = object(value);
                if ((receipt.operationId !== undefined && receipt.operationId !== operationId) || (receipt.domain !== undefined && receipt.domain !== plan.domain))
                    throw new Error(t('源清理回执操作身份不一致', 'Source cleanup receipt identity mismatch'));
                const sourceCount = receipt.sourceRemovedVersions == null ? null : safeCount(receipt.sourceRemovedVersions);
                const derivedCount = receipt.derivedPurgedRows == null ? null : safeCount(receipt.derivedPurgedRows);
                const confirmed = receipt.acknowledgedSuppressionRows == null ? 0 : safeCount(receipt.acknowledgedSuppressionRows);
                const source = sourceCount === null ? t('源旧历史删除条数未知', 'Older source history removal count unknown') : sourceCount === 0 ? t('源旧历史未删除（0 条）', 'No older source history removed (0)') : t('已删除所选对象的源旧历史 ', 'Older source history removed: ') + sourceCount + t(' 条', ' rows');
                const derived = derivedCount === null ? (confirmed > 0 ? t('衍生副本确认至少删除 ', 'Derived copies removed: at least ') + confirmed + t(' 条，总数未知', ' rows; total unknown') : t('衍生副本删除条数未知', 'Derived copy removal count unknown')) : derivedCount === 0 ? t('衍生副本未删除（0 条）', 'No derived copies removed (0)') : t('已删除衍生副本 ', 'Derived copies removed: ') + derivedCount + t(' 条', ' rows');
                const evidence = source + t('；', '; ') + derived + t('。', '. ');
                if (receipt.receiptRecording === 'failed-or-uncertain')
                    throw new Error(t('源清理回执记录失败或不确定。', 'Source cleanup receipt missing or uncertain. ') + evidence + String(receipt.error ?? ''));
                if (receipt.phase === 'partial')
                    throw new Error(t('源清理部分完成/状态未知。', 'Source cleanup incomplete or uncertain. ') + evidence + String(receipt.error ?? ''));
                if (receipt.scope !== 'selected-source-history-only' || receipt.domain !== plan.domain || receipt.sourceOutcome !== 'completed' || receipt.derivedOutcome !== 'completed' || receipt.nativeConversationDeleted !== false || typeof receipt.replayed !== 'boolean')
                    throw new Error(t('源清理回执不完整或归属不一致', 'Source cleanup receipt incomplete or mismatched'));
                safeCount(receipt.appliedRevision ?? receipt.revision);
                setPage(null);
                setDetails({});
                setMessage(t('源清理阶段已确认：', 'Source cleanup confirmed: ') + evidence + t('保留当前/最新记录。未删除原生会话，未执行 Git 或磁盘清理。', 'Current records retained. No native session deletion, Git operations or disk cleanup.') + (receipt.replayed ? t('（原操作回执重放）', ' (original receipt replayed)') : ''));
                void props.refresh();
            });
        };
        return (0, react_1.createElement)('div', { 'aria-label': t('源旧历史操作 ', 'Source history actions for ') + row.historyId }, diagnostic(plan.reason), (0, react_1.createElement)('button', { type: 'button', disabled: busy || plan.request === null, onClick: purgeSource }, t('删除此对象截至本版本的源旧历史（保当前）', 'Delete older source history through this version (keep current)')));
    };
    const changeFilter = (set, value) => { lifetime.generation++; lifetime.controller?.abort(); set(value); setPage(null); setDetails({}); setBusy(false); setMessage(null); };
    if (lifetime.sessionId !== props.sessionId || lifetime.instanceId !== props.instance.instrumentInstanceId)
        return diagnostic(t('所选会话 历史状态未知；等待重新选择查询。', 'History unknown. Select the session and query again.'));
    return (0, react_1.createElement)('section', { 'aria-label': t('主动历史查询', 'History query') }, (0, react_1.createElement)('h4', null, t('会话历史（按需查询）', 'Session history (on demand)')), diagnostic(t('主动查询历史不等于自动注入；摘要页不包含正文，详情按行展开。已清理工作树仍可查。', 'Querying history does not add it to context. Expand a summary for details. Cleaned worktrees remain searchable.')), diagnostic(t('永久删除此条历史副本不可恢复，不等于 Git 删除、工作树磁盘清理，也不声称删除源事件或原生会话历史；仅提供单条显式操作。', 'Deleting a history copy is permanent and affects one copy only. It does not delete Git data, worktrees, source events or native session history.')), diagnostic(t('源旧历史删除是独立操作：仅删除所选对象截至本版本的源旧载荷与关联副本，保留最新/当前；不删除原生会话、Git 或磁盘，不自动清理或设置默认保留期限。源修订未知不可用。', 'Deleting older source history separately removes only older data and linked copies through the selected version, preserving current state. It does not delete native sessions, Git data or files. No automatic cleanup or default retention period. Requires a known source revision.')), (0, react_1.createElement)('label', null, t('类别（留空全部） ', 'Kind (blank for all) '), (0, react_1.createElement)('input', { 'aria-label': t('历史类别', 'History kind'), value: kind, onChange: (event) => changeFilter(setKind, event.target.value) })), (0, react_1.createElement)('label', null, t('记录 ID（留空全部） ', 'Record ID (blank for all) '), (0, react_1.createElement)('input', { 'aria-label': t('历史记录 ID', 'History record ID'), value: recordId, onChange: (event) => changeFilter(setRecordId, event.target.value) })), (0, react_1.createElement)('button', { type: 'button', disabled: busy, onClick: () => query() }, t('查询历史', 'Query history')), message === null ? null : diagnostic(message), page === null ? diagnostic(busy ? t('历史读取中…', 'Loading history…') : t('历史尚未查询或状态未知；不是 0 条。', 'History not queried or unknown. Do not assume zero records.')) : (0, react_1.createElement)('div', null, diagnostic(t('匹配总数 ', 'Matches: ') + page.total + t(' · 截点 ', ' · cut ') + page.cut + t(' · 本页摘要 ', ' · summaries on page: ') + page.rows.length), diagnostic(t('覆盖是观测标签，不保证所有原生历史已记录。recorded-history 是已记录历史；snapshot-only 只是快照。purged 表示有已删除副本，notRecorded 表示未记录或缺失。', 'Coverage does not guarantee complete history. recorded-history means a recorded event, snapshot-only a snapshot. purged indicates deleted copies; notRecorded indicates missing history.')), pretty(page.coverage), page.rows.map(row => (0, react_1.createElement)('article', { key: row.historyId, 'aria-label': t('历史行 ', 'History row ') + row.historyId }, (0, react_1.createElement)('strong', null, row.kind + ' · ' + row.recordId + ' · ' + row.historyId + t(' · 序号 ', ' · sequence ') + row.sequence), pretty(row), (0, react_1.createElement)('button', { type: 'button', disabled: busy, onClick: () => { if (details[row.historyId] !== undefined)
            setDetails(previous => { const next = { ...previous }; delete next[row.historyId]; return next; });
        else
            expand(row); } }, details[row.historyId] === undefined ? t('展开详情', 'Expand details') : t('收起详情', 'Collapse details')), details[row.historyId] === undefined ? null : pretty(details[row.historyId]), row.kind === 'worktree' || row.kind === 'worktrees' ? diagnostic(t('工作树当前注入由已清理状态决定；废弃但未清理仍提示待处置。', 'Cleaned worktrees leave context; discarded worktrees still require attention.')) : (0, react_1.createElement)('div', null, (0, react_1.createElement)('button', { type: 'button', disabled: busy || row.purged, onClick: () => mutate({ action: 'set-context', kind: row.kind, recordId: row.recordId, included: false }) }, t('退出当前注入（保留历史）', 'Remove from context (keep history)')), (0, react_1.createElement)('button', { type: 'button', disabled: busy || row.purged, onClick: () => mutate({ action: 'set-context', kind: row.kind, recordId: row.recordId, included: true }) }, t('纳入当前注入', 'Include in context'))), (0, react_1.createElement)('button', { type: 'button', disabled: busy || row.purged, onClick: () => mutate({ action: 'purge', historyIds: [row.historyId], archivedOnly: false }) }, t('永久删除此条历史副本', 'Permanently delete this history copy')), sourceControls(row, page))), (0, react_1.createElement)('button', { type: 'button', disabled: busy || page.nextCursor === null, onClick: () => { if (page.nextCursor !== null)
            query(page.nextCursor); } }, t('下一页', 'Next page'))));
}
function sessionListRequested(policy) {
    if (!policy?.extensionEnabled)
        return false;
    const visible = (patch) => (patch.skills?.enabled ?? policy.defaults.skills?.enabled ?? true)
        && (patch.workspace?.enabled ?? policy.defaults.workspace?.enabled ?? false)
        && (patch.display?.sessionList ?? policy.defaults.display?.sessionList ?? false);
    return visible({}) || Object.values(policy.workspaceOverrides).some(visible);
}
class PolicyObserver {
    read;
    value = null;
    generation = 0;
    closed = false;
    pending;
    timer;
    hidden = documentHidden();
    listeners = new Set();
    onVisibility = () => {
        const hidden = documentHidden(), restored = this.hidden && !hidden;
        this.hidden = hidden;
        if (restored) {
            this.clearTimer();
            void this.refresh();
        }
        else if (hidden)
            this.arm();
    };
    constructor(read) {
        this.read = read;
        if (typeof document !== 'undefined')
            document.addEventListener('visibilitychange', this.onVisibility);
    }
    getSnapshot = () => this.value;
    subscribe = (listener) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
    refresh() {
        if (this.closed)
            return Promise.resolve();
        if (this.pending !== undefined)
            return this.pending;
        const generation = ++this.generation;
        this.pending = (async () => {
            try {
                const value = (0, policy_js_1.parsePolicySnapshot)(remoteValue(await this.read()));
                if (this.closed || generation !== this.generation)
                    return;
                this.value = value;
            }
            catch {
                if (this.closed || generation !== this.generation)
                    return;
                this.value = null;
            }
            for (const listener of this.listeners)
                listener();
        })().finally(() => { this.pending = undefined; this.arm(); });
        return this.pending;
    }
    clearTimer() { if (this.timer !== undefined)
        clearTimeout(this.timer); this.timer = undefined; }
    arm() { this.clearTimer(); if (!this.closed)
        this.timer = setTimeout(() => { void this.refresh(); }, documentHidden() ? 60_000 : 30_000); }
    dispose() { this.closed = true; this.generation++; this.clearTimer(); if (typeof document !== 'undefined')
        document.removeEventListener('visibilitychange', this.onVisibility); this.listeners.clear(); }
}
exports.PolicyObserver = PolicyObserver;
function WorkspaceBadge(props) {
    const policy = (0, react_1.useSyncExternalStore)(props.visibility.subscribe, props.visibility.getSnapshot, props.visibility.getSnapshot);
    if (!sessionListRequested(policy))
        return null;
    return (0, react_1.createElement)(BadgeContent, { observer: props.observeSummary(props.sessionId), policyRevision: policy.revision });
}
function BadgeContent(props) {
    const observation = (0, react_1.useSyncExternalStore)(props.observer.subscribe, props.observer.getSnapshot, props.observer.getSnapshot);
    const active = props.observer.getDisplay()?.sessionList !== false || props.observer.getConfigurationRevision() !== props.policyRevision;
    (0, react_1.useEffect)(() => active ? props.observer.retain() : undefined, [props.observer, active]);
    if (observation.status !== 'ready' || observation.value.policy.collaborationEnabled !== true || !observation.value.policy.display.sessionList)
        return null;
    const count = observation.value.records?.summary.pendingUserDecisionCount;
    const label = observation.value.policy.decisionOnly ? '待你裁决' : '待用户裁决';
    return count === undefined ? (0, react_1.createElement)('span', { title: observation.value.policy.decisionOnly ? '待你裁决未知' : '协作提醒未知' }, '?') : count === 0 ? null : (0, react_1.createElement)('span', { title: label + ' ' + count, 'aria-label': label + ' ' + count, style: { display: 'inline-block', maxWidth: '16px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } }, String(count));
}
function decodeWorkspaces(value) {
    if (!Array.isArray(value))
        throw new Error('Host workspace list is unavailable');
    return value.map(value => {
        const row = object(value);
        if (row.sessionIds !== undefined && !Array.isArray(row.sessionIds))
            throw new Error('Host Session navigation is unavailable');
        return { workspaceId: nonempty(row.id), label: nonempty(row.title), verified: row.status === 'ok',
            sessionIds: row.sessionIds === undefined ? null : [...new Set(row.sessionIds.map(nonempty))] };
    });
}
/** Navigation only. Listed ids grant neither ACL rights nor an owner-instance association. */
function settingsSessionChoices(workspaces, workspaceId) {
    const rows = workspaceId === null ? workspaces : workspaces.filter(row => row.workspaceId === workspaceId);
    const ids = [...new Set(rows.flatMap(row => row.sessionIds ?? []))].sort();
    return { ids, unknown: rows.length === 0 || rows.some(row => row.sessionIds === null) };
}
/** Explicit selected-session read projection on the settings page, independent of sidebar placement. */
function SettingsInspection(props) {
    if (props.observer.sessionId !== props.sessionId) {
        const zh = '会话选择与观察归属不一致；状态未知。';
        return diagnostic(props.workflowLocale?.resolveText({ zh, en: 'Session mismatch. Status unknown.' }) ?? zh);
    }
    return (0, react_1.createElement)(ObservedSettingsInspection, props);
}
function ObservedSettingsInspection(props) {
    const { observer, key } = useStableObservation(props.observer);
    const observation = useObservation(observer);
    const t = useDecisionText(props.workflowLocale);
    if (observer.sessionId !== props.sessionId || (observation.status === 'ready' && observation.value.sessionId !== props.sessionId))
        return diagnostic(t('会话选择与观察归属不一致；状态未知。', 'Session mismatch. Status unknown.'));
    const supervision = props.remote ? (0, react_1.createElement)(SupervisionHistory, { t, remote: props.remote, sessionId: props.sessionId }) : null;
    if (observation.status !== 'ready')
        return (0, react_1.createElement)('section', { key, 'aria-label': t('设置页会话仪器', 'Session instruments'), style: { maxHeight: '50vh', overflow: 'auto' } }, diagnostic(props.sessionId + ' · ' + (observation.error === null ? t('仪器状态未知：读取中', 'Loading session…') : t('仪器状态未知：', 'Session status unknown: ') + observation.error)), (0, react_1.createElement)('button', { type: 'button', onClick: () => { void observer.refresh(); } }, t('重新读取所选会话', 'Reload selected session')), observation.error === null ? null : supervision);
    const view = observation.value;
    const hint = (0, client_input_progress_js_1.teamInputHint)(view.team, view.policy.decisionOnly, t);
    if (hint !== null)
        return (0, react_1.createElement)('section', { key }, diagnostic(hint), (0, react_1.createElement)('button', { type: 'button', onClick: () => { void observer.refresh(); } }, t('刷新所选会话', 'Refresh selected session')));
    if (view.policy.decisionOnly)
        return (0, react_1.createElement)('section', { key: JSON.stringify([key, decisionReadingIdentity(view)]), 'aria-label': t('设置页裁决记录', 'Session decisions'), style: { maxHeight: '50vh', overflow: 'auto' } }, (0, react_1.createElement)(dsh_client_ui_primitives_1.Button, { type: 'button', variant: 'ghost', onClick: () => { void observer.refresh(); } }, t('刷新所选会话', 'Refresh selected session')), (0, react_1.createElement)(DecisionQueues, { t, labels: t, view }));
    return (0, react_1.createElement)('section', { key: JSON.stringify([key, decisionReadingIdentity(view)]), 'aria-label': t('设置页会话仪器', 'Session instruments'), style: { maxHeight: '50vh', overflow: 'auto' } }, (0, react_1.createElement)('h4', null, t('所选会话 ', 'Selected session ') + props.sessionId + t(' · 当前投影与显式登记', ' · Current view and explicit records')), diagnostic(t('实例 ', 'Instance ') + view.instance.instrumentInstanceId + t(' · 主会话 ', ' · Main session ') + view.instance.ownerSessionId + t(' · 真实调用者 ', ' · Authenticated caller ') + view.caller.kind + ':' + view.caller.principalId), (0, react_1.createElement)('button', { type: 'button', onClick: () => { void observer.refresh(); } }, t('刷新所选会话', 'Refresh selected session')), recoveryObservationText(view, t), (0, react_1.createElement)('h4', null, t('任务引用、旧票报告与裁决记录', 'Task references, legacy tickets and decisions')), (0, react_1.createElement)(TaskReferences, { t, key: decisionReadingIdentity(view) + ':references', view }), (0, react_1.createElement)('section', { 'aria-label': t('设置页裁决记录', 'Session decisions') }, (0, react_1.createElement)(DecisionQueues, { t, labels: t, key: decisionReadingIdentity(view), view })), (0, react_1.createElement)(DecisionTechnicalDetails, { key: decisionReadingIdentity(view) + ':raw', label: t('票与事项账本技术数据', 'Ticket and decision ledger data'), value: inputRecords(view) }), (0, react_1.createElement)('h4', null, t('独立 T/S（观测）', 'Independent T/S observations')), (0, react_1.createElement)(WindowProjection, { t, view }), props.remote ? (0, react_1.createElement)(WorktreeBindingsPanel, { t, key: props.sessionId + ':bindings', view, remote: props.remote, refresh: observer.refresh }) : null, (0, react_1.createElement)('details', null, (0, react_1.createElement)('summary', null, t('旧资源记录（仅只读）', 'Legacy resources (read-only)')), ResourceProjection({ t, view })), props.remote ? (0, react_1.createElement)(HistoryPanel, { t, key: props.sessionId + ':history', sessionId: props.sessionId, instance: view.instance, remote: props.remote, refresh: observer.refresh }) : null, (0, react_1.createElement)('h4', null, t('能力、健康观测与有效策略', 'Capabilities, health and effective policy')), diagnostic(t('能力与健康标签是宿主观测，不是操作许可或业务裁决。', 'Capability and health labels are host observations, not permissions or business decisions.')), pretty({ capabilities: view.capabilities, health: view.health, policy: view.policy }), supervision);
}
// Settings-only composition: public primitives keep their native control/focus styling.
const settingsBorder = '1px solid var(--dsw-alias-border-l2)';
const settingsSecondary = 'var(--dsw-alias-label-secondary, currentColor)';
const settingsAccent = 'color-mix(in srgb, var(--dsw-alias-state-business-primary, currentColor) 85%, var(--dsw-alias-label-primary, CanvasText))';
const settingsWarning = 'color-mix(in srgb, var(--dsw-alias-state-warn-label, currentColor) 65%, var(--dsw-alias-label-primary, CanvasText))';
const settingsCard = { border: 0, borderTop: settingsBorder, padding: '20px 0', minWidth: 0, overflowWrap: 'anywhere' };
const settingsGroup = { border: settingsBorder, borderRadius: '12px', padding: 'clamp(10px, 3cqi, 16px)', margin: 0, minWidth: 0, background: 'var(--dsw-alias-bg-base, Canvas)' };
const settingsLegend = { padding: '0 8px', fontSize: '15px', fontWeight: 650 };
const settingsHint = { color: settingsSecondary, fontSize: '13px', lineHeight: 1.6, margin: '8px 0 12px' };
const settingsGrid = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))', gap: '20px', minWidth: 0, alignItems: 'start' };
const settingsActions = { display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '16px' };
const settingsField = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px 12px', padding: '12px 0', margin: 0, minWidth: 0, borderBottom: settingsBorder };
const settingsSelect = { font: 'inherit', color: 'var(--dsw-alias-label-primary, CanvasText)', background: 'var(--dsw-alias-bg-base, Canvas)', border: settingsBorder, borderRadius: '8px', minHeight: '36px', padding: '6px 28px 6px 10px', maxWidth: '100%', minWidth: 0, boxSizing: 'border-box' };
function settingsHeading(title, detail) {
    return (0, react_1.createElement)('header', { style: { marginBottom: '20px', borderLeft: '3px solid ' + settingsAccent, paddingLeft: '12px' } }, (0, react_1.createElement)('h4', { style: { margin: 0, fontSize: '15px', fontWeight: 650 } }, title), (0, react_1.createElement)('p', { style: { ...settingsHint, margin: '4px 0 0' } }, detail));
}
function settingsState(text, tone = 'muted') {
    return (0, react_1.createElement)('span', { style: { fontWeight: 600, color: tone === 'warning' ? settingsWarning : tone === 'accent' ? settingsAccent : settingsSecondary } }, text);
}
const FEATURE_LABELS = { binding: '工作树绑定', lifecycle: '子代理生命周期观测', windows: '任务与子代理参考窗口', ticketProgress: '任务票进度', pendingDecisions: '待裁决事项' };
const TOOL_LABELS = {
    record: ['协作记录', '读写任务与裁决，提供完整协作摘要。'],
    window: ['任务窗口', '为任务占用、释放或重新申请参考名额。'],
    assign: ['任务分配', '指定子代理可以查看和处理的任务。'],
    delegate: ['托管委派', '创建受管子代理，需在插件中另行开启。'],
    worktree: ['工作树登记', '查看或更新绑定和观测记录。'],
    resource: ['资源查询', '只读查询指定的旧资源。'],
    history: ['历史记录', '查询或按权限清理协作历史。'],
    controls: ['协作配置', '按已有权限读取或保存协作设置。'],
    audit: ['监督记录', '读取监督结果，需另外开启交付监督。'],
    team: ['团队协作', '查询关联任务、建立关联或报告进展。需启用原生 Team，仍受角色权限限制。'],
};
const TOOL_GROUPS = [
    { title: '记录与查阅', names: ['record', 'history', 'resource'] },
    { title: '任务与委派', names: ['window', 'assign', 'delegate', 'team'] },
    { title: '工作区与监督', names: ['worktree', 'controls', 'audit'] },
];
function toolField(name) { return `tools.${name}`; }
const FULL_MODE_FIELDS = ['binding.enabled', 'lifecycle.enabled', 'windows.enabled', 'windows.injectT', 'windows.ticketWindowSize', 'windows.runningSubagentLimit', 'ticketProgress.enabled', 'pendingDecisions.enabled', ...policy_js_1.TOOL_NAMES.map(toolField)];
const DISPLAY_LABELS = { header: '会话标题栏', inputSummary: '输入区摘要', rightPanel: '右侧协作面板', sessionList: '会话列表提醒', timeline: '工具记录标注' };
const CAPACITY_LABELS = { ticketWindowSize: '任务票参考上限（T）', runningSubagentLimit: '运行中子代理参考上限（S）' };
const SOURCE_LABELS = { workspace: '工作区覆盖', global: '全局默认', 'safe-initial': '安全初始值' };
const POLICY_FIELD_LABELS = {
    ...Object.fromEntries(policy_js_1.TOOL_NAMES.map(name => [toolField(name), '模型工具 · ' + TOOL_LABELS[name][0]])),
    'skills.persistentUse': '允许持久化加载',
    'recovery.mode': '回收模式', 'recovery.preference': '回收偏好',
    extensionEnabled: '协作管理总闸（全局）', collaborationEnabled: '实际生效的协作管理', 'workspace.enabled': '本工作区协作管理', 'workspace.decisionOnly': '协作管理模式', 'skills.enabled': '本工作区插件总开关', 'binding.enabled': FEATURE_LABELS.binding, 'lifecycle.enabled': FEATURE_LABELS.lifecycle,
    'windows.enabled': FEATURE_LABELS.windows, 'ticketProgress.enabled': FEATURE_LABELS.ticketProgress, 'pendingDecisions.enabled': FEATURE_LABELS.pendingDecisions, 'pendingDecisions.interactionMode': '裁决交互偏好',
    'windows.ticketWindowSize': CAPACITY_LABELS.ticketWindowSize, 'windows.runningSubagentLimit': CAPACITY_LABELS.runningSubagentLimit,
    'windows.injectT': '向 Agent 上下文注入 T 占位摘要',
    'display.header': DISPLAY_LABELS.header, 'display.inputSummary': DISPLAY_LABELS.inputSummary, 'display.rightPanel': DISPLAY_LABELS.rightPanel,
    'display.sessionList': DISPLAY_LABELS.sessionList, 'display.timeline': DISPLAY_LABELS.timeline,
};
function policyFeatureText(value, t) {
    const state = { configured: t('已配置（仅意图）', 'Configured (intent only)'), disabled: t('未启用', 'Disabled'), unsupported: t('条件不满足', 'Unavailable') }[value.status];
    const reasons = { 'extension-disabled': t('全局总闸已关闭', 'Global switch off'), 'workspace-disabled': t('本工作区协作管理已关闭', 'Workspace collaboration off'), 'skills-disabled': t('插件已停用', 'Plugin disabled'), 'decision-only': t('仅待你裁决模式', 'Decisions only'), 'feature-disabled': t('此功能已关闭', 'Feature off'), 'workspace-unverified': t('工作区未核验', 'Unverified workspace'), 'window-capacity-unset': t('参考上限未配置', 'Limits unset') };
    return state + (value.reason === null ? '' : ' · ' + reasons[value.reason]);
}
function recoveryObservationText(view, t) {
    if (!view.policy.recovery || !view.policy.workspaceVerified)
        return null;
    const reasons = {
        compression: t('上一步保留：等待成功压缩', 'Last step: retained until successful compaction'),
        unknown: t('上一步保留：估算依据不足', 'Last step: retained — not enough evidence'),
        cooldown: t('上一步保留：上次改写后尚未稳定', 'Last step: retained — cache not yet stable after rewriting'),
        debt: t('上一步保留：尚未抵消上次改写的成本', 'Last step: retained — previous rewrite cost not yet recovered'),
        cost: t('上一步保留：预计收益不足', 'Last step: retained — insufficient expected savings'),
        profitable: t('上一步选择回收：预计收益足够', 'Last step: cleanup selected — sufficient expected savings'),
        none: t('上一步没有待回收内容', 'Last step: nothing to clean up'),
    };
    const reason = view.recoveryReason;
    return (0, react_1.createElement)('p', { 'aria-label': t('Skill 回收状态', 'Skill cleanup status'), style: settingsHint }, t('Skill 回收设置：', 'Skill cleanup: '), recoverySummary(view.policy, t), ' · ', reason && Object.hasOwn(reasons, reason) ? reasons[reason] : t('暂无当步观测', 'No step observation'));
}
function recoveryLabels(t) {
    return { smart: t('智能回收', 'Smart cleanup'), compression: t('仅随压缩回收', 'Only on compaction'),
        cache: t('优先保缓存', 'Preserve cache'), balanced: t('均衡', 'Balanced'), space: t('优先腾空间', 'Free up space') };
}
function policySourceText(source, t) {
    const english = { workspace: 'workspace override', global: 'global default', 'safe-initial': 'initial' };
    return t(`（${SOURCE_LABELS[source]}）`, ` (${english[source]})`);
}
function recoverySummary(policy, t) {
    const labels = recoveryLabels(t);
    const describe = (key) => {
        const source = policy.sources[`recovery.${key}`];
        return labels[policy.recovery[key]] + policySourceText(source, t);
    };
    return policy.recovery.mode === 'smart' ? describe('mode') + ' · ' + describe('preference') : describe('mode');
}
function policyImpactText(value, field, t = zh => zh) {
    if (field?.startsWith('recovery.') && typeof value === 'string')
        return recoveryLabels(t)[value];
    if (field === 'workspace.decisionOnly' && typeof value === 'boolean')
        return value ? t('仅待你裁决', 'Decisions only') : t('完整协作', 'Full collaboration');
    if (value === 'decisions')
        return t('裁决专用', 'Decisions only');
    if (field === 'tools.record' && value === true)
        return t('完整记录', 'Full records');
    if (typeof value === 'boolean')
        return value ? t('启用', 'Enabled') : t('禁用', 'Disabled');
    if (value === null)
        return t('未配置', 'Not set');
    if (typeof value === 'number')
        return String(value);
    if (value === 'native-question')
        return t('原生提问优先', 'Prefer native questions');
    if (value === 'async-decision')
        return t('异步裁决优先', 'Prefer async decisions');
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
        const row = value;
        const label = row.value !== null && typeof row.value === 'object' ? policyFeatureText(row.value, t) : policyImpactText(row.value, field, t);
        return label + policySourceText(row.source, t);
    }
    return t('未知（详见原始诊断）', 'Unknown (see diagnostics)');
}
const settingsPane = { borderBottom: settingsBorder, padding: '0 4px', minWidth: 0 };
const settingsStack = { display: 'grid', gap: '12px', minWidth: 0 };
const settingsCaption = { color: settingsSecondary, fontSize: '12px', fontWeight: 400 };
function settingsSummary(title, caption) {
    return (0, react_1.createElement)('summary', { tabIndex: 0, style: { cursor: 'pointer', padding: '13px 0', color: settingsAccent } }, (0, react_1.createElement)('span', { style: { display: 'inline-flex', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', width: 'calc(100% - 1.5em)', gap: '4px 12px', verticalAlign: 'middle' } }, (0, react_1.createElement)('strong', { style: { fontSize: '15px', fontWeight: 600, color: 'var(--dsw-alias-label-primary, CanvasText)' } }, title), (0, react_1.createElement)('span', { style: settingsCaption }, caption)));
}
function ModelToolsSettings(props) {
    const { text, preview, draft, workspace, busy, update } = props;
    const tools = preview.tools;
    const count = policy_js_1.TOOL_NAMES.filter(name => tools[name] !== false).length;
    const recordLabel = tools.record === 'decisions' ? text('裁决专用', 'Decisions only') : tools.record ? text('完整记录', 'Full records') : text('无记录工具', 'No record tool');
    const reset = workspace === null ? text('恢复默认', 'Restore defaults') : text('恢复继承', 'Restore inheritance');
    const all = (value) => update(policy_js_1.TOOL_NAMES.map(name => [toolField(name), value]));
    const row = (name) => {
        const field = toolField(name), explicit = ownLeaf(draft, workspace, field);
        const [label, hint] = TOOL_LABELS[name].map(value => (0, client_settings_navigation_js_1.settingLabel)(text, value));
        const selected = explicit === undefined ? 'inherit' : explicit === 'decisions' ? 'decisions' : explicit ? 'on' : 'off';
        const tool = name === 'record' && tools.record === 'decisions' ? 'decision' : name;
        const description = name !== 'record' ? hint : tools.record === 'decisions'
            ? text('仅向主会话提供裁决工具与裁决摘要，不改变协作模式或其他工具。', 'Only the main session gets the decision tool and summary. Mode and other tools are unchanged.')
            : tools.record ? hint : text('不提供记录工具或自动摘要，不影响其他工具。', 'No record tool or automatic summary. Other tools are unaffected.');
        return (0, react_1.createElement)('label', { key: name, style: { ...settingsField, alignItems: 'baseline', justifyContent: 'space-between' } }, (0, react_1.createElement)('span', { style: { flex: '1 1 220px', minWidth: 0 } }, (0, react_1.createElement)('strong', { style: { fontWeight: 600 } }, label), (0, react_1.createElement)('code', { style: { ...settingsCaption, marginLeft: '8px' } }, 'workflows_' + tool), (0, react_1.createElement)('span', { style: { ...settingsHint, display: 'block', margin: '2px 0 0' } }, description), name === 'record' && tools.record === 'decisions' && !preview.features.pendingDecisions.requested
            ? (0, react_1.createElement)('span', { style: { ...settingsCaption, color: settingsWarning } }, text('新增裁决需在「功能与上限」中启用「待裁决事项」。', 'Enable Pending decisions in Features & limits to add decisions.')) : null), (0, react_1.createElement)('span', { style: { display: 'flex', gap: '6px 12px', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', marginLeft: 'auto', minWidth: 0 } }, (0, react_1.createElement)('span', { style: settingsCaption }, (0, client_settings_navigation_js_1.settingLabel)(text, SOURCE_LABELS[preview.sources[field]]) + ' · ', settingsState(policyImpactText(tools[name], field, text), tools[name] ? 'accent' : 'muted')), (0, react_1.createElement)('select', { style: settingsSelect, 'aria-label': text('模型工具：', 'Model tool: ') + label, value: selected, disabled: busy,
            onChange: (event) => {
                const choice = event.target.value;
                update([[field, choice === 'inherit' ? undefined : choice === 'decisions' ? 'decisions' : choice === 'on']]);
            } }, (0, react_1.createElement)('option', { value: 'inherit' }, workspace === null ? text('使用默认', 'Use default') : text('继承全局', 'Inherit global')), (0, react_1.createElement)('option', { value: 'on' }, name === 'record' ? text('完整记录', 'Full records') : text('启用', 'Enabled')), name === 'record' ? (0, react_1.createElement)('option', { value: 'decisions' }, text('裁决专用', 'Decisions only')) : null, (0, react_1.createElement)('option', { value: 'off' }, text('禁用', 'Disabled')))));
    };
    return (0, react_1.createElement)('section', { 'aria-label': text('模型工具', 'Model tools'), style: settingsPane }, (0, react_1.createElement)('strong', { role: 'status' }, text('已选 ', 'Selected ') + count + ' / ' + policy_js_1.TOOL_NAMES.length + ' · ' + recordLabel + (preview.collaborationEnabled ? '' : text(' · 协作未生效', ' · Collaboration inactive'))), (0, react_1.createElement)('div', { style: { paddingBottom: '12px' } }, (0, react_1.createElement)('p', { style: settingsHint }, text('只决定提供给模型的工具，实际可用性仍取决于权限和额外开关。禁用工具不关闭观测或界面，也不阻止其他工具读取关联数据。', 'Availability still depends on permissions and other switches. Disabling a tool does not hide data from other tools, turn off observations or hide the interface.')), (0, react_1.createElement)('div', { style: { ...settingsActions, marginTop: 0, alignItems: 'center' } }, (0, react_1.createElement)(dsh_client_ui_primitives_1.Button, { type: 'button', size: 'sm', variant: 'outline', disabled: busy, onClick: () => all(true) }, text('全部启用（含完整记录）', 'Enable all (including full records)')), (0, react_1.createElement)(dsh_client_ui_primitives_1.Button, { type: 'button', size: 'sm', variant: 'outline', disabled: busy, onClick: () => all(false) }, text('全部清空', 'Clear all')), (0, react_1.createElement)(dsh_client_ui_primitives_1.Button, { type: 'button', size: 'sm', variant: 'ghost', disabled: busy, onClick: () => all(undefined) }, reset), (0, react_1.createElement)('span', { style: settingsCaption }, workspace === null ? text('仅修改全局默认，初始全部选中', 'Global defaults only; initially all selected') : text('仅修改本工作区的工具选择', 'Tools in this workspace only'))), TOOL_GROUPS.map(({ title, names }, index) => {
        const label = (0, client_settings_navigation_js_1.settingLabel)(text, title);
        const selected = names.filter(name => tools[name] !== false).length;
        return (0, react_1.createElement)('details', { key: title, 'aria-label': label, open: index === 0, style: { borderTop: settingsBorder, marginTop: '8px' } }, settingsSummary(label, text('已选 ', 'Selected ') + selected + ' / ' + names.length), names.map(row));
    })));
}
function unsupportedSeatsDetails(text) {
    return (0, react_1.createElement)('section', { 'data-settings-segment': '' }, (0, react_1.createElement)('h4', null, text('显示限制（宿主暂未提供对应接口）', 'Display limits (host interfaces unavailable)')), (0, react_1.createElement)('ul', null, (0, react_1.createElement)('li', null, text('独立的第二行会话标题：宿主没有可追加的全宽标题栏位置。', 'No full-width second row in the session header.')), (0, react_1.createElement)('li', null, text('会话列表常驻徽标：当前装饰只在空闲时显示，详情只在鼠标悬停时显示。', 'Session list badges appear only when idle; hover for details.')), (0, react_1.createElement)('li', null, text('后台打开协作面板：宿主打开标签页时会选中并展开，暂不支持不切换焦点的后台打开。', 'Opening a panel focuses and expands it. Background opening is unavailable.'))), (0, react_1.createElement)('details', null, (0, react_1.createElement)('summary', null, text('原始接口诊断', 'Raw diagnostics')), pretty(exports.UNSUPPORTED_SEATS)));
}
function supervisionNumber(value) { return typeof value === 'number' ? value : undefined; }
function SupervisionSettingsPanel(props) {
    const t = props.text ?? (zh => zh);
    const SUPERVISION_ROUTE_LABELS = { inherit: t('继承主路由', 'Inherit primary route'), explicit: t('显式 provider / model', 'Explicit provider / model') };
    const SUPERVISION_START_LABELS = { 'ticket-held': t('开始处理票后', 'After holding a ticket'), 'first-support-surge': t('首次支撑写入激增', 'First surge in support writes') };
    const SUPERVISION_DELIVERY_LABELS = { card: t('仅卡片', 'Card only'), 'card+agent-check': t('卡片 + agent 检查句', 'Card and agent reminder') };
    const SUPERVISION_SUSPICION_LABELS = { auto: t('自动', 'Automatic'), off: t('关闭程序嫌疑（定期审计仍运行）', 'Off (scheduled audits still run)') };
    const [saved, setSaved] = (0, react_1.useState)(null);
    const [draft, setDraft] = (0, react_1.useState)(null);
    const [busy, setBusy] = (0, react_1.useState)(false);
    const [message, setMessage] = (0, react_1.useState)(null);
    const [reload, setReload] = (0, react_1.useState)(0);
    // Defer the initial read, but retain independent unsaved settings across mode/scope changes.
    const requested = !props.hidden || saved !== null;
    (0, react_1.useEffect)(() => {
        if (!requested)
            return;
        let active = true;
        setMessage(null);
        void Promise.resolve().then(() => props.remote.readSupervisionConfig()).then(result => {
            const snapshot = (0, supervision_config_js_1.parseSupervisionConfigSnapshot)(remoteValue(result));
            if (!active)
                return;
            setSaved(snapshot);
            setDraft((0, supervision_config_js_1.supervisionIntentOf)(snapshot));
        }).catch(error => { if (active)
            setMessage(t('交付监督配置不可用：', 'Supervision settings unavailable: ') + errorText(error)); });
        return () => { active = false; };
    }, [props.remote, reload, requested]);
    if (props.hidden)
        return null;
    if (saved === null || draft === null)
        return (0, react_1.createElement)('section', { 'aria-label': t('交付监督配置', 'Delivery supervision settings'), style: settingsCard }, settingsHeading(t('交付监督', 'Delivery supervision'), t('进阶设置 · 独立于协作策略保存', 'Advanced · saved separately from collaboration policy')), diagnostic(t('读取交付监督配置…', 'Reading supervision settings…')), message === null ? null : diagnostic(message), (0, react_1.createElement)(dsh_client_ui_primitives_1.Button, { type: 'button', onClick: () => setReload(value => value + 1) }, t('重新读取监督配置', 'Reload supervision settings')));
    const scopeTitle = (id) => id === null ? t('全局默认', 'Global default') : props.workspaceTitle?.(id) ?? id;
    const scope = scopeTitle(props.workspace);
    const inheritLabel = props.workspace === null ? t('未设置（安全初始值）', 'Unset (safe initial value)') : t('继承全局', 'Inherit global');
    const effective = (0, supervision_config_js_1.resolveSupervisionSettings)(draft, props.workspace ?? 'global-preview');
    const own = (field) => (0, supervision_config_js_1.ownSupervisionLeaf)(draft, props.workspace, field);
    const update = (field, value) => {
        try {
            setDraft((0, supervision_config_js_1.setSupervisionLeaf)(draft, props.workspace, field, value));
            setMessage(null);
        }
        catch (error) {
            setMessage(t('配置值无效：', 'Invalid setting: ') + errorText(error));
        }
    };
    const ids = new Set([...Object.keys(saved.workspaceOverrides), ...Object.keys(draft.workspaceOverrides)]);
    const pending = [...ids].filter(id => JSON.stringify(saved.workspaceOverrides[id]) !== JSON.stringify(draft.workspaceOverrides[id]));
    if (JSON.stringify(saved.defaults) !== JSON.stringify(draft.defaults))
        pending.unshift(null);
    const dirty = pending.length > 0;
    const save = async () => {
        setBusy(true);
        setMessage(null);
        try {
            const snapshot = (0, supervision_config_js_1.parseSupervisionConfigSnapshot)(remoteValue(await props.remote.saveSupervisionConfig(draft, saved.revision)));
            setSaved(snapshot);
            setDraft((0, supervision_config_js_1.supervisionIntentOf)(snapshot));
            setMessage(t('已保存监督配置（修订 ', 'Saved supervision settings (revision ') + snapshot.revision + t('）。运行时将按两级总闸、监督开关、活动与预算条件读取此配置；保存不代表必定启动模型调用。', '). Both gates, supervision, activity and budget still apply. Saving does not guarantee a model call.'));
        }
        catch (error) {
            setMessage(t('保存结果未确认：', 'Save unconfirmed: ') + errorText(error) + t('。请重新读取并核对，草稿未作为成功回执。', '. Reload and verify before relying on this draft.'));
        }
        finally {
            setBusy(false);
        }
    };
    const boolField = (field, label, value) => {
        const raw = own(field);
        return (0, react_1.createElement)('label', { key: field, style: { ...settingsField, justifyContent: 'space-between' } }, (0, react_1.createElement)('span', { style: { flex: '1 1 180px' } }, label), (0, react_1.createElement)('select', { style: settingsSelect, 'aria-label': label, value: raw === undefined ? 'inherit' : raw === true ? 'on' : 'off', disabled: busy,
            onChange: (event) => update(field, event.target.value === 'inherit' ? undefined : event.target.value === 'on') }, (0, react_1.createElement)('option', { value: 'inherit' }, inheritLabel), (0, react_1.createElement)('option', { value: 'on' }, t('启用', 'Enabled')), (0, react_1.createElement)('option', { value: 'off' }, t('禁用', 'Disabled'))), (0, react_1.createElement)('small', { style: { flexBasis: '100%' } }, t('有效值：', 'Effective: ') + (value ? t('启用', 'Enabled') : t('禁用', 'Disabled'))));
    };
    const numberField = (field, label, value, minimum, maximum, step = 1) => {
        const raw = supervisionNumber(own(field));
        return (0, react_1.createElement)('label', { key: field, style: settingsField }, (0, react_1.createElement)('span', null, label), (0, react_1.createElement)(dsh_client_ui_primitives_1.Input, { 'aria-label': label, type: 'number', min: minimum, max: maximum, step, value: raw === undefined ? '' : String(raw), disabled: busy,
            placeholder: inheritLabel + t('：', ': ') + value, style: { width: '130px', maxWidth: '100%' },
            onChange: (event) => {
                const text = event.target.value;
                if (text === '') {
                    update(field, undefined);
                    return;
                }
                const number = Number(text);
                if (Number.isFinite(number) && number >= minimum && number <= maximum)
                    update(field, number);
            } }), (0, react_1.createElement)('small', { style: { flexBasis: '100%' } }, t('有效值：', 'Effective: ') + value));
    };
    const textField = (field, label, value, placeholder = '') => {
        const raw = own(field);
        return (0, react_1.createElement)('label', { key: field, style: settingsField }, (0, react_1.createElement)('span', null, label), (0, react_1.createElement)(dsh_client_ui_primitives_1.Input, { 'aria-label': label, type: 'text', value: typeof raw === 'string' ? raw : '', disabled: busy, placeholder: inheritLabel + t('：', ': ') + (value || placeholder || t('空', 'Empty')), style: { width: '100%', maxWidth: '360px' },
            onChange: (event) => update(field, event.target.value === '' ? undefined : event.target.value) }), (0, react_1.createElement)('small', { style: { flexBasis: '100%' } }, t('有效值：', 'Effective: ') + (value || t('空', 'Empty'))));
    };
    const selectField = (field, label, value, options) => {
        const raw = own(field);
        return (0, react_1.createElement)('label', { key: field, style: settingsField }, (0, react_1.createElement)('span', null, label), (0, react_1.createElement)('select', { style: settingsSelect, 'aria-label': label, value: typeof raw === 'string' ? raw : '__unset__', disabled: busy,
            onChange: (event) => update(field, event.target.value === '__unset__' ? undefined : event.target.value) }, (0, react_1.createElement)('option', { value: '__unset__' }, inheritLabel), ...options.map(([option, text]) => (0, react_1.createElement)('option', { key: option, value: option }, text))), (0, react_1.createElement)('small', { style: { flexBasis: '100%' } }, t('有效值：', 'Effective: ') + (options.find(([option]) => option === value)?.[1] ?? value)));
    };
    const listField = (field, label, values, hint) => {
        const raw = own(field);
        const text = Array.isArray(raw) ? raw.join('\n') : '';
        return (0, react_1.createElement)('label', { key: field, style: settingsField }, (0, react_1.createElement)('span', null, label), (0, react_1.createElement)('textarea', { 'aria-label': label, value: text, disabled: busy, rows: 3, placeholder: inheritLabel + t('：', ': ') + (values.length === 0 ? t('空', 'Empty') : values.join(', ')), style: { width: '100%', minHeight: '64px', boxSizing: 'border-box' },
            onChange: (event) => {
                const rows = event.target.value.split(/[\n,]/u).map(row => row.trim()).filter(row => row.length > 0);
                update(field, rows.length === 0 ? undefined : rows);
            } }), (0, react_1.createElement)('small', { style: { flexBasis: '100%' } }, hint + t(' 有效值：', ' Effective: ') + (values.length === 0 ? t('空', 'Empty') : values.join(', '))));
    };
    const route = effective.reviewer.routeMode;
    const softBudget = own('softBudgetHours');
    const tuning = (title, summary, help, ...fields) => (0, react_1.createElement)('details', { 'aria-label': title, open: summary.open, style: { borderBottom: settingsBorder } }, settingsSummary(title, summary.value), (0, react_1.createElement)('p', { style: settingsHint }, help), (0, react_1.createElement)('fieldset', { disabled: busy, 'aria-label': title, style: { ...settingsGrid, gap: '0 20px', border: 0, padding: '0 0 12px', margin: 0 } }, ...fields));
    return (0, react_1.createElement)('section', { 'aria-label': t('交付监督配置', 'Delivery supervision settings'), style: settingsCard }, settingsHeading(t('交付监督', 'Delivery supervision'), t('进阶设置 · 独立于协作策略保存', 'Advanced · saved separately from collaboration policy')), (0, react_1.createElement)('p', { style: settingsHint }, t('当前编辑范围：', 'Editing: ') + scope + t('。监督配置由宿主运行时读取；定期/嫌疑审计与 LLM reviewer 受两级总闸、监督开关、活动和预算等条件约束，保存不代表必定启动模型调用。', '. The host checks both gates, supervision, activity and budget before running scheduled or signal-based audits. Saving does not guarantee a model call.')), (0, react_1.createElement)('div', null, boolField('enabled', t('请求启用交付监督', 'Request delivery supervision'), effective.enabled), selectField('reviewer.routeMode', t('模型路由', 'Model route'), route, [['inherit', SUPERVISION_ROUTE_LABELS.inherit], ['explicit', SUPERVISION_ROUTE_LABELS.explicit]]), route === 'explicit' ? diagnostic(t('显式路由会把审计所需的路径/摘要发送给指定的 provider，可能不同于主模型；请确认这是你要的隐私边界。', 'An explicit route sends audit paths and summaries to the specified provider, which may differ from the primary provider. Check your privacy requirements.')) : null, route === 'explicit' && (effective.reviewer.provider.length === 0 || effective.reviewer.model.length === 0) ? diagnostic(t('显式路由还缺 provider/model；保存会被拒绝，不会静默回退。', 'An explicit route needs both provider and model. Saving will fail without them.')) : null, tuning(t('模型参数与限制', 'Reviewer settings and limits'), { value: SUPERVISION_ROUTE_LABELS[route], open: route === 'explicit' }, t('父代理与子代理共用这条轻量 reviewer 路由；周期性审计和嫌疑审计共用。继承主路由时，owner 不活跃即审计不可用（失败关闭），不回退到旧路由。', 'Parent and child agents share this lightweight reviewer for both audit types. An inherited route requires an active owner. There is no fallback to an older route.'), textField('reviewer.provider', t('显式 provider', 'Explicit provider'), effective.reviewer.provider), textField('reviewer.model', t('显式 model', 'Explicit model'), effective.reviewer.model), textField('reviewer.reasoningEffort', t('reasoning effort（可选）', 'Reasoning effort (optional)'), effective.reviewer.reasoningEffort), numberField('reviewer.maxTokens', t('单次输出上限', 'Max output tokens per call'), effective.reviewer.maxTokens, 256, 8192, 1), numberField('reviewer.timeoutMs', t('超时（毫秒）', 'Timeout (ms)'), effective.reviewer.timeoutMs, 5000, 120000, 1000), numberField('reviewer.toolRounds', t('只读工具轮数', 'Read-only tool rounds'), effective.reviewer.toolRounds, 0, 2, 1)), tuning(t('定期审计', 'Scheduled audits'), { value: t(`每 ${effective.scheduledIntervalMinutes} 分钟 · 每日最多 ${effective.scheduledMaxPerDay} 次`, `Every ${effective.scheduledIntervalMinutes} min · ${effective.scheduledMaxPerDay} per day max`) }, t('定期审计是底线；程序嫌疑只提前/加深。无新活动时跳过模型调用。', 'Signals can advance or deepen a scheduled audit. No model call is made without new activity.'), numberField('scheduledIntervalMinutes', t('间隔（分钟）', 'Interval (minutes)'), effective.scheduledIntervalMinutes, 15, 240, 5), numberField('scheduledMaxPerHour', t('每小时最多调用', 'Max calls per hour'), effective.scheduledMaxPerHour, 1, 4, 1), numberField('scheduledMaxPerDay', t('每日最多调用', 'Max calls per day'), effective.scheduledMaxPerDay, 1, 24, 1), numberField('scheduledDailyTokenBudget', t('每日 token 预算', 'Daily token budget'), effective.scheduledDailyTokenBudget, 1000, 1000000, 1000), numberField('rollingSummaryHours', t('滚动摘要回看（小时）', 'Summary lookback (hours)'), effective.rollingSummaryHours, 1, 72, 1), numberField('scheduledSummaryTopLanes', t('owner 摘要活跃 lane 上限', 'Max active lanes in owner summary'), effective.scheduledSummaryTopLanes, 1, 20, 1)), tuning(t('嫌疑与停滞巡检', 'Signals and stalls'), { value: SUPERVISION_SUSPICION_LABELS[effective.suspicionMode] }, t('程序信号只决定是否更深地看；研究/评审票可使用票级 off，定期审计仍按条件运行。', 'Signals prompt closer inspection only. Research or review tickets can opt out without disabling scheduled audits.'), selectField('suspicionStartMode', t('开始方式', 'Start checking'), effective.suspicionStartMode, [['ticket-held', SUPERVISION_START_LABELS['ticket-held']], ['first-support-surge', SUPERVISION_START_LABELS['first-support-surge']]]), selectField('suspicionMode', t('程序嫌疑模式', 'Signal detection'), effective.suspicionMode, [['auto', SUPERVISION_SUSPICION_LABELS.auto], ['off', SUPERVISION_SUSPICION_LABELS.off]]), numberField('checkIntervalMinutes', t('检查间隔（分钟）', 'Check interval (minutes)'), effective.checkIntervalMinutes, 5, 60, 1), numberField('noProgressChecks', t('连续无进展检查数（K）', 'Consecutive checks without progress (K)'), effective.noProgressChecks, 2, 12, 1), numberField('fastWindowMinutes', t('快周期窗口（分钟）', 'Fast window (minutes)'), effective.fastWindowMinutes, 15, 180, 5), numberField('supportWriteThreshold', t('支撑写入阈值', 'Support write threshold'), effective.supportWriteThreshold, 1, 100, 1), numberField('supportReadBackThreshold', t('支撑回读比例', 'Support reread ratio'), effective.supportReadBackThreshold, 0, 1, 0.05), numberField('cooldownMinutes', t('冷却（分钟）', 'Cooldown (minutes)'), effective.cooldownMinutes, 15, 360, 5), numberField('maxAuditsPer6h', t('每 6 小时最多审计', 'Max audits per six hours'), effective.maxAuditsPer6h, 1, 12, 1), numberField('backoffFactor', t('退避倍数', 'Backoff multiplier'), effective.backoffFactor, 1, 4, 1), boolField('lazyCheck', t('懒检查（不后台唤醒）', 'Lazy check (no background wake-up)'), effective.lazyCheck), boolField('dryRun', t('dry-run（只记录不投递）', 'Dry run (log only)'), effective.dryRun), numberField('episodeRetentionDays', t('审计 episode 保留天数', 'Audit retention (days)'), effective.episodeRetentionDays, 1, 365, 1), numberField('episodeMaxEntries', t('每 owner episode 上限', 'Max episodes per owner'), effective.episodeMaxEntries, 100, 10000, 100)), tuning(t('投递与预算', 'Delivery and budget'), { value: 'alert · ' + SUPERVISION_DELIVERY_LABELS[effective.delivery.alert] }, t('info 只写日志；concern 默认只出卡片；alert 还需 noProductGap 与 supportFiles 门槛才自动注入 agent。', 'Info is logged only; concern defaults to a card. Alerts require both the noProductGap and supportFiles thresholds to reach the agent automatically.'), selectField('delivery.concern', t('concern 档', 'Concern delivery'), effective.delivery.concern, [['card', SUPERVISION_DELIVERY_LABELS.card], ['card+agent-check', SUPERVISION_DELIVERY_LABELS['card+agent-check']]]), selectField('delivery.alert', t('alert 档', 'Alert delivery'), effective.delivery.alert, [['card', SUPERVISION_DELIVERY_LABELS.card], ['card+agent-check', SUPERVISION_DELIVERY_LABELS['card+agent-check']]]), numberField('delivery.alertMinNoProductHours', t('alert：无产品写入小时', 'Alert: hours without product writes'), effective.delivery.alertMinNoProductHours, 1, 24, 1), numberField('delivery.alertMinSupportFiles', t('alert：支撑文件数', 'Alert: support files'), effective.delivery.alertMinSupportFiles, 1, 100, 1), (0, react_1.createElement)('div', { role: 'group', style: settingsField }, (0, react_1.createElement)('span', null, t('软预算（小时）', 'Soft budget (hours)')), (0, react_1.createElement)(dsh_client_ui_primitives_1.Input, { 'aria-label': t('软预算（小时）', 'Soft budget (hours)'), type: 'number', min: 1, max: 720, value: typeof softBudget === 'number' ? String(softBudget) : '', disabled: busy, placeholder: inheritLabel + t('：', ': ') + (effective.softBudgetHours === null ? t('关闭', 'Off') : effective.softBudgetHours), style: { width: '120px' },
        onChange: (event) => {
            const text = event.target.value;
            if (text === '') {
                update('softBudgetHours', undefined);
                return;
            }
            const number = Number(text);
            if (Number.isFinite(number) && number >= 1 && number <= 720)
                update('softBudgetHours', number);
        } }), (0, react_1.createElement)('label', { style: { display: 'flex', alignItems: 'center', gap: '6px' } }, (0, react_1.createElement)(dsh_client_ui_primitives_1.Input, { type: 'checkbox', checked: softBudget === null, disabled: busy, onChange: (event) => update('softBudgetHours', event.target.checked ? null : undefined) }), t('关闭', 'Off')), (0, react_1.createElement)('small', { style: { flexBasis: '100%' } }, t('有效值：', 'Effective: ') + (effective.softBudgetHours === null ? t('关闭（仅人工提醒）', 'Off (manual reminders only)') : effective.softBudgetHours + t(' 小时', ' hours'))))), tuning(t('交付路径', 'Delivery paths'), { value: t(`产品根 ${effective.deliverableRoots.length} · 支撑根 ${effective.supportRoots.length}`, `Product roots: ${effective.deliverableRoots.length} · Support roots: ${effective.supportRoots.length}`) }, t('产品/支撑根用于区分交付写入与支撑写入；空表示未配置。这里只保存，不改变任何文件或票。', 'Product and support roots distinguish writes. Empty means unset. This setting changes no files or tickets.'), listField('deliverableRoots', t('产品根（每行/逗号一项）', 'Product roots (lines or commas)'), effective.deliverableRoots, t('留空继承。', 'Leave blank to inherit.')), listField('supportRoots', t('支撑根（每行/逗号一项）', 'Support roots (lines or commas)'), effective.supportRoots, t('留空继承。', 'Leave blank to inherit.')), listField('excludeGlobs', t('排除 glob（每行/逗号一项）', 'Exclude globs (lines or commas)'), effective.excludeGlobs, t('留空继承。', 'Leave blank to inherit.')))), (0, react_1.createElement)('div', { role: 'status', style: { overflowWrap: 'anywhere' } }, (0, react_1.createElement)('strong', null, t('配置修订 ', 'Revision ') + saved.revision + ' · ' + (dirty ? t('有未保存更改', 'Unsaved changes') : t('与已保存配置一致', 'Matches saved settings'))), (0, react_1.createElement)('p', null, t('监督配置单独保存，不提交协作策略。', 'Supervision settings are saved separately from collaboration policy.')), dirty ? (0, react_1.createElement)('div', null, (0, react_1.createElement)('strong', null, t('保存将一起提交以下范围的监督更改，包括启用状态和模型路由等：', 'Saving submits all supervision changes in these scopes together, including enablement and model routing:')), (0, react_1.createElement)('ul', { 'aria-label': t('待保存的监督范围', 'Pending supervision scopes') }, ...pending.map(id => (0, react_1.createElement)('li', { key: id === null ? 'global' : 'workspace:' + id }, scopeTitle(id)))), pending.includes(null) ? (0, react_1.createElement)('p', null, t('全局默认更改会影响继承这些设置的工作区。', 'Global changes affect workspaces inheriting these settings.')) : null, t('切换范围保留草稿。放弃或成功重读会清除所有范围的监督草稿，退出设置也会丢失未保存的更改。', 'Switching scopes keeps drafts. Discarding, successfully reloading or leaving settings clears unsaved supervision changes in every scope.')) : null), (0, react_1.createElement)('div', { style: settingsActions }, (0, react_1.createElement)(dsh_client_ui_primitives_1.Button, { type: 'button', variant: 'primary', disabled: busy || !dirty, onClick: () => { void save(); } }, busy ? t('正在保存…', 'Saving…') : t('保存监督配置', 'Save supervision settings')), (0, react_1.createElement)(dsh_client_ui_primitives_1.Button, { type: 'button', disabled: busy || !dirty, onClick: () => { setDraft((0, supervision_config_js_1.supervisionIntentOf)(saved)); setMessage(null); } }, t('放弃未保存更改', 'Discard unsaved changes')), (0, react_1.createElement)(dsh_client_ui_primitives_1.Button, { type: 'button', disabled: busy, onClick: () => setReload(value => value + 1) }, t('重新读取监督配置', 'Reload supervision settings'))), message === null ? null : diagnostic(message), (0, react_1.createElement)('details', { style: { marginTop: '12px' } }, (0, react_1.createElement)('summary', null, t('技术详情（有效监督配置）', 'Technical details (effective supervision settings)')), pretty(effective)));
}
function SupervisionHistory(props) {
    const t = props.t ?? (zh => zh);
    const title = t('交付监督记录', 'Delivery supervision history');
    const { remote, sessionId } = props;
    const [read, setRead] = (0, react_1.useState)(null);
    const [reload, setReload] = (0, react_1.useState)(0);
    // Fence visible data during render, before the previous effect's cleanup or this effect's reset.
    const current = read?.sessionId === sessionId && read.remote === remote && read.reload === reload ? read.result : null;
    (0, react_1.useEffect)(() => {
        setRead(null);
        if (sessionId === null)
            return;
        const request = new AbortController(), { signal } = request;
        void Promise.resolve().then(() => {
            signal.throwIfAborted();
            return remote.readSupervision(sessionId, signal);
        }).then(result => {
            if (signal.aborted)
                return;
            const value = remoteValue(result);
            setRead({ remote, sessionId, reload, result: { status: 'ready', value: value === null ? [] : (0, supervision_audit_js_1.parseSupervisionDocument)(value).episodes, error: null } });
        }).catch(error => {
            if (!signal.aborted)
                setRead({ remote, sessionId, reload, result: { status: 'unknown', value: null, error: errorText(error) } });
        });
        return () => request.abort();
    }, [remote, sessionId, reload]);
    return (0, react_1.createElement)('section', { 'aria-label': title, style: settingsCard }, (0, react_1.createElement)('h4', { style: { marginTop: 0 } }, title), (0, react_1.createElement)('p', null, t('只读查看所属主会话已保存的监督记录。不会推送卡片，也不会修改票、T/S 或工作树。', 'Read-only history saved for the main session. Viewing it does not send cards or change tickets, T/S or worktrees.')), sessionId === null ? diagnostic(t('先选择一个会话查看监督记录。', 'Select a session to view supervision history.')) : current === null ? diagnostic(t('读取监督记录…', 'Loading supervision history…'))
        : current.status === 'unknown' ? diagnostic(t('监督记录不可用：', 'Supervision history unavailable: ') + (current.error ?? ''))
            : current.value.length === 0 ? diagnostic(t('暂无监督记录。可能尚未启用、仍在试运行或未到检查时间。', 'No supervision records. Supervision may be off, in dry run, or not due yet.')) :
                (0, react_1.createElement)('ul', { style: { display: 'grid', gap: '8px', paddingLeft: '18px' } }, current.value.slice().reverse().map(episode => (0, react_1.createElement)('li', { key: episode.episodeId }, (0, react_1.createElement)('strong', null, episode.trigger + ' · ' + episode.severity + ' · ' + episode.verdict + ' · ' + episode.delivery + ' · ' + new Date(episode.at).toISOString() + (episode.ticketId === null ? '' : ' · ' + episode.ticketId) + (episode.research ? t(' · 研究/评审标记', ' · Research/review') : '')), (0, react_1.createElement)('div', null, t('观察：', 'Observed: ') + episode.observed), (0, react_1.createElement)('div', null, t('可能的问题：', 'Possible issue: ') + episode.possibleIssue)))), props.sessionId === null ? null : (0, react_1.createElement)(dsh_client_ui_primitives_1.Button, { type: 'button', onClick: () => setReload(value => value + 1) }, t('重新读取监督记录', 'Reload supervision history')));
}
function RecommendationSettings(props) {
    const t = useDecisionText(props.workflowLocale);
    const [target, setTarget] = (0, react_1.useState)(null);
    const choices = settingsSessionChoices(props.workspaces, null);
    const selected = target !== null && choices.ids.includes(target) ? target : null;
    return (0, react_1.createElement)('section', { 'aria-label': t('会话推荐支持预授权', 'Session recommendation preauthorization'), style: settingsPane }, (0, react_1.createElement)('p', { style: settingsHint }, t('按主会话单独保存，适用于该主会话及其获准子会话。', 'Saved separately for the selected main session and its authorized descendants.')), (0, react_1.createElement)('label', { style: settingsField }, t('目标会话 ', 'Target session '), (0, react_1.createElement)('select', { 'aria-label': t('选择预授权会话', 'Select a session for preauthorization'), value: selected ?? '', style: settingsSelect, onChange: (event) => setTarget(event.target.value || null) }, (0, react_1.createElement)('option', { value: '' }, t('请选择会话', 'Select a session')), ...choices.ids.map(id => (0, react_1.createElement)('option', { key: id, value: id }, id)))), props.unknown || choices.unknown ? diagnostic(t('会话列表暂不完整。', 'The session list is incomplete.')) : null, selected === null ? diagnostic(t('未选择会话，尚未读取预授权。', 'No session selected. Preauthorization has not been loaded.')) : (0, react_1.createElement)(RecommendationSettingsTarget, { t, key: selected, sessionId: selected, observer: props.observe(selected), source: props.recommendationPolicy }));
}
function RecommendationSettingsTarget(props) {
    const { t } = props;
    const { observer, key } = useStableObservation(props.observer);
    const observation = useObservation(observer);
    if (observation.status !== 'ready' || props.sessionId !== observer.sessionId || observation.value.sessionId !== props.sessionId)
        return diagnostic(t('目标会话归属/授权状态未知，暂不可配置。', 'Session ownership or permissions are unknown. Editing is unavailable.'));
    return (0, react_1.createElement)(client_recommendation_policy_js_1.OwnerDecisionPolicyPanel, { t, key, view: observation.value, observer, source: props.source });
}
function DeliveryTarget(props) {
    const { observer, key } = useStableObservation(props.observer);
    const { value, error } = useObservation(observer);
    const identity = value && JSON.stringify([key, summaryReadingIdentity(value), value.policy.configurationRevision, value.policyGrants.revision]);
    if (props.inboxTarget) {
        const t = (zh, en) => props.locale?.resolveText({ zh, en }) ?? zh;
        if (!value && error === null)
            return (0, react_1.createElement)('span', null, t('核实中…', 'Checking…'));
        if (!value || observer.sessionId !== props.sessionId || value.sessionId !== props.sessionId || !value.policy.workspaceVerified
            || value.instance.controlWorkspaceId !== props.inboxTarget.workspaceId || value.caller.kind !== 'user' || value.caller.sessionId !== null)
            return (0, react_1.createElement)('span', null, t('会话归属未核实，请检查工作区或重读。', 'Session ownership unverified. Check the workspace or reload.'));
        if (props.inboxTarget.blocked || !(0, client_delivery_js_1.deliveryEligible)(value, props.sessionId) || value.policy.tools?.record !== true) {
            const reason = value.instance.ownerSessionId !== props.sessionId ? t('不是主会话', 'Not a main session')
                : value.team ? t('Team 模式不接管', 'Team mode is not supported')
                    : props.inboxTarget.blocked ? props.inboxTarget.blocked
                        : !value.policy.collaborationEnabled ? t('协作管理已关闭', 'Collaboration disabled')
                            : value.policy.decisionOnly ? t('仅待你裁决模式', 'Decision-only mode')
                                : t('未允许完整记录', 'Full recording disabled');
            return (0, react_1.createElement)('span', null, t('原生投递', 'Native delivery'), ' · ', reason);
        }
        return (0, react_1.createElement)(client_delivery_js_1.InboxRoute, { ...props, workspaceId: value.instance.controlWorkspaceId, key: identity });
    }
    if (!value || observer.sessionId !== props.sessionId || !(0, client_delivery_js_1.deliveryEligible)(value, props.sessionId)
        || (props.targetWorkspace != null && value.instance.controlWorkspaceId !== props.targetWorkspace)) {
        const message = { zh: '请选择已核实且开启完整协作的普通主会话。', en: 'Select a verified main session with full collaboration outside Team mode.' };
        return diagnostic(props.locale?.resolveText(message) ?? message.zh);
    }
    return (0, react_1.createElement)(client_delivery_js_1.DeliverySettings, { ...props, workspaceId: value.instance.controlWorkspaceId, key: identity });
}
const presetLabels = {
    workflow: ['仅工作流', 'Workflow only'], light: ['轻量协作', 'Light collaboration'],
    full: ['完整协作（推荐）', 'Full collaboration (recommended)'], decisions: ['仅待裁决', 'Decisions only'],
    custom: ['自定义', 'Custom'],
};
function presetLeaves(key) {
    if (key === 'custom')
        return [];
    if (key === 'workflow')
        return [['workspace.enabled', false]];
    if (key === 'decisions')
        return [['workspace.enabled', true], ['workspace.decisionOnly', true]];
    const full = key === 'full';
    return [['workspace.enabled', true], ['workspace.decisionOnly', false],
        ['pendingDecisions.enabled', true], ['ticketProgress.enabled', true], ['display.inputSummary', true],
        ['binding.enabled', full], ['lifecycle.enabled', full], ['windows.enabled', full],
        ...policy_js_1.TOOL_NAMES.map((name) => [toolField(name), full || name === 'record'])];
}
function SettingsPage(props) {
    const text = useDecisionText(props.workflowLocale);
    const settingsId = (0, react_1.useId)();
    const layoutRef = (0, react_1.useRef)(null);
    const [category, setCategory] = (0, react_1.useState)('overview');
    const [subpage, setSubpage] = (0, react_1.useState)({});
    const [preset, choosePreset] = (0, react_1.useState)('custom');
    const [saved, setSaved] = (0, react_1.useState)(null);
    const [draft, setDraft] = (0, react_1.useState)(null);
    const [workspaces, setWorkspaces] = (0, react_1.useState)([]);
    const [navigation, setNavigation] = (0, react_1.useState)('loading');
    const [readingPolicy, setReadingPolicy] = (0, react_1.useState)(true);
    const [cleanup, setCleanup] = (0, react_1.useState)(null);
    const [workspace, setWorkspace] = (0, react_1.useState)(null);
    const [inspection, setInspection] = (0, react_1.useState)(null);
    const [busy, setBusy] = (0, react_1.useState)(false);
    const [message, setMessage] = (0, react_1.useState)(null);
    const [reload, setReload] = (0, react_1.useState)(0);
    (0, react_1.useEffect)(() => {
        if (props.view === 'summary')
            return;
        let active = true;
        setNavigation('loading');
        setReadingPolicy(true);
        setSaved(null);
        setDraft(null);
        setMessage(null);
        choosePreset('custom');
        void props.remote.listWorkspaces().then(list => {
            const rows = decodeWorkspaces(remoteValue(list));
            if (!active)
                return;
            // Use titles already visible to the Client. No Host log reads or session opens.
            const catalog = props.workflowTitles?.();
            const choices = rows.map(row => {
                if (!catalog || !row.verified || !row.sessionIds)
                    return row;
                const sessionTitles = Object.fromEntries(row.sessionIds.flatMap(id => {
                    const item = Object.hasOwn(catalog, id) ? catalog[id] : undefined;
                    const label = item?.displayTitle?.trim() || item?.title?.trim();
                    return label ? [[id, label]] : [];
                }));
                return { ...row, sessionTitles };
            });
            setWorkspaces(choices);
            setWorkspace(rows[0]?.workspaceId ?? null);
            setInspection(null);
            setNavigation('ready');
        }).catch(() => { if (active) {
            setWorkspaces([]);
            setWorkspace(null);
            setInspection(null);
            setNavigation('failed');
        } });
        void props.remote.readPolicy().then(policy => {
            const snapshot = (0, policy_js_1.parsePolicySnapshot)(remoteValue(policy));
            if (!active)
                return;
            setSaved(snapshot);
            setDraft(intentOf(snapshot));
            setMessage(null);
        }).catch(error => { if (active)
            setMessage(text('协作配置不可用：', 'Collaboration settings unavailable: ') + errorText(error)); })
            .finally(() => { if (active)
            setReadingPolicy(false); });
        return () => { active = false; };
    }, [props.remote, props.view, reload]);
    (0, react_1.useEffect)(() => {
        setCleanup(null);
        if (!saved || !(0, policy_js_1.hasDisabledSkillUses)(saved))
            return;
        let active = true;
        void (0, client_loader_js_1.impactOf)(props.remote).then(value => { if (active)
            setCleanup(value); });
        return () => { active = false; };
    }, [saved, props.remote]);
    if (props.view === 'summary')
        return (0, react_1.createElement)('span', null, props.workflowLocale?.resolveText({ zh: '工作流、Skills、模型工具、协作与提醒。', en: 'Workflows, Skills, model tools, collaboration and alerts.' }) ?? '工作流、Skills、模型工具、协作与提醒。');
    const workflowSettings = typeof props.remote.workflows === 'function' ? (0, react_1.createElement)(client_workflows_js_1.WorkflowSettingsPanel, { key: 'workflows', remote: props.remote, workspaces,
        visible: category === 'workflows', deliveryGeneration: props.deliveryGeneration, locale: props.workflowLocale }) : null;
    const loaderSettings = (0, react_1.createElement)(client_loader_js_1.LoaderSettings, { key: 'loader-settings', remote: props.remote, locale: props.workflowLocale, workspaces,
        ui: { Button: dsh_client_ui_primitives_1.Button, Checkbox: dsh_client_ui_primitives_1.Checkbox, group: settingsGroup, hint: settingsHint, actions: settingsActions } });
    const pageStyle = { display: 'grid', gap: '12px', minWidth: 0, width: '100%', maxWidth: '960px', margin: '0 auto', color: 'var(--dsw-alias-label-primary, CanvasText)', fontSize: '14px', lineHeight: 1.6, overflowWrap: 'anywhere' };
    const inboxSettings = (0, react_1.createElement)(client_delivery_settings_js_1.InboxSettingsCard, { key: 'inbox-settings', remote: props.remote, deliveryGeneration: props.deliveryGeneration, locale: props.workflowLocale,
        renderSession: (id, inboxTarget) => (0, react_1.createElement)(DeliveryTarget, { key: id, sessionId: id, inboxTarget, observer: props.observe(id),
            deliveryGeneration: props.deliveryGeneration, remote: props.remote, locale: props.workflowLocale }),
        workspaces, ready: navigation === 'ready', revision: saved?.revision, style: settingsGroup, select: settingsSelect, hint: settingsHint });
    const recommendationSettings = (0, react_1.createElement)(RecommendationSettings, { key: 'recommendation-settings', workflowLocale: props.workflowLocale, workspaces, unknown: navigation !== 'ready', observe: props.observe, recommendationPolicy: props.recommendationPolicy });
    const delivery = saved === null || !(0, client_delivery_js_1.hasDelivery)(props.remote) ? null : {
        key: JSON.stringify(['delivery', workspace]), remote: props.remote, deliveryGeneration: props.deliveryGeneration, workspaceId: workspace,
        verified: workspace === null || workspaces.some(row => row.workspaceId === workspace && row.verified), locale: props.workflowLocale,
    };
    const deliverySettings = delivery && (0, react_1.createElement)(client_delivery_js_1.DeliverySelector, {
        ...delivery, ids: settingsSessionChoices(workspaces.filter(row => row.verified), workspace).ids,
        label: id => {
            const row = workspaces.find(w => w.verified && w.sessionIds?.includes(id));
            const title = row?.sessionTitles && Object.hasOwn(row.sessionTitles, id) ? row.sessionTitles[id] : undefined;
            return [row?.label, title, id].filter(Boolean).join(' · ');
        },
        render: id => (0, react_1.createElement)(DeliveryTarget, { key: id, targetWorkspace: workspace, deliveryGeneration: props.deliveryGeneration, sessionId: id, observer: props.observe(id), remote: props.remote, locale: props.workflowLocale })
    });
    const categoryNames = Object.keys(client_settings_navigation_js_1.categories);
    const localized = ([zh, en]) => text(zh, en);
    const title = (key) => localized(client_settings_navigation_js_1.categories[key].title);
    const panelId = (key) => `${settingsId}-${key}`;
    const ordinary = client_settings_navigation_js_1.categories[category].scope === 'policy' && subpage[category] !== 'alerts' && subpage[category] !== 'authorization';
    // Hiding a page is not a reload. Keep each editor (including its original revision) mounted.
    const sections = (key, pages) => {
        const active = pages.find(([id, label]) => label && id === subpage[key])?.[0] ?? pages[0][0];
        const idFor = (id) => panelId(key) + '-' + id;
        return (0, react_1.createElement)('div', { style: settingsStack }, (0, react_1.createElement)('div', { 'data-settings-sections': '', role: 'group', 'aria-label': title(key), onKeyDown: client_settings_navigation_js_1.moveInNavigation }, pages.map(([id, label]) => label && (0, react_1.createElement)('button', { key: id, type: 'button', 'data-settings-view': id,
            'aria-pressed': active === id, 'aria-controls': idFor(id), onClick: () => setSubpage(old => ({ ...old, [key]: id })) }, label))), pages.map(([id, , body]) => (0, react_1.createElement)('div', { key: id, id: idFor(id), hidden: active !== id, style: settingsStack }, body)));
    };
    const openCategory = (next) => {
        setCategory(next);
        // Switching from a long page must not land halfway down the next editor.
        const layout = layoutRef.current;
        if (layout && layout.getBoundingClientRect().top < 0)
            layout.scrollIntoView({ block: 'start' });
    };
    const unavailable = diagnostic(text('请核实工作区与访问权限后重新读取配置。', 'Verify workspace access and reload settings.'));
    // Keep independent editors mounted (with their own revisions and targets). Only the
    // active category gets a shared scope picker, directly before the fields it affects.
    const layout = (scopeBar, panels, saveBar, edits = 0) => {
        const content = { ...panels, workflows: workflowSettings ?? unavailable, inbox: inboxSettings };
        const page = (key) => {
            const scope = key === category && (ordinary || client_settings_navigation_js_1.categories[key].scope === 'filter') ? scopeBar : null;
            const editor = (0, react_1.createElement)(react_1.Fragment, null, key === 'skills' && loaderSettings, scope, content[key]);
            if (key === 'decisions')
                return sections(key, [
                    ['interaction', text('交互偏好', 'Interaction'), editor],
                    ['authorization', text('推荐支持预授权', 'Recommendation preauthorization'), recommendationSettings],
                ]);
            if (key === 'display')
                return sections(key, [
                    ['placements', text('界面显示', 'Interface'), editor],
                    ['alerts', text('本浏览器提醒', 'Browser alerts'), (0, react_1.createElement)(client_notifications_js_1.BrowserNotificationPreferencesPanel, { text })],
                ]);
            return editor;
        };
        return (0, react_1.createElement)('section', { 'data-workflows-settings': '', 'aria-label': text('插件配置', 'Plugin settings'), style: pageStyle }, (0, react_1.createElement)('style', null, client_settings_navigation_js_1.settingsStyles), (0, react_1.createElement)('header', { 'data-settings-heading': '' }, (0, react_1.createElement)('h2', { style: { margin: 0, fontSize: '22px', fontWeight: 650 } }, text('Workflows 设置', 'Workflows settings')), !ordinary && edits > 0 && (0, react_1.createElement)('button', { type: 'button', 'data-settings-draft': '', 'aria-label': text('普通策略草稿', 'Ordinary policy draft'),
            onClick: () => {
                openCategory('overview');
                const overview = layoutRef.current?.querySelector('[data-settings-category=overview]');
                overview?.focus();
                if (overview && overview.ownerDocument.activeElement !== overview)
                    layoutRef.current?.querySelector('[data-settings-picker]')?.focus();
            } }, text(`普通策略 · ${edits} 项未保存 · 返回概览`, `Policy · ${edits} unsaved · Back to overview`))), (0, react_1.createElement)('section', { 'aria-label': text('工作区协作管理', 'Workspace collaboration'), style: settingsStack }, (0, react_1.createElement)('div', { ref: layoutRef, 'data-settings-layout': '' }, (0, react_1.createElement)(client_settings_navigation_js_1.SettingsNavigation, { active: category, choose: openCategory, panelId, t: text }), (0, react_1.createElement)('div', { style: settingsStack }, categoryNames.map(key => (0, react_1.createElement)('section', { key, id: panelId(key), 'aria-labelledby': panelId(key) + '-title', hidden: key !== category, 'data-settings-panel': key, style: settingsStack }, (0, react_1.createElement)('header', null, (0, react_1.createElement)('h3', { id: panelId(key) + '-title', style: { margin: 0, fontSize: '18px', fontWeight: 650 } }, title(key)), client_settings_navigation_js_1.categoryHints[key] && (0, react_1.createElement)('p', { style: { ...settingsHint, margin: '2px 0 0' } }, localized(client_settings_navigation_js_1.categoryHints[key]))), page(key))), saveBar && (0, react_1.createElement)('div', { hidden: !ordinary }, saveBar)))));
    };
    if (saved === null || draft === null)
        return layout((0, react_1.createElement)('section', { style: settingsCard }, diagnostic(typeof message === 'string' ? message : text('读取已保存的协作配置…', 'Reading settings…')), (0, react_1.createElement)(dsh_client_ui_primitives_1.Button, { type: 'button', onClick: () => setReload(value => value + 1) }, text('重新读取协作配置', 'Reload settings'))), {});
    const selected = workspaces.find(row => row.workspaceId === workspace);
    const sessionChoices = settingsSessionChoices(workspaces, workspace);
    const selectedInspection = inspection !== null && sessionChoices.ids.includes(inspection) ? inspection : null;
    const verified = workspace === null || selected?.verified === true;
    const scope = workspace ?? 'global-preview';
    const savedIntent = intentOf(saved);
    const protectedDraft = (0, policy_js_1.protectSkillsTransition)(savedIntent, draft);
    const preview = (0, policy_js_1.resolvePolicy)({ ...protectedDraft, workspaceOverrides: workspace === null ? {} : protectedDraft.workspaceOverrides, revision: saved.revision }, scope, verified);
    const committed = (0, policy_js_1.resolvePolicy)({ ...saved, workspaceOverrides: workspace === null ? {} : saved.workspaceOverrides }, scope, verified);
    const skillsReopening = preview.skillsEnabled && !committed.skillsEnabled;
    const impact = policyDraftImpact(saved, draft, workspace, verified);
    const changes = preview.decisionOnly ? impact.changes.filter(({ field }) => !FULL_MODE_FIELDS.some(key => key === field)) : impact.changes;
    const hiddenChanges = preview.decisionOnly && FULL_MODE_FIELDS.some(field => ownLeaf(draft, workspace, field) !== ownLeaf(savedIntent, workspace, field));
    // Never allow a temporary global fallback to receive a workspace's edits.
    const scopeReady = !readingPolicy && (navigation === 'ready' || navigation === 'global-only');
    const hideSupervision = preview.decisionOnly || !scopeReady;
    const update = (changes) => {
        try {
            setDraft(setPolicyLeaves(draft, workspace, changes));
            choosePreset('custom');
            setMessage(null);
        }
        catch (error) {
            setMessage(text('配置值无效：', 'Invalid setting: ') + errorText(error));
        }
    };
    const change = (field, value) => update([[field, value]]);
    const save = async () => {
        setBusy(true);
        setMessage(null);
        try {
            const snapshot = await savePolicyDraft(props.remote, protectedDraft, saved.revision);
            setSaved(snapshot);
            setDraft(intentOf(snapshot));
            choosePreset('custom');
            props.refreshAll();
            const receipt = text('已保存配置（修订 ' + snapshot.revision + '）。', 'Policy saved (revision ' + snapshot.revision + ').');
            setMessage({ receipt });
        }
        catch (error) {
            setMessage(text('保存结果未确认：' + errorText(error) + '。草稿已保留，请重新读取配置后再编辑。', 'Save not confirmed: ' + errorText(error) + '. Draft retained. Reload settings before editing again.'));
        }
        finally {
            setBusy(false);
        }
    };
    const cleanupStatus = !(0, policy_js_1.hasDisabledSkillUses)(saved) ? null
        : cleanup?.revision !== saved.revision ? text('未确认用途清退。请重新读取配置。', 'Cleanup unverified. Reload settings.')
            : cleanup.cleanup === 'confirmed' ? text('已确认禁用范围内的用途清退。下次组装撤文。', 'Uses in disabled scopes cleared. Bodies will be withdrawn at next assembly.')
                : cleanup.cleanup === 'pending' ? text('禁用范围内仍有未清退的用途，未确认前不能重开。', 'Outstanding uses in disabled scopes. Cannot reopen until cleared.')
                    : text('未确认用途清退。重开前将复核，请检查存储状态。', 'Cleanup unverified. Check storage before reopening.');
    const globalScope = workspace === null;
    const inheritLabel = globalScope ? text('使用默认', 'Use default') : text('继承全局', 'Inherit global');
    const scopeLabel = text('配置编辑范围', 'Settings scope');
    const scopeTitle = (0, client_settings_navigation_js_1.workspaceTitles)(workspaces);
    const currentTitle = selected ? scopeTitle(selected) : text('全局默认', 'Global defaults');
    const scopeWord = globalScope ? text('所有工作区默认', 'Default ') : text('本工作区', 'Workspace ');
    const selectBoolean = (field) => (event) => {
        const value = event.target.value;
        change(field, value === 'inherit' ? undefined : value === 'on');
    };
    const booleanField = (field, label, effective) => {
        const explicit = ownLeaf(draft, workspace, field);
        return (0, react_1.createElement)('label', { key: field, style: { ...settingsField, justifyContent: 'space-between' } }, (0, react_1.createElement)('span', { style: { flex: '1 1 170px', fontWeight: 550 } }, label), (0, react_1.createElement)('select', { style: settingsSelect, 'aria-label': label, value: explicit === undefined ? 'inherit' : explicit ? 'on' : 'off', disabled: busy,
            onChange: selectBoolean(field) }, (0, react_1.createElement)('option', { value: 'inherit' }, inheritLabel), (0, react_1.createElement)('option', { value: 'on' }, text('启用', 'Enabled')), (0, react_1.createElement)('option', { value: 'off' }, text('禁用', 'Disabled'))), (0, react_1.createElement)('small', { style: { ...settingsCaption, flexBasis: '100%' } }, effective + ' · ' + (0, client_settings_navigation_js_1.settingLabel)(text, SOURCE_LABELS[preview.sources[field]])));
    };
    const gateField = (field, label, open, effectiveText, disabled = false) => {
        const explicit = ownLeaf(protectedDraft, workspace, field);
        return (0, react_1.createElement)('div', { key: field, style: { ...settingsField, padding: '8px 0', borderBottom: 0 } }, (0, react_1.createElement)('span', { style: { fontWeight: 600, flex: '1 1 134px' } }, label), (0, react_1.createElement)('select', { style: settingsSelect, 'aria-label': label, value: explicit === undefined ? 'inherit' : explicit ? 'on' : 'off', disabled: busy || disabled,
            onChange: selectBoolean(field) }, (0, react_1.createElement)('option', { value: 'inherit' }, inheritLabel), (0, react_1.createElement)('option', { value: 'on' }, field === 'workspace.decisionOnly' ? text('仅待你裁决', 'Decisions only') : text('启用', 'Enabled')), (0, react_1.createElement)('option', { value: 'off' }, field === 'workspace.decisionOnly' ? text('完整协作', 'Full collaboration') : text('禁用', 'Disabled'))), (0, react_1.createElement)('small', { style: { ...settingsCaption, flexBasis: '100%' } }, settingsState(effectiveText, open ? 'accent' : 'muted'), ' · ' + (0, client_settings_navigation_js_1.settingLabel)(text, SOURCE_LABELS[preview.sources[field]])));
    };
    const persistentField = 'skills.persistentUse';
    const persistentLabel = text('允许持久化加载', 'Allow persistent loading');
    const useOn = text('开', 'On'), useOff = text('关', 'Off');
    const explicitUse = ownLeaf(draft, workspace, persistentField);
    const useStatus = (policy) => {
        const source = policy.sources[persistentField];
        const origin = text(SOURCE_LABELS[source], { workspace: 'workspace', global: 'global', 'safe-initial': 'initial' }[source]);
        const block = policy.persistentUse.reason;
        const status = block === 'workspace-unverified' ? text('工作区未核验', 'Unverified workspace')
            : block === 'skills-disabled' ? text('插件已停用', 'Plugin disabled')
                : block === 'persistent-use-disabled' ? text('禁止持久化', 'Persistence disabled')
                    : text('策略允许，仍需核权', 'Allowed by policy; authorization required');
        return [policy.persistentUse.requested ? useOn : useOff, origin, status].join(' · ');
    };
    const savedUse = useStatus(committed), previewUse = useStatus(preview);
    const persistentSetting = (0, react_1.createElement)('section', { 'data-settings-segment': '' }, (0, react_1.createElement)('h4', null, text('持久化加载', 'Persistent loading')), (0, react_1.createElement)('label', { style: { ...settingsField, justifyContent: 'space-between' } }, (0, react_1.createElement)('strong', null, persistentLabel), (0, react_1.createElement)('select', { style: settingsSelect, 'aria-label': persistentLabel, disabled: busy || !verified,
        value: explicitUse === undefined ? 'inherit' : explicitUse ? 'on' : 'off',
        onChange: selectBoolean(persistentField) }, (0, react_1.createElement)('option', { value: 'inherit' }, text(inheritLabel, globalScope ? 'Use default' : 'Inherit')), (0, react_1.createElement)('option', { value: 'on' }, useOn), (0, react_1.createElement)('option', { value: 'off' }, useOff))), (0, react_1.createElement)('p', { style: settingsCaption }, text('已保存策略：', 'Saved policy: '), savedUse, savedUse !== previewUse ? text('；保存后：', '; after saving: ') + previewUse : null), cleanupStatus ? (0, react_1.createElement)('p', { style: settingsCaption }, text(`已保存修订 ${saved.revision}：`, `Saved revision ${saved.revision}: `), cleanupStatus) : null, (0, react_1.createElement)('p', { style: settingsHint }, text('禁止后停止提供持续正文，原用途失效；普通读取与个人提醒不受此项影响。', 'Turning this off invalidates uses and withdraws persistent bodies. Ordinary reads and personal reminders are unchanged.')));
    const recoverySelect = (key, label, options) => {
        const field = `recovery.${key}`;
        const labels = recoveryLabels(text);
        return (0, react_1.createElement)('label', { key, style: { ...settingsField, justifyContent: 'space-between' } }, label, (0, react_1.createElement)('select', { style: settingsSelect, 'aria-label': label, disabled: busy || !verified, value: ownLeaf(draft, workspace, field) ?? 'inherit',
            onChange: (event) => change(field, event.target.value === 'inherit' ? undefined : event.target.value) }, (0, react_1.createElement)('option', { value: 'inherit' }, text(inheritLabel, globalScope ? 'Use default' : 'Inherit global')), options.map(value => (0, react_1.createElement)('option', { key: value, value }, labels[value]))));
    };
    const smart = preview.recovery.mode === 'smart';
    const savedRecovery = recoverySummary(committed, text), nextRecovery = recoverySummary(preview, text);
    const recoverySetting = (0, react_1.createElement)('section', { 'data-settings-segment': '', 'aria-label': text('Skill 上下文回收', 'Skill context cleanup') }, (0, react_1.createElement)('h4', null, text('上下文回收', 'Context cleanup')), (0, react_1.createElement)('p', { style: settingsHint }, text('结束后立即停用，不再自动补回。已发送的文字可能暂留在历史中。撤权和来源失效始终立即处理。', 'Ended Skills stop applying immediately and are not restored automatically. Sent text may remain in history. Revocation and invalid sources take effect immediately.')), (0, react_1.createElement)('div', { style: settingsGrid }, recoverySelect('mode', text('回收模式', 'Cleanup mode'), ['smart', 'compression']), smart ? recoverySelect('preference', text('回收偏好', 'Cleanup preference'), ['cache', 'balanced', 'space']) : null), (0, react_1.createElement)('p', { style: settingsCaption }, text('已保存：', 'Saved: '), savedRecovery, savedRecovery === nextRecovery ? null : text('；保存后：', '; after saving: ') + nextRecovery), (0, react_1.createElement)('p', { style: settingsHint }, smart
        ? text('预计节省足够费用才合并清理，可能影响缓存。保缓存要求更高收益，腾空间会更早考虑大块内容。拿不准就等压缩。', 'Clean up together only when expected savings justify a possible cache miss. Preserving cache requires greater savings; freeing space considers large blocks earlier. When unsure, wait for compaction.')
        : text('等 DSH 成功压缩后再清理。更少干扰缓存，但保留内容会占用窗口，可能更早触发压缩。', 'Wait for successful DSH compaction. This protects the cache, but retained text takes up space and may trigger compaction sooner.')), !preview.persistentUse.allowed ? diagnostic(text('当前不能持久化加载。更改回收设置不会开启它。', 'Persistent loading is unavailable. Changing cleanup settings will not enable it.'))
        : !preview.decisionOnly ? (0, react_1.createElement)('small', { style: settingsCaption }, text('在「数据与历史」选择会话，可查看最近一次回收判断。', 'Select a session under Data & history to see the last cleanup decision.')) : null);
    const stateOf = (p) => settingsState(!verified ? text('工作区未核验', 'Workspace unverified')
        : !p.skillsEnabled ? text('插件已停用', 'Plugin disabled')
            : !p.collaborationEnabled ? text('插件已启用，协作关闭', 'Plugin enabled, collaboration off')
                : p.decisionOnly ? text('已启用待你裁决', 'Decisions only active') : text('已启用完整协作', 'Full collaboration active'), p.collaborationEnabled ? 'accent' : 'muted');
    const gatePanel = (0, react_1.createElement)('section', { 'aria-label': text('范围与总闸', 'Scope and switches'), 'data-settings-scope': '' }, (0, react_1.createElement)('label', { style: { display: 'flex', flexWrap: 'wrap', gap: '6px 12px', alignItems: 'center', fontWeight: 600 } }, scopeLabel, (0, react_1.createElement)('select', { 'aria-label': scopeLabel, value: workspace ?? '', disabled: busy, style: settingsSelect, onChange: (event) => { choosePreset('custom'); setWorkspace(event.target.value || null); setInspection(null); } }, ...workspaces.map(row => (0, react_1.createElement)('option', { key: row.workspaceId, value: row.workspaceId }, scopeTitle(row) + (row.verified ? '' : text('（未核验）', ' (unverified)')))), (0, react_1.createElement)('option', { value: '' }, text('全局默认', 'Global defaults')))), ordinary && (0, react_1.createElement)('span', { 'aria-label': text('生效状态', 'Effective status'), role: 'status', style: { fontSize: '13px' } }, text('已保存：', 'Saved: '), stateOf(committed), impact.changes.length > 0 && text(' · 保存后：', ' · After saving: '), impact.changes.length > 0 && stateOf(preview)));
    const contextTitle = text('Agent 上下文', 'Agent context');
    const injectT = (0, react_1.createElement)('section', { 'aria-label': contextTitle, 'data-settings-segment': '' }, (0, react_1.createElement)('h4', { style: { margin: '0 0 8px', fontSize: '15px' } }, contextTitle), globalScope ? (0, react_1.createElement)('p', { style: settingsHint }, text('T 占位摘要默认关闭。选择具体工作区后，可单独设置是否自动注入。', 'T occupancy summaries are off by default. Select a workspace to enable automatic injection.')) :
        (0, react_1.createElement)('div', null, (0, react_1.createElement)(dsh_client_ui_primitives_1.Checkbox, { label: (0, client_settings_navigation_js_1.settingLabel)(text, POLICY_FIELD_LABELS['windows.injectT']), checked: preview.windows.injectT,
            disabled: busy || !verified, onChange: (checked) => change('windows.injectT', checked) }), (0, react_1.createElement)('p', { style: settingsCaption }, currentTitle, ' · ', verified ? text('已保存：', 'Saved: ') + (committed.windows.injectT ? useOn : useOff)
            + policySourceText(committed.sources['windows.injectT'], text) + (preview.windows.injectT !== committed.windows.injectT
            ? text(' · 保存后：', ' · After saving: ') + (preview.windows.injectT ? useOn : useOff) : '') : text('工作区未核验', 'Workspace unverified')), (0, react_1.createElement)('p', { style: settingsHint }, text('默认关闭。仅在协作生效时向有权 Agent 自动提供摘要，不改变 T 占位、窗口限制、S、面板或主动查询。', 'Off by default. Only authorized Agents with active collaboration can receive the summary. T occupancy, window limits, S, panels and manual queries are unaffected.')), preview.windows.injectT && (0, react_1.createElement)('p', { style: { ...settingsHint, color: settingsWarning } }, text('来源：占位取自交付文档映射，未映射时取自宿主窗口快照；上限来自宿主配置。摘要非权威、非实时，可能滞后。派工前请核对 lead 的最新交付记录和同版检查结果。', 'Source: delivery document mapping or, without a mapping, the host window snapshot. The host sets the limits. This summary is advisory, not real-time, and may lag. Before dispatch, verify the lead’s latest delivery record and the checks for that revision.'))));
    const featureField = (name) => booleanField((name + '.enabled'), (0, client_settings_navigation_js_1.settingLabel)(text, FEATURE_LABELS[name]), policyFeatureText(preview.features[name], text));
    const interactionField = 'pendingDecisions.interactionMode';
    const interactionMode = preview.pendingDecisions.interactionMode;
    // No public Select export on the supported baseline: use native semantic HTML.
    const interaction = (0, react_1.createElement)('label', { style: settingsField }, (0, react_1.createElement)('span', { style: { fontWeight: 600, flex: '1 1 170px' } }, text('裁决交互偏好', 'Decision interaction')), (0, react_1.createElement)('select', { style: settingsSelect, 'aria-label': text('裁决交互偏好', 'Decision interaction'), value: ownLeaf(draft, workspace, interactionField) ?? '__unset__', disabled: busy,
        onChange: (event) => change(interactionField, event.target.value === '__unset__' ? undefined : event.target.value) }, (0, react_1.createElement)('option', { value: '__unset__' }, inheritLabel), (0, react_1.createElement)('option', { value: 'native-question' }, text('原生提问优先', 'Prefer native questions')), (0, react_1.createElement)('option', { value: 'async-decision' }, text('异步裁决优先', 'Prefer async decisions'))), (0, react_1.createElement)('small', { style: { flexBasis: '100%', color: settingsSecondary, fontSize: '12px' } }, text('草稿有效值：', 'Draft value: ') + policyImpactText(interactionMode, interactionField, text) + text(' · 来源：', ' · Source: ') + (0, client_settings_navigation_js_1.settingLabel)(text, SOURCE_LABELS[preview.sources[interactionField]]) + ' · ' + policyFeatureText(preview.features.pendingDecisions, text)));
    const saveLabel = busy ? text('正在保存…', 'Saving…') : saved.extensionEnabled !== draft.extensionEnabled ? draft.extensionEnabled ? text('保存并启用协作管理', 'Save and enable collaboration') : text('保存并关闭协作管理', 'Save and disable collaboration') : text('保存并应用配置', 'Save and apply settings');
    const previewLabel = text('保存前预览', 'Save preview');
    const impactLine = (row) => {
        const field = POLICY_FIELD_LABELS[row.field];
        const label = field?.startsWith('模型工具 · ') ? text('模型工具 · ', 'Model tools · ') + (0, client_settings_navigation_js_1.settingLabel)(text, field.slice('模型工具 · '.length))
            : field ? (0, client_settings_navigation_js_1.settingLabel)(text, field) : text('未知配置项', 'Unknown field');
        return label + text('：', ': ') + policyImpactText(row.before, row.field, text) + ' → ' + policyImpactText(row.after, row.field, text);
    };
    const candidate = preset === 'custom' ? null : setPolicyLeaves(draft, workspace, presetLeaves(preset));
    const delta = candidate ? policyDraftImpact({ ...protectedDraft, revision: saved.revision }, (0, policy_js_1.protectSkillsTransition)(savedIntent, candidate), workspace, verified).changes : [];
    const presets = (0, react_1.createElement)('section', { 'data-settings-segment': '' }, (0, react_1.createElement)('h4', null, text('普通策略预设', 'Ordinary policy presets')), (0, react_1.createElement)('p', { style: settingsHint }, text('预设不改工作流绑定、插件和全局总闸。工具选择不是授权，不会确认交付、接管或推荐。自定义保留当前草稿。', 'Presets keep workflow bindings, plugin and global switches. Tools do not grant delivery, takeover or recommendation rights. Custom keeps your draft.')), (0, react_1.createElement)('div', { style: settingsActions }, Object.keys(presetLabels).map(key => (0, react_1.createElement)('button', { type: 'button', key, 'data-settings-preset': key, 'aria-pressed': preset === key, disabled: busy || !verified,
        onClick: () => choosePreset(key) }, text(presetLabels[key][0], presetLabels[key][1])))), candidate && (0, react_1.createElement)('div', { 'data-settings-diff': '', 'aria-label': text('预设差异', 'Preset changes'), 'aria-live': 'polite' }, (0, react_1.createElement)('p', null, (0, react_1.createElement)('strong', null, text('相对当前草稿 · ', 'Compared with draft · ')), globalScope ? text('影响继承这些默认值的工作区', 'Affects workspaces inheriting these defaults') : currentTitle), preset === 'full' ? diagnostic(text('开放完整工具选择。窗口仍需在协作与资源中设置 T/S 上限。', 'Selects all tools. Set T/S limits under Collaboration & resources to use windows.')) : null, delta.length ? (0, react_1.createElement)('ul', { style: { ...settingsHint, paddingInlineStart: 20 } }, delta.map(row => (0, react_1.createElement)('li', { key: row.field }, impactLine(row))))
        : diagnostic(text('与当前草稿一致。', 'Matches current draft.')), (0, react_1.createElement)('button', { type: 'button', 'data-settings-apply': '', disabled: busy || !verified || !delta.length || !preview.skillsEnabled || skillsReopening,
        onClick: () => { setDraft(candidate); setMessage(null); choosePreset('custom'); } }, text('确认加入草稿', 'Apply to draft'))), !globalScope && (0, react_1.createElement)('div', { style: { ...settingsActions, alignItems: 'center' } }, (0, react_1.createElement)(dsh_client_ui_primitives_1.Button, { type: 'button', size: 'sm', disabled: busy || !verified || !Object.hasOwn(draft.workspaceOverrides, workspace),
        onClick: () => update(Object.keys(preview.sources).map(field => [field, undefined])) }, text('恢复本工作区全部普通策略继承', 'Inherit all ordinary workspace settings')), ownLeaf(draft, workspace, 'windows.injectT') !== undefined && (0, react_1.createElement)('small', { style: settingsCaption }, text('同时将此工作区的 T 摘要恢复为关闭。', 'This also resets T summaries to off for this workspace.'))));
    const featureCount = policy_js_1.FEATURE_NAMES.filter(name => preview.features[name].requested).length;
    const displayCount = policy_js_1.DISPLAY_NAMES.filter(name => preview.display[name]).length;
    const fields = Object.keys(preview.sources);
    const scopes = new Set([null, ...Object.keys(savedIntent.workspaceOverrides), ...Object.keys(protectedDraft.workspaceOverrides)]);
    const changedScopes = Array.from(scopes, id => ({ id, count: fields.filter(field => ownLeaf(savedIntent, id, field) !== ownLeaf(protectedDraft, id, field)).length })).filter(row => row.count);
    const otherScopes = changedScopes.filter(row => row.id !== workspace);
    const total = changedScopes.reduce((n, row) => n + row.count, Number(saved.extensionEnabled !== draft.extensionEnabled));
    const dirty = total > 0;
    if (!scopeReady)
        return layout((0, react_1.createElement)('section', { 'aria-label': text('工作区协作管理', 'Workspace collaboration'), style: settingsGroup }, navigation === 'failed' ? diagnostic(text('无法读取工作区列表。请重试，或明确选择只编辑全局默认。', 'Cannot read workspaces. Retry or explicitly choose global defaults only.')) : diagnostic(text('正在读取工作区和配置…', 'Reading workspaces and settings…')), (0, react_1.createElement)('div', { style: settingsActions }, (0, react_1.createElement)(dsh_client_ui_primitives_1.Button, { type: 'button', onClick: () => setReload(value => value + 1) }, text('重新读取协作配置', 'Reload settings')), navigation === 'failed' ? (0, react_1.createElement)(dsh_client_ui_primitives_1.Button, { type: 'button', onClick: () => setNavigation('global-only') }, text('只编辑全局默认', 'Edit global defaults only')) : null)), {});
    const paused = diagnostic(text('仅待你裁决模式下暂停。请在协作与资源切回完整协作。', 'Paused in decisions-only mode. Switch to full collaboration under Collaboration & resources.'));
    const features = () => (0, react_1.createElement)('section', { 'aria-label': text('功能与上限', 'Features & limits'), style: settingsStack }, injectT, (0, react_1.createElement)('div', { style: { ...settingsGrid, paddingBottom: '16px' } }, (0, react_1.createElement)('fieldset', { disabled: busy, style: settingsGroup }, (0, react_1.createElement)('legend', { style: settingsLegend }, text('协作功能', 'Collaboration features')), (0, react_1.createElement)('p', { style: settingsHint }, text(`已选 ${featureCount} / ${policy_js_1.FEATURE_NAMES.length} 项功能。不会自动勾选对应的模型工具。`, `Selected ${featureCount} / ${policy_js_1.FEATURE_NAMES.length} features. Model tools are configured separately.`)), policy_js_1.FEATURE_NAMES.map(featureField)), (0, react_1.createElement)('fieldset', { disabled: busy, style: settingsGroup }, (0, react_1.createElement)('legend', { style: settingsLegend }, text('参考上限', 'Reference limits')), (0, react_1.createElement)('p', { style: settingsHint }, text('留空继承。调整上限不会中止正在运行的子代理。', 'Leave blank to inherit. Changing limits will not terminate running agents.')), ['ticketWindowSize', 'runningSubagentLimit'].map(name => {
        const field = ('windows.' + name);
        return (0, react_1.createElement)('label', { key: name, style: settingsField }, (0, react_1.createElement)('span', { style: { flex: '1 1 200px', fontWeight: 550, color: settingsAccent } }, (0, client_settings_navigation_js_1.settingLabel)(text, CAPACITY_LABELS[name])), (0, react_1.createElement)(dsh_client_ui_primitives_1.Input, { 'aria-label': (0, client_settings_navigation_js_1.settingLabel)(text, CAPACITY_LABELS[name]), type: 'number', min: 1, step: 1, style: { width: '100px', maxWidth: '100%' }, value: String(ownLeaf(draft, workspace, field) ?? ''),
            onChange: (event) => change(field, event.target.value === '' ? undefined : Number(event.target.value)) }), (0, react_1.createElement)('small', { style: { flexBasis: '100%', color: settingsSecondary, fontSize: '12px' } }, text('草稿有效值：', 'Draft value: ') + (preview.windows[name] ?? text('未配置', 'Not set')) + text(' · 来源：', ' · Source: ') + (0, client_settings_navigation_js_1.settingLabel)(text, SOURCE_LABELS[preview.sources[field]])));
    }))));
    return layout(gatePanel, {
        overview: (0, react_1.createElement)('div', { style: settingsStack }, (0, react_1.createElement)('section', { 'data-settings-segment': '' }, (0, react_1.createElement)('h4', null, text('插件与协作开关', 'Plugin and collaboration switches')), gateField('skills.enabled', scopeWord + text('插件总开关', 'plugin switch'), preview.skillsEnabled, preview.skillsEnabled ? text('启用', 'Enabled') : text('禁用', 'Disabled')), (0, react_1.createElement)('div', { style: { minWidth: 0, padding: '8px 0' } }, (0, react_1.createElement)(dsh_client_ui_primitives_1.Checkbox, { label: text('协作管理总闸（全局）', 'Global collaboration switch'), checked: draft.extensionEnabled, disabled: busy, onChange: (checked) => { setDraft({ ...draft, extensionEnabled: checked }); setMessage(null); } }), (0, react_1.createElement)('p', { style: { ...settingsCaption, margin: '6px 0 0' } }, text('影响所有工作区，不影响插件总开关。只关闭 Skills，请在工作区绑定中选择关闭，不影响协作。', 'Affects all workspaces, not the plugin switch. To stop only Skills, turn off the workflow binding.'))), gateField('workspace.enabled', scopeWord + text('协作管理', 'collaboration'), preview.collaborationEnabled, preview.collaborationEnabled ? text('已生效', 'Active') : preview.workspaceEnabled ? text('已启用，暂未生效', 'Enabled, currently inactive') : text('未生效', 'Inactive'), !preview.skillsEnabled || skillsReopening), (0, react_1.createElement)('div', { style: { ...settingsHint, borderTop: settingsBorder, paddingTop: '10px', margin: 0 } }, preview.decisionOnly ? text('仅待你裁决：协作开启后，仅向主会话提供裁决工具。其他协作功能暂停，原配置保留。', 'With collaboration on, only the main session gets decision tools. Other collaboration features pause without losing settings.') : text('完整协作可分别选择模型工具、功能与显示位置。如只需处理裁决，可切换为「仅待你裁决」。', 'Choose tools, features and display independently, or choose Decisions only in Collaboration & resources.'), skillsReopening ? diagnostic(text('请先保存以重新开启插件；之后可单独开启协作管理。', 'Save to reopen the plugin first, then enable collaboration separately.')) : !preview.skillsEnabled ? diagnostic(text('插件已停用，Skills 和协作均不会生效。', 'Plugin off. Enable it first to use Skills and collaboration.')) : !verified ? diagnostic(text('工作区未核验；协作不会生效。', 'Unverified workspace. Verify it before enabling collaboration.')) : !draft.extensionEnabled ? diagnostic(text('全局总闸已关闭。可先配置，开启总闸和工作区协作后才生效。', 'Global switch off. Settings take effect only after enabling both global and workspace collaboration.')) : null)), presets),
        skills: (0, react_1.createElement)('div', { style: settingsStack }, persistentSetting, recoverySetting),
        collaboration: (0, react_1.createElement)('div', { style: settingsStack }, gateField('workspace.decisionOnly', text('协作管理模式', 'Collaboration mode'), preview.decisionOnly, preview.decisionOnly ? text('仅待你裁决', 'Decisions only') : text('完整协作', 'Full collaboration')), preview.decisionOnly ? paused : sections('collaboration', [
            ['features', text('功能与上限', 'Features & limits'), features()],
            ['tools', text('模型工具', 'Model tools'), (0, react_1.createElement)(ModelToolsSettings, { text, preview, draft, workspace, busy, update })],
        ])),
        decisions: (0, react_1.createElement)('section', { style: settingsGroup }, interaction, (0, react_1.createElement)('p', { style: settingsHint }, text('原生提问优先等待回复。异步裁决可在右栏或会话中答复，不需要等待该答复的工作可继续。', 'Native questions wait for a reply. Answer async decisions in chat or the sidebar while independent work continues.'))),
        display: (0, react_1.createElement)('section', { 'aria-label': text('界面显示', 'Display') }, (0, react_1.createElement)('fieldset', { disabled: busy, style: { ...settingsGroup, border: 0, padding: '0 0 12px' } }, (0, react_1.createElement)('legend', { style: settingsLegend }, text('界面显示位置', 'Interface placements')), (0, react_1.createElement)('p', { style: settingsHint }, text(`已选 ${displayCount} / ${policy_js_1.DISPLAY_NAMES.length} 个位置。隐藏入口不关闭功能，不删除已有记录。`, `${displayCount} / ${policy_js_1.DISPLAY_NAMES.length} placements selected. Hiding a view keeps features and records intact.`)), (0, react_1.createElement)('div', { style: { ...settingsGrid, gap: '0 24px' } }, policy_js_1.DISPLAY_NAMES.map(name => booleanField(('display.' + name), (0, client_settings_navigation_js_1.settingLabel)(text, DISPLAY_LABELS[name]), preview.display[name] ? text('显示', 'Shown') : text('隐藏', 'Hidden')))))),
        delivery: (0, react_1.createElement)('div', { style: settingsStack }, sections('delivery', [
            ['policy', text('交付策略', 'Delivery policy'), delivery ? (0, react_1.createElement)(client_delivery_js_1.DeliveryPolicySettings, delivery) : unavailable],
            ['grants', text('会话授权', 'Session grants'), deliverySettings ?? unavailable],
            ['supervision', hideSupervision ? null : text('交付监督', 'Delivery supervision'),
                (0, react_1.createElement)(SupervisionSettingsPanel, { text, remote: props.remote, workspace, hidden: hideSupervision, workspaceTitle: id => {
                        const row = workspaces.find(item => item.workspaceId === id && item.verified);
                        return row ? scopeTitle(row) : id;
                    } })],
        ]), hideSupervision ? paused : null),
        history: preview.decisionOnly ? paused :
            (0, react_1.createElement)('section', { 'aria-label': text('会话状态查看', 'Session status'), style: settingsStack }, (0, react_1.createElement)('label', { style: settingsField }, text('选择会话', 'Session'), (0, react_1.createElement)('select', { 'aria-label': text('选择查看会话', 'Session to inspect'), value: selectedInspection ?? '', style: settingsSelect, onChange: (event) => setInspection(event.target.value || null) }, (0, react_1.createElement)('option', { value: '' }, text('选择会话查看', 'Select a session')), ...sessionChoices.ids.map(id => (0, react_1.createElement)('option', { key: id, value: id }, id)))), sessionChoices.unknown ? diagnostic(text('会话列表暂不完整。', 'Session list incomplete. Reload settings.')) : sessionChoices.ids.length === 0 ? (0, react_1.createElement)('p', null, text('当前范围未列出会话。', 'No sessions listed for this scope.')) : null, selectedInspection === null ? null : (0, react_1.createElement)(SettingsInspection, { workflowLocale: props.workflowLocale, key: selectedInspection, sessionId: selectedInspection, observer: props.observe(selectedInspection), remote: props.remote }), selectedInspection === null ? (0, react_1.createElement)(SupervisionHistory, { t: text, remote: props.remote, sessionId: null }) : null),
        advanced: (0, react_1.createElement)('div', { style: settingsStack }, unsupportedSeatsDetails(text), preview.decisionOnly ? paused : (0, react_1.createElement)('section', { 'data-settings-segment': '' }, (0, react_1.createElement)('h4', null, text('普通策略', 'Ordinary policy'), ' · ', currentTitle), (0, react_1.createElement)('p', { style: settingsHint }, text('已保存修订 ', 'Saved revision '), saved.revision, ' · ', stateOf(committed)), (0, react_1.createElement)('details', null, settingsSummary(text('策略与变更原文', 'Policy and change data'), text('当前范围的草稿', 'Draft for this scope')), pretty(preview), pretty(impact)))),
    }, (0, react_1.createElement)('section', { 'aria-label': previewLabel, style: { ...settingsGroup, borderLeft: '3px solid ' + (dirty ? settingsWarning : settingsAccent) } }, (0, react_1.createElement)('div', { style: { display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', gap: '6px' } }, (0, react_1.createElement)('h4', { style: { margin: 0, fontSize: '15px' } }, previewLabel), (0, react_1.createElement)('span', { style: settingsCaption, 'aria-live': 'polite' }, text('修订 ', 'Revision ') + saved.revision + ' · ', text(`共 ${total} 项 · `, `${total} edits · `), settingsState(dirty ? text('有未保存更改', 'Unsaved changes') : text('与已保存配置一致', 'Matches saved settings'), dirty ? 'warning' : 'muted'))), (0, react_1.createElement)('p', { style: { ...settingsHint, margin: '4px 0' } }, text('普通策略：切换范围保留草稿，保存会提交全部策略更改。退出将丢弃未保存项。', 'Ordinary policy: drafts survive scope changes. Save commits all policy edits. Unsaved edits are lost on exit.')), changes.length === 0 ? null : (0, react_1.createElement)('details', null, settingsSummary(text('本范围的变更', 'Changes in this scope'), currentTitle + ' · ' + text(changes.length + ' 项', String(changes.length))), (0, react_1.createElement)('ul', { style: { ...settingsHint, margin: 0, paddingLeft: '20px' } }, changes.map(row => (0, react_1.createElement)('li', { key: row.field }, impactLine(row))))), otherScopes.length > 0 && (0, react_1.createElement)('div', { style: { ...settingsHint, marginBlock: '8px' } }, text('另有 ', 'Also saving edits in ') + otherScopes.length + text(' 个范围的更改将一并保存，可切换范围检查。', ' other scopes. Switch scope to review.'), (0, react_1.createElement)('ul', { 'aria-label': text('同时保存的范围', 'Other scopes being saved'), style: { margin: '4px 0 0', paddingInlineStart: '20px' } }, otherScopes.map(({ id, count }) => {
        const target = workspaces.find(item => item.verified && item.workspaceId === id);
        const label = id === null ? text('全局默认', 'Global defaults') : target ? scopeTitle(target) : text('未核验范围', 'Unverified scope');
        return (0, react_1.createElement)('li', { key: JSON.stringify(id) }, (0, react_1.createElement)('bdi', null, label), ' · ', text(`${count} 项`, `${count} edits`));
    }))), hiddenChanges ? diagnostic(text('还有隐藏的完整协作设置将一并保存，可切回「完整协作」检查。', 'Hidden full collaboration edits will also be saved. Switch back to review.')) : null, (0, react_1.createElement)('div', { style: settingsActions }, (0, react_1.createElement)(dsh_client_ui_primitives_1.Button, { type: 'button', variant: 'primary', disabled: busy || !dirty, onClick: () => { void save(); } }, saveLabel), (0, react_1.createElement)(dsh_client_ui_primitives_1.Button, { type: 'button', disabled: busy || !dirty, onClick: () => { setDraft(savedIntent); choosePreset('custom'); setMessage(null); } }, text('放弃未保存更改', 'Discard unsaved changes')), (0, react_1.createElement)(dsh_client_ui_primitives_1.Button, { type: 'button', disabled: busy, onClick: () => setReload(value => value + 1) }, text('重新读取协作配置（丢弃草稿）', 'Reload settings (discard draft)'))), message === null ? null : diagnostic(typeof message === 'string' ? message
        : message.receipt + (cleanupStatus ? text('', ' ') + cleanupStatus : ''))), total);
}
const SOURCE_ERROR_COLOR = 'var(--dsw-alias-state-error-primary, #dc2626)';
const SOURCE_STOPPED_COLOR = 'var(--dsw-alias-state-warn-label, #b45309)';
const SOURCE_CAPTION_COLOR = 'var(--dsw-alias-label-caption, #6b7280)';
const SOURCE_SECONDARY_COLOR = 'var(--dsw-alias-label-secondary, #4b5563)';
/** Expanded bodies and payloads are user-opened; parse/format only then, with a cap for pathological results. */
const SOURCE_MAX_INLINE = 200_000;
const SOURCE_SUMMARY_STYLE = { display: 'inline-flex', alignItems: 'center', minWidth: 0, maxWidth: '100%' };
const SOURCE_SUMMARY_TEXT_STYLE = { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 'var(--dsh-content-font-size-secondary, 13px)', lineHeight: 'calc(24px + var(--dsh-content-font-delta, 0px))' };
const SOURCE_SECTION_STYLE = { display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 };
const SOURCE_SECTION_LABEL_STYLE = { color: SOURCE_CAPTION_COLOR, fontSize: '11px', lineHeight: '16px', margin: '0 0 0 4px' };
const SOURCE_CAPTION_STYLE = { margin: '0 0 0 4px', color: SOURCE_CAPTION_COLOR, fontSize: '12px', lineHeight: '18px' };
const SOURCE_PRE_STYLE = { margin: '0 0 0 4px', maxHeight: '200px', overflow: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', wordBreak: 'break-word', borderRadius: '8px', border: '.5px solid var(--dsw-alias-border-l1, rgba(127,127,127,.25))', background: 'var(--dsw-alias-markdown-code-block, rgba(127,127,127,.08))', color: SOURCE_SECONDARY_COLOR, font: 'var(--dsw-font-markdown-code-block-small, 12px/1.5 ui-monospace, monospace)', padding: '8px 10px' };
const SOURCE_BODY_STYLE = { display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '360px', overflowY: 'auto', overflowX: 'hidden', minWidth: 0, marginTop: '2px', paddingRight: '2px' };
const SOURCE_NOTE_STYLE = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', minWidth: 0 };
const SOURCE_NOTE_TEXT_STYLE = { minWidth: 0, color: SOURCE_CAPTION_COLOR, fontSize: '12px', lineHeight: '18px', overflowWrap: 'anywhere' };
function sourceTruncatedLabel(total) { return '内容过长（' + String(total) + ' 字符），已截断显示'; }
function isSourceRecord(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function sourceTextField(value) { return typeof value === 'string' && value.trim() !== '' ? value.trim() : null; }
function sourceFirstLine(value) { const newline = value.search(/\r?\n/u); return newline === -1 ? value : value.slice(0, newline); }
function sourceTruncate(value, max) { return value.length <= max ? value : value.slice(0, Math.max(1, max - 1)) + '…'; }
function sourceParse(text) {
    if (text === '' || text.length > SOURCE_MAX_INLINE)
        return undefined;
    try {
        return JSON.parse(text);
    }
    catch {
        return undefined;
    }
}
function sourceRequest(argsRaw) {
    if (argsRaw === null)
        return null;
    const parsed = sourceParse(argsRaw);
    if (!isSourceRecord(parsed))
        return null;
    return isSourceRecord(parsed.request) ? parsed.request : parsed;
}
function sourceCommand(request) {
    return request !== null && isSourceRecord(request.command) ? request.command : null;
}
function sourceArgsRaw(props) {
    if (props.phase === 'preparing')
        return null;
    if (props.phase === 'start')
        return props.block.argsRaw;
    return props.block.call?.argsRaw ?? null;
}
function sourceState(props) {
    if (props.phase === 'preparing')
        return 'preparing';
    if (props.phase === 'start')
        return 'running';
    if (props.block.error?.code === 'interrupted')
        return 'stopped';
    return props.block.isError ? 'error' : 'ok';
}
/** Compact English summary from wire action/target values; no translated title map. */
function sourceAction(toolName, request) {
    const command = sourceCommand(request);
    const commandAction = command === null ? null : sourceTextField(command.action);
    if (commandAction !== null)
        return commandAction;
    const action = request === null ? null : sourceTextField(request.action);
    if (action !== null)
        return action;
    if (toolName === 'workflows_assign')
        return 'assign';
    if (toolName === 'workflows_delegate')
        return 'delegate';
    return toolName.replace(/^workflows_/u, '') || 'instrument';
}
function sourceTarget(request) {
    if (request === null)
        return '';
    const command = sourceCommand(request);
    const pick = (key) => command !== null && command[key] !== undefined ? command[key] : request[key];
    const parts = [];
    const add = (value) => { if (value !== null && value !== '' && !parts.includes(value))
        parts.push(value); };
    add(sourceTextField(request.sessionId));
    const workflow = sourceTextField(pick('workflowId'));
    const item = sourceTextField(pick('localTicketId')) ?? sourceTextField(pick('decisionId'));
    if (workflow !== null && item !== null)
        add(workflow + '/' + item);
    else {
        add(workflow);
        add(item);
    }
    add(sourceTextField(request.resourceId));
    add(sourceTextField(pick('bindingId')));
    add(sourceTextField(pick('observationId')));
    add(sourceTextField(pick('state')));
    add(sourceTextField(request.domain));
    const query = isSourceRecord(request.query) ? request.query : null;
    add(sourceTextField(query?.kind));
    add(sourceTextField(request.kind));
    add(sourceTextField(request.recordId));
    const historyIds = Array.isArray(request.historyIds) ? request.historyIds.filter(value => typeof value === 'string') : [];
    if (historyIds.length > 0)
        add(String(historyIds.length) + ' history item(s)');
    const ticketIds = Array.isArray(request.ticketIds) ? request.ticketIds.filter(value => typeof value === 'string') : [];
    if (ticketIds.length > 0)
        add(String(ticketIds.length) + ' ticket(s)');
    const description = sourceTextField(request.description);
    if (description !== null)
        add(sourceFirstLine(description));
    add(sourceTextField(request.provider));
    const expectedRevision = pick('expectedRevision');
    if (typeof expectedRevision === 'number' && Number.isSafeInteger(expectedRevision))
        add('rev ' + String(expectedRevision));
    const generation = pick('generation');
    if (typeof generation === 'number' && Number.isSafeInteger(generation))
        add('gen ' + String(generation));
    if (typeof request.included === 'boolean')
        add(request.included ? 'include' : 'exclude');
    return sourceTruncate(parts.join(' · '), 180);
}
function sourceView(props) {
    const state = sourceState(props);
    if (state === 'preparing')
        return { state, summary: '', color: null, expandable: false };
    const request = sourceRequest(sourceArgsRaw(props));
    const parts = [sourceAction(props.toolName, request), sourceTarget(request)].filter(part => part !== '');
    if (state === 'running')
        parts.push('running');
    if (state === 'stopped')
        parts.push('interrupted');
    if (state === 'error') {
        const error = props.phase === 'result' ? props.block.error : undefined;
        const reason = error === undefined ? null : sourceTextField(error.reason) ?? sourceTextField(error.code);
        parts.push(reason === null ? 'failed' : 'failed: ' + sourceFirstLine(reason));
    }
    return { state, summary: sourceTruncate(parts.join(' · '), 180), color: state === 'error' ? SOURCE_ERROR_COLOR : state === 'stopped' ? SOURCE_STOPPED_COLOR : null, expandable: true };
}
function sourceSummaryElement(view) {
    if (view.summary === '')
        return null;
    return (0, react_1.createElement)('span', { style: SOURCE_SUMMARY_STYLE }, (0, react_1.createElement)('span', { 'aria-hidden': true, style: { flex: 'none', width: 2, height: 2, borderRadius: 1, background: SOURCE_CAPTION_COLOR, opacity: 0.55, margin: '0 8px' } }), (0, react_1.createElement)('span', { title: view.summary, style: { ...SOURCE_SUMMARY_TEXT_STYLE, color: view.color ?? 'inherit' } }, view.summary));
}
function decodeSourcePayload(text, fallbackNote = null) {
    if (text === '')
        return { kind: 'text', text: '', note: fallbackNote };
    if (text.length > SOURCE_MAX_INLINE)
        return { kind: 'text', text, note: '内容较长，按原文显示' };
    const parsed = sourceParse(text);
    if (parsed === undefined)
        return { kind: 'text', text, note: fallbackNote };
    if (typeof parsed === 'string')
        return { kind: 'text', text: parsed, note: fallbackNote };
    try {
        const pretty = JSON.stringify(parsed, null, 2);
        return { kind: 'json', text: pretty ?? text, note: fallbackNote };
    }
    catch {
        return { kind: 'text', text, note: fallbackNote };
    }
}
function sourceInput(props) {
    const argsRaw = sourceArgsRaw(props);
    if (argsRaw === null)
        return null;
    return decodeSourcePayload(argsRaw, props.phase === 'start' ? '参数可能仍在准备中，按原文显示' : null);
}
function sourceOutput(props) {
    if (props.phase !== 'result')
        return null;
    const content = props.block.content;
    if (content.length === 0)
        return null;
    const texts = [];
    const other = [];
    for (const block of content) {
        if (block.type === 'text')
            texts.push(block.text);
        else
            other.push(block.type);
    }
    const otherNote = other.length === 0 ? null : '另含非文本内容：' + other.join(', ');
    if (texts.length === 0)
        return { kind: 'text', text: '[non-text content: ' + other.join(', ') + ']', note: null };
    if (texts.length === 1)
        return decodeSourcePayload(texts[0], otherNote);
    const payloads = texts.map(text => decodeSourcePayload(text));
    if (payloads.every(payload => payload.kind === 'json'))
        return { kind: 'json', text: payloads.map(payload => payload.text).join('\n\n'), note: otherNote };
    return { kind: 'text', text: texts.join('\n\n'), note: otherNote };
}
function sourceErrorText(props) {
    if (props.phase !== 'result' || !props.block.isError)
        return null;
    const error = props.block.error;
    if (error === undefined)
        return '错误详情不可用（请查看原始记录）';
    const text = [error.name, error.code, error.reason].filter((value) => typeof value === 'string' && value.trim() !== '').join(' · ');
    return text === '' ? '错误详情不可用（请查看原始记录）' : text;
}
function sourcePayloadElement(payload) {
    const content = payload.kind === 'json'
        ? (0, react_1.createElement)(dsh_client_ui_primitives_1.CodeBlock, { code: payload.text, lang: 'json', showHeader: true, copyLabel: '复制', copiedLabel: '已复制' })
        : payload.text === '' ? (0, react_1.createElement)('span', { style: SOURCE_CAPTION_STYLE }, '空文本') : (0, react_1.createElement)('pre', { style: SOURCE_PRE_STYLE }, payload.text);
    return (0, react_1.createElement)('div', { style: { minWidth: 0 } }, content, payload.note === null ? null : (0, react_1.createElement)('p', { style: SOURCE_CAPTION_STYLE }, payload.note));
}
function sourceBody(props, openDetails, annotate, canOpenDetails) {
    const children = [];
    const input = sourceInput(props);
    if (input === null)
        children.push((0, react_1.createElement)('p', { key: 'input-unknown', style: SOURCE_CAPTION_STYLE }, '输入未知（调用头不在当前窗口）'));
    else if (input.kind === 'text' && input.text === '')
        children.push((0, react_1.createElement)('p', { key: 'input-empty', style: SOURCE_CAPTION_STYLE }, '输入为空'));
    else
        children.push((0, react_1.createElement)('div', { key: 'input', style: SOURCE_SECTION_STYLE }, (0, react_1.createElement)('div', { style: SOURCE_SECTION_LABEL_STYLE }, '输入'), sourcePayloadElement(input)));
    if (props.phase === 'result') {
        const output = sourceOutput(props);
        children.push((0, react_1.createElement)('div', { key: 'output', style: SOURCE_SECTION_STYLE }, (0, react_1.createElement)('div', { style: SOURCE_SECTION_LABEL_STYLE }, '输出'), output === null ? (0, react_1.createElement)('p', { style: SOURCE_CAPTION_STYLE }, '无输出') : sourcePayloadElement(output)));
    }
    else
        children.push((0, react_1.createElement)('p', { key: 'running-output', style: SOURCE_CAPTION_STYLE }, '运行中，尚无输出'));
    const error = sourceErrorText(props);
    if (error !== null)
        children.push((0, react_1.createElement)('div', { key: 'error', style: SOURCE_SECTION_STYLE }, (0, react_1.createElement)('div', { style: SOURCE_SECTION_LABEL_STYLE }, '错误'), (0, react_1.createElement)('pre', { style: { ...SOURCE_PRE_STYLE, color: SOURCE_ERROR_COLOR } }, error)));
    if (annotate)
        children.push((0, react_1.createElement)('div', { key: 'source-note', style: SOURCE_NOTE_STYLE }, (0, react_1.createElement)('span', { style: SOURCE_NOTE_TEXT_STYLE }, '来源记录 · call ' + props.callId + ' · 历史快照；当前事实以实例账本为准。'), canOpenDetails ? (0, react_1.createElement)(dsh_client_ui_primitives_1.Button, { size: 'sm', variant: 'ghost', onClick: openDetails }, '打开当前实例') : null));
    children.push((0, react_1.createElement)(dsh_client_ui_primitives_1.JsonBlock, { key: 'raw', label: '原始记录（JSON）', payload: sourceRecord(props), defaultOpen: false, truncatedLabel: sourceTruncatedLabel }));
    return (0, react_1.createElement)('div', { style: SOURCE_BODY_STYLE }, ...children);
}
/** Read only public call material; never serialize the lazy argument reader's internals. */
function sourceRecord(props) {
    if (props.phase === 'preparing')
        return { phase: props.phase, callId: props.callId, name: props.toolName, time: props.block.time, note: 'Arguments are still preparing and may be incomplete.' };
    if (props.phase === 'start')
        return { phase: props.phase, callId: props.callId, name: props.toolName, time: props.block.time, argsRaw: props.block.argsRaw };
    return { phase: props.phase, callId: props.callId, name: props.toolName, time: props.block.time, seq: props.block.seq, argsRaw: props.block.call?.argsRaw ?? null, content: props.block.content, isError: props.block.isError, error: props.block.error ?? null, meta: props.block.meta ?? null };
}
/** Only our own wire Tool names may claim a toolview; never another plugin's key. */
function SourceCard(props) {
    const observation = useSummaryObservation(props.summary);
    const disclosure = props.useDisclosure();
    const view = (0, react_1.useMemo)(() => sourceView(props), [props.phase, props.block, props.toolName]);
    const annotate = observation.status === 'ready' && observation.value.policy.collaborationEnabled === true && observation.value.policy.display.timeline
        && (!observation.value.policy.decisionOnly || props.toolName === 'workflows_decision');
    const canOpenDetails = annotate && observation.status === 'ready' && observation.value.policy.display.rightPanel;
    const open = disclosure.expanded && view.expandable;
    const body = (0, react_1.useMemo)(() => open ? sourceBody(props, props.openDetails, annotate, canOpenDetails) : null, [open, annotate, canOpenDetails, props.phase, props.block, props.callId, props.toolName, props.openDetails]);
    return (0, react_1.createElement)('section', { 'aria-label': '协作工具记录', 'data-tool': props.toolName, 'data-state': view.state,
        style: { boxSizing: 'border-box', width: '100%', maxWidth: '100%', minWidth: 0, textAlign: 'left' } }, (0, react_1.createElement)(dsh_client_ui_primitives_1.DisclosureRow, {
        icon: (0, react_1.createElement)(dsh_client_ui_primitives_1.IconSparkleRegular, { size: 14 }),
        title: props.toolName || 'instrument',
        running: view.state === 'preparing' || view.state === 'running',
        open,
        expandable: view.expandable,
        expandOnRowClick: true,
        keepContentWhenOpen: true,
        onToggle: disclosure.toggle,
        collapsedContent: sourceSummaryElement(view),
    }, body));
}
exports.inject = ['slots', 'remote', 'sidebarRight', 'sidebarRightTabs'];
/** Browser plugin activation, governed by Host Loader/package manifest, not DOM insertion. */
async function apply(ctx) {
    await ctx.remote.$mount(remote_contract_js_1.REMOTE_CONTRIBUTION);
    // Both namespace contributions belong to the bootstrap. Mounting the optional one
    // inside a Controls-dependent child would make serialized namespace cleanup wait
    // on that child while the child waits for the next cleanup in the same queue.
    const recommendationPolicy = (0, client_recommendation_policy_js_1.installRecommendationPolicy)(ctx);
    // $mount creates the namespace. Requiring it on the bootstrap itself would
    // prevent apply from running; all consumers instead belong to this child scope.
    await ctx.inject(['remote:workflowsControls'], (ctx) => {
        const remote = ctx.remote.workflowsControls;
        const summaries = new SummaryScheduler((request, signal) => remote.readSummaries(request, signal));
        const observers = new SessionObserverCache((id, signal) => remote.readSession(id, signal), undefined, undefined, undefined, id => summaries.snapshot(id), typeof remote.readObservedSession === 'function' ? (request, signal) => remote.readObservedSession(request, signal) : undefined);
        const notificationReading = createNotificationReading();
        const observe = (sessionId) => observers.observe(sessionId);
        const navigation = (0, client_subagents_js_1.createSubagentNavigationSource)(observe);
        // Optional capability scope: missing/revoked sessions must never disable base reading.
        void ctx.inject(['sessions'], scoped => {
            scoped.effect(() => navigation.publish(scoped), 'collaboration: native subagent navigation');
        });
        const observeSummary = (sessionId) => summaries.observe(sessionId);
        const readProgress = typeof remote.readInputProgress === 'function' ? (id, signal) => remote.readInputProgress(id, signal) : undefined;
        const visibility = new PolicyObserver(() => remote.readPolicy());
        ctx.effect(() => { void visibility.refresh(); return () => visibility.dispose(); }, 'collaboration: committed policy visibility');
        const refreshAll = () => { void visibility.refresh(); summaries.refresh(undefined, true); observers.refreshAll(true); };
        ctx.effect(() => () => { summaries.dispose(); observers.dispose(); }, 'collaboration: observations');
        const face = (sessionId) => ({ recommendationPolicy, subagentNavigation: navigation.source, ...(readProgress === undefined ? {} : { readProgress }), summary: observeSummary(sessionId), observe: () => observe(sessionId), openDetails: () => {
                if (ctx.sidebarRight.mounted.getSnapshot() !== sessionId)
                    return;
                const snapshot = observeSummary(sessionId).getSnapshot();
                if (snapshot.status !== 'ready' || snapshot.value.sessionId !== sessionId || snapshot.value.policy.collaborationEnabled !== true || !snapshot.value.policy.display.rightPanel)
                    return;
                ctx.sidebarRight.openTab(exports.TAB_KIND, { preferNewPane: true });
            } });
        const workflowLocale = ctx.get?.('locale', false);
        const definition = { id: exports.TAB_ID, kind: exports.TAB_KIND, keepMounted: false,
            title: () => workflowLocale?.resolveText({ zh: '协作', en: 'Collaboration' }) ?? '协作' };
        ctx.effect(() => ctx.sidebarRightTabs.register(definition), 'collaboration: tab type');
        const deliveryGeneration = ctx.get?.('connection', false)?.generation;
        const workflowTitles = () => {
            try {
                return ctx.get?.('sessions', false)?.list.getSnapshot().byId;
            }
            catch {
                return undefined;
            }
        };
        ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({ name: 'plugins.bundle.config', key: exports.PACKAGE_NAME,
            inject: () => ({ remote, refreshAll, observe, recommendationPolicy, deliveryGeneration, workflowLocale, workflowTitles }) }, SettingsPage));
        ctx.slots.inject('plugins.row.config', () => ctx.slots.register({ name: 'plugins.row.config', key: exports.ROW_KEY,
            inject: () => ({ remote, refreshAll, observe, recommendationPolicy, deliveryGeneration, workflowLocale, workflowTitles }) }, SettingsPage));
        ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({ name: 'conversation.session.header.utilities',
            id: exports.TAB_ID + ':header', order: 100, inject: sessionId => ({ ...face(sessionId), workflowLocale }) }, HeaderEntry));
        ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({ name: 'conversation.session.header.utilities',
            id: exports.TAB_ID + ':notifications', order: 110, inject: (sessionId) => ({ summary: observeSummary(sessionId), observer: observe(sessionId), reading: notificationReading }) }, DecisionNotificationSeat));
        ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({ name: 'conversation.input.dock',
            id: exports.TAB_ID + ':notification-reader', order: 110, inject: (sessionId) => ({ summary: observeSummary(sessionId), observer: observe(sessionId), reading: notificationReading, workflowLocale }) }, DecisionNotificationReader));
        ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({ name: 'conversation.input.dock',
            id: exports.TAB_ID + ':input', order: 100, inject: (sessionId) => ({ ...face(sessionId), workflowLocale, deliveryGeneration,
                openDocument: (workspaceId, source) => (0, client_delivery_map_js_1.openDeliveryDocument)(ctx, sessionId, workspaceId, source),
                ...(typeof remote.authoringSession === 'function' ? { authoringRemote: remote } : {}) }) }, InputSummary));
        ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({ name: 'sidebar.right.pane.tab', key: exports.TAB_ID,
            inject: (sessionId) => ({ summary: observeSummary(sessionId), observer: observe(sessionId), openDetails: face(sessionId).openDetails, remote, recommendationPolicy, deliveryGeneration, workflowLocale }) }, SummaryGatedDetails));
        ctx.slots.inject('sidebar.right.pane.tab.title', () => ctx.slots.register({ name: 'sidebar.right.pane.tab.title', key: exports.TAB_ID,
            inject: (sessionId) => ({ summary: observeSummary(sessionId), workflowLocale }) }, CollaborationTabTitle));
        ctx.slots.inject('sidebar.session.row.leading', () => ctx.slots.register({ name: 'sidebar.session.row.leading',
            id: exports.TAB_ID + ':row', order: 100, inject: () => ({ observeSummary, visibility }) }, WorkspaceBadge));
        ctx.slots.inject('tool.call.toolview', () => exports.OWN_TOOL_NAMES.map(key => ctx.slots.register({ name: 'tool.call.toolview', key, inject: face }, SourceCard)));
    });
}
/** Existing Host authorization, not a model-supplied permission or business approval. */
async function grantPolicyFromSnapshot(remote, view, targetSessionId, enabled) {
    if (view.caller.kind !== 'user')
        throw new Error('Only the authenticated operator may grant agent configuration access');
    return remoteValue(await remote.grantPolicy(nonempty(targetSessionId), enabled, view.policyGrants.revision));
}
function PolicyDelegation(props) {
    const [baseGrants, setBaseGrants] = (0, react_1.useState)(props.view.policyGrants);
    const [target, setTarget] = (0, react_1.useState)(props.view.sessionId);
    const [enabled, setEnabled] = (0, react_1.useState)(props.view.policyGrants.grants.find(row => row.sessionId === props.view.sessionId)?.enabled ?? false);
    const [busy, setBusy] = (0, react_1.useState)(false);
    const [message, setMessage] = (0, react_1.useState)(null);
    if (props.view.caller.kind !== 'user')
        return diagnostic('当前调用者是 agent：不能自行授予配置修改权限。');
    const save = async () => {
        setBusy(true);
        setMessage(null);
        try {
            const grants = await grantPolicyFromSnapshot(props.remote, { ...props.view, policyGrants: baseGrants }, target, enabled);
            setBaseGrants(grants);
            await props.refresh();
            setMessage('已保存明确配置委托；这不授予业务 scope 或资源租约。');
        }
        catch (error) {
            setMessage(errorText(error));
        }
        finally {
            setBusy(false);
        }
    };
    return (0, react_1.createElement)('fieldset', { disabled: busy }, (0, react_1.createElement)('legend', null, 'Operator 明确授予 agent 配置权限（默认拒绝）'), (0, react_1.createElement)('label', null, '目标 Session ', (0, react_1.createElement)('input', { value: target, onChange: (event) => { const id = event.target.value; setTarget(id); setEnabled(props.view.policyGrants.grants.find(row => row.sessionId === id)?.enabled ?? false); } })), (0, react_1.createElement)('label', null, (0, react_1.createElement)('input', { type: 'checkbox', checked: enabled, onChange: (event) => setEnabled(event.target.checked) }), '允许此 agent 修改配置'), (0, react_1.createElement)('button', { type: 'button', disabled: !target.trim() || busy, onClick: () => { void save(); } }, '明确保存委托'), (0, react_1.createElement)('button', { type: 'button', onClick: () => { setBaseGrants(props.view.policyGrants); setEnabled(props.view.policyGrants.grants.find(row => row.sessionId === target)?.enabled ?? false); setMessage(null); } }, '重新读取委托'), diagnostic('草稿委托修订 ' + baseGrants.revision), message === null ? null : diagnostic(message));
}

},
"src/controls/decision-result.ts":function(require,module,exports){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseDecisionResult = parseDecisionResult;
exports.decisionResultText = decisionResultText;
const validation_js_1 = require("./validation.js");
function text(value, where) {
    if (typeof value !== 'string' || value.trim().length === 0 || value.length > 65536 || value.includes('\0'))
        (0, validation_js_1.invalid)(where + ' must be non-empty text, at most 65536 characters');
    return value;
}
/** Strict browser-safe parser for the closed structured branch of DecisionValue.result. */
function parseDecisionResult(value) {
    const raw = (0, validation_js_1.record)(value, 'decision result', ['answer', 'selectedOptionKey', 'source', 'included', 'excluded']);
    let source;
    if (Object.hasOwn(raw, 'source')) {
        const input = (0, validation_js_1.record)(raw.source, 'decision result source', ['kind', 'sessionId', 'messageId', 'text', 'position']);
        source = { kind: text(input.kind, 'source kind'),
            ...(Object.hasOwn(input, 'sessionId') ? { sessionId: (0, validation_js_1.id)(input.sessionId, 'source sessionId') } : {}),
            ...(Object.hasOwn(input, 'messageId') ? { messageId: (0, validation_js_1.id)(input.messageId, 'source messageId') } : {}),
            ...(Object.hasOwn(input, 'text') ? { text: text(input.text, 'source text') } : {}),
            ...(Object.hasOwn(input, 'position') ? { position: text(input.position, 'source position') } : {}) };
    }
    const scope = (value, where) => typeof value === 'string' ? text(value, where) : (0, validation_js_1.boundedArray)(value, where, 64).map(entry => text(entry, where));
    const result = { answer: text(raw.answer, 'result answer'),
        ...(Object.hasOwn(raw, 'selectedOptionKey') ? { selectedOptionKey: (0, validation_js_1.id)(raw.selectedOptionKey, 'selectedOptionKey') } : {}),
        ...(source === undefined ? {} : { source }),
        ...(Object.hasOwn(raw, 'included') ? { included: scope(raw.included, 'included') } : {}),
        ...(Object.hasOwn(raw, 'excluded') ? { excluded: scope(raw.excluded, 'excluded') } : {}) };
    if (JSON.stringify(result).length > 65536)
        (0, validation_js_1.invalid)('decision result JSON must be at most 65536 characters');
    return (0, validation_js_1.freeze)(result);
}
/** Readable presentation only; the original structure remains the stored/transport value. */
function decisionResultText(value) {
    if (value == null)
        return '';
    if (typeof value === 'string')
        return value;
    const result = parseDecisionResult(value), lines = [result.answer];
    if (result.selectedOptionKey !== undefined)
        lines.push('Selected option: ' + result.selectedOptionKey);
    if (result.source !== undefined) {
        const source = result.source, details = [
            ...(source.sessionId === undefined ? [] : ['session=' + source.sessionId]),
            ...(source.messageId === undefined ? [] : ['message=' + source.messageId]),
            ...(source.position === undefined ? [] : ['position=' + source.position]),
            ...(source.text === undefined ? [] : [source.text]),
        ];
        lines.push('Source (' + source.kind + ')' + (details.length === 0 ? '' : ': ' + details.join('; ')));
    }
    for (const key of ['included', 'excluded']) {
        const scope = result[key];
        if (scope !== undefined)
            lines.push((key === 'included' ? 'Included: ' : 'Excluded: ') + (typeof scope === 'string' ? scope : scope.join('; ')));
    }
    return lines.join('\n');
}

},
"src/controls/instrument-state.ts":function(require,module,exports){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseInstrumentDocument = void 0;
exports.instrumentCommandMetadata = instrumentCommandMetadata;
exports.upgradeInstrumentDocument = upgradeInstrumentDocument;
exports.parseAuthor = parseAuthor;
exports.parseInstrumentCommand = parseInstrumentCommand;
exports.parseInstrumentHistoryTarget = parseInstrumentHistoryTarget;
exports.checkpointReferenceProvenance = checkpointReferenceProvenance;
exports.projectInstrumentDocument = projectInstrumentDocument;
exports.initialInstrumentDocument = initialInstrumentDocument;
const decision_result_js_1 = require("./decision-result.js");
const recommendation_contract_js_1 = require("./recommendation-contract.js");
const validation_js_1 = require("./validation.js");
const versioned_storage_js_1 = require("./versioned-storage.js");
function instrumentCommandMetadata(event) {
    const c = event.command, workflowId = c.workflowId;
    const target = c.action === 'put-workflow' ? { kind: 'workflow', workflowId } : 'localTicketId' in c ? { kind: c.action === 'put-ticket' ? 'ticket' : 'task-reference', workflowId, localTicketId: c.localTicketId } : { kind: 'decision', workflowId, decisionId: c.decisionId };
    return { action: c.action, target, expectedRevision: c.expectedRevision, recordedAt: event.recordedAt, ...(event.decisionPolicy ? { decisionPolicy: event.decisionPolicy } : {}) };
}
const EMPTY_INSTRUMENT_STATE = (0, validation_js_1.freeze)({ businessRevision: 0, viewerRevisions: {}, workflows: [], tickets: [], taskReferences: [], decisions: [], decisionViews: [] });
function upgradeInstrumentDocument(document, references = false, policy = false, structuredResults = false, taskProgress = false) {
    if (document.schemaVersion === 6)
        return document;
    if (taskProgress) {
        const upgraded = upgradeInstrumentDocument(document, true, true, true);
        return (0, validation_js_1.freeze)({ ...upgraded, schemaVersion: 6, checkpoint: { ...upgraded.checkpoint, state: { ...upgraded.checkpoint.state, taskReferences: 'taskReferences' in upgraded.checkpoint.state ? upgraded.checkpoint.state.taskReferences : [] } } });
    }
    if (document.schemaVersion === 5)
        return document;
    if (structuredResults) {
        const upgraded = upgradeInstrumentDocument(document, true, true);
        return (0, validation_js_1.freeze)({ ...upgraded, schemaVersion: 5, checkpoint: { ...upgraded.checkpoint, state: { ...upgraded.checkpoint.state, taskReferences: 'taskReferences' in upgraded.checkpoint.state ? upgraded.checkpoint.state.taskReferences : [] } } });
    }
    if (document.schemaVersion === 4)
        return document;
    if (policy) {
        const upgraded = upgradeInstrumentDocument(document, true);
        return (0, validation_js_1.freeze)({ ...upgraded, schemaVersion: 4, checkpoint: { ...upgraded.checkpoint, state: { ...upgraded.checkpoint.state, taskReferences: 'taskReferences' in upgraded.checkpoint.state ? upgraded.checkpoint.state.taskReferences : [] } } });
    }
    if (document.schemaVersion === 3)
        return document;
    const { taskReferences: _references, ...legacyEmpty } = EMPTY_INSTRUMENT_STATE;
    const current = document.schemaVersion === 2 ? document : (0, validation_js_1.freeze)({ ...document, schemaVersion: 2, checkpoint: { throughRevision: 0, state: legacyEmpty }, dedup: [], coverage: [] });
    return references ? (0, validation_js_1.freeze)({ ...current, schemaVersion: 3, checkpoint: { ...current.checkpoint, state: { ...current.checkpoint.state, taskReferences: [] } } }) : current;
}
function text(value, where, maxLength = 65536) {
    if (typeof value !== 'string' || value.trim().length === 0 || value.length > maxLength || value.includes('\0'))
        (0, validation_js_1.invalid)(where + ' must be non-empty text, at most ' + maxLength + ' characters');
    return value;
}
function nullableText(value, where) { return value === undefined || value === null ? null : text(value, where); }
function ids(value, where) {
    const result = (0, validation_js_1.boundedArray)(value, where, 256).map(entry => (0, validation_js_1.id)(entry, where));
    if (new Set(result).size !== result.length)
        (0, validation_js_1.invalid)(where + ' contains duplicates');
    return result;
}
function parseAuthor(value) {
    const raw = (0, validation_js_1.record)(value, 'author', ['kind', 'principalId', 'sessionId']);
    if (raw.kind !== 'agent' && raw.kind !== 'user')
        (0, validation_js_1.invalid)('author kind must be an actual agent or user');
    const session = raw.sessionId === null ? null : (0, validation_js_1.id)(raw.sessionId, 'author sessionId');
    if ((raw.kind === 'agent') !== (session !== null))
        (0, validation_js_1.invalid)('agent author requires a session; direct user author has no agent session');
    return (0, validation_js_1.freeze)({ kind: raw.kind, principalId: (0, validation_js_1.id)(raw.principalId, 'author principalId'), sessionId: session });
}
/** Attaches the expected value shape to a rejected authoring payload: the caller cannot
 * derive nested keys and enum literals from a generic validator message. */
function shape(label, expected, parse) {
    try {
        return parse();
    }
    catch (error) {
        if (error instanceof validation_js_1.ControlsError && error.code === 'invalid-input')
            (0, validation_js_1.invalid)(error.message + '; ' + label + ' shape: ' + expected);
        throw error;
    }
}
const WORKFLOW_VALUE_SHAPE = '{title, axes:[{axisKey, label, counting:"exclusive"|"overlapping", statuses:[{statusKey, label, meaning?, summaryPriority?, terminal?}]}]}';
const TICKET_VALUE_SHAPE = '{title, statuses:{<axisKey>:[<statusKey>, ...]}, externalRef?, summary?, disposition?, suspicionMode?}';
const DECISION_VALUE_SHAPE = '{question, status, pending?, awaitingImplementation?, ticketIds?, context?, options?:[{key, label}], recommendation?, impact?, addressee?:{kind:"user"|"agent"|"unspecified", principalId?, label?}, result?}';
function workflowValue(value) {
    const raw = (0, validation_js_1.record)(value, 'workflow', ['title', 'axes']);
    const axes = (0, validation_js_1.boundedArray)(raw.axes, 'axes', 64).map(value => {
        const axis = (0, validation_js_1.record)(value, 'axis', ['axisKey', 'label', 'counting', 'statuses']);
        if (axis.counting !== 'exclusive' && axis.counting !== 'overlapping')
            (0, validation_js_1.invalid)('axis.counting must be "exclusive" or "overlapping"');
        const statuses = (0, validation_js_1.boundedArray)(axis.statuses, 'statuses', 64).map(value => {
            const status = (0, validation_js_1.record)(value, 'status', ['statusKey', 'label', 'meaning', 'summaryPriority', 'terminal']);
            if (status.terminal !== undefined && typeof status.terminal !== 'boolean')
                (0, validation_js_1.invalid)('status.terminal must be boolean');
            return { statusKey: (0, validation_js_1.id)(status.statusKey, 'statusKey'), label: text(status.label, 'status label'),
                meaning: nullableText(status.meaning, 'status meaning'), ...(status.summaryPriority === undefined ? {} : { summaryPriority: (0, validation_js_1.revision)(status.summaryPriority, 'summaryPriority') }),
                ...(status.terminal === undefined ? {} : { terminal: status.terminal }) };
        });
        if (new Set(statuses.map(row => row.statusKey)).size !== statuses.length)
            (0, validation_js_1.invalid)('duplicate statusKey within an axis');
        return { axisKey: (0, validation_js_1.id)(axis.axisKey, 'axisKey'), label: text(axis.label, 'axis label'), counting: axis.counting, statuses };
    });
    if (new Set(axes.map(row => row.axisKey)).size !== axes.length)
        (0, validation_js_1.invalid)('duplicate axisKey');
    return { title: text(raw.title, 'workflow title'), axes };
}
function ticketValue(value) {
    const raw = (0, validation_js_1.record)(value, 'ticket', ['title', 'externalRef', 'statuses', 'summary', 'disposition', 'suspicionMode']);
    const selections = (0, validation_js_1.record)(raw.statuses, 'ticket statuses');
    return { title: text(raw.title, 'ticket title'),
        statuses: Object.fromEntries(Object.entries(selections).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, value]) => [(0, validation_js_1.id)(key, 'axisKey'), ids(value, 'status selections')])),
        ...(Object.hasOwn(raw, 'externalRef') ? { externalRef: nullableText(raw.externalRef, 'externalRef') } : {}),
        ...(Object.hasOwn(raw, 'summary') ? { summary: nullableText(raw.summary, 'ticket summary') } : {}),
        ...(Object.hasOwn(raw, 'disposition') ? { disposition: nullableText(raw.disposition, 'ticket disposition') } : {}),
        ...(Object.hasOwn(raw, 'suspicionMode') ? (raw.suspicionMode === 'auto' || raw.suspicionMode === 'off' ? { suspicionMode: raw.suspicionMode } : (0, validation_js_1.invalid)('ticket suspicionMode must be auto or off')) : {}) };
}
function taskProgressValue(value, persisted = false) {
    const raw = (0, validation_js_1.record)(value, 'task progress', ['status', 'blocker', ...(persisted ? ['author', 'recordedAt'] : [])]);
    const status = raw.status;
    if (status !== 'not-started' && status !== 'in-progress' && status !== 'blocked' && status !== 'delivered')
        (0, validation_js_1.invalid)('unknown task progress status');
    let report;
    if (status === 'blocked') {
        const input = (0, validation_js_1.record)(raw.blocker, 'task blocker', ['reason', 'owner', 'resumeWhen']);
        report = { status, blocker: { reason: text(input.reason, 'blocker reason', 256), owner: text(input.owner, 'blocker owner', 256), resumeWhen: text(input.resumeWhen, 'blocker resumeWhen', 256) } };
    }
    else {
        if (Object.hasOwn(raw, 'blocker'))
            (0, validation_js_1.invalid)('blocker is only accepted for blocked progress');
        report = { status };
    }
    return persisted ? { ...report, author: parseAuthor(raw.author), recordedAt: (0, validation_js_1.revision)(raw.recordedAt, 'progress recordedAt') } : report;
}
function taskReferenceValue(value, progress = false) {
    const raw = (0, validation_js_1.record)(value, 'task reference', ['source', 'locator', 'label', ...(progress ? ['progress'] : [])]);
    const input = (0, validation_js_1.record)(raw.source, 'task reference source');
    let source;
    if (input.kind === 'external') {
        (0, validation_js_1.record)(input, 'external source', ['kind', 'instance', 'project', 'taskId']);
        source = { kind: 'external', instance: (0, validation_js_1.id)(input.instance, 'source instance'), project: (0, validation_js_1.id)(input.project, 'source project'), taskId: (0, validation_js_1.id)(input.taskId, 'source taskId') };
    }
    else if (input.kind === 'repository') {
        (0, validation_js_1.record)(input, 'repository source', ['kind', 'repositoryAnchor', 'relativePath', 'anchor']);
        const relativePath = text(input.relativePath, 'source relativePath');
        if (/^(?:[\\/]|[a-z]:)/iu.test(relativePath) || relativePath.split(/[\\/]/u).some(part => part === '..'))
            (0, validation_js_1.invalid)('source relativePath must stay within its repository');
        source = { kind: 'repository', repositoryAnchor: (0, validation_js_1.id)(input.repositoryAnchor, 'repositoryAnchor'), relativePath,
            ...(Object.hasOwn(input, 'anchor') ? { anchor: text(input.anchor, 'source anchor') } : {}) };
    }
    else if (input.kind === 'unverified') {
        (0, validation_js_1.record)(input, 'unverified source', ['kind']);
        source = { kind: 'unverified' };
    }
    else
        return (0, validation_js_1.invalid)('task reference source kind must be external, repository or unverified');
    return { source, locator: text(raw.locator, 'task reference locator'), ...(Object.hasOwn(raw, 'label') ? { label: text(raw.label, 'task reference label') } : {}),
        ...(Object.hasOwn(raw, 'progress') ? { progress: taskProgressValue(raw.progress, true) } : {}) };
}
function decisionValue(value, structuredResults = true) {
    const raw = (0, validation_js_1.record)(value, 'decision', ['question', 'status', 'pending', 'awaitingImplementation', 'ticketIds', 'context', 'options', 'recommendation', 'impact', 'addressee', 'result']);
    const optional = {};
    for (const key of ['pending', 'awaitingImplementation'])
        if (Object.hasOwn(raw, key))
            optional[key] = (0, validation_js_1.boolean)(raw[key], key);
    for (const key of ['context', 'recommendation', 'impact'])
        if (Object.hasOwn(raw, key))
            optional[key] = nullableText(raw[key], key);
    if (Object.hasOwn(raw, 'result'))
        optional.result = structuredResults && raw.result !== null && typeof raw.result === 'object' ? (0, decision_result_js_1.parseDecisionResult)(raw.result) : nullableText(raw.result, 'result');
    if (Object.hasOwn(raw, 'ticketIds'))
        optional.ticketIds = ids(raw.ticketIds, 'decision ticketIds');
    if (Object.hasOwn(raw, 'options')) {
        const options = (0, validation_js_1.boundedArray)(raw.options, 'decision options', 64).map(value => {
            const option = (0, validation_js_1.record)(value, 'decision option', ['key', 'label']);
            return { key: (0, validation_js_1.id)(option.key, 'option key'), label: text(option.label, 'option label') };
        });
        if (new Set(options.map(row => row.key)).size !== options.length)
            (0, validation_js_1.invalid)('duplicate decision option');
        optional.options = options;
    }
    if (Object.hasOwn(raw, 'addressee')) {
        const target = (0, validation_js_1.record)(raw.addressee, 'addressee', ['kind', 'principalId', 'label']);
        if (target.kind !== 'user' && target.kind !== 'agent' && target.kind !== 'unspecified')
            (0, validation_js_1.invalid)('unknown addressee kind');
        optional.addressee = { kind: target.kind, principalId: target.principalId === undefined || target.principalId === null ? null : (0, validation_js_1.id)(target.principalId, 'addressee principalId'), label: nullableText(target.label, 'addressee label') };
    }
    return { question: text(raw.question, 'decision question'), status: text(raw.status, 'decision status'), ...optional };
}
/** Thin business declarations. No author/instance/config/lease fields accepted. */
function parseInstrumentCommand(value) {
    const raw = (0, validation_js_1.record)(value, 'instrument command');
    const baseKeys = ['operationId', 'expectedRevision', 'action', 'workflowId', 'references', 'value'];
    const base = { operationId: (0, validation_js_1.id)(raw.operationId, 'operationId'), expectedRevision: (0, validation_js_1.revision)(raw.expectedRevision, 'expected instrument revision'),
        workflowId: (0, validation_js_1.id)(raw.workflowId, 'workflowId'), references: (0, validation_js_1.boundedArray)(raw.references ?? [], 'references', 256).map(value => text(value, 'declared reference')) };
    switch (raw.action) {
        case 'put-workflow':
            (0, validation_js_1.record)(raw, 'command', baseKeys);
            return (0, validation_js_1.freeze)({ ...base, action: raw.action, value: shape('workflow value', WORKFLOW_VALUE_SHAPE, () => workflowValue(raw.value)) });
        case 'put-ticket':
            (0, validation_js_1.record)(raw, 'command', [...baseKeys, 'localTicketId']);
            return (0, validation_js_1.freeze)({ ...base, action: raw.action, localTicketId: (0, validation_js_1.id)(raw.localTicketId, 'localTicketId'), value: shape('ticket value', TICKET_VALUE_SHAPE, () => ticketValue(raw.value)) });
        case 'put-task-reference':
            (0, validation_js_1.record)(raw, 'command', [...baseKeys, 'localTicketId']);
            return (0, validation_js_1.freeze)({ ...base, action: raw.action, localTicketId: (0, validation_js_1.id)(raw.localTicketId, 'localTicketId'), value: shape('task reference value', '{source, locator, label?}', () => taskReferenceValue(raw.value)) });
        case 'set-task-progress':
            (0, validation_js_1.record)(raw, 'command', [...baseKeys, 'localTicketId']);
            return (0, validation_js_1.freeze)({ ...base, action: raw.action, localTicketId: (0, validation_js_1.id)(raw.localTicketId, 'localTicketId'), value: shape('task progress value', '{status:"not-started"|"in-progress"|"blocked"|"delivered", blocker?:{reason, owner, resumeWhen}}', () => taskProgressValue(raw.value)) });
        case 'put-decision':
            (0, validation_js_1.record)(raw, 'command', [...baseKeys, 'decisionId']);
            return (0, validation_js_1.freeze)({ ...base, action: raw.action, decisionId: (0, validation_js_1.id)(raw.decisionId, 'decisionId'), value: shape('decision value', DECISION_VALUE_SHAPE, () => decisionValue(raw.value)) });
        case 'adopt-decision-recommendation': {
            (0, validation_js_1.record)(raw, 'command', [...baseKeys, 'decisionId']);
            const v = (0, validation_js_1.record)(raw.value, 'adoption value', ['optionKey', 'decisionRevision', 'policyEpochId', 'policyRevision']);
            const decisionRevision = (0, validation_js_1.revision)(v.decisionRevision, 'decisionRevision'), policyRevision = (0, validation_js_1.revision)(v.policyRevision, 'policyRevision');
            if (decisionRevision < 1 || policyRevision < 1)
                (0, validation_js_1.invalid)('adoption source revisions must be positive');
            return (0, validation_js_1.freeze)({ ...base, action: raw.action, decisionId: (0, validation_js_1.id)(raw.decisionId, 'decisionId'), value: { optionKey: (0, validation_js_1.id)(v.optionKey, 'optionKey'), decisionRevision, policyEpochId: (0, validation_js_1.id)(v.policyEpochId, 'policyEpochId'), policyRevision } });
        }
        case 'set-decision-view': {
            (0, validation_js_1.record)(raw, 'command', [...baseKeys, 'decisionId']);
            const view = shape('decision view value', '{read, hidden}', () => (0, validation_js_1.record)(raw.value, 'decision view', ['read', 'hidden']));
            return (0, validation_js_1.freeze)({ ...base, action: raw.action, decisionId: (0, validation_js_1.id)(raw.decisionId, 'decisionId'), value: { read: (0, validation_js_1.boolean)(view.read, 'read'), hidden: (0, validation_js_1.boolean)(view.hidden, 'hidden') } });
        }
        default: return (0, validation_js_1.invalid)('unknown instrument action; accepted actions: put-workflow, put-ticket, put-task-reference, set-task-progress, put-decision, adopt-decision-recommendation, set-decision-view');
    }
}
function validateTicket(value, workflow) {
    for (const [key, selections] of Object.entries(value.statuses)) {
        const axis = workflow.axes.find(row => row.axisKey === key);
        if (!axis)
            (0, validation_js_1.invalid)('ticket refers to undeclared axis ' + key);
        if (axis.counting === 'exclusive' && selections.length > 1)
            (0, validation_js_1.invalid)('exclusive axis cannot count multiple selections');
        for (const selection of selections)
            if (!axis.statuses.some(row => row.statusKey === selection))
                (0, validation_js_1.invalid)('ticket refers to undeclared status ' + selection);
    }
}
/** Replaying task-defined records also checks reference integrity; no semantic judge. */
function parseInstrumentHistoryTarget(value) {
    const r = (0, validation_js_1.record)(value, 'history target');
    const workflowId = (0, validation_js_1.id)(r.workflowId, 'workflowId');
    if (r.kind === 'workflow') {
        (0, validation_js_1.record)(value, 'workflow target', ['kind', 'workflowId']);
        return { kind: 'workflow', workflowId };
    }
    if (r.kind === 'ticket' || r.kind === 'task-reference') {
        (0, validation_js_1.record)(value, 'ticket/reference target', ['kind', 'workflowId', 'localTicketId']);
        return { kind: r.kind, workflowId, localTicketId: (0, validation_js_1.id)(r.localTicketId, 'localTicketId') };
    }
    if (r.kind === 'decision') {
        (0, validation_js_1.record)(value, 'decision target', ['kind', 'workflowId', 'decisionId']);
        return { kind: 'decision', workflowId, decisionId: (0, validation_js_1.id)(r.decisionId, 'decisionId') };
    }
    return (0, validation_js_1.invalid)('unknown instrument history target kind; accepted kinds: workflow, ticket, task-reference, decision');
}
function checkpointState(value, cut, references, policy, structuredResults, taskProgress) {
    const s = (0, validation_js_1.record)(value, 'checkpoint state', ['businessRevision', 'viewerRevisions', 'workflows', 'tickets', 'decisions', 'decisionViews', ...(references ? ['taskReferences'] : [])]);
    const viewers = (0, validation_js_1.record)(s.viewerRevisions, 'viewer revisions');
    const viewerRevisions = Object.fromEntries(Object.entries(viewers).map(([key, value]) => [(0, validation_js_1.id)(key, 'viewer'), (0, validation_js_1.revision)(value, 'viewer revision')]));
    const parseRows = (input, kind, parse) => (0, validation_js_1.array)(input, kind + ' checkpoint rows').map(value => {
        const key = kind === 'workflow' ? undefined : kind === 'ticket' || kind === 'task-reference' ? 'localTicketId' : 'decisionId';
        const r = (0, validation_js_1.record)(value, 'checkpoint record', ['workflowId', ...(key ? [key] : []), 'revision', 'value', 'history', ...(kind === 'decision' ? ['creator', ...(policy ? ['policyBinding', 'policySelection'] : [])] : [])]);
        const history = (0, validation_js_1.array)(r.history, 'retained history').map(value => {
            const h = (0, validation_js_1.record)(value, 'history version', ['revision', 'recordedAt', 'author', 'references', 'value', ...(kind === 'decision' && policy ? ['policySelection'] : [])]);
            return { revision: (0, validation_js_1.revision)(h.revision, 'history revision'), recordedAt: (0, validation_js_1.revision)(h.recordedAt, 'recordedAt'), author: parseAuthor(h.author), references: (0, validation_js_1.array)(h.references, 'references').map(value => text(value, 'reference')), value: parse(h.value), ...(h.policySelection === undefined ? {} : { policySelection: (0, recommendation_contract_js_1.parseDecisionPolicySelection)(h.policySelection) }) };
        });
        const current = parse(r.value), rowRevision = (0, validation_js_1.revision)(r.revision, 'row revision'), last = history.at(-1);
        if (!last || rowRevision !== last.revision || rowRevision > cut || history.some((h, i) => h.revision < 1 || h.revision > cut || i > 0 && h.revision <= history[i - 1].revision) || JSON.stringify(current) !== JSON.stringify(last.value))
            (0, validation_js_1.invalid)('checkpoint current value differs from latest retained version');
        return { workflowId: (0, validation_js_1.id)(r.workflowId, 'workflowId'), ...(key ? { [key]: (0, validation_js_1.id)(r[key], key) } : {}), revision: rowRevision, value: current, history, ...(kind === 'decision' ? { creator: parseAuthor(r.creator), ...(r.policyBinding === undefined ? {} : { policyBinding: (0, recommendation_contract_js_1.parseDecisionPolicyBinding)(r.policyBinding) }), ...(r.policySelection === undefined ? {} : { policySelection: (0, recommendation_contract_js_1.parseDecisionPolicySelection)(r.policySelection) }) } : {}) };
    });
    const workflows = parseRows(s.workflows, 'workflow', workflowValue);
    const tickets = parseRows(s.tickets, 'ticket', ticketValue);
    const taskReferences = references ? parseRows(s.taskReferences, 'task-reference', value => taskReferenceValue(value, taskProgress)) : [];
    const decisions = parseRows(s.decisions, 'decision', value => decisionValue(value, structuredResults));
    const decisionViews = (0, validation_js_1.array)(s.decisionViews, 'decision views').map(value => {
        const v = (0, validation_js_1.record)(value, 'decision view', ['workflowId', 'decisionId', 'principalId', 'revision', 'value']), payload = (0, validation_js_1.record)(v.value, 'view value', ['read', 'hidden']);
        return { workflowId: (0, validation_js_1.id)(v.workflowId, 'workflowId'), decisionId: (0, validation_js_1.id)(v.decisionId, 'decisionId'), principalId: (0, validation_js_1.id)(v.principalId, 'principalId'), revision: (0, validation_js_1.revision)(v.revision, 'view revision'), value: { read: (0, validation_js_1.boolean)(payload.read, 'read'), hidden: (0, validation_js_1.boolean)(payload.hidden, 'hidden') } };
    });
    for (const rows of [workflows, tickets, taskReferences, decisions, decisionViews]) {
        const identities = rows.map(row => JSON.stringify([row.workflowId, 'localTicketId' in row ? row.localTicketId : 'decisionId' in row ? row.decisionId : null, 'principalId' in row ? row.principalId : null]));
        if (new Set(identities).size !== identities.length)
            (0, validation_js_1.invalid)('duplicate checkpoint record identity');
    }
    const workflowIndex = new Map(workflows.map(row => [row.workflowId, row]));
    const ticketIndex = new Set(tickets.map(row => entityKey(row.workflowId, row.localTicketId)));
    const referenceIndex = new Set(taskReferences.map(row => entityKey(row.workflowId, row.localTicketId)));
    const decisionIndex = new Set(decisions.map(row => entityKey(row.workflowId, row.decisionId)));
    for (const row of tickets) {
        const workflow = workflowIndex.get(row.workflowId);
        if (!workflow)
            (0, validation_js_1.invalid)('checkpoint ticket has no workflow');
        validateTicket(row.value, workflow.value);
    }
    const declaredSources = new Set();
    for (const row of taskReferences) {
        if (!workflowIndex.has(row.workflowId) || ticketIndex.has(entityKey(row.workflowId, row.localTicketId)))
            (0, validation_js_1.invalid)('checkpoint task reference has no workflow or collides with legacy ticket');
        const identity = JSON.stringify(row.value.source);
        if (row.history.some(change => JSON.stringify(change.value.source) !== identity))
            (0, validation_js_1.invalid)('checkpoint task reference changed source identity');
        if (row.value.source.kind !== 'unverified') {
            const key = JSON.stringify([row.workflowId, row.value.source]);
            if (declaredSources.has(key))
                (0, validation_js_1.invalid)('duplicate declared task reference source');
            declaredSources.add(key);
        }
    }
    for (const row of decisions)
        if (!workflowIndex.has(row.workflowId) || (row.value.ticketIds ?? []).some(id => !ticketIndex.has(entityKey(row.workflowId, id)) && !referenceIndex.has(entityKey(row.workflowId, id))))
            (0, validation_js_1.invalid)('checkpoint decision references unknown records');
    for (const view of decisionViews)
        if (view.revision < 1 || view.revision > cut || !decisionIndex.has(entityKey(view.workflowId, view.decisionId)))
            (0, validation_js_1.invalid)('checkpoint decision view references unknown records');
    const businessRevision = (0, validation_js_1.revision)(s.businessRevision, 'business revision');
    if (businessRevision + Object.values(viewerRevisions).reduce((sum, n) => sum + n, 0) > cut)
        (0, validation_js_1.invalid)('checkpoint business/viewer revision exceeds source cut');
    return (0, validation_js_1.freeze)({ businessRevision, viewerRevisions, workflows, tickets, taskReferences, decisions, decisionViews });
}
function parseCommandMetadata(value, policy, taskProgress) {
    const m = (0, validation_js_1.record)(value, 'technical command metadata', ['action', 'target', 'expectedRevision', 'recordedAt', ...(policy ? ['decisionPolicy'] : [])]);
    if (m.action !== 'put-workflow' && m.action !== 'put-ticket' && m.action !== 'put-task-reference' && m.action !== 'put-decision' && m.action !== 'set-decision-view' && !(policy && m.action === 'adopt-decision-recommendation') && !(taskProgress && m.action === 'set-task-progress'))
        (0, validation_js_1.invalid)('unknown technical command action');
    const target = parseInstrumentHistoryTarget(m.target), kind = m.action === 'put-workflow' ? 'workflow' : m.action === 'put-ticket' ? 'ticket' : m.action === 'put-task-reference' || m.action === 'set-task-progress' ? 'task-reference' : 'decision';
    if (target.kind !== kind)
        (0, validation_js_1.invalid)('technical command action and target differ');
    const decisionPolicy = m.decisionPolicy === undefined ? undefined : (0, recommendation_contract_js_1.parseDecisionPolicyEventEffect)(m.decisionPolicy);
    if (decisionPolicy && (decisionPolicy.kind === 'bound' ? m.action !== 'put-decision' : m.action !== 'adopt-decision-recommendation') || m.action === 'adopt-decision-recommendation' && decisionPolicy?.kind !== 'adopted')
        (0, validation_js_1.invalid)('technical command/effect action mismatch');
    return { action: m.action, target, expectedRevision: (0, validation_js_1.revision)(m.expectedRevision, 'expectedRevision'), recordedAt: (0, validation_js_1.revision)(m.recordedAt, 'recordedAt'), ...(decisionPolicy ? { decisionPolicy } : {}) };
}
function dedupRows(value, cut, policy, taskProgress) {
    const rows = (0, validation_js_1.array)(value, 'instrument dedup').map(value => {
        const d = (0, validation_js_1.record)(value, 'dedup receipt', ['operationId', 'author', 'digest', 'appliedRevision', 'kind', 'command']);
        if (typeof d.digest !== 'string' || !/^[a-f0-9]{64}$/u.test(d.digest))
            (0, validation_js_1.invalid)('invalid SHA256 command digest');
        if (d.kind !== 'command' && d.kind !== 'compact' && d.kind !== 'purge-history')
            (0, validation_js_1.invalid)('invalid dedup receipt kind');
        if (d.kind !== 'command' && d.command !== undefined)
            (0, validation_js_1.invalid)('cleanup receipt must not carry command metadata');
        return { operationId: (0, validation_js_1.id)(d.operationId, 'operationId'), author: parseAuthor(d.author), digest: d.digest, appliedRevision: (0, validation_js_1.revision)(d.appliedRevision, 'appliedRevision'), kind: d.kind, ...(d.kind === 'command' ? { command: parseCommandMetadata(d.command, policy, taskProgress) } : {}) };
    });
    if (rows.length !== cut || rows.some((d, i) => d.appliedRevision !== i + 1) || new Set(rows.map(d => d.operationId)).size !== rows.length)
        (0, validation_js_1.invalid)('checkpoint dedup receipt revision gap or duplicate');
    return rows;
}
function cleanupCoverage(value, dedup) {
    const rows = (0, validation_js_1.array)(value, 'cleanup coverage').map(value => {
        const c = (0, validation_js_1.record)(value, 'cleanup coverage record', ['operationId', 'action', 'appliedRevision', 'author', 'recordedAt', 'throughRevision', 'targets', 'removedVersions', 'removedRevisions']);
        if (c.action !== 'compact' && c.action !== 'purge-history')
            (0, validation_js_1.invalid)('unknown cleanup action');
        const targets = (0, validation_js_1.array)(c.targets, 'cleanup targets').map(parseInstrumentHistoryTarget);
        const result = { operationId: (0, validation_js_1.id)(c.operationId, 'operationId'), action: c.action, appliedRevision: (0, validation_js_1.revision)(c.appliedRevision, 'appliedRevision'), author: parseAuthor(c.author), recordedAt: (0, validation_js_1.revision)(c.recordedAt, 'recordedAt'), throughRevision: (0, validation_js_1.revision)(c.throughRevision, 'throughRevision'), targets, removedVersions: (0, validation_js_1.revision)(c.removedVersions, 'removedVersions'), removedRevisions: (0, validation_js_1.array)(c.removedRevisions, 'removed revisions').map(value => (0, validation_js_1.revision)(value, 'removed revision')) };
        if (result.removedVersions !== result.removedRevisions.length || result.removedRevisions.some((r, i) => r < 1 || r > result.throughRevision || i > 0 && r <= result.removedRevisions[i - 1]) || new Set(targets.map(t => JSON.stringify(t))).size !== targets.length || targets.length > 100)
            (0, validation_js_1.invalid)('cleanup coverage removal count/index mismatch');
        const receipt = dedup.find(d => d.operationId === result.operationId);
        if (!receipt || receipt.kind !== result.action || receipt.appliedRevision !== result.appliedRevision || JSON.stringify(receipt.author) !== JSON.stringify(result.author) || result.throughRevision >= result.appliedRevision || (result.action === 'compact' && (targets.length > 0 || result.removedVersions !== 0 || result.throughRevision !== result.appliedRevision - 1)) || (result.action === 'purge-history' && targets.length === 0))
            (0, validation_js_1.invalid)('cleanup coverage has no matching technical receipt');
        return result;
    });
    if (new Set(rows.map(c => c.operationId)).size !== rows.length || rows.some((c, i) => i > 0 && c.appliedRevision <= rows[i - 1].appliedRevision) || dedup.filter(d => d.kind !== 'command').length !== rows.length)
        (0, validation_js_1.invalid)('cleanup coverage index mismatch');
    return rows;
}
function validateCheckpointHistory(state, dedup, coverage) {
    const versions = dedup.filter(d => d.kind === 'command' && d.command.action !== 'set-decision-view'), removed = new Set();
    for (const c of coverage) {
        const prior = versions.filter(d => d.appliedRevision < c.appliedRevision), latest = new Map();
        for (const d of prior)
            latest.set(JSON.stringify(d.command.target), d.appliedRevision);
        if (c.targets.some(t => !latest.has(JSON.stringify(t))))
            (0, validation_js_1.invalid)('cleanup target has no source versions at its applied revision');
        const selected = new Set(c.targets.map(t => JSON.stringify(t)));
        const expected = c.action === 'compact' ? [] : prior.filter(d => selected.has(JSON.stringify(d.command.target)) && d.appliedRevision <= c.throughRevision && latest.get(JSON.stringify(d.command.target)) !== d.appliedRevision && !removed.has(d.appliedRevision)).map(d => d.appliedRevision);
        if (JSON.stringify(c.removedRevisions) !== JSON.stringify(expected))
            (0, validation_js_1.invalid)('cleanup coverage does not match actual selectable historical revisions');
        for (const r of expected)
            removed.add(r);
    }
    const records = new Map();
    for (const row of state.workflows)
        records.set(JSON.stringify({ kind: 'workflow', workflowId: row.workflowId }), row);
    for (const row of state.tickets)
        records.set(JSON.stringify({ kind: 'ticket', workflowId: row.workflowId, localTicketId: row.localTicketId }), row);
    for (const row of state.taskReferences)
        records.set(JSON.stringify({ kind: 'task-reference', workflowId: row.workflowId, localTicketId: row.localTicketId }), row);
    for (const row of state.decisions)
        records.set(JSON.stringify({ kind: 'decision', workflowId: row.workflowId, decisionId: row.decisionId }), row);
    const byTarget = new Map();
    for (const d of versions) {
        const key = JSON.stringify(d.command.target), group = byTarget.get(key) ?? [];
        group.push(d);
        byTarget.set(key, group);
    }
    if (records.size !== byTarget.size)
        (0, validation_js_1.invalid)('checkpoint record inventory differs from command receipts');
    for (const [key, group] of byTarget) {
        const row = records.get(key), expected = group.filter(d => !removed.has(d.appliedRevision)).map(d => d.appliedRevision);
        if (!row || row.revision !== group.at(-1).appliedRevision || JSON.stringify(row.history.map(h => h.revision)) !== JSON.stringify(expected))
            (0, validation_js_1.invalid)('checkpoint history contains an unexplained hole or resurrected purged version');
    }
}
function validateCheckpointCounters(state, dedup) {
    let businessRevision = 0;
    const viewers = new Map();
    for (const receipt of dedup)
        if (receipt.kind === 'command') {
            const meta = receipt.command;
            const expected = meta.action === 'set-decision-view' ? viewers.get(receipt.author.principalId) ?? 0 : businessRevision;
            if (meta.expectedRevision !== expected)
                (0, validation_js_1.invalid)('technical receipt business/viewer revision chain mismatch');
            if (meta.action === 'set-decision-view')
                viewers.set(receipt.author.principalId, expected + 1);
            else
                businessRevision++;
        }
    if (state.businessRevision !== businessRevision || Object.keys(state.viewerRevisions).length !== viewers.size || [...viewers].some(([key, value]) => !Object.hasOwn(state.viewerRevisions, key) || state.viewerRevisions[key] !== value))
        (0, validation_js_1.invalid)('checkpoint counters differ from technical command receipts');
    const latestViews = new Map();
    for (const receipt of dedup)
        if (receipt.command?.action === 'set-decision-view') {
            const target = receipt.command.target;
            if (target.kind !== 'decision')
                (0, validation_js_1.invalid)('personal view receipt must target a decision');
            latestViews.set(JSON.stringify([target.workflowId, target.decisionId, receipt.author.principalId]), receipt.appliedRevision);
        }
    if (state.decisionViews.length !== latestViews.size || state.decisionViews.some(view => latestViews.get(JSON.stringify([view.workflowId, view.decisionId, view.principalId])) !== view.revision))
        (0, validation_js_1.invalid)('checkpoint personal view inventory/revision differs from actual viewer receipts');
}
function validateReferenceMarkerHistory(row, sources) {
    const retained = new Map(row.history.map(version => [version.revision, version]));
    let lastPut, marker, previous;
    for (const receipt of sources) {
        const version = retained.get(receipt.appliedRevision);
        if (receipt.command.action === 'put-task-reference')
            lastPut = receipt;
        if (receipt.command.action === 'set-task-progress') {
            if (!lastPut)
                (0, validation_js_1.invalid)('checkpoint task progress has no preceding task reference');
            if (version && previous) {
                const { progress: _before, ...before } = previous.value, { progress: _after, ...after } = version.value;
                if (JSON.stringify(before) !== JSON.stringify(after))
                    (0, validation_js_1.invalid)('retained progress changed reference fields');
            }
            marker = receipt;
        }
        else if (version && previous && JSON.stringify(version.value.progress) !== JSON.stringify(previous.value.progress))
            (0, validation_js_1.invalid)('retained reference write changed task progress');
        if (version) {
            const progress = version.value.progress;
            if (marker ? !progress || progress.recordedAt !== marker.command.recordedAt || JSON.stringify(progress.author) !== JSON.stringify(marker.author) : progress !== undefined) {
                (0, validation_js_1.invalid)('checkpoint task progress provenance differs from source receipt');
            }
            const original = marker && retained.get(marker.appliedRevision);
            if (original && JSON.stringify(original.value.progress) !== JSON.stringify(progress))
                (0, validation_js_1.invalid)('checkpoint task progress differs from its retained report');
        }
        previous = version;
    }
    if (lastPut && lastPut.appliedRevision !== row.revision) {
        // A purge may remove the old reference version and its evidence, but its
        // technical receipt still proves the author and time of the current source fields.
        return (0, validation_js_1.freeze)({ author: lastPut.author, recordedAt: lastPut.command.recordedAt, references: retained.get(lastPut.appliedRevision)?.references ?? [] });
    }
    return undefined;
}
function validateCheckpointAuthors(state, dedup, taskProgress) {
    const receipts = new Map(dedup.map(d => [d.appliedRevision, d])), firstCreators = new Map(), byTarget = new Map();
    const referenceProvenance = new Map();
    // Cold validation indexes each ordered business receipt once. Re-scanning the
    // full dedup chain per decision makes both legacy and V4 checkpoints quadratic.
    for (const receipt of dedup)
        if (receipt.kind === 'command' && receipt.command.action !== 'set-decision-view') {
            const key = JSON.stringify(receipt.command.target), source = byTarget.get(key) ?? [];
            source.push(receipt);
            byTarget.set(key, source);
            if (receipt.command.action === 'put-decision' && !firstCreators.has(key))
                firstCreators.set(key, receipt.author);
        }
    const groups = [{ kind: 'workflow', rows: state.workflows }, { kind: 'ticket', rows: state.tickets }, { kind: 'task-reference', rows: state.taskReferences }, { kind: 'decision', rows: state.decisions }];
    for (const group of groups)
        for (const row of group.rows) {
            const target = group.kind === 'workflow' ? { kind: 'workflow', workflowId: row.workflowId } : (group.kind === 'ticket' || group.kind === 'task-reference') && 'localTicketId' in row ? { kind: group.kind, workflowId: row.workflowId, localTicketId: row.localTicketId } : 'decisionId' in row ? { kind: 'decision', workflowId: row.workflowId, decisionId: row.decisionId } : (0, validation_js_1.invalid)('invalid checkpoint object target');
            const targetKey = JSON.stringify(target);
            if (taskProgress && target.kind === 'task-reference') {
                const provenance = validateReferenceMarkerHistory(row, byTarget.get(targetKey) ?? []);
                if (provenance)
                    referenceProvenance.set(entityKey(target.workflowId, target.localTicketId), provenance);
            }
            if (group.kind === 'decision') {
                const first = firstCreators.get(targetKey), creator = 'creator' in row ? row.creator : undefined;
                if (!first || JSON.stringify(first) !== JSON.stringify(creator))
                    (0, validation_js_1.invalid)('checkpoint decision creator differs from first source target receipt');
                const decision = row, source = byTarget.get(targetKey) ?? [];
                const opening = source[0], bound = opening.command.decisionPolicy, latest = source.at(-1).command.decisionPolicy;
                if (bound?.kind === 'bound') {
                    if (opening.author.kind !== 'agent' || bound.binding.createdRevision !== opening.appliedRevision || opening.command.recordedAt < bound.binding.policy.enabledAt || bound.binding.policy.expiresAt !== null && opening.command.recordedAt >= bound.binding.policy.expiresAt || JSON.stringify(bound.binding) !== JSON.stringify(decision.policyBinding))
                        (0, validation_js_1.invalid)('checkpoint binding differs from first source receipt');
                }
                else if (decision.policyBinding)
                    (0, validation_js_1.invalid)('checkpoint binding has no first source receipt');
                if (source.slice(1).some(d => d.command.decisionPolicy?.kind === 'bound'))
                    (0, validation_js_1.invalid)('binding cannot be recreated by a later command');
                const expectedSelection = latest?.kind === 'adopted' ? latest.selection : undefined;
                if (JSON.stringify(decision.policySelection) !== JSON.stringify(expectedSelection))
                    (0, validation_js_1.invalid)('checkpoint current selection differs from latest source receipt');
                const original = bound?.kind === 'bound' ? decision.history.find(h => h.revision === bound.binding.createdRevision) : undefined;
                if (original && bound?.kind === 'bound' && (original.value.pending !== true || original.value.addressee?.kind !== 'user' || original.value.addressee.principalId != null && original.value.addressee.principalId !== bound.binding.policy.authorizedBy.principalId || original.value.recommendation !== bound.binding.optionKey || original.value.options?.filter(o => o.key === bound.binding.optionKey).length !== 1))
                    (0, validation_js_1.invalid)('retained original value differs from its qualified binding');
                for (const [index, receipt] of source.entries())
                    if (receipt.command.action === 'adopt-decision-recommendation') {
                        if (bound?.kind !== 'bound' || source[index - 1]?.appliedRevision !== bound.binding.createdRevision)
                            (0, validation_js_1.invalid)('adoption must immediately follow its bound business source');
                        const effect = receipt.command.decisionPolicy;
                        if (receipt.author.kind !== 'agent' || bound?.kind !== 'bound' || effect?.kind !== 'adopted' || effect.selection.selectedOptionKey !== bound.binding.optionKey || effect.selection.decisionSourceRevision !== bound.binding.createdRevision || JSON.stringify(effect.selection.policy) !== JSON.stringify(bound.binding.policy) || effect.selection.authorizedAt !== receipt.command.recordedAt)
                            (0, validation_js_1.invalid)('checkpoint adoption source does not match original binding');
                        const retained = decision.history.find(h => h.revision === receipt.appliedRevision);
                        if (retained && (retained.value.pending !== false || retained.value.recommendation !== effect.selection.selectedOptionKey || retained.value.options?.filter(o => o.key === effect.selection.selectedOptionKey).length !== 1 || retained.value.addressee?.kind !== 'user' || retained.value.addressee.principalId != null && retained.value.addressee.principalId !== effect.selection.policy.authorizedBy.principalId))
                            (0, validation_js_1.invalid)('retained adoption differs from bound recommendation');
                        if (retained && original && (JSON.stringify(retained.value) !== JSON.stringify({ ...original.value, pending: false }) || original.references.some(ref => !retained.references.includes(ref))))
                            (0, validation_js_1.invalid)('retained adoption changed original fields or discarded references');
                    }
            }
            for (const version of row.history) {
                const receipt = receipts.get(version.revision), meta = receipt?.command;
                if (!receipt || receipt.kind !== 'command' || !meta || (meta.action !== 'put-' + group.kind && !(group.kind === 'decision' && meta.action === 'adopt-decision-recommendation') && !(group.kind === 'task-reference' && meta.action === 'set-task-progress')) || JSON.stringify(meta.target) !== targetKey || meta.recordedAt !== version.recordedAt || JSON.stringify(receipt.author) !== JSON.stringify(version.author))
                    (0, validation_js_1.invalid)('checkpoint retained version metadata differs from source receipt');
                const expectedSelection = meta.decisionPolicy?.kind === 'adopted' ? meta.decisionPolicy.selection : undefined;
                if (JSON.stringify(version.policySelection) !== JSON.stringify(expectedSelection))
                    (0, validation_js_1.invalid)('retained policy selection differs from source receipt');
            }
        }
    return referenceProvenance;
}
/** Composite keys never alias opaque IDs containing separators. Map insertion order is
 * the source's first-insertion order, even when a later event replaces a row. */
function entityKey(workflowId, localId) { return JSON.stringify([workflowId, localId]); }
// Only successful strict parses register identities here. This is pure source
// state, never a principal/scope-authorized snapshot. Weak keys follow source life.
const validatedDocuments = new WeakMap();
/** @internal Source reference author/time for a validated checkpoint whose latest change is a marker. */
function checkpointReferenceProvenance(document, workflowId, localTicketId) {
    return validatedDocuments.get(document)?.referenceProvenance?.get(entityKey(workflowId, localTicketId));
}
function deeplyFrozenData(value, seen = new WeakSet()) {
    if (value === null || typeof value !== 'object')
        return true;
    if (!Object.isFrozen(value))
        return false;
    if (seen.has(value))
        return true;
    seen.add(value);
    for (const key of Reflect.ownKeys(value)) {
        const descriptor = Object.getOwnPropertyDescriptor(value, key);
        if (!Object.hasOwn(descriptor, 'value') || !deeplyFrozenData(descriptor.value, seen))
            return false;
    }
    return true;
}
function projectInstrumentDocument(document) {
    const known = validatedDocuments.get(document);
    if (known)
        return known.state;
    const base = document.schemaVersion !== 1 ? document.checkpoint.state : EMPTY_INSTRUMENT_STATE;
    const workflows = new Map(base.workflows.map(row => [row.workflowId, row]));
    const tickets = new Map(base.tickets.map(row => [entityKey(row.workflowId, row.localTicketId), row]));
    const taskReferences = new Map((document.schemaVersion === 1 || document.schemaVersion === 2 ? [] : document.checkpoint.state.taskReferences).map(row => [entityKey(row.workflowId, row.localTicketId), row]));
    const referenceSources = new Map();
    const sourceKey = (workflowId, source) => JSON.stringify([workflowId, source]);
    for (const row of taskReferences.values())
        if (row.value.source.kind !== 'unverified')
            referenceSources.set(sourceKey(row.workflowId, row.value.source), row.localTicketId);
    const decisions = new Map(base.decisions.map(row => [entityKey(row.workflowId, row.decisionId), row]));
    const viewKey = (workflowId, decisionId, principalId) => JSON.stringify([workflowId, decisionId, principalId]);
    const decisionViews = new Map(base.decisionViews.map(row => [viewKey(row.workflowId, row.decisionId, row.principalId), row]));
    const workflowTickets = new Map();
    for (const row of base.tickets) {
        const group = workflowTickets.get(row.workflowId) ?? new Map();
        group.set(row.localTicketId, row);
        workflowTickets.set(row.workflowId, group);
    }
    // Only local arrays are mutable. A checkpoint history is copied once on first
    // append; subsequent tail versions push rather than spreading all old versions.
    const histories = new Map();
    const append = (key, previous, change) => {
        let history = histories.get(key);
        if (!history) {
            history = [...previous];
            histories.set(key, history);
        }
        history.push(change);
        return history;
    };
    let businessRevision = base.businessRevision;
    const viewerRevisions = new Map(Object.entries(base.viewerRevisions));
    for (const event of document.events) {
        const command = event.command;
        if (event.decisionPolicy && command.action !== 'put-decision' && command.action !== 'adopt-decision-recommendation')
            (0, validation_js_1.invalid)('decision policy effect on non-decision event');
        if (command.action === 'adopt-decision-recommendation' && document.schemaVersion < 4)
            (0, validation_js_1.invalid)('adoption requires V4 or V5');
        if (command.action === 'put-decision' && command.value.result !== null && typeof command.value.result === 'object' && document.schemaVersion < 5)
            (0, validation_js_1.invalid)('structured decision results require instrument schemaVersion 5');
        const previousRevision = command.action === 'set-decision-view' ? viewerRevisions.get(event.author.principalId) ?? 0 : businessRevision;
        if (command.expectedRevision !== previousRevision)
            (0, validation_js_1.invalid)('event expectedRevision mismatches its business/viewer revision');
        if (command.action === 'set-decision-view')
            viewerRevisions.set(event.author.principalId, previousRevision + 1);
        else
            businessRevision += 1;
        const workflow = workflows.get(command.workflowId);
        const change = (value) => ({ revision: event.revision, recordedAt: event.recordedAt, author: event.author, references: command.references ?? [], value });
        if (command.action === 'put-workflow') {
            for (const ticket of workflowTickets.get(command.workflowId)?.values() ?? [])
                validateTicket(ticket.value, command.value);
            workflows.set(command.workflowId, { workflowId: command.workflowId, revision: event.revision, value: command.value,
                history: append(JSON.stringify(['workflow', command.workflowId]), workflow?.history ?? [], change(command.value)) });
            continue;
        }
        if (!workflow)
            (0, validation_js_1.invalid)('workflow must be declared before its records');
        if (command.action === 'put-ticket') {
            validateTicket(command.value, workflow.value);
            const key = entityKey(command.workflowId, command.localTicketId), previous = tickets.get(key);
            if (taskReferences.has(key))
                (0, validation_js_1.invalid)('local task handle already has another record kind');
            const value = { ...previous?.value, ...command.value };
            const row = { workflowId: command.workflowId, localTicketId: command.localTicketId, revision: event.revision, value,
                history: append('ticket' + key, previous?.history ?? [], change(value)) };
            tickets.set(key, row);
            const group = workflowTickets.get(command.workflowId) ?? new Map();
            group.set(command.localTicketId, row);
            workflowTickets.set(command.workflowId, group);
        }
        else if (command.action === 'put-task-reference') {
            if (document.schemaVersion < 3)
                (0, validation_js_1.invalid)('task references require instrument schemaVersion 3 or newer');
            const key = entityKey(command.workflowId, command.localTicketId), previous = taskReferences.get(key);
            if (tickets.has(key))
                (0, validation_js_1.invalid)('local task handle already has another record kind');
            if (previous && JSON.stringify(previous.value.source) !== JSON.stringify(command.value.source))
                (0, validation_js_1.invalid)('task reference source identity is immutable');
            if (command.value.source.kind !== 'unverified') {
                const identity = sourceKey(command.workflowId, command.value.source), existing = referenceSources.get(identity);
                // Diagnostics never disclose an unassigned handle or its authored label.
                if (existing !== undefined && existing !== command.localTicketId)
                    (0, validation_js_1.invalid)('declared task source already has a local handle');
                referenceSources.set(identity, command.localTicketId);
            }
            const value = { ...previous?.value, ...command.value };
            taskReferences.set(key, { workflowId: command.workflowId, localTicketId: command.localTicketId, revision: event.revision, value,
                history: append('task-reference' + key, previous?.history ?? [], change(value)) });
        }
        else if (command.action === 'set-task-progress') {
            if (document.schemaVersion < 6)
                (0, validation_js_1.invalid)('task progress requires instrument schemaVersion 6');
            const key = entityKey(command.workflowId, command.localTicketId), previous = taskReferences.get(key);
            if (!previous)
                (0, validation_js_1.invalid)('task progress requires an existing task reference');
            const value = { ...previous.value, progress: { ...command.value, author: event.author, recordedAt: event.recordedAt } };
            taskReferences.set(key, { ...previous, revision: event.revision, value, history: append('task-reference' + key, previous.history, change(value)) });
        }
        else if (command.action === 'adopt-decision-recommendation') {
            const key = entityKey(command.workflowId, command.decisionId), previous = decisions.get(key), effect = event.decisionPolicy;
            if (document.schemaVersion < 4 || !previous || event.author.kind !== 'agent' || effect?.kind !== 'adopted')
                (0, validation_js_1.invalid)('adoption requires a trusted V4 agent effect');
            const binding = previous.policyBinding, selection = effect.selection;
            if (!binding || previous.revision !== binding.createdRevision || command.value.decisionRevision !== previous.revision
                || previous.value.pending !== true || previous.value.addressee?.kind !== 'user' || previous.value.recommendation !== binding.optionKey
                || previous.value.options?.filter(o => o.key === binding.optionKey).length !== 1 || command.value.optionKey !== binding.optionKey
                || command.value.policyEpochId !== binding.policy.epochId || command.value.policyRevision !== binding.policy.policyRevision
                || selection.selectedOptionKey !== binding.optionKey || selection.decisionSourceRevision !== binding.createdRevision
                || JSON.stringify(selection.policy) !== JSON.stringify(binding.policy) || selection.authorizedAt !== event.recordedAt)
                (0, validation_js_1.invalid)('adoption effect differs from bound source');
            const value = { ...previous.value, pending: false }, version = { ...change(value), references: [...new Set([...previous.history.at(-1).references, ...command.references ?? []])], policySelection: selection };
            decisions.set(key, { ...previous, revision: event.revision, value, policySelection: selection, history: append('decision' + key, previous.history, version) });
        }
        else if (command.action === 'put-decision') {
            const key = entityKey(command.workflowId, command.decisionId), previous = decisions.get(key);
            const value = { ...previous?.value, ...command.value };
            for (const ticketId of value.ticketIds ?? [])
                if (!tickets.has(entityKey(command.workflowId, ticketId)) && !taskReferences.has(entityKey(command.workflowId, ticketId)))
                    (0, validation_js_1.invalid)('decision refers to unknown ticket or task reference');
            decisions.set(key, { workflowId: command.workflowId, decisionId: command.decisionId, revision: event.revision, value,
                history: append('decision' + key, previous?.history ?? [], change(value)), ...(previous?.creator ? { creator: previous.creator } : {}),
                ...(previous?.policyBinding ? { policyBinding: previous.policyBinding } : {}),
                ...(event.decisionPolicy?.kind === 'bound' ? { policyBinding: event.decisionPolicy.binding } : {}) });
            if (event.decisionPolicy) {
                if (document.schemaVersion < 4 || event.decisionPolicy.kind !== 'bound' || previous || event.author.kind !== 'agent' || event.decisionPolicy.binding.createdRevision !== event.revision
                    || value.pending !== true || value.addressee?.kind !== 'user' || value.addressee.principalId != null && value.addressee.principalId !== event.decisionPolicy.binding.policy.authorizedBy.principalId
                    || value.recommendation !== event.decisionPolicy.binding.optionKey || value.options?.filter(o => o.key === value.recommendation).length !== 1
                    || event.recordedAt < event.decisionPolicy.binding.policy.enabledAt || event.decisionPolicy.binding.policy.expiresAt !== null && event.recordedAt >= event.decisionPolicy.binding.policy.expiresAt)
                    (0, validation_js_1.invalid)('invalid qualified creation binding');
            }
        }
        else {
            if (!decisions.has(entityKey(command.workflowId, command.decisionId)))
                (0, validation_js_1.invalid)('view refers to unknown decision');
            decisionViews.set(viewKey(command.workflowId, command.decisionId, event.author.principalId), { workflowId: command.workflowId, decisionId: command.decisionId, principalId: event.author.principalId, revision: event.revision, value: command.value });
        }
    }
    return (0, validation_js_1.freeze)({ businessRevision, viewerRevisions: Object.fromEntries(viewerRevisions), workflows: [...workflows.values()], tickets: [...tickets.values()], taskReferences: [...taskReferences.values()], decisions: [...decisions.values()], decisionViews: [...decisionViews.values()] });
}
function initialInstrumentDocument(instance) {
    return (0, exports.parseInstrumentDocument)({ ...instance, schemaVersion: 1, revision: 0, events: [] });
}
// The validated event/state fold builds detached records and freezes the entire
// returned document; retain that exact proof through the scoped storage adapter.
exports.parseInstrumentDocument = (0, versioned_storage_js_1.immutableDocumentParser)((value) => {
    if (value !== null && typeof value === 'object') {
        const known = validatedDocuments.get(value);
        if (known)
            return known.document;
    }
    try {
        const raw = (0, validation_js_1.record)(value, 'instrument document', ['schemaVersion', 'revision', 'instrumentInstanceId', 'ownerSessionId', 'controlWorkspaceId', 'events', 'checkpoint', 'dedup', 'coverage']);
        if (raw.schemaVersion !== 1 && raw.schemaVersion !== 2 && raw.schemaVersion !== 3 && raw.schemaVersion !== 4 && raw.schemaVersion !== 5 && raw.schemaVersion !== 6)
            (0, validation_js_1.invalid)('unsupported instrument schemaVersion');
        if (raw.schemaVersion === 1)
            (0, validation_js_1.record)(value, 'V1 instrument document', ['schemaVersion', 'revision', 'instrumentInstanceId', 'ownerSessionId', 'controlWorkspaceId', 'events']);
        const docRevision = (0, validation_js_1.revision)(raw.revision, 'instrument revision');
        let checkpoint, dedup = [], coverage = [];
        let referenceProvenance;
        if (raw.schemaVersion !== 1) {
            const c = (0, validation_js_1.record)(raw.checkpoint, 'instrument checkpoint', ['throughRevision', 'state']), cut = (0, validation_js_1.revision)(c.throughRevision, 'checkpoint revision');
            if (cut > docRevision)
                (0, validation_js_1.invalid)('checkpoint exceeds source revision');
            const state = checkpointState(c.state, cut, raw.schemaVersion >= 3, raw.schemaVersion >= 4, raw.schemaVersion >= 5, raw.schemaVersion === 6);
            const { taskReferences: _references, ...legacy } = state;
            checkpoint = { throughRevision: cut, state: raw.schemaVersion >= 3 ? state : legacy };
            dedup = dedupRows(raw.dedup, cut, raw.schemaVersion >= 4, raw.schemaVersion === 6);
            coverage = cleanupCoverage(raw.coverage, dedup);
            if (raw.schemaVersion < 3 && (dedup.some(d => d.command?.action === 'put-task-reference') || coverage.some(c => c.targets.some(t => t.kind === 'task-reference'))))
                (0, validation_js_1.invalid)('task reference receipts require instrument schemaVersion 3');
            referenceProvenance = validateCheckpointAuthors(state, dedup, raw.schemaVersion === 6);
            validateCheckpointCounters(state, dedup);
            validateCheckpointHistory(state, dedup, coverage);
        }
        const cut = checkpoint?.throughRevision ?? 0;
        const events = (0, validation_js_1.array)(raw.events, 'instrument events').map((value, index) => {
            const event = (0, validation_js_1.record)(value, 'instrument event', ['revision', 'recordedAt', 'author', 'command', ...(typeof raw.schemaVersion === 'number' && raw.schemaVersion >= 4 ? ['decisionPolicy'] : [])]), eventRevision = cut + index + 1;
            if ((0, validation_js_1.revision)(event.revision, 'event revision') !== eventRevision)
                (0, validation_js_1.invalid)('instrument event revision gap');
            return { revision: eventRevision, recordedAt: (0, validation_js_1.revision)(event.recordedAt, 'recordedAt'), author: parseAuthor(event.author), command: parseInstrumentCommand(event.command), ...(event.decisionPolicy === undefined ? {} : { decisionPolicy: (0, recommendation_contract_js_1.parseDecisionPolicyEventEffect)(event.decisionPolicy) }) };
        });
        const operationIds = [...dedup.map(d => d.operationId), ...events.map(e => e.command.operationId)];
        if (events.length + cut !== docRevision || new Set(operationIds).size !== operationIds.length)
            (0, validation_js_1.invalid)('revision or operation-id index is inconsistent');
        const identity = { instrumentInstanceId: (0, validation_js_1.id)(raw.instrumentInstanceId, 'instrumentInstanceId'), ownerSessionId: (0, validation_js_1.id)(raw.ownerSessionId, 'ownerSessionId'), controlWorkspaceId: (0, validation_js_1.id)(raw.controlWorkspaceId, 'controlWorkspaceId'), revision: docRevision, events };
        const result = checkpoint ? raw.schemaVersion >= 3 ? { schemaVersion: raw.schemaVersion, ...identity, checkpoint: checkpoint, dedup, coverage } : { schemaVersion: 2, ...identity, checkpoint, dedup, coverage } : { schemaVersion: 1, ...identity };
        const state = projectInstrumentDocument(result);
        const document = (0, validation_js_1.freeze)(result), entry = { document, state, referenceProvenance };
        validatedDocuments.set(document, entry);
        // A storage snapshot may be detached from the parser's own result. It can be
        // reused only AFTER strict parsing and proof that the entire input graph is
        // immutable. A top-level freeze cannot protect mutable nested commands.
        if (value !== null && typeof value === 'object' && deeplyFrozenData(value))
            validatedDocuments.set(value, entry);
        return document;
    }
    catch (error) {
        if (error instanceof validation_js_1.ControlsError && error.code === 'invalid-input')
            throw new validation_js_1.ControlsError('invalid-state', error.message);
        throw error;
    }
});

},
"src/controls/policy.ts":function(require,module,exports){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.INITIAL_POLICY = exports.DISPLAY_NAMES = exports.FEATURE_NAMES = exports.TOOL_NAMES = void 0;
exports.fullCollaboration = fullCollaboration;
exports.recordTool = recordTool;
exports.selectedTools = selectedTools;
exports.parsePolicyIntent = parsePolicyIntent;
exports.parsePolicySnapshot = parsePolicySnapshot;
exports.policyPatch = policyPatch;
exports.protectSkillsTransition = protectSkillsTransition;
exports.requiresPolicyVersion2 = requiresPolicyVersion2;
exports.skillUseBlock = skillUseBlock;
exports.hasDisabledSkillUses = hasDisabledSkillUses;
exports.restoresSkillUses = restoresSkillUses;
exports.resolvePolicy = resolvePolicy;
const validation_js_1 = require("./validation.js");
/** Model tool selection is independent of record creation, UI and native host permissions. */
exports.TOOL_NAMES = ['record', 'window', 'assign', 'delegate', 'worktree', 'resource', 'history', 'controls', 'audit', 'team'];
exports.FEATURE_NAMES = ['binding', 'lifecycle', 'windows', 'ticketProgress', 'pendingDecisions'];
exports.DISPLAY_NAMES = ['header', 'inputSummary', 'rightPanel', 'sessionList', 'timeline'];
function fullCollaboration(policy) {
    return policy?.collaborationEnabled === true && !policy.decisionOnly;
}
function recordTool(policy) {
    return policy.decisionOnly ? 'decisions' : policy.tools.record;
}
/** Select names, not authority. Actual registration and caller authorization are still mandatory. */
function selectedTools(policy, owner) {
    if (!policy.collaborationEnabled)
        return [];
    const result = [];
    for (const key of exports.TOOL_NAMES) {
        if (key === 'record') {
            const mode = recordTool(policy);
            if (mode === true)
                result.push('workflows_record');
            else if (mode === 'decisions' && owner)
                result.push('workflows_decision');
        }
        else if (!policy.decisionOnly && policy.tools[key])
            result.push('workflows_' + key);
    }
    return result;
}
/** No new-work automation and no guessed numeric capacities. */
exports.INITIAL_POLICY = (0, validation_js_1.freeze)({
    revision: 0, extensionEnabled: false, defaults: {}, workspaceOverrides: {},
});
const DISPLAY_INITIAL = { header: true, inputSummary: false, rightPanel: true, sessionList: false, timeline: true };
function parseInteractionMode(value, where) {
    if (value !== 'native-question' && value !== 'async-decision')
        (0, validation_js_1.invalid)(where + ' must be native-question or async-decision');
    return value;
}
function parsePatch(value, where, workspaceOverride = false) {
    const raw = (0, validation_js_1.record)(value, where, [...exports.FEATURE_NAMES, 'workspace', 'skills', 'tools', 'display', 'recovery']);
    const result = {};
    for (const feature of exports.FEATURE_NAMES) {
        if (!Object.hasOwn(raw, feature))
            continue;
        const keys = feature === 'windows' ? ['enabled', 'ticketWindowSize', 'runningSubagentLimit', ...(workspaceOverride ? ['injectT'] : [])]
            : feature === 'pendingDecisions' ? ['enabled', 'interactionMode'] : ['enabled'];
        const group = (0, validation_js_1.record)(raw[feature], where + '.' + feature, keys);
        const parsed = {};
        for (const key of keys) {
            if (!Object.hasOwn(group, key))
                continue;
            parsed[key] = key === 'enabled' || key === 'injectT' ? (0, validation_js_1.boolean)(group[key], where + '.' + feature + '.' + key)
                : key === 'interactionMode' ? parseInteractionMode(group[key], where + '.' + feature + '.' + key)
                    : (0, validation_js_1.capacity)(group[key], where + '.' + feature + '.' + key);
        }
        if (Object.keys(parsed).length > 0)
            result[feature] = parsed;
    }
    for (const gate of ['workspace', 'skills']) {
        if (!Object.hasOwn(raw, gate))
            continue;
        const keys = gate === 'workspace' ? ['enabled', 'decisionOnly'] : ['enabled', 'persistentUse'];
        const group = (0, validation_js_1.record)(raw[gate], where + '.' + gate, keys);
        const parsed = {};
        for (const key of keys)
            if (Object.hasOwn(group, key))
                parsed[key] = (0, validation_js_1.boolean)(group[key], where + '.' + gate + '.' + key);
        if (Object.keys(parsed).length)
            result[gate] = parsed;
    }
    if (Object.hasOwn(raw, 'recovery')) {
        const group = (0, validation_js_1.record)(raw.recovery, where + '.recovery', ['mode', 'preference']);
        if (Object.hasOwn(group, 'mode') && group.mode !== 'smart' && group.mode !== 'compression') {
            (0, validation_js_1.invalid)(where + '.recovery.mode must be smart or compression');
        }
        if (Object.hasOwn(group, 'preference') && group.preference !== 'cache' && group.preference !== 'balanced' && group.preference !== 'space') {
            (0, validation_js_1.invalid)(where + '.recovery.preference must be cache, balanced or space');
        }
        if (Object.keys(group).length)
            result.recovery = {
                ...(Object.hasOwn(group, 'mode') ? { mode: group.mode } : {}),
                ...(Object.hasOwn(group, 'preference') ? { preference: group.preference } : {}),
            };
    }
    if (Object.hasOwn(raw, 'tools')) {
        const group = (0, validation_js_1.record)(raw.tools, where + '.tools', exports.TOOL_NAMES);
        const parsed = {};
        for (const key of exports.TOOL_NAMES) {
            if (!Object.hasOwn(group, key))
                continue;
            parsed[key] = key === 'record' && group[key] === 'decisions' ? 'decisions' : (0, validation_js_1.boolean)(group[key], where + '.tools.' + key);
        }
        if (Object.keys(parsed).length)
            result.tools = parsed;
    }
    if (Object.hasOwn(raw, 'display')) {
        const group = (0, validation_js_1.record)(raw.display, where + '.display', exports.DISPLAY_NAMES);
        const parsed = {};
        for (const key of exports.DISPLAY_NAMES)
            if (Object.hasOwn(group, key))
                parsed[key] = (0, validation_js_1.boolean)(group[key], where + '.display.' + key);
        if (Object.keys(parsed).length > 0)
            result.display = parsed;
    }
    return result;
}
/** A save replaces a complete sparse intent; removing a field restores inheritance. */
function parsePolicyIntent(value) {
    const raw = (0, validation_js_1.record)(value, 'policy', ['policyVersion', 'extensionEnabled', 'defaults', 'workspaceOverrides']);
    if (raw.policyVersion !== undefined && raw.policyVersion !== 2)
        (0, validation_js_1.invalid)('unsupported policyVersion; use 2');
    const overrides = (0, validation_js_1.record)(raw.workspaceOverrides, 'policy.workspaceOverrides');
    const entries = Object.entries(overrides).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
        .map(([key, patch]) => [(0, validation_js_1.id)(key, 'workspace id'), parsePatch(patch, 'workspaceOverrides.' + key, true)])
        .filter(([, patch]) => Object.keys(patch).length > 0);
    return (0, validation_js_1.freeze)({
        ...(raw.policyVersion === 2 ? { policyVersion: 2 } : {}),
        extensionEnabled: (0, validation_js_1.boolean)(raw.extensionEnabled, 'policy.extensionEnabled'),
        defaults: parsePatch(raw.defaults, 'policy.defaults'),
        workspaceOverrides: Object.fromEntries(entries),
    });
}
function parsePolicySnapshot(value) {
    const raw = (0, validation_js_1.record)(value, 'policy snapshot', ['revision', 'extensionEnabled', 'defaults', 'workspaceOverrides']);
    return (0, validation_js_1.freeze)({ ...parsePolicyIntent({ extensionEnabled: raw.extensionEnabled, defaults: raw.defaults,
            workspaceOverrides: raw.workspaceOverrides }), revision: (0, validation_js_1.revision)(raw.revision, 'policy revision') });
}
/** The exact sparse patch (not effective values); workspace IDs are opaque. */
function policyPatch(intent, workspace) {
    if (workspace === null)
        return intent.defaults;
    return Object.hasOwn(intent.workspaceOverrides, workspace) ? intent.workspaceOverrides[workspace] : {};
}
/** Apply the save-time master-gate transition to complete, parsed sparse intents.
 * Keep the other leaves untouched, including inactive feature and display settings.
 */
function protectSkillsTransition(previous, draft) {
    const skills = (patch, defaults) => patch.skills?.enabled ?? defaults.skills?.enabled ?? true;
    const workspace = (patch, defaults) => patch.workspace?.enabled ?? defaults.workspace?.enabled ?? false;
    const toggleDefaults = skills({}, previous.defaults) !== skills({}, draft.defaults);
    const resetDefaults = toggleDefaults && workspace({}, draft.defaults);
    const defaults = resetDefaults ? { ...draft.defaults, workspace: { ...draft.defaults.workspace, enabled: false } } : draft.defaults;
    const overrides = new Map(Object.entries(draft.workspaceOverrides));
    for (const key of new Set([...Object.keys(previous.workspaceOverrides), ...overrides.keys()])) {
        const oldSkills = skills(policyPatch(previous, key), previous.defaults);
        const patch = overrides.get(key) ?? {};
        const newSkills = skills(patch, draft.defaults);
        if (oldSkills !== newSkills && workspace(patch, defaults)) {
            // Includes an inherited ON or a simultaneous explicit attempt to turn both gates on.
            overrides.set(key, { ...patch, workspace: { ...patch.workspace, enabled: false } });
        }
        else if (oldSkills && newSkills && workspace(patch, draft.defaults) && !workspace(patch, defaults)) {
            // A pinned Skills-on exception should not be turned off by a synthesized default reset.
            overrides.set(key, { ...patch, workspace: { ...patch.workspace, enabled: true } });
        }
    }
    return parsePolicyIntent({ ...draft, defaults, workspaceOverrides: Object.fromEntries(overrides) });
}
function requiresPolicyVersion2(intent) {
    const configured = (patch) => patch.skills?.persistentUse !== undefined || patch.recovery !== undefined
        || patch.windows?.injectT !== undefined;
    return configured(intent.defaults) || Object.values(intent.workspaceOverrides).some(configured);
}
function useBlock(skillsEnabled, persistentUse) {
    return !skillsEnabled ? 'skills-disabled' : !persistentUse ? 'persistent-use-disabled' : null;
}
/** For administrative cleanup of saved references only, never for admission.
 * null selects the defaults for workspaces not mentioned in either snapshot.
 * Only skills-disabled also withdraws a personal role. */
function skillUseBlock(policy, workspace) {
    const local = policyPatch(policy, workspace).skills;
    const defaults = policy.defaults.skills;
    return useBlock(local?.enabled ?? defaults?.enabled ?? true, local?.persistentUse ?? defaults?.persistentUse ?? true);
}
/** After durable OFF, publish denial synchronously, then revoke affected uses.
 * Failed cleanup does not undo OFF and must not be reported as confirmed. */
function hasDisabledSkillUses(policy) {
    return skillUseBlock(policy, null) !== null || Object.keys(policy.workspaceOverrides).some(key => skillUseBlock(policy, key) !== null);
}
/** Before committing ON, retry cleanup using the durable predecessor (even
 * after restart). An unconfirmed cleanup must abort that commit. */
function restoresSkillUses(before, after) {
    const restores = (key) => skillUseBlock(before, key) !== null && skillUseBlock(after, key) === null;
    return restores(null) || Object.keys(before.workspaceOverrides).some(restores) || Object.keys(after.workspaceOverrides).some(restores);
}
/** Pure server-side resolution; display preferences never control functional eligibility. */
function resolvePolicy(policy, controlWorkspaceId, workspaceVerified) {
    const parsed = parsePolicySnapshot(policy);
    const workspaceId = (0, validation_js_1.id)(controlWorkspaceId, 'controlWorkspaceId');
    (0, validation_js_1.boolean)(workspaceVerified, 'workspaceVerified');
    const override = policyPatch(parsed, workspaceId);
    const sources = {};
    const choose = (group, key, initial) => {
        const workspace = override[group];
        const global = parsed.defaults[group];
        const field = (group + '.' + key);
        if (workspace && Object.hasOwn(workspace, key)) {
            sources[field] = 'workspace';
            return workspace[key];
        }
        if (global && Object.hasOwn(global, key)) {
            sources[field] = 'global';
            return global[key];
        }
        sources[field] = 'safe-initial';
        return initial;
    };
    const recovery = {
        mode: choose('recovery', 'mode', 'smart'),
        preference: choose('recovery', 'preference', 'balanced'),
    };
    const windows = {
        ticketWindowSize: choose('windows', 'ticketWindowSize', null),
        runningSubagentLimit: choose('windows', 'runningSubagentLimit', null),
        injectT: choose('windows', 'injectT', false) === true && workspaceVerified,
    };
    const tools = Object.fromEntries(exports.TOOL_NAMES.map(key => [key, choose('tools', key, true)]));
    const decisionOnly = choose('workspace', 'decisionOnly', false);
    const pendingDecisions = { interactionMode: choose('pendingDecisions', 'interactionMode', decisionOnly ? 'async-decision' : 'native-question') };
    const workspaceEnabled = choose('workspace', 'enabled', false);
    const skillsEnabled = choose('skills', 'enabled', true);
    const requestedUse = choose('skills', 'persistentUse', true);
    const useReason = workspaceVerified ? useBlock(skillsEnabled, requestedUse) : 'workspace-unverified';
    const persistentUse = { requested: requestedUse, allowed: useReason === null, reason: useReason };
    const collaborationEnabled = parsed.extensionEnabled && workspaceEnabled && skillsEnabled && workspaceVerified;
    const features = {};
    for (const feature of exports.FEATURE_NAMES) {
        const configured = choose(feature, 'enabled', false);
        const requested = decisionOnly ? feature === 'pendingDecisions' : configured;
        const reason = !skillsEnabled ? 'skills-disabled' : !parsed.extensionEnabled ? 'extension-disabled' : !workspaceEnabled ? 'workspace-disabled' : decisionOnly && !requested ? 'decision-only' : !requested ? 'feature-disabled'
            : !workspaceVerified ? 'workspace-unverified'
                : feature === 'windows' && (windows.ticketWindowSize === null || windows.runningSubagentLimit === null) ? 'window-capacity-unset' : null;
        features[feature] = { requested, status: reason === null ? 'configured'
                : reason === 'workspace-unverified' || reason === 'window-capacity-unset' ? 'unsupported' : 'disabled', reason };
    }
    const display = Object.fromEntries(exports.DISPLAY_NAMES.map(key => [key, choose('display', key, decisionOnly && key === 'inputSummary' || DISPLAY_INITIAL[key])]));
    return (0, validation_js_1.freeze)({ configurationRevision: parsed.revision, controlWorkspaceId: workspaceId, workspaceVerified,
        extensionEnabled: parsed.extensionEnabled, workspaceEnabled, decisionOnly, tools, skillsEnabled, persistentUse, recovery, collaborationEnabled, features, windows, pendingDecisions, display, sources });
}

},
"src/controls/read-wait.ts":function(require,module,exports){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.waitForAbort = waitForAbort;
/** Stop waiting for an asynchronous operation on abort. This never cancels the
 * operation itself or releases a FIFO permit. Only use this on caller-facing
 * waits with separately tracked work, or at a proven read-only source boundary. */
async function waitForAbort(signal, work) {
    signal.throwIfAborted();
    let rejectStop;
    const stopped = new Promise((_, reject) => { rejectStop = reject; });
    const abort = () => rejectStop(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    try {
        // Handle late success and rejection without executing another source stage.
        const value = await Promise.race([stopped, Promise.resolve().then(() => {
                signal.throwIfAborted();
                return work();
            })]);
        signal.throwIfAborted();
        return value;
    }
    catch (error) {
        signal.throwIfAborted();
        throw error;
    }
    finally {
        signal.removeEventListener('abort', abort);
    }
}

},
"src/controls/recommendation-contract.ts":function(require,module,exports){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.RECOMMENDATION_REMOTE_CONTRIBUTION = exports.RECOMMENDATION_REMOTE_METHODS = exports.RECOMMENDATION_REMOTE_NAMESPACE = void 0;
exports.modelRecommendationSelection = modelRecommendationSelection;
exports.modelRecommendationOutcome = modelRecommendationOutcome;
exports.parseRecommendationInstance = parseRecommendationInstance;
exports.parseOperatorAuthor = parseOperatorAuthor;
exports.parseOwnerDecisionPolicyEpoch = parseOwnerDecisionPolicyEpoch;
exports.parseOwnerDecisionPolicyState = parseOwnerDecisionPolicyState;
exports.parseOwnerDecisionPolicySaveRequest = parseOwnerDecisionPolicySaveRequest;
exports.parseOwnerDecisionPolicySnapshot = parseOwnerDecisionPolicySnapshot;
exports.parseOwnerDecisionPolicyOperation = parseOwnerDecisionPolicyOperation;
exports.parseOwnerDecisionPolicySaveResult = parseOwnerDecisionPolicySaveResult;
exports.parseDecisionPolicyBinding = parseDecisionPolicyBinding;
exports.parseDecisionPolicySelection = parseDecisionPolicySelection;
exports.parseDecisionPolicyEventEffect = parseDecisionPolicyEventEffect;
exports.evaluateOwnerDecisionPolicy = evaluateOwnerDecisionPolicy;
exports.evaluateRecommendationSupport = evaluateRecommendationSupport;
const validation_js_1 = require("./validation.js");
/** Model-facing selection evidence: no author identity, control state or policy timeframe. */
function modelRecommendationSelection(selection) {
    return selection === undefined ? undefined : {
        kind: selection.kind, selectedOptionKey: selection.selectedOptionKey, decisionSourceRevision: selection.decisionSourceRevision,
        authorizedAt: selection.authorizedAt, policy: { epochId: selection.policy.epochId, policyRevision: selection.policy.policyRevision },
    };
}
/** Project a previously authorized outcome, not an authorization check. Callers must distinguish current, historical and status-only evidence. */
function modelRecommendationOutcome(outcome, mode = 'current') {
    if (outcome === undefined)
        return undefined;
    const { status } = outcome;
    if (mode === 'status-only')
        return { status };
    if (status === 'adopted')
        return { status, selection: modelRecommendationSelection(outcome.selection) };
    if (status !== 'candidate')
        return { status };
    if (mode === 'historical')
        return { status, historical: true };
    const { optionKey, decisionRevision, policyEpochId, policyRevision } = outcome.candidate;
    return { status, notice: 'The user has preauthorized this recommended option for this decision. Not yet adopted. Recording the choice grants no execution permission.',
        candidate: { optionKey, decisionRevision, policyEpochId, policyRevision } };
}
exports.RECOMMENDATION_REMOTE_NAMESPACE = 'workflowsRecommendationSupport';
exports.RECOMMENDATION_REMOTE_METHODS = ['readOwnerDecisionPolicy', 'saveOwnerDecisionPolicy'];
function parseRecommendationInstance(value) {
    const r = (0, validation_js_1.record)(value, 'policy instance', ['instrumentInstanceId', 'ownerSessionId', 'controlWorkspaceId']);
    return (0, validation_js_1.freeze)({ instrumentInstanceId: (0, validation_js_1.id)(r.instrumentInstanceId, 'instrumentInstanceId'), ownerSessionId: (0, validation_js_1.id)(r.ownerSessionId, 'ownerSessionId'), controlWorkspaceId: (0, validation_js_1.id)(r.controlWorkspaceId, 'controlWorkspaceId') });
}
function parseOperatorAuthor(value) {
    const r = (0, validation_js_1.record)(value, 'operator author', ['kind', 'principalId', 'sessionId']);
    if (r.kind !== 'user' || r.sessionId !== null)
        (0, validation_js_1.invalid)('policy author must be an authenticated operator user');
    return (0, validation_js_1.freeze)({ kind: 'user', principalId: (0, validation_js_1.id)(r.principalId, 'operator principalId'), sessionId: null });
}
function positive(value, where) { const n = (0, validation_js_1.revision)(value, where); if (n === 0)
    (0, validation_js_1.invalid)(where + ' must be positive'); return n; }
function parseOwnerDecisionPolicyEpoch(value) {
    const r = (0, validation_js_1.record)(value, 'policy epoch', ['epochId', 'policyRevision', 'scope', 'enabledAt', 'expiresAt', 'authorizedBy']);
    if (r.scope !== 'new-decisions')
        (0, validation_js_1.invalid)('policy scope must be new-decisions');
    const enabledAt = (0, validation_js_1.revision)(r.enabledAt, 'enabledAt'), expiresAt = r.expiresAt === null ? null : (0, validation_js_1.revision)(r.expiresAt, 'expiresAt');
    if (expiresAt !== null && (expiresAt <= enabledAt || expiresAt - enabledAt > 86400000))
        (0, validation_js_1.invalid)('policy epoch must be 1..86400000ms or persistent');
    return (0, validation_js_1.freeze)({ epochId: (0, validation_js_1.id)(r.epochId, 'epochId'), policyRevision: positive(r.policyRevision, 'policyRevision'), scope: 'new-decisions', enabledAt, expiresAt, authorizedBy: parseOperatorAuthor(r.authorizedBy) });
}
function parseOwnerDecisionPolicyState(value) {
    const r = (0, validation_js_1.record)(value, 'policy state', ['revision', 'enabled', 'epoch']);
    const state = { revision: (0, validation_js_1.revision)(r.revision, 'policy revision'), enabled: (0, validation_js_1.boolean)(r.enabled, 'enabled'), epoch: r.epoch === null ? null : parseOwnerDecisionPolicyEpoch(r.epoch) };
    if (state.enabled && !state.epoch || state.epoch && state.epoch.policyRevision > state.revision)
        (0, validation_js_1.invalid)('policy epoch revision/enabled mismatch');
    return (0, validation_js_1.freeze)(state);
}
function parseOwnerDecisionPolicySaveRequest(value) {
    const r = (0, validation_js_1.record)(value, 'policy save request');
    if (r.action !== 'enable' && r.action !== 'disable')
        (0, validation_js_1.invalid)('policy save requires enable or disable');
    (0, validation_js_1.record)(value, 'policy save request', ['operationId', 'expectedRevision', 'expectedScope', 'action', ...(r.action === 'enable' ? ['durationMs'] : [])]);
    const base = { operationId: (0, validation_js_1.id)(r.operationId, 'operationId'), expectedRevision: (0, validation_js_1.revision)(r.expectedRevision, 'expectedRevision'), expectedScope: parseRecommendationInstance(r.expectedScope) };
    if (r.action === 'disable')
        return (0, validation_js_1.freeze)({ ...base, action: 'disable' });
    if (r.durationMs === null)
        return (0, validation_js_1.freeze)({ ...base, action: 'enable', durationMs: null });
    const durationMs = positive(r.durationMs, 'durationMs');
    if (durationMs > 86400000)
        (0, validation_js_1.invalid)('durationMs must be 1..86400000 or null');
    return (0, validation_js_1.freeze)({ ...base, action: 'enable', durationMs });
}
function parseOwnerDecisionPolicySnapshot(value) {
    const r = (0, validation_js_1.record)(value, 'policy snapshot', ['schemaVersion', 'instance', 'revision', 'saved', 'effective']);
    if (r.schemaVersion !== 1)
        (0, validation_js_1.invalid)('unsupported policy snapshot version');
    const saved = (0, validation_js_1.record)(r.saved, 'saved policy', ['enabled', 'epoch']), effective = (0, validation_js_1.record)(r.effective, 'effective policy', ['status', 'reason']);
    if (!['active', 'disabled', 'expired', 'feature-disabled', 'unknown'].includes(effective.status))
        (0, validation_js_1.invalid)('unknown policy status');
    const state = parseOwnerDecisionPolicyState({ revision: r.revision, ...saved });
    return (0, validation_js_1.freeze)({ schemaVersion: 1, instance: parseRecommendationInstance(r.instance), revision: state.revision, saved: { enabled: state.enabled, epoch: state.epoch }, effective: { status: effective.status, reason: nullableReason(effective.reason) } });
}
function nullableReason(value) { return value === null ? null : (0, validation_js_1.id)(value, 'reason'); }
function parseOwnerDecisionPolicyOperation(value) {
    const r = (0, validation_js_1.record)(value, 'policy operation', ['action', 'epochId', 'expiresAt']);
    if (r.action !== 'enable' && r.action !== 'disable')
        (0, validation_js_1.invalid)('unknown policy operation');
    const epochId = r.epochId === null ? null : (0, validation_js_1.id)(r.epochId, 'epochId'), expiresAt = r.expiresAt === null ? null : (0, validation_js_1.revision)(r.expiresAt, 'expiresAt');
    // Enable always opens an epoch; disable may retain a persistent epoch (epochId set, expiresAt null).
    if (r.action === 'enable' ? epochId === null : epochId === null && expiresAt !== null)
        (0, validation_js_1.invalid)('policy operation epoch mismatch');
    return (0, validation_js_1.freeze)({ action: r.action, epochId, expiresAt });
}
function parseOwnerDecisionPolicySaveResult(value) {
    const r = (0, validation_js_1.record)(value, 'policy save result', ['appliedRevision', 'replayed', 'operation', 'snapshot']);
    return (0, validation_js_1.freeze)({ appliedRevision: positive(r.appliedRevision, 'appliedRevision'), replayed: (0, validation_js_1.boolean)(r.replayed, 'replayed'), operation: parseOwnerDecisionPolicyOperation(r.operation), snapshot: parseOwnerDecisionPolicySnapshot(r.snapshot) });
}
function parseDecisionPolicyBinding(value) {
    const r = (0, validation_js_1.record)(value, 'decision policy binding', ['createdRevision', 'optionKey', 'policy']);
    return (0, validation_js_1.freeze)({ createdRevision: positive(r.createdRevision, 'createdRevision'), optionKey: (0, validation_js_1.id)(r.optionKey, 'optionKey'), policy: parseOwnerDecisionPolicyEpoch(r.policy) });
}
function parseDecisionPolicySelection(value) {
    const r = (0, validation_js_1.record)(value, 'decision policy selection', ['kind', 'selectedOptionKey', 'decisionSourceRevision', 'policy', 'authorizedAt']);
    if (r.kind !== 'owner-policy')
        (0, validation_js_1.invalid)('unknown decision selection kind');
    const policy = parseOwnerDecisionPolicyEpoch(r.policy), authorizedAt = (0, validation_js_1.revision)(r.authorizedAt, 'authorizedAt');
    if (authorizedAt < policy.enabledAt || policy.expiresAt !== null && authorizedAt >= policy.expiresAt)
        (0, validation_js_1.invalid)('selection time outside authorization epoch');
    return (0, validation_js_1.freeze)({ kind: 'owner-policy', selectedOptionKey: (0, validation_js_1.id)(r.selectedOptionKey, 'selectedOptionKey'), decisionSourceRevision: positive(r.decisionSourceRevision, 'decisionSourceRevision'), policy, authorizedAt });
}
function parseDecisionPolicyEventEffect(value) {
    const r = (0, validation_js_1.record)(value, 'decision policy effect');
    if (r.kind === 'bound') {
        (0, validation_js_1.record)(value, 'binding effect', ['kind', 'binding']);
        return (0, validation_js_1.freeze)({ kind: 'bound', binding: parseDecisionPolicyBinding(r.binding) });
    }
    if (r.kind === 'adopted') {
        (0, validation_js_1.record)(value, 'adoption effect', ['kind', 'selection']);
        return (0, validation_js_1.freeze)({ kind: 'adopted', selection: parseDecisionPolicySelection(r.selection) });
    }
    return (0, validation_js_1.invalid)('unknown decision policy effect');
}
/** Stable effective buckets; caller samples its trusted clock, never a model timestamp. */
function evaluateOwnerDecisionPolicy(state, featureConfigured, now) {
    if (!featureConfigured)
        return (0, validation_js_1.freeze)({ status: 'feature-disabled', reason: 'feature-disabled' });
    if (!state.enabled || !state.epoch)
        return (0, validation_js_1.freeze)({ status: 'disabled', reason: 'policy-disabled' });
    if (!Number.isSafeInteger(now) || now < state.epoch.enabledAt)
        return (0, validation_js_1.freeze)({ status: 'unknown', reason: 'clock-unavailable' });
    if (state.epoch.expiresAt !== null && now >= state.epoch.expiresAt)
        return (0, validation_js_1.freeze)({ status: 'expired', reason: 'policy-expired' });
    return (0, validation_js_1.freeze)({ status: 'active', reason: null });
}
/** Decision-local eligibility; no task/business semantic inference. */
function evaluateRecommendationSupport(row, state, featureConfigured, now) {
    if (row.policySelection)
        return (0, validation_js_1.freeze)({ status: 'adopted', selection: row.policySelection });
    if (!state)
        return (0, validation_js_1.freeze)({ status: 'unknown', reason: 'policy-unavailable' });
    const effective = evaluateOwnerDecisionPolicy(state, featureConfigured, now);
    if (effective.status === 'unknown')
        return (0, validation_js_1.freeze)({ status: 'unknown', reason: 'policy-unavailable' });
    const ineligible = (reason) => (0, validation_js_1.freeze)({ status: 'not-eligible', reason });
    if (effective.status === 'feature-disabled')
        return ineligible('feature-disabled');
    if (effective.status === 'disabled')
        return ineligible('policy-disabled');
    if (effective.status === 'expired')
        return ineligible('policy-expired');
    const binding = row.policyBinding;
    if (!binding)
        return ineligible('no-creation-binding');
    if (row.revision !== binding.createdRevision)
        return ineligible('decision-changed');
    if (row.value.pending !== true || row.value.addressee?.kind !== 'user')
        return ineligible('not-pending-user');
    if (row.value.addressee.principalId != null && row.value.addressee.principalId !== state.epoch.authorizedBy.principalId)
        return ineligible('different-addressee');
    if (row.value.recommendation !== binding.optionKey || row.value.options?.filter(o => o.key === binding.optionKey).length !== 1)
        return ineligible('no-exact-recommendation');
    if (state.epoch.epochId !== binding.policy.epochId || state.epoch.policyRevision !== binding.policy.policyRevision || JSON.stringify(state.epoch) !== JSON.stringify(binding.policy))
        return ineligible('policy-epoch-changed');
    return (0, validation_js_1.freeze)({ status: 'candidate', candidate: { optionKey: binding.optionKey, decisionRevision: row.revision, policyEpochId: binding.policy.epochId, policyRevision: binding.policy.policyRevision, expiresAt: binding.policy.expiresAt } });
}
function strict(name, parse) { return { mode: 'strict', typeSymbol: exports.RECOMMENDATION_REMOTE_NAMESPACE + '#' + name, create: () => ({ parse }) }; }
function descriptor(method, parameters, result) {
    return { id: '@lmgatex/dsh-workflows#' + exports.RECOMMENDATION_REMOTE_NAMESPACE + '/' + method, service: exports.RECOMMENDATION_REMOTE_NAMESPACE, namespace: exports.RECOMMENDATION_REMOTE_NAMESPACE, method, invocation: { kind: 'direct' }, parameters: parameters.map(([name, codec]) => ({ name, wire: name, source: 'json', codec })), result, ...(method === 'readOwnerDecisionPolicy' ? { cancellation: { parameter: 'signal' } } : {}) };
}
const sessionCodec = strict('SessionId', v => (0, validation_js_1.id)(v, 'sessionId'));
exports.RECOMMENDATION_REMOTE_CONTRIBUTION = (0, validation_js_1.freeze)({ package: '@lmgatex/dsh-workflows/recommendation-support', descriptors: [
        descriptor('readOwnerDecisionPolicy', [['sessionId', sessionCodec]], strict('OwnerDecisionPolicySnapshot', parseOwnerDecisionPolicySnapshot)),
        descriptor('saveOwnerDecisionPolicy', [['sessionId', sessionCodec], ['request', strict('OwnerDecisionPolicySaveRequest', parseOwnerDecisionPolicySaveRequest)]], strict('OwnerDecisionPolicySaveResult', parseOwnerDecisionPolicySaveResult)),
    ] });

},
"src/controls/remote-contract.ts":function(require,module,exports){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.REMOTE_CONTRIBUTION = exports.DELIVERY_PREREQUISITES = exports.DELIVERY_SUBJECT_RIGHTS = exports.DELIVERY_RIGHTS = exports.DELIVERY_LEGACY_RIGHTS = exports.INPUT_PROGRESS_RESPONSE_LIMIT = exports.SUMMARY_RESPONSE_LIMIT = exports.SUMMARY_BATCH_LIMIT = exports.TEAM_DELIVERY_ROW_LIMIT = exports.REMOTE_METHODS = exports.REMOTE_NAMESPACE = void 0;
exports.parseTeamReport = parseTeamReport;
exports.parseTeamSummary = parseTeamSummary;
exports.parseSessionSummaryRequest = parseSessionSummaryRequest;
exports.parseSessionSummaryBatch = parseSessionSummaryBatch;
exports.parseInputProgress = parseInputProgress;
exports.parseAuthoringRequest = parseAuthoringRequest;
exports.parseAuthoringView = parseAuthoringView;
exports.responsibilityRead = responsibilityRead;
exports.parseDeliveryInput = parseDeliveryInput;
exports.parseInboxScope = parseInboxScope;
exports.parseInboxEdit = parseInboxEdit;
exports.parseDeliveryPolicy = parseDeliveryPolicy;
exports.parseDeliveryPolicyEdit = parseDeliveryPolicyEdit;
exports.parseObservedSessionRequest = parseObservedSessionRequest;
exports.parseObservedSessionEnvelope = parseObservedSessionEnvelope;
exports.parseHostJson = parseHostJson;
exports.createHostJsonRepresentation = createHostJsonRepresentation;
exports.parsePolicyGrants = parsePolicyGrants;
exports.parseRemoteTicketWindow = parseRemoteTicketWindow;
exports.parseResourceAction = parseResourceAction;
const contract_js_1 = require("../workflows/contract.js");
const policy_js_1 = require("./policy.js");
const supervision_config_js_1 = require("./supervision-config.js");
const instrument_state_js_1 = require("./instrument-state.js");
const validation_js_1 = require("./validation.js");
/** Shared by Host and Client; no Host SDK or Node imports enter the browser. */
exports.REMOTE_NAMESPACE = 'workflowsControls';
const deliveryMethods = ['deliverySettings', 'configureDelivery', 'responsibility', 'inbox'];
exports.REMOTE_METHODS = ['workflows', 'authoringSession', 'readLoader', 'readLoaderImpact', 'saveLoader', 'readPolicy', 'savePolicy', 'readSupervisionConfig', 'saveSupervisionConfig', 'readSupervision', 'listWorkspaces', 'readSession', 'readSummaries', 'readInputProgress', 'applyInstrument', 'applyTicketWindow', 'resourceAction', 'grantPolicy', 'historyAction', 'worktreeAction', 'readObservedSession', 'readInboxSettings', 'saveInboxSettings', 'readDeliveryPolicy', 'saveDeliveryPolicy', ...deliveryMethods];
function parseTeamReport(value) {
    const { state } = (0, validation_js_1.record)(value, 'Team report');
    if (state === 'progress')
        return { state, summary: (0, validation_js_1.id)((0, validation_js_1.record)(value, 'Team progress', ['state', 'summary']).summary, 'summary') };
    if (state === 'candidate')
        return { state, evidence: (0, validation_js_1.id)((0, validation_js_1.record)(value, 'Team candidate', ['state', 'evidence']).evidence, 'evidence pointer') };
    if (state === 'waiting') {
        const r = (0, validation_js_1.record)(value, 'Team wait', ['state', 'condition', 'notifier', 'resume']);
        return { state, condition: (0, validation_js_1.id)(r.condition, 'wait condition'), notifier: (0, validation_js_1.id)(r.notifier, 'notifier'), resume: (0, validation_js_1.id)(r.resume, 'resume action') };
    }
    return (0, validation_js_1.invalid)('Team report.state must be progress, waiting or candidate');
}
const teamActivity = ['unknown', 'unlinked', 'ready', 'blocked', 'assigned-unconfirmed', 'owner-running', 'helper-running', 'no-visible-run', 'native-completed'];
const nullableId = (v, name) => v === null ? null : (0, validation_js_1.id)(v, name);
exports.TEAM_DELIVERY_ROW_LIMIT = 12;
function parseTeamDelivery(value, detail) {
    const r = (0, validation_js_1.record)(value, 'Team delivery', ['owners', 'review', 'waiting', 'candidates', 'rows', 'omitted']);
    const count = (v) => v === null ? null : (0, validation_js_1.revision)(v, 'Team delivery count');
    const summary = { owners: count(r.owners), review: count(r.review), waiting: count(r.waiting), candidates: count(r.candidates) };
    if (r.rows === undefined && r.omitted === undefined)
        return summary;
    if (!detail)
        (0, validation_js_1.invalid)('unexpected Team delivery details');
    const rows = summaryArray(r.rows, 'Team delivery rows', exports.TEAM_DELIVERY_ROW_LIMIT).map((value) => {
        const row = (0, validation_js_1.record)(value, 'Team delivery row', ['workflowId', 'localTicketId', 'generation', 'taskId', 'ownerId', 'activity', 'report']);
        if (!teamActivity.some(activity => activity === row.activity))
            (0, validation_js_1.invalid)('invalid Team activity');
        const ownerId = nullableId(row.ownerId, 'Team delivery owner');
        const report = row.report === null ? null : (0, validation_js_1.record)(row.report, 'Team delivery report', ['authorSessionId', 'value']);
        if (report !== null && (ownerId === null || ownerId !== report.authorSessionId))
            (0, validation_js_1.invalid)('Team report author differs from owner');
        return { workflowId: (0, validation_js_1.id)(row.workflowId, 'workflowId'), localTicketId: (0, validation_js_1.id)(row.localTicketId, 'localTicketId'),
            generation: (0, validation_js_1.revision)(row.generation, 'Team delivery generation'), taskId: nullableId(row.taskId, 'Team task ID'), ownerId,
            activity: row.activity, report: report === null ? null : { authorSessionId: ownerId, value: parseTeamReport(report.value) } };
    });
    return { ...summary, rows, omitted: (0, validation_js_1.revision)(r.omitted, 'omitted Team delivery rows') };
}
function parseTeamSummary(value, detail) {
    if (value === undefined)
        return undefined;
    const row = (0, validation_js_1.record)(value, 'team summary', ['role', 'used', 'members', 'omittedMembers', 'delivery']);
    if (row.role === 'member' || row.role === 'unknown') {
        (0, validation_js_1.record)(row, 'team role', ['role']);
        return { role: row.role };
    }
    if (row.role !== 'lead')
        (0, validation_js_1.invalid)('invalid team role');
    const used = row.used === null ? null : (0, validation_js_1.revision)(row.used, 'team member count');
    const delivery = row.delivery === undefined ? {} : { delivery: parseTeamDelivery(row.delivery, detail) };
    if (row.members === undefined && row.omittedMembers === undefined)
        return { role: 'lead', used, ...delivery };
    if (!detail || used === null)
        (0, validation_js_1.invalid)('unexpected team member details');
    const omittedMembers = (0, validation_js_1.revision)(row.omittedMembers, 'omitted team members');
    const members = summaryArray(row.members, 'team members', 16).map(value => {
        const member = (0, validation_js_1.record)(value, 'team member', ['ownerId', 'name', 'taskIds', 'omittedTasks']);
        const taskIds = summaryArray(member.taskIds, 'team tasks', 12).map(task => (0, validation_js_1.id)(task, 'team task ID'));
        if (taskIds.length === 0 || new Set(taskIds).size !== taskIds.length)
            (0, validation_js_1.invalid)('inconsistent team tasks');
        const name = member.name;
        if (name !== null && (typeof name !== 'string' || name.length > 160))
            (0, validation_js_1.invalid)('invalid team member name');
        return { ownerId: (0, validation_js_1.id)(member.ownerId, 'team member ID'), name, taskIds, omittedTasks: (0, validation_js_1.revision)(member.omittedTasks, 'omitted team tasks') };
    });
    if (members.length + omittedMembers !== used || new Set(members.map(member => member.ownerId)).size !== members.length)
        (0, validation_js_1.invalid)('inconsistent team member count');
    return { role: 'lead', used, members, omittedMembers, ...delivery };
}
/** Bounded UI read model, not a full instrument snapshot or a business ledger. */
exports.SUMMARY_BATCH_LIMIT = 32;
exports.SUMMARY_RESPONSE_LIMIT = 256 * 1024;
function summaryArray(value, where, maximum) {
    if (!Array.isArray(value) || value.length > maximum)
        (0, validation_js_1.invalid)(where + ' accepts at most ' + maximum + ' entries');
    return (0, validation_js_1.boundedArray)(value, where, maximum);
}
function summaryVersion(value) {
    if (typeof value !== 'string' || !/^[a-f0-9]{64}$/u.test(value))
        (0, validation_js_1.invalid)('summary version must be a SHA-256 token');
    return value;
}
function parseSessionSummaryRequest(value) {
    const request = (0, validation_js_1.record)(value, 'session summary request', ['sessions']);
    const sessions = summaryArray(request.sessions, 'summary sessions', exports.SUMMARY_BATCH_LIMIT).map(value => {
        const row = (0, validation_js_1.record)(value, 'summary session', ['sessionId', 'version']);
        return { sessionId: (0, validation_js_1.id)(row.sessionId, 'summary sessionId'), ...(row.version === undefined ? {} : { version: summaryVersion(row.version) }) };
    });
    if (sessions.length === 0 || new Set(sessions.map(row => row.sessionId)).size !== sessions.length)
        (0, validation_js_1.invalid)('summary batch needs unique sessions');
    return (0, validation_js_1.freeze)({ sessions });
}
function parseSummaryIdentity(raw) {
    const sessionId = (0, validation_js_1.id)(raw.sessionId, 'summary sessionId'), c = (0, validation_js_1.record)(raw.caller, 'summary caller', ['kind', 'principalId', 'sessionId']);
    if (c.kind !== 'user' && c.kind !== 'agent' || (c.kind === 'user' ? c.sessionId !== null : c.sessionId !== sessionId))
        (0, validation_js_1.invalid)('summary caller identity is inconsistent');
    const caller = { kind: c.kind, principalId: (0, validation_js_1.id)(c.principalId, 'summary principal'), sessionId: c.kind === 'user' ? null : sessionId };
    const i = (0, validation_js_1.record)(raw.instance, 'summary instance', ['instrumentInstanceId', 'ownerSessionId', 'controlWorkspaceId']);
    const instance = { instrumentInstanceId: (0, validation_js_1.id)(i.instrumentInstanceId, 'summary instanceId'), ownerSessionId: (0, validation_js_1.id)(i.ownerSessionId, 'summary owner'), controlWorkspaceId: (0, validation_js_1.id)(i.controlWorkspaceId, 'summary workspace') };
    const p = (0, validation_js_1.record)(raw.policy, 'summary policy', ['configurationRevision', 'controlWorkspaceId', 'workspaceVerified', 'extensionEnabled', 'workspaceEnabled', 'collaborationEnabled', 'decisionOnly', 'display']);
    if (p.controlWorkspaceId !== instance.controlWorkspaceId)
        (0, validation_js_1.invalid)('summary policy and instance workspace disagree');
    const d = (0, validation_js_1.record)(p.display, 'summary display', policy_js_1.DISPLAY_NAMES);
    const display = Object.fromEntries(policy_js_1.DISPLAY_NAMES.map(key => [key, (0, validation_js_1.boolean)(d[key], 'summary display ' + key)]));
    const policy = { configurationRevision: (0, validation_js_1.revision)(p.configurationRevision, 'summary policy revision'), controlWorkspaceId: instance.controlWorkspaceId,
        workspaceVerified: (0, validation_js_1.boolean)(p.workspaceVerified, 'summary workspace verified'), extensionEnabled: (0, validation_js_1.boolean)(p.extensionEnabled, 'summary extension enabled'), workspaceEnabled: (0, validation_js_1.boolean)(p.workspaceEnabled, 'summary workspace enabled'), collaborationEnabled: (0, validation_js_1.boolean)(p.collaborationEnabled, 'summary collaboration enabled'),
        ...(p.decisionOnly === undefined ? {} : { decisionOnly: (0, validation_js_1.boolean)(p.decisionOnly, 'summary decision-only mode') }), display };
    if (policy.collaborationEnabled && (!policy.workspaceVerified || !policy.extensionEnabled || !policy.workspaceEnabled))
        (0, validation_js_1.invalid)('summary collaboration and workspace policy disagree');
    return { sessionId, caller, instance, policy };
}
function parseSessionSummary(value) {
    const raw = (0, validation_js_1.record)(value, 'session summary', ['sessionId', 'caller', 'instance', 'policy', 'records', 'health', 'inputDecisionVisible', 'inputProgressScope']);
    const { sessionId, caller, instance, policy } = parseSummaryIdentity(raw);
    let records = null;
    if (raw.records !== null) {
        const r = (0, validation_js_1.record)(raw.records, 'summary records', ['businessRevision', 'viewerRevision', 'summary']);
        const s = (0, validation_js_1.record)(r.summary, 'summary counts', ['countingScope', 'pendingUserDecisionCount']);
        if (s.countingScope !== 'instance' && s.countingScope !== 'assignment')
            (0, validation_js_1.invalid)('summary counting scope is unavailable');
        records = { businessRevision: (0, validation_js_1.revision)(r.businessRevision, 'summary business revision'), viewerRevision: (0, validation_js_1.revision)(r.viewerRevision, 'summary viewer revision'),
            summary: { countingScope: s.countingScope, pendingUserDecisionCount: (0, validation_js_1.revision)(s.pendingUserDecisionCount, 'summary pending count') } };
    }
    const health = summaryArray(raw.health, 'summary health', 1).map(value => {
        const h = (0, validation_js_1.record)(value, 'summary health row', ['scope', 'status', 'reason']);
        if (h.scope !== 'records' || h.status !== 'unknown')
            (0, validation_js_1.invalid)('unsupported summary health scope');
        return { scope: 'records', status: 'unknown', reason: (0, validation_js_1.id)(h.reason, 'summary health reason') };
    });
    if (!policy.collaborationEnabled ? records !== null || health.length !== 0 : records === null ? health.length !== 1 : health.length !== 0)
        (0, validation_js_1.invalid)('summary record coverage and health disagree');
    const visible = raw.inputDecisionVisible === undefined ? undefined : (0, validation_js_1.boolean)(raw.inputDecisionVisible, 'input decision visibility');
    if (visible && (!policy.display.inputSummary || records === null || (policy.decisionOnly && sessionId !== instance.ownerSessionId)))
        (0, validation_js_1.invalid)('input decision visibility lacks coverage');
    const scope = raw.inputProgressScope === undefined ? undefined : summaryVersion(raw.inputProgressScope);
    if (scope !== undefined && (!visible || records?.summary.countingScope !== 'instance'))
        (0, validation_js_1.invalid)('input progress scope lacks instance permission');
    return (0, validation_js_1.freeze)({ sessionId, caller, instance, policy, records, health, ...(visible === undefined ? {} : { inputDecisionVisible: visible }),
        ...(scope === undefined ? {} : { inputProgressScope: scope }) });
}
function parseSessionSummaryBatch(value) {
    const raw = (0, validation_js_1.record)(value, 'session summary batch', ['rows']);
    const rows = summaryArray(raw.rows, 'summary rows', exports.SUMMARY_BATCH_LIMIT).map((value) => {
        const row = (0, validation_js_1.record)(value, 'summary result'), sessionId = (0, validation_js_1.id)(row.sessionId, 'summary result sessionId');
        if (row.status === 'current') {
            (0, validation_js_1.record)(row, 'current summary', ['sessionId', 'status', 'version', 'summary']);
            const summary = parseSessionSummary(row.summary);
            if (summary.sessionId !== sessionId)
                (0, validation_js_1.invalid)('summary result belongs to another session');
            return { sessionId, status: 'current', version: summaryVersion(row.version), summary };
        }
        if (row.status === 'unchanged') {
            (0, validation_js_1.record)(row, 'unchanged summary', ['sessionId', 'status', 'version']);
            return { sessionId, status: 'unchanged', version: summaryVersion(row.version) };
        }
        (0, validation_js_1.record)(row, 'unavailable summary', ['sessionId', 'status', 'reason']);
        if (row.status !== 'unavailable')
            (0, validation_js_1.invalid)('unsupported summary result status');
        return { sessionId, status: 'unavailable', reason: (0, validation_js_1.id)(row.reason, 'summary unavailable reason') };
    });
    if (new Set(rows.map(row => row.sessionId)).size !== rows.length)
        (0, validation_js_1.invalid)('duplicate summary result session');
    return (0, validation_js_1.freeze)({ rows });
}
/** Current input-dock facts only: counts and display labels, not actionable records or window rows. */
exports.INPUT_PROGRESS_RESPONSE_LIMIT = 64 * 1024;
const taskProgressKeys = ['unmarked', 'not-started', 'in-progress', 'blocked', 'delivered'];
function progressLabel(value) {
    if (typeof value !== 'string' || value.trim().length === 0 || value.length > 65536 || value.includes('\0'))
        (0, validation_js_1.invalid)('invalid progress label');
    return value;
}
const usageKeys = ['capacity', 'used', 'available', 'overcommitted', 'overage', 'gap'];
function parseProgressUsage(row) {
    const nonnegative = (value) => value === null ? null : (0, validation_js_1.revision)(value, 'progress usage');
    const gap = row.gap;
    if (gap !== null && (typeof gap !== 'number' || !Number.isSafeInteger(gap) || Object.is(gap, -0)))
        (0, validation_js_1.invalid)('invalid progress gap');
    return { capacity: nonnegative(row.capacity), used: (0, validation_js_1.revision)(row.used, 'progress used'), available: nonnegative(row.available),
        overcommitted: (0, validation_js_1.boolean)(row.overcommitted, 'progress overcommitted'), overage: nonnegative(row.overage), gap };
}
function parseInputProgress(value) {
    const raw = (0, validation_js_1.record)(value, 'input progress', ['sessionId', 'caller', 'instance', 'policy', 'policyGrants', 'scope', 'records', 'windows', 'ownerDecisionPolicy', 'health', 'team', 'deliveryMap']);
    const identity = parseSummaryIdentity(raw);
    const team = parseTeamSummary(raw.team, false);
    if (team?.role === 'lead' && identity.sessionId !== identity.instance.ownerSessionId
        || team?.role === 'member' && identity.sessionId === identity.instance.ownerSessionId)
        (0, validation_js_1.invalid)('team role and session identity disagree');
    if (!identity.policy.collaborationEnabled || !identity.policy.display.inputSummary)
        (0, validation_js_1.invalid)('input progress requires current display permission');
    const grants = (0, validation_js_1.record)(raw.policyGrants, 'progress grants', ['revision']);
    const policyGrants = { revision: (0, validation_js_1.revision)(grants.revision, 'progress grant revision') };
    const s = (0, validation_js_1.record)(raw.scope, 'progress scope');
    let scope;
    if (s.kind === 'coordinator') {
        (0, validation_js_1.record)(s, 'progress coordinator scope', ['kind']);
        scope = { kind: s.kind };
    }
    else {
        (0, validation_js_1.record)(s, 'progress assigned scope', ['kind', 'workflowId', 'ticketIds']);
        if (s.kind !== 'assigned')
            (0, validation_js_1.invalid)('invalid progress scope');
        const workflowId = s.workflowId === null ? null : (0, validation_js_1.id)(s.workflowId, 'progress assigned workflow');
        const ticketIds = summaryArray(s.ticketIds, 'progress assigned tickets', exports.INPUT_PROGRESS_RESPONSE_LIMIT).map(value => (0, validation_js_1.id)(value, 'progress ticket'));
        if ((workflowId === null && ticketIds.length !== 0) || new Set(ticketIds).size !== ticketIds.length)
            (0, validation_js_1.invalid)('inconsistent progress assignment');
        scope = { kind: s.kind, workflowId, ticketIds };
    }
    const num = (value) => (0, validation_js_1.revision)(value, 'progress count or revision');
    let records = null;
    if (raw.records !== null) {
        const r = (0, validation_js_1.record)(raw.records, 'progress records', ['summary', 'workflows', 'needsRecordCheck']);
        const summary = (0, validation_js_1.record)(r.summary, 'progress counts', ['countingScope', 'totalTickets', 'totalTaskReferences', 'pendingUserDecisionCount', 'awaitingImplementationCount']);
        const countingScope = scope.kind === 'coordinator' ? 'instance' : 'assignment';
        if (summary.countingScope !== countingScope)
            (0, validation_js_1.invalid)('progress counts do not belong to the authorized scope');
        const workflows = summaryArray(r.workflows, 'progress workflows', exports.INPUT_PROGRESS_RESPONSE_LIMIT).map(value => {
            const w = (0, validation_js_1.record)(value, 'progress workflow', ['workflowId', 'lastActivity', 'ticketCount', 'referenceCount', 'axes', 'progressCounts']);
            const workflowId = (0, validation_js_1.id)(w.workflowId, 'progress workflow');
            if (scope.kind === 'assigned' && workflowId !== scope.workflowId)
                (0, validation_js_1.invalid)('progress workflow exceeds the authorized scope');
            const axes = summaryArray(w.axes, 'progress axes', 64).map((value) => {
                const a = (0, validation_js_1.record)(value, 'progress axis', ['axisKey', 'label', 'counting', 'unreported', 'statuses']);
                if (a.counting !== 'exclusive' && a.counting !== 'overlapping')
                    (0, validation_js_1.invalid)('invalid progress axis counting');
                const statuses = summaryArray(a.statuses, 'progress statuses', 64).map(value => {
                    const status = (0, validation_js_1.record)(value, 'progress status', ['statusKey', 'label', 'count']);
                    return { statusKey: (0, validation_js_1.id)(status.statusKey, 'progress status'), label: progressLabel(status.label), count: num(status.count) };
                });
                return { axisKey: (0, validation_js_1.id)(a.axisKey, 'progress axis'), label: progressLabel(a.label), counting: a.counting, unreported: num(a.unreported), statuses };
            });
            const referenceCount = num(w.referenceCount);
            let progressCounts;
            if (w.progressCounts !== undefined) {
                const c = (0, validation_js_1.record)(w.progressCounts, 'task reference progress counts', taskProgressKeys);
                progressCounts = { unmarked: num(c.unmarked), 'not-started': num(c['not-started']), 'in-progress': num(c['in-progress']), blocked: num(c.blocked), delivered: num(c.delivered) };
                if (taskProgressKeys.reduce((sum, key) => sum + progressCounts[key], 0) !== referenceCount)
                    (0, validation_js_1.invalid)('inconsistent task reference progress counts');
            }
            return { workflowId, lastActivity: num(w.lastActivity), ticketCount: num(w.ticketCount), referenceCount, axes, ...(progressCounts === undefined ? {} : { progressCounts }) };
        });
        records = { summary: { countingScope, totalTickets: num(summary.totalTickets), totalTaskReferences: num(summary.totalTaskReferences),
                pendingUserDecisionCount: num(summary.pendingUserDecisionCount), awaitingImplementationCount: num(summary.awaitingImplementationCount) },
            workflows, needsRecordCheck: (0, validation_js_1.boolean)(r.needsRecordCheck, 'progress record check') };
    }
    let windows = null;
    if (raw.windows !== null) {
        const w = (0, validation_js_1.record)(raw.windows, 'progress windows', ['T', 'S']);
        const T = parseProgressUsage((0, validation_js_1.record)(w.T, 'progress T', usageKeys));
        const s = (0, validation_js_1.record)(w.S, 'progress S', [...usageKeys, 'countKnown', 'depth']);
        const usage = parseProgressUsage(s);
        const d = s.depth === null ? null : (0, validation_js_1.record)(s.depth, 'progress depth', ['direct', 'deeper', 'unknown']);
        const depth = d === null ? null : { direct: num(d.direct), deeper: num(d.deeper), unknown: num(d.unknown) };
        if (depth !== null && depth.direct + depth.deeper + depth.unknown !== usage.used)
            (0, validation_js_1.invalid)('inconsistent progress S depth');
        windows = { T, S: { ...usage, countKnown: (0, validation_js_1.boolean)(s.countKnown, 'progress native count known'), depth } };
    }
    let ownerDecisionPolicy;
    if (raw.ownerDecisionPolicy !== undefined) {
        const p = (0, validation_js_1.record)(raw.ownerDecisionPolicy, 'progress recommendation', ['status', 'expiresAt']);
        if (p.status !== 'active' && p.status !== 'disabled' && p.status !== 'expired' && p.status !== 'unknown' && p.status !== 'feature-disabled')
            (0, validation_js_1.invalid)('invalid progress recommendation status');
        ownerDecisionPolicy = { status: p.status, expiresAt: p.expiresAt === null ? null : num(p.expiresAt) };
    }
    const health = summaryArray(raw.health, 'progress coverage', 2).map(value => {
        const h = (0, validation_js_1.record)(value, 'progress health row', ['scope', 'status', 'reason']);
        if ((h.scope !== 'records' && h.scope !== 'windows') || h.status !== 'unknown')
            (0, validation_js_1.invalid)('invalid progress coverage');
        return { scope: h.scope, status: h.status, reason: (0, validation_js_1.id)(h.reason, 'progress unknown reason') };
    });
    const decisions = identity.policy.decisionOnly === true;
    if (decisions && (windows !== null || team !== undefined || identity.sessionId !== identity.instance.ownerSessionId || records?.workflows.length))
        (0, validation_js_1.invalid)('unexpected decision-only progress data');
    if ((records === null ? 1 : 0) !== health.filter(h => h.scope === 'records').length
        || (!decisions && windows === null ? 1 : 0) !== health.filter(h => h.scope === 'windows').length)
        (0, validation_js_1.invalid)('inconsistent progress coverage');
    if ((team?.role === 'member' || team?.role === 'unknown') && (records !== null || windows !== null || ownerDecisionPolicy !== undefined))
        (0, validation_js_1.invalid)('unexpected team instrument data');
    let deliveryMap;
    if (raw.deliveryMap !== undefined) {
        if (team || decisions || scope.kind !== 'coordinator' || identity.sessionId !== identity.instance.ownerSessionId)
            (0, validation_js_1.invalid)('unexpected delivery map');
        const m = (0, validation_js_1.record)(raw.deliveryMap, 'delivery map counts', ['used', 'capacity', 'total', 'sources', 'progress']);
        const total = m.total === null ? null : num(m.total), used = m.used === null ? null : num(m.used);
        const capacity = m.capacity === null ? null : num(m.capacity);
        if ((total === null) !== (used === null) || used !== null && used > total || capacity === 0)
            (0, validation_js_1.invalid)('inconsistent delivery map');
        const sources = summaryArray(m.sources, 'delivery sources', 8).map((value) => {
            const s = (0, validation_js_1.record)(value, 'delivery source', ['batch', 'source', 'status']);
            const source = { batch: (0, validation_js_1.id)(s.batch, 'delivery batch'), source: (0, validation_js_1.id)(s.source, 'delivery path') };
            if (s.status === undefined)
                return source;
            if (total !== null || s.status !== 'current' && s.status !== 'stale' && s.status !== 'unavailable')
                (0, validation_js_1.invalid)('invalid partial source status');
            return { ...source, status: s.status };
        });
        if (!sources.length || (total === null) !== (m.progress === null))
            (0, validation_js_1.invalid)('inconsistent delivery coverage');
        let progress = null;
        if (m.progress !== null) {
            const p = (0, validation_js_1.record)(m.progress, 'delivery progress', ['completed', 'inProgress', 'blocked']);
            const completed = num(p.completed), inProgress = num(p.inProgress), blocked = num(p.blocked);
            if (inProgress > used || used > inProgress + blocked || completed + inProgress + blocked > total)
                (0, validation_js_1.invalid)('inconsistent delivery progress');
            progress = { completed, inProgress, blocked };
        }
        deliveryMap = { used, capacity, total, sources, progress };
    }
    const result = { ...identity, ...(deliveryMap === undefined ? {} : { deliveryMap }), policyGrants, scope, records, windows, ...(ownerDecisionPolicy === undefined ? {} : { ownerDecisionPolicy }), health, ...(team === undefined ? {} : { team }) };
    // Exact JSON payload bytes, not a cap on transport framing or cold storage validation.
    const json = JSON.stringify(result);
    if (json.length > exports.INPUT_PROGRESS_RESPONSE_LIMIT || new TextEncoder().encode(json).byteLength > exports.INPUT_PROGRESS_RESPONSE_LIMIT)
        (0, validation_js_1.invalid)('input-progress-response-budget-exceeded');
    return (0, validation_js_1.freeze)(result);
}
function authoringRevision(value) {
    if (Object.is(value, -0))
        (0, validation_js_1.invalid)('authoring revision must be a lossless JSON number');
    return (0, validation_js_1.revision)(value, 'authoring revision');
}
function parseAuthoringRequest(value) {
    const row = (0, validation_js_1.record)(value, 'authoring request');
    const { action } = row;
    if (action === 'status') {
        (0, validation_js_1.record)(row, 'authoring status', ['action', 'sessionId']);
        return (0, validation_js_1.freeze)({ action, sessionId: (0, validation_js_1.id)(row.sessionId, 'sessionId') });
    }
    if (action === 'read') {
        (0, validation_js_1.record)(row, 'authoring read', ['action', 'workspaceId']);
        return (0, validation_js_1.freeze)({ action, workspaceId: (0, validation_js_1.id)(row.workspaceId, 'workspaceId') });
    }
    if (action !== 'arm' && action !== 'cancel')
        (0, validation_js_1.invalid)('unsupported authoring action');
    (0, validation_js_1.record)(row, 'authoring change', ['action', 'workspaceId', 'revision']);
    return (0, validation_js_1.freeze)({ action, workspaceId: (0, validation_js_1.id)(row.workspaceId, 'workspaceId'), revision: authoringRevision(row.revision) });
}
function parseAuthoringView(value) {
    const row = (0, validation_js_1.record)(value, 'authoring view', ['revision', 'pending', 'lastSessionId', 'active', 'uncertain']);
    if (row.active !== undefined && (row.pending !== false || row.lastSessionId !== undefined))
        (0, validation_js_1.invalid)('session status cannot include a workspace designation');
    if (row.uncertain !== undefined && (row.uncertain !== true || row.pending !== true))
        (0, validation_js_1.invalid)('only a pending designation may be uncertain');
    return (0, validation_js_1.freeze)({ revision: authoringRevision(row.revision), pending: (0, validation_js_1.boolean)(row.pending, 'pending'),
        ...(row.uncertain === true && { uncertain: true }),
        ...(row.lastSessionId === undefined ? {} : { lastSessionId: (0, validation_js_1.id)(row.lastSessionId, 'lastSessionId') }),
        ...(row.active === undefined ? {} : { active: (0, validation_js_1.boolean)(row.active, 'active') }) });
}
// Keep the original canonical order: stored grant and replay hashes depend on it.
exports.DELIVERY_LEGACY_RIGHTS = ['facts', 'link', 'report', 'inboxBody', 'inboxUpdate'];
exports.DELIVERY_RIGHTS = [...exports.DELIVERY_LEGACY_RIGHTS, 'propose', 'decide', 'delivery', 'inquire'];
exports.DELIVERY_SUBJECT_RIGHTS = {
    lead: exports.DELIVERY_RIGHTS,
    operator: [...exports.DELIVERY_LEGACY_RIGHTS, 'inquire'],
    member: ['facts', 'report', 'propose', 'delivery', 'inquire'],
};
exports.DELIVERY_PREREQUISITES = {
    propose: 'facts', decide: 'facts', delivery: 'facts', inquire: 'facts', link: 'facts', report: 'facts', inboxUpdate: 'inboxBody',
};
function responsibilityRead(action) {
    return action === 'get' || action === 'list' || action === 'capabilities' || action === 'inquire';
}
function parseDeliveryInput(value) {
    const input = (0, validation_js_1.record)(value, 'delivery input', ['sessionId', 'request']);
    return Object.freeze({ sessionId: (0, validation_js_1.id)(input.sessionId, 'sessionId'), request: parseHostJson(input.request) });
}
function parseInboxScope(value) {
    const input = (0, validation_js_1.record)(value, 'inbox scope', ['workspaceId']);
    return { workspaceId: nullableId(input.workspaceId, 'workspaceId') };
}
function parseInboxEdit(value) {
    const r = (0, validation_js_1.record)(value, 'inbox setting', ['workspaceId', 'expectedRevision', 'enabled']);
    const workspaceId = nullableId(r.workspaceId, 'workspaceId');
    return { workspaceId, expectedRevision: (0, validation_js_1.revision)(r.expectedRevision, 'expectedRevision'),
        enabled: workspaceId !== null && r.enabled === null ? null : (0, validation_js_1.boolean)(r.enabled, 'enabled') };
}
function parseDeliveryPolicy(value) {
    const row = (0, validation_js_1.record)(value, 'delivery policy', ['enabled', 'level', 'grants']);
    const grants = (0, validation_js_1.record)(row.grants, 'delivery grants', ['lead', 'operator', 'member']);
    function permissions(subject) {
        const list = (0, validation_js_1.array)(grants[subject], 'delivery permissions');
        const rights = exports.DELIVERY_RIGHTS.filter(right => list.includes(right));
        if (rights.length !== list.length || rights.some(right => !exports.DELIVERY_SUBJECT_RIGHTS[subject].includes(right)
            || exports.DELIVERY_PREREQUISITES[right] && !list.includes(exports.DELIVERY_PREREQUISITES[right])))
            (0, validation_js_1.invalid)('invalid delivery permissions');
        return rights;
    }
    if (row.level !== 'L0' && row.level !== 'L1')
        (0, validation_js_1.invalid)('invalid delivery level');
    return (0, validation_js_1.freeze)({ enabled: (0, validation_js_1.boolean)(row.enabled, 'enabled'), level: row.level,
        grants: { lead: permissions('lead'), operator: permissions('operator'), member: permissions('member') } });
}
function parseDeliveryPolicyEdit(value) {
    const row = (0, validation_js_1.record)(value, 'delivery policy edit', ['workspaceId', 'expectedRevision', 'policy', 'confirmed']);
    if (row.confirmed !== true)
        (0, validation_js_1.invalid)('explicit delivery authorization required');
    return { workspaceId: nullableId(row.workspaceId, 'workspaceId'), expectedRevision: (0, validation_js_1.revision)(row.expectedRevision, 'expectedRevision'),
        policy: row.policy === null ? null : parseDeliveryPolicy(row.policy), confirmed: true };
}
function observationToken(value) {
    if (typeof value !== 'string' || !/^[a-f0-9]{32}$/u.test(value))
        (0, validation_js_1.invalid)('invalid full observation token');
    return value;
}
function parseObservedSessionRequest(value) {
    const raw = (0, validation_js_1.record)(value, 'full observation request', ['sessionId', 'token']);
    return { sessionId: (0, validation_js_1.id)(raw.sessionId, 'sessionId'), ...(raw.token === undefined ? {} : { token: observationToken(raw.token) }) };
}
function parseObservedSessionEnvelope(value) {
    const raw = (0, validation_js_1.record)(value, 'full observation result');
    const sessionId = (0, validation_js_1.id)(raw.sessionId, 'sessionId');
    if (raw.status === 'unchanged') {
        (0, validation_js_1.record)(raw, 'unchanged full observation', ['status', 'sessionId', 'token']);
        return { status: 'unchanged', sessionId, token: observationToken(raw.token) };
    }
    if (raw.status !== 'current')
        (0, validation_js_1.invalid)('invalid full observation status');
    (0, validation_js_1.record)(raw, 'current full observation', ['status', 'sessionId', 'token', 'snapshot']);
    if (!Object.hasOwn(raw, 'snapshot'))
        (0, validation_js_1.invalid)('missing full observation snapshot');
    return { status: 'current', sessionId, token: raw.token === null ? null : observationToken(raw.token), snapshot: raw.snapshot };
}
function parseObservedSessionResult(value) {
    const result = parseObservedSessionEnvelope(value);
    return result.status === 'current' ? Object.freeze({ ...result, snapshot: parseHostJson(result.snapshot) }) : Object.freeze(result);
}
/** A complete lossless JSON boundary, not JSON.stringify-based repair. */
function hostJsonRepresentation(value, inspectImmutable = false) {
    const ancestors = new Set();
    let immutable = true;
    const visit = (input, depth) => {
        if (depth > 128)
            (0, validation_js_1.invalid)('remote JSON exceeds maximum depth');
        if (input === null || typeof input === 'string' || typeof input === 'boolean')
            return input;
        if (typeof input === 'number') {
            if (!Number.isFinite(input) || Object.is(input, -0))
                (0, validation_js_1.invalid)('remote number must be lossless JSON');
            return input;
        }
        if (typeof input !== 'object' || input === null)
            (0, validation_js_1.invalid)('remote value must be JSON data');
        if (ancestors.has(input))
            (0, validation_js_1.invalid)('remote JSON must not cycle');
        ancestors.add(input);
        // This is evidence gathered during strict validation, never permission to skip it.
        if (inspectImmutable && !Object.isFrozen(input))
            immutable = false;
        try {
            if (Array.isArray(input))
                return (0, validation_js_1.array)(input, 'remote array').map(entry => visit(entry, depth + 1));
            const raw = (0, validation_js_1.record)(input, 'remote object');
            return Object.fromEntries(Object.entries(raw).map(([key, entry]) => [key, visit(entry, depth + 1)]));
        }
        finally {
            ancestors.delete(input);
        }
    };
    return { value: (0, validation_js_1.freeze)(visit(value, 0)), immutable };
}
function parseHostJson(value) { return hostJsonRepresentation(value).value; }
/** Mount-local, weakly keyed representation cache. Only the strict validator above can
 * establish eligibility; a frozen root with mutable descendants never enters the cache.
 * One detached graph (no serialized string) lives at most as long as its source key.
 * Ordinary parseHostJson calls deliberately retain their validate-and-detach semantics. */
function createHostJsonRepresentation() {
    const representations = new WeakMap();
    return value => {
        const object = value !== null && typeof value === 'object' ? value : null;
        const prior = object === null ? undefined : representations.get(object);
        if (prior !== undefined)
            return prior;
        const parsed = hostJsonRepresentation(value, true);
        if (object !== null && parsed.immutable)
            representations.set(object, parsed.value);
        return parsed.value;
    };
}
function parsePolicyGrants(value) {
    const raw = (0, validation_js_1.record)(value, 'policy grants', ['schemaVersion', 'revision', 'grants']);
    if (raw.schemaVersion !== 1)
        (0, validation_js_1.invalid)('unsupported policy grant version');
    const grants = (0, validation_js_1.array)(raw.grants, 'policy grants').map(value => {
        const row = (0, validation_js_1.record)(value, 'policy grant', ['sessionId', 'enabled']);
        return { sessionId: (0, validation_js_1.id)(row.sessionId, 'grant sessionId'), enabled: (0, validation_js_1.boolean)(row.enabled, 'grant enabled') };
    });
    if (new Set(grants.map(row => row.sessionId)).size !== grants.length)
        (0, validation_js_1.invalid)('duplicate policy grant');
    return (0, validation_js_1.freeze)({ schemaVersion: 1, revision: (0, validation_js_1.revision)(raw.revision, 'grant revision'), grants });
}
/** Browser-safe equivalent of the window business command boundary, never execution receipts. */
function parseRemoteTicketWindow(value) {
    const r = (0, validation_js_1.record)(value, 'ticket window command');
    if (r.action !== 'reserve' && r.action !== 'release' && r.action !== 'reacquire')
        (0, validation_js_1.invalid)('ticket window commands must declare action "reserve", "release" or "reacquire"; there is no read action');
    (0, validation_js_1.record)(r, 'ticket window command', ['action', 'operationId', 'workflowId', 'localTicketId', ...(r.action === 'reserve' ? [] : ['generation'])]);
    const base = { operationId: (0, validation_js_1.id)(r.operationId, 'operationId'), workflowId: (0, validation_js_1.id)(r.workflowId, 'workflowId'), localTicketId: (0, validation_js_1.id)(r.localTicketId, 'localTicketId') };
    if (r.action === 'reserve')
        return (0, validation_js_1.freeze)({ ...base, action: 'reserve' });
    const generation = (0, validation_js_1.revision)(r.generation, 'generation');
    if (generation < 1)
        (0, validation_js_1.invalid)('generation must be positive');
    return (0, validation_js_1.freeze)({ ...base, action: r.action, generation });
}
function parseResourceAction(value) {
    const raw = (0, validation_js_1.record)(parseHostJson(value), 'resource action');
    const target = () => (0, validation_js_1.id)(raw.resourceId, 'resourceId');
    const text = (value, where) => { if (typeof value !== 'string' || value.length > 16384 || value.includes('\0'))
        (0, validation_js_1.invalid)(where + ' must be bounded text'); return value; };
    const absolute = (value) => { const path = text(value, 'resource path'); if (!(path.startsWith('/') || /^[A-Za-z]:/u.test(path) && (path[2] === '/' || path.charCodeAt(2) === 92)))
        (0, validation_js_1.invalid)('resource path must be absolute'); return path; };
    switch (raw.action) {
        case 'create': {
            (0, validation_js_1.record)(raw, 'create resource', ['action', 'spec']);
            const spec = (0, validation_js_1.record)(raw.spec, 'worktree spec', ['repositoryPath', 'root', 'name', 'startPoint']);
            return (0, validation_js_1.freeze)({ action: 'create', spec: { repositoryPath: absolute(spec.repositoryPath), root: absolute(spec.root), name: (0, validation_js_1.id)(spec.name, 'name'), startPoint: (0, validation_js_1.id)(spec.startPoint, 'startPoint') } });
        }
        case 'borrow':
            (0, validation_js_1.record)(raw, 'borrow resource', ['action', 'path']);
            return (0, validation_js_1.freeze)({ action: 'borrow', path: absolute(raw.path) });
        case 'read':
        case 'retain':
        case 'actual-retire':
            (0, validation_js_1.record)(raw, 'resource target', ['action', 'resourceId']);
            return (0, validation_js_1.freeze)({ action: raw.action, resourceId: target() });
        case 'update-business': {
            (0, validation_js_1.record)(raw, 'resource business', ['action', 'resourceId', 'business']);
            const business = (0, validation_js_1.record)(raw.business, 'resource business value', ['status', 'disposition', 'followup']);
            return (0, validation_js_1.freeze)({ action: 'update-business', resourceId: target(), business: Object.fromEntries(Object.entries(business).map(([key, value]) => [key, text(value, key)])) });
        }
        case 'request-retire': {
            (0, validation_js_1.record)(raw, 'retire resource', ['action', 'resourceId', 'disposition']);
            const d = (0, validation_js_1.record)(raw.disposition, 'retire disposition', ['kind', 'branch', 'expectedFactsDigest', 'explanation', 'expectedBranchOid']);
            if (d.kind !== 'remove-clean' && d.kind !== 'discard')
                (0, validation_js_1.invalid)('explicit retire disposition required');
            if (d.branch !== 'keep' && d.branch !== 'delete-owned')
                (0, validation_js_1.invalid)('explicit branch disposition required');
            if (d.expectedBranchOid !== undefined && (typeof d.expectedBranchOid !== 'string' || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u.test(d.expectedBranchOid)))
                (0, validation_js_1.invalid)('invalid expected branch OID');
            return (0, validation_js_1.freeze)({ action: 'request-retire', resourceId: target(), disposition: { kind: d.kind, branch: d.branch,
                    ...(d.expectedFactsDigest === undefined ? {} : { expectedFactsDigest: (0, validation_js_1.id)(d.expectedFactsDigest, 'expectedFactsDigest') }),
                    ...(d.explanation === undefined ? {} : { explanation: text(d.explanation, 'explanation') }),
                    ...(d.expectedBranchOid === undefined ? {} : { expectedBranchOid: d.expectedBranchOid }) } });
        }
        default: return (0, validation_js_1.invalid)('unsupported resource action; program receipts are not wire operations');
    }
}
function strict(name, parse) { return { mode: 'strict', typeSymbol: exports.REMOTE_NAMESPACE + '#' + name, create: () => ({ parse }) }; }
const sessionCodec = strict('SessionId', value => (0, validation_js_1.id)(value, 'sessionId'));
const jsonCodec = strict('Json', parseHostJson);
const revisionCodec = strict('Revision', value => (0, validation_js_1.revision)(value, 'expectedRevision'));
function descriptor(method, parameters, result) {
    return { id: '@lmgatex/dsh-workflows#' + exports.REMOTE_NAMESPACE + '/' + method, service: exports.REMOTE_NAMESPACE, namespace: exports.REMOTE_NAMESPACE, method,
        invocation: { kind: 'direct' }, parameters: parameters.map(([name, codec]) => ({ name, wire: name, source: 'json', codec })), result,
        ...((deliveryMethods.some(name => name === method) || method === 'readSession' || method === 'readObservedSession' || method === 'readSummaries' || method === 'readInputProgress' || method === 'readSupervision' || method === 'historyAction') ? { cancellation: { parameter: 'signal' } } : {}) };
}
/** The same strict contract is registered on Host and selected by Client $mount. */
exports.REMOTE_CONTRIBUTION = Object.freeze({
    package: '@lmgatex/dsh-workflows',
    descriptors: Object.freeze([
        descriptor('workflows', [['request', strict('WorkflowRequest', contract_js_1.parseWorkflowRequest)]], jsonCodec),
        descriptor('authoringSession', [['request', strict('AuthoringRequest', parseAuthoringRequest)]], strict('AuthoringView', parseAuthoringView)),
        ...deliveryMethods.map(method => descriptor(method, [['input', strict('DeliveryInput', parseDeliveryInput)]], jsonCodec)),
        descriptor('readDeliveryPolicy', [['input', strict('InboxScope', parseInboxScope)]], jsonCodec),
        descriptor('saveDeliveryPolicy', [['input', strict('DeliveryPolicyEdit', parseDeliveryPolicyEdit)]], jsonCodec),
        descriptor('readInboxSettings', [['input', strict('InboxScope', parseInboxScope)]], jsonCodec),
        descriptor('saveInboxSettings', [['input', strict('InboxEdit', parseInboxEdit)]], jsonCodec),
        descriptor('readLoader', [], jsonCodec),
        descriptor('readLoaderImpact', [], jsonCodec),
        descriptor('saveLoader', [['next', strict('Boolean', value => (0, validation_js_1.boolean)(value, 'next'))]], jsonCodec),
        descriptor('readPolicy', [], strict('PolicySnapshot', policy_js_1.parsePolicySnapshot)),
        descriptor('savePolicy', [['intent', strict('PolicyIntent', policy_js_1.parsePolicyIntent)], ['expectedRevision', revisionCodec]], strict('PolicySnapshot', policy_js_1.parsePolicySnapshot)),
        descriptor('readSupervisionConfig', [], strict('SupervisionConfigSnapshot', supervision_config_js_1.parseSupervisionConfigSnapshot)),
        descriptor('saveSupervisionConfig', [['intent', strict('SupervisionConfigIntent', supervision_config_js_1.parseSupervisionConfigIntent)], ['expectedRevision', revisionCodec]], strict('SupervisionConfigSnapshot', supervision_config_js_1.parseSupervisionConfigSnapshot)),
        descriptor('readSupervision', [['sessionId', sessionCodec]], jsonCodec),
        descriptor('listWorkspaces', [], jsonCodec), descriptor('readSession', [['sessionId', sessionCodec]], jsonCodec),
        descriptor('readSummaries', [['request', strict('SessionSummaryRequest', parseSessionSummaryRequest)]], strict('SessionSummaryBatch', parseSessionSummaryBatch)),
        descriptor('readInputProgress', [['sessionId', sessionCodec]], strict('InputProgress', parseInputProgress)),
        descriptor('applyInstrument', [['sessionId', sessionCodec], ['command', strict('InstrumentCommand', instrument_state_js_1.parseInstrumentCommand)]], jsonCodec),
        descriptor('applyTicketWindow', [['sessionId', sessionCodec], ['command', strict('TicketWindowCommand', parseRemoteTicketWindow)]], jsonCodec),
        descriptor('resourceAction', [['sessionId', sessionCodec], ['request', strict('ResourceAction', parseResourceAction)]], jsonCodec),
        descriptor('historyAction', [['sessionId', sessionCodec], ['request', jsonCodec]], jsonCodec),
        descriptor('worktreeAction', [['sessionId', sessionCodec], ['request', jsonCodec]], jsonCodec),
        descriptor('readObservedSession', [['request', strict('ObservedSessionRequest', parseObservedSessionRequest)]], strict('ObservedSessionResult', parseObservedSessionResult)),
        descriptor('grantPolicy', [['sessionId', sessionCodec], ['enabled', strict('Boolean', value => (0, validation_js_1.boolean)(value, 'enabled'))], ['expectedRevision', revisionCodec]], strict('PolicyGrants', parsePolicyGrants)),
    ]),
});

},
"src/controls/supervision-audit.ts":function(require,module,exports){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SUPERVISION_SEVERITIES = exports.SUPERVISION_VERDICTS = exports.SUPERVISION_TRIGGERS = void 0;
exports.initialSupervisionDocument = initialSupervisionDocument;
exports.parseSupervisionDocument = parseSupervisionDocument;
exports.hasSupervisionDeliveryEvidence = hasSupervisionDeliveryEvidence;
exports.decideSupervisionTrigger = decideSupervisionTrigger;
exports.deterministicReview = deterministicReview;
exports.makeSupervisionEpisode = makeSupervisionEpisode;
exports.withSupervisionEpisode = withSupervisionEpisode;
exports.supervisionAgentText = supervisionAgentText;
const validation_js_1 = require("./validation.js");
exports.SUPERVISION_TRIGGERS = ['scheduled', 'suspicion'];
exports.SUPERVISION_VERDICTS = ['on-track', 'suspicion', 'uncertain'];
exports.SUPERVISION_SEVERITIES = ['info', 'concern', 'alert'];
const MAX_EPISODES = 2000;
const hour = 60 * 60 * 1000;
function dayKey(at) { return new Date(at).toISOString().slice(0, 10); }
function hourKey(at) { return new Date(at).toISOString().slice(0, 13); }
function integer(value, where, minimum, maximum) {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < minimum || value > maximum)
        (0, validation_js_1.invalid)(where + ' must be an integer between ' + minimum + ' and ' + maximum);
    return value;
}
function text(value, where, maximum = 2048) {
    if (typeof value !== 'string' || value.length > maximum || value.includes('\u0000'))
        (0, validation_js_1.invalid)(where + ' must be bounded text');
    return value;
}
function parseEvidence(value) {
    const raw = (0, validation_js_1.record)(value, 'supervision evidence', ['events', 'productWrites', 'supportWrites', 'productFiles', 'supportFiles', 'noProductHours', 'rootsConfigured']);
    const files = (key) => {
        const rows = (0, validation_js_1.array)(raw[key], 'supervision ' + key).map((row, index) => text(row, 'supervision ' + key + '[' + index + ']', 512));
        if (rows.length > 100 || new Set(rows).size !== rows.length)
            (0, validation_js_1.invalid)('supervision ' + key + ' must be bounded unique paths');
        return (0, validation_js_1.freeze)(rows);
    };
    return (0, validation_js_1.freeze)({
        events: integer(raw.events, 'supervision events', 0, 1_000_000),
        productWrites: integer(raw.productWrites, 'supervision productWrites', 0, 1_000_000),
        supportWrites: integer(raw.supportWrites, 'supervision supportWrites', 0, 1_000_000),
        productFiles: files('productFiles'), supportFiles: files('supportFiles'),
        noProductHours: raw.noProductHours === null ? null : (() => { const n = raw.noProductHours; if (typeof n !== 'number' || !Number.isFinite(n) || n < 0 || n > 100000)
            (0, validation_js_1.invalid)('supervision noProductHours must be null or a non-negative number'); return n; })(),
        rootsConfigured: (0, validation_js_1.boolean)(raw.rootsConfigured, 'supervision rootsConfigured'),
    });
}
function parseEpisode(value) {
    const raw = (0, validation_js_1.record)(value, 'supervision episode', ['episodeId', 'ownerSessionId', 'ticketId', 'research', 'at', 'trigger', 'verdict', 'severity', 'observed', 'possibleIssue', 'confidence', 'delivery', 'evidence']);
    if (!exports.SUPERVISION_TRIGGERS.includes(raw.trigger))
        (0, validation_js_1.invalid)('supervision trigger is invalid');
    if (!exports.SUPERVISION_VERDICTS.includes(raw.verdict))
        (0, validation_js_1.invalid)('supervision verdict is invalid');
    if (!exports.SUPERVISION_SEVERITIES.includes(raw.severity))
        (0, validation_js_1.invalid)('supervision severity is invalid');
    if (!['none', 'card', 'card+agent'].includes(raw.delivery))
        (0, validation_js_1.invalid)('supervision delivery is invalid');
    return (0, validation_js_1.freeze)({
        episodeId: (0, validation_js_1.id)(raw.episodeId, 'supervision episodeId'), ownerSessionId: (0, validation_js_1.id)(raw.ownerSessionId, 'supervision ownerSessionId'),
        ticketId: raw.ticketId === undefined || raw.ticketId === null ? null : (0, validation_js_1.id)(raw.ticketId, 'supervision ticketId'),
        research: raw.research === undefined ? false : (0, validation_js_1.boolean)(raw.research, 'supervision research'), at: (0, validation_js_1.revision)(raw.at, 'supervision at'),
        trigger: raw.trigger, verdict: raw.verdict, severity: raw.severity,
        observed: text(raw.observed, 'supervision observed', 4096), possibleIssue: text(raw.possibleIssue, 'supervision possibleIssue', 2048),
        confidence: (() => { const n = raw.confidence; if (typeof n !== 'number' || !Number.isFinite(n) || n < 0 || n > 1)
            (0, validation_js_1.invalid)('supervision confidence must be 0..1'); return n; })(),
        delivery: raw.delivery, evidence: parseEvidence(raw.evidence),
    });
}
function initialSupervisionDocument(ownerSessionId, workspaceId, now) {
    return (0, validation_js_1.freeze)({ schemaVersion: 1, revision: 0, ownerSessionId: (0, validation_js_1.id)(ownerSessionId, 'ownerSessionId'), workspaceId: (0, validation_js_1.id)(workspaceId, 'workspaceId'),
        createdAt: now, lastScheduledAt: now, lastSuspicionAt: null, consecutiveOnTrack: 0, backoffUntil: null,
        hourKey: hourKey(now), hourCalls: 0, dailyKey: dayKey(now), dailyCalls: 0, dailyTokens: 0, episodes: [] });
}
function parseSupervisionDocument(value) {
    const raw = (0, validation_js_1.record)(value, 'supervision document', ['schemaVersion', 'revision', 'ownerSessionId', 'workspaceId', 'createdAt', 'lastScheduledAt', 'lastSuspicionAt', 'consecutiveOnTrack', 'backoffUntil', 'hourKey', 'hourCalls', 'dailyKey', 'dailyCalls', 'dailyTokens', 'episodes']);
    if (raw.schemaVersion !== 1)
        (0, validation_js_1.invalid)('unsupported supervision schemaVersion');
    const episodes = (0, validation_js_1.array)(raw.episodes, 'supervision episodes').map(parseEpisode);
    if (episodes.length > MAX_EPISODES)
        (0, validation_js_1.invalid)('supervision episode budget exceeded');
    return (0, validation_js_1.freeze)({
        schemaVersion: 1, revision: (0, validation_js_1.revision)(raw.revision, 'supervision revision'), ownerSessionId: (0, validation_js_1.id)(raw.ownerSessionId, 'ownerSessionId'),
        workspaceId: (0, validation_js_1.id)(raw.workspaceId, 'workspaceId'), createdAt: (0, validation_js_1.revision)(raw.createdAt, 'supervision createdAt'),
        lastScheduledAt: (0, validation_js_1.revision)(raw.lastScheduledAt, 'supervision lastScheduledAt'),
        lastSuspicionAt: raw.lastSuspicionAt === null ? null : (0, validation_js_1.revision)(raw.lastSuspicionAt, 'supervision lastSuspicionAt'),
        consecutiveOnTrack: integer(raw.consecutiveOnTrack, 'supervision consecutiveOnTrack', 0, 100000),
        backoffUntil: raw.backoffUntil === null ? null : (0, validation_js_1.revision)(raw.backoffUntil, 'supervision backoffUntil'),
        hourKey: text(raw.hourKey, 'supervision hourKey', 13), hourCalls: integer(raw.hourCalls, 'supervision hourCalls', 0, 100000),
        dailyKey: text(raw.dailyKey, 'supervision dailyKey', 10), dailyCalls: integer(raw.dailyCalls, 'supervision dailyCalls', 0, 100000),
        dailyTokens: integer(raw.dailyTokens, 'supervision dailyTokens', 0, 100_000_000),
        episodes: (0, validation_js_1.freeze)(episodes),
    });
}
function hasSupervisionSupportSurge(summary, settings, now) {
    const fast = summary.fastSupport;
    return fast !== undefined && fast.minutes === settings.fastWindowMinutes && fast.filesAfterProduct !== null
        && summary.lastProductAt !== null && now - Date.parse(summary.lastProductAt) >= settings.fastWindowMinutes * 60_000
        && fast.filesAfterProduct >= settings.supportWriteThreshold;
}
/** A short support surge is not authority to push an alert into the owner's input. */
function hasSupervisionDeliveryEvidence(summary, settings, now) {
    return summary.lastProductAt !== null && summary.supportFilesAfterProduct !== null
        && now - Date.parse(summary.lastProductAt) >= settings.delivery.alertMinNoProductHours * hour
        && summary.supportFiles.length >= settings.delivery.alertMinSupportFiles
        && summary.supportFilesAfterProduct >= settings.delivery.alertMinSupportFiles;
}
function decideSupervisionTrigger(document, settings, summary, now, ticketSuspicionMode, suspicionEvidence = summary) {
    if (document.backoffUntil !== null && now < document.backoffUntil)
        return null;
    const currentHourCalls = document.hourKey === hourKey(now) ? document.hourCalls : 0;
    const currentDailyCalls = document.dailyKey === dayKey(now) ? document.dailyCalls : 0;
    const currentDailyTokens = document.dailyKey === dayKey(now) ? document.dailyTokens : 0;
    const budgetAllows = currentHourCalls < settings.scheduledMaxPerHour && currentDailyCalls < settings.scheduledMaxPerDay && currentDailyTokens < settings.scheduledDailyTokenBudget;
    if (!budgetAllows)
        return null;
    const supportSurge = settings.suspicionMode === 'auto' && ticketSuspicionMode !== 'off' && suspicionEvidence !== null && hasSupervisionSupportSurge(suspicionEvidence, settings, now);
    const suspicionDue = supportSurge && (document.lastSuspicionAt === null || now - document.lastSuspicionAt >= settings.cooldownMinutes * 60 * 1000);
    if (suspicionDue)
        return 'suspicion';
    const scheduledDue = summary.events > 0 && now - document.lastScheduledAt >= settings.scheduledIntervalMinutes * 60 * 1000;
    if (scheduledDue)
        return 'scheduled';
    return null;
}
function deterministicReview(trigger, summary) {
    const observed = summary.productWrites + ' product write(s), ' + summary.supportWrites + ' support write(s), ' + summary.supportFiles.length + ' support file(s)' +
        (summary.noProductHours === null ? (summary.lastProductAt === null ? '; no product write observed.' : '; the current product-write gap is unknown.') : '; ' + summary.noProductHours + 'h since the last observed product write.');
    if (trigger === 'suspicion')
        return (0, validation_js_1.freeze)({ verdict: 'suspicion', severity: 'alert', observed,
            possibleIssue: '当前正在进行的工作可能偏离原票的交付方向，也可能只是必要的准备。', confidence: 0.55 });
    if (summary.supportOnly)
        return (0, validation_js_1.freeze)({ verdict: 'uncertain', severity: 'concern', observed,
            possibleIssue: '当前正在进行的工作可能偏向支撑材料，尚未看到产品交付写入，也可能仍在准备。', confidence: 0.35 });
    return (0, validation_js_1.freeze)({ verdict: 'on-track', severity: 'info', observed, possibleIssue: '当前观察未形成明确问题；仍需结合票面交付判断。', confidence: 0.2 });
}
function makeSupervisionEpisode(input) {
    const evidence = (0, validation_js_1.freeze)({ events: input.summary.events, productWrites: input.summary.productWrites,
        supportWrites: input.summary.supportWrites, productFiles: input.summary.productFiles.slice(0, 100), supportFiles: input.summary.supportFiles.slice(0, 100),
        noProductHours: input.summary.noProductHours, rootsConfigured: input.summary.rootsConfigured });
    return (0, validation_js_1.freeze)({ episodeId: input.document.ownerSessionId + ':' + input.now + ':' + input.trigger + ':' + input.document.episodes.length,
        ownerSessionId: input.document.ownerSessionId, ticketId: input.ticketId ?? null, research: input.research === true, at: input.now, trigger: input.trigger, verdict: input.review.verdict, severity: input.review.severity,
        observed: input.review.observed, possibleIssue: input.review.possibleIssue, confidence: input.review.confidence,
        delivery: input.delivery, evidence });
}
function withSupervisionEpisode(document, episode, settings, now, tokens = 0) {
    const cutoff = now - settings.episodeRetentionDays * 24 * hour;
    const episodes = [...document.episodes.filter(row => row.at >= cutoff), episode].slice(-Math.min(settings.episodeMaxEntries, MAX_EPISODES));
    const nextHour = document.hourKey === hourKey(now) ? document.hourCalls : 0;
    const nextDaily = document.dailyKey === dayKey(now) ? document.dailyCalls : 0;
    const nextTokens = document.dailyKey === dayKey(now) ? document.dailyTokens : 0;
    const onTrack = episode.verdict === 'on-track';
    const consecutive = onTrack ? Math.min(document.consecutiveOnTrack + 1, 100) : 0;
    return (0, validation_js_1.freeze)({
        ...document, revision: document.revision + 1, lastScheduledAt: episode.trigger === 'scheduled' ? now : document.lastScheduledAt,
        lastSuspicionAt: episode.trigger === 'suspicion' ? now : document.lastSuspicionAt, consecutiveOnTrack: consecutive,
        backoffUntil: onTrack ? now + Math.min(settings.cooldownMinutes * settings.backoffFactor, 24 * 60) * 60 * 1000 : null,
        hourKey: hourKey(now), hourCalls: nextHour + 1, dailyKey: dayKey(now), dailyCalls: nextDaily + 1,
        dailyTokens: nextTokens + Math.max(0, Math.floor(tokens)), episodes: (0, validation_js_1.freeze)(episodes),
    });
}
function supervisionAgentText(episode) {
    return '[监督提示 · 轻量模型，仅供参考]\n\n观察：' + episode.observed + '\n\n可能的问题：' + episode.possibleIssue +
        '\n\n建议：无需中断当前 subagents 的工作；结合现有任务与 spec 核对这些观察，是否需要额外检查及如何安排，由主代理按当前任务约定判断。本提示不要求新增子任务或派发，也不构成交付结论。';
}

},
"src/controls/supervision-config.ts":function(require,module,exports){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseSupervisionConfigDocument = exports.INITIAL_SUPERVISION_CONFIG = exports.SUPERVISION_DEFAULTS = exports.SUPERVISION_SUSPICION_MODES = exports.SUPERVISION_DELIVERY_MODES = exports.SUPERVISION_ROUTE_MODES = exports.SUPERVISION_START_MODES = exports.SUPERVISION_SCHEMA_VERSION = void 0;
exports.resolveSupervisionSettings = resolveSupervisionSettings;
exports.parseSupervisionConfigIntent = parseSupervisionConfigIntent;
exports.parseSupervisionConfigSnapshot = parseSupervisionConfigSnapshot;
exports.supervisionIntentOf = supervisionIntentOf;
exports.ownSupervisionLeaf = ownSupervisionLeaf;
exports.setSupervisionLeaf = setSupervisionLeaf;
const validation_js_1 = require("./validation.js");
exports.SUPERVISION_SCHEMA_VERSION = 1;
exports.SUPERVISION_START_MODES = ['ticket-held', 'first-support-surge'];
exports.SUPERVISION_ROUTE_MODES = ['inherit', 'explicit'];
exports.SUPERVISION_DELIVERY_MODES = ['card', 'card+agent-check'];
exports.SUPERVISION_SUSPICION_MODES = ['auto', 'off'];
exports.SUPERVISION_DEFAULTS = (0, validation_js_1.freeze)({
    enabled: false,
    scheduledIntervalMinutes: 60,
    scheduledMaxPerHour: 1,
    scheduledMaxPerDay: 24,
    scheduledDailyTokenBudget: 120000,
    rollingSummaryHours: 24,
    scheduledSummaryTopLanes: 4,
    suspicionStartMode: 'first-support-surge',
    suspicionMode: 'auto',
    checkIntervalMinutes: 20,
    noProgressChecks: 3,
    fastWindowMinutes: 90,
    supportWriteThreshold: 5,
    supportReadBackThreshold: 0.5,
    cooldownMinutes: 90,
    maxAuditsPer6h: 2,
    backoffFactor: 2,
    lazyCheck: true,
    dryRun: true,
    episodeRetentionDays: 30,
    episodeMaxEntries: 2000,
    reviewer: (0, validation_js_1.freeze)({ routeMode: 'inherit', provider: '', model: '', reasoningEffort: '', maxTokens: 2048, timeoutMs: 45000, toolRounds: 1 }),
    delivery: (0, validation_js_1.freeze)({ concern: 'card', alert: 'card+agent-check', alertMinNoProductHours: 4, alertMinSupportFiles: 10 }),
    softBudgetHours: null,
    deliverableRoots: (0, validation_js_1.freeze)([]),
    supportRoots: (0, validation_js_1.freeze)([]),
    excludeGlobs: (0, validation_js_1.freeze)([]),
});
exports.INITIAL_SUPERVISION_CONFIG = (0, validation_js_1.freeze)({
    schemaVersion: 1, revision: 0, defaults: {}, workspaceOverrides: {},
});
const TOP_KEYS = [
    'enabled', 'scheduledIntervalMinutes', 'scheduledMaxPerHour', 'scheduledMaxPerDay',
    'scheduledDailyTokenBudget', 'rollingSummaryHours', 'scheduledSummaryTopLanes', 'suspicionStartMode', 'suspicionMode', 'checkIntervalMinutes',
    'noProgressChecks', 'fastWindowMinutes', 'supportWriteThreshold', 'supportReadBackThreshold',
    'cooldownMinutes', 'maxAuditsPer6h', 'backoffFactor', 'lazyCheck', 'dryRun', 'episodeRetentionDays', 'episodeMaxEntries', 'reviewer',
    'delivery', 'softBudgetHours', 'deliverableRoots', 'supportRoots', 'excludeGlobs',
];
const REVIEWER_KEYS = ['routeMode', 'provider', 'model', 'reasoningEffort', 'maxTokens', 'timeoutMs', 'toolRounds'];
const DELIVERY_KEYS = ['concern', 'alert', 'alertMinNoProductHours', 'alertMinSupportFiles'];
function text(value, where, maximum = 256) {
    if (typeof value !== 'string' || value.length > maximum || value.trim() !== value || /[\u0000-\u001f\u007f]/u.test(value))
        (0, validation_js_1.invalid)(where + ' must be a bounded single-line string');
    return value;
}
function integer(value, where, minimum, maximum) {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < minimum || value > maximum)
        (0, validation_js_1.invalid)(where + ' must be an integer between ' + minimum + ' and ' + maximum);
    return value;
}
function decimal(value, where, minimum, maximum) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < minimum || value > maximum)
        (0, validation_js_1.invalid)(where + ' must be a number between ' + minimum + ' and ' + maximum);
    return value;
}
function oneOf(value, where, values) {
    if (typeof value !== 'string' || !values.includes(value))
        (0, validation_js_1.invalid)(where + ' must be one of ' + values.join(', '));
    return value;
}
function strings(value, where) {
    const rows = (0, validation_js_1.boundedArray)(value, where, 100).map((row, index) => {
        const parsed = text(row, where + '[' + index + ']', 512);
        if (parsed.length === 0)
            (0, validation_js_1.invalid)(where + ' entries must be non-empty');
        return parsed;
    });
    if (new Set(rows).size !== rows.length)
        (0, validation_js_1.invalid)(where + ' must not contain duplicates');
    return (0, validation_js_1.freeze)(rows);
}
function parseReviewerPatch(value, where) {
    const raw = (0, validation_js_1.record)(value, where, REVIEWER_KEYS);
    const result = {};
    if (Object.hasOwn(raw, 'routeMode'))
        result.routeMode = oneOf(raw.routeMode, where + '.routeMode', exports.SUPERVISION_ROUTE_MODES);
    if (Object.hasOwn(raw, 'provider'))
        result.provider = text(raw.provider, where + '.provider', 256);
    if (Object.hasOwn(raw, 'model'))
        result.model = text(raw.model, where + '.model', 256);
    if (Object.hasOwn(raw, 'reasoningEffort'))
        result.reasoningEffort = text(raw.reasoningEffort, where + '.reasoningEffort', 64);
    if (Object.hasOwn(raw, 'maxTokens'))
        result.maxTokens = integer(raw.maxTokens, where + '.maxTokens', 256, 8192);
    if (Object.hasOwn(raw, 'timeoutMs'))
        result.timeoutMs = integer(raw.timeoutMs, where + '.timeoutMs', 5000, 120000);
    if (Object.hasOwn(raw, 'toolRounds'))
        result.toolRounds = integer(raw.toolRounds, where + '.toolRounds', 0, 2);
    return result;
}
function parseDeliveryPatch(value, where) {
    const raw = (0, validation_js_1.record)(value, where, DELIVERY_KEYS);
    const result = {};
    if (Object.hasOwn(raw, 'concern'))
        result.concern = oneOf(raw.concern, where + '.concern', exports.SUPERVISION_DELIVERY_MODES);
    if (Object.hasOwn(raw, 'alert'))
        result.alert = oneOf(raw.alert, where + '.alert', exports.SUPERVISION_DELIVERY_MODES);
    if (Object.hasOwn(raw, 'alertMinNoProductHours'))
        result.alertMinNoProductHours = integer(raw.alertMinNoProductHours, where + '.alertMinNoProductHours', 1, 24);
    if (Object.hasOwn(raw, 'alertMinSupportFiles'))
        result.alertMinSupportFiles = integer(raw.alertMinSupportFiles, where + '.alertMinSupportFiles', 1, 100);
    return result;
}
function parsePatch(value, where) {
    const raw = (0, validation_js_1.record)(value, where, TOP_KEYS);
    const result = {};
    const bools = ['enabled', 'lazyCheck', 'dryRun'];
    for (const key of bools)
        if (Object.hasOwn(raw, key))
            result[key] = (0, validation_js_1.boolean)(raw[key], where + '.' + key);
    const ranges = [
        ['scheduledIntervalMinutes', 15, 240], ['scheduledMaxPerHour', 1, 4], ['scheduledMaxPerDay', 1, 24],
        ['scheduledDailyTokenBudget', 1000, 1000000], ['rollingSummaryHours', 1, 72], ['scheduledSummaryTopLanes', 1, 20], ['checkIntervalMinutes', 5, 60],
        ['noProgressChecks', 2, 12], ['fastWindowMinutes', 15, 180], ['supportWriteThreshold', 1, 100],
        ['cooldownMinutes', 15, 360], ['maxAuditsPer6h', 1, 12], ['backoffFactor', 1, 4],
        ['episodeRetentionDays', 1, 365], ['episodeMaxEntries', 100, 10000],
    ];
    for (const [key, minimum, maximum] of ranges)
        if (Object.hasOwn(raw, key)) {
            result[key] = integer(raw[key], where + '.' + key, minimum, maximum);
        }
    if (Object.hasOwn(raw, 'supportReadBackThreshold'))
        result.supportReadBackThreshold = decimal(raw.supportReadBackThreshold, where + '.supportReadBackThreshold', 0, 1);
    if (Object.hasOwn(raw, 'suspicionStartMode'))
        result.suspicionStartMode = oneOf(raw.suspicionStartMode, where + '.suspicionStartMode', exports.SUPERVISION_START_MODES);
    if (Object.hasOwn(raw, 'suspicionMode'))
        result.suspicionMode = oneOf(raw.suspicionMode, where + '.suspicionMode', exports.SUPERVISION_SUSPICION_MODES);
    if (Object.hasOwn(raw, 'reviewer')) {
        const reviewer = parseReviewerPatch(raw.reviewer, where + '.reviewer');
        if (Object.keys(reviewer).length > 0)
            result.reviewer = reviewer;
    }
    if (Object.hasOwn(raw, 'delivery')) {
        const delivery = parseDeliveryPatch(raw.delivery, where + '.delivery');
        if (Object.keys(delivery).length > 0)
            result.delivery = delivery;
    }
    if (Object.hasOwn(raw, 'softBudgetHours')) {
        result.softBudgetHours = raw.softBudgetHours === null ? null : integer(raw.softBudgetHours, where + '.softBudgetHours', 1, 720);
    }
    for (const key of ['deliverableRoots', 'supportRoots', 'excludeGlobs']) {
        if (Object.hasOwn(raw, key))
            result[key] = strings(raw[key], where + '.' + key);
    }
    return result;
}
function mergeSettings(defaults, override) {
    const reviewer = (0, validation_js_1.freeze)({
        ...exports.SUPERVISION_DEFAULTS.reviewer,
        ...(defaults.reviewer ?? {}),
        ...(override?.reviewer ?? {}),
    });
    const delivery = (0, validation_js_1.freeze)({
        ...exports.SUPERVISION_DEFAULTS.delivery,
        ...(defaults.delivery ?? {}),
        ...(override?.delivery ?? {}),
    });
    const merged = {
        ...exports.SUPERVISION_DEFAULTS,
        ...defaults,
        ...(override ?? {}),
        reviewer,
        delivery,
        deliverableRoots: override?.deliverableRoots ?? defaults.deliverableRoots ?? exports.SUPERVISION_DEFAULTS.deliverableRoots,
        supportRoots: override?.supportRoots ?? defaults.supportRoots ?? exports.SUPERVISION_DEFAULTS.supportRoots,
        excludeGlobs: override?.excludeGlobs ?? defaults.excludeGlobs ?? exports.SUPERVISION_DEFAULTS.excludeGlobs,
        softBudgetHours: override && Object.hasOwn(override, 'softBudgetHours') ? override.softBudgetHours ?? null
            : defaults && Object.hasOwn(defaults, 'softBudgetHours') ? defaults.softBudgetHours ?? null : null,
    };
    return (0, validation_js_1.freeze)(merged);
}
function resolveSupervisionSettings(snapshot, workspaceId) {
    if (workspaceId !== null)
        (0, validation_js_1.id)(workspaceId, 'workspaceId');
    return mergeSettings(snapshot.defaults, workspaceId === null ? undefined : snapshot.workspaceOverrides[workspaceId]);
}
function assertResolved(settings, where) {
    if (settings.reviewer.routeMode === 'explicit' && (settings.reviewer.provider.length === 0 || settings.reviewer.model.length === 0)) {
        (0, validation_js_1.invalid)(where + ': explicit reviewer route requires provider and model');
    }
}
function parseIntentRaw(value) {
    const raw = (0, validation_js_1.record)(value, 'supervision config intent', ['defaults', 'workspaceOverrides']);
    const overrides = (0, validation_js_1.record)(raw.workspaceOverrides, 'supervision workspaceOverrides');
    const entries = Object.entries(overrides).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, patch]) => {
        const workspace = (0, validation_js_1.id)(key, 'supervision workspace id');
        return [workspace, parsePatch(patch, 'supervision workspaceOverrides.' + workspace)];
    }).filter(([, patch]) => Object.keys(patch).length > 0);
    return (0, validation_js_1.freeze)({
        defaults: parsePatch(raw.defaults, 'supervision defaults'),
        workspaceOverrides: Object.fromEntries(entries),
    });
}
function parseSupervisionConfigIntent(value) {
    const parsed = parseIntentRaw(value);
    assertResolved(resolveSupervisionSettings(parsed, null), 'supervision defaults');
    for (const workspace of Object.keys(parsed.workspaceOverrides))
        assertResolved(resolveSupervisionSettings(parsed, workspace), 'supervision workspaceOverrides.' + workspace);
    return parsed;
}
function parseSupervisionConfigSnapshot(value) {
    const raw = (0, validation_js_1.record)(value, 'supervision config snapshot', ['schemaVersion', 'revision', 'defaults', 'workspaceOverrides']);
    if (raw.schemaVersion !== 1)
        (0, validation_js_1.invalid)('unsupported supervision schemaVersion');
    const parsed = parseSupervisionConfigIntent({ defaults: raw.defaults, workspaceOverrides: raw.workspaceOverrides });
    return (0, validation_js_1.freeze)({ schemaVersion: 1, revision: (0, validation_js_1.revision)(raw.revision, 'supervision revision'), ...parsed });
}
exports.parseSupervisionConfigDocument = parseSupervisionConfigSnapshot;
function supervisionIntentOf(snapshot) {
    return (0, validation_js_1.freeze)({ defaults: snapshot.defaults, workspaceOverrides: snapshot.workspaceOverrides });
}
function ownSupervisionLeaf(intent, workspaceId, field) {
    const patch = workspaceId === null ? intent.defaults : intent.workspaceOverrides[workspaceId];
    if (!patch)
        return undefined;
    const dot = field.indexOf('.');
    if (dot < 0)
        return patch[field];
    const group = field.slice(0, dot), key = field.slice(dot + 1);
    const nested = group === 'reviewer' ? patch.reviewer : patch.delivery;
    return nested ? nested[key] : undefined;
}
function setSupervisionLeaf(intent, workspaceId, field, value) {
    if (workspaceId !== null)
        (0, validation_js_1.id)(workspaceId, 'workspaceId');
    const next = JSON.parse(JSON.stringify(intent));
    const target = workspaceId === null ? next.defaults : (next.workspaceOverrides[workspaceId] ?? (next.workspaceOverrides[workspaceId] = {}));
    const dot = field.indexOf('.');
    if (dot < 0) {
        if (value === undefined)
            delete target[field];
        else
            target[field] = value;
    }
    else {
        const group = field.slice(0, dot), key = field.slice(dot + 1);
        const nested = target[group] ?? {};
        if (value === undefined)
            delete nested[key];
        else
            nested[key] = value;
        if (Object.keys(nested).length === 0)
            delete target[group];
        else
            target[group] = nested;
    }
    if (workspaceId !== null && Object.keys(target).length === 0)
        delete next.workspaceOverrides[workspaceId];
    // Structural parse catches wrong field types without requiring a complete explicit route while the user is typing.
    const parsed = parseIntentRaw(next);
    return parsed;
}

},
"src/controls/validation.ts":function(require,module,exports){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ControlsError = void 0;
exports.invalid = invalid;
exports.isPreCommitRejection = isPreCommitRejection;
exports.record = record;
exports.array = array;
exports.boundedArray = boundedArray;
exports.id = id;
exports.revision = revision;
exports.increment = increment;
exports.boolean = boolean;
exports.capacity = capacity;
exports.freeze = freeze;
exports.memoized = memoized;
/** Mechanical diagnostics only; never business blockers or approval requests. */
class ControlsError extends Error {
    code;
    name = 'ControlsError';
    constructor(code, message) {
        super(message);
        this.code = code;
    }
}
exports.ControlsError = ControlsError;
function invalid(message) {
    throw new ControlsError('invalid-input', message);
}
const PRE_COMMIT_REJECTIONS = new Set([
    'invalid-input', 'invalid-state', 'access-denied', 'feature-disabled', 'revision-conflict',
    'operation-conflict', 'concurrent-update', 'association-conflict', 'unknown-session', 'unknown-workspace',
]);
/** True when a tracked mutation rejected before it could start its durable write, so the
 * stored documents are unchanged. A pending-read frontier must not report unknown durability
 * for these; storage-uncertain and non-controls errors keep the persistence outcome unknown. */
function isPreCommitRejection(error) {
    return error instanceof ControlsError && PRE_COMMIT_REJECTIONS.has(error.code);
}
function record(value, where, keys) {
    if (value === null || typeof value !== 'object' || Array.isArray(value)
        || ![Object.prototype, null].includes(Object.getPrototypeOf(value)))
        invalid(where + ' must be a plain object');
    const result = Object.create(null);
    for (const key of Reflect.ownKeys(value)) {
        if (typeof key !== 'string' || (keys && !keys.includes(key)))
            invalid(where + ': unknown key ' + String(key) + (keys === undefined || keys.length === 0 ? '' : '; accepted keys: ' + keys.join(', ')));
        const descriptor = Object.getOwnPropertyDescriptor(value, key);
        if (!descriptor.enumerable || !Object.hasOwn(descriptor, 'value') || descriptor.value === undefined)
            invalid(where + ': field must be enumerable JSON data: ' + key);
        result[key] = descriptor.value;
    }
    return result;
}
/** Dense JSON arrays only: map must not silently skip holes that stringify as null. */
function array(value, where) {
    if (!Array.isArray(value))
        invalid(where + ' must be an array');
    for (const key of Reflect.ownKeys(value)) {
        if (key === 'length')
            continue;
        if (typeof key !== 'string' || !/^(0|[1-9][0-9]*)$/u.test(key) || Number(key) >= value.length)
            invalid(where + ': unexpected array field ' + String(key));
        const descriptor = Object.getOwnPropertyDescriptor(value, key);
        if (!Object.hasOwn(descriptor, 'value') || descriptor.value === undefined)
            invalid(where + ': array elements must be JSON data');
    }
    const result = [];
    for (let index = 0; index < value.length; index += 1) {
        if (!Object.hasOwn(value, index))
            invalid(where + ' must not contain sparse holes');
        result.push(value[index]);
    }
    return result;
}
/** Dense array with an element budget: a single accepted command must not inflate the durable document. */
function boundedArray(value, where, maximum) {
    const rows = array(value, where);
    if (rows.length > maximum)
        invalid(where + ' accepts at most ' + maximum + ' entries');
    return rows;
}
function id(value, where) {
    if (typeof value !== 'string' || value.trim() !== value || value.length === 0
        || value.length > 256 || /[\u0000-\u001f\u007f]/u.test(value))
        invalid(where + ' must be a non-empty opaque id');
    return value;
}
function revision(value, where) {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
        invalid(where + ' must be a non-negative safe integer');
    return value;
}
function increment(value) {
    return revision(value + 1, 'next revision');
}
function boolean(value, where) {
    if (typeof value !== 'boolean')
        invalid(where + ' must be boolean');
    return value;
}
function capacity(value, where) {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1)
        invalid(where + ' must be a positive safe integer');
    return value;
}
function freeze(value) {
    if (value !== null && typeof value === 'object') {
        for (const child of Object.values(value))
            freeze(child);
        Object.freeze(value);
    }
    return value;
}
/** Storage adapters validate, detach and freeze the documents they return. Parsing
 * the returned value again on every read re-walked a whole store per event: one
 * controls-document parse per tool event dominated CPU on a large workspace. Any
 * value a parser produced is registered by identity, so an unchanged document is
 * reused verbatim and an already-parsed document is never parsed twice.
 */
const parsedValues = new WeakMap();
function memoized(value, parse) {
    if (value !== null && typeof value === 'object') {
        const known = parsedValues.get(value);
        if (known !== undefined)
            return known;
    }
    const parsed = parse(value);
    if (parsed !== null && typeof parsed === 'object') {
        // A validated document is recognised wherever it is passed back in.
        parsedValues.set(parsed, parsed);
        // A frozen input is one of our own validated documents, so the same value
        // describes the same content; an unfrozen input is left uncached.
        if (Object.isFrozen(value))
            parsedValues.set(value, parsed);
    }
    return parsed;
}

},
"src/controls/versioned-storage.ts":function(require,module,exports){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MemoryVersionedStorage = void 0;
exports.immutableDocumentParser = immutableDocumentParser;
exports.registerVersionedTable = registerVersionedTable;
exports.versionedTableProof = versionedTableProof;
exports.versionedStorageProof = versionedStorageProof;
exports.createDomainVersionedStorage = createDomainVersionedStorage;
const validation_js_1 = require("./validation.js");
const immutableDocuments = new WeakSet();
/** Internal opt-in: the parser must validate and rebuild detached JSON, then deep
 * freeze its entire result. Only its exact outputs earn trust, never caller-owned
 * frozen values or a different parser’s outputs. The host’s domain retains its
 * schema transform output by identity, including inside the CAS callback.
 */
function immutableDocumentParser(parse) {
    const outputs = new WeakSet();
    return value => {
        if (value !== null && typeof value === 'object' && outputs.has(value))
            return value;
        const parsed = parse(value);
        outputs.add(parsed);
        immutableDocuments.add(parsed);
        return parsed;
    };
}
function snapshot(parse, value) {
    const parsed = parse(value);
    (0, validation_js_1.revision)(parsed.revision, 'document revision');
    // Validate before cloning; never turn malformed input into a valid document.
    // Detachment/freezing also protect callers of parsers that retain references.
    return immutableDocuments.has(parsed) ? parsed : (0, validation_js_1.freeze)(structuredClone(parsed));
}
function candidate(parse, expectedRevision, next) {
    (0, validation_js_1.revision)(expectedRevision, 'expected document revision');
    const parsed = snapshot(parse, next);
    if (parsed.revision !== (0, validation_js_1.increment)(expectedRevision))
        (0, validation_js_1.invalid)('CAS must advance document revision by exactly one');
    return parsed;
}
/** Explicitly NON-durable; never an automatic persistence fallback. */
class MemoryVersionedStorage {
    parse;
    value;
    constructor(parse, seed) {
        this.parse = parse;
        this.value = seed === undefined ? undefined : snapshot(parse, seed);
    }
    async read() {
        return this.value === undefined ? undefined : snapshot(this.parse, this.value);
    }
    async compareAndSwap(expectedRevision, next) {
        const parsed = candidate(this.parse, expectedRevision, next);
        if ((this.value?.revision ?? 0) !== expectedRevision)
            return false;
        this.value = parsed;
        return true;
    }
}
exports.MemoryVersionedStorage = MemoryVersionedStorage;
// Identity is the actual handle, not its generic document type or record key.
// Single-file backends can leave ALL rows uncertain after one rejected write.
const tables = new WeakMap();
const adapterProofs = new WeakMap();
const rowProofs = new WeakMap();
let nextRowProof = 0;
class CasConflict extends Error {
}
function tableContext(table) {
    let context = tables.get(table);
    if (context === undefined) {
        context = { tail: Promise.resolve(), uncertain: false, pending: new Map(), adapters: new Map() };
        tables.set(table, context);
    }
    return context;
}
/** @internal A validated multi-row adapter owns this table even before its first row is read. */
function registerVersionedTable(table) {
    tableContext(table);
}
function assertReadable(context) {
    if (context.uncertain)
        throw new validation_js_1.ControlsError('storage-uncertain', 'storage write outcome requires closing and reopening the domain');
}
/** Internal, synchronous lookup on an already-open, plugin-owned table. Undefined
 * means no proof capability; null means currently unprovable/unsafe. Never opens
 * a source, awaits a write, parses a body, or clears either storage failure latch. */
function versionedTableProof(table, key, healthOnly = false) {
    const context = tables.get(table);
    if (context === undefined)
        return undefined;
    if (context.uncertain || !healthOnly && context.pending.has(key))
        return null;
    try {
        const row = table.get(key);
        if (row === undefined || healthOnly)
            return 0;
        // This helper is used only on mounted, plugin-owned tables whose schemas already
        // deeply validate and detach rows. A top-level frozen foreign object is not that proof.
        if (row === null || typeof row !== 'object' || !Object.isFrozen(row))
            return null;
        let proof = rowProofs.get(row);
        if (proof === undefined) {
            proof = ++nextRowProof;
            rowProofs.set(row, proof);
        }
        return proof;
    }
    catch {
        return null;
    }
}
function versionedStorageProof(storage, healthOnly = false) {
    return storage === undefined ? undefined : adapterProofs.get(storage)?.(healthOnly);
}
/** Same handle/key/parser returns the same adapter. The table-wide chain also
 * serializes first-row put, while existing-row CAS runs INSIDE host update.
 * A fresh wrapper around an uncertain handle does not clear its failure latch.
 */
function createDomainVersionedStorage(table, key, parse) {
    (0, validation_js_1.id)(key, 'storage record key');
    const context = tableContext(table);
    const existing = context.adapters.get(key);
    if (existing) {
        if (existing.parse !== parse)
            (0, validation_js_1.invalid)('storage record key already uses a different document parser');
        // Parser identity establishes the cached adapter's document type.
        return existing.storage;
    }
    const shared = context;
    // Every read used to parse, structured-clone and deep-freeze the whole document.
    // Instrument polling reads the same revision many times per second, so the frozen
    // snapshot is retained and reused while the stored revision is unchanged; CAS above
    // advances the revision, which invalidates this cache automatically.
    let cached;
    const storage = {
        async read() {
            assertReadable(shared);
            const raw = table.get(key);
            if (raw === undefined)
                return undefined;
            const stored = typeof raw === 'object' && raw !== null ? raw.revision : undefined;
            if (cached !== undefined && stored === cached.revision)
                return cached;
            const value = snapshot(parse, raw);
            cached = value;
            return value;
        },
        compareAndSwap(expectedRevision, next) {
            assertReadable(shared);
            const parsed = candidate(parse, expectedRevision, next);
            shared.pending.set(key, (shared.pending.get(key) ?? 0) + 1);
            const result = shared.tail.then(async () => {
                assertReadable(shared);
                try {
                    if (table.get(key) === undefined) {
                        if (expectedRevision !== 0)
                            return false;
                        await table.put(key, parsed);
                        cached = parsed;
                        return true;
                    }
                    await table.update(key, current => {
                        if (snapshot(parse, current).revision !== expectedRevision)
                            throw new CasConflict();
                        return parsed;
                    });
                    cached = parsed;
                    return true;
                }
                catch (error) {
                    if (error instanceof CasConflict)
                        return false;
                    // I/O rejection may occur AFTER rename. Do not blindly overwrite
                    // potentially committed rows from the backend's old memory image.
                    shared.uncertain = true;
                    throw error;
                }
            }).finally(() => {
                const pending = shared.pending.get(key);
                if (pending === 1)
                    shared.pending.delete(key);
                else
                    shared.pending.set(key, pending - 1);
            });
            shared.tail = result.then(() => undefined, () => undefined);
            return result;
        },
    };
    adapterProofs.set(storage, healthOnly => versionedTableProof(table, key, healthOnly));
    shared.adapters.set(key, { parse, storage });
    return storage;
}

},
"src/workflows/contract.ts":function(require,module,exports){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseBinding = parseBinding;
exports.parseLibrary = parseLibrary;
exports.parseSettings = parseSettings;
exports.parseWorkflowRequest = parseWorkflowRequest;
const validation_js_1 = require("../controls/validation.js");
const versions_js_1 = require("./versions.js");
const types_js_1 = require("./types.js");
// Shared with the browser codec; the host rechecks paths for its own platform.
function absolute(path) { return /^(?:\/|[A-Za-z]:[\\/]|\\\\)/.test(path); }
function path(value, field) {
    if (typeof value !== 'string' || !value.trim() || value.length > 4096 || value.includes('\0'))
        (0, validation_js_1.invalid)('invalid ' + field);
    return value;
}
function oid(value) {
    if (typeof value !== 'string' || !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(value))
        (0, validation_js_1.invalid)('invalid Git object id');
    return value;
}
function source(value) {
    const row = (0, validation_js_1.record)(value, 'source', ['id', 'name', 'path', 'branch', 'subdir', 'hideCompanions', 'versioned', 'git']);
    const git = row.git === undefined ? undefined : (0, validation_js_1.record)(row.git, 'release git', ['branch', 'commit', 'tree']);
    if (git && !row.versioned)
        (0, validation_js_1.invalid)('only versioned sources may pin Git trees');
    if (row.versioned !== undefined && (row.versioned !== true || row.branch !== undefined ||
        !(0, versions_js_1.isVersion)(row.subdir) || !absolute(path(row.path, 'source.path'))))
        (0, validation_js_1.invalid)('invalid versioned workflow source');
    return { id: (0, validation_js_1.id)(row.id, 'source.id'), name: (0, validation_js_1.id)(row.name, 'source.name'), path: path(row.path, 'source.path'),
        ...(git ? { git: { branch: path(git.branch, 'branch'), commit: oid(git.commit), tree: oid(git.tree) } } : {}),
        ...(row.versioned ? { versioned: true } : {}),
        ...(row.hideCompanions === undefined ? {} : { hideCompanions: (0, validation_js_1.boolean)(row.hideCompanions, 'source.hideCompanions') }),
        ...(row.branch === undefined ? {} : { branch: path(row.branch, 'source.branch') }),
        ...(row.subdir === undefined ? {} : { subdir: path(row.subdir, 'source.subdir') }) };
}
function parseBinding(value) {
    const row = (0, validation_js_1.record)(value, 'binding', ['primary', 'local', 'extras', 'winners', 'follow', 'sessionMode']);
    const primary = row.primary === null ? null : (0, validation_js_1.id)(row.primary, 'primary');
    const extras = (0, validation_js_1.boundedArray)(row.extras, 'extras', 256).map(item => (0, validation_js_1.id)(item, 'extra'));
    if (primary === null && extras.length)
        (0, validation_js_1.invalid)('disabled workflow cannot have extras');
    if (new Set(extras).size !== extras.length || primary !== null && extras.includes(primary))
        (0, validation_js_1.invalid)('duplicate workflow selection');
    if (primary === 'local' && row.local === undefined)
        (0, validation_js_1.invalid)('missing local source');
    const local = row.local === undefined ? undefined : source(row.local);
    if (local?.versioned)
        (0, validation_js_1.invalid)('versioned sources belong in the library');
    const winners = Object.fromEntries(Object.entries((0, validation_js_1.record)(row.winners, 'winners')).map(([key, winner]) => [(0, validation_js_1.id)(key, 'skill'), (0, validation_js_1.id)(winner, 'winner')]));
    const follow = row.follow === undefined ? undefined : (0, validation_js_1.boundedArray)(row.follow, 'follow', 257).map(item => (0, validation_js_1.id)(item, 'follow id'));
    if (follow && (new Set(follow).size !== follow.length || follow.some(key => key !== primary && !extras.includes(key))))
        (0, validation_js_1.invalid)('invalid workflow follow selection');
    const { sessionMode } = row;
    if (sessionMode !== undefined && sessionMode !== 'follow' && sessionMode !== 'pin')
        (0, validation_js_1.invalid)('invalid session mode');
    return { primary, extras, winners, ...(follow ? { follow } : {}), ...(sessionMode ? { sessionMode } : {}), ...(local ? { local } : {}) };
}
function parseLibrary(value) {
    const row = (0, validation_js_1.record)(value, 'library', ['sources', 'fallback']);
    const sources = (0, validation_js_1.boundedArray)(row.sources, 'sources', 1024).map(source);
    const ids = new Set(['matt', 'local', '@host', '__proto__', 'constructor', 'prototype']);
    const releases = new Set();
    for (const item of sources) {
        if (ids.has(item.id))
            (0, validation_js_1.invalid)('reserved or duplicate source id: ' + item.id);
        ids.add(item.id);
        if (item.versioned) {
            const key = JSON.stringify([item.path, item.git?.branch, item.subdir]);
            if (releases.has(key))
                (0, validation_js_1.invalid)('duplicate workflow release');
            releases.add(key);
        }
    }
    return { sources, fallback: parseBinding(row.fallback) };
}
function parseSettings(value) {
    const row = (0, validation_js_1.record)(value, 'settings', ['library', 'binding']);
    return { library: parseLibrary(row.library), binding: row.binding === null ? null : parseBinding(row.binding) };
}
function inspection(value) {
    const row = (0, validation_js_1.record)(value, 'inspection', ['name', 'path', 'branch', 'head', 'releases', 'warnings']);
    return { name: (0, validation_js_1.id)(row.name, 'name'), path: path(row.path, 'path'),
        ...(row.branch === undefined ? {} : { branch: path(row.branch, 'branch') }),
        ...(row.head === undefined ? {} : { head: oid(row.head) }),
        releases: (0, validation_js_1.boundedArray)(row.releases, 'releases', 1024).map(source),
        warnings: (0, validation_js_1.boundedArray)(row.warnings, 'warnings', 1024).map(item => path(item, 'warning')) };
}
function parseWorkflowRequest(value) {
    const row = (0, validation_js_1.record)(value, 'workflow request', ['workspaceId', 'sessionId', 'action', 'source', 'settings', 'revision', 'scope', 'operation', 'sourceId', 'editId', 'takeoverToken', 'enabled', 'inspection', 'mode', 'versionId', 'hideCompanions']);
    const { action, scope } = row;
    if (action === 'companions') {
        (0, validation_js_1.record)(row, 'companion policy', ['action', 'workspaceId', 'sessionId', 'sourceId', 'revision', 'hideCompanions']);
        return { action, workspaceId: (0, validation_js_1.id)(row.workspaceId, 'workspaceId'), sourceId: (0, validation_js_1.id)(row.sourceId, 'sourceId'),
            revision: (0, validation_js_1.revision)(row.revision, 'revision'), hideCompanions: (0, validation_js_1.boolean)(row.hideCompanions, 'hideCompanions'),
            ...(row.sessionId === undefined ? {} : { sessionId: (0, validation_js_1.id)(row.sessionId, 'sessionId') }) };
    }
    if (row.hideCompanions !== undefined)
        (0, validation_js_1.invalid)('unexpected companion policy');
    if (action === 'inspect' || action === 'subscribe') {
        (0, validation_js_1.record)(row, action, ['action', 'workspaceId', 'sessionId', 'source', ...(action === 'subscribe' ? ['inspection', 'revision'] : [])]);
        const parent = source((0, validation_js_1.record)(row.source, 'release parent', ['id', 'name', 'path', 'branch', 'hideCompanions']));
        if (!absolute(parent.path))
            (0, validation_js_1.invalid)('expected an absolute workflow directory');
        return { action, source: parent, workspaceId: (0, validation_js_1.id)(row.workspaceId, 'workspaceId'),
            ...(row.sessionId === undefined ? {} : { sessionId: (0, validation_js_1.id)(row.sessionId, 'sessionId') }),
            ...(action === 'subscribe' ? { inspection: inspection(row.inspection), revision: (0, validation_js_1.revision)(row.revision, 'revision') } : {}) };
    }
    if (row.inspection !== undefined)
        (0, validation_js_1.invalid)('unexpected inspection');
    const { mode, versionId } = row;
    if (mode !== undefined || versionId !== undefined) {
        if (action !== 'switch' || (mode !== 'follow' && mode !== 'pin') || (versionId !== undefined && mode !== 'pin'))
            (0, validation_js_1.invalid)('invalid session switch');
        (0, validation_js_1.revision)(row.revision, 'revision');
    }
    if (action === 'discover') {
        (0, validation_js_1.record)(row, 'discover request', ['action', 'workspaceId', 'sessionId', 'source']);
        const parent = source((0, validation_js_1.record)(row.source, 'release parent', ['id', 'name', 'path']));
        if (!absolute(parent.path))
            (0, validation_js_1.invalid)('expected an absolute release directory');
        return { action, source: parent, workspaceId: (0, validation_js_1.id)(row.workspaceId, 'workspaceId'),
            ...(row.sessionId === undefined ? {} : { sessionId: (0, validation_js_1.id)(row.sessionId, 'sessionId') }) };
    }
    if (action === 'authoring') {
        (0, validation_js_1.record)(row, 'authoring request', ['action', 'workspaceId', 'sessionId', 'revision', 'enabled']);
        return { action, workspaceId: (0, validation_js_1.id)(row.workspaceId, 'workspaceId'), revision: (0, validation_js_1.revision)(row.revision, 'revision'),
            enabled: (0, validation_js_1.boolean)(row.enabled, 'enabled'), ...(row.sessionId === undefined ? {} : { sessionId: (0, validation_js_1.id)(row.sessionId, 'sessionId') }) };
    }
    if (row.enabled !== undefined)
        (0, validation_js_1.invalid)('unexpected authoring flag');
    if (action === 'publication') {
        if (row.revision === undefined || row.settings !== undefined || row.source !== undefined || scope !== undefined || !types_js_1.operations.includes(row.operation))
            (0, validation_js_1.invalid)('invalid publication request');
        if (row.operation === 'takeover' && (!row.sessionId || !row.takeoverToken))
            (0, validation_js_1.invalid)('takeover requires confirmation and a session');
        if (row.takeoverToken !== undefined && row.operation !== 'takeover' && row.operation !== 'hold')
            (0, validation_js_1.invalid)('unexpected takeover token');
        return { action, operation: row.operation, sourceId: (0, validation_js_1.id)(row.sourceId, 'sourceId'), workspaceId: (0, validation_js_1.id)(row.workspaceId, 'workspaceId'),
            revision: (0, validation_js_1.revision)(row.revision, 'revision'),
            ...(row.takeoverToken === undefined ? {} : { takeoverToken: (0, validation_js_1.id)(row.takeoverToken, 'takeoverToken') }),
            ...(row.sessionId === undefined ? {} : { sessionId: (0, validation_js_1.id)(row.sessionId, 'sessionId') }),
            ...(row.editId === undefined ? {} : { editId: (0, validation_js_1.id)(row.editId, 'editId') }) };
    }
    if (row.takeoverToken !== undefined || row.operation !== undefined || row.sourceId !== undefined || row.editId !== undefined)
        (0, validation_js_1.invalid)('unexpected publication fields');
    if (scope !== undefined && scope !== 'global' && scope !== 'library' && scope !== 'workspace')
        (0, validation_js_1.invalid)('invalid workflow scope');
    if (row.source !== undefined && action !== 'preview')
        (0, validation_js_1.invalid)('only preview accepts a source');
    if (action !== 'read' && action !== 'save' && action !== 'preview' && action !== 'switch' && action !== 'refresh')
        (0, validation_js_1.invalid)('invalid workflow action');
    if (action === 'switch' && row.sessionId === undefined)
        (0, validation_js_1.invalid)('switch requires sessionId');
    if (action === 'save' && (row.settings === undefined || row.revision === undefined))
        (0, validation_js_1.invalid)('save requires settings and revision');
    if (action === 'preview' && row.source === undefined && row.settings === undefined)
        (0, validation_js_1.invalid)('preview requires source or settings');
    return { action, ...(mode === 'follow' || mode === 'pin' ? { mode } : {}),
        ...(versionId === undefined ? {} : { versionId: (0, validation_js_1.id)(versionId, 'versionId') }),
        ...(scope === undefined ? {} : { scope }), workspaceId: (0, validation_js_1.id)(row.workspaceId, 'workspaceId'),
        ...(row.sessionId === undefined ? {} : { sessionId: (0, validation_js_1.id)(row.sessionId, 'sessionId') }),
        ...(row.source === undefined ? {} : { source: source(row.source) }),
        ...(row.settings === undefined ? {} : { settings: parseSettings(row.settings) }),
        ...(row.revision === undefined ? {} : { revision: (0, validation_js_1.revision)(row.revision, 'revision') }) };
}

},
"src/workflows/types.ts":function(require,module,exports){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.operations = exports.SUPERPOWERS_ID = void 0;
// Shared wire types. Never send Skill bodies or resource cache paths to the client.
exports.SUPERPOWERS_ID = '@dsh/superpowers';
exports.operations = ['status', 'auto', 'manual', 'begin', 'finish', 'cancel', 'apply', 'hold', 'preview', 'takeover'];

},
"src/workflows/versions.ts":function(require,module,exports){
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isVersion = isVersion;
exports.compareVersions = compareVersions;
// Shared between the browser and host. Compare numeric fields without rounding.
const number = /^(0|[1-9][0-9]*)$/;
const numeric = /^[0-9]+$/;
function isVersion(value) {
    if (typeof value !== 'string' || value.length > 128 || !value.startsWith('v'))
        return false;
    const [core, pre] = parts(value);
    return core.length === 3 && core.every(part => number.test(part)) &&
        pre.every(part => /^[0-9A-Za-z-]+$/.test(part) && (!numeric.test(part) || number.test(part)));
}
function parts(value) {
    const dash = value.indexOf('-');
    return dash < 0 ? [value.slice(1).split('.'), []] : [value.slice(1, dash).split('.'), value.slice(dash + 1).split('.')];
}
function comparePart(a, b) {
    const x = numeric.test(a), y = numeric.test(b);
    if (x !== y)
        return x ? -1 : 1;
    if (x && a.length !== b.length)
        return a.length - b.length;
    return a === b ? 0 : a < b ? -1 : 1;
}
/** Ascending precedence for validated release directory names. */
function compareVersions(a, b) {
    const [ac, ap] = parts(a), [bc, bp] = parts(b);
    for (let i = 0; i < 3; i++) {
        const diff = comparePart(ac[i], bc[i]);
        if (diff)
            return diff;
    }
    if (!ap.length || !bp.length)
        return Number(!ap.length) - Number(!bp.length);
    for (let i = 0; i < Math.min(ap.length, bp.length); i++) {
        const diff = comparePart(ap[i], bp[i]);
        if (diff)
            return diff;
    }
    return ap.length - bp.length;
}

}};
const dependencies={"src/client-delivery-archive.ts":{},"src/client-delivery-inbox.ts":{"./client-delivery-archive.js":"src/client-delivery-archive.ts"},"src/client-delivery-map.ts":{},"src/client-delivery-settings.ts":{"./client-settings-navigation.js":"src/client-settings-navigation.ts","./controls/read-wait.js":"src/controls/read-wait.ts"},"src/client-delivery.ts":{"./client-task-progress.js":"src/client-task-progress.ts","./controls/read-wait.js":"src/controls/read-wait.ts","./controls/remote-contract.js":"src/controls/remote-contract.ts","./client-delivery-settings.js":"src/client-delivery-settings.ts","./client-delivery-inbox.js":"src/client-delivery-inbox.ts"},"src/client-input-overview.ts":{"./client-delivery-map.js":"src/client-delivery-map.ts"},"src/client-input-progress.ts":{"./client-task-progress.js":"src/client-task-progress.ts","./client-input-overview.js":"src/client-input-overview.ts","./controls/remote-contract.js":"src/controls/remote-contract.ts"},"src/client-loader.ts":{},"src/client-notification-sound-data.ts":{},"src/client-notification-sounds.ts":{"./client-notification-sound-data.js":"src/client-notification-sound-data.ts"},"src/client-notifications.ts":{"./client-notification-sounds.js":"src/client-notification-sounds.ts"},"src/client-recommendation-policy.ts":{"./client-delivery.js":"src/client-delivery.ts","./controls/recommendation-contract.js":"src/controls/recommendation-contract.ts"},"src/client-settings-navigation.ts":{},"src/client-subagents.ts":{},"src/client-task-progress.ts":{},"src/client-workflows.ts":{"./client-delivery-settings.js":"src/client-delivery-settings.ts","./client-settings-navigation.js":"src/client-settings-navigation.ts","./controls/read-wait.js":"src/controls/read-wait.ts","./controls/remote-contract.js":"src/controls/remote-contract.ts","./workflows/types.js":"src/workflows/types.ts","./workflows/versions.js":"src/workflows/versions.ts"},"src/client.ts":{"./client-workflows.js":"src/client-workflows.ts","./client-settings-navigation.js":"src/client-settings-navigation.ts","./client-delivery.js":"src/client-delivery.ts","./client-delivery-settings.js":"src/client-delivery-settings.ts","./client-loader.js":"src/client-loader.ts","./client-subagents.js":"src/client-subagents.ts","./client-input-progress.js":"src/client-input-progress.ts","./client-delivery-map.js":"src/client-delivery-map.ts","./client-input-overview.js":"src/client-input-overview.ts","./client-task-progress.js":"src/client-task-progress.ts","./client-recommendation-policy.js":"src/client-recommendation-policy.ts","./client-notifications.js":"src/client-notifications.ts","./controls/policy.js":"src/controls/policy.ts","./controls/supervision-config.js":"src/controls/supervision-config.ts","./controls/supervision-audit.js":"src/controls/supervision-audit.ts","./controls/read-wait.js":"src/controls/read-wait.ts","./controls/decision-result.js":"src/controls/decision-result.ts","./controls/remote-contract.js":"src/controls/remote-contract.ts"},"src/controls/decision-result.ts":{"./validation.js":"src/controls/validation.ts"},"src/controls/instrument-state.ts":{"./decision-result.js":"src/controls/decision-result.ts","./recommendation-contract.js":"src/controls/recommendation-contract.ts","./validation.js":"src/controls/validation.ts","./versioned-storage.js":"src/controls/versioned-storage.ts"},"src/controls/policy.ts":{"./validation.js":"src/controls/validation.ts"},"src/controls/read-wait.ts":{},"src/controls/recommendation-contract.ts":{"./validation.js":"src/controls/validation.ts"},"src/controls/remote-contract.ts":{"../workflows/contract.js":"src/workflows/contract.ts","./policy.js":"src/controls/policy.ts","./supervision-config.js":"src/controls/supervision-config.ts","./instrument-state.js":"src/controls/instrument-state.ts","./validation.js":"src/controls/validation.ts"},"src/controls/supervision-audit.ts":{"./validation.js":"src/controls/validation.ts"},"src/controls/supervision-config.ts":{"./validation.js":"src/controls/validation.ts"},"src/controls/validation.ts":{},"src/controls/versioned-storage.ts":{"./validation.js":"src/controls/validation.ts"},"src/workflows/contract.ts":{"../controls/validation.js":"src/controls/validation.ts","./versions.js":"src/workflows/versions.ts","./types.js":"src/workflows/types.ts"},"src/workflows/types.ts":{},"src/workflows/versions.ts":{}};
const cache=Object.create(null);
function load(id){if(Object.hasOwn(cache,id))return cache[id].exports;const module={exports:{}};cache[id]=module;modules[id](function(request){const local=dependencies[id][request];return local===undefined?require(request):load(local)},module,module.exports);return module.exports;}
return load("src/client.ts");}});
