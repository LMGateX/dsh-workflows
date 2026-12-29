import { array, capacity, id, record, revision } from './validation.js';
import { validateProposals } from './delivery-proposals.js';
const roles = ['owner', 'coordinator', 'producer', 'reviewer', 'integrator', 'assistant'];
// Schema 1 used the same actorRef for operator RPC and the lead. Only new,
// agent-only rechecks carry positive provenance. Member identities were distinct.
export function selfPassed(report, leadRef) {
    return report.observation === 'rechecked' && report.result === 'passed' && report.authorRef === report.consumerRef
        && (report.leadRecheck === true || leadRef !== undefined && report.authorRef !== leadRef);
}
export function emptyResponsibilities() { return { links: [], runs: [] }; }
export function fail(code = 'invalid-input') { throw new Error(code); }
export function parseHandle(input) {
    const h = record(input, 'handle', ['workflowId', 'localTicketId']);
    return { workflowId: id(h.workflowId, 'workflowId'), localTicketId: id(h.localTicketId, 'localTicketId') };
}
export function same(a, b) {
    return a.workflowId === b.workflowId && a.localTicketId === b.localTicketId;
}
function delegation(input, slot) {
    const v = record(input, 'value', ['role', 'memberRef', 'delegationRef', 'delegationVersion', 'scopeRef']);
    const role = roles.find(r => r === v.role);
    if (!role || (role === 'owner') !== (slot === 'owner') || (role === 'coordinator') !== (slot === 'coordinator'))
        fail();
    return { role, memberRef: id(v.memberRef, 'memberRef'), delegationRef: id(v.delegationRef, 'delegationRef'),
        delegationVersion: id(v.delegationVersion, 'delegationVersion'), scopeRef: id(v.scopeRef, 'scopeRef') };
}
const legacyReportKeys = ['exceptionId', 'actionRef', 'causeRef', 'producerRef', 'consumerRef', 'returnWhen',
    'assertionRef', 'evidenceRef', 'observation', 'result', 'versionRef'];
const reportKeys = [...legacyReportKeys, 'start', 'review'];
function observation(cmd) {
    const { observation, result } = cmd;
    if (observation !== 'gap' && observation !== 'supply' && observation !== 'received' && observation !== 'rechecked')
        fail();
    const out = { exceptionId: id(cmd.exceptionId, 'exceptionId'), actionRef: id(cmd.actionRef, 'actionRef'),
        causeRef: id(cmd.causeRef, 'causeRef'), consumerRef: id(cmd.consumerRef, 'consumerRef'), assertionRef: id(cmd.assertionRef, 'assertionRef'),
        evidenceRef: id(cmd.evidenceRef, 'evidenceRef'), observation };
    if (cmd.producerRef !== undefined)
        out.producerRef = id(cmd.producerRef, 'producerRef');
    if (cmd.returnWhen !== undefined) {
        const event = record(cmd.returnWhen, 'event', ['kind', 'ref']);
        out.returnWhen = { kind: id(event.kind, 'kind'), ref: id(event.ref, 'ref') };
    }
    if (cmd.review !== undefined) {
        const v = record(cmd.review, 'review', ['comparisonRef', 'axisRef', 'causeRef', 'impactRef', 'dispositionRef']);
        out.review = { comparisonRef: id(v.comparisonRef, 'comparisonRef'), axisRef: id(v.axisRef, 'axisRef'),
            causeRef: id(v.causeRef, 'causeRef'), impactRef: id(v.impactRef, 'impactRef'), dispositionRef: id(v.dispositionRef, 'dispositionRef') };
    }
    if (cmd.start !== undefined) {
        if (observation !== 'gap' || !out.producerRef || !out.returnWhen)
            fail();
        const s = record(cmd.start, 'start', ['slot', 'revision', 'runId', 'eventRef']);
        out.start = { slot: id(s.slot, 'slot'), revision: capacity(s.revision, 'revision'),
            runId: id(s.runId, 'runId'), eventRef: id(s.eventRef, 'eventRef') };
    }
    if (observation === 'rechecked') {
        if (result !== 'passed' && result !== 'failed')
            fail();
        out.result = result;
        out.versionRef = id(cmd.versionRef, 'versionRef');
    }
    else if (result !== undefined || cmd.versionRef !== undefined)
        fail();
    return out;
}
function basis(r) { return JSON.stringify([r.actionRef, r.causeRef, r.consumerRef, r.assertionRef]); }
function validateReports(input, schema, leadRef) {
    const series = new Map();
    const ids = new Set(), facts = new Set(), evidence = new Set();
    for (const item of array(input, 'reports')) {
        const r = record(item, 'report', [...(schema === 1 ? legacyReportKeys : [...reportKeys, 'leadRecheck']), 'revision', 'authorRef', 'at', 'activeRunId']);
        if (r.activeRunId !== undefined) {
            if (!r.producerRef || r.observation !== 'gap')
                fail();
            id(r.activeRunId, 'activeRunId');
        }
        id(r.authorRef, 'authorRef');
        revision(r.at, 'at');
        if (r.start !== undefined && leadRef !== undefined && r.authorRef !== leadRef)
            fail();
        if (r.leadRecheck !== undefined && (r.leadRecheck !== true || r.observation !== 'rechecked'
            || r.authorRef !== r.consumerRef || leadRef !== undefined && r.authorRef !== leadRef))
            fail();
        const data = observation(r), previous = series.get(data.exceptionId), key = basis(data);
        const fact = JSON.stringify(data), ref = JSON.stringify([data.exceptionId, data.evidenceRef]);
        if (facts.has(fact) || (data.observation === 'rechecked' && evidence.has(ref)))
            fail();
        facts.add(fact);
        evidence.add(ref);
        if (previous ? previous.basis !== key : ids.has(key))
            fail();
        const rev = capacity(r.revision, 'revision');
        if (rev !== (previous?.revision ?? 0) + 1)
            fail();
        ids.add(key);
        series.set(data.exceptionId, { basis: key, revision: rev });
    }
}
function validateRuns(input, links) {
    const seen = new Set();
    for (const item of array(input, 'runs')) {
        const r = record(item, 'run', ['memberRef', 'runId', 'start', 'end', 'conflict']);
        const key = JSON.stringify([id(r.memberRef, 'memberRef'), id(r.runId, 'runId')]);
        if (seen.has(key) || (!r.start && !r.end) || (r.conflict !== undefined && r.conflict !== true))
            fail();
        seen.add(key);
        let startedAt;
        for (const side of ['start', 'end'])
            if (r[side] !== undefined) {
                const edge = record(r[side], side, side === 'start' ? ['at', 'observedAt', 'linkIndex'] : ['at', 'observedAt', 'stopReason']);
                const at = revision(edge.at, 'at');
                revision(edge.observedAt, 'observedAt');
                if (side === 'start')
                    startedAt = at;
                else if (startedAt !== undefined && at < startedAt && !r.conflict)
                    fail();
                if (edge.stopReason !== undefined)
                    id(edge.stopReason, 'stopReason');
                if (edge.linkIndex !== undefined) {
                    const link = links[revision(edge.linkIndex, 'linkIndex')];
                    if (!link || link.memberRef !== r.memberRef || link.linkedAt > at)
                        fail();
                }
            }
    }
}
/** Validate transitions as well as shape: a supersede must have exactly one successor. */
export function validateResponsibilities(input, schema = 2, leadRef) {
    try {
        if (schema !== 1 && schema !== 2)
            return false;
        const state = record(input, 'state', ['links', 'runs']);
        const slots = new Map();
        for (const item of array(state.links, 'links')) {
            const l = record(item, 'link', ['handle', 'slot', 'epoch', 'revision', 'linkedAt', 'authorRef', 'closed',
                'role', 'memberRef', 'delegationRef', 'delegationVersion', 'scopeRef', 'reports', ...(schema === 2 ? ['proposals', 'taskSource'] : [])]);
            validateReports(l.reports, schema, leadRef);
            const slot = id(l.slot, 'slot');
            if (l.epoch === 'delegation' ? schema !== 2 : !Number.isSafeInteger(l.epoch) || Object.is(l.epoch, -0))
                fail();
            if (l.taskSource !== undefined && (l.epoch !== 'delegation' || !/^[a-f0-9]{64}$/u.test(id(l.taskSource, 'taskSource'))))
                fail();
            const key = JSON.stringify([parseHandle(l.handle), l.epoch, l.taskSource, slot]);
            const expected = slots.get(key);
            const rev = capacity(l.revision, 'revision');
            if (rev !== (expected ? expected.next : 1))
                fail();
            revision(l.linkedAt, 'linkedAt');
            id(l.authorRef, 'authorRef');
            const { role, memberRef, delegationRef, delegationVersion, scopeRef } = l;
            delegation({ role, memberRef, delegationRef, delegationVersion, scopeRef }, slot);
            validateProposals(l, leadRef);
            if (l.closed === undefined) {
                slots.set(key, { next: null, required: false });
                continue;
            }
            const c = record(l.closed, 'closed', ['action', 'authorRef', 'at']);
            if (c.action !== 'end' && c.action !== 'supersede')
                fail();
            id(c.authorRef, 'authorRef');
            revision(c.at, 'at');
            slots.set(key, { next: rev + (c.action === 'end' ? 2 : 1), required: c.action === 'supersede' });
        }
        validateRuns(state.runs, state.links);
        return ![...slots.values()].some(s => s.required);
    }
    catch {
        return false;
    }
}
