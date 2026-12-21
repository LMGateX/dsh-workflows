import { SessionId } from '@deepseek-ai/dsh-session';
import { parseHostJson } from './remote-contract.js';
import { ControlsError, id, invalid, record } from './validation.js';
import { createDomainVersionedStorage, versionedStorageProof } from './versioned-storage.js';
import { configureDelivery, deliveryKey, mutateDelivery, parseDeliveryDocument, readDelivery, readDeliveryGrant, recordDelivery } from './delivery-store.js';
import { project as inboxIndex } from './delivery-inbox-source.js';
import { assertReportScope, changeResponsibility, observeResponsibilityRuns, readResponsibilities, responsibilityFacts } from './delivery-responsibility.js';
import { carryInbox, currentInbox, listInbox, refreshInbox, updateInbox } from './delivery-inbox.js';
import { openDeliverySource } from './delivery-source.js';
import { planReminder, witnessReminder } from './delivery-reminders.js';
/** First explicit disposition is observable. Reading, delivery and business activity are not dispositions. */
export function firstDisposition(rows, results, now) {
    const indexed = new Map(rows.map(row => [row.itemId, row]));
    let applied = 0, known = 0, totalMs = 0, maxMs = null;
    for (const item of results) {
        if (item.status !== 'applied' || item.stateRevision !== 1)
            continue;
        applied++;
        const source = indexed.get(item.itemId), at = source?.receivedAt;
        if (source?.version !== item.version || at === undefined || !Number.isSafeInteger(at) || at < 0 || at > now)
            continue;
        known++;
        totalMs += now - at;
        maxMs = Math.max(maxMs ?? 0, now - at);
    }
    return { applied, known, unknown: applied - known, totalMs, maxMs };
}
function deny() {
    throw new ControlsError('access-denied', 'Delivery is unavailable for this caller and scope.');
}
function changed() {
    throw new ControlsError('revision-conflict', 'Delivery view changed. Read it again before acting.');
}
function requireGrant(grant, group, permission) {
    if (!grant.enabled || !grant.grants[group].some(p => p === permission))
        deny();
}
function settings(doc) {
    return { ...doc.grant, startSeq: doc.intervals.at(-1)?.startSeq ?? null, eligible: true };
}
function sourceOf(doc, lease, stamp) {
    const current = doc.intervals.at(-1);
    if (!current || current.endSeq !== null || current.startSeq > lease.end)
        return changed();
    return lease.source({ stamp, startSeq: current.startSeq,
        intervals: doc.intervals.slice(0, -1).map(i => ({ from: i.startSeq, end: i.endSeq ?? changed() })),
        carryRefs: doc.intervals.flatMap(i => i.carryRefs) });
}
function publicFailure(error) {
    // Never relay a peer, event, storage parser or transport exception to a reader.
    if (error instanceof ControlsError)
        throw new ControlsError(error.code, `Delivery: ${error.code}. Check current permissions and revisions.`);
    if (error instanceof Error && ['view-changed', 'revision-conflict', 'conflict', 'stale-cursor', 'invalid-cursor'].includes(error.message))
        changed();
    if (error instanceof Error && ['invalid-input', 'invalid-request', 'invalid-reference', 'output-budget-exceeded', 'receipt-too-large'].includes(error.message))
        invalid('Invalid delivery request or oversized change set. Read current versions and use the published fields.');
    if (error instanceof Error && error.message === 'access-denied')
        deny();
    throw new ControlsError('storage-uncertain', 'Delivery unavailable. Recheck the source and recover uncertain writes with the same operation ID.');
}
/** Shared by operator RPC, the two model tools and on-request restoration. Registry
 * visibility is a hint only: each operation enters the runtime permission queue,
 * binds the owner creation and instance, and checks the current grant afresh. */
export function createDeliveryService(ctx, runtime, open, refresh) {
    let table;
    async function ready() {
        try {
            table ??= await open();
        }
        catch { /* Isolate this domain. An explicit call reports the error. */ }
    }
    function names(agent, owner, workspaceId) {
        const root = ctx.agents.get(SessionId(owner));
        if (!table || !root || root.session.header.id !== owner || (agent !== root && agent.session.header.parentSession !== owner))
            return [];
        const grant = readDeliveryGrant(table, { workspaceId, ownerSessionId: owner, ownerCreatedAt: root.session.header.createdAt });
        if (!grant?.enabled)
            return [];
        const rights = agent === root ? grant.grants.lead : grant.grants.member;
        return [...(rights.includes('facts') ? ['workflows_responsibility'] : []),
            ...(agent === root && rights.includes('inboxBody') ? ['workflows_inbox'] : [])];
    }
    async function bind(cut, caller, signal) {
        const { ownerSessionId, instrumentInstanceId, controlWorkspaceId: workspaceId } = cut.instance;
        const identity = { ownerSessionId, instrumentInstanceId, workspaceId, ownerCreatedAt: cut.ownerCreatedAt, leadRef: cut.leadRef };
        table ??= await open();
        const storage = createDomainVersionedStorage(table, deliveryKey(identity), parseDeliveryDocument);
        // Track only a submitted CAS. Validation errors, no-ops and receipt replays
        // do not make the instrument durability frontier uncertain.
        const writer = (lease) => ({ read: () => storage.read(),
            compareAndSwap: (revision, next) => cut.commit(() => {
                guard();
                if (lease && !lease.valid())
                    changed();
                return storage.compareAndSwap(revision, next);
            }) });
        const doc = await readDelivery(storage, identity);
        const group = caller.kind === 'user' ? 'operator' : cut.coordinator ? 'lead' : 'member';
        const actor = group + ':' + cut.actorRef;
        const stamp = JSON.stringify([actor, cut.proof, doc.grant.grantRevision]);
        const agent = caller.sessionId === null ? undefined : ctx.agents.get(SessionId(caller.sessionId));
        const session = agent?.session;
        const valid = () => !signal.aborted && cut.current() && (caller.kind === 'user' || !!agent && agent.session === session && ctx.agents.get(agent.id) === agent);
        const guard = () => { signal.throwIfAborted(); if (!valid())
            deny(); };
        guard();
        const source = () => openDeliverySource(ctx, { sessionId: ownerSessionId, createdAt: cut.ownerCreatedAt, workspaceId, signal, valid });
        return { identity, storage, writer, group, doc, actor, stamp, source, guard, valid };
    }
    async function configure(cut, b, raw) {
        const lease = await b.source();
        try {
            const seq = Math.max(lease.inheritedEventCount, lease.end);
            const refs = raw.carryRefs ?? [];
            if (!Array.isArray(refs) || refs.some(ref => typeof ref !== 'string'))
                invalid('invalid carry references');
            if (refs.length) {
                requireGrant(b.doc.grant, 'operator', 'inboxBody');
                if (!await lease.flush())
                    changed();
            }
            const carryRefs = refs.length ? await carryInbox(lease.source({ stamp: b.stamp, startSeq: seq }), refs) : [];
            await cut.verify();
            const saved = await configureDelivery(b.writer(lease), b.identity, b.actor, raw, { seq, carryRefs }, () => {
                b.guard();
                if (!lease.valid())
                    changed();
            });
            return { ...settings(saved.document), appliedRevision: saved.appliedRevision, replayed: saved.replayed };
        }
        finally {
            lease.close();
        }
    }
    async function responsibility(cut, b, raw, write) {
        requireGrant(b.doc.grant, b.group, 'facts');
        if (write)
            requireGrant(b.doc.grant, b.group, raw.action === 'report' ? 'report' : 'link');
        const { context } = await cut.facts();
        const facts = { ...context, scopeToken: b.stamp };
        if (!write)
            return readResponsibilities(b.doc.responsibility, facts, raw);
        const target = record(raw.handle, 'handle', ['workflowId', 'localTicketId']);
        // Replays skip the mutation callback; never skip the current assignment check.
        if (!context.handles.some(h => h.workflowId === target.workflowId && h.localTicketId === target.localTicketId))
            deny();
        if (!cut.coordinator)
            assertReportScope(b.doc.responsibility, facts, raw);
        const command = { actor: b.actor, operationId: id(raw.operationId, 'operationId'), command: raw, grantRevision: b.doc.grant.grantRevision };
        await cut.verify();
        const saved = await mutateDelivery(b.writer(), b.identity, command, async (current) => {
            const responsibility = structuredClone(current.responsibility);
            const receipt = changeResponsibility(responsibility, facts, raw);
            await cut.verify();
            return { responsibility, receipt };
        }, b.guard);
        return { ...record(saved.receipt, 'delivery receipt'), appliedRevision: saved.appliedRevision, replayed: saved.replayed };
    }
    async function inbox(cut, b, raw, write) {
        if (!cut.coordinator || b.group === 'member')
            return deny();
        requireGrant(b.doc.grant, b.group, 'inboxBody');
        if (write)
            requireGrant(b.doc.grant, b.group, 'inboxUpdate');
        const lease = await b.source();
        try {
            const source = sourceOf(b.doc, lease, b.stamp);
            if (!write) {
                const result = await listInbox(b.doc.inbox, source, raw);
                if (!lease.valid())
                    changed();
                return result;
            }
            const command = { actor: b.actor, operationId: id(raw.operationId, 'operationId'), command: raw, grantRevision: b.doc.grant.grantRevision };
            if (!await lease.flush())
                changed();
            const saved = await mutateDelivery(b.writer(lease), b.identity, command, async (current) => {
                const inbox = structuredClone(current.inbox);
                const receipt = await updateInbox(inbox, { ...source, envelope: value => ({ ...record(value, 'receipt'),
                        appliedRevision: current.revision + 1, replayed: false, ...(raw.refresh === true && { refreshFailed: true }) }) }, raw);
                await cut.verify();
                return { inbox, receipt };
            }, () => { b.guard(); if (!lease.valid())
                changed(); });
            const receipt = { ...saved.receipt, appliedRevision: saved.appliedRevision, replayed: saved.replayed };
            if (!saved.replayed) {
                const committedAt = Date.now();
                try {
                    const { rows } = await inboxIndex(source);
                    if (lease.valid()) {
                        const sample = firstDisposition(rows, receipt.results, committedAt);
                        ctx.logger('workflows-controls').info('delivery first disposition: %s', JSON.stringify(sample));
                    }
                }
                catch { /* A missing diagnostic cannot invalidate a committed receipt. */ }
            }
            if (raw.refresh !== true)
                return receipt;
            // A refresh sees arrivals during disposition. A failed read must never resend the write.
            try {
                const fresh = await b.source();
                try {
                    const result = await refreshInbox(saved.document.inbox, sourceOf(saved.document, fresh, b.stamp), receipt);
                    if (fresh.valid())
                        return result;
                }
                finally {
                    fresh.close();
                }
            }
            catch {
                b.guard();
            }
            return { ...receipt, refreshFailed: true };
        }
        finally {
            lease.close();
        }
    }
    async function invoke(action, caller, sessionId, request, signal) {
        if (!runtime.withDeliveryContext)
            return deny();
        try {
            const raw = record(parseHostJson(request), 'delivery');
            const write = action === 'configureDelivery' || action === 'inbox' && raw.action === 'update'
                || action === 'responsibility' && raw.action !== 'get' && raw.action !== 'list';
            const result = await runtime.withDeliveryContext(caller, sessionId, signal, write, async (cut) => {
                if (caller.kind === 'user' && sessionId !== cut.instance.ownerSessionId)
                    return deny();
                const b = await bind(cut, caller, signal);
                let response;
                if (action === 'responsibility')
                    response = await responsibility(cut, b, raw, write);
                else if (action === 'inbox')
                    response = await inbox(cut, b, raw, write);
                else {
                    if (b.group !== 'operator' || !cut.coordinator)
                        return deny();
                    if (action === 'deliverySettings') {
                        record(request, 'settings', []);
                        response = settings(b.doc);
                    }
                    else
                        response = await configure(cut, b, raw);
                }
                const value = parseHostJson(response);
                await cut.verify();
                b.guard();
                return value;
            });
            if (action === 'configureDelivery')
                await refresh(sessionId);
            signal.throwIfAborted();
            return result;
        }
        catch (error) {
            signal.throwIfAborted();
            return publicFailure(error);
        }
    }
    async function propose(caller, signal, turn, originals, hints) {
        const sessionId = caller.sessionId;
        if (!runtime.withDeliveryContext || !sessionId || !(originals || hints))
            return;
        return runtime.withDeliveryContext(caller, sessionId, signal, false, async (cut) => {
            if (!cut.coordinator)
                return;
            const b = await bind(cut, caller, signal);
            const { grant } = b.doc;
            const proof = versionedStorageProof(b.storage);
            if (!grant.enabled || typeof proof !== 'number')
                return;
            const valid = () => b.valid() && versionedStorageProof(b.storage) === proof;
            let current = [];
            let missing = false;
            if (originals && grant.grants.lead.some(p => p === 'inboxBody') && b.doc.inbox.entries.some(i => i.state === 'current')) {
                try {
                    const lease = await b.source();
                    try {
                        current = await currentInbox(b.doc.inbox, sourceOf(b.doc, lease, b.stamp));
                        if (!lease.valid())
                            changed();
                    }
                    finally {
                        lease.close();
                    }
                }
                catch {
                    b.guard();
                    current = [];
                    missing = true;
                }
            }
            let reminder;
            let pending = null;
            if (hints && grant.grants.lead.some(p => p === 'facts')) {
                const { context } = await cut.facts();
                const facts = responsibilityFacts(b.doc.responsibility, context);
                pending = facts.counts.pending;
                reminder = planReminder(b.doc.reminders, { facts, turn: String(turn), recipient: cut.leadRef, role: 'lead', level: grant.level, eligible: true });
            }
            await cut.verify();
            if (!valid())
                return;
            const witnessed = async () => {
                if (!reminder?.text || !runtime.withDeliveryContext)
                    return;
                const seen = reminder;
                await runtime.withDeliveryContext(caller, sessionId, signal, true, async (fresh) => {
                    if (fresh.proof !== cut.proof)
                        return;
                    const next = await bind(fresh, caller, signal);
                    requireGrant(next.doc.grant, 'lead', 'facts');
                    await fresh.verify();
                    await recordDelivery(next.writer(), next.identity, grant.grantRevision, doc => {
                        const reminders = witnessReminder(doc.reminders, seen);
                        return reminders === doc.reminders ? undefined : { reminders };
                    }, next.guard);
                });
            };
            return { current, missing, pending, valid, witnessed, ...(reminder && { reminder }) };
        });
    }
    async function observe(caller, signal) {
        if (!caller.sessionId || !runtime.withDeliveryContext)
            return;
        await runtime.withDeliveryContext(caller, caller.sessionId, signal, true, async (cut) => {
            if (!cut.coordinator)
                return;
            const b = await bind(cut, caller, signal);
            requireGrant(b.doc.grant, b.group, 'facts');
            const { context } = await cut.facts();
            await cut.verify();
            await recordDelivery(b.writer(), b.identity, b.doc.grant.grantRevision, doc => {
                const responsibility = structuredClone(doc.responsibility);
                return observeResponsibilityRuns(responsibility, context) ? { responsibility } : undefined;
            }, b.guard);
        });
    }
    return { ready, names, invoke, propose, observe };
}
