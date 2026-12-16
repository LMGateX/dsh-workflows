import { PERSONAL_ROLE_SECTION, stripPersonalReplay } from '../silent-replay.js';
import { declaredBindings } from '../silent-ptc-sdk.js';
import { defineTool } from '@deepseek-ai/dsh-tools';
import { ControlsError, invalid, record, revision } from '../controls/validation.js';
import { PROVIDER_NAME } from '../provider.js';
import { visibleState } from './identity.js';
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
    const programs = new WeakMap();
    disposers.push(ctx.on('system-prompt/assemble', async (_proposal, { agent, signal, toolStep }, next) => {
        const issued = toolsEpoch;
        const accepted = await next();
        if (agent && toolStep?.agent === agent) {
            const sdk = accepted.sections.find(section => section.name === 'tools:sdk' && !section.retire)?.text;
            if (!sdk || !toolStep.declarations.some(entry => entry.name === 'run_code'))
                programs.delete(agent);
            else {
                const prior = programs.get(agent);
                programs.set(agent, { ...(prior?.sdk === sdk ? prior : { sdk }), issued, signal });
            }
        }
        return accepted;
    }, { prepend: true }));
    disposers.push(ctx.on('tools/change', () => { toolsEpoch++; epoch++; }));
    const offered = (agent, key, admission) => {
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
            return program.issued === toolsEpoch ? true : undefined;
        }
        const direct = ctx.tools.get(key, agent);
        return key === name ? direct === tool : direct !== undefined;
    };
    const prepared = new WeakMap();
    // DSH checks unscoped declarations when a preset names inherited tools in an
    // allowlist. That view has no execution authority (see exec.agent below).
    const visible = (scope) => scope === undefined || ports.workspace(scope) !== undefined;
    const text = (agent, signal) => {
        const proof = agent && prepared.get(agent);
        try {
            return proof && proof.signal === signal && !signal?.aborted ? proof.render() : '';
        }
        catch {
            return '';
        }
    };
    // Runtime context, not a tool payload: even nested PTC dispatches cannot leave
    // a second, unwithdrawable copy of the author's text in a tool result.
    disposers.push(ctx.systemPrompt.context({ name: PERSONAL_ROLE_SECTION, order: 132, interpolate: false,
        text: ({ agent, signal }) => text(agent, signal) }));
    // The Host calls this only after the matching step/start. Each fresh Session
    // (including a fork or a cold restore) needs its own surface proof.
    const reconciled = new WeakMap();
    function reconcile(agent, signal, turn, step) {
        const { session } = agent;
        try {
            const current = text(agent, signal);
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
        if (!visibleState(agent, pending).visible?.has(skill) || !offered(agent, 'skill'))
            return;
        const directory = ctx.get('workingDirectory');
        if (!directory)
            return;
        const remote = directory.host(agent.session);
        const location = remote ? { host: remote.id, cwd: remote.cwd } : { cwd: await directory.ensure(agent, signal) };
        const lookup = { ...location, scope: agent, signal };
        const snapshot = await ctx.skills.snapshot(lookup);
        const winner = snapshot.skills.find(row => row.name === skill);
        if (!snapshot.complete || winner?.provider !== PROVIDER_NAME || !winner.invocation.modelInvocable)
            return;
        const definition = await ctx.skills.get(skill, lookup);
        if (!definition?.invocation.modelInvocable || definition.provider !== PROVIDER_NAME || definition.path !== winner.path)
            return;
        return { role: ports.manager.roleOf(definition) };
    }
    async function access(agent, signal, request, pending = [], admit = false) {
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
        const state = selected && !same ? await saved.write({ invalidated: true }) : value;
        check();
        if (admit && (state.selected || state.invalidated)) {
            const proof = state === value ? saved : await store.read(key);
            if (proof.value.revision !== state.revision)
                conflict();
            const context = state.selected && role ? guidance(state.selected.skill, role) : stale;
            prepared.set(agent, { signal, render: () => allowed() && proof.current() ? context : '' });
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
    return { reconcile, async prepare(agent, signal, pending) {
            prepared.delete(agent);
            try {
                const workspace = ports.workspace(agent);
                if (!workspace)
                    return;
                // This lookup can only skip work. A positive hit still needs fresh authority.
                if (!(await ports.store()).hasContext(selectionKey(agent, workspace)))
                    return;
                await ports.track(() => access(agent, signal, { action: 'current' }, pending, true));
            }
            catch {
                signal.throwIfAborted();
                ctx.logger('workflows-role').warn('Personal Skill context could not be verified; no guidance supplied.');
            }
        } };
}
function guidance(skill, role) {
    return `Personal Skill reminder (${skill}); not an assignment, resumption or permission. The current request and authorization govern.\n${role.text}`;
}
