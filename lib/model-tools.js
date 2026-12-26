import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import { MODEL_READ_LIMIT, MODEL_RECEIPT_LIMIT, canonicalJson, createModelOutput, jsonBytes, modelEnvelope, modelReceipt, packModelRows, previewText, ModelOutputError } from './controls/model-output.js';
import { ControlsError, record } from './controls/validation.js';
import { ResourceError } from './controls/resources.js';
import { responsibilityRead } from './controls/remote-contract.js';
import { historyReferenceCoverage } from './controls/history.js';
import { modelRecommendationOutcome, modelRecommendationSelection } from './controls/recommendation-contract.js';
import { parseDecisionReadQuery, parseRecordReadQuery } from './model-tool-contract.js';
const inboxTool = 'workflows_inbox';
const decisionTool = 'workflows_decision';
const recordTool = 'workflows_record';
const contentDomains = {
    workflows_controls: ['policy'], workflows_history: ['history'], workflows_worktree: ['worktree-binding', 'observation'],
    workflows_resource: ['resource'], workflows_audit: ['audit'],
};
export function isContentTool(name) {
    return Object.hasOwn(contentDomains, name);
}
const controlsMessages = {
    'invalid-input': 'Invalid request; check the documented tool input.',
    'invalid-state': 'Instrument state is unavailable or invalid.',
    'revision-conflict': 'Current revision changed; reread the current view.',
    'unknown-session': 'Session is unavailable.',
    'unknown-workspace': 'Workspace is unavailable.',
    'association-conflict': 'Session or record association did not match.',
    'concurrent-update': 'Concurrent update; reread the current state.',
    'storage-uncertain': 'Storage outcome is uncertain; do not assume the effect failed.',
    'access-denied': 'Access denied to this instrument operation.',
    'operation-conflict': 'Operation id conflicts with a previously registered operation.',
    'feature-disabled': 'This collaboration operation is disabled or unavailable.',
    'deadline-exceeded': 'The instrument operation exceeded its deadline.',
};
const resourceMessages = {
    'access-denied': controlsMessages['access-denied'], 'invalid-state': controlsMessages['invalid-state'], 'concurrent-update': controlsMessages['concurrent-update'],
    'resource-busy': 'The resource is busy.', 'identity-conflict': 'Resource identity did not match.',
    unsupported: 'This resource operation is unsupported.', quarantined: 'The resource is quarantined.',
};
const outputMessages = {
    'invalid-budget': 'Invalid model output budget.', 'invalid-limit': 'Page limit must be between 1 and 100.',
    'output-budget-exceeded': 'Model output exceeded its fixed budget.', 'row-too-large': 'The selected row exceeds its preview budget.',
    'invalid-content': 'Selected content is not valid JSON data.', 'invalid-source': 'Selected source identity is invalid.',
    'invalid-configuration': 'Model output configuration is invalid.', 'invalid-selector': 'The model selector is invalid.',
    'invalid-locator': 'Content locator is invalid for this caller, mount or representation.',
    'invalid-cursor': 'Page cursor is invalid for this caller, query, mount or representation.',
    'revision-conflict': 'Current view changed; reopen its first page.',
    unavailable: 'Selected source is unavailable in current authorized coverage.',
    'invalid-offset': 'Content offset must select a UTF-8 code-point boundary.',
};
// Selected input/permission guidance, not an arbitrary exception's message or metadata.
const knownGuidance = {
    'access-denied': ['agent policy write requires explicit operator delegation', 'session history requires actual owner coordinator'],
    'feature-disabled': ['this tool only reads recorded resources; pass {action:"read", resourceId}. Creating, borrowing and retiring trees is Git work you do with the host tools.'],
    'revision-conflict': ['current-view-changed: current source identity or scope changed'],
    'association-conflict': ['binding does not belong to this owner', 'observation does not belong to this owner'],
    'invalid-input': ['unknown binding operation', 'unsupported provider; accepted provider values: spawn, fork'],
};
export function modelDiagnosticCode(error, fallback) {
    if (error instanceof ControlsError && Object.hasOwn(controlsMessages, error.code))
        return error.code;
    if (error instanceof ResourceError && Object.hasOwn(resourceMessages, error.code))
        return error.code;
    if (error instanceof ModelOutputError && Object.hasOwn(outputMessages, error.code))
        return error.code;
    return fallback;
}
/** Only use for errors crossing a plugin model tool boundary, after checking the exact signal. */
export function modelAdapterError(error) {
    const code = modelDiagnosticCode(error, 'plugin-error');
    if (error instanceof ControlsError && Object.hasOwn(controlsMessages, code)) {
        return new ControlsError(error.code, knownGuidance[error.code]?.includes(error.message) === true ? error.message : controlsMessages[error.code]);
    }
    if (error instanceof ResourceError && Object.hasOwn(resourceMessages, code))
        return new ResourceError(error.code, resourceMessages[error.code]);
    if (error instanceof ModelOutputError && Object.hasOwn(outputMessages, code)) {
        const reason = code === 'revision-conflict' && (error.reason === 'current-view-changed' || error.reason === 'content-version-changed') ? error.reason : undefined;
        return new ModelOutputError(code, reason === 'content-version-changed' ? 'Selected content changed; reopen its current view before reading.' : outputMessages[code], reason);
    }
    return new ModelOutputError('plugin-error', 'Plugin operation failed; source outcome may be unknown.');
}
export function sourceKey(domain, ...ids) {
    return createHash('sha256').update(JSON.stringify([domain, ...ids])).digest('hex');
}
export function sourceVersion(value) {
    return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
export function modelSource(domain, ids, version, value) {
    return { domain, key: sourceKey(domain, ...ids), sourceVersion: String(version), value };
}
const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {};
const list = (value) => Array.isArray(value) ? value : [];
/** A persisted program diagnostic can contain arbitrary backend text; do not inspect its
 * wording or redact authored fields on the surrounding record. */
export function modelBackendDiagnostic(value) {
    return 'diagnostic' in value && value.diagnostic != null ? Object.freeze({ ...value, diagnostic: 'diagnostic-detail-unavailable' }) : value;
}
export function modelObservationDiagnostic(value) {
    const check = object('check' in value ? value.check : undefined), projected = modelBackendDiagnostic(check);
    return projected === check ? value : Object.freeze({ ...value, check: projected });
}
function binding(identity, tool = recordTool) {
    return { instanceId: identity.instance.instrumentInstanceId, workspaceId: identity.instance.controlWorkspaceId,
        callerSessionId: identity.sessionId, principal: identity.caller.principalId, scopeFingerprint: sourceVersion(identity.scope),
        ...(tool === recordTool ? {} : { detailTool: tool }) };
}
function identityFields(identity, decisionOnly = false) {
    const scope = identity.scope;
    if (decisionOnly)
        return { instance: identity.instance, sessionId: identity.sessionId, scope: { kind: scope.kind } };
    return { instance: identity.instance, sessionId: identity.sessionId, scope: scope.kind === 'coordinator' ? scope : { kind: scope.kind, workflowId: scope.workflowId, ticketCount: scope.ticketIds.length, fingerprint: sourceVersion(scope) } };
}
/** Domain-selected fields remain exact within their JSON byte budget. Oversized display
 * values live only in previews; critical coverage is never turned into display text. */
function previewFields(fields, byteLimit = 256) {
    const exact = {}, previews = {};
    for (const [key, value] of Object.entries(fields)) {
        if (value === undefined)
            continue;
        if (key === 'coverage' || jsonBytes(value) <= byteLimit)
            exact[key] = value;
        else
            previews[key] = previewText(typeof value === 'string' ? value : canonicalJson(value), byteLimit);
    }
    return { ...exact, ...(Object.keys(previews).length ? { previews } : {}) };
}
const pick = (row, keys) => Object.fromEntries(keys.filter(key => row[key] !== undefined).map(key => [key, row[key]]));
/** Only the inbox returns already packed original blocks. Never promote them through
 * the generic schema-2 fast path used for older, independent tool projections. */
function inboxPage(value) {
    return value.schemaVersion === 2 && value.representationVersion === 2 && value.kind === 'page'
        && value.action === 'list' && Array.isArray(value.items);
}
function inboxResult(raw, data) {
    if ((raw.action === 'list' || raw.action === 'group') && inboxPage(data))
        return data;
    if (data.schemaVersion === 2 && data.representationVersion === 2 && raw.action === data.action) {
        if (raw.action === 'groups' && data.kind === 'page' && Array.isArray(data.groups))
            return data;
        if ((raw.action === 'focus' || raw.action === 'unfocus') && data.kind === 'receipt'
            && data.operationId === raw.operationId && typeof data.changed === 'boolean')
            return data;
    }
    if (raw.action === 'update' && data.action === 'update' && data.kind === 'receipt'
        && data.schemaVersion === 2 && data.representationVersion === 2 && data.operationId === raw.operationId
        && Array.isArray(data.results) && (data.refresh === undefined || raw.refresh === true && inboxPage(object(data.refresh))))
        return data;
    throw new ModelOutputError('invalid-content', 'Invalid inbox result');
}
function isDecisionSource(source) {
    const row = object(source.value);
    return source.domain === 'records' && typeof row.workflowId === 'string' && typeof row.decisionId === 'string'
        && source.key === sourceKey('records', 'decision', row.workflowId, row.decisionId);
}
function decisionRecommendationFields(row) {
    return {
        recommendationSupport: modelRecommendationOutcome(row.recommendationSupport),
        policySelection: modelRecommendationSelection(row.policySelection),
    };
}
// Both locator issuance and authorized chunk reads hash the same redacted body.
function decisionSource(source, decisionOnly) {
    if (!isDecisionSource(source))
        throw new ModelOutputError('unavailable', 'Selected decision unavailable');
    const row = object(source.value);
    const { policyBinding: _binding, ...regularFields } = row;
    const fields = decisionOnly ? pick(row, ['workflowId', 'decisionId', 'revision', 'creator', 'provenance', 'view', 'registration', 'updatedAt']) : regularFields;
    const value = decisionOnly ? pick(object(row.value), ['question', 'status', 'pending', 'context', 'options', 'recommendation', 'impact', 'addressee', 'result']) : row.value;
    return { domain: 'records', key: source.key, sourceVersion: source.sourceVersion, value: { ...fields, ...decisionRecommendationFields(row), value } };
}
const queryFields = ['kind', 'workflowId', 'recordId', 'limit', 'cursor'];
const queryStringFields = ['workflowId', 'recordId', 'cursor'];
function parseQuery(value, kinds) {
    const q = value === undefined ? {} : record(value, 'model current query', queryFields);
    if (q.kind !== undefined && (typeof q.kind !== 'string' || !kinds.includes(q.kind)))
        throw new ControlsError('invalid-input', 'query kind must be one of: ' + kinds.join(', '));
    for (const field of queryStringFields)
        if (q[field] !== undefined && typeof q[field] !== 'string')
            throw new ControlsError('invalid-input', field + ' must be a string');
    const limit = q.limit ?? 20;
    if (!Number.isSafeInteger(limit) || Number(limit) < 1 || Number(limit) > 100)
        throw new ControlsError('invalid-input', 'limit must be between 1 and 100');
    return { ...q, limit: Number(limit) };
}
/** One model adapter per Host mount; all tools share these stateless authenticated selectors. */
export function createModelTools(runtime) {
    const output = createModelOutput();
    // Request-local routing only. The host and source resolvers still authorize each read.
    const selection = new AsyncLocalStorage();
    const withTools = (tools, run) => selection.run(tools, run);
    const hasRecord = () => (selection.getStore()?.record ?? true) === true;
    const bodyLink = (who, origin, source, placeholder = false) => {
        const tool = origin === decisionTool || (!hasRecord() && isContentTool(origin)) ? origin : recordTool;
        const locator = placeholder ? output.locatorPlaceholder : output.locator;
        return { tool, action: isContentTool(tool) ? 'content' : 'detail', locator: locator(binding(who, tool), source) };
    };
    const projectedHistory = new WeakMap();
    // All locator issuers and the authorized detail resolver must hash the same safe body.
    const contentSource = (source) => {
        if (isDecisionSource(source))
            return decisionSource(source, false);
        const row = object(source.value);
        let value = source.value;
        if (source.domain === 'resource') {
            const safe = modelBackendDiagnostic(row);
            if (safe !== row)
                value = safe;
        }
        else if (source.domain === 'worktree-binding' || source.domain === 'observation') {
            const current = object(row.value), safe = source.domain === 'observation' ? modelObservationDiagnostic(current) : modelBackendDiagnostic(current);
            if (safe !== current)
                value = Object.freeze({ ...row, value: safe });
        }
        else if (source.domain === 'history' && (row.sourceDomain === 'resources' || row.sourceDomain === 'worktree-bindings')) {
            // Only authorized retained source rows reach this branch. Reuse a redacted immutable
            // row by exact object identity so chunk reads retain the verified byte cache.
            const prior = projectedHistory.get(row);
            if (prior !== undefined)
                value = prior;
            else {
                const snapshot = object(row.snapshot), safe = modelBackendDiagnostic(snapshot);
                if (safe !== snapshot) {
                    const body = Object.freeze({ ...row, snapshot: safe });
                    if (Object.isFrozen(row) && Object.isFrozen(snapshot))
                        projectedHistory.set(row, body);
                    value = body;
                }
            }
        }
        return { ...source, domain: source.domain, value };
    };
    let auditReader;
    const requireReads = () => { if (!runtime.readModelIdentity || !runtime.readModelCurrent || !runtime.readModelSource)
        throw new ControlsError('feature-disabled', 'current-only model read capability unavailable; full snapshot fallback is not supported'); };
    const identity = async (caller, signal) => { requireReads(); return runtime.readModelIdentity(caller, caller.sessionId, signal); };
    const rowValue = (who, row, tool) => {
        const decisionOnly = tool === decisionTool;
        const { recommendationSupport: _support, policyBinding: _binding, policySelection: _selection, ...ordinaryPreview } = row.preview;
        const preview = decisionOnly
            ? pick(ordinaryPreview, ['decisionId', 'revision', 'question', 'status', 'pending', 'view'])
            : ordinaryPreview;
        const recommendation = isDecisionSource(row) ? decisionRecommendationFields(object(row.value)) : {};
        return { recordId: row.recordId, ...(row.workflowId === undefined ? {} : { workflowId: row.workflowId }), sourceVersion: row.sourceVersion,
            ...previewFields(preview), ...recommendation,
            ...(row.durable ? { detail: bodyLink(who, tool, decisionOnly ? decisionSource(row, true) : contentSource(row)) }
                : { observation: { recordId: row.recordId, coverage: 'live-current-only; reopen query after a change' } }) };
    };
    const pageFilter = (query, kind) => ({ kind, ...(query.workflowId === undefined ? {} : { workflowId: query.workflowId }), ...(query.recordId === undefined ? {} : { recordId: query.recordId }) });
    const preparePageCursor = (who, query, tool, kind) => query.cursor === undefined ? undefined : output.preparePageCursor(binding(who), { tool, ...pageFilter(query, kind) }, query.cursor);
    const page = (who, collection, query, tool, kind, prepared, extra = {}) => {
        const filter = pageFilter(query, kind);
        const last = prepared?.(binding(who), collection.version) ?? null;
        const selected = collection.rows.filter(row => (query.workflowId === undefined || row.workflowId === query.workflowId) && (query.recordId === undefined || row.recordId === query.recordId)).slice().sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
        const remaining = selected.filter(row => last === null || row.key > last);
        // Only selected page candidates may hash/encode bodies; untouched rows remain references.
        const rows = remaining.slice(0, query.limit).map(row => ({ key: row.key, value: rowValue(who, row, tool) }));
        return packModelRows({ rows, limit: query.limit, makeEnvelope: (emitted, index, packedMore) => {
                const more = packedMore || remaining.length > rows.length;
                const nextCursor = collection.coverage === 'current' && more && index >= 0 ? output.pageCursor(binding(who), { tool, ...filter }, collection.version, rows[index].key) : null;
                const next = nextCursor === null ? null : { tool, request: { action: 'read', query: { ...filter, limit: query.limit, cursor: nextCursor } } };
                return modelEnvelope('page', identityFields(who, tool === decisionTool), { ...extra, query: filter, coverage: collection.coverage, ...previewFields({ reason: collection.reason ?? null }), sourceVersion: collection.version, rows: emitted.map(row => row.value), shown: emitted.length, total: collection.coverage === 'current' ? selected.length : null, more: collection.coverage === 'current' ? more : null, nextCursor, next });
            } });
    };
    const decisions = async (caller, rawQuery, signal, admitted) => {
        signal.throwIfAborted();
        const query = parseDecisionReadQuery(rawQuery);
        const prepared = query.cursor === undefined ? undefined : preparePageCursor(admitted ?? await identity(caller, signal), query, decisionTool, 'decision');
        requireReads();
        const view = await runtime.readModelCurrent(caller, caller.sessionId, signal, 'decision');
        const selected = view.collections.decision;
        if (!selected)
            throw new ModelOutputError('unavailable', 'Decisions unavailable');
        return page(view, selected, query, decisionTool, 'decision', prepared, {
            revisions: pick(view.revisions, ['records', 'business', 'viewer']),
            capabilities: pick(object(view.records?.capabilities), ['structuredDecisionResults', 'decisionRecommendationAdoption']),
        });
    };
    const current = async (caller, rawQuery, signal, admitted) => {
        signal.throwIfAborted();
        const q = parseRecordReadQuery(rawQuery);
        const prepared = q?.cursor === undefined ? undefined : preparePageCursor(admitted ?? await identity(caller, signal), q, 'workflows_record', q.kind);
        requireReads();
        const view = await runtime.readModelCurrent(caller, caller.sessionId, signal, q?.kind);
        if (q !== undefined) {
            const selected = view.collections[q.kind];
            if (selected === undefined)
                throw new ModelOutputError('unavailable', 'Selected collection is unavailable in current authorized coverage');
            return page(view, selected, q, 'workflows_record', q.kind, prepared, { revisions: view.revisions, localCoverage: selected.coverage === 'current' ? 'local-current' : selected.coverage, ...(q.kind === 'task-reference' ? { sourceObservation: 'authored-unverified' } : {}) });
        }
        const collections = Object.fromEntries(Object.entries(view.collections).map(([kind, collection]) => { const shown = ['native-stop', 'health', 'capability', 'pending-release', 'worktree-binding', 'worktree-observation'].includes(kind) ? collection.rows.slice(0, 2).map(row => ({ recordId: row.recordId, ...previewFields(row.preview, 128) })) : []; return [kind, { rows: shown, shown: shown.length, total: collection.coverage === 'current' ? collection.rows.length : null, more: collection.coverage === 'current' && collection.rows.length > shown.length, coverage: collection.coverage, ...previewFields({ reason: collection.reason ?? null }), ...(kind === 'health' ? { counts: Object.fromEntries(['unknown', 'restricted', 'unsupported', 'pending'].map(status => [status, collection.rows.filter(row => row.preview.status === status).length])) } : {}), query: collection.coverage === 'current' ? { tool: 'workflows_record', action: 'read', query: { kind, limit: 20 } } : null }]; }));
        const policy = object(view.policy);
        const effective = modelSource('policy', ['effective', view.instance.controlWorkspaceId], view.revisions.configuration ?? 0, view.policy);
        const ownAssignment = view.scope.kind === 'assigned' ? await runtime.readModelSource(caller, caller.sessionId, { domain: 'assignment', key: sourceKey('assignment', view.sessionId) }, signal) : null;
        const scopeDetail = ownAssignment?.source === null || ownAssignment === null ? {} : { scopeDetail: { tool: 'workflows_record', action: 'detail', locator: output.locator(binding(view), contentSource(ownAssignment.source)) } };
        return modelEnvelope('current', identityFields(view), { ...scopeDetail, revisions: view.revisions, policy: { configurationRevision: policy.configurationRevision, workspaceVerified: policy.workspaceVerified, extensionEnabled: policy.extensionEnabled, workspaceEnabled: policy.workspaceEnabled, features: policy.features, windows: policy.windows, pendingDecisions: policy.pendingDecisions, sources: policy.sources, detail: { tool: 'workflows_record', action: 'detail', locator: output.locator(binding(view), contentSource(effective)) } }, records: view.records, windows: view.windows, nativeCount: view.nativeCount, collections });
    };
    const auditSources = (data) => list(object(data).episodes).map((entry, index) => { const row = object(entry), id = String(row.episodeId ?? index); return { ...modelSource('audit', [id], sourceVersion([object(data).episodeRevision ?? null, id, row.at]), row), recordId: id, durable: true, preview: { episodeId: id, observed: row.observed, possibleIssue: row.possibleIssue, severity: row.severity, verdict: row.verdict } }; });
    const readBody = async (tool, caller, request, signal) => {
        const { locator } = record(request, 'content detail', ['action', 'locator', 'offset']);
        if (typeof locator !== 'string')
            throw new ControlsError('invalid-input', 'A body locator is required');
        if (!runtime.withModelRead)
            throw new ControlsError('feature-disabled', 'Permission-ordered content read capability unavailable');
        return runtime.withModelRead(caller, caller.sessionId, signal, async () => {
            const who = await identity(caller, signal), bound = binding(who, tool);
            const verify = (fresh) => {
                if (canonicalJson(binding(fresh, tool)) !== canonicalJson(bound))
                    throw new ModelOutputError('revision-conflict', 'Current source scope changed', 'current-view-changed');
            };
            return finish(await output.readContent(bound, { locator, ...(request.offset === undefined ? {} : { offset: request.offset }) }, async (selector) => {
                // Source selection and the second identity check share the runtime permission FIFO.
                if (isContentTool(tool) && !contentDomains[tool].includes(selector.domain))
                    throw new ModelOutputError('invalid-locator', 'Content is not available through this tool');
                if (tool === decisionTool) {
                    if (selector.domain !== 'records')
                        throw new ModelOutputError('invalid-locator', 'Not a decision locator');
                    const current = await runtime.readModelCurrent(caller, caller.sessionId, signal, 'decision');
                    verify(current);
                    const row = current.collections.decision?.rows.find(row => row.key === selector.key);
                    return row ? decisionSource(row, true) : null;
                }
                if (selector.domain === 'audit') {
                    if (!auditReader)
                        throw new ModelOutputError('unavailable', 'Audit observation is unavailable');
                    const data = await auditReader(caller, signal);
                    verify(await identity(caller, signal));
                    const row = auditSources(data).find(row => row.key === selector.key);
                    return row ? contentSource(row) : null;
                }
                const result = await runtime.readModelSource(caller, caller.sessionId, selector, signal);
                verify(result.identity);
                return result.source === null ? null : contentSource(result.source);
            }, signal), tool, request);
        });
    };
    const detail = (caller, request, signal, decisionOnly = false) => readBody(decisionOnly ? decisionTool : recordTool, caller, request, signal);
    const content = async (name, caller, request, signal) => {
        if (!isContentTool(name) || hasRecord() || request.action !== 'content')
            throw new ControlsError('invalid-input', 'Use the body reader indicated by the returned locator.');
        return readBody(name, caller, request, signal);
    };
    const requireWorktreeScope = (who) => {
        if (who.scope.kind !== 'coordinator')
            throw new ControlsError('access-denied', 'worktree registry requires actual owner coordinator');
    };
    const worktrees = async (admitted, rawQuery, signal) => {
        signal.throwIfAborted();
        requireWorktreeScope(admitted);
        const q = parseQuery(rawQuery, ['binding', 'observation']), key = q.kind === 'observation' ? 'worktree-observation' : 'worktree-binding';
        const prepared = preparePageCursor(admitted, q, 'workflows_worktree', q.kind ?? 'binding');
        const view = await runtime.readModelCurrent(admitted.caller, admitted.sessionId, signal, rawQuery === undefined ? 'worktree-overview' : key);
        requireWorktreeScope(view);
        if (rawQuery !== undefined)
            return page(view, view.collections[key], q, 'workflows_worktree', q.kind ?? 'binding', prepared);
        return modelEnvelope('current', identityFields(view), { collections: Object.fromEntries(['binding', 'observation'].map(kind => { const c = view.collections[kind === 'binding' ? 'worktree-binding' : 'worktree-observation']; return [kind, { shown: 0, total: c.coverage === 'current' ? c.rows.length : null, more: c.rows.length > 0, coverage: c.coverage, query: { tool: 'workflows_worktree', action: 'read', query: { kind, limit: 20 } } }]; })), note: 'Queries include cleaned rows. Program observation, inferred association, strong binding and authored cleanup remain distinct.' });
    };
    const readPolicy = async (admitted, rawQuery, signal, read) => {
        signal.throwIfAborted();
        const q = parseQuery(rawQuery, ['defaults', 'workspace']), kind = q.kind ?? 'workspace';
        const prepared = preparePageCursor(admitted, q, 'workflows_controls', kind);
        const data = object(await read()), revision = data.revision;
        signal.throwIfAborted();
        const who = prepared === undefined ? admitted : await identity(admitted.caller, signal);
        const sources = { defaults: { rows: [{ ...modelSource('policy', ['defaults'], String(revision), data.defaults), recordId: 'defaults', durable: true, preview: { name: 'defaults' } }], version: String(revision), coverage: 'current' }, workspace: { rows: Object.entries(object(data.workspaceOverrides)).map(([key, value]) => ({ ...modelSource('policy', ['workspace', key], String(revision), value), recordId: key, durable: true, preview: { workspaceId: key } })), version: String(revision), coverage: 'current' } };
        const extra = { revision, extensionEnabled: data.extensionEnabled, completeIntent: false, reconstruction: { revision, steps: 'Read all defaults and workspace pages and their ' + (hasRecord() ? 'record.detail' : 'linked') + ' content at this revision before constructing a complete save intent; restart if revision changes.' } };
        if (rawQuery !== undefined)
            return page(who, sources[kind], q, 'workflows_controls', kind, prepared, extra);
        return modelEnvelope('current', identityFields(who), { ...extra, collections: Object.fromEntries(Object.entries(sources).map(([kind, c]) => [kind, { shown: 0, total: c.rows.length, more: c.rows.length > 0, query: { tool: 'workflows_controls', action: 'read', query: { kind, limit: 20 } } }])) });
    };
    const history = (who, raw, result, sources, signal) => {
        const data = object(result);
        const rows = list(data.rows).map(object), query = object(raw.query), isQuery = raw.action === 'query';
        const identity = identityFields(who), sourceRefresh = previewFields(object(data.sourceRefresh));
        const historyIds = list(raw.historyIds), missingIds = new Set(list(data.missingHistoryIds));
        if (rows.length !== sources.length)
            throw new ControlsError('feature-disabled', 'verified history projection capability unavailable');
        const staged = [];
        const stage = (row, index) => {
            const selected = sources[index];
            signal.throwIfAborted();
            if (selected.historyId !== row.historyId || selected.version !== row.version || selected.purged !== row.purged)
                throw new ControlsError('revision-conflict', 'history publication cut changed');
            const source = selected.purged ? null : contentSource(modelSource('history', [selected.historyId], selected.version, selected));
            const referenceCoverage = historyReferenceCoverage(selected);
            const value = { historyId: row.historyId, sequence: row.sequence, kind: row.kind, recordId: row.recordId, version: row.version, purged: row.purged, sourceDomain: row.sourceDomain, ...(referenceCoverage === undefined ? {} : { referenceCoverage }), ...previewFields({ summary: row.summary ?? null }, 192), ...(source === null ? { coverage: 'purged' } : { detail: bodyLink(who, 'workflows_history', source, true) }) };
            return { value, source };
        };
        const packed = packModelRows({ rows, limit: 100, makeEnvelope: (emitted, index, more) => {
                const last = rows[index];
                // Freeze the original cut but advance only to the last sequence actually delivered.
                const cursor = !isQuery ? null : more && last ? { ...who.instance, cut: data.cut, after: last.sequence, kind: query.kind ?? null, recordId: query.recordId ?? null } : data.nextCursor ?? null;
                const emittedIds = isQuery ? null : new Set(emitted.map(row => row.historyId));
                const remainingHistoryIds = emittedIds === null ? [] : historyIds.filter(id => !emittedIds.has(id) && !missingIds.has(id));
                const next = isQuery ? (cursor === null ? null : { tool: 'workflows_history', request: { action: 'query', query: { ...query, cursor } } }) : remainingHistoryIds.length ? { tool: 'workflows_history', request: { action: 'detail', historyIds: remainingHistoryIds } } : null;
                return modelEnvelope(isQuery ? 'page' : 'detail', identity, { revision: data.revision, coverage: data.coverage, notRecorded: data.notRecorded, sourceRevisions: data.sourceRevisions, sourceRefresh, rows: emitted.map((row, i) => (staged[i] ??= stage(row, i)).value), shown: emitted.length, next, ...(isQuery ? { cut: data.cut, total: data.total, more: more || cursor !== null, nextCursor: cursor } : { missingHistoryIds: data.missingHistoryIds, remainingHistoryIds }) });
            } });
        // Placeholder and locator have exactly the same JSON byte cost. Only delivered
        // rows pay for canonical body encoding/hash or authenticated token encryption.
        return { ...packed, rows: packed.rows.map((row, i) => {
                signal.throwIfAborted();
                const source = staged[i].source;
                return source === null ? row : { ...row, detail: bodyLink(who, 'workflows_history', source) };
            }) };
    };
    const mutationOutcome = (result) => { const outcome = runtime.modelMutationOutcome?.(result); return outcome ? { historyCapture: { status: outcome.historyCapture.status, diagnostic: outcome.historyCapture.status === 'failed' ? 'history-capture-unavailable' : null } } : {}; };
    const appliedDecision = (data, command) => list(object(data.snapshot).decisions).map(object).find(row => row.workflowId === command.workflowId && row.decisionId === command.decisionId);
    const recommendationStatus = (support) => modelRecommendationOutcome(support, support?.status === 'candidate' ? 'status-only' : 'current');
    const sameOutcome = (a, b) => a !== undefined && canonicalJson(a) === canonicalJson(b);
    const recommendationProof = async (who, data, command, signal) => {
        const outcome = data.recommendation;
        if (data.replayed !== false || outcome?.status !== 'candidate')
            return undefined;
        const row = appliedDecision(data, command), snapshot = object(data.snapshot);
        if (!row || row.revision !== data.appliedRevision || row.revision !== outcome.candidate.decisionRevision
            || !sameOutcome(row.recommendationSupport, outcome)
            || sourceVersion([snapshot.instance, snapshot.scope]) !== sourceVersion([who.instance, who.scope]))
            return { matched: false };
        // A returned CAS and history capture do not prove that its opening candidate is
        // still current. Reauthorize the decision cut without performing another write.
        const view = await runtime.readModelCurrent?.(who.caller, who.sessionId, signal, 'decision');
        signal.throwIfAborted();
        if (!view || view.collections.decision?.coverage !== 'current' || canonicalJson(binding(view)) !== canonicalJson(binding(who)))
            return { matched: false };
        const key = sourceKey('records', 'decision', command.workflowId, command.decisionId);
        const latest = object(view.collections.decision.rows.find(row => row.key === key)?.value);
        const current = latest.recommendationSupport;
        return { matched: view.revisions.business === snapshot.businessRevision && latest.revision === row.revision && sameOutcome(current, outcome), current };
    };
    const recommendationFacts = (data, command, proof, failure = false) => {
        if (data.recommendation === undefined)
            return {};
        const outcome = data.recommendation;
        const applyCurrent = appliedDecision(data, command)?.recommendationSupport;
        const current = failure ? undefined : proof === undefined ? applyCurrent : proof.current;
        // A put replay reports the latest row, not the recommendation at the original write.
        // By contrast, an adopt replay includes the persisted selection of that operation.
        const recommendation = data.replayed === true && command.action === 'put-decision' ? undefined
            : modelRecommendationOutcome(outcome, outcome.status === 'candidate' && proof?.matched !== true ? 'historical' : 'current');
        const matches = !failure && recommendation !== undefined && (outcome.status === 'candidate' ? proof?.matched === true : sameOutcome(current, outcome));
        const projectedCurrent = matches ? undefined : recommendationStatus(current);
        return { ...(recommendation === undefined ? {} : { recommendation }),
            ...(matches ? { recommendationSupportMatchesOperation: true } : {}),
            ...(projectedCurrent === undefined ? {} : { currentRecommendationSupport: projectedCurrent }) };
    };
    const decisionReceiptRead = (tool, command) => ({
        tool, action: 'read', query: { kind: 'decision', target: pick(command, ['workflowId', 'decisionId']) },
    });
    function decisionReceipt(who, raw, data, proof, failure) {
        const command = object(raw.command);
        const target = pick(command, ['workflowId', 'decisionId']);
        const facts = { action: 'apply', operationId: command.operationId, ...target,
            ...pick(data, ['appliedRevision', 'replayed']), ...pick(object(data.snapshot), ['revision', 'businessRevision', 'viewerRevision']),
            ...recommendationFacts(data, command, proof, failure !== undefined), ...mutationOutcome(data) };
        const identity = identityFields(who, true);
        const navigation = { read: decisionReceiptRead(decisionTool, command) };
        checkReceiptDiagnostics(data, failure);
        if (failure)
            return modelReceipt(identity, { ...facts, projection: 'failed', effect: 'action-returned',
                commit: data.appliedRevision === undefined ? 'not-reported' : 'confirmed', diagnostic: failure }, navigation);
        return modelReceipt(identity, facts, navigation);
    }
    // Reject unexpected diagnostic shapes without serializing their arbitrary payload.
    const checkReceiptDiagnostics = (data, failure) => {
        if (failure === undefined && [data.diagnostic, data.error].some(value => value !== undefined && value !== null && typeof value !== 'string'))
            throw new ModelOutputError('invalid-content', 'Unexpected diagnostic shape');
    };
    function receipt(name, who, raw, data, proof) {
        const command = object(raw.command), snapshot = object(data.snapshot), action = raw.action ?? name.replace('workflows_', '');
        const operationId = command.operationId ?? raw.operationId ?? (name === 'workflows_history' ? data.operationId : undefined);
        const target = { workflowId: command.workflowId ?? raw.workflowId, localTicketId: command.localTicketId ?? raw.localTicketId, decisionId: command.decisionId, bindingId: command.bindingId ?? data.bindingId, observationId: command.observationId ?? data.observationId };
        const facts = { action, ...(operationId === undefined ? {} : { operationId }), ...Object.fromEntries(Object.entries(target).filter(([, value]) => value !== undefined)), ...mutationOutcome(data) };
        for (const key of ['appliedRevision', 'replayed', 'ignored', 'generation', 'revision', 'businessRevision', 'viewerRevision', 'phase', 'domain', 'derivedHistoryDeleted', 'derivedOutcome', 'derivedPurgedRows', 'acknowledgedSuppressionRows', 'sourceRecordsDeleted', 'sourceOutcome', 'sourceRemovedVersions', 'nativeConversationDeleted', 'checkpointAppliedRevision', 'receiptRecording', 'removedVersions', 'checkpointRev', 'checkpointRevision', 'compactedThroughRevision', 'notificationRecording', 'recording', 'persistence', 'accepted', 'creation', 'binding', 'assignment', 'childId', 'messageId', 'recovery'])
            if (data[key] !== undefined)
                facts[key] = data[key];
        for (const key of ['revision', 'businessRevision', 'viewerRevision'])
            if (snapshot[key] !== undefined)
                facts[key] = snapshot[key];
        Object.assign(facts, recommendationFacts(data, command, proof));
        if (data.scope !== undefined)
            facts.sourceScope = data.scope;
        if (name === recordTool)
            facts.read = typeof command.decisionId === 'string' ? decisionReceiptRead(recordTool, command) : { tool: recordTool, action: 'read', query: { kind: command.action === 'put-workflow' ? 'workflow' : command.action === 'put-ticket' ? 'ticket' : 'task-reference', workflowId: command.workflowId, recordId: command.action === 'put-workflow' ? command.workflowId : JSON.stringify([command.workflowId, command.localTicketId]) } };
        if (name === 'workflows_window' && hasRecord())
            facts.read = { tool: 'workflows_record', action: 'read', query: { kind: 'window-ticket', workflowId: raw.workflowId, recordId: JSON.stringify([raw.workflowId, raw.localTicketId]) } };
        if (name === 'workflows_history')
            facts.read = { tool: 'workflows_history', action: 'query', query: { limit: 20 } };
        if (name === 'workflows_delegate' && selection.getStore()?.worktree !== false)
            facts.read = { tool: 'workflows_worktree', action: 'read', query: { kind: 'binding', limit: 20 } };
        if (name === 'workflows_assign') {
            const assignment = list(data.assignments).map(object).find(row => row.sessionId === raw.sessionId && row.parentSessionId === who.sessionId && row.instrumentInstanceId === who.instance.instrumentInstanceId);
            delete facts.revision; // Shared runtime document revision is not this assignment's commit identity.
            if (!assignment)
                Object.assign(facts, { assignment: 'unknown', sessionId: raw.sessionId });
            else {
                Object.assign(facts, { assignment: 'granted', sessionId: assignment.sessionId, parentSessionId: assignment.parentSessionId, workflowId: assignment.workflowId, ticketCount: list(assignment.ticketIds).length, scopeFingerprint: sourceVersion(assignment) });
                if (hasRecord())
                    facts.detail = bodyLink(who, name, contentSource(modelSource('assignment', [assignment.sessionId], sourceVersion(assignment), assignment)));
            }
        }
        if (name === 'workflows_worktree') {
            const value = object(data.value);
            facts.businessRevision = data.revision;
            facts.businessState = object(value.business).state;
            if (data.value !== undefined) {
                const versions = list(data.history), latest = object(versions.at(-1)), isObservation = data.observationId !== undefined;
                const creation = isObservation ? object(versions.filter(row => object(row).event === 'observed').at(-1)) : latest;
                // This source returns the current row for replays/no-ops, not an original commit cut.
                facts.source = creation.source;
                facts.appliedRevision = null;
                facts.appliedRevisionCoverage = 'source-does-not-report-original-commit';
                facts.replayed = null;
                facts.replayCoverage = 'source-does-not-report-replay';
                if (!isObservation) {
                    facts.acceptance = value.acceptance;
                    facts.outcome = value.outcome;
                }
                const body = { ...(isObservation ? { observationId: data.observationId } : { bindingId: data.bindingId }), revision: data.revision, value: data.value, source: creation.source, author: creation.author, recordedAt: creation.recordedAt, ...(isObservation ? { provenance: { source: latest.source, author: latest.author, recordedAt: latest.recordedAt } } : {}) };
                facts.detail = bodyLink(who, name, contentSource(modelSource(isObservation ? 'observation' : 'worktree-binding', [data.bindingId ?? data.observationId], String(data.revision), body)));
            }
        }
        checkReceiptDiagnostics(data);
        const diagnostics = previewFields({
            ...Object.fromEntries(['sourceCoverage', 'coverage', 'operation'].filter(key => data[key] !== undefined).map(key => [key, data[key]])),
            ...(data.diagnostic == null ? {} : { diagnostic: 'operation-diagnostic-unavailable' }),
            ...(data.error == null ? {} : { error: 'operation-failed-or-uncertain' }),
        }, 384);
        const { detail: _detail, read: _read, historyCapture, ...required } = facts;
        const minimal = { ...required, ...(historyCapture === undefined ? {} : { historyCapture: { status: object(historyCapture).status, diagnosticOmitted: true } }) };
        return modelReceipt(identityFields(who), facts, diagnostics, minimal);
    }
    const project = async (name, who, raw, result, signal) => {
        const data = object(result);
        if (name === 'workflows_window' && raw.action === 'mapped')
            return modelEnvelope('page', identityFields(who), data);
        if (name === 'workflows_window' && (raw.action === 'map' || raw.action === 'unmap'))
            return modelReceipt(identityFields(who), data);
        if (name === 'workflows_window' && raw.action === 'sync')
            return receipt(name, who, { ...raw, workflowId: data.workflowId, localTicketId: data.localTicketId }, data);
        const proof = (name === decisionTool || name === recordTool) && raw.action === 'apply'
            ? await recommendationProof(who, data, object(raw.command), signal) : undefined;
        if (name === decisionTool && raw.action === 'apply')
            return decisionReceipt(who, raw, data, proof);
        if (name === inboxTool)
            return inboxResult(raw, data);
        if (data.action === 'list' && Array.isArray(data.items) || data.action === 'update' && Array.isArray(data.results))
            throw new ModelOutputError('invalid-content', 'Unexpected inbox result');
        if (name === 'workflows_responsibility') {
            if (raw.action === 'inquire') {
                return modelEnvelope('current', identityFields(who), { action: raw.action, ...pick(data, ['status', 'summary']) });
            }
            if (raw.action === 'capabilities') {
                return modelEnvelope('current', identityFields(who), { action: raw.action,
                    ...pick(data, ['subject', 'rights', 'hintLevel', 'linked', 'grantRevision', 'coverage']) });
            }
            if (raw.action === 'list' || raw.action === 'get') {
                return modelEnvelope('page', identityFields(who), { action: raw.action,
                    ...pick(data, ['asOf', 'coverage', 'counts', 'members', 'rows', 'next']) });
            }
            return modelReceipt(identityFields(who), { action: raw.action, operationId: raw.operationId,
                ...pick(data, ['revision', 'exceptionRevision', 'proposalRevision', 'changed', 'appliedRevision', 'replayed']) }, pick(raw, ['handle', 'generation', 'slot']));
        }
        if (data.schemaVersion === 2)
            return result;
        if (name === 'workflows_controls')
            return modelReceipt(identityFields(who), { action: 'save', revision: data.revision, configurationRevision: data.revision, ...mutationOutcome(result) });
        if (name === 'workflows_history')
            return raw.action === 'query' || raw.action === 'detail' ? history(who, raw, result, [], signal) : receipt(name, who, raw, data);
        if (name === 'workflows_resource') {
            const actual = object(data.actualCanRetire), facts = object(actual.facts);
            const durable = Object.fromEntries(Object.entries(data).filter(([key]) => key !== 'actualCanRetire'));
            return modelEnvelope('current', identityFields(who), { resourceId: data.resourceId, status: data.status, ledgerRevision: actual.ledgerRevision, checkedAt: actual.checkedAt, actualCanRetire: { allowed: actual.allowed, ...previewFields({ reasons: actual.reasons ?? [] }, 512), observation: { coverage: 'live-current-only', read: { tool: 'workflows_resource', request: { action: 'read', resourceId: data.resourceId } } }, facts: actual.facts === null ? null : { identityVerified: facts.identityVerified, exists: facts.exists, headOid: facts.headOid, branchOid: facts.branchOid, digest: facts.digest, tracked: { total: list(facts.tracked).length, shown: 0, coverage: 'live-inspection-not-frozen' }, untracked: { total: list(facts.untracked).length, shown: 0, coverage: 'live-inspection-not-frozen' }, ignored: { total: list(facts.ignored).length, shown: 0, coverage: 'live-inspection-not-frozen' } } },
                detail: bodyLink(who, name, contentSource(modelSource('resource', [data.resourceId], String(actual.ledgerRevision), durable))) });
        }
        return receipt(name, who, raw, data, proof);
    };
    const audit = async (admitted, rawQuery, signal, read) => {
        signal.throwIfAborted();
        const q = parseQuery(rawQuery, ['session', 'episode']), kind = q.kind ?? 'episode';
        const prepared = preparePageCursor(admitted, q, 'workflows_audit', kind);
        const data = object(await read()), who = await identity(admitted.caller, signal), summary = object(data.summary), coverage = object(data.coverage);
        const source = object(coverage.episodes), episodeStatus = source.status === 'current' ? 'current' : source.status === 'not-recorded' ? 'not-recorded' : source.status === 'restricted' ? 'restricted' : 'unknown';
        const episodeReason = episodeStatus === 'current' ? undefined : typeof source.reason === 'string' ? source.reason : 'episode-source-' + episodeStatus;
        const episodes = episodeStatus === 'current' ? auditSources(data) : [], recentBySession = new Map();
        for (const event of list(summary.recent)) {
            const row = object(event);
            if (typeof row.sessionId === 'string') {
                const events = recentBySession.get(row.sessionId) ?? [];
                events.push(event);
                recentBySession.set(row.sessionId, events);
            }
        }
        const sessions = [...recentBySession].map(([id, events]) => { const row = { sessionId: id, recentEvents: events.length, events }; return { ...modelSource('audit', ['session', id], sourceVersion(row), row), recordId: id, durable: false, preview: { sessionId: id, recentEvents: events.length, coverage: 'recent-event subset only; lifetime session count is in overview' } }; });
        const rows = q.kind === 'session' ? sessions : episodes, status = q.kind === 'session' ? 'current' : episodeStatus;
        const collection = { rows, version: sourceVersion([status, data.episodeRevision, rows.map(row => [row.key, row.sourceVersion])]), coverage: status, ...(q.kind === 'session' || episodeReason === undefined ? {} : { reason: episodeReason }) };
        if (rawQuery !== undefined)
            return page(who, collection, q, 'workflows_audit', kind, prepared, { auditCoverage: coverage, source: q.kind === 'session' ? coverage.summary ?? { persistence: 'memory-only', status: 'current', coverage: 'recent-event subset only' } : source });
        return modelEnvelope('current', identityFields(who), { generatedAt: data.generatedAt, coverage, summary: { ...previewFields(Object.fromEntries(Object.entries(summary).filter(([key]) => !['tickets', 'productFiles', 'supportFiles', 'recent'].includes(key)))), ...Object.fromEntries(['productFiles', 'supportFiles'].map(key => [key, { rows: list(summary[key]).slice(0, 20).map(path => previewFields({ path }, 512)), shown: Math.min(list(summary[key]).length, 20), total: list(summary[key]).length, more: list(summary[key]).length > 20, coverage: 'bounded current aggregate; not a frozen history' }])) }, collections: { episode: { shown: 0, total: episodeStatus === 'current' ? episodes.length : null, more: episodeStatus === 'current' ? episodes.length > 0 : null, coverage: episodeStatus, reason: episodeReason ?? null, source, query: episodeStatus === 'current' ? { tool: 'workflows_audit', action: 'read', query: { kind: 'episode', limit: 20 } } : null }, session: { shown: 0, total: sessions.length, ownerSessions: summary.sessions, source: coverage.summary ?? { persistence: 'memory-only', status: 'current' }, coverage: 'recent-event subset only', more: sessions.length > 0, query: { tool: 'workflows_audit', action: 'read', query: { kind: 'session', limit: 20 } } } }, ...previewFields({ note: data.note }, 512) });
    };
    const isMutation = (name, raw) => name === 'workflows_window' && raw.action !== 'mapped' || ['workflows_assign', 'workflows_delegate'].includes(name)
        || (name === recordTool || name === decisionTool) && raw.action === 'apply'
        || name === 'workflows_controls' && raw.action === 'save'
        || name === inboxTool && ['update', 'focus', 'unfocus'].includes(String(raw.action))
        || name === 'workflows_responsibility' && !responsibilityRead(raw.action)
        || name === 'workflows_worktree' && !['read', 'content'].includes(String(raw.action))
        || name === 'workflows_history' && !['query', 'detail', 'content'].includes(String(raw.action));
    const finish = (value, name, raw) => {
        const dto = JSON.parse(JSON.stringify(value));
        const mutation = isMutation(name, raw);
        let maximum = mutation ? MODEL_RECEIPT_LIMIT : MODEL_READ_LIMIT;
        if (name === inboxTool && mutation && dto.refresh !== undefined) {
            // Only the explicitly requested list may consume the read allowance. The
            // independently recoverable, per-item write receipt must still fit by itself.
            const { refresh, ...receipt } = dto;
            if (raw.refresh !== true || object(refresh).kind !== 'page' || jsonBytes(receipt) > MODEL_RECEIPT_LIMIT)
                throw new ModelOutputError('output-budget-exceeded', 'Invalid inbox refresh or receipt budget');
            maximum = MODEL_READ_LIMIT;
        }
        if (dto.schemaVersion !== 2 || jsonBytes(dto) > maximum)
            throw new ModelOutputError('output-budget-exceeded', 'Projected model value exceeds its fixed envelope budget');
        return dto;
    };
    /** Action has already returned. This path never retries it or encodes another body. */
    const projectionFailure = (name, who, raw, result, error) => {
        if (!isMutation(name, raw))
            throw error;
        if (name === inboxTool || name === 'workflows_responsibility') {
            const { appliedRevision, replayed } = object(result);
            const confirmed = typeof appliedRevision === 'number' && Number.isSafeInteger(appliedRevision) && appliedRevision >= 0;
            return modelReceipt(identityFields(who), { action: raw.action, operationId: raw.operationId,
                projection: 'failed', effect: 'action-returned', commit: confirmed ? 'confirmed' : 'unknown',
                ...(confirmed && { appliedRevision }), ...(typeof replayed === 'boolean' && { replayed }),
                diagnostic: modelDiagnosticCode(error, 'model-projection-unavailable') });
        }
        if (name === decisionTool)
            return decisionReceipt(who, raw, object(result), undefined, modelDiagnosticCode(error, 'model-projection-unavailable'));
        const data = object(result), snapshot = object(data.snapshot), command = object(raw.command);
        const facts = { action: raw.action ?? name.replace('workflows_', ''), projection: 'failed', effect: 'action-returned', commit: data.accepted === null || data.phase === 'partial' || data.sourceOutcome === 'failed-or-uncertain' || data.persistence === 'failed' ? 'unknown' : data.appliedRevision !== undefined || data.revision !== undefined ? 'confirmed' : 'not-reported', diagnostic: modelDiagnosticCode(error, 'model-projection-unavailable') };
        for (const key of ['appliedRevision', 'replayed', 'ignored', 'generation', 'revision', 'businessRevision', 'viewerRevision', 'phase', 'domain', 'derivedHistoryDeleted', 'derivedOutcome', 'derivedPurgedRows', 'acknowledgedSuppressionRows', 'sourceRecordsDeleted', 'sourceOutcome', 'sourceRemovedVersions', 'nativeConversationDeleted', 'checkpointAppliedRevision', 'receiptRecording', 'notificationRecording', 'recording', 'persistence', 'accepted', 'creation', 'binding', 'assignment', 'childId', 'messageId'])
            if (data[key] !== undefined)
                facts[key] = data[key];
        for (const key of ['revision', 'businessRevision', 'viewerRevision'])
            if (snapshot[key] !== undefined)
                facts[key] = snapshot[key];
        Object.assign(facts, recommendationFacts(data, command, undefined, true), mutationOutcome(data));
        const navigation = name === recordTool && typeof command.decisionId === 'string' ? { read: decisionReceiptRead(recordTool, command) } : {};
        if (name === 'workflows_worktree' && data.value !== undefined)
            Object.assign(facts, { commit: 'not-reported', businessRevision: data.revision, businessState: object(object(data.value).business).state, appliedRevision: null, appliedRevisionCoverage: 'source-does-not-report-original-commit', replayed: null, replayCoverage: 'source-does-not-report-replay' });
        if (data.recovery !== undefined)
            facts.recovery = previewFields(object(data.recovery), 128);
        const operationId = command.operationId ?? raw.operationId ?? (name === 'workflows_history' ? data.operationId : undefined);
        if (operationId !== undefined)
            facts.operationId = operationId;
        for (const key of ['workflowId', 'localTicketId', 'decisionId', 'bindingId', 'observationId'])
            if (command[key] !== undefined)
                facts[key] = command[key];
        if (name === 'workflows_assign') {
            delete facts.revision;
            const target = list(data.assignments).map(object).find(row => row.sessionId === raw.sessionId && row.parentSessionId === who.sessionId && row.instrumentInstanceId === who.instance.instrumentInstanceId);
            facts.sessionId = raw.sessionId;
            facts.assignment = target === undefined ? 'unknown' : 'granted';
            if (target)
                Object.assign(facts, { parentSessionId: target.parentSessionId, workflowId: target.workflowId, ticketCount: list(target.ticketIds).length });
        }
        return modelReceipt(identityFields(who), facts, navigation);
    };
    return { withTools, content, identity, current, decisions, detail, worktrees, readPolicy, history, project, audit, finish, projectionFailure, setAuditReader(reader) { auditReader = reader; } };
}
