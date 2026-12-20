import { randomUUID } from 'node:crypto';
import { isAbsolute } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { createMessage, createUserMessage } from '@deepseek-ai/dsh-llm';
import { SessionLogOffset } from '@deepseek-ai/dsh-session';
import { defineTool } from '@deepseek-ai/dsh-tools';
import { ControlsError, invalid, record, revision } from '../controls/validation.js';
import { PROVIDER_NAME } from '../provider.js';
import { SKILL_USE_SECTION as section, skillUseSnapshot } from '../silent-replay.js';
import { isWorkflowScope } from '../loader-state.js';
import { loaderBinding, loaderRequest, managementPosition, observeNativeReader, ownsLoader, publicError, registerAccess } from '../loader-access.js';
import { ownerToken } from './cache.js';
import { visibleState } from './identity.js';
import { conflict, selectionKey } from './role-storage.js';
import { admitUse, projectUses } from './use-budget.js';
import { mountUsePressure } from './use-pressure.js';
import { methodName, project, reason, reference, requiredMethods, sameOrigin, useOperation, usePage, UseStorageLimit } from './use-storage.js';
class CapacityError extends Error {
}
const name = 'workflows_skill_use';
function parse(args, automatic) {
    const { request } = record(args, 'arguments', ['request']);
    const { action } = record(request, 'request');
    if (action === 'check') {
        const { required } = record(request, 'check', ['action', 'required']);
        return { action: 'check', required: requiredMethods(required) };
    }
    if (action === 'list') {
        const { state = 'active', offset = 0 } = record(request, 'list', ['action', 'state', 'offset']);
        if (state !== 'active' && state !== 'closed')
            invalid('invalid state');
        return { action: 'list', state, offset: revision(offset, 'offset') };
    }
    if (action === 'operation')
        return { action: 'operation', operationId: reference(record(request, 'operation', ['action', 'operationId']).operationId) };
    if (action === 'reread')
        return { action: 'reread', useId: reference(record(request, 'reread', ['action', 'useId']).useId) };
    const fields = action === 'end' ? ['useId'] : ['reason', 'required', action === 'add' ? 'useId' : 'skill'];
    const row = record(request, 'write', ['action', 'operationId', 'expectedRevision', ...fields]);
    const common = { operationId: reference(row.operationId), expectedRevision: automatic ? 0 : revision(row.expectedRevision, 'expectedRevision') };
    if (action === 'end')
        return { ...common, action: 'end', useId: reference(row.useId) };
    const opening = { ...common, reason: reason(row.reason), ...(row.required !== undefined && { required: requiredMethods(row.required) }) };
    if (action === 'select')
        return { ...opening, action: 'select', skill: methodName(row.skill) };
    if (action === 'add')
        return { ...opening, action: 'add', useId: reference(row.useId) };
    invalid('invalid action');
}
function shortReceipt(receipt, reused = false) {
    if (receipt.status === 'not-found' || receipt.status === 'ended')
        invalid('missing opening');
    const { use: { skill, useId, version }, operationId, appliedRevision, revision, current, cause } = receipt;
    return { status: reused ? 'reused' : 'selected', operationId, appliedRevision, revision, current,
        use: { skill, useId, version }, ...(cause && { cause }) };
}
// Respect the short result budget even with six long required sets. The next
// offset always advances by the actual number of complete entries returned.
function page(row, state, offset) {
    const result = usePage(row, state, offset);
    while (result.uses.length > 1 && Buffer.byteLength(JSON.stringify(result)) > 7800) {
        result.uses.pop();
        result.nextOffset = offset + result.uses.length;
    }
    return result;
}
// The log is only a watermark for transient notices. Never read a past body,
// assume delivery, or derive an active use from it (especially a fork seed).
async function lastSnapshot(session) {
    for (let end = session.seq; end > session.inheritedEventCount;) {
        const start = SessionLogOffset(Math.max(session.inheritedEventCount, end - 128));
        const events = await session.readEvents(start, end);
        for (let i = events.length - 1; i >= 0; i--) {
            const event = events[i];
            if (event.type !== 'user/message' || event.surfaceOp !== 'append')
                continue;
            const snapshot = skillUseSnapshot(event.data);
            if (snapshot)
                return snapshot.revision;
        }
        end = start;
    }
    return 0;
}
// One standalone snapshot, independent of every peer runtime-context update.
// Supply new text only after step/start; never wake the Agent or edit the original log.
function replace(session, turn, step, text, revision) {
    const writes = [];
    let kept = false, unsupported = false;
    for (const seq of session.surface.nodes) {
        const event = session.eventAt(seq);
        if (event?.type !== 'user/message' || event.data.source.kind !== section)
            continue;
        const message = session.deriveEventMessage(event);
        const snapshot = message?.role === 'user' && skillUseSnapshot(message);
        if (!snapshot) {
            unsupported = true;
            continue;
        }
        if (!kept && text && snapshot.text === text) {
            kept = true;
            continue;
        }
        writes.push(['system/message', { turn, step, message: createMessage({ role: 'system', content: [],
                    source: { kind: 'system-prompt', sections: [] } }) }, { surfaceOp: { op: 'replace', startSeq: seq, endSeq: seq }, sourceEventSeqs: [seq] }]);
    }
    if (!unsupported && text && !kept)
        writes.push(['user/message', createUserMessage({ source: { kind: section, form: 'snapshot', revision },
                content: [{ type: 'text', text }] }), { surfaceOp: 'append' }]);
    if (writes.length)
        session.append(writes);
    return !unsupported;
}
export function mountSkillUses(ctx, ports, disposers, offered, epoch) {
    const pressure = mountUsePressure(ctx, disposers);
    const nativeReader = observeNativeReader(ctx, disposers);
    const prepared = new WeakMap();
    const delivered = new WeakMap();
    const projected = new WeakMap();
    const watermark = new WeakMap();
    const gaps = new WeakSet();
    const warning = 'Could not verify removal from the Workflows section.';
    disposers.push(ctx.on('session/event', (session, event) => {
        if (event.type === 'user/message' && event.data.source.kind === section)
            projected.delete(session);
        if (event.type === 'step/end' || event.type === 'turn/end') {
            const agent = ctx.agents.get(session.id);
            if (agent?.session === session) {
                delivered.delete(agent);
                prepared.delete(agent);
            }
        }
    }));
    const visible = (scope) => scope === undefined || !!ports.workspace(scope);
    const unavailable = () => new ControlsError('access-denied', 'Cannot verify this Skill, source or session.');
    async function directoryFor(agent, signal) {
        const directory = ctx.get('workingDirectory');
        if (!directory || directory.host(agent.session))
            return;
        const lookup = { scope: agent, cwd: await directory.ensure(agent, signal), signal };
        const snapshot = await ctx.skills.snapshot(lookup);
        return snapshot.complete ? { snapshot, lookup } : undefined;
    }
    async function resolve(agent, skill, signal, pending, prior, observed) {
        const declared = offered(agent, 'skill');
        if (!declared)
            return declared === false ? 'access-revoked' : 'unverified';
        const directory = observed ?? await directoryFor(agent, signal);
        if (!directory)
            return 'unverified';
        const { snapshot, lookup } = directory;
        const winner = snapshot.skills.find(item => item.name === skill);
        if (!winner)
            return 'source-unavailable';
        if (!winner.invocation.modelInvocable)
            return 'access-revoked';
        if (!visibleState(agent, pending).visible?.has(skill))
            return 'unverified';
        if (prior && winner.provider !== (prior.kind === 'workflow' ? PROVIDER_NAME : 'filesystem'))
            return 'source-changed';
        const def = await ctx.skills.get(skill, lookup);
        if (!def || def.provider !== winner.provider || def.path !== winner.path || def.source !== winner.source
            || def.name !== skill || def.description !== winner.description || !def.content.trim()
            || !isDeepStrictEqual(def.resourceBase, winner.resourceBase))
            return 'unverified';
        if (!def.invocation.modelInvocable)
            return 'access-revoked';
        const base = def.resourceBase;
        if (base?.kind !== 'directory' || base.host !== undefined || !isAbsolute(base.path))
            return 'unverified';
        const resources = `\nResource base: ${JSON.stringify(base)}`;
        const origin = ports.manager.originOf(def);
        if (def.provider === PROVIDER_NAME)
            return origin ? { ...origin, kind: 'workflow', content: def.content, resources } : 'unverified';
        // Stock rc.4 toSummary borrows the candidate’s objects. A runtime registration
        // can label itself filesystem, but get returns those very objects. The native
        // filesystem provider reparses the winner and creates a new directoryBase and
        // invocation. Never open a path from a summary or guess third-party provenance.
        if (def.provider !== 'filesystem' || !def.path || !isAbsolute(def.path) || base === winner.resourceBase
            || def.invocation === winner.invocation || !isDeepStrictEqual(def.invocation, winner.invocation))
            return 'unverified';
        return { kind: 'ordinary', source: ownerToken(JSON.stringify([def.provider, def.source, def.path, base.path])),
            version: ownerToken(JSON.stringify([def.description, def.whenToUse, def.content, def.invocation])), resources, content: def.content };
    }
    // Evidence of one successful reconciliation, not a grant. A subsequent
    // operation can change the row without erasing which use IDs were here.
    // Consumers still reauthorize and match the live origin and reference.
    function delivery(agent, turn, step) {
        const event = delivered.get(agent);
        if (!event || event.turn !== turn || event.step !== step || event.session !== agent.session
            || event.proof.signal.aborted || gaps.has(event.session))
            return;
        const { plan, uses } = event.proof;
        // A content rewrite invalidates the proof. For append-only PTC activity
        // inspect just the suffix since the last successful full surface check.
        const { nodes, contentGeneration } = event.session.surface;
        const length = event.verified?.generation === contentGeneration ? event.verified.length : 0;
        const start = length <= nodes.length ? length : 0;
        let matches = start > 0 ? 1 : 0;
        for (let i = start; i < nodes.length; i++) {
            const row = event.session.eventAt(nodes[i]);
            if (row?.type !== 'user/message' || row.data.source.kind !== section)
                continue;
            const message = event.session.deriveEventMessage(row);
            if (message?.role !== 'user' || skillUseSnapshot(message)?.text !== plan.text)
                return;
            matches++;
        }
        if (matches !== 1)
            return;
        event.verified = { generation: contentGeneration, length: nodes.length };
        return { revision: plan.revision, budget: plan.budget, missing: plan.missing, unverified: plan.unverified,
            provided: uses.filter(use => plan.provided.includes(use.skill)) };
    }
    async function access(agent, signal, request, pending = [], automatic, exec) {
        const session = agent.session;
        const permit = await ports.authorize(agent, signal);
        if (!permit || !visible(agent))
            throw unavailable();
        const loading = !request || request.action === 'select' || request.action === 'add' || request.action === 'reread';
        if (loading && (!permit.persistent || !ports.persistent(agent))) {
            if (!request)
                return;
            throw unavailable();
        }
        const key = selectionKey(agent, permit.workspace);
        const store = await ports.useStore();
        const saved = await store.read(key);
        const { value } = saved;
        if (value.revision && value.workspace !== permit.workspace)
            throw unavailable();
        const start = epoch();
        const needsLoader = loading || request?.action === 'check' && permit.persistent && ports.persistent(agent);
        const eligible = () => {
            const ptc = ctx.tools.get('run_code', agent);
            const manager = ptc ? offered(agent, name, request ? undefined : signal, needsLoader) : ctx.tools.get(name, agent) === tool;
            if (!manager || !needsLoader)
                return manager;
            if (!isWorkflowScope(agent))
                return nativeReader(agent);
            return ptc ? manager : ownsLoader(ctx, ctx.tools.get('skill', agent));
        };
        const entitled = eligible();
        if (entitled === undefined || !entitled && request)
            throw unavailable();
        const allowed = () => !signal.aborted && !ports.lifetime.aborted && session === agent.session && permit.current()
            && (!automatic || automatic()) && (!loading || ports.persistent(agent)) && ports.workspace(agent) === permit.workspace && epoch() === start && eligible() === entitled;
        const check = () => { if (!allowed())
            throw unavailable(); };
        check();
        if (!saved.current())
            conflict();
        if (request?.action === 'list')
            return page(value, request.state, request.offset);
        if (request?.action === 'check') {
            const position = exec && managementPosition(ctx, exec);
            const unknown = { status: 'unknown', reason: 'unverified' };
            if (!exec || !position || !offered(agent, 'skill'))
                return unknown;
            const directory = await directoryFor(agent, signal).catch(() => undefined);
            if (!directory) {
                check();
                return unknown;
            }
            const catalog = visibleState(agent, pending).visible;
            const uses = [...project(value).active.values()];
            const matches = new Map();
            const missing = [];
            let uncertain = false;
            for (const skill of request.required) {
                const winner = directory.snapshot.skills.find(item => item.name === skill);
                if (!catalog?.has(skill) || !winner?.invocation.modelInvocable) {
                    uncertain = true;
                    continue;
                }
                const active = uses.filter(use => use.skill === skill);
                if (!permit.persistent || !ports.persistent(agent)) {
                    missing.push({ skill, reason: 'unavailable' });
                }
                else if (!active.length) {
                    // Never load the body of a missing method on a read-only check.
                    if (winner.provider === PROVIDER_NAME || winner.provider === 'filesystem')
                        missing.push({ skill, reason: 'not-selected' });
                    else
                        uncertain = true;
                }
                else {
                    const method = await resolve(agent, skill, signal, pending, active[0], directory).catch(() => 'unverified');
                    if (typeof method !== 'string')
                        matches.set(skill, active.filter(use => sameOrigin(method, use)));
                    else if (method === 'source-changed')
                        missing.push({ skill, reason: 'unavailable' });
                    else
                        uncertain = true;
                }
            }
            // Delivery is a single surface check for the set. A later use of the same
            // version cannot inherit an ended use's evidence, even within one program.
            check();
            if (!saved.current() || managementPosition(ctx, exec) !== position)
                return unknown;
            const proof = delivery(agent, position.turn, position.step);
            for (const [skill, uses] of matches) {
                if (!uses.length)
                    missing.push({ skill, reason: 'unavailable' });
                else if (gaps.has(session) || !proof && delivered.has(agent))
                    uncertain = true;
                else if (!proof?.provided.some(item => uses.some(use => use.useId === item.useId && sameOrigin(item, use)))) {
                    missing.push({ skill, reason: 'not-provided' });
                }
            }
            if (uncertain)
                return missing.length ? { ...unknown, missing } : unknown;
            return missing.length ? { status: 'incomplete', missing } : { status: 'complete' };
        }
        if (request && request.action !== 'reread') {
            if (request.action === 'operation')
                return useOperation(value, request.operationId);
            const found = automatic ? useOperation(value, request.operationId) : undefined;
            const replay = found && found.status !== 'not-found' ? { ...request, expectedRevision: found.appliedRevision - 1 } : request;
            const prior = useOperation(value, request.operationId, replay);
            if (prior.status !== 'not-found')
                return automatic ? shortReceipt(prior) : prior;
            if (!automatic && request.expectedRevision !== value.revision)
                conflict();
        }
        const methods = new Map();
        const { active, closed, opening } = project(value);
        if (!request) {
            if (!value.revision || !active.size && watermark.get(session) === value.revision)
                return;
            const losses = [];
            const checked = new Map();
            for (const use of active.values()) {
                const method = checked.get(use.skill) ?? (entitled ? await resolve(agent, use.skill, signal, pending, use) : 'access-revoked');
                checked.set(use.skill, method);
                if (typeof method === 'string' || !sameOrigin(method, use)) {
                    losses.push({ useId: use.useId, cause: typeof method === 'string' ? method : 'source-changed' });
                }
                else
                    methods.set(use.skill, method);
            }
            check();
            let proof = saved;
            if (losses.length) {
                const next = await saved.write({ workspace: permit.workspace, changes: [...value.changes, { action: 'invalidate', losses }] });
                proof = await store.read(key);
                if (proof.value.revision !== next.revision)
                    conflict();
            }
            if (!entitled)
                return;
            const seen = watermark.get(session) ?? (closed.size ? await lastSnapshot(session) : 0);
            watermark.set(session, seen);
            await pressure.prepare(agent, signal);
            check();
            const plan = projectUses(proof.value, methods, seen, pressure(agent, pending));
            prepared.set(agent, { signal, plan, uses: [...project(proof.value).active.values()], current: () => allowed() && proof.current() });
            return;
        }
        if (request.action === 'end') {
            if (!active.has(request.useId))
                return alreadyClosed(request.useId);
            const { operationId, useId } = request;
            const next = await saved.write({ workspace: permit.workspace, changes: [...value.changes, { action: 'end', operationId, useId }] });
            if (!allowed())
                throw new ControlsError('storage-uncertain', 'Receipt unavailable');
            return useOperation(next, operationId);
        }
        function alreadyClosed(useId) {
            const end = closed.get(useId);
            if (!end)
                throw unavailable();
            return { status: end.state, revision: value.revision, useId, changed: false,
                ...(end.state === 'invalidated' && { cause: end.cause }) };
        }
        async function verified(skill, prior) {
            const method = methods.get(skill) ?? await resolve(agent, skill, signal, pending, prior);
            if (typeof method === 'string' || prior && !sameOrigin(method, prior))
                throw unavailable();
            methods.set(skill, method);
            return method;
        }
        let change;
        if (request.action === 'select') {
            const { skill, reason, operationId, required } = request;
            const matches = [...active.values()].filter(use => use.skill === skill);
            if (matches.length) {
                const existing = matches.find(use => !required || isDeepStrictEqual(required, use.required));
                if (!automatic || !existing) {
                    throw new ControlsError('association-conflict', 'already selected');
                }
                await verified(skill, existing);
                check();
                if (!saved.current())
                    conflict();
                const entry = opening(existing.useId);
                if (!entry)
                    throw unavailable();
                return shortReceipt(useOperation(value, entry.operationId), true);
            }
            const { source, version, kind } = await verified(skill);
            change = { action: 'select', operationId, use: { skill, reason, source, version, kind, useId: randomUUID(), ...(required && { required }) } };
        }
        else {
            const prior = active.get(request.useId);
            if (!prior)
                return alreadyClosed(request.useId);
            await verified(prior.skill, prior);
            check();
            if (!saved.current())
                conflict();
            if (request.action === 'reread')
                return { status: 'reused', revision: value.revision, use: prior };
            const { required, reason, operationId, useId } = request;
            const { skill, source, version, kind } = prior;
            change = { action: 'add', operationId, useId, use: { skill, source, version, kind, reason, useId: randomUUID(), ...(required && { required }) } };
        }
        // Include all accepted uses, even an earlier child call not yet delivered.
        for (const use of active.values())
            await verified(use.skill, use);
        const seen = watermark.get(session) ?? (closed.size ? await lastSnapshot(session) : 0);
        check();
        const result = await admitUse(saved, permit.workspace, change, methods, seen, pressure(agent));
        if (result.status === 'unverified')
            throw unavailable();
        if (result.status === 'capacity')
            throw new CapacityError();
        if (!allowed())
            throw new ControlsError('storage-uncertain', 'Receipt unavailable');
        const receipt = useOperation(result.value, change.operationId);
        return automatic ? shortReceipt(receipt) : receipt;
    }
    const tool = loaderBinding(defineTool({ name, host: 'independent',
        description: 'Check required Skill bodies, inspect current uses or end by useId. check is read-only: name the required methods, not the business intent. '
            + 'complete describes this check only, not the next step or a business verdict. Add a use only when it must end independently.',
        parameters: { request: { type: 'json', required: true,
                description: '{action:check,required}, {action:list,state?:active|closed,offset?}, {action:reread,useId}, {action:operation,operationId}. '
                    + 'Writes: select(skill,reason,required?), add(useId,reason,required?) for a separate use, end(useId); put action, fields, operationId and expectedRevision together. '
                    + 'required: 1–32 distinct Skill names (JSON ≤4096 chars). On select/add optional, for that use only; does not load them. List: follow nextOffset until null. '
                    + 'Use a unique ID (1-64 ASCII letters, digits, _ or -) per change, a short non-sensitive reason (≤120), and revision from list. If unsure check operation; never retry with a new ID.',
            } },
        output: { schema: { type: 'json' }, render: (_, value) => [{ type: 'text', text: JSON.stringify(value) }] },
        async execute(args, exec) {
            const { agent, toolStep } = exec;
            if (!agent || toolStep && toolStep.agent !== agent)
                throw unavailable();
            if (toolStep && !ctx.tools.get('run_code', agent)) {
                const native = ctx.tools.get('skill', agent);
                if (!toolStep.declares(tool) || native && !toolStep.declares(native))
                    throw unavailable();
            }
            const signal = AbortSignal.any([exec.signal, ports.lifetime]);
            try {
                const automatic = loaderRequest(exec, args);
                const result = await ports.track(() => access(agent, signal, parse(args, automatic), [], automatic ? () => loaderRequest(exec, args) : undefined, exec));
                if (!result)
                    throw unavailable();
                return gaps.has(agent.session) ? { ...result, warning } : result;
            }
            catch (error) {
                signal.throwIfAborted();
                if (error instanceof CapacityError)
                    throw publicError('Not added: insufficient headroom. Existing methods were not displaced. List and end unneeded uses by ID.');
                if (error instanceof UseStorageLimit)
                    throw publicError('Use storage limit reached. List or end existing uses by ID.');
                if (error instanceof ControlsError)
                    switch (error.code) {
                        case 'access-denied': throw publicError('Cannot verify this Skill, source or session.');
                        case 'revision-conflict': throw publicError('State changed. List current uses again.');
                        case 'association-conflict': throw publicError('Already selected. List uses and reread or add by useId.');
                        case 'operation-conflict': throw publicError('Operation ID already used for a different request.');
                        case 'invalid-input': throw publicError('Invalid Skill use request. Check fields and lengths.');
                    }
                throw publicError('Outcome unknown. Check the original operation before submitting again.');
            }
        },
    }));
    disposers.push(registerAccess(ctx, tool, scope => !ports.lifetime.aborted && ports.persistent(scope)));
    disposers.push(ctx.tools.include({ get: (key, scope) => key === name && visible(scope) ? tool : undefined,
        getAll: scope => visible(scope) ? [tool] : [] }));
    return {
        delivery,
        // rc.4 prices a model switch before allowing step/start. A large snapshot
        // in the retained suffix can otherwise make even list/end unreachable.
        // Withdraw only recognized prior copies; the ledger and old events remain.
        beforeRouteChange(session, turn, step) {
            projected.delete(session);
            try {
                if (replace(session, turn, step, '', 0))
                    return;
            }
            catch { /* Do not block a native model change on an unknown surface. */ }
            gaps.add(session);
        },
        needsReplay: (session) => gaps.has(session) || !!projected.get(session)?.text,
        async prepare(agent, signal, pending) {
            prepared.delete(agent);
            delivered.delete(agent);
            const workspace = ports.workspace(agent);
            if (!workspace)
                return;
            try {
                if (!(await ports.useStore()).hasContext(selectionKey(agent, workspace)))
                    return;
                await ports.track(() => access(agent, signal, undefined, pending));
            }
            catch {
                signal.throwIfAborted();
                ctx.logger('workflows-skill-use').warn('Could not verify current uses.');
            }
        },
        reconcile(agent, signal, turn, step) {
            delivered.delete(agent);
            const proof = prepared.get(agent);
            const { session } = agent;
            let text = '';
            try {
                if (proof?.signal === signal && proof.current())
                    text = proof.plan.text;
            }
            catch { /* withdraw even when a registry is unavailable */ }
            try {
                const prior = projected.get(session);
                if (prior?.generation === session.surface.contentGeneration && prior.text === text
                    || replace(session, turn, step, text, proof?.plan.revision ?? 0)) {
                    const generation = session.surface.contentGeneration;
                    projected.set(session, { generation, text });
                    if (proof && text) {
                        if (proof.plan.budget.fits)
                            watermark.set(session, proof.plan.revision);
                        delivered.set(agent, { session, turn, step, proof });
                    }
                    gaps.delete(session);
                    return;
                }
            }
            catch { /* Preserve unknown histories without failing native work. */ }
            projected.delete(session);
            if (!gaps.has(session))
                ctx.logger('workflows-skill-use').warn(warning);
            gaps.add(session);
        },
    };
}
