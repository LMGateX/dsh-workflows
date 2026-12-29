import { hasRoleEvent, PERSONAL_ROLE_SECTION, ROLE_EVENT_SECTION, stripPersonalReplay } from '../silent-replay.js';
import { declaredBindings } from '../silent-ptc-sdk.js';
import { defineTool } from '@deepseek-ai/dsh-tools';
import { projectedLoader, projectedManagement } from '../loader-access.js';
import { isWorkflowScope } from '../loader-state.js';
import { ControlsError, invalid, record, revision } from '../controls/validation.js';
import { PROVIDER_NAME } from '../provider.js';
import { visibleState } from './identity.js';
import { mountSkillUses } from './skill-use.js';
import { conflict, selectionKey, skillName } from './role-storage.js';
const name = 'workflows_role';
const unavailable = () => new ControlsError('access-denied', 'This session or Skill is not currently available for selection.');
const stale = 'Previous personal Skill guidance is unavailable. Recheck the current assignment and select again if applicable. This is not permission to resume.';
function parse(args) {
    const { request } = record(args, 'arguments', ['request']);
    const { action } = record(request, 'request');
    switch (action) {
        case 'current':
            record(request, 'current', ['action']);
            return { action };
        case 'clear': {
            const row = record(request, 'clear', ['action', 'expectedRevision']);
            return { action, expectedRevision: revision(row.expectedRevision, 'expectedRevision') };
        }
        case 'select': {
            const row = record(request, 'select', ['action', 'skill', 'expectedRevision']);
            return { action, skill: skillName(row.skill), expectedRevision: row.expectedRevision === undefined ? 0 : revision(row.expectedRevision, 'expectedRevision') };
        }
        default: invalid('expected current, select or clear');
    }
}
function receipt({ revision, selected, invalidated }) {
    return selected ? { status: 'selected', revision, skill: selected.skill, guidance: 'personal-context' }
        : { status: invalidated ? 'invalidated' : 'none', revision };
}
export function mountRoles(ctx, ports, disposers) {
    let epoch = 0;
    disposers.push(ctx.on('skills/change', () => { epoch++; }));
    // A PTC root exposes only run_code via tools.get. Its current, scoped SDK
    // supplies an additional restriction, never the Skill or workspace grant.
    let toolsEpoch = 0;
    // A retry of the same ToolStep still uses the first pinned PTC bindings.
    const issuedAt = new WeakMap();
    const programs = new WeakMap();
    disposers.push(ctx.on('system-prompt/assemble', async (_proposal, { agent, signal, toolStep }, next) => {
        const issued = (toolStep && issuedAt.get(toolStep)) ?? toolsEpoch;
        if (toolStep)
            issuedAt.set(toolStep, issued);
        const accepted = await next();
        if (agent && toolStep?.agent === agent) {
            const sdk = accepted.sections.find(section => section.name === 'tools:sdk' && !section.retire)?.text;
            if (!sdk || !toolStep.declarations.some(entry => entry.name === 'run_code'))
                programs.delete(agent);
            else {
                const prior = programs.get(agent);
                programs.set(agent, { ...(prior?.sdk === sdk ? prior : { sdk }), step: toolStep, issued, signal });
            }
        }
        return accepted;
    }, { prepend: true }));
    disposers.push(ctx.on('tools/change', () => { toolsEpoch++; epoch++; }));
    const offered = (agent, key, admission, loading = false) => {
        if (ctx.tools.get('run_code', agent)) {
            // tools/change is global, including other Agents. A missing or unreadable
            // step proof suspends display; it is NOT evidence that a binding was removed.
            const program = programs.get(agent);
            if (!program || admission && program.signal !== admission)
                return undefined;
            const names = program.names ?? declaredBindings(program.sdk);
            if (!names)
                return undefined;
            program.names = names;
            // Never reuse a stale grant. Explicit omissions from THIS step still
            // hold even if another Agent changed its own tools after assembly.
            if (!names.has(key) || admission && !names.has('skill'))
                return false;
            if (program.issued !== toolsEpoch)
                return undefined;
            if (key === 'workflows_skill_use') {
                const manager = projectedManagement(ctx, program.step);
                if (!manager || !loading || !isWorkflowScope(agent))
                    return manager;
                return projectedLoader(ctx, program.step);
            }
            return true;
        }
        const direct = ctx.tools.get(key, agent);
        return key === name ? direct === tool : direct !== undefined;
    };
    const uses = mountSkillUses(ctx, ports, disposers, offered, () => epoch);
    const prepared = new WeakMap();
    const reconciled = new WeakMap();
    // DSH checks unscoped declarations when a preset names inherited tools in an
    // allowlist. That view has no execution authority (see exec.agent below).
    const visible = (scope) => scope === undefined || ports.workspace(scope) !== undefined;
    const text = (agent, signal, event = false) => {
        const proof = agent && prepared.get(agent);
        if (!proof || proof.signal !== signal || signal?.aborted || event && !proof.entered)
            return '';
        try {
            return proof.render(event);
        }
        catch {
            return '';
        }
    };
    // Runtime context, not a tool payload: even nested PTC dispatches cannot leave
    // a second, unwithdrawable copy of the author's text in a tool result.
    disposers.push(ctx.systemPrompt.context({ name: PERSONAL_ROLE_SECTION, order: 132, interpolate: false,
        text: ({ agent, signal }) => text(agent, signal) }));
    // A retry can render a different peer section, which would republish the
    // entire snapshot. Only the actual context append consumes this step’s hint.
    const delivered = new WeakSet();
    disposers.push(ctx.on('session/event', (session, event) => {
        if (event.type === 'step/start')
            delivered.delete(session);
        if (event.type === 'user/message' && event.surfaceOp === 'append' && hasRoleEvent(event.data)) {
            delivered.add(session);
            reconciled.delete(session); // ordinary appends need not change contentGeneration
        }
    }));
    disposers.push(ctx.systemPrompt.context({ name: ROLE_EVENT_SECTION, order: 133, interpolate: false,
        text: ({ agent, signal, toolStep }) => !agent || toolStep || delivered.has(agent.session) ? '' : text(agent, signal, true) }));
    // The Host calls this only after the matching step/start. Each fresh Session
    // (including a fork or a cold restore) needs its own surface proof.
    function reconcile(agent, signal, turn, step, ok = true) {
        const { session } = agent;
        const proof = prepared.get(agent);
        uses.reconcile(agent, signal, turn, step, ok);
        if (proof?.signal === signal)
            proof.entered = true;
        try {
            const current = text(agent, signal);
            // A same-step retry still owns its original, authorized event hint.
            // The next step has a fresh proof and will withdraw that old section.
            if (delivered.has(session) && text(agent, signal, true))
                return;
            const previous = reconciled.get(session);
            if (previous?.generation === session.surface.contentGeneration && previous.current === current)
                return;
            const result = stripPersonalReplay(session, { turn, step }, current);
            if (!result.unsupported.length) {
                reconciled.set(session, { generation: session.surface.contentGeneration, current });
                return;
            }
        }
        catch { /* Never prevent a native request on an unsupported historical surface. */ }
        ctx.logger('workflows-role').warn('Could not verify withdrawal of a historical runtime context.');
    }
    async function resolve(agent, skill, pending, signal) {
        const declared = offered(agent, 'skill');
        if (declared === undefined)
            throw unavailable();
        if (!declared)
            return;
        const directory = ctx.get('workingDirectory');
        if (!directory)
            throw unavailable();
        const remote = directory.host(agent.session);
        const location = remote ? { host: remote.id, cwd: remote.cwd, hostIsOnlyMachine: ctx.get('execHostPolicy')?.canSwitchHosts(agent.session) === false } : { cwd: await directory.ensure(agent, signal) };
        const lookup = { ...location, scope: agent, signal };
        const snapshot = await ctx.skills.snapshot(lookup);
        const winner = snapshot.skills.find(row => row.name === skill);
        if (!snapshot.complete)
            throw unavailable();
        if (winner?.provider !== PROVIDER_NAME || !winner.invocation.modelInvocable)
            return;
        if (!visibleState(agent, pending).visible?.has(skill))
            throw unavailable();
        const definition = await ctx.skills.get(skill, lookup);
        if (!definition || definition.provider !== PROVIDER_NAME || definition.path !== winner.path
            || definition.description !== winner.description || definition.source !== winner.source)
            throw unavailable();
        if (!definition.invocation.modelInvocable)
            return;
        return { role: ports.manager.roleOf(definition), definition, remote };
    }
    async function access(agent, signal, request, pending = [], claimed) {
        const admit = claimed !== undefined;
        const session = agent.session;
        if (!visible(agent))
            throw unavailable();
        const eligible = () => offered(agent, name, admit ? signal : undefined);
        const entitled = eligible();
        if (entitled === undefined || !entitled && !admit)
            throw unavailable();
        const permit = await ports.authorize(agent, signal);
        if (!permit || session !== agent.session)
            throw unavailable();
        const key = selectionKey(agent, permit.workspace);
        const store = await ports.store();
        const saved = await store.read(key);
        const { value } = saved, { selected } = value;
        const start = epoch;
        const allowed = () => !signal.aborted && !ports.lifetime.aborted && session === agent.session && permit.current()
            && visible(agent) && eligible() === entitled && start === epoch;
        const check = () => { if (!allowed())
            throw unavailable(); };
        check();
        // Tool removal is a revocation, not a pause. This admission-only branch
        // can retire the authenticated caller's reference but never return its text.
        if (!entitled) {
            if (selected)
                await saved.write({ invalidated: true });
            return null;
        }
        if (request.action !== 'current' && request.expectedRevision !== value.revision)
            conflict();
        const clear = () => selected || value.invalidated ? saved.write({}) : value;
        if (request.action === 'clear')
            return receipt(await clear());
        const skill = request.action === 'select' ? request.skill : selected?.skill;
        const entry = skill && await resolve(agent, skill, pending, signal);
        check();
        if (!saved.current())
            conflict();
        const role = entry ? entry.role : undefined;
        const same = !!role && !!selected && selected.skill === skill && selected.workspace === permit.workspace
            && selected.source === role.source && selected.version === role.version;
        if (request.action === 'select') {
            if (!entry)
                throw unavailable();
            if (!role) {
                const cleared = await clear();
                return { status: 'undeclared', revision: cleared.revision };
            }
            if (same)
                return receipt(value);
            const next = await saved.write({ selected: { workspace: permit.workspace, skill: request.skill, source: role.source, version: role.version } });
            check();
            return receipt(next);
        }
        let state = value;
        if (selected && !same) {
            if (entry && role && selected.workspace === permit.workspace && ports.manager.canRefresh(entry.definition, selected)) {
                // An early current reports the saved selection. Only admission can
                // advance it, and a remote lookup cannot prove local continuity.
                if (!admit)
                    return receipt(value);
                if (entry.remote)
                    throw unavailable();
                state = await saved.write({ selected: { ...selected, source: role.source, version: role.version } });
            }
            else
                state = await saved.write({ invalidated: true });
        }
        check();
        if (admit && (state.selected || state.invalidated)) {
            const proof = state === value ? saved : await store.read(key);
            if (proof.value.revision !== state.revision)
                conflict();
            const context = state.selected && role ? guidance(state.selected.skill, role) : stale;
            // The role and Skill declarations are checked above; event rights come from the admitted owner step.
            let hint;
            if (state.selected && claimed.length && role && (role.onMessage || role.onSettled)) {
                try {
                    const event = permit.events() && await directReturn(session, claimed, pending, role);
                    if (event)
                        hint = role[event];
                }
                catch {
                    signal.throwIfAborted();
                } // Missing catalog evidence cannot revoke personal guidance.
            }
            prepared.set(agent, { signal, render(event) {
                    if (!allowed() || !proof.current())
                        return '';
                    if (!event)
                        return context;
                    return hint && permit.events() ? hint : '';
                } });
        }
        return receipt(state);
    }
    const tool = defineTool({ name, host: 'independent',
        description: 'Personal Skill reminder only, not assignment or permission. For explicit roles check the next reminder and Skill body before work. Reads do not select. request: {action:current}, {action:select,skill,expectedRevision?} (default 0), {action:clear,expectedRevision}. One saved reference; selecting an undeclared reminder clears it.',
        parameters: { request: { type: 'json', required: true } },
        output: { schema: { type: 'json' }, render: (_, value) => [{ type: 'text', text: JSON.stringify(value) }] },
        async execute(args, exec) {
            const signal = AbortSignal.any([exec.signal, ports.lifetime]);
            try {
                const agent = exec.agent;
                if (!agent)
                    throw unavailable();
                let request;
                try {
                    request = parse(args);
                }
                catch {
                    invalid('invalid personal role request');
                }
                return await ports.track(() => access(agent, signal, request));
            }
            catch (error) {
                signal.throwIfAborted();
                if (error instanceof ControlsError) {
                    switch (error.code) {
                        case 'invalid-input': throw new Error('Invalid request: {action:current}, {action:select,skill,expectedRevision?} or {action:clear,expectedRevision}. Use a catalog Skill name and a nonnegative integer revision; no extra fields.');
                        case 'access-denied': throw unavailable();
                        case 'revision-conflict': conflict();
                        case 'storage-uncertain': throw new Error('storage-uncertain: selection outcome unknown. Reopen storage and read current before changing it.');
                    }
                }
                throw new Error('Could not verify personal context. Read current before changing it.');
            }
        },
    });
    disposers.push(ctx.tools.include({ get: (key, scope) => key === name && visible(scope) ? tool : undefined,
        getAll: scope => visible(scope) ? [tool] : [] }));
    const needsReplay = (session) => session.surface.nodes.length > 0
        && (uses.needsReplay(session) || reconciled.get(session)?.generation !== session.surface.contentGeneration);
    async function prepareRole(agent, signal, pending, claimed) {
        prepared.delete(agent);
        try {
            const workspace = ports.workspace(agent);
            if (!workspace || !(await ports.store()).hasContext(selectionKey(agent, workspace)))
                return;
            await ports.track(() => access(agent, signal, { action: 'current' }, pending, claimed));
        }
        catch {
            signal.throwIfAborted();
            ctx.logger('workflows-role').warn('Personal Skill context could not be verified; no guidance supplied.');
        }
    }
    async function price(agent, signal, pending, roleHint, extras, retry) {
        const { hint, ...other } = extras ?? {};
        const accepted = await uses.prepare(agent, signal, pending, !hint || roleHint ? other : extras, retry);
        return { ...accepted, roleHint };
    }
    return { reconcile, needsReplay, delivery: uses.delivery, witness: uses.witness, beforeRouteChange: uses.beforeRouteChange,
        async prepare(agent, signal, pending, claimed, extras) {
            await prepareRole(agent, signal, pending, claimed);
            let roleHint = false;
            try {
                roleHint = !!prepared.get(agent)?.render(true);
            }
            catch { /* No confirmed reminder. */ }
            return price(agent, signal, pending, roleHint, extras);
        },
        async retry(agent, signal, turn, step, extras) {
            // The original native batch was already committed. Do not price or
            // generate another event hint on the same step.
            return price(agent, signal, [], delivered.has(agent.session), extras, { turn, step });
        },
    };
}
function guidance(skill, role) {
    return `Personal Skill reminder (${skill}); not an assignment, resumption or permission. The current request and authorization govern.\n${role.text}`;
}
// rc.2 releases the child before notifying its parent, and emits subagent/end
// later. Index only direct catalog facts and committed message IDs from this
// Session’s own log. A claim or rejected proposal does not consume an ID.
const eventFacts = new WeakMap();
export async function directReturn(session, claimed, pending, role) {
    const inputs = claimed.filter(message => {
        const { source } = message;
        return (source.kind === 'agent-message' && source.form === 'relay' && (!role || role.onMessage)
            || source.kind === 'subagent-settled' && source.form === 'notice' && (!role || role.onSettled)) && pending.includes(message);
    });
    if (!inputs.length)
        return;
    const facts = eventFacts.get(session) ?? { seq: session.inheritedEventCount, direct: new Map(), committed: new Set() };
    const end = session.seq;
    for (const { type, data } of await session.readEvents(facts.seq, end)) {
        if (type === 'subagent/catalog')
            facts.direct.set(data.childId, data.mode);
        if (type === 'user/message') {
            const { source } = data;
            if (source.kind === 'agent-message' || source.kind === 'subagent-settled')
                facts.committed.add(data.id);
            if (source.kind === 'workflows-inbox' && source.form === 'notice' && source.formatVersion === 1)
                facts.committed.add(source.messageId);
        }
    }
    facts.seq = end;
    eventFacts.set(session, facts);
    let reply;
    for (const { id, source } of inputs) {
        if (facts.committed.has(id) || source.kind !== 'agent-message' && source.kind !== 'subagent-settled')
            continue;
        const mode = facts.direct.get(source.senderSessionId);
        if (source.kind === 'subagent-settled' && (mode === 'continuable' || mode === 'external'))
            return 'onSettled';
        if (mode === 'continuable')
            reply = 'onMessage';
    }
    return reply;
}
