import { SessionId } from '@deepseek-ai/dsh-session';
import { confirmHandoff, probeHandoff } from './delivery-probe.js';
import { rememberFocus } from './delivery-current.js';
import { deliveryWindow } from './delivery-metrics.js';
import { planHandoff } from './delivery-handoff.js';
import { DELIVERY_RIGHTS, responsibilityRead, parseHostJson } from './remote-contract.js';
import { ControlsError, id, invalid, record } from './validation.js';
import { createDomainVersionedStorage, versionedStorageProof } from './versioned-storage.js';
import { configureDelivery, deliveryKey, effectiveGrant, mutateDelivery, parseDeliveryDocument, permitsTakeover, readDelivery, readDeliveryGrant, recordDelivery, switchReceiver, verifyReceiver, needsDeliverySync, syncDeliveryPolicy, verifyDeliveryPolicy } from './delivery-store.js';
import { digest, project as inboxIndex } from './delivery-inbox-source.js';
import { groupsInbox, focusInbox } from './delivery-groups.js';
import { archiveRead, archiveWrite } from './delivery-archive.js';
import { jsonBytes, MODEL_RECEIPT_LIMIT } from './model-output.js';
import { responsibilitySourceToken } from './delivery-facts.js';
import { assertReportScope, changeResponsibility, currentLink, matchesSource, parseHandle, same, observeResponsibilityRuns, readResponsibilities, responsibilityFacts } from './delivery-responsibility.js';
import { carryInbox, currentInbox, listInbox, refreshInbox, updateInbox } from './delivery-inbox.js';
import { openDeliverySource } from './delivery-source.js';
import { needsInboxSummary, planInboxReminder, planReminder, reminded, witnessReminder } from './delivery-reminders.js';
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
/** No reverse directory: a lookup must name one scope or handle, and resolve to a
 * single current delegation in the caller's own cut. A directory hit is not delivery. */
function inquire(doc, ctx, raw, self) {
    record(raw, 'inquiry', ['action', 'handle', 'scopeRef', 'slot']);
    if ((raw.handle === undefined) === (raw.scopeRef === undefined))
        invalid('choose one inquiry target');
    const handle = raw.handle === undefined ? undefined : parseHandle(raw.handle);
    const scope = raw.scopeRef === undefined ? undefined : id(raw.scopeRef, 'scopeRef');
    const slot = raw.slot === undefined ? undefined : id(raw.slot, 'slot');
    const key = (h) => JSON.stringify([h.workflowId, h.localTicketId]);
    const authorized = new Set(ctx.handles.map(key));
    const matches = doc.responsibility.links.filter(link => currentLink(link) && authorized.has(key(link.handle)) && matchesSource(link, ctx)
        && (ctx.coordinator || link.memberRef === ctx.actorRef) && (!slot || slot === link.slot)
        && (handle ? same(handle, link.handle) : scope === link.scopeRef));
    if (matches.length !== 1)
        return { status: 'unknown' };
    const link = matches[0];
    const { role, scopeRef, delegationVersion, revision } = link;
    const contact = link.memberRef === self ? 'self'
        : ctx.members.some(m => m.memberRef === link.memberRef) ? 'directory' : 'unknown';
    return { status: 'matched', summary: { role, slot: link.slot, scopeRef, delegationVersion, revision, contact } };
}
function settings(doc, workspace) {
    const { configured, delivery } = workspace;
    const { inherited, enabled, grants, leadRef, grantRevision, level } = effectiveGrant(doc);
    const source = inherited?.source ?? (grantRevision ? 'session' : 'none');
    return { enabled, grants, leadRef, grantRevision, level, source, policyRevision: delivery.revision, workspaceId: doc.identity.workspaceId,
        supportedRights: DELIVERY_RIGHTS, startSeq: coverage(doc, enabled && grants.operator.includes('inboxBody') ? 'operator' : 'lead').startSeq ?? doc.intervals.at(-1)?.startSeq ?? null, eligible: true,
        takeover: configured && permitsTakeover(doc.grant) && doc.route?.ranges.at(-1)?.end === null };
}
// Legacy coverage uses commit offsets, takeover uses enqueue offsets. Clip both
// to this reader's own history, including the precise-current restoration path.
function coverage(doc, role = 'lead') {
    const floor = doc.grant.historyStart?.[role] ?? 0;
    const routeFloor = role === 'lead' ? doc.grant.routeStart ?? 0 : floor;
    const takeover = (doc.route?.ranges ?? []).filter(r => r.end === null || r.end >= routeFloor)
        .map(r => ({ from: Math.max(r.from, routeFloor), end: r.end }));
    const history = doc.grant.inherited?.source === 'none' ? [] : doc.intervals;
    const legacy = history.filter(i => i.endSeq === null || i.endSeq >= floor)
        .map(i => ({ from: Math.max(i.startSeq, floor), end: i.endSeq }));
    // A carry can predate its interval; successive confirmations can share one offset.
    const carryStart = doc.grant.carryStart?.[role] ?? 0;
    const carryRefs = history.flatMap((i, index) => index >= carryStart && i.startSeq >= floor ? i.carryRefs : []);
    const intervals = legacy.concat(takeover);
    const open = intervals.filter(row => row.end === null);
    const startSeq = open.length ? Math.min(...open.map(row => row.from)) : takeover.at(-1)?.from;
    return { intervals, legacy, takeover, startSeq, carryRefs, closed: !open.length };
}
function sourceOf(doc, lease, stamp, role = 'lead') {
    const { intervals, legacy, takeover, startSeq, closed, carryRefs } = coverage(doc, role);
    if (startSeq == null || intervals.some(i => (i.end ?? i.from) > lease.end))
        return changed();
    return lease.source({ stamp, startSeq, closed, takeover, legacy,
        intervals: intervals.flatMap(i => i.end === null ? [] : [{ from: i.from, end: i.end }]),
        carryRefs });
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
export function createDeliveryService(ctx, runtime, open, config, refresh, compute) {
    const meter = deliveryWindow(ctx);
    let table, settingsStore;
    async function ready() {
        try {
            table ??= await open();
            settingsStore ??= await config();
        }
        catch { /* Explicit calls report storage failure. */ }
    }
    function names(agent, owner, workspaceId) {
        const root = ctx.agents.get(SessionId(owner));
        if (!table || !root || root.session.header.id !== owner || (agent !== root && agent.session.header.parentSession !== owner))
            return [];
        let grant;
        try {
            if (!settingsStore)
                return [];
            grant = readDeliveryGrant(table, { workspaceId, ownerSessionId: owner, ownerCreatedAt: root.session.header.createdAt }, settingsStore.forWorkspace(workspaceId));
        }
        catch {
            return [];
        }
        if (!grant?.enabled)
            return [];
        const rights = agent === root ? grant.grants.lead : grant.grants.member;
        return [...(rights.includes('facts') ? ['workflows_responsibility'] : []),
            ...(agent === root && rights.includes('inboxBody') ? ['workflows_inbox'] : [])];
    }
    async function bind(cut, caller, signal, synchronizing = false) {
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
        const workspace = (await config()).forWorkspace(workspaceId);
        verifyReceiver(doc, workspace);
        if (!synchronizing)
            verifyDeliveryPolicy(doc, workspace.delivery);
        const stamp = JSON.stringify([actor, cut.proof, doc.grant.grantRevision, workspace.epoch, workspace.revision]);
        const agent = caller.sessionId === null ? undefined : ctx.agents.get(SessionId(caller.sessionId));
        const session = agent?.session;
        const valid = () => !signal.aborted && cut.current() && workspace.valid()
            && (caller.kind === 'user' || !!agent && agent.session === session && ctx.agents.get(agent.id) === agent);
        const guard = () => { signal.throwIfAborted(); if (!valid())
            deny(); };
        guard();
        const source = (path, currentOnly = false) => meter.open(path, stats => {
            const range = coverage(doc);
            const receiver = { sessionId: ownerSessionId, createdAt: cut.ownerCreatedAt, workspaceId, signal, valid, stats,
                ...(compute && { compute }),
                authorityKey: JSON.stringify([actor, instrumentInstanceId, doc.grant.grantRevision, workspace.epoch]),
                ...(currentOnly && { current: { ...range, stamp, state: doc.inbox,
                        intervals: range.intervals.flatMap(i => i.end === null ? [] : [{ from: i.from, end: i.end }]) } }) };
            return openDeliverySource(ctx, receiver);
        });
        const receiver = session?.header.id === ownerSessionId && session.header.origin !== 'subagent' ? session : undefined;
        return { identity, storage, writer, group, doc, workspace, grant: effectiveGrant(doc), actor, stamp, receiver, source, guard, valid };
    }
    async function authorizedSource(cut, b, lease, doc = b.doc) {
        if (b.group === 'member')
            deny();
        const source = sourceOf(doc, lease, b.stamp, b.group);
        // A settings revision fences an in-flight read across the whole table. Only
        // this receiver’s grant and takeover cuts delimit durable archive history.
        source.archiveScope = digest([b.identity, doc.grant.grantRevision, doc.route?.proof ?? null]);
        // An operator's explicit selection cannot be exercised from a different history floor.
        if (cut.modelInboxAllowed && b.workspace.configured && permitsTakeover(b.grant)
            && b.grant.grants.operator.includes('inboxUpdate') && b.grant.grants.operator.includes('inboxBody')
            && digest(coverage(doc, 'operator')) === digest(coverage(doc, 'lead')))
            source.archiveAuthority = source.archiveScope;
        // An inbox grant does not require task mappings. Without a sourced interval,
        // even a historical message cannot acquire a responsibility annotation.
        if (b.grant.grants[b.group].includes('facts') && doc.responsibility.links.some(link => link.taskSource)) {
            source.responsibility = { state: doc.responsibility, instanceId: cut.instance.instrumentInstanceId, ...await meter.measure('factsMs', () => cut.facts('mail')) };
        }
        return source;
    }
    /** A creation, policy change or native working step is a receiver boundary.
     * Discovery and list calls themselves never create an instance or grant. */
    async function synchronize(caller, workspaceId, signal) {
        const owner = caller.sessionId;
        if (!owner || !runtime.withDeliveryContext || !table)
            return;
        const session = ctx.agents.get(SessionId(owner))?.session;
        if (!session || session.header.origin === 'subagent')
            return;
        const configCut = (await config()).forWorkspace(workspaceId);
        const key = deliveryKey({ workspaceId, ownerSessionId: owner, ownerCreatedAt: session.header.createdAt });
        const row = table.get(key);
        const current = row === undefined ? undefined : parseDeliveryDocument(row);
        if (!needsDeliverySync(current, configCut.delivery)
            && (current?.route?.ranges.at(-1)?.end === null) === (configCut.configured && (!current || permitsTakeover(current.grant))))
            return;
        await runtime.withDeliveryContext(caller, owner, signal, true, async (cut) => {
            if (!cut.coordinator || cut.instance.controlWorkspaceId !== workspaceId || cut.ownerCreatedAt !== session.header.createdAt)
                return deny();
            const b = await bind(cut, caller, signal, true);
            await cut.verify();
            if (ctx.agents.get(SessionId(owner))?.session !== session)
                return changed();
            const seq = Math.max(session.inheritedEventCount, session.seq);
            if (needsDeliverySync(b.doc, b.workspace.delivery)) {
                await syncDeliveryPolicy(b.writer(), b.doc, b.workspace.delivery, { seq, workspace: b.workspace }, b.guard);
            }
            else
                await switchReceiver(b.writer(), b.doc, b.workspace, seq, b.guard);
        }, workspaceId);
    }
    async function configure(cut, b, raw) {
        // The permission queue binds this confirmation to the viewed workspace and policy.
        // Hash only the original session command so existing receipts remain replayable.
        const { workspaceId, expectedPolicyRevision, confirmed, ...command } = raw;
        if (confirmed !== true || workspaceId !== b.identity.workspaceId)
            deny();
        if (expectedPolicyRevision !== b.workspace.delivery.revision)
            changed();
        const lease = await b.source('configure');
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
            const workspace = { ...b.workspace, configured: cut.modelInboxAllowed && b.workspace.configured };
            const saved = await configureDelivery(b.writer(lease), b.identity, b.actor, command, { seq, carryRefs, workspace }, () => {
                b.guard();
                if (!lease.valid())
                    changed();
            });
            return { ...settings(saved.document, workspace), appliedRevision: saved.appliedRevision, replayed: saved.replayed };
        }
        finally {
            lease.close();
        }
    }
    async function responsibility(cut, b, raw, write) {
        requireGrant(b.doc.grant, b.group, 'facts');
        if (raw.action === 'inquire')
            requireGrant(b.doc.grant, b.group, 'inquire');
        const observation = raw.action === 'report' || raw.action === 'propose' || raw.action === 'decide' || raw.action === 'delivery';
        if (write) {
            if (!observation && raw.action !== 'link' && raw.action !== 'end' && raw.action !== 'supersede')
                invalid('unknown action');
            requireGrant(b.doc.grant, b.group, observation ? raw.action : 'link');
            // Operator RPC shares the coordinator's cut, not the lead's personal attestations.
            if (b.group === 'operator' && raw.action === 'report'
                && (raw.observation === 'rechecked' || raw.start !== undefined || raw.review !== undefined))
                deny();
        }
        const { context } = await meter.measure('factsMs', () => cut.facts());
        const facts = { ...context, scopeToken: digest([b.stamp, context.scopeToken]), inspectHistory: b.group === 'operator' };
        const self = b.group === 'operator' ? undefined : facts.actorRef;
        if (raw.action === 'capabilities') {
            record(raw, 'capabilities', ['action']);
            const view = responsibilityFacts(b.doc.responsibility, facts);
            return { subject: b.group, rights: b.doc.grant.grants[b.group], grantRevision: b.doc.grant.grantRevision,
                hintLevel: b.group === 'lead' ? b.doc.grant.level : 'L0', coverage: view.coverage,
                linked: view.rows.some(row => row.links.some(link => link.memberRef === self)) };
        }
        if (raw.action === 'inquire')
            return inquire(b.doc, facts, raw, self);
        if (!write)
            return readResponsibilities(b.doc.responsibility, facts, raw);
        const target = parseHandle(raw.handle);
        // Replays skip the mutation callback; never skip the current assignment check.
        if ('generation' in raw || 'lastGeneration' in raw)
            invalid('unsupported responsibility fields');
        const taskSource = context.taskSource(target);
        if (!taskSource || !context.handles.some(h => same(h, target)))
            deny();
        // Bind the first submission as well as replays to the source shown to the writer.
        const { expectedSource, ...input } = raw;
        if (expectedSource !== responsibilitySourceToken(taskSource))
            changed();
        if (observation)
            assertReportScope(b.doc.responsibility, facts, input);
        const command = { actor: b.actor, operationId: id(raw.operationId, 'operationId'), command: { raw, taskSource }, grantRevision: b.doc.grant.grantRevision };
        // Keep the draft pure. The writer rechecks the original at CAS; invoke also
        // rechecks before returning a receipt, including a replay that skips CAS.
        const saved = await mutateDelivery(b.writer(), b.identity, command, async (current) => {
            const responsibility = structuredClone(current.responsibility);
            const receipt = changeResponsibility(responsibility, facts, input);
            return { responsibility, receipt };
        }, b.guard);
        return { ...record(saved.receipt, 'delivery receipt'), appliedRevision: saved.appliedRevision, replayed: saved.replayed };
    }
    async function inbox(cut, b, raw, write, publish) {
        if (!cut.coordinator || b.group === 'member')
            return deny();
        requireGrant(b.grant, b.group, 'inboxBody');
        if (write)
            requireGrant(b.grant, b.group, 'inboxUpdate');
        const archive = typeof raw.action === 'string' && raw.action.startsWith('archive');
        if (archive && b.group !== 'operator')
            return deny();
        const lease = await b.source('tool');
        try {
            const source = await authorizedSource(cut, b, lease);
            if (!write) {
                const reader = raw.action === 'groups' ? groupsInbox : archive ? archiveRead : listInbox;
                const result = await reader(b.doc.inbox, source, raw);
                if (!lease.valid())
                    changed();
                publish?.push(lease.publicationValid);
                return result;
            }
            const command = { actor: b.actor, operationId: id(raw.operationId, 'operationId'), command: raw, grantRevision: b.doc.grant.grantRevision };
            if (!await lease.flush()) {
                if (!lease.valid() || source.verifyPrepared)
                    changed();
                throw new ControlsError('storage-uncertain', 'Live inbox checkpoint not confirmed.');
            }
            const saved = await mutateDelivery(b.writer(lease), b.identity, command, async (current) => {
                const inbox = structuredClone(current.inbox);
                const envelope = (value) => ({ ...record(value, 'receipt'),
                    appliedRevision: current.revision + 1, replayed: false, ...(raw.refresh === true && { refreshFailed: true }) });
                const apply = raw.action === 'update' ? updateInbox : archive ? archiveWrite : focusInbox;
                const receipt = await apply(inbox, { ...source, envelope }, raw);
                if (jsonBytes(envelope(receipt)) > MODEL_RECEIPT_LIMIT)
                    invalid('oversized receipt');
                await cut.verify();
                return { inbox, receipt };
            }, () => { b.guard(); if (!lease.valid())
                changed(); });
            if (raw.action !== 'update') {
                const { focusKey: _privateKey, ...receipt } = record(saved.receipt, 'receipt');
                return { ...receipt, appliedRevision: saved.appliedRevision, replayed: saved.replayed };
            }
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
                const fresh = await b.source('refresh');
                try {
                    const result = await refreshInbox(saved.document.inbox, await authorizedSource(cut, b, fresh, saved.document), receipt);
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
    async function invoke(action, caller, sessionId, request, signal, publish) {
        if (!runtime.withDeliveryContext)
            return deny();
        try {
            const raw = record(parseHostJson(request), 'delivery');
            const write = action === 'configureDelivery' || action === 'inbox'
                && !['list', 'groups', 'group', 'archiveHistory'].includes(String(raw.action))
                || action === 'responsibility' && !responsibilityRead(raw.action);
            const result = await runtime.withDeliveryContext(caller, sessionId, signal, write, async (cut) => {
                if (caller.kind === 'user' && sessionId !== cut.instance.ownerSessionId)
                    return deny();
                const b = await bind(cut, caller, signal);
                let response;
                if (action === 'responsibility')
                    response = await responsibility(cut, b, raw, write);
                else if (action === 'inbox')
                    response = await inbox(cut, b, raw, write, publish);
                else {
                    if (b.group !== 'operator' || !cut.coordinator)
                        return deny();
                    if (action === 'deliverySettings') {
                        record(request, 'settings', []);
                        response = settings(b.doc, { ...b.workspace, configured: cut.modelInboxAllowed && b.workspace.configured });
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
    async function propose(caller, signal, turn, originals, hints, claimed = [], quiet = false) {
        const sessionId = caller.sessionId;
        if (!runtime.withDeliveryContext || !sessionId || !(originals || hints))
            return;
        const queued = performance.now();
        return runtime.withDeliveryContext(caller, sessionId, signal, false, async (cut) => {
            const metrics = meter.counts;
            metrics.queueMs += performance.now() - queued; // includes runtime admission before the callback
            if (!cut.coordinator)
                return;
            const b = await meter.measure('authorizationMs', () => bind(cut, caller, signal));
            const { grant } = b;
            const proof = versionedStorageProof(b.storage);
            if (!grant.enabled || typeof proof !== 'number')
                return;
            // The reader closes before the host finishes pricing a batch. Check its
            // identity again at both handoff and publication, including any later reload.
            const publish = [];
            const valid = () => b.valid() && versionedStorageProof(b.storage) === proof && publish.every(check => check());
            let current = [];
            let missing = false;
            const restore = originals && grant.grants.lead.includes('inboxBody')
                && (!!b.doc.inbox.focus || b.doc.inbox.entries.some(i => i.state === 'current'));
            const route = b.doc.route;
            const reuse = originals && !!route && grant.grants.lead.includes('inboxBody');
            let handoff;
            let transfer = false;
            if (reuse && permitsTakeover(grant) && (b.workspace.configured || route.ranges.at(-1)?.end !== null)) {
                const reason = await meter.measure('decisionMs', () => probeHandoff(b.receiver, cut.ownerCreatedAt, route, claimed, valid, metrics, { stamp: b.stamp, entries: b.doc.inbox.entries }));
                if (!valid())
                    return;
                if (reason === 'skip') {
                    metrics.skipped++;
                    if (!restore)
                        metrics.empty++;
                    handoff = { apply: messages => messages };
                }
                else {
                    metrics[reason]++;
                    transfer = true;
                }
            }
            // A quiet continuation is an existing admitted step, never a stop hook.
            const summaryScope = quiet ? JSON.stringify([turn, b.stamp, b.doc.revision]) : undefined;
            const summarize = summaryScope && b.receiver && !claimed.length && !hints && !transfer && reuse && cut.modelInboxAllowed
                && b.workspace.configured && permitsTakeover(grant) && grant.level === 'L1'
                && !reminded(b.doc.reminders, cut.leadRef, String(turn))
                && await needsInboxSummary(b.receiver, summaryScope, metrics).catch(() => false);
            // One immutable log cut per proposal. A targeted read is never a directory
            // for claims, and the facts-enriched view never feeds the handoff plan.
            let lease;
            try {
                if (restore || transfer || summarize) {
                    try {
                        lease = await b.source('propose', restore && !transfer && !summarize);
                    }
                    catch {
                        b.guard();
                    }
                }
                const fixed = lease;
                const check = () => { if (!valid() || !fixed?.valid())
                    changed(); };
                if (restore) {
                    metrics.restores++;
                    try {
                        current = await meter.measure('restoreMs', async () => {
                            if (!fixed)
                                return changed();
                            check();
                            if (fixed.current) {
                                metrics.precise++;
                                return fixed.current;
                            }
                            // Only body and original identity participate in automatic recovery.
                            // Responsibility timelines belong to explicit reads, not the prompt.
                            const source = sourceOf(b.doc, fixed, b.stamp);
                            const selected = await currentInbox(b.doc.inbox, source);
                            rememberFocus(source, b.doc.inbox, selected);
                            return selected;
                        });
                        check();
                    }
                    catch {
                        b.guard();
                        current = [];
                        missing = true;
                        metrics.restoreFailed++;
                    }
                }
                if (transfer) {
                    try {
                        if (!fixed || fixed.current)
                            changed();
                        check();
                        handoff = await meter.measure('handoffMs', () => planHandoff(sourceOf(b.doc, fixed, b.stamp), b.doc.inbox.entries, claimed, () => fixed.flush()));
                        check();
                    }
                    catch {
                        b.guard();
                        handoff = undefined;
                        metrics.handoffFailed++;
                    }
                }
                const reload = async (versions) => {
                    if (!reuse || !valid())
                        return deny();
                    const page = await meter.track('invokes', () => invoke('inbox', caller, sessionId, { action: 'list', versions }, signal, publish));
                    if (!valid())
                        return changed();
                    return page.items;
                };
                let reminder;
                let pending = null;
                if (summarize && fixed && !missing) {
                    try {
                        reminder = await planInboxReminder(b.doc.reminders, b.doc.inbox, sourceOf(b.doc, fixed, b.stamp), cut.leadRef, String(turn), grant.grantRevision, b.receiver, summaryScope);
                    }
                    catch {
                        b.guard();
                    } // Optional facts cannot withdraw selected originals.
                }
                if (hints && grant.grants.lead.some(p => p === 'facts')) {
                    const { context } = await meter.measure('factsMs', () => cut.facts());
                    const facts = responsibilityFacts(b.doc.responsibility, context);
                    pending = facts.counts.pending;
                    reminder = planReminder(b.doc.reminders, { facts, taskSource: context.taskSource, turn: String(turn), recipient: cut.leadRef, role: 'lead',
                        level: grant.level, eligible: true });
                }
                await meter.measure('authorizationMs', () => cut.verify());
                if (!valid())
                    return;
                if (lease && !lease.valid()) {
                    current = [];
                    missing = restore;
                    handoff = undefined;
                    if (summarize)
                        reminder = undefined;
                }
                else if (lease) {
                    publish.push(lease.publicationValid);
                    if (transfer && handoff && route)
                        confirmHandoff(b.receiver, route, handoff);
                }
                const witnessed = async () => {
                    if (!reminder?.text || !runtime.withDeliveryContext)
                        return;
                    const seen = reminder;
                    await runtime.withDeliveryContext(caller, sessionId, signal, true, async (fresh) => {
                        if (fresh.proof !== cut.proof)
                            return;
                        const next = await bind(fresh, caller, signal);
                        requireGrant(next.doc.grant, 'lead', summarize ? 'inboxBody' : 'facts');
                        if (summarize && (!fresh.coordinator || !fresh.modelInboxAllowed || !next.workspace.configured
                            || next.stamp !== b.stamp || next.grant.level !== 'L1' || !permitsTakeover(next.grant)))
                            return;
                        await fresh.verify();
                        await recordDelivery(next.writer(), next.identity, grant.grantRevision, doc => {
                            if (reminded(doc.reminders, cut.leadRef, String(turn)))
                                return;
                            const reminders = witnessReminder(doc.reminders, seen);
                            return reminders === doc.reminders ? undefined : { reminders };
                        }, next.guard);
                    });
                };
                return { current, missing, pending, valid, witnessed, ...(reuse && { reuse, reload }), ...(handoff && { handoff }), ...(reminder && { reminder }) };
            }
            finally {
                lease?.close();
            }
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
            const { context } = await meter.measure('factsMs', () => cut.facts());
            await cut.verify();
            await recordDelivery(b.writer(), b.identity, b.doc.grant.grantRevision, doc => {
                const responsibility = structuredClone(doc.responsibility);
                return observeResponsibilityRuns(responsibility, context) ? { responsibility } : undefined;
            }, b.guard);
        });
    }
    return { ready, names, observe, synchronize, refresh, metrics: meter.snapshot,
        invoke: (action, caller, sessionId, request, signal) => meter.track('invokes', () => invoke(action, caller, sessionId, request, signal)),
        propose: (...args) => meter.track('proposals', () => propose(...args)) };
}
