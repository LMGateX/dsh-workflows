import { createHash } from 'node:crypto';
import { DELIVERY_RIGHTS as rights } from './remote-contract.js';
import { isDeepStrictEqual } from 'node:util';
import { canonicalJson, MODEL_RECEIPT_LIMIT } from './model-output.js';
import { emptyResponsibilities, validateResponsibilities } from './delivery-responsibility.js';
import { emptyInbox, validateInbox } from './delivery-inbox.js';
import { emptyReminders, validateReminders } from './delivery-reminders.js';
import { ControlsError, array, boolean, capacity, freeze, id, increment, invalid, record, revision } from './validation.js';
import { immutableDocumentParser, registerVersionedTable, versionedTableProof } from './versioned-storage.js';
function digest(value) {
    return createHash('sha256').update(canonicalJson(value)).digest('hex');
}
export function deliveryKey(owner) {
    return digest([id(owner.workspaceId, 'workspaceId'), id(owner.ownerSessionId, 'ownerSessionId'), revision(owner.ownerCreatedAt, 'ownerCreatedAt')]);
}
function distinctIds(value, label) {
    const values = array(value, label).map(item => id(item, label));
    if (new Set(values).size !== values.length)
        invalid('duplicate ' + label);
    return values.sort();
}
const legacyRights = ['facts', 'link', 'report', 'inboxBody', 'inboxUpdate'];
const subjectRights = {
    lead: rights,
    operator: [...legacyRights, 'inquire'],
    member: ['facts', 'report', 'propose', 'delivery', 'inquire'],
};
function settings(r, schema = 2) {
    const grants = record(r.grants, 'delivery grants', ['lead', 'operator', 'member']);
    function permissions(subject) {
        const list = distinctIds(grants[subject], 'delivery permission');
        const allowed = (schema === 1 ? legacyRights : rights).filter(right => list.includes(right));
        if (allowed.length !== list.length || allowed.some(right => !subjectRights[subject].includes(right))
            || (!list.includes('facts') && allowed.some(right => right !== 'inboxBody' && right !== 'inboxUpdate'))
            || (list.includes('inboxUpdate') && !list.includes('inboxBody')))
            invalid('invalid delivery permissions');
        return allowed;
    }
    if (r.level !== 'L0' && r.level !== 'L1')
        invalid('invalid delivery level');
    return { enabled: boolean(r.enabled, 'enabled'), leadRef: id(r.leadRef, 'leadRef'), level: r.level,
        grants: { lead: permissions('lead'), operator: permissions('operator'), member: permissions('member') } };
}
const settingKeys = ['enabled', 'leadRef', 'grants', 'level'];
export function parseDeliveryConfiguration(value) {
    const r = record(value, 'delivery configuration', [...settingKeys, 'expectedGrantRevision', 'operationId', 'carryRefs']);
    const carryRefs = r.carryRefs === undefined ? [] : distinctIds(r.carryRefs, 'carry reference');
    if (carryRefs.length && !r.enabled)
        invalid('disabled grants cannot carry references');
    return freeze({ ...settings(r), expectedGrantRevision: revision(r.expectedGrantRevision, 'expectedGrantRevision'),
        operationId: id(r.operationId, 'operationId'), carryRefs });
}
function parseIdentity(value) {
    const r = record(value, 'delivery identity', ['workspaceId', 'ownerSessionId', 'ownerCreatedAt', 'instrumentInstanceId', 'leadRef']);
    return { workspaceId: id(r.workspaceId, 'workspaceId'), ownerSessionId: id(r.ownerSessionId, 'ownerSessionId'),
        ownerCreatedAt: revision(r.ownerCreatedAt, 'ownerCreatedAt'), instrumentInstanceId: id(r.instrumentInstanceId, 'instrumentInstanceId'),
        leadRef: id(r.leadRef, 'leadRef') };
}
function parseRefs(value) {
    const refs = distinctIds(value, 'verified carry reference');
    if (refs.some(ref => !/^[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{43}$/u.test(ref)))
        invalid('invalid carry version');
    return refs;
}
function parseIntervals(value, enabled) {
    let bound = 0;
    const intervals = array(value, 'intervals').map(item => {
        const r = record(item, 'interval', ['startSeq', 'endSeq', 'carryRefs']);
        const startSeq = revision(r.startSeq, 'startSeq');
        const endSeq = r.endSeq === null ? null : revision(r.endSeq, 'endSeq');
        if (bound === null || startSeq < bound || (endSeq !== null && endSeq < startSeq))
            invalid('invalid delivery cut');
        bound = endSeq;
        return { startSeq, endSeq, carryRefs: parseRefs(r.carryRefs) };
    });
    if ((intervals.at(-1)?.endSeq === null) !== enabled)
        invalid('delivery cut does not match grant');
    return intervals;
}
function routeFor(identity, epoch, version, ranges) {
    return { epoch, revision: version, ranges, proof: digest([identity, epoch, version, ranges]) };
}
function parseRoute(value, identity) {
    const r = record(value, 'receiver route', ['epoch', 'revision', 'ranges', 'proof']);
    let bound = 0;
    const ranges = array(r.ranges, 'receiver ranges').map(value => {
        const range = record(value, 'receiver range', ['from', 'end']);
        const from = revision(range.from, 'from'), end = range.end === null ? null : revision(range.end, 'end');
        if (bound === null || from < bound || end !== null && end < from)
            invalid('invalid takeover cut');
        bound = end;
        return { from, end };
    });
    const route = routeFor(identity, id(r.epoch, 'epoch'), revision(r.revision, 'revision'), ranges);
    if (!route.revision || !ranges.length || route.proof !== r.proof)
        invalid('invalid receiver route');
    return route;
}
function hash(value) {
    if (typeof value !== 'string' || !/^[a-f0-9]{64}$/u.test(value))
        invalid('invalid delivery digest');
    return value;
}
/** Whitelist only replay metadata. In particular an inbox refresh, raw request or
 * exception text can never become part of an operation tombstone. */
function parseReceipt(value, operationId, schema) {
    const r = record(value, 'receipt');
    if (r.kind === undefined) {
        const fields = ['revision', 'exceptionRevision', 'changed'];
        if (schema === 2 && r.exceptionRevision !== undefined)
            fields.push('proposalRevision');
        record(r, 'responsibility receipt', fields);
        return { revision: revision(r.revision, 'slot revision'), changed: boolean(r.changed, 'changed'),
            ...(r.proposalRevision === undefined ? {} : { proposalRevision: capacity(r.proposalRevision, 'proposal revision') }),
            ...(r.exceptionRevision === undefined ? {} : { exceptionRevision: revision(r.exceptionRevision, 'exception revision') }) };
    }
    record(r, 'inbox receipt', ['schemaVersion', 'representationVersion', 'kind', 'action', 'operationId', 'results']);
    if (r.schemaVersion !== 2 || r.representationVersion !== 2 || r.kind !== 'receipt' || r.action !== 'update'
        || r.operationId !== operationId)
        invalid('invalid inbox receipt');
    const ids = new Set();
    const results = array(r.results, 'results').map(item => {
        const e = record(item, 'inbox result', ['itemId', 'version', 'stateRevision', 'status']);
        const itemId = id(e.itemId, 'itemId'), version = id(e.version, 'version');
        if (ids.has(itemId) || !/^[A-Za-z0-9_-]{43}$/u.test(itemId) || !/^[A-Za-z0-9_-]{43}$/u.test(version)
            || typeof e.status !== 'string' || !['applied', 'conflict', 'unchanged'].includes(e.status))
            invalid('invalid inbox result');
        ids.add(itemId);
        return { itemId, version, stateRevision: revision(e.stateRevision, 'stateRevision'), status: e.status };
    });
    const receipt = { schemaVersion: 2, representationVersion: 2, kind: 'receipt', action: 'update', operationId, results };
    if (!results.length || Buffer.byteLength(JSON.stringify(receipt)) > MODEL_RECEIPT_LIMIT)
        invalid('invalid receipt size');
    return receipt;
}
function parseOperations(value, doc, inbox, responsibility) {
    const seen = new Set();
    const dispositions = new Map();
    // Each proposal event has one operation. Tuples can repeat across slots and
    // exceptions, so compare counts without copying identifying data into receipts.
    const proposals = new Map();
    for (const link of responsibility.links)
        for (const event of link.proposals ?? []) {
            const key = JSON.stringify([link.revision, event.exceptionRevision, event.revision]);
            proposals.set(key, (proposals.get(key) ?? 0) + 1);
        }
    let applied = 0, grantRevision = 0, config = null;
    const operations = array(value, 'operations').map(item => {
        const r = record(item, 'delivery operation', ['operationId', 'actorHash', 'commandHash', 'appliedRevision', 'grantRevision', 'configHash', 'receipt']);
        const operationId = id(r.operationId, 'operationId');
        const next = revision(r.appliedRevision, 'appliedRevision');
        if (seen.has(operationId) || next <= applied || next > doc.revision)
            invalid('inconsistent operation revision');
        seen.add(operationId);
        applied = next;
        const configHash = r.configHash === null ? null : hash(r.configHash);
        if (configHash !== null) {
            config = configHash;
            grantRevision++;
        }
        if ((!grantRevision && !doc.route) || r.grantRevision !== grantRevision || (configHash !== null && r.receipt !== null))
            invalid('inconsistent delivery operation');
        const receipt = configHash === null ? parseReceipt(r.receipt, operationId, doc.schemaVersion) : null;
        if (!grantRevision && (!receipt || !('results' in receipt)))
            invalid('invalid workspace inbox operation');
        if (receipt && 'proposalRevision' in receipt) {
            const key = JSON.stringify([receipt.revision, receipt.exceptionRevision, receipt.proposalRevision]);
            const count = proposals.get(key);
            if (!count || !receipt.changed)
                invalid('unmatched proposal receipt');
            if (count === 1)
                proposals.delete(key);
            else
                proposals.set(key, count - 1);
        }
        if (receipt && 'results' in receipt) {
            for (const item of receipt.results) {
                if (item.status !== 'applied')
                    continue;
                const key = item.itemId + '.' + item.version;
                if ((dispositions.get(key) ?? 0) + 1 !== item.stateRevision)
                    invalid('broken disposition revision');
                dispositions.set(key, item.stateRevision);
            }
        }
        return { operationId, actorHash: hash(r.actorHash), commandHash: hash(r.commandHash), appliedRevision: next, grantRevision, configHash, receipt };
    });
    if (proposals.size)
        invalid('missing proposal receipt');
    if (dispositions.size !== inbox.entries.length
        || inbox.entries.some(item => dispositions.get(item.itemId + '.' + item.version) !== item.stateRevision))
        invalid('missing disposition');
    const original = !grantRevision && doc.route && !doc.grant.enabled && doc.grant.level === 'L0' && !doc.intervals.length
        && Object.values(doc.grant.grants).every(rights => !rights.length);
    if ((!doc.route || !doc.observationRevision) && operations[0]?.appliedRevision !== 1
        || operations.length + doc.observationRevision !== doc.revision || grantRevision !== doc.grant.grantRevision
        || (!original && config !== digest([doc.identity, doc.grant, doc.intervals]))) {
        invalid('delivery revision or grant mismatch');
    }
    return operations;
}
/** Only validated, detached, deeply frozen rows may be reused on a hot read. */
export const parseDeliveryDocument = immutableDocumentParser((value) => {
    try {
        const r = record(value, 'delivery', ['schemaVersion', 'identity', 'revision', 'observationRevision', 'grant', 'intervals', 'operations',
            'responsibility', 'inbox', 'reminders', 'route']);
        const identity = parseIdentity(r.identity);
        const g = record(r.grant, 'grant', [...settingKeys, 'grantRevision']);
        const { schemaVersion } = r;
        if (schemaVersion !== 1 && schemaVersion !== 2)
            invalid('invalid delivery version');
        const grant = { ...settings(g, schemaVersion), grantRevision: revision(g.grantRevision, 'grantRevision') };
        if (identity.leadRef !== grant.leadRef || !validateResponsibilities(r.responsibility, schemaVersion, identity.leadRef)
            || !validateInbox(r.inbox) || !validateReminders(r.reminders, schemaVersion))
            invalid('invalid delivery document');
        const doc = {
            schemaVersion, identity, revision: revision(r.revision, 'revision'), grant,
            ...(r.route === undefined ? {} : { route: parseRoute(r.route, identity) }),
            observationRevision: revision(r.observationRevision, 'observationRevision'), intervals: parseIntervals(r.intervals, grant.enabled)
        };
        return freeze({ ...doc, operations: parseOperations(r.operations, doc, r.inbox, r.responsibility),
            responsibility: structuredClone(r.responsibility),
            inbox: structuredClone(r.inbox), reminders: structuredClone(r.reminders) });
    }
    catch {
        throw new ControlsError('invalid-state', 'Invalid delivery document. Reopen and verify the stored row.');
    }
});
function matches(actual, owner) {
    if (actual.workspaceId !== owner.workspaceId || actual.ownerSessionId !== owner.ownerSessionId
        || actual.ownerCreatedAt !== owner.ownerCreatedAt)
        return false;
    if (!('instrumentInstanceId' in owner) && !('leadRef' in owner))
        return true;
    return 'instrumentInstanceId' in owner && 'leadRef' in owner
        && actual.instrumentInstanceId === owner.instrumentInstanceId && actual.leadRef === owner.leadRef;
}
/** A recreated, rolled-back or lost settings row cannot revive a receiver. */
export function verifyReceiver(doc, workspace) {
    if (doc.route && (doc.route.epoch !== workspace?.epoch || doc.route.revision > workspace.revision))
        denied();
}
/** Synchronous declaration hint only. Pending or uncertain storage is never a grant. */
export function readDeliveryGrant(table, owner, workspace) {
    try {
        const key = deliveryKey(owner);
        registerVersionedTable(table);
        if (!versionedTableProof(table, key))
            return;
        const doc = parseDeliveryDocument(table.get(key));
        verifyReceiver(doc, workspace);
        if (matches(doc.identity, owner))
            return effectiveGrant(doc);
    }
    catch { /* Fail closed. The authorized read reports the fault. */ }
}
export async function readDelivery(storage, owner) {
    const identity = parseIdentity(owner);
    const raw = await storage.read();
    if (raw === undefined)
        return freeze({ schemaVersion: 2, identity, revision: 0, observationRevision: 0,
            grant: { enabled: false, leadRef: identity.leadRef, level: 'L0', grantRevision: 0, grants: { lead: [], operator: [], member: [] } },
            intervals: [], operations: [], responsibility: emptyResponsibilities(), inbox: emptyInbox(), reminders: emptyReminders() });
    const doc = parseDeliveryDocument(raw);
    if (!matches(doc.identity, identity))
        throw new ControlsError('association-conflict', 'Delivery instance changed.');
    return doc;
}
/** A verified receiver cut, never a read or a missing/invalid row, activates the
 * default lead rights. Explicit user grants (including refusals) always win. */
export function effectiveGrant(doc) {
    if (doc.grant.grantRevision || !doc.route)
        return doc.grant;
    return { ...doc.grant, enabled: true, grants: { lead: ['inboxBody', 'inboxUpdate'], operator: [], member: [] } };
}
export function permitsTakeover(grant) {
    return !grant.grantRevision || grant.enabled && grant.grants.lead.includes('inboxBody') && grant.grants.lead.includes('inboxUpdate');
}
function denied() { throw new ControlsError('access-denied', 'Delivery grant unavailable.'); }
function conflict() { throw new ControlsError('revision-conflict', 'Delivery changed. Read the current revision.'); }
async function commit(storage, current, candidate, guard) {
    // Change format only with a real revision in the same CAS. Old readers reject
    // v2 rather than silently replacing fields they cannot understand.
    const next = parseDeliveryDocument({ ...candidate, schemaVersion: 2 });
    // Keep revocation possible even when the single-row budget is exhausted.
    const closing = current.route?.ranges.at(-1)?.end === null && next.route?.ranges.at(-1)?.end !== null;
    const revoking = effectiveGrant(current).enabled && !effectiveGrant(next).enabled;
    if (!closing && !revoking && Buffer.byteLength(JSON.stringify(next)) > 16 * 1024 * 1024) {
        invalid('delivery row capacity exceeded');
    }
    guard?.();
    try {
        if (await storage.compareAndSwap(current.revision, next))
            return next;
    }
    catch {
        throw new ControlsError('storage-uncertain', 'Reopen delivery storage and reconcile with the original operation.');
    }
    return undefined;
}
function nextRoute(doc, grant, workspace, seq) {
    verifyReceiver(doc, workspace);
    const { configured, revision: version, epoch } = workspace;
    const ranges = [...doc.route?.ranges ?? []], last = ranges.at(-1);
    const active = configured && permitsTakeover(grant);
    if (active === (last?.end === null))
        return;
    if (seq < (last?.end ?? last?.from ?? 0))
        conflict();
    if (active)
        ranges.push({ from: seq, end: null });
    else if (last)
        ranges[ranges.length - 1] = { ...last, end: seq };
    return routeFor(doc.identity, epoch, version, ranges);
}
/** Persist only the receiver's half-open sequence intervals. Switching to native
 * closes acquisition, not the right to recover already admitted work. */
export async function switchReceiver(storage, doc, workspace, seq, guard) {
    const route = nextRoute(doc, doc.grant, workspace, seq);
    if (!route)
        return;
    await commit(storage, doc, { ...doc, revision: increment(doc.revision), observationRevision: increment(doc.observationRevision), route }, guard) ?? conflict();
}
/** The runtime authorizes the actor, operation and target before *every* call,
 * including replay. Hash original input, never a refreshed source cut or a body. */
async function apply(storage, identity, intent, change, guard) {
    const actorHash = digest(id(intent.actor, 'actor'));
    const operationId = id(intent.operationId, 'operationId');
    const expected = intent.grantRevision;
    const commandHash = digest([expected === undefined ? 'configure' : 'change', intent.command]);
    const current = await readDelivery(storage, identity);
    function replay(doc) {
        guard?.();
        if (expected !== undefined && (!effectiveGrant(doc).enabled || expected !== doc.grant.grantRevision))
            denied();
        const prior = doc.operations.find(op => op.operationId === operationId);
        if (!prior)
            return;
        if (prior.actorHash !== actorHash || prior.commandHash !== commandHash || (expected !== undefined && prior.grantRevision !== expected)) {
            throw new ControlsError('operation-conflict', 'Operation ID already in use.');
        }
        return { document: doc, appliedRevision: prior.appliedRevision, replayed: true, receipt: prior.receipt };
    }
    const previous = replay(current);
    if (previous)
        return previous;
    const result = await change(current);
    const grant = result.grant ?? current.grant;
    const intervals = result.intervals ?? current.intervals;
    const appliedRevision = increment(current.revision);
    const operation = { operationId, actorHash, commandHash, appliedRevision, grantRevision: grant.grantRevision,
        configHash: result.grant ? digest([current.identity, grant, intervals]) : null, receipt: result.receipt ?? null };
    const next = await commit(storage, current, { ...current, grant, intervals, revision: appliedRevision,
        ...(result.route && { route: result.route }),
        responsibility: result.responsibility ?? current.responsibility, inbox: result.inbox ?? current.inbox,
        reminders: result.reminders ?? current.reminders,
        operations: [...current.operations, operation] }, guard);
    if (!next)
        return replay(await readDelivery(storage, current.identity)) ?? conflict();
    return { document: next, appliedRevision, replayed: false, receipt: next.operations.at(-1).receipt };
}
/** Operator-only; cut carries resolved item/version pairs from the authorized source. */
export async function configureDelivery(storage, identity, actor, request, cut, guard) {
    const command = parseDeliveryConfiguration(request);
    const seq = revision(cut.seq, 'delivery cut');
    const carryRefs = parseRefs(cut.carryRefs ?? []);
    if (command.leadRef !== identity.leadRef || carryRefs.length !== command.carryRefs.length)
        denied();
    return apply(storage, identity, { actor, operationId: command.operationId, command }, async (doc) => {
        if (command.expectedGrantRevision !== doc.grant.grantRevision)
            conflict();
        const { enabled, level, leadRef, grants } = command;
        const grant = { enabled, level, leadRef, grants, grantRevision: increment(doc.grant.grantRevision) };
        const intervals = [...doc.intervals];
        const last = intervals.at(-1);
        if (last && seq < (last.endSeq ?? last.startSeq))
            conflict();
        if (last?.endSeq === null) {
            intervals[intervals.length - 1] = { ...last, endSeq: grant.enabled ? null : seq,
                carryRefs: [...new Set([...last.carryRefs, ...carryRefs])].sort() };
        }
        else if (grant.enabled)
            intervals.push({ startSeq: seq, endSeq: null, carryRefs });
        const route = cut.workspace && nextRoute(doc, grant, cut.workspace, seq);
        return { grant, intervals, ...(route && { route }) };
    }, guard);
}
export function mutateDelivery(storage, identity, intent, change, guard) {
    revision(intent.grantRevision, 'grantRevision');
    return apply(storage, identity, intent, async (doc) => {
        const result = await change(doc);
        record(result, 'delivery change', ['responsibility', 'inbox', 'reminders', 'receipt']);
        return result;
    }, guard);
}
/** The native run key / reminder ledger already provides idempotency. */
export async function recordDelivery(storage, identity, grantRevision, change, guard) {
    const doc = await readDelivery(storage, identity);
    guard?.();
    if (!doc.grant.enabled || doc.grant.grantRevision !== grantRevision)
        denied();
    const result = await change(doc);
    if (result === undefined)
        return doc;
    record(result, 'delivery observation', ['responsibility', 'reminders']);
    const responsibility = result.responsibility ?? doc.responsibility, reminders = result.reminders ?? doc.reminders;
    if (isDeepStrictEqual(responsibility, doc.responsibility) && isDeepStrictEqual(reminders, doc.reminders))
        return doc;
    return await commit(storage, doc, { ...doc, responsibility, reminders, revision: increment(doc.revision),
        observationRevision: increment(doc.observationRevision) }, guard) ?? conflict();
}
