import { createHash } from 'node:crypto';
import { MODEL_READ_LIMIT, MODEL_RECEIPT_LIMIT, jsonBytes, modelEnvelope, modelReceipt, ModelOutputError } from './controls/model-output.js';
import { ControlsError } from './controls/validation.js';
const inboxTool = 'workflows_inbox';
const mappingTool = 'workflows_mapping';
const recommendationTool = 'workflows_recommendation';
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
const outputMessages = {
    'invalid-budget': 'Invalid model output budget.', 'invalid-limit': 'Page limit must be between 1 and 100.',
    'output-budget-exceeded': 'Model output exceeded its fixed budget.', 'row-too-large': 'The selected row exceeds its preview budget.',
    'invalid-content': 'Selected content is not valid JSON data.', 'invalid-source': 'Selected source identity is invalid.',
    'invalid-configuration': 'Model output configuration is invalid.', 'invalid-selector': 'The model selector is invalid.',
    'invalid-cursor': 'Page cursor is invalid for this request.',
    'revision-conflict': 'Current view changed; reopen its first page.',
    unavailable: 'Selected source is unavailable in current authorized coverage.',
};
export function modelDiagnosticCode(error, fallback) {
    if (error instanceof ControlsError && Object.hasOwn(controlsMessages, error.code))
        return error.code;
    if (error instanceof ModelOutputError && Object.hasOwn(outputMessages, error.code))
        return error.code;
    return fallback;
}
/** Only use for errors crossing a plugin model tool boundary, after checking the exact signal. */
export function modelAdapterError(error) {
    const code = modelDiagnosticCode(error, 'plugin-error');
    if (error instanceof ControlsError && Object.hasOwn(controlsMessages, code)) {
        return new ControlsError(error.code, controlsMessages[error.code]);
    }
    if (error instanceof ModelOutputError && Object.hasOwn(outputMessages, code)) {
        return new ModelOutputError(code, outputMessages[code]);
    }
    return new ModelOutputError('plugin-error', 'Plugin operation failed; source outcome may be unknown.');
}
export function sourceVersion(value) {
    return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {};
/** A persisted program diagnostic can contain arbitrary backend text; do not inspect its
 * wording or redact authored fields on the surrounding record. */
export function modelBackendDiagnostic(value) {
    return 'diagnostic' in value && value.diagnostic != null ? Object.freeze({ ...value, diagnostic: 'diagnostic-detail-unavailable' }) : value;
}
function identityFields(identity) {
    return { instance: identity.instance, sessionId: identity.sessionId, scope: { kind: identity.scope.kind } };
}
const pick = (row, keys) => Object.fromEntries(keys.filter(key => row[key] !== undefined).map(key => [key, row[key]]));
/** Only the inbox returns already packed original blocks. */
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
function mappingResult(who, raw, data) {
    const identity = identityFields(who);
    const documentKind = raw.kind ?? 'delivery';
    if (documentKind === 'delivery' && raw.action === 'preview' && data.action === 'preview' && raw.upgrade !== undefined)
        return modelEnvelope('detail', identity, { documentKind, ...pick(data, ['action', 'configuration', 'revision', 'pin', 'ruleVersion', 'commit']) });
    if (raw.action === 'mapped' && Array.isArray(data.sources) && Number.isSafeInteger(data.configuration)) {
        const sources = data.sources.map(value => {
            const row = object(value);
            const source = pick(row, ['batch', 'workflowId', 'source', 'collectionId', 'revision', 'readAt', 'status']);
            if (documentKind === 'delivery' && row.checkout !== undefined) {
                source.checkout = pick(object(row.checkout), ['read', 'branch']);
                if (row.commit !== undefined)
                    source.commit = row.commit;
            }
            // A legacy handle table can exceed the entire read budget. Never return a partial format.
            return row.mapping !== undefined && jsonBytes(row.mapping) <= 12_288
                ? { ...source, mapping: row.mapping } : { ...source, mappingOmitted: true };
        });
        const next = data.next === null ? null : pick(object(data.next), ['action', 'kind', 'offset', 'version']);
        return modelEnvelope('page', identity, { documentKind, sources, configuration: data.configuration, version: data.version, next });
    }
    if ((raw.action === 'map' || raw.action === 'unmap') && data.action === raw.action && data.operationId === raw.operationId
        && Number.isSafeInteger(data.appliedRevision) && Number.isSafeInteger(data.configuration) && typeof data.replayed === 'boolean')
        return modelReceipt(identity, { documentKind, ...pick(data, ['action', 'operationId', 'appliedRevision', 'configuration', 'replayed']) });
    throw new ModelOutputError('invalid-content', 'Invalid mapping result');
}
function recommendationResult(who, raw, data) {
    const identity = identityFields(who);
    if (raw.action === 'prepare' && Array.isArray(data.recommendations)) {
        const next = object(data.next);
        if (data.next !== null && (next.action !== 'prepare' || !Number.isSafeInteger(next.offset) || typeof next.version !== 'string'))
            throw new ModelOutputError('invalid-content', 'Invalid recommendation continuation');
        const recommendations = data.recommendations.map(item => pick(object(item), ['workflowId', 'challenge', 'policyEpochId', 'policyRevision']));
        return modelEnvelope('page', identity, { recommendations, next: data.next === null ? null : pick(next, ['action', 'offset', 'version']) });
    }
    const receipt = object(data.receipt);
    if (raw.action === 'adopt' && data.status === 'adopted' && receipt.operationId === raw.operationId) {
        return modelReceipt(identity, { status: data.status, replayed: data.replayed,
            receipt: pick(receipt, ['operationId', 'workflowId', 'decisionId', 'questionRevision', 'documentRevision',
                'optionKey', 'policyEpochId', 'policyRevision', 'adoptedAt', 'documentHash', 'proposalHash']) });
    }
    throw new ModelOutputError('invalid-content', 'Invalid recommendation result');
}
export function createModelTools(runtime) {
    const identity = async (caller, signal) => {
        if (!runtime.readModelIdentity)
            throw new ControlsError('feature-disabled', 'Session identity unavailable');
        const who = await runtime.readModelIdentity(caller, caller.sessionId, signal);
        if (who.scope.kind !== 'coordinator' || who.sessionId !== who.instance.ownerSessionId)
            throw new ControlsError('access-denied', 'An owner session is required');
        return who;
    };
    const project = async (name, who, raw, result, signal) => {
        signal.throwIfAborted();
        if (name === inboxTool)
            return inboxResult(raw, object(result));
        if (name === mappingTool)
            return mappingResult(who, raw, object(result));
        if (name === recommendationTool)
            return recommendationResult(who, raw, object(result));
        throw new ModelOutputError('invalid-content', 'Unsupported model result');
    };
    const isMutation = (name, raw) => name === recommendationTool && raw.action === 'adopt'
        || name === mappingTool && (raw.action === 'map' || raw.action === 'unmap')
        || name === inboxTool && ['update', 'focus', 'unfocus'].includes(String(raw.action));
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
        const { appliedRevision, replayed } = object(result);
        const confirmed = name === inboxTool && typeof appliedRevision === 'number' && Number.isSafeInteger(appliedRevision) && appliedRevision >= 0;
        const adopted = name === recommendationTool && raw.action === 'adopt' && object(result).status === 'adopted'
            && object(object(result).receipt).operationId === raw.operationId;
        return modelReceipt(identityFields(who), { action: raw.action, operationId: raw.operationId,
            ...(adopted && { status: 'adopted' }), projection: 'failed', effect: 'action-returned', commit: confirmed || adopted ? 'confirmed' : 'unknown',
            ...(confirmed && { appliedRevision }), ...(typeof replayed === 'boolean' && { replayed }),
            diagnostic: modelDiagnosticCode(error, 'model-projection-unavailable') });
    };
    return { identity, project, finish, projectionFailure };
}
