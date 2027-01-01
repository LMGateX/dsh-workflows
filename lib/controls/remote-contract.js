import { parseWorkflowRequest } from '../workflows/contract.js';
import { parsePolicyIntent, parsePolicySnapshot, DISPLAY_NAMES } from './policy.js';
import { array, boundedArray, boolean, freeze, id, invalid, parseCheckout, record, revision } from './validation.js';
/** Shared by Host and Client; no Host SDK or Node imports enter the browser. */
export const REMOTE_NAMESPACE = 'workflowsControls';
const deliveryMethods = ['deliverySettings', 'configureDelivery', 'inbox'];
export const REMOTE_METHODS = ['workflows', 'authoringSession', 'readLoader', 'readLoaderImpact', 'saveLoader', 'readPolicy', 'savePolicy', 'readSupervision', 'listWorkspaces', 'readSession', 'readSummaries', 'readInputProgress', 'documentMapping', 'historyAction', 'readObservedSession', 'readInboxSettings', 'saveInboxSettings', 'readDeliveryPolicy', 'saveDeliveryPolicy', ...deliveryMethods];
export function parseTeamReport(value) {
    const { state } = record(value, 'Team report');
    if (state === 'progress')
        return { state, summary: id(record(value, 'Team progress', ['state', 'summary']).summary, 'summary') };
    if (state === 'candidate')
        return { state, evidence: id(record(value, 'Team candidate', ['state', 'evidence']).evidence, 'evidence pointer') };
    if (state === 'waiting') {
        const r = record(value, 'Team wait', ['state', 'condition', 'notifier', 'resume']);
        return { state, condition: id(r.condition, 'wait condition'), notifier: id(r.notifier, 'notifier'), resume: id(r.resume, 'resume action') };
    }
    return invalid('Team report.state must be progress, waiting or candidate');
}
const nullableId = (v, name) => v === null ? null : id(v, name);
export function parseTeamSummary(value) {
    if (value === undefined)
        return undefined;
    const row = record(value, 'team summary', ['role', 'used']);
    if (row.role === 'lead' && row.used === null)
        return { role: row.role, used: null };
    if (row.role !== 'member' && row.role !== 'unknown')
        invalid('invalid team role');
    record(row, 'team role', ['role']);
    return { role: row.role };
}
/** Bounded UI read model, not a full instrument snapshot or a business ledger. */
export const SUMMARY_BATCH_LIMIT = 32;
export const SUMMARY_RESPONSE_LIMIT = 256 * 1024;
function decisionSource(value) {
    if (value === undefined)
        return {};
    if (value !== 'current' && value !== 'unbound' && value !== 'unknown')
        invalid('invalid decision source');
    return { decisionSource: value };
}
function summaryArray(value, where, maximum) {
    if (!Array.isArray(value) || value.length > maximum)
        invalid(where + ' accepts at most ' + maximum + ' entries');
    return boundedArray(value, where, maximum);
}
function summaryVersion(value) {
    if (typeof value !== 'string' || !/^[a-f0-9]{64}$/u.test(value))
        invalid('summary version must be a SHA-256 token');
    return value;
}
export function parseSessionSummaryRequest(value) {
    const request = record(value, 'session summary request', ['sessions']);
    const sessions = summaryArray(request.sessions, 'summary sessions', SUMMARY_BATCH_LIMIT).map(value => {
        const row = record(value, 'summary session', ['sessionId', 'version']);
        return { sessionId: id(row.sessionId, 'summary sessionId'), ...(row.version === undefined ? {} : { version: summaryVersion(row.version) }) };
    });
    if (sessions.length === 0 || new Set(sessions.map(row => row.sessionId)).size !== sessions.length)
        invalid('summary batch needs unique sessions');
    return freeze({ sessions });
}
function parseSummaryIdentity(raw) {
    const sessionId = id(raw.sessionId, 'summary sessionId'), c = record(raw.caller, 'summary caller', ['kind', 'principalId', 'sessionId']);
    if (c.kind !== 'user' && c.kind !== 'agent' || (c.kind === 'user' ? c.sessionId !== null : c.sessionId !== sessionId))
        invalid('summary caller identity is inconsistent');
    const caller = { kind: c.kind, principalId: id(c.principalId, 'summary principal'), sessionId: c.kind === 'user' ? null : sessionId };
    const i = record(raw.instance, 'summary instance', ['instrumentInstanceId', 'ownerSessionId', 'controlWorkspaceId']);
    const instance = { instrumentInstanceId: id(i.instrumentInstanceId, 'summary instanceId'), ownerSessionId: id(i.ownerSessionId, 'summary owner'), controlWorkspaceId: id(i.controlWorkspaceId, 'summary workspace') };
    const p = record(raw.policy, 'summary policy', ['configurationRevision', 'controlWorkspaceId', 'workspaceVerified', 'extensionEnabled', 'workspaceEnabled', 'collaborationEnabled', 'decisionOnly', 'display']);
    if (p.controlWorkspaceId !== instance.controlWorkspaceId)
        invalid('summary policy and instance workspace disagree');
    const d = record(p.display, 'summary display', DISPLAY_NAMES);
    const display = Object.fromEntries(DISPLAY_NAMES.map(key => [key, boolean(d[key], 'summary display ' + key)]));
    const policy = { configurationRevision: revision(p.configurationRevision, 'summary policy revision'), controlWorkspaceId: instance.controlWorkspaceId,
        workspaceVerified: boolean(p.workspaceVerified, 'summary workspace verified'), extensionEnabled: boolean(p.extensionEnabled, 'summary extension enabled'), workspaceEnabled: boolean(p.workspaceEnabled, 'summary workspace enabled'), collaborationEnabled: boolean(p.collaborationEnabled, 'summary collaboration enabled'),
        ...(p.decisionOnly === undefined ? {} : { decisionOnly: boolean(p.decisionOnly, 'summary decision-only mode') }), display };
    if (policy.collaborationEnabled && (!policy.workspaceVerified || !policy.extensionEnabled || !policy.workspaceEnabled))
        invalid('summary collaboration and workspace policy disagree');
    return { sessionId, caller, instance, policy };
}
function parseSessionSummary(value) {
    const raw = record(value, 'session summary', ['sessionId', 'caller', 'instance', 'policy', 'records', 'health', 'inputDecisionVisible', 'inputProgressScope']);
    const { sessionId, caller, instance, policy } = parseSummaryIdentity(raw);
    let records = null;
    if (raw.records !== null) {
        const r = record(raw.records, 'summary records', ['businessRevision', 'viewerRevision', 'summary']);
        const s = record(r.summary, 'summary counts', ['countingScope', 'pendingUserDecisionCount', 'decisionSource']);
        if (s.countingScope !== 'instance' && s.countingScope !== 'assignment')
            invalid('summary counting scope is unavailable');
        records = { businessRevision: revision(r.businessRevision, 'summary business revision'), viewerRevision: revision(r.viewerRevision, 'summary viewer revision'),
            summary: { ...decisionSource(s.decisionSource), countingScope: s.countingScope, pendingUserDecisionCount: revision(s.pendingUserDecisionCount, 'summary pending count') } };
    }
    const health = summaryArray(raw.health, 'summary health', 1).map(value => {
        const h = record(value, 'summary health row', ['scope', 'status', 'reason']);
        if (h.scope !== 'records' || h.status !== 'unknown')
            invalid('unsupported summary health scope');
        return { scope: 'records', status: 'unknown', reason: id(h.reason, 'summary health reason') };
    });
    if (!policy.collaborationEnabled ? records !== null || health.length !== 0 : records === null ? health.length !== 1 : health.length !== 0)
        invalid('summary record coverage and health disagree');
    const visible = raw.inputDecisionVisible === undefined ? undefined : boolean(raw.inputDecisionVisible, 'input decision visibility');
    if (visible && (!policy.display.inputSummary || records === null || (policy.decisionOnly && sessionId !== instance.ownerSessionId)))
        invalid('input decision visibility lacks coverage');
    const scope = raw.inputProgressScope === undefined ? undefined : summaryVersion(raw.inputProgressScope);
    if (scope !== undefined && (!visible || records?.summary.countingScope !== 'instance'))
        invalid('input progress scope lacks instance permission');
    return freeze({ sessionId, caller, instance, policy, records, health, ...(visible === undefined ? {} : { inputDecisionVisible: visible }),
        ...(scope === undefined ? {} : { inputProgressScope: scope }) });
}
export function parseSessionSummaryBatch(value) {
    const raw = record(value, 'session summary batch', ['rows']);
    const rows = summaryArray(raw.rows, 'summary rows', SUMMARY_BATCH_LIMIT).map((value) => {
        const row = record(value, 'summary result'), sessionId = id(row.sessionId, 'summary result sessionId');
        if (row.status === 'current') {
            record(row, 'current summary', ['sessionId', 'status', 'version', 'summary']);
            const summary = parseSessionSummary(row.summary);
            if (summary.sessionId !== sessionId)
                invalid('summary result belongs to another session');
            return { sessionId, status: 'current', version: summaryVersion(row.version), summary };
        }
        if (row.status === 'unchanged') {
            record(row, 'unchanged summary', ['sessionId', 'status', 'version']);
            return { sessionId, status: 'unchanged', version: summaryVersion(row.version) };
        }
        record(row, 'unavailable summary', ['sessionId', 'status', 'reason']);
        if (row.status !== 'unavailable')
            invalid('unsupported summary result status');
        return { sessionId, status: 'unavailable', reason: id(row.reason, 'summary unavailable reason') };
    });
    if (new Set(rows.map(row => row.sessionId)).size !== rows.length)
        invalid('duplicate summary result session');
    return freeze({ rows });
}
/** Current input-dock facts only: counts and display labels, not actionable records or window rows. */
export const INPUT_PROGRESS_RESPONSE_LIMIT = 64 * 1024;
const taskProgressKeys = ['unmarked', 'not-started', 'in-progress', 'blocked', 'delivered'];
const usageKeys = ['capacity', 'used', 'available', 'overcommitted', 'overage', 'gap'];
function parseProgressUsage(row) {
    const nonnegative = (value) => value === null ? null : revision(value, 'progress usage');
    const gap = row.gap;
    if (gap !== null && (typeof gap !== 'number' || !Number.isSafeInteger(gap) || Object.is(gap, -0)))
        invalid('invalid progress gap');
    return { capacity: nonnegative(row.capacity), used: revision(row.used, 'progress used'), available: nonnegative(row.available),
        overcommitted: boolean(row.overcommitted, 'progress overcommitted'), overage: nonnegative(row.overage), gap };
}
export function parseInputProgress(value) {
    const raw = record(value, 'input progress', ['sessionId', 'caller', 'instance', 'policy', 'policyGrants', 'scope', 'records', 'windows', 'ownerDecisionPolicy', 'health', 'team', 'deliveryMap']);
    const identity = parseSummaryIdentity(raw);
    const team = parseTeamSummary(raw.team);
    if (team?.role === 'lead' && identity.sessionId !== identity.instance.ownerSessionId
        || team?.role === 'member' && identity.sessionId === identity.instance.ownerSessionId)
        invalid('team role and session identity disagree');
    if (!identity.policy.collaborationEnabled || !identity.policy.display.inputSummary)
        invalid('input progress requires current display permission');
    const grants = record(raw.policyGrants, 'progress grants', ['revision']);
    const policyGrants = { revision: revision(grants.revision, 'progress grant revision') };
    const s = record(raw.scope, 'progress scope');
    let scope;
    if (s.kind === 'coordinator') {
        record(s, 'progress coordinator scope', ['kind']);
        scope = { kind: s.kind };
    }
    else {
        record(s, 'progress assigned scope', ['kind', 'workflowId', 'ticketIds']);
        if (s.kind !== 'assigned')
            invalid('invalid progress scope');
        const workflowId = s.workflowId === null ? null : id(s.workflowId, 'progress assigned workflow');
        const ticketIds = summaryArray(s.ticketIds, 'progress assigned tickets', INPUT_PROGRESS_RESPONSE_LIMIT).map(value => id(value, 'progress ticket'));
        if ((workflowId === null && ticketIds.length !== 0) || new Set(ticketIds).size !== ticketIds.length)
            invalid('inconsistent progress assignment');
        scope = { kind: s.kind, workflowId, ticketIds };
    }
    const num = (value) => revision(value, 'progress count or revision');
    let records = null;
    if (raw.records !== null) {
        const r = record(raw.records, 'progress records', ['summary', 'workflows', 'needsRecordCheck']);
        const summary = record(r.summary, 'progress counts', ['countingScope', 'totalTickets', 'totalTaskReferences', 'pendingUserDecisionCount', 'decisionSource', 'awaitingImplementationCount']);
        const countingScope = scope.kind === 'coordinator' ? 'instance' : 'assignment';
        if (summary.countingScope !== countingScope)
            invalid('progress counts do not belong to the authorized scope');
        if (summary.totalTickets !== 0 || summary.awaitingImplementationCount !== 0)
            invalid('legacy progress counts are not supported');
        const workflows = summaryArray(r.workflows, 'progress workflows', INPUT_PROGRESS_RESPONSE_LIMIT).map(value => {
            const w = record(value, 'progress workflow', ['workflowId', 'lastActivity', 'ticketCount', 'referenceCount', 'axes']);
            const workflowId = id(w.workflowId, 'progress workflow');
            if (scope.kind === 'assigned' && workflowId !== scope.workflowId)
                invalid('progress workflow exceeds the authorized scope');
            if (!Array.isArray(w.axes) || w.axes.length || w.ticketCount !== 0)
                invalid('legacy ticket progress is not supported');
            return { workflowId, lastActivity: num(w.lastActivity), ticketCount: 0, referenceCount: num(w.referenceCount), axes: [] };
        });
        records = { summary: { ...decisionSource(summary.decisionSource), countingScope, totalTickets: num(summary.totalTickets), totalTaskReferences: num(summary.totalTaskReferences),
                pendingUserDecisionCount: num(summary.pendingUserDecisionCount), awaitingImplementationCount: num(summary.awaitingImplementationCount) },
            workflows, needsRecordCheck: boolean(r.needsRecordCheck, 'progress record check') };
    }
    let windows = null;
    if (raw.windows !== null) {
        const w = record(raw.windows, 'progress windows', ['S']);
        const s = record(w.S, 'progress S', [...usageKeys, 'countKnown', 'depth']);
        const usage = parseProgressUsage(s);
        const d = s.depth === null ? null : record(s.depth, 'progress depth', ['direct', 'deeper', 'unknown']);
        const depth = d === null ? null : { direct: num(d.direct), deeper: num(d.deeper), unknown: num(d.unknown) };
        if (depth !== null && depth.direct + depth.deeper + depth.unknown !== usage.used)
            invalid('inconsistent progress S depth');
        windows = { S: { ...usage, countKnown: boolean(s.countKnown, 'progress native count known'), depth } };
    }
    let ownerDecisionPolicy;
    if (raw.ownerDecisionPolicy !== undefined) {
        const p = record(raw.ownerDecisionPolicy, 'progress recommendation', ['status', 'expiresAt']);
        if (p.status !== 'active' && p.status !== 'disabled' && p.status !== 'expired' && p.status !== 'unknown' && p.status !== 'feature-disabled')
            invalid('invalid progress recommendation status');
        ownerDecisionPolicy = { status: p.status, expiresAt: p.expiresAt === null ? null : num(p.expiresAt) };
    }
    const health = summaryArray(raw.health, 'progress coverage', 2).map(value => {
        const h = record(value, 'progress health row', ['scope', 'status', 'reason']);
        if ((h.scope !== 'records' && h.scope !== 'windows') || h.status !== 'unknown')
            invalid('invalid progress coverage');
        return { scope: h.scope, status: h.status, reason: id(h.reason, 'progress unknown reason') };
    });
    const decisions = identity.policy.decisionOnly === true;
    if (decisions && (windows !== null || team !== undefined || identity.sessionId !== identity.instance.ownerSessionId || records?.workflows.length))
        invalid('unexpected decision-only progress data');
    if ((records === null ? 1 : 0) !== health.filter(h => h.scope === 'records').length
        || (!decisions && windows === null ? 1 : 0) !== health.filter(h => h.scope === 'windows').length)
        invalid('inconsistent progress coverage');
    if ((team?.role === 'member' || team?.role === 'unknown') && (records !== null || windows !== null || ownerDecisionPolicy !== undefined))
        invalid('unexpected team instrument data');
    let deliveryMap;
    if (raw.deliveryMap !== undefined) {
        if (team || decisions || scope.kind !== 'coordinator' || identity.sessionId !== identity.instance.ownerSessionId)
            invalid('unexpected delivery map');
        const m = record(raw.deliveryMap, 'delivery map counts', ['mode', 'used', 'capacity', 'total', 'sources', 'progress', 'partial']);
        if (m.mode !== undefined && m.mode !== 'control')
            invalid('unknown delivery mode');
        const control = m.mode === 'control';
        const total = m.total === null ? null : num(m.total), used = m.used === null ? null : num(m.used);
        const capacity = m.capacity === null ? null : num(m.capacity);
        if ((total === null) !== (used === null) || used !== null && used > total || capacity === 0)
            invalid('inconsistent delivery map');
        const sources = summaryArray(m.sources, 'delivery sources', 8).map((value) => {
            const s = record(value, 'delivery source', control ? ['batch', 'source', 'status', 'readAt'] : ['batch', 'source', 'status', 'checkout', 'commit']);
            const checkout = s.checkout === undefined ? undefined : parseCheckout(s.checkout);
            const commit = s.commit === undefined ? undefined : id(s.commit, 'source commit');
            if (commit !== undefined && (!checkout || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u.test(commit))
                || checkout && (s.status === 'unavailable') !== (commit === undefined))
                invalid('unverified delivery branch');
            const source = { batch: id(s.batch, 'delivery batch'), source: id(s.source, 'delivery path'),
                ...(checkout ? { checkout } : {}), ...(commit ? { commit } : {}) };
            if (!control && s.status === undefined)
                return source;
            if (total !== null || s.status !== 'current' && s.status !== 'stale' && s.status !== 'unavailable')
                invalid('invalid partial source status');
            if (control) {
                const readAt = s.readAt === null ? null : num(s.readAt);
                if ((s.status === 'unavailable') !== (readAt === null))
                    invalid('invalid control read time');
                return { ...source, status: s.status, readAt };
            }
            return { ...source, status: s.status };
        });
        if (!sources.length || (total === null) !== (m.progress === null))
            invalid('inconsistent delivery coverage');
        let progress = null;
        if (m.progress !== null) {
            const p = record(m.progress, 'delivery progress', ['completed', 'inProgress', 'blocked']);
            const completed = num(p.completed), inProgress = num(p.inProgress), blocked = num(p.blocked);
            if (used !== inProgress || completed + inProgress + blocked > total)
                invalid('inconsistent delivery progress');
            progress = { completed, inProgress, blocked };
        }
        if (control && (sources.length !== 1 || total !== null || capacity !== null))
            invalid('invalid control summary');
        let partial;
        if (m.partial !== undefined) {
            const p = record(m.partial, 'partial progress', ['total', 'unknown', 'idle', 'completed', 'inProgress', 'blocked']);
            partial = { total: num(p.total), unknown: num(p.unknown), idle: num(p.idle), completed: num(p.completed),
                inProgress: num(p.inProgress), blocked: num(p.blocked) };
            if (control || total !== null || !partial.unknown || sources.some(s => s.status !== 'current')
                || partial.total !== partial.unknown + partial.idle + partial.completed + partial.inProgress + partial.blocked)
                invalid('inconsistent partial progress');
        }
        deliveryMap = { ...(control ? { mode: 'control' } : {}), used, capacity, total, sources, progress,
            ...(partial ? { partial } : {}) };
    }
    const result = { ...identity, ...(deliveryMap === undefined ? {} : { deliveryMap }), policyGrants, scope, records, windows, ...(ownerDecisionPolicy === undefined ? {} : { ownerDecisionPolicy }), health, ...(team === undefined ? {} : { team }) };
    // Exact JSON payload bytes, not a cap on transport framing or cold storage validation.
    const json = JSON.stringify(result);
    if (json.length > INPUT_PROGRESS_RESPONSE_LIMIT || new TextEncoder().encode(json).byteLength > INPUT_PROGRESS_RESPONSE_LIMIT)
        invalid('input-progress-response-budget-exceeded');
    return freeze(result);
}
function authoringRevision(value) {
    if (Object.is(value, -0))
        invalid('authoring revision must be a lossless JSON number');
    return revision(value, 'authoring revision');
}
export function parseAuthoringRequest(value) {
    const row = record(value, 'authoring request');
    const { action } = row;
    if (action === 'status') {
        record(row, 'authoring status', ['action', 'sessionId']);
        return freeze({ action, sessionId: id(row.sessionId, 'sessionId') });
    }
    if (action === 'read') {
        record(row, 'authoring read', ['action', 'workspaceId']);
        return freeze({ action, workspaceId: id(row.workspaceId, 'workspaceId') });
    }
    if (action !== 'arm' && action !== 'cancel')
        invalid('unsupported authoring action');
    record(row, 'authoring change', ['action', 'workspaceId', 'revision']);
    return freeze({ action, workspaceId: id(row.workspaceId, 'workspaceId'), revision: authoringRevision(row.revision) });
}
export function parseAuthoringView(value) {
    const row = record(value, 'authoring view', ['revision', 'pending', 'lastSessionId', 'active', 'uncertain']);
    if (row.active !== undefined && (row.pending !== false || row.lastSessionId !== undefined))
        invalid('session status cannot include a workspace designation');
    if (row.uncertain !== undefined && (row.uncertain !== true || row.pending !== true))
        invalid('only a pending designation may be uncertain');
    return freeze({ revision: authoringRevision(row.revision), pending: boolean(row.pending, 'pending'),
        ...(row.uncertain === true && { uncertain: true }),
        ...(row.lastSessionId === undefined ? {} : { lastSessionId: id(row.lastSessionId, 'lastSessionId') }),
        ...(row.active === undefined ? {} : { active: boolean(row.active, 'active') }) });
}
// Keep the original canonical order: stored grant and replay hashes depend on it.
export const DELIVERY_LEGACY_RIGHTS = ['facts', 'link', 'report', 'inboxBody', 'inboxUpdate'];
export const DELIVERY_RIGHTS = [...DELIVERY_LEGACY_RIGHTS, 'propose', 'decide', 'delivery', 'inquire'];
export const DELIVERY_SUBJECT_RIGHTS = {
    lead: DELIVERY_RIGHTS,
    operator: [...DELIVERY_LEGACY_RIGHTS, 'inquire'],
    member: ['facts', 'report', 'propose', 'delivery', 'inquire'],
};
export const DELIVERY_PREREQUISITES = {
    propose: 'facts', decide: 'facts', delivery: 'facts', inquire: 'facts', link: 'facts', report: 'facts', inboxUpdate: 'inboxBody',
};
export const INBOX_RIGHTS = ['inboxBody', 'inboxUpdate'];
export function parseDeliveryInput(value) {
    const input = record(value, 'delivery input', ['sessionId', 'request']);
    return Object.freeze({ sessionId: id(input.sessionId, 'sessionId'), request: parseHostJson(input.request) });
}
export function parseInboxScope(value) {
    const input = record(value, 'inbox scope', ['workspaceId']);
    return { workspaceId: nullableId(input.workspaceId, 'workspaceId') };
}
export function parseInboxEdit(value) {
    const r = record(value, 'inbox setting', ['workspaceId', 'expectedRevision', 'enabled']);
    const workspaceId = nullableId(r.workspaceId, 'workspaceId');
    return { workspaceId, expectedRevision: revision(r.expectedRevision, 'expectedRevision'),
        enabled: workspaceId !== null && r.enabled === null ? null : boolean(r.enabled, 'enabled') };
}
export function parseDeliveryPolicy(value) {
    const row = record(value, 'delivery policy', ['enabled', 'level', 'grants']);
    const grants = record(row.grants, 'delivery grants', ['lead', 'operator', 'member']);
    function permissions(subject) {
        const list = array(grants[subject], 'delivery permissions');
        const rights = DELIVERY_RIGHTS.filter(right => list.includes(right));
        if (rights.length !== list.length || rights.some(right => !DELIVERY_SUBJECT_RIGHTS[subject].includes(right)
            || DELIVERY_PREREQUISITES[right] && !list.includes(DELIVERY_PREREQUISITES[right])))
            invalid('invalid delivery permissions');
        return rights;
    }
    if (row.level !== 'L0' && row.level !== 'L1')
        invalid('invalid delivery level');
    return freeze({ enabled: boolean(row.enabled, 'enabled'), level: row.level,
        grants: { lead: permissions('lead'), operator: permissions('operator'), member: permissions('member') } });
}
export function parseDeliveryPolicyEdit(value) {
    const row = record(value, 'delivery policy edit', ['workspaceId', 'expectedRevision', 'policy', 'confirmed']);
    if (row.confirmed !== true)
        invalid('explicit delivery authorization required');
    return { workspaceId: nullableId(row.workspaceId, 'workspaceId'), expectedRevision: revision(row.expectedRevision, 'expectedRevision'),
        policy: row.policy === null ? null : parseDeliveryPolicy(row.policy), confirmed: true };
}
function observationToken(value) {
    if (typeof value !== 'string' || !/^[a-f0-9]{32}$/u.test(value))
        invalid('invalid full observation token');
    return value;
}
export function parseObservedSessionRequest(value) {
    const raw = record(value, 'full observation request', ['sessionId', 'token']);
    return { sessionId: id(raw.sessionId, 'sessionId'), ...(raw.token === undefined ? {} : { token: observationToken(raw.token) }) };
}
export function parseObservedSessionEnvelope(value) {
    const raw = record(value, 'full observation result');
    const sessionId = id(raw.sessionId, 'sessionId');
    if (raw.status === 'unchanged') {
        record(raw, 'unchanged full observation', ['status', 'sessionId', 'token']);
        return { status: 'unchanged', sessionId, token: observationToken(raw.token) };
    }
    if (raw.status !== 'current')
        invalid('invalid full observation status');
    record(raw, 'current full observation', ['status', 'sessionId', 'token', 'snapshot']);
    if (!Object.hasOwn(raw, 'snapshot'))
        invalid('missing full observation snapshot');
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
            invalid('remote JSON exceeds maximum depth');
        if (input === null || typeof input === 'string' || typeof input === 'boolean')
            return input;
        if (typeof input === 'number') {
            if (!Number.isFinite(input) || Object.is(input, -0))
                invalid('remote number must be lossless JSON');
            return input;
        }
        if (typeof input !== 'object' || input === null)
            invalid('remote value must be JSON data');
        if (ancestors.has(input))
            invalid('remote JSON must not cycle');
        ancestors.add(input);
        // This is evidence gathered during strict validation, never permission to skip it.
        if (inspectImmutable && !Object.isFrozen(input))
            immutable = false;
        try {
            if (Array.isArray(input))
                return array(input, 'remote array').map(entry => visit(entry, depth + 1));
            const raw = record(input, 'remote object');
            return Object.fromEntries(Object.entries(raw).map(([key, entry]) => [key, visit(entry, depth + 1)]));
        }
        finally {
            ancestors.delete(input);
        }
    };
    return { value: freeze(visit(value, 0)), immutable };
}
export function parseHostJson(value) { return hostJsonRepresentation(value).value; }
/** Mount-local, weakly keyed representation cache. Only the strict validator above can
 * establish eligibility; a frozen root with mutable descendants never enters the cache.
 * One detached graph (no serialized string) lives at most as long as its source key.
 * Ordinary parseHostJson calls deliberately retain their validate-and-detach semantics. */
export function createHostJsonRepresentation() {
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
export function parsePolicyGrants(value) {
    const raw = record(value, 'policy grants', ['schemaVersion', 'revision', 'grants']);
    if (raw.schemaVersion !== 1)
        invalid('unsupported policy grant version');
    const grants = array(raw.grants, 'policy grants').map(value => {
        const row = record(value, 'policy grant', ['sessionId', 'enabled']);
        return { sessionId: id(row.sessionId, 'grant sessionId'), enabled: boolean(row.enabled, 'grant enabled') };
    });
    if (new Set(grants.map(row => row.sessionId)).size !== grants.length)
        invalid('duplicate policy grant');
    return freeze({ schemaVersion: 1, revision: revision(raw.revision, 'grant revision'), grants });
}
function strict(name, parse) { return { mode: 'strict', typeSymbol: REMOTE_NAMESPACE + '#' + name, create: () => ({ parse }) }; }
const sessionCodec = strict('SessionId', value => id(value, 'sessionId'));
const jsonCodec = strict('Json', parseHostJson);
const revisionCodec = strict('Revision', value => revision(value, 'expectedRevision'));
function descriptor(method, parameters, result) {
    return { id: '@lmgatex/dsh-workflows#' + REMOTE_NAMESPACE + '/' + method, service: REMOTE_NAMESPACE, namespace: REMOTE_NAMESPACE, method,
        invocation: { kind: 'direct' }, parameters: parameters.map(([name, codec]) => ({ name, wire: name, source: 'json', codec })), result,
        ...((deliveryMethods.some(name => name === method) || method === 'readSession' || method === 'readObservedSession' || method === 'readSummaries' || method === 'readInputProgress' || method === 'readSupervision' || method === 'historyAction' || method === 'documentMapping') ? { cancellation: { parameter: 'signal' } } : {}) };
}
/** The same strict contract is registered on Host and selected by Client $mount. */
export const REMOTE_CONTRIBUTION = Object.freeze({
    package: '@lmgatex/dsh-workflows',
    descriptors: Object.freeze([
        descriptor('workflows', [['request', strict('WorkflowRequest', parseWorkflowRequest)]], jsonCodec),
        descriptor('authoringSession', [['request', strict('AuthoringRequest', parseAuthoringRequest)]], strict('AuthoringView', parseAuthoringView)),
        ...deliveryMethods.map(method => descriptor(method, [['input', strict('DeliveryInput', parseDeliveryInput)]], jsonCodec)),
        descriptor('readDeliveryPolicy', [['input', strict('InboxScope', parseInboxScope)]], jsonCodec),
        descriptor('saveDeliveryPolicy', [['input', strict('DeliveryPolicyEdit', parseDeliveryPolicyEdit)]], jsonCodec),
        descriptor('readInboxSettings', [['input', strict('InboxScope', parseInboxScope)]], jsonCodec),
        descriptor('saveInboxSettings', [['input', strict('InboxEdit', parseInboxEdit)]], jsonCodec),
        descriptor('readLoader', [], jsonCodec),
        descriptor('readLoaderImpact', [], jsonCodec),
        descriptor('saveLoader', [['next', strict('Boolean', value => boolean(value, 'next'))]], jsonCodec),
        descriptor('readPolicy', [], strict('PolicySnapshot', parsePolicySnapshot)),
        descriptor('savePolicy', [['intent', strict('PolicyIntent', parsePolicyIntent)], ['expectedRevision', revisionCodec]], strict('PolicySnapshot', parsePolicySnapshot)),
        descriptor('readSupervision', [['sessionId', sessionCodec]], jsonCodec),
        descriptor('listWorkspaces', [], jsonCodec), descriptor('readSession', [['sessionId', sessionCodec]], jsonCodec),
        descriptor('readSummaries', [['request', strict('SessionSummaryRequest', parseSessionSummaryRequest)]], strict('SessionSummaryBatch', parseSessionSummaryBatch)),
        descriptor('readInputProgress', [['sessionId', sessionCodec]], strict('InputProgress', parseInputProgress)),
        descriptor('historyAction', [['sessionId', sessionCodec], ['request', jsonCodec]], jsonCodec),
        descriptor('readObservedSession', [['request', strict('ObservedSessionRequest', parseObservedSessionRequest)]], strict('ObservedSessionResult', parseObservedSessionResult)),
        descriptor('documentMapping', [['sessionId', sessionCodec], ['request', jsonCodec]], jsonCodec),
    ]),
});
