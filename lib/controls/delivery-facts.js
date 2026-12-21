import { createHash } from 'node:crypto';
import { record } from './validation.js';
import { epoch, fail, parseHandle, same, strict } from './delivery-responsibility.js';
const attention = ['review-wait', 'review-receipt', 'no-return', 'unverified', 'waiting'];
// A member may report mid-run without access to the supplier's live identity. Only
// an authorized reader joins the paired edges. Arrival/observation time is not end time.
function endedDuringGap(r, runId, start, end) {
    if (end < start || end < r.at)
        return false;
    if (start >= r.at)
        return true;
    return r.activeRunId !== undefined ? runId === r.activeRunId : end > r.at;
}
function status(r, producer, runs) {
    // These two outcomes are always labelled author reports, never program attestations.
    if (r.observation === 'rechecked' && r.result === 'passed')
        return 'rechecked';
    if (r.observation !== 'gap')
        return 'review-receipt';
    if (!r.producerRef || !r.returnWhen)
        return 'no-return';
    if (runs.some(run => !run.conflict && run.start && run.end
        && endedDuringGap(r, run.runId, run.start.at, run.end.at)))
        return 'review-wait';
    if (!producer)
        return 'unverified';
    if (runs.some(run => run.conflict && run.runId === producer.runId))
        return 'unverified';
    if (producer.endedAt !== undefined && producer.startedAt !== undefined
        && endedDuringGap(r, producer.runId, producer.startedAt, producer.endedAt))
        return 'review-wait';
    return producer.running ? 'waiting' : 'unverified';
}
function exceptionsFor(link, ctx, directory, runs) {
    const latest = new Map(), first = new Map();
    for (const report of link.reports) {
        if (!first.has(report.exceptionId))
            first.set(report.exceptionId, report.at);
        latest.set(report.exceptionId, report);
    }
    return [...latest.values()].map(r => {
        const ref = r.producerRef ?? '';
        const producerVisible = ctx.coordinator || ref === ctx.actorRef;
        const consumerVisible = ctx.coordinator || r.consumerRef === ctx.actorRef;
        const state = status(r, directory.get(ref), producerVisible ? runs.get(ref) ?? [] : []);
        const nextRef = state === 'waiting' ? ref : state === 'rechecked' || !consumerVisible ? undefined : r.consumerRef;
        const { activeRunId: _private, producerRef, consumerRef, returnWhen, ...report } = r;
        return { ...report, slot: link.slot, firstAt: first.get(r.exceptionId), updatedAt: r.at, status: state, source: 'report',
            ...(producerVisible && producerRef ? { producerRef } : {}), ...(consumerVisible ? { consumerRef } : {}),
            ...(producerVisible && consumerVisible && returnWhen ? { returnWhen } : {}), ...(nextRef ? { nextRef } : {}) };
    });
}
export function responsibilityFacts(state, ctx) {
    const handleKey = (h) => JSON.stringify([h.workflowId, h.localTicketId]);
    const byHandle = new Map();
    for (const link of state.links) {
        if (!ctx.coordinator && link.memberRef !== ctx.actorRef)
            continue;
        const key = handleKey(link.handle), slots = byHandle.get(key) ?? [];
        slots.push(link);
        byHandle.set(key, slots);
    }
    const byLink = new Map();
    const byMember = new Map();
    for (const run of state.runs) {
        if (!ctx.coordinator && run.memberRef !== ctx.actorRef)
            continue;
        const group = byMember.get(run.memberRef) ?? [];
        group.push(run);
        byMember.set(run.memberRef, group);
        const link = run.start?.linkIndex === undefined ? undefined : state.links[run.start.linkIndex];
        if (link && (byLink.get(link)?.start?.at ?? -1) < run.start.at)
            byLink.set(link, run);
    }
    const observation = (run) => {
        if (!run)
            return {};
        if (run.conflict)
            return { runConflict: true };
        return { runId: run.runId, observedAt: (run.end ?? run.start).observedAt,
            ...(run.start ? { startedAt: run.start.at } : {}), ...(run.end ? { endedAt: run.end.at } : {}),
            ...(run.end?.stopReason ? { stopReason: run.end.stopReason } : {}) };
    };
    const project = (link) => {
        const observed = observation(byLink.get(link));
        const { reports: _reports, ...fields } = link;
        return { ...fields, ...observed };
    };
    const visible = ctx.members.filter(m => ctx.coordinator || m.memberRef === ctx.actorRef);
    const directory = new Map(visible.map(m => [m.memberRef, m]));
    const running = (ref) => {
        const live = directory.get(ref)?.running;
        return live === true ? true : ctx.known && live === false ? false : null;
    };
    const members = visible.map(({ memberRef, name, runId }) => {
        const history = byMember.get(memberRef);
        const observed = runId ? history?.find(r => r.runId === runId) : history?.at(-1);
        return { memberRef, name, running: running(memberRef), ...observation(observed) };
    });
    const runningOwners = new Set();
    let unlinked = 0;
    const rows = ctx.handles.flatMap(h => {
        const handle = { workflowId: h.workflowId, localTicketId: h.localTicketId };
        const scoped = byHandle.get(handleKey(h)) ?? [], key = epoch(h);
        const current = (l) => !l.closed && l.epoch === key;
        const active = scoped.filter(current);
        const links = active.map(l => ({ ...project(l), running: running(l.memberRef) }));
        if (!ctx.coordinator && !links.length)
            return [];
        const owner = links.find(l => l.role === 'owner');
        if (owner?.running)
            runningOwners.add(owner.memberRef);
        const exceptions = active.flatMap(link => exceptionsFor(link, ctx, directory, byMember));
        const delivered = h.progress && typeof h.progress === 'object' && 'status' in h.progress && h.progress.status === 'delivered';
        const inactive = !!delivered && !h.held && !owner && exceptions.every(e => e.status === 'rechecked');
        if (!owner && !inactive)
            unlinked++;
        const reason = inactive ? 'inactive' : attention.find(item => exceptions.some(e => e.status === item))
            ?? (!owner ? 'unlinked' : owner.running === null ? 'unknown' : owner.running ? 'running' : 'not-running');
        const l0 = ctx.coordinator ? { targetRef: ctx.leadRef ?? ctx.actorRef, reason } : { reason };
        const history = scoped.filter(l => !current(l)).map(l => ({ ...project(l), generation: l.epoch > 0 ? l.epoch : null,
            exceptions: exceptionsFor(l, ctx, new Map(), new Map()) }));
        return [{ handle, generation: h.held ? h.generation : null, held: h.held, links, history, l0, exceptions,
                ...(key < 0 ? { lastGeneration: -key } : {}),
                pending: !inactive && reason !== 'running' && reason !== 'waiting', ...(h.progress === undefined ? {} : { progress: h.progress }) }];
    });
    const counts = { held: rows.filter(r => r.held).length, running: ctx.coordinator ? ctx.running : members.filter(m => m.running).length,
        runningOwners: runningOwners.size, unlinked, noReturn: rows.filter(r => r.exceptions.some(e => e.status === 'no-return')).length,
        pending: rows.filter(r => r.pending).length };
    const complete = ctx.known && ctx.coordinator && rows.every(r => r.links.every(l => l.running !== null));
    return structuredClone({ rows, members, asOf: ctx.now, coverage: complete ? 'complete' : 'partial', counts, next: null });
}
const PAGE_BYTES = 55 * 1024; // Leave room for model version, identity and transport fields.
const bytes = (value) => Buffer.byteLength(JSON.stringify(value));
// All parts repeat the handle and its summary. Only cut between complete references.
function splitRow(row, limit) {
    if (bytes(row) <= limit)
        return [row];
    const { links, exceptions, history } = row;
    const head = { ...row, partialRow: true, links: [], exceptions: [], history: [] };
    const length = links.length + exceptions.length + history.length;
    if (length > 1) {
        const mid = Math.floor(length / 2);
        const e = Math.max(0, mid - links.length), h = Math.max(0, e - exceptions.length);
        const first = { ...head, links: links.slice(0, mid), exceptions: exceptions.slice(0, e), history: history.slice(0, h) };
        const rest = { ...head, links: links.slice(mid), exceptions: exceptions.slice(e), history: history.slice(h) };
        return [...splitRow(first, limit), ...splitRow(rest, limit)];
    }
    const prior = history[0];
    if (!prior || prior.exceptions.length < 2)
        fail('output-budget-exceeded');
    const mid = Math.floor(prior.exceptions.length / 2);
    return [prior.exceptions.slice(0, mid), prior.exceptions.slice(mid)].flatMap(part => {
        const fragment = { ...prior, partialLink: true, exceptions: part };
        return splitRow({ ...head, history: [fragment] }, limit);
    });
}
function page(view, ctx, action, cursor) {
    if (cursor === undefined && bytes(view) <= PAGE_BYTES)
        return view;
    const { members, rows: fullRows, asOf: now, ...head } = view;
    const fingerprint = createHash('sha256').update(JSON.stringify([action, ctx.scopeToken, ctx.actorRef, ctx.coordinator, head, members, fullRows])).digest('hex');
    const token = (at, offset) => {
        const position = at + '.' + offset;
        return position + '.' + createHash('sha256').update(fingerprint + ':' + position).digest('base64url');
    };
    let asOf = now, start = 0;
    if (cursor !== undefined) {
        if (typeof cursor !== 'string' || cursor.length > 96)
            fail();
        const [time, index] = cursor.split('.');
        asOf = Number(time);
        start = Number(index);
        if (!Number.isSafeInteger(asOf) || !Number.isSafeInteger(start) || start < 1 || cursor !== token(asOf, start))
            fail('view-changed');
    }
    const out = { ...head, asOf, members: [], rows: [], next: null };
    const limit = PAGE_BYTES - bytes(out) - 100;
    const rows = fullRows.flatMap(row => splitRow(row, limit - 1));
    let budget = limit, offset = start;
    for (; offset < members.length; offset++) {
        const member = members[offset], size = bytes(member) + 1;
        if (size > budget)
            break;
        budget -= size;
        out.members.push(member);
    }
    if (offset >= members.length) {
        for (; offset < members.length + rows.length; offset++) {
            const row = rows[offset - members.length], size = bytes(row) + 1;
            if (size > budget)
                break;
            budget -= size;
            out.rows.push(row);
        }
    }
    if (offset === start)
        fail('output-budget-exceeded');
    if (offset < members.length + rows.length)
        out.next = token(asOf, offset);
    return out;
}
export function readResponsibilities(state, ctx, request) {
    return strict(() => {
        const q = record(request, 'request', ['action', 'handle', 'cursor']);
        if (q.action === 'list' && !Object.hasOwn(q, 'handle'))
            return page(responsibilityFacts(state, ctx), ctx, 'list', q.cursor);
        if (q.action !== 'get')
            fail();
        const handle = parseHandle(q.handle), handles = ctx.handles.filter(h => same(h, handle));
        if (!handles.length)
            fail('access-denied');
        const result = responsibilityFacts(state, { ...ctx, handles });
        if (!result.rows.length)
            fail('access-denied');
        return page(result, ctx, 'get', q.cursor);
    });
}
