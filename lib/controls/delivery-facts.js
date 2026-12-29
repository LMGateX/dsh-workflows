import { createHash } from 'node:crypto';
import { proposalFacts } from './delivery-proposals.js';
import { record } from './validation.js';
import { currentLink, fail, matchesSource, parseHandle, same, selfPassed, strict } from './delivery-responsibility.js';
const attention = ['review-wait', 'review-receipt', 'no-return', 'unverified'];
// A member may report mid-run without access to the supplier's live identity. Only
// an authorized reader joins the paired edges. Arrival/observation time is not end time.
function endedDuringGap(r, runId, start, end) {
    if (end < start || end < r.at)
        return false;
    if (start >= r.at)
        return true;
    return r.activeRunId !== undefined ? runId === r.activeRunId : end > r.at;
}
function status(r, producer, runs, matched, leadRef) {
    // These two outcomes are always labelled author reports, never program attestations.
    if (selfPassed(r, leadRef))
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
    return matched ? 'waiting' : 'unverified';
}
function publicReport(r, ctx) {
    const { activeRunId, start, producerRef, consumerRef, returnWhen, authorRef, leadRecheck, ...report } = r;
    const producerVisible = ctx.coordinator || producerRef === ctx.actorRef;
    const consumerVisible = ctx.coordinator || consumerRef === ctx.actorRef;
    return { ...report, ...(ctx.coordinator && start && { start }), ...(ctx.coordinator && leadRecheck && { leadRecheck }),
        ...((ctx.coordinator || authorRef === ctx.actorRef) && { authorRef }),
        ...(producerVisible && producerRef && { producerRef }), ...(consumerVisible && { consumerRef }),
        ...(producerVisible && consumerVisible && returnWhen && { returnWhen }) };
}
// Reconstruct order from the two revision streams, not wall-clock timestamps.
function timeline(reports, events, ctx) {
    let index = 0;
    const entries = [];
    for (const r of reports) {
        entries.push({ action: 'report', source: 'report', ...publicReport(r, ctx) });
        while (events[index]?.exceptionRevision === r.revision) {
            const { authorRef, ...event } = events[index++];
            entries.push({ ...event, source: 'report', ...((ctx.coordinator || ctx.actorRef === authorRef) && { authorRef }) });
        }
    }
    return entries;
}
function exceptionsFor(link, ctx, directory, runs, links, details, responsibleOwner, historical = false) {
    const proposals = new Map();
    for (const event of link.proposals ?? []) {
        const series = proposals.get(event.exceptionId) ?? [];
        series.push(event);
        proposals.set(event.exceptionId, series);
    }
    const groups = new Map();
    for (const report of link.reports) {
        const group = groups.get(report.exceptionId) ?? [];
        group.push(report);
        groups.set(report.exceptionId, group);
    }
    return [...groups.values()].map(group => {
        const r = group.at(-1);
        const ref = r.producerRef ?? '';
        const producerVisible = ctx.coordinator || ref === ctx.actorRef;
        const consumerVisible = ctx.coordinator || r.consumerRef === ctx.actorRef;
        const history = producerVisible ? runs.get(ref) ?? [] : [];
        const producer = directory.get(ref), start = r.start;
        const run = start && history.find(item => item.runId === start.runId);
        const source = run?.start?.linkIndex === undefined ? undefined : links[run.start.linkIndex];
        const matched = !!(ctx.coordinator && ctx.known && start && source && currentLink(source) && currentLink(link)
            && source.taskSource === link.taskSource && source.role === 'producer' && same(link.handle, source.handle)
            && source.memberRef === ref && source.slot === start.slot && source.revision === start.revision
            && producer?.running && producer.runId === start.runId && producer.endedAt === undefined
            && !run?.end && !run?.conflict && run?.start && run.start.at === producer.startedAt && run.start.at <= r.at
            && r.consumerRef === link.memberRef && directory.has(r.consumerRef) && r.activeRunId === start.runId);
        const leadRef = ctx.leadRef ?? (ctx.coordinator ? ctx.actorRef : undefined);
        const mismatch = r.consumerRef !== link.memberRef;
        const manual = mismatch && (historical || !ctx.coordinator || r.consumerRef !== leadRef);
        const state = manual && !selfPassed(r, leadRef) ? 'legacy-review' : status(r, producer, history, matched, leadRef);
        const events = proposals.get(r.exceptionId) ?? [];
        const flow = proposalFacts(events, group, leadRef);
        const nextActor = historical ? undefined : flow.followup ? flow.followup === 'owner-action' ? 'owner' : 'coordinator'
            : state === 'waiting' ? 'producer' : state === 'rechecked' || state === 'legacy-review' ? undefined
                : responsibleOwner === r.consumerRef ? 'owner' : 'consumer';
        const nextRef = nextActor === 'coordinator' ? (ctx.coordinator ? ctx.leadRef ?? ctx.actorRef : undefined)
            : nextActor === 'producer' ? ref : nextActor && consumerVisible ? r.consumerRef : undefined;
        return { ...publicReport(r, ctx), slot: link.slot, firstAt: group[0].at, updatedAt: r.at, status: state, source: 'report',
            ...(details && { timeline: timeline(group, events, ctx) }),
            ...(mismatch && state !== 'rechecked' && { recheckRoute: manual ? 'manual' : 'lead' }),
            ...flow, ...(responsibleOwner && { responsibleOwner }), ...(nextActor && { nextActor }),
            startEvidence: state === 'waiting' ? 'matched' : start && ctx.coordinator ? 'reported' : 'unknown',
            ...(nextRef ? { nextRef } : {}) };
    });
}
export function responsibilityFacts(state, ctx, details = false, focus) {
    const handleKey = (h) => JSON.stringify([h.workflowId, h.localTicketId]);
    const inspect = ctx.coordinator && ctx.inspectHistory && focus;
    const byHandle = new Map();
    for (const link of state.links) {
        if (!ctx.coordinator && link.memberRef !== ctx.actorRef)
            continue;
        // Only an explicit operator lookup may include disconnected historical evidence.
        if (!matchesSource(link, ctx) && !(inspect && same(inspect, link.handle)))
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
        const { epoch: _epoch, taskSource: _taskSource, reports: _reports, proposals: _proposals, ...fields } = link;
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
    // A focused lookup narrows the output, not the evidence needed for recovery.
    const activeLink = (link) => currentLink(link) && matchesSource(link, ctx);
    const complete = ctx.known && ctx.coordinator && ctx.handles.every(h => byHandle.get(handleKey(h))?.every(l => !activeLink(l) || running(l.memberRef) !== null) ?? true);
    const handles = inspect && byHandle.has(handleKey(inspect)) ? [inspect] : ctx.handles;
    const rows = handles.flatMap(h => {
        if (focus && !same(h, focus))
            return [];
        const handle = { workflowId: h.workflowId, localTicketId: h.localTicketId };
        const scoped = byHandle.get(handleKey(h)) ?? [];
        const active = scoped.filter(activeLink);
        const links = active.map(l => ({ ...project(l), running: running(l.memberRef) }));
        if (!ctx.coordinator && !links.length)
            return [];
        const owner = links.find(l => l.role === 'owner');
        if (owner?.running)
            runningOwners.add(owner.memberRef);
        const exceptions = active.flatMap(link => exceptionsFor(link, ctx, directory, byMember, state.links, details, owner?.memberRef));
        if (!owner)
            unlinked++;
        const live = owner && directory.get(owner.memberRef);
        // A completion is not a release. Ask for a manual check, never infer absence of jobs.
        const checkNext = complete && owner?.running === false
            && 'stopReason' in owner && owner.stopReason === 'completed' && owner.endedAt !== undefined && owner.endedAt <= ctx.now
            && owner.runId === live?.runId && owner.endedAt === live?.endedAt && owner.stopReason === live?.stopReason
            && links.every(l => l.role === 'coordinator' || l.running === false);
        // Waiting is evidence for one exception, never clearance for another slot or a missing owner.
        const review = exceptions.find(e => e.followup)?.followup ?? attention.find(item => exceptions.some(e => e.status === item))
            ?? (checkNext ? 'check-next' : undefined)
            ?? (exceptions.some(e => e.status === 'legacy-review') ? 'legacy-review' : undefined)
            ?? (!owner ? 'unlinked' : undefined);
        const waiting = exceptions.some(e => e.status === 'waiting');
        const reason = review ?? (waiting ? 'waiting'
            : owner?.running === null ? 'unknown' : owner?.running ? 'running' : 'not-running');
        const l0 = ctx.coordinator ? { targetRef: ctx.leadRef ?? ctx.actorRef, reason } : { reason };
        // A local ordinal distinguishes equally revised historical slots across page fragments.
        const history = scoped.filter(l => !activeLink(l)).map((l, index) => ({ ...project(l), historyId: String(index),
            ...(!matchesSource(l, ctx) && { legacy: true }),
            exceptions: exceptionsFor(l, ctx, new Map(), new Map(), state.links, details, l.role === 'owner' ? l.memberRef : undefined, true) }));
        const source = ctx.taskSource(handle);
        const precondition = source ? { sourceToken: responsibilitySourceToken(source) } : {};
        return [{ handle, ...precondition, links, history, l0, exceptions, pending: reason !== 'running' && reason !== 'waiting' }];
    });
    const counts = { running: ctx.coordinator ? ctx.running : members.filter(m => m.running).length,
        runningOwners: runningOwners.size, unlinked, noReturn: rows.filter(r => r.exceptions.some(e => e.status === 'no-return')).length,
        pending: rows.filter(r => r.pending).length };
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
    if (!prior || prior.exceptions.length < 2) {
        const exception = exceptions[0] ?? prior?.exceptions[0], events = exception?.timeline;
        if (!exception || !events || events.length < 2)
            fail('output-budget-exceeded');
        const mid = Math.floor(events.length / 2);
        return [events.slice(0, mid), events.slice(mid)].flatMap(timeline => {
            const part = { ...exception, partialException: true, timeline };
            if (!prior)
                return splitRow({ ...head, exceptions: [part] }, limit);
            const fragment = { ...prior, partialLink: true, exceptions: [part] };
            return splitRow({ ...head, history: [fragment] }, limit);
        });
    }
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
/** A write precondition, not a credential. The reader independently rechecks scope. */
export function responsibilitySourceToken(taskSource) {
    return createHash('sha256').update('responsibility-source:').update(taskSource).digest('hex');
}
export function readResponsibilities(state, ctx, request) {
    return strict(() => {
        const q = record(request, 'request', ['action', 'handle', 'cursor']);
        if (q.action === 'list' && !Object.hasOwn(q, 'handle'))
            return page(responsibilityFacts(state, ctx), ctx, 'list', q.cursor);
        if (q.action !== 'get')
            fail();
        const handle = parseHandle(q.handle);
        const result = responsibilityFacts(state, ctx, true, handle);
        if (!result.rows.length)
            fail('access-denied');
        return page(result, ctx, 'get', q.cursor);
    });
}
